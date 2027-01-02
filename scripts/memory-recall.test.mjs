// Runs the Python tests of the memory plugin (engine/aqeelos-memory): who may see which past chat, for every pair of reader and room.
// Then takes the rule out, one part at a time, and runs them again: they must fail, or they prove nothing. Run: node --test scripts/memory-recall.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import {execFile} from 'node:child_process';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
const f=path.join(path.dirname(fileURLToPath(import.meta.url)),'memory-recall.test.py'),PY=process.env.PYTHON||(process.platform==='win32'?'py':'python3');
const run=(broken,only='')=>new Promise(r=>execFile(PY,[f],{encoding:'utf8',maxBuffer:8e6,env:{...process.env,PYTHONDONTWRITEBYTECODE:'1',MEM_BREAK:broken,MEM_ONLY:only}},(e,out)=>r({failed:!!e,out:String(out)})));
test('nobody sees a chat that is not theirs, in search, in the note or in the notes about the owner',async()=>{const r=await run('');assert.equal(r.out.trim().split(/\r?\n/).pop(),'ok',r.out.slice(-3000))});
// each of these removes one lock; the named test has to notice
const LOCKS={rule:'test_every_reader_and_room',profile:'test_other_agents',offline:'test_a_failing_app_shows_less_never_more',note:'test_the_note_keeps_to_the_reader',owner:'test_owner_notes_stay_out',mask:'test_the_note_hides_secrets_and_copies',
 link:'test_an_agent_name_inside_a_link_opens_nothing',second:'test_an_agent_name_inside_a_link_opens_nothing',slack:'test_a_slack_group_conversation_is_no_private_chat',
 customer:'test_owner_notes_stay_out',away:'test_owner_notes_while_the_app_is_away',joined:'test_a_group_that_was_private_is_asked_again',
 awaygroup:'test_owner_notes_follow_who_is_there',kept:'test_owner_notes_follow_who_is_there',back:'test_owner_notes_follow_who_is_there',hourly:'test_owner_notes_follow_who_is_there',narrow:'test_owner_notes_stay_out',flows:'test_flows_answer_the_team_only'};
test('without a lock the tests fail',async()=>{const l=Object.entries(LOCKS),r=await Promise.all(l.map(([k,t])=>run(k,t)));
 l.forEach(([k,t],i)=>assert.ok(r[i].failed&&r[i].out.includes('FAIL '+t),k+' removed, but '+t+' did not fail: '+r[i].out.slice(-400)))});
