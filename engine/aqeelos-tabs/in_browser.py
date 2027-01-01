"""One run, one tab: runs inside the browser helper's process, just before the agent's own script (see __init__.py, _prepared).

The browser helper's new_tab() opened a new tab on every call. Here the first new_tab() of a script goes to the tab this run
already has; a second one in the same script, or new_tab(url, extra=True), opens another, at most MAX per run, whoever asks for it
(raw Target.createTarget too). Which tabs a run opened is written to one small file per chat, and the app closes the extra ones
when the run ends (app/tab-limit.mjs). A tab that holds something (a typed form, a sign-in: tab_probe.py) is never sent elsewhere.
Any fault in here leaves the helpers as they were: the agent's script must run.
"""

MAX = 3
FULL = ("[aqeelOS] This run already has %d tabs open, the most one run may have. Go on in one of them with goto_url(url), or "
        "close one first with close_tab(id); list_tabs() shows them." % MAX)
REUSED = ("[aqeelOS] new_tab() went to the tab this run already had, so the page that was in it is gone. To keep a page open next "
          "to another one: new_tab(url, extra=True), at most %d tabs per run." % MAX)


def start(G, here, state):
    import atexit
    import json
    import os
    import sys
    import time
    from browser_harness import helpers as H

    probe = {}
    with open(os.path.join(here, "tab_probe.py"), encoding="utf-8") as f:
        exec(f.read(), probe)
    raw, make, me = H.cdp, H.new_tab, os.environ.get("BU_NAME") or "default"

    def load():
        try:
            with open(state, encoding="utf-8") as f:
                s = json.load(f)
            return s if isinstance(s, dict) else {}
        except (OSError, ValueError):
            return {}

    def save(**change):
        try:
            tmp = "%s.%d.tmp" % (state, os.getpid())
            with os.fdopen(os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600), "w", encoding="utf-8") as f:
                json.dump({**load(), **change, "at": time.time()}, f)
            os.replace(tmp, state)
        except OSError:
            pass

    def mine():   # this run's tabs that are still open, the one it worked in last first
        s = load()
        targets = raw("Target.getTargets").get("targetInfos")
        if not isinstance(targets, list) or not targets:
            raise RuntimeError("[aqeelOS] Chrome did not list its tabs. Reconnect before opening another.")
        live = {t.get("targetId") for t in targets}
        own = [t for t in s.get("tabs") or [] if t in live]
        return sorted(own, key=lambda t: t != s.get("current"))

    def add(tab, own):   # and which session it belongs to: two sessions of one run never drive the same tab
        who = load().get("who") or {}
        save(tabs=own + [tab], current=tab, who={t: who.get(t, "default") for t in own} | {tab: me})

    def free(tab):   # may its page go? Only when the page itself says so; what the agent just pressed there is its own doing
        try:
            sid = raw("Target.attachToTarget", targetId=tab, flatten=True)["sessionId"]
            try:
                v = raw("Runtime.evaluate", session_id=sid, expression=probe["PROBE"], returnByValue=True)["result"]["value"]
            finally:
                raw("Target.detachFromTarget", sessionId=sid)
            return v["keep"] in ("", "active")
        except Exception:
            return None  # unavailable, distinct from a positive reason to keep it

    def cdp(method, *a, **p):
        if method == "Target.createTarget":
            own = mine()
            if len(own) >= MAX:
                raise RuntimeError(FULL)
            r = raw(method, *a, **p)
            if r.get("targetId"):
                add(r["targetId"], own)
            return r
        r = raw(method, *a, **p)
        if method == "Target.closeTarget":
            s = load()
            own = [t for t in s.get("tabs") or [] if t != p.get("targetId")]
            save(tabs=own, current=s.get("current") if s.get("current") in own else own[-1] if own else "")
        return r

    calls = []

    def new_tab(url="about:blank", extra=False):
        calls.append(url)
        if len(calls) == 1 and not extra:
            who = load().get("who") or {}
            unavailable = 0
            for tab in mine():
                if who.get(tab) != me:
                    continue
                safe = free(tab)
                if not safe:
                    unavailable += safe is None
                    continue
                try:
                    current = H.current_tab().get("targetId")
                except Exception:
                    current = None  # the daemon may still point at a closed tab
                if current != tab:
                    H.switch_tab(tab)
                H.goto_url(url)
                save(current=tab)
                print(REUSED, file=sys.stderr)
                return tab
            # One spare if a page is stuck. If that one also stops answering, no chain of replacements.
            if unavailable >= 2:
                raise RuntimeError("[aqeelOS] Two tabs are not responding. Reconnect to Chrome before opening another.")
        tab = make(url)
        own = load().get("tabs") or []
        if tab and tab not in own:   # it took the empty tab it was in, without opening one
            add(tab, own)
        return tab

    def leave():   # which tab the run works in, for the limit (it stays open) and for its next script
        own = load().get("tabs") or []
        try:
            tab = own and H.current_tab().get("targetId")
        except Exception:
            tab = None
        if tab in own:
            save(current=tab)

    # a named session starts in a tab of its own, opened before this ran: it is one of the run's tabs
    if me != "default":
        try:
            cur = H.current_tab()
            own = load().get("tabs") or []
            if cur.get("url") in ("", "about:blank") and cur.get("targetId") not in own:
                add(cur["targetId"], own)
        except Exception:
            pass
    traced = G.get("_traced") or (lambda name, fn: fn)
    H.cdp, H.new_tab = cdp, new_tab
    G["cdp"], G["new_tab"] = traced("cdp", cdp), traced("new_tab", new_tab)
    atexit.register(leave)


try:
    start(G, HERE, STATE)   # noqa: F821  (given by the line that runs this file)
except Exception:
    pass
