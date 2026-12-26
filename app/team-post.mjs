// aqeelOS's own posts in an agent's Telegram group (HANDOFF, PAID ORDER, NO REPLY SENT, posting-limit notes), sent with the agent's
// bot, and kept in that topic's conversation (owner, 14 Nov 2026: "sometimes it feels like it doesn't really know the context on
// the other topics"). Telegram never shows a bot its own messages, so these posts were in no topic's history: the agent saw a
// team member's answer in the Questions topic without the handoff it answered, and the other topics' digest (engine patch
// 2026-11-11-telegram-cross-topic-digest) could not show them either. After Telegram confirms a post, it is added to the topic's
// session with the engine's own mirror (gateway/mirror.py mirror_to_session), as a user-role note marked as aqeelOS's, the way
// the engine mirrors its own deliveries. A topic with no conversation yet gets nothing (the engine starts it with the next message);
// a mirror that fails never fails the post.
import {neverLeft} from './send-once.mjs';import {execFile} from 'node:child_process';
import {readFile} from 'node:fs/promises';
import path from 'node:path';
import {homeOf as agentHome} from './agentops.mjs';

export const MIRROR_LABEL='[Posted in this topic by aqeelOS, for the team; you did not write it]';
// every line quoted, and an end line: the engine joins a kept message with the person's next one into one text, and a line of a customer or
// of another agent in it would read as the person's own words (26 Dec 2026)
const quoted=t=>String(t||'').split(/\r\n|[\n\r\v\f\u0085\u2028\u2029]/).map(l=>'> '+l).join('\n')+'\n[End of that message]';
// runs in the engine's own Python, with the agent's home as HERMES_HOME so the agent's own session store is used.
// The input travels in the environment (AQ_MIRROR), not on stdin (21 Nov 2026): the first time the engine meets an agent's home
// it prepares it and starts the script again in a fresh interpreter, and stdin was already read by then, so the second run got
// nothing and failed with "JSONDecodeError ... (char 0)". On Elkiya that lost every post since 14 Nov (76 logged, none kept).
// The environment and HERMES_HOME are set before the start, so a restarted run sees the same input.
export const MIRROR_PY=`import json,os,sys
d=json.loads(os.environ['AQ_MIRROR'])
os.environ['HERMES_HOME']=d['home']
sys.path.insert(0,d['src'])
from gateway.mirror import mirror_to_session
pf=d.get('platform') or 'telegram'
th=str(d.get('thread') or '')
# a Telegram group without a topic given means its General topic (kept as none or 1), never the newest of its topics;
# a Slack channel without a thread means the channel itself, never its newest thread
tries=[th] if th else ['','1'] if pf=='telegram' and str(d['chat']).startswith('-') else [''] if pf=='slack' and not str(d['chat']).startswith('D') else [None]
ok=any(mirror_to_session(pf,str(d['chat']),d['text'],source_label='aqeelos',thread_id=t,role='user') for t in tries)
if not ok and pf=='whatsapp' and not str(d['chat']).endswith('@g.us'):
    # a number approved under Pairing, while the chat is kept under WhatsApp's own id: the person's open chat, by their number
    import sqlite3
    n=''.join(c for c in str(d['chat']).split('@')[0].split(':')[0] if c.isdigit())
    r=n and sqlite3.connect('file:'+os.path.join(d['home'],'state.db')+'?mode=ro',uri=True).execute("SELECT id FROM sessions WHERE source='whatsapp' AND chat_type='dm' AND end_reason IS NULL AND (user_id LIKE ? OR user_id LIKE ?) ORDER BY started_at DESC LIMIT 1",(n+'@%',n+':%')).fetchone()
    ok=bool(r) and mirror_to_session(pf,str(d['chat']),d['text'],source_label='aqeelos',role='user',session_id=r[0])
print('mirrored' if ok else 'no-session')`;

export function createTeamPost({HERMES_HOME,homeOf=agentHome,live=true,python=async()=>null,fetchFn=(...a)=>fetch(...a),run=execFile,log=m=>console.log(m),wait=ms=>new Promise(r=>setTimeout(r,ms))}){
 const token=async a=>{const t=await readFile(path.join(HERMES_HOME,'profiles',a,'.env'),'utf8').catch(()=>'');return (/^TELEGRAM_BOT_TOKEN=["']?([^"'\s]+)/m.exec(t)||[])[1]||''};
 // into the topic's conversation (or another app's chat, kept() below); resolves 'mirrored', 'no-session' or 'failed', never throws
 async function mirror(a,chatId,threadId,text,{platform='telegram',label=MIRROR_LABEL}={}){try{const py=await python();if(!py)return 'failed';
  const input=JSON.stringify({home:homeOf(a),src:path.join(HERMES_HOME,'hermes-agent'),chat:String(chatId),thread:threadId??null,platform,text:label+'\n'+quoted(String(text||'').slice(0,4000))});
  const env={...process.env,HERMES_HOME:homeOf(a),AQ_MIRROR:input,HERMES_DISABLE_LAZY_INSTALLS:'1'};   // no prepare-and-restart: run in the engine Python the app already checked
  const out=await new Promise(res=>{const c=run(py,['-I','-c',MIRROR_PY],{timeout:60000,maxBuffer:1e6,env},(e,o,er)=>res(e?'failed: '+(e.killed?'stopped after 60 s':String(er||e.message).trim().split('\n').slice(-1)[0]):String(o||'').trim().split('\n').pop()));c?.stdin?.end()});
  if(!/^(mirrored|no-session)$/.test(out))log('team post: not kept in the topic\'s conversation for '+a+' ('+String(out).slice(0,160)+')');return /^(mirrored|no-session)$/.test(out)?out:'failed'}
  catch(e){log('team post: not kept in the topic\'s conversation for '+a+' ('+e.message+')');return 'failed'}}
 // the post; its message id once Telegram confirmed it. false: not sent, may be tried again. null: Telegram did not answer, so it may be there
 // already and must not be sent again (27 Dec 2026, send-once.mjs). preview:false turns link previews off.
 async function send(a,chatId,threadId,text,{preview=true}={}){const tok=await token(a);if(!tok||!live)return false;
  const body=JSON.stringify({chat_id:chatId,...(threadId?{message_thread_id:Number(threadId)}:{}),text:String(text).slice(0,4000),...(preview?{}:{disable_web_page_preview:true})});
  let unsure=false;const once=async()=>{const r=await fetchFn('https://api.telegram.org/bot'+tok+'/sendMessage',{method:'POST',headers:{'content-type':'application/json'},body,signal:AbortSignal.timeout(30000)}).catch(e=>{unsure=!neverLeft(e);return null});
   return [r,r?await r.json().catch(()=>({})):{}]};
  let [r,j]=await once();
  // Telegram asked to wait (9 Dec 2026: a paid order's second forward, a second after the first, got "429 ... retry after 10" and was lost): wait as asked, once
  const after=Number(j?.parameters?.retry_after)||0;
  if(r?.status===429&&after>0&&after<=60){log('team post: '+a+' to '+chatId+(threadId?' topic '+threadId:'')+' waits '+after+' s as Telegram asked');await wait(after*1000+250);[r,j]=await once()}
  // Telegram's own reason when it refuses (7 Dec 2026: a paid order "not forwarded to … topic 3" said nothing more)
  if(!r?.ok||!j.ok){log('team post: '+a+' to '+chatId+(threadId?' topic '+threadId:'')+' refused: '+String(r?(r.status+' '+(j.description||'')):'no answer').slice(0,200));return unsure||r?.status>=500||(r?.ok&&j.ok!==false)?null:false}
  mirror(a,chatId,threadId,text);   // not awaited: the post is done; keeping it in the conversation follows
  return j.result?.message_id||true}
 // a message sent through relay.mjs, kept in the chat it went to (26 Dec 2026: "do the second one" reached a chat that did not hold the list).
 // by: 'agent' when an agent wrote it (from, on the channel of owner), else aqeelOS itself. The engine plugin aqeelos-memory knows this first line.
 async function kept({owner,platform,chat,text,from,by,nameOf:nm=x=>x}){const [c,t]=platform==='telegram'?String(chat).split(':'):[String(chat),null];
  const who=by!=='agent'?'aqeelOS; you did not write it':!from||from===owner?'you, from another chat or a schedule':String(nm(from)).replace(/[\[\]\n]/g,' ')+', through your channel; you did not write it';
  return mirror(owner,c,t||null,String(text||'').slice(0,by==='agent'?4000:600),{platform,label:'[Sent in this chat by '+who+']'})}
 return {send,mirror,kept}}
