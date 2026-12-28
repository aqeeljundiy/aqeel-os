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
import path from 'node:path';
import {lightList,lightChat} from './light.mjs';
const W='/api/workspace';
const GET=/^\/(list|chat|files|file|changes|outside|versions|agent|agents|outputs|outputs\/search|output\/(export|comments|shares)|memory|design-systems|git|git\/(branches|compare|pr|pr\/comments)|folder|live-name|live-status|search|prompts|browser\/(frame|status)|team\/(status|people|folders|history|conflict|remotes)|people|dev|usage|raw|upload|skills|skill|schedules|project\/(zip|place))$/;
const POST=/^\/(chat|chat\/(update|delete|fork|move|rewind|compact|seen)|project|project\/(update|order|delete|share)|agent|agent\/(decide|answer|steer|stop)|compare|compare\/keep|outside|team|team\/(pull|push|share|update|unshare|leave|join|restore|resolve|abort)|file|file\/(move|delete)|restore|revert-block|revert-file|git\/(run|pr\/create|pr\/merge)|publish|deploy|upload|asset|output\/(copy|delete|data|comments|share|unshare)|memory|design-system|design-system\/(delete|from-url)|dev\/(start|stop|install)|browser\/(project|start|navigate|back|forward|reload|clear|click|scroll|type|key|tab|view|screenshot|inspect|guard))$/;
export function relayAllows(method,route){let u;try{u=new URL(String(route||''),'http://x')}catch{return false}if(u.host!=='x')return false;const p=u.pathname;
 if(method==='GET'&&(p==='/api/models'||p==='/api/aqeelos/agents'))return true;
 return p.startsWith(W+'/')&&(method==='GET'?GET:method==='POST'?POST:/$^/).test(p.slice(W.length))}
export function createFromBrowser({root,store,agents,aqeelos,appUrl,token,os=process.platform}){
 const FILE=path.join(root,'data','from-browser.json');let st=null;
 const load=async()=>{if(!st){try{st=JSON.parse(await readFile(FILE,'utf8'))}catch{st={}}st.started||=[]}return st};
 let writing=Promise.resolve();
 const save=()=>writing=writing.catch(()=>{}).then(async()=>{await mkdir(path.dirname(FILE),{recursive:true});await writeFile(FILE+'.tmp',JSON.stringify(st),{mode:0o600});await rename(FILE+'.tmp',FILE)});
 const on=async()=>(await load()).on!==false;
 const own=async(method,route,body)=>fetch(appUrl()+route,{method,headers:{'x-local-token':token,...(body===undefined?{}:{'content-type':'application/json',origin:appUrl()})},...(body===undefined?{}:{body:JSON.stringify(body)}),signal:AbortSignal.timeout(120000)});
 // one relayed request: {status, json} or {status, type, b64, seq}
 async function job(j){if(!await on())return {status:403,json:{error:'Using this computer from a browser is turned off on it.'}};
  const method=j.body===undefined||j.body===null?'GET':'POST';if(!relayAllows(method,j.route))return {status:403,json:{error:'That works only on the computer itself.'}};
  // from here on the address as it was checked: '/./project' would pass the list as '/project' and miss the rule below
  const u=new URL(j.route,'http://x'),route=u.pathname+u.search;
  // a new project always goes to this computer's own projects folder: a page elsewhere cannot name a folder here
  if(method==='POST'&&u.pathname===W+'/project'&&j.body&&typeof j.body==='object')delete j.body.place;
  const r=await own(method,route,method==='POST'?j.body:undefined),type=r.headers.get('content-type')||'';
  if(/^application\/json/.test(type))return {status:r.status,json:await r.json().catch(()=>({}))};
  const b=Buffer.from(await r.arrayBuffer());if(b.length>12e6)return {status:413,json:{error:'This file is too big to open from another computer. Open it on the computer itself.'}};
  return {status:r.status,type,b64:b.toString('base64'),seq:Number(r.headers.get('x-frame-seq'))||0,name:r.headers.get('content-disposition')||''}}

 /* The copy. A change is sent within seconds; aqeelOS answers with the chats it does not have in that
    state and with the messages waiting for this computer. */
 let timer=0,due=0,last=0,busy=false,again=false,answered=[];
 const kept=()=>store.state.projects.filter(p=>!p.owner||!process.env.CBA_ONLINE).map(p=>({...p,chats:(p.chats||[]).filter(c=>!c.temporary)}));
 // soon after the first change, then at most every 6 s: a run that saves all the time must not push it back for ever
 function changed(ms=1500){if(process.env.CBA_ONLINE)return;const at=Math.max(Date.now()+ms,last+6000);if(timer&&due<=at)return;clearTimeout(timer);due=at;timer=setTimeout(()=>{timer=0;void sync()},at-Date.now());timer.unref?.()}
 async function sync(){if(busy){again=true;return}busy=true;last=Date.now();
  try{const s=await aqeelos.state();if(!s.paired)return;
   if(!await on()){if(!st.cleared){await aqeelos.work('sync',{off:true});st.cleared=true;await save()}return}
   if(st.cleared){delete st.cleared;await save()}
   const list=lightList(kept(),agents.values()),told=answered;
   const r=await aqeelos.work('sync',{os,projects:list,answered:told});answered=answered.filter(a=>!told.includes(a));
   const need=new Set((r.need||[]).map(String));let batch=[],size=0;const flush=async()=>{if(batch.length)await aqeelos.work('chats',{chats:batch});batch=[];size=0};
   for(const p of kept())for(const c of p.chats)if(need.has(c.id)){const x={project:p.id,...lightChat(c,{copy:true})},n=JSON.stringify(x).length;if(size&&size+n>1.5e6)await flush();batch.push(x);size+=n}
   await flush();
   for(const w of r.waiting||[])await start(w)}
  catch(e){if(e.status!==404&&e.status!==401)changed(60000)}   // 404: an aqeelOS that does not have this yet
  finally{busy=false;if(again||answered.length){again=false;changed(1500)}}}
 // a message written while this computer was off. Noted before it starts, so a crash in between never sends it twice
 async function start(w){const id=String(w.id||'');await load();if(!id||st.started.includes(id)){answered.push({id,ok:true});return}
  try{let chatId=String(w.chatId||'');
   if(!chatId){const c=await own('POST',W+'/chat',{projectId:w.projectId}),j=await c.json();if(!c.ok)throw Error(j.error||'The chat could not be made.');chatId=j.id}
   st.started=[...st.started,id].slice(-300);await save();
   const {prompt,provider,model,effort,mode,kind,agent,agents:team}=w,r=await own('POST',W+'/agent',{projectId:w.projectId,chatId,prompt,provider,model:model||'',effort:effort||'',mode:mode||'ask',...(kind?{kind}:{}),agent:agent||'',agents:Array.isArray(team)?team:[]}),j=await r.json().catch(()=>({}));
   if(!r.ok){// this chat or project is still working: the message waits for the next look
    if(/in progress|at once|Wait for/i.test(j.error||'')){st.started=st.started.filter(x=>x!==id);await save();changed(30000);return}
    throw Error(j.error||'It did not start.')}
   answered.push({id,ok:true,chatId})}
  catch(e){answered.push({id,ok:false,error:String(e.message).slice(0,300)})}}
 async function set(v){await load();st.on=Boolean(v);if(st.on)delete st.cleared;await save();await sync();return {on:st.on}}
 return {job,changed,sync,set,view:async()=>({on:await on()})}}
