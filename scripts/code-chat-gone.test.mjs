// What Code is told when the engine does not take a turn (28 Dec 2026: every message in a chat begun on 15 Nov ended in "aqeelOS did not start
// the run (502)": the engine no longer had the chat, and Cloudflare put its own page in place of aqeelOS's 502 answer, so no reason was shown).
// The real app next to a stand-in engine, both on this machine only.
import test from 'node:test';import assert from 'node:assert/strict';
import {mkdtemp,mkdir,readFile,writeFile,rm} from 'node:fs/promises';import {tmpdir} from 'node:os';import path from 'node:path';import {fileURLToPath} from 'node:url';
import {createServer} from 'node:http';import {spawn} from 'node:child_process';
const ROOT=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..'),sleep=ms=>new Promise(r=>setTimeout(r,ms));
let tmp,app,engine,base,token,log='',known=new Set(),broken=false,n=0,lists=0;
const run=(session='',headers={})=>fetch(base+'/ui/code/engine/run',{method:'POST',headers:{authorization:'Bearer '+token,'content-type':'application/json',...headers},body:JSON.stringify({message:'Test',prompt:'Test',session,bridge:'a'.repeat(24),projectName:'Website'})});
test.before(async()=>{
 tmp=await mkdtemp(path.join(tmpdir(),'aq-code-gone-'));const home=path.join(tmp,'home'),hh=path.join(home,'.hermes');await mkdir(hh,{recursive:true});await mkdir(path.join(tmp,'data'));await writeFile(path.join(hh,'config.yaml'),'model:\n  default: claude-opus-5-6\n');
 engine=createServer(async(q,s)=>{for await(const _ of q);const p=new URL(q.url,'http://x').pathname;s.setHeader('content-type','application/json');
  if(/\/api\/sessions$/.test(p)&&q.method==='POST'){const id='api_'+(++n);known.add(id);return s.end(JSON.stringify({session:{id}}))}
  if(/\/chat\/stream$/.test(p)){const id=p.split('/').at(-3);if(broken){s.writeHead(500);return s.end(JSON.stringify({error:{message:'The model list is busy'}}))}
   if(!known.has(id)){s.writeHead(404);return s.end(JSON.stringify({error:{message:'Session not found: '+id,type:'invalid_request_error',param:null,code:'session_not_found'}}))}
   s.writeHead(200,{'content-type':'text/event-stream'});return s.end('event: run.completed\ndata: {"type":"run.completed"}\n\n')}
  if(/\/model\/options$/.test(p)){lists++;await sleep(1500);return s.end(JSON.stringify({provider:'x',model:'m1',providers:[{slug:'x',name:'X',authenticated:true,models:['m1']}]}))}
  s.end('{}')});await new Promise(r=>engine.listen(0,'127.0.0.1',r));const E='http://127.0.0.1:'+engine.address().port;
 const port=await new Promise(r=>{const s=createServer().listen(0,'127.0.0.1',()=>{const p=s.address().port;s.close(()=>r(p))})});base='http://127.0.0.1:'+port;
 app=spawn(process.execPath,[path.join(ROOT,'app','server.mjs')],{cwd:home,stdio:['ignore','pipe','pipe'],env:{PATH:process.env.PATH,SystemRoot:process.env.SystemRoot,HOME:home,USERPROFILE:home,TEMP:tmp,TMP:tmp,TMPDIR:tmp,HERMES_HOME:hh,UI_DATA_DIR:path.join(tmp,'data'),UI_PORT:String(port),UI_HOST:'127.0.0.1',UI_INSECURE_COOKIE:'1',AQEELOS_LIVE:'0',HERMES_API:E,HERMES_DASH:E,HERMES_WEBHOOKS:E,HERMES_WA_CLOUD:E,N8N_URL:E,API_SERVER_KEY:'k',HERMES_DASHBOARD_SESSION_TOKEN:'t',UI_SECRET:'code-gone-'+port}});
 app.stdout.on('data',d=>log+=d);app.stderr.on('data',d=>log+=d);
 for(let i=0;;i++){if(await fetch(base+'/healthz').then(r=>r.ok,()=>false))break;if(i>300)throw Error('the app did not start\n'+log.slice(-2000));await sleep(100)}
 const s=await fetch(base+'/auth/setup',{method:'POST',headers:{'content-type':'application/json','x-hui':'1'},body:JSON.stringify({name:'Owner',email:'owner@code.test',password:'Code-gone-test-1'})});assert.equal(s.status,200);
 const cookie=s.headers.getSetCookie().map(x=>x.split(';')[0]).find(x=>x.startsWith('hui='));
 const p=await fetch(base+'/ui/code/pair',{method:'POST',headers:{'content-type':'application/json','x-hui':'1',cookie,origin:base},body:JSON.stringify({name:'Test PC'})});assert.equal(p.status,200);token=(await p.json()).token});
test.after(async()=>{app?.kill('SIGKILL');engine?.closeAllConnections?.();engine?.close();await sleep(200);await rm(tmp,{recursive:true,force:true,maxRetries:5,retryDelay:100}).catch(()=>{})});

test('a chat the engine no longer has is said as such, so Code can go on in a new one',async()=>{
 const first=await run();assert.equal(first.status,200);const id=[...known][0];await first.text();
 assert.equal((await run(id)).status,200,'the chat goes on');
 known.clear();const r=await run(id),j=await r.json();assert.equal(r.status,409);assert.equal(j.code,'chat_gone');assert.match(j.error,/Start a new chat/);
 assert.equal((await run()).status,200,'a new chat starts')});
// 28 Dec 2026: before each message Code asks whether the models can run, and waited for a new list from the engine every time (1 to 3 s)
test('a message does not wait for the model list again, and the chat is known as Code\'s',async()=>{
 const ask=()=>fetch(base+'/ui/code/agent-model?agent=',{headers:{authorization:'Bearer '+token}}).then(r=>r.json());assert.equal((await ask()).engineModels[0].provider,'x');
 const before=lists,t=Date.now();assert.equal((await ask()).engineModels[0].models[0],'m1');const r=await run('',{});assert.equal(r.status,200);await r.text();
 assert.ok(Date.now()-t<1200,'took '+(Date.now()-t)+' ms');assert.equal(lists,before);
 await sleep(200);assert.ok(JSON.parse(await readFile(path.join(tmp,'data','code-chats.json'),'utf8')).includes([...known].at(-1)))});
test('any other refusal carries its reason, also through Cloudflare, which replaces an answer with status 502',async()=>{
 broken=true;try{const a=await run();assert.equal(a.status,502);assert.match((await a.json()).error,/The model list is busy/);
  const b=await run('',{'cf-ray':'8f1-SIN'});assert.equal(b.status,500);assert.match((await b.json()).error,/The model list is busy/)}finally{broken=false}});
test('an engine that is away (restarting) is said in plain words',async()=>{
 engine.closeAllConnections?.();await new Promise(r=>engine.close(r));const r=await run('',{'cf-ray':'8f1-SIN'});assert.equal(r.status,500);
 assert.match((await r.json()).error,/may be restarting\). Try again in a minute\.$/)});
