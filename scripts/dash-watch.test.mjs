// The engine dashboard's watch (app/dash-watch.mjs): it restarts the dashboard only when the dashboard itself stops answering,
// not when its /api/status is slow because the gateway or the box is busy (121 needless restarts on Elkiya, 8 Dec 2026).
import test from 'node:test';import assert from 'node:assert/strict';import http from 'node:http';
import {createDashWatch} from '../app/dash-watch.mjs';

const serve=handler=>new Promise(r=>{const s=http.createServer(handler).listen(0,'127.0.0.1',()=>r(s))});
const rig=origin=>{const ran=[],warned=[];
 const w=createDashWatch({DASH:{origin},HERMES_HOME:'/nowhere',shx:async c=>{ran.push(c)},log:{warn:(...a)=>warned.push(a.join(' '))},probeMs:300});
 return {w,ran,warned}};

test('a dashboard whose /api/status hangs (busy gateway) but which answers its light look is left running',async()=>{
 const s=await serve((req,res)=>{if(req.url.startsWith('/api/status'))return;res.writeHead(200,{'content-type':'application/json'});res.end('{}')});
 try{const {w,ran,warned}=rig('http://127.0.0.1:'+s.address().port);
  for(let i=0;i<4;i++)await w.tick();
  assert.deepEqual(ran,[],'no restart: the dashboard answered every look');assert.deepEqual(warned,[])}
 finally{s.closeAllConnections();s.close()}});

test('a dashboard that does not answer at all is started again after two misses in a row',async()=>{
 const s=await serve(()=>{});const origin='http://127.0.0.1:'+s.address().port;s.close();   // nothing listens any more
 const {w,ran,warned}=rig(origin);
 await w.tick();assert.deepEqual(ran,[],'one miss is not enough');
 await w.tick();assert.equal(ran.length,1);assert.match(ran[0],/tmux kill-session -t dashboard.*services\.sh/);assert.match(warned[0],/stopped answering/);
 await w.tick();await w.tick();assert.equal(ran.length,1,'and not again within the back-off')});

test('stopped on purpose (a restore): no look, no restart',async()=>{
 const s=await serve(()=>{});const origin='http://127.0.0.1:'+s.address().port;s.close();
 const {w,ran}=rig(origin);w.stopped=true;for(let i=0;i<3;i++)await w.tick();assert.deepEqual(ran,[])});
