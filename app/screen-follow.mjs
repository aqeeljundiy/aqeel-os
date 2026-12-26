// The tab an agent works in comes to the front of its screen (21 Oct 2026). An agent's Chrome on its AI box screen often
// has several tabs and the agent drives one in the background, so the screen showed another page and the owner couldn't
// see what it did. This watches every Chrome that has a screen (not headless, with a control port) and, when a page tab
// opens or goes to a new address, brings that tab to the front. Only top-level navigations count, never a page updating
// itself in the same place, and a tab is not pulled forward more than once a second.
// The same connection carries the limit of 12 open tabs (tab-limit.mjs, 26 Dec 2026): `tabs` is told about every tab that opens or closes, also
// in the browsers that have no screen or chose their own port (the main agent's), which are connected for that alone and never get a tab pulled
// forward. Only Chromes that already run are looked at, on their own port, so a sleeping one is never woken.
import {execFile} from 'node:child_process';
import {singleFlight} from './loop-guard.mjs';
import {agentChromes} from './tab-limit.mjs';

const run=(c,a)=>new Promise(res=>execFile(c,a,{timeout:10000},(e,o)=>res(String(o||''))));
const blank=u=>!u||/^(about:blank|chrome:|chrome-untrusted:|devtools:)/.test(u);

export function startScreenFollow({log=m=>console.log(m),every=15000,tabs=null,ps=()=>run('ps',['-eo','args='])}={}){
 const conns=new Map();   // port → {ws, urls: Map(targetId → url), front, at, lim: its side of the tab limit}
 const own=new Map();     // the profile folder of a Chrome that chose its own port → that port
 async function ports(){const m=new Map(),dirs=new Set();   // port → {agent, show}
  for(const c of agentChromes(await ps())){const show=c.port>0&&!c.headless;if(!show&&!(tabs&&c.agent))continue;let port=c.port;
   if(!port){dirs.add(c.dir);port=own.get(c.dir);if(!conns.has(port)){port=await tabs.portOf(c);own.set(c.dir,port)}}
   if(port)m.set(port,{agent:c.agent||m.get(port)?.agent||null,show:show||!!m.get(port)?.show})}
  for(const d of own.keys())if(!dirs.has(d))own.delete(d);
  return m}
 async function attach(port,{agent,show}){let v;try{v=await (await fetch('http://127.0.0.1:'+port+'/json/version',{signal:AbortSignal.timeout(3000)})).json()}catch{return}
  if(!v.webSocketDebuggerUrl||typeof WebSocket!=='function')return;
  const c={ws:new WebSocket(v.webSocketDebuggerUrl),urls:new Map(),front:'',at:0,id:1,wait:new Map()};conns.set(port,c);
  const send=(method,params={})=>{try{c.ws.send(JSON.stringify({id:c.id++,method,params}))}catch{}};
  // the same with its answer; null when Chrome refuses or says nothing for 1.5 seconds (a page that hangs, one with a question box open)
  const call=(method,params={},sessionId)=>new Promise(res=>{const id=c.id++,t=setTimeout(()=>{c.wait.delete(id);res(null)},1500);t.unref?.();c.wait.set(id,m=>{clearTimeout(t);res(m.error?null:m.result||{})});
   try{c.ws.send(JSON.stringify({id,method,params,...(sessionId?{sessionId}:{})}))}catch{clearTimeout(t);c.wait.delete(id);res(null)}});
  if(tabs&&agent)c.lim=tabs.join(agent,port,call);
  const front=id=>{if(!show||c.front===id||Date.now()-c.at<1000)return;c.front=id;c.at=Date.now();send('Target.activateTarget',{targetId:id})};
  const seen=(t,isNew)=>{if(t.type!=='page')return;const was=c.urls.get(t.targetId);c.urls.set(t.targetId,t.url);if(isNew||was!==t.url)c.lim?.seen(t.targetId,true);
   // a new address (not the same page with another #part), or a new tab that already has one
   const base=u=>String(u||'').split('#')[0];if(blank(t.url))return;if(isNew||(was!==undefined&&base(was)!==base(t.url)))front(t.targetId)};
  c.ws.onopen=()=>send('Target.setDiscoverTargets',{discover:true});
  c.ws.onmessage=e=>{let m;try{m=JSON.parse(e.data)}catch{return}
   if(m.id){const w=c.wait.get(m.id);c.wait.delete(m.id);w?.(m);return}
   if(m.method==='Target.targetCreated')seen(m.params.targetInfo,true);
   else if(m.method==='Target.targetInfoChanged')seen(m.params.targetInfo,false);
   else if(m.method==='Target.targetDestroyed'){c.urls.delete(m.params.targetId);c.lim?.gone(m.params.targetId);if(c.front===m.params.targetId)c.front=''}};
  // the tabs already open when it attaches are known, not pulled forward
  const first=c.ws.onmessage;let warm=true;c.ws.onmessage=e=>{if(warm){try{const m=JSON.parse(e.data);if(m.method==='Target.targetCreated'){const t=m.params.targetInfo;if(t.type==='page'){c.urls.set(t.targetId,t.url);c.lim?.seen(t.targetId,false)}return}}catch{}}first(e)};
  setTimeout(()=>{warm=false;c.lim?.ready()},1500);
  c.ws.onclose=c.ws.onerror=()=>{c.lim?.leave();if(conns.get(port)===c)conns.delete(port)}}
 async function pass(){const now=await ports();for(const [p,c] of now)if(!conns.has(p))await attach(p,c).catch(()=>{});
  for(const [p,c] of conns)if(!now.has(p)){c.lim?.leave();try{c.ws.close()}catch{}conns.delete(p)}
  for(const c of conns.values())await c.lim?.pass().catch(()=>{})}
 const runPass=singleFlight(pass);
 runPass();const t=setInterval(runPass,every);t.unref?.();
 log('screen follow: the tab an agent works in comes to the front of its screen');
 return {stop(){clearInterval(t);for(const c of conns.values()){c.lim?.leave();try{c.ws.close()}catch{}}conns.clear()},ports:()=>[...conns.keys()]}}
