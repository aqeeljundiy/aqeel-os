// Run with "node scripts/flows-words.test.mjs --print" to read all fifteen examples.
import test from 'node:test';
import assert from 'node:assert/strict';
import {checkFlow,editFlow,findStep,valueOf,walk,FlowFault} from '../app/flows-shape.mjs';
import {sayFlow,sayFault,sayRun,changesOf,sameSteps} from '../app/flows-words.mjs';
import {pictureOf} from '../app/flows-picture.mjs';
import {replay} from '../app/flows-replay.mjs';
import {FLOWS,LEADS,SHOP,DOWN,QUOTES,NIGHT,SKETCH} from './fixtures/flows/flows.mjs';

const names={app:id=>({ink:'Ink House',entry:'Guest Book',google:'Google Sheets',thread:'Thread',telegram:'Telegram',slack:'Slack',orbit:'Orbit',owl:'Night Owl',mail:'Mail Room',lily:'Lily',box:'Box',whatsapp:'WhatsApp'})[id]||id,agent:id=>id==='mint'?'Mint':id};
const flow=(name,steps,starts=[{on:'hand'}])=>({name,agent:'mint',starts,steps});
const send=(id,text='All done',app='telegram',to='me')=>({id,do:'send',app,to,text});
const look=(id,app,tool,as,args={})=>({id,do:'look',reads:[{app,tool,args,as}]});
const act=(id,app,tool,args)=>({id,do:'send',app,tool,args});
const branch=(id,test,yes,no=[])=>({id,do:'if',test,then:yes,else:no});
const stop=(id,why)=>({id,do:'stop',why});
const time={on:'time',at:'08:30',days:[1,4]},message={on:'event',platform:'whatsapp',event:'message.in'};
const list={on:'rows',app:'google',tool:'google_sheets',args:{spreadsheet:'sheet-old',range:'Parcels!A:G'},key:'Tracking'};
const examples=[
 flow('Paid orders for the printer',[
  look('a1','ink','list_orders','orders',{status:'paid'}),
  branch('a2',{gt:['orders.count',0]},[act('a3','box','create_page',{parent:'Print queue',title:'Paid orders',body:'{orders}'})])],[time]),
 flow('Two guest lists',[
  look('a1','entry','list_visitors','visitors'),look('a2','orbit','list_members','members'),
  branch('a3',{found:['start.contact','visitors','members']},[stop('a4','already on the guest list')]),
  send('a5','Please add {start.name}','slack','#guests')],[message]),
 flow('Three checks before dispatch',[
  branch('a1',{eq:['start.data.Status','paid']},[
   branch('a2',{not:{empty:'start.data.Address'}},[
    branch('a3',{lte:['start.data.Weight',5]},[send('a4','Use a bike','slack','#couriers')],[send('a5','Book a van','slack','#couriers')])
   ],[send('a6','Please add an address')])
  ],[stop('a7','waiting for payment')]),send('a8','Dispatch check complete','slack','#desk')],[list]),
 flow('Packing slips',[
  {id:'a1',do:'script',title:'Count the boxes',run:'python3 scripts/count.py',gives:{boxes:{type:'number'}}},
  {id:'a2',do:'script',run:'node flows/print-labels.mjs --small',with:{total:'{a1.boxes}'},gives:{labels:{type:'list'}}},
  send('a3','Labels for today: {a2.labels}')]),
 flow('Ten ways to start',[
  send('a1','Please check the queue','telegram','-1001234567890:5')],[
  {on:'webhook',app:'ink'},message,{on:'event',event:'payment.paid'},{on:'event',event:'comment.created',platform:'thread'},
  {on:'event',event:'message.in',platform:'telegram',chat:'-1001234567890'},{on:'time',every:90,between:['06:00','15:00']},
  {on:'time',at:['11:00','15:00'],dates:[2,13,'last']},time,{on:'webhook',app:'lily'},{on:'hand'}]),
 flow('Long instructions',[
  {id:'a1',do:'agent',job:('Read the whole note and pick one detail that helps someone who is new to the team. ').repeat(40),reads:['start.text'],gives:{note:{type:'text'}}},
  {id:'a2',do:'ask',question:'May I send the note to everyone in the welcome channel, including people who joined this week and have yet to meet the team?',show:'a1.note',edit:true},
  send('a3','{a2.text}. If you have a question, please ask us. You can also drop in on Friday to meet the team and find out more about our work. '+('We are glad you are here. ').repeat(90),'slack','#welcome')],[message]),
 flow('One approval and four sends',[
  send('a1','A draft is ready','slack','#bookshop'),{id:'a2',do:'ask',question:'Share this reading list?',show:'start.text'},
  send('a3','{start.text}','telegram','Reading group'),send('a4','{start.text}','slack','#books'),
  act('a5','mail','send_email',{to:'club@example.com',subject:'This week’s books',body:'{start.text}'})],[{on:'webhook',app:'lily'}]),
 flow('Overnight desk',[
  branch('a1',{and:[{hours:[{todo:'What time do you close?'},'08:00']},{not:{days:[6,7]}}]},
   [send('a2','We will write back in the morning','whatsapp','{start.contact}'),{id:'a3',do:'wait',until:'08:00'},send('a4','A message came in last night')])],[message]),
 flow('New parcels',[
  {id:'a1',do:'wait',hours:1},send('a2','Your parcel is on its way','whatsapp','{start.contact}')],
  [{...list,map:{contact:'Phone'},at:['09:00'],dates:[1,'last'],where:{and:[{eq:['start.data.Status','packed']},{newer:['start.data.Packed',1]}]}}]),
 flow('Website outage',[
  look('a1','web','get','page',{url:'https://www.example.org/check?private=abc'}),
  {...branch('a2',{eq:['page.ok',false]},[act('a3','web','post',{url:'https://example.com/post?key=abc',body:'The shop is offline'})]),once:true}
 ],[{on:'time',every:5}]),
 flow('Eight catalogues',[
  {id:'a1',do:'look',reads:['ink','entry','orbit','box','lily','thread','owl','mail'].map((app,i)=>({app,as:'catalogue'+i,tool:'list_books'}))},
  branch('a2',{found:['start.name','catalogue0','catalogue7']},[send('a3','Found {start.name}')])],[{on:'webhook',app:'entry'}]),
 flow('Compare two numbers',[
  branch('a1',{gt:['start.data.Quantity',{ref:'start.data.Stock'}]},[],[send('a2','There is enough stock','slack','#shop')]),
  {id:'a3',do:'wait',minutes:15},send('a4','The stock check is over')],[list]),
 flow('A new tool',[
  look('a1','owl','searchTickets','tickets',{query:'broken lamps'}),
  branch('a2',{not:{empty:'tickets'}},[act('a3','orbit','orbit_create_work_order',{title:'Replace the lamps',description:'{tickets}'})])],
  [{on:'event',event:'ticket.created',platform:'owl'}]),
 flow('A choice at the desk',[
  {id:'a1',do:'ask',question:'Where should this note go?',show:'start.text',options:['Archive','Team']},
  branch('a2',{eq:['a1.choice','Archive']},[act('a3','box','create_document',{folder:'Minutes',title:'Meeting notes',text:'{start.text}'})],
   [send('a4','{start.text}','slack','#team')]),send('a5','Note filed')],[{on:'webhook',app:'thread'}]),
 flow('Two ways to follow up',[
  branch('a1',{has:['start.text',['price','quote']]},[
   {id:'a2',do:'wait',days:1},send('a3','Still interested?','whatsapp','{start.contact}')],[
   {id:'a4',do:'wait',minutes:30},send('a5','Please take a look','slack','#help')]),
  send('a6','Follow-up complete')],[message])
];

const flat=parts=>(parts||[]).map(p=>p.t??p.text).join('');
const print=({starts,lines})=>[...starts,...lines].map(l=>'  '.repeat(l.depth)+flat(l.parts)+(l.sub?'\n'+'  '.repeat(l.depth+1)+flat(l.sub):'')).join('\n');
const say=f=>sayFlow(f,{names}),picture=f=>pictureOf(f,{names});
const checked=f=>{const c=checkFlow(f);assert.deepEqual(c.errors,[],f.name+': '+JSON.stringify(c.errors));return c.flow};
const taps=l=>[...l.parts,...(l.sub||[])].filter(p=>p.key);
function paths(f,s){
 const byId=new Set();
 for(const l of [...s.starts,...s.lines]){
  assert.ok(!byId.has(l.id),l.id);byId.add(l.id);
  assert.ok(flat(l.parts).length<=170&&flat(l.sub).length<=220,print(s));assert.ok(l.parts.filter(p=>p.key).length<=5);
  for(const p of taps(l)){
   const id=p.at||l.id,step=id==='flow'?f:findStep(f,id);
   assert.notEqual(valueOf(p.key,step),undefined,id+'/'+p.key);
   assert.ok(p.text&&p.kind);if(p.gap)assert.ok(p.text.length<=24)}}
 for(const {at,key} of checkFlow(f).gaps)assert.ok([...s.starts,...s.lines].some(l=>taps(l).some(p=>(p.at||l.id)===at&&p.key===key&&p.gap)),at+'/'+key)}
function graph(f,p){
 const {rows,edges}=p,all=rows.flat(),pos=new Map();
 rows.forEach((row,i)=>{assert.ok(row.length>=1&&row.length<=3);row.forEach((b,j)=>{assert.ok(b.text&&b.text.length<=60&&b.verb&&b.verb.length<=20);
  assert.ok(b.pic.length);assert.ok(!pos.has(b.id));pos.set(b.id,[i,j])})});
 for(const {from,to,kind} of edges){
  const [i,x]=pos.get(from),[j,y]=pos.get(to);
  if(kind==='side'){assert.equal(i,j);assert.equal(x+1,y)}else assert.ok(j>i,from+' -> '+to)}
 for(const {step} of walk(f.steps)){
  assert.equal(all.filter(b=>b.id===step.id||b.holds?.includes(step.id)).length,1,step.id);
  if(step.do==='if'){
   const labels=edges.filter(e=>e.from===step.id&&e.label);
   assert.deepEqual(labels.map(e=>e.label).sort(),['No','Yes']);assert.notEqual(labels[0].kind,labels[1].kind,'overlapping Yes and No')}
  if(step.do==='stop')assert.ok(!edges.some(e=>e.from===step.id))}
 for(const b of all)if(!f.starts.some(s=>s.id===b.id))assert.ok(edges.some(e=>e.to===b.id),b.id+' is unreachable');
 for(const a of edges)for(const b of edges){
  const [i,x]=pos.get(a.from),[j,y]=pos.get(a.to),[k,m]=pos.get(b.from),[l,n]=pos.get(b.to);
  if(i===k&&j===l&&i<j&&x<m)assert.ok(y<=n,'crossing from '+a.from+' and '+b.from)}}
for(const [i,example] of examples.entries())test(example.name,()=>{
 const f=checked(example),before=structuredClone(f),s=say(f),p=picture(f);
 if(process.argv.includes('--print'))console.log('\n'+(i+1)+'. '+f.name+'\n'+print(s));
 paths(f,s);graph(f,p);assert.ok(s.short.length<=70);
 assert.doesNotMatch(print(s)+'\n'+p.rows.flat().map(b=>b.verb+' '+b.text).join('\n'),/\b(?:a\d+|start)\.|\[object|undefined|NaN|[_{}]|\u2014|https?:|sheet-old|1234567890|private=|key=abc|Choose a value/);
 assert.deepEqual(f,before);assert.deepEqual(s,say(f));assert.deepEqual(p,picture(f))});

test('an app name stands in for an opaque address, with the editable place still behind it',()=>{
 const f=checked(examples[4]),s=say(f),p=s.lines[0].parts.find(x=>x.key==='to');
 assert.equal(p.text,'the selected chat');assert.equal(valueOf(p.key,f.steps[0]),'-1001234567890:5');
 const w=say(examples[9]);assert.equal(flat(w.lines[0].parts),'Look at example.org');
 assert.equal(flat(w.lines[1].parts),'If example.org does not answer');assert.equal(flat(w.lines[2].parts),'Send it to example.com');
 const recovered=editFlow(examples[9],{op:'set',at:'a2',key:'test.eq.1',value:true});
 assert.equal(flat(say(recovered).lines[1].parts),'If example.org answers');
 assert.equal(taps(w.lines[0])[0].key,'reads.0.args.url');assert.equal(taps(w.lines[2])[0].key,'args.url');
 assert.ok(!JSON.stringify(w).includes('private='));
 assert.equal(flat(say(SHOP).lines[0].parts),'Look up paid orders in Shopee and Tokopedia');
 assert.equal(taps(say(SKETCH).lines[0]).find(p=>p.gap).key,'reads.0.args.spreadsheet');
 assert.match(print(say(examples[12])),/Look up tickets in Night Owl\n  Search for broken lamps/);
 assert.match(print(say(examples[11])),/Quantity is more than Stock/);
 assert.doesNotMatch(print(s),/ in in /)});
test('long instructions stay behind the tap, and the ellipsis fits on the line',()=>{
 const f=checked(examples[5]),s=say(f);
 for(const [i,key] of ['job','question','text'].entries()){
  const part=taps(s.lines[i]).find(p=>p.key===key);assert.match(part.text,/…$/);assert.ok(valueOf(key,f.steps[i]).length>part.text.length)}
 const long=checked(flow('Every hour',[send('a1','All clear')],[{on:'time',at:Array.from({length:24},(_,i)=>String(i).padStart(2,'0')+':00'),days:[1,3,5]}]));
 paths(long,say(long));assert.match(print(say(long)),/… on Monday, Wednesday and Friday/)});
test('a line wraps before a word in it is cut',()=>{
 const where='the list of everybody who ordered before',s=say(checked(flow('Words',[{id:'a1',do:'look',reads:[{app:'google',tool:'sheets.values.get',args:{spreadsheet:'1',range:where+'!A:D'},as:'orders'}]},
  {id:'a2',do:'if',test:{found:['start.contact','orders']},then:[{id:'a3',do:'stop',why:'not a new customer, so somebody else already knows them'}],else:[]},send('a4','Hi')])));
 assert.match(print(s),/not a new customer, so somebody else already knows them/);assert.match(print(s),/Google Sheets/)});
test('a wait is a clock, an approval stays with its send and all open paths join',()=>{
 for(const flow of FLOWS)graph(checked(flow),picture(flow));
 const p=picture(LEADS),at=id=>p.rows.flat().find(b=>b.id===id);
 assert.equal(at('a9').text,'Call later');assert.equal(at('a3').text,'Not a new lead');assert.deepEqual(at('a2').holds,['a1']);
 assert.equal(at('a8').verb,'After your yes');assert.deepEqual(at('a8').holds,['a7']);
 assert.ok(p.rows.some(r=>r.map(b=>b.id).join()==='a6,a8'));
 const tail=picture(examples[14]);assert.deepEqual(tail.edges.filter(e=>e.to==='a6').map(e=>e.from).sort(),['a3','a5']);
 assert.deepEqual(tail.rows.flat().find(b=>b.id==='a2').pic,[{icon:'clock'}]);
 const no=picture(examples[0]);assert.equal(no.rows.flat().find(b=>b.id===no.edges.find(e=>e.label==='No').to).text,'Nothing to do');
 const two=picture(examples[1]).rows.flat();assert.ok(two.some(b=>b.id==='a1'));assert.deepEqual(two.find(b=>b.id==='a3').holds,['a2']);
 assert.equal(picture(examples[6]).rows.filter(row=>row.some(b=>b.id==='a3'))[0].length,3)});
test('nested checks leave the next line open, even if one side ended in a stop',()=>{
 const f=checked(flow('After the check',[
  branch('a1',{eq:['start.name','Desk']},[
   branch('a2',{hours:['09:00','17:00']},[send('a3'),send('a4')],[stop('a5','closed')])
  ],[send('a6'),send('a7')]),send('a8')]));
 const p=picture(f);graph(f,p);
 assert.deepEqual(p.edges.filter(e=>e.to==='a8').map(e=>e.from).sort(),['a3','a4','a6','a7']);
 assert.ok(!p.edges.some(e=>e.from==='a5'));
 const skip=picture(examples[7]);assert.ok(skip.rows.flat().some(b=>b.verb==='End'&&b.text==='Mint answers as always'),JSON.stringify(skip.rows.flat().map(b=>b.text)))});
test('changes name only the actual move and keep both values for edits to the settings',()=>{
 const f=checked(examples[3]),move=editFlow(f,{op:'move',at:'a1',after:'a3'}),changes=g=>changesOf(f,g,{names});
 assert.deepEqual(changes(move).map(c=>[c.at,c.kind]),[['a1','moved']]);
 assert.deepEqual(changes(editFlow(f,{op:'remove',at:'a1'})).map(c=>[c.at,c.kind]),[['a1','removed']]);
 assert.match(changes(editFlow(f,{op:'set',at:'flow',key:'limits.atOnce',value:5}))[0].text,/5, was 3/);
 const old=checked(LEADS),next=editFlow(old,{op:'set',at:'a3',key:'why',value:'already on the list'});
 assert.deepEqual(changesOf(old,next,{names}),[{at:'a3',kind:'changed',text:'Reason: already on the list, was not a new lead'}])});
test('replay uses the time the run started, including Sunday, midnight and the row filter',()=>{
 const run=(id,at,data)=>({id,start:{sid:'s1',at,data},steps:{}}),morning=Date.UTC(2027,0,4,2);
 assert.deepEqual(replay(NIGHT,[run('night',morning-3600000),run('morning',morning),run('sun',morning-86400000)]).at.a1,{yes:2,no:1,of:3});
 const rows={...QUOTES,steps:[branch('a1',{eq:['start.data.Status','open']},[send('a2')])]};
 const r=replay(rows,[run('old',morning,{Status:'open',Sent:'31/12/2026'}),run('new',morning,{Status:'open',Sent:'03/01/2027'}),run('bad',morning,{Status:'open',Sent:'unknown'})]);
 assert.deepEqual(r.at.a1,{yes:1,no:0,of:1});assert.equal(r.unknown,1);
 assert.equal(replay(examples[7],[run('unset',morning)]).unknown,1)});
test('replay follows just the new branch, uses saved answers, and counts each unknown run once',()=>{
 const f=checked(flow('Replay',[
  branch('a1',{has:['start.text','quote']},[stop('a2','a quote')]),
  look('a3','ink','list_orders','orders'),branch('a4',{empty:'orders'},[send('a5')]),branch('a6',{eq:['orders.count',1]},[send('a7')])]));
 const runs=[{id:'stop',start:{text:'a quote'},steps:{a1:{out:{took:'else'}}}},{id:'no list',start:{text:'hi'},steps:{}},
  {id:'empty list',start:{text:'hi'},steps:{a3:{state:'done',out:{orders:[]}}}}];
 const before=structuredClone(runs),r=replay(f,runs);
 assert.deepEqual(r.at,{a1:{yes:1,no:2,of:3},a4:{yes:1,no:0,of:1},a6:{yes:0,no:1,of:1}});
 assert.equal(r.unknown,1);assert.deepEqual(r.moved,[{run:'stop',at:'a1',from:'else',to:'then'}]);assert.deepEqual(runs,before);
 const changed=editFlow(f,{op:'set',at:'a3',key:'reads.0.tool',value:'list_visitors'});
 assert.equal(replay(changed,runs,{from:f}).unknown,2)});
test('a repeated match stays quiet in a run and is still a match in replay',()=>{
 const run={id:'one',state:'silent',start:{sid:'s1'},steps:{a1:{state:'done',out:{site:{ok:false}}},a2:{state:'done',out:{took:'same'}}}};
 const r=sayRun(DOWN,run,{names});assert.equal(r.at.a2.text,'Still so, nothing sent');assert.equal(r.at.a3.off,true);assert.equal(r.tone,'quiet');
 assert.deepEqual(replay(DOWN,[run]),{at:{a2:{yes:1,no:0,of:1}},moved:[],unknown:0})});
test('a message the flow leaves alone is not silence: the picture says who answers, and a yes or no reads as a question',()=>{
 const f={v:1,name:'Prices',agent:'donna',starts:[{id:'s1',on:'event',event:'message.in',platform:'whatsapp'}],steps:[
  {id:'a1',do:'agent',job:'Does this ask for a price? Write a reply.',reads:['start.text'],gives:{asksPrice:{type:'yesno'},reply:{type:'text'}}},
  branch('a2',{eq:['a1.asksPrice',true]},[{id:'a3',do:'send',app:'reply',to:'{start.contact}',text:'{a1.reply}'}])]};
 const boxes=pictureOf(f,{names}).rows.flat();assert.ok(boxes.some(b=>/answers as always$/.test(b.text)),JSON.stringify(boxes.map(b=>b.text)));
 assert.equal(boxes.find(b=>b.id==='a2').text,'“asks price” is yes');
 const after={...f,steps:[{id:'a4',do:'send',app:'reply',to:'{start.contact}',text:'One moment'},...f.steps]};
 assert.ok(pictureOf(after,{names}).rows.flat().some(b=>b.text==='Nothing to do'),'after a reply nobody else answers')});
test('a run that had nothing to do never reads as if it wrote to somebody, and one that did its job before it ended is no quiet one',()=>{
 const say=(state,steps)=>sayRun(QUOTES,{state,start:{sid:'s1',at:Date.UTC(2027,0,4,2)},steps},{names});
 const none=say('done',{a2:{state:'done'}});assert.match(none.text,/nothing to do/i);assert.equal(none.tone,'quiet');
 const went=say('done',{a1:{state:'sent'},a2:{state:'done'},a3:{state:'sent'}});assert.equal(went.text,'Sent on WhatsApp, no AI used');assert.equal(went.tone,'ok');
 assert.equal(say('silent',{a1:{state:'sent'},a2:{state:'done'}}).tone,'ok')});
test('a check says which value decided, also an empty one',()=>{
 const f=checked(flow('Ready',[{id:'a1',do:'if',test:{eq:['start.data.Status','Ready']},then:[send('a2','Hi')],else:[]}],[{on:'rows',app:'google',tool:'google_sheets',args:{action:'read',spreadsheet:'1',range:'Orders!A:C'},key:'Order'}]));
 const at=(Status,took)=>sayRun(f,{state:'done',start:{sid:f.starts[0].id,data:{Status}},steps:{a1:{state:'done',out:{took}}}},{names}).at.a1.text;
 assert.equal(at('Packing','else'),'“Packing”, so no');assert.equal(at('Ready','then'),'“Ready”, so yes');assert.equal(at('','else'),'Empty, so no')});
test('an uncertain delivery never suggests an immediate retry and a test never claims it sent',()=>{
 const fix=sayFault(new FlowFault('raw',{app:'mail',reason:'timeout',safe:false}),{names});
 assert.notEqual(fix.button.act,'again');assert.match(fix.todo,/arrived/);
 const r=sayRun(QUOTES,{dry:true,state:'done',start:{sid:'s1'},steps:{a1:{state:'would'},a2:{state:'done'},a3:{state:'would'}}},{names});
 assert.match(r.text,/nothing sent/);assert.match(r.at.a3.text,/nothing sent/);
 const waiting=sayRun(QUOTES,{state:'waiting',start:{sid:'s1'},steps:{a1:{state:'sent'},a2:{state:'waiting',until:Date.UTC(2027,0,4,2)}}},{names});
 assert.equal(waiting.at.a2.text,'Waiting until 09:00');assert.equal(waiting.at.a3.off,true)});
test('the column, either hour, a list, a value to show and a wait can all be open questions',()=>{
 const date={todo:'Which column?'},place={todo:'Where?'},when={todo:'What time?'};
 const f=checked(flow('Open questions',[
  branch('a1',{hours:['22:00',when]},[{id:'a2',do:'wait',minutes:{todo:'How long?'}}]),
  branch('a3',{empty:date},[send('a4')]),
  branch('a5',{eq:[date,'sent']},[send('a6')]),
  branch('a7',{found:[date,place]},[{id:'a8',do:'ask',question:'Send?',show:date},send('a9')])
 ],[{...list,at:'08:00',where:{older:[date,3]}}]));
 const s=say(f);paths(f,s);graph(f,picture(f));assert.doesNotMatch(print(s),/\[object/);
 assert.equal(taps(s.starts[0]).find(p=>p.gap).key,'where.older.0');
 assert.equal(replay(f,[{id:'one',start:{sid:'s1'}}]).unknown,1)});
test('a saved key that leaves for an address is named in the line itself, in a look, a send and next to other apps',()=>{
 const url='https://api.shop.example/orders',flow={v:1,agent:'donna',name:'X',starts:[{id:'s1',on:'time',at:['08:00']}],steps:[
  {id:'a1',do:'look',reads:[{app:'web',tool:'get',args:{url,key:'SHOP_KEY'},as:'one'},{app:'web',tool:'get',args:{url:'https://open.example'},as:'two'}]},
  {id:'a2',do:'look',reads:[{app:'web',tool:'get',args:{url,key:'SHOP_KEY'},as:'three'},{app:'notion',tool:'search',args:{query:'x'},as:'four'}]},
  {id:'a3',do:'send',app:'web',tool:'post',args:{url:'https://other.example/in',key:'OTHER_KEY',json:{a:1}}}]};
 const line=id=>sayFlow(flow,{names:{}}).lines.find(l=>l.id===id).parts.map(p=>p.t??p.text).join('');
 assert.equal(line('a1'),'Look at api.shop.example with your key SHOP_KEY and open.example');
 assert.match(line('a2'),/api\.shop\.example with your key SHOP_KEY and /);
 assert.equal(line('a3'),'Send it to other.example with your key OTHER_KEY')});
test('a message shows in brackets what gets filled in, a value on its own is just named',()=>{
 const f=checkFlow({v:1,agent:'donna',name:'Ready',starts:[{id:'s1',on:'rows',app:'google',tool:'google_sheets',args:{action:'read',spreadsheet:'s',range:'Orders!A:E'},key:'Order',every:5,map:{contact:'Phone',name:'Customer'}}],steps:[
  {id:'a1',do:'send',app:'whatsapp',to:'{start.contact}',text:'Hi {start.name}, your order {start.data.Order} is ready.'},{id:'a2',do:'send',app:'slack',to:'#orders',text:'{start.name}'}]}).flow;
 const sub=sayFlow(f,{}).lines.map(l=>(l.sub||[]).map(p=>p.text??p.t).join(''));
 assert.deepEqual(sub,['Hi [name], your order [Order] is ready.','the name'])});

test('Google steps, a Gmail search and the channel of a message read like a person says them',()=>{
 const names={app:x=>({google:'Google Sheets',whatsapp:'WhatsApp',notion:'Notion'}[x]||x),agent:()=>'Donna'},f=p=>(p||[]).map(x=>x.t??x.text).join('');
 const line=s=>{const c=checkFlow({v:1,agent:'donna',name:'x',starts:[{id:'s1',on:'event',event:'message.in'}],steps:[{id:'a1',...s},...s.do!=='send'?[{id:'a9',do:'send',app:'slack',to:'me',text:'x'}]:[]]});assert.deepEqual(c.errors,[]);const l=sayFlow(c.flow,{names}).lines[0];return f(l.parts)+(l.sub?.length?' | '+f(l.sub):'')};
 const g=(tool,args)=>line({do:'send',app:'google',tool,args}),look=(tool,args)=>line({do:'look',reads:[{app:'google',tool,args,as:'x'}]});
 assert.equal(look('google_gmail',{action:'read',id:'1'}),'Look up the email in Gmail');
 assert.equal(look('google_gmail',{action:'search',query:'from:shop@example.com has:attachment newer_than:7d invoice'}),'Look up emails in Gmail | Only from shop@example.com, with an attachment, of the last 7 days, with “invoice”');
 assert.equal(look('google_gmail',{action:'search',query:'{invoice faktur} -from:me'.replace(/[{}]/g,'')}),'Look up emails in Gmail | Search for invoice faktur -from:me','unusual searches stay as written');
 assert.equal(g('google_drive',{action:'upload',name:'May',content:'x',folder:{todo:'Which?'}}).split(' | ')[0],'Save a file to which folder? in Google Drive');
 assert.equal(g('google_gmail',{action:'draft',to:'rob@example.com',subject:'Hi',body:'x'}).split(' | ')[0],'Write an email draft to rob@example.com in Gmail','a draft is not sent');
 assert.equal(g('google_gmail',{action:'send',to:'rob@example.com',subject:'Hi',body:'x'}).split(' | ')[0],'Email rob@example.com via Gmail');
 assert.equal(line({do:'send',app:'notion',tool:'create_page',args:{parent:{todo:'Which?'},title:'x'}}).split(' | ')[0],'Create a page under which page? in Notion');
 assert.equal(line({do:'send',app:{todo:'Where?'},to:'me',text:'x'}),'Tell you where? | x');
 assert.equal(line({do:'send',app:'reply',text:'We open at nine'}),'Reply to the contact where they wrote | We open at nine');
 assert.equal(line({do:'if',test:{eq:['start.data.platform','whatsapp']},then:[{id:'a2',do:'stop',why:'x'}]}),'If it came in on WhatsApp, stop: x')});

test('a flow that was written again with other numbers shows only what is really new',()=>{
 const names={app:x=>x,agent:()=>'Donna'},mk=steps=>{const c=checkFlow({v:1,agent:'donna',name:'x',starts:[{id:'s1',on:'event',event:'message.in',platform:'whatsapp'}],steps});assert.deepEqual(c.errors,[]);return c.flow};
 const write=id=>({id,do:'agent',job:'Write a reply',reads:['start.text'],gives:{reply:{type:'text'}}}),ask=(id,from)=>({id,do:'ask',question:'Send it?',show:from+'.reply',edit:true}),send=(id,from)=>({id,do:'send',app:'whatsapp',to:'{start.contact}',text:'{'+from+'.text}'});
 const before=mk([write('a1'),ask('a2','a1'),send('a3','a2')]);
 const after=mk([{id:'a1',do:'if',test:{empty:'start.name'},then:[{id:'a2',do:'stop',why:'no name'}]},write('a3'),ask('a4','a3'),send('a5','a4'),{id:'a6',do:'send',app:'slack',to:'#sales',text:'{start.name} got a reply'}]);
 assert.deepEqual(changesOf(before,after,{names}).map(x=>x.at+' '+x.kind),['a1 added','a2 added','a6 added']);
 assert.deepEqual([...sameSteps(before,after,{names})],[['flow','flow'],['s1','s1'],['a3','a1'],['a4','a2'],['a5','a3']]);
 // the same number for something else is new, and what it was is gone
 const other=mk([write('a1'),{id:'a2',do:'if',test:{has:['a1.reply','price']},then:[ask('a4','a1'),send('a3','a4')]}]);
 assert.deepEqual(changesOf(before,other,{names}).map(x=>x.at+' '+x.kind),['a2 added','a4 moved','a3 moved']);
 // a changed word stays a changed word, and another value from another step is a change
 const word=mk([write('a1'),{...ask('a2','a1'),question:'Is this fine?'},send('a3','a2')]);assert.deepEqual(changesOf(before,word,{names}).map(x=>x.at+' '+x.kind),['a2 changed'])});
