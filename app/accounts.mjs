// Claude accounts for aqeelOS: several Claude subscriptions side by side, live plan usage, which agent uses
// which account, and optional automatic switching when an account runs low.
// Each account is its own Claude Code config folder (CLAUDE_CONFIG_DIR); the main one is ~/.claude.
// Hermes' Claude plugin is pointed at an account per agent with its `claude_config_dir` setting.
import {readStore,writeStore,atomicWrite} from './store.mjs';
import {singleFlight as oneAtATime} from './loop-guard.mjs';
import {spawn,execFile} from 'node:child_process';
import {readFile,writeFile,mkdir,rename,rm,readdir,cp,access,stat,copyFile,appendFile} from 'node:fs/promises';
import {homedir} from 'node:os';
import path from 'node:path';
import {hermes as hq,setKey,readConfig,pick,editEnv,agentNames,setStatus,getStatus,LIVE_APP,homeOf} from './agentops.mjs';
import {allowed,trim,setRule,ownerOf,seedOpen,addOpen,isOpen,restricted} from './skills-policy.mjs';import {shipped} from './builtin-skills.mjs';import {follow,folderSig} from './skill-follow.mjs';
import {swr} from './swr.mjs';
import {createClaudeRenew} from './claude-renew.mjs';
import {providerUnavailable} from './provider-limits.mjs';import {stuckAgents,STUCK_HOLD} from './stuck-limit.mjs';
import {providerPlugins} from './code-agent.mjs';import {enableReloaded} from './agent-reload.mjs';
import {createAgyQuota,claudeHeaderUsage,deadLogins,refusedAccount} from './usage-extra.mjs';import {withExtras,chosenAccount,chooseAccount,splitSlug} from './model-accounts.mjs';import {createModelCatalog} from './model-catalog.mjs';import {modelStats} from './ledger.mjs';
import {accountStates} from './account-state.mjs';
import {groupEntries,planGroups,normalise,nextPick,rankMembers,moves24,stepAgent,pinState,afterMove,pinFromEvents,upGate,movesToday,singleFlight,DAY_MAX} from './account-pools.mjs';

const HOME=homedir();
const CLAUDE=process.env.CLAUDE_BIN||path.join(HOME,'.local','bin','claude');
const HERMES_HOME=process.env.HERMES_HOME||path.join(HOME,'.hermes');
const PLUGIN='claude-subscription-directsdk-experimental';
const SETTING=`plugins.entries.${PLUGIN}.settings.claude_config_dir`;
const ACCOUNTS_DIR=path.join(HOME,'.claude-accounts');
const MAIN={id:'main',label:'Main account',dir:path.join(HOME,'.claude')};

// Set up a brand-new agent (plugin, model, gateway key); server.mjs also calls it for agents members create.
export let setupAgentFn=null;
export const export_setups={running:()=>0,wait:()=>Promise.resolve()};   // setups in progress, counted by /healthz so a deploy waits for them
// for agent-defaults.mjs: copying skills, and what runs after a new agent is set up
// Every account and provider in the priority list used up (12 Nov 2026: all four of Elkiya's were at 100% and agents still moved 148 times in a day).
// used(entry) → percent or null (unknown: never counts as used up), resetAt(entry) → ms or null. all is true only when EVERY entry is known to be
// used up (a provider in an outage counts); until is the earliest time any of them works again (null when no reset time is known).
export function exhaustion(priority,used,resetAt,{held=()=>false,full=99}={}){const list=priority||[];if(!list.length)return {all:false,until:null};
 let all=true,until=null;for(const e of list){const u=used(e);if(!(held(e)||u!==null&&u>=full)){all=false;break}const t=resetAt(e);if(t&&(until===null||t<until))until=t}
 return {all,until:all?until:null}}
// when a used-up entry works again: the latest reset among its windows that are full (all of them must reset)
export const entryReset=(wins,full=99)=>{const t=(wins||[]).filter(w=>(w.used||0)>=full&&w.resets).map(w=>Date.parse(w.resets)).filter(Number.isFinite);return t.length?Math.max(...t):null};
// Anthropic's usage call is refused (429) for some accounts every time (12 Nov 2026, Elkiya "main": never a reading, and it was at
// its weekly limit). Such an account whose last refusal said "limit, resets <time>" is at its limit until then, not "unknown".
export const limitNote=(refused,note,now=Date.now())=>refused&&note?.until>now?{until:note.until,text:'At its limit until '+new Date(note.until).toISOString().slice(0,16).replace('T',' ')+' UTC (from its last refusal).'}:null;
// Telegram messages sent while the engine was down (the nightly restart, a deploy) are kept and answered after the start;
// the engine's default throws them away (owner, 18 Nov 2026: two "redo" messages at 00:16 got no answer). Only where nobody chose.
// Telegram is on either through a settings block or only through TELEGRAM_BOT_TOKEN in the agent's .env (the support agents);
// a block holding only extra (no "enabled") leaves the engine's own switch-on from the token as it was.
export const keepQueueKeys=(c,env='')=>{const t=c?.platforms?.telegram,on=(t&&typeof t==='object')||/^TELEGRAM_BOT_TOKEN=\S/m.test(env);
 return on&&c&&(t===null||t===undefined||typeof t==='object')&&t?.extra?.drop_pending_on_cold_boot===undefined?['platforms.telegram.extra.drop_pending_on_cold_boot']:[]};
export const accountHooks={idle:null,exhausted:null,capped:null,giveSkills:null,trimSkills:null,forgetSkills:null,afterSetup:null,moveOff:null,keyStatus:null,keyCheck:null,held:null,backupSync:null};   // keyStatus/keyCheck: connect.mjs (API keys tested); held/backupSync: backup-models.mjs
export const QUICK_TTL=60*60e3;   // and how old it may be when a person waits for it (28 Dec 2026)
export const OPTIONS_TTL=4*60e3;   // how long one agent's model options answer is reused (9 Dec 2026)
// The text `claude auth login` prints, as a person reads it: without colour codes (CSI) and without terminal links (OSC 8,
// ESC ]8;;<url> BEL <text> ESC ]8;; BEL). 9 Dec 2026: Claude Code 2.1.301's sign-in link was refused at Anthropic's callback,
// and Claude Code 2.1.340 wraps its new link in an OSC 8 link. aqeelOS stripped only colour codes, so the link it showed ran
// on through the hidden part ("…yvk%07https://claude.ai/…%1B]8;;") and claude.ai said "Missing client_id parameter".
export const termText=s=>String(s).replace(/\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)/g,'').replace(/\x1b\[[0-?]*[ -/]*[@-~]/g,'');
// the sign-in link in that text: up to the first space or control character
export const loginLink=s=>(/https:\/\/[^\s\x00-\x1f\x7f]+/.exec(String(s))||[])[0]||null;
export function createAccounts(DATA,{codeRoot=path.join(HOME,'apps','aqeel-code')}={}){
 const FILE=path.join(DATA,'accounts.json'),LIM_FILE=path.join(DATA,'claude-limits.json');let lims=null;
 const limits=async()=>lims||=await readFile(LIM_FILE,'utf8').then(JSON.parse,()=>({}));
 // store.mjs: only a missing file is a new install; an unreadable accounts.json is never taken for empty and saved over (audit H4)
 const load=()=>readStore(FILE,{accounts:[],assign:{},auto:{on:false,threshold:90},events:[]});
 // every write is a change applied to a fresh read, one after another, so a slow writer (auto-switch, a sign-in
 // finishing) never saves a stale copy over another's change; each write has its own tmp file; a change that returns false saves nothing
 let saving=Promise.resolve();
 const update=fn=>{const p=saving.then(async()=>{const d=await load();const r=await fn(d);if(r===false)return r;await writeStore(FILE,JSON.stringify(d,null,1));return r});saving=p.catch(()=>{});return p};
 // every model move: kept here (the last 50), in DATA/model-moves.jsonl for good, and told to the owner (accountHooks.tell)
 // unless a person made it by hand (6 Nov 2026: seven agents moved to GPT in silence)
 const event=(x,e)=>{x.events=[e,...(x.events||[])].slice(0,50);appendFile(path.join(DATA,'model-moves.jsonl'),JSON.stringify({at:new Date(e.t||Date.now()).toISOString(),...e})+'\n').catch(()=>{});
  // each move also sets that agent's pin and counts its automatic moves today (account-pools.mjs afterMove): kept per agent in the file, so
  // other agents' events or a restart never lift a pin (12 Nov 2026: the pin was read from the last 50 events and lasted about 3 hours)
  const am=afterMove({moved:x.moved?.[e.profile],hand:e.why==='Chosen by hand',now:e.t||Date.now()});(x.pins||={})[e.profile]=am.pin;if(am.moved)(x.moved||={})[e.profile]=am.moved;
  if(e.why!=='Chosen by hand')Promise.resolve(accountHooks.tell?.(e)).catch(()=>{})};
 const all=d=>[{...MAIN,label:d.mainLabel||MAIN.label},...d.accounts.filter(a=>a.id!=='main')];
 const run=(cmd,args,env={},timeout=30000)=>new Promise(res=>execFile(cmd,args,{env:{...process.env,...env},timeout,maxBuffer:4e6},(err,stdout,stderr)=>res({ok:!err,out:String(stdout||''),err:String(stderr||err?.message||'')})));

 /* ---------- account details: `claude auth status` (a CLI run) and Anthropic's usage call per account. The last answer
    is used at once and read again behind the scenes after 60 s; sign-in, sign-out, rename and ?fresh=1 read it new.
    With quick (the Accounts page) an account never read yet waits at most 3 s, then shows as not checked yet. ---------- */
 const cache=swr({fresh:60000,cap:3000});
 // Anthropic answers its usage call only now and then: asked often, it refuses with 429 (5 Nov 2026: the Accounts page
 // went blank, and switching lost its numbers). So each account is asked at most every 5 minutes, one ask at a time;
 // the last good reading is kept with its time and shown until a newer one comes; after a refusal it waits (its
 // Retry-After, else 5 minutes, doubling up to 30). Only an expired sign-in (401) clears what is shown.
 // Kept on disk too (9 Nov 2026): after a restart the numbers stayed blank until Anthropic answered again, and every restart asked anew.
 const usageSeen=new Map(),USAGE_EVERY=5*60e3,USAGE_FILE=path.join(DATA,'claude-usage.json');let usageLoaded=false;
 const usageSave=()=>{const o={};for(const [k,v] of usageSeen){const {usage,extra,at,next,wait,error,dead,via,refused}=v;o[k]={usage,extra,at,next,wait,error,dead,via,refused}}return writeStore(USAGE_FILE,JSON.stringify(o)).catch(()=>{})};   // 21 Nov 2026: one shared .tmp name let two saves at once leave a stray byte ("}}}"), so the file stopped parsing; writeStore queues per file, own tmp each
 async function usageFetch(id,token){if(!usageLoaded){usageLoaded=true;try{for(const [k,v] of Object.entries(JSON.parse(await readFile(USAGE_FILE,'utf8'))))if(!usageSeen.has(k))usageSeen.set(k,v)}catch{}}
  const s=usageSeen.get(id)||{};usageSeen.set(id,s);const now=Date.now();
  if(s.asking)return s;if(s.at&&now-s.at<USAGE_EVERY||now<(s.next||0))return s;
  s.asking=(async()=>{try{const r=await fetch('https://api.anthropic.com/api/oauth/usage',{headers:{authorization:'Bearer '+token,'anthropic-beta':'oauth-2025-04-20',accept:'application/json','user-agent':'claude-code/2.1.0'},signal:AbortSignal.timeout(15000)});
    if(r.ok){const u=await r.json();const win=k=>u[k]?{used:Math.round(Number(u[k].utilization)||0),resets:u[k].resets_at||null}:null;
     s.usage={session:win('five_hour'),week:win('seven_day'),opus:win('seven_day_opus'),sonnet:win('seven_day_sonnet')};
     const ex=u.extra_usage;s.extra=ex?.is_enabled?{used:ex.used_credits,limit:ex.monthly_limit,currency:ex.currency||'USD'}:null;
     Object.assign(s,{at:Date.now(),next:0,wait:0,error:null,dead:false,via:null,refused:false})}
    else if(r.status===401){Object.assign(s,{usage:null,extra:null,dead:true,error:'Sign-in expired. It refreshes the next time this account is used.',next:Date.now()+60e3})}
    else{const ra=Number(r.headers.get('retry-after'))||0;s.wait=Math.min(30*60e3,Math.max(5*60e3,ra*1000,(s.wait||0)*2));s.next=Date.now()+s.wait;s.dead=false;
     s.error=r.status===429?'Anthropic is not giving out usage right now. It tries again by itself.':'Usage unavailable ('+r.status+')';
     // 12 Nov 2026: the main account's call answered 429 all day while the account itself was fine (34% / 24%): the engine's gateways ask the
     // same token for the same numbers. A 1-token answer carries them in its headers (also at the limit), so show those instead of a blank.
     const h=r.status===429?await claudeHeaderUsage(token):r.status===403&&refusedAccount(await r.text().catch(()=>''))?{refused:true}:null;
     // refused: no room at all, so its agents move on and none comes back; asked again every 10 minutes, so a paid plan is noticed by itself
     if(h?.refused)Object.assign(s,{usage:null,extra:null,via:null,refused:true,wait:0,next:Date.now()+10*60e3,error:'Claude refuses this account. Its plan has ended or a payment is due.'});
     else if(h){s.usage=h;s.via='headers';Object.assign(s,{at:Date.now(),wait:0,next:Date.now()+10*60e3,error:null,refused:false})}}}
   catch{s.wait=Math.min(30*60e3,Math.max(5*60e3,(s.wait||0)*2));s.next=Date.now()+s.wait;s.error='Could not reach Anthropic.'}usageSave()})().finally(()=>{s.asking=null});
  await s.asking;return s}
 const details=(a,fresh,quick)=>cache.get(a.id,()=>readDetails(a),{force:!!fresh,partial:quick?()=>({id:a.id,label:a.label,main:a.id==='main',signedIn:false,partial:true}):undefined});
 async function readDetails(a){
  const v={id:a.id,label:a.label,main:a.id==='main',signedIn:false};
  // Read-only here: the sign-in file and Claude's own account file, never a CLI run that could renew the login.
  // Renewing is done in one place only, claude-renew.mjs, under the engine's and Claude Code's locks (25 Oct). expiresAt 0
  // is how Claude marks a login it gave up on; a login the renewer found dead counts as signed out too. The main
  // account's email is in ~/.claude.json, another account's in <its folder>/.claude.json.
  let creds=null;try{creds=JSON.parse(await readFile(path.join(a.dir,'.credentials.json'),'utf8')).claudeAiOauth}catch{}
  if(creds){const acc=await readFile(a.id==='main'?path.join(HOME,'.claude.json'):path.join(a.dir,'.claude.json'),'utf8').then(t=>JSON.parse(t).oauthAccount||{},()=>({}));
   Object.assign(v,{checked:true,signedIn:!!(creds.accessToken||creds.refreshToken)&&Number(creds.expiresAt)>0,email:acc.emailAddress||'',org:acc.organizationName||'',plan:creds.subscriptionType||''})}
  else{// no file (a keychain login, or a folder that never signed in): ask the CLI, which has nothing here to renew
   const st=await run(CLAUDE,['auth','status'],a.id==='main'?{}:{CLAUDE_CONFIG_DIR:a.dir},20000);
   // checked: the status really answered (a timed-out check is unknown, not "signed out")
   try{const j=JSON.parse(st.out);Object.assign(v,{checked:true,signedIn:!!j.loggedIn,email:j.email||'',org:j.orgName||'',plan:j.subscriptionType||''})}catch{}}
  if(creds){v.plan=v.plan||creds.subscriptionType||'';v.tier=creds.rateLimitTier||'';v.tokenExpires=creds.expiresAt||null}
  const lost=renew.out(a.id);if(lost&&v.signedIn){v.signedIn=false;v.usageError=lost.why}
  if(v.signedIn&&creds?.accessToken){const s=await usageFetch(a.id,creds.accessToken);
   if(s.usage){v.usage=s.usage;if(s.extra)v.extra=s.extra;v.usageAt=s.at;if(s.via)v.usageVia=s.via}
   if(s.refused)v.refused=true;
   if(s.error&&(!s.usage||s.dead))v.usageError=s.error;
   const ln=limitNote(!!s.error&&!s.usage&&!s.dead&&!s.refused,(await limits())[a.id]);if(ln){v.limit={until:ln.until};v.usageError=ln.text}}
  return v;
 }
 // an agent's answer said its Claude account hit a limit: kept with the reset time, for the Usage page and the cloud fixer
 async function noteLimit(profile,text){const i=providerUnavailable(text,{strict:true});if(!i||i.kind!=='limit'||!i.resetAt)return null;const e=await entryOf(await load(),profile).catch(()=>'');if(!e.startsWith(PLUGIN_KEY))return null;
  const id=e.slice(PLUGIN_KEY.length);(await limits())[id]={until:i.resetAt,at:Date.now(),why:i.why.slice(0,120)};await atomicWrite(LIM_FILE,JSON.stringify(lims),{mode:0o600}).catch(()=>{});cache.drop?.(id);return {id,until:i.resetAt}}
 const headroom=v=>v?.usage?100-Math.max(v.usage.session?.used||0,v.usage.week?.used||0,v.usage.opus?.used||0,v.usage.sonnet?.used||0):-1;

 /* ---------- which agent uses which account ---------- */
 const agents=()=>agentNames();
 async function assign(d,profile,accountId,why){
  const a=all(d).find(x=>x.id===accountId);if(!a)throw new Error('Unknown account');
  if(!/^[a-z0-9][a-z0-9_-]{0,63}$/i.test(profile))throw new Error('Bad agent name');
  // Main account: an empty setting falls back to Claude's default sign-in.
  const r=await hq(profile,['config','set',SETTING,a.id==='main'?'':a.dir]);
  if(!r.ok)throw new Error('The engine did not accept the change: '+(r.err||r.out).slice(0,200));
  d.assign[profile]=a.id;await update(x=>{x.assign=x.assign||{};x.assign[profile]=a.id;if(why)event(x,{t:Date.now(),profile,to:a.id,why})});
 }

 /* ---------- adding an account: claude auth login in its own folder ---------- */
 const logins=new Map(); // id → {child,out,state}
 async function startLogin(label){
  // no name asked first (25 Oct): "Claude account 2", 3… and Rename later
  const d=await load();label=String(label||'').trim()||'Claude account '+(all(d).length+1);const slug=(String(label||'account').toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'')||'account').slice(0,32);
  // an id no saved account, sign-in in progress or folder on disk has (two sign-ins at once never share a folder)
  const taken=async id=>all(d).some(a=>a.id===id)||logins.has(id)||await access(path.join(ACCOUNTS_DIR,id)).then(()=>true,()=>false);
  let id=slug,n=2;while(await taken(id)||logins.has(id))id=slug+'-'+n++;logins.set(id,{state:'starting'});
  const dir=path.join(ACCOUNTS_DIR,id);
  // the id is reserved above: a folder or start that fails gives it back (no sign-in is left "starting" for ever)
  try{await mkdir(dir,{recursive:true,mode:0o700})}catch(e){logins.delete(id);throw new Error('Could not start the sign-in: '+e.message)}
  return runLogin(id,{dir,label:String(label||id).slice(0,60)},{CLAUDE_CONFIG_DIR:dir},async()=>{await update(d2=>{if(!d2.accounts.some(a=>a.id===id))d2.accounts.push({id,label:s0(id).label,dir})})});
 }
 const s0=id=>logins.get(id)||{};
 // the one renewer of every Claude login (see claude-renew.mjs); an account in the middle of signing in is left alone
 const renew=createClaudeRenew({accounts:async()=>all(await load()),busy:id=>/^(starting|running)$/.test(logins.get(id)?.state||''),live:LIVE_APP});
 // one `claude auth login` run: output kept for the code step, done() on success, fail() on any other end (cancel,
 // a refused code, the 10-minute limit). env {} = the main account in Claude's default place.
 async function runLogin(id,s,env,done,fail=async()=>{}){let child;
  const e={...process.env,BROWSER:'true',...env};if(!env.CLAUDE_CONFIG_DIR)delete e.CLAUDE_CONFIG_DIR;
  try{child=spawn(CLAUDE,['auth','login'],{env:e,stdio:['pipe','pipe','pipe']})}catch(er){logins.delete(id);await fail().catch(()=>{});throw new Error('Could not start the sign-in: '+er.message)}
  Object.assign(s,{child,out:'',state:'running'});logins.set(id,s);let end;s.closed=new Promise(r=>end=r);
  child.on('error',er=>{s.state='failed';s.out+='\n'+er.message});
  let raw='';const add=b=>{raw=(raw+String(b)).slice(-16000);s.out=termText(raw).slice(-8000)};child.stdout.on('data',add);child.stderr.on('data',add);
  child.on('close',async code=>{try{s.state=code===0?'done':'failed';if(code===0)await done();else await fail()}catch(er){s.state='failed';console.warn('account sign-in',er.message)}finally{cache.drop(id);end();accountHooks.backupSync?.('sign-in')}});
  setTimeout(()=>{if(s.state==='running'){s.state='failed';child.kill()}},10*60000).unref();
  for(let i=0;i<40&&!loginLink(s.out)&&s.state==='running';i++)await new Promise(r=>setTimeout(r,250));
  return {id,url:loginLink(s.out),state:s.state}}
 /* ---------- reconnecting an account that is there already: the same sign-in, in that account's own folder (main: Claude's
    default place), so its id, name, priority and agents stay. Its sign-in file is copied to .credentials.json.bak-<time>
    first and put back if the sign-in is cancelled or fails, unless something renewed the login meanwhile. ---------- */
 const credsOf=t=>{try{return JSON.parse(t).claudeAiOauth||null}catch{return null}};
 async function reconnect(id){const d=await load();const a=all(d).find(x=>x.id===id);if(!a)throw new Error('Unknown account');
  // one sign-in per account: an unfinished one (its window closed without Cancel) ends first and puts its copy back
  const old=logins.get(id);if(old?.state==='running'){old.child.kill();await old.closed}
  const f=path.join(a.dir,'.credentials.json'),bak=f+'.bak-'+Date.now();
  const before=await readFile(f,'utf8').catch(()=>null);if(before!==null)await copyFile(f,bak);
  const restore=async()=>{if(before===null)return;const now=await readFile(f,'utf8').catch(()=>null);if(now===before)return;
   const c=credsOf(now),b=credsOf(before);if(c?.refreshToken&&c.refreshToken!==b?.refreshToken&&Number(c.expiresAt)>Date.now()){console.log('reconnect',id,'ended; kept the newer sign-in that appeared meanwhile');return}
   const t=f+'.'+process.pid+'.tmp';await copyFile(bak,t);await rename(t,f);console.log('reconnect',id,'ended without signing in; sign-in file put back')};
  // the five newest copies are kept, older ones go (each is a whole sign-in)
  const prune=async()=>{const l=(await readdir(a.dir).catch(()=>[])).filter(n=>/^\.credentials\.json\.bak-\d+$/.test(n)).sort().reverse();for(const n of l.slice(5))await rm(path.join(a.dir,n),{force:true})};
  return runLogin(id,{dir:a.dir,label:a.label,reconnect:true},a.id==='main'?{}:{CLAUDE_CONFIG_DIR:a.dir},async()=>{console.log('reconnect',id,'signed in');await forget('claude:'+id,true);await prune()},async()=>{await restore();await prune()})}
 const loginState=id=>{const s=logins.get(id);return s?{state:s.state,hint:s.state==='done'?'Signed in.':s.state==='failed'?'Sign-in failed: '+(s.out.split('\n').filter(Boolean).slice(-2).join(' ')||'try again'):''}:{state:'gone'}};
 async function sendCode(id,code){const s=logins.get(id);if(!s||s.state!=='running')throw new Error('This sign-in is not running any more. Start again.');
  if(typeof code!=='string'||!code.trim()||code.length>4096)throw new Error('Paste the code from the sign-in page.');
  s.child.stdin.write(code.trim()+'\n');for(let i=0;i<60&&s.state==='running';i++)await new Promise(r=>setTimeout(r,500));
  if(s.state==='running')return {state:'running',hint:/invalid/i.test(s.out)?'That code was not accepted. Copy the whole code and try again.':'Still checking…'};
  return {state:s.state,hint:s.state==='done'?'Signed in.':'Sign-in failed: '+(s.out.split('\n').filter(Boolean).slice(-2).join(' ')||'try again')}}

 /* ---------- every other signed-in provider (ChatGPT, OpenRouter…) with the limits Hermes reports ----------
    Sign-ins are per agent, so each agent's own gateway is asked (/p/<agent>/…) and cached per agent. */
 const GATE=process.env.HERMES_API||'http://127.0.0.1:8642';
 // Nous and Anthropic are left out unless someone connected them on purpose through the Connect dialog (d.allow): the engine
 // calls them signed in on its own (Anthropic through the borrowed Claude login), which is not an account of yours
 const SKIP=/^(nous|anthropic|custom)$|claude-subscription/,ALLOWABLE=/^(nous|anthropic)$/;
 // subscriptions report windows; one that reports none has unknown room (only pay-per-use counts as 0)
 const SUBS=/subscription|codex|antigravity|agy/i;
 const catalogs=()=>catalogs.c||=createModelCatalog({DATA,options:p=>options(p),allow:async()=>(await load()).allow||[],stats:a=>modelStats(HERMES_HOME,a)});   // the one model list (model-catalog.mjs)
 const optionsRaw=profile=>fetch(GATE+(!profile||profile==='default'?'':'/p/'+encodeURIComponent(profile))+'/api/model/options',{headers:{authorization:'Bearer '+(process.env.API_SERVER_KEY||'')},signal:AbortSignal.timeout(20000)}).then(r=>{if(!r.ok)throw new Error('options '+r.status);return r.json()});
 // 9 Dec 2026 (Elkiya audit: 19,993 /api/model/options reads in 48 h, 0.2-2.9 s each inside the one gateway process that serves every
 // agent, while the engine froze 40 times): one read per agent at a time, and an answer is reused for OPTIONS_TTL by every caller
 // (Models page, backup models, routes). fresh: true reads again (nobody needs it today; kept for a sign-in that just changed).
 const optCache=new Map();
 // quick: somebody is waiting for a message to start. The last answer at once when it is under an hour old, and a new read behind it once OPTIONS_TTL is over
 const options=(profile,{fresh=false,quick=false}={})=>{const k=profile||'default',c=optCache.get(k);
  if(quick&&c?.v&&Date.now()-c.t<QUICK_TTL){if(!c.p&&Date.now()-c.t>=OPTIONS_TTL)options(profile).catch(()=>{});return Promise.resolve(structuredClone(c.v))}
  if(c?.p)return c.p.then(v=>structuredClone(v));
  if(c?.v&&!fresh&&Date.now()-c.t<OPTIONS_TTL)return Promise.resolve(structuredClone(c.v));
  const p=optionsRaw(profile).then(v=>{optCache.set(k,{t:Date.now(),v});return v},e=>{if(c?.v)optCache.set(k,{t:c.t,v:c.v});else optCache.delete(k);throw e});
  optCache.set(k,{t:c?.t||0,v:c?.v,p});return p.then(v=>structuredClone(v))};
 const provCache=new Map();   // agent → {t,v}
 // null when that agent's gateway did not answer (and nothing was read before): callers skip instead of guessing
 async function providers(fresh,profile='default'){const hit=provCache.get(profile);
  // the last answer at once; one read behind the scenes once it is a minute old
  if(hit&&!fresh){if(Date.now()-hit.t>=60000&&!hit.r){hit.r=1;providers(true,profile).catch(()=>{})}return withPics(hit.v,profile)}
  try{const j=await options(profile,{fresh:fresh==='force'});
   const allow=(await load()).allow||[];const v=(j.providers||[]).filter(p=>p.authenticated&&(!SKIP.test(p.slug)||allow.includes(p.slug))&&p.slug!=='gemini-subscription').map(p=>({slug:p.slug,name:p.name,models:p.models||[],
    windows:(p.usage?.windows||[]).map(w=>({label:w.label,used:Math.round(Number(w.used_percent)||0),resets:w.resets_at||null,scope:w.scope||'account'})),details:p.usage?.details||[]}));
   await agyFill(v);await deadFill(v,profile);await withExtras(v,{HERMES_HOME}).catch(()=>{});provCache.set(profile,{t:Date.now(),v});return withPics(v,profile)}catch{if(hit)hit.r=0;return hit?withPics(hit.v,profile):null}}
 // Google AI plan (Antigravity): the engine reports no limits for it, so they are read from Google with agy's own sign-in (usage-extra.mjs, every 10 min).
 const agy=createAgyQuota({log:m=>console.log(m)});
 async function deadFill(v,profile){const dead=await deadLogins(path.join(profile==='default'?HERMES_HOME:path.join(HERMES_HOME,'profiles',profile),'auth.json'));
  for(const p of v)if(dead.has(p.slug)){p.dead=true;if(!p.windows.length)p.details=[...p.details,'Its sign-in was refused (401), so no limits show. Sign in again.']}}
 async function agyFill(v){const p=v.find(x=>/antigravity|^agy/i.test(x.slug));if(!p||p.windows.length)return;const q=await agy.read().catch(()=>null);if(!q)return;
  if(q.signedIn===false){p.details=[...p.details,'Not signed in to Antigravity on this server.'];return}
  p.windows=q.windows;if(q.plan)p.details=[...p.details,'Plan: '+q.plan];
  if(q.error)p.details=[...p.details,q.windows.length&&q.at?q.error+' Last read '+new Date(q.at).toLocaleTimeString([],{hour:'2-digit',minute:'2-digit'})+'.':q.error]}
 const worstOf=ws=>Math.max(0,...(ws||[]).filter(w=>w.scope!=='model'&&w.scope!=='image').map(w=>w.used||0));

 /* ---------- the ChatGPT pictures quota: separate from chat use and not in what the gateway reports. The engine logs
    "Codex images API returned HTTP 429" when it runs out; that shows as a Pictures window until a later picture
    works or 5 hours pass. Never counted for switching (scope 'image'). ---------- */
 const PICS_SLUG='openai-codex',picsHit=new Map();   // agent → {at, agent}
 const withPics=(v,profile)=>{const h=picsHit.get(profile);if(!h||Date.now()>h.at+5*3600e3)return v;
  return v.map(p=>p.slug===PICS_SLUG?{...p,windows:[...p.windows,{label:'Pictures',used:100,scope:'image',at:h.at,resets:new Date(h.at+5*3600e3).toISOString()}]}:p)};
 const logT=l=>Date.parse(l.slice(0,19).replace(' ','T')+'Z');   // engine log lines start "YYYY-MM-DD HH:MM:SS" (read as the watchdog does)
 async function tailOf(f,n=262144){try{const st=await stat(f);const {open}=await import('node:fs/promises');const h=await open(f,'r');try{const len=Math.min(n,st.size),b=Buffer.alloc(len);await h.read(b,0,len,st.size-len);return b.toString('utf8')}finally{await h.close()}}catch{return ''}}
 async function picsWatch(){for(const a of await agents()){const dir=a==='default'?HERMES_HOME:path.join(HERMES_HOME,'profiles',a);let hit=0,ok=0;
  for(const f of ['agent.log','errors.log'])for(const l of (await tailOf(path.join(dir,'logs',f))).split('\n')){const t=logT(l);if(!t)continue;
   if(/Codex images API returned HTTP 429/.test(l))hit=Math.max(hit,t);else if(/tool image_generate completed/.test(l))ok=Math.max(ok,t)}
  if(hit>ok&&Date.now()<hit+5*3600e3)picsHit.set(a,{at:hit,agent:a});else picsHit.delete(a)}}
 if(LIVE_APP){const pics=oneAtATime(picsWatch);setInterval(pics,3*60000).unref();setTimeout(pics,15000).unref()}

 /* ---------- priority: the order accounts are used in, across providers ----------
    Entries: {key:'claude:<account id>'|'p:<provider slug>', model}. An agent moves down the list
    when its current entry passes the threshold, and back up once a higher entry has room again.
    Entries of the same kind (Claude subscriptions) form a pool (account-pools.mjs, 12 Nov 2026): inside it there is no
    order, an agent gets the member with the most room; d.solo lists the entries a person took out of their pool.
    Every provider is a group (12 Nov 2026): d.poolMode[kind] is 'room' (Most room first) or 'order' (In my order). */
 const PLUGIN_KEY='claude:';
 async function agentRoute(profile){const dir=profile==='default'?HERMES_HOME:path.join(HERMES_HOME,'profiles',profile);const y=await readFile(path.join(dir,'config.yaml'),'utf8').catch(()=>'');
  const k=key=>((new RegExp('^model:[\\s\\S]*?\\n\\s+'+key+':\\s*(\\S+)','m').exec(y)||[])[1]||'').replace(/^["']|["']$/g,'');return {provider:k('provider'),model:k('default')}}
 async function entryOf(d,profile){const r=await agentRoute(profile);if(r.provider===PLUGIN||!r.provider)return PLUGIN_KEY+(d.assign[profile]||'main');const c=await chosenAccount(profile,r.provider,{HERMES_HOME}).catch(()=>'');return 'p:'+r.provider+(c?'#'+c:'')}   // one account of a provider with several: model-accounts.mjs
 const isClaude=m=>/claude|opus|sonnet|haiku/i.test(String(m||''));
 const must=async(p,why)=>{const r=await p;if(!r?.ok)throw new Error(why+': '+String(r?.err||r?.out||'the engine did not accept the change').slice(0,200));return r};
 async function useEntry(d,profile,e,why){const was=await agentRoute(profile).catch(()=>({}));
  if(e.key.startsWith(PLUGIN_KEY)){await assign(d,profile,e.key.slice(PLUGIN_KEY.length),why);await must(setKey(profile,'model.provider',PLUGIN),'Could not switch '+profile+' to Claude');
   // a Claude account needs a Claude model: one left from another provider (gpt-5…) would fail every message
   if(!e.model&&!isClaude((await agentRoute(profile)).model)){const pl=await options(profile).then(j=>(j.providers||[]).find(p=>p.slug===PLUGIN)).catch(()=>null);const m=(pl?.models||[]).find(isClaude)||pl?.models?.[0];
    if(!m)throw new Error('The Claude sign-in on '+profile+' offers no model yet');await must(setKey(profile,'model.default',m),'Could not set the Claude model')}}
  else{// only switch an agent to a provider THAT agent is signed in to (sign-ins are per agent)
   const {base:slug,acct}=splitSlug(e.key.slice(2));const ok=await options(profile).then(j=>(j.providers||[]).find(p=>p.slug===slug&&p.authenticated)||false).catch(()=>false);
   if(!ok)throw new Error(profile+' is not signed in to '+slug+'; sign in on that agent first');
   await must(setKey(profile,'model.provider',slug),'Could not switch '+profile);
   if(!await chooseAccount(profile,slug,acct,{HERMES_HOME,setKey}).catch(()=>false)&&acct)throw new Error('Could not point '+profile+' at that '+slug+' account');
   if(!e.model&&ok.models?.length){const cur=(await agentRoute(profile)).model;if(!ok.models.includes(cur))await must(setKey(profile,'model.default',ok.models[0]),'Could not set the model')}
   await update(x=>event(x,{t:Date.now(),profile,to:e.key,why:why||''}))}
  if(e.model)await must(setKey(profile,'model.default',e.model),'Could not set the model');
  // a new model is on trial for two hours (trialTick below): if it keeps failing this agent's work, the agent moves on
  {const to=await agentRoute(profile).catch(()=>({}));if(was.model&&to.model&&(to.model!==was.model||to.provider!==was.provider))await update(x=>{(x.trials||={})[profile]={at:Date.now(),key:e.key,from:was,to}})}
  accountHooks.backupSync?.('model changed');   // its backup list starts below where it is now (backup-models.mjs)
 }
 // Claude use for a model: the 5-hour and weekly windows, plus the weekly Opus or Sonnet window when the model is one
 // which limit counts (Models › If an account fails, owner 7 Nov 2026): either (the higher of session and week, default),
 // session, week, or both (only when both are past the line, so the lower one counts)
 let BASIS='either';
 // a window that is used up (99% or more) always counts as full, whichever limit counts: the account would refuse
 const pickUse=(sess,week)=>Math.max(sess,week)>=99?100:BASIS==='session'?sess:BASIS==='week'?week:BASIS==='both'?Math.min(sess,week):Math.max(sess,week);
 const claudeUsed=(u,model)=>pickUse(u.session?.used||0,Math.max(u.week?.used||0,/opus/i.test(model||'')?u.opus?.used||0:0,/sonnet/i.test(model||'')?u.sonnet?.used||0:0));
 // another provider's windows: a week-long window counts as the week, the rest as the session
 const isWeek=w=>/week|7\s*d|seven/i.test(String(w.label||w.name||w.id||''))||Number(w.hours||w.window_hours||0)>=24*6;
 const providerUsed=ws=>{const wk=ws.filter(isWeek),se=ws.filter(w=>!isWeek(w));const m=l=>Math.max(0,...l.map(w=>w.used||0));if(!wk.length)return m(se);if(!se.length)return m(wk);return pickUse(m(se),m(wk))};
 // the windows that count for an agent on a provider account: the account's own, else (Google AI plan: one window per model family,
 // 20 Nov 2026) the family of the model the agent uses, so Most room first can rank Google accounts too
 const famOf=m=>/claude|opus|sonnet|haiku/i.test(m||'')?'Claude':/gemini/i.test(m||'')?'Gemini':'Other';
 const acctWins=(p,model)=>{const own=(p.windows||[]).filter(w=>w.scope!=='model'&&w.scope!=='image');if(own.length)return own;
  return (p.windows||[]).filter(w=>w.scope==='model'&&String(w.label||'').startsWith(famOf(model)))};
 // null = unknown (a check that failed or timed out, a subscription that reports no windows): never a reason to move,
 // never a target. A Claude account that answered "signed out", or that Claude refuses, has no room (100).
 function usageOf(key,det,prov,model){if(key.startsWith(PLUGIN_KEY)){const v=det[key.slice(PLUGIN_KEY.length)];if(!v?.checked)return null;if(!v.signedIn||v.refused)return 100;return v.usage?claudeUsed(v.usage,model):v.limit?100:null}   // v.limit: its last refusal said "at its limit until…"
  const p=(prov||[]).find(x=>x.slug===key.slice(2));if(!p)return null;const ws=acctWins(p,model);
  if(!ws.length)return SUBS.test(p.slug+' '+p.name)?null:0;return providerUsed(ws)}

 // the two windows a pool ranks by: percent used of the 5-hour (session) one and of the week, null when not reported
 const windowsOf=(key,det,prov,model)=>{if(key.startsWith(PLUGIN_KEY)){const u=det[key.slice(PLUGIN_KEY.length)]?.usage;if(!u)return {sess:null,week:null};
   return {sess:u.session?.used??null,week:Math.max(u.week?.used||0,/opus/i.test(model||'')?u.opus?.used||0:0,/sonnet/i.test(model||'')?u.sonnet?.used||0:0)}}
  const p0=(prov||[]).find(x=>x.slug===key.slice(2)),ws=p0?acctWins(p0,model):[],m=l=>l.length?Math.max(...l.map(w=>w.used||0)):null;
  return {sess:m(ws.filter(w=>!isWeek(w))),week:m(ws.filter(isWeek))}};
 // Most room first needs usage that can be read: Claude accounts, a subscription that reports windows (ChatGPT through the engine,
 // Google AI Pro through agy's quota, usage-extra.mjs), or a provider that reports account windows now. A plain API key reports none.
 const readable=(kind,prov)=>{if(kind==='claude')return true;const p=(prov||[]).find(x=>'p:'+x.slug===kind);return !!p&&(SUBS.test(p.slug+' '+p.name)||(p.windows||[]).some(w=>w.scope!=='model'&&w.scope!=='image'))};
 const groupsOf=(d,prov)=>groupEntries(d.priority||[],d.solo,{modes:d.poolMode,readable:k=>readable(k,prov)});
 // An agent's own model order (owner, 16 Nov 2026: "the agent could choose its own priority"). d.orders[agent] lists entries of the main
 // order (key and model) in the agent's order, some switched off for it. Its order = those switched on, as listed, then any entry of the
 // main order it does not mention yet (added later: there as a last resort until someone switches it off). An entry gone from the main
 // order is gone here too. No own list = the main order. Used by every switch: auto-switch, pools, fallbacks, outage moves, move-off.
 const entryKey=e=>e.key+'|'+(e.model||'');
 function orderOf(d,profile){const main=d.priority||[],own=d.orders?.[profile];if(!Array.isArray(own)||!own.length)return main;
  const out=[];for(const e of own){if(e.off)continue;const m=main.find(x=>entryKey(x)===entryKey(e));if(m&&!out.includes(m))out.push(m)}
  for(const m of main)if(!own.some(e=>entryKey(e)===entryKey(m)))out.push(m);return out}
 const groupsFor=(d,profile,prov)=>d.orders?.[profile]?groupEntries(orderOf(d,profile),d.solo,{modes:d.poolMode,readable:k=>readable(k,prov)}):groupsOf(d,prov);
 // an entry can answer with this model: its own model when it sets one, else what its provider offers (every Claude account has the Claude models)
 const servesModel=(e,model,prov)=>e.model?e.model===model:e.key.startsWith(PLUGIN_KEY)?isClaude(model):((prov||[]).find(x=>x.slug===e.key.slice(2))?.models||[]).includes(model);
 // one entry's reading for the ranking (account-pools.mjs): onIt = how many agents are on each entry now
 const reading=(e,det,prov,model,onIt)=>({key:e.key,used:usageOf(e.key,det,prov,model),...windowsOf(e.key,det,prov,model),agents:onIt.get(e.key)||0,held:!!accountHooks.held?.(e.key)});

 /* ---------- auto-switch: move agents off an account that is nearly used up, and back once it has room ---------- */
 const upSeen=new Map();   // agent → the higher entry it could go back to, and since when
 // one check at a time (12 Nov 2026: the timer and the check after each save overlapped, and each of 9 agents was moved twice within a
 // minute). A call during a check asks for one more after it, so a changed setting is still acted on.
 const autoTick=singleFlight(()=>autoTickOnce());
 async function autoTickOnce(){const d=await load();BASIS=['either','session','week','both'].includes(d.auto?.basis)?d.auto.basis:'either';const on=!!d.auto?.on,back=d.auto?.backHome!==false;if(!on&&!back)return;const th=Number(d.auto?.threshold)||90;const accts=all(d);
  // back home: an entry higher in the list is used again once it has this share free (owner's setting, 20% by default)
  const backAt=100-(Number(d.auto?.backFree)||20);
  const det=Object.fromEntries(await Promise.all(accts.map(async a=>[a.id,await details(a)])));
  // a sign-in that answers "rate limit" on every run for hours (stuck-limit.mjs, AU-10): the agent moves to the signed-in account with the most room
  if(on)for(const profile of stuckAgents(await readFile(path.join(HERMES_HOME,'logs','aqeelos-dropped.jsonl'),'utf8').catch(()=>''),Date.now(),p=>Math.max(0,...(d.events||[]).filter(e=>e.profile===p).map(e=>e.t)))){const cur=d.assign[profile]||'main';
   const pin0=d.pins?.[profile]||pinFromEvents(d.events,profile);if(movesToday(d.moved?.[profile])>=DAY_MAX||pinState(pin0).hand)continue;const best=accts.filter(a=>a.id!==cur&&det[a.id]?.signedIn&&!det[a.id].refused).sort((x,y)=>headroom(det[y.id])-headroom(det[x.id]))[0];
   // pinned for STUCK_HOLD (review 21 Nov 2026: with the usual 60-minute settle the back-home step moved it straight back, since a rate
   // limit uses no quota and the old account still looked free); a person's own placement is never overridden (skipped above)
   if(best)await assign(d,profile,best.id,'rate limit on every run for hours on '+(det[cur]?.label||cur)).then(async()=>{const pin={at:Date.now(),until:Date.now()+STUCK_HOLD,why:'rate limit'};
    (d.pins||={})[profile]=pin;await update(x=>{(x.pins||={})[profile]=pin});console.log('auto-switch:',profile,cur,'to',best.id,'(rate limit on every run)')},e=>console.warn('auto-switch',e.message))}
  if((d.priority||[]).length){
   // every entry used up: nobody is moved (there is nowhere to go; it only flipped agents between full accounts). Held until the earliest
   // reset, said once on Health (d.exhausted, one item, not one per agent) and told to the fixer (accountHooks.exhausted)
   {const prov0=await providers(false,'default'),mdl=(await agentRoute('default')).model;
    const ex=exhaustion(d.priority,e=>usageOf(e.key,det,prov0,e.model||(e.key.startsWith(PLUGIN_KEY)&&!isClaude(mdl)?'':mdl)),e=>{
      if(e.key.startsWith(PLUGIN_KEY)){const v=det[e.key.slice(PLUGIN_KEY.length)],u=v?.usage;return !u&&v?.limit?v.limit.until:u?entryReset([u.session&&{used:u.session.used,resets:u.session.resets},u.week&&{used:u.week.used,resets:u.week.resets}].filter(Boolean)):null}
      return entryReset((prov0||[]).find(p=>p.slug===e.key.slice(2))?.windows)},{held:e=>!!accountHooks.held?.(e.key)});
    const until=ex.all?ex.until||Date.now()+30*60e3:0;
    await update(x=>{if(ex.all){if(!x.exhausted){x.exhausted={since:Date.now(),until};console.log('all AI accounts are used up until',new Date(until).toISOString(),': agents stay where they are');return}if(x.exhausted.until===until)return false;x.exhausted.until=until}else if(x.exhausted)delete x.exhausted;else return false});
    accountHooks.exhausted?.(until);if(ex.all)return}
   // Stability first (12 Nov 2026: 148 moves in a day): an agent stays on its entry. It moves when its entry passes the number (inside its
   // pool first, to the member with the most room, then down the list), goes back up as before, and between chats changes
   // member only for one that is clearly better. Each move is counted at once, so a batch of agents spreads over the members.
   const provD=await providers(false,'default'),groupsMain=planGroups(groupsOf(d,provD)),names=await agents(),curOf={},onIt=new Map();
   for(const n of names){curOf[n]=await entryOf(d,n);onIt.set(curOf[n],(onIt.get(curOf[n])||0)+1)}
   for(const profile of names){const prov=await providers(false,profile);if(!prov)continue;   // its gateway did not answer: nothing is known this tick
    const ord=orderOf(d,profile),groups=d.orders?.[profile]?planGroups(groupsFor(d,profile,provD)):groupsMain;
    const cur=curOf[profile],model=(await agentRoute(profile)).model;const pe=ord.find(e=>e.key===cur&&(e.model===model||!e.model))||ord.find(e=>e.key===cur);
    const at=pe?groups.findIndex(g=>g.members.includes(pe)):-1,g=at>=0?groups[at]:null;
    // a provider in an outage (backup-models.mjs) has no room (held), so nobody is moved back up to it before it works again
    const state=e=>reading(e,det,prov,e.model||(e.key.startsWith(PLUGIN_KEY)&&!isClaude(model)?'':model),onIt);
    // an agent someone moved by hand stays where they put it; after any move an agent is pinned for the settle time (account-pools.mjs).
    // Both are kept per agent in the file (d.pins, written with each move); an agent with no pin yet gets it from its last event, as before.
    const now=Date.now(),pin=d.pins?.[profile]||pinFromEvents(d.events,profile),moved=d.moved?.[profile],{free}=pinState(pin,now);
    if(!(at>0&&back&&free))upSeen.delete(profile);
    // between chats: nothing of the agent is running and it has been quiet for a while (server.mjs); unknown counts as busy
    const idle=on&&g?.pool&&free&&movesToday(moved,now)<DAY_MAX?await Promise.resolve(accountHooks.idle?.(profile)).catch(()=>false)===true:false;
    const {cands,capped}=stepAgent({pin,moved,now,plan:{groups,at,cur,state,curState:reading({key:cur},det,prov,model,onIt),th,backAt,on,back,idle,serves:e=>servesModel(e,model,prov),
     // the same higher group had room on two checks minutes apart, so it does not flip back and forth
     upConfirmed:id=>upGate(upSeen,profile,id,now)}});
    // the day's ceiling: this agent is not moved again today by itself; said once (one Health item, accountHooks.capped)
    if(capped){if(!moved.told){moved.told=now;await update(x=>{const m=x.moved?.[profile];if(!m||m.told)return false;m.told=now});console.log('auto-switch:',profile,'reached',DAY_MAX,'moves today and stays where it is');Promise.resolve(accountHooks.capped?.({profile,n:moved.n,max:DAY_MAX})).catch(()=>{})}continue}
    for(const c of cands){const done=await useEntry(d,profile,c.entry,c.why).then(()=>true,er=>{console.warn('auto-switch',er.message);return false});
     if(done){onIt.set(cur,Math.max(0,(onIt.get(cur)||1)-1));onIt.set(c.entry.key,(onIt.get(c.entry.key)||0)+1);console.log('auto-switch:',profile,cur,'to',c.entry.key,'('+c.kind+')',c.why);break}}}
   return}
  if(!on)return;
  for(const profile of await agents()){const cur=d.assign[profile]||'main';const v=det[cur];if(!v?.usage&&!v?.refused)continue;
   {const pin=d.pins?.[profile]||pinFromEvents(d.events,profile),moved=d.moved?.[profile];if(!pinState(pin).settled||movesToday(moved)>=DAY_MAX)continue}   // the same settle time and ceiling without a priority list
   const worst=v.refused?100:claudeUsed(v.usage,(await agentRoute(profile)).model);if(worst<th)continue;
   const best=accts.filter(a=>a.id!==cur&&det[a.id]?.signedIn&&det[a.id]?.usage).sort((x,y)=>headroom(det[y.id])-headroom(det[x.id]))[0];
   if(best&&headroom(det[best.id])>100-th)await assign(d,profile,best.id,`${v.label||cur} reached ${worst}%`).catch(e=>console.warn('auto-switch',e.message))}}
 // each round one at a time (audit triage row 12): autoTick has its own guard, the trial check and the sign-in check get oneAtATime
 if(LIVE_APP){const trials=oneAtATime(trialTick,e=>console.warn('model trial',e.message));setInterval(()=>{autoTick().catch(()=>{});trials()},5*60000).unref()}
 // Model trials (owner, 21 Nov 2026: "whenever we cross LLMs, the function of the agent doesn't break"): for two hours after an
 // agent's model or provider changed, its calls are read from the usage ledger. 3 failed calls or more, at least as many as
 // the ones that worked, moves it to the next entry in its order (at most 3 times a day); after two quiet hours the trial ends.
 const TRIAL_MS=2*3600e3;
 async function trialTick(){const d=await load(),t=Date.now();
  for(const [profile,tr] of Object.entries(d.trials||{})){if(t-tr.at>TRIAL_MS){await update(x=>{if(x.trials?.[profile]?.at===tr.at)delete x.trials[profile]});continue}
   const st=Object.values(await modelStats(HERMES_HOME,profile,{days:1,since:tr.at}).catch(()=>({}))),c=st.reduce((s,x)=>s+x.calls,0),er=st.reduce((s,x)=>s+x.errors,0);
   if(er<3||er<c)continue;const today=(d.events||[]).filter(e=>e.profile===profile&&/^model trial/.test(e.why||'')&&t-e.t<864e5).length;
   await update(x=>{if(x.trials?.[profile]?.at===tr.at)delete x.trials[profile]});if(today>=3){console.warn('model trial: '+profile+' failed again, no more moves today');continue}
   const why='model trial: '+(tr.to.model||'the new model')+' failed '+er+' of '+(c+er)+' calls';const to=await accountHooks.moveOff(profile,tr.key,why).catch(()=>null);
   console.log('model trial:',profile,tr.key,'→',to||'nowhere to go',why)}}   // a test copy never switches real agents
 // Route order step (a) (route-order.mjs): does another signed-in account of this agent's pool have room for the model it runs? Then the
 // engine must not leave that model: the agent is moved there (auto-switch, now). Only claimed while auto-switch is on and can still move
 // this agent today, so a "yes" never leaves an agent failing with nobody to move it. Signed-out and unreadable members have no room.
 async function poolRoom(profile,d,det){const none={sameModelRoom:false,keys:[]};
  if(!d.auto?.on||!orderOf(d,profile).length||movesToday(d.moved?.[profile])>=DAY_MAX)return none;
  const prov=await providers(false,profile).catch(()=>null)||[];   // the gateway did not answer: a Claude-only pool can still be read
  const groups=planGroups(groupsFor(d,profile,prov)),cur=await entryOf(d,profile),model=(await agentRoute(profile)).model,th=Number(d.auto?.threshold)||90;
  const g=groups.find(x=>x.members.some(e=>e.key===cur));if(!g?.pool)return none;
  const mem=g.members.filter(e=>e.key===cur||servesModel(e,model,prov)).map(e=>reading(e,det,prov,e.model||(e.key.startsWith(PLUGIN_KEY)&&!isClaude(model)?'':model),new Map()));
  const keys=rankMembers(mem,{lim:th,floor:th,self:cur,skip:cur}).filter(x=>!x.unknown).map(x=>x.key);return {sameModelRoom:keys.length>0,keys}}
 // the engine refused to leave the model because of that room: the agent goes to the member with the most room now, whatever its own reading says
 // (the 5-minute check only moves an account that reads as used up). Counts as one of its automatic moves today.
 async function moveToPool(profile){const d=await load();if(!d.auto?.on)return null;
  const det=Object.fromEntries(await Promise.all(all(d).map(async a=>[a.id,await details(a)]))),r=await poolRoom(profile,d,det),e=r.sameModelRoom&&orderOf(d,profile).find(x=>x.key===r.keys[0]);
  if(!e)return null;await useEntry(d,profile,e,'Its account failed: the account in its pool with the most room');console.log('route order:',profile,'moved to',e.key);return e.key}

 /* ---------- signed out: an account that stopped working until someone reconnects it (Bottlenecks, the Models banner).
    A Claude account that answers "signed out" always counts (each one was signed in once). A provider counts when it
    was signed in before (seen) and is gone from the main agent's sign-ins now; signing out on purpose forgets it.
    One entry per account (d.signedOut[key]) until it works again. ---------- */
 async function note(det,prov){const now=Date.now();await update(x=>{const so=x.signedOut||={},seen=x.seen||={};let ch=false;const out=(k,name,state)=>{if(!so[k]){so[k]={key:k,name,since:now,...(state&&{state})};ch=true;console.log(state||'signed out',':',name)}else if(so[k].state!==state){if(state)so[k].state=state;else delete so[k].state;ch=true}};const back=k=>{if(so[k]){delete so[k];ch=true}};
   for(const a of all(x)){const v=det[a.id],k=PLUGIN_KEY+a.id;if(!v?.checked)continue;if(v.signedIn&&!v.refused)back(k);else out(k,x.mainLabel&&a.id==='main'?x.mainLabel:a.label,v.signedIn?'refused':undefined)}
   for(const k of Object.keys(so))if(k.startsWith(PLUGIN_KEY)&&!all(x).some(a=>PLUGIN_KEY+a.id===k))back(k);   // a removed account
   if(prov){for(const p of prov){const k='p:'+p.slug;if(seen[k]?.name!==p.name){seen[k]={name:p.name};ch=true}back(k)}
    for(const [k,s] of Object.entries(seen))if(!prov.some(p=>'p:'+p.slug===k))out(k,s.name)}
   if(ch)accountHooks.backupSync?.('sign-in status');return ch})}
 async function forget(key,keepSeen){await update(x=>{if(x.signedOut)delete x.signedOut[key];if(!keepSeen&&x.seen)delete x.seen[key]})}
 // the saved API keys are tested again in the same 5-minute round (connect.mjs: Key rejected, Out of credit)
 async function signinTick(){const d=await load();const det=Object.fromEntries(await Promise.all(all(d).map(async a=>[a.id,await details(a)])));await note(det,await providers(false,'default'));await accountHooks.keyCheck?.()}
 if(LIVE_APP){const signins=oneAtATime(signinTick);setInterval(signins,5*60000).unref();setTimeout(signins,20000).unref()}
 // and a key the provider refuses or that has no credit left: the same list, with its state (Bottlenecks, the banner)
 const signedOut=async()=>{const x=await load(),ks=accountHooks.keyStatus?.()||{};
  return [...(x.exhausted?[{key:'exhausted',name:'Every AI account',since:x.exhausted.since,state:'exhausted',until:x.exhausted.until}]:[]),...Object.values(x.signedOut||{}),...Object.entries(ks).filter(([k,c])=>c.since&&!x.signedOut?.[k]).map(([k,c])=>({key:k,name:x.labels?.[k]||x.seen?.[k]?.name||k.slice(2),since:c.since,state:c.state}))]};

 // every AI account aqeelOS knows, for the buttons of a need (need-action.mjs): its key and name, its state while it is
 // signed out or refused, and whether it is in the priority list (then "Take it out of the priority list" is a real choice)
 // the one verdict per account (account-state.mjs): signed in, refused, at a limit or fine: what every page shows
 const statesNow=(list,prov,ks,so)=>accountStates({claude:list.map(v=>({key:'claude:'+v.id,v})),prov:(prov||[]).map(p=>({key:'p:'+p.slug,dead:p.dead,windows:p.windows})),keys:ks,gone:Object.keys(so||{}).filter(k=>k.startsWith('p:')&&!(prov||[]).some(p=>'p:'+p.slug===k))});
 const known=async()=>{const x=await load(),pr=new Set((x.priority||[]).map(e=>e.key)),m=new Map(),ks=accountHooks.keyStatus?.()||{};
  const st=statesNow(await Promise.all(all(x).map(a=>details(a,false,true))),await providers(false,'default').catch(()=>null),ks,x.signedOut);
  for(const a of all(x))m.set('claude:'+a.id,{key:'claude:'+a.id,name:a.label||a.name||a.id});
  for(const [k,v] of Object.entries(x.seen||{}))m.set(k,{key:k,name:x.labels?.[k]||v?.name||k.slice(2),aka:[v?.name].filter(Boolean)});
  for(const e of x.priority||[])if(!m.has(e.key)&&e.key.startsWith('p:'))m.set(e.key,{key:e.key,name:x.labels?.[e.key]||e.key.slice(2)});
  for(const s of await signedOut())if(s.key!=='exhausted')m.set(s.key,{...(m.get(s.key)||{}),key:s.key,name:m.get(s.key)?.name||s.name});
  return [...m.values()].map(a=>({...a,state:st[a.key]||(x.signedOut?.[a.key]||ks[a.key]?'needs-signin':'connected'),rejected:ks[a.key]?.state==='rejected',refused:x.signedOut?.[a.key]?.state==='refused',listed:pr.has(a.key)}))};
 const unlist=async key=>{let n=0;await update(x=>{const was=x.priority||[];const nz=normalise(was.filter(e=>e.key!==key),x.solo||[]);n=was.length-nz.priority.length;x.priority=nz.priority;x.solo=nz.solo});if(n){autoTick().catch(()=>{});accountHooks.backupSync?.('priority')}return {ok:true,removed:n}};

 /* ---------- HTTP ---------- */
 /* ---------- a new agent gets everything it needs, checked step by step (any model provider) ----------
    One setup per agent at a time (a second call joins the running one). Each step is skipped when already
    right, so the health check can run it again and again; what failed is kept and shown on the Agents page. */
 const DENY=['*gateway stop*','*gateway restart*','*kill-session -t gateway*','*pkill*hermes*','*killall*hermes*','*pkill*gateway*','*kill*bridge.js*','*pkill*node*','*mcp login*','*localhost:3118*','*127.0.0.1:3118*'];
 // the main agent's working settings every agent starts with (copied once; changes made later on that agent stay)
 const QUIET=[['display.busy_ack_enabled',false],['display.busy_steer_ack_enabled',false],['display.busy_ack_detail',false],['display.suppress_warning_notifications',true],['display.long_running_notifications',false]];
 const FROM_MAIN=['timezone','browser.headed','browser.inactivity_timeout','agent.max_turns','agent.reasoning_effort'];
 const setups=new Map();
 // what each agent was given or already had (DATA/skills-given.json, agent → {skill: time}): a skill on that list that is
 // gone now was removed by a person, so it is not copied back. An agent not on it yet (first run, a new agent) is
 // recorded as it is first; a deleted agent's list is dropped, so a new agent with the same name starts fresh.
 const GIVEN=path.join(DATA,'skills-given.json');let given=null,gFirst=null,gSave=Promise.resolve();
 const gLoad=async()=>given||(given=await (gFirst||=readFile(GIVEN,'utf8').then(JSON.parse).catch(()=>({})))) ;
 const gKeep=()=>{const snap=JSON.stringify(given);gSave=gSave.then(async()=>{await mkdir(DATA,{recursive:true});const t=GIVEN+'.'+process.pid+'.tmp';await writeFile(t,snap);await rename(t,GIVEN)}).catch(e=>console.warn('skills given',e.message))};
 // the fingerprint of each skill as last given (skill-follow.mjs): DATA/skills-given-sig.json, agent -> {skill: fingerprint}
 const GSIG=path.join(DATA,'skills-given-sig.json');let gsig=null,gsFirst=null,gsSave=Promise.resolve();
 const sLoad=async()=>gsig||(gsig=await (gsFirst||=readFile(GSIG,'utf8').then(JSON.parse).catch(()=>({}))));
 const sKeep=()=>{const snap=JSON.stringify(gsig);gsSave=gsSave.then(async()=>{await mkdir(DATA,{recursive:true});const t=GSIG+'.'+process.pid+'.tmp';await writeFile(t,snap);await rename(t,GSIG)}).catch(e=>console.warn('skills given sig',e.message))};
 // copy each skill folder the agent does not have yet from the main agent (never overwrites its own). Only open skills and the ones
 // whose rule names this agent: a new skill stays with the main agent until it is shared (skills-policy.mjs, 23 Dec 2026)
 async function giveSkills(name){const from=path.join(HERMES_HOME,'skills'),to=path.join(HERMES_HOME,'profiles',name,'skills');let n=0;
  await access(path.join(HERMES_HOME,'profiles',name,'config.yaml'));const rec=await gLoad(),fresh=!rec[name],mains=[];let ch=fresh;const mine=rec[name]||={};const srec=await sLoad();let sch=false;const sigs=srec[name]||={};
  for(const cat of await readdir(from,{withFileTypes:true}).catch(()=>[])){if(!cat.isDirectory()||cat.name.startsWith('.'))continue;
   // a skill right at the top (skills/<skill>/SKILL.md, no category) is a skill too (11 Nov 2026: threads-fast-search
   // never reached 4 agents, the copy only looked one folder down)
   const top=await access(path.join(from,cat.name,'SKILL.md')).then(()=>true,()=>false);
   for(const sk of top?[{name:'',isDirectory:()=>true}]:await readdir(path.join(from,cat.name),{withFileTypes:true}).catch(()=>[])){if(!sk.isDirectory())continue;const src=path.join(from,cat.name,sk.name),key=top?cat.name:cat.name+'/'+sk.name;
    if(await access(path.join(src,'SKILL.md')).then(()=>true,()=>false))mains.push({key,src})}}
  if(!await seedOpen(mains.map(x=>x.key)).catch(()=>false))return 0;   // the rules cannot be read: nothing is given out
  {const news=[];for(const {key,src} of mains)if(!isOpen(key)&&!restricted(key)&&await shipped(key,src,HERMES_HOME))news.push(key);if(news.length)await addOpen(news).catch(e=>console.warn('skills policy: '+e.message))}
  for(const {key,src} of mains){const dst=path.join(to,key),mayGive=restricted(key)||isOpen(key);if(!allowed(key,name))continue;
    // an agent made as a copy of the main agent starts with all its skills: one that was never shared goes out again (moved, not deleted)
    if(fresh&&!mayGive&&await access(dst).then(()=>true,()=>false)&&await folderSig(dst)===await folderSig(src)){const out=path.join(HERMES_HOME,'profiles',name,'skills-removed',new Date().toISOString().slice(0,10),key);
     await mkdir(path.dirname(out),{recursive:true});await rename(dst,out);console.log('skills: '+key+' is not shared, moved out of the new agent '+name);continue}
    // a given copy nobody changed follows the main agent's copy (skill-follow.mjs, SV-6 19 Nov 2026)
    if(await access(dst).then(()=>true,()=>false)){if(!mine[key]){mine[key]=Date.now();ch=true}const f=await follow({src,dst,was:sigs[key]}).catch(()=>({copy:false,sig:sigs[key]}));
     if(f.copy){await rm(dst,{recursive:true,force:true});await cp(src,dst,{recursive:true});n++;console.log('skills: '+name+' got the main agent\'s new copy of '+key)}
     if(f.sig&&f.sig!==sigs[key]){sigs[key]=f.sig;sch=true}continue}
    if(mine[key]||!mayGive)continue;   // it had it and someone took it off: it stays off; or nobody shared it yet
    await mkdir(path.dirname(dst),{recursive:true});await cp(src,dst,{recursive:true});mine[key]=Date.now();ch=true;n++;const g=await follow({src,dst}).catch(()=>({}));if(g.sig){sigs[key]=g.sig;sch=true}}
  if(ch)gKeep();if(sch)sKeep();if(n)console.log('gave',n,'skills to',name);return n}
 // skills an agent must not have (see skills-policy.mjs) are moved to <agent>/skills-removed/<date>, never deleted;
 // they leave its given list too, so a later policy that allows them gives them again
 async function trimSkills(name){const root=name==='default'?HERMES_HOME:path.join(HERMES_HOME,'profiles',name);
  const moved=await trim(path.join(root,'skills'),name,path.join(root,'skills-removed',new Date().toISOString().slice(0,10)));
  if(moved.length){const rec=await gLoad();if(rec[name]){for(const k of moved)delete rec[name][k];gKeep()}console.log('skills: moved',moved.length,'out of',name+':',moved.join(', '))}return moved.length}
 const forgetSkills=async name=>{const rec=await gLoad();if(rec[name]){delete rec[name];gKeep()}};
 // Every model sign-in the main agent uses (each plugin it has on whose manifest says kind: model-provider: the Claude sign-in, Antigravity
 // for Gemini, any later one), copied into the agent and switched on. 16 Nov 2026: only the Claude one was ever given, and Antigravity
 // reached an agent only if it existed when someone signed in to Google, so 9 of 10 agents had no Gemini and fell from Claude straight
 // to GPT, past the owner's order. Run at setup and by the fallback sync for every agent; returns what it switched on (the engine loads
 // a plugin when the agents restart). One the main agent does not use (signed out) is never added.
 async function signins(name){if(!/^[a-z0-9][a-z0-9_-]{0,63}(--[a-z0-9_-]{1,64})?$/.test(String(name))||name==='default')return [];
  const dir=path.join(HERMES_HOME,'profiles',name);if(!await access(path.join(dir,'config.yaml')).then(()=>1,()=>0))return [];
  const main=await readConfig('default').catch(()=>null)||{},c=await readConfig(name).catch(()=>null);if(!c)return [];
  const mans={};for(const p of pick(main,'plugins.enabled')||[])mans[p]=await readFile(path.join(HERMES_HOME,'plugins',String(p),'plugin.yaml'),'utf8').catch(()=>'');
  const have=pick(c,'plugins.enabled')||[],on=[];
  for(const p of providerPlugins(pick(main,'plugins.enabled'),n=>mans[n])){const plug=path.join(dir,'plugins',p);
   if(!await access(path.join(plug,'plugin.yaml')).then(()=>1,()=>0)){await mkdir(path.join(dir,'plugins'),{recursive:true});await cp(path.join(HERMES_HOME,'plugins',p),plug,{recursive:true});
    await cp(path.join(HERMES_HOME,'plugins','.install-metadata.json'),path.join(dir,'plugins','.install-metadata.json')).catch(()=>{})}
   if(have.includes(p))continue;const r=await hq(name,['plugins','enable',p],{timeout:150000,retries:3});if(!r.ok)throw new Error('could not switch on '+p+': '+String(r.err||r.out||'').slice(-160));
   if(!(pick(await readConfig(name)||{},'plugins.enabled')||[]).includes(p))throw new Error('the engine did not keep '+p+' switched on');if(!enableReloaded(r.out))on.push(p)}   // only one the running engine did not load waits for a restart (agent-reload.mjs)
  return on}
 function setupAgent(name){if(!setups.has(name))setups.set(name,doSetup(name).finally(()=>setups.delete(name)));return setups.get(name)}
 async function doSetup(name){
  if(!/^[a-z0-9][a-z0-9_-]{0,63}$/.test(name)||name==='default')throw new Error('Unknown agent');
  const dir=path.join(HERMES_HOME,'profiles',name);await access(path.join(dir,'config.yaml'));const done=[],failed=[];
  // a step that collides with another writer of the agent's settings ("configuration changed since this selection was read") tries again
  const step=async(label,fn)=>{for(let i=0;;i++){try{const r=await fn();if(r&&r.ok===false)throw new Error(r.err||'failed');done.push(label);return}catch(e){const m=String(e.message);if(i<3&&/AdmissionRefused|changed since/i.test(m)){await new Promise(r=>setTimeout(r,2000+i*2000));continue}failed.push(label+': '+m.slice(0,200));return}}};
  // the gateway key first: without it the engine refuses every chat (written under the engine's .env lock)
  const KEY=process.env.API_SERVER_KEY;
  if(KEY&&!/^API_SERVER_KEY=/m.test(await readFile(path.join(dir,'.env'),'utf8').catch(()=>'')))
   await step('key',()=>editEnv(path.join(dir,'.env'),cur=>/^API_SERVER_KEY=/m.test(cur)?null:cur+(cur&&!cur.endsWith('\n')?'\n':'')+'API_SERVER_KEY='+KEY+'\n'));
  const c=await readConfig(name),main=await readConfig('default')||{};
  if(!c){failed.push('settings: could not be read');await setStatus(name,{t:Date.now(),ok:false,failed});return {ok:false,done,failed}}
  // the main agent's model sign-ins carry over, every one of them (aqeelOS works with any model; see signins below)
  await step('model sign-ins',()=>signins(name));
  const prov=pick(c,'model.provider')||'';
  // a new agent starts on the main agent's model, whichever provider that is (GPT, Claude, OpenRouter…)
  const mp=pick(main,'model.provider'),md=pick(main,'model.default');
  if((!prov||/^(anthropic|nous)$/.test(prov))&&mp&&md&&prov!==mp)await step('model',async()=>{const r=await setKey(name,'model.provider',String(mp));return r.ok?setKey(name,'model.default',String(md)):r});
  // agents may never stop or kill the gateway (they did once, mid-chat) or sign in through localhost; restarts go through the app
  const deny=pick(c,'approvals.deny')||[];if(DENY.some(x=>!deny.includes(x)))await step('guard',()=>setKey(name,'approvals.deny',[...new Set([...deny,...DENY])]));
  const st=(await getStatus())[name]||{};
  // quiet channels: no "steered / queued / redirected" echoes, warning pings, "still working" heartbeats or
  // "gateway restarted" messages. Only settings nobody has chosen yet, so a later choice stays.
  for(const [k,v] of QUIET)if(pick(c,k)===undefined)await step(k,()=>setKey(name,k,String(v)));
  for(const pl of Object.keys(pick(c,'platforms')||{}))if(pick(c,'platforms.'+pl+'.gateway_restart_notification')===undefined&&!/^(webhook|api_server)$/.test(pl))
   await step('quiet '+pl,()=>setKey(name,'platforms.'+pl+'.gateway_restart_notification','false'));
  if(!st.defaults){const before=failed.length;
   for(const k of FROM_MAIN){const v=pick(main,k);if(v===undefined||v===null||v==='')continue;if(JSON.stringify(pick(c,k))===JSON.stringify(v))continue;await step(k,()=>setKey(name,k,typeof v==='object'?v:String(v)))}
   // pictures: the main agent's image maker, when this agent is signed in to it
   const img=pick(main,'image_gen.provider');
   if(img&&!pick(c,'image_gen.provider')){const signed=await fetch(GATE+'/p/'+encodeURIComponent(name)+'/api/model/options',{headers:{authorization:'Bearer '+(KEY||'')},signal:AbortSignal.timeout(20000)}).then(r=>r.json()).then(j=>(j.providers||[]).some(p=>p.slug===img&&p.authenticated)).catch(()=>false);
    if(signed)await step('image maker',()=>setKey(name,'image_gen.provider',String(img)))}
   if(failed.length===before)await setStatus(name,{defaults:Date.now()})}
  // deleted while it was being set up: nothing to report
  if(!await access(path.join(dir,'config.yaml')).then(()=>1,()=>0)){await setStatus(name,null);return {ok:false,gone:true,done,failed}}
  await setStatus(name,{t:Date.now(),ok:!failed.length,failed});
  if(failed.length)console.warn('setup',name,'failed:',failed.join(' | '));else if(done.length)console.log('setup',name,'done:',done.join(', '));
  return {ok:!failed.length,done,failed}}
 export_setups.running=()=>setups.size;export_setups.wait=n=>setups.get(n)||Promise.resolve();

 setupAgentFn=setupAgent;
 accountHooks.giveSkills=giveSkills;accountHooks.trimSkills=trimSkills;accountHooks.forgetSkills=forgetSkills;
 accountHooks.keepQueue=async name=>{const env=await readFile(path.join(homeOf(name),'.env'),'utf8').catch(()=>'');
  for(const k of keepQueueKeys(await readConfig(name),env))await setKey(name,k,'false')};
 // a provider going away (Google AI Pro signed out): the agent's first priority entry it can really use; null when none
 accountHooks.allowList=async()=>(await load()).allow||[];
 accountHooks.options=(p,o)=>options(p,o);   // what the engine offers an agent (Code's model list, model-catalog.mjs)
 // Who has a skill, and changing that (Abilities › Skills › Access). key: "<category>/<skill>" or the skill's name.
 // The agent that built it (the first agent other than the main one that held it) owns it and always keeps it;
 // agents added get a copy at once; agents removed lose theirs (moved to skills-removed, never deleted); "Every agent"
 // puts it in the main agent too, so it reaches every agent and new ones. dry: only says what would happen.
 accountHooks.skillShare=async({key,agents,dry=false})=>{const name=String(key||'').split('/').pop();if(!/^\w[\w.-]*$/.test(name))throw Error('Unknown skill.');
  const homeOf=a=>a==='default'?HERMES_HOME:path.join(HERMES_HOME,'profiles',a);const all=(await agentNames()).filter(a=>!a.includes('--'));
  const find=async a=>{const sk=path.join(homeOf(a),'skills');if(await access(path.join(sk,name,'SKILL.md')).then(()=>1,()=>0))return {dir:path.join(sk,name),rel:name,t:(await stat(path.join(sk,name,'SKILL.md')).catch(()=>null))?.birthtimeMs||0};
   for(const c of await readdir(sk,{withFileTypes:true}).catch(()=>[]))if(c.isDirectory()&&!c.name.startsWith('.')&&await access(path.join(sk,c.name,name,'SKILL.md')).then(()=>1,()=>0))return {dir:path.join(sk,c.name,name),rel:c.name+'/'+name,t:(await stat(path.join(sk,c.name,name,'SKILL.md')).catch(()=>null))?.birthtimeMs||0};return null};
  const has={};for(const a of all){const f=await find(a);if(f)has[a]=f}
  const holders=Object.keys(has),src=has[ownerOf(name)]||has.default||Object.values(has)[0];
  const owner=ownerOf(name)||(has.default?'default':'')||holders.filter(a=>a!=='default').sort((a,b)=>has[a].t-has[b].t)[0]||(has.default?'default':'');
  if(!src)throw Error('No agent has this skill any more, so it can’t be shared. Install it again first.');
  const every=!Array.isArray(agents),want=every?all:[...new Set([...(owner?[owner]:[]),...agents])].filter(a=>all.includes(a));
  const gain=want.filter(a=>!has[a]&&(every?true:a!=='default')),lose=every?[]:holders.filter(a=>a!=='default'&&!want.includes(a));
  if(dry)return {owner,holders,gain,lose};
  await setRule(src.rel,every?null:want.filter(a=>a!=='default'),owner);
  const rec=await gLoad();
  for(const a of every&&!has.default?['default',...gain.filter(x=>x!=='default')]:gain){const dst=path.join(homeOf(a),'skills',src.rel);await mkdir(path.dirname(dst),{recursive:true});await cp(src.dir,dst,{recursive:true});if(a!=='default'){(rec[a]||={})[src.rel]=Date.now()}}
  if(every)for(const a of Object.keys(rec))if(rec[a]&&src.rel in rec[a]&&!has[a]&&!gain.includes(a))delete rec[a][src.rel];   // taken off before: every agent means every agent
  gKeep();for(const a of lose)await trimSkills(a).catch(()=>0);
  console.log('skill',src.rel,every?'for every agent':'for '+want.join(', '),'· gave',gain.length,'· took from',lose.length);return {owner,holders,gain,lose}};
 accountHooks.moveOff=async(profile,key,why='Google AI Pro signed out')=>{const d=await load();for(const e of orderOf(d,profile)){if(e.key===key)continue;
  if(e.key.startsWith(PLUGIN_KEY)){const a=all(d).find(x=>x.id===e.key.slice(PLUGIN_KEY.length));const v=a&&await details(a);if(!v?.signedIn||v.refused)continue}
  try{await useEntry(d,profile,e,why);return e.key}catch(er){console.warn('move off',profile,e.key,er.message)}}return null};
 /* ---------- Code: a run for an agent uses the account that agent is on here ----------
    Claude: the account's folder (main: Claude's default place, so no folder). Another provider: its name only; Code
    has no way to use the engine's own sign-in for it (see codeRoute's caller in server.mjs). */
 async function codeRoute(profile){const d=await load();const r=await agentRoute(profile),e=await entryOf(d,profile);
  if(e.startsWith(PLUGIN_KEY)){const as=all(d),a=as.find(x=>x.id===e.slice(PLUGIN_KEY.length))||as[0];   // a removed account's old choice is the main one, as for the engine
   return {provider:'claude',engine:PLUGIN,model:isClaude(r.model)?r.model:'',account:{key:PLUGIN_KEY+a.id,label:a.label,kind:'claude'},main:a.id==='main',configDir:a.id==='main'?null:a.dir}}
  const slug=e.slice(2),pv=(await providers(false,profile)||[]).find(x=>x.slug===slug);
  return {provider:slug==='openai-codex'?'codex':/^gemini/.test(slug)?'gemini':'',engine:slug,model:r.model,account:{key:e,label:pv?.name||slug,kind:'provider'}}}

 /* ---------- Code's own old sign-ins (<Code>/data/accounts-claude and data/accounts, one folder per profile) ----------
    Code on the AI box now runs on the agents' accounts from here, so the profiles it signed in to itself are listed on
    the Models page to move in or remove. A Claude profile folder is a CLAUDE_CONFIG_DIR, the same layout as an account
    here, so it can be moved in. A Codex profile is a CODEX_HOME, which the engine's ChatGPT sign-in does not read, so
    it can only be removed. Code's "desktop" profile is the default ~/.claude or ~/.codex this box shares: never listed. */
 const CODE_DATA=path.join(codeRoot,'data'),OLD={claude:'accounts-claude',codex:'accounts'},OLD_ID=/^[0-9a-f-]{36}$/;
 const oldFile=k=>path.join(CODE_DATA,OLD[k],'profiles.json');
 const readOld=async k=>{try{return JSON.parse(await readFile(oldFile(k),'utf8'))}catch{return null}};
 // Code reads this file again before each change of its own, so a profile taken out here stays out
 async function dropOld(k,id){const s=await readOld(k);if(!s)return;s.profiles=(s.profiles||[]).filter(p=>p.id!==id);if(s.active===id)s.active='desktop';await atomicWrite(oldFile(k),JSON.stringify(s,null,2))}
 async function oldCode(){const out=[];for(const k of Object.keys(OLD)){const s=await readOld(k);for(const p of s?.profiles||[]){if(p.id==='desktop'||!OLD_ID.test(p.id))continue;const dir=path.join(CODE_DATA,OLD[k],p.id);if(!await access(dir).then(()=>1,()=>0))continue;
   const v={provider:k,id:p.id,label:String(p.label||'Code account').slice(0,60),active:s.active===p.id,signedIn:false,email:''};
   if(k==='claude'){const st=await run(CLAUDE,['auth','status'],{CLAUDE_CONFIG_DIR:dir},20000);try{const j=JSON.parse(st.out);v.signedIn=!!j.loggedIn;v.email=j.email||''}catch{}}
   else v.signedIn=await access(path.join(dir,'auth.json')).then(()=>true,()=>false);
   out.push(v)}}return out}
 async function importOld(id){if(!OLD_ID.test(id))throw new Error('Unknown sign-in');const p=((await readOld('claude'))?.profiles||[]).find(x=>x.id===id);if(!p)throw new Error('That Code sign-in is not there any more.');
  const src=path.join(CODE_DATA,OLD.claude,id),label=String(p.label||'Code account').slice(0,60),d=await load();const slug=(label.toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'')||'account').slice(0,24);
  let nid='code-'+slug,n=2;while(all(d).some(a=>a.id===nid)||logins.has(nid)||await access(path.join(ACCOUNTS_DIR,nid)).then(()=>true,()=>false))nid='code-'+slug+'-'+n++;
  const dir=path.join(ACCOUNTS_DIR,nid);await mkdir(ACCOUNTS_DIR,{recursive:true,mode:0o700});
  // moved, not copied: two copies of one sign-in would each refresh it and sign the other out
  try{await rename(src,dir)}catch(e){if(e.code!=='EXDEV')throw e;await cp(src,dir,{recursive:true});await rm(src,{recursive:true,force:true})}
  await update(x=>{if(!x.accounts.some(a=>a.id===nid))x.accounts.push({id:nid,label,dir})});await dropOld('claude',id);cache.drop(nid);return {id:nid,label}}
 async function removeOld(k,id){if(!OLD[k]||!OLD_ID.test(id))throw new Error('Unknown sign-in');await dropOld(k,id);await rm(path.join(CODE_DATA,OLD[k],id),{recursive:true,force:true})}

 // see: which agents this person may see (others' private agents are left out of route, assign and events, and can't be moved)
 return Object.assign(async function handle(req,res,p,send,readBody,see=()=>true){
  // Code's old sign-ins (admins only, checked in server.mjs); removing asks the person first on the page
  if(p==='/ui/accounts/old-code'&&req.method==='GET')return send(res,200,{signins:await oldCode()});
  if(p==='/ui/accounts/old-code/import'&&req.method==='POST'){let b={};try{b=JSON.parse(await readBody(req,4096))}catch{}try{return send(res,200,await importOld(String(b.id||'')))}catch(e){return send(res,400,{error:e.message})}}
  {const m=/^\/ui\/accounts\/old-code\/(claude|codex)\/([0-9a-f-]{36})$/.exec(p);if(m&&req.method==='DELETE'){try{await removeOld(m[1],m[2]);return send(res,200,{ok:true})}catch(e){return send(res,400,{error:e.message})}}
   if(p.startsWith('/ui/accounts/old-code'))return send(res,404,{error:'Not found'})}
  if(p==='/ui/accounts/setup-agent'&&req.method==='POST'){let b={};try{b=JSON.parse(await readBody(req,4096))}catch{}const n=String(b.name||'');
   // a new agent starts with every skill the main agent has (once, here: skills removed later stay removed)
   if(!b.noSkills&&/^[a-z0-9][a-z0-9_-]{0,63}$/.test(n)&&n!=='default')await giveSkills(n).catch(e=>console.warn('skills for',n,e.message));
   try{const r=await setupAgent(n);accountHooks.afterSetup?.(n);return send(res,200,r)}catch(e){return send(res,400,{error:e.message})}}
  const d=await load();
  // schedules that run on another account than their agent's model (a job's own provider): Used by counts them too
  async function jobUse(){const out={};for(const a of (await agentNames()).filter(x=>!x.includes('--'))){let j;try{j=JSON.parse(await readFile(path.join(homeOf(a),'cron','jobs.json'),'utf8'))}catch{continue}
   for(const x of (Array.isArray(j)?j:j.jobs||[]))if(x.provider&&!x.no_agent&&x.enabled!==false&&x.state!=='paused'){const c=await chosenAccount(a,x.provider,{HERMES_HOME}).catch(()=>'');(out['p:'+x.provider+(c?'#'+c:'')]||=[]).push({agent:a,name:x.name||x.id})}}
   return out}
  // GET /ui/accounts/models?agent=: the one model list the chat's and Code's pickers show for that agent (model-catalog.mjs)
  if(p==='/ui/accounts/models'&&req.method==='GET'){const n=String(new URL(req.url,'http://x').searchParams.get('agent')||'default');
   if(!/^[a-z0-9][a-z0-9_-]{0,63}(--[a-z0-9_-]{1,64})?$/.test(n)||!see(n))return send(res,400,{error:'Unknown agent.'});
   try{return send(res,200,await catalogs().catalog(n))}catch(e){return send(res,502,{error:'The engine did not list its models: '+e.message})}}
  if(p==='/ui/accounts'&&req.method==='GET'){const fresh=new URL(req.url,'http://x').searchParams.has('fresh');const list=await Promise.all(all(d).map(a=>details(a,fresh,true)));
   const ag=(await agents()).filter(see);const pv=await providers(fresh),prov=pv||[];
   // what is signed out right now, from what this read already has (the banner and the card's Reconnect)
   await note(Object.fromEntries(list.map(v=>[v.id,v])),pv).catch(e=>console.warn('signed-out note',e.message));const route=Object.fromEntries(await Promise.all(ag.map(async n=>[n,{entry:await entryOf(d,n),...await agentRoute(n)}])));
   // the priority list as groups (pools), who would be picked next in each pool, and how calm it has been
   const onIt=new Map();for(const n of await agents()){const k=route[n]?.entry||await entryOf(d,n);onIt.set(k,(onIt.get(k)||0)+1)}
   const detNow=Object.fromEntries(list.map(v=>[v.id,v])),lim=Number(d.auto?.threshold)||90;
   const groups=groupsOf(d,prov).map(g=>({id:g.id,kind:g.kind,mode:g.mode,canRoom:g.canRoom,pool:g.pool,alone:g.alone,members:g.members,next:g.pool?nextPick(g.members.map(e=>reading(e,detNow,prov,e.model,onIt)),{lim}):null}));
   const moves=moves24((await tailOf(path.join(DATA,'model-moves.jsonl'))).split('\n'),{see});
   const so=await signedOut();
   return send(res,200,{levels:Object.fromEntries(Object.entries(d.levels||{}).filter(([n])=>see(n))),jobUse:await jobUse().catch(()=>({})),accounts:list,providers:prov,groups,solo:d.solo||[],moves24:moves,priority:d.priority||[],orders:Object.fromEntries(Object.entries(d.orders||{}).filter(([n])=>see(n))),labels:d.labels||{},route,assign:Object.fromEntries(ag.map(n=>[n,d.assign[n]||'main'])),auto:d.auto||{on:false,threshold:90},events:(d.events||[]).filter(e=>see(e.profile)),signedOut:so,keys:accountHooks.keyStatus?.()||{},states:statesNow(list,prov,accountHooks.keyStatus?.()||{},Object.fromEntries(so.map(x=>[x.key,1]))),allow:d.allow||[]})}
  // a Needs-you button (need-action.mjs unlist-account): one account out of the priority list, the rest as it is
  if(p==='/ui/accounts/unlist'&&req.method==='POST'){let b={};try{b=JSON.parse(await readBody(req,4096))}catch{}const k=String(b.key||'');if(!(d.priority||[]).some(e=>e.key===k))return send(res,400,{error:'That account is not in the priority list.'});return send(res,200,await unlist(k))}
  if(p==='/ui/accounts/priority'&&req.method==='PUT'){let b={};try{b=JSON.parse(await readBody(req,16384))}catch{}
   // an account may be in the list more than once, with another model each time (more than 4 entries, 6 Nov 2026)
   const seenE=new Set();const pr=(Array.isArray(b.priority)?b.priority:[]).filter(e=>e&&typeof e.key==='string'&&/^(claude:[a-z0-9-]+|p:[a-z0-9_.-]+(?:#[a-z0-9_-]+)?)$/.test(e.key)).map(e=>({key:e.key,model:String(e.model||'').slice(0,120)}))
    .filter(e=>{const k=e.key+'|'+e.model;if(seenE.has(k))return false;seenE.add(k);return true}).slice(0,20);
   // pool members are kept next to each other; solo: the entries taken out of their pool ("key|model"), kept as they are when not sent
   const nz=normalise(pr,Array.isArray(b.solo)?b.solo.filter(x=>typeof x==='string'&&x.length<=200).slice(0,40):d.solo||[]);
   d.priority=nz.priority;d.solo=nz.solo;await update(x=>{x.priority=nz.priority;x.solo=nz.solo});autoTick().catch(()=>{});accountHooks.backupSync?.('priority');return send(res,200,{priority:d.priority,solo:d.solo})}
  // one agent's own order, or back to the main order (order: null); only entries of the main order, each once
  if(p==='/ui/accounts/order'&&req.method==='PUT'){let b={};try{b=JSON.parse(await readBody(req,16384))}catch{}const n=String(b.agent||'');
   if(!/^[a-z0-9][a-z0-9_-]{0,63}(--[a-z0-9_-]{1,64})?$/.test(n)||!(await agents()).includes(n)||!see(n))return send(res,400,{error:'Unknown agent.'});
   let own=null;if(Array.isArray(b.order)){const main=d.priority||[],seenE=new Set();own=b.order.filter(e=>e&&typeof e.key==='string').map(e=>({key:e.key,model:String(e.model||'').slice(0,120),...(e.off?{off:true}:{})}))
     .filter(e=>main.some(m=>entryKey(m)===entryKey(e))&&!seenE.has(entryKey(e))&&seenE.add(entryKey(e))).slice(0,20);
    if(!own.length||own.every(e=>e.off))return send(res,400,{error:'Keep at least one model on for this agent.'})}
   // a work level (Light, Standard, Heavy) is the order the page worked out for it; any other order is the agent's own (20 Nov 2026)
   const lv=['light','standard','heavy'].includes(b.level)&&own?b.level:'';
   await update(x=>{x.orders||={};x.levels||={};if(own)x.orders[n]=own;else delete x.orders[n];if(lv)x.levels[n]=lv;else delete x.levels[n]});d.orders={...(d.orders||{})};if(own)d.orders[n]=own;else delete d.orders[n];d.levels={...(d.levels||{})};if(lv)d.levels[n]=lv;else delete d.levels[n];
   autoTick().catch(()=>{});accountHooks.backupSync?.('order of '+n);return send(res,200,{agent:n,order:own,effective:orderOf(d,n)})}
  // one provider's accounts: Most room first, or In my order (the page offers Most room only where usage can be read)
  if(p==='/ui/accounts/group-mode'&&req.method==='PUT'){let b={};try{b=JSON.parse(await readBody(req,4096))}catch{}const kind=String(b.kind||''),mode=String(b.mode||'');
   if(!/^(claude|p:[a-z0-9_.-]+)$/.test(kind)||!['room','order'].includes(mode))return send(res,400,{error:'Unknown choice'});
   if(mode==='room'&&!readable(kind,await providers(false)))return send(res,400,{error:'Usage cannot be read for this provider, so its accounts are used in your order.'});
   await update(x=>{(x.poolMode||={})[kind]=mode});autoTick().catch(()=>{});return send(res,200,{kind,mode})}
  if(p==='/ui/accounts/use'&&req.method==='POST'){let b={};try{b=JSON.parse(await readBody(req,4096))}catch{}const profile=String(b.profile||'');if(!/^[a-z0-9][a-z0-9_-]{0,63}$/i.test(profile))return send(res,400,{error:'Bad agent name'});if(!see(profile))return send(res,403,{error:'This agent is private to its owner.'});
   try{await useEntry(d,profile,{key:String(b.key||''),model:String(b.model||'')},'Chosen by hand');return send(res,200,{ok:true})}catch(e){return send(res,400,{error:e.message})}}
  if(p==='/ui/accounts'&&req.method==='POST'){let b={};try{b=JSON.parse(await readBody(req,4096))}catch{}try{return send(res,200,await startLogin(b.label))}catch(e){return send(res,500,{error:e.message})}}
  if(p==='/ui/accounts/assign'&&req.method==='POST'){let b={};try{b=JSON.parse(await readBody(req,4096))}catch{}if(!see(String(b.profile||'')))return send(res,403,{error:'This agent is private to its owner.'});try{await assign(d,String(b.profile||''),String(b.account||''),b.why||'');return send(res,200,{ok:true})}catch(e){return send(res,400,{error:e.message})}}
  if(p==='/ui/accounts/auto'&&req.method==='PUT'){let b={};try{b=JSON.parse(await readBody(req,4096))}catch{}const au={on:!!b.on,threshold:Math.min(99,Math.max(50,Number(b.threshold)||90)),backFree:Math.min(80,Math.max(5,Number(b.backFree)||20)),backHome:b.backHome!==false,basis:['either','session','week','both'].includes(b.basis)?b.basis:'either'};d.auto=au;await update(x=>{x.auto=au});autoTick().catch(()=>{});return send(res,200,d.auto)}
  // Rename, one way for every account (25 Oct): a Claude account's own label, another account's name here; an empty
  // name goes back to the provider's (a Claude account's stays)
  if(p==='/ui/accounts/label'&&req.method==='PUT'){let b={};try{b=JSON.parse(await readBody(req,4096))}catch{}const k=String(b.key||''),l=String(b.label||'').trim().slice(0,60);
   const cm=/^claude:([a-z0-9-]+)$/.exec(k);if(cm){const id=cm[1];if(!all(d).some(a=>a.id===id))return send(res,404,{error:'Unknown account'});if(!l&&id!=='main')return send(res,400,{error:'Type a name.'});
    await update(x=>{const a=x.accounts.find(y=>y.id===id);if(id==='main')x.mainLabel=l;else if(a)a.label=l});cache.drop(id);return send(res,200,{ok:true})}
   if(!/^p:[a-z0-9_.-]+(?:#[a-z0-9_-]+)?$/.test(k))return send(res,400,{error:'Unknown account'});
   await update(x=>{x.labels||={};if(l)x.labels[k]=l;else delete x.labels[k]});return send(res,200,{ok:true})}
  // connected on purpose through the Connect dialog: Nous and Anthropic show as accounts from then on (see SKIP)
  if(p==='/ui/accounts/allow'&&req.method==='GET')return send(res,200,{allow:d.allow||[]});
  if(p==='/ui/accounts/allow'&&req.method==='POST'){let b={};try{b=JSON.parse(await readBody(req,4096))}catch{}const s=String(b.key||'').replace(/^p:/,'');if(!ALLOWABLE.test(s))return send(res,200,{allow:d.allow||[]});
   await update(x=>{x.allow=[...new Set([...(x.allow||[]),s])]});provCache.clear();return send(res,200,{ok:true})}
  // a provider that signed out and is not coming back: its card and banner go (signing in again brings it back)
  if(p==='/ui/accounts/forget'&&req.method==='POST'){let b={};try{b=JSON.parse(await readBody(req,4096))}catch{}const k=String(b.key||'');if(!/^p:[a-z0-9_.-]+$/.test(k))return send(res,400,{error:'Unknown account'});
   await forget(k);await update(x=>{if(x.labels)delete x.labels[k];if(x.priority)x.priority=x.priority.filter(e=>e.key!==k);if(x.allow)x.allow=x.allow.filter(s=>'p:'+s!==k)});provCache.clear();accountHooks.backupSync?.('account removed');return send(res,200,{ok:true})}
  let m=/^\/ui\/accounts\/([a-z0-9-]+)\/code$/.exec(p);if(m&&req.method==='POST'){let b={};try{b=JSON.parse(await readBody(req,8192))}catch{}try{return send(res,200,await sendCode(m[1],b.code))}catch(e){return send(res,400,{error:e.message})}}
  // Reconnect (admins only, checked in server.mjs too): the same sign-in for an account that is there already
  m=/^\/ui\/accounts\/([a-z0-9-]+)\/reconnect$/.exec(p);if(m&&req.method==='POST'){try{return send(res,200,await reconnect(m[1]))}catch(e){return send(res,400,{error:e.message})}}
  m=/^\/ui\/accounts\/([a-z0-9-]+)\/login$/.exec(p);if(m&&req.method==='GET')return send(res,200,loginState(m[1]));
  // a reconnect's folder is the account's own: only a new account's half-made folder is removed (the copy goes back by itself)
  m=/^\/ui\/accounts\/([a-z0-9-]+)\/cancel$/.exec(p);if(m&&req.method==='POST'){const s=logins.get(m[1]);if(s?.state==='running'){s.child.kill();s.state='failed'}if(!s?.reconnect&&!all(d).some(a=>a.id===m[1]))await rm(path.join(ACCOUNTS_DIR,m[1]),{recursive:true,force:true});return send(res,200,{ok:true})}
  m=/^\/ui\/accounts\/([a-z0-9-]+)$/.exec(p);
  if(m&&req.method==='DELETE'){const id=m[1];if(id==='main')return send(res,400,{error:'The main account can’t be removed.'});const a=d.accounts.find(x=>x.id===id);if(!a)return send(res,404,{error:'Not found'});
   // only agents that still exist count: a deleted agent's old choice is dropped
   const live=new Set(await agents());if(Object.entries(d.assign).some(([n,v])=>v===id&&live.has(n)))return send(res,409,{error:'An agent still uses this account. Move it to another account first.'});
   await update(x=>{for(const n of Object.keys(x.assign||{}))if(!live.has(n))delete x.assign[n]});
   await run(CLAUDE,['auth','logout'],{CLAUDE_CONFIG_DIR:a.dir},20000);await rm(a.dir,{recursive:true,force:true});await update(x=>{x.accounts=x.accounts.filter(y=>y.id!==id)});cache.drop(id);return send(res,200,{ok:true})}
  send(res,404,{error:'Not found'});
 },{codeRoute,signedOut,known,forget,noteLimit,
  // what backup-models.mjs needs to build each agent's backup list and to move agents in an outage
  backup:{load,all,details:a=>details(a),options,entryOf,agentRoute,useEntry,orderOf:(d,p)=>orderOf(d,p),signins:n=>signins(n),keyStatus:()=>accountHooks.keyStatus?.()||{},sameModelRoom:poolRoom,moveToPool}});
}
