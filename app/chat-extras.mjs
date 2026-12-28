// Three things AI chat apps have that the chat did not (boards "R6 Thread Group Chat" and "R6 Thread Edit And Memory",
// 21 Dec 2026), the server half:
//  - GET  /ui/chat/pic?agent=&sid=&name=img_….jpg[&dir=<hash>]  a picture a channel sent, from the engine's own saved copy
//  - GET  /ui/chat/people?agent=                   who each sender id in a group chat is (Pairing's approved names)
//  - POST /ui/chat/rewind {agent,sid,turns,text}   take back your own message and what came after, to send it again
//  - GET  /ui/chat/fill?agent=&sid=                about how much of the agent's memory the chat fills
// and two for the chat list (the new version, 23 Dec 2026):
//  - GET  /ui/chat/now                             your own chats that work right now or wait for your answer, and at which step;
//                                                   one that waits for a yes also says what it wants to run (run, req), so the bell can answer
//  - POST /ui/chat/last {agent,sids}               the agent's last words in each chat, for the line under its title
// The engine writes each picture a channel sends to <agent home>/cache/images and puts only "[image 'x' saved at: path]" (since
// December 2026 "[Image attached at: path]", the path of a second copy: cache/documents/native-inputs/<sha256>/<name>)
// in the text; it has no route to show one. The rewind is the engine's own (SessionDB.rewind_to_message, the write
// /undo makes), which refuses while a reply is running; its chat API does not take slash commands, so the app calls it here.
import path from 'node:path';
import {execFile} from 'node:child_process';
import {readFile,realpath,stat} from 'node:fs/promises';
import {homeOf,python as enginePython,readConfig as readCfg,pick as pickKey} from './agentops.mjs';
import {DEFAULTS} from './efficiency.mjs';

const PIC_NAME=/^img_[0-9a-f]{6,64}\.(jpe?g|png|webp|gif)$/i;
const PIC_DIR=/^[0-9a-f]{64}$/,PIC_COPY=/^\w[\w.-]{0,150}\.(jpe?g|png|webp|gif)$/i;
const MIME={jpg:'image/jpeg',jpeg:'image/jpeg',png:'image/png',webp:'image/webp',gif:'image/gif'};
const SID=/^[\w.:-]{1,120}$/;

// read-only: is the picture named in that chat, the chat's channel, and the size of what the agent still remembers
const READ_PY=`import sqlite3,sys,json
c=sqlite3.connect('file:'+sys.argv[1]+'?mode=ro',uri=True,timeout=5);sid=sys.argv[2];pic=sys.argv[3]
s=c.execute("select source from sessions where id=?",(sid,)).fetchone()
if not s: print('null'); sys.exit()
n,t=c.execute("select coalesce(sum(length(coalesce(content,''))+length(coalesce(tool_calls,''))),0),coalesce(sum(case when role='tool' then length(coalesce(content,'')) else length(coalesce(tool_calls,'')) end),0) from messages where session_id=? and coalesce(active,1)=1",(sid,)).fetchone()
has=bool(pic) and c.execute("select 1 from messages where session_id=? and role='user' and instr(content,?)>0 limit 1",(sid,pic)).fetchone() is not None
print(json.dumps({'source':s[0],'chars':n,'tools':t,'pic':has}))`;

// read-only: the agent's last words in each chat asked for
const LAST_PY=`import sqlite3,sys,json
c=sqlite3.connect('file:'+sys.argv[1]+'?mode=ro',uri=True,timeout=5);o={}
for s in json.loads(sys.argv[2]):
  r=c.execute("select substr(content,1,12000) from messages where session_id=? and role='assistant' and coalesce(active,1)=1 and trim(coalesce(content,''))<>'' order by id desc limit 1",(s,)).fetchone()
  if r: o[s]=r[0]
print(json.dumps(o))`;
// one plain line of a reply: no thinking, no code, no tables, no marks; a heading only when there is nothing else
export const oneLine=t=>{let s=String(t||'');try{const j=JSON.parse(s);if(Array.isArray(j))s=j.map(x=>x?.text||'').join('\n')}catch{}
 s=s.replace(/<think>[\s\S]*?(<\/think>|$)/g,'\n').replace(/```[\s\S]*?(```|$)/g,'\n').replace(/^\s*\|.*$/gm,'').replace(/\*Stopped\.\*/g,'');
 const body=s.replace(/^\s*#{1,6}\s.*$/gm,'');if(body.trim())s=body;
 return s.replace(/\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\]/gi,' ').replace(/!?\[([^\]]*)\]\([^)]*\)/g,'$1').replace(/^\s*(#{1,6}|[-*+>]|\d+[.)])\s+/gm,'').replace(/^\s*[-*_]{3,}\s*$/gm,'').replace(/\*\*|__|`|~~/g,'').replace(/\s+/g,' ').trim().slice(0,200)};
// where a reply is, from the copy the app keeps of its events (server.mjs LIVE): the checklist's current line and its number, else the tool at work
export function liveStep(chunks){let now='',step=0,total=0,tool='';
 const txt=Buffer.concat((chunks||[]).slice(-400).map(c=>Buffer.from(c))).toString('utf8').slice(-400000);
 for(const l of txt.split('\n')){if(!l.startsWith('data:')||!/"tool\.(started|completed|failed)"/.test(l))continue;let e;try{e=JSON.parse(l.slice(5))}catch{continue}
  const name=String(e.tool_name||'');
  if(!/^todo/.test(name)){tool=e.type==='tool.started'?name:'';continue}
  let r=e.result??e.args;try{if(typeof r==='string')r=JSON.parse(r)}catch{continue}
  const L=(Array.isArray(r?.todos)?r.todos:[]).filter(x=>x?.status!=='cancelled');if(!L.length)continue;
  const i=L.findIndex(x=>x.status==='in_progress');total=L.length;step=i>=0?i+1:Math.min(total,L.filter(x=>x.status==='completed').length+1);now=i>=0?String(L[i].content||L[i].text||'').slice(0,160):''}
 return {now,step,total,tool:tool.slice(0,80)}}
// what a reply that waits for a yes wants to run: the last approval.request of the same copy, unless it was answered since
export function waitingFor(chunks){let got=null;const s=(v,n)=>typeof v==='string'?v.slice(0,n):'';
 const txt=Buffer.concat((chunks||[]).slice(-400).map(c=>Buffer.from(c))).toString('utf8').slice(-400000);
 for(const l of txt.split('\n')){if(!l.startsWith('data:')||!/"approval\.(request|responded)"/.test(l))continue;let e;try{e=JSON.parse(l.slice(5))}catch{continue}
  if(e.type==='approval.responded')got=null;
  else if(e.type==='approval.request')got={title:s(e.title,200),command:s(e.command,4000),description:s(e.description||e.reason,600),choices:(Array.isArray(e.choices)?e.choices:[]).filter(c=>typeof c==='string').slice(0,8).map(c=>c.slice(0,20)),request_id:s(e.request_id,200)}}
 return got}

// the engine's own rewind, after checking the turn it would take back is the one the person picked
const REWIND_PY=`import sys,json,re
from pathlib import Path
from hermes_state import SessionDB
db=SessionDB(Path(sys.argv[1]));sid=sys.argv[2];n=int(sys.argv[3]);want=sys.argv[4]
# the app shows a message without what it added itself: the chat it carries on, the tools picked for it and the files' lines
bare=lambda t:re.sub(r'\\n?\\[Attached file: [^\\]]+\\]','',re.sub(r'^\\[Use these tools for this: [^\\]]*\\]\\s*','',re.sub(r'\\s*\\[This carries on the chat [^\\]]*\\]\\s*$','',t or '')))
norm=lambda t:re.sub(r'\\s+',' ',bare(t)).strip()[:200]
def text(m):
  c=m.get('content') or m.get('api_content')
  if isinstance(c,list): c=' '.join(x.get('text','') for x in c if isinstance(x,dict))
  return c or ''
# every user row the agent still sees: the engine marks messages sent through its API as its own kind, which its
# "undo the last turn" skips, so the turn is found here and taken back by its row (rewind_to_message, the same
# write with the same locks: never while a reply runs, never if the chat changed since it was read)
users=[m for m in db.get_messages_as_conversation(sid,include_row_ids=True) if m.get('role')=='user' and isinstance(m.get('_row_id'),int)]
if n<1 or n>len(users): print(json.dumps({'error':'That message is no longer in the chat.'})); sys.exit()
if norm(text(users[-n]))!=norm(want): print(json.dumps({'error':'The chat changed. Load it again and try once more.'})); sys.exit()
try: o=db.rewind_to_message(sid,users[-n]['_row_id'],expected_active_ids=db.get_active_message_ids(sid))
except Exception as e: print(json.dumps({'error':str(e)[:200] or 'The engine did not take it back.'})); sys.exit()
print(json.dumps({'ok':True,'count':int((o or {}).get('rewound_count',0)),'turns':n}))`;

// LIVE, secretAsks, browserAsks: the server's running replies, and the agents' open requests for a secret or a browser
// engineDir: where the engine's code is (found from its venv when not given); DASH and TOKEN: the dashboard API, for Pairing
export function createChatExtras({LIVE=new Map(),secretAsks=new Map(),browserAsks=new Map(),live=()=>[...LIVE],asks=()=>[...secretAsks.values(),...[...browserAsks.values()].map(x=>({base:x.base,kind:'browser',label:x.task}))],python=enginePython,readConfig=readCfg,pick=pickKey,users,send,readBody,DASH,TOKEN,engineDir=null,dashApi=p=>fetch(DASH+'/api'+p,{signal:AbortSignal.timeout(15000),headers:{'x-hermes-session-token':TOKEN}}).then(r=>r.ok?r.json():{}),log=m=>console.log(m)}){
 const run=(code,args,cwd)=>python().then(py=>py?new Promise(r=>execFile(py,['-c',code,...args],{timeout:20000,cwd},(e,o)=>{try{r(e?null:JSON.parse(o))}catch{r(null)}})):null);
 // the person may use this agent and, unless an admin, this chat (the same gate as reading its messages)
 const mayAgent=(u,a)=>!users.gate(u,'/gapi/api/model/options','GET',new URLSearchParams(),a);
 const mayChat=(u,a,sid)=>users.isAdmin(u)||(mayAgent(u,a)&&!users.gate(u,'/gapi/api/sessions/'+encodeURIComponent(sid)+'/messages','GET',new URLSearchParams(),a));
 const isAgent=async a=>/^[\w-]{1,64}$/.test(a)&&(a==='default'||!!await stat(homeOf(a)).catch(()=>null));

 return async function routes(req,res,p,url,u){
  if(!p.startsWith('/ui/chat/'))return false;
  const q=url.searchParams,a=String(q.get('agent')||'');
  if(req.method==='GET'&&p==='/ui/chat/pic'){const sid=String(q.get('sid')||''),name=String(q.get('name')||''),sub=String(q.get('dir')||'');
   if(!await isAgent(a)||!SID.test(sid)||!(sub?PIC_DIR.test(sub)&&PIC_COPY.test(name):PIC_NAME.test(name)))return send(res,400,{error:'Not a picture of a chat.'}),true;
   if(!mayChat(u,a,sid))return send(res,403,{error:'Not your chat.'}),true;
   const r=await run(READ_PY,[path.join(homeOf(a),'state.db'),sid,sub?'native-inputs/'+sub+'/'+name:name]);
   if(!r?.pic)return send(res,404,{error:'That picture is not in this chat.'}),true;
   const inDir=async(...d)=>{const dir=path.join(homeOf(a),'cache',...d),[rd,f]=await Promise.all([realpath(dir).catch(()=>''),realpath(path.join(dir,name)).catch(()=>'')]);return rd&&f&&path.dirname(f)===rd?f:''};
   // the second copy goes first when the engine clears its cache; its first copy has the same random name
   const rf=(sub&&await inDir('documents','native-inputs',sub))||(PIC_NAME.test(name)&&await inDir('images'));
   if(!rf)return send(res,404,{error:'The box no longer has that picture.'}),true;
   const buf=await readFile(rf);
   return send(res,200,buf,{'content-type':MIME[name.split('.').pop().toLowerCase()],'cache-control':'private, max-age=86400','x-content-type-options':'nosniff','content-security-policy':"default-src 'none'"}),true}
  // your own replies only (the same rule as /ui/live). An agent's request for a secret carries no chat, so it marks your running chat with that agent
  if(req.method==='GET'&&p==='/ui/chat/now'){const ask=asks().filter(x=>mayAgent(u,x.base)),out=[];
   for(const [k,r] of live()){if(r.done||r.user!==u.id)continue;const i=k.indexOf('|'),ag=k.slice(0,i),sid=k.slice(i+1),sec=ask.find(x=>x.base===ag.split('--')[0]);
    out.push({agent:ag,sid,state:r.asking||sec?'you':'run',ask:r.asking?'approve':sec?sec.kind||'secret':'',label:sec&&!r.asking?String(sec.label||'').slice(0,140):'',since:r.t,...liveStep(r.chunks),...(r.asking&&r.runId?{run:r.runId,req:waitingFor(r.chunks)}:{})})}
   return send(res,200,{chats:out}),true}
  if(req.method==='POST'&&p==='/ui/chat/last'){let b={};try{b=JSON.parse(await readBody(req,16384)||'{}')}catch{}
   const ag=String(b.agent||'');if(!await isAgent(ag)||!mayAgent(u,ag))return send(res,403,{error:'Not your agent.'}),true;
   const sids=[...new Set((Array.isArray(b.sids)?b.sids:[]).map(String))].filter(s=>SID.test(s)).slice(0,80).filter(s=>mayChat(u,ag,s));
   const r=sids.length?await run(LAST_PY,[path.join(homeOf(ag),'state.db'),JSON.stringify(sids)]):{};
   return send(res,200,{last:Object.fromEntries(Object.entries(r||{}).map(([k,t])=>[k,oneLine(t)]).filter(x=>x[1]))}),true}
  if(req.method==='GET'&&p==='/ui/chat/people'){
   if(!await isAgent(a)||!mayAgent(u,a))return send(res,403,{error:'Not your agent.'}),true;
   const out={};try{for(const x of (await dashApi('/pairing?profile='+encodeURIComponent(a))).approved||[])if(x.user_id&&x.user_name)out[String(x.user_id)]=String(x.user_name).slice(0,60)}catch{}
   return send(res,200,{names:out}),true}
  if(req.method==='GET'&&p==='/ui/chat/fill'){const sid=String(q.get('sid')||'');
   if(!await isAgent(a)||!SID.test(sid)||!mayChat(u,a,sid))return send(res,403,{error:'Not your chat.'}),true;
   const r=await run(READ_PY,[path.join(homeOf(a),'state.db'),sid,'']);if(!r)return send(res,404,{error:'No such chat.'}),true;
   const c=await readConfig(a).catch(()=>null),limit=Number(c&&pick(c,'compression.threshold_tokens'))||DEFAULTS['compression.threshold_tokens'];
   // about 4 characters a token: an estimate, so the page says "about"
   return send(res,200,{tokens:Math.round(r.chars/4),tools:Math.round(r.tools/4),limit}),true}
  if(req.method==='POST'&&p==='/ui/chat/rewind'){let b={};try{b=JSON.parse(await readBody(req,65536)||'{}')}catch{}
   const ag=String(b.agent||''),sid=String(b.sid||''),n=Math.floor(Number(b.turns)),text=String(b.text||'');
   if(!await isAgent(ag)||!SID.test(sid)||!(n>=1&&n<=200))return send(res,400,{error:'Not a message of a chat.'}),true;
   if(!mayChat(u,ag,sid))return send(res,403,{error:'Not your chat.'}),true;
   const db=path.join(homeOf(ag),'state.db'),info=await run(READ_PY,[db,sid,'']);
   // only chats in this app: a channel's chat is the channel's record of what was said
   if(info?.source!=='api_server')return send(res,400,{error:'Only chats in this app can be changed.'}),true;
   // the engine's code sits in the workspace beside its venv (…/environments/<id>/workspace); elsewhere it is on the path
   const py=await python(),ws=engineDir||(py&&path.join(path.dirname(path.dirname(path.dirname(py))),'workspace')),r=await run(REWIND_PY,[db,sid,String(n),text],ws&&await stat(path.join(ws,'hermes_state.py')).catch(()=>null)?ws:undefined);
   if(!r)return send(res,500,{error:'The engine did not take it back.'}),true;
   if(r.error)return send(res,409,{error:r.error}),true;
   log('chat '+ag+'/'+sid+': '+(u.name||u.id)+' took back '+r.turns+' message(s) to send again');
   return send(res,200,{ok:true,removed:r.count}),true}
  return false}
}
