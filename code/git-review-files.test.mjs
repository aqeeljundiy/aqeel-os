import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import {mkdir,realpath,writeFile,readFile,chmod,rm,rename} from 'node:fs/promises';
import {execFileSync} from 'node:child_process';
import {reviewGit,commitGit,publishPlan,pushGit,destination} from './git-review.mjs';
import {Workspace} from './workspace.mjs';
import {fixture,api,withHook} from './test-fixtures/git-project.mjs';

test('relative virtualenv formatter commits a full file, signed by Git',async t=>{
 const f=await withHook(t,'.venv/bin/format\ngit add -- src.js');
 await mkdir(f.file('.venv/bin'),{recursive:true});await f.put('.venv/bin/format','#!/bin/sh\nsed \'s/second/second;/\' src.js > temp && mv temp src.js\n');await chmod(f.file('.venv/bin/format'),0o755);
 const key=f.file('.git/sign');execFileSync('ssh-keygen',['-q','-t','ed25519','-f',key,'-N','','-C','test@example.com'],{env:f.opts.env});
 await f.put('.git/allowed','test@example.com '+await readFile(key+'.pub','utf8'));
 for(const [k,v] of Object.entries({'gpg.format':'ssh','user.signingkey':key,'gpg.ssh.allowedSignersFile':f.file('.git/allowed'),'commit.gpgsign':'true'}))f.git('config',k,v);
 await f.commit([(await f.review()).files.find(x=>x.path==='src.js')]);assert.equal(f.git('show','HEAD:src.js'),'second;\nkeep\nPRIVATE\n');assert.equal(f.git('log','-1','--format=%G?').trim(),'G');
 assert.equal(await f.store.previous(f.p.versions[0].id,'src.js'),'second\nkeep\nPRIVATE\n')
});
test('lint-staged re-add cannot take unchecked hunks or the separate stage',async t=>{
 const f=await withHook(t,'git diff --cached --check\ngit add -- src.js');
 await f.put('notes.txt','mine');f.git('add','--','notes.txt');await f.put('notes.txt','later');await assert.rejects(f.part(),/tick all/);
 assert.equal(f.git('show','HEAD:src.js'),'first\nkeep\nlast\n');await f.put('.git/hooks/pre-commit','#!/bin/sh\ngit diff -- src.js | grep PRIVATE\n');await f.part();
 assert.equal(f.git('show','HEAD:src.js'),'second\nkeep\nlast\n');assert.equal(f.git('show',':notes.txt'),'mine');assert.equal(await readFile(f.file('src.js'),'utf8'),'second\nkeep\nPRIVATE\n')
});
test('workspace links and generated files are real, undo restores the dirty library',async t=>{
 const f=await withHook(t,'echo generated > node_modules/lib/entry.js\necho new > generated.txt');
 await mkdir(f.file('node_modules'));await mkdir(f.file('lib'));await (await import('node:fs/promises')).symlink('../lib',f.file('node_modules/lib'));
 await f.put('lib/entry.js','base');f.git('add','--','lib/entry.js');f.git('-c','core.hooksPath=/dev/null','commit','-qm','library');await f.put('lib/entry.js','my work');
 const result=await f.part();assert.match(result.warning,/lib\/entry.js.*Versions/);assert.equal(f.git('show','HEAD:lib/entry.js'),'base');assert.equal(await readFile(f.file('lib/entry.js'),'utf8'),'generated\n');
 const v=f.p.versions[0];assert.equal(await f.store.previous(v.id,'lib/entry.js'),'my work');assert.equal(await f.store.previous(v.id,'generated.txt'),null);
 const plan=await f.store.planRestore(f.p.id,[v],v.id);await f.store.applyPlan(f.p.id,plan,{token:plan.token,paths:v.files},'Undo',()=>{});
 assert.equal(await readFile(f.file('lib/entry.js'),'utf8'),'my work');await assert.rejects(readFile(f.file('generated.txt')),/ENOENT/)
});
test('a hook that adds another file rolls back only its own commit and preserves both edits',async t=>{
 const f=await withHook(t,'echo output > notes.txt\ngit add -- notes.txt');await f.put('notes.txt','mine');
 const head=f.git('rev-parse','HEAD');await assert.rejects(f.part(),/notes.txt/);assert.equal(f.git('rev-parse','HEAD'),head);assert.equal(f.git('diff','--cached','--name-only'),'');
 assert.equal(await readFile(f.file('notes.txt'),'utf8'),'output\n');assert.equal(await f.store.previous(f.p.versions[0].id,'notes.txt'),'mine');
 assert.equal((await f.store.planRestore(f.p.id,f.p.versions,f.p.versions[0].id)).files[0].selected,false)
});
for(const step of ['hook','verify','ready','published'])test('restart at '+step+' preserves staging and a complete commit or none',async t=>{
 const f=await withHook(t,'true');await f.put('notes.txt','stage');f.git('add','--','notes.txt');
 const child=`
  import {commitGit,reviewGit} from ${JSON.stringify(new URL('./git-review.mjs',import.meta.url).href)};
  import {Workspace} from ${JSON.stringify(new URL('./workspace.mjs',import.meta.url).href)};
  import fs from 'node:fs';import {syncBuiltinESMExports} from 'node:module';
  const store=await new Workspace(process.argv[1]).init(),projectId=process.argv[2],cwd=await store.folder(projectId),opts={git:'git',store,projectId,cwd,env:process.env};
  const step=process.argv[3],rename=fs.promises.rename,stop=()=>process.kill(process.pid,'SIGKILL');
  fs.promises.rename=async(a,b)=>{const index=a===cwd+'/.git/index.lock';if(index&&step==='ready')stop();await rename(a,b);if(index&&step==='published')stop()};syncBuiltinESMExports();
  const hook=cwd+'/.git/hooks/'+(step==='hook'?'pre-commit':'post-commit');
  if(['hook','verify'].includes(step))fs.writeFileSync(hook,'#!/bin/sh\\nkill -9 '+process.pid+'\\n'+(step==='hook'?'exit 1':'')+'\\n',{mode:0o755});
  await commitGit(opts,{message:'first',selection:(await reviewGit(opts)).files.filter(f=>f.path==='src.js')})`;
 assert.throws(()=>execFileSync(process.execPath,['--input-type=module','-e',child,f.store.root,f.p.id,step],{env:{...f.opts.env,TMPDIR:f.root}}),e=>e.signal==='SIGKILL');
 await new Workspace(f.store.root).init();assert.equal(f.git('show',':notes.txt'),'stage');assert.equal(f.git('show','HEAD:notes.txt'),'untouched');
 assert.equal(f.git('show','HEAD:src.js'),['ready','published'].includes(step)?'second\nkeep\nPRIVATE\n':'first\nkeep\nlast\n');
 assert.equal(f.git('show',':src.js'),f.git('show','HEAD:src.js'));await assert.rejects(readFile(f.file('.git/index.lock')),/ENOENT/)
});
test('source names, env samples and repository and personal exclusions agree across reads, search, review and undo',async t=>{
 const f=await fixture(t),call=await api(f),ordinary=['token.ts','env.ts','config.env.ts','password-reset.tsx','secrets.md','credentials-form.tsx','build-images.mjs','.env.example','.env.template','.env.sample'];
 const privateNames=['.env','config.env','.env.local','.netrc','.npmrc','service-account.yml','credentials','secrets.json','id_rsa','test.key'];
 const ignored=['customers.csv','data.tsv','build/local.txt'];
 await f.put('.git/info/exclude','customers.csv\nbuild/local.txt\n');await f.put('.git/excludes','*.tsv\n');f.git('config','core.excludesFile',f.file('.git/excludes'));
 await mkdir(f.file('build'));for(const n of [...ordinary,...privateNames,...ignored])await f.put(n,'unique-fixture');
 const store=await new Workspace(f.root+'/data').init(),id=store.state.projects.find(p=>p.path===f.cwd).id;
 assert.deepEqual(await store.listFiles(id),ordinary.slice().sort());assert.deepEqual(Object.keys(await store.snapshot(id)).sort(),ordinary.slice().sort());
 const {files}=await f.review();for(const n of ordinary){assert.equal(await store.read(id,n),'unique-fixture');assert.equal(files.find(x=>x.path===n).secret,false)}
 for(const n of [...privateNames,...ignored]){await assert.rejects(store.read(id,n));assert.ok(!files.find(x=>x.path===n)?.after)}
 const search=await call('/search?q=unique-fixture');assert.deepEqual(search.matches.map(x=>x.path).sort(),ordinary.slice().sort())
});
test('Publish and zip include safe aliases but exclude outside links, ignored exports, private targets and loops',async t=>{
 const f=await fixture(t),{symlink,link}=await import('node:fs/promises');
 await mkdir(f.file('assets'));await f.put('assets/icon.svg','public fixture');await f.put('.gitignore','local.csv\n');await f.put('.git/info/exclude','editor.csv\n');
 for(const n of ['local.csv','editor.csv','.env','credentials.json','../outside'])await f.put(n,'private fixture');
 for(const [name,source] of Object.entries({images:'assets','assets/loop':'../assets',alias:'credentials.json',bad:'../outside',personal:'editor.csv',outside:'..'}))await symlink(source,f.file(name));
 await link(f.file('../outside'),f.file('hard.txt'));
 await link(f.file('assets/icon.svg'),f.file('logo.svg'));
 await link(f.file('.env'),f.file('assets/env-alias'));
 await link(f.file('local.csv'),f.file('assets/export-alias'));
 const leftOut={},zip=await (await import('./zip.mjs')).zipFolder(f.cwd,'site',leftOut);
 assert.ok(zip.includes('site/images/icon.svg'));assert.ok(zip.includes('site/assets/icon.svg'));assert.ok(zip.includes('site/logo.svg'));assert.ok(!zip.includes('private fixture'));assert.ok(leftOut.ignored.includes('local.csv'));assert.ok(leftOut.private.includes('.env'));assert.ok(leftOut.links.includes('bad'));
 let sent;const call=await api(f,{aqeelos:{serve(){},autoUpdate(){},state:async()=>({paired:false}),paired:async()=>false,publish:async b=>{sent=b;return {id:'fake'}}}});
 const result=await call('/publish',{visibility:'public'});assert.deepEqual(result.leftOut,leftOut);assert.ok(sent.includes('images/icon.svg'));assert.ok(sent.includes('logo.svg'));assert.ok(!sent.includes('private fixture'))
});
test('switch, merge and pull preserve an ignored collision and name it',async t=>{
 const f=await fixture(t);await f.seed({'.gitignore':'local/\n'});f.git('switch','-qc','release');await mkdir(f.file('local'));await f.put('local/data.csv','example');
 f.git('add','-f','--','local/data.csv');f.git('commit','-qm','sample');f.git('--git-dir='+f.remote,'fetch','-q',f.cwd,'HEAD:refs/heads/main');f.git('switch','-q','main');
 f.git('fetch','-q','origin');f.git('branch','--set-upstream-to=origin/main');await mkdir(f.file('local'),{recursive:true});await f.put('local/data.csv','only copy');
 const call=await api(f),head=f.git('rev-parse','HEAD');
 for(const action of ['switch','merge','pull']){
  await assert.rejects(call('/git/run',{action,branch:'release'}),/local\/data.csv/);
  assert.equal(await readFile(f.file('local/data.csv'),'utf8'),'only copy');assert.equal(f.git('rev-parse','HEAD'),head)}
 await rm(f.file('local/data.csv'));await call('/git/run',{action:'pull'});assert.equal(f.git('show','HEAD:local/data.csv'),'example')
});
test('the normal pre-push hook sees origin and only the pinned address, and can veto it',async t=>{
 const f=await fixture(t);await f.seed({a:'first'});
 await f.put('.git/hooks/pre-push','#!/bin/sh\nprintf "%s\\n" "$1" "$2" > .git/observed\nif test "$1" = origin; then echo "review required" >&2; exit 1; fi\n');await chmod(f.file('.git/hooks/pre-push'),0o755);
 const plan=await publishPlan(f.opts);await assert.rejects(pushGit(f.opts,plan.proof),/review required/);
 assert.equal(await readFile(f.file('.git/observed'),'utf8'),'origin\n'+f.remote+'\n');assert.equal(f.git('ls-remote','--heads','origin'),'')
});
test('output copies cannot edit linked metadata or a linked destination',async t=>{
 const f=await fixture(t),{symlink}=await import('node:fs/promises'),call=await api(f),copy=()=>call('/output/copy',{slug:'report'});
 await mkdir(f.file('outputs/report'),{recursive:true});await f.put('shared.json','{"title":"Original"}');
 await symlink('../../shared.json',f.file('outputs/report/output.json'));
 await assert.rejects(copy(),/link/i);assert.equal(await readFile(f.file('shared.json'),'utf8'),'{"title":"Original"}');
 await rm(f.file('outputs/report/output.json'));await f.put('outputs/report/output.json','{"title":"Test"}');await symlink('report',f.file('outputs/report-copy'));
 const {slug}=await copy();assert.equal(slug,'report-copy-2');assert.equal(JSON.parse(await readFile(f.file('outputs/'+slug+'/output.json'))).title,'Test (copy 2)');
 assert.equal(await readFile(f.file('outputs/report/output.json'),'utf8'),'{"title":"Test"}')
});
test('a save at the removal guard travels with the copy, and interrupted removals reconcile on reopen',async t=>{
 const {taskCopy,removeCopy}=await import('./git-review.mjs'),f=await fixture(t);await f.seed({'a':'first','.gitignore':'local/\n'});
 const store=await new Workspace(f.root+'/data').init(),p=await store.addFolder(f.cwd),base=f.git('rev-parse','HEAD').trim();
 const w=await taskCopy(f.opts,store,p,{branch:'qa',base,from:'main'}),opts={...f.opts,cwd:w.path},remove=(data,guard=()=>{})=>removeCopy(opts,store,w,data,guard);
 const {mkdirSync,writeFileSync}=await import('node:fs');let once=false;
 await assert.rejects(remove({proof:(await remove({preview:true})).proof},()=>{if(!once){once=true;mkdirSync(path.join(w.path,'local'));writeFileSync(path.join(w.path,'local/only'),'mine')}}),/changed/);
 assert.equal(await readFile(path.join(w.path,'local/only'),'utf8'),'mine');await rm(path.join(w.path,'local'),{recursive:true});
 const original=w.path;w.removingCopy=w.path+'.temp';await store.persist();f.git('worktree','move',original,w.removingCopy);
 const recovered=await new Workspace(store.root).init();assert.equal(recovered.project(w.id).path,w.removingCopy);
 w.path=w.removingCopy;opts.cwd=w.path;store.removeProject=()=>{throw Error('interrupted')};
 await assert.rejects(remove({proof:(await remove({preview:true})).proof}),/interrupted/);
 const next=await new Workspace(store.root).init();assert.throws(()=>next.project(w.id),/not found/);assert.equal(f.git('rev-parse','qa').trim(),base)
});
test('a case-only Git rename has one row, one committed spelling and no inverse staged',async t=>{
 const f=await fixture(t);await f.seed({'welcome.md':'hello'});f.git('mv','-f','--','welcome.md','Welcome.md');
 const {files}=await f.review();assert.deepEqual(files.map(x=>[x.path,x.from,x.state]),[['Welcome.md','welcome.md','Renamed']]);
 await f.commit(files);assert.equal(f.git('ls-tree','--name-only','HEAD'),'Welcome.md\n');assert.equal(f.git('status','--porcelain'),'')
});
test('status counts a long untracked list without losing the branch or its tip',async t=>{
 const f=await fixture(t);await f.seed({a:'base'});const call=await api(f);
 for(let i=0;i<1100;i++)await f.put(i+'-long-'+('x'.repeat(192)),'.'.repeat(i));
 await f.put('name\n# branch.head invented','note');await f.put('a','changed');
 const b=await call('/git');assert.equal(b.branch,'main');assert.equal(b.head,f.git('rev-parse','HEAD').trim());assert.equal(b.changed,1102);assert.equal(b.error,null)
});
test('four 25 MiB exports are sized rows, read on selection and checked for intervening changes',async t=>{
 const f=await fixture(t);await f.seed({a:'old'});await f.put('a','new');
 const fs=await import('node:fs'),{syncBuiltinESMExports}=await import('node:module'),read=fs.promises.readFile,seen=new Set();
 for(let i=0;i<4;i++){await f.put(i+'.bin','');await fs.promises.truncate(f.file(i+'.bin'),25*1024*1024)}
 t.mock.method(fs.promises,'readFile',async(name,...args)=>{if(String(name).endsWith('.bin'))seen.add(path.basename(name));return read(name,...args)});syncBuiltinESMExports();
 try{
  const plan=await f.review();assert.equal(plan.total,5);const pick=n=>plan.files.find(x=>x.path===n);
  assert.equal(pick('0.bin').size,25*1024*1024);assert.ok(pick('0.bin').proof);assert.equal(seen.size,0);
  await f.commit([pick('a')]);assert.equal(seen.size,0);
  const next=(await f.review()).files;await f.put('1.bin','changed');await assert.rejects(f.commit([next.find(x=>x.path==='1.bin')]),/changed/);assert.deepEqual([...seen],['1.bin']);seen.clear();
  await f.commit([next.find(x=>x.path==='0.bin')]);assert.equal(+f.git('cat-file','-s','HEAD:0.bin'),25*1024*1024);assert.deepEqual([...seen],['0.bin'])
 }finally{t.mock.restoreAll();syncBuiltinESMExports()}
});
test('tracked files win over ignore rules and generated names across review, model reads, writes, search and undo',async t=>{
 const f=await fixture(t),tracked=['build/webpack.config.js','vendor/lib.js','dist/app.js','data/seed.csv','target/tool.js','coverage/log.db','notes.log','node_modules/local/index.js','.github/actions/fixture.yml','.gitignore'];
 const rules='dist/\n*.csv\nnode_modules/\n';
 for(const n of tracked){await mkdir(path.dirname(f.file(n)),{recursive:true});await f.put(n,n==='.gitignore'?rules:'original')}
 await f.put('.env','original');f.git('add','-f','--',...tracked,'.env');f.git('commit','-qm','Tracked fixtures');
 const untracked=['build/another.js','vendor/new.log','target/cache.db'],allowed=[...tracked,...untracked];
 for(const n of allowed)await f.put(n,(n==='.gitignore'?rules+'# ':'')+'find-me');
 for(const n of ['dist/local.js','data/local.csv','node_modules/local/ignored.js','.env'])await f.put(n,'private');
 const store=await new Workspace(f.root+'/data').init(),p=await store.addFolder(f.cwd),id=p.id;
 assert.deepEqual(await store.listFiles(id),allowed.slice().sort());
 const before=await store.snapshot(id);for(const n of allowed)assert.match(before[n],/find-me/,n);
 const {createBridge}=await import('./bridge.mjs'),bridge=createBridge(store),run=bridge.open({projectDir:f.cwd,projectId:id,chatId:p.chats[0].id,mode:'auto',emit:e=>e,update:Object.assign});
 const job=(tool,path,content)=>bridge.job({run,tool:'project_'+tool,args:{path,content,pattern:'find-me',depth:6}});
 const found=await job('search','.'),listed=await job('list','.');
 for(const n of allowed){assert.ok(found.text.includes(n+':'),n);assert.ok(listed.text.includes(n),n);assert.match(await store.read(id,n),/find-me/)}
 for(const n of ['.env','dist/local.js','data/local.csv','node_modules/local/ignored.js']){
  assert.equal((await job('read',n)).state,'failed');assert.equal((await job('write',n,'no')).state,'failed');assert.ok(!Object.hasOwn(before,n))}
 assert.equal((await job('write','data/never.csv','no')).state,'failed');
 assert.equal((await job('read','data/seed.csv')).state,'done');assert.equal((await job('write','data/seed.csv','edited')).state,'done');
 assert.equal(await store.previous(p.versions[0].id,'data/seed.csv'),'find-me');await store.restore(id,p.versions[0].id);await bridge.close(run);
 const plan=await f.review(),pick=n=>plan.files.find(x=>x.path===n);
 for(const n of allowed)assert.ok(pick(n)?.proof,n);
 assert.ok(pick('.env').secret);assert.ok(!JSON.stringify(pick('.env')).includes('private'));await assert.rejects(f.commit([pick('.env')]),/secret/);
 await f.commit(allowed.map(pick));for(const n of allowed)assert.match(f.git('show','HEAD:'+n),/find-me/,n);
 assert.equal(f.git('show','HEAD:.env'),'original')
});
test('discovery skips only untracked dependency subtrees, exact operations and undo still work',async t=>{
 const f=await fixture(t);await f.seed({'source.js':'a'});
 const dirs=['node_modules','bower_components','.venv','venv','__pycache__','.next','.cache','.turbo'];
 for(const dir of dirs){await mkdir(f.file(dir));await f.put(dir+'/lib.js','source fixture')}
 const store=await new Workspace(f.root+'/data').init(),p=await store.addFolder(f.cwd),id=p.id;
 assert.deepEqual(await store.listFiles(id),['source.js']);
 const matches=[];for await(const [name] of store.searchFiles(id))matches.push(name);assert.deepEqual(matches,['source.js']);
 const saved=await store.snapshot(id),plan=await f.review();
 for(const d of dirs){const n=d+'/lib.js';assert.equal(await store.read(id,n),'source fixture');assert.equal(saved[n],'source fixture');assert.ok(plan.files.find(r=>r.path===n)?.proof,n)}
 await f.commit(plan.files);assert.equal((await store.listFiles(id)).length,dirs.length+1)
});
test('archives keep tracked site files and ordinary generated names without reporting old ZIP exclusions',async t=>{
 const f=await fixture(t),names=['build/webpack.config.js','vendor/lib.js','data/seed.csv','coverage/report.log','target/demo.db'];
 for(const n of names){await mkdir(path.dirname(f.file(n)),{recursive:true});await f.put(n,'public site')}
 await f.put('.gitignore','*.csv\nbuild/\n');await f.put('credentials.json','private marker');
 f.git('add','-f','--','.gitignore','credentials.json',...names);f.git('commit','-qm','website');
 await f.put('data/local.csv','ignored marker');await f.put('vendor/new.js','new site');
 for(const n of ['node_modules','dist','.cache','__pycache__','.next']){await mkdir(f.file(n));await f.put(n+'/skip.js','legacy omission')}
 const {zipFolder}=await import('./zip.mjs'),out={},zip=await zipFolder(f.cwd,'site',out);
 assert.deepEqual(out,{ignored:['data/local.csv'],private:['credentials.json'],links:[]});
 let sent;const call=await api(f,{aqeelos:{serve(){},autoUpdate(){},state:async()=>({paired:false}),paired:async()=>false,publish:async b=>{sent=b;return {id:'sample'}}}});
 assert.deepEqual((await call('/publish',{visibility:'private'})).leftOut,out);
 for(const b of [sent,zip]){for(const n of [...names,'vendor/new.js'])assert.ok(b.includes(n),n);
  for(const x of ['ignored marker','private marker','legacy omission','.gitignore'])assert.ok(!b.includes(x),x)}
});
test('subfolder, nested repository and submodule use their owning Git indices and exclusions',async t=>{
 const f=await fixture(t);await mkdir(f.file('web'));await f.seed({'web/seed.csv':'seed','index.js':'base'});
 await f.put('.git/info/exclude','*.csv\n');await f.put('web/local.csv','private marker');
 f.git('clone','-q','--local','.',f.file('nested'));f.git('-c','protocol.file.allow=always','submodule','add','-q','--',f.cwd,'module');f.git('commit','-qm','gitlink');
 for(const folder of ['nested','module']){
  await f.put(folder+'/.gitignore','*.csv\n');await f.put(folder+'/web/seed.csv','changed');await f.put(folder+'/web/local.csv','private marker')}
 const store=await new Workspace(f.root+'/data').init(),{zipFolder}=await import('./zip.mjs');
 for(const [base,dirs] of [['',['web/','nested/web/','module/web/']],['web',['']]]){
  const cwd=f.file(base),{id}=await store.addFolder(cwd),list=await store.listFiles(id),snapshot=await store.snapshot(id),zip=await zipFolder(cwd);
  for(const dir of dirs){const n=dir+'seed.csv';assert.ok(list.includes(n),n);assert.ok(zip.includes(n),n);assert.equal(snapshot[n],await store.read(id,n));await assert.rejects(store.read(id,dir+'local.csv'),/ignored/)}
  assert.ok(!zip.includes('private marker'));assert.ok(!list.some(n=>n.split('/').includes('.git')))}
 const plan=await f.review();for(const dir of ['nested','module'])assert.ok(plan.files.find(x=>x.path===dir)?.blocked,dir);
 await assert.rejects(reviewGit({...f.opts,cwd:f.file('web')}),/bigger repository/)
});
test('plain directories keep vendor, build, coverage and source data and honor nested ignore rules',async t=>{
 const f=await fixture(t),cwd=f.file('../plain');await mkdir(cwd);
 const names=['vendor/lib.js','build/app.js','target/data.db','coverage/output.log','src/wanted.csv'];
 for(const n of names){await mkdir(path.dirname(path.join(cwd,n)),{recursive:true});await writeFile(path.join(cwd,n),'public fixture')}
 const store=await new Workspace(f.root+'/data').init(),{id}=await store.addFolder(cwd),{zipFolder}=await import('./zip.mjs');
 assert.deepEqual(await store.listFiles(id),names.slice().sort());await writeFile(path.join(cwd,'src/.gitignore'),'*.csv\n!wanted.csv\n');
 await writeFile(path.join(cwd,'src/private.csv'),'private marker');await writeFile(path.join(cwd,'.gitignore'),'local/\n*.csv\n');
 await mkdir(path.join(cwd,'local'));await writeFile(path.join(cwd,'local/export.txt'),'private marker');
 const zip=await zipFolder(cwd),snapshot=await store.snapshot(id);for(const n of names){assert.equal(snapshot[n],'public fixture');assert.ok(zip.includes(n),n)}
 assert.ok(!zip.includes('private marker'));for(const n of ['src/private.csv','local/export.txt'])await assert.rejects(store.read(id,n),/ignored/)
});
test('5,000 tracked paths stay searchable under a directory-wide exclusion',async t=>{
 const f=await fixture(t),{writeFileSync}=await import('node:fs');await mkdir(f.file('build'));await f.put('.gitignore','build/\n');
 for(let i=0;i<5000;i++)writeFileSync(f.file('build/'+i+'.js'),i===4300?'unique target':'ordinary');
 f.git('add','-f','--','build','.gitignore');await f.put('build/extra.js','unique target');
 const store=await new Workspace(f.root+'/data').init(),{id}=await store.addFolder(f.cwd),found=[];
 for await(const [name,text] of store.searchFiles(id))if(text.includes('unique target'))found.push(name);
 assert.deepEqual(found,['build/4300.js'])
});
test('output copies rebase internal file, directory, metadata and tool links and reject escaping chains',async t=>{
 const f=await fixture(t),{symlink,realpath,lstat}=await import('node:fs/promises'),call=await api(f),copy=()=>call('/output/copy',{slug:'report'});
 const dir=f.file('outputs/report'),out=dir+'-copy';
 await mkdir(dir+'/node_modules/.bin',{recursive:true});await mkdir(dir+'/node_modules/tool');
 await writeFile(dir+'/node_modules/tool/start','tool');await writeFile(dir+'/meta.json','{"title":"Report"}');
 await symlink('../tool/start',dir+'/node_modules/.bin/tool');await symlink(dir+'/node_modules/tool',dir+'/tools','dir');
 await symlink('meta.json',dir+'/output.json');
 assert.equal((await copy()).slug,'report-copy');
 for(const n of ['node_modules/.bin/tool','tools','output.json'])assert.ok((await lstat(out+'/'+n)).isSymbolicLink());
 assert.equal(await realpath(out+'/node_modules/.bin/tool'),out+'/node_modules/tool/start');
 assert.equal(await realpath(out+'/tools'),out+'/node_modules/tool');
 assert.equal(JSON.parse(await readFile(out+'/output.json')).title,'Report (copy)');
 assert.equal(await readFile(dir+'/meta.json','utf8'),'{"title":"Report"}');
 await f.put('outside.txt','outside');await symlink('../../outside.txt',dir+'/external');await symlink('external',dir+'/chain');
 await assert.rejects(copy(),/link.*(chain|external)|(chain|external).*link/i);
 assert.equal(await readFile(f.file('outside.txt'),'utf8'),'outside');await assert.rejects(lstat(out+'-2'),/ENOENT/)
});
