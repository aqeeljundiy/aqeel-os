import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm,writeFile} from 'node:fs/promises';
import {execFileSync} from 'node:child_process';
import path from 'node:path';
import {tmpdir} from 'node:os';
import {Workspace} from './workspace.mjs';
import {taskCopy} from './git-review.mjs';
import {createFromBrowser,relayAllows} from './from-browser.mjs';
import {pairedIdentity} from './pairing.mjs';

test('a paired phone can only request a checked copy of its own project, up to ten',async t=>{
 const root=await mkdtemp(path.join(tmpdir(),'phone-copy-'));
 t.after(()=>rm(root,{recursive:true,force:true,maxRetries:3}));
 const store=await new Workspace(path.join(root,'data')).init(),p=store.state.projects[0],cwd=await store.folder(p.id);
 const link={base:'https://example.invalid',device:'test',paired:true,userId:'first'};
 p.pairing=pairedIdentity(link);
 const git=(...args)=>execFileSync('git',args,{cwd,encoding:'utf8',env:{PATH:process.env.PATH,HOME:root,GIT_CONFIG_NOSYSTEM:'1'}}).trim();
 git('init','-q','-b','main');await writeFile(path.join(cwd,'one.txt'),'one');git('add','--','one.txt');
 git('-c','user.name=Test','-c','user.email=dev@example.com','commit','-qm','first');
 const head=git('rev-parse','HEAD'),opts={cwd,git:'git',env:{HOME:root,PATH:process.env.PATH,GIT_CONFIG_NOSYSTEM:'1'}};
 const relay=createFromBrowser({root,store,agents:new Map(),aqeelos:{state:async()=>link,work:async()=>({})},appUrl:()=>link.base});
 const route='/api/workspace/git/worktree',body={projectId:p.id,from:'main',branch:'task',base:head};
 let posts=0;
 t.mock.method(globalThis,'fetch',async(url,o)=>{
  assert.equal(o.headers['x-aq-relay'],'1');
  if(o.method==='GET')return Response.json({copyVersion:1,head});
  posts++;assert.equal(url,link.base+route);assert.equal(o.headers['x-aq-device'],'test');
  return Response.json(await taskCopy(opts,store,p,JSON.parse(o.body)))});
 assert.equal((await relay.job({route:'/api/workspace/git?projectId='+p.id})).json.phoneCopyVersion,1);
 assert.equal(relayAllows('POST',route+'/remove'),false);
 const ask=(fields={})=>relay.job({route,body:{...body,...fields}});
 for(const bad of [{path:'here'},{projectId:'absent'},{base:''},{branch:123}])assert.ok((await ask(bad)).status>=400);
 assert.equal(posts,0);
 await assert.rejects(ask({from:'another'}),/changed/);await assert.rejects(ask({branch:'..'}),/branch/);
 const result=await ask();assert.equal(result.json.worktreeOf,p.id);
 assert.equal(git('branch','--show-current'),'main');
 assert.equal(await store.folder(result.json.id),path.join(store.root,'copies',path.basename(cwd)+'-task'));
 await relay.set(false);assert.equal((await ask({branch:'off'})).status,403);
 link.userId='second';await relay.set(true);assert.equal((await ask({branch:'foreign'})).status,403);
 link.userId='first';await relay.set(true);
 for(let i=0;i<8;i++)store.state.projects.push({id:'copy'+i,pairing:p.pairing,worktreeOf:p.id,chats:[]});
 const answers=await Promise.all(['last','overflow'].map(branch=>ask({branch})));
 assert.deepEqual(answers.map(r=>r.status).sort(),[200,409]);assert.equal(posts,4)
});

test('the paired page receives the omissions from this ZIP',async t=>{
 const root=await mkdtemp(path.join(tmpdir(),'phone-zip-'));
 t.after(()=>rm(root,{recursive:true,force:true}));
 const relay=createFromBrowser({root,store:{state:{}},aqeelos:{state:async()=>({paired:true,userId:'first',base:'https://example.invalid'})},appUrl:()=>''});
 const leftOut=encodeURIComponent(JSON.stringify({count:2}));
 t.mock.method(globalThis,'fetch',async()=>new Response('zip',{headers:{'content-type':'application/zip','x-code-left-out':leftOut}}));
 assert.equal((await relay.job({route:'/api/workspace/project/zip?projectId=first'})).leftOut,leftOut)
});
