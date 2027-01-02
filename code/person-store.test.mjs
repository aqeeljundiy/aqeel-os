import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm,writeFile,mkdir,readFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {Workspace} from './workspace.mjs';
import {createAqeelos} from './aqeelos.mjs';
import {createWorkspaceAPI} from './workspace-api.mjs';
import {Usage} from './usage.mjs';
import {Readable} from 'node:stream';
import {EventEmitter} from 'node:events';
const base='https://example.invalid',digest=s=>createHash('sha256').update(s).digest('hex');
async function setup(t,old){
 const root=await mkdtemp(path.join(tmpdir(),'people-')),data=path.join(root,'data');
 t.after(()=>rm(root,{recursive:true,force:true,maxRetries:3}));
 const store=await new Workspace(data).init(),p=store.state.projects[0],id=p.id;
 const key='old',name='Same',mark=digest(JSON.stringify([base,digest(key).slice(0,12),name]));
 if(old){
  await writeFile(path.join(data,'aqeelos.json'),JSON.stringify({base,token:key,user:name}));
  if(!['live','team','offline-solo'].includes(old)){p.pairing=mark;p.chats[0].after=[{user:mark,key:'saved',prompt:'older'}];p.chats[0].afterPaused='Stopped'}
  if(old==='cleared')await writeFile(path.join(data,'aqeelos.json'),'{}');
  await store.persist();
  await writeFile(path.join(data,'from-browser.json'),JSON.stringify({on:true,...(old==='live'?{}:{owner:mark})}))}
 await writeFile(path.join(root,'aqeelos.json'),JSON.stringify({aqeelos:{base}}));
 await mkdir(path.join(data,'memory'));await writeFile(path.join(data,'memory/global.md'),'private');
 await writeFile(path.join(data,'limits.json'),JSON.stringify({before:{usage:1}}));
 let checks=0;
 t.mock.method(globalThis,'fetch',async(url,opt)=>{
  if(url.endsWith('/whoami')){checks++;const token=opt.headers.authorization.split(' ')[1];
   if((old==='offline'||old==='offline-solo')&&checks===1)throw Error('Connection unavailable');
   if(old==='removed'&&token===key)return Response.json({},{status:401});
   return Response.json({protocol:7,team:old==='team',name,user:token===key?'one':token.split('-')[0]})}
  if(url.includes('/avatar/'))return new Response(opt.headers.authorization.includes('one-')?'first':'second',{headers:{'content-type':'image/png'}});
  if(url.endsWith('/sync'))return Response.json({});
  throw Error('Unexpected request '+url)});
 const aq=createAqeelos({root});aq.serve=()=>{};aq.autoUpdate=()=>{};
 const api=await createWorkspaceAPI({root,aqeelos:aq,token:'here',env:{},platform:{},findExecutable:async()=>null,appUrl:()=>base,status:async()=>({})});
 const call=async(route,data,phone=false)=>{let result;const url='/api/workspace'+route,req=Object.assign(Readable.from(data?[JSON.stringify(data)]:[]),{url,socket:{remoteAddress:'127.0.0.1'},method:data?'POST':'GET',headers:{'x-local-token':'here','x-aq-device':aq.device(),...(phone?{'x-aq-relay':'1'}:{})}});
  await api(req,new EventEmitter(),new URL(url,base),(status,x)=>{if(status>=400)throw Object.assign(Error(x.error),{status});result=x});return result};
 return {root,call,id,pair:key=>aq.pair(base,key),aq,checks:()=>checks}}
for(const old of ['live','marked',null])test('private workspace follows the verified person across device keys from '+(old||'unpaired'),async t=>{
 const {call,id,pair,root,aq,checks}=await setup(t,old);
 if(!old)await pair('one-first');
 const original=aq.pairing(),first=await call('/list');assert.equal(first.projects[0].id,id);
 assert.equal((await call('/memory')).text,'private');assert.ok((await call('/usage')).limits.before);
 assert.equal((await call('/from-browser')).on,true);await call('/memory',{scope:id,text:'project notes'});
 const upload=await call('/upload',{name:'file.txt',data:Buffer.from('mine').toString('base64')});
 const check=()=>call('/upload?check=1&id='+upload.id);
 assert.equal((await check()).available,true);await new Usage(root).saveLimit('test',{usage:2});
 await pair('two-new');assert.notEqual(aq.pairing(),original);
 assert.deepEqual((await call('/list')).projects,[]);assert.deepEqual((await call('/list')).earlier,[]);
 assert.equal((await call('/memory')).text,'');await assert.rejects(call('/memory?scope='+id),{status:403});
 await assert.rejects(call('/memory',{scope:id,text:'overwrite'}),{status:403});
 assert.equal((await check()).available,false);assert.equal((await call('/from-browser')).on,false);
 assert.deepEqual((await call('/usage')).limits,{});
 await call('/memory',{scope:'global',text:'theirs'});await call('/from-browser',{on:true});
 await pair('one-new');assert.equal(aq.pairing(),original);
 assert.equal((await call('/list')).projects[0].id,id);assert.equal((await call('/from-browser')).on,true);
 assert.equal((await call('/usage')).limits.test.usage,2);assert.equal((await call('/memory')).text,'private');
 assert.equal((await call('/memory?scope='+id)).text,'project notes');assert.equal((await check()).available,true);
 if(old==='marked')assert.equal(JSON.parse(await readFile(path.join(root,'data/workspace.json'))).projects[0].chats[0].after[0].user,original);
 assert.equal(checks(),3);
});
test('an unverified earlier connection has only a local recovery action',async t=>{
 const {call,pair,id}=await setup(t,'removed');await pair('one-new');
 const list=await call('/list');assert.deepEqual(list.projects,[]);assert.equal(list.earlier.length,1);
 const row=list.earlier[0];assert.equal(row.count,1);assert.equal(row.name,'Same');
 assert.equal((await call('/list',undefined,true)).earlier,undefined);
 await assert.rejects(call('/project/recover',{id:row.id},true),{status:403});
 await call('/project/recover',{id:row.id});assert.equal((await call('/list')).projects[0].id,id);
 await assert.rejects(call('/project/recover',{id:row.id}));await pair('two-new');assert.deepEqual((await call('/list')).earlier,[]);
});
test('a legacy computer unpaired before upgrade does not pass its loose files to the next person',async t=>{
 const {call,pair,id}=await setup(t,'cleared');
 assert.equal((await call('/memory')).text,'');
 await pair('two-next');assert.deepEqual((await call('/list')).projects,[]);
 assert.deepEqual((await call('/usage')).limits,{});assert.equal((await call('/memory')).text,'');
 assert.equal((await call('/from-browser')).on,false);
 await pair('one-back');const earlier=(await call('/list')).earlier;
 assert.equal(earlier.length,1);await call('/project/recover',{id:earlier[0].id});
 assert.equal((await call('/list')).projects[0].id,id);
 assert.equal((await call('/memory')).text,'private');assert.ok((await call('/usage')).limits.before)
});

test('an agent picture cached on one connection cannot answer for the next account',async t=>{
 const {aq,pair}=await setup(t);await pair('one-key');
 assert.equal((await aq.avatar('shared','same')).body.toString(),'first');
 await pair('two-key');assert.equal((await aq.avatar('shared','same')).body.toString(),'second')
});

test('a schedule chooser, save and manual run are scoped to the current person',async t=>{
 const {call,pair,id}=await setup(t,null);await pair('one-first');
 const row={name:'First',id:'weekly',projectId:id,prompt:'Private',every:'week',time:'12:00',provider:'codex',enabled:false};
 await Promise.all([call('/extensions',{schedules:[row]}),call('/settings',{instructions:'Keep these settings'})]);
 assert.equal((await call('/settings')).instructions,'Keep these settings');await pair('two-next');
 const second=await call('/project',{name:'Second'});
 for(const url of ['/schedules','/extensions?projectId=']){
  const list=await call(url);assert.deepEqual(list.projects.map(p=>p.id),[second.id]);assert.deepEqual(list.schedules,[])}
 await assert.rejects(call('/extensions',{schedules:[row]}),/Choose a project/);
 await assert.rejects(call('/schedules/run',{id:row.id}),/not found/);
 await call('/extensions',{schedules:[{...row,name:'Second',projectId:second.id}]});
 assert.notEqual((await call('/schedules')).schedules[0].id,row.id);
 await pair('one-again');assert.deepEqual((await call('/schedules')).schedules.map(s=>s.name),['First']);
 await call('/extensions',{schedules:[]});await pair('two-again');
 assert.deepEqual((await call('/schedules')).schedules.map(s=>s.name),['Second']);
});

import {readdir,stat} from 'node:fs/promises';
import {pairedIdentity,personStore} from './pairing.mjs';
test('a cleared link quarantines old work, preserving one rollback copy outside project folders',async t=>{
 const root=await mkdtemp(path.join(tmpdir(),'old-data-')),dir=path.join(root,'data');
 t.after(()=>rm(root,{recursive:true,force:true,maxRetries:3}));
 const store=await new Workspace(dir).init(),p=store.state.projects[0];
 p.chats[0].messages.push({role:'user',text:'Earlier words'});await store.persist();
 await writeFile(path.join(dir,'aqeelos.json'),'{}');await mkdir(path.join(dir,'memory'));await writeFile(path.join(dir,'memory/global.md'),'Before');
 const people=personStore(store,dir);await people.disconnected();
 const a={base,device:'before',userId:'same',paired:true,team:true,installId:'fixture'},owner=pairedIdentity(a);
 assert.notEqual(p.pairing,owner);await people.connect(a);const [row]=people.earlier(owner);
 assert.ok(row.unclaimed);assert.equal(row.count,1);assert.notEqual(p.pairing,owner);await people.recover(owner,row.id);
 assert.equal(p.pairing,owner);assert.equal(people.earlier(owner).length,0);
 assert.equal(pairedIdentity({...a,base:'https://moved.invalid',device:'after'}),owner);
 assert.notEqual(pairedIdentity({...a,installId:'separate'}),owner);
 const backups=(await readdir(root)).filter(name=>name.startsWith('data-before-people-'));assert.equal(backups.length,1);
 assert.deepEqual(people.withdrawals.pending,[p.id]);
 const copy=path.join(root,backups[0]);
 assert.equal(await readFile(path.join(copy,'memory/global.md'),'utf8'),'Before');
 assert.equal(JSON.parse(await readFile(path.join(copy,'workspace.json'))).projects[0].pairing,undefined);
 await assert.rejects(stat(path.join(copy,'projects')),{code:'ENOENT'});
});

test('re-pairing once online verifies the surviving key before switching to the new one',async t=>{
 const {call,pair,id}=await setup(t,'offline');
 await pair('one-again');
 const list=await call('/list');assert.deepEqual(list.earlier,[]);assert.equal(list.projects[0].id,id);
 assert.equal((await call('/memory')).text,'private');assert.equal((await call('/from-browser')).on,true);
 await pair('two-next');assert.deepEqual((await call('/list')).projects,[]);assert.equal((await call('/memory')).text,'');
});
test('written instructions, saved prompts, helper roles and custom designs only follow the same person',async t=>{
 const {call,pair}=await setup(t,'live');
 await call('/settings',{instructions:'First private words',agents:[{name:'work',description:'demo',instructions:'First role'}]});
 await call('/extensions',{prompts:[{name:'mine',text:'First draft'}]});
 await call('/design-system',{id:'mine',name:'First drawing'});
 const inspect=async()=>JSON.stringify([await call('/settings'),await call('/extensions'),await call('/design-systems')]);
 for(const word of ['First private words','First draft','First role','First drawing'])assert.ok((await inspect()).includes(word),word);
 await pair('two-next');assert.doesNotMatch(await inspect(),/First (private words|draft|role|drawing)/);
 await call('/settings',{instructions:'Second private words'});await call('/design-system',{id:'mine',name:'Second drawing'});
 await pair('one-back');const mine=await inspect();
 assert.doesNotMatch(mine,/Second (private words|drawing)/);assert.match(mine,/First private words/);assert.match(mine,/First drawing/)
});
test('a full disk makes the rollback copy smaller or leaves it out, and never stops Code from starting',async t=>{
 const fs=(await import('node:fs/promises')).default,{syncBuiltinESMExports}=await import('node:module'),cp=fs.cp;
 t.after(()=>{fs.cp=cp;syncBuiltinESMExports()});t.mock.method(console,'warn',()=>{});
 for(const [full,left] of [[/uploads/,1],[/./,0]]){
  const root=await mkdtemp(path.join(tmpdir(),'full-disk-')),dir=path.join(root,'data');t.after(()=>rm(root,{recursive:true,force:true,maxRetries:3}));
  const store=await new Workspace(dir).init(),p=store.state.projects[0];p.chats[0].messages.push({role:'user',text:'Earlier words'});await store.persist();
  await writeFile(path.join(dir,'aqeelos.json'),'{}');for(const d of ['memory','uploads','versions/one'])await mkdir(path.join(dir,d),{recursive:true});
  await writeFile(path.join(dir,'memory/global.md'),'Before');await writeFile(path.join(dir,'uploads/a.png'),'x');await writeFile(path.join(dir,'versions/one/0.before'),'x');
  const tried=[];fs.cp=(from,...rest)=>{tried.push(path.basename(from));return full.test(from)?Promise.reject(Object.assign(Error('No space left'),{code:'ENOSPC'})):cp(from,...rest)};syncBuiltinESMExports();
  await personStore(store,dir).disconnected();assert.ok(!tried.includes('versions'),'saved versions are never copied');
  const copies=(await readdir(root)).filter(n=>n!=='data');assert.equal(copies.length,left,'and no half copy stays');assert.equal(!!store.state.noCopy,!left);
  assert.equal(store.state.peopleVersion,8);assert.equal(await readFile(path.join(dir,'people/unclaimed/memory/global.md'),'utf8'),'Before');assert.equal(await readFile(path.join(dir,'people/unclaimed/uploads/a.png'),'utf8'),'x')}
});
test('legacy writing alone waits for recovery, and rollback includes every managed directory',async t=>{
 const {preferences,staysInPlace}=await import('./pairing.mjs'),root=await mkdtemp(path.join(tmpdir(),'upgrade-')),dir=path.join(root,'data');
 t.after(()=>rm(root,{recursive:true,force:true,maxRetries:3}));
 const store=await new Workspace(dir).init(),people=personStore(store,dir),prefs=preferences(store,dir);
 await writeFile(path.join(dir,'aqeelos.json'),'{}');
 await writeFile(path.join(dir,'settings.json'),JSON.stringify({instructions:'local note',prompts:[{name:'mine'}],webAccess:false}));
 for(const name of ['comments','design-systems','new-store',...staysInPlace]){
  await mkdir(path.join(dir,name),{recursive:true});await writeFile(path.join(dir,name,'note.json'),'{}')}
 const dirs=(await readdir(dir,{withFileTypes:true})).filter(e=>e.isDirectory()).map(e=>e.name);
 await people.disconnected();
 const owner='person-test',copy=path.join(root,(await readdir(root)).find(n=>n.startsWith('data-before-people-')));
 for(const d of dirs)assert.equal((await readdir(copy)).includes(d),!staysInPlace.has(d),d);
 assert.equal(JSON.parse(await readFile(path.join(copy,'settings.json'))).instructions,'local note');
 assert.equal((await prefs.readSettings(owner)).instructions,undefined);
 const [row]=people.earlier(owner);assert.ok(row.unclaimed);
 await people.recover(owner,row.id);assert.deepEqual(await prefs.readSettings(owner),{instructions:'local note',prompts:[{name:'mine'}],webAccess:false});
 assert.equal(await readFile(path.join(dir,'people',owner,'design-systems','note.json'),'utf8'),'{}')
});
test('the first pairing on an already shared v7 desk is not evidence of authorship',async t=>{
 const {preferences}=await import('./pairing.mjs'),root=await mkdtemp(path.join(tmpdir(),'shared-upgrade-')),dir=path.join(root,'data');
 t.after(()=>rm(root,{recursive:true,force:true,maxRetries:3}));
 const store=await new Workspace(dir).init(),people=personStore(store,dir),prefs=preferences(store,dir);
 const a={base,userId:'one',paired:true,team:true},b={...a,userId:'two'};
 store.state.peopleVersion=7;store.state.firstPerson=pairedIdentity(a);store.state.projects[0].pairing=pairedIdentity(b);
 await writeFile(path.join(dir,'settings.json'),JSON.stringify({instructions:'unknown writer'}));await store.persist();
 await people.connect(a);await people.connect(b);
 for(const user of [a,b])assert.equal((await prefs.readSettings(pairedIdentity(user))).instructions,undefined);
 const [row]=people.earlier(pairedIdentity(b));assert.equal(row.unclaimed,true);
 await people.recover(pairedIdentity(b),row.id);
 assert.equal((await prefs.readSettings(pairedIdentity(b))).instructions,'unknown writer')
});

test('recover just one earlier project, then the writing, then the remaining project under a different account',async t=>{
 const root=await mkdtemp(path.join(tmpdir(),'recover-')),dir=path.join(root,'data');
 t.after(()=>rm(root,{recursive:true,force:true,maxRetries:4}));
 const store=await new Workspace(dir).init(),first=store.state.projects[0],second=await store.createProject('Second');
 first.chats[0].messages=[{attachments:[{id:'picture'},{id:'shared'}]}];
 second.chats[0].messages=[{attachments:[{id:'other-picture'},{id:'shared'}]}];
 await store.persist();await mkdir(path.join(dir,'uploads'));await writeFile(path.join(dir,'uploads','picture'),'first only');
 await writeFile(path.join(dir,'uploads','other-picture'),'second only');await writeFile(path.join(dir,'uploads','shared'),'both');
 await writeFile(path.join(dir,'aqeelos.json'),'{}');
 await writeFile(path.join(dir,'settings.json'),JSON.stringify({instructions:'Older',prompts:[{name:'mine',text:'older'}],agents:[{name:'helper',description:'older'}]}));
 await mkdir(path.join(dir,'design-systems'));await writeFile(path.join(dir,'design-systems','sample.json'),JSON.stringify({id:'sample',name:'Old'}));
 const people=personStore(store,dir);await people.disconnected();
 const a={paired:true,base,userId:'one',team:true},b={...a,userId:'two'},owner=pairedIdentity(a);
 await people.connect(a);const [row]=people.earlier(owner),id=row.id;
 assert.deepEqual(row.projects,[first,second].map(({id,name})=>({id,name})));assert.equal(row.writing,true);
 for(const selection of [{projects:[]},{projects:['unknown']},{projects:'all'},{writing:'no'}])await assert.rejects(people.recover(owner,id,selection));
 const left=await people.recover(owner,id,{projects:[first.id],writing:false});
 assert.equal(left.earlier[0].count,1);assert.equal(left.earlier[0].writing,true);
 assert.equal(await readFile(path.join(dir,'people',owner,'uploads','picture'),'utf8'),'first only');
 await assert.rejects(people.recover(owner,id,{projects:[first.id]}));
 const own=path.join(dir,'people',owner);
 await writeFile(path.join(own,'personal.json'),JSON.stringify({instructions:'New',prompts:[{name:'mine',text:'new'}],agents:[{name:'helper',description:'new'}]}));
 await mkdir(path.join(own,'design-systems'));await writeFile(path.join(own,'design-systems','sample.json'),JSON.stringify({id:'sample',name:'New'}));
 const rest=await people.recover(owner,id,{writing:true,projects:[]});assert.equal(rest.earlier[0].writing,false);
 const saved=JSON.parse(await readFile(path.join(own,'personal.json')));
 assert.equal(saved.instructions,'New');assert.deepEqual(saved.prompts.map(p=>p.name),['mine','mine (earlier)','Earlier instructions']);
 assert.equal(saved.prompts[2].text,'Older');assert.equal(saved.agents[1].name,'helper (earlier)');
 assert.equal((await readdir(path.join(own,'design-systems'))).length,2);
 await people.connect(b);assert.equal(people.earlier(pairedIdentity(b))[0].projects[0].id,second.id);
 const done=await people.recover(pairedIdentity(b),id);assert.deepEqual(done.earlier,[]);
 assert.equal(first.pairing,owner);assert.equal(second.pairing,pairedIdentity(b));
 const other=path.join(dir,'people',pairedIdentity(b));
 assert.equal(await readFile(path.join(other,'uploads','other-picture'),'utf8'),'second only');
 await assert.rejects(readFile(path.join(own,'uploads','other-picture')),{code:'ENOENT'});
 for(const person of [own,other])assert.equal(await readFile(path.join(person,'uploads','shared'),'utf8'),'both');
 await assert.rejects(readFile(path.join(dir,'people',id,'personal.json')),{code:'ENOENT'})
});

test('only a different first pairing releases untouched work and unchanged writing, even after a restart',async t=>{
 const root=await mkdtemp(path.join(tmpdir(),'assumed-')),dir=path.join(root,'data');
 t.after(()=>rm(root,{recursive:true,force:true,maxRetries:4}));
 const a={base,device:'first',userId:'one',team:true,paired:true},b={...a,userId:'two'};
 const first=pairedIdentity(a),second=pairedIdentity(b);
 const store=await new Workspace(dir).init(),before=store.state.projects[0],used=await store.createProject('Worked here');
 before.chats[0].messages=[{role:'user',text:'unchanged'}];await store.persist();
 await writeFile(path.join(dir,'settings.json'),JSON.stringify({instructions:'Earlier text',prompts:[{name:'mine',text:'Draft'}]}));
 await mkdir(path.join(dir,'browser-profile'));await writeFile(path.join(dir,'browser-profile','session'),'original');
 const people=personStore(store,dir);await people.connect({...a,existingKey:true});
 const {preferences}=await import('./pairing.mjs'),prefs=preferences(store,dir);
 assert.deepEqual(people.earlier(first),[]);assert.equal((await prefs.readSettings(first)).instructions,'Earlier text');
 assert.equal(store.state.projects.every(p=>p.pairing===first),true);
 await prefs.editSettings(s=>{s.instructions='Changed here'},first);
 before.seenAt=Date.now();used.chats[0].messages.push({role:'user',text:'new work'});await store.persist();
 const fresh=await new Workspace(dir).init(),again=personStore(fresh,dir);await again.connect({...a,device:'another'});
 assert.deepEqual(again.earlier(first),[]);await again.connect(b);
 const [row]=again.earlier(second);assert.equal(row.writing,true);assert.deepEqual(row.projects,[{id:before.id,name:before.name}]);
 assert.equal(fresh.project(used.id).pairing,first);assert.equal(fresh.state.browserOwner||fresh.state.firstPerson,first);
 await again.recover(second,row.id);
 assert.equal(fresh.state.browserOwner||fresh.state.firstPerson,first);assert.equal(await readFile(path.join(dir,'browser-profile','session'),'utf8'),'original');
 assert.equal((await prefs.readSettings(second)).instructions,undefined);assert.equal((await prefs.readSettings(second)).prompts[0].text,'Draft');
 assert.equal((await prefs.readSettings(first)).instructions,'Changed here');assert.deepEqual((await prefs.readSettings(first)).prompts,[]);
 await again.connect(a);assert.deepEqual(again.earlier(first),[]);assert.equal(fresh.project(before.id).pairing,second)
});

test('a newly paired empty computer keeps the first project and a schedule counts as new work',async t=>{
 for(const existing of [false,true]){
  const root=await mkdtemp(path.join(tmpdir(),'desk-')),dir=path.join(root,'data');
  t.after(()=>rm(root,{recursive:true,force:true,maxRetries:4}));
  const store=await new Workspace(dir).init(),p=store.state.projects[0],people=personStore(store,dir);
  if(existing)p.chats[0].messages=[{role:'user',text:'earlier'}];
  const a={base,userId:'one',paired:true,team:true,existingKey:true};
  await people.connect(a);
  if(existing)await writeFile(path.join(dir,'settings.json'),JSON.stringify({schedules:[{projectId:p.id,name:'New schedule'}]}));
  await people.connect({...a,userId:'two',existingKey:false});assert.equal(p.pairing,pairedIdentity(a));
  assert.deepEqual(people.earlier(pairedIdentity(a)),[])
 }
});

test('a browser used by the existing account stays there even for a recovered project',async t=>{
 const dir=await mkdtemp(path.join(tmpdir(),'earlier-browser-'));
 t.after(()=>rm(dir,{recursive:true,force:true,maxRetries:4}));
 const store=await new Workspace(dir).init(),p=store.state.projects[0];
 const folder=path.join(await store.folder(p.id),'.aqeelos','browser');
 await mkdir(folder,{recursive:true});await writeFile(path.join(folder,'session'),'kept');
 const a={base,paired:true,userId:'first',team:true,existingKey:true},b={...a,userId:'second',existingKey:false};
 const people=personStore(store,dir);await people.connect(a);assert.deepEqual(people.earlier(pairedIdentity(a)),[]);
 await people.connect(b);const [row]=people.earlier(pairedIdentity(b));assert.equal(row.writing,false);
 assert.equal(store.state.browserOwner||store.state.firstPerson,pairedIdentity(a));
 await people.recover(pairedIdentity(b),row.id);
 assert.equal(store.state.browserOwner||store.state.firstPerson,pairedIdentity(a));
 assert.equal(await readFile(path.join(folder,'session'),'utf8'),'kept')
});

test('a linked folder, hidden system files or a broken file never stop Code from starting',async t=>{
 const root=await mkdtemp(path.join(tmpdir(),'odd-files-')),dir=path.join(root,'data');
 t.after(()=>rm(root,{recursive:true,force:true,maxRetries:4}));
 const store=await new Workspace(dir).init(),{symlink,readlink}=await import('node:fs/promises');
 const a={base,userId:'one',paired:true,team:true},own=path.join(dir,'people',pairedIdentity(a));
 await mkdir(path.join(root,'shared'));await writeFile(path.join(root,'shared/d.json'),'{"id":"d","name":"D"}');
 await symlink(path.join('..','shared'),path.join(dir,'design-systems'),'dir');
 const people=personStore(store,dir),owner=pairedIdentity(a);
 await people.connect(a);
 const [row]=people.earlier(owner);assert.equal(row.writing,true);
 await assert.rejects(readlink(path.join(own,'design-systems')),{code:'ENOENT'});
 await people.recover(owner,row.id);
 assert.equal(await readlink(path.join(own,'design-systems')),path.join(root,'shared'));
 assert.equal(await readFile(path.join(own,'design-systems/d.json'),'utf8'),'{"id":"d","name":"D"}');
 // Files an older version wrote again after going back, beside the person's own.
 const pairs=[['uploads/.DS_Store','one','two'],['uploads/same','one','two'],['limits.json','{"a":1}','{broken']];
 for(const [name,mine,older] of pairs)for(const [at,text] of [[own,mine],[dir,older]]){
  await mkdir(path.dirname(path.join(at,name)),{recursive:true});await writeFile(path.join(at,name),text)}
 // A design that is a link to the file beside it still opens after both have moved.
 const {symlink:point}=await import('node:fs/promises');await rm(path.join(own,'design-systems'));
 await mkdir(path.join(dir,'design-systems'));await writeFile(path.join(dir,'design-systems/olive.txt'),'{"name":"Olive"}');
 await point('olive.txt',path.join(dir,'design-systems/olive.json'));
 await personStore(await new Workspace(dir).init(),dir).connect(a);
 assert.equal(await readFile(path.join(own,'design-systems/olive.json'),'utf8'),'{"name":"Olive"}');
 for(const [name,mine,older] of pairs){
  assert.equal(await readFile(path.join(own,name),'utf8'),mine);
  assert.equal(await readFile(path.join(own,name+' (earlier)'),'utf8'),older)}
});
test('a failed phone cleanup never blocks pairing and survives restart until the new server confirms',async t=>{
 const {aq,root,id}=await setup(t,'team'),moved='https://moved.invalid',answer=globalThis.fetch,posts=[];
 process.env.AQEELOS_ORIGINS=moved;t.after(()=>{delete process.env.AQEELOS_ORIGINS});
 let confirmed=false;
 t.mock.method(globalThis,'fetch',async(url,opt)=>{
  if(!url.endsWith('/work/chats'))return answer(url,opt);
  posts.push([new URL(url).origin,opt.headers.authorization,JSON.parse(opt.body)]);
  return url.startsWith(base)?Response.json({},{status:502}):Response.json(confirmed?{retired:true}:{ok:true})});
 await aq.pair(base,'one-new');assert.deepEqual(posts,[]);
 await aq.pair(moved,'two-new');assert.equal((await aq.state()).base,moved);
 assert.deepEqual(posts.map(([site,key])=>[site,key]).sort(),[[base,'Bearer one-new'],[moved,'Bearer two-new']].sort());
 const pending=async()=>JSON.parse(await readFile(path.join(root,'data/workspace.json'))).withdraw;
 assert.deepEqual(await pending(),[id]);assert.equal(posts[0][2].retire[0],id);
 const again=createAqeelos({root});again.serve=()=>{};again.autoUpdate=()=>{};
 confirmed=true;
 await createWorkspaceAPI({root,aqeelos:again,token:'test',env:{},platform:{},findExecutable:async()=>null,appUrl:()=>base,status:async()=>({})});
 for(let i=0;i<50&&(await pending());i++)await new Promise(r=>setTimeout(r,10));
 assert.equal(await pending(),undefined);assert.equal(posts.at(-1)[1],'Bearer two-new');
 assert.deepEqual(posts.at(-1)[2].retire,[id])
});
test('disconnect attempts cleanup once and a later key finishes a failed withdrawal',async t=>{
 const {aq,root,id}=await setup(t,'team'),answer=globalThis.fetch,requests=[];
 t.mock.method(globalThis,'fetch',async(url,o)=>{
  if(!url.endsWith('/work/chats'))return answer(url,o);
  requests.push(JSON.parse(o.body));
  if(requests.length===1)throw Error('Unavailable');
  return Response.json({retired:true})});
 await aq.unpair();assert.equal(requests.length,1);assert.equal(requests[0].leaving,true);
 const pending=async()=>JSON.parse(await readFile(path.join(root,'data/workspace.json'))).withdraw;
 assert.deepEqual(await pending(),[id]);await aq.pair(base,'two-new');
 assert.equal(requests.length,2);assert.deepEqual(requests[1].retire,[id]);assert.equal(await pending(),undefined)
});
test('a verified solo move keeps a legacy desk and its phone switch without asking when the old site is unavailable',async t=>{
 const {aq,call,id}=await setup(t,'offline-solo'),moved='https://moved.invalid',answer=globalThis.fetch;
 process.env.AQEELOS_ORIGINS=moved;t.after(()=>{delete process.env.AQEELOS_ORIGINS});
 let attempts=0;
 t.mock.method(globalThis,'fetch',async(url,o)=>{
  if(url.startsWith(base)){attempts++;return Response.json({},{status:502})}
  return answer(url,o)});
 await aq.pair(moved,'owner-new');
 assert.equal(attempts,1);assert.equal((await call('/list')).projects[0].id,id);
 assert.deepEqual((await call('/list')).earlier,[]);assert.equal((await call('/from-browser')).on,true);
 assert.equal((await call('/memory')).text,'private')
});

test('scheduled work stays recoverable even when the timer wrote a version, a personal follow-up stays private',async t=>{
 const dir=await mkdtemp(path.join(tmpdir(),'timer-desk-'));
 t.after(()=>rm(dir,{recursive:true,force:true,maxRetries:4}));
 const store=await new Workspace(dir).init(),a=store.state.projects[0],b=await store.createProject('Replied');
 const link={base,paired:true,userId:'first',team:true,existingKey:true},people=personStore(store,dir);
 await people.connect(link);
 for(const p of [a,b]){
  const c=await store.createChat(p.id);c.scheduled='weekly';
  c.messages.push({role:'user',text:'Schedule'},{role:'assistant',text:'Done'});
  p.versions.unshift({id:'v',chatId:c.id,time:Date.now()})}
 b.chats[0].messages.push({role:'user',text:'My own message'});
 await store.persist();assert.deepEqual(await people.untouched(),[a.id]);
 await people.connect({...link,userId:'second'});
 assert.equal(a.pairing,'unclaimed');assert.equal(b.pairing,pairedIdentity(link))
});

for(const [what,change,stays] of [['a new title',c=>{c.title='My title'},true],['a goal',c=>{c.goal='Finish it'},true],
 ['a temporary chat that goes at the next start',(c,p)=>{p.chats=p.chats.filter(x=>!x.temporary)},false]])test(what+(stays?' keeps':' does not give')+' a project on a provisional desk',async t=>{
 const dir=await mkdtemp(path.join(tmpdir(),'claim-'));t.after(()=>rm(dir,{recursive:true,force:true,maxRetries:4}));
 const store=await new Workspace(dir).init(),p=store.state.projects[0],people=personStore(store,dir);
 p.chats[0].messages=[{role:'user',text:'Earlier'}];(await store.createChat(p.id)).temporary=true;await store.persist();
 const link={base,paired:true,userId:'first',team:true,existingKey:true};
 await people.connect(link);change(p.chats.find(c=>!c.temporary),p);
 await people.connect({...link,userId:'second',existingKey:false});
 assert.equal(p.pairing,stays?pairedIdentity(link):'unclaimed')
});
test('the only person of another server gets nothing from a desk whose earlier person had a different name',async t=>{
 const {aq,call,id}=await setup(t,'offline-solo'),moved='https://moved.invalid',answer=globalThis.fetch;
 process.env.AQEELOS_ORIGINS=moved;t.after(()=>{delete process.env.AQEELOS_ORIGINS});
 t.mock.method(globalThis,'fetch',async(url,o)=>url.startsWith(base)?Response.json({},{status:502}):
  url.endsWith('/whoami')?Response.json({...await (await answer(url,o)).json(),name:'Another'}):answer(url,o));
 await aq.pair(moved,'owner-new');
 const list=await call('/list');assert.equal(list.projects.some(p=>p.id===id),false);
 assert.equal(list.earlier.some(g=>g.projects.some(p=>p.id===id)),true,'one press in Choose brings it back');
 assert.equal((await call('/from-browser')).on,false);assert.equal((await call('/memory')).text,'')
});
test('a personal project note on a provisional desk survives a restart and stays with its author',async t=>{
 const {root,id,call,aq}=await setup(t,'team'),owner=aq.pairing();
 await call('/memory',{scope:id,text:'Personal project note'});
 const store=await new Workspace(path.join(root,'data')).init(),people=personStore(store,store.root);
 await people.connect({base,paired:true,userId:'two',team:true});
 assert.equal(store.project(id).pairing,owner);assert.equal(people.earlier('two').some(g=>g.projects.some(x=>x.id===id)),false)
});

test('only an unclaimed profile can be taken with writing, and it cannot replace a more recent sign-in',async t=>{
 const dir=await mkdtemp(path.join(tmpdir(),'login-'));
 t.after(()=>rm(dir,{recursive:true,force:true,maxRetries:4}));
 const store=await new Workspace(dir).init(),people=personStore(store,dir);
 await writeFile(path.join(dir,'aqeelos.json'),'{}');await writeFile(path.join(dir,'settings.json'),'{"instructions":"Old"}');
 await mkdir(path.join(dir,'browser-profile'));await people.disconnected();
 const a={base,paired:true,userId:'one',team:true},b={...a,userId:'two'};
 await people.connect(a);
 const mine=path.join(dir,'people',pairedIdentity(a),'browser-profile');
 await mkdir(mine,{recursive:true});await writeFile(path.join(mine,'session'),'new login');
 const [row]=people.earlier(pairedIdentity(a));
 await people.recover(pairedIdentity(a),row.id);
 assert.equal(store.state.browserOwner||store.state.firstPerson,'unclaimed');
 assert.equal(await readFile(path.join(mine,'session'),'utf8'),'new login');
 assert.deepEqual(people.earlier(pairedIdentity(a)),[]);
 await people.connect(b);const [left]=people.earlier(pairedIdentity(b));
 assert.equal(left.writing,true);assert.equal(left.count,0);
 await people.recover(pairedIdentity(b),left.id);
 assert.equal(store.state.browserOwner,pairedIdentity(b))
});

for(const folder of [true,false])test('a linked design '+(folder?'directory':'file')+' follows recovery without reading its target as a change',async t=>{
 const root=await mkdtemp(path.join(tmpdir(),'linked-design-')),dir=path.join(root,'data'),target=path.join(root,'themes');
 t.after(()=>rm(root,{recursive:true,force:true,maxRetries:4}));
 const {symlink,readlink,lstat}=await import('node:fs/promises');
 const store=await new Workspace(dir).init(),people=personStore(store,dir);
 const a={base,paired:true,userId:'first',team:true,existingKey:true},b={...a,userId:'second',existingKey:false};
 const name=folder?'design-systems':'design-systems/one.json',file=path.join(target,'one.json');
 await mkdir(target);await writeFile(file,'{"name":"First"}');
 const inode=(await lstat(file)).ino,source=path.join(dir,name);
 if(!folder)await mkdir(path.dirname(source));
 await symlink(path.relative(path.dirname(source),folder?target:file),source,folder?'dir':'file');
 await people.connect(a);await writeFile(file,'{"name":"Changed at source"}');
 await people.connect(b);
 const [row]=people.earlier(pairedIdentity(b));assert.equal(row.writing,true);
 const location=owner=>path.join(dir,'people',owner,name);
 await assert.rejects(lstat(location(pairedIdentity(a))),{code:'ENOENT'});
 await people.recover(pairedIdentity(b),row.id,{writing:true});
 assert.equal(await readlink(location(pairedIdentity(b))),folder?target:file);
 assert.equal((await lstat(file)).ino,inode);assert.equal(await readFile(file,'utf8'),'{"name":"Changed at source"}');
 assert.equal(people.earlier(pairedIdentity(b)).some(r=>r.writing),false)
});
