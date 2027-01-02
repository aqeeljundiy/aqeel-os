# The engine's side of "who answers": a message held for a flow is either the flow's, or handed back once and answered as always.
# Run by scripts/flows-hold.test.mjs, which also takes each lock out and expects the named test to fail. HOLD_BREAK / HOLD_ONLY.
import asyncio, json, logging, os, pathlib, sys, tempfile, threading, time, types
HERE = pathlib.Path(__file__).resolve().parent
SRC, BREAK, ONLY = HERE.parent / "engine" / "aqeelos-live" / "__init__.py", os.environ.get("HOLD_BREAK", ""), os.environ.get("HOLD_ONLY", "")
TAKEN_OUT = {
    "away": ('        except Exception:\n                answer = "held" if careful', '        except ZeroDivisionError:\n                answer = "held" if careful'),
    "once": ('if not getattr(event, "_aqeelos_flow_done", False):  # a message', "if True:  # a message"),
    "word": ('if answer != "flow":', 'if answer == "agent":'),
    "command": ('.lstrip().startswith("/")', '.lstrip().startswith("//")'),
    "group": ('if not data or data.get("group"):', "if not data:"),
    "engine": ("or not _can_skip()", "or False"),
    "slots": ("if not _flow_held.acquire(blocking=False):", "if _flow_held.acquire(blocking=False) is None:"),
    "busy": ("event._aqeelos_flow_busy = True", "pass"),
    "free": ("        finally:\n            _flow_held.release()", "        finally:\n            pass"),
    "code": ("or _LINK_CODE.match(text)", ""),
    "park": ('answer = "held" if careful else ""', 'answer = ""'),
    "crowd": ("        if careful:\n            event._aqeelos_flow_done = True", "        if False:\n            event._aqeelos_flow_done = True"),
    "again": ('if answer not in ("flow", "agent") and not old:', "if False:"),
    "told": ("            told = None if x[3] >= NOTE_TRIES or time.monotonic() - x[2] > NOTE_KEEP else False", "            told = None"),
    "day": ('if answer == "agent" and not old:', 'if answer == "agent" or old:'),
}
logging.disable(logging.CRITICAL)
code = SRC.read_text(encoding="utf-8")
if BREAK:
    a, b = TAKEN_OUT[BREAK]
    assert code.count(a) == 1, (BREAK, code.count(a))
    code = code.replace(a, b)
home = pathlib.Path(tempfile.mkdtemp(prefix="flow-hold-"))
(home / "secrets").mkdir()
(home / "aqeelos-flows.json").write_text(json.dumps({"default": ["whatsapp"], "~default": ["*"]}))
ENGINE = home / "gateway_run.py"
ENGINE.write_text('hook("pre_gateway_dispatch"); action == "skip"')


def load(skip=True):
    """A fresh plugin, as in a fresh gateway."""
    live = types.ModuleType("live")
    live.__file__ = str(SRC)
    exec(compile(code, str(SRC), "exec"), live.__dict__)
    live._home, live.watch_start = lambda: home, lambda: None
    fake = types.ModuleType("gateway.run")
    fake.__file__ = str(ENGINE if skip else home / "aqeelos-flows.json")
    sys.modules["gateway.run"] = fake
    return live


class Chat:
    """An adapter that hands a message to the hook like the engine does, and counts what the agent answers."""
    def __init__(self, live, say, fail=False):
        self.live, self.say, self.posts, self.answered, self.fail = live, say, [], [], fail
        live._post = self.post

    def post(self, path, data, timeout):
        assert path == "/flow", path
        self.posts.append(data)
        r = self.say(data)
        if isinstance(r, Exception):
            raise r
        return r

    def _delivery_adapter_for(self, source):
        return self

    def _session_key_for_source(self, source):
        return "k"

    async def handle_message(self, event):
        if self.fail:
            raise RuntimeError("busy")
        r = self.live._dispatch(event=event, gateway=self, session_store=types.SimpleNamespace(_entries={}))
        if not r or r.get("action") != "skip":
            self.answered.append(event.text)
        return r


def message(text="Hello", mid="m1", platform="whatsapp", kind="dm", **o):
    return types.SimpleNamespace(text=text, message_id=mid, raw_message=None, internal=o.pop("internal", False),
                                 source=types.SimpleNamespace(platform=types.SimpleNamespace(value=platform), chat_id="c1", user_id="62811", user_name="Pat", chat_type=kind, is_bot=o.pop("bot", False)))


def run(chat, *events, wait=0.8):
    async def go():
        out = [await chat.handle_message(e) for e in events]
        for _ in range(int(wait / 0.02)):
            await asyncio.sleep(0.02)
        return out
    return asyncio.run(go())


AGENT, FLOW = {"answer": "agent"}, {"answer": "flow"}


def test_the_flow_answers_and_the_agent_is_silent():
    c = Chat(load(), lambda d: FLOW)
    assert run(c, message())[0]["action"] == "skip"
    assert c.answered == [] and len(c.posts) == 1 and c.posts[0]["hold"] is True
    assert c.posts[0]["data"] == {"platform": "whatsapp", "id": "m1", "chat": "c1", "contact": "62811", "name": "Pat", "text": "Hello", "kind": "text"}


def test_a_flow_hears_that_it_is_a_picture_and_never_where_the_file_is():
    live = load()
    for sent, types, kind in (("photo", ["image/jpeg"], "picture"), ("document", ["image/png"], "picture"), ("document", ["application/pdf"], "file"), ("voice", ["audio/ogg"], "voice"), ("text", [], "text"), ("command", [], "text"), ("something new", [], "text"), (None, None, "text")):
        e = message("[a line the engine writes] /home/x/y.jpg" if types else "Hi")
        e.message_type, e.media_types, e.media_urls, e.typed_text = types is not None and types_of(sent) or sent, types, ["/home/x/y.jpg"], "my payment" if types else None
        d = live._flow_data(e, "whatsapp")
        assert (d["kind"], d["text"]) == (kind, "my payment" if types else "Hi"), (sent, d)
        assert "/home" not in str(d)
    e = message("")
    e.message_type, e.media_urls = "photo", ["/home/x/cache/images/img_0123456789ab.jpg", "/home/x/other.jpg", "https://x.example/img_zz.jpg"]
    assert live._flow_data(e, "whatsapp")["pics"] == ["img_0123456789ab.jpg"], "only the names of the engine's own copies"
    assert live._flow_data(message(), "whatsapp")["kind"] == "text", "an engine that does not say"


def types_of(name):
    return types.SimpleNamespace(value=name)


def test_everything_else_is_answered_by_the_agent_exactly_once():
    for say in (lambda d: AGENT, lambda d: {}, lambda d: {"taken": True}, lambda d: {"answer": None}, lambda d: OSError("down"), lambda d: TimeoutError("slow"), lambda d: ValueError("no json")):
        c = Chat(load(), say)
        assert run(c, message())[0]["action"] == "skip"
        assert c.answered == ["Hello"], (say(None), c.answered)
        assert len([p for p in c.posts if p.get("hold")]) == 1 and len(c.posts) == 1, "the flows hear it once"


def test_two_messages_keep_their_order():
    c = Chat(load(), lambda d: AGENT)
    run(c, message("one", "m1"), message("two", "m2"), wait=1)
    assert sorted(c.answered) == ["one", "two"]


def test_what_never_waits():
    for e, flows in ((message("/stop"), True), (message(" /new"), True), (message(platform="telegram"), True), (message(kind="group"), True), (message(internal=True), True),
                     (message(bot=True), False), (message("link 1234 5678"), False), (message("link 12345678"), False), (message(mid=None), False), (message(platform="cron"), False)):
        c = Chat(load(), lambda d: FLOW)
        assert run(c, e, wait=0.2)[0] is None, e.text
        assert c.answered == [e.text], e.text
        assert not any(p.get("hold") for p in c.posts)
        assert bool(c.posts) == flows, (e.text, c.posts)
    c = Chat(load(), lambda d: FLOW)
    run(c, message(kind="supergroup", platform="whatsapp"), wait=0.2)
    assert c.posts[0]["data"]["group"] is True, "a flow that does not name the group leaves it alone"


def test_an_agent_without_such_a_flow_and_an_old_engine():
    f = home / "aqeelos-flows.json"
    was = f.read_text()
    for text in ("{}", '{"donna": ["whatsapp"]}', "", "nonsense"):
        f.write_text(text)
        os.utime(f, ns=(time.time_ns(), time.time_ns()))
        c = Chat(load(), lambda d: FLOW)
        assert run(c, message(), wait=0.1)[0] is None and c.answered == ["Hello"], text
    f.unlink()
    c = Chat(load(), lambda d: FLOW)
    assert run(c, message(), wait=0.1)[0] is None and c.answered == ["Hello"]
    f.write_text(was)
    c = Chat(load(skip=False), lambda d: FLOW)
    assert run(c, message(), wait=0.1)[0] is None and c.answered == ["Hello"], "an engine that does not know skip would answer twice"
    # switched on while the gateway runs: the next message waits
    f.write_text("{}")
    c = Chat(load(), lambda d: FLOW)
    run(c, message(), wait=0.1)
    f.write_text(was)
    os.utime(f, ns=(time.time_ns() + 10**9, time.time_ns() + 10**9))
    run(c, message("again", "m2"), wait=0.1)
    assert c.answered == ["Hello"]


def careful(on=True):
    (home / "aqeelos-flows.json").write_text(json.dumps({"default": ["whatsapp"], "~default": ["*"], **({"!default": ["whatsapp"]} if on else {})}))
    os.utime(home / "aqeelos-flows.json", ns=(time.time_ns() + 2 * 10**9, time.time_ns() + 2 * 10**9))


def parked(say, *events, wait=0.6, keep=None):
    live = load()
    live.PARK_ASK = 0.05
    if keep is not None:
        live.PARK_KEEP = keep
    c = Chat(live, say)
    c.first = run(c, *(events or [message()]), wait=wait)
    return c


def test_a_careful_flow_never_leaves_a_doubt_to_the_agent():
    careful()
    try:
        for doubt in (lambda d: {"answer": "held"}, lambda d: OSError("down"), lambda d: {"answer": "held"} if not d.get("again") else {}):
            c = parked(doubt)
            assert c.first[0]["action"] == "skip" and c.answered == [], c.answered
            assert len([p for p in c.posts if p.get("again")]) > 1, "it keeps asking"
            assert all(p["hold"] and p["data"]["id"] == "m1" for p in c.posts)
        # the flow has it after all: silence, and nobody asks again
        n = []
        c = parked(lambda d: {"answer": "held"} if len(n) < 2 and not n.append(1) else FLOW)
        assert c.answered == [] and len(c.posts) == 3 and not c.live._flow_parked
        # it was not for the flow: the agent answers once, late but not never
        n = []
        c = parked(lambda d: {"answer": "held"} if len(n) < 2 and not n.append(1) else AGENT)
        assert c.answered == ["Hello"] and len(c.posts) == 3 and not c.live._flow_parked
        # aqeelOS was away for the first question and is back
        n = []
        c = parked(lambda d: OSError("down") if len(n) < 2 and not n.append(1) else AGENT, message("one", "m1"))
        assert c.answered == ["one"]
    finally:
        careful(False)


def test_a_kept_message_that_is_a_day_old_is_for_a_person():
    careful()
    try:
        for say in (lambda d: {"answer": "held"}, lambda d: AGENT if d.get("again") else {"answer": "held"}):
            c = parked(say, keep=0)
            assert c.answered == [] and not c.live._flow_parked
    finally:
        careful(False)


def test_a_full_house_parks_what_a_careful_flow_has_to_see():
    careful()
    try:
        live = load()
        live.PARK_ASK = 0.05
        live._flow_held = threading.BoundedSemaphore(1)
        live._flow_held.acquire()
        c = Chat(live, lambda d: FLOW)
        assert run(c, message(), wait=0.4)[0]["action"] == "skip" and c.answered == [] and c.posts[0]["again"]
        live = load()
        live.PARK_MAX = 0
        c = Chat(live, lambda d: {"answer": "held"})
        run(c, message(), wait=0.2)
        assert c.answered == [] and not live._flow_parked
    finally:
        careful(False)


def test_a_full_house_and_a_lost_adapter():
    gate = threading.Event()
    c = Chat(load(), lambda d: gate.wait(5) and FLOW)
    n = c.live._flow_held._value

    async def go():
        for i in range(n + 3):
            await c.handle_message(message("m%d" % i, "m%d" % i))
        early = list(c.answered)
        gate.set()
        for _ in range(40):
            await asyncio.sleep(0.02)
        return early
    early = asyncio.run(go())
    assert [b.get("busy") for b in c.posts if not b.get("hold")] == [True] * 3, "aqeelOS hears that the agent answers these"
    assert early == ["m%d" % i for i in range(n, n + 3)], "no room to wait: the agent answers at once"
    assert c.live._flow_held._value == n, "every place is free again"
    c = Chat(load(), lambda d: FLOW)
    c._delivery_adapter_for = lambda s: None
    assert run(c, message(), wait=0.1)[0] is None and c.answered == ["Hello"]
    c = Chat(load(), lambda d: FLOW)
    thread, c.live.threading.Thread = threading.Thread, lambda *a, **k: (_ for _ in ()).throw(RuntimeError("no threads"))
    try:
        assert run(c, message(), wait=0.1)[0] is None and c.answered == ["Hello"]
    finally:
        threading.Thread = thread


def heard(say, *events, wait=0.5, **keep):
    """A flow that only takes notes: nobody waits, the agent answers, and the flow hears it."""
    f = home / "aqeelos-flows.json"
    was = f.read_text()
    f.write_text('{"~default": ["whatsapp"]}')
    os.utime(f, ns=(time.time_ns() + 3 * 10**9, time.time_ns() + 3 * 10**9))
    try:
        live = load()
        for k, v in {"NOTE_AGAIN": 0.02, **keep}.items():
            setattr(live, k, v)
        c = Chat(live, say)
        run(c, *events, wait=wait)
        return c
    finally:
        f.write_text(was)
        os.utime(f, ns=(time.time_ns() + 4 * 10**9, time.time_ns() + 4 * 10**9))


def test_what_a_flow_writes_down_is_not_lost_while_aqeelos_is_away():
    three, n = [message(t, t) for t in ("one", "two", "three")], []
    c = heard(lambda d: OSError("down") if len(n) < 4 and not n.append(1) else {"taken": True}, *three)
    assert c.answered == ["one", "two", "three"], "nobody waits for it"
    assert [p["data"]["id"] for p in c.posts] == ["one"] * 5 + ["two", "three"], "told in their order, when it is back"
    assert not c.live._flow_notes and c.live._flow_teller[0] is None
    # it is there but does not take the first one: the others are told
    refused = OSError("500")
    refused.code = 500
    c = heard(lambda d: refused if d["data"]["id"] == "one" else {"taken": True}, *three)
    assert [p["data"]["id"] for p in c.posts] == ["one"] * 5 + ["two", "three"]
    c = heard(lambda d: OSError("down"), *three, NOTE_KEEP=0)
    assert not c.live._flow_notes and len(c.posts) == 3, "it does not try for ever"
    c = heard(lambda d: OSError("down"), *three, NOTE_MAX=2)
    assert c.answered == ["one", "two", "three"] and len(c.live._flow_notes) == 2
    c.live._flow_notes.clear()
    # somebody writes again long after the first one
    c = heard(lambda d: {"taken": True}, message("a", "a"))
    assert len(c.posts) == 1


bad = 0
for name, f in list(globals().items()):
    if name.startswith("test_") and (not ONLY or ONLY == name):
        try:
            f()
        except Exception as e:  # noqa: BLE001
            bad += 1
            print("FAIL", name, type(e).__name__, e)
import shutil
shutil.rmtree(home, ignore_errors=True)
print("ok" if not bad else "%d failed" % bad)
sys.exit(1 if bad else 0)
