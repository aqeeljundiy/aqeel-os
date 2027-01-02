// The fixer setting "Push straight to main" (owner, 2 Jan 2027), with real git on temp repos: fixer-git.mjs toMain, team-settings.mjs ship
import test from 'node:test';import assert from 'node:assert/strict';
import {mkdtemp,mkdir,writeFile} from 'node:fs/promises';import {execFileSync} from 'node:child_process';import {tmpdir} from 'node:os';import path from 'node:path';
import {createFixerGit} from '../app/fixer-git.mjs';import {createIssues} from '../app/issues.mjs';import {fakeFixerSandbox} from './lib/fake-fixer-sandbox.mjs';import {cleanFixer} from '../app/team-settings.mjs';
const tmp=p=>mkdtemp(path.join(tmpdir(),p)),G=(cwd,...a)=>execFileSync('git',['-c','user.name=t','-c','user.email=t@example.com',...a],{cwd,encoding:'utf8',stdio:['ignore','pipe','pipe']}).trim();
async function world(){const bare=await tmp('bare-'),seed=await tmp('seed-'),home=await tmp('home-'),DATA=await tmp('data-');
 G(bare,'init','-q','--bare','-b','main');G(seed,'init','-q','-b','main');await mkdir(path.join(seed,'app'));await writeFile(path.join(seed,'app','a.mjs'),'one\n');await writeFile(path.join(seed,'app','b.mjs'),'two\n');
 G(seed,'add','-A');G(seed,'commit','-q','-m','first');G(seed,'push','-q',bare,'main');
 const src=path.join(home,'apps','aqeel-os-src');await mkdir(path.dirname(src),{recursive:true});G(home,'clone','-q',bare,src);
 G(src,'remote','set-url','origin','https://github.com/acme/os.git');G(src,'config','url.'+bare+'.insteadOf','https://github.com/acme/os.git');
 const calls=[],F=createFixerGit({DATA,home,token:async()=>'t0k',fetchFn:async(url,o)=>{calls.push(o.body||'');return {status:201,ok:true,json:async()=>({html_url:'https://github.com/acme/os/pull/7',number:7,node_id:'n'})}}});
 const p=await F.prepare('i1');assert.equal(p.ok,true,p.why);await writeFile(path.join(p.dir,'app','a.mjs'),'one fixed\n');assert.equal((await F.finish('i1',{message:'Fixer: a thing'})).ok,true);
 const other=async(f,s)=>{await writeFile(path.join(seed,'app',f),s);G(seed,'commit','-qam','other '+f);G(seed,'push','-q',bare,'main');return G(seed,'rev-parse','HEAD')};
 return {bare,src,F,calls,other,show:f=>G(bare,'show','main:app/'+f),head:()=>G(bare,'rev-parse','main')}}
const go=(W,direct=true)=>W.F.publish('i1',{title:'T',body:'B',direct});
test('the fix lands on main as one commit, with no pull request, and a repeat adds nothing',async()=>{const W=await world(),r=await go(W);
 assert.equal(r.state,'pushed',r.why);assert.equal(r.sha,W.head());assert.equal(r.url,'https://github.com/acme/os/commit/'+r.sha);assert.equal(W.show('a.mjs'),'one fixed');assert.equal(W.calls.length,0);
 assert.equal(G(W.bare,'log','-1','--format=%an|%s','main'),'aqeelOS fixer|Fixer: a thing');assert.equal(G(W.bare,'rev-list','--count','main'),'2');
 assert.equal((await go(W)).state,'pushed');assert.equal(G(W.bare,'rev-list','--count','main'),'2')});
test('main moved since the fix was made: both changes are kept',async()=>{const W=await world(),sha=await W.other('b.mjs','two new\n'),r=await go(W);
 assert.equal(r.state,'pushed',r.why);assert.equal(W.show('a.mjs'),'one fixed');assert.equal(W.show('b.mjs'),'two new');assert.equal(G(W.bare,'rev-parse','main^'),sha)});
test('a clash goes as a pull request and main is not touched',async()=>{const W=await world(),sha=await W.other('a.mjs','one other\n'),r=await go(W);
 assert.equal(r.state,'pr');assert.equal(W.head(),sha);assert.match(W.calls[0],/does not fit on the newest main/)});
test('GitHub refuses the push to main: a pull request instead',async()=>{const W=await world(),h=path.join(W.bare,'hooks','update');await writeFile(h,'#!/bin/sh\n[ "$1" != refs/heads/main ]\n',{mode:0o755});
 const was=W.head(),r=await go(W);assert.equal(r.state,'pr',r.why);assert.equal(W.head(),was);assert.match(W.calls[0],/refused the push/)});
test('switched off, it is a pull request as before',async()=>{const W=await world(),was=W.head(),r=await go(W,false);assert.equal(r.state,'pr');assert.equal(W.head(),was)});
test('the setting: off unless chosen, kept when another setting is saved',()=>{assert.equal(cleanFixer({}).ship,undefined);assert.equal(cleanFixer({ship:'main'}).ship,'main');assert.equal(cleanFixer({ship:'x'}).ship,'pr');assert.equal(cleanFixer({cap:5},[],{ship:'main'}).ship,'main')});
// the fixer loop (issues.mjs) with a fake git that records how it was asked to publish
async function loop(ship){const d=await tmp('is-'),asked=[];await writeFile(path.join(d,'team-policy.json'),JSON.stringify({owner:{name:'Owner',telegram:['1']},teams:[],fixer:{on:true,agent:'default',cap:20,...(ship?{ship}:{})}}));
 const git={prepare:async id=>{const dir=path.join(d,'work',id);await mkdir(dir,{recursive:true});return {ok:true,dir,branch:'fix/'+id}},hasToken:async()=>true,dirty:async()=>true,finish:async()=>({ok:true,sha:'abc1234',files:['app/x.mjs']}),diff:async()=>'d',
  publish:async(id,o)=>{asked.push(o.direct);return o.direct?{state:'pushed',sha:'def5678900',url:'https://github.com/acme/os/commit/def5678900'}:{state:'pr',url:'https://github.com/acme/os/pull/7',number:7}}};
 const launch=async o=>{await writeFile(path.join(o.dir,'out.txt'),'RESULT: '+JSON.stringify({status:'patch',summary:'guard it',proof:'ok'}));await writeFile(path.join(o.dir,'exit'),'0');return 1};
 const I=createIssues({sandbox:fakeFixerSandbox(),DATA:d,bin:'x',fixerHome:d,log:()=>{},launch,alive:async()=>false,git,codeRoots:[],tz:()=>'UTC',busy:async()=>0,apply:async()=>({ok:true}),needToken:async()=>{},tokenOk:async()=>{}});
 const r=await I.file({agent:'a1',missing:'tool server answers 500'});(await I._db()).items.find(x=>x.id===r.issue.id).sorted='code';for(let k=0;k<5;k++)await I.tick();
 return {asked,i:(await I._db()).items[0],reviews:await I.reviews()}}
test('the loop: a pushed fix waits for the update, is not listed for review and is pushed once',async()=>{const {asked,i,reviews}=await loop('main');
 assert.deepEqual(asked,[true]);assert.equal(i.state,'deploy');assert.equal(i.git.state,'pushed');assert.equal(i.git.commit,'def5678900');assert.match(i.result.summary,/On main as def5678/);assert.match(i.history[0].outcome,/pushed to main/);assert.equal(reviews.length,0)});
test('the loop without the setting opens a pull request',async()=>{const {asked,i,reviews}=await loop();assert.deepEqual(asked,[false]);assert.equal(i.git.state,'pr');assert.equal(reviews.length,1)});
