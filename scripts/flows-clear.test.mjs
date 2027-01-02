// node --test scripts/flows-clear.test.mjs
// What the last tester of 2 Jan 2027 could not tell: which file a row goes to, whether the whole email with its headers lands in the cell, when it looks
// again, who answers when the flow stops, and what it costs. Gmail and Sheets are Google's own tools here, on a fake Google.
import test from 'node:test';import assert from 'node:assert/strict';
import {writeFile,mkdir,symlink} from 'node:fs/promises';import path from 'node:path';
import {createGoogleTools} from '../app/google-tools.mjs';import {checkFlow} from '../app/flows-shape.mjs';import {toolFaults} from '../app/flows-tools.mjs';import {startFaults,startGives,KINDS} from '../app/flows-values.mjs';import {exampleStart} from '../app/flows-example.mjs';
import {sayFlow,sayRun,changesOf,fullPlace} from '../app/flows-words.mjs';import {pictureOf} from '../app/flows-picture.mjs';import {createFlowFiles} from '../app/flows-files.mjs';
import {app,called,a,cfg,until,temp} from './fixtures/flows/app.mjs';

const MIN=60e3,T0=Date.parse('2027-01-02T10:00:00Z');
const say=x=>Array.isArray(x)?x.map(p=>p.t??p.text).join(''):x,lineOf=(f,id,names)=>{const v=sayFlow(f,{names}),l=[...v.starts,...v.lines].find(x=>x.id===id);return say(l.parts)+(l.sub?' / '+say(l.sub):'')};
const flowOf=(steps,starts)=>{const c=checkFlow({v:1,agent:a,name:'Mail',tz:'UTC',starts,steps});assert.deepEqual(c.errors,[]);return c.flow};
const gmail={app:'google',tool:'google_gmail'},inbox=[{id:'s1',on:'rows',...gmail,key:'id',every:5,args:{action:'search',query:'in:inbox'}}];
const read={id:'a1',do:'look',reads:[{...gmail,args:{action:'read',id:'{start.id}'},as:'mail'}]};
const row=(range,values,more={})=>({do:'send',app:'google',tool:'google_sheets',args:{action:'append',spreadsheet:'file1',range,values},...more});
const copyMail=(values,range='Sheet1!A:D')=>flowOf([read,row(range,[values],{id:'a2'})],inbox);
const chat=[{id:'s1',on:'event',event:'message.in',platform:'whatsapp'}];

// one mail and one file, as Google itself gives them
async function google(t,{title='Shop Mail',tab='Sheet1',body='Hold 4 blue plates & 2 white.\n\nCall after 5.'}={}){
 const clock={at:T0},now=()=>clock.at,home=await temp(t),rows=[],asked=[],state={out:false};
 await writeFile(path.join(home,'google_token.json'),JSON.stringify({token:'x',account:'team@example.com',expiry:'2030-01-01T00:00:00Z'}));
 const headers=[['From','Ika <ika@example.com>'],['To','team@example.com'],['Date','Sat, 2 Jan 2027'],['Subject','Plates']].map(([name,value])=>({name,value})),box=[];
 const tools=createGoogleTools({HERMES_HOME:home,homeOf:()=>home,now,fetchImpl:async(url,o={})=>{
  const u=new URL(url),json=x=>({ok:true,status:200,json:async()=>x,text:async()=>JSON.stringify(x)});
  if(u.hostname==='sheets.googleapis.com'){
   if(o.method==='POST'){rows.push(...JSON.parse(o.body).values);return json({updates:{updatedRange:tab+'!A2:D2'}})}
   asked.push(u.searchParams.get('fields'));if(state.out)return {ok:false,status:500,json:async()=>({error:{message:'down'}}),text:async()=>'down'};
   return json({properties:{title},sheets:[{properties:{sheetId:0,title:tab,index:0,gridProperties:{rowCount:9,columnCount:4}}}]})}
  const id=u.pathname.split('/').pop();
  if(id==='messages')return json({messages:box.filter(m=>m.at<=now()).map(m=>({id:m.id}))});
  return json({id,threadId:'t1',snippet:'Hold 4',payload:{mimeType:'text/plain',headers,body:{data:Buffer.from(body).toString('base64url')}}})}});
 const call=async(x,q)=>{if(q.server!=='google')return called('ok');const r=await tools.call(x,q.tool,q.arguments,{full:true});return {status:200,json:{ok:!r.isError,...r}}};
 const R=await app(t,true,{now,googleTools:tools,agentOps:{tools:{call}},
  connections:{list:async()=>[{kind:'google',id:'google',status:'connected',users:[{id:a,level:'owner',signed:true}]}]}});
 return {...R,R,clock,rows,asked,state,box,tick:async n=>{clock.at+=n*MIN;await R.F.tick();await new Promise(r=>setTimeout(r,20))}}}

test('an email that is copied lands in its cells without the lines above it, and the whole email is still there for who wants it',async t=>{
 for(const [values,want] of [[['{mail.from}','{mail.subject}','{mail.text}','New'],['Ika <ika@example.com>','Plates','Hold 4 blue plates & 2 white.\n\nCall after 5.','New']],[['{mail}'],null]]){
  const G=await google(t),id=await G.R.on(copyMail(values));await G.tick(0);G.box.push({id:'m1',at:G.clock.at+MIN});await G.tick(6);await until(()=>G.rows.length);
  if(want)assert.deepEqual(G.rows,[want]);else assert.match(G.rows[0][0],/^From: Ika[\s\S]*Subject: Plates[\s\S]*Call after 5\.$/);
  assert.equal((await G.R.go(id)).state.tone,'ok')}});

test('a part of an email that does not exist is refused before anybody can turn it on',async()=>{
 const faults=values=>toolFaults(a,copyMail(values),{toolsOf:async()=>[],readOnly:()=>true});
 for(const bad of [['{mail.body}'],['{mail.sender}','{mail.text}'],['{mail}','{mail.from}']]){const [f]=await faults(bad);assert.equal(f?.title,'This part of an email does not exist',bad.join());assert.match(f.text,/mail\.text is the whole message/)}
 for(const good of [['{mail}'],['{mail.from}','{mail.to}','{mail.cc}','{mail.date}','{mail.subject}','{mail.attachments}','{mail.text}']])assert.deepEqual(await faults(good),[])});

test('an email is said in words: the sender, the subject, the text of the email',()=>{
 assert.match(lineOf(copyMail(['{mail.from}','{mail.subject}','{mail.text}','New']),'a2'),/\/ sender, subject, text of the email, New$/)});

test('a sheet that is called Sheet1 in any language is said by the name of its file, and both names stand where somebody says yes',async t=>{
 const names={file:id=>id==='file1'?'Shop Mail':''};
 for(const tab of ['Sheet1','Blad1','Tabelle1','Feuille 1','シート1'])assert.match(lineOf(copyMail(['New'],tab+'!A:D'),'a2',names),/^Add a row to Shop Mail in /,tab);
 assert.match(lineOf(copyMail(['New'],'A:D'),'a2',names),/^Add a row to Shop Mail in /);assert.match(lineOf(copyMail(['New'],'Orders!A:D'),'a2',names),/^Add a row to Orders in /);
 const at=range=>fullPlace(names,{spreadsheet:'file1',range});assert.deepEqual([at('Orders!A:D'),at('Sheet1!A:D'),at('A:D'),at("'Shop Mail'!A:D")],['Shop Mail, Orders','Shop Mail','Shop Mail','Shop Mail']);
 assert.equal(fullPlace({},{spreadsheet:'file1',range:'Orders!A:D'}),'Orders');
 // the name comes from Google once, and is kept
 const G=await google(t,{title:'Shop Mail 2027'}),id=await G.R.draft(copyMail(['New'])),view=await G.R.go(id);
 assert.match(say(view.lines.find(l=>l.id==='a2').parts),/Add a row to Shop Mail 2027 in/);const n=G.asked.length;await G.R.go(id);assert.equal(G.asked.length,n);
 // the older test of the tabs wants them asked first
 assert.ok(G.asked.every(x=>x.startsWith('sheets.properties')&&x.includes('properties.title')))});

test('Google that is slow or gone holds no page up: the old words stand, and it is not asked again on every look',async t=>{
 let n=0;const F=createFlowFiles({DATA:await temp(t),ask:()=>{n++;return new Promise(()=>{})}}),t0=Date.now();
 await F.learn(a,copyMail(['New']),40);assert.ok(Date.now()-t0<1000);assert.equal(F.name('file1'),'');await F.learn(a,copyMail(['New']),40);assert.equal(n,1);
 let at=0,m=0;const E=createFlowFiles({DATA:await temp(t),now:()=>at+1e9,ask:async()=>{m++;return ''}});for(const x of [0,MIN,11*MIN]){at=x;await E.learn(a,copyMail(['New']))}assert.equal(m,2);
 // an id that is filled in while it runs is not a file anybody can look up
 const open=copyMail(['New']);open.steps[1].args.spreadsheet='{mail.subject}';await E.learn(a,open);assert.equal(m,2)});

test('a flow that is on says when it looks again',async t=>{
 const G=await google(t),id=await G.R.draft(copyMail(['New']));assert.match((await G.R.go(id)).state.text,/It looks every 5 minutes/);
 await G.R.go(id,'/save',{});await G.R.go(id,'/on',{on:true});await G.tick(0);assert.match((await G.R.go(id)).state.text,/^It looks again at 10:05, and emails already there are left alone/)});

test('who answers when it stops is said the same way everywhere, and never that it is left',()=>{
 const f=flowOf([{id:'a1',do:'if',test:{has:['start.text','price']},then:[{id:'a2',do:'ask',question:'Send this?'},{id:'a3',do:'send',app:'reply',text:'Yes'}],else:[{id:'a4',do:'stop',why:'not about a price'}]}],chat),names={agent:()=>'Donna'};
 const words=JSON.stringify([sayFlow(f,{names}),pictureOf(f,{names})]);assert.match(words,/Donna answers/);assert.doesNotMatch(words,/leave it|left to/i);
 const run=sayRun(f,{state:'silent',why:'not about a price',steps:{a1:{state:'done',took:'else'},a4:{state:'done'}}},{names});assert.doesNotMatch(JSON.stringify(run),/left to|leave it/i);
 const g=structuredClone(f);g.steps[0].then[0].edit='x';assert.doesNotMatch(JSON.stringify(changesOf(f,g,{names})),/"edit"/)});

test('the apps a flow needs are counted in whole sentences',async t=>{
 const off=(...ids)=>({connections:{list:async()=>ids.map(id=>({kind:'mcp',id,status:'signin',users:[{id:a,level:'owner',signed:false}]}))}});
 const use=x=>({do:'send',app:x,tool:x+'_create',args:{text:'Hi'}}),two=[{id:'a1',...use('notion')},{id:'a2',...use('airtable')}];
 const text=async(steps,...ids)=>{const R=await app(t,false,off(...ids));return (await R.go(await R.draft(flowOf(steps,chat)))).needText};
 assert.equal(await text([{id:'a1',do:'send',app:'notion',tool:'notion_create',args:{text:'Hi'}}],'notion'),'2 apps need you');
 assert.match(await text(two,'notion','airtable'),/^\d apps need you$/)});

const picture=(v='picture',op='eq')=>flowOf([{id:'a1',do:'if',test:{[op]:['start.data.kind',v]},then:[{id:'a2',do:'send',app:'telegram',to:'me',text:'{start.name}: {start.text}'}],else:[]}],chat);
test('a flow can wait for a picture, a voice message or a file, and a kind that does not exist is refused',async()=>{
 const faults=f=>startFaults(f,{givesOf:async s=>startGives(s)});
 for(const k of Object.keys(KINDS))assert.deepEqual(await faults(picture(k)),[]);assert.deepEqual(await faults(picture(['picture','video'],'has')),[]);
 for(const [v,op] of [['image'],['photo'],[['picture','photo'],'has']]){const [x]=await faults(picture(v,op));assert.equal(x?.title,'This kind of message does not exist');assert.match(x.text,/one of: text, picture, voice/)}
 assert.match(lineOf(picture(),'a1'),/^If the message is a picture/);assert.match(lineOf(picture(['picture','video'],'has'),'a1'),/is a picture or a video/);
 // a service that calls an address may have a "kind" of its own
 const own=flowOf([{id:'a1',do:'if',test:{eq:['start.data.kind','photo']},then:[{id:'a2',do:'send',app:'telegram',to:'me',text:'Hi'}],else:[]}],[{id:'s1',on:'webhook',app:'typeform',map:{id:'id'}}]);assert.deepEqual(await faults(own),[]);
 assert.equal(exampleStart(picture(),chat[0]).data.kind,'picture','a try-out shows what happens with one')});

test('a picture without words says that it is one, also when words come after it, and an engine that does not say counts as words',async t=>{
 const R=await app(t),wrote=(id,x)=>R.F.message(a,{platform:'whatsapp',id,chat:'1',contact:'+62 800',name:'Sari',text:'',...x}),told=()=>R.sent.map(x=>x[3]);
 const id=await R.on({...picture(),id:undefined});await wrote('m1',{kind:'picture'});await until(()=>R.sent.length);assert.deepEqual(told(),['Sari: [picture]']);
 await wrote('m2',{text:'Hello',chat:'2'});await wrote('m3',{kind:'../x',text:'Hello',chat:'3'});await wrote('m4',{kind:'voice',chat:'4'});await until(async()=>(await R.go(id)).last.length===4);assert.equal(R.sent.length,1);
 const G=await app(t),f={...picture(),group:{waitSec:1}};await G.on(f);
 for(const [i,x] of [{kind:'picture'},{text:'My payment',kind:'text'}].entries())await G.F.message(a,{platform:'whatsapp',id:'g'+i,chat:'1',contact:'+62 800',name:'Sari',text:'',...x});
 const run=await until(async()=>(await G.store.openRuns())[0]);assert.equal(run.start.data.kind,'picture');assert.equal(run.start.text,'[picture]\nMy payment')});

test('a sheet that is still open is asked for in its own place',()=>{
 const open=flowOf([{...row('Sheet1!A:C',['New']),id:'a1'}],chat),f=structuredClone(open);f.steps[0].args.spreadsheet={todo:'Which sheet?',options:['Orders']};
 const part=sayFlow(f).lines.find(l=>l.id==='a1').parts.find(p=>p.key==='args.spreadsheet');assert.equal(part?.text,'which sheet?');assert.equal(part.gap,true);assert.doesNotMatch(lineOf(f,'a1'),/Sheet1/)});

test('Gmail is searched, whatever a model calls it',()=>{
 const tell={id:'a2',do:'send',app:'telegram',to:'me',text:'New'},f=flowOf([tell],[{...inbox[0],args:{action:'list',query:'in:inbox'}}]);assert.equal(f.starts[0].args.action,'search');
 assert.equal(flowOf([{id:'a1',do:'look',reads:[{app:'google',tool:'google_calendar',args:{action:'list'},as:'days'}]},tell],chat).steps[0].reads[0].args.action,'list')});

test('"tell me" goes where this agent reaches its owner, and is only asked when there is no such place',async t=>{
 const help=async over=>{const R=await app(t,true,over);return (await R.F.say.call(a,{action:'help'},{chat:'c1',by:'Donna'})).text};
 const on=(...l)=>({channelList:async()=>l.map(platform=>({platform,state:'connected'}))});
 assert.match(await help(on('whatsapp','telegram')),/without a channel is \\"app\\":\\"telegram\\"/);
 for(const over of [on('whatsapp'),{}])assert.doesNotMatch(await help(over),/without a channel is/)});

test('a question that does not show what goes out says it itself, and one that shows it does not say it twice',async t=>{
 const ask=(more={})=>({id:'a1',do:'ask',question:'Is the money in?',...more}),wrote=(R,id)=>R.F.turn(a,{platform:'whatsapp',id,chat:id,contact:'+62 800',name:'Sari',text:'my proof',kind:'picture'});
 const open=async(steps,id)=>{const R=await app(t),f=await R.on({...flowOf(steps,chat),id:undefined});const who=wrote(R,id);await until(async()=>(await R.go(f)).asks.length);assert.equal(await who,'flow');return (await R.go(f)).asks[0]};
 const one=await open([ask(),{id:'a2',do:'send',app:'reply',text:'Thank you {start.name}, we are packing it now.'},row('Paid!A:B',['{start.name}','yes'],{id:'a3'})],'m1');
 assert.deepEqual(one.goes,[{line:'Reply to the contact where they wrote',text:'Thank you Sari, we are packing it now.'},{line:'Add a row to Paid in Google Sheets',text:'name, yes'}]);
 const shown=await open([ask({show:'start.text',edit:true}),{id:'a2',do:'send',app:'reply',text:'{a1.text}'}],'m2');assert.equal(shown.goes,undefined);assert.equal(shown.text,'my proof')});

test('who is asked about a picture sees it, nobody else does, and nothing but a picture of this message comes out of the box',async t=>{
 const home=await temp(t),dir=path.join(home,'cache','images'),pic='img_0123456789ab.png',gone='img_ba9876543210.jpg',way='img_00000000aaaa.png',level={owner:'owner',hanna:'chat',budi:'chat'};
 await mkdir(dir,{recursive:true});await writeFile(path.join(dir,pic),'PICTURE');await writeFile(path.join(home,'secret.png'),'no');await symlink(path.join(home,'secret.png'),path.join(dir,way));
 const R=await app(t,true,{users:{load:async()=>{},can:()=>true,canOn:()=>true,byId:id=>({id}),mayUse:()=>true,level:u=>level[u?.id]||'',readable:()=>({rest:true,not:[]}),agentOwner:()=>'owner',people:()=>[]},
  send:(r,status,body,headers)=>Object.assign(r,{status,body,headers}),wireOptions:{homeOf:()=>home,exists:async()=>true,config:async()=>cfg,schemas:async()=>[]}});
 const f=flowOf([{id:'a1',do:'ask',question:'Is the money in?'},{id:'a2',do:'send',app:'reply',text:'Thank you.'}],chat),id=await R.draft({...f,id:undefined});
 await R.go(id,'/draft',{op:{op:'set',at:'flow',key:'approver.users',value:['owner','hanna']}});await R.go(id,'/save',{});await R.go(id,'/on',{on:true});
 const ask=async(i,x)=>{void R.F.turn(a,{platform:'whatsapp',id:'m'+i,chat:String(i),contact:'+62 800 '+i,name:'Sari',text:'',...x});return until(async()=>(await R.go(id)).asks.find(y=>y.from==='+62800'+i))};
 const see=async(url,who='owner')=>{const u=new URL(url,'https://app.example'),r={};await R.F.routes({method:'GET',headers:{}},r,u.pathname,u,{id:who});return r};
 const one=await ask('0000001',{kind:'picture',pics:[pic,gone,way,'../../secret.png','/etc/passwd',7],text:'paid'});
 assert.equal(one.said,'paid');assert.equal(one.sent,'Sent a picture, which is in WhatsApp');assert.equal(one.pics.length,3);
 for(const who of ['owner','hanna']){const r=await see(one.pics[0],who);assert.deepEqual([r.status,String(r.body),r.headers['content-type'],r.headers['x-content-type-options']],[200,'PICTURE','image/png','nosniff'],who)}
 for(const [url,who] of [[one.pics[0],'budi'],[one.pics[0],'nobody'],[one.pics[1]],[one.pics[2]],[one.pics[0]+'1'],[one.pics[0].replace(/n=.*/,'n=__proto__')]]){const r=await see(url,who);assert.ok([403,404].includes(r.status),url+' '+who);assert.ok(!Buffer.isBuffer(r.body))}
 // no copy, or no picture at all: it says what came and where it is
 const two=await ask('0000002',{kind:'picture'});assert.deepEqual([two.said,two.sent,two.pics],[undefined,'Sent a picture, which is in WhatsApp',undefined]);
 const three=await ask('0000003',{kind:'voice'});assert.equal(three.sent,'Sent a voice message, which is in WhatsApp');
 const four=await ask('0000004',{text:'[picture] is what I wrote'});assert.deepEqual([four.said,four.sent],['[picture] is what I wrote',undefined]);
 // the official WhatsApp line says it in its own words
 await R.F.event(a,{type:'message.in',data:{platform:'whatsapp',id:'k1',chat:'9',contact:'6280009',name:'Ika',text:'',kind:'image'}});
 assert.equal((await until(async()=>(await R.go(id)).asks.find(y=>y.name==='Ika'))).sent,'Sent a picture, which is in WhatsApp')});

test('a test can be tried with a picture or words, and with a no or another choice as your answer',async t=>{
 const R=await app(t),sends=r=>r.trial.sends.map(x=>x.text),f=flowOf([{id:'a1',do:'if',test:{eq:['start.data.kind','picture']},then:[{id:'a2',do:'ask',question:'Is the money in?'},{id:'a3',do:'send',app:'reply',text:'Thank you.'}],else:[{id:'a4',do:'send',app:'telegram',to:'me',text:'Only words'}]}],chat);
 const id=await R.draft({...f,id:undefined}),x=await R.go(id,'/example');assert.deepEqual([x.kinds,x.choices],[['[picture]'],['Yes','No']]);assert.ok(x.texts.includes('[picture]'));
 const go=b=>R.go(id,'/test',b);
 assert.deepEqual(sends(await go({text:'[picture] paid',choice:'Yes'})),['Thank you.']);assert.deepEqual(sends(await go({text:'[picture]'})),['Thank you.']);assert.deepEqual(sends(await go({text:'Hi'})),['Only words']);
 const no=await go({text:'[picture]',choice:'No'});assert.deepEqual(sends(no),[]);assert.match(no.state.text,/With a no nothing more happens/);assert.deepEqual([no.at.s1.text,no.at.a1.text,no.at.a2.text],['A picture','A picture, so yes','The test ended here, as if you said no']);assert.equal((await go({text:'[../x] x',choice:{a:1}})).trial.sends.length,1);
 const two=await R.draft({...flowOf([{id:'a1',do:'ask',question:'Where to?',options:['Blog','Email']},{id:'a2',do:'if',test:{eq:['a1.choice','Email']},then:[{id:'a3',do:'send',app:'telegram',to:'me',text:'Mailed'}],else:[{id:'a4',do:'send',app:'telegram',to:'me',text:'Posted'}]}],[{id:'s1',on:'hand'}]),id:undefined},'c2');
 assert.deepEqual((await R.go(two,'/example')).choices,['Blog','Email']);assert.deepEqual([sends(await R.go(two,'/test',{})),sends(await R.go(two,'/test',{choice:'Email'}))],[['Posted'],['Mailed']])});

test('a flow for each row says how many there are now, two open changes of one chat know each other, and a day says what was checked and what went out',async t=>{
 const list='Orders!A:C (4 rows):\n'+JSON.stringify([['No','Name','State'],['A1','Budi','Packing'],['A2','Wayan','Packing'],['A3','Ika','Sent']]);
 const R=await app(t,true,{agentOps:{tools:{call:async()=>called(list)}},connections:{list:async()=>[{kind:'google',id:'google',status:'connected',users:[{id:a,level:'owner',signed:true}]}]}});
 const rows={id:'s1',on:'rows',app:'google',tool:'google_sheets',args:{action:'read',spreadsheet:'f',range:'Orders!A:C'},key:'No',map:{name:'Name'},at:['08:00'],where:{eq:['start.data.State','Packing']}},tell={id:'a1',do:'send',app:'telegram',to:'me',text:'Pack for {start.name}'};
 const id=await R.draft({...flowOf([tell],[rows]),id:undefined}),r=await R.go(id,'/test',{});assert.equal(r.trial.of,2);assert.match(r.state.text,/2 rows fit now, and it runs once for each\. This is the first: .*Budi/);
 const plain={...tell,text:'Pack'},second=await R.draft({...flowOf([plain],[{id:'s1',on:'hand'}]),name:'Other',id:undefined}),other=await R.draft({...flowOf([plain],[{id:'s1',on:'hand'}]),id:undefined},'c9');
 assert.deepEqual((await R.go(id)).also,[{id:second,name:'Other',text:'not on yet'}]);assert.deepEqual((await R.go(other)).also,[]);
 await R.go(id,'/save',{});await R.go(id,'/on',{on:true});assert.deepEqual((await R.go(second)).also,[]);assert.ok((await R.go('')).flows.find(f=>f.id===id).next>Date.parse('2027-01-02T16:00:00Z'));assert.equal((await R.go('')).flows.find(f=>f.id===second).next,undefined);
 const W=await app(t),w=await W.on(flowOf([{id:'a1',do:'if',test:{has:['start.text',['price']]},then:[{...tell,id:'a2'}]}],chat));const write=(i,text)=>W.F.message(a,{platform:'whatsapp',id:'m'+i,chat:String(i),contact:'+62 800 '+i,name:'Sari',text}),name=async()=>(await W.go('')).flows[0].text;
 await write(1,'Hello');await until(async()=>/^Checked once today, nothing sent/.test(await name()));await write(2,'the price?');await write(3,'Thanks');await until(async()=>/^3 checked today, 1 sent/.test(await name()));assert.ok(w)});

test('a draft that was corrected in the chat shows what was understood, before it is ever turned on',async t=>{
 const clock={at:T0},R=await app(t,true,{now:()=>clock.at,wireOptions:{exists:async()=>true,config:async()=>cfg,schemas:async()=>[]}});
 const say=(action,o)=>R.F.say.call(a,{action,...o},{chat:'c1',by:'Donna'}).then(r=>{assert.equal(r.isError,false,r.text);return JSON.parse(r.text)});
 const page=text=>[{op:'set',at:'a1',key:'args.content',value:text}],of=async()=>{const v=await R.go(id);return {n:v.changes.length,said:v.said,diff:v.changes[0]?.diff}};
 const id=await R.draft(flowOf([{id:'a1',do:'send',app:'notion',tool:'create_page',args:{title:'Order',content:'[new] {start.name}, {start.contact}, {start.text}\nPack today'}}],chat));
 assert.deepEqual(await of(),{n:0,said:true,diff:undefined});
 // the agent puts its own work right at once: the person has not seen the first one
 clock.at+=5e3;await say('change',{id,ops:page('{start.name}, {start.contact}, {start.text}\nPack today')});assert.equal((await of()).n,0);
 clock.at+=MIN;await say('change',{id,ops:page('{start.name}, {start.text}\nPack today')});
 assert.deepEqual(await of(),{n:1,said:true,diff:[{key:'args',label:'Content',was:'[contact]',now:''}]});
 // one more at once belongs to the same answer, a later one starts again
 clock.at+=5e3;await say('change',{id,ops:page('{start.name}, {start.text}\nPack tomorrow')});assert.deepEqual((await of()).diff,[{key:'args',label:'Content',was:'[contact], Pack today',now:'Pack tomorrow'}]);
 clock.at+=MIN;await say('change',{id,ops:page('{start.name}, {start.text}\nPack now')});assert.deepEqual((await of()).diff,[{key:'args',label:'Content',was:'Pack tomorrow',now:'Pack now'}]);
 // your own change by hand needs no mark, and after Save a change is one that can be saved
 await R.go(id,'/draft',{base:0,op:{op:'set',at:'a1',key:'args.title',value:'Paid order'}});assert.equal((await of()).n,0);
 await R.go(id,'/save',{});clock.at+=MIN;await say('change',{id,ops:page('{start.name}')});const v=await R.go(id);assert.equal(v.said,undefined);assert.equal(v.changes.length,1)});
