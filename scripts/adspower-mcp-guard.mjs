// Sits in front of AdsPower's official MCP server (started by adspower-mcp.sh) and answers a tool call itself, in plain
// words, while the agent's own AdsPower is not signed in: AdsPower opens its Local API only after someone signs in, so
// the official server would only say "fetch failed" (1 Nov 2026). Everything else passes straight through, line by line.
// Usage: node adspower-mcp-guard.mjs <command> [args...]   Env: PORT (the Local API port), ADSPOWER_NAME (the agent).
import {spawn} from 'node:child_process';
import {connect} from 'node:net';
import {createInterface} from 'node:readline';
import {pathToFileURL} from 'node:url';
import {existsSync,writeFileSync} from 'node:fs';
import path from 'node:path';

const PORT=Number(process.env.PORT)||50325,WHO=process.env.ADSPOWER_NAME||process.env.ADSPOWER_AGENT||'this agent';
export const NOT_SIGNED_IN=who=>`AdsPower on ${who}'s screen is not signed in yet: open its screen and sign in. Ask the person to open ${who}'s screen in aqeelOS and sign in to AdsPower there themselves (never ask for the password in chat), then try again.`;
export const guardReply=(msg,up)=>msg&&msg.method==='tools/call'&&msg.id!==undefined&&!up?{jsonrpc:'2.0',id:msg.id,result:{content:[{type:'text',text:NOT_SIGNED_IN(WHO)}],isError:true}}:null;
// AdsPower that rests (on demand, 25 Dec 2026): <agent>.resting is there, so ask aqeelOS to start it (<agent>.wake) and wait for its
// Local API, up to WAKE_MS. true = it answers now, 'waking' = not yet, false = it was not resting (the sign-in answer applies).
export const WAKING=who=>`AdsPower of ${who} was resting and is starting now. Try the same call again in a minute. If it then says it is not signed in, ask the person to sign in on ${who}'s screen.`;
export async function wakeResting(dir,agent,up,{ms=75e3,step=1500}={}){if(!dir||!/^[a-z0-9][a-z0-9_-]{0,63}$/.test(agent||''))return false;const f=path.join(dir,agent);
 if(!existsSync(f+'.resting'))return false;try{writeFileSync(f+'.wake','')}catch{return false}
 for(const end=Date.now()+ms;Date.now()<end;){await new Promise(r=>setTimeout(r,step));if(await up())return true}return 'waking'}
const apiUp=()=>new Promise(res=>{const c=connect(PORT,'127.0.0.1');const done=v=>{c.destroy();res(v)};c.setTimeout(1500);c.once('connect',()=>done(true));c.once('error',()=>done(false));c.once('timeout',()=>done(false))});

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href&&process.argv[2]){   // run as the script, not when a test imports it
 const child=spawn(process.argv[2],process.argv.slice(3),{stdio:['pipe','pipe','inherit']});
 child.on('exit',c=>process.exit(c??1));child.on('error',e=>{console.error(e.message);process.exit(1)});
 const out=l=>process.stdout.write(l+'\n');   // whole lines only, so our answers never cut into the server's
 createInterface({input:child.stdout}).on('line',out);
 let chain=Promise.resolve();
 createInterface({input:process.stdin}).on('line',line=>{chain=chain.then(async()=>{let msg=null;try{msg=JSON.parse(line)}catch{}
   let r=null;if(msg&&msg.method==='tools/call'){const up=await apiUp(),w=up||await wakeResting(process.env.ADSPOWER_ASK,process.env.ADSPOWER_AGENT,apiUp);r=guardReply(msg,w===true);if(r&&w==='waking')r.result.content[0].text=WAKING(WHO)}if(r)out(JSON.stringify(r));else child.stdin.write(line+'\n')})}).on('close',()=>chain.then(()=>child.stdin.end()))}
