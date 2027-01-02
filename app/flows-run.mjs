// Flows (2 Jan 2027). The saved steps are the program counter. The only clock is the one passed in.
// A failed save aborts this pass. The next tick always starts with the last committed run.
import {randomBytes} from 'node:crypto';
import {RUN_OPEN,FlowFault,checkFlow,ready,checkTest,walk,fillText,valueOf,showText,same,REPLY,sendsTo,keySites,editsValue,findStep,momentOf,usesFirst,FIRST,isEmpty,unnamed,spoken} from './flows-shape.mjs';
import {sameSettings} from './flows-replay.mjs';
import {mapped} from './flows-values.mjs';
import {localParts} from './tz.mjs';
import {repliesTo,replyAhead,onlyForReply,goesFirst,stand} from './flows-turn.mjs';
import {mask} from './team-view.mjs';

const MIN=60e3,delays=[1,5,15],lost=s=>['signin','access','off'].includes(s?.reason);
const ANSWERED={agent:'The agent answered, so this flow did not write back.',other:'Another flow answered, so this one did not write back.'};
// how long a flow waits for one that goes first and is slow
const PATIENCE=120e3;
// one person in one chat on one channel: the same number can be somebody else on another one
const sameChat=(a,b)=>a.sid===b.sid&&a.data?.platform===b.data?.platform&&a.data?.chat===b.data?.chat&&same(a.contact,b.contact);
const removed=(rec,r)=>!rec||rec.removed||rec.generation!==r.generation;
const open=r=>RUN_OPEN.includes(r.state),finished=s=>['sent','done','would'].includes(s?.state);
const problem=(status,message)=>{throw Object.assign(Error(message),{status})};
function queue(){let tail=Promise.resolve();return fn=>{const p=tail.then(fn);tail=p.catch(()=>{});return p}}
function wake(s,at,tz,scope){
 const long=(s.minutes||s.hours*60||s.days*1440||0)*MIN;
 if(s.before){
  const v=valueOf(s.before,scope),m=momentOf(v,tz);
  if(m==null)throw new FlowFault('"'+s.before.split('.').pop()+'" is not a date with a time.',{reason:'value',need:s.before,want:isEmpty(v)?'':'date'});
  return m<=at?null:m-long}   // null: it is over, a reminder makes no sense any more
 if(!s.until)return at+long;
 // Walk real minutes, including a repeated hour, past a clock change that skips the requested time.
 const fmt=new Intl.DateTimeFormat('en-GB',{timeZone:tz,hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
 for(let t=at-at%MIN+MIN;t<at+3*864e5;t+=MIN)if(fmt.format(t)===s.until)return t;
 throw new FlowFault('This time does not occur in the next three days.',{reason:'value'})}

// A failed run goes on with a newer version of its flow. What it did is kept as far as it is still the same. Something that went out is never sent a
// second time: when a send is gone or goes somewhere else now, or a step before it changed, the run stays with the version it began with.
const bare=({title:_,then:__,else:___,...s})=>s;
// everything that stands behind a question, and on which side of which check
const behind=(flow,id)=>{const all=[...walk(flow.steps)];return all.slice(all.findIndex(w=>w.step.id===id)+1).map(w=>[w.parent?.id||'',w.side,bare(w.step)])};
function onto(r,from,to,checks){
 const start=to.starts.find(s=>s.id===r.start.sid&&s.on===r.start.kind),went=Object.entries(r.steps).some(([,s])=>['sent','unsure'].includes(s.state)),steps={};
 if(!from||!start)return;
 let keep=true;
 for(const [id,x] of Object.entries(r.steps)){
  const a=findStep(from,id),b=findStep(to,id),sent=x.state==='sent';
  if(sent?!(b?.do==='send'&&['app','tool','to'].every(k=>a?.[k]===b[k])):!(a&&b&&sameSettings(bare(a),bare(b)))){if(went)return;keep=false}
  if(keep)steps[id]=x}
 const values=sameSettings(from.starts.find(s=>s.id===start.id)?.map,start.map)?r.start:{...r.start,...mapped(r.start.data||{},start.map),id:r.start.id};
 if(went&&values!==r.start)return;
 // A yes was for what stood behind the question then. Is anything there different now, the person is asked again: "the price is 100" got a yes, the send
 // broke, somebody made it 999, and Try Again sent that (review, 2 Jan 2027).
 const old=Object.keys(steps).find(id=>findStep(to,id)?.do==='ask'&&steps[id].state==='done'&&(values!==r.start||!sameSettings(behind(from,id),behind(to,id))));
 if(old){if(went)return;let cut=false;for(const id of Object.keys(steps))if(cut||=id===old)delete steps[id];delete r.answeredBy}
 Object.assign(r,{version:to.version,steps,start:values});
 if(Object.keys(checks||{}).length)r.checks=checks;else delete r.checks}

const runners=new WeakMap();
export function createFlowRunner({store,steps,now,notify,trouble,paused=()=>false,log=console.warn}){
 const channel=store.channel||store;
 const work=runners.get(channel)||{commands:queue(),listeners:new Set(),dirty:false,lanes:new Map(),flying:new Set(),awaited:new Set()};
 runners.set(channel,work);
 const warn=e=>log(mask(e?.message||e));
 async function tell(fn,...a){try{await fn?.(...a)}catch(e){warn(e)}}
 const changed=r=>{for(const fn of work.listeners)void tell(fn,structuredClone(r))};
 const on=fn=>{work.listeners.add(fn);return ()=>work.listeners.delete(fn)};
 const note=(kind,r,step,text)=>tell(notify,{kind,flow:r.flow,run:r.id,step,text:mask(text)});
 const day=f=>localParts(now(),f.tz).day;
 async function limit(r,d,what,step){if(await store.notice(r.flow,d,what))await note('limit',r,step,what==='tokens'?'The limit for tokens was reached today.':'It started often today and reached its limit, '+(r.start.kind==='rows'?'the rest goes on tomorrow':'it starts again tomorrow'))}
 async function save(r,move=false){
  if(!open(r))r.endedAt=now();
  if(!r.dry){await store.putRun(r,move);changed(r);if(!open(r))await store.endRun(r);if(work.awaited.delete(r.id))void tick().catch(warn)}
  return r}
 function make(f,{key,hops=0,turn,...start},dry=false){
  const id='run_'+randomBytes(12).toString('hex'),at=now();start.at??=at;
  return {id,flow:f.id,version:f.version,keys:[String(key||start.id||id)],at,day:day(f),state:'waiting',dry,hops,...(turn?{turn}:{}),start,steps:{},tokens:0,charges:{},why:''}}
 function command(fn){return work.commands(async()=>{const result=await fn();work.dirty=true;return result})}
 const start=(id,input)=>command(async()=>{
  const rec=await store.get(id);if(!rec?.on||rec.removed)return {dropped:'off'};
  const f=rec.live,r=make(f,input),key=r.keys[0],s=f.starts.find(s=>s.id===input.sid);
  if(rec.generation)r.generation=rec.generation;
  if(r.hops>=3||input.id!=null&&await store.sentBefore(s?.platform||s?.app,input.id))return {dropped:'loop'};
  if(await store.hasKey(id,key))return {dropped:'same'};
  if(f.group&&input.kind==='event'&&input.contact){
   r.groupUntil=r.at+f.group.waitSec*1000;
   const prior=(await store.openRuns()).find(x=>x.flow===id&&x.generation===r.generation&&x.version===r.version&&x.groupUntil>r.at&&sameChat(input,x.start));
   if(prior){prior.keys.push(key);prior.start.text=[prior.start.text,input.text].join('\n');if(input.data?.kind&&input.data.kind!=='text'){const pics=[...prior.start.data.pics||[],...input.data.pics||[]].slice(0,6);prior.start.data={...prior.start.data,kind:input.data.kind,...(pics.length?{pics}:{})}}prior.groupUntil=r.groupUntil;
    await save(prior);return {run:prior,joined:true}}}
  // Of messages only those count that something was sent for. A shop gets hundreds that its checks let go by, and the one after the limit would be answered
  // without your yes.
  if((await store.used(id,r.day))[input.kind==='event'?'did':'starts']>=f.limits.startsPerDay){await limit(r,r.day,'starts');return {dropped:'limit'}}
  if(Object.keys(rec.checks||{}).length)r.checks=rec.checks;
  if(!await store.claim(r))return {dropped:'same'};
  changed(r);return {run:r}});

 async function current(flow,id){
  const r=await store.getRun(flow,id);if(!r)problem(404,'This run is gone.');
  if(removed(await store.get(flow),r))problem(409,'This flow was removed.');
  return r}
 function resolveAsk(r,{choice,text,step},by){
  const q=r.ask;
  if(!q||r.state!=='asked'||step&&step!==q.step)problem(409,r.answeredBy?r.answeredBy+' already answered.':'This question is closed.');
  if(q.endAt<=now())problem(409,'This question expired.');
  if(!q.options)choice=String(choice).toLowerCase();
  if(!(q.options||['yes','no']).includes(choice))problem(400,'That choice is not on the list.');
  const no=!q.options&&choice==='no';
  r.steps[q.step]={state:no?'skipped':'done',at:q.at,ms:now()-q.at,out:{choice,text:q.edit&&text!=null?String(text):q.text,by}};
  delete r.ask;r.answeredBy=by;r.state=no?'skipped':'waiting';r.why=no?by==='test'?'With a no nothing more happens.':by+' said no.':''}
 const answer=(flow,id,a,by)=>command(async()=>{const r=await current(flow,id);resolveAsk(r,a,by);return save(r)});
 const again=(flow,id,{sure}={},by)=>command(async()=>{
  const r=await current(flow,id);
  if(r.trimmed||!['failed','unsure'].includes(r.state))problem(409,'This run cannot be tried again.');
  if(r.state==='unsure'){
   if(!['sent','send'].includes(sure))problem(400,'Say whether it was sent or should be sent now.');
   const [k,s]=Object.entries(r.steps).find(([,s])=>s.state==='unsure');
   if(sure==='sent')r.steps[k]={state:'sent',at:s.at,by,out:{}};else delete r.steps[k]}
  else for(const [k,s] of Object.entries(r.steps))if(s.state==='failed')delete r.steps[k];
  // The flow was put right meanwhile: this run goes on with the saved version, if nothing that went out already stands in the way.
  const rec=await store.get(flow),from=r.version;
  if(r.state==='failed'&&rec.live&&rec.live.version!==from)onto(r,await store.flowAt(flow,from),rec.live,rec.checks);
  delete r.endedAt;r.state='waiting';r.why='';r.againBy=by;await save(r,r.version!==from);return {...r,old:rec.live?.version>r.version}});
 async function halt(r,why){r.state='stopped';r.why=why;delete r.ask;return save(r)}
 const stop=(flow,id,by)=>command(async()=>{const r=await current(flow,id);if(!open(r))problem(409,'This run already ended.');return halt(r,'Stopped by '+by+'.')});
 async function questions(r){
  const q=r.ask;
  if(q.endAt<=now()){r.steps[q.step]={state:'skipped',at:q.at,ms:now()-q.at};delete r.ask;r.state='skipped';r.why='Nobody answered.';await save(r)}
  else if(!q.reminded&&q.remindAt<=now()){q.reminded=true;await save(r);await note('remind',r,q.step,q.question)}}

 // Probe the exact same step key after either a lost response or a restart. Only positive evidence of
 // absence permits another attempt. A failed probe is just as uncertain as a failed send.
 async function probe(s,ctx){try{return await steps.probe(s,ctx)}catch(e){warn(e);return 'unknown'}}
 function fault(s,x,e,dry){
  const f=e instanceof FlowFault?e:new FlowFault(String(e?.message||e),{app:s.app,safe:s.do!=='send'});
  const out={...x,error:mask(f.message),cause:f.cause,reason:f.reason,app:f.app,agent:f.agent,safe:f.safe,retry:f.retry,...(f.need?{need:f.need}:{}),...(f.want?{want:f.want}:{})};
  if(!dry&&s.do==='send'&&!f.safe)return {...out,state:'unsure'};
  if(!dry&&f.safe&&lost(f))return {...out,state:'paused'};
  if(!dry&&f.safe&&f.retry&&x.try<=delays.length)return {...out,state:'paused',retryAt:now()+delays[x.try-1]*MIN};
  return {...out,state:'failed'}}
 // Two flows can write back to the same message. It gets one answer. A flow that comes to its reply, or to a question to you about one, waits until those that
 // go first have said no: 'other' one of them has the message, 'wait' not yet, '' it is free. A slow one loses its turn, but not one that asks you first.
 async function ahead(f,r){
  const me=await store.get(f.id),mine=x=>x.keys?.some(k=>r.keys.includes(k));let all;
  for(const rec of me?(await store.list({agent:f.agent})).filter(x=>x.id!==f.id&&x.on&&x.live&&goesFirst(x,me)<0).sort(goesFirst):[]){
   all??=await store.openRuns();
   const run=all.find(x=>x.flow===rec.id&&mine(x))||(await store.runs(rec.id,{limit:20})).find(mine),g=run&&await store.flowAt(rec.id,run.version);
   const {say,care}=g?stand(g,run):{say:'no'};
   if(say==='no'||say!=='yes'&&!care&&!(run.groupUntil>now())&&now()-r.at>=PATIENCE)continue;
   if(say==='yes')return 'other';
   work.awaited.add(run.id);r.why='It waits for “'+String(rec.live.name||'a flow').slice(0,60)+'”, which goes first.';return 'wait'}
  return ''}
 // The flow that has it takes it on disk before anything goes out. The others do only the rest of their work.
 const replies=new Map();
 async function claim(f,r){
  const key=(a,k)=>a+'|'+k;
  if(r.keys.every(k=>replies.has(key(f.agent,k))&&replies.get(key(f.agent,k))!==r.id))return false;
  for(const k of r.keys)if(!replies.has(key(f.agent,k)))replies.set(key(f.agent,k),r.id);
  for(const k of replies.keys()){if(replies.size<=5000)break;replies.delete(k)}
  for(const x of await store.openRuns())if(x.id!==r.id&&!x.turn&&x.keys.some(k=>r.keys.includes(k))&&x.keys.every(k=>replies.has(key(f.agent,k))&&replies.get(key(f.agent,k))!==x.id)&&(await store.get(x.flow))?.agent===f.agent)await store.markTurn(x.flow,x.id,'other');
  return true}
 async function perform(s,f,r,scope,taken){
  if(s.app===REPLY)s={...s,app:sendsTo(s,r)};
  const id=s.id,prev=r.steps[id],send=s.do==='send',ctx={flow:f,run:r,scope,dry:r.dry,key:r.id+':'+id};
  if(prev?.state==='sending'){
   const answer=await probe(s,ctx);
   if(answer!=='not'){
    r.steps[id]=answer==='sent'?{...prev,state:'sent',out:{}}:{...prev,state:'unsure',error:'It may already have been sent.'};
    await save(r);return}}
  // aqeelOS went away while a script or an agent with tools was at work. It may have done its work already, so only a person starts it again.
  if(prev?.state==='running'&&!r.dry&&(s.do==='script'||s.do==='agent'&&s.mode==='work')){
   r.steps[id]=fault(s,prev,new FlowFault('aqeelOS restarted while this step was at work, so it may have done its work already. Look before you try it again.',{app:s.do,agent:s.agent||f.agent,reason:'stopped',safe:false}),false);
   await save(r);return}
  const d=day(f);
  if(!r.dry&&s.do==='agent'&&(await store.used(f.id,d)).tokens>=f.limits.tokensPerDay){
   r.steps[id]={...prev,state:'paused',reason:'limit',day:d,at:now(),error:'The daily token limit was reached.'};
   await save(r);await limit(r,d,'tokens',id);return}
  if(paused())return;
  if(send&&!r.dry){const rec=await store.get(r.flow);if(removed(rec,r)||!rec.on)return}
  const x={at:now(),try:(prev?.try||0)+1,state:send?'sending':'running'};
  r.steps[id]=x;await save(r);
  if(taken?.()){r.steps[id]={state:'skipped',at:x.at,out:{}};r.why=ANSWERED[r.turn];await save(r);return}
  if(paused()){if(prev)r.steps[id]=prev;else delete r.steps[id];await save(r);return}
  let result,error;
  try{result=await steps.run(s,ctx);if(!result||!Object.hasOwn(result,'out'))throw Error('The step returned no result.')}
  catch(e){error=e||Error('The step failed.')}
  x.ms=now()-x.at;x.tokens=Number(error?.tokens??result?.tokens)||0;
  if(x.tokens){
   r.tokens+=x.tokens;r.charges[d]=(r.charges[d]||0)+x.tokens;
   const usd=error?.usd??result?.usd,c=r.costs??={};c[d]=Number.isFinite(usd)&&c[d]!==null?(c[d]||0)+usd:null}
  if(error){
   r.steps[id]=fault(s,x,error,r.dry);
   if(r.steps[id].state==='unsure'){
    const answer=await probe(s,ctx);
    if(answer==='sent')r.steps[id]={...x,state:'sent',out:{}};
    if(answer==='not'){
     // A proven absence allows one fresh send. Repeated failures still obey the stated retry policy.
     if(x.try===1){r.steps[id]={...x,state:'paused'};return perform(s,f,r,scope,taken)}
     r.steps[id]=fault(s,x,new FlowFault(error.message,{...error,safe:true}),false)}}}
  else r.steps[id]={...x,state:send?r.dry?'would':'sent':result.left?'would':'done',out:result.out??{},...(send&&!r.dry?{ref:result.ref,app:s.app,sentAt:now()}:{})};
  await save(r)}

 // A check that asks whether somebody was here before remembers them in the same write, so two messages at once are not both the first. Only when it
 // made the difference: somebody who would have been first but stopped at another part of the check still is, the next time.
 function decide(s,f,r,scope){
  if(!usesFirst(s.test))return checkTest(s.test,scope);
  if(r.dry)return checkTest(s.test,{...scope,[FIRST]:()=>true});
  return store.first(f.id,r.id,(isNew,mark)=>{
   const met=[],say=off=>checkTest(s.test,{...scope,[FIRST]:(ref,who,days)=>{const k=s.id+' '+ref,y=!off&&isNew(k,who);if(y)met.push([k,who,days]);return y}});
   const yes=say();if(met.length&&say(true)!==yes)met.forEach(x=>mark(...x));return yes})}

 // Every entry point comes here. Reuse a saved branch as well as saved tool results. Adjacent sends
 // are one group: attempt all the destinations before deciding whether it is safe to go further.
 async function advance(f,r,agent,yes=false,choice){
  const scope={start:r.start},platform=r.start.data?.platform;r.state='running';r.why='';delete r.groupUntil;
  // Somebody else answers this person. Until the first wait: what comes after it is a follow-up of its own. A reply you said yes to still goes, you saw it.
  let later=false;const held=()=>!later&&!r.answeredBy&&!!ANSWERED[r.turn];
  const free=()=>r.dry||later||r.answeredBy||r.start.kind!=='event'||!platform;
  const lost=async()=>{if(held())return 'yes';if(free())return '';const x=await ahead(f,r);if(x==='wait')return x;if(!x&&await claim(f,r))return '';r.turn='other';return 'yes'};
  async function walk(list,after=[]){
   for(let i=0;i<list.length;i++){
    const s=list[i],id=s.id,old=r.steps[id],at=now();
    if(paused())return 'waiting';
    if(s.do==='stop'){r.steps[id]={state:'done',at,out:{why:s.why}};r.why=s.why;return 'silent'}
    if(s.do==='if'){
     if(!finished(old)){
      try{r.steps[id]={state:'done',at,out:{took:await decide(s,f,r,scope)?'then':'else'}}}
      catch(e){r.steps[id]=fault(s,{at},e,r.dry);return 'failed'}
      await save(r)}
     const took=r.steps[id].out.took;if(took==='same')continue;
     const state=await walk(s[took],[...list.slice(i+1),...after]);if(state)return state;continue}
    if(s.do==='wait'){
     if(finished(old)){later=true;continue}
     let until=old?.until;
     if(until==null)try{until=wake(s,at,f.tz,scope)}catch(e){r.steps[id]=fault(s,{at},e,r.dry);return 'failed'}
     if(until===null&&!r.dry){r.steps[id]={state:'done',at,out:{late:true}};r.why='The time was already over.';return 'silent'}
     until??=at;
     if(!r.dry&&at<until){r.steps[id]={state:'waiting',at:old?.at??at,until};return 'waiting'}
     r.steps[id]={state:'done',at:old?.at??at,until,ms:at-(old?.at??at)};later=true;await save(r);continue}
    if(s.do==='send'){
     const batch=[];
     for(;i<list.length&&list[i].do==='send';i++){
      const dest=list[i],x=r.steps[dest.id];
      const reply=repliesTo(dest,platform);
      const gone=reply&&(!x||x.state==='paused')?await lost():'';
      if(gone==='wait')return 'waiting';
      if(gone){r.steps[dest.id]={state:'skipped',at,out:{}};r.why=ANSWERED[r.turn];await save(r)}
      else if(!finished(x)&&!['failed','unsure','skipped'].includes(x?.state)&&!(x?.retryAt>now()))await perform(dest,f,r,scope,reply?held:null);
      const saved=r.steps[dest.id];if(!saved||saved.state==='sending')return 'waiting';batch.push(saved.state)}
     i--;
     for(const state of ['unsure','failed','paused'])if(batch.includes(state))return state;
     continue}
    if(!finished(old)){
     if(s.do==='ask'){
      // nobody is asked about a reply that is no longer needed
      const gone=replyAhead([...list.slice(i+1),...after],platform)?await lost():'';
      if(gone==='wait')return 'waiting';
      if(gone){r.steps[id]={state:'skipped',at,out:{}};r.why=ANSWERED[r.turn];return 'skipped'}
      const a=f.approver,whole=s.show?.includes('{')&&fillText(unnamed(s.show,scope),spoken(f,scope)),shown=whole?whole.text:s.show?showText(valueOf(s.show,scope)):'';
      const hole=whole?whole.missing[0]:s.show&&isEmpty(valueOf(s.show,scope))&&findStep(f,s.show.split('.')[0])?.do==='agent'?s.show:'';
      if(hole){r.steps[id]=fault(s,{at},new FlowFault('The text you would see is not complete.',{reason:'value',need:hole}),r.dry);return 'failed'}
      r.steps[id]={state:'asked',at};r.state='asked';
      r.ask={step:id,question:fillText(s.question,spoken(f,scope)).text,text:shown,edit:s.edit,options:s.options||null,at,remindAt:at+a.remindAfterMin*MIN,endAt:at+a.giveUpAfterMin*MIN};
      if(!r.dry||!yes)return 'asked';
      const all=s.options||['yes','no'],want=s.options?choice:String(choice||'').toLowerCase();
      resolveAsk(r,{choice:all.includes(want)?want:all[0]},'test');if(r.state==='skipped')return 'skipped'}
     else if(old?.state==='failed')return 'failed';
     else if(s.do==='agent'){
      // no tokens for a reply that another flow gives, or may still give
      if(onlyForReply(list,i,f,platform)){
       const gone=held()?'other':old||free()?'':await ahead(f,r);if(gone==='wait')return 'waiting';
       if(gone){if(!held())r.turn='other';r.steps[id]={state:'skipped',at,out:{}};r.why=ANSWERED[r.turn];await save(r);continue}}
      await agent(s,f,()=>perform(s,f,r,scope))}
     else await perform(s,f,r,scope)}
    const x=r.steps[id];if(!finished(x))return x?.state==='failed'?'failed':x?.state==='paused'?'paused':'waiting';
    if(s.do==='look')Object.assign(scope,x.out);else scope[id]=x.out;
    if(editsValue(s)){const [from,k]=s.show.split('.');scope[from]={...scope[from],[k]:x.out.text}}}}
  r.state=await walk(f.steps)||'done';
  const last=Object.values(r.steps).at(-1);
  if(r.state==='done'&&last?.once&&last.out.took==='same'){r.state='silent';r.why='The answer has not changed.'}
  const err=Object.entries(r.steps).find(([,s])=>s.state===r.state&&s.error);
  if(err)r.why=err[1].error;
  await save(r);
  if(!r.dry){
   if(r.state==='asked')await note('ask',r,r.ask.step,r.ask.question);
   if(r.state==='unsure')await note('unsure',r,err?.[0],r.why)}
  return r}
 // Anybody who can edit a draft can try it, also an agent. So a saved key goes only where the saved version sends it already.
 // What the last test of this very content stopped at, so nobody turns it on without knowing. A lost sign-in is not kept: the list of apps
 // says it better. Nor is, once it is saved, what only a saved flow may do (take a key to its address).
 const tested=new Map(),content=f=>JSON.stringify([f.starts,f.steps]);
 const failedTest=(flow,draft)=>{const x=tested.get(flow.id);return x?.of===content(flow)&&(draft||!x.early)?x:null};
 const noteTest=(f,r)=>{
  const [step,x]=Object.entries(r.steps).find(([,s])=>s.state==='failed')||[],sites=r.sites||[];tested.delete(f.id);
  if(f.id&&r.state==='failed'&&step&&!['signin','access','off','busy','timeout'].includes(x.reason)){if(tested.size>500)tested.clear();tested.set(f.id,{...x,step,of:content(f),early:keySites(f).some(k=>!sites.includes(k.site))})}};
 async function test(flow,start,{yes=false,choice,keep=true}={}){
  const c=checkFlow(flow);if(!ready(c))problem(400,[...c.errors,...c.gaps].map(x=>x.text||x.question).join(' '));
  const sites=keySites(c.flow.id&&(await store.get(c.flow.id))?.live).map(x=>x.site);
  const r=await advance(c.flow,{...make(c.flow,start,true),sites},(s,f,fn)=>fn(),yes,choice);
  if(keep)noteTest(c.flow,r);return r}

 // The outstanding cause is durable. A successful probe lets one more run through in two seconds,
 // including starts arriving during recovery. An ordinary failed run does not block the next one.
 function causes(t){if(!t)return [];const {others=[],...first}=t;return [first,...others]}
 const release=cause=>command(async()=>{for(const rec of await store.list())if(causes(rec.trouble).some(x=>x.cause===cause&&lost(x)))await store.setTrouble(rec.id,{...rec.trouble,retryAt:0})});
 // A paid order that stands in no sheet, a lead without a number: that the next one went well does not settle it. It stays until it was tried again, or for a day.
 const own=x=>['row','value','hidden'].includes(x.reason);
 async function issues(rec,r,recovery,more){
  const pending=new Map(causes(rec.trouble).map(x=>[x.cause,x])),opened=[],closed=[];
  const hits=new Set();
  for(const [step,s] of Object.entries(r.steps)){
   if(!(s.state==='paused'&&lost(s)||s.state==='failed'))continue;
   const old=pending.get(s.cause);
   const x={flow:r.flow,run:r.id,step,cause:s.cause,app:s.app,agent:s.agent,reason:s.reason,error:s.error,...(s.need?{need:s.need}:{}),...(s.want?{want:s.want}:{}),at:own(s)?now():old?.at??now(),retryAt:now()+5*MIN};
   hits.add(s.cause);pending.set(s.cause,x);if(!old)opened.push(x)}
  for(const [cause,x] of pending){
   if(hits.has(cause)||lost(x)&&!recovery||own(x)&&x.run!==r.id&&now()-x.at<864e5)continue;
   if(['done','silent','asked','waiting'].includes(r.state)||lost(x)&&(finished(r.steps[x.step])||r.steps[x.step]?.state==='unsure')){
    closed.push(cause);pending.delete(cause)}}
  if(!hits.size&&!closed.length&&!recovery)return;
  const [first,...others]=[...pending.values()].sort((a,b)=>Number(lost(b))-Number(lost(a)));
  rec.trouble=first?{...first,...(others.length?{others}:{})}:null;
  rec.nextAt=recovery&&!lost(first)&&more?now()+2000:0;
  await store.setTrouble(rec.id,rec.trouble,rec.nextAt);
  for(const cause of closed)await tell(trouble?.close,cause);
  for(const x of opened){await tell(trouble?.open,x);if(!lost(x))await note('failed',r,x.step,x.error)}}
 // Every flow has its own lane, and nothing here waits for a step: what is slow holds up neither another flow
 // nor another person in the same flow. Somebody who is being served is left alone until their line has ended.
 const resting=r=>r.groupUntil>now()||Object.values(r.steps).some(s=>s.state==='waiting'&&s.until>now());
 const lane=id=>{if(!work.lanes.has(id))work.lanes.set(id,{issue:queue(),busy:new Map(),thinking:new Map(),workers:0,solo:false,later:false,batch:null,rec:null});return work.lanes.get(id)};
 const served=(l,r)=>l.busy.has(r.id)||[...l.busy.values()].some(c=>same(c,r.start.contact));
 // Agents work side by side while today's tokens last for all of them together. After that, one by one.
 const thinker=l=>async(s,f,fn)=>{
  for(;;){
   const spent=(await store.used(f.id,day(f))).tokens,kept=[...l.thinking.values()].reduce((a,b)=>a+b,0);
   if(!l.thinking.size||spent+kept+s.maxTokens<=f.limits.tokensPerDay)break;
   await Promise.race(l.thinking.keys())}
  const p=fn();l.thinking.set(p,s.maxTokens);
  try{return await p}finally{l.thinking.delete(p)}};
 async function look(id,runs){
  // While the list is made nobody takes from the old one. So one person is never in two hands.
  const l=lane(id),lines=[];l.later=false;l.batch=null;
  await l.issue(async()=>{l.rec=await store.get(id)});
  const rec=l.rec;
  for(const r of runs){
   try{
    if(l.busy.has(r.id))continue;
    if(removed(rec,r)){await halt(r,'The flow was removed.');continue}
    if(r.state==='asked'){await questions(r);continue}
    if(!rec.on||resting(r))continue;
    if(served(l,r)){l.later=true;continue}
    const line=lines.find(a=>same(a[0].start.contact,r.start.contact));if(line)line.push(r);else lines.push([r])}
   catch(e){warn(e)}}
  if(!lines.length||paused())return;
  const recovery=lost(rec.trouble)||!!rec.nextAt,due=lost(rec.trouble)?rec.trouble.retryAt:rec.nextAt;
  l.batch={lines,recovery,turn:!recovery||due<=now()};
  let free=Math.min(lines.length,rec.live.limits.atOnce-l.workers);
  if(recovery||l.solo){free=Math.min(free,l.solo?0:1);if(free<1)l.later=true}
  for(;free>0;free--){const p=serve(id,l).catch(warn).finally(()=>work.flying.delete(p));work.flying.add(p)}}
 async function serve(id,l){
  let solo=false;l.workers++;
  const hold=async r=>{if(r.state!=='paused'){r.state='paused';r.why=l.rec.trouble?.error||'Waiting for the earlier runs.';await save(r)}};
  try{
   while(l.batch?.lines.length&&!paused()){
    const b=l.batch;
    if(b.recovery){if(l.solo&&!solo)break;l.solo=solo=true}
    const line=b.lines.shift();
    for(const r of line)l.busy.set(r.id,r.start.contact);
    try{
     for(const {id:run} of line){
      if(paused())return;
      // Read it again now that it is ours. The list may be older than its last save.
      const r=await store.getRun(id,run);
      if(!r||!open(r)||r.state==='asked'||resting(r)||removed(l.rec,r)||!l.rec.on)continue;
      if(!b.turn||!b.recovery&&lost(l.rec.trouble)){await hold(r);continue}
      const waits=Object.values(r.steps).filter(s=>s.state==='paused');
      if(waits.length&&waits.every(s=>s.retryAt>now()||s.day&&s.day===day(l.rec.live)))break;
      if(b.recovery)b.turn=false;
      const f=await store.flowAt(id,r.version);if(!f)throw Error('The saved version of this flow is missing.');
      await advance(f,r,thinker(l));
      await l.issue(()=>issues(l.rec,r,b.recovery,b.lines.length||run!==line.at(-1).id||work.dirty||l.later));
      if(r.state==='paused'&&!lost(l.rec.trouble))break}}
    catch(e){warn(e)}
    finally{for(const r of line)l.busy.delete(r.id)}}}
  finally{l.workers--;if(solo)l.solo=false;if(l.later)tick().catch(warn)}}
 async function pass(){
  await store.maintain();
  const flows=Map.groupBy(await store.openRuns(),r=>r.flow);
  for(const [id,l] of work.lanes)if(!flows.has(id)&&!l.workers)work.lanes.delete(id);
  await Promise.all([...flows].map(([id,runs])=>look(id,runs).catch(warn)))}
 async function settled(){while(work.sweep||work.flying.size){await work.sweep;await Promise.all(work.flying)}}
 function tick(){
  work.dirty=true;
  work.sweep??=(async()=>{try{while(work.dirty){work.dirty=false;await pass()}}finally{work.sweep=null}})();
  return settled()}
 async function idle(){await work.commands(()=>{});if(work.dirty||work.sweep||work.flying.size)await tick()}
 return {start,test,noteTest,failedTest,answer,again,stop,release,resume:tick,tick,idle,on}}
