import {displayCard} from './display-text.mjs';
import {checkOwner,ownProject} from './pairing.mjs';
import {randomUUID} from 'node:crypto';
import {checkOsModel} from './models.mjs';
// Appending turns leaves the current history intact. A rewind or move replaces it.
export const context=(p,c)=>({projectId:p.id,chatId:c.id,historyId:c.historyId||c.id});
const changed=message=>Object.assign(Error(message),{code:'changed',status:409});
export async function mayStart(store,aqeelos,item,chat){
 const {projectId,chatId,historyId,pairing,sendId}=item;
 if(pairing)await checkOwner(aqeelos,pairing);
 const p=store.state.projects.find(p=>p.id===projectId),c=p?.chats.find(c=>c.id===chatId);
 if(!p||!c||c!==chat)throw changed('The chat moved or was removed. Open the project to choose a chat.');
 if(pairing)ownProject(p,pairing);
 if(p.archived||c.archived)throw changed('This '+(p.archived?'project':'chat')+' is archived. Restore it before sending.');
 if((c.historyId||c.id)!==historyId)throw changed('The chat changed. Review your message in the current chat before sending.');
 if(c.cancelledAfter?.includes(sendId))throw changed('This message was cancelled. Write a new message to send it again.')}
// Serialize the proposed chat with the normal workspace writer. Publish only after the rename succeeds.
export async function saveChat(store,c,patch,projectPatch={}){
 const p=store.state.projects.find(p=>p.chats.includes(c));if(!p)throw Error('Chat not found.');
 const project={...p,...projectPatch,chats:p.chats.map(x=>x===c?{...c,...patch}:x)},next=Object.create(store);
 next.state={...store.state,projects:store.state.projects.map(x=>x===p?project:x)};next.backup=store.backup.bind(store);
 await next.persist();Object.assign(c,patch);Object.assign(p,projectPatch)}
export function queueView(c,agents){
 return {questions:(c.questions||[]).map(({event:e,item})=>displayCard({...e,...(item.historyId!==(c.historyId||c.id)?{changed:true}:{}),next:!agents.get(e.runId)?.pending.has(e.key)})),after:(c.after||[]).map(({user,hold,...q})=>displayCard({...q,sendId:q.key})),afterPaused:c.afterPaused||''}}
export function requestId(id){
 if(id===undefined)return randomUUID();
 if(typeof id!=='string'||!/^[-\w]{1,80}$/.test(id))throw Error('Invalid message id.');
 return id}
export function receipt(c,id){
 const r=c.receipts?.find(x=>x.sendId===id);if(!r)return null;
 const m=c.messages.findLast(m=>m.turnId===r.turnId&&m.role!=='user');
 return {...r,chatId:c.id,versionIds:m?.versionIds||[],error:m?.role==='error'?m.text:null,state:m?.state||(m?.role==='assistant'?'complete':m?.role==='error'?'failed':'stopped'),events:[],pending:[],seq:0}}
// Up to removal the receipt lives with the chat. Keep just the ids when history moves or goes away.
export function keepReceipts(store,p,c){
 if(!p.pairing)return;
 for(const {id,sendId,turnId} of c.receipts||[]){
  const saved=store.state.accepted??=[];
  if(!saved.some(x=>x.id===id&&x.projectId===p.id))saved.push({id,sendId,turnId,chatId:c.id,projectId:p.id,user:p.pairing})}}
export function delivered(store,owner,projectId,sendId){
 const r=owner&&store.state.accepted?.find(x=>x.user===owner&&x.projectId===projectId&&x.sendId===sendId);
 if(r){const {user,...ids}=r;return {...ids,state:'stopped',events:[],pending:[],seq:0,repeated:true}}}
// A bridge reply is in doubt until the turn completes. Preserve the answer with its question
// before resolving the waiting call. On interruption offer it to the person, never auto-send it.
export function settleAnswers(c,complete){
 if(!c.answering?.length)return;
 if(complete)c.messages.at(-1).answers=c.answering.map(q=>({question:q.event.questions[0].question,...q.event.savedAnswers}));
 else c.questions=[...(c.questions||[]),...c.answering];
 delete c.answering}
export function recoverTurn(c,p){
 settleAnswers(c,false);
 if(p){
  for(const q of [...(c.after||[]),c.steering].filter(Boolean))if(!q.historyId)Object.assign(q,context(p,c));
  for(const q of c.questions||[])if(!q.item.historyId){
   const r=c.receipts?.find(r=>r.id===q.event.runId);
   Object.assign(q.item,context(p,c));
   if(!r||r.projectId!==p.id||!c.messages.some(m=>m.turnId===r.turnId))q.item.historyId='changed'}}

 if(c.inflight){
  if(!c.messages.some(m=>m.turnId===c.inflight&&m.role!=='user'))c.messages.push({role:'error',turnId:c.inflight,state:'stopped',text:'This turn was interrupted. Check what changed before sending again.',time:Date.now()});
  delete c.inflight}

 if(c.steering){c.after=[c.steering,...(c.after||[])];delete c.steering;c.afterPaused='Check the last reply before resuming.'}
 if(c.after?.length)c.afterPaused ||= 'Computer restarted'}
function nextItem(run,prompt,key,user){
 return {projectId:run.projectId,chatId:run.chatId,historyId:run.historyId,key,sendId:key,prompt,provider:'aqeelos',mode:run.mode,model:run.model||'',effort:run.effort||'',agent:run.agent||'',agents:run.attached||[],attachments:[],user}}
export function questionRuns(projects,agents){
 const runs=[...agents.values()];
 for(const p of projects)for(const c of p.chats||[])if(c.questions?.length&&!runs.some(r=>r.chatId===c.id&&r.state==='waiting')){
  const e=c.questions[0].event;runs.push({id:e.runId,chatId:c.id,projectId:p.id,state:'waiting',waitReason:'question',since:e.time})}
 return runs}
export function controls({store,agents,aqeelos,live,checkPrompt,startAfter}){
 const managed=r=>r?.provider==='aqeelos'&&!process.env.CBA_ONLINE&&!r.automaticFix&&!r.silent;
 function questions(run){
  if(!managed(run))return;
  run.dropQuestions=()=>store.serialize(async()=>{
   const c=store.chat(run.projectId,run.chatId),keep=q=>q.event.runId!==run.id;
   await saveChat(store,c,{questions:c.questions?.filter(keep),answering:c.answering?.filter(keep)})}).catch(()=>{run.warning='Could not save the closed questions.'});
  run.keepQuestion=event=>store.serialize(async()=>{
   if(run.thenId||run.revoked)return;
   const c=store.chat(run.projectId,run.chatId);
   const q={event:{...event},item:nextItem(run,'',randomUUID(),run.pairing)};
   await saveChat(store,c,{questions:[...(c.questions||[]),q]})})}
 async function answer({id,question,answers,dismiss}){
  const run=agents.get(id),key=Number(question);
  if(process.env.CBA_ONLINE||run&&!managed(run)){
   if(!run)throw Error('Run not found.');run.answer(key,answers);return {ok:true}}
  let start;
  const result=await store.serialize(async()=>{
   for(const p of store.state.projects)for(const c of p.chats){
    const q=c.questions?.find(x=>x.event.runId===id&&x.event.key===key);if(!q)continue;
    if(dismiss&&!run?.pending.has(key)){
     await checkOwner(aqeelos,q.item.user);await saveChat(store,c,{questions:c.questions.filter(x=>x!==q)});return {ok:true}}
    await mayStart(store,aqeelos,{...q.item,pairing:q.item.user},c);
    const a=[].concat(answers?.answer??[]).map(String).filter(x=>x.trim());
    if(a.some(x=>/\[hidden(?: key)?\]/.test(x))&&displayCard(q.event).hidden)throw Error('Part of this is hidden. Show the question before answering.');
    if(!a.length||a.join(', ').length>2000)throw Error('Send an answer up to 2,000 characters.');
    const questions=c.questions.filter(x=>x!==q),pending=run?.pending.get(key);
    if(pending?.question&&Date.now()<pending.event.expires&&!run.stopped){
     await run.checkAccess?.();if(run.stopped||!run.pending.has(key))throw Error('This question has ended.');
     clearTimeout(pending.timer);
     const saved={...q,event:{...q.event,savedAnswers:{answer:a}}};
     try{await saveChat(store,c,{questions,answering:[...(c.answering||[]),saved]})}catch(e){run.deferQuestion(key);throw e}
     if(run.pending.has(key)){run.answer(key,{answer:a});return {ok:true}}
    }
    if(pending?.question)run.deferQuestion(key);
    const item={...q.item,hold:c.afterPaused,prompt:'Question: '+q.event.questions[0].question+'\nAnswer: '+a.join(', ')};
    await saveChat(store,c,{questions,answering:c.answering?.filter(x=>x.item.key!==item.key),after:[item,...(c.after||[])],afterPaused:''});
    if(![...agents.values()].some(r=>r.chatId===c.id&&live(r)))start=[p.id,c];
    return {ok:true,next:true,sendId:item.key}
   }
   throw Error('This question has already been answered or closed.')});
  if(start)await startAfter(...start);return result}
 const steering=new Map();
 async function steer(data){
  const key=JSON.stringify([data.id,data.sendId]);
  if(steering.has(key))return {...await steering.get(key),repeated:true};
  const pending=correct(data);steering.set(key,pending);
  try{return await pending}finally{steering.delete(key)}}
 function recorded(id){
  if(!id||process.env.CBA_ONLINE)return;
  for(const p of store.state.projects)for(const c of p.chats){
   const r=c.receipts?.find(r=>r.id===id&&r.provider==='aqeelos');
   if(r)return {c,r:receipt(c,r.sendId)}}}
 async function correct(data){
  const run=agents.get(data.id),key=data.sendId;
  if(typeof key!=='string'||!/^[-\w]{1,64}$/.test(key))throw Error('Reload Code in your browser to correct this run.');
  const c=managed(run)?store.chat(run.projectId,run.chatId):!run&&recorded(data.id)?.c;
  if(!c)throw Error('Open the chat again to check this turn.');
  const replay=()=>c.messages.find(m=>m.sendId===key||m.afterKey===key)||c.after?.find(q=>q.key===key)||c.steering?.key===key;
  const reply=(state,repeated=false,reason)=>({ok:true,state,sendId:key,repeated,reason,...queueView(c,agents)});
  checkPrompt(data);
  if(replay())return reply(c.steering?.key===key?'sent':c.after?.some(q=>q.key===key)?'next':'taken',true);
  if(!run||c.cancelledAfter?.includes(key))throw Error('This message is no longer waiting.');
  await checkOsModel(aqeelos,run,run.act);await mayStart(store,aqeelos,run,c);
  if(!live(run)||!run.canSteer?.())throw Error('Use After to send this message.');
  const user=run.pairing;
  run.saveSteer=e=>store.serialize(async()=>{
   if(e.state==='sent'){
    if(c.steering||replay()||run.stopped||!live(run))throw Error('This turn changed. Check the chat.');
    return saveChat(store,c,{steering:nextItem(run,e.text,e.sendId,user)})}
   const q=c.steering;if(q?.key!==e.sendId)return;
   if(e.state==='taken')return saveChat(store,c,{steering:null,messages:[...c.messages,{role:'user',text:e.text,sendId:q.key,turnId:run.turnId,steered:true,time:e.time}]});
   await saveChat(store,c,{steering:null,after:[q,...(c.after||[])],...(/before resuming/.test(e.reason)?{afterPaused:e.reason}:{})})});
  const ev=await run.steer(data.prompt,key);return reply(ev.state,false,ev.reason)}
 function stop(data){
  const run=agents.get(data.id);
  if(!run||!live(run))throw Error('No running AI to stop.');
  if(data.then!==undefined){
   if(!managed(run))throw Error('Stop this run before sending.');
   const c=store.chat(run.projectId,run.chatId),key=data.then;
   if(!key||run.thenId&&run.thenId!==key||!(c.after?.some(q=>q.key===key)||c.steering?.key===key))throw Error('This message is no longer waiting.');
   run.thenId=key;void run.dropQuestions?.()}
  run.stopped=true;void run.stop?.();return {stopping:true}}
 async function finish(run,startAfter){
  const c=store.chat(run.projectId,run.chatId);
  const go=await store.serialize(async()=>{
   if(!c.after?.length)return false;
   if(run.stopped&&run.thenId&&run.engineEnded){
    const q=c.after.find(q=>q.key===run.thenId);
    if(q){await saveChat(store,c,{after:[{...q,hold:c.afterPaused||q.hold},...c.after.filter(a=>a!==q)],afterPaused:''});return true}}
   if(c.afterPaused||c.questions?.length)return false;
   if(!run.stopped&&run.state==='complete')return true;
   await saveChat(store,c,{afterPaused:run.stopped||run.state==='stopped'?'Stopped':'Last turn failed'});return false});
  if(go)await startAfter(run.projectId,c)}
 function view(id,after){
  const run=agents.get(id),v=run?.view(after);
  if(process.env.CBA_ONLINE||run&&!managed(run))return v;
  if(!run){const saved=recorded(id);if(saved){const queue=queueView(saved.c,agents);
   return {...saved.r,queue,pending:queue.questions.filter(e=>e.runId===id)}}}
  for(const p of store.state.projects){
   if(run&&run.projectId!==p.id)continue;
   const c=p.chats.find(c=>run?c.id===run.chatId:c.questions?.some(q=>q.event.runId===id));
   if(!c)continue;
   const queue=queueView(c,agents),pending=queue.questions.filter(e=>e.runId===id&&e.next);
   return {...(v||{id,projectId:p.id,chatId:c.id,provider:'aqeelos',state:'stopped',events:[],seq:0}),pending:[...(v?.pending||[]),...pending],queue}}
  return v}
 function exact(projectId,chatId,item){
  const c=store.chat(projectId,chatId);
  const after=c.after?.find(q=>q.key===item);
  if(after)return {text:after.prompt};
  const [id,key]=String(item).split(':'),run=agents.get(id);
  const pending=run?.projectId===projectId&&run.chatId===chatId?run.pending.get(Number(key)):null;
  const e=pending?.event||c.questions?.find(q=>q.event.runId===id&&q.event.key===Number(key))?.event;
  if(!e)throw Error('This item is no longer waiting. Open the chat again.');
  if(e.type==='question')return {text:e.questions.map(q=>q.question).join('\n'),event:{...e,hidden:false}};
  const text=pending.full??e.detail;
  return {text,event:{...e,detail:text,hidden:false,more:false},reviewToken:pending.reviewToken??=randomUUID()}}
 return {steer,stop,finish,questions,answer,view,exact}}
