// node --test scripts/automation-guard-dead-tool.test.mjs — a web tool server whose site is gone is a question, never removed by
// itself (6 Dec 2026, owner: "make it ask before removing dead tool servers"; Elkiya Creative's two servers on the deleted Penpot
// site alerted "the automatic fix did not work" every 6 hours). The guard runs against a fake engine dashboard.
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,writeFile,readdir} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {createAutomationGuard,SITE_GONE,deadQuestion,hostOf} from '../app/automation-guard.mjs';

test('which Test answers mean the site is gone: Not Found, 404, a name that no longer exists; not a busy or broken server',()=>{
 for(const w of ['MCPError: Not Found','HTTP 404','getaddrinfo ENOTFOUND design.elkiyagroup.com','[Errno -2] Name or service not known'])assert.match(w,SITE_GONE,w);
 for(const w of ['MCPError: Connection closed','HTTP 502 Bad Gateway','no answer within 15 s','getaddrinfo EAI_AGAIN x.com','unauthorized'])assert.doesNotMatch(w,SITE_GONE,w);
 assert.equal(hostOf('https://design.elkiyagroup.com/mcp/stream?userToken=x'),'design.elkiyagroup.com')});

test('the question names the agent, the server and only the site (never the token in its address); Remove is recommended, Keep is there',()=>{
 const q=deadQuestion({agentName:'Elkiya Creative',name:'elkiya-design',url:'https://design.elkiyagroup.com/mcp/stream?userToken=SECRET',why:'MCPError: Not Found'});
 assert.match(q.question,/^Elkiya Creative’s tool server "elkiya-design" points at design\.elkiyagroup\.com, which is gone \(Not Found\)\. Remove it from Elkiya Creative\?$/);
 assert.doesNotMatch(JSON.stringify(q),/SECRET/);assert.equal(q.allowOther,false);
 assert.deepEqual(q.options.map(o=>[o.label,!!o.recommended]),[['Remove it',true],['Keep it',false]]);assert.ok(q.options.every(o=>o.effect))});

async function rig(url='https://design.gone.example/mcp?token=SECRET',store=null){const d=await mkdtemp(path.join(tmpdir(),'dead-tool-'));
 const home=path.join(d,'profiles','a');await mkdir(home,{recursive:true});await writeFile(path.join(home,'config.yaml'),'mcp_servers:\n  pen:\n    url: x\n');
 const st={cfg:{mcp_servers:{pen:{url},ok:{url:'https://fine.example/mcp'}}},calls:[],asked:[],unasked:[],sent:[]};
 const dash=async(m,p)=>{st.calls.push(m+' '+p);if(m==='POST'&&/\/test/.test(p))return {ok:true,status:200,j:{ok:false,error:'MCPError: Not Found'}};
  if(m==='DELETE'){delete st.cfg.mcp_servers.pen;return {ok:true,status:200,j:{}}}return {ok:true,status:200,j:{}}};
 const g=createAutomationGuard({DATA:d,HERMES_HOME:d,LIVE:true,listAgents:async()=>['a'],readConfig:async()=>st.cfg,withAgent:async(a,fn)=>fn(),setKey:async()=>({ok:true}),dash,
  nameOf:()=>'Elkiya Creative',tell:async(t,o)=>{st.sent.push([t,o])},...(store?{questions:()=>store}:{ask:async(o,q)=>{st.asked.push([o,q])},unask:async(a,s)=>{st.unasked.push(a+'|'+s)}})});
 return {g,st,home}}
const deletes=st=>st.calls.filter(c=>c.startsWith('DELETE')).length;

test('a gone site: one blip is quiet, the second asks once (Needs you and one WhatsApp line); never "the automatic fix did not work", never removed by itself',async()=>{
 const {g,st}=await rig();
 const r1=await g.repair('a','pen',{force:true});assert.equal(r1.gone,true);assert.equal(st.asked.length,0,'one failure can be a blip');assert.equal(st.sent.length,0);
 const r2=await g.repair('a','pen',{force:true});assert.equal(r2.asked,true);assert.equal(st.asked.length,1);
 assert.deepEqual(st.asked[0][0],{agent:'a',name:'pen'});assert.match(st.asked[0][1].question,/points at design\.gone\.example, which is gone/);
 assert.equal(st.sent.length,1);assert.equal(st.sent[0][1].whatsapp,true);assert.equal(st.sent[0][1].bell,false,'the question is the Needs you item');
 await g.repair('a','pen',{force:true});await g.repair('a','pen',{force:true});assert.equal(st.asked.length,1,'asked once');assert.equal(st.sent.length,1,'told once');
 assert.ok(!st.sent.some(([t])=>/automatic fix did not work/.test(t)));assert.equal(deletes(st),0,'nothing removed without the owner');
 assert.ok(st.cfg.mcp_servers.pen,'still in the agent’s settings')});

test('"Remove it": removed through the engine, the agent’s settings copied to a backup first, its record and alert gone',async()=>{
 const {g,st,home}=await rig();await g.repair('a','pen',{force:true});await g.repair('a','pen',{force:true});
 const r=await g.removeDead('a','pen');assert.equal(r.ok,true);assert.deepEqual(st.calls.filter(c=>c.startsWith('DELETE')),['DELETE /api/mcp/servers/pen?profile=a']);
 assert.ok((await readdir(home)).some(f=>/^config\.yaml\.bak-removed-pen-/.test(f)),'a backup of the settings');
 assert.equal((await g._db()).servers['a|pen'],undefined);assert.ok(st.sent.some(([,o])=>o?.resolve==='srv|a|pen'),'its alert is closed')});

test('"Keep it": no more asking or telling for that address; a new address is asked about again; gone from settings retires the question',async()=>{
 const {g,st}=await rig();await g.repair('a','pen',{force:true});await g.repair('a','pen',{force:true});assert.equal(st.asked.length,1);
 assert.equal((await g.keepDead('a','pen')).ok,true);const told=st.sent.filter(([t])=>t).length;
 for(let i=0;i<3;i++)assert.equal((await g.repair('a','pen',{force:true})).kept,true);
 assert.equal(st.asked.length,1);assert.equal(st.sent.filter(([t])=>t).length,told);assert.equal(deletes(st),0);
 st.cfg.mcp_servers.pen.url='https://moved.example/mcp';await g.repair('a','pen',{force:true});assert.equal(st.asked.length,2,'a new address is a new question');
 assert.match(st.asked[1][1].question,/moved\.example/);
 delete st.cfg.mcp_servers.pen;await g._fixPass();assert.ok(st.unasked.includes('a|pen'),'no longer in settings: the open question is withdrawn')});

test('the app files the question and acts on the answer: "Remove it" (a) removes, anything else keeps',async()=>{
 const {readFile}=await import('node:fs/promises');const s=await readFile(new URL('../app/server.mjs',import.meta.url),'utf8');
 assert.match(s,/createAutomationGuard\(\{[^\n]*questions:\(\)=>questions,/,'the guard gets the question store');
 assert.match(s,/createQuestions\(\{[^\n]*onAnswer:[^\n]*await guard\.answered\(q\)/,'answers go back to the guard');
 // through that store: the question's key names the agent and the server, and the answer to it acts on that server
 const filed=[],retired=[],store={file:async(i,q)=>{filed.push([i,q])},retire:async i=>{retired.push(i)}};
 const {g,st}=await rig(undefined,store);await g.repair('a','pen',{force:true});await g.repair('a','pen',{force:true});
 assert.deepEqual(filed.map(([i])=>i),[{kind:'app',agent:'a',issue:'dead-tool|a|pen'}]);assert.match(filed[0][1].question,/design\.gone\.example/);
 assert.equal(await g.answered({kind:'app',issue:'brand-logo',answered:{choice:'a'}}),null,'another question is not the guard’s');
 assert.equal((await g.answered({kind:'app',issue:'dead-tool|a|pen',answered:{choice:'a'}})).ok,true);assert.equal(deletes(st),1,'Remove it removes');
 const k=await rig(undefined,{file:async()=>{},retire:async i=>{retired.push(i)}});await k.g.repair('a','pen',{force:true});await k.g.repair('a','pen',{force:true});
 assert.equal((await k.g.answered({kind:'app',issue:'dead-tool|a|pen',answered:{choice:'b'}})).ok,true);assert.equal(deletes(k.st),0,'Keep it removes nothing');
 k.st.cfg.mcp_servers.pen.url='https://fine.example/mcp';delete k.st.cfg.mcp_servers.pen;await k.g._fixPass();
 assert.deepEqual(retired.at(-1),{kind:'app',issue:'dead-tool|a|pen'},'gone from the settings: the question is retired through the store')});
