// Who is in a group chat (reader.mjs asks): 'owner' (nobody but the owner and this box's own bots), 'team' (known people of the team
// list too) or 'shared' (anyone else, or it cannot be told). Counted, never guessed: one unknown person or bot makes it 'shared'.
//   Telegram  the group's member count must equal this box's bots in it plus the known people in it
//   Slack     every member is on the team list or a bot, and no other company is in the channel (a client over Slack Connect)
import {readFile} from 'node:fs/promises';
import path from 'node:path';
import {idsOf} from './reader.mjs';

const IN=/^(creator|administrator|member|restricted)$/;
const inIt=r=>!!r?.ok&&IN.test(r.result?.status||'')&&(r.result.status!=='restricted'||r.result.is_member!==false);
// how long an answer holds: 'owner' opens everything the owner has, so somebody who just joined must be seen at the next message
const HOLD={shared:600e3,team:120e3,owner:5e3};

export function createRoomPeople({HERMES_HOME='',homes=async()=>[],policy,fetchFn=(...a)=>fetch(...a),now=()=>Date.now(),
 token=async(agent,name)=>(new RegExp('^'+name+'=["\']?([^"\'\\s]+)','m').exec(await readFile(path.join(agent==='default'?HERMES_HOME:path.join(HERMES_HOME,'profiles',agent),'.env'),'utf8').catch(()=>''))||[])[1]||''}){
 const seen=new Map(),ask=(url,o)=>fetchFn(url,{...o,signal:AbortSignal.timeout(4000)}).then(r=>r.json()).catch(()=>null);
 async function telegram(agent,chat){const tg=(tok,m,b)=>ask('https://api.telegram.org/bot'+tok+'/'+m,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(b)});
  const mine=await token(agent,'TELEGRAM_BOT_TOKEN'),p=await policy(),owner=idsOf(p?.owner,'telegram');if(!mine||!owner.length)return 'shared';
  const n=await tg(mine,'getChatMemberCount',{chat_id:chat});if(!n?.ok||!Number.isInteger(n.result))return 'shared';
  const all=[...new Set((await Promise.all((await homes()).map(a=>token(a,'TELEGRAM_BOT_TOKEN')))).filter(Boolean))];
  const bots=(await Promise.all(all.map(t=>tg(t,'getChatMember',{chat_id:chat,user_id:Number(t.split(':')[0])})))).filter(inIt).length;
  const there=async ids=>(await Promise.all(ids.map(id=>tg(mine,'getChatMember',{chat_id:chat,user_id:Number(id)})))).filter(inIt).length;
  const o=await there(owner);if(o!==1&&owner.length===1)return 'shared';
  if(n.result===bots+o)return 'owner';
  const team=[...new Set((p.teams||[]).flatMap(t=>t.members||[]).flatMap(m=>idsOf(m,'telegram')))].filter(id=>!owner.includes(id)).slice(0,40);
  return n.result===bots+o+await there(team)?'team':'shared'}
 async function slack(agent,chat){const tok=await token(agent,'SLACK_BOT_TOKEN');if(!tok)return 'shared';
  const sl=(m,q)=>ask('https://slack.com/api/'+m+'?'+new URLSearchParams(q),{headers:{authorization:'Bearer '+tok}});
  const [i,l,p]=await Promise.all([sl('conversations.info',{channel:chat}),sl('conversations.members',{channel:chat,limit:200}),policy()]),c=i?.channel;
  if(!i?.ok||!l?.ok||c.is_ext_shared||c.is_shared||c.is_pending_ext_shared||l.response_metadata?.next_cursor)return 'shared';
  const known=new Set([p?.owner,...(p?.teams||[]).flatMap(t=>t.members||[])].flatMap(x=>idsOf(x,'slack'))),rest=l.members.filter(u=>!known.has(u));if(rest.length>20)return 'shared';
  return (await Promise.all(rest.map(u=>sl('users.info',{user:u})))).every(u=>u?.ok&&u.user?.is_bot===true)?'team':'shared'}
 return async function roomPeople(agent,pf,chat){const look=pf==='slack'?slack:pf==='telegram'&&/^-\d+$/.test(chat)?telegram:null;if(!look)return 'shared';
  const k=agent+'|'+chat,c=seen.get(k);if(c&&now()-c.at<HOLD[c.v])return c.v;
  const v=await look(agent,chat).catch(()=>'shared');
  if(seen.size>500)seen.delete(seen.keys().next().value);seen.set(k,{at:now(),v});return v}}
