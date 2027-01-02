// What a start brings along, and which values a step can use (2 Jan 2027). Reason: a flow for "a payment came in" wrote start.data.amount, its try-out
// went well on an invented amount, and then every real payment failed. So the values of a start are known here, in one place: the help names them, a flow
// with one that does not exist is refused, the try-out uses these examples, and a person picks from them. Pure: reading a real list is the caller's job.
import {walk,refsIn,isTodo,valueOf,asText} from './flows-shape.mjs';

// What a message is besides its words (engine/aqeelos-live). The file itself stays in the chat.
export const KINDS={text:'only words',picture:'a picture',voice:'a voice message',video:'a video',file:'a file',location:'a location',sticker:'a sticker'};
export const PERSON={name:'Example Customer',contact:'+62 800 0000 0000',text:'Hello, how much is it and when can you deliver?'};
const who={name:PERSON.name,contact:PERSON.contact};
// What paid-labels.mjs knows of a payment (saleOf). "open": the sender may add more than what is named here.
const paid={...who,data:{total:450000,products:'Product A, Product B',order:'BM-1001',method:'qris',form:'Name: Example Customer\nAddress: Jalan Raya 1\nOrder: 2 Product A, 1 Product B',test:false}};
const social={open:true,link:'https://example.com/post'};
const EVENTS={
 'message.in':{one:'message',...PERSON,data:{platform:'whatsapp',chat:'example',kind:'text'}},
 'payment.paid':{one:'payment',...paid},'order.posted':{one:'posted order',...paid},
 'whatsapp.unanswered':{one:'waiting customer',...PERSON,data:{platform:'whatsapp'}},
 'whatsapp.received':{one:'WhatsApp signal'},
 'comment.created':{one:'comment',...social,name:'budi',contact:'budi',text:'How much is this one?',data:{platform:'instagram'}},
 'comment.replied':{one:'answered comment',...social,name:'budi',contact:'budi',text:'Thank you!',data:{platform:'instagram'}},
 'message.received':{one:'Instagram message',open:true,name:'budi',contact:'budi',text:'Is this still available?',data:{platform:'instagram'}},
 'post.published':{one:'post',...social,data:{platform:'instagram',post_id:'example'}},
 'post.failed':{one:'failed post',open:true,data:{platform:'instagram',post_id:'example',error_message:'The picture is too large.'}},
 'schedule.finished':{one:'finished schedule',data:{job:'example',status:'ok'}}};
const plain=v=>!!v&&typeof v==='object'&&!Array.isArray(v);
const pathsOf=(v,root='',deep=0)=>plain(v)&&deep<4?Object.entries(v).flatMap(([k,x])=>/^[^{}.\n]{1,60}$/.test(k)?plain(x)?pathsOf(x,root+k+'.',deep+1):[[root+k,x]]:[]):[];
// the five every start has, read from what came in. map: where they are in there
export const field=(data,k)=>Object.hasOwn(data,k)?data[k]:valueOf(k,data);
export const mapped=(data,map={})=>Object.fromEntries(['id','name','contact','text','link'].map(k=>[k,asText(field(data,typeof map?.[k]==='string'?map[k]:k))]));
// What a start is called in a list: the subject of a mail with its sender, the number of an order with its customer. A code that only a machine reads gives
// way to the first words of the row ("md11" said nothing, 2 Jan 2027).
const human=x=>{const s=String(x??'').replace(/\s+/g,' ').trim();return s&&s.length<=60&&!/^[0-9a-f-]{12,}$|^https?:/i.test(s)?s:''};
const senderOf=from=>{const m=/^\s*"?([^"<]*?)"?\s*<([^>]+)>\s*$/.exec(String(from||''));return m?m[1].trim()||m[2]:String(from||'').trim()};
export function nameOf({name,kind,id,data}={}){
 if(kind==='rows'&&plain(data)&&typeof data.subject==='string'&&data.from)return [data.subject.trim().slice(0,60),senderOf(data.from).slice(0,40)].filter(Boolean).join(', ');
 const first=kind==='rows'?human(id)||human(Object.values(plain(data)?data:{}).find(x=>typeof x==='string'&&x!==id&&human(x))):human(data?.order);
 return [...new Set([first,human(name)].filter(Boolean))].join(', ')}
// name, contact, text and link of an event, whatever the service that sent it calls them
export function eventValues(d){const at=x=>typeof x==='string'&&x?x.replace(/^@/,''):undefined,user=at(d.author_username)??at(d.participant_username)??at(d.account?.username);
 return {...d,name:d.name||user,contact:d.contact??user,link:d.link??d.permalink}}

// -> {one, open, has:{'name':example,'data.total':450000}}. open: there may be more than this, so nothing is refused.
// known: what was really seen, {columns:[…]} of a list or {sample} of a webhook
export function startGives(s,known={}){
 const flat=x=>({...Object.fromEntries(['name','contact','text','link'].filter(k=>x[k]!=null&&x[k]!=='').map(k=>[k,x[k]])),...Object.fromEntries(pathsOf(x.data||{}).map(([k,v])=>['data.'+k,v]))});
 if(s?.on==='event'){const e=EVENTS[s.event];if(!e)return {one:'start',open:true,has:{}};const has=flat(e);if(s.platform&&has['data.platform'])has['data.platform']=s.platform;return {one:e.one,open:!!e.open,has}}
 if(s?.on==='webhook')return known.sample?{one:'call',open:true,seen:true,has:flat(known.sample)}:{one:'call',open:true,has:Object.fromEntries(Object.keys(s.map||{}).filter(k=>k!=='id').map(k=>[k,PERSON[k]??'example']))};
 if(s?.on==='rows'){const m=s.map||{},c=known.columns;
  return {one:'row',open:!c,has:{...Object.fromEntries(Object.keys(m).map(k=>[k,known.row?.[m[k]]??PERSON[k]??'example'])),...Object.fromEntries((c||[]).filter(k=>/^[^{}.\n]{1,60}$/.test(k)).map(k=>['data.'+k,known.row?.[k]??'']))}}}
 return {one:'start',open:false,has:{}}}
export const START_ALWAYS=['id','at','kind','sid'];
const KEEP=new Set(START_ALWAYS);

// Every place that names a value of the start: [{at,key,ref,sid}]. sid: this place belongs to that start alone (which rows count).
function placesIn(s){
 const out=[],go=(key,v,raw)=>{
  if(typeof v==='string'){for(const ref of raw&&/^[a-z]\w*(\.[^{}]+)?$/.test(v)?[v]:refsIn(v))out.push({key,ref})}
  else if(v&&typeof v==='object'&&!isTodo(v))for(const [k,x] of Object.entries(v))go(key+'.'+k,x,raw)};
 for(const [k,x] of Object.entries(s||{}))if(s.on?k==='where':!['id','do','then','else','job','gives'].includes(k))go(k,x,['where','test','show','before'].includes(k)||k==='reads'&&s.do==='agent');
 return out}
export const startRefs=flow=>[...(flow?.starts||[]).filter(s=>s.on==='rows').flatMap(s=>placesIn(s).map(x=>({at:s.id,...x,sid:s.id}))),
 ...[...walk(flow?.steps||[])].flatMap(({step:s})=>placesIn(s).map(x=>({at:s.id,...x})))].filter(x=>x.ref.startsWith('start.'));
const article=s=>(/^[aeiou]/i.test(s)?'An ':'A ')+s;
const some=l=>l.slice(0,24).join(', ')+(l.length>24?' and '+(l.length-24)+' more':'');
// Every check on what kind of message it is: a word that is no kind ("image", "photo") would never be true, and nobody would hear why.
const kindsIn=v=>v&&typeof v==='object'?Object.entries(v).flatMap(([k,x])=>['eq','has'].includes(k)&&Array.isArray(x)&&x[0]==='start.data.kind'?[].concat(x[1]).map(w=>[k,w]):kindsIn(x).map(([p,w])=>[k+'.'+p,w])):[];
// givesOf(start) -> what startGives says of it, with what was really seen. -> [{at,key,text,title}] like flows-tools.mjs
export async function startFaults(flow,{before,givesOf}){
 const was=new Set(startRefs(before).map(x=>JSON.stringify([x.at,x.key,x.ref]))),same=JSON.stringify(before?.starts)===JSON.stringify(flow?.starts),out=[];
 const all=new Map(await Promise.all((flow?.starts||[]).map(async s=>[s.id,await givesOf(s)])));
 for(const s of flow?.starts||[]){const g=all.get(s.id);if(s.on!=='rows'||g.open||same)continue;
  const columns=Object.keys(g.has).filter(k=>k.startsWith('data.')).map(k=>k.slice(5)),miss=(key,c)=>{if(typeof c==='string'&&!columns.includes(c)&&!columns.includes(c.split('.')[0]))out.push({at:s.id,key,text:'The list has no column "'+c.slice(0,60)+'". Its columns: '+some(columns)+'.',title:'The list has no column “'+c.slice(0,40)+'”'})};
  miss('key',s.key);for(const [k,c] of Object.entries(s.map||{}))miss('map.'+k,c)}
 if(flow?.starts?.length&&flow.starts.every(s=>s.event==='message.in'))for(const {step:s} of walk(flow.steps||[]))if(s.do==='if')for(const [k,w] of kindsIn(s.test))if(typeof w==='string'&&!Object.hasOwn(KINDS,w))
  out.push({at:s.id,key:'test.'+k+'.1',text:'"'+w.slice(0,40)+'" is no kind of message. start.data.kind is one of: '+Object.keys(KINDS).join(', ')+'.',title:'This kind of message does not exist'});
 for(const x of startRefs(flow)){
  if(same&&was.has(JSON.stringify([x.at,x.key,x.ref])))continue;
  const k=x.ref.slice(6),from=x.sid?[all.get(x.sid)]:[...all.values()];
  if(KEEP.has(k)||k==='data'||from.some(g=>!g||g.open||Object.hasOwn(g.has,k)||Object.keys(g.has).some(h=>h.startsWith(k+'.')||k.startsWith(h+'.'))))continue;
  const g=from[0],has=Object.keys(g.has);
  out.push({at:x.at,key:x.key,text:article(g.one)+' has no "'+x.ref+'". '+(has.length?'It has: '+some(has.map(h=>'start.'+h))+'.':'It brings no values of its own: look them up first.'),
   title:article(g.one)+' has no “'+valueName(x.ref).slice(0,40)+'”'})}
 return out}

// start.data.Phone number -> Phone number, a4.reply -> reply, sheet.0.Name -> Name
export const valueName=r=>{const l=String(r).replace(/^start\.(data\.)?/,'').split('.').filter(k=>!/^\d+$/.test(k));return l.at(-1)||String(r)};
// where a step uses this value: the word to open when it is the one that is missing
export const placeOfValue=(s,ref)=>placesIn(s).find(x=>x.ref===ref)?.key||'';

// The values a step can use, newest last: [{ref,label,example}]. What a person picks from, so never an id or a raw name.
const say=s=>{const t=String(s).replace(/([a-z\d])([A-Z])/g,'$1 $2').replace(/[._-]+/g,' ').trim();return t.charAt(0).toUpperCase()+t.slice(1)};
const short=v=>v==null||typeof v==='object'?'':String(v).replace(/\s+/g,' ').slice(0,60);
export function valuesAt(flow,id,gives){
 const out=new Map(),add=(ref,label,example)=>{if(out.has(ref))return;let l=label.replace(/[[\]{}]/g,' ').trim()||'Value',n=2;while([...out.values()].some(x=>x.label.toLowerCase()===l.toLowerCase()))l=label+' '+n++;out.set(ref,{ref,label:l,example:short(example)})};
 for(const s of flow?.starts||[]){const g=gives(s);for(const [k,x] of Object.entries(g.has))add('start.'+k,{contact:'Contact',text:'Message',link:'Link',name:'Name'}[k]||(s.on==='rows'||s.on==='webhook'?k.replace(/^data\./,'').split('.').at(-1):say(k.replace(/^data\./,''))),x)}
 const into=l=>{for(const s of l||[]){if(s.id===id)return true;
   if(s.do==='if'){const before=new Map(out);if(into(s.then))return true;out.clear();for(const [k,v] of before)out.set(k,v);if(into(s.else))return true;out.clear();for(const [k,v] of before)out.set(k,v)}
   if(s.do==='look')for(const r of s.reads||[])if(r.as)add(r.as+'.count','Number of '+say(r.as).toLowerCase(),'');
   if(s.do==='agent'||s.do==='script')for(const k of Object.keys(s.gives||{}))add(s.id+'.'+k,say(k),'');
   if(s.do==='ask'){if(s.show)add(s.id+'.text','Text you said yes to','');if(s.options)add(s.id+'.choice','Your choice',s.options[0])}}
  return false};
 into(flow?.steps);return [...out.values()]}
