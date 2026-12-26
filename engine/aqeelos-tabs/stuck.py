"""When is an agent stuck on one browser step? Pure functions, no engine needed (scripts/tab-rules.test.py).

26 Dec 2026: a run whose browser step kept failing opened a new tab for each try, about 100 in the end. The engine did not see
it: a failed script came back as an ordinary result, and each try was a little different. So here the failures are compared, not
the calls: three EQUAL failures in one run and the agent is told to stop and ask the person. Different failures are an agent
finding its way and never count together.
"""
import hashlib
import json
import re

MAX_EQUAL = 3
STOP = (
    "[aqeelOS] This browser step has now failed %d times in the same way in this run. Stop trying it, and do not open another "
    "tab for it. Tell the person in a sentence or two what you were doing and what fails, and ask how to go on. If this is a "
    "schedule and nobody can answer, end the run and write in your result what failed." % MAX_EQUAL)
PAUSED = (
    "[aqeelOS loop guard] The same browser step failed %d times in this run, so the browser is paused until the person answers. "
    "Tell them what fails and ask how to go on. In a schedule, end the run and write what failed." % MAX_EQUAL)

# a success that got something done (a click, typed text, a sent file) ends the count. Looking at the page, or opening it once
# more, does not: that is what a stuck run does between two tries.
DID = re.compile(
    r"\b(click_at_xy|type_text|fill_input|press_key|dispatch_key|upload_file)\s*\(|Input\.(dispatch|insert)|\.(click|submit)\(\)|\.value\s*=[^=]")
DID_TOOLS = {"browser_click", "browser_type", "browser_press", "browser_dialog", "browser_vault"}   # the engine's own names (26 Dec 2026)
_LAST = re.compile(r"^\s*([\w.]*(?:Error|Exception|Exit|Interrupt|Timeout|Warning)\b.*)$", re.M)
_IN = re.compile(r'^\s*File "[^"]*(?:browser_harness|agent_helpers)[^"]*", line \d+, in (\w+)', re.M)
_OURS = re.compile(r"The tool was NOT invoked|\[aqeelOS (?:loop guard|turn stop|turn abort)\]")   # a refusal is not a failed step


def _same(text):
    """What differs between two tries of one step, taken out: addresses down to their host, numbers, ids, times."""
    t = re.sub(r"(https?://[^/\s\"'?#]+)[^\s\"')]*", r"\1", str(text))
    t = re.sub(r"\b0x[0-9a-fA-F]+\b|\b(?=[0-9a-f]*\d)[0-9a-f]{6,}\b|\b(?=[\w-]*\d)[A-Za-z0-9_-]{16,}\b", "#", t)
    return re.sub(r"\s+", " ", re.sub(r"\d+(?:\.\d+)?", "#", t)).strip().lower()[:300]


def failure(tool, args, result):
    """'' for a step that worked, else the same short text for two failures of the same kind."""
    data = result if isinstance(result, dict) else None
    if data is None:
        text = result if isinstance(result, str) else ""
        if _OURS.search(text[:4000]):
            return ""
        try:
            data = json.loads(text)
        except ValueError:   # a long result is cut and no longer JSON
            code = re.search(r'"exit_code":\s*(-?\d+)', text)
            data = {"success": '"success": false' not in text and (not code or code.group(1) == "0"), "stderr": text}
    if not isinstance(data, dict):
        return ""
    if not (data.get("success") is False or data.get("exit_code") not in (None, 0) or data.get("error")):
        return ""
    said = str(data.get("error") or data.get("stderr") or data.get("output") or "")
    if _OURS.search(said):
        return ""
    last, where = _LAST.findall(said), _IN.findall(said)
    line = _same(last[-1] if last else said.strip().splitlines()[-1] if said.strip() else "")
    if not line:   # it only says "failed": then only the very same script is the same step
        line = hashlib.sha1(json.dumps(args or {}, sort_keys=True, default=str).encode()).hexdigest()[:12]
    return "%s|%s|%s" % (tool, where[-1] if where else "", line)


def did_something(tool, args):
    return tool in DID_TOOLS or (tool == "browser_exec" and bool(DID.search(str((args or {}).get("code") or ""))))


def judge(counts, tool, args, result):
    """Counts this result in `counts` (one dict per run) and says whether the agent must stop now."""
    sig = failure(tool, args, result)
    if not sig:
        if did_something(tool, args):
            counts.clear()
        return False
    counts[sig] = counts.get(sig, 0) + 1
    return counts[sig] >= MAX_EQUAL


def with_note(result, note=STOP):
    """The result with the note in it, still JSON when it was."""
    if isinstance(result, dict):
        return {**result, "aqeelos": note}
    try:
        data = json.loads(result)
        if isinstance(data, dict):
            return json.dumps({**data, "aqeelos": note}, ensure_ascii=False)
    except (TypeError, ValueError):
        pass
    return "%s\n\n%s" % (result, note)
