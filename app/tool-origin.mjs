// The engine signs the session at the point of tool execution. No SSE
// announcements, user-supplied session arguments or polling order are identities.
import {createHmac,timingSafeEqual} from 'node:crypto';
import {isDeepStrictEqual} from 'node:util';
import {DatabaseSync} from 'node:sqlite';
import {join} from 'node:path';
import {homeOf} from './agentops.mjs';
import {isCustomer} from './agent-live.mjs';
import {NOBODY} from './browser-ask.mjs';

const mainChat='This task has no chat of its own. Do this step in the main chat.';
const update='aqeelOS is updating this agent. Try again in a minute.';
const codeOnly='Call again with the run code from your instructions. Project tools are only available in a Code run.';
const unmade='This schedule has no verified author. Ask the person to open the agent in aqeelOS and run this step from their chat.';
const failure=text=>({text,isError:true});
const windowMs=300000;
const away=platform=>!['api_server','cron','web','cli','tool','oneshot','local'].includes(platform);   // a channel outside aqeelOS

// A compression changes the engine session, while the tab still uses the
// original one. Never follow a fork, delegation or a change of source.
function compressed(agent,sid,live,home){
 let db;
 try{
  db=new DatabaseSync(join(home(agent),'state.db'),{readOnly:true});
  const source=db.prepare('PRAGMA table_info(sessions)').all().some(c=>c.name==='created_source')?"coalesce(c.created_source,'')":"''";
  const parent=db.prepare(`SELECT p.id FROM sessions c JOIN sessions p ON p.id=c.parent_session_id
   WHERE c.id=? AND p.end_reason='compression' AND c.source=p.source
   AND ${source} NOT LIKE '%fork%' AND ${source} NOT LIKE '%branch%' AND ${source} NOT LIKE '%delegat%' AND ${source} NOT LIKE '%subagent%'
   AND (SELECT count(*) FROM sessions WHERE parent_session_id=p.id)=1`);
  for(let i=0;i<40;i++){
   sid=parent.get(sid)?.id;if(!sid)return;
   if(live.has(agent+'|'+sid))return sid}
 }catch{}finally{db?.close()}}

export function chatSession(users,live,agent,session){
 const k=agent+'|'+session,rec=live.get(k);
 if(!rec||rec.done)return;
 if(rec.code)return {error:codeOnly};
 const user=rec.user,active=()=>live.get(k)===rec&&!rec.done&&!rec.stopped&&users.ownerOf(session)===user&&users.mayUse(users.byId(user),agent.split('--')[0]);
 return active()?{user,session,active}:null}

export function createToolOrigin({users,LIVE,home=homeOf,agentLive,bottlenecks,codeBridge,code,askBrowser,askSecret,keysId,flowSay,NAMES={}}){
 const replies=new Map(),health=new Map();
 function report(agent,message){
  if(!bottlenecks?.event||!bottlenecks?.resolve||health.get(agent)===message)return;
  const topic='health|'+agent+'|tool-origin';health.set(agent,message);
  const save=message?bottlenecks.event('tools','This agent cannot identify browser or secret requests.',message,{topic,agent}):bottlenecks.resolve(topic);
  Promise.resolve(save).catch(()=>health.delete(agent))}
 async function missing(agent){
  const reason=await agentLive?.originIssue?.(agent);
  if(reason==='updating')return failure(update);
  const message=reason||'This engine did not identify the chat. Ask the owner to check aqeelos-live or choose another model.';
  report(agent,message);return failure(message)}
 // Flows is not about a computer: it only has to know who asks, and shows that person what the panel would (flows-say.mjs). The agent's own schedule
 // asks for whoever made it, and for the agent's owner only when nobody else uses the agent: a colleague who may only chat can have a schedule made.
 // Nobody known is nobody, and a customer never hears of it.
 async function flows(agent,args,source){
  if(!source)return missing(agent);
  const base=agent.split('--')[0],[, ,sid,,,platform,sender]=source;
  let id=null,chat=null;
  if(platform==='subagent'||!platform)return failure(mainChat);
  if(away(platform)){
   const person=await agentLive.who(platform,sender);
   if(isCustomer(platform,person))return failure('Flows are for the team. Do not speak about them with a customer.');
   id=person?.role==='owner'?'owner':person?.userId||null
  }else{
   const session=LIVE.has(agent+'|'+sid)?sid:compressed(agent,sid,LIVE,home),rec=LIVE.get(agent+'|'+session);
   if(rec&&!rec.code)chat=session;
   id=rec?.user||users.sessionOwner(sid);
   if(!id&&platform==='cron'){if(users.sharedWithOthers(base))return failure(unmade);id=users.agentOwner(base)}}
  const user=id&&users.byId(id);
  return flowSay.call(base,args,{chat,user:users.mayUse(user,base)?user:null,by:NAMES[base]||base})}
 async function run(agent,name,args,source){
  if(name==='flows')return flows(agent,args,source);
  const base=agent.split('--')[0],solo=!users.people().some(u=>!u.disabled&&u.id!=='owner');
  const [, ,sid,,,platform,sender]=source||[];
  if(platform==='subagent')return failure(mainChat);
  const channel=platform&&away(platform);
  const person=channel?await agentLive.who(platform,sender):null;
  if(isCustomer(platform,person))return failure('A customer message cannot control a computer. Ask the owner to do this step in their own chat.');
  let origin;
  if(args.run!==undefined&&name==='computer_browser'){
   const match=await codeBridge?.claim(base,name,args);
   if(!match?.binding)return failure(match?.error||codeOnly);
   const b=match.binding;
   if(sid&&sid!==b.sid&&compressed(agent,sid,LIVE,home)!==b.sid)return failure(codeOnly);
   if(b.mode==='plan'||!b.bridge)return failure('Computer control is unavailable in this turn.');
   origin={...b,active:match.active};args=match.input
  }else if(!source){
   if(!solo)return missing(agent);
   if([...LIVE].some(([k,r])=>k.startsWith(agent+'|')&&r.code&&!r.done))return failure(codeOnly);
   origin={user:users.agentOwner(base),session:''}
  }else{
   const session=LIVE.has(agent+'|'+sid)?sid:compressed(agent,sid,LIVE,home);
   if(session){
    origin=chatSession(users,LIVE,agent,session);
    const assigned=session!==sid&&users.sessionOwner(sid);if(assigned&&origin?.user!==assigned)return failure('The chat owner changed. Open the chat again.')}
   else if(name==='computer_browser'){
    const owner=users.agentOwner(base);
    if(platform==='cron'){
     const maker=users.sessionOwner(sid);
     if(maker)origin={user:maker};
     else if(!users.sharedWithOthers(base))origin={user:owner,guard:()=>!users.sharedWithOthers(base)};
     else return failure(unmade)
    }else if(channel){
     const user=person?.role==='owner'?'owner':person?.userId||(!person&&solo?owner:null);
     if(!user)return failure('This channel sender is not linked to a person in aqeelOS. Ask them to use their own aqeelOS chat.');
     origin={user}
    }
   }
  }
  if(!origin&&source&&!platform)return failure(mainChat);
  if(origin?.error)return failure(origin.error);
  if(!origin)return failure(name==='ask_secret'?'The person is not looking at an aqeelOS chat page. Ask them to open this chat. Never request the secret in plain text.':NOBODY);
  const active=origin.active??(()=>users.mayUse(users.byId(origin.user),base)&&(!origin.guard||origin.guard()));
  if(!active())return failure('The chat ended or access changed.');
  if(name==='choose_browser')return askBrowser(agent,args,{...origin,active});
  if(name==='ask_secret'){
   const r=await askSecret(agent,args,{...origin,active});
   if(args.mode==='save'&&!r.isError)keysId.note(args.name,{label:args.label,description:args.description,agent:base}).then(()=>keysId.tick()).catch(()=>{});
   return r}
  const {action,url,ref,text,key,submit}=args;
  const out=await code.browse([origin.user],{action:String(action||''),url,ref,text,key,submit:!!submit,...(origin.bridge?{bridge:origin.bridge}:{chatId:'chat:'+JSON.stringify([agent,origin.session||sid||''])})},undefined,origin.dev,active);
  if(!active())return failure(out.typed?'Typed. Submit was not confirmed.':'The chat ended or access changed.');
  return {text:out.text||'(no answer)',isError:out.state==='failed'}}

 return async function invoke(agent,{name,arguments:input={}}){
  const {_aq_origin:proof,...args}=input;
  const perform=(source,given=args)=>run(agent,name,given,source).catch(e=>failure(e.message));
  if(!proof)return perform(null);
  const invalid=()=>failure('Could not verify this tool call. Ask the owner to check aqeelos-live.');
  if(!Array.isArray(proof)||!agentLive)return invalid();
  const [body,mac]=proof,now=Date.now();
  if(typeof body!=='string'||typeof mac!=='string'||!/^[a-f0-9]{64}$/.test(mac))return invalid();
  if(!timingSafeEqual(createHmac('sha256',await agentLive.key()).update(body).digest(),Buffer.from(mac,'hex')))return invalid();
  let source,signed;try{[source,signed]=JSON.parse(body)}catch{return invalid()}
  if(!Array.isArray(source)||source[0]!==agent||source[1]!==name||typeof source[2]!=='string'||!source[2]||!/^[a-f0-9]{32}$/.test(source[3])||
   !Number.isSafeInteger(source[4])||Math.abs(now-source[4])>windowMs||name!=='flows'&&!isDeepStrictEqual(args,signed))return invalid();
  // a whole flow goes through two JSON writers, so what the engine signed is what counts
  const mine=name==='flows'?{...signed}:args;
  report(agent,'');
  const id=source[3],prior=replies.get(id);
  if(prior)return prior.mac===mac?prior.result:invalid();
  for(const [k,v] of replies)if(v.until<now)replies.delete(k);
  if(replies.size>=4096)return failure('Too many calls. Try again in a minute.');
  const result=perform(source,mine);replies.set(id,{mac,result,until:source[4]+windowMs});return result}
}
