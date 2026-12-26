// Tests for a relayed send (app/relay.mjs, CH-8): a send that timed out on the network is tried once more; a refused one is not.
// Run: node --test scripts/relay-send.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import {mkdtemp} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {createRelay} from '../app/relay.mjs';
import {neverLeft,mayHaveArrived} from '../app/send-once.mjs';

// a made-up engine: each triggered run ends with the next result in `results` (an error text, or '' for delivered)
async function engine(results,{cut=''}={}){const jobs=new Map();let n=0,runs=0;
 const srv=http.createServer((req,res)=>{let b='';req.on('data',c=>b+=c);req.on('end',()=>{const u=new URL(req.url,'http://x'),p=u.pathname,out=j=>{res.setHeader('content-type','application/json');res.end(JSON.stringify(j))};
  if(req.method==='POST'&&p==='/api/cron/jobs'){const id='j'+(++n);jobs.set(id,{id,...JSON.parse(b)});if(cut==='create'){cut='';return req.socket.destroy()}return out({job:jobs.get(id)})}
  const t=/^\/api\/cron\/jobs\/(\w+)\/trigger$/.exec(p);if(t){const j=jobs.get(t[1]),r=results[runs++]??'';Object.assign(j,{last_run_at:new Date().toISOString()+runs,last_status:r?'error':'ok',last_error:r||null});if(cut==='trigger'){cut='';return req.socket.destroy()}return out({ok:true})}
  if(req.method==='GET'&&p==='/api/cron/jobs')return out({jobs:[...jobs.values()]});
  if(req.method==='DELETE'){jobs.delete(p.split('/').pop());return out({ok:true})}
  res.statusCode=404;out({})})});
 await new Promise(r=>srv.listen(0,'127.0.0.1',r));return {DASH:'http://127.0.0.1:'+srv.address().port,runs:()=>runs,left:()=>jobs.size,close:()=>srv.close()}}
const relay=async(e,o={})=>{const H=await mkdtemp(path.join(tmpdir(),'relay-'));return createRelay({DATA:path.join(H,'data'),DASH:e.DASH,TOKEN:'t',HERMES_HOME:H,SECRET:'s',listAgents:async()=>['cove'],sendRetryMs:10,...o})};

// 27 Dec 2026: "Timed out" was repeated too, and Telegram may have had the message already: the same notice twice in a chat
test('a send that may have arrived is never repeated, and says so',async()=>{
 for(const why of ['delivery error: Telegram send failed: Timed out (target telegram:-100)','Telegram send failed: httpx.ReadError','read ECONNRESET']){const e=await engine([why,'']);
  try{const r=await relay(e);await assert.rejects(r.send({owner:'cove',platform:'telegram',chat:'-100',text:'Halo tim'}),x=>x.unsure&&/may have arrived, so it is not sent again\. Look in the chat before sending it yourself\.$/.test(x.message)&&!/\.\./.test(x.message));assert.equal(e.runs(),1,why)}finally{e.close()}}});
test('the engine that does not answer the start of a send may still be sending: not repeated, and no job is left behind',async()=>{const e=await engine([''],{cut:'trigger'});
 try{const r=await relay(e);await assert.rejects(r.send({owner:'cove',platform:'telegram',chat:'-100',text:'x'}),/not sent again/);assert.equal(e.runs(),1);assert.equal(e.left(),0)}finally{e.close()}});
test('an answer lost while the send was only being prepared is safe to repeat: one message, no job left behind',async()=>{const e=await engine([''],{cut:'create'});
 try{const r=await relay(e);assert.deepEqual(await r.send({owner:'cove',platform:'telegram',chat:'-100',text:'x'}),{ok:true});assert.equal(e.runs(),1);assert.equal(e.left(),0)}finally{e.close()}});
test('a send that never left is tried once more and gets through',async()=>{const e=await engine(['delivery error: Telegram send failed: httpx.ConnectError: name resolution failed','']);
 try{const r=await relay(e);assert.deepEqual(await r.send({owner:'cove',platform:'telegram',chat:'-100',text:'Halo tim'}),{ok:true});assert.equal(e.runs(),2)}finally{e.close()}});
test('a send that is refused is not tried again; two that never left give up',async()=>{
 const e=await engine(['delivery error: Telegram send failed: Chat not found']);
 try{const r=await relay(e);await assert.rejects(r.send({owner:'cove',platform:'telegram',chat:'-100',text:'x'}),/Chat not found/);assert.equal(e.runs(),1)}finally{e.close()}
 const e2=await engine(['httpx.ConnectTimeout','httpx.ConnectTimeout']);
 try{const r=await relay(e2);await assert.rejects(r.send({owner:'cove',platform:'telegram',chat:'-100',text:'x'}),/ConnectTimeout/);assert.equal(e2.runs(),2,'once more, not forever')}finally{e2.close()}});
test('a message that went out is kept in the chat it went to; one that did not is not, and a failing note never fails the send',async()=>{const e=await engine(['Pool timeout: all connections are occupied','','Not Found','']);const kept=[];let bad=false;
 try{const r=await relay(e,{kept:async o=>{if(bad)throw Error('x');kept.push(o)}}),m={owner:'cove',platform:'whatsapp',chat:'777@lid',text:'Halo',from:'cove',by:'agent'};
  await r.send(m);await new Promise(r=>setTimeout(r,5));assert.deepEqual(kept,[m],'once, though it was tried twice');await assert.rejects(r.send(m));assert.equal(kept.length,1);bad=true;assert.deepEqual(await r.send(m),{ok:true})}finally{e.close()}});
test('the first try never left, the second got no answer: it stops there, says so, and a person is told once',async()=>{const e=await engine(['httpx.ConnectError: refused','Telegram send failed: Timed out','']),told=[];
 try{const r=await relay(e,{unsure:async o=>told.push(o.text)}),m={owner:'cove',platform:'telegram',chat:'-100',text:'Halo tim'};
  await assert.rejects(r.send(m),x=>x.unsure===true&&/not sent again/.test(x.message));assert.equal(e.runs(),2);await new Promise(r=>setTimeout(r,5));assert.deepEqual(told,['Halo tim'])}finally{e.close()}
 const e2=await engine(['Telegram send failed: Timed out']);try{const r=await relay(e2,{unsure:async o=>told.push('second')});await assert.rejects(r.send({owner:'cove',platform:'telegram',chat:'-100',text:'x',quiet:true}));await new Promise(r=>setTimeout(r,5));assert.equal(told.length,1,'quiet: the caller tells the person itself')}finally{e2.close()}});
test('which errors never left and which may have arrived',()=>{
 for(const w of ['HTTP 502','Bad Gateway','Internal Server Error','Connection reset by peer','[Errno 32] Broken pipe','Remote end closed connection without response','httpx.ReadTimeout','socket hang up','Telegram send failed: Timed out','WhatsApp bridge error (500): {"error":"sendMessage timed out after 60s"}','WhatsApp send failed: Connection closed'])assert.ok(mayHaveArrived(Error(w))&&!neverLeft(Error(w)),w);
 for(const w of ['httpx.ConnectError: name resolution failed','httpx.ConnectTimeout','Pool timeout: all connections are occupied','WhatsApp bridge error (503): {"error":"Not connected to WhatsApp"}','WhatsApp bridge error (500): {"error":"Connection Closed"}'])assert.ok(neverLeft(Error(w))&&!mayHaveArrived(Error(w)),w);
 for(const w of ['Chat not found','Forbidden: bot was kicked from the group chat','message is too long'])assert.ok(!neverLeft(Error(w))&&!mayHaveArrived(Error(w)),w)});
