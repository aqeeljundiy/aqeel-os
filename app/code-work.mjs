// Code from any browser (28 Dec 2026): the projects and chats of a person's own computers, in one list, wherever the person
// is signed in. The computer sends a copy after each change (code/from-browser.mjs), so everything can be read while it is
// off; while it is on, the page's requests are passed on over the link the app already keeps (its long-poll, code.mjs);
// what is written while it is off waits here and starts when it is back.
// Rules: a person reaches only their own computers (admins too: nobody else's). Which requests a computer answers is decided
// on the computer, never here. Turning the switch off there, or removing the computer, deletes its copy.
// Kept in DATA/code-work/<computer>.json (the list and the waiting messages) and DATA/code-work/<computer>/<chat>.json.
import {mask,redact,redactCopy} from './redact.mjs';
import {readStore,saveStore} from './store.mjs';
import {mkdir,rm,readdir} from 'node:fs/promises';
import {createHash,randomBytes} from 'node:crypto';
import path from 'node:path';
const S=(v,n)=>String(v??'').slice(0,n),ID=/^[\w-]{1,80}$/,HERE=75e3;
const bad=(m,s=400)=>Object.assign(Error(m),{status:s});
const mismatch=(w,d)=>w.helperId&&w.helperId!==d.helperId;
const checkChat='Check the chat, this may already have run.';
const MODES=['ask','auto','plan','full'];
// one project as a computer reported it: only the fields the pages use, each cut to size
const waitOf=c=>c.busy==='waiting'?{waitReason:['approval','question','limit','signin'].includes(c.waitReason)?c.waitReason:'unknown',since:Number.isSafeInteger(c.since)&&c.since>0?c.since:0}:{};
const chatOf=c=>({id:S(c.id,80),historyId:S(c.historyId||c.id,80),title:S(c.title,160),at:+c.at||0,n:+c.n||0,mark:S(c.mark,40),...(c.busy?{busy:S(c.busy,12),...waitOf(c)}:{}),...(c.unread?{unread:true}:{}),...(c.timed?{timed:true}:{}),...(c.bad?{bad:true}:{}),...(c.pinned?{pinned:true}:{}),...(c.archived?{archived:true}:{}),...(c.kind?{kind:S(c.kind,20)}:{}),...(c.goal?{goal:S(c.goal,1000)}:{}),...(c.parent?{parent:S(c.parent,80)}:{})});
const projectOf=p=>({id:S(p.id,80),name:S(p.name,80),path:S(p.path,400),at:+p.at||0,createdAt:+p.createdAt||0,changes:+p.changes||0,chats:(Array.isArray(p.chats)?p.chats:[]).filter(c=>ID.test(c?.id)).slice(0,2000).map(chatOf),
 settings:Object.fromEntries(['provider','model','mode','designSystem','agent'].filter(k=>typeof p.settings?.[k]==='string').map(k=>[k,S(p.settings[k],120)])),...(p.git?{git:true}:{}),...(p.repo?{repo:S(p.repo,200)}:{}),...(p.live?.slug?{live:{id:S(p.live.id,80),slug:S(p.live.slug,80),url:S(p.live.url,300)}}:{}),...(p.kind?{kind:S(p.kind,20)}:{}),...(p.section?{section:S(p.section,40)}:{}),...(p.archived?{archived:true}:{}),...(p.worktreeOf?{worktreeOf:S(p.worktreeOf,80)}:{}),...(Array.isArray(p.edits)?{edits:p.edits.slice(0,20).map(Number).filter(Boolean)}:{}),...(p.team?{team:{id:S(p.team.id,80),name:S(p.team.name,80),owner:S(p.team.owner,80),ownerName:S(p.team.ownerName,80),role:S(p.team.role,12),n:+p.team.n||0}}:{})});
export function createCodeWork({DATA,code}){
 const DIR=path.join(DATA,'code-work'),file=k=>path.join(DIR,k+'.json'),chatFile=(k,c)=>path.join(DIR,k,c+'.json');
 let requiredProtocol=()=>0;
 const empty=()=>({at:0,os:'',projects:[],marks:{},waiting:[]});
 const on=k=>code.on?code.on(k):Date.now()-code.seen(k)<HERE;
 const mem=new Map();   // computer → its file, read once
 const read=async k=>{if(!mem.has(k))mem.set(k,readStore(file(k),empty()).then(d=>({...empty(),...d,projects:redactCopy(d.projects||[])})));return mem.get(k)};
 const writing=new Map();
 function serial(k,fn){const work=(writing.get(k)||Promise.resolve()).then(fn,fn);writing.set(k,work);
  const done=()=>{if(writing.get(k)===work)writing.delete(k)};work.then(done,done);return work}
 const save=(k,fn,needed)=>serial(k,async()=>{
  const prev=await read(k);if(needed&&!needed(prev))return;
  const d={...prev,marks:{...prev.marks},waiting:prev.waiting.map(w=>({...w})),delivered:[...(prev.delivered||[])]};
  const out=await fn(d);await mkdir(DIR,{recursive:true});await saveStore(file(k),d,{pretty:0,mode:0o600});mem.set(k,Promise.resolve(d));
  if(d.off||d.projects.length<prev.projects.length||d.waiting.length<prev.waiting.length)await rm(file(k)+'.last-good',{force:true});
  return out});
 const forget=k=>serial(k,async()=>{await rm(file(k),{force:true});await rm(file(k)+'.last-good',{force:true});await rm(path.join(DIR,k),{recursive:true,force:true});mem.delete(k)});

 // ---- the computer's side (its own key)
 async function sync(dev,b){const k=dev.key;if(b.off)return save(k,async d=>{
   d.projects=[];d.marks={};d.off=true;
   for(const w of d.waiting)if(!w.started&&!w.legacy){delete w.delivering;w.error='Not sent. Phone access is off';w.paused=true}
   await rm(path.join(DIR,k),{recursive:true,force:true});return {need:[],waiting:[]}});
  // One durable writer serializes Cancel against the helper's admission, not against a batch in transit.
  if(b.claim||b.start)return save(k,d=>{
   const c=b.claim||b.start,w=d.waiting.find(x=>x.id===c.id&&x.sendId===c.sendId);
   if(d.off||!w||w.error||mismatch(w,d))return b.start?{started:false}:{claimed:false};
   if(b.start){if(!w.delivering)return {started:false};w.started=true;return {started:true}}
   if(c.release){delete w.delivering;delete w.started;delete w.legacy;return {claimed:false}}
   w.delivering=true;if(!c.prepare)w.legacy=true;
   return {claimed:true}});
  let projects=(Array.isArray(b.projects)?b.projects:[]).filter(p=>ID.test(p?.id)).slice(0,1000).map(p=>projectOf(redactCopy(p)));
  return save(k,async d=>{
   // Only explicit local recovery can supersede a withdrawal. A delayed
   // sync from the previous connection cannot bring back an earlier chat.
   if(Array.isArray(b.recovered)){
    const claimed=new Set(b.recovered);
    d.recovered=projects.filter(p=>claimed.has(p.id)).map(p=>p.id);
    if(d.withdrawn)d.withdrawn=d.withdrawn.filter(id=>!claimed.has(id))}
   if(d.withdrawn){const gone=new Set(d.withdrawn);projects=projects.filter(p=>!gone.has(p.id))}
   // On older rows, only a save strictly after the last sync proves
   // non-delivery. Equal timestamps or missing evidence stay uncertain.
   for(const w of d.waiting)if(w.offered===undefined&&d.at&&w.at>d.at&&!w.delivering&&!w.started&&!w.legacy)w.offered=false;
   delete d.off;d.at=Date.now();d.os=S(b.os,20);d.projects=projects;d.helperId=S(b.helperId,80);d.sendVersion=b.sendVersion===1?1:0;d.reviewVersion=b.reviewVersion===1?1:0;
   if(d.sendVersion)for(const w of d.waiting)w.sendId??=w.id;
   for(const a of Array.isArray(b.answered)?b.answered:[]){const w=d.waiting.find(x=>x.id===a.id);if(!w)continue;
    if(a.ok){
     if(w.sendId){if(w.sendId!==a.sendId||!ID.test(a.turnId||'')||!ID.test(a.chatId||'')||w.chatId&&w.chatId!==a.chatId)continue;
      d.delivered.push({id:w.id,sendId:w.sendId,turnId:a.turnId,chatId:a.chatId,done:true})}
     d.waiting=d.waiting.filter(x=>x!==w)}else{delete w.delivering;delete w.legacy;delete w.started;w.error=S(redact(a.error),300)||'It did not start.';w.failedAt=Date.now()}}
   const have=new Set(projects.flatMap(p=>p.chats.map(c=>c.id)));for(const id of Object.keys(d.marks))if(!have.has(id)){delete d.marks[id];await rm(chatFile(k,id),{force:true});await rm(chatFile(k,id)+'.last-good',{force:true})}
   // A changed helper may reconcile a claim by its durable id. Never auto-send an unrelated old draft.
   if(d.sendVersion&&b.claimVersion)for(const w of d.waiting)if(w.sendId&&d.helperId&&mismatch(w,d)){
    const p=projects.find(x=>x.id===w.projectId),c=p?.chats.find(x=>x.id===w.chatId);
    const same=p&&!p.archived&&(!w.chatId||c&&!c.archived&&c.historyId===w.historyId);
    if(w.delivering||w.offered===false&&same)w.helperId=d.helperId}
   const busy=new Set(projects.filter(p=>p.chats.some(c=>c.busy)).map(p=>p.id));
   const waiting=d.waiting.filter(w=>!w.error&&!mismatch(w,d)&&(!w.sendId||d.sendVersion)&&(b.claimVersion||!busy.has(w.projectId)));
   // A legacy helper can start a handed-off item without another exchange. Withhold it entirely while busy.
   for(const w of waiting){w.offered=true;if(!b.claimVersion)w.legacy=w.delivering=true}
   return {claimVersion:1,startVersion:1,need:projects.flatMap(p=>p.chats.filter(c=>d.marks[c.id]!==c.mark).map(c=>c.id)),waiting}})}
 async function withdraw(k,requested,local=false){
  const matches=(d,p)=>requested.has(p.id)&&!d.recovered?.includes(p.id);
  return save(k,async d=>{
   const gone=local?requested:new Set(d.projects.filter(p=>matches(d,p)).map(p=>p.id));
   d.withdrawn=[...new Set([...(d.withdrawn||[]),...gone])];
   for(const p of d.projects)if(gone.has(p.id))for(const c of p.chats){
    delete d.marks[c.id];await rm(chatFile(k,c.id),{force:true});await rm(chatFile(k,c.id)+'.last-good',{force:true})}
   d.projects=d.projects.filter(p=>!gone.has(p.id));
   for(const w of d.waiting)if(gone.has(w.projectId)&&!w.error){w.error=checkChat;w.paused=true}
  },d=>local||d.projects.some(p=>matches(d,p)))}
 async function chats(dev,b){const k=dev.key;
  // An older helper always sends from the departing key. Give it the same
  // cleanup and the receipt it expects, even during a rolling update.
  const departing=Array.isArray(b.withdraw);
  if(departing||Array.isArray(b.retire)){
   const ids=new Set((departing?b.withdraw:b.retire).filter(id=>typeof id==='string'&&ID.test(id)));
   for(const key of await code.allKeys())if(key!==k||departing||b.leaving)await withdraw(key,ids,departing&&key===k);
   return departing?{withdrawn:true}:{retired:true}}
  return save(k,async d=>{
  if(d.off)return {ok:true};const known=new Set(d.projects.flatMap(p=>p.chats.map(c=>c.id)));
  for(const raw of (Array.isArray(b.chats)?b.chats:[]).slice(0,400)){const c=redactCopy(raw);if(!ID.test(c?.id)||!known.has(c.id))continue;await mkdir(path.join(DIR,k),{recursive:true});
   await saveStore(chatFile(k,c.id),{id:c.id,syncedAt:Date.now(),project:S(c.project,80),historyId:S(c.historyId||c.id,80),title:S(c.title,160),at:+c.at||0,n:+c.n||0,from:+c.from||0,goal:S(c.goal,1000),kind:S(c.kind,20),messages:(Array.isArray(c.messages)?c.messages:[]).slice(-400)},{pretty:0,mode:0o600});d.marks[c.id]=S(c.mark,40)}
  return {ok:true}})}

 // ---- one request of the person's page, answered by their computer
 const asks=new Map();
 function relay(k,name,{route,body}){if(!on(k))return Promise.reject(bad(name+' is off, or aqeelOS Code is not open on it.',503));
  const id='w'+randomBytes(9).toString('hex');return new Promise((res,rej)=>{const t=setTimeout(()=>{if(asks.delete(id))rej(bad(name+' did not answer in time.',504))},route==='/api/workspace/chat/search'?4500:60e3);t.unref?.();
   asks.set(id,{dev:k,res:r=>{clearTimeout(t);res(r)}});
   if(!code.push(k,{id,kind:'api',route:S(route,2000),...(body===undefined?{}:{body})},()=>asks.has(id))){asks.delete(id);clearTimeout(t);rej(bad(name+' is not connected right now.',503))}})}
 function done(dev,b){const a=asks.get(String(b.id));if(!a||a.dev!==dev.key)return false;asks.delete(String(b.id));a.res(b.state==='failed'?{status:502,json:{error:S(redact(b.text),300)}}:b);return true}

 // ---- the person's side
 // A removed key loses every copy. Only its writer's unsent texts survive, with no delivery route.
 const uncertain=w=>w.started||w.legacy;
 const held=w=>({...w,unconfirmed:true,error:'Delivery not confirmed'});
 const drafts=user=>'drafts-'+createHash('sha256').update(user).digest('hex');
 async function retire(user,k){
  await serial(k,async()=>{
   const rows=(await read(k)).waiting;
   if(rows.length)await save(drafts(user),d=>{d.off=true;
    for(const w of rows){
     const id=createHash('sha256').update(k+'|'+w.id).digest('hex').slice(0,24);
     const draft={id,at:w.at,prompt:w.prompt,paused:true,error:'Not sent. Phone access is off'};
     if(!d.waiting.some(x=>x.id===id))d.waiting.push(uncertain(w)?held(draft):draft)}})})}
 async function mine(user){
  const devices=(await code.own(user)).filter(d=>!d.box),key=drafts(user);
  if((await read(key)).waiting.length)devices.push({key,id:'drafts',name:'Saved messages'});
  return devices}
 const one=async(user,id)=>{const d=(await mine(user)).find(x=>x.id===String(id||''));if(!d)throw bad('That computer was not found.',404);return d};
 const display=w=>{if(!w.prompt)return w;const m=mask(w.prompt);return m.hidden?{...w,prompt:m.text,hidden:true}:w};
 const waiting=d=>d.waiting.map(display).map(w=>uncertain(w)?{...held(w),...(w.sendId&&!d.sendVersion?{error:'Delivery not confirmed. Update Code on the project computer.'}:{})}:w.paused?w:mismatch(w,d)?{...w,error:checkChat}:w.sendId&&!d.sendVersion&&!w.error?{...w,error:'Update Code on the project computer to deliver this message.'}:w);
 async function overview(user){const out=[];for(const d of await mine(user)){const w=await read(d.key);out.push({id:d.id,name:d.name,protocol:d.protocol||0,requiredProtocol:requiredProtocol(user),os:w.os||'',on:!w.off&&on(d.key),last:Math.max(d.last||0,code.seen(d.key)),at:w.at,off:Boolean(w.off),version:d.report?.version||'',projects:w.projects,helperId:w.helperId||'',sendVersion:w.sendVersion||0,reviewVersion:w.reviewVersion||0,waiting:waiting(w)})}return {computers:out}}
 async function chat(user,id,chatId){const d=await one(user,id);if(!ID.test(chatId))throw bad('That chat was not found.',404);const w=await read(d.key);
  if(w.off)throw bad('Browser access is off.',403);
  const project=w.projects.find(p=>p.chats.some(x=>x.id===chatId));if(!project)throw bad('That chat was not found.',404);
  const c=await readStore(chatFile(d.key,chatId),null);if(c?.project&&c.project!==project.id)throw bad('That chat was not found.',404);
  return {...(redactCopy(c)||{id:chatId,messages:[],missing:true}),waiting:waiting(w).filter(x=>x.chatId===chatId)}}
 async function wait(user,id,b){const d=await one(user,id),prompt=typeof b.prompt==='string'?b.prompt:'';
  if(prompt.length>12000)throw bad('Enter a request up to 12,000 characters.');if(!prompt.trim())throw bad('Write what Code should do.');if(!ID.test(b.projectId))throw bad('Choose a project.');
  return save(d.key,w=>{if(w.off)throw bad('Using this computer from a browser is turned off on it.',403);if(b.sendId!==undefined){
    if(typeof b.sendId!=='string'||!ID.test(b.sendId))throw bad('Invalid message id.');
    const first=w.waiting.find(m=>m.id===b.sendId)||w.delivered.find(m=>m.id===b.sendId);if(first)return {...display(first),repeated:true}}
   if(mismatch(b,w))throw bad(checkChat,409);
   if(w.waiting.length>=50)throw bad('50 messages already wait for '+d.name+'. Turn it on first.');const p=w.projects.find(p=>p.id===b.projectId);if(!p||b.chatId&&!p.chats.some(c=>c.id===b.chatId))throw bad('That project was not found.',404);
   const c=p.chats.find(c=>c.id===b.chatId);
   if(p.archived||c?.archived)throw bad('This '+(p.archived?'project':'chat')+' is archived. Restore it before sending.',409);
   if(c&&b.historyId&&b.historyId!==(c.historyId||c.id))throw bad('The chat changed. Open it before sending.',409);
   if(b.attachments?.length)throw bad('Reconnect before sending files.');
   if(b.provider&&b.provider!=='aqeelos')throw bad('Choose an aqeelOS model.');
   const m={offered:false,id:b.sendId||randomBytes(9).toString('hex'),...(b.sendId?{sendId:b.sendId}:{}),...(b.helperId?{helperId:b.helperId}:{}),at:Date.now(),projectId:b.projectId,...(c?{historyId:c.historyId||c.id}:{}),chatId:ID.test(b.chatId||'')?b.chatId:'',prompt,provider:'aqeelos',osOnly:true,model:S(b.model,120),effort:S(b.effort,20),mode:MODES.includes(b.mode)?b.mode:'ask',kind:S(b.kind,20),agent:S(b.agent,64),agents:(Array.isArray(b.agents)?b.agents:[]).slice(0,6).map(a=>S(a,64))};w.waiting.push(m);return display(b.sendId?m:{...m,prompt:prompt.trim()})})}
 async function cancel(user,id,mid,discard=false){const d=await one(user,id);return save(d.key,w=>{const item=w.waiting.find(x=>x.id===mid);
   if(!discard&&item?.started||w.delivered.some(x=>x.id===mid&&x.done))throw bad('Delivery has started. Open the chat to stop the run.',409);
   if(!discard&&item?.legacy)throw bad('The older helper has not confirmed delivery. Check the chat before sending again.',409);
   const n=w.waiting.length;if(w.waiting.some(x=>x.id===mid&&x.sendId))w.delivered.push({id:mid,sendId:mid,cancelled:true});w.waiting=w.waiting.filter(x=>x.id!==mid);return {ok:w.waiting.length<n,...(item&&uncertain(item)?{discarded:true}:{})}})}
 // messages wait and this computer just asked for work: it is told to look at them (after 30 s again, so one that cannot is not asked all day)
 const told=new Map();
 async function due(dev){if(dev.box||Date.now()-(told.get(dev.key)||0)<30e3)return null;const d=await read(dev.key);if(!d.waiting.some(w=>!w.error&&!mismatch(w,d)&&(!w.sendId||d.sendVersion)))return null;told.set(dev.key,Date.now());return {id:'s'+randomBytes(9).toString('hex'),kind:'sync'}}
 // A long list of completions must never push a pending request out of the bell.
 async function now(user){const waits=new Map(),done=[],day=Date.now()-864e5;
  for(const d of await mine(user)){const w=await read(d.key);if(w.off)continue;const live=on(d.key);
   for(const p of w.projects)if(!p.archived)for(const c of p.chats){
    if(c.archived)continue;
    const row={pc:d.id,computer:d.name,project:p.id,name:p.name,chat:c.id,title:c.title,at:c.at};
    if(c.busy==='waiting'&&live)waits.set(JSON.stringify([d.id,p.id,c.id]),{...row,state:'you',...waitOf(c)});
    else if(!c.busy&&c.unread&&c.at>day)done.push({...row,state:c.bad?'failed':'done'})}}
  return {chats:[...[...waits.values()].sort((a,b)=>b.since-a.since),...done.sort((a,b)=>b.at-a.at).slice(0,40)]}}
 // removed computers leave no copy behind
 async function clean(){const keep=new Set((await code.allKeys()));for(const f of await readdir(DIR).catch(()=>[])){const k=f.replace(/\.json(\.last-good)?$/,'');if(/^[0-9a-f]{16}$/.test(k)&&!keep.has(k))await forget(k)}}

 // the routes a computer calls with its key; true when handled
 async function device(req,res,p,dev,{readBody,send}){if(req.method!=='POST')return false;const what=p.slice('/ui/code/work/'.length);if(!['sync','chats','done'].includes(what))return false;
  if(dev.box)return send(res,403,{error:'This works on a person’s own computer only.'}),true;
  let b;try{b=JSON.parse(await readBody(req,what==='done'?18e6:12e6)||'{}')}catch(e){return send(res,e.status||400,{error:'The request could not be read.'}),true}
  try{return send(res,200,what==='sync'?await sync(dev,b):what==='chats'?await chats(dev,b):{ok:done(dev,b)}),true}catch(e){return send(res,e.status||500,{error:e.message}),true}}
 // the routes of the person's page
 async function user(req,res,p,url,u,{readBody,send}){const q=url.searchParams,what=p.slice('/ui/code/work'.length);
  try{let b={};if(req.method==='POST'){try{b=JSON.parse(await readBody(req,16e6)||'{}')}catch{throw bad('The request could not be read.')}}
   if(what===''&&req.method==='GET')return send(res,200,await overview(u.id)),true;
   if(what==='/now'&&req.method==='GET')return send(res,200,await now(u.id)),true;
   if(what==='/chat'&&req.method==='GET')return send(res,200,await chat(u.id,q.get('pc'),String(q.get('chat')||''))),true;
   if(what==='/text'&&req.method==='GET'){
    res.setHeader('cache-control','private, no-store');
    const d=await one(u.id,q.get('pc')),w=await read(d.key),item=w.waiting.find(x=>x.id===q.get('item'));
    if(!item)throw bad('This message is no longer waiting. Open the chat again.',404);
    return send(res,200,{text:item.prompt}),true}
   if(what==='/wait'&&req.method==='POST')return send(res,200,await wait(u.id,b.pc,b)),true;
   if(what==='/cancel'&&req.method==='POST')return send(res,200,await cancel(u.id,b.pc,String(b.id||''),b.discard===true)),true;
   if(what==='/ask'&&req.method==='POST'){const d=await one(u.id,b.pc),pc=await read(d.key);if(pc.off)throw bad('Browser access is off.',403);
    if(!pc.reviewVersion&&b.body?.decision&&b.body.decision!=='decline'&&new URL(b.route,'http://x').pathname==='/api/workspace/agent/decide'){
     const view=await relay(d.key,d.name,{route:'/api/workspace/agent?id='+encodeURIComponent(b.body.id)});
     const v=view.json,e=(v?.pending||v?.events||[]).find(e=>e.type==='approval'&&e.key===Number(b.body.approval));
     if(view.status!==200||!e||e.more||v.provider==='aqeelos'&&e.kind==='file'&&!e.reviewed)throw bad('Update Code on the project computer to review this change.',409);
     if((await one(u.id,b.pc)).key!==d.key||(await read(d.key)).off)throw bad('Computer access changed.',403)}
    res.setHeader('cache-control','private, no-store');
    const r=await relay(d.key,d.name,{route:b.route,body:b.body});
    if((await one(u.id,b.pc)).key!==d.key||(await read(d.key)).off)throw bad('Computer access changed.',403);
    if(b.route==='/api/workspace/chat/search'){
     if(r.status!==200||!Array.isArray(r.json?.hits))return send(res,[403,404,503].includes(r.status)?r.status:502,{error:r.status===404||r.status===403&&!pc.sendVersion?'Update Code on the project computer to search chats.':'Chat search is unavailable.'}),true;
     return send(res,200,redactCopy(r.json)),true}
    if(r.b64!==undefined){const buf=Buffer.from(String(r.b64),'base64'),type=/^[\w.+-]+\/[\w.+-]+(;\s*charset=[\w-]+)?$/.test(r.type||'')?r.type:'application/octet-stream';
     // bytes for the page to use itself: never opened as a page of aqeelOS
     res.writeHead(Number(r.status)||200,{'content-type':/^image\/(png|jpeg|webp|gif|avif)$|^application\/(pdf|zip)$|^video\//.test(type)?type:'application/octet-stream','x-code-type':type,...(type==='application/zip'&&typeof r.leftOut==='string'&&/^[!-~]{1,8192}$/.test(r.leftOut)?{'x-code-left-out':r.leftOut}:{}),'content-disposition':'attachment','x-frame-seq':String(Number(r.seq)||0),'x-content-type-options':'nosniff','cache-control':'no-store'});res.end(buf);return true}
    return send(res,Math.min(599,Math.max(200,Number(r.status)||200)),r.json&&typeof r.json==='object'?(/^\/api\/workspace\/(chat|list)(\?|$)/.test(b.route)?redactCopy(r.json):r.json):{}),true}
   return send(res,404,{error:'Not found'}),true}
  catch(e){return send(res,e.status||500,{error:e.message}),true}}
 return {requireProtocol:fn=>{requiredProtocol=fn},device,user,clean,retire,due,overview,now,chat,wait,cancel,sync,chats,relay,done}}
