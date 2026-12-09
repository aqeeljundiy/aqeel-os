import test from 'node:test';
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,readdir} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {createKirimdevAgent,conversationSession,stoppedWhy,dropEngineNotes,createImageReader,createReviewer,createThreadRoute,routedThread} from '../app/kirimdev-agent.mjs';
test('"Gateway connection failed (TimeoutError)" is tried again for customer runs, photos and the review (i2de4c80d)',async()=>{
 const FAIL="aqeelOS couldn't start the model connection: Gateway connection failed; no local fallback (TimeoutError)";
 const DATA=await mkdtemp(path.join(tmpdir(),'kd-conn-'));let n=0;
 const flaky=ok=>(bin,args,opts,cb)=>{if(++n<3)cb({code:1},'',FAIL);else cb(null,ok)};
 const run=createKirimdevAgent({DATA,home:DATA,live:true,retryMs:1,execute:flaky('Halo')});
 assert.equal(await run('agent','q',{session:conversationSession('agent','line','c')}),'Halo');assert.equal(n,3);
 n=0;assert.equal(await createImageReader({home:DATA,live:true,retryMs:1,execute:flaky('Text: none')})('agent','/x.jpg'),'Text: none');assert.equal(n,3);
 n=0;assert.equal(await createReviewer({home:DATA,live:true,retryMs:1,execute:flaky('{"ok":true}')})('agent','p'),'{"ok":true}');assert.equal(n,3);
 n=-9;await assert.rejects(createImageReader({home:DATA,live:true,retryMs:1,execute:flaky('x')})('agent','/x.jpg'),/Gateway connection failed/);assert.equal(n,-6,'three tries, then it fails for the caller to wait');
 n=0;await assert.rejects(createImageReader({home:DATA,live:true,retryMs:1,execute:(b,a,o,cb)=>{n++;cb({code:1},'','HTTP 400 bad image')}})('agent','/x.jpg'));assert.equal(n,1,'other errors are not retried');
 // 5 Dec 2026: the whole description was printed, then the engine was stopped closing the session; the answer is kept
 assert.equal(await createImageReader({home:DATA,live:true,retryMs:1,execute:(b,a,o,cb)=>cb({signal:'SIGINT'},'Text: BYOND Rp 10.000\nShows: A payment receipt.\nsession_id: x','')})('agent','/x.jpg'),'Text: BYOND Rp 10.000 Shows: A payment receipt.');
 await assert.rejects(createImageReader({home:DATA,live:true,retryMs:1,execute:(b,a,o,cb)=>cb({signal:'SIGINT'},'Text: BYOND','')})('agent','/x.jpg'),/SIGINT/,'half an answer is not kept');
});
test('runner uses supported named continue, unique private files, cleanup on success and error',async()=>{
 const DATA=await mkdtemp(path.join(tmpdir(),'kd-runner-'));const pending=[];
 const run=createKirimdevAgent({DATA,home:DATA,live:true,execute:(bin,args,opts,cb)=>{pending.push({args,cb})}});
 const session=conversationSession('agent','line','customer');
 const one=run('agent','one',{session}),two=run('agent','two',{session:conversationSession('agent','line','other')});
 while(pending.length<2)await new Promise(r=>setTimeout(r,5));
 const files=pending.map(x=>x.args.at(-1));assert.notEqual(files[0],files[1]);
 assert.deepEqual((await Promise.all(files.map(f=>readFile(f,'utf8')))).sort(),['one','two']);
 assert.ok(pending.every(x=>x.args.includes('--create-if-missing')&&x.args.includes('--continue')&&x.args.includes('tool')));
 // Concurrent mkdir/writeFile completion order is unspecified. Match the
 // invocation by its session, not by when the execute callback was registered.
 const success=pending.find(x=>x.args[x.args.indexOf('--continue')+1]===session);
 const failure=pending.find(x=>x!==success);
 const settled=Promise.allSettled([one,two]);
 success.cb(null,'answer');failure.cb({code:1});
 const out=await settled;assert.equal(out[0].status,'fulfilled');assert.equal(out[0].value,'answer');assert.equal(out[1].status,'rejected');assert.match(out[1].reason.message,/the agent stopped \(1\)/);
 assert.deepEqual(await readdir(DATA),[]);
 assert.notEqual(session,conversationSession('agent','other-line','customer'));
 assert.notEqual(session,conversationSession('other-agent','line','customer'));
 assert.notEqual(session,conversationSession('agent','line','customer','reset'));
});
test('a customer run gets only the customer tool server and its own key, ended with the run',async()=>{
 const DATA=await mkdtemp(path.join(tmpdir(),'kd-cust-'));const seen=[];const runs=new Map();
 const customer={begin:r=>{const t='tok'+runs.size;runs.set(t,r);return t},end:t=>runs.delete(t)};
 const run=createKirimdevAgent({DATA,home:DATA,live:true,customer:()=>customer,execute:(bin,args,opts,cb)=>{seen.push({args,env:opts.env});cb(null,'hi')}});
 assert.equal(await run('cove-support','q',{session:conversationSession('a','l','c'),run:{line:'140',conversation:'cnv',phone:'628',mode:'test'}}),'hi');
 const a=seen[0].args;assert.equal(a[a.indexOf('-t')+1],'aqeelos-customer');assert.equal(seen[0].env.TERMINAL_AQEELOS_CUSTOMER_RUN,'tok0');assert.equal(runs.size,0);
 await run('cove-support','q',{session:conversationSession('a','l','c')});assert.equal(seen[1].args.includes('-t'),false);
});
test('a sandboxed customer run continues a thread of its own, never the one made with other tools',async()=>{
 const DATA=await mkdtemp(path.join(tmpdir(),'kd-th-'));const seen=[];
 const run=createKirimdevAgent({DATA,home:DATA,live:true,customer:()=>({begin:()=>'t',end:()=>{}}),execute:(b,args,o,cb)=>{seen.push(args[args.indexOf('--continue')+1]);cb(null,'ok')}});
 const s=conversationSession('a','l','c');await run('a','q',{session:s,run:{line:'l',conversation:'c',phone:'1'}});await run('a','q',{session:s});
 assert.notEqual(seen[0],s);assert.match(seen[0],/^kirimdev-[a-f0-9]{64}$/);assert.equal(seen[1],s)});
test('the run key travels in the run\'s instructions (the gateway runs it) and never reaches the reply',async()=>{
 const DATA=await mkdtemp(path.join(tmpdir(),'kd-key-'));let q='';
 const run=createKirimdevAgent({DATA,home:DATA,live:true,customer:()=>({begin:()=>'KEY123secret',end:()=>{}}),execute:(b,args,o,cb)=>{q=readFileSync(args[args.indexOf('--query-file')+1],'utf8');cb(null,'Halo kak KEY123secret')}});
 const out=await run('a','Customer says hi',{session:conversationSession('a','l','c'),run:{line:'l',conversation:'c',phone:'1'}});
 assert.match(q,/^Customer says hi\n\nRun key for your tools in this chat: KEY123secret /);assert.equal(out,'Halo kak ')});
test('a failed engine run keeps its own reason (stderr, stdout), without the run key and session lines (12 Nov 2026)',async()=>{
 const DATA=await mkdtemp(path.join(tmpdir(),'kd-why-'));
 const run=createKirimdevAgent({DATA,home:DATA,live:true,customer:()=>({begin:()=>'KEY123secret',end:()=>{}}),execute:(b,a,o,cb)=>cb({code:1},"partial KEY123secret reply\n\nsession_id: local-9","⚠️ You've hit your session limit · resets 10pm (UTC)\n")});
 await assert.rejects(run('a','q',{session:conversationSession('a','l','c'),run:{line:'l',conversation:'c',phone:'1'}}),e=>/^the agent stopped \(1\): .*session limit · resets 10pm \(UTC\)/.test(e.message)&&!/KEY123|session_id/.test(e.message));
 assert.equal(stoppedWhy({signal:'SIGTERM'},'','') ,'the agent stopped (SIGTERM)');
 assert.ok(stoppedWhy({code:1},'x'.repeat(2000),'').length<340)});

// KD-2 (ic17c5666, 17 Nov 2026): the engine lost the chat's thread; one more try on a fresh thread, any other error stays an error
test('a lost thread ("No session found matching") is tried once more on a fresh thread',async()=>{
 const DATA=await mkdtemp(path.join(tmpdir(),'kd-fr-'));const seen=[];
 const lost=Object.assign(Error('exit 1'),{code:1});
 const run=createKirimdevAgent({DATA,home:DATA,live:true,execute:(b,args,o,cb)=>{const t=args[args.indexOf('--continue')+1];seen.push(t);seen.length===1?cb(lost,'',"No session found matching '"+t+"'"):cb(null,'halo')}});
 const s=conversationSession('a','l','c');assert.equal(await run('a','q',{session:s}),'halo');
 assert.equal(seen.length,2);assert.equal(seen[0],s);assert.notEqual(seen[1],s);assert.match(seen[1],/^kirimdev-[a-f0-9]{64}$/);
 const other=createKirimdevAgent({DATA,home:DATA,live:true,execute:(b,args,o,cb)=>cb(Object.assign(Error('exit 1'),{code:1}),'','model busy')});
 await assert.rejects(other('a','q',{session:s}))});
test('a gateway too busy for session.resume is tried again on the same thread before the run fails (i2d4739af)',async()=>{
 const DATA=await mkdtemp(path.join(tmpdir(),'kd-busy-'));const threads=[];let n=0;
 const run=createKirimdevAgent({DATA,home:DATA,live:true,retryMs:1,execute:(bin,args,opts,cb)=>{threads.push(args[args.indexOf('--continue')+1]);
  if(++n<3)cb({code:1},'',"aqeelOS couldn't start the model connection: Gateway did not answer session.resume. Your message was not sent.");else cb(null,'Halo')}});
 const session=conversationSession('agent','line','customer');
 assert.equal(await run('agent','q',{session}),'Halo');assert.equal(n,3);assert.deepEqual([...new Set(threads)],[session]);
 n=-9;await assert.rejects(run('agent','q',{session}),/Gateway did not answer session.resume/);assert.equal(n,-6,'three tries, then it fails for the caller to wait');
});
test('the engine\'s toolset notice never reaches the reply (3 Dec 2026)',()=>{
 assert.equal(dropEngineNotes('Warning: Unknown toolsets: billion-context\nHalo Kak\n---\nWarning: keep this'),'Halo Kak\n---\nWarning: keep this');
 assert.equal(dropEngineNotes(undefined),'')});
// 9 Dec 2026: a Randy chat begun on Claude kept running on the spent Claude account after aqeelOS moved the agent to GPT via Codex
test('a chat held on another provider than the agent\'s continues on one thread of the agent\'s provider, and back',async()=>{
 const DATA=await mkdtemp(path.join(tmpdir(),'kd-route-'));const seen=[];let route={pinned:'claude-subscription-directsdk-experimental',current:'openai-codex'};const asked=[];
 const run=createKirimdevAgent({DATA,home:DATA,live:true,customer:()=>({begin:()=>'t',end:()=>{}}),routeOf:async(a,t)=>{asked.push(t);if(route==='boom')throw Error('no db');return route},
  execute:(b,args,o,cb)=>{seen.push(args[args.indexOf('--continue')+1]);cb(null,'ok')}});
 const s=conversationSession('a','l','c');
 await run('a','q',{session:s});await run('a','q',{session:s});
 assert.notEqual(seen[0],s,'the thread held on Claude is not continued');assert.match(seen[0],/^kirimdev-[a-f0-9]{64}$/);assert.equal(seen[1],seen[0],'one stable thread per provider');assert.equal(asked[0],s);
 await run('a','q',{session:s,run:{line:'l',conversation:'c',phone:'1'}});
 assert.notEqual(seen[2],seen[0]);assert.notEqual(seen[2],s);assert.match(asked[2],/^kirimdev-[a-f0-9]{64}$/,'the sandboxed thread is the one looked up');assert.notEqual(asked[2],s);
 route={pinned:'claude-subscription-directsdk-experimental',current:'claude-subscription-directsdk-experimental'};await run('a','q',{session:s});assert.equal(seen[3],s,'back on Claude: the first thread again');
 route={pinned:'',current:''};await run('a','q',{session:s});assert.equal(seen[4],s,'a new chat: its own thread');
 route='boom';await run('a','q',{session:s});assert.equal(seen[5],s,'not known: its own thread');
 assert.equal(routedThread(s,{pinned:'x',current:''}),s,'the agent\'s provider not known: its own thread');
});
test('the thread\'s held provider comes from the agent\'s state.db, the agent\'s own from its config',async()=>{
 const {DatabaseSync}=await import('node:sqlite');const dir=await mkdtemp(path.join(tmpdir(),'kd-db-'));const db=new DatabaseSync(path.join(dir,'state.db'));
 db.exec('create table sessions(id text primary key,title text unique,model_config text,started_at real)');
 const put=db.prepare('insert into sessions values(?,?,?,?)');
 put.run('local-1','kirimdev-old',JSON.stringify({gateway_runtime:{provider:'claude-subscription-directsdk-experimental',api_mode:'x'}}),1);
 put.run('local-2','kirimdev-flat',JSON.stringify({provider:'openai-codex'}),2);put.run('local-3','kirimdev-bare',null,3);db.close();
 let reads=0;const r=createThreadRoute({homeOf:a=>a==='gone'?path.join(dir,'nowhere'):dir,readConfig:async()=>{reads++;return {model:{provider:'openai-codex',default:'gpt-6-luna'}}}});
 assert.deepEqual(await r('a','kirimdev-old'),{pinned:'claude-subscription-directsdk-experimental',current:'openai-codex'});
 assert.deepEqual(await r('a','kirimdev-flat'),{pinned:'openai-codex',current:'openai-codex'});
 const n=reads;assert.deepEqual(await r('a','kirimdev-bare'),{pinned:'',current:''});assert.deepEqual(await r('a','kirimdev-new'),{pinned:'',current:''});
 assert.deepEqual(await r('gone','kirimdev-old'),{pinned:'',current:''});assert.equal(reads,n,'the config is read only for a held thread');
});
