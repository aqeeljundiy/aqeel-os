// A location in the sidebar is navigation only. The receiver is always an individual
// authorized session, and a private follow-up belongs to one viewer and one exact route.
import {redact} from './redact.mjs';
import path from 'node:path';
import {setImmediate as yieldToIO} from 'node:timers/promises';
import {readFile} from 'node:fs/promises';
import {readStore,updateStore} from './store.mjs';
import {readChatNames} from './kirimdev-agent.mjs';
import {channelInfo,needsLabel} from './v3/pages/chat-title.js';

const runs=new Set(['cron','api_server_runs','tool','acp','webhook','oneshot','hermes_flow','vulcan_delegate']);
const apps={whatsapp:'WhatsApp',whatsapp_cloud:'WhatsApp Business',telegram:'Telegram',slack:'Slack',discord:'Discord',email:'Email',signal:'Signal',matrix:'Matrix',teams:'Teams',sms:'SMS',wechat:'WeChat',line:'LINE',mattermost:'Mattermost'};
const customer=/^kirimdev-[a-f0-9]{64}$/;
const safe=value=>{const v=redact(value);return typeof value==='string'&&/\p{L}/u.test(v)&&!/@|:\/\/|(?:\d[\s().+-]*){7}|\b[A-Za-z0-9_-]{32,}\b/.test(v)?v.replace(/\s+/g,' ').trim().slice(0,96):''};
const parse=v=>{try{const o=JSON.parse(v);return o&&typeof o==='object'?o:{}}catch{return {}}};
const str=v=>typeof v==='string'||typeof v==='number'?String(v).trim():'';
const newest=(a,b)=>b.last_active-a.last_active||b.started_at-a.started_at||b.id.localeCompare(a.id);
const boundary=r=>r==='compression'?'Compressed':r==='session_reset'?'Reset':r==='suspended'?'Suspended':'';
const clean=t=>redact(t).replace(/\[This carries on the chat [\s\S]*$/,'').replace(/^\[Use these tools for this:[^\]]*\]\s*/,'')
 .replace(/\[(?:Attached file:|Image attached|image '|screenshot|aqeelOS)[^\]]*\]?/gi,' ').replace(/\[[^\]|\n]{1,64}\|\d{3,20}\]\s*/g,'').trim();
function task(text,oneLine){
 let s=String(text||'');
 if(s.trimStart().startsWith('[')){const a=parse(s);if(Array.isArray(a))s=a.map(x=>typeof x?.text==='string'?x.text:'').join('\n')}
 const t3=/^\s*<t3_code_instructions>/i.test(s);
 if(t3)s=/<\/t3_code_instructions>\s*<user_request>([\s\S]*?)<\/user_request>/i.exec(s)?.[1]||'';
 const t=oneLine(clean(s)).split(/<[^>]+>/)[0].trim();
 return {t3,title:needsLabel({title:t})||/\b(?:password|secret|token|api[-_ ]?key)\s*[:=]/i.test(t)?'':safe(t)};
}

// No session key, no confirmed chat, no trustworthy account scope: leave it alone.
// A transport profile is the receiving bot. Older Telegram/WhatsApp rows use the
// profile's sole native adapter. Never collapse an unknown mailbox or workspace.
function location(s){
 const o=s.origin,src=s.source,chat=str(s.chat_id||o.chat_id),kind=str(s.chat_type||o.chat_type),thread=str(s.thread_id||o.thread_id);
 const account=[s.account_id,o.account_id,o.bot_id,o.phone_number_id,o.mailbox_id,o.line_id].map(str),scope=[s.scope_id,o.scope_id,o.workspace_id,o.team_id,o.guild_id].map(str);
 const direct=['dm','direct','private'].includes(kind)&&!(src==='slack'&&!chat.startsWith('D'));
 const channel=!!Object.hasOwn(apps,src);
 s.place={chat,kind,thread,direct,channel};
 if(!channel||!s.session_key||!chat||!kind||customer.test(s.title))return null;
 if(src==='slack'&&!scope.some(Boolean)||src==='email'&&(!account.some(Boolean)||!thread)||src==='whatsapp_cloud'&&!account.some(Boolean))return null;
 const transport=[s.profile_name||'',s.transport_profile||o.transport_profile||'',account,scope];
 return [src,transport,kind,chat,thread];
}

// Only IDs and parent links go through the same ownership inheritance and
// visibility decision as /hapi/sessions. Never group across a hidden parent.
function index(db,{users,u,agent,sign,scope,sid,oneLine}){
 const columns=t=>new Set(db.prepare('pragma table_info('+t+')').all().map(x=>x.name));
 const c=columns('sessions'),m=columns('messages');
 if(!c.has('id')||!c.has('source')||!m.has('session_id'))throw Error('Unsupported session store');
 const fields='id source created_source session_key chat_id chat_type thread_id display_name origin_json user_id profile_name transport_profile account_id scope_id parent_session_id title title_source message_count started_at ended_at end_reason last_activity_at last_active hidden archived'.split(' ').filter(k=>c.has(k));
 const latest=m.has('timestamp')?'(select max(timestamp) from messages where session_id=s.id)':'null';
 // Read only the ownership graph first. The second pass uses the session primary
 // key and messages(session_id,timestamp), never loading transcripts to sort.
 const graph=db.prepare('select id'+(c.has('parent_session_id')?',parent_session_id':'')+' from sessions').all();
 const filtered=users.filter(u,'/hapi/sessions',{sessions:graph},agent).sessions;
 const visible=new Map(filtered.map(x=>[x.id,x])),byId=new Map(),groups=new Map(),children=new Map();
 const where=['id in (select value from json_each(?))'],params=[JSON.stringify([...visible.keys()])];
 if(sid){
  // History needs the requested platform and potential private follow-ups
  // only. It never pages through other channels or the scheduled-run ledger.
  where.push("(source=(select source from sessions where id=?) or source='api_server')");
  params.push(sid);
 }else if(scope!=='all'){
  const choices=[...runs].filter(src=>scope==='runs'||src!=='acp');
  where.push('source '+(scope==='runs'?'':'not ')+'in ('+choices.map(()=>'?').join(',')+')');
  params.push(...choices);
 }
 for(const f of ['hidden','archived'])if(c.has(f))where.push('coalesce('+f+',0)=0');
 const all=db.prepare('select '+fields.join(',')+','+latest+' as recent from sessions s where '+where.join(' and ')).all(...params);
 const key=(kind,v)=>sign(JSON.stringify(['chat-v1',kind,u.id,agent,v]));
 const read=db.prepare('select substr(content,1,65536) text from messages where session_id=? and role=\'user\' '+(m.has('active')?'and coalesce(active,1)=1 ':'')+'order by id limit 1');
 const first=s=>s.first??=task(read.get(s.id)?.text,oneLine);
 for(const s of all){
  if(!visible.has(s.id)||s.hidden||s.archived||!/^[-\w.:]{1,120}$/.test(s.id))continue;
  s.person=visible.get(s.id).person;s.owner=users.ownerOf(s.id);s.origin=parse(s.origin_json);
  s.last_active=Math.max(+s.last_active||0,+s.started_at||0,+s.last_activity_at||0,+s.recent||0);
  s.message_count=Number(s.message_count)||0;
  s.location=location(s);
  s.kd=customer.test(s.title);
  s.t3=['local','acp','api_server'].includes(s.source)&&(needsLabel({title:s.title})||s.source==='acp'&&first(s).t3);
  s.run=runs.has(s.source)&&!s.t3&&!s.kd;
  s.external=s.kd||s.t3||!['api_server','bot_room','web'].includes(s.source);
  byId.set(s.id,s);
  if(s.parent_session_id)children.set(s.parent_session_id,(children.get(s.parent_session_id)||0)+1);
 }
 for(const s of byId.values()){
  let root=s;
  // Forks and unrelated children are not continuations. Follow only unambiguous
  // compression edges within this viewer's authorized set.
  for(let n=0;n<64;++n){
   const p=byId.get(root.parent_session_id);
   if(!p||p.end_reason!=='compression'||/fork|branch|delegat/i.test(root.created_source||'')||children.get(p.id)!==1||p.owner!==s.owner||p.source!==s.source||p.session_key!==s.session_key)break;
   root=p;
  }
  const identity=[s.owner,s.location||['session',root.id]];
  const k=JSON.stringify(identity);
  let g=groups.get(k);
  if(!g){g={identity,rows:[],routes:new Map(),run:root.run};groups.set(k,g)}
  const route=s.location?s.session_key:root.id;
  if(!g.routes.has(route))g.routes.set(route,[]);
  g.routes.get(route).push(s);g.rows.push(s);s.group=g;
 }
 const ordered=[...groups.values()].filter(g=>sid||scope==='all'||g.run===(scope==='runs')).filter(g=>!g.run||g.rows.some(s=>s.message_count));
 for(const g of ordered)g.rows.sort(newest);
 ordered.sort((a,b)=>newest(a.rows[0],b.rows[0]));
 const bindings=new Map();
 if(sid&&columns('gateway_routing').has('entry_json')){
  for(const r of db.prepare('select session_key,entry_json from gateway_routing').iterate()){
   const entry=parse(r.entry_json);
   bindings.set(r.session_key,bindings.has(r.session_key)||entry.suspended?null:entry.session_id);
  }
 }
 const identify=g=>{
  g.id=key('place',g.identity);
  for(const [route,list] of g.routes){
   const id=key('route',[g.identity,route]);
   list.sort(newest);
   let reset='';
   // A new context after an explicit reset must never reopen an earlier
   // private follow-up. Automatic quiet-gap transitions keep the link.
   for(const s of list.slice().reverse()){
    s.route=id;s.privateKey=reset?key('followup',[id,reset]):id;
    if(s.end_reason==='session_reset')reset=s.id;
    s.active=s.location&&bindings.has(route)?bindings.get(route)===s.id:s===list[0]&&!s.ended_at&&!s.end_reason;
   }
  }
 };
 // Search yields to other requests. Never return cached titles, excerpts or
 // even a sender ordinal if access changed while the scan was in flight.
 const authorized=()=>{
  const current=users.filter(u,'/hapi/sessions',{sessions:graph},agent).sessions;
  return current.length===visible.size&&current.every(x=>visible.has(x.id)&&visible.get(x.id).person===x.person);
 };
 return {byId,ordered,identify,first,active:m.has('active'),authorized};
}

async function labels(home,DATA,teamGroups,agent){
 const names=new Map(),[directory,team,customers]=await Promise.all([
  readFile(path.join(home,'channel_directory.json'),'utf8').then(parse).catch(()=>({})),
  teamGroups?.get(agent).catch(()=>null),DATA?readChatNames(DATA):{}]);
 for(const [src,rows] of Object.entries(directory.platforms||{}))if(Array.isArray(rows))
  for(const row of rows)if(row?.id)names.set(JSON.stringify([src,String(row.id)]),safe(row.name));
 return s=>{
  const {chat,thread,direct}=s.place,o=s.origin;
  if(s.kd)return {title:safe(customers[agent]?.[s.title]?.name)||'WhatsApp contact',context:'WhatsApp / Customer'};
  if(!s.place.channel)return null;
  const app=apps[s.source],named=names.get(JSON.stringify([s.source,chat+(thread?':'+thread:'')]))||names.get(JSON.stringify([s.source,chat]));
  const parent=named||safe(o.chat_name)||safe(s.display_name)||(direct&&safe(o.user_name));
  if(s.source==='telegram'||s.source==='whatsapp')return channelInfo(s,named,team,true);
  if(s.source==='email')return {title:safe(o.subject)||safe(s.display_name)||'Email thread',context:'Email / Thread'};
  const title=parent||app+(direct?' contact':' group');
  return {title:thread?title+' / '+(safe(o.chat_topic)||safe(o.thread_name)||'Unnamed thread'):title,context:app+' / '+(thread?'Thread':direct?'Direct':'Group')};
 };
}

const record=s=>({id:s.id,route:s.route,message_count:s.message_count,last_active:s.last_active,started_at:s.started_at,source:s.kd?'kirimdev':s.source});
function present(s,getLabel,first){
 const g=s.group,info=getLabel(g.rows[0]),manual=g.rows.find(r=>r.title_source==='user'&&r.title&&!r.kd);
 const originalTitle=redact(info?.title),context=redact(info?.context)||(s.t3?'T3 Code':!s.external?'aqeelOS':'');
 const generated=s.t3?first(s).title||'T3 Code chat':originalTitle||safe(clean(s.title))||first(s).title;
 const title=redact(manual?.title)||generated||'Untitled chat';
 return {...record(s),title,title_source:manual?'user':s.title_source,originalTitle,person:s.person,external:s.external,
  listInfo:{title,context:g.ordinal?context+' · '+g.ordinal:context},conversation:g.id,routeCount:g.routes.size,historyCount:g.rows.length};
}
function history(s,getLabel,first){
 const routes=[...s.group.routes.values()].sort((a,b)=>newest(a[0],b[0])).map((list,i)=>{
  const head=list[0];
  return {route:head.route,label:safe(head.origin.user_name)||'Sender '+(i+1),sessions:list.map(r=>({
   ...record(r),boundary:boundary(r.end_reason),active:r.active}))};
 });
 return {...present(s,getLabel,first),routes};
}

// Show only the message a person would see in Chat. Tool calls, thinking, system
// wrappers and credentials are never search material, even as a match count.
function visibleText(raw){
 let text=String(raw||'');
 if(text.trimStart().startsWith('[')){
  const parts=parse(text);
  if(Array.isArray(parts))text=parts.filter(x=>x?.type==='text').map(x=>x.text).join('\n');
 }
 if(/^\s*<t3_code_instructions>/i.test(text))text=/<user_request>([\s\S]*?)<\/user_request>/i.exec(text)?.[1]||'';
 if(/^WHATSAPP (TEST )?CHAT\b/.test(text))text=(/New inbound messages[^\n]*\n([\s\S]*?)(\n\n|$)/.exec(text)?.[1]||'').split('\n').filter(x=>x.startsWith('CUSTOMER: ')).map(x=>x.slice(10)).join(' ');
 if(/^\[(CONTEXT COMPACTION|Earlier conversation summarized|System note from aqeelOS)/i.test(text))return '';
 return clean(text.replace(/<think>[\s\S]*?(<\/think>|$)/gi,' ').replace(/Run key for your tools in this chat:[^\n]*/gi,''))
  .replace(/\s+/g,' ');
}
async function searchVisible(db,{ordered,identify,first,active},getLabel,query,aliases){
 const q=query.trim().toLowerCase(),hits=[],names=new Set(String(aliases||'').split(',').slice(0,24));
 if(q.length<2||q.length>160)return {hits};
 const words=(q.match(/"[^"]+"|[^"\s]+/g)||[]).map(w=>w.replace(/^"|"$/g,'').trim()).filter(Boolean);
 if(!words.length)return {hits};
 const matches=text=>words.every(w=>text.toLowerCase().includes(w));
 // The graph was filtered by the same viewer and session rule as history. Query
 // each permitted id, never a full-text index over other senders' messages.
 const time=db.prepare('pragma table_info(messages)').all().some(c=>c.name==='timestamp')?'timestamp':'null';
 const read=db.prepare('select id,'+time+' as stamp,substr(content,1,65537) as text from messages where session_id=? and role in (\'user\',\'assistant\') '+
  (active?'and coalesce(active,1)=1 ':'')+'order by id desc');
 const until=performance.now()+220,groups=[];
 let partial=false,chars=0,count=0;
 for(const g of ordered){
  if(groups.length>=3000||performance.now()>until){partial=true;break}
  if(groups.length%64===63)await yieldToIO();
  identify(g);const row=present(g.rows[0],getLabel,first);
  if(names.has(row.id)||matches([row.title,row.originalTitle,row.listInfo.context].join(' ')))hits.push(row);
  groups.push(g);
 }
 const body=[];
 outer:for(const g of groups){
  const routes=[...g.routes.values()].sort((a,b)=>newest(a[0],b[0]));
  for(const [i,list] of routes.entries()){
   for(const s of list){
    if(performance.now()>until){partial=true;break outer}
    let found=false;
    for(const m of read.iterate(s.id)){
     if(++count%96===0)await yieldToIO();
     if(count>16000||performance.now()>until||(chars+=m.text?.length||0)>10000000){partial=true;break outer}
     if(m.text?.length>65536){partial=true;continue}
     const t=visibleText(m.text);if(!matches(t))continue;
     const start=Math.max(0,Math.min(...words.map(w=>t.toLowerCase().indexOf(w)))-50);
     const sender=safe(s.origin.user_name);
     body.push({...present(s,getLabel,first),sender:g.routes.size>1?[sender,'Sender '+(i+1)].filter(Boolean).join(' · '):sender,
      messageAt:m.stamp, snippet:(start?'…':'')+t.slice(start,start+224)+(t.length>start+224?'…':'')});
     found=true;break;
    }
    if(found)break;
   }
  }
 }
 body.sort((a,b)=>b.messageAt-a.messageAt);
 return {hits:[...hits.slice(0,24),...body.slice(0,24)],partial:partial||hits.length>24||body.length>24};
}

export async function conversationView({home,DATA,sign,teamGroups,users,u,agent,scope='all',offset=0,limit=60,sid,privateSid,oneLine,query,aliases}){
 const {DatabaseSync}=await import('node:sqlite'),getLabel=await labels(home,DATA,teamGroups,agent);
 const file=DATA&&path.join(DATA,'chat-followups.json'),links=file&&sid&&!privateSid?await readStore(file,{}):{};
 const db=new DatabaseSync(path.join(home,'state.db'),{readOnly:true});
 try{
  db.exec('begin');
  const {ordered,byId,identify,first,active,authorized}=index(db,{users,u,agent,scope,sid,sign,oneLine});
  // Resolve collisions before paging. Use the oldest authorized record to
  // keep ordinals stable as messages arrive and rows change order.
  const repeated=new Map();
  for(const g of ordered){
   const head=g.rows[0];
   if(!head.place.channel&&!head.kd)continue;
   const info=getLabel(head),k=JSON.stringify([head.source,info.title,info.context]);
   if(!repeated.has(k))repeated.set(k,[]);
   repeated.get(k).push(g);
  }
  for(const l of repeated.values())if(l.length>1){
   l.sort((a,b)=>a.rows.at(-1).started_at-b.rows.at(-1).started_at||a.rows.at(-1).id.localeCompare(b.rows.at(-1).id));
   l.forEach((g,i)=>{g.ordinal=i+1});
  }
  if(!sid&&typeof query==='string'){
   const result=await searchVisible(db,{ordered,identify,first,active},getLabel,query,aliases);
   return authorized()?result:null;
  }
  if(sid){
   const s=byId.get(sid);if(!s)return null;
   identify(s.group);
   // A private destination must have been created by this user in this agent.
   // Re-authorize both ends even on a previously saved link.
   const mine=id=>{const row=byId.get(id);return row?.source==='api_server'&&!row.external&&!row.person&&users.sessionOwner(id)===u.id};
   if(privateSid){
    if(!file||!s.external||s.person||!mine(privateSid))return null;
    return updateStore(file,{},v=>{v[s.privateKey]=privateSid;return {privateSid}},{mode:0o600});
   }
   const out=history(s,getLabel,first),id=links[s.privateKey];
   if(s.external&&!s.person&&id&&mine(id))out.privateSid=id;
   return out;
  }
  const latest=db.prepare("select substr(content,1,2048) text from messages where session_id=? and role in ('user','assistant') "+
   (active?'and coalesce(active,1)=1 ':'')+"and trim(coalesce(content,''))<>'' order by id desc limit 1");
  const sessions=ordered.slice(offset,offset+limit).map(g=>{
   identify(g);const s=g.rows[0],row=present(s,getLabel,first);
   const last=latest.get(s.id),raw=last?.text||'';
   const line=clean(oneLine(redact(raw)));
   const preview=needsLabel({title:line})||s.kd||/<t3_code_instructions|<user_request>/i.test(raw)?'':
    line.replace(/\b[^\s@]+@[^\s@]+/g,'[address]').replace(/\+?\d(?:[ ().+-]*\d){6,}/g,'[number]');
   return {...row,preview,said:preview,members:g.rows.map(record)};
  });
  return {sessions,total:ordered.length,more:offset+sessions.length<ordered.length};
 }finally{db.close()}
}
