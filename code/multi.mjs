// Several AIs on one request.
//  Compare: each model works in its own draft copy of the project; the user previews both and keeps one.
//  Team: planner (read-only plan) → builder (implements in the real project) → reviewer (read-only review).
import {copyFile,rm,mkdir,readFile,realpath,lstat} from 'node:fs/promises';
import path from 'node:path';
import {randomUUID} from 'node:crypto';
import {diskBytes,revision,validateFile,filePolicy,privateFile,excludedName} from './workspace.mjs';

const label=p=>p==='claude'?'Claude':p==='gemini'?'Gemini':'GPT';

// No truncated inventory: a file missing from a partial walk is not a deletion.
async function inventory(root,project=root){
 const out=Object.create(null),names=[],visible=filePolicy(project);
 async function walk(dir,prefix=''){for(const item of await visible.entries(dir,prefix)){
  if(excludedName(item.name)||!item.isDirectory()&&privateFile(prefix+item.name))continue;
  const name=prefix+item.name,full=path.join(dir,item.name);
  if(item.isDirectory()){if(await visible.descend(name,false))await walk(full,name+'/')}
  else names.push(name)}}
 await walk(root);await visible.batch(names);
 for(const name of names)if(await visible(name)){
  const full=path.join(root,name),st=await lstat(full);
  if(!st.isFile())throw Error(name+' is linked or not a regular file. Compare a folder of regular files.');
  out[name]=revision(await diskBytes(full,name))+':'+(st.mode&0o777)}
 return out}

export function createMulti({store,startAgent,canStart=()=>true,root}){
 const drafts=path.join(root,'data','drafts'),compares=new Map();

 async function compare({projectId,chatId,prompt,variants,mode}){
  if(!canStart(variants.length))throw Error('Too many AI runs are already working for a comparison. Wait for one to finish.');
  const id=randomUUID(),source=await store.folder(projectId),before=await inventory(source),chat=store.chat(projectId,chatId);
  const job={id,projectId,chatId,prompt,state:'running',variants:[]};compares.set(id,job);
  // if one variant can't start, the ones already running stop and the drafts go, so nothing is left half-started
  try{for(const [i,v] of variants.entries()){const key=String.fromCharCode(97+i),dir=path.join(drafts,id,key);await mkdir(dir,{recursive:true});
   for(const n of Object.keys(before)){const dest=path.join(dir,n);await mkdir(path.dirname(dest),{recursive:true});await copyFile(await store.file(projectId,n,true),dest)}
   // Ask runs as Auto here: edits land only in the draft, and Keep is the approval (the composer hint says so)
   const run=startAgent({projectId,chatId,provider:v.provider,model:v.model||'',effort:v.effort||'',mode:mode==='plan'?'plan':mode==='full'?'full':'auto',prompt,cwd:dir,silent:true,
    fullPrompt:'You are one of two AI models answering the same request in parallel, each in a separate draft copy of the project. Work only in the current folder. Do not stop to ask the user questions: choose sensible defaults, finish the change, and mention your assumptions in the summary.\n\nUser request: '+prompt});
   job.variants.push({key,provider:v.provider,model:v.model||'',effort:v.effort||'',runId:run.id,dir,run})}}
  catch(e){compares.delete(id);for(const v of job.variants){try{await v.run.stop?.()}catch{}}Promise.all(job.variants.map(v=>v.run.finished)).catch(()=>{}).then(()=>rm(path.join(drafts,id),{recursive:true,force:true})).catch(()=>{});throw e}
  // when both finish, record what each draft changed and post one comparison message
  Promise.all(job.variants.map(v=>v.run.finished)).then(async()=>{
   for(const v of job.variants){const after=await inventory(v.dir,source);v.files=[...new Set([...Object.keys(before),...Object.keys(after)])].filter(n=>before[n]!==after[n]).sort();v.deleted=v.files.filter(n=>after[n]===undefined);v.base=Object.fromEntries(v.files.map(n=>[n,before[n]??null]));v.result=Object.fromEntries(v.files.map(n=>[n,after[n]??null]));v.text=v.run.result?.text||v.run.error||'';v.state=v.run.state;delete v.run}
   job.state='complete';
   await store.serialize(async()=>{chat.messages.push({role:'assistant',compare:{id,prompt,variants:job.variants.map(({key,provider,model,effort,files,deleted,base,result,text,state,runId})=>({key,provider,model,effort,files,deleted,base,result,text,state,runId}))},text:'Compared '+job.variants.map(v=>label(v.provider)).join(' and ')+'.',time:Date.now()});await store.persist()});
  }).catch(async e=>{job.state='failed';await store.serialize(async()=>{chat.messages.push({role:'error',text:'Comparison failed. '+e.message,time:Date.now()});await store.persist()})});
  return {id,runs:job.variants.map(v=>({id:v.runId,provider:v.provider,key:v.key}))};
 }

 async function keep({projectId,chatId,compareId,key}){
  if(!/^[0-9a-f-]{36}$/.test(compareId)||!/^[a-z]$/.test(key))throw Error('Choose a draft.');
  const result=await store.serialize(async()=>{
   const chat=store.chat(projectId,chatId),msg=chat.messages.find(m=>m.compare?.id===compareId);if(!msg)throw Error('Comparison not found.');if(msg.compare.chosen)throw Error('A version was already kept.');
   const v=msg.compare.variants.find(x=>x.key===key),dir=path.join(drafts,compareId,key);
   if(!v?.result||!v.base)throw Error('Run a new comparison to check these files before keeping them.');
   const files=[];let size=0;
   for(const name of v.files){
    validateFile(name,true);
    const dest=path.join(dir,name);
    if(await realpath(dir)!==dir||await realpath(path.dirname(dest)).catch(e=>{if(e.code!=='ENOENT')throw e;return path.dirname(dest)})!==path.dirname(dest))throw Error(name+' is linked.');
    const content=await diskBytes(dest,name);
    const mode=content===null?null:(await lstat(dest)).mode&0o777;
    if((content===null?null:revision(content)+':'+mode)!==v.result[name]||!Object.hasOwn(v.base,name))throw Error(name+' changed in the draft. Compare again.');
    if((size+=content?.length||0)>64*1024*1024)throw Error('The draft exceeds 64 MiB. Compare fewer files.');
    const [hash,bits]=v.base[name]?.split(':')||[];
    if(hash&&!bits)throw Error('Compare again to check file permissions.');
    files.push({path:name,expected:hash??null,expectedMode:hash?Number(bits):null,content,mode})}
   const version=await store.change(projectId,files,'Kept '+label(v.provider)+' version: '+msg.compare.prompt.slice(0,50));
   msg.compare.chosen=key;msg.versionId=version?.id||null;msg.files=v.files;await store.persist();
   return {kept:key,versionId:msg.versionId}});
  await rm(path.join(drafts,compareId),{recursive:true,force:true}).catch(()=>{});return result}

 async function draftFile(compareId,key,name){if(!/^[0-9a-f-]{36}$/.test(compareId)||!/^[a-z]$/.test(key))throw Error('Not found.');const base=path.join(drafts,compareId,key),target=path.resolve(base,name);
  if(!target.startsWith(path.resolve(base)+path.sep))throw Error('Not found.');return readFile(target)}

 // Team: plan → build → review, chained as ordinary visible runs in the chat.
 function team({projectId,chatId,prompt,planner,builder,mode}){
  const t={id:randomUUID(),request:prompt};
  const stage=(name,who,opts)=>startAgent({projectId,chatId,provider:who.provider,model:who.model||'',effort:who.effort||'',team:{id:t.id,stage:name},...opts});
  const plan=stage('plan',planner,{mode:'plan',prompt:'Team plan for: '+prompt,fullPrompt:'You are the PLANNER in a team of AI models. Another model will build from your plan, then you will review its work.\nWrite a precise, numbered implementation plan (files, steps, acceptance checks). Do not change files.\n\nUser request: '+prompt});
  plan.finished.then(()=>{if(plan.state!=='complete')return;const planText=plan.result?.text||'';
   const build=stage('build',builder,{mode:mode==='plan'?'ask':mode,prompt:'Team build for: '+prompt,fullPrompt:'You are the BUILDER in a team of AI models. Implement this plan from the planner exactly, then summarise what you changed. Do not stop to ask questions; use sensible defaults and note them.\n\nPLAN:\n'+planText+'\n\nOriginal user request: '+prompt});
   build.finished.then(()=>{if(build.state!=='complete')return;
    stage('review',planner,{mode:'plan',prompt:'Team review for: '+prompt,fullPrompt:'You are the REVIEWER in a team of AI models. The builder just implemented your plan in this project. Inspect the current files (read-only) and report: what matches the plan, any bugs or gaps, and concrete fixes. Do not change files.\n\nYour plan was:\n'+planText+'\n\nBuilder summary:\n'+(build.result?.text||'')+'\n\nOriginal user request: '+prompt})})});
  return {id:t.id,runs:[{id:plan.id,provider:planner.provider,stage:'plan'}]};
 }

 return {compare,keep,draftFile,team};
}
