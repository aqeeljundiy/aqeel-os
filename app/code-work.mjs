// Code from any browser (28 Dec 2026): the projects and chats of a person's own computers, in one list, wherever the person
// is signed in. The computer sends a copy after each change (code/from-browser.mjs), so everything can be read while it is
// off; while it is on, the page's requests are passed on over the link the app already keeps (its long-poll, code.mjs);
// what is written while it is off waits here and starts when it is back.
// Rules: a person reaches only their own computers (admins too: nobody else's). Which requests a computer answers is decided
// on the computer, never here. Turning the switch off there, or removing the computer, deletes its copy.
// Kept in DATA/code-work/<computer>.json (the list and the waiting messages) and DATA/code-work/<computer>/<chat>.json.
import {readStore,saveStore} from './store.mjs';
import {mkdir,rm,readdir} from 'node:fs/promises';
import {randomBytes} from 'node:crypto';
import path from 'node:path';
const S=(v,n)=>String(v??'').slice(0,n),ID=/^[\w-]{1,80}$/,HERE=75e3;
const bad=(m,s=400)=>Object.assign(Error(m),{status:s});
const MODES=['ask','auto','plan','full'];
// one project as a computer reported it: only the fields the pages use, each cut to size
const chatOf=c=>({id:S(c.id,80),title:S(c.title,160),at:+c.at||0,n:+c.n||0,mark:S(c.mark,40),...(c.busy?{busy:S(c.busy,12)}:{}),...(c.unread?{unread:true}:{}),...(c.timed?{timed:true}:{}),...(c.bad?{bad:true}:{}),...(c.pinned?{pinned:true}:{}),...(c.archived?{archived:true}:{}),...(c.kind?{kind:S(c.kind,20)}:{}),...(c.goal?{goal:S(c.goal,1000)}:{}),...(c.parent?{parent:S(c.parent,80)}:{})});
const projectOf=p=>({id:S(p.id,80),name:S(p.name,80),path:S(p.path,400),at:+p.at||0,createdAt:+p.createdAt||0,changes:+p.changes||0,chats:(Array.isArray(p.chats)?p.chats:[]).filter(c=>ID.test(c?.id)).slice(0,2000).map(chatOf),
 settings:Object.fromEntries(['provider','model','mode','designSystem','agent'].filter(k=>typeof p.settings?.[k]==='string').map(k=>[k,S(p.settings[k],120)])),...(p.git?{git:true}:{}),...(p.repo?{repo:S(p.repo,200)}:{}),...(p.live?.slug?{live:{id:S(p.live.id,80),slug:S(p.live.slug,80),url:S(p.live.url,300)}}:{}),...(p.kind?{kind:S(p.kind,20)}:{}),...(p.section?{section:S(p.section,40)}:{}),...(p.archived?{archived:true}:{}),...(p.worktreeOf?{worktreeOf:S(p.worktreeOf,80)}:{}),...(Array.isArray(p.edits)?{edits:p.edits.slice(0,20).map(Number).filter(Boolean)}:{}),...(p.team?{team:{id:S(p.team.id,80),name:S(p.team.name,80),owner:S(p.team.owner,80),ownerName:S(p.team.ownerName,80),role:S(p.team.role,12),n:+p.team.n||0}}:{})});
export function createCodeWork({DATA,code}){
 const DIR=path.join(DATA,'code-work'),file=k=>path.join(DIR,k+'.json'),chatFile=(k,c)=>path.join(DIR,k,c+'.json');
 const empty=()=>({at:0,os:'',projects:[],marks:{},waiting:[]});
 const on=k=>code.on?code.on(k):Date.now()-code.seen(k)<HERE;
 const mem=new Map();   // computer → its file, read once
 const read=async k=>{if(!mem.has(k))mem.set(k,readStore(file(k),empty()).then(d=>({...empty(),...d})));return mem.get(k)};
 const save=async(k,fn)=>{const d=await read(k),out=await fn(d);await mkdir(DIR,{recursive:true});await saveStore(file(k),d,{pretty:0,mode:0o600});return out};
 const forget=async k=>{mem.delete(k);await rm(file(k),{force:true});await rm(file(k)+'.last-good',{force:true});await rm(path.join(DIR,k),{recursive:true,force:true})};

 // ---- the computer's side (its own key)
 async function sync(dev,b){const k=dev.key;if(b.off){await forget(k);await save(k,d=>{d.off=true});return {need:[],waiting:[]}}
  const projects=(Array.isArray(b.projects)?b.projects:[]).filter(p=>ID.test(p?.id)).slice(0,1000).map(projectOf);
  return save(k,async d=>{delete d.off;d.at=Date.now();d.os=S(b.os,20);d.projects=projects;
   for(const a of Array.isArray(b.answered)?b.answered:[]){const w=d.waiting.find(x=>x.id===a.id);if(!w)continue;if(a.ok)d.waiting=d.waiting.filter(x=>x!==w);else{w.error=S(a.error,300)||'It did not start.';w.failedAt=Date.now()}}
   const have=new Set(projects.flatMap(p=>p.chats.map(c=>c.id)));for(const id of Object.keys(d.marks))if(!have.has(id)){delete d.marks[id];await rm(chatFile(k,id),{force:true});await rm(chatFile(k,id)+'.last-good',{force:true})}
   return {need:projects.flatMap(p=>p.chats.filter(c=>d.marks[c.id]!==c.mark).map(c=>c.id)),waiting:d.waiting.filter(w=>!w.error)}})}
 async function chats(dev,b){const k=dev.key,d=await read(k);if(d.off)return {ok:true};const known=new Set(d.projects.flatMap(p=>p.chats.map(c=>c.id)));
  for(const c of (Array.isArray(b.chats)?b.chats:[]).slice(0,400)){if(!ID.test(c?.id)||!known.has(c.id))continue;await mkdir(path.join(DIR,k),{recursive:true});
   await saveStore(chatFile(k,c.id),{id:c.id,project:S(c.project,80),title:S(c.title,160),at:+c.at||0,n:+c.n||0,from:+c.from||0,goal:S(c.goal,1000),kind:S(c.kind,20),messages:(Array.isArray(c.messages)?c.messages:[]).slice(-400)},{pretty:0,mode:0o600});d.marks[c.id]=S(c.mark,40)}
  await save(k,()=>{});return {ok:true}}

 // ---- one request of the person's page, answered by their computer
 const asks=new Map();
 function relay(k,name,{route,body}){if(!on(k))return Promise.reject(bad(name+' is off, or aqeelOS Code is not open on it.',503));
  const id='w'+randomBytes(9).toString('hex');return new Promise((res,rej)=>{const t=setTimeout(()=>{if(asks.delete(id))rej(bad(name+' did not answer in time.',504))},60e3);t.unref?.();
   asks.set(id,{dev:k,res:r=>{clearTimeout(t);res(r)}});
   if(!code.push(k,{id,kind:'api',route:S(route,2000),...(body===undefined?{}:{body})},()=>asks.has(id))){asks.delete(id);clearTimeout(t);rej(bad(name+' is not connected right now.',503))}})}
 function done(dev,b){const a=asks.get(String(b.id));if(!a||a.dev!==dev.key)return false;asks.delete(String(b.id));a.res(b.state==='failed'?{status:502,json:{error:S(b.text,300)}}:b);return true}

 // ---- the person's side
 const mine=async user=>(await code.own(user)).filter(d=>!d.box);
 const one=async(user,id)=>{const d=(await mine(user)).find(x=>x.id===String(id||''));if(!d)throw bad('That computer was not found.',404);return d};
 async function overview(user){const out=[];for(const d of await mine(user)){const w=await read(d.key);out.push({id:d.id,name:d.name,os:w.os||'',on:on(d.key),last:Math.max(d.last||0,code.seen(d.key)),at:w.at,off:Boolean(w.off),version:d.report?.version||'',projects:w.projects,waiting:w.waiting})}return {computers:out}}
 async function chat(user,id,chatId){const d=await one(user,id);if(!ID.test(chatId))throw bad('That chat was not found.',404);const w=await read(d.key),c=await readStore(chatFile(d.key,chatId),null);if(!c&&!w.projects.some(p=>p.chats.some(x=>x.id===chatId)))throw bad('That chat was not found.',404);
  return {...(c||{id:chatId,messages:[],missing:true}),waiting:w.waiting.filter(x=>x.chatId===chatId)}}
 async function wait(user,id,b){const d=await one(user,id),prompt=S(b.prompt,12000).trim();if(!prompt)throw bad('Write what Code should do.');if(!ID.test(b.projectId))throw bad('Choose a project.');
  return save(d.key,w=>{if(w.off)throw bad('Using this computer from a browser is turned off on it.',403);if(w.waiting.length>=50)throw bad('50 messages already wait for '+d.name+'. Turn it on first.');if(!w.projects.some(p=>p.id===b.projectId))throw bad('That project was not found.',404);
   const m={id:randomBytes(9).toString('hex'),at:Date.now(),projectId:b.projectId,chatId:ID.test(b.chatId||'')?b.chatId:'',prompt,provider:S(b.provider,20)||'aqeelos',model:S(b.model,120),effort:S(b.effort,20),mode:MODES.includes(b.mode)?b.mode:'ask',kind:S(b.kind,20),agent:S(b.agent,64),agents:(Array.isArray(b.agents)?b.agents:[]).slice(0,6).map(a=>S(a,64))};w.waiting.push(m);return m})}
 async function cancel(user,id,mid){const d=await one(user,id);return save(d.key,w=>{const n=w.waiting.length;w.waiting=w.waiting.filter(x=>x.id!==mid);return {ok:w.waiting.length<n}})}
 // messages wait and this computer just asked for work: it is told to look at them (after 30 s again, so one that cannot is not asked all day)
 const told=new Map();
 async function due(dev){if(dev.box||Date.now()-(told.get(dev.key)||0)<30e3)return null;const d=await read(dev.key);if(!d.waiting.some(w=>!w.error))return null;told.set(dev.key,Date.now());return {id:'s'+randomBytes(9).toString('hex'),kind:'sync'}}
 // for the bell on every page: the chats that wait for a yes, and those that ended in the last day and were not opened yet
 async function now(user){const chats=[],day=Date.now()-864e5;for(const d of await mine(user)){const w=await read(d.key),live=on(d.key);for(const p of w.projects)if(!p.archived)for(const c of p.chats){
   const state=c.busy==='waiting'&&live?'you':!c.busy&&c.unread&&!c.archived&&c.at>day?(c.bad?'failed':'done'):'';if(state)chats.push({pc:d.id,project:p.id,name:p.name,chat:c.id,title:c.title,at:c.at,state})}}
  return {chats:chats.sort((x,y)=>y.at-x.at).slice(0,40)}}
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
   if(what==='/wait'&&req.method==='POST')return send(res,200,await wait(u.id,b.pc,b)),true;
   if(what==='/cancel'&&req.method==='POST')return send(res,200,await cancel(u.id,b.pc,String(b.id||''))),true;
   if(what==='/ask'&&req.method==='POST'){const d=await one(u.id,b.pc),r=await relay(d.key,d.name,{route:b.route,body:b.body});
    if(r.b64!==undefined){const buf=Buffer.from(String(r.b64),'base64'),type=/^[\w.+-]+\/[\w.+-]+(;\s*charset=[\w-]+)?$/.test(r.type||'')?r.type:'application/octet-stream';
     // bytes for the page to use itself: never opened as a page of aqeelOS
     res.writeHead(Number(r.status)||200,{'content-type':/^image\/(png|jpeg|webp|gif|avif)$|^application\/(pdf|zip)$|^video\//.test(type)?type:'application/octet-stream','x-code-type':type,'content-disposition':'attachment','x-frame-seq':String(Number(r.seq)||0),'x-content-type-options':'nosniff','cache-control':'no-store'});res.end(buf);return true}
    return send(res,Math.min(599,Math.max(200,Number(r.status)||200)),r.json&&typeof r.json==='object'?r.json:{}),true}
   return send(res,404,{error:'Not found'}),true}
  catch(e){return send(res,e.status||500,{error:e.message}),true}}
 return {device,user,clean,due,overview,now,chat,wait,cancel,sync,chats,relay,done}}
