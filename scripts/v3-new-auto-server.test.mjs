// aqeelOS, the new version (23 Dec 2026), Automations and Channels: the server work behind the new buttons. The real app answers, over HTTP, with a
// stub engine: Pause Posting makes and removes the pause file and nothing else. Made-up names only.
import {test,before,after} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,writeFile,stat,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {startApp} from './lib/app-rig.mjs';

let rig,member,box,engine=()=>undefined;
const there=f=>stat(path.join(box,'workspaces',f)).then(()=>true,()=>false);
before(async()=>{
 box=await mkdtemp(path.join(tmpdir(),'aq-auto-'));await mkdir(path.join(box,'workspaces','agent-a'),{recursive:true});
 rig=await startApp({agents:['agent-a','agent-b'],env:{HOME:box,USERPROFILE:box},engine:r=>engine(r)});
 const inv=await rig.http('POST','/ui/people/invite',{cookie:rig.owner,body:{name:'mem',role:'member',agents:{'agent-a':'chat'},noLead:true}});assert.equal(inv.status,200,inv.text);
 const code=(await rig.http('GET','/ui/people',{cookie:rig.owner})).json.invites.find(i=>i.name==='mem').code;
 const acc=await rig.http('POST','/auth/accept',{body:{code,name:'mem',username:'mem',email:'mem@example.com',password:'Rig-test-pw-2'}});member=acc.cookie;assert.ok(member,'the member is signed in: '+acc.status);
});
after(async()=>{await rig?.stop();await rm(box,{recursive:true,force:true}).catch(()=>{})});

test('Pause Posting makes the pause file, Start Posting Again removes it, and the page reads the truth',async()=>{
 const on=await rig.http('POST','/ui/run-rules/pause',{cookie:rig.owner,body:{agent:'agent-a',on:true}});
 assert.equal(on.status,200,on.text);assert.equal(on.json.stopped,true);assert.equal(on.json.rules.stopFile,'.tools/PAUSE_POSTS');assert.ok(await there('agent-a/.tools/PAUSE_POSTS'));
 const again=await rig.http('POST','/ui/run-rules/pause',{cookie:rig.owner,body:{agent:'agent-a',on:true}});assert.equal(again.json.stopped,true,'pausing twice is fine');
 const off=await rig.http('POST','/ui/run-rules/pause',{cookie:rig.owner,body:{agent:'agent-a',on:false}});
 assert.equal(off.json.stopped,false);assert.ok(!await there('agent-a/.tools/PAUSE_POSTS'));
});
test('Pause Posting: admins only, only for an agent that exists, and only with a clear yes or no',async()=>{
 const t=(cookie,body)=>rig.http('POST','/ui/run-rules/pause',{cookie,body}).then(r=>r.status);
 assert.equal(await t(member,{agent:'agent-a',on:true}),403);assert.ok(!await there('agent-a/.tools/PAUSE_POSTS'),'a member paused nothing');
 assert.equal(await t(undefined,{agent:'agent-a',on:true}),401);
 assert.equal(await t(rig.owner,{agent:'no-such',on:true}),404);assert.equal(await t(rig.owner,{agent:'agent-a'}),400);
});
test('Start Posting Again never deletes a file that holds something, and an agent without a folder is told so',async()=>{
 await writeFile(path.join(box,'workspaces','agent-a','notes.txt'),'x'.repeat(5000));
 assert.equal((await rig.http('PUT','/ui/run-rules',{cookie:rig.owner,body:{agent:'agent-a',rules:{stopFile:'notes.txt'}}})).status,200);
 const r=await rig.http('POST','/ui/run-rules/pause',{cookie:rig.owner,body:{agent:'agent-a',on:false}});assert.equal(r.status,400);assert.match(r.json.error,/does not delete it/);
 assert.equal((await readFile(path.join(box,'workspaces','agent-a','notes.txt'),'utf8')).length,5000);
 const b=await rig.http('POST','/ui/run-rules/pause',{cookie:rig.owner,body:{agent:'agent-b',on:true}});assert.equal(b.status,400);assert.match(b.json.error,/no folder/);
});

// ---------- channels: decline one waiting person, and test a token without saving it ----------
test('Decline and Test the Token: who may use them, over HTTP',async()=>{
 const t=(p,cookie,body)=>rig.http('POST','/ui/channels/'+p,{cookie,body}).then(r=>r.status);
 const who={agent:'agent-a',platform:'telegram',id:'111'};
 assert.equal(await t('decline-person',undefined,who),401);
 assert.equal(await t('decline-person',member,who),403,'a member who may only chat answers nobody');
 assert.equal(await t('decline-person',rig.owner,{...who,agent:'no-such'}),400);assert.equal(await t('decline-person',rig.owner,{...who,agent:'../agent-a'}),400);
 assert.equal(await t('decline-person',rig.owner,{...who,platform:'../x'}),400);assert.equal(await t('decline-person',rig.owner,{...who,id:''}),400);
 const tok={platform:'telegram',token:'123456789:'+'Zq'.repeat(18)};
 assert.equal(await t('test-token',undefined,tok),401);assert.equal(await t('test-token',member,tok),403);
 assert.equal(await t('test-token',rig.owner,{...tok,token:'not a token'}),400);assert.equal(await t('test-token',rig.owner,{...tok,platform:'email'}),400);
});
test('a token that is tested is never saved, logged or repeated in the answer',async()=>{
 const secret='Zq'.repeat(18),n=rig.seen.length;
 const r=await rig.http('POST','/ui/channels/test-token',{cookie:rig.owner,body:{platform:'telegram',token:'123456789:'+secret}});
 assert.equal(r.status,200,r.text);assert.equal(r.json.ok,false,'the test rig has no network');assert.match(r.json.message,/did not answer/);
 assert.ok(!r.text.includes(secret));assert.ok(!rig.log().includes(secret),'the token is in the log');
 assert.ok(!rig.seen.slice(n).some(x=>JSON.stringify(x).includes(secret)),'the engine was given the token');
 const {readdir}=await import('node:fs/promises');
 for(const root of [rig.data,rig.hh])for(const f of await readdir(root,{recursive:true,withFileTypes:true}))if(f.isFile())assert.ok(!(await readFile(path.join(f.parentPath,f.name),'utf8').catch(()=>'')).includes(secret),f.name+' holds the token');
});
// the route itself with stand-in parts: no engine, no network. Where the computer has no flock (Windows, macOS) a stand-in lock takes its place
async function routes(over={}){
 const cp=(await import('node:child_process')).default,{syncBuiltinESMExports}=await import('node:module');
 if(cp.spawnSync('flock',['--version']).error){const was=cp.spawn;cp.spawn=(f,a,o)=>f==='flock'?was(process.execPath,['-e',"process.stdout.write('locked');process.stdin.on('data',()=>{}).on('end',()=>process.exit(0))"],o):was(f,a,o);syncBuiltinESMExports()}
 process.env.HERMES_HOME=path.join(box,'hh'); // agentops.mjs reads it when it is first loaded, which is here
 const {createChannelsRoutes}=await import('../app/channels-routes.mjs');
 const h=createChannelsRoutes({HERMES_HOME:path.join(box,'hh'),DASH:{origin:'http://engine'},DASH_TOKEN:'t',listAllProfiles:async()=>['default','agent-a'],users:{isAdmin:u=>u.admin,gate:(u,p,m,q,a)=>u.may===a?null:'no'},
  pairingDir:home=>path.join(home,'platforms','pairing'),envQueue:(f,fn)=>fn(),readBody:async r=>JSON.stringify(r.body),send:(res,status,json)=>Object.assign(res,{status,json}),...over});
 return async(p,body,u={admin:true,name:'x'})=>{const res={};await h({method:'POST',body},res,'/ui/channels/'+p,new URL('http://x'),u);return res}}
test('Decline touches only that one person on that one channel of that one agent',async()=>{
 const dir=a=>a==='default'?path.join(box,'hh','platforms','pairing'):path.join(box,'hh','profiles',a,'platforms','pairing');
 const two={k1:{user_id:'111',user_name:'Ana',created_at:1,hash:'h'},k2:{user_id:'222',user_name:'Ben',created_at:2,hash:'i'}};
 for(const a of ['default','agent-a']){await mkdir(dir(a),{recursive:true});for(const pf of ['telegram','slack'])await writeFile(path.join(dir(a),pf+'-pending.json'),JSON.stringify(two));await writeFile(path.join(dir(a),'telegram-approved.json'),'{"333":{}}')}
 const read=async(a,f)=>JSON.parse(await readFile(path.join(dir(a),f),'utf8'));
 const real=globalThis.fetch;let lists=[];const asked=[];globalThis.fetch=async(u,o)=>{asked.push((o?.method||'GET')+' '+u);return new Response(JSON.stringify({pending:lists,approved:[]}))};
 try{
  const post=await routes();
  let r=await post('decline-person',{agent:'agent-a',platform:'telegram',id:'111'},{may:'agent-a'});
  assert.equal(r.status,200,JSON.stringify(r.json));assert.deepEqual(await read('agent-a','telegram-pending.json'),{k2:two.k2});
  assert.deepEqual(await read('agent-a','slack-pending.json'),two);assert.deepEqual(await read('default','telegram-pending.json'),two);assert.deepEqual(await read('agent-a','telegram-approved.json'),{333:{}});
  assert.deepEqual(asked,['GET http://engine/api/pairing?profile=agent-a'],'nothing is sent, the engine is only asked');
  r=await post('decline-person',{agent:'default',platform:'telegram',id:'111'},{may:'agent-a'});assert.equal(r.status,403);assert.deepEqual(await read('default','telegram-pending.json'),two);
  lists=[{platform:'telegram',user_id:'999'}];r=await post('decline-person',{agent:'agent-a',platform:'telegram',id:'999'});assert.equal(r.status,502,'it says so when the engine still lists them');
  await writeFile(path.join(dir('agent-a'),'telegram-pending.json'),'[1,2');lists=[];r=await post('decline-person',{agent:'agent-a',platform:'telegram',id:'222'});
  assert.equal(r.status,500);assert.equal(await readFile(path.join(dir('agent-a'),'telegram-pending.json'),'utf8'),'[1,2','a list that cannot be read is left as it is');
 }finally{globalThis.fetch=real}
});
test('Test the Token asks only the service the token belongs to, with calls that read, and says what it found',async()=>{
 const real=globalThis.fetch,said=[];let ans={};const log=console.log,logs=[];console.log=(...a)=>logs.push(a.join(' '));
 globalThis.fetch=async(u,o={})=>{said.push([String(u),o.headers?.authorization||'']);const a=ans[String(u).split('/').pop()];if(!a)throw new TypeError('fetch failed '+u);return new Response(JSON.stringify(a.j),{status:a.s||200})};
 try{
  const post=await routes(),tg='123456789:'+'Ab'.repeat(18);
  ans={getMe:{j:{ok:true,result:{username:'made_up_bot'}}}};let r=await post('test-token',{platform:'telegram',token:tg});assert.deepEqual(r.json,{ok:true,account:'@made_up_bot',message:'The token works. The bot is @made_up_bot.'});
  assert.deepEqual(said.map(x=>new URL(x[0]).host),['api.telegram.org']);
  ans={getMe:{s:401,j:{ok:false}}};r=await post('test-token',{platform:'telegram',token:tg});assert.equal(r.json.ok,false);assert.match(r.json.message,/refused the token/);
  ans={};r=await post('test-token',{platform:'telegram',token:tg});assert.match(r.json.message,/did not answer/);assert.ok(!JSON.stringify(r.json).includes(tg));
  said.length=0;const xb='xoxb-'+'1'.repeat(20),xa='xapp-'+'2'.repeat(20);
  ans={'auth.test':{j:{ok:true,team:'Made Up'}},'apps.connections.open':{j:{ok:false,error:'missing_scope'}}};r=await post('test-token',{platform:'slack',token:xb,app:xa});assert.equal(r.json.ok,false);assert.match(r.json.message,/refused the app token/);
  assert.deepEqual(said,[['https://slack.com/api/auth.test','Bearer '+xb],['https://slack.com/api/apps.connections.open','Bearer '+xa]]);
  said.length=0;r=await post('test-token',{platform:'telegram',token:tg},{may:'agent-a'});assert.equal(r.status,403);assert.equal(said.length,0,'a member who may edit an agent tests nothing either');
  assert.ok(!logs.some(l=>l.includes(tg)||l.includes(xb)||l.includes(xa)));
 }finally{globalThis.fetch=real;console.log=log}
});
