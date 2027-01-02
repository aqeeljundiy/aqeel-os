// The one tool Chat and Code share. The caller supplies the authenticated agent and, only when known, chat and by.
// The long instructions and the app list cost nothing until help. Put the id first: Chat finds the card in the answer.
import {checkFlow,editFlow,agentsOf,risksOf,findStep,walk,ready,DEFAULTS,MAX,openOnes,wordChecks} from './flows-shape.mjs';
import {sayFlow,sayRun,sayFault,changesOf,pastText,orderText,paidText,paidStarts} from './flows-words.mjs';
import {pastYou,rivalsOf} from './flows-turn.mjs';
import {sameSettings} from './flows-replay.mjs';
import {localParts} from './tz.mjs';
import {helpText} from './flows-help.mjs';
import {untrustedBlock} from './untrusted.mjs';
import {mask} from './team-view.mjs';
import {linesOf,talksAt} from './flows-rehearse.mjs';

const actions=['help','list','get','draft','change','test','runs'];
const TOOL={name:'flows',description:'Automate a job ("every morning", "when somebody…", "kalau ada yang…") or explain a missed result ("why didn’t I get…"). For a new flow call help, then draft immediately with todo questions. For “flows for … (fl_…)” use that id: get then change. Use list to find an id, runs to diagnose. Only a person saves or turns it on.',
 inputSchema:{type:'object',required:['action'],properties:{
  action:{type:'string',enum:actions},id:{type:'string',description:'fl_… for get, change, test, runs or replacing a draft'},
  app:{type:'string',description:'help for one app'},
  flow:{type:'object',description:'draft: {name,starts,steps} as in help'},
  ops:{type:'array',items:{type:'object'},description:'change: [{"op":"set","at":"a5","key":"test.gte.1","value":80}]. Use at/key from ask and chosen value. {"op":"ask","at":"a8"} asks before send, lets them edit. Or remove (at), add (start or step), move (at). Place step with into ("a5.then" or "") and after (id or null).'},
  texts:{type:'array',items:{type:'string'},description:'test of a flow that starts with messages: 4 to 10 things people could write, nothing is sent'},
  start:{type:'object',description:'test of any other flow: sample {name,contact,text,data}, nothing sent'}}}};
const object=x=>!!x&&typeof x==='object'&&!Array.isArray(x);
const reply=(j,isError=false)=>({text:JSON.stringify(j),isError});
function fail(id,error,note='Correct the input and try again.'){
 let text=mask(error).slice(0,1400);
 while(JSON.stringify(text).length>1750)text=text.slice(0,Math.floor(text.length*0.8));
 return reply({...(id?{flow:id}:{}),error:text,note},true)}
// mine: this agent, and the ones it may give work to. A flow with anybody else in it is not its to read or change.
const own=(f,mine)=>!f||agentsOf(f).every(a=>mine.includes(a));
const visible=(r,mine)=>r&&!r.removed&&r.agent===mine[0]&&(r.draft||r.live)&&own(r.draft,mine)&&own(r.live,mine);
const state=r=>r.draft?'draft':r.on?'on':'off';
const brief='In aqeelOS a card under your reply shows the flow and asks the questions: one or two sentences, do not repeat them. In Telegram, WhatsApp or Slack nobody sees that card: say the flow in short and ask its questions yourself, one at a time.';
// Read once for each new flow. Twelve connected apps with their tools need about 10,400 signs, and a tool that is left out is a tool no flow uses.
const LONGEST=14000;
function help(agent,apps,events,names,tz,app,fields,mine,me){
 const options={agent,others:mine.slice(1).map(a=>a+' ('+(names?.agent?.(a)||a)+')'),agentName:names?.agent?.(agent)||agent,events,tz,fields,me};
 const available=apps.filter(x=>!app||x.app===app).map(x=>({...x,tools:x.state==='connected'?x.tools:[]}));
 const note='Call draft now. '+brief;
 const render=(list,tail='')=>reply({help:helpText({...options,apps:list}),note:note+tail});
 let full=render(available);if(full.text.length<=LONGEST)return full;
 // First the fields of the tools go (a wrong one is refused with the right ones), then tools, then apps.
 options.fields={};full=render(available);if(full.text.length<=LONGEST)return full;
 // Keep the measured instructions intact even when an install has hundreds of apps.
 const tail=' Some apps or tools are omitted. Ask help with app for one.',kept=[];
 for(const row of available.sort((a,b)=>(b.state==='connected')-(a.state==='connected'))){
  if(render([...kept,row],tail).text.length<=LONGEST)kept.push(row);
  else if(render([...kept,{...row,tools:[]}],tail).text.length<=LONGEST)kept.push({...row,tools:[]});
  else break}
 return render(kept,tail)}
const flat=parts=>parts.map(p=>p.t??p.text).join('');
function sentences(flow,names){
 const {starts,lines}=sayFlow(flow,{names});
 return [...starts,...lines].map(l=>l.id+' '+('  '.repeat(l.depth))+flat(l.parts)+((l.kind==='send'||l.kind==='start')&&l.sub?.length?' · '+flat(l.sub):''))}
function instruction(flow,ask,needs,names,shares,lost){
 const risk=risksOf(flow),past=[...new Set(pastYou(flow).map(x=>pastText(x,names?.agent?.(flow.agent)||'The agent').text))];
 // one example shows that it works, never whom it answers by mistake
 const tryIt=!ask.length&&!needs.length&&talksAt(flow)&&[...walk(flow.steps)].some(w=>['if','agent'].includes(w.step.do))?'First call test with "texts": four short messages as people write here, one it is for, one that only looks like it (a question about the same thing), one that is both, one about something else. Correct what went to the wrong people, then answer.':'';
 const next=ask.length?'Wait for their answer, then change the matching at/key.':needs.length?'Tell them which app needs them.':tryIt?'':'Offer a test.';
 return [brief,lost?'Say this first, in one sentence: “'+lost.text+'.”':'',tryIt,risk.length?'Tell them in one sentence that agent-written replies go to customers without their approval and offer to ask first. If they agree, change with ops '+JSON.stringify(risk.map(x=>({op:'ask',at:x.at})))+'.':next,past.length?'They see replies first here, but not every message comes to them. Tell them that in one sentence, and never that nothing goes out without their yes: “'+past.join('. ')+'.”':'',
  shares.length?'Another flow answers the same people. Tell them in one sentence: “'+orderText(shares[0]).text+'.” Only they can change that, with “Put This First” in the panel.':''].filter(Boolean).join(' ')}
const faultText=({at,key,text})=>at+' '+key.slice(0,100)+': '+text+(key==='group'&&at!=='flow'?' Put group on the flow itself.':'');
const fix='Fix these fields and call again. Use help for the shape.';
const ownerOnly='Only the owner can change limits or who approves. Leave limits and approver unchanged.';

// Nothing written by a customer, an app or a model goes into the instructions, even a run title or a fault.
// Never return raw reads, headers, addresses of webhooks, or a whole stored run.
function data(fields){
 return untrustedBlock(fields.map(([k,v,n])=>[k,mask(v),n]),{from:'a flow run'}).join('\n')}
function preview(v){
 return JSON.stringify(v,(k,x)=>/password|passwd|secret|authorization|token|^key$|[_ -]key$|(?:api|access|private|public|signing|client)key$/i.test(k)||/Key$/.test(k)?'[key hidden]':x)}
function describe(flow,r,names,fields){
 const {title,text,at}=sayRun(flow,r,{names});
 fields.push([r.id,[title,text,r.why].filter(Boolean).join(' · '),400]);
 for(const [id,x] of Object.entries(r.steps)){
  if(x.state==='would'){
   const s=findStep(flow,id);fields.push(s?.do==='send'?[id+' would send',preview({app:s.app,tool:s.tool,...x.out}),900]:[id,'Left out of the test, example values: '+preview(x.out),300])}
  else if(x.error||['failed','paused','unsure'].includes(x.state)){
   const why=sayFault({...x,step:id},{names,flow});fields.push([id,[why.title,why.todo,x.error].filter(Boolean).join('. '),500])}
  else if(at[id]?.text)fields.push([id,at[id].text,120])}
 return {id:r.id,at:r.at,state:r.state,tokens:r.tokens}}

// All runs of the last days in numbers, and the ones that stuck by their reason. Five examples alone made an agent answer "five failed" for twelve.
const SHOWN=5,READ=500,COUNT={done:'finished',silent:'ended_early_by_a_check',failed:'failed',paused:'stuck',unsure:'stuck',asked:'waiting_for_an_answer',stopped:'stopped_by_a_person'};
function totals(list,names,fields){
 const counts={today:{all:0},last_7_days:{all:0}},stuck=new Map();
 for(const {r,f,today} of list){
  for(const c of today?[counts.today,counts.last_7_days]:[counts.last_7_days]){c.all++;const k=COUNT[r.state]||'going_on';c[k]=(c[k]||0)+1}
  const [step,x]=Object.entries(r.steps).find(([,s])=>['failed','paused','unsure'].includes(s.state))||[];
  if(!step||!['failed','paused','unsure'].includes(r.state))continue;
  const why=sayFault({...x,step},{names,flow:f}),k=step+' '+why.title,g=stuck.get(k)||stuck.set(k,{n:0,who:new Set(),why:[why.title,why.todo].filter(Boolean).join('. ')}).get(k);
  g.n++;if(r.start.name)g.who.add(String(r.start.name).slice(0,60))}
 for(const [k,g] of [...stuck].sort((a,b)=>b[1].n-a[1].n).slice(0,8)){const who=[...g.who];fields.push([k.split(' ')[0]+' stopped '+g.n+(g.n===1?' run':' runs')+' in 7 days',g.why+(who.length?'. For: '+who.slice(0,20).join(', ')+(who.length>20?' and '+(who.length-20)+' more':''):''),700])}
 return counts}

// "Asks for a price" became a list of words, and "can I get a quote" went past the approval. So a guessed list is sent back once; when the person did name
// these words, the same flow passes the second time.
function guessed(flow,before){
 if(!flow.starts.some(s=>s.event==='message.in'))return null;
 const was=new Set(wordChecks(before).map(x=>String(x.words)));return wordChecks(flow).find(x=>x.words.length>2&&!was.has(String(x.words)))||null}

export function createFlowSay({edits=()=>true,lacks=()=>'',store,runner,apps,starts,names,inspect,fieldsOf,meOn,rehearse,payers,mayUse=async a=>[a],events=[],now=Date.now,tz=DEFAULTS.tz,log=()=>{}}){
 const sentBack=new Set();
 // user: who asks, null when nobody is known. A run holds the names and words of customers, so that takes the right to change the flow, as in the panel.
 // Anybody else may have a new one drawn, and go on with it in the same chat until it is saved.
 async function call(agent,args,{chat=null,by=agent,user}={}){
  const {action,id}=args||{},validId=typeof id==='string'&&/^fl_[a-z0-9]{4,20}$/.test(id);
  let target=validId?id:null;
  try{
   if(typeof agent!=='string'||!/^[a-z0-9][a-z0-9_-]{0,63}$/.test(agent))return fail(null,'Call flows as an agent.');
   if(!actions.includes(action))return fail(null,'Choose action: '+actions.join(', ')+'.','Only a person can save, turn on or approve a flow.');
   const sees=r=>user===undefined||!!user&&([r.draft,r.live].filter(Boolean).every(f=>edits(user,f))||!r.version&&!!chat&&r.chat===chat);
   if(user===null&&action!=='help')return fail(null,'aqeelOS does not know who asks this, so flows stay closed here.','Say so in one sentence. They can ask in their own aqeelOS chat, or the owner links their account under People.');
   const mine=await mayUse(agent),zone=typeof tz==='function'?tz()||DEFAULTS.tz:tz;
   if(action==='help'){const all=await apps.list(agent);return help(agent,all,events,names,zone,args.app,await fieldsOf?.(agent,all)||{},mine,await meOn?.(agent,all))}
   if(action==='list'){
    const flows=(await store.list({agent})).filter(r=>visible(r,mine)&&sees(r)).map(r=>({id:r.id,name:r.draft?.name||r.name,state:state(r),on:r.on}));
    return reply({flows,note:'Use get with the matching id, or runs to check what happened.'})}
   const fresh=action==='draft'&&id==null;
   if(!fresh&&!validId)return fail(null,'Give id, for example fl_leads01.','Use list to find the id.');
   const rec=fresh?null:await store.get(id);
   if(!fresh&&!visible(rec,mine))return fail(id,'No such flow for this agent.','Use list to find your flow.');
   if(rec&&!sees(rec))return fail(id,'The person who asks cannot change this agent, so this flow is not theirs to see or change.','Say so in one sentence, and nothing about what is in it. Its owner can give them access.');
   const before=rec?.draft||rec?.live;
   if(action==='runs'){
    // runs() is history. An open pause or unanswered question is often the reason a message never came.
    const [open,past]=await Promise.all([store.openRuns(),store.runs(id,{limit:READ})]);
    const recent=new Map([...open,...past].filter(r=>r.flow===id).map(r=>[r.id,r]));
    const fields=[],versions=new Map(),all=[],at=now(),today=localParts(at,(rec.live||rec.draft).tz).day;
    for(const r of [...recent.values()].sort((a,b)=>b.at-a.at)){
     if(!versions.has(r.version))versions.set(r.version,r.version===rec.version?rec.live:await store.flowAt(id,r.version));
     const f=versions.get(r.version);if(f&&own(f,mine))all.push({r,f,today:localParts(r.at,f.tz).day===today,week:r.at>at-7*864e5})}
    const counts=totals(all.filter(x=>x.week),names,fields),runs=all.slice(0,SHOWN).map(({r,f})=>describe(f,r,names,fields));
    return reply({flow:id,on:rec.on,counts,...(past.length===READ?{counts_are:'at least, there are more'}:{}),runs,details:data(fields),note:runs.length?'For "how many" and "who" use counts and the lines "stopped … runs", never the length of runs: it shows only the newest '+SHOWN+'. Explain what happened and the next step in one or two sentences. Runs that failed can be tried again in the panel under Last runs, after the fix is saved.':'No recent runs here. Check the start and whether the flow is on.'})}
   if(action==='test'){
    const no=user&&lacks(user,before,rec.live);if(no)return fail(id,no,'Say so in one sentence.');
    const check=checkFlow(before,{agents:mine,events});
    if(!ready(check))return reply({flow:id,error:check.errors.map(faultText).join(' ')||'Answer the open questions first.',ask:openOnes(check.gaps),note:brief+' Use change before testing.'},true);
    if(args.start!=null&&!object(args.start))return fail(id,'Give start as an object with name, contact, text or data.');
    const source=args.start?.sid?before.starts.find(s=>s.id===args.start.sid):before.starts[0];
    if(!source)return fail(id,'Use a start id from get, for example s1.');
    // who would answer each of these messages: what the flow is for, and what only looks like it
    const texts=args.start?[]:linesOf(args.texts?.length?args.texts:rec.tried?.rows.map(x=>x.text));
    if(rehearse&&texts.length>1&&talksAt(before)){
     const {rows}=await rehearse(rec,before,texts);
     return reply({flow:id,details:data(rows.flatMap((x,i)=>[['message '+(i+1),x.text,300],['-> '+(i+1),x.line+(x.reply?'. Reply: '+x.reply:''),700]])),note:'Test only, nothing sent, and the person sees the same list in the panel. Compare each line with what they asked for. Does a message get an answer that is not meant for it, or none where it should? Then correct that step with change and test again. At the end say in one or two sentences who gets what.'})}
    const made=args.start?{input:args.start}:await starts.example({...before,id},source.id),sample=made.input;
    const r=await runner.test(before,{at:now(),...sample,sid:source.id,kind:source.on},{yes:true}),fields=[];
    const run=describe(before,r,names,fields);
    return reply({flow:id,run,details:data(fields),note:'Test only, nothing sent. '+(made.note?made.note+' Say so. ':'')+'Assume yes or the first choice for questions. Say in two lines what would happen or what to fix.'})}
   let input=before;
   if(action==='draft'){
    if(!object(args.flow))return fail(target,'Give flow as an object with name, starts and steps.',fix);
    input={agent,tz:zone,limits:before?.limits,approver:before?.approver,...args.flow};
    if(input.agent!==agent)return fail(target,'The flow itself is yours: "agent":"'+agent+'" at the top. Another agent thinks inside a step: {"do":"agent","agent":"'+String(input.agent).slice(0,40)+'",…}.');
    delete input.id;delete input.version
    // it is about the messages of one start, so models write it there: meant is the flow
    const own=(Array.isArray(input.starts)?input.starts:[]).find(s=>object(s)&&s.group);
    if(own){input.group??=own.group;input.starts=input.starts.map(s=>{if(!object(s))return s;const {group,...rest}=s;return rest})}}
   if(action==='change'){
    if(!Array.isArray(args.ops)||!args.ops.length)return fail(id,'Give ops as a list of changes, for example [{"op":"set","at":"a5","key":"test.gte.1","value":80}].');
    for(const [i,op] of args.ops.entries()){
     if(op?.op==='set'){
      if(typeof op.key!=='string'||!Object.hasOwn(op,'value'))return fail(id,'Give at, key and value for set. Use null to remove a setting.');
      if(op.at==='flow'&&/^(limits|approver)(\.|$)/.test(op.key))return fail(id,ownerOnly);
      if(op.key.split('.').some(k=>k==='length'||/^\d+$/.test(k)&&+k>MAX.args))return fail(id,'Use a setting path from get or ask.')}
     try{input=editFlow(input,op)}catch(e){return fail(id,'Change '+(i+1)+': '+(e.status===400?e.message:'Check the operation and value.'),'Use get to see the current step ids and settings.')}}}
   const check=checkFlow(input,{agents:mine,events:action==='get'?null:events});
   if(check.errors.length)return fail(target,check.errors.map(faultText).join('\n'),fix);
   const wrong=action==='get'?[]:await inspect?.(agent,check.flow,before)||[];
   if(wrong.length)return fail(target,wrong.slice(0,6).map(faultText).join('\n'),fix);
   const list=action==='get'?null:guessed(check.flow,before),seen=list&&agent+' '+list.words;
   if(list&&!sentBack.has(seen)){
    if(sentBack.size>500)sentBack.clear();sentBack.add(seen);
    return fail(target,faultText({at:list.at,key:'test',text:'A list of words misses people: “Can I get a quote?” asks for a price without saying price or cost. When it is about what somebody means, put an agent in front: {"do":"agent","job":"Does this message ask for a price?","reads":["start.text"],"gives":{"asks":{"type":"yesno"}}}, then check {"eq":["<its id>.asks",true]}.'}),'If the person named exactly these words, send the same again. Else change it and send it.')}
   if(check.flow.starts.some(s=>typeof s.id!=='string')||[...walk(check.flow.steps)].some(({step})=>typeof step.id!=='string'))
    return fail(target,'Use text ids such as "s1" and "a1" for starts and steps.',fix);
   if(!['limits','approver'].every(k=>sameSettings(check.flow[k],(before||DEFAULTS)[k])))return fail(target,ownerOnly);
   // A second edit can race this one without a publish. Compare the draft as well as its version.
   const saved=action==='get'?rec:fresh?await store.create({flow:check.flow,chat,by}):await store.setDraft(id,check.flow,{by,base:rec.version,expected:rec.draft,said:true});
   const flow=saved.draft||saved.live;target=saved.id;
   // Allocate the address as soon as the start exists. Only the panel hands out its secret.
   if(action!=='get')for(const s of flow.starts)if(s.on==='webhook')await starts.address(target,s.id);
   const needs=(await apps.needs(flow)).filter(n=>n.state!=='connected').map(({app,label,state})=>({app,label,state}));
   const ask=openOnes(checkFlow(flow).gaps);
   return reply({flow:target,name:flow.name,state:state(saved),on:saved.on,...(action==='get'?{definition:flow}:{say:sentences(flow,names)}),
    ...(action==='change'?{changes:changesOf(before,flow,{names})}:{}),needs,ask,note:instruction(flow,ask,needs,names,rivalsOf(saved,flow,await store.list({agent})),payers&&paidStarts(flow).length?paidText(agent,await payers(),a=>mine.includes(a)?names?.agent?.(a)||a:''):null)})}
  catch(e){
   if(e?.status===409)return fail(target,'The draft or saved version changed.','Use get and apply the change to the latest version.');
   if(e?.status===400&&e.message==='Use the name of a saved web key.')return fail(target,e.message,'Put the saved name in args.key and omit credentialName.');
   if(e?.status===403&&e.message==='Flows are switched off here.')return fail(target,e.message,'Tell the person that testing is unavailable.');
   log('flows: could not finish '+(actions.includes(action)?action:'call'));
   return fail(target,'Could not finish this call.','Use '+(target?'get':'list')+' to check the current draft before trying again.')}}
 return {TOOL,call}}
