// Code from another browser (28 Dec 2026): the person reads and continues this computer's chats from any computer or phone
// signed in to their aqeelOS. Three parts, all over the link this app already keeps (its long-poll, aqeelos.mjs):
// - relay: aqeelOS passes on one request of the person's page; only the routes named here are answered. Never by relay:
//   the terminal, commands typed by hand, saved secrets, sign-ins, settings, folders of this computer, and this switch.
// - copy: the project list and the chats go to aqeelOS after a change (keys and tokens hidden), so they can be read while
//   this computer is off. Temporary chats are never sent.
// - waiting messages: what was written while this computer was off is fetched when it is back, and starts here.
// One switch turns all of it off (Code › Settings › Computers). It is kept on this computer and only this computer
// changes it: aqeelOS cannot turn it back on, and turning it off also deletes the copy there.
import {readFile,writeFile,mkdir,rename} from 'node:fs/promises';
import {oldIdentity,pairedIdentity,checkOwner,visibleTo} from './pairing.mjs';
import path from 'node:path';
import {questionRuns,receipt,delivered} from './turns.mjs';
import {lightList,lightChat} from './light.mjs';
import {displayCard} from './display-text.mjs';
import {redactCopy} from './redact.mjs';
const W='/api/workspace';
const GET=/^\/(list|chat|sent|files|file|changes|outside|versions|agent|agent\/text|agents|outputs|outputs\/search|output\/(export|comments|shares)|memory|design-systems|git|git\/(branches|compare|pr|pr\/comments)|folder|live-name|live-status|search|prompts|browser\/(frame|status)|team\/(status|people|folders|history|conflict|remotes)|people|dev|usage|raw|upload|skills|skill|schedules|project\/(zip|place))$/;
const POST=/^\/(chat|chat\/(search|update|delete|fork|move|rewind|compact|seen)|project|project\/(update|order|delete|share)|agent|agent\/(decide|answer|steer|stop)|compare|compare\/keep|outside|team|team\/(pull|push|share|update|unshare|leave|join|restore|resolve|abort)|file|file\/(move|delete)|restore|revert-block|revert-file|git\/(run|worktree|pr\/create|pr\/merge)|publish|deploy|upload|asset|output\/(copy|delete|data|comments|share|unshare)|memory|design-system|design-system\/(delete|from-url)|dev\/(start|stop|install)|browser\/(project|start|navigate|back|forward|reload|clear|click|scroll|type|key|tab|view|screenshot|inspect|guard))$/;
export function relayAllows(method,route){let u;try{u=new URL(String(route||''),'http://x')}catch{return false}if(u.host!=='x')return false;const p=u.pathname;
 if(method==='GET'&&(p==='/api/models'||p==='/api/aqeelos/agents'))return true;
 return p.startsWith(W+'/')&&(method==='GET'?GET:method==='POST'?POST:/$^/).test(p.slice(W.length))}
export function createFromBrowser({root,store,agents,aqeelos,appUrl,token,helperId,os=process.platform}){
 const FILE=path.join(root,'data','from-browser.json');let st=null;
 const load=async()=>{if(!st){try{st=JSON.parse(await readFile(FILE,'utf8'))}catch(e){if(e.code!=='ENOENT')throw e;st={}}if(!st.uncertain)st.started||=[]}return st};
 let writing=Promise.resolve();
 const save=()=>writing=writing.catch(()=>{}).then(async()=>{await mkdir(path.dirname(FILE),{recursive:true,mode:0o700});await writeFile(FILE+'.tmp',JSON.stringify(st),{mode:0o600});await rename(FILE+'.tmp',FILE)});
 async function settings(owner){
  await load();if(!owner)return {on:false};
  if(!st.people){
   const first=store.state.firstPerson||owner,old=oldIdentity(await aqeelos.state());
   const previous=!st.owner?first:st.owner===old?owner:st.owner;
   st={on:false,people:{[previous]:{on:st.on!==false,uncertain:st.uncertain||st.started||[],cleared:st.cleared}}};await save()}
  for(const [prior,current] of Object.entries(store.state.previousOwners||{})){
   if(current===owner&&st.people[prior]&&!st.people[owner]){
    st.people[owner]=st.people[prior];delete st.people[prior];await save()}}
  return st.people[owner]??={on:false,uncertain:[]}}
 const on=async owner=>(await settings(owner)).on;
 const current=async()=>pairedIdentity(await aqeelos.state());
 const own=async(owner,method,route,body)=>{
  const s=await checkOwner(aqeelos,owner);
  return fetch(appUrl()+route,{method,headers:{'x-local-token':token,'x-aq-relay':'1',...(s.device?{'x-aq-device':s.device}:{}),...(body===undefined?{}:{'content-type':'application/json',origin:appUrl()})},...(body===undefined?{}:{body:JSON.stringify(body)}),signal:AbortSignal.timeout(120000)})};
 // Count in-flight requests too. A second phone cannot take the same last place.
 const copying=new Map();
 async function copy(owner,j,u){
  const fields=['projectId','from','base','branch'],body=j.body;
  if(u.search||Object.keys(body).some(k=>!fields.includes(k))||fields.some(k=>typeof body[k]!=='string'||!body[k].trim()))
   return Response.json({error:'Choose the project, base and new branch again.'},{status:400});
  const projects=store.state.projects.filter(p=>visibleTo(p,owner));
  if(!projects.some(p=>p.id===body.projectId&&!p.archived))return Response.json({error:'Choose an available project.'},{status:403});
  const n=copying.get(owner)||0;
  if(n+projects.filter(p=>p.worktreeOf).length>=10)return Response.json({error:'Remove a separate copy on the computer before making another.'},{status:409});
  copying.set(owner,n+1);
  try{return await own(owner,'POST',u.pathname,body)}
  finally{copying.set(owner,copying.get(owner)-1)}}
 // one relayed request: {status, json} or {status, type, b64, seq}
 async function job(j){const owner=await current();if(!await on(owner))return {status:403,json:{error:'Using this computer from a browser is turned off on it.'}};
  const method=j.body===undefined||j.body===null?'GET':'POST';if(!relayAllows(method,j.route))return {status:403,json:{error:'That works only on the computer itself.'}};
  // from here on the address as it was checked: '/./project' would pass the list as '/project' and miss the rule below
  const u=new URL(j.route,'http://x'),route=u.pathname+u.search;
  // a new project always goes to this computer's own projects folder: a page elsewhere cannot name a folder here
  if(method==='POST'&&u.pathname===W+'/project'&&j.body&&typeof j.body==='object')delete j.body.place;
  const r=u.pathname===W+'/git/worktree'?await copy(owner,j,u):await own(owner,method,route,method==='POST'?j.body:undefined);
  const type=r.headers.get('content-type')||'';
  if(/^application\/json/.test(type)){
   const data=await r.json().catch(()=>({}));
   if(u.pathname===W+'/git'&&data.copyVersion===1)data.phoneCopyVersion=1;
   if(u.pathname===W+'/chat'&&data.messages)data.messages=data.messages.map(displayCard);
   return {status:r.status,json:/^\/api\/workspace\/(chat|list)(?:\/|$)/.test(u.pathname)?redactCopy(data):data}}
  const b=Buffer.from(await r.arrayBuffer());if(b.length>12e6)return {status:413,json:{error:'This file is too big to open from another computer. Open it on the computer itself.'}};
  return {status:r.status,type,b64:b.toString('base64'),...(u.pathname===W+'/project/zip'?{leftOut:r.headers.get('x-code-left-out')||''}:{}),seq:Number(r.headers.get('x-frame-seq'))||0,name:r.headers.get('content-disposition')||''}}

 /* The copy. A change is sent within seconds; aqeelOS answers with the chats it does not have in that
    state and with the messages waiting for this computer. */
 let timer=0,due=0,last=0,busy=false,again=false;const answers=new Map();
 const kept=owner=>store.state.projects.filter(p=>visibleTo(p,owner)&&(!p.owner||!process.env.CBA_ONLINE)).map(p=>({...p,chats:(p.chats||[]).filter(c=>!c.temporary)}));
 // soon after the first change, then at most every 6 s: a run that saves all the time must not push it back for ever
 function changed(ms=1500){if(process.env.CBA_ONLINE)return;const at=Math.max(Date.now()+ms,last+6000);if(timer&&due<=at)return;clearTimeout(timer);due=at;timer=setTimeout(()=>{timer=0;void sync()},at-Date.now());timer.unref?.()}
 async function sync(){if(busy){again=true;return}busy=true;last=Date.now();
  let answered=[];
  try{const owner=await current();if(!owner)return;
   const work=async(route,body)=>{await checkOwner(aqeelos,owner);const r=await aqeelos.work(route,body,owner);await checkOwner(aqeelos,owner);return r};
   answered=answers.get(owner)||[];answers.set(owner,answered);
   const prefs=await settings(owner);if(!prefs.on){if(prefs.cleared===false){await work('sync',{off:true});prefs.cleared=true;await save()}return}
   const projects=kept(owner),list=redactCopy(lightList(projects,questionRuns(projects,agents))),told=answered.slice();
   const recovered=projects.filter(p=>p.recovered).map(p=>p.id);
   const r=await work('sync',{os,helperId,claimVersion:1,startVersion:1,sendVersion:1,reviewVersion:1,projects:list,...(recovered.length?{recovered}:{}),answered:told});answered.splice(0,told.length);
   const need=new Set((r.need||[]).map(String));let batch=[],size=0;const flush=async()=>{if(batch.length)await work('chats',{chats:batch});batch=[];size=0};
   for(const p of kept(owner))for(const c of p.chats)if(need.has(c.id)){const x={project:p.id,...lightChat(c,{copy:true})},n=JSON.stringify(x).length;if(size&&size+n>1.5e6)await flush();batch.push(x);size+=n}
   await flush();
   // Old servers cannot claim a row. Discard a stale offer if the writer cancelled during transit.
   let offered=r.waiting||[];
   if(!r.claimVersion&&offered.length&&helperId){
    const fresh=await work('sync',{os,helperId,sendVersion:1,projects:list,answered:[]});
    offered=offered.filter(w=>fresh.waiting?.some(x=>x.id===w.id))}
   for(const w of offered)if(!told.some(a=>a.id===w.id))await start(w,owner,answered,r.claimVersion===1?work:null,!!helperId&&r.startVersion===1)}
  catch(e){if(e.status!==404&&e.status!==401)changed(60000)}   // 404: an aqeelOS that does not have this yet
  finally{busy=false;if(again||answered.length){again=false;changed(1500)}}}
 // The turn receipt, saved with the message, survives losing either HTTP reply.
 async function start(w,owner,answered,work,prepare){
  const id=String(w.id||''),sendId=String(w.sendId||id);if(!id||!await on(owner))return;
  const ack=(chatId,turnId)=>answered.push({id,sendId,turnId,chatId,ok:true});
  const find=()=>{for(const p of store.state.projects)if(p.id===w.projectId&&visibleTo(p,owner))for(const c of p.chats||[]){
   const saved=receipt(c,sendId);if(saved)return saved}};
  const found=delivered(store,owner,w.projectId,sendId)||find();if(found)return ack(found.chatId,found.turnId);
  if(work&&!(await work('sync',{claim:{id,sendId,prepare}})).claimed)return;
  try{
   const prefs=await settings(owner);if(prefs.uncertain.includes(id))throw Error('Check the chat before resending. The previous Code version did not confirm delivery.');
   if(!work&&w.prompt?.length===12000)throw Error('Check the last line before sending again. Update the server first.');
   if(w.provider!=='aqeelos'||w.attachments?.length)throw Error('Review this message in Code before resending.');
   let chatId=String(w.chatId||'');
   if(!chatId){const c=await own(owner,'POST',W+'/chat',{projectId:w.projectId,sendId}),j=await c.json();if(!c.ok)throw Error(j.error||'The chat could not be made.');chatId=j.id}
   if(!await on(owner))return;
   const {prompt,provider,model,effort,mode,kind,agent,agents:team}=w;
   const r=await own(owner,'POST',W+'/agent',{...(prepare?{waitingId:id}:{}),helperId:w.helperId,projectId:w.projectId,chatId,historyId:w.historyId||w.chatId||undefined,sendId,prompt,provider,osOnly:true,model:model||'',effort:effort||'',mode:mode||'ask',...(kind?{kind}:{}),agent:agent||'',agents:Array.isArray(team)?team:[]}),j=await r.json().catch(()=>({}));
   if(!r.ok){
    if(r.status>=500&&j.code!=='catalog_offline'){changed(30000);return}
    if(j.code==='busy'||j.code==='catalog_offline'||/in progress|at once|Wait for/i.test(j.error||'')){
     if(work)await work('sync',{claim:{id,sendId,release:true}});changed(30000);return}
    throw Error(j.error||'It did not start.')}
   const saved=find();if(saved)return ack(saved.chatId,saved.turnId);
   if(j.sendId===sendId&&j.turnId)return ack(j.chatId||chatId,j.turnId);
   if(!w.sendId&&j.ok){answered.push({id,ok:true,chatId});return}
   prefs.uncertain.push(id);await save();throw Error('Update Code on the computer to confirm this message.')}
  catch(e){if(e.name==='TimeoutError'||e.name==='AbortError'||e instanceof TypeError){changed(30000);return}
   answered.push({id,ok:false,error:String(e.message).slice(0,300)})}}
 // Called inside the admission lock after history, account, model, files and capacity checks.
 async function startWaiting(owner,id,sendId){
  if(!await on(owner)||!(await aqeelos.work('sync',{start:{id,sendId}},owner)).started)throw Object.assign(Error('This message is no longer waiting.'),{code:'cancelled'});
  await checkOwner(aqeelos,owner)}
 async function set(v){const owner=await current();if(!owner)throw Error('Reconnect this computer first.');
  const prefs=await settings(owner);prefs.on=!!v;prefs.cleared=false;await save();await sync();return {on:prefs.on}}
 return {job,changed,sync,set,startWaiting,prepare:settings,view:async()=>({on:await on(await current())})}}
