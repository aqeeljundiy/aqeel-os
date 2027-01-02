import http from 'node:http';
import {spawn} from 'node:child_process';
import {readFile, readdir, access, mkdir, writeFile, rename, chmod} from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {fileURLToPath} from 'node:url';
import {randomBytes, randomUUID} from 'node:crypto';
import {LoginConsole} from './login.mjs';
import {createWorkspaceAPI,previewOrigin} from './workspace-api.mjs';
import {createAqeelos} from './aqeelos.mjs';
import {createPlanning} from './planning.mjs';
import {Accounts,readCodexAccount} from './accounts.mjs';
import * as platform from './platform.mjs';
import {Remote,isLoopback,pairPage} from './remote.mjs';
import {CLAUDE_MODELS,EFFORTS,listCodexModels,modelIdOk,niceModel,osCatalog,managedComputer,managedHint} from './models.mjs';
import {GEMINI_MODELS,locateGemini,geminiAuth,geminiSignIn} from './gemini.mjs';
let codexModels={at:0,list:[]};
// connected to aqeelOS, the Models page is the only source of models; this computer's own sign-ins count only when Code stands alone
async function providerList(){const local=()=>Promise.all(['codex','claude','gemini'].map(name=>status(name)));if(process.env.CBA_ONLINE)return [...await local(),await status('aqeelos')];
 if(!(await aqeelos.state().catch(()=>({}))).paired)return local();const a=await status('aqeelos');return a.ready?[a]:local()}
// which AIs can run on this computer now, asked at most once a minute (each look starts the CLIs)
let readyAt=0,readyWas=null;const readyNow=()=>{if(!readyWas||Date.now()-readyAt>60000){readyAt=Date.now();readyWas=providerList().then(l=>l.filter(p=>p.ready).map(p=>p.id)).catch(()=>{readyWas=null;return []})}return readyWas};
const lastModels=new Map();   // aqeelOS's list as last answered: while its engine restarts, Code keeps it instead of falling back to a different one
async function models(agent,act){if(Date.now()-codexModels.at>600000||!codexModels.list.length){const exe=await findExecutable('codex');codexModels={at:Date.now(),list:exe?await listCodexModels(exe,accounts.env(),work):[]}}// Gemini's own list is saved after a run (data/gemini-models.json); until then its tier aliases
 let gemini=GEMINI_MODELS;try{const saved=JSON.parse(await readFile(path.join(root,'data','gemini-models.json'),'utf8'));if(saved.length)gemini=[GEMINI_MODELS[0],...saved.map(m=>({id:m.modelId,name:m.name||m.modelId,description:m.description||'',efforts:[],defaultEffort:''}))]}catch{}
 const own={codex:codexModels.list,claude:CLAUDE_MODELS,gemini};
 // paired: one model list, the one the chat's menu has for this agent in aqeelOS (25 Oct 2026). Each model runs on the
 // harness that fits it: Claude models on Claude Code (the Claude account), ChatGPT models on Codex (the ChatGPT
 // sign-in), every other model on the aqeelOS engine: in the box's own copy in the folder there, on a person's computer
 // through aqeelOS's code bridge (25 Oct 2026, bridge.mjs). Only Online Code in a container of its own cannot reach it
 // (those are listed as unavailable, with why). "Default" is the agent's own model with the Models page's priority list
 // and auto-switch, on the engine (else on the CLI of the agent's provider). Ids: <model> for a CLI, and
 // <provider>::<model> on the engine. A member sees only the models they may use.
 let r=agent===undefined?null:await aqeelos.agentModel(agent,act).catch(()=>null);{const k=String(agent)+'|'+String(act||'').split('.')[0];if(r?.models)lastModels.set(k,r);else if(agent!==undefined)r=lastModels.get(k)||r}if(!r?.models)return own;
 const out={managed:true,restricted:Boolean(r.restricted),agentModel:r.provider&&r.model?{provider:r.provider,model:r.model}:null};
 if(!r.engineModels){for(const p of ['claude','codex','gemini']){const ids=r.models[p]||[];out[p]=!ids.length?(r.restricted?[]:own[p]):ids.map(id=>{const c=own[p].find(m=>m.id===id);
  return {id,name:c?.name||niceModel(id),description:c?.description||'',efforts:c?.efforts?.length?c.efforts:p==='codex'?['low','medium','high']:EFFORTS[p],defaultEffort:c?.defaultEffort||'',isDefault:r.provider===p&&r.model===id}})}return out}
 const engine=Boolean(r.engine),H=slug=>engine?'aqeelos':slug==='claude-subscription-directsdk-experimental'?'claude':slug==='openai-codex'?'codex':'aqeelos';
 const why=h=>h!=='aqeelos'||engine?'':process.env.CBA_ONLINE?'Online Code runs in its own container here, so this model cannot reach the project.':'Update aqeelOS to run this model for projects on this computer.';
 const d=r.agentDefault||{},dh=engine?'aqeelos':H(d.provider)!=='aqeelos'?H(d.provider):'claude';
 for(const h of ['claude','codex','aqeelos','gemini'])out[h]=[];out.gemini=[];out.list=[];
 const add=(h,m)=>{if(m.id&&!modelIdOk(m.id))return;const off=why(h);out[h].push(m);out.list.push({harness:h,id:m.id,name:m.name,description:off||m.description,off,...(m.engineId?{engineId:m.engineId}:{})})};
 add(dh,{id:'',name:'Default'+(d.model?' ('+niceModel(String(d.model).split('/').pop())+')':''),description:'The agent’s own model, with the Models page’s priority list and auto-switch.',efforts:EFFORTS[dh],defaultEffort:'',isDefault:true});
 for(const pv of r.engineModels)for(const m of pv.models){const h=H(pv.provider),c=h==='codex'?own.codex.find(x=>x.id===m):h==='claude'?own.claude.find(x=>x.id===m):null;
  // the efforts and name from aqeelOS's one model list (model-catalog.mjs), so Code offers what the chat offers
  const ef=Array.isArray(pv.efforts?.[m])?pv.efforts[m]:null,nm=(pv.names?.[m]||niceModel(String(m).split('/').pop()))+((pv.isNew||[]).includes(m)?' · New':'');
  add(h,{id:h==='aqeelos'?pv.provider+'::'+m:m,name:nm+' · '+pv.name,description:pv.warn?.[m]||pv.name+(pv.provider===d.provider&&m===d.model?' · the agent’s own model':''),efforts:ef||(c?.efforts?.length?c.efforts:h==='codex'?['low','medium','high']:EFFORTS[h]),defaultEffort:c?.defaultEffort||'',...(h!=='aqeelos'&&engine?{engineId:pv.provider+'::'+m}:{})});
  // the same model on the engine, for a computer whose Claude Code or Codex is not signed in: chat's accounts work here too
  if(h!=='aqeelos'&&engine)out.aqeelos.push({id:pv.provider+'::'+m,name:nm+' · '+pv.name,description:pv.name,efforts:ef||EFFORTS.aqeelos,defaultEffort:''})}
 return out}
const root=path.dirname(fileURLToPath(import.meta.url));
// home-screen app (app/pwa.mjs, 12 Nov 2026): this copy's own icons drawn from aqeelOS's mark, the manifest and the head tags on every page; when it runs
// inside aqeelOS (online) aqeelOS swaps them for the install's own brand. Absent (a standalone copy without app/) = nothing changes.
const pwaLocal=await import('../app/pwa.mjs').then(({createPwa})=>{let spec=null;const mk=f=>readFile(path.join(root,...f)).catch(()=>null);
 return createPwa({brand:{iconSpec:async()=>spec||=await(async()=>{const d=await mk(['..','assets','aqeelos-mark-render.png'])||await mk(['assets','aqeelos-mark-render.png']);
  return {name:'aqeelOS',colour:'',defaultColour:'',accent:'',mono:false,custom:null,v:1,markCands:d?[{file:'assets/aqeelos-mark.svg',type:'image/png',data:d,bg:'#0b1633',note:'the mark rendered once at 2048 px by scripts/make-icons.mjs'}]:[]}})()}})}).catch(()=>null);
const aqeelos=createAqeelos({root});
const work=path.join(root,'scratch');
await mkdir(work,{recursive:true});
const token=randomBytes(24).toString('hex');
const jobs=new Map();
let active=0;
const cleanEnv={...process.env};
for(const key of ['OPENAI_API_KEY','ANTHROPIC_API_KEY','ANTHROPIC_AUTH_TOKEN','ANTHROPIC_BASE_URL','GEMINI_API_KEY','GOOGLE_API_KEY']) delete cleanEnv[key];
for(const key of ['CODEX_API_KEY','CODEX_AUTH_JSON','CLAUDE_CODE_OAUTH_TOKEN']) delete cleanEnv[key];
const accounts=await new Accounts(root,cleanEnv).init();
const claudeAccounts=await new Accounts(root,cleanEnv,'claude').init();
const store=p=>p==='claude'?claudeAccounts:accounts;
const remote=await new Remote(root).init();
async function exists(p){try{await access(p);return true}catch{return false}}
async function directories(p){try{return await readdir(p,{withFileTypes:true})}catch{return []}}
async function findExecutable(name){
 const variable=process.env[name.toUpperCase()+'_CLI_PATH'];
 if(variable && await exists(variable))return variable;
 for(const p of (process.env.PATH||'').split(path.delimiter)){const target=path.join(p,platform.exeName(name));if(await exists(target))return target;}
 if(name==='codex'){
  const base=path.join(os.homedir(),'AppData/Local/OpenAI/Codex/bin');
  for(const d of (await directories(base)).reverse()){const p=path.join(base,d.name,'codex.exe');if(await exists(p))return p;}
 }
 if(name==='claude'){
  const native=path.join(os.homedir(),'.local/bin/claude.exe');if(await exists(native))return native;
  const packages=path.join(os.homedir(),'AppData/Local/Packages');
  for(const pkg of await directories(packages))if(pkg.name.startsWith('Claude_')){
   const base=path.join(packages,pkg.name,'LocalCache/Roaming/Claude/claude-code');
   const versions=(await directories(base)).sort((a,b)=>b.name.localeCompare(a.name,undefined,{numeric:true}));
   for(const version of versions)for(const build of await directories(path.join(base,version.name))){const p=path.join(base,version.name,build.name,'claude.exe');if(await exists(p))return p;}
  }
 }
 return platform.findOnPath(name);
}
const loginConsole=new LoginConsole({cwd:work,env:cleanEnv,findExecutable,geminiSignIn:async onOutput=>{const g=await locateGemini({appRoot:root,findOnPath:platform.findOnPath});if(!g)throw Error('Gemini CLI is not installed. Run: npm install -g @google/gemini-cli');return {promise:geminiSignIn(g,{cwd:work,env:cleanEnv,onOutput})}}});
export function validatePrompt(value){if(typeof value!=='string'||!value.trim()||value.length>12000)throw Error('Enter a prompt between 1 and 12,000 characters.');return value.trim()}
function execute(exe,args,input='',timeout=90000,options={}){return new Promise(resolve=>{
 let stdout='',stderr='',settled=false;
 const child=spawn(exe,args,{cwd:work,env:options.env||cleanEnv,windowsHide:true,shell:false});
 options.onSpawn?.(child);
 const timer=setTimeout(()=>{child.kill();finish({code:-1,error:'Timed out. Try a shorter prompt.',stdout,stderr})},timeout);
 function finish(result){if(settled)return;settled=true;clearTimeout(timer);resolve(result)}
 child.stdout.on('data',d=>{stdout+=d;if(stdout.length>2000000)child.kill()});
 child.stderr.on('data',d=>{stderr+=d;if(stderr.length>2000000)child.kill()});
 child.on('error',e=>finish({code:-1,error:e.message,stdout,stderr}));
 child.on('close',code=>finish({code,stdout,stderr}));
 child.stdin.on('error',()=>{});child.stdin.end(input);
})}
async function status(name,profileId){
 // aqeelOS models: paired, and the box's own copy not in a container of its own; a person's computer reaches its
 // projects through the code bridge (bridge.mjs), so it is ready as soon as it is paired with an aqeelOS that has it
 if(name==='aqeelos'){const r=await aqeelos.agentModel('',process.env.CBA_ONLINE?aqeelos.anyAct():'',{quick:true}).catch(()=>null);const ok=Boolean(r?.engine);   // ready or not only: any signed-in person's note will do
  return {id:name,installed:true,ready:ok,path:'',account:{email:null},profileLabel:'aqeelOS Models',message:ok?'Runs on the agents’ own models in aqeelOS':!r?'Pair this copy with aqeelOS first.':process.env.CBA_ONLINE?'Online Code runs in its own container, so agents cannot reach its projects.':'Update aqeelOS to run its models for projects on this computer.'}}
 if(name==='codex'&&process.env.CBA_ONLINE)await syncCodexFromEngine().catch(e=>console.warn('codex sign-in from the engine:',e.message));
 if(name==='gemini'){const g=await locateGemini({appRoot:root,findOnPath:platform.findOnPath});if(!g)return {id:'gemini',installed:false,ready:false,message:'Not installed. Run: npm install -g @google/gemini-cli'};const a=await geminiAuth(cleanEnv);return {id:'gemini',installed:true,ready:a.ready,gemini:g,path:g.command,method:a.method||null,account:{email:a.email||null},message:a.message}}
 const exe=await findExecutable(name);if(!exe)return {id:name,installed:false,ready:false,message:'Not found on this PC'};
 if(name==='codex'){const profile=accounts.profile(profileId);const info=await readCodexAccount(exe,accounts.env(profile.id),work);const ready=info.account?.type==='chatgpt';return {id:name,installed:true,ready,path:exe,...info,profileId:profile.id,profileLabel:profile.label,message:ready?'Signed in with ChatGPT':'Sign in to this Codex profile.'}}
 const cp=claudeAccounts.profile(profileId);const result=await execute(exe,['auth','status'],'',10000,{env:claudeAccounts.env(cp.id)});
 let auth;try{auth=JSON.parse(result.stdout)}catch{}
 const ready=result.code===0&&auth?.loggedIn===true&&auth?.authMethod==='claude.ai';
 return {id:name,installed:true,ready,path:exe,profileId:cp.id,profileLabel:cp.label,account:{email:auth?.email||null,name:auth?.name||null,plan:auth?.subscriptionType||null},message:ready?'Signed in with Claude account; billing depends on provider policy':'Claude subscription login not confirmed. Sign in through Claude Code.'};
}
/* Codex on the AI box runs on the engine's own ChatGPT sign-in (aqeelOS › Models), not on one of Code's: right before
   a run its current tokens (~/.hermes/auth.json, providers['openai-codex'].tokens) are written to Codex's default home
   in the Codex CLI's auth.json form. Codex refreshes them there; the engine picks a refreshed set up from that file by
   itself (hermes_cli/auth_codex.py, _recover_codex_tokens_from_cli), so the newer set always wins and an older one never
   overwrites it (one sign-in, two readers, nobody signed out). Only on the box's own copy, never on a person's computer,
   and nothing is sent anywhere. Nothing to sync (Code in its own container, or ChatGPT not signed in): Code's own sign-in. */
const CODEX_AUTH=path.join(cleanEnv.CODEX_HOME||path.join(os.homedir(),'.codex'),'auth.json');
const jwtExp=t=>{try{return Number(JSON.parse(Buffer.from(String(t).split('.')[1],'base64url').toString('utf8')).exp)||0}catch{return 0}};
async function engineCodex(){let j;try{j=JSON.parse(await readFile(path.join(os.homedir(),'.hermes','auth.json'),'utf8'))}catch{return null}const e=j?.providers?.['openai-codex'],t=e?.tokens;
 const pick=(...k)=>{for(const x of k)if(typeof t?.[x]==='string'&&t[x])return t[x];return ''};const v={id_token:pick('id_token','idToken'),access_token:pick('access_token','accessToken'),refresh_token:pick('refresh_token','refreshToken'),account_id:pick('account_id','accountId')||null};
 // the engine keeps no id_token or account id; the account id is a claim inside the access token, which Codex needs
 if(!v.account_id)try{v.account_id=JSON.parse(Buffer.from(v.access_token.split('.')[1],'base64url').toString('utf8'))?.['https://api.openai.com/auth']?.chatgpt_account_id||null}catch{}
 return v.access_token&&v.refresh_token?{tokens:v,last_refresh:typeof e.last_refresh==='string'?e.last_refresh:null}:null}
async function syncCodexFromEngine(){const e=await engineCodex();if(!e)return false;let cur=null;try{cur=JSON.parse(await readFile(CODEX_AUTH,'utf8'))}catch{}
 const had=cur?.tokens?.access_token||'';if(had===e.tokens.access_token&&cur?.tokens?.refresh_token===e.tokens.refresh_token)return true;
 if(had&&jwtExp(had)>=jwtExp(e.tokens.access_token))return true;   // Codex refreshed it since: the engine takes that one over, not the other way round
 // Codex parses tokens.id_token as a JWT: keep the one it has, else the access token (a JWT carrying the same auth claims); never ''
 const isJwt=t=>typeof t==='string'&&t.split('.').length===3&&t.split('.').every(Boolean);
 const idt=[e.tokens.id_token,cur?.tokens?.id_token,e.tokens.access_token].find(isJwt);if(!idt)return false;
 const out={...(cur&&typeof cur==='object'?cur:{}),OPENAI_API_KEY:null,tokens:{...(cur?.tokens&&typeof cur.tokens==='object'?cur.tokens:{}),...e.tokens,id_token:idt,account_id:e.tokens.account_id||cur?.tokens?.account_id||null},last_refresh:e.last_refresh||new Date().toISOString()};
 await mkdir(path.dirname(CODEX_AUTH),{recursive:true,mode:0o700});const tmp=CODEX_AUTH+'.'+process.pid+'.tmp';await writeFile(tmp,JSON.stringify(out,null,2),{mode:0o600});await chmod(tmp,0o600);await rename(tmp,CODEX_AUTH);return true}
async function selectAccount(name){if(name==='aqeelos')return status(name);
 // the box: Codex always on the engine's sign-in when there is one (Code's own ChatGPT profiles are not used for runs)
 if(name==='codex'&&process.env.CBA_ONLINE&&await engineCodex()){const s=await status('codex','desktop');return {...s,profileLabel:'ChatGPT (aqeelOS Models)',fromEngine:true,message:s.ready?s.message:'The ChatGPT sign-in on aqeelOS › Models did not work for Codex. Sign in again there.'}}
await store(name==='claude'?'claude':'codex').reload();if(name==='codex')return accounts.choose(id=>status('codex',id));if(name==='claude'&&claudeAccounts.state.profiles.length>1)return claudeAccounts.choose(async id=>{const s=await status('claude',id);return {...s,exhausted:s.ready&&await claudeExhausted(s.account?.email)}});return status(name)}
// a Claude account is spent when a window recorded from its last runs is at 100% and has not reset yet
async function claudeExhausted(email){if(!email)return false;try{const l=JSON.parse(await readFile(path.join(root,'data','limits.json'),'utf8'))['claude:'+email];return Boolean(l?.windows?.some(w=>w.usedPercent>=100&&(!w.resetsAt||w.resetsAt>Date.now())))}catch{return false}}
export function parseResponse(name,stdout){
 if(name==='claude'){try{const data=JSON.parse(stdout);return {text:data.result||'',failed:Boolean(data.is_error),billing:typeof data.total_cost_usd==='number'?'CLI reported estimated usage: $'+data.total_cost_usd.toFixed(4)+'. This does not establish how your account was billed.':null}}catch{return {text:stdout.trim()}}}
 let text='',error='';for(const line of stdout.split('\n')){try{const event=JSON.parse(line);if(event.type==='item.completed'&&event.item?.type==='agent_message')text+=event.item.text+'\n';if(event.type==='error'||event.type==='turn.failed')error=event.message||event.error?.message||'Provider request failed.'}catch{}}
 return {text:text.trim(),failed:Boolean(error),error};
}
async function run(job){
 active++;
 try{
  const provider=await selectAccount(job.provider);if(!provider.ready)throw Error(provider.message);
  job.account=provider.profileLabel||provider.account?.email||'Desktop account';job.switched=Boolean(provider.switched);
  const prompt='Respond to the following prompt using text only. Do not access files or run tools.\n\n'+job.prompt;
  const args=job.provider==='codex'?['exec','--ignore-user-config','--sandbox','read-only','--skip-git-repo-check','--ephemeral','--json','-']:['-p','--output-format','json','--tools','','--strict-mcp-config','--mcp-config','{"mcpServers":{}}','--setting-sources','','--settings','{"disableAllHooks":true}','--no-session-persistence'];
  const result=await execute(provider.path,args,prompt,90000,{env:job.provider==='codex'?accounts.env(provider.profileId):job.provider==='claude'&&provider.profileId?claudeAccounts.env(provider.profileId):cleanEnv});
  const parsed=parseResponse(job.provider,result.stdout);
  if(result.code!==0||parsed.failed||!parsed.text)throw Error(parsed.error||parsed.text||result.error||result.stderr.trim()||'The provider returned no response.');
  job.text=parsed.text;job.billing=parsed.billing;job.state='complete';
 }catch(e){job.state='failed';job.error=e.message.slice(0,4000)}finally{job.finishedAt=Date.now();active--}
}
const workspaceAPI=await createWorkspaceAPI({aqeelos,claudeAccounts,root,platform,appUrl:()=>'http://127.0.0.1:'+(server.address()?.port||4321),findExecutable,status:selectAccount,execute,parseResponse,env:cleanEnv,token,accounts});
const planning=await createPlanning(root);
const server=http.createServer(async(req,res)=>{
 pwaLocal?.hook(req,res);
 const send=(code,data)=>{res.writeHead(code,{'Content-Type':'application/json','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});res.end(JSON.stringify(data))};
 const url=new URL(req.url,'http://127.0.0.1'),local=isLoopback(req.socket.remoteAddress);
 if(local){const hostname=(req.headers.host||'').split(':')[0];if(!['127.0.0.1','localhost'].includes(hostname))return send(403,{error:'Local access only.'})}
 else{ // phone / other device on the network
  if(!remote.state.enabled)return send(403,{error:'Phone access is turned off on the computer.'});
  if(url.pathname==='/pair'){if(req.method==='POST'){let body='';for await(const c of req){body+=c;if(body.length>2000)return send(413,{error:'Too large.'})}const f=new URLSearchParams(body);
    try{const t=await remote.pair(f.get('code'),f.get('name'));res.writeHead(303,{Location:'/','Set-Cookie':'cba_device='+t+'; HttpOnly; SameSite=Strict; Path=/; Max-Age=7776000'});return res.end()}catch(e){res.writeHead(400,{'Content-Type':'text/html; charset=utf-8'});return res.end(pairPage(e.message))}}
   res.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store'});return res.end(pairPage())}
  const open=/^\/assets\/(icon-\d+\.png|plus-jakarta-sans\.woff2|google-sans-flex-digits\.woff2|aqeelos-mark(-light)?\.svg)$/.test(url.pathname)||url.pathname==='/manifest.webmanifest'||!!pwaLocal?.isPwaPath(url.pathname);
  if(!open&&!remote.device(req.headers.cookie)){if(req.method==='GET'&&!url.pathname.startsWith('/api/')){res.writeHead(303,{Location:'/pair'});return res.end()}return send(401,{error:'Pair this device first.'})}
  if(url.pathname.startsWith('/api/remote'))return send(403,{error:'Manage phone access from the computer.'})}
 try{
  if(pwaLocal&&(req.method==='GET'||req.method==='HEAD')&&pwaLocal.isPwaPath(url.pathname)&&await pwaLocal.serve(req,res,url.pathname,{head:req.method==='HEAD',code:true}))return;
  // Code online: the short signed note of who sent this (aqeelOS checks it; kept as that person's newest)
  const act=process.env.CBA_ONLINE?aqeelos.noteAct(req.headers['x-aq-act']):'';
  // online (the AI box): runs use the agents' accounts from aqeelOS › Models, so Code's own sign-ins are only shown, never changed here
  if(process.env.CBA_ONLINE&&req.method==='POST'&&(url.pathname.startsWith('/api/login/')||url.pathname==='/api/accounts'))return send(403,{error:'Models are managed on aqeelOS › Models.'});
  if(process.env.CBA_ONLINE&&req.headers['x-aq-user']&&req.headers['x-aq-role']!=='admin'&&req.method==='POST'&&/^\/api\/(accounts|login|aqeelos|development|remote)/.test(url.pathname))return send(403,{error:'Only admins can change this.'});
  if(req.method==='POST'||url.pathname==='/api/login'||url.pathname==='/api/accounts'){
   const origin=req.headers.origin;if(origin&&origin!==`http://${req.headers.host}`)return send(403,{error:'Origin rejected.'});
   if(req.headers['x-local-token']!==token)return send(403,{error:'Reload the page before sending.'});
  }
  // Another desktop window may have paired this helper since the frame opened.
  if(req.headers['x-aq-device']&&req.headers['x-aq-device']!==aqeelos.device()){res.setHeader('x-aq-pairing','changed');return send(409,{error:'Computer access changed.'})}
  // aqeelOS: this computer's link (shown inside aqeelOS, paired by the page with a key aqeelOS gives it)
  if(url.pathname==='/api/aqeelos'&&req.method==='GET')return send(200,await aqeelos.state());
  if(url.pathname==='/api/aqeelos/pair'&&req.method==='POST'){let body='';for await(const c of req){body+=c;if(body.length>4000)return send(413,{error:'Too large.'})}const d=JSON.parse(body||'{}');try{return send(200,await aqeelos.pair(String(d.base||''),String(d.token||'')))}catch(e){return send(400,{error:e.message})}}
  if(url.pathname==='/api/aqeelos/update'&&req.method==='POST')return send(200,await aqeelos.checkUpdate());
  if(url.pathname==='/api/aqeelos/agents'&&req.method==='GET')return send(200,{agents:await aqeelos.agents(act)});
  {const m=/^\/api\/aqeelos\/avatar\/([\w-]{1,80})$/.exec(url.pathname);if(m&&req.method==='GET'){const p=await aqeelos.avatar(m[1],url.searchParams.get('v')||'',act);if(!p)return send(404,{error:'No picture.'});
   res.writeHead(200,{'content-type':p.type,'cache-control':'private, max-age=3600','x-content-type-options':'nosniff'});return res.end(p.body)}}
  if(url.pathname==='/api/aqeelos/unpair'&&req.method==='POST')return send(200,await aqeelos.unpair());
  if(url.pathname==='/api/remote'&&req.method==='GET')return send(200,remote.view(server.address().port));
  if(url.pathname==='/api/remote'&&req.method==='POST'){let body='';for await(const c of req){body+=c;if(body.length>2000)return send(413,{error:'Too large.'})}const d=JSON.parse(body||'{}');
   if(d.action==='enable'||d.action==='disable'){await remote.setEnabled(d.action==='enable');await syncLan()}else if(d.action==='code')remote.newCode();else if(d.action==='revoke')await remote.revoke(d.id);else return send(400,{error:'Unknown action.'});return send(200,remote.view(server.address().port))}
  if(req.method==='GET'&&url.pathname==='/api/login')return send(200,{session:loginConsole.snapshot()});
  if(req.method==='POST'&&url.pathname.startsWith('/api/login/')){
   let body='';for await(const chunk of req){body+=chunk;if(body.length>6000)return send(413,{error:'Input too long.'})}
   const data=JSON.parse(body);
   if(url.pathname==='/api/login/start'){const s=store(data.provider==='claude'?'claude':'codex'),profile=data.profileId?s.profile(data.profileId):null;return send(200,{session:await loginConsole.start(data.provider,profile?{env:s.env(profile.id),profileId:profile.id,profileLabel:profile.label}:{})})}
   if(url.pathname==='/api/login/input')return send(200,{session:loginConsole.input(data.id,data.value)});
   if(url.pathname==='/api/login/stop')return send(200,{session:loginConsole.stop(data.id)});
   return send(404,{error:'Not found.'});
  }
  if(req.method==='GET'&&url.pathname==='/api/models'){
   const agent=url.searchParams.has('agent')?String(url.searchParams.get('agent')).slice(0,64):undefined;
   if(url.searchParams.get('osOnly')==='1'||await managedComputer(aqeelos))return send(200,osCatalog(await aqeelos.agentModel(agent||'',act).catch(()=>null)));
   return send(200,{...await models(agent,act),ready:await readyNow()})}
  if(req.method==='GET'&&url.pathname==='/api/share-hosts'){const port=server.address().port;return send(200,{lan:remote.state.enabled?remote.addresses(port).map(a=>'http://'+new URL(a.url).hostname+':'+(port+1)):[]})}
  if(req.method==='GET'&&url.pathname==='/api/status')return send(200,{online:Boolean(process.env.CBA_ONLINE),busy:aqeelos.busy(),...(process.env.CBA_ONLINE?{modelsAt:(await aqeelos.origins()).find(o=>!/\/\/(127\.|localhost)/.test(o))||''}:await aqeelos.state().then(s=>s.paired&&s.base?{modelsAt:s.base}:{}).catch(()=>({}))),token,preview:previewOrigin(req.headers.host),platform:{os:process.platform,shell:platform.shell('').label,prompt:platform.shell('').prompt,fileManager:platform.fileManagerName},providers:url.searchParams.has('quick')?[]:await providerList()});
  if(req.method==='GET'&&url.pathname==='/api/accounts'){const prov=url.searchParams.get('provider')==='claude'?'claude':'codex',s=await store(prov).reload();return send(200,{...s.state,provider:prov,profiles:await Promise.all(s.state.profiles.map(async p=>({...await status(prov,p.id),...p})))})}
  if(req.method==='POST'&&url.pathname==='/api/accounts'){let input='';for await(const c of req){input+=c;if(input.length>4000)throw Error('Account input too large.')}{const body=JSON.parse(input);return send(200,await store(body.provider==='claude'?'claude':'codex').update(body))}}
  if(req.method==='GET'&&url.pathname==='/api/session')return send(200,{token});
  if(req.method==='GET'&&url.pathname==='/api/development')return send(200,await planning.get());
  if(req.method==='POST'&&url.pathname==='/api/development'){let input='';for await(const c of req){input+=c;if(input.length>30000)throw Error('Task input too large.')}return send(200,await planning.update(JSON.parse(input)))}
  if(req.method==='GET'&&url.pathname==='/development.html'){res.writeHead(301,{Location:'/backlog'});return res.end()}
  if(req.method==='GET'&&url.pathname==='/prd'){res.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store','Content-Security-Policy':"default-src 'self'; frame-src "+previewOrigin(req.headers.host)+" http://127.0.0.1:* http://localhost:*; img-src 'self' blob: data: "+previewOrigin(req.headers.host)+"; media-src 'self' blob: "+previewOrigin(req.headers.host)+"; frame-ancestors 'none'; object-src 'none'; base-uri 'none'"});return res.end(await planning.prd())}
  if(req.method==='GET'&&/^\/uploads\/[0-9a-f-]{36}\.(png|jpg|webp|gif)$/.test(url.pathname)){try{const body=await readFile(path.join(root,'data',url.pathname));res.writeHead(200,{'Content-Type':{png:'image/png',jpg:'image/jpeg',webp:'image/webp',gif:'image/gif'}[url.pathname.split('.').pop()],'Cache-Control':'private, max-age=86400','X-Content-Type-Options':'nosniff'});return res.end(body)}catch{return send(404,{error:'Not found.'})}}
  if(await workspaceAPI(req,res,url,send))return;
  if(req.method==='POST'&&url.pathname==='/api/run'){
   const origin=req.headers.origin;if(origin&&origin!==`http://${req.headers.host}`)return send(403,{error:'Origin rejected.'});
   if(req.headers['x-local-token']!==token)return send(403,{error:'Reload the page before sending.'});
   if(await managedComputer(aqeelos))return send(403,{error:managedHint});
   let body='';for await(const chunk of req){body+=chunk;if(body.length>20000)return send(413,{error:'Prompt too long.'})}
   const data=JSON.parse(body);const prompt=validatePrompt(data.prompt);if(!['codex','claude'].includes(data.provider))return send(400,{error:'Choose Claude or Codex.'});
   if(active>=2)return send(429,{error:'Two requests are running. Wait for one to finish.'});
   for(const [id,j]of jobs)if(j.finishedAt&&Date.now()-j.finishedAt>3600000)jobs.delete(id);
   const job={id:randomUUID(),provider:data.provider,prompt,state:'running',startedAt:Date.now()};jobs.set(job.id,job);void run(job);return send(202,{id:job.id});
  }
  if(req.method==='GET'&&url.pathname.startsWith('/api/jobs/')){const job=jobs.get(url.pathname.split('/').pop());return job?send(200,job):send(404,{error:'Request not found.'})}
  const files={'/':'studio.html','/link':'link.html','/link.js':'link.js','/stage':'stage.html','/stage.js':'stage.js','/kinds.js':'kinds.js','/ui-check.js':'scripts/ui-check.js','/doc-ui.js':'doc-ui.js','/md-lite.mjs':'md-lite.mjs','/design-ui.js':'design-ui.js','/artifacts-ui.js':'artifacts-ui.js','/canvas-ui.js':'canvas-ui.js','/data-ui.js':'data-ui.js','/deck-ui.js':'deck-ui.js','/deck-render.js':'deck-render.js','/deck.css':'deck.css','/mockup':'mockups/phase0.html','/mockup.css':'mockups/phase0.css','/mockup.js':'mockups/phase0.js','/studio.js':'studio.js','/studio.css':'studio.css','/connections':'index.html','/app.js':'app.js','/style.css':'style.css','/backlog':'development.html','/development.js':'development.js','/development.css':'development.css','/planning.css':'planning.css','/PRODUCT-REQUIREMENTS.md':'PRODUCT-REQUIREMENTS.md','/README.md':'README.md','/assets/plus-jakarta-sans.woff2':'assets/plus-jakarta-sans.woff2','/assets/google-sans-flex-digits.woff2':'assets/google-sans-flex-digits.woff2','/assets/aqeelos-mark.svg':'assets/aqeelos-mark.svg','/assets/aqeelos-mark-light.svg':'assets/aqeelos-mark-light.svg','/dropdown.js':'dropdown.js','/i18n.js':'i18n.js','/icons.js':'icons.js','/theme.js':'theme.js','/native-frame.js':'native-frame.js','/native-frame.css':'native-frame.css','/theme.css':'theme.css','/lang-id.js':'lang-id.js','/dropdown.css':'dropdown.css','/model-picker.js':'model-picker.js','/effort.js':'effort.js','/agent-ui.js':'agent-ui.js','/sidebar.js':'sidebar.js','/ui-kit.js':'ui-kit.js','/md.js':'md.js','/diff.mjs':'diff.mjs','/review.js':'review.js','/customize.js':'customize.js','/file-tree.js':'file-tree.js','/vt.js':'vt.js','/sw.js':'sw.js','/git-ui.js':'git-ui.js','/team-ui.js':'team-ui.js','/dev-ui.js':'dev-ui.js','/browser-ui.js':'browser-ui.js','/composer.js':'composer.js','/terminal-ui.js':'terminal-ui.js','/phone-ui.js':'phone-ui.js','/mobile.js':'mobile.js','/usage.html':'usage.html','/usage-ui.js':'usage-ui.js','/usage-cost.js':'usage-cost.js','/palette.js':'palette.js','/editor.js':'editor.js','/usage.css':'usage.css','/manifest.webmanifest':'manifest.webmanifest','/assets/icon-180.png':'assets/icon-180.png','/assets/icon-512.png':'assets/icon-512.png'};
  if(req.method==='GET'&&files[url.pathname]){res.writeHead(200,{'Content-Type':url.pathname.endsWith('.md')?'text/plain; charset=utf-8':url.pathname.endsWith('.woff2')?'font/woff2':url.pathname.endsWith('.png')?'image/png':url.pathname.endsWith('.webmanifest')?'application/manifest+json':url.pathname.endsWith('.svg')?'image/svg+xml':/\.m?js$/.test(url.pathname)?'text/javascript':url.pathname.endsWith('.css')?'text/css':'text/html','Cache-Control':'no-store','Content-Security-Policy':"default-src 'self'; frame-src "+previewOrigin(req.headers.host)+" http://127.0.0.1:* http://localhost:*; img-src 'self' blob: data: "+previewOrigin(req.headers.host)+"; media-src 'self' blob: "+previewOrigin(req.headers.host)+"; frame-ancestors "+((await aqeelos.origins()).join(' ')||"'none'")+"; object-src 'none'; base-uri 'none'"});return res.end(await readFile(path.join(root,files[url.pathname])))}
  send(404,{error:'Not found.'});
 }catch(e){send(e.status||400,{error:e.message})}
});
// Website previews get their own origin on the next port so they are isolated from the app.
const previewServer=http.createServer(async(req,res)=>{const send=(code,data)=>{res.writeHead(code,{'Content-Type':'application/json'});res.end(JSON.stringify(data))};
 // share links: a frozen copy anyone with the link can view (from this computer, or the local network when phone access is on); pages run in a sandbox
 {const u=new URL(req.url,'http://127.0.0.1');const m=u.pathname.match(/^\/share\/([0-9a-f]{32})(\/.*)?$/);if(m){if(req.method!=='GET'||(!isLoopback(req.socket.remoteAddress)&&!remote.state.enabled))return send(404,{error:'Not found.'});if(!m[2]){res.writeHead(302,{Location:u.pathname+'/'});return res.end()}
  let rel='';try{rel=decodeURIComponent(m[2].slice(1))||'index.html'}catch{return send(400,{error:'Bad link.'})}if(rel.split('/').some(p=>p==='..'||p.startsWith('.')))return send(404,{error:'Not found.'});const base=path.join(root,'data','shares',m[1]),file=path.join(base,rel);if(!file.startsWith(base+path.sep))return send(404,{error:'Not found.'});
  if(rel==='index.html')await workspaceAPI.freshShare(m[1]);
  try{const buf=await readFile(file);const types={'.html':'text/html; charset=utf-8','.css':'text/css','.js':'text/javascript','.json':'application/json','.svg':'image/svg+xml','.png':'image/png','.jpg':'image/jpeg','.jpeg':'image/jpeg','.webp':'image/webp','.gif':'image/gif','.woff2':'font/woff2','.csv':'text/csv; charset=utf-8','.mp4':'video/mp4','.webm':'video/webm'};res.writeHead(200,{'Content-Type':types[path.extname(file).toLowerCase()]||'application/octet-stream','Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Content-Security-Policy':'sandbox allow-scripts allow-forms allow-popups'});return res.end(buf)}catch{return send(404,{error:'This link was removed or never existed.'})}}}
 if(isLoopback(req.socket.remoteAddress)){const hostname=(req.headers.host||'').split(':')[0];if(!['127.0.0.1','localhost'].includes(hostname))return send(403,{error:'Local access only.'})}
 else if(!remote.state.enabled||!remote.device(req.headers.cookie))return send(401,{error:'Pair this device first.'});
 const url=new URL(req.url,'http://127.0.0.1');if(!url.pathname.startsWith('/preview/')&&!url.pathname.startsWith('/draft/'))return send(404,{error:'Not found.'});req.previewServer=true;
 // aqeelOS shows a project's page through /stage; a browser asks every window above a page, so its address is allowed too
 const may=(await aqeelos.origins()).join(' '),head=res.writeHead;if(may)res.writeHead=function(code,h,...x){const k='Content-Security-Policy';if(h?.[k])h={...h,[k]:h[k].replace(/frame-ancestors [^;]*/,m=>m+' '+may)};return head.call(this,code,h,...x)};
 try{await workspaceAPI(req,res,url,send)}catch(e){send(400,{error:e.message})}});
let lan=[];
// a copy installed from aqeelOS is reached only through aqeelOS (phones use aqeelOS), never on the local network
async function syncLan(){for(const s of lan)s.close();lan=[];if(!remote.state.enabled||(await aqeelos.state()).version)return;const port=server.address().port;
 for(const a of remote.addresses(port)){const ip=new URL(a.url).hostname;for(const [handler,p] of [[server.listeners('request')[0],port],[previewServer.listeners('request')[0],port+1]]){const s=http.createServer(handler);s.on('error',e=>console.error('Phone access on '+ip+':'+p+' failed: '+e.message));s.listen(p,ip);lan.push(s)}}}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){const port=Number(process.env.HUB_PORT||process.env.PORT||4321);server.listen(port,'127.0.0.1',()=>{console.log('code by aqeel: http://127.0.0.1:'+server.address().port);syncLan()});previewServer.listen(port+1,'127.0.0.1')}
