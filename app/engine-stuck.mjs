// A stuck engine is restarted within minutes (Elkiya, 5 Dec 2026). From 06:27 to 11:30 UTC the gateway's event loop kept blocking in
// synchronous calls (the engine's own deadline watchdog logged "the loop thread appears BLOCKED" over 100 times), every Telegram
// connect missed its deadline although this box reached api.telegram.org in 0.1-0.3 s, polling stalled and every reconnect failed:
// the owner's messages in the Finances topic got no answer for 5 hours, until a person restarted the engine by hand.
// gatewayWatch (server.mjs) calls tick() once a minute for the managed engine. It reads the engine's own signals in the newest part
// of its two logs (~/logs/aqeelos/gateway.log, the engine's stderr with the BLOCKED lines; ~/.hermes/logs/gateway.log): BLOCKED,
// "Telegram polling stall confirmed", "Reconnect telegram error", "Updater made no getUpdates progress", and the last Telegram
// message the engine handled ("inbound message: platform=telegram"). Stuck = at least 4 signals in the last 10 minutes, the
// oldest 7 or more minutes ago and one in the last 3, and no Telegram message handled in the last 5. Checked against 1-5 Dec on
// Elkiya: it holds through every long outage (3 Dec 18:41, 4 Dec 06:26 and 18:40, 5 Dec 05:10 and 06:03) and for at most 2 minutes
// in the short ones that healed by themselves (2 Dec 14:55, 4 Dec 13:10), so it must hold for 3 minutes in a row (about 10 minutes
// of trouble in all). Then this box asks api.telegram.org itself: only when that answers in under a second (the network is fine,
// the engine is not) the engine is restarted through restartGateway, which gives replies in progress their time and allows 3
// automatic restarts in 30 minutes. The owner is told on Telegram directly with the main agent's bot (server.mjs tellDirect), the
// standalone path the engine's own schedules fall back to, because the engine's live Telegram adapter is the thing that is broken.
// AQEELOS_STUCK_WATCH=0 turns it off.
import {open,stat} from 'node:fs/promises';

const SIGNALS=[['blocked',/appears BLOCKED/],['stall',/Telegram polling stall confirmed/],['reconnect',/Reconnect telegram error/],['noprogress',/Updater made no getUpdates progress/]];
const INBOUND=/inbound message: platform=telegram\b/;
export const RULE={windowMs:10*60e3,need:4,oldestMs:7*60e3,newestMs:3*60e3,quietInboundMs:5*60e3,holdMs:3*60e3,probeOkMs:1000};

// the newest `bytes` of a log (the BLOCKED dumps make ~/logs/aqeelos/gateway.log grow by megabytes an hour)
export async function readTail(f,bytes=3*1024*1024){let fh;try{const {size}=await stat(f);fh=await open(f,'r');const n=Math.min(size,bytes),b=Buffer.alloc(n);await fh.read(b,0,n,size-n);return b.toString('utf8')}catch{return ''}finally{await fh?.close().catch(()=>{})}}
// "2026-12-05 06:27:31,971 WARNING ..." -> ms (the engine logs in the box's time, UTC on the boxes; the same reading as gatewayWatch's)
const when=l=>{const t=Date.parse(l.slice(0,19).replace(' ','T')+'Z');return Number.isFinite(t)?t:0};

// the signals and the Telegram messages handled in some log text, oldest first; a line that is in both logs counts once
export function signalsIn(texts){const seen=new Set(),out=[];
 for(const text of [texts].flat())for(const l of String(text||'').split('\n')){if(!/^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d/.test(l))continue;
  const kind=INBOUND.test(l)?'inbound':(SIGNALS.find(([,re])=>re.test(l))||[])[0];if(!kind)continue;
  const t=when(l),k=kind+'|'+l.slice(0,19);if(!t||seen.has(k))continue;seen.add(k);out.push({t,kind})}
 return out.sort((a,b)=>a.t-b.t)}

// is the engine stuck at `now`? -> {stuck, counts, first, lastInbound}. Events before `since` (an engine this watch replaced) do not count.
export function judge(events,now,{since=0,rule=RULE}={}){const ev=events.filter(e=>e.t>=since&&e.t<=now);
 const sig=ev.filter(e=>e.kind!=='inbound'&&e.t>=now-rule.windowMs),inb=ev.filter(e=>e.kind==='inbound'),lastInbound=inb.length?inb[inb.length-1].t:null;
 const counts={};for(const e of sig)counts[e.kind]=(counts[e.kind]||0)+1;
 const stuck=sig.length>=rule.need&&sig[0].t<=now-rule.oldestMs&&sig[sig.length-1].t>=now-rule.newestMs&&!(lastInbound&&lastInbound>=now-rule.quietInboundMs);
 return {stuck,counts,first:sig.length?sig[0].t:null,lastInbound}}

// a plain HTTPS request from this box to Telegram: ms until it answered (any HTTP answer counts), or null
export async function probeTelegram({fetchFn=(...a)=>fetch(...a),now=()=>Date.now(),ms=5000}={}){const t0=now();
 try{await fetchFn('https://api.telegram.org/',{method:'GET',redirect:'manual',signal:AbortSignal.timeout(ms)});return now()-t0}catch{return null}}

export function createEngineStuck({logs,read=readTail,probe=probeTelegram,restart,tell=async()=>{},log=m=>console.warn(m),now=()=>Date.now(),clock=t=>new Date(t).toISOString().slice(11,16)+' UTC',rule=RULE,off=()=>process.env.AQEELOS_STUCK_WATCH==='0'}){
 let since=0,stuckSince=null,busy=false;
 // one minute's look; resolves true when it restarted the engine
 async function tick(){if(busy||off())return false;busy=true;try{
  const t=now(),j=judge(signalsIn(await Promise.all(logs.map(f=>read(f)))),t,{since,rule});
  if(!j.stuck){stuckSince=null;return false}
  if(stuckSince===null)stuckSince=t;if(t-stuckSince<rule.holdMs)return false;
  // the box's own way to Telegram: best of two looks, so one slow handshake does not decide
  const a=await probe(),b=a!==null&&a<rule.probeOkMs?a:await probe(),best=[a,b].filter(x=>x!==null).sort((x,y)=>x-y)[0]??null;
  if(best===null||best>=rule.probeOkMs){log('engine watch: the engine looks stuck, but this box does not reach Telegram quickly either ('+(best===null?'no answer':best+' ms')+'), so it is not restarted');return false}
  const c=j.counts,mins=Math.round((t-j.first)/60e3),said=[c.blocked&&c.blocked+'× its event loop blocked',c.stall&&c.stall+'× Telegram polling stalled',c.reconnect&&c.reconnect+'× a Telegram reconnect failed',c.noprogress&&c.noprogress+'× polling made no progress'].filter(Boolean).join(', ');
  const why='the engine was stuck for '+mins+' minutes ('+said+') while this box reached Telegram in '+best+' ms';
  log('engine watch: '+why+'; restarting it');stuckSince=null;
  // false: restartGateway did not restart (a restart hold, a restore, or its 3 automatic restarts in 30 minutes are used up)
  if(await restart(why)===false){log('engine watch: the restart was not done (held, or the limit of automatic restarts was reached)');return false}
  since=now();   // what the replaced engine logged does not count against the new one
  await tell('The engine was stuck for about '+mins+' minutes and has been restarted ('+clock(since)+'). In the last 10 minutes: '+said+'. '
   +(j.lastInbound?'The last Telegram message it handled was at '+clock(j.lastInbound)+'.':'It handled no Telegram message in that time.')
   +' This box reached Telegram in '+best+' ms, so the network was fine and the engine was not. Replies that were in progress were given time to finish first. If you wrote in the meantime and get no answer within a few minutes, send it again.').catch(e=>log('engine watch: the owner was not told ('+e.message+')'));
  return true}finally{busy=false}}
 return {tick,_state:()=>({since,stuckSince})}}

// One Telegram message through the Bot API, outside the engine (its standalone sender does the same REST call). chat: "<id>" or
// "<id>:<topic>" (the engine's home-channel form). -> true once Telegram confirmed it.
export async function telegramDirect({token,chat,text,fetchFn=(...a)=>fetch(...a)}){if(!token||!chat||!String(text||'').trim())return false;
 const [id,thread]=String(chat).split(':');const r=await fetchFn('https://api.telegram.org/bot'+token+'/sendMessage',{method:'POST',headers:{'content-type':'application/json'},
  body:JSON.stringify({chat_id:id,...(thread&&thread!=='1'?{message_thread_id:Number(thread)}:{}),text:String(text).slice(0,4000),disable_web_page_preview:true}),signal:AbortSignal.timeout(30000)}).catch(()=>null);
 const j=r?await r.json().catch(()=>({})):{};return !!j.ok}
