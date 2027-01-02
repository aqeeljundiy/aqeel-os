// Flows (2 Jan 2027). Keep the server's tools, channel permissions and per-agent script user.
// Only the live copy can cross these boundaries, including in a test requested by a chat tool.
import path from 'node:path';
import {homedir} from 'node:os';
import {spawn,execFile as execute} from 'node:child_process';
import {readFile,open,rm} from 'node:fs/promises';
import {constants,existsSync} from 'node:fs';
import {createHash,randomBytes} from 'node:crypto';
import {isAgent,homeOf,readConfig,pick,listedAgent} from './agentops.mjs';
import {createEventHooks,remoteCommand,isTrusted,LOCK_WAIT,commandOf} from './event-hooks.mjs';
import {idsOf,personBy} from './reader.mjs';
import {MOVED} from './agent-keys.mjs';
import {scriptServers} from './tool-bridge.mjs';
import {neverLeft,mayHaveArrived,UNSURE} from './send-once.mjs';
import {EVENT_IDS} from './design-guard.mjs';
import {atomicWrite,readStore,updateStore} from './store.mjs';
import {createFlowStore} from './flows-store.mjs';
import {createFlowRunner} from './flows-run.mjs';
import {createFlowSteps,problem} from './flows-steps.mjs';
import {createFlowApps} from './flows-apps.mjs';
import {createFlowSay} from './flows-say.mjs';
import {createFlowRoutes} from './flows-routes.mjs';
import {createFlowStarts} from './flows-starts.mjs';
import {createFlowWeb} from './flows-web.mjs';
import {createFlowTurn,waitsFor,carefulFor} from './flows-turn.mjs';
import {FlowFault,walk,refsIn,fillArgs,THINK,keySites} from './flows-shape.mjs';
import {sayFault} from './flows-words.mjs';

import {RQ} from './run-queue.mjs';
import {createFixerRunUsage} from './fixer-usage.mjs';
import {providerOf} from './issues.mjs';
import {channelPicture,isPicture} from './chat-extras.mjs';
import {UNSAFE_TOOLSETS} from './users.mjs';
import {localParts} from './tz.mjs';
import {rank} from './sharing.mjs';
import {sameSettings} from './flows-replay.mjs';
import {toolFaults,toolFields,mailParts} from './flows-tools.mjs';
import {createFlowTell} from './flows-tell.mjs';
import {createFlowRights} from './flows-rights.mjs';
import {createFlowFiles} from './flows-files.mjs';
import {pastMessages,paidAgents} from './flows-past.mjs';
import {startFaults,startGives,KINDS} from './flows-values.mjs';

const NAMES={google:'Google Sheets',whatsapp:'WhatsApp',web:'Web',github:'GitHub',hubspot:'HubSpot',woocommerce:'WooCommerce',youtube:'YouTube',tiktok:'TikTok',linkedin:'LinkedIn',paypal:'PayPal',clickup:'ClickUp',quickbooks:'QuickBooks',wordpress:'WordPress',openai:'OpenAI',reply:'the channel they wrote on'};
const appName=a=>NAMES[a.toLowerCase()]||a.charAt(0).toUpperCase()+a.slice(1);
const fault=(agent,app,message,reason='refused',o={})=>new FlowFault(message,{agent,app,reason,...o});
const own=a=>typeof a==='string'&&/^[a-z0-9][a-z0-9_-]{0,63}$/.test(a)&&!a.includes('--')&&listedAgent(a);
const here=path.join(homedir(),'workspaces');
function exec(execFile,bin,args,ms,input){
 return new Promise(resolve=>{
  const child=execFile(bin,args,{timeout:ms,encoding:'utf8',maxBuffer:4e6},(e,out,err)=>resolve({ok:!e,out:out||'',err:err||(e?e.message:''),code:e?(e.killed?124:typeof e.code==='number'?e.code:1):0}));
  if(input!=null){child.stdin.on('error',()=>{});child.stdin.end(input)}})}
// Shared with event hooks. Keep input out of the shell, process list and errors.
function scriptUser({HERMES_HOME,config=readConfig,execFile=execute,WORK=here}){
 return async(a,remote,ms,input)=>{
  const c=await config(a).catch(()=>null)||{},user=String(pick(c,'terminal.ssh_user')||'');
  if(!/^ag-[\w-]+$/.test(user))return {ok:false,noUser:true,err:'this agent has no own user'};
  if(input!=null&&user!==('ag-'+a).slice(0,32))throw fault(a,'script','This script needs the agent’s own user.','access');
  return exec(execFile,'ssh',['-i',path.join(HERMES_HOME,'agent-ssh','id_ed25519'),'-o','BatchMode=yes','-o','IdentitiesOnly=yes','-o','StrictHostKeyChecking=accept-new','-o','ConnectTimeout=20',user+'@127.0.0.1',
   "cd '"+path.join(WORK,String(a).split('--')[0])+"' && "+remote],ms,input)}}
export function flowEventHooks({DATA,HERMES_HOME,live,kirimdev,mayBeMissing,health,flows}){
 const hooks=createEventHooks({DATA,WORK:here,enabled:()=>live,runAs:scriptUser({HERMES_HOME}),
  deliver:async(a,target,text)=>{const m=/^telegram:(-?\d+)(?::(\d+))?$/.exec(String(target||''));if(!m)throw Error('delivery to '+target+' is not supported (telegram:<chat>[:<topic>])');
   const r=await kirimdev.teamPost(a,m[1],m[2]?Number(m[2]):null,text);if(!r)throw Object.assign(Error(r===null?'Telegram did not confirm the message. '+UNSURE:'Telegram did not take the message'),{unsure:r===null})},
  unsure:(a,text)=>mayBeMissing({from:a,text}),problem:(a,topic,title,fix)=>health().problem(a,'run',title,{topic,fix}),solved:(a,topic)=>health().ok(a,topic),log:m=>console.log(m)});
 // "each" is what one event was about: one start for each payment, with its own values. A script hook hears the event as always, without them.
 return {...hooks,fire(a,{each,...ev}){if(live)for(const d of each?.length?each:[{}])void flows().event(a,{...ev,data:{...ev.data,...d}});return hooks.fire(a,ev)}}}

// Only a key this agent may use in its workspace. Never the payment and customer keys the
// app holds on its behalf. Follow no links in the agent-writable part of the path.
async function savedKey(access,agent,name){
 if(MOVED.includes(name)||!own(agent)||process.platform!=='linux')return null;
 const key=await access.resolve(agent,name,'use');if(!key.ok||!own(key.owner))return null;
 let dir=here;const handles=[];
 try{
  for(const segment of [key.owner,'.secrets',name]){
   const h=await open(path.join(dir,segment),constants.O_NOFOLLOW|constants.O_NONBLOCK|constants.O_RDONLY|(segment===name?0:constants.O_DIRECTORY));
   handles.push(h);dir='/proc/self/fd/'+h.fd}
  const f=handles.at(-1),s=await f.stat();
  return s.isFile()&&s.nlink===1&&s.size<=8192?(await f.readFile('utf8')).trim():null}
 finally{await Promise.all(handles.map(f=>f.close()))}}
const gmail=text=>{
 if(/^No messages match /.test(text))return [];
 const header=/^(\d+) messages? in [^\n]+:\n/.exec(text);if(!header)return null;
 const rows=[];Object.defineProperty(rows,'more',{value:header[0].includes('(more match')});
 for(const line of text.slice(header[0].length).split(/\n(?=- id )/)){
  const m=/^- id (\S+) · (.*?) · from (.*?) · (.*?)( · unread)?\n  ([\s\S]*)$/.exec(line);
  if(!m)return null;
  rows.push({id:m[1],date:m[2],from:m[3],subject:m[4],unread:!!m[5],snippet:m[6]})}
 return rows.length===Number(header[1])?rows:null};
const TELL=['telegram','slack','whatsapp'];
// An engine that is older does not say what kind of message it is. A picture without words has one, so that an agent, a row and the question to you show what came.
// The official WhatsApp line has its own names. Of a picture only the name of the engine's saved copy is kept, for the question to you.
const ALIAS={image:'picture',audio:'voice',document:'file'};
const kindOf=({pics,...d})=>{const k=ALIAS[d.kind]||d.kind,kind=Object.hasOwn(KINDS,k)?k:'text',l=(Array.isArray(pics)?pics:[]).filter(isPicture).slice(0,6);return {...d,kind,...(l.length?{pics:l}:{}),...(kind!=='text'&&!d.text?.trim()?{text:'['+KINDS[kind].replace(/^a /,'')+']'}:{})}};
// One mail as google_gmail reads it, in its parts. Somebody who asked for "the exact message" in a sheet got From, Subject and Date in that cell too (2 Jan 2027).
function mailOf(s){
 const i=s.indexOf('\n\n');if(i<0||!s.startsWith('From: '))return s;
 const at=Object.fromEntries(s.slice(0,i).split('\n').map(l=>/^(From|To|Cc|Date|Subject|Attachments): ?(.*)$/.exec(l)).filter(Boolean).map(m=>[m[1].toLowerCase(),m[2]]));
 return {...at,text:s.slice(i+2)}}
const idFor=(a,p,c)=>createHash('sha256').update(JSON.stringify([a,p,String(c).trim()])).digest('hex');
const safeRead=/^(get|read|list|search|find|fetch|query|lookup|retrieve|describe|check|count|view)(?:[A-Z]|[_.:-]|$)/;
function readOnly(app,tool,args,meta){
 if(app==='web')return tool==='get';
 if(app==='google')return tool==='google_accounts'||['search','read','filters','list','list_sheets','cells'].includes(args.action);
 if(meta?.annotations?.readOnlyHint===false)return false;
 const name=tool.startsWith(app+'_')?tool.slice(app.length+1):tool;
 return (!args.method||/^(GET|HEAD)$/i.test(args.method))&&(!args.action||safeRead.test(args.action))&&(meta?.annotations?.readOnlyHint===true||safeRead.test(name))}
const keyName=k=>({parent:'under which page',parent_id:'under which page',page_id:'which page',database_id:'which database',spreadsheet:'which sheet',range:'which cells',to:'who receives it'}[k]||'the '+k.replace(/[_-]+/g,' '));
function verify(agent,app,args,schema){
 if(!schema)return;
 const title=appName(app);
 for(const k of schema.required||[])if(!Object.hasOwn(args,k)||args[k]==null||args[k]==='')throw fault(agent,app,title+' needs to know '+keyName(k)+'.','value');
 if(schema.properties)for(const [k,v] of Object.entries(args)){
  if(!Object.hasOwn(schema.properties,k))throw fault(agent,app,title+' does not use “'+k.slice(0,60)+'” here.','value');
  const s=schema.properties[k];
  if(Array.isArray(s?.enum)&&!s.enum.includes(v))throw fault(agent,app,title+' needs a different '+k+'.','value');
  if(s?.type==='object'&&v&&typeof v==='object'&&!Array.isArray(v))verify(agent,app,v,s)}}
async function cacheOf(agent,server){
 try{const kept=JSON.parse(await readFile(path.join(homeOf(agent),'cache','mcp_schema_cache.json'),'utf8'));
  return kept?.[server]?.tools}catch{return null}}

// Like a fix run, the CLI gets its own process group and a unique marker in a private query file.
// The only writer to the supervisor's input is this app. On EOF (including app death) it kills
// the entire process group. Even a lost supervisor leaves the CLI under a short timeout.
const supervise=`import os,select,signal,subprocess,sys
child = subprocess.Popen(sys.argv[2:], stdin=subprocess.DEVNULL, start_new_session=True)
try:
    while child.poll() is None:
        if select.select([0], [], [], .1)[0]:
            break
finally:
    try:
        os.killpg(child.pid, signal.SIGKILL)
    except ProcessLookupError:
        pass
    child.wait()
    try:
        os.unlink(sys.argv[1])
    except OSError:
        pass
sys.exit(child.returncode if child.returncode >= 0 else 128-child.returncode)`;
const builtins=new Set(['web','browser','vision','image_gen','tts','moa',...UNSAFE_TOOLSETS]);
async function workRun({DATA,home,bin,timeoutBin,usage,checkMs,paused},agent,{prompt,model,think,tools,maxTokens,timeoutSec}){
 const issue='flow-'+randomBytes(14).toString('hex'),file=path.join(DATA,'flows','work',issue+'.txt');
 const pm=providerOf(model),turns=Math.min(30,Math.max(3,Math.ceil(maxTokens/2000))),sec=Math.min(900,timeoutSec);
 const args=['-k','5',String(sec),bin,'-p',agent,'chat','--query-file',file,'-Q','--source','tool','--max-turns',String(turns),'-t',tools.join(',')];
 if(pm.model)args.push('-m',pm.model);
 if(pm.provider)args.push('--provider',pm.provider);
 if(think)args.push('--reasoning',think);
 const run={agent,issue,at:Date.now()};
 let child,done,timer,reading,why='',out='',tokens=0,found=false;
 const stop=reason=>{
  why||=reason;
  if(child&&!done)child.stdin.end()};
 async function measure(){
  if(paused())stop('off');
  let v;try{v=await usage(run)}catch{}
  if(!v)return;
  const n=['input','output','cacheRead','cacheWrite'].reduce((sum,k)=>sum+Number(v[k]||0),0);
  if(!Number.isSafeInteger(n)||n<0)return;
  found=true;tokens=Math.max(tokens,n);
  if(tokens>maxTokens)stop('limit')}
 try{
  await atomicWrite(file,'ISSUE '+issue+'\n'+prompt,{mode:0o600});
  if(paused())throw fault(agent,'agent','Flows are switched off here.','off');
  child=spawn('python3',['-I','-c',supervise,file,timeoutBin,...args],{cwd:home,env:{HOME:home,USER:process.env.USER||'claude',PATH:path.join(home,'.local','bin')+':/usr/local/bin:/usr/bin:/bin',LANG:'C.UTF-8',TERM:'dumb'},stdio:['pipe','pipe','ignore']});
  child.stdin.on('error',()=>{});
  child.stdout.setEncoding('utf8');
  child.stdout.on('data',x=>{if(out.length<=2e6)out+=x;if(out.length>2e6)stop('size')});
  const end=Date.now()+sec*1000;
  function watch(){
   const remaining=end-Date.now();
   if(remaining<=0){stop('timeout');return}
   timer=setTimeout(watch,Math.min(remaining,checkMs));
   if(!reading)reading=measure().finally(()=>{reading=null})}
  timer=setTimeout(watch,Math.min(sec*1000,checkMs));
  const exit=await new Promise(resolve=>{child.once('error',()=>resolve(-1));child.once('close',resolve)});
  done=true;clearTimeout(timer);
  await reading;run.done=Date.now();await measure();
  if(tokens>maxTokens)why='limit';
  if(exit===124||exit===137)why||='timeout';
  if(!found)why||='usage';
  if(exit!==0||!out.trim())why||='failed';
  if(why){
   const text={limit:'The agent went over the token limit.',timeout:'The agent ran out of time.',off:'Flows were switched off.',size:'The agent returned too much text.',usage:'The engine did not report what this run used.',failed:'The agent could not finish this job.'};
   throw Object.assign(fault(agent,'agent',text[why],['off','limit','timeout'].includes(why)?why:'unknown',{safe:false}),{tokens})}
  return {ok:true,text:out.trim(),usage:{total_tokens:tokens}}}
 finally{
  clearTimeout(timer);
  if(child&&!done)stop('failed');
  await rm(file,{force:true}).catch(()=>{})}}

export function createFlowWire({DATA,HERMES_HOME,live=false,paused=()=>false,bridge,googleTools,relay,kirimdev,users,policy,secretAccess,now=Date.now,
 locked=async()=>true,rq=RQ,home=homedir(),bin=path.join(home,'.local','bin','aqeelos'),timeoutBin='timeout',usage=createFixerRunUsage({HERMES_HOME}),checkMs=2000,
 config=readConfig,exists=isAgent,schemas=cacheOf,execFile=execute,WORK=here,web=createFlowWeb({keyOf:(a,k)=>savedKey(secretAccess,a,k)})}){
 const asUser=scriptUser({HERMES_HOME,config,execFile,WORK}),recent=path.join(DATA,'flows','contacts.json');
 async function allowed(a,app){
  if(!live||paused())throw fault(a,app,'Flows are switched off here.','off');
  if(!own(a)||!await exists(a))throw fault(a,app,'This agent is unavailable.','access')}
 async function unlocked(a,app,task){
  let safe=true;try{safe=(await locked(a))!==false}catch{}
  if(safe)throw fault(a,app,'This agent is locked to safe tools, so it cannot '+task+'.','access')}
 async function metadata(a,server,tool,check){
  if(server==='web')return {name:tool};
  if(server==='google'){
   const x=googleTools?.TOOLS?.find(x=>x.name===tool);
   if(check&&!x)throw fault(a,server,'Google does not have this tool for this agent.','missing');return x}
  const cfg=await config(a),rule=cfg?.mcp_servers?.[server]?.tools;
  if(!scriptServers(cfg).includes(server)||rule?.exclude?.includes(tool)||Array.isArray(rule?.include)&&!rule.include.includes(tool))
   throw fault(a,server,appName(server)+' does not allow this agent to use this tool.','access');
  const cache=await schemas(a,server),tools=bridge?._pool?.get(a+'|'+server)?.tools??cache;
  if(check&&Array.isArray(tools)&&!tools.some(t=>(t?.name||t)===tool))throw fault(a,server,appName(server)+' does not have this tool for this agent.','missing');
  return Array.isArray(cache)?cache.find(x=>x.name===tool):null}
 async function call(a,b){
  const {server,tool,arguments:args}=b;
  await allowed(a,server);
  if(server==='web'){if(args?.key!=null)await unlocked(a,server,'use saved web keys');return web(a,b)}
  return bridge.call(a,b)}
 async function complete(a,b){await allowed(a,'agent');const r=await bridge.call(a,{...b,op:'complete'});return {...r.json,status:r.status}}
 async function work(a,b){
  await allowed(a,'agent');
  const {tools,think,model,maxTokens,timeoutSec,prompt}=b;
  if(!Array.isArray(tools)||!tools.length||tools.some(x=>typeof x!=='string'||!/^[a-z0-9][a-z0-9_.-]{0,62}$/.test(x))||
   !Number.isSafeInteger(maxTokens)||maxTokens<=0||!Number.isInteger(timeoutSec)||timeoutSec<1||!prompt||think&&!THINK.includes(think)||
   model&&(!/^[\w./:@+-]+$/.test(model)||providerOf(model).model.startsWith('-')))
   throw fault(a,'agent','Choose the tools, model and limits for this job.','value');
  async function check(){
   if(tools.some(x=>UNSAFE_TOOLSETS.includes(x)))await unlocked(a,'agent','use those tools');
   const cfg=await config(a).catch(()=>null),servers=scriptServers(cfg);
   const off=[].concat(pick(cfg||{},'agent.disabled_toolsets')||[]).flatMap(x=>String(x).split(',')).map(x=>x.trim());
   if(!cfg||tools.some(t=>off.includes(t)||!builtins.has(t)&&!servers.includes(t)||['all','default','hermes-cli','mcp','hermes'].includes(t)))
    throw fault(a,'agent','Choose only tools enabled for this agent.','access')}
  await check();
  if((await rq.slot('schedule',{maxWait:60000,label:'flow'})).skipped)throw fault(a,'agent','The engine is busy. Try again later.','busy',{retry:true});
  await allowed(a,'agent');await check();
  return workRun({DATA,home,bin,timeoutBin,usage,checkMs,paused},a,b)}
 async function script(a,{run,input,timeoutSec,dry}){
  await allowed(a,'script');await unlocked(a,'script','run scripts');
  const words=commandOf(run);
  if(!words||WORK.includes("'")||!Number.isInteger(timeoutSec)||timeoutSec<1||timeoutSec>1800||typeof input!=='string'||
   words.slice(1).some((w,i)=>w.startsWith('-')&&!(i===0&&w==='-I'&&/^python3?$/.test(words[0])&&words.length>2)))throw fault(a,'script','Choose a script inside this agent’s folder.','value');
  // A try-out runs only a script that knows about try-outs (and then changes nothing). Any other is left out.
  const file=words.slice(1).find(w=>/\.\w{1,5}$/.test(w))||words[0];
  const cmd=(dry?"grep -qs AQEELOS_FLOW_TRY -- '"+file+"' || exit 88; AQEELOS_FLOW_TRY=1 ":'')+remoteCommand(run,{timeoutSec}),ms=(timeoutSec+LOCK_WAIT+60)*1000;
  let r=await asUser(a,cmd,ms,input);
  if(r.noUser){
   if(!await isTrusted(DATA,a))throw fault(a,'script','This script needs the agent’s own user.','access');
   r=await exec(execFile,'bash',['-c',"cd '"+path.join(WORK,a)+"' && { "+cmd+'; }'],ms,input)}
  return dry&&r.code===88?{...r,left:true}:r}
 async function remember(a,d){
  await updateStore(recent,{},db=>{
   for(const [k,t] of Object.entries(db))if(t<now()-30*864e5)delete db[k];
   db[idFor(a,d.platform,d.contact)]=now()},{mode:0o600,pretty:0})}
 const usesLine=async(a,p)=>p==='kirimdev'||p==='whatsapp'&&!!(await kirimdev.lines())[a];
 async function lastFrom(a,p,c){
  await allowed(a,p);
  if(await usesLine(a,p))return (await kirimdev._state()).recent?.[a+'|'+String(c).replace(/\D/g,'')];
  return (await readStore(recent,{}))[idFor(a,p,c)]}
 // "me" is the person this agent belongs to, on that channel.
 async function mine(a,p,uid=users.agentOwner(a)){
  await users.load?.();
  const pol=await policy(),person=uid==='owner'?pol.owner:personBy(pol,'app',uid)?.person,ids=idsOf(person,p==='kirimdev'?'whatsapp':p);
  if(ids.length!==1)throw fault(a,p,'Link one '+appName(p)+' account for the owner of this agent.','access');
  return ids[0]}
 async function channel(a,{platform:p,to,text,key}){
  await allowed(a,p);
  if(!/^[a-z_]{2,30}$/.test(p)||['api_server','webhook','cron','cli','local','tool','webui'].includes(p)||!to||/[\r\n,;]/.test(to)||!text||text.length>4000)
   throw fault(a,p,'Choose one channel, a recipient and a short message.','value');
  if(to==='me')to=await mine(a,p);
  const line=await usesLine(a,p);
  try{
   if(line){
    if(!/^\+?[\d ()-]+$/.test(to))throw fault(a,p,'Choose a WhatsApp number for this line.','value');
    const receipts=await kirimdev.reply(a,to,text);
    if(!receipts?.length||receipts.some(x=>!x?.id))return {unsure:true};
    return {id:receipts[0].id}}
   const r=await relay.sendAs(a,a,p,text,to,{by:'agent',quiet:true});
   if(r?.unsure||!r?.ok)return {unsure:true};
   // Relay confirms delivery but gives no platform message id. Use the durable run/step key
   // as the local receipt, never as proof of delivery after a lost answer.
   return {id:r.id||r.message_id||key}}
  catch(e){
   if(e instanceof FlowFault)throw e;
   const refusal=['not_live','outside_24h','no_chat','not_tester','bad_input','guard'].includes(e.code);
   if(e.unsure||e.queued||(!refusal&&!e.early&&(line||mayHaveArrived(e)||!neverLeft(e))))return {unsure:true};
   throw e}}
 // One person who decides, on the first channel where this agent can write to them (flows-tell.mjs).
 async function tellOne(a,uid,text,key){
  if(!users.mayUse(users.byId(uid),a))return null;   // an approver whose access was taken away
  for(const p of TELL)try{await channel(a,{platform:p,to:await mine(a,p,uid),text,key});return p}catch{}
  return null}
 // where "tell me" goes when nobody said where
 async function meOn(a,l){
  for(const p of TELL)if(l.some(x=>x.channel&&x.app===p&&x.state==='connected'))try{await mine(a,p);return p}catch{}
  return ''}
 const base=createFlowSteps({call:async(a,b)=>{
  const r=await call(a,b);
  // A down website is the value a monitor checks. The generic bridge treats a top-level
  // {ok:false} as a tool failure, so keep that page inside a value until after the bridge check.
  if(b.server==='web'&&b.tool==='get'&&r.json.ok)return {...r,json:{...r.json,text:'',structured:{page:r.json.structured}}};
  return r},complete,work,script,channel,lastFrom,now});
 async function run(s,ctx){
  const a=ctx.flow.agent;
  await allowed(a,s.app||s.do);
  for(const r of s.do==='look'?s.reads:s.do==='send'&&s.tool?[s]:[]){
   const write=s.do==='send',meta=await metadata(a,r.app,r.tool,ctx.dry);
   if(!write&&!readOnly(r.app,r.tool,r.args,meta))throw fault(a,r.app,'Choose a read-only tool for this lookup.','value');
   if(r.app==='web'&&(r.tool!==(write?'post':'get')||typeof r.args.url!=='string'||refsIn(r.args.url).length||r.args.key!=null&&refsIn(r.args.key).length))
    throw fault(a,r.app,'Use a fixed web address and a fixed saved key name.','value');
   if(r.app==='web'&&r.args.key!=null){
    await unlocked(a,'web','use saved web keys');
    const [x]=ctx.dry?keySites({steps:[s.do==='look'?{...s,reads:[r]}:s]}):[];
    if(x&&!ctx.run?.sites?.includes(x.site))throw fault(a,'web','A test does not take the saved key '+x.key+' to '+x.host+' before the flow is saved with it.','value')}
   if(ctx.dry){
    const {value:args}=fillArgs(r.args,ctx.scope);
    verify(a,r.app,args,meta?.inputSchema??meta?.input_schema??meta?.parameters);
    if(write&&r.app==='web'){
     const v=await web(a,{tool:r.tool,arguments:args,dry:true});
     if(!v.json.ok)throw fault(a,'web',v.json.error,'value')}
    if(write){const e=await reach(a,r);if(e)throw e}}}
  if(ctx.dry&&s.do==='send'&&s.to==='me'){const e=await reach(a,s);if(e)throw e}
  const result=await base.run(s,ctx);
  if(s.do==='look')for(const r of s.reads){if(r.app==='web')result.out[r.as]=result.out[r.as].page;if(r.tool==='google_gmail'&&r.args?.action==='read'&&typeof result.out[r.as]==='string'&&mailParts(ctx.flow,r.as).length)result.out[r.as]=mailOf(result.out[r.as])}
  return result}
 // A mailbox gives its newest 25 at most. For a start that is not enough: after a busy hour, or a day signed out, the others stayed behind, and an old mail
 // that moved up looked like a new one (2 Jan 2027). So the time since the last look is read in pieces that are small enough, the oldest first. Not when the
 // search asks for a mark that somebody can put on an old mail today (a label, a star): there its newest 25 count, as in any other list.
 const MARK=/(?<![-\w])(label:|is:(starred|important)|has:\S*(star|label)|in:(?!inbox|anywhere)\w)/i;
 async function mails(agent,x,since){
  const query=String(x.args.query||'').trim(),out=[],had=new Set(),todo=[[Math.floor(since/1000)-2,null]];let until=since,more=false;
  for(let n=0;todo.length;n++){
   if(n===16){more=true;break}
   const [from,to]=todo.shift(),at=now(),end=to??Math.ceil(at/1000);
   const list=await read(agent,{...x,args:{...x.args,max:25,query:(query?'('+query+') ':'')+'after:'+from+(to?' before:'+to:'')}});
   if(list.more&&end-from>4){const mid=Math.floor((from+end)/2);todo.unshift([from,mid+1],[mid-1,to]);continue}
   for(const m of list.reverse())if(!had.has(m.id)){had.add(m.id);out.push(m)}
   until=to?to*1000:at}
  return Object.assign(out,{until:Math.max(until,since),more})}
 async function read(agent,{app,tool,args,since}){
  if(since&&app==='google'&&tool==='google_gmail'&&args?.action==='search'&&typeof (args.query??'')==='string'&&!MARK.test(args.query||''))return mails(agent,{app,tool,args},since);
  const s={do:'look',reads:[{app,tool,args,expect:'any',as:'list'}]};
  const {out:{list}}=await run(s,{flow:{agent},scope:{}});let rows=list;
  if(tool==='google_gmail'&&typeof list==='string')rows=gmail(list);
  if(!Array.isArray(rows))rows=rows?.rows??rows?.items??rows?.results??rows?.records??rows?.values??rows?.messages??rows?.data??rows?.body;
  if(!Array.isArray(rows))throw fault(agent,app,appName(app)+' did not return a complete list.','value');
  return rows}
 // Does the app answer this agent now? A list of connections can be an hour old, and a send is not tried out. A sheet is opened by its name, a tool server by
 // asking what it can do, and nothing is changed there. -> null, or the fault a run would meet.
 const asked=new Map();
 async function reach(a,s){
  const sheet=s.app==='google'&&s.tool==='google_sheets'&&typeof s.args?.spreadsheet==='string'&&!refsIn(s.args.spreadsheet).length&&s.args.action!=='create'&&s.args.spreadsheet;
  if(s.to==='me')try{await allowed(a,s.app);await mine(a,s.app);return null}catch(e){return e instanceof FlowFault?e:null}
  if(!s.tool||s.app==='web'||s.app==='google'&&!sheet)return null;
  const tab=sheet&&typeof s.args.range==='string'&&s.args.range.includes('!')?s.args.range.split('!')[0].replace(/^'|'$/g,'').replace(/''/g,"'"):'';
  // the columns that one row is found by and changed in (update_row) have to be there as well
  const cols=sheet&&s.args.action==='update_row'?Object.keys({...s.args.match,...s.args.set}):[];
  const k=JSON.stringify([a,s.app,sheet,tab,cols]),was=asked.get(k);if(was?.until>now())return was.value;
  const value=(async()=>{try{
   await allowed(a,s.app);
   if(sheet){const {out:{x}}=await base.run({do:'look',reads:[{app:'google',tool:'google_sheets',args:{action:'list_sheets',spreadsheet:sheet,...(typeof s.args.account==='string'?{account:s.args.account}:{})},expect:'any',as:'x'}]},{flow:{agent:a},scope:{}});
    if(tab&&typeof x==='string'&&/^- /m.test(x)&&!x.split('\n').some(l=>l.startsWith('- '+tab+' · ')))return fault(a,'google','Google Sheets has no tab “'+tab.slice(0,60)+'” in this sheet.','missing');
    if(!cols.length)return null;
    const {out:{rows}}=await base.run({do:'look',reads:[{app:'google',tool:'google_sheets',args:{action:'read',spreadsheet:sheet,range:s.args.range,...(typeof s.args.account==='string'?{account:s.args.account}:{})},expect:'any',as:'rows'}]},{flow:{agent:a},scope:{}});
    const head=(Array.isArray(rows)?[].concat(rows[0]??[]):[]).map(h=>String(h).trim().toLowerCase()),gone=cols.find(c=>!head.includes(c.trim().toLowerCase()));
    return gone?fault(a,'google','Google Sheets has no column “'+gone.slice(0,60)+'” in this tab.','missing'):null}
   const r=await bridge.call(a,{op:'list',server:s.app}),e=r.json?.servers?.[s.app]?.error;
   return e?problem({agent:a,app:s.app},{status:502,bridge:true,message:e}):null}catch(e){return e}})().then(e=>e instanceof FlowFault&&['signin','access','off','missing'].includes(e.reason)?e:null);
  asked.set(k,{until:now()+20000,value});if(asked.size>300)asked.delete(asked.keys().next().value);
  return value}
 const toolsOf=async(a,app)=>{try{return app==='google'?googleTools?.TOOLS:bridge?._pool?.get(a+'|'+app)?.tools??await schemas(a,app)}catch{return null}};
 const inspect=(agent,flow,before)=>toolFaults(agent,flow,{before,readOnly,name:appName,toolsOf});
 const fieldsOf=(agent,apps)=>toolFields(agent,apps,toolsOf);
 return {call,complete,work,script,channel,lastFrom,remember,read,reach,tellOne,meOn,mine,inspect,fieldsOf,steps:{run,probe:base.probe}}}

// The store masks every argument named key. Save only the reference to a workspace credential,
// never its value. Restore the documented spelling for the editor and the tool.
function keyNames(flow,save){
 if(!flow)return flow;
 const f=structuredClone(flow);
 for(const r of [...f.starts,...[...walk(f.steps)].flatMap(({step:s})=>s.do==='look'?s.reads:[s])]){
  if(r.app!=='web'||!r.args)continue;
  const args=r.args;
  if(save){
   if(Object.hasOwn(args,'credentialName')||args.key!=null&&(typeof args.key!=='string'||! /^[A-Z][A-Z0-9_]{1,60}$/.test(args.key)))
    throw Object.assign(Error('Use the name of a saved web key.'),{status:400});
   if(args.key){args.credentialName=args.key;delete args.key}}
  else if(args.credentialName){args.key=args.credentialName;delete args.credentialName}}
 return f}
const unpack=r=>r&&({...r,draft:keyNames(r.draft,false),live:keyNames(r.live,false),...(r.before?{before:keyNames(r.before,false)}:{})});
export function createFlows({DATA,HERMES_HOME,live,users,lockedAgent,questions,issues,agentName,agentOps,googleTools,kirimdev,relay,secretAccess,connections,connectors,
 agentAccess,channelList,listAgents,send,readBody,origin=()=>'',tz,now=Date.now,log=console.warn,wireOptions={}}){
 const files=createFlowFiles({DATA,now,ask:async(a,spreadsheet)=>{const r=await wire.call(a,{server:'google',tool:'google_sheets',arguments:{action:'list_sheets',spreadsheet}});return r.json?.ok&&!r.json.isError?String(r.json.text||''):''}});
 const names={agent:agentName,app:appName,file:files.name},events=[...EVENT_IDS,'message.in'];
 const paused=()=>!live||existsSync(path.join(HERMES_HOME,'ESTOP'));
 const locked=async a=>{
  await users.load();
  const st=JSON.parse(await readFile(path.join(DATA,'agent-setup.json'),'utf8'));
  if(!st||typeof st!=='object'||Array.isArray(st))return true;
  return lockedAgent(a,st)};
 // Work in a flow is like a schedule: who may set one for another agent (editor, agent-access.mjs) may also give it a step.
 const mayUse=async a=>{const out=[a];if(agentAccess&&!await locked(a).catch(()=>true))for(const b of await listAgents())if(b!==a&&own(b)&&rank(await agentAccess.levelOn(a,b).catch(()=>'none'))>=rank('editor'))out.push(b);return out};
 const wire=createFlowWire({locked,...wireOptions,DATA,HERMES_HOME,live,paused,bridge:agentOps.tools,googleTools,relay,kirimdev,users,policy:()=>issues.policy(),secretAccess,now});
 const db=createFlowStore({DATA,now,log}),warn=()=>log('A flow could not be updated.');
 const engineFile=path.join(HERMES_HOME,'aqeelos-flows.json');
 let enabled=false,broken=false,subscriptions=[],pending=Promise.resolve(),holding={},careful={},written='{}',ready=Promise.resolve();
 const active=()=>enabled&&!paused();
 // Check the actual draft inside the same queue as chat edits. A version number alone does
 // not change when an agent changes a draft while a person is saving it.
 let edits=Promise.resolve();
 function record(fn,id,o){
  const op=edits.then(async()=>{
   if(o&&Object.hasOwn(o,'expected')){
    const prev=unpack(await db.get(id));
    if(!prev||prev.removed||prev.version===o.base&&!sameSettings(prev.draft,o.expected))
     throw Object.assign(Error('The draft changed. Read it again.'),{status:409})}
   const r=unpack(await fn());
   if(live){
    await refresh();
    if(r.removed)await enqueue(tidy).catch(()=>{})}
   return r});
  edits=op.catch(()=>{});return op}
 // A fault that the new version put right is gone from the bell as well.
 const causesOf=r=>[r?.trouble,...r?.trouble?.others||[]].filter(Boolean).map(x=>x.cause);
 async function publish(id,o){
  const was=await store.get(id);if(was?.on&&was.draft)await starts.look(was,was.draft).catch(warn);
  const before=causesOf(was),r=await record(()=>db.publish(id,o),id,o),left=causesOf(r);
  for(const cause of before)if(!left.includes(cause))void trouble.close(cause);
  return r}
 const store={...db,get:async id=>unpack(await db.get(id)),list:async o=>(await db.list(o)).map(unpack),flowAt:async(...args)=>keyNames(await db.flowAt(...args),false),
  create:o=>record(()=>db.create({...o,flow:keyNames(o.flow,true)})),setDraft:(id,f,o)=>record(()=>db.setDraft(id,keyNames(f,true),o),id,o),
  publish:(...x)=>publish(...x).then(look),setOn:(id,on,o)=>record(()=>db.setOn(id,on,o),id,o).then(look),
  discard:(id,o)=>record(()=>db.discard(id,o),id,o),remove:(id,o)=>record(()=>db.remove(id,o),id,o)};
 const look=async r=>{if(r.on)await starts.look(r).catch(warn);return r};
 async function refresh(){
  const rows=await store.list();
  subscriptions=rows.filter(r=>r.on).flatMap(r=>r.live.starts.filter(s=>s.on==='event').map(s=>({...s,agent:r.agent})));
  enabled=!!rows.length||(await store.openRuns()).length>0;
  // Which agent waits on which channel until its flow has decided. The plugin in the engine reads this small file for each message,
  // so an agent without such a flow never waits for anything. Under "!agent": the channels where no doubt is the agent's (flows-turn.mjs),
  // so the plugin keeps such a message also while aqeelOS itself is away.
  // Under "~agent": where a flow hears what is written, whoever answers.
  const on={},kept={},hears={},add=(o,a,l)=>{for(const p of l)if(!(o[a]??=[]).includes(p))o[a].push(p)};
  for(const r of rows)if(r.on&&!r.removed){add(on,r.agent,waitsFor(r.live));add(kept,'!'+r.agent,carefulFor(r.live));
   add(hears,'~'+r.agent,r.live.starts.filter(s=>s.on==='event'&&s.event==='message.in').map(s=>s.platform?.toLowerCase()||'*'))}
  holding=on;careful=kept;const text=JSON.stringify({...on,...kept,...hears});
  if(text!==written||text==='{}'&&existsSync(engineFile)){await atomicWrite(engineFile,text,{mode:0o644});written=text}}
 const waits=(a,p,of=holding)=>!!of[a]?.some(x=>x==='*'||x===p);
 function channels(a){return active()?[...new Set(subscriptions.filter(s=>s.agent===a&&s.event==='message.in').map(s=>s.platform?.toLowerCase()||'*'))]:[]}
 async function watched(jobs){
  if(!active())return jobs;
  for(const s of subscriptions)if(s.event==='schedule.finished'&&s.after){
   const list=jobs[s.agent]??=[];if(!list.includes(s.after))list.push(s.after)}
  return jobs}

 // Questions are pointers to the protected panel. A question seen through a shared bell must not
 // contain customer data. The decision itself always goes through the version's access check.
 const issueKey=(flow,key)=>'flow|'+flow+'|'+key;
 function enqueue(fn){const p=pending.then(fn);pending=p.catch(warn);return p}
 async function need(flow,key,title,again=false){
  const r=await store.get(flow);if(!r||r.removed||!live)return;
  const issue=issueKey(flow,key);
  if(!again&&await questions.byIssue(issue))return;
  await questions.file({kind:'app',agent:r.agent,issue},{question:fullTitle(r)+': '+title,allowOther:false,options:[
   {label:'Open Flow',go:'/automations/flows/'+flow,effect:'See the step and decide what to do.',recommended:true},
   {label:'Later',effect:'Leave the flow as it is.'}]})}
 const fullTitle=r=>typeof r.name==='string'?r.name:'A flow';
 const retire=async issue=>{if(await questions.byIssue(issue))await questions.retire({kind:'app',issue})};
 const keyOf=x=>x.step?.startsWith('s')?x.step+'|'+x.cause:x.cause;
 const trouble={open:x=>{if(x.agent)apps.forget(x.agent);// The bell is seen by more people than the flow. What an app or a script said can hold a customer's words, so only the reason goes there.
  return enqueue(async()=>need(x.flow,keyOf(x),sayFault(x.reason==='row'?{...x,error:''}:x,{names,flow:(await store.get(x.flow))?.live}).title))},
  close:(cause,flow,step)=>enqueue(async()=>{
   if(flow)return retire(issueKey(flow,step+'|'+cause));
   for(const r of await store.list())if(![r.trouble,...r.trouble?.others||[]].some(x=>x?.cause===cause))await retire(issueKey(r.id,cause))})};
 const notify=x=>enqueue(async()=>{
  if(x.kind==='ask'||x.kind==='remind')await need(x.flow,x.run,'A reply needs your answer',x.kind==='remind');
  if(x.kind==='unsure')await need(x.flow,x.run,'Check whether the message arrived');
  if(x.kind==='limit'){
   const r=await store.get(x.flow);
   if(r?.live)await need(x.flow,'limit|'+localParts(now(),r.live.tz).day+'|'+(x.step?'tokens':'starts'),!x.step&&carefulFor(r.live).length?'It reached its limit for today. Who writes now waits until tomorrow, or until you raise the limit':x.text)}});
 const runner=createFlowRunner({store,steps:wire.steps,now,notify,trouble,paused,log});
 const starts=createFlowStarts({DATA,store,runner,read:wire.read,trouble,now,log,enabled:active,origin:()=>String(origin())});
 const apps=createFlowApps({names,now,homeOf:wireOptions?.homeOf||homeOf,readConfig:wireOptions?.config||readConfig,rows:()=>live?connections.list():[],channels:()=>live?channelList():[],catalog:()=>live?connectors.plan():[],called:async(id,sid)=>!!await starts.sample(id,sid)});
 const tell=createFlowTell({DATA,questions,store,reach:wire.tellOne,origin,now,hour:tz=>localParts(now(),tz).hour});
 const wake=()=>{if(active())runner.tick().catch(warn)};
 const actions={...runner};
 for(const name of ['answer','stop','again','start'])actions[name]=async(...args)=>{
  if(paused())throw Object.assign(Error('Flows are switched off here.'),{status:403});
  const r=await runner[name](...args);
  if(name!=='start')await enqueue(()=>retire(issueKey(args[0],args[1]))).catch(()=>{});
  wake();return r};
 actions.test=async(...args)=>{
  if(paused())throw Object.assign(Error('Flows are switched off here.'),{status:403});
  return runner.test(...args)};
 // What a flow asks of an app, and of what starts it: both are known before it runs, so a step that cannot work never gets on the screen.
 const inspect=async(a,flow,before)=>{const l=await wire.inspect(a,flow,before);
  return l.length?l:startFaults(flow,{before,givesOf:async s=>startGives(s,live&&!paused()?await starts.known(a,flow.id,s):{})})};
 const payers=paidAgents(path.join(DATA,'payments.jsonl'),{now});
 const {level,edits:mayChange,lacks}=createFlowRights(users),rights=(u,a)=>own(a)?level(u,a):'none';
 const say=createFlowSay({edits:mayChange,lacks,store,payers,runner:actions,apps,starts,names,events,now,tz,log,inspect,rehearse:(...x)=>routes.rehearse(...x),fieldsOf:wire.fieldsOf,meOn:wire.meOn,mayUse});
 const chatOf=(u,r)=>{
  if(!r.chat||typeof r.chat!=='string')return null;
  if(r.chat.startsWith('code:'))return ['owner','edit'].includes(rights(u,r.agent))?r.chat:null;
  const x=users.readable(u);return (x.rest?!x.not.includes(r.chat):x.mine.includes(r.chat))?r.chat:null};
 // yesterday's messages to an agent, for somebody who may read all its chats
 const past=async(u,a,platform='whatsapp')=>{const x=users.readable(u);return !live||!x.rest||rights(u,a)!=='owner'?[]:pastMessages(path.join((wireOptions?.homeOf||homeOf)(a),'state.db'),{platform,not:x.not,me:await wire.mine(a,platform).catch(()=>''),now:now()})};
 const routes=createFlowRoutes({lacks,store,past,payers,runner:actions,starts,apps,names,events,inspect,reach:wire.reach,mine:(a,p)=>wire.mine(a,p).catch(()=>''),learn:files.learn,rights,chatOf,twice:a=>deaf.has(a),waiting:r=>turns.waiting(r),give:r=>turns.give(r),picture:(a,name)=>channelPicture((wireOptions?.homeOf||homeOf)(a),name),people:users.people,agents:listAgents,readBody,send,now,log,live});
 async function event(a,ev,took,turn,missed){
  await ready;
  if(!active()||!subscriptions.some(s=>s.agent===a&&s.event===ev?.type))return false;
  const miss=(rec,why)=>{missed?.(rec,why);if(rec&&why==='fault'&&!shut.has(rec.id))enqueue(()=>need(rec.id,'shut','It could not start, so '+(carefulFor(rec.live).length?'people wait for an answer':'it missed a message')));if(rec&&why==='fault')shut.set(rec.id,now())};
  try{return await starts.event(a,ev.type==='message.in'&&ev.data?{...ev,data:kindOf(ev.data)}:ev,took,turn,miss)}catch{warn();miss(null,'fault');return false}}
 const shut=new Map();   // flows that could not start a moment ago: a full disk, a file that cannot be read
 async function message(a,data,took,busy=false,missed){
  await ready;const p=data?.platform;
  if(!own(a)||!['id','chat','contact','platform'].every(k=>typeof data?.[k]==='string'&&data[k].trim()&&data[k].length<=240)||!/^([a-z][a-z0-9_-]{0,30})$/.test(p)||!channels(a).some(x=>x==='*'||x===p))return false;
  if(!subscriptions.some(s=>s.agent===a&&s.event==='message.in'&&(!s.platform||s.platform.toLowerCase()===p)&&(!s.chat||s.chat===data.chat)))return false;
  await wire.remember(a,data).catch(warn);
  // The engine told us and did not wait, though a flow answers here: then the agent answers, and the flow does only the rest of its work. Not
  // for a command or in a busy moment, that engine cannot wait at all (it is an old one), and the panel says so.
  const alone=!took&&waits(a,p)&&!data.group;
  if(alone&&!busy&&!data.text?.startsWith('/'))deaf.add(a);
  return event(a,{type:'message.in',data},took,alone?'agent':'',missed)}
 // A message that the engine only tells us about. One that could not be written down is told again.
 async function hear(a,data,busy){
  await ready;
  if(broken)throw Error('Flows cannot be read.');
  let fault=false;const taken=await message(a,data,null,busy,(_,why)=>{fault||=why==='fault'});
  if(fault)throw Error('A flow could not start.');return taken}
 // Who answers this message, the flow or the agent. Asked by the engine, which holds the message meanwhile (engine/aqeelos-live).
 const deaf=new Set(),turns=createFlowTurn({store,runner,clock:now,...wireOptions.turn,
  alone:r=>enqueue(()=>need(r.flow,'nobody|'+r.id,'A message has no answer yet'))});
 const idsOf=async a=>(await store.list({agent:a})).filter(r=>!r.removed&&r.live).map(r=>r.id);
 async function turn(a,data,{again=false}={}){
  await ready;deaf.delete(a);
  if(!live||typeof data?.contact!=='string')return 'agent';
  const p=String(data.platform||'').toLowerCase(),care=!data.group&&waits('!'+a,p,careful);
  try{
   // Kept by the engine since we last spoke: how does it stand? One that never arrived here (we were away, or its flow could not start) starts it now.
   if(again){const v=await turns.later(await idsOf(a),data);if(v&&(v!=='agent'||!care||!active()))return v;if(paused())return 'held'}
   if(!active())return care?'held':'agent';
   // A flow that asks you first and cannot start today, or at all, is no reason for the agent to answer unseen.
   let shy=false;const v=await turns.decide(data.contact,took=>message(a,data,took,false,rec=>{shy||=asksFirst(rec,a,p)}),data.id);
   return v==='agent'&&shy?'held':v}
  catch(e){if(care){warn();return 'held'}throw e}}
 const asksFirst=(rec,a,p)=>rec?carefulFor(rec.live).some(x=>x==='*'||x===p):waits('!'+a,p,careful);
 // The same for a WhatsApp line that aqeelOS answers itself (kirimdev.mjs).
 // said: what was written, {id, text, chat, name} each. Where a flow asks first, one that no flow has heard of yet is told to it now.
 async function lineTurn(a,contact,since,last=false,messages,said=[]){
  await ready;
  if(!live||!waits(a,'whatsapp'))return 'agent';
  const care=waits('!'+a,'whatsapp',careful);
  if(!active())return care?'held':'agent';
  try{
   let shy=false;if(care)for(const m of said)if(m.id)await event(a,{type:'message.in',data:{platform:'whatsapp',contact,kind:m.text?.trim()?'text':'file',...m}},null,'',rec=>{shy||=asksFirst(rec,a,'whatsapp')});
   const v=await turns.peek(await idsOf(a),{contact,since,last,messages});
   return shy&&(v==='agent'||Array.isArray(v))?'held':v}
  catch(e){if(care)return 'held';throw e}}
 kirimdev.askFlows?.(lineTurn);
 async function tidy(){
  const open=(await questions.list()).filter(x=>x.state==='open'&&x.kind==='app'&&x.issue?.startsWith('flow|'));
  for(const q of open){
   const [,id,key,day]=q.issue.split('|'),r=await store.get(id);
   if(!r||r.removed||key==='limit'&&(!r.live||day!==localParts(now(),r.live.tz).day)){await retire(q.issue);continue}
   if(/^s\d+$/.test(key)&&(!r.on||!r.live.starts.some(s=>s.id===key&&s.on==='rows')))await retire(q.issue);
   if(key==='shut'&&!(shut.get(id)>now()-6e5)){shut.delete(id);await retire(q.issue);continue}
   if(key==='nobody'){const run=await store.getRun(id,day);if(!run||run.trimmed||run.at<now()-864e5)await retire(q.issue)}
   if(key.startsWith('run_')){
    const run=await store.getRun(id,key);
    if(run?.trimmed||!['asked','unsure'].includes(run?.state))await retire(q.issue)}}}
 // An app is back the moment somebody signed in again: what waited for it goes on now, not at its next try.
 const seen=new Map();
 async function back(){
  const waits=new Map();
  for(const r of await store.list()){
   if(!r.on||r.removed)continue;
   for(const x of [r.trouble,...r.trouble?.others||[],...starts.problems(r)])if(x?.app&&['signin','access','off'].includes(x.reason))waits.set(x.cause,{...x,agent:x.agent||r.agent})}
  for(const k of seen.keys())if(!waits.has(k))seen.delete(k);
  for(const [cause,x] of waits){
   const rows=(await apps.list(x.agent,4000)).filter(a=>a.app.toLowerCase()===x.app.toLowerCase()).map(a=>a.state),was=seen.get(cause);
   seen.set(cause,rows);
   if(was&&rows.some((s,i)=>s==='connected'&&was[i]&&was[i]!=='connected')){starts.release(cause);await runner.release(cause)}}}
 let tidying=false;
 async function upkeep(){
  if(tidying)return;
  tidying=true;
  try{await back();await turns.tick();await enqueue(tidy);if(live)await tell.tick();if(!subscriptions.length&&!(await store.list()).length&&!(await store.openRuns()).length)enabled=false}
  finally{tidying=false}}
 async function tick(){
  if(broken&&!paused())await resume().catch(warn);
  if(!active())return;
  try{await Promise.all([starts.tick(),runner.tick(),upkeep()])}catch{warn()}}
 async function resume(){
  // Switched off as a whole (FLOWS=0): the engine has to stop waiting for flows, or a careful one would keep its messages for a day.
  if(!live){if(existsSync(engineFile))await atomicWrite(engineFile,'{}',{mode:0o644});return}
  if(!existsSync(path.join(DATA,'flows','flows.json')))return;
  // The flows cannot be read: what the engine was told last still says where nobody may answer unseen. Looked at again with each tick.
  // A message that comes in the middle of this waits for it, or a restart would be the moment in which the agent answers unseen.
  const before=broken;let read;broken=true;ready=new Promise(r=>{read=r});
  try{await refresh();broken=false}catch(e){if(!before){holding=careful=JSON.parse(await readFile(engineFile,'utf8').catch(()=>'{}'));written=''}throw e}finally{read()}
  if(!enabled)return;
  await turns.resume().catch(warn);
  for(const r of await store.list()){
   for(const x of [r.trouble,...r.trouble?.others||[]])if(x)await trouble.open(x);
   for(const x of await store.runs(r.id,{state:'unsure',limit:50}))if(!x.trimmed)await need(r.id,x.id,'Check whether the message arrived')}
  for(const r of await store.openRuns())if(r.state==='asked')await need(r.flow,r.id,'A reply needs your answer');
  await tick()}
 return {say,routes,tick,resume,channels,message,hear,turn,lineTurn,event,watched,hook:starts.hook}}
