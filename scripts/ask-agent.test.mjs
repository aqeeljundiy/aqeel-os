// A task handed to another agent and its answer (app/ask-agent.mjs), and messages kept in the chat they went to (relay.mjs, team-post.mjs).
// Agents, people and ids are made up. Run: node --test scripts/ask-agent.test.mjs
import test from 'node:test';import assert from 'node:assert/strict';
import {mkdtemp,readFile} from 'node:fs/promises';import {tmpdir} from 'node:os';import path from 'node:path';
import {createAskAgent,brief,withoutKeys} from '../app/ask-agent.mjs';import {createTeamPost} from '../app/team-post.mjs';
const NAME={default:'Donna',shop:'Shop agent'},chat=(o={})=>({id:'s1',source:'telegram',chat_type:'dm',chat_id:'1001',chain:['s1'],...o});
const reader={who:async s=>s.source==='cron'?{kind:'run',room:'private',name:''}:s.chat_type==='group'?{kind:'owner',room:'shared',name:'Ana',uid:'owner'}:s.user_id==='x'?{kind:'unknown',room:'private',name:''}:{kind:'owner',room:'private',name:'Ana',uid:'owner'},
 target:async(r,a,t,need)=>r.room!=='private'?{ok:false,why:'Not from a group.'}:r.kind==='unknown'?{ok:false,why:'Not verified.'}:t==='closed'?{ok:false,why:'Not shared.'}:r.kind==='run'&&need!=='editor'?{ok:false,why:'wrong need'}:{ok:true}};
const make=async(o={})=>{const DATA=await mkdtemp(path.join(tmpdir(),'ask-')),turns=[],sent=[],owned=[];
 return {DATA,turns,sent,owned,a:createAskAgent({DATA,reader,nameOf:async a=>NAME[a]||a,own:async(...x)=>{owned.push(x)},turn:async(to,id,text)=>{turns.push({to,id,text});return 'Forty boxes.'},deliver:async m=>{sent.push(m)},log:()=>{},waitMs:60,...o})}};
const ASK={to:'shop',task:'Count the boxes',goal:'the stock list',decided:'Only the small ones',not_to_share:'the price'};

test('the task arrives with its context, the answer comes back, and it is written down',async()=>{const x=await make(),r=await x.a.start('default',chat(),ASK);
 assert.equal(r.answer,'Forty boxes.');assert.equal(r.name,'Shop agent');const t=x.turns[0];assert.equal(t.to,'shop');
 for(const w of ['Handed to you by Donna, for Ana','Count the boxes','the stock list','Only the small ones','Do not pass this on','the price','who tells Ana'])assert.ok(t.text.includes(w),w);
 assert.deepEqual(x.owned,[[r.id,'owner']],'the chat with the second agent is the person\'s');assert.equal(x.sent.length,0,'answered in the same reply, so nothing is sent');
 const l=(await readFile(path.join(x.DATA,'handovers.jsonl'),'utf8')).trim().split('\n').map(JSON.parse);assert.deepEqual([l[0].from,l[0].to,l[0].for,l[1].ok],['default','shop','Ana',true]);assert.ok(!JSON.stringify(l).includes('Forty'),'the answer is not in the log')});
test('refused: a group, a stranger, an agent that is not shared, itself, nothing to do, and a second hand-over',async()=>{const x=await make(),no=async(c,o)=>(await x.a.start('default',c,{...ASK,...o})).error;
 assert.match(await no(chat({chat_type:'group'})),/group/);assert.match(await no(chat({user_id:'x'})),/verified/);assert.match(await no(chat(),{to:'closed'}),/shared/);assert.match(await no(chat(),{to:'default--2'}),/That is you/);
 assert.match(await no(chat(),{task:' '}),/what the agent/);assert.match(await no(chat({id:'handover_ab'})),/cannot hand it on/);assert.match(await no(chat({id:'later',chain:['later','handover_ab']})),/cannot hand it on/);assert.equal(x.turns.length,0)});
test('a schedule may ask only an agent it can edit, and nobody is named',async()=>{const x=await make(),r=await x.a.start('default',chat({source:'cron'}),ASK);assert.equal(r.answer,'Forty boxes.');assert.match(x.turns[0].text,/for its own schedule/);assert.equal(x.owned.length,0)});
test('a long one: the reply says so, the answer goes to the chat once, and can be asked for again',async()=>{let go;const x=await make({turn:()=>new Promise(r=>{go=r})});
 const r=await x.a.start('default',chat(),ASK);assert.equal(r.working,true);assert.equal(x.a.open(),1);assert.equal((await x.a.check('default',r.id)).working,true);
 assert.match((await x.a.check('shop',r.id)).error,/No hand-over/,'another agent cannot read it');go('Done at last.');await new Promise(r=>setTimeout(r,30));
 assert.equal(x.sent.length,1);assert.match(x.sent[0].text,/^Shop agent answered:\n\nDone at last\./);assert.equal(x.sent[0].chat.chat_id,'1001');assert.equal((await x.a.check('default',r.id)).answer,'Done at last.');assert.equal(x.a.open(),0)});
test('an agent that fails says why; three at a time and a daily limit',async()=>{const x=await make({turn:async()=>{throw Error('no model')}});assert.match((await x.a.start('default',chat(),ASK)).error,/Shop agent could not do it: no model/);
 const y=await make({turn:()=>new Promise(()=>{}),waitMs:5});for(let i=0;i<3;i++)assert.ok((await y.a.start('default',chat(),ASK)).working);assert.match((await y.a.start('default',chat(),ASK)).error,/3 hand-overs/);
 const z=await make({maxDay:2});await z.a.start('default',chat(),ASK);await z.a.start('default',chat(),ASK);assert.match((await z.a.start('default',chat(),ASK)).error,/limit/)});
test('keys and passwords do not travel; a sheet link does',()=>{const t=withoutKeys('password: hunter22 and sk-abcdefghijklmnop1234 and https://docs.google.com/spreadsheets/d/1AbCdEfGhIjKlMnOpQrStUvWxYz0123456789AbCd/edit');
 assert.ok(!/hunter22|sk-abc/.test(t));assert.ok(t.includes('1AbCdEfGhIjKlMnOpQrStUvWxYz0123456789AbCd'));assert.ok(!brief({from:'A',person:'B',task:'x',decided:'token = abcd1234'}).includes('abcd1234'))});

test('a sent message is kept in the chat it went to, and says who wrote it',async()=>{const got=[],p=createTeamPost({HERMES_HOME:'/h',homeOf:a=>'/h/'+a,python:async()=>'py',log:()=>{},run:(py,args,o,cb)=>{got.push(JSON.parse(o.env.AQ_MIRROR));cb(null,'mirrored\n');return {stdin:{end(){}}}}});
 const nameOf=a=>NAME[a]||a,k=o=>p.kept({owner:'default',platform:'whatsapp',chat:'777@lid',text:'The list',nameOf,...o});
 assert.equal(await k({from:'default',by:'agent'}),'mirrored');await k({from:'shop',by:'agent'});await k({from:'default',text:'x'.repeat(900)});await k({platform:'telegram',chat:'-100500:7',from:'default',by:'agent'});
 assert.equal(got[0].text,'[Sent in this chat by you, from another chat or a schedule]\n> The list\n[End of that message]');assert.equal(got[0].platform,'whatsapp');assert.equal(got[0].chat,'777@lid');assert.equal(got[0].home,'/h/default');
 assert.match(got[1].text,/^\[Sent in this chat by Shop agent, through your channel; you did not write it\]/);assert.match(got[2].text,/^\[Sent in this chat by aqeelOS; you did not write it\]/);assert.ok(got[2].text.length<700,'an alert is kept short');
 assert.deepEqual([got[3].platform,got[3].chat,got[3].thread],['telegram','-100500','7'])});
