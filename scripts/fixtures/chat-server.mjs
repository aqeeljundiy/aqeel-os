// The real pages of Chat (app/v3) against an invented server whose replies can be held open, cut off and ended by a test.
import http from 'node:http';import fs from 'node:fs';import path from 'node:path';import {pathToFileURL} from 'node:url';import {homedir} from 'node:os';
import {fileURLToPath} from 'node:url';import {VIEWS,LIST,TOOL} from './flows/api.mjs';
const ROOT=path.join(path.dirname(fileURLToPath(import.meta.url)),'../..');
export const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const MIME={'.html':'text/html','.js':'text/javascript','.css':'text/css','.svg':'image/svg+xml','.woff2':'font/woff2','.png':'image/png'};
export async function chrome(){const at=path.join(homedir(),'code/ui-gate/node_modules/playwright-core/index.mjs');
 try{const {chromium}=await import(fs.existsSync(at)?pathToFileURL(at):'playwright-core');return await chromium.launch({channel:'chrome',headless:true})}
 catch(e){if(e.code==='ERR_MODULE_NOT_FOUND'||/not found|not installed|doesn't exist/i.test(e.message))return null;throw e}}
export async function start(browser){
 const now=Date.now()/1000,S={log:[],streams:[],sessions:[],chats:{},seq:0,handlers:[],live:new Map(),flow:{},receipts:new Map()};
 S.toolTurn=(id,at=now-100)=>{const sk=JSON.parse(JSON.stringify(TOOL).replaceAll('fl_leads01',id));return [{role:'assistant',content:'',tool_calls:[{id:'t'+id,function:{name:'mcp_aqeelos_notify_flows',arguments:JSON.stringify({action:'draft',flow:{}})}}],timestamp:at},{role:'tool',tool_call_id:'t'+id,tool_name:'mcp_aqeelos_notify_flows',content:JSON.stringify(sk),timestamp:at+1}]};
 const srv=http.createServer(async(q,r)=>{
  const u=new URL(q.url,'http://x'),P=u.pathname;let raw='';for await(const c of q)raw+=c;let body=null;try{body=JSON.parse(raw)}catch{}
  const J=(j,c=200)=>{r.writeHead(c,{'content-type':'application/json'});r.end(JSON.stringify(j))};
  if(P==='/'||P.startsWith('/app/v3/')){const f=path.join(ROOT,P==='/'?'app/v3/index.html':P);if(!fs.existsSync(f)){r.writeHead(404);return r.end()}r.writeHead(200,{'content-type':MIME[path.extname(f)]||'application/octet-stream'});return fs.createReadStream(f).pipe(r)}
  if(q.method!=='GET'&&!/\/prefs/.test(P))S.log.push([q.method,P,body,q.headers['x-aq-send']]);
  for(const h of S.handlers){const x=await h({P,u,q,body,J,r});if(x)return}
  const ag=u.searchParams.get('agent')||u.searchParams.get('profile');
  if(P==='/ui/me')return J({id:'demo',name:'Demo',admin:true,agent:'donna'});
  if(P==='/ui/identities')return J({donna:{name:'Donna',title:'Assistant'},hanna:{name:'Hanna'}});
  if(P==='/hapi/profiles')return J({profiles:['donna','hanna'].map(name=>({name,gateway_running:true}))});
  if(P==='/hapi/status')return J({gateway_running:true});
  if(P==='/healthz')return J({ok:true});if(P==='/ui/health/agents')return J({agents:[]});
  if(P==='/ui/chat/conversations'){const l=S.sessions.filter(s=>s.agent===(ag||body?.agent));return J({sessions:l,total:l.length})}
  if(P==='/ui/chat/history'){const id=u.searchParams.get('sid'),x=S.sessions.find(s=>s.id===id);if(!x)return J({error:'Not your chat.'},403);return J({...x,routes:[{route:'',sessions:[x]}]})}
  if(P==='/ui/chat/sent'){const s=S.receipts.get(u.searchParams.get('id'));return J({state:s||'unknown',since:1})}
  if(P.endsWith('/messages')){const id=P.split('/').at(-2);return J({messages:S.chats[id]||[],total:(S.chats[id]||[]).length})}
  if(P==='/gapi/api/model/options')return J({providers:[{slug:'claude-subscription',name:'Claude',models:['claude-opus-5-6']}]});
  if(P==='/ui/accounts')return J({accounts:[{id:'north',signedIn:true,main:true,label:'Studio',usage:{}}]});
  if(P==='/ui/accounts/models')return J({providers:[{provider:'claude-subscription',name:'Claude',authenticated:true,models:[{id:'claude-opus-5-6',name:'Opus 5.6',current:true}]}]});
  if(P==='/gapi/api/sessions'&&q.method==='POST'){const id='new'+(++S.seq);S.sessions.unshift({agent:'donna',id,title:'',source:'api_server',last_active:Date.now()/1000,started_at:Date.now()/1000,message_count:1,preview:''});S.chats[id]=[];return J({session:{id}})}
  if(P.endsWith('/chat/stream')){
   const sid=P.split('/').at(-3),id='r'+(++S.seq),send=q.headers['x-aq-send'];S.receipts.set(send,'started');
   const text=typeof body.message==='string'?body.message:body.message.map(x=>x.text||'').join('');
   (S.chats[sid]||=[]).push({id:++S.seq,role:'user',content:body.message,timestamp:Date.now()/1000});
   r.writeHead(200,{'content-type':'text/event-stream','x-accel-buffering':'no'});
   const t={sid,id,text,done:false,subs:[r],said:'',ev(type,o={}){const l=`event: ${type}\ndata: ${JSON.stringify({type,...o})}\n\n`;for(const s of t.subs)s.write(l)},
    say(x){t.said+=x;t.ev('assistant.delta',{delta:x})},
    tool(fid,action='draft'){const sk=JSON.parse(JSON.stringify(TOOL).replaceAll('fl_leads01',fid));t.ev('tool.started',{tool_name:'mcp_aqeelos_notify_flows',args:{action}});t.ev('tool.completed',{tool_name:'mcp_aqeelos_notify_flows',result:JSON.stringify(sk)});S.chats[sid].push(...S.toolTurn(fid,Date.now()/1000))},
    end(o={}){if(t.done)return;t.done=true;S.chats[sid].push({id:++S.seq,role:'assistant',content:t.said||'ok',timestamp:Date.now()/1000});t.ev('run.completed',o);for(const s of t.subs)s.end();S.live.delete(sid)}};
   S.live.set(sid,t);S.streams.push(t);t.ev('run.started',{run_id:id,user_message:{content:body.message}});return}
  if(P==='/ui/live'){const t=S.live.get(u.searchParams.get('session'));if(u.searchParams.get('peek'))return J({live:!!t});if(!t){return J({},404)}r.writeHead(200,{'content-type':'text/event-stream'});r.write(`event: run.started\ndata: ${JSON.stringify({type:'run.started',run_id:t.id,user_message:{content:t.text}})}\n\n`);t.subs.push(r);return}
  if(/\/steer$/.test(P)){return J({ok:true})}
  if(/\/stop$/.test(P)){const t=S.streams.find(x=>P.includes('/'+x.id+'/'));if(t&&!t.done){t.done=true;t.ev('run.cancelled',{});for(const s of t.subs)s.end();S.live.delete(t.sid)}return J({ok:true})}
  if(P==='/ui/screens/donna')return J({running:false});
  if(P==='/ui/news')return J({});if(P==='/ui/connections')return J({rows:[]});
  if(P==='/ui/flows')return J({flows:LIST.flows.map((f,i)=>({...f,here:undefined,chat:''}))});
  const m=P.match(/^\/ui\/flows\/(fl_\w+)(?:\/(.+))?$/);if(m){const v=VIEWS.made(),name=S.flow[m[1]]||v.flow.name;if(m[2]==='card')return J({...JSON.parse(JSON.stringify(TOOL.sketch)),flow:m[1],name});return J({...v,flow:{...v.flow,id:m[1],name,agent:'donna',chat:'lead'}})}
  return J({})});
 await new Promise(r=>srv.listen(0,'127.0.0.1',r));S.url='http://127.0.0.1:'+srv.address().port;
 S.chat=(id,msgs,o={})=>{S.sessions.push({agent:'donna',id,title:id,source:'api_server',last_active:now-60,started_at:now-900,message_count:msgs.length,preview:'x',...o});S.chats[id]=msgs};
 S.close=()=>{srv.closeAllConnections();srv.close()};
 S.ctx=async(o={})=>{const c=await browser.newContext({viewport:{width:1440,height:900},serviceWorkers:'block',reducedMotion:'reduce',...o});c.setDefaultTimeout(4000);return c};
 S.page=async(c,h)=>{const p=await c.newPage();p.errs=[];p.on('pageerror',e=>p.errs.push(e.message));await p.goto(S.url+'/#/'+h);await p.locator('.cx-comp textarea').first().waitFor();await sleep(700);return p};
 return S}
export const chips=p=>p.locator('.cx-atts .cx-tchip').allInnerTexts();
export const say=async(p,t,key='Enter')=>{await p.locator('.cx-comp textarea').fill(t);if(key)await p.locator('.cx-comp textarea').press(key)};
