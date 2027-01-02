import {mask} from './redact.mjs';

// A display copy never becomes the editable value. Keep the original on the pending item.
export function displayCard(item){
 let hidden=false;
 function copy(v,key){
  if(typeof v==='string'&&!/^(id|key|sendId|turnId|chatId|projectId|historyId|runId)$/.test(key)){
   const m=mask(v);hidden||=m.hidden;return m.text}
  if(Array.isArray(v))return v.map(x=>copy(x));
  if(v&&typeof v==='object')return Object.fromEntries(Object.entries(v).map(([k,x])=>[k,copy(x,k)]));
  return v}
 const shown=copy(item);return hidden?{...shown,hidden:true}:shown}
export const displayEvent=e=>['approval','question','steer'].includes(e.type)?displayCard(e):e;
