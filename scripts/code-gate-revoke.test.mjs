// Audit triage row 6 (4 Dec 2026): online Code in its own container sits behind code/online-gate.mjs, whose cookie lasted 7 days
// whatever happened in aqeelOS: a person suspended there, or signed out everywhere, kept Code online for up to a week. The gate now
// asks aqeelOS (GET /code-gate/status, signed with CODE_GATE_SECRET) once a minute per person. Here the real gate runs against a
// stand-in for aqeelOS, and aqeelOS's own answer is tested on code-online.mjs.
import test from 'node:test';import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';import http from 'node:http';import {createHmac} from 'node:crypto';
import {mkdtemp,rm} from 'node:fs/promises';import {tmpdir} from 'node:os';import path from 'node:path';import {fileURLToPath} from 'node:url';

const SECRET='test-gate-secret-'+'x'.repeat(32),GATE=path.join(path.dirname(fileURLToPath(import.meta.url)),'..','code','online-gate.mjs');
const hmac=s=>createHmac('sha256',SECRET).update(s).digest('base64url');
const cookie=(uid,role,issued)=>{const exp=issued+7*86400e3;return [uid,role,exp,hmac('code-cookie:'+uid+'.'+role+'.'+exp).slice(0,32)].join('.')};
const freePort=()=>new Promise(ok=>{const s=http.createServer().listen(0,'127.0.0.1',()=>{const p=s.address().port;s.close(()=>ok(p))})});
const get=(port,host,c)=>new Promise((ok,no)=>{const r=http.request({host:'127.0.0.1',port,path:'/api/projects',headers:{host,cookie:'aqc='+encodeURIComponent(c)}},res=>{res.resume();ok(res.statusCode)});r.on('error',no);r.end()});

test('the gate lets a cookie through only while aqeelOS says the person may still use Code',async()=>{
 const now=Date.now(),people={ok:{active:true,role:'member',revokedAt:0},off:{active:false,role:null,revokedAt:0},cut:{active:true,role:'member',revokedAt:now-1000},old:{active:true,role:'member',revokedAt:now-3*86400e3}};const asked=[];
 const aq=http.createServer((req,res)=>{const u=new URL(req.url,'http://x'),uid=u.searchParams.get('uid'),t=u.searchParams.get('t');asked.push(uid);
  if(u.pathname!=='/code-gate/status'||u.searchParams.get('s')!==hmac('code-gate-status:'+uid+'.'+t)){res.writeHead(403);return res.end('{}')}
  res.writeHead(200,{'content-type':'application/json'});res.end(JSON.stringify(people[uid]||{active:false}))});
 await new Promise(ok=>aq.listen(0,'127.0.0.1',ok));const port=await freePort(),dir=await mkdtemp(path.join(tmpdir(),'aq-gate-'));
 const g=spawn(process.execPath,[GATE],{cwd:dir,env:{...process.env,CODE_GATE_SECRET:SECRET,CODE_HOST:'code.test',CODE_PREVIEW_HOST:'code-preview.test',AQEELOS_PUBLIC:'https://ai.test',GATE_PORT:String(port),AQ_BASE:'http://127.0.0.1:'+aq.address().port},stdio:['ignore','pipe','pipe']});
 try{await new Promise((ok,no)=>{g.stdout.on('data',d=>{if(/online gate on/.test(d))ok()});g.on('exit',c=>no(new Error('gate exited '+c)))});
  const issued=now-2*86400e3;
  assert.notEqual(await get(port,'code.test',cookie('ok','member',issued)),401,'an active person passes');
  assert.equal(await get(port,'code.test',cookie('off','member',issued)),401,'suspended in aqeelOS');
  assert.equal(await get(port,'code.test',cookie('cut','member',issued)),401,'signed out everywhere after the cookie was made');
  assert.notEqual(await get(port,'code.test',cookie('old','member',issued)),401,'a cut before the cookie was made does not count');
  assert.equal(await get(port,'code.test',cookie('nobody','member',issued)),401,'unknown to aqeelOS');
  assert.deepEqual(asked.sort(),['cut','nobody','off','ok','old'])}
 finally{g.kill();aq.close();await rm(dir,{recursive:true,force:true})}});

test('aqeelOS answers only a signed, fresh ask, and only with the gate secret set',async()=>{
 const prev=process.env.CODE_GATE_SECRET;process.env.CODE_GATE_SECRET=SECRET;
 try{const {createCodeOnline}=await import('../app/code-online.mjs?gate');
  const U={byId:id=>({a:{id:'a'},s:{id:'s',disabled:true}})[id],isAdmin:()=>false};
  const co=createCodeOnline({SECRET:'other',users:()=>U,revokedAt:id=>id==='a'?12345:0});
  const ask=(q,method='GET')=>new Promise(ok=>{const res={c:0,b:'',writeHead(c){this.c=c},end(b){this.b=b;ok({c:this.c,b:JSON.parse(b)})}};co.gateStatus({method},res,new URL('http://x/code-gate/status?'+q))});
  const signed=(uid,t=Date.now())=>'uid='+uid+'&t='+t+'&s='+encodeURIComponent(hmac('code-gate-status:'+uid+'.'+t));
  assert.deepEqual(await ask(signed('a')),{c:200,b:{active:true,role:'member',revokedAt:12345}});
  assert.equal((await ask(signed('s'))).b.active,false,'suspended');
  assert.equal((await ask('uid=a&t='+Date.now()+'&s=bad')).c,403);
  assert.equal((await ask(signed('a',Date.now()-120000))).c,403,'stale');
  assert.equal((await ask(signed('a'),'POST')).c,403)}
 finally{if(prev===undefined)delete process.env.CODE_GATE_SECRET;else process.env.CODE_GATE_SECRET=prev}
 const {createCodeOnline}=await import('../app/code-online.mjs?nogate');const co=createCodeOnline({SECRET:'x',users:()=>({byId:()=>null,isAdmin:()=>false})});
 const r=await new Promise(ok=>co.gateStatus({method:'GET'},{writeHead(c){this.c=c},end(){ok(this.c)}},new URL('http://x/code-gate/status')));assert.equal(r,404,'no gate secret: not there')});
