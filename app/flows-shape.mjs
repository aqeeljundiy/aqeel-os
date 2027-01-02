// Flows (2 Jan 2027). Owner's reason: a schedule is one long prompt, so nobody sees which part of it broke, and a model is paid to do the plain
// parts (look in a sheet, compare a number, send a text). A flow is the same work in parts: what starts it, what is looked up, plain checks,
// an agent only where something has to be judged or written, and where the result goes. This file is the one description of that: the shape,
// what is allowed in it, and the small pure functions everything else shares (read a value, fill in a text, decide a check, change one word).
// No files, no network, no clock.
//  - A flow is a tree, not a free graph: "if" holds two lists, and when a list ends the flow goes on after the "if". So it can always be
//    written as sentences, lines never cross, and the sentences, the picture and a run are drawn from this one piece of data.
//  - A check is data ({gte:["a4.score",70]}), never code, and {a4.reply} fills in text only: it never becomes an address, a tool or a command.
//    What an agent wrote (it read a customer's words) is "told" and may not choose where something goes.
//  - Something not decided yet is {todo:"Which sheet?",options:[…]}: fine in a draft, asked in the chat, and the flow cannot be turned on with it.
//  - There is no loop. "Every morning, for each open quote" is a start: a list read at a time, and every row that fits is a start of its own, with its own
//    run, its own key and its own history. So one bad row never stops the others.
//  - "once" on a check: yes only the moment it becomes so, and again after it was not so in between. A website that stays down is one message, not one every 5 minutes.
//  - Nothing is dropped in silence: an unknown setting is an error with the words an agent needs to put it right.

export const V=1;
export const STARTS=['time','event','webhook','rows','hand'];
export const KINDS=['look','if','script','agent','ask','send','wait','stop'];
export const RUN_STATES=['waiting','running','asked','paused','done','silent','skipped','failed','unsure','stopped'];
export const RUN_OPEN=['waiting','running','asked','paused'];                       // not ended: taken up again after a restart
export const STEP_STATES=['running','asked','waiting','paused','done','sending','sent','would','skipped','failed','unsure'];
export const REASONS=['signin','access','off','missing','row','hidden','refused','timeout','busy','empty','value','limit','stopped','unknown'];
export const THINK=['none','low','medium','high','xhigh'];
export const MAX={starts:10,steps:40,deep:4,reads:8,gives:12,name:60,job:4000,text:4000,why:120,args:20000,options:4};
export const DEFAULTS={tz:'Asia/Jakarta',limits:{startsPerDay:300,tokensPerDay:200000,atOnce:3},approver:{users:['owner'],remindAfterMin:5,giveUpAfterMin:1440},maxTokens:8000,think:'low',timeoutSec:120};

const FLOW_ID=/^fl_[a-z0-9]{4,20}$/,AGENT=/^[a-z0-9][a-z0-9_-]{0,63}$/,APP=/^[a-z0-9][\w.-]{0,63}$/i,TOOL=/^[\w.:-]{1,120}$/,STEP_ID=/^a\d{1,3}$/,START_ID=/^s\d{1,2}$/,NAME=/^[a-z][a-zA-Z0-9_]{0,30}$/,HM=/^([01]\d|2[0-3]):[0-5]\d$/;
const PART='[^{}.\\n]{1,60}',REF=new RegExp('^[a-z][a-zA-Z0-9_]{0,30}(?:\\.'+PART+'){0,5}$'),HOLE=new RegExp('\\{([a-z][a-zA-Z0-9_]{0,30}(?:\\.'+PART+'){0,5})\\}','g');
// a setting that says where something goes or what is run: never filled in with what an agent wrote
// what a model writes when it does not know: that is a question, not a value
const MADE_UP=/^(?:todo|tbd|fixme|placeholder)(?:[-_: ].*)?$|^<[^<>]{1,80}>$|^your[-_ ]?[\w-]*(?:id|url|link|address|name|number|email|sheet|database|page|folder|channel|chat)$|^(?:https?:\/\/)?(?:www\.)?your-?\w*\.\w+(?:\/.*)?$|^x{3,}$/i;
const PLACE=/^(to|cc|bcc|from|email|phone|number|recipients?|channels?|chats?|users?|url|uri|link|path|files?|folders?|spreadsheet|document|database|table|sheet|tab|range|calendar|page|parent|ids?|.*_ids?|.*[a-z]Ids?|action|command|query|sql|formula)$/;
// What a step does is fixed words, never a value.
export const CONTROL=/^(?:app|server|tool|tool_?name|action|method|command|run|script|sql|formula(?:value)?|query|requests)$/i;
// Where something goes, or which thing a step is about, may come from the start: the person it is about, anything in a row of your own list, and the id
// of what came in. Never a word or an address that somebody outside wrote into it. Asked when a flow is written and again when it runs (flows-steps.mjs).
const ID_KEY=/^(?:query|ids?|row)$|_ids?$|[a-z]Ids?$/,ROW_KEY=/^(?:order|invoice|booking|quote|ticket|number|no|code|sku|ref|reference)$/i;   // row: the one row that update_row changes
export const mayPlace=(r,key,on)=>{const [,k,...path]=r.split('.');return k==='contact'||(on==='rows'?['id','link','data'].includes(k):ID_KEY.test(key)&&(k==='id'||k==='data'&&(ID_KEY.test(path.at(-1)||'')||key==='row'&&ROW_KEY.test(path.at(-1)||''))))};
const RESERVED=new Set(['start','flow','run','now','constructor','prototype','toString','valueOf','hasOwnProperty']);
const own=(o,k)=>o!=null&&typeof o==='object'&&Object.prototype.hasOwnProperty.call(o,k);
const plain=v=>!!v&&typeof v==='object'&&!Array.isArray(v);
// Gmail is searched, and every third model says "list" for it. What they mean is clear, so it does not cost them a second try.
const asked=x=>x.tool==='google_gmail'&&plain(x.args)&&x.args.action==='list'?{...x.args,action:'search'}:x.args;
// Comments and direct messages that a social media tool reports: they name an account, not somebody a channel can write to.
const SOCIAL=/^(comment|post)\.|^message\.received$/;
// A send whose app is REPLY goes back on the channel the person wrote on, so one flow can answer on all channels. A run knows which one that is.
export const REPLY='reply';
export const sendsTo=(s,run)=>s?.app===REPLY?run?.start?.data?.platform||REPLY:s?.app;
// the same question in two places is one question to a person
export const openOnes=gaps=>gaps.filter((g,i)=>gaps.findIndex(x=>x.question===g.question)===i);
export const isTodo=v=>plain(v)&&typeof v.todo==='string';
const clone=v=>v===undefined?undefined:JSON.parse(JSON.stringify(v));

// What went wrong, in a form the runner can act on. safe: surely nothing left the box (so it may be tried again or go on later); a send that
// failed with safe:false may have arrived and is never repeated by itself. need: the value it was about (start.data.total), want: what it is not (number, date). cause: the same for every flow one broken connection stops.
export class FlowFault extends Error{constructor(text,{reason='unknown',app='',agent='',safe=true,retry=false,need='',want=''}={}){super(text);this.name='FlowFault';if(need)this.need=need;if(want)this.want=want;
 this.reason=REASONS.includes(reason)?reason:'unknown';this.app=app;this.agent=agent;this.safe=!!safe;this.retry=!!retry;this.cause=[app||'-',agent||'-',this.reason].join(':')}}

// ---- values ----
// start.contact, a4.score, sheet.0.Phone number. A list also answers to "count". Only what the run itself holds, never an inherited name.
export function valueOf(ref,scope){let v=scope;for(const k of String(ref).split('.')){if(Array.isArray(v)&&k==='count'){v=v.length;continue}if(!own(v,k))return undefined;v=v[k]}return v}
export const isEmpty=v=>v==null||v===''||(typeof v==='string'&&!v.trim())||(Array.isArray(v)&&!v.length)||(plain(v)&&!Object.keys(v).length);
export function asText(v){if(v==null)return '';if(typeof v==='string')return v;if(typeof v==='number'||typeof v==='boolean')return String(v);if(Array.isArray(v)&&v.every(x=>x==null||typeof x!=='object'))return v.map(asText).filter(Boolean).join(', ');return JSON.stringify(v)}
// what a person is asked to agree to: one value as it is, several as lines with their names
export const showText=v=>plain(v)?Object.entries(v).filter(([,x])=>!isEmpty(x)).map(([k,x])=>{const n=k.replace(/([a-z\d])([A-Z])/g,'$1 $2').replace(/[_-]+/g,' ').toLowerCase();return n.charAt(0).toUpperCase()+n.slice(1)+': '+asText(x)}).join('\n'):asText(v);
export const refsIn=t=>[...String(t??'').matchAll(HOLE)].map(m=>m[1]);
// a text with its {places} filled in once: what is filled in is never read for places again
// blank(ref): this place may be empty, "-" stands there then
export function fillText(t,scope,blank){const missing=[];const text=String(t??'').replace(HOLE,(_,r)=>{const v=given(r,scope);if(isEmpty(v)){if(blank?.(r))return '-';missing.push(r)}return asText(v)});return {text,missing}}
// somebody who gave no name is called by the number or address they wrote from
const given=(r,scope)=>{const v=valueOf(r,scope);return r==='start.name'&&isEmpty(v)?valueOf('start.contact',scope)??v:v};
// An amount that was paid, as a person reads it: 2500000 is 2.500.000, the way the payment messages write it. Only in words; a sheet and a check keep the number.
const PAID=new Set(['payment.paid','order.posted']);
export const spoken=(flow,scope)=>{const s=scope?.start,n=s?.data?.total;return s&&PAID.has(flow?.starts?.find(x=>x.id===s.sid)?.event)&&Number.isSafeInteger(n)?{...scope,start:{...s,data:{...s.data,total:String(n).replace(/\B(?=(\d{3})+(?!\d))/g,'.')}}}:scope};
// the same in a text to that person: "Hi {start.name}, …" becomes "Hi, …"
export const unnamed=(t,scope)=>typeof t==='string'&&isEmpty(valueOf('start.name',scope))&&t.includes('{start.name}')?t.replace(/^\{start\.name\}[\s,.:!]*(.?)/,(_,c)=>c.toUpperCase()).replace(/\s*\{start\.name\}/g,''):t;
// the same through a whole set of arguments; a setting that is exactly one {place} keeps its kind (a number stays a number)
export function fillArgs(v,scope,missing=[]){if(typeof v==='string'){const only=new RegExp('^'+HOLE.source+'$').exec(v);if(only){const x=given(only[1],scope);if(isEmpty(x))missing.push(only[1]);return {value:x===undefined?'':clone(x),missing}}const r=fillText(v,scope);missing.push(...r.missing);return {value:r.text,missing}}
 if(Array.isArray(v))return {value:v.map(x=>fillArgs(x,scope,missing).value),missing};
 if(plain(v))return {value:Object.fromEntries(Object.entries(v).map(([k,x])=>[k,fillArgs(x,scope,missing).value])),missing};return {value:v,missing}}

// ---- checks ----
const words=v=>asText(v).normalize('NFKC').trim().toLowerCase().replace(/\s+/g,' ');
// one person, written two ways: 0812 3456 7890 and +62 812-3456-7890 are one number. Nine equal last digits, and both look like a phone number.
const phone=v=>{const s=words(v);if(!/^[+(]?\d[\d\s().-]{7,20}$/.test(s))return '';const d=s.replace(/\D/g,'');return d.length>=9&&d.length<=15?d.slice(-9):''};
export const same=(a,b)=>{const x=words(a),y=words(b);if(!x||!y)return false;if(x===y)return true;const p=phone(a);return !!p&&p===phone(b)};
const cells=function*(v){if(Array.isArray(v)||plain(v))for(const x of Object.values(v))yield* cells(x);else if(v!=null)yield v};
const num=(v,ref)=>{const n=typeof v==='number'?v:typeof v==='string'&&v.trim()?Number(v.replace(/\s/g,'')):NaN;if(!Number.isFinite(n))throw new FlowFault('"'+String(ref).split('.').pop()+'" is not a number, so it cannot be compared.',{reason:'value',need:String(ref),want:isEmpty(v)?'':'number'});return n};
const COMPARE={gte:(a,b)=>a>=b,lte:(a,b)=>a<=b,gt:(a,b)=>a>b,lt:(a,b)=>a<b};
// the clock a check looks at is the moment of the start, so a run that waited is still judged by when it began
const local=(at,tz)=>{const p=Object.fromEntries(new Intl.DateTimeFormat('en-GB',{timeZone:tz||DEFAULTS.tz,hour:'2-digit',minute:'2-digit',weekday:'short',hour12:false}).formatToParts(new Date(at)).map(x=>[x.type,x.value]));return {hm:p.hour+':'+p.minute,day:['Mon','Tue','Wed','Thu','Fri','Sat','Sun'].indexOf(p.weekday)+1}};
const MONTH={jan:1,feb:2,mar:3,apr:4,may:5,mei:5,jun:6,jul:7,aug:8,agu:8,ags:8,sep:9,oct:10,okt:10,nov:11,dec:12,des:12};   // English and Indonesian
// a date as people write it in a list: 2027-01-31, 31/01/2027 and 31.1.27 (day first), 31 Jan 2027, a time behind it is fine. null = not a date
export function dateOf(v){if(typeof v==='number'&&v>1e11)return v;const t=String(v??'').trim();let m=/^(\d{4})-(\d{1,2})-(\d{1,2})(?:[T ].*)?$/.exec(t);if(m){const x=/T.*(Z|[+-]\d\d:?\d\d)$/.test(t)?Date.parse(t):NaN;return Number.isFinite(x)?x:day(+m[1],+m[2],+m[3])}
 m=/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2}|\d{4})(?:[ ,].*)?$/.exec(t);if(m)return day(+m[3]<100?2000+ +m[3]:+m[3],+m[2],+m[1]);m=/^(\d{1,2}) ([A-Za-z]{3,9})\.? (\d{4})/.exec(t);if(m){const i=MONTH[m[2].slice(0,3).toLowerCase()];return i?day(+m[3],i,+m[1]):null}return null}
const day=(y,m,d)=>{const t=Date.UTC(y,m-1,d),x=new Date(t);return x.getUTCMonth()===m-1&&x.getUTCDate()===d?t:null};
// a moment as people write it, on the clock of the flow: 2027-01-31 14:00, 31/01/2027 2.30 pm, with a zone or without. A date alone counts from nine in
// the morning: nobody wants to be reminded at midnight. null = not a moment
const ahead=(t,tz)=>{const p=Object.fromEntries(new Intl.DateTimeFormat('en-GB',{timeZone:tz,year:'numeric',month:'numeric',day:'numeric',hour:'numeric',minute:'numeric',hourCycle:'h23'}).formatToParts(new Date(t)).map(x=>[x.type,+x.value]));return Date.UTC(p.year,p.month-1,p.day,p.hour,p.minute)-Math.floor(t/6e4)*6e4};
export function momentOf(v,tz=DEFAULTS.tz){const t=String(v??'').trim();if(/^\d{10}(\d{3})?$/.test(t))return t.length===10?t*1000:+t;if(/T.*(Z|[+-]\d\d:?\d\d)$/.test(t)){const x=Date.parse(t);return Number.isFinite(x)?x:null}
 const d=dateOf(t);if(d==null)return null;const m=/(\d{1,2})[:.](\d{2})(?::\d{2})?\s*([ap]m)?/i.exec(t.replace(/^(?:\d{4}-\d{1,2}-\d{1,2}|\d{1,2}[/.-]\d{1,2}[/.-]\d{2,4}|\d{1,2} [A-Za-z]{3,9}\.? \d{4})/,''));
 const h=m?m[3]?m[1]%12+(/p/i.test(m[3])?12:0):+m[1]:9,min=m?+m[2]:0;if(h>23||min>59)return null;const wall=d+(h*60+min)*6e4,x=wall-ahead(wall,tz);return wall-ahead(x,tz)}
const age=(v,scope,ref)=>{const t=dateOf(v);if(t==null)throw new FlowFault('"'+ref.split('.').pop()+'" is not a date, so its age is not known.',{reason:'value',need:ref,want:isEmpty(v)?'':'date'});return ((scope.start?.at||0)-t)/864e5};
export const TESTS=[...Object.keys(COMPARE),'eq','has','found','older','newer','first','hours','days','empty','and','or','not'];
// "first time for this person in 7 days" needs a memory. Whoever decides the check puts it in the scope under FIRST: (ref, who, days) => true or false (flows-run.mjs)
export const FIRST=Symbol('first');
export const usesFirst=t=>{const k=Object.keys(t||{})[0],v=t?.[k];return k==='first'||k==='not'&&usesFirst(v)||(k==='and'||k==='or')&&Array.isArray(v)&&v.some(usesFirst)};
// true or false; a number that is not there is a fault, not "no": a check must not quietly send every lead the wrong way
export function checkTest(t,scope){const k=Object.keys(t||{})[0],v=t?.[k];
 if(k==='and')return v.every(x=>checkTest(x,scope));if(k==='or')return v.some(x=>checkTest(x,scope));if(k==='not')return !checkTest(v,scope);
 if(k==='empty')return isEmpty(valueOf(v,scope));
 if(k==='hours'){const {hm}=local(scope.start?.at||0,v[2]);return v[0]<v[1]?hm>=v[0]&&hm<v[1]:hm>=v[0]||hm<v[1]}if(k==='days')return v[0].includes(local(scope.start?.at||0,v[1]).day);
 if(k==='older'||k==='newer'){const n=age(valueOf(v[0],scope),scope,String(v[0]));return k==='older'?n>v[1]:n<=v[1]}
 if(k==='first'){const x=valueOf(v[0],scope),n='"'+String(v[0]).split('.').pop()+'"';if(isEmpty(x))throw new FlowFault(n+' is empty, so nobody knows who this is.',{reason:'value',need:String(v[0])});if(!scope[FIRST])throw new FlowFault('Who was here before is not known now.',{reason:'value'});return scope[FIRST](v[0],phone(x)||words(x),v[1])}
 if(k==='found'){const x=valueOf(v[0],scope);if(isEmpty(x))return false;for(const n of v.slice(1))for(const c of cells(valueOf(n,scope)))if(same(x,c))return true;return false}
 const a=valueOf(v[0],scope),b=plain(v[1])&&v[1].ref?valueOf(v[1].ref,scope):v[1];
 if(COMPARE[k])return COMPARE[k](num(a,v[0]),num(b,v[1]?.ref||'the number'));
 if(k==='eq')return typeof b==='number'||typeof a==='number'?num(a,v[0])===num(b,v[1]?.ref||'the number'):typeof b==='boolean'?a===b||words(a)===String(b):words(a)===words(b);
 if(k==='has')return [].concat(b).some(x=>!!words(x)&&words(a).includes(words(x)));
 throw new FlowFault('This check is not known.',{reason:'value'})}

// ---- walking ----
export const listsOf=s=>s?.do==='if'?[s.then||[],s.else||[]]:[];
export function* walk(steps,depth=0,parent=null,side=''){for(const s of steps||[]){yield {step:s,depth,parent,side};if(s?.do==='if'){yield* walk(s.then,depth+1,s,'then');yield* walk(s.else,depth+1,s,'else')}}}
// The checks that look for words in what somebody wrote: [{at,words}].
export const wordChecks=flow=>[...walk(flow?.steps)].flatMap(({step:s})=>{const out=[],go=t=>{for(const [k,v] of Object.entries(t||{}))if(k==='has'&&v[0]==='start.text'&&!isTodo(v[1]))out.push({at:s.id,words:[].concat(v[1])});else if(k==='and'||k==='or')v.forEach(go);else if(k==='not')go(v)};if(s.do==='if')go(s.test);return out});
export const findStep=(flow,id)=>{for(const w of walk(flow?.steps))if(w.step.id===id)return w.step;return (flow?.starts||[]).find(s=>s.id===id)||null};
export function nextId(flow,kind='a'){let n=0;const all=kind==='s'?(flow.starts||[]):[...walk(flow.steps)].map(w=>w.step);for(const s of all){const m=/^[as](\d+)$/.exec(s?.id||'');if(m)n=Math.max(n,+m[1])}return kind+(n+1)}

// ---- what is allowed ----
// → {flow, errors:[{at,key,text}], gaps:[{at,key,question,options}]}. flow is the clean copy with the defaults written in; ready() says whether it may be turned on.
// agents: the agents this person may use (null = not asked); events: the event ids this install really sends (null = not asked)
export function checkFlow(input,{agents=null,events=null}={}){
 const errors=[],gaps=[],err=(at,key,text)=>{errors.push({at,key,text});return undefined};const f=plain(input)?input:{};
 const only=(o,at,keys)=>{for(const k of Object.keys(o))if(!keys.includes(k))err(at,k,'There is no setting "'+String(k).slice(0,40)+'" here. Allowed: '+keys.join(', ')+'.')};
 const todo=(v,at,key)=>{const question=String(v.todo).trim().slice(0,240);if(!question){err(at,key,'A question needs words.');return undefined}const options=(Array.isArray(v.options)?v.options:[]).slice(0,MAX.options).map(x=>plain(x)?{label:String(x.label??x.value??'').slice(0,60),value:clone(x.value??x.label)}:{label:String(x).slice(0,60),value:x}).filter(x=>x.label);
  gaps.push({at,key,question,options});return {todo:question,...(options.length?{options}:{})}};
 const text=(v,at,key,{max=MAX.text,need=true,what=key}={})=>{if(isTodo(v))return todo(v,at,key);if(v==null||v===''){if(need)err(at,key,'Say '+what+'.');return v==null?undefined:''}if(typeof v!=='string')return err(at,key,what[0].toUpperCase()+what.slice(1)+' is a text.');if(v.length>max)return err(at,key,what[0].toUpperCase()+what.slice(1)+' is longer than '+max+' signs.');return v};
 const count=(v,at,key,lo,hi,dflt)=>{if(v==null)return dflt;if(typeof v!=='number'||!Number.isInteger(v)||v<lo||v>hi)return err(at,key,'Say a whole number from '+lo+' to '+hi+'.')??dflt;return v};
 const pick=(v,re,at,key,say)=>{if(isTodo(v))return todo(v,at,key);if(typeof v!=='string'||!re.test(v))return err(at,key,say);return v};
 const agentOk=(a,at,key)=>{if(isTodo(a))return todo(a,at,key);if(typeof a==='string')a=a.trim().toLowerCase();if(typeof a!=='string'||!AGENT.test(a))return err(at,key,'Say which agent.');if(agents&&!agents.includes(a))return err(at,key,'You cannot use the agent "'+a+'" in a flow: it is not shared with you. Use your own agent there and say so. Who owns "'+a+'" can share it with you as editor.');return a};
 if(!plain(input))err('flow','','A flow is an object with starts and steps.');
 only(f,'flow',['v','id','agent','name','tz','limits','group','approver','starts','steps','version']);
 const out={v:V,...(FLOW_ID.test(String(f.id||''))?{id:f.id}:{}),agent:agentOk(f.agent,'flow','agent'),name:text(f.name,'flow','name',{max:MAX.name,what:'a short name'})};
 if(Number.isInteger(f.version))out.version=f.version;
 out.tz=f.tz||DEFAULTS.tz;try{new Intl.DateTimeFormat('en',{timeZone:out.tz})}catch{err('flow','tz','"'+String(out.tz).slice(0,40)+'" is not a time zone, for example Asia/Jakarta.');out.tz=DEFAULTS.tz}
 const L=plain(f.limits)?f.limits:{};only(L,'flow',['startsPerDay','tokensPerDay','atOnce']);
 out.limits={startsPerDay:count(L.startsPerDay,'flow','startsPerDay',1,20000,DEFAULTS.limits.startsPerDay),tokensPerDay:count(L.tokensPerDay,'flow','tokensPerDay',0,50000000,DEFAULTS.limits.tokensPerDay),atOnce:count(L.atOnce,'flow','atOnce',1,10,DEFAULTS.limits.atOnce)};
 if(f.group!=null){const g=plain(f.group)?f.group:{};only(g,'flow',['waitSec']);out.group={waitSec:count(g.waitSec,'flow','waitSec',1,600,20)}}
 const A=plain(f.approver)?f.approver:{};only(A,'flow',['users','remindAfterMin','giveUpAfterMin']);
 out.approver={users:Array.isArray(A.users)&&A.users.length?[...new Set(A.users.map(String))].slice(0,20):[...DEFAULTS.approver.users],remindAfterMin:count(A.remindAfterMin,'flow','remindAfterMin',5,10080,DEFAULTS.approver.remindAfterMin),giveUpAfterMin:count(A.giveUpAfterMin,'flow','giveUpAfterMin',10,43200,DEFAULTS.approver.giveUpAfterMin)};
 if(out.approver.remindAfterMin>=out.approver.giveUpAfterMin)err('flow','remindAfterMin','The reminder comes before giving up.');

 // names a step may read, as they stand at that place: {name:{told,fields}}. told = an agent wrote it
 const ids=new Set(),names=new Set();
 // the results of each look, by its id: small models write a1.sheet where "sheet" is the name
 const looks=new Map();for(const {step:x} of walk(Array.isArray(f.steps)?f.steps:[]))if(x?.do==='look'&&Array.isArray(x.reads))looks.set(x.id,x.reads.map(r=>r?.as).filter(y=>typeof y==='string'));
 const ref=(r,sc,at,key,{place=false}={})=>{if(isTodo(r))return todo(r,at,key);if(typeof r!=='string'||!REF.test(r))return err(at,key,'"'+String(asText(r)).slice(0,60)+'" does not name a value. Use for example start.contact or a4.score.');const [n,k]=r.split('.');
  const s=own(sc,n)?sc[n]:null;if(!s)return err(at,key,looks.has(n)&&Object.keys(sc).some(k=>looks.get(n).includes(k))?'What "'+n+'" reads is used by its "as" name: '+looks.get(n).join(', ')+'.':names.has(n)||STEP_ID.test(n)?'"'+n+'" is not there yet at this step, or only on one side of an "if".':'Nothing here is called "'+n+'". There is: '+Object.keys(sc).join(', ')+'.');
  if(k&&s.fields&&!s.fields.includes(k))return err(at,key,'"'+n+'" has no "'+k+'". It has: '+s.fields.join(', ')+'.');
  if(place&&s.told)return err(at,key,(place==='row'?'Which row it is':'Where something goes')+' cannot come from what an agent wrote ("'+r+'"). Use a fixed value, start.contact or a value from a list you look up.');
  if(place&&n==='start'&&!out.starts.some(s=>mayPlace(r,place,s.on)))return err(at,key,(place==='row'?'Which row it is':'Where something goes')+' can come from start.contact, from a row of a list, or be an id (start.id, start.data.order_id), not from "'+r+'".');return r};
 const told=(v,sc)=>{let t=false;const go=x=>{if(typeof x==='string')for(const r of refsIn(x)){const n=r.split('.')[0];if(own(sc,n)&&sc[n].told)t=true}else if(plain(x)||Array.isArray(x))Object.values(x).forEach(go)};go(v);return t};
 const filled=(v,sc,at,key,o)=>{if(/\{\s*"?todo"?\s*:/.test(v))err(at,key,'A question cannot stand inside a text, it would be sent as it is. Make it the whole value: {"todo":"…"}.');if(o?.place&&MADE_UP.test(v.trim()))err(at,key,'"'+v.trim().slice(0,40)+'" is not a real one. Ask for it in that place: {"todo":"Which …?"}.');for(const r of refsIn(v))ref(r,sc,at,key,o);return v};
 const args=(v,sc,at,key,search)=>{if(v==null)return {};if(!plain(v))return err(at,key,'The arguments are an object.')??{};if(JSON.stringify(v).length>MAX.args)return err(at,key,'The arguments are too long.')??{};
  // one row of a list (update_row): under set and match the names are columns. Which row it is follows the rule for an id, what goes in is content.
  const col=path=>v.action!=='update_row'?'':path.startsWith(key+'.set.')?'set':path.startsWith(key+'.match.')?'match':'';
  const go=(x,k,path)=>{const c=col(path);if(isTodo(x))return todo(x,at,path);if(typeof x==='string'){if(!c&&refsIn(x).length&&CONTROL.test(k)&&!(search&&k==='query'))err(at,path,'"'+k+'" is fixed words: no value in it.');return filled(x,sc,at,path,{place:c?c==='match'&&'row':PLACE.test(k)&&k})}if(Array.isArray(x))return x.map((y,i)=>go(y,k,path+'.'+i));if(plain(x))return Object.fromEntries(Object.entries(x).filter(([n])=>n!=='__proto__').map(([n,y])=>[n,go(y,n,path+'.'+n)]));return x};return go(v,'',key)};
 const gives=(g,at)=>{if(!plain(g)||!Object.keys(g).length)return err(at,'gives','Say what comes back, for example {"score":{"type":"number","min":0,"max":100}}.')??{};const o={};const ks=Object.keys(g);if(ks.length>MAX.gives)err(at,'gives','At most '+MAX.gives+' values come back.');
  for(const k of ks.slice(0,MAX.gives)){const x=plain(g[k])?g[k]:{};if(!NAME.test(k)||RESERVED.has(k)){err(at,'gives','"'+k.slice(0,40)+'" cannot be the name of a value: letters and digits, first a small letter.');continue}only(x,at,['type','min','max','options','say']);
   if(!['number','text','yesno','choice','list'].includes(x.type)){err(at,'gives.'+k,'"'+k+'" is one of: number, text, yesno, choice, list.');continue}const y={type:x.type};
   if(x.type==='number'){for(const m of ['min','max'])if(x[m]!=null){if(Number.isFinite(x[m]))y[m]=x[m];else err(at,'gives.'+k+'.'+m,'The limit of "'+k+'" is a number.')}if(y.min!=null&&y.max!=null&&y.min>=y.max)err(at,'gives.'+k,'The lowest "'+k+'" is under the highest.')}
   if(x.type==='text'||x.type==='list')y.max=count(x.max,at,'max',1,x.type==='list'?100:8000,x.type==='list'?20:2000);
   if(x.type==='choice'){y.options=(Array.isArray(x.options)?x.options:[]).map(z=>String(z).slice(0,60)).filter(Boolean).slice(0,12);if(y.options.length<2)err(at,'gives.'+k,'"'+k+'" needs 2 or more choices.')}
   if(x.say!=null)y.say=text(x.say,at,'gives.'+k+'.say',{max:200,need:false});o[k]=y}return o};
 const test=(t,sc,at,key,deep=0)=>{if(isTodo(t))return todo(t,at,key);const ks=plain(t)?Object.keys(t):[];if(ks.length!==1||!TESTS.includes(ks[0])||deep>4)return err(at,key,'A check is one of: '+TESTS.join(', ')+'. For example {"gte":["a4.score",70]}.');const k=ks[0],v=t[k],kk=key+'.'+k;
  if(k==='and'||k==='or'){if(!Array.isArray(v)||v.length<2||v.length>8)return err(at,kk,'"'+k+'" joins 2 to 8 checks.');return {[k]:v.map((x,i)=>test(x,sc,at,kk+'.'+i,deep+1))}}
  if(k==='not')return {not:test(v,sc,at,kk,deep+1)};if(k==='empty')return {empty:ref(v,sc,at,kk)};
  // the time zone of the flow is written in, so the check means the same wherever it is read
  if(k==='hours'){if(isTodo(v))return {hours:todo(v,at,kk)};if(!Array.isArray(v)||v.length<2||v.slice(0,2).some(x=>!isTodo(x)&&!HM.test(x))||v[0]===v[1])return err(at,kk,'"hours" is from and to: ["21:00","09:00"].');return {hours:[...v.slice(0,2).map((x,i)=>isTodo(x)?todo(x,at,kk+'.'+i):x),out.tz]}}
  if(k==='days'){const d=[...new Set(Array.isArray(v?.[0])?v[0]:[].concat(v??[]))].sort();if(!d.length||d.length>6||d.some(x=>!Number.isInteger(x)||x<1||x>7))return err(at,kk,'"days" are numbers, Monday 1 to Sunday 7: [6,7].');return {days:[d,out.tz]}}
  if(k==='older'||k==='newer'){if(!Array.isArray(v)||v.length!==2)return err(at,kk,'"'+k+'" is a date and a number of days: ["start.data.Sent",3].');const a=ref(v[0],sc,at,kk+'.0');if(isTodo(v[1]))return {[k]:[a,todo(v[1],at,kk+'.1')]};if(typeof v[1]!=='number'||!(v[1]>=0&&v[1]<=3650))return err(at,kk+'.1','Say how many days.');return {[k]:[a,v[1]]}}
  if(k==='first'){if(at[0]==='s')return err(at,kk,'"first" goes in an "if" step. A list already starts each row once.');if(!Array.isArray(v)||v.length!==2)return err(at,kk,'"first" is who, and in how many days: ["start.contact",7].');const a=ref(v[0],sc,at,kk+'.0');if(isTodo(v[1]))return {first:[a,todo(v[1],at,kk+'.1')]};if(!Number.isInteger(v[1])||v[1]<1||v[1]>3650)return err(at,kk+'.1','Say in how many days, 1 to 3650.');return {first:[a,v[1]]}}
  if(k==='found'){if(!Array.isArray(v)||v.length<2||v.length>1+MAX.reads)return err(at,kk,'"found" is the value and where to look: ["start.contact","sheet"].');return {found:v.map((x,i)=>ref(x,sc,at,kk+'.'+i))}}
  if(!Array.isArray(v)||v.length!==2)return err(at,kk,'"'+k+'" compares two values: ["a4.score",70].');const a=ref(v[0],sc,at,kk+'.0');let b=v[1];if(k==='has'&&Array.isArray(b))b=b.find(isTodo)||b;
  // the other side may be a value too: in stock under its own reorder number
  if(typeof b==='string'&&(COMPARE[k]||k==='eq')){const w=b.trim().replace(/^\{([^{}]+)\}$/,'$1');if(COMPARE[k]&&w&&Number.isFinite(Number(w)))b=Number(w);else if(/^(start|a\d+)\.[^{}]+$/.test(w))b={ref:w}}
  if(isTodo(b))b=todo(COMPARE[k]&&Array.isArray(b.options)?{...b,options:b.options.map(x=>{const y=plain(x)?x.value??x.label:x;return Number.isFinite(Number(y))&&String(y).trim()?{label:String(plain(x)?x.label??y:x),value:Number(y)}:x})}:b,at,kk+'.1');else if(plain(b)&&typeof b.ref==='string')b={ref:ref(b.ref,sc,at,kk+'.1')};
  else if(COMPARE[k]&&(typeof b!=='number'||!Number.isFinite(b)))err(at,kk+'.1','Compare with a number or with another value, for example "start.data.Minimum".');
  else if(k==='has'&&!([].concat(b).length&&[].concat(b).every(x=>typeof x==='string'&&x.trim())))err(at,kk+'.1','Say which word or words.');
  else if(k==='eq'&&!['string','number','boolean'].includes(typeof b))err(at,kk+'.1','Compare with a word or a number.');return {[k]:[a,clone(b)]}};

 // starts
 const starts=Array.isArray(f.starts)?f.starts:[];if(!starts.length)err('flow','starts','Say what starts the flow.');if(starts.length>MAX.starts)err('flow','starts','At most '+MAX.starts+' starts.');
 const START_FIELDS=['kind','id','at','contact','name','text','link','data'];
 out.starts=starts.slice(0,MAX.starts).map((s0,i)=>{const s=plain(s0)?s0:{},at=START_ID.test(String(s.id||''))?s.id:'s'+(i+1),o={id:at,on:s.on};if(ids.has(at))err(at,'id','Two starts are called "'+at+'".');ids.add(at);if(!STARTS.includes(s.on)){err(at,'on','A start is one of: '+STARTS.join(', ')+'.');return o}
  const when=()=>{if(isTodo(s.at)){o.at=todo(s.at,at,'at');return}
   if(s.every!=null){o.every=count(s.every,at,'every',5,1440,60);if(s.at!=null)err(at,'at','Either "every" or "at", not both.')}
   else{const t=[].concat(s.at??[]);if(!t.length||t.length>24||t.some(x=>!HM.test(x)))err(at,'at','Say the time as "08:00".');o.at=[...new Set(t)].sort()}
   if(s.between!=null){if(!Array.isArray(s.between)||s.between.length!==2||s.between.some(x=>!HM.test(x))||s.every==null)err(at,'between','"between" goes with "every": ["08:00","20:00"].');else if(s.between[0]!=='00:00'||s.between[1]<'23:55')o.between=[...s.between]}   // the whole day is no limit
   if(s.days!=null){const d=[...new Set([].concat(s.days))].sort();if(!d.length||d.some(x=>!Number.isInteger(x)||x<1||x>7))err(at,'days','Days are numbers, Monday 1 to Sunday 7.');else if(d.length<7)o.days=d}
   if(s.dates!=null){const d=[...new Set([].concat(s.dates))];if(!d.length||d.some(x=>x!=='last'&&(!Number.isInteger(x)||x<1||x>28)))err(at,'dates','Dates are 1 to 28, or "last" for the last day of the month.');else o.dates=d;if(s.days!=null)err(at,'dates','Either days of the week or dates, not both.')}};
  if(s.on==='time'){if(s.where!=null)err(at,'where','A time has no rows. To go through a list use "on":"rows" with app, tool, args and key, and this "where" (and "at" for a fixed time).');only(Object.fromEntries(Object.entries(s).filter(([k])=>k!=='where')),at,['id','on','at','days','dates','every','between']);when();return o}
  if(s.on==='event'){only(s,at,['id','on','event','platform','chat','after']);o.event=pick(s.event,/^[a-z]+\.[a-z_]+$/,at,'event','Say which event, for example message.in.');if(events&&typeof o.event==='string'&&!events.includes(o.event))err(at,'event','There is no event "'+o.event+'". There is: '+events.join(', ')+'.');
   if(s.platform!=null)o.platform=pick(s.platform,APP,at,'platform','Say which channel, for example whatsapp.');for(const k of ['chat','after'])if(s[k]!=null)o[k]=text(s[k],at,k,{max:120});return o}
  if(s.on==='webhook'){only(s,at,['id','on','app','hook','map']);o.app=text(s.app,at,'app',{max:60,what:'what sends it, for example Typeform'});if(s.hook!=null)o.hook=pick(s.hook,/^[\w-]{1,80}$/,at,'hook','This is not an address of a flow.');
   if(s.map!=null){if(!plain(s.map))err(at,'map','"map" says where the values are: {"name":"data.fields.name"}.');else{o.map={};for(const [k,v] of Object.entries(s.map)){if(!['id','contact','name','text','link'].includes(k))err(at,'map.'+k,'"map" has id, contact, name, text and link. Leave the rest out: everything the call sends is there as start.data.<path>.');else if(isTodo(v))o.map[k]=todo(v,at,'map.'+k);else if(typeof v!=='string'||!/^[^{}\n]{1,200}$/.test(v))err(at,'map.'+k,'Say where "'+k+'" is, for example data.phone.');else o.map[k]=v}}}return o}
  if(s.on==='rows'){only(s,at,['id','on','app','tool','args','key','map','every','at','days','dates','where','again']);o.app=pick(s.app,APP,at,'app','Say which app holds the list.');o.tool=pick(s.tool,TOOL,at,'tool','Say which tool reads the list.');o.args=args(asked(s),{},at,'args');o.key=text(s.key,at,'key',{max:60,what:'which column tells rows apart'});
   // without a time: each new row, looked for every few minutes. With a time: every row that fits, each time
   if(s.at!=null){if(s.every!=null)err(at,'every','Either "every" for new rows, or "at" for all rows at a time.');else when();if(!s.where)err(at,'where','Say which rows, for example {"eq":["start.data.Status","open"]}. Else the whole list starts every time.')}else{o.every=count(s.every,at,'every',1,1440,5);for(const k of ['days','dates'])if(s[k]!=null)err(at,k,'"'+k+'" goes with "at".')}
   if(s.where!=null)o.where=test(s.where,{start:{fields:START_FIELDS}},at,'where');
   // a row starts once. With "again": also the next time it becomes so (stock runs low, is filled up, runs low again)
   if(s.again!=null){if(typeof s.again!=='boolean')err(at,'again','"again" is true or false.');else if(s.again&&(!s.where||s.at!=null))err(at,'again','"again" goes with "where" and "every": it starts each time a row comes to fit.');else o.again=s.again}
   if(s.map!=null&&plain(s.map)){o.map={};for(const k of ['contact','name','text','link'])if(s.map[k]!=null)o.map[k]=text(s.map[k],at,'map.'+k,{max:60})}return o}
  only(s,at,['id','on']);return o});

 // steps
 let n=0;
 const list=(a,sc0,deep)=>{let sc={...sc0};if(!Array.isArray(a))return err('flow','steps','Steps are a list.')??[];const res=[];let ended=false;
  for(const s0 of a){n++;const s=plain(s0)?s0:{},at=STEP_ID.test(String(s.id||''))?s.id:'a'+n,o={id:at,do:s.do};if(!STEP_ID.test(String(s.id||'')))err(at,'id','Every step has its own id: a1, a2 and so on.');else if(ids.has(at))err(at,'id','Two steps are called "'+at+'".');ids.add(at);names.add(at);
   if(ended)err(at,'do','Nothing comes after a "stop" in the same list.');if(!KINDS.includes(s.do)){err(at,'do','A step is one of: '+KINDS.join(', ')+'.');res.push(o);continue}
   if(s.do==='look'){only(s,at,['id','do','reads']);const rs=Array.isArray(s.reads)?s.reads:[];if(!rs.length||rs.length>MAX.reads)err(at,'reads','A look reads 1 to '+MAX.reads+' places.');const add={};
    o.reads=rs.slice(0,MAX.reads).map((r0,i)=>{const r=plain(r0)?r0:{},k='reads.'+i;only(r,at,['app','tool','args','as','expect']);const x={app:pick(r.app,APP,at,k+'.app','Say which app to look in.'),tool:pick(r.tool,TOOL,at,k+'.tool','Say which tool reads it.'),args:args(asked(r),sc,at,k+'.args',r.app==='google'),as:r.as,expect:r.expect==='rows'?'rows':'any'};
     if(typeof r.as!=='string'||!NAME.test(r.as)||RESERVED.has(r.as)||STEP_ID.test(r.as))err(at,k+'.as','Give what is read a short name, for example "sheet".');else if(names.has(r.as))err(at,k+'.as','Two things are called "'+r.as+'".');else{names.add(r.as);add[r.as]={}}
     if(r.expect!=null&&!['rows','any'].includes(r.expect))err(at,k+'.expect','"expect" is rows or any.');return x});sc={...sc,...add}}
   else if(s.do==='if'){only(s,at,['id','do','test','once','then','else']);if(deep>=MAX.deep)err(at,'do','At most '+MAX.deep+' checks inside each other.');o.test=test(s.test,sc,at,'test');if(s.once===true)o.once=true;else if(s.once!=null&&s.once!==false)err(at,'once','"once" is true or false.');
    if(deep<MAX.deep){o.then=list(s.then??[],sc,deep+1);o.else=list(s.else??[],sc,deep+1)}else{o.then=[];o.else=[]}if(!o.then.length&&!o.else.length)err(at,'then','Say what happens when it is so, or when it is not.');
    if(o.then.at(-1)?.do==='stop'&&o.else.at(-1)?.do==='stop')ended=true}
   else if(s.do==='script'){only(s,at,['id','do','title','agent','run','with','gives','timeoutSec','from']);o.title=text(s.title,at,'title',{max:60,need:false});o.agent=s.agent==null?out.agent:agentOk(s.agent,at,'agent');o.run=pick(s.run,/^(?!.*\.\.)(?!\/)[\w.\/=:@+, -]{1,300}$/,at,'run','A script is a command inside the agent\'s folder, for example "python3 flows/clean.py".');
    o.with=args(s.with,sc,at,'with');o.gives=gives(s.gives,at);o.timeoutSec=count(s.timeoutSec,at,'timeoutSec',1,1800,DEFAULTS.timeoutSec);if(s.from!=null){const r=plain(s.from)?s.from:{};only(r,at,['project','file','hash']);o.from={project:text(r.project,at,'from.project',{max:120}),file:text(r.file,at,'from.file',{max:300}),hash:text(r.hash,at,'from.hash',{max:80})}}
    sc={...sc,[at]:{fields:Object.keys(o.gives),told:told(s.with,sc)}}}
   else if(s.do==='agent'){only(s,at,['id','do','title','mode','agent','job','reads','gives','think','model','maxTokens','tools']);o.title=text(s.title,at,'title',{max:60,need:false});o.mode=s.mode==='work'?'work':'answer';if(s.mode!=null&&!['answer','work'].includes(s.mode))err(at,'mode','"mode" is answer (one answer, no tools) or work (with its tools).');o.agent=s.agent==null?out.agent:agentOk(s.agent,at,'agent');o.job=text(s.job,at,'job',{max:MAX.job,what:'what the agent does'});
    if(typeof o.job==='string'&&refsIn(o.job).length)err(at,'job','The job is fixed words. Put the values the agent needs in "reads".');
    const rs=Array.isArray(s.reads)?s.reads:[];if(rs.length>MAX.reads*2)err(at,'reads','At most '+MAX.reads*2+' values.');o.reads=rs.slice(0,MAX.reads*2).map((r,i)=>{if(typeof r==='string')return ref(r,sc,at,'reads.'+i);if(plain(r)&&typeof r.from==='string'){only(r,at,['from','last']);return {from:ref(r.from,sc,at,'reads.'+i),last:count(r.last,at,'last',1,1000,20)}}return err(at,'reads.'+i,isTodo(r)?'Questions go in an app, an address, a time or a limit, not here. Give the agent a value, for example start.text.':'Say which value the agent gets, for example start.text.')});
    o.gives=gives(s.gives,at);o.think=s.think??DEFAULTS.think;if(!THINK.includes(o.think))err(at,'think','"think" is one of: '+THINK.join(', ')+'.');o.model=s.model==null?null:text(s.model,at,'model',{max:120});o.maxTokens=count(Number.isInteger(s.maxTokens)&&s.maxTokens>0?Math.max(500,s.maxTokens):s.maxTokens,at,'maxTokens',500,500000,DEFAULTS.maxTokens);
    if(o.mode==='work'){o.tools=(Array.isArray(s.tools)?s.tools:[]).map(x=>String(x).slice(0,80)).slice(0,20);if(!o.tools.length)err(at,'tools','Say which tools the agent may use for this, for example ["web"].')}else if(s.tools?.length)err(at,'tools','An "answer" uses no tools. Use mode "work".');sc={...sc,[at]:{fields:Object.keys(o.gives),told:true}}}
   else if(s.do==='ask'){only(s,at,['id','do','question','show','edit','options']);o.question=text(s.question,at,'question',{max:200,what:'the question'});if(typeof o.question==='string')filled(o.question,sc,at,'question');if(s.show!=null)o.show=typeof s.show==='string'&&s.show.includes('{')?new RegExp('^'+HOLE.source+'$').test(s.show)?ref(s.show.slice(1,-1),sc,at,'show'):filled(text(s.show,at,'show')??'',sc,at,'show'):ref(s.show,sc,at,'show');o.edit=s.edit===true;if(o.edit&&!o.show)err(at,'edit','There is nothing to change: say what to show.');
    if(s.options!=null){o.options=(Array.isArray(s.options)?s.options:[]).slice(0,MAX.options).map(x=>String(x).trim().slice(0,40)).filter(Boolean);if(o.options.length<2)err(at,'options','Give 2 to '+MAX.options+' choices, or none for Yes and No.')}
    sc={...sc,[at]:{fields:['choice','text','by'],told:true}}}
   else if(s.do==='send'){only(s,at,['id','do','app','to','text','tool','args','freshHours']);o.app=/^\{start\.(?:data\.)?platform\}$/.test(s.app)?REPLY:pick(s.app,APP,at,'app',/\{/.test(s.app)?'Name the channel, or "reply" for the one the person wrote on.':'Say where it goes.');
    if(o.app===REPLY&&s.to==='me')err(at,'app','"to":"me" needs the channel you reach them on, for example "whatsapp", or {"todo":"Where should I tell you?"}. "reply" is for a person who wrote to you.');
    else if(o.app===REPLY){if(out.starts.some(x=>x.on!=='event'||x.event!=='message.in'))err(at,'app','Only a message has a channel to reply on. Name the channel, for example "whatsapp".');if(s.to!=null&&s.to!=='{start.contact}'||s.tool!=null)err(at,'to','A "reply" goes to the person who wrote: "to":"{start.contact}" and "text".')}
    if(s.tool!=null){if(s.to!=null||s.text!=null)err(at,'tool','Either "to" and "text" for a message on a channel (then no "tool"), or "tool" and "args" for an app.');o.tool=pick(s.tool,TOOL,at,'tool','Say which tool writes it.');o.args=args(s.args,sc,at,'args')}
    else{if(s.args!=null)err(at,'args','"args" goes with "tool".');o.to=text(s.to??(o.app===REPLY?'{start.contact}':s.to),at,'to',{max:200,what:'who gets it'});const social=/\{start\./.test(o.to)&&out.starts.some(x=>SOCIAL.test(x.event));if(typeof o.to==='string')filled(o.to,sc,at,'to',{place:!social&&'to'});
     if(social)err(at,'to','This start brings a user name and no address, so a channel cannot reach the person. Answer with a tool of the app it came in through ("tool" and "args"). If that app is not in your list, tell the owner instead ("to":"me") and say so.');o.text=text(s.text,at,'text',{what:'the text'});if(typeof o.text==='string')filled(o.text,sc,at,'text')}
    if(s.freshHours!=null)o.freshHours=count(s.freshHours,at,'freshHours',1,720,24)}
   else if(s.do==='wait'){only(s,at,['id','do','days','hours','minutes','until','before']);const u=['days','hours','minutes'].filter(k=>s[k]!=null);if(s.before!=null){o.before=ref(s.before,sc,at,'before');if(s.until!=null)err(at,'until','Either "before" or "until", not both.')}if(s.until!=null){if(u.length||!HM.test(s.until))err(at,'until','Wait a time ("hours":2) or until a time of day ("until":"09:00"), not both.');else o.until=s.until}
    else if(s.before!=null&&!u.length);else if(u.length!==1)err(at,'hours','Say how long, for example "days":2 or "until":"09:00".');else{const k=u[0];if(isTodo(s[k]))o[k]=todo(s[k],at,k);else o[k]=count(s[k],at,k,1,{days:60,hours:72,minutes:600}[k],1)}}
   else if(s.do==='stop'){only(s,at,['id','do','why','silent']);o.why=text(s.why,at,'why',{max:MAX.why,what:'why it stops here'});if(s.silent===true&&out.starts.some(x=>x.event==='message.in'))o.silent=true;ended=true}
   for(const k of Object.keys(o))if(o[k]===undefined)delete o[k];res.push(o)}
  return res};
 if(!Array.isArray(f.steps)||!f.steps.length)err('flow','steps','Say what the flow does.');out.steps=list(Array.isArray(f.steps)?f.steps:[],{start:{fields:START_FIELDS}},0);
 if(n>MAX.steps)err('flow','steps','At most '+MAX.steps+' steps. Put the plain work in a script.');
 if(n&&!errors.length&&![...walk(out.steps)].some(w=>['send','script'].includes(w.step.do)||(w.step.do==='agent'&&w.step.mode==='work')||w.step.silent))err('flow','steps','The flow does not do anything with its result: add where it goes.');
 // The person may change the words: then what goes out is what they agreed to. A value an agent or a script gave is changed for every step behind
 // the question (flows-run.mjs). For any other value the send has to name the answer.
 if(!errors.length)afterAsks(out.steps,(s,asks)=>{for(const [a,sure] of asks)if(a.edit&&!editsValue(a)&&sentRefs(s).some(r=>shows(a,r)&&(!a.show.includes('{')||/^a\d/.test(r))))err(s.id,s.tool?'args':'text',
  sure?'Send {'+a.id+'.text}: that is the text the person said yes to, with what they changed. {'+showsOf(a).join('}, {')+'} is the one before that.':'The person may change this text in '+a.id+', and here the one before that would go out. Put this send inside both sides of the check: with {'+a.id+'.text} behind the question, and as it is on the other side.')});
 return {flow:out,errors,gaps}}
// What a question shows: one value (a3.reply) or a whole text with values in it ("Hi {start.name}, {a3.reply}").
const showsOf=a=>typeof a?.show==='string'?a.show.includes('{')?refsIn(a.show):[a.show]:[];
const shows=(a,r)=>showsOf(a).some(x=>x===r||r.startsWith(x+'.'));
// what somebody changed in a question takes the place of the value it showed
export const editsValue=a=>a?.edit===true&&/^a\d+\.[a-zA-Z]\w*$/.test(a.show||'');
export const ready=r=>!r.errors.length&&!r.gaps.length;

// ---- what it needs, what it costs ----
// every app the flow touches: [{app, use:['start','read','send'], at:[ids], agent, tools:[…]}]. The labels (connected, sign in again…) are put on by flows-apps.mjs
export function needsOf(flow){const by=new Map();const add=(app,agent,use,at,tool)=>{if(typeof app!=='string')return;const k=app.toLowerCase()+'|'+agent;const x=by.get(k)||{app,agent,use:[],at:[],tools:[]};if(!x.use.includes(use))x.use.push(use);if(!x.at.includes(at))x.at.push(at);if(tool&&!x.tools.includes(tool))x.tools.push(tool);by.set(k,x)};
 for(const s of flow.starts||[]){if(s.on==='event'&&s.platform)add(s.platform,flow.agent,'start',s.id);if(s.on==='webhook')add(s.app,flow.agent,'start',s.id);if(s.on==='rows')add(s.app,flow.agent,'start',s.id,s.tool)}
 for(const {step:s} of walk(flow.steps)){if(s.do==='look')for(const r of s.reads||[])add(r.app,flow.agent,'read',s.id,r.tool);if(s.do==='send'&&s.app!==REPLY)add(s.app,flow.agent,'send',s.id,s.tool)}return [...by.values()]}
export const agentsOf=flow=>[...new Set([flow.agent,...[...walk(flow.steps)].map(w=>w.step.agent)].filter(a=>typeof a==='string'))];
// the most tokens one run can use, along the dearest way through it
export function mostTokens(steps){let t=0;for(const s of steps||[]){if(s.do==='agent')t+=s.maxTokens||DEFAULTS.maxTokens;if(s.do==='if')t+=Math.max(mostTokens(s.then),mostTokens(s.else))}return t}

// Every send with the questions answered on the way to it, and the values it sends. A question inside a branch counts behind it too: true when
// every way to the send passes it, false when only some do (then what was seen on one way may be unseen on the other).
function afterAsks(steps,fn,asks=new Map()){for(const s of steps||[]){if(s.do==='stop')return null;
  if(s.do==='ask'&&typeof s.show==='string')asks=new Map(asks).set(s,true);else if(s.do==='send')fn(s,asks);
  else if(s.do==='if'){const ways=[...[s.then,s.else].map(l=>afterAsks(l,fn,asks)),s.once?asks:null].filter(Boolean);if(!ways.length)return null;
   asks=new Map(ways.flatMap(w=>[...w.keys()]).map(a=>[a,ways.every(w=>w.get(a))]))}}
 return asks}
const sentRefs=s=>{const go=v=>typeof v==='string'?refsIn(v):v&&typeof v==='object'?Object.values(v).flatMap(go):[];return [...new Set(go(s.tool?s.args:s.text))]};
// What is allowed but has to be seen before somebody turns it on: words an agent wrote that go to somebody outside with no yes in between.
// A fixed place (a team channel, "me") is the person's own; an address that came in with the start or from a list is a stranger's.
const toldBy=flow=>{const told=new Set(),by=v=>typeof v==='string'?refsIn(v).some(r=>told.has(r.split('.')[0])):v&&typeof v==='object'?Object.values(v).some(by):false;for(const {step:s} of walk(flow?.steps))if(s.do==='agent'||s.do==='script'&&by(s.with))told.add(s.id);return told};
const place=v=>typeof v==='string'&&refsIn(v).length>0,places=o=>plain(o)&&Object.entries(o).some(([k,v])=>PLACE.test(k)?place(v):plain(v)&&places(v));
export const toStranger=s=>s.tool?places(s.args):place(s.to);
export function risksOf(flow){const out=[],told=toldBy(flow);
 afterAsks(flow?.steps,(s,asks)=>{const unseen=sentRefs(s).some(r=>told.has(r.split('.')[0])&&![...asks].some(([a,sure])=>sure&&(!a.edit||editsValue(a))&&shows(a,r)));
  if(unseen&&toStranger(s))out.push({at:s.id,kind:'unseen',text:'What the agent writes goes out without asking you'})});return out}

// where a flow takes a saved key: [{at,key,host,site,use}]
export function keySites(flow){const out=[],add=(at,x)=>{if(x?.app!=='web'||typeof x.args?.key!=='string'||typeof x.args.url!=='string')return;try{const u=new URL(x.args.url);out.push({at,key:x.args.key,host:u.host,site:u.origin+' '+x.args.key,use:(x.tool||'')+' '+u+' '+x.args.key})}catch{}};
 for(const s of flow?.starts||[])if(s.on==='rows')add(s.id,s);for(const {step:s} of walk(flow?.steps)){if(s.do==='look')for(const r of s.reads||[])add(s.id,r);if(s.do==='send')add(s.id,s)}return out}

// ---- changing one thing ----
// A tap on a word, a dragged step, or the chat's agent: one small operation on a copy. The caller runs checkFlow on the result.
//  {op:'set',at:'a5',key:'test.gte.1',value:80}  at 'flow' for name, tz, limits…   {op:'add',step,into:'a5.then'|'',after:'a6'|null}   {op:'add',start}
//  {op:'remove',at}   {op:'move',at,into,after}   {op:'ask',at}  ask me before this send: I see what the agent wrote, can change it, and that text goes out
const placeOf=(flow,id)=>{let hit=null;const go=l=>{const i=l.findIndex(s=>s?.id===id);if(i>=0){hit={list:l,i};return}for(const s of l){for(const x of listsOf(s)){go(x);if(hit)return}}};go(flow.steps||[]);return hit};
// Steps that come along name each other ("{a6.text}"). An id that is free stays as it is, a taken one gets the next number, also where the new part names it.
function numbered(f,s){
 const taken=new Set([...walk(f.steps||[])].map(w=>w.step.id)),mine=[s,...[...walk(listsOf(s).flat())].map(w=>w.step)],renamed=new Map();
 let n=0;for(const id of [...taken,...mine.map(x=>x?.id)]){const m=/^a(\d{1,3})$/.exec(id||'');if(m)n=Math.max(n,+m[1])}
 for(const x of mine){const old=x.id;if(!STEP_ID.test(old||'')||taken.has(old)){x.id='a'+(++n);if(STEP_ID.test(old||'')&&!renamed.has(old))renamed.set(old,x.id)}taken.add(x.id)}
 if(!renamed.size)return;
 const name=v=>v.replace(/\{(a\d+)(?=[.}])/g,(m,id)=>'{'+(renamed.get(id)||id)).replace(/^(a\d+)(?=\.|$)/,id=>renamed.get(id)||id);
 const go=x=>{for(const [k,v] of Object.entries(x)){if(k==='id'||k==='do')continue;if(typeof v==='string')x[k]=name(v);else if(v&&typeof v==='object')go(v)}};
 go(s)}
export function editFlow(flow,o){const f=clone(flow),bad=t=>{throw Object.assign(Error(t),{status:400})};
 const listAt=into=>{if(!into)return f.steps||=[];const m=/^(a\d+)\.(then|else)$/.exec(into);const s=m&&findStep(f,m[1]);if(!s||s.do!=='if')bad('There is no such place in the flow.');return s[m[2]]||=[]};
 const put=(step,into,after)=>{const l=listAt(into);if(after==null)l.unshift(step);else{const i=l.findIndex(s=>s.id===after);if(i<0)bad('That step is not in this list.');l.splice(i+1,0,step)}};
 if(o?.op==='set'){const at=o.at==='flow'?f:findStep(f,o.at);if(!at)bad('That step is gone. Reload the flow.');const ks=String(o.key||'').split('.');if(!ks[0]||ks.some(k=>['__proto__','constructor','prototype'].includes(k))||['id','do','v','version'].includes(ks[0])||(o.at==='flow'&&['steps','starts','agent'].includes(ks[0])))bad('This cannot be changed here.');
  let t=at;for(const k of ks.slice(0,-1)){if(!own(t,k))t[k]={};t=t[k];if(t===null||typeof t!=='object')bad('There is no such setting.')}const k=ks.at(-1),asked=isTodo(t[k])&&!isTodo(o.value)&&o.value!==null&&t[k].todo;if(o.value===null&&!(k==='model'))delete t[k];else t[k]=clone(o.value);
  // one answer fills every place that asks the same
  const same=x=>{for(const [k,v] of Object.entries(x||{}))if(isTodo(v)&&v.todo===asked)x[k]=clone(o.value);else if(v&&typeof v==='object')same(v)};if(asked){same(f.starts);same(f.steps)}}
 else if(o?.op==='add'&&o.start)(f.starts||=[]).push({...clone(o.start),id:nextId(f,'s')});
 else if(o?.op==='add'&&plain(o.step)){const s=clone(o.step);numbered(f,s);put(s,o.into,o.after)}
 else if(o?.op==='remove'){const i=(f.starts||[]).findIndex(s=>s.id===o.at);if(i>=0)f.starts.splice(i,1);else{const p=placeOf(f,o.at);if(!p)bad('That step is already gone.');p.list.splice(p.i,1)}}
 else if(o?.op==='move'){const p=placeOf(f,o.at);if(!p)bad('That step is gone. Reload the flow.');const [s]=p.list.splice(p.i,1);if(o.into&&[s.id,...[...walk(listsOf(s).flat())].map(w=>w.step.id)].some(x=>String(o.into).startsWith(x+'.')))bad('A step cannot go inside itself.');put(s,o.into,o.after)}
 else if(o?.op==='ask'){const p=placeOf(f,o.at),s=p?.list[p.i];if(s?.do!=='send')bad('There is nothing to ask about here. Reload the flow.');
  // a message with more in it than one value: you see all of it, as it will go out
  if(!s.tool&&refsIn(s.text).length&&!new RegExp('^'+HOLE.source+'$').test(s.text)){const id=nextId(f);p.list.splice(p.i,0,{id,do:'ask',question:'Send this reply?',show:s.text,edit:true});s.text='{'+id+'.text}';return f}
  const told=toldBy(f),refs=sentRefs(s).filter(r=>told.has(r.split('.')[0])),head=refs[0]?.split('.')[0];if(!refs.length||refs.some(r=>r.split('.')[0]!==head))bad('Say in the chat what you want to see before this goes out.');
  const id=nextId(f),put=v=>typeof v==='string'?v.replaceAll('{'+refs[0]+'}','{'+id+'.text}'):Array.isArray(v)?v.map(put):plain(v)?Object.fromEntries(Object.entries(v).map(([k,x])=>[k,put(x)])):v;
  if(refs.length===1){if(s.tool)s.args=put(s.args);else s.text=put(s.text)}p.list.splice(p.i,0,{id,do:'ask',question:'Send this reply?',...(refs.length===1?{show:refs[0],edit:true}:{show:head})})}
 else bad('This change is not known.');
 return f}
