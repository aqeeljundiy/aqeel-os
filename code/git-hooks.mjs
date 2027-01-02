// 2 Jan 2027. Git runs hooks in the real worktree. Save dirty paths before it
// starts. For paths clean at that point Git already has the recovery copy.
import {access,constants} from 'node:fs/promises';
import path from 'node:path';
import {diffLines} from './diff.mjs';
import {revision,validateFile} from './workspace.mjs';
const bits=mode=>mode==='100755'?0o755:mode==='100644'?0o644:null;
const hooks=['pre-commit','prepare-commit-msg','commit-msg','post-commit','post-index-change','reference-transaction'];
export async function beforeHooks(dir,{cwd,store,projectId:id},meta,rows,run,disk,touched){
 if(!(await Promise.all(hooks.map(n=>access(path.join(dir,n),constants.X_OK).then(()=>true,()=>false)))).some(Boolean))return;
 const allowed=name=>{try{return validateFile(name,true)}catch{return false}};
 const backup=await store?.checkBackup(id,cwd,[...meta.changed.keys()].filter(allowed),touched);
 const before=backup?.before??new Map();
 if(!backup)for(const [name,{now}] of rows)if(allowed(name)&&!now.blocked)before.set(name,{name,before:now.bytes??null,beforeMode:bits(now.mode)});
 return async(expected=new Map(),reported)=>{
  for(const [name,{a,mode}] of expected)if(!before.has(name))before.set(name,{name,before:a,beforeMode:bits(mode)});
  const status=await run(['status','--porcelain=v1','-z','--no-renames','--untracked-files=all','--ignore-submodules=all']);
  const edits=[],different=[];
  const remaining=(base,work)=>JSON.stringify(diffLines(base,work).filter(x=>x.type!=='same'));
  for(const line of status.split('\0').filter(Boolean)){
   const name=line.slice(3);if(before.has(name)||backup?.skipped.has(name)||!allowed(name))continue;
   const prior=line.startsWith('??')?null:await run(['cat-file','--filters','--path='+name,meta.head+':'+name],{raw:true});
   before.set(name,{name,before:prior,beforeMode:prior?(await run(['ls-tree',meta.head,'--',name])).startsWith('100755')?0o755:0o644:null})}
  for(const r of before.values()){
   if(!expected.has(r.name)&&backup?.unchanged(r.name))continue;
   const now=await disk(cwd,r.name);if(now.blocked)continue;
   r.after=now.bytes??null;r.afterMode=bits(now.mode);
   const checked=expected.get(r.name);
   if(checked&&(checked.partial?remaining(checked.a,r.before)!==remaining(checked.b,r.after):revision(checked.b)!==revision(r.after)))different.push(r.name);
   if(revision(r.before)!==revision(r.after)||r.beforeMode!==r.afterMode)edits.push(r)}
  await backup?.finish(edits);
  const missed=backup?.missed()||[],names=edits.map(r=>r.name).filter(n=>n!==reported&&!expected.has(n));
  return [different.length&&'The file on disk differs from the commit: '+different.join(', ')+'.',
   names.length&&(reported?'Other files changed: ':'Changed while the checks ran: ')+names.join(', ')+'.',
   store&&(names.length||edits.some(r=>r.name===reported))&&'Undo in Versions.',
   missed.length&&'Changed while the checks ran, no earlier copy of '+missed.join(', ')+'.'].filter(Boolean).join(' ')||undefined
 }}
