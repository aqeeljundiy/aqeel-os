// Three things AI chat apps have that the chat did not (boards "R6 Thread Group Chat" and "R6 Thread Edit And Memory",
// 21 Dec 2026), the server half:
//  - GET  /ui/chat/pic?agent=&sid=&name=img_….jpg  a picture a channel sent, from the engine's own saved copy
//  - GET  /ui/chat/people?agent=                   who each sender id in a group chat is (Pairing's approved names)
//  - POST /ui/chat/rewind {agent,sid,turns,text}   take back your own message and what came after, to send it again
//  - GET  /ui/chat/fill?agent=&sid=                about how much of the agent's memory the chat fills
// The engine writes each picture a channel sends to <agent home>/cache/images and puts only "[image 'x' saved at: path]"
// in the text; it has no route to show one. The rewind is the engine's own (SessionDB.rewind_to_message, the write
// /undo makes), which refuses while a reply is running; its chat API does not take slash commands, so the app calls it here.
import path from 'node:path';
import {execFile} from 'node:child_process';
import {readFile,realpath,stat} from 'node:fs/promises';
import {homeOf,python as enginePython,readConfig as readCfg,pick as pickKey} from './agentops.mjs';

const PIC_NAME=/^img_[0-9a-f]{6,64}\.(jpe?g|png|webp|gif)$/i;
const MIME={jpg:'image/jpeg',jpeg:'image/jpeg',png:'image/png',webp:'image/webp',gif:'image/gif'};
const SID=/^[\w.:-]{1,120}$/;

// read-only: is the picture named in that chat, the chat's channel, and the size of what the agent still remembers
const READ_PY=`import sqlite3,sys,json
c=sqlite3.connect('file:'+sys.argv[1]+'?mode=ro',uri=True,timeout=5);sid=sys.argv[2];pic=sys.argv[3]
s=c.execute("select source from sessions where id=?",(sid,)).fetchone()
if not s: print('null'); sys.exit()
n,t=c.execute("select coalesce(sum(length(coalesce(content,''))+length(coalesce(tool_calls,''))),0),coalesce(sum(case when role='tool' then length(coalesce(content,'')) else length(coalesce(tool_calls,'')) end),0) from messages where session_id=? and coalesce(active,1)=1",(sid,)).fetchone()
has=bool(pic) and c.execute("select 1 from messages where session_id=? and role='user' and content like ? limit 1",(sid,'%'+pic+'%')).fetchone() is not None
print(json.dumps({'source':s[0],'chars':n,'tools':t,'pic':has}))`;

// the engine's own rewind, after checking the turn it would take back is the one the person picked
const REWIND_PY=`import sys,json,re
from pathlib import Path
from hermes_state import SessionDB
db=SessionDB(Path(sys.argv[1]));sid=sys.argv[2];n=int(sys.argv[3]);want=sys.argv[4]
norm=lambda t:re.sub(r'\\s+',' ',t or '').strip()[:200]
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

// engineDir: where the engine's code is (found from its venv when not given); DASH and TOKEN: the dashboard API, for Pairing
export function createChatExtras({python=enginePython,readConfig=readCfg,pick=pickKey,users,send,readBody,DASH,TOKEN,engineDir=null,dashApi=p=>fetch(DASH+'/api'+p,{signal:AbortSignal.timeout(15000),headers:{'x-hermes-session-token':TOKEN}}).then(r=>r.ok?r.json():{}),log=m=>console.log(m)}){
 const run=(code,args,cwd)=>python().then(py=>py?new Promise(r=>execFile(py,['-c',code,...args],{timeout:20000,cwd},(e,o)=>{try{r(e?null:JSON.parse(o))}catch{r(null)}})):null);
 // the person may use this agent and, unless an admin, this chat (the same gate as reading its messages)
 const mayAgent=(u,a)=>!users.gate(u,'/gapi/api/model/options','GET',new URLSearchParams(),a);
 const mayChat=(u,a,sid)=>users.isAdmin(u)||(mayAgent(u,a)&&!users.gate(u,'/gapi/api/sessions/'+encodeURIComponent(sid)+'/messages','GET',new URLSearchParams(),a));
 const isAgent=async a=>/^[\w-]{1,64}$/.test(a)&&(a==='default'||!!await stat(homeOf(a)).catch(()=>null));

 return async function routes(req,res,p,url,u){
  if(!p.startsWith('/ui/chat/'))return false;
  const q=url.searchParams,a=String(q.get('agent')||'');
  if(req.method==='GET'&&p==='/ui/chat/pic'){const sid=String(q.get('sid')||''),name=String(q.get('name')||'');
   if(!await isAgent(a)||!SID.test(sid)||!PIC_NAME.test(name))return send(res,400,{error:'Not a picture of a chat.'}),true;
   if(!mayChat(u,a,sid))return send(res,403,{error:'Not your chat.'}),true;
   const r=await run(READ_PY,[path.join(homeOf(a),'state.db'),sid,name]);
   if(!r?.pic)return send(res,404,{error:'That picture is not in this chat.'}),true;
   const dir=path.join(homeOf(a),'cache','images'),[rd,rf]=await Promise.all([realpath(dir).catch(()=>''),realpath(path.join(dir,name)).catch(()=>'')]);
   if(!rd||!rf||path.dirname(rf)!==rd)return send(res,404,{error:'The box no longer has that picture.'}),true;
   const buf=await readFile(rf);
   return send(res,200,buf,{'content-type':MIME[name.split('.').pop().toLowerCase()],'cache-control':'private, max-age=86400','x-content-type-options':'nosniff','content-security-policy':"default-src 'none'"}),true}
  if(req.method==='GET'&&p==='/ui/chat/people'){
   if(!await isAgent(a)||!mayAgent(u,a))return send(res,403,{error:'Not your agent.'}),true;
   const out={};try{for(const x of (await dashApi('/pairing?profile='+encodeURIComponent(a))).approved||[])if(x.user_id&&x.user_name)out[String(x.user_id)]=String(x.user_name).slice(0,60)}catch{}
   return send(res,200,{names:out}),true}
  if(req.method==='GET'&&p==='/ui/chat/fill'){const sid=String(q.get('sid')||'');
   if(!await isAgent(a)||!SID.test(sid)||!mayChat(u,a,sid))return send(res,403,{error:'Not your chat.'}),true;
   const r=await run(READ_PY,[path.join(homeOf(a),'state.db'),sid,'']);if(!r)return send(res,404,{error:'No such chat.'}),true;
   const c=await readConfig(a).catch(()=>null),limit=Number(c&&pick(c,'compression.threshold_tokens'))||100000;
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
