import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import {mkdir,writeFile,readFile,chmod,rm,rename} from 'node:fs/promises';
import {execFileSync} from 'node:child_process';
import {reviewGit,commitGit,publishPlan,pushGit,destination} from './git-review.mjs';
import {Workspace} from './workspace.mjs';
import {createFixer} from './git-fixer.mjs';
import {revision} from './workspace.mjs';
import {fixture,api} from './test-fixtures/git-project.mjs';

test('120 files, partial CRLF hunk, stale proof, secret, literal pathspecs and an independent staged edit',async t=>{
 const {git,put,seed,review,commit}=await fixture(t);
 await seed({'notes.txt':'first\r\nkeep\r\nlast\r\n','mine':'old'});await put('notes.txt','FIRST\r\nkeep\r\nLAST\r\n');await put('mine','my stage');git('add','--','mine');await put('mine','my disk');
 for(let i=0;i<120;i++)await put('x'+i,'new'+i);
 const names=['a b','-n','a"quote','日本語',':(glob)*','[xy]*'];for(const n of names)await put(n,n);
 await put('.env','private fixture');const r=await review();assert.equal(r.files.length,129);const pick=n=>r.files.find(f=>f.path===n);
 assert.ok(pick('mine').staged);assert.ok(pick('.env').secret);assert.doesNotMatch(JSON.stringify(r),/private fixture/);await assert.rejects(commit([pick('.env')]),/secret/i);
 await assert.rejects(commit([]),/choose/i);await assert.rejects(commit([{path:'mine'}]),/mine/);
 await put('x119','changed again');await assert.rejects(commit([pick('x119'),pick('x0')]),/x119/);assert.equal(git('rev-list','--count','HEAD').trim(),'1');
 await commit([{...pick('notes.txt'),hunks:[0]},pick('x118'),...names.map(pick)],'-m literal');
 assert.equal(git('show','HEAD:notes.txt'),'FIRST\r\nkeep\r\nlast\r\n');assert.equal(git('show',':mine'),'my stage');assert.equal(git('show','HEAD:mine'),'old');
 assert.deepEqual(git('diff','--cached','--name-only').trim(), 'mine');assert.deepEqual(git('diff-tree','--no-commit-id','--name-only','-r','-z','HEAD').split('\0').filter(Boolean).sort(),[...names,'notes.txt','x118'].sort())
});
test('initial commit, missing identity, detached HEAD, binary, rename, delete and large files',async t=>{
 const {git,file,put,review,commit}=await fixture(t);
 await put('new','contents');await put('gone','bye');const r=await review();git('config','--unset','user.email');await assert.rejects(commit(r.files),/identity|email/i);git('config','user.email','dev@example.com');await commit(r.files);
 git('checkout','--detach','-q');await rename(file('new'),file('renamed'));await rm(file('gone'));await put('image',Buffer.from([0,255]));await put('big','a'.repeat(310000));
 const plan=await review(),pick=n=>plan.files.find(f=>f.path===n);
 assert.equal(pick('renamed').from,'new');assert.match(pick('image').skipped,/binary/i);assert.match(pick('big').skipped,/large/i);assert.ok(plan.detached);
 await commit(plan.files);assert.deepEqual(git('ls-tree','--name-only','HEAD').trim().split('\n'),['big','image','renamed']);assert.equal(git('status','--porcelain'),'')
});
test('vetoes and added files stop a commit, an unstaged edit stays on disk',async t=>{
 const {git,file,put,seed,review,commit}=await fixture(t);await seed({a:'a',b:'b'});await put('a','A');await put('b','B');
 const original=git('rev-parse','HEAD'),hook=async script=>{await put('.git/hooks/pre-commit','#!/bin/sh\n'+script+'\n');await chmod(file('.git/hooks/pre-commit'),0o755)};
 const {files}=await review();await hook('echo "fixture hook error" >&2; exit 1');await assert.rejects(commit([files[0]]),/fixture hook error/);
 await hook('git add -- b');await assert.rejects(commit([files[0]]),/b changed while/);
 assert.equal(git('rev-parse','HEAD'),original);await hook('echo formatted > a');
 assert.match((await commit([files[0]])).warning,/Changed while the checks ran: a/);
 assert.equal(git('show','HEAD:a'),'A');assert.equal(git('diff','--cached','--name-only'),'');assert.equal(await readFile(file('a'),'utf8'),'formatted\n')
});
test('conflicting stages, a merge in progress and a dirty submodule are visible and protected',async t=>{
 const {git,file,put,seed,review,commit}=await fixture(t);await seed({a:'base'});
 git('clone','--quiet','--local','.',file('child'));git('update-index','--add','--cacheinfo','160000',git('rev-parse','HEAD').trim(),'child');git('commit','-qm','gitlink');await put('child/a','dirty');
 let r=await review();assert.match(r.files.find(f=>f.path==='child').skipped,/submodule/i);await assert.rejects(commit(r.files),/child/);
 const oid=git('rev-parse','HEAD:a').trim();execFileSync('git',['update-index','--index-info'],{cwd:path.dirname(file('a')),input:'0 '+oid+'\ta\n100644 '+oid+' 1\ta\n100644 '+oid+' 2\ta\n100644 '+oid+' 3\ta\n'});
 await put('.git/MERGE_HEAD',git('rev-parse','HEAD'));r=await review();assert.ok(r.files.find(f=>f.path==='a').conflict);await assert.rejects(commit(r.files),/merge|conflict/i)
});

test('workspace rejects old commit requests, keeps the index and notices hooks in a real project',async t=>{
 const f=await fixture(t);await f.seed({a:'0',b:'0'});await f.put('a','1');await f.put('b','2');const call=await api(f);
 const plan=await call('/git/compare?base=HEAD');assert.ok(plan.files[0].proof);
 await assert.rejects(call('/git/run',{action:'commit',message:'old'}),/choose|review/i);
 const r=await call('/git/run',{action:'commit-selection',message:'only a',selection:[plan.files[0]]});assert.equal(f.git('rev-parse','HEAD').trim(),r.commit);
 assert.equal(f.git('show','HEAD:b'),'0');assert.equal(f.git('status','--porcelain'),' M b\n')
});

test('push preview pins the local bare destination, branch, exact commits and remote head',async t=>{
 const f=await fixture(t);await f.seed({'one.txt':'one'});const call=await api(f);
 await assert.rejects(call('/git/run',{action:['branch'],branch:'sneak'}),/action/i);
 const plan=await call('/git?publish=push');assert.equal(plan.branch,'main');assert.equal(plan.commits.length,1);assert.equal(plan.remote,f.remote);assert.ok(plan.account);
 await f.put('one.txt','next');f.git('commit','-qam','two');
 await assert.rejects(call('/git/run',{action:'push-reviewed',proof:plan.proof}),/changed/);
 assert.equal(f.git('ls-remote','--heads','origin'),'');
 const next=await call('/git?publish=push');assert.equal(next.commits.length,2);
 await call('/git/run',{action:'push-reviewed',proof:next.proof});
 assert.equal(f.git('ls-remote','--heads','origin').split('\t')[0],f.git('rev-parse','HEAD').trim());
 await assert.rejects(call('/git/run',{action:'push-reviewed',proof:next.proof}),/changed|nothing/i)
});

for(const push of [false,true])test(push?'automatic fixes push only the new commit to an explicitly approved destination':'automatic fixes use the opting-in pairing and model, record only their edits and wait before a push',async t=>{
 const f=await fixture(t);await f.seed({a:'initial',b:'other'});await f.put('b','staged');f.git('add','--','b');
 const gh=f.file('.git/fixture-gh');await writeFile(gh,'#!/bin/sh\necho \'{"number":1,"headRefName":"main","headRefOid":"'+f.git('rev-parse','HEAD').trim()+'","state":"OPEN","statusCheckRollup":[{"name":"Unit","conclusion":"FAILURE"}]}\'\n');await chmod(gh,0o755);
 let tick,dispatch,stream,paired='first',enabled=true;const requests=[],interval=globalThis.setInterval;
 t.mock.method(globalThis,'setInterval',(fn,ms,...args)=>{if(ms===180000){tick=fn;return {unref(){}}}return interval(fn,ms,...args)});
 const aqeelos={serve:x=>{dispatch=x.work},autoUpdate(){},state:async()=>({paired:true,device:paired,user:'fixture'}),engine:async()=>{},reportUsage:async()=>{},
  agentModel:async(agent,act,options)=>{assert.ok(options.fresh);return {engine:true,engineModels:enabled?[{provider:'demo',models:['kite'],efforts:{kite:['low']}}]:[]}},
  engineRun:async body=>{requests.push(body);return new Response(new ReadableStream({start(controller){stream=controller}}))}};
 const call=await api(f,{aqeelos,status:async()=>({ready:true}),findExecutable:async n=>n==='git'?'git':n==='gh'?gh:null});
 if(push)f.git('--git-dir='+f.remote,'fetch','--quiet','--',f.cwd,'HEAD:refs/heads/main');
 const set=settings=>call('/project/update',{settings:{...settings,autofix:true},fix:{push:false}});
 await assert.rejects(set({}),/model/i);await assert.rejects(set({provider:'claude',model:'demo::kite'}),/model/i);
 const settings={provider:'aqeelos',model:'demo::kite|low',mode:'ask'};
 if(push){
  await assert.rejects(call('/project/update',{settings:{...settings,autofix:true},fix:{push:true}}),/review/i);
  const plan=await call('/git?publish=push');
  await call('/project/update',{settings:{...settings,autofix:true},fix:{push:true,proof:plan.proof}})}
 else await set(settings);
 paired='second';await tick();assert.equal(requests.length,0);await assert.rejects(call('/git'),/access changed/i);
 paired='first';assert.match((await call('/git')).fix.last,/account|pairing/);
 enabled=false;await tick();await tick();assert.equal(requests.length,0);assert.match((await call('/git')).fix.last,/model/i);
 enabled=true;const running=tick();
 const until=async fn=>{for(let i=0;i<300;i++){const x=await fn();if(x)return x;await new Promise(r=>setTimeout(r,15))}assert.fail('helper timeout')};
 await until(()=>stream);assert.equal(requests.length,1);assert.equal(requests[0].model,'kite');
 const bridge=(tool,path='a')=>dispatch({kind:'bridge',run:requests[0].bridge,tool,args:{path,content:'fixed',command:'echo no'}});
 assert.equal((await bridge('project_run')).state,'failed');assert.equal((await bridge('project_read')).state,'done');const write=bridge('project_write');
 const {projects}=await call('/list'),chat=projects.find(x=>x.path===f.cwd).chats[0],run=await until(async()=>{const x=await call('/agent?id='+chat.run);return x.events?.find(e=>e.type==='approval')});
 await call('/agent/decide',{id:chat.run,approval:run.key,decision:'accept'});assert.equal((await write).state,'done');
 await f.put('late','written during the run');
 for(const path of ['b','late']){
  assert.equal((await bridge('project_read',path)).state,'done');const edit=bridge('project_write',path);
  const answer=await Promise.race([edit,new Promise(ok=>setTimeout(()=>ok({state:'awaiting approval'}),500))]);
  assert.equal(answer.state,'failed');assert.match(answer.text,/other edits/)}
 stream.enqueue(new TextEncoder().encode('data: {"type":"run.completed"}\n\n'));stream.close();await running;
 assert.equal(f.git('show','HEAD:a'),'fixed');assert.equal(f.git('show','HEAD:b'),'other');assert.equal(f.git('show',':b'),'staged');
 if(push){
  assert.equal(f.git('ls-remote','--heads','origin').split('\t')[0],f.git('rev-parse','HEAD').trim());
  assert.match((await call('/git')).fix.last,/Pushed/)}
 else assert.equal(f.git('ls-remote','--heads','origin'),'');
 assert.match((await call('/git')).fix.last,/push/i)
});

test('three task copies edit the same path concurrently and independently, without force removal',async t=>{
 const f=await fixture(t);await f.seed({'src.txt':'original'});const call=await api(f),base=await call('/git');
 assert.equal(base.head,f.git('rev-parse','HEAD').trim());assert.equal(base.branch,'main');
 const make=branch=>call('/git/worktree',{branch,base:base.head,from:base.branch});
 await assert.rejects(make('-bad'),/branch/);
 const copies=await Promise.all(['first','second','third'].map(make));assert.equal(new Set(copies.map(w=>w.path)).size,3);
 await Promise.all(copies.map((w,i)=>writeFile(path.join(w.path,'src.txt'),'copy '+i)));
 const diffs=await Promise.all(copies.map(w=>call('/git/compare?base=HEAD',null,w.id)));
 for(const [i,d] of diffs.entries()){
  assert.equal(d.files.length,1);assert.equal(d.files[0].before,'original');assert.equal(d.files[0].after,'copy '+i);
  assert.equal(d.branch,['first','second','third'][i]);assert.equal(d.head,base.head)}
 assert.equal(await readFile(f.file('src.txt'),'utf8'),'original');
 await f.put('src.txt','new base');f.git('commit','-qam','advance');await assert.rejects(make('stale'),/changed/);
 const [one,two,three]=copies,remove=(w,data)=>call('/git/worktree/remove',data,w.id);
 await assert.rejects(remove(one,{force:true}),/review|preview/i);
 const plan=await remove(one,{preview:true});assert.ok(plan.files.includes('src.txt'));
 assert.equal((await remove(one,{proof:plan.proof})).archived,true);assert.equal(await readFile(path.join(one.path,'src.txt'),'utf8'),'copy 0');
 await call('/git/run',{action:'commit-selection',selection:diffs[1].files,message:'unpublished'},two.id);
 const unpushed=await remove(two,{preview:true});assert.match(unpushed.commits.join(' '),/unpublished/);
 await remove(two,{proof:unpushed.proof});assert.equal(f.git('show','second:src.txt'),'copy 1');
 await writeFile(path.join(three.path,'src.txt'),'original');const clean=await remove(three,{preview:true});
 await writeFile(path.join(three.path,'other'),'new');await assert.rejects(remove(three,{proof:clean.proof}),/changed/);
 assert.equal(await readFile(path.join(three.path,'other'),'utf8'),'new');
 await assert.rejects(call('/project/delete',{}),/copies/i)
});

test('a push works with an SSH key or a sign-in saved on the computer, names which one, and hides a token',async t=>{
 const at=destination;
 assert.deepEqual([at('git@github.com:demo/shop.git'),at('https://github.com/demo/shop'),at('https://demo:token@gitlab.example/demo/shop.git')].map(x=>[x.account,x.label,x.github||'']),[
  ['SSH key for github.com','ssh://github.com/demo/shop.git','demo/shop'],
  ['Sign-in saved on this computer for github.com','https://github.com/demo/shop','demo/shop'],
  ['Sign-in in the address for gitlab.example','https://gitlab.example/demo/shop.git','']]);
 for(const bad of ['http://example.invalid/x','ext::sh -c x','-oProxyCommand=x','file:///tmp/x'])assert.throws(()=>at(bad),/HTTPS or SSH/,bad);
 const f=await fixture(t);await f.seed({'one.txt':'one'});
 // stands in for ssh: runs the Git command here, against the bare fixture, without a network
 const ssh=f.file('.git/fixture-ssh');await writeFile(ssh,'#!/bin/sh\nfor c; do :; done\neval "$c"\n');await chmod(ssh,0o755);
 f.git('remote','set-url','origin','git@github.com:'+f.remote);f.git('config','core.sshCommand',ssh);
 const {opts}=f,plan=await publishPlan(opts);
 assert.equal(plan.account,'SSH key for github.com');assert.equal(plan.commits.length,1);
 await pushGit(opts,plan.proof);assert.equal(f.git('--git-dir='+f.remote,'rev-parse','main').trim(),f.git('rev-parse','HEAD').trim());
 // the project asks for one account, and this sign-in has no name to compare
 f.git('remote','set-url','origin','git@github.com:demo/shop.git');
 await assert.rejects(publishPlan({...opts,account:'demo'}),/set to push as demo/)
});
test('a project inside a bigger repository says which folder to open instead of showing its files as new',async t=>{
 const f=await fixture(t);await mkdir(f.file('apps/web'),{recursive:true});await f.seed({'apps/web/page.txt':'1'});await f.put('apps/web/page.txt','2');
 await assert.rejects(reviewGit({...f.opts,cwd:f.file('apps/web'),base:'HEAD'}),/bigger repository/)
});

for(const scenario of ['saved','created','recovered','after commit','identity','old consent','formatted'])test('automatic publication stops for '+scenario,async t=>{
 const f=await fixture(t);await f.seed({a:'initial'});const old=f.git('rev-parse','HEAD').trim(),gh=f.file('.git/fake-gh'),name=scenario==='created'?'new':'a';
 f.git('--git-dir='+f.remote,'fetch','--quiet','--',f.cwd,'HEAD:refs/heads/main');
 const reply={number:1,headRefName:'main',headRefOid:old,state:'OPEN',statusCheckRollup:[{conclusion:'FAILURE'}]};
 const respond=async()=>f.put('.git/fake-gh',"#!/bin/sh\necho '"+JSON.stringify(reply)+"'\n");
 await respond();await chmod(gh,0o700);
 if(scenario==='formatted'){
  await f.put('.git/hooks/pre-commit','#!/bin/sh\nprintf "fixed;" > a\ngit add -- a\n');await chmod(f.file('.git/hooks/pre-commit'),0o700)}
 if(scenario==='identity'){
  await f.put('.git/ssh','#!/bin/sh\nfor command; do :; done\neval "$command"\n');await chmod(f.file('.git/ssh'),0o700);
  f.git('config','core.sshCommand',f.file('.git/ssh'));f.git('remote','set-url','origin','one@fixture.example:'+f.remote)}
 if(scenario==='after commit'){
  await f.put('.git/fake-gh',`#!/bin/sh
if test "$(git rev-parse HEAD)" = "${old}"; then echo '${JSON.stringify(reply)}'; else echo '{}'; fi
`)}
 const store=await new Workspace(path.join(f.root,'data')).init(),p=await store.addFolder(f.cwd,{git:true});
 if(['saved','created'].includes(scenario)){
  const capture=store.snapshot.bind(store);t.mock.method(store,'snapshot',async id=>{await f.put(name,'editor');return capture(id)})}
 const aqeelos={state:async()=>({paired:true,device:'one',user:'demo'}),agentModel:async()=>({engine:true,engineModels:[{provider:'demo',models:['kite']}]})};
 const fixer=createFixer({store,aqeelos,pairedIdentity:()=>1,busy:()=>false,gitOptions:()=>({...f.opts,gh}),checkModel:()=>{},sendTurn:async({chatId},{allowEdit})=>{
  const run={state:'complete',turnId:'turn',versions:[]},expected=revision(await readFile(f.file(name)));
  await allowEdit(run,name,expected);
  run.versions.push(await store.change(p.id,[{path:name,content:'fixed',expected}],'fix',{chatId,turnId:run.turnId}));
  if(scenario==='recovered'){reply.statusCheckRollup=[];await respond()}
  return run}});
 p.settings={autofix:true,provider:'aqeelos',model:'demo::kite'};
 const plan=await publishPlan(f.opts);p.fix=await fixer.configure(p,p.settings,{push:true,proof:plan.proof});
 assert.ok(store.state.fixDestinations[p.id]);assert.ok(!JSON.stringify([p,plan]).includes(store.state.fixDestinations[p.id]));
 if(scenario==='identity')f.git('remote','set-url','origin','two@fixture.example:'+f.remote);
 if(scenario==='old consent')delete store.state.fixDestinations;
 await fixer.tick();assert.equal(f.git('--git-dir='+f.remote,'show','main:a'),'initial');
 const early=['saved','created','recovered'].includes(scenario);
 assert.equal(f.git('show','HEAD:a'),early?'initial':scenario==='formatted'?'fixed;':'fixed');assert.match(p.fix.last,/review/i);
 if(scenario==='formatted')assert.match(p.fix.last,/is ready. Review and push it/);
 if(['saved','created'].includes(scenario))assert.equal(await readFile(f.file(name),'utf8'),'editor')
});

test('a partial commit preserves the parent mode until the executable change is selected',async t=>{
 const f=await fixture(t);await f.seed({a:'a\nkeep\nz\n'});await f.put('a','A\nkeep\nZ\n');await chmod(f.file('a'),0o755);
 const [first]=(await f.review()).files;assert.deepEqual(first.mode,{before:'100644',after:'100755'});
 await f.commit([{...first,hunks:[0]}]);assert.match(f.git('ls-tree','HEAD','a'),/^100644/);assert.equal(f.git('show','HEAD:a'),'A\nkeep\nz\n');
 const [next]=(await f.review()).files;
 await commitGit(f.opts,{message:'mode only',selection:[{path:'a',proof:next.proof,hunks:[],mode:true}]});
 assert.match(f.git('ls-tree','HEAD','a'),/^100755/);assert.equal(f.git('show','HEAD:a'),'A\nkeep\nz\n');assert.equal(await readFile(f.file('a'),'utf8'),'A\nkeep\nZ\n')
});
