// The last things customers really wrote to an agent, for the try-out of a flow (flows-rehearse.mjs): an invented "how much is it?" shows that a flow
// works, yesterday's messages show whom it would answer. Read from the engine's own file, read only, and only for somebody who may read these chats.
import {saidBy} from './chat-review.mjs';
import {readFile,stat} from 'node:fs/promises';

const DAY=864e5;
// The agents that took a payment in the last half year (customer-tools.mjs writes each one down). A payment starts the flows of its own agent only: made in
// the chat of another one, a flow stood there, on, and never ran (2 Jan 2027).
export function paidAgents(file,{now=Date.now}={}){
 let mark='',all=new Set();
 return async()=>{const s=await stat(file).catch(()=>null),m=s?s.mtimeMs+'|'+s.size:'';
  if(m!==mark){const next=new Set();for(const l of (await readFile(file,'utf8').catch(()=>'')).split('\n'))try{const p=JSON.parse(l);if(p.ok&&p.agent&&Date.parse(p.at)>now()-180*DAY)next.add(p.agent)}catch{}mark=m;all=next}
  return all}}
// not: chats this person may not read. me: the agent's own person on that channel, who is no customer.
export async function pastMessages(file,{platform,not=[],me='',limit=5,now=Date.now(),open=null}){
 let rows;
 try{
  const Db=open||(await import('node:sqlite')).DatabaseSync,db=new Db(file,{readOnly:true});
  try{rows=db.prepare(`select m.session_id sid,cast(m.content as blob) content from messages m join sessions s on s.id=m.session_id where m.role='user' and s.source=? and m.timestamp>?
   and coalesce(s.chat_type,'') not in ('group','channel','thread','forum') and coalesce(s.user_id,'')<>? order by m.timestamp desc,m.id desc limit 300`).all(platform,(now-30*DAY)/1000,String(me||'-'))}finally{db.close()}}
 catch{return []}
 const hidden=new Set(not),out=[],each=new Map(),seen=new Set();
 for(const {sid,content} of rows){
  // as bytes: a message with a picture begins with a zero, and read as text it was empty
  const t=saidBy(Buffer.from(content||'').toString('utf8')).replace(/\s+/g,' ').trim(),k=t.toLowerCase();
  // one long talk with one person is no picture of a day
  if(hidden.has(sid)||t.length<3||t.length>400||/^[/[]/.test(t)&&t!=='[picture]'||seen.has(k)||(each.get(sid)||0)>1)continue;
  seen.add(k);each.set(sid,(each.get(sid)||0)+1);out.push(t);if(out.length===limit)break}
 return out}
