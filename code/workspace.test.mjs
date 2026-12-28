import test from 'node:test';import assert from 'node:assert/strict';import {mkdtemp,mkdir,symlink} from 'node:fs/promises';import path from 'node:path';import os from 'node:os';import {Workspace,validateFile} from './workspace.mjs';
test('rejects traversal, hidden files, Windows aliases and unsupported executable paths',()=>{for(const name of ['../index.html','C:/file.js','a\\b.js','.env','sub/../file.html','CON.html','file.ps1','a./file.js'])assert.throws(()=>validateFile(name));assert.equal(validateFile('js/app.js'),'js/app.js')});
test('projects, chats, nested files and recoverable versions persist across restart',async()=>{const dir=await mkdtemp(path.join(os.tmpdir(),'cba-store-'));const w=await new Workspace(dir).init();const p=w.state.projects[0];await w.apply(p.id,[{path:'index.html',content:'first'},{path:'css/style.css',content:'body{}'}],'Initial build');const v=await w.apply(p.id,[{path:'index.html',content:'second'}],'Revision');assert.equal(await w.read(p.id,'index.html'),'second');await w.restore(p.id,v.id);assert.equal(await w.read(p.id,'index.html'),'first');const reloaded=await new Workspace(dir).init();assert.equal(reloaded.project(p.id).versions.length,3);assert.deepEqual(await reloaded.listFiles(p.id),['css/style.css','index.html']);await assert.rejects(w.apply(p.id,[{path:'index.html',content:'bad'},{path:'../other.html',content:'bad'}],'invalid'));assert.equal(await w.read(p.id,'index.html'),'first');});

test('files move and delete as recoverable versions',async()=>{const dir=await mkdtemp(path.join(os.tmpdir(),'cba-move-'));const w=await new Workspace(dir).init();const id=w.state.projects[0].id;
 await w.apply(id,[{path:'about.html',content:'<p>About</p>'}],'Add about');
 const moved=await w.moveFile(id,'about.html','pages/about.html');assert.equal(await w.read(id,'pages/about.html'),'<p>About</p>');await assert.rejects(w.read(id,'about.html'));
 await w.apply(id,[{path:'about.html',content:'x'}],'Recreate');await assert.rejects(w.moveFile(id,'pages/about.html','about.html'),/already exists/);
 await w.restore(id,moved.id);assert.equal(await w.read(id,'about.html'),'<p>About</p>');await assert.rejects(w.read(id,'pages/about.html'));
 const del=await w.deleteFile(id,'about.html');await assert.rejects(w.read(id,'about.html'));await w.revertFile(id,del.id,'about.html');assert.equal(await w.read(id,'about.html'),'<p>About</p>');
 await assert.rejects(w.deleteFile(id,'missing.html'),/no longer exists/);await assert.rejects(w.moveFile(id,'about.html','../out.html'));});
test('deleting a project removes its folder, and start-up sweeps folders no project points to',async()=>{const dir=await mkdtemp(path.join(os.tmpdir(),'cba-sweep-'));const w=await new Workspace(dir).init();
 const keep=w.state.projects[0],gone=await w.createProject('Gone');await mkdir(path.join(dir,'projects','orphan'),{recursive:true});
 await w.removeProject(gone.id);await w.sweep();const {readdir}=await import('node:fs/promises');const left=await readdir(path.join(dir,'projects'));
 assert.deepEqual(left,[keep.id]);assert.equal(w.state.projects.length,1)});

test('files another program changed are told apart from what Code did',async()=>{const {writeFile,utimes}=await import('node:fs/promises');const dir=await mkdtemp(path.join(os.tmpdir(),'cba-outside-'));const w=await new Workspace(dir).init();const id=w.state.projects[0].id,root=await w.folder(id);
 await w.apply(id,[{path:'app.js',content:'1'}],'Edit app.js');assert.deepEqual((await w.outside(id)).files,[]);
 const later=(Date.now()+60000)/1000;await writeFile(path.join(root,'app.js'),'2');await utimes(path.join(root,'app.js'),later,later);
 await mkdir(path.join(root,'data'),{recursive:true});await writeFile(path.join(root,'data','votes.json'),'{}');await utimes(path.join(root,'data','votes.json'),later,later);
 const o=await w.outside(id);assert.deepEqual(o.files,['app.js']);assert.equal(o.at,Math.round(later*1000));assert.equal(o.git,false);
 w.project(id).seenAt=later*1000;assert.deepEqual((await w.outside(id)).files,[])});
