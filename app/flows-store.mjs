// Flows (2 Jan 2027). One aqeelOS process. A start and its keys live in the SAME file. Never rebuild a missing
// step from a backup: the difference between that backup and the file we lost might be a send.
import {readFile,readdir,link,unlink,rename} from 'node:fs/promises';
import {randomBytes,createHash} from 'node:crypto';
import path from 'node:path';
import {atomicWrite,readStore,updateStore,storeBad,StoreRefused,storeHooks,sweepTmp} from './store.mjs';
import {mask} from './team-view.mjs';
import {checkFlow,ready,walk,findStep,RUN_OPEN,RUN_STATES,STEP_STATES,DEFAULTS} from './flows-shape.mjs';
import {localParts} from './tz.mjs';

const DAY=864e5,mode=0o600,opts={mode,pretty:0},stores=new Map();
const digest=s=>createHash('sha256').update(s).digest('hex'),utc=t=>new Date(t).toISOString().slice(0,10);
const problem=(status,message)=>{throw Object.assign(Error(message),{status})};
const conflict=()=>problem(409,'This run has changed. Read it again.');
const open=r=>RUN_OPEN.includes(r.state),order=(a,b)=>a.at-b.at||a.seq-b.seq;
const hide=/password|passwd|secret|authorization|token|^key$|[_ -]key$|(?:api|access|private|public|signing|client)key$/i;
const clean=(x,data=false)=>{
 if(typeof x==='string')return mask(x);
 if(Array.isArray(x))return x.map(v=>clean(v,data));
 if(!x||typeof x!=='object')return x;
 return Object.fromEntries(Object.entries(x).map(([k,v])=>[mask(k),data&&(hide.test(k)||/Key$/.test(k))?'[key hidden]':clean(v,data||['start','data','args','with','out'].includes(k))]))};
const keyOf=(flow,k)=>digest(JSON.stringify([flow,k]));
const safeKey=k=>mask(String(k))===String(k)?String(k):'hidden-'+digest(String(k));
const receipt=(app,ref)=>digest(JSON.stringify([app||'',mask(ref)]));
const names=async dir=>{try{return await readdir(dir)}catch(e){if(e.code==='ENOENT')return [];throw e}};
function check(input,publish=false){
 const r=checkFlow(input);
 if(r.errors.length)problem(400,r.errors.map(e=>e.text).join(' '));
 if(publish&&!ready(r))problem(400,r.gaps.map(g=>g.question).join(' '));
 return clean(r.flow)}

// Both handles in a handover have to see the same claim, usage and revision. Hold the queue only for local I/O,
// never while a tool runs, an answer is outstanding or a notification is sent.
export function createFlowStore({DATA,now,log=console.warn}){
 const dir=path.resolve(DATA,'flows'),active=path.join(dir,'open'),history=path.join(dir,'history');
 const file=path.join(dir,'flows.json'),extra=path.join(dir,'usage.json');
 const channel=stores.get(dir)?.deref()||{tail:Promise.resolve()};stores.set(dir,new WeakRef(channel));
 const serial=fn=>{const p=channel.tail.then(fn);channel.tail=p.catch(()=>{});return p};
 const read=async(f,d)=>{const x=await readStore(f,d,{freshRead:true});if(storeBad(f))throw new StoreRefused(f,storeBad(f));return x};
 const view=({copies,...rec})=>rec;
 const all=()=>read(file,{});
 async function get(id){const db=await all();return Object.hasOwn(db,id)?view(db[id]):null}
 async function list({agent}={}){return Object.values(await all()).filter(r=>!r.removed&&(!agent||agent===r.agent)).map(view)}
 async function flowAt(id,v){const db=await all();return db[id]?.copies?.[v]??null}
 function create({flow,by,chat=null}){return updateStore(file,{},db=>{
  const draft=check(flow),id=draft.id||'fl_'+randomBytes(8).toString('hex'),at=now();
  if(db[id])problem(409,'This flow already exists.');
  draft.id=id;delete draft.version;
  return view(db[id]={id,agent:draft.agent,name:draft.name,on:false,live:null,draft,version:0,versions:[],copies:{},chat:clean(chat,true),created:at,rank:Math.max(at,...Object.values(db).map(x=>(x.rank??x.created)+1)),by:mask(by),updated:at,trouble:null,removed:false})},opts)}
 function change(id,{by,base}={},fn){return updateStore(file,{},async db=>{
  const r=Object.hasOwn(db,id)&&db[id];if(!r)problem(404,'This flow is gone.');
  if(base!=null&&base!==r.version)problem(409,(r.versions[0]?.by||r.by)+' saved another version. Read it again.');
  await fn(r);
  if(by!=null){r.by=mask(by);r.updated=now()}
  r.name=r.live?.name??r.draft?.name??r.name;return view(r)},opts)}
 // said: the agent changed it in the chat. Before the first Turn On there is no saved flow to compare with, so the draft the person saw last is kept:
 // the panel marks what was understood. Two changes within 20 seconds are one answer. A change by hand or a save ends it.
 const setDraft=(id,flow,o)=>change(id,o,r=>{const f=check(flow);if(f.agent!==r.agent)problem(400,'The flow belongs to another agent.');
  if(!o?.said||r.live)delete r.before;else if(r.draft&&now()-r.updated>=2e4)r.before=r.draft;
  r.draft={...f,id,version:r.version}});
 async function save(r,f,by){
  if(!f)problem(400,'There is no draft to save.');
  const version=r.version+1,live={...check(f,true),id:r.id,version},checks={};
  // Each change to a once test starts a new sequence. An old run keeps the sequence it started with.
  for(const {step:s} of walk(live.steps))if(s.once){
   const old=findStep(r.live,s.id);
   checks[s.id]=old?.once&&JSON.stringify(old.test)===JSON.stringify(s.test)?r.checks[s.id]:version}
  // A step that failed and is different now has not failed yet. A lost sign-in stays: that is about the app, not the step.
  if(r.trouble){const {others=[],...first}=r.trouble,step=(f,id)=>{const s=findStep(f,id);return s&&JSON.stringify({...s,then:0,else:0,title:0})};
   const left=[first,...others].filter(x=>['signin','access','off'].includes(x.reason)||step(r.live,x.step)===step(live,x.step));
   r.trouble=left.length?{...left[0],...(left.length>1?{others:left.slice(1)}:{})}:null}
  delete r.before;r.checks=checks;r.live=live;r.copies[version]=live;r.draft=null;r.version=version;
  r.versions.unshift({version,at:now(),by:mask(by)});r.versions.length=Math.min(30,r.versions.length);
  if(version>30){
   const keep=new Set(r.versions.map(v=>v.version)),idx=await index();
   for(const x of idx.open.values())if(x.flow===r.id)keep.add(x.version);
   for(const x of idx.ended.values())if(x.flow===r.id&&['failed','unsure'].includes(x.state))keep.add(x.version);
   for(const v of Object.keys(r.copies))if(!keep.has(+v))delete r.copies[v]}}
 const publish=(id,o)=>serial(()=>change(id,o,r=>save(r,r.draft,o.by)));
 const discard=(id,o)=>change(id,o,r=>{r.draft=null});
 const setOn=(id,on,o)=>change(id,o,r=>{if(on){if(r.removed||!r.live)problem(400,'Save the draft before turning it on.');check(r.live,true)}r.on=!!on});
 const remove=(id,o)=>change(id,o,r=>{r.removed=true;r.on=false;r.generation=(r.generation||0)+1;r.trouble=null;r.nextAt=0});
 const restore=(id,o)=>serial(()=>change(id,o,async r=>{r.removed=false;if(o.version!=null){const f=r.copies[o.version];if(!f)problem(404,'This version is gone.');await save(r,f,o.by)}}));
 const setRank=(id,rank,o)=>change(id,o,r=>{r.rank=rank});
 // what the messages of the last rehearsal came to (flows-rehearse.mjs), so everybody who opens the flow sees whom it answers
 const setTried=(id,x)=>change(id,{},r=>{r.tried=clean(x)});
 const setTrouble=(id,x,nextAt)=>change(id,{},r=>{r.trouble=clean(x,true);if(nextAt!=null)r.nextAt=nextAt});

 // atomicWrite is the synced temporary file + rename of store.mjs, without its permanent per-path cache.
 // A day is split every 64 starts. Only the last chunk touched is rewritten, and only on finishing a run.
 const runFile=r=>path.join(active,keyOf(r.flow,r.keys[0])+'.json');
 const dayFile=r=>path.join(history,r.flow+'-'+r.archiveDay+'-'+String(Math.floor(r.seq/64)).padStart(9,'0')+'.json');
 const write=(p,x)=>atomicWrite(p,JSON.stringify(x),{mode});
 const bad=channel.bad??=new Set();
 function report(p,e){
  if(bad.has(p))return;bad.add(p);const why='Cannot read this flow run file. It was left untouched ('+(e.code||'invalid data')+').';
  log(p+' '+why);try{storeHooks.bad?.(p,why)}catch{}}
 async function load(p,many=false,missing=false){
  try{const x=JSON.parse(await readFile(p,'utf8'));
   if(many&&(!Array.isArray(x)||!x.length))throw Error('Empty history');
   for(const r of many?x:[x]){
    if(!r?.id||!Number.isSafeInteger(r.seq)||!/^fl_[a-z0-9]{4,20}$/.test(r.flow)||!RUN_STATES.includes(r.state)||!Number.isFinite(r.at)||!r.steps||!r.start||
     !Array.isArray(r.keys)||!Object.values(r.steps).every(s=>STEP_STATES.includes(s?.state))||
     (many?open(r)||dayFile(r)!==p.replace(/\.counts$/,''):!r.keys.length||runFile(r)!==p))throw Error('Invalid run')}
   if(bad.delete(p))try{storeHooks.good?.(p)}catch{}
   return x}
  catch(e){if(missing&&e.code==='ENOENT')return [];report(p,e);throw new StoreRefused(p,'This run needs repair')}}
 const zero=()=>({starts:0,tokens:0,silent:0,did:0});
 // did something go out in this run? An ended run is kept small, so that is kept with it
 const went=r=>r.did??Object.values(r.steps||{}).some(s=>['sent','unsure'].includes(s.state));
 function count(idx,r,n){
  const at=d=>idx.usage[r.flow+'|'+d]??=zero();
  at(r.day).starts+=n;if(r.state==='silent')at(r.day).silent+=n;if(went(r))at(r.day).did+=n;
  for(const [day,cost] of Object.entries(r.charges||{})){at(day).tokens+=n*cost;const usd=r.costs?.[day];const k=usd==null?'unpriced':'usd';at(day)[k]=(at(day)[k]||0)+n*(usd??1)}}
 function remember(answers,r){
  for(const [id,s] of Object.entries(r.steps))if(s.once){
   const k=r.flow+'|'+id+'|'+s.once.version;
   if(!answers[k]||answers[k].n<s.once.n)answers[k]=s.once}}
 function record(idx,r,archived=false){
  remember(idx.once,r);
  const old=idx.open.get(r.id)||idx.ended.get(r.id);
  if(old)count(idx,old,-1);
  count(idx,r,1);idx.seq=Math.max(idx.seq,r.seq);
  for(const k of r.keys){
   const key=keyOf(r.flow,k),prev=idx.keys.get(key),until=archived?r.endedAt+14*DAY:Infinity;
   if(!prev||prev.id===r.id||prev.until<until)idx.keys.set(key,{id:r.id,until})}
  for(const s of Object.values(r.steps))if(s.ref!=null)for(const key of [receipt(s.app,s.ref),receipt('',s.ref)])
   idx.refs.set(key,Math.max(idx.refs.get(key)||0,(s.sentAt??s.at)+7*DAY));
  if(!archived){idx.open.set(r.id,r);idx.ended.delete(r.id);return}
  idx.open.delete(r.id);
  const {flow,day,charges,costs,state,version,at,turn}=r;idx.ended.set(r.id,{flow,day,charges,costs,state,version,at,turn,did:went(r),file:dayFile(r)})}
 function trim(r){
  const {id,flow,at,seq,version,archiveDay,endedAt,day,state,charges,costs,tokens}=r;
  const steps=Object.fromEntries(Object.entries(r.steps).map(([k,{state,at,ms,tokens,sentAt}])=>[k,{state,at,ms,tokens,sentAt}]));
  return {id,flow,at,seq,version,archiveDay,endedAt,day,state,charges,...(costs?{costs}:{}),tokens,steps,keys:[],start:{},trimmed:true}}
 async function rebuild(){
  const idx={date:utc(now()),seq:0,open:new Map(),ended:new Map(),keys:new Map(),refs:new Map(),usage:{},blocked:new Set(),extra:await read(extra,{})};
  idx.once={...idx.extra.once};
  for(const name of await names(active)){
   if(!name.endsWith('.json'))continue;
   const p=path.join(active,name);try{record(idx,await load(p))}catch(e){report(p,e)}}
  for(const name of await names(history)){
   if(!name.endsWith('.json'))continue;
   const p=path.join(history,name);let rows;
   try{rows=await load(p,true)}catch{idx.blocked.add(name.split('-')[0]);continue}
   const trimmed=rows.map(r=>!r.trimmed&&r.endedAt<=now()-30*DAY?trim(r):r);
   if(trimmed.some((r,i)=>r!==rows[i]))await write(p,trimmed);
   if(trimmed.every(r=>r.trimmed&&!idx.open.has(r.id))){await rename(p,p+'.counts');continue}
   for(const r of trimmed)if(!idx.open.has(r.id))record(idx,r,true)}
  return idx}
 async function index(){return channel.index??=await rebuild()}
 // On a fresh handle, also pick up manual repairs made while the app was down.
 serial(()=>{channel.index=null});
 const seen=(idx,flow,k)=>idx.keys.get(keyOf(flow,safeKey(k)))?.until>now();
 const hasKey=(flow,k)=>serial(async()=>seen(await index(),flow,k));
 async function exclusive(p,r){
  const tmp=p+'.'+randomBytes(8).toString('hex')+'.tmp';
  try{await write(tmp,r);await link(tmp,p);return true}
  catch(e){if(e.code==='EEXIST')return false;throw e}
  finally{await unlink(tmp).catch(()=>{})}}
 function claim(run){return serial(async()=>{
  const idx=await index(),r=clean(run);
  if(!/^fl_[a-z0-9]{4,20}$/.test(r.flow)||!r.id||!run.keys?.length||!open(r))problem(400,'A start needs a flow, run and key.');
  if(idx.blocked.has(r.flow))problem(503,'Repair the history before starting this flow.');
  r.keys=run.keys.map(safeKey);
  if(idx.open.has(r.id)||idx.ended.has(r.id)||r.keys.some(k=>seen(idx,r.flow,k)))return false;
  r.seq=idx.seq+1;r.rev=1;r.day??=localParts(r.at,(await get(r.flow))?.live?.tz||DEFAULTS.tz).day;
  if(!await exclusive(runFile(r),r))return false;
  record(idx,r);Object.assign(run,structuredClone(r));return true})}
 async function lookup(idx,flow,id){
  const running=idx.open.get(id),ended=idx.ended.get(id);
  if(running?.flow===flow)return load(runFile(running));
  if(ended?.flow===flow)return (await load(ended.file,true)).find(r=>r.id===id);
  return null}
 const getRun=(flow,id)=>serial(async()=>await lookup(await index(),flow,id)||(await past(flow,{id}))[0]||null);
 async function put(idx,run,move=false){
  const old=await lookup(idx,run.flow,run.id);
  if(!old||old.id!==run.id||run.rev!==old.rev||old.trimmed||run.seq!==old.seq||run.version!==old.version&&!move)conflict();
  const r=clean(run);r.keys=run.keys.map(safeKey);
  if(old.keys.some((k,i)=>r.keys[i]!==k)||r.keys.slice(old.keys.length).some(k=>seen(idx,r.flow,k)))conflict();
  for(const k of old.keys){const owner=idx.keys.get(keyOf(r.flow,k));if(owner?.until>now()&&owner.id!==r.id)conflict()}
  // Decide under the same queue and in the same atomic write as the step. Two simultaneous yeses
  // cannot both take the branch. A crash before the write leaves neither decision behind.
  for(const [id,version] of Object.entries(r.checks||{})){
   const s=r.steps[id];if(s?.state!=='done'||s.once)continue;
   const prev=idx.once[r.flow+'|'+id+'|'+version],yes=s.out.took==='then';
   s.once={version,n:(prev?.n||0)+1,yes};if(yes&&prev?.yes)s.out.took='same'}
  if(old.turn||turned.has(r.id))r.turn=turned.get(r.id)||old.turn;
  r.rev++;if(!open(r)){r.endedAt??=now();r.archiveDay=old.archiveDay||utc(r.endedAt)}
  if(idx.open.has(r.id))await write(runFile(r),r);
  else if(!await exclusive(runFile(r),r))conflict();
  turned.delete(r.id);record(idx,r);Object.assign(run,structuredClone(r));return run}
 // move: a failed run goes on with a newer version of its flow (flows-run.mjs)
 const putRun=(run,move)=>serial(async()=>put(await index(),run,move));
 // Somebody else answers this message, the agent of the chat or another flow (flows-turn.mjs). Said from outside while a worker may hold the
 // run: no new revision, and put() above keeps it, so neither of the two writes takes the other one back. It counts from this moment, also
 // when the disk is full: the run cannot send without a save, and that save carries it along. A message that is held can still be given to the
 // agent, also when its run broke: trying that again must not send a second answer.
 const turned=channel.turned??=new Map();
 const markTurn=(flow,id,turn='agent')=>serial(async()=>{
  const idx=await index(),r=idx.open.get(id),late=t=>!t||t==='held'&&turn!=='held';
  if(!r||!open(r)){
   const e=r||idx.ended.get(id);if(e?.flow!==flow)return;
   const p=r?runFile(r):e.file,x=await load(p,!r),run=r?x:x.find(y=>y.id===id);if(run&&!run.trimmed&&late(run.turn)){run.turn=turn;await write(p,x);e.turn=turn}return}
  if(r.flow!==flow||!late(r.turn))return;
  r.turn=turn;turned.set(id,turn);await write(runFile(r),r);turned.delete(id);record(idx,r)});
 async function archive(idx,r){
  // Keep the last decision even after the run itself loses its text and values at thirty days.
  if(Object.values(r.steps).some(s=>s.once))idx.extra=await updateStore(extra,{},x=>{remember(x.once??={},r);return x},opts);
  const p=dayFile(r),rows=await load(p,true,true);
  const i=rows.findIndex(x=>x.id===r.id);if(i<0)rows.push(r);else rows[i]=r;
  // If stopped here, the open file wins on restart. Replacing by id makes that move repeatable.
  await write(p,rows);await unlink(runFile(r));record(idx,r,true)}
 function endRun(run){return serial(async()=>{
  const idx=await index();if(open(run))problem(400,'This run is still open.');
  if(open(idx.open.get(run.id)||{}))await put(idx,run);
  const r=await lookup(idx,run.flow,run.id);if(!r||open(r)||run.rev!==r.rev)conflict();
  if(idx.open.has(run.id))await archive(idx,r);return r})}
 async function maintain(){return serial(async()=>{
  let idx=await index();
  if(idx.date!==utc(now()))idx=channel.index=await rebuild();
  if(channel.swept!==idx.date){for(const d of [active,history])await sweepTmp(d,{now:now()});channel.swept=idx.date}
  for(const r of idx.open.values())if(!open(r))try{await archive(idx,await load(runFile(r)))}catch(e){log(mask(e.message))}})}
 const openRuns=()=>serial(async()=>structuredClone([...(await index()).open.values()].filter(open).sort(order)));
 async function past(flow,{id,state,before=Infinity,limit=50}={}){
  const idx=await index(),matches=r=>r.flow===flow&&(!id||r.id===id)&&(!state||r.state===state)&&r.at<before;
  const out=[...idx.open.values()].filter(r=>!open(r)&&matches(r));
  for(const name of (await names(history)).filter(n=>n.startsWith(flow+'-')&&/\.json(\.counts)?$/.test(n)).sort().reverse()){
   // No run can have started after the day it was first filed. Stop before loading older days.
   if(out.length>=limit&&limit>0&&name.slice(flow.length+1,flow.length+11)<utc(out.sort((a,b)=>order(b,a))[limit-1].at))break;
   const p=path.join(history,name);let a;try{a=await load(p,true)}catch{continue}
   for(const r of a)if(!idx.open.has(r.id)&&matches(r))out.push(r);
   if(id&&out.length)break}
  return structuredClone(out.sort((a,b)=>order(b,a)).slice(0,limit))}
 const runs=(flow,o)=>serial(()=>past(flow,o));
 // The runs of the last day that are over and still hold somebody's message (flows-turn.mjs), however many came after them.
 const held=flows=>serial(async()=>{
  const idx=await index(),out=[];
  for(const [id,e] of idx.ended)if(e.turn==='held'&&e.at>now()-DAY&&(!flows||flows.includes(e.flow))){const r=await lookup(idx,e.flow,id);if(r&&!r.trimmed)out.push(r)}
  return structuredClone(out)});
 const today=async flow=>localParts(now(),(await get(flow))?.live?.tz||DEFAULTS.tz).day;
 function used(flow,day){return serial(async()=>{
  const idx=await index(),d=day??await today(flow),k=flow+'|'+d,x={...idx.usage[k]||zero()},y=idx.extra[k]||zero();
  // Old counts are still available on request, without scanning years of files on each restart.
  if(d<=utc(now()-29*DAY))for(const name of await names(history))if(name.startsWith(flow+'-')&&name.endsWith('.counts')){
   for(const r of await load(path.join(history,name),true)){
    if(r.day===d){x.starts++;if(r.state==='silent')x.silent++;if(went(r))x.did++}x.tokens+=r.charges?.[d]||0}}
  return {starts:x.starts+y.starts,tokens:x.tokens+y.tokens,silent:x.silent+y.silent,did:x.did+(y.did||0),...(x.usd>1e-12&&!x.unpriced?{usd:x.usd}:{})}})}
 // Runner charges and sent refs are indexed from the same durable step, so they cannot be lost between two writes.
 function supplement(fn,once){return serial(async()=>{
  const idx=await index();if(once&&idx.extra[once])return false;let result;
  const next=await updateStore(extra,{},x=>{result=fn(x);for(const [k,v] of Object.entries(x))if(v.until<now())delete x[k];return x},opts);
  idx.extra=next;return result})}
 async function addUsed(flow,delta){
  const k=flow+'|'+await today(flow);
  return supplement(x=>{const u=x[k]??={...zero(),until:now()+31*DAY};for(const n of ['starts','tokens','silent'])u[n]+=Number(delta[n])||0})}
 function notice(flow,day,kind){const k=flow+'|'+day+'|'+kind;return supplement(x=>{x[k]={until:now()+2*DAY};return true},k)}
 // Who was here before, for the check "first". Kept as a mark, never as a name or number. The same run may ask again (after a restart) and is still the first.
 const first=(flow,run,decide)=>{const k=(step,who)=>digest(JSON.stringify(['first',flow,step,who]));return supplement(x=>decide((step,who)=>{const e=x[k(step,who)];return !e||e.run===run||e.until<now()},(step,who,days)=>{x[k(step,who)]={until:now()+days*DAY,run}}))};
 const noteSent=(app,ref)=>supplement(x=>{x[receipt(app,ref)]=x[receipt('',ref)]={until:now()+7*DAY}});
 const sentBefore=(app,ref)=>serial(async()=>{const idx=await index(),k=receipt(app,ref);return idx.refs.get(k)>now()||idx.extra[k]?.until>now()});
 return {channel,create,setDraft,publish,discard,setOn,remove,restore,get,list,flowAt,setTrouble,setRank,setTried,claim,hasKey,putRun,markTurn,endRun,getRun,openRuns,runs,held,used,addUsed,notice,first,sentBefore,noteSent,maintain}}
