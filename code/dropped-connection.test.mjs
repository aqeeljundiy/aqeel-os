import test from 'node:test';
import assert from 'node:assert/strict';
import net from 'node:net';
import {readFileSync} from 'node:fs';
const plain=net.Socket.prototype.setTypeOfService;
await import('./platform.mjs');
// 2 Jan 2027: 685 of 134,560 dropped connections ended the process (Node 24.21, macOS)
test('a connection the other side drops while a request is written never ends Code',{skip:!plain&&'this Node does not set it'},async()=>{
 const gone=()=>Object.assign(new net.Socket(),{_handle:{setTypeOfService:()=>-22}});
 assert.throws(()=>plain.call(gone(),0),/EINVAL|setTypeOfService/,'Node throws here');assert.doesNotThrow(()=>gone().setTypeOfService(0));
 const s=net.createServer(c=>{c.on('error',()=>{});c.resetAndDestroy()});await new Promise(r=>s.listen(0,'127.0.0.1',r));
 const u='http://127.0.0.1:'+s.address().port,a=await Promise.allSettled(Array.from({length:200},()=>fetch(u,{signal:AbortSignal.timeout(5000)})));s.close();
 assert.ok(a.every(x=>x.status==='rejected'&&x.reason.name!=='TimeoutError'),'each request still fails at once')
});
test('the desktop app has the same guard before it asks anything',()=>{
 const main=readFileSync(new URL('./desktop/main.cjs',import.meta.url),'utf8');
 assert.ok(main.indexOf('P.setTypeOfService=function')>0&&main.indexOf('P.setTypeOfService=function')<main.indexOf('fetch('))
});
