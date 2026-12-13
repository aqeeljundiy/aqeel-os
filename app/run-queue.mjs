// Busy-aware run queue (3 Dec 2026). About 20 model runs at once (each a `claude` process the engine starts and whose stream
// the one engine process reads) froze the engine for up to 42 s at a time: "Gateway connection failed", a schedule that could
// not start, a good change of Continue Support undone. The box had CPU to spare; the engine process did not.
// The load is counted where every run shows, whoever started it (app chats, Kirimdev, Telegram, the engine's own schedules,
// the fixer): the live `claude` processes of this user. Background work (schedules, fixer runs, checks) waits for room, in
// priority order and one start at a time; chats with customers and the owner never wait here.
//
// What counts (13 Dec 2026): the engine's Claude plugin keeps up to 4 standby processes per agent ready for the next message, each renewed for 2
// hours after a chat. They wait on an empty pipe, but were counted as runs: 16 "runs" with no model call going on, so on a quiet evening the
// schedules waited 20 min each and were dropped. The plugin leaves a file STANDBY in the folder of a standby, dated when its chat was last used,
// and removes it before the standby gets a question. A standby whose chat was used in the last sparesMs still counts (a busy run has only its standby open
// between two calls); an older one does not. No file, or no way to read it: the process counts.
import {readdirSync,readFileSync,statSync} from 'node:fs';

// how many model runs the engine can carry before background work waits; the AQEELOS_MAX_MODEL_RUNS env overrides.
// The fixer waits for more room than a schedule.
export const RUN_ROOM={limit:10,fixerHeadroom:2,pollMs:2000,cacheMs:2000,sparesMs:2*60e3,startMs:15e3,customersMs:10*60e3};
const RANK={schedule:1,check:2,fixer:3};

// is this process a standby nobody used lately? Its command line names its own folder (engine/claude-subscription-directsdk-experimental/directsdk.py)
export const STANDBY='standby';
export function idleStandby(cmdline,now=Date.now()){const dir=/(?:^|\0)([^\0]*[\\/]claude-directsdk-[^\\/\0]+)[\\/]system\.md(?:\0|$)/.exec(cmdline)?.[1];if(!dir)return false;
 try{return now-statSync(dir+'/'+STANDBY).mtimeMs>RUN_ROOM.sparesMs}catch{return false}}

// live processes named `comm` owned by this user, without the idle standbys (one /proc pass; 0 where there is no /proc)
export function countModelProcs({proc='/proc',comm='claude',uid=process.getuid?.(),now=Date.now()}={}){let n=0,dirs;
 try{dirs=readdirSync(proc)}catch{return 0}
 for(const d of dirs){if(!/^\d+$/.test(d))continue;
  try{if(readFileSync(proc+'/'+d+'/comm','utf8').trim()!==comm)continue;
   if(uid!=null){const m=/^Uid:\s+(\d+)/m.exec(readFileSync(proc+'/'+d+'/status','utf8'));if(!m||+m[1]!==uid)continue}
   let cmd='';try{cmd=readFileSync(proc+'/'+d+'/cmdline','utf8')}catch{}
   if(!idleStandby(cmd,now))n++}catch{}}
 return n}

export function roomLimit(env=process.env){const v=Number(env.AQEELOS_MAX_MODEL_RUNS);return Number.isFinite(v)&&v>=2?Math.floor(v):RUN_ROOM.limit}

export function createRunQueue({count=()=>countModelProcs(),limit=()=>RUN_ROOM.limit,now=()=>Date.now(),sleep=ms=>new Promise(r=>setTimeout(r,ms)),log=()=>{},pollMs=RUN_ROOM.pollMs,cacheMs=RUN_ROOM.cacheMs}={}){
 let seen={n:0,at:-Infinity},seq=0,custUntil=-Infinity;const waiting=[],starts=[];
 // customers first (8 Dec 2026, 06:26-09:15 WIB: Randy tried a customer's chat about 30 times and the gateway never answered while
 // schedules that had waited 20 min started anyway at 10-13 runs). A Kirimdev line whose run met a busy engine says so here: no
 // background work starts for the next 10 minutes (each new miss renews it; its first good answer ends it).
 const customers=()=>now()<custUntil;
 const customersWaiting=(ms=RUN_ROOM.customersMs)=>{custUntil=ms>0?now()+ms:-Infinity};
 // a run let through a moment ago may not be a process yet: it counts for RUN_ROOM.startMs
 const load=()=>{const t=now();if(t-seen.at>=cacheMs)seen={n:Number(count())||0,at:t};while(starts.length&&t-starts[0]>=RUN_ROOM.startMs)starts.shift();return seen.n+starts.length};
 const roomFor=kind=>Math.max(1,limit()-(kind==='fixer'?RUN_ROOM.fixerHeadroom:0));
 // is there room for this kind right now, with nobody of a higher rank waiting? take() also counts it as started. For callers
 // that try again on their own next tick (the fixer).
 const room=kind=>!customers()&&load()<roomFor(kind)&&!waiting.some(w=>w.rank<(RANK[kind]||9));
 const take=kind=>{if(!room(kind))return false;starts.push(now());return true};
 // wait until there is room and this waiter is first in line (rank, then arrival). After maxWait it goes ahead anyway only when
 // the engine itself has room (it only waited for its turn); with the engine still full or customers waiting it does not start
 // at all, and its schedule tries again at its next time (8 Dec 2026: forced starts kept the engine at 10-13 runs for hours).
 // -> {waitedMs, forced} or {waitedMs, skipped:true}
 async function slot(kind='schedule',{maxWait=20*60e3,label=''}={}){const me={kind,rank:RANK[kind]||9,seq:++seq,at:now()};waiting.push(me);
  try{for(;;){waiting.sort((a,b)=>a.rank-b.rank||a.seq-b.seq);const t=now(),waited=t-me.at;
    if(waited>=maxWait){const full=load()>=roomFor(kind),cust=customers();
     if(full||cust){log('run queue: '+(label||kind)+' waited '+Math.round(waited/60e3)+' min; not started, '+(cust?'customers are waiting for the engine':'the engine is still full ('+load()+' runs)')+'; it runs at its next time');return {waitedMs:waited,skipped:true}}
     log('run queue: '+(label||kind)+' waited '+Math.round(waited/60e3)+' min; starts anyway (engine at '+load()+' runs)');starts.push(t);return {waitedMs:waited,forced:true}}
    if(waiting[0]===me&&room(kind)){starts.push(t);if(waited>0)log('run queue: '+(label||kind)+' starts after '+Math.round(waited/1000)+' s');return {waitedMs:waited,forced:false}}
    await sleep(pollMs)}}
  finally{waiting.splice(waiting.indexOf(me),1)}}
 return {load,room,take,slot,customersWaiting,status:()=>({runs:load(),limit:limit(),customers:customers(),waiting:waiting.map(w=>w.kind)})}}

// the box's one queue (server.mjs passes it as rq to the run gates, the fixer and the agent-versions watch)
export const RQ=createRunQueue({limit:()=>roomLimit(),log:m=>console.log(m)});
