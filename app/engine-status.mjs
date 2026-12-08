// One answer to "was the engine fit to work at time t?" (7 Dec 2026). Until now every part guessed it from error text: Kirimdev
// (ENGINE_DOWN), the self-change watch (ENGINE_NOT_READY plus aqeelOS's OWN restart lines in ui.log), Health (a gateway pid). A restart
// the engine did by itself (liveness watchdog, `--replace`), a frozen loop or a loop minutes behind left no line they read, so an
// agent's good change was undone as "it broke itself" (29 automatic rollbacks, 4 of them on 5-7 Dec after #58), cut-off schedules were
// filed for the fixer as the schedule's own failure (35 of 95), and every new error wording was a new incident in each part.
// This reads the engine's own records instead and turns them into spans of trouble:
// - restart: logs/gateway-exit-diag.log (the engine's stop and start lines; down from its stop, starting for STARTUP after it is back),
//   and aqeelOS's own "gateway restart:" lines in ui.log;
// - frozen: logs/gateway-shutdown-watchdog.log loop_liveness_watchdog_fired (the loop missed its probes; the exit follows);
// - stopping: the same file's shutdown_watchdog_fired (a stop that hung);
// - busy: logs/gateway-loop.jsonl (engine/aqeelos-live: every line sums the loop heartbeat of the last 5 minutes); a heartbeat p95 of
//   BUSY_P95_MS or more means the loop answered seconds late, the "Gateway did not answer" of 3 Dec.
// A failure inside a span is the engine's, whatever its text said: callers treat it as "not known, ask again later", never as the
// agent's or the schedule's fault. The engine's error words are kept here too, once, for callers that have only text.
import path from 'node:path';
import {tailSync} from './shutdown.mjs';

// never the agent's doing: aqeelOS could not reach the engine, or the engine was stopping
export const ENGINE_UNREACHABLE=/Gateway connection failed|gateway (?:is )?draining|runtime_draining|GatewayUnavailableError|Connection refused.*gateway|ECONNREFUSED 127\.0\.0\.1|the agent stopped \((?:SIGINT|SIGTERM|SIGKILL)\)/i;
// the engine's words for "no run happened"; on their own they may also come from a change that broke the agent's start, so the
// self-change watch believes them only with a span of trouble near (review 21 Nov 2026)
export const ENGINE_NOT_READY=/couldn'?t start the model connection|Gateway did not answer|engine (?:is )?(?:re)?starting|No session found matching|didn't produce a reply|Send `?continue`? to|Your message was not sent|socket hang up/i;
export const engineText=t=>{const s=String(t||'');return ENGINE_UNREACHABLE.test(s)||ENGINE_NOT_READY.test(s)};
const MIN=60e3;export const STARTUP=3*MIN,BUSY_P95_MS=5000,LOOP_WINDOW=5*MIN;
const iso=s=>{const t=Date.parse(s);return Number.isFinite(t)?t:null};
const json=l=>{if(l[0]!=='{')return null;try{return JSON.parse(l)}catch{return null}};

// the spans in the given log texts, oldest first. Pure (tests feed it text).
export function engineSpans({diag='',watchdog='',loop='',app=''}={}){const out=[];let stop=null;
 for(const l of String(diag).split('\n')){const x=json(l.trim());if(!x)continue;const t=iso(x.ts);if(t==null)continue;
  if(/^(asyncio\.run\.(returned|SystemExit)|gateway\.exit_(clean|nonzero))$/.test(x.tag||'')){stop??=t;continue}
  if(x.tag==='gateway.previous_unclean_exit'){out.push({from:t-5*MIN,to:t+STARTUP,kind:'restart',why:'the engine stopped uncleanly and started again'});stop=null;continue}
  if(x.tag==='gateway.start'){out.push({from:stop!=null&&t-stop<30*MIN?stop:t-MIN,to:t+STARTUP,kind:'restart',why:'the engine restarted'});stop=null}}
 for(const l of String(watchdog).split('\n')){const x=json(l.trim());if(!x)continue;const t=iso(x.fired_at||x.ts);if(t==null)continue;
  if(x.event==='loop_liveness_watchdog_fired')out.push({from:t-5*MIN,to:t+MIN,kind:'frozen',why:'the engine froze'});
  else if(x.event==='shutdown_watchdog_fired')out.push({from:t-(Number(x.delay_s)||60)*1000,to:t+MIN,kind:'stopping',why:'an engine stop hung'})}
 // a loop line is ~7 KB of stacks; only its time and heartbeat are read
 for(const l of String(loop).split('\n')){const m=/^\{"at": (\d+).*?"heartbeat": \{[^}]*?"p95Ms": (\d+)/.exec(l);if(!m)continue;const t=+m[1],p95=+m[2];
  if(p95>=BUSY_P95_MS)out.push({from:t-LOOP_WINDOW,to:t,kind:'busy',why:'the engine answered '+Math.round(p95/1000)+' s late'})}
 for(const l of String(app).split('\n')){const m=/^(\d{4}-\d\d-\d\d) (\d\d:\d\d:\d\d) gateway restart/.exec(l);if(!m)continue;const t=iso(m[1]+'T'+m[2]+'Z');
  if(t!=null)out.push({from:t-MIN,to:t+STARTUP,kind:'restart',why:'aqeelOS restarted the engine'})}
 return out.sort((a,b)=>a.from-b.from)}

// the first span that touches [t-before, t+after]; busy spans count unless busy:false (a slow loop is not a restart)
export function troubleIn(spans,t,{before=5*MIN,after=2*MIN,busy=true}={}){
 for(const s of spans)if((busy||s.kind!=='busy')&&s.from<=t+after&&s.to>=t-before)return s;return null}

// the live reader. live(): {up, restarting} from the app's own view of the gateway (pid, its own restart); logs are read at most
// every ttl ms (sync, so the self-change watch's sync checks can use it).
export function createEngineStatus({HERMES_HOME,appLog=path.join(process.env.HOME||'','logs','aqeelos','ui.log'),live=async()=>({up:true,restarting:false}),now=()=>Date.now(),ttl=15e3,read=tailSync}={}){
 const L=n=>path.join(HERMES_HOME,'logs',n);let cache={at:-Infinity,spans:[]};
 const spans=()=>{if(now()-cache.at<ttl)return cache.spans;const r=(f,n)=>{try{return read(f,n)}catch{return ''}};
  cache={at:now(),spans:engineSpans({diag:r(L('gateway-exit-diag.log'),4e5),watchdog:r(L('gateway-shutdown-watchdog.log'),2e6),loop:r(L('gateway-loop.jsonl'),3e6),app:r(appLog,2e6)})};return cache.spans};
 const trouble=(t=now(),o)=>troubleIn(spans(),t,o);
 // the engine's word on a failure at t: a reason when it was the engine's (its text says so, or the engine was in trouble), else ''
 const blame=(text,t=now(),o)=>ENGINE_UNREACHABLE.test(String(text||''))?'aqeelOS could not reach the engine':trouble(t,o)?.why||'';
 // right now: down, restarting, or a span's kind (frozen, stopping, busy), else up
 async function state(){const l=await live().catch(()=>({up:true}));if(!l.up)return {state:'down',why:'the engine is not running'};
  if(l.restarting)return {state:'restarting',why:'aqeelOS is restarting the engine'};const s=trouble(now(),{before:0,after:0});
  return s?{state:s.kind,why:s.why,since:s.from}:{state:'up'}}
 return {spans,trouble,blame,state}}
