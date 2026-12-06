import assert from 'node:assert/strict';import {mkdtempSync,mkdirSync,writeFileSync,readFileSync} from 'node:fs';import {tmpdir} from 'node:os';import path from 'node:path';
import {src as sourceOf} from './lib/source.mjs';
// restart loop: a deleted agent whose folder lingers is not an agent, so agent defaults never retry (and restart) for it
const H=mkdtempSync(path.join(tmpdir(),'ad-'));process.env.HERMES_HOME=H;
for(const a of ['live','gone']){mkdirSync(path.join(H,'profiles',a),{recursive:true});writeFileSync(path.join(H,'profiles',a,'config.yaml'),'model: {}\n')}
mkdirSync(path.join(H,'profiles','.deleted'));writeFileSync(path.join(H,'profiles','.deleted','gone'),'deleted');
const ops=await import('../app/agentops.mjs');
assert.equal(await ops.isAgent('gone'),false,'tombstoned agent is not an agent');
assert.equal(await ops.isAgent('live'),true);
const names=await ops.agentNames();assert.ok(names.includes('live')&&!names.includes('gone'),'agentNames skips tombstoned: '+names);
// ensure() counts only writes that succeeded: a refused write cannot make every pass report changes again
const src=readFileSync(new URL('../app/agent-defaults.mjs',import.meta.url),'utf8');
assert.ok(/if\(r\?\.ok!==false\)done\.push\(k\)/.test(src)&&/return done\.length/.test(src),'ensure returns written count');
// hold accepts ms, digit string and ISO
const {holdActive}=await import('../app/alert-quiet.mjs');const now=Date.now();
assert.equal(holdActive({until:now+6e4},now),true);assert.equal(holdActive({until:String(now+6e4)},now),true);
assert.equal(holdActive({until:new Date(now+6e4).toISOString()},now),true);assert.equal(holdActive({until:new Date(now-6e4).toISOString()},now),false);
assert.equal(holdActive({until:'garbage'},now),false);
// 6-7 Nov 2026: each deploy check's throwaway agent restarted every agent. Test agents get the defaults, but their
// writes never count toward a restart, in the new-agent tick, the 10-minute pass, the plugin install and the tool lists
assert.ok(/if\(!await isTest\(a\)\.catch\(\(\)=>false\)\)n\+=k;seen\.add/.test(src),'tick skips test agents for restarts');
assert.ok(src.includes("if(!await isTest(a).catch(()=>false))n+=k}return n}"),'all() skips test agents for restarts');
const srv=sourceOf('app/server.mjs');
assert.ok(srv.includes('createAgentDefaults({DATA,isTest:a=>isTestAgent(a),'),'server passes the test-agent list');
assert.ok(/agentLive\.install\(\)\.then\(async c0=>\{const c=\[\];for\(const a of c0\)if\(!await isTestAgent/.test(srv),'plugin install ignores test agents');
assert.ok(/async function toolSigs\(\)\{const out=\{\};for\(const a of await agentLive\.homes\(\)\)\{if\(await isTestAgent\(a\)/.test(srv),'tool lists ignore test agents');
assert.ok(srv.includes("restart:why=>{if(/^n8n connected for /.test(why)&&testAgentShown(why))return;"),'n8n setup for a test agent restarts nothing');
// EN-13 (owner, 19 Nov 2026): a second message waits its turn (busy_input_mode queue), set once per agent so a later change sticks
assert.ok(src.includes("if(!once[a]?.queue){if(String(pick(c,'display.busy_input_mode')??'')!=='queue')changes.push(['display.busy_input_mode','queue']);"),'messages queue by default, once');
// 1 Dec 2026: lower excessive max_turns / delegation.max_iterations caps once per agent; values raised later stay
assert.ok(src.includes("if(!once[a]?.turnCap){")&&src.includes("changes.push(['agent.max_turns','80'])")&&src.includes("changes.push(['delegation.max_iterations','80'])"),'excessive max_turns caps lowered once per agent');
console.log('agent-defaults-idempotent ok');
// 4 Dec 2026: several bubbles that finish one thought get one reply: the burst window (4 s after each bubble, at most 15 s) is
// set once per agent, and a value a person set stays
{const {BURST,burstChanges}=await import('../app/agent-defaults.mjs');
 assert.deepEqual(burstChanges({}),BURST,'a new agent gets the burst window');
 assert.deepEqual(BURST,[['display.busy_text_debounce_seconds','4'],['display.busy_text_hard_cap_seconds','15']]);
 assert.ok(Number(BURST[0][1])>0.35,'longer than the engine default, which is what switches the idle-chat hold on (text-burst patch)');
 assert.deepEqual(burstChanges({display:{busy_text_debounce_seconds:2,busy_text_hard_cap_seconds:8}}),[],'a person\'s values stay');
 assert.ok(src.includes("if(!once[a]?.burst){changes.push(...burstChanges(c));"),'set once per agent');
 console.log('agent-defaults burst ok')}
