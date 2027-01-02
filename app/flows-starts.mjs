// Starts use local clock labels for keys, real minutes for elapsed time. During a clock change a missing
// label belongs to the first minute after the gap, and a repeated label still has just one key.
import path from 'node:path';
import {randomBytes,createHash,timingSafeEqual} from 'node:crypto';
import {readStore,updateStore,storeBad,StoreRefused} from './store.mjs';
import {mask} from './team-view.mjs';
import {checkTest,asText,FlowFault,keySites} from './flows-shape.mjs';
import {exampleStart} from './flows-example.mjs';
import {goesFirst} from './flows-turn.mjs';
import {mapped,field,eventValues,startGives,nameOf} from './flows-values.mjs';

const MIN=60000,HOUR=60*MIN,opts={mode:0o600,pretty:0},hash=s=>createHash('sha256').update(s).digest('hex');
const object=x=>x&&typeof x==='object'&&!Array.isArray(x);
const hide=(x,token)=>typeof x==='string'?mask(x.replaceAll(token,'[key hidden]')):Array.isArray(x)?x.map(v=>hide(v,token)):object(x)?
 Object.fromEntries(Object.entries(x).map(([k,v])=>[mask(k.replaceAll(token,'[key hidden]')),/password|passwd|token|secret|authorization|key$/i.test(k)?'[key hidden]':hide(v,token)])):x;
const hm=t=>Number(t.slice(0,2))*60+Number(t.slice(3));
function clock(tz){
 const fmt=new Intl.DateTimeFormat('en-CA',{timeZone:tz,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
 return t=>{const p=Object.fromEntries(fmt.formatToParts(t).map(x=>[x.type,+x.value]));
  return Date.UTC(p.year,p.month-1,p.day,p.hour,p.minute)}}
function match(s,t){
 const d=new Date(t),minute=d.getUTCHours()*60+d.getUTCMinutes();
 if(s.days&&!s.days.includes(d.getUTCDay()||7))return false;
 if(s.dates&&!s.dates.includes(d.getUTCDate())&&!(s.dates.includes('last')&&new Date(t+864e5).getUTCDate()===1))return false;
 if(s.at)return Array.isArray(s.at)&&s.at.some(x=>hm(x)===minute);
 const [from,to]=s.between?.map(hm)||[0,1439],delta=(minute-from+1440)%1440;
 return delta<=(to-from+1440)%1440&&delta%s.every===0}
function* moments(starts,local,from,to){
 let last=local(from);
 for(let at=from+MIN;at<=to;at+=MIN){
  const wall=local(at);
  for(let t=Math.min(wall,last+MIN);t<=wall;t+=MIN){
   for(const s of starts)if(match(s,t))yield {s,at,label:new Date(t).toISOString().slice(0,16)}}
  last=wall}}
function table(data,s){
 if(!Array.isArray(data))throw new FlowFault('The app did not return a list.',{app:s.app,reason:'value'});
 if(!data.length)return [];
 if(!Array.isArray(data[0])){
  if(data.every(object)&&data.some(x=>field(x,s.key)!=null))return data;
 }else{
  const cols=data[0].map(x=>asText(x).trim());
  if(cols.includes(s.key)&&data.every(Array.isArray)&&new Set(cols.filter(Boolean)).size===cols.filter(Boolean).length)
   return data.slice(1).map(row=>Object.fromEntries(cols.map((k,i)=>[k,row[i]??'']).filter(([k])=>k)))}
 throw new FlowFault('Check the column that tells the rows apart.',{reason:'value',app:s.app})}

export function createFlowStarts({DATA,store,runner,read,trouble,now=Date.now,log=console.warn,enabled=()=>true,origin=()=>''}){
 const dir=path.join(DATA,'flows'),hooks=path.join(dir,'hooks.json'),timers=new Map(),formats=new Map();
 const local=tz=>{if(!formats.has(tz))formats.set(tz,clock(tz));return formats.get(tz)};
 const warn=()=>log('A flow start could not be recorded.');
 const minute=t=>Math.floor(t/MIN)*MIN;
 function next(flow,n=3){
  const starts=flow.starts.filter(s=>s.on==='time'&&(s.every||Array.isArray(s.at))||s.on==='rows'&&Array.isArray(s.at));
  if(!starts.length||n<=0)return [];
  const from=minute(now()),out=[],seen=new Set(),wall=local(flow.tz);
  for(const {at,label} of moments(starts,wall,from,from+(Math.min(n,30)+1)*32*864e5)){
   if(seen.has(label))continue;seen.add(label);out.push(at);if(out.length>=n)break}
  return out}
 async function start(id,input,took){
  if(!enabled())return false;
  const answer=await runner.start(id,input);
  if(!answer?.run)return answer?.dropped==='limit'?'full':false;
  took?.(answer.run);
  if(runner.tick)Promise.resolve(runner.tick()).catch(warn);
  return true}
 // took(run) hears which runs this event made, missed(flow, why) which flow should have started and could not: 'full' for today, or a 'fault'.
 // turn: somebody answers this message already. A message in a group starts only a flow that names it.
 async function event(agent,ev,took,turn,missed){
  const d=ev?.data;
  if(!enabled()||!agent||!ev?.type||!object(d))return false;
  const platform=String(d.platform||'').toLowerCase(),chat=String(d.chat??d.chat_id??'');
  if(ev.type==='message.in'&&(!platform||!d.id||!chat))return false;
  let taken=false;
  // in their order, so that a flow finds the run of one that goes first
  for(const rec of (await store.list({agent})).sort(goesFirst)){
   if(!rec.on||rec.removed||rec.agent!==agent)continue;
   const s=rec.live.starts.find(x=>x.on==='event'&&x.event===ev.type&&(!x.platform||x.platform.toLowerCase()===platform)&&(x.chat?x.chat===chat:!d.group)&&(!x.after||x.after===String(d.job||'')));
   if(!s)continue;
   const id=asText(d.id??d.ref??ev.id)||randomBytes(16).toString('hex');
   const key=JSON.stringify([ev.type,platform,chat,id]);
   try{const r=await start(rec.id,{sid:s.id,kind:'event',...mapped(eventValues(d)),id,key,hops:ev.hops??d.hops??0,at:now(),data:d,...(turn?{turn}:{})},took);if(r===true)taken=true;else if(r==='full')missed?.(rec,r)}catch{warn();missed?.(rec,'fault')}}
  return taken}

 // Hook credentials never go into flow definitions, examples, runner keys or errors. Only the HTTP
 // boundary knows the token. It always gives the caller the same response, including for disabled flows.
 async function address(id,sid,{rotate=false}={}){
  const rec=await store.get(id),s=(rec?.draft||rec?.live)?.starts.find(x=>x.id===sid);
  if(rec?.removed||s?.on!=='webhook')throw Object.assign(Error('There is no such webhook.'),{status:404});
  const k=id+'/'+sid;let token;
  await updateStore(hooks,{},db=>{
   if(!rotate&&db[k]?.token){token=db[k].token;return false}
   token=randomBytes(32).toString('base64url');db[k]={token}},opts);
  return origin().replace(/\/$/,'')+'/hooks/flow/'+k+'/'+token}
 async function sample(id,sid){
  const x=(await readStore(hooks,{}))[id+'/'+sid]?.sample;
  return x?.at>now()-30*864e5?x:null}
 async function hook(id,sid,token,{headers={},raw}={}){
  const no={status:404},ok={status:200};
  if(!enabled()||!/^fl_[a-z0-9]{4,20}$/.test(id)||!/^s\d{1,2}$/.test(sid)||typeof token!=='string'||!/^[-\w]{43}$/.test(token)||!Buffer.isBuffer(raw)||raw.length>1e6)return no;
  const k=id+'/'+sid,valid=x=>x?.token?.length===token.length&&timingSafeEqual(Buffer.from(x.token),Buffer.from(token));
  const db=await readStore(hooks,{},{freshRead:true});if(storeBad(hooks)||!valid(db[k]))return no;
  const rec=await store.get(id),s=(rec?.on?rec.live:rec?.draft||rec?.live)?.starts.find(x=>x.id===sid);
  if(rec?.removed||s?.on!=='webhook')return no;
  let data;
  try{const text=raw.toString().replaceAll(token,'[key hidden]');
   data=/^application\/x-www-form-urlencoded\b/i.test(headers['content-type'])?Object.fromEntries(new URLSearchParams(text)):JSON.parse(text);
   if(!object(data)||!Object.keys(data).length)return ok;
   data=hide(data,token)}catch{return ok}
  const at=now(),input={sid,kind:'webhook',at,...mapped(data,s.map),data},digest=hash(raw);
  // A body without an id gets a durable first-seen time, not a rounded bucket: two calls on opposite
  // sides of a minute boundary are still the same. Save this before the claim so a crash reuses the key.
  let key;
  await updateStore(hooks,{},db=>{
   const x=db[k];if(!valid(x))return false;
   x.recent=Object.fromEntries(Object.entries(x.recent||{}).filter(([,t])=>t>at-10*MIN));
   key=sid+':'+(input.id?'id:'+input.id:'body:'+digest+':'+(x.recent[digest]??=at));
   x.sample=input},opts);
  if(!key)return no;
  if(rec.on)await start(id,{...input,key});
  return ok}

 async function rows(rec,s,state,slot){
  // A mailbox is asked for what came in since the last look, an hour more because a search can lag behind (flows-wire.mjs). Nothing of that lay there before.
  if(!slot)state.since??=now();
  const version=rec.version,got=await read(rec.agent,{app:s.app,tool:s.tool,args:s.args,...(slot?{}:{since:Math.max(state.since,(state.until||0)-HOUR)})}),data=table(got,s);
  const latest=await store.get(rec.id);
  // saved in the middle: this reading belongs to the version before, and its moment is not used up
  if(!latest?.on||latest.removed||version!==latest.version||!enabled())return 'again';
  const seed=!slot&&!state.seen&&!got.until,seen=new Set(slot&&slot.label!==state.label?[]:state.seen),at=slot?.at??now();
  const times={...state.times};let count=0,error;
  state.more=false;delete state.full;
  for(const row of data){
   const id=asText(field(row,s.key)).trim(),k=hash(id).slice(0,16);
   if(!id||seen.has(k)&&!s.again)continue;
   const input={kind:'rows',sid:s.id,key:s.id+':'+(slot?.label||state.since)+':'+k+(times[k]?':'+times[k]:''),...mapped(row,s.map),id,at,data:row};
   // it does not fit any more: with "again" the next time counts anew, under a key of its own. A value that cannot be read changes nothing.
   try{if(s.where&&!checkTest(s.where,{start:input})){if(s.again&&seen.delete(k))times[k]=(times[k]||0)+1;continue}}catch(e){error=e;continue}
   if(seen.has(k))continue;
   // the check was changed since the last look: what only the new one lets through lay there already. What came in under the old one is still news.
   if(!seed&&!(state.was&&!fits(state.was,row))){
    // Fifty at a time, somebody saves in the middle, the limit of the day is reached: the rest is not marked as seen, so it starts at a later look.
    if(!state.more&&(count===50||!enabled()||count&&(await store.get(rec.id))?.version!==version))state.more=true;
    if(!state.more&&await start(rec.id,input)==='full')state.more=state.full=true;
    if(state.more)continue;
    count++}
   seen.add(k)}
  state.seen=[...seen];if(Object.keys(times).length)state.times=times;if(slot)Object.assign(state,slot);
  if(got.until){state.seen=state.seen.slice(-2000);if(!state.more)state.until=got.until;if(got.more)state.more=true}
  if(!got.more)delete state.was;
  if(error)throw error}
 const fits=(rule,row)=>{try{return checkTest(rule.where,{start:{...mapped(row,rule.map),data:row}})}catch{return false}};
 // Saved with another interval, check or column: the same list is still the same list, and what came in since the last look is not lost. A moment that
 // failed or is only half done is finished too. Another list, or a flow that was off, begins anew.
 function kept(old,s,list,when){
  if(old.off)return {since:now()};
  if(s.at)return old.when===when&&(old.retry||old.more)?{at:old.at,label:old.label,...(old.retry&&{retry:true}),...(old.more&&{more:true}),seen:old.list===list?old.seen:[]}:{};
  if(old.list!==list||!old.since&&!old.seen)return {since:now()};
  // "only once" from now on: a row that started before and does not fit at this moment has had its once
  const seen=old.seen&&(s.again?old.seen:[...new Set([...old.seen,...Object.keys(old.times||{})])]);
  return {since:old.since??now(),...(old.until&&{until:old.until}),...(seen&&{seen}),...(old.times&&{times:old.times}),...(old.was||old.rule?{was:old.was||old.rule}:{})}}
 async function check(rec,s,time){
  const k=rec.id+'-'+s.id,file=path.join(dir,'starts',k+'.json');
  let old=timers.get(k);
  if(!old){old=await readStore(file,{});if(storeBad(file))throw new StoreRefused(file,storeBad(file));timers.set(k,old)}
  const source=hash(JSON.stringify([rec.generation,rec.live.tz,s])),fresh=old.source!==source,rowed=s.on==='rows';
  const list=rowed&&hash(JSON.stringify([rec.generation,s.app,s.tool,s.args,s.key])),when=rowed&&hash(JSON.stringify([rec.live.tz,s.at,s.days,s.dates]));
  const state=fresh?{source,...(rowed&&{list,when,...(s.where&&{rule:{where:s.where,map:s.map}}),...kept(old,s,list,when)})}:{...old};
  const save=async()=>{await updateStore(file,{},db=>{for(const key of Object.keys(db))delete db[key];if(state.until)state.saved=state.until;Object.assign(db,state)},opts);timers.set(k,state)};
  if(old.issue&&(fresh||!rec.on))await trouble?.close?.(old.issue,rec.id,s.id);
  if(!rec.on){
   if(!state.off){state.off=true;delete state.more;delete state.retry;delete state.issue;delete state.seen;delete state.times;delete state.was;delete state.until;delete state.full;await save()}return}
  const reset=fresh||state.off;
  if(reset){if(state.off)state.since=now();delete state.off;state.cursor=time-MIN;state.due=time}
  const poll=s.on==='rows'&&!s.at,before=state.cursor;
  if(!reset&&time<state.due&&(poll||!state.more||state.full))return;
  let slot=state.more||state.retry?{at:state.at,label:state.label}:null;
  if(!poll&&!slot){
   const from=Math.max(time-61*MIN,state.cursor);
   for(const m of moments([s],local(rec.live.tz),from,time))if(m.label!==state.label)slot={at:m.at,label:m.label};
   state.cursor=time;
   if(!slot){if(reset)await save();else timers.set(k,state);return}}
  const previous=state.issue;
  try{
   if(s.on==='time'){await start(rec.id,{sid:s.id,kind:'time',at:slot.at,id:slot.label,key:s.id+':'+slot.label,data:{}});state.label=slot.label}
   else if(await rows(rec,s,state,poll?null:slot)==='again'){state.cursor=before;return await save()}
   delete state.retry;delete state.issue}
  catch(e){
   if(!(e instanceof FlowFault))throw e;
   if(slot&&state.label!==slot.label){Object.assign(state,slot,{retry:true,seen:[]})}
   state.issue=[e.app||s.app,rec.agent,e.reason].join(':');
   if(previous!==state.issue)await trouble?.open?.({flow:rec.id,step:s.id,cause:state.issue,reason:e.reason,agent:rec.agent,app:e.app||s.app,text:mask(e.message),at:now()})}
  if(previous&&previous!==state.issue)await trouble?.close?.(previous,rec.id,s.id);
  state.due=time+(state.full?15:poll?s.every:state.retry?5:1)*MIN;
  // a look that found nothing new is not written down each time, its moment now and then
  if(poll&&!reset&&!((state.until||0)-(state.saved||0)>6*HOUR)&&old.seen&&old.seen.length===state.seen?.length&&JSON.stringify(old.times)===JSON.stringify(state.times)&&previous===state.issue&&old.more===state.more)timers.set(k,state);
  else await save()}
 const busy=new Map();
 const due=(rec,time)=>(rec.live?.starts||[]).filter(s=>s.on==='time'||s.on==='rows').flatMap(s=>{
  const k=rec.id+'-'+s.id;
  if(busy.has(k))return [];
  busy.set(k,check(rec,s,time).catch(warn).finally(()=>busy.delete(k)));
  return [busy.get(k)]});
 async function tick(){
  if(!enabled())return;
  const time=minute(now());
  await Promise.all((await store.list()).flatMap(rec=>due(rec,time)))}
 // Turned on or saved: its lists are looked at now and not at the next round. What is there was there before, what comes a second later is new
 // (a mail in that gap was taken for an old one, 2 Jan 2027). An app that is slow does not hold the button for longer than two seconds.
 // next: what it is about to become. A list that is about to be another one is read one last time, for what came in since the last look.
 const listOf=s=>JSON.stringify([s?.on,s?.app,s?.tool,s?.args,s?.key]);
 async function look(rec,next){
  if(!enabled()||!rec?.live)return;
  const last=next&&rec.live.starts.filter(s=>s.on==='rows'&&!s.at&&listOf(s)!==listOf(next.starts?.find(x=>x.id===s.id)));
  if(last&&!last.length)return;
  let t;const work=async()=>{
   await Promise.all((last||rec.live.starts).map(s=>busy.get(rec.id+'-'+s.id)));
   for(const s of last||[]){const x=timers.get(rec.id+'-'+s.id);if(x)x.due=0}
   await Promise.all(due(last?{...rec,live:{...rec.live,starts:last}}:rec,minute(now())))};
  await Promise.race([work(),new Promise(r=>{t=setTimeout(r,2000)})]);clearTimeout(t)}
 // What this start really brings: the last call of a webhook, the columns of a list and its first row. Kept for a minute. {} when nobody can say now, or
 // when looking would already be a step (a web address): then nothing is refused and nothing is promised.
 const seenOf=new Map();
 async function known(agent,flowId,s){
  if(s?.on==='webhook'){const x=flowId&&await sample(flowId,s.id);return x?{sample:x}:{}}
  if(s?.on!=='rows'||s.app==='web'||!agent||[s.app,s.tool].some(x=>typeof x!=='string')||JSON.stringify(s.args||{}).includes('"todo"'))return {};
  const k=JSON.stringify([agent,s.app,s.tool,s.args]);let x=seenOf.get(k);
  if(!x||x.until<now()){
   x={until:now()+MIN,value:(async()=>{try{
    const data=await read(agent,{app:s.app,tool:s.tool,args:s.args});if(!Array.isArray(data)||!data.length)return {};
    if(Array.isArray(data[0])){const columns=data[0].map(x=>asText(x).trim());return {columns:columns.filter(Boolean),row:Object.fromEntries(columns.map((c,i)=>[c,data[1]?.[i]??'']))}}
    const columns=[...new Set(data.slice(0,20).filter(object).flatMap(Object.keys))];return columns.length?{columns,row:data[0]}:{}}catch{return {}}})()};
   x.value.then(()=>{x.ready=true});seenOf.set(k,x);if(seenOf.size>200)seenOf.delete(seenOf.keys().next().value)}
  // an app that does not answer holds up one person once, not every change they make
  if(x.slow&&!x.ready)return {};
  let t;try{return await Promise.race([x.value,new Promise(r=>{t=setTimeout(()=>{x.slow=true;r({})},3000)})])}finally{clearTimeout(t)}}
 // What a try-out begins with when no earlier start is there: the last call, a real row that fits, or else an invented
 // person. `note` says which, because a result with an example must never look like a result with a real customer.
 async function example(flow,sid){
  const s=flow.starts.find(x=>x.id===sid)||flow.starts[0],at=now(),seen={},made=note=>({input:exampleStart(flow,s,at,seen),note});
  if(s.on==='time'||s.on==='hand')return {input:{sid:s.id,kind:s.on,at,data:{}}};
  if(s.on==='webhook'){const x=await sample(flow.id,s.id);return x?{input:x}:made('It used an example, no call has come in yet.')}
  if(s.on!=='rows')return made('It used an example '+startGives(s).one+'.');
  if(s.app==='web'&&s.args?.key!=null&&!keySites((await store.get(flow.id))?.live).some(x=>x.at===s.id&&keySites(flow).some(y=>y.at===s.id&&y.site===x.site)))return made('It used an example, because the saved key has not been used at this address yet.');
  let list;try{list=table(await read(flow.agent,{app:s.app,tool:s.tool,args:s.args}),s)}catch{return made('It used an example, the list could not be read.')}
  if(list.length)seen.columns=Object.keys(list[0]);
  const inputs=list.slice(0,5000).map(row=>({kind:'rows',sid:s.id,...mapped(row,s.map),id:asText(field(row,s.key)).trim(),at,data:row})).filter(x=>x.id);
  const fits=x=>{try{return !s.where||checkTest(s.where,{start:x})}catch{return false}},hit=inputs.find(fits);
  // which one it was: "the first email that fits" over a mail that nobody expected there told nobody that the search was wrong
  const mail=s.tool==='google_gmail',one=mail?'email':'row',called=x=>nameOf(x)?': '+nameOf(x).replace(/\.$/,'')+'.':'.';
  const fit=s.at&&s.where?inputs.filter(fits):[],of=fit.length;
  return of>1?{input:hit,of,all:fit.slice(0,8).map(nameOf).filter(Boolean),note:of+' '+one+'s fit now, and it runs once for each. This is the first'+called(hit)}:hit?{input:hit,note:(s.where?'It used the first '+one+' that fits':mail?'It used the newest email this search finds':'It used the first row')+called(hit)}:inputs[0]?{input:inputs[0],note:'No '+one+' fits now, so it used the first one'+called(inputs[0])}:
   made(mail&&s.args?.query?'It used an example, this search finds no email now.':'It used an example, the list is empty.')}
 // The next round reads the app again, instead of waiting for its turn.
 const release=cause=>{for(const s of timers.values())if(s.issue===cause)s.due=0};
 function problems(rec){
  if(!rec.on)return [];
  return rec.live.starts.flatMap(s=>{
   const cause=timers.get(rec.id+'-'+s.id)?.issue;
   if(!cause||s.on!=='rows')return [];
   const [app,agent,reason]=cause.split(':');
   return [{flow:rec.id,step:s.id,cause,app,agent,reason}]})}
 // the next look at a list, when it has been looked at since it is on
 const nextLook=rec=>(rec.live?.starts||[]).filter(s=>s.on==='rows'&&s.every).map(s=>timers.get(rec.id+'-'+s.id)).filter(x=>x&&!x.off&&x.due>=minute(now())).map(x=>x.due).sort((a,b)=>a-b)[0]??null;
 return {tick,look,event,hook,address,next,nextLook,sample,known,example,problems,release}}
