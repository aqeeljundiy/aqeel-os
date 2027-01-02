// The project list and one chat as aqeelOS shows them (28 Dec 2026). The list carries no messages, so it stays small however
// long the chats are; a chat carries its last messages. Keys and tokens in a copy that leaves this computer are hidden.
import {createHash} from 'node:crypto';
import {waitFields} from './chat-search.mjs';
import {displayCard} from './display-text.mjs';
import {redact} from './redact.mjs';
import {diffLines,stats} from './diff.mjs';
const live=r=>r.state==='running'||r.state==='waiting';
const lastOf=c=>c.messages?.[c.messages.length-1];
// when something last happened in a chat, and a short mark that changes whenever its content does
export const chatAt=c=>lastOf(c)?.time||c.at||0;
export const chatMark=c=>createHash('sha1').update(JSON.stringify(['copy2',c.historyId,redact(c.title),c.messages?.length||0,lastOf(c)?.time||0,String(lastOf(c)?.text||'').length,c.pinned,c.archived,c.goal,c.kind,(c.messages||[]).find(m=>m.compare?.chosen)?.compare.chosen])).digest('hex').slice(0,12);
// a schedule marks the title of its chats with a clock sign: the list draws that clock itself
const named=c=>{const t=redact(c.title),n=t.replace(/^\u23f1\ufe0f?\s*/,'');return {title:n,...(n===t?{}:{timed:true})}};
export function lightList(projects,runs=[]){const on=[...runs].filter(live);
 return projects.map(p=>{const chats=(p.chats||[]).map(c=>{const run=on.find(r=>r.chatId===c.id&&r.state==='waiting')||on.find(r=>r.chatId===c.id&&!r.cwd)||on.find(r=>r.chatId===c.id),last=lastOf(c),at=chatAt(c);
   return {id:c.id,historyId:c.historyId||c.id,...named(c),at,n:c.messages?.length||0,mark:chatMark(c),...(run?{busy:run.state,run:run.id,...waitFields(run)}:{}),...(last&&last.role!=='user'&&at>(c.seen||0)?{unread:true,...(last.role==='error'?{bad:true}:{})}:{}),...(c.pinned?{pinned:true}:{}),...(c.archived?{archived:true}:{}),...(c.temporary?{temporary:true}:{}),...(c.kind?{kind:c.kind}:{}),...(c.goal?{goal:redact(c.goal)}:{}),...(c.parent?{parent:c.parent}:{}),...(c.forkedFrom?{forkedFrom:c.forkedFrom}:{})}});
  return {id:p.id,name:p.name,path:p.path||'',at:Math.max(p.createdAt||0,p.versions?.[0]?.time||0,...chats.map(c=>c.at)),createdAt:p.createdAt||0,changes:p.versions?.length||0,chats,settings:p.settings||{},...(p.git?{git:true}:{}),...(p.repo?{repo:p.repo}:{}),...(p.live?{live:p.live}:{}),...(p.kind?{kind:p.kind}:{}),...(p.section?{section:p.section}:{}),...(p.archived?{archived:true}:{}),...(p.worktreeOf?{worktreeOf:p.worktreeOf}:{}),...(p.versions?.length?{edits:p.versions.slice(0,20).map(v=>v.time)}:{}),...(p.team?{team:{id:p.team.id,name:p.team.name||'',owner:p.team.owner||'',ownerName:p.team.ownerName||'',role:p.team.role||'',n:(p.team.members||[]).length}}:{})}})}
// one chat; copy: for aqeelOS to keep (keys hidden, what only this computer needs left out)
export function lightChat(c,{copy=false,max=400}={}){const all=c.messages||[],from=Math.max(0,all.length-max);
 const messages=all.slice(from).map((m,i)=>{if(!copy)return {...m,i:from+i};const {commands,billing,...rest}=m;
  const o=displayCard({...rest,i:from+i,steps:m.steps?.map(({out,...step})=>step)});
  o.text=(o.text||'').slice(0,60000);
  for(const v of o.compare?.variants||[])v.text=(v.text||'').slice(0,20000);
  return o});
 return {id:c.id,historyId:c.historyId||c.id,...named(c),at:chatAt(c),mark:chatMark(c),n:all.length,from,messages,...(c.goal?{goal:redact(c.goal)}:{}),...(c.kind?{kind:c.kind}:{}),...(c.pinned?{pinned:true}:{}),...(c.archived?{archived:true}:{}),...(c.temporary?{temporary:true}:{}),...(c.context&&!copy?{context:c.context}:{}),...(c.resultsDir&&!copy?{resultsDir:c.resultsDir}:{})}}

// the steps of a finished run, kept with its answer so the chat can still show them: what it ran, edited, used and thought.
// Short on purpose (they live in the workspace file): 80 steps, and only the end of what a command printed.
export function keptSteps(events=[]){const out=[];for(const e of events){const x={t:e.type,...(e.took?{ms:e.took}:{}),...(e.status&&e.status!=='completed'?{s:e.status}:{})};
  if(e.type==='command')out.push({...x,command:String(e.command||'').slice(0,300),...(e.output?{out:String(e.output).slice(-600)}:{}),...(typeof e.exitCode==='number'&&e.exitCode?{code:e.exitCode}:{})});
  else if(e.type==='file')out.push({...x,paths:(e.paths||[]).slice(0,20)});
  else if(e.type==='tool')out.push({...x,name:String(e.name||'').slice(0,80),detail:String(e.detail||'').slice(0,200)});
  else if(e.type==='thinking')out.push({...x,text:String(e.text||'').slice(0,800)});
  else if(e.type==='steer')out.push({...x,text:String(e.text||'').slice(0,600)})}
 return out.slice(-80)}
// lines added and removed per file: {path:[added,removed]}; a very long file is left out rather than slowing the answer down
export function lineStat(before,after,names){const out={};for(const n of names.slice(0,60)){const a=before?.[n]??null,b=after?.[n]??null;if(a===null&&b===null)continue;if(String(a||'').length+String(b||'').length>400000)continue;const s=stats(diffLines(a,b));out[n]=[s.added,s.removed]}return out}
