import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import {mkdir,writeFile,readFile,chmod,rm} from 'node:fs/promises';
import {execFileSync} from 'node:child_process';
import {reviewGit,commitGit,publishPlan,pushGit} from './git-review.mjs';
import {Workspace} from './workspace.mjs';
import {revision} from './workspace.mjs';
import {fixture,api,withHook} from './test-fixtures/git-project.mjs';

test('a hook sees the branch and dependencies, with unchecked edits preserved in the project and hook changes in Versions',async t=>{
 const f=await fixture(t);await f.seed({a:'old\nkeep\nlast\n',b:'clean','.gitignore':'node_modules/\n'});
 await mkdir(f.file('node_modules'));await f.put('node_modules/tool','installed');
 await mkdir(f.file('.husky/_'),{recursive:true});f.git('config','core.hooksPath','.husky/_');
 await f.put('.husky/_/pre-commit','#!/bin/sh\nset -e\ntest "$(git symbolic-ref --short HEAD)" = main\ntest "$(cat node_modules/tool)" = installed\necho formatted > a\necho other > b\ngit add -- a b\nexit 1\n');
 await chmod(f.file('.husky/_/pre-commit'),0o700);
 await f.put('a','new\nkeep\nprivate\n');const call=await api(f),r=await call('/git/compare?base=HEAD');
 const item=r.files.find(x=>x.path==='a');await assert.rejects(call('/git/run',{action:'commit-selection',message:'only one',selection:[{...item,hunks:[0]}]}),/Changed while the checks ran: a, b.*Versions/i);
 assert.equal(f.git('show','HEAD:a'),'old\nkeep\nlast\n');assert.equal(f.git('diff','--cached','--name-only'),'');
 assert.equal(await readFile(f.file('a'),'utf8'),'formatted\n');assert.equal(await readFile(f.file('b'),'utf8'),'other\n');
 const {versions}=await call('/versions'),{files}=await call('/changes?versionId='+versions[0].id);
 assert.equal(files.find(x=>x.path==='a').before,'new\nkeep\nprivate\n');assert.equal(files.find(x=>x.path==='b').before,'clean')
});

test('a first push sets tracking for Pull and preserves an existing fork upstream',async t=>{
 const f=await fixture(t);await f.seed({a:'base'});
 const push=async()=>pushGit(f.opts,(await publishPlan(f.opts)).proof);
 await push();assert.equal(f.git('rev-parse','--abbrev-ref','@{upstream}').trim(),'origin/main');
 f.git('switch','-qc','feature');await push();assert.equal(f.git('rev-parse','--abbrev-ref','@{upstream}').trim(),'origin/feature');
 f.git('remote','add','source',f.remote);f.git('fetch','-q','source');f.git('branch','--set-upstream-to=source/main','feature');
 await f.put('a','next');f.git('commit','-qam','next');await push();
 assert.equal(f.git('rev-parse','--abbrev-ref','@{upstream}').trim(),'source/main')
});

test('moving symbolic HEAD to an equal sibling at commit never commits on either branch',async t=>{
 const f=await fixture(t);await f.seed({a:'a'});f.git('branch','sibling');await f.put('a','A');
 const old=f.git('rev-parse','HEAD'),wrap=f.file('.git/wrap');
 await f.put('.git/wrap','#!/bin/sh\nif test "$1" = commit; then git symbolic-ref HEAD refs/heads/sibling; fi\nexec git "$@"\n');
 await chmod(wrap,0o700);
 await assert.rejects(commitGit({...f.opts,git:wrap},{selection:(await f.review()).files,message:'one'}),/branch changed/);
 for(const ref of ['main','sibling'])assert.equal(f.git('rev-parse',ref),old);
 assert.equal(f.git('diff','--cached','--name-only'),'')
});

test('transport pins the reviewed address across an origin swap and applies URL rewrites only once',async t=>{
 const f=await fixture(t);await f.seed({a:'initial'});
 const other=path.join(f.root,'other.git');f.git('init','--bare','-q',other);
 f.git('remote','set-url','origin','alias:repo');f.git('config','url.'+f.remote+'.insteadOf','alias:repo');
 f.git('config','url.'+other+'.insteadOf',f.remote);
 const plan=await publishPlan(f.opts);assert.equal(plan.remote,f.remote);
 await pushGit(f.opts,plan.proof,()=>f.git('remote','set-url','origin',other));
 assert.equal(f.git('--git-dir='+f.remote,'rev-parse','main').trim(),plan.head);assert.equal(f.git('--git-dir='+other,'for-each-ref').includes(plan.head),false)
});
test('changing a credential helper after review stops publication',async t=>{
 const f=await fixture(t);await f.seed({a:'a'});const p=await publishPlan(f.opts);
 await assert.rejects(pushGit(f.opts,p.proof,()=>f.git('config','credential.helper','other')),/sign-in/);
 assert.equal(f.git('ls-remote','origin'),'')
});

test('copy removal protects hidden edits but permits absent sparse paths',async t=>{
 const f=await fixture(t);await mkdir(f.file('src'));await f.seed({'src/one':'original',b:'base'});const call=await api(f),base=await call('/git');
 for(const flag of ['assume-unchanged','skip-worktree','sparse']){
  const p=await call('/git/worktree',{branch:flag,base:base.head,from:base.branch});
  const preview=()=>call('/git/worktree/remove',{preview:true},p.id),remove=data=>call('/git/worktree/remove',{proof:data.proof},p.id);
  if(flag==='sparse'){
   f.git('-C',p.path,'sparse-checkout','set','--cone','other');await assert.rejects(readFile(path.join(p.path,'src/one')),{code:'ENOENT'});
   assert.deepEqual((await preview()).files,[]);assert.ok((await remove(await preview())).ok);continue}
  f.git('-C',p.path,'update-index','--'+flag,'src/one');const clean=await preview();assert.equal(clean.archive,false);
  const target=path.join(p.path,'src/one');await writeFile(target,'private');
  await assert.rejects(remove(clean),/changed/);const plan=await preview();assert.ok(plan.files.includes('src/one'));assert.ok(plan.archive);
  assert.ok((await remove(plan)).archived);assert.equal(await readFile(target,'utf8'),'private')
 }
});

test('missing and ineffective LFS filters cannot store the raw file',async t=>{
 const f=await fixture(t);await f.seed({'.gitattributes':'*.dat filter=lfs -text\n'});await f.put('large.dat','raw content');
 for(const filter of [null,'cat','sed s/raw/pointer/']){
  if(filter)f.git('config','filter.lfs.clean',filter);
  await assert.rejects(f.commit((await f.review()).files),/Git LFS.*large.dat/);assert.equal(f.git('ls-tree','HEAD','large.dat'),'')}
});
test('an untracked repository is one blocked row beside the ordinary selection',async t=>{
 const f=await fixture(t);await f.seed({a:'before'});await f.put('a','after');f.git('init','-qb','main','inside');await f.put('inside/private','private');
 const {files}=await f.review();assert.equal(files.length,2);const nested=files.find(x=>x.path==='inside');assert.ok(nested.blocked);assert.match(nested.skipped,/nested repository/);
 await f.commit(files.filter(x=>x.path==='a'));assert.equal(f.git('show','HEAD:a'),'after');assert.equal(f.git('ls-tree','HEAD','inside'),'')
});

test('settings credentials need a separate decision and a failed hook cannot echo them',async t=>{
 const f=await fixture(t);await f.seed({a:'initial'});
 const key='ghp_'+'EXAMPLE'.repeat(5),file='settings.json';await f.put(file,JSON.stringify({key}));
 const call=await api(f),review=await call('/git/compare?base=HEAD');assert.ok(review.files[0].secret);assert.ok(!JSON.stringify(review).includes(key));
 const commit=allowSecrets=>call('/git/run',{action:'commit-selection',selection:review.files,message:'settings',allowSecrets});
 await assert.rejects(commit(false),/secret/);
 const hook='.git/hooks/pre-commit';await f.put(hook,'#!/bin/sh\necho "fixture warning '+key+' https://demo:EXAMPLE_PASS@fixture.example/repo?name=EXAMPLE_QUERY" >&2\nexit 1\n');await chmod(f.file(hook),0o700);
 await assert.rejects(commit(true),e=>/fixture warning/.test(e.message)&&!/EXAMPLE/.test(e.message));
 await rm(f.file(hook));await commit(true);assert.equal(f.git('show','HEAD:'+file),JSON.stringify({key}));assert.equal(f.git('ls-remote','origin'),'')
});

test('the push review lists all files across the outgoing commits, including deletions',async t=>{
 const f=await fixture(t);await f.seed({a:'a',b:'b'});await pushGit(f.opts,(await publishPlan(f.opts)).proof);
 await f.put('a','A');f.git('commit','-qam','one');await rm(f.file('b'));await f.put('next file','next');f.git('add','--','next file');f.git('commit','-qam','two');
 assert.deepEqual((await publishPlan(f.opts)).files,['a','b','next file'])
});

test('a post-index-change edit stays outside the commit and can be undone',async t=>{
 const f=await fixture(t);await f.seed({a:'base',b:'keep'});await f.put('a','edit');
 const store=await new Workspace(f.root+'/data').init(),p=await store.addFolder(f.cwd);Object.assign(f.opts,{store,projectId:p.id});
 const name='.git/hooks/post-index-change';await f.put(name,'#!/bin/sh\necho other > b\n');await chmod(f.file(name),0o700);
 const r=await f.review();assert.match((await f.commit(r.files)).warning,/b.*Versions/);
 assert.equal(await readFile(f.file('b'),'utf8'),'other\n');assert.equal(f.git('show','HEAD:a'),'edit');assert.equal(f.git('show','HEAD:b'),'keep');assert.equal(await store.previous(p.versions[0].id,'b'),'keep')
});

test('a reference hook edit stays outside the commit and can be undone',async t=>{
 const f=await fixture(t);await f.seed({a:'base',b:'keep'});await f.put('a','edit');
 const store=await new Workspace(f.root+'/data').init(),p=await store.addFolder(f.cwd);Object.assign(f.opts,{store,projectId:p.id});
 const name='.git/hooks/reference-transaction';
 await f.put(name,'#!/bin/sh\nif test "$1" = prepared; then echo other > b; fi\nexit 0\n');
 await chmod(f.file(name),0o700);const r=await f.review();assert.match((await f.commit(r.files)).warning,/b.*Versions/);
 assert.equal(await readFile(f.file('b'),'utf8'),'other\n');assert.equal(f.git('show','HEAD:a'),'edit');assert.equal(f.git('show','HEAD:b'),'keep');assert.equal(await store.previous(p.versions[0].id,'b'),'keep')
});

test('only the changed credential block needs consent, and its raw bytes survive selection',async t=>{
 const f=await fixture(t),name='auth.js',line='const token = readCookie(req);\n',old='const password = "EXAMPLE123456";',next='const password = "EXAMPLE456789";';
 await f.seed({[name]:line+old+'\nmiddle\nlight\n'});
 await f.put(name,line+next+'\nmiddle\ndark\n');
 const [file]=(await f.review()).files;
 assert.equal(file.skipped,'');assert.ok(file.hidden);assert.deepEqual(file.secretHunks,[0]);assert.ok(file.after.startsWith(line));assert.ok(file.after.includes('[hidden]'));
 assert.doesNotMatch(JSON.stringify(file),/EXAMPLE/);assert.notEqual(file.before.split('\n')[1],file.after.split('\n')[1]);
 await assert.rejects(f.commit([{...file,hunks:[0]}]),/secret/);await f.commit([{...file,hunks:[1]}]);
 assert.equal(f.git('show','HEAD:'+name),line+old+'\nmiddle\ndark\n');
 await f.commit([{...(await f.review()).files[0],hunks:[0]}],'confirmed',{allowSecrets:true});
 assert.equal(f.git('show','HEAD:'+name),line+next+'\nmiddle\ndark\n')
});
test('authorization on an unchanged line stays masked without stopping a fix to another line',async t=>{
 const f=await fixture(t),auth='Authorization: Basic '+Buffer.from('example:fixture').toString('base64');
 await f.seed({'basic.http':auth+'\nstart'});await f.put('basic.http',auth+'\nend');
 const [file]=(await f.review()).files;assert.equal(file.secret,false);assert.match(file.after,/Basic \[hidden\]/);
 await f.commit([file]);assert.equal(f.git('show','HEAD:basic.http'),auth+'\nend');
 await f.put('basic.http',auth+'XX\nend');const [edit]=(await f.review()).files;assert.ok(edit.secret);await assert.rejects(f.commit([edit]),/secret/)
});
test('undo validates the masked block but restores the exact saved version',async t=>{
 const f=await fixture(t),s=await new Workspace(f.root+'/data').init(),{id}=await s.addFolder(f.cwd),name='basic.http';
 const auth=value=>'Authorization: Basic '+Buffer.from('example:'+value).toString('base64');
 await f.put(name,auth('before'));const v=await s.apply(id,[{path:name,content:auth('after')}],'changed');
 const [file]=(await s.changes(id,v.id)).files;assert.ok(file.hidden);
 await s.revertBlock(id,v.id,name,0,'-'+file.before+'\n+'+file.after,file.revision);
 assert.equal(await s.read(id,name),auth('before'))
});
test('an unrelated save can continue during a commit but a selected or staged change stops publication',async t=>{
 const f=await fixture(t);await f.seed({a:'old\nkeep\nlast',b:'base'});await f.put('a','new\nkeep\nprivate');
 const data={message:'first',selection:[{...(await f.review()).files[0],hunks:[0]}]};
 await commitGit(f.opts,data,()=>f.put('b','other editor'));assert.equal(f.git('show','HEAD:a'),'new\nkeep\nlast');
 const next={message:'second',selection:[(await f.review()).files.find(x=>x.path==='a')]};
 let count=0;await assert.rejects(commitGit(f.opts,next,async()=>{if(++count===2)await f.put('a','late')}),/changed/);
 assert.equal(f.git('show','HEAD:a'),'new\nkeep\nlast');
 const index=f.file('.git/index'),original=await readFile(index);count=0;
 await assert.rejects(commitGit(f.opts,{message:'third',selection:[(await f.review()).files[0]]},async()=>{if(++count===2)await writeFile(index,Buffer.concat([original,Buffer.from('other')]))}),/stag|index/i);
 assert.equal(f.git('show','HEAD:a'),'new\nkeep\nlast')
});
test('CRLF checkouts and mixed endings keep independent edits and exact disk bytes',async t=>{
 const f=await fixture(t),base='light\r\nkeep\r\nlist\r\n',mixed='light\r\nkeep\nlist\r\n';
 await f.seed({'.gitattributes':'*.win text eol=crlf\n','profile.win':base,'mixed.txt':mixed});
 for(const [name,text] of [['profile.win',base],['mixed.txt',mixed]]){
  const after=text.replace('light','dark').replace('list','grid');await f.put(name,after);
  const file=(await f.review()).files.find(x=>x.path===name);
  const {diffLines,markBlocks}=await import('./diff.mjs');assert.equal(markBlocks(diffLines(file.before,file.after)),2);
  await f.commit([{...file,hunks:[0]}]);assert.equal(f.git('show','HEAD:'+name),(name.endsWith('.win')?text.replaceAll('\r',''):text).replace('light','dark'));assert.equal(await readFile(f.file(name),'utf8'),after)}
});
test('ignored hook build output stays in place without a warning or version',async t=>{
 const f=await withHook(t,'echo cache > dist/index.js');const r=await f.part();assert.ok(!r.warning);assert.deepEqual(f.p.versions,[]);
 assert.equal(await readFile(f.file('dist/index.js'),'utf8'),'cache\n');assert.equal(f.git('show','HEAD:src.js'),'second\nkeep\nlast\n')
});
test('a staged formatter can format just the chosen lines around unchecked work',async t=>{
 const f=await withHook(t,'git show :src.js | sed s/second/second\\;/ > formatted\ngit update-index --cacheinfo 100644 "$(git hash-object -w formatted)" src.js\nsed s/second/second\\;/ src.js > formatted && mv formatted src.js');
 const r=await f.part();assert.ok(!r.warning);assert.equal(r.changed[0].before,'second\nkeep\nlast\n');assert.equal(f.git('show','HEAD:src.js'),'second;\nkeep\nlast\n');assert.equal(await readFile(f.file('src.js'),'utf8'),'second;\nkeep\nPRIVATE\n');
 assert.equal(f.git('diff','--cached','--name-only'),'');assert.equal(await f.store.previous(f.p.versions[0].id,'src.js'),'second\nkeep\nPRIVATE\n')
});
test('a hook edit outside the selection stays in Versions while the commit proceeds',async t=>{
 const f=await withHook(t,'echo revised > notes.txt');const r=await f.part();
 assert.match(r.warning,/notes\.txt.*Versions/);assert.equal(f.git('show','HEAD:notes.txt'),'untouched');assert.equal(await readFile(f.file('notes.txt'),'utf8'),'revised\n');
 assert.equal(await f.store.previous(f.p.versions[0].id,'notes.txt'),'untouched')
});
test('a whole-file formatter names the partial file and preserves both versions',async t=>{
 const f=await withHook(t,'echo theirs > src.js\ngit add -- src.js');
 await assert.rejects(f.part(),e=>{
  assert.match(e.message,/src\.js.*tick all.*Versions/i);
  assert.equal(e.message.match(/changed while the checks ran/gi).length,1);assert.equal(e.message.match(/src\.js/g).length,1);return true});
 assert.equal(f.git('show','HEAD:src.js'),'first\nkeep\nlast\n');assert.equal(await readFile(f.file('src.js'),'utf8'),'theirs\n');
 const copies=await Promise.all(f.p.versions.map(v=>f.store.previous(v.id,'src.js')));
 assert.equal((await f.store.changes(f.p.id,f.p.versions[0].id,{recorded:true})).files[0].after,'theirs\n');assert.ok(copies.includes('second\nkeep\nPRIVATE\n'))
});
test('a hook commit retains the object written by a local LFS filter',async t=>{
 const f=await withHook(t,'true');await f.put('asset.psd','example artwork');
 const digest=(await import('node:crypto')).createHash('sha256').update('example artwork').digest('hex');
 f.git('config','filter.lfs.clean','dir="$(git rev-parse --git-dir)/lfs/objects"; mkdir -p "$dir"; cat > "$dir/saved"; printf "version https://git-lfs.github.com/spec/v1\\noid sha256:'+digest+'\\nsize 15\\n"');
 await f.commit([(await f.review()).files.find(x=>x.path==='asset.psd')]);assert.equal(await readFile(f.file('.git/lfs/objects/saved'),'utf8'),'example artwork')
});
test('restart reaps only a crashed commit’s own index lock and private files',async t=>{
 const f=await withHook(t,'exit 0'),root=f.store.root;
 const child='import {commitGit,reviewGit} from '+JSON.stringify(new URL('./git-review.mjs',import.meta.url).href)+';'+
  'import {Workspace} from '+JSON.stringify(new URL('./workspace.mjs',import.meta.url).href)+';'+
  'const store=await new Workspace(process.argv[1]).init(),projectId=process.argv[2],opts={git:"git",store,projectId,cwd:await store.folder(projectId),env:process.env};'+
  'await commitGit(opts,{message:"first",selection:(await reviewGit(opts)).files},()=>process.exit(33))';
 const crash=()=>assert.throws(()=>execFileSync(process.execPath,['--input-type=module','-e',child,root,f.p.id],{env:{...f.opts.env,TMPDIR:f.root}}),e=>e.status===33);
 const {readdir}=await import('node:fs/promises'),left=async()=>[...(await readdir(f.root)).filter(x=>x.startsWith('code-hooks-')),...(await readdir(f.file('.git'))).filter(x=>x.startsWith('code-review-'))];
 crash();assert.ok((await left()).length);await f.put('.git/'+(await left())[0]+'/start','invalid project metadata');await new Workspace(root).init();assert.deepEqual(await left(),[]);await assert.rejects(readFile(f.file('.git/index.lock')),/ENOENT/);
 crash();await rm(f.file('.git/index.lock'));await f.put('.git/index.lock','terminal');await new Workspace(root).init();
 assert.equal(await readFile(f.file('.git/index.lock'),'utf8'),'terminal');assert.deepEqual(await left(),[])
});
test('one review can commit two independent groups, never a stale group after an outside commit',async t=>{
 const f=await fixture(t);await f.seed({a:'first',b:'last',c:'last'});for(const n of ['a','b','c'])await f.put(n,'changed');
 const call=await api(f),{files}=await call('/git/compare?base=HEAD'),part=i=>call('/git/run',{action:'commit-selection',selection:[files[i]],message:'group'});
 await part(0);await part(1);assert.equal(f.git('show','HEAD:b'),'changed');
 f.git('commit','-q','--allow-empty','-m','other');await assert.rejects(part(2),/changed|review/);
 assert.equal(f.git('show','HEAD:c'),'last')
});
test('consecutive hooks see local files and reuse their cache without staging them',async t=>{
 const f=await withHook(t,'test "$(cat notes.txt)" = local\ntest "$(git show :notes.txt)" = untouched\necho cache >> dist/cache');
 await f.put('notes.txt','local');await f.part();
 const src=(await f.review()).files.find(x=>x.path==='src.js');await f.commit([src]);
 assert.equal(f.git('show','HEAD:src.js'),'second\nkeep\nPRIVATE\n');assert.equal(f.git('show','HEAD:notes.txt'),'untouched');
 assert.equal(await readFile(f.file('notes.txt'),'utf8'),'local');assert.equal(await readFile(f.file('dist/cache'),'utf8'),'cache\ncache\n')
});
test('installed tools keep ignored caches out of Git and Versions',async t=>{
 const f=await withHook(t,'test "$(node_modules/.bin/tool)" = installed\necho result > node_modules/.cache-out');
 await mkdir(f.file('node_modules/.bin'),{recursive:true});
 await f.put('node_modules/.bin/tool','#!/bin/sh\necho installed\n');await chmod(f.file('node_modules/.bin/tool'),0o755);
 const r=await f.part();assert.ok(!r.warning);assert.deepEqual(f.p.versions,[]);
 assert.equal(await readFile(f.file('node_modules/.cache-out'),'utf8'),'result\n');assert.equal(f.git('ls-files','node_modules'),'')
});
test('a non-executable pre-commit file is inactive just as in Git',async t=>{
 const f=await withHook(t,'exit 1');await chmod(f.file('.git/hooks/pre-commit'),0o600);
 await f.part();assert.equal(f.git('show','HEAD:src.js'),'second\nkeep\nlast\n')
});
test('new unrelated files cannot exhaust the review budget after a selection',async t=>{
 const f=await fixture(t);await f.seed({a:'old'});await f.put('a','new');const r=await f.review();
 const {truncate}=await import('node:fs/promises');
 for(const n of ['one','two']){await f.put(n,'');await truncate(f.file(n),49*1024*1024)}
 await f.commit(r.files);assert.equal(f.git('show','HEAD:a'),'new');assert.equal(f.git('ls-files'),'a\n')
});
test('a standalone change of case is reported at commit and leaves a clean index',async t=>{
 const f=await fixture(t);await f.seed({a:'initial'});await f.put('a','abc\n');
 await f.put('.git/hooks/pre-commit','#!/bin/sh\ntr a-z A-Z < a > .t && mv .t a && git add -- a\n');
 await chmod(f.file('.git/hooks/pre-commit'),0o755);
 const {changed,warning}=await f.commit((await f.review()).files);
 assert.deepEqual(changed,[{path:'a',before:'abc\n',after:'ABC\n',skipped:'',added:false,change:'changed'}]);assert.ok(!warning);
 assert.equal(await readFile(f.file('a'),'utf8'),'ABC\n');
 assert.equal(f.git('status','--porcelain'),'');assert.equal(f.git('show','HEAD:a'),'ABC\n')
});
