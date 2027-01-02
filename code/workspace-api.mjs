import {pairedIdentity,currentOwner,personDir,preferences,personStore,visibleTo,ownProject,requireOwner,checkOwner} from './pairing.mjs';
import {controls,context,mayStart,recoverTurn,settleAnswers,queueView,questionRuns,saveChat,requestId,receipt,keepReceipts,delivered} from './turns.mjs';
import {privateWrite,privateDir,tightenPrivateData,draftUploads,expireUploads} from './private-data.mjs';
import {redact} from './redact.mjs';
import {spawn} from 'node:child_process';
import {EFFORTS,modelIdOk,checkOsModel,managedComputer,managedHint} from './models.mjs';
import {readFile,access,appendFile,readdir,stat,lstat,cp,rm} from 'node:fs/promises';
import {homedir} from 'node:os';
import {taskInstructions,RESULT_TYPES} from './outputs.mjs';
import path from 'node:path';
import {randomUUID} from 'node:crypto';
import {Workspace,isImage,diskBytes,revision,filePolicy} from './workspace.mjs';
import {AgentRun,approvalReasons,runCodex,runClaude,MODES} from './agent.mjs';
import {runGemini} from './gemini.mjs';
import {runEngine,stillWanted} from './engine.mjs';
import {createBridge} from './bridge.mjs';
import {createFromBrowser} from './from-browser.mjs';
import {lightList,lightChat,keptSteps,lineStat} from './light.mjs';
import {Desktop,appKey} from './desktop.mjs';
import {createFixer} from './git-fixer.mjs';
import {reviewGit,commitGit,checkedGit,localGit,publishPlan,pushGit,taskCopy,removeCopy,verifyBranch} from './git-review.mjs';
import {locate,tool,normalizeRepo,projectStatus,parseAccounts} from './github.mjs';
import {gitMetadata,publicationRepo} from './git-metadata.mjs';
import {createTeam} from './team.mjs';
import {mkdir as makeDir,writeFile as writeFileAsync} from 'node:fs/promises';
import {DevServers,detect} from './devservers.mjs';

const diagnostic=text=>redact(text,{git:true});
// local and remote-tracking branches, excluding the symbolic origin/HEAD
async function branchList(git,cwd){const r=await tool(git,['for-each-ref','--format=%(refname:short)','refs/heads','refs/remotes'],{cwd,timeout:20000});return r.stdout.split('\n').map(s=>s.trim()).filter(s=>s&&!/\/HEAD$/.test(s)&&s!=='origin')}
import {SideBrowser,projectPage} from './browser.mjs';
import {createMulti} from './multi.mjs';
import {Terminals} from './terminals.mjs';
import {searchChats} from './chat-search.mjs';
import {Usage,extractJson,SEED} from './usage.mjs';
import {readCodexAccount} from './accounts.mjs';
import {findBrowser} from './platform.mjs';
import {KINDS,kindInstructions,flexInstructions,listOutputs,checkSlug,DesignSystems,EXTRACT_SCRIPT,dsFromPage,deckPptx,deckFile,docDocx,docPdf,printUrl,officeText,shareSnapshot} from './outputs.mjs';
import {DEFAULT_DS} from './deck-render.js';
import {isLoopback} from './remote.mjs';
// settings that make the computer run commands can only change from the computer itself, never from a paired phone
const HOST_ONLY='Change this on the computer itself: it runs commands there.';
import {pdfText,readable} from './pdf-text.mjs';
import {listSessions,readSession} from './cli-sessions.mjs';
import os from 'node:os';
import {loadPrompts,validatePrompts,loadSkills,skillsInstructions,validateHooks,runHook,validateSchedules,nextRun,Scheduler,HOOK_EVENTS} from './extensions.mjs';
// Previews are served from their own origin (app port + 1): isolated from the app without a sandboxed, opaque origin.
// host:port from the Host header — loopback, a LAN address (phone access) or a plain host name
const HOST=/^((?:\d{1,3}\.){3}\d{1,3}|localhost|[a-z0-9-]+(?:\.[a-z0-9-]+)*):(\d{2,5})$/i;
// online (the copy on the AI box, behind aqeelOS sign-in): its public addresses come from CBA_PUBLIC_APP and CBA_PUBLIC_PREVIEW
const PUB_APP=process.env.CBA_PUBLIC_APP||'',PUB_PREVIEW=process.env.CBA_PUBLIC_PREVIEW||'';
// what runs code on the server (CODE-12): starting it, or typing into it; stopping, reading and closing stay open
export const MEMBER_NO_RUN=/^\/api\/workspace\/(terminal\/(open|input|keys)|command|dev\/(start|install)|build|job|git\/run|agent|schedules\/run)$/;
export function previewOrigin(host){if(PUB_PREVIEW)return PUB_PREVIEW;const m=String(host||'').match(HOST);return m?'http://'+m[1]+':'+(Number(m[2])+1):'http://127.0.0.1:4322'}
export function previewCSP(host){const m=String(host||'').match(HOST);const app=(m?'http://'+m[1]+':'+(Number(m[2])-1):'http://127.0.0.1:4321')+(PUB_APP?' '+PUB_APP:'');
 return "default-src 'self' https: data: blob:; script-src 'self' 'unsafe-inline' https:; style-src 'self' 'unsafe-inline' https:; img-src 'self' https: data: blob:; font-src 'self' https: data:; media-src 'self' https: data: blob:; connect-src 'self'; frame-ancestors "+app+"; form-action 'none'"}
// Injected into HTML previews: forwards uncaught errors, console errors and failed loads to the app window.
export const ERROR_REPORTER=`(()=>{const send=(kind,text,where)=>{try{parent.postMessage({cba:'preview-error',kind,text:String(text).slice(0,500),where:where||location.pathname},'*')}catch{}};
 addEventListener('error',e=>{if(e.target&&e.target!==window&&(e.target.src||e.target.href))send('load','Failed to load '+(e.target.src||e.target.href),e.target.tagName.toLowerCase());else send('error',e.message,(e.filename||'').split('/').pop()+':'+e.lineno)},true);
 addEventListener('unhandledrejection',e=>send('error','Unhandled promise rejection: '+(e.reason&&e.reason.message||e.reason)));
 const ce=console.error;console.error=(...a)=>{send('console',a.map(x=>x&&x.message||String(x)).join(' '));ce.apply(console,a)}})();
// Colour scheme chosen in the app (light/dark/system). Browsers give an iframe the computer's preference, so pinned
// schemes rewrite the page's prefers-color-scheme media queries, matchMedia and color-scheme instead.
(()=>{let pin=new URLSearchParams(location.search).get('cba-scheme');try{if(pin)sessionStorage.setItem('cba-scheme',pin);else pin=sessionStorage.getItem('cba-scheme')}catch{}if(pin==='system')pin=null;
 const Q=/\\(\\s*prefers-color-scheme\\s*:\\s*(dark|light)\\s*\\)/gi,YES='(min-width:0px)',NO='(max-width:0px) and (min-width:1px)';
 const fix=t=>pin?t.replace(Q,(m,v)=>v.toLowerCase()===pin?YES:NO):t,orig=new WeakMap(),mm=matchMedia.bind(window);
 window.matchMedia=q=>mm(fix(String(q)));
 const rules=list=>{for(const r of list){if(r.media&&r.cssRules!==undefined){const o=orig.get(r)??r.media.mediaText;if(Q.test(o)){orig.set(r,o);r.media.mediaText=fix(o)}Q.lastIndex=0}if(r.cssRules)rules(r.cssRules)}};
 let style;const apply=()=>{for(const s of document.styleSheets){try{rules(s.cssRules)}catch{}}
  for(const e of document.querySelectorAll('[media]')){const o=e.dataset.cbaMedia??e.media;if(Q.test(o)){e.dataset.cbaMedia=o;e.media=fix(o)}Q.lastIndex=0}
  if(pin){style||=Object.assign(document.createElement('style'),{});style.dataset.cba='1';const css=':root{color-scheme:'+pin+' !important}';if(style.textContent!==css)style.textContent=css;if(!style.isConnected)(document.head||document.documentElement).append(style)}else style?.remove()};
 new MutationObserver(apply).observe(document,{childList:true,subtree:true});addEventListener('load',apply,true);
 addEventListener('message',e=>{if(e.source!==parent||e.data?.cba!=='scheme')return;pin=e.data.value==='system'?null:e.data.value;try{sessionStorage.setItem('cba-scheme',pin||'system')}catch{}apply()});
 apply()})();
// Design canvas: frames are <section class="frame" data-name="…">. The app can list them, zoom the page,
// scroll to one, and open one alone (?cba-frame=N) to export it at its own size.
(()=>{const frames=()=>[...document.querySelectorAll('.frame,[data-frame]')];const solo=new URLSearchParams(location.search).get('cba-frame');
const chart=new URLSearchParams(location.search).get('cba-chart');
 if(chart!==null)addEventListener('load',()=>setTimeout(()=>{const c=document.querySelector('[data-chart="'+Number(chart)+'"]');if(!c)return;const s=document.createElement('style');s.textContent='html,body{margin:0!important;background:#fff!important;zoom:1!important}body{display:grid;place-items:center;min-height:100vh;padding:24px;box-sizing:border-box}';document.head.append(s);c.style.width='1100px';c.style.maxWidth='100%';document.body.replaceChildren(c)},400));
 if(solo!==null)addEventListener('DOMContentLoaded',()=>{const f=frames()[Number(solo)];if(!f)return;const s=document.createElement('style');s.textContent='html,body{margin:0!important;padding:0!important;background:transparent!important;overflow:hidden!important;zoom:1!important}@page{size:'+f.offsetWidth+'px '+f.offsetHeight+'px;margin:0}';document.head.append(s);f.style.margin='0';document.body.replaceChildren(f)});
 const report=()=>{if(parent===window)return;try{parent.postMessage({cba:'frames',list:frames().slice(0,60).map((f,i)=>({i,name:String(f.dataset.name||f.getAttribute('aria-label')||'Frame '+(i+1)).slice(0,60),w:Math.round(f.offsetWidth),h:Math.round(f.offsetHeight)})),width:Math.round(document.documentElement.scrollWidth/(Number(document.documentElement.style.zoom)||1)),height:Math.round(document.documentElement.scrollHeight/(Number(document.documentElement.style.zoom)||1))},'*')}catch{}};
 addEventListener('load',()=>setTimeout(report,50));
 addEventListener('message',e=>{if(e.source!==parent)return;const d=e.data||{};if(d.cba==='zoom')document.documentElement.style.zoom=String(Math.max(.1,Math.min(2,Number(d.value)||1)));else if(d.cba==='frame')frames()[Number(d.i)]?.scrollIntoView({behavior:'smooth',block:'center',inline:'center'});else if(d.cba==='frames')report()})})();
// Plus Jakarta Sans is always available to pages, served by the app (works offline and in exports); the style is the app's own, so saving leaves it out
(()=>{const m=location.pathname.match(/^\\/preview\\/([^/]+)\\//);if(!m)return;const s=document.createElement('style');s.dataset.cba='1';s.textContent='@font-face{font-family:"Plus Jakarta Sans";src:url(/preview/'+m[1]+'/__cba-font.woff2) format("woff2");font-weight:200 800;font-display:swap}@font-face{font-family:"Plus Jakarta Sans";src:url(/preview/'+m[1]+'/__cba-digits.woff2) format("woff2");font-weight:200 800;font-display:swap;unicode-range:U+30-39}';(document.head||document.documentElement).append(s)})();
// Data for pages that keep it (trackers, forms): await cbaData.load() and await cbaData.save(value)
(()=>{const m=location.pathname.match(/^\\/preview\\/([^/]+)\\/outputs\\/([a-z0-9][a-z0-9-]*)\\//);if(!m)return;const u='/preview/'+m[1]+'/__cba-data/'+m[2];
 window.cbaData={load:async()=>{const r=await fetch(u);return r.ok?(await r.json()).data:null},save:async v=>{const r=await fetch(u,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(v)});if(!r.ok)throw Error('Could not save');return true}}})();
// Prototype: play shows one frame at a time and [data-goto="Frame name"] links move between them.
(()=>{const frames=()=>[...document.querySelectorAll('.frame,[data-frame]')];let style=null,playing=false;
 const showFrame=f=>{for(const x of frames())x.style.display=x===f?'':'none';f?.scrollIntoView({block:'center',inline:'center'})};
 const byName=n=>frames().find(f=>(f.dataset.name||'').trim().toLowerCase()===String(n).trim().toLowerCase());
 addEventListener('click',e=>{if(!playing)return;const a=e.target.closest&&e.target.closest('[data-goto],a[href^="#"]');if(!a)return;const f=byName(a.dataset.goto||decodeURIComponent(a.getAttribute('href').slice(1)));if(f){e.preventDefault();showFrame(f)}},true);
 addEventListener('message',e=>{if(e.source!==parent)return;const d=e.data||{};
  if(d.cba==='play'){playing=Boolean(d.on);if(playing){style||=document.createElement('style');style.dataset.cba='1';style.textContent='body{display:flex!important;align-items:center;justify-content:center;min-height:100vh;gap:0!important}';document.head.append(style);showFrame(frames()[Number(d.i)||0])}else{style?.remove();for(const x of frames())x.style.display=''}}
})})();
// Select an element: while the app asks for it, hovering outlines an element and a click sends a reference
// (CSS selector, text, trimmed HTML) to the app. Esc cancels. Nothing happens to the page itself.
(()=>{let on=false,box=null,tag=null;
 const sel=n=>{const parts=[];while(n&&n.nodeType===1&&parts.length<5){let s=n.tagName.toLowerCase();if(n.id){parts.unshift(s+'#'+CSS.escape(n.id));break}s+=[...n.classList].slice(0,2).map(c=>'.'+CSS.escape(c)).join('');const sib=n.parentElement?[...n.parentElement.children].filter(c=>c.tagName===n.tagName):[];if(sib.length>1)s+=':nth-of-type('+(sib.indexOf(n)+1)+')';parts.unshift(s);n=n.parentElement}return parts.join(' > ')};
 const hide=()=>{box?.remove();tag?.remove()};
 const stop=()=>{on=false;hide();document.documentElement.style.cursor=''};
 const show=e=>{if(!on||!(e.target instanceof Element))return;const r=e.target.getBoundingClientRect();
  if(!box){box=document.createElement('div');tag=document.createElement('div')}
  Object.assign(box.style,{position:'fixed',left:r.left+'px',top:r.top+'px',width:r.width+'px',height:r.height+'px',outline:'2px solid #2f7bff',outlineOffset:'-1px',background:'rgba(47,123,255,.10)',borderRadius:'3px',pointerEvents:'none',zIndex:2147483646});
  tag.textContent=e.target.tagName.toLowerCase()+(e.target.id?'#'+e.target.id:'')+' · '+Math.round(r.width)+'×'+Math.round(r.height);
  Object.assign(tag.style,{position:'fixed',left:Math.max(0,r.left)+'px',top:Math.max(0,r.top-22)+'px',padding:'2px 7px',font:'11px/16px system-ui,sans-serif',color:'#fff',background:'#2f7bff',borderRadius:'4px',pointerEvents:'none',zIndex:2147483647,whiteSpace:'nowrap'});
  document.documentElement.append(box,tag)};
 addEventListener('mousemove',show,true);
 addEventListener('click',e=>{if(!on)return;e.preventDefault();e.stopPropagation();const t=e.target;stop();
  parent.postMessage({cba:'picked',page:location.pathname.split('/').slice(3).join('/')||'index.html',selector:sel(t),text:(t.innerText||t.value||'').trim().replace(/\\s+/g,' ').slice(0,120),html:t.outerHTML.slice(0,600)},'*')},true);
 addEventListener('keydown',e=>{if(on&&e.key==='Escape'){stop();parent.postMessage({cba:'pick-cancel'},'*')}},true);
 addEventListener('message',e=>{if(e.source!==parent||e.data?.cba!=='pick')return;on=Boolean(e.data.on);if(on)document.documentElement.style.cursor='crosshair';else stop()})})();`
// The page a preview shows before its file exists: what to do next, or a calm building state while an AI works.
export function emptyPreview(id,file,lng='en'){const status='/preview/'+id+'/__cba-status?page='+encodeURIComponent(file);const home=file==='index.html',ID=lng==='id',name=String(file).replace(/[<>&"]/g,'');
 const t=ID?(home?'Pratinjau Anda muncul di sini':'Halaman ini belum ada'):home?'Your preview starts here':'This page is not here yet';
 const p=ID?(home?'Minta situs web di chat, atau tambahkan file index.html. Langsung muncul di sini begitu ada.':'Belum ada '+name+' di proyek ini.'):home?'Ask for a website in the chat, or add an index.html file. It shows up here as soon as it exists.':'There is no '+name+' in this project yet.';
 return '<!doctype html><html lang="'+lng+'"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>'+t+'</title><script src="/preview/'+id+'/__cba-errors.js"></script><style>@font-face{font-family:"Plus Jakarta Sans";src:url("/preview/'+id+'/__cba-font.woff2") format("woff2");font-weight:200 800}@font-face{font-family:"Plus Jakarta Sans";src:url("/preview/'+id+'/__cba-digits.woff2") format("woff2");font-weight:200 800;unicode-range:U+30-39}'
  +':root{color-scheme:light dark;--bg:#fff;--ink:#0b0c10;--muted:#646875;--line:#e2e3e9;--tint:#e8f0fe;--blue:#0158cb}@media (prefers-color-scheme:dark){:root{--bg:#12151c;--ink:#f0f3fa;--muted:#a1adbf;--line:#303a4b;--tint:#1b3153;--blue:#6ca9ff}}'
  +'html,body{height:100%;margin:0}body{display:grid;place-items:center;background:var(--bg);color:var(--ink);font-family:"Plus Jakarta Sans",system-ui,sans-serif;-webkit-font-smoothing:antialiased}'
  +'main{max-width:380px;padding:32px;text-align:center;animation:in .35s cubic-bezier(.2,.7,.2,1)}@keyframes in{from{opacity:0;transform:translateY(6px)}}'
  +'.ico{width:56px;height:56px;margin:0 auto 20px;border-radius:16px;display:grid;place-items:center;background:var(--tint);color:var(--blue)}.ico svg{width:28px;height:28px;fill:none;stroke:currentColor;stroke-width:1.7;stroke-linecap:round;stroke-linejoin:round}'
  +'h1{margin:0 0 10px;font-size:22px;font-weight:700;letter-spacing:-.4px}p{margin:0;font-size:14px;line-height:1.65;color:var(--muted)}'
  +'.build{display:none}.building .build{display:block}.building .idle{display:none}.bars{display:grid;gap:8px;width:220px;margin:0 auto 22px}.bars i{display:block;height:10px;border-radius:6px;background:linear-gradient(100deg,var(--line) 30%,var(--tint) 50%,var(--line) 70%) 0 0/300% 100%;animation:sh 1.4s linear infinite}.bars i:nth-child(1){width:60%;height:16px}.bars i:nth-child(2){width:100%}.bars i:nth-child(3){width:85%}.bars i:nth-child(4){width:92%}@keyframes sh{to{background-position:-150% 0}}.dot{display:inline-block;width:8px;height:8px;border-radius:50%;background:var(--blue);margin-right:8px;animation:p 1s ease-in-out infinite;vertical-align:1px}@keyframes p{50%{opacity:.35}}@media (prefers-reduced-motion:reduce){*{animation:none!important}}'
  +'</style></head><body><main><div class="build"><div class="bars" aria-hidden="true"><i></i><i></i><i></i><i></i></div><h1><span class="dot"></span>'+(ID?'<span id="who">AI</span> sedang membangun ini':'<span id="who">The AI</span> is building this')+'</h1><p>'+(ID?'Halaman terbuka di sini dengan sendirinya begitu versi pertamanya tersimpan.':'The page opens here by itself as soon as its first version is saved.')+'</p></div><div class="idle"><div class="ico"><svg viewBox="0 0 24 24"><rect x="3" y="4" width="18" height="16" rx="2.5"/><path d="M3 9h18M7 6.5h.01M10 6.5h.01"/></svg></div><h1>'+t+'</h1><p>'+p+'</p></div></main><script>(()=>{const tick=async()=>{try{const r=await (await fetch("'+status+'",{cache:"no-store"})).json();if(r.exists){location.reload();return}document.body.classList.toggle("building",r.building);if(r.who)document.getElementById("who").textContent=r.who;var wait=r.building?1500:4000}catch{}setTimeout(tick,wait||4000)};tick()})()</script></body></html>'}
// Plain @paths and the composer's JSON-quoted paths (spaces, quotes or Unicode).
// The project file list remains the authority, never read a path supplied by the message.
export function mentionNames(prompt){
 const names=new Set();
 for(const m of String(prompt).matchAll(/(?:^|\s)@("(?:[^"\\\r\n]|\\.)*"|[\p{L}\p{M}\p{N}_./-]+)/gu)){
  try{names.add(m[1][0]==='"'?JSON.parse(m[1]):m[1])}catch{}}
 return [...names]}
// the first words of a message as the name of its chat; it ends at a word, never in the middle of one
export const titleOf=t=>{const s=redact(t).replace(/\s+/g,' ').trim();return s.length<=48?s:s.slice(0,48).replace(/\s+\S*$/,'').replace(/[,;:.\-]+$/,'')}
async function turnStats(store,id,actions){const before=Object.create(null),after=Object.create(null);
 for(const v of actions)for(const name of v.files){if(Object.hasOwn(before,name)||isImage(name))continue;
  try{before[name]=await store.previous(v.id,name);after[name]=await store.read(id,name)}catch{delete before[name]}}
 return lineStat(before,after,Object.keys(before))}
// Recovery names are labels with spaces. Preserve only labels already saved by recovery.
function savedPrompts(list,prior=[]){
 if(!Array.isArray(list)||!prior.some(p=>p.name?.includes(' '))&&prior.length<=50)return validatePrompts(list);
 const used=new Set();
 const saved=list.map(p=>{
  const name=p.name?.includes(' ')&&prior.some(x=>x.name===p.name)?p.name:null;
  const [row]=validatePrompts([name?{...p,name:'earlier'}:p]);if(name)row.name=name;
  if(used.has(row.name))throw Error('Two prompts are named '+row.name+'.');used.add(row.name);return row});
 if(saved.length>Math.max(50,prior.length))throw Error('Save up to 50 prompts.');return saved}
export async function createWorkspaceAPI({aqeelos,claudeAccounts,root,platform,appUrl,findExecutable,status,env,token,accounts}){
 const dataDir=path.join(root,'data');
 await tightenPrivateData(dataDir);
 const store=await new Workspace(dataDir).init()
 const people=personStore(store,dataDir);
 let side;
 async function selectBrowser(owner){
  const holder=store.state.browserOwner||store.state.firstPerson;
  const personal=!!holder&&owner!==holder;
  const dir=personal?personDir(dataDir,owner||'offline'):dataDir;
  side=side?await side.handover(dir,personal):new SideBrowser(dir,personal)}
 async function connect(s){await people.connect(s);await selectBrowser(pairedIdentity(s))}
 if(!process.env.CBA_ONLINE)aqeelos?.onPair?.(s=>store.serialize(()=>connect(s)),people.withdrawals);
 await aqeelos?.paired?.();
 const initial=await currentOwner(aqeelos);
 if(!process.env.CBA_ONLINE){
  if(initial)await connect({...await aqeelos.state(),existingKey:true});else await people.disconnected()}
 if(!side)await selectBrowser(initial);
 // temporary chats never survive a restart
 for(const p of store.state.projects){for(const c of p.chats){c.title=redact(c.title);recoverTurn(c,p)}const kept=p.chats.filter(c=>!c.temporary);if(kept.length!==p.chats.length){p.chats=kept.length?kept:[{id:randomUUID(),title:'New chat',messages:[]}]}}await store.persist();void store.sweep();const commands=new Map(),agents=new Map(),dev=new DevServers(env),terminals=new Terminals(env),usage=new Usage(root)
 // If references are unreadable, leave uploads alone and try again tomorrow.
 const sweep=()=>store.serialize(()=>expireUploads(personDir(dataDir,aqeelos?.pairing?.()),store.state)).catch(()=>{});
 await sweep();setInterval(sweep,86400000).unref?.();
 // Both providers get the shared side browser as an MCP server that relays to this app.
 // tool servers run on the engine's own executable: in the aqeelOS app that is the app's .exe, which acts as plain Node only
 // with ELECTRON_RUN_AS_NODE (some AIs give tool servers only the env listed here; without it a second app started)
 const browserMcp=run=>({command:process.execPath,args:[path.join(root,'browser-mcp.mjs')],env:{...(process.versions.electron?{ELECTRON_RUN_AS_NODE:'1'}:{}),CBA_URL:appUrl(),CBA_TOKEN:token,...(run&&!run.system?{CBA_RUN:run.id,CBA_PROJECT:run.projectId,CBA_CHAT:run.chatId||''}:{}),...(run&&!run.system&&!run.cwd?{CBA_PREVIEW:previewOrigin(new URL(appUrl()).host)+'/preview/'+run.projectId+'/'}:{})}});
 // computer use: one desktop tool server per run, so permission requests land in that run's timeline
 const desktop=new Desktop({root});const desktopMcp=run=>({name:'desktop',command:process.execPath,args:[path.join(root,'desktop-mcp.mjs')],env:{...(process.versions.electron?{ELECTRON_RUN_AS_NODE:'1'}:{}),CBA_URL:appUrl(),CBA_TOKEN:token,CBA_RUN:run.id}});
 const publishSalt=randomUUID(),liveJobs=new Map();   // publishes started by Code's AI (publish_app): project id → how it is going
 const appMcp=run=>({name:'app',command:process.execPath,args:[path.join(root,'app-mcp.mjs')],env:{...(process.versions.electron?{ELECTRON_RUN_AS_NODE:'1'}:{}),CBA_URL:appUrl(),CBA_TOKEN:token,CBA_RUN:run.id}});
 const personalId=(pairing,by)=>process.env.CBA_ONLINE&&by!=='owner'?pairedIdentity({paired:true,base:'online',userId:by||'system'}):pairing;
 const library=id=>new DesignSystems(personDir(dataDir,id));
 const useGithub=async id=>{const user=store.project(id)?.settings?.github;if(!user)return;const gh=await locate('gh',findExecutable);if(gh)await tool(gh,['auth','switch','--hostname','github.com','--user',user],{env,timeout:20000})};
 const sharesFile=path.join(root,'data','shares.json');const readShares=async()=>{try{return JSON.parse(await readFile(sharesFile,'utf8'))}catch{return {}}};const writeShares=list=>privateWrite(sharesFile,JSON.stringify(list,null,1));
 // memory: short Markdown lists, one for everything and one per project
 const memoryFile=(scope,owner)=>path.join(scope==='global'?personDir(dataDir,owner):dataDir,'memory',scope==='global'?'global.md':(/^[\w-]{1,60}$/.test(scope)?scope:'invalid')+'.md');
 const readMemory=async(scope,owner)=>{try{return await readFile(memoryFile(scope,owner),'utf8')}catch{return ''}};
 const writeMemory=async(scope,text,owner)=>{await privateWrite(memoryFile(scope,owner),String(text).slice(0,20000))};
 async function memoryInstructions(projectId,cwd,owner,tools){const g=(await readMemory('global',owner)).trim(),p=(await readMemory(projectId)).trim();let out='';
  if(g||p)out+='\n\nSaved memory (facts the user wants you to keep in mind; follow them unless the user says otherwise):'+(g?'\nAbout the user and how they work:\n'+g.slice(0,6000):'')+(p?'\nAbout this project:\n'+p.slice(0,6000):'');
  if(tools)out+='\nIn a long chat, when the work moves to a new phase or the user asks for a chapter, mark it with the app tool chapter.'
   +'\nWhen the user tells you something lasting (a preference, a fact about them or the project), save it with the app tool remember. Do not save passwords, keys or other secrets.';
  try{const {readdir}=await import('node:fs/promises');const files=(await readdir(path.join(cwd,'knowledge'),{withFileTypes:true})).filter(f=>f.isFile()).map(f=>f.name).slice(0,40);if(files.length)out+='\n\nProject knowledge: the knowledge/ folder holds reference files for this project ('+files.join(', ')+'). Read the relevant ones before answering questions they cover.'}catch{}
  return out}
 // What a share link shows. A link with live:true (its box "They always see the newest version") is made again when somebody opens it, at most
 // every 5 s; without it the link keeps showing how it looked when it was made or last updated.
 const makeShare=async(token,projectId,slug)=>{const folder=await store.folder(projectId),o=(await listOutputs(folder)).find(x=>x.slug===slug);if(!o)throw Error('That output no longer exists.');
  const dir=path.join(dataDir,'shares',token);await privateDir(dir);
  await shareSnapshot({root,base:path.join(folder,'outputs',slug),output:o,ds:await projectDS(projectId),dir});await tightenPrivateData(dir,false);return o};
 const sharedAt=new Map(),freshShare=async token=>{const s=(await readShares())[token];if(!s?.live||Date.now()-(sharedAt.get(token)||0)<5000)return;sharedAt.set(token,Date.now());await makeShare(token,s.projectId,s.slug).catch(()=>{})};   // (an artifact that is gone: the last copy stays)
 const projectDS=async(id,person)=>await chosenDS(id,person)||DEFAULT_DS;
 // only a design system the person picked for this project (none: the model is not steered to the app's default colours and fonts)
 const chosenDS=async(id,person)=>{const p=store.project(id),n=p?.settings?.designSystem;return n?await library(person??personalId(p.pairing,p.owner)).get(n)||null:null};
 async function desktopAccess(data,app){const s=await readSettings();if(!s.computerUse)throw Error('Computer use is off. The user can turn it on in Settings.');const run=agents.get(String(data.run||''));if(!run||!live(run))throw Error('Desktop tools only work during a run.');
  const key=appKey(app);if((s.desktopGrants||[]).includes(key)||run.desktopGrants?.has(key))return run;
  const decision=await new Promise(res=>{const ev=run.ask('app',label(run.provider)+' wants to control '+app.name,'Window: '+app.title+'\nIt will be able to see this window and click, type and press keys in it.',d=>res(d),{timeout:180000});ev.labels={accept:'Allow this run',acceptForSession:'Always allow '+app.name,decline:'Deny'}});
  if(decision==='expired')throw Error('The approval timed out.');if(decision==='decline'||!decision)throw Error('The user did not allow control of '+app.name+'.');(run.desktopGrants??=new Set()).add(key);
  if(decision==='acceptForSession')await editSettings(fresh=>{fresh.desktopGrants=[...new Set([...(fresh.desktopGrants||[]),key])].slice(0,100)});return run}
 const desktopLog=(run,op,app,detail)=>run.emit({type:'tool',name:'Desktop · '+op,detail:app.name+(detail?' · '+detail:''),status:'completed'});
 const body=async req=>{let value='';for await(const c of req){value+=c;if(value.length>(/^\/api\/workspace\/(upload|asset)/.test(req.url)?12000000:800000))throw Error('Request too large.')}try{return JSON.parse(value||'{}')}catch{throw Error('The request was not valid JSON.')}};
 const live=r=>r.state==='running'||r.state==='waiting'
// pages the AI read during a run (browser tools, web fetches), for the Sources list under its reply
function sourcesOf(run){const seen=new Set(),out=[];for(const e of run.events||[]){if(e.type!=='tool'||!/browser_open|WebFetch|fetch|Web search|webSearch/i.test(e.name||''))continue;for(const u of String(e.detail||'').match(/https?:\/\/[^\s"'<>)\]}]+/g)||[]){const clean=u.replace(/[.,;:]+$/,'');try{const h=new URL(clean);if(!/^https?:$/.test(h.protocol)||/^(127\.|localhost)/.test(h.hostname))continue;const key=h.origin+h.pathname;if(seen.has(key))continue;seen.add(key);out.push(clean.slice(0,300))}catch{}}if(out.length>=12)break}return out}
 // stands in for a saved secret in the settings page; sending it back keeps the saved value
const SECRET='•••• saved'
let ghLogin=null // a GitHub sign-in in progress (one at a time)
// what the preview shows before there is a page (or when a page is missing)
const mcpHealth=new Map() // last test result per tool server
const MAX_PARALLEL=4
// Several chats of one project may run at once (e.g. Claude builds while GPT makes images); each chat runs one at a time.
const reserved=new Set(),busyError=message=>Object.assign(Error(message),{code:'busy'});
function checkParallel(projectId,chatId){const mine=[...agents.values(),...reserved].filter(r=>r.projectId===projectId&&live(r)&&!r.cwd);if(mine.some(r=>r.chatId===chatId))throw busyError('This chat already has an AI run in progress. Open another chat to run a task at the same time.');if(mine.length>=MAX_PARALLEL)throw busyError('Up to '+MAX_PARALLEL+' AIs can work in one project at once. Wait for one to finish.')}
 const busy=id=>[...agents.values(),...reserved].some(r=>r.projectId===id&&live(r)&&!r.cwd)
 const label=p=>p==='claude'?'Claude':p==='gemini'?'Gemini':p==='aqeelos'?'aqeelOS models':'GPT'
// first n characters of a prompt, cut at a word boundary
const shorten=(t,n)=>{t=String(t).replace(/\s+/g,' ').trim();if(t.length<=n)return t;const cut=t.slice(0,n);return cut.slice(0,cut.lastIndexOf(' ')>n*.6?cut.lastIndexOf(' '):n).replace(/[\s.,;:]+$/,'')+'…'}
 const PROVIDERS=['codex','claude','gemini']
 // "aqeelOS models": the turn runs on the aqeelOS engine for the agent (engine.mjs), in the project's own folder: no
 // Compare or Team drafts, no internal runs, no compacting (the engine does its own). On the AI box's own copy the engine
 // works in the folder there; on a person's computer (25 Oct 2026) it reaches the folder here through the code bridge
 // (bridge.mjs): aqeelOS relays each project_* call to this app, which does it with this run's permission mode.
 const ENGINE='aqeelos',bridge=createBridge(store)
 const shellName=process.platform==='win32'?'PowerShell on Windows':(path.basename(process.env.SHELL||(process.platform==='darwin'?'/bin/zsh':'/bin/bash')))+' on '+(process.platform==='darwin'?'macOS':'Linux')
 // what the engine needs to reach the project, as background instructions (system_message); the person's message goes on its own, as typed
 // (owner, 15 Nov 2026: "you hard coded a prompt before my user request"). Facts and safety only, no taste: no stack or reply style.
 const apart=(instructions,message)=>({instructions,message})
 const computerPrompt=(name,extra,prompt)=>apart('You are working in aqeelOS Code on the project "'+name+'", which is in a folder on the person\'s own computer, not on the AI box. Reach it only with the project tools (project_list, project_read, project_search, project_write, project_edit, project_run, project_ask), with paths relative to the project folder. Ask with project_ask whenever a decision belongs to the person. Never guess. If the tool is unavailable, end your turn with the question. Your own terminal and file tools work on the AI box and cannot see this project: do not use them for it. project_run runs a command in the project folder on that computer ('+shellName+'). The person may be asked to allow each change or command; if one is declined, do not try it another way. Never push to git or publish anything unless asked.'+(extra||''),prompt)
 const enginePrompt=(cwd,extra,prompt)=>apart('You are working in aqeelOS Code on the project in this folder on the AI box: '+cwd+'\nWork only inside that folder: start every terminal command with cd '+JSON.stringify(cwd)+' && …, and give file tools absolute paths in it. Keep every change inside it. Never push to git or publish anything unless asked.'+(extra||''),prompt)
 const AUTO_COMPACT=0.85
 function agentPrompt(chat,provider,prompt,hasSession){const earlier=chat.messages.slice(0,-1);let since=earlier
  if(hasSession){const last=earlier.map(m=>m.role==='assistant'&&m.provider===provider&&(!m.state||m.state==='complete')).lastIndexOf(true);since=earlier.slice(last+1)}
  const outcome=new Map();
  for(const m of since.slice(-12))if(m.turnId&&m.role!=='user'&&(m.role==='error'||m.state==='failed'||m.state==='stopped'))
   outcome.set(m.turnId,m.state==='stopped'?'(stopped before it was done) ':'(refused) ');
  since=since.slice(-12).filter(m=>m.role!=='error').map(m=>(m.role==='user'?'User':label(m.provider)+(m.model&&m.model!=='default'?' ('+m.model+')':''))+': '+(m.role==='user'&&outcome.get(m.turnId)||'')+m.text.slice(0,4000))
  return (since.length?(hasSession?'Since your last reply, the conversation continued with another AI model in this app:\n':'Earlier conversation in this project (it may include other AI models):\n')+since.join('\n\n')+'\n\n':'')+'User request: '+prompt}
 /* A run for an aqeelOS agent uses the account that agent is on in aqeelOS › Models. On the AI box (the copy aqeelOS runs
    next to itself) a Claude account is that account's own folder, so the run counts on its card there and follows a
    switch at once. On a person's computer those folders are not there: it keeps this computer's own sign-in and says
    so. Codex and Gemini keep Code's own sign-in everywhere (the engine's ChatGPT sign-in is not in a form Codex reads,
    and sharing one would sign the other out when either refreshes it). */
 async function agentAccount(agent,provider,act){if(!agent||!aqeelos)return null;const r=await aqeelos.agentModel(agent,act);if(!r)return null;const own=provider==='codex'?'Codex':label(provider);
  const mine={route:r,note:r.where==='box'?'Using Code’s own '+own+' sign-in on the AI box':'Using this computer’s '+own+' sign-in'};
  if(r.where!=='box'||provider!=='claude'||r.provider!=='claude')return mine;
  const home=homedir(),dir=r.main?path.join(home,'.claude'):path.resolve(String(r.configDir||''));if(!r.main&&(!r.configDir||!dir.startsWith(home+path.sep)))return mine;
  if(!await access(path.join(dir,'.credentials.json')).then(()=>true,()=>false))return mine;   // Code in its own container: the folder is not here
  const exe=await findExecutable('claude');if(!exe)return mine;const e={...env};if(r.main)delete e.CLAUDE_CONFIG_DIR;else e.CLAUDE_CONFIG_DIR=dir;
  return {route:r,env:e,provider:{ready:true,path:exe,account:{email:null},profileLabel:r.account?.label},account:(r.account?.label||'Agent account')+' (aqeelOS Models)',note:'Using '+(r.account?.label||'the agent’s account')+' from aqeelOS › Models'}}
 /* The aqeelOS agents attached to a run (25 Oct 2026: Code uses agents, one way). aqeelOS signs which ones this run may
    ask (the ticket), and each introduces itself to the coding model: what it is for, its apps and skills by name, and
    a short digest of its work notes. A CLI run asks them with aqeelos_ask; an engine run is done by the first one, which
    asks the others with code_ask_agent. They fetch and do things with their own access; they never change the project. */
 async function attachAgents(run,eng){const ids=[...new Set([run.agent,...(run.attached||[])].filter(x=>/^[\w-]{1,64}$/.test(x||'')))].slice(0,6);if(!ids.length)return;
  let names={};if(!eng){try{const t=await aqeelos.ticket(ids,run.projectId,run.act);run.ticket=t?.ticket||'';for(const a of t?.agents||[])names[a.id]=a.name}catch(e){run.emit({type:'error',text:e.message});return}}
  const intro=await aqeelos.intros(ids,run.act,run.pairing);for(const a of intro)names[a.id]||=a.name;run.agentList=ids.map(id=>({id,name:names[id]||id}));run.agentName=names[ids[0]]||ids[0];
  const say=a=>{const x=intro.find(i=>i.id===a.id)||{};const apps=[...(x.apps||[]),...(x.google?['Google']:[])];
   return '- '+a.name+' (id '+a.id+')'+(x.about?': '+x.about:'')+(apps.length?'\n  Apps: '+apps.slice(0,12).join(', '):'')+(x.skills?.length?'\n  Skills: '+x.skills.slice(0,15).join(', '):'')+(x.memory?'\n  What it has noted about its work:\n'+x.memory.split('\n').map(l=>'  '+l).join('\n'):'')};
  if(eng){run.extraInstructions+='\n\nYou are doing this run as '+run.agentList[0].name+', with your own abilities.'+(run.agentList.length>1?' Other aqeelOS agents are attached to it. Ask them with code_ask_agent for anything they can reach with their own access (you may ask several at once); files they send are saved in the project. They never change the project themselves.\n'+run.agentList.slice(1).map(say).join('\n'):'');return}
  const m=await aqeelos.mcp(run);if(!m)return;m.env.CBA_CHAT=run.chatId||'';run.extraMcp.push(m);
  run.extraInstructions+='\n\naqeelOS agents attached to this run. They work for the person with their own access (connected apps, Google, channels, memory). Ask them with aqeelos_ask whenever the task needs something outside this folder; you may ask several at once and combine their answers. Files they send are saved in the project and named in the answer. They never change this project themselves; you do the work here.\n'+run.agentList.map(say).join('\n')}
 const previewOf=id=>previewOrigin(new URL(appUrl()).host)+'/preview/'+id+'/';
 // An artifact stands in the chat of the run that made it, from its first file on, also when the model has no tool to say so.
 function showOutput(run,{slug,title,kind}){const shown=(run.outputEvents??=new Map()).get(slug);(run.outputs??=new Set()).add(slug);
  if(!shown)run.outputEvents.set(slug,run.emit({type:'output',slug,title,kind}));else if(shown.title!==title||shown.kind!==kind)run.update(shown,{title,kind})}
 async function madeOutputs(run,names){const slugs=new Set((names||[]).map(n=>/^outputs\/([^/]+)\//.exec(n)?.[1]));slugs.delete(undefined);
  if(slugs.size&&!run.system)try{for(const o of await listOutputs(run.cwd||await store.folder(run.projectId)))if(slugs.has(o.slug))showOutput(run,o)}catch{}}
 async function runAgent(run){
  try{const eng=run.provider===ENGINE;const acct=run.system||eng?null:await agentAccount(run.agent,run.provider,run.act);run.accountNote=acct?.note||''
   if(eng){const [pv,...m]=String(run.model||'').split('::');run.engineProvider=m.length?pv:'';run.engineModel=m.length?m.join('::'):''}
   // said plainly: on the engine Ask before changes asks only about the commands the engine flags, not every file change
   if(eng&&process.env.CBA_ONLINE&&(run.mode||'ask')==='ask'&&!run.silent)run.emit({type:'tool',name:'Ask before changes on aqeelOS models',detail:'You are asked only about commands the engine flags as risky. File changes are made without asking. Changes by external tools may be outside Versions.',status:'completed'})
   // the agent's own model on its own account, unless one was picked
   if(acct?.env&&!run.model&&acct.route.model)run.model=acct.route.model
   const provider=acct?.provider||(eng&&aqeelos?.checksModelAtRun?.()?{ready:true}:await status(run.provider));if(!provider.ready)throw Error(provider.message)
   if(provider.fromEngine)run.accountNote='Using the ChatGPT sign-in from aqeelOS › Models'   // the box: the engine's own, synced right before this run
   run.account=acct?.account||(eng?'aqeelOS Models':run.provider==='codex'?(provider.profileLabel||'Desktop account'):run.provider==='gemini'?(provider.account?.email||(provider.method==='gemini-api-key'?'API key':'Google account')):(provider.account?.email||provider.profileLabel||'Claude account'));run.switched=Boolean(provider.switched)
   const chat=run.system?{messages:[],sessions:{}}:store.chat(run.projectId,run.chatId);chat.sessions??={}
   const cwd=run.cwd||await store.folder(run.projectId);run.projectDir=cwd;let session=run.cwd?null:chat.sessions[run.provider]
   // an engine chat belongs to one agent: another agent picked in the same Code chat starts its own
   if(eng&&session){const [a,...sid]=String(session).split('|');session=a===(run.agent||'')&&sid.length?sid.join('|'):null}
   const managed=eng&&!process.env.CBA_ONLINE;run.versionLabel=label(run.provider)+': '+shorten(run.prompt,60)
   const before=run.cwd||run.system||managed?null:await store.snapshot(run.projectId);run.before=before
   const person=personalId(run.pairing??await currentOwner(aqeelos),run.by),s=await readSettings(person);
   run.extraInstructions=await instructionsFor(cwd,s)
   {run.computerUse=Boolean(s.computerUse);{const only=run.system?null:store.project(run.projectId)?.settings?.tools;run.extraMcp=(s.mcpServers||[]).filter(m=>m.enabled!==false&&(!Array.isArray(only)||only.includes(m.name)))}if(s.computerUse&&desktop.supported())run.extraMcp.push(desktopMcp(run));if(!run.system)run.extraMcp.push(appMcp(run));if(!run.system&&aqeelos)await attachAgents(run,eng);run.webAccess=s.webAccess!==false;run.fast=Boolean(s.fastMode);run.disabledPlugins=s.disabledPlugins||[]
    run.hooks=run.system||run.cwd?[]:(s.hooks||[]).filter(h=>h.enabled!==false);// Codex already loads ~/.codex/skills itself on the default account
    if(!eng)run.extraInstructions+=skillsInstructions((await loadSkills(cwd,s)).filter(k=>!(run.provider==='codex'&&k.source==='Codex'&&!provider.profileId)))
    const STYLES={concise:'Keep replies short: a few sentences, no preamble.',explanatory:'Explain your reasoning and the trade-offs of what you changed, in plain language.',learning:'Teach as you go: explain concepts briefly and point out what the user could try themselves.'};
    if(!run.system&&(s.agents||[]).length){run.agents=s.agents;if(run.provider!=='claude')run.extraInstructions+='\n\nHelper roles the user defined (take on the matching role when a task fits it):\n'+s.agents.map(a=>'- '+a.name+': '+a.description+(a.instructions?' Instructions: '+a.instructions.slice(0,800):'')).join('\n')}
    if(!run.system)run.extraInstructions+=await memoryInstructions(run.projectId,cwd,run.pairing??await currentOwner(aqeelos),!eng)
    // what is installed on this computer, so the AI writes scripts in something that runs here
    if(!run.system&&!eng)run.extraInstructions+=await toolsNote();
    // the project's own live preview, so the AI checks its work in the side browser instead of opening files or starting a server
    if(!run.system&&!run.cwd&&!(eng&&(process.env.CBA_ONLINE||run.mode==='plan'))){const pv=previewOf(run.projectId);run.extraInstructions+='\n\nThis project has a live preview at '+pv+' (index.html is the start page; other pages are '+pv+'<path>). To check your work, open that address in the side browser with '+(eng?'computer_browser (action open; a path such as index.html works too)':'browser_open')+', then look, click and type there; the person can see it in Preview. Never open file:// paths, and for plain HTML, CSS and JavaScript do not start a web server. Only apps that need a dev server (npm run dev and the like) need one: start it'+(eng?' in the background with project_run':'')+', then open its localhost address.'}
    {const names=Object.keys(await readSecrets());if(names.length&&!run.system&&!eng)run.extraInstructions+='\n\nSaved secrets you can use as environment variables (their values are hidden from you; never print, log or commit them): '+names.join(', ')+'.'}
    if(run.kind==='task'&&!run.system){run.resultsDir=await resultsDirFor(run.projectId,run.chatId);await makeDir(run.resultsDir,{recursive:true}).catch(()=>{});run.writeDirs=[run.resultsDir];run.extraInstructions+=taskInstructions(run.resultsDir)}
    else if(run.kind==='auto'&&!run.system){run.startedAt=Date.now();run.resultsDir=await resultsDirFor(run.projectId,run.chatId);run.writeDirs=[run.resultsDir];run.extraInstructions+=flexInstructions(await chosenDS(run.projectId,person),run.resultsDir,await library(person).list().catch(()=>[]),!eng)}
    else if(run.kind&&run.kind!=='app'&&!run.system)run.extraInstructions+=kindInstructions(run.kind,await projectDS(run.projectId,person),!eng)
    if(STYLES[s.outputStyle])run.extraInstructions+='\n\nResponse style: '+STYLES[s.outputStyle];if(!run.webAccess)run.extraInstructions+='\n\nDo not access the internet in this session.'
    if(!run.system){const g=store.chat(run.projectId,run.chatId).goal;if(g)run.extraInstructions+='\n\nThis chat has a long-running goal. Keep working toward it and finish each reply with a one-line progress note.\nGoal: '+g}}
   // what the AI reads; has: it already knows the conversation up to its own last reply
   const words=has=>(run.fullPrompt||agentPrompt(chat,run.provider,run.prompt,has))+(run.mentions?.length?'\n\nFiles the user pointed to: '+run.mentions.join(', '):'')+(run.images?.length?'\n\n'+run.images.length+' image'+(run.images.length>1?'s are':' is')+' attached.':'')+(run.attachText||'')
   const options={extraMcp:run.extraMcp,browserMcp:run.webAccess===false?null:browserMcp(run),executable:provider.path,env:acct?.env?acct.env:run.provider==='codex'?accounts.env(provider.profileId):provider.profileId&&claudeAccounts?claudeAccounts.env(provider.profileId):env,cwd,prompt:words(Boolean(session)),threadId:session,sessionId:session,mcpConfig:run.mcpConfig,onSession:id=>{if(!run.cwd)chat.sessions[run.provider]=id}}
   if(!run.system){const sec=await readSecrets();if(Object.keys(sec).length)options.env={...(options.env||process.env),...sec}}
   if(run.pairing)await checkOwner(aqeelos,run.pairing);
   const hookEnv={CBA_PROJECT:store.project(run.projectId)?.name||'',CBA_PROVIDER:run.provider,CBA_PROMPT:run.prompt.slice(0,4000)}
   for(const h of run.hooks.filter(h=>h.event==='run-start')){const r=await fireHook(run,h,cwd,hookEnv);if(r.code!==0)throw Error('A run-start hook stopped this run'+(r.output?': '+r.output.slice(-300):' (exit code '+r.code+').'))}
   if(run.provider==='gemini'){options.gemini=provider.gemini;options.env={...env,...(run.system?{}:await readSecrets())};options.onModels=list=>privateWrite(path.join(root,'data','gemini-models.json'),JSON.stringify(list.slice(0,30).map(m=>({modelId:m.modelId,name:m.name,description:m.description||''})))).catch(()=>{})}
   // a project on this computer: the bridge is open for this run only (closed in finally below)
   if(eng&&!process.env.CBA_ONLINE){if(run.pairing)run.checkOwner=()=>checkOwner(aqeelos,run.pairing);run.wrote=names=>madeOutputs(run,names);run.bridge=bridge.open(run);control.questions(run);run.projectName=store.project(run.projectId)?.name||path.basename(cwd)}
   const go=async()=>{if(run.historyId)await mayStart(store,aqeelos,run,chat);return eng?runEngine(run,{aqeelos,act:run.act,path:cwd,prompt:(run.bridge?(e,p)=>computerPrompt(run.projectName,e,p):(e,p)=>enginePrompt(cwd,e,p))(run.extraInstructions,(run.mode==='plan'?'PLAN MODE: do not change files or run commands that change anything. Look around if needed, then reply with a short numbered plan, the files you would change and any questions. The person approves the plan before you build it.\n\n':'')+options.prompt),session,onSession:id=>{chat.sessions[ENGINE]=(run.agent||'')+'|'+id}}):(run.provider==='codex'?runCodex:run.provider==='gemini'?runGemini:runClaude)(run,options)}
   if(run.stopped)run.engineEnded=true;
   let result=run.stopped?{state:'stopped'}:await go()
   // aqeelOS no longer has the engine chat this one went on in: a new one, told what was said so far
   if(result.state==='gone'){delete chat.sessions[ENGINE];session=null;options.prompt=words(false);result=await go()}
   // another Claude Code process (for example a desktop session) was refreshing the shared sign-in: wait and try once more
   // (other Claude programs on this computer share it, so wait a little longer each time, up to three tries)
   for(const wait of [15,30,60]){if(!(result.state==='failed'&&/refresh OAuth token/i.test(result.error||result.text||'')&&run.state!=='stopped'))break;run.emit({type:'message',text:'Claude was busy refreshing its sign-in. Trying again in '+wait+' seconds…'});await new Promise(r=>setTimeout(r,wait*1000));if(run.state!=='stopped')result=await go()}
   // an output keeps its kind: if a run changed an existing output's kind (say, wrote a deck into a document's folder), its output.json goes back
   if(before){for(const [name,old] of Object.entries(before)){if(!/^outputs\/[a-z0-9-]+\/output\.json$/.test(name))continue;let was,now;try{was=JSON.parse(old).kind;now=JSON.parse(await store.read(run.projectId,name)).kind}catch{continue}if(was&&now&&was!==now){await writeFileAsync(path.join(cwd,name),old);run.emit({type:'tool',name:'Kept '+name.split('/')[1]+' as '+was,detail:'The AI tried to change it to '+now+'; make a new output for that instead.',status:'completed'})}}}
   const actions=run.changes(),recorded=before?await store.serialize(()=>store.record(run.projectId,before,run.versionLabel)):actions.at(-1),changed=managed?[...new Set(actions.flatMap(v=>v.files))]:recorded?.files||[]
   run.versionIds=actions.length?actions.map(v=>v.id):recorded?.id?[recorded.id]:[]
   // runs still going in other chats take these edits as their new starting point, so no change is recorded twice
   const others=changed.length?[...agents.values()].filter(r=>r!==run&&r.projectId===run.projectId&&r.before&&live(r)):[];if(others.length){const now=await store.snapshot(run.projectId);for(const r of others)for(const n of changed){if(n in now)r.before[n]=now[n];else delete r.before[n]}}
   if(changed.length)for(const h of run.hooks.filter(h=>h.event==='files-changed'))await fireHook(run,h,cwd,{...hookEnv,CBA_FILES:changed.join('\n')})
   for(const h of run.hooks.filter(h=>h.event==='run-finished'))await fireHook(run,h,cwd,{...hookEnv,CBA_STATUS:result.state||'',CBA_FILES:changed.join('\n')})
   if(run.resultsDir){run.sorted=await sortResults(run.resultsDir).catch(()=>0);if(await newFilesIn(run.resultsDir,run.startedAt||0))run.savedTo=run.resultsDir}
   run.result=result;run.changed=changed
   await madeOutputs(run,changed)
   if(run.context&&!run.system&&!run.cwd)await store.serialize(async()=>{chat.context??={};chat.context[run.provider]={...run.context,at:Date.now(),compacted:Boolean(run.compacted)};await store.persist()})
   await recordUsage(run)
   const stat=managed?await turnStats(store,run.projectId,actions).catch(()=>null):changed.length?await store.snapshot(run.projectId).then(now=>lineStat(before,now,changed.filter(n=>!Buffer.isBuffer(before[n])&&!Buffer.isBuffer(now[n])))).catch(()=>null):null
   const commands=run.events.filter(e=>e.type==='command').map(e=>({command:e.command.slice(0,300),status:e.status}))
   {const parentId=!run.system&&chat.parent;const parent=parentId&&store.project(run.projectId).chats.find(c=>c.id===parentId);if(parent&&!run.silent&&(result.state==='complete'||result.state==='failed'))parent.messages.push({role:'note',text:(result.state==='complete'?'Side chat finished: ':'Side chat stopped: ')+(chat.title||'Chat')+(result.text?' · '+shorten(result.text,240):''),link:{projectId:run.projectId,chatId:run.chatId},time:Date.now()})}
   if(!run.silent)await store.serialize(async()=>{if(chat.inflight===run.turnId)delete chat.inflight;
    if(chat.after?.length&&(!run.thenId||!run.engineEnded)&&(run.stopped||result.state!=='complete'))chat.afterPaused=result.state==='stopped'?'Stopped':'Last turn failed';
    for(const reason of new Set(run.events.filter(e=>e.type==='approval'&&e.reason&&e.reason!=='declined'&&e.reason!=='stopped').map(e=>e.reason)))
     chat.messages.push({role:'note',reason,text:approvalReasons[reason],time:Date.now()});
    chat.messages.push(result.text||result.state==='complete'||result.state==='stopped'?{role:'assistant',turnId:run.turnId,agent:true,text:result.text||(result.state==='stopped'?'Stopped.':'Done.'),provider:run.provider,account:run.account,switched:run.switched,model:run.model||'default',effort:run.effort||'',mode:run.mode||'ask',...(run.team?{team:run.team}:{}),...(run.nextEvent?{next:{recap:run.nextEvent.recap,actions:run.nextEvent.actions}}:{}),...(run.outputs?.size?{outputs:[...run.outputs]}:{}),...(run.savedTo?{savedTo:run.savedTo}:{}),...(run.chapters?.length?{chapters:run.chapters}:{}),...((s=>s.length?{sources:s}:{})(sourcesOf(run))),files:changed,took:Date.now()-run.startedAt,...((s=>s.length?{steps:s}:{})(keptSteps(run.events))),...(stat?{stat}:{}),versionId:recorded?.id||null,versionIds:run.versionIds,usage:run.usage?.calls?{model:run.actualModel||run.model||'default',input:run.usage.input+run.usage.cacheWrite,cached:run.usage.cachedInput,output:run.usage.output,reasoning:run.usage.reasoning}:null,commands,state:result.state,billing:typeof result.cost==='number'?'CLI estimate: $'+result.cost.toFixed(4)+'; actual billing is not confirmed.':null,time:Date.now()}:{role:'error',turnId:run.turnId,state:result.state,versionId:recorded?.id||null,versionIds:run.versionIds,files:changed,text:result.error||'The agent stopped before finishing.',time:Date.now()});settleAnswers(chat,result.state==='complete');await store.persist()})
   run.state=result.state==='complete'?'complete':result.state==='stopped'?'stopped':'failed';run.error=result.state==='failed'?result.error:null
  }catch(e){run.error=e.message;run.emit({type:'error',text:e.message});if(!run.silent)await store.serialize(async()=>{const c=store.chat(run.projectId,run.chatId);settleAnswers(c,false);if(c.inflight===run.turnId)delete c.inflight;if(c.after?.length)c.afterPaused=run.stopped?'Stopped':'Last turn failed';c.messages.push({role:'error',turnId:run.turnId,versionIds:run.changes().map(v=>v.id),text:e.message,time:Date.now()});await store.persist()}).catch(()=>{run.warning='The last reply could not be saved.'});run.state='failed'}
  finally{if(run.bridge)bridge.close(run.bridge);run.finishedAt=Date.now();run.done?.()}
  if(run.provider===ENGINE&&!process.env.CBA_ONLINE&&!run.silent)await control.finish(run,startAfter).catch(e=>run.emit({type:'error',text:e.message}))
  if(run.then&&run.state!=='stopped'){try{startAgent(run.then)}catch(e){await store.serialize(async()=>{store.chat(run.projectId,run.chatId).messages.push({role:'error',text:'Your message was not sent: '+e.message,time:Date.now()});await store.persist()})}}
  if(run.queue?.length&&run.state==='complete'&&!run.silent){try{startAgent({projectId:run.projectId,chatId:run.chatId,provider:run.provider,model:run.model,effort:run.effort,mode:run.mode,agent:run.agent,attached:run.attached,act:aqeelos?.freshAct(run.act)||run.act,prompt:run.queue.join('\n\n')})}catch(e){run.emit({type:'error',text:'Queued message not sent: '+e.message})}}
  return run}
 // CLI sessions from the default Claude and Codex homes, minus sessions this app's chats already use
 async function cliSessions(p){const exclude=new Set(p.chats.flatMap(c=>Object.values(c.sessions||{})));return listSessions(await store.folder(p.id),{claudeHome:process.env.CLAUDE_CONFIG_DIR||path.join(os.homedir(),'.claude'),codexHome:process.env.CODEX_HOME||path.join(os.homedir(),'.codex'),exclude})}
 // a hook appears in the run timeline like a tool call
 async function fireHook(run,h,cwd,hookEnv){const ev=run.emit({type:'tool',name:'Hook · '+h.event,detail:diagnostic(h.command).slice(0,300),status:'running'});const r=await runHook(h,{cwd,env:{...env,...hookEnv,CBA_EVENT:h.event}});run.update(ev,{status:r.code===0?'completed':'failed',detail:(diagnostic(h.command)+(r.output?'\n'+r.output:'')).slice(0,1200)});return r}
 // Scheduled prompts open a new chat and run without anyone watching, so only Plan only or Auto-edit are allowed.
 const scheduleFile=path.join(root,'data','schedules-state.json');const readScheduleState=async()=>{try{return JSON.parse(await readFile(scheduleFile,'utf8'))}catch{return {}}};
 async function startScheduled(s){const pairing=await currentOwner(aqeelos);if(!process.env.CBA_ONLINE)ownProject(store.project(s.projectId),pairing);if(s.provider===ENGINE)throw Error('Scheduled runs use Claude Code, Codex or Gemini CLI. aqeelOS models need a signed-in person.');if(busy(s.projectId))throw Error('The project was busy, so this run was skipped.');const ch=await store.serialize(async()=>{const c=await store.createChat(s.projectId);c.title='⏱ '+redact(s.name);c.scheduled=s.id;await store.persist();return c});
  await addUserMessage({projectId:s.projectId,chatId:ch.id,prompt:s.prompt,mode:s.mode});startAgent({by:s.by,pairing,projectId:s.projectId,chatId:ch.id,provider:s.provider,model:s.model,effort:s.effort,mode:s.mode,prompt:s.prompt});return ch.id}
 const scheduler=new Scheduler({readSettings:async()=>{
  const settings=await readSettings(),owner=await currentOwner(aqeelos);
  return {schedules:(settings.schedules||[]).filter(s=>store.state.projects.some(p=>p.id===s.projectId&&(process.env.CBA_ONLINE||visibleTo(p,owner))))}},readState:readScheduleState,writeState:st=>privateWrite(scheduleFile,JSON.stringify(st,null,2)),start:startScheduled});scheduler.begin()
 // Append-only usage log (data/usage.jsonl): one line per run, attributed to provider, model and account.
 async function recordUsage(run){const u=run.usage;if(!u||!u.calls)return;const own=run.provider===ENGINE?0:1;// an engine run already counts in the engine's own usage (its chat is the person's): listed, not counted twice
  if(aqeelos&&!run.system)void aqeelos.reportUsage({agent:run.agent||'',projectId:run.projectId,projectName:store.project(run.projectId)?.name||'',provider:run.provider,model:run.actualModel||run.model||'default',input:(u.input||0)*own,output:(u.output||0)*own,cachedInput:(u.cachedInput||0)*own,state:run.result?.state||''},run.pairing).catch(()=>{});const line={time:Date.now(),provider:run.provider,model:run.actualModel||run.model||'default',requestedModel:run.model||'default',effort:run.effort||'',account:run.account||'',projectId:run.projectId,chatId:run.chatId,input:u.input,cachedInput:u.cachedInput,cacheWrite:u.cacheWrite,output:u.output,reasoning:u.reasoning,calls:u.calls,reportedCost:u.reportedCost??null,state:run.result?.state};
  try{await appendFile(path.join(root,'data','usage.jsonl'),JSON.stringify(line)+'\n',{mode:0o600})}catch{}
  if(run.rateLimits){const view=limitView(run.provider,run.account,run.rateLimits);await usage.saveLimit(run.provider+':'+(run.account||'default'),view,run.pairing).catch(()=>{});run.warning=await limitWarning(view).catch(()=>null)}}
 // one notice per window and threshold (80%, 95%), remembered in data/limits-warned.json
 async function limitWarning(view){const file=path.join(root,'data','limits-warned.json');let seen={};try{seen=JSON.parse(await readFile(file,'utf8'))}catch{}let out=null;const now=Date.now();
  for(const w of view.windows){if(typeof w.usedPercent!=='number')continue;const level=w.usedPercent>=95?95:w.usedPercent>=80?80:0;if(!level)continue;const key=[view.provider,view.account,w.label,w.resetsAt||'',level].join('|');if(seen[key])continue;seen[key]=now;
   const when=w.resetsAt?new Date(w.resetsAt).toLocaleString([],{weekday:'short',hour:'2-digit',minute:'2-digit'}):'';out=label(view.provider)+' ('+view.account+') has used '+w.usedPercent+'% of its '+w.label+' limit'+(when?'; it resets '+when:'')+'.'}
  for(const [k,t] of Object.entries(seen))if(now-t>14*864e5)delete seen[k];if(out)await privateWrite(file,JSON.stringify(seen));return out}
 // one shape for both providers: windows [{label, usedPercent, resetsAt (ms)}]
 function limitView(provider,account,raw){const windows=[];
  if(provider==='claude'){for(const [k,w] of Object.entries(raw.unifiedWindows||{}))windows.push({label:k==='five_hour'?'5-hour':k==='seven_day'?'Weekly':k.replace(/_/g,' '),usedPercent:Math.round((w.utilization||0)*100),resetsAt:w.resetsAt?w.resetsAt*1000:null})}
  else{const b=raw.rateLimitsByLimitId?.codex||raw;for(const [k,w] of [['primary',b.primary],['secondary',b.secondary]])if(w)windows.push({label:w.windowDurationMins>=10000?'Weekly':w.windowDurationMins?Math.round(w.windowDurationMins/60)+'-hour':k,usedPercent:Math.round(w.usedPercent||0),resetsAt:w.resetsAt?w.resetsAt*1000:null});if(b.credits?.balance)windows.push({label:'Credits',balance:b.credits.balance})}
  return {provider,account:account||'default',windows}}
 const multi=createMulti({store,startAgent:job=>startAgent(job),canStart:n=>[...agents.values()].filter(live).length+n<=4,root})
 const {readSettings,editSettings}=preferences(store,dataDir);
 async function instructionsFor(cwd,s){let out='';if(s.instructions?.trim())out+='\n\nThe user\'s standing instructions for every project:\n'+s.instructions.trim().slice(0,8000);
  for(const f of ['AGENTS.md','CLAUDE.md']){try{const t=await readFile(path.join(cwd,f),'utf8');if(t.trim()){out+='\n\nProject instructions from '+f+':\n'+t.trim().slice(0,20000);break}}catch{}}return out}
 // aqeelOS sends this computer only browser jobs (an agent's computer_browser); agents never work on Code projects
 // (one-way since 25 Oct 2026: a Code run uses agents through aqeelos_ask, an agent never changes a project)
 // and the code bridge's calls of a run on aqeelOS models that this computer started itself (bridge.mjs refuses others)
 // and, since 28 Dec 2026, the person's own page in another browser (from-browser.mjs)
 // Stable over a restart of this build, including a development copy without a release version.
 const helperId=aqeelos?.version?.()||revision(await readFile(new URL(import.meta.url))).slice(0,20);
 const fromBrowser=createFromBrowser({root,store,agents,aqeelos,appUrl,token,helperId});if(initial)await fromBrowser.prepare(initial);
 if(aqeelos&&!process.env.NODE_TEST_CONTEXT){const persist=store.persist;store.persist=async function(){await persist.call(this);fromBrowser.changed()};fromBrowser.changed(12000)}
 aqeelos?.serve({helperId,back:()=>fromBrowser.changed(500),work:async job=>{if(job.kind==='browser')return browserJob(job);if(job.kind==='bridge')return bridge.job(job);if(job.kind==='api')return fromBrowser.job(job);if(job.kind==='sync'){fromBrowser.changed(100);return {state:'done'}}throw Error('Agents cannot work on Code projects. Ask in Code instead.')}});
 aqeelos?.autoUpdate(()=>[...agents.values()].some(live)||[...commands.values()].some(j=>j.state==='running')||[...dev.servers.values()].some(s=>s.state==='running')||terminals.busy());
 // tell aqeelOS what this computer's Code has connected (shown under Connected apps › Code)
 {const tellAqeelos=async()=>{try{let github=[];const gh=await locate('gh',findExecutable).catch(()=>null);if(gh){const r=await tool(gh,['auth','status','--hostname','github.com'],{env,timeout:20000}).catch(()=>null);if(r)github=parseAccounts(r.stdout+'\n'+r.stderr)}
   const s=await readSettings();await aqeelos?.report({github,mcp:(s.mcpServers||[]).filter(m=>m.enabled!==false).map(m=>m.name)})}catch{}};
  if(!process.env.NODE_TEST_CONTEXT){setTimeout(tellAqeelos,90000).unref?.();setInterval(tellAqeelos,1800000).unref?.()}}
 // secrets (passwords, keys) you send from the composer: kept on this computer only (data/secrets.json, owner-only);
 // every run gets them as environment variables and the AI is told their names, never their values
 // new projects live where you can find them: Documents\aqeelOS Code\<name> (a number is added if that folder is in use)
 // online: Code's own area on the AI box; it never sees or uses anything outside it
 const AREA=path.join(homedir(),'code-projects');
 const accessOf=(p,w)=>!w?'owner':p.owner?(p.owner===w.uid?'owner':p.shares?.[w.uid]||null):(w.admin?'owner':null);
 const inArea=p=>{const r=path.resolve(String(p||''));return r===AREA||r.startsWith(AREA+path.sep)};
 const placeFor=async name=>{const base=process.env.CBA_ONLINE?path.join(homedir(),'code-projects'):path.join(homedir(),'Documents','aqeelOS Code');const clean=String(name).replace(/[<>:"/\\|?*\x00-\x1f]/g,'').replace(/[. ]+$/,'').trim().slice(0,60)||'Project';
  for(let i=1;i<200;i++){const p=path.join(base,i===1?clean:clean+' '+i);try{const e=await readdir(p);if(!e.length&&!store.state.projects.some(x=>x.path===p))return p}catch{return p}}return path.join(base,clean+' '+Date.now())};
 // team folders (team.mjs): share a project with team members through aqeelOS, then push and pull
 const team=createTeam({store,aqeelos,gitPath:()=>locate('git',findExecutable).catch(()=>null),env,busy:id=>busy(id),placeFor});
 // an aqeelOS agent browsing on this computer (computer_browser): the same guarded browser and rules as the coding AI
 const browserChecks=new Map();
 async function browserJob(j){
  const browser=side,owner=await currentOwner(aqeelos);
  const run=j.bridge&&[...agents.values()].find(r=>r.bridge===j.bridge);
  if(j.bridge&&!run)return {state:'failed',text:'The Code run ended.'};
  const chatId=run?.chatId||j.chatId||'chat';
  const alive=()=>browser===side&&!browser.retired&&owner===(aqeelos.pairing?.()??owner)&&(!run||live(run)&&!run.stopped&&!run.actionSignal?.aborted);
  const check=()=>{if(!alive())throw Error(run?.stopped?'Stopped.':'The chat ended or access changed.')};
  browserChecks.set(j.id,{check,verify:j.verify?()=>stillWanted(aqeelos,{job:j.id,owner,alive,stop:run?.actionSignal}):null});
  const call=async(route,body)=>{
   requireOwner(owner,await currentOwner(aqeelos));check();
   const r=await fetch(appUrl()+'/api/workspace/browser/'+route,{method:'POST',headers:{'content-type':'application/json','x-local-token':token,origin:appUrl()},body:JSON.stringify({...(body||{}),by:'ai',chatId,browserJob:j.id,...(run?{run:run.id,projectId:run.projectId}:{})})});const d=await r.json().catch(()=>({}));if(!r.ok)throw Error(d.error||'The browser did not answer.');return d};
  const page=s=>'Page: '+(s.title||'(untitled)')+'\nURL: '+(s.url||'');
  try{if(browser.state!=='running')await call('start');let text;
   if(j.action==='open'){const s=await call('navigate',{url:projectPage(j.url,run&&previewOf(run.projectId))});text=page(s)+(s.note?'\n'+s.note:'')+'\nIt is in Preview. The person may need to press Show.'}
   else if(j.action==='snapshot'){const s=await call('snapshot');text=page(s)+'\n\nInteractive elements (ref | role | name):\n'+((s.elements||[]).join('\n')||'(none visible)')}
   else if(j.action==='click')text='Clicked.\n'+page(await call('click',{ref:j.ref}));
   else if(j.action==='type'){let s=await call('type',{ref:j.ref,text:j.text||''});if(j.submit)try{s=await call('key',{key:'Enter'})}catch(e){return {state:'failed',typed:true,text:'Typed. Submit was not confirmed. '+e.message}}text='Typed.\n'+page(s)}
   else if(j.action==='press')text='Pressed '+j.key+'.\n'+page(await call('key',{key:j.key}));
   else if(j.action==='read'){const t=await call('text');text=page(t)+'\n\n'+(t.text||'')}
   else if(j.action==='back')text=page(await call('back',{}));
   else throw Error('Unknown browser action.');return {state:'complete',text}}catch(e){return {state:'failed',text:e.message}}finally{browserChecks.delete(j.id)}}
 // where a task's results go: the chat's own choice, or Downloads\<project> on this computer (<project>\Downloads online)
 async function resultsDirFor(projectId,chatId){const c=chatId?store.chat(projectId,chatId):null;if(c?.resultsDir)return c.resultsDir;const p=store.project(projectId);const clean=String(p?.name||'Project').replace(/[<>:"/\\|?*\x00-\x1f]/g,'').replace(/[. ]+$/,'').trim().slice(0,60)||'Project';
  return process.env.CBA_ONLINE?path.join(await store.folder(projectId),'Downloads'):path.join(homedir(),'Downloads',clean)}
 // files left loose in the results folder go into their type's subfolder
 // did this run save anything into the folder (so the reply can offer Show folder)?
 async function newFilesIn(dir,since){const walk=async(d,depth)=>{for(const e of await readdir(d,{withFileTypes:true}).catch(()=>[])){const p=path.join(d,e.name);if(e.isDirectory()){if(depth<3&&await walk(p,depth+1))return true}else{try{if((await stat(p)).mtimeMs>=since-2000)return true}catch{}}}return false};return walk(dir,0)}
 // which script tools this computer has (checked every 10 minutes): Node.js always; Python only if it really runs
 let toolsSeen={at:0,text:''};
 async function toolsNote(){if(Date.now()-toolsSeen.at<600000)return toolsSeen.text;const {execFile}=await import('node:child_process');
  const runs=(exe,args)=>new Promise(r=>execFile(exe,args,{timeout:6000,windowsHide:true},(e,out,err)=>r(!e&&/\d+\.\d+/.test(String(out)+String(err))?String(out||err).trim().split('\n')[0]:'')));
  const py=await runs('python',['--version'])||await runs('python3',['--version'])||(process.platform==='win32'?await runs('py',['--version']):'');
  toolsSeen={at:Date.now(),text:'\n\nOn this computer: Node.js '+process.version+' is installed'+(py?'; '+py+' too':'; Python is NOT installed (the python command only opens the Microsoft Store), so write any scripts in Node.js, never Python')+'.'};return toolsSeen.text}
 async function sortResults(dir){const {rename}=await import('node:fs/promises');let n=0;for(const e of await readdir(dir,{withFileTypes:true}).catch(()=>[])){if(!e.isFile()||e.name.startsWith('.'))continue;const t=(RESULT_TYPES.find(([,re])=>re.test(e.name))||['Other'])[0];
   await makeDir(path.join(dir,t),{recursive:true});let to=path.join(dir,t,e.name),i=2;while(await access(to).then(()=>true,()=>false)){const x=path.extname(e.name);to=path.join(dir,t,path.basename(e.name,x)+'-'+i+++x)}await rename(path.join(dir,e.name),to);n++}return n}
 const SECRETS=path.join(root,'data','secrets.json');
 const readSecrets=async()=>{try{return JSON.parse(await readFile(SECRETS,'utf8'))}catch{return {}}};
 function startAgent(job){return launch(reserve(job))}
 function reserve(job){if(!PROVIDERS.includes(job.provider)&&job.provider!==ENGINE)throw Error('Choose a connected provider.');if(job.provider===ENGINE&&(job.cwd||job.system||job.compact))throw Error('This runs on a Claude or ChatGPT model only.');if(job.provider===ENGINE&&!process.env.CBA_ONLINE&&!aqeelos)throw Error('Connect this app to aqeelOS first to use its models.');
  // Plan only on the engine (25 Oct 2026): aqeelOS runs the turn in a read-only copy of the project (engine.mjs)
  if(reserved.size+[...agents.values()].filter(live).length>=4)throw busyError('Four AI runs are already working. Wait for one to finish.')
  const run=new AgentRun(job);reserved.add(run);return run}
 function launch(run){reserved.delete(run);run.moved=()=>fromBrowser.changed(300);run.finished=new Promise(r=>run.done=r);agents.set(run.id,run);void runAgent(run);return run}
 function appendUser(chat,data){data.turnId=randomUUID();chat.messages.push({role:'user',turnId:data.turnId,...(data.sendId?{sendId:data.sendId}:{}),text:data.prompt,time:Date.now(),...(data.by?{by:data.by}:{}),...(data.mode&&data.mode!=='single'?{mode:data.mode}:{}),...(Array.isArray(data.attachments)&&data.attachments.length?{attachments:data.attachments.map(a=>({id:a.id,name:a.name,...(Number.isSafeInteger(a.size)&&a.size>0&&a.size<=8388608?{size:a.size}:{})}))}:{})});if(chat.title==='New chat')chat.title=titleOf(data.prompt);}
 function repeated(projectId,sendId,owner){
  if(!sendId)return;
  const saved=delivered(store,owner,projectId,sendId);if(saved)return {view:()=>saved};
  for(const c of store.project(projectId).chats){
   const r=receipt(c,sendId);
   if(r)return {view:()=>({...r,...agents.get(r.id)?.view(),repeated:true})}}
 }
 async function admit(c,data,job,queued=false){
  await mayStart(store,aqeelos,job,c);
  const {projectId,chatId}=job,p=store.project(projectId);
  if(!queued&&(starting.has(c)||c.after?.length&&!c.afterPaused))throw busyError('Wait for the queued message to start.');
  checkParallel(projectId,chatId);
  const draft={title:c.title,messages:[...c.messages]},projectPatch=job.pairing?{pairing:job.pairing}:{};
  appendUser(draft,data);if(queued){draft.messages.at(-1).afterKey=data.sendId;draft.after=c.after.slice(1);draft.afterPaused=draft.after.length&&data.hold||''}
  if(data.parentChatId!==chatId&&p.chats.some(x=>x.id===data.parentChatId))draft.parent=data.parentChatId;
  if(data.kind!==undefined){draft.kind=data.kind;if(data.kind!=='app'&&!p.kind)projectPatch.kind=data.kind}
  const {sendId,turnId}=data;Object.assign(job,{sendId,turnId,kind:draft.kind||c.kind||'auto'});
  const cx=c.context?.[job.provider],compact=job.provider!==ENGINE&&job.provider!=='gemini'&&c.sessions?.[job.provider]&&cx?.window&&cx.used/cx.window>=AUTO_COMPACT;
  const run=reserve(compact?{projectId,chatId,turnId,sendId,provider:job.provider,model:job.model,effort:'',mode:'plan',compact:job.provider==='codex',silent:true,prompt:'/compact',fullPrompt:'/compact',then:job}:job);
  const {id,provider,model,effort,startedAt}=run;
  draft.receipts=[...(c.receipts||[]),{sendId,turnId,id,projectId,provider,model,effort,startedAt,by:job.by}];draft.inflight=turnId;
  try{if(data.waitingId)await fromBrowser.startWaiting(job.pairing,data.waitingId,sendId);await saveChat(store,c,draft,projectPatch)}catch(e){
   reserved.delete(run);
   // Still inside admission. Remove only this send's untouched provisional chat.
   if(e.code==='cancelled'&&c.createdFor===sendId&&!c.messages.length&&c.title==='New chat'&&
      Object.keys(c).every(k=>['id','title','messages','createdFor'].includes(k))){
    const i=p.chats.indexOf(c);if(i>=0){p.chats.splice(i,1);try{await store.persist()}catch(err){p.chats.splice(i,0,c);throw err}}}
   throw e}
  if(compact)run.emit({type:'message',text:'The conversation is '+Math.round(cx.used/cx.window*100)+'% of the context window, so it is being compacted before your message is sent.'});
  return launch(run)}
 async function addUserMessage(data){const chat=store.chat(data.projectId,data.chatId);await store.serialize(async()=>{appendUser(chat,data);await store.persist()});return chat}
 // images saved by /upload, referenced by id only
 async function resolveImages(list,owner){if(!Array.isArray(list))return [];if(list.length>6)throw Error('Attach up to 6 files.');const out=[];for(const a of list){if(/^[0-9a-f-]{36}\.(pptx|docx|xlsx|xls|pdf|txt|md|csv|tsv|json|xml|yaml|yml|toml|ini|log|html|css|js|mjs|cjs|ts|tsx|jsx|py|rb|go|rs|java|kt|swift|c|h|cpp|cs|php|sh|ps1|sql|vue|svelte)$/.test(a?.id||''))continue;if(!/^[0-9a-f-]{36}\.(png|jpg|webp|gif)$/.test(a?.id||''))throw Error('Unknown attachment.');const p=path.join(personDir(dataDir,owner),'uploads',a.id);try{await access(p)}catch{throw Error('An attachment is missing. Attach it again.')}out.push({path:p,type:{png:'image/png',jpg:'image/jpeg',webp:'image/webp',gif:'image/gif'}[a.id.split('.').pop()]})}return out}
 // @path mentions that match real project files
 // text files are put in the prompt (up to 300 KB in all); PDFs and the rest are given as paths the AI can read
 async function resolveDocs(list,owner){if(!Array.isArray(list))return {text:'',paths:[]};let text='',budget=300000;const paths=[];for(const a of list){const m=/^[0-9a-f-]{36}\.(pptx|docx|xlsx|xls|pdf|txt|md|csv|tsv|json|xml|yaml|yml|toml|ini|log|html|css|js|mjs|cjs|ts|tsx|jsx|py|rb|go|rs|java|kt|swift|c|h|cpp|cs|php|sh|ps1|sql|vue|svelte)$/.exec(a?.id||'');if(!m)continue;const p=path.join(personDir(dataDir,owner),'uploads',a.id),name=String(a.name||a.id).slice(0,80);
  if(m[1]==='pptx'||m[1]==='docx'){let t='';try{t=await officeText(await readFile(p),m[1])}catch{}if(t&&t.length<=budget){budget-=t.length;text+='\n\nText of the attached '+(m[1]==='pptx'?'PowerPoint deck':'Word document')+' '+name+(m[1]==='pptx'?' (slide by slide, with speaker notes; images and layout are not included)':' (headings kept as Markdown)')+':\n````text\n'+t+'\n````'}}
  else if(m[1]==='xlsx'||m[1]==='xls'){let t='';try{const X=await import('xlsx');const wb=X.read(await readFile(p),{type:'buffer'});for(const n of wb.SheetNames.slice(0,8)){const csv=X.utils.sheet_to_csv(wb.Sheets[n],{blankrows:false}).split('\n').slice(0,3000).join('\n');t+='\n--- Sheet: '+n+' ---\n'+csv}}catch{}
   if(t&&t.length<=budget){budget-=t.length;text+='\n\nThe attached spreadsheet '+name+' as CSV (one block per sheet, up to 3,000 rows each):\n````csv'+t+'\n````'}}
  else if(m[1]!=='pdf'){let body='';try{body=await readFile(p,'utf8')}catch{throw Error('An attachment is missing. Attach it again.')}if(body.length<=budget){budget-=body.length;text+='\n\nAttached file '+name+':\n````'+m[1]+'\n'+body+'\n````';continue}}
  else{let t='';try{t=pdfText(await readFile(p))}catch{}if(readable(t)&&t.length<=budget){budget-=t.length;text+='\n\nText extracted from the attached PDF '+name+' (layout and images are not included; the file itself is listed below):\n````text\n'+t+'\n````'}}
  try{await access(p)}catch{throw Error('An attachment is missing. Attach it again.')}paths.push({name,path:p})}
  if(paths.length)text+='\n\nAttached file'+(paths.length>1?'s are':' is')+' saved outside the project folder; you may read '+(paths.length>1?'them':'it')+' (read-only) with your file tools or a command: '+paths.map(x=>x.name+' ('+x.path+')').join(', ');return {text,paths}}
 async function resolveMentions(projectId,prompt){const names=mentionNames(prompt);if(!names.length)return [];const files=new Set(await store.listFiles(projectId));return names.filter(n=>files.has(n))}
 // A stopped, failed or interrupted queue needs a fresh explicit Resume. Never persist an account credential.
 const starting=new Set();
 async function afterRequest(data,user){
  if(process.env.CBA_ONLINE||!aqeelos)throw Error('Queue messages on your paired computer.');
  const {projectId,chatId}=data,c=store.chat(projectId,chatId);
  if(!user)throw Error('Reconnect this computer first.');
  if(data.resume){if(!c.afterPaused||c.after?.[0]?.key!==data.resume)throw Error('This message is no longer paused.');
   await startAfter(projectId,c,data.resume);return queueView(c,agents)}
  const again=key=>c.after?.some(q=>q.key===key)||c.cancelledAfter?.includes(key)||c.steering?.key===key||c.messages.some(m=>m.afterKey===key||m.sendId===key)||repeated(projectId,key,user);
  const replay=key=>({...queueView(c,agents),sendId:key,repeated:true});
  if(data.after){
   const q=data.after,key=q.sendId??q.key;
   if(key!==undefined){if(q.key!==undefined&&q.key!==key)throw Error('Message ids do not match.');q.key=requestId(key);if(again(key))return replay(key)}}
  if(data.after){
   checkPrompt(data.after);await checkOsModel(aqeelos,data.after);checkModel(data.after)}
  return store.serialize(async()=>{
   await checkOwner(aqeelos,user);
   const list=[...(c.after||[])],patch={};
   if(data.cancelAfter||data.editAfter){
    const key=data.cancelAfter||data.editAfter,i=list.findIndex(q=>q.key===key);if(i<0)throw Error('This message is no longer queued.');
    requireOwner(list[i].user,user);
    if(!i&&starting.has(c)||[...agents.values()].some(r=>r.chatId===chatId&&r.thenId===key&&live(r)))throw Error('This message is already starting.');
    if(data.editAfter){checkPrompt(data);
     if(/\[hidden(?: key)?\]/.test(data.prompt))throw Error('Part of this is hidden. Show the original message before editing.');
     list[i]={...list[i],...context(store.project(projectId),c),prompt:data.prompt}}
    else{patch.cancelledAfter=[...(c.cancelledAfter||[]),key];list.splice(i,1)}}
   else{
    const q=data.after,run=agents.get(data.id);
    if(typeof q.key!=='string'||!/^[\w-]{1,64}$/.test(q.key)||q.provider!==ENGINE||!MODES.includes(q.mode)||q.agent&&!/^[\w-]{1,64}$/.test(q.agent))throw Error('Choose an aqeelOS model and permissions.');
    if(again(q.key))return replay(q.key);
    if(!run||run.provider!==ENGINE||run.chatId!==chatId||run.projectId!==projectId||!live(run)||run.stopped||run.silent||run.automaticFix)throw Error('This turn finished. Send the message again.');
    if(list.length>=20)throw Error('Finish or cancel a queued message first.');
    requireOwner(run.pairing,user);
    const attachments=(Array.isArray(q.attachments)?q.attachments:[]).map(a=>({id:String(a.id||''),name:String(a.name||'').slice(0,100),size:a.size}));
    await resolveImages(attachments,user);
    if(run.stopped||!live(run))throw Error('This turn finished. Send the message again.');
    const here=context(store.project(projectId),c);
    await mayStart(store,aqeelos,{...here,historyId:q.historyId??data.historyId??here.historyId,pairing:user,sendId:q.key},c);
    list.push({...here,key:q.key,sendId:q.key,prompt:q.prompt,provider:ENGINE,mode:q.mode,model:q.model||'',effort:q.effort||'',agent:q.agent||'',agents:(Array.isArray(q.agents)?q.agents:[]).map(String).filter(a=>/^[\w-]{1,64}$/.test(a)).slice(0,6),attachments,user})
   }
   await saveChat(store,c,{...patch,after:list,afterPaused:list.length?c.afterPaused:''});return {...queueView(c,agents),sendId:data.after?.key}})}
 async function startAfter(projectId,c,resume){
  if(starting.has(c))throw Error('This queue is already starting.');starting.add(c);
  const q=c.after?.[0],chatId=c.id;
  try{
   if(!q||resume&&resume!==q.key||c.afterPaused&&!resume)return;
   await mayStart(store,aqeelos,{...q,pairing:q.user},c);
   await checkOsModel(aqeelos,q,'');
   const images=await resolveImages(q.attachments,q.user),docs=await resolveDocs(q.attachments,q.user),mentions=await resolveMentions(projectId,q.prompt);
   await store.serialize(async()=>{
    if(store.chat(projectId,chatId)!==c||c.after?.[0]!==q||c.afterPaused&&!resume)return;
    await admit(c,{...q,sendId:q.key},{pairing:q.user,historyId:q.historyId,projectId,chatId,prompt:q.prompt,provider:ENGINE,model:q.model,effort:q.effort,mode:q.mode,agent:q.agent,attached:q.agents,act:'',images,attachText:docs.text,addDirs:docs.paths.length?[path.dirname(docs.paths[0].path)]:[],mentions},true)
   })}
  catch(e){
   const offline=e.code==='catalog_offline',reason=offline?'Could not reach the Models list. Trying again in 30 seconds.':e.message;
   if(c.after?.[0]===q&&q)await store.serialize(()=>saveChat(store,c,{afterPaused:reason}));
   if(offline&&q)setTimeout(()=>{if(c.after?.[0]?.key===q.key&&c.afterPaused===reason)void startAfter(projectId,c,q.key).catch(()=>{})},30000).unref?.();
   if(resume)throw e}
  finally{starting.delete(c);fromBrowser.changed(300)}}
 const checkPrompt=data=>{if(typeof data.prompt!=='string'||!data.prompt.trim()||data.prompt.length>12000)throw Error('Enter a request up to 12,000 characters.')}
 const checkModel=data=>{if(data.model&&!modelIdOk(data.model))throw Error('Invalid model name.');if(data.effort&&!EFFORTS[data.provider]?.includes(data.effort))throw Error('Invalid effort level.')}
  const gitOptions=async id=>({store,projectId:id,git:await locate('git',findExecutable),gh:await locate('gh',findExecutable),env,cwd:await store.folder(id),account:store.project(id).settings?.github});
 const control=controls({store,agents,aqeelos,live,checkPrompt,startAfter});
 const fixer=createFixer({store,aqeelos,pairedIdentity,busy,gitOptions,sendTurn,checkModel});
 setInterval(fixer.tick,180000).unref?.();
 async function sendTurn(data,{by,act='',fix,guard,allowEdit,owner}={}){
   owner??=await currentOwner(aqeelos);
   checkPrompt(data);data.sendId=requestId(data.sendId);
   if(owner)ownProject(store.state.projects.find(p=>p.id===data.projectId),owner);
   const first=repeated(data.projectId,data.sendId,owner);if(first)return first;
   const p=store.project(data.projectId),targetChat=p.chats.find(x=>x.id===data.chatId);
   const target={projectId:p.id,chatId:data.chatId,historyId:data.historyId??targetChat?.historyId??data.chatId,pairing:owner,sendId:data.sendId};
   await mayStart(store,aqeelos,target,targetChat);
   const agent=/^[\w-]{1,64}$/.test(data.agent||'')?data.agent:data.agent===''?'':store.project(data.projectId)?.settings?.agent||'';
   if(data.osOnly||owner){
    if(data.provider!==ENGINE||data.model&&!data.model.includes('::'))throw Error(managedHint);
    if(fix||data.waitingId||!aqeelos?.checksModelAtRun?.())await checkOsModel(aqeelos,{...data,agent},act)}
   checkModel(data);
   if(data.mode&&!MODES.includes(data.mode))throw Error('Unknown permission mode.')
   const images=await resolveImages(data.attachments,owner),docs=await resolveDocs(data.attachments,owner)
   if(data.kind!==undefined&&!KINDS.includes(data.kind))throw Error('Unknown kind.');
   if(fix)await guard();
   const job={by,...target,...(fix?{automaticFix:true,allowEdit}:{}),kind:store.chat(data.projectId,data.chatId).kind||'auto',startedAt:Date.now(),projectId:data.projectId,chatId:data.chatId,provider:data.provider,model:data.model||'',effort:data.effort||'',mode:data.mode||'ask',prompt:data.prompt,images,attachText:docs.text,addDirs:docs.paths.length?[path.dirname(docs.paths[0].path)]:[],mentions:await resolveMentions(data.projectId,data.prompt),act:act,agent,attached:(Array.isArray(data.agents)?data.agents:[]).map(String).filter(a=>/^[\w-]{1,64}$/.test(a)).slice(0,6)}
   return store.serialize(async()=>{
    const replay=repeated(data.projectId,data.sendId,owner);if(replay)return replay;
    if(targetChat.steering?.key===data.sendId||targetChat.after?.some(q=>q.key===data.sendId)||targetChat.messages.some(m=>m.steered&&m.sendId===data.sendId))throw Error('This message was already sent.');
    if(fix)await guard();
    if(data.location)await verifyBranch(await gitOptions(data.projectId),data.location.branch,data.location.head);
    return admit(targetChat,data,job)})}

;
 async function outputDeletion(id,slug){
  const base='outputs/'+slug,dir=await store.file(id,base,true),visible=filePolicy(await store.folder(id)),files=[];
  if(!(await lstat(dir)).isDirectory())throw Error('Invalid output folder.');
  for(const f of await readdir(dir,{recursive:true,withFileTypes:true})){
   if(f.isDirectory())continue;if(!f.isFile())throw Error('Remove linked files first.');
   const name=base+'/'+path.relative(dir,path.join(f.parentPath,f.name)).split(path.sep).join('/');
   const target=await store.file(id,name,true);if(!await visible(name))throw Error('Remove private and ignored files first.');
   const expected=revision(await diskBytes(target,name));if(!expected)throw Error('The output changed. Review it again.');
   files.push({path:name,content:null,expected})}
  if(!files.length)throw Error('That output no longer exists.');
  files.sort((a,b)=>a.path<b.path?-1:1);return {files,token:revision(JSON.stringify([id,files]))}}
 const handle=async(req,res,url,send)=>{
  if(url.pathname.startsWith('/draft/')&&req.previewServer){const [, ,compareId,key,...parts]=url.pathname.split('/');try{const body=await multi.draftFile(compareId,key,decodeURIComponent(parts.join('/')||'index.html'));const types={'.html':'text/html','.css':'text/css','.js':'text/javascript','.mjs':'text/javascript','.svg':'image/svg+xml','.json':'application/json','.png':'image/png','.jpg':'image/jpeg','.webp':'image/webp'};res.writeHead(200,{'Content-Type':types[path.extname(parts.at(-1)||'.html')]||'text/plain','Cache-Control':'no-store','Content-Security-Policy':previewCSP(req.headers.host)});res.end(body)}catch{res.writeHead(404,{'Content-Type':'text/html'});res.end('<!doctype html><p style="font-family:system-ui;padding:32px;color:#646875">This draft has no index.html.</p>')}return true}
  if(url.pathname.startsWith('/preview/')){
   // pages that keep data: GET/POST /preview/<project>/__cba-data/<output>, only from that project's own pages
   {const [, ,pid,...rest]=url.pathname.split('/');const dm=rest.join('/').match(/^__cba-data\/([a-z0-9][a-z0-9-]{0,59})$/);if(dm&&req.previewServer){let refPath='';try{refPath=new URL(String(req.headers.referer||'')).pathname}catch{}if(!refPath.startsWith('/preview/'+pid+'/'))return send(403,{error:'Only pages of this project can use its data.'}),true;
    const viewer=await currentOwner(aqeelos);if(!process.env.CBA_ONLINE)ownProject(store.state.projects.find(p=>p.id===pid),viewer);
    const target=path.join(await store.folder(pid),'outputs',dm[1],'store.json');if(req.method==='GET'){let d=null;try{d=JSON.parse(await readFile(target,'utf8'))}catch{}return send(200,{data:d}),true}
    let raw='';for await(const c of req){raw+=c;if(raw.length>200000)throw Error('Too much data (200 KB at most).')}JSON.parse(raw||'null');await makeDir(path.dirname(target),{recursive:true});await writeFileAsync(target,raw);return send(200,{ok:true}),true}}
   if(req.method!=='GET')return send(405,{error:'Read-only preview.'}),true
   if(!req.previewServer){res.writeHead(302,{Location:previewOrigin(req.headers.host)+url.pathname});res.end();return true};
   const [, ,id,...parts]=url.pathname.split('/');const file=parts.join('/')||'index.html';
   const viewer=await currentOwner(aqeelos);if(!process.env.CBA_ONLINE)ownProject(store.state.projects.find(p=>p.id===id),viewer);
   if(process.env.CBA_ONLINE&&req.headers['x-aq-user']){const p=store.state.projects.find(x=>x.id===id);if(p&&!accessOf(p,{uid:String(req.headers['x-aq-user']),admin:req.headers['x-aq-role']==='admin'})){res.writeHead(404);res.end();return true}}
   if(file==='__cba-status'){let has=false;try{await store.read(id,url.searchParams.get('page')||'index.html');has=true}catch{}const run=[...agents.values()].find(r=>r.projectId===id&&live(r)&&!r.cwd);res.writeHead(200,{'Content-Type':'application/json','Cache-Control':'no-store'});res.end(JSON.stringify({exists:has,building:Boolean(run),who:run?label(run.provider):null}));return true}
   if(file==='__cba-font.woff2'){res.writeHead(200,{'Content-Type':'font/woff2','Cache-Control':'max-age=86400'});res.end(await readFile(path.join(root,'assets','plus-jakarta-sans.woff2')));return true}
   if(file==='__cba-digits.woff2'){res.writeHead(200,{'Content-Type':'font/woff2','Cache-Control':'max-age=86400'});res.end(await readFile(path.join(root,'assets','google-sans-flex-digits.woff2')));return true}
   if(file==='__cba-edit.js'){res.writeHead(200,{'Content-Type':'text/javascript; charset=utf-8','Cache-Control':'no-store'});res.end(await readFile(path.join(root,'preview-edit.js')));return true}
   if(file==='__cba-errors.js'){res.writeHead(200,{'Content-Type':'text/javascript; charset=utf-8','Cache-Control':'no-store'});res.end(ERROR_REPORTER);return true}
   if(/\.(webm|mp4|pdf)$/i.test(file)){try{const buf=await readFile(await store.file(id,file,true)),type={'.webm':'video/webm','.mp4':'video/mp4','.pdf':'application/pdf'}[path.extname(file).toLowerCase()];const m=String(req.headers.range||'').match(/^bytes=(\d*)-(\d*)$/);
    if(m){const start=m[1]?Number(m[1]):Math.max(0,buf.length-Number(m[2])),end=m[1]&&m[2]?Math.min(buf.length-1,Number(m[2])):buf.length-1;if(start>end||start>=buf.length){res.writeHead(416,{'Content-Range':'bytes */'+buf.length});res.end();return true}res.writeHead(206,{'Content-Type':type,'Content-Range':'bytes '+start+'-'+end+'/'+buf.length,'Content-Length':end-start+1,'Accept-Ranges':'bytes','Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Access-Control-Allow-Origin':'*'});res.end(buf.subarray(start,end+1))}
    else{res.writeHead(200,{'Content-Type':type,'Content-Length':buf.length,'Accept-Ranges':'bytes','Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Access-Control-Allow-Origin':'*'});res.end(buf)}}catch{res.writeHead(404);res.end()}return true}
   if(isImage(file)){try{const buf=await readFile(await store.file(id,file));const t={'.png':'image/png','.jpg':'image/jpeg','.jpeg':'image/jpeg','.gif':'image/gif','.webp':'image/webp','.avif':'image/avif','.ico':'image/x-icon'}[path.extname(file).toLowerCase()];const appOrigin=(()=>{try{const o=new URL(String(req.headers.origin||''));return Number(o.port)+1===Number(String(req.headers.host||'').split(':')[1])?o.origin:null}catch{return null}})();res.writeHead(200,{'Content-Type':t,'Cache-Control':'no-store','X-Content-Type-Options':'nosniff',...(appOrigin?{'Access-Control-Allow-Origin':appOrigin,Vary:'Origin'}:{})});res.end(buf)}catch{res.writeHead(404);res.end()}return true}
   try{let content=await store.read(id,file);if(/\.html?$/i.test(file)){const tag='<script src="/preview/'+id+'/__cba-errors.js"></script><script src="/preview/'+id+'/__cba-edit.js" defer></script>';content=/<head[^>]*>/i.test(content)?content.replace(/<head[^>]*>/i,m=>m+tag):/<!doctype[^>]*>/i.test(content)?content.replace(/<!doctype[^>]*>/i,m=>m+tag):tag+content};const types={'.html':'text/html','.css':'text/css','.js':'text/javascript','.mjs':'text/javascript','.svg':'image/svg+xml','.json':'application/json'};res.writeHead(200,{'Content-Type':types[path.extname(file)]||'text/plain','Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Content-Security-Policy':previewCSP(req.headers.host)});res.end(content)}catch(e){res.writeHead(404,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store'});res.end(emptyPreview(id,file,/(?:^|;\s*)cba-lang=id\b/.test(req.headers.cookie||'')?'id':'en'))}return true;
  }
  if(!url.pathname.startsWith('/api/workspace'))return false;
  if(req.headers['x-local-token']!==token)return send(403,{error:'Reload to reconnect.'}),true;
  if(url.pathname==='/api/workspace/agent'&&req.method==='POST')await aqeelos?.settleIdentity?.();
  const browser=side,owner=await currentOwner(aqeelos),data=req.method==='POST'?await body(req):null;
  if(req.headers['x-aq-device']&&req.headers['x-aq-device']!==aqeelos.device?.())throw Error('Computer access changed. Reconnect the same account.');
  // online, each person sees their own projects and the ones shared with them (the gate says who is asking)
  const who=process.env.CBA_ONLINE&&req.headers['x-aq-user']?{uid:String(req.headers['x-aq-user']),admin:req.headers['x-aq-role']==='admin'}:null;
  // terminals, runs and commands are reached by their own id, so check the project they belong to as well
  const objId=data?.id||url.searchParams.get('id'),objMap=/^\/api\/workspace\/terminal\//.test(url.pathname)?terminals.sessions:/^\/api\/workspace\/agent(\/|$)/.test(url.pathname)?agents:/^\/api\/workspace\/command(\/stop)?$/.test(url.pathname)?commands:null,obj=objMap&&objId?objMap.get(objId):null;
  const local=store.state.projects;
  const projects=who?local:local.filter(p=>visibleTo(p,owner));
  const scheduleProjects=who?projects.filter(p=>accessOf(p,who)):projects;
  const person=personalId(owner,who?.uid),designs=library(person);
  const mySchedule=s=>scheduleProjects.some(p=>p.id===s.projectId&&(!who||(s.by||p.owner||'owner')===who.uid));
  if(!who){
   if(obj?.pairing)requireOwner(obj.pairing,owner);
   for(const pid of [data?.projectId,url.searchParams.get('projectId'),data?.toProjectId,obj?.projectId,url.pathname==='/api/workspace/memory'&&(data?.scope||url.searchParams.get('scope'))].filter(Boolean))
    ownProject(local.find(p=>p.id===pid),owner);
   if(objMap===agents&&objId&&!obj)ownProject(local.find(p=>p.chats.some(c=>c.receipts?.some(r=>r.id===objId)||c.questions?.some(q=>q.event.runId===objId))),owner)}
  if(who&&obj&&!store.state.projects.some(x=>x.id===obj.projectId&&accessOf(x,who)))return send(404,{error:'Not found.'}),true;
  if(who){for(const pid of [data?.projectId,url.searchParams.get('projectId'),data?.toProjectId,obj?.projectId,url.pathname==='/api/workspace/memory'&&(data?.scope||url.searchParams.get('scope'))].filter(Boolean)){const p=store.state.projects.find(x=>x.id===pid);if(!p)continue;const a=accessOf(p,who);
    if(!a)return send(404,{error:'Project not found.'}),true;
    if(req.method==='POST'&&a==='view')return send(403,{error:'You can only view this project. Ask its owner for edit access.'}),true;
    if(/\/project\/(delete|share)$/.test(url.pathname)&&a!=='owner')return send(403,{error:'Only the project’s owner can do that.'}),true}
   if(!who.admin&&req.method==='POST'&&/^\/api\/workspace\/(settings|secret|extensions|github\/account|usage\/|schedules|desktop\/)/.test(url.pathname))return send(403,{error:'Only admins can change this.'}),true;
   // CODE-12 (11 Nov 2026): online Code runs as the box's main user, the one that holds every key (~/.hermes/.env), so a
   // member's terminal, command, dev server, build or agent run could read them. Until member work runs under its own
   // Linux user (as agents do), members view and edit files only; CODE_MEMBERS_RUN=1 lets them run anyway, knowingly.
   if(!who.admin&&process.env.CODE_MEMBERS_RUN!=='1'&&req.method==='POST'&&MEMBER_NO_RUN.test(url.pathname))return send(403,{error:'Members can’t run code on the server yet: it would run with the owner’s keys. Ask an admin, or edit the files and let an admin run them.'}),true;
   if(data)data.by=who.uid}
  if(req.method==='POST'){
   const op=url.pathname.slice('/api/workspace/'.length);
   const expected=data.helperId??data.after?.helperId;
   if(expected!==undefined&&expected!==helperId&&['chat','agent','agent/steer'].includes(op))
    return send(409,{code:'helper_changed',error:'Check the chat, this may already have run.'}),true;
   if(['file','file/move','file/delete','revert-block','revert-file','asset','output/data'].includes(op)&&data.expected===undefined){
    const name=op==='file/move'?data.from:data.path;
    if(!['file','asset','output/data'].includes(op)||await lstat(await store.file(data.projectId,name,true)).catch(e=>{if(e.code!=='ENOENT')throw e}))
     throw Error('Read '+name+' again after reloading Code in your browser.');
    data.expected=null}
   if(op==='restore'&&data.removeOldest===undefined&&!data.token||op==='chat/rewind'&&!data.preview&&!data.token)
    throw Error('Reload Code in your browser to preview the files before going back.');
   if(op==='git/run'&&(data.action==='commit'&&!data.selection||data.action==='push'&&!data.proof)
    ||op==='git/pr/create'&&!data.proof||op==='git/pr/merge'&&!data.checked
    ||op==='git/worktree'&&(!data.base||data.from===undefined)||op==='git/worktree/remove'&&!data.preview&&!data.proof)
    throw Error('Reload Code in your browser to review this Git change.');
   if(op==='project/update'&&data.settings?.autofix&&!data.fix&&!store.project(data.projectId).settings?.autofix)
    throw Error('Reload Code in your browser to review the settings for automatic fixes.')}
  // These older tools only support local CLIs. A schedule has its own immutable choices.
  if(req.method==='POST'&&/^\/api\/workspace\/(compare|team|build|chat\/compact|usage\/prices\/sync)$/.test(url.pathname)&&await managedComputer(aqeelos))throw Error(managedHint);
  if(await team(url,req,data,send,owner,projects))return true;
  if(url.pathname==='/api/workspace'&&req.method==='GET')return send(200,{projects:who?store.state.projects.filter(p=>accessOf(p,who)).map(p=>({...p,access:accessOf(p,who)})):projects,me:who?.uid||''}),true;
  // the same without the messages, and one chat with its messages (light.mjs): what the Code pages in aqeelOS ask for
  // Keep private search words out of URLs. Never search the hosted workspace or an owned project without a viewer.
  if(url.pathname==='/api/workspace/chat/search'&&req.method==='POST'){
   if(process.env.CBA_ONLINE)return send(403,{error:'Search is only available on a paired computer.'}),true;
   return send(200,await searchChats(projects,data?.q,p=>who?accessOf(p,who):!p.owner)),true}
  if(url.pathname==='/api/workspace/project/recover'&&req.method==='POST'){
   if(who||req.headers['x-aq-relay']||!isLoopback(req.socket.remoteAddress))return send(403,{error:'Only on the paired computer.'}),true;
   return send(200,await store.serialize(async()=>{await checkOwner(aqeelos,owner);const answer=await people.recover(owner,data.id,data);await selectBrowser(owner);return answer})),true}
  if(url.pathname==='/api/workspace/list'&&req.method==='GET')return send(200,{...(!who&&owner&&!req.headers['x-aq-relay']?{earlier:people.earlier(owner)}:{}),projects:lightList(who?store.state.projects.filter(p=>accessOf(p,who)):projects,questionRuns(projects,agents)),me:who?.uid||'',os:process.platform}),true;
  if(url.pathname==='/api/workspace/sent'&&req.method==='GET'){
   const q=url.searchParams,pid=q.get('projectId'),sid=q.get('chatId'),id=requestId(q.get('id'));
   const saved=repeated(pid,id,owner)?.view(),running=agents.get(saved?.id);
   const mine=saved&&(!sid||saved.chatId===sid)&&(!who||who.uid===(saved.by||store.chat(pid,saved.chatId).messages.find(m=>m.turnId===saved.turnId&&m.role==='user')?.by));
   return send(200,mine?{state:'started',running:!!running&&live(running),chatId:saved.chatId,turnId:saved.turnId}:{state:'unknown',running:false}),true}
  if(url.pathname==='/api/workspace/chat'&&req.method==='GET'){const p=store.project(url.searchParams.get('projectId')),c=store.chat(p.id,url.searchParams.get('chatId'));
   const total=c.messages.length,max=Math.max(20,Math.min(2000,Math.floor(Number(url.searchParams.get('max'))||400))),around=url.searchParams.has('around')?Number(url.searchParams.get('around')):null;
   if(around!==null&&(!Number.isSafeInteger(around)||around<0||around>=total))throw Error('This message is no longer in the chat.');
   const from=Math.max(0,Math.min(total-max,around===null?total:around-Math.floor(max/2))),to=Math.min(total,from+max);
   const ids=new Set(),turns=new Map();
   for(const v of [...(p.versions||[])].reverse())if(v.chatId===c.id&&v.turnId){if(!turns.has(v.turnId))turns.set(v.turnId,[]);turns.get(v.turnId).push(v.id)}
   for(const m of c.messages)for(const id of m.versionIds||turns.get(m.turnId)||(m.versionId?[m.versionId]:[]))ids.add(id);
   const messages=c.messages.slice(from,to).map((m,i)=>({...m,i:from+i,...(m.versionId&&!m.versionIds?{versionIds:turns.get(m.turnId)||[m.versionId]}:{})}));
   return send(200,{...(!process.env.CBA_ONLINE?{helperId,afterVersion:1,sendVersion:1,reviewVersion:1,...queueView(c,agents)}:{}),...lightChat(c,{max:0}),messages,from,to,total,projectId:p.id,runs:[...agents.values()].filter(r=>r.projectId===p.id&&r.chatId===c.id&&live(r)).map(r=>({...r.view(),events:[]})),versions:(p.versions||[]).filter(v=>ids.has(v.id)).map(v=>v.id)}),true}
  if(url.pathname==='/api/workspace/chat/seen'&&req.method==='POST'){const c=store.chat(data.projectId,data.chatId),t=c.messages?.[c.messages.length-1]?.time||0;if((c.seen||0)<t){c.seen=t;await store.serialize(()=>store.persist())}return send(200,{ok:true}),true}
  // a file of the project as it is (pictures, videos, PDFs), for a page that cannot reach the preview's own address
  // a picture that was sent with a message, for the chat in aqeelOS (its own page reads /uploads directly)
  if(url.pathname==='/api/workspace/upload'&&req.method==='GET'){const id=String(url.searchParams.get('id')||''),m=/^[0-9a-f-]{36}\.(png|jpg|webp|gif)$/.exec(id);if(url.searchParams.get('check')==='1'&&/^[0-9a-f-]{36}\.[a-z0-9]{1,10}$/.test(id))return send(200,{available:await access(path.join(personDir(dataDir,owner),'uploads',id)).then(()=>true,()=>false)}),true;if(!m)return send(404,{error:'That picture is not here.'}),true
   let buf;try{buf=await readFile(path.join(personDir(dataDir,owner),'uploads',id))}catch{return send(404,{error:'That picture is not here.'}),true}
   res.writeHead(200,{'Content-Type':m[1]==='jpg'?'image/jpeg':'image/'+m[1],'Content-Length':buf.length,'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});res.end(buf);return true}
  if(url.pathname==='/api/workspace/raw'&&req.method==='GET'){const name=String(url.searchParams.get('path')||''),buf=await readFile(await store.file(url.searchParams.get('projectId'),name,true));
   res.writeHead(200,{'Content-Type':{'.png':'image/png','.jpg':'image/jpeg','.jpeg':'image/jpeg','.gif':'image/gif','.webp':'image/webp','.avif':'image/avif','.ico':'image/x-icon','.svg':'image/svg+xml','.pdf':'application/pdf','.mp4':'video/mp4','.webm':'video/webm'}[path.extname(name).toLowerCase()]||'application/octet-stream','Content-Length':buf.length,'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});res.end(buf);return true}
  // Code from another browser: on or off, changed only on this computer
  if(url.pathname==='/api/workspace/from-browser'){if(!isLoopback(req.socket.remoteAddress))throw Error('Only from this computer.');return send(200,req.method==='POST'?await fromBrowser.set(data.on):await fromBrowser.view()),true}
  // Live: publish a project from this computer (zip of its folder, without node_modules, .git or hidden files like .env)
  // Live: is an address free, and how is a publish going (through aqeelOS)
  const reqAct=()=>process.env.CBA_ONLINE?String(req.headers['x-aq-act']||''):'';   // Code online acts as the person on the request's signed note
  if(url.pathname==='/api/workspace/live-name'&&req.method==='GET')return send(200,await aqeelos.live('name',{slug:url.searchParams.get('slug')||''},reqAct())),true;
  if(url.pathname==='/api/workspace/live-status'&&req.method==='GET')return send(200,await aqeelos.live('status',{id:url.searchParams.get('id')||''},reqAct())),true;
  // the one way a project goes live: the Publish button and the AI's publish_app both come here, and neither needs an agent
  const publishToLive=async(p,opts,act,allow)=>{
   const audiences=['private','unlisted','public'];
   const picked=audiences.includes(opts.visibility)?opts.visibility:undefined;
   const audience=picked||p.live?.visibility||'unlisted';
   const folder=await store.folder(p.id),{zipFolder}=await import('./zip.mjs'),leftOut={},review={previous:store.state.publishDelivered?.[p.id]};
   const zip=await zipFolder(folder,'',leftOut,review);if(zip.length>90e6)throw Error('The project is over 90 MB. Move big files (videos, data) out of it first.');
   const prior=new Map(store.state.publishConsent?.[p.id]),{keys,missing,removed}=review;
   const files=[],consent=keys.map(([name,hash])=>{
    const ok=prior.get(name);
    if(ok?.hash===hash&&audiences.indexOf(ok.audience)>=audiences.indexOf(audience))return [name,ok];
    files.push(name);return [name,{hash,audience}]});
   if(files.length||missing.length||removed.length){
    const proof=revision(JSON.stringify([publishSalt,p.id,p.live?.id,opts,audience,keys,files,missing,removed]));
    if(allow!==proof)return {ask:{files,proof,leftOut:review.leftOut,missing,removed}}}
   const repo=await publicationRepo(folder,findExecutable);
   // The server refuses when more people can open the site by now. No choice and no possible key: no limit.
   const approved=audiences.find(x=>x===picked||consent.some(([,ok])=>ok.audience===x))||'public';
   const upload=async()=>{
    const a=await aqeelos.publish(zip,{name:String(opts.name||p.name),slug:String(p.live?.slug||opts.slug||''),repo,db:Boolean(opts.db),visibility:audience,approved},act);
    await store.serialize(async()=>{p.live={id:a.id,slug:a.slug,url:a.url,visibility:a.visibility||audience};
     (store.state.publishConsent??={})[p.id]=consent;
     (store.state.publishDelivered??={})[p.id]=review.delivered;delete store.state.publishOmissions;await store.persist()});
    return {...a,leftOut}};
   return {upload}};
  if(url.pathname==='/api/workspace/publish'&&req.method==='POST'){
   const result=await publishToLive(store.project(data.projectId),{name:data.name,slug:data.slug,db:data.db,visibility:data.visibility},reqAct(),data.allow);
   return send(200,result.ask?result:await result.upload()),true}
  // the people a project can be shared with (from aqeelOS), and sharing it
  if(url.pathname==='/api/workspace/people'&&req.method==='GET')return send(200,{people:who?(await aqeelos.people()).filter(x=>x.id!==who.uid):[],me:who?.uid||''}),true;
  if(url.pathname==='/api/workspace/project/share'&&req.method==='POST'){const p=store.project(data.projectId);const uid=String(data.uid||'');if(!uid||uid===p.owner)throw Error('Choose someone to share with.');
   p.shares={...(p.shares||{})};if(data.access==='view'||data.access==='edit')p.shares[uid]=data.access;else delete p.shares[uid];if(!p.owner&&who)p.owner=who.uid;
   await store.serialize(()=>store.persist());return send(200,{shares:p.shares}),true}
  if(url.pathname==='/api/workspace/project/place'&&req.method==='GET')return send(200,{path:await placeFor(url.searchParams.get('name')||'Project'),online:Boolean(process.env.CBA_ONLINE)}),true;
  // online: the AI box's folders (inside its home folder) to open one as a project
  if(url.pathname==='/api/workspace/folders'&&req.method==='GET'){const home=process.env.CBA_ONLINE?AREA:homedir();await makeDir(home,{recursive:true}).catch(()=>{});const at=path.resolve(url.searchParams.get('path')||home);if(at!==home&&!at.startsWith(home+path.sep))throw Error('Only folders inside Code projects.');
   const dirs=(await readdir(at,{withFileTypes:true}).catch(()=>[])).filter(d=>d.isDirectory()&&!d.name.startsWith('.')&&!/^(node_modules|__pycache__)$/.test(d.name)).map(d=>d.name).sort((a,b)=>a.localeCompare(b));return send(200,{path:at,home,root:process.env.CBA_ONLINE?'Code projects':'Home',parent:at===home?null:path.dirname(at),dirs}),true}
  // a new folder inside the picker's folder (online: only inside Code projects)
  if(url.pathname==='/api/workspace/folders/new'&&req.method==='POST'){const home=process.env.CBA_ONLINE?AREA:homedir();const at=path.resolve(String(data.path||home));if(at!==home&&!at.startsWith(home+path.sep))throw Error('Only inside Code projects.');
   const name=String(data.name||'').replace(/[<>:"/\\|?*\x00-\x1f]/g,'').replace(/[. ]+$/,'').trim().slice(0,60);if(!name)throw Error('Name the folder.');const p=path.join(at,name);await makeDir(p,{recursive:true});return send(200,{path:p}),true}
  if(url.pathname==='/api/workspace/project/zip'&&req.method==='GET'){const p=store.project(url.searchParams.get('projectId'));if(!p)throw Error('Project not found.');const {zipFolder}=await import('./zip.mjs');const name=String(p.name).replace(/[^\w .-]+/g,'').trim()||'project';const leftOut={},z=await zipFolder(await store.folder(p.id),name,leftOut);
   res.writeHead(200,{'Content-Type':'application/zip','X-Code-Left-Out':encodeURIComponent(JSON.stringify(leftOut)),'Content-Length':z.length,'Content-Disposition':'attachment; filename="'+name+'.zip"','Cache-Control':'no-store'});res.end(z);return true}
  if(url.pathname==='/api/workspace/folder/pick'&&req.method==='POST'){const f=await platform.pickFolder('Choose where to keep this project');return send(200,f?{path:f}:{cancelled:true}),true}
  if(url.pathname==='/api/workspace/project'&&req.method==='POST'){const name=String(data.name||'');const where=data.place&&(!process.env.CBA_ONLINE||inArea(data.place))?path.resolve(String(data.place)):await placeFor(name);
   return send(200,await store.serialize(()=>store.createProject(name,{...(where?{path:where}:{}),...(who?{owner:who.uid}:owner?{pairing:owner}:{})}))),true}
  if(url.pathname==='/api/workspace/chat'&&req.method==='POST'){const created=await store.serialize(async()=>{if(data.sendId!==undefined){
   const key=requestId(data.sendId),saved=delivered(store,owner,data.projectId,key);if(saved)return {id:saved.chatId,repeated:true};
   const p=store.project(data.projectId),found=p.chats.find(c=>c.createdFor===key||receipt(c,key));if(found)return {id:found.id,repeated:true};
   if(p.archived)throw Object.assign(Error('This project is archived. Restore it before sending.'),{code:'changed'});
   const chat={id:randomUUID(),title:data.temporary?'Temporary chat':'New chat',messages:[],createdFor:key,...(data.temporary?{temporary:true}:{})};
   p.chats.unshift(chat);try{await store.persist()}catch(e){p.chats.splice(p.chats.indexOf(chat),1);throw e}return chat}
   const ch=await store.createChat(data.projectId);if(data.temporary){ch.temporary=true;ch.title='Temporary chat';await store.persist()}return ch});
   return send(200,created.repeated||who?created:{...created,historyId:created.historyId||created.id,helperId,afterVersion:1,sendVersion:1,reviewVersion:1}),true}
  // Code's own changes to the folder (a pull, an undo, a save) are not "changed outside Code"
  if(data?.projectId&&/^\/api\/workspace\/(git|team|file|restore|revert-block|revert-file|upload|asset|output|design-system|command|compare\/keep|dev\/install)(\/|$)/.test(url.pathname)){const pid=data.projectId;res.on('finish',()=>{const p=store.state.projects.find(x=>x.id===pid);if(p){p.seenAt=Date.now();if(/\/(git|team)\//.test(url.pathname))store.serialize(()=>store.persist()).catch(()=>{})}})}
  if(url.pathname==='/api/workspace/outside'&&req.method==='GET')return send(200,await store.outside(url.searchParams.get('projectId'))),true;
  if(url.pathname==='/api/workspace/outside'&&req.method==='POST')return await store.serialize(()=>store.seen(data.projectId)),send(200,{ok:true}),true;
  if(url.pathname==='/api/workspace/files'&&req.method==='GET'){const id=url.searchParams.get('projectId'),name=url.searchParams.get('check');
   if(url.searchParams.has('output')){const {files,token}=await outputDeletion(id,checkSlug(url.searchParams.get('output')));return send(200,{safety:1,paths:files.map(f=>f.path),token}),true}
   if(name){const file=await store.file(id,name,true);if(!await filePolicy(await store.folder(id))(name))throw Error('This file is ignored.');return send(200,{safety:1,revision:revision(await diskBytes(file,name))}),true}
   const unreadable=[],files=await store.listFiles(id,undefined,true,unreadable);return send(200,{safety:1,files,...(unreadable.length?{unreadable}:{})}),true}
  if(url.pathname==='/api/workspace/file'&&req.method==='GET'){const content=await store.read(url.searchParams.get('projectId'),url.searchParams.get('path'));return send(200,{content,revision:revision(content)}),true}
  if(url.pathname==='/api/workspace/file'&&req.method==='POST'){if(busy(data.projectId))throw Error('Wait for this project’s build to finish before editing files.');await store.serialize(()=>store.apply(data.projectId,[{path:data.path,content:data.content}],'Edit '+data.path,{expected:data.expected,by:data.by}));return send(200,{saved:true}),true}
  if(url.pathname==='/api/workspace/restore'&&req.method==='POST'){if(busy(data.projectId))throw Error('Wait for the AI to finish, then go back to that version.');
   if(data.removeOldest!==undefined){if(process.env.CBA_ONLINE)return send(403,{error:'Use your paired computer.'}),true;
    return send(200,await store.serialize(()=>store.removeOldest(data.projectId,data.removeOldest))),true}
   const saved=await store.serialize(async()=>{const p=store.project(data.projectId),v=p.versions.find(x=>x.id===data.versionId);if(!v)throw Error('Version not found.');
    const plan=data.artifact!==undefined?await store.artifactPlan(p.id,v,data.artifact):await store.planRestore(p.id,[v],v.id);
    if(data.artifact!==undefined&&(plan.files.some(f=>f.blocked)||!Array.isArray(data.paths)||new Set(data.paths).size!==plan.files.length))throw Error('Review the whole artifact preview again.');
    return store.applyPlan(p.id,plan,data,'Restore before '+v.label,()=>{if(busy(p.id))throw Error('Wait for the AI to finish.')})});return send(200,{restored:true,versionId:saved?.id}),true}
  if(url.pathname==='/api/workspace/project/update'&&req.method==='POST'){const p=store.project(data.projectId)
   if(data.name!==undefined){if(typeof data.name!=='string'||!data.name.trim()||data.name.length>80)throw Error('Name your project (up to 80 characters).');p.name=data.name.trim()}
   if(data.archived!==undefined){if(data.archived&&busy(p.id))throw Error('Stop the running AI before archiving this project.');p.archived=Boolean(data.archived)}
   if(data.settings!==undefined){const s=data.settings||{};if(s.provider&&!PROVIDERS.includes(s.provider)&&s.provider!==ENGINE)throw Error('Unknown provider.');if(s.mode&&!MODES.includes(s.mode))throw Error('Unknown permission mode.');if(s.model&&!/^[\w.:/|-]{0,100}$/.test(s.model))throw Error('Invalid model.');if(s.designSystem&&!/^[\w-]{1,40}$/.test(s.designSystem))throw Error('Unknown design system.');const settings={provider:s.provider||null,model:s.model||null,mode:s.mode||null,designSystem:'designSystem' in s?s.designSystem||null:p.settings?.designSystem||null,github:'github' in s?(/^[\w-]{1,39}$/.test(s.github||'')?s.github:null):p.settings?.github??null,dokployApp:'dokployApp' in s?(String(s.dokployApp||'').replace(/[^\w-]/g,'').slice(0,60)||null):p.settings?.dokployApp??null,autofix:'autofix' in s?Boolean(s.autofix):Boolean(p.settings?.autofix),agent:'agent' in s?(/^[\w-]{1,64}$/.test(s.agent||'')?s.agent:null):p.settings?.agent??null,tools:'tools' in s?(Array.isArray(s.tools)?s.tools.map(String).filter(t=>/^[\w-]{1,41}$/.test(t)).slice(0,24):null):p.settings?.tools??null};
    const config=await fixer.configure(p,settings,data.fix);p.settings=settings;p.fix=config}
   if(data.section!==undefined){p.section=String(data.section||'').trim().slice(0,40)||null}
   await store.serialize(()=>store.persist());return send(200,p),true}
  if(url.pathname==='/api/workspace/project/order'&&req.method==='POST'){const ids=data.order;if(!Array.isArray(ids))throw Error('Send the project order.');const by=new Map(store.state.projects.map(p=>[p.id,p]));store.state.projects=[...ids.filter(id=>by.has(id)).map(id=>by.get(id)),...store.state.projects.filter(p=>!ids.includes(p.id))];await store.serialize(()=>store.persist());return send(200,{ok:true}),true}
  if(url.pathname==='/api/workspace/chat/move'&&req.method==='POST'){const from=store.project(data.projectId),to=store.project(data.toProjectId),ch=store.chat(data.projectId,data.chatId);if(from.id===to.id)return send(200,{ok:true}),true;
   await store.serialize(async()=>{store.chat(from.id,ch.id);store.project(to.id);
   if(ch.after?.length||starting.has(ch))throw Error('Finish or cancel queued messages before moving this chat.')
   if([...agents.values()].some(r=>r.chatId===ch.id&&live(r)))throw Error('Stop the running AI in this chat first.');keepReceipts(store,from,ch);from.chats=from.chats.filter(c=>c.id!==ch.id);if(!from.chats.length)from.chats.push({id:randomUUID(),title:'New chat',messages:[]});ch.sessions={};ch.historyId=randomUUID();if(owner)to.pairing??=owner;to.chats.unshift(ch);await store.persist()});return send(200,{ok:true}),true}
  if(url.pathname==='/api/workspace/project/delete'&&req.method==='POST'){if(busy(data.projectId))throw Error('Stop the running AI before deleting this project.')
   if(store.project(data.projectId).worktreeOf)throw Error('Choose Remove This Copy in Git to review its files first.');
   if(store.state.projects.some(p=>p.worktreeOf===data.projectId))throw Error('Remove this project’s separate copies first.');
   // the project's dev server and terminals keep files open, which stops Windows deleting the folder
   dev.stop(data.projectId);for(const t of terminals.list(data.projectId))terminals.close(t.id);await new Promise(r=>setTimeout(r,400))
   await store.serialize(()=>{if(busy(data.projectId))throw Error('Stop the running AI before deleting this project.');const p=store.project(data.projectId);for(const c of p.chats)keepReceipts(store,p,c);return store.removeProject(p.id)});return send(200,{deleted:true}),true}
  if(url.pathname==='/api/workspace/chat/update'&&req.method==='POST'){const ch=store.chat(data.projectId,data.chatId)
   if(data.title!==undefined){if(typeof data.title!=='string'||!data.title.trim()||data.title.length>120)throw Error('Name the chat (up to 120 characters).');ch.title=redact(data.title.trim())}
   if(data.pinned!==undefined)ch.pinned=Boolean(data.pinned);if(data.goal!==undefined){if(typeof data.goal!=='string'||data.goal.length>1000)throw Error('Keep the goal under 1,000 characters.');ch.goal=data.goal.trim()||null}if(data.archived!==undefined){if(data.archived&&[...agents.values(),...reserved].some(r=>r.chatId===ch.id&&live(r)))throw Error('Stop the running AI before archiving this chat.');ch.archived=Boolean(data.archived)}if(data.unread)ch.seen=0
   await store.serialize(()=>store.persist());return send(200,ch),true}
  if(url.pathname==='/api/workspace/chat/delete'&&req.method==='POST'){const p=store.project(data.projectId),ch=store.chat(data.projectId,data.chatId);await store.serialize(async()=>{store.chat(p.id,ch.id);if(ch.after?.length||starting.has(ch))throw Error('Finish or cancel queued messages before deleting this chat.')
   if([...agents.values()].some(r=>r.chatId===data.chatId&&live(r)))throw Error('Stop the running AI in this chat first.')
   keepReceipts(store,p,ch);p.chats=p.chats.filter(ch=>ch.id!==data.chatId);if(!p.chats.length)p.chats.push({id:randomUUID(),title:'New chat',messages:[]});await store.persist()});return send(200,{chatId:p.chats[0].id}),true}
  if(url.pathname==='/api/workspace/chat/fork'&&req.method==='POST'){const p=store.project(data.projectId),ch=store.chat(data.projectId,data.chatId)
   const upto=Number.isInteger(data.upto)?data.upto+1:ch.messages.length;const fork={id:randomUUID(),title:('Fork of '+ch.title).slice(0,120),messages:structuredClone(ch.messages.slice(0,upto)),forkedFrom:ch.id}
   await store.serialize(async()=>{p.chats.unshift(fork);await store.persist()});return send(200,fork),true}
  // the saved versions of a project, newest first (the list of projects goes without them, they can be many)
  if(url.pathname==='/api/workspace/versions'&&req.method==='GET')return send(200,store.versionList(url.searchParams.get('projectId'))),true
  if(url.pathname==='/api/workspace/changes'&&req.method==='GET'){const id=url.searchParams.get('projectId'),vid=url.searchParams.get('versionId');
   if(url.searchParams.get('preview')==='1'){const v=store.project(id).versions.find(x=>x.id===vid);if(!v)throw Error('Version not found.');const artifact=url.searchParams.get('artifact'),{files,token}=artifact===null?await store.planRestore(id,[v],v.id):await store.artifactPlan(id,v,artifact);return send(200,{files,token,...(artifact?{artifact}:{})}),true}
   return send(200,await store.changes(id,vid,{recorded:url.searchParams.get('recorded')==='1'})),true}
  if(url.pathname==='/api/workspace/file/move'&&req.method==='POST'){if(busy(data.projectId))throw Error('Wait for the AI to finish first.');const v=await store.serialize(()=>store.moveFile(data.projectId,String(data.from||''),String(data.to||'').trim(),data.expected));return send(200,{versionId:v?.id||null,undoable:Boolean(v)}),true}
  if(url.pathname==='/api/workspace/file/delete'&&req.method==='POST'){if(busy(data.projectId))throw Error('Wait for the AI to finish first.');const v=await store.serialize(()=>store.deleteFile(data.projectId,String(data.path||''),data.expected));return send(200,{versionId:v?.id||null,undoable:Boolean(v)}),true}
  if(url.pathname==='/api/workspace/revert-block'&&req.method==='POST'){if(busy(data.projectId))throw Error('Wait for the AI to finish before reverting.');if(!Number.isInteger(data.index)||data.index<0)throw Error('Unknown change.');const v=await store.serialize(()=>store.revertBlock(data.projectId,data.versionId,String(data.path),data.index,String(data.expect??''),data.expected));return send(200,{versionId:v?.id||null}),true}
  if(url.pathname==='/api/workspace/revert-file'&&req.method==='POST'){if(busy(data.projectId))throw Error('Wait for the AI to finish before reverting.');const v=await store.serialize(()=>store.revertFile(data.projectId,data.versionId,data.path,data.expected));return send(200,{versionId:v?.id||null}),true}
  // A preview sends neither old destructive flag. An older helper treats it as a no-op.
  if(url.pathname==='/api/workspace/chat/rewind'&&req.method==='POST')return send(200,await store.serialize(async()=>{
   const p=store.project(data.projectId),ch=store.chat(p.id,data.chatId),m=ch.messages[data.index];
   if(!Number.isInteger(data.index)||m?.role!=='user')throw Error('Choose one of your messages to rewind to.');
   const guard=()=>{if(busy(p.id)||starting.has(ch))throw Error('Stop the running AI before rewinding.')};guard();
   if(data.time!==undefined&&data.time!==m.time)throw Error('The chat changed. Refresh it first.');
   const slice=ch.messages.slice(data.index),turns=new Set((data.turnOnly?[m]:slice).filter(x=>x.role==='user'&&x.turnId&&(!who||x.by===who.uid)).map(x=>x.turnId));
   const versions=p.versions.filter(v=>v.chatId===ch.id&&turns.has(v.turnId)&&(!who||v.by===who.uid));
   const plan=await store.planRestore(p.id,versions,[ch.id,data.index,!!data.turnOnly,revision(JSON.stringify(slice))],{owner:{chatId:ch.id,by:who?.uid}});
   const message={prompt:m.text,attachments:m.attachments||[]};
   if(data.preview===true)return {...message,files:plan.files,token:plan.token,unlinked:!m.turnId||slice.some(x=>x.files?.length&&!versions.some(v=>v.id===x.versionId||v.turnId===x.turnId))};
   if(data.turnOnly&&data.conversation)throw Error('Review the whole conversation first.');
   const v=await store.applyPlan(p.id,plan,data,'Go back in '+ch.title,guard,{rewind:{chatId:ch.id,ids:versions.map(v=>v.id)},by:who?.uid});
   if(data.conversation){ch.historyId=randomUUID();if(ch.after?.length)ch.afterPaused='Chat rewound. Edit the message before resuming.';ch.messages=ch.messages.slice(0,data.index);ch.sessions={};ch.context={};await store.persist()}
   return {...message,restored:v?.files.length||0,versionId:v?.id||null}})),true
  if(url.pathname==='/api/workspace/folder'&&req.method==='GET')return send(200,{path:await store.folder(url.searchParams.get('projectId'))}),true
  if(url.pathname==='/api/workspace/reveal'&&req.method==='POST'){const folder=await store.folder(data.projectId)
   if(data.target==='editor')await platform.openInEditor(folder,data.file?await store.file(data.projectId,data.file):undefined);else platform.reveal(folder);return send(200,{opened:true}),true}
  if(url.pathname==='/api/workspace/project/open'&&req.method==='POST'){if(process.env.CBA_ONLINE&&(!data.path||!inArea(data.path)))throw Error('Online, pick a folder inside Code projects.');const folder=data.path||await platform.pickFolder('Choose a folder to open in aqeelOS Code');if(!folder)return send(200,{cancelled:true}),true
   let git=false;try{await access(path.join(folder,'.git'));git=true}catch{}const p=await store.serialize(()=>store.addFolder(folder,{...(git?{git:true}:{}),...(who?{owner:who.uid}:owner?{pairing:owner}:{})}));if(!who)ownProject(p,owner);return send(200,p),true}
  if(url.pathname.startsWith('/api/workspace/github/account')){const gh=await locate('gh',findExecutable);if(!gh)throw Error('GitHub CLI (gh) is not installed. Install it from cli.github.com.');
   if(req.method==='POST'&&!isLoopback(req.socket.remoteAddress))throw Error('GitHub accounts: '+HOST_ONLY);
   if(url.pathname==='/api/workspace/github/accounts'){const r=await tool(gh,['auth','status','--hostname','github.com'],{env,timeout:20000});return send(200,{accounts:parseAccounts(r.stdout+'\n'+r.stderr),signingIn:Boolean(ghLogin)}),true}
   if(url.pathname==='/api/workspace/github/account/switch'&&req.method==='POST'){const user=String(data.user||'');if(!/^[\w-]{1,39}$/.test(user))throw Error('Unknown GitHub account.');const r=await tool(gh,['auth','switch','--hostname','github.com','--user',user],{env,timeout:20000});if(r.code!==0)throw Error(diagnostic(r.stderr).trim().slice(-300)||'Could not switch accounts.');return send(200,{ok:true}),true}
   // adding an account: gh shows a one-time code and opens github.com in the browser; the user approves it there
   if(url.pathname==='/api/workspace/github/account/add'&&req.method==='POST'){if(ghLogin)return send(200,{code:ghLogin.code}),true;
    const child=spawn(gh,['auth','login','--hostname','github.com','--web','--git-protocol','https','--skip-ssh-key'],{env:{...env,GH_PROMPT_DISABLED:''},windowsHide:true});ghLogin={child,code:''};let out='';
    const code=await new Promise(res=>{const t=setTimeout(()=>res(''),15000);const on=d=>{out+=d;const m=out.match(/code:\s*([A-Z0-9]{4}-[A-Z0-9]{4})/);if(m){clearTimeout(t);try{child.stdin.write('\n')}catch{}res(m[1])}};child.stdout.on('data',on);child.stderr.on('data',on)});
    ghLogin.code=code;child.on('close',()=>{ghLogin=null});setTimeout(()=>{try{child.kill()}catch{}},300000);if(!code){try{child.kill()}catch{}ghLogin=null;throw Error('GitHub did not give a sign-in code. Try again, or run gh auth login in the terminal.')}
    return send(200,{code}),true}
   throw Error('Unknown request.')}
  if(url.pathname==='/api/workspace/github/repos'&&req.method==='GET'){const gh=await locate('gh',findExecutable);if(!gh)throw Error('GitHub CLI (gh) is not installed. Install it from cli.github.com, then run gh auth login.')
   const r=await tool(gh,['repo','list','--limit','200','--json','nameWithOwner,description,isPrivate,updatedAt'],{env,timeout:30000});if(r.code!==0)throw Error(/auth login|not logged/i.test(r.stderr)?'Sign in to GitHub first: run gh auth login in a terminal.':diagnostic(r.stderr).trim().slice(-300)||'Could not list repositories.')
   const user=await tool(gh,['api','user','--jq','.login'],{env,timeout:15000});return send(200,{login:user.stdout.trim(),repos:JSON.parse(r.stdout||'[]').sort((a,b)=>b.updatedAt.localeCompare(a.updatedAt))}),true}
  if(url.pathname==='/api/workspace/github/clone'&&req.method==='POST'){const repo=normalizeRepo(data.repo);const gh=await locate('gh',findExecutable);if(!gh)throw Error('GitHub CLI (gh) is not installed.')
   const base=platform.reposHome();await makeDir(base,{recursive:true});let dest=path.join(base,repo.split('/')[1]),n=2;while(true){try{await access(dest);dest=path.join(base,repo.split('/')[1]+'-'+n++)}catch{break}}
   const r=await tool(gh,['repo','clone',repo,dest],{env,timeout:600000});if(r.code!==0)throw Error(diagnostic(r.stderr).trim().slice(-400)||'Clone failed.')
   const p=await store.serialize(()=>store.addFolder(dest,{...(who?{owner:who.uid}:owner?{pairing:owner}:{}),name:repo.split('/')[1],repo,git:true}));if(!who)ownProject(p,owner);return send(200,p),true}
  if(url.pathname==='/api/workspace/desktop-attach'&&req.method==='POST'){if(!isLoopback(req.socket.remoteAddress))throw Error('Only from this computer.');return send(200,await browser.attachDesktop(data)),true}
  if(url.pathname==='/api/workspace/browser/project'&&req.method==='POST'){const p=store.state.projects.find(x=>x.id===data.projectId);if(!p)return send(200,{ok:false}),true;await browser.useProject(await store.folder(p.id),await resultsDirFor(p.id,null).catch(()=>null));return send(200,{ok:true}),true}
  if(url.pathname.startsWith('/api/workspace/browser/')){const action=url.pathname.slice('/api/workspace/browser/'.length),by=data?.by==='ai'?'ai':'user';
   const job=browserChecks.get(data?.browserJob);
   const check=data?.browserJob===undefined?null:()=>{if(!job||!browserChecks.has(data.browserJob))throw Error('The browser request ended.');job.check()};
   check?.();
   // A picture left in flight must never select another chat, or return its pixels.
   if(action==='frame'){const q=url.searchParams,target=q.get('tab')||browser.target;
    const current=()=>!browser.retired&&browser.target===target&&(!q.has('chatId')||browser.chat===q.get('chatId'))&&(!q.has('projectId')||browser.projectId===q.get('projectId'));
    if(current())await browser.nextFrame(Number(q.get('after'))||0);
    if(!current()||!browser.frame||browser.frameSeq===Number(q.get('after'))){res.writeHead(204,{'Cache-Control':'no-store'});res.end();return true}
    res.writeHead(200,{'Content-Type':'image/jpeg','Cache-Control':'no-store','X-Frame-Seq':String(browser.frameSeq)});res.end(browser.frame);return true}
   {const pid=data?.projectId||url.searchParams.get('projectId');const p=pid&&store.state.projects.find(x=>x.id===pid);if(p){await browser.useProject(await store.folder(p.id),await resultsDirFor(p.id,null).catch(()=>null));browser.projectId=p.id}}
   // each chat has its own tabs (browser.mjs useChat): the person's request names the chat they have open; an AI's names its own chat and moves nobody's view
   const chatOf=String(data?.chatId||url.searchParams.get('chatId')||'');if(by!=='ai'&&(data?.chatId!==undefined||url.searchParams.has('chatId')))await browser.useChat(chatOf)
   const routes={status:async()=>(browser.state==='running'&&await browser.refreshTabs(),browser.status()),view:()=>browser.setView(data),tab:()=>data.close?browser.closeTab(data.id,by):data.id?browser.switchTab(data.id,by):browser.newTab(data.url||'about:blank',by),start:()=>browser.start(),stop:()=>(browser.stop(),browser.status()),guard:()=>{if(by==='ai')throw Error('Only the person changes what this browser allows.');return browser.setGuard(data||{})},navigate:()=>browser.navigate(data.url,by),back:()=>browser.history(-1,by),forward:()=>browser.history(1,by),reload:()=>browser.reload(by),clear:()=>{if(by==='ai')throw Error('Only the person clears a site.');return browser.clearSite()},
    click:()=>data.ref!==undefined?browser.clickRef(data.ref,by):browser.clickAt(Number(data.x),Number(data.y),by),scroll:()=>browser.scroll(Number(data.dx)||0,Number(data.dy)||0,data.x,data.y),
    type:async()=>{if(data.ref!==undefined)await browser.focusRef(data.ref);return browser.type(data.text,by)},key:()=>browser.key(data.key,by),snapshot:()=>browser.snapshot(),text:()=>browser.text(),inspect:async()=>{const r=await browser.inspect(data.x,data.y);if(!r)throw Error('Nothing there to pick.');return r},screenshot:async()=>({data:await browser.screenshot()})}
   if(!routes[action])return send(404,{error:'Unknown browser action.'}),true;
   if(by==='ai'&&action!=='status'&&action!=='guard'){
    const result=await browser.action(chatOf,routes[action],check,job?.verify),run=agents.get(data.run);
    if(action==='navigate'||action==='tab'&&data.url){
     if(!result.url||result.url==='about:blank')throw Error('The page is blank or did not load.');
     if(run&&live(run)&&run.chatId===chatOf&&run.projectId===data.projectId)run.emit({type:'page',chatId:chatOf,title:result.title,url:result.url})}
    return send(200,result),true}
   return send(200,await routes[action]()),true}
  if(url.pathname==='/api/workspace/dev'&&req.method==='GET'){const id=url.searchParams.get('projectId');return send(200,{info:await detect(await store.folder(id)),server:dev.view(id),preview:previewOrigin(new URL(appUrl()).host)+'/preview/'+id+'/'}),true}
  if(url.pathname==='/api/workspace/dev/install'&&req.method==='POST')return send(200,await dev.install(data.projectId,await store.folder(data.projectId))),true
  if(url.pathname==='/api/workspace/dev/start'&&req.method==='POST')return send(200,await dev.start(data.projectId,await store.folder(data.projectId))),true
  if(url.pathname==='/api/workspace/dev/stop'&&req.method==='POST')return send(200,dev.stop(data.projectId)),true

  if(process.env.CBA_ONLINE&&/^\/api\/workspace\/git(?:\/|$)/.test(url.pathname))return send(403,{error:'Use Git on your paired computer.'}),true;
  if(url.pathname==='/api/workspace/git'&&req.method==='GET'){const id=url.searchParams.get('projectId'),cwd=await store.folder(id);const git=await locate('git',findExecutable);
   try{await access(path.join(cwd,'.git'))}catch{const top=git?(await tool(git,['rev-parse','--show-toplevel'],{cwd,env,timeout:10000})).stdout.trim():'';return send(200,{git:false,...(top&&path.resolve(top)!==homedir()?{inside:top}:{})}),true}
   if(!git)return send(200,{git:true,error:'git is not installed.'}),true
   if(url.searchParams.has('publish'))return send(200,await publishPlan(await gitOptions(id),url.searchParams.get('publish'))),true;
   const [status,remote]=await Promise.all([projectStatus(git,cwd,env),tool(git,['remote','get-url','origin'],{cwd,env,timeout:10000})]);
   const origin=gitMetadata(remote.stdout),fix=store.project(id).fix,checked=await checkedGit({git,cwd,env,store,projectId:id});
   return send(200,{git:true,checked,copyVersion:1,working:busy(id),path:cwd,fix:{on:!!store.project(id).settings?.autofix,push:!!fix?.push,last:diagnostic(fix?.last)},...status,remote:origin.remote,github:origin.github}),true}
  if(url.pathname==='/api/workspace/git/pr'&&req.method==='GET'){const cwd=await store.folder(url.searchParams.get('projectId')),gh=await locate('gh',findExecutable);if(!gh)return send(200,{pr:null,error:'GitHub CLI not installed.'}),true
   const r=await tool(gh,['pr','view','--json','number,title,url,state,isDraft,mergeable,statusCheckRollup,reviewDecision,reviews,comments,baseRefName,headRefName,headRefOid'],{cwd,env,timeout:30000});if(r.code!==0)return send(200,{pr:null}),true;const pr=JSON.parse(r.stdout),git=await locate('git',findExecutable),local=git&&(await tool(git,['rev-parse','--verify','HEAD'],{cwd,env})).stdout.trim();
   const checks=(pr.statusCheckRollup||[]).map(c=>({name:c.name||c.context||'check',state:(c.conclusion||c.state||c.status||'').toLowerCase()}));return send(200,{pr:{number:pr.number,title:pr.title,url:diagnostic(pr.url),state:pr.state,draft:pr.isDraft,mergeable:pr.mergeable,checks,reviewDecision:pr.reviewDecision||'',base:pr.baseRefName,head:pr.headRefName,checked:pr.headRefOid,local,feedback:(pr.reviews||[]).filter(x=>x.body?.trim()||x.state==='CHANGES_REQUESTED').length+(pr.comments||[]).length}}),true}
  // review summaries, conversation comments and inline review comments (file and line) for the current branch's PR
  if(url.pathname==='/api/workspace/git/pr/comments'&&req.method==='GET'){const cwd=await store.folder(url.searchParams.get('projectId')),gh=await locate('gh',findExecutable);if(!gh)throw Error('GitHub CLI not installed.');
   const v=await tool(gh,['pr','view','--json','number,url,reviews,comments'],{cwd,env,timeout:30000});if(v.code!==0)throw Error('No pull request for this branch.');const pr=JSON.parse(v.stdout);
   const inline=await tool(gh,['api','repos/{owner}/{repo}/pulls/'+pr.number+'/comments','--paginate'],{cwd,env,timeout:30000});let lines=[];try{lines=JSON.parse(inline.stdout||'[]')}catch{}
   const items=[...(pr.reviews||[]).filter(x=>x.body?.trim()||x.state==='CHANGES_REQUESTED').map(x=>({kind:'review',author:x.author?.login||'',state:x.state,body:String(x.body||'').slice(0,4000),time:x.submittedAt})),
    ...(pr.comments||[]).map(x=>({kind:'comment',author:x.author?.login||'',body:String(x.body||'').slice(0,4000),time:x.createdAt})),
    ...lines.map(x=>({kind:'inline',author:x.user?.login||'',path:x.path,line:x.line||x.original_line||null,body:String(x.body||'').slice(0,4000),time:x.created_at}))].sort((a,b)=>String(a.time).localeCompare(String(b.time)));
   return send(200,{number:pr.number,url:diagnostic(pr.url),items:items.slice(-100)}),true}
  // Opening a pull request may never publish commits implicitly.
  if(url.pathname==='/api/workspace/git/pr/create'&&req.method==='POST'){
   const opts=await gitOptions(data.projectId),plan=await publishPlan(opts,'pr');
   if(busy(data.projectId))throw Error('Wait for the AI to finish first.');
   if(!plan.repo||plan.proof!==data.proof)throw Error('Review the account and branch again.');
   const title=String(data.title||'').trim(),base=String(data.base||'').trim();
   if(!title||title.length>200)throw Error('Write a title under 200 characters.');
   if(!base||base.startsWith('-')||base===plan.branch||!(await localGit(opts)(['ls-remote','--heads','--','origin','refs/heads/'+base])).includes('\trefs/heads/'+base+'\n'))throw Error('Choose a different base branch.');
   const out=await localGit({...opts,git:opts.gh})(['pr','create','--repo',plan.repo,'--head',plan.branch,'--base',base,'--title',title,'--body',String(data.body||' ').slice(0,20000),...(data.draft?['--draft']:[])]);
   return send(200,{url:(diagnostic(out).match(/https:\/\/github\.com\/\S+/)||[''])[0]}),true}
  if(url.pathname==='/api/workspace/git/pr/merge'&&req.method==='POST'){await useGithub(data.projectId);const cwd=await store.folder(data.projectId),gh=await locate('gh',findExecutable);if(!gh)throw Error('GitHub CLI not installed.');if(!/^[a-f0-9]{40,64}$/.test(data.checked||'')||(await localGit(await gitOptions(data.projectId))(['rev-parse','HEAD'])).trim()!==data.checked)throw Error('Refresh the checks for this commit.');
   const r=await tool(gh,['pr','merge','--squash','--match-head-commit',data.checked],{cwd,env,timeout:120000});if(r.code!==0)throw Error(diagnostic(r.stderr||r.stdout).trim().slice(-400)||'Merge failed.');return send(200,{output:diagnostic(r.stdout).trim()}),true}
  if(url.pathname==='/api/workspace/git/worktree'&&req.method==='POST'){
   const opts=await gitOptions(data.projectId);if(!opts.git)throw Error('Git is not installed.');
   return send(200,await store.serialize(()=>taskCopy(opts,store,store.project(data.projectId),data))),true}
  if(url.pathname==='/api/workspace/git/worktree/remove'&&req.method==='POST'){
   const p=store.project(data.projectId),opts=await gitOptions(p.id);
   const guard=()=>{if(busy(p.id)||p.chats.some(c=>c.after?.length||starting.has(c)))throw Error('Finish running and queued work in this copy first.');
    if(store.state.projects.some(x=>x.worktreeOf===p.id))throw Error('Remove the other copies made from this one first.')};
   guard();return send(200,await store.serialize(()=>removeCopy(opts,store,p,data,guard))),true}
  if(url.pathname==='/api/workspace/git/branches'&&req.method==='GET'){const cwd=await store.folder(url.searchParams.get('projectId')),git=await locate('git',findExecutable);if(!git)throw Error('git is not installed.');return send(200,{branches:await branchList(git,cwd)}),true}
  if(url.pathname==='/api/workspace/git/compare'&&req.method==='GET'){const id=url.searchParams.get('projectId'),cwd=await store.folder(id),git=await locate('git',findExecutable);if(!git)throw Error('git is not installed.');const base=url.searchParams.get('base')||'';
   if(url.searchParams.has('commit'))return send(200,await checkedGit({git,cwd,env,store,projectId:id},url.searchParams.get('commit'))),true;
   if(base!=='HEAD'&&!(await branchList(git,cwd)).includes(base))throw Error('Choose an existing branch.');
   return send(200,await reviewGit({git,cwd,env,base})),true}
  if(url.pathname==='/api/workspace/git/run'&&req.method==='POST'){
   const cwd=await store.folder(data.projectId),git=await locate('git',findExecutable);if(!git)throw Error('git is not installed.');
   const guard=()=>{if(busy(data.projectId))throw Error('Wait for the AI to finish first.')};guard();
   if(typeof data.action!=='string')throw Error('Unknown git action.');
   if(data.action==='commit-selection'||data.action==='commit')return send(200,await store.serialize(()=>commitGit({git,cwd,env,store,projectId:data.projectId},data,guard))),true;
   if(data.action==='push-reviewed'||data.action==='push'){
    if(!data.proof)throw Error('Review the account, branch and commits before pushing.');
    return send(200,await pushGit(await gitOptions(data.projectId),data.proof,guard)),true}
   if(data.action==='merge'&&(typeof data.branch!=='string'||data.branch.startsWith('-')||!(await branchList(git,cwd)).includes(data.branch)))throw Error('Choose an existing branch.');
   if(['switch','branch'].includes(data.action)&&(typeof data.branch!=='string'||!/^\w[\w./-]{0,79}$/.test(String(data.branch))||/\.\.|\/\/|[/.]$|\.lock$/.test(String(data.branch))))throw Error('Use letters, numbers, dots, dashes and slashes for a branch.');
   if(data.action==='switch'&&!(await branchList(git,cwd)).includes(String(data.branch)))throw Error('Choose an existing branch.');
   const actions={fetch:[['fetch','--prune']],pull:[['fetch'],['merge','--ff-only','--no-overwrite-ignore','@{upstream}']],merge:[['merge','--no-overwrite-ignore','--no-edit',String(data.branch)]],'merge-abort':[['merge','--abort']],
    switch:[['switch','--no-overwrite-ignore',...(String(data.branch).startsWith('origin/')?['--track']:[]),String(data.branch)]],branch:[['switch','--no-overwrite-ignore','-c',String(data.branch)]]};const steps=Object.hasOwn(actions,data.action)&&actions[data.action];if(!steps)throw Error('Unknown git action.')
   const label={switch:'Switched to '+data.branch,pull:'Pulled from GitHub',merge:'Merged '+data.branch,'merge-abort':'Merge cancelled'}[data.action];const undo=label?await store.beginUndo(data.projectId):null;let out='';
   for(const args of steps){const r=await tool(git,args,{cwd,env,timeout:300000});out+=r.stdout+r.stderr;if(r.code!==0){const note=await undo?.(label+' (with conflicts)');const collision=/would be overwritten by (?:checkout|merge):\r?\n\t([^\r\n]+)/i.exec(r.stderr);
    if(collision)throw Error('Git would overwrite '+diagnostic(collision[1])+'. Move the file first, then try again.');
    const conflict=/CONFLICT|Automatic merge failed/.test(r.stdout+r.stderr);throw Error((conflict?'The merge has conflicts. Resolve them yourself, ask the AI to resolve them, or cancel the merge.':diagnostic(r.stderr||r.stdout).trim().slice(-500)||'git '+args[0]+' failed.')+(note?.warning?' '+note.warning:''))}}
   const note=await undo?.(label);return send(200,{output:diagnostic(out).trim().slice(-2000),...(note?.warning?{warning:note.warning}:{})}),true}
  if(url.pathname==='/api/workspace/search'&&req.method==='GET'){const id=url.searchParams.get('projectId'),q=String(url.searchParams.get('q')||'');if(q.trim().length<2)throw Error('Type at least 2 characters.');if(q.length>200)throw Error('Search text is too long.');const needle=q.toLowerCase(),matches=[];let files=0;
   const unreadable=[];for await(const [name,text] of store.searchFiles(id,unreadable)){files++;const lines=text.split(/\r?\n/);
    for(let i=0;i<lines.length&&matches.length<300;i++){const at=lines[i].toLowerCase().indexOf(needle);if(at>=0){const from=Math.max(0,at-60);matches.push({path:name,line:i+1,col:at+1-from,text:(from?'…':'')+lines[i].slice(from,from+200)})}}if(matches.length>=300)break}
   return send(200,{matches,files,truncated:matches.length>=300,...(unreadable.length?{unreadable}:{})}),true}
  if(url.pathname.startsWith('/api/workspace/desktop/')&&req.method==='POST'){const op=url.pathname.slice(23);if(!isLoopback(req.socket.remoteAddress))throw Error('Desktop control only runs from the computer itself.');if(!desktop.supported())throw Error('Computer use works on Windows and macOS.');const s=await readSettings();if(!s.computerUse)throw Error('Computer use is off. The user can turn it on in Settings.');
   if(op==='apps'){const grants=new Set([...(s.desktopGrants||[]),...(agents.get(String(data.run||''))?.desktopGrants||[])]);return send(200,{apps:(await desktop.apps()).map(a=>({...a,allowed:grants.has(appKey(a))}))}),true}
   const app=await desktop.find(data.app);const run=await desktopAccess(data,app);const n=v=>{const x=Number(v);if(!Number.isFinite(x)||x<0||x>10000)throw Error('Use coordinates from the screenshot.');return Math.round(x)};
   if(op==='screenshot'){const shot=await desktop.shot(app.pid);desktopLog(run,'screenshot',app);return send(200,{name:app.name,...shot}),true}
   if(op==='click'){await desktop.click(app.pid,n(data.x),n(data.y),{button:data.button==='right'?'right':'left',double:Boolean(data.double)});desktopLog(run,'click',app,n(data.x)+','+n(data.y));return send(200,{ok:true}),true}
   if(op==='type'){await desktop.type(app.pid,String(data.text||''));desktopLog(run,'type',app,String(data.text).length+' characters');return send(200,{ok:true}),true}
   if(op==='key'){await desktop.key(app.pid,String(data.keys||''));desktopLog(run,'key',app,String(data.keys).slice(0,40));return send(200,{ok:true}),true}
   if(op==='scroll'){await desktop.scroll(app.pid,n(data.x),n(data.y),Number(data.clicks)||0);desktopLog(run,'scroll',app);return send(200,{ok:true}),true}
   throw Error('Unknown desktop action.')}
  if(url.pathname==='/api/workspace/cli-sessions'&&req.method==='GET'){const p=store.project(url.searchParams.get('projectId'));return send(200,{sessions:(await cliSessions(p)).map(({file,...s})=>s)}),true}
  if(url.pathname==='/api/workspace/cli-sessions/import'&&req.method==='POST'){const p=store.project(data.projectId);const s=(await cliSessions(p)).find(x=>x.provider===data.provider&&x.id===data.id);if(!s)throw Error('That session is no longer available.');const {messages}=await readSession(s);
   const ch=await store.serialize(async()=>{const c=await store.createChat(p.id);c.title=redact(s.title).slice(0,60)||'Imported session';c.imported=s.provider;c.sessions={[s.provider]:s.id};c.messages=messages.slice(-80).map(m=>({role:m.role,text:m.text.slice(0,20000),time:m.time||Date.now(),...(m.role==='assistant'?{agent:true,provider:s.provider,model:'imported',state:'complete'}:{})}));await store.persist();return c});return send(200,ch),true}
  if(url.pathname==='/api/workspace/diagnostics'&&req.method==='GET'){const version=async(exe)=>{try{const r=await tool(exe,['--version'],{cwd:root,env,timeout:15000});return (r.stdout||r.stderr).trim().split('\n')[0].slice(0,80)}catch{return null}};
   const osOnly=url.searchParams.get('osOnly')==='1',tools=[];for(const [name,optional] of [...(osOnly?[]:[['codex',false],['claude',false]]),['git',false],['gh',true],['node',false]]){const p=await findExecutable(name).catch(()=>null);tools.push({name,optional,path:p||null,version:p?await version(p):null})}
   const providers=[];if(!osOnly)for(const [id,name] of [['codex','GPT (Codex)'],['claude','Claude'],['gemini','Gemini']]){try{const s=await status(id);providers.push({name,ready:Boolean(s.ready),message:s.message||'',account:s.account?.email||s.profileLabel||''})}catch(e){providers.push({name,ready:false,message:e.message})}}
   const since=Date.now()-7*864e5,errors=[];for(const p of projects)for(const c of p.chats)for(const m of c.messages)if(m.role==='error'&&m.time>since)errors.push({time:m.time,where:p.name+' · '+c.title,text:String(m.text).slice(0,400)})
   for(const r of agents.values())if(r.state==='failed'&&r.error&&r.system)errors.push({time:r.finishedAt||Date.now(),where:'Background run',text:r.error.slice(0,400)})
   errors.sort((a,b)=>b.time-a.time);const sched=await readScheduleState();for(const s of ((await readSettings()).schedules||[]).filter(mySchedule))if(sched[s.id]?.error)errors.push({time:sched[s.id].lastRun,where:'Schedule · '+s.name,text:sched[s.id].error})
   return send(200,{app:{node:process.version,platform:process.platform+' '+process.arch,uptime:Math.round(process.uptime()),data:path.join(root,'data'),projects:projects.length},tools,providers,browser:await findBrowser().catch(()=>null),errors:errors.slice(0,20)}),true}
  if(url.pathname==='/api/workspace/prompts'&&req.method==='GET'){const id=url.searchParams.get('projectId');const cwd=await store.folder(id),s=await readSettings(person);return send(200,{prompts:await loadPrompts(cwd,s),skills:(await loadSkills(cwd,s)).filter(k=>k.enabled).map(k=>({name:k.name,description:k.description,source:k.source}))}),true}
  // Skills and schedules of every project at once, for Abilities and Automations. Reading may come from another computer, changing not
  const skillsOf=async s=>{const l=(await loadSkills(root,s)).filter(x=>x.source!=='Project');for(const p of projects.filter(p=>!p.archived))for(const x of await loadSkills(await store.folder(p.id),s).catch(()=>[]))if(x.source==='Project')l.push({...x,projectId:p.id,project:p.name});return l};
  if(url.pathname==='/api/workspace/skills'&&req.method==='GET'){const s=await readSettings();return send(200,{skills:await skillsOf(s),disabled:s.disabledSkills||[]}),true}
  if(url.pathname==='/api/workspace/schedules'&&req.method==='GET'){const s=await readSettings(),state=await readScheduleState();return send(200,{schedules:(s.schedules||[]).filter(mySchedule).map(x=>({...x,lastRun:state[x.id]?.lastRun||null,lastChat:state[x.id]?.chatId||null,lastError:state[x.id]?.error||null,next:x.enabled?nextRun(x,state[x.id]?.lastRun||state[x.id]?.since||Date.now()):null})),projects:scheduleProjects.filter(p=>!p.archived).map(p=>({id:p.id,name:p.name}))}),true}
  if(url.pathname==='/api/workspace/skill'||url.pathname==='/api/workspace/skill/delete'){const q=req.method==='GET'?Object.fromEntries(url.searchParams):data;
   // found by its name in the list, never by a path the page sends
   const k=(await skillsOf(await readSettings())).find(x=>x.name===q.name&&(x.projectId||'')===(q.projectId||''));if(!k)throw Error('That skill is gone.');
   if(req.method==='GET')return send(200,{text:await readFile(k.path,'utf8')}),true;
   if(!isLoopback(req.socket.remoteAddress))throw Error('Skills: '+HOST_ONLY);const dir=path.dirname(k.path);
   if(url.pathname.endsWith('/delete')){if((await lstat(dir)).isSymbolicLink())throw Error('This skill is a link to another folder. Delete it there.');
    const bin=path.join(root,'data','deleted-skills');await privateDir(bin);await cp(dir,path.join(bin,path.basename(dir)+'-'+Date.now()),{recursive:true});await tightenPrivateData(bin,false);await rm(dir,{recursive:true});return send(200,{ok:true}),true}
   const text=String(q.text||'');if(!text.trim()||text.length>100000)throw Error('Write the instructions, up to 100,000 characters.');await writeFileAsync(k.path,text);return send(200,{ok:true}),true}
  if(url.pathname==='/api/workspace/extensions'&&req.method==='GET'){const s=await readSettings(person),id=url.searchParams.get('projectId'),cwd=id?await store.folder(id):root,state=await readScheduleState();
   return send(200,{prompts:s.prompts||[],commandFiles:(await loadPrompts(cwd,{})),skills:await loadSkills(cwd,s),hooks:s.hooks||[],hookEvents:HOOK_EVENTS,schedules:(s.schedules||[]).filter(mySchedule).map(x=>({...x,lastRun:state[x.id]?.lastRun||null,lastChat:state[x.id]?.chatId||null,lastError:state[x.id]?.error||null,next:x.enabled?nextRun(x,state[x.id]?.lastRun||state[x.id]?.since||Date.now()):null})),projects:scheduleProjects.filter(p=>!p.archived).map(p=>({id:p.id,name:p.name}))}),true}
  if(url.pathname==='/api/workspace/extensions'&&req.method==='POST'){await editSettings(async s=>{requireOwner(owner,await currentOwner(aqeelos));if(data.prompts!==undefined)s.prompts=savedPrompts(data.prompts,s.prompts);if(data.hooks!==undefined){const next=validateHooks(data.hooks),plain=h=>JSON.stringify(h.map(({id,...x})=>x));if(!isLoopback(req.socket.remoteAddress)&&plain(next)!==plain(s.hooks||[]))throw Error('Hooks: '+HOST_ONLY);s.hooks=next}
   if(data.disabledSkills!==undefined){if(!Array.isArray(data.disabledSkills)||data.disabledSkills.length>200)throw Error('Too many skills.');s.disabledSkills=data.disabledSkills.map(String).slice(0,200)}
   if(data.schedules!==undefined){for(const x of data.schedules||[])if(x.model||x.effort)checkModel({provider:x.provider,model:x.model,effort:x.effort});const kept=(s.schedules||[]).filter(x=>!mySchedule(x)),used=new Set(kept.map(x=>x.id));
    const mine=validateSchedules(data.schedules,scheduleProjects.filter(p=>accessOf(p,who)!=='view').map(p=>p.id));
    for(const row of mine){if(used.has(row.id))row.id=randomUUID();used.add(row.id);if(who)row.by=who.uid}
    s.schedules=[...kept,...mine]}
   },person);return send(200,{ok:true}),true}
  if(url.pathname==='/api/workspace/schedules/run'&&req.method==='POST'){const s=(await readSettings()).schedules?.find(x=>x.id===data.id&&mySchedule(x));if(!s)throw Error('Schedule not found.');const chatId=await startScheduled(s);const st=await readScheduleState();st[s.id]={...st[s.id],lastRun:Date.now(),chatId,error:null,since:st[s.id]?.since||Date.now()};await privateWrite(scheduleFile,JSON.stringify(st,null,2));return send(200,{projectId:s.projectId,chatId}),true}
  if(url.pathname==='/api/workspace/results'&&req.method==='GET')return send(200,{path:await resultsDirFor(url.searchParams.get('projectId'),url.searchParams.get('chatId')),online:Boolean(process.env.CBA_ONLINE)}),true;
  if(url.pathname==='/api/workspace/results/reveal'&&req.method==='POST'){if(process.env.CBA_ONLINE)throw Error('Open it from Files in aqeelOS.');const dir=await resultsDirFor(data.projectId,data.chatId);await makeDir(dir,{recursive:true}).catch(()=>{});platform.reveal(dir);return send(200,{opened:true}),true}
  if(url.pathname==='/api/workspace/results'&&req.method==='POST'){const c=store.chat(data.projectId,data.chatId);if(!c)throw Error('No such chat.');
   if(process.env.CBA_ONLINE&&data.path&&!inArea(data.path)&&!path.resolve(String(data.path)).startsWith(await store.folder(data.projectId)))throw Error('Choose a folder inside Code projects.');
   let p=data.path;if(data.pick&&!process.env.CBA_ONLINE){p=await platform.pickFolder('Choose where to save this task’s results');if(!p)return send(200,{cancelled:true}),true}c.resultsDir=p?path.resolve(String(p)):undefined;await store.persist();return send(200,{path:await resultsDirFor(data.projectId,data.chatId)}),true}
  if(url.pathname==='/api/workspace/secrets'&&req.method==='GET')return send(200,{names:Object.keys(await readSecrets())}),true;
  if(url.pathname==='/api/workspace/secret'&&req.method==='POST'){const name=String(data.name||'').trim().toUpperCase();if(!/^[A-Z][A-Z0-9_]{1,59}$/.test(name))throw Error('Use a name like GMAIL_PASSWORD: letters, numbers and _.');
   const all=await readSecrets();if(data.value===''||data.value==null)delete all[name];else all[name]=String(data.value).slice(0,8000);await privateWrite(SECRETS,JSON.stringify(all),{mode:0o600});return send(200,{names:Object.keys(all)}),true}
  if(url.pathname==='/api/workspace/settings'&&req.method==='GET'){const s=await readSettings(person);return send(200,{instructions:s.instructions||'',computerUse:Boolean(s.computerUse),desktopGrants:s.desktopGrants||[],webAccess:s.webAccess!==false,fastMode:Boolean(s.fastMode),outputStyle:s.outputStyle||'default',agents:s.agents||[],dokploy:{url:s.dokploy?.url||'',key:s.dokploy?.key?SECRET:''},mcpServers:(s.mcpServers||[]).map(m=>({...m,env:Object.fromEntries(Object.entries(m.env||{}).map(([k,v])=>[k,v?SECRET:'']))})),dataFolder:path.join(root,'data')}),true}
  if(url.pathname==='/api/workspace/settings'&&req.method==='POST'){await editSettings(s=>{
   if(data.instructions!==undefined){if(typeof data.instructions!=='string'||data.instructions.length>8000)throw Error('Instructions must be under 8,000 characters.');s.instructions=data.instructions}
   const fromPhone=!isLoopback(req.socket.remoteAddress)
   if(data.computerUse!==undefined){if(fromPhone&&Boolean(data.computerUse)!==Boolean(s.computerUse))throw Error('Computer use: '+HOST_ONLY);s.computerUse=Boolean(data.computerUse);if(!s.computerUse)desktop.stop()}
   if(data.desktopGrants!==undefined){if(!Array.isArray(data.desktopGrants))throw Error('Invalid app list.');const next=data.desktopGrants.map(String).filter(g=>(s.desktopGrants||[]).includes(g));if(fromPhone&&next.length!==(s.desktopGrants||[]).length)throw Error('Allowed apps: '+HOST_ONLY);s.desktopGrants=next}
   if(data.webAccess!==undefined)s.webAccess=Boolean(data.webAccess);if(data.fastMode!==undefined)s.fastMode=Boolean(data.fastMode)
   if(data.outputStyle!==undefined){if(!['default','concise','explanatory','learning'].includes(data.outputStyle))throw Error('Unknown response style.');s.outputStyle=data.outputStyle}
   if(data.agents!==undefined){if(!Array.isArray(data.agents)||data.agents.length>Math.max(12,s.agents?.length||0))throw Error('Up to 12 helper agents.');s.agents=data.agents.map(a=>({name:s.agents?.some(x=>x.name===a.name)?a.name:String(a.name||'').toLowerCase().replace(/[^a-z0-9-]+/g,'-').slice(0,30),description:String(a.description||'').slice(0,300),instructions:String(a.instructions||'').slice(0,6000),model:['','opus','sonnet','haiku'].includes(a.model)?a.model:''})).filter(a=>a.name&&a.description)}
   if(data.dokploy!==undefined){const d=data.dokploy||{};const u=String(d.url||'').trim();if(u&&!/^https?:\/\/[^\s]+$/.test(u))throw Error('Enter the Dokploy address, for example https://dokploy.example.com');s.dokploy={url:u,key:d.key===SECRET?(s.dokploy?.key||''):String(d.key||'').trim()}}
   if(data.mcpServers!==undefined){if(!Array.isArray(data.mcpServers)||data.mcpServers.length>24)throw Error('Up to 24 tool servers.');const old=Object.fromEntries((s.mcpServers||[]).map(m=>[m.name,m]));const names=new Set();const next=data.mcpServers.map(m=>{const name=String(m.name||'').trim();if(!/^[a-z][a-z0-9_-]{0,40}$/i.test(name)||['browser','app','desktop','aqeelos'].includes(name))throw Error('Tool server names use letters, numbers, - and _ (and not browser, app or desktop).');if(names.has(name))throw Error('Two tool servers are both called '+name+'. Give each account its own name.');names.add(name);const command=String(m.command||'').trim();if(!command||command.length>300)throw Error('Enter the command that starts '+name+'.');
    const args=(Array.isArray(m.args)?m.args:String(m.args||'').match(/"[^"]*"|\S+/g)||[]).map(a=>String(a).replace(/^"|"$/g,'')).slice(0,30);const env=Object.fromEntries(Object.entries(m.env||{}).filter(([k])=>/^[A-Z_][A-Z0-9_]*$/i.test(k)).slice(0,20).map(([k,v])=>[k,v===null||v===SECRET?(old[m.was||name]?.env?.[k]??''):String(v).slice(0,4000)]));return {name,service:String(m.service||name).trim().slice(0,40),account:String(m.account||'').trim().slice(0,40),command,args,env,enabled:m.enabled!==false,permission:m.permission==='allow'?'allow':'ask'}});if(fromPhone&&JSON.stringify(next)!==JSON.stringify(s.mcpServers||[]))throw Error('Tool servers: '+HOST_ONLY);s.mcpServers=next}
   },person);return send(200,{ok:true}),true}
  if(url.pathname==='/api/workspace/usage'&&req.method==='GET')return send(200,{lines:(await usage.lines()).filter(x=>projects.some(p=>p.id===x.projectId)),prices:await usage.prices(),limits:await usage.limits(owner),projects:projects.map(p=>({id:p.id,name:p.name}))}),true
  if(url.pathname==='/api/workspace/usage/prices'&&req.method==='POST')return send(200,await usage.savePrices(data.models)),true
  if(url.pathname==='/api/workspace/usage/prices/reset'&&req.method==='POST'){await usage.write('prices.json',SEED);return send(200,SEED),true}
  if(url.pathname==='/api/workspace/usage/limits/sync'&&req.method==='POST'){const exe=await findExecutable('codex');if(exe)for(const p of accounts.state.profiles){const info=await readCodexAccount(exe,accounts.env(p.id),root);if(info.limits)await usage.saveLimit('codex:'+p.label,{...limitView('codex',p.label,info.limits),email:info.account?.email||null,plan:info.account?.plan||null},owner)}
   return send(200,{limits:await usage.limits(owner)}),true}
  if(url.pathname==='/api/workspace/usage/prices/sync'&&req.method==='POST'){const provider=['codex','claude'].includes(data.provider)?data.provider:'claude';const cwd=path.join(root,'data','price-sync');await makeDir(cwd,{recursive:true})
   const ids=[...new Set([...Object.keys((await usage.prices()).models),...(await usage.lines()).map(l=>l.model)])].filter(m=>m&&m!=='default')
   const run=startAgent({projectId:'system',chatId:'system',system:true,silent:true,cwd,provider,model:data.model||'',effort:'',mode:'auto',prompt:'Sync token prices',fullPrompt:'Use the browser_open and browser_read tools to read the official API pricing pages: https://www.anthropic.com/pricing (or platform.claude.com) for Claude models and https://openai.com/api/pricing (or developers.openai.com) for OpenAI models. Do not use any other source.\nReturn ONLY a JSON object, no prose, in this exact shape: {"models":{"<model id>":{"input":<USD per 1M input tokens>,"cachedInput":<USD per 1M cached input or null>,"cacheWrite":<USD per 1M cache write or null>,"output":<USD per 1M output tokens>,"source":"<page URL>"}}}.\nInclude these model ids when a price is published (use null when it is not): '+ids.join(', ')+'.'})
   run.finished.then(async()=>{try{if(run.state!=='complete')throw Error(run.error||'The price sync did not finish.');const json=extractJson(run.result?.text);run.priceResult=await usage.savePrices(json.models,'Synced by '+(provider==='claude'?'Claude':'GPT')+' from the official pricing pages',{keepKnown:true})}catch(e){run.priceError=e.message}})
   return send(202,{id:run.id}),true}
  if(url.pathname==='/api/workspace/usage/prices/sync'&&req.method==='GET'){const run=agents.get(url.searchParams.get('id'));if(!run)return send(404,{error:'Sync not found.'}),true;return send(200,{state:run.state,error:run.priceError||(run.state==='failed'?run.error:null),prices:run.priceResult||null,events:run.events.slice(-8).map(e=>({type:e.type,text:e.text||e.name||e.command||'',detail:e.detail||''}))}),true}
  if(url.pathname==='/api/workspace/terminals'&&req.method==='GET')return send(200,{terminals:terminals.list(url.searchParams.get('projectId'))}),true
  if(url.pathname==='/api/workspace/terminal/open'&&req.method==='POST')return send(200,terminals.open(data.projectId,await store.folder(data.projectId))),true
  if(url.pathname==='/api/workspace/terminal/input'&&req.method==='POST'){terminals.input(data.id,data.text);return send(200,{ok:true}),true}
  if(url.pathname==='/api/workspace/terminal/read'&&req.method==='GET'){const id=url.searchParams.get('id'),after=Number(url.searchParams.get('after'))||0;return send(200,terminals.get(id).pty?await terminals.readPty(id,after,Math.min(25000,Number(url.searchParams.get('wait'))||0)):terminals.read(id,after)),true}
  if(url.pathname==='/api/workspace/terminal/keys'&&req.method==='POST'){terminals.keys(data.id,data.data);return send(200,{ok:true}),true}
  if(url.pathname==='/api/workspace/terminal/resize'&&req.method==='POST'){terminals.resize(data.id,data.cols,data.rows);return send(200,{ok:true}),true}
  if(url.pathname==='/api/workspace/terminal/close'&&req.method==='POST'){terminals.close(data.id);return send(200,{ok:true}),true}
  if(url.pathname==='/api/workspace/terminal/rename'&&req.method==='POST'){terminals.rename(data.id,data.name);return send(200,{ok:true}),true}
  if(url.pathname==='/api/workspace/terminal/interrupt'&&req.method==='POST')return send(200,terminals.interrupt(data.id)),true
  if(url.pathname==='/api/workspace/output/data'&&req.method==='POST'){const slug=String(data.slug||''),p=String(data.path||'');if(!/^[a-z0-9][a-z0-9-]*$/.test(slug)||!p.startsWith('outputs/'+slug+'/')||!/\.(csv|json)$/i.test(p)||p.includes('..'))throw Error('Pick a CSV or JSON file in this output.');
    const buf=Buffer.from(String(data.data||''),'base64');if(buf.length>12e6)throw Error('Use a file under 12 MB.');let csv;
    if(/\.(xlsx|xls)$/i.test(String(data.name||''))){const X=(await import('xlsx')).default||await import('xlsx');const wb=X.read(buf,{type:'buffer'});csv=X.utils.sheet_to_csv(wb.Sheets[wb.SheetNames[0]])}else csv=buf.toString('utf8').replace(/^\uFEFF/,'');
    let content=csv;if(p.endsWith('.json')){const X=(await import('xlsx')).default||await import('xlsx');const wb=X.read(csv,{type:'string'});content=JSON.stringify(X.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]]),null,2)+'\n'}
    await store.serialize(()=>store.apply(data.projectId,[{path:p,content}],'Edit '+p,{expected:data.expected}));return send(200,{csv}),true}
   if(url.pathname==='/api/workspace/asset'&&req.method==='POST'){const buf=Buffer.from(String(data.data||''),'base64');const name=await store.serialize(()=>store.writeAsset(data.projectId,String(data.path||''),buf,data.expected));return send(200,{path:name}),true}
  if(url.pathname==='/api/workspace/upload'&&req.method==='POST'){
   if(data.draftOwner!==undefined){
    await store.serialize(()=>draftUploads(personDir(dataDir,owner),data.draftOwner,data.draftIds));
    return send(200,{ok:true}),true
   }
   const types={'image/png':'.png','image/jpeg':'.jpg','image/webp':'.webp','image/gif':'.gif'};const docExt=(String(data.name||'').toLowerCase().match(/\.(pptx|docx|xlsx|xls|pdf|txt|md|csv|tsv|json|xml|yaml|yml|toml|ini|log|html|css|js|mjs|cjs|ts|tsx|jsx|py|rb|go|rs|java|kt|swift|c|h|cpp|cs|php|sh|ps1|sql|vue|svelte)$/)||[])[1];const ext=types[data.type]||(docExt?'.'+docExt:null);if(!ext)throw Error('Attach images (PNG, JPEG, WebP, GIF), PDFs, or text and code files.')
   const buf=Buffer.from(String(data.data||''),'base64');if(!buf.length||buf.length>8*1024*1024)throw Error('Attachments must be under 8 MB.');if(docExt==='pdf'&&buf.subarray(0,5).toString()!=='%PDF-')throw Error('That file is not a PDF.');const office=/^(pptx|docx|xlsx|xls)$/.test(docExt||'');if(office&&!(buf[0]===0x50&&buf[1]===0x4b||buf.length>=4&&buf.readUInt32LE(0)===0xe011cfd0))throw Error(data.name+' is not an Office document.');if(docExt&&docExt!=='pdf'&&!office&&buf.includes(0))throw Error(data.name+' is not a text file.');const id=randomUUID()+ext;await privateWrite(path.join(personDir(dataDir,owner),'uploads',id),buf,{flag:'wx'})
   return send(200,{id,name:String(data.name||'file').slice(0,80),type:data.type||'',size:buf.length,image:!docExt}),true}
  if(url.pathname==='/api/workspace/compare'&&req.method==='POST'){checkPrompt(data);store.chat(data.projectId,data.chatId);if(!Array.isArray(data.variants)||data.variants.length<2||data.variants.length>3)throw Error('Choose two or three models to compare.')
   for(const v of data.variants){if(v.provider===ENGINE)throw Error('Compare runs on Claude Code, Codex or Gemini CLI. Pick one of those for it.');if(!PROVIDERS.includes(v.provider))throw Error('Choose a connected provider.');checkModel(v)}
   await addUserMessage({...data,mode:'compare'});return send(202,await multi.compare({projectId:data.projectId,chatId:data.chatId,prompt:data.prompt.trim()+(await resolveDocs(data.attachments,owner)).text,variants:data.variants,mode:data.mode})),true}
  if(url.pathname==='/api/workspace/compare/keep'&&req.method==='POST'){if(busy(data.projectId))throw Error('Wait for the AI to finish first.');return send(200,await multi.keep(data)),true}
  if(url.pathname==='/api/workspace/team'&&req.method==='POST'){checkPrompt(data);store.chat(data.projectId,data.chatId);if(busy(data.projectId))throw Error('This project already has an AI run in progress.')
   for(const v of [data.planner,data.builder]){if(v?.provider===ENGINE)throw Error('Team runs on Claude Code, Codex or Gemini CLI. Pick one of those for it.');if(!v||!PROVIDERS.includes(v.provider))throw Error('Choose the planner and builder.');checkModel(v)}if(data.mode&&!MODES.includes(data.mode))throw Error('Unknown permission mode.')
   await addUserMessage({...data,mode:'team'});return send(202,multi.team({projectId:data.projectId,chatId:data.chatId,prompt:data.prompt.trim()+(await resolveDocs(data.attachments,owner)).text,planner:data.planner,builder:data.builder,mode:data.mode||'ask'})),true}
  if(url.pathname==='/api/workspace/agent'&&req.method==='POST'){
   const run=await sendTurn(data,{owner,by:who?.uid,act:process.env.CBA_ONLINE?String(req.headers['x-aq-act']||'').slice(0,400):''});
   return send(202,{...run.view(),helperId}),true}
  // outputs: list, export, and the app tool server's calls
  if(url.pathname==='/api/workspace/outputs'&&req.method==='GET'){const id=url.searchParams.get('projectId');const list=await listOutputs(await store.folder(id));const versions=store.project(id).versions||[];
   return send(200,{outputs:list.map(o=>({...o,versions:versions.filter(v=>v.files.some(f=>f.startsWith('outputs/'+o.slug+'/'))).slice(0,30).map(v=>({id:v.id,label:v.label,time:v.time}))}))}),true}
  if(url.pathname==='/api/workspace/output/export'&&req.method==='GET'){const id=url.searchParams.get('projectId'),slug=checkSlug(url.searchParams.get('slug')),format=url.searchParams.get('format');
   const folder=await store.folder(id),o=(await listOutputs(folder)).find(x=>x.slug===slug);if(!o)throw Error('That output no longer exists.');const base=path.join(folder,'outputs',slug),ds=await projectDS(id,person);
   const name=(o.title.replace(/[^\p{L}\p{N} ._-]/gu,'').trim()||slug).slice(0,60);let buf,type,ext;
   if(o.kind==='deck'){let deck;try{deck=JSON.parse(await readFile(path.join(base,o.entry),'utf8'))}catch{throw Error('The deck file is not valid JSON yet. Wait for the AI to finish writing it.')}
    if(format==='pptx'){buf=await deckPptx(base,deck,ds);type='application/vnd.openxmlformats-officedocument.presentationml.presentation';ext='pptx'}
    else if(format==='pdf'){buf=await deckFile(root,base,deck,ds,'pdf');type='application/pdf';ext='pdf'}
    else if(format==='png'){const n=Math.max(0,Number(url.searchParams.get('slide'))||0);buf=await deckFile(root,base,deck,ds,'png',n);type='image/png';ext='png'}
    else if(format==='json'){buf=Buffer.from(JSON.stringify(deck,null,2));type='application/json';ext='json'}}
   else if(o.entry.endsWith('.md')){const md=await readFile(path.join(base,o.entry),'utf8');
    if(format==='docx'){buf=await docDocx(md,o.title,ds,path.dirname(path.join(base,o.entry)));type='application/vnd.openxmlformats-officedocument.wordprocessingml.document';ext='docx'}
    else if(format==='pdf'){buf=await docPdf(root,md,o.title,ds,path.dirname(path.join(base,o.entry)));type='application/pdf';ext='pdf'}
    else if(format==='md'){buf=Buffer.from(md);type='text/markdown; charset=utf-8';ext='md'}}
   else{const page=previewOrigin('127.0.0.1:'+(Number(new URL(appUrl()).port)))+'/preview/'+id+'/'+o.path;
    if(format==='chart'){const n=Number(url.searchParams.get('chart'))||0;buf=await printUrl(page+'?cba-chart='+n,'png',{width:1200,height:760});type='image/png';ext='png'}
    else if(format==='frame'){const w=Math.max(200,Math.min(4000,Number(url.searchParams.get('w'))||1440)),h=Math.max(200,Math.min(4000,Number(url.searchParams.get('h'))||900));const pdf=url.searchParams.get('as')==='pdf';buf=await printUrl(page+'?cba-frame='+(Number(url.searchParams.get('frame'))||0),pdf?'pdf':'png',{width:w,height:h});type=pdf?'application/pdf':'image/png';ext=pdf?'pdf':'png'}
    else if(format==='pdf'||format==='png'){buf=await printUrl(page,format);type=format==='pdf'?'application/pdf':'image/png';ext=format}
    else if(format==='html'){buf=await readFile(path.join(base,o.entry));type='text/html; charset=utf-8';ext='html'}
    else if(format==='xlsx'){const {readdir}=await import('node:fs/promises');const csvs=(await readdir(base)).filter(n=>/\.csv$/i.test(n)).slice(0,10);if(!csvs.length)throw Error('This output has no data table (CSV) to export.');
     const X=await import('xlsx');const wb=X.utils.book_new();for(const n of csvs){const sheet=X.read(await readFile(path.join(base,n),'utf8'),{type:'string'}).Sheets.Sheet1;X.utils.book_append_sheet(wb,sheet,n.replace(/\.csv$/i,'').slice(0,31))}
     buf=X.write(wb,{type:'buffer',bookType:'xlsx'});type='application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';ext='xlsx'}}
   if(!buf)throw Error('That download is not available for this kind of output.');
   res.writeHead(200,{'Content-Type':type,'Content-Disposition':"attachment; filename*=UTF-8''"+encodeURIComponent(name+'.'+ext),'Cache-Control':'no-store'});res.end(buf);return true}
  if(url.pathname==='/api/workspace/app-tool'&&req.method==='POST'){if(!isLoopback(req.socket.remoteAddress))throw Error('App tools only run from the computer itself.');const run=agents.get(String(data.run||''));if(!run||!live(run))throw Error('App tools only work during a run.');
   if(data.op==='show'){const slug=checkSlug(data.slug);const o=(await listOutputs(run.cwd||await store.folder(run.projectId))).find(x=>x.slug===slug);showOutput(run,o||{slug,title:slug.replace(/-/g,' '),kind:run.kind});return send(200,{title:o?.title||slug}),true}
   if(data.op==='next'){const actions=(Array.isArray(data.actions)?data.actions:[]).slice(0,2).map(a=>({label:String(a?.label||'').slice(0,40),message:String(a?.message||'').slice(0,400)})).filter(a=>a.label&&a.message);
    if(run.nextEvent)run.update(run.nextEvent,{recap:String(data.recap||'').slice(0,600),actions});else run.nextEvent=run.emit({type:'next',recap:String(data.recap||'').slice(0,600),actions});return send(200,{ok:true}),true}
   if(data.op==='publish'){const p=store.project(run.projectId),cur=liveJobs.get(p.id);
    if(cur?.state==='sending')return send(200,{message:'A publish of this project is already being sent. Call publish_status.'}),true;
    const job={state:'sending',at:Date.now()};liveJobs.set(p.id,job);
    let result;
    // An update keeps the site's audience. "Only the team" is a limit, also when the site has to be made again.
    try{result=await publishToLive(p,{name:data.name,slug:data.slug,db:data.db,visibility:p.live&&data.visibility!=='private'?undefined:data.visibility},process.env.CBA_ONLINE?run.act||'':'')}
    catch(e){liveJobs.delete(p.id);throw e}
    if(result.ask){
     const {files,leftOut,missing,removed}=result.ask;
     const message=[files.length&&'Possible keys in '+files.join(', ')+'.',missing.length&&'Missing page files: '+missing.join(', ')+'.',
      removed.length&&'Previously published files missing: '+removed.join(', ')+'.',Object.values(leftOut).flat().length&&'Left out: '+Object.values(leftOut).flat().join(', ')+'.','Ask the person to review these files in Publish. Nothing uploaded.'].filter(Boolean).join(' ');
     Object.assign(job,{state:'failed',error:message});return send(200,{message}),true}
    run.emit({type:'tool',name:'Publishing to Live',detail:p.name,status:'completed'});
    const sending=result.upload().then(a=>Object.assign(job,{state:'building',id:a.id,url:a.url,visibility:a.visibility||p.live.visibility}),e=>Object.assign(job,{state:'failed',error:e.message}));
    let notice='';
    if(data.visibility){
     await sending;if(job.error)return send(200,{message:job.error}),true;
     if(data.visibility!==job.visibility)notice='The site stays '+job.visibility+'. The person can change who sees it in Publish. '}
    return send(200,{message:notice+'Publishing started. Call publish_status in about 20 seconds, and keep calling it until it says live or failed.'}),true}
   if(data.op==='publish-status'){const p=store.project(run.projectId),job=liveJobs.get(p.id)||(p.live?{state:'building',id:p.live.id,url:p.live.url}:null);if(!job)return send(200,{state:'none',message:'This project has not been published. Call publish_app.'}),true;
    if(job.id&&job.state!=='failed'){const r=await aqeelos.live('status',{id:job.id},process.env.CBA_ONLINE?run.act||'':'').catch(e=>({status:job.state,error:e.message}));job.state=r.status||job.state;if(r.url)job.url=r.url;job.error=r.error||''}
    return send(200,{state:job.state,url:job.url||'',error:job.error||''}),true}
   if(data.op==='ds')return send(200,{designSystem:await projectDS(run.projectId,personalId(run.pairing,run.by))}),true;
   if(data.op==='chapter'){const title=String(data.title||'').replace(/\s+/g,' ').trim().slice(0,60);if(!title)throw Error('Give the chapter a title.');(run.chapters??=[]).push(title);run.emit({type:'chapter',title});return send(200,{ok:true}),true}
   if(data.op==='save-ds'){const saved=await library(personalId(run.pairing,run.by)).save({...data.designSystem,id:undefined});const p=store.project(run.projectId);p.settings={...(p.settings||{}),designSystem:saved.id};await store.serialize(()=>store.persist());run.emit({type:'tool',name:'Design system · saved',detail:saved.name+' (now used by this project)',status:'completed'});return send(200,{name:saved.name}),true}
   if(data.op==='remember'){const fact=String(data.fact||'').replace(/\s+/g,' ').trim().slice(0,300);if(!fact)throw Error('Nothing to remember.');if(/(api[_-]?key|password|secret|token)\s*[:=]/i.test(fact))throw Error('Secrets are never saved to memory.');
    const scope=data.scope==='global'?'global':run.projectId;const now=await readMemory(scope,owner);if(!now.split('\n').some(l=>l.replace(/^- /,'').trim().toLowerCase()===fact.toLowerCase()))await writeMemory(scope,(now.trim()?now.trim()+'\n':'')+'- '+fact+'\n',owner);
    run.emit({type:'tool',name:'Memory · saved'+(scope==='global'?' for every project':' for this project'),detail:fact,status:'completed'});return send(200,{ok:true}),true}
   throw Error('Unknown app tool.')}
  if(url.pathname==='/api/workspace/output/comments'){const id=req.method==='GET'?url.searchParams.get('projectId'):data.projectId,slug=checkSlug(req.method==='GET'?url.searchParams.get('slug'):data.slug);store.project(id);
   const file=path.join(root,'data','comments',id,slug+'.json');
   if(req.method==='GET'){let list=[];try{list=JSON.parse(await readFile(file,'utf8'))}catch{}return send(200,{comments:list}),true}
   const list=(Array.isArray(data.comments)?data.comments:[]).slice(0,100).map(c=>({quote:String(c?.quote||'').slice(0,500),text:String(c?.text||'').slice(0,400),time:Number(c?.time)||Date.now()})).filter(c=>c.text);
   await privateWrite(file,JSON.stringify(list));return send(200,{comments:list}),true}
  if(url.pathname==='/api/workspace/memory'){const scope=(req.method==='GET'?url.searchParams.get('scope'):data.scope)||'global';if(scope!=='global')store.project(scope);
   if(req.method==='GET')return send(200,{text:await readMemory(scope,owner)}),true;if(typeof data.text!=='string'||data.text.length>20000)throw Error('Memory must be under 20,000 characters.');await store.serialize(async()=>{
    if(scope!=='global'&&!process.env.CBA_ONLINE)ownProject(store.project(scope),owner);
    await writeMemory(scope,data.text,owner);
    const earlier=store.state.assumed?.projects;
    if(earlier?.[scope]){delete earlier[scope];await store.persist()}
   });return send(200,{ok:true}),true}
  if(url.pathname==='/api/workspace/output/delete'&&req.method==='POST'){if(busy(data.projectId))throw Error('Wait for the AI to finish first.');const slug=checkSlug(data.slug);
   if(!data.token)throw Error('Reload Code in your browser to review the files before deleting this output.');
   const deleted=await store.serialize(async()=>{const {files,token}=await outputDeletion(data.projectId,slug);
    if(token!==data.token)throw Error('The output changed. Review it again.');
    await store.change(data.projectId,files,'Delete output '+slug,{requireExpected:true});return files.length});
   await rm(path.join(root,'data','comments',data.projectId,slug+'.json'),{force:true});return send(200,{deleted}),true}
  if(url.pathname==='/api/workspace/output/copy'&&req.method==='POST'){if(busy(data.projectId))throw Error('Wait for the AI to finish first.');const slug=checkSlug(data.slug);
   const {realpath,symlink,rename}=await import('node:fs/promises'),from=path.join(await store.folder(data.projectId),'outputs',slug);
   if(await realpath(from)!==from||!(await lstat(from)).isDirectory())throw Error('Choose an output folder without a linked parent.');
   // Resolve every link before creating the copy. Rebuild links last, relative
   // to their copied targets, including absolute links and chains of links.
   const links=new Map();
   for(const e of await readdir(from,{recursive:true,withFileTypes:true})){
    if(e.isDirectory()||e.isFile())continue;
    const src=path.join(e.parentPath,e.name),name=path.relative(from,src),target=e.isSymbolicLink()&&await realpath(src).catch(()=>null);
    const rel=target&&path.relative(from,target);
    if(!target||path.isAbsolute(rel)||rel==='..'||rel.startsWith('..'+path.sep))throw Error('Check the link '+name+'. It needs a target inside this output.');
    links.set(name,{rel,type:(await lstat(target)).isDirectory()?'dir':'file'})}
   const base=slug.replace(/-copy(-\d+)?$/,'')+'-copy';let to=base,n=1,dest;
   for(;;){dest=path.join(path.dirname(from),to);try{await makeDir(dest);break}catch(e){if(e.code!=='EEXIST')throw e;to=base+'-'+(++n)}}
   const filter=src=>!links.has(path.relative(from,src));
   for(const name of await readdir(from))await cp(path.join(from,name),path.join(dest,name),{recursive:true,force:false,errorOnExist:true,filter});
   for(const [name,{rel,type}] of links){
    const link=path.join(dest,name),target=path.join(dest,rel);
    await symlink(path.relative(path.dirname(link),target)||'.',link,type)}
   const meta=path.join(dest,links.get('output.json')?.rel??'output.json');
   let m;try{m=JSON.parse(await readFile(meta,'utf8'))}catch{}
   if(m){if(await realpath(meta)!==meta)throw Error('The metadata link changed. Check the copy.');
    m.title=String(m.title||slug).replace(/ \(copy( \d+)?\)$/,'')+(n>1?' (copy '+n+')':' (copy)');
    const tmp=meta+'.'+randomUUID();await writeFileAsync(tmp,JSON.stringify(m,null,2),{flag:'wx'});await rename(tmp,meta)}
   return send(200,{slug:to}),true}
  if(url.pathname==='/api/workspace/outputs/search'&&req.method==='GET'){const folder=await store.folder(url.searchParams.get('projectId')),q=String(url.searchParams.get('q')||'').trim().toLowerCase().slice(0,80);if(q.length<2)return send(200,{results:[]}),true;const {readFile:rf,readdir:rd}=await import('node:fs/promises');const results=[];
   for(const o of await listOutputs(folder)){const dir=path.join(folder,'outputs',o.slug);let names=[];try{names=(await rd(dir,{recursive:true})).filter(n=>/\.(md|json|html|csv|txt)$/i.test(n)&&!/output\.json$/.test(n)).slice(0,40)}catch{}let hit=o.title.toLowerCase().includes(q)?{where:'title',snippet:o.title}:null;
    for(const n of names){if(hit&&hit.where!=='title')break;let t='';try{t=await rf(path.join(dir,n),'utf8')}catch{continue}if(t.length>600000)t=t.slice(0,600000);if(/\.html$/i.test(n))t=t.replace(/<(script|style)[\s\S]*?<\/\1>/gi,' ').replace(/<[^>]+>/g,' ');if(/\.json$/i.test(n))t=t.replace(/"[\w-]+":/g,' ').replace(/[{}\[\]",]/g,' ');t=t.replace(/\s+/g,' ');const i=t.toLowerCase().indexOf(q);if(i>=0){hit={where:n,snippet:(i>40?'…':'')+t.slice(Math.max(0,i-40),i+q.length+70).trim()+'…'};break}}
    if(hit)results.push({slug:o.slug,title:o.title,kind:o.kind,...hit});if(results.length>=40)break}return send(200,{results}),true}
  if(url.pathname==='/api/workspace/output/shares'&&req.method==='GET'){const list=await readShares();const id=url.searchParams.get('projectId'),slug=url.searchParams.get('slug');return send(200,{shares:Object.entries(list).filter(([,s])=>s.projectId===id&&(!slug||s.slug===slug)).map(([token,s])=>({token,...s}))}),true}
  if(url.pathname==='/api/workspace/output/share'&&req.method==='POST'){const slug=checkSlug(data.slug),had=data.token?(await readShares())[String(data.token)]:null;if(data.token&&!(had?.projectId===data.projectId&&had.slug===slug))throw Error('Unknown link.');
   const token=had?String(data.token):randomUUID().replace(/-/g,''),o=await makeShare(token,data.projectId,slug);
   const list=await readShares();list[token]={projectId:data.projectId,slug,title:o.title,time:Date.now(),live:data.live??had?.live??false};await writeShares(list);return send(200,{token,path:'/share/'+token+'/'}),true}
  if(url.pathname==='/api/workspace/output/unshare'&&req.method==='POST'){const token=String(data.token||'');if(!/^[0-9a-f]{32}$/.test(token))throw Error('Unknown link.');const list=await readShares();delete list[token];await writeShares(list);const {rm}=await import('node:fs/promises');await rm(path.join(root,'data','shares',token),{recursive:true,force:true});return send(200,{ok:true}),true}
  if(url.pathname==='/api/workspace/mcp/test'&&req.method==='POST'){if(!isLoopback(req.socket.remoteAddress))throw Error('Tool servers: '+HOST_ONLY);const m=((await readSettings()).mcpServers||[]).find(x=>x.name===String(data.name||''));if(!m)throw Error('Save the tool server first, then test it.');
   const result=await new Promise(resolve=>{let out='',err='',done=false;const win=process.platform==='win32',q=x=>win&&/[\s"&|<>^]/.test(x)?'"'+String(x).replace(/"/g,'\\"')+'"':x;const child=spawn(q(m.command),(m.args||[]).map(q),{env:{...env,...(m.env||{})},shell:win,windowsHide:true});const end=r=>{if(done)return;done=true;try{child.kill()}catch{}resolve(r)};
    const t=setTimeout(()=>end({ok:false,error:'No answer within 40 seconds. The first start can be slow while npx downloads it; try again.'+(err?' '+err.trim().slice(-300):'')}),40000);
    child.on('error',e=>{clearTimeout(t);end({ok:false,error:e.message})});child.stderr.on('data',d=>{err=(err+d).slice(-2000)});child.on('exit',c=>{clearTimeout(t);end({ok:false,error:'It stopped (exit '+c+'). '+err.trim().slice(-400)})});
    child.stdout.on('data',d=>{out+=d;let i;while((i=out.indexOf('\n'))>=0){const line=out.slice(0,i);out=out.slice(i+1);let msg;try{msg=JSON.parse(line)}catch{continue}
     if(msg.id===1){child.stdin.write(JSON.stringify({jsonrpc:'2.0',method:'notifications/initialized'})+'\n');child.stdin.write(JSON.stringify({jsonrpc:'2.0',id:2,method:'tools/list',params:{}})+'\n')}
     else if(msg.id===2){clearTimeout(t);end(msg.error?{ok:false,error:msg.error.message}:{ok:true,tools:(msg.result?.tools||[]).map(x=>x.name).slice(0,60)})}}});
    child.stdin.on('error',()=>{});child.stdin.write(JSON.stringify({jsonrpc:'2.0',id:1,method:'initialize',params:{protocolVersion:'2025-06-18',capabilities:{},clientInfo:{name:'code-by-aqeel',version:'0.2.0'}}})+'\n')});
   mcpHealth.set(m.name,{...result,time:Date.now()});return send(200,result),true}
  if(url.pathname==='/api/workspace/mcp/health'&&req.method==='GET')return send(200,{health:Object.fromEntries(mcpHealth)}),true;
  // SKILL-05: install a bundle (skills + tool servers + saved prompts) from a JSON file
  if(url.pathname==='/api/workspace/bundle'&&req.method==='POST'){if(!isLoopback(req.socket.remoteAddress))throw Error('Bundles: '+HOST_ONLY);const b=data.bundle||{},added=[];await editSettings(async s=>{
   for(const k of (Array.isArray(b.skills)?b.skills:[]).slice(0,30)){const name=String(k.name||'').toLowerCase().replace(/[^a-z0-9-]+/g,'-').slice(0,40);if(!name||typeof k.content!=='string')continue;const dir=path.join(root,'data','skills',name);await privateDir(dir);const body=k.content.startsWith('---')?k.content:'---\nname: '+name+'\ndescription: '+String(k.description||'').replace(/\n/g,' ').slice(0,300)+'\n---\n\n'+k.content;await privateWrite(path.join(dir,'SKILL.md'),body.slice(0,100000));added.push('skill '+name)}
   const servers=(Array.isArray(b.mcpServers)?b.mcpServers:[]).slice(0,12).filter(m=>m&&/^[a-z][\w-]{0,40}$/i.test(m.name||'')&&typeof m.command==='string'&&!(s.mcpServers||[]).some(x=>x.name===m.name)).map(m=>({name:m.name,service:String(m.service||m.name).slice(0,40),account:'',command:m.command.slice(0,300),args:(Array.isArray(m.args)?m.args:[]).map(String).slice(0,30),env:Object.fromEntries(Object.keys(m.env||{}).filter(k=>/^[A-Z_][A-Z0-9_]*$/i.test(k)).map(k=>[k,''])),enabled:false,permission:'ask'}));
   if(servers.length){s.mcpServers=[...(s.mcpServers||[]),...servers];added.push(...servers.map(m=>'tool server '+m.name+' (off until you add its keys)'))}
   const prompts=(Array.isArray(b.prompts)?b.prompts:[]).slice(0,30).filter(p=>p&&/^[\w-]{1,40}$/.test(p.name||'')&&typeof p.text==='string').map(p=>({name:p.name,description:String(p.description||'').slice(0,200),text:p.text.slice(0,8000)}));if(prompts.length){s.prompts=[...(s.prompts||[]).filter(x=>!prompts.some(p=>p.name===x.name)),...prompts];added.push(...prompts.map(p=>'command /'+p.name))}
   },person);return send(200,{added}),true}
  // SHIP-03: deploy to Dokploy (the app's Dokploy URL and API key live in settings; each project picks its application)
  if(url.pathname==='/api/workspace/deploy'&&req.method==='POST'){const s=await readSettings(),p=store.project(data.projectId),appId=p.settings?.dokployApp;if(!s.dokploy?.url||!s.dokploy?.key)throw Error('Add your Dokploy address and API key in Settings › Deploy first.');if(!appId)throw Error('Choose this project\'s Dokploy application in its settings first.');
   const r=await fetch(s.dokploy.url.replace(/\/+$/,'')+'/api/application.deploy',{method:'POST',headers:{'Content-Type':'application/json','x-api-key':s.dokploy.key},body:JSON.stringify({applicationId:appId})});if(!r.ok)throw Error('Dokploy said: '+(await r.text()).slice(0,300));return send(200,{ok:true}),true}
  if(url.pathname==='/api/workspace/deploy/status'&&req.method==='GET'){const s=await readSettings(),p=store.project(url.searchParams.get('projectId')),appId=p.settings?.dokployApp;if(!s.dokploy?.url||!s.dokploy?.key||!appId)return send(200,{configured:false}),true;
   const r=await fetch(s.dokploy.url.replace(/\/+$/,'')+'/api/deployment.all?applicationId='+encodeURIComponent(appId),{headers:{'x-api-key':s.dokploy.key}});if(!r.ok)throw Error('Dokploy said: '+(await r.text()).slice(0,300));const list=await r.json();return send(200,{configured:true,deployments:(Array.isArray(list)?list:[]).slice(0,8).map(d=>({status:d.status,title:d.title,created:d.createdAt}))}),true}
  // design systems
  if(url.pathname==='/api/workspace/design-systems'&&req.method==='GET')return send(200,{designSystems:await designs.list()}),true;
  if(url.pathname==='/api/workspace/design-system'&&req.method==='POST')return send(200,await designs.save(data)),true;
  if(url.pathname==='/api/workspace/design-system/delete'&&req.method==='POST'){await designs.remove(String(data.id||''));return send(200,{ok:true}),true}
  if(url.pathname==='/api/workspace/design-system/from-url'&&req.method==='POST'){const u=String(data.url||'').trim();if(!/^https?:\/\/[^\s]+$/i.test(u)&&!/^[\w.-]+\.[a-z]{2,}(\/\S*)?$/i.test(u))throw Error('Enter a website address.');const full=/^https?:/i.test(u)?u:'https://'+u;
   const tab=await browser.newTab(full,'user');try{await browser.waitLoad(12000);await new Promise(r=>setTimeout(r,800));const raw=await browser.eval(EXTRACT_SCRIPT);return send(200,dsFromPage(raw,full)),true}
   finally{try{await browser.closeTab(tab?.tab||browser.target,'user')}catch{}}}
  if(url.pathname==='/api/workspace/agent/text'&&req.method==='GET'){
   res.setHeader?.('cache-control','private, no-store');
   if(process.env.CBA_ONLINE)return send(403,{error:'Open this on the paired computer.'}),true;
   const q=url.searchParams;return send(200,control.exact(q.get('projectId'),q.get('chatId'),q.get('item'))),true}
  if(url.pathname==='/api/workspace/agent'&&req.method==='GET'){const run=agents.get(url.searchParams.get('id'));if(run&&url.searchParams.has('review'))return send(200,run.review(url.searchParams.get('review'),Number(url.searchParams.get('offset')))),true;const view=control.view(url.searchParams.get('id'),Number(url.searchParams.get('after'))||0);
   return send(view?200:404,view||{error:'Run not found.'}),true}
  if(url.pathname==='/api/workspace/agents'&&req.method==='GET'){const id=url.searchParams.get('projectId');return send(200,{runs:[...agents.values()].filter(r=>r.projectId===id&&live(r)&&!r.silent).map(r=>({id:r.id,chatId:r.chatId,provider:r.provider}))}),true}
  if(url.pathname==='/api/workspace/agent/decide'&&req.method==='POST'){const run=agents.get(data.id);if(!run)throw Error('Run not found.');await run.decide(data.approval,data.decision,data);return send(200,{ok:true}),true}
  if(url.pathname==='/api/workspace/agent/steer'&&req.method==='POST'){
   if(data.after||data.cancelAfter||data.editAfter||data.resume)return send(200,await afterRequest(data,owner)),true;
   if(!process.env.CBA_ONLINE&&(agents.get(data.id)?.provider===ENGINE||!agents.has(data.id)&&data.sendId))return send(200,await control.steer(data)),true;
   if(await managedComputer(aqeelos))throw Error('Use After to send your message. '+managedHint);
   checkPrompt(data);const run=agents.get(data.id);if(!run||!live(run))throw Error('The AI already finished. Send this as a new message.');{const a=process.env.CBA_ONLINE?String(req.headers['x-aq-act']||'').slice(0,400):'';if(a&&aqeelos?.noteAct(a)&&a.split('.')[0]===String(run.act||'').split('.')[0])run.act=a}   // a later message keeps the run acting as the same person on a fresh note
   if(run.provider===ENGINE&&!process.env.CBA_ONLINE)throw Error('Update Code to send after this turn. Your message was not sent.');if(run.steer)await run.steer(data.prompt.trim());else{(run.queue??=[]).push(data.prompt.trim());run.emit({type:'steer',text:data.prompt.trim(),queued:true})}
   await store.serialize(async()=>{store.chat(run.projectId,run.chatId).messages.push({role:'user',text:data.prompt.trim(),steered:true,time:Date.now()});await store.persist()});return send(200,{ok:true}),true}
  if(url.pathname==='/api/workspace/agent/answer'&&req.method==='POST')return send(200,await control.answer(data)),true;
  if(url.pathname==='/api/workspace/chat/compact'&&req.method==='POST'){const ch=store.chat(data.projectId,data.chatId);if(busy(data.projectId))throw Error('Wait for the AI to finish first.');const provider=PROVIDERS.includes(data.provider)?data.provider:'claude'
   if(provider==='gemini'||data.provider===ENGINE)throw Error((data.provider===ENGINE?'aqeelOS':'Gemini')+' compresses its own context when it gets full.')
   if(!ch.sessions?.[provider])throw Error('There is no '+label(provider)+' session in this chat to compact yet.')
   const run=startAgent({projectId:data.projectId,chatId:data.chatId,provider,model:data.model||'',effort:'',mode:'plan',compact:provider==='codex',silent:true,prompt:'/compact',fullPrompt:'/compact'});return send(202,{id:run.id}),true}
  if(url.pathname==='/api/workspace/agent/stop'&&req.method==='POST')return send(200,control.stop(data)),true;
  if(url.pathname==='/api/workspace/command'&&req.method==='POST'){
   if(typeof data.command!=='string'||!data.command.trim()||data.command.length>4000)throw Error('Enter a command up to 4,000 characters.');
   const cwd=await store.folder(data.projectId);if([...commands.values()].some(c=>c.state==='running'))throw Error('A command is already running.');
   const job={id:randomUUID(),projectId:data.projectId,state:'running',output:platform.shell('').prompt+' '+data.command+'\n'};commands.set(job.id,job);
   const sh=platform.shell(data.command);const child=spawn(sh.exe,sh.args,{cwd,env,windowsHide:true,shell:false});
   const append=d=>{job.output=(job.output+d.toString()).slice(-50000)};child.stdout.on('data',append);child.stderr.on('data',append);child.stdin.end();let timer;const finish=(code,error)=>{if(job.state!=='running')return;clearTimeout(timer);job.state=code===0?'complete':'failed';job.output+='\n'+(error||'Exited with code '+code);job.finishedAt=Date.now()};child.on('error',e=>finish(-1,e.message));child.on('close',code=>finish(code));timer=setTimeout(()=>{finish(-1,'Command timed out after 3 minutes.');child.kill()},180000);timer.unref();job.stop=()=>{finish(-1,'Stopped.');child.kill()};return send(202,{id:job.id}),true;
  }
  if(url.pathname==='/api/workspace/command'&&req.method==='GET'){const j=commands.get(url.searchParams.get('id'));return send(j?200:404,j?{id:j.id,state:j.state,output:j.output}:{error:'Command not found.'}),true}
  if(url.pathname==='/api/workspace/command/stop'&&req.method==='POST'){const j=commands.get(data.id);if(!j)throw Error('Command not found.');j.stop();return send(200,{stopped:true}),true}
  send(404,{error:'Workspace route not found.'});return true;
 };
 // Clean exceptions from Git tools and hooks before the desktop or relay sees them.
 const dispatch=async(req,res,url,send)=>{
  try{return await handle(req,res,url,send)}
  catch(e){
   if(Object.hasOwn(approvalReasons,e.code))return send(e.status||409,{code:e.code,reason:e.code,error:e.message}),true;
   if(['busy','changed','catalog_offline','update_server','update_helper'].includes(e.code))return send(e.status||409,{code:e.code,error:e.message}),true;
   if(!/^\/api\/workspace\/(git|github|team)(\/|$)/.test(url.pathname))throw e;
   throw Object.assign(Error(diagnostic(e.message)),{status:e.status,code:e.code});
  }
 };
 return Object.assign(dispatch,{freshShare});
}

