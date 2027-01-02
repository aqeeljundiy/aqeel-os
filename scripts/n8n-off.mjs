// n8n is gone from aqeelOS since 2 Jan 2027 (Flows took its place). This closes what an older install still has, in the AI box with the app's own settings:
//   node scripts/n8n-off.mjs            looks only: how many workflows n8n holds, a copy of each in the data folder, which agents still have its tool
//   node scripts/n8n-off.mjs --tools    also takes the n8n tool that aqeelOS gave away off every agent (an n8n somebody connected themselves stays)
// It never stops n8n and never deletes its data. After a look that says 0 workflows, or a copy you are happy with: remove the n8n service from the
// compose, and after 30 days the volumes n8n-data-v2 and n8n-data.
import {mkdir} from 'node:fs/promises';import path from 'node:path';import {fileURLToPath} from 'node:url';
import {readStore,writeStore} from '../app/store.mjs';

export async function n8nOff({DATA,dash,tools=false,now=()=>new Date()}){
 const db=await readStore(path.join(DATA,'n8n.json'),null);if(!db?.base)return {never:true,workflows:0,agents:[]};
 const bid='aqeelos-off',rest=async(p,o={},cookie='')=>{const r=await fetch(db.base+p,{...o,headers:{'content-type':'application/json','browser-id':bid,...(cookie?{cookie}:{})},redirect:'manual',signal:AbortSignal.timeout(20000)});
  if(!r.ok)throw Error('n8n answered '+r.status+' on '+p.split('?')[0]);return {j:(await r.json()).data,set:r.headers.getSetCookie()}};
 const out={base:db.base,workflows:null,copy:null,why:'',agents:[]};
 // 1. what is inside: read as n8n's owner, who sees every agent's workflows
 try{if(!db.ownerEmail)throw Error('aqeelOS has no owner login for it');
  const s=await rest('/rest/login',{method:'POST',body:JSON.stringify({emailOrLdapLoginId:db.ownerEmail,password:db.ownerPassword})});const cookie=s.set.map(c=>c.split(';')[0]).find(c=>c.startsWith('n8n-auth='));if(!cookie)throw Error('n8n did not sign in');
  const all=[];for(let skip=0;;skip+=100){const {j}=await rest('/rest/workflows?take=100&skip='+skip,{},cookie);const l=Array.isArray(j)?j:j?.items||[];all.push(...l);if(l.length<100)break}
  const whole=[];for(const w of all)whole.push((await rest('/rest/workflows/'+encodeURIComponent(w.id),{},cookie)).j);
  out.workflows=all.length;out.names=all.map(w=>w.name);out.on=all.filter(w=>w.active).length;
  if(whole.length){const dir=path.join(DATA,'n8n-kept');await mkdir(dir,{recursive:true,mode:0o700});out.copy=path.join(dir,now().toISOString().slice(0,10)+'.json');await writeStore(out.copy,JSON.stringify(whole,null,1),{mode:0o600})}
 }catch(e){out.why=e.message}
 // 2. the tool aqeelOS gave each agent: its own n8n, and a second one where a space was shared
 const mine=db.base+'/mcp-server/http',names=(await dash('GET','/api/profiles')).profiles?.map(p=>p.name)||[];
 for(const a of names){const q='?profile='+encodeURIComponent(a),j=await dash('GET','/api/mcp/servers'+q);
  for(const s of Array.isArray(j)?j:j?.servers||[]){if(!/^n8n(-|$)/.test(s.name)||s.url!==mine)continue;const x={agent:a,tool:s.name,off:false};out.agents.push(x);
   // with workflows inside that could not be copied, nothing is taken away
   if(tools&&out.workflows!==null){await dash('DELETE','/api/mcp/servers/'+encodeURIComponent(s.name)+q);x.off=true}}}
 return out}

if(process.argv[1]===fileURLToPath(import.meta.url)){
 const {engineKeys,DATA_DIR:DATA}=await import('../app/install.mjs');const tok=process.env.HERMES_DASHBOARD_SESSION_TOKEN||engineKeys().HERMES_DASHBOARD_SESSION_TOKEN||'',D=(process.env.HERMES_DASH||'http://127.0.0.1:9119').replace(/\/$/,'');
 const dash=async(method,p)=>{const r=await fetch(D+p,{method,headers:{'x-hermes-session-token':tok},signal:AbortSignal.timeout(30000)});if(!r.ok)throw Error('the engine answered '+r.status+' on '+p.split('?')[0]);return r.json().catch(()=>({}))};
 const tools=process.argv.includes('--tools'),r=await n8nOff({DATA,dash,tools});
 if(r.never)console.log('n8n was never connected here. Nothing to do.');
 else{console.log(r.workflows===null?'Could not look inside n8n: '+r.why+'. Nothing was taken away.':r.workflows+' workflows in n8n, '+r.on+' switched on'+(r.names.length?': '+r.names.join(', '):'')+(r.copy?'\nA copy of each is in '+r.copy:''));
  console.log(r.agents.length?r.agents.map(x=>x.agent+': '+x.tool+(x.off?' taken off':' still there')).join('\n'):'No agent has the n8n tool.');
  if(r.agents.some(x=>x.off))console.log('The agents let go of it at the next engine restart.')}
 process.exitCode=r.workflows===null&&!r.never?1:0}
