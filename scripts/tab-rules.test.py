#!/usr/bin/env python3
"""Tests for the engine plugin aqeelos-tabs (engine/aqeelos-tabs): one run, one tab, at most 3; stop after 3 equal failures.
No engine and no browser needed: a made-up browser helper with the same functions. Run: python3 -I scripts/tab-rules.test.py"""
import atexit
import importlib.util
import io
import json
import os
import shutil
import subprocess
import sys
import tempfile
import types
import unittest
from contextlib import redirect_stderr
from pathlib import Path
from unittest import mock

PLUGIN = Path(__file__).resolve().parent.parent / "engine" / "aqeelos-tabs"
sys.dont_write_bytecode = True


def load_plugin():
    """The way the engine loads one: a package, so `from . import stuck` works."""
    spec = importlib.util.spec_from_file_location("made_up_plugins.aqeelos_tabs", PLUGIN / "__init__.py",
                                                  submodule_search_locations=[str(PLUGIN)])
    sys.modules.setdefault("made_up_plugins", types.ModuleType("made_up_plugins"))
    m = importlib.util.module_from_spec(spec)
    sys.modules[spec.name] = m
    spec.loader.exec_module(m)
    return m


P = load_plugin()
stuck = P.stuck


class Browser:
    """One Chrome and the helper's daemons (one per session name, each on a tab)."""
    def __init__(self):
        self.tabs, self.at, self.n, self.opened, self.sess = {"first": {"url": "about:blank"}}, {}, 0, 0, {}

    def module(self, name):
        b, H = self, types.ModuleType("browser_harness.helpers")
        b.at.setdefault(name, "first")

        def cdp(method, session_id=None, **p):
            if method == "Target.getTargets":
                return {"targetInfos": [{"targetId": t, "type": "page", "url": v["url"]} for t, v in b.tabs.items()]}
            if method == "Target.createTarget":
                b.n += 1
                b.opened += 1
                b.tabs["t%d" % b.n] = {"url": p.get("url", "about:blank")}
                return {"targetId": "t%d" % b.n}
            if method == "Target.closeTarget":
                b.tabs.pop(p["targetId"], None)
                return {"success": True}
            if method == "Target.attachToTarget":
                if p["targetId"] not in b.tabs:
                    raise RuntimeError("No target with given id found")
                b.sess["s" + p["targetId"]] = p["targetId"]
                return {"sessionId": "s" + p["targetId"]}
            if method == "Runtime.evaluate" and session_id:
                t = b.tabs[b.sess[session_id]]
                if t.get("holds") == "silent":
                    raise TimeoutError("timed out")
                return {"result": {"value": {"keep": t.get("holds", ""), "vis": True, "url": t["url"]}}}
            return {}

        # the bodies of new_tab, switch_tab, close_tab follow browser_harness/helpers.py: they call cdp by the module's name
        src = '''
def goto_url(url):
    B.tabs[B.at[NAME]].update(url=url, holds="")
def current_tab():
    t = B.at[NAME]
    if t not in B.tabs: raise RuntimeError("cdp_disconnected")
    return {"targetId": t, "url": B.tabs[t]["url"]}
def list_tabs():
    return [{"targetId": t["targetId"], "url": t["url"]} for t in cdp("Target.getTargets")["targetInfos"]]
def switch_tab(target):
    B.at[NAME] = target if isinstance(target, str) else target["targetId"]
def new_tab(url="about:blank"):
    if url != "about:blank":
        try:
            cur = current_tab()
            if cur["url"] in ("", "about:blank"):
                goto_url(url)
                return cur["targetId"]
        except Exception:
            pass
    tid = cdp("Target.createTarget", url="about:blank", background=True)["targetId"]
    switch_tab(tid)
    if url != "about:blank":
        goto_url(url)
    return tid
def close_tab(target=None):
    cdp("Target.closeTarget", targetId=target or current_tab()["targetId"])
def click_at_xy(x, y):
    raise RuntimeError("no element at %s,%s in tab 0x%x" % (x, y, id(object())))
def page_info():
    return {"url": current_tab()["url"]}
'''
        H.__dict__.update(cdp=cdp, B=b, NAME=name)
        exec(src, H.__dict__)
        return H


class Case(unittest.TestCase):
    def setUp(self):
        self.home = Path(tempfile.mkdtemp(prefix="aq-tab-rules-"))
        self.addCleanup(shutil.rmtree, self.home, True)
        env = mock.patch.dict(os.environ, {"HERMES_HOME": str(self.home)})
        env.start()
        self.addCleanup(env.stop)
        P._runs.clear()
        self.b, self.ran, self.err = Browser(), 0, ""

    def tool(self, args, **_):
        """browser_exec, as the engine's: the script in a process of its own, the result as JSON."""
        name = args.get("session") or "default"
        H = self.b.module(name)
        pkg = types.ModuleType("browser_harness")
        pkg.helpers = H
        G = {k: v for k, v in vars(H).items() if not k.startswith("_") and k not in ("B", "NAME")}
        G["__name__"] = "made_up_run"
        G["out"] = out = []
        exits, err = [], io.StringIO()
        self.ran += 1
        if name != "default" and self.b.at[name] == "first":   # the engine's own preamble: a named session gets a tab of its own
            self.b.at[name] = H.cdp("Target.createTarget", url="about:blank")["targetId"]
        with mock.patch.dict(sys.modules, {"browser_harness": pkg, "browser_harness.helpers": H}), \
                mock.patch.dict(os.environ, {"BU_NAME": name}), mock.patch.object(atexit, "register", exits.append), redirect_stderr(err):
            code = 0
            try:
                exec(compile(args["code"], "<string>", "exec"), G)
            except Exception as e:
                code = 1
                print("Traceback (most recent call last):\n  File \"/x/browser_harness/run.py\", line %d, in _run\n%s: %s"
                      % (400 + self.ran, type(e).__name__, e), file=err)
            for f in exits:
                f()
        self.err = err.getvalue()
        return json.dumps({"success": code == 0, "exit_code": code, "output": "\n".join(map(str, out)), "stderr": self.err})

    def call(self, code, turn="turn-1", chat="chat-1", tool="browser_exec", **more):
        args = {"code": code, **more}
        ids = {"session_id": chat, "turn_id": turn, "task_id": "task"}

        def gate(final):
            stop = P._pre_tool(tool_name=tool, args=final, **ids)
            return json.dumps({"error": stop["message"]}) if stop else self.tool(final)
        return json.loads(P._around(tool_name=tool, args=args, next_call=gate, **ids))

    def end(self, turn="turn-1", chat="chat-1", platform="telegram"):
        P._end(session_id=chat, turn_id=turn, task_id="task", platform=platform)

    def state(self):
        return [json.loads(f.read_text()) for f in sorted((self.home / "cache/browser-use/aq-tabs").glob("*.json"))]

    def pages(self):
        return sorted(t for t in self.b.tabs)


class OneRunOneTab(Case):
    def test_ten_calls_with_new_tab_leave_one_tab(self):
        for i in range(10):
            r = self.call('# Opening a page\nout.append(new_tab("https://shop.example/%d"))' % i)
            self.assertTrue(r["success"], r)
        self.assertEqual(len(self.b.tabs), 1)
        self.assertEqual(self.b.tabs["first"]["url"], "https://shop.example/9")
        self.assertIn("the page that was in it is gone", self.err)

    def test_a_run_that_starts_on_somebody_elses_page_opens_its_own_and_keeps_to_it(self):
        self.b.tabs["first"]["url"] = "https://other.example/"
        for i in range(10):
            self.call('new_tab("https://shop.example/%d")' % i)
        self.assertEqual(self.b.tabs["first"]["url"], "https://other.example/")
        self.assertEqual(self.pages(), ["first", "t1"])

    def test_three_tabs_side_by_side_the_fourth_is_refused_in_plain_words(self):
        r = self.call('for i in range(5):\n    out.append(new_tab("https://shop.example/%d" % i))')
        self.assertFalse(r["success"])
        self.assertIn("already has 3 tabs open", r["stderr"])
        self.assertEqual(len(self.b.tabs), 3)
        r = self.call('new_tab("https://shop.example/x", extra=True)')
        self.assertIn("already has 3 tabs open", r["stderr"])
        r = self.call('close_tab(list_tabs()[0]["targetId"])\nnew_tab("https://shop.example/y", extra=True)')
        self.assertTrue(r["success"], r)
        self.assertEqual(len(self.b.tabs), 3)

    def test_raw_calls_are_counted_too(self):
        for _ in range(6):
            r = self.call('cdp("Target.createTarget", url="https://shop.example/")')
        self.assertIn("already has 3 tabs open", json.dumps(r) + self.err)
        self.assertEqual(self.b.opened, 3)

    def test_a_page_that_holds_something_is_never_sent_elsewhere(self):
        for holds in ("form", "signin", "checkout", "silent"):
            self.setUp()
            self.call('new_tab("https://shop.example/a")')
            self.b.tabs["first"]["holds"] = holds
            self.call('new_tab("https://shop.example/b")')
            self.assertEqual(self.b.tabs["first"]["url"], "https://shop.example/a", holds)
            self.assertEqual(self.b.tabs["t1"]["url"], "https://shop.example/b")
        self.setUp()   # what the agent itself pressed there a moment ago is no reason
        self.call('new_tab("https://shop.example/a")')
        self.b.tabs["first"]["holds"] = "active"
        self.call('new_tab("https://shop.example/b")')
        self.assertEqual(self.pages(), ["first"])

    def test_a_lost_current_tab_reconnects_to_the_live_one(self):
        self.call('new_tab("https://shop.example/one")')
        self.b.at["default"] = "gone"
        self.assertTrue(self.call('new_tab("https://shop.example/two")')["success"])
        self.assertEqual(self.pages(), ["first"])
        self.assertEqual(self.b.tabs["first"]["url"], "https://shop.example/two")

    def test_a_stuck_page_gets_one_spare_then_waits_until_it_recovers(self):
        self.call('new_tab("https://shop.example/one")')
        self.b.tabs["first"]["holds"] = "silent"
        self.call('new_tab("https://shop.example/two")')
        self.b.tabs["t1"]["holds"] = "silent"
        self.assertIn("not responding", self.call('new_tab("https://shop.example/three")')["stderr"])
        self.assertEqual(self.pages(), ["first", "t1"])
        self.b.tabs["first"]["holds"] = ""
        self.assertTrue(self.call('new_tab("https://shop.example/four")')["success"])
        self.assertEqual(self.b.tabs["first"]["url"], "https://shop.example/four")

    def test_named_sessions_have_tabs_of_their_own_within_the_same_three(self):
        self.b.tabs["first"]["url"] = "https://other.example/"
        self.call('new_tab("https://shop.example/a")')
        self.call('new_tab("https://shop.example/b")', session="two")
        self.call('new_tab("https://shop.example/c")', session="three")
        self.call('new_tab("https://shop.example/b2")', session="two")
        self.call('new_tab("https://shop.example/a2")')
        self.assertEqual([t["url"][-2:] for t in self.b.tabs.values()], ["e/", "a2", "b2", "/c"])
        ran = self.ran
        r = self.call('new_tab("https://shop.example/d")', session="four")
        self.assertIn("already has 3 browser tabs", r["error"])
        self.assertEqual(self.ran, ran, "the script did not run")
        self.call('close_tab()')
        self.assertTrue(self.call('new_tab("https://shop.example/d")', session="four")["success"])

    def test_the_end_of_a_run_is_written_down_for_the_app(self):
        self.b.tabs["first"]["url"] = "https://other.example/"
        self.call('new_tab("https://shop.example/a")\nnew_tab("https://shop.example/b")')
        s = self.state()[0]
        self.assertEqual((s["tabs"], s["current"], s["ended"]), (["t1", "t2"], "t2", 0))
        self.assertNotIn("shop.example", json.dumps(s), "no address in the file")
        self.end()
        s = self.state()[0]
        self.assertTrue(s["ended"] and s["person"])
        self.call('new_tab("https://shop.example/c")', turn="turn-2")   # the next message goes on in the same tab
        s = self.state()[0]
        self.assertEqual((s["ended"], self.b.tabs["t2"]["url"]), (0, "https://shop.example/c"))
        self.end(turn="turn-2")
        for p in ("cron", "webhook", "subagent"):
            self.call('new_tab("https://shop.example/z")', chat=p)
            self.end(chat=p, platform=p)
        self.assertEqual([x["person"] for x in self.state()].count(False), 3)
        if os.name != "nt":
            f = next((self.home / "cache/browser-use/aq-tabs").glob("*.json"))
            self.assertEqual(f.stat().st_mode & 0o777, 0o600)

    def test_a_run_without_a_tab_of_its_own_leaves_no_file(self):
        self.call("page_info()")
        self.end()
        self.assertEqual(self.state(), [])

    def test_a_chat_that_got_a_new_id_during_the_run_is_ended_too(self):
        self.call('new_tab("https://shop.example/a")')
        self.end(chat="chat-1-after-compaction")
        self.assertTrue(self.state()[0]["ended"])

    def test_an_extra_number_of_an_agent_writes_in_its_agents_home(self):
        with mock.patch.dict(os.environ, {"HERMES_HOME": str(self.home / "profiles" / "made-up--2")}):
            self.assertEqual(P._home(), self.home / "profiles" / "made-up")
        with mock.patch.dict(os.environ, {"HERMES_HOME": str(self.home / "profiles" / "default--2")}):
            self.assertEqual(P._home(), self.home)

    def test_the_line_goes_after_the_steps_name_and_never_breaks_a_script(self):
        w = lambda c: P.with_line(c, "L")
        self.assertEqual(w("# Step\n\nx=1\n"), "# Step\n\nL\nx=1\n")
        self.assertEqual(w('"""doc"""\nfrom __future__ import annotations\nx=1'), '"""doc"""\nfrom __future__ import annotations\nL\nx=1')
        self.assertEqual(w("@d\ndef f(): pass"), "L\n@d\ndef f(): pass")
        for c in ("# only words", "def broken(:", "from __future__ import annotations; x=1"):
            self.assertEqual(w(c), c)
        self.assertEqual(self.call("x = (")["exit_code"], 1)

    def test_loading_it_asks_nothing_of_the_engine(self):
        """The engine loads plugins during its own start with 10 seconds for all; a plugin that imports the engine there hangs it."""
        code = """
import builtins, importlib.util, json, sys, types
from pathlib import Path
real, asked, std = builtins.__import__, set(), sys.stdlib_module_names
def watch(name, *a, **k):
    if not (len(a) > 3 and a[3]) and name.split(".")[0] not in std and not name.startswith("made_up"): asked.add(name)
    return real(name, *a, **k)
builtins.__import__ = watch
d = Path(sys.argv[1]); spec = importlib.util.spec_from_file_location("made_up", d / "__init__.py", submodule_search_locations=[str(d)])
m = importlib.util.module_from_spec(spec); sys.modules["made_up"] = m; spec.loader.exec_module(m)
got = []
m.register(types.SimpleNamespace(register_hook=lambda n, f: got.append(n), register_middleware=lambda n, f: got.append(n)))
print(json.dumps([sorted(asked), got]))"""
        r = subprocess.run([sys.executable, "-I", "-B", "-c", code, str(PLUGIN)], capture_output=True, text=True, timeout=30)
        self.assertEqual(json.loads(r.stdout or "null"), [[], ["tool_execution", "pre_tool_call", "on_session_end"]], r.stderr)

    def test_a_fault_of_ours_never_stops_the_script(self):
        with mock.patch.object(P, "_save", side_effect=OSError("disk full")):
            self.assertTrue(self.call('new_tab("https://shop.example/a")')["success"])
        with mock.patch.object(P, "HERE", self.home):
            (self.home / "in_browser.py").write_text((PLUGIN / "in_browser.py").read_text(encoding="utf-8"), encoding="utf-8")
            self.assertTrue(self.call('new_tab("https://shop.example/a")')["success"], "without tab_probe.py")

    def test_equal_calls_still_look_equal_to_the_loop_guard(self):
        seen = []
        with mock.patch.object(P, "_pre_tool", side_effect=lambda **k: seen.append(k["args"]["code"])):
            self.call("page_info()")
            self.call("page_info()")
            self.call("current_tab()")
        self.assertEqual(seen[0], seen[1])
        self.assertNotEqual(seen[0][:2000], seen[2][:2000])


class Stuck(Case):
    FAIL = '# Pressing the button\nclick_at_xy(%d, 20)'

    def test_three_equal_failures_stop_the_run(self):
        a = [self.call(self.FAIL % i) for i in range(3)]
        self.assertEqual(["aqeelos" in r for r in a], [False, False, True])
        self.assertIn("Stop trying it", a[2]["aqeelos"])
        self.assertIn("do not open another tab", a[2]["aqeelos"])
        ran = self.ran
        for tool in ("browser_exec", "browser_navigate", "browser_cdp"):   # every browser tool of the engine starts like this
            self.assertIn("[aqeelOS loop guard]", self.call('new_tab("https://shop.example/")', tool=tool)["error"])
        self.assertEqual(self.ran, ran, "no browser call goes through any more")
        self.assertTrue(self.call('new_tab("https://shop.example/")', turn="turn-2")["success"], "the person answered: a new run")
        self.assertTrue(self.call('new_tab("https://shop.example/")', chat="chat-2")["success"], "another chat never was stopped")

    def test_only_equal_failures_count(self):
        for code in ("click_at_xy(1, 2)", "raise ValueError('no price on the page')", "1/0", "click_at_xy(3, 4)", "raise KeyError('name')"):
            self.assertNotIn("aqeelos", self.call(code))

    def test_looking_or_opening_the_page_again_between_two_tries_does_not_start_the_count_over(self):
        for i in range(3):
            self.assertTrue(self.call('new_tab("https://shop.example/%d")\nout.append(page_info())' % i)["success"])
            r = self.call(self.FAIL % i)
        self.assertIn("aqeelos", r)

    def test_a_step_that_worked_in_between_does(self):
        for i in range(6):
            r = self.call(self.FAIL % i)
            self.assertNotIn("aqeelos", r)
            if i % 2:
                self.call('x = "press_key("')   # stands for a script that pressed something
        self.assertFalse(P._run("chat-1", "turn-1")[1]["stop"])

    def test_what_is_equal(self):
        f = lambda err, tool="browser_exec", args=None: stuck.failure(tool, args, json.dumps({"success": False, "exit_code": 1, "stderr": err}))
        t = 'Traceback (most recent call last):\n  File "/x/browser_harness/helpers.py", line %d, in goto_url\nRuntimeError: net::ERR_FAILED at https://%s/%s after %s s'
        self.assertEqual(f(t % (1, "shop.example", "a?x=1", "3.1")), f(t % (9, "shop.example", "b", "30")))
        self.assertNotEqual(f(t % (1, "shop.example", "a", 3)), f(t % (1, "other.example", "a", 3)))
        self.assertNotEqual(f("TimeoutError: #buy"), f("TimeoutError: #menu"))
        self.assertNotEqual(f("TimeoutError: x"), f("TimeoutError: x", tool="browser_click"))
        self.assertNotEqual(f("", args={"code": "a"}), f("", args={"code": "b"}))
        self.assertEqual(stuck.failure("browser_exec", {}, '{"success": true, "exit_code": 0, "stderr": "a warning"}'), "")
        self.assertEqual(stuck.failure("browser_exec", {}, {"success": True}), "")
        self.assertEqual(stuck.failure("browser_exec", {}, json.dumps({"error": "[aqeelOS loop guard] You already made this exact call"})), "")
        self.assertEqual(stuck.failure("browser_exec", {}, {"error": "x", "stderr": "", "success": False}) == "", False)
        self.assertEqual(stuck.failure("browser_exec", {}, {"error": "The tool was NOT invoked"}), "")
        cut = '{"success": false, "exit_code": 1, "output": "' + "x" * 50 + '\nTimeoutError: #buy ... [cut]'
        self.assertEqual(stuck.failure("browser_exec", {}, cut), f("TimeoutError: #buy ... [cut]"))
        self.assertTrue(stuck.with_note(cut).startswith(cut) and stuck.STOP in stuck.with_note(cut))

    def test_a_timeout_counts_and_other_tools_are_left_alone(self):
        c = {}
        r = [stuck.judge(c, "browser_exec", {}, json.dumps({"error": "browser-use exec timed out after %ds." % s})) for s in (300, 60, 5)]
        self.assertEqual(r, [False, False, True])
        self.assertEqual(P._around(tool_name="terminal", args={"command": "x"}, next_call=lambda a: "as it was"), "as it was")


if __name__ == "__main__":
    unittest.main()
