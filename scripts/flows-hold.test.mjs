// Runs the Python tests of a held message (engine/aqeelos-live), then takes out one lock at a time: the named test has to notice.
import test from 'node:test';
import assert from 'node:assert/strict';
import {execFile} from 'node:child_process';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
const f=path.join(path.dirname(fileURLToPath(import.meta.url)),'flows-hold.test.py'),PY=process.env.PYTHON||(process.platform==='win32'?'py':'python3');
const run=(broken,only='')=>new Promise(r=>execFile(PY,[f],{encoding:'utf8',env:{...process.env,PYTHONDONTWRITEBYTECODE:'1',HOLD_BREAK:broken,HOLD_ONLY:only}},(e,out,err)=>r({failed:!!e,out:String(out)+String(err)})));
test('a message held for a flow is the flow’s, or the agent answers it exactly once',async()=>{const r=await run('');assert.equal(r.failed,false,r.out.slice(-1500))});
const LOCKS={away:'test_everything_else_is_answered_by_the_agent_exactly_once',once:'test_everything_else_is_answered_by_the_agent_exactly_once',word:'test_everything_else_is_answered_by_the_agent_exactly_once',
 command:'test_what_never_waits',group:'test_what_never_waits',code:'test_what_never_waits',engine:'test_an_agent_without_such_a_flow_and_an_old_engine',
 slots:'test_a_full_house_and_a_lost_adapter',busy:'test_a_full_house_and_a_lost_adapter',free:'test_a_full_house_and_a_lost_adapter',
 park:'test_a_careful_flow_never_leaves_a_doubt_to_the_agent',again:'test_a_careful_flow_never_leaves_a_doubt_to_the_agent',crowd:'test_a_full_house_parks_what_a_careful_flow_has_to_see',day:'test_a_kept_message_that_is_a_day_old_is_for_a_person',told:'test_what_a_flow_writes_down_is_not_lost_while_aqeelos_is_away'};
test('without a lock the tests fail',async()=>{const l=Object.entries(LOCKS),r=await Promise.all(l.map(([k,t])=>run(k,t)));
 l.forEach(([k,t],i)=>assert.ok(r[i].failed&&r[i].out.includes('FAIL '+t),k+' removed, but '+t+' did not fail: '+r[i].out.slice(-400)))});
