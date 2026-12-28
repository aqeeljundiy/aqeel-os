// The project list and one chat as aqeelOS shows them (28 Dec 2026). The list carries no messages, so it stays small however
// long the chats are; a chat carries its last messages. Keys and tokens in a copy that leaves this computer are hidden.
import {createHash} from 'node:crypto';
import {redact} from './team.mjs';
const live=r=>r.state==='running'||r.state==='waiting';
const lastOf=c=>c.messages?.[c.messages.length-1];
// when something last happened in a chat, and a short mark that changes whenever its content does
export const chatAt=c=>lastOf(c)?.time||c.at||0;
export const chatMark=c=>createHash('sha1').update(JSON.stringify([c.title,c.messages?.length||0,lastOf(c)?.time||0,String(lastOf(c)?.text||'').length,c.pinned,c.archived,c.goal,c.kind,(c.messages||[]).find(m=>m.compare?.chosen)?.compare.chosen])).digest('hex').slice(0,12);
export function lightList(projects,runs=[]){const on=[...runs].filter(live);
 return projects.map(p=>{const chats=(p.chats||[]).map(c=>{const run=on.find(r=>r.chatId===c.id&&!r.cwd)||on.find(r=>r.chatId===c.id),last=lastOf(c),at=chatAt(c);
   return {id:c.id,title:c.title,at,n:c.messages?.length||0,mark:chatMark(c),...(run?{busy:run.state,run:run.id}:{}),...(last&&last.role!=='user'&&at>(c.seen||0)?{unread:true}:{}),...(c.pinned?{pinned:true}:{}),...(c.archived?{archived:true}:{}),...(c.temporary?{temporary:true}:{}),...(c.kind?{kind:c.kind}:{}),...(c.goal?{goal:c.goal}:{}),...(c.parent?{parent:c.parent}:{}),...(c.forkedFrom?{forkedFrom:c.forkedFrom}:{})}});
  return {id:p.id,name:p.name,path:p.path||'',at:Math.max(p.createdAt||0,p.versions?.[0]?.time||0,...chats.map(c=>c.at)),createdAt:p.createdAt||0,changes:p.versions?.length||0,chats,settings:p.settings||{},...(p.git?{git:true}:{}),...(p.repo?{repo:p.repo}:{}),...(p.live?{live:p.live}:{}),...(p.kind?{kind:p.kind}:{}),...(p.section?{section:p.section}:{}),...(p.archived?{archived:true}:{}),...(p.team?{team:{id:p.team.id,name:p.team.name||'',owner:p.team.owner||''}}:{})}})}
// one chat; copy: for aqeelOS to keep (keys hidden, what only this computer needs left out)
export function lightChat(c,{copy=false,max=400}={}){const all=c.messages||[],from=Math.max(0,all.length-max);
 const messages=all.slice(from).map((m,i)=>{if(!copy)return {...m,i:from+i};const o={...m,i:from+i,text:redact(m.text).slice(0,60000)};delete o.commands;delete o.billing;
  if(o.compare)o.compare={...o.compare,variants:(o.compare.variants||[]).map(v=>({...v,text:redact(v.text).slice(0,20000)}))};return o});
 return {id:c.id,title:c.title,at:chatAt(c),mark:chatMark(c),n:all.length,from,messages,...(c.goal?{goal:c.goal}:{}),...(c.kind?{kind:c.kind}:{}),...(c.pinned?{pinned:true}:{}),...(c.archived?{archived:true}:{}),...(c.temporary?{temporary:true}:{}),...(c.context&&!copy?{context:c.context}:{}),...(c.resultsDir&&!copy?{resultsDir:c.resultsDir}:{})}}
