import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=f=>readFileSync(new URL('../app/v3/pages/'+f,import.meta.url),'utf8');
test('backward Tab leaves the composer before suggestions and the phone exposes the permission name',()=>{
 const src=read('code-comp.js'),css=read('code.css');
 assert.match(src,/e\.key === 'Tab' && e\.shiftKey\)\) return;\s+if \(e\.key === 'Escape'/);
 assert.doesNotMatch(src,/setMode\(l\[/);
 const thread=read('code-thread.js');
 assert.match(thread,/p\.mode = limitedPermission\(p\.mode, comp\.mode\(\)\);\s+if \(redirect\(p\)\) \{ p\.how = 'queue'; delete p\.expectedRun; \}/);
 assert.match(thread,/needsAfter\(item, view && [^\n]+turnMode\(msgs\(\), view\), comp\.mode\(\)\)/);
 assert.match(css,/\.cn-comp \[data-c=perm\] \{ display: flex/);
 assert.match(css,/\[data-c=perm\]\) > span:not\(\.chl\) \{ display: block/);
});

import {decisions,fullReview} from '../app/v3/pages/code-thread.js';
test('pending decisions survive a truncated event history, duplicate keys on different runs and a stopped question',()=>{
 const ask={runId:'one',type:'question',key:3,status:'pending'},approval={key:3,status:'failed',decision:'decline',type:'approval'};
 const runs=[{id:'one',view:{pending:[ask]},events:new Map()},{id:'two',view:{pending:[approval]},events:new Map() }];
 assert.deepEqual([...decisions([{...ask,next:true}],runs).values()].map(v=>v.e),[{...ask,next:true},approval]);
 assert.deepEqual([...decisions([ask],[]).values()].map(v=>v.e),[ask]);
 runs[0].events.set(3,ask); runs[0].view.pending=[];
 assert.equal(decisions([],runs).size,1);
 delete runs[0].view.pending;assert.equal(decisions([],runs).size,2);
});
test('approval reads every part from zero and requires the final receipt from a capable helper',async()=>{
 const seen=[];
 assert.deepEqual(await fullReview(async offset=>{seen.push(offset);return offset?{text:'end',next:null,reviewToken:'proof'}:{text:'start',next:5}},true),{text:'startend',token:'proof'});
 assert.deepEqual(seen,[0,5]);
 for(const x of [{text:'partial',next:0},{text:'partial',next:300},{text:'end',next:null}])await assert.rejects(fullReview(async()=>x,true));
 assert.equal((await fullReview(async()=>({text:'complete',next:null}),false)).text,'complete');
});

import {correction,stoppingRun} from '../app/v3/pages/code-thread.js';
test('a managed correction goes to Now only on a steerable turn, with no attached files',()=>{
 const run={id:'first',canSteer:true,chatId:'chat',projectId:'project'},p={sendId:'sample',text:'correct',how:'steer',mode:'ask'};
 assert.deepEqual(correction(run,p),{id:'first',sendId:'sample',prompt:'correct'});
 for(const x of [correction(run,{...p,how:'queue'}),correction(run,{...p,attachments:[{id:'sample'}]}),correction({...run,canSteer:false},p)]){
  assert.equal(x.chatId,'chat'); assert.equal(x.after.prompt,'correct'); assert.equal(x.after.mode,'ask');
  assert.equal(x.after.key,'sample');assert.equal(x.after.sendId,'sample');
 }
});
test('stop stays pending until termination and an undelivered stop allows a second press',()=>{
 const view={state:'stopping'};assert.ok(stoppingRun({view}));assert.ok(stoppingRun({view:{state:'running'},stopping:true}));
 assert.ok(!stoppingRun({view,stopFailed:true}));assert.ok(!stoppingRun({view:{state:'stopped'}}));
});
test('note append takes the base from the same read and checks creation on missing files',()=>{
 const src=read('code-thread.js').split('async function note(t)')[1].split('async function resultsFolder')[0];
 assert.match(src,/expected = file\.revision/);assert.match(src,/expected !== null/);
 assert.match(src,/path: 'AGENTS.md', content: s, expected/);
});

import {replyVersions,includesMessage,hasNewer} from '../app/v3/pages/code-thread.js';
test('Review and file keep the whole answer in order, with the old single version as fallback',()=>{
 assert.deepEqual(replyVersions({versionIds:['a','b'],versionId:'b'}),['a','b']);
 assert.equal(replyVersions({versionIds:[],versionId:'last'}),'last');
 assert.equal(replyVersions({versionId:'only'}),'only');assert.equal(replyVersions(null),undefined);
});
test('search includes zero, counts absolute messages and distinguishes the final window',()=>{
 const x={from:0,to:400,total:950,messages:[{i:0},{i:1}]};
 assert.ok(includesMessage(x,0));assert.ok(hasNewer(x));
 assert.ok(!includesMessage({...x,from:200,messages:[{i:200}]},0));
 assert.ok(includesMessage({from:200,messages:[{}]},200));
 assert.ok(!hasNewer({...x,to:950}));assert.ok(!hasNewer({from:100,messages:[]}));
});

import {pushTitle} from '../app/v3/pages/code-git.js';
test('the push dialog names the reviewed branch and its own destination',()=>{
 assert.equal(pushTitle({branch:'menu',repo:'example/store',remote:'https://example.invalid/example/store'}),'Push menu to example/store');
 assert.equal(pushTitle({branch:'fix',remote:'/tmp/example/folder/'}),'Push fix to folder');
});
import {turnMode} from '../app/v3/pages/code-thread.js';
test('Now shows the permission of this turn even when a later message has a different one',()=>{
 const msgs=[{role:'user',turnId:'first',mode:'full'},{role:'user',turnId:'first',mode:'auto',steered:true},{role:'user',turnId:'next',mode:'plan'}];
 assert.equal(turnMode(msgs,{turnId:'first'}),'full');
 assert.equal(turnMode(msgs,{turnId:'elsewhere'}),undefined);
 assert.equal(turnMode(msgs,{}),'plan');
});

test('phone actions respect text selections, links, long presses and keyboard access',async()=>{
 const {messageTap}=await import('../app/v3/pages/chat-ui.js');
 assert.equal(messageTap(false,false,80),true);
 assert.equal(messageTap(true,false,80),false);
 assert.equal(messageTap(false,true,80),false);
 assert.equal(messageTap(false,false,700),false);
});
test('the next label appears only for a different running model or effort',async()=>{
 const {nextChoice}=await import('../app/v3/pages/code-comp.js');
 const m={provider:'aqeelos',id:'route::test'},v={provider:m.provider,model:m.id,effort:'medium'};
 assert.equal(nextChoice(null,m,'medium'),false);
 assert.equal(nextChoice(v,m,'medium'),false);
 assert.equal(nextChoice({...v,model:'',actualModel:'test'},{...m,id:'',isDefault:true},'medium'),false);
 assert.equal(nextChoice(v,m,'high'),true);
 assert.equal(nextChoice({...v,actualModel:'test'},m,'medium'),false);
 assert.equal(nextChoice({...v,actualModel:'other'},m,'medium'),true);
 assert.equal(nextChoice({...v,model:'other::test'},m,'medium'),true);
});
test('the send limit counts the entire instruction, including line comments',async()=>{
 const {instruction}=await import('../app/v3/pages/code-comp.js');
 const indented='    return result;\n';
 assert.equal(instruction(indented,[]),indented);
 assert.equal(instruction('a'.repeat(12000)+'\n',[]).length,12001);
 assert.equal(instruction('a'.repeat(12000),[]).length,12000);
 assert.equal(instruction('a'.repeat(11998),[{text:'z'}]).length,12001);
 assert.equal(instruction('',[{text:'a'},{text:'b'}]),'a\nb');
});
test('a recovered answer requires a press and carries exact text, a stale question can only be dismissed',async()=>{
 const {answerRequest,answerValues}=await import('../app/v3/pages/code-thread.js');
 assert.deepEqual(answerValues(['Grid'],'  '),['Grid']);
 assert.deepEqual(answerValues([],'  Rewritten answer  '),['  Rewritten answer  ']);
 const event={key:7,savedAnswers:{answer:['  Grid  ']}};
 assert.deepEqual(answerRequest('r',event,'resend'),{id:'r',question:7,answers:event.savedAnswers});
 assert.deepEqual(answerRequest('r',event,'answer',{answer:['List']}),{id:'r',question:7,answers:{answer:['List']}});
 event.changed=true;
 assert.equal(answerRequest('r',event,'resend'),null);
 assert.deepEqual(answerRequest('r',event,'dismiss'),{id:'r',question:7,dismiss:true});
});

test('editing requires an exact response, hidden approvals require the matching card and token',async()=>{
 const {exactText}=await import('../app/v3/pages/code-thread.js');
 const text='  Keep my spaces  ',card={type:'approval',key:7,hidden:true};
 assert.equal(exactText({text}).text,text);
 for(const response of [{},{text:'use [hidden]'},{text:'[hidden key]'}])assert.throws(()=>exactText(response));
 const exact={text,event:{...card,detail:text,hidden:false},reviewToken:'proof'};
 assert.equal(exactText(exact,card).reviewToken,'proof');
 for(const response of [{...exact,reviewToken:''},{...exact,event:card},{...exact,event:{...exact.event,key:8}}])assert.throws(()=>exactText(response,card));
 const question={...card,type:'question'};
 assert.equal(exactText({text,event:{...question,hidden:false}},question).text,text);
});

test('one action opens a refused phone message and a mask never offers Copy',async()=>{
 const {waitingActions}=await import('../app/v3/pages/code-thread.js');
 for(const hidden of [true,false]){
  const item={hidden,error:'This message may already have run.'};
  assert.deepEqual(waitingActions(item),[hidden?['show','Show']:['review','Review']]);
  assert.deepEqual(waitingActions({hidden}),[hidden?['show','Show']:['copy','Copy'],['x','Cancel']]);
 }
});
