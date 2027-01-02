"""aqeelOS live context and output guard (7 Nov 2026).

Installed by aqeelOS into every agent's home (app/agent-live.mjs) and switched on there.

1) pre_llm_call: asks aqeelOS on this box (http://127.0.0.1:4400/agent-live/context) for this turn's context and adds it
   to the user's message: who sent it, checked against the team policy (owner / team member / not verified), and,
   when it changed since this chat last saw it, the list of what this agent can do and its open problems. The system
   prompt is built once per chat, so before this an open chat never saw a tool or rule added later.
2) transform_llm_output: a reply that holds a script traceback or stack dump is not sent as it is. The error goes to
   aqeelOS (the agent's my_health and its next message), the reply keeps only its own words, and a schedule run whose
   reply was only the error stays silent.

Any failure here leaves the turn as it is (fail open): aqeelOS being down must never stop an agent answering.
"""
import hashlib
import hmac
import secrets
import json
import logging
import os
import re
import sys
import threading
import time
import urllib.request
from pathlib import Path

logger = logging.getLogger(__name__)
URL = os.environ.get("AQEELOS_LIVE_URL", "http://127.0.0.1:4400/agent-live")
CUSTOMER_PLATFORMS = {"whatsapp", "webhook", "sms", "email"}

_TB_START = re.compile(r"^\s*Traceback \(most recent call last\):\s*$", re.M)
_PY_FRAME = re.compile(r'^\s*File "[^"]+", line \d+', re.M)
_JS_FRAME = re.compile(r"^\s+at .+[:(].*\d+:\d+\)?\s*$", re.M)
_ERR_LINE = re.compile(r"^[\w.]*(Error|Exception|Interrupt|Exit)\b.*$", re.M)


def _home() -> Path:
    try:
        from hermes_constants import get_hermes_home
        return Path(get_hermes_home())
    except Exception:
        return Path(os.environ.get("HERMES_HOME") or Path.home() / ".hermes")


def _agent_and_root():
    h = _home().resolve()
    if h.parent.name == "profiles":
        return h.name, h.parent.parent
    return "default", h


def _key():
    _, root = _agent_and_root()
    try:
        return (root / "secrets" / "agent-live.key").read_text().strip()
    except Exception:
        return ""


def _post(path: str, data: dict, timeout: float) -> dict:
    agent, _ = _agent_and_root()
    body = json.dumps({**data, "key": _key(), "agent": agent}).encode()
    req = urllib.request.Request(URL + path, data=body, headers={"content-type": "application/json"}, method="POST")
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return json.loads(r.read() or b"{}")


# ---- 2) output guard (pure parts are tested in scripts/agent-live.test.mjs through python) ----

def split_traceback(text: str):
    """(kept_text, error_text). error_text is '' when the text holds no traceback or stack dump."""
    if not isinstance(text, str) or not text:
        return text, ""
    blocks = []
    for m in _TB_START.finditer(text):
        rest = text[m.start():]
        end = None
        for e in _ERR_LINE.finditer(rest):
            if e.start() > 0:
                end = m.start() + e.end()
                break
        blocks.append((m.start(), end if end is not None else len(text)))
    if not blocks:
        frames = list(_PY_FRAME.finditer(text)) + list(_JS_FRAME.finditer(text))
        if len(frames) < 3:
            return text, ""
        frames.sort(key=lambda f: f.start())
        start = text.rfind("\n", 0, frames[0].start()) + 1
        prev = text.rfind("\n", 0, max(start - 1, 0)) + 1
        if start and _ERR_LINE.match(text[prev:start].strip() or "x"):
            start = prev
        end = frames[-1].end()
        e = _ERR_LINE.search(text, end)
        if e and text[end:e.start()].count("\n") <= 2:
            end = e.end()
        blocks.append((start, end))
    kept, err, at = [], [], 0
    for s, e in blocks:
        kept.append(text[at:s])
        err.append(text[s:e])
        at = e
    kept.append(text[at:])
    k = "".join(kept)
    k = re.sub(r"```[a-z]*\s*```", "", k)
    k = re.sub(r"\n{3,}", "\n\n", k).strip()
    return k, "\n\n".join(x.strip() for x in err)


def guard_reply(text: str, platform: str):
    """The text to send instead, or None to leave the reply as it is. Second value: the held error."""
    kept, err = split_traceback(text)
    if not err:
        return None, ""
    p = (platform or "").lower()
    if p == "cron":
        return (kept if kept and not kept.strip().startswith("[SILENT]") else "[SILENT]"), err
    if p in CUSTOMER_PLATFORMS:
        return (kept or os.environ.get("AQEELOS_CUSTOMER_HOLD_TEXT") or "One moment please, I am checking this."), err
    note = "(A script error was held back from this chat; it is in my health list and I am fixing it.)"
    return ((kept + "\n\n" + note) if kept else note), err


def _transform(response_text=None, platform="", session_id="", **_):
    try:
        out, err = guard_reply(response_text, platform)
        if not err:
            return None
        threading.Thread(target=_report, args=(err, platform, session_id), daemon=True).start()
        return out
    except Exception as e:
        logger.debug("aqeelos-live guard: %s", e)
        return None


def _report(err, platform, session_id):
    try:
        _post("/held", {"error": err[-4000:], "platform": platform or "", "session": session_id or ""}, 10)
    except Exception as e:
        logger.warning("aqeelos-live: held error not reported: %s", e)


# ---- 3) a long chat starts fresh after a quiet gap (audit G1: the owner's Telegram DM ran from 17 Oct to 6 Nov,
# 2,052 messages, compaction on the owner's turn took 385 s). The engine never resets a chat because of time; /stop
# marks it "suspended" so the next message starts a new one. This does the same for a direct chat that is quiet for
# QUIET_H hours and either very long or days old. Groups and customer lines are left alone.
QUIET_H, BIG_TOKENS, OLD_DAYS = 6, 150_000, 3
_rolled = set()  # session keys started fresh here: their first turn is told where the earlier chat is


# 2 Dec 2026 (Elkiya, the owner: "how do we make sure it doesn't get heavy"): the owner's own group topics never started fresh, so his
# Finances topic ran from 2 Nov as one chat; it was compacted mid-turn and one answer took 35 minutes. A group listed in
# <root>/aqeelos-rollover.json {"groups": ["<chat id>", ...]} follows the same rule as a direct chat. Groups not listed (customers,
# outside teams) are left alone as before.
def roll_groups(conf):
    """Pure rule (tested): the chat ids listed for a fresh start, as strings."""
    g = conf.get("groups") if isinstance(conf, dict) else None
    return {str(x).strip() for x in g if str(x).strip()} if isinstance(g, list) else set()


def _roll_conf():
    try:
        _, root = _agent_and_root()
        return json.loads((root / "aqeelos-rollover.json").read_text())
    except Exception:
        return {}


def should_roll(chat_type, platform, idle_h, tokens, age_d, listed=False):
    """Pure rule (tested): start a direct team chat, or a listed group, fresh after a quiet gap when it is long or old."""
    if str(chat_type or "").lower() not in ("dm", "private", "direct") and not listed:
        return False
    if str(platform or "").lower() in CUSTOMER_PLATFORMS - {"whatsapp"} or str(platform or "").lower() in ("cron", "api_server", "cli", "local"):
        return False
    return idle_h >= QUIET_H and (tokens >= BIG_TOKENS or age_d >= OLD_DAYS)


# ---- 2b) did this group message tag the agent (16 Nov 2026). The engine takes "@bot" out of the text before the model
# sees it, so an agent told the owner his tagged "check @bot" had reached it untagged. Read here from the platform's own
# message (entities, reply), kept per chat, and sent with the next turn's context: mention, reply or none.
_tags = {}  # session key -> mention / reply / none


def _span(text, entity):
    """The text an entity covers (offsets count UTF-16 units)."""
    try:
        b = (text or "").encode("utf-16-le")
        off, n = int(getattr(entity, "offset", 0)), int(getattr(entity, "length", 0))
        return b[off * 2:(off + n) * 2].decode("utf-16-le", "ignore")
    except Exception:
        return ""


def tag_of(msg, bot_id, bot_username):
    """Pure rule (tested): 'mention' when the message names the bot (@name, a text mention, /cmd@name), 'reply' when it
    answers one of the bot's messages, else 'none'; '' when the bot is unknown."""
    if msg is None or not (bot_id or bot_username):
        return ""
    want = ("@" + str(bot_username or "")).lower()
    for text, ents in ((getattr(msg, "text", None), getattr(msg, "entities", None)), (getattr(msg, "caption", None), getattr(msg, "caption_entities", None))):
        for e in ents or ():
            kind = str(getattr(e, "type", "") or "").split(".")[-1].lower()
            if kind == "mention" and bot_username and _span(text, e).strip().lower() == want:
                return "mention"
            if kind == "text_mention" and bot_id and str(getattr(getattr(e, "user", None), "id", "")) == str(bot_id):
                return "mention"
            if kind == "bot_command" and bot_username and _span(text, e).lower().endswith(want):
                return "mention"
    rep = getattr(getattr(msg, "reply_to_message", None), "from_user", None)
    if rep is not None and bot_id and str(getattr(rep, "id", "")) == str(bot_id):
        return "reply"
    return "none"


def _note_tag(event, gateway):
    src = getattr(event, "source", None)
    if src is None or gateway is None or (getattr(getattr(src, "platform", None), "value", "") or "") != "telegram":
        return
    if str(getattr(src, "chat_type", "") or "").lower() in ("dm", "private", "direct"):
        return
    msg = getattr(event, "raw_message", None)
    bot = None
    try:
        bot = msg.get_bot()
    except Exception:
        for ad in (getattr(gateway, "adapters", None) or {}).values():
            if getattr(getattr(ad, "platform", None), "value", "") == "telegram" and getattr(ad, "_bot", None) is not None:
                bot = ad._bot
                break
    try:
        name = getattr(bot, "username", None)
    except Exception:
        name = None
    tag, key = tag_of(msg, getattr(bot, "id", None), name), gateway._session_key_for_source(src)
    if not tag:
        _tags.pop(key, None)  # unknown: never carry the last message's answer over to this one
        return
    if len(_tags) > 5000:
        _tags.clear()
    _tags[key] = (tag, bool(getattr(getattr(msg, "from_user", None), "is_bot", False)))


def _note_gateway(event, gateway):
    """Remember the gateway runner, event loop and chat source for this session key so a runaway turn can still be
    interrupted and answered cleanly even on an engine without the aqeelos:plugin-turn-halt patch."""
    if gateway is None:
        return
    try:
        import asyncio
        loop = asyncio.get_running_loop()
    except Exception:
        loop = None
    _last_gateway[0], _last_gateway[1] = gateway, loop
    src = getattr(event, "source", None)
    if src is None:
        return
    try:
        key = gateway._session_key_for_source(src)
    except Exception:
        key = ""
    if key:
        if len(_gateways) > 2000:
            _gateways.clear()
        _gateways[key] = (gateway, src, event, loop)


# What a flow only hears (a row in a sheet, a note to the team) decides nothing about who answers, so the message goes on at once and aqeelOS is told beside
# it. aqeelOS can be away for some minutes (an update): then the messages wait here in their order, for half an hour at most. It knows a message by its id,
# so one that is told twice is one.
NOTE_AGAIN, NOTE_TRIES, NOTE_KEEP, NOTE_MAX = 10, 5, 1800, 500
_flow_notes = []  # [context, payload, since, refused]
_flow_teller = [None]


def _flow_tell(data, busy=False):
    from contextvars import copy_context
    with _lock:
        if len(_flow_notes) >= NOTE_MAX:
            logger.error("aqeelos-live: too many messages wait for the flows, this one did not reach them")
            return
        _flow_notes.append([copy_context(), {"data": data, **({"busy": True} if busy else {})}, time.monotonic(), 0])
        if _flow_teller[0] is not None and _flow_teller[0].is_alive():
            return
        _flow_teller[0] = threading.Thread(target=_flow_tell_all, daemon=True)
        _flow_teller[0].start()


def _flow_tell_all():
    while True:
        with _lock:
            if not _flow_notes:
                _flow_teller[0] = None
                return
            x = _flow_notes[0]
        try:
            x[0].run(_post, "/flow", x[1], 5)
            told = True
        except Exception as e:
            x[3] += hasattr(e, "code")  # it is there, and does not take this one
            told = None if x[3] >= NOTE_TRIES or time.monotonic() - x[2] > NOTE_KEEP else False
            if told is None:
                logger.error("aqeelos-live: a message did not reach the flows")
        if told is False:
            time.sleep(NOTE_AGAIN)
            continue
        with _lock:
            _flow_notes[:] = [y for y in _flow_notes if y is not x]


_LINK_CODE = re.compile(r"^\s*/?link\s+\d{4}\s?\d{4}\s*$", re.I)  # a code that proves who somebody is: never into a flow


def _flow_channel(event):
    platform = getattr(getattr(event, "source", None), "platform", "")
    channel = str(getattr(platform, "value", platform) or "").lower()
    return "" if channel in ("cron", "cli", "api_server", "webhook", "webui", "local", "tool") else channel


_FLOW_KINDS = {"photo": "picture", "video": "video", "voice": "voice", "audio": "voice", "document": "file", "location": "location", "sticker": "sticker"}
_FLOW_PIC = re.compile(r"img_[0-9a-f]{6,64}\.(?:jpe?g|png|webp|gif)", re.I)


def _flow_kind(event):
    """"picture" for a photo, also one that is sent as a file. A flow gets the word, and of a picture the name of the saved copy. Never a path."""
    kind = getattr(event, "message_type", None)
    kind = _FLOW_KINDS.get(str(getattr(kind, "value", kind) or "").lower(), "text")
    types = getattr(event, "media_types", None) or []
    return "picture" if kind == "file" and types and str(types[0]).lower().startswith("image/") else kind


def _flow_data(event, channel):
    """What a flow hears about a person's message, None for a bot's or one without an id."""
    src, raw, text = getattr(event, "source", None), getattr(event, "raw_message", None), str(getattr(event, "text", "") or "")
    kind, typed = _flow_kind(event), getattr(event, "typed_text", None)
    if kind != "text" and isinstance(typed, str):
        text = typed  # without the line the engine writes about the file
    if getattr(src, "is_bot", False) or getattr(getattr(raw, "from_user", None), "is_bot", False) or _LINK_CODE.match(text):
        return None
    mid = getattr(event, "message_id", None) or getattr(raw, "message_id", None)
    chat, sender = getattr(src, "chat_id", None), getattr(src, "user_id", None)
    if not mid or not chat or not sender:
        return None
    data = {"platform": channel, "id": str(mid)[:240], "chat": str(chat)[:240], "contact": str(sender)[:240],
            "name": str(getattr(src, "user_name", "") or "")[:160], "text": text[:8000], "kind": kind}
    # the names in the engine's own picture cache, so a person who is asked "is the money in?" sees what was sent
    pics = [n for n in (re.split(r"[\\/]", str(p))[-1] for p in getattr(event, "media_urls", None) or []) if _FLOW_PIC.fullmatch(n)]
    if pics:
        data["pics"] = pics[:6]
    if str(getattr(src, "chat_type", "") or "dm").lower() not in ("dm", "private", "direct"):
        data["group"] = True
    return data


# Who answers, the flow or the agent (2 Jan 2027, app/flows-turn.mjs). An agent answers everybody in its own chats, so a flow that also
# writes back gave that person two replies. aqeelOS writes <root>/aqeelos-flows.json: which agent waits on which channel. Such a message is
# held here until aqeelOS says who answers it; if it is the agent, or aqeelOS is away, slow or confused, the message goes its normal way.
# The one thing that must never happen is a message nobody answers, so every path that does not hear "flow" ends in _flow_release.
# Except for a careful flow ("!agent" in that file): it shows its owner the reply first, or says that nobody answers. There the agent may not
# answer out of doubt, so the message is parked: asked about again every half minute until the flow has it or aqeelOS gives it to the agent.
# "~agent" are the channels where a flow hears what is written, whoever answers.
FLOW_WAIT = 150  # seconds; aqeelOS itself decides within 120
PARK_ASK, PARK_MAX, PARK_KEEP = 25, 200, 24 * 3600  # ask again after, messages at once, and what is a day old is for a person
_flow_parked = []  # [event, adapter, loop, data, context, since]
_flow_parker = [None]
_flow_held = threading.BoundedSemaphore(40)
_flow_file = {"at": None, "who": {}}
_flow_skip = []  # [True/False]: can this engine leave a message out when a plugin says so


def _flow_waits(channel, mark=""):
    agent, root = _agent_and_root()
    try:
        f = root / "aqeelos-flows.json"
        at = f.stat().st_mtime_ns
        if at != _flow_file["at"]:
            _flow_file.update(who=json.loads(f.read_text()), at=at)
    except FileNotFoundError:
        return False
    who = _flow_file["who"].get(mark + agent) or ()
    return "*" in who or channel in who


def _can_skip():
    """Only an engine that knows "skip" may be told it. Another one would answer at once, and once more after the release."""
    if not _flow_skip:
        ok = False
        for name, mod in list(sys.modules.items()):
            if ok or not name.startswith(("gateway", "hermes_cli")):
                continue
            try:
                code = Path(getattr(mod, "__file__", "") or "-").read_text(encoding="utf-8")
                ok = "pre_gateway_dispatch" in code and re.search(r"""["']skip["']""", code) is not None
            except Exception:
                continue
        _flow_skip.append(ok)
    return _flow_skip[0]


def _flow_release(event, adapter, loop):
    """The message goes the way it would have gone, once. Also when nothing answers us: then the engine's own log has it."""
    import asyncio

    def done(f):
        e = None if f.cancelled() else f.exception()
        if e is not None:
            logger.error("aqeelos-live: a message held for a flow could not be handed back: %s", type(e).__name__)
    asyncio.run_coroutine_threadsafe(adapter.handle_message(event), loop).add_done_callback(done)


def _flow_park(event, adapter, loop, data, context):
    with _lock:
        if len(_flow_parked) >= PARK_MAX:
            logger.error("aqeelos-live: too many messages wait for a flow, this one has to be answered by a person")
            return
        _flow_parked.append([event, adapter, loop, data, context, time.monotonic()])
        if _flow_parker[0] is not None and _flow_parker[0].is_alive():
            return
        _flow_parker[0] = threading.Thread(target=_flow_watch, daemon=True)
        _flow_parker[0].start()


def _flow_watch():
    while True:
        time.sleep(PARK_ASK)
        with _lock:
            waiting = list(_flow_parked)
        for x in waiting:
            event, adapter, loop, data, context, since = x
            try:
                answer = str(context.run(_post, "/flow", {"data": data, "hold": True, "again": True}, FLOW_WAIT).get("answer") or "")
            except Exception:
                answer = ""  # aqeelOS is away: the message stays
            old = time.monotonic() - since > PARK_KEEP
            if answer not in ("flow", "agent") and not old:
                continue
            with _lock:
                _flow_parked[:] = [y for y in _flow_parked if y is not x]
            if answer == "agent" and not old:
                try:
                    _flow_release(event, adapter, loop)
                except Exception as e:
                    logger.error("aqeelos-live: a message held for a flow could not be handed back: %s", type(e).__name__)
        with _lock:
            if not _flow_parked:
                _flow_parker[0] = None
                return


def _flow_hold(event, gateway):
    """{"action": "skip"} when this message waits for a flow's decision, None when it goes on as always."""
    channel = _flow_channel(event)
    if not channel or gateway is None or getattr(event, "internal", False) or str(getattr(event, "text", "") or "").lstrip().startswith("/"):
        return None
    if not _flow_waits(channel) or not _can_skip():
        return None
    data = _flow_data(event, channel)
    if not data or data.get("group"):
        return None
    import asyncio
    from contextvars import copy_context
    loop = asyncio.get_running_loop()
    adapter = gateway._delivery_adapter_for(event.source) if hasattr(gateway, "_delivery_adapter_for") else None
    if adapter is None or not hasattr(adapter, "handle_message"):
        return None
    careful = _flow_waits(channel, "!")
    if not _flow_held.acquire(blocking=False):
        if careful:
            event._aqeelos_flow_done = True
            _flow_park(event, adapter, loop, data, copy_context())
            return {"action": "skip", "reason": "a flow decides who answers"}
        event._aqeelos_flow_busy = True  # the agent answers this one; aqeelOS hears that nobody waited, so the flow does not answer too
        return None

    def ask():
        began, answer = time.monotonic(), ""
        try:
            try:
                answer = str(_post("/flow", {"data": data, "hold": True}, FLOW_WAIT).get("answer") or "")
            except Exception:
                answer = "held" if careful else ""
                logger.warning("aqeelos-live: nobody said who answers this message, so %s", "it waits" if careful else "the agent does")
            if answer == "held":
                _flow_park(event, adapter, loop, data, copy_context())
            elif answer != "flow":
                time.sleep(max(0, 0.3 - (time.monotonic() - began)))  # the chat's own turn has to end first
                _flow_release(event, adapter, loop)
        except Exception as e:
            logger.error("aqeelos-live: a message held for a flow could not be handed back: %s", type(e).__name__)
        finally:
            _flow_held.release()
    event._aqeelos_flow_done = True
    try:
        threading.Thread(target=copy_context().run, args=(ask,), daemon=True).start()
    except Exception:
        _flow_held.release()
        if not careful:
            event._aqeelos_flow_done = False
            return None
        try:
            _flow_park(event, adapter, loop, data, copy_context())
        except Exception:
            logger.error("aqeelos-live: nobody can ask about a message that waits for a flow yet")  # it is kept, the next one starts the asking
    return {"action": "skip", "reason": "a flow decides who answers"}


def _flow_note(event):
    channel = _flow_channel(event)
    data = _flow_data(event, channel) if channel and _flow_waits(channel, "~") else None
    if data:
        _flow_tell(data, getattr(event, "_aqeelos_flow_busy", False) is True)


def _dispatch(event=None, gateway=None, session_store=None, **_):
    watch_start()  # only the gateway dispatches messages, so only the gateway watches its loop
    if not getattr(event, "_aqeelos_flow_done", False):  # a message handed back has been to the flows already
        try:
            held = _flow_hold(event, gateway)
            if held:
                return held
        except Exception as e:
            logger.warning("aqeelos-live: could not hold a message for a flow: %s", type(e).__name__)
        try:
            if not getattr(event, "_aqeelos_flow_done", False):
                _flow_note(event)
        except Exception:
            logger.warning("aqeelos-live: could not check flows for this message")
    try:
        _note_gateway(event, gateway)
    except Exception as e:
        logger.debug("aqeelos-live gateway note: %s", e)
    try:
        _note_tag(event, gateway)
    except Exception as e:
        logger.debug("aqeelos-live tag: %s", e)
    try:
        src = getattr(event, "source", None)
        if src is None or gateway is None or session_store is None:
            return None
        key = gateway._session_key_for_source(src)
        entry = getattr(session_store, "_entries", {}).get(key)
        if entry is None or getattr(entry, "suspended", False):
            return None
        import datetime as _dt
        now = _dt.datetime.now(_dt.timezone.utc)
        def _t(v):
            if v is None:
                return now
            if isinstance(v, str):
                v = _dt.datetime.fromisoformat(v)
            return v if v.tzinfo else v.replace(tzinfo=_dt.timezone.utc)
        idle_h = (now - _t(getattr(entry, "updated_at", None))).total_seconds() / 3600
        age_d = (now - _t(getattr(entry, "created_at", None))).total_seconds() / 86400
        tokens = int(getattr(entry, "last_prompt_tokens", 0) or 0)
        platform = getattr(getattr(src, "platform", None), "value", "") or ""
        listed = str(getattr(src, "chat_id", "") or "") in roll_groups(_roll_conf())
        if should_roll(getattr(src, "chat_type", ""), platform, idle_h, tokens, age_d, listed):
            if session_store.suspend_session(key):
                _rolled.add(key)
                logger.info("aqeelos-live: %s chat %s starts fresh (quiet %.1f h, %d tokens, %.1f days old)", platform, key, idle_h, tokens, age_d)
    except Exception as e:
        logger.debug("aqeelos-live rollover: %s", e)
    return None


# ---- 4) loop guard (audit G4: Donna called delegate_task {"action":"list"} 27 times in 25 minutes and never answered).
# The same tool with the same arguments more than REPEAT_MAX times in one turn is blocked, and the agent is told to stop
# and say plainly what is blocking it.
REPEAT_MAX = 3
_calls = {}  # (session, turn) -> {call fingerprint: count}


def repeat_block(counts, fp):
    """Pure rule (tested): count one more identical call; a message when it is one too many."""
    counts[fp] = counts.get(fp, 0) + 1
    if counts[fp] > REPEAT_MAX:
        return ("[aqeelOS loop guard] You already made this exact call " + str(REPEAT_MAX) + " times in this turn and it "
                "did not get you further. Stop repeating it. Answer the person now: say plainly what you found, what is "
                "blocking you (a model limit, a tool that keeps failing, missing access) and what happens next.")
    return None


# 21 Nov 2026 (Elkiya, Threads): Gemini sent tool_call with empty arguments 25 times in 75 minutes and never answered the owner.
# The engine refused each one before pre_tool_call ran, so the repeat count above never saw them. Refusals are counted from
# post_tool_call too; after REFUSE_MAX in one turn every further tool call is refused and the agent is told to answer now.
# 1 Dec 2026: refusing alone did not end the turn when Gemini kept calling tools for over an hour (277+ API calls, 312 refusals).
# After ABORT_AFTER more refused calls past REFUSE_MAX (ABORT_MAX in all), end the turn cleanly and tell the person to ask again.
REFUSE_MAX = 6
ABORT_AFTER = 10
ABORT_MAX = REFUSE_MAX + ABORT_AFTER
ABORT_PREFIX = "[aqeelOS turn abort] "
ABORT_REPLY = "I got stuck repeating steps that could not run, so I stopped this turn. Please ask me again."
_refused = {}  # (session, turn) -> refusals so far
_abort_pending = {}  # (session, turn) -> plain reply for the engine's aqeelos:plugin-turn-halt
_aborted = set()  # (session, turn) already logged, reported and interrupted
_gateways = {}  # session key -> (gateway, source, event, loop), recorded in _dispatch()
_last_gateway = [None, None]  # [gateway, loop] fallback when session key lookup misses
_REFUSAL = re.compile(r"The tool was NOT invoked|\[aqeelOS loop guard\]|\[aqeelOS turn stop\]|\[aqeelOS turn abort\]")


def is_refusal(result):
    """Pure rule (tested): a tool result that says the call never ran."""
    return bool(_REFUSAL.search(result if isinstance(result, str) else json.dumps(result, default=str)[:4000]))


def turn_stop(refused):
    """Pure rule (tested): the refusal text once a turn has had too many refused calls, else None."""
    if refused >= REFUSE_MAX:
        return ("[aqeelOS turn stop] " + str(refused) + " of your tool calls in this turn were refused, so no more tools run "
                "in it. Answer the person now in plain words: what you did, what is still not done, and the exact call that "
                "kept failing with its error. They can ask you again after that.")
    return None


def turn_abort(refused):
    """Pure rule (tested): the short plain reply once a turn keeps calling tools past turn_stop, else None."""
    if refused >= ABORT_MAX:
        return ABORT_REPLY
    return None


def pop_turn_abort(session_id="", turn_id=""):
    """Consume the pending abort reply for this turn (read by the engine's aqeelos:plugin-turn-halt patch)."""
    return _abort_pending.pop((session_id or "", turn_id or ""), None)


def _find_running_agent(gateway, session_key="", session_id=""):
    """Find the live AIAgent for this session on the gateway runner (pure over duck-typed gateway; tested)."""
    if gateway is None:
        return None
    snap = getattr(gateway, "_snapshot_running_agents", None)
    running = snap() if callable(snap) else (getattr(gateway, "_running_agents", None) or {})
    if not isinstance(running, dict):
        return None
    has_stop = lambda a: a is not None and (callable(getattr(a, "hard_interrupt", None)) or callable(getattr(a, "interrupt", None)))
    if session_key and has_stop(running.get(session_key)):
        return running[session_key]
    if session_id:
        for agent in running.values():
            if has_stop(agent) and str(getattr(agent, "session_id", "") or "") == str(session_id):
                return agent
    return None


def _interrupt_agent(agent, reason="Stop requested", tool_reason="aqeelos turn abort"):
    """Hard-interrupt a live agent the same way /stop does (tested)."""
    if agent is None:
        return False
    try:
        from agent.interrupt_compat import request_hard_interrupt
        return bool(request_hard_interrupt(agent, reason, tool_reason=tool_reason))
    except Exception:
        pass
    for name in ("hard_interrupt", "interrupt"):
        fn = getattr(agent, name, None)
        if callable(fn):
            try:
                fn(reason)
                return True
            except Exception:
                return False
    return False


def _fallback_interrupt_and_notify(session_id, msg):
    """Fallback when the engine does not carry aqeelos:plugin-turn-halt: interrupt via gateway._running_agents and send msg."""
    skey = ""
    try:
        from gateway.session_context import get_session_env
        skey = str(get_session_env("HERMES_SESSION_KEY") or "")
    except Exception:
        pass
    gw, src, ev, loop = _gateways.get(skey) or (_last_gateway[0], None, None, _last_gateway[1])
    agent = _find_running_agent(gw, skey, session_id)
    if not _interrupt_agent(agent):
        return False
    if gw is not None and src is not None and loop is not None and not loop.is_closed():
        try:
            import asyncio
            adapter = gw._delivery_adapter_for(src) if hasattr(gw, "_delivery_adapter_for") else None
            if adapter is not None and hasattr(adapter, "send"):
                meta = gw._event_thread_metadata(ev, src) if ev is not None and hasattr(gw, "_event_thread_metadata") else (
                    {"thread_id": src.thread_id} if getattr(src, "thread_id", None) else None)
                asyncio.run_coroutine_threadsafe(adapter.send(src.chat_id, msg, metadata=meta), loop)
        except Exception as e:
            logger.debug("aqeelos-live turn abort notify: %s", e)
    return True


def _record_abort(session_id, turn_id, tool_name, msg):
    key = (session_id or "", turn_id or "")
    if len(_abort_pending) > 2000:
        _abort_pending.clear()
    _abort_pending[key] = msg
    if key in _aborted:
        return
    if len(_aborted) > 2000:
        _aborted.clear()
    _aborted.add(key)
    n = _refused.get(key, ABORT_MAX)
    logger.warning("aqeelos-live: turn abort after %d refused calls in session %s (last %s)", n, session_id, tool_name)
    threading.Thread(target=_report, args=("Turn abort: " + str(n) + " refused tool calls in one turn (last: " + str(tool_name) + ")", "loop", session_id), daemon=True).start()
    if not getattr(sys.modules.get("agent.tool_executor"), "_AQ_PLUGIN_TURN_HALT", False):
        _fallback_interrupt_and_notify(session_id, msg)


def _post_tool(tool_name="", result=None, session_id="", turn_id="", **_):
    try:
        if is_refusal(result):
            key = (session_id or "", turn_id or "")
            if len(_refused) > 2000:
                _refused.clear()
            _refused[key] = _refused.get(key, 0) + 1
            if _refused[key] == REFUSE_MAX:
                logger.warning("aqeelos-live: turn stop after %d refused calls in session %s (last %s)", REFUSE_MAX, session_id, tool_name)
                threading.Thread(target=_report, args=("Turn stop: " + str(REFUSE_MAX) + " refused tool calls in one turn (last: " + str(tool_name) + ")", "loop", session_id), daemon=True).start()
            abort_msg = turn_abort(_refused[key])
            if abort_msg:
                _record_abort(session_id, turn_id, tool_name, abort_msg)
    except Exception as e:
        logger.debug("aqeelos-live turn stop: %s", e)


# ---- names people remember (7 Nov 2026) ----
# Everything an agent makes has a plain name and one line on what it is for. The engine's own schedule and skill tools are
# checked here; aqeelOS's tools (keys, logins) are checked by aqeelOS itself (app/name-rules.mjs).

def _words(s):
    return len([w for w in str(s or "").split() if w])


def _fm_desc(content):
    """The description in a SKILL.md's frontmatter ('' when there is none)."""
    m = re.match(r"^---\s*\n(.*?)\n---", str(content or ""), re.S)
    if not m:
        return ""
    d = re.search(r"^description:\s*(.*(?:\n[ \t]+.*)*)", m.group(1), re.M)
    return re.sub(r"\s+", " ", (d.group(1) if d else "")).strip().strip("'\"").strip(">|").strip()


def name_block(tool_name, args):
    """The refusal text when something is made without a plain name and one line on what it is for, else None (pure; tested)."""
    a = args if isinstance(args, dict) else {}
    if tool_name == "cronjob" and str(a.get("action", "")).lower() == "create":
        n = str(a.get("name") or "").strip()
        if len(n) < 3 or re.fullmatch(r"[\W\d_]+", n):
            return ("Not done yet: give this schedule a plain \"name\" that says what it does (for example \"Weekly sales report "
                    "to the team\"), then create it again. Right after, call organize_schedule with one sentence on what it does and why.")
    if tool_name == "skill_manage":
        ops = a.get("operations") if isinstance(a.get("operations"), list) else [a]
        for op in ops:
            if isinstance(op, dict) and str(op.get("action", "")) == "create":
                d = _fm_desc(op.get("content"))
                if len(d) < 12 or _words(d) < 3:
                    return ("Not done yet: the skill needs a one-line \"description\" in its frontmatter that says what it is for "
                            "and when to use it (for example \"Use when making the weekly sales report: where the numbers come from and how to lay them out.\"), then create it again.")
    return None


# ---- better design by default (12 Nov 2026) ----
# A schedule made or changed with the engine's own tool gets the same review as one made with aqeelOS's my_schedules
# (app/design-guard.mjs): "run this command and repeat the output" needs no AI, "step 0: run a script, stop if nothing" is a
# check that belongs in front, and faster than every 30 minutes needs a check or an event. aqeelOS answers with the text
# that says what to call instead; no answer, or any failure, lets the call through.

_DESIGN_KEYS = ("action", "job_id", "id", "name", "prompt", "schedule", "script", "no_agent", "deliver")


def design_block(tool_name, args, post=None):
    """The refusal text when aqeelOS's design review wants this schedule built another way, else None (fail open; tested)."""
    a = args if isinstance(args, dict) else {}
    if tool_name != "cronjob" or str(a.get("action", "")).lower() not in ("create", "update", "edit"):
        return None
    if a.get("prompt") is None and a.get("schedule") is None:
        return None
    try:
        r = (post or _post)("/schedule-review", {"args": {k: a[k] for k in _DESIGN_KEYS if a.get(k) is not None}}, 4)
        b = r.get("block") if isinstance(r, dict) else None
        return str(b) if b else None
    except Exception as e:
        logger.debug("aqeelos-live design review: %s", e)
        return None


def _pre_tool(tool_name="", args=None, session_id="", turn_id="", **_):
    try:
        refused = _refused.get((session_id or "", turn_id or ""), 0)
        abort_msg = turn_abort(refused)
        if abort_msg:
            _record_abort(session_id, turn_id, tool_name, abort_msg)
            return {"action": "block", "message": ABORT_PREFIX + abort_msg}
        stop = turn_stop(refused)
        if stop:
            return {"action": "block", "message": stop}
    except Exception as e:
        logger.debug("aqeelos-live turn stop: %s", e)
    try:
        why = name_block(tool_name, args)
        if why:
            logger.info("aqeelos-live: names: refused %s without a plain name or description", tool_name)
            return {"action": "block", "message": why}
        why = design_block(tool_name, args)
        if why:
            logger.info("aqeelos-live: design: sent %s back for a better trigger", tool_name)
            return {"action": "block", "message": why}
    except Exception as e:
        logger.debug("aqeelos-live names: %s", e)
    try:
        key = (session_id or "", turn_id or "")
        if len(_calls) > 2000:
            _calls.clear()
        fp = tool_name + ":" + json.dumps(args or {}, sort_keys=True, default=str)[:2000]
        msg = repeat_block(_calls.setdefault(key, {}), fp)
        if msg:
            logger.warning("aqeelos-live: loop guard stopped %s in session %s", tool_name, session_id)
            threading.Thread(target=_report, args=("Loop guard: " + tool_name + " repeated more than " + str(REPEAT_MAX) + " times in one turn with the same arguments", "loop", session_id), daemon=True).start()
            return {"action": "block", "message": msg}
    except Exception as e:
        logger.debug("aqeelos-live loop guard: %s", e)
    return None


# ---- 1) live context ----

_seen = {}  # session id -> hash of the last capability list this chat got
_senders = {}  # session id -> who sent the message this turn answers (group_replies checks them in aqeelOS)
_lock = threading.Lock()


# Tool output diet (20 Nov 2026, the owner: "reads context and tokens as needed without overburning"). Every tool result stays
# in the run and is read again on every later AI call: in one Continue Threads run, 13 outputs over 6,000 characters were
# 196k of its 356k. A long result of a reading tool keeps its start and end; the whole of it is saved in the agent's folder,
# and the agent searches that file for the part it needs. Instructions (skills, memory, tool lists) and the agent's own
# connected apps are never cut. <root>/aqeelos-tool-cap.json: {"max": 8000, "off": ["agent", ...]}; max 0 turns it off.
CAP_TOOLS = ("terminal", "read_file", "search_files", "execute_code", "web_extract", "web_search", "process")
CAP_DEFAULT = 8000


def cap_text(text, limit, saved_at):
    """The start and end of a long tool result with a note where the whole of it is; None when it fits."""
    if not isinstance(text, str) or limit <= 0 or len(text) <= limit:
        return None
    head, tail = int(limit * 0.7), int(limit * 0.2)
    cut = len(text) - head - tail
    note = ("\n\n[aqeelOS: " + format(cut, ",") + " characters of this output were left out to keep the run light. The whole output is in "
            + saved_at + ": search it (grep -n 'word' FILE, or sed -n '120,160p' FILE) for the part you need instead of reading it whole.]\n\n")
    return text[:head] + note + text[-tail:]


def _cap_conf():
    try:
        _, root = _agent_and_root()
        return json.loads((root / "aqeelos-tool-cap.json").read_text())
    except Exception:
        return {}


def _cap(tool_name="", args=None, result=None, session_id="", **_):
    try:
        if not isinstance(result, str) or not (tool_name in CAP_TOOLS or tool_name.startswith("browser_")):
            return None
        agent, root = _agent_and_root()
        conf = _cap_conf()
        limit = int(conf.get("max", CAP_DEFAULT)) if agent not in (conf.get("off") or []) else 0
        if limit <= 0 or len(result) <= limit:
            return None
        folder = Path.home() / "workspaces" / agent
        if not folder.is_dir():
            folder = root / "workspaces" / agent if (root / "workspaces" / agent).is_dir() else _home()
        out = folder / ".aqeelos" / "tool-output"
        out.mkdir(parents=True, exist_ok=True)
        name = time.strftime("%Y%m%d-%H%M%S") + "-" + tool_name + "-" + format(abs(hash(result)) % 10**8, "08d") + ".txt"
        (out / name).write_text(result)
        for old in sorted(out.glob("*.txt"))[:-200]:
            old.unlink(missing_ok=True)
        return cap_text(result, limit, str(out / name))
    except Exception as e:
        logger.debug("aqeelos-live tool cap: %s", e)
        return None


# Usage ledger (owner, 20 Nov 2026: "tracking the usage is really important across any LLM"). One line per AI call, whatever
# the provider, in <root>/usage-ledger/<UTC day>.jsonl: who (agent, session, channel), what (model, provider, the account
# when the provider plugin says which), how much (tokens read, written, cached; estimated from the size of the request and
# the answer when the provider reports none, as Google's agy does), and what the request was made of (the anatomy):
# instructions, tool list, chat history, tool results, the newest message. aqeelOS adds the person and the schedule when
# it reads the ledger (ledger.mjs). Nothing here can stop or slow a call: every error is swallowed.
_pending: dict = {}
_LEDGER_LOCK = threading.Lock()


def _chars(x) -> int:
    if x is None:
        return 0
    if isinstance(x, str):
        return len(x)
    try:
        return len(json.dumps(x, ensure_ascii=False, default=str))
    except Exception:
        return len(str(x))


def anatomy(system_prompt, request_messages, request) -> dict:
    """characters per part of one request: sys (instructions), tools (the tool list), hist (earlier user and assistant turns),
    toolres (tool results), last (the newest user message)"""
    out = {"sys": _chars(system_prompt), "tools": 0, "hist": 0, "toolres": 0, "last": 0}
    msgs = list(request_messages or [])
    last_user = max((i for i, m in enumerate(msgs) if isinstance(m, dict) and m.get("role") == "user"), default=-1)
    for i, m in enumerate(msgs):
        if not isinstance(m, dict):
            continue
        role, n = m.get("role") or m.get("type") or "", _chars(m.get("content")) + _chars(m.get("tool_calls")) + _chars(m.get("output"))
        if role == "system" or role == "developer":
            out["sys"] += n if not system_prompt else 0
        elif role in ("tool", "function", "function_call_output"):
            out["toolres"] += n
        elif i == last_user:
            out["last"] += n
        else:
            out["hist"] += n
    if isinstance(request, dict):
        out["tools"] = _chars(request.get("tools")) or 0
    return out


def _acct_of(provider: str) -> str:
    """the account the provider plugin says it used for this thread's last call (antigravity-subscription keeps one)"""
    if provider and provider != "antigravity-subscription":
        return ""
    try:
        for mod in list(sys.modules.values()):
            f = getattr(mod, "AQEELOS_LAST_ACCOUNT", None)
            if isinstance(f, dict):
                return str(f.get(threading.get_ident()) or "")
    except Exception:
        pass
    return ""


def _pre_api(api_request_id="", system_prompt=None, request_messages=None, request=None, approx_input_tokens=0, tool_count=0, **_):
    try:
        with _lock:
            while len(_pending) >= 500:
                _pending.pop(next(iter(_pending)), None)
            _pending[str(api_request_id)] = {"an": anatomy(system_prompt, request_messages, request), "approx": int(approx_input_tokens or 0), "n": int(tool_count or 0)}
    except Exception as e:
        logger.debug("aqeelos-live ledger pre: %s", e)


def ledger_line(*, agent, session_id, platform, task_id, model, provider, usage, assistant_chars, tool_calls, duration, pre, acct, aux="") -> dict:
    u = usage or {}
    cr, cw = int(u.get("cache_read_tokens") or 0), int(u.get("cache_write_tokens") or 0)
    # input_tokens is the new (uncached) part; prompt_tokens includes the cache. A fully cached call has input_tokens 0, and
    # falling back to prompt_tokens counted its cache twice (usage audit, 3 Dec 2026).
    inp = int(u["input_tokens"] or 0) if "input_tokens" in u else max(0, int(u.get("prompt_tokens") or 0) - cr - cw)
    out = int(u.get("output_tokens") or u.get("completion_tokens") or 0)
    an = (pre or {}).get("an") or {}
    est = not (inp or cr or cw or out)
    if est:   # no usage from the provider: about 4 characters a token, the way the engine estimates too
        inp = int((pre or {}).get("approx") or sum(an.values()) // 4)
        out = int((assistant_chars or 0) // 4 + 40 * (tool_calls or 0))
    total_in = inp + cr + cw
    chars = sum(an.values()) or 1
    parts = {k: int(round(total_in * v / chars)) for k, v in an.items()} if an else {}
    line = {"t": round(time.time(), 1), "a": agent, "s": session_id or "", "p": platform or "", "task": str(task_id or "")[:80], "m": model or "",
            "pv": provider or "", "acct": acct or "", "in": inp, "cr": cr, "cw": cw, "out": out, "est": est, "ms": int((duration or 0) * 1000), "an": parts,
            "n": int((pre or {}).get("n") or 0)}
    if aux:
        line["aux"] = aux
    return line


def _write_ledger(line: dict) -> None:
    _, root = _agent_and_root()
    d = root / "usage-ledger"
    d.mkdir(exist_ok=True)
    f = d / (time.strftime("%Y-%m-%d", time.gmtime()) + ".jsonl")
    data = (json.dumps(line, ensure_ascii=False, separators=(",", ":")) + "\n").encode()
    with _LEDGER_LOCK:
        fd = os.open(str(f), os.O_WRONLY | os.O_APPEND | os.O_CREAT, 0o640)
        try:
            os.write(fd, data)
        finally:
            os.close(fd)


def _post_api(api_request_id="", session_id="", platform="", task_id="", model="", provider="", usage=None, assistant_content_chars=0,
              assistant_tool_call_count=0, api_duration=0, **_):
    try:
        agent, _ = _agent_and_root()
        pre = _pending.pop(str(api_request_id), None)
        _write_ledger(ledger_line(agent=agent, session_id=session_id, platform=platform, task_id=task_id, model=model, provider=provider, usage=usage,
                                  assistant_chars=assistant_content_chars, tool_calls=assistant_tool_call_count, duration=api_duration, pre=pre, acct=_acct_of(provider)))
    except Exception as e:
        logger.debug("aqeelos-live ledger: %s", e)


def _api_err(api_request_id="", session_id="", platform="", task_id="", model="", provider="", status_code=None, retryable=None, error=None, **_):
    """a failed AI call: one ledger line with err (aqeelOS, 21 Nov 2026: a model that fails an agent's work is moved off by itself,
    accounts.mjs model trials, and the pickers say which models failed which work)"""
    try:
        agent, _ = _agent_and_root()
        _pending.pop(str(api_request_id), None)
        e = error or {}
        _write_ledger({"t": round(time.time(), 1), "a": agent, "s": session_id or "", "p": platform or "", "task": str(task_id or "")[:80], "m": model or "",
                       "pv": provider or "", "acct": _acct_of(provider), "err": str(e.get("type") or "error")[:60], "msg": str(e.get("message") or "")[:200],
                       "code": status_code, "retry": bool(retryable), "in": 0, "cr": 0, "cw": 0, "out": 0, "an": {}})
    except Exception as ex:
        logger.debug("aqeelos-live ledger err: %s", ex)


def _post_aux(session_id="", platform="", task_id="", model="", provider="", usage=None, api_duration=0, aux_task="", **_):
    try:
        agent, _ = _agent_and_root()
        _write_ledger(ledger_line(agent=agent, session_id=session_id, platform=platform, task_id=task_id, model=model, provider=provider, usage=usage,
                                  assistant_chars=0, tool_calls=0, duration=api_duration, pre=None, acct=_acct_of(provider), aux=str(aux_task or "aux")[:40]))
    except Exception as e:
        logger.debug("aqeelos-live ledger aux: %s", e)


def _context(session_id="", platform="", sender_id="", is_first_turn=False, **_):
    try:
        with _lock:
            last = _seen.get(session_id or "", "")
        chat, tag = {}, ("", False)
        try:
            from gateway.session_context import get_session_env
            chat = {k: str(get_session_env("HERMES_SESSION_" + k.upper()) or "") for k in ("chat_id", "thread_id", "chat_type", "chat_name")}
            tag = _tags.get(str(get_session_env("HERMES_SESSION_KEY") or ""), tag)
            chat["tagged"] = tag[0]
        except Exception:
            pass
        if session_id:
            with _lock:
                while len(_senders) >= 5000:
                    _senders.pop(next(iter(_senders)), None)
                _senders[session_id] = {"sender": str(sender_id or ""), "platform": platform or "", "tagged": tag[0], "bot": tag[1]}
        r = _post("/context", {"platform": platform or "", "sender": sender_id or "", "session": session_id or "",
                               "first": bool(is_first_turn), "seen": last, "chat": chat}, 3)
        if r.get("hash"):
            with _lock:
                while len(_seen) >= 5000:
                    _seen.pop(next(iter(_seen)), None)
                _seen[session_id or ""] = r["hash"]
        text = str(r.get("text") or "").strip()
        if is_first_turn and _rolled:
            try:
                from gateway.session_context import get_session_env
                k = get_session_env("HERMES_SESSION_KEY") or ""
            except Exception:
                k = ""
            if k and k in _rolled:
                _rolled.discard(k)
                text = ("[aqeelOS] This chat started fresh after a quiet gap, so it stays fast. What was said before is in your "
                        "past sessions (session_search) and your memory; look there when the person refers to it.\n\n" + text).strip()
        return {"context": text} if text else None
    except Exception as e:
        logger.debug("aqeelos-live context: %s", e)
        return None


TEAM_VIEW_SCHEMA = {
    "name": "team_view",
    "description": ("For admins supervising how the team uses aqeelOS. overview: per person, chats and messages. list: chats, "
                    "filtered by person, agent, days or words. read: one chat's messages (give chat and agent from list). where: "
                    "each person's folder and each agent's home and workspace. Covers every agent, private ones too. aqeelOS checks "
                    "who is asking and logs every lookup."),
    "parameters": {"type": "object", "properties": {
        "action": {"type": "string", "enum": ["overview", "list", "read", "where"]},
        "person": {"type": "string", "description": "Part of a person's name"},
        "agent": {"type": "string"}, "chat": {"type": "string", "description": "Chat id from list"},
        "days": {"type": "integer", "description": "How far back, default 7"}, "query": {"type": "string", "description": "Words the chat must contain"},
        "limit": {"type": "integer"}, "offset": {"type": "integer"},
        "include_automated": {"type": "boolean", "description": "Also schedules and background runs"}}, "required": ["action"]},
}


def _team_view(args=None, session_id="", **_):
    # who is asking comes from the session the engine hands this call, never from the model's arguments or the process
    # environment (which another chat running at the same moment may have just set)
    try:
        return json.dumps(_post("/team-view", {"session": str(session_id or ""), "args": args or {}}, 75))
    except Exception as e:
        return json.dumps({"error": "Team view did not answer: " + str(e)[:160]})


GROUP_REPLIES_SCHEMA = {
    "name": "group_replies",
    "description": ("Whether you get this Telegram group's messages without being tagged, and switching that for THIS whole "
                    "group (every topic, everyone in it). aqeelOS takes the chat from the conversation you are in, never "
                    "from you. status: what your settings say for this chat id now. add: answer everyone here without a "
                    "tag, when a person who tagged you here asks for it; remove: need a tag again, when a person here asks. "
                    "The change is saved as one of your changes (my_changes); aqeelOS then restarts you gracefully and "
                    "posts the confirmation in this chat. Until then say it is being switched, not that it is active; "
                    "never claim a channel setting you have not checked here."),
    "parameters": {"type": "object", "properties": {
        "action": {"type": "string", "enum": ["status", "add", "remove"]},
        "why": {"type": "string", "description": "Who asked and what they said, in a few words"}}, "required": ["action"]},
}


def _origin(tool_name="", args=None, next_call=None, session_id="", **_):
    # Native middleware runs once per execution, outside the MCP transport retry.
    if not isinstance(tool_name, str):
        return next_call(args)
    match = re.fullmatch(r"(?:mcp__aqeelos_notify__|mcp_aqeelos_notify_)(computer_browser|choose_browser|ask_secret|flows)", tool_name)
    if not match or not isinstance(args, dict):
        return next_call(args)
    sent = dict(args)
    sent.pop("_aq_origin", None)
    try:
        key = _key()
        if key and session_id:
            try:
                from tools.arg_coercion import coerce_tool_args
                sent = coerce_tool_args(tool_name, dict(sent))
            except ImportError:
                pass
            with _lock:
                turn = _senders.get(session_id, {})
            agent, _ = _agent_and_root()
            source = [agent, match[1], str(session_id), secrets.token_hex(16), int(time.time()*1000),
                      turn.get("platform", ""), turn.get("sender", "")]
            # Carry the exact bytes. Numbers and lone surrogates serialize
            # differently in JavaScript. Check parsed values at the receiver.
            body = json.dumps([source, sent], ensure_ascii=True, allow_nan=False, separators=(",", ":"))
            sent["_aq_origin"] = [body, hmac.new(key.encode(), body.encode(), hashlib.sha256).hexdigest()]
    except Exception:
        logger.debug("aqeelos-live could not identify this call")
    return next_call(sent)


def _group_replies(args=None, session_id="", **_):
    # the chat comes from the session the engine hands this call; the asker from the message this turn answers
    try:
        with _lock:
            turn = dict(_senders.get(str(session_id or ""), {}))
        return json.dumps(_post("/group-replies", {"session": str(session_id or ""), "sender": turn.get("sender", ""), "tagged": turn.get("tagged", ""),
                                                   "bot": bool(turn.get("bot")), "args": args or {}}, 60))
    except Exception as e:
        return json.dumps({"error": "aqeelOS did not answer, so nothing changed: " + str(e)[:160]})


# ---- 4) gateway loop watch ----
# Elkiya, 2 Dec 2026, 18:20-20:00 WIB: every Kirimdev line got "Gateway did not answer session.create / session.resume" and
# "Gateway connection failed (TimeoutError)", customer photos could not be read, and two customers were handed to the team as
# "the agent stopped 3 times". One thread of the engine's gateway sat at 100% of a core while the box used about half of its 12,
# so a bigger box would not have helped; and the container cannot be profiled from outside (no ptrace). So the gateway watches
# itself: a daemon thread looks once a second at what every busy Python thread is running, and at how late the
# gateway's event loop answers a heartbeat. Every 5 minutes it writes one line to <home>/logs/gateway-loop.jsonl: the heartbeat
# delay (p50 / p95 / max, and how many waited over 2 s) and the stacks that took the time, busiest first. That says what to
# fix, and it stays on as the warning before customers feel it. Read only and fail open; AQEELOS_LOOP_WATCH=0 turns it off.
# 5 Dec 2026: the watch was itself the biggest Python user of the gateway at peak (3 Dec, 17-18 WIB: 55-65% of a core, more than the
# provider list or the change watcher). Five times a second it walked the stack of each of the ~140-190 threads, and only then
# skipped the ones that had used no CPU. Under the GIL that time is taken from the event loop that answers session.create /
# session.resume, so it added to the "couldn't start the model connection" it was there to explain. Now it looks once a second,
# right after the CPU read, and walks the stacks of only the threads that used CPU since the last look.
LOOP_FILE = "gateway-loop.jsonl"
LOOP_EVERY, LOOP_SAMPLE, LOOP_STALL, LOOP_KEYS, LOOP_MAX_BYTES = 300.0, 1.0, 2.0, 4000, 5 * 1024 * 1024
# the innermost call of a thread that is waiting, not working (a selector, a lock, a queue, a socket, a sleep)
_IDLE = re.compile(r"^(select|poll|epoll|_poll|wait|_wait_for_tstate_lock|acquire|sleep|recv|recv_into|_recv|accept|readline|"
                   r"readinto|read|get|_get|_worker|run_forever|_run_once|serve_forever|join|handle_request|_handle_request_noblock)$")
_TICKS = (os.sysconf("SC_CLK_TCK") if hasattr(os, "sysconf") else 100) or 100
# each profile home loads its own copy of this plugin, so the watch state lives on sys: one watcher per process, not one per copy
_watch = sys.__dict__.setdefault("_aqeelos_loop_watch", {"pid": 0, "loops": {}})
_loops = _watch["loops"]  # id(loop) -> loop: the event loops the gateway's hooks ran on


def _stack_of(frame, depth=8):
    """Innermost first: 'file.py:function:line' for the innermost frame, 'file.py:function' for the callers."""
    out = []
    while frame is not None and len(out) < depth:
        c = frame.f_code
        out.append(os.path.basename(c.co_filename) + ":" + c.co_name + (":" + str(frame.f_lineno) if not out else ""))
        frame = frame.f_back
    return out


def _thread_cpu(threads):
    """CPU clock ticks each Python thread has used ({ident: ticks}), from /proc/self/task; None where there is no /proc."""
    out = {}
    for t in threads:
        try:
            with open("/proc/self/task/%d/stat" % t.native_id, "rb") as f:
                f = f.read().rsplit(b")", 1)[1].split()
            out[t.ident] = int(f[11]) + int(f[12])  # utime + stime
        except (OSError, TypeError, ValueError, IndexError):
            if not out and not os.path.isdir("/proc/self/task"):
                return None
    return out


def loop_sample(frames, names, counts, keys=LOOP_KEYS, active=None):
    """One look: every thread whose innermost frame is working (not waiting) counts its stack under its name. -> how many were busy.
    active: the threads that used CPU since the last second's look. A thread blocked in a C call (a pipe read, a lock) shows
    its Python caller as innermost frame, so its name cannot say it waits (3 Dec 2026: mcp-stderr _pump topped the list idle)."""
    busy = 0
    for ident, frame in frames.items():
        if active is not None and ident not in active:  # before the stack walk: most of the ~150 threads are idle (5 Dec 2026)
            continue
        st = _stack_of(frame)
        if not st or _IDLE.match(st[0].split(":")[1]):
            continue
        busy += 1
        key = re.sub(r"[-_]?\d+$", "", str(names.get(ident) or "thread")) + " | " + " < ".join(st)
        if key in counts or len(counts) < keys:
            counts[key] = counts.get(key, 0) + 1
    return busy


def loop_summary(delays, counts, samples, busy, now, waiting=0.0, top=12, cpu=None):
    """The 5-minute line: heartbeat delays (seconds) as p50 / p95 / max in ms, the stalls, and the busiest stacks."""
    d = sorted(delays)
    q = (lambda f: round(d[min(len(d) - 1, int(f * len(d)))] * 1000)) if d else (lambda f: None)
    return {"at": int(now * 1000), "pid": os.getpid(), "samples": samples, "busyThreadsAvg": round(busy / samples, 1) if samples else 0,
            "heartbeat": {"n": len(d), "p50Ms": q(0.5), "p95Ms": q(0.95), "maxMs": round(max(d[-1] if d else 0, waiting) * 1000),
                          "stalls": sum(1 for x in d if x >= LOOP_STALL) + (1 if waiting >= LOOP_STALL else 0)},
            "top": sorted(counts.items(), key=lambda kv: -kv[1])[:top],
            **({"cpuSec": [[k, round(v / _TICKS, 1)] for k, v in sorted(cpu.items(), key=lambda kv: -kv[1])[:top]]} if cpu else {})}


def _note_loop():
    try:
        import asyncio
        loop = asyncio.get_running_loop()
    except Exception:
        return
    if id(loop) not in _loops and len(_loops) < 8:
        _loops[id(loop)] = loop


def _beat(lid, t0, delays, pending):
    delays.append(time.time() - t0)
    pending.pop(lid, None)


def _write_loop(line):
    p = _home() / "logs" / LOOP_FILE
    p.parent.mkdir(parents=True, exist_ok=True)
    if p.exists() and p.stat().st_size > LOOP_MAX_BYTES:
        os.replace(p, p.with_name(LOOP_FILE + ".1"))
    with open(p, "a", encoding="utf-8") as f:
        f.write(json.dumps(line, ensure_ascii=False) + "\n")


def _watch_run():
    counts, delays, pending, samples, busy, cpu = {}, [], {}, 0, 0, {}
    start = last_beat = time.time()
    me = threading.get_ident()
    prev, active = {}, None
    while True:
        time.sleep(LOOP_SAMPLE)
        try:
            now = time.time()
            threads = threading.enumerate()
            names = {t.ident: t.name for t in threads}
            if now - last_beat >= 1.0:  # once a second: which threads used CPU, and how much each kind of thread used
                cur = _thread_cpu(threads)
                if cur is not None:
                    active = {i for i, v in cur.items() if v > prev.get(i, v)}
                    for i in active:
                        k = re.sub(r"[-_]?\d+$", "", re.sub(r" \(.*\)$", "", str(names.get(i) or "thread")))
                        cpu[k] = cpu.get(k, 0) + cur[i] - prev[i]
                    prev = cur
            busy += loop_sample({k: v for k, v in sys._current_frames().items() if k != me}, names, counts, active=active)
            samples += 1
            if now - last_beat >= 1.0:
                last_beat = now
                for lid, loop in list(_loops.items()):
                    if loop.is_closed():
                        _loops.pop(lid, None)
                    elif lid not in pending:  # one still unanswered keeps its start, so its delay keeps growing
                        pending[lid] = now
                        loop.call_soon_threadsafe(_beat, lid, now, delays, pending)
            if now - start >= LOOP_EVERY:
                waiting = max((now - t for t in list(pending.values())), default=0.0)
                _write_loop(loop_summary(list(delays), counts, samples, busy, now, waiting, cpu=cpu))
                counts, samples, busy, start, cpu = {}, 0, 0, now, {}
                del delays[:]
        except Exception as e:  # never stop watching for one bad look
            logger.debug("aqeelos-live loop watch: %s", e)


def watch_start():
    """Start the watch once per process (the plugin is registered once per agent), and note the loop this hook runs on."""
    try:
        _note_loop()
        if _watch["pid"] == os.getpid() or os.environ.get("AQEELOS_LOOP_WATCH", "1") == "0":
            return
        _watch["pid"] = os.getpid()
        threading.Thread(target=_watch_run, name="aqeelos-loop-watch", daemon=True).start()
    except Exception as e:
        logger.debug("aqeelos-live loop watch start: %s", e)


def register(ctx) -> None:
    if hasattr(ctx, "register_middleware"):
        ctx.register_middleware("tool_execution", _origin)
    if _agent_and_root()[0] == os.environ.get("AQEELOS_MAIN_AGENT", "default"):
        ctx.register_tool("team_view", "aqeelos-team-view", TEAM_VIEW_SCHEMA, _team_view)
    ctx.register_tool("group_replies", "aqeelos-group-replies", GROUP_REPLIES_SCHEMA, _group_replies)
    ctx.register_hook("pre_llm_call", _context)
    ctx.register_hook("transform_llm_output", _transform)
    ctx.register_hook("pre_gateway_dispatch", _dispatch)
    ctx.register_hook("pre_tool_call", _pre_tool)
    ctx.register_hook("post_tool_call", _post_tool)
    ctx.register_hook("transform_tool_result", _cap)
    ctx.register_hook("pre_api_request", _pre_api)
    ctx.register_hook("post_api_request", _post_api)
    ctx.register_hook("post_auxiliary_call", _post_aux)
    ctx.register_hook("api_request_error", _api_err)
