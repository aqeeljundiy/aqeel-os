"""Request-scoped Claude Code transport with host-owned HTTP admission."""
from __future__ import annotations

import asyncio
import atexit
import copy
import datetime
from collections import deque
import hashlib
import inspect
import json
import logging
import math
import os
from pathlib import Path
import queue
import re
import shutil
import signal
import stat
import subprocess
import sys
import tempfile
import threading
import time
import weakref
from types import SimpleNamespace

try:
    from .admission import Admission
    from .model_catalog import accepts_thinking_disable, native_model, supports_adaptive_thinking
    from .directsdk_setup import INSTALL_HINT, LOGGED_OUT_HINT, _resolve as resolve_claude, apply_config_dir, apply_traffic_policy
except ImportError:
    from admission import Admission
    from model_catalog import accepts_thinking_disable, native_model, supports_adaptive_thinking
    from directsdk_setup import INSTALL_HINT, LOGGED_OUT_HINT, _resolve as resolve_claude, apply_config_dir, apply_traffic_policy


# Hermes picks retry vs fallback from an error's status_code (main loop and auxiliary ladder alike).
class ClaudeCodeMissing(RuntimeError):
    """The official Claude Code CLI this transport drives is not installed (or not on PATH)."""
    status_code = 503


class ClaudeCodeLoggedOut(RuntimeError):
    """Claude Code refused before any upstream request because it has no usable login where Hermes runs it."""
    status_code = 401


class ClaudeAPIError(RuntimeError):
    """A failed upstream or native-answered request; status_code is None when there is no HTTP equivalent."""

    def __init__(self, message, status_code=None):
        super().__init__(message)
        self.status_code = status_code


# Native's own error codes for errors it answers without a relayed upstream status.
NATIVE_ERROR_STATUS = {
    'rate_limit': 429,  # plan/session limit ("You've hit your session limit")
    'billing_error': 402,
    'authentication_failed': 401,
    'overloaded': 529,
    'server_error': 503,  # native's code for capacity, 5xx and OAuth-refresh races: transient
}


_SHORT_LIMIT = re.compile(r'upstream rate-limited|temporarily limiting requests|holding outbound sends until', re.I)
_HOLD_UNTIL = re.compile(r'holding outbound sends until (\d{4}-\d\d-\d\dT[\d:.]+Z)')


def rate_limit_wording(message, status, now=None):
    """A short rate limit worded so the engine reads it as one (CH-1, 19 Nov 2026). Anthropic's 429 says "Server is temporarily
    limiting requests (not your usage limit)", and the engine's classifier took the words "usage limit" for an empty account:
    reason billing, never retried, the line held. 197 support and Donna messages were dropped that way in 7 days on Elkiya.
    The relay's hold time ("holding outbound sends until <ISO>") becomes "try again in N seconds", so the turn waits it out.
    Only the relay's and Anthropic's short-limit wording is reworded, whatever the status: a 429 that says the plan's own
    session or weekly limit is used up stays as it is, so the engine moves on instead of waiting (review 21 Nov 2026)."""
    text = str(message or '')
    if not _SHORT_LIMIT.search(text):
        return text
    wait = 60
    holds = _HOLD_UNTIL.findall(text)
    if holds:
        try:
            until = max(datetime.datetime.fromisoformat(h.replace('Z', '+00:00')).timestamp() for h in holds)
            wait = max(1, math.ceil(until - (time.time() if now is None else now)))
        except ValueError:
            pass
    text = re.sub(r'not your usage limit', 'a short limit, the account is fine', text, flags=re.I)
    return f'Rate limit: the AI service asked to wait, try again in {wait} seconds. ' + text


CARRIER = 'claude-subscription-directsdk-experimental.native_assistant'
PREFIX = 'mcp__hermes__'
logger = logging.getLogger(__name__)


class Object(SimpleNamespace):
    def model_dump(self, **_):
        def unpack(v):
            if isinstance(v, Object):
                return {k: unpack(x) for k, x in vars(v).items()}
            if isinstance(v, list):
                return [unpack(x) for x in v]
            return copy.deepcopy(v)
        return unpack(self)


def obj(value):
    if isinstance(value, dict):
        return Object(**{k: copy.deepcopy(v) if k in ('reasoning_details', 'native_usage') else obj(v) for k, v in value.items()})
    if isinstance(value, list):
        return [obj(v) for v in value]
    return value


def projection(message):
    calls = []
    for tc in message.get('tool_calls') or []:
        f = tc['function']
        args = f['arguments']
        calls.append({'id': tc['id'], 'name': f['name'],
                      'input': json.loads(args) if isinstance(args, str) else args})
    return {'content': (message.get('content') or '').strip(), 'tool_calls': calls}


def content_blocks(content):
    if content is None:
        return []
    if isinstance(content, str):
        return [{'type': 'text', 'text': content}] if content else []
    result = []
    for block in content:
        kind = block.get('type')
        if kind == 'text':
            result.append(copy.deepcopy(block))
        elif kind == 'image_url':
            url = block['image_url']['url']
            if url[:8].lower().startswith(('http://', 'https://')):
                # Native routing passes remote URLs through; the transport never fetches. A hint
                # keeps the turn alive where an error would fail every retry of the same history.
                result.append({'type': 'text', 'text': f'[Image not attached: remote URL {url}. '
                               'Call vision_analyze with this URL to see it.]'})
                continue
            if not url.startswith('data:') or ';base64,' not in url:
                raise ValueError('Only base64 data image_url inputs are supported')
            media, data = url[5:].split(';base64,', 1)
            result.append({'type': 'image', 'source': {'type': 'base64', 'media_type': media, 'data': data}})
        elif kind in ('image', 'document', 'tool_result'):
            result.append(copy.deepcopy(block))
        else:
            raise ValueError(f'Unsupported content block: {kind}')
    return result


def prepare_history(messages, names=None):
    system, frames = [], []
    for message in messages:
        role = message.get('role')
        if role in ('system', 'developer'):
            if frames:
                raise ValueError('System/developer messages must precede conversation history')
            if not isinstance(message.get('content'), str):
                raise ValueError('System content must be text')
            system.append(message['content'])
            continue
        if role == 'assistant':
            details = message.get('reasoning_details') or []
            carriers = [d for d in details if isinstance(d, dict) and d.get('type') == CARRIER]
            if carriers:
                if len(carriers) != 1 or carriers[0].get('version') != 1:
                    raise ValueError('Unsupported native assistant carrier version')
                carrier = carriers[0]
                expected = {**carrier['projection'], 'content': carrier['projection']['content'].strip()}
                if projection(message) == expected:
                    for native in carrier['messages']:
                        native = copy.deepcopy(native)
                        # Native sizes its local "Prompt is too long" gate from the newest assistant
                        # message's `usage`. A replayed frame keeps the usage of the request that made it,
                        # so after Hermes compresses the history it still reports the old size and native
                        # refuses locally without sending (#92). `usage` is local metadata, never on the wire.
                        native.pop('usage', None)
                        frames.append({'type': 'assistant', 'message': native})
                    continue
                # Host compaction/hooks own visible history. Never restore stale
                # pre-edit blocks or attach their signatures to rewritten content.
            blocks = content_blocks(message.get('content'))
            for call in projection(message)['tool_calls']:
                # Inverse of the result mapping: a call outside the inventory (#39) replays as the model named it.
                name = call['name']
                if names is None or name in names:
                    name = PREFIX + (names.get(name, name) if isinstance(names, dict) else name)
                blocks.append({'type': 'tool_use', 'id': call['id'], 'name': name, 'input': call['input']})
        elif role == 'tool':
            role = 'user'
            blocks = [{'type': 'tool_result', 'tool_use_id': message['tool_call_id'],
                       'content': message.get('content') if isinstance(message.get('content'), str) else content_blocks(message.get('content'))}]
            if message.get('is_error') is not None:
                blocks[0]['is_error'] = bool(message['is_error'])
        elif role == 'user':
            blocks = content_blocks(message.get('content'))
        else:
            raise ValueError(f'Unsupported message role: {role}')
        if frames and frames[-1]['type'] == role and role == 'user':
            frames[-1]['message']['content'].extend(blocks)
        else:
            frames.append({'type': role, 'message': {'role': role, 'content': blocks}})
    if not frames or frames[-1]['type'] != 'user' or not frames[-1]['message']['content']:
        raise ValueError('History must end in a nonempty user/tool-result message; assistant prefill is unsupported')
    return '\n\n'.join(system), frames


_BANNED_TOP_LEVEL = ('oneOf', 'allOf', 'anyOf')


def normalize_input_schema(schema):
    """Anthropic's validator hard-400s on top-level oneOf/allOf/anyOf and on the null branch of
    nullable unions. The host normalizes both in ``agent.anthropic_message_convert``, but only for
    ``api_mode='messages'``; this transport is ``chat_completions``, so mirror it here. The
    combinators are advisory (handlers re-validate their arguments); nested unions stay untouched."""
    from tools.schema_sanitizer import strip_nullable_unions
    normalized = strip_nullable_unions(schema, keep_nullable_hint=False)
    if any(key in normalized for key in _BANNED_TOP_LEVEL):
        normalized = {k: v for k, v in normalized.items() if k not in _BANNED_TOP_LEVEL}
        normalized.setdefault('type', 'object')
    if normalized.get('type') == 'object' and not isinstance(normalized.get('properties'), dict):
        normalized = {**normalized, 'properties': {}}
    return normalized


def request_body(kwargs):
    allowed = {'model', 'messages', 'tools', 'stream', 'stream_options', 'max_tokens', 'max_completion_tokens',
               'temperature', 'top_p', 'stop', 'extra_body', 'extra_headers', 'timeout', 'tool_choice', 'parallel_tool_calls', 'n', 'response_format'}
    unknown = set(kwargs) - allowed
    if unknown:
        raise ValueError('Unsupported request parameters: ' + ', '.join(sorted(unknown)))
    # Hermes Relay attaches host tracing to chat-completions clients. Keep it host-local:
    # never project it into generation fields or override the official CLI's identity.
    # aqeelOS (11 Nov 2026): the billion-context plugin stamps its own x-bili-* metadata on every
    # request; it is host-local too and is never forwarded, so it is accepted like traceparent.
    # Anything else (Authorization, API keys, custom identity headers) still fails closed.
    headers = kwargs.get('extra_headers')
    if headers is not None and (not isinstance(headers, dict) or any(
            not isinstance(key, str) or not isinstance(value, str)
            or not (key.lower() == 'traceparent' or key.lower().startswith('x-bili-'))
            for key, value in headers.items())):
        raise ValueError('extra_headers supports host traceparent metadata only')
    if kwargs.get('n', 1) != 1 or kwargs.get('tool_choice', 'auto') not in ('auto', None):
        raise ValueError('Only n=1 and tool_choice=auto are supported')
    if kwargs.get('parallel_tool_calls') is False:
        raise ValueError('parallel_tool_calls=False is unsupported')
    if kwargs.get('stream_options') not in (None, {}, {'include_usage': True}, {'include_usage': False}):
        raise ValueError('Unsupported stream_options')
    extra = kwargs.get('extra_body')
    if extra is None:
        extra = {}
    if not isinstance(extra, dict):
        raise ValueError('extra_body must be an object')
    unknown_extra = set(extra) - {'max_tokens', 'temperature', 'top_p', 'stop_sequences', 'reasoning', 'response_format'}
    if unknown_extra:
        raise ValueError('Unsupported extra_body fields: ' + ', '.join(sorted(unknown_extra)))
    body = copy.deepcopy(extra)
    reasoning = body.pop('reasoning', None)
    if reasoning is not None:
        if not isinstance(reasoning, dict) or set(reasoning) - {'enabled', 'effort'}:
            raise ValueError('reasoning supports enabled and effort only')
        if 'enabled' in reasoning and type(reasoning['enabled']) is not bool:
            raise ValueError('reasoning.enabled must be boolean')
        from agent.reasoning_effort import clamp_effort
        effort = clamp_effort(reasoning.get('effort'), ('none', 'low', 'medium', 'high', 'xhigh', 'max'))
        if effort not in (None, 'none', 'low', 'medium', 'high', 'xhigh', 'max'):
            raise ValueError('Unsupported native reasoning effort')
        if reasoning.get('enabled') is False or effort == 'none':
            if accepts_thinking_disable(kwargs.get('model')):
                body['thinking'] = {'type': 'disabled'}
                # Native clear-thinking context edits are invalid when thinking is disabled.
                body['context_management'] = {'edits': []}
        else:
            # Routes without adaptive thinking (Haiku 4.5) 400 on the block; their own
            # default thinking plus the effort signal below stand in for it.
            if reasoning.get('enabled') is True and supports_adaptive_thinking(kwargs.get('model')):
                body['thinking'] = {'type': 'adaptive'}
            if effort:
                body['output_config'] = {'effort': effort}
    response_format = kwargs.get('response_format', body.pop('response_format', None))
    if response_format and response_format.get('type') != 'text':
        if response_format.get('type') != 'json_schema':
            raise ValueError('Only json_schema structured output is supported')
        schema = response_format.get('json_schema', {}).get('schema')
        if not isinstance(schema, dict):
            raise ValueError('response_format requires a JSON Schema object')
        body.setdefault('output_config', {})['format'] = {'type': 'json_schema', 'schema': schema}
    for key in ('max_tokens', 'temperature', 'top_p'):
        if kwargs.get(key) is not None:
            body[key] = kwargs[key]
    if kwargs.get('max_completion_tokens') is not None:
        if 'max_tokens' in body:
            raise ValueError('Specify only one output-token limit')
        body['max_tokens'] = kwargs['max_completion_tokens']
    if kwargs.get('stop') is not None:
        stop = kwargs['stop']
        body['stop_sequences'] = [stop] if isinstance(stop, str) else stop
    for key in ('temperature', 'top_p'):
        if key in body and (isinstance(body[key], bool) or not isinstance(body[key], (int, float)) or not math.isfinite(body[key]) or not 0 <= body[key] <= 1):
            raise ValueError(f'{key} must be finite and between zero and one')
        # Subscription models reject sampling controls, including Hermes' title
        # generator default. Match the host's sampling-forbidden model behavior.
        body.pop(key, None)
    if 'max_tokens' in body and (type(body['max_tokens']) is not int or body['max_tokens'] < 1):
        raise ValueError('max_tokens must be a positive integer')
    if 'stop_sequences' in body and (not isinstance(body['stop_sequences'], list) or not all(isinstance(x, str) and x for x in body['stop_sequences'])):
        raise ValueError('stop_sequences must be a list of nonempty strings')
    manifest, tools, names = [], [], {}
    native_names = {}
    for tool in kwargs.get('tools') or []:
        if tool.get('type') != 'function':
            raise ValueError('Only function tools are supported')
        f = tool['function']
        name = f['name']
        if not isinstance(name, str) or not re.fullmatch(r'[A-Za-z0-9_-]{1,64}', name) or name in names:
            raise ValueError('Tool names must be unique ASCII identifiers of at most 64 characters')
        if f.get('strict'):
            raise ValueError('Strict function schemas are unsupported')
        native_name = name if len(name) <= 50 else name[:41] + '_' + hashlib.sha256(name.encode()).hexdigest()[:8]
        if native_name in native_names:
            raise ValueError(f'Tool name collision: {name!r} and {native_names[native_name]!r} map to {native_name!r}')
        names[name] = native_name
        native_names[native_name] = name
        schema, description = f.get('parameters', {'type': 'object'}), f.get('description', '')
        if not isinstance(schema, dict) or not isinstance(description, str):
            raise ValueError('Tool schema must be an object and description a string')
        # The manifest (inert MCP server) and the request body must advertise the same shape.
        schema = normalize_input_schema(schema)
        manifest.append({'name': native_name, 'description': description, 'inputSchema': schema})
        tools.append({'name': PREFIX + native_name, 'description': description, 'input_schema': schema})
    body['tools'] = tools
    encoded = json.dumps(body, separators=(',', ':'), allow_nan=False)
    return encoded, manifest, names


class Request:
    def __init__(self, client):
        self.client, self.process = client, None
        self.stream = None
        self.cancelled = threading.Event()
        self.admission = None
        self.lock = threading.Lock()

    def cancel(self):
        self.cancelled.set()
        if self.admission is not None:
            self.admission.abort()
        with self.lock:
            if self.process is not None:
                kill_process_tree(self.process)

    def spawn(self, command, *, stdin=subprocess.DEVNULL, **kwargs):
        with self.lock:
            if self.cancelled.is_set():
                raise RuntimeError('Claude request cancelled')
            self.process = subprocess.Popen(command, stdin=stdin, **kwargs, **_own_process_group())
        return self.process

    def adopt(self, native):
        """Take over a standby native as if spawned here: from now on cancel() kills its tree."""
        with self.lock:
            if not self.cancelled.is_set():
                self.process = native.process
                return
        native.discard()
        raise RuntimeError('Claude request cancelled')


def _own_process_group():
    """Popen kwargs that put native (and the node/cmd children it spawns) in a group we can kill as one."""
    if os.name == 'nt':
        return {'creationflags': subprocess.CREATE_NEW_PROCESS_GROUP}
    return {'start_new_session': True}


def kill_process_tree(process):
    """Kill native and every descendant: the npm shim is cmd.exe -> node on Windows, and a plain
    Popen.kill() would orphan the node child that holds the real request open."""
    if process.poll() is not None:
        return
    if os.name == 'nt':
        subprocess.run(['taskkill', '/F', '/T', '/PID', str(process.pid)], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, check=False)
        return
    try:
        os.killpg(process.pid, signal.SIGKILL)  # windows-footgun: ok — the nt branch above never reaches this line
    except (ProcessLookupError, PermissionError):
        # ESRCH: already gone. EPERM: macOS answers killpg with EPERM once the group leader is a zombie.
        pass


# Node, cmd.exe and Claude Code's own config lookup need these even when the caller hands us a
# deliberately minimal environment; without SystemRoot a Windows child cannot even open a socket.
_WINDOWS_ESSENTIALS = ('SYSTEMROOT', 'SYSTEMDRIVE', 'COMSPEC', 'PATHEXT', 'TEMP', 'TMP', 'USERPROFILE', 'APPDATA', 'LOCALAPPDATA', 'PROGRAMDATA')


def _with_windows_essentials(env):
    if os.name != 'nt':
        return env
    present = {key.upper() for key in env}
    for key, value in os.environ.items():
        if key.upper() in _WINDOWS_ESSENTIALS and key.upper() not in present:
            env[key] = value
    return env


def _with_login_identity(env):
    """Carry the login identity Claude Code's local check reads into the child env.

    Without ``USER`` a perfectly logged-in CLI reports ``loggedIn: false`` - instantly, with
    empty stderr and no upstream request (#44; confirmed with ``claude auth status`` in the
    issue thread). A supervised gateway (launchd background, containers, cron) or a filtered
    env dict can omit it even when the process itself has one, so derive it before spawn:
    from the parent environment, else from the running uid on POSIX.
    """
    if os.name == 'nt':
        name = env.get('USERNAME') or env.get('USER') or os.environ.get('USERNAME') or ''
        if name:
            env.setdefault('USERNAME', name)
            env.setdefault('USER', name)
        return env
    name = env.get('USER') or os.environ.get('USER') or ''
    if not name:
        try:
            import pwd
            name = pwd.getpwuid(os.getuid()).pw_name
        except (ImportError, KeyError):
            name = ''
    if name:
        env.setdefault('USER', name)
        env.setdefault('LOGNAME', name)
    return env


def _stderr_tail(native_stderr):
    """The first native stderr lines, for the raised error - a gateway-only failure with
    stderr sent to DEVNULL is undiagnosable (#44): the reporter had to patch the plugin to
    learn the stream was empty."""
    text = ' '.join(line.strip() for line in native_stderr if line.strip())
    return f' (native stderr: {text[:400]})' if text else ''


class Stream:
    def __init__(self, iterator, request):
        self.iterator, self.request = iterator, request
        self._advancing = threading.Lock()
        request.stream = weakref.ref(self)
    def __iter__(self):
        return self
    def __next__(self):
        with self._advancing:
            return next(self.iterator)
    def close(self):
        self.request.cancel()
        # An active consumer unwinds itself after cancellation. A paused/unstarted
        # generator has no active owner and can be finalized here.
        if self._advancing.acquire(blocking=False):
            try:
                self.iterator.close()
                with self.request.client._lock:
                    self.request.client._requests.discard(self.request)
            finally:
                self._advancing.release()
    def __enter__(self):
        return self
    def __exit__(self, *_):
        self.close()


class AsyncStream:
    def __init__(self, stream):
        self.stream = stream
    def __aiter__(self):
        return self
    async def __anext__(self):
        def advance():
            try:
                return True, next(self.stream)
            except StopIteration:
                return False, None
        try:
            present, item = await asyncio.to_thread(advance)
        except asyncio.CancelledError:
            self.stream.close()
            raise
        if not present:
            raise StopAsyncIteration
        return item
    async def aclose(self):
        self.stream.close()
    async def __aenter__(self):
        return self
    async def __aexit__(self, *_):
        await self.aclose()


def _private_dir(path):
    """Our own real directory, closed to others; hosts without a uid only get the type check."""
    info = os.lstat(path)
    return stat.S_ISDIR(info.st_mode) and (not hasattr(os, 'getuid') or (info.st_uid == os.getuid() and not info.st_mode & 0o077))


def _tighten(path):
    """Close a directory this process just created. Some filesystems hand back a fresh 0700 mkdir as
    0770, and _private_dir would then refuse our own directory on the next request, moving the cwd
    every time. One found open is never tightened or adopted. The mode changes through a descriptor
    opened without following links: a parent others can write lets them swap a symlink in after the
    mkdir, and chmod by name would then change whatever file of ours it points at. Best effort; the
    _private_dir check that follows decides."""
    if hasattr(os, 'getuid'):
        try:
            fd = os.open(path, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW)
        except OSError:
            return path
        try:
            os.fchmod(fd, 0o700)
        except OSError:
            pass
        finally:
            os.close(fd)
    return path


def _create_private(path):
    """Create path closed to others; False when something already sits there."""
    try:
        os.makedirs(path, mode=0o700)
    except FileExistsError:
        return False
    _tighten(path)
    return True


def shared_workdir():
    """One native cwd for every client of this OS user, or None to fall back to a private one.

    Native writes its cwd into the environment block of every request (message 1 on Opus 5.5), so a
    per-client directory moved the prompt-cache prefix whenever Hermes built a new client (#14, #43).
    The path sits in a tempdir others may share: it must be our own real directory, closed to others,
    in a parent nobody else can rename it out of. The utime keeps Hermes' 24h scratch prune off it.
    """
    if not hasattr(os, 'getuid'):
        return None
    path = Path(tempfile.gettempdir()) / f'claude-directsdk-cwd-{os.getuid()}'
    try:
        parent = path.parent.stat().st_mode
        if parent & 0o022 and not parent & stat.S_ISVTX:
            return None
        _create_private(path)
        if not _private_dir(path):
            return None
        os.utime(path)
    except OSError:
        return None
    return str(path)


_process_cwd = None
_process_cwd_lock = threading.Lock()


def process_workdir():
    """One private cwd for every client in this process when the shared one is refused.

    Hermes builds new clients for new chats, auxiliary calls and background review; a cwd per client
    moved message 1 for each of them, so none could reuse the conversation's cached prefix. The
    directory is as private as a per-client one (our mkdtemp, checked on every use); it only lives as
    long as the process. Recreated at the same path after a prune, never adopted when someone else
    recreated it.
    """
    global _process_cwd
    with _process_cwd_lock:
        if _process_cwd is not None:
            # A predictable path in a shared tempdir: never adopt one someone else recreated.
            try:
                _create_private(_process_cwd)
                ours = _private_dir(_process_cwd)
            except OSError:
                ours = False
            if ours:
                os.utime(_process_cwd)
                return _process_cwd
        _process_cwd = _tighten(tempfile.mkdtemp(prefix='claude-directsdk-cwd-'))
        atexit.register(shutil.rmtree, _process_cwd, ignore_errors=True)
        return _process_cwd


# aqeelOS (14 Nov 2026): warm standby natives. Every model call spawned a fresh `claude -p`; on the loaded
# Elkiya box (load 18-27 on 12 cores) a 22k-token call with a 26-token answer took 4-11 s, two per chat
# reply. Most of the difference with other providers is native's start-up (node, its bundle, the inert MCP
# handshake), paid before the first replay acknowledgment. A live native cannot be reused for the next call:
# after a tool_use under --max-turns 1 it already holds its own "permission denied" tool_result (and its
# per-request context), so Hermes' real result would be a second answer to the same tool_use (checked
# offline against a mock Messages API on native 2.1.321). Instead, while a call waits on the model, a
# standby is started from exactly the same inputs and left blocking on stdin, where it holds no
# conversation state. The next call whose inputs hash the same adopts it and replays its history as
# usual. Anything that differs (model, effort, system prompt, tools, body, env, cwd, timeout, binary)
# misses and spawns cold, exactly as before.
WARM_ENV, WARM_MAX_ENV, WARM_IDLE_ENV = ('CLAUDE_SUBSCRIPTION_DIRECTSDK_WARM', 'CLAUDE_SUBSCRIPTION_DIRECTSDK_WARM_MAX',
                                         'CLAUDE_SUBSCRIPTION_DIRECTSDK_WARM_IDLE_SECONDS')


def warm_settings():
    """(on, most standbys, idle seconds), read per call from the gateway's own environment. On by default."""
    on = os.environ.get(WARM_ENV, '1').strip().lower() not in ('0', 'false', 'no', 'off')
    try:
        most = int(os.environ.get(WARM_MAX_ENV, '4'))
    except ValueError:
        most = 4
    try:
        idle = float(os.environ.get(WARM_IDLE_ENV, '300'))
    except ValueError:
        idle = 300.0
    if not math.isfinite(idle) or idle <= 0:
        idle = 300.0
    return on and most > 0, max(most, 0), idle


WARM_KEEP_ENV = 'CLAUDE_SUBSCRIPTION_DIRECTSDK_WARM_KEEP_SECONDS'


def warm_keep():
    """Seconds a key stays kept warm after its last use (aqeelOS, 14 Nov 2026): when its standby reaches its idle
    time, a fresh one replaces it instead of the key going cold, so the first message after a pause (a new chat's
    "Hi") skips native's start-up too (2-4 s of the 5 s a bare call took on the box). 7200 by default; 0 = off."""
    try:
        keep = float(os.environ.get(WARM_KEEP_ENV, '7200'))
    except ValueError:
        keep = 7200.0
    return keep if math.isfinite(keep) and keep > 0 else 0.0


# aqeelOS (13 Dec 2026) counts the live `claude` processes to keep background runs from filling the engine (app/run-queue.mjs). A standby
# looks like a working native from outside, so it carries this file in its own folder, dated when its key was last used; the file goes
# before the standby gets a question. A process without the file counts as working.
STANDBY_MARK = 'standby'


def _spawn_detached(command, **kwargs):
    return subprocess.Popen(command, **kwargs, **_own_process_group())


def warm_key(command, env, cwd, upstream, timeout, files):
    """Everything a spawn depends on, hashed. The native binary's identity is part of it, so a
    `claude update` never hands an old standby to a new call."""
    try:
        info = os.stat(command[0])
        binary = [info.st_mtime_ns, info.st_size, info.st_ino]
    except (OSError, IndexError):
        binary = None
    blob = json.dumps([command, sorted(env.items()), cwd, upstream, timeout, sorted(files.items()), binary], separators=(',', ':'))
    return hashlib.sha256(blob.encode('utf-8', 'surrogatepass')).hexdigest()


class Native:
    """One spawned native with its own files, admission relay and pipe readers.

    A request either builds one now (cold) or adopts a standby the pool built earlier from the same
    inputs (warm); both go through this constructor, so the child a request talks to is the same
    either way and only its start time differs. The relay starts without a queried frame; the request
    sets it before writing any frame."""

    def __init__(self, files, build_command, env, cwd, upstream, timeout, spawn, key=None):
        self.key, self.process, self.admission, self.reader, self.err_drain = key, None, None, None, None
        self.stderr, self.events = deque(maxlen=40), queue.Queue()
        self.born, self.expires, self._released = time.monotonic(), None, False
        # Per-request files only; native runs in the stable cwd from _workdir.
        self.root = Path(tempfile.mkdtemp(prefix='claude-directsdk-'))
        try:
            for name, text in files.items():
                (self.root / name).write_text(text, encoding='utf-8')
            self.admission = Admission(upstream, timeout)
            child_env = dict(env, ANTHROPIC_BASE_URL=self.admission.url)
            self.process = spawn(build_command(self.root), stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True, encoding='utf-8', cwd=cwd, env=child_env)
        except BaseException:
            self.discard()
            raise
        p = self.process

        # Native's stderr is diagnosis, not noise: a gateway-only failure (issue #44)
        # previously vanished into DEVNULL, and the reporter had to patch the plugin to
        # learn the stream was empty. Drain on a thread so the child never blocks.
        def drain_err():
            try:
                for line in p.stderr:
                    self.stderr.append(line)
            except Exception:
                pass
            finally:
                try:
                    p.stderr.close()
                except Exception:
                    pass

        def read():
            try:
                for line in p.stdout:
                    self.events.put(json.loads(line))
            except Exception as error:
                self.events.put(error)
            finally:
                # The consumer may close while paused at a yielded chunk.
                # Reaping belongs to this owner thread, never cancel().
                p.wait()
                self.events.put(None)
        self.err_drain = threading.Thread(target=drain_err, daemon=True)
        self.err_drain.start()
        self.reader = threading.Thread(target=read, daemon=True)
        self.reader.start()

    def usable(self):
        """A standby is handed out only while it still waits on stdin with an untouched relay."""
        a = self.admission
        return self.process.poll() is None and not a.used and not a.denied and not a.cancelled and time.monotonic() < self.expires

    def mark_standby(self, used):
        """Say this native only waits: STANDBY_MARK, dated `used` (monotonic), the last use of its key."""
        try:
            mark = self.root / STANDBY_MARK
            mark.touch()
            then = time.time() - max(0.0, time.monotonic() - used)
            os.utime(mark, (then, then))
        except OSError as error:
            logger.info('claude native standby not marked: %s', error)

    def release(self):
        """End of a request (its tree is already killed): close the relay, reap, close pipes, drop files."""
        if self._released:
            return
        self._released = True
        try:
            if self.admission is not None:
                self.admission.close()
            p = self.process
            if p is not None:
                p.wait(timeout=5)
                if self.reader is not None:
                    self.reader.join(timeout=5)
                for pipe in (p.stdin, p.stdout):
                    if pipe and not pipe.closed:
                        pipe.close()
        finally:
            # Windows stragglers can still hold these open for a moment; cleanup must not fail the request.
            shutil.rmtree(self.root, ignore_errors=True)

    def discard(self):
        """Kill the whole tree and release; for standbys and half-built natives, never raises."""
        try:
            if self.process is not None:
                kill_process_tree(self.process)
            self.release()
        except Exception:
            pass


class WarmPool:
    """Idle standby natives by spawn key: at most one per key, at most `most` in all (oldest
    dropped first), each killed after `idle` seconds unused, every one killed at exit."""

    def __init__(self):
        self.lock = threading.Condition()
        self.idle, self.starting, self.janitor, self.closed = {}, set(), None, False
        # key -> [factory, most, idle, last use]: what renews a standby that reached its idle time (warm_keep)
        self.recent = {}

    def __len__(self):
        with self.lock:
            return len(self.idle)

    def take(self, key):
        with self.lock:
            native = self.idle.pop(key, None)
            if key in self.recent:
                self.recent[key][3] = time.monotonic()
            self.lock.notify_all()
        if native is None:
            return None
        if not native.usable():
            native.discard()
            return None
        try:
            (native.root / STANDBY_MARK).unlink(missing_ok=True)
        except OSError:
            native.discard()   # it would work while aqeelOS takes it for idle; a cold start is the safe answer
            return None
        return native

    def offer(self, key, factory, most, idle, renew=False):
        """Start a standby for key on a background thread unless one is there or on its way.
        A call's offer marks the key as used now; a renewal (the janitor's) does not, so a key goes cold once
        nobody has used it for warm_keep() seconds."""
        with self.lock:
            if self.closed:
                return False
            if not renew:
                self.recent[key] = [factory, most, idle, time.monotonic()]
            if key in self.idle or key in self.starting:
                return False
            self.starting.add(key)
        threading.Thread(target=self._start, args=(key, factory, most, idle), daemon=True, name='claude-directsdk-warm').start()
        return True

    def _start(self, key, factory, most, idle):
        try:
            native = factory()
        except Exception as error:
            with self.lock:
                self.starting.discard(key)
            logger.info('claude native standby not started: %s', error)
            return
        surplus = []
        with self.lock:
            self.starting.discard(key)
            if self.closed or key in self.idle:
                surplus.append(native)
            else:
                native.expires = time.monotonic() + idle
                native.mark_standby(self.recent[key][3] if key in self.recent else time.monotonic())
                self.idle[key] = native
                while len(self.idle) > most:
                    surplus.append(self.idle.pop(next(iter(self.idle))))
                if self.janitor is None:
                    self.janitor = threading.Thread(target=self._sweep, daemon=True, name='claude-directsdk-warm-janitor')
                    self.janitor.start()
                self.lock.notify_all()
        for extra in surplus:
            extra.discard()

    def _sweep(self):
        """Kill standbys past their idle time (or already dead); exits when none are left."""
        while True:
            with self.lock:
                while True:
                    if not self.idle:
                        self.janitor = None
                        return
                    now = time.monotonic()
                    stale = [key for key, n in self.idle.items() if n.expires <= now or n.process.poll() is not None]
                    if stale:
                        stale = [self.idle.pop(key) for key in stale]
                        break
                    self.lock.wait(min(30.0, min(n.expires for n in self.idle.values()) - now))
            keep, now = warm_keep(), time.monotonic()
            renew = []
            with self.lock:
                for key in [k for k, r in self.recent.items() if not keep or now - r[3] >= keep]:
                    del self.recent[key]
                if not self.closed:
                    renew = [(native.key, *self.recent[native.key][:3]) for native in stale if native.key in self.recent]
            for native in stale:
                native.discard()
            # a key used within warm_keep() gets a fresh standby instead of going cold
            for key, factory, most, idle in renew:
                self.offer(key, factory, most, idle, renew=True)

    def clear(self):
        with self.lock:
            natives = list(self.idle.values())
            self.idle.clear()
            self.lock.notify_all()
        for native in natives:
            native.discard()

    def close(self):
        with self.lock:
            self.closed = True
            self.recent.clear()
        self.clear()


_WARM = WarmPool()
atexit.register(_WARM.close)


class Client:
    HERMES_SKIP_TRANSPORT_WRAP = True
    HERMES_SKIP_ASYNC_WRAP = True

    def __init__(self, command=None, args=None, env=None, timeout=180, **_):
        # Hermes snapshots routing metadata from client-shaped objects; this is not a credential.
        self.api_key = 'external-process'
        self.base_url = 'process://claude-subscription-directsdk-experimental'
        self.env = dict(env) if env is not None else None
        source_env = self.env if self.env is not None else os.environ
        command = command or source_env.get('CLAUDE_SUBSCRIPTION_DIRECTSDK_COMMAND') or 'claude'
        self.command = ([command] if isinstance(command, str) else list(command)) + list(args or [])
        self.timeout = timeout if isinstance(timeout, (int, float)) else 180
        self._lock, self._requests, self._closed = threading.Lock(), set(), False
        self.chat = SimpleNamespace(completions=SimpleNamespace(create=self.create))

    def cancel(self):
        """Fast cross-thread cancellation: signal owned groups; never close caller-thread FDs."""
        with self._lock:
            requests = tuple(self._requests)
        for request in requests:
            request.cancel()

    def close(self):
        with self._lock:
            self._closed = True
            requests = tuple(self._requests)
        for request in requests:
            stream = request.stream() if request.stream else None
            if stream is not None:
                stream.close()
            else:
                request.cancel()

    def _workdir(self):
        """The shared cwd, else the one private cwd of this process."""
        return shared_workdir() or process_workdir()

    def create(self, **kwargs):
        # Hermes' auxiliary seam returns this same object and awaits create. A running loop alone
        # does not mean the caller awaits: Hermes' NeMo Relay managed execution runs the agent's
        # *sync* provider callback inside asyncio.run, and a coroutine handed back there is never
        # awaited (TypeError in relay_llm._jsonable). Go async only for a coroutine caller.
        try:
            asyncio.get_running_loop()
        except RuntimeError:
            pass
        else:
            caller = sys._getframe(1).f_code.co_flags
            if caller & (inspect.CO_COROUTINE | inspect.CO_ASYNC_GENERATOR | inspect.CO_ITERABLE_COROUTINE):
                return self._acreate(**kwargs)
        return self._create(**kwargs)

    async def _acreate(self, **kwargs):
        task = asyncio.create_task(asyncio.to_thread(self._create, **kwargs))
        try:
            result = await task
            return AsyncStream(result) if kwargs.get('stream') else result
        except asyncio.CancelledError:
            self.cancel()
            raise

    def _create(self, **kwargs):
        body, manifest, names = request_body(kwargs)
        system, frames = prepare_history(kwargs.get('messages', []), names)
        if not isinstance(kwargs.get('model'), str) or not kwargs['model']:
            raise ValueError('model is required')
        request = Request(self)
        with self._lock:
            if self._closed:
                raise RuntimeError('Claude client is closed')
            self._requests.add(request)
        stream = Stream(self._run(request, kwargs, body, manifest, names, system, frames), request)
        if kwargs.get('stream'):
            return stream
        try:
            for chunk in stream:
                if hasattr(chunk, '_response'):
                    return chunk._response
            raise RuntimeError('Native response missing')
        finally:
            stream.close()

    def _run(self, request, kwargs, body, manifest, names, system, frames):
        hermes_names = {native: hermes for hermes, native in names.items()}
        child = None
        mode, started, sent_at, first_at, standby_age = 'cold', time.monotonic(), None, None, None
        try:
            timeout = kwargs.get('timeout', self.timeout)
            timeout = getattr(timeout, 'read', timeout)
            if not isinstance(timeout, (int, float)) or timeout <= 0:
                raise ValueError('timeout must be positive seconds')
            interpreter, inert = sys.executable, str(Path(__file__).with_name('inert_mcp.py'))
            env = _with_login_identity(_with_windows_essentials(dict(self.env if self.env is not None else os.environ)))
            if self.env is None:
                conflicts = [key for key in ('ANTHROPIC_API_KEY', 'ANTHROPIC_AUTH_TOKEN', 'ANTHROPIC_BASE_URL', 'ANTHROPIC_FOUNDRY_API_KEY') if env.get(key)]
                conflicts += [key for key in ('CLAUDE_CODE_USE_BEDROCK', 'CLAUDE_CODE_USE_VERTEX', 'CLAUDE_CODE_USE_FOUNDRY') if env.get(key, '').lower() not in ('', '0', 'false', 'no', 'off')]
                if conflicts:
                    raise ValueError('OAuth provider refuses conflicting native auth/backend overrides: ' + ', '.join(conflicts))
            # Fail with the install hint, not a Popen FileNotFoundError, when Claude Code is absent.
            resolved = resolve_claude(self.command, env)
            if resolved is None:
                raise ClaudeCodeMissing(INSTALL_HINT)
            apply_config_dir(env)
            # An inherited effort level would override the --effort Hermes passes below.
            for key in ('CLAUDE_CODE_EXTRA_BODY', 'CLAUDE_CODE_EFFORT_LEVEL'):
                env.pop(key, None)
            env.update(ENABLE_TOOL_SEARCH='false', CLAUDE_CODE_MAX_RETRIES='0', DISABLE_AUTO_COMPACT='1', DISABLE_COMPACT='1')
            # Telemetry and feature flags follow the user's claude_code_telemetry setting, read per spawn.
            apply_traffic_policy(env)
            # Hermes owns budgets; native's replayed reminder invalidates cached history.
            env['CLAUDE_CODE_TOTAL_TOKENS_REMINDER'] = 'off'
            # The relay (Native) replaces ANTHROPIC_BASE_URL with its own loopback route.
            upstream = env.get('ANTHROPIC_BASE_URL', 'https://api.anthropic.com')
            # Native settings apply env inside the process, avoiding execve's
            # per-argument/environment-string limit for full Hermes schemas.
            files = {'tools.json': json.dumps(manifest), 'settings.json': json.dumps({'env': {'CLAUDE_CODE_EXTRA_BODY': body}}), 'system.md': system}
            parsed = json.loads(body)
            if 'max_tokens' in parsed:
                env['CLAUDE_CODE_MAX_OUTPUT_TOKENS'] = str(parsed['max_tokens'])
            # Native appends a per-turn effort message at its own level (the CLI default unless
            # --effort is given), which overrides the top-level output_config.effort from the extra body.
            effort = parsed.get('output_config', {}).get('effort')
            model = native_model(kwargs['model'])

            def build_command(root):
                mcp = {'mcpServers': {'hermes': {'command': interpreter, 'args': [inert, str(root / 'tools.json')]}}}
                # The resolved path matters on Windows: CreateProcess finds claude.exe on PATH but not the npm claude.cmd shim.
                return resolved + ['-p', '--model', model, '--input-format', 'stream-json', '--output-format', 'stream-json', '--verbose', '--include-partial-messages', '--tools', '', '--system-prompt-file', str(root / 'system.md'), '--settings', str(root / 'settings.json'), '--setting-sources', '', '--strict-mcp-config', '--disable-slash-commands', '--max-turns', '1', '--permission-mode', 'dontAsk', '--no-session-persistence', '--mcp-config', json.dumps(mcp)] + (['--effort', effort] if effort else [])
            cwd = self._workdir()
            warm, most, idle = warm_settings()
            key = warm_key(build_command(Path('<request>')), env, cwd, upstream, timeout, files) if warm else None
            child = _WARM.take(key) if warm else None
            if child is not None:
                mode, standby_age = 'warm', time.monotonic() - child.born
                request.adopt(child)
            else:
                child = Native(files, build_command, env, cwd, upstream, timeout, request.spawn, key)
            request.admission = child.admission
            if request.cancelled.is_set():
                request.admission.abort()
            # The queried frame lets the relay keep the cache breakpoint off native's per-request context.
            request.admission.queried = frames[-1]['message']['content']
            p, native_stderr, events = child.process, child.stderr, child.events
            deadline = time.monotonic() + timeout
            def receive():
                nonlocal deadline
                while True:
                    if request.cancelled.is_set():
                        raise RuntimeError('Claude request cancelled')
                    remaining = deadline - time.monotonic()
                    if remaining <= 0:
                        raise TimeoutError('Claude request timed out')
                    try:
                        event = events.get(timeout=min(remaining, .2))
                    except queue.Empty:
                        continue
                    if isinstance(event, Exception):
                        # The offending stdout line is the whole diagnosis (a shim banner, a stray print); keep it.
                        raise RuntimeError('Invalid native stream-json output: ' + repr((getattr(event, 'doc', None) or str(event))[:300]) + _stderr_tail(native_stderr)) from event
                    deadline = time.monotonic() + timeout
                    return event
            for index, frame in enumerate(frames):
                frame = copy.deepcopy(frame)
                if frame['type'] == 'user' and index < len(frames) - 1:
                    frame['shouldQuery'] = False
                p.stdin.write(json.dumps(frame, allow_nan=False) + '\n')
                p.stdin.flush()
                if frame.get('shouldQuery') is False:
                    while True:
                        ack = receive()
                        if ack is None:
                            raise RuntimeError('Native exited before replay acknowledgment')
                        if ack.get('type') == 'result':
                            if ack.get('num_turns') != 0 or ack.get('is_error'):
                                raise RuntimeError('Native history replay not supported: expected zero-turn acknowledgment')
                            break
            p.stdin.close()
            sent_at = time.monotonic()
            # Start the next call's native now, while this one waits on the model, so its start-up is off
            # the critical path. Only agent-loop calls (with tools) get one: a title or compression call
            # is rarely followed by another with the same inputs.
            if warm and manifest:
                _WARM.offer(key, lambda: Native(files, build_command, env, cwd, upstream, timeout, _spawn_detached, key), most, idle)
            assistants, results, stopped, emitted = [], [], False, ''
            native_error = native_error_code = None
            while True:
                event = receive()
                if event is None:
                    break
                kind = event.get('type')
                if first_at is None and kind == 'stream_event':
                    first_at = time.monotonic()
                if kind == 'assistant':
                    if event.get('error') or event.get('message', {}).get('error'):
                        detail = '\n'.join(b.get('text', '') for b in event.get('message', {}).get('content', []) if b.get('type') == 'text')
                        native_error, native_error_code = detail, event.get('error')
                    else:
                        assistants.append(event['message'])
                elif kind == 'result':
                    results.append(event)
                elif kind == 'stream_event':
                    native = event['event']
                    if native['type'] == 'message_stop':
                        stopped = True
                    delta = native.get('delta', {})
                    if delta.get('type') == 'text_delta':
                        emitted += delta['text']
                        yield self._chunk(kwargs['model'], {'content': delta['text']})
                    elif delta.get('type') == 'thinking_delta':
                        yield self._chunk(kwargs['model'], {'reasoning_content': delta['thinking']})
            p.wait(timeout=max(.1, deadline-time.monotonic()))
            child.reader.join(timeout=1)
            child.err_drain.join(timeout=1)
            if request.cancelled.is_set():
                raise RuntimeError('Claude request cancelled')
            admission = request.admission
            if admission.used:
                if admission.status != 200 or not admission.capture.complete:
                    # Native's last error is the admission denial; name the first attempt's outcome so reports are diagnosable.
                    first = f'first upstream attempt: status {admission.status}, capture ' + ('complete' if admission.capture.complete else 'incomplete') + (f', relay failure {admission.failure}' if admission.failure else '') + f', native retries denied: {admission.denied}'
                    if admission.error_text():
                        first += ', upstream said: ' + admission.error_text()[:500]
                    # The first attempt's real HTTP status; a 200 cut short or a relay failure has none.
                    status = admission.status if isinstance(admission.status, int) and admission.status >= 400 else None
                    raise ClaudeAPIError(rate_limit_wording(f'Incomplete upstream response ({first})' + (': ' + native_error if native_error else ''), status), status)
                assistants = [admission.capture.message]
                stopped = True
            native_failure_handled = admission.denied or (admission.used and assistants[0].get('stop_reason') == 'refusal')
            if native_error and not native_failure_handled:
                if native_error_code == 'authentication_failed' and not admission.used:
                    # No usable login where Hermes runs native: it refuses before any upstream request; only its /api/hello pre-flight reaches the relay.
                    raise ClaudeCodeLoggedOut(f'{LOGGED_OUT_HINT} (native: {native_error}){_stderr_tail(native_stderr)}')
                raise ClaudeAPIError('Native API error: ' + native_error, NATIVE_ERROR_STATUS.get(str(native_error_code)))
            if len(results) != 1 or not assistants or not stopped:
                raise RuntimeError('Incomplete native response: assistant, message_stop and one result required')
            final = results[0]
            blocks = [b for a in assistants for b in a['content']]
            calls = []
            for block in blocks:
                if block.get('type') == 'tool_use':
                    # Native built-ins are off (--tools '', inert MCP, dontAsk), so any other name is
                    # the model's, e.g. a Tool Search-deferred tool called directly (#39). Hermes owns
                    # validation and answers an unknown name with a recoverable error.
                    if block['name'] in hermes_names:
                        # Native sometimes drops the prefix on a tool it was offered (#62); carry the
                        # offered name so replayed history does not teach the slip back to the model.
                        block['name'] = PREFIX + block['name']
                    name = block['name'].removeprefix(PREFIX)
                    name = hermes_names.get(name, name)
                    calls.append({'id': block['id'], 'type': 'function', 'function': {'name': name, 'arguments': json.dumps(block['input'], separators=(',', ':'), allow_nan=False)}})
            boundary = bool(calls) and final.get('subtype') == 'error_max_turns' and p.returncode == 1
            if not boundary and not native_failure_handled and (p.returncode != 0 or final.get('is_error') or final.get('subtype') != 'success'):
                raise RuntimeError('Native request failed: ' + str(final.get('subtype')) + _stderr_tail(native_stderr))
            usage = assistants[0]['usage'] if admission.used else final.get('usage')
            if not isinstance(usage, dict) or not all(isinstance(usage.get(k), (int, float)) for k in ('input_tokens', 'output_tokens')):
                raise RuntimeError('Native result missing complete token usage')
            text = ''.join(b.get('text', '') for b in blocks if b.get('type') == 'text')
            if emitted != text:
                if text.startswith(emitted):
                    yield self._chunk(kwargs['model'], {'content': text[len(emitted):]})
                else:
                    raise RuntimeError('Native final text differs from incremental stream')
            message = {'role': 'assistant', 'content': text or None, 'tool_calls': calls or None,
                       'reasoning_content': ''.join(b.get('thinking', '') for b in blocks if b.get('type') == 'thinking') or None}
            carrier = {'type': CARRIER, 'version': 1, 'messages': assistants, 'projection': projection(message)}
            message['reasoning_details'] = [carrier]
            # An upstream refusal is Hermes' content_filter, as core's Anthropic transport maps it (even with a tool
            # call cut off by the classifier, which must not run): terminal, one fallback try, never retried as an
            # empty reply. Its reason rides stop_details, not a content block.
            refused = any(a.get('stop_reason') == 'refusal' for a in assistants)
            if refused:
                details = next((a['stop_details'] for a in assistants if isinstance(a.get('stop_details'), dict)), {})
                explanation, category = details.get('explanation'), details.get('category')
                message['refusal'] = (explanation.strip() if isinstance(explanation, str) and explanation.strip() else
                                      f'provider refusal category: {category}' if isinstance(category, str) and category else None)
                # The cut-off call stays out of what Hermes acts on: Hermes promotes a refusal to the text it shows
                # only when nothing else is in the message, so with the call kept the user read "no explanation".
                # The carrier above still holds native's turn as sent, refused tool_use included.
                message['tool_calls'], calls = None, []
            inp = usage['input_tokens'] + usage.get('cache_read_input_tokens', 0) + usage.get('cache_creation_input_tokens', 0)
            normalized_usage = {'prompt_tokens': inp, 'completion_tokens': usage['output_tokens'], 'total_tokens': inp + usage['output_tokens'], 'prompt_tokens_details': {'cached_tokens': usage.get('cache_read_input_tokens', 0)}, 'cache_creation_input_tokens': usage.get('cache_creation_input_tokens', 0), 'native_usage': usage,
                                'completion_tokens_details': {'reasoning_tokens': usage.get('output_tokens_details', {}).get('thinking_tokens', 0)},
                                'native_cost': {'total_cost_usd': final.get('total_cost_usd'), 'modelUsage': final.get('modelUsage')}}
            normalized_usage['native_admission'] = {'upstream_requests': int(admission.used), 'blocked_requests': admission.denied, 'request_id': admission.request_id}
            if admission.unrestored:
                normalized_usage['native_admission']['unrestored'] = admission.unrestored
            finish = 'content_filter' if refused else 'tool_calls' if calls else ('length' if any(a.get('stop_reason') in ('max_tokens', 'model_context_window_exceeded') for a in assistants) else 'stop')
            response = obj({'id': assistants[-1].get('id', 'claude-native'), 'model': kwargs['model'], 'object': 'chat.completion', 'choices': [{'index': 0, 'finish_reason': finish, 'message': message}], 'usage': normalized_usage})
            chunk = self._chunk(kwargs['model'], {'content': None, 'tool_calls': [dict(tc, index=i) for i, tc in enumerate(calls)] or None, 'reasoning_details': [carrier], **({'refusal': message['refusal']} if refused else {})}, finish, normalized_usage)
            chunk._response = response
            yield chunk
        finally:
            request.cancel()
            if child is not None:
                child.release()
            with self._lock:
                self._requests.discard(request)
            ms = lambda t: f'{(t - started) * 1000:.0f} ms' if t is not None else 'never'
            logger.info('claude native call: %s start%s, query sent after %s, first model event after %s, done after %s, %d warm standby idle',
                        mode, f' (standby {standby_age:.1f} s old)' if standby_age is not None else '', ms(sent_at), ms(first_at), ms(time.monotonic()), len(_WARM))

    @staticmethod
    def _chunk(model, delta, finish=None, usage=None):
        return obj({'id': 'claude-native', 'model': model, 'object': 'chat.completion.chunk', 'choices': [{'index': 0, 'delta': {'content': None, 'tool_calls': None, 'reasoning_details': None, **delta}, 'finish_reason': finish}], 'usage': usage})
