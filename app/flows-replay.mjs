// Follow only the path the new checks select. A stop ends the whole run, an empty side simply rejoins.
// Never carry over an answer from a different question or count an unavailable answer as a No.
import {checkFlow,checkTest,findStep,FlowFault,walk,usesFirst} from './flows-shape.mjs';

export function sameSettings(a,b){
 if(a===b)return true;
 if(!a||!b||typeof a!=='object'||typeof b!=='object'||Array.isArray(a)!==Array.isArray(b))return false;
 const keys=Object.keys(a);
 return keys.length===Object.keys(b).length&&keys.every(k=>Object.hasOwn(b,k)&&sameSettings(a[k],b[k]))}
const work=({title,...step})=>step;
const missing=()=>{throw new FlowFault('There is no saved answer to this question.')};
export function replay(input,runs,{from}={}){
 const {flow,gaps}=checkFlow(input),original=from&&checkFlow(from).flow,at={},moved=[],changed=new Set();
 const undecided=new Set(gaps.filter(g=>/^(test|where)(\.|$)/.test(g.key)).map(g=>g.at));
 for(const {step:s} of walk(flow.steps)){
  if(s.do==='if')at[s.id]={yes:0,no:0,of:0};
  if(original&&['agent','look','script','ask'].includes(s.do)){
   const old=findStep(original,s.id);
   if(!old||!sameSettings(work(s),work(old)))changed.add(s.id)}}
 let unknown=0;
 for(const run of runs){
  const start={...run.start,at:run.start?.at??run.at},scope={start};
  // Let checkTest short-circuit. An absent result matters only when a check actually reads it.
  if(!Number.isFinite(start.at))Object.defineProperty(start,'at',{get:missing});
  const visit=steps=>{
   for(const s of steps){
    const id=s.id,entry=run.steps?.[id],out=entry?.out;
    if(s.do==='stop')return false;
    if(s.do==='if'){
     if(undecided.has(id))missing();
     // who was here before cannot be asked again later: the same check gave its answer then
     const old=out?.took,kept=usesFirst(s.test)&&['then','else'].includes(old)&&sameSettings(s.test,findStep(original||flow,id)?.test);
     const yes=kept?old==='then':checkTest(s.test,scope),to=yes?'then':'else';
     at[id][yes?'yes':'no']++;at[id].of++;
     if((old==='then'||old==='else')&&old!==to)moved.push({run:run.id,at:id,from:old,to});
     if(!visit(s[to]))return false;
    }else if(s.do==='look'){
     if(changed.has(id))missing();
     for(const r of s.reads)if(out&&Object.hasOwn(out,r.as))scope[r.as]=out[r.as];else Object.defineProperty(scope,r.as,{get:missing});
    }else if(['agent','script','ask'].includes(s.do)){
     if(changed.has(id))missing();
     if(s.do==='ask'&&(entry?.state==='skipped'||!s.options&&out?.choice==='no'))return false;
     if(out&&Object.keys(out).length){
      scope[id]={...out};
      for(const k of Object.keys(s.gives||{}))if(!Object.hasOwn(out,k))Object.defineProperty(scope[id],k,{get:missing})
     }else Object.defineProperty(scope,id,{get:missing})}}
   return true};
  try{
   const source=flow.starts.find(s=>s.id===start.sid)||(!start.sid&&flow.starts.length===1?flow.starts[0]:null);
   if(source?.where&&undecided.has(source.id))missing();
   if(source?.where&&!checkTest(source.where,scope))continue;
   visit(flow.steps)
  }catch(e){if(!(e instanceof FlowFault))throw e;unknown++}}
 return {at,moved,unknown}}
