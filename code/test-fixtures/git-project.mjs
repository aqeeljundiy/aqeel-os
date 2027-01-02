// A throwaway Git project and its local API, shared by the git-review tests.
import path from 'node:path';
import {tmpdir} from 'node:os';
import {mkdtemp,mkdir,realpath,writeFile,chmod,rm} from 'node:fs/promises';
import {execFileSync} from 'node:child_process';
import {reviewGit,commitGit} from '../git-review.mjs';
import {Workspace} from '../workspace.mjs';
import {createWorkspaceAPI} from '../workspace-api.mjs';
import {Readable} from 'node:stream';
import {EventEmitter} from 'node:events';
export async function fixture(t){
 const root=await realpath(await mkdtemp(path.join(tmpdir(),'code-review-')));t.after(()=>rm(root,{recursive:true,force:true,maxRetries:5}));
 const cwd=path.join(root,'repo'),remote=path.join(root,'remote.git'),env={HOME:root,PATH:process.env.PATH,GIT_CONFIG_NOSYSTEM:'1',LC_ALL:'C'};
 const git=(...args)=>execFileSync('git',args,{cwd,env,encoding:'utf8'}),file=n=>path.join(cwd,n),put=(n,x)=>writeFile(file(n),x);
 execFileSync('git',['init','-qb','main',cwd],{env});git('init','--bare','-q',remote);git('remote','add','origin',remote);git('config','user.useConfigOnly','true');
 git('config','user.name','Example');git('config','user.email','dev@example.com');git('config','core.autocrlf','false');
 const opts={git:'git',cwd,env},review=(base='HEAD')=>reviewGit({...opts,base}),commit=(files,message='Reviewed',more={})=>commitGit(opts,{message,selection:files.map(({path,proof,hunks})=>({path,proof,hunks})),...more});
 const seed=async files=>{for(const [name,value] of Object.entries(files))await put(name,value);git('add','--',...Object.keys(files));git('commit','-qm','initial')};
 return {root,cwd,opts,git,file,put,seed,review,commit,remote}}
export async function api(f,extra={}){
 const store=await new Workspace(path.join(f.root,'data')).init(),p=await store.addFolder(f.cwd,{git:true});
 const handler=await createWorkspaceAPI({root:f.root,token:'fixture',env:f.opts.env,platform:{},appUrl:()=> 'http://test.invalid',findExecutable:async name=>name==='git'?'git':null,...extra});
 return async(route,data,projectId=p.id)=>{
  const url='/api/workspace'+route+(data?'':(route.includes('?')?'&':'?')+'projectId='+projectId);
  const req=Object.assign(Readable.from(data?[JSON.stringify({...data,projectId})]:[]),{headers:{'x-local-token':'fixture'},socket:{remoteAddress:'127.0.0.1'},method:data?'POST':'GET',url});let result;
  await handler(req,new EventEmitter(),new URL(url,'http://test.invalid'),(s,b)=>{if(s>=400)throw Error(b.error);result=b});return result}}
export async function withHook(t,script){
 const f=await fixture(t);await f.seed({'src.js':'first\nkeep\nlast\n','notes.txt':'untouched','.gitignore':'dist/\nnode_modules/\n','.gitattributes':'*.psd filter=lfs -text\n'});
 await f.put('src.js','second\nkeep\nPRIVATE\n');await mkdir(f.file('dist'));await f.put('dist/tmp','output');
 const hook='.git/hooks/pre-commit';await f.put(hook,'#!/bin/sh\nset -e\n'+script+'\n');await chmod(f.file(hook),0o700);
 const store=await new Workspace(f.root+'/data').init(),p=await store.addFolder(f.cwd);Object.assign(f.opts,{store,projectId:p.id});
 const part=async()=>f.commit([{...(await f.review()).files.find(x=>x.path==='src.js'),hunks:[0]}]);
 return {...f,store,p,part}
}
