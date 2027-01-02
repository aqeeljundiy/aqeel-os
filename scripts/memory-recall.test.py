# Tests for engine/aqeelos-memory: who may see which past chat (every pair of reader and room), the note, the notes about the owner,
# the one-time code. All people, rooms and chats here are made up. Run: python3 scripts/memory-recall.test.py
import dataclasses
import json
import os
import pathlib
import shutil
import sqlite3
import subprocess
import sys
import tempfile
import threading
import types

here = pathlib.Path(__file__).resolve().parent
SRC = str(here.parent / "engine" / "aqeelos-memory" / "__init__.py")
# memory-recall.test.mjs takes one lock out (MEM_BREAK) to prove that these tests notice it
BREAK = os.environ.get("MEM_BREAK", "")
TAKEN_OUT = {
    "link": (('"/" in sid or not sid.strip()', "False"), ('!= getattr(_now_reading, "agent", "")', "is None")),
    "second": (('!= getattr(_now_reading, "agent", "")', "is None"),),
    "slack": ((' and (source != "slack" or str(chat_id or "").startswith("D"))', ""),),
    "customer": (("any(CUSTOMER in t for t in sets) and not sets & OWN_TOOLS", "False"),),
    "away": (("return bool(key) and _notes_ok.get(key, bool(has))", "return True"),),
    "awaygroup": (("bool(key) and _notes_ok", "_notes_ok"),),
    "kept": (("and not prompt_fits(agent, kept)", "and False"),),
    "back": (("    if has:\n        return False\n    store,", "    if has:\n        return False\n    return True\n    store,"),),
    "hourly": (("        _put_back[sid] = now\n", ""),),
    "narrow": (('if here and here["source"] not in WEB | RUNS', "if False"),),
    "joined": (("(5 if hit", "(60 if hit"),),
    "flows": (("or owner_notes_ok(_reader({**here", "or bool({**here"), ('here["source"] + ":" + here["chat_id"]}))\n\n\ndef _pre_tool', 'here["source"] + ":" + here["chat_id"]})\n\n\ndef _pre_tool')),
}
code = pathlib.Path(SRC).read_text(encoding="utf-8")
for a, b in TAKEN_OUT.get(BREAK, ()):
    assert code.count(a) == 1, (BREAK, a)
    code = code.replace(a, b)
mem = types.ModuleType("mem")
mem.__file__ = SRC
exec(compile(code, SRC, "exec"), mem.__dict__)

import time
NOW = time.time()
if BREAK in ("rule", "note"):
    mem.may_see = lambda *a, **k: True
if BREAK == "profile":
    mem._names = lambda v: ""
    _gated = mem.gated_search
    mem.gated_search = lambda orig, module, *a, **k: orig(*a, **k) if k.get("profile") or "/" in str(k.get("session_id")) else _gated(orig, module, *a, **k)
if BREAK == "offline":
    mem.alone = lambda here: {"kind": "owner", "room": "private", "ids": {}, "web": {"rest": True, "not": [], "mine": []}, "offline": True}
if BREAK == "owner":
    mem.owner_notes_ok = lambda r: True
if BREAK == "mask":
    mem.mask = lambda s: s
OWNER = {"telegram": ["1001"], "whatsapp": ["628000000001"]}
BO = {"telegram": ["1002"], "slack": ["U0BO00001"]}

# id, parent, source, user, chat, type, thread, secret word said there
CHATS = [
    ("tg-owner", None, "telegram", "1001", "1001", "dm", None, "apricot"),
    ("wa-owner", None, "whatsapp", "628000000001@s.whatsapp.net", "777000111@lid", "dm", None, "bilberry"),
    ("app-owner", None, "api_server", "u", "api_1", "dm", None, "cherry"),
    ("app-owner-2", "app-owner", "api_server", "u", "api_1", "dm", None, "currant"),
    ("app-admin", None, "api_server", "u", "api_2", "dm", None, "damson"),
    ("app-bo", None, "api_server", "u", "api_3", "dm", None, "elder"),
    ("tg-bo", None, "telegram", "1002", "1002", "dm", None, "fig"),
    ("tg-stranger", None, "telegram", "1999", "1999", "dm", None, "grape"),
    ("wa-stranger", None, "whatsapp", "628999999999@s.whatsapp.net", "777000999@lid", "dm", None, "hazel"),
    ("grp-team-5", None, "telegram", "1001", "-100500", "group", "5", "kiwi"),
    ("grp-team-7", None, "telegram", "1002", "-100500", "group", "7", "lemon"),
    ("grp-other", None, "telegram", "1001", "-100600", "group", None, "mango"),
    ("wa-friends", None, "whatsapp", "628000000001@s.whatsapp.net", "120363@g.us", "group", None, "nectarine"),
    ("cron-1", None, "cron", "1001", "1001", "dm", None, "olive"),
    ("helper", "grp-other", "subagent", None, None, None, None, "papaya"),
]


def make(path=None):
    db = pathlib.Path(path or tempfile.mkdtemp()) / "state.db"
    c = sqlite3.connect(db)
    c.execute("CREATE TABLE sessions (id TEXT, parent_session_id TEXT, source TEXT, user_id TEXT, chat_id TEXT, chat_type TEXT, thread_id TEXT, origin_json TEXT, started_at REAL, last_activity_at REAL, title TEXT)")
    c.execute("CREATE TABLE messages (id INTEGER PRIMARY KEY, session_id TEXT, role TEXT, content TEXT, timestamp REAL, active INTEGER, compacted INTEGER DEFAULT 0, _compressed_summary INTEGER, message_uid TEXT)")
    for sid, up, src, user, chat, kind, thread, word in CHATS:
        c.execute("INSERT INTO sessions VALUES (?,?,?,?,?,?,?,?,?,?,?)", (sid, up, src, user, chat, kind, thread, json.dumps({"chat_name": "Room " + sid, "user_name": "P " + sid}), NOW - 9e5, NOW - 600, "About " + word))
        say(c, sid, "user", "the plan is " + word + " today", 900)
    c.commit()
    return db, c


def say(c, sid, role, text, ago, uid=None, active=1, summary=0):
    c.execute("INSERT INTO messages (session_id, role, content, timestamp, active, _compressed_summary, message_uid) VALUES (?,?,?,?,?,?,?)", (sid, role, text, NOW - ago, active, summary, uid))
    c.execute("UPDATE sessions SET last_activity_at = MAX(COALESCE(last_activity_at, 0), ?) WHERE id = ?", (NOW - ago, sid))


WEB_OWNER = {"rest": True, "not": ["app-admin"], "mine": [], "own": ["app-owner"]}
WEB_BO = {"rest": False, "not": [], "mine": ["app-bo"], "own": ["app-bo"]}
NONE = {"rest": False, "not": [], "mine": []}


def app(chat, target=""):
    """The app's answer for each chat, as app/reader.mjs gives it (its own tests: scripts/reader.test.mjs)."""
    src, uid, kind = chat["source"], chat["user_id"], chat["chat_type"]
    if src in mem.RUNS:
        return {"kind": "run", "room": "private", "name": "", "ids": {}, "web": NONE}
    owner = {"kind": "owner", "room": "private", "name": "Ana", "ids": OWNER, "web": WEB_OWNER, "team": {"telegram": {"1002": "Bo"}}}
    bo = {"kind": "member", "room": "private", "name": "Bo", "ids": BO, "web": WEB_BO}
    unknown = {"kind": "unknown", "room": "private", "name": "", "ids": {}, "web": NONE}
    if src == "api_server":
        ids = [chat["id"], *chat["chain"]]
        r = owner if "app-owner" in ids else bo if "app-bo" in ids else unknown
    else:
        r = owner if uid in ("1001", "628000000001@s.whatsapp.net") else bo if uid == "1002" else unknown
    r = dict(r)
    if kind == "group":
        r["room"] = "shared"
    if target:
        ok = r["kind"] == "owner" and r["room"] == "private" and target == "sales"
        r["target"] = {"ok": ok, "why": "" if ok else "That agent has not shared its chats with you."}
    return r


asked = []


def fake_post(path, data, timeout=3):
    asked.append((path, data))
    if path == "/reader":
        return json.loads(json.dumps(app(data["chat"], data.get("target", ""))))
    raise AssertionError(path)


# a small stand-in for the engine's search tool: same calls on the store, same shapes of answer
class Store:
    def __init__(self, path):
        self._conn = sqlite3.connect(path)
        self._conn.row_factory = sqlite3.Row
        self._lock = threading.Lock()

    def search_messages(self, query="", source_filter=None, exclude_sources=None, role_filter=None, limit=20, **_):
        words = query.split(" OR ") if " OR " in query else query.split()
        rows = [dict(r) for r in self._conn.execute("SELECT m.id, m.session_id, m.content snippet, s.source FROM messages m JOIN sessions s ON s.id = m.session_id ORDER BY m.id")]
        hit = any if " OR " in query else all
        return [r for r in rows if hit(w.lower() in r["snippet"].lower() for w in words) and r["source"] not in (exclude_sources or [])
                and (not source_filter or r["source"] in source_filter)][:limit]

    def list_recent_sessions_bounded(self, limit=20, exclude_sources=(), timeout_seconds=3):
        return [dict(r) for r in self._conn.execute("SELECT id, title, source FROM sessions")][:limit]

    def get_session(self, sid):
        r = self._conn.execute("SELECT * FROM sessions WHERE id = ?", (sid,)).fetchone()
        return dict(r) if r else None

    def resolve_session_by_title(self, t):
        r = self._conn.execute("SELECT id FROM sessions WHERE title = ?", (t,)).fetchone()
        return r["id"] if r else None

    def get_messages(self, sid):
        return [dict(r) for r in self._conn.execute("SELECT * FROM messages WHERE session_id = ?", (sid,))]

    def get_messages_around(self, sid, mid, window=5):
        return {"window": self.get_messages(sid), "messages_before": 0, "messages_after": 0}

    get_anchored_view = lambda self, sid, mid, window=5, bookend=3: {"window": self.get_messages(sid)}

    def close(self):
        self._conn.close()


def tool(root):
    m = types.ModuleType("tools.session_search_tool")

    def _resolve_profile_db(profile):
        if not profile:
            return None
        p = pathlib.Path(root) / "profiles" / profile.lower() / "state.db"
        return Store(p)
    m._resolve_profile_db = _resolve_profile_db

    def session_search(query="", role_filter=None, limit=3, db=None, current_session_id=None, session_id=None, around_message_id=None, window=5, sort=None,
                       profile=None, detail="adaptive", after=None, before=None, exclude_session_ids=None):
        if isinstance(session_id, str) and "/" in session_id:
            p, _, session_id = session_id.partition("/")
            profile = profile or p
        other = m._resolve_profile_db(profile)
        db = other or db or Store(pathlib.Path(root) / "state.db")
        session_id = session_id if str(session_id or "").strip() else None
        if session_id and around_message_id is not None:
            with db._lock:
                r = db._conn.execute("SELECT session_id, active, compacted FROM messages WHERE id = ?", (around_message_id,)).fetchone()
            w = db.get_messages_around(session_id, around_message_id)["window"] if db.get_session(session_id) else []
            if not w and r:
                w = db.get_messages_around(r["session_id"], around_message_id)["window"]
            return json.dumps({"success": bool(w), "messages": [x["content"] for x in w]})
        if session_id:
            if not db.get_session(session_id):
                return json.dumps({"success": False, "error": "session_id not found"})
            return json.dumps({"success": True, "messages": [x["content"] for x in db.get_messages(session_id)]})
        if not query:
            return json.dumps({"success": True, "results": [{"session_id": s["id"], "title": s["title"]} for s in db.list_recent_sessions_bounded(limit=50)]})
        out = [{"session_id": r["session_id"], "snippet": r["snippet"]} for r in db.search_messages(query=query, exclude_sources=["subagent", "tool"], limit=300)]
        t = db.resolve_session_by_title(query)
        if t:
            out.insert(0, {"session_id": t, "snippet": "title " + query})
        return json.dumps({"success": True, "results": out})
    m.session_search = session_search
    return m


# the newer engine (from November 2026): the store is three parts, its rows are objects, and opening another agent's store takes a second value
@dataclasses.dataclass(frozen=True)
class Browse:
    limit: int = 20
    exclude_sources: tuple = ()
    timeout_seconds: float = 3.0
    candidate_limit: int = None
    lineage_limit: int = None


class NewStore:
    def __init__(self, path):
        db, row = Store(path), lambda r, **k: types.SimpleNamespace(**{**r, **k})
        view = lambda sid: types.SimpleNamespace(window=tuple(row(m) for m in db.get_messages(sid)), before=0, after=0)

        def hits(*, query, fields=None, sort=None, **k):
            assert fields is None or "session_id" in fields
            return tuple(row(r) for r in db.search_messages(query=query, **k))

        def place(mid):
            r = db._conn.execute("SELECT session_id FROM messages WHERE id = ?", (mid,)).fetchone()
            return types.SimpleNamespace(session_id=r["session_id"], visibility="active") if r else None

        def recent(q):
            assert isinstance(q, Browse) and q.candidate_limit is None
            return tuple(row(r, session_id=r["id"]) for r in db.list_recent_sessions_bounded(limit=q.limit))
        one = lambda sid: (lambda r: types.SimpleNamespace(**r, session_id=sid) if r else None)(db.get_session(sid))
        self.sessions = types.SimpleNamespace(get=one, resolve_by_title=db.resolve_session_by_title, list_recent_sessions=recent)
        self.messages = types.SimpleNamespace(read_transcript=lambda sid: view(sid).window, read_around=lambda sid, mid, window=5: view(sid),
                                              read_anchored_view=lambda sid, mid, window=5, bookend=3: view(sid), message_storage_state=place)
        self.search = types.SimpleNamespace(search_messages=hits, search_index_rebuild_status=lambda: None)


def new_tool(root):
    m = types.ModuleType("tools.session_search_tool")

    def _resolve_profile_db(profile, handles):
        if not str(profile or "").strip():
            return None
        handles.append(profile)
        return NewStore(pathlib.Path(root) / "profiles" / profile.strip().lower() / "state.db")
    m._resolve_profile_db = _resolve_profile_db

    def session_search(query="", role_filter=None, limit=3, db=None, current_session_id=None, session_id=None, around_message_id=None, window=5, sort=None,
                       profile=None, detail="adaptive", after=None, before=None, exclude_session_ids=None, persistence=None):
        if isinstance(session_id, str) and "/" in session_id:
            p, _, rest = session_id.partition("/")
            if rest:
                session_id, profile = rest, profile or p
        p = m._resolve_profile_db(profile, []) or persistence or NewStore(pathlib.Path(root) / "state.db")
        session_id = session_id if str(session_id or "").strip() else None
        said = lambda rows: [x.content for x in rows]
        if session_id and around_message_id is not None:
            state = p.messages.message_storage_state(around_message_id)
            w = p.messages.read_around(session_id, around_message_id).window if p.sessions.get(session_id) else ()
            if not w and state:
                w = p.messages.read_around(state.session_id, around_message_id).window
            return json.dumps({"success": bool(w), "messages": said(w)})
        if session_id:
            if not p.sessions.get(session_id):
                return json.dumps({"success": False, "error": "session_id not found"})
            return json.dumps({"success": True, "messages": said(p.messages.read_transcript(session_id))})
        if not query:
            return json.dumps({"success": True, "results": [{"session_id": s.session_id, "title": s.title} for s in p.sessions.list_recent_sessions(Browse(limit=50))]})
        out = [{"session_id": r.session_id, "snippet": p.messages.read_anchored_view(r.session_id, r.id).window[0].content}
               for r in p.search.search_messages(query=query, exclude_sources=["subagent", "tool"], limit=300, fields=("id", "snippet", "session_id"))]
        t = p.sessions.resolve_by_title(query)
        if t:
            out.insert(0, {"session_id": t, "snippet": "title " + query})
        return json.dumps({"success": True, "results": out})
    m.session_search = session_search
    return m


NEWER = False


def setup(monkey=True):
    root = pathlib.Path(tempfile.mkdtemp())
    make(root)
    (root / "profiles" / "sales").mkdir(parents=True)
    (root / "profiles" / "private").mkdir(parents=True)
    for a in ("sales", "private"):
        _, c = make(root / "profiles" / a)
        c.execute("UPDATE messages SET content = REPLACE(content, 'the plan', ?)", ("the " + a + " plan",))
        c.commit()
    mem._home = lambda: root
    mem._cache.clear()
    mem._post = fake_post
    mem._open_store = lambda path, newer: (NewStore(path) if newer else Store(path), lambda: None)
    m = (new_tool if NEWER else tool)(root)
    assert mem.install_search(m)
    return root, m


WORD = {c[0]: c[7] for c in CHATS}
ALL = set(WORD) - {"helper"}
# who is asking (their chat) -> the chats that may come up. Written out by hand: this is the rule, not a copy of the code
MAY = {
    "tg-owner": ALL - {"app-admin"},
    "wa-owner": ALL - {"app-admin"},
    "app-owner": ALL - {"app-admin"},
    "app-owner-2": ALL - {"app-admin"},
    "app-bo": {"app-bo", "tg-bo"},
    "tg-bo": {"app-bo", "tg-bo"},
    "tg-stranger": {"tg-stranger"},
    "wa-stranger": {"wa-stranger"},
    "app-admin": {"app-admin"},          # a chat with no known person: itself only
    "grp-team-5": {"grp-team-5", "grp-team-7"},
    "grp-team-7": {"grp-team-5", "grp-team-7"},
    "grp-other": {"grp-other"},
    "wa-friends": {"wa-friends"},
    "helper": {"grp-other"},             # a helper started from a group answers into that group
    "cron-1": ALL,                       # the agent's own background work
}


def seen(text):
    return {sid for sid, w in WORD.items() if w in text}


def test_every_reader_and_room():
    root, m = setup()
    for me, may in MAY.items():
        ways = {
            "search": m.session_search(query="plan", current_session_id=me, limit=10),
            "browse": m.session_search(current_session_id=me),
            "any word": m.session_search(query="plan zebra", current_session_id=me),
        }
        for way, out in ways.items():
            got = seen(out) - {"helper"}
            assert got <= may, (me, way, "leaked", sorted(got - may))
            if way != "browse":
                assert got == may, (me, way, "missing", sorted(may - got))
        for sid in WORD:
            n = [c[0] for c in CHATS].index(sid) + 1
            for way, out in {"read": m.session_search(session_id=sid, current_session_id=me), "scroll": m.session_search(session_id=sid, around_message_id=n, current_session_id=me),
                             "scroll from own": m.session_search(session_id=me, around_message_id=n, current_session_id=me), "title": m.session_search(query="About " + WORD[sid], current_session_id=me),
                             "own name": m.session_search(session_id="default/" + sid, current_session_id=me)}.items():
                got = seen(out.replace(json.dumps("title About " + WORD[sid]), "")) - {"helper"} if way != "title" else ({sid} if '"session_id": "' + sid + '"' in out else set()) - {"helper"}
                assert got <= may, (me, way, sid, "leaked", sorted(got - may))


def test_each_part_of_the_newer_store_keeps_the_rule():
    """The search tool asks for the chat first, so a hole in one part would not show there: every part is tried alone."""
    root, _ = setup()
    shut, mine = (mem.ScopedStore(NewStore(root / "state.db"), ok) for ok in (lambda sid: False, lambda sid: sid == "tg-bo"))
    n = [c[0] for c in CHATS].index("tg-bo") + 1
    calls = {
        "get": lambda s: s.sessions.get("tg-bo"), "title": lambda s: s.sessions.resolve_by_title("About " + WORD["tg-bo"]),
        "recent": lambda s: s.sessions.list_recent_sessions(Browse()), "read": lambda s: s.messages.read_transcript("tg-bo"),
        "around": lambda s: s.messages.read_around("tg-bo", n, window=5).window, "view": lambda s: s.messages.read_anchored_view("tg-bo", n, window=5, bookend=3).window,
        "place": lambda s: s.messages.message_storage_state(n), "hits": lambda s: s.search.search_messages(query="plan", limit=5, fields=("id", "session_id")),
    }
    for name, call in calls.items():
        try:
            got = call(shut)
        except LookupError:
            got = None
        assert not got, (name, "is open")
        assert call(mine), (name, "hides what is allowed")
    for part, ask in ((shut, "admin"), (shut.sessions, "delete"), (shut.messages, "read_conversation"), (shut.search, "raw")):
        try:
            getattr(part, ask)
        except AttributeError:
            continue
        raise AssertionError(ask + " goes past the rule")


def test_groups_say_why_less_is_found():
    _, m = setup()
    assert "Others read this chat" in m.session_search(query="plan", current_session_id="grp-other")
    assert "not verified" in m.session_search(query="plan", current_session_id="tg-stranger")
    assert "note" not in json.loads(m.session_search(query="plan", current_session_id="tg-owner"))


def test_other_agents():
    _, m = setup()
    for me in MAY:
        for link in (dict(profile="sales", query="plan"), dict(session_id="sales/tg-owner"), dict(session_id="@session:sales/tg-owner"), dict(profile="private", query="plan"), dict(profile="SALES", session_id="tg-owner")):
            agent = "private" if link.get("profile") == "private" else "sales"
            out = m.session_search(current_session_id=me, **link)
            allowed = me in ("tg-owner", "wa-owner", "app-owner", "app-owner-2") and agent == "sales"
            assert ("the " + agent + " plan is" in out) == allowed, (me, link, out[:200])
            assert allowed or "plan is" not in out, (me, link, out[:200])
    out = m.session_search(profile="sales", query="plan", current_session_id="tg-owner")
    assert "damson" not in out and "apricot" in out, "another admin's app chats stay closed there too"


def test_an_agent_name_inside_a_link_opens_nothing():
    """The engine takes one more <agent>/ out of a link than we did: "default/private/ " searched another agent's chats, from any group."""
    root, m = setup()
    for me, may in MAY.items():
        for link in ("default/private/ ", "default/default/ ", "/private/ ", "//private/ ", "sales/private/ ", "default/private/tg-owner", "default/default/tg-owner", "@session:default/private/tg-owner", "private/ ", "/ ", " "):
            for more in ({}, {"query": "plan"}, {"around_message_id": 1}):
                out = m.session_search(session_id=link, current_session_id=me, **more)
                assert "private plan" not in out, (me, link, more, out[:200])
                owner = me in ("tg-owner", "wa-owner", "app-owner", "app-owner-2")
                assert "sales plan" not in out or owner, (me, link, more)
                assert seen(out) - {"helper"} <= may, (me, link, more, sorted(seen(out) - may))
    # the second lock: whatever name reaches the engine, it is the one aqeelOS was asked about, or nothing opens
    mem._now_reading.agent = "sales"
    more = ([],) if NEWER else ()
    assert m._resolve_profile_db("Sales", *more)
    for name in ("private", "default"):
        try:
            m._resolve_profile_db(name, *more)
        except ValueError:
            continue
        raise AssertionError(name + " was opened unasked")
    mem._now_reading.agent = ""
    assert m._resolve_profile_db(None, *more) is None


def test_a_group_that_was_private_is_asked_again():
    root, _ = setup()
    con = sqlite3.connect(root / "state.db")
    here, clock, was = mem.origin(con, "grp-other"), [100.0], mem.time
    mem.time = types.SimpleNamespace(monotonic=lambda: clock[0], time=time.time)
    rooms = ["private", "shared"]
    mem._post = lambda path, data, timeout=3: {"kind": "owner", "room": rooms[0], "name": "Ana", "ids": OWNER, "web": WEB_OWNER}
    try:
        assert mem._reader(here)["room"] == "private"
        rooms.pop(0)
        clock[0] += 6
        assert mem._reader(here)["room"] == "shared", "somebody joined"
        dm = mem.origin(con, "tg-owner")
        rooms[0] = "private"
        assert mem._reader(dm)["room"] == "private"
        rooms[0] = "shared"
        clock[0] += 30
        assert mem._reader(dm)["room"] == "private", "nobody can join a private chat: kept a minute"
    finally:
        mem.time, mem._post = was, fake_post


def test_a_slack_group_conversation_is_no_private_chat():
    slack = lambda chat: {"id": "s", "source": "slack", "chat_type": "dm", "chat_id": chat, "user_id": "U0ANA0001", "thread_id": "", "chain": ["s"]}
    assert mem.alone(slack("D0001"))["room"] == "private" and mem.alone(slack("G0001"))["room"] == "shared" and mem.alone(slack("C0001"))["room"] == "shared"
    got = []
    mem._post = lambda path, data, timeout=3: got.append(data) or {"ok": True, "name": "Ana"}
    ev = lambda chat: types.SimpleNamespace(text="link 1234 5678", source=types.SimpleNamespace(chat_type="dm", chat_id=chat, user_id="U0ANA0001", platform="slack"))
    assert mem._dispatch(ev("G0001")) is None and not got and mem._dispatch(ev("D0001"))["action"] == "rewrite"
    mem._post = fake_post


def test_a_failing_app_shows_less_never_more():
    _, m = setup()

    def down(*a, **k):
        raise OSError("down")
    mem._post = down
    for me in ("tg-owner", "app-owner", "grp-team-5", "tg-stranger"):
        got = seen(m.session_search(query="plan", current_session_id=me))
        same = {"grp-team-5": {"grp-team-5", "grp-team-7"}, "app-owner": {"app-owner", "app-owner-2"}}.get(me, {me})
        assert got == same, (me, got)
    assert "plan is" not in m.session_search(profile="sales", query="plan", current_session_id="tg-owner")
    mem._post = fake_post


def test_no_chat_record_means_nothing():
    _, m = setup()
    assert not seen(m.session_search(query="plan", current_session_id=None))
    assert not seen(m.session_search(query="plan", current_session_id="gone"))


def test_a_changed_engine_turns_the_search_off():
    m = types.ModuleType("x")
    m.session_search = lambda q: q
    assert not mem.install_search(m)
    mem._guarded = False
    assert mem._pre_tool("session_search")["action"] == "block"
    assert mem._pre_tool("terminal") is None
    mem._guarded = True
    assert mem._pre_tool("session_search") is None


def test_installing_twice_wraps_once():
    _, m = setup()
    first = m.session_search._aqeelos_orig
    mem.install_search(m)
    assert m.session_search._aqeelos_orig is first


def test_any_word():
    assert mem.any_word("kapan jadwal launch") == "kapan OR jadwal OR launch"
    assert mem.any_word("launch") == "" and mem.any_word('"exact words"') == "" and mem.any_word("a OR b") == "" and mem.any_word("launch*") == ""


def test_long_answers_are_cut():
    big = json.dumps({"success": True, "results": [{"session_id": str(i), "messages": [{"id": i, "content": "x" * 4000}] * 4} for i in range(5)]})
    out = mem.shorten(big)
    assert len(out) <= mem.MAX_RESULT and "shortened" in json.loads(out) and len(json.loads(out)["results"]) == 5
    assert mem.shorten('{"a": 1}') == '{"a": 1}'


# ---- the note ----
def note(db, me, typed="", now=None):
    now = now or NOW
    con = sqlite3.connect(db)
    h = mem.origin(con, me)
    r = app(h)
    r["web"] = {**r["web"], "not": set(r["web"]["not"]), "mine": set(r["web"]["mine"])}
    since = mem.last_here(con, h, typed, now)
    return mem.since_note(con, r, h, since, now)


def test_the_note_after_a_move():
    db, c = make()
    say(c, "wa-owner", "user", "good morning", 7200)
    say(c, "tg-owner", "user", "book the hall for Friday, budget 5 million", 600)
    say(c, "tg-owner", "assistant", "Noted: the hall for Friday, 5 million.", 590)
    say(c, "wa-owner", "user", "did you do it?", 1)
    c.execute("DELETE FROM messages WHERE content LIKE 'the plan is%'")
    c.commit()
    out = note(db, "wa-owner", "did you do it?")
    assert "book the hall for Friday" in out and "Telegram private chat, 10 min ago, them: book" in out and "you: Noted" in out
    assert "good morning" not in out and "did you do it" not in out and "2 h ago" in out and "since Ana last wrote here" in out
    assert out.index("book the hall") < out.index("Noted:"), "oldest first"
    assert len(out) <= mem.NOTE_CHARS


def test_no_note_when_nothing_happened_elsewhere():
    db, c = make()
    c.execute("DELETE FROM messages")
    say(c, "tg-owner", "user", "old talk", 5000)
    say(c, "wa-owner", "user", "newer talk here", 3000)
    say(c, "wa-owner", "user", "and now", 1)
    c.commit()
    assert note(db, "wa-owner", "and now") == ""
    # a report the agent posted elsewhere is not a move
    say(c, "tg-owner", "user", "[Cron delivery: Daily report]\nall is well", 100)
    say(c, "tg-owner", "assistant", "Here is your daily report", 90)
    c.commit()
    assert note(db, "wa-owner", "and now") == ""


def test_the_note_keeps_to_the_reader():
    for me, may in MAY.items():
        db, c = make()
        for sid in mem.origin(c, me)["chain"]:
            c.execute("UPDATE messages SET timestamp = ? WHERE session_id = ?", (NOW - 5000, sid))
        c.commit()
        got = seen(note(db, me))
        private = me in ("tg-owner", "wa-owner", "app-owner", "app-owner-2", "app-bo", "tg-bo")
        assert got <= may - {"cron-1"} and (got if private else not got), (me, sorted(got))
        # never a stranger's, a customer's or an unrecorded app chat, though the owner's search may find them
        assert not got & {"tg-stranger", "wa-stranger", "app-admin", "helper"}, (me, sorted(got))
        assert private or note(db, me) == ""


def test_the_note_hides_secrets_and_copies():
    db, c = make()
    c.execute("DELETE FROM messages")
    say(c, "tg-owner", "user", "the api_key = " + "abcd1234" + "efgh and password: " + "hunter22" + "secret and link 1234 5678", 50, uid="a")
    say(c, "tg-owner", "user", "the api_key = " + "abcd1234" + "efgh and password: " + "hunter22" + "secret and link 1234 5678", 50, uid="a")
    say(c, "tg-owner", "user", "[CONTEXT COMPACTION] summary words", 40)
    c.commit()
    out = note(db, "wa-owner")
    assert "abcd1234" not in out and "hunter22" not in out and "1234 5678" not in out and "summary words" not in out and out.count("api_key") == 1


def test_folded_messages_count_and_withdrawn_ones_do_not():
    db, c = make()
    c.execute("DELETE FROM messages")
    say(c, "tg-owner", "user", "folded into a summary since", 300, active=0)
    c.execute("UPDATE messages SET compacted = 1")
    say(c, "tg-owner", "user", "taken back by the person", 200, active=0)
    say(c, "tg-owner", "assistant", "checking the calendar", 190)
    say(c, "tg-owner", "assistant", "it is on Friday", 180)
    c.commit()
    out = note(db, "wa-owner")
    assert "folded into" in out and "taken back" not in out and "it is on Friday" in out and "checking the calendar" not in out, out


def test_a_sent_message_is_the_agents():
    db, c = make()
    c.execute("DELETE FROM messages")
    say(c, "tg-bo", "user", "[Sent in this chat by you, from another chat]\n> Please send the stock list\n> \n> thanks\n[End of that message]", 300)
    say(c, "tg-bo", "user", "here it is, 40 boxes", 200)
    c.commit()
    out = note(db, "tg-owner")
    assert "Bo on Telegram, 3 min ago, 1 message, the last: here it is, 40 boxes" in out and "stock list" not in out, out
    out = note(db, "app-bo")
    assert "Telegram private chat, 5 min ago, you: Please send the stock list thanks" in out and "End of" not in out and "them: here it is, 40 boxes" in out, out
    # the owner hears of a team member in a line, a team member never of the owner
    say(c, "tg-owner", "user", "secret plan", 100)
    c.commit()
    assert "secret plan" not in note(db, "app-bo") and "secret plan" in note(db, "wa-owner")


def test_the_hook():
    root, _ = setup()
    c = sqlite3.connect(root / "state.db")
    c.execute("UPDATE messages SET timestamp = ? WHERE session_id = 'wa-owner'", (NOW - 5000,))
    c.commit()
    mem._told.clear()
    a = mem._context(session_id="wa-owner", platform="whatsapp", user_message="hi")
    assert "apricot" in a["context"]
    say(c, "wa-owner", "user", "hi", 0)
    c.commit()
    assert "apricot" in mem._context(session_id="wa-owner", platform="whatsapp", user_message="and then?")["context"], "still there for the next answers"
    assert "apricot" in mem._context(session_id="wa-owner", platform="whatsapp", user_message="more")["context"]
    assert mem._context(session_id="wa-owner", platform="whatsapp", user_message="later") is None, "then it stops"
    assert mem._context(session_id="wa-friends", platform="whatsapp") is None and mem._context(session_id="cron-1", platform="cron") is None
    os.environ["TERMINAL_AQEELOS_CUSTOMER_RUN"] = "k"
    mem._told.clear()
    c.execute("DELETE FROM messages WHERE session_id = 'wa-owner'")
    c.commit()
    assert mem._context(session_id="wa-owner", platform="whatsapp") is None
    del os.environ["TERMINAL_AQEELOS_CUSTOMER_RUN"]
    assert mem._context(session_id="wa-owner", platform="whatsapp")
    try:
        import yaml  # noqa: F401
    except ImportError:
        return
    mem._told.clear()
    mem._cache.clear()
    mem._post = lambda path, data, timeout=3: {**fake_post(path, data), "note": False}  # aqeelOS: this is a Code chat, which stays with its project
    assert mem._context(session_id="wa-owner", platform="whatsapp") is None, "nothing from other chats in a Code chat"
    mem._post = fake_post
    mem._cache.clear()
    assert mem._context(session_id="wa-owner", platform="whatsapp"), "and as before anywhere else"
    mem._told.clear()
    (root / "config.yaml").write_text("aqeelos:\n  cross_chat: false\n")
    assert mem._context(session_id="wa-owner", platform="whatsapp") is None, "one switch per agent"


# ---- the notes about the owner ----
def test_owner_notes_stay_out():
    p = types.ModuleType("agent.system_prompt")
    p._memory_parts = lambda agent: ["memory"] + (["USER"] if agent._user_profile_enabled else [])
    assert mem.install_prompt(p)
    loop = types.ModuleType("agent.conversation_loop")
    loop._stored_prompt_matches_runtime = lambda agent, prompt: prompt != "old model"
    loop.build_turn_context = lambda agent: None
    assert mem.install_stored(loop) and mem.install_stored(loop) and loop._stored_prompt_matches_runtime._aqeelos_orig.__name__ == "<lambda>"
    assert not mem.install_stored(types.ModuleType("gone"))
    a = types.SimpleNamespace(_user_profile_enabled=True)
    mem._post = fake_post
    rooms = {("telegram", "1001", "1001", "dm"): True, ("telegram", "1001", "-100500", "group"): False, ("whatsapp", "628000000001@s.whatsapp.net", "120363@g.us", "group"): False,
             ("telegram", "1999", "1999", "dm"): False, ("telegram", "1002", "1002", "dm"): True, ("cron", "", "", "dm"): True, ("api_server", "", "api_9", "dm"): True}
    for (src, uid, chat, kind), want in rooms.items():
        mem._cache.clear()
        mem._room = lambda: {"id": "", "parent_session_id": "", "source": src, "user_id": uid, "chat_id": chat, "chat_type": kind, "thread_id": "", "chain": []}
        assert ("USER" in p._memory_parts(a)) == want, (src, uid, chat)
        assert a._user_profile_enabled is True
        # and the prompt stored for a chat that was open before: built again only where the notes must go
        assert loop._stored_prompt_matches_runtime(a, "x\nUSER PROFILE (who the user is) [60%]\nlikes tea") == want, (src, uid, chat)
        assert loop._stored_prompt_matches_runtime(a, "x\nno such block") is True and loop._stored_prompt_matches_runtime(a, "old model") is False
    # an answer to a customer runs in the gateway as "local", like the owner's own chats: known by its tools
    mem._room = lambda: {"id": "", "parent_session_id": "", "source": "local", "user_id": "", "chat_id": "", "chat_type": "dm", "thread_id": "", "chain": []}
    a.enabled_toolsets = ["aqeelos-customer", "aqeelos-group-replies"]
    assert p._memory_parts(a) == ["memory"] and not loop._stored_prompt_matches_runtime(a, "x\nUSER PROFILE (who the user is)"), "never in a customer run"
    a.enabled_toolsets = ["aqeelos-customer", "aqeelos-notify", "file", "memory", "terminal", "web"]
    assert "USER" in p._memory_parts(a), "the same agent, asked by its owner"
    a.enabled_toolsets = None
    assert "USER" in p._memory_parts(a)
    # an agent with the customer tools and nothing else, asked by its owner in their own chat, is no customer run
    a.enabled_toolsets = ["aqeelos-customer"]
    mem._cache.clear()
    mem._room = lambda: {"id": "", "parent_session_id": "", "source": "telegram", "user_id": "1001", "chat_id": "1001", "chat_type": "dm", "thread_id": "", "chain": []}
    assert "USER" in p._memory_parts(a)


def test_flows_answer_the_team_only():
    mem._guarded, mem._post = True, fake_post
    was = mem._room
    for (src, uid, chat, kind), want in {("telegram", "1001", "1001", "dm"): True, ("telegram", "1002", "1002", "dm"): True, ("telegram", "1999", "1999", "dm"): False,
                                         ("whatsapp", "628999@s.whatsapp.net", "628999@s.whatsapp.net", "dm"): False, ("telegram", "1001", "-100500", "group"): False,
                                         ("cron", "", "", "dm"): True, ("api_server", "", "api_9", "dm"): True}.items():
        mem._cache.clear()
        mem._room = lambda: {"id": "", "parent_session_id": "", "source": src, "user_id": uid, "chat_id": chat, "chat_type": kind, "thread_id": "", "chain": []}
        for name in ("flows", "mcp_aqeelos_notify_flows", "mcp__aqeelos_notify__flows"):
            got = mem._pre_tool(name, {"action": "runs"})
            assert (got is None) == want, (src, uid, chat, name)
            assert want or got["action"] == "block"
        for other in ("workflows", "mcp_github_list_workflows", "mcp__klaviyo__get_flows", "mcp_power_automate_list_flows"):
            assert mem._pre_tool(other, {}) is None, "only this tool"

    def down(*_, **__):
        raise OSError("down")
    mem._cache.clear()
    mem._post = down
    mem._room = lambda: {"id": "", "parent_session_id": "", "source": "telegram", "user_id": "1999", "chat_id": "1999", "chat_type": "dm", "thread_id": "", "chain": []}
    assert mem._pre_tool("mcp_aqeelos_notify_flows", {})["action"] == "block", "nobody known while the app is away"
    mem._post, mem._room = fake_post, was


def test_owner_notes_while_the_app_is_away():
    p = types.ModuleType("agent.system_prompt")
    p._memory_parts = lambda agent: ["memory"] + (["USER"] if agent._user_profile_enabled else [])
    loop = types.ModuleType("agent.conversation_loop")
    loop._stored_prompt_matches_runtime = lambda agent, prompt: True
    loop.build_turn_context = lambda agent: None
    assert mem.install_prompt(p) and mem.install_stored(loop)
    a, stored = types.SimpleNamespace(_user_profile_enabled=True), "x\nUSER PROFILE (who the user is) [60%]"

    def at(src, uid, chat, kind, up):
        mem._cache.clear()
        mem._room = lambda: {"id": "", "parent_session_id": "", "source": src, "user_id": uid, "chat_id": chat, "chat_type": kind, "thread_id": "", "chain": []}

        def down(*_, **__):
            raise OSError("down")
        mem._post = fake_post if up else down
        return "USER" in p._memory_parts(a), loop._stored_prompt_matches_runtime(a, stored)
    mem._notes_ok.clear()
    owner, stranger, group = ("telegram", "1001", "1001", "dm"), ("telegram", "1999", "1999", "dm"), ("telegram", "1001", "-100500", "group")
    assert at(*stranger, up=False) == (False, True), "nothing new for anybody; what a chat already has stays until the app is back"
    assert at(*stranger, up=True) == (False, False)
    assert at(*stranger, up=False) == (False, False), "and then not again"
    assert at(*owner, up=False)[0] is False
    assert at(*owner, up=True) == (True, True) and at(*owner, up=False) == (True, True), "the owner keeps the notes over a restart of the app"
    assert at(*group, up=False)[0] is False and at("whatsapp_cloud", "628000000001", "628000000001", "dm", up=True) == (False, False), "an app where nobody is known"
    assert at(*group, up=False) == (False, False), "somebody may have joined a group: without them until aqeelOS answers"
    mem._post = fake_post


class Chat:
    """One chat as the engine runs it: a stored prompt, and an agent object kept between answers (gateway/session_execution.py) that only
    looks at the store when it has no prompt yet (agent/turn_context.py)."""

    def __init__(self, where, notes="likes tea"):
        self.where, self.stored, self.built, self.notes, self.agent = where, None, 0, notes, None
        p, self.loop = types.ModuleType("agent.system_prompt"), types.ModuleType("agent.conversation_loop")
        p._memory_parts = lambda a: [b for b in ("MEMORY", a._memory_store.format_for_system_prompt("user") if a._user_profile_enabled else None) if b]
        self.loop._stored_prompt_matches_runtime = lambda a, prompt: True

        def build_turn_context(a, message, *, more=None):
            if a._cached_system_prompt is None:
                if self.stored and self.loop._stored_prompt_matches_runtime(a, self.stored):
                    a._cached_system_prompt = self.stored
                else:
                    self.built += 1
                    a._cached_system_prompt = self.stored = "\n".join(p._memory_parts(a))
            return message, more
        self.loop.build_turn_context = build_turn_context
        assert mem.install_prompt(p) and mem.install_stored(self.loop)

    def answer(self, reader, restarted=False):
        """-> were the notes about the owner in the prompt of this answer?"""
        src, uid, chat, kind = self.where
        mem._cache.clear()
        mem._room = lambda: {"id": "", "parent_session_id": "", "source": src, "user_id": uid, "chat_id": chat, "chat_type": kind, "thread_id": "", "chain": []}

        def post(*_, **__):
            if reader is None:
                raise OSError("down")
            return {"kind": "owner", "name": "Ana", "ids": OWNER, "web": WEB_OWNER, "room": "private", **reader}
        mem._post = post
        if restarted or not self.agent:
            block = "USER PROFILE (who the user is)\n" + self.notes if self.notes else None
            self.agent = types.SimpleNamespace(_user_profile_enabled=True, _cached_system_prompt=None, _cached_system_prompt_static=None, session_id="chat-" + chat,
                                               _memory_store=types.SimpleNamespace(format_for_system_prompt=lambda kind: block))
        assert self.loop.build_turn_context(self.agent, "hi", more=1) == ("hi", 1)
        return "USER PROFILE" in self.agent._cached_system_prompt


def test_owner_notes_follow_who_is_there():
    mem._notes_ok.clear()
    mem._put_back.clear()
    clock, was = [5000.0], mem.time
    mem.time = types.SimpleNamespace(monotonic=lambda: clock[0], time=time.time)
    try:
        dm, group = ("telegram", "1001", "1001", "dm"), ("telegram", "1001", "-100700", "group")
        # an outsider joins the owner's own group, while the engine keeps the agent object
        g = Chat(group)
        assert g.answer({}) and g.answer({}) and g.built == 1
        assert not g.answer({"room": "shared"}), "the next answer already goes without them"
        assert not g.answer({"room": "shared"}) and not g.answer({"room": "shared"}, restarted=True) and g.built == 2, "built once, not for every answer"
        # aqeelOS away: a group goes without them, also after a restart of the engine; and they come back
        g = Chat(("telegram", "1001", "-100701", "group"))
        assert g.answer({}) and not g.answer(None, restarted=True) and g.answer({}) and g.built == 3
        # the owner's private chat began while aqeelOS was away: the notes come once it answers, and stay when it is away again
        d = Chat(dm)
        assert not d.answer(None) and d.answer({}) and d.answer(None) and d.answer(None, restarted=True) and d.built == 2
        # an account linked by code in a chat that was open: known from the next answer on
        w = Chat(("whatsapp", "628000000001", "777@lid", "dm"))
        assert not w.answer({"kind": "unknown"}) and w.answer({}) and w.built == 2
        # nothing is known about the owner: no prompt is built again for that
        e = Chat(("telegram", "1001", "1002", "dm"), notes="")
        assert not e.answer(None) and not e.answer({}) and not e.answer({}, restarted=True) and e.built == 1
        # a prompt that never shows them (an engine that leaves them out for its own reason) is tried once an hour, not for every answer
        x = Chat(("telegram", "1001", "1003", "dm"))
        x.answer(None)
        x.agent._memory_store = types.SimpleNamespace(format_for_system_prompt=lambda kind: "other words")
        for _ in range(4):
            x.answer({})
        assert x.built == 2, x.built
        clock[0] += 3601
        x.answer({})
        assert x.built == 3
        # the engine's own maintenance on a seeded prompt is left alone
        s = Chat(("telegram", "1001", "-100702", "group"))
        s.answer({})
        s.agent._retain_seeded_system_prompt = True
        assert s.answer({"room": "shared"}) and s.built == 1
    finally:
        mem.time = was
        mem._post = fake_post


# ---- into the engine ----
START = """
import sys, threading, time, importlib.util, os, types
sys.path.insert(0, %r)
def load():  # as the engine does it (hermes_cli/plugins_loader.py): on another thread, waited for, with a limit
    s = importlib.util.spec_from_file_location("aq_mem", %r); m = importlib.util.module_from_spec(s); sys.modules["aq_mem"] = m
    done = []
    def work():
        s.loader.exec_module(m); m.register(types.SimpleNamespace(register_hook=lambda *a: None, register_tool=lambda *a: None)); done.append(1)
    t = threading.Thread(target=work, daemon=True); t.start(); t.join(5)
    sys.modules["seen"] = types.SimpleNamespace(done=bool(done))
sys.modules["boot"] = types.SimpleNamespace(load=load)
import %s
import agent.conversation_loop as L, agent.system_prompt as P
m = sys.modules["aq_mem"]
assert sys.modules["seen"].done, "register() waited for the engine"
if %r: m._dispatch(types.SimpleNamespace(text="hello", source=None))
import tools.session_search_tool as S
assert m._guarded and hasattr(S.session_search, "_aqeelos_orig") and hasattr(L._stored_prompt_matches_runtime, "_aqeelos_orig") and hasattr(P._memory_parts, "_aqeelos_orig"), (m._left, m._guarded)
os._exit(0)
"""


def test_the_engine_starts_with_it():
    d = tempfile.mkdtemp()
    files = {"agent/__init__.py": "", "tools/__init__.py": "", "tools/session_search_tool.py": "def session_search(query='', db=None, current_session_id=None, session_id=None, profile=None): return ''\ndef _resolve_profile_db(p): return None\n",
             "agent/system_prompt.py": "def _memory_parts(agent): return []\n",
             "agent/conversation_loop.py": "import model_tools\ndef _stored_prompt_matches_runtime(agent, prompt): return True\ndef build_turn_context(agent): return None\n", "model_tools.py": "import sys\nsys.modules['boot'].load()\n"}
    for f, text in files.items():
        os.makedirs(os.path.dirname(os.path.join(d, f)) or d, exist_ok=True)
        with open(os.path.join(d, f), "w") as h:
            h.write(text)
    # the plugin loads before all of it, and in the middle of the very part it changes
    for first, message in (("model_tools", False), ("agent.conversation_loop", True)):
        r = subprocess.run([sys.executable, "-c", START % (d, SRC, first, message)], capture_output=True, text=True, timeout=30)
        assert r.returncode == 0, (first, r.stderr[-700:])
    shutil.rmtree(d, ignore_errors=True)


# ---- the code ----
def test_the_code_message():
    ev = lambda text, kind="dm": types.SimpleNamespace(text=text, source=types.SimpleNamespace(chat_type=kind, chat_id="777@lid", user_id="628000000001@s.whatsapp.net", platform=types.SimpleNamespace(value="whatsapp")))
    got = []

    def post(path, data, timeout=3):
        got.append((path, data))
        return {"ok": True, "name": "Ana"} if data["code"] == "12345678" else {"error": "That code is not valid."}
    mem._post = post
    r = mem._dispatch(ev("Link 1234 5678"))
    assert r["action"] == "rewrite" and "belongs to Ana" in r["text"] and "1234" not in r["text"]
    assert got[0][1]["platform"] == "whatsapp" and got[0][1]["sender"].startswith("628")
    assert "did not work" in mem._dispatch(ev("link 87654321"))["text"]
    assert mem._dispatch(ev("link 12345678", "group")) is None and mem._dispatch(ev("the link 12345678 is old")) is None and mem._dispatch(ev("hello")) is None
    assert len(got) == 2
    mem._post = fake_post


# ---- a new schedule keeps what it sends; a task for another agent ----
def test_new_whatsapp_schedules_keep_their_messages():
    room = {"source": "whatsapp"}
    assert mem.keeps_messages({"action": "create", "deliver": "whatsapp"}, None) and mem.keeps_messages({"action": "create", "deliver": "whatsapp:777@lid"}, None)
    assert mem.keeps_messages({"action": "create"}, room) and mem.keeps_messages({"action": "create", "deliver": "origin"}, room)
    for a, h in (({"action": "create", "deliver": "whatsapp", "attach_to_session": False}, room), ({"action": "update", "deliver": "whatsapp"}, room), ({"action": "create", "deliver": "local"}, room),
                 ({"action": "create", "deliver": "telegram:-100"}, room), ({"action": "create"}, {"source": "telegram"}), ({"action": "create"}, None), (None, room)):
        assert not mem.keeps_messages(a, h), (a, h)
    mem._guarded = True
    was, mem._room_now = mem._room_now, lambda: room
    assert mem._pre_tool("cronjob_manage", {"action": "create"}) == {"action": "modify", "args": {"attach_to_session": True}} and mem._pre_tool("cronjob_manage", {"action": "list"}) is None
    mem._room_now = was


def test_ask_agent_sends_the_chat_not_a_claim():
    root, _ = setup()
    got = []
    mem._post = lambda path, data, timeout=3: got.append((path, data)) or ({"id": "h1", "name": "Sales", "working": True} if data["to"] == "slow" else {"id": "h1", "name": "Sales", "answer": "42"})
    out = json.loads(mem._ask_tool({"agent": "Sales", "task": "count", "kind": "owner"}, session_id="grp-other"))
    path, d = got[0]
    assert path == "/ask" and d["to"] == "sales" and d["chat"]["chat_type"] == "group" and d["chat"]["id"] == "grp-other" and "kind" not in d
    assert out["answer"] == "42" and "not the person's words" in out["note"]
    assert json.loads(mem._ask_tool({"agent": "slow", "task": "x"}, session_id="tg-owner"))["still_working"]
    assert "error" in json.loads(mem._ask_tool({"agent": "sales", "task": "x"}, session_id="gone"))
    mem._post = fake_post


if __name__ == "__main__":
    fails = 0
    tests = [(name, fn) for name, fn in list(globals().items()) if name.startswith("test_") and callable(fn) and os.environ.get("MEM_ONLY", "") in ("", name)]
    for newer in (False, True):  # everything on the search of both engines we run
        NEWER = newer
        for name, fn in tests:
            try:
                fn()
            except Exception as e:
                fails += 1
                import traceback
                print("FAIL", name, "(newer engine)" if newer else "", repr(e)[:600])
                if not isinstance(e, AssertionError):
                    traceback.print_exc()
    print("ok" if not fails else str(fails) + " failed")
    sys.exit(1 if fails else 0)
