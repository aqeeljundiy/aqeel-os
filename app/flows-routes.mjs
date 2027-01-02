// A chat can show a flow without exposing its runs. Resolve permissions again on every request,
// including the agents and approvers of an older version still waiting for an answer.
import {createHash,randomUUID} from 'node:crypto';
import {checkFlow,editFlow,agentsOf,needsOf,findStep,walk,risksOf,valueOf,DEFAULTS,THINK,RUN_OPEN,MAX,REPLY,sendsTo,openOnes,keySites,fillText,unnamed,spoken,checkTest,usesFirst} from './flows-shape.mjs';
import {sayFlow,sayFault,sayRun,changesOf,sameSteps,productAt,PLACES,period,pastText,orderText,fullPlace,paidText,paidStarts} from './flows-words.mjs';
import {replay,sameSettings} from './flows-replay.mjs';
import {pictureOf} from './flows-picture.mjs';
import {localParts} from './tz.mjs';
import {mask} from './team-view.mjs';
import {pastYou,replyAhead,repliesTo,decides,rivalsOf} from './flows-turn.mjs';
import {need} from './flows-apps.mjs';
import {createRehearsal,linesOf,messageOf,talksAt,sumOf} from './flows-rehearse.mjs';
import {placeOfValue,valuesAt,startGives,startRefs,valueName,nameOf,KINDS,START_ALWAYS} from './flows-values.mjs';

const flat=l=>l.parts.map(p=>p.t??p.text).join('');
// The card shows one line for a start. "For each row where …" is half of what was asked for, so it stays on that line.
function onlyFor(l,f){
 const s=f.starts.find(x=>x.id===l.id);if(s?.on!=='rows'||!s.where||!l.sub?.length)return flat(l);
 const more=flat({parts:l.sub}).replace(/, checked every .*$/,'');
 return flat(l)+(s.at?', ':': ')+more.charAt(0).toLowerCase()+more.slice(1)}
const error=(status,message)=>{throw Object.assign(Error(message),{status})};
const denied=()=>error(403,'You cannot do that with this flow.'),gone=()=>error(404,'This flow is gone.');
const editable=level=>['owner','edit'].includes(level);
const visible=level=>level==='chat'||editable(level);
const isObject=x=>!!x&&typeof x==='object'&&!Array.isArray(x);
// the draft as somebody saw it: an agent can change it while the panel is open, and what nobody looked at is not saved
const markOf=f=>createHash('sha256').update(JSON.stringify(f)).digest('hex').slice(0,16),doesOf=f=>markOf([f.starts,f.steps]);
const fullName=f=>typeof f.name==='string'?f.name:'New flow';
const short=n=>n>=1000?Math.round(n/100)/10+'k':String(n);
const plural=(n,what)=>n+' '+what+(n===1?'':'s');
const attempts=(open,ended)=>[...open,...ended].sort((a,b)=>b.at-a.at||b.seq-a.seq);
const label=s=>s.charAt(0).toUpperCase()+s.slice(1).replace(/([A-Z])/g,' $1').replace(/[_.]/g,' ');
const cap=s=>s.charAt(0).toUpperCase()+s.slice(1),when=(at,tz)=>new Intl.DateTimeFormat('en-GB',{timeZone:tz,weekday:'long',day:'numeric',month:'short',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(at).replace(/ at /,', ');
const DAYS=['Monday','Tuesday','Wednesday','Thursday','Friday','Saturday','Sunday'];
// What each step did, next to the step as it stands there now: an older version may have called it by another number.
function counts(runs,now=()=>null){
 const at={},n={},add=id=>{n[id]=(n[id]||0)+1};
 for(const r of runs){
  const to=now(r);if(r.start.sid&&(!to||to.has(r.start.sid)))add(to?.get(r.start.sid)||r.start.sid);
  for(const [was,x] of Object.entries(r.steps)){
   const id=to?to.get(was):was;if(!id)continue;
   add(x.out?.took==='else'?id+':else':id);
   if(['failed','paused','unsure'].includes(x.state))at[id]={text:'Needs you',tone:'bad'};
   if(x.state==='asked')at[id]={text:'Waiting for your answer',tone:'wait'}}}
 for(const [id,x] of Object.entries(n))at[id]??={text:plural(x,'time')};
 return at}
function changes(old,flow,words,runs,names){
 if(!old)return {changes:[],replay:null};
 const changes=changesOf(old,flow,{names}),was=sayFlow(old,{names}),same=sameSteps(old,flow,{names});
 // a setting of the whole flow is shown at the line that says it (how long it waits for more messages), when that is all that changed there
 const whole=changes.find(x=>x.at==='flow'),moved=whole&&Object.keys({...old,...flow}).filter(k=>!['starts','steps','version'].includes(k)&&!sameSettings(old[k],flow[k]));
 const home=moved?.length===1&&[...words.starts,...words.lines].find(l=>[...l.parts,...l.sub||[]].some(p=>p.at==='flow'&&p.key.split('.')[0]===moved[0]));if(home)whole.at=home.id;
 for(const l of [...words.starts,...words.lines]){
  if(!changes.some(x=>x.at===l.id||l.holds?.includes(x.at)))continue;
  l.changed=true;const before=[...was.starts,...was.lines].find(x=>x.id===same.get(l.id));
  for(const p of [...l.parts,...l.sub||[]])if(p.key){
   const x=[...before?.parts||[],...before?.sub||[]].find(x=>x.key===p.key&&x.at===(p.at&&same.get(p.at)));
   if(x&&x.text!==p.text)p.was=x.text}}
 if(!changes.length||!runs.length)return {changes,replay:null};
 const r=replay(flow,runs,{from:old}),branch=changes.find(c=>r.at[c.at]),x=branch&&r.at[branch.at];
 // Runs that cannot be replayed without an agent say nothing about the change: no line of zeros then.
 const known=runs.length-r.unknown;if(x?!x.of:known<1)return {changes,replay:null};
 // a check that is new let nobody by before, and nobody was held up by it either
 const before=x&&runs.filter(t=>['then','else'].includes(t.steps[same.get(branch.at)]?.out?.took));
 const text=x?x.yes+' of the last '+x.of+' would pass, '+(before.length?'it was '+before.filter(t=>t.steps[same.get(branch.at)].out.took==='then').length:x.of===1?'without this check it went on':'without this check all '+x.of+' went on'):
  r.moved.length?r.moved.length+' of the last '+known+' would go another way':'The last '+(known===1?'run':known+' runs')+' would go the same way, with what you changed';
 return {changes,replay:{text:text+(r.unknown?', '+r.unknown+' need another test':'')}}}

export function createFlowRoutes({lacks=()=>'',twice=()=>false,picture,waiting,give,past,mine,learn,store,runner,starts,apps,names,rights,readBody,send,inspect,reach,payers,now=Date.now,chatOf,events,people,agents,live=true,log=console.warn}){
 function access(u,f){return !!f&&agentsOf(f).every(a=>editable(rights(u,a)))}
 function mayAnswer(u,f){return access(u,f)||rights(u,f.agent)==='chat'&&agentsOf(f).length===1&&f.approver.users.includes(u.id)}
 function ownerSettings(f,old){return ['approver','limits'].some(k=>!sameSettings(f[k],old?.[k]??DEFAULTS[k]))}
 // was: what counts as there already, the saved flow or, for a change to a draft, that draft
 const allowed=(u,f,was)=>{const no=lacks(u,f,was);if(no)error(403,no)};
 function validate(u,f,rec,was=rec.live){
  const c=checkFlow(f,{events});
  if(c.errors.length)error(400,c.errors.map(x=>x.text).join(' '));
  if(c.flow.starts.some(s=>typeof s.id!=='string')||[...walk(c.flow.steps)].some(x=>typeof x.step.id!=='string'))error(400,'Use text ids for starts and steps.');
  if(!access(u,c.flow)||rights(u,rec.agent)!=='owner'&&ownerSettings(c.flow,rec.live))denied();
  allowed(u,c.flow,was);return c}
 // A step that the app cannot do is never saved or turned on, whoever wrote it. What was already there stays editable.
 async function real(f,before){
  const [x]=await inspect?.(f.agent,f,before)||[];
  if(x)error(400,x.title+'. Ask '+names.agent(f.agent)+' in the chat to fix it.')}
 // The server supplies a chat resolver so the same privacy rule as the chat list applies.
 function chat(u,rec){return chatOf?{chat:chatOf(u,rec)??null}:{}}
 function info(u,r,f,edit){return {id:r.id,...(edit&&r.draft?{mark:markOf(r.draft)}:{}),agent:r.agent,agentName:names.agent(r.agent),name:fullName(f),on:r.on,version:r.version,draft:!!r.draft,tz:f.tz,...(edit?chat(u,r):{})}}
 // The starts whose people get an answer from this flow. The agent of the chat waits for it (flows-turn.mjs).
 const held=(f,ahead)=>f.starts.filter(s=>s.on==='event'&&s.event==='message.in'&&ahead(f.steps,s.platform)),replied=f=>held(f,replyAhead),settled=f=>held(f,decides);
 // Two flows that both write back to the same people: one of them goes first, and that is said before it is on (flows-turn.mjs).
 const unpaid=async(u,f)=>{const l=paidStarts(f),x=l.length&&payers?paidText(f.agent,await payers(),a=>visible(rights(u,a))?names.agent(a):''):null;return x?l.map(s=>({at:s.id,...x})):[]};
 // on, and nothing can start it: that is its state, not "Ready for the next one"
 const unheard=(s,used,f,[x])=>!x||paidStarts(f).length<f.starts.length?s:s.tone==='ok'&&!used.starts?{...s,title:x.label,text:x.text,tone:x.kind==='elsewhere'?'wait':'ok'}:s.text==='Ready to turn on'&&x.kind==='elsewhere'?{...s,text:x.label}:s;
 const rivals=async(r,f)=>rivalsOf(r,f,await store.list({agent:f.agent})).map(x=>({at:x.at,...orderText(x)}));
 // Runs of the last days that stopped at a fault and have not been tried again: worth one tap once it is put right. That is a newer version, or the same
 // one that works again since (the tab has its old name back). What one customer wrote does not get better by itself, so that is not counted.
 // A row that was not there is put right in the sheet, so that one can be tried again at any time.
 const failedRuns=(runs,r)=>{const fell=(x,why)=>Object.values(x.steps).some(s=>s.state==='failed'&&s.reason===why),well=Math.max(0,...runs.filter(x=>x.state==='done'&&x.version===r.version).map(x=>x.at));
  return runs.filter(x=>x.state==='failed'&&!x.trimmed&&x.at>now()-7*864e5&&r.on&&(x.version!==r.version||fell(x,'row')||x.at<well&&!fell(x,'value'))).slice(0,20)};
 function riskList(f,r){
  const out=risksOf(f).map(x=>({...x,label:'Goes out without asking you'})),known=new Set(keySites(r.live).map(x=>x.site));
  for(const x of keySites(f))if(!known.has(x.site))out.push({at:x.at,kind:'key',label:'Uses the saved key '+x.key,text:'The saved key '+x.key+' goes to '+x.host});
  const who=names.agent(f.agent);
  if(twice(f.agent))for(const s of settled(f))
   out.push({at:s.id,kind:'double',label:who+' still answers here',text:who+' still answers here, so this flow does not '+(replied(f).includes(s)?'write back':'keep '+who+' silent')+' yet. It starts to after the next update of the engine'});
  const bad=runner.failedTest?.(f,!!r.draft);if(bad)out.push({at:bad.step,kind:'failed',label:'The last test stopped here',text:'The last test stopped: '+sayFault(bad,{names,flow:f}).title});
  // nobody answers at all: worth a look before it is on
  for(const {step:s} of walk(f.steps))if(s.do==='stop'&&s.silent)out.push({at:s.id,kind:'silent',label:'Nobody answers here',text:who+' does not answer either when it stops with “'+String(s.why||'').slice(0,60)+'”'});
  // you see a reply first, and who does not come to you is said at the check that decides it
  for(const x of pastYou(f))out.push({at:x.at,kind:x.kind,...pastText(x,who)});
  // started by hand there is no payment and no message, so a step that uses one stops there
  const used=startRefs(f).filter(x=>x.ref.startsWith('start.')&&!START_ALWAYS.includes(x.ref.slice(6)));
  if(used.length)for(const s of f.starts)if(s.on==='hand')out.push({at:s.id,kind:'hand',label:'By hand there is no “'+valueName(used[0].ref).slice(0,40)+'”',text:'Started by hand it has no “'+valueName(used[0].ref).slice(0,40)+'”, so a step that uses it stops'});
  return out}
 async function needs(f,edit,r,met=[]){
  // A step that met a lost sign-in knows it before the list of connections does.
  const lost=new Map([...met,r.trouble,...r.trouble?.others||[],...starts.problems?.(r)||[]].filter(x=>x?.app&&['signin','access','off'].includes(x.reason)).map(x=>[x.app.toLowerCase(),x.reason]));
  const needs=(await apps.needs(f)).map(n=>n.state==='connected'&&lost.has(n.app.toLowerCase())?need(n.app,n.name,lost.get(n.app.toLowerCase())):n);
  for(const n of needs){
   if(!edit){n.button=null;continue}
   if(n.state==='waiting'){
    const s=f.starts.find(s=>s.on==='webhook'&&s.app===n.app);
    if(s)n.button={...n.button,address:await starts.address(f.id,s.id)}}}
  return needs}
 function fix(x,flow){const v=sayFault(x,{names,flow}),s=findStep(flow,x.step),key=x.need&&s?placeOfValue(s,x.need):'';return {title:v.title,text:v.todo,button:{...v.button,app:x.app,...(key?{key}:{})}}}
 // What an answer does, when the question does not show it: under "is the money in?" stood only "Send", and the text that went out nobody had read. And a
 // question that showed "the price is 100" stood before a reply that said 999 (2 Jan 2027). So: every send behind it, also after a wait and through an app's
 // own tool, unless it is just what was shown.
 // With choices of its own, each with what follows on it.
 function goesOut(f,id,r,{text:shown,options}){
  const rest=l=>{for(const [i,s] of l.entries()){if(s.id===id)return l.slice(i+1);for(const k of ['then','else']){const x=rest(s[k]||[]);if(x)return [...x,...l.slice(i+1)]}}return null},lines=sayFlow(f,{names}).lines;
  const known={start:r.start};for(const {step:s} of walk(f.steps))if(r.steps[s.id]?.state==='done'&&s.do!=='if'){if(s.do==='look')Object.assign(known,r.steps[s.id].out);else known[s.id]=r.steps[s.id].out}
  const same=(a,b)=>String(a).replace(/\s+/g,' ').trim()===String(b).replace(/\s+/g,' ').trim();
  const after=choice=>{
   const out=[],scope={...known,[id]:{choice,text:shown}};let open=false,later=false;   // open: a step in between still has to find something out
   const asShown=v=>typeof v==='string'?v.trim()==='{'+id+'.text}':!!v&&typeof v==='object'&&Object.values(v).some(asShown);
   const go=list=>{for(const s of list){
    if(out.length>=4||s.do==='stop'||s.do==='ask')return true;
    if(s.do==='wait'){later=true;continue}
    if(s.do==='if'){let yes;if(open||s.once||usesFirst(s.test))return true;try{yes=checkTest(s.test,scope)}catch{return true}if(go(s[yes?'then':'else']||[]))return true;continue}
    if(s.do!=='send'){open=true;continue}
    const l=lines.find(x=>x.id===s.id),x=!s.tool&&s.text&&fillText(unnamed(s.text,scope),spoken(f,scope)),whole=x&&!x.missing.length;
    if(shown&&(whole?same(x.text,shown):s.tool&&asShown(s.args)))continue;
    out.push({line:flat(l),...(later?{later}:{}),text:whole?mask(x.text).slice(0,4000):(l.sub||[]).map(p=>p.t??p.text).join('')})}};
   go(rest(f.steps)||[]);return out};
  if(!options)return after('yes');
  const ways=options.map(o=>after(o)),one=JSON.stringify(ways[0]);
  return ways.every(w=>JSON.stringify(w)===one)?ways[0]:ways.flatMap((w,i)=>w.map(x=>({on:options[i],...x}))).slice(0,8)}
 function asks(u,f,r){
  if(r.state==='unsure'&&!r.trimmed&&access(u,f)){
   const step=Object.keys(r.steps).find(id=>r.steps[id].state==='unsure'),s=findStep(f,step);
   if(s)return [{run:r.id,step,question:'Did this send arrive?',text:'Check '+names.app(sendsTo(s,r))+' before sending again.',edit:false,
    options:['Already Sent','Send Now'],at:r.steps[step].at,name:r.start.name||'',to:names.app(sendsTo(s,r))}]}
  if(r.state!=='asked'||!r.ask||!mayAnswer(u,f))return [];
  const {step,question,edit,options,at}=r.ask;
  // the customer's own words stand above it already: what is worth reading there is what goes out after a yes
  const text=!edit&&r.ask.text&&r.ask.text===r.start.text?'':r.ask.text;
  const where=[...walk(f.steps)].map(w=>w.step).find(x=>x.do==='send'&&(x.text?.includes?.('{'+step+'.text}')||x.text?.includes?.('{'+findStep(f,step)?.show+'}')));
  // their words stand under the question already, so a question that ends with them is cut there
  const who=wrote(r),i=who.said?question.indexOf(who.said):-1,short=i>0?question.slice(0,i).replace(/[^.?!\n]*$/,'').trim():question;
  const goes=goesOut(f,step,r,r.ask);
  return [{run:r.id,step,question:short||question,text,edit,options,at,to:where?names.app(sendsTo(where,r)):'',...(goes.length||!text&&!edit&&!options?{goes}:{}),...who}]}
 // "Another flow answered" left somebody looking for it: the one that wrote back to the same message, or asks about it (2 Jan 2027).
 async function first(r,run){
  if(run.turn!=='other'||run.trimmed)return run;
  for(const x of await store.list({agent:r.agent})){
   if(x.id===r.id||!x.live)continue;
   const wrote=[...walk(x.live.steps)].map(w=>w.step).filter(s=>s.do==='ask'||repliesTo(s,run.start.data?.platform)).map(s=>s.id);
   if([...(await store.openRuns()).filter(y=>y.flow===x.id),...await store.runs(x.id,{limit:100})].some(y=>y.keys?.some(k=>run.keys?.includes(k))&&wrote.some(id=>['sent','unsure','asked'].includes(y.steps[id]?.state))))
    return {...run,other:{id:x.id,name:fullName(x.live)},why:'“'+fullName(x.live).slice(0,60)+'” answered, so this flow did not write back.'}}
  return run}
 // Who it is about and what they said: two people can have the same name.
 function wrote(r){
  const s=r.start||{},n=/^\+?(\d{8,15})(?:@|$)/.exec(String(s.contact||'').replace(/[\s()-]/g,''))?.[1],chat=s.kind==='event'&&s.data?.platform;
  // what was sent besides the words: the picture itself when the box has a copy, else where to look for it
  const kind=chat&&s.data.kind!=='text'&&Object.hasOwn(KINDS,s.data.kind)?KINDS[s.data.kind]:'',text=kind?String(s.text||'').split('\n').filter(l=>l!=='['+kind.replace(/^a /,'')+']').join('\n').trim():s.text,pics=s.data?.pics;
  return {name:s.name||'',...(chat&&n?{from:'+'+n}:{}),...(chat&&text?{said:mask(String(text)).slice(0,600)}:{}),...(chat&&(text||kind)?{saidAt:s.at||r.at}:{}),
   ...(kind?{sent:'Sent '+kind+', which is in '+names.app(chat)}:{}),...(kind&&Array.isArray(pics)&&pics.length?{pics:pics.map((_,i)=>'/ui/flows/'+r.flow+'/runs/'+r.id+'/picture?n='+i)}:{})}}
 // People whose message waits because the agent may not answer it unseen (flows-turn.mjs, "held").
 async function waitersOf(u,runs,versionOf){
  const out=[];
  for(const r of runs)if(!r.trimmed){const x=await waiting?.(r);if(!x)continue;const f=await versionOf(r);if(f&&(access(u,f)||mayAnswer(u,f)))out.push({run:r.id,at:r.at,app:names.app(r.start.data.platform),...wrote(r),give:x.give})}
  return out.sort((a,b)=>a.at-b.at)}
 function history(u,r){
  const versions=new Map();
  return async run=>{
   if(!versions.has(run.version))versions.set(run.version,run.version===r.version?r.live:await store.flowAt(r.id,run.version));
   const f=versions.get(run.version);return f&&visible(rights(u,f.agent))?f:null}}
 function status(r,gaps,used,waiting,missing=[],busy=0){
  const issue=r.trouble||starts.problems?.(r)[0];
  if(issue){const x=sayFault(issue,{names,flow:r.live||r.draft});return {tone:'bad',title:x.title,text:x.todo}}
  if(waiting)return {tone:'wait',title:'Waiting for your answer',text:plural(waiting,'question')};
  const f=r.draft||r.live,[at]=starts.next?.(f,1)||[],next=at?cap(when(at,f.tz)):'';
  // a list is looked at now and then, and what stood there before is not news: both were a surprise to somebody who had just turned one on
  const looks=f.starts.find(s=>s.on==='rows'&&s.every),again=looks&&r.on&&starts.nextLook?.(r),rows=looks?'It looks '+(again?'again at '+new Date(again).toLocaleTimeString('en-GB',{timeZone:f.tz,hour:'2-digit',minute:'2-digit'}):'every '+period(looks.every))+', and '+(looks.tool==='google_gmail'?'emails':'rows')+' already there are left alone':'';
  if(r.draft)return {tone:'draft',title:'Draft',text:gaps.length?plural(gaps.length,'question')+' open':runner.failedTest?.(f,true)?'The last test stopped: '+sayFault(runner.failedTest(f,true),{names,flow:f}).title:r.live?'Changes to save':missing.length?missing[0].name+': '+missing[0].label.toLowerCase():'Ready to turn on'+(next?'. First start: '+next:rows?'. '+rows:'')};
  // a start is counted, not a message that went out: a run that stopped at its first check ran as well
  const sends=[...walk(f.steps)].map(w=>w.step).filter(s=>s.do==='send'),did=sends.every(s=>s.tool)?'It saved something':'It sent something';
  // "Ran 5 times today" over one message that went out was read as five sales
  const less=sends.length&&!busy&&used.did<used.starts,some=sends.every(s=>s.tool)?' saved':' sent';
  return r.on?{tone:'ok',title:!used.starts?'No runs today':less?used.starts===1?'Checked once today, nothing'+some:used.starts+' checked today, '+(used.did||'none')+some:'Ran '+(used.starts===1?'once':used.starts===2?'twice':used.starts+' times')+' today',text:[used.starts&&sends.length&&!less?busy&&!used.did?plural(busy,'run')+' still under way':used.starts===1?did:used.did>=used.starts?did+' each time':did+' '+(used.did===1?'once':used.did+' times'):'',used.starts?used.tokens?'AI used '+short(used.tokens)+' tokens':busy?'':'No AI was needed':'',next?'Next start: '+next:used.starts?'':rows||'Ready for the next one'].filter(Boolean).join('. ')}:{tone:'quiet',title:'Off',text:settled(r.live).length?'It starts nothing. '+names.agent(r.agent)+' answers as always':'It starts nothing',...(used?.tokens?{spent:', '+short(used.tokens)+' tokens today'}:{})}}
 async function list(u,q){
  const flows=[],requested=q.get('chat'),rows=(await store.list({agent:q.get('agent')||undefined})).filter(r=>!r.removed&&visible(rights(u,r.agent)));
  const open=rows.length?await store.openRuns():[];
  for(const r of rows){
   const f=r.draft||r.live;if(!f)continue;
   const mine=open.filter(x=>x.flow===r.id),waiting=mine.filter(x=>x.state==='asked').length;
   const used=await store.used(r.id),state=unheard(status(r,openOnes(checkFlow(f).gaps),used,waiting,[],mine.length-waiting),used,f,await unpaid(u,f)),link=chat(u,r);
   flows.push({id:r.id,agent:r.agent,agentName:names.agent(r.agent),name:fullName(f),on:r.on,tone:state.tone,text:state.tone==='draft'&&r.on&&r.live?'On, changes not saved yet':state.title+(state.tone==='ok'&&used.tokens?', '+short(used.tokens)+' tokens':state.spent||''),...(used.usd&&(state.tone==='ok'||state.spent)?{usd:used.usd}:{}),...(r.on&&r.live&&starts.next?.(r.live,1)?.[0]?{next:starts.next(r.live,1)[0]}:{}),
    apps:needsOf(f).map(x=>x.app==='google'&&x.tools.length===1?x.tools[0]:x.app),...link,here:!!requested&&requested===(chatOf?link.chat:r.chat)})}
  return {flows:flows.sort((a,b)=>Number(b.here)-Number(a.here))}}
 // What would have gone out, word for word: that is what somebody wants to read in a try-out.
 const heads=['subject','title'],bodies=['text','body','message','content','caption','html'];
 function content({to,text}){
  if(typeof to==='string')return text;
  if(Array.isArray(to?.values))return to.values.map(x=>[].concat(x).join(' · ')).join('\n');
  const words=[heads,bodies].map(l=>l.map(k=>to?.[k]).find(x=>typeof x==='string'&&x.trim())).filter(Boolean);
  return words.join('\n')||(to?.json?JSON.stringify(to.json):'')}
 // Two rows of one customer, or two payments of one day: what tells them apart stands next to the name.
 const whoOf=({start})=>mask(nameOf(start));
 const leftNote=(f,t)=>{const l=[...walk(f.steps)].map(w=>w.step).filter(s=>s.do!=='send'&&t.steps[s.id]?.state==='would');
  return !l.length?'':l.every(s=>s.do==='look')?'An example cannot be looked up, so that part has example values':'Work that could change something was left out, with example values instead'};
 const wouldSend=(f,t)=>[...walk(f.steps)].filter(({step:s})=>s.do==='send'&&t.steps[s.id]?.state==='would').map(({step:s})=>{
  const out=t.steps[s.id].out,to=s.tool?'':s.to==='me'?'you':s.to==='{start.contact}'?t.start.name||out.to:out.to;
  return {at:s.id,app:sendsTo(s,t),name:productAt(f,s.id)||names.app(sendsTo(s,t)),to:mask(String(to)).slice(0,120),text:mask(String(content(out)||'')).slice(0,4000),...rowIn(out.to)}});
 const sendsOf=async(f,t)=>inRow(f,await toYou(f,wouldSend(f,t)));
 // Several messages at once: who would answer each of them (flows-rehearse.mjs). Kept with the flow until the next one.
 const rehearsal=createRehearsal({store,test:(...a)=>runner.test(...a),mark:(...a)=>runner.noteTest?.(...a),sendsOf,names});
 async function rehearse(r,f,texts,choice){
  const start=talksAt(f),{input}=await starts.example({...f,id:r.id},start.id),x=await rehearsal.many(r,f,start,input,texts,choice);
  await store.setTried(r.id,{of:doesOf(f),at:now(),rows:x.rows});return x}
 // What a run really sent, word for word, for somebody who was not there.
 const sent=(f,run)=>[...walk(f.steps)].filter(({step:s})=>s.do==='send'&&['sent','unsure'].includes(run.steps[s.id]?.state)&&run.steps[s.id].out?.to!=null).map(({step:s})=>{
  const out=run.steps[s.id].out,to=s.tool?'':s.to==='me'?'you':s.to==='{start.contact}'?run.start.name||out.to:out.to;
  return {at:s.id,app:sendsTo(s,run),name:productAt(f,s.id)||names.app(sendsTo(s,run)),to:mask(String(to)).slice(0,120),text:mask(String(content(out)||'')).slice(0,4000),...rowIn(out.to)}});
 // One row of a list goes out as columns with their own names, an empty one too: "a@b.c ·  · Hello" left it open where a word would land.
 const inRow=async(f,l)=>{for(const x of l||[]){
  // a row that is there already, and what changes in it
  if(x.one){const one=x.one,tab=fullPlace(names,findStep(f,x.at).args),show=v=>mask(String(v??'').replace(/^'(?=[=+@-])/,'')).slice(0,600);delete x.one;if(tab)x.tab=tab.slice(0,120);
   x.text='';x.where=Object.entries(one.match).map(([k,v])=>mask(k).slice(0,60)+' '+show(v)).join(', ').slice(0,160);x.cells=Object.entries(one.set).slice(0,40).map(([k,v])=>({label:mask(k).slice(0,60),text:show(v)}));continue}
  const s=findStep(f,x.at),v=x.row;delete x.row;if(!Array.isArray(v)||v.length>40)continue;
  const tab=fullPlace(names,s.args),{columns=[]}=await starts.known?.(f.agent,f.id,{on:'rows',app:s.app,tool:s.tool,args:{action:'read',spreadsheet:s.args?.spreadsheet,range:s.args?.range,...(s.args?.account?{account:s.args.account}:{})}})||{};
  if(tab)x.tab=tab.slice(0,120);
  x.cells=v.map((y,i)=>({label:mask(columns[i]||'Column '+String.fromCharCode(65+i%26)).slice(0,60),text:mask(String(y??'')).slice(0,600)}))}
  return l};
 const rowIn=to=>Array.isArray(to?.values)&&to.values.length===1&&Array.isArray(to.values[0])?{row:to.values[0]}:isObject(to?.match)&&isObject(to.set)?{one:to}:{};
 // "You" is a number on a channel: its end stands there, so it can be recognised without asking an agent.
 const toYou=async(f,l)=>{for(const x of l||[])if(x.to==='you'){const id=String(await mine?.(f.agent,x.app)||'').replace(/@.*$/,'');if(id.length>4)x.to='you, ending in '+id.slice(-4)}return l};
 // Seven days next to the runs: what this one costs is asked for here, not on the page of all agents.
 async function weekOf(r){
  const days=await Promise.all([0,1,2,3,4,5,6].map(n=>store.used(r.id,localParts(now()-n*864e5,(r.live||r.draft).tz).day))),sum=k=>days.reduce((a,x)=>a+(x[k]||0),0),n=sum('starts'),t=sum('tokens');
  return n?{week:'7 days: '+plural(n,'run')+', '+(t?short(t)+' tokens':'no AI used'),...(t&&days.every(x=>!x.tokens||x.usd)?{weekUsd:sum('usd')}:{})}:{week:''}}
 // At list prices (prices.mjs), as on the page Usage. Nothing is said of a model whose price is not known.
 const costOfRun=run=>{const l=Object.values(run.costs||{});return l.length&&!l.includes(null)?{usd:l.reduce((a,x)=>a+x,0)}:{}};
 // One request in the chat can change two flows, and only one stands in the panel: the other one was nearly never saved (a tester's customer, 2 Jan 2027).
 const others=async r=>!r.chat?[]:(await store.list({agent:r.agent})).filter(x=>x.id!==r.id&&x.draft&&JSON.stringify(x.chat)===JSON.stringify(r.chat)&&Math.abs(x.updated-r.updated)<36e5).slice(0,3).map(x=>({id:x.id,name:fullName(x.draft),text:x.live?'changes not saved':'not on yet'}));
 async function view(u,r,{card=false,trial,note,of,all,row}={}){
  const f=r.draft||r.live;if(!f)gone();
  await learn?.(f.agent,f);
  const edit=access(u,f)&&(!r.live||access(u,r.live)),flow=info(u,r,f,edit),words=sayFlow(f,{names}),{starts:begin,lines}=words;
  const required=await needs(f,edit,r,trial?Object.values(trial.steps).filter(s=>s.error):[]),gaps=edit?checkFlow(f).gaps:[];
  if(!edit)for(const l of [...begin,...lines])delete l.sub;
  else if(!twice(f.agent))for(const s of settled(f)){const l=begin.find(x=>x.id===s.id);if(l)l.note=names.agent(f.agent)+' answers only when this flow does not'}
  const open=(await store.openRuns()).filter(x=>x.flow===r.id);
  if(card)return {flow:r.id,name:flow.name,state:starts.problems?.(r)[0]||['signin','access','off'].includes(r.trouble?.reason)?'broken':r.trouble?'fell':open.some(x=>x.state==='asked')?'waiting':r.draft?r.on?'changed':'draft':r.on?'on':'off',say:[...begin.map(l=>onlyFor(l,f)),...lines.map(flat)],needs:required,ask:openOnes(gaps)};
  const ended=edit?await store.runs(r.id,{limit:20}):[];
  if(edit)for(const x of [...await store.runs(r.id,{state:'unsure',limit:50}),...await store.held([r.id])])if(!ended.some(y=>y.id===x.id))ended.push(x);
  const last=[],runs=[],questions=[],stands=new Map(),old=history(u,r),held=await waitersOf(u,[...open,...ended],old);
  for(const run of attempts(open,ended)){
   const version=await old(run);if(!version)continue;
   questions.push(...asks(u,version,run));
   if(!edit||!access(u,version))continue;
   runs.push(run);if(version!==f&&!stands.has(run.version))stands.set(run.version,new Map([...sameSteps(version,f,{names})].map(([at,was])=>[was,at])));
   if(last.length<10){const {tone,text,title}=sayRun(version,await first(r,run),{names});last.push({id:run.id,at:run.at,name:whoOf(run)||flow.name,tone,text:text.replace(/^A step failed/,()=>title)})}}
  const diff=changes(edit&&r.draft&&(r.live||r.before&&access(u,r.before)&&r.before),f,words,runs.filter(x=>x.version===r.version),names);
  const count=required.filter(x=>x.state!=='connected').length;
  const used=await store.used(r.id),lost=await unpaid(u,f);let state=unheard(status(r,openOnes(gaps),used,questions.length,required.filter(x=>x.state!=='connected'&&x.state!=='waiting'),open.filter(x=>x.state!=='asked').length),used,f,lost),at=counts(runs,run=>stands.get(run.version)),fixes={},sends;
  if(edit)for(const x of [r.trouble,...r.trouble?.others||[],...starts.problems?.(r)||[]])if(x)fixes[r.draft&&r.live?stands.get(r.version)?.get(x.step)||x.step:x.step]=fix(x,r.live||f);
  if(trial){
   const result=sayRun(f,trial,{names});at=result.at;fixes={};
   sends=row?.sends||await sendsOf(f,trial);
   state={tone:result.tone,title:trial.state==='failed'?trial.why:'Test finished',text:[trial.state==='silent'&&trial.why?(sends.length?'Then it ends: ':'It has nothing to do here: ')+trial.why.replace(/\.$/,''):trial.state==='skipped'&&trial.why?trial.why.replace(/\.$/,''):'','Nothing was sent',leftNote(f,trial),note?.replace(/\.$/,'')].filter(Boolean).join('. '),...costOfRun(trial)};
   for(const [id,s] of Object.entries(trial.steps))if(s.error)fixes[id]={...fix({...s,step:id},f),title:s.error}}
  return {flow,state,starts:begin,lines,picture:pictureOf(f,{names}),at,needs:required,needText:count?(count<required.length?count+' of '+required.length+' apps':count===1?'1 app':count+' apps')+(count===1?' needs you':' need you'):'All apps are connected',
   gaps,...diff,...(r.live?{}:{said:true}),...(edit&&!trial?{failed:failedRuns(runs,r).length}:{}),risks:[...riskList(f,r),...lost,...edit?await rivals(r,f):[]],fixes,asks:trial?[]:questions,...(held.length&&!trial?{held,agent:names.agent(f.agent)}:{}),last,...(last.length?await weekOf(r):{}),...(trial?{trial:{sends,...(of>1?{of,all}:{}),...(row?{line:row.line,tone:row.tone}:{})}}:{}),...(edit&&!trial&&r.tried?{tried:{rows:r.tried.rows,at:r.tried.at,sum:sumOf(r.tried.rows,names.agent(f.agent)),...(r.tried.of===doesOf(f)?{}:{old:true})}}:{}),...(edit&&r.draft&&!trial?{also:await others(r)}:{}),may:{edit,on:edit,answer:edit||!!questions.length,remove:edit&&rights(u,r.agent)==='owner'}}}
 // The start a try-out uses: the last real one of this version, or an example. For a message it is somebody new with the last one's words: the same
 // customer is in every list by now and would only show the stop.
 // What a try-out begins with: the messages of the last one, else what people wrote lately, in this flow or to this agent. A flow that looks for a
 // picture gets one as well. And your own answer to its question.
 async function tries(u,r,f){
  const q=[...walk(f.steps)].map(w=>w.step).find(s=>s.do==='ask'),out={texts:[],...(q?{choices:q.options||['Yes','No']}:{})},start=talksAt(f);if(!start)return out;
  const ran=[...(await store.openRuns()).filter(x=>x.flow===r.id),...await store.runs(r.id,{limit:40})].sort((a,b)=>b.at-a.at).filter(x=>x.start?.kind==='event'&&typeof x.start.text==='string').map(x=>x.start.text),
   lately=linesOf(await past?.(u,f.agent,start.platform)||[]),kinds=Object.keys(KINDS).filter(k=>k!=='text'&&[...JSON.stringify(f.steps).matchAll(/\["start\.data\.kind",("\w+"|\[[^\]]*\])/g)].some(m=>m[1].includes('"'+k+'"'))).map(k=>'['+KINDS[k].replace(/^a /,'')+']');
  out.texts=r.tried?r.tried.rows.map(x=>x.text):linesOf(ran).slice(0,5);if(!out.texts.length)out.texts=lately;if(!out.texts.length)out.texts=linesOf([(await starts.example({...f,id:r.id},start.id)).input.text]);
  for(const k of kinds)if(!out.texts.some(t=>t.startsWith(k)))out.texts=[...out.texts.slice(0,9),k];
  if(lately.length&&lately.join()!==out.texts.join())Object.assign(out,{past:lately.map(t=>mask(t)),from:names.app(start.platform||'whatsapp')});
  return {...out,message:true,texts:out.texts.map(t=>mask(t)),...(kinds.length?{kinds}:{})}}
 async function sampleOf(r,f){
  const last=(await store.openRuns()).find(x=>x.flow===r.id&&x.version===r.version)?.start||(await store.runs(r.id,{limit:10})).find(x=>x.version===r.version)?.start;
  const from=f.starts.find(s=>s.id===last?.sid),message=from?.on==='event'&&from.event==='message.in';
  if(last&&!message&&from)return {input:last,note:'It used the last start.'};
  const made=await starts.example({...f,id:r.id},message?from.id:undefined);
  return message&&last.text?{input:{...made.input,text:last.text},note:'It used an example customer with the last message.'}:made}
 // Is everything it sends to there, now? Asked when somebody turns it on, so the first customer is not the one who finds out.
 async function reached(f,before){
  const had=new Set([...walk(before?.steps||[])].map(({step:s})=>s.app+'|'+(s.to==='me'?'me':s.args?.spreadsheet)));
  const list=[...walk(f.steps)].map(x=>x.step).filter(s=>s.do==='send'&&(s.tool||s.to==='me')&&!had.has(s.app+'|'+(s.to==='me'?'me':s.args?.spreadsheet))).slice(0,8);
  for(const [i,e] of (await Promise.all(list.map(s=>reach?.(f.agent,s)))).entries())if(e){const v=sayFault({...e,step:list[i].id},{names,flow:f});error(400,v.title+'. '+v.todo+'.')}}
 async function pick(u,f,q){
  const at=q.get('at'),key=q.get('key'),s=at==='flow'?f:findStep(f,at),value=valueOf(key,s);
  if(!s||!key||value===undefined&&key!=='again')error(400,'Choose a word in the flow.');
  const words=sayFlow(f,{names}),l=[...words.starts,...words.lines].find(x=>[...x.parts,...x.sub||[]].some(p=>p.key===key&&(p.at||x.id)===at));
  const part=l&&[...l.parts,...l.sub||[]].find(p=>p.key===key&&(p.at||l.id)===at);
  if(!part)error(400,'Choose a word in the flow.');
  const p={title:value?.todo||label(key.split('.').at(-1)),kind:part.kind,value:value?.todo?'':value??false},flat=key.split('.').at(-1),row=key==='args.values'&&s.do==='send';
  // the values this step can use, by the names a person knows
  const values=async()=>{const seen=new Map();for(const x of f.starts)seen.set(x.id,await starts.known?.(f.agent,f.id,x)||{});return valuesAt(f,at,x=>startGives(x,seen.get(x.id)))};
  if(value?.todo){p.gap=true;if(value.options)p.options=value.options}
  else if(part.kind==='app'){p.title='Which app';p.options=[...s.do==='send'&&!s.tool&&f.starts.every(x=>x.event==='message.in')?[{value:REPLY,label:'Where They Wrote',state:'connected'}]:[],...(await apps.list(f.agent)).map(x=>({value:x.app,label:x.name,state:x.state}))]}
  else if(part.kind==='agent'&&agents)p.options=(await agents()).filter(a=>editable(rights(u,a))).map(a=>({value:a,label:names.agent(a)}));
  else if(part.kind==='people'&&people)p.options=people().filter(x=>!x.disabled&&visible(rights(x,f.agent))).map(x=>({value:x.id,label:x.name}));
  else if(part.kind==='think'){p.title='How hard '+names.agent(s.agent)+' thinks';p.options=THINK.map(x=>({value:x,label:label(x)}))}
  else if(key==='job'){p.title='What '+names.agent(s.agent)+' does';p.max=4000}
  else if(/(^|\.)range$/.test(key))p.title='Tab and columns';
  else if(key==='at'){p.title='When';p.value={at:value}}
  else if(key==='days'||/\.days\.0$/.test(key)){p.title='On which days';p.multiple=true;p.options=DAYS.map((l,i)=>({value:i+1,label:l}))}
  else if(key==='dates'){p.title='On which days of the month';p.multiple=true;p.options=[...Array.from({length:28},(_,i)=>({value:i+1,label:String(i+1)})),{value:'last',label:'The last day'}]}
  else if(key==='every'){p.title='Every how many minutes';p.kind='number';p.min=s.on==='rows'?1:5;p.max=1440;p.step=5}
  else if(key==='group.waitSec')Object.assign(p,{title:'How many seconds to wait for more messages',min:1,max:600});
  else if(key==='approver.remindAfterMin')Object.assign(p,{title:'After how many minutes without an answer you get a message',min:5,max:Math.min(10080,f.approver.giveUpAfterMin-1)});
  else if(key==='between'){p.title='Between';p.kind='time'}
  else if(row&&Array.isArray(value)&&value.length===1&&Array.isArray(value[0])){
   const {columns=[]}=await starts.known?.(f.agent,f.id,{on:'rows',app:s.app,tool:s.tool,args:{action:'read',spreadsheet:s.args.spreadsheet,range:s.args.range,...(s.args.account?{account:s.args.account}:{})}})||{};
   Object.assign(p,{title:'What goes in the row',kind:'row',columns,values:await values()})}
  else if(part.kind==='value'&&typeof value==='string'){p.title='Which value';p.options=(await values()).map(x=>({value:x.ref,label:x.label,note:x.example}))}
  else if(key==='reads'){p.title='What the agent reads';p.options=value.map(v=>({value:v,label:typeof v==='string'?v:v.from+' (last '+v.last+')'}))}
  else if(/\.(first|older|newer)\.1$/.test(key)){p.title='How many days';p.min=/first/.test(key)?1:0;p.max=3650}
  else if(/\.(eq|has)\.1$/.test(key)&&valueOf(key.replace(/\.1$/,'.0'),s)==='start.data.kind')Object.assign(p,{title:'What kind of message',multiple:/\.has\.1$/.test(key),options:Object.entries(KINDS).map(([value,l])=>({value,label:cap(l)}))});
  else if(key==='silent'){p.title=names.agent(f.agent)+' stays silent too';p.options=[{label:'Yes',value:true},{label:'No, '+names.agent(f.agent)+' answers',value:false}]}
  else if(key==='before')p.title='Which time';
  else if(key==='again'){p.title='When it becomes so again';p.options=[{label:'Once',value:false},{label:'Every time it becomes so',value:true}]}
  else if(typeof value==='boolean'){
   // the choice that reads as the line will read: under "is no" a yes is stored
   const two=[['yes','no'],['a test payment','a real payment'],['answers','does not answer']].find(x=>x.includes(part.text))||['yes','no'],same=(part.text===two[0])===value||!two.includes(part.text);
   p.options=two.map((x,i)=>({label:cap(x),value:!i===same}))}
  else if(part.kind==='number'){
   const ref=valueOf(key.replace(/\.1$/,'.0'),s);
   if(typeof ref==='string'){const [id,k]=ref.split('.'),g=findStep(f,id)?.gives?.[k];
    p.title=label(k||ref);if(g?.min!=null)p.min=g.min;if(g?.max!=null)p.max=g.max;if(p.min===0&&p.max===100)p.step=10}}
  // several words: written with commas, kept as a list
  if(!p.options&&p.kind!=='row'&&Array.isArray(value)&&value.every(x=>typeof x==='string')||/\.has\.1$/.test(key)&&!p.gap)p.words=true;
  // a page or a list to write in is a name you know, never something out of the message
  if(!p.options&&!(value?.todo&&PLACES.includes(flat))&&typeof p.value==='string'&&(['text','question','job','show'].includes(flat)||key.startsWith('args.')||key==='to')&&flat!=='job')p.values=await values();
  return p}
 async function route(req,p,url,u){
  if(!u?.id)error(401,'Sign in first.');
  const get=req.method==='GET',post=req.method==='POST';
  if(post&&req.headers['x-hui']!=='1')denied();
  if(get&&p==='/ui/flows')return list(u,url.searchParams);
  const m=/^\/ui\/flows\/(fl_[a-z0-9]{4,20})(?:\/(card|pick|example|draft|test|save|undo|on|first|remove|run|again|rotate|runs\/(run_\w+)(?:\/(answer|again|stop|give|picture))?))?$/.exec(p);
  if(!m)gone();
  const [,id,action,runId,verb]=m,r=await store.get(id);
  if(!r||r.removed||!visible(rights(u,r.agent)))gone();
  const f=r.draft||r.live,by=u.name||u.id;
  if(!f)gone();
  if(action==='remove'&&rights(u,r.agent)!=='owner')gone();
  if(get&&(!action||action==='card'))return view(u,r,{card:action==='card'});
  const asked=post?['answer','give'].includes(verb):verb==='picture';   // who may answer a question sees what it is about
  if(!asked&&(!access(u,f)||r.live&&!access(u,r.live)))denied();
  if(get&&action==='pick')return pick(u,f,url.searchParams);
  if(get&&action==='example')return tries(u,r,f);
  let run,version;
  if(runId){
   run=await store.getRun(id,runId);if(!run)gone();
   version=await history(u,r)(run);if(!version)gone();
   if(!(asked?mayAnswer(u,version):access(u,version)))denied();
   if(get&&verb==='picture')return await picture?.(version.agent,run.start?.kind==='event'&&run.start.data?.pics?.[Math.trunc(url.searchParams.get('n'))])||gone();
   if(get&&!verb){
    run=await first(r,run);const {title,text,tone,at}=sayRun(version,run,{names}),words=sayFlow(version,{names});
    return {run:{...(run.other?{other:run.other}:{}),id:run.id,title,text,tone,...costOfRun(run),again:run.state==='failed'&&!run.trimmed,stop:RUN_OPEN.includes(run.state),sends:await inRow(version,await toYou(version,sent(version,run))),...(version.version!==r.version&&run.state==='failed'?{newer:true}:{})},
     flow:{...info(u,r,version,true),version:run.version,draft:false},starts:words.starts.filter(s=>s.id===run.start.sid),lines:words.lines,picture:pictureOf(version,{names}),at,
     fixes:Object.fromEntries(Object.entries(run.steps).filter(([,s])=>s.error).map(([k,s])=>[k,fix({...s,step:k},version)])),asks:asks(u,version,run)}}}
  if(!post)gone();
  let b;try{b=JSON.parse(await readBody(req,1e6)||'{}')}catch{error(400,'Send the change as an object.')}
  if(!isObject(b))error(400,'Send the change as an object.');
  const o={by,base:b.base??r.version,expected:r.draft};
  if(verb){
   if(!live)error(403,'Only the live app can change a run.');
   if(verb==='answer'&&run.state==='unsure'){
    if(!access(u,version))denied();
    if(!asks(u,version,run).some(x=>x.step===b.step&&x.options.includes(b.choice)))error(400,'Choose what happened to this send.');
    await runner.again(id,run.id,{sure:b.choice==='Already Sent'?'sent':'send'},by)}
   else if(verb==='answer'){if(typeof b.step!=='string')error(400,'Say which question this answers.');await runner.answer(id,run.id,b,by)}
   else if(verb==='give'){if(await give?.(run)==='gone')error(409,names.agent(version.agent)+' no longer has this message. Write to them yourself.')}
   else if(verb==='again'){const x=await runner.again(id,run.id,b,by);return {ok:true,...(x?.old?{note:'It goes on with the version it began with, because a part of it went out already'}:{})}}
   else await runner.stop(id,run.id,by);
   return {ok:true}}
  if(action==='draft'){
   if(!isObject(b.op))error(400,'Say what to change.');
   if(b.op.op==='set'&&(typeof b.op.key!=='string'||!Object.hasOwn(b.op,'value')||b.op.key.split('.').some(k=>k==='length'||!k||/^\d+$/.test(k)&&+k>MAX.args)))error(400,'Choose a setting and give it a value.');
   if(b.op.at==='flow'&&/^(limits|approver)(\.|$)/.test(b.op.key)&&rights(u,r.agent)!=='owner')denied();
   const c=validate(u,editFlow(f,b.op),r,f);await real(c.flow,f);await store.setDraft(id,c.flow,o)}
  else if(action==='test'){
   if(!live)error(403,'Only the live app can try out a flow.');
   allowed(u,f,r.live);
   const texts=linesOf(b.text);
   if(texts.length>1&&talksAt(f)){await rehearse(r,f,texts,b.choice);return view(u,await store.get(id))}
   const made=isObject(b.start)?{input:b.start}:await sampleOf(r,f),talk=f.starts.find(s=>s.id===made.input.sid&&s.on==='event'&&s.event==='message.in');
   // the words somebody typed for the try-out, with the rest of the example around them
   if(texts.length){Object.assign(made,{input:messageOf(texts[0],made.input)});made.note='It used your '+(/^\[/.test(made.input.text)?made.input.text.slice(1,-1):'message')+' from an example customer.'}
   if(!talk)return view(u,r,{trial:await runner.test(f,made.input,{yes:true,choice:b.choice}),note:made.note,of:made.of,all:made.all});
   // who answers it: another flow can be first, and then this one writes nothing back
   const x=await rehearsal.one(r,f,talk,made.input,b.choice);runner.noteTest?.(f,x.run);
   return view(u,r,{trial:x.run,note:made.note,row:{...x.row,sends:x.sends}})}
  else if(action==='save'){
   if(r.draft&&b.mark!=null&&b.mark!==markOf(r.draft))error(409,'Check the draft once more, then save.');
   validate(u,f,r);await real(f,r.live);if(r.on)await reached(f,r.live);await store.publish(id,o)}
  else if(action==='undo'){if(!r.live)error(400,'There is no earlier version.');await store.discard(id,o)}
  else if(action==='on'){
   if(typeof b.on!=='boolean')error(400,'Say whether the flow should be on.');
   if(b.on&&!r.live)error(400,checkFlow(f).gaps[0]?.question||'Save the draft before turning it on.');
   if(b.on){allowed(u,r.live,{...r.live,starts:[]});await real(r.live);await reached(r.live)}
   await store.setOn(id,b.on,o)}
  else if(action==='again'){
   if(!live)error(403,'Only the live app can change a run.');
   let n=0;for(const x of failedRuns(await store.runs(id,{limit:50}),r).reverse())try{await runner.again(id,x.id,{},by);n++}catch{}
   if(!n)error(409,'There is nothing left to try again.')}
  else if(action==='first')await store.setRank(id,Math.min(...(await store.list({agent:r.agent})).map(x=>x.rank??x.created))-1,{by});
  else if(action==='remove'){await store.remove(id,o);return {ok:true}}
  else if(action==='rotate'){if(rights(u,r.agent)!=='owner')denied();return {address:await starts.address(id,b.sid,{rotate:true})}}
  else if(action==='run'){
   if(!live)denied();
   const s=r.live?.starts.find(x=>x.on==='hand');if(!s||!r.on)error(409,'Turn on a flow with a manual start first.');
   const key=randomUUID(),result=await runner.start(id,{sid:s.id,kind:'hand',id:key,key,at:now(),data:{}});
   if(!result.run)error(409,'The flow did not take this start.');
   return {run:result.run.id}}
  else gone();
  return view(u,await store.get(id))}
 return Object.assign(async function handle(req,res,p,url,u){
  if(p!=='/ui/flows'&&!p.startsWith('/ui/flows/'))return false;
  try{const x=await route(req,p,url,u);if(x?.buf)send(res,200,x.buf,x.headers);else send(res,200,x)}
  catch(e){const status=[400,401,403,404,409].includes(e.status)?e.status:500;
   if(status===500)log('A flow request could not be completed.');
   send(res,status,{error:status===500?'The flow could not be opened. Try again.':mask(e.message).slice(0,159)})}
  return true},{rehearse})}
