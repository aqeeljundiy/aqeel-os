// Labels for a confirmed payment (8 Nov 2026, LABEL_SOP.md: "Customer completes payment: remove Checkout, add Customer;
// payment confirmed: add S-(product)"). Code, no AI: every minute, each payment a customer run made in the last 3 hours
// (DATA/payments.jsonl, written by customer-tools.mjs create_payment) is looked up with the payment provider. Once every
// part of it is PAID, the chat's contact gets Customer plus the order's S- labels and loses Checkout (kirimdev.mjs
// labelContact, source 'payment'). Each payment is done once (DATA/paid-labels.json), so a restart or a second tick never
// labels twice; a Kirimdev error is tried again on the next tick, five times at most.
// Provider: Tripay (the agents' .tools/qris and .tools/pay), its key read from the agent's own .secrets/TRIPAY_API_KEY.
// A QRIS helper prints our order ref (BM-…); the Tripay reference for it is in the agent's tmp/last_qris.json or
// tmp/payments.jsonl, where the helpers write it. Card payments (8 Nov 2026) are Xendit invoices, valid 24 hours: their
// status comes from Xendit with the agent's own .secrets/XENDIT_SECRET_KEY.
// Paid orders (8 Nov 2026): the same moment a payment is confirmed, its order form is posted once to the line's Orders topic (kirimdev.json
// lines.<agent>.orders), code, no AI; and to the topics in lines.<agent>.forwardPaidTo (30 Nov 2026). statusFor answers the customer tool check_payment; postOrder is the customer tool post_order.
// Payments labelled before this existed have no order mark and are never posted by themselves.
// The protocol after a paid order (30 Nov 2026): protocol(agent,{phone,conversation,since,paidAt,last}) (kirimdev.mjs paidProtocol) is asked at about
// +2, +10 and +30 min after the payment was confirmed, until it says the PDF was sent or the team was told; the record's protocol.end says which.
// Events (12 Nov 2026, event-hooks.mjs): the provider is polled, nothing calls us when a payment succeeds, so this is the moment aqeelOS learns it.
// onEvent(agent,{type,data:{kind}}) is told 'payment.paid' (a payment of the agent's is now confirmed PAID) and 'order.posted' (its order
// form went to the Orders topic, now or on a retry), once the state is saved; never an amount, a name or a number. A failing listener changes nothing.
import {customerHistory} from './customer-history.mjs';
import {writeStore,readStore,storeBad} from './store.mjs';
import {readFile,writeFile,rename,mkdir} from 'node:fs/promises';
import path from 'node:path';

const WINDOW=3*3600e3,CARD_WINDOW=25*3600e3,TRIES=5,NOREF=15*60e3,CARD_SLOW=3600e3,CARD_EVERY=10*60e3,SLOW_EVERY=10*60e3,PROTO=[2,10,30].map(m=>m*60e3);
export const TRIPAY='https://tripay.co.id/api',XENDIT='https://api.xendit.co';
const HEX=/^[0-9a-f]{24}$/;

// Details a line wants on every paid order besides the form (kirimdev.json lines.<agent>.payment.orderContext: {title, missing, fields:[{key,label,ask}]}).
// None by default; each install sets its own questions and wording.
const RESERVED=new Set(['kind','amounts','bank','name','order_form','order_total','expired','products','run','run_key']);
export function orderContextOf(pr){const c=pr?.orderContext||{};return {title:String(c.title||'Buyer details').slice(0,60),missing:String(c.missing||'not asked').slice(0,40),
 fields:(Array.isArray(c.fields)?c.fields:[]).filter(f=>/^[a-z][a-z0-9_]{0,30}$/.test(String(f?.key||''))&&!RESERVED.has(f.key)&&f.label).slice(0,6).map(f=>({key:f.key,label:String(f.label).slice(0,60),ask:String(f.ask||f.label).slice(0,300)}))}}

export function createPaidLabels({DATA,WORK,keyOf=null,label,orders=async()=>null,post=async()=>false,failed=async()=>{},onEvent=()=>{},callbackActive=async()=>false,protocol=null,fetchImpl=fetch,now=()=>Date.now(),log=m=>console.log(m),base=TRIPAY,xendit=XENDIT}){
 const F=path.join(DATA,'paid-labels.json');
 const tell=list=>{for(const k of new Set(list.map(e=>e.agent+'|'+e.type+'|'+e.kind))){const [agent,type,kind]=k.split('|');Promise.resolve().then(()=>onEvent(agent,{type,data:{kind}})).catch(()=>{})}};
 const readJson=async(f,d)=>{try{return JSON.parse(await readFile(f,'utf8'))}catch{return d}};
 const put=async v=>{await mkdir(DATA,{recursive:true});await writeStore(F,JSON.stringify(v,null,1),{mode:0o600})};
 // the provider keys: the app's own store (agent-keys.mjs) when given, else the agent's .secrets as before (audit H3)
 const secret=async(agent,name)=>keyOf?await keyOf(agent,name):(await readFile(path.join(WORK,agent,'.secrets',name),'utf8').catch(()=>'')).trim();
 const lines=async f=>(await readFile(f,'utf8').catch(()=>'')).split('\n').filter(Boolean).map(l=>{try{return JSON.parse(l)}catch{return null}}).filter(Boolean);
 // our order refs (BM-…) to Tripay references, from what the agent's helpers wrote down
 async function references(agent,p){const out=new Set(p.refs||[]);if(!(p.orders||[]).length)return [...out];
  const W=path.join(WORK,agent,'tmp'),known=[...await lines(path.join(W,'last_qris.json')),...await lines(path.join(W,'payments.jsonl'))];
  for(const o of p.orders){const k=known.find(x=>x.ref===o&&x.reference);if(k)out.add(String(k.reference))}return [...out]}
 // a card payment's Xendit invoice ids: logged with it, or found from our CC-… ref in tmp/last_card.json
 async function invoices(agent,p){const out=new Set([...(p.invoices||[]),...(p.orders||[]).filter(x=>HEX.test(x))]);if(out.size)return [...out];
  const known=await lines(path.join(WORK,agent,'tmp','last_card.json'));for(const o of p.orders||[]){const k=known.find(x=>x.ref===o&&x.invoice);if(k)out.add(String(k.invoice))}return [...out]}
 async function cardStatus(agent,id){const key=await secret(agent,'XENDIT_SECRET_KEY');if(!key)throw Error('no Xendit key for '+agent);
  const r=await fetchImpl(xendit+'/v2/invoices/'+encodeURIComponent(id),{headers:{authorization:'Basic '+Buffer.from(key+':').toString('base64')},signal:AbortSignal.timeout(30000)});
  const j=await r.json().catch(()=>({}));if(!r.ok||!j.status)throw Error('Xendit '+r.status+' '+String(j.message||'').slice(0,80));const s=String(j.status).toUpperCase();return s==='SETTLED'?'PAID':s==='PENDING'?'UNPAID':s}
 const lastLook=new Map();
 async function status(agent,ref){const key=await secret(agent,'TRIPAY_API_KEY');if(!key)throw Error('no Tripay key for '+agent);
  const r=await fetchImpl(base+'/transaction/detail?'+new URLSearchParams({reference:ref}),{headers:{authorization:'Bearer '+key,'user-agent':'curl/8.5.0'},signal:AbortSignal.timeout(30000)});
  const j=await r.json().catch(()=>({}));if(!r.ok||!j.success)throw Error('Tripay '+r.status+' '+String(j.message||'').slice(0,80));return String(j.data?.status||'').toUpperCase()}
 // one writer of paid-labels.json at a time: the minute tick and post_order
 let chain=Promise.resolve();const serial=f=>{const x=chain.then(f,f);chain=x.catch(()=>{});return x};
 const money=(n,c)=>(c?c+' ':'')+Number(n).toLocaleString('en-US');
 // the line's own order details (orderContextOf): from post_order, else from the payment; rows logged before the setting keep them at the top level
 const contextOf=t=>orderContextOf({orderContext:t?.context}),filled=(c,o)=>{const s=o?.context||o||{};return Object.fromEntries(c.fields.map(f=>[f.key,String(s[f.key]||'').trim()]))};
 const buyerContext=(c,v)=>'*'+c.title+'*\n'+c.fields.map(f=>'- '+f.label+': '+(v[f.key]||c.missing)).join('\n');
 const changeLines=(t,v)=>contextOf(t).fields.filter(f=>v[f.key]).map(f=>'- '+f.label+': '+v[f.key]).join('\n');
 const orderText=(p,refs,form,t,ctx,hist='')=>(p.mode==='test'?'🧪 TEST ':'')+(p.simulated?'SIMULATED, NO MONEY RECEIVED ':'')+'🧾 PAID ORDER ('+t.persona+', '+(p.name||'customer')+', +'+p.phone+')\n'+money(p.total,t.currency)+', '+String(p.kind||'qris').toUpperCase()+(refs.length?', ref '+refs.join(' '):'')+((p.products||[]).length?'\nProducts: '+p.products.join(', '):'')+((p.lines||[]).some(l=>l.bundle)?'\nItems: '+p.lines.map(l=>l.qty+'x '+l.name+' '+money(l.amount,t.currency)).join(', '):'')+(p.update?'\n\n⚠️ CHANGED AFTER THE FORM BELOW\n'+changeLines(t,p.update):'')+'\n\n'+(form||p.form||'The order form was not recorded with this payment; it is in the customer\'s chat.')+(contextOf(t).fields.length?'\n\n'+buyerContext(contextOf(t),filled(contextOf(t),ctx||p)):'')+(hist?'\n\n'+hist:'');
 // the line's other topics an order is copied to; a Test order only where the target says test:true
 const copies=(p,t)=>(t?.forward||[]).filter(f=>p.mode!=='test'||f.test===true).map(f=>({...t,chatId:f.chatId,threadId:f.threadId||null}));
 // Once (27 Dec 2026): Telegram gave no answer, or aqeelOS restarted between the post and its record (cut). The order may be in the topic already,
 // so it is never posted again (the parcel would be packed twice). PEOPLE are asked to look, in the topic itself and on Health (topic order-check,
 // kind "customer": an agent told to "fix" a missing order would post it a second time). After a restart the copies are as unsure as the order.
 async function unsureOrder(p,t,cut=false){log('paid orders: '+p.agent+' order of '+p.total+' may or may not have arrived; not posted again');
  const note='⚠️ CHECK THIS ORDER ('+(t?.persona||p.agent)+', '+(p.name||'customer')+', +'+p.phone+')\n'+money(p.total,t?.currency)+' is paid, but Telegram did not confirm that the order was posted here. If you do not see it above, post it by hand from the customer\'s chat. aqeelOS does not post it again.';
  if(t?.chatId)await Promise.all([t,...(cut?copies(p,t):[])].map(x=>post(p.agent,x,note).catch(()=>false)));
  await failed(p.agent,'order-check|'+p.at,'A paid order may be missing from the Orders topic','Payment of '+money(p.total,t?.currency)+' from …'+String(p.phone).slice(-4)+'. The post was not confirmed, so it is not sent again. A person looks in the Orders topic'+(cut&&copies(p,t).length?' and the other topics it is copied to':'')+', and posts it by hand where it is missing.').catch(()=>{});
  return {state:'unsure',at:now()}}
 // the record says "sending" before the post leaves and gets the result right after it, so a restart in between can never post an order twice
 async function postOnce(db,key,p,refs,form,rest,ctx){if(rest.update)ctx={...p,...p.context,...ctx,...rest.update,context:null};const prev=db.done[key]?.order;db.done[key]={...rest,at:now(),order:{...prev,state:'sending'}};await put(db);
  const o=await sendOrder({...p,...(rest.simulated?{simulated:true}:{}),...(rest.update?{update:rest.update}:{})},refs,form,prev||undefined,ctx);db.done[key].order=o;await put(db);return o}
 async function sendOrder(p,refs,form,prev={tries:0},ctx=null){const t=await orders(p.agent).catch(()=>null);if(!t?.chatId)return {state:'none'};
  // the customer's earlier orders and their past-use answers go with the order (owner, 14 Nov 2026: a forwarded order needs the context of
  // the customer's previous use), from the payments the install already keeps (customer-history.mjs)
  const c0=contextOf(t),hist=await customerHistory(DATA,p.agent,p.phone,{before:Date.parse(p.at)||Infinity,currency:t.currency||'',fields:c0.fields,missing:c0.missing}).catch(()=>'');
  const text=orderText(p,refs,form,t,ctx,hist),mid=await post(p.agent,t,text).catch(()=>false);if(mid||mid===null){if(mid)log('paid orders: '+p.agent+' order of '+p.total+' posted');
   // the same post in the line's other topics (forwardPaidTo, 30 Nov 2026: the company group's Sales and Packing topics, copied by hand before);
   // Only after the main post went through (or may have: these have not been tried yet), and a failed one never fails or repeats it.
   // shortcut: no retry per forward target; a missed one is on Health for a person
   const missed=(await Promise.all(copies(p,t).map(async x=>{const ok=await post(p.agent,x,text).catch(()=>false);if(!ok)log('paid orders: '+p.agent+' order of '+p.total+' not forwarded to '+x.chatId+(x.threadId?' topic '+x.threadId:''));return !ok}))).filter(Boolean).length;
   if(missed)await failed(p.agent,'order-check|copy|'+p.at,'A paid order was not copied to every topic','Order of '+money(p.total,t.currency)+' from …'+String(p.phone).slice(-4)+': '+missed+' of '+copies(p,t).length+' copies were not confirmed by Telegram. A person looks in those topics and posts it by hand where it is missing.').catch(()=>{});
   if(!mid)return unsureOrder(p,t);
   const c=contextOf(t),v=filled(c,ctx||p),gap=c.fields.filter(f=>!v[f.key]||v[f.key].toLowerCase()===String(c.missing).toLowerCase());/* the line's own "not asked" word is a gap too */if(gap.length)await failed(p.agent,'order-context|'+p.at,'A paid order went to the Orders topic without buyer context','Order of '+money(p.total,t.currency)+' from …'+String(p.phone).slice(-4)+': '+gap.map(f=>f.label).join(' and ')+' not asked. Ask the customer and send it to the team, then always pass them to create_payment.').catch(()=>{});
   return {state:'posted',at:now()}}
  const tries=(prev.tries||0)+1;log('paid orders: '+p.agent+' could not post an order (try '+tries+')');
  if(tries>=TRIES){await failed(p.agent,'paid-order|'+p.at,'A paid order could not be posted to the Orders topic','Payment of '+money(p.total,t.currency)+' from …'+String(p.phone).slice(-4)+'. Check that the agent\'s bot is in the Orders group and may post in that topic.').catch(()=>{});return {state:'gave-up',tries}}
  return {state:'failed',tries}}
 const toldPart=(p,d,mid,cur='')=>failed(p.agent,'part-paid|'+p.at,'A split payment is only partly paid','Order of '+money(p.total,cur)+' from …'+String(p.phone).slice(-4)+': '+(d.what||d.why)+'. '+(mid?'The team was told in the Orders topic.':mid===null?'The message to the team was not confirmed: look in the Orders topic, and tell them if it is not there.':'The team could NOT be told in Telegram (no Orders topic, or the post failed): tell them.')+' The order stays open until a person settles it.').catch(()=>{});
 // the provider's answer for each part of a payment, as one word
 const overall=s=>!s.length?'UNKNOWN':s.every(x=>x==='PAID')?'PAID':s.some(x=>x==='PAID')?'PARTLY_PAID':s.some(x=>x==='UNPAID')?'UNPAID':s[0];
 const paymentsOf=async(agent,phone,limit)=>{const ph=String(phone||'').replace(/\D/g,''),t=now();return (await lines(path.join(DATA,'payments.jsonl'))).filter(p=>p.agent===agent&&p.phone===ph&&p.ok&&t-Date.parse(p.at)<7*86400e3).slice(-limit).reverse()};
 const look=async(p,d)=>{if(d?.simulated)return {refs:[],states:['PAID']};const card=p.kind==='card',refs=card?await invoices(p.agent,p):await references(p.agent,p);return {refs,states:await Promise.all(refs.map(r=>(card?cardStatus:status)(p.agent,r)))}};
 async function statusFor(agent,phone,scope=null){return serial(async()=>{
  let mine=await paymentsOf(agent,phone,Number.MAX_SAFE_INTEGER);const db=await readStore(F,{done:{}});db.confirmed||={};
  if(scope){
   if(!scope.conversation||!scope.line||!scope.run)return [];
   mine=mine.filter(p=>p.conversation===scope.conversation&&String(p.line)===String(scope.line)&&(!scope.since||Date.parse(p.at)>=Date.parse(scope.since))).slice(0,1);
   mine=mine.filter(p=>!db.confirmed[p.agent+'|'+p.at+'|'+p.total]||db.confirmed[p.agent+'|'+p.at+'|'+p.total]===scope.run);
  }else mine=mine.slice(0,3);
  let changed=false;const result=[];
  for(const p of mine){let st='CHECK_FAILED';try{st=overall((await look(p,db.done?.[p.agent+'|'+p.at+'|'+p.total])).states)}catch(e){log('paid check: '+agent+' '+e.message)}
   if(scope&&st==='PAID'){db.confirmed[p.agent+'|'+p.at+'|'+p.total]=scope.run;changed=true}
   result.push({at:p.at,kind:p.kind||'qris',total:p.total,status:st,...(p.testAmount?{testAmount:true,orderTotal:p.orderTotal}:{})});
  }
  if(changed&&!storeBad(F))await put(db);return result;
 })}
 // post_order: the newest paid payment of this customer that has no post yet
 const postOrder=(agent,phone,form,ctx=null)=>serial(async()=>{const mine=await paymentsOf(agent,phone,3);if(!mine.length)return {posted:false,why:'No payment was made through you for this customer.'};
  const db=await readStore(F,{done:{}});db.done||={};let seen=false,unsure=false;if(storeBad(F))return {posted:false,why:'The record of posted orders cannot be read right now. Tell the team.'};
  for(const p of mine){const key=p.agent+'|'+p.at+'|'+p.total,d=db.done[key]||{tries:0};let x;try{x=await look(p,d)}catch(e){log('paid check: '+agent+' '+e.message);continue}if(overall(x.states)!=='PAID')continue;if(d.order?.state==='posted'){seen=true;continue}
   if(['sending','unsure'].includes(d.order?.state)){unsure=true;continue}
   if(!(await orders(p.agent).catch(()=>null))?.chatId)return {posted:false,why:'No Orders topic is set for this line.'};const o=await postOnce(db,key,p,x.refs,form,d,ctx);if(o.state==='posted')tell([{agent:p.agent,type:'order.posted',kind:p.kind||'qris'}]);
   if(o.state==='unsure'){unsure=true;break}return o.state==='posted'?{posted:true}:{posted:false,why:'Telegram did not take the post. Tell the team.'}}
  if(unsure)return {posted:false,already:true,why:'The post of this order was not confirmed. The team was told to look in the Orders topic. Do not post it again.'};
  return seen?{posted:false,already:true,why:'This order is already in the Orders topic.'}:{posted:false,why:'No payment of this customer is PAID yet.'}});
 // update_order (iba65fb4d): an order detail the customer settled after the payment was made. Before the order is posted it is kept and goes out
 // with it; after that a correction goes to every topic the order went to. The same answer twice is posted once.
 const updateOrder=(agent,phone,conversation,ctx)=>serial(async()=>{const mine=(await paymentsOf(agent,phone,3)).filter(p=>p.conversation===conversation);
  const db=await readStore(F,{done:{}});db.done||={};if(storeBad(F))return {ok:false,why:'The record of orders cannot be read right now. Tell the team.'};
  const keyOfPay=p=>p.agent+'|'+p.at+'|'+p.total,p=mine.find(p=>{const d=db.done[keyOfPay(p)];return d?.order||!d?.state});
  if(!p)return {ok:false,why:'There is no open or paid order of this customer to change. Put it on the order form instead.'};
  const key=keyOfPay(p),d=db.done[key]||{tries:0,at:now()},t=await orders(agent).catch(()=>null);if(!t?.chatId)return {ok:false,why:'No Orders topic is set for this line. Tell the team.'};
  const had={...filled(contextOf(t),p),...d.update},v=Object.fromEntries(contextOf(t).fields.map(f=>[f.key,String(ctx?.[f.key]||'').trim()]).filter(([k,x])=>x&&x!==had[k]));
  if(!Object.keys(v).length)return {ok:true,already:true};
  const before=db.done[key];db.done[key]={...d,update:{...d.update,...v}};await put(db);   // saved before the post: never twice
  if(!['posted','unsure','sending'].includes(d.order?.state))return {ok:true,waiting:true};
  const text=(p.mode==='test'?'🧪 TEST ':'')+'⚠️ ORDER CHANGED ('+t.persona+', '+(p.name||'customer')+', +'+p.phone+')\n'+money(p.total,t.currency)+((d.refs||[]).length?', ref '+d.refs.join(' '):'')+'\n'+changeLines(t,v)+'\n\nThis corrects the paid order already posted here. It is not a new order.';
  const mid=await post(agent,t,text).catch(()=>false);
  if(mid===false){db.done[key]=before;await put(db);return {ok:false,why:'Telegram did not take the post. Tell the team.'}}
  const to=copies(p,t),missed=(await Promise.all(to.map(x=>post(agent,x,text).catch(()=>false)))).filter(x=>!x).length+(mid?0:1);
  if(missed)await failed(agent,'order-check|update|'+p.at+'|'+now(),'A changed order did not reach every topic','Order of '+money(p.total,t.currency)+' from …'+String(p.phone).slice(-4)+': '+missed+' of '+(to.length+1)+' posts were not confirmed. A person looks in those topics and posts the change by hand where it is missing:\n'+changeLines(t,v)).catch(()=>{});
  return {ok:true,posted:true,missed}});
 let running=false,again=false;const forced=new Set();
 // a provider's paid callback arrived (payment-callbacks.mjs): ask the provider about this agent's payments now, whatever the slow poll says
 async function nudge(agent){forced.add(agent);if(running){again=true;return {queued:true}}return tick()}
 async function tick(){if(running)return {skipped:true};running=true;return serial(async()=>{try{
  const force=new Set(forced);forced.clear();
  const db=await readStore(F,{done:{}});db.done||={};let changed=false;const t=now(),res=[];
  // what was already done cannot be read: doing nothing is the only safe thing (posting from an empty record re-posted every paid order, audit H4)
  if(storeBad(F)){log('paid labels: paid-labels.json cannot be read; nothing is labelled or posted until it reads again');return {labelled:[],held:true}}
  for(const p of await lines(path.join(DATA,'payments.jsonl'))){
   const at=Date.parse(p.at),key=p.agent+'|'+p.at+'|'+p.total;
   const card=p.kind==='card';
   // a paid order whose post did not go through: tried again each minute, a few times
   if(db.done[key]?.order?.state==='sending'&&p.ok){db.done[key].order=await unsureOrder(p,await orders(p.agent).catch(()=>null),true);changed=true}   // cut off by a restart
   if(db.done[key]?.told==='sending'){await toldPart(p,db.done[key],null);db.done[key].told=false;changed=true}
   if(db.done[key]?.order?.state==='failed'&&p.ok){await postOnce(db,key,p,db.done[key].refs||[],'',db.done[key]);changed=true;if(db.done[key].order.state==='posted')tell([{agent:p.agent,type:'order.posted',kind:p.kind||'qris'}]);if(db.done[key].state)continue}
   // the protocol after a paid order: the next of its checks, once it is due (shortcut: it runs inside this serial tick, so a slow member app delays post_order; move it out if that shows)
   const pr=db.done[key]?.protocol;if(protocol&&pr&&!pr.end&&t-pr.at>=PROTO[pr.n]){const r=await protocol(p.agent,{phone:p.phone,conversation:p.conversation,since:at,paidAt:pr.at,last:pr.n===PROTO.length-1}).catch(e=>{log('paid orders: '+p.agent+' protocol check: '+e.message);return 'wait'});
    pr.n++;if(r!=='wait'||pr.n>=PROTO.length)pr.end=r;changed=true}
   if(!p.ok||!p.agent||!p.conversation||!(t-at<(card?CARD_WINDOW:WINDOW))||db.done[key]?.state==='labelled'||db.done[key]?.state==='closed'||db.done[key]?.state==='partly')continue;
   const d=db.done[key]||{tries:0};
   // an old unpaid card link is asked about every 10 minutes, not every minute; once the provider's paid callback is known to arrive for this agent
   // (payment-callbacks.mjs) every payment is asked about every 10 minutes (the slow fallback); a callback that just arrived (force) asks at once
   if(!force.has(p.agent)){const every=await callbackActive(p.agent,card?'xendit':'tripay')?SLOW_EVERY:card&&t-at>CARD_SLOW?CARD_EVERY:0;if(every&&t-(lastLook.get(key)||0)<every)continue}
   lastLook.set(key,t);
   const sim=!!d.simulated,refs=sim?[]:card?await invoices(p.agent,p):await references(p.agent,p);
   if(!refs.length&&!sim){if(t-at>NOREF){db.done[key]={state:'closed',why:'no provider reference',at:t};changed=true;log('paid labels: '+p.agent+' payment of '+p.total+' at '+p.at+' has no provider reference; not followed')}continue}
   let st;if(sim)st=['PAID'];else try{st=await Promise.all(refs.map(r=>(card?cardStatus:status)(p.agent,r)))}catch(e){log('paid labels: '+p.agent+' '+e.message);continue}
   if(st.some(s=>['EXPIRED','FAILED','REFUND'].includes(s))&&!st.some(s=>s==='UNPAID')){
    // PARTLY PAID (audit H8b): the customer paid one part of a split payment and another part ran out. Before this, that was one log line:
    // no order post, no label, nobody told, and check_payment said "the team is still checking" for ever. Now the team is told once, in
    // the Orders topic and on Health, with what was paid; the order is NOT closed as unpaid (state "partly"), no labels are set, and
    // check_payment keeps answering PARTLY_PAID until a person settles it.
    if(st.some(s=>s==='PAID')){const amts=(p.amounts||[]).length===st.length?p.amounts:null,paid=amts?amts.filter((_,i)=>st[i]==='PAID').reduce((a,b)=>a+b,0):null,tgt=await orders(p.agent).catch(()=>null),cur=tgt?.currency||'';
     const what=(paid!=null?money(paid,cur)+' of '+money(p.total,cur):st.filter(s=>s==='PAID').length+' of '+st.length+' parts')+' paid; the rest '+st.filter(s=>s!=='PAID').join(', ').toLowerCase();
     const text='⚠️ PARTLY PAID ORDER ('+(tgt?.persona||p.agent)+', '+(p.name||'customer')+', +'+p.phone+')\n'+what+'. Ref '+refs.join(' ')+'\nThe customer has paid part of this order. It stays open: send them a new payment for the rest, or refund what they paid.\n\n'+(p.form||'');
     db.done[key]={state:'partly',why:st.join(','),what,at:t,refs,...(paid!=null?{paid}:{}),told:'sending'};await put(db);   // saved before the post: never twice
     const mid=tgt?.chatId?await post(p.agent,tgt,text).catch(()=>false):false;
     await toldPart(p,db.done[key],mid,cur);db.done[key].told=!!mid;await put(db);log('paid labels: '+p.agent+' payment of '+p.total+' only partly paid ('+st.join(', ')+'); the team was told, the order stays open');continue}
    db.done[key]={state:'closed',why:st.join(','),at:t};changed=true;continue}
   if(!st.length||!st.every(s=>s==='PAID'))continue;
   // the order goes to the team whatever happens with the labels, and only once
   // told as soon as both are saved, before the labels: what waited for the end of the tick was lost by a restart in between. The order comes
   // first: whoever listens to payment.paid counts the paid orders in this very record, through the feed copy, which already calls this order
   // labelled (event-hooks.mjs writeFeed, scripts/paid-feed-race.test.mjs)
   const fresh=!d.order;if(fresh){d.order=await postOnce(db,key,p,refs,'',{...d,refs});d.refs=refs;changed=true}
   const who={agent:p.agent,kind:p.kind||'qris'},evs=d.paid?[]:[{...who,type:'payment.paid'}];if(fresh&&d.order.state==='posted')evs.push({...who,type:'order.posted'});
   if(!d.paid){d.paid=true;d.refs=refs;d.at=t;if(protocol)d.protocol={at:t,n:0};db.done[key]=d;await put(db)}
   if(evs.length)tell(evs);
   try{const r=await label(p.agent,{conversationId:p.conversation,phone:p.phone,add:['Customer',...(p.products||[])],remove:['Checkout'],source:'payment',run:p.run||'pay',...(p.form?{form:p.form}:{})});
    db.done[key]={state:'labelled',at:t,refs,changed:r?.changed||[],...(r?.set===false?{why:r.why}:{}),order:d.order,protocol:d.protocol,simulated:d.simulated};res.push({agent:p.agent,total:p.total,...r})}
   // the record of a failed try carries its time like every other: without it the clean-up below took it for 1970 and deleted it in the same
   // tick, so the next tick started from nothing and posted the order to the team again, every minute (audit H1, 12 Nov 2026)
   catch(e){d.tries++;d.error=e.message;d.at=t;db.done[key]=d.tries>=TRIES?{state:'closed',why:'labels failed: '+e.message,at:t,order:d.order,refs,protocol:d.protocol,simulated:d.simulated}:d;log('paid labels: '+p.agent+' labelling failed (try '+d.tries+'): '+e.message)}
   changed=true}
  // a week after its last change a record goes; one with no time yet (written before 12 Nov 2026) gets one now instead of being deleted
  for(const [k,v] of Object.entries(db.done)){if(typeof v.at!=='number'){v.at=t;changed=true}else if(t-v.at>7*86400e3){delete db.done[k];changed=true}}
  if(changed)await put(db);return {labelled:res}}finally{running=false;if(again){again=false;setImmediate(()=>tick().catch(()=>{}))}}})}
 // tester only (kirimdev.mjs "tes lunas", 4 Dec 2026): the tester's newest Test-mode payment is taken as PAID without asking the provider, so
 // the after-payment path (order post, forwards, labels, protocol) can be tried on a live line with no money. Never for a live-mode payment;
 // the record and the order post say simulated. The tick below does the rest, exactly as for a real payment, once.
 const simulate=async(agent,phone)=>{const r=await serial(async()=>{const ph=String(phone||'').replace(/\D/g,''),t=now();
  const p=(await lines(path.join(DATA,'payments.jsonl'))).filter(p=>p.agent===agent&&p.phone===ph&&p.ok&&p.mode==='test'&&p.conversation&&t-Date.parse(p.at)<(p.kind==='card'?CARD_WINDOW:WINDOW)).pop();
  if(!p)return {found:false};if(storeBad(F))return {found:true,held:true};
  const db=await readStore(F,{done:{}});db.done||={};const key=p.agent+'|'+p.at+'|'+p.total,d=db.done[key];if(d?.paid||d?.state)return {found:true,already:true};
  db.done[key]={tries:0,...d,simulated:true,at:t};await put(db);return {found:true}});
  if(r.found&&!r.already&&!r.held)await nudge(agent);return r};
 return {tick,nudge,statusFor,postOrder,updateOrder,simulate}}
