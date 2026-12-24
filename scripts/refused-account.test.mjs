// A Claude account that Claude itself refuses: its plan ended or a payment is due (24 Dec 2026: one such account kept six agents for 13 hours. Every run
// failed with 403 while Models said "In use, 2%", nothing moved them and nothing was reported).
import test from 'node:test';import assert from 'node:assert/strict';import {mkdtemp,mkdir,writeFile,readFile} from 'node:fs/promises';import {readFileSync} from 'node:fs';import {tmpdir} from 'node:os';import path from 'node:path';
import {accountStates} from '../app/account-state.mjs';
import {planGroups,stepAgent} from '../app/account-pools.mjs';
import {resolveStep} from '../app/need-action.mjs';
// the pages read the browser's own storage when they load
globalThis.localStorage??={getItem:()=>null,setItem(){},removeItem(){}};
const {accountWords}=await import('../app/v3/pages/chat-bell.js');
const {selfTitle}=await import('../app/v3/pages/health.js');
const {sources,repairBtn,isRefused}=await import('../app/v3/pages/models.js');

const REFUSED='{"type":"error","error":{"type":"permission_error","message":"OAuth authentication is currently not allowed for this organization.","details":{"error_code":"oauth_not_allowed_for_organization"}}}';
const cred=(t)=>JSON.stringify({claudeAiOauth:{accessToken:t,refreshToken:'r',expiresAt:Date.now()+3600e3,subscriptionType:'max'}});

test('agents leave a refused account at the next check, it is on the list of accounts that need a person, and it comes back by itself once it is paid',async()=>{
 const HOME=await mkdtemp(path.join(tmpdir(),'refused-')),H=path.join(HOME,'.hermes'),two=path.join(HOME,'.claude-accounts','two');process.env.HOME=HOME;process.env.USERPROFILE=HOME;process.env.HERMES_HOME=H;process.env.CLAUDE_BIN='/bin/false';
 for(const d of [path.join(HOME,'.claude'),two,H,path.join(HOME,'data')])await mkdir(d,{recursive:true});
 await writeFile(path.join(HOME,'.claude','.credentials.json'),cred('main'));await writeFile(path.join(two,'.credentials.json'),cred('two'));
 await writeFile(path.join(HOME,'data','accounts.json'),JSON.stringify({accounts:[{id:'two',label:'Two',dir:two}],assign:{default:'two'},auto:{on:true,threshold:99},priority:[{key:'claude:two',model:''},{key:'claude:main',model:''}],
  events:[]}));
 let paid=false,asked=0;const real=globalThis.fetch;
 globalThis.fetch=async(u,o)=>{const is=k=>String(u).includes(k),t=String(o?.headers?.authorization||'').slice(7);
  if(is('/api/oauth/usage')){if(t==='two'&&!paid){asked++;return new Response('{}',{status:429,headers:{'retry-after':'278'}})}return new Response(JSON.stringify({five_hour:{utilization:2},seven_day:{utilization:2}}),{status:200})}
  if(is('/v1/messages'))return new Response(REFUSED,{status:403});return real(u,o)};
 try{const {createAccounts}=await import('../app/accounts.mjs');const acc=createAccounts(path.join(HOME,'data'),{codeRoot:path.join(HOME,'code')}),b=acc.backup;
  const d=await b.load(),acct=b.all(d).find(a=>a.id==='two');assert.ok(acct,'the second account is read');
  const v=await b.details(acct);assert.equal(v.refused,true);assert.equal(v.signedIn,true,'its sign-in is fine');assert.ok(!v.usage,'no old numbers');assert.match(v.usageError,/plan has ended or a payment is due/);
  await b.details(acct);assert.equal(asked,1,'asked again after ten minutes, not on every read');
  assert.equal(accountStates({claude:[{key:'claude:two',v}]})['claude:two'],'dead');
  // paid again: the next question after the ten minutes finds it working, with its real numbers
  await new Promise(r=>setTimeout(r,300));const next=()=>createAccounts(path.join(HOME,'data'),{codeRoot:path.join(HOME,'code')}).backup;   // as after a restart: the verdict is kept in the file
  assert.equal((await next().details(acct)).refused,true);assert.equal(asked,1);
  paid=true;const now=Date.now;Date.now=()=>now()+11*60e3;try{const w=await next().details(acct);assert.ok(!w.refused);assert.equal(w.usage?.week?.used,2);assert.ok(!w.usageError)}finally{Date.now=now}
  const src=await readFile(new URL('../app/accounts.mjs',import.meta.url),'utf8');
  assert.match(src,/if\(!v\.signedIn\|\|v\.refused\)return 100/,'no room: the automatic switch moves its agents and brings none back');
  assert.match(src,/back\(k\);else out\(k,[^;]*v\.signedIn\?'refused':undefined\)/,'on the list Health and the bell read');
 }finally{globalThis.fetch=real}});

test('an account with no room is left, also by an agent a person put on it by hand',()=>{
 const key=k=>({key:'claude:'+k,model:''}),groups=planGroups([{id:'c',kind:'claude',pool:true,mode:'order',members:[key('two'),key('three')]}]);
 const state=e=>({key:e.key,used:e.key==='claude:two'?100:8,sess:null,week:null,agents:0,held:false});
 for(const pin of [null,{hand:true,at:1}]){
  const {cands}=stepAgent({pin,moved:null,now:Date.now(),plan:{groups,at:0,cur:'claude:two',state,curState:state(key('two')),th:99,backAt:80,on:true,back:true,idle:false,serves:()=>true,upConfirmed:()=>false}});
  assert.equal(cands[0]?.entry.key,'claude:three',JSON.stringify(pin))}});

test('every page says the same: paying helps, signing in again does not',()=>{
 const a={key:'claude:two',name:'Max Account 4',state:'refused'};
 assert.deepEqual(accountWords(a),{title:'Claude refuses the Max Account 4 Claude account',text:'Its plan ended or a payment is due. Its agents move to the next account that works',tone:'neg'});
 assert.equal(selfTitle({kind:'account',title:'Max Account 4: plan ended or payment due',account:a}),'Claude refuses the Claude account “Max Account 4”');
 assert.match(readFileSync(new URL('../app/bottlenecks.mjs',import.meta.url),'utf8'),/a\.state==='refused'\?': plan ended or payment due'/);
 assert.deepEqual(resolveStep({what:'ai-account',id:'claude:two'},{},{accounts:[{key:'claude:two',name:'Max Account 4',state:'dead',refused:true}]}),{place:'accounts'},'no sign-in button for it');
 const s=sources({accounts:[{id:'two',label:'Max Account 4',signedIn:true,refused:true,usage:null}],states:{'claude:two':'dead'},providers:[]},[],{admin:true}).find(x=>x.key==='claude:two');
 assert.ok(isRefused(s));assert.equal(s.ok,false);assert.match(repairBtn(s,true),/href="https:\/\/claude\.ai\/settings\/billing"/);assert.doesNotMatch(repairBtn(s,true),/Sign In Again/)});

test('Models draws again after every save, and one press still opens one menu',()=>{
 const s=readFileSync(new URL('../app/v3/pages/models.js',import.meta.url),'utf8').replace(/\r\n/g,'\n'),wire=s.slice(s.indexOf('function wire()'),s.indexOf('// drag a row (or a whole pool)'));
 assert.match(wire,/clicks\?\.abort\(\); clicks = new AbortController\(\);/);assert.match(wire,/el\.addEventListener\('click', [\s\S]*\}, \{ signal: clicks\.signal \}\);\s*$/)});
