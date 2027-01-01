// At most 12 open tabs in every agent's browser, the main agent's too (26 Dec 2026). A stuck run opened about 100 tabs in minutes and the box ran
// at its memory limit, while the tidy-up (browser-tidy.mjs) looks every 15 minutes and never at the main agent. This one acts within a
// second of the 13th tab: screen-follow.mjs already holds one DevTools connection per running Chrome and hears each new tab, whoever opened it,
// and tells this module. No timer and no polling of its own: at rest it costs nothing but one folder look per browser in screen-follow's pass.
// Only a Chrome that already runs is connected, straight to its own port, so a sleeping browser is never woken (scripts/wake-proxy.mjs).
//  - what goes: the tabs unused the longest, one by one, until 12 are left. What it was (address without secrets, title, time) is noted in
//    DATA/closed-tabs/<agent>.json (30 per agent, only the app may read it), so it can be opened again;
//  - what never goes: a tab with a form somebody typed into, signing in, a code or paying, uploading, playing or a call, one a person watches
//    (all by asking the page: engine/aqeelos-tabs/tab_probe.py), the tab a run works in, and the newest 3 (a run's own maximum). A page that
//    does not answer is kept: in doubt it stays. When everything over the limit is kept, nothing is closed and the log says so once;
//  - a run's own extra tabs go when it ends. The engine plugin aqeelos-tabs writes which tabs a run opened (runTabs below).
// The tidy-up and the memory watch close tabs through close() and trim() here, so the same rules hold for them.
// Tested in scripts/tab-limit.test.mjs with a made-up Chrome.
import {readFile,readdir,stat,unlink} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import path from 'node:path';
import {homeOf as agentHome} from './agentops.mjs';
import {updateStore} from './store.mjs';

export const LIMIT=12,RUN_TABS=3,NOTED=30;
const PROBE_FILE=fileURLToPath(new URL('../engine/aqeelos-tabs/tab_probe.py',import.meta.url));
const isBlank=u=>!u||/^(about:blank|about:newtab|chrome:\/\/(newtab|new-tab-page))\b/.test(u);
const MARK=/^\u{1F434}\s*/u;   // the engine's browser helper puts a horse before the title of the tab it drives

// the Chromes in `ps -eo args=`: whose each one is, by its profile folder. An agent with its own Linux user: workspaces/<agent>/.browser; one on
// the engine's screen: profiles/<agent>/bot-desktop/browser-profile, and without profiles/ the main agent. Port 0 means Chrome chose one itself.
export function agentChromes(ps){const out=[];
 for(const l of String(ps||'').split('\n')){if(!/chrom/i.test(l)||/--type=/.test(l))continue;const p=/--remote-debugging-port=(\d+)/.exec(l);if(!p)continue;
  const dir=((/--user-data-dir=(?:"([^"]+)"|'([^']+)'|(.+?))(?=\s+(?:--|https?:|about:)|\s*$)/.exec(l)||[]).slice(1).find(Boolean)||'').replace(/\/+$/,'');
  const agent=(/\/workspaces\/([\w-]+)\/\.browser$/.exec(dir)||/\/profiles\/([\w-]+)\/bot-desktop\/browser-profile$/.exec(dir)||[])[1]||(/\/bot-desktop\/browser-profile$/.test(dir)?'default':null);
  out.push({port:+p[1],dir,agent,headless:/--headless/.test(l)})}
 return out}

// an address that may be written down: no name and password, no token, code or key. What looks like a plain value (a search, a page number) stays
const SECRET=/token|secret|passw|pwd|\bpass\b|api.?key|\bkey\b|sig(nature)?\b|\bcode\b|\botp\b|\bpin\b|\bstate\b|nonce|session|\bsid\b|auth|credential|jwt|ticket|invite|hash|e-?mail|phone|\btel\b|\bnomor\b|\bwa\b|user(name)?\b|login/i;
const ONCE=/^(reset|reset-password|verify|verification|magic|magic-link|invite|invitation|confirm|activate|token|unsubscribe|join)$/i;
const looksSecret=v=>/@|^\+?\d{8,}$|^eyJ/.test(v)||v.length>40||v.length>=16&&/\d/.test(v)&&/[a-z]/i.test(v)&&!/[ +]/.test(v);
export function cleanAddress(u){let x;try{x=new URL(String(u))}catch{return ''}
 if(x.protocol!=='http:'&&x.protocol!=='https:')return x.protocol+(x.protocol==='about:'?x.pathname:'');   // data:, blob: and files hold their content or a person's path
 const words=k=>k.replace(/([a-z])([A-Z])/g,'$1 $2').replace(/[_\-.[\]]+/g,' ');
 const pairs=s=>s.split('&').filter(p=>{const i=p.indexOf('=');let k=i<0?p:p.slice(0,i),v=i<0?'':p.slice(i+1);try{k=decodeURIComponent(k);v=decodeURIComponent(v)}catch{return false}return p&&!SECRET.test(words(k))&&!looksSecret(v)&&!(i<0&&looksSecret(k))}).join('&');
 // a one-time link has its secret in the path, after a word like reset or invite. Other long parts stay: a document's address is one
 const segs=x.pathname.split('/');const at=segs.findIndex(s=>ONCE.test(s));if(at>=0)segs.splice(at+1);
 for(const [i,s] of segs.entries()){let d=s;try{d=decodeURIComponent(s)}catch{}if(/@|^eyJ/.test(d)||/(^|\.)(wa\.me|whatsapp\.com)$/.test(x.hostname)&&/\d{8}/.test(d))segs[i]='…'}
 const q=pairs(x.search.slice(1)),h=x.hash.slice(1),hq=h.indexOf('?'),hash=hq>=0?h.slice(0,hq)+(pairs(h.slice(hq+1))?'?'+pairs(h.slice(hq+1)):''):h.includes('=')?pairs(h):looksSecret(h)?'':h;
 return (x.origin+segs.join('/')+(q?'?'+q:'')+(hash?'#'+hash:'')).slice(0,600)}
const cleanTitle=t=>String(t||'').replace(MARK,'').replace(/\S+@\S+/g,'…').replace(/\+?\d[\d\s-]{7,}\d/g,'…').slice(0,120);

export function createTabLimit({DATA,watched=()=>0,homeOf=agentHome,log=m=>console.log(m),now=()=>Date.now(),limit=LIMIT,settle=500,probeFile=PROBE_FILE,fetchImpl=fetch}={}){
 const open=new Map();   // port → a browser screen-follow is connected to: {agent, port, call, at: Map(tab id → last opened or gone to a page)}
 let text='';const probe=async()=>text||=(/PROBE = r"""([\s\S]*?)"""/.exec(await readFile(probeFile,'utf8').catch(()=>''))||[])[1]||'';
 const get=(b,p)=>fetchImpl('http://127.0.0.1:'+b.port+p,{signal:AbortSignal.timeout(3000)}).then(r=>r.ok?r.json():null).catch(()=>null);
 // the port of a Chrome started with port 0 is in its profile folder; the file outlives a crash, so the Chrome behind it must be the one it names
 async function portOf(c){if(c.port>0)return c.port;const [port,ws]=(await readFile(path.join(c.dir,'DevToolsActivePort'),'utf8').catch(()=>'')).split('\n').map(s=>s.trim());
  if(!/^\d{2,5}$/.test(port||'')||!ws)return 0;const v=await get({port},'/json/version');return String(v?.webSocketDebuggerUrl||'').endsWith(ws)?+port:0}
 // its pages, the most recently used first: Chrome's own order, or what was opened or gone to here, whichever is newer
 async function pages(b){const l=await get(b,'/json/list');if(!Array.isArray(l))return null;const p=l.filter(t=>t?.type==='page'&&!/^devtools:/.test(t.url||''));
  const byTime=[...p].sort((x,y)=>(b.at.get(y.id)||0)-(b.at.get(x.id)||0)),rank=new Map(p.map((t,i)=>[t.id,b.at.get(t.id)?Math.min(i,byTime.indexOf(t)):i]));
  return p.map((t,i)=>[t,i]).sort((x,y)=>rank.get(x[0].id)-rank.get(y[0].id)||x[1]-y[1]).map(x=>x[0])}

 /* ---- which tabs a run opened (engine/aqeelos-tabs writes one small file per chat): the one it works in stays, the rest goes when it ends ---- */
 const dirOf=a=>path.join(homeOf(a),'cache','browser-use','aq-tabs');
 async function runTabs(agent){const out=[];for(const f of await readdir(dirOf(agent)).catch(()=>[])){if(!f.endsWith('.json'))continue;const file=path.join(dirOf(agent),f);
   try{const s=JSON.parse(await readFile(file,'utf8'));if(Array.isArray(s.tabs))out.push({...s,file,tabs:s.tabs.map(String).slice(0,20)})}catch{}}
  return out}
 const working=async agent=>new Set((await runTabs(agent)).filter(s=>!s.ended&&s.current&&now()-s.at*1000<10*60e3).map(s=>s.current));

 /* ---- may this tab go? '' or why it stays ---- */
 const person=async agent=>{try{if(await watched(agent))return true}catch{return true}   // not known is not "nobody"
  return JSON.parse(await readFile(path.join(homeOf(agent),'bot-desktop','lease.json'),'utf8').catch(()=>'{}')||'{}').holder==='human'};
 async function look(b,t){b.probing.add(t.id);
  try{const x=await b.call('Target.attachToTarget',{targetId:t.id,flatten:true});if(!x?.sessionId)return null;
   try{const r=await b.call('Runtime.evaluate',{expression:await probe(),returnByValue:true,silent:true},x.sessionId);return r?.result?.value||null}
   finally{await b.call('Target.detachFromTarget',{sessionId:x.sessionId})}}
  finally{b.probing.delete(t.id)}}
 async function why(b,t,c){
  if(c.run.has(t.id))return 'run';if(c.newest.has(t.id))return 'newest';
  if(!await probe())return 'unsure';
  const v=await look(b,t);if(!v||typeof v.keep!=='string')return 'unsure';
  if(v.keep)return v.keep;
  if(isBlank(v.url)&&!isBlank(t.url))return 'unsure';   // still on its way to its page
  if(v.vis&&(c.temp||c.person||c.shown.has(t.id)))return 'shown';
  return c.driven.has(t.id)?'driven':''}
 // idle (the tidy-up after 3 quiet hours): nobody works here, so only what a page holds or a person looks at counts. One window shows one tab;
 // a flood in many windows must not make every tab "the one in front", hence the newest few
 async function facts(b,list,{idle=false,newest=RUN_TABS}={}){const p=await person(b.agent).catch(()=>true);if(p){idle=false;newest=RUN_TABS}const few=l=>new Set(idle?[]:l.slice(0,RUN_TABS).map(t=>t.id));
  return {run:await working(b.agent),person:p,newest:new Set(idle?[]:list.slice(0,newest).map(t=>t.id)),shown:few(list),driven:few(list.filter(t=>MARK.test(t.title||'')))}}
 const kept=l=>Object.entries(l.reduce((o,w)=>({...o,[w]:(o[w]||0)+1}),{})).map(([w,n])=>n+' '+w).join(', ');
 async function note(agent,l){const seen=l.filter(t=>/^https?:/.test(t.url||'')).map(t=>({at:new Date(now()).toISOString(),url:cleanAddress(t.url),title:cleanTitle(t.title),why:t.why}));if(!seen.length||!DATA)return;
  await updateStore(path.join(DATA,'closed-tabs',agent+'.json'),[],l=>{l.unshift(...seen.reverse());l.splice(NOTED)},{mode:0o600}).catch(e=>log('tab limit: the closed tabs of '+agent+' were not noted ('+e.message+')'))}
 // close `need` of these tabs, in this order, four pages asked at a time; the browser's last tab always stays (Chrome would end)
 async function shut(b,list,cand,need,reason,o){const c=await facts(b,list,o),gone=[],stay=[];c.temp=!!o.temp;
  if(c.temp&&c.person)return {n:0,left:list.length,stay};let left=list.length;
  for(let i=0;i<cand.length&&gone.length<need;i+=4){const part=cand.slice(i,i+4),w=await Promise.all(part.map(t=>why(b,t,c)));
   for(const [j,t] of part.entries()){if(w[j]){stay.push(w[j]);continue}if(gone.length>=need||left<2)continue;
    if(c.temp){
     // A client can reattach during our own page check, with no 'attached' transition to observe.
     const info=(await b.call('Target.getTargetInfo',{targetId:t.id}))?.targetInfo;
     if(info?.attached!==false||info.url!==t.url||await person(b.agent)||!expired(b,t.id))continue}
    if((await b.call('Target.closeTarget',{targetId:t.id}))?.success){gone.push({...t,why:reason});left--}}}
  await note(b.agent,gone);return {n:gone.length,left,stay}}
 // one at a time per browser
 const turn=(b,fn)=>b.queue=(b.queue||Promise.resolve()).catch(()=>{}).then(fn);
 const trimOne=(b,{max=limit,newest=RUN_TABS,reason='limit'}={})=>turn(b,async()=>{const list=await pages(b);if(!list)return 0;b.looked=now();
  if(list.length<=max){if(list.length<=limit)b.told=false;return 0}
  const r=await shut(b,list,[...list].reverse(),list.length-max,reason,{newest});
  b.sum+=r.n;if(r.n&&now()-b.said>60e3){log('tab limit: closed '+b.sum+' tab(s) of '+b.agent+' ('+reason+', oldest first'+(r.stay.length?'; kept '+kept(r.stay):'')+'), '+r.left+' left');b.said=now();b.sum=0}   // at most a line a minute
  if(r.left<=limit)b.told=false;else if(!r.n&&!b.told){b.told=true;log('tab limit: '+b.agent+' has '+r.left+' tabs open and every one over '+limit+' is in use or holds something ('+kept(r.stay)+'), so none was closed')}
  return r.n});
 const due=b=>{if(b.timer||b.at.size<=limit)return;b.timer=setTimeout(()=>{b.timer=null;trimOne(b).catch(e=>log('tab limit: '+b.agent+': '+e.message))},settle);b.timer.unref?.()};

 /* ---- screen-follow's side ---- */
 // call(method, params, sessionId) answers with the result, or null when Chrome refuses or says nothing in time
 // A direct script can be killed between opening its scratch tab and closing it. Only track a new
 // blank target without an opener, attached to immediately. Pre-existing and manually opened pages
 // are not candidates. Give a disconnected client a minute to come back, keep all visible tabs and
 // anything the page check protects. Never interfere when a person is at the screen.
 function activity(b,id,{created,attached,blank,opener,changed}){
  const t=now();
  if(created&&blank&&!opener)b.temp.set(id,{born:t});
  const w=b.temp.get(id);if(!w)return;
  if(!w.used&&t-w.born>10000){b.temp.delete(id);return}
  if(attached){w.used=true;w.left=null}
  else if(w.used&&(w.left==null||changed))w.left=t}
 const expired=(b,id)=>{const t=b.temp.get(id)?.left;return t!=null&&now()-t>=60000&&open.get(b.port)===b};
 async function leftovers(b){
  const ids=new Set();
  for(const [id,w] of b.temp){
   if(!w.used&&now()-w.born>10000)b.temp.delete(id);
   else if(expired(b,id))ids.add(id)}
  if(!ids.size)return;
  await turn(b,async()=>{
   const list=await pages(b);if(!list)return;
   const owned=new Set((await runTabs(b.agent)).flatMap(s=>s.tabs));
   const cand=list.filter(t=>ids.has(t.id)&&!owned.has(t.id)&&expired(b,t.id)).reverse();
   if(cand.length)await shut(b,list,cand,cand.length,'script disconnected',{temp:true,newest:1});
   // One check per disconnect. The normal limit still applies to everything left.
   for(const id of ids)if(expired(b,id))b.temp.delete(id)})}
 function join(agent,port,call,probing=new Set()){const b={agent,port,call,probing,temp:new Map(),at:new Map(),looked:0,said:0,sum:0,told:false,ends:new Map()};open.set(port,b);
  return {seen(id,fresh){b.at.set(id,fresh?now():b.at.get(id)||0);if(fresh)due(b)},activity:(id,e)=>activity(b,id,e),gone(id){b.at.delete(id);b.temp.delete(id)},ready(){due(b)},leave(){clearTimeout(b.timer);if(open.get(port)===b)open.delete(port)},
   // with screen-follow's own pass: runs that ended, and a browser that stayed over the limit is looked at again once a minute
   async pass(){await ended(b);await leftovers(b);if(b.at.size>limit&&now()-b.looked>60e3)due(b)}}}
 // a run that ended: its extra tabs go; the one it worked in stays when a person may go on in that chat, for a schedule it goes too
 async function ended(b){const dir=dirOf(b.agent),m=(await stat(dir).catch(()=>null))?.mtimeMs;if(!m||m===b.dirAt)return;b.dirAt=m;
  for(const s of await runTabs(b.agent)){const k=s.file+'|'+s.run;
   if(now()-s.at*1000>24*3600e3){await unlink(s.file).catch(()=>{});continue}   // a chat of days ago: what is still open is for the limit
   if(!s.ended||b.ends.has(k))continue;b.ends.set(k,1);if(b.ends.size>200)b.ends.delete(b.ends.keys().next().value);
   const ids=new Set(s.tabs.filter(id=>!s.person||id!==s.current));
   if(ids.size)await turn(b,async()=>{const list=await pages(b);if(!list)return;const cand=list.filter(t=>ids.has(t.id)).reverse();if(!cand.length)return;
    const r=await shut(b,list,cand,cand.length,'run ended',{idle:true});if(r.n)log('tab limit: a run of '+b.agent+' ended, '+r.n+' of its tabs closed'+(r.stay.length?' (kept '+kept(r.stay)+')':''))});
   if(!s.person)await unlink(s.file).catch(()=>{})}}

 /* ---- the tidy-up's and the memory watch's side: the same rules, by tab id or down to a number ---- */
 const of=agent=>[...open.values()].filter(b=>b.agent===agent);
 const sum=l=>Promise.all(l).then(n=>n.reduce((a,x)=>a+x,0));
 return {portOf,join,agents:()=>[...new Set([...open.values()].map(b=>b.agent))],
  list:async agent=>{const l=await Promise.all(of(agent).map(pages));return l.some(Boolean)?l.flatMap(x=>x||[]):null},
  blank:async agent=>!!(await of(agent)[0]?.call('Target.createTarget',{url:'about:blank',background:true}))?.targetId,
  close:(agent,ids,{idle=false,reason='tidy-up'}={})=>sum(of(agent).map(b=>turn(b,async()=>{const list=await pages(b);if(!list)return 0;const cand=list.filter(t=>ids.includes(t.id)).reverse();return cand.length?(await shut(b,list,cand,cand.length,reason,{idle,newest:1})).n:0}))),
  trim:(agent,o)=>sum(of(agent).map(b=>trimOne(b,o)))}}
