// Shared channels: one agent owns (and receives on) a WhatsApp/Telegram connection; agents you allow can SEND
// through it. A message is relayed by the owner agent with a one-off "no agent" job: a tiny script prints the
// text, the engine delivers it to the chosen chat, then the job and script are removed. No AI runs, no tokens.
import {readStore,writeStore} from './store.mjs';
import {readFile,writeFile,mkdir,rename,rm,readdir} from 'node:fs/promises';
import {randomBytes,createHmac,timingSafeEqual} from 'node:crypto';
import path from 'node:path';
import {LIVE_APP} from './agentops.mjs';
import {neverLeft,mayHaveArrived,UNSURE} from './send-once.mjs';

export function createRelay({DATA,DASH,TOKEN,HERMES_HOME,SECRET,listAgents,links,platformsOf,nameOf,ownerName,ownerAgent=()=>false,unsure=async()=>{},retryMs=2*60e3,sendRetryMs=20e3,kept=null,listWait={known:2e3,first:8e3}}){
 // the owner's own chat on the main agent's channel (its home channel), for alerts "to you"
 const homeChat=async p=>{const t=await readFile(path.join(HERMES_HOME,'.env'),'utf8').catch(()=>'');return ((new RegExp('^'+p.toUpperCase()+'_HOME_CHANNEL=["\']?([^"\'\\n]+)','m')).exec(t)||[])[1]||null};
 const FILE=path.join(DATA,'channel-shares.json');let db=null;
 const load=async()=>{if(db)return db;db=await readStore(FILE);db.shares||={};db.jobs||={};db.seen||={};db.sending||={};db.fails||={};return db};
 const save=async()=>{await mkdir(DATA,{recursive:true});await writeStore(FILE,JSON.stringify(db,null,1))};
 const homeOf=a=>a==='default'?HERMES_HOME:path.join(HERMES_HOME,'profiles',a);
 const api=(p,o={})=>fetch(DASH+'/api'+p,{signal:AbortSignal.timeout(o.timeout||60000),...o,headers:{'x-hermes-session-token':TOKEN,'content-type':'application/json'}}).then(async r=>{const j=await r.json().catch(()=>({}));if(!r.ok)throw new Error(j.detail||j.error||('HTTP '+r.status));return j});
 const q=a=>'?profile='+encodeURIComponent(a);const sleep=ms=>new Promise(r=>setTimeout(r,ms));
 const key=(owner,platform)=>owner+'|'+platform;
 // the platform said "not now" itself: the message was not taken
 const LATER=/temporarily|too many requests|retry after|flood control/i;

 // people the owner agent may message on that platform: the ones approved under Pairing
 async function recipients(owner,platform){try{const p=await api('/pairing'+q(owner));return (p.approved||[]).filter(x=>x.platform===platform).map(x=>({id:String(x.user_id),name:x.user_name||String(x.user_id)}))}catch{return []}}

 let sending=0;   // relays on their way (counted by /healthz, so a deploy waits for them)
 // CH-8 (19 Nov 2026): Telegram sends to the owner and the team still timed out now and then after Telegram left the VPN (5e8a0ce): three
 // since 18 Nov, each a notice that was simply lost ("issues: could not reach …: Telegram send failed: Timed out"). A send that surely never
 // left is tried once more after 20 s; a refused one (no such chat, nothing to send) is not. Nor is one that may have arrived (27 Dec 2026:
 // "Timed out" and "did not confirm in time" were repeated 20 times in six weeks, each possibly a second copy): the caller is told so (send-once.mjs).
 // A message that went out is kept in the chat it went to (team-post.mjs kept), so the agent knows what an answer there is about. Not awaited, never fails the send.
 // the error a caller sees; one that may have arrived says so, and a person is told (unsure), since nobody tries it again
 const lost=(o,e)=>{if(e.early||LATER.test(e.message)||!mayHaveArrived(e))return e;if(!o.quiet)Promise.resolve().then(()=>unsure(o)).catch(()=>{});return Object.assign(Error(e.message.replace(/[.\s]*$/,'')+'. '+UNSURE),{unsure:true})};
 async function send(o){sending++;try{let r;try{r=await sendNow(o)}catch(e){if(!neverLeft(e)&&!LATER.test(e.message)&&!(e.early&&mayHaveArrived(e)))throw lost(o,e);console.warn('relay: '+e.message+'; trying once more');await sleep(sendRetryMs);r=await sendNow(o).catch(x=>{throw lost(o,x)})}
  if(kept)Promise.resolve().then(()=>kept(o)).catch(e=>console.warn('relay: not kept in the chat:',e.message));return r}finally{sending--}}
 async function sendNow({owner,platform,chat,text,from}){
  if(!/^[a-z_]{2,30}$/.test(platform))throw new Error('Unknown channel');
  const body=(from&&from!==owner?'['+from+'] ':'')+String(text||'').slice(0,4000);if(!String(text||'').trim())throw new Error('Nothing to send');
  const name='aqeelos-relay-'+randomBytes(5).toString('hex')+'.py';const dir=path.join(homeOf(owner),'scripts');await mkdir(dir,{recursive:true});
  await writeFile(path.join(dir,name),'print('+JSON.stringify(body)+')\n',{mode:0o600});
  // early: the message cannot have left yet, the engine had not been told to send it
  let job;try{const r=await api('/cron/jobs'+q(owner),{method:'POST',body:JSON.stringify({name:'aqeelOS relay',schedule:'0 3 1 1 *',no_agent:true,script:name,deliver:platform+':'+chat})}).catch(e=>{throw Object.assign(e,{early:true})});job=r.job||r;
   if(!job?.id)throw new Error('The engine did not accept the relay job');
   const before=job.last_run_at||null;await api('/cron/jobs/'+job.id+'/trigger'+q(owner),{method:'POST',body:'{}'});
   for(let i=0;i<40;i++){await sleep(1500);const l=await api('/cron/jobs'+q(owner)).catch(()=>[]);const j=(Array.isArray(l)?l:l.jobs||[]).find(x=>x.id===job.id);
    if(j&&j.last_run_at&&j.last_run_at!==before){if(j.last_status&&j.last_status!=='ok')throw new Error('Not sent: '+(j.last_error||j.last_delivery_error||j.last_status));if(j.last_delivery_error)throw new Error('Not delivered: '+j.last_delivery_error);return {ok:true}}}
   throw new Error('The channel did not confirm in time')}
  finally{if(!job?.id){const l=await api('/cron/jobs'+q(owner)).catch(()=>[]);job=(Array.isArray(l)?l:l.jobs||[]).find(x=>x.script===name)}   // made, though its answer was lost
   if(job?.id)await api('/cron/jobs/'+job.id+q(owner),{method:'DELETE'}).catch(()=>{});await rm(path.join(dir,name),{force:true})}}

 /* settings: for each owner|platform, which agents may send and who receives by default */
 async function shares(){await load();return db.shares}
 async function setShare(owner,platform,b){await load();const k=key(owner,platform);const agents=await listAgents();
  db.shares[k]={senders:(Array.isArray(b.senders)?b.senders:[]).filter(a=>agents.includes(a)&&a!==owner),chat:String(b.chat||'').slice(0,80)};if(!db.shares[k].senders.length&&!db.shares[k].chat)delete db.shares[k];await save();return db.shares[k]||null}
 // a channel moved to another agent: who may send through it, and schedules relayed through it, go along with it
 async function moveOwner(from,to,platform){await load();const a=key(from,platform),b=key(to,platform);let ch=false;
  if(db.shares[a]){const v=db.shares[a];delete db.shares[a];v.senders=v.senders.filter(x=>x!==to);if(v.senders.length||v.chat)db.shares[b]=v;ch=true}   // the new owner sends on its own channel anyway
  for(const t of Object.values(db.jobs))if(t.owner===from&&t.platform===platform){t.owner=to;ch=true}
  if(ch)await save();return ch}
 /* every channel an agent can message the person on, each with a short ID it can be told to use:
    its own (whatsapp), its extra connections (whatsapp-2, or the name you gave it: shop-whatsapp),
    and other agents' channels shared with it (whatsapp@ads-manager) */
 const PRETTY={whatsapp:'WhatsApp',telegram:'Telegram',discord:'Discord',slack:'Slack',signal:'Signal',email:'Email',sms:'SMS',matrix:'Matrix',mattermost:'Mattermost',homeassistant:'Home Assistant',dingtalk:'DingTalk',feishu:'Feishu',wecom:'WeCom',weixin:'WeChat',line:'LINE'};
 const nice=p=>PRETTY[p]||p.charAt(0).toUpperCase()+p.slice(1).replace(/_/g,' ');
 const slug=v=>String(v||'').toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-+|-+$/g,'');
 const NOT=new Set(['api_server','webhook']);
 // which channels each agent had connected last time: names only, kept on disk, so an app that just started knows them
 const SEEN=path.join(DATA,'relay-channels.json');let seen=null;const lastSeen=()=>seen||=readStore(SEEN,{},{replace:true}).catch(()=>({}));
 const remember=async(a,ids)=>{const s=await lastSeen();if(JSON.stringify(s[a])===JSON.stringify(ids))return;s[a]=ids;await writeStore(SEEN,JSON.stringify(s,null,1))};
 // the engine's answer now; null when it gave none
 const ask=a=>Promise.resolve().then(()=>platformsOf(a)).then(r=>{const ids=(r.platforms||r||[]).filter(p=>!NOT.has(p.id)&&p.configured&&p.enabled).map(p=>p.id);remember(a,ids).catch(()=>{});return ids}).catch(()=>null);
 const connected=async a=>await ask(a)||[];
 // 28 Dec 2026: a tool list waits a little, never for as long as the engine needs. Right after a restart the engine took 5 to 18 s for the main
 // agent's channels, and every agent's tool list needs those (the owner is reached through them), so the live test gave up at 15 s and undid
 // two good deploys. After listWait.known (listWait.first for an agent never asked before) the list says what was connected last time, and the
 // answer still on its way is there for the next one. Sending waits for the real answer: never to a channel that is gone.
 const soon=t0=>async a=>{const last=(await lastSeen())[a];let t;const cut=new Promise(r=>{t=setTimeout(r,Math.max(0,t0+(last?listWait.known:listWait.first)-Date.now()),null)});
  const now=await Promise.race([ask(a),cut]);clearTimeout(t);return now||last||null};
 async function channelsFor(agent,connectedTo=connected){await load();const out=[],connected=async a=>await connectedTo(a)||[];
  for(const p of await connected(agent))out.push({id:p,owner:agent,platform:p,name:nice(p)+' (main)'});
  for(const l of (await links?.list(agent))||[])if((await connected(l.name)).includes(l.platform))out.push({id:slug(l.label)||l.platform+'-'+l.n,owner:l.name,platform:l.platform,name:l.label||nice(l.platform)+' '+l.n});
  for(const [k,v] of Object.entries(db.shares)){const [owner,platform]=k.split('|');if(v.senders.includes(agent)&&!out.some(c=>c.owner===owner&&c.platform===platform))out.push({id:platform+'@'+owner,owner,platform,chat:v.chat,name:nice(platform)+' via '+(nameOf?nameOf(owner):owner)})}
  // alerts for you always have a way out: every agent may reach you through the main agent's own channels (to you,
  // the person approved there), even when its own channel only talks to someone else (Husband Mode on WhatsApp)
  if(agent!=='default'&&!agent.startsWith('default--')&&ownerAgent(agent))for(const p of await connected('default'))if(!out.some(c=>c.owner==='default'&&c.platform===p))out.push({id:p+'@you',owner:'default',platform:p,toYou:true,name:nice(p)+' to '+(ownerName?.()||'you')+', the owner of aqeelOS (via '+(nameOf?nameOf('default'):'the main agent')+')'});
  return out}
 // an agent sends through a shared channel
 async function sendAs(from,owner,platform,text,chat,{person=false,toYou=false,by='',quiet=false}={}){await load();const s=db.shares[key(owner,platform)];
  const you=toYou&&owner==='default'&&!person&&ownerAgent(from);if(you&&!chat)chat=await homeChat(platform);
  if(from!==owner&&!owner.startsWith(from+'--')&&!(s&&s.senders.includes(from))&&!you)throw new Error(from+' may not send through '+owner+"'s "+platform+'.');
  if(person&&chat&&!(await recipients(owner,platform)).some(r=>r.id===String(chat)))throw new Error('You can only send to people approved on that channel.');
  const to=chat||s?.chat||(await recipients(owner,platform))[0]?.id;if(!to)throw new Error('Nobody to send to yet: approve someone on that channel first.');
  return send({owner,platform,chat:to,text,from,by,...(quiet?{quiet}:{})})}

 /* schedules that deliver through a shared channel: their results are relayed after each run */
 async function setJobRelay(agent,jobId,target){await load();const k=agent+'|'+jobId;if(target){db.jobs[k]={...target,since:db.jobs[k]?.since||new Date().toISOString()}}else{delete db.jobs[k];delete db.seen[k]}await save()}
 const ts=v=>v==null?0:typeof v==='number'?(v<1e12?v*1000:v):(Date.parse(v)||0);
 async function jobRelays(){await load();return db.jobs}
 // A result is marked as seen only once it went out (before, it was marked first: a channel that was down for a minute, or a restart in the middle of the send, lost the report for ever).
 // A refusal (the provider was down, the engine said "not delivered") is tried again after 2, 4, 6... minutes, five times at most and for two hours at most. A send that was cut off by a
 // restart, or that was not confirmed in time, may have arrived: it is not repeated (a customer must never get a message twice).
 const NO_RETRY=/did not confirm|may not send|Nobody to send|Unknown channel|Nothing to send|only send to people approved/i,MAX_FAILS=5,RETRY_FOR=2*3600e3;
 async function tick(){await load();for(const [k,t] of Object.entries(db.jobs)){const [agent,jobId]=k.split('|');try{
   if(!(await listAgents()).includes(agent)){delete db.jobs[k];delete db.seen[k];await save();continue}
   const l=await api('/cron/jobs'+q(agent));const j=(Array.isArray(l)?l:l.jobs||[]).find(x=>x.id===jobId);if(!j){delete db.jobs[k];await save();continue}
   if(!j.last_run_at||ts(j.last_run_at)<=ts(db.seen[k]||t.since))continue;
   // the run is finished only once it has a status and its answer is saved; until then try again next tick (give up after 15 min)
   const late=Date.now()-ts(j.last_run_at)>15*60e3;const done=async()=>{db.seen[k]=j.last_run_at;delete db.sending[k];delete db.fails[k];await save()};
   if(db.sending[k]===String(j.last_run_at)){await done();console.warn('relay',k,': a send was cut off by a restart; it may have arrived, so it is not sent again');continue}
   if((db.fails[k]?.next||0)>Date.now())continue;
   if(!j.last_status){if(late)await done();continue}
   const runs=await api('/cron/jobs/'+jobId+'/runs'+q(agent)).catch(()=>({runs:[]}));const run=(runs.runs||[])[0];
   const m=run?await api('/sessions/'+encodeURIComponent(run.id||run.session_id)+'/messages'+q(agent)+'&limit=6&order=latest').catch(()=>({})):{};
   const last=(m.messages||m||[]).find?.(x=>x.role==='assistant'&&typeof x.content==='string'&&x.content.trim());
   const text=last?.content||(j.last_status!=='ok'?'did not run: '+(j.last_error||j.last_status):'');
   if(!text){if(late)await done();continue}
   db.sending[k]=String(j.last_run_at);await save();
   try{await sendAs(agent,t.owner,t.platform,(j.name?j.name+': ':'')+text,null,{toYou:t.owner==='default',by:'agent'})}
   catch(e){delete db.sending[k];const n=(db.fails[k]?.n||0)+1;
    if(e.unsure||NO_RETRY.test(e.message)||n>=MAX_FAILS||Date.now()-ts(j.last_run_at)>RETRY_FOR){await done();console.warn('relay',k,'not delivered, not tried again:',e.message)}else{db.fails[k]={n,next:Date.now()+retryMs*n};await save();console.warn('relay',k,'not delivered, tried again later ('+n+'):',e.message)}continue}
   await done();console.log('relay sent',k,'to',t.owner+'|'+t.platform)}catch(e){console.warn('relay tick',k,e.message)}}}
 let ticking=false;if(LIVE_APP)setInterval(()=>{if(ticking)return;ticking=true;tick().catch(()=>{}).finally(()=>{ticking=false})},45000).unref();
 // a relay cut off halfway (the app restarted mid-send) would leave its one-off job behind, set to fire again next 1 January
 async function sweep(){for(const a of [...await listAgents(),...(await links.list().catch(()=>[])).map(l=>l.name)]){
  const l=await api('/cron/jobs'+q(a)).catch(()=>[]);for(const j of (Array.isArray(l)?l:l.jobs||[]))if(j.name==='aqeelOS relay'&&j.id){await api('/cron/jobs/'+j.id+q(a),{method:'DELETE'}).catch(()=>{});console.log('relay: removed a leftover one-off job on',a)}
  const dir=path.join(homeOf(a),'scripts');for(const f of await readdir(dir).catch(()=>[]))if(/^aqeelos-relay-[0-9a-f]+\.py$/.test(f))await rm(path.join(dir,f),{force:true}).catch(()=>{})}}
 if(LIVE_APP)setTimeout(()=>{if(!sending)sweep().catch(()=>{})},60000).unref();   // a test copy would send every relay twice

 /* the "notify me" tool agents call: a tiny MCP server, one address per agent, signed so only that agent uses it */
 const sig=a=>createHmac('sha256',SECRET).update('relay:'+a).digest('base64url').slice(0,32);
 async function mcp(agent,token,msg){const want=sig(agent),a=Buffer.from(String(token||'')),b=Buffer.from(want);if(a.length!==b.length||!timingSafeEqual(a,b))return {status:403,body:{error:'bad token'}};
  const reply=result=>({status:200,body:{jsonrpc:'2.0',id:msg.id,result}});
  if(msg.method==='initialize')return reply({protocolVersion:msg.params?.protocolVersion||'2025-06-18',capabilities:{tools:{}},serverInfo:{name:'aqeelos-notify',version:'1.0.0'}});
  if(msg.method==='notifications/initialized'||msg.id==null)return {status:202,body:null};
  if(msg.method==='tools/list'){let late=false;const look=soon(Date.now()),ch=await channelsFor(agent,async a=>{const l=await look(a);if(!l)late=true;return l});return reply({tools:[{name:'send_to_person',description:'Send a message to the person on WhatsApp/Telegram (or another connected app). Pick the channel by its ID when the person names one. A reply comes in that chat, not in this one; your message is kept there, so you will know what it is about. Channels (ID = name): '+(ch.map(c=>c.id+' = '+c.name).join('; ')||(late?'not read yet':'none yet'))+(late?'. One may be missing here, the list was still being read: any other ID answers with the full list.':''),
   inputSchema:{type:'object',properties:{text:{type:'string',description:'The message'},channel:{type:'string',description:'Channel ID from the list, e.g. "whatsapp" or "shop-whatsapp". Optional when there is only one.'}},required:['text']}}]})}
  // only send_to_person is answered here (server.mjs answers the other aqeelos-notify tools first): any other name is refused,
  // never treated as a message to send (a listed tool whose handler is off answered "Not sent: Nothing to send")
  if(msg.method==='tools/call'&&msg.params?.name&&msg.params.name!=='send_to_person')return reply({content:[{type:'text',text:'Unknown tool: '+String(msg.params.name).slice(0,60)+'. This aqeelOS does not offer it right now.'}],isError:true});
  if(msg.method==='tools/call'){const a=msg.params?.arguments||{};const ch=await channelsFor(agent);const want=String(a.channel||'').toLowerCase();
   const c=(want&&ch.find(c=>c.id===want||slug(c.name)===slug(want)))||ch.find(c=>!want||want.includes(c.platform)&&(!/ via |@/.test(want)||want.endsWith(c.owner)))||null;
   if(!c)return reply({content:[{type:'text',text:'No channel matches. Available IDs: '+(ch.map(c=>c.id).join(', ')||'none')}],isError:true});
   try{await sendAs(agent,c.owner,c.platform,a.text,null,{toYou:!!c.toYou,by:'agent'});return reply({content:[{type:'text',text:'Sent on '+c.name+' ('+c.id+').'}]})}catch(e){return reply({content:[{type:'text',text:e.message.startsWith('Not ')?e.message:'Not sent: '+e.message}],isError:true})}}
  return {status:200,body:{jsonrpc:'2.0',id:msg.id,error:{code:-32601,message:'Method not found'}}}}
 return {tick,sending:()=>sending,recipients,send,sendAs,shares,setShare,moveOwner,setJobRelay,jobRelays,mcp,sig,channelsFor};
}
