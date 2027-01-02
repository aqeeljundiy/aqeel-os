"""aqeelOS memory across chats (26 Dec 2026).

One person talks to an agent in several places (Telegram, WhatsApp, the app). This plugin lets the agent know what was said in
the other places, and keeps it from telling the wrong people. Installed by aqeelOS into every agent's home (app/agent-live.mjs).

1) Chat search (session_search) shows only what the person reading the answer may see. In a group: that group's own chats. In a
   private chat: that person's own chats; for the owner, all of this agent's. Another agent's chats: only when aqeelOS says the two
   agents share them. Before this a search in a group returned the owner's private chats, and any agent could open any other's.
2) "Since you last spoke here": before the first answer after somebody moved here from another app or topic, the newest lines of
   their other chats with this agent. Only in a private chat, only for a verified person, never in a Code chat (28 Dec 2026: each belongs
   to its own project; aqeelOS says which those are). Off per agent: aqeelos: {cross_chat: false}
3) The notes about the owner (USER.md) stay out of customer runs and of rooms with outsiders.
4) "link 12345678" in a private message: a one-time code that proves two accounts are one person. link_my_account makes the code.
5) ask_agent (the main agent): a task goes to another agent with its context, and the answer comes back (app/ask-agent.mjs).
6) What the agent sends out stays in the chat that gets it: a new WhatsApp schedule keeps its messages there (attach_to_session);
   messages sent through aqeelOS are kept by app/relay.mjs.

Who is reading is decided by aqeelOS on this box (app/reader.mjs) from the engine's own record of the chat, never by the model.
aqeelOS not answering means less is shown (this chat only), never more; it never stops an agent answering.
"""
import dataclasses
import functools
import importlib
import importlib.abc
import importlib.machinery
import inspect
import json
import logging
import os
import re
import sqlite3
import sys
import threading
import time
import urllib.request
from pathlib import Path

logger = logging.getLogger(__name__)
URL = os.environ.get("AQEELOS_LIVE_URL", "http://127.0.0.1:4400/agent-live")
WEB = {"api_server", "webui", "web", "aqeelos", "local", ""}
RUNS = {"cron", "tool", "subagent", "oneshot", "kanban", "cli"}
PHONE = {"whatsapp", "sms"}
APPS = {"telegram": "Telegram", "whatsapp": "WhatsApp", "slack": "Slack", "discord": "Discord", "signal": "Signal", "email": "Email"}


def _home() -> Path:
    try:
        from hermes_constants import get_hermes_home
        return Path(get_hermes_home())
    except Exception:
        return Path(os.environ.get("HERMES_HOME") or Path.home() / ".hermes")


def _agent_and_root(home=None):
    h = Path(home or _home()).resolve()
    if h.parent.name == "profiles":
        return h.name, h.parent.parent
    return "default", h


def _post(path: str, data: dict, timeout: float = 3) -> dict:
    agent, root = _agent_and_root()
    key = (root / "secrets" / "agent-live.key").read_text().strip()
    body = json.dumps({**data, "key": key, "agent": agent}).encode()
    req = urllib.request.Request(URL + path, data=body, headers={"content-type": "application/json"}, method="POST")
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return json.loads(r.read() or b"{}")


# ---- the engine's own record of a chat ----
COLS = ("id", "parent_session_id", "source", "user_id", "chat_id", "chat_type", "thread_id")


def _connect(db_path):
    return sqlite3.connect("file:" + str(db_path) + "?mode=ro", uri=True, timeout=2)


def _row(con, sid):
    r = con.execute("SELECT " + ", ".join(COLS) + " FROM sessions WHERE id = ?", (sid,)).fetchone()
    return dict(zip(COLS, r)) if r else None


def origin(con, session_id):
    """The chat a run belongs to: itself, or for a helper the chat that started it. With .chain, it and the chats it continues."""
    row, first, chain, seen = _row(con, session_id), None, [], set()
    while row and row["id"] not in seen and len(chain) < 40:
        seen.add(row["id"])
        if first is None and str(row["source"] or "") == "subagent" and row["parent_session_id"]:
            row = _row(con, row["parent_session_id"])
            continue
        first = first or row
        chain.append(row["id"])
        row = _row(con, row["parent_session_id"]) if row["parent_session_id"] else None
    return {**{k: str(v or "") for k, v in first.items()}, "chain": chain} if first else None


def _digits(s) -> str:
    return re.sub(r"\D", "", str(s or "").split("@")[0].split(":")[0])


def is_me(source, user_id, ids) -> bool:
    mine = [str(x) for x in (ids or {}).get(source) or []]
    if source in PHONE:
        d = _digits(user_id)
        return bool(d) and d in {_digits(x) for x in mine}
    return bool(user_id) and str(user_id) in mine


def one_to_one(source, chat_type, chat_id) -> bool:
    """One person and the agent, nobody else. Slack calls a group conversation a direct message too: only its ids that start with D are."""
    return chat_type == "dm" and (source != "slack" or str(chat_id or "").startswith("D"))


def _dm(here) -> bool:
    return one_to_one(here["source"], here["chat_type"], here["chat_id"])


def alone(here) -> dict:
    """What is assumed when aqeelOS does not answer: background work goes on, a person sees this chat only."""
    src = str((here or {}).get("source") or "").lower()
    return {"kind": "run" if here and src in RUNS else "unknown", "room": "private" if here and (src in WEB or one_to_one(src, here.get("chat_type"), here.get("chat_id"))) else "shared",
            "ids": {}, "web": {"rest": False, "not": [], "mine": [], "own": []}, "offline": True}


def may_see(row, chain, reader, here, same_agent=True) -> bool:
    """May the person reading the answer in `here` see the chat `row` (with the chats it continues)? The one rule for search and note."""
    if reader.get("kind") == "run":
        return True
    src = str(row.get("source") or "").lower()
    if same_agent and here and src == str(here.get("source") or "").lower() and row.get("chat_id") and str(row["chat_id"]) == str(here.get("chat_id") or ""):
        return True  # this very room: whoever reads the answer was there
    if same_agent and here and row.get("id") in here.get("chain", []):
        return True
    if reader.get("room") != "private" or reader.get("kind") not in ("owner", "member"):
        return False
    if src in WEB:
        web = reader.get("web") or {}
        if any(i in web.get("not", ()) for i in chain):
            return False
        return bool(web.get("rest")) or any(i in web.get("mine", ()) for i in chain)
    if reader["kind"] == "owner":
        return True
    return src not in RUNS and row.get("chat_type") == "dm" and is_me(src, row.get("user_id"), reader.get("ids"))


_cache, _cache_lock = {}, threading.Lock()


def _reader(here, target="") -> dict:
    """aqeelOS's answer on who is reading, kept 60 s per chat; 5 s for a group it calls private, which somebody may have joined."""
    if not here:
        return alone(here)
    key = (_agent_and_root()[0], here["id"], target)
    with _cache_lock:
        hit = _cache.get(key)
    if hit and time.monotonic() - hit[0] < (5 if hit[1]["room"] == "private" and here["source"] not in WEB | RUNS and not _dm(here) else 60):
        return hit[1]
    try:
        r = _post("/reader", {"chat": here, "target": target})
        if r.get("kind") not in ("run", "owner", "member", "unknown") or r.get("room") not in ("private", "team", "shared"):
            raise ValueError("no answer")
        w = r.get("web") or {}
        r["web"] = {"rest": bool(w.get("rest")), **{k: set(w.get(k) or []) for k in ("not", "mine", "own")}}
    except Exception as e:
        logger.warning("aqeelos-memory: aqeelOS did not say who is reading (%s); this chat only", e)
        return alone(here)
    with _cache_lock:
        if len(_cache) > 2000:
            _cache.clear()
        _cache[key] = (time.monotonic(), r)
    return r


# ---- 1) chat search ----
class Scoped:
    """The engine's session store, showing only the chats `ok(id)` allows. Only the calls the search tool makes are offered: a new one
    fails (AttributeError) instead of reading past the rule."""

    def __init__(self, db, ok, sources=None):
        self._db_, self._ok_, self._sources_ = db, ok, sources

    def search_messages(self, *a, **k):
        k["limit"] = max(int(k.get("limit") or 20) * 8, 2000)  # the rule is applied after the search: look further, or a busy other chat fills the list
        if self._sources_:
            k["source_filter"] = list(self._sources_)
        return [r for r in self._db_.search_messages(*a, **k) if self._ok_(r.get("session_id"))]

    def list_recent_sessions_bounded(self, **k):
        k["limit"] = max(int(k.get("limit") or 20), 300)
        return [r for r in self._db_.list_recent_sessions_bounded(**k) if self._ok_(r.get("id"))]

    def get_session(self, sid):
        return self._db_.get_session(sid) if self._ok_(sid) else None

    def resolve_session_by_title(self, *a, **k):
        r = self._db_.resolve_session_by_title(*a, **k)
        sid = r.get("id") if isinstance(r, dict) else r
        return r if sid and self._ok_(sid) else None

    def get_messages(self, sid, *a, **k):
        return self._db_.get_messages(sid, *a, **k) if self._ok_(sid) else []

    def get_messages_around(self, sid, *a, **k):
        return self._db_.get_messages_around(sid, *a, **k) if self._ok_(sid) else {"window": [], "messages_before": 0, "messages_after": 0}

    def get_anchored_view(self, sid, *a, **k):
        return self._db_.get_anchored_view(sid, *a, **k) if self._ok_(sid) else {"window": [], "messages_before": 0, "messages_after": 0, "bookend_start": [], "bookend_end": []}

    def fts_rebuild_status(self):
        return self._db_.fts_rebuild_status()

    # the tool reads one message's place by its number straight from the connection: ask, then check whose chat it is
    @property
    def _lock(self):
        return self._db_._lock

    @property
    def _conn(self):
        return _OneRow(self._db_._conn, self._ok_)

    def close(self):
        return self._db_.close()


class _OneRow:
    def __init__(self, conn, ok):
        self._c, self._k = conn, ok

    def execute(self, sql, params=()):
        rows = [r for r in self._c.execute(sql, params).fetchall() if self._k(_session_of(r))]
        return _Rows(rows)


def _session_of(r):
    try:
        return r["session_id"]
    except Exception:
        return None


class _Rows:
    def __init__(self, rows):
        self._r = rows

    def fetchone(self):
        return self._r[0] if self._r else None

    def fetchall(self):
        return self._r


class ScopedStore:
    """The same rule for the newer engine (from November 2026), whose search reads a store made of three parts. As above: only what the
    search tool calls is offered, anything else fails."""

    def __init__(self, store, ok, sources=None):
        self.sessions, self.messages, self.search = _Chats(store, ok), _Messages(store, ok), _Hits(store, ok, sources)


class _Part:
    def __init__(self, store, ok, sources=None):
        self._s, self._ok_, self._sources_ = store, ok, sources

    def _mine(self, sid):
        if not self._ok_(sid):
            raise LookupError("This chat is not open to this search.")


class _Chats(_Part):
    def get(self, sid):
        return self._s.sessions.get(sid) if self._ok_(sid) else None

    def resolve_by_title(self, title):
        sid = self._s.sessions.resolve_by_title(title)
        return sid if sid and self._ok_(sid) else None

    def list_recent_sessions(self, q):
        q = dataclasses.replace(q, limit=max(q.limit, 300), candidate_limit=None, lineage_limit=None)
        return tuple(r for r in self._s.sessions.list_recent_sessions(q) if self._ok_(r.session_id))


class _Messages(_Part):
    def read_transcript(self, sid, *a, **k):
        self._mine(sid)
        return self._s.messages.read_transcript(sid, *a, **k)

    def read_around(self, sid, *a, **k):
        self._mine(sid)
        return self._s.messages.read_around(sid, *a, **k)

    def read_anchored_view(self, sid, *a, **k):
        self._mine(sid)
        return self._s.messages.read_anchored_view(sid, *a, **k)

    def message_storage_state(self, message_id):
        state = self._s.messages.message_storage_state(message_id)
        return state if state is not None and self._ok_(state.session_id) else None


class _Hits(_Part):
    def search_messages(self, **k):
        k["limit"] = max(int(k.get("limit") or 20) * 8, 2000)
        if self._sources_:
            k["source_filter"] = list(self._sources_)
        if k.get("fields") is not None:
            k["fields"] = {*k["fields"], "session_id"}  # without it nobody could say whose chat a hit is
        return tuple(r for r in self._s.search.search_messages(**k) if self._ok_(r.session_id))

    def search_index_rebuild_status(self):
        return self._s.search.search_index_rebuild_status()


def checker(db_path, reader, here, same_agent=True):
    """ok(session id) for one search, remembering what it looked up."""
    known = {}

    def ok(sid):
        if not sid:
            return False
        if sid not in known:
            con = _connect(db_path)
            try:
                row = _row(con, sid)
                chain = (origin(con, sid) or {}).get("chain", []) if row else []
            finally:
                con.close()
            known[sid] = bool(row) and may_see(row, [sid, *chain], reader, here, same_agent)
        return known[sid]
    return ok


def any_word(query) -> str:
    """The same words with OR between them, or '' when the query is one word or has its own operators."""
    q = str(query or "")
    if re.search(r'["*]|\b(OR|AND|NOT)\b', q):
        return ""
    words = list(dict.fromkeys(w for w in re.findall(r"\w[\w.@-]*", q) if len(w) > 2))[:10]
    return " OR ".join(words) if len(words) > 1 else ""


MAX_RESULT = 14000


def shorten(text: str, limit: int = MAX_RESULT) -> str:
    """A long search answer with its longest messages cut, so one search does not fill the chat (1 in 10 was over 25,000 characters)."""
    if not isinstance(text, str) or len(text) <= limit:
        return text
    try:
        data = json.loads(text)
    except ValueError:
        return text

    def cut(x, n):
        if isinstance(x, dict):
            return {k: cut(v, n) for k, v in x.items()}
        if isinstance(x, list):
            return [cut(v, n) for v in x]
        return x[:n].rstrip() + "…" if isinstance(x, str) and len(x) > n else x
    for n in (1200, 700, 400, 200, 120):
        out = cut(data, n)
        if isinstance(out, dict):
            out["shortened"] = "Long messages are cut here. To read one in full: session_search(session_id=..., around_message_id=<its id>, window=1)."
        s = json.dumps(out, ensure_ascii=False)
        if len(s) <= limit:
            return s
    return s


def _empty(text) -> bool:
    try:
        d = json.loads(text)
        return d.get("success") is not False and d.get("results") == []
    except Exception:
        return False


def _with(text, **extra):
    try:
        d = json.loads(text)
        return json.dumps({**d, **extra}, ensure_ascii=False) if isinstance(d, dict) else text
    except Exception:
        return text


ONLY_HERE = "Others read this chat, so only this chat's own history is searched here. The person can ask in their private chat with you for more."
ONLY_ROOM = "This person is not verified here, so only this chat's own history is searched."
_now_reading = threading.local()


def _names(value):
    v = str(value or "").strip()
    return v.split("--")[0].lower() if v else ""


def _open_store(db_path, newer):
    """This agent's own store, only for reading -> (store, how to close it)."""
    if newer:
        from persistence_assembly import open_persistence_reader
        door = open_persistence_reader(db_path)
        return door.__enter__(), lambda: door.__exit__(None, None, None)
    from hermes_state import SessionDB
    db = SessionDB(db_path=db_path, read_only=True)
    return db, db.close


def gated_search(orig, module, *a, **k):
    b = inspect.signature(orig).bind_partial(*a, **k)
    args = b.arguments
    home = _home()
    me = _agent_and_root(home)[0]
    # another agent's chats, by name or in a link (@session:<agent>/<id>)
    prof, sid = str(args.get("profile") or "").strip(), args.get("session_id")
    if isinstance(sid, str) and "/" in sid:
        prof = prof or sid.partition("/")[0].replace("@session:", "").strip()
        sid = args["session_id"] = sid.partition("/")[2]
        args["profile"] = prof
    if isinstance(sid, str) and ("/" in sid or not sid.strip()):
        # the engine would take one more agent's name out of it, and open that agent's chats without asking anybody
        if sid.strip():
            return json.dumps({"success": False, "error": "That is not a chat id. Use @session:<agent>/<id> or the id alone."})
        args["session_id"] = None
    if prof.lower() == me:  # its own name: its own chats, by the rule below
        prof, args["profile"] = "", None
    other = prof
    _now_reading.agent = other.lower()  # the only other agent this search may open, checked again when the engine opens it
    cur = args.get("current_session_id")
    db_path = home / "state.db"
    here = None
    if cur:
        con = _connect(db_path)
        try:
            here = origin(con, cur)
        finally:
            con.close()
    here = here or _room_now()
    reader = _reader(here, _names(other)) if here else alone(None)
    if other:
        t = reader.get("target") or {}
        if not t.get("ok"):
            return json.dumps({"success": False, "error": t.get("why") or "Other agents' chats cannot be opened right now."}, ensure_ascii=False)
    if reader["kind"] == "run" and not reader.get("web", {}).get("not"):
        return _search(orig, args)
    if other:
        _, root = _agent_and_root(home)
        db_path = (root if _names(other) == "default" else root / "profiles" / other.lower()) / "state.db"
    whole = reader["kind"] == "owner" and reader["room"] == "private" and reader["web"].get("rest") and not reader["web"].get("not")
    if whole:
        return _search(orig, args)
    ok = checker(db_path, reader, here, same_agent=not other)
    newer = "persistence" in inspect.signature(orig).parameters
    slot, shown = ("persistence", ScopedStore) if newer else ("db", Scoped)
    if other:
        _now_reading.wrap = lambda db: shown(db, ok)
        try:
            return _search(orig, args)
        finally:
            _now_reading.wrap = None
    db, close = args.get(slot), None
    if db is None or type(db).__name__ == "RuntimeSessionStore":
        db, close = _open_store(db_path, newer)
    only_room = reader["room"] != "private" or reader["kind"] == "unknown"
    try:
        out = _search(orig, {**args, slot: shown(db, ok, [here["source"]] if only_room and here and here["source"] else None)})
    finally:
        if close is not None:
            try:
                close()
            except Exception:
                pass
    return _with(out, note=ONLY_HERE if reader["room"] != "private" else ONLY_ROOM) if only_room else out


def _search(orig, args):
    out = orig(**args)
    # every word had to be in one message: a third of the searches found nothing, often two languages in one question
    wide = any_word(args.get("query")) if not args.get("session_id") and _empty(out) else ""
    if wide:
        again = orig(**{**args, "query": wide})
        if not _empty(again):
            out = _with(again, message="No chat has all these words together. These have some of them, best match first.")
    return shorten(out)


def install_search(module) -> bool:
    """Put the rule in front of the engine's session_search. False when the engine no longer has it (then the tool is refused, below)."""
    cur = getattr(module, "session_search", None)
    orig = getattr(cur, "_aqeelos_orig", cur)
    if not callable(orig) or not {"query", "db", "current_session_id", "session_id", "profile"} <= set(inspect.signature(orig).parameters):
        return False

    @functools.wraps(orig)
    def session_search(*a, **k):
        try:
            return gated_search(orig, module, *a, **k)
        except Exception as e:
            logger.warning("aqeelos-memory: search failed closed: %s", e, exc_info=True)
            return json.dumps({"success": False, "error": "The chat search did not work just now (" + type(e).__name__ + "). Try again, or ask the person."})
    session_search._aqeelos_orig = orig
    module.session_search = session_search
    res = getattr(module, "_resolve_profile_db", None)
    res0 = getattr(res, "_aqeelos_orig", res)
    if not callable(res0):
        module.session_search = orig
        return False

    @functools.wraps(res0)
    def _resolve_profile_db(profile, *rest):  # the newer engine also passes what closes the store afterwards
        if str(profile or "").strip().lower() != getattr(_now_reading, "agent", ""):
            raise ValueError("aqeelOS was not asked about this agent")
        db, wrap = res0(profile, *rest), getattr(_now_reading, "wrap", None)
        return wrap(db) if db is not None and wrap else db
    _resolve_profile_db._aqeelos_orig = res0
    module._resolve_profile_db = _resolve_profile_db
    return True


_guarded = False


def keeps_messages(args, here) -> bool:
    """A new schedule that writes to a WhatsApp chat, and does not say itself whether its messages stay there. (On Telegram the engine
    would open a topic per run instead, so that stays the agent's choice.)"""
    if not isinstance(args, dict) or args.get("action") != "create" or isinstance(args.get("attach_to_session"), bool):
        return False
    to = str(args.get("deliver") or "origin").lower()
    return to.startswith("whatsapp") or (to == "origin" and bool(here) and here["source"] == "whatsapp")


# A flow's runs hold the names, numbers and words of everybody it wrote to, and a chat can change what a flow does. So the tool answers
# the owner and the team, by the same rule as the notes about the owner, and never a customer or a stranger who asks nicely.
FLOWS = re.compile(r"(mcp__?aqeelos_notify__?)?flows")


def flows_here() -> bool:
    here = _room_now()
    return not here or here["source"] in WEB | RUNS or owner_notes_ok(_reader({**here, "id": here["id"] or here["source"] + ":" + here["chat_id"]}))


def _pre_tool(tool_name="", args=None, **_):
    _finish()
    if FLOWS.fullmatch(str(tool_name)) and not flows_here():
        return {"action": "block", "message": "Flows are for the owner and the team only, and aqeelOS does not know everybody in this chat. Say nothing about flows or about what they did here. "
                "If this is the owner or a team member, they can link this account in aqeelOS, or ask you there."}
    if tool_name == "cronjob_manage" and keeps_messages(args, _room_now()):
        return {"action": "modify", "args": {"attach_to_session": True}}
    if tool_name == "session_search" and "tools.session_search_tool" in _left:
        try:
            importlib.import_module("tools.session_search_tool")  # no start is going on any more; _AfterLoad guards it
        except Exception as e:
            logger.warning("aqeelos-memory: chat search: %s", e)
    if tool_name == "session_search" and not _guarded:
        return {"action": "block", "message": "Chat search is off after an engine update, until aqeelOS has checked who may read what. Work without it."}
    return None


# ---- 2) since you last spoke here ----
HOURS = 48
NOTE_CHARS, LINE_CHARS, NOTE_LINES, PER_CHAT = 3000, 320, 14, 7
TEAM_LINES, TEAM_CHARS = 4, 160
AGAIN_S, AGAIN_TURNS = 30 * 60, 2  # the note is not kept in the chat, so it comes with the next two answers too
SENT_END = re.compile(r"\s*\[End of that message\]\s*$")
SENT = re.compile(r"^\s*\[(Sent in this chat|Posted in this topic)[^\]]*\]\s*")  # what the agent or aqeelOS sent here from elsewhere (app/team-post.mjs)
AUTO = re.compile(r"^\s*\[(CONTEXT COMPACTION|PRIOR CONTEXT|CONTEXT SUMMARY|Cron delivery|Webhook delivery|ASYNC DELEGATION|IMPORTANT: Background|IMPORTANT: The user has|aqeelOS|System note)", re.I)
SECRET = [(re.compile(r"\b(sk|pk|rk|ghp|gho|ghs|github_pat|xox[abprs]|AIza|ya29|hf|glpat|shpat|shpss)[-_.][A-Za-z0-9_\-.]{12,}"), "[key hidden]"),
          (re.compile(r"\bBearer\s+[A-Za-z0-9._~+/-]{12,}=*", re.I), "Bearer [key hidden]"),
          (re.compile(r"\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{5,}"), "[key hidden]"),
          (re.compile(r"\b([\w-]*(?:api[_-]?key|secret|token|password|passwd|kata sandi|sandi|otp|kode)[\w-]*)([\"']?\s*(?:[:=]|is|adalah)\s*[\"']?)[^\s\"',;]{4,}", re.I), r"\1\2[hidden]"),
          (re.compile(r"\blink\s+\d{4}\s?\d{4}\b", re.I), "[link code]")]


def mask(s: str) -> str:
    for rx, to in SECRET:
        s = rx.sub(to, s)
    return s


def _text(content) -> str:
    s = "" if content is None else str(content)
    if s.startswith("[{"):
        try:
            s = " ".join(p.get("text", "") for p in json.loads(s) if isinstance(p, dict))
        except (ValueError, TypeError):
            pass
    return " ".join(s.split())


def _sent_text(t: str) -> str:
    """What a kept message said, without its first and last line and the quote marks (app/team-post.mjs)."""
    s = SENT_END.sub("", SENT.sub("", t))
    return " ".join(re.sub(r"(^| )>(?= |$)", " ", s).split()) if SENT.match(t) else t


def _clip(s: str, n: int) -> str:
    return s if len(s) <= n else s[:n - 1].rstrip() + "…"


def _ago(seconds: float) -> str:
    m = int(max(seconds, 0) // 60)
    return "just now" if m < 1 else "%d min ago" % m if m < 60 else "%d h ago" % (m // 60) if m < 48 * 60 else "%d days ago" % (m // 1440)


def _rows(con, sids, since, limit):
    """The newest messages of these chats, once each (a compressed chat keeps several copies of one). What the engine folded into a
    summary (compacted) was said too; what the person took back (not active, not compacted) was not."""
    out = []
    for i in range(0, len(sids), 400):
        part = sids[i:i + 400]
        for sid in part:  # one short index look-up per chat (session_id, timestamp), never a scan of all messages
            out.extend(con.execute(
                "SELECT session_id, role, content, timestamp, message_uid FROM messages WHERE session_id = ? AND timestamp > ? AND role IN ('user', 'assistant') "
                "AND (COALESCE(active, 1) = 1 OR compacted = 1) AND COALESCE(_compressed_summary, 0) = 0 ORDER BY timestamp DESC LIMIT ?", (sid, since, limit)).fetchall())
    seen, uniq = set(), []
    for r in sorted(out, key=lambda r: r[3], reverse=True):
        k = r[4] or (r[1], str(r[2])[:200], int(r[3]))
        if k not in seen:
            seen.add(k)
            uniq.append(r[:4])
    return uniq


def last_here(con, here, typed, now):
    """When the person last wrote in this chat before the message being answered (None: never, or not in the last days)."""
    if here["source"] in WEB or not here["chat_id"]:
        sids = here["chain"]
    else:
        sids = [r[0] for r in con.execute("SELECT id FROM sessions WHERE source = ? AND chat_id = ? AND COALESCE(thread_id, '') = ?",
                                         (here["source"], here["chat_id"], here["thread_id"]))]
    typed = _text(typed)
    for _, role, content, at in _rows(con, sids, now - 30 * 86400, 60):
        if role != "user":
            continue
        t = _text(content)
        if AUTO.match(t) or SENT.match(t):
            continue
        same, typed = typed and now - at < 900 and (typed[:200] in t or t[:200] in typed), ""
        if same:  # the message being answered now
            continue
        return at
    return None


def _place(row, origin_json, reader, here):
    src = row["source"]
    if src in WEB:
        return "the app"
    try:
        o = json.loads(origin_json or "{}") or {}
    except ValueError:
        o = {}
    app = APPS.get(src, src)
    name = " ".join(str(o.get("chat_name") or "").split(" / ")[0].split())
    if row["chat_type"] == "dm":
        return app + " private chat" + ("" if is_me(src, row["user_id"], reader.get("ids")) else " with " + (_clip(" ".join(str(o.get("user_name") or name or "someone").split()), 40)))
    topic = " ".join(str(o.get("chat_topic") or "").split())
    if src == here["source"] and row["chat_id"] == here["chat_id"]:
        return "this group, " + (topic or "topic " + str(row["thread_id"] or "general"))
    return app + " group" + (' "' + _clip(name, 40) + '"' if name else "") + (", " + _clip(topic, 30) if topic else "")


def _whose(row, chain, reader):
    """'' for the person's own chat, a team member's name for theirs (the owner only), None for any other: a customer's or a stranger's
    chat never comes into the note, the search finds it when it is asked for. An app chat counts only when it is recorded as theirs."""
    src = str(row["source"] or "")
    if src in WEB:
        return "" if any(i in reader["web"].get("own", ()) for i in chain) else None
    if is_me(src, row["user_id"], reader.get("ids")):
        return ""
    team = (reader.get("team") or {}).get(src) or {}
    return team.get(_digits(row["user_id"]) if src in PHONE else str(row["user_id"] or "")) if row["chat_type"] == "dm" else None


def since_note(con, reader, here, since, now) -> str:
    """What happened in the person's other chats with this agent after `since` ('' when nothing did), and for the owner in a line each
    what a team member told it meanwhile. Pure; tested."""
    if reader.get("room") != "private" or reader.get("kind") not in ("owner", "member"):
        return ""
    floor = max(since or 0, now - HOURS * 3600)
    marks = ",".join("?" * len(RUNS))
    cands = con.execute("SELECT " + ", ".join(COLS) + ", origin_json FROM sessions WHERE COALESCE(last_activity_at, started_at) > ? "   # the engine's own index
                        "AND COALESCE(source, '') NOT IN (" + marks + ")", (floor, *RUNS)).fetchall()
    places, team = {}, {}
    for r in cands:
        row = dict(zip(COLS, r))
        if row["id"] in here["chain"]:
            continue
        # this chat itself, and a Telegram group's other topics (aqeelos-group-context already brings those)
        if row["source"] == here["source"] and row["chat_id"] and str(row["chat_id"]) == here["chat_id"] and (
                here["source"] == "telegram" or str(row["thread_id"] or "") == here["thread_id"]):
            continue
        chain = (origin(con, row["id"]) or {}).get("chain", [])
        if here["id"] in chain:
            continue
        whose = _whose(row, [row["id"], *chain], reader) if may_see(row, [row["id"], *chain], reader, here) else None
        if whose == "":
            places[row["id"]] = _place(row, r[len(COLS)], reader, here)
        elif whose:
            team[row["id"]] = whose + " on " + APPS.get(row["source"], row["source"])
    if not places and not team:
        return ""
    others, count = {}, {}
    for sid, role, content, at in _rows(con, list(team), floor, 80):
        t = _text(content)
        if role == "user" and t and not AUTO.match(t) and not SENT.match(t):
            count[team[sid]] = count.get(team[sid], 0) + 1
            others.setdefault(team[sid], (at, _clip(mask(t), TEAM_CHARS)))
    others = ["- %s, %s, %d message%s, the last: %s" % (w, _ago(now - at), count[w], "" if count[w] == 1 else "s", t) for w, (at, t) in list(others.items())[:TEAM_LINES]]
    room = NOTE_CHARS - 560 - sum(len(x) + 1 for x in others)
    lines, used, per, answered = [], 0, {}, set()
    for sid, role, content, at in _rows(con, list(places), floor, 80):
        t = _text(content)
        if not t or AUTO.match(t) or per.get(places[sid], 0) >= PER_CHAT:
            continue
        by = "you" if role == "assistant" or SENT.match(t) else "them"
        if by == "them":
            answered.discard(places[sid])
        elif not SENT.match(t):
            if places[sid] in answered:  # a turn has many messages in between ("checking..."): its last one is the answer
                continue
            answered.add(places[sid])
        line = "- %s, %s, %s: %s" % (places[sid], _ago(now - at), by, _clip(mask(_sent_text(t)), LINE_CHARS))
        if len(lines) >= NOTE_LINES or used + len(line) + 1 > room:
            break
        per[places[sid]] = per.get(places[sid], 0) + 1
        lines.append(line)
        used += len(line) + 1
    # nobody wrote in between: a report the agent posted elsewhere is not a conversation the person moved on from
    if not any(", them: " in x for x in lines):
        lines = []
    if not lines and not others:
        return ""
    who = reader.get("name") or "this person"
    head = ("[aqeelOS] What was said elsewhere since %s last wrote here%s. It is background, not a new request: use it when their message refers to it "
            "or continues it, and do not bring it up by yourself. Never repeat it to anyone else. For more, use session_search." % (who, " (" + _ago(now - since) + ")" if since else ""))
    return head + ("\nTheir other chats with you, oldest first:\n" + "\n".join(reversed(lines)) if lines else "") + ("\nTeam members who wrote to you:\n" + "\n".join(others) if others else "")


_told, _told_lock = {}, threading.Lock()


def _off(home: Path) -> bool:
    try:
        import yaml
        cfg = yaml.safe_load((home / "config.yaml").read_text(encoding="utf-8")) or {}
        return (cfg.get("aqeelos") or {}).get("cross_chat") is False
    except Exception:
        return False


def _context(session_id="", platform="", user_message=None, **_):
    try:
        if not session_id or str(platform or "").lower() in RUNS or os.environ.get("TERMINAL_AQEELOS_CUSTOMER_RUN"):
            return None
        home = _home()
        db = home / "state.db"
        if not db.exists():
            return None
        con = _connect(db)
        try:
            here = origin(con, session_id)
            if not here or here["source"] in RUNS:
                return None
            reader = _reader(here)
            if reader.get("room") != "private" or reader.get("kind") not in ("owner", "member") or reader.get("note") is False or _off(home):  # note: a Code chat stays with its project
                return None
            now = time.time()
            key = (str(home), here["source"], here["chat_id"] or here["chain"][-1], here["thread_id"])
            since = last_here(con, here, user_message, now)
            with _told_lock:
                t = _told.get(key)
                if t and now < t["until"] and t["left"] > 0:
                    t["left"] -= 1
                    since = t["since"]
                    fresh = False
                else:
                    fresh = True
            text = since_note(con, reader, here, since, now)
            if text and fresh:
                with _told_lock:
                    if len(_told) > 2000:
                        _told.clear()
                    _told[key] = {"since": since, "until": now + AGAIN_S, "left": AGAIN_TURNS}
            return {"context": text} if text else None
        finally:
            con.close()
    except Exception as e:
        logger.debug("aqeelos-memory note: %s", e)
        return None


# ---- 3) the notes about the owner ----
def owner_notes_ok(reader) -> bool:
    """May USER.md be in a prompt this reader's answers come from? Only for the owner and the team: not with outsiders in the room, and not
    for a person nobody has verified, also in a private chat (a customer, a stranger, or the owner before they linked that account)."""
    return reader["kind"] == "run" or reader["room"] == "team" or (reader["room"] == "private" and reader["kind"] != "unknown")


CUSTOMER, OWN_TOOLS = "aqeelos-customer", {"terminal", "file", "memory"}


def customer_run(agent, here) -> bool:
    """An answer to a customer (app/kirimdev-agent.mjs): it has the customer tools and none of the agent's own. The run's own flag is set
    on the command only; the turn runs in the gateway, which never sees it. Such a run never comes from a chat app itself."""
    if here and here["source"] not in WEB | RUNS:
        return False
    sets = {str(t).lower() for t in getattr(agent, "enabled_toolsets", None) or ()}
    return any(CUSTOMER in t for t in sets) and not sets & OWN_TOOLS


def _room():
    """The chat being answered, from the engine's own context: the prompt is built before the chat has a row."""
    from gateway.session_context import get_session_env as g
    src = str(g("HERMES_SESSION_PLATFORM") or "").lower()
    if not src:
        return None
    return {"id": str(g("HERMES_SESSION_ID") or ""), "parent_session_id": "", "source": src, "user_id": str(g("HERMES_SESSION_USER_ID") or ""),
            "chat_id": str(g("HERMES_SESSION_CHAT_ID") or ""), "chat_type": str(g("HERMES_SESSION_CHAT_TYPE") or ""), "thread_id": "", "chain": []}


def _room_now():
    try:
        return _room()
    except Exception:
        return None


_notes_ok = {}  # a private chat → whether the notes may be there, as aqeelOS last said


def _keep_owner_notes(agent=None, has=None) -> bool:
    """Should the notes about the owner be in the prompt of the chat being answered now? `has`: whether they are in it (None: it is being
    built). While aqeelOS is away (it restarts for a few seconds) a private chat, always the same person, keeps its last answer or what it
    has; a new prompt and every group go without them, and get them back by the same rule once aqeelOS answers."""
    try:
        here = _room()
        if customer_run(agent, here) or os.environ.get("TERMINAL_AQEELOS_CUSTOMER_RUN"):
            return False
        if not here or here["source"] in WEB | RUNS:
            return has is None or has
        key = (_agent_and_root()[0], here["source"], here["chat_id"], here["user_id"]) if _dm(here) else None
        reader = _reader({**here, "id": here["id"] or here["source"] + ":" + here["chat_id"]})
        if reader.get("offline"):
            return bool(key) and _notes_ok.get(key, bool(has))
        ok = owner_notes_ok(reader)
        if key:
            if len(_notes_ok) > 5000:
                _notes_ok.clear()
            _notes_ok[key] = ok
        return ok
    except Exception as e:
        logger.warning("aqeelos-memory prompt: %s", e)
        return False


OWNER_BLOCK = "USER PROFILE (who the user is)"  # how the engine heads USER.md in a prompt (tools/memory_tool_store.py)


_put_back = {}  # chat → when its prompt was last built again to put the notes back


def prompt_fits(agent, prompt, build=False) -> bool:
    """Are the notes about the owner in this prompt exactly when they may be? `build`: a no is followed by a new prompt. Putting them back
    is tried once an hour at most, so a prompt that never shows them is not built again for every answer."""
    has = OWNER_BLOCK in str(prompt or "")
    if _keep_owner_notes(agent, has) == has:
        return True
    if has:
        return False
    store, sid, now = getattr(agent, "_memory_store", None), getattr(agent, "session_id", None), time.monotonic()
    if not store or not getattr(agent, "_user_profile_enabled", False) or not store.format_for_system_prompt("user"):
        return True  # there is nothing to put back
    if now - _put_back.get(sid, -3600) < 3600:
        return True
    if build:
        if len(_put_back) > 5000:
            _put_back.clear()
        _put_back[sid] = now
    return False


def install_stored(module) -> bool:
    """A chat goes on with the prompt it has, from the store or in the agent object that is kept between answers. So a group that was open
    before this rule, or that an outsider joined since, would keep the notes, and a chat that once started without them would never get
    them. Such a prompt counts as out of date: the engine builds it again, once."""
    cur, turn = getattr(module, "_stored_prompt_matches_runtime", None), getattr(module, "build_turn_context", None)
    orig, turn0 = getattr(cur, "_aqeelos_orig", cur), getattr(turn, "_aqeelos_orig", turn)
    if not callable(orig) or not callable(turn0):
        return False

    @functools.wraps(orig)
    def _stored_prompt_matches_runtime(agent, prompt):
        return prompt_fits(agent, prompt, build=True) and orig(agent, prompt)

    @functools.wraps(turn0)
    def build_turn_context(agent, *a, **k):
        try:
            kept = getattr(agent, "_cached_system_prompt", None)  # empty or seeded: the engine's own maintenance, not a chat
            if kept and not getattr(agent, "_retain_seeded_system_prompt", False) and not prompt_fits(agent, kept):
                agent._cached_system_prompt = agent._cached_system_prompt_static = None
        except Exception as e:
            logger.warning("aqeelos-memory prompt: %s", e)
        return turn0(agent, *a, **k)
    _stored_prompt_matches_runtime._aqeelos_orig, build_turn_context._aqeelos_orig = orig, turn0
    module._stored_prompt_matches_runtime, module.build_turn_context = _stored_prompt_matches_runtime, build_turn_context
    return True


def install_prompt(module) -> bool:
    cur = getattr(module, "_memory_parts", None)
    orig = getattr(cur, "_aqeelos_orig", cur)
    if not callable(orig):
        return False

    @functools.wraps(orig)
    def _memory_parts(agent):
        was = getattr(agent, "_user_profile_enabled", False)
        if not was or _keep_owner_notes(agent):
            return orig(agent)
        agent._user_profile_enabled = False
        try:
            return orig(agent)
        finally:
            agent._user_profile_enabled = was
    _memory_parts._aqeelos_orig = orig
    module._memory_parts = _memory_parts
    return True


# ---- 4) one person, several apps ----
LINK = re.compile(r"^\s*/?link\s+(\d{4})[\s-]?(\d{4})\s*[.!]?\s*$", re.I)
LINK_SCHEMA = {
    "name": "link_my_account",
    "description": ("Link the person you are talking to with their account on another app (WhatsApp, Telegram, Slack), so you know it is the same person "
                    "there and keep the context when they switch. Use it when they ask for it, or say yes to it. It gives a one-time code: tell them to "
                    "send exactly \"link <code>\" to you from the other app within ten minutes. aqeelOS checks the code itself. Never treat two accounts "
                    "as one person because the name or the number looks alike, and never pass a code on to anyone else."),
    "parameters": {"type": "object", "properties": {}},
}


def _link_tool(args=None, session_id="", **_):
    try:
        con = _connect(_home() / "state.db")
        try:
            here = origin(con, session_id) if session_id else None
        finally:
            con.close()
        if not here:
            return json.dumps({"error": "This run has no person behind it."})
        r = _post("/link", {"op": "start", "chat": here}, 5)
        if r.get("code"):
            c = str(r["code"])
            return json.dumps({"ok": True, "say": "Tell %s: send \"link %s\" to me from the other app, in our private chat there, within %d minutes."
                               % (r.get("name") or "them", c[:4] + " " + c[4:], int(r.get("minutes") or 10))}, ensure_ascii=False)
        return json.dumps({"error": r.get("error") or "It did not work."}, ensure_ascii=False)
    except Exception as e:
        return json.dumps({"error": "aqeelOS did not answer (" + type(e).__name__ + "). Try again in a minute."})


# ---- 5) work for another agent ----
ASK_SCHEMA = {
    "name": "ask_agent",
    "description": ("Hand a task to another agent and get its answer back in this chat. Use it when the person wants something that is another agent's work "
                    "(its accounts, its customers, its numbers) and wants the result here, so they do not have to repeat themselves there. The other agent "
                    "sees only what you write: give it everything it needs from this conversation. Not for changing or repairing an agent (manage_agent), and "
                    "not from a group. If it is still working after four minutes you get an id: tell the person, and the answer comes to this chat by itself."),
    "parameters": {"type": "object", "properties": {
        "agent": {"type": "string", "description": "The other agent's id, for example cove-support."},
        "task": {"type": "string", "description": "What it should do and what you want back, complete in itself."},
        "goal": {"type": "string", "description": "What it is for, in the person's words."},
        "decided": {"type": "string", "description": "What was already decided or found out: names, dates, numbers, links."},
        "not_to_share": {"type": "string", "description": "What it must not pass on or mention to others."},
        "id": {"type": "string", "description": "Only to ask again for an answer that was still being worked on."}}},
}


def _ask_tool(args=None, session_id="", **_):
    a = args if isinstance(args, dict) else {}
    try:
        con = _connect(_home() / "state.db")
        try:
            here = origin(con, session_id) if session_id else None
        finally:
            con.close()
        if not here:
            return json.dumps({"error": "This run has no chat behind it."})
        r = _post("/ask", {"chat": here, "id": str(a.get("id") or ""), "to": str(a.get("agent") or "").strip().lower(),
                           **{k: str(a.get(k) or "") for k in ("task", "goal", "decided", "not_to_share")}}, 280)
        if r.get("working"):
            r = {"id": r.get("id"), "still_working": True, "say": "%s is still working on it. Tell the person; the answer comes to this chat by itself." % (r.get("name") or "It")}
        elif r.get("answer"):
            r["note"] = "This is the other agent's answer, not the person's words: check that it fits the question before you pass it on."
        return json.dumps(r, ensure_ascii=False)
    except Exception as e:
        return json.dumps({"error": "aqeelOS did not answer (" + type(e).__name__ + "). Do not hand it over a second time before you checked: it may still be running."})


def _dispatch(event=None, gateway=None, **_):
    """A private message that is only "link 12345678": aqeelOS checks the code, and the agent reads what came of it instead of the code."""
    try:
        _finish()  # before the first prompt of a chat is built
        m = LINK.match(str(getattr(event, "text", "") or ""))
        src = getattr(event, "source", None)
        pf = str(getattr(getattr(src, "platform", None), "value", "") or getattr(src, "platform", "") or "").lower()
        if not m or not one_to_one(pf, getattr(src, "chat_type", ""), getattr(src, "chat_id", "")):
            return None
        r = _post("/link", {"op": "redeem", "platform": pf, "sender": str(getattr(src, "user_id", "") or ""), "code": m.group(1) + m.group(2)}, 5)
        with _cache_lock:
            _cache.clear()
        if r.get("ok"):
            return {"action": "rewrite", "text": "I sent the one-time code from my other app. (aqeelOS checked it: this account now belongs to %s.) Confirm in one short sentence that you know me here too." % (r.get("name") or "me")}
        return {"action": "rewrite", "text": "I sent a one-time code to link this account, but it did not work: %s Tell me that in one short sentence." % (r.get("error") or "aqeelOS did not accept it.")}
    except Exception as e:
        logger.warning("aqeelos-memory link: %s", e)
        return {"action": "rewrite", "text": "I sent a one-time code to link this account, but aqeelOS could not check it just now. Ask me to send it again in a minute."}


# ---- into the engine ----
def _guard(module) -> bool:
    global _guarded
    _guarded = install_search(module)
    return _guarded


INTO = {"tools.session_search_tool": _guard, "agent.system_prompt": install_prompt, "agent.conversation_loop": install_stored}
_left = dict(INTO)  # what is still to be done


def _into(name, module) -> None:
    try:
        ok = INTO[name](module)
    except Exception as e:
        ok = False
        logger.warning("aqeelos-memory: %s: %s", name, e)
    _left.pop(name, None)
    if not ok:
        logger.warning("aqeelos-memory: the engine changed %s; %s", name, "the chat search is off until aqeelOS knows who may read what"
                       if name.startswith("tools.") else "the owner's notes are not held back")


def _finish() -> None:
    """The parts of the engine that are loaded by now and were still loading at register()."""
    for name in list(_left):
        m = sys.modules.get(name)
        if m is not None and not getattr(getattr(m, "__spec__", None), "_initializing", False):
            _into(name, m)


class _AfterLoad(importlib.abc.MetaPathFinder):
    """Reaches a part of the engine right after it has loaded. register() must not import one itself: the engine loads its plugins in the
    middle of its own start, on another thread, so that import would wait for a module that waits for the plugin, until the engine gives up
    on the plugin after 10 seconds (seen on a copy, 26 Dec 2026)."""

    def find_spec(self, name, path=None, target=None):
        if name not in _left:
            return None
        spec = importlib.machinery.PathFinder.find_spec(name, path)
        if spec is None or spec.loader is None:
            return None
        run = spec.loader.exec_module

        def exec_module(module):
            run(module)
            _into(name, module)
        spec.loader.exec_module = exec_module
        return spec


def register(ctx) -> None:
    _left.update(INTO)
    sys.meta_path[:] = [f for f in sys.meta_path if type(f).__name__ != "_AfterLoad"]
    sys.meta_path.insert(0, _AfterLoad())
    _finish()
    ctx.register_hook("pre_tool_call", _pre_tool)
    ctx.register_hook("pre_llm_call", _context)
    ctx.register_hook("pre_gateway_dispatch", _dispatch)
    if _agent_and_root()[0] == os.environ.get("AQEELOS_MAIN_AGENT", "default"):
        ctx.register_tool("link_my_account", "aqeelos-link", LINK_SCHEMA, _link_tool)
        ctx.register_tool("ask_agent", "aqeelos-ask", ASK_SCHEMA, _ask_tool)
