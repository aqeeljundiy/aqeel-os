// The protocol after a paid order (30 Nov 2026): the paid-orders tick (paid-labels.mjs) asks kirimdev.mjs paidProtocol at about +2, +10 and +30 min
// whether the member app has a protocol set since the payment, sends its PDF once, and tells the Orders topic ✅ or ✋. Real paid-labels, kirimdev,
// protocol-pdf and doc-links; fake Tripay, member app, Kirimdev API and Telegram. Run: node --test scripts/paid-protocol.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,writeFile,appendFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {createHmac} from 'node:crypto';
import {createPaidLabels} from '../app/paid-labels.mjs';
import {createKirimdev} from '../app/kirimdev.mjs';
import {createProtocolPdf} from '../app/protocol-pdf.mjs';
import {createDocLinks} from '../app/doc-links.mjs';

const A='cove-support',PHONE='628123456789',SECRET='whsec_test',MIN=60e3,PDF=Buffer.from('%PDF-1.4\n'+'x'.repeat(200));
const iso=ms=>new Date(ms).toISOString();
const sign=(raw,t)=>'t='+t+',v1='+createHmac('sha256',SECRET).update(t+'.'+raw).digest('hex');
const inbound=(from,text,conv='cnv_A')=>JSON.stringify({object:'whatsapp_business_account',entry:[{changes:[{field:'messages',value:{metadata:{phone_number_id:'111'},contacts:[{wa_id:from,profile:{name:'Nadia'}}],messages:[{from,id:'wamid.'+Math.random(),timestamp:String(Math.floor(Date.now()/1000)),type:'text',text:{body:text}}]}}]}],kirim:{conversation_id:conv}});
const personSent=(to,conv='cnv_A')=>{const id='msg_p'+Math.random();return JSON.stringify({id:id+':sent',type:'message.sent',data:{session:'111',direction:'outbound',from_me:true,message:{id,type:'text',body:'Halo kak, dari tim',to:'+'+to,status:'sent',source:'app'},conversation:{id:conv,status:'open'},contact:{phone_number:'+'+to},meta:{phone_number_id:'111'}}})};

async function make({mode='live',protocols=[],paid='PAID'}={}){
 const DATA=await mkdtemp(path.join(tmpdir(),'ppo-')),WORK=path.join(DATA,'work');await mkdir(WORK,{recursive:true});
 await writeFile(path.join(DATA,'kirimdev.json'),JSON.stringify({lines:{[A]:{phoneNumberId:'111',persona:'Rory',business:'Cove',mode,debounceSec:0,testers:[{who:'Ari',conversationId:'cnv_T'}],
  orders:{chatId:-200,threadId:5},protocolPdf:{baseUrl:'https://member.example.com',email:'staff@example.com',secret:'MEMBER_PW',caption:'Ini protokolnya, kak.'}}}}));
 await writeFile(path.join(DATA,'kirimdev-secrets.json'),JSON.stringify({[A]:{id:'wbs_1',secrets:[SECRET]}}));
 let t=Date.parse('2026-11-30T05:00:00Z');const now=()=>t,sent=[],posts=[],member={protocols,calls:0};
 const kfetch=async(url,o)=>{const p=url.replace('https://api.kirimdev.com/v1/','');if(o.method==='POST'&&p==='111/messages'){sent.push(JSON.parse(o.body));return {ok:true,json:async()=>({data:{id:'msg_'+sent.length,status:'queued'}})}}return {ok:false,status:404,json:async()=>({})}};
 const app=async(url,o)=>{const u=new URL(url),ok=j=>({ok:true,status:200,headers:{getSetCookie:()=>['sid=a; Path=/']},json:async()=>j,arrayBuffer:async()=>PDF});
  if(u.pathname==='/api/auth/verify-identity')return ok({ok:true});if(u.pathname==='/api/admin/customers')return ok([{id:7,phone:'0812-3456-789'}]);
  if(u.pathname==='/api/admin/customers/7'){member.calls++;return ok({displayName:'Nadia',protocols:member.protocols})}if(u.pathname==='/api/protocols/export-all.pdf')return ok(null);return {ok:false,status:404}};
 const k=createKirimdev({DATA,WORK,now,apiKey:async()=>'kdv_test',PUBLIC_URL:'https://ai.example',fetchImpl:kfetch,wait:async()=>{},log:()=>{},echoWait:0,setTimer:()=>0,clearTimer:()=>{},
  docLinks:createDocLinks({DATA,PUBLIC_URL:'https://ai.example',now}),protocolMake:createProtocolPdf({WORK,keyOf:async()=>'s3cret',fetchFn:app}),
  teamGroup:async()=>({chatId:-100,topics:{questions:3},mention:'@amri @mira'}),runAgent:async()=>'Halo kak',telegram:async(a,chat,thread,text)=>{posts.push([chat,thread,text]);return 4242}});
 const receive=(raw,ev)=>k.receive(A,{'x-kirim-signature':sign(raw,Math.floor(t/1000)),'x-kirim-event':ev},Buffer.from(raw));
 const paidLabels=()=>createPaidLabels({DATA,WORK,now,log:()=>{},keyOf:async()=>'k',fetchImpl:async()=>({ok:true,json:async()=>({success:true,data:{status:paid}})}),
  orders:async()=>({chatId:-200,threadId:5,persona:'Rory'}),post:async(a,o,text)=>{posts.push([o.chatId,o.threadId,text]);return 77},label:async()=>({set:true,changed:['+Customer']}),protocol:k.paidProtocol});
 await receive(inbound(PHONE,'sudah bayar kak'),'message.received');
 await appendFile(path.join(DATA,'payments.jsonl'),JSON.stringify({at:iso(t-MIN),agent:A,line:'1',conversation:'cnv_A',phone:PHONE,mode,run:'r1',kind:'qris',amounts:[1500000],total:1500000,products:['S-X'],refs:['T1'],orders:[],name:'Nadia',form:'Nama: Nadia',ok:true})+'\n');
 const P=paidLabels();await P.tick();   // the payment is confirmed now: order posted, protocol checks start
 const docs=()=>sent.filter(b=>b.type==='document'),told=re=>posts.filter(p=>p[0]===-200&&re.test(p[2]));
 return {k,P,paidLabels,member,sent,posts,docs,told,receive,paidAt:t,later:ms=>{t+=ms},at:ms=>iso(t+ms)}}
// the ticks of the next 40 minutes, one a minute, as the live box runs them
const minutes=async(s,n,P=s.P)=>{for(let i=0;i<n;i++){s.later(MIN);await P.tick()}};

test('a protocol already set at the first check goes out once, at about +2 min, and the Orders topic hears ✅; a restart sends nothing more',async()=>{
 const s=await make({protocols:[{name:'Example Item Month 1',status:'not_started',createdAt:new Date(Date.parse('2026-11-30T05:00:30Z')).toISOString()}]});
 assert.equal(s.told(/PAID ORDER/).length,1);assert.equal(s.docs().length,0,'not before the first check');
 await minutes(s,1);assert.equal(s.docs().length,0,'+1 min: not yet');
 await minutes(s,1);assert.equal(s.docs().length,1,'+2 min: sent');
 const d=s.docs()[0];assert.equal(d.to,PHONE);assert.equal(d.document.filename,'Nadia - Example Item Month 1.pdf');assert.equal(d.document.caption,'Ini protokolnya, kak.');assert.match(d.document.link,/^https:\/\/ai\.example\/doc\//);
 assert.equal(s.told(/^✅ Protocol sent to …6789 by Rory after the paid order: Nadia - Example Item Month 1\.pdf$/).length,1);
 const calls=s.member.calls;await minutes(s,40);assert.equal(s.docs().length,1,'once');assert.equal(s.member.calls,calls,'no more checks after it went');
 const P2=s.paidLabels();await minutes(s,5,P2);assert.equal(s.docs().length,1,'a restart sends nothing more');assert.equal(s.told(/✋/).length,0)});

test('last month\'s active protocol does not count; one set at +10 min goes out then, also across a restart between the checks',async()=>{
 const old={name:'Example Item Month 1',status:'active',createdAt:'2026-10-30T05:00:00.000Z'};
 const s=await make({protocols:[old]});
 await minutes(s,2);assert.equal(s.member.calls,1,'+2 min: asked');assert.equal(s.docs().length,0,'an older protocol is not this order\'s');assert.equal(s.told(/Protocol|protocol/).length,0,'nothing said while waiting');
 s.member.protocols=[old,{name:'Example Item Month 2',status:'not_started',createdAt:s.at(0)}];
 const P2=s.paidLabels();   // aqeelOS restarted: the schedule is read back from paid-labels.json
 await minutes(s,7,P2);assert.equal(s.docs().length,0,'+9 min: not asked again yet');assert.equal(s.member.calls,1);
 await minutes(s,1,P2);assert.equal(s.docs().length,1,'+10 min: sent');assert.equal(s.told(/^✅ Protocol sent to …6789/).length,1);
 await minutes(s,30,P2);assert.equal(s.docs().length,1,'once');assert.equal(s.told(/✋/).length,0)});

test('no protocol by +30 min: no send, one ✋ in the Orders topic with the handoff mentions and the reply that sends it, then nothing more',async()=>{
 const s=await make();
 await minutes(s,29);assert.equal(s.member.calls,2,'asked at +2 and +10');assert.equal(s.told(/✋/).length,0);
 await minutes(s,1);assert.equal(s.member.calls,3,'and at +30');assert.equal(s.docs().length,0);
 const h=s.told(/✋/);assert.equal(h.length,1);assert.deepEqual(h[0].slice(0,2),[-200,5],'in the Orders topic');
 assert.match(h[0][2],/^✋ No protocol yet for …6789 \(The member has no protocol set yet\.\) – set it in the member app, then reply "protokol 6789"\.\n@amri @mira$/);
 await minutes(s,60);assert.equal(s.told(/✋/).length,1,'once');assert.equal(s.member.calls,3,'then it stops')});

test('Draft never sends: one ✋ at the first check, without asking the member app; a stranger on a Test line neither',async()=>{
 for(const [mode,why] of [['draft',/this line is in Draft, so the team sends the protocol itself/],['test',/this line is in Test, so it only answers its testers/]]){
  const s=await make({mode,protocols:[{name:'P',status:'not_started',createdAt:'2026-11-30T05:00:30.000Z'}]});
  await minutes(s,40);assert.equal(s.docs().length,0,mode+': nothing sent');assert.equal(s.member.calls,0,mode+': the member app is not asked');
  const h=s.told(/✋/);assert.equal(h.length,1,mode);assert.match(h[0][2],why);assert.match(h[0][2],/@amri @mira$/)}});

test('a person who wrote to the customer after the payment gets the protocol left to them: no send, one ✋',async()=>{
 const s=await make({protocols:[{name:'P',status:'not_started',createdAt:'2026-11-30T05:00:30.000Z'}]});
 s.later(MIN);await s.receive(personSent(PHONE),'message.sent');
 await minutes(s,40);assert.equal(s.docs().length,0);const h=s.told(/✋/);assert.equal(h.length,1);assert.match(h[0][2],/a person wrote to the customer after the payment/)});

test('a line without protocolPdf: nothing is asked or posted; a payment that is not paid starts no checks',async()=>{
 const s=await make({paid:'UNPAID'});await minutes(s,40);assert.equal(s.member.calls,0);assert.equal(s.posts.length,0);
 assert.equal(await s.k.paidProtocol('bay-sales',{phone:PHONE,paidAt:1}),'off')});
