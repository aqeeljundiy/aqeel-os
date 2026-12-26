"""aqeelOS browser tabs (26 Dec 2026): the engine's side of the tab limit. The app's side is app/tab-limit.mjs.

1) One run, one tab. Before a browser_exec script a short line is put that loads in_browser.py in the helper's process: new_tab()
   goes to the run's own tab, at most 3 tabs per run. A file per chat (<home>/cache/browser-use/aq-tabs/) says which tabs the run
   opened and which one it works in; at the end of the run it is marked as ended and the app closes the extra ones.
2) Stuck. The same browser step failing 3 times in the same way ends that way of working: the agent is told to stop and ask, and
   further browser calls of that run are refused (stuck.py).

Any failure here leaves the call as it was (fail open).
"""
import ast
import hashlib
import json
import logging
import os
import threading
import time
from pathlib import Path

from . import stuck

logger = logging.getLogger(__name__)
HERE = Path(__file__).resolve().parent
MAX_TABS = 3
NOBODY = {"cron", "webhook", "subagent", "batch"}   # no chat a person goes on in: none of its tabs is kept
_runs = {}   # (session, turn) → {"equal": counts, "stop": bool, "files": set}
_lock = threading.Lock()


def _home() -> Path:
    try:
        from hermes_constants import get_hermes_home
        h = Path(get_hermes_home())
    except Exception:
        h = Path(os.environ.get("HERMES_HOME") or Path.home() / ".hermes")
    # an extra number of an agent (<agent>--2) has a home of its own and drives the same browser
    if h.parent.name == "profiles" and "--" in h.name:
        base = h.name.split("--")[0]
        return h.parent.parent if base == "default" else h.parent / base
    return h


def _file(session_id) -> Path:
    return _home() / "cache" / "browser-use" / "aq-tabs" / (hashlib.sha1(str(session_id).encode()).hexdigest()[:16] + ".json")


def _load(path) -> dict:
    try:
        s = json.loads(Path(path).read_text(encoding="utf-8"))
        return s if isinstance(s, dict) else {}
    except (OSError, ValueError):
        return {}


def _save(path, s) -> None:
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_name("%s.%d.%d.tmp" % (path.name, os.getpid(), threading.get_ident()))
    with os.fdopen(os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600), "w", encoding="utf-8") as f:
        json.dump(s, f)
    os.replace(tmp, path)


def _run(session_id, turn_id, task_id=""):
    key = (str(session_id or task_id or ""), str(turn_id or ""))
    with _lock:
        r = _runs.get(key)
        if r is None:
            while len(_runs) > 200:
                _runs.pop(next(iter(_runs)))
            r = _runs[key] = {"equal": {}, "stop": False, "files": set()}
        return key, r


def with_line(code, line):
    """The script with one line before its first statement: after the opening comment (the step's name in the chat), a docstring
    and __future__ imports. Unchanged when it does not parse; then it fails on its own words."""
    try:
        body = ast.parse(code).body
    except (SyntaxError, ValueError):
        return code
    i = 1 if body and isinstance(body[0], ast.Expr) and isinstance(getattr(body[0], "value", None), ast.Constant) \
        and isinstance(body[0].value.value, str) else 0
    while i < len(body) and isinstance(body[i], ast.ImportFrom) and body[i].module == "__future__":
        i += 1
    if i >= len(body):
        return code
    at = min([body[i].lineno] + [d.lineno for d in getattr(body[i], "decorator_list", [])])
    if i and body[i - 1].end_lineno >= at:   # two statements on one line
        return code
    lines = code.splitlines(keepends=True)
    return "".join(lines[:at - 1]) + line + "\n" + "".join(lines[at - 1:])


def _prepared(args, key, run):
    path = _file(key[0])
    s = _load(path)
    this = hashlib.sha1("|".join(key).encode()).hexdigest()[:12]
    if s.get("run") != this:   # a new run of this chat goes on in the tabs the last one left
        s["sessions"] = []
    s = {"tabs": [], "current": "", **s, "run": this, "at": time.time(), "ended": 0}
    _save(path, s)
    run["files"].add(str(path))
    # short on purpose: the loop guard of aqeelos-live compares the beginning of a call
    line = 'exec(__import__("pathlib").Path(%r).read_text("utf-8"),{"G":globals(),"HERE":%r,"STATE":%r})' % (
        str(HERE / "in_browser.py"), str(HERE), str(path))
    return {**args, "code": with_line(str(args.get("code") or ""), line)}


def _around(tool_name="", args=None, next_call=None, session_id="", turn_id="", task_id="", **_):
    if not str(tool_name).startswith("browser_") or not isinstance(args, dict):
        return next_call(args)
    key, run = _run(session_id, turn_id, task_id)
    sent = args
    if tool_name == "browser_exec" and not run["stop"] and key[0]:
        try:
            sent = _prepared(args, key, run)
        except Exception as e:
            logger.debug("aqeelos-tabs: %s", e)
            sent = args
    result = next_call(sent)
    try:
        if tool_name == "browser_exec" and args.get("session") and key[0]:
            s = _load(_file(key[0]))
            if s and args["session"] not in s.get("sessions", []):
                _save(_file(key[0]), {**s, "sessions": [*s.get("sessions", []), args["session"]][-20:]})
        with _lock:
            stop = stuck.judge(run["equal"], tool_name, args, result)
        if stop and not run["stop"]:
            run["stop"] = True
            logger.warning("aqeelos-tabs: the same browser step failed %d times in session %s", stuck.MAX_EQUAL, key[0])
            return stuck.with_note(result)
    except Exception as e:
        logger.debug("aqeelos-tabs: %s", e)
    return result


def _pre_tool(tool_name="", args=None, session_id="", turn_id="", task_id="", **_):
    """Refuses a browser call of a run that was told to stop, and a named session when the run has its 3 tabs."""
    if not str(tool_name).startswith("browser_"):
        return None
    try:
        key, run = _run(session_id, turn_id, task_id)
        if run["stop"]:
            return {"action": "block", "message": stuck.PAUSED}
        name = tool_name == "browser_exec" and isinstance(args, dict) and args.get("session")
        if name and key[0]:
            s = _load(_file(key[0]))
            if name not in s.get("sessions", []) and len(s.get("tabs") or []) >= MAX_TABS:
                return {"action": "block", "message": (
                    "[aqeelOS] This run already has %d browser tabs, the most one run may have, and a new session needs one more. Go on in "
                    "a session you have, or close a tab first with close_tab(id)." % MAX_TABS)}
    except Exception as e:
        logger.debug("aqeelos-tabs: %s", e)
    return None


def _end(session_id="", turn_id="", task_id="", platform="", **_):
    """The run is over: the app closes the tabs it leaves behind."""
    try:
        with _lock:
            run = _runs.pop((str(session_id or task_id or ""), str(turn_id or "")), None)
            if run is None:   # the engine gave the chat a new id in the middle of the run
                k = next((k for k in _runs if turn_id and k[1] == str(turn_id)), None)
                run = _runs.pop(k) if k else None
        for path in (run or {}).get("files", ()):
            s = _load(path)
            if s.get("tabs"):
                _save(path, {**s, "ended": time.time(), "at": time.time(), "person": str(platform or "").lower() not in NOBODY})
            else:
                Path(path).unlink(missing_ok=True)
    except Exception as e:
        logger.debug("aqeelos-tabs: %s", e)


def register(ctx) -> None:   # nothing of the engine is imported here or above: plugins load in the middle of its start, against a clock
    ctx.register_middleware("tool_execution", _around)
    ctx.register_hook("pre_tool_call", _pre_tool)
    ctx.register_hook("on_session_end", _end)
