// The whole of Flows as server.mjs puts it together, in an empty folder, with a fake at every door to the outside.
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';import {setTimeout as delay} from 'node:timers/promises';import {tmpdir} from 'node:os';import path from 'node:path';
import {createFlows} from '../../../app/flows-wire.mjs';import {createFlowStore} from '../../../app/flows-store.mjs';
import {createQuestions} from '../../../app/questions.mjs';import {GOOGLE_TOOLS} from '../../../app/google-tools.mjs';

export const a='donna',cfg={mcp_servers:{notion:{},disabled:{enabled:false}},terminal:{ssh_user:'ag-donna'}};
export const called=(text,structured=null)=>({status:200,json:{ok:true,text,structured}});
export async function temp(t){
 const dir=await mkdtemp(path.join(tmpdir(),'flow-wire-'));
 t.after(()=>rm(dir,{recursive:true,force:true,maxRetries:3}));return dir}
export async function until(fn){for(let i=0;i<200;i++){const r=await fn();if(r)return r;await delay(15)}assert.fail('Timed out waiting for the fake')}
export async function app(t,live=true,extra={}){
 const DATA=await temp(t),logs=[],sent=[],now=()=>Date.parse('2027-01-02T16:00:00Z');
 const questions=createQuestions({DATA,now:extra.now||now,log(){}}),store=createFlowStore({DATA,now,log(){}});
 const args={DATA,HERMES_HOME:DATA,live,now,log:x=>logs.push(x),questions,issues:{policy:async()=>({owner:{telegram:'27'}})},
  lockedAgent:(_,st)=>!!st[a]?.safe,agentName:()=> 'Donna',agentOps:{tools:{call:async()=>called('ok')}},googleTools:{TOOLS:GOOGLE_TOOLS},
  users:{load:async()=>{},can:()=>true,canOn:()=>true,byId:id=>({id}),mayUse:()=>true,level:()=> 'owner',readable:()=>({rest:true,not:['hidden']}),agentOwner:()=> 'owner',people:()=>[]},listAgents:async()=>[a],
  connections:{list:async()=>[]},channelList:async()=>[],connectors:{plan:async()=>[]},origin:()=> 'https://app.example',tz:()=> 'UTC',
  readBody:async r=>JSON.stringify(r.b),send:(r,status,body)=>Object.assign(r,{status,body}),
  relay:{sendAs:async(...x)=>{sent.push(x);return {ok:true}}},kirimdev:{lines:async()=>({})},wireOptions:{exists:async()=>true,config:async()=>cfg,schemas:async()=>[]},...extra};
 const R={DATA,logs,sent,questions,store,F:createFlows(args),boot:async()=>{R.F=createFlows(args);await R.F.resume()}};
 R.draft=async(f,chat='c1')=>{const r=await R.F.say.call(a,{action:'draft',flow:f},{chat,by:'Donna'});assert.equal(r.isError,false,r.text);return JSON.parse(r.text).flow};
 R.http=async(id,act='',b)=>{const p='/ui/flows'+(id?'/'+id:'')+act,url=new URL(p,'https://app.example'),r={};
  await R.F.routes({method:b?'POST':'GET',headers:{'x-hui':'1'},b},r,url.pathname,url,{id:'owner',name:'Me'});return r};
 R.go=async(...args)=>{const r=await R.http(...args);assert.equal(r.status,200,JSON.stringify(r.body).slice(0,350));return r.body};
 R.on=async f=>{const id=await R.draft(f);await R.go(id,'/save',{});await R.go(id,'/on',{on:true});return id};
 R.open=async()=> (await questions.list()).filter(x=>x.state==='open');
 return R}
