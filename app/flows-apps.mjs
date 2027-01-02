// Flows (2 Jan 2027). Never list tools through the bridge or connAccounts.toolsOf: a cache miss starts a server.
// rows() = connections.list().rows, catalog() = connectors.plan().catalog, channels(agent) = channels.list().channels
// or that agent's platforms. called(flowId,startId) checks starts.sample. tools(agent,app) is cache ONLY, or pass
// homeOf and readConfig to read the engine's kept list once per agent. Nothing here grants access at run time.
import {readFile} from 'node:fs/promises';
import path from 'node:path';
import {needsOf,findStep} from './flows-shape.mjs';
import {GOOGLE_TOOL_NAMES} from './google-tools.mjs';
import {scriptServers} from './tool-bridge.mjs';
import {canOf} from './connections.mjs';
import {productOf} from './flows-words.mjs';
import {blockedTools,providerOf} from './connected-accounts.mjs';

const STATES={connected:['Connected','ok'],waiting:['Waits for the first call','cau','Copy Address'],connect:['Not connected','cau','Connect'],
 access:['No access','cau','Give Access'],signin:['Signed out','neg','Sign In Again'],off:['Switched off','neg','Switch On'],none:['Not available','quiet','Ask in Chat']};
export function need(app,name,state){const [label,tone,button]=STATES[state];return {app,name,state,label,tone,button:button?{label:button,act:state}:null}}
const key=s=>s.toLowerCase(),valid=s=>typeof s==='string'&&/^[a-z0-9][\w.-]{0,63}$/i.test(s)&&!/^aqeelos-/i.test(s);
const array=v=>Array.isArray(v)?v:[];
const read=async fn=>{try{return await fn()}catch{return null}};
const toolsOf=l=>[...new Set(array(l).map(t=>typeof t==='string'?t:t?.name).filter(s=>typeof s==='string'&&/^[\w.:-]{1,120}$/.test(s)))];
function stateOf(r,u){
 if(!u)return 'access';
 if(r.paused||u.off||u.level==='off'||r.status==='paused'||r.status==='off')return 'off';
 // Connections can mark an entire row signed out because a different agent lost its sign-in.
 if(u.signed===false||r.status==='signin'&&!(u.signed&&r.users.some(x=>x?.id!==u.id&&x?.signed===false)))return 'signin';
 return r.status==='connected'||r.status==='signin'?'connected':'connect'}
function channelState(c){
 if(c.paused||['paused','off','disabled'].includes(c.state))return 'off';
 if(c.needs_link||['signed-out','signin'].includes(c.state))return 'signin';
 if(c.configured===false&&c.state!=='connected')return 'connect';
 if(c.enabled===false)return 'off';
 if(c.state==='connected')return 'connected';
 return ['none','access','waiting','connect'].includes(c.state)?c.state:c.configured||c.error?'off':'connect'}

export function createFlowApps({rows,channels,catalog,called,tools,names,now=Date.now,homeOf,readConfig}){
 const AGAIN=4000,cache=new Map(),name=app=>names?.app?.(app)||app;
 async function collect(agent){
  const [r,c,cat]=await Promise.all([read(()=>rows()),read(()=>channels(agent)),read(()=>catalog())]);
  const apps=new Map(),ch=new Map(),order=['none','connect','access','off','signin','connected'];
  function add(map,app,state,level){
   if(!valid(app))return;
   const k=key(app),old=map.get(k);if(old&&order.indexOf(old.state)>=order.indexOf(state))return;
   map.set(k,{app,name:name(app),state,level})}
  for(const x of array(cat?.catalog??cat))add(apps,typeof x==='string'?x:x?.name,'connect');
  for(const row of array(r?.rows??r)){
   if(!['mcp','google'].includes(row?.kind))continue;
   const u=array(row.users).find(x=>x?.id===agent);
   add(apps,row.kind==='google'?'google':row.id,stateOf(row,u),u?.level)}
  for(const x of array(c?.channels??c?.platforms??c)){
   if(!x||x.agent&&x.agent!==agent)continue;
   const id=x.platform||x.id;if(!['api_server','webhook'].includes(id))add(ch,id,channelState(x))}
  apps.set('web',{app:'web',name:name('web'),state:'connected'});
  const useCache=[...apps.values()].some(x=>x.state==='connected'&&!['google','web'].includes(x.app));
  const [cfg,kept]=useCache?await Promise.all([read(()=>readConfig?.(agent)),read(async()=>!tools&&homeOf&&JSON.parse(await readFile(path.join(homeOf(agent),'cache','mcp_schema_cache.json'),'utf8')))]):[];
  const allowed=new Set(scriptServers(cfg));
  const list=await Promise.all([...apps.values()].map(async({app,name,state,level})=>{
   const row={app,name,state,tools:[]};if(state!=='connected')return row;
   if(app==='web')row.tools=['get','post'];
   else if(app==='google')row.tools=[...GOOGLE_TOOL_NAMES];
   else{
    if(readConfig&&!allowed.has(app))return {...row,state:cfg?'off':'none'};
    const policy=cfg?.mcp_servers?.[app]?.tools,all=toolsOf(tools?await read(()=>tools(agent,app)):kept?.[app]?.tools);
    const blocked=new Set([...array(policy?.exclude),...blockedTools(all,canOf(level),providerOf(app).id)]);
    row.tools=all.filter(t=>!blocked.has(t)&&(!Array.isArray(policy?.include)||policy.include.includes(t)))}
   return row}));
  return [...[...ch.values()].map(({app,name,state})=>({app,name,state,channel:true,tools:[]})),...list]}
 // age: how old the answer may be. An app that is fine is asked again after half a minute, one that somebody is signing in to right now much sooner.
 async function list(agent,age=30000){
  if(typeof agent!=='string'||!/^[a-z0-9][a-z0-9_-]{0,63}$/.test(agent))return [];
  let item=cache.get(agent);
  if(!item||now()-item.at>=age){item={at:now(),result:collect(agent)};cache.set(agent,item)}
  return structuredClone(await item.result)}
 async function needs(flow,age){
  const all=await list(flow.agent,age);
  const rows=await Promise.all(needsOf(flow).map(async({app,at,tools})=>{
   const found=all.filter(x=>key(x.app)===key(app)),channel=found.find(x=>x.channel),server=found.find(x=>!x.channel);
   // A webhook proves only that particular start works. It cannot turn an unrelated connection green.
   const states=await Promise.all(at.map(async id=>{
    const s=findStep(flow,id);
    if(s?.on==='webhook')return flow.id&&await read(()=>called(flow.id,id))?'connected':'waiting';
    if(s?.on==='rows'||s?.do==='look'||s?.tool)return server?.state||'none';
    return (channel||server)?.state||'none'}));
   const products=[...new Set(tools.map(t=>productOf(app,t)))];
   return need(app,app==='google'&&products.length>1?'Google':products[0]!=='Google Sheets'&&products[0]||found[0]?.name||name(app),states.find(s=>s!=='connected'&&s!=='waiting')||states.find(s=>s==='waiting')||'connected')}));
  return age||now()-cache.get(flow.agent)?.at<AGAIN||rows.every(x=>['connected','waiting'].includes(x.state))?rows:needs(flow,AGAIN)}
 // Something just went wrong there: the next question reads it again.
 const forget=agent=>{cache.delete(agent)};
 return {list,needs,forget}}
