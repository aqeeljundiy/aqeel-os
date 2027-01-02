// A flow never holds a step the app cannot do (2 Jan 2027), and the help only names actions that exist.
import test from 'node:test';import assert from 'node:assert/strict';
import {toolFaults,toolFields} from '../app/flows-tools.mjs';
import {checkFlow} from '../app/flows-shape.mjs';
import {createFlowSay} from '../app/flows-say.mjs';
import {GOOGLE,helpText} from '../app/flows-help.mjs';
import {GOOGLE_TOOLS,GOOGLE_TOOL_NAMES} from '../app/google-tools.mjs';
import {EVENT_IDS} from '../app/design-guard.mjs';
const notion=[{name:'create_page',inputSchema:{type:'object',required:['parent'],properties:{parent:{},title:{}}}},{name:'search',inputSchema:{properties:{query:{}}}}];
const lists={google:GOOGLE_TOOLS,notion,names:['get_it']},readOnly=(app,tool,args)=>app==='google'?['read','search','list'].includes(args.action):/^(search|get)/.test(tool);
const faults=(steps,o={})=>toolFaults('donna',{starts:o.starts||[],steps},{toolsOf:async(a,app)=>lists[app]??null,readOnly,name:x=>x[0].toUpperCase()+x.slice(1),...o});
const send=(tool,args,app='google')=>({id:'a1',do:'send',app,tool,args});

test('an invented action or tool is refused, and the answer says what there is',async()=>{
 const [a]=await faults([send('google_gmail',{action:'label',id:'{start.id}'})]);
 assert.equal(a.at+' '+a.key,'a1 args.action');assert.match(a.text,/cannot "label"\. Its actions: search, read, draft, send/);assert.equal(a.title,'Gmail cannot do what this step asks');
 const [b]=await faults([send('google_drive',{action:'upload',attachments:'x'})]);assert.match(b.text,/has no "attachments".*content/);assert.equal(b.key,'args.attachments');
 const [c]=await faults([send('append_block',{},'notion')]);assert.match(c.text,/Notion has no "append_block"\. Its tools: create_page, search\./);
 const [d]=await faults([send('create_page',{title:'x'},'notion')]);assert.match(d.text,/needs "parent"/);
 assert.equal((await faults([send('google_gmail',{id:'x'})])).length,1,'an action is needed')});

test('looks and lists only read, in every branch',async()=>{
 const look={id:'a2',do:'look',reads:[{app:'google',tool:'google_sheets',args:{action:'read',spreadsheet:'x',range:'A:B'},as:'ok'},{app:'google',tool:'google_gmail',args:{action:'send',to:'x',subject:'x',body:'x'},as:'mail'}]};
 const r=await faults([{id:'a1',do:'if',test:{},then:[],else:[look]}]);assert.deepEqual(r.map(x=>x.at+' '+x.key),['a2 reads.1.tool']);
 const s=await faults([],{starts:[{id:'s1',on:'rows',app:'google',tool:'google_sheets',args:{action:'append'}}]});assert.equal(s[0].at,'s1')});

test('an open question, an app nobody knows yet, the web and a step that was there before pass',async()=>{
 const good=[send('google_sheets',{action:'append',spreadsheet:{todo:'Which sheet?'},range:'A:B',values:[['x']]}),{...send('make_order',{x:1},'shopee'),id:'a2'},{...send('post',{url:'https://x.test'},'web'),id:'a3'},{...send('get_it',{any:1},'names'),id:'a4'},{id:'a5',do:'send',app:'slack',to:'me',text:'x'}];
 assert.deepEqual(await faults(good),[]);
 const old=[send('google_gmail',{action:'label'})];assert.deepEqual(await faults(old,{before:{starts:[],steps:old}}),[]);
 assert.equal((await faults([send('google_gmail',{action:'archive'})],{before:{starts:[],steps:old}})).length,1);
 assert.deepEqual(await toolFaults('donna',{starts:[],steps:old},{toolsOf:async()=>[],readOnly}),[],'an empty list says nothing')});

test('the help names only what the Google tools and events really have',()=>{
 for(const [tool,acts] of Object.entries(GOOGLE)){const p=GOOGLE_TOOLS.find(t=>t.name===tool).inputSchema.properties;
  for(const [a,fields] of Object.entries(acts)){assert.ok(p.action.enum.includes(a),tool+' '+a);for(const f of fields)assert.ok(p[f],tool+' '+a+' '+f)}}
 const h=helpText({agent:'donna',events:[...EVENT_IDS,'message.in'],apps:[{app:'google',name:'Google',state:'connected',tools:[...GOOGLE_TOOL_NAMES]},{app:'notion',name:'Notion',state:'connect',tools:[]}]});
 assert.ok(h.length<11000,h.length+' signs');   // 10,750 until one row could be changed by its order number. 9,500 until words instead of meaning, the whole of a mail, the values of a payment, four new abilities, two columns compared, "again", where the facts stand and what sends in a row do came in
 for(const tool of Object.keys(GOOGLE))assert.ok(h.includes(tool+' '),tool);
 for(const e of EVENT_IDS)assert.equal(h.includes(e+' ('),e!=='whatsapp.received',e);assert.doesNotMatch(h,/google_accounts/)});

test('the help shows what the tools of an app take, and drops that first when it gets long',async()=>{
 const apps=[{app:'notion',name:'Notion',state:'connected',tools:['create_page','search']},{app:'slack',channel:true,state:'connected'},{app:'shopee',state:'connect'}];
 const f=await toolFields('donna',apps,async(a,app)=>lists[app]);assert.deepEqual(f,{notion:{create_page:['parent','title'],search:['query']}});
 assert.match(helpText({apps,fields:f}),/- notion \(Notion, ready\): create_page\(parent, title\), search\(query\)/);
 const many=Array.from({length:12},(_,i)=>({app:'app'+i,name:'App '+i,state:'connected',tools:Array.from({length:12},(_,j)=>'do_number_'+j)}));
 const fields=Object.fromEntries(many.map(a=>[a.app,Object.fromEntries(a.tools.map(t=>[t,['first_field','second_field','third_field']]))]));
 const S=createFlowSay({store:{},names:{},apps:{list:async()=>many},fieldsOf:async()=>fields}),h=await S.call('donna',{action:'help'});
 assert.ok(h.text.length<=14000,h.text.length+'');assert.doesNotMatch(h.text,/first_field/);assert.match(h.text,/do_number_11/);assert.match(h.text,/app11/)});

test('a first try that is almost right is told how to make it right',()=>{
 const say=f=>checkFlow({v:1,agent:'donna',name:'x',starts:[{id:'s1',on:'hand'}],steps:[{id:'a1',do:'stop',why:'x'}],...f}).errors.map(e=>e.text).join(' ');
 const look={id:'a1',do:'look',reads:[{app:'google',tool:'google_sheets',args:{action:'read'},as:'sales',expect:'rows'}]},agent=reads=>({id:'a2',do:'agent',job:'Write it',reads,gives:{text:{type:'text'}}});
 assert.match(say({steps:[look,agent(['a1'])]}),/What "a1" reads is used by its "as" name: sales\./);assert.doesNotMatch(say({steps:[look,agent(['sales'])]}),/a1|sales/);
 assert.match(say({steps:[look,agent([{todo:'Which column?'}])]}),/Questions go in an app, an address, a time or a limit, not here/);
 assert.match(say({starts:[{id:'s1',on:'time',at:['09:00'],where:{empty:'start.name'}}]}),/A time has no rows.*"on":"rows"/);
 assert.match(say({starts:[{id:'s1',on:'webhook',app:'github',map:{name:'a.b','data.tag':'x'}}]}),/start\.data\.<path>/);
 assert.match(say({steps:[{id:'a1',do:'send',app:'{start.data.channel}',to:'{start.contact}',text:'x'}]}),/or "reply" for the one the person wrote on/);
 const all=checkFlow({v:1,agent:'donna',name:'x',starts:[{id:'s1',on:'time',every:5,between:['00:00','23:59']}],steps:[{id:'a1',do:'stop',why:'x'}]}).flow;assert.equal(all.starts[0].between,undefined)});
