// Engine fixes from the 5 Nov 2026 audit, applied by apply-skill-patches.mjs on every deploy and engine update. Each
// fix has its own tag, is made all or nothing, and leaves the engine's file alone (with a warning) when the engine
// changed upstream. To test on copies: node scripts/engine-fixes-patch.mjs <engine folder> <out folder>
//
// 1) aqeelos:gateway-real-home. A chat run started inside a tool command (Dora's background loops run
//    `aqeelos -p <agent> chat` from her terminal) that finds no engine running, as during a restart, starts one
//    itself. It handed that engine the tool commands' home (~/.hermes/home), where Claude Code has no login, so
//    every agent lost Claude until the next restart (11:56 to 12:08 on 5 Nov). The engine it starts always gets
//    the account's real home, like the one aqeelOS starts.
// 2) aqeelos:backup-note-owner. "(Answered with GPT, Claude was down.)" went out on every channel, also to customers
//    through the WhatsApp support agents. It is now only added in chats with people who run the agents: the
//    aqeelOS chat, Telegram, Slack and Discord. Never on WhatsApp (customers write there), webhooks, schedules or
//    command-line runs.
// 3) aqeelos:quiet-usage-sync. Every agent with its own user wrote "sync_back: conflict on .../skills/.usage.json" to the
//    error log every minute (1,215 times on 5 Nov), burying real errors. That file only counts skill use, so the
//    last write winning is fine; its conflicts are now logged at debug level. Other files still warn.
// 4) aqeelos:turn-retry-once (brief item 7, 5 Nov 2026). A chat turn that failed before anything ran (the plain "Your
//    request was not processed" case: no tool was called) is tried once more by itself after a short wait, when the
//    cause can pass (a model or network error, not a chat that is too long, not the person sending a new message).
//    A turn where something already ran ("This turn did not complete") is never repeated. When it still fails, the
//    person gets the cause in plain words instead of the stock line. Every failed chat turn adds one line to
//    ~/.hermes/logs/aqeelos-dropped.jsonl (agent, channel, cause, retried, recovered), which System > Health counts.
//    19 Nov 2026 (CH-1, its own tag aqeelos:retry-waits-limit so engines patched before get it too): when the AI service
//    asked to wait a short while (a rate limit with its reset time, up to 15 min), the one more try waits until then
//    instead of 8 s, which only failed a second time while the hold lasted.
//    20 Nov 2026 (aqeelos:retry-wait-from-text): the turn often carries no reset time, so the wait is read from its error text.
//    20 Nov 2026 (aqeelos:skills-skip-browsers): a skill's bundled Playwright browsers (ms-playwright) are skipped like .venv, so
//    the SEO skill's 700 MB of browsers no longer time out the push into an agent's own terminal on every session (AU-14).
// 5) aqeelos:clone-no-bot-tokens (6 Nov 2026). A cloned agent dropped the channel keys the engine knows by prefix
//    (TELEGRAM_..., SLACK_...), but kept bot tokens saved under another name (COVE_SUPPORT_BOT_TOKEN), so two agents
//    polled one Telegram bot and kicked each other off. Every ..._BOT_TOKEN / ..._APP_TOKEN key now counts as a channel
//    key when an agent is cloned: one bot token belongs to one agent.
// 6) aqeelos:phone-redaction-setting (6 Nov 2026). The engine masked every +E.164 phone number in tool output and
//    messages (+628****3124) as part of secret redaction, so support agents could not see their own customers' numbers
//    (Kirimdev itself returns them in full) and asked the team or guessed. Phone masking is now its own per-agent
//    setting, security.redact_phone_numbers (default true, so a fresh install stays safe); keys and tokens are still
//    always redacted. aqeelOS turns it off for agents that work with customers' numbers.
// 7) aqeelos:replaced-db-log-once (7 Nov 2026). "FATAL: state.db was replaced underneath the gateway" was written on
//    every write attempt, not once as the engine means it: 4,400 lines on 6 Nov from 15:00 to 23:32 WIB, every
//    2.5 to 5 s, burying real errors. Each burst began the moment a deploy check deleted its throwaway agent while the
//    engine still held that agent's database (leadtestp54va 08:14, pc-r* 09:06-09:11, dp-mw5* 14:11-14:13 UTC); no
//    live agent's database was replaced and no transcript was diverted. It is now logged once per database, with its
//    path, and as a warning when the file is simply gone (a deleted agent). Writes are still refused.
// 8) aqeelos:oauth-keep-tokens-same-client (7 Nov 2026). Dora's three Slack apps lost their sign-ins at 01:41 UTC and
//    again at 05:24 UTC ("configured OAuth client changed (client_id 'X' -> 'X'); discarded tokens"). The client id was
//    the same; only the saved secret differed, because one engine path saved the secret unexpanded
//    ("\${SLACK_AS2_CLIENT_SECRET}") and the next saw the real value. Tokens belong to the client id, so only a different
//    client id discards them now, and an unexpanded \${...} secret is filled from the environment or keeps the saved one.
// 9) aqeelos:no-review-pings (7 Nov 2026). "💾 Self-improvement review: ..." summaries went to the chat (Telegram,
//    WhatsApp, Slack) after turns. The owner's rule of 7 Nov: nobody is messaged about fixes. The review still runs; its
//    summary still shows to a local viewer (review.summary frame) and is logged, but is never sent to a chat platform.
// 10) aqeelos:hold-inbound-during-restart (7 Nov 2026). When the engine stops it removes each channel's message handler
//    at once, but Telegram keeps polling for ~17 s more; a message that arrived then was thrown away ("Dropping inbound
//    message: no gateway message handler": the owner's message to cove-threads at 06:12:49 UTC). Telegram counts it
//    as delivered, so it never came back. Now such a message is saved in ~/.hermes/aqeelos-held-inbound/ and handled
//    by the next engine (on its first message, or 45 s after its handler is set).
//    5 Dec 2026 (audit): kept messages are read back with _aq_event_loads, which rebuilds only the gateway's own
//    dataclasses and enums, never with a bare pickle.loads (see engine/patches/README.md, 2026-12-05-inbound-no-pickle).
// 11) aqeelos:telegram-media-retry (7 Nov 2026). Voice notes and photos often failed to download ("Failed to cache
//    voice: Timed out", httpx ReadTimeout at the 20 s default, over the box's VPN), and the agent got "could not be
//    downloaded". Every Telegram file lookup and download now waits 60 s or more (by file size) and tries 3 times.
// 12) aqeelos:audio-stt + aqeelos:audio-stt-route (7 Nov 2026). A replied-to or forwarded voice note arrives as an
//    audio file, which the engine never transcribed: the agent got only a path, and an agent with its own Linux user
//    cannot run speech-to-text ("I can't hear the voice note"). Audio messages are now transcribed like voice notes,
//    and the agent still gets the file. Documents stay files.
// 13) aqeelos:mcp-auth-park-fast (7 Nov 2026). Higgsfield was on 9 agents with no sign-in. At every engine start each
//    copy answered 401, but wrapped in "both transports failed", so the engine tried it 3 times (~11 s) per agent, one
//    after another, before it started Telegram: channels came back 2.5 minutes late. A wrapped 401/403 now parks at once.
// 16) aqeelos:pause-confirm (21 Nov 2026). The engine's /pause chat command engages the global emergency stop for every agent; it sits
//    in the bot's Telegram menu next to /stop. One tap on 20 Nov stopped all of Elkiya (customer lines too) for an hour. A plain
//    /pause now only explains; /pause all [reason] pauses; /pause off resumes as before.
// 17) aqeelos:plugin-turn-halt (1 Dec 2026). A model that keeps calling tools after aqeelos-live's turn_stop guard fired
//    burned 277+ API calls over an hour because pre_tool_call can only block a single call, never end the turn. Now a block
//    message starting with "[aqeelOS turn abort]" (or pop_turn_abort() on a loaded plugin) hard-interrupts the rest of the
//    batch and breaks out of the tool loop with the plugin's plain message as final_response.
// 18) aqeelos:chat-turn-cap (1 Dec 2026). Chat turns (Telegram, WhatsApp, Slack, Discord, Signal, web chat) get a sane cap
//    on API calls per turn (default 40; AQEELOS_CHAT_MAX_TURNS or extra.chat_max_turns overrides, 0 = use agent.max_turns)
//    so a looping model cannot burn hundreds of API calls in one chat turn. CLI, cron and explicit policies keep their own cap.
// 15) aqeelos:pool-prefer (20 Nov 2026). The engine keeps one pool of sign-ins per provider (several ChatGPT accounts), shared by
//    every agent. aqeelOS gives each sign-in its own account card and decides which agent uses which, like Claude accounts:
//    credential_pool_prefer.<provider>: <entry id> in an agent's config makes that entry its first choice while it is
//    available; the pool's strategy picks among the rest when it is out.
// 14) aqeelos:script-no-bili-proxy (19 Nov 2026). The billion-context plugin points HTTPS_PROXY at its own local proxy
//    inside the engine process (meant for the model's traffic), and every script-only schedule inherited it: the main agent's
//    daily fee approval script (00:01) failed on 19 Nov with "ProxyError: Unable to connect to proxy
//    127.0.0.1:48197" (issue i24e19fb5) because that proxy was down for a moment; the script talks to a shop API
//    and never to a model. A script schedule now gets back the proxy settings the plugin replaced (none on our boxes).
// 17) aqeelos:mcp-no-loopback-proxy (1 Dec 2026). The same plugin proxy also carried the tool servers (MCP over HTTP/SSE: n8n,
//    Airtable): their client rebuilds the environment's proxy as mounts (tools/mcp_tool_transport.py, _mcp_proxy_mounts), so
//    n8n answered "502" through a proxy meant only for the model, and the busy proxy's failures took the engine with it. A
//    proxy on this box (127.x, localhost, ::1) is never used for a tool server; a real proxy elsewhere still is.
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import path from 'node:path';
// an edit's place: as written, else one of its alts (the same change for a newer engine, 21 Nov 2026, AU-21)
const pickEdit=(src,e)=>[e,...(e.alts||[])].find(x=>src.split(x.from).length===2)||null;

export const FIXES=[
 {tag:'aqeelos:script-no-bili-proxy',name:'script-only schedules never go through the model proxy',file:'cron/scheduler_script.py',edits:[
  {why:'the helper',
   from:'def _run_job_script(\n',
   to:`# aqeelos:script-no-bili-proxy (19 Nov 2026): the billion-context plugin routes the engine's model traffic through its
# local proxy by setting HTTPS_PROXY / SSL_CERT_FILE in os.environ, and every script schedule inherited them: a fee approval
# script failed with "Unable to connect to proxy" when that proxy was down (i24e19fb5). Scripts never call a model, so
# they get back exactly what the plugin replaced (its own backup), or nothing.
def _aq_unroute_bili(env):
    try:
        backup, applied = None, False
        for mod in list(sys.modules.values()):
            st = getattr(mod, "_state", None)
            if getattr(mod, "_ENV_ROUTED_KEYS", None) and isinstance(st, dict) and st.get("env_applied"):
                applied = True
                backup = st.get("env_backup") if isinstance(st.get("env_backup"), dict) else None
                break
        ca = str(env.get("SSL_CERT_FILE") or env.get("HERMES_CA_BUNDLE") or "")
        if not applied and "billion-context" not in ca:
            return env
        for key in ("HTTPS_PROXY", "https_proxy", "HERMES_CA_BUNDLE", "SSL_CERT_FILE"):
            val = (backup or {}).get(key)
            if val and "billion-context" not in str(val):
                env[key] = val
            else:
                env.pop(key, None)
    except Exception:
        pass
    return env


def _run_job_script(
`},
  {why:'the script env',
   from:'        env = build_subprocess_env(strip_launch_profile=True)\n        env.update(env_overlay)\n',
   to:'        env = _aq_unroute_bili(build_subprocess_env(strip_launch_profile=True))  # aqeelos:script-no-bili-proxy\n        env.update(env_overlay)\n'}]},
 {tag:'aqeelos:mcp-auth-park-fast',name:'a tool server that answers 401/403 at start is parked at once, not tried 3 times',file:'tools/mcp_tool_errors.py',edits:[
  {why:'the failure classifier',
   from:'                 or getattr(getattr(root, "response", None), "status_code", None) in (401, 403))\n    return "permanent" if permanent else "transient"\n',
   to:`                 or getattr(getattr(root, "response", None), "status_code", None) in (401, 403))
    # aqeelos:mcp-auth-park-fast: a 401/403 wrapped in "both Streamable HTTP and SSE transports failed" was retried 3
    # times per agent (~11 s each) before the engine started its channels (7 Nov 2026: Higgsfield on 9 agents
    # without a sign-in, Telegram 2.5 minutes late). Look through the chain and the message too.
    if not permanent:
        _aq_node, _aq_n = root, 0
        while _aq_node is not None and _aq_n < 8 and not permanent:
            permanent = getattr(getattr(_aq_node, "response", None), "status_code", None) in (401, 403)
            _aq_node = getattr(_aq_node, "__cause__", None) or getattr(_aq_node, "__context__", None)
            _aq_n += 1
        if not permanent and re.search(r"\\bHTTP (401|403) from (POST|GET) ", str(root)):
            permanent = True
    return "permanent" if permanent else "transient"
`}]},
 {tag:'aqeelos:telegram-media-retry',name:'Telegram voice notes and photos download with a longer wait and retries',file:'plugins/platforms/telegram/adapter.py',edits:[
  {why:'the media download calls',
   from:'    from telegram.request import HTTPXRequest\n    TELEGRAM_AVAILABLE = True\n',
   to:`    from telegram.request import HTTPXRequest
    TELEGRAM_AVAILABLE = True

    # aqeelos:telegram-media-retry: every get_file() / download_as_bytearray() in this adapter used the 20 s default
    # read timeout once; on the box's VPN a voice note or photo often needs longer ("Failed to cache voice: Timed out")
    def _aq_patch_media_downloads():
        import telegram as _tg
        from telegram.error import BadRequest as _BR, NetworkError as _NE
        try:
            from telegram._files._basemedium import _BaseMedium as _BM
        except Exception:
            _BM = None
        if getattr(_tg.File, "_aq_media_retry", False):
            return

        def _timeout_for(size):  # 60 s, plus a second per 50 KB beyond ~1.5 MB, at most 5 minutes
            return max(60.0, min(300.0, 30.0 + float(size or 0) / 50_000.0))

        def _wrap(orig, size_of, what):
            async def wrapped(self, *args, **kwargs):
                kwargs.setdefault("read_timeout", _timeout_for(size_of(self)))
                kwargs.setdefault("connect_timeout", 20.0)
                delay = 2.0
                for attempt in range(3):
                    try:
                        return await orig(self, *args, **kwargs)
                    except _BR:
                        raise
                    except _NE as exc:
                        if attempt == 2:
                            raise
                        logger.warning("[Telegram] %s try %d failed (%s); trying again in %.0f s", what, attempt + 1, exc, delay)
                        await asyncio.sleep(delay)
                        delay *= 2.5
            wrapped._aq_orig = orig
            return wrapped
        _tg.File.download_as_bytearray = _wrap(_tg.File.download_as_bytearray, lambda s: getattr(s, "file_size", 0), "media download")
        if _BM is not None:
            _BM.get_file = _wrap(_BM.get_file, lambda s: 0, "media lookup")
        _tg.File._aq_media_retry = True
    _aq_patch_media_downloads()
`}]},
 {tag:'aqeelos:audio-stt',name:'replied-to and forwarded voice and audio are transcribed like voice notes',file:'gateway/run.py',edits:[
  {why:'which audio goes to speech-to-text',
   from:'    if message_type in {MessageType.AUDIO, MessageType.DOCUMENT}:\n        return False\n    return message_type == MessageType.VOICE or _event_media_type_at(event, index).startswith("audio/")\n',
   to:`    # aqeelos:audio-stt: an audio message (a replied-to or forwarded voice note, an .ogg) is transcribed too; the
    # agent still gets the file. Agents with their own Linux user cannot run speech-to-text themselves.
    if message_type == MessageType.DOCUMENT:
        return False
    if message_type == MessageType.AUDIO:
        _aq_mt = _event_media_type_at(event, index)
        return not _aq_mt or _aq_mt.startswith("audio/")
    return message_type == MessageType.VOICE or _event_media_type_at(event, index).startswith("audio/")
`}]},
 {tag:'aqeelos:audio-stt-route',name:'an audio file is both transcribed and handed over as a file',file:'gateway/run_inbound.py',edits:[
  {why:'the inbound media split',
   from:'                if event.message_type in {MessageType.AUDIO, MessageType.DOCUMENT}:\n                    audio_file_paths.append(path)\n                elif not pending_stt_prepared and _event_media_is_stt_input(event, i):\n                    audio_paths.append(path)\n',
   to:`                if event.message_type in {MessageType.AUDIO, MessageType.DOCUMENT}:
                    audio_file_paths.append(path)
                # aqeelos:audio-stt-route: an audio message is transcribed as well (documents are not, see run.py)
                if not pending_stt_prepared and _event_media_is_stt_input(event, i):
                    audio_paths.append(path)
`}]},
 {tag:'aqeelos:hold-inbound-during-restart',name:'a message that arrives while the engine stops is kept and handled after the restart',file:'gateway/platforms/base.py',edits:[
  {why:'the no-handler drop',
   from:'            if not getattr(self, "_no_message_handler_logged", False):\n                self._no_message_handler_logged = True\n                logger.error(\n                    "[%s] Dropping inbound message: no gateway message handler "\n                    "is installed on this adapter. The adapter is connected and "\n                    "can send, but every inbound message is discarded.",\n                    self.name,\n                )\n            return\n',
   to:`            # aqeelos:hold-inbound-during-restart: kept on disk and handled by the next engine, never dropped
            if _aq_hold_inbound(self, event):
                return
            if not getattr(self, "_no_message_handler_logged", False):
                self._no_message_handler_logged = True
                logger.error(
                    "[%s] Dropping inbound message: no gateway message handler "
                    "is installed on this adapter. The adapter is connected and "
                    "can send, but every inbound message is discarded.",
                    self.name,
                )
            return
        _aq_replay_soon(self)
`},
  {why:'the handler setter',
   from:'        """Set the incoming-message handler (MessageEvent -> optional response str)."""\n        self._message_handler = handler\n',
   to:`        """Set the incoming-message handler (MessageEvent -> optional response str)."""
        self._message_handler = handler
        if handler is not None:  # aqeelos:hold-inbound-during-restart
            try:
                asyncio.get_running_loop().call_later(45, _aq_replay_soon, self)
            except RuntimeError:
                pass
`},
  {why:'the hold and replay helpers',
   from:'from gateway.platforms.base_log_safety import safe_url_for_log\n',
   to:`from gateway.platforms.base_log_safety import safe_url_for_log


# aqeelos:hold-inbound-during-restart: messages that reach an adapter with no handler (the engine is stopping)
def _aq_held_dir():
    # the engine's own root (~/.hermes on the servers, the same folder as before; the isolated home under the engine's tests)
    try:
        from agent.file_safety import _hermes_root_path
        return str(_hermes_root_path() / "aqeelos-held-inbound")
    except Exception:
        return os.path.join(os.path.expanduser("~"), ".hermes", "aqeelos-held-inbound")


_AQ_HELD_MAX_AGE = 6 * 3600


def _aq_held_file(adapter):
    cfg = getattr(adapter, "config", None)
    tok = (getattr(cfg, "token", None) or getattr(cfg, "api_key", None) or "") if cfg is not None else ""
    if not tok:
        return None  # only adapters with their own bot identity: the next engine replays into the same bot
    import hashlib
    plat = getattr(getattr(adapter, "platform", None), "value", None) or str(getattr(adapter, "platform", ""))
    key = hashlib.sha256(("%s:%s" % (plat, tok)).encode()).hexdigest()[:16]
    return os.path.join(_aq_held_dir(), "%s-%s.pickle-lines" % (plat, key))


def _aq_hold_inbound(adapter, event):
    try:
        f = _aq_held_file(adapter)
        if not f or getattr(event, "internal", False):
            return False
        import base64, dataclasses, pickle
        try:
            blob = pickle.dumps(event)
        except Exception:
            blob = pickle.dumps(dataclasses.replace(event, raw_message=None))
        os.makedirs(os.path.dirname(f), mode=0o700, exist_ok=True)
        with open(f, "a", encoding="ascii") as fh:
            fh.write("%d %s\\n" % (int(time.time()), base64.b64encode(blob).decode("ascii")))
        logger.warning("[%s] Engine stopping: inbound message kept for the next engine (%s)", adapter.name, os.path.basename(f))
        return True
    except Exception:
        logger.warning("[%s] Could not keep an inbound message for the next engine", getattr(adapter, "name", "?"), exc_info=True)
        return False


def _aq_replay_soon(adapter):
    f = _aq_held_file(adapter)
    if not f or not os.path.exists(f) or not getattr(adapter, "_message_handler", None) or getattr(adapter, "_aq_replaying", False):
        return
    try:
        asyncio.get_running_loop().create_task(_aq_replay_held(adapter, f))
    except RuntimeError:
        pass


def _aq_event_loads(data):
    """An inbound message kept on disk (held during a restart, or in flight when an engine stopped) back from its pickle,
    without running anything the file names (audit 5 Dec 2026). Only the gateway's own dataclasses and enums
    (MessageEvent, SessionSource, MessageType, Platform) and datetime values are rebuilt; anything else (a platform
    library's raw message, or os.system in a doctored file) becomes an inert placeholder, and the raw message is dropped,
    as the in-flight journal's own fallback does."""
    import dataclasses, datetime, enum, io, pickle, sys

    class _Gone:
        def __new__(cls, *a, **k):
            return object.__new__(cls)

        def __init__(self, *a, **k):
            pass

        def __setstate__(self, state):
            pass

    class _Only(pickle.Unpickler):
        def find_class(self, module, name):
            if "." not in name and module.split(".", 1)[0] in ("gateway", "plugins"):
                obj = getattr(sys.modules.get(module), name, None)
                if isinstance(obj, type) and (dataclasses.is_dataclass(obj) or issubclass(obj, enum.Enum)):
                    return obj
            if module == "datetime" and name in ("datetime", "date", "time", "timedelta", "timezone"):
                return getattr(datetime, name)
            return _Gone

    event = _Only(io.BytesIO(data)).load()
    if not dataclasses.is_dataclass(event) or isinstance(event, type):
        raise pickle.UnpicklingError("not a kept message")
    if isinstance(getattr(event, "raw_message", None), _Gone):
        event.raw_message = None
    return event


async def _aq_replay_held(adapter, f):
    adapter._aq_replaying = True
    try:
        work = f + ".replaying-%d" % os.getpid()
        try:
            os.rename(f, work)
        except OSError:
            return
        import base64
        n = 0
        with open(work, encoding="ascii") as fh:
            lines = fh.read().splitlines()
        for line in lines:
            try:
                ts, blob = line.split(" ", 1)
                if time.time() - int(ts) > _AQ_HELD_MAX_AGE:
                    continue
                event = _aq_event_loads(base64.b64decode(blob))
                await adapter.handle_message(event)
                n += 1
            except Exception:
                logger.warning("[%s] A kept inbound message could not be handled", adapter.name, exc_info=True)
        os.unlink(work)
        logger.warning("[%s] Handled %d inbound message(s) kept while the engine was stopping", adapter.name, n)
    finally:
        adapter._aq_replaying = False
`}]},
 {tag:'aqeelos:no-review-pings',name:'self-improvement review summaries stay out of chats',file:'gateway/run_turn_runner.py',edits:[
  {why:'the review summary delivery',
   from:'                return\n            if self._status_live():\n                self._send_status_text(\n                    message,\n                    _interim_metadata(_non_conversational_metadata(ctx._status_thread_metadata, platform=ctx.source.platform)),\n                    "background_review_callback scheduling error",\n                )\n',
   to:`                return
            # aqeelos:no-review-pings: never sent to a chat platform (owner's rule, 7 Nov 2026); logged instead
            import logging as _aq_logging
            _aq_logging.getLogger(__name__).info("background review summary kept out of the chat: %s", str(message)[:200])
            return
`}]},
 {tag:'aqeelos:oauth-keep-tokens-same-client',name:'OAuth sign-ins survive a re-saved client secret',file:'tools/mcp_oauth.py',edits:[
  {why:'the client-change check',
   from:'    if not old_client_id or (old_client_id == new_client_id and (existing.get("client_secret") or None) == (new_client_secret or None)):\n        return\n',
   to:`    # aqeelos:oauth-keep-tokens-same-client: tokens are minted for a client id; a re-saved or unexpanded secret for the
    # same id is not a new client (7 Nov 2026: Slack sign-ins were discarded for 'X' -> 'X')
    if not old_client_id or old_client_id == new_client_id:
        return
`},
  {why:'the saved client secret',
   from:'    info_cls = _sdk_class("OAuthClientInformationFull")\n    _invalidate_tokens_on_client_change(storage, client_id, cfg.get("client_secret"))\n',
   to:`    info_cls = _sdk_class("OAuthClientInformationFull")
    # aqeelos:oauth-keep-tokens-same-client: never save a \${VAR} placeholder as the secret
    _aq_secret = cfg.get("client_secret")
    if isinstance(_aq_secret, str) and "\${" in _aq_secret:
        import os as _aq_os, re as _aq_re
        _aq_secret = _aq_re.sub(r"\\$\\{(\\w+)\\}", lambda m: _aq_os.environ.get(m.group(1), m.group(0)), _aq_secret)
        if "\${" in _aq_secret:
            _aq_old = _read_json(storage._client_info_path())
            _aq_secret = (_aq_old.get("client_secret") if isinstance(_aq_old, dict) else None) or None
        cfg = {**cfg, "client_secret": _aq_secret}
    _invalidate_tokens_on_client_change(storage, client_id, cfg.get("client_secret"))
`}]},
 {tag:'aqeelos:replaced-db-log-once',name:'a replaced or deleted state.db is logged once, with its path',file:'hermes_state.py',edits:[
  {why:'the replaced-file halt',
   from:'        if self._db_replaced or self._db_file_was_replaced():\n            self._db_replaced = True\n            self._disable_close_time_checkpoint()\n            logger.error(_STATE_DB_REPLACED_MSG)\n            raise StateDbReplacedError(_STATE_DB_REPLACED_MSG)\n',
   to:`        if self._db_replaced or self._db_file_was_replaced():
            # aqeelos:replaced-db-log-once: once per database (it was every write, 4,400 lines on 6 Nov), with the path
            _aq_first = not self._db_replaced
            self._db_replaced = True
            self._disable_close_time_checkpoint()
            if _aq_first:
                if not os.path.exists(self.db_path):
                    logger.warning("state.db %s is gone (its agent was deleted) while this process still held it; "
                                   "writes to it are refused (logged once)", self.db_path)
                else:
                    logger.error("%s (%s)", _STATE_DB_REPLACED_MSG, self.db_path)
            raise StateDbReplacedError(_STATE_DB_REPLACED_MSG)
`}]},
 {tag:'aqeelos:platform-toolset-excludes',name:'per-channel exclusions keep customer webhooks free of admin tools',file:'hermes_cli/tools_config.py',edits:[
  {why:'subtract channel exclusions after resolving the full default set',
   from:'    if explicitly_configured and toolset_names:\n        _warn_all_invalid_platform_toolsets(platform, toolset_names)\n    return enabled_toolsets\n',
   to:`    # aqeelos:platform-toolset-excludes: exclusions never turn the default MCP set into an allowlist.
    _aq_excludes = (config.get("platform_toolset_excludes") or {}).get(platform, [])
    if _aq_excludes:
        from agent.skill_utils import parse_config_string_list
        _aq_names = [str(n).strip() for n in parse_config_string_list(_aq_excludes) if str(n).strip()]
        enabled_toolsets = _prune_toolsets_stripped_by_disabled(enabled_toolsets, _aq_names)
        enabled_toolsets -= {n[4:] if n.startswith("mcp-") else n for n in _aq_names}
    if explicitly_configured and toolset_names:
        _warn_all_invalid_platform_toolsets(platform, toolset_names)
    return enabled_toolsets
`}]},

 {tag:'aqeelos:gateway-real-home',name:'engine copies get the real home',file:'hermes_cli/gateway_runtime_start.py',edits:[
  {why:'the started engine\'s environment',
   from:'    env.update(HERMES_HOME=str(home), HERMES_GATEWAY_DETACHED="1", PYTHONIOENCODING="utf-8")\n',
   to:`    env.update(HERMES_HOME=str(home), HERMES_GATEWAY_DETACHED="1", PYTHONIOENCODING="utf-8")
    # aqeelos:gateway-real-home: a client started inside a tool command has the tools' HOME; the engine it starts
    # needs the account's own (Claude Code's login, git and ssh settings live there)
    try:
        import pwd as _aq_pwd
        _aq_real = env.get("HERMES_REAL_HOME") or _aq_pwd.getpwuid(os.getuid()).pw_dir
        if _aq_real and os.path.isdir(_aq_real):
            env["HOME"] = _aq_real
    except Exception:
        pass
`}]},
 {tag:'aqeelos:backup-note-owner',name:'backup-model note only in owner chats',file:'agent/turn_finalizer.py',edits:[
  {why:'the backup-model note',
   from:'        if isinstance(_aq_fb, (list, tuple)) and len(_aq_fb) == 2 and isinstance(final_response, str) and final_response.strip():\n',
   to:`        # aqeelos:backup-note-owner: only where the people running the agents read it, never to customers
        _aq_where = str(platform or getattr(agent, "platform", "") or "").lower()
        if _aq_where in ("api_server", "telegram", "slack", "discord") and isinstance(_aq_fb, (list, tuple)) and len(_aq_fb) == 2 and isinstance(final_response, str) and final_response.strip():\n`}]},
 {tag:'aqeelos:quiet-usage-sync',name:'skill counter sync stays out of the error log',file:'tools/environments/file_sync.py',edits:[
  {why:'the sync conflict warning',
   from:'        if pushed_hash is not None and os.path.exists(host_path) and _sha256_file(host_path) != pushed_hash:\n            logger.warning(\n',
   to:`        if pushed_hash is not None and os.path.exists(host_path) and _sha256_file(host_path) != pushed_hash:
            # aqeelos:quiet-usage-sync: skills/.usage.json only counts skill use; last write wins without a warning
            (logger.debug if remote_path.endswith("/.usage.json") else logger.warning)(\n`}]},
 {tag:'aqeelos:turn-retry-once',name:'a failed chat turn is tried once more, with a plain reason',file:'gateway/run_turn.py',edits:[
  {why:'the helpers',
   from:'    return any(p in err for p in _CONTEXT_OVERFLOW_ERROR_PHRASES) or ("400" in err and history_len > 50)\n',
   to:`    return any(p in err for p in _CONTEXT_OVERFLOW_ERROR_PHRASES) or ("400" in err and history_len > 50)


# aqeelos:turn-retry-once: one more try for a chat turn that failed before anything ran, a plain reason when it still
# fails, and one log line per failed turn (aqeelOS counts them on System > Health)
_AQ_RETRY_WAIT = 8.0
_AQ_LOG_DIR = None  # ~/.hermes/logs (tests point it elsewhere)
_AQ_NO_RETRY = frozenset({"context_overflow", "payload_too_large", "truncated", "session_busy", "billing",
                          "auth_permanent", "content_policy_blocked", "model_entitlement", "provider_policy_blocked",
                          "data_policy_denied", "ssl_cert_verification", "model_not_found", "format_error",
                          "interpreter_shutdown"})
_AQ_PLAIN = (
    (("rate_limit", "upstream_rate_limit", "overloaded", "server_error", "timeout", "gateway_connection",
      "empty_response", "invalid_response", "incomplete_response", "upstream_blocked"), "My AI model did not answer in time"),
    (("auth", "auth_permanent", "billing", "model_entitlement"), "My AI account needs attention from the owner"),
    (("context_overflow", "payload_too_large"), "This chat has grown too long for me to read in one go"),
    (("interpreter_shutdown", "host_error"), "The system restarted while I was working on it"),
    (("session_busy",), "I was still busy with your previous message"),
)


def _aq_reason(agent_result):
    return str((agent_result or {}).get("failure_reason") or "unknown")


def _aq_plain_reason(agent_result):
    r = _aq_reason(agent_result)
    for codes, text in _AQ_PLAIN:
        if r in codes:
            return text
    return "Something went wrong on my side while I was answering"


def _aq_should_retry(agent_result, partial, history_len):
    """Only a turn that failed before any tool ran, for a cause that can pass by itself."""
    if not isinstance(agent_result, dict) or not agent_result.get("failed") or partial:
        return False
    if agent_result.get("interrupted") or agent_result.get("already_sent") or agent_result.get("_aq_retried"):
        return False
    if agent_result.get("failure_retryable") is False or _aq_reason(agent_result) in _AQ_NO_RETRY:
        return False
    return not is_context_overflow_failure_result(agent_result, history_len)


def _aq_note_dropped(session_key, platform, agent_result, *, partial, retried, recovered):
    """One line per failed chat turn, for aqeelOS (never fails the turn)."""
    try:
        parts = str(session_key or "").split(":")
        agent = parts[1] if len(parts) > 2 and parts[0] == "agent" else "default"
        logs = _AQ_LOG_DIR or os.path.join(os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))), "logs")
        os.makedirs(logs, exist_ok=True)
        line = json.dumps({"t": time.time(), "agent": agent, "platform": str(platform or ""), "reason": _aq_reason(agent_result),
                           "partial": bool(partial), "retried": bool(retried), "recovered": bool(recovered)})
        with open(os.path.join(logs, "aqeelos-dropped.jsonl"), "a", encoding="utf-8") as f:
            f.write(line + "\\n")
    except Exception:
        logger.debug("aqeelos: could not note a failed turn", exc_info=True)


async def _aq_retry_once(agent_result, run, *, history_len, partial_of, is_current, session_key, platform, wait=None):
    """Run the turn once more when it failed before anything ran; note every failed turn."""
    if not isinstance(agent_result, dict) or not agent_result.get("failed") or agent_result.get("interrupted"):
        return agent_result
    partial = partial_of(agent_result)
    if not _aq_should_retry(agent_result, partial, history_len) or not is_current():
        _aq_note_dropped(session_key, platform, agent_result, partial=partial, retried=False, recovered=False)
        return agent_result
    logger.info("aqeelos: turn failed before anything ran (%s); trying it once more", _aq_reason(agent_result))
    await asyncio.sleep(_AQ_RETRY_WAIT if wait is None else wait)
    if not is_current():
        _aq_note_dropped(session_key, platform, agent_result, partial=partial, retried=False, recovered=False)
        return agent_result
    second = await run()
    ok = isinstance(second, dict) and not second.get("failed")
    if isinstance(second, dict) and not second.get("interrupted"):
        if not ok:
            second["_aq_retried"] = True
        _aq_note_dropped(session_key, platform, agent_result if ok else second, partial=partial_of(second) if not ok else False,
                         retried=True, recovered=ok)
    return second


def _aq_failed_reply(response, agent_result, notice, add_notice):
    """The person's reply for a failed turn: the cause in plain words, and whether sending it again is safe."""
    if notice == PARTIAL_FAILED_TURN_NOTICE:
        plain = _aq_plain_reason(agent_result) + ". Part of it may already be done, so check that before sending it again."
    elif (agent_result or {}).get("_aq_retried"):
        plain = _aq_plain_reason(agent_result) + ". I tried once more by myself and it failed again. Nothing was done yet, so please send it again in a few minutes."
    else:
        plain = _aq_plain_reason(agent_result) + ". Nothing was done yet, so you can send it again."
    out = add_notice(response, plain)
    if (agent_result or {}).get("_aq_retried") and "I tried once more" not in out:
        out = out + "\\n\\n(I tried once more by myself and it failed again.)"
    return out
`},
  {why:'the turn run',
   from:'            agent_result = await self._run_agent(\n',
   to:'            async def _aq_run_once():  # aqeelos:turn-retry-once (the same turn, run again when it failed before anything ran)\n              return await self._run_agent(\n'},
  {why:'the retry after the turn',
   from:'            _turn_seconds = time.monotonic() - _turn_started_monotonic\n',
   to:`            agent_result = await _aq_run_once()
            agent_result = await _aq_retry_once(
                agent_result, _aq_run_once, history_len=len(history),
                partial_of=lambda r: self._hmwa_failed_turn_notice(r) == PARTIAL_FAILED_TURN_NOTICE,
                is_current=lambda: self._is_session_run_current(_quick_key, run_generation),
                session_key=session_key, platform=_platform_name)
            _turn_seconds = time.monotonic() - _turn_started_monotonic
`},
  {why:'the failed-turn reply',
   from:'                response = self._hmwa_add_failed_turn_notice(response, self._hmwa_failed_turn_notice(agent_result))\n',
   to:'                response = _aq_failed_reply(response, agent_result, self._hmwa_failed_turn_notice(agent_result), self._hmwa_add_failed_turn_notice)\n'}]},
 {tag:'aqeelos:retry-waits-limit',name:'the one more try waits out a short rate limit',file:'gateway/run_turn.py',edits:[
  {why:'how long to wait',
   from:'_AQ_RETRY_WAIT = 8.0\n',
   to:`_AQ_RETRY_WAIT = 8.0
_AQ_RETRY_MAX_WAIT = 900.0  # aqeelos:retry-waits-limit: wait out a short rate limit, never longer than 15 minutes


def _aq_wait_for(agent_result, now=None):
    """Seconds before the one more try: the AI service's own reset when it asked everyone to wait a short while (CH-1, 19 Nov
    2026: the relay held Claude sends for 5 to 9 minutes, so a try after 8 s failed again and the customer got nothing)."""
    r = str((agent_result or {}).get("failure_reason") or "")
    at = (agent_result or {}).get("failure_resets_at")
    if r in ("rate_limit", "upstream_rate_limit", "overloaded") and isinstance(at, (int, float)):
        left = at - (time.time() if now is None else now)
        if 0 < left <= _AQ_RETRY_MAX_WAIT:
            return max(_AQ_RETRY_WAIT, left + 3.0)
    return _AQ_RETRY_WAIT
`},
  {why:'the wait itself',
   from:'    await asyncio.sleep(_AQ_RETRY_WAIT if wait is None else wait)\n',
   to:'    await asyncio.sleep(_aq_wait_for(agent_result) if wait is None else wait)\n'}]},
 {tag:'aqeelos:retry-wait-from-text',name:'the one more try reads the wait from the error when no reset time came with it',file:'gateway/run_turn.py',edits:[
  {why:'the wait when the turn carries no reset time',
   from:'    at = (agent_result or {}).get("failure_resets_at")\n',
   to:`    at = (agent_result or {}).get("failure_resets_at")
    if not isinstance(at, (int, float)):  # aqeelos:retry-wait-from-text (20 Nov 2026: the reset was not stamped, so the try came after 8 s)
        at = _aq_reset_from_text((agent_result or {}).get("error"), time.time() if now is None else now)
`},
  {why:'reading it',
   from:'def _aq_wait_for(agent_result, now=None):\n',
   to:`def _aq_reset_from_text(text, now):
    """The reset time a rate limit's text names: "try again in N seconds" (the Claude connector's wording) or the relay's
    "holding outbound sends until <ISO time>"; None when it names none."""
    import re as _re
    from datetime import datetime as _dt
    t = str(text or "")
    m = _re.search(r"try again in (\\d+) seconds", t)
    if m:
        return now + int(m.group(1))
    m = _re.search(r"holding outbound sends until (\\d{4}-\\d\\d-\\d\\dT[\\d:.]+)Z", t)
    if m:
        try:
            return _dt.fromisoformat(m.group(1) + "+00:00").timestamp()
        except ValueError:
            return None
    return None


def _aq_wait_for(agent_result, now=None):
`}]},
 {tag:'aqeelos:pause-confirm',name:'/pause from a chat asks first: only /pause all stops every agent',file:'gateway/run_busy.py',edits:[
  {why:'a plain /pause explains what it would do; /pause all [reason] does it',
   from:'        state = estop.get_state()\n        if state is not None and not args:\n',
   to:`        # aqeelos:pause-confirm (21 Nov 2026): one tap on /pause in the bot's menu, next to /stop, stopped every agent on the
        # box for an hour, customer lines included, unnoticed. Only "/pause all [reason]" pauses now; /pause alone explains.
        if not (args.lower() == "all" or args.lower().startswith("all ")):
            if estop.get_state() is not None:
                return "⏸️ Everything is already paused. Send /pause off to resume."
            return ("⚠️ /pause stops EVERY agent on this server, customer chats included, until someone sends /pause off. "
                    "To stop only this chat, send /stop. To pause everything anyway, send: /pause all (and a reason if you like)")
        args = args[3:].strip()
        state = estop.get_state()
        if state is not None and not args:
`}]},
 {tag:'aqeelos:pool-prefer',name:'an agent can prefer one account of a provider\'s pool',file:'agent/credential_pool.py',edits:[
  {why:'the per-agent choice, read from the agent\'s own config',
   from:'    return strategy if strategy in SUPPORTED_POOL_STRATEGIES else STRATEGY_FILL_FIRST\n',
   to:`    return strategy if strategy in SUPPORTED_POOL_STRATEGIES else STRATEGY_FILL_FIRST


def get_pool_prefer(provider: str) -> str:
    # aqeelos:pool-prefer: the pool entry id this agent should use first (credential_pool_prefer.<provider>), else ''
    config = _load_config_safe()
    prefer = config.get("credential_pool_prefer") if config else None
    return str(prefer.get(provider, "") or "").strip() if isinstance(prefer, dict) else ""
`},
  {why:'kept with the pool',
   from:'        self._strategy = get_pool_strategy(provider)\n',
   to:'        self._strategy = get_pool_strategy(provider)\n        self._prefer = get_pool_prefer(provider)  # aqeelos:pool-prefer\n'},
  {why:'the preferred account first while it is available; the strategy picks among the rest',
   from:'        if self._strategy == STRATEGY_RANDOM:\n',
   to:'        _pref = next((e for e in available if getattr(self, "_prefer", "") and e.id == self._prefer), None)  # aqeelos:pool-prefer\n        if _pref is not None:\n            entry = _pref\n        elif self._strategy == STRATEGY_RANDOM:\n'}]},
 {tag:'aqeelos:skills-skip-browsers',name:'a skill\'s bundled browsers are not pushed into an agent\'s own terminal',file:'agent/skill_utils.py',edits:[
  {why:'the folders a skill installs for itself',
   from:'    ".venv", "venv", "node_modules", "site-packages", "__pycache__",\n',
   to:'    ".venv", "venv", "node_modules", "site-packages", "__pycache__",\n    "ms-playwright",  # aqeelos:skills-skip-browsers (20 Nov 2026: a 700 MB browser bundle timed out every push)\n'}]},
 {tag:'aqeelos:phone-redaction-setting',name:'phone-number masking is its own per-agent setting',file:'agent/redact.py',edits:[
  {why:'the per-agent switch',
   from:'    with _REDACT_ENABLED_LOCK:\n        _REDACT_ENABLED_BY_HOME[home_key] = enabled\n    return enabled\n',
   to:`    with _REDACT_ENABLED_LOCK:
        _REDACT_ENABLED_BY_HOME[home_key] = enabled
    return enabled


# aqeelos:phone-redaction-setting: masking phone numbers is its own per-agent choice (security.redact_phone_numbers,
# default on), separate from secret redaction, so support agents can read their customers' numbers in full.
_REDACT_PHONES_BY_HOME: dict = {}


def _redact_phones_enabled() -> bool:
    try:
        from hermes_constants import hermes_home_key
        home_key = hermes_home_key()
    except Exception:
        home_key = ""
    cached = _REDACT_PHONES_BY_HOME.get(home_key)
    if cached is not None:
        return cached
    enabled = True
    try:
        from agent.secret_scope import current_secret_scope
        scope = current_secret_scope()
        raw = scope.get("HERMES_REDACT_PHONE_NUMBERS") if scope else None
        if raw is None:
            from hermes_cli.config import load_config_readonly
            cfg_val = (load_config_readonly().get("security") or {}).get("redact_phone_numbers")
            raw = None if cfg_val is None else str(cfg_val)
        if raw is not None:
            enabled = str(raw).strip().lower() in {"1", "true", "yes", "on"}
    except Exception:
        enabled = True  # unreadable setting: keep the safe default
    with _REDACT_ENABLED_LOCK:
        _REDACT_PHONES_BY_HOME[home_key] = enabled
    return enabled
`},
  {why:'the phone pass',
   from:'    if "+" in text:\n        text = _SIGNAL_PHONE_RE.sub(_redact_phone, text)\n\n    return text\n',
   to:'    if "+" in text and _redact_phones_enabled():  # aqeelos:phone-redaction-setting\n        text = _SIGNAL_PHONE_RE.sub(_redact_phone, text)\n\n    return text\n'}]},
 {tag:'aqeelos:clone-no-bot-tokens',name:'a cloned agent never gets another agent\'s bot token',file:'hermes_cli/profile_channels.py',edits:[
  {why:'the clone\'s .env filter',
   from:'        platform = index.platform_for(key) if key else None\n        if key is None or platform is None:\n            kept.append(line)\n',
   to:`        platform = index.platform_for(key) if key else None
        # aqeelos:clone-no-bot-tokens: a bot token saved under any name (CONTINUE_SUPPORT_BOT_TOKEN) is a channel identity too
        if platform is None and key and re.search(r"(^|_)(BOT|APP)_TOKEN(_|$)", key):
            platform = "bot_token"
        if key is None or platform is None:
            kept.append(line)
`}]},
 {tag:'aqeelos:hold-cron-for-restart',name:'no new scheduled runs while aqeelOS waits to restart the engine',file:'cron/scheduler_tick.py',edits:[
  {why:'the tick admission',
   from:'        if can_dispatch is not None and not can_dispatch():\n            _sched.logger.debug("Cron dispatch paused while gateway drains existing work")\n            return 0\n',
   to:`        if can_dispatch is not None and not can_dispatch():
            _sched.logger.debug("Cron dispatch paused while gateway drains existing work")
            return 0
        # aqeelos:hold-cron-for-restart (7 Nov 2026): aqeelOS restarts the engine only when no agent is at work, and
        # schedules every 5-10 minutes kept it from ever being idle (a restart waited 20+ minutes). While the file
        # <root>/aqeelos-hold-cron exists (at most 15 minutes old), no new run starts; due jobs fire on the next tick
        # after the restart, as when the gateway is starting. Runs in progress are never touched.
        try:
            import time as _aq_t
            from agent.file_safety import _hermes_root_path as _aq_root
            _aq_hold = _aq_root() / "aqeelos-hold-cron"
            if _aq_hold.exists() and _aq_t.time() - _aq_hold.stat().st_mtime < 900:
                _sched.logger.debug("Cron dispatch held: aqeelOS is waiting to restart the engine")
                return 0
        except Exception:
            pass
`}]},
 {tag:'aqeelos:cron-owner-store-same-path',name:'a schedule run accepts the owner store when the registry hands back the same database file',file:'cron/scheduler.py',edits:[
  {why:'compare the store by file, not by object identity',
   from:'            if db is not owner[0].db:\n',
   to:`            # aqeelos:cron-owner-store-same-path (21 Nov 2026): every Threads schedule failed with "cron requires the canonical\n            # owner store" because the registry returned a handle for the owner's own state.db that was not the very same\n            # object. The same file is the same store; a different file still fails closed.\n            def _aq_same_file(a, b):\n                try:\n                    return Path(a.db_path).resolve() == Path(b.db_path).resolve()\n                except Exception:\n                    return False\n            if db is not owner[0].db and not _aq_same_file(db, owner[0].db):\n`}]},
 {tag:'aqeelos:cleanup-stack-on-timeout',name:'a schedule cleanup that runs over its time limit logs where it is stuck',file:'cron/scheduler.py',edits:[
  {why:'the stack of the stuck cleanup',
   from:'    if not done.wait(timeout):\n        logger.error(\n            "Job \'%s\': %s exceeded %.1fs; abandoning cleanup so future runs remain dispatchable",\n            job_id,\n            label,\n            timeout)\n        return False\n',
   to:`    if not done.wait(timeout):
        logger.error(
            "Job '%s': %s exceeded %.1fs; abandoning cleanup so future runs remain dispatchable",
            job_id,
            label,
            timeout)
        # aqeelos:cleanup-stack-on-timeout (21 Nov 2026): Threads' schedules hit this 16 times in 3 days and the log
        # said nothing about which step hung. The stuck thread's stack goes to the log, once per run.
        try:
            import traceback as _aq_tb
            _aq_frame = sys._current_frames().get(worker.ident)
            if _aq_frame is not None:
                logger.error("Job '%s': %s is stuck here (aqeelos-cleanup-stack):\\n%s", job_id, label,
                             "".join(_aq_tb.format_stack(_aq_frame))[-4000:])
        except Exception:
            pass
        return False
`}]},
 {tag:'aqeelos:action-env-no-loopback-proxy',name:'an engine update or other dashboard action never rides a plugin proxy on this box',file:'hermes_cli/web_server_gateway.py',edits:[
  {why:'loopback proxies stay in the dashboard',
   from:'    action_env = _profile_action_environment(subcommand, env_overrides)\n',
   to:`    action_env = _profile_action_environment(subcommand, env_overrides)
    # aqeelos:action-env-no-loopback-proxy (21 Nov 2026): the billion-context plugin points the dashboard's own
    # HTTPS_PROXY at its proxy on 127.0.0.1, and every action inherited it. Elkiya's engine update failed on
    # "api.github.com did not answer within 10 seconds" while that proxy was restarting. A proxy on this box belongs
    # to the dashboard process; a detached action goes direct (a real proxy elsewhere is kept).
    for _aq_key in ("HTTPS_PROXY", "https_proxy", "HTTP_PROXY", "http_proxy", "ALL_PROXY", "all_proxy"):
        _aq_val = (action_env or {}).get(_aq_key) or ""
        if any(h in _aq_val for h in ("://127.", "://localhost", "://[::1]")):
            action_env.pop(_aq_key, None)
`}]},
 {tag:'aqeelos:mcp-no-loopback-proxy',name:'a tool server (n8n, Airtable) never rides a plugin proxy on this box',file:'tools/mcp_tool_transport.py',ifHas:'def _mcp_proxy_mounts(',edits:[
  {why:'loopback proxies are not mounted for tool servers',
   from:'    host = urllib.parse.urlsplit(url).hostname or ""\n    if not host or is_loopback_host(host) or should_bypass_proxy(url) or urllib.request.proxy_bypass(host):\n',
   to:`    host = urllib.parse.urlsplit(url).hostname or ""
    # aqeelos:mcp-no-loopback-proxy (1 Dec 2026): the billion-context plugin points HTTPS_PROXY at its own proxy on 127.0.0.1
    # (for the model's traffic) and this rebuilt it for every tool server too: n8n and Airtable went through it and got
    # "502", and its failures restarted the engine. A proxy on this box is never a tool server's; a real one elsewhere is.
    _aq_sch = (urllib.parse.urlsplit(url).scheme or "https").lower()
    _aq_px = (os.environ.get(_aq_sch + "_proxy") or os.environ.get(_aq_sch.upper() + "_PROXY")
              or os.environ.get("all_proxy") or os.environ.get("ALL_PROXY") or "")
    if any(h in _aq_px for h in ("://127.", "://localhost", "://[::1]")):
        return None
    if not host or is_loopback_host(host) or should_bypass_proxy(url) or urllib.request.proxy_bypass(host):
`}]},
 {tag:'aqeelos:script-failure-held',name:'a failed script-only schedule reports to aqeelOS and alerts once, never a raw traceback',file:'cron/scheduler.py',edits:[
  {why:'the script-failed alert',
   from:'        # Deliver the error: a silently broken watchdog is the worst-case outcome.\n        alert = (\n            f"⚠ Cron watchdog \'{job_name}\' script failed\\n\\n"\n            f"{output}\\n\\n"\n            f"Time: {now_iso}"\n        )\n',
   to:`        # Deliver the error: a silently broken watchdog is the worst-case outcome.
        # aqeelos:script-failure-held (7 Nov 2026): the raw output (often a traceback) went to the chat on every run, every
        # 5 minutes. The error goes to aqeelOS (the agent's my_health and its next message); the chat gets one short line
        # per kind of error per 6 hours, and silence in between. aqeelOS down = the old alert, so a failure is never lost.
        alert = None
        try:
            import hashlib as _aq_h, urllib.request as _aq_u
            from pathlib import Path as _aq_P
            _aq_home = _aq_P(str(_get_hermes_home())).resolve()
            _aq_agent, _aq_root = (_aq_home.name, _aq_home.parent.parent) if _aq_home.parent.name == "profiles" else ("default", _aq_home)
            _aq_key = (_aq_root / "secrets" / "agent-live.key").read_text().strip()
            _aq_body = json.dumps({"key": _aq_key, "agent": _aq_agent, "platform": "cron", "session": str(job_id),
                                   "error": "Schedule " + str(job_name) + " (" + str(job_id) + ") failed:\\n" + str(output)[-4000:]}).encode()
            with _aq_u.urlopen(_aq_u.Request("http://127.0.0.1:4400/agent-live/held", data=_aq_body,
                                             headers={"content-type": "application/json"}, method="POST"), timeout=10) as _aq_r:
                _aq_res = json.loads(_aq_r.read() or b"{}")
            _aq_last = (str(output).strip().splitlines() or [""])[-1][:200]
            alert = SILENT_MARKER if int(_aq_res.get("count") or 1) > 1 and not _aq_res.get("tell") else (
                f"⚠ Schedule '{job_name}' failed: {_aq_last}\\nThe details are in my health list (my_health); I will fix the script.")
        except Exception:
            alert = None
        if alert is None:
          alert = (
            f"⚠ Cron watchdog '{job_name}' script failed\\n\\n"
            f"{output}\\n\\n"
            f"Time: {now_iso}"
          )
`}]},
 {tag:'aqeelos:plugin-turn-halt',name:'a plugin turn-abort message interrupts the batch so the loop ends cleanly',file:'agent/tool_executor.py',edits:[
  {why:'the pre_tool_call hook dispatch',
   from:'def _pre_tool_block(agent, ref: _ToolCallRef):\n    """Run ``pre_tool_call`` plugin hooks; returns ``(block_message, final_args)`` with any\n    hook-modified args applied. Hook failures never block."""\n    try:\n        from hermes_cli.plugins import _dispatch_pre_tool_call_hooks\n\n        block_msg, modified_args = _dispatch_pre_tool_call_hooks(\n            ref.name,\n            ref.args,\n            **tool_hook_ids(agent, ref.task_id, ref.call_id),\n            middleware_trace=list(ref.trace),\n        )\n        return block_msg, (ref.args if modified_args is None else modified_args)\n',
   to:`_AQ_PLUGIN_TURN_HALT = True  # aqeelos:plugin-turn-halt


def _pre_tool_block(agent, ref: _ToolCallRef):
    """Run \`\`pre_tool_call\`\` plugin hooks; returns \`\`(block_message, final_args)\`\` with any
    hook-modified args applied. Hook failures never block."""
    try:
        from hermes_cli.plugins import _dispatch_pre_tool_call_hooks

        block_msg, modified_args = _dispatch_pre_tool_call_hooks(
            ref.name,
            ref.args,
            **tool_hook_ids(agent, ref.task_id, ref.call_id),
            middleware_trace=list(ref.trace),
        )
        # aqeelos:plugin-turn-halt (1 Dec 2026): a plugin's "[aqeelOS turn abort]" message ends a stuck loop
        if isinstance(block_msg, str) and block_msg.startswith("[aqeelOS turn abort]"):
            _aq_msg = block_msg[len("[aqeelOS turn abort]"):].strip() or "I got stuck repeating steps that could not run, so I stopped this turn. Please ask me again."
            agent._aq_turn_halt = (getattr(agent, "_current_turn_id", "") or "", _aq_msg)
            from agent.interrupt_compat import request_hard_interrupt as _aq_interrupt
            _aq_interrupt(agent, "Stop requested", tool_reason="aqeelos turn abort")
        return block_msg, (ref.args if modified_args is None else modified_args)
`}]},
 {tag:'aqeelos:plugin-turn-halt',name:'a plugin turn-abort ends the tool loop and delivers its plain message',file:'agent/turn_tool_round.py',edits:[
  {why:'the controlled halt check after a tool round',
   from:'    if agent._tool_guardrail_halt_decision is not None:\n',
   to:`    # aqeelos:plugin-turn-halt (1 Dec 2026): a plugin (aqeelos-live) asked to end a stuck turn after repeated
    # refused tool calls. Break out of the loop and deliver its plain message instead of looping for ever.
    _aq_tid = getattr(agent, "_current_turn_id", "") or ""
    _aq_raw = getattr(agent, "_aq_turn_halt", None)
    agent._aq_turn_halt = None
    _aq_halt = (_aq_raw[1] if isinstance(_aq_raw, tuple) and len(_aq_raw) == 2 and _aq_raw[0] == _aq_tid
                else (_aq_raw if isinstance(_aq_raw, str) else None))
    import sys as _aq_sys
    for _aq_mod in list(_aq_sys.modules.values()):
        _aq_pop = getattr(_aq_mod, "pop_turn_abort", None)
        if callable(_aq_pop):
            try:
                _aq_popped = _aq_pop(getattr(agent, "session_id", "") or "", _aq_tid)
            except Exception:
                _aq_popped = None
            if _aq_popped and not _aq_halt:
                _aq_halt = _aq_popped
    if _aq_halt:
        with suppress(Exception):
            agent.clear_interrupt()
        _turn_exit_reason = "aqeelos_turn_abort"
        final_response = str(_aq_halt)
        append_message(messages, {"role": "assistant", "content": final_response})
        if final_response:
            agent._safe_print(f"\\n{final_response}\\n")
            if agent.stream_delta_callback and not getattr(agent, "_hold_stream", False):
                with suppress(Exception):
                    agent.stream_delta_callback(final_response)
                    agent.stream_delta_callback(None)
        return _verdict("break")

    if agent._tool_guardrail_halt_decision is not None:
`}]},
 {tag:'aqeelos:chat-turn-cap',name:'chat turns keep a sane cap on API calls per turn',file:'gateway/run_turn_runner.py',edits:[
  {why:'the chat turn iteration cap',
   from:'        from gateway.hosted_room_execution_policy import current_room_execution_policy\n        room = current_room_execution_policy()\n        if room is not None:\n            max_iterations = room.max_iterations\n            ctx.enabled_toolsets = list(room.enabled_toolsets)\n',
   to:`        from gateway.hosted_room_execution_policy import current_room_execution_policy
        room = current_room_execution_policy()
        if room is not None:
            max_iterations = room.max_iterations
            ctx.enabled_toolsets = list(room.enabled_toolsets)
        # aqeelos:chat-turn-cap (1 Dec 2026): chat turns keep a sane API-call cap (default 40; override with
        # AQEELOS_CHAT_MAX_TURNS in .env or extra.chat_max_turns in config.yaml, 0 = use agent.max_turns).
        # CLI, cron and explicit launch policies keep their own max_turns budget.
        if room is None and not policy and platform_key not in ("cli", "local", "cron", "schedule"):
            import os as _aq_os
            _aq_cap_raw = _aq_os.environ.get("AQEELOS_CHAT_MAX_TURNS")
            if _aq_cap_raw in (None, ""):
                _aq_cfg = getattr(ctx, "user_config", None) or {}
                _aq_cap_raw = (_aq_cfg.get("extra") or {}).get("chat_max_turns")
                if _aq_cap_raw is None:
                    _aq_cap_raw = (_aq_cfg.get("agent") or {}).get("chat_max_turns")
            try:
                _aq_cap = 40 if _aq_cap_raw in (None, "") else int(_aq_cap_raw)
            except (TypeError, ValueError):
                _aq_cap = 40
            if _aq_cap > 0 and max_iterations > _aq_cap:
                max_iterations = _aq_cap
`}]}];

// v0.23.3 (21 Nov 2026, AU-21): the engine P&P moved to on 20 Nov rewrote or moved the places of seven fixes. Each edit may
// carry alts (the same change where the newer engine has it); a fix whose code moved to another file has ifHas (applies only
// where that text still is) and a second entry for the new file. The older engine (Elkiya until it moves) is unchanged.
// unless (6 Dec 2026, v0.23.6): a fix is skipped where that text is, for upstream's own fix of the same thing.
{const fix=(tag,file)=>FIXES.find(f=>f.tag===tag&&(!file||f.file===file)),edit=(tag,why)=>fix(tag).edits.find(e=>e.why===why);
 const alt=(tag,why,a)=>{const e=edit(tag,why);(e.alts||=[]).push(typeof a==='function'?a(e):a)};
 // v0.23.3 does it itself (a typed reply to a person's voice note stays TEXT with the note as speech input) and uses AUDIO
 // on purpose for what is never transcribed (the bot's own voice note, an audio file): only the mark goes in, so the
 // live test sees the fix accounted for, and upstream's rule stands
 alt('aqeelos:audio-stt','which audio goes to speech-to-text',{
  from:'    if mtype in {MessageType.AUDIO, MessageType.DOCUMENT}:\n        return False\n    return mime.startswith("audio/") or (mtype == MessageType.VOICE and mime in {"", "application/octet-stream"})\n',
  to:`    # aqeelos:audio-stt: upstream (v0.23.3) keeps a replied-to voice note as speech input itself; AUDIO marks what is
    # never transcribed (the bot's own voice note, an audio file), so nothing changes here
    if mtype in {MessageType.AUDIO, MessageType.DOCUMENT}:
        return False
    return mime.startswith("audio/") or (mtype == MessageType.VOICE and mime in {"", "application/octet-stream"})
`});
 const oldLog='                logger.error(\n                    "[%s] Dropping inbound message: no gateway message handler "\n                    "is installed on this adapter. The adapter is connected and "\n                    "can send, but every inbound message is discarded.",\n                    self.name,\n                )\n';
 const newLog='                logger.error("[%s] Dropping inbound message: no gateway message handler is installed on this "\n                             "adapter. The adapter is connected and can send, but every inbound message is "\n                             "discarded.", self.name)\n';
 alt('aqeelos:hold-inbound-during-restart','the no-handler drop',e=>({from:e.from.replace(oldLog,newLog),to:e.to.replace(oldLog,newLog)}));
 const oldImp='from gateway.platforms.base_log_safety import safe_url_for_log\n',newImp='from gateway.platforms.base_log_safety import _log_safe_path, describe_proxy_error, env_proxy_for_redaction, safe_proxy_url_for_log, safe_url_for_log\n';
 alt('aqeelos:hold-inbound-during-restart','the hold and replay helpers',e=>({from:newImp,to:e.to.replace(oldImp,newImp)}));
 alt('aqeelos:platform-toolset-excludes','subtract channel exclusions after resolving the full default set',e=>({from:e.from.replace('toolset_names)\n','toolset_names, config)\n'),to:e.to.replace('toolset_names)\n','toolset_names, config)\n')}));
 // the replaced-state.db halt moved, as it was, to persistence/sqlite/_holder.py
 const db=fix('aqeelos:replaced-db-log-once','hermes_state.py');db.ifHas='_STATE_DB_REPLACED_MSG';
 FIXES.push({...db,file:'persistence/sqlite/_holder.py',ifHas:undefined});
 // the pool's pick moved to agent/credential_pool_selection.py (_strategy_pick)
 const pool=fix('aqeelos:pool-prefer','agent/credential_pool.py');pool.ifHas='        if self._strategy == STRATEGY_RANDOM:\n';
 FIXES.push({...pool,ifHas:undefined,edits:pool.edits.slice(0,2)},
  {tag:'aqeelos:pool-prefer',name:pool.name,file:'agent/credential_pool_selection.py',edits:[{why:'the preferred account first while it is available; the strategy picks among the rest',
   from:'    def _strategy_pick(self, available: list[PooledCredential]) -> PooledCredential:\n        from agent.credential_pool import STRATEGY_LEAST_USED, STRATEGY_RANDOM\n',
   to:'    def _strategy_pick(self, available: list[PooledCredential]) -> PooledCredential:\n        from agent.credential_pool import STRATEGY_LEAST_USED, STRATEGY_RANDOM\n        _pref = next((e for e in available if getattr(self, "_prefer", "") and e.id == self._prefer), None)  # aqeelos:pool-prefer\n        if _pref is not None:\n            return _pref\n'}]});
 // the engine now has security.redact_phone_numbers itself, for chat replies only; ours also keeps numbers in logs and tool output
 const ph=fix('aqeelos:phone-redaction-setting','agent/redact.py');ph.ifHas='        _REDACT_ENABLED_BY_HOME[home_key] = enabled\n    return enabled\n';
 FIXES.push({tag:'aqeelos:phone-redaction-setting',name:ph.name,file:'agent/redact.py',edits:[
  {why:'the per-agent switch',from:'def _redact_enabled() -> bool:\n',
   to:`# aqeelos:phone-redaction-setting: security.redact_phone_numbers: false keeps phone numbers in full everywhere (tool output
# and logs too, not only chat replies as the engine's own setting does), so support agents can read their customers' numbers.
_AQ_PHONES_BY_HOME: dict = {}


def _aq_phones_masked() -> bool:
    try:
        from hermes_constants import hermes_home_key
        home_key = hermes_home_key()
    except Exception:
        home_key = ""
    cached = _AQ_PHONES_BY_HOME.get(home_key)
    if cached is not None:
        return cached
    _AQ_PHONES_BY_HOME[home_key] = True  # while the setting is read (its own logging is redacted too)
    try:
        from agent.redact_phone_policy import chat_keeps_phone_numbers
        masked = not chat_keeps_phone_numbers()
    except Exception:
        masked = True  # unreadable setting: keep the safe default
    _AQ_PHONES_BY_HOME[home_key] = masked
    return masked


def _redact_enabled() -> bool:
`},
  {why:'the phone pass',from:'    if "+" in text and not keep_phone_numbers:  # opt-out: agent.redact_phone_policy\n',
   to:'    if "+" in text and not keep_phone_numbers and _aq_phones_masked():  # opt-out: agent.redact_phone_policy; aqeelos:phone-redaction-setting\n'}]})}


// v0.23.6 (6 Dec 2026): the engine moved modules into packages (tools/mcp_oauth.py is now a shim for tools/mcp/oauth.py, the
// platform toolset resolver went to tools/toolsets.py, the context-overflow helper to gateway/run_turn_context_overflow.py, /pause
// to agent/estop.py's pause_command) and rewrote the cron owner-store check. Same fixes at their new places.
{const fix=(tag,file)=>FIXES.find(f=>f.tag===tag&&(!file||f.file===file)),edit=(tag,why)=>fix(tag).edits.find(e=>e.why===why);
 const alt=(tag,why,a)=>{const e=edit(tag,why);(e.alts||=[]).push(typeof a==='function'?a(e):a)};
 const oa=fix('aqeelos:oauth-keep-tokens-same-client','tools/mcp_oauth.py');oa.ifHas='def _invalidate_tokens_on_client_change(';
 FIXES.push({...oa,file:'tools/mcp/oauth.py',ifHas:undefined});
 const tc=fix('aqeelos:platform-toolset-excludes','hermes_cli/tools_config.py');tc.ifHas='\ndef _get_platform_tools(';  // the resolver, not the edit's place: a changed place still reports
 FIXES.push({...tc,file:'tools/toolsets.py',ifHas:undefined});
 // the helpers' old neighbour (_is_context_overflow_failure) left run_turn.py: they go in front of its first module function
 alt('aqeelos:turn-retry-once','the helpers',e=>({from:'def _unexpected_silence_reply() -> str:\n',
  to:'from gateway.run_turn_context_overflow import is_context_overflow_failure_result  # aqeelos:turn-retry-once'+e.to.slice(e.from.length)+'\n\ndef _unexpected_silence_reply() -> str:\n'}));
 alt('aqeelos:pause-confirm','a plain /pause explains what it would do; /pause all [reason] does it',{
  from:'        from agent.estop import pause_command\n        return pause_command(event.get_command_args() or "")\n',
  to:`        from agent.estop import pause_command
        # aqeelos:pause-confirm (21 Nov 2026): one tap on /pause in the bot's menu, next to /stop, stopped every agent on the
        # box for an hour, customer lines included, unnoticed. Only "/pause all [reason]" pauses now; /pause alone explains.
        args = (event.get_command_args() or "").strip()
        if args.lower() not in {"off", "resume", "stop", "disengage"}:
            if not (args.lower() == "all" or args.lower().startswith("all ")):
                from agent import estop
                if estop.get_state() is not None:
                    return "⏸️ Everything is already paused. Send /pause off to resume."
                return ("⚠️ /pause stops EVERY agent on this server, customer chats included, until someone sends /pause off. "
                        "To stop only this chat, send /stop. To pause everything anyway, send: /pause all (and a reason if you like)")
            args = args[3:].strip()
        return pause_command(args)
`});
 // upstream compares the owner's store by its shared holder (persistence serves_same_store: the same file and generation, v0.23.3
 // on), so a second handle on the owner's own state.db is accepted there: the fix is skipped where that check is (unless)
 fix('aqeelos:cron-owner-store-same-path','cron/scheduler.py').unless='serves_same_store(';
 // three files are gone from their old place, not shims, so the old entries found nothing and said nothing: the same edits at
 // the new paths (the old file is missing on v0.23.6, so only one of each pair ever applies)
 for(const [tag,from,to] of [['aqeelos:mcp-auth-park-fast','tools/mcp_tool_errors.py','tools/mcp/errors.py'],
  ['aqeelos:quiet-usage-sync','tools/environments/file_sync.py','terminal_backends/file_sync.py'],
  ['aqeelos:mcp-no-loopback-proxy','tools/mcp_tool_transport.py','tools/mcp/transport.py']])FIXES.push({...fix(tag,from),file:to});
}

// an engine that already has an older text of a fix gets the newer one in place (the tag alone would keep the old text, and the
// engine check would then see the live engine differ from a clean one): {file, name, from, to}
export const UPGRADES=[
 {file:'gateway/platforms/base.py',name:'held messages under the engine\'s root',from:'_AQ_HELD_DIR = os.path.join(os.path.expanduser("~"), ".hermes", "aqeelos-held-inbound")\n',
  to:'def _aq_held_dir():\n    # the engine\'s own root (~/.hermes on the servers, the same folder as before; the isolated home under the engine\'s tests)\n    try:\n        from agent.file_safety import _hermes_root_path\n        return str(_hermes_root_path() / "aqeelos-held-inbound")\n    except Exception:\n        return os.path.join(os.path.expanduser("~"), ".hermes", "aqeelos-held-inbound")\n\n\n'},
 {file:'gateway/platforms/base.py',name:'held messages under the engine\'s root',from:'    return os.path.join(_AQ_HELD_DIR, "%s-%s.pickle-lines" % (plat, key))',to:'    return os.path.join(_aq_held_dir(), "%s-%s.pickle-lines" % (plat, key))'},
 {file:'gateway/platforms/base.py',name:'held messages under the engine\'s root',from:'        os.makedirs(_AQ_HELD_DIR, mode=0o700, exist_ok=True)',to:'        os.makedirs(os.path.dirname(f), mode=0o700, exist_ok=True)'},
 // 5 Dec 2026 audit: kept messages are read back with _aq_event_loads, never a bare pickle.loads (the in-flight journal's
 // reader changes in engine/patches/2026-12-05-inbound-no-pickle.patch)
 {file:'gateway/platforms/base.py',name:'kept messages load without running code',from:'\n\nasync def _aq_replay_held(adapter, f):\n    adapter._aq_replaying = True\n    try:\n        work = f + ".replaying-%d" % os.getpid()\n        try:\n            os.rename(f, work)\n        except OSError:\n            return\n        import base64, pickle\n',to:'\n\ndef _aq_event_loads(data):\n    """An inbound message kept on disk (held during a restart, or in flight when an engine stopped) back from its pickle,\n    without running anything the file names (audit 5 Dec 2026). Only the gateway\'s own dataclasses and enums\n    (MessageEvent, SessionSource, MessageType, Platform) and datetime values are rebuilt; anything else (a platform\n    library\'s raw message, or os.system in a doctored file) becomes an inert placeholder, and the raw message is dropped,\n    as the in-flight journal\'s own fallback does."""\n    import dataclasses, datetime, enum, io, pickle, sys\n\n    class _Gone:\n        def __new__(cls, *a, **k):\n            return object.__new__(cls)\n\n        def __init__(self, *a, **k):\n            pass\n\n        def __setstate__(self, state):\n            pass\n\n    class _Only(pickle.Unpickler):\n        def find_class(self, module, name):\n            if "." not in name and module.split(".", 1)[0] in ("gateway", "plugins"):\n                obj = getattr(sys.modules.get(module), name, None)\n                if isinstance(obj, type) and (dataclasses.is_dataclass(obj) or issubclass(obj, enum.Enum)):\n                    return obj\n            if module == "datetime" and name in ("datetime", "date", "time", "timedelta", "timezone"):\n                return getattr(datetime, name)\n            return _Gone\n\n    event = _Only(io.BytesIO(data)).load()\n    if not dataclasses.is_dataclass(event) or isinstance(event, type):\n        raise pickle.UnpicklingError("not a kept message")\n    if isinstance(getattr(event, "raw_message", None), _Gone):\n        event.raw_message = None\n    return event\n\n\nasync def _aq_replay_held(adapter, f):\n    adapter._aq_replaying = True\n    try:\n        work = f + ".replaying-%d" % os.getpid()\n        try:\n            os.rename(f, work)\n        except OSError:\n            return\n        import base64\n'},
 {file:'gateway/platforms/base.py',name:'kept messages load without running code',from:'                event = pickle.loads(base64.b64decode(blob))\n                await adapter.handle_message(event)\n',to:'                event = _aq_event_loads(base64.b64decode(blob))\n                await adapter.handle_message(event)\n'}];

// one engine file's text → {out (null when nothing changed), applied:[names], errors:[text]}
export function fixFile(file,src){let out=src;const applied=[],errors=[];
 for(const u of UPGRADES)if(u.file===file&&out.split(u.from).length===2){out=out.replace(u.from,()=>u.to);if(!applied.includes(u.name))applied.push(u.name)}
 for(const f of FIXES.filter(x=>x.file===file)){if(out.includes(f.tag)||(f.ifHas&&!out.includes(f.ifHas))||(f.unless&&out.includes(f.unless)))continue;let next=out,bad=null;
  for(const e of f.edits){const u=pickEdit(next,e);if(!u){bad=f.name+': the place for '+e.why+' changed upstream';break}next=next.replace(u.from,()=>u.to)}
  if(bad)errors.push(bad);else{out=next;applied.push(f.name)}}
 return {out:applied.length?out:null,applied,errors}}
export const FILES=[...new Set(FIXES.map(f=>f.file))];

if(import.meta.url===`file://${process.argv[1]}`){const [,,engine,outDir]=process.argv;let bad=0;
 for(const f of FILES){const src=await readFile(path.join(engine,f),'utf8'),r=fixFile(f,src);for(const e of r.errors){console.error('✗ '+e);bad++}
  const o=path.join(outDir,f);await mkdir(path.dirname(o),{recursive:true});await writeFile(o,r.out??src);console.log(f+': '+(r.applied.join(', ')||'nothing to change'))}
 process.exit(bad?1:0)}
