// Who reads a chat, what they may see, and one person across apps by a one-time code (app/reader.mjs). People and ids are made up.
// Run: node --test scripts/reader.test.mjs
import test from 'node:test';import assert from 'node:assert/strict';
import {mkdtemp,readFile,writeFile} from 'node:fs/promises';import {tmpdir} from 'node:os';import path from 'node:path';
const HOME=await mkdtemp(path.join(tmpdir(),'reader-'));process.env.HOME=HOME;
const {createReader,linkTo,personBy}=await import('../app/reader.mjs');
const {createCodeChats}=await import('../app/code-chats.mjs');
const {createRoomPeople}=await import('../app/room-people.mjs');
const {createUsers}=await import('../app/users.mjs');
const {createTeamSettings,cleanPerson}=await import('../app/team-settings.mjs');
const POLICY=()=>({owner:{name:'Ana',telegram:['1001']},teams:[{name:'Sales',members:[{name:'Bo',telegram:['1002'],slack:['U0BO00001'],app:['u-bo']},{name:'Cy',telegram:['1003']}]},{name:'Stock',members:[{name:'Bo',telegram:['1004']}]}]});
const chat=(source,o={})=>({id:'s1',source,chat_type:'dm',chat_id:'c',user_id:'',chain:['s1'],...o});
const PEOPLE={owner:{id:'owner',role:'owner',name:'Ana'},'u-bo':{id:'u-bo',role:'member',name:'Bo'},'u-dee':{id:'u-dee',role:'admin',name:'Dee'},'u-off':{id:'u-off',role:'member',name:'Off',disabled:1}};
const CHATS={'app-ana':'owner','app-bo':'u-bo','app-dee':'u-dee','app-off':'u-off'};
const users={byId:i=>PEOPLE[i]||null,sessionOwner:i=>CHATS[i]||null,isPrivate:a=>a==='bos-own',lockedByOwner:a=>a==='dees-own',agentOwner:a=>a==='bos-own'?'u-bo':a==='dees-own'?'u-dee':'owner',
 level:(u,a)=>u.role==='owner'||a==='bos-own'&&u.id==='u-bo'?'owner':u.id==='u-bo'&&a==='shop'?'chat':null,readable:(u,{all}={})=>u.role==='owner'?{rest:true,not:all?[]:['app-dee'],mine:[]}:{rest:false,not:[],mine:Object.keys(CHATS).filter(k=>CHATS[k]===u.id)}};
const make=(o={})=>{let policy=POLICY(),t=1e6;const said=[],r=createReader({users,policy:async()=>policy,addAccount:async(w,pf,id)=>linkTo(policy,w,pf,id),
 agents:async()=>['default','shop','bos-own','dees-own','closed'],levelOn:async(a,b)=>b==='closed'?'none':'viewer',log:()=>{},notify:async m=>{said.push(m)},now:()=>t,...o});return {r,said,policy:()=>policy,wait:ms=>{t+=ms}}};

test('who is reading: the app by its record, a channel by the team list, a schedule by nobody',async()=>{const {r}=make();
 const kind=async s=>{const v=await r.view('default',s);return [v.kind,v.room]};
 assert.deepEqual(await kind(chat('cron')),['run','private']);
 assert.deepEqual(await kind(chat('api_server',{id:'app-ana'})),['owner','private']);
 assert.deepEqual(await kind(chat('api_server',{id:'later',chain:['later','app-bo']})),['member','private'],'a continued chat keeps its person');
 assert.deepEqual(await kind(chat('api_server',{id:'nobody-knows'})),['unknown','private'],'no record is not the owner');
 assert.deepEqual(await kind(chat('api_server',{id:'app-off'})),['unknown','private'],'an account that is switched off');
 assert.deepEqual(await kind(chat('telegram',{user_id:'1001'})),['owner','private']);assert.deepEqual(await kind(chat('telegram',{user_id:'1002'})),['member','private']);
 assert.deepEqual(await kind(chat('telegram',{user_id:'1999'})),['unknown','private']);assert.deepEqual(await kind(chat('telegram',{user_id:''})),['unknown','private']);
 assert.deepEqual(await kind(chat('whatsapp',{user_id:'1001'})),['unknown','private'],'the same number on another app is not the same person');
 assert.deepEqual(await kind(chat('telegram',{user_id:'1001',chat_type:'group'})),['owner','shared'],'the owner in a group: others read along')});
test('a group conversation on Slack is no private chat, though Slack calls it a direct message',async()=>{const s=chat_id=>chat('slack',{user_id:'U0BO00001',chat_id});
 for(const [id,room] of [['D0001','private'],['G0001','shared'],['C0001','shared']]){const {r}=make();assert.equal((await r.view('default',s(id))).room,room,id);assert.equal(!!(await r.startLink('default',s(id))).code,room==='private','a code there: '+id)}});
test('what goes to the plugin has no policy, and other names only for the owner in private',async()=>{const v=await make().r.view('default',chat('telegram',{user_id:'1002'}));
 assert.deepEqual(v,{kind:'member',room:'private',name:'Bo',ids:{telegram:['1002'],slack:['U0BO00001']},web:{rest:false,not:[],mine:['app-bo']}});
 const o=await make().r.view('default',chat('telegram',{user_id:'1001'}));assert.deepEqual(o.team,{telegram:{1002:'Bo',1003:'Cy',1004:'Bo'},slack:{U0BO00001:'Bo'}},'the owner may know who wrote');
 assert.equal((await make().r.view('default',chat('telegram',{user_id:'1001',chat_type:'group'}))).team,undefined,'not in a group')});
// 28 Dec 2026: "Test" in a new Code project was answered with another project's website, taken from the person's other Code chats
test('a Code chat gets nothing from the person\'s other chats, and lends nothing to theirs',async()=>{const own={'app-ana':['app-ana','code-1','app-old']};
 const U={...users,sessionOwner:i=>/^(app-ana|code-1|app-old)$/.test(i)?'owner':null,readable:()=>({rest:true,not:[],mine:[],own:own['app-ana']})},{r}=make({users:U,inCode:createCodeChats({file:path.join(HOME,'cc.json')}).has});
 const plain=await r.view('aqeelos-code-agent',chat('api_server',{id:'app-ana'}));assert.equal(plain.note,false,'the plain Code agent: every chat is Code\'s');assert.deepEqual(plain.web.own,[]);assert.equal(plain.kind,'owner','still the owner');
 const cc=createCodeChats({file:path.join(HOME,'cc.json')});await cc.add('code-1');const {r:r2}=make({users:U,inCode:createCodeChats({file:path.join(HOME,'cc.json')}).has});   // read back from the file, as after a restart
 const picked=await r2.view('shop',chat('api_server',{id:'later',chain:['later','code-1']}));assert.equal(picked.note,false,'another agent picked in Code, also after its chat went on in a new one');
 const app=await r2.view('shop',chat('api_server',{id:'app-ana'}));assert.equal(app.note,undefined);assert.deepEqual(app.web.own,['app-ana','app-old'],'an ordinary chat keeps its note, without Code\'s lines');
 const wa=await r2.view('shop',chat('telegram',{user_id:'1001'}));assert.equal(wa.note,undefined);assert.ok(!wa.web.own.includes('code-1'))});
test('the owner does not see another admin\'s chats unless Team view is on',async()=>{
 assert.deepEqual((await make().r.view('default',chat('telegram',{user_id:'1001'}))).web,{rest:true,not:['app-dee'],mine:[]});
 assert.deepEqual((await make({seeAll:()=>true}).r.view('default',chat('telegram',{user_id:'1001'}))).web.not,[])});
test('a group with nobody but the owner and agents is private; a failing check makes it shared',async()=>{const g=chat('telegram',{chat_type:'group',user_id:'1001'});
 const room=async roomPeople=>{const v=await make({roomPeople}).r.view('default',g);return v.kind+' '+v.room};
 assert.equal(await room(async()=>'owner'),'owner private');assert.equal(await room(async()=>'team'),'owner team');assert.equal(await room(async()=>{throw Error('x')}),'owner shared')});
test('another agent\'s chats: shared agents only, never in a group, never one that is private to somebody else',async()=>{const DATA=await mkdtemp(path.join(tmpdir(),'rl-')),{r}=make({DATA});
 const ok=async(s,t)=>(await r.view('default',s,t)).target.ok,ana=chat('telegram',{user_id:'1001'}),bo=chat('telegram',{user_id:'1002'}),x=chat('telegram',{user_id:'1999'});
 assert.equal(await ok(ana,'shop'),true);assert.equal(await ok({...ana,chat_type:'group'},'shop'),false);assert.equal(await ok(ana,'closed'),false);assert.equal(await ok(ana,'ghost'),false);
 assert.equal(await ok(ana,'bos-own'),false);assert.equal(await ok(ana,'dees-own'),false);assert.equal(await ok(bo,'bos-own'),true);assert.equal(await ok(bo,'shop'),true);assert.equal(await ok(bo,'closed'),false);
 assert.equal(await ok(x,'shop'),false);assert.equal(await ok(chat('cron'),'shop'),true);assert.equal(await ok(chat('cron'),'bos-own'),false);assert.equal(await ok(x,'default'),true,'itself is no other agent');
 const log=(await readFile(path.join(DATA,'recall-log.jsonl'),'utf8')).trim().split('\n').map(JSON.parse);assert.equal(log.length,4,'every allowed look is written down');assert.equal(log[0].opened,'shop');assert.equal(log[0].for,'Ana')});

test('the code: made where the person is known, used once from the other app, then they are one person',async()=>{const {r,said,policy}=make();
 const c=await r.startLink('default',chat('api_server',{id:'app-ana'}));assert.match(c.code,/^\d{8}$/);
 const wa={platform:'whatsapp',sender:'628000000001:7@s.whatsapp.net',code:c.code};
 assert.equal((await r.view('default',chat('whatsapp',{user_id:'628000000001@s.whatsapp.net'}))).kind,'unknown');
 assert.deepEqual(await r.redeem('default',wa),{ok:true,name:'Ana',owner:true});
 assert.deepEqual(policy().owner.whatsapp,['628000000001']);assert.equal((await r.view('default',chat('whatsapp',{user_id:'628000000001@s.whatsapp.net'}))).kind,'owner');
 assert.deepEqual(said,[{owner:true,name:'Ana',platform:'whatsapp',tail:'0001'}],'the person hears about it');
 assert.ok((await r.redeem('default',{...wa,sender:'628000000009@s.whatsapp.net'})).error,'a used code is gone');assert.equal(policy().owner.whatsapp.length,1)});
test('no code for a stranger, in a group or for another agent; an old one is refused',async()=>{const {r,wait,policy}=make();
 assert.ok((await r.startLink('default',chat('telegram',{user_id:'1999'}))).error);assert.ok((await r.startLink('default',chat('telegram',{user_id:'1001',chat_type:'group'}))).error);
 assert.ok((await r.startLink('default',chat('cron'))).error);assert.ok((await r.startLink('default',chat('api_server',{id:'app-dee'}))).error,'an admin who is not on the team list');
 const a=(await r.startLink('default',chat('telegram',{user_id:'1001'}))).code,b=(await r.startLink('default',chat('telegram',{user_id:'1001'}))).code;
 const go=(agent,code,sender='628000000002@s.whatsapp.net',platform='whatsapp')=>r.redeem(agent,{platform,sender,code});
 assert.ok((await go('default',a)).error,'a new code replaces the old one');assert.ok((await go('shop',b)).error);assert.ok((await go('default',b,'x','email')).error);assert.ok((await go('default',b,'')).error);
 wait(10*60e3+1);assert.ok((await go('default',b)).error,'too old');assert.equal(policy().owner.whatsapp,undefined)});
test('two people with the same name in two teams stay two people',async()=>{const {r,policy}=make();   // the Bo of the second team asks
 const {code}=await r.startLink('default',chat('telegram',{user_id:'1004'}));assert.equal((await r.redeem('default',{platform:'whatsapp',sender:'628000000004',code})).ok,true);
 assert.deepEqual(policy().teams.map(t=>t.members[0].whatsapp),[undefined,['628000000004']]);assert.deepEqual((await r.view('default',chat('whatsapp',{user_id:'628000000004'}))).ids.telegram,['1004'])});
test('one code links one account, also when two send it in the same moment; what cannot be saved is said',async()=>{const {r,policy}=make();
 const {code}=await r.startLink('default',chat('telegram',{user_id:'1001'})),two=await Promise.all(['628000000005','628000000006'].map(sender=>r.redeem('default',{platform:'whatsapp',sender,code})));
 assert.deepEqual(two.map(x=>!!x.ok),[true,false]);assert.deepEqual(policy().owner.whatsapp,['628000000005']);
 const b=make({addAccount:async()=>{throw Error('disk')}}).r,c=await b.startLink('default',chat('telegram',{user_id:'1001'})),x=await b.redeem('default',{platform:'whatsapp',sender:'628000000005',code:c.code});assert.match(x.error,/could not be saved/);assert.doesNotMatch(x.error,/disk/)});
test('five wrong codes and the account waits; an account of somebody else is never taken over',async()=>{const {r,wait,policy}=make();
 const c=(await r.startLink('default',chat('telegram',{user_id:'1001'}))).code,s={platform:'whatsapp',sender:'628000000003@s.whatsapp.net'};
 for(let i=0;i<5;i++)assert.match((await r.redeem('default',{...s,code:'1000000'+i})).error,/not valid/);
 assert.match((await r.redeem('default',{...s,code:c})).error,/Too many/,'even the right one');
 assert.match((await r.redeem('default',{platform:'telegram',sender:'1002',code:c})).error,/belongs to someone else/);assert.deepEqual(policy().owner.telegram,['1001']);
 wait(10*60e3+1);const d=(await r.startLink('default',chat('telegram',{user_id:'1002'}))).code;assert.deepEqual(await r.redeem('default',{...s,code:d}),{ok:true,name:'Bo',owner:false});
 assert.deepEqual(policy().teams[0].members[0].whatsapp,['628000000003']);assert.equal(personBy(policy(),'whatsapp','628000000003@s.whatsapp.net').name,'Bo')});

const TOK=async(a,n)=>n==='SLACK_BOT_TOKEN'?a==='shop'?'':'xs':{default:'50:a',shop:'51:b'}[a]||'',answer=v=>({json:async()=>v});
test('who is in a Telegram group is counted, never guessed',async()=>{let t=1e6,calls=0,count,inside,o;
 const f=()=>createRoomPeople({token:TOK,homes:async()=>['default','shop','none'],policy:async()=>POLICY(),now:()=>t,fetchFn:async(url,q)=>{calls++;const b=JSON.parse(q.body);
  return answer(url.endsWith('getChatMemberCount')?(count==null?null:{ok:true,result:count}):{ok:true,result:{status:inside.includes(b.user_id)?'member':'left',...o}})}});
 const room=async(n,i,x)=>{[count,inside,o]=[n,i,x];return f()('default','telegram','-100500')};
 assert.equal(await room(2,[50,1001]),'owner');assert.equal(await room(3,[50,51,1001]),'owner','another agent of this box');
 assert.equal(await room(3,[50,1001]),'shared','one person nobody knows');assert.equal(await room(3,[50,1001,1002]),'team');assert.equal(await room(5,[50,1001,1002,1003]),'shared');
 assert.equal(await room(2,[50,1002]),'shared','the owner is not in it');assert.equal(await room(null,[50,1001]),'shared','Telegram did not answer');
 assert.equal(await room(2,[50,1001],{status:'restricted',is_member:false}),'shared');
 // one answer needs four calls; the ones of the same moment come from memory, and somebody who joined is seen at the next message
 [count,inside,o]=[2,[50,1001],{}];const g=f();calls=0;await g('default','telegram','-100500');await g('default','telegram','-100500');assert.equal(calls,4);
 count=3;t+=6e3;assert.equal(await g('default','telegram','-100500'),'shared','a stranger joined six seconds ago');
 const bad=createRoomPeople({token:TOK,homes:async()=>['default'],policy:async()=>POLICY(),fetchFn:async()=>{throw Error('x')}});assert.equal(await bad('default','telegram','-100500'),'shared');assert.equal(await bad('default','whatsapp','1@g.us'),'shared');assert.equal(await bad('default','slack','C1'),'shared')});
test('a Slack channel is the team\'s only when everybody in it is known or a bot, and no other company is in it',async()=>{
 const room=async({members=['U0BO00001','UBOT'],channel={},agent='default',more=''}={})=>createRoomPeople({token:TOK,policy:async()=>POLICY(),fetchFn:async(url,q)=>{assert.equal(q.headers.authorization,'Bearer xs');
  const u=new URL(url),m=u.pathname.split('/').pop();return answer(m==='conversations.info'?{ok:true,channel}:m==='conversations.members'?{ok:true,members,response_metadata:{next_cursor:more}}:{ok:true,user:{is_bot:u.searchParams.get('user')==='UBOT'}})}})(agent,'slack','C0001');
 assert.equal(await room(),'team');assert.equal(await room({members:['U0BO00001','UBOT','UCLIENT']}),'shared','a guest nobody knows');assert.equal(await room({channel:{is_ext_shared:true}}),'shared','a client\'s company');
 assert.equal(await room({more:'x'}),'shared','too many to check');assert.equal(await room({agent:'shop'}),'shared','no Slack key')});

test('the chats a person may read follow the chat list\'s own rule',async()=>{const U=createUsers(path.join(HOME,'data-readable'),{deliver:async()=>{}},{ownerCheck:()=>false});await U.load();
 const owner=U.byId('owner'),admin={id:'a',role:'admin',name:'A'},m={id:'m',role:'member',name:'M'};await U.own('s-a',admin);await U.own('s-o',owner);await U.own('s-m',m);
 const all=['s-a','s-o','s-m','s-old'],inList=u=>U.filter(u,'/hapi/sessions',{sessions:all.map(id=>({id}))}).sessions.map(x=>x.id).sort();
 for(const u of [owner,admin,m]){const r=U.readable(u);assert.deepEqual(all.filter(id=>r.rest?!r.not.includes(id):r.mine.includes(id)).sort(),inList(u),u.role)}
 assert.deepEqual(U.readable(owner,{all:true}).not,[]);assert.deepEqual(U.readable(null),{rest:false,not:[],own:[],mine:[]});assert.deepEqual([U.readable(owner).own,U.readable(m).own],[['s-o'],['s-m']])});

test('the team list keeps Slack and app accounts, also when the Teams page saves the owner without them',async()=>{
 assert.deepEqual(cleanPerson({name:'Bo',slack:['U0BO00001','bad id'],app:['u-bo']}),{name:'Bo',slack:['U0BO00001'],app:['u-bo']});
 const D=await mkdtemp(path.join(tmpdir(),'rt-')),f=path.join(D,'team-policy.json');await writeFile(f,JSON.stringify({owner:{name:'Ana',telegram:['1001'],slack:['U0ANA0001']},teams:[{name:'Sales',agents:[],members:[{name:'Bo',slack:['U0BO00001']}]}]}));
 const T=createTeamSettings({DATA:D,HERMES_HOME:D,listAgents:async()=>[]}),read=async()=>JSON.parse(await readFile(f,'utf8'));
 await T.setTeams({owner:{name:'Ana',telegram:['1001']},teams:[{name:'Sales',agents:[],members:[{name:'Bo',slack:['U0BO00001']}]}]});
 let p=await read();assert.deepEqual(p.owner.slack,['U0ANA0001']);assert.deepEqual(p.teams[0].members[0].slack,['U0BO00001']);
 await T.addAccount(null,'whatsapp','628000000001');await T.addAccount(null,'whatsapp','628000000001');await T.addAccount(['slack','U0BO00001'],'telegram','1002');await assert.rejects(T.addAccount(['slack','U0NOBODY1'],'telegram','1'),/not on the team list/);await assert.rejects(T.addAccount(null,'telegram','1002'),/someone else/);
 p=await read();assert.deepEqual(p.owner.whatsapp,['628000000001']);assert.deepEqual(p.teams[0].members[0].telegram,['1002'])});
