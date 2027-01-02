import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {mkdtempSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {createHmac,randomBytes} from 'node:crypto';

const home=mkdtempSync(path.join(tmpdir(),'chat-locations-'));
process.env.HERMES_HOME=home;
const {createChatExtras}=await import('../app/chat-extras.mjs');
const viewer={id:'viewer'},other={id:'second'},secret=randomBytes(32),owners=new Map(),forbidden=new Set();
let revoked=false;
const db=new DatabaseSync(path.join(home,'state.db'));
db.exec(`create table sessions(id text primary key,source text,chat_type text,chat_id text,thread_id text,origin_json text,session_key text,transport_profile text,
 title text,title_source text,message_count integer,started_at real,ended_at real,end_reason text,parent_session_id text,archived int,hidden int);
 create table messages(id integer primary key,session_id text,role text,content text,timestamp real,active int);
 create index idx_messages_session on messages(session_id,timestamp);
 create index idx_messages_session_id on messages(session_id,id)`);
test.after(()=>{db.close();rmSync(home,{recursive:true,force:true})});
const add=(id,{source='telegram',chat='garden',type='group',thread='poster',name='Workshop',topic='Launch',person='Artist',key='gateway-secret',transport='first',owner='viewer',
 title='An irrelevant summary',manual=false,count=1,at=1,end=null,parent=null,archived=0,hidden=0,message='A sketch',extra={}}={})=>{
 owners.set(id,owner);
 db.prepare('insert into sessions values(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)').run(id,source,type,chat,thread,JSON.stringify({chat_name:name,chat_topic:topic,user_name:person,...extra}),key,transport,
  title,manual?'user':'llm',count,at,end?at+1:null,end,parent,archived,hidden);
 if(message)db.prepare("insert into messages(session_id,role,content,timestamp,active) values(?,'user',?,?,1)").run(id,message,at);
};
const route=createChatExtras({DATA:home,sign:text=>createHmac('sha256',secret).update(text).digest('base64url'),users:{
 gate:(u,p,m,q,agent)=>revoked||!u||p!=='/hapi/sessions'||agent!=='default'||q.get('profile')!==agent,
 filter:(u,p,data)=>({sessions:data.sessions.filter(x=>!forbidden.has(x.id)&&owners.get(x.id)!=='denied').map(x=>({...x,person:owners.get(x.id)!==u.id?'Staff':undefined}))}),
 ownerOf:id=>owners.get(id),sessionOwner:id=>owners.get(id)
},readBody:async r=>JSON.stringify(r.body),send:(r,status,b,headers)=>Object.assign(r,{status,b,headers})});
const call=async(url,body,u=viewer)=>{
 const res={},t=new URL('http://example.invalid/ui/chat/'+url);t.searchParams.set('agent','default');
 await route({method:body?'POST':'GET',body},res,t.pathname,t,u);return res;
};
const list=async(q='')=>{
 const params=new URLSearchParams(q);
 const r=params.has('q')?await call('conversations',{agent:'default',...Object.fromEntries(params)}):await call('conversations?'+q);assert.equal(r.status,200);assert.match(r.headers['cache-control'],/no-store/);return r.b};
const history=async(id,u)=>{const r=await call('history?sid='+id,null,u);assert.equal(r.status,200);return r.b};

test('authorizes before aggregation and pagination and never returns transport IDs',async()=>{
 for(let i=0;i<65;i++)add('old'+i,{at:i+1,end:'suspended'});
 add('first',{at:80,manual:true,title:'Brand review',end:'session_reset'});
 add('current',{at:90,topic:'Final proofs',message:'Ready to print'});
 add('second',{at:45,thread:'archive',topic:'Archive',key:'gateway-archive'});
 add('denied',{at:500,owner:'denied',key:'hidden-sender',message:'Forbidden message'});
 add('archived',{at:501,archived:1});add('hidden',{at:502,hidden:1});
 const a=await list('limit=1'),b=await list('limit=1&offset=1');
 assert.equal(a.total,2);assert.equal(a.more,true);assert.equal(b.more,false);assert.equal(b.sessions[0].id,'second');
 const s=a.sessions[0];assert.equal(s.id,'current');assert.equal(s.title,'Brand review');assert.equal(s.originalTitle,'Workshop / Final proofs');
 assert.equal(s.said,'Ready to print');assert.equal(s.historyCount,67);assert.equal(s.members.length,67);assert.equal(s.routeCount,1);
 assert.doesNotMatch(JSON.stringify(a),/gateway-secret|hidden-sender|Forbidden message|garden|An irrelevant summary|denied|archived/);
 const h=await history('old5');assert.equal(h.route,s.route);assert.equal(h.conversation,s.conversation);
 assert.deepEqual(h.routes[0].sessions.slice(0,3).map(x=>[x.id,x.boundary,x.active]),[['current','',true],['first','Reset',false],['old64','Suspended',false]]);
 assert.equal((await call('history?sid=denied')).status,403);
 assert.equal((await history('current',other)).person,'Staff');
 assert.notEqual((await history('current',other)).conversation,s.conversation);
 revoked=true;assert.equal((await call('conversations')).status,403);assert.equal((await call('history?sid=current')).status,403);revoked=false;
});

test('sender routes stay separate within a shared group; transport, thread and unknown IDs partition rows',async()=>{
 const wa={source:'whatsapp',chat:'shipping',name:'Field Notes',thread:'',topic:''};
 add('blue',{...wa,key:'blue-route',at:124,person:'Reader'});
 add('red',{...wa,key:'red-route',at:125,person:'Another'});
 add('second-line',{...wa,key:'red-route',transport:'second'});
 add('missing',{...wa,chat:null});add('missing2',{...wa,chat:null});
 add('unknown',{...wa,key:null});add('unknown2',{...wa,key:null});
 add('direct1',{type:'dm',thread:'lane1'});add('direct2',{type:'dm',thread:'lane2'});
 const h=await history('blue');assert.equal(h.routeCount,2);assert.equal(h.historyCount,2);
 assert.deepEqual(h.routes.map(x=>x.label),['Another','Reader']);assert.notEqual(h.routes[0].route,h.routes[1].route);
 assert.equal((await history('red')).conversation,h.conversation);
 assert.notEqual((await history('second-line')).conversation,h.conversation);
 for(const [a,b] of [['missing','missing2'],['unknown','unknown2'],['direct1','direct2']])assert.notEqual((await history(a)).conversation,(await history(b)).conversation);
});

test('private follow-ups require both exact records and are revoked immediately',async()=>{
 add('private',{source:'api_server',key:null});add('not-mine',{source:'api_server',owner:'second'});
 const post=(sid,privateSid)=>call('followup',{agent:'default',sid,privateSid});
 for(const pair of [['red','not-mine'],['denied','private'],['red','denied'],['red','blue'],['private','private']])assert.equal((await post(...pair)).status,403);
 assert.equal((await post('red','private')).status,200);assert.equal((await history('red')).privateSid,'private');
 assert.equal((await history('blue')).privateSid,undefined);assert.equal((await history('red',other)).privateSid,undefined);
 forbidden.add('private');assert.equal((await history('red')).privateSid,undefined);forbidden.delete('private');
 assert.equal((await history('private')).external,false);
});

test('compression advances a private chat without merging forks or identifying an unknown reason as a reset',async()=>{
 const app={source:'api_server',key:null};
 add('root',{...app,at:200,end:'compression'});add('tip',{...app,at:201,parent:'root',end:'unknown'});add('fork',{...app,parent:'tip',at:202});
 const h=await history('root');assert.deepEqual(h.routes[0].sessions.map(x=>[x.id,x.boundary]),[['tip',''],['root','Compressed']]);
 assert.notEqual(h.conversation,(await history('fork')).conversation);
});

test('verified T3 requests precede run filtering, truncated instructions never become titles or previews',async()=>{
 const first='<t3_code_instructions>do not print this</t3_code_instructions>\n<user_request>Shorten the menu</user_request>';
 add('wrapped',{source:'acp',title:'T3 Code interaction mode instructions',message:first,at:301});
 add('cut',{source:'local',title:'T3 Code default mode instruction…',message:first.slice(0,-12),at:300});
 add('run',{source:'cron',at:290});add('empty-run',{source:'cron',count:0,message:''});
 const c=await list(),r=await list('scope=runs'),a=await list('scope=all');
 assert.deepEqual(r.sessions.map(x=>x.id),['run']);assert.equal(c.total+1,a.total);
 assert.equal(c.sessions[0].title,'Shorten the menu');assert.equal(c.sessions[0].external,true);assert.equal(c.sessions[1].title,'T3 Code chat');
 assert.doesNotMatch(JSON.stringify(c),/t3_code_instructions|do not print|<user_request>|mode instr/i);
});

test('account and workspace scopes, stable ordinals, verified mail threads, unknown identities',async()=>{
 const channel={source:'slack',type:'channel',chat:'project',thread:'review',name:'#posters',topic:'Drafts',key:'gateway-workspace'};
 add('workspace-a',{...channel,extra:{scope_id:'team-a'},at:405});
 add('workspace-b',{...channel,extra:{scope_id:'team-b'},at:406});
 add('unscoped-a',channel);add('unscoped-b',channel);
 const ha=await history('workspace-a'),hb=await history('workspace-b');
 assert.notEqual(ha.conversation,hb.conversation);assert.notEqual(ha.listInfo.context,hb.listInfo.context);
 assert.notEqual((await history('unscoped-a')).conversation,(await history('unscoped-b')).conversation);
 const email={source:'email',type:'dm',chat:'customer',key:'gateway-mail',extra:{mailbox_id:'desk',subject:'Workshop'}};
 add('letter-a',{...email,thread:'mail-root'});add('letter-b',{...email,thread:'mail-root'});
 add('letter-c',{...email,thread:'new-root'});add('missing-root-a',{...email,thread:''});add('missing-root-b',{...email,thread:''});
 const h=await history('letter-a');assert.equal(h.historyCount,2);assert.equal(h.title,'Workshop');
 assert.notEqual((await history('letter-c')).conversation,h.conversation);
 assert.notEqual((await history('missing-root-a')).conversation,(await history('missing-root-b')).conversation);
});

test('authoritative current route, explicit resets and private chat links',async()=>{
 const opts={source:'whatsapp',type:'dm',chat:'bluebird',thread:'',key:'dm-route'};
 add('before-reset',{...opts,at:502,end:'session_reset'});add('after-reset',{...opts,at:503});
 db.exec('create table gateway_routing(session_key text primary key,entry_json text)');
 const bind=db.prepare('insert or replace into gateway_routing values(?,?)');
 bind.run('dm-route',JSON.stringify({session_id:'after-reset',suspended:true}));
 const post=await call('followup',{agent:'default',sid:'before-reset',privateSid:'private'});
 assert.equal(post.status,200);
 const after=await history('after-reset');assert.equal(after.privateSid,undefined);
 assert.ok(after.routes[0].sessions.every(x=>!x.active));
 bind.run('dm-route',JSON.stringify({session_id:'after-reset'}));
 assert.equal((await history('after-reset')).routes[0].sessions[0].active,true);
 assert.equal((await history('before-reset')).privateSid,'private');
});

test('no raw routing identifiers, customer hashes or setup text in channel and JSON previews',async()=>{
 add('customer',{source:'api_server',title:'kirimdev-'+'a'.repeat(64),message:'Private setup instructions',at:901});
 add('json-task',{source:'local',title:'T3 Code interaction mode instructions',message:JSON.stringify([{text:'<t3_code_instructions>Internal instruction</t3_code_instructions><user_request>Print brochures</user_request>'}]),at:902});
 add('contact',{source:'whatsapp',chat:'new-contact',type:'dm',name:'628000000001@s.whatsapp.net',thread:'',person:'628000000001',message:'Send to 628000000001 or user@example.com',at:903});
 const j=await list('limit=3');
 assert.deepEqual(j.sessions.map(x=>x.title),['WhatsApp direct chat','Print brochures','WhatsApp contact']);
 assert.doesNotMatch(JSON.stringify(j),/628000000001|user@example|gateway-secret|Private setup|Internal instruction|kirimdev-a{64}/);
});

test('message search authorizes each sender before matching and keeps title, source, exact session and day',async()=>{
 const same={chat:'shipping-archive',name:'Archive',person:'Reader',message:'x'.repeat(320)+' saffron blue packing slip',at:999};
 add('matchA',{...same,key:'first-reader'});add('matchB',{...same,key:'other-reader'});
 add('gone',{...same,hidden:1});add('arch',{...same,archived:1});add('unseen',{...same,owner:'denied'});
 add('caption',{...same,source:'api_server',title:'Saffron blue',manual:true,message:'Nothing else'});
 add('reverse',{...same,key:'reverse',message:'blue and saffron'});
 add('thinking',{...same,key:'thinking',message:'<think>saffron blue</think>plain'});
 db.prepare("insert into messages(session_id,role,content,timestamp,active) values('reverse','assistant','saffron blue',1,0)").run();
 const query='q='+encodeURIComponent('"saffron blue"'),r=await list(query);
 assert.equal(r.hits[0].id,'caption');assert.deepEqual(r.hits.slice(1).map(x=>x.id).sort(),['matchA','matchB']);
 assert.notEqual(r.hits[1].sender,r.hits[2].sender);
 for(const h of r.hits.slice(1)){assert.equal(h.messageAt,999);assert.match(h.snippet,/saffron blue/);assert.ok(h.snippet.length<=226);assert.match(h.listInfo.context,/Telegram/)}
 forbidden.add('matchB');const fresh=await list(query);assert.equal(fresh.hits.length,2);assert.doesNotMatch(JSON.stringify(fresh),/matchB|other-reader|Sender 2/);
 assert.ok((await list('q=saffron%20blue')).hits.some(x=>x.id==='reverse'));
 assert.equal((await call('conversations?'+query)).status,400);
 revoked=true;assert.equal((await call('conversations?'+query)).status,403);
 assert.equal((await call('conversations',{agent:'default',q:'saffron'})).status,403);revoked=false;
});
test('losing permission while a search is running drops the whole result, including sender ordinals',async()=>{
 const {conversationView}=await import('../app/chat-conversations.mjs');
 let reads=0;
 const data=await conversationView({home,agent:'default',u:viewer,sign:()=>'',query:'saffron',
  users:{ownerOf:id=>owners.get(id),filter:(_,p,d)=>({sessions:++reads===1?d.sessions:d.sessions.filter(x=>x.id!=='matchA')})},
  oneLine:s=>String(s||'').slice(0,100)});
 assert.equal(data,null);
});

test('secret values cannot match, change counts or surface in names and nearby excerpts',async()=>{
 const text='Orchids '+('ghp_'+'EXAMPLE'.repeat(5))+' password=EXAMPLE https://demo:EXAMPLE@example.invalid/?token=EXAMPLE';
 add('orchid',{source:'api_server',manual:true,title:text,message:text,at:9001});
 const r=await list('q=orchids');
 assert.ok(r.hits.some(x=>x.snippet));assert.doesNotMatch(JSON.stringify(r),/EXAMPLE/);
 assert.doesNotMatch(JSON.stringify(await list('limit=1')),/EXAMPLE/);
 assert.deepEqual((await list('q=EXAMPLEEXAMPLE')).hits,[]);
});
