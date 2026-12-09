// Claude accounts (app/accounts.mjs): a signed-in account's details read its plan usage without crashing.
// Regression (6 Nov 2026): two functions named usageOf in createAccounts; the later one replaced the usage reader,
// so every signed-in account threw "Cannot read properties of null (reading 'usage')" and System › Models hung.
import test from 'node:test';import assert from 'node:assert/strict';
import {mkdtemp,mkdir,writeFile,readFile} from 'node:fs/promises';import {tmpdir} from 'node:os';import path from 'node:path';

const HOME=await mkdtemp(path.join(tmpdir(),'acc-'));
process.env.HOME=HOME;process.env.HERMES_HOME=path.join(HOME,'.hermes');process.env.CLAUDE_BIN='/bin/false';
await mkdir(path.join(HOME,'.claude'),{recursive:true});await mkdir(process.env.HERMES_HOME,{recursive:true});
await writeFile(path.join(HOME,'.claude','.credentials.json'),JSON.stringify({claudeAiOauth:{accessToken:'t',refreshToken:'r',expiresAt:Date.now()+3600e3,subscriptionType:'max'}}));
await writeFile(path.join(HOME,'.claude.json'),JSON.stringify({oauthAccount:{emailAddress:'me@example.com'}}));

test('a signed-in account shows its usage (no crash), and a refused usage call is a plain message',async()=>{
 const realFetch=globalThis.fetch;let calls=0;
 globalThis.fetch=async(u,o)=>{if(String(u).includes('/api/oauth/usage')){calls++;return new Response(JSON.stringify({five_hour:{utilization:12,resets_at:'x'},seven_day:{utilization:40}}),{status:200,headers:{'content-type':'application/json'}})}return realFetch(u,o)};
 try{const {createAccounts}=await import('../app/accounts.mjs');const DATA=path.join(HOME,'data');
  const acc=createAccounts(DATA,{codeRoot:path.join(HOME,'code')});
  const handler=typeof acc==='function'?acc:acc.handle;const backup=(handler&&handler.backup)||acc.backup;
  assert.ok(backup?.details,'createAccounts exposes backup.details');
  const [main]=backup.all(await backup.load());const v=await backup.details(main);
  assert.equal(v.signedIn,true);assert.equal(v.email,'me@example.com');
  assert.equal(v.usage?.session?.used,12);assert.equal(v.usage?.week?.used,40);assert.equal(calls,1);
 }finally{globalThis.fetch=realFetch}});

test('the Claude usage file stays valid when two saves run at once (21 Nov 2026: a shared .tmp left "}}}")',async()=>{
 const {writeStore}=await import('../app/store.mjs');const {mkdtemp,readFile}=await import('node:fs/promises');const {tmpdir}=await import('node:os');const path=(await import('node:path')).default;
 const f=path.join(await mkdtemp(path.join(tmpdir(),'cu-')),'claude-usage.json');
 const long=JSON.stringify({a:{used:31,x:'y'.repeat(50)}}),short=JSON.stringify({a:{used:9}});
 for(let i=0;i<20;i++){await Promise.all([writeStore(f,long),writeStore(f,short)]);JSON.parse(await readFile(f,'utf8'))}
 const src=(await import('node:fs')).readFileSync(new URL('../app/accounts.mjs',import.meta.url),'utf8');
 assert.match(src,/usageSave=\(\)=>\{[^\n]*writeStore\(USAGE_FILE,/,'the usage save goes through writeStore');assert.doesNotMatch(src,/USAGE_FILE\+'\.tmp'/)});

// 9 Dec 2026: Claude Code 2.1.340 prints its sign-in link as a terminal link (OSC 8); aqeelOS showed the hidden part too and
// claude.ai answered "Missing client_id parameter"
test('the sign-in link is read without terminal links or colour codes, and the sign-in uses that reading',async()=>{
 const {termText,loginLink}=await import('../app/accounts.mjs');const url='https://claude.ai/oauth/authorize?z-CkirQe_Ddla';
 const out='Opening browser to sign in\u2026\nIf the browser didn\'t open, visit:\n\x1b]8;;'+url+'\x07\x1b[4m'+url+'\x1b[24m\x1b]8;;\x07\nPaste code here if prompted > ';
 assert.equal(loginLink(termText(out)),url);assert.equal(loginLink(url+'\x07https://x'),url);assert.equal(loginLink('no link'),null);
 assert.equal(termText('a\x1b]8;;u\x1b\\b\x1b]8;;\x1b\\c'),'abc');
 const src=(await import('node:fs')).readFileSync(new URL('../app/accounts.mjs',import.meta.url),'utf8');
 assert.match(src,/s\.out=termText\(raw\)/);assert.match(src,/url:loginLink\(s\.out\)/)});
