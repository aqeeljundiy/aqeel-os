// One agent hands a task to another and gets the answer back (26 Dec 2026; audit of 25 Dec, finding F7: there was no handover, so the
// person repeated everything to the second agent and the first never heard the result). The main agent calls ask_agent (engine plugin
// aqeelos-memory); this module decides, passes the task on with its context, and brings the answer back to the same chat.
//   who may    the owner or a verified team member in a private chat, for an agent they may use themselves; or the agent's own schedule,
//              for an agent it may edit (reader.mjs target, sharing.mjs levels). Never from a group, never for a stranger or a customer.
//   what goes  the task, the goal, what was decided, what must not be passed on. Keys and passwords are taken out.
//   one step   an agent that was handed something cannot hand it on (its chat id starts with "handover_").
//   the answer waits up to four minutes in the same reply; a longer one is sent to the chat it was asked in, when it is there.
// Each hand-over is a chat of its own with the second agent, recorded as the person's, and one line in DATA/handovers.jsonl.
import {appendFile,mkdir,stat,rename} from 'node:fs/promises';
import {randomBytes} from 'node:crypto';
import path from 'node:path';
import {base} from './sharing.mjs';

const ID=/^handover_/;
const KEYS=[[/\b(sk|pk|rk|ghp|gho|ghs|github_pat|xox[abprs]|AIza|ya29|hf|glpat|shpat|shpss)[-_.][\w\-.]{12,}/g,'[key left out]'],[/\bBearer\s+[\w.~+/-]{12,}=*/gi,'Bearer [key left out]'],[/\beyJ[\w-]{10,}\.[\w-]{10,}\.[\w-]{5,}/g,'[key left out]'],
 [/\b(password|passwd|kata sandi|api[_ -]?key|secret|token)(["']?\s*(?:[:=]|is|adalah)\s*["']?)[^\s"',;]{4,}/gi,'$1$2[left out]']];
export const withoutKeys=s=>KEYS.reduce((t,[r,to])=>t.replace(r,to),String(s||''));
const part=(v,n)=>withoutKeys(String(v||'').trim()).slice(0,n);

export function brief({from,person,task,goal,decided,not_to_share}){const p=person||'its own schedule',f=(h,v,n)=>{const t=part(v,n);return t?'\n\n'+h+'\n'+t:''};
 return '[Handed to you by '+from+', for '+p+']'+f('What to do:',task,12000)+f('What it is for:',goal,2000)+f('What was already decided or found out:',decided,8000)+f('Do not pass this on or mention it to anyone else:',not_to_share,2000)
  +'\n\nDo it with your own tools and rules, and reply with exactly what was asked for: your reply goes back to '+from+(person?', who tells '+person:'')+'. You cannot hand this on to another agent. If something is missing that only '+(person||'your owner')+' can decide, say what you need instead of guessing.'}

export function createAskAgent({DATA='',reader,own=async()=>{},turn,nameOf=async a=>a,deliver=async()=>{},log=m=>console.log(m),now=()=>Date.now(),waitMs=240e3,maxOpen=3,maxDay=40}){
 const all=new Map();   // id -> {agent,to,chat,at,done,text,error,waiting}
 const note=async e=>{if(!DATA)return;const f=path.join(DATA,'handovers.jsonl');await mkdir(DATA,{recursive:true});if((await stat(f).catch(()=>null))?.size>2e6)await rename(f,f+'.1').catch(()=>{});
  await appendFile(f,JSON.stringify({at:now(),...e})+'\n',{mode:0o600}).catch(()=>{})};
 const sweep=()=>{for(const [k,v] of all)if(now()-v.at>864e5)all.delete(k)};
 const answer=(id,e)=>e.error?{id,agent:e.to,name:e.name,error:e.name+' could not do it: '+e.error}:{id,agent:e.to,name:e.name,answer:e.text};
 // up to waitMs for the answer; still busy after that: say so, the answer then goes to the chat by itself
 async function wait(id,e){if(!e.done){e.waiting++;let t;await Promise.race([e.run,new Promise(r=>{t=setTimeout(r,waitMs)})]);clearTimeout(t);e.waiting--}
  return e.done?answer(id,e):{id,agent:e.to,name:e.name,working:true}}
 async function start(agent,chat,o={}){sweep();const me=base(agent),to=base(o.to);
  if([chat?.id,...(chat?.chain||[])].some(i=>ID.test(String(i||''))))return {error:'This task was handed to you. You cannot hand it on: do it, or reply with what you need.'};
  if(!to||to===me)return {error:to?'That is you. Do it yourself.':'Say which agent.'};if(!String(o.task||'').trim())return {error:'Say what the agent should do.'};
  const who=await reader.who({...chat,agent}),ok=await reader.target(who,agent,to,who.kind==='run'?'editor':'viewer');if(!ok.ok)return {error:ok.why};
  const mine=[...all.values()].filter(e=>e.agent===me);
  if(mine.filter(e=>!e.done).length>=maxOpen)return {error:maxOpen+' hand-overs are still being worked on. Wait for one to come back.'};
  if(mine.length>=maxDay)return {error:'You handed over '+maxDay+' tasks in the last day, which is the limit. Tell the person.'};
  const id='handover_'+randomBytes(9).toString('hex'),e={agent:me,to,name:await nameOf(to),chat,at:now(),done:false,waiting:0};all.set(id,e);
  if(who.uid)await own(id,who.uid);await note({id,from:me,to,for:who.kind==='run'?'(its own work)':who.name,chat:chat.id,task:part(o.task,200)});
  const text=brief({from:await nameOf(me),person:who.kind==='run'?'':who.name,task:o.task,goal:o.goal,decided:o.decided,not_to_share:o.not_to_share});
  e.run=Promise.resolve().then(()=>turn(to,id,text,who.uid||null)).then(t=>{e.text=withoutKeys(String(t||'').trim()).slice(0,12000)||'(no answer)'},x=>{e.error=String(x?.message||x).slice(0,300)}).then(async()=>{e.done=true;
   log('handover: '+me+' to '+to+(e.error?' failed: '+e.error:' done')+' in '+Math.round((now()-e.at)/1000)+' s');await note({id,done:true,ok:!e.error,seconds:Math.round((now()-e.at)/1000)});
   if(!e.waiting)await deliver({agent:me,chat,uid:who.uid||null,name:e.name,text:e.error?e.name+' could not do it: '+e.error:e.name+' answered:\n\n'+e.text}).catch(x=>log('handover: the answer of '+to+' was not sent on: '+x.message))});
  return wait(id,e)}
 async function check(agent,id){sweep();const e=all.get(String(id||''));if(!e||e.agent!==base(agent))return {error:'No hand-over with that id. It is older than a day, or aqeelOS started again in between: hand it over again.'};return wait(id,e)}
 return {start,check,open:()=>[...all.values()].filter(e=>!e.done).length}}
