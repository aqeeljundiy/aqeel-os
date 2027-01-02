import test from 'node:test';
import assert from 'node:assert/strict';
import {AgentRun} from './agent.mjs';
import {runEngine} from './engine.mjs';

test('the same engine request cannot reopen a decided approval',async()=>{
 const run=new AgentRun({provider:'aqeelos'}),calls=[];let stream;
 const aqeelos={engine:async(...args)=>calls.push(args),engineRun:async()=>new Response(new ReadableStream({start(c){stream=c}}))};
 const result=runEngine(run,{aqeelos,prompt:'Test',path:process.cwd()});
 async function emit(type,data={}){stream.enqueue(Buffer.from('data: '+JSON.stringify({type,...data})+'\n\n'));await new Promise(resolve=>setImmediate(resolve))}
 const ask=()=>emit('approval.request',{request_id:'same',command:'echo ok'});
 await emit('aqeelos.code',{handle:'demo'});await ask();
 await run.decide([...run.pending.keys()][0],'accept');await emit('approval.responded',{request_id:'same',choice:'once'});await ask();
 assert.equal(run.pending.size,0);assert.equal(run.events.filter(e=>e.type==='approval').length,1);assert.equal(calls.length,1);
 await emit('run.completed');stream.close();await result});
