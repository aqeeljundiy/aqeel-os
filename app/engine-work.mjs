// How many agents are at work right now, asked of the running engine itself (AU-51, 29 Dec 2026).
// The number in the engine's gateway_state.json (its dashboard's /api/status shows the same one) is only written again when a chat
// turn starts or ends. After a schedule it stayed at 2 with nothing at work, so a restart waited for nobody; while a schedule runs it
// can say 0, and a restart would cut that run off. The engine answers `active-work` on its own socket (gateway/control_socket.py: one
// JSON line in, one out) from what it is running: chats, schedules, API runs and background tasks. When it cannot be asked (an older
// engine, or none runs) the old number counts, as before.
import net from 'node:net';import path from 'node:path';import {existsSync} from 'node:fs';import {readFile} from 'node:fs/promises';

const MAX=1024*1024;   // the engine's own limit for an answer is 512 KB
const LATE=Symbol('late');   // it is there but did not answer in time: it pauses for a few seconds now and then
function line(sock,request,ms){return new Promise(done=>{let text='',c=null;const end=v=>{clearTimeout(timer);c?.destroy();done(v)},timer=setTimeout(()=>end(LATE),ms);
 c=net.connect(sock);c.setEncoding('utf8');c.on('connect',()=>c.write(JSON.stringify(request)+'\n'));c.on('error',()=>end(null));c.on('close',()=>end(null));
 c.on('data',d=>{text+=d;const i=text.indexOf('\n');if(i<0)return text.length>MAX?end(null):undefined;try{end(JSON.parse(text.slice(0,i)))}catch{end(null)}})})}

// home: the engine's folder. old: the number as it was read before (async). ms: how long the engine may take to answer.
// keep: how long its last answer still counts while it is late, so one pause does not let a restart cut a schedule off
export function createEngineWork({home,old,ms=3000,ttl=4000,keep=60e3,now=Date.now}){let at=-Infinity,heard=-Infinity,n=0,run=null;
 async function live(){const own=path.join(home,'gateway.sock');
  // a long folder name does not fit a socket's address: the engine then leaves the real address in a file next to it
  const sock=existsSync(own)?own:(await readFile(own+'.path','utf8').catch(()=>'')).trim();if(!sock)return null;
  const r=await line(sock,{verb:'active-work',id:1,protocol:1},ms);if(r===LATE)return LATE;
  const k=r?.ok===true?r.result?.active_agents:null;return Number.isInteger(k)&&k>=0?{n:k,pid:r.result.pid}:null}
 // kept for a few seconds so loops don't hammer the engine; callers at the same moment share one question
 async function count(){if(now()-at<ttl)return n;
  return run??=(async()=>{const r=await live();if(r&&r!==LATE){n=r.n;heard=now()}else if(!(r===LATE&&now()-heard<keep))n=Number(await old().catch(()=>0))||0;
   at=now();return n})().finally(()=>{run=null})}
 return {count,last:()=>n,
  // the engine's status with the right number in it (the question before "Restart every agent"). An agent with an engine process of its
  // own has a status of its own: that one stays as it came
  status:async d=>{if(!d?.gateway_pid)return d;const r=await live();return r&&r!==LATE&&r.pid===d.gateway_pid?{...d,active_agents:r.n}:d}}}
