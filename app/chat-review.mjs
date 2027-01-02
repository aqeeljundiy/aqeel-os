// Daily chat review (EN-12, owner 19 Nov 2026: "can you see all the sessions on Telegram that Donna or anyone is facing?").
// Once a day, in plain code (no model), every agent's chats of the last 24 h on people's channels are read from its engine
// state.db (read only) and four things are looked for: a person's message nobody answered, an engine "not processed" reply,
// a person saying something is wrong, and the same message stored twice. Each agent with any gets ONE Health item (a stable
// topic, so it updates instead of piling up) that the Fixer picks up like any other; an agent with none is cleared.
// Customer chats stay private: their text is never quoted, only counted; team chats get a few words of the message.
import {execFile} from 'node:child_process';
import path from 'node:path';
import {mkdir} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {readStore,writeStore} from './store.mjs';
import {SYSTEM_ROW} from './escalations.mjs';
import {MIRROR_LABEL} from './team-post.mjs';
import {oneCopy} from './one-copy.mjs';

const CHANNELS=['telegram','whatsapp','slack','discord','signal','email','matrix'];
const TEAM=new Set(['telegram','slack','discord']);   // where the people are the team; elsewhere they may be customers
// each message once: the engine keeps older copies after a context compression (one-copy.mjs, EN-13)
// the post a person replies to stands before their words: it is taken off before the text is cut at 600 characters (24 Dec 2026: a reply to a long
// HANDOFF post was read as unhappy because of the customer's words in that post)
const Q=`import sqlite3,sys,json,time,hashlib,re
c=sqlite3.connect('file:'+sys.argv[1]+'?mode=ro',uri=True,timeout=5)
since=time.time()-float(sys.argv[2])*3600
out=[]
pid='m.platform_message_id' if any(r[1]=='platform_message_id' for r in c.execute('pragma table_info(messages)')) else "''"
sql="select m.session_id,s.source,m.role,m.timestamp,m.content,s.chat_type,PID from messages m join sessions s on s.id=m.session_id where m.timestamp>? and m.role in ('user','assistant') and s.source in (${CHANNELS.map(c=>"'"+c+"'").join(',')}) and ${oneCopy('timestamp>SINCE','m.id')} order by m.session_id,m.timestamp".replace('SINCE',repr(since)).replace('PID',pid)
for sid,src,role,ts,content,ct,mid in c.execute(sql,(since,)):
  out.append([sid,src,role,ts,re.sub(r'\\[Replying to:[\\s\\S]*?"\\]\\s*','',content or '',count=1)[:600] if isinstance(content,str) else '',ct or '',str(mid or ''),hashlib.md5((content or '').encode('utf-8','replace')).hexdigest() if isinstance(content,str) else ''])
print(json.dumps(out))`;

export const NOT_PROCESSED=/request (was|is) not processed|could not (be )?process|something went wrong|an error occurred|I hit an error/i;
export const UNHAPPY=/\b(wrong|broken|broke|ugly|not working|doesn'?t work|still not|you (removed|deleted|broke)|why did you|salah|rusak|(nggak|gak|ga|tidak) bisa|belum bisa|masih belum|kok (belum|gak|nggak|ga))\b/i;
// a person saying they got something wrong themselves is no complaint (20 Nov 2026: "aku salah pesan", I ordered the wrong size)
export const OWN_SLIP=/\b(?:aku|saya|gue|gw|i)\s+(?:yang\s+|was\s+|am\s+)?(?:salah|keliru|wrong)\b/gi;
const clean=t=>String(t||'').replace(/^Gateway message origin[^\n]*\n?(\{[^\n]*\}\s*)?[^\n]*?insufficient\.\s*/,'').replace(/^\[Replying to:[\s\S]*?(?:"\]\s*|$)/,'').replace(/\[aqeelOS\][\s\S]*$/,'').trim();
const compact=/^\[CONTEXT COMPACTION|^\[PRIOR CONTEXT/;
// a message with a picture is stored as "\0json:[parts]": its words, and [picture] for the image (never the image data)
const words=c=>{if(!c.startsWith('\0json:'))return c;try{return JSON.parse(c.slice(6)).map(p=>p?.type==='text'?p.text:'[picture]').join(' ')}catch{return '[a message that could not be read]'}};
// What the person themselves wrote in a stored message, '' when it is not theirs (a notice of the engine, a post of aqeelOS)
export const saidBy=raw=>{const t=typeof raw==='string'?words(raw):'';return compact.test(t)||SYSTEM_ROW.test(t)||t.trimStart().startsWith(MIRROR_LABEL)?'':clean(t)};

// 9 Dec 2026 (Elkiya, report r1e1861686a67): the item said "1 unhappy" but not which chat, and the agent's own run could not open it
// (the customer tools' conversation works only inside a customer run), so Customer Care Support filed a report instead of reading the
// team's complaint in its Telegram group. Each flagged chat (at most 3) now gets a short reference the item names and chat-review.json
// keeps (refs); my_flagged_chat (agent-versions.mjs, flaggedChat below) opens only a chat the agent's own latest review names.
export const chatRef=sid=>'c'+createHash('sha256').update(String(sid)).digest('hex').slice(0,9);
const dbOf=(HERMES_HOME,a)=>a==='default'?path.join(HERMES_HOME,'state.db'):path.join(HERMES_HOME,'profiles',a,'state.db');
// rows: [[session, source, role, ts (s), text, chat type, the channel's message id, md5 of the whole text]] in session and time order. Returns {unanswered, notProcessed, unhappy, doubled, chats, examples, refs}
export function reviewRows(rows,{now=Date.now()/1000,answerWithin=30*60}={}){const r={unanswered:0,notProcessed:0,unhappy:0,doubled:0,chats:new Set(),examples:[]},refs=new Map();
 const ex=(src,kind,text,sid,ts)=>{if(r.examples.length<4)r.examples.push(kind+(TEAM.has(src)&&text?': "'+text.slice(0,70)+(text.length>70?'…':'')+'"':' ('+src+')'));if(!refs.has(sid)&&refs.size<3)refs.set(sid,{ref:chatRef(sid),chat:sid,src,kind,ts})};
 const by=new Map();for(const x of rows||[]){if(!by.has(x[0]))by.set(x[0],[]);by.get(x[0]).push(x)}
 for(const [sid,l] of by){r.chats.add(sid);let prev=null;
  for(let i=0;i<l.length;i++){const [,src,role,ts,raw,ct,mid='',sum='']=l[i];if(compact.test(raw))continue;
   if(role==='assistant'){if(NOT_PROCESSED.test(raw)){r.notProcessed++;ex(src,'not processed','',sid,ts)}prev=null;continue}
   // what aqeelOS itself posted in the team's topic (team-post.mjs MIRROR_LABEL: HANDOFF posts and the like) is no team message (9 Dec 2026,
   // the 8 Dec review counted its own HANDOFF post, "…tool menolak permintaan dan belum bisa…", as an unhappy team chat)
   if(SYSTEM_ROW.test(raw)||String(raw).trimStart().startsWith(MIRROR_LABEL))continue;const t=clean(raw);if(!t)continue;
   // twice = the very same message: the whole text, and the channel's own id where it has one. 24 Dec 2026: only the first 600 characters were
   // compared, so a corrected order form (Telegram sends the edit with the same id) and four forwards with the same opening each counted as a double
   if(prev&&prev.t===t&&Math.abs(ts-prev.ts)<=2&&prev.sum===sum&&(!mid||!prev.mid||mid===prev.mid)){r.doubled++;continue}prev={t,ts,mid,sum};
   if(UNHAPPY.test(t.replace(OWN_SLIP,' '))){r.unhappy++;ex(src,'unhappy',t,sid,ts)}
   const answered=l.slice(i+1).some(y=>y[2]==='assistant'&&y[3]-ts<=answerWithin);
   // a group or channel where the agent is meant to stay quiet unless asked is not "unanswered"
   if(!/group|channel/i.test(ct||'')&&!answered&&now-ts>answerWithin&&!l.slice(i+1).some(y=>y[2]==='user')){r.unanswered++;ex(src,'unanswered',t,sid,ts)}}}
 return {...r,chats:r.chats.size,refs:[...refs.values()]}}

export function summary(name,r){const parts=[r.unanswered&&r.unanswered+' unanswered',r.notProcessed&&r.notProcessed+' "not processed"',r.unhappy&&r.unhappy+' unhappy',r.doubled&&r.doubled+' stored twice'].filter(Boolean);
 return parts.length?{title:name+'\'s chats yesterday: '+parts.join(', '),detail:'From '+r.chats+' chat'+(r.chats===1?'':'s')+' on people\'s channels in the last 24 h. '+(r.refs?.length?'Open '+(r.refs.length>1?'them':'it')+' with my_flagged_chat: '+r.refs.map(x=>x.ref+' ('+x.kind+', '+x.src+')').join(', ')+'. ':'')+r.examples.join('; ')+'. Read the chats, find the cause and fix it; a person\'s unanswered message may still need an answer.'}:null}

export function createChatReview({DATA,HERMES_HOME,python,listAgents,nameOf=a=>a,health,problem=(a,k,t,d)=>health.problem(a,k,t,{topic:k,fix:d}),ok=(a,k)=>health.ok(a,k),log=m=>console.log(m),hourUtc=21,run=null}){
 const F=path.join(DATA,'chat-review.json');
 const read=run||(async(db,hours)=>{const p=await python().catch(()=>null);if(!p)return [];
  return new Promise(res=>execFile(p,['-c',Q,db,String(hours)],{timeout:60000,maxBuffer:5e7},(e,o)=>{try{res(e?[]:JSON.parse(o))}catch{res([])}}))});
 async function once(at=Date.now()){const agents=(await listAgents()).filter(a=>!String(a).includes('--')),out={};
  for(const a of agents){const db=dbOf(HERMES_HOME,a);
   const rows=await read(db,24).catch(()=>[]);const r=reviewRows(rows),s=summary(nameOf(a),r);out[a]={...r,examples:undefined};
   if(s)await problem(a,'chatreview',s.title,s.detail).catch(e=>log('chat review '+a+': '+e.message));else await ok(a,'chatreview').catch(()=>{})}
  await mkdir(DATA,{recursive:true});await writeStore(F,JSON.stringify({at:+at,agents:out},null,1));log('chat review: '+Object.keys(out).length+' agents read');return out}
  // once a day after hourUtc (21 UTC = 04:00 WIB, the quiet hours); called by Health's 5-minute tick (server.mjs), no timer of its own
 async function tick(now=new Date()){if(now.getUTCHours()<hourUtc)return false;const last=(await readStore(F,{}).catch(()=>({})))?.at||0;
  if(new Date(last).toISOString().slice(0,10)===now.toISOString().slice(0,10))return false;await once(now);return true}   // review 21 Nov 2026: store the tick's own time, so a test clock (or a late tick) compares days right
 return {once,tick}}

// my_flagged_chat: a chat the agent's OWN latest review names (its ref), read only from its own state.db: the messages up to the flagged
// one and the 10 after it (within two hours), oldest first, long numbers (phones) hidden. Any other ref (another agent's, an older
// review's) is refused, and nothing is ever sent. No ref: the list it may open.
const hideNumbers=t=>String(t).replace(/\+?\d(?:[\s.-]?\d){9,}/g,m=>'…'+m.replace(/\D/g,'').slice(-3));
export async function flaggedChat({DATA,HERMES_HOME,open=null},agent,ref,{limit=30}={}){
 const refs=(await readStore(path.join(DATA,'chat-review.json'),{}).catch(()=>({})))?.agents?.[agent]?.refs||[];
 const list=()=>refs.map(x=>x.ref+' ('+x.kind+', '+x.src+', '+new Date(x.ts*1000).toISOString().slice(0,16).replace('T',' ')+' UTC)').join('; ');
 if(!String(ref||'').trim())return {text:refs.length?'Chats your daily chat review flagged: '+list()+'. Give one as chat.':'Your latest chat review flagged no chat.'};
 const x=refs.find(y=>y.ref===String(ref).trim());
 if(!x)return {isError:true,text:'Only a chat your own Health item names opens here'+(refs.length?': '+list():' (your latest chat review flagged none)')+'.'};
 let rows;try{const Db=open||(await import('node:sqlite')).DatabaseSync,db=new Db(dbOf(HERMES_HOME,agent),{readOnly:true});
  const q=(w,end)=>db.prepare(`select role,timestamp ts,content from messages where session_id=? and role in ('user','assistant') and ${w} and ${oneCopy('session_id=?')} ${end}`);
  try{rows=[...q('timestamp<=?','order by timestamp desc,id desc limit ?').all(x.chat,x.ts,x.chat,Math.min(50,Math.max(1,Math.round(+limit)||20))).reverse(),
   ...q('timestamp>? and timestamp<=?','order by timestamp,id limit 10').all(x.chat,x.ts,x.ts+2*3600,x.chat)]}finally{db.close()}}
 catch(e){return {isError:true,text:'The chat could not be read: '+e.message}}
 const L=rows.filter(m=>typeof m.content==='string'&&!compact.test(m.content)).map(m=>{const t=m.role==='user'?clean(words(m.content)):words(m.content).trim();
  return t?(Math.abs(m.ts-x.ts)<1e-3?'>> ':'')+new Date(m.ts*1000).toISOString().slice(0,16).replace('T',' ')+' '+(m.role==='user'?'PERSON':'YOU')+': '+hideNumbers(t.slice(0,800)):''}).filter(Boolean);
 return {text:'Chat '+x.ref+' ('+x.src+'), flagged as '+x.kind+'; read only, oldest first, ">>" is the flagged message, times UTC, long numbers hidden:\n'+(L.join('\n')||'No messages left in it.')+'\n\nFix the cause in your own work (instructions, knowledge, skills); this tool sends nothing.'}}
