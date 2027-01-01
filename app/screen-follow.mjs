// Follow the latest page the agent drives, even if it reuses a tab or navigates twice in a second.
// A browser tab can be selected while its Linux window is behind something else (1 Jan 2027).
// One socket per already-running Chrome, also used by tab-limit.mjs. Never wake a sleeping browser.
import {execFile} from 'node:child_process';
import {singleFlight} from './loop-guard.mjs';
import {agentChromes} from './tab-limit.mjs';
import {showWindow} from './window-focus.mjs';

const run=(c,a)=>new Promise(res=>execFile(c,a,{timeout:10000,maxBuffer:4e6},(e,o)=>res(String(o||''))));
const blank=u=>!u||/^(about:blank|chrome:|chrome-untrusted:|devtools:)/.test(u);
const marked=x=>/^\u{1F434} /u.test(x?.title||'');
const base=u=>String(u||'').split('#')[0];

export function startScreenFollow({log=m=>console.log(m),every=15000,tabs=null,screen=null,raise=showWindow,ps=()=>run('ps',['-eo','args='])}={}){
 const conns=new Map(),own=new Map();let stopped=false;
 async function ports(){const m=new Map(),dirs=new Set();
  for(const c of agentChromes(await ps())){if(!c.agent||screen?.ownsProfile&&!await screen.ownsProfile(c.agent,c.dir))continue;
   let port=c.port;
   if(!port&&tabs){dirs.add(c.dir);port=own.get(c.dir);if(!conns.has(port)){port=await tabs.portOf(c);own.set(c.dir,port)}}
   if(port)m.set(port,{agent:c.agent,show:!c.headless})}
  for(const d of own.keys())if(!dirs.has(d))own.delete(d);
  return m}
 async function attach(port,{agent,show}){let v;try{v=await (await fetch('http://127.0.0.1:'+port+'/json/version',{signal:AbortSignal.timeout(3000)})).json()}catch{return}
  if(stopped||!v.webSocketDebuggerUrl||typeof WebSocket!=='function')return;
  const ws=new WebSocket(v.webSocketDebuggerUrl),pages=new Map(),wait=new Map(),probing=new Set();
  let seq=0,warm=true,closed=false,timer,pending='',busy=false,at=0,pid;
  const c={agent,show,close};conns.set(port,c);
  const call=(method,params={},sessionId)=>new Promise(res=>{if(closed)return res(null);
   const id=++seq,t=setTimeout(()=>{wait.delete(id);res(null)},1500);t.unref?.();wait.set(id,m=>{clearTimeout(t);res(m.error?null:m.result||{})});
   try{ws.send(JSON.stringify({id,method,params,...(sessionId?{sessionId}:{})}))}catch{clearTimeout(t);wait.delete(id);res(null)}});
  // The tab limit attaches to ask pages about unsaved work. Its own probes must never pull a page forward.
  if(tabs&&agent)c.lim=tabs.join(agent,port,call,probing);
  function schedule(){if(!pending||busy||timer||closed)return;
   timer=setTimeout(async()=>{timer=null;const id=pending;pending='';if(!id||closed)return;busy=true;at=Date.now();
    const current=async()=>(!screen||await screen.mayFollow(agent))&&!closed&&pages.has(id)&&!blank(pages.get(id).url)&&(!pending||pending===id);
    try{
     if(!await current()||!await call('Target.activateTarget',{targetId:id}))return;
     if(!screen)return;
     const env=await screen.displayEnv(agent);if(!env.DISPLAY||!await current())return;
     const w=await call('Browser.getWindowForTarget',{targetId:id});if(!w?.windowId)return;
     if(w.bounds?.windowState==='minimized'&&await current()){
      await call('Browser.setWindowBounds',{windowId:w.windowId,bounds:{windowState:'normal'}});
      if(await current())await call('Target.activateTarget',{targetId:id})}
     pid??=(await call('SystemInfo.getProcessInfo'))?.processInfo?.find(p=>p.type==='browser')?.id;
     if(pid&&await current()&&!await raise({env,pid,title:pages.get(id)?.title,current})){
      // Titles and window maps can lag a navigation. Retry once using the latest title, never an old target.
      await new Promise(r=>setTimeout(r,200));
      if(!await current())return;
      const info=(await call('Target.getTargetInfo',{targetId:id}))?.targetInfo;
      if(info&&await current())await raise({env,pid,title:info.title,current})}
    }catch{}finally{busy=false;schedule()}
   },Math.max(0,at+500-Date.now()));timer.unref?.()}
  function seen(t,created){
   if(t.type!=='page')return;
   const id=t.targetId,was=pages.get(id),internal=probing.has(id);
   const attached=internal?!!was?.attached:!!t.attached;
   pages.set(id,{url:t.url,title:t.title,attached});
   const fresh=!warm&&(created||was?.url!==t.url),driven=!internal&&attached&&!was?.attached;
   if(created||fresh)c.lim?.seen(id,fresh);
   if(!warm&&!internal)c.lim?.activity(id,{created,attached,blank:!t.url||t.url==='about:blank',opener:t.openerId,changed:fresh});
   if(warm||!show||blank(t.url))return;
   // The helper also marks a switch between two already-attached tabs without navigating.
   if(created||driven||was&&(base(was.url)!==base(t.url)||marked(t)&&!marked(was))){pending=id;schedule()}}
  // Discover replays the existing targets before acknowledging the command. Do not activate a restored page.
  ws.onopen=async()=>{await call('Target.setDiscoverTargets',{discover:true});if(!closed){warm=false;c.lim?.ready()}};
  ws.onmessage=e=>{let m;try{m=JSON.parse(e.data)}catch{return}
   if(m.id){const w=wait.get(m.id);wait.delete(m.id);w?.(m);return}
   if(m.method==='Target.targetCreated')seen(m.params.targetInfo,true);
   else if(m.method==='Target.targetInfoChanged')seen(m.params.targetInfo,false);
   else if(m.method==='Target.targetDestroyed'){const id=m.params.targetId;pages.delete(id);c.lim?.gone(id);if(pending===id)pending=''}};
  function close(){if(closed)return;closed=true;clearTimeout(timer);for(const done of wait.values())done({error:true});wait.clear();
   c.lim?.leave();if(conns.get(port)===c)conns.delete(port);try{ws.close()}catch{}}
  ws.onclose=ws.onerror=close}
 async function pass(){const now=await ports();if(stopped)return;
  for(const [p,c] of conns){const dest=now.get(p);if(!dest||dest.agent!==c.agent||dest.show!==c.show)c.close()}
  for(const [p,c] of now)if(!conns.has(p))await attach(p,c).catch(()=>{});
  for(const c of conns.values())await c.lim?.pass().catch(()=>{})}
 const runPass=singleFlight(pass);
 runPass();const t=setInterval(runPass,every);t.unref?.();
 log('screen follow: the tab an agent works in comes to the front of its screen');
 return {stop(){stopped=true;clearInterval(t);for(const c of conns.values())c.close()},ports:()=>[...conns.keys()]}}
