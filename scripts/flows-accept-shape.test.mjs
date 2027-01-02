// The shape of a flow (app/flows-shape.mjs): what is allowed, what is refused and in which words, and the small functions every other part uses.
import test from 'node:test';import assert from 'node:assert/strict';
import {checkFlow,ready,dateOf,risksOf,showText,editFlow,valueOf,fillText,fillArgs,checkTest,needsOf,mostTokens,nextId,findStep,walk,same,FlowFault,agentsOf} from '../app/flows-shape.mjs';
import {FLOWS,LEADS,SKETCH,SHOP,RELEASE,ROWS,QUOTES,NIGHT} from './fixtures/flows/flows.mjs';
const copy=x=>JSON.parse(JSON.stringify(x));
const bad=(mut,re,base=LEADS)=>{const f=copy(base);mut(f);const r=checkFlow(f);assert.ok(r.errors.some(e=>re.test(e.text)),'wanted '+re+', got '+JSON.stringify(r.errors));assert.equal(ready(r),false);return r};

test('every example flow is allowed, and checking the clean copy again changes nothing',()=>{
 for(const f of FLOWS){const r=checkFlow(f);assert.deepEqual(r.errors,[],f.name);assert.deepEqual(r.gaps,[],f.name);assert.ok(ready(r));assert.deepEqual(checkFlow(r.flow).flow,r.flow,f.name);assert.deepEqual(checkFlow(r.flow).errors,[])}});
test('a draft with open questions is a draft: each gap says where it is and what to ask, and the flow is not ready',()=>{
 const r=checkFlow(SKETCH);assert.deepEqual(r.errors,[]);assert.equal(ready(r),false);
 assert.deepEqual(r.gaps.map(g=>[g.at,g.key]),[['a1','reads.0.args.spreadsheet'],['a3','test.gte.1'],['a4','to']]);
 assert.deepEqual(r.gaps[1].options,[{label:'60',value:60},{label:'70',value:70},{label:'80',value:80}]);
 let f=r.flow;for(const [g,v] of [[r.gaps[0],'sheet-leads'],[r.gaps[1],70],[r.gaps[2],'#sales']])f=editFlow(f,{op:'set',at:g.at,key:g.key,value:v});
 assert.ok(ready(checkFlow(f)),JSON.stringify(checkFlow(f)))});
test('what an agent wrote never decides where something goes',()=>{
 bad(f=>{f.steps[3].then[2].to='{a4.reply}'},/cannot come from what an agent wrote/);
 bad(f=>{f.steps[3].then[2].to='{a7.text}'},/cannot come from what an agent wrote/);
 bad(f=>{f.steps[3].else[0].args.range='{a4.reply}'},/cannot come from what an agent wrote/);
 bad(f=>{f.steps[3].else[0].args.meta={email:'{a4.reply}'}},/cannot come from what an agent wrote/);
 bad(f=>{f.steps[3].then[2].to='{start.text}'},/can come from start\.contact/);
 // through a script: what goes in told comes out told
 bad(f=>{f.steps.splice(3,0,{id:'a20',do:'script',run:'python3 x.py',with:{r:'{a4.reply}'},gives:{who:{type:'text'}}});f.steps[4].then[2].to='{a20.who}'},/cannot come from what an agent wrote/);
 const ok=copy(LEADS);ok.steps[3].then[2].to='{sheet.0.Phone number}';assert.deepEqual(checkFlow(ok).errors,[])});
test('a value is only there after the step that makes it, and only on its own side',()=>{
 bad(f=>{f.steps[1].test={gte:['a4.score',1]}},/not there yet|Nothing here is called/);
 bad(f=>{f.steps.push({id:'a30',do:'send',app:'slack',to:'#x',text:'{a7.text}'})},/only on one side/);
 bad(f=>{f.steps[3].then[0].text='{a4.total}'},/has no "total"\. It has: score, reply/);
 bad(f=>{f.steps[3].then[0].text='{constructor.name}'},/Nothing here is called/)});
test('unknown settings, kinds and too much are said in words',()=>{
 bad(f=>{f.steps[3].then[0].channel='#x'},/no setting "channel" here\. Allowed: id, do, app, to/);
 bad(f=>{f.steps[0].do='http'},/A step is one of: look, if/);bad(f=>{f.steps[2].job='Score {start.text}'},/fixed words/);
 bad(f=>{f.steps[3].then.push({id:'a3',do:'stop',why:'x'})},/Two steps are called "a3"/);
 bad(f=>{f.steps[1].then.push({id:'a40',do:'send',app:'slack',to:'#x',text:'y'})},/Nothing comes after a "stop"/);
 bad(f=>{for(let i=0;i<40;i++)f.steps.unshift({id:'a'+(100+i),do:'send',app:'slack',to:'#x',text:'y'})},/At most 40 steps/);
 bad(f=>{f.steps[1].run='/bin/sh -c x';},/command inside the agent/,SHOP);bad(f=>{f.steps[1].run='python3 ../../x.py'},/command inside the agent/,SHOP);
 bad(f=>{f.starts=[{id:'s1',on:'time',at:['25:00']}]},/Say the time as/);bad(f=>{f.tz='Mars/Base'},/not a time zone/);bad(f=>{f.steps=[f.steps[0]]},/does not do anything/);
 assert.ok(checkFlow(LEADS,{agents:['hanna']}).errors.some(e=>/cannot use the agent "donna"/.test(e.text)));assert.ok(checkFlow(LEADS,{events:['payment.paid']}).errors.some(e=>/no event "message.in"/.test(e.text)));
 for(const x of [null,1,'x',[],{},{steps:{}},{starts:[null],steps:[null,1,[],{do:'if',then:[{do:'if'}]}]}])assert.equal(ready(checkFlow(x)),false)});
test('values: only what the run holds, filled in once',()=>{
 const sc={start:{name:'Ayu {a4.score}',contact:'0812'},a4:{score:82},sheet:[{n:1},{n:2}]};
 assert.equal(fillText('{start.name}: {a4.score} ({sheet.count}) {nope.x}',sc).text,'Ayu {a4.score}: 82 (2) ');assert.deepEqual(fillText('{nope.x}',sc).missing,['nope.x']);
 assert.equal(valueOf('start.constructor',sc),undefined);assert.equal(valueOf('start.__proto__.x',sc),undefined);assert.equal(fillText('{"a":1} { x }',sc).text,'{"a":1} { x }');
 assert.deepEqual(fillArgs({v:[['{a4.score}','{start.name}!']],r:'{sheet}'},sc).value,{v:[[82,'Ayu {a4.score}!']],r:[{n:1},{n:2}]})});
test('checks: a missing number is a fault, one phone number written two ways is one person',()=>{
 assert.equal(checkTest({gte:['a.s',70]},{a:{s:'70'}}),true);assert.equal(checkTest({lt:['a.s',70]},{a:{s:70}}),false);
 assert.throws(()=>checkTest({gte:['a.s',70]},{a:{}}),e=>e instanceof FlowFault&&e.reason==='value'&&/not a number/.test(e.message));
 assert.ok(same('0812-3456-7890','+62 812 3456 7890'));assert.ok(!same('812','+62 812'));assert.ok(!same('',''));assert.ok(!same('2027-01-02 08','1999-01-02 08'));
 const sc={start:{contact:'+62 812 3456 7890',text:'I want the PRICE list'},sheet:[['Ayu','081234567890']]};
 assert.equal(checkTest({found:['start.contact','sheet']},sc),true);assert.equal(checkTest({not:{found:['start.contact','sheet']}},sc),false);assert.equal(checkTest({has:['start.text',['price','cost']]},sc),true);
 assert.equal(checkTest({and:[{empty:'start.name'},{eq:['start.contact','+62 812 3456 7890']}]},sc),true)});
test('needs and cost are read from the flow itself',()=>{
 const n=needsOf(checkFlow(LEADS).flow);assert.deepEqual(n.map(x=>x.app).sort(),['google','notion','slack','telegram','typeform','whatsapp']);assert.deepEqual(n.find(x=>x.app==='whatsapp').use,['start','send']);assert.deepEqual(n.find(x=>x.app==='google').use,['read','send']);
 assert.equal(mostTokens(checkFlow(LEADS).flow.steps),8000);assert.equal(mostTokens(SHOP.steps),0);assert.deepEqual(agentsOf(RELEASE),['default']);assert.equal([...walk(LEADS.steps)].length,9)});
test('one change at a time, on a copy, and never on what a flow is',()=>{
 const f=checkFlow(LEADS).flow,was=copy(f);let g=editFlow(f,{op:'set',at:'a5',key:'test.gte.1',value:80});assert.equal(findStep(g,'a5').test.gte[1],80);assert.deepEqual(f,was);
 g=editFlow(f,{op:'add',into:'a5.then',after:'a6',step:{do:'send',app:'email',to:'team@example.com',text:'x'}});assert.equal(g.steps[3].then[1].id,nextId(f));assert.ok(ready(checkFlow(g)));
 g=editFlow(f,{op:'move',at:'a6',into:'a5.else',after:'a9'});assert.deepEqual(g.steps[3].else.map(s=>s.id),['a9','a6']);g=editFlow(f,{op:'remove',at:'s3'});assert.equal(g.starts.length,2);
 for(const o of [{op:'set',at:'a5',key:'id',value:'x'},{op:'set',at:'a5',key:'__proto__.x',value:1},{op:'set',at:'flow',key:'steps',value:[]},{op:'move',at:'a5',into:'a5.then'},{op:'remove',at:'a99'},{op:'x'}])assert.throws(()=>editFlow(f,o),e=>e.status===400);assert.equal({}.x,undefined)});
test('times, days and ages in checks: judged by the moment of the start, in the time zone of the flow',()=>{
 const at=(h,d=4)=>({start:{at:Date.UTC(2027,0,d,h-7),data:{Sent:'31/12/2026',Bad:'soon'}}}),n=checkFlow(NIGHT).flow.steps[0].test;assert.deepEqual(n.or[0].hours,['18:00','09:00','Asia/Jakarta']);for(const [h,d,want] of [[8,4,true],[9,4,false],[17,4,false],[18,4,true],[23,4,true],[12,3,true]])assert.equal(checkTest(n,at(h,d)),want,h+':00 on '+d);
 assert.equal(checkTest({hours:['09:00','17:00','Asia/Jakarta']},at(12)),true);assert.equal(checkTest({older:['start.data.Sent',3]},at(12)),true);assert.equal(checkTest({older:['start.data.Sent',5]},at(12)),false);assert.equal(checkTest({newer:['start.data.Sent',5]},at(12)),true);assert.throws(()=>checkTest({older:['start.data.Bad',3]},at(12)),/not a date/);
 const D=Date.UTC(2027,0,31);for(const x of ['2027-01-31','31/01/2027','31.1.27','31-01-2027','31 Jan 2027','31 January 2027 10:00','2027-01-31 08:00'])assert.equal(dateOf(x),D,x);for(const x of ['31/02/2027','soon','','12',null])assert.equal(dateOf(x),null,String(x));assert.equal(dateOf('5 Mei 2027'),Date.UTC(2027,4,5));assert.equal(dateOf('17 Agustus 2027'),Date.UTC(2027,7,17));assert.equal(dateOf('1 Apr 2027'),Date.UTC(2027,3,1));assert.equal(dateOf('1 Mar 2027'),Date.UTC(2027,2,1));assert.equal(dateOf('9 Okt 2027'),Date.UTC(2027,9,9));assert.equal(dateOf('9 Des 2027'),Date.UTC(2027,11,9))});
test('a list at a time says which rows, a wait says how long',()=>{bad(f=>{delete f.starts[0].where},/Say which rows/,QUOTES);bad(f=>{f.starts[0].every=5},/Either "every"/,QUOTES);bad(f=>{f.starts[0].where={gt:['a1.x',1]}},/not there yet/,QUOTES);bad(f=>{f.steps[1]={id:'a2',do:'wait'}},/Say how long/,QUOTES);bad(f=>{f.steps[1]={id:'a2',do:'wait',days:2,until:'09:00'}},/not both/,QUOTES);bad(f=>{f.steps[1].days=90},/whole number from 1 to 60/,QUOTES);bad(f=>{f.steps[0].test={hours:['9','18:00']}},/from and to/,NIGHT)});
test('what the first models wrote and was meant well: a limit asked in words is a number, a closing time can be asked, an email answers by its own id',()=>{const f=copy(SKETCH);f.steps[2].test={gte:['a2.score',{todo:'From which score?',options:['60',{label:'70',value:'70'}]}]};assert.deepEqual(checkFlow(f).gaps.find(g=>g.at==='a3').options,[{label:'60',value:60},{label:'70',value:70}]);
 const n=copy(NIGHT);n.steps[0].test={hours:[{todo:'From what time are you closed?',options:['18:00','21:00']},'09:00']};let r=checkFlow(n);assert.deepEqual(r.errors,[]);assert.equal(r.gaps[0].key,'test.hours.0');assert.ok(ready(checkFlow(editFlow(r.flow,{op:'set',at:'a1',key:'test.hours.0',value:'21:00'}))));
 const g=copy(ROWS);g.steps[0].then[0]={id:'a2',do:'send',app:'google',tool:'google_gmail',args:{action:'label',messageId:'{start.id}',label:'Invoice'}};assert.deepEqual(checkFlow(g).errors,[]);const w=copy(NIGHT);w.starts=[{id:'s1',on:'time',every:5}];w.steps=[{id:'a1',do:'look',reads:[{app:'web',tool:'get',args:{url:'https://example.com'},as:'site'}]},{id:'a2',do:'if',test:{eq:['site.ok',false]},then:[{id:'a3',do:'send',app:'telegram',to:'me',text:'The website is down.'}]}];assert.ok(ready(checkFlow(w)),JSON.stringify(checkFlow(w).errors))});
test('what an agent wrote and nobody saw is a risk that is shown; what a person said yes to, a fixed text and the own team are not',()=>{for(const f of FLOWS)assert.deepEqual(risksOf(f),[],f.name);const dm={v:1,agent:'donna',name:'Answer DMs',starts:[{id:'s1',on:'event',event:'message.in',platform:'instagram'}],steps:[{id:'a1',do:'agent',job:'Write a reply.',reads:['start.text'],gives:{reply:{type:'text'}}},{id:'a2',do:'send',app:'instagram',to:'{start.contact}',text:'{a1.reply}'}]};assert.ok(ready(checkFlow(dm)));assert.deepEqual(risksOf(dm).map(x=>x.at),['a2']);const g=copy(dm);g.steps[1]={id:'a2',do:'send',app:'google',tool:'google_gmail',args:{action:'send',to:'{start.contact}',body:'{a1.reply}'}};assert.equal(risksOf(g).length,1);g.steps[1].args.to='team@example.com';assert.equal(risksOf(g).length,0);
 const t=copy(QUOTES);t.starts[0].where={older:[{todo:'Which column has the date?',options:[{label:'Sent',value:'start.data.Sent'}]},3]};const r=checkFlow(t);assert.deepEqual(r.errors,[]);assert.equal(r.gaps[0].key,'where.older.0');assert.ok(ready(checkFlow(editFlow(r.flow,{op:'set',at:'s1',key:'where.older.0',value:'start.data.Sent'}))))});
test('ask me first: the question comes right before the send, what the person agreed to is what goes out, and the risk is gone',()=>{const dm={v:1,agent:'donna',name:'Answer DMs',starts:[{id:'s1',on:'event',event:'message.in',platform:'instagram'}],steps:[{id:'a1',do:'agent',job:'Write a reply.',reads:['start.text'],gives:{subject:{type:'text'},reply:{type:'text'}}},{id:'a2',do:'send',app:'instagram',to:'{start.contact}',text:'Hi {start.name}. {a1.reply}'}]};
 const f=editFlow(dm,{op:'ask',at:'a2'}),c=checkFlow(f);assert.ok(ready(c),JSON.stringify(c.errors));assert.deepEqual(f.steps.map(s=>s.do),['agent','ask','send']);assert.deepEqual(f.steps[1],{id:'a3',do:'ask',question:'Send this reply?',show:'Hi {start.name}. {a1.reply}',edit:true},'all of it is seen, as it goes out');assert.equal(f.steps[2].text,'{a3.text}');assert.deepEqual(risksOf(c.flow),[]);
 const mail=copy(dm);mail.steps[1]={id:'a2',do:'send',app:'google',tool:'google_gmail',args:{action:'send',to:'{start.contact}',subject:'{a1.subject}',body:'{a1.reply}'}};const m=editFlow(mail,{op:'ask',at:'a2'});assert.ok(ready(checkFlow(m)),JSON.stringify(checkFlow(m).errors));assert.equal(m.steps[1].show,'a1');assert.equal(m.steps[1].edit,undefined);assert.equal(m.steps[2].args.body,'{a1.reply}');assert.deepEqual(risksOf(m),[]);assert.equal(showText({subject:'Hello',reply_text:'Hi Ayu',empty:''}),'Subject: Hello\nReply text: Hi Ayu');
 const late=copy(f);late.steps[2].text='{a1.reply}';assert.match(checkFlow(late).errors.map(e=>e.text).join(),/Send \{a3\.text\}/,'a whole text that was changed is the only one that may go out');
 const old=copy(f);old.steps[1].show='a1.reply';old.steps[2].text='{a1.reply}';assert.ok(ready(checkFlow(old)),'a changed text takes the place of the one it was made from');assert.equal(risksOf(old).length,0);
 const said=copy(f);said.steps[1].show='start.text';said.steps[2].text='{start.text}';assert.match(checkFlow(said).errors.map(e=>e.text).join(),/\{a3\.text\}/,'the words somebody wrote stay what they are');
 const deep=copy(LEADS);deep.steps[3].then[2].text='{a4.reply}';deep.steps[3].then.splice(1,1);const d=editFlow(deep,{op:'ask',at:'a8'});assert.deepEqual(d.steps[3].then.map(s=>s.do),['send','ask','send']);assert.ok(ready(checkFlow(d)));const side=copy(dm);side.steps=[side.steps[0],{id:'a5',do:'if',test:{empty:'start.text'},then:[{id:'a6',do:'ask',question:'Ok?',show:'a1.reply'}],else:[]},side.steps[1]];assert.equal(risksOf(side).length,1,'a yes on one side of a check is no yes for what comes after');
 assert.throws(()=>editFlow(dm,{op:'ask',at:'a1'}),/nothing to ask/);const plain=copy(dm);plain.steps[1].text='Thank you.';assert.throws(()=>editFlow(plain,{op:'ask',at:'a2'}),/Say in the chat/)});
