// Who is reading, and what of an agent's past chats they may see (26 Dec 2026; audit of 25 Dec, findings F2, F8, F9, F10).
// The engine's chat search had no check at all: a search made in a group returned the owner's private chats (65 times), and any
// agent could open any other agent's chats by naming its profile. The engine plugin aqeelos-memory asks this module before a
// search, before it writes the "since you last spoke here" note and before the notes about the owner go into a prompt.
// The answer comes from facts, never from the model: the engine's own record of the chat (which app, which room, whose account),
// the team policy (DATA/team-policy.json), the app's record of who opened a chat, and the sharing levels between agents.
//   kind   run      the agent's own background work (a schedule, a script): no person
//          owner    the owner, by a verified account or signed in to the app
//          member   a team member, known the same way
//          unknown  anyone else (a customer, a stranger, a chat with no signed-in person)
//   room   private  only that person reads the answer (a private chat, the app, a group with nobody but the owner and agents)
//          team     a group of team members only
//          shared   anyone else may read it
// One person across apps: the person proves an account with a one-time code (startLink / redeem), never by a guess on a name.
import {appendFile,mkdir,stat,rename} from 'node:fs/promises';
import {randomInt} from 'node:crypto';
import path from 'node:path';
import {rank,base} from './sharing.mjs';

export const RUNS=new Set(['cron','tool','subagent','oneshot','kanban','cli']);
export const WEB=new Set(['api_server','webui','web','aqeelos','local','']);
export const LINKABLE=['telegram','whatsapp','slack'];
const digits=s=>String(s||'').split('@')[0].split(':')[0].replace(/\D/g,'');
const PHONE=new Set(['whatsapp','sms']);
const idsOf=(p,pf)=>[].concat(p?.[pf]||[]).map(String).filter(Boolean);
export const sameId=(pf,a,b)=>PHONE.has(pf)?!!digits(a)&&digits(a)===digits(b):!!a&&String(a)===String(b);
// the person behind an account in the team policy, or null. {owner,name,person}
export function personBy(policy,pf,id){pf=String(pf||'').toLowerCase();if(!policy||!String(id||'').trim())return null;
 if(idsOf(policy.owner,pf).some(x=>sameId(pf,x,id)))return {owner:true,name:policy.owner.name||'the owner',person:policy.owner};
 for(const t of policy.teams||[])for(const m of t.members||[])if(idsOf(m,pf).some(x=>sameId(pf,x,id)))return {owner:false,name:m.name,person:m};
 return null}
const NOBODY={rest:false,not:[],mine:[],own:[]};
const accounts=p=>Object.fromEntries(LINKABLE.map(k=>[k,idsOf(p,k)]).filter(([,v])=>v.length));

export function createReader({users,policy,addAccount=async()=>{throw Error('Linking is not set up.')},levelOn=async()=>'none',agents=async()=>[],roomPeople=async()=>'shared',seeAll=()=>false,
 DATA='',MAIN='default',notify=async()=>{},log=m=>console.log(m),now=()=>Date.now(),code=()=>String(randomInt(10000000,99999999))}){
 // whose chat this is. s: the engine's record {id,source,chat_type,chat_id,user_id,chain:[this chat and the ones it continues]}
 async function who(s){const src=String(s?.source||'').toLowerCase(),pol=await policy().catch(()=>null);
  if(RUNS.has(src))return {kind:'run',room:'private',name:'',ids:{},web:NOBODY};
  if(WEB.has(src)){let u=null;for(const id of [s.id,...(s.chain||[])]){const o=id&&users.sessionOwner(id);if(o){u=users.byId(o);break}}
   if(!u||u.disabled)return {kind:'unknown',room:'private',name:'',ids:{},web:NOBODY};
   const owner=u.role==='owner'||u.id==='owner',p=owner?pol?.owner:(pol?.teams||[]).flatMap(t=>t.members||[]).find(m=>idsOf(m,'app').includes(u.id));
   return {kind:owner?'owner':'member',room:'private',name:u.name||p?.name||'',uid:u.id,person:p||null,ids:accounts(p),web:users.readable(u,{all:owner&&!!seeAll()})}}
  const dm=s.chat_type==='dm',hit=personBy(pol,src,s.user_id);
  const known=hit?{kind:hit.owner?'owner':'member',name:hit.name,person:hit.person,ids:accounts(hit.person),uid:hit.owner?'owner':idsOf(hit.person,'app')[0]||null}:{kind:'unknown',name:'',ids:{},uid:null};
  const u=known.uid?users.byId(known.uid):null,web=u&&!u.disabled?users.readable(u,{all:known.kind==='owner'&&!!seeAll()}):NOBODY;
  if(dm)return {...known,room:'private',web,listed:!!idsOf(pol?.owner,src).length};
  // a group: what matters is who else is in it. Nobody but the owner and the box's own agents = as private as a private chat
  const people=await roomPeople(base(s.agent),src,String(s.chat_id||'')).catch(()=>'shared');
  if(people==='owner'&&pol?.owner){const o=users.byId('owner');return {kind:'owner',room:'private',name:pol.owner.name||'the owner',person:pol.owner,uid:'owner',ids:accounts(pol.owner),web:o?users.readable(o,{all:!!seeAll()}):NOBODY}}
  return {...known,web,room:people==='team'?'team':'shared'}}
 // another agent's chats (viewer), or work for it (ask-agent.mjs): only when a level is shared between the two agents, for the owner (or the agent's own background work),
 // and never an agent that is private to somebody else. Each allowed look is written down.
 async function target(r,agent,t,need='viewer'){const me=base(agent),to=base(t);if(me===to)return {ok:true};
  if(!(await agents()).includes(to)&&to!==MAIN)return {ok:false,why:'There is no agent called '+to+'.'};
  if(r.room!=='private')return {ok:false,why:'Not from a group: everyone here would read what the other agent has. The person can ask in their private chat with you.'};
  if(r.kind==='unknown')return {ok:false,why:'Only for the owner and the team, and this person is not verified here.'};
  if(users.isPrivate(to)||users.lockedByOwner(to)){if(r.kind==='run'||users.agentOwner(to)!==r.uid)return {ok:false,why:'That agent is private to its owner.'}}
  if(r.kind==='member'&&!(r.uid&&users.level(users.byId(r.uid),to)))return {ok:false,why:'This person cannot use that agent.'};
  if(rank(await levelOn(me,to).catch(()=>'none'))<rank(need))return {ok:false,why:'That agent is not shared with you'+(need==='viewer'?'':' as '+need)+'. The main agent or its owner can share it with you.'};
  await note({agent:me,opened:to,for:r.kind==='run'?'(its own work)':r.name});return {ok:true}}
 async function note(e){if(!DATA)return;const f=path.join(DATA,'recall-log.jsonl');await mkdir(DATA,{recursive:true});
  if((await stat(f).catch(()=>null))?.size>2e6)await rename(f,f+'.1').catch(()=>{});
  await appendFile(f,JSON.stringify({at:now(),...e})+'\n',{mode:0o600}).catch(()=>{})}
 // what the plugin gets: no policy, only what it needs to choose the chats. The owner in a private chat also gets the team's accounts
 // with their names: the note may say what a team member told this agent meanwhile
 const teamOf=p=>{const o={};for(const t of p?.teams||[])for(const m of t.members||[])for(const k of LINKABLE)for(const id of idsOf(m,k))(o[k]||={})[PHONE.has(k)?digits(id):id]=m.name;return o};
 async function view(agent,s,t=''){const r=await who({...s,agent});const out={kind:r.kind,room:r.room,name:r.name,ids:r.ids,web:r.web,listed:r.listed!==false};
  if(r.kind==='owner'&&r.room==='private')out.team=teamOf(await policy().catch(()=>null));
  if(t)out.target=await target(r,agent,t);return out}

 // ---- one person, several apps ----
 // The person asks for a code where they are already verified, and sends it from the other app. A code works once, for ten minutes;
 // a sender with five wrong tries waits ten minutes. The account that sent it is then theirs in the team policy.
 const codes=new Map(),tries=new Map();const LIFE=10*60e3;
 const sweep=()=>{const t=now();for(const [k,v] of codes)if(t>v.until)codes.delete(k);for(const [k,v] of tries)if(t>v.until)tries.delete(k)};
 async function startLink(agent,s){const r=await who({...s,agent});sweep();
  if(r.room!=='private')return {error:'Ask for the code in a private chat or in the app: everyone in this group could use it.'};
  if(r.kind!=='owner'&&r.kind!=='member')return {error:'This person is not verified here yet, so no code can be made here. It has to start where they are known already: the app, or an account that is on the team list (System › Teams).'};
  const key=r.kind==='owner'?'owner':r.person?.name;if(!key)return {error:'This person has no entry on the team list yet. An admin can add them under System › Teams.'};
  for(const [k,v] of codes)if(v.key===key)codes.delete(k);
  let c=code();while(codes.has(c))c=code();codes.set(c,{key,owner:r.kind==='owner',name:r.name,agent:base(agent),until:now()+LIFE});
  return {code:c,minutes:10,name:r.name}}
 // a private message "link 12345678" from an account: {ok,name} once linked, {error} when the code is wrong or old
 async function redeem(agent,{platform,sender,code:given}){const pf=String(platform||'').toLowerCase(),id=String(sender||'').trim(),k=pf+'|'+id;sweep();
  if(!LINKABLE.includes(pf)||!id)return {error:'Accounts on this app cannot be linked.'};
  const t=tries.get(k);if(t&&t.n>=5)return {error:'Too many wrong codes from this account. Wait ten minutes and ask for a new one.'};
  const typed=String(given||'').replace(/\D/g,''),c=codes.get(typed);
  if(!c||c.agent!==base(agent)){tries.set(k,{n:(t?.n||0)+1,until:now()+LIFE});return {error:'That code is not valid (any more). Ask for a new one where you are already known.'}}
  const has=personBy(await policy().catch(()=>null),pf,id);
  if(has&&!(c.owner?has.owner:has.name===c.key))return {error:'This account already belongs to someone else on the team list.'};
  codes.delete(typed);
  if(!has)await addAccount(c.owner?null:c.key,pf,PHONE.has(pf)?digits(id):id);
  await note({linked:pf,for:c.owner?'owner':c.key,agent:base(agent)});log('link: a '+pf+' account was linked to '+(c.owner?'the owner':'a team member')+' with a code');
  notify({owner:c.owner,name:c.name,platform:pf,tail:digits(id).slice(-4)}).catch(()=>{});
  return {ok:true,name:c.name,owner:c.owner}}
 return {who,view,target,startLink,redeem}}

// who is in a Telegram group: 'owner' (nobody but the owner and this box's own bots), 'team' (those plus team members) or 'shared'.
// Counted, not guessed: the group's member count must equal the bots of this box that are in it plus the known people in it, so one
// unknown person or bot makes it 'shared'. A Slack channel is the team's own workspace. Everything else is 'shared'.
export function createRoomPeople({botTokens,policy,call,now=()=>Date.now()}){const seen=new Map();const IN=/^(creator|administrator|member|restricted)$/;
 const inIt=r=>!!r?.ok&&IN.test(r.result?.status||'')&&(r.result.status!=='restricted'||r.result.is_member!==false);
 return async function roomPeople(agent,pf,chat){if(pf==='slack')return 'team';if(pf!=='telegram'||!/^-\d+$/.test(chat))return 'shared';
  const k=agent+'|'+chat,c=seen.get(k);if(c&&now()-c.at<(c.v==='shared'?600e3:120e3))return c.v;
  const v=await (async()=>{const toks=await botTokens(),mine=toks[agent];if(!mine)return 'shared';const p=await policy().catch(()=>null),owner=idsOf(p?.owner,'telegram');if(!owner.length)return 'shared';
   const n=await call(mine,'getChatMemberCount',{chat_id:chat});if(!n?.ok||!Number.isInteger(n.result))return 'shared';
   const all=[...new Set(Object.values(toks))];
   const bots=(await Promise.all(all.map(t=>call(t,'getChatMember',{chat_id:chat,user_id:Number(t.split(':')[0])})))).filter(inIt).length;
   const ask=async ids=>(await Promise.all(ids.map(id=>call(mine,'getChatMember',{chat_id:chat,user_id:Number(id)})))).filter(inIt).length;
   const o=await ask(owner);if(o!==1&&owner.length===1)return 'shared';
   if(n.result===bots+o)return 'owner';
   const team=[...new Set((p.teams||[]).flatMap(t=>t.members||[]).flatMap(m=>idsOf(m,'telegram')))].filter(id=>!owner.includes(id)).slice(0,40);
   return n.result===bots+o+await ask(team)?'team':'shared'})().catch(()=>'shared');
  if(seen.size>500)seen.delete(seen.keys().next().value);seen.set(k,{at:now(),v});return v}}
