// Boxes use the same short labels as the sentences. Layout needs only the open ends of a list:
// a stop contributes none, and both sides of a check can feed the next row.
import {flowText,productOf} from './flows-words.mjs';
import {REPLY,walk} from './flows-shape.mjs';
import {repliesTo,leaves} from './flows-turn.mjs';

const clip=(s,n)=>s.length>n?s.slice(0,n-1).replace(/\s\S{1,9}$/,'').trimEnd()+'…':s;
const cap=s=>s.charAt(0).toUpperCase()+s.slice(1);
const flat=parts=>parts.map(p=>p.t??p.text).join('');
const icon=icon=>({icon});
const logo=(app,tool)=>app==='web'?icon('globe'):typeof app==='string'?{app,...(productOf(app,tool)?{name:productOf(app,tool)}:{})}:icon('bolt');
const box=(id,pic,verb,text,extra={})=>({id,pic:[].concat(pic).filter((p,i,l)=>l.findIndex(q=>JSON.stringify(q)===JSON.stringify(p))===i),verb:clip(verb,20),text:clip(text||'Choose a value',60),...extra});
const groups=items=>Array.from({length:Math.ceil(items.length/3)},(_,i)=>items.slice(i*3,i*3+3));
function illustrations(view,who){
 const lines=new Map([...view.starts,...view.lines].map(l=>[l.id,l]));
 for(const l of view.lines)for(const id of l.holds||[])lines.set(id,{parts:[l.parts.at(-1)]});
 function start(s){
  const l=lines.get(s.id),app=s.app||s.platform,text=flat(l.parts).replace(/^(When|or) /,'');
  const pic=app?logo(app,s.tool):icon(s.on==='time'?'clock':s.on==='hand'?'hand':'bolt');
  if(s.on==='rows'&&s.at){
   const list=flat(l.sub).split(' where ')[0].replace(/^For each row in /,'');
   return box(s.id,pic,'For each row',list+' at '+l.parts.find(p=>p.key==='at').text)}
  if(s.on==='time'&&s.every)return box(s.id,pic,'Every',text.replace(/^every /i,''));
  if(s.on==='event'&&s.event==='message.in'&&app&&!s.chat&&!s.after||s.on==='webhook')return box(s.id,pic,'When',l.parts.find(p=>p.key)?.text);
  return box(s.id,pic,'When',cap(text))}
 function step(s,held){
  const id=s.id,l=lines.get(id),parts=l?.parts||[],text=flat(parts),value=k=>parts.find(p=>p.key===k)?.text;
  const holds=held?{holds:[held.id]}:{};
  switch(s.do){
   case 'if':{
    const pics=held?held.reads.map(r=>logo(r.app,r.tool)):l.pic;
    const check=view.check(s);
    return box(id,pics,'If',/^[\w.-]+\.\w+ /.test(check)?check:cap(check),holds)}
   case 'stop':return box(id,icon('stop'),leaves(view.flow).has(id)?who+' answers':'Stop',cap(value('why')||'Stay silent'),{quiet:true});
   case 'look':return box(id,s.reads.map(r=>logo(r.app,r.tool)),parts[0].t.trim(),flat(parts.slice(1)));
   case 'agent':return box(id,l.pic,value('agent'),(typeof s.title==='string'&&s.title.trim()?s.title.replace(/[_{}\u2014]/g,' '):value('job')).replace(/\.$/,''));
   case 'script':return box(id,l.pic,'Run',value('title')||value('run'));
   case 'ask':return box(id,l.pic,'Ask '+value('approver.users'),value('question'));
   case 'wait':return box(id,l.pic,s.until||s.before?'Wait until':'Wait',text.replace(/^Wait (until (it is )?)?/,''));
   case 'send':{
    const app=value('app'),place=value('to'),url=value('args.url');
    if(s.app===REPLY)return box(id,l.pic,held?held.options?'After your choice':'After your yes':'Reply',held?'Reply where they wrote':'Where they wrote',holds);
    if(held){
     const label=held.options?'After your choice':'After your yes';
     return box(id,l.pic,label,s.tool?text:place==='the contact'?app+' reply':place==='you'?'Tell you on '+app:app+' to '+place,holds)}
    if(url)return box(id,l.pic,'Send to',url);
    if(!s.tool)return box(id,l.pic,parts[0].t.startsWith('Post')?'Post':place==='you'?'Tell':'Send to',place==='you'?'You on '+app:cap(place));
    if(text.startsWith('Add a row to '))return box(id,l.pic,'Add to',parts.find(p=>p.kind==='place')?.text);
    if(value('tool'))return box(id,l.pic,value('tool'),cap(flat(parts.slice(1)).trim().replace(/^in /,'')));
    return box(id,l.pic,parts[0].t.trim(),flat(parts.slice(1)))}}}
 return {start,step}}

// A search belongs in the check only when the check actually uses the result.
function readsFrom(test,as){
 const [k,v]=Object.entries(test)[0];
 if(k==='not')return readsFrom(v,as);
 if(k==='and'||k==='or')return v.some(x=>readsFrom(x,as));
 const refs=k==='empty'?[v]:k==='found'?v:[v?.[0],v?.[1]?.ref];
 return refs.some(r=>typeof r==='string'&&r.split('.')[0]===as)}
function units(steps,draw){
 const list=[];
 for(let i=0;i<steps.length;i++){
  let s=steps[i],next=steps[i+1],held;
  if(s.do==='ask'&&next?.do==='send'||s.do==='look'&&next?.do==='if'&&s.reads.every(r=>readsFrom(next.test,r.as))){
   held=s;s=steps[++i]}
  const b=draw.step(s,held);
  if(s.do==='send'&&list.at(-1)?.kind==='send')list.at(-1).boxes.push(b);
  else list.push({kind:s.do,boxes:[b],...(s.do==='if'?{yes:units(s.then,draw),no:units(s.else,draw)}:{})})}
 return list}

export function pictureOf(input,options){
 const view=flowText(input,options),who=options?.names?.agent?.(view.flow.agent)||'The agent',draw=illustrations(view,who),starts=view.flow.starts.map(draw.start),rows=groups(starts),edges=[];
 const edge=(from,to,kind='down',label)=>edges.push({from,to,kind,...(label?{label}:{})});
 const ends=boxes=>boxes.map(({id})=>({from:id}));
 // a message the flow does not answer is not left alone: the agent has it, as always
 const steps=[...walk(view.flow.steps)].map(x=>x.step),chats=view.flow.starts.every(s=>s.on==='event'&&s.event==='message.in');
 const answered=id=>chats&&!steps.slice(0,steps.findIndex(s=>s.id===id)).some(s=>repliesTo(s))&&who+' answers as always';
 function connect(before,boxes){
  // Bring multiple paths together before fanning out again. A full set of criss-cross links
  // would also make a row of sends look like several different choices.
  if(before.length>1&&boxes.length>1){
   const join=box(boxes[0].id+':join',icon('bolt'),'Then',boxes.length===2?'Do both':'Do all '+boxes.length);
   rows.push([join]);connect(before,[join]);before=ends([join])}
  for(const {from,label} of before)boxes.forEach((b,i)=>edge(from,b.id,'down',i?null:label))}
 const single=u=>u.length===1&&u[0].kind!=='if'&&u[0].boxes.length===1;
 function fork(unit,row,more){
  const id=row[0].id,{yes,no}=unit;
  const end=(label)=>{const b=box(id+':end',icon('stop'),'End',answered(id)||'Nothing to do',{quiet:true});row.push(b);edge(id,b.id,'side',label)};
  const path=(label)=>[{from:id,label}];
  // A short alternative can sit on the right of the check, leaving the main path straight.
  if(!more&&(!yes.length||!no.length)){
   end(yes.length?'No':'Yes');return yes.length?drawList(yes,path('Yes'),false):drawList(no,path('No'),false)}
  if(single(no)||single(yes)){
   const right=single(no)?no:yes,other=right===no?yes:no,b=right[0].boxes[0];
   row.push(b);edge(id,b.id,'side',right===no?'No':'Yes');
   const down=drawList(other,path(right===no?'Yes':'No'),more);
   return right[0].kind==='stop'?down:[...down,...ends([b])]}
  // Downward labels share a position immediately below the box. Give the other label
  // the side exit, even when it just skips several rows and goes on after the check.
  if(!yes.length||!no.length){
   const skip=box(id+':skip',icon('branch'),'Continue','Skip this part',{quiet:true});
   row.push(skip);edge(id,skip.id,'side',yes.length?'No':'Yes');
   const down=drawList(yes.length?yes:no,path(yes.length?'Yes':'No'),more);
   return [...down,...ends([skip])]}
  // Keep two long, straight branches in columns. When one contains further forks, finish
  // that subtree before starting its sibling, so each still has the full three columns.
  if([...yes,...no].every(u=>u.kind!=='if'&&u.boxes.length===1)){
   const right=no[0].boxes[0];row.push(right);edge(id,right.id,'side','No');
   let a=path('Yes'),b=ends([right]);
   for(let i=0;i<Math.max(yes.length,no.length-1);i++){
    const left=yes[i],right=no[i+1],r=[];
    if(left){connect(a,left.boxes);r.push(...left.boxes);a=ends(left.boxes)}
    if(right){connect(b,right.boxes);r.push(...right.boxes);b=ends(right.boxes)}
    rows.push(r)}
   return [...(yes.at(-1).kind==='stop'?[]:a),...(no.at(-1).kind==='stop'?[]:b)]}
  const useFirst=single([no[0]]),right=useFirst?no[0].boxes[0]:box(id+':other',icon('branch'),'Otherwise','Take the other path');
  row.push(right);edge(id,right.id,'side','No');
  const a=drawList(yes,path('Yes'),more),b=drawList(useFirst?no.slice(1):no,ends([right]),more);
  return [...a,...b]}
 function drawList(list,before,more){
  for(const [i,u] of list.entries()){
   const bands=groups(u.boxes);connect(before,u.boxes);rows.push(...bands);
   before=u.kind==='if'?fork(u,bands[0],more||i<list.length-1):u.kind==='stop'?[]:ends(u.boxes)}
  return before}
 drawList(units(view.flow.steps,draw),ends(starts),false);
 return {rows,edges}}
