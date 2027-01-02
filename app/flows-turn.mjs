// Who answers a message that somebody sends an agent: the flow, or the agent as always (2 Jan 2027). An agent answers everybody in its own
// chats, so a flow that also writes back gave that person two replies. Now the flow has the first word: the agent waits until the flow's plain
// checks are through. Comes the flow to a reply (or to a question to you about one), the flow answers. Comes it to none, stops, breaks or takes
// too long, the agent answers as if there were no flow. Nothing here can leave a message without both: every doubt ends with the agent.
// One exception, a "careful" flow: it asks you before it answers, or says that nobody answers. There a doubt is not the agent's, or the one
// reply you wanted to see first goes out unseen because a sheet was signed out (a tester's customer, 2 Jan 2027). Such a message is "held":
// the engine keeps it and asks again, the flow goes on when it can, and if it turns out not to be for the flow the agent still answers it.
import {walk,RUN_OPEN,REPLY,fillText,checkTest,usesFirst} from './flows-shape.mjs';

const low=x=>String(x||'').toLowerCase();
// the step writes back to the person who wrote, on the channel they wrote on
export const repliesTo=(s,platform)=>s?.do==='send'&&(s.to==='{start.contact}'||s.args?.to==='{start.contact}')&&
 (!platform||s.app===REPLY||low(platform)===low(s.app)||low(platform)==='whatsapp'&&low(s.app)==='kirimdev');
export const replyAhead=(list,p)=>{for(const s of list||[]){
 if(repliesTo(s,p))return true;
 if(s.do==='wait'||s.do==='stop')return false;
 if(s.do==='if'&&(replyAhead(s.then,p)||replyAhead(s.else,p)))return true}
 return false};
// the same, or a place where the flow says that nobody answers ("silent" on a stop): then the agent waits for that word too
export const decides=(list,p)=>{for(const s of list||[]){
 if(repliesTo(s,p)||s.do==='stop'&&s.silent)return true;
 if(s.do==='wait'||s.do==='stop')return false;
 if(s.do==='if'&&(decides(s.then,p)||decides(s.else,p)))return true}
 return false};
// Once the chat's own agent has answered, a step that only writes the reply has nothing left to do: no tokens for it.
// Any other mention of its answer, in a check, a row or a message to you, keeps it.
export function onlyForReply(list,i,flow,p){
 const id=list[i].id,says=new RegExp('\\b'+id+'\\b');let used=false;
 for(const {step:s} of walk(flow.steps)){
  if(s.id===id||!says.test(JSON.stringify({...s,then:null,else:null})))continue;
  const at=list.indexOf(s);
  if(!repliesTo(s,p)&&!(s.do==='ask'&&at>i&&replyAhead(list.slice(at+1),p)))return false;
  used=true}
 return used}
// The stops where nothing was written back yet and the flow does not say that nobody answers: the agent of the chat answers there, as always. "Stop" alone
// read as silence, and the reply that went out after it stood nowhere (a tester's customer, 2 Jan 2027).
export function leaves(flow){
 const ids=new Set();
 if(!flow.starts.some(s=>s.on==='event'&&s.event==='message.in'&&decides(flow.steps,s.platform)))return ids;
 const go=(list,done)=>{for(const s of list||[]){
  if(s.do==='stop'){if(!s.silent&&!done)ids.add(s.id);return}
  if(s.do==='if'){go(s.then,done);go(s.else,done);if(replyAhead([s]))done=true}
  if(repliesTo(s)||s.do==='wait')done=true}};
 go(flow.steps,false);return ids}
// Several flows can write back to the same message, and it gets one answer. Who: the older flow, until somebody puts another one first. It was the one that
// was ready first, so a complaint could end with the price list (a tester's customer, 2 Jan 2027). -> for each start, who goes before this flow and who after it.
export const goesFirst=(a,b)=>(a.rank??a.created)-(b.rank??b.created)||(a.id<b.id?-1:1);
export function rivalsOf(rec,flow,all){
 const starts=f=>f.starts.filter(s=>s.on==='event'&&s.event==='message.in'&&replyAhead(f.steps,s.platform)),others=all.filter(x=>x.id!==rec.id&&x.on&&x.live&&!x.removed).sort(goesFirst);
 return starts(flow).map(s=>{
  const l=others.filter(x=>starts(x.live).some(y=>(!s.platform||!y.platform||low(s.platform)===low(y.platform))&&String(s.chat||'')===String(y.chat||'')));
  return {at:s.id,before:l.filter(x=>goesFirst(x,rec)<0),after:l.filter(x=>goesFirst(x,rec)>0)}}).filter(x=>x.before.length||x.after.length)}
// A check that nobody has come to yet, as far as it can be told from what is known: true, false, or null when a look or an answer is still missing.
function guess(t,scope){
 const k=Object.keys(t||{})[0],v=t?.[k];
 if(k==='and'||k==='or'){const l=v.map(x=>guess(x,scope)),stop=k==='or';return l.includes(stop)?stop:l.includes(null)?null:!stop}
 if(k==='not'){const x=guess(v,scope);return x===null?null:!x}
 const refs=k==='empty'?[v]:k==='hours'||k==='days'?[]:k==='found'?v:[v?.[0],v?.[1]?.ref];
 if(usesFirst(t)||refs.some(r=>typeof r==='string'&&!Object.hasOwn(scope,r.split('.')[0])))return null;
 try{return checkTest(t,scope)}catch{return null}}
const side=(s,steps,scope)=>{const took=steps[s.id]?.out?.took;if(took||!scope||s.once)return took||null;const g=guess(s.test,scope);return g===null?null:g?'then':'else'};
// What can still come of a list: can = a reply, or the word that nobody answers. care = one that you see first, or silence on purpose. on = it may go past its end.
function ahead(list,x,asked=false){
 const out={on:true,can:false,care:false};
 for(const s of list||[]){
  if(repliesTo(s,x.p))return {...out,on:false,can:true,care:out.care||asked};
  if(s.do==='stop'&&s.silent)return {on:false,can:true,care:true};
  if(s.do==='stop'||s.do==='wait')return {...out,on:false};
  if(s.do==='ask')asked=true;
  if(s.do!=='if')continue;
  const took=side(s,x.steps,x.scope);if(took==='same')continue;
  const ways=(took?[s[took]]:[s.then,s.else]).map(l=>ahead(l,x,asked)),past=ways.filter(w=>w.on);
  for(const w of ways){out.can||=w.can;out.care||=w.care}
  if(!past.length)return {...out,on:false};
  asked=past.some(w=>w.asked)}
 return {...out,asked}}
// the channels where an agent waits for this flow, and those where it waits for as long as it takes
const placesOf=(flow,is)=>flow.starts.filter(s=>s.on==='event'&&s.event==='message.in'&&is(s.platform)).map(s=>low(s.platform)||'*');
export const waitsFor=flow=>placesOf(flow,p=>decides(flow.steps,p));
export const carefulFor=flow=>placesOf(flow,p=>!!ahead(flow.steps,{p,steps:{}}).care);
// You see a reply first, and still not everybody comes to you: behind these checks the flow writes nothing, so the agent of the chat answers, unseen.
// words = only these words get through, first = only the first message in so many days (or only the later ones), rest = any other check.
export function pastYou(flow){
 const out=[],add=x=>{if(!out.some(y=>y.at===x.at&&y.kind===x.kind))out.push(x)};
 for(const start of flow.starts.filter(s=>s.on==='event'&&s.event==='message.in')){
  const p=start.platform,way=steps=>ahead(flow.steps,{p,steps});if(!way({}).care)continue;
  // on: which way each check went for a message that is here now. It comes back for the steps after the list, or null when nothing gets that far.
  const go=(list,on)=>{for(const s of list||[]){
   if(repliesTo(s,p)||s.do==='stop'||s.do==='wait')return null;
   if(s.do!=='if')continue;
   const take=took=>({...on,[s.id]:{out:{took}}}),gone=took=>{const w=way(take(took));return !w.care&&!w.can};
   const w=way(on);
   if(w.care||w.can){
    const lost=['then','else'].filter(gone);
    if(lost.length===1)for(const x of why(s,lost[0]))add(x);
    if(s.once&&gone('same'))add({at:s.id,kind:'rest',stop:false})}
   const past=[go(s.then,take('then')),go(s.else,take('else'))].filter(Boolean);
   if(s.once)continue;
   if(!past.length)return null;
   on=Object.assign({},...past);if(past.length>1)delete on[s.id]}
   return on};
  go(flow.steps,{})}
 return out}
function why(s,lost){
 const found=[],end=s[lost].at(-1),stop=end?.do==='stop',go=(t,yes)=>{for(const [k,v] of Object.entries(t||{}))if(k==='and'||k==='or')v.forEach(x=>go(x,yes));else if(k==='not')go(v,!yes);
  else if(k==='has'&&v[0]==='start.text'&&yes===(lost==='else')){const words=[].concat(v[1]).filter(w=>typeof w==='string');if(words.length)found.push({kind:'words',words})}
  else if(k==='first'&&Number.isFinite(v[1]))found.push({kind:'first',days:v[1],later:yes===(lost==='else')})};
 go(s.test,true);
 return (found.length?found:[{kind:'rest',stop}]).map(x=>({at:x.stop?end.id:s.id,...x}))}

// 'yes' it went out, you are asked about it, or the flow says that nobody answers · 'ready' nothing is missing, it is on its way · 'soon' an agent is writing it · 'maybe' a look or a
// check is still open · 'held' it broke or waits for an app, and the agent may not answer instead (careful) · 'no' there will be none.
// turn: who got the message in the end, the 'agent', an 'other' flow, 'mine' (promised already) or 'held' (the engine keeps it).
export const answers=(flow,run)=>stand(flow,run).say;
export function stand(flow,run){
 if(run.turn==='agent'||run.turn==='other')return {say:'no'};
 const p=run.start?.data?.platform,steps=run.steps||{},scope={start:run.start||{}},went=s=>['sent','unsure'].includes(steps[s.id]?.state),all=[...walk(flow.steps)].map(w=>w.step);
 let open='ready';const still=v=>{if(open==='ready')open=v};
 if(all.some(s=>s.do==='stop'&&s.silent&&steps[s.id]?.state==='done'))return {say:'yes'};
 for(const s of all)if(steps[s.id]?.state==='done'&&s.do!=='if'){if(s.do==='look')Object.assign(scope,steps[s.id].out);else scope[s.id]=steps[s.id].out}
 const go=list=>{for(const [i,s] of (list||[]).entries()){
  const x=steps[s.id];
  if(repliesTo(s,p)){
   // sends next to each other are tried together: one that arrived is the answer, and only when all of them are lost there is none
   const batch=[];for(const o of list.slice(i)){if(o.do!=='send')break;if(repliesTo(o,p))batch.push(o)}
   if(batch.some(went)||run.state==='asked')return 'yes';
   if(batch.every(o=>['failed','skipped','paused'].includes(steps[o.id]?.state)))return 'no';
   // a text with a hole in it never leaves, so that is known before anybody waits for it
   return open==='ready'&&x?.state!=='sending'&&!s.tool&&fillText(s.text,scope).missing.length?'no':open}
  if(s.do==='stop'&&s.silent)return open==='ready'?'yes':open;
  if(s.do==='stop'||s.do==='wait')return 'no';   // what is sent after days is a follow-up, not the answer
  if(s.do==='if'){
   const took=side(s,steps,scope);
   if(!took){if(decides([s],p))return run.state==='asked'?'yes':open==='soon'?open:'maybe';still('maybe');continue}
   const r=took==='same'?null:go(s[took]);if(r)return r}
  // Only a reply that exists is an answer: the model can be signed out, or today's tokens used up.
  else if(['look','script','agent','ask'].includes(s.do)&&x?.state!=='done')still(s.do==='agent'?'soon':'maybe')}
  return null};
 const way=ahead(flow.steps,{p,steps,scope}),r=go(flow.steps)||'no';
 if(r==='yes'||!way.can)return {say:r==='yes'?r:'no'};
 // It broke, was stopped or got a no before the reply went out. With an unsure reply the message may be there already.
 const lost=r==='no'||!['waiting','running','asked','unsure'].includes(run.state)&&!all.some(s=>repliesTo(s,p)&&(went(s)||steps[s.id]?.state==='sending'));
 if(!lost)return {say:r,care:way.care};
 // A person said no or stopped it, or nobody gave the yes: then nobody answers, and that was the point of asking.
 return way.care?{say:['skipped','stopped'].includes(run.state)?'yes':'held',care:true}:{say:'no'}}
const idIn=k=>{try{return String(JSON.parse(k).at(-1))}catch{return ''}};

// limit: for the looks and checks, long: as long as an agent writes. Then the agent of the chat answers, or the message is held.
export function createFlowTurn({store,runner,limit=45e3,long=120e3,now=Date.now,clock=now,alone=async()=>{}}){
 const copies=new Map(),asked=new Map(),kept=new Map(),KEEP=24*3600e3,GONE=90e3;
 const flowOf=async r=>{const k=r.flow+'|'+r.version;if(!copies.has(k)){if(copies.size>200)copies.clear();copies.set(k,await store.flowAt(r.flow,r.version))}return copies.get(k)};
 const said=async r=>{const f=await flowOf(r);return f?stand(f,r):{say:'no'}};
 async function verdict(runs){
  const recs=new Map(runs.length>1?(await store.list()).map(x=>[x.id,x]):[]),of=r=>recs.get(r.flow)||{created:Infinity,id:r.flow},list=[];
  for(const r of [...runs].sort((a,b)=>goesFirst(of(a),of(b))))list.push(await said(r));
  // one that goes first and shows you its reply before it goes out is not passed by, also when it cannot go on now
  const all=list.map(x=>x.say),first=list.find(x=>x.say!=='no');
  if(first?.care&&!all.includes('yes'))return first.say==='maybe'?'wait':first.say;
  return all.includes('yes')?'flow':all.includes('ready')?'ready':all.includes('soon')?'soon':all.includes('maybe')?'wait':all.includes('held')?'held':'agent'}
 const isHeld=r=>r.turn==='held'||kept.has(r.id);
 const mark=(runs,turn)=>Promise.all(runs.filter(r=>RUN_OPEN.includes(r.state)||isHeld(r)).map(r=>store.markTurn(r.flow,r.id,turn).catch(()=>{})));
 // The agent answers now. What is still open in these runs goes on (a row, a note to the team), only without the late reply.
 const agent=async runs=>{await mark(runs,'agent');for(const r of runs)kept.delete(r.id);return 'agent'};
 // The reply is complete but waits its turn (messages that are joined, a slow channel). It is promised, so a restart does not give it away.
 const promise=async runs=>{for(const r of runs)if((await said(r)).say==='ready')await mark([r],'mine');return 'flow'};
 // Nobody answers for now: the engine keeps the message, and asks again (later).
 const hold=async runs=>{for(const r of runs)if((await said(r)).care){kept.set(r.id,r);await mark([r],'held')}return 'held'};
 const care=async runs=>{for(const r of runs)if((await said(r)).care)return true;return false};
 // begin(took) starts the flows and names the runs they made. The answer comes with the first save that settles it.
 async function decide(contact,begin,id){
  const all=new Map(),mine=new Set();let wake=()=>{};
  const off=runner.on(r=>{if(r.start?.contact===contact){all.set(r.id,r);wake()}});
  const runs=()=>[...mine].map(id=>all.get(id));
  try{
   if(!await begin(r=>{mine.add(r.id);if(!all.has(r.id))all.set(r.id,r)}))return 'agent';
   for(const from=now();;){
    const next=new Promise(r=>{wake=r}),v=await verdict(runs()),left=from+(v==='soon'?long:limit)-now();
    if(v==='flow')return v;
    if(v==='ready'&&left<=0)return promise(runs());
    if(v==='held'||left<=0&&await care(runs())){asked.set(contact+'|'+id,clock());return hold(runs())}
    if(v==='agent'||left<=0)return agent(runs());
    let t;await Promise.race([next,new Promise(r=>{t=setTimeout(r,left)})]);clearTimeout(t)}}
  finally{off()}}
 async function runsOf(ids,is){
  const runs=(await store.openRuns()).filter(r=>ids.includes(r.flow)&&is(r));
  for(const id of ids)runs.push(...(await store.runs(id,{limit:20})).filter(is));
  // one that broke and still holds its message is found after any number of others, or the agent answers it unseen
  for(const r of await store.held(ids))if(is(r)&&!runs.some(x=>x.id===r.id))runs.push(r);
  return runs}
 const has=(r,id)=>r.start?.id===id||(r.keys||[]).some(k=>idIn(k)===id);
 // The engine asks again about a message it keeps, every half minute. null: no flow ever heard of it.
 async function later(ids,{contact,id}){
  const runs=await runsOf(ids,r=>r.start?.contact===contact&&has(r,id));
  if(!runs.length)return null;
  asked.set(contact+'|'+id,clock());
  const v=await verdict(runs);
  if(v==='flow')return v;
  if(v==='ready')return promise(runs);
  if(v==='agent')return agent(runs);
  return hold(runs)}
 // The same question about messages that are already there, without waiting: for a line that answers in its own rhythm (kirimdev.mjs).
 // Each message on its own: the answer to the one before says nothing about this one. -> 'flow', 'agent', 'soon', 'wait', 'held', or the ids that are
 // left for the agent when a flow answered only some. Without ids only the newest message counts.
 async function peek(ids,{contact,since,messages,last=false}){
  const runs=await runsOf(ids,r=>r.start?.contact===contact&&['whatsapp','kirimdev'].includes(low(r.start.data?.platform))&&r.at>=since);
  const newest=runs.reduce((a,r)=>!a||r.at>=a.at?r:a,null);
  const list=messages?.length?messages:[newest&&(idIn(newest.keys?.at(-1))||newest.start.id)],left=[];
  const all=[];for(const id of list)all.push([id,runs.filter(r=>has(r,id))]);
  for(const x of all){x.push(await verdict(x[1]));asked.set(contact+'|'+x[0],clock())}
  if(!last&&all.some(x=>!['flow','agent','held'].includes(x[2])))return all.some(x=>x[2]==='soon')?'soon':'wait';
  // one that is held holds the others with it: the agent answers a person's messages together
  let held=false;for(const [,rs,v] of all)if(v==='held'||!['flow','agent','ready'].includes(v)&&await care(rs)){await hold(rs);held=true}
  if(held)return 'held';
  for(const [id,rs,v] of all){if(v==='flow')continue;if(v==='ready'){await promise(rs);continue}await agent(rs);left.push(id)}
  return !left.length?'flow':left.length===list.length?'agent':left}
 // You let the agent answer after all. Only while the engine still keeps the message.
 async function give(run){
  if(!await waiting(run))return 'done';
  if(!lately(run))return 'gone';
  // the flows that waited for this one do not answer on top of it
  const mine=(await flowOf(run))?.agent,same=[];
  for(const r of await store.openRuns())if(r.id!==run.id&&r.start?.contact===run.start.contact&&r.keys.some(k=>run.keys.includes(k))&&(await flowOf(r))?.agent===mine)same.push(r);
  await agent([run,...same]);return 'agent'}
 const lately=r=>[r.start?.id,...(r.keys||[]).map(idIn)].some(id=>clock()-(asked.get(r.start?.contact+'|'+id)||0)<GONE);
 // Who waits without an answer now: for the panel. Not while the flow is at work on it, or "Ayu waits for an answer" stood there a moment after Send.
 const waiting=async r=>isHeld(r)&&!['running','waiting'].includes(r.state)&&['held','soon','maybe','ready'].includes((await said(r)).say)?{give:lately(r)}:null;
 // A kept message is not for this flow after all, and the engine that kept it was restarted: nobody would ever answer. Then you hear it.
 async function tick(){
  for(const [id,was] of kept){
   const r=await store.getRun(was.flow,id);
   if(!r||r.trimmed||r.turn==='agent'||r.turn==='other'){kept.delete(id);continue}
   const {say}=await said(r);
   if(say==='yes'||clock()-r.at>KEEP)kept.delete(id);
   else if(say==='no'&&!lately(r)){kept.delete(id);await alone(r)}}
  for(const [k,at] of asked)if(clock()-at>GONE*2)asked.delete(k)}
 // After a restart nobody waits for these any more: the engine lost its answer and let the agent have the message, or keeps it when the flow is careful.
 async function resume(){
  for(const r of [...await store.openRuns(),...await store.held()]){
   if(r.start?.kind!=='event'||!r.start.data?.platform||r.start.contact==null)continue;
   const f=await flowOf(r);if(!f||!waitsFor(f).length)continue;
   const {say,care}=stand(f,r);if(r.turn==='held'||care&&!r.turn){if(say!=='yes'){kept.set(r.id,r);asked.set(r.start.contact+'|'+r.start.id,clock());if(!r.turn)await store.markTurn(r.flow,r.id,'held')}}
   else if(!r.turn&&['maybe','soon','ready'].includes(say))await store.markTurn(r.flow,r.id,'agent')}}
 return {decide,later,peek,give,waiting,tick,resume}}
