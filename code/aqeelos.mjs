// The link to aqeelOS. This app runs on the person's own computer and is shown inside aqeelOS (the Code section).
// Pairing: aqeelOS hands this app its own key through the page (no password typed here). The key lets the app's
// runs reach the person's aqeelOS agents with all their abilities (aqeelos-mcp.mjs), and lets the app update itself.
// Only the aqeelOS address this copy came from (aqeelos.json, written by the download) may show the app in a frame.
import {readFile,writeFile,mkdir,access,unlink} from 'node:fs/promises';
import {spawn} from 'node:child_process';
import {pairedIdentity,requireOwner} from './pairing.mjs';
import {createHash} from 'node:crypto';
import path from 'node:path';
import {verifyUpdate,repoOk,repoIn} from './update-verify.mjs';   // an update is unpacked only when it is what GitHub's main holds (audit H-7)

// fetch's built-in client cuts a response body that is silent for 5 minutes (a run waiting on an approval, a long
// command): engine streams use a copy of it without that limit (Node's bundled undici, reached through the dispatcher
// fetch has made; none yet, or another Node: the default one, and aqeelOS's keep-alive lines every 20 s keep it open)
let longOne=null;const longDispatcher=()=>{if(longOne)return longOne;const d=globalThis[Symbol.for('undici.globalDispatcher.1')];try{if(d?.constructor)longOne=new d.constructor({bodyTimeout:0})}catch{}return longOne||undefined};
export function createAqeelos({root}){
 const FILE=path.join(root,'data','aqeelos.json');let link=null,install=null,connect,withdrawals;
 // (a file saved by Windows tools may start with a byte-order mark)
 const json=async f=>JSON.parse(String(await readFile(f,'utf8')).replace(/^\uFEFF/,''));
 const load=async()=>{if(!link?.token){try{link=await json(FILE)}catch{link={}}}
  if(!install){try{install=(await json(path.join(root,'aqeelos.json'))).aqeelos||{}}catch{install={}}}return link};
 const clean=u=>{try{return new URL(u).origin}catch{return ''}};
 // the aqeelOS addresses allowed to show and drive this app
 async function origins(){await load();return [...new Set([...(install.origins||[]),install.base,link.base,...String(process.env.AQEELOS_ORIGINS||'').split(',')].map(clean).filter(Boolean))]}
 // the domain Live apps get on this aqeelOS (<name>.<domain>), as aqeelOS reports it; asked again for links made before it was sent
 const cleanDomain=d=>/^[a-z0-9.-]{3,200}$/i.test(String(d||''))?String(d).toLowerCase():'';let askedDomain=0;
 async function liveDomain(){if(link.liveDomain||!link.token||Date.now()-askedDomain<600e3)return link.liveDomain||'';askedDomain=Date.now();
  const paired=link;try{const r=await fetch(link.base+'/ui/code/whoami',{headers:{'x-code-protocol':'7',authorization:'Bearer '+link.token},signal:AbortSignal.timeout(8000)});const d=cleanDomain((await r.json()).liveDomain);if(paired===link&&r.ok&&d){link.liveDomain=d;await writeFile(FILE,JSON.stringify(link,null,1),{mode:0o600}).catch(()=>{})}}catch{}return link.liveDomain||''}
 // A pre-protocol server must prove it serves only one person. Never treat an outage as proof.
 const update=()=>Object.assign(Error('Update aqeelOS on the server first'),{status:426,code:'update_server'});
 async function identify(base,token,signal){
  const headers={'x-code-protocol':'7',authorization:'Bearer '+token};
  const r=await fetch(base+'/ui/code/whoami',{headers,signal:signal||AbortSignal.timeout(15000)}),j=await r.json().catch(()=>({}));
  if(!r.ok)throw Object.assign(Error(j.error||'aqeelOS did not accept the key.'),{status:r.status,code:j.code});
  if(!(j.protocol>=7)){
   const list=await fetch(base+'/ui/code/people',{headers,signal:signal||AbortSignal.timeout(8000)});
   if(!list.ok||(await list.json()).people?.length!==1)throw update()}
  return {protocol:j.protocol||1,team:!!j.team,installId:j.installId||'',userId:j.user||'',liveDomain:cleanDomain(j.liveDomain),user:j.name||''}}
 let verifying,verified;
 async function verify(){
  await load();if(!link.token||verified===link&&link.protocol>=7)return;
  if(verifying?.prior===link)return verifying.ready;
  const prior=link,ready=(async()=>{
   askedDomain=Date.now();const identity=await identify(prior.base,prior.token,prior.protocol?undefined:AbortSignal.timeout(5000));if(link!==prior)return;
   if(!identity.installId&&identity.userId===prior.userId)identity.installId=prior.installId;
   if(prior.protocol===identity.protocol&&prior.userId===identity.userId&&prior.installId===identity.installId){verified=prior;return}
   const next={...prior,...identity,user:prior.user||identity.user};
   await connect?.({...next,paired:true,existingKey:true,device:device()});if(link!==prior)return;
   Object.assign(prior,next);verified=prior;await writeFile(FILE,JSON.stringify(link,null,1),{mode:0o600})})();
  verifying={prior,ready};try{await ready}finally{if(verifying?.prior===prior)verifying=null}}
 async function paired(){await load();if(link.token&&!link.protocol)await verify().catch(()=>{});if(withdrawals?.pending)await withdraw(link);return !!link.token}
 async function ready(identityOnly=false){await load();if(link.token&&(verified!==link||!identityOnly&&!(link.protocol>=7)))await verify()}
 async function state(){await load();const allowed=await origins(),domain=await liveDomain();return {protocol:link.protocol,team:link.team,installId:link.installId,paired:!!link.token,base:link.base||install.base||'',user:link.user||'',userId:link.userId||'',origins:allowed,version:install.version||'',device:device(),os:process.platform,liveDomain:domain}}
 // this computer's id in aqeelOS (the first 12 characters of its key's hash, as aqeelOS lists it)
 const device=()=>link?.token?createHash('sha256').update(link.token).digest('hex').slice(0,12):'';
 async function pair(base,token){const o=clean(base);if(!(await origins()).includes(o))throw Error('That aqeelOS address is not allowed for this copy.');
  const next={base:o,token,...await identify(o,token),pairedAt:Date.now()};askedDomain=Date.now();
  // The first lookup after an upgrade may have been offline. Try the old
  // key once more while it can still establish who owned the earlier work.
  if(link.token&&!link.protocol)await verify().catch(()=>{});
  const prior=link,person={...next,paired:true,device:createHash('sha256').update(token).digest('hex').slice(0,12)};
  await connect?.(person);
  verified=link=next;await mkdir(path.dirname(FILE),{recursive:true,mode:0o700});await writeFile(FILE,JSON.stringify(link,null,1),{mode:0o600});
  if(withdrawals?.pending){
   if(prior.token&&prior.base!==o)void withdraw(prior,true);
   await withdraw(next)}
  return state()}
 /* The box's own copy is paired as the owner but used by everyone on Code online: aqeelOS answers its agent list, models,
    runs and publishing only for the person on the short signed note (x-aq-act, nine minutes) it puts on every request.
    The newest note per person is kept here (and in data/acts/, which a run's aqeelOS tools read again on every call),
    so a queued message or a long run keeps acting as that person, never as the owner. Elsewhere there is no note. */
 const acts=new Map(),ACTS=path.join(root,'data','acts');
 const actParts=a=>{const [uid,exp,sg]=String(a||'').split('.');return uid&&/^[\w-]{1,80}$/.test(uid)&&Number(exp)>0&&sg?{uid,exp:Number(exp)}:null};
 function noteAct(a){const p=actParts(a);if(!p||p.exp<Date.now()||p.exp>Date.now()+600e3)return '';const cur=acts.get(p.uid);
  if(!cur||p.exp>cur.exp){acts.set(p.uid,{act:String(a),exp:p.exp});if(!cur||p.exp-(cur.saved||0)>60e3){acts.get(p.uid).saved=p.exp;void mkdir(ACTS,{recursive:true,mode:0o700}).then(()=>writeFile(path.join(ACTS,p.uid),String(a),{mode:0o600})).catch(()=>{})}}return String(a)}
 // the newest note of the person an older note was for ('' when it has run out)
 const freshAct=a=>{const p=actParts(a);if(!p)return '';const cur=acts.get(p.uid),best=cur&&cur.exp>p.exp?cur:{act:String(a),exp:p.exp};return best.exp>Date.now()+5000?best.act:''};
 const actFile=a=>{const p=actParts(a);return p?path.join(ACTS,p.uid):''};
 const anyAct=()=>{let b=null;for(const v of acts.values())if(!b||v.exp>b.exp)b=v;return b&&b.exp>Date.now()+5000?b.act:''};
 const H=(act,more)=>({'x-code-protocol':'7',authorization:'Bearer '+link.token,...(act?{'x-aq-act':freshAct(act)||act}:{}),...more});
 const who=act=>actParts(act)?.uid||'';
 // the person's aqeelOS agents this computer may ask (what Code's picker lists), kept a minute per person
 // Pairing replaces link. A late response cannot populate a new pairing's cache or unpair it.
 const notes=new WeakMap();
 function cache(){if(!notes.has(link))notes.set(link,{agentsBy:new Map(),introsBy:new Map(),pics:new Map()});return notes.get(link)}
 async function agents(act){await load();if(!link.token)return [];const owner=link,{agentsBy}=cache(),k=who(act),hit=agentsBy.get(k);if(hit&&Date.now()-hit.t<60000)return hit.v;let list=hit?.v||[];
  try{const r=await fetch(link.base+'/ui/code/agents',{headers:H(act),signal:AbortSignal.timeout(15000)});const j=await r.json().catch(()=>({}));if(link!==owner)return [];if(r.status===401){link={};await writeFile(FILE,'{}',{mode:0o600}).catch(()=>{});agentsBy.clear();return []}   // aqeelOS no longer knows this key: unpaired, so the page pairs it again
  if(r.ok){list=(j.agents||[]).map(a=>({id:String(a.id),name:String(a.name||a.id),pic:String(a.pic||''),apps:a.apps||[],google:a.google||0}));agentsBy.set(k,{t:Date.now(),v:list})}}catch{}return link===owner?list:[]}
 // the attached agents' introductions for a run (what each is for, its apps and skills by name, a short digest of its
 // work notes for an agent the person owns), kept a minute per person and list
 async function intros(ids,act,ownerId){await load();if(ownerId)requireOwner(ownerId,pairing());if(!link.token||!ids?.length)return [];const owner=link,{introsBy}=cache(),k=who(act)+'|'+ids.join(','),hit=introsBy.get(k);if(hit&&Date.now()-hit.t<60000)return hit.v;
  try{const r=await fetch(link.base+'/ui/code/agents?intro=1&ids='+encodeURIComponent(ids.join(',')),{headers:H(act),signal:AbortSignal.timeout(20000)});if(!r.ok)return [];const v=((await r.json()).agents||[]);if(link!==owner)return [];introsBy.set(k,{t:Date.now(),v});if(introsBy.size>200)introsBy.delete(introsBy.keys().next().value);return v}catch{return []}}
 // the ticket for one run: aqeelOS signs which agents it may ask (aqeelos_ask asks only those)
 async function ticket(agents,project,act){await ready();if(!link.token||!agents?.length)return null;const r=await fetch(link.base+'/ui/code/run-ticket',{method:'POST',headers:H(act,{'content-type':'application/json'}),body:JSON.stringify({agents,project}),signal:AbortSignal.timeout(20000)});
  const j=await r.json().catch(()=>({}));if(!r.ok)throw Error(j.error||'aqeelOS did not accept the attached agents ('+r.status+').');return j}
 // an agent's account and models from aqeelOS › Models (null: not paired, or aqeelOS did not answer). Kept 5 s only, so
 // an account switch there (by hand or automatic) reaches the next run; per person and agent (the answer is that person's)
 const routes=new Map();
 // quick: only whether the models can run (status, before every message): the last yes of ten minutes at once, asked again behind it (28 Dec 2026)
 async function agentModel(agent,act,{quick=false,behind=false,fresh=false}={}){await ready();if(!link.token)return null;const paired=link,a=String(agent||''),k=device()+'|'+who(act)+'|'+a,hit=routes.get(k);if(!fresh&&hit&&Date.now()-hit.t<5000)return hit.v;
  if(quick&&hit?.v?.engine&&Date.now()-hit.t<600e3){void agentModel(agent,act,{behind:true});return hit.v}
  let v=null;try{const r=await fetch(link.base+'/ui/code/agent-model?agent='+encodeURIComponent(a),{headers:H(act),signal:AbortSignal.timeout(20000)});if(r.ok)v=await r.json();else if([400,401,403,404].includes(r.status))v={engine:false,restricted:true}}catch{}
  if(fresh)requireOwner(paired,link);
  if(paired!==link||!v&&behind)return null;   // no answer this time: the last one stays, the run itself says what is wrong
  routes.set(k,{t:Date.now(),v});if(routes.size>500)routes.delete(routes.keys().next().value);return v}
 // "aqeelOS models": aqeelOS runs one turn for an agent on its engine and streams the events back. On the box's copy act
 // is the short signed note aqeelOS put on the person's request (x-aq-act), so the turn runs as them, not as the owner
 // this copy's key belongs to. A person's computer (25 Oct 2026) has no note: its key is that person's, and the engine
 // reaches the project here through the code bridge (bridge.mjs). The stream has no time limit; signal stops reading it.
 async function engineRun(body,act,signal,ownerId){await ready();if(ownerId)requireOwner(ownerId,pairing());if(!link.token)throw Error('This copy of Code is not paired with aqeelOS.');act=freshAct(act);if(!act&&process.env.CBA_ONLINE)throw Error('Open Code from aqeelOS again to run on aqeelOS models (your sign-in note ran out).');
  const r=await fetch(link.base+'/ui/code/engine/run',{method:'POST',headers:H(act,{'content-type':'application/json'}),body:JSON.stringify(body),signal,...(longDispatcher()?{dispatcher:longDispatcher()}:{})});
  if(!r.ok||!r.body){const j=await r.json().catch(()=>({}));throw Object.assign(Error(j.error||'aqeelOS did not start the run ('+r.status+').'),{code:j.code||''})}return r}
 // stop or answer an approval of an engine run, by the handle aqeelOS sent first
 async function engine(what,body,act,ownerId,signal){if(what==='stop')await load();else await ready();if(ownerId)requireOwner(ownerId,pairing());const r=await fetch(link.base+'/ui/code/engine/'+what,{method:'POST',headers:H(act,{'content-type':'application/json'}),body:JSON.stringify(body),signal:signal||AbortSignal.timeout(25000)});
  const j=await r.json().catch(()=>({}));if(!r.ok||what==='check'&&j.ok!==true)throw Object.assign(Error(r.status===404&&link.protocol>=7?'That run has already finished.':j.error||'aqeelOS answered '+r.status),{status:r.status});return j}
 // Old servers ignore this empty chat batch. Only a positive receipt on the
 // current site retires the durable list. A poll or restart retries after an outage.
 async function withdraw(target,leaving=false){
  const retire=withdrawals?.pending;if(!target?.token||!retire)return;
  try{const r=await postWork('chats',{retire,leaving},1500,target);
   if(r.retired===true&&target===link)await withdrawals.confirmed(retire)}catch{}}
 async function unpair(){
  try{await withdrawals?.disconnect();await withdraw(link,true)}
  finally{link={};await writeFile(FILE,'{}',{mode:0o600}).catch(()=>{})}
  return state()}
 // a run with attached agents gets the aqeelOS tools when this computer is paired: the agents (ids and names), the run's
 // ticket, and the project folder the answers' files are saved in (none in Plan only)
 async function mcp(run){await load();if(!link.token||!run?.ticket)return null;return {name:'aqeelos',command:process.execPath,args:[path.join(root,'aqeelos-mcp.mjs')],env:{...(process.versions.electron?{ELECTRON_RUN_AS_NODE:'1'}:{}),AQ_BASE:link.base,AQ_TOKEN:link.token,AQ_PROJECT:String(run?.projectId||''),AQ_AGENTS:JSON.stringify(run.agentList||[]),AQ_TICKET:String(run.ticket),AQ_DIR:String(run.projectDir||''),AQ_PLAN:run.mode==='plan'?'1':'',...(run?.act?{AQ_ACT:freshAct(run.act)||run.act,AQ_ACT_FILE:actFile(run.act)}:{})}}}
 // ask aqeelOS every ~25 s for browser jobs for this computer (an agent's computer_browser). Code is one-way
 // (25 Oct 2026): agents never change Code projects, so this computer reports no projects and takes no project work.
 // The other jobs are code bridge calls of a run this computer started itself (bridge.mjs), answered on bridge-done.
 // Since 28 Dec 2026 it also takes 'api' jobs: one request of the person's own page from another browser (from-browser.mjs
 // decides what that may be). back(): the link works again after a gap (this computer slept or had no network).
 let serving=false,working=0,lastOk=Date.now();function serve({work,back,helperId}){if(serving||process.env.NODE_TEST_CONTEXT)return;serving=true;const wait=ms=>new Promise(r=>setTimeout(r,ms).unref?.());
  (async()=>{for(;;){await load();if(!link.token){await wait(10000);continue}
   const paired=link;try{await ready();if(link!==paired)continue;const r=await fetch(link.base+'/ui/code/poll',{method:'POST',headers:{'x-code-protocol':'7','x-code-helper':helperId,authorization:'Bearer '+link.token,'content-type':'application/json'},body:'{}',signal:AbortSignal.timeout(40000)});
    if(paired!==link)continue;if(r.status===401){await wait(60000);continue}const j=await r.json().catch(()=>({}));if(paired!==link)continue;if(!r.ok){await wait(15000);continue}
    if(withdrawals?.pending)void withdraw(paired);
    if(Date.now()-lastOk>75000)back?.();lastOk=Date.now();
    if(j.job){const job=j.job;void (async()=>{let out;working++;try{out=await work(job)}catch(e){out={state:'failed',text:e.message}}finally{working--}
     // (a bridge answer is tried a second time after a short wait: the engine is waiting on it)
     const tell=()=>paired!==link?Promise.resolve():fetch(link.base+(job.kind==='bridge'?'/ui/code/bridge-done':job.kind==='api'?'/ui/code/work/done':'/ui/code/done'),{method:'POST',headers:{'x-code-protocol':'7',authorization:'Bearer '+link.token,'content-type':'application/json'},body:JSON.stringify({id:job.id,...out}),signal:AbortSignal.timeout(30000)});
     await tell().catch(()=>job.kind!=='browser'?wait(2000).then(tell):null).catch(()=>{})})()}}
   catch{await wait(15000)}}})()}
 /* Self-update (an installed app only, never a developer's git checkout): every 30 minutes it asks aqeelOS for the
    current version; when it differs and no AI run is working, it fetches the new files, keeps its data, installs new
    dependencies if the list changed, and exits; the starter (Windows) or launchd (Mac) brings it back up at once. */
 let updating=false,busyNow=()=>false;
 // dependencies an update needs: installed before it counts as done; a failed install is tried again on the next check
 const PENDING=path.join(root,'data','.deps-pending'),has=f=>access(f).then(()=>true,()=>false);
 const npmInstall=()=>new Promise(res=>{const p=spawn(process.platform==='win32'?'npm.cmd':'npm',['install','--no-audit','--no-fund','--loglevel=error'],{cwd:root,shell:process.platform==='win32',stdio:'ignore'});p.on('exit',c=>res(c));p.on('error',()=>res(-1))});
 async function checkUpdate(busy=busyNow){await load();if(updating||!link.token||!install.version||process.env.CBA_NO_UPDATE)return {state:'off'};if(await access(path.join(root,'.git')).then(()=>true,()=>false)||await access(path.join(root,'..','.git')).then(()=>true,()=>false))return {state:'dev'};
  if(await has(PENDING)&&!busy()){updating=true;try{if(await npmInstall()===0)await unlink(PENDING).catch(()=>{})}finally{updating=false}}
  const h={'x-code-protocol':'7',authorization:'Bearer '+link.token};const v=await fetch(link.base+'/ui/code/version',{headers:h,signal:AbortSignal.timeout(15000)}).then(r=>r.json()).catch(()=>({}));
  if(!v.version||v.version===install.version)return {state:'current',version:install.version};
  if(!(v.protocol>=7))await identify(link.base,link.token);
  if(busy())return {state:'waiting',version:v.version};
  updating=true;try{const r=await fetch(link.base+'/ui/code/update',{headers:h,signal:AbortSignal.timeout(300000)});if(!r.ok)throw Error('aqeelOS answered '+r.status);const buf=Buffer.from(await r.arrayBuffer());
   const before=await readFile(path.join(root,'package.json'),'utf8').catch(()=>'');let n=0;
   const files=unzip(buf).filter(([name])=>!/^(data|node_modules|projects|outputs)\//.test(name));
   // nothing is written until every file is confirmed against GitHub (update-verify.mjs); a failed check leaves the app as it is
   // where updates come from is named once (the install's own aqeelos.json, else the first update) and kept in data/, which no update writes
   const PIN=path.join(root,'data','update-source');let repo=(await readFile(PIN,'utf8').catch(()=>'')).trim();if(!repoOk(repo))repo=repoOk(install.repo)?install.repo:repoIn(files);
   await verifyUpdate(files,v.version,link.base,{repo});await mkdir(path.dirname(PIN),{recursive:true,mode:0o700});await writeFile(PIN,repo+'\n',{mode:0o600});
   for(const [name,data] of files){const to=path.join(root,name);await mkdir(path.dirname(to),{recursive:true});await writeFile(to,data);n++}
   const after=await readFile(path.join(root,'package.json'),'utf8').catch(()=>'');const deps=s=>{try{const j=JSON.parse(s);return JSON.stringify([j.dependencies,j.optionalDependencies])}catch{return ''}};
   if(deps(before)!==deps(after)||await has(PENDING)){await mkdir(path.dirname(PENDING),{recursive:true,mode:0o700});await writeFile(PENDING,v.version,{mode:0o600});const code=await npmInstall();if(code!==0)throw Error('installing what the update needs failed (npm exit '+code+'); it is tried again on the next check');await unlink(PENDING).catch(()=>{})}
   // work started during the download is not cut off: the restart waits until nothing is running
   console.log('aqeelOS Code updated to '+v.version+' ('+n+' files); restarting when idle');void (async()=>{while(busy())await new Promise(r=>setTimeout(r,15000));setTimeout(()=>process.exit(0),500)})();return {state:'updated',version:v.version}}
  catch(e){updating=false;console.warn('update failed:',e.message);return {state:'failed',error:e.message}}}
 function autoUpdate(busy){busyNow=busy;if(process.env.NODE_TEST_CONTEXT)return;const tick=()=>checkUpdate(busy).catch(()=>{});setTimeout(tick,120000).unref?.();setInterval(tick,1800000).unref?.()}
 // each finished run's tokens go to aqeelOS (System › Usage: Code by person, agent and project)
 async function reportUsage(line,ownerId){await load();if(ownerId)requireOwner(ownerId,pairing());if(!link.token)return;await fetch(link.base+'/ui/code/run-usage',{method:'POST',headers:{'x-code-protocol':'7',authorization:'Bearer '+link.token,'content-type':'application/json'},body:JSON.stringify(line),signal:AbortSignal.timeout(15000)}).catch(()=>{})}
 async function people(){await load();if(!link.token)return [];const owner=link,c=cache();if(c.people&&Date.now()-c.people.t<60000)return c.people.v;
  try{const r=await fetch(link.base+'/ui/code/people',{headers:{'x-code-protocol':'7',authorization:'Bearer '+link.token},signal:AbortSignal.timeout(10000)});if(r.ok)c.people={v:(await r.json()).people||[],t:Date.now()}}catch{}return owner===link?c.people?.v||[]:[]}
 // Live: send a project (zip) to aqeelOS, which runs it on the server at <slug>.<its Live domain>
 async function publish(zip,{name,slug,repo,db,visibility,approved},act){await load();if(!link.token)throw Error('Connect this app to aqeelOS first (open Code in aqeelOS).');
  const q=new URLSearchParams({name:name||'',slug:slug||'',repo:repo||'',db:db?'1':'',...(visibility?{visibility}:{}),...(approved?{approved}:{})});
  const r=await fetch(link.base+'/ui/code/publish?'+q,{method:'POST',headers:H(act,{'content-type':'application/zip'}),body:zip,signal:AbortSignal.timeout(600000)});
  const j=await r.json().catch(()=>({}));if(!r.ok)throw Error(j.error||'aqeelOS did not take it ('+r.status+').');return j}
 /* Team folders (Plan 4, 25 Oct 2026): the hub's small calls (share, members, history), and the address and key git uses
    for the team remote. The key goes to git only as a header for that address while Code runs it, never into a file. */
 async function team(route,body){await load();if(!link.token)throw Error('Connect this app to aqeelOS first (open Code in aqeelOS).');
  const r=await fetch(link.base+'/ui/code/team'+route,{method:body?'POST':'GET',headers:{'x-code-protocol':'7',authorization:'Bearer '+link.token,...(body?{'content-type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{}),signal:AbortSignal.timeout(30000)});
  const j=await r.json().catch(()=>({}));if(!r.ok){const e=Error(j.error||'aqeelOS answered '+r.status);e.status=r.status;throw e}return j}
 async function teamGit(){await load();if(!link.token)throw Error('Connect this app to aqeelOS first (open Code in aqeelOS).');return {base:link.base,token:link.token}}
 // is an address free, and how is a publish going (asked of aqeelOS as this computer's person)
 async function live(what,q,act){await load();if(!link.token)throw Error('Connect this app to aqeelOS first (open Code in aqeelOS).');
  const r=await fetch(link.base+'/ui/code/live-'+what+'?'+new URLSearchParams(q),{headers:H(act),signal:AbortSignal.timeout(20000)});const j=await r.json().catch(()=>({}));if(!r.ok)throw Error(j.error||'aqeelOS did not answer ('+r.status+').');return j}
 // Code from another browser (from-browser.mjs): the copy of the projects and chats, and the messages waiting for this computer
 const pairing=()=>pairedIdentity({...link,device:device(),paired:!!link?.token});
 async function work(route,body,owner){await ready();if(owner)requireOwner(owner,pairing());if(!link.token)throw Error('Connect this app to aqeelOS first (open Code in aqeelOS).');return postWork(route,body)}
 async function postWork(route,body,wait=60000,target=link){const r=await fetch(target.base+'/ui/code/work/'+route,{method:'POST',headers:{'x-code-protocol':'7',authorization:'Bearer '+target.token,'content-type':'application/json'},body:JSON.stringify(body),signal:AbortSignal.timeout(wait)});
  const j=await r.json().catch(()=>({}));if(!r.ok){const e=Error(j.error||'aqeelOS answered '+r.status);e.status=r.status;throw e}return j}
 async function report(r){await load();if(!link.token)return;await fetch(link.base+'/ui/code/report',{method:'POST',headers:{'x-code-protocol':'7',authorization:'Bearer '+link.token,'content-type':'application/json'},body:JSON.stringify({...r,version:install.version||'dev'}),signal:AbortSignal.timeout(15000)}).catch(()=>{})}
 // an agent's picture for the chips, through this computer's link (the page cannot sign in to aqeelOS itself); kept an hour per agent and version
 async function avatar(id,v,act){id=String(id||'');if(!/^[\w-]{1,80}$/.test(id)||!link.token)return null;const owner=link,{pics}=cache(),k=who(act)+'|'+id+'|'+v,hit=pics.get(k);if(hit&&Date.now()-hit.t<3600e3)return hit.p;
  try{const r=await fetch(link.base+'/ui/code/avatar/'+encodeURIComponent(id),{headers:H(act),signal:AbortSignal.timeout(15000)});if(!r.ok)return null;
   const type=r.headers.get('content-type')||'';if(!/^image\/(png|jpeg|webp)$/.test(type))return null;const body=Buffer.from(await r.arrayBuffer());if(link!==owner||body.length>1e6)return null;
   const p={type,body};if(pics.size>100)pics.clear();pics.set(k,{t:Date.now(),p});return p}catch{return null}}
 return {origins,state,settleIdentity:()=>ready(true),pairing,checksModelAtRun:()=>link?.protocol>=7,version:()=>install?.version||'',paired,onPair:(fn,phone)=>{connect=fn;withdrawals=phone},device,pair,unpair,mcp,agents,avatar,intros,ticket,noteAct,freshAct,anyAct,agentModel,engineRun,engine,serve,checkUpdate,autoUpdate,busy:()=>Boolean(busyNow()||working||updating),reportUsage,people,publish,live,report,work,team,teamGit}}
// the entries of a stored (uncompressed) zip, as aqeelOS makes them
function unzip(buf){const out=[];let i=0;while(i+30<=buf.length&&buf.readUInt32LE(i)===0x04034b50){const size=buf.readUInt32LE(i+18),nl=buf.readUInt16LE(i+26),xl=buf.readUInt16LE(i+28);
  const name=buf.slice(i+30,i+30+nl).toString();const start=i+30+nl+xl;out.push([name,buf.slice(start,start+size)]);i=start+size}return out}
