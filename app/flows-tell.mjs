// A flow waits for your yes, or it is broken, and you are not looking: one short message to the person who decides, where this agent already
// writes to them, with a link. The bell alone was not enough: "let me see it first" left a customer waiting until somebody opened aqeelOS (2 Jan 2027).
// It names the flow and its question, never the message of a customer. One message for all that waits, two an hour at most, none at night.
import path from 'node:path';
import {readStore,updateStore} from './store.mjs';
const MIN=60e3,plain=s=>String(s||'').replace(/(?:https?:\/\/|www\.)\S+/gi,'[link]').replace(/\s+/g,' ').trim();

// reach(agent,user,text,key) -> the channel it went out on, or null when this person has no account there. hour(tz) -> 0 to 23
export function createFlowTell({DATA,questions,store,reach,origin,hour,now=Date.now}){
 const file=path.join(DATA,'flows','told.json');
 async function words(r,open){
  const asks=[],rest=[];
  for(const q of open){
   const key=q.issue.split('|')[2],run=key.startsWith('run_')&&await store.getRun(r.id,key);
   if(run?.state==='asked')asks.push(run.ask.question);else rest.push(q.question.startsWith(r.name+': ')?q.question.slice(r.name.length+2):q.question)}
  const one=plain(asks[0]).slice(0,160);
  return [...new Set(rest),...(asks.length>1?[asks.length+' questions wait for your answer']:asks.length?[one]:[])].join('. ')}
 async function tick(){
  const flows=new Map();
  for(const q of await questions.list())if(q.state==='open'&&q.kind==='app'&&q.issue?.startsWith('flow|')){const id=q.issue.split('|')[1];flows.set(id,[...flows.get(id)||[],q])}
  const told=await readStore(file,{});
  for(const [id,open] of flows){
   const r=await store.get(id),f=r?.live||r?.draft,was=told[id];
   if(!f||r.removed||!open.some(q=>!was?.seen.includes(q.qid)&&q.created+f.approver.remindAfterMin*MIN<=now())||now()-(was?.at||0)<30*MIN)continue;
   const h=hour(f.tz);if(h<7||h>=22)continue;
   const text=r.name+': '+await words(r,open)+'\n'+String(origin()).replace(/\/$/,'')+'/#/automations/flows/'+id,at=now();
   // written down first: a reminder that is missing is better than one that comes again after each restart
   await updateStore(file,{},db=>{for(const k of Object.keys(db))if(!flows.has(k))delete db[k];db[id]={at,seen:open.map(q=>q.qid)}},{mode:0o600,pretty:0});
   for(const user of f.approver.users.slice(0,5))await reach(r.agent,user,text,'tell|'+id+'|'+at)}}
 return {tick}}
