// A made-up outside world for the Flows tests: no network, no model. Every send is written to a file at once (appendFileSync), so a test can
// stop the process anywhere and still count what really left. It has the same contract as app/flows-steps.mjs:
//   run(step,ctx) -> {out,tokens?,ref?}   throws FlowFault      probe(step,ctx) -> 'sent' | 'not' | 'unknown'
// ctx: {flow,run,scope,dry,key}. key is the same for every try of one step of one run.
import {appendFileSync,readFileSync,existsSync} from 'node:fs';import path from 'node:path';
import {fillText,fillArgs,FlowFault} from '../../../app/flows-shape.mjs';
export const ANSWERS={a4:{score:82,reply:'Hi Ayu, I can send you the price list today.'},a2:{text:'Sales went up.',low:['Mug','Cup'],count:2,score:82},a1:{notes:'New look.',kind:'big'}};
export function world(dir,{fail=()=>null,answers=ANSWERS,looks={},delay=0,can=app=>app==='google'}={}){
 const file=path.join(dir,'world.jsonl'),calls=[];let busy=0,most=0;
 const sends=()=>existsSync(file)?readFileSync(file,'utf8').split('\n').filter(Boolean).map(l=>JSON.parse(l)):[];
 const W={calls,sends,most:()=>most,fail,tokens:0,after:null,before:null,
  async run(step,ctx){busy++;most=Math.max(most,busy);calls.push({do:step.do,at:step.id,run:ctx.run.id,app:step.app||step.reads?.[0]?.app,dry:!!ctx.dry,scope:JSON.parse(JSON.stringify(ctx.scope))});
   try{if(delay)await new Promise(r=>setTimeout(r,delay));const f=W.fail(step,ctx);if(f&&!f.late)throw f instanceof Error?f:new FlowFault(f.text||'It said no.',f);
    if(step.do==='look')return {out:Object.fromEntries(step.reads.map(r=>[r.as,looks[r.as]??[['Someone else','+62 811 0000 0000']]])),tokens:0};
    if(step.do==='agent'){W.tokens+=1200;return {out:answers[step.id],tokens:1200}}
    if(step.do==='script')return {out:answers[step.id],tokens:0};
    const to=step.tool?fillArgs(step.args,ctx.scope).value:fillText(step.to,ctx.scope).text,text=step.tool?'':fillText(step.text,ctx.scope).text;
    if(ctx.dry)return {out:{to,text},tokens:0};
    W.before?.(step,ctx);appendFileSync(file,JSON.stringify({key:ctx.key,run:ctx.run.id,at:step.id,app:step.app,to,text})+'\n');W.after?.(step,ctx);
    if(f?.late)throw new FlowFault(f.text||'No answer.',{safe:false,...f});
    return {out:{},tokens:0,ref:'msg-'+ctx.key}}
   finally{busy--}},
  async probe(step,ctx){if(!can(step.app))return 'unknown';return sends().some(s=>s.key===ctx.key)?'sent':'not'}};
 return W}
// a clock the test moves by hand
export const clock=(t=Date.UTC(2027,0,4,2,0,0))=>{const c=()=>c.t;c.t=t;c.add=ms=>{c.t+=ms};return c};
export const lead=(n=1,o={})=>({sid:'s1',kind:'webhook',key:'typeform:ev-'+n,contact:'+62 812 0000 '+String(1000+n),name:'Ayu '+n,text:'How much is it?',at:0,...o});
