// The proxy's guards (app/proxy-guard.mjs): a plain engine read that never answers ends in 504 instead of holding the page
// (fixer issue iec034e51, the Models page stuck loading), and files from the engine's file routes stay downloads unless safe.
import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer,request} from 'node:http';
import {readFileSync} from 'node:fs';
import {headTimeout,safeFileHeaders} from '../app/proxy-guard.mjs';

const engine=answer=>new Promise(r=>{const s=createServer((req,res)=>{if(answer)res.end('{}')});s.listen(0,'127.0.0.1',()=>r(s))});
const call=(s,ms)=>new Promise(done=>{const sent=[],res={headersSent:false},up=request({host:'127.0.0.1',port:s.address().port,path:'/api/x'},()=>done({sent,up,res}));
 up.on('error',()=>{});headTimeout(res,up,(_,status,body)=>{res.headersSent=true;sent.push([status,body.detail])},ms);up.end();setTimeout(()=>done({sent,up,res}),ms*4)});

test('an engine read with no reply head ends in 504 and the engine request is dropped; one that answers is left alone',async()=>{
 const stuck=await engine(false),ok=await engine(true);
 try{const a=await call(stuck,60);assert.deepEqual(a.sent,[[504,'timeout']]);assert.equal(a.up.destroyed,true);
  const b=await call(ok,60);assert.deepEqual(b.sent,[],'an answer before the limit: no 504');await new Promise(r=>setTimeout(r,150));assert.deepEqual(b.sent,[],'and none later')}
 finally{stuck.closeAllConnections();stuck.close();ok.closeAllConnections();ok.close()}});

test('proxy() gives every plain GET the limit, and live runs and streams none',()=>{
 const src=readFileSync(new URL('../app/server.mjs',import.meta.url),'utf8'),body=src.slice(src.indexOf('function proxy('),src.indexOf('function proxy(')+6000);
 assert.match(body,/if\(req\.method==='GET'&&!live\)headTimeout\(res,up,send\)/)});

test('engine files: pictures, sound, video, PDF and JSON inline; anything else a sandboxed download',()=>{
 assert.equal(safeFileHeaders({'content-type':'image/png'})['content-disposition'],undefined);
 const h=safeFileHeaders({'content-type':'text/html','content-disposition':'inline; filename="a.html"'});
 assert.equal(h['content-type'],'application/octet-stream');assert.equal(h['content-disposition'],'attachment; filename="a.html"');assert.match(h['content-security-policy'],/sandbox/);
 assert.equal(safeFileHeaders({'content-type':'text/plain'})['content-type'],'text/plain')});
