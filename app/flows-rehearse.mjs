// A flow that answers customers is tried with a few messages at once, before it is on: for each one who writes back (this flow, another one that is
// on, or the agent as always), whether you see it first, and what else it does. One example showed that it works, never whom it answers by mistake:
// two people who asked for a price got an apology for broken goods (a tester's customer, 2 Jan 2027). Nothing goes out.
import {findStep} from './flows-shape.mjs';
import {repliesTo,replyAhead,rivalsOf} from './flows-turn.mjs';
import {KINDS} from './flows-values.mjs';
import {sayFault} from './flows-words.mjs';

export const MOST=10;   // messages of one rehearsal
const low=x=>String(x||'').toLowerCase(),bare=k=>KINDS[k].replace(/^a /,''),CALLED=new Map(Object.keys(KINDS).filter(k=>k!=='text').map(k=>[bare(k),k]));
// One message in each line, the same one once.
export const linesOf=x=>{const seen=new Set();return (Array.isArray(x)?x:String(x||'').split('\n')).filter(t=>typeof t==='string').map(t=>t.replace(/\s+/g,' ').trim().slice(0,1000)).filter(t=>t&&!seen.has(low(t))&&seen.add(low(t))).slice(0,MOST)};
// "[picture] here is my receipt" is a picture with words under it, "[voice message]" one without.
export function messageOf(line,example){
 const m=/^\[([a-z ]{3,20})\]\s*/i.exec(line),kind=m&&CALLED.get(low(m[1]))||'text';
 return {...example,text:kind==='text'?line:line.slice(m[0].length).trim()||'['+bare(kind)+']',data:{...example.data,kind}}}
// What one run did for the person who wrote: its reply, the question to you in front of it, or the word that nobody answers. after = what you have to say yes to first.
function told(f,run){
 const out={reply:'',ask:'',silent:null,sends:[]};let asked='',later=false;
 for(const [id,x] of Object.entries(run.steps)){
  const s=findStep(f,id);if(!s)continue;
  if(s.do==='wait')later=true;
  else if(s.do==='ask'){asked=id;if(x.state==='skipped'&&replyAhead(f.steps,run.start.data?.platform))out.silent='you said no'}
  else if(s.do==='stop'&&s.silent&&!out.reply)out.silent=s.why||'';
  else if(s.do==='send'&&x.state==='would'){
   if(!later&&!out.reply&&repliesTo(s,run.start.data?.platform))Object.assign(out,{reply:id,ask:asked});
   else out.sends.push({id,later,after:asked})}}
 return out}
const answersOn=(f,start)=>f.starts.find(s=>s.on==='event'&&s.event==='message.in'&&(!s.platform||!start.platform||low(s.platform)===low(start.platform))&&String(s.chat||'')===String(start.chat||''));

// sendsOf(flow, run) -> what would go out, as the panel shows it: {at, app, name, to, text, tab, cells}. mark(flow, run): what this test stopped at stays known.
export function createRehearsal({store,test,mark,sendsOf,names}){
 const named=f=>'“'+String(f.name||'Another flow').slice(0,60)+'”';
 const verb=x=>(x.later?'later ':'')+(x.tab?'writes in '+x.tab:x.to?.startsWith('you')?'tells you on '+x.name:x.to?'writes to '+x.to+' on '+x.name:'saves in '+x.name);
 const and=l=>l.length<2?l.join(''):l.slice(0,-1).join(', ')+' and '+l.at(-1);
 // -> {row: what it comes to, run: this flow's own run, sends: what of it would go out}
 async function one(rec,flow,start,input,choice){
  const all=await store.list({agent:flow.agent}),r=rivalsOf(rec,flow,all).find(x=>x.at===start.id)||{before:[],after:[]};
  const play=async f=>{const run=await test(f,{...input,sid:(f===flow?start:answersOn(f,start)).id},{yes:true,choice,keep:false});return {f,run,...told(f,run)}};
  const [mine,...first]=await Promise.all([play(flow),...r.before.map(x=>play(x.live))]),says=x=>!!x.reply||x.silent!=null;
  let other=first.find(says);
  // the flows behind this one have their turn only when it says nothing
  if(!other&&!says(mine)&&mine.run.state!=='failed')for(const x of r.after){const y=await play(x.live);if(says(y)){other=y;break}}
  const who=other||(says(mine)?mine:null),agent=names.agent(flow.agent),list=await sendsOf(flow,mine.run),at=id=>list.find(x=>x.at===id);
  // the reply that another flow gives is not written, and nobody is asked about it: what stands behind that question does not happen either
  const also=mine.sends.filter(x=>!(other&&mine.ask&&x.after===mine.ask)).map(x=>({...at(x.id),later:x.later})).filter(x=>x.name);
  const reply=who?.reply?(who===mine?at(who.reply):(await sendsOf(who.f,who.run)).find(x=>x.at===who.reply))?.text||'':'';
  const bad=Object.entries(mine.run.steps).find(([,x])=>x.state==='failed'),more=also.length?and([...new Set(also.map(verb))]):'';
  const [tone,line]=bad&&!other?['bad',sayFault({...bad[1],step:bad[0]},{names,flow}).title]:
   !who?['quiet',agent+' answers as always'+(more?', and this flow '+more:'')]:
   other?['quiet',(other.reply?named(other.f)+' answers'+(other.ask?' after your yes':''):named(other.f)+' leaves it without an answer')+(more?', and this flow '+more:'')]:
   mine.reply?[mine.ask?'wait':'ok',(mine.ask?'Waits for your yes':'Answers by itself')+(more?', '+more:'')]:['quiet','Nobody answers'+(mine.silent?': '+mine.silent:'')+(more?', and this flow '+more:'')];
  return {run:mine.run,sends:[...who===mine&&mine.reply?[at(mine.reply)]:[],...also].filter(Boolean),
   row:{text:input.text,tone,line,reply:reply.slice(0,1500),...(other?{by:{id:other.f.id,name:other.f.name}}:{}),also:also.slice(0,4).map(({app,name,to,tab,text,cells,later})=>({app,name,to,tab,later,text:String(text||'').slice(0,600),cells:cells?.slice(0,12)}))}}}
 // Four at a time: each one thinks for itself, and ten in a row would take a minute.
 async function many(rec,flow,start,example,texts,choice){
  const rows=[],runs=[],sends=[];let next=0;
  await Promise.all(Array.from({length:Math.min(4,texts.length)},async()=>{while(next<texts.length){const i=next++,x=await one(rec,flow,start,messageOf(texts[i],example),choice);rows[i]={...x.row,text:texts[i]};runs[i]=x.run;sends[i]=x.sends}}));
  mark(flow,runs.find(x=>x.state==='failed')||runs[0]);return {rows,runs,sends}}
 return {one,many}}
// The start that a rehearsal uses: messages of people. Null when the flow has none.
export const talksAt=f=>f.starts.find(s=>s.on==='event'&&s.event==='message.in')||null;
// "2 wait for your yes, 1 goes to Donna": the whole at a glance
export function sumOf(rows,agent){
 const n=new Map();for(const x of rows){const k=x.tone==='wait'?['waits for your yes','wait for your yes']:x.tone==='ok'?['is answered by itself','are answered by themselves']:x.tone==='bad'?['stops','stop']:x.by?['goes to another flow','go to another flow']:x.line.startsWith(agent)?['goes to '+agent,'go to '+agent]:['gets no answer','get no answer'];const y=n.get(k[0])||n.set(k[0],{k,n:0}).get(k[0]);y.n++}
 return [...n.values()].map(({k,n})=>n+' '+k[n===1?0:1]).join(', ')}
