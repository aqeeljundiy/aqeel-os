// A Code chat whose engine chat aqeelOS no longer has goes on in a new one, told what was said so far (28 Dec 2026: a chat begun on 15 Nov,
// when the main agent still did the runs with no agent picked, answered every message with "aqeelOS did not start the run (502)").
import test from 'node:test';import assert from 'node:assert/strict';
import {mkdtemp,mkdir,writeFile,rm} from 'node:fs/promises';import path from 'node:path';import os from 'node:os';import {Readable} from 'node:stream';
import {createWorkspaceAPI} from './workspace-api.mjs';
const sse=(...e)=>({body:Readable.from(e.map(x=>Buffer.from('event: '+x.type+'\ndata: '+JSON.stringify(x)+'\n\n')))});
const gone=()=>Object.assign(Error('aqeelOS no longer has the earlier part of this chat.'),{code:'chat_gone'});
async function turn(t,{answer,sessions}){
 const root=await mkdtemp(path.join(os.tmpdir(),'aq-gone-'));t.after(()=>rm(root,{recursive:true,force:true,maxRetries:5,retryDelay:100}).catch(()=>{}));
 const folder=path.join(root,'site');await mkdir(folder,{recursive:true});await mkdir(path.join(root,'data'),{recursive:true});await writeFile(path.join(folder,'index.html'),'<p>Hi</p>');
 const chat={id:'c1',title:'Hello',sessions,messages:[{role:'user',text:'Make the heading blue',time:1},{role:'assistant',agent:true,text:'The heading is blue now.',provider:'aqeelos',model:'default',time:2}]};
 await writeFile(path.join(root,'data','workspace.json'),JSON.stringify({projects:[{id:'p1',name:'Website',path:folder,chats:[chat],versions:[],settings:{}}]}));
 const calls=[];const aqeelos={freshAct:a=>a,noteAct(){},serve(){},autoUpdate(){},intros:async()=>[],agents:async()=>[],engine:async()=>({}),mcp:async()=>null,engineRun:async b=>{calls.push(b);return answer(b,calls.length)}};
 const api=await createWorkspaceAPI({aqeelos,claudeAccounts:null,root,platform:{},appUrl:()=>'http://127.0.0.1:4321',findExecutable:async()=>null,status:async()=>({ready:true}),execute:async()=>({}),parseResponse:x=>x,env:{},token:'t',accounts:{env:()=>({})}});
 const ask=async(method,p,body)=>{let out;const req=Object.assign(Readable.from(body?[Buffer.from(JSON.stringify(body))]:[]),{method,url:p,headers:{host:'127.0.0.1:4321','x-local-token':'t'},socket:{remoteAddress:'127.0.0.1'}});await api(req,{writeHead(){},end(){}},new URL(p,'http://127.0.0.1:4321'),(s,d)=>{out={s,d}});return out};
 const started=await ask('POST','/api/workspace/agent',{projectId:'p1',chatId:'c1',provider:'aqeelos',model:'',mode:'ask',prompt:'Test'});assert.equal(started.s,202,JSON.stringify(started.d));
 let run;for(let i=0;i<200;i++){run=(await ask('GET','/api/workspace/agent?id='+started.d.id)).d;if(!['running','waiting'].includes(run.state))break;await new Promise(r=>setTimeout(r,25))}
 const list=(await ask('GET','/api/workspace')).d.projects;return {run,calls,chat:list[0].chats.find(c=>c.id==='c1')}}

test('the turn goes on in a new engine chat, with the conversation so far',async t=>{
 const {run,calls,chat}=await turn(t,{sessions:{aqeelos:'|api_old'},answer:b=>{if(b.session)throw gone();return sse({type:'aqeelos.code',handle:'h',session:'api_new'},{type:'assistant.completed',content:'Here I am.'},{type:'run.completed'})}});
 assert.equal(run.state,'complete',run.error);assert.deepEqual(calls.map(c=>c.session),['api_old','']);
 assert.doesNotMatch(calls[0].message,/The heading is blue now/,'the engine chat knew it');assert.match(calls[1].message,/Make the heading blue[\s\S]*The heading is blue now[\s\S]*User request: Test/);
 assert.equal(chat.sessions.aqeelos,'|api_new','the next message goes on there');assert.equal(chat.messages.at(-1).text,'Here I am.');
 assert.ok(!chat.messages.some(m=>m.role==='error'));assert.ok(!run.events.some(e=>e.type==='error'))});
test('it is tried once: a new chat that also fails says so',async t=>{
 const {run,calls,chat}=await turn(t,{sessions:{aqeelos:'|api_old'},answer:()=>{throw gone()}});
 assert.equal(calls.length,2);assert.equal(run.state,'failed');assert.equal(chat.messages.at(-1).role,'error');assert.match(chat.messages.at(-1).text,/no longer has/)});
test('another fault is not taken for a missing chat, and its reason is shown',async t=>{
 const {run,calls,chat}=await turn(t,{sessions:{aqeelos:'|api_old'},answer:()=>{throw Error('The engine did not take the turn (500): busy')}});
 assert.equal(calls.length,1);assert.equal(run.state,'failed');assert.match(chat.messages.at(-1).text,/busy/);assert.equal(chat.sessions.aqeelos,'|api_old')});
