// Only on the paired computer. No transcript index or copy. The browser's relay gets one
// redacted excerpt per matching chat, never tool output, attachments or private scratch.
import {redact} from './redact.mjs';
import {setImmediate as yieldToIO} from 'node:timers/promises';

export function waitFields(run){
 if(run.state!=='waiting')return {};
 const next=run.pending?.values().next().value,event=next?.event;
 const reason=next?.question?'question':event?.type||run.waitReason;
 return {waitReason:['approval','question','signin','limit'].includes(reason)?reason:'unknown',since:event?.time||run.since||0};
}

export async function searchChats(projects,query,canRead=p=>!p.owner){
 const q=String(query||'').trim().toLowerCase(),hits=[];
 if(q.length<2||q.length>160)return {hits};
 const words=(q.match(/"[^"]+"|[^"\s]+/g)||[]).map(w=>w.replace(/^"|"$/g,'').trim()).filter(Boolean);
 if(!words.length)return {hits};
 const deadline=performance.now()+140;
 let chars=0,count=0,partial=false;
 outer:for(const p of projects){
  if(!canRead(p)||p.archived||p.denied)continue;
  for(const c of p.chats||[]){
   if(c.temporary||c.archived||c.denied)continue;
   const messages=c.messages||[];
   for(let i=messages.length-1;i>=0;--i){
    if(++count%128===0)await yieldToIO();
    if(count>20000||performance.now()>deadline){partial=true;break outer}
    const m=messages[i];
    if(!['user','assistant'].includes(m.role)||m.hidden||typeof m.text!=='string')continue;
    // Skip oversized messages whole. A partial key must never slip past redaction.
    if(m.text.length>128000){partial=true;continue}
    if((chars+=m.text.length)>12000000){partial=true;break outer}
    const text=redact(m.text).replace(/\s+/g,' '),low=text.toLowerCase();
    if(!words.every(w=>low.includes(w)))continue;
    const at=Math.min(...words.map(w=>low.indexOf(w))),start=Math.max(0,at-50);
    hits.push({project:p.id,chat:c.id,i,at:m.time||0,snippet:(start?'…':'')+text.slice(start,start+224)+(text.length>start+224?'…':'')});
    break;
   }
  }
 }
 hits.sort((x,y)=>y.at-x.at);
 return {hits:hits.slice(0,24),partial:partial||hits.length>24};
}
