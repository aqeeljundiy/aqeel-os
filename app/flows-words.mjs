// The part you tap owns the path to the original setting. Shortening a label never changes that setting.
import {checkFlow,checkTest,walk,isTodo,refsIn,valueOf,isEmpty,findStep,sendsTo,REPLY} from './flows-shape.mjs';
import {sameSettings} from './flows-replay.mjs';
import {startGives,valueName,nameOf,KINDS} from './flows-values.mjs';
import {leaves} from './flows-turn.mjs';

const clean=v=>String(v??'').replace(/[{}_\u2014\p{Extended_Pictographic}\uFE0F]/gu,' ').replace(/\s+/g,' ').trim();
const words=v=>clean(String(v??'').replace(/([a-z\d])([A-Z])/g,'$1 $2').replace(/[.:_-]+/g,' ')).toLowerCase();
const cap=s=>s.charAt(0).toUpperCase()+s.slice(1),lower=s=>s.charAt(0).toLowerCase()+s.slice(1);
const article=s=>(/^[aeiou]/i.test(s)?'an ':'a ')+s;
const join=(a,and='and')=>a.length<2?a.join(''):a.slice(0,-1).join(', ')+' '+and+' '+a.at(-1);
function cut(s,n){
 if(s.length<=n)return s;
 let head=s.slice(0,Math.max(0,n-1)).replace(/[\uD800-\uDBFF]$/,'');
 if(n>20&&!/\s/.test(s[n-1]))head=head.replace(/\s\S{1,12}$/,'');
 return head.replace(/[\s.,:]+$/,'')+'…'}
const flat=p=>p.map(x=>x.t??x.text).join('');
const t=t=>({t}),ref=(ref,text)=>({ref,text});
const tap=(key,text,kind='text',extra={})=>({key,text:clean(text)||'blank',kind,...extra});
const word=(key,value,kind='text',label=value,hint='Choose one',extra={})=>isTodo(value)?tap(key,cut(hint,24),kind,{...extra,gap:true}):tap(key,label,kind,extra);
const glue=(lists,and='and')=>lists.flatMap((p,i)=>i?[t(i===lists.length-1?' '+and+' ':', '),...p]:p);
const number=n=>n.toLocaleString('en-US',{maximumFractionDigits:20});
const ordinal=n=>n+([11,12,13].includes(n%100)?'th':({1:'st',2:'nd',3:'rd'})[n%10]||'th');
const named=(names,type,id)=>{if(typeof id!=='string')return type==='agent'?'your agent':'the app';
 const label=names?.[type]?.(id);return typeof label==='string'&&label!==id?clean(label):cap(/[_:.-]/.test(id)?words(id):clean(id))||'the '+type};
// One Google account is five apps to a person: the tool says which one, for the name and for the logo.
const PRODUCTS={google_sheets:'Google Sheets',google_gmail:'Gmail',google_drive:'Google Drive',google_docs:'Google Docs',google_calendar:'Google Calendar'};
// What those apps do, in the words of somebody who uses them. The names of the tools say nothing here ("upload drive", "read gmail").
const READS={'google_gmail search':'emails','google_gmail read':'the email','google_gmail filters':'mail rules','google_drive search':'files','google_drive read':'the file','google_docs read':'the document','google_calendar list':'events'};
const DOES={'google_drive upload':'Save a file','google_drive create_folder':'Create a folder','google_drive copy':'Copy a file','google_docs create':'Create a document','google_docs append':'Add text','google_calendar create':'Create an event',
 'google_sheets create':'Create a sheet','google_sheets write':'Write cells','google_sheets clear':'Empty cells','google_gmail draft':'Write an email draft','google_gmail add_filter':'Add a mail rule'};
// a Gmail search as a person would say it. Anything unusual in it stays as it was written.
const MAIL_PART={from:'sender',to:'receiver',cc:'copy to',date:'date',subject:'subject',attachments:'attachments',text:'text of the email'};
const MAIL={'has:attachment':'with an attachment','is:unread':'unread','is:starred':'starred','in:inbox':'in the inbox','-in:chats':''};
function mailWords(q){
 const out=[],own=[];
 for(const x of String(q).match(/[a-z_]+:(?:"[^"]*"|\([^()]*\)|\S+)|"[^"]*"|\S+/gi)||[]){
  const [,k,v]=/^(from|to|subject|newer_than):(.+)$/.exec(x)||[],plain=v?.replace(/^["(]|[")]$/g,''),n=/^(\d+)([dmy])$/.exec(v||'');
  if(Object.hasOwn(MAIL,x))out.push(MAIL[x]);
  else if(k==='newer_than'&&n)out.push('of the last '+(n[1]==='1'?'':n[1]+' ')+({d:'day',m:'month',y:'year'})[n[2]]+(n[1]==='1'?'':'s'));
  else if(k&&k!=='newer_than'&&!/[:()]/.test(plain))out.push((k==='subject'?'about':k)+' '+plain.replace(/\bOR\b/g,'or'));
  else if(/^"?[\p{L}\d][\p{L}\d .@-]*"?$/u.test(x)&&x!=='OR'&&x!=='AND')own.push(x.replace(/"/g,''));
  else return ''}
 return [...out.filter(Boolean),...own.length?['with “'+own.join(' ')+'”']:[]].join(', ')}
const queryWords=(s,q)=>s.tool==='google_gmail'&&typeof q==='string'&&!refsIn(q).length&&mailWords(q)||'';
const act=s=>s.app==='google'?s.tool+' '+s.args?.action:'';
export const productOf=(app,tool)=>app==='google'&&typeof tool==='string'&&PRODUCTS[tool]||'';
// the one product this step works with ('' when it is none or several)
export function productAt(flow,step){
 const s=flow&&step&&(flow.starts?.find(x=>x.id===step)||findStep(flow,step)),l=[...new Set((s?.reads||[s]).map(x=>productOf(x?.app,x?.tool)).filter(Boolean))];
 return l.length===1?l[0]:''}
const brandOf=(ctx,id,tool)=>productOf(id,tool)||named(ctx.names,'app',id);
const app=(ctx,key,id,tool)=>word(key,id,'app',brandOf(ctx,id,tool),'which app?',typeof id==='string'?{app:id}:{});
const pic=(type,id,icon)=>typeof id==='string'?{[type]:id}:{icon};
const isObject=x=>x&&typeof x==='object';
const opaque=s=>/^[CGUDW][A-Z\d]{7,}$/.test(s)||/^(?:[+\d() .:-]+(?:@\w+\.\w+)?|https?:\/\/\S+|[\w-]{20,}|[a-f\d]{8}-[a-f\d-]{15,}|(?:db|sheet|page|doc|chat|channel|tbl|rec|file|folder|id)[_:-].+)$/i.test(s);
const place=(s,fallback)=>typeof s==='string'&&clean(s)&&!opaque(s.trim())?clean(s):fallback;
const site=s=>s.app==='web'&&s.args?.url;
function host(url){
 try{return new URL(String(url)).hostname.replace(/^www\./,'')||'the website'}catch{return 'the website'}}
const siteWord=(s,key)=>word(key,site(s),'place',host(site(s)),'which website?');
// A saved key leaves for that address: the person who turns the flow on must read it in the same line.
const keyWord=s=>typeof s.args?.key==='string'?[t(' with your key '+cut(s.args.key,61))]:[];
const shortName=x=>valueOf(x,{id:'reference',by:'person who answered',at:'time',kind:'kind'})||words(x);

// Leave the little joining words intact, even when both the app name and a message are long.
// A line may wrap. Only one very long thing in it is made shorter, and a whole line only when it would fill the screen: words cut to "the co…"
// read as a fault in the flow (a tester's customer, 2 Jan 2027).
function fit(all,max){
 const parts=all.map(p=>p.key&&p.text.length>90?{...p,text:cut(p.text,90)}:p);
 let left=flat(parts).length-max;if(left<=0)return parts;
 const result=parts.map(p=>({...p})),long=result.filter(p=>p.text).sort((a,b)=>b.text.length-a.text.length);
 for(let i=0;i<long.length&&left>0;i++){
  const p=long[i],n=p.text.length,goal=Math.max(1,n-Math.max(Math.ceil(left/(long.length-i)),n-(long[i+1]?.text.length||0)));
  p.text=cut(p.text,Math.max(n-left,goal));left-=n-p.text.length}
 if(left<=0)return result;
 // Very large compound checks are still one editable check.
 const p=parts.find(x=>x.key);return p?[{...p,text:cut(flat(parts),max)}]:[t(cut(flat(parts),max))]}

function label(ctx,r){
 const [head,...tail]=r.split('.'),source=ctx.sources.get(head);
 if(!tail.length)return source?.as?words(source.as):head==='start'?'starting details':'result';
 if(r==='start.data.test'&&ctx.flow.starts.some(s=>/^(payment|order)\./.test(s.event||'')))return 'test payment';
 if(head==='start'&&tail[0]==='data'&&tail.length>1){tail.shift();if(tail.length===1)return clean(tail[0])||'value'}
 if(source?.do==='ask'&&tail[0]==='text')return source.options?'text you chose':'text you said yes to';
 if(source?.do==='ask'&&tail[0]==='choice')return 'answer';
 const field=shortName(tail.at(-1));
 if(tail.at(-1)==='count'&&(tail.length>1||source?.as))return 'number of '+words(tail.at(-2)||source.as);
 const i=tail.findLastIndex(x=>/^\d+$/.test(x));
 if(i>=0)return (i===tail.length-1?'':field+' in ')+ordinal(+tail[i]+1)+' '+(source?.expect==='rows'?'row':'item');
 // "from from mail" is what a mail's sender was called
 if(source?.tool==='google_gmail'&&Object.hasOwn(MAIL_PART,tail.join('.')))return MAIL_PART[tail[0]];
 if(source?.as)return field+' from '+words(head);
 return field||'value'}
function template(ctx,s){
 if(typeof s!=='string')return '';
 let out='',i=0;for(const r of refsIn(s)){const h='{'+r+'}',at=s.indexOf(h,i),name=label(ctx,r);out+=s.slice(i,at);
  // Inside a longer text the brackets show what gets filled in: "Hi [name], your order [Order] is ready".
  out+=h===s?(r.startsWith('start.data.')?'':'the ')+name:'['+name+']';i=at+h.length}
 return clean(out+s.slice(i))}
function destination(ctx,s,fallback){if(isTodo(s))return 'which place?';
 if(Array.isArray(s))return join(s.map(v=>destination(ctx,v,fallback)));
 return typeof s==='string'&&refsIn(s).length?template(ctx,s):place(s,fallback)}
function sample(ctx,v){
 if(isTodo(v))return 'choose a value';
 // the cells of a row are a list of names: "order, name, total", not "order, the name, total"
 if(Array.isArray(v))return v.map(x=>v.length>1&&typeof x==='string'&&/^\{[^{}]+\}$/.test(x)?sample(ctx,x).replace(/^the /,''):sample(ctx,x)).filter(Boolean).join(', ');
 if(isObject(v))return Object.entries(v).filter(([k])=>!/(password|secret|token|auth|^id$|Id$|_id$|url|link)/i.test(k)).map(([k,x])=>words(k)+': '+sample(ctx,x)).join(', ');
 if(typeof v==='string')return template(ctx,v);
 return clean(v)}
const selected=(o,keys)=>keys.find(k=>o[k]!=null&&o[k]!=='');
export const PLACES=['range','tab','sheet','spreadsheet','spreadsheet_id','database','database_id','table','parent','parent_id','page','page_id','folder','folder_id','calendar','calendar_id','document','document_id','list','list_id','board','board_id'];
const PEOPLE=['to','email','recipients','recipient','channel','channel_id','chat','chat_id','user','user_id','phone'];
const CONTENT=['subject','title','name','text','message','body','description','content','values','data','fields','value','json'];
// A new sheet is called "Sheet1" in the language of its maker. That name says nothing, the name of the file does.
const BLANK=/^(sheet|blad|tabelle(nblatt)?|hoja|feuille|foglio|planilha|página|лист|シート|工作表|ark|taulukko|arkusz|sayfa) ?\d*$/i;
const fileOf=(names,args)=>typeof names?.file==='function'&&typeof args?.spreadsheet==='string'?names.file(args.spreadsheet):'';
// both names, where somebody checks what goes out: "Price List, Prices"
export const fullPlace=(names,args)=>{const tab=/^'?(.+?)'?!/.exec(args?.range||'')?.[1]||'',file=fileOf(names,args);return !file?tab:!tab||BLANK.test(tab)||tab===file?file:file+', '+tab};
function where(ctx,args,key){
 const v=args[key],type=words(key).replace(/ id$/,'');
 if(key==='range'&&typeof v==='string'){
  const tab=v.includes('!')?v.split('!')[0].replace(/^'|'$/g,''):'';
  const file=fileOf(ctx.names,args);if(file&&(!tab||BLANK.test(tab)))return file;
  return place(tab,place(args.sheet||args.tab||args.spreadsheet,'the selected sheet'))}
 if(key==='spreadsheet'&&fileOf(ctx.names,args))return fileOf(ctx.names,args);
 const fallback=/^(to|recipients?|user|phone|email)$/.test(type)?'the recipient':type==='parent'?'the selected page':'the selected '+type;
 return destination(ctx,v,fallback)}
function spot(ctx,args,key,prefix='args.',kind='place'){
 // a tab of a file nobody has named yet is not a place: the open question is
 if(key==='range'&&isTodo(args.spreadsheet))return word(prefix+'spreadsheet',args.spreadsheet,kind,'','which sheet?');
 const what=words(key).replace(/ id$/,'').replace(/^spreadsheet$/,'sheet').replace(/^parent$/,'page');
 return word(prefix+key,args[key],kind,where(ctx,args,key),'which '+what+'?')}

const ITEMS={google_gmail:'email',google_calendar:'event',google_drive:'file'};
const DAYS=['','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday','Sunday'];
export const period=n=>n===1?'minute':n===60?'hour':n%60===0?n/60+' hours':n+' minutes';
function startLine(ctx,s,index){
 const parts=[],sub=[],when=index?'or ':'When ',args=s.args||{},platform=s.platform&&app(ctx,'platform',s.platform);
 if(s.on==='time'||s.on==='rows'&&s.at){
  if(s.every)parts.push(t(index?'or every ':'Every '),tap('every',period(s.every),'number'));
  else parts.push(t(when+'it is '),word('at',s.at,'time',join([].concat(s.at),'or'),'what time?'));
  if(s.between)parts.push(t(' between '),tap('between',s.between.join(' and '),'time'));
  if(s.days){const days=s.days.map(i=>DAYS[i]),range=days.length>2&&s.days.at(-1)-s.days[0]===days.length-1;
   parts.push(t(range?', ':' on '),tap('days',range?days[0]+' to '+days.at(-1):join(days),'list'))}
  if(s.dates)parts.push(t(' on '),tap('dates',join(s.dates.map(n=>n==='last'?'the last day':'the '+ordinal(n)))+' of the month','list'))}
 if(s.on==='hand')parts.push(t(when+'you start it'));
 if(s.on==='webhook')parts.push(t(when),app(ctx,'app',s.app),t(' sends something'));
 if(s.on==='rows'){
  // a check without a time: each row once, the moment it fits (an order that becomes Ready), said in the first line when it is short
  const k=selected(args,PLACES),list=s.at?sub:parts,fits=s.where&&condition(ctx,s.where,'where'),short=!s.at&&fits&&flat(fits).length<=40;
  const item=ITEMS[s.tool]||(k||/sheet|row|table|database/.test(words(s.tool||''))?'row':'item');
  list.push(t(s.at?'For each '+item+' in ':when));if(short)list.push(...fits,t(' in '+article(item)+' of '));else if(!s.at)list.push(t(fits?article(item)+' in ':article('new '+item)+' is in '));
  if(k)list.push(spot(ctx,args,k,'args.','list'),t(' in '));list.push(app(ctx,'app',s.app,s.tool));if(!s.at&&fits&&!short)list.push(t(' fits'));
  const each=()=>word('key',s.key,'text',s.key,'which column?'),often=()=>tap('every',period(s.every),'number');
  if(s.at)sub.push(t(' where '),...fits);else if(!fits)sub.push(...s.tool==='google_gmail'&&s.key==='id'?[t('Checked every '),often()]:[t('Check every '),often(),t(' and use '),each(),t(' to tell them apart')]);
  else sub.push(tap('again',s.again?'Every time it becomes so':'Once','choice'),t(' for each '),each(),...short?[]:[t(' where '),...fits],t(', checked every '),often());
  const look=!k&&['query','search'].find(x=>args[x]);if(look)sub.push(t(sub.length?'. Only ':'Only '),word('args.'+look,args[look],'text',queryWords(s,args[look])||args[look],'what to search for?'));}
 if(s.on==='event'){
  if(s.event==='message.in'){parts.push(t(when+(platform&&/^[aeiou]/i.test(platform.text)?'an ':'a ')));if(platform)parts.push(platform,t(' '));parts.push(t(s.chat?'message arrives':'message comes in'));
   const wait=ctx.flow.group?.waitSec;if(wait)sub.push(t('Waits '),tap('group.waitSec',wait===1?'1 second':wait+' seconds','number',{at:'flow'}),t(' for more of their messages'))}
  else{const [noun,action]=words(s.event).split(/ (.*)/),event=({'payment.paid':'an order is paid','order.posted':'a paid order is posted in the Orders topic','comment.created':'someone comments','message.out':'a message goes out','schedule.done':'a schedule finishes','schedule.finished':'a schedule finishes',
    'whatsapp.received':'a WhatsApp message comes in','whatsapp.unanswered':'a WhatsApp customer waits for the team','message.received':'an Instagram message comes in','comment.replied':'a comment is answered','post.published':'a post goes out','post.failed':'a post fails'})[s.event]||
    (/^(new|in|created|received)$/.test(action)?article(noun)+' comes in':/ed$/.test(action)?article(noun)+' is '+action:'you get '+article(words(s.event))+' update');
   parts.push(t(when),word('event',s.event,'list',event,'which event?'));if(platform)parts.push(t(' on '),platform)}
  if(s.chat)parts.push(t(' in '),word('chat',s.chat,'place',place(s.chat,'the selected chat'),'which chat?'));
  if(s.after)parts.push(t(' after '),word('after',s.after,'text',place(s.after,'the selected event'),'after what?'))}
 return {id:s.id,kind:'start',depth:0,pic:{icon:'bolt'},parts,sub,...(index?{or:true}:{})}}

// A tool can be named by the app, the action, or both. Keep the place and the content separately editable.
function toolName(s){
 if(isTodo(s.tool))return '';
 let tool=words(s.tool),prefix=words(s.app);
 if(tool.startsWith(prefix+' '))tool=tool.slice(prefix.length+1);
 const action=typeof s.args?.action==='string'?words(s.args.action):'';
 if(action&&!tool.startsWith(action))tool=action+' '+tool;
 return tool.trim()}
function lookLine(ctx,s){
 const places=[],details=[];
 if(s.reads.every(site)){
  const sites=s.reads.map((r,i)=>[siteWord(r,'reads.'+i+'.args.url'),...keyWord(r)]);
  return {parts:[t('Look at '),...glue(sites.slice(0,5))],sub:sites.length>5?[t('Also look at '),...glue(sites.slice(5))]:[],pic:{icon:'globe'}}}
 for(const [i,r] of s.reads.entries()){
  if(site(r)){places.push([siteWord(r,'reads.'+i+'.args.url'),...keyWord(r)]);continue}
  const root='reads.'+i+'.',args=r.args||{},brand=app(ctx,root+'app',r.app,r.tool),k=selected(args,['spreadsheet','spreadsheet_id',...PLACES]),tool=toolName(r);
  const subject=READS[act(r)]||tool.replace(/^(?:get|list|read|fetch|search|find|query|lookup|look up) /,'');
  const filter=selected(args,['status','query','search','filter','tag','category','state']),item=[];
  if(k&&(!/^(database|parent|page)_id$/.test(k)||isTodo(args[k])||!opaque(String(args[k])))){
   const list=spot(ctx,args,k,root+'args.','list');
   if(k.startsWith('spreadsheet')&&!list.gap&&args.range)list.text=where(ctx,args,'range');
   item.push(list,t(' in '));
  }else if(k)details.push([t('Use '),spot(ctx,args,k,root+'args.','list')]);
  else if(subject&&!/^(?:sheets?|rows?|database|list|read|search|query|fetch|get)$/.test(subject)){
   if(filter==='status')item.push(word(root+'args.status',args.status,'list',sample(ctx,args.status),'which status?'),t(' '));
   item.push(tap(root+'tool',subject,'list'),t(' in '))}
  item.push(brand);
  if(filter&&item[0]?.key!==root+'args.status')details.push([t(['query','search'].includes(filter)?queryWords(r,args[filter])?'Only ':'Search for ':cap(words(filter))+': '),word(root+'args.'+filter,args[filter],'text',filter==='query'&&queryWords(r,args[filter])||sample(ctx,args[filter]),'which '+filter+'?')]);
  places.push(item)}
 const split=places.some(a=>a.length>1),length=places.flat().filter(x=>x.key).length,lookup=places[0].some(x=>x.key?.endsWith('.tool'));
 if(lookup&&places.length>1&&places.every(a=>flat(a.slice(0,-1))===flat(places[0].slice(0,-1)))){
  const apps=places.map(a=>[a.at(-1)]),common=places[0].slice(0,-1),n=5-common.filter(p=>p.key).length;
  return {parts:[t('Look up '),...common,...glue(apps.slice(0,n))],sub:apps.length>n?[t('Also look in '),...glue(apps.slice(n))]:glue(details)}}
 if(length>5||flat(places.flat()).length>72){
  const apps=places.map(a=>[a.at(-1)]).filter(([x],i,l)=>x.gap||l.findIndex(([y])=>y.text===x.text)===i),first=apps.slice(0,4),rest=apps.slice(4);
  const extra=places.flatMap(a=>a.filter(p=>p.key&&p!==a.at(-1)).map(p=>[p]));
  return {parts:[t('Look in '),...glue(first)],sub:rest.length?[t('Also look in '),...glue(rest)]:glue([...extra,...details].slice(0,5))}}
 // "Leads and Team in Google Sheets", not the app twice
 const inApp=a=>a?.length>2&&a.at(-2).t===' in '&&a.at(-1).app?a.at(-1).text:'',said=places.map((a,i)=>inApp(a)&&inApp(a)===inApp(places[i+1])?a.slice(0,-2):a);
 const parts=[t(lookup?'Look up ':'Look in ')];
 for(const [i,a] of said.entries()){if(i)parts.push(t((i===places.length-1?' and ':', ')+(split&&a.length===1?'in ':'')));parts.push(...a)}
 return {parts,sub:glue(details)}}
function sendLine(ctx,s){
 const a=app(ctx,'app',s.app,s.tool),args=s.args||{},parts=[],sub=[];
 if(s.app===REPLY)return {parts:[t('Reply to '),word('to',s.to,'place',destination(ctx,s.to,'the contact'),'who?'),t(' '),tap('app','where they wrote','app')],sub:[word('text',s.text,'text',template(ctx,s.text),'what message?')]};
 if(!s.tool){
  const post=s.app==='slack'||String(s.to).startsWith('#'),me=s.to==='me',fallback=post?'the selected channel':'the selected chat';
  parts.push(t(me?'Tell ':post?'Post to ':'Send to '),word('to',s.to,'place',me?'you':destination(ctx,s.to,fallback),post?'which channel?':'who?'),t(me&&isTodo(s.app)?' ':' on '),isTodo(s.app)?word('app',s.app,'app','',me?'where?':'which channel?'):a);
  sub.push(word('text',s.text,'text',template(ctx,s.text),'what message?'));return {parts,sub}}
 const tool=toolName(s),person=selected(args,PEOPLE),k=selected(args,PLACES),email=/\b(e ?mail|mail|gmail)\b/.test(tool),post=/\b(post|message|notify|send)\b/.test(tool);
 if(site(s)&&tool==='post'){
  const key=selected(args,CONTENT);
  return {parts:[t('Send it to '),siteWord(s,'args.url'),...keyWord(s)],sub:[a,...(key?[t(': '),word('args.'+key,args[key],'text',sample(ctx,args[key]))]:[])],pic:{icon:'globe'}}}
 // one row, found by its columns: which one it is and what changes in it are the two things to read there
 if(act(s)==='google_sheets update_row'){
  const list=(o,root)=>Object.entries(o&&!isTodo(o)?o:{}).slice(0,4).map(([c,v])=>[c,c.includes('.')?t(sample(ctx,v)):word('args.'+root+'.'+c,v,'text',v===''||v==null?'empty':sample(ctx,v),root==='match'?'which '+c+'?':'what goes in '+c+'?')]);
  parts.push(tap('tool','Change one row','list'),t(' of '));if(k)parts.push(spot(ctx,args,k),t(' in '));parts.push(a);
  sub.push(t('Where '),...glue(list(args.match,'match').map(([c,w])=>[t(c+' is '),w])),t(', it sets '),...glue(list(args.set,'set').map(([c,w])=>[t(c+' to '),w])));
  return {parts,sub}}
 const sheet=/\b(append|add|insert)\b/.test(tool)&&(/\b(sheets?|rows?)\b/.test(tool)||args.spreadsheet);
 if(isTodo(s.tool))parts.push(word('tool',s.tool,'list','','which action?'));
 else if(email&&args.action==='label'&&args.label)parts.push(t('Mark the email as '),word('args.label',args.label,'list',sample(ctx,args.label),'which label?'));
 else if(sheet){const n=Array.isArray(args.values?.[0])?args.values.length:1;
  parts.push(t(n>1?'Add '+n+' rows':'Add a row'));if(k)parts.push(t(' to '),spot(ctx,args,k))}
 else if(person&&act(s)==='google_gmail draft')parts.push(tap('tool','Write an email draft','list'),t(' to '),spot(ctx,args,person));
 else if(person&&(post||email)){
  parts.push(t(email?'Email ':args.channel||s.app==='slack'?'Post to ':'Send to '),spot(ctx,args,person))}
 else{
  const [verb,object]=tool.split(/ (.*)/),thing=object||'',newOne=/^(create|make|add|open|send|write|publish|upload|record|log)$/.test(verb);
  const action=DOES[act(s)]||(thing?cap(verb)+' '+(newOne&&!thing.endsWith('s')?article(thing):/^(delete|update|edit|close|move|archive|mark|remove)$/.test(verb)?'the '+thing:thing):cap(verb||'Run the action'));
  parts.push(tap('tool',action,'list'));
  if(k)parts.push(t(k==='parent'?' under ':/^(add|move|upload|send|append|post)/.test(verb)?' to ':' in '),spot(ctx,args,k));
  if(person)parts.push(t(' for '),spot(ctx,args,person))}
 parts.push(t(email&&person&&args.action!=='draft'?' via ':' in '),a);
 const body=CONTENT.filter(k=>args[k]!=null).slice(0,3).map(k=>[word('args.'+k,args[k],'text',sample(ctx,args[k]),'what '+k+'?')]);
 for(const [i,p] of body.entries()){if(i)sub.push(t(i===1?': ':', '));sub.push(...p)}
 if(!body.length){const extra=Object.keys(args).filter(x=>!PLACES.includes(x)&&!PEOPLE.includes(x)&&!parts.some(p=>p.key==='args.'+x)&&!/(action|key|pass|secret|token|auth|^id$|Id$|_id$|url|link)/i.test(x)&&!x.includes('.')).slice(0,3);
  sub.push(...glue(extra.map(x=>[t(cap(words(x))+': '),word('args.'+x,args[x],'text',sample(ctx,args[x]))])))}
 return {parts,sub}}

const inverse={gte:'lt',lt:'gte',gt:'lte',lte:'gt'},qualifiers={gt:['over ',''],lt:['under ',''],gte:['',' or more'],lte:['',' or less']};
function condition(ctx,test,key='test',negative=false){
 if(isTodo(test))return [word(key,test,'value','','which check?')];
 const op=Object.keys(test)[0],v=test[op],path=key+'.'+op;
 if(op==='not')return condition(ctx,v,path,!negative);
 if(op==='and'||op==='or'){
  const and=negative?(op==='or'?'and':'or'):op;
  const groups=v.map((x,i)=>{const p=condition(ctx,x,path+'.'+i,negative);
   return x.and&&op==='or'||x.or&&op==='and'?[t('('),...p,t(')')]:p});
  // "the contact is in Leads, the contact is in Orders" says who it is about once
  if(v.every(x=>x.found&&typeof x.found[0]==='string'&&x.found[0]===v[0].found[0]))for(const g of groups.slice(1))g.splice(0,2);
  const all=glue(groups,and);
  return all.filter(x=>x.key).length<=5&&flat(all).length<=86?all:[tap(key,cut(flat(all),84),'value')]}
 if(op==='hours')return [t(negative?'it is not between ':'it is between '),...(isTodo(v)?[word(path,v,'time','','which hours?')]:
  [word(path+'.0',v[0],'time',v[0],'a start time'),t(' and '),word(path+'.1',v[1],'time',v[1],'an end time')])];
 if(op==='days'){
  const d=v[0].join(','),days=d==='6,7'?'a weekend':d==='1,2,3,4,5'?'a weekday':join(v[0].map(i=>DAYS[i]),'or');
  return [t(negative?'it is not ':'it is '),tap(path+'.0',days,'list')]}
 if(op==='empty'){
  if(isTodo(v))return [word(path,v,'value','','which value?'),t(negative?' is filled in':' is empty')];
  const name=label(ctx,v),src=ctx.sources.get(v);
  if(v.startsWith('start.data.'))return [tap(path,name,'value'),t(negative?' is filled in':' is empty')];
  if(src?.as&&/s$/.test(name))return [t(negative?'there are ':'there are no '),tap(path,name,'value')];
  if(src?.as)return [tap(path,'the '+name+' list','value'),t(negative?' has something in it':' is empty')];
  return [t('there is '),tap(path,negative?article(name):'no '+name,'value')]}
 // a yes or no the agent gives has the name of a question: “asks price” is yes, not "the asks price is yes"
 const [a,b]=v,asked=op==='eq'&&typeof b==='boolean'&&typeof a==='string'&&['agent','script'].includes(ctx.sources.get(a.split('.')[0])?.do),name=isTodo(a)?'':asked?'“'+label(ctx,a)+'”':(a.startsWith('start.data.')?'':'the ')+label(ctx,a);
 const subject=word(path+'.0',a,'value',name,op==='older'||op==='newer'?'which date?':'which value?');
 const left=phrase=>isTodo(a)?[subject,t(phrase)]:[t(name+phrase)];
 const source=typeof a==='string'&&ctx.sources.get(a.split('.')[0]);
 if(op==='eq'&&source&&site(source)&&a.endsWith('.ok')&&typeof b==='boolean')
  return [t(host(site(source))+' '),tap(path+'.1',b!==negative?'answers':'does not answer','list')];
 if(op==='eq'&&a==='start.data.platform'&&typeof b==='string')return [t(negative?'it did not come in on ':'it came in on '),tap(path+'.1',named(ctx.names,'app',b),'app',{app:b})];
 if((op==='eq'||op==='has')&&a==='start.data.kind'&&[].concat(b).every(x=>Object.hasOwn(KINDS,x)))return [t(negative?'the message is not ':'the message is '),tap(path+'.1',join([].concat(b).map(x=>KINDS[x]),'or'),'list')];
 if(op==='older'||op==='newer'){
  const older=(op==='older')!==negative;
  if(!older&&b===1)return [...left(' is in the last '),tap(path+'.1','day','number')];
  return [...left(older?' is more than ':' is in the last '),word(path+'.1',b,'number',b,'how many?'),t((b===1?' day':' days')+(older?' ago':''))]}
 if(op==='first'){
  const in_=[word(path+'.1',b,'number',b,'how many?'),t(b===1?' day':' days')];
  return negative?[subject,t(' was already here in the last '),...in_]:[t('it is the first time in '),...in_,t(' for '),subject]}
 if(op==='found'){
  const places=v.slice(1).map((r,i)=>{
   const source=ctx.sources.get(r),key=path+'.'+(i+1);
   if(isTodo(r))return [word(key,r,'value','','which list?')];
   if(typeof source?.app==='string'){
    // a list is called by its own name: "is in Orders", and two lists in one app would be the app's name twice
    const twins=[...new Set(ctx.sources.values())].filter(x=>x.as&&x.app===source.app&&x.tool===source.tool).length>1,at=typeof source.args?.range==='string'&&!isTodo(source.args.spreadsheet)?where(ctx,source.args,'range'):'',list=at==='the selected sheet'?'':at;
    return [tap(key,list||(twins?'the '+label(ctx,r)+' list':brandOf(ctx,source.app,source.tool)),'app',{app:source.app,...(twins||list?{logo:brandOf(ctx,source.app,source.tool)}:{})})]}
   return [tap(key,'the '+label(ctx,r),'value')]});
  return [subject,t(negative?' is missing from ':' is in '),...glue(places,negative?'and':'or')]}
 const right=()=>{if(b?.ref)return tap(path+'.1.ref',(b.ref.startsWith('start.data.')?'':'the ')+label(ctx,b.ref),'value');
  const kind=typeof b==='number'||inverse[op]?'number':Array.isArray(b)||typeof b==='boolean'?'list':'text';
  const text=x=>typeof x==='string'?op==='has'||!x?'"'+x+'"':x:typeof x==='boolean'?x?'yes':'no':typeof x==='number'&&Math.abs(x)>=10000?number(x):String(x);
  return word(path+'.1',b,kind,join([].concat(b).map(text),'or'),kind==='number'?'what number?':'which words?')};
 const part=right();
 if(op==='has')return [...left(negative?' does not have ':' has '),part];
 // one "no" in a line, never "is not yes"
 if(op==='eq'&&typeof b==='boolean')return a==='start.data.test'?[t('it is '),tap(path+'.1',b!==negative?'a test payment':'a real payment','list')]:[...left(' is '),tap(path+'.1',b!==negative?'yes':'no','list')];
 if(op==='eq')return [...left(negative?' is not ':' is '),part];
 const comparison=negative?inverse[op]:op;
 if(b?.ref)return [...left(' is '+({gte:'at least ',lte:'no more than ',gt:'more than ',lt:'less than '})[comparison]),part];
 if(source?.as&&a.endsWith('.count')&&b===0&&comparison==='gt')
  return [t('there are '),tap(path+'.1','more than 0','number'),t(' '+words(a.split('.')[0]))];
 const [before,after]=qualifiers[comparison];
 return [...left(' is '+before),part,...(after?[t(after)]:[])]}
const stopWord=(flow,names,id)=>leaves(flow).has(id)?'let '+named(names,'agent',flow.agent)+' answer: ':'stop: ';
const quiet=(ctx,s,o)=>tap('silent',named(ctx.names,'agent',ctx.flow.agent)+' stays silent too','list',o);
function checkLine(ctx,s,depth){
 const only=s.then.length+s.else.length===1,stop=only?s.then[0]||s.else[0]:null,no=stop?.do==='stop'&&!s.then.length;
 const check=condition(ctx,s.test,'test',no),parts=[t('If '),...check],line={id:s.id,kind:'if',depth,pic:{icon:'branch'},parts};
 if(!s.then.length&&!no)parts.push(t(', skip this part'));
 if(s.once)line.sub=[tap('once','Only once','list'),t(', and again after it was fine in between')];
 if(stop?.do==='stop'){
  line.holds=[stop.id];parts.push(t(', '+stopWord(ctx.flow,ctx.names,stop.id)),word('why',stop.why,'text',stop.why,'why stop?',{at:stop.id}));
  if(stop.silent)line.sub=[...line.sub?[...line.sub,t('. ')]:[],quiet(ctx,stop,{at:stop.id})]}
 if(parts.filter(p=>p.key).length>5||flat(check).length>86&&check.length>2){
  parts.splice(1,check.length,tap('test',flat(check),'value'))}
 return line}
function otherwise(s,depth){
 const op=Object.keys(s.test)[0],b=s.test[op]?.[1];
 const text=s.then.length&&inverse[op]&&typeof b==='number'?'If it is '+qualifiers[inverse[op]][0]+b+qualifiers[inverse[op]][1]:'Otherwise';
 return {id:s.id+':else',kind:'else',depth,pic:{icon:'branch'},parts:[t(text)]}}
function agentLine(ctx,s){
 const who=word('agent',s.agent,'agent',named(ctx.names,'agent',s.agent),'which agent?'),job=word('job',s.job,'text',s.job,'what should they do?');
 const reads=s.reads.map(r=>{if(typeof r==='string')return label(ctx,r);
  const source=ctx.sources.get(r.from),from=source?.app?' from '+brandOf(ctx,source.app,source.tool):'';
  return 'the last '+(r.last===1?'item':r.last+' items')+' in '+label(ctx,r.from)+from});
 const sub=[t('Reads '),tap('reads',join(reads)||'only the instructions','reads'),t(', thinks '),tap('think',s.think==='xhigh'?'extra hard':s.think==='none'?'no further':s.think,'think'),
  t(', uses '),tap('maxTokens',number(s.maxTokens)+' tokens','tokens'),t(' at most')];
 if(s.mode==='work')sub.push(t(', can use '),tap('tools',join(s.tools.map(words)),'list'));
 return {parts:[who,t(': '),job],sub}}
function scriptLine(ctx,s){
 const file=String(s.run).split(/\s+/).find(x=>/\.(py|m?js|sh|rb|ts)$/i.test(x))?.split('/').at(-1);
 const title=s.title?word('title',s.title,'text',s.title,'which script?'):word('run',s.run,'text',file||'the script','which script?');
 const results=Object.entries(s.gives).map(([k,v])=>{const name=words(k);
  return v.type==='number'&&name.endsWith('s')?'the number of '+name:v.type==='list'&&name.endsWith('s')?'a list of '+name:'the '+name});
 return {parts:s.title?[t('Run “'),title,t('”')]:[t('Run '),title],sub:[t('Returns '+join(results))]}}
function askLine(ctx,s){
 const you=ctx.flow.approver.users.map(x=>x==='owner'?'you':place(x,'the approver')),who=tap('approver.users',join(you,'or'),'people',{at:'flow'});
 const parts=[t('Ask '),who,t(': '),word('question',s.question,'text',template(ctx,s.question),'what question?')],sub=[];
 if(s.show)sub.push(t(you.length===1&&you[0]==='you'?'You see ':'They see '),isTodo(s.show)?word('show',s.show,'value','','which value?'):s.show.includes('{')?tap('show','“'+template(ctx,s.show)+'”','text'):ref(s.show,'the '+label(ctx,s.show)),...(s.edit?[t(' and can change it')]:[]));
 if(s.options)sub.push(t(sub.length?', then choose ':'Choose '),tap('options',join(s.options,'or'),'list'));
 const m=ctx.flow.approver.remindAfterMin;sub.push(t(sub.length?', reminded after ':'Reminded after '),tap('approver.remindAfterMin',m%60?m+' minutes':m===60?'1 hour':m/60+' hours','number',{at:'flow'}));
 return {parts,sub}}
function actionLine(ctx,s,depth){
 const line={id:s.id,depth,kind:s.do};
 switch(s.do){
  case 'look':return {...line,pic:{icon:'search'},...lookLine(ctx,s)};
  case 'agent':return {...line,pic:pic('agent',s.agent,'bolt'),...agentLine(ctx,s)};
  case 'script':return {...line,pic:{icon:'terminal'},...scriptLine(ctx,s)};
  case 'ask':return {...line,pic:{icon:'hand'},...askLine(ctx,s)};
  case 'send':return {...line,pic:{...s.app===REPLY?{icon:'reply'}:pic('app',s.app,'bolt'),...(productOf(s.app,s.tool)?{name:productOf(s.app,s.tool)}:{})},...sendLine(ctx,s)};
  case 'wait':{const k=selected(s,['days','hours','minutes']);
   return {...line,pic:{icon:'clock'},parts:s.before?[t('Wait until '),...(k?[word(k,s[k],'number',s[k],'how many?'),t(' '+(s[k]===1?k.slice(0,-1):k)+' before ')]:[]),word('before',s.before,'value',(typeof s.before==='string'&&s.before.startsWith('start.data.')?'':'the ')+label(ctx,s.before),'which time?')]:s.until?[t('Wait until it is '),tap('until',s.until,'time')]:
    [t('Wait '),word(k,s[k],'number',s[k],'how many?'),t(' '+(s[k]===1?k.slice(0,-1):k))]}}
  case 'stop':return {...line,pic:{icon:'stop'},parts:[t(cap(stopWord(ctx.flow,ctx.names,s.id))),word('why',s.why,'text',s.why,'why stop?')],...(s.silent?{sub:[quiet(ctx,s)]}:{})}}}
function shortFlow(ctx,starts,lines){
 const first=flat(starts[0].parts),action=lines.find(l=>['agent','script','if','send'].includes(l.kind));
 const what=action?.kind==='agent'?'ask '+action.parts[0].text+' to '+lower(action.parts.at(-1).text).replace(/\.$/,''):
  action?.kind==='if'&&action.parts.some(p=>p.key==='test.found.0'&&p.text==='the contact')?'check for a matching contact':
  action?.kind==='if'?'check '+lower(flat(action.parts).split(', stop: ')[0]):action?lower(flat(action.parts)):clean(ctx.flow.name);
 const sentence=first+', '+what;
 if(sentence.length<=70)return sentence;
 const title=typeof ctx.flow.name==='string'?clean(ctx.flow.name):'this flow';
 return cut('Run “'+title+'” '+lower(first),70)}
const LINE=170,UNDER=220;
export function flowText(input,{names}={}){
 const {flow,gaps}=checkFlow(input),ctx={flow,names,sources:new Map()},lines=[];
 for(const {step} of walk(flow.steps)){ctx.sources.set(step.id,step);if(step.do==='look')for(const r of step.reads)ctx.sources.set(r.as,r)}
 const starts=flow.starts.map((s,i)=>startLine(ctx,s,i));
 function say(steps,depth){
  for(const s of steps){
   if(s.do!=='if'){lines.push(actionLine(ctx,s,depth));continue}
   const line=checkLine(ctx,s,depth);lines.push(line);if(line.holds)continue;
   say(s.then,depth+1);
   if(s.else.length){lines.push(otherwise(s,depth));say(s.else,depth+1)}}}
 say(flow.steps,0);
 for(const l of [...starts,...lines]){
  const sub=l.sub||[];
  // A question deep inside a tool argument may have no natural place in the main sentence.
  for(const x of gaps)if((x.at===l.id||l.holds?.includes(x.at))&&![...l.parts,...sub].some(p=>p.gap&&p.key===x.key&&(p.at||l.id)===x.at)){
   if(sub.length)sub.push(t(' · '));sub.push(tap(x.key,cut(clean(x.question),24),'text',{gap:true,...(x.at!==l.id?{at:x.at}:{})}))}
  l.parts=fit(l.parts,LINE);if(sub.length)l.sub=fit(sub,UNDER);else delete l.sub}
 return {flow,starts,lines,check:s=>flat(condition(ctx,s.test)),short:shortFlow(ctx,starts,lines)}}
export function sayFlow(input,options){
 const {starts,lines,short}=flowText(input,options);
 return {starts,lines,short}}

export function sayFault(fault,{names,flow}={}){
 const [source,who,why]=(fault.cause||'').split(':'),id=fault.app||(source!=='-'&&source),by=fault.agent||(who!=='-'&&who);
 const agent=by?named(names,'agent',by):'the agent',app=id==='agent'?cap(agent):id==='script'?'The script':id?id==='google'&&productAt(flow,fault.step)||named(names,'app',id):'The app';
 const fix=(title,todo,label,act)=>({title:cut(title,90),todo,button:{label,act}});
 if(fault.safe===false&&['script','agent'].includes(id))return fix(app+' did not finish','Look at what it already did before trying again','Try Again','again');
 if(fault.safe===false)return fix(app+' may have received it','Check whether it arrived before sending it again','Check Delivery','change');
 switch(fault.reason||why){
  case 'signin':return fix(app+' signed out','Sign in again so the flow can go on','Sign In Again','signin');
  case 'access':return fix(cap(agent)+' cannot use '+app,'Give '+agent+' access to '+app,'Give Access','access');
  case 'off':return fix(app+' is switched off','Switch it on so the flow can go on','Switch On','switch');
  // the sentence says it all: which row was looked for, and how many there are
  case 'row':return fix(/^((?:No row has|\d+ rows have|There is no column) [^\n]+)\.$/.exec(fault.error||'')?.[1]||'The row was not found','Nothing was changed. Check the sheet, then try again','Try Again','again');
  case 'missing':return fix(app+' could not find it','Check the connection and the place this step uses','Connect','connect');
  case 'refused':return fix(app+' said no','Check what this step sends and where it goes','Change Step','change');
  case 'hidden':return fix('There is a password or a key in this message','aqeelOS hides those, so the message did not go out. Write it to them yourself','Change Step','change');
  case 'timeout':return fix(app+' took too long','Try again in a minute','Try Again','again');
  case 'busy':return fix(app+' is busy','Give it a moment and try again','Try Again','again');
  case 'empty':return fix(app+' returned an empty list','Check the list and which rows to read','Change List','change');
  case 'value':{
   // the value it was about has a name: that says more than "a different value"
   const r=typeof fault.need==='string'&&fault.need;if(!r&&['agent','script'].includes(id))return fix(app+' gave an answer this step cannot use','Try again, or say in its instructions what to give back','Try Again','again');
   if(!r)return fix('This step needs a different value','Check the value and where it comes from','Change Step','change');
   const what='“'+cut(clean(valueName(r)),40)+'”',s=flow?.starts?.find(s=>s.id===fault.sid)||flow?.starts?.[0],one=r.startsWith('start.')&&s?startGives(s).one:'';
   if(fault.want)return fix(what+' is not a '+fault.want,'Choose another value here, or put it right where it comes from','Change Step','change');
   return fix(one?'This '+one+' has no '+what:what+' is empty here','Choose another value here, or put it right where it comes from','Change Step','change')}
  case 'limit':return fix('The flow reached its limit','Check how many starts and tokens the flow can use','Review Limits','limits');
  case 'stopped':return fix('The flow stopped','Check the last step before trying again','Try Again','again');
  default:return fix(app+' could not finish this step','Check the connection and try again','Try Again','again')}}
const tokens=n=>!n?'no AI used':(n>=1000?Math.round(n/100)/10+'k':n)+(n===1?' token':' tokens');
const off=(text='')=>({text,off:true});
const result=(text,tone='ok')=>({text:cut(clean(text),100),tone});
const timeAt=(at,tz)=>Number.isFinite(at)?new Intl.DateTimeFormat('en-GB',{timeZone:tz,hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(at):'';
const found=(text,words)=>{const w=[].concat(words).find(w=>checkTest({has:['start.text',w]},{start:{text}}));return w?'Found “'+cut(clean(w),40)+'”':'Found'};
function stepResult(s,record,scope,flow,names){
 const out=record.out||{},time=timeAt(record.at+(record.ms||0),flow.tz),then=time?' at '+time:'';
 switch(record.state){
  case 'unsure':return result('Check whether it arrived','bad');
  case 'failed':case 'paused':return result(sayFault({...record,step:s.id},{names,flow}).title,'bad');
  case 'running':return result('Working on it','wait');
  case 'sending':return result('Sending','wait');
  case 'asked':return result('Waiting for you','wait');
  case 'waiting':{const until=timeAt(record.until,flow.tz)||s.until;return result('Waiting'+(until?' until '+until:''),'wait')}
  case 'skipped':return result(out.by==='test'?'The test ended here, as if you said no':out.by?out.by+' said no':'Skipped','quiet');
  case 'would':return result(['agent','script'].includes(s.do)?'Left out of the test':s.do==='look'?'An example value instead':s.tool?'Test only, nothing changed':'Test only, nothing sent','quiet');
  case 'sent':return result((s.app==='slack'?'Posted':s.tool?'Saved':'Sent')+then)}
 if(s.do==='if'){
  if(!out.took)return off();
  if(out.took==='same')return result('Still so, nothing sent','quiet');
  let test=s.test,no=false;while(test.not){test=test.not;no=!no}
  const then=out.took==='then',yes=then!==no,op=Object.keys(test)[0],v=test[op],a=Array.isArray(v)?valueOf(v[0],scope):null;
  // A line that only stops says what happened to this run. "Yes" under "If it is not …, stop" could mean both.
  const only=s.then.length+s.else.length===1?s.then[0]||s.else[0]:null,ends=only?.do==='stop'?then===!!s.then.length?leaves(flow).has(only.id)?named(names,'agent',flow.agent)+' answers':'stopped here':'went on':'';
  // what decided, so nobody has to open the list to see why this one went the other way
  const why=op==='found'?yes?'Found a match':'No match':op==='has'&&typeof a==='string'?yes?found(a,v[1]):'None of these words':
   v?.[0]==='start.data.kind'&&Object.hasOwn(KINDS,a)?cap(KINDS[a]):typeof a==='number'&&inverse[op]?String(a):typeof a==='boolean'&&v[0]!=='start.data.test'?a?'Yes':'No':typeof a==='string'&&['eq','older','newer'].includes(op)?a.trim()?'“'+cut(clean(a),40)+'”':'Empty':'';
  return result(ends?why?why+', '+ends:cap(ends):!why?then?'Yes':'No':typeof a==='boolean'||['found','has'].includes(op)?why:why+', so '+(then?'yes':'no'))}
 if(s.do==='look'){
  const lists=s.reads.map(r=>out[r.as]);
  if(lists.every(Array.isArray)){const n=lists.reduce((n,x)=>n+x.length,0);return result(n?n+(n===1?' row':' rows'):'No rows found')}
  return result(lists.every(isEmpty)?'No results':'Found a result')}
 if(s.do==='agent'||s.do==='script'){
  const n=Object.keys(out).find(k=>typeof out[k]==='number');
  const work=out.score!=null&&typeof out.score==='number'?'Scored '+out.score:n?cap(words(n))+': '+out[n]:'Done';
  return result(work+(s.do==='agent'&&record.tokens?', '+tokens(record.tokens):''))}
 if(s.do==='ask'&&out.by==='test')return result(s.options?'The test chose '+clean(out.choice):'The test went on as if you said yes','quiet');
 if(s.do==='ask'){const by=out.by==='owner'?'You':place(out.by,'Someone');
  return result(by+(s.options?' chose ':' said ')+clean(out.choice||'yes')+then)}
 if(s.do==='stop')return result(leaves(flow).has(s.id)?named(names,'agent',flow.agent)+' answers':'Stopped here','quiet');
 if(s.do==='wait'&&out.late)return result('The time was already over','quiet');
 if(s.do==='wait')return result('Finished waiting'+then);
 return result('Done'+then)}
const summary={waiting:['Waiting','wait'],running:['Working on it','wait'],asked:['Waiting for your answer','wait'],paused:['Continues as soon as it is fixed','bad'],done:['Done','ok'],silent:['Stopped here','quiet'],skipped:['Skipped','quiet'],failed:['A step failed','bad'],unsure:['Check whether it arrived','bad'],stopped:['Stopped','quiet']};
export function sayRun(input,run,{names}={}){
 const {flow}=checkFlow(input),at={},start=run.start||{},scope={start},steps=run.steps||{};let [state,tone]=run.state==='waiting'&&run.groupUntil&&!Object.keys(steps).length?['Waiting a moment for more messages','wait']:summary[run.state]||summary.waiting;
 let issue,score,why=clean(run.why).replace(/\.$/,'');
 let left=false;
 const sid=start.sid||flow.starts.find(s=>s.on===start.kind)?.id||flow.starts[0]?.id;
 for(const s of flow.starts)at[s.id]=s.id!==sid?off():result(start.data?.platform&&Object.hasOwn(KINDS,start.data.kind)&&start.text==='['+KINDS[start.data.kind].replace(/^a /,'')+']'?cap(KINDS[start.data.kind]):start.text||start.data?.subject?'"'+cut(clean(start.text||start.data.subject),86)+'"':'Started');
 for(const {step:s} of walk(flow.steps)){
  const record=steps[s.id],out=record?.out;
  at[s.id]=record?stepResult(s,record,scope,flow,names):off();
  if(s.do==='if'&&s.else.length)at[s.id+':else']=out?.took==='else'?result('This time'):off(out?.took?'Not this time':'');
  if(!record)continue;
  if(at[s.id].tone==='bad')issue??=at[s.id].text;
  if(s.do==='look')for(const r of s.reads)scope[r.as]=out?.[r.as];
  if(['ask','agent','script'].includes(s.do))scope[s.id]=out;
  if(typeof out?.score==='number')score=out.score;
  if(s.do==='stop'){why=clean(out?.why||s.why);left=leaves(flow).has(s.id)}}
 // "Done" reads as "it wrote to somebody": a run that had nothing to do says so, and one that did its job before it ended is no quiet one
 const made=[...walk(flow.steps)].map(w=>steps[w.step.id]&&w.step.do!=='look'&&w.step.do!=='if'&&w.step.do!=='wait'&&w.step.do!=='stop'&&!['skipped','failed'].includes(steps[w.step.id].state)&&w.step.do).filter(Boolean);
 const went=made.includes('send')||made.includes('script');
 // what really left, so that two runs of one day can be told apart without opening them
 const out=[...new Set([...walk(flow.steps)].filter(({step:s})=>s.do==='send'&&steps[s.id]?.state==='sent').map(({step:s})=>(s.tool?'saved in ':'sent on ')+(productAt(flow,s.id)||named(names,'app',sendsTo(s,run)))))].slice(0,3);
 if(run.state==='done'&&!went){state=made.length?'Nothing sent':'Nothing to do';tone='quiet'}
 if(run.state==='silent'&&went)tone='ok';
 if(out.length&&!run.dry)state=['done','silent'].includes(run.state)?cap(out.join(', ')):run.state==='paused'?cap(out.join(', '))+', the rest follows as soon as it is fixed':state+', '+out.join(', ');
 const time=timeAt(run.at??start.at,flow.tz),who=nameOf(start)||place(start.name,'')||clean(flow.name);
 if(!issue&&run.cause)issue=sayFault(run,{names,flow}).title;
 const title=tone==='bad'?issue||state:[who,time].filter(Boolean).join(', ')||state;
 const detail=run.dry&&run.state==='done'?'Test complete, nothing sent':tone==='quiet'&&why?cap(why)+(left&&!/ answers$/i.test(why)?', '+named(names,'agent',flow.agent)+' answers':''):state;
 const text=(score==null?'':'Scored '+score+', ')+(score==null?detail:lower(detail))+(tone==='wait'&&!run.tokens?'':', '+tokens(run.tokens)+(tone==='wait'?' so far':''));
 return {title:cut(title,90),text:cut(text,130),tone,at}}

// Compare the setting on this line, not the children of a check. Otherwise every changed word
// would also show up as a change to all of the checks above it.
function indexFlow(input,names){
 const {flow,starts,lines}=flowText(input,{names}),index=new Map(),order=new Map(),view=new Map();
 for(const line of [...starts,...lines]){
  view.set(line.id,line);
  for(const id of line.holds||[])view.set(id,{parts:[t(cap(stopWord(flow,names,id))),line.parts.at(-1)]})}
 function add(step,group){
  const {id,then:yes,else:no,steps,starts,version,v,...fields}=step;
  const at=group==='flow'?'flow':id,line=view.get(at),parts=line?.parts||[];
  const title=flat(parts.filter(p=>!p.at||p.at===at||p.at==='flow')).replace(/, (stop|leave it to [^:]*): $/,'').replace(/^or /,'When ')||'Flow';
  const taps=[...parts,...(line?.sub||[])].filter(p=>p.key&&(!p.at||p.at===at));
  index.set(at,{fields,group,title,taps});
  if(!order.has(group))order.set(group,[]);order.get(group).push(at)}
 add(flow,'flow');for(const s of flow.starts)add(s,'starts');
 for(const {step,parent,side} of walk(flow.steps))add(step,parent?parent.id+'.'+side:'steps');
 return {index,order}}
// The steps still in relative order did not move, even if neighbours were added or removed.
function stayed(before,after){
 const stable=new Set();
 for(const [group,ids] of after.order){
  const old=before.order.get(group)||[],paths=[];
  for(const id of ids){
   const n=old.indexOf(id);if(n<0)continue;
   const i=paths.findIndex(p=>old.indexOf(p.at(-1))>n),j=i<0?paths.length:i;
   paths[j]=[...(paths[j-1]||[]),id]}
  for(const id of paths.at(-1)||[])stable.add(id)}
 return stable}
const fieldNames={text:'Message',to:'Recipient',job:'Instructions',why:'Reason',tz:'Time zone',maxTokens:'Token limit',test:'Check',where:'Rows',think:'Thinking',args:'Details',gives:'Results',reads:'What to read',at:'Time',run:'Script',until:'Wait until',group:'Grouping',approver:'Who can answer',show:'What you see',edit:'What you can change',options:'Choices',question:'Question',map:'Columns',silent:'Who answers'};
function describe(a,b){
 const keys=[...new Set([...Object.keys(a.fields),...Object.keys(b.fields)])].filter(k=>!sameSettings(a.fields[k],b.fields[k]));
 const pair=(label,x,y)=>cut(label,23)+': '+cut(y.replace(/\.$/,''),38)+', was '+cut(x.replace(/\.$/,''),38);
 for(const now of b.taps){
  const k=now.key.split('.')[0];if(!keys.includes(k))continue;
  const old=a.taps.find(p=>p.key===now.key);if(!old||old.text===now.text)continue;
  const field=k==='test'?b.fields.test?.[Object.keys(b.fields.test)[0]]?.[0]:null;
  const label=typeof field==='string'&&field.includes('.')?cap(words(field.split('.').at(-1))):fieldNames[k]||cap(words(k));
  if(keys.length===1)return pair(label,old.text,now.text)}
 if(a.title!==b.title)return cut(b.title,50)+', was '+cut(a.title,50);
 const k=keys[0],x=a.fields[k],y=b.fields[k];
 if(k==='limits'||k==='approver'||k==='group'){
  const changed=Object.keys(y||{}).filter(n=>!sameSettings(x?.[n],y[n]));
  const name=changed[0];
  if(changed.length===1&&x?.[name]!=null){
   const label=({users:'Who can answer',atOnce:'Runs at once',remindAfterMin:'Remind after',giveUpAfterMin:'Wait for an answer',waitSec:'Waits for more messages'})[name]||cap(words(name));
   const show=v=>Array.isArray(v)?join(v.map(z=>z==='owner'?'you':place(z,'the approver'))):number(v)+(name.endsWith('Min')?' minutes':name.endsWith('Sec')?' seconds':'');
   return pair(label,show(x[name]),show(y[name]))}}
 if(k==='group')return y?'Waits '+number(y.waitSec)+' seconds for more messages':'No longer waits for more messages';
 if(['name','tz'].includes(k)&&typeof x==='string'&&typeof y==='string')return pair(fieldNames[k]||cap(k),clean(x),clean(y));
 return 'Changed '+join(keys.map(k=>lower(fieldNames[k]||words(k))))+(b.title==='Flow'?'':' in “'+b.title+'”')}
// The words that are different, so an extra change does not hide behind "Changed instructions": whole sentences, only those that are not in both.
const LONG={job:'Instructions',text:'Message',question:'Question',show:'You see',why:'Reason'};
const spoken=s=>clean(s.replace(/\{?\b(?:a\d+|start)(?:\.data)?\.(\w+)\}?/g,(_,k)=>'['+words(k)+']'));
// A value for an app is a list more often than prose, "[name], [phone], [address]": there only the part that is different.
function apart(x,y,list){
 const cutUp=s=>s.split(list?/\n+|(?<=[.!?,;])\s+/:/\n+|(?<=[.!?])\s+/).map(spoken).filter(Boolean),[a,b]=[cutUp(x),cutUp(y)],same=l=>list?l.replace(/[,;.]$/,''):l;
 const only=(l,o)=>l.filter(z=>!o.some(w=>same(w)===same(z))).join(' ').replace(list?/[,;]$/:/$^/,'');
 return {was:cut(only(a,b),240),now:cut(only(b,a),240)}}
function details(a,b){
 const out=[],add=(key,label,x,y,list)=>{if(typeof x!=='string'||typeof y!=='string'||x===y)return;const d=apart(x,y,list);if(d.was||d.now)out.push({key,label,...d})};
 for(const [k,label] of Object.entries(LONG))add(k,label,a.fields[k],b.fields[k]);
 const args=f=>f.do==='look'?(f.reads||[]).flatMap((r,i)=>Object.entries(r.args||{}).map(([k,v])=>[i+k,k,v])):Object.entries(f.args||{}).map(([k,v])=>[k,k,v]);
 const old=new Map(args(a.fields).map(([id,,v])=>[id,v])),leaf=v=>v&&typeof v==='object'?Object.values(v).map(leaf).filter(Boolean).join(' '):String(v??''),
  text=v=>typeof v==='string'?v:Array.isArray(v)?v.flat(3).map(leaf).join(', '):v&&typeof v==='object'?Object.entries(v).map(([k,x])=>cap(words(k))+': '+leaf(x)).join(', '):undefined;
 for(const [id,k,v] of args(b.fields))add(a.fields.do==='look'?'reads':'args',cap(words(k)),text(old.get(id)),text(v),true);
 return out.slice(0,4)}
// An agent that writes a flow again numbers its steps again. A step is the same one when it does the same thing, whatever its number: otherwise
// one added step in front made every step after it look changed. new number -> old number, without an entry for what is new.
const unnamed=x=>JSON.parse(JSON.stringify(x).replace(/\ba\d{1,3}(?=[."}])/g,'#'));
const another=(a,b)=>a.do!==b.do||a.on!==b.on||b.do==='send'&&a.app!==b.app&&(a.to!==b.to||a.tool!==b.tool);
function pairs(first,last){
 const sig=x=>JSON.stringify(unnamed(x.fields)),map=new Map(),used=new Set(),olds=[...first.index];
 const take=(at,old)=>{map.set(at,old);used.add(old)};
 for(const [at,b] of last.index){const a=first.index.get(at);if(a&&sig(a)===sig(b))take(at,at)}
 for(const [at,b] of last.index)if(!map.has(at)){const hit=olds.find(([id,a])=>!used.has(id)&&sig(a)===sig(b));if(hit)take(at,hit[0])}
 for(const [at,b] of last.index)if(!map.has(at)){const a=first.index.get(at);if(a&&!used.has(at)&&!another(a.fields,b.fields))take(at,at)}
 return map}
// Which other flows write back to the same people, in their order (rivalsOf in flows-turn.mjs).
export function orderText({before,after}){
 const all=l=>join(l.map(x=>'“'+cut(clean(x.live.name||'New flow'),40)+'”')),one=before.length===1;
 return before.length?{kind:'double',first:true,label:all(before)+(one?' goes first here':' go first here'),text:all(before)+(one?' also answers':' also answer')+' here and '+(one?'goes':'go')+' first. This flow writes back only to messages that '+(one?'one':'those')+' '+(one?'does':'do')+' not answer'}:
  {kind:'order',label:'Goes first here, before '+all(after),text:'This flow goes first here, '+all(after)+(after.length===1?' gets':' get')+' what it does not answer'}}
// Who gets an answer without your yes, in a flow where you see the replies first (pastYou in flows-turn.mjs). Read in the panel, and by the agent that
// tells somebody what it made: "nothing goes out until you say yes" was not true for a second question (2 Jan 2027).
export function pastText(x,who){
 const days=x.days===1?'a day':x.days+' days';
 return x.kind==='words'?{label:'Other words do not come to you',text:'It looks for '+x.words.slice(0,3).map(w=>'“'+w.slice(0,30)+'”').join(', ')+(x.words.length>3?' and '+(x.words.length-3)+' more':'')+'. A message that says it in other words does not come to you, '+who+' answers it'}:
  x.kind==='first'?x.later?{label:'Only their first one comes to you',text:'Only the first one of each person in '+days+' comes to you. '+who+' answers the next ones without asking you'}:
   {label:'Their first one does not come to you',text:'The first one of each person in '+days+' does not come to you. '+who+' answers it'}:
  {label:(x.stop?'':'Otherwise ')+who+' answers, without asking you',text:who+' answers without asking you when a message stops before your yes'}}
// Whose payments start it (paidAgents in flows-past.mjs). name says nothing for an agent the reader may not see.
export function paidText(agent,payers,name){
 if(payers.has(agent))return null;
 const who=join([...payers].map(name).filter(Boolean))||'another agent';
 return payers.size?{kind:'elsewhere',label:'Payments come in at '+who+', not here',text:'Payments come in at '+who+' and not at '+(name(agent)||'this agent')+', so this flow does not start. Ask '+who+' for the same flow'}:
  {kind:'unpaid',label:'No payment has come in yet',text:'It starts when a payment through Tripay or Xendit is confirmed. No agent has taken one yet, and a bank transfer you check yourself does not start it'}}
export const paidStarts=f=>f.starts.filter(s=>s.on==='event'&&/^(payment|order)\./.test(s.event||''));
export const sameSteps=(before,after,{names}={})=>pairs(indexFlow(before,names),indexFlow(after,names));
function renumbered({index,order},map,next){
 const now=new Map([...map].map(([at,old])=>[old,at])),id=x=>now.get(x)||(next.has(x)?'was:':'')+x,group=g=>g.replace(/^(a\d+)(?=\.)/,id);
 return {index:new Map([...index].map(([k,x])=>[id(k),{...x,group:group(x.group)}])),order:new Map([...order].map(([g,l])=>[group(g),l.map(id)]))}}
export function changesOf(before,after,{names}={}){
 const was=indexFlow(before,names),last=indexFlow(after,names),first=renumbered(was,pairs(was,last),last.index),stable=stayed(first,last),changes=[];
 const push=(at,kind,text,diff)=>changes.push({at,kind,text:cut(clean(text),110),...(diff?.length?{diff}:{})});
 for(const [at,a] of first.index)if(!last.index.has(at))push(at,'removed','Removed “'+a.title+'”');
 for(const [at,b] of last.index){
  const a=first.index.get(at);
  if(!a){push(at,'added','Added “'+b.title+'”');continue}
  if(a.title!==b.title||!sameSettings(unnamed(a.fields),unnamed(b.fields))){const text=describe(a,b);push(at,'changed',text,/, was [^…]*$/.test(text)&&!text.includes('…')&&!text.startsWith(fieldNames.args+': ')?[]:details(a,b))}
  if(!stable.has(at)){
   const list=last.order.get(b.group),prev=list[list.indexOf(at)-1],side=b.group.endsWith('.then')?'Yes':b.group.endsWith('.else')?'No':'';
   push(at,'moved','Moved “'+cut(b.title,48)+'” '+(prev?'after “'+last.index.get(prev).title+'”':side?'to the '+side+' side':'to the start'))}}
 return changes}
