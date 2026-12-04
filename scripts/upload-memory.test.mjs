// Audit triage row 4 (4 Dec 2026): a member's upload (up to 200 MB) was checked by turning the whole body into a string and
// splitting it, so one upload held about three copies, a few at once held GBs, and over the limit answered 500. Now the parts are
// found in the bytes, only headers and the path field are decoded, uploads share one byte budget, and over the limit is 413.
import test from 'node:test';import assert from 'node:assert/strict';import {readFile} from 'node:fs/promises';
import {formPaths,uploadBudget} from '../app/multipart.mjs';
const CT='multipart/form-data; boundary=XyZ';
const body=(parts)=>Buffer.concat([...parts.map(([h,v])=>Buffer.concat([Buffer.from('--XyZ\r\n'+h+'\r\n\r\n','latin1'),Buffer.isBuffer(v)?v:Buffer.from(v,'utf8'),Buffer.from('\r\n')])),Buffer.from('--XyZ--\r\n')]);

test('the path field is read, as before, in every spelling; anything unclear is refused',()=>{
 assert.deepEqual(formPaths(body([['Content-Disposition: form-data; name="path"','/home/m/ünï.txt'],['Content-Disposition: form-data; name="file"; filename="a"','DATA']]),CT),['/home/m/ünï.txt']);
 assert.deepEqual(formPaths(body([['content-disposition: form-data; NAME=Path','/x']]),CT),['/x']);
 assert.deepEqual(formPaths(body([['Content-Disposition: form-data; name="a"','1'],['Content-Disposition: form-data; name="path"','/1'],['Content-Disposition: form-data; name="path"','/2']]),CT),['/1','/2']);
 assert.equal(formPaths(body([['Content-Disposition: form-data; name*=UTF-8\'\'path','/x']]),CT),null,'name*');
 assert.equal(formPaths(body([['Content-Disposition: form-data; name="path"; name="file"','/x']]),CT),null,'two names');
 assert.equal(formPaths(body([['Content-Disposition: form-data; name="path"\r\nContent-Disposition: form-data; name="x"','/x']]),CT),null,'two dispositions');
 assert.equal(formPaths(Buffer.from('--XyZ\r\nContent-Disposition: form-data; name="path"\r\n\r\n/x\r\n'),CT),null,'no closing boundary');
 assert.equal(formPaths(Buffer.from('--XyZ\r\nContent-Disposition: form-data; name="path"\r\n/x\r\n--XyZ--'),CT),null,'no header end');
 assert.equal(formPaths(body([['Content-Disposition: form-data; name="path"','/x']]),'multipart/form-data'),null,'no boundary')});

test('a big upload is not decoded: only its headers and path field are',()=>{
 const big=Buffer.alloc(20e6,0x61),raw=body([['Content-Disposition: form-data; name="path"','/home/m/f.bin'],['Content-Disposition: form-data; name="file"; filename="f.bin"',big]]);
 const orig=Buffer.prototype.toString;let decoded=0;
 Buffer.prototype.toString=function(enc,s=0,e=this.length){decoded+=Math.max(0,Math.min(e,this.length)-s);return orig.call(this,enc,s,e)};
 try{assert.deepEqual(formPaths(raw,CT),['/home/m/f.bin'])}finally{Buffer.prototype.toString=orig}
 assert.ok(decoded<4096,'decoded '+decoded+' bytes of '+raw.length)});

test('uploads share one budget',()=>{const b=uploadBudget(400e6);assert.ok(b.take(200e6));assert.ok(b.take(200e6));assert.equal(b.take(1),false);b.give(200e6);assert.ok(b.take(150e6));assert.equal(b.used,350e6)});

test('server.mjs: over the limit is 413, too many at once is 503, the budget is given back when the answer ends',async()=>{
 const src=await readFile(new URL('../app/server.mjs',import.meta.url),'utf8');const i=src.indexOf("if(!users.isAdmin(u)&&p.startsWith('/hapi/files')){"),blk=src.slice(i,i+1600);
 assert.match(blk,/uploads\.take\(want\)/);assert.match(blk,/res\.once\('close',\(\)=>uploads\.give\(want\)\)/);assert.match(blk,/send\(res,413/);assert.match(blk,/send\(res,503/);
 assert.doesNotMatch(src,/function formPaths\(/,'one parser, in multipart.mjs');assert.match(src,/import \{formPaths,uploadBudget\} from '\.\/multipart\.mjs'/)});
