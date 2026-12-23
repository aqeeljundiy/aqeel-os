/* Is an allowed WhatsApp group really open? (23 Dec 2026) On 22 Dec a group was put on the list and an agent told its owner it
   worked, because the list on disk said so; WhatsApp's own process still had the list of 6 Dec and refused every message. So
   nobody reads the list to answer that any more: the running process is asked, with the check it makes on a real message
   (GET /allowed/<group>, engine/patches/2026-12-23-whatsapp-live-access.patch). A bridge from before that patch has no such
   answer; there the list it was started with decides.
   Used by the agents' tool check_whatsapp_groups (the only thing that may say "ready") and by Health, which asks every few
   minutes and tells the owner about an allowed group that is still refused. */
const names=l=>l.map(g=>'"'+g.name+'"').join(', ');
const bare=x=>String(x).trim().replace(/@.*/,'');
export const WA_GROUPS_TOOL={name:'check_whatsapp_groups',description:'Which WhatsApp groups can reach you RIGHT NOW, asked from WhatsApp\'s own running process, not read from the settings. Call it after a group was added to or taken off WHATSAPP_GROUP_ALLOWED_USERS in your .env: the change is in use within seconds, with no restart and no reconnect, and this waits for it. Tell a person a group is ready ONLY when this lists it as open.',inputSchema:{type:'object',properties:{}}};
export function createWaGroups({bridgeOf,envOf,ask=({port,key},p)=>fetch('http://127.0.0.1:'+port+p,{...(key?{headers:{authorization:'Bearer '+key}}:{}),signal:AbortSignal.timeout(8000)}).then(async r=>({status:r.status,body:await r.json().catch(()=>null)})),
 sleep=ms=>new Promise(r=>setTimeout(r,ms))}){
 /* The groups on this agent's list: [{id,name,open}], live: a change is in use without a restart. null: it has no WhatsApp that
    runs, or its groups are not on a list. wait: ask again for this long while one is still refused (a change takes seconds). */
 async function groups(agent,{wait=0}={}){
  const cfg=await envOf(agent);if(String(cfg.WHATSAPP_GROUP_POLICY||'').trim().toLowerCase()!=='allowlist')return null;
  const ids=[...new Set(String(cfg.WHATSAPP_GROUP_ALLOW_FROM||cfg.WHATSAPP_GROUP_ALLOWED_USERS||'').split(',').map(x=>x.trim()).filter(x=>x&&x!=='*'))].map(x=>x.includes('@')?x:x+'@g.us');
  const b=await bridgeOf(agent);if(!b)return null;let live=true;
  const open=async id=>{const r=await ask(b,'/allowed/'+encodeURIComponent(id));if(typeof r.body?.allowed==='boolean')return r.body.allowed;
   if(r.status!==404)throw new Error('WhatsApp did not say which groups are open ('+r.status+')');
   live=false;return b.run?String(b.run.WHATSAPP_GROUP_ALLOWED_USERS||'').split(',').map(bare).includes(bare(id)):!b.pending};
  const list=ids.map(id=>({id,name:'',open:false}));
  for(let left=wait;;left-=2000){for(const g of list)if(!g.open)g.open=await open(g.id);if(!live||left<=0||list.every(g=>g.open))break;await sleep(2000)}
  for(const g of list){const r=await ask(b,'/chat/'+encodeURIComponent(g.id)).catch(()=>null),n=String(r?.body?.name||'').trim();g.name=n&&!n.includes('@')?n.slice(0,80):'a group WhatsApp gives no name for'}
  return {live,list}}
 async function answer(agent){const r=await groups(agent,{wait:20000});
  if(!r)return {isError:true,text:'You have no WhatsApp of your own that is running with a list of allowed groups. Do not tell anyone a group works.'};
  const ok=r.list.filter(g=>g.open),no=r.list.filter(g=>!g.open);
  return {text:[ok.length?'Open now (WhatsApp lets messages in): '+names(ok)+'.':'No group is open now.',
   no.length?'NOT open: '+names(no)+'. It is on the list, but WhatsApp still refuses its messages. '+(r.live?'Tell the person it does not work yet; aqeelOS tells the owner too.':'It opens when the agents restart: in the quiet hours (01:00-05:00), or when the person presses Restart agents on System › Health. Say that it does not work until then.'):'',
   ok.length?'You see messages that tag you; other text in the group is kept for you to read.':''].filter(Boolean).join('\n')}}
 // Health: one problem per allowed group that is still refused after a while
 async function problems(agent){const r=await groups(agent,{wait:20000});
  return (r?.list||[]).filter(g=>!g.open).map(g=>({kind:'wagroup',agent,topic:'health|'+agent+'|wagroup|'+bare(g.id),text:'WhatsApp still blocks an allowed group: '+g.name,
   detail:'The group is on the list, but messages in it do not reach the agent. '+(r.live?'Reconnect WhatsApp on the Channels page.':'It opens at the next restart of the agents.')}))}
 // does this agent have such a list at all? Asked on every tool list, so WhatsApp itself is not
 const has=async agent=>String((await envOf(agent).catch(()=>({}))).WHATSAPP_GROUP_POLICY||'').trim().toLowerCase()==='allowlist'&&!!await bridgeOf(agent).catch(()=>null);
 return {groups,answer,problems,has}}
