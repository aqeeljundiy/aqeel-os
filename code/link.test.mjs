import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {runInNewContext} from 'node:vm';
test('the desktop frame checks the pairing, parent and origin before any project read',async()=>{
 const origin='https://example.invalid',events={},calls=[],posts=[],parent={postMessage:x=>posts.push(x)};
 const fetch=async (url,o)=>{
  if(url==='/api/session')return Response.json({token:'demo'});
  if(url==='/api/aqeelos')return Response.json({paired:true,device:'desk',origins:[origin]});
  if(url==='/api/workspace/project/zip')return new Response('zip',{headers:{'content-type':'application/zip','x-code-left-out':'%7B%7D'}});
  calls.push([url,o.headers['x-aq-device']]);return Response.json({});
 };
 runInNewContext(await readFile(new URL('./link.js',import.meta.url),'utf8'),{parent,fetch,window:{},location:{ancestorOrigins:[origin]},AbortController,addEventListener:(k,f)=>events[k]=f});
 await new Promise(r=>setImmediate(r));assert.equal(posts[0].type,'hello');
 const ask=(device,source=parent,site=origin)=>events.message({origin:site,source,data:{id:1,aq:'call',route:'/api/workspace/list',device}});
 await ask(null);await ask('other');await ask('desk',{});await ask('desk',parent,'https://other.invalid');assert.deepEqual(calls,[]);
 await ask('desk');assert.deepEqual(calls,[['/api/workspace/list','desk']]);
 await events.message({origin,source:parent,data:{id:2,aq:'call',route:'/api/workspace/project/zip',device:'desk'}});
 assert.equal(posts.at(-1).leftOut,'%7B%7D');assert.equal(posts.at(-1).mime,'application/zip');
});
