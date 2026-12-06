// engine-fixes-patch.mjs across engine versions (21 Nov 2026, AU-21): an edit falls back to its alts, a fix whose code moved
// applies only where its text still is (ifHas), and the newer engine's files get their own entries.
import test from 'node:test';
import assert from 'node:assert/strict';
import {FIXES,FILES,fixFile} from './engine-fixes-patch.mjs';
import {kirimPatch} from './kirim-signature-patch.mjs';
import {execFileSync} from 'node:child_process';

test('on the newer engine the audio fix only marks that upstream does it (its AUDIO means never transcribe)',()=>{
 const src='def f(event, index):\n    mtype, mime = 1, 2\n    if mtype in {MessageType.AUDIO, MessageType.DOCUMENT}:\n        return False\n    return mime.startswith("audio/") or (mtype == MessageType.VOICE and mime in {"", "application/octet-stream"})\n';
 const r=fixFile('gateway/run.py',src);
 assert.ok(r.applied.some(n=>/transcribed like voice notes/.test(n)),JSON.stringify(r));
 assert.match(r.out,/aqeelos:audio-stt: upstream \(v0\.23\.3\)/);assert.match(r.out,/if mtype in \{MessageType\.AUDIO, MessageType\.DOCUMENT\}:\n        return False/,'upstream\'s rule stands');
 assert.equal(fixFile('gateway/run.py',r.out).out,null,'a second run changes nothing');
});

test('the older engine still gets the original edit',()=>{
 const src='    if message_type in {MessageType.AUDIO, MessageType.DOCUMENT}:\n        return False\n    return message_type == MessageType.VOICE or _event_media_type_at(event, index).startswith("audio/")\n';
 const r=fixFile('gateway/run.py',src);assert.match(r.out,/_aq_mt = _event_media_type_at\(event, index\)/);
});

test('a fix whose code moved is skipped quietly where it is gone, and applied in its new file',()=>{
 assert.ok(FILES.includes('persistence/sqlite/_holder.py')&&FILES.includes('agent/credential_pool_selection.py'));
 assert.deepEqual(fixFile('hermes_state.py','# the store moved to persistence\n').errors,[]);
 const holder='        if self._db_replaced or self._db_file_was_replaced():\n            self._db_replaced = True\n            self._disable_close_time_checkpoint()\n            logger.error(_STATE_DB_REPLACED_MSG)\n            raise StateDbReplacedError(_STATE_DB_REPLACED_MSG)\n';
 assert.match(fixFile('persistence/sqlite/_holder.py',holder).out,/aqeelos:replaced-db-log-once/);
 const sel='    def _strategy_pick(self, available: list[PooledCredential]) -> PooledCredential:\n        from agent.credential_pool import STRATEGY_LEAST_USED, STRATEGY_RANDOM\n        return available[0]\n';
 assert.match(fixFile('agent/credential_pool_selection.py',sel).out,/_pref = next\(.*\n        if _pref is not None:\n            return _pref\n/);
});

test('the pool fix is made once on the older engine (one entry, not two)',()=>{
 const src='    return strategy if strategy in SUPPORTED_POOL_STRATEGIES else STRATEGY_FILL_FIRST\n\nx\n        self._strategy = get_pool_strategy(provider)\n\n        if self._strategy == STRATEGY_RANDOM:\n';
 const r=fixFile('agent/credential_pool.py',src);assert.equal(r.errors.length,0,r.errors.join());
 assert.equal(r.out.split('def get_pool_prefer').length,2);assert.equal(r.out.split('self._prefer = get_pool_prefer').length,2);
 assert.match(r.out,/elif self._strategy == STRATEGY_RANDOM:/);
});

test('a place found nowhere is reported, never patched halfway',()=>{
 // the file still holds the resolver (v0.22.5, v0.23.3) but not the fix's place
 const r=fixFile('hermes_cli/tools_config.py','import os\ndef _get_platform_tools(config, platform):\n    pass\n');assert.equal(r.out,null);assert.equal(r.errors.length,1);
});

test('v0.23.6: a fix whose module moved is made in the new file and skipped quietly in the shim; upstream\'s own fix skips ours',()=>{
 for(const f of ['tools/mcp/oauth.py','tools/toolsets.py','tools/mcp/errors.py','terminal_backends/file_sync.py','tools/mcp/transport.py'])assert.ok(FILES.includes(f),f);
 assert.deepEqual(fixFile('hermes_cli/tools_config.py','"""Shim: the resolver moved to tools.toolsets."""\nfrom tools.toolsets import *\n').errors,[]);
 assert.deepEqual(fixFile('tools/mcp_oauth.py','from tools.mcp.oauth import *\n').errors,[]);
 const owner=n=>n.startsWith('a schedule run accepts the owner store');
 assert.ok(!fixFile('cron/scheduler.py','            if not persistence.serves_same_store(db, owner[0].db):\n').errors.some(owner),'upstream compares the store itself');
 assert.ok(fixFile('cron/scheduler.py','def tick():\n    pass\n').errors.some(owner),'neither the old check nor upstream\'s: still a misfit');
});

test('the webhook route list fits both engines, and the signature check needs no engine helper',()=>{
 const old='        from hermes_constants import get_hermes_home\n        subs_path = get_hermes_home() / _DYNAMIC_ROUTES_FILENAME\n';
 const neu='        from hermes_constants import get_hermes_home\n        from utils import file_cache_version\n        subs_path = get_hermes_home() / _DYNAMIC_ROUTES_FILENAME\n';
 for(const s of [old,neu]){const r=kirimPatch(s);assert.ok(r.applied.includes('webhook routes for agents'),JSON.stringify(r.errors));assert.match(r.out,/get_routing_process_hermes_home\(\) \/ _DYNAMIC_ROUTES_FILENAME/)}
 assert.match(kirimPatch(neu).out,/from utils import file_cache_version/);
});

test('every fix entry names its file and tag',()=>{for(const f of FIXES){assert.ok(f.tag&&f.file&&f.edits.length,f.name)}});

test('an engine with the older text of a fix gets the newer one in place, so it matches a clean engine plus the steps',async()=>{
 const {UPGRADES}=await import('./engine-fixes-patch.mjs');
 const old='import os\n_AQ_HELD_DIR = os.path.join(os.path.expanduser("~"), ".hermes", "aqeelos-held-inbound")\n_AQ_HELD_MAX_AGE = 1\n    return os.path.join(_AQ_HELD_DIR, "%s-%s.pickle-lines" % (plat, key))\n        os.makedirs(_AQ_HELD_DIR, mode=0o700, exist_ok=True)\n# aqeelos:hold-inbound-during-restart\n';
 const r=fixFile('gateway/platforms/base.py',old);assert.ok(r.out&&!r.out.includes('_AQ_HELD_DIR'),r.out);assert.match(r.out,/def _aq_held_dir\(\)/);
 assert.equal(fixFile('gateway/platforms/base.py',r.out).out,null,'a second run changes nothing');assert.ok(UPGRADES.length>=3);
 const k=kirimPatch('        matched = _hmac_str_equal(sig, expected) or matched\n# aqeelos:kirim-signature aqeelos:webhook-routes-home\n');
 assert.match(k.out||'',/hmac\.compare_digest\(sig\.encode\(\), expected\.encode\(\)\)/);
});

test('a schedule cleanup over its time limit logs the stuck stack, once, on both engines',()=>{
 const src='    worker.start()\n    if not done.wait(timeout):\n        logger.error(\n            "Job \'%s\': %s exceeded %.1fs; abandoning cleanup so future runs remain dispatchable",\n            job_id,\n            label,\n            timeout)\n        return False\n    if error:\n';
 const r=fixFile('cron/scheduler.py',src);assert.ok(r.applied.some(n=>/logs where it is stuck/.test(n)),JSON.stringify(r.errors));
 assert.match(r.out,/sys\._current_frames\(\)\.get\(worker\.ident\)/);assert.match(r.out,/aqeelos-cleanup-stack/);
 assert.equal(fixFile('cron/scheduler.py',r.out).out,null,'a second run changes nothing');
});

test('a dashboard action drops a proxy on this box but keeps a real one, on both engines',()=>{
 const src='    # dashboard profile\'s credentials; see _profile_action_environment (also drops _HERMES_GATEWAY).\n    action_env = _profile_action_environment(subcommand, env_overrides)\n\n    def _popen(**detach: Any) -> subprocess.Popen:\n';
 const r=fixFile('hermes_cli/web_server_gateway.py',src);assert.ok(r.applied.some(n=>/plugin proxy/.test(n)),JSON.stringify(r.errors));
 assert.match(r.out,/aqeelos:action-env-no-loopback-proxy/);assert.equal(fixFile('hermes_cli/web_server_gateway.py',r.out).out,null,'a second run changes nothing');
 const body=r.out.split('\n').filter(l=>/^    (for _aq_key|    _aq_val|    if any|        action_env\.pop)/.test(l)).map(l=>l.slice(4)).join('\n');
 const py=`action_env={"HTTPS_PROXY":"http://127.0.0.1:45613","https_proxy":"http://127.0.0.1:45613","HTTP_PROXY":"http://proxy.corp:3128","SSL_CERT_FILE":"/x"}\n${body}\nprint(sorted(action_env))`;
 const out=execFileSync('python3',['-c',py],{encoding:'utf8'}).trim();assert.equal(out,"['HTTP_PROXY', 'SSL_CERT_FILE']");
});

// 1 Dec 2026: n8n and Airtable (tool servers over HTTP) went through billion-context's proxy on 127.0.0.1 and got 502s
test('a tool server never rides a proxy on this box, but still uses a real one; engines without the helper are skipped',()=>{
 const src='import os, urllib.parse, urllib.request\ndef is_loopback_host(h): return h in ("127.0.0.1", "localhost")\ndef should_bypass_proxy(u): return False\n'+
  'def _mcp_proxy_mounts(httpx_mod, url, ssl_verify, client_cert, server_name):\n    """doc"""\n    host = urllib.parse.urlsplit(url).hostname or ""\n    if not host or is_loopback_host(host) or should_bypass_proxy(url) or urllib.request.proxy_bypass(host):\n        return None\n    return {"https://": "proxied"}\n';
 const r=fixFile('tools/mcp_tool_transport.py',src);assert.ok(r.applied.some(n=>/plugin proxy on this box/.test(n)),JSON.stringify(r.errors));
 assert.match(r.out,/aqeelos:mcp-no-loopback-proxy/);assert.equal(fixFile('tools/mcp_tool_transport.py',r.out).out,null,'a second run changes nothing');
 const run=env=>execFileSync('python3',['-c',r.out+'\nprint(_mcp_proxy_mounts(None, "https://n8n.example.com/mcp", True, None, "n8n"))'],{encoding:'utf8',env:{PATH:process.env.PATH,...env}}).trim();
 assert.equal(run({HTTPS_PROXY:'http://127.0.0.1:48197'}),'None','the plugin proxy is not mounted');
 assert.equal(run({https_proxy:'http://localhost:48197'}),'None');
 assert.equal(run({HTTPS_PROXY:'http://proxy.corp:3128'}),"{'https://': 'proxied'}",'a real proxy still applies');
 assert.equal(run({}),"{'https://': 'proxied'}",'nothing set: as before');
 assert.deepEqual(fixFile('tools/mcp_tool_transport.py','def other():\n    pass\n'),{out:null,applied:[],errors:[]},'an engine without the helper is left alone, no warning');
});

test('a plugin turn-abort message interrupts the batch and breaks out of the tool loop with a plain reply',()=>{
 const te='def _pre_tool_block(agent, ref: _ToolCallRef):\n    """Run ``pre_tool_call`` plugin hooks; returns ``(block_message, final_args)`` with any\n    hook-modified args applied. Hook failures never block."""\n    try:\n        from hermes_cli.plugins import _dispatch_pre_tool_call_hooks\n\n        block_msg, modified_args = _dispatch_pre_tool_call_hooks(\n            ref.name,\n            ref.args,\n            **tool_hook_ids(agent, ref.task_id, ref.call_id),\n            middleware_trace=list(ref.trace),\n        )\n        return block_msg, (ref.args if modified_args is None else modified_args)\n    except Exception:\n        return None, ref.args\n';
 const r1=fixFile('agent/tool_executor.py',te);
 assert.equal(r1.errors.length,0,r1.errors.join());
 assert.match(r1.out,/_AQ_PLUGIN_TURN_HALT = True/);assert.match(r1.out,/agent\._aq_turn_halt = /);assert.match(r1.out,/request_hard_interrupt/);
 assert.equal(fixFile('agent/tool_executor.py',r1.out).out,null,'a second run on tool_executor changes nothing');

 const tr='def run_tool_round(agent, messages, _verdict):\n    if agent._tool_guardrail_halt_decision is not None:\n        return _verdict("break")\n    return _verdict("continue")\n';
 const r2=fixFile('agent/turn_tool_round.py',tr);
 assert.equal(r2.errors.length,0,r2.errors.join());
 assert.match(r2.out,/aqeelos:plugin-turn-halt/);assert.match(r2.out,/pop_turn_abort/);assert.match(r2.out,/_turn_exit_reason = "aqeelos_turn_abort"/);
 assert.equal(fixFile('agent/turn_tool_round.py',r2.out).out,null,'a second run on turn_tool_round changes nothing');

 const py=`import sys, types, json
from contextlib import suppress
class _ToolCallRef: pass
def tool_hook_ids(a, t, c): return {}
interrupted = []
ic = types.ModuleType("agent.interrupt_compat")
ic.request_hard_interrupt = lambda a, m, tool_reason=None: interrupted.append((m, tool_reason))
pl = types.ModuleType("hermes_cli.plugins")
pl._dispatch_pre_tool_call_hooks = lambda *a, **k: ("[aqeelOS turn abort] Please ask me again.", None)
sys.modules.update({"agent": types.ModuleType("agent"), "agent.interrupt_compat": ic, "hermes_cli": types.ModuleType("hermes_cli"), "hermes_cli.plugins": pl})
ns = {"_ToolCallRef": _ToolCallRef, "tool_hook_ids": tool_hook_ids}
exec(${JSON.stringify(r1.out)}, ns)
agent = types.SimpleNamespace(_current_turn_id="t1", session_id="s1", _tool_guardrail_halt_decision=None, stream_delta_callback=None, _safe_print=lambda *a: None, clear_interrupt=lambda: interrupted.append(("cleared", None)))
ref = types.SimpleNamespace(name="terminal", args={}, task_id="k", call_id="c", trace=[])
bm, _ = ns["_pre_tool_block"](agent, ref)
msgs = []
ns2 = {"suppress": suppress, "append_message": lambda m, x: m.append(x)}
exec(${JSON.stringify(r2.out)}, ns2)
verdict = ns2["run_tool_round"](agent, msgs, lambda a: a)
# also works via pop_turn_abort when refusals happened before pre_tool_call ran
pop_mod = types.ModuleType("aq_test_pop_abort")
pending = {("s2", "t2"): "Stopped via post_tool. Ask me again."}
pop_mod.pop_turn_abort = lambda s, t: pending.pop((s, t), None)
sys.modules["aq_test_pop_abort"] = pop_mod
agent2 = types.SimpleNamespace(_current_turn_id="t2", session_id="s2", _tool_guardrail_halt_decision=None, stream_delta_callback=None, _safe_print=lambda *a: None, clear_interrupt=lambda: None)
msgs2 = []
verdict2 = ns2["run_tool_round"](agent2, msgs2, lambda a: a)
verdict3 = ns2["run_tool_round"](agent2, msgs2, lambda a: a)
print(json.dumps([ns["_AQ_PLUGIN_TURN_HALT"], bm.startswith("[aqeelOS turn abort]"), interrupted, verdict, msgs, verdict2, msgs2, verdict3]))`;
 const out=JSON.parse(execFileSync('python3',['-I','-c',py],{encoding:'utf8'}));
 assert.deepEqual(out,[true,true,[['Stop requested','aqeelos turn abort'],['cleared',null]],'break',[{role:'assistant',content:'Please ask me again.'}],'break',[{role:'assistant',content:'Stopped via post_tool. Ask me again.'}],'continue']);
});

test('chat turns get a sane API-call cap while CLI, cron, rooms and explicit policies keep their own budget',()=>{
 const src='def resolve(room, policy, platform_key, ctx, max_iterations):\n        from gateway.hosted_room_execution_policy import current_room_execution_policy\n        room = current_room_execution_policy()\n        if room is not None:\n            max_iterations = room.max_iterations\n            ctx.enabled_toolsets = list(room.enabled_toolsets)\n        return max_iterations\n';
 const r=fixFile('gateway/run_turn_runner.py',src);
 assert.ok(r.applied.some(n=>/sane cap/.test(n)),JSON.stringify(r.errors));
 assert.match(r.out,/aqeelos:chat-turn-cap/);
 assert.equal(fixFile('gateway/run_turn_runner.py',r.out).out,null,'a second run changes nothing');
 const py=`import os, sys, types, json
hr = types.ModuleType("gateway.hosted_room_execution_policy")
cur_room = [None]
hr.current_room_execution_policy = lambda: cur_room[0]
sys.modules.update({"gateway": types.ModuleType("gateway"), "gateway.hosted_room_execution_policy": hr})
ns = {}
exec(${JSON.stringify(r.out)}, ns)
f = ns["resolve"]
ctx = types.SimpleNamespace(user_config={})
os.environ.pop("AQEELOS_CHAT_MAX_TURNS", None)
a = f(None, None, "telegram", ctx, 500)
b = f(None, None, "telegram", ctx, 20)
c = f(None, None, "cli", ctx, 500)
d = f(None, None, "cron", ctx, 500)
e = f(None, types.SimpleNamespace(max_turns=200), "telegram", ctx, 200)
g = f(None, None, "whatsapp", types.SimpleNamespace(user_config={"extra": {"chat_max_turns": 25}}), 500)
os.environ["AQEELOS_CHAT_MAX_TURNS"] = "0"
h = f(None, None, "telegram", ctx, 500)
os.environ["AQEELOS_CHAT_MAX_TURNS"] = "30"
k = f(None, None, "slack", ctx, 500)
print(json.dumps([a, b, c, d, e, g, h, k]))`;
 const out=JSON.parse(execFileSync('python3',['-I','-c',py],{encoding:'utf8'}));
 assert.deepEqual(out,[40,20,500,500,200,25,500,30]);
});
