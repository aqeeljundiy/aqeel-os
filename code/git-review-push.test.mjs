import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import {mkdir,writeFile,readFile,chmod,rm,rename} from 'node:fs/promises';
import {commitGit,publishPlan,pushGit} from './git-review.mjs';
import {Workspace} from './workspace.mjs';
import {revision} from './workspace.mjs';
import {fixture,api,withHook} from './test-fixtures/git-project.mjs';

test('restaged editor text is shown and failed checks keep fixes for retry',async t=>{
 const f=await withHook(t,'echo draft > src.js\ngit add -- src.js'),pick=async()=>f.commit([(await f.review()).files.find(x=>x.path==='src.js')]);
 const result=await pick();assert.equal(result.changed[0].after,'draft\n');assert.ok(!result.warning);
 assert.equal(f.git('show','HEAD:src.js'),'draft\n');assert.equal(await f.store.read(f.p.id,'src.js'),'draft\n');
 assert.equal(await f.store.previous(f.p.versions[0].id,'src.js'),'second\nkeep\nPRIVATE\n');
 await f.put('.git/hooks/pre-commit','#!/bin/sh\nif grep -q draft src.js; then echo fixed > src.js; exit 1; fi\n');
 await f.put('src.js','draft again');await assert.rejects(pick(),/Changed while the checks ran: src.js/);await pick();assert.equal(f.git('show','HEAD:src.js'),'fixed\n')
});
for(const fallback of [false,true])test('pre-push sees the local branch, exact old and new objects and normal origin before transfer'+(fallback?' on older Git':''),async t=>{
 const f=await fixture(t);await f.seed({a:'original'});const old=f.git('rev-parse','HEAD').trim();
 f.git('--git-dir='+f.remote,'fetch','-q',f.cwd,'HEAD:refs/heads/main');await f.put('a','new');f.git('commit','-qam','new');
 await mkdir(f.file('.husky/_'),{recursive:true});f.git('config','core.hooksPath','.husky/_');
 const tool=async(name,body)=>{await f.put(name,'#!/bin/sh\nset -eu\n'+body+'\n');await chmod(f.file(name),0o755)};
 await tool('.husky/_/pre-push','test "$1" = origin\ntest "$2" = "$(git remote get-url origin)"\nPATH="$PWD/.husky:$PATH" git lfs pre-push "$@"');
 await tool('.husky/git-lfs','cat > .git/input\ngit --git-dir="$3" rev-parse main > .git/before\ntest -f .git/permit || { echo "Please use a topic branch" >&2; exit 1; }');
 if(fallback){await tool('.git/old','if test "$1" = hook; then echo "unknown subcommand" >&2; exit 1; fi\nexec git "$@"');f.opts.git=f.file('.git/old')}
 const plan=await publishPlan(f.opts),send=()=>pushGit(f.opts,plan.proof);
 await assert.rejects(send(),/topic branch/);assert.equal(f.git('--git-dir='+f.remote,'rev-parse','main').trim(),old);
 assert.equal(await readFile(f.file('.git/input'),'utf8'),'refs/heads/main '+plan.head+' refs/heads/main '+old+'\n');
 await f.put('.git/permit','yes');await send();assert.equal((await readFile(f.file('.git/before'),'utf8')).trim(),old);
 assert.equal(f.git('--git-dir='+f.remote,'rev-parse','main').trim(),plan.head)
});
test('source under credential-like folders stays visible while private basenames and dot key directories stay hidden',async t=>{
 const f=await fixture(t),names=['src/env/site.js','config/secrets/schema.ts','src/credentials/Widget.tsx','config/env/local.py','password-form.tsx','password.test.js','reset-password.html','secrets/schema.ts','secrets/sub/example.txt'];
 const hidden=['db_password.txt','app_password','db-passwd.yaml','secrets/container','secrets/office.prod.txt','config/.secrets/fleet.v2.TXT','config/secrets/data.txt','.secrets/staging','build/.secrets/auth.txt','src/.env','src/credentials.json','src/id_rsa','src/x.pem',...['.ssh','.aws','.gnupg','.gcloud','.azure','.kube'].map(d=>d+'/config.js')];
 for(const n of [...names,...hidden]){await mkdir(path.dirname(f.file(n)),{recursive:true});await f.put(n,'initial')}
 f.git('add','--',...names,...hidden);f.git('commit','-qm','seed');
 for(const n of [...names,...hidden])await f.put(n,names.includes(n)?'site source':'private fixture');
 const store=await new Workspace(f.root+'/data').init(),p=await store.addFolder(f.cwd),id=p.id;
 const {createBridge}=await import('./bridge.mjs'),b=createBridge(store),run=b.open({projectId:id,projectDir:f.cwd,mode:'auto',emit:e=>e,update:Object.assign});
 const search=await b.job({run,tool:'project_search',args:{pattern:'site source'}}),snapshot=await store.snapshot(id),plan=await f.review();
 const zip=await (await import('./zip.mjs')).zipFolder(f.cwd);assert.ok(!zip.includes('private fixture'));
 assert.equal((await b.job({run,tool:'project_search',args:{pattern:'private fixture'}})).text,'No matches.');
 assert.deepEqual(await store.listFiles(id),names.slice().sort());
 for(const n of [...names,...hidden]){
  const ok=names.includes(n);assert.equal(Object.hasOwn(snapshot,n),ok,n);assert.equal(search.text.includes(n),ok,n);assert.equal(zip.includes(n),ok,n);
  assert.equal((await b.job({run,tool:'project_read',args:{path:n}})).state,ok?'done':'failed',n);
  assert.equal(plan.files.find(x=>x.path===n).secret,!ok,n)}
 await b.close(run);await f.commit(plan.files.filter(x=>!x.secret));for(const n of names)assert.equal(f.git('show','HEAD:'+n),'site source')
});
for(const fail of [false,true])test('checks preserve new schema text and identify oversized untracked edits '+(fail?'on failure':'on success'),async t=>{
 const f=await withHook(t,'echo "{}" > schema.json\necho short > export.csv\nexit '+Number(fail));
 await f.put('schema.json','hand work');await f.put('export.csv','');await (await import('node:fs/promises')).truncate(f.file('export.csv'),17*1024*1024);
 const answer=await f.part().catch(e=>({error:e.message}));assert.equal(!!answer.error,fail);
 const text=answer.error||answer.warning;assert.match(text,/schema.json/);assert.match(text,/no earlier copy.*export.csv/i);
 const v=f.p.versions[0];assert.equal(await f.store.previous(v.id,'schema.json'),'hand work');assert.ok(!v.files.includes('export.csv'));
 assert.equal((await f.store.planRestore(f.p.id,[v],v.id)).files.find(x=>x.path==='schema.json').selected,false)
});
test('Publish confirms outgoing bytes once, detects stale consent and warns of omitted entry dependencies before updating',async t=>{
 const f=await fixture(t),calls=[],extra={aqeelos:{serve(){},autoUpdate(){},state:async()=>({paired:false}),paired:async()=>false,
  publish:async(zip,options)=>{calls.push(zip);assert.ok(!options.allow);return {id:'site',slug:'site'}}}};
 await f.put('index.html','<h1>Test</h1>');await f.put('public.js','const apiKey="AI'+'za'+'a1'.repeat(18)+'"; const key="pk_'+'live_'+'x9'.repeat(14)+'"');
 await f.put('config.json','{"Authorization":"Bearer sample1234"}');
 let call=await api(f,extra);const send=allow=>call('/publish',{visibility:'public',allow});
 const {ask}=await send();assert.deepEqual(ask.files,['config.json']);assert.equal(calls.length,0);
 await f.put('config.json','{"Authorization":"Basic YTpi"}');
 const next=await send(ask.proof);assert.ok(next.ask.proof!==ask.proof);assert.equal(calls.length,0);
 assert.equal((await send(next.ask.proof)).id,'site');assert.ok(calls[0].includes('YTpi'));
 call=await api(f,extra);assert.equal((await send()).id,'site');assert.equal(calls.length,2);
 await f.put('.gitignore','unpublished/\n');await mkdir(f.file('unpublished'));await f.put('unpublished/entry.js','private');
 await f.put('index.html','<script src="./unpublished/entry.js?v=1"></script><link href="/dist/site.css"><script src="https://example.invalid/remote.js"></script>');
 const q=(await send()).ask;assert.deepEqual(q.files,[]);assert.deepEqual(q.leftOut.ignored,['unpublished']);assert.deepEqual(q.missing,['unpublished/entry.js','dist/site.css']);assert.equal(calls.length,2);
 assert.equal((await send(q.proof)).id,'site');assert.equal(calls.length,3);
 assert.deepEqual((await send()).ask.missing,q.missing);
 await f.put('index.html','ok');assert.equal((await send()).id,'site');assert.equal(calls.length,4);
 await f.put('.env','hidden');const more=await send();assert.deepEqual(more.leftOut.private,['.env']);assert.equal(more.id,'site');
 call=await api(f,extra);assert.equal((await send()).id,'site');assert.equal(calls.length,6)
});
test('local ZIP warns of credentials without dropping bytes, skipping public keys, binary and oversized content',async t=>{
 const f=await fixture(t),out={};
 const secret='Authorization: Bearer demo1234';
 for(const [k,v] of Object.entries({'request.http':secret,'ascii.txt':'-----BEGIN PRIVATE KEY-----\nfixture','config.json':'{"password":"example123456789"}','code.js':'const env="gh'+'p_'+'a'.repeat(22)+'"','large.txt':'x'.repeat(2100000)+secret,'binary':Buffer.from('\0'+secret),'maps.js':'const apiKey="AI'+'za'+'a1'.repeat(17)+'"'}))await f.put(k,v);
 const zip=await (await import('./zip.mjs')).zipFolder(f.cwd,'project',out);
 assert.deepEqual(out.notice,['ascii.txt','code.js','config.json','request.http']);assert.ok(zip.includes(secret))
});
test('an orphaned Git writer blocks only commit and push, then reconciles without a second startup',async t=>{
 const f=await withHook(t,'true'),{spawn}=await import('node:child_process'),{reviewLock}=await import('./git-lock.mjs');
 const child=spawn(process.execPath,['-e','setTimeout(()=>{},30000)'],{env:f.opts.env,stdio:'ignore'});
 t.after(()=>child.kill());const end=new Promise(resolve=>child.once('exit',resolve));
 const tx=await reviewLock(f.file('.git'),f.opts);tx.started(child.pid);await tx.handle.close();
 const rec=path.join(f.store.root,'transactions',path.basename(tx.tmp).slice('code-review-'.length)+'.json');
 const item=JSON.parse(await readFile(rec));item.pid=2147483647;await writeFile(rec,JSON.stringify(item));
 const next=await new Workspace(f.store.root).init();assert.equal(await next.read(f.p.id,'notes.txt'),'untouched');
 await assert.rejects(f.part(),/Git is still finishing/);await assert.rejects(pushGit(f.opts,''),/Git is still finishing/);
 child.kill();await end;
 for(let i=0;i<60;i++){if(!await readFile(f.file('.git/index.lock')).catch(()=>null))break;await new Promise(r=>setTimeout(r,50))}
 await assert.rejects(readFile(f.file('.git/index.lock')),/ENOENT/);await f.part()
});
test('disjoint staging follows the new base and an overlapping stage stops before hooks run',async t=>{
 const f=await fixture(t);await f.seed({'profile.txt':'Welcome\nkeep\nSize 1\n'});
 await f.put('profile.txt','Welcome\nkeep\nSize 2\n');f.git('add','--','profile.txt');await f.put('profile.txt','Hello\nkeep\nSize 2\n');
 await f.commit([{...(await f.review()).files[0],hunks:[0]}]);
 assert.equal(f.git('show','HEAD:profile.txt'),'Hello\nkeep\nSize 1\n');assert.equal(f.git('show',':profile.txt'),'Hello\nkeep\nSize 2\n');
 f.git('commit','-qm','the staged edit');assert.equal(f.git('status','--porcelain'),'');
 await f.put('profile.txt','staged\nkeep\nSize 2\n');f.git('add','--','profile.txt');await f.put('profile.txt','newer\nkeep\nSize 2\n');
 await f.put('.git/hooks/pre-commit','#!/bin/sh\ntouch .git/ran\n');await chmod(f.file('.git/hooks/pre-commit'),0o755);
 await assert.rejects(f.commit((await f.review()).files),/profile.txt also has staged changes that overlap/);
 await assert.rejects(readFile(f.file('.git/ran')),/ENOENT/);
 assert.equal(f.git('show',':profile.txt'),'staged\nkeep\nSize 2\n');assert.equal(await readFile(f.file('profile.txt'),'utf8'),'newer\nkeep\nSize 2\n')
});
test('a capitalization edit in Files reaches the index and stays a single rename after editing the text',async t=>{
 const f=await fixture(t);await mkdir(f.file('src'));await f.seed({'src/guide.md':'hello'});
 const call=await api(f),{revision}=await import('./workspace.mjs');
 await call('/file/move',{from:'src/guide.md',to:'src/Guide.md',expected:revision('hello')});
 assert.equal(f.git('ls-files'),'src/Guide.md\n');await f.put('src/Guide.md','hello again');
 const {files}=await f.review();assert.deepEqual(files.map(x=>[x.path,x.from]),[['src/Guide.md','src/guide.md']]);
 await f.commit(files);assert.equal(f.git('ls-tree','-r','--name-only','HEAD'),'src/Guide.md\n');assert.equal(f.git('status','--porcelain'),'')
});
test('Review blocks hard links with an ignored, private or external name and permits fully visible links',async t=>{
 const f=await fixture(t),{link}=await import('node:fs/promises');await f.seed({'.gitignore':'local.csv\n'});
 for(const [i,n] of ['local.csv','.env','../outside','source.js'].entries()){await f.put(n,'content-'+i);await link(f.file(n),f.file(i+'.js'))}
 const {files}=await f.review(),row=n=>files.find(x=>x.path===n);
 for(const name of ['0.js','1.js','2.js']){
  const item=row(name);assert.equal(item.skipped,'Linked to another file');assert.ok(item.blocked&&!item.proof);assert.equal(item.after,'');
  await assert.rejects(f.commit([item]),/not reviewed/)}
 assert.ok(row('3.js').proof);await f.commit([row('3.js')]);assert.equal(f.git('show','HEAD:3.js'),'content-3')
});
test('ignored folders are never opened and unreadable folders are named without losing neighboring files',async t=>{
 const f=await fixture(t);await f.seed({'index.html':'hello','.gitignore':'pgdata/\n'});
 await mkdir(f.file('pgdata'));await mkdir(f.file('visible'));
 const fs=await import('node:fs'),{syncBuiltinESMExports}=await import('node:module'),read=fs.promises.readdir,opened=[];
 t.after(()=>{fs.promises.readdir=read;syncBuiltinESMExports()});
 fs.promises.readdir=async(dir,...args)=>{if([f.file('pgdata'),f.file('visible')].includes(dir)){
  opened.push(path.basename(dir));throw Object.assign(Error('fixture'),{code:'EACCES'})}return read(dir,...args)};syncBuiltinESMExports();
 const call=await api(f),list=await call('/files'),search=await call('/search?q=hello');
 assert.deepEqual(list.unreadable,['visible']);assert.ok(list.files.includes('index.html'));assert.deepEqual(search.unreadable,['visible']);assert.equal(search.matches[0].path,'index.html');
 const out={},zip=await (await import('./zip.mjs')).zipFolder(f.cwd,'',out);assert.ok(zip.includes('hello'));assert.deepEqual(out.unreadable,['visible']);assert.deepEqual(out.ignored,['pgdata']);
 assert.ok(opened.length>=3);assert.ok(!opened.includes('pgdata'))
});
test('the retired website builder cannot run a model or replace editor text',async t=>{
 const f=await fixture(t);await f.seed({'index.html':'Welcome'});
 let started=false;const call=await api(f,{status:async()=>{started=true;return {ready:true}}});
 const {projects}=await call('/list'),p=projects.find(x=>x.path===f.cwd);
 await assert.rejects(call('/build',{chatId:p.chats[0].id,prompt:'Edit',provider:'claude'}),/Workspace route not found/);
 assert.equal(started,false);assert.equal(await readFile(f.file('index.html'),'utf8'),'Welcome')
});
test('status names the local branch when a tag has the same name',async t=>{
 const f=await fixture(t);await f.seed({a:'base'});f.git('tag','main');
 assert.equal((await (await api(f))('/git')).branch,'main')
});
test('Publish binds key consent to the audience and rejects a proof for a smaller one',async t=>{
 const f=await fixture(t),sent=[],extra={aqeelos:{serve(){},autoUpdate(){},state:async()=>({paired:false}),paired:async()=>false,
  publish:async(zip,opts)=>{sent.push(opts);return {id:'site',slug:'site',visibility:sent[0].visibility}}}}; // a site keeps its audience
 await f.put('index.html','hello');await f.put('request.http','Authorization: Bearer demo1234');
 let call=await api(f,extra);const send=(visibility,allow)=>call('/publish',{visibility,allow});
 const q=await send('private');assert.deepEqual(q.ask.files,['request.http']);
 assert.ok((await send('public',q.ask.proof)).ask);assert.equal(sent.length,0);
 await send('private',q.ask.proof);call=await api(f,extra);assert.equal((await send('private')).id,'site');
 for(const visibility of ['unlisted','public']){
  const question=await send(visibility);assert.deepEqual(question.ask.files,['request.http']);
  assert.equal((await send(visibility,question.ask.proof)).visibility,'private')}
 assert.equal((await send('private')).id,'site');assert.deepEqual(sent.map(o=>o.visibility),['private','private','unlisted','public','private']);
 assert.deepEqual(sent.map(o=>o.approved),['private','private','unlisted','public','private']);
 assert.equal((await send('public')).id,'site')
});
test('a wider publish reply never increases the audience approved for a file',async t=>{
 const f=await fixture(t),extra={aqeelos:{serve(){},autoUpdate(){},state:async()=>({paired:false}),paired:async()=>false,
  publish:async()=>({id:'site',slug:'site',visibility:'public'})}};
 await f.put('request.http','Authorization: Bearer demo1234');
 const call=await api(f,extra),q=await call('/publish',{visibility:'private'});
 await call('/publish',{visibility:'private',allow:q.ask.proof});
 assert.deepEqual((await call('/publish',{visibility:'public'})).ask.files,['request.http'])
});
test('"Only my team" holds when the site was deleted or opened up elsewhere, and a later update is not stuck',async t=>{
 const {publishAudience}=await import('../app/live.mjs'),f=await fixture(t);let site,sent=0;
 const call=await api(f,{aqeelos:{serve(){},autoUpdate(){},state:async()=>({paired:false}),paired:async()=>false,
  publish:async(zip,opts)=>{site={id:'site',slug:'site',visibility:publishAudience(site,opts)};sent++;return site}}});
 const send=(visibility,allow)=>call('/publish',{visibility,allow});
 await f.put('index.html','hello');await f.put('request.http','Authorization: Bearer demo1234');
 await send('private',(await send('private')).ask.proof);assert.equal(site.visibility,'private');
 site=undefined;await send('private');assert.equal(site.visibility,'private'); // deleted under Live: the new one is for the team again
 site=undefined;await send();assert.equal(site.visibility,'private');
 site.visibility='public';
 for(const choice of ['private',undefined])await assert.rejects(send(choice),/More people can open this site/);
 assert.equal(sent,3);
 const wider=await send('public');assert.deepEqual(wider.ask.files,['request.http']);await send('public',wider.ask.proof);
 assert.equal((await send()).visibility,'public');assert.equal(sent,5);
 await rm(f.file('request.http'));assert.equal((await send()).visibility,'public')
});
test('the AI publishes an update for everyone, and keeps "only the team" when that was asked',async t=>{
 const {publishAudience}=await import('../app/live.mjs'),f=await fixture(t);let site={id:'site',slug:'site',visibility:'public'},sent=0,stream;
 const call=await api(f,{status:async()=>({ready:true}),aqeelos:{serve(){},autoUpdate(){},reportUsage:async()=>{},engine:async()=>{},state:async()=>({paired:false}),paired:async()=>false,
  agentModel:async()=>({engine:true,engineModels:[{provider:'demo',models:['kite'],efforts:{kite:['low']}}]}),
  engineRun:async()=>new Response(new ReadableStream({start(c){stream=c}})),live:async()=>({status:'live'}),
  publish:async(zip,opts)=>{site={id:'site',slug:'site',visibility:publishAudience(site,opts)};sent++;return site}}});
 await f.put('index.html','hello');await call('/publish',{visibility:'public'});
 const run=await call('/agent',{chatId:(await call('/chat',{})).id,provider:'aqeelos',osOnly:true,model:'demo::kite',effort:'low',kind:'app',mode:'ask',prompt:'Publish'});
 for(let i=0;i<100&&!stream;i++)await new Promise(r=>setTimeout(r,10));
 t.after(()=>call('/agent/stop',{id:run.id}).catch(()=>{}));
 const publish=visibility=>call('/app-tool',{op:'publish',run:run.id,visibility});
 const settled=async()=>{for(let i=0;i<100;i++){const s=await call('/app-tool',{op:'publish-status',run:run.id});if(s.state!=='sending')return s;await new Promise(r=>setTimeout(r,10))}};
 await publish();await settled();assert.equal(site.visibility,'public');assert.equal(sent,2);
 assert.match((await publish('unlisted')).message,/The site stays public/);assert.equal(sent,3);
 assert.match((await publish('private')).message,/More people can open this site than you chose. Nothing was published/);assert.equal(sent,3);
 site=undefined;await publish('private');await settled();assert.equal(site.visibility,'private','made again after it was deleted')
});
test('an index-only hook commits on the first press, names the disk difference and shows both sides',async t=>{
 const f=await withHook(t,'echo fixed > .git/fixed\ngit update-index --cacheinfo 100644 "$(git hash-object -w .git/fixed)" src.js');
 const answer=await f.commit([(await f.review()).files[0]]);
 assert.match(answer.warning,/disk.*src.js/i);assert.equal(answer.changed[0].before,'second\nkeep\nPRIVATE\n');assert.equal(answer.changed[0].after,'fixed\n');
 assert.equal(f.git('show','HEAD:src.js'),'fixed\n');assert.equal(f.git('diff','--cached','--name-only'),'');assert.equal(await f.store.read(f.p.id,'src.js'),'second\nkeep\nPRIVATE\n')
});
test('checks may add a new file and change a clean one, both shown and reconciled in the real index',async t=>{
 const f=await withHook(t,'echo generated > manifest.json\necho next > notes.txt\ngit add -- manifest.json notes.txt');
 const answer=await f.part();assert.deepEqual(answer.changed,[
  {path:'manifest.json',before:null,after:'generated\n',added:true,change:'added',skipped:''},
  {path:'notes.txt',before:'untouched',after:'next\n',added:false,change:'changed',skipped:''}]);
 assert.ok(!answer.warning);assert.equal(f.git('diff','--cached','--name-only'),'');assert.equal(f.git('show','HEAD:manifest.json'),'generated\n');
 assert.equal(await f.store.previous(f.p.versions[0].id,'notes.txt'),'untouched')
});
test('a later save is named even for a file transformed by the checks',async t=>{
 const f=await withHook(t,'echo formatted > src.js\ngit add -- src.js\necho later > src.js');
 const answer=await f.commit((await f.review()).files);
 assert.match(answer.warning,/disk.*src.js/i);assert.equal(answer.changed[0].after,'formatted\n');assert.equal(await f.store.read(f.p.id,'src.js'),'later\n')
});
test('a new credential from a check is refused even with prior consent',async t=>{
 const f=await withHook(t,'echo "Authorization: Bearer demo1234" > src.js\ngit add -- src.js');
 await assert.rejects(f.commit((await f.review()).files,'check',{allowSecrets:true}),e=>/secret/.test(e.message)&&!e.message.includes('demo1234'));
 assert.equal(f.git('show','HEAD:src.js'),'first\nkeep\nlast\n')
});
for(const race of ['deleted','moved','created'])test('push cannot update a branch '+race+' during pre-push',async t=>{
 const f=await fixture(t);await f.seed({a:'start'});const base=f.git('rev-parse','HEAD').trim();
 await f.put('a','middle');f.git('commit','-qam','middle');
 f.git('--git-dir='+f.remote,'fetch','-q',f.cwd,'HEAD:refs/heads/main');
 const ref='refs/heads/main',remote=(...args)=>f.git('--git-dir='+f.remote,...args);
 if(race==='created')remote('update-ref','-d',ref);
 await f.put('a','end');f.git('commit','-qam','end');
 const plan=await publishPlan(f.opts);
 await f.put('.git/hooks/pre-push','#!/bin/sh\nunset GIT_DIR\ngit --git-dir="$2" update-ref '+(race==='deleted'?'-d '+ref:ref+' '+base)+'\n');
 await chmod(f.file('.git/hooks/pre-push'),0o755);
 await assert.rejects(pushGit(f.opts,plan.proof),/remote branch changed.*Review the push again/);
 assert.equal(remote('for-each-ref','--format=%(objectname)',ref).trim(),race==='deleted'?'':base)
});
test('a replacement build retires names quietly, but a missing page dependency still stops delivery',async t=>{
 const f=await fixture(t),call=await api(f,{aqeelos:{serve(){},autoUpdate(){},state:async()=>({paired:false}),paired:async()=>false,
  publish:async()=>({id:'site',slug:'site'})}});
 const send=()=>call('/publish',{visibility:'private'});
 await mkdir(f.file('assets'));
 for(const version of ['first','next']){
  await f.put('index.html','<script src="/assets/'+version+'.js?t=3"></script>');
  await f.put('assets/'+version+'.js',version);
  if(version==='next')await rm(f.file('assets/first.js'));
  assert.equal((await send()).id,'site')}
 await rm(f.file('assets/next.js'));const q=(await send()).ask;
 assert.deepEqual(q.missing,['assets/next.js']);assert.deepEqual(q.removed,[]);
 await f.put('assets/next.js','back');await f.put('index.html','home');await f.put('.gitignore','assets/');
 assert.deepEqual((await send()).ask.removed,['assets/next.js']);
 await rm(f.file('assets/next.js'));assert.equal((await send()).id,'site')
});
test('Publish asks only about formerly delivered paths, even after restart or a failed upload',async t=>{
 const f=await fixture(t);let count=0,fail=false;
 const extra={aqeelos:{serve(){},autoUpdate(){},state:async()=>({paired:false}),paired:async()=>false,publish:async()=>{
  if(fail)throw Error('Transfer interrupted');count++;return {id:'site',slug:'site'}}}};
 await f.put('index.html','hello');await f.put('guide.md','guide');await f.put('logo.svg','logo');
 let call=await api(f,extra);const send=allow=>call('/publish',{visibility:'public',allow});
 assert.equal((await send()).id,'site');await f.put('.gitignore','*.log\n');await f.put('new.log','a');
 assert.deepEqual((await send()).leftOut.ignored,['new.log']);call=await api(f,extra);
 await f.put('.gitignore','*.log\nlogo.svg\n');await rm(f.file('guide.md'));
 const question=(await send()).ask;assert.deepEqual(question.removed,['logo.svg']);assert.equal(count,2);
 fail=true;await assert.rejects(send(question.proof),/interrupted/);fail=false;
 const again=(await send()).ask;assert.deepEqual(again.removed,question.removed);await f.put('another.log','b');
 assert.equal((await send(again.proof)).id,'site');assert.equal((await send()).id,'site');assert.equal(count,4)
});
test('Git checks pack small files privately, refresh same-size saves and survive a restart',async t=>{
 const f=await withHook(t,'true'),names=['a.txt','b.txt','c.txt'],{store,p,cwd}=f;
 for(const [i,n] of names.entries())await f.put(n,['first','second',''][i]);
 const backup=()=>store.checkBackup(p.id,cwd,names,new Set(['a.txt']));
 const first=await backup();await first.finish([]);
 await f.put('a.txt','later');const pending=await backup();
 assert.equal(pending.before.get('a.txt').before.toString(),'later');
 const v=p.versions[0],dir=path.join(store.root,'versions',v.id);
 const {readdir,stat,truncate}=await import('node:fs/promises'),files=await readdir(dir);
 assert.equal(files.length,1);const saved=path.join(dir,files[0]);assert.equal((await stat(saved)).mode&0o777,0o600);
 assert.ok(!(await readFile(store.statePath,'utf8')).includes('second'));
 await f.put('b.txt','lost');const reopened=await new Workspace(store.root).init();
 assert.ok(!reopened.project(p.id).versions[0].incomplete);
 for(const [i,n] of names.entries())assert.equal(await reopened.previous(v.id,n),['later','second',''][i]);
 await truncate(saved,1);const damaged=await new Workspace(store.root).init();
 assert.ok(damaged.project(p.id).versions[0].incomplete);await assert.rejects(damaged.previous(v.id,'b.txt'),/damaged|missing/)
});
test('project hooks can still match the files selected by their own Git patterns',async t=>{
 const f=await withHook(t,"git diff --cached --name-only -- '*.js' | grep -qx src.js || { echo 'missing staged JavaScript' >&2; exit 1; }");
 await f.part();
 await f.put('.git/hooks/pre-push',"#!/bin/sh\ngit ls-files -- '*.js' | grep -qx src.js || { echo 'missing JavaScript' >&2; exit 1; }\n");
 await chmod(f.file('.git/hooks/pre-push'),0o755);
 await pushGit(f.opts,(await publishPlan(f.opts)).proof);
 assert.equal(f.git('--git-dir='+f.remote,'show','main:src.js'),'second\nkeep\nlast\n')
});
test('a reopened project and Push show the same check result until it is sent',async t=>{
 const f=await fixture(t);await f.seed({'fee.js':'1\n','manual':'v1'});await f.put('fee.js','2\n');
 await f.put('.git/hooks/pre-commit','#!/bin/sh\necho 390 > fee.js\ngit add -- fee.js\n');await chmod(f.file('.git/hooks/pre-commit'),0o755);
 const open=await api(f),selection=(await open('/git/compare?base=HEAD')).files;
 const {commit,changed}=await open('/git/run',{action:'commit-selection',message:'Update fee',selection});
 assert.equal(changed[0].before,'2\n');assert.equal(changed[0].after,'390\n');
 const pathOf=id=>'/git/compare?commit='+id,checked=[{commit,files:[{path:'fee.js',change:'changed'}]}];
 const {relayAllows}=await import('./from-browser.mjs');
 assert.ok(relayAllows('GET','/api/workspace'+pathOf(commit)+'&projectId=project'));
 const again=await api(f);assert.deepEqual((await again('/git')).checked,checked);
 const state=JSON.parse(await readFile(path.join(f.root,'data/workspace.json'))),saved=state.projects.find(p=>p.path===f.cwd).checked;
 assert.deepEqual(Object.keys(saved[0]).sort(),['commit','tree']);assert.equal(f.git('show',saved[0].tree+':fee.js'),'2\n');
 await f.put('fee.js','an unrelated edit');
 assert.deepEqual(await again(pathOf(commit)),{commit,changed});await assert.rejects(again(pathOf('HEAD')),/review|available/i);
 await f.put('manual','v2');f.git('commit','--no-verify','-qm','next','--','manual');
 const plan=await again('/git?publish=push');assert.deepEqual(plan.checked,checked);
 await again('/git/run',{action:'push-reviewed',proof:plan.proof});
 assert.equal(f.git('--git-dir='+f.remote,'show','main:fee.js'),'390\n');
 assert.deepEqual((await again('/git')).checked,[]);await assert.rejects(again(pathOf(commit)),/review|available/i);
 assert.deepEqual((await (await api(f))('/git')).checked,[])
});
test('check summaries follow their branch and are retired when the branch discards the commit',async t=>{
 const f=await withHook(t,'echo hi > summary.txt\ngit add -- summary.txt'),answer=await f.commit((await f.review()).files);
 const call=await api(f),head=answer.commit;
 f.git('switch','-qc','another','HEAD~');assert.deepEqual((await call('/git')).checked,[]);
 f.git('switch','-q','main');assert.equal((await call('/git')).checked[0].commit,head);
 f.git('update-ref','refs/heads/main','HEAD~',head);assert.deepEqual((await call('/git')).checked,[]);
 assert.deepEqual(JSON.parse(await readFile(f.store.statePath)).projects.find(p=>p.path===f.cwd).checked,[])
});
test('Git cleaning up an old selection ends its notice, never Status or Push',async t=>{
 const f=await withHook(t,'echo hi > summary.txt\ngit add -- summary.txt'),answer=await f.commit((await f.review()).files),call=await api(f);
 assert.equal((await call('/git')).checked[0].commit,answer.commit);
 f.git('reflog','expire','--expire=now','--all');f.git('gc','-q','--prune=now');
 assert.deepEqual((await call('/git?publish=push')).checked,[]);assert.deepEqual((await call('/git')).checked,[]);
 await assert.rejects(call('/git/compare?commit='+answer.commit),/no longer available/)
});
test('a project that is never pushed keeps only the newest check result',async t=>{
 const f=await withHook(t,'echo x >> summary.txt\ngit add -- summary.txt');f.git('remote','remove','origin');
 const saved=async()=>(await (await api(f))('/git')).checked.map(x=>x.commit);
 const first=await f.commit((await f.review()).files);assert.deepEqual(await saved(),[first.commit]);
 await f.put('notes.txt','again');const second=await f.commit((await f.review()).files.filter(x=>x.path==='notes.txt'));
 assert.deepEqual(await saved(),[second.commit]);
 assert.equal(JSON.parse(await readFile(f.store.statePath)).projects.find(p=>p.path===f.cwd).checked.length,1)
});
test('a whole-file re-add cannot restore the executable flag the person unticked',async t=>{
 const f=await withHook(t,'git add -- src.js'),head=f.git('rev-parse','HEAD');
 await chmod(f.file('src.js'),0o755);const [row]=(await f.review()).files;
 assert.deepEqual(row.mode,{before:'100644',after:'100755'});
 await assert.rejects(commitGit(f.opts,{message:'text only',selection:[{...row,mode:false}]}),/src.js changed while the checks ran.*tick all/);
 assert.equal(f.git('rev-parse','HEAD'),head);assert.match(f.git('ls-files','-s','src.js'),/^100644/);
 assert.deepEqual((await f.review()).files[0].mode,row.mode);
 assert.equal((await commitGit(f.opts,{message:'both',selection:[{...row,mode:true}]})).changed.length,0)
});
test('a hook changing only a permission shows both modes immediately, on return and before push',async t=>{
 const f=await withHook(t,'chmod +x src.js\ngit add -- src.js');
 const r=await f.commit((await f.review()).files),call=await api(f),mode=['100644','100755'];
 assert.equal(r.changed[0].before,r.changed[0].after);assert.deepEqual(r.changed[0].mode,mode);
 assert.deepEqual((await call('/git/compare?commit='+r.commit)).changed,r.changed);
 for(const route of ['/git','/git?publish=push'])assert.deepEqual((await call(route)).checked[0].files,[{path:'src.js',change:'changed',mode}])
});
test('a check deleting an existing file is a removal on every comparison',async t=>{
 const f=await withHook(t,'git rm -- notes.txt'),r=await f.part(),call=await api(f);
 assert.deepEqual(r.changed,[{path:'notes.txt',before:'untouched',after:null,added:false,change:'removed',skipped:''}]);
 assert.deepEqual((await call('/git/compare?commit='+r.commit)).changed,r.changed);
 assert.deepEqual((await call('/git?publish=push')).checked,[{commit:r.commit,files:[{path:'notes.txt',change:'removed'}]}])
});
test('a confirmed secret may be reformatted once and stays masked when reopened',async t=>{
 const f=await withHook(t,'echo \'{ "password": "demoFixture12345" }\' > .git/new\ngit update-index --cacheinfo 100644 "$(git hash-object -w .git/new)" config.json');
 await f.put('config.json','{"password":"demoFixture12345"}\n');
 const selected=(await f.review()).files.filter(x=>x.path==='config.json');assert.ok(selected[0].secret);
 await assert.rejects(f.commit(selected),/secret/);
 const r=await f.commit(selected,'format',{allowSecrets:true}),call=await api(f);
 assert.ok(r.changed[0].hidden);assert.doesNotMatch(JSON.stringify(r.changed),/demoFixture/);
 assert.deepEqual((await call('/git/compare?commit='+r.commit)).changed,r.changed);
 assert.match(f.git('show','HEAD:config.json'),/"password": "demoFixture12345"/)
});
test('changing an approved secret or adding a second value is refused without disclosing either',async t=>{
 const f=await withHook(t,'cp .git/new config.json\ngit add -- config.json');
 for(const body of ['{"password":"otherFixture56789"}','{"password":"demoFixture12345","token":"otherFixture56789"}']){
  await f.put('config.json','{"password":"demoFixture12345"}');await f.put('.git/new',body);
  const selected=(await f.review()).files.filter(x=>x.path==='config.json');
  await assert.rejects(f.commit(selected,'format',{allowSecrets:true}),e=>/secret/.test(e.message)&&!e.message.includes('Fixture'));
  assert.equal(f.git('log','-1','--format=%s').trim(),'initial')}
});
