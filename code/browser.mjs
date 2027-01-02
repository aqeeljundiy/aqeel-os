// Side browser: the computer's own Chrome (or Edge), a normal browser window kept out of view, driven over the DevTools
// protocol, with one profile per project (its .aqeelos/browser folder: cookies, sign-ins, history, site permissions). The UI shows a live screencast
// and forwards mouse/keyboard; the AI uses the same page through browser-mcp.mjs (navigate, snapshot, click…).
// Guarded for the AI: it may only open this computer's own pages (previews, dev servers) and the sites the person
// allowed; it works in one view (links that open a new tab or window open here, it can't make or switch tabs); no
// downloads; while it works the page shows a frame, a status line and a cursor that moves to what it clicks; and the
// person can take over at any time (the AI is told to wait) and hand back.
import {createHash} from 'node:crypto';
import {spawn} from 'node:child_process';
import {AsyncLocalStorage} from 'node:async_hooks';
// which actions are the AI's: they go to the AI's own tab, so the person can use other tabs at the same time
export const AI=new AsyncLocalStorage();
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import path from 'node:path';
import {findBrowser,killTree,pickFile} from './platform.mjs';
import {appendFile,access as fsAccess} from 'node:fs/promises';
import {freePort} from './devservers.mjs';

// Viewport presets; "mobile" also turns on touch and a phone user agent so sites serve their mobile layout.
export const PRESETS={desktop:{width:1440,height:900,mobile:false},laptop:{width:1280,height:800,mobile:false},tablet:{width:768,height:1024,mobile:true},mobile:{width:390,height:844,mobile:true}};
const MOBILE_UA='Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Mobile Safari/537.36';
const SCHEMES=new Set(['light','dark','system']);

// A path in the project (index.html, /about.html, outputs/menu/) is a page of its live preview.
export function projectPage(u,preview){u=String(u||'').trim();if(!preview||!u||/^[a-z][a-z0-9+.-]*:|^\d+(\.\d+){3}([:/]|$)|^[^/?#]+\.[a-z]{2,}\//i.test(u))return u;
 return /^(\.?|outputs)\//.test(u)||/^[\w./-]+\.html?([?#]|$)/i.test(u)||!/\.[a-z]{2,}(\/|$)/i.test(u)?preview+u.replace(/^\.?\//,''):u}
// What the address bar accepts: full http(s) URLs, local addresses, bare domains, otherwise a web search.
// why a page did not open, for a person; a code nobody translated stays as it is
const NO_PAGE=[[/CONNECTION_REFUSED/,'Nothing answers at this address.'],[/NAME_NOT_RESOLVED/,'This address was not found.'],[/INTERNET_DISCONNECTED/,'This computer is offline.'],[/ERR_[A-Z_]*TIMED_OUT|Page\.navigate timed out/,'The site does not answer.'],[/ERR_(CERT|SSL)/,'The connection to this site is not safe.'],[/ERR_ABORTED/,'The page stopped before it opened.']];
const noPage=m=>NO_PAGE.find(([re])=>re.test(m))?.[1]||String(m).replace(/^net::ERR_([A-Z_]+)$/,(_,w)=>'This page cannot be opened ('+w.toLowerCase().replaceAll('_',' ')+').');
export function normalizeUrl(input){const s=String(input||'').trim();if(!s)throw Error('Enter an address.');
 if(/^https?:\/\//i.test(s)||s==='about:blank')return s;
 if(/^[a-z][a-z0-9+.-]*:/i.test(s)&&!/^(localhost|127\.0\.0\.1)(:\d+)/i.test(s))throw Error('Only http and https pages can be opened.');
 if(/^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?(\/|$)/i.test(s))return 'http://'+s;
 if(/^[\w-]+(\.[\w-]+)+(:\d+)?(\/\S*)?$/.test(s))return 'https://'+s;
 return 'https://www.google.com/search?q='+encodeURIComponent(s)}

// the layer drawn over the page while the AI works (frame, status line, cursor), and moving its cursor
const OVERLAY=`(()=>{if(window.__cbaOv)return;const h=document.createElement('cba-ai-layer');h.style.cssText='all:initial;position:fixed;inset:0;z-index:2147483647;pointer-events:none';const r=h.attachShadow({mode:'closed'});
r.innerHTML='<style>*{box-sizing:border-box;font-family:"Plus Jakarta Sans",system-ui,sans-serif}.g{position:fixed;inset:0;box-shadow:inset 0 0 0 3px rgba(37,99,235,.55),inset 0 0 40px rgba(37,99,235,.16);opacity:0;transition:opacity .3s}.on .g{opacity:1}.p{position:fixed;left:50%;bottom:18px;transform:translate(-50%,12px);opacity:0;background:#111;color:#fff;border-radius:999px;padding:7px 14px;font-size:13px;white-space:nowrap;max-width:80vw;overflow:hidden;text-overflow:ellipsis;transition:opacity .3s,transform .3s;box-shadow:0 10px 30px -10px rgba(0,0,0,.5)}.on .p{opacity:1;transform:translate(-50%,0)}.c{position:fixed;left:0;top:0;width:22px;height:22px;opacity:0;transition:transform .45s cubic-bezier(.4,0,.2,1),opacity .3s;filter:drop-shadow(0 2px 3px rgba(0,0,0,.35))}.on .c.s{opacity:1}.c span{position:absolute;left:17px;top:18px;background:#2563eb;color:#fff;font-size:11px;font-weight:600;border-radius:999px;padding:2px 8px}.rp{position:fixed;width:10px;height:10px;margin:-5px 0 0 -5px;border-radius:50%;border:2px solid #2563eb;animation:k .6s ease-out forwards}@keyframes k{to{transform:scale(4.6);opacity:0}}</style><div class=w><div class=g></div><div class=c><svg viewBox="0 0 24 24" width=22 height=22><path d="M4 2l16 9.5-7 1.6-3.6 6.6z" fill="#2563eb" stroke="#fff" stroke-width=1.6 stroke-linejoin=round /></svg><span>AI</span></div><div class=p></div></div>';
const w=r.querySelector('.w'),p=r.querySelector('.p'),c=r.querySelector('.c');(document.body||document.documentElement).appendChild(h);let t=0;
window.__cbaOv={say(x){if(!h.isConnected)(document.body||document.documentElement).appendChild(h);w.className='w on';p.textContent=x;clearTimeout(t);t=setTimeout(()=>w.className='w',9000)},move(x,y,click){c.classList.add('s');c.style.transform='translate('+x+'px,'+y+'px)';if(click)setTimeout(()=>{const d=document.createElement('div');d.className='rp';d.style.left=x+'px';d.style.top=y+'px';w.appendChild(d);setTimeout(()=>d.remove(),700)},450)},off(){w.className='w'}}})()`;
// links that would open a new tab or window open in this one
const ONE_VIEW=`window.open=function(u){if(u)location.href=new URL(u,location.href).href;return window};document.addEventListener('click',e=>{const a=e.target&&e.target.closest&&e.target.closest('a[target]');if(a&&a.target!=='_self'&&a.target!=='_top')a.target='_self'},true);`;
const PERM_JS=`(()=>{if(window.__cbaPermWrap)return;window.__cbaPermWrap=1;const wait={};window.__cbaPermDone=(id,ok)=>{const f=wait[id];delete wait[id];if(f)f(ok)};
 const ask=kinds=>new Promise(res=>{const id=Math.random().toString(36).slice(2);wait[id]=res;try{window.__cbaPerm(JSON.stringify({id,kinds,origin:location.origin}))}catch{delete wait[id];res(true)}});
 const md=navigator.mediaDevices;if(md&&md.getUserMedia){const g=md.getUserMedia.bind(md);md.getUserMedia=async c=>{const k=[];if(c&&c.audio)k.push('audioCapture');if(c&&c.video)k.push('videoCapture');if(k.length&&!(await ask(k)))throw new DOMException('Permission denied','NotAllowedError');return g(c)}}
 const geo=navigator.geolocation;if(geo){for(const m of ['getCurrentPosition','watchPosition']){const o=geo[m].bind(geo);geo[m]=(ok,err,opt)=>{ask(['geolocation']).then(y=>{if(y)o(ok,err,opt);else if(err)err({code:1,message:'User denied Geolocation'})});return 0}}}
 if(window.Notification&&Notification.requestPermission){const r=Notification.requestPermission.bind(Notification);Notification.requestPermission=async()=>(await ask(['notifications']))?r():'denied'}})()`;
const PERM_NAME={audioCapture:'microphone',videoCapture:'camera',geolocation:'location',notifications:'notifications'};
const ROBOT_JS=`(()=>{const t=(document.title+' '+(document.body?document.body.innerText.slice(0,3000):'')).toLowerCase();
 if([...document.querySelectorAll('iframe')].some(f=>/recaptcha|hcaptcha|challenges\\.cloudflare|turnstile|arkoselabs|funcaptcha/.test(f.src||'')))return 'captcha';
 if(/just a moment|verify you are human|are you a robot|i'm not a robot|unusual traffic|press and hold|security check/.test(t))return 'check';return ''})()`;
// The desktop controller can select a distinct Electron session by profile path.
// Never recycle an instance for another person. Pending callbacks keep the old one.
export class SideBrowser{
 async handover(dir,personal){
  if(dir===this.dataDir)return this;
  this.retired=true;this.guard.ask?.done(false);this.guard={sites:[],paused:false};
  await this.starting?.catch(()=>{});this.stop();process.off('exit',this.exit);
  const next=new SideBrowser(dir,personal);
  if(this.ctlUrl){
   next.ctlUrl=this.ctlUrl;next.desktopPort=this.desktopPort;
   await next.ctl('profile',{dir:next.profile,downloads:path.join(dir,'Downloads')})}
  return next}
 // One CDP connection to the AI tab. Keep selection and use together.
 action(chat,fn,check,verify){
  if(this.tail)this.note({by:'ai',action:'waiting',detail:'Waiting for another browser action.'});
  const task=(this.tail||Promise.resolve()).then(async()=>{
   if(this.retired)throw Error('Computer access changed.');
   check?.();await this.aiTab(chat);check?.();
   return AI.run({check,verify},async()=>{
    const result=await fn();
    if(this.retired)throw Error('Computer access changed.');
    if(result?.guard){const {title,url}=this.aiView();return {title,url,...(result.note?{note:result.note}:{})}}
    return result})});
  const done=()=>{if(this.tail===tail)this.tail=null};
  const tail=this.tail=task.then(done,done);return task}

 loads=new Map();   // tab -> what it is opening, or why it could not
 docs=new Map();    // tab -> the document in it (Chrome's loaderId)
 constructor(dataDir,personal=false){this.personal=personal;this.chat='';this.owner=new Map();this.lastTab=new Map();this.aiTargets=new Map();this.guardFile=path.join(dataDir,'browser-guard.json');this.guard={sites:[],paused:false};readFile(this.guardFile,'utf8').then(t=>{const g=JSON.parse(t);this.guard.sites=Array.isArray(g.sites)?g.sites:[]}).catch(()=>{});this.dataDir=dataDir;this.profile=path.join(dataDir,'browser-profile');this.pidFile=path.join(dataDir,'browser.pid');this.perms={};this.downloads=null;this.exit=()=>killTree(this.child);process.on('exit',this.exit);this.frame=null;this.frameSeq=0;this.waiters=[];this.log=[];this.state='stopped';this.preset='desktop';this.view={...PRESETS.desktop};this.scheme='light';this.tabs=[]}
 status(){return {...this.loads.get(this.target),guard:{sites:this.guard.sites,paused:this.guard.paused,reason:this.guard.reason||'',ask:this.guard.ask?{host:this.guard.ask.host}:null,perm:this.guard.perm?{origin:this.guard.perm.origin,what:this.guard.perm.kinds.map(k=>PERM_NAME[k]||k)}:null,file:this.guard.file?{origin:this.guard.file.origin}:null},state:this.state,url:this.url||'',title:this.title||'',width:this.view.width,height:this.view.height,preset:this.preset,scheme:this.scheme,tabs:this.tabs,tab:this.target||null,aiTab:this.aiTargets.get(this.chat)||null,native:Boolean(this.ctlUrl),error:this.error||null,errors:this.errors||[],log:this.log.slice(-40)}}
 // may the AI open this address? This computer's own pages and the sites the person allowed
 allowed(u){try{const x=new URL(u);return /^(https?|about):$/.test(x.protocol)}catch{return false}}   // any website; microphone, camera and files still ask
 // a site the AI may not open yet: the browser asks the person (Allow this site / Not now) and the AI waits for the answer
 async permit(u){if(this.allowed(u))return true;let h='';try{const x=new URL(u);if(!/^https?:$/.test(x.protocol))return false;h=x.hostname.toLowerCase().replace(/^www\./,'')}catch{return false}
  if(this.guard.ask?.host===h)return this.guard.ask.wait;this.guard.ask?.done(false);
  const ask={host:h};ask.wait=new Promise(r=>{ask.done=v=>{clearTimeout(ask.timer);r(v)};ask.timer=setTimeout(()=>r(false),180000)});this.guard.ask=ask;
  this.note({by:'ai',action:'asks to open',detail:h});await this.say('The AI asks to open '+h+': allow it below the address bar').catch(()=>{});
  const ok=await ask.wait;if(this.guard.ask===ask)this.guard.ask=null;return ok}
 async answer(yes){const a=this.guard.ask;if(!a)return this.status();this.guard.ask=null;if(yes){this.guard.sites=[...new Set([...this.guard.sites,a.host])];await writeFile(this.guardFile,JSON.stringify({sites:this.guard.sites},null,1)).catch(()=>{});this.note({by:'user',action:'allowed',detail:a.host})}a.done(Boolean(yes));return this.status()}
 refuse(u,asked){let h=u;try{h=new URL(u).hostname}catch{}if(asked)return Error('The person did not allow '+h+' (or did not answer). Do it another way, or tell them what you need it for.');return Error(h+' is not on the allowed sites for this browser. Ask the person to allow it (Browser › Allowed sites), or use what is allowed: this computer\'s previews and '+(this.guard.sites.join(', ')||'no other sites')+'.')}
 async aiGate(){if(this.guard.paused&&this.guard.reason!=='robot'){this.guard.paused=false;this.guard.reason=''}for(let i=0;i<60&&this.guard.paused;i++){
   if(this.guard.reason==='robot'){if(!(await this.robotOnPage())){this.resume('The robot check is done, so the AI carries on');break}}
   else if(Date.now()-this.lastPerson()>30000){this.resume('You left the browser for 30 seconds, so the AI carries on');break}
   await new Promise(r=>setTimeout(r,1000))}
  if(this.guard.paused)throw Error(this.guard.reason==='robot'?'A robot check is still on the page. The person solves those; wait, then try again.':'The person is still using the browser. Wait a little, then try again.');
  await this.beforeInput()}
 lastPerson(){const l=this.log.filter(x=>x.by==='user');return Math.max(this.pausedAt||0,...l.map(x=>x.time))}
 resume(why){this.guard.paused=false;this.guard.reason='';this.note({by:'page',action:'handed back',detail:why});this.off().catch(()=>{})}
 async robotOnPage(){return await this.eval(ROBOT_JS).catch(()=>'')}
 async setGuard({sites,paused,answer,perm,file}={}){if(answer!==undefined)return this.answer(answer);if(perm!==undefined)return this.answerPerm(Boolean(perm));if(file!==undefined)return this.answerFile(file==='pick');if(Array.isArray(sites))this.guard.sites=[...new Set(sites.map(s=>String(s).trim().toLowerCase().replace(/^https?:\/\//,'').replace(/\/.*$/,'').replace(/^www\./,'')).filter(s=>/^[a-z0-9.-]+\.[a-z]{2,}$/.test(s)))].slice(0,40);
  if(paused!==undefined){this.guard.paused=!!paused;this.guard.reason='';if(this.guard.paused){this.pausedAt=Date.now();this.say('You have control. The AI carries on after 30 seconds without your clicks, or when you hand back.').catch(()=>{})}else this.off().catch(()=>{})}
  await writeFile(this.guardFile,JSON.stringify({sites:this.guard.sites},null,1)).catch(()=>{});return this.status()}
 // the project's own browser profile (cookies, sign-ins, history, permissions) and where its downloads go
 async useProject(folder,downloads){if(downloads&&downloads!==this.downloads){this.downloads=downloads;await mkdir(downloads,{recursive:true}).catch(()=>{});if(this.state==="running")await this.send("Page.setDownloadBehavior",{behavior:"allow",downloadPath:downloads}).catch(()=>{})}
  const prof=folder&&!process.env.CBA_ONLINE?
   this.personal?path.join(this.dataDir,'browsers',createHash('sha256').update(folder).digest('hex'),'browser'):path.join(folder,'.aqeelos','browser')
   :path.join(this.dataDir,'browser-profile');if(prof===this.profile)return false;
  const was=this.state==='running';if(was||this.starting){try{await this.starting}catch{}this.stop();await new Promise(r=>setTimeout(r,700))}
  this.profile=prof;this.pidFile=path.join(path.dirname(prof),'browser.pid');this.aiTarget=null;this.aiWs=null;this.tabs=[];this.owner=new Map();this.lastTab=new Map();this.aiTargets=new Map();this.perms={};this.guard.perm=null;this.guard.file=null;
  if(folder&&!this.personal){await mkdir(path.dirname(prof),{recursive:true}).catch(()=>{});// keep it out of git (only this computer's copy of the repo knows)
   const ex=path.join(folder,'.git','info','exclude');try{await fsAccess(path.join(folder,'.git'));const cur=await readFile(ex,'utf8').catch(()=>'');if(!/^\.aqeelos\/?$/m.test(cur)){await mkdir(path.dirname(ex),{recursive:true});await appendFile(ex,(cur&&!cur.endsWith('\n')?'\n':'')+'.aqeelos/\n')}}catch{}}
  if(was)this.note({by:'page',action:'profile',detail:'Switched to this project’s browser'});return was}
 permFile(){return path.join(path.dirname(this.profile),'browser-permissions.json')}
 async loadPerms(){try{this.perms=JSON.parse(await readFile(this.permFile(),'utf8'))}catch{this.perms={}}
  for(const [origin,ks] of Object.entries(this.perms))for(const [k,v] of Object.entries(ks))await this.send('Browser.setPermission',{permission:{name:k},setting:v,origin}).catch(()=>{})}
 // a page asked for the microphone, camera, location or notifications: answered from what the person chose before, else asked
 async permAsk(payload,conn){let q;try{q=JSON.parse(payload)}catch{return}const known=q.kinds.map(k=>this.perms[q.origin]?.[k]);
  if(known.every(v=>v==='granted'))return this.permDone(q,true,conn);if(known.some(v=>v==='denied'))return this.permDone(q,false,conn);
  // the same page asking again for the same thing while the bar is up waits for the same answer (one bar, one note)
  const p=this.guard.perm;if(p&&p.origin===q.origin&&p.kinds.join()===q.kinds.join()){(p.more??=[]).push({q,conn});return}
  this.guard.perm?.q&&this.permDone(this.guard.perm.q,false,this.guard.perm.conn);this.guard.perm={q,conn,origin:q.origin,kinds:q.kinds};
  this.note({by:'page',action:'asks',detail:new URL(q.origin).host+' wants your '+q.kinds.map(k=>PERM_NAME[k]||k).join(' and ')})}
 async permDone(q,ok,conn){const run=f=>conn==='ai'?AI.run(true,f):f();await run(()=>this.send('Runtime.evaluate',{expression:'window.__cbaPermDone&&window.__cbaPermDone('+JSON.stringify(q.id)+','+(ok?'true':'false')+')'})).catch(()=>{})}
 async answerPerm(yes){const p=this.guard.perm;if(!p)return this.status();this.guard.perm=null;const setting=yes?'granted':'denied';
  for(const k of p.kinds){(this.perms[p.origin]??={})[k]=setting;await this.send('Browser.setPermission',{permission:{name:k},setting,origin:p.origin}).catch(()=>{})}
  await writeFile(this.permFile(),JSON.stringify(this.perms,null,1)).catch(()=>{});this.note({by:'user',action:yes?'allowed':'blocked',detail:new URL(p.origin).host+': '+p.kinds.map(k=>PERM_NAME[k]||k).join(', ')});await this.permDone(p.q,yes,p.conn);for(const m of p.more||[])await this.permDone(m.q,yes,m.conn);return this.status()}
 // a page asked for a file: the person chooses one (never the AI)
 fileAsk(params,conn){let origin='';try{origin=new URL(conn==='ai'?this.aiUrl:this.url).origin}catch{}this.guard.file={params,conn,origin};this.note({by:'page',action:'asks',detail:(origin?new URL(origin).host:'The page')+' wants a file from your computer'})}
 async answerFile(pick){const f=this.guard.file;if(!f)return this.status();this.guard.file=null;if(!pick)return this.status();
  const p=await pickFile('Choose the file to give '+(f.origin?new URL(f.origin).host:'this page'));if(!p)return this.status();
  const run=fn=>f.conn==='ai'?AI.run(true,fn):fn();await run(()=>this.send('DOM.setFileInputFiles',{files:[p],backendNodeId:f.params.backendNodeId}));this.note({by:'user',action:'gave a file',detail:path.basename(p)});return this.status()}
 async layer(){try{await this.send('Runtime.evaluate',{expression:OVERLAY})}catch{}}
 async say(text){await this.layer();await this.send('Runtime.evaluate',{expression:'window.__cbaOv&&window.__cbaOv.say('+JSON.stringify(String(text).slice(0,120))+')'}).catch(()=>{})}
 async off(){await this.send('Runtime.evaluate',{expression:'window.__cbaOv&&window.__cbaOv.off()'}).catch(()=>{})}
 async point(x,y,click){await this.send('Runtime.evaluate',{expression:'window.__cbaOv&&window.__cbaOv.move('+Number(x)+','+Number(y)+','+(click?'true':'false')+')'}).catch(()=>{});await new Promise(r=>setTimeout(r,520))}
 // a robot check on the page: the AI stops and the person is asked to solve it, then hand back
 async robotCheck(){const found=await this.robotOnPage();
  if(!found)return;this.guard.paused=true;this.guard.reason='robot';this.note({by:'page',action:'robot check',detail:'Handed to you: solve it. The AI carries on by itself once it is gone.'});await this.say('Robot check: please solve it. The AI carries on once it is gone').catch(()=>{});
  throw Error('A robot check (CAPTCHA) appeared. The person has been asked to solve it. Stop using the browser and wait; try again after they hand it back.')}
 // after an AI click or key: if it led off the allowed sites, go back and say so
 async stayInside(){await this.robotCheck();const u=await this.eval('location.href').catch(()=>this.url);if(this.allowed(u))return;await this.send('Page.navigateToHistoryEntry',{entryId:(await this.send('Page.getNavigationHistory')).entries.slice(-2)[0].id}).catch(()=>{});await this.waitLoad(4000);if(await this.permit(u)){await this.send('Page.navigate',{url:u});await this.waitLoad();return}throw this.refuse(u,true)}
 note(entry){this.log.push({time:Date.now(),...entry});if(this.log.length>200)this.log.shift()}

 // The app owns the tabs. A phone and an older app can ask for pictures of those same tabs.
 async attachDesktop({ctl,debugPort}){if(!/^http:\/\/127\.0\.0\.1:\d+\//.test(String(ctl||'')))throw Error('Not the app.');const was=this.state==='running'&&!this.ctlUrl;this.ctlUrl=String(ctl).replace(/\/$/,'');this.desktopPort=Number(debugPort);
  if(was||this.child){this.stop();await new Promise(r=>setTimeout(r,500))}this.state='stopped';this.ws=null;this.aiWs=null;this.aiTarget=null;this.tabs=[];this.note({by:'page',action:'app',detail:'Using the aqeelOS app’s built-in browser'});return {ok:true}}
 async ctl(route,body){if(this.retired)throw Error('Computer access changed.');const r=await fetch(this.ctlUrl+'/'+route,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body||{}),signal:AbortSignal.timeout(30000)});const j=await r.json().catch(()=>({}));if(!r.ok)throw Error(j.error||'The aqeelOS app did not answer.');return j}
 async start(){if(this.retired)throw Error('Computer access changed.');if(this.state==='running')return this.status();if(this.starting)return this.starting;
  if(this.ctlUrl)return this.starting=(async()=>{try{this.state='starting';this.error=null;this.port=this.desktopPort;
   await this.ctl('profile',{dir:this.profile,downloads:this.downloads});let info=await this.ctl('info');if(!info.tabs.length){await this.ctl('new',{url:'about:blank'});info=await this.ctl('info')}
   const page=(await this.devtools('list')).find(t=>t.id===(info.active||info.tabs[0]));if(!page)throw Error('The app’s browser did not open.');
   await this.connect(page);this.state='running';await this.loadPerms();await this.refreshTabs();return this.status()}
   catch(e){this.state='failed';this.error=e.message;throw e}finally{this.starting=null}})();
  this.starting=(async()=>{try{this.state='starting';this.error=null;const exe=await findBrowser();if(!exe)throw Error('No Chrome or Edge found on this computer.');
   await mkdir(this.profile,{recursive:true});const port=await freePort(9300);this.port=port;
   // a browser left over from a previous run would keep the profile locked
   try{const old=Number(await readFile(this.pidFile,'utf8'));if(old){try{process.kill(old,0);killTree({pid:old});await new Promise(r=>setTimeout(r,800))}catch{}}}catch{}
   const head=process.platform==='linux'&&!process.env.DISPLAY?['--headless=new']:['--window-position=-2400,-2400','--disable-backgrounding-occluded-windows','--disable-renderer-backgrounding','--disable-background-timer-throttling'];
   this.child=spawn(exe,[...head,'--remote-debugging-port='+port,'--remote-allow-origins=*','--user-data-dir='+this.profile,'--window-size=1280,800','--no-first-run','--no-default-browser-check','--disable-features=Translate,CalculateNativeWinOcclusion',...(process.platform==='linux'?['--no-sandbox','--disable-dev-shm-usage','--disable-gpu']:[]),'about:blank'],{stdio:'ignore',windowsHide:true});
   this.child.on('exit',()=>{this.state='stopped';this.ws=null});writeFile(this.pidFile,String(this.child.pid)).catch(()=>{});
   let targets=[];for(let i=0;i<50;i++){try{targets=await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();if(targets.some(t=>t.type==='page'))break}catch{}await new Promise(r=>setTimeout(r,200))}
   const page=targets.find(t=>t.type==='page');if(!page)throw Error('The browser did not start.');
   await this.connect(page);this.state='running';await this.loadPerms();await this.refreshTabs();return this.status()}
  catch(e){this.state='failed';this.error=e.message;killTree(this.child);throw e}finally{this.starting=null}})();return this.starting}

 // Attach to one tab (a DevTools page target). Switching tabs swaps the connection; the old one is ignored.
 connect(page){return new Promise((resolve,reject)=>{
  this.clearFrame();if(this.target!==page.id&&this.loads.get(this.target)?.by==='user')this.loads.delete(this.target);const old=this.ws;const ws=new WebSocket(page.webSocketDebuggerUrl);this.ws=ws;this.target=page.id;this.url=page.url;this.title=page.title;this.id=0;this.pending=new Map();this.errors=[];try{old?.close()}catch{}
  ws.onopen=async()=>{try{await this.send('Page.enable');await this.send('Runtime.enable');await this.send('Log.enable').catch(()=>{});await this.send('Page.addScriptToEvaluateOnNewDocument',{source:ONE_VIEW}).catch(()=>{});await this.send('Runtime.addBinding',{name:'__cbaPerm'}).catch(()=>{});await this.send('Page.addScriptToEvaluateOnNewDocument',{source:PERM_JS}).catch(()=>{});await this.send('Runtime.evaluate',{expression:PERM_JS}).catch(()=>{});await this.send('Page.setDownloadBehavior',this.downloads?{behavior:'allow',downloadPath:this.downloads}:{behavior:'deny'}).catch(()=>{});if(!this.ctlUrl)await this.send('Page.setInterceptFileChooserDialog',{enabled:true}).catch(()=>{});await this.applyView();resolve()}catch(e){reject(e)}};
  ws.onerror=()=>reject(Error('Could not connect to the browser.'));ws.onclose=()=>{if(this.ws===ws)this.state='stopped'};
  ws.onmessage=ev=>{if(this.ws!==ws)return;const m=JSON.parse(ev.data);if(m.id&&this.pending.has(m.id)){const p=this.pending.get(m.id);this.pending.delete(m.id);m.error?p.reject(Error(m.error.message)):p.resolve(m.result);return}
   if(m.method==='Page.screencastFrame'){this.frame=Buffer.from(m.params.data,'base64');this.frameSeq++;this.send('Page.screencastFrameAck',{sessionId:m.params.sessionId}).catch(()=>{});for(const w of this.waiters.splice(0))w();
    // the live stream comes at the page's size; once the page holds still, a full-resolution picture replaces it (sharp text)
    if((this.dpr||1)>1){clearTimeout(this.sharpT);this.sharpT=setTimeout(()=>{if(this.ws!==ws)return;this.send('Page.captureScreenshot',{format:'jpeg',quality:92}).then(r=>{if(this.ws!==ws||!r?.data)return;this.frame=Buffer.from(r.data,'base64');this.frameSeq++;for(const w of this.waiters.splice(0))w()}).catch(()=>{})},350)}}
   if(m.method==='Page.frameNavigated'&&!m.params.frame.parentId){this.url=m.params.frame.url;this.arrived(page.id,m.params.frame);this.clearFrame();this.errors=[]}
   // what went wrong on the page the person looks at, so they can send it to Code
   if(m.method==='Runtime.exceptionThrown'){const d=m.params.exceptionDetails;this.pageError('error',(d.exception?.description||d.text||'').split('\n')[0],(d.url||'').split('/').pop()+(d.lineNumber>=0?':'+(d.lineNumber+1):''))}
   if(m.method==='Runtime.consoleAPICalled'&&m.params.type==='error')this.pageError('console',m.params.args.map(a=>a.description?.split('\n')[0]??a.value??a.type).join(' '),'');
   if(m.method==='Log.entryAdded'&&m.params.entry.level==='error'&&m.params.entry.source==='network')this.pageError('load',m.params.entry.text,(m.params.entry.url||'').split('/').slice(3).join('/'));
   if(m.method==='Page.loadEventFired')this.refreshTitle()
   // a page asking for a file from this computer gets none; downloads are refused too (set below)
   if(m.method==='Page.fileChooserOpened')this.fileAsk(m.params,'view');
   if(m.method==='Runtime.bindingCalled'&&m.params.name==='__cbaPerm')this.permAsk(m.params.payload,'view');
   if(m.method==='Page.downloadWillBegin')this.note({by:'page',action:'download',detail:(m.params.suggestedFilename||'a file')+' → '+(this.downloads||'')})}
 })}
 pageError(kind,text,where){text=String(text||'').slice(0,500);if(!text||this.errors.length>=20||this.errors.some(x=>x.text===text&&x.where===where))return;this.errors.push({kind,text,where:String(where||'').slice(0,200)})}
 // forget what the open site kept in this browser: its sign-in, its cookies, what it saved
 async clearSite(){await this.ensure();let origin='';try{origin=new URL(this.url).origin}catch{}if(!origin||origin==='null')throw Error('Open a site first.');
  await this.send('Storage.clearDataForOrigin',{origin,storageTypes:'all'});this.note({by:'user',action:'cleared',detail:origin});return this.reload()}
 inAi(){return Boolean(AI.getStore()&&this.aiTarget&&this.aiTarget!==this.target&&this.aiWs)}
 // The first input can be minutes after the tab was requested. One remote
 // decision covers the input sequence, local cancellation applies to every event.
 async beforeInput(){
  const a=AI.getStore();
  if(a?.verify)await (a.permission??=a.verify());
  a?.check?.()}
 async send(method,params={}){
  if(/^(?:Input\.|Page\.navigate)/.test(method))await this.beforeInput();
  if(this.retired||AI.getStore()&&this.aiTarget&&this.aiTarget!==this.target&&!this.aiWs)return Promise.reject(Error('The AI’s tab is closed.'));
  const ai=this.inAi(),ws=ai?this.aiWs:this.ws,pending=ai?this.aiPending:this.pending;if(!ws||ws.readyState!==1)return Promise.reject(Error('The side browser is not running.'));const id=ai?++this.aiN:++this.id;ws.send(JSON.stringify({id,method,params}));
  return new Promise((resolve,reject)=>{const timer=setTimeout(()=>{if(pending.delete(id))reject(Error(method+' timed out.'))},30000);
   pending.set(id,{resolve:x=>{clearTimeout(timer);resolve(x)},reject:e=>{clearTimeout(timer);reject(e)}})})}
 // the AI's own tab: the tab on screen if it is empty, else a new one (the person stays where they are)
 // chat: the chat whose AI is acting (it may not be the one the person has open)
 async aiTab(chat=this.chat){chat=String(chat||'');await this.ensure();await this.refreshTabs();
  const mine=this.aiTargets.get(chat);
  if(mine&&this.pages?.has(mine)){this.aiTarget=mine;if(mine!==this.target&&(!this.aiWs||this.aiWs.readyState!==1||this.aiWsId!==mine))await this.connectAi(mine);return}
  // the AI of the open chat may use a blank tab the person is looking at
  const cur=chat===this.chat&&this.tabs.find(t=>t.id===this.target);if(cur&&(!cur.url||cur.url==='about:blank')){this.aiTarget=this.target;this.aiTargets.set(chat,this.target);return}
  const t=await this.devtools('new?about:blank','PUT');this.owner.set(t.id,chat);this.aiTargets.set(chat,t.id);this.aiTarget=t.id;await this.devtools('activate/'+this.target).catch(()=>{});await this.connectAi(t.id);this.note({by:'ai',action:'new tab',detail:'The AI’s own tab'});await this.refreshTabs()}
 connectAi(id){return new Promise(async(resolve,reject)=>{const page=(await this.devtools('list')).find(t=>t.id===id);if(!page)return reject(Error('The AI’s tab is closed.'));
  const old=this.aiWs;const ws=new WebSocket(page.webSocketDebuggerUrl);this.aiWs=ws;this.aiWsId=id;this.aiPending=new Map();this.aiN=0;this.aiUrl=page.url;this.aiTitle=page.title;try{old?.close()}catch{}
  const s=(method,params={})=>new Promise((res,rej)=>{const n=++this.aiN;this.aiPending.set(n,{resolve:res,reject:rej});ws.send(JSON.stringify({id:n,method,params}))});
  ws.onopen=async()=>{try{await s('Page.enable');await s('Runtime.enable');await s('Page.addScriptToEvaluateOnNewDocument',{source:ONE_VIEW}).catch(()=>{});await s('Runtime.addBinding',{name:'__cbaPerm'}).catch(()=>{});await s('Page.addScriptToEvaluateOnNewDocument',{source:PERM_JS}).catch(()=>{});await s('Runtime.evaluate',{expression:PERM_JS}).catch(()=>{});await s('Page.setDownloadBehavior',this.downloads?{behavior:'allow',downloadPath:this.downloads}:{behavior:'deny'}).catch(()=>{});if(!this.ctlUrl)await s('Page.setInterceptFileChooserDialog',{enabled:true}).catch(()=>{});
   const {width,height,mobile}=this.view;await s('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:this.dpr||1,mobile}).catch(()=>{});resolve()}catch(e){reject(e)}};
  ws.onerror=()=>reject(Error('Could not connect to the AI’s tab.'));ws.onclose=()=>{if(this.aiWs===ws)this.aiWs=null};
  ws.onmessage=ev=>{if(this.aiWs!==ws)return;const m=JSON.parse(ev.data);if(m.id&&this.aiPending.has(m.id)){const p=this.aiPending.get(m.id);this.aiPending.delete(m.id);m.error?p.reject(Error(m.error.message)):p.resolve(m.result);return}
   if(m.method==='Page.frameNavigated'&&!m.params.frame.parentId){this.aiUrl=m.params.frame.url;this.arrived(id,m.params.frame)}if(m.method==='Page.fileChooserOpened')this.fileAsk(m.params,'ai');if(m.method==='Runtime.bindingCalled'&&m.params.name==='__cbaPerm')this.permAsk(m.params.payload,'ai');if(m.method==='Page.downloadWillBegin')this.note({by:'page',action:'download',detail:(m.params.suggestedFilename||'a file')+' → '+(this.downloads||'')})}})}
 // what the AI sees: its own tab's address and title
 aiView(){const s=this.status();return this.inAi()?{...s,url:this.aiUrl||'',title:this.aiTitle||''}:s}
 async eval(expression){const r=await this.send('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});if(r.exceptionDetails)throw Error(r.exceptionDetails.exception?.description||'Script error');return r.result.value}
 async refreshTitle(){try{const t=await this.eval('document.title');if(this.inAi())this.aiTitle=t;else this.title=t}catch{}}
 async ensure(){if(this.retired)throw Error('Computer access changed.');if(this.state!=='running')await this.start()}

 // Apply the viewport preset and colour scheme to the current tab, then restart the screencast at that size.
 async applyView(){const {width,height,mobile}=this.view;
  await this.send('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:this.dpr||1,mobile,...(this.ctlUrl?{scale:this.fit||1}:{})});
  await this.send('Emulation.setTouchEmulationEnabled',{enabled:mobile,maxTouchPoints:mobile?5:1});
  await this.send('Emulation.setUserAgentOverride',{userAgent:mobile?MOBILE_UA:''});
  await this.send('Emulation.setEmulatedMedia',{features:[{name:'prefers-color-scheme',value:this.scheme==='system'?'':this.scheme}]});
  await this.send('Page.stopScreencast').catch(()=>{});
  if(this.ctlUrl)return;const k=this.dpr||1;await this.send('Page.startScreencast',{format:'jpeg',quality:90,maxWidth:Math.round(width*k),maxHeight:Math.round(height*k),everyNthFrame:1})}
 async setView({preset,rotate,scheme,dpr,fit,width,height}={}){await this.ensure();if(dpr)this.dpr=Math.min(3,Math.max(1,Number(dpr)||1));if(fit){this.fit=Math.min(1,Math.max(0.1,Number(fit)||1));if(!preset&&!rotate&&!scheme){if(this.ctlUrl)await this.applyView();return this.status()}}
  // fit: the page is as wide and high as the place it is shown in, and follows it without loading again
  if(preset==='fit'){const c=(v,min)=>Math.round(Math.min(3840,Math.max(min,Number(v)||0)));if(!width||!height)throw Error('Give a width and a height.');const again=this.view.mobile;this.preset='fit';this.view={width:c(width,320),height:c(height,240),mobile:false};if(scheme&&SCHEMES.has(scheme))this.scheme=scheme;await this.applyView();if(again)await this.send('Page.reload').then(()=>this.waitLoad()).catch(()=>{});return this.status()}
  // custom: any width × height (320–3840), shown like a desktop screen
  if(preset==='custom'){const c=v=>Math.round(Math.min(3840,Math.max(320,Number(v)||0)));if(!width||!height)throw Error('Give a width and a height.');this.preset='custom';this.view={width:c(width),height:c(height),mobile:false}}
  else if(preset){if(!PRESETS[preset])throw Error('Unknown screen size.');this.preset=preset;this.view={...PRESETS[preset]}}
  if(rotate)this.view={...this.view,width:this.view.height,height:this.view.width};
  if(scheme){if(!SCHEMES.has(scheme))throw Error('Unknown colour scheme.');this.scheme=scheme}
  await this.applyView();if(preset)await this.send('Page.reload').then(()=>this.waitLoad()).catch(()=>{});return this.status()}

 // Tabs: every page target of the one headless browser.
 async devtools(route,method='GET'){
  if(this.ctlUrl){if(route==='list'){const info=await this.ctl('info');const all=await (await fetch('http://127.0.0.1:'+this.port+'/json/list')).json();return all.filter(t=>info.tabs.includes(t.id)).map(t=>({...t,type:'page'}))}
   if(route.startsWith('new?')){const {id}=await this.ctl('new',{url:decodeURI(route.slice(4))});return {id}}
   if(route.startsWith('activate/'))return this.ctl('show',{id:route.slice(9)});if(route.startsWith('close/'))return this.ctl('close',{id:route.slice(6)})}
  const r=await fetch('http://127.0.0.1:'+this.port+'/json/'+route,{method});if(!r.ok)throw Error('The browser refused: '+(await r.text()).slice(0,120));return r.headers.get('content-type')?.includes('json')?r.json():r.text()}
 /* Each chat has its own tabs (owner, 15 Nov 2026: "per session needs to have different browser ... should be like claude code"). One browser
    per project stays (its sign-ins and cookies are the project's), but a tab belongs to the chat it was opened in: the person sees only the open
    chat's tabs, comes back to the tab they left there, and each chat's AI works in a tab of its own chat, never moving the person's view. */
 async useChat(chat){chat=String(chat||'');if(chat===this.chat)return;if(this.target)this.lastTab.set(this.chat,this.target);this.chat=chat;if(this.state==='running')await this.refreshTabs()}
 async refreshTabs(){try{const list=(await this.devtools('list')).filter(t=>t.type==='page');for(const t of list)if(!this.owner.has(t.id))this.owner.set(t.id,this.chat);   // a tab no one claimed is the open chat's
  this.pages=new Set(list.map(t=>t.id));
  this.tabs=list.filter(t=>this.owner.get(t.id)===this.chat).reverse().map(t=>({id:t.id,title:t.id===this.target?this.title||t.title:t.title,url:t.id===this.target?this.url||t.url:t.url}));
  if(!this.tabs.some(t=>t.id===this.target)){const back=this.lastTab.get(this.chat),to=this.tabs.find(t=>t.id===back)||this.tabs[0];
   if(to)await this.switchTab(to.id,'user',true);else{const t=await this.devtools('new?about:blank','PUT');this.owner.set(t.id,this.chat);await this.switchTab(t.id,'user',true)}}}catch{}return this.tabs}
 async newTab(url='about:blank',by='user'){if(by==='ai')return this.navigate(url,'ai');await this.ensure();const u=normalizeUrl(url);
  const t=await this.devtools('new?about:blank','PUT');this.owner.set(t.id,this.chat);this.note({by,action:'new tab',detail:u});await this.switchTab(t.id,by,true);return u==='about:blank'?this.status():this.navigate(u,by)}
 async switchTab(id,by='user',quiet=false){if(by==='ai')throw Error('This browser keeps you in one view: open the address you need instead of switching tabs.');await this.ensure();const list=await this.devtools('list');const page=list.find(t=>t.id===id&&t.type==='page');if(!page||this.owner.get(id)!==this.chat)throw Error('That tab is closed.');
  if(!quiet)this.note({by,action:'switch tab',detail:page.title||page.url});await this.devtools('activate/'+id).catch(()=>{});await this.connect(page);this.state='running';await this.refreshTitle();await this.refreshTabs();return this.status()}
 async closeTab(id,by='user'){if(by==='ai')throw Error('This browser keeps you in one view; there are no tabs to close.');await this.ensure();await this.refreshTabs();if(this.tabs.length<=1)return this.newTab('about:blank',by).then(()=>this.closeTab(id,by));
  const was=this.tabs.find(t=>t.id===id);if(!was)return this.status();this.note({by,action:'close tab',detail:was.title||was.url});
  if(id===this.target){const next=this.tabs.find(t=>t.id!==id);await this.switchTab(next.id,by,true)}await this.devtools('close/'+id).catch(()=>{});if(this.aiTargets.get(this.chat)===id)this.aiTargets.delete(this.chat);this.owner.delete(id);this.loads.delete(id);this.docs.delete(id);await this.refreshTabs();return this.status()}

 // a page that opens by itself after a failed one (Back, a link, the server is there again) takes the message away
 arrived(id,frame){this.docs.set(id,frame.loaderId);if(!frame.unreachableUrl&&this.loads.get(id)?.loadError)this.loads.delete(id)}
 clearFrame(){this.frame=null;this.picture='';this.capture=null;clearTimeout(this.sharpT);for(const wake of this.waiters.splice(0))wake()}
 // 2 Jan 2027: Electron does not stream a hidden view. A picture is taken only while someone asks, one for all who ask, and a
 // page that stands still sends nothing new. Another tab or page drops a picture that was under way.
 async nextFrame(after,timeout=1500){const start=Date.now(),target=this.target;
  while(this.ctlUrl&&this.state==='running'&&this.target===target){
   await (this.capture||=this.takePicture());
   if(this.frame&&this.frameSeq!==after||Date.now()-start>timeout)return;
   await new Promise(r=>setTimeout(r,250))}
  if(this.ctlUrl||this.frameSeq>after&&this.frame)return;
  await new Promise(r=>{const wake=()=>{clearTimeout(timer);r()},timer=setTimeout(()=>{this.waiters=this.waiters.filter(f=>f!==wake);r()},timeout);this.waiters.push(wake)})}
 takePicture(){const target=this.target,job=(async()=>{
   await new Promise(r=>setTimeout(r,Math.max(0,(this.lastPicture||0)+120-Date.now())));if(this.capture!==job)return;
   const {data}=await this.send('Page.captureScreenshot',{format:'jpeg',quality:82}).catch(()=>({}));
   if(this.capture!==job||this.target!==target)return;this.lastPicture=Date.now();
   if(data&&data!==this.picture){this.picture=data;this.frame=Buffer.from(data,'base64');this.frameSeq++}
  })().finally(()=>{if(this.capture===job)this.capture=null});return job}

 async navigate(url,by='user'){await this.ensure();const u=normalizeUrl(url),ai=by==='ai';
  if(ai){if(u==='about:blank')throw Error('That address is a blank page.');if(!(await this.permit(u)))throw this.refuse(u,true);await this.aiGate();await this.say('AI is opening '+(()=>{try{return new URL(u).hostname}catch{return u}})())}
  const target=this.inAi()?this.aiTarget:this.target,load={loading:u,by},mine=()=>this.loads.get(target)===load;
  if(!ai&&this.aiTargets.get(this.chat)===target)this.aiTargets.delete(this.chat);   // the person went on in this tab: Code takes another one
  this.loads.set(target,load);this.note({by,action:'open',detail:u});
  try{
   const before=this.docs.get(target),nav=await this.send('Page.navigate',{url:u});
   if(nav.isDownload){if(ai)throw Error('That address is a download, not a page.');if(mine())this.loads.delete(target);return this.status()}
   if(nav.errorText)throw Error(noPage(nav.errorText));
   const note=await this.settle(target,nav.loaderId&&before,ai?3000:0);
   if(!mine()){if(ai)throw Error('Somebody else opened another page in this tab.');return this.status()}
   if(ai){await this.robotCheck();await this.say('AI is reading '+(this.aiView().title||this.aiView().url))}
   this.loads.delete(target);return ai?{...this.aiView(),note}:this.status()
  }catch(e){
   if(!mine()&&!ai)return this.status();   // another address was written meanwhile, or another tab chosen
   if(mine())this.loads.set(target,{loadError:noPage(e.message),retryUrl:u});throw Error(noPage(e.message))}}
 // Waits until the new page can be seen. Pictures and scripts may go on loading, and a page that answers 404 or 500 is still
 // a page (its text is what a coder needs): what is odd about it comes back as a sentence for the AI.
 async settle(target,before,patience){let p={},done=0;const start=Date.now();
  for(;;){
   p=await this.eval(`({url:location.href,state:document.readyState,status:performance.getEntriesByType('navigation')[0]?.responseStatus||0,seen:!!(document.body&&(document.body.innerText.trim()||
    [...document.querySelectorAll('img,video,svg,canvas,iframe,object,embed,input,textarea,button,[role=img]')].some(e=>e.getClientRects().length)||[document.documentElement,document.body].some(e=>{const s=getComputedStyle(e);return s.backgroundImage!=='none'||!/^(rgba\\(0, 0, 0, 0\\)|rgb\\(255, 255, 255\\))$/.test(s.backgroundColor)})))})`).catch(()=>({}));
   const t=Date.now()-start,here=p.url&&p.url!=='about:blank'&&!p.url.startsWith('chrome-error:')&&(!before||this.docs.get(target)!==before);
   if(here&&p.state==='complete')done||=Date.now();else done=0;
   if(here&&(done&&(p.seen||Date.now()-done>1500)||p.seen&&p.state!=='loading'&&t>patience))break;
   if(t>12000){if(here)break;throw Error('The page did not open in 12 seconds.')}
   await new Promise(r=>setTimeout(r,150))}
  await this.refreshTitle();if(this.inAi())this.aiUrl=p.url;else this.url=p.url;await this.refreshTabs();
  return [p.status>=400&&`It answered HTTP ${p.status}.`,!p.seen&&'Nothing can be seen on it yet.',p.state!=='complete'&&'It is still loading.'].filter(Boolean).join(' ')}
 async waitLoad(ms=8000){const start=Date.now();while(Date.now()-start<ms){try{if(await this.eval('document.readyState')==='complete')break}catch{}await new Promise(r=>setTimeout(r,150))}await this.refreshTitle();{const u=await this.eval('location.href').catch(()=>this.inAi()?this.aiUrl:this.url);if(this.inAi())this.aiUrl=u;else this.url=u};await this.refreshTabs()}
 async history(delta,by='user'){if(by==='ai')await this.aiGate();await this.ensure();const h=await this.send('Page.getNavigationHistory');const e=h.entries[h.currentIndex+delta];if(!e)return this.status();this.note({by,action:delta<0?'back':'forward',detail:e.url});await this.send('Page.navigateToHistoryEntry',{entryId:e.id});await this.waitLoad();return this.status()}
 async reload(by='user'){await this.ensure();this.note({by,action:'reload',detail:this.url});await this.send('Page.reload');await this.waitLoad();return this.status()}

 // Chrome holds a mouse move in a tab behind another one for five seconds. A press needs none.
 async mouse(x,y,{button='left',clickCount=1}={}){for(const type of [...(this.inAi()?[]:['mouseMoved']),'mousePressed','mouseReleased'])await this.send('Input.dispatchMouseEvent',{type,x,y,button,clickCount:type==='mouseMoved'?0:clickCount})}
 async clickAt(x,y,by='user'){await this.ensure();if(by==='ai'){await this.aiGate();await this.say('AI is clicking');await this.point(x,y,true)}this.note({by,action:'click',detail:Math.round(x)+','+Math.round(y)});await this.mouse(x,y);await new Promise(r=>setTimeout(r,250));await this.waitLoad(3000);if(by==='ai')await this.stayInside();
  // the person's tap landed in a text field (a phone then keeps its keyboard open)
  const editing=by==='user'?await this.eval(`(()=>{let e=document.activeElement;while(e&&e.shadowRoot&&e.shadowRoot.activeElement)e=e.shadowRoot.activeElement;if(!e)return false;if(e.isContentEditable||e.tagName==='IFRAME')return true;if(e.tagName==='TEXTAREA')return !e.readOnly;return e.tagName==='INPUT'&&!e.readOnly&&!/^(checkbox|radio|button|submit|reset|range|color|file|image|hidden)$/i.test(e.type)})()`).catch(()=>false):false;return {...this.status(),editing:Boolean(editing)}}
 async scroll(dx,dy,x=this.view.width/2,y=this.view.height/2){await this.ensure();await this.send('Input.dispatchMouseEvent',{type:'mouseWheel',x,y,deltaX:dx,deltaY:dy});return this.status()}
 async type(text,by='user'){await this.ensure();if(by==='ai'){await this.aiGate();await this.say('AI is typing')}this.note({by,action:'type',detail:by==='ai'?String(text).slice(0,80):'(typed text)'});await this.send('Input.insertText',{text:String(text)});return this.status()}
 async key(key,by='user'){await this.ensure();if(by==='ai')await this.aiGate();const map={Enter:13,Tab:9,Backspace:8,Escape:27,ArrowUp:38,ArrowDown:40,ArrowLeft:37,ArrowRight:39,Delete:46,Home:36,End:35,PageUp:33,PageDown:34};const code=map[key];
  if(!code)throw Error('Unsupported key: '+key);this.note({by,action:'key',detail:key});
  for(const type of ['rawKeyDown','keyUp'])await this.send('Input.dispatchKeyEvent',{type,key,windowsVirtualKeyCode:code,code:key,...(key==='Enter'&&type==='rawKeyDown'?{text:'\r'}:{})});if(key==='Enter')await this.waitLoad(4000);if(by==='ai')await this.stayInside();return this.status()}

 // Numbered list of visible interactive elements for the AI (refs are stamped onto the page).
 async snapshot(){await this.ensure();return this.eval(`(()=>{const out=[];let n=0;const seen=new Set();
  const visible=e=>{const r=e.getBoundingClientRect();const s=getComputedStyle(e);return r.width>2&&r.height>2&&r.bottom>0&&r.right>0&&r.top<innerHeight&&r.left<innerWidth&&s.visibility!=='hidden'&&s.display!=='none'&&s.opacity!=='0'};
  for(const e of document.querySelectorAll('a[href],button,input,select,textarea,[role=button],[role=link],[role=tab],[role=menuitem],[role=checkbox],[contenteditable=true],summary,label[for]')){if(seen.has(e)||!visible(e))continue;seen.add(e);
   const ref=++n;e.setAttribute('data-cba-ref',ref);const role=e.getAttribute('role')||e.tagName.toLowerCase()+(e.type?'['+e.type+']':'');
   const name=(e.getAttribute('aria-label')||e.innerText||e.value||e.placeholder||e.title||e.alt||'').trim().replace(/\\s+/g,' ').slice(0,80);out.push(ref+' | '+role+' | '+name+(e.href?' → '+e.href.slice(0,100):''));if(n>=150)break}
  return {url:location.href,title:document.title,elements:out}})()`)}
 async clickRef(ref,by='ai'){await this.ensure();if(by==='ai')await this.aiGate();const box=await this.eval(`(()=>{const e=document.querySelector('[data-cba-ref="${Number(ref)}"]');if(!e)return null;e.scrollIntoView({block:'center',inline:'center'});const r=e.getBoundingClientRect();return {x:r.left+r.width/2,y:r.top+r.height/2,name:(e.innerText||e.getAttribute('aria-label')||e.value||'').trim().slice(0,60)}})()`);
  if(!box)throw Error('Element '+ref+' is not on the page any more. Take a new snapshot.');if(by==='ai'){await this.say('AI is clicking '+(box.name?'“'+box.name+'”':''));await this.point(box.x,box.y,true)}this.note({by,action:'click',detail:'#'+ref+' '+box.name});await this.mouse(box.x,box.y);await new Promise(r=>setTimeout(r,300));await this.waitLoad(4000);if(by==='ai')await this.stayInside();return this.status()}
 async focusRef(ref){if(AI.getStore())await this.aiGate();const ok=await this.eval(`(()=>{const e=document.querySelector('[data-cba-ref="${Number(ref)}"]');if(!e)return false;e.scrollIntoView({block:'center'});e.focus();if('value' in e&&e.select)e.select();return true})()`);if(!ok)throw Error('Element '+ref+' is not on the page any more. Take a new snapshot.')}
 // the element under a point: a short CSS selector, its text and a trimmed outerHTML
 async inspect(x,y){await this.ensure();return this.eval(`(()=>{const e=document.elementFromPoint(${Number(x)},${Number(y)});if(!e)return null;const sel=n=>{const parts=[];while(n&&n.nodeType===1&&parts.length<5){let s=n.tagName.toLowerCase();if(n.id){parts.unshift(s+'#'+CSS.escape(n.id));break}const cls=[...n.classList].slice(0,2).map(c=>'.'+CSS.escape(c)).join('');s+=cls;const sib=n.parentElement?[...n.parentElement.children].filter(c=>c.tagName===n.tagName):[];if(sib.length>1)s+=':nth-of-type('+(sib.indexOf(n)+1)+')';parts.unshift(s);n=n.parentElement}return parts.join(' > ')};
  const box=e.getBoundingClientRect();return {url:location.href,tag:e.tagName.toLowerCase(),rect:{x:box.left,y:box.top,w:box.width,h:box.height},selector:sel(e),text:(e.innerText||e.value||'').trim().replace(/\\s+/g,' ').slice(0,120),html:e.outerHTML.slice(0,600)}})()`)}
 async text(max=20000){await this.ensure();const t=await this.eval('document.body?document.body.innerText:""');const {url,title}=this.aiView();return {url,title,text:String(t).replace(/\n{3,}/g,'\n\n').slice(0,max)}}
 async screenshot(){await this.ensure();const r=await this.send('Page.captureScreenshot',{format:'jpeg',quality:60});return r.data}
 stop(){try{this.ws?.close();this.aiWs?.close()}catch{}killTree(this.child);this.child=null;
  this.ws=this.aiWs=null;this.loads.clear();this.clearFrame();this.tabs=[];this.state='stopped'}
}
