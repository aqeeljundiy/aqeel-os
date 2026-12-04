// Audit triage row 13 (4 Dec 2026): every password and code check ran scryptSync on the main thread, so each try (anyone at the
// sign-in page) held every other request for the length of a hash. The hashing is async now; because of that, the checks from the
// limit to the counting run one at a time (oneByOne in signin-guard.mjs), so tries sent all at once are each counted before the next.
import test from 'node:test';import assert from 'node:assert/strict';import {readFileSync} from 'node:fs';
import {burn,oneByOne,createSignInGuard} from '../app/signin-guard.mjs';
import {createSignInRoutes} from '../app/signin-routes.mjs';
const src=f=>readFileSync(new URL('../app/'+f,import.meta.url),'utf8');
const sleep=ms=>new Promise(r=>setTimeout(r,ms));

test('the stand-in work for a waiting account does not hold the server',async()=>{
 let ticked=false;setImmediate(()=>{ticked=true});const p=burn();assert.ok(p instanceof Promise,'burn() is async');assert.equal(ticked,false);
 await p;assert.equal(ticked,true,'another task ran while it hashed')});

test('no password or code is hashed on the main thread any more',()=>{
 for(const f of ['users.mjs','signin-guard.mjs'])assert.doesNotMatch(src(f),/scryptSync/,f);
 const s=src('server.mjs'),i=s.indexOf('function checkPassword(');assert.match(s.slice(i-6,i),/async /);assert.doesNotMatch(s.slice(i,s.indexOf('\n',i)),/scryptSync/);
 assert.match(s,/^import \{[^}\n]*\bscrypt as scryptCb\b[^}\n]*\} from 'node:crypto';$/m,'checkPassword has the async scrypt it calls')});

test('oneByOne runs one check after the other, and a failed one does not stop the next',async()=>{
 const seen=[];let n=0;const run=k=>oneByOne(async()=>{n++;assert.equal(n,1,'never two at once');seen.push(k);await sleep(2);n--;if(k===1)throw new Error('x')});
 const r=await Promise.allSettled([0,1,2,3].map(run));assert.deepEqual(seen,[0,1,2,3]);assert.equal(r[1].status,'rejected');assert.equal(r[2].status,'fulfilled')});

test('20 wrong passwords sent at once: only the free tries reach the password check',async()=>{
 let checked=0;const sent=[];const guard=createSignInGuard({free:5});
 const users={loginKey:async n=>'pw:name:'+n,emailOnly:()=>false,loginNote:()=>null,login:async()=>{checked++;await sleep(5);return null}};
 const handle=createSignInRoutes({users,guard,send:(res,code)=>sent.push(code),readBody:async()=>JSON.stringify({name:'ola@example.com',password:'nope'}),clientIp:()=>'10.0.0.1',ownerCheck:()=>false,signIn:()=>({}),limited:()=>false,miss:()=>{},clear:()=>{}});
 await Promise.all(Array.from({length:20},()=>handle({method:'POST'},{},'/auth/login')));
 assert.equal(sent.length,20);assert.ok(sent.every(c=>c===401),'every try gets the wrong-password answer');
 assert.equal(checked,5,'the 6th try onwards waits, as it did when the hash blocked')});
