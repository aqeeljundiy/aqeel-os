import {privateFile,hardLinks,filePolicy} from './workspace.mjs';
// Local computer only. Git's ordinary status helper clips long output and decodes binary bytes.
// Reviews must instead fail closed on truncation, use NUL records and bind both sides to the selection.
import {redact,mask} from './redact.mjs';
import {reviewLock,checkFinishing} from './git-lock.mjs';
import {carryStage} from './git-index.mjs';
import {beforeHooks} from './git-hooks.mjs';
import path from 'node:path';
import {execFile} from 'node:child_process';
import {isUtf8} from 'node:buffer';
import {access,constants,writeFile,rm,lstat,readFile,readlink,rename,copyFile,utimes} from 'node:fs/promises';
import {randomUUID,createHash} from 'node:crypto';
import {diffLines,markBlocks,displayDiff,withinSelection} from './diff.mjs';

const lastGroup=new WeakMap(),flagged=new Set();
const salt=randomUUID(),digest=b=>b==null?null:createHash('sha256').update(b).digest('hex'),stamp=x=>digest(JSON.stringify([salt,x]));
const missing=e=>{if(e.code!=='ENOENT')throw e;return null};
const secret=privateFile;
const diagnostic=text=>redact(text,{git:true});
const fail=(m,reported)=>{throw Object.assign(Error(diagnostic(m)),{reported})};
export function localGit({git,cwd,env}){
 if(process.env.CBA_ONLINE)fail('Open this project on your paired computer.');
 // Only our own file arguments are literal. Project hooks may use Git globs.
 const run=(args,{input,extra,started,optional=false,raw=false,literal=true}={})=>new Promise((resolve,reject)=>{
  const child=execFile(git,args,{cwd,env:{...env,GIT_OPTIONAL_LOCKS:'0',GIT_LITERAL_PATHSPECS:literal?'1':env?.GIT_LITERAL_PATHSPECS,GIT_TERMINAL_PROMPT:'0',...extra},windowsHide:true,encoding:'buffer',timeout:120000,maxBuffer:96*1024*1024},(e,out,err)=>{
   if(e){if(optional&&e.code===1)return resolve('');return reject(Error(diagnostic(err.toString()||out.toString()||e.message).trim().slice(-5000)))}
   if(!raw&&!isUtf8(out))return reject(Error('Git returned a file name that cannot be shown. Use Git on this computer.'));
   resolve(raw?out:out.toString())});
  child.stdin.on('error',()=>{});
  started?.(child.pid);child.stdin.end(input)});
 return run}
const nul=s=>s.split('\0').filter(Boolean);
const headOf=async run=>{
 const [branch,head]=(await Promise.all([run(['symbolic-ref','--quiet','HEAD'],{optional:true}),run(['rev-parse','--verify','--quiet','HEAD'],{optional:true})])).map(x=>x.trim());
 if(!head&&!branch)fail('Cannot read the current commit.');
 return {branch,head}};
// Only the immutable parent of the last small review may be reused. Status,
// staging, disk bytes, filters and ignore rules are always checked again.
let previousTree;
async function inspect(run,cwd,base){
 const [prefix,{head,branch},status]=await Promise.all([run(['rev-parse','--show-prefix']),headOf(run),
  run(['status','--porcelain=v2','-z','--untracked-files=all','--ignore-submodules=none','--renames']).then(nul)]);
 if(prefix.trim())fail('This folder is part of a bigger repository. Open '+(await run(['rev-parse','--show-toplevel'])).trim()+' as a project to commit.');
 let at=head;
 if(base!=='HEAD'){
  if(!base||base.startsWith('-')||!head)fail('Choose an existing branch.');
  at=(await run(['merge-base','--',base,head])).trim();if(!at)fail('These branches share no history.')}
 const changed=new Map(),staged=new Set(),conflicts=new Set(),renames=new Map(),names=new Set();
 for(let i=0;i<status.length;i++){
  const row=status[i],kind=row[0],fields=row.split(' '),n=kind==='?'?1:kind==='1'?8:kind==='2'?9:kind==='u'?10:0;
  if(!n)fail('Cannot read Git status.');
  const name=fields.slice(n).join(' ').replace(/\/$/,'');names.add(name);changed.set(name,row);
  if(kind==='u')conflicts.add(name);
  if(kind!=='?'&&fields[1][0]!=='.')staged.add(name);
  if(kind==='2'){const from=status[++i];if(fields[1].includes('R')){names.add(from);renames.set(name,from);if(staged.has(name))staged.add(from)}}}
 if(at!==head)for(const n of nul(await run(['diff','--no-renames','--name-only','-z',at,head,'--'])))names.add(n);
 const paths=names.size<128&&Buffer.byteLength([...names].join(' '))<16000?[...names]:[];
 const key=paths.length&&at&&JSON.stringify([cwd,at,paths]),reuse=key&&key===previousTree?.key;
 const tree=reuse?previousTree.tree:new Map();
 if(at&&names.size&&!reuse)for(const row of nul(await run(['ls-tree','-rlz',at,'--',...paths]))){
  const i=row.indexOf('\t'),name=row.slice(i+1);if(!names.has(name))continue;
  const [mode,type,oid,size]=row.slice(0,i).trim().split(/ +/);tree.set(name,{mode,type,oid,size:Number(size)})}
 if(key&&!reuse&&[...tree.values()].reduce((s,r)=>s+(r.size||0),0)<2e6)previousTree={key,tree};
 return {at,head,branch,names,tree,staged,conflicts,changed,renames}}
async function disk(cwd,name,brief=false,contained){
 if(!name||path.isAbsolute(name)||name.split('/').some(x=>!x||x==='.'||x==='..'||/^\.git$/i.test(x)))fail('Invalid Git path.');
 const file=path.join(cwd,name);let dir=cwd;
 for(const part of name.split('/').slice(0,-1)){dir=path.join(dir,part);const s=await lstat(dir).catch(missing);if(!s)return {};if(!s.isDirectory())return {blocked:'Linked or replaced folder',mode:'blocked'}}
 const st=await lstat(file).catch(missing);if(!st)return {};
 if(st.isDirectory())return {blocked:'Submodule or nested repository',mode:'160000'};
 if(st.isSymbolicLink())return {blocked:'Symbolic link',mode:'120000',hash:digest(await readlink(file))};
 if(!st.isFile())return {blocked:'Not a regular file',mode:'blocked'};
 if(st.nlink>1&&!await (contained||hardLinks(cwd))(await lstat(file,{bigint:true})))return {blocked:'Linked to another file',mode:'blocked'};
 const mode=st.mode&0o100?'100755':'100644',size=st.size;
 if(size>64*1024*1024)return {size,blocked:'File over 64 MiB · use Git on this computer',mode:'blocked'};
 const lazy=size>300000?stamp([st.dev,st.ino,size,st.mtimeMs,st.ctimeMs]):null;
 if(lazy&&brief)return {size,mode,lazy};
 const bytes=await readFile(file);return {bytes,size,lazy,hash:digest(bytes),mode}}
const binary=b=>b&&(b.includes(0)||!isUtf8(b));
async function scan(opts,base='HEAD',selection){
 const run=localGit(opts),meta=await inspect(run,opts.cwd,base),{head,branch,at,names,tree,staged,conflicts,renames}=meta;
 // Read just the chosen files and possible rename sources. Keep every staging
 // entry in meta, and tracked edits needed by standalone hooks without Versions.
 if(selection){
  const chosen=new Set(selection.map(item=>item?.path));
  for(const name of names){
   const row=meta.changed.get(name);
   if(!chosen.has(name)&&row&&!/^[12] \S*D/.test(row))names.delete(name)}
 }
 const files=[],rows=new Map(),deleted=new Map(),loads=[],contained=hardLinks(opts.cwd);
 let memory=0;
 for(const name of names){
  // Git status already excludes ignored untracked files and includes tracked
  // changes, even deletions that no longer appear in the index.
  const old=tree.get(name),now=await disk(opts.cwd,name,!selection,contained);
  const entry={name,old,now};rows.set(name,entry);
  if(old?.type==='blob'&&old.size<=300000&&!secret(name)){
   if(old.bytes)entry.before=old.bytes;else loads.push(entry);memory+=old.size}
  memory+=now.bytes?.length||0;
  if(memory>96*1024*1024)fail('This selection exceeds 96 MiB. Choose fewer files at once.');
  if(old&&!now.mode)deleted.set(old.oid,name)}
 if(loads.length){
  const blobs=await run(['cat-file','--batch'],{input:loads.map(x=>x.old.oid+'\n').join(''),raw:true});let offset=0;
  for(const row of loads){const end=blobs.indexOf(10,offset);if(end<0||blobs.toString('ascii',offset,end)!==row.old.oid+' blob '+row.old.size)fail('Could not read '+row.name);
   offset=end+1;row.before=blobs.subarray(offset,offset+row.old.size);offset+=row.old.size+1;if(previousTree?.tree===tree)row.old.bytes=row.before}}
 // Also recognize an unstaged move when its contents match exactly.
 // Treat CRLF as LF only where Git cleans the line endings. Unfiltered mixed files
 // keep their carriage returns in the individual lines, including unselected ones.
 const ending=new Set(),candidates=[...rows.values()].filter(r=>r.before&&r.now.bytes?.includes('\r\n')&&!r.before.includes('\r\n'));
 if(candidates.length){
  const [fields,config]=await Promise.all([run(['check-attr','-z','--stdin','text','eol'],{input:candidates.map(r=>r.name+'\0').join('')}).then(nul),run(['config','--get','core.autocrlf'],{optional:true})]);
  const auto=/^(true|input)$/.test(config.trim());
  for(let i=0;i<fields.length;i+=6)if(fields[i+2]!=='unset'&&(auto||['auto','set'].includes(fields[i+2])||['crlf','lf'].includes(fields[i+5])))ending.add(fields[i])}
 const paired=new Set();
 for(const [name,row] of rows){
  if(row.old||!row.now.bytes&&!renames.has(name))continue;
  const b=row.now.bytes,oid=b&&deleted.size&&createHash(head.length===64?'sha256':'sha1').update('blob '+b.length+'\0').update(b).digest('hex');
  const from=renames.get(name)||deleted.get(oid),src=rows.get(from);
  if(!src?.old||src.now.blocked||paired.has(from)||conflicts.has(name)||conflicts.has(from))continue;
  if(src.now.mode){
   // On a case-insensitive volume both spellings can resolve to the new file.
   if(!renames.has(name)||from.toLowerCase()!==name.toLowerCase())continue;
   const [a,b]=await Promise.all([name,from].map(n=>lstat(path.join(opts.cwd,n),{bigint:true})));
   if(a.dev!==b.dev||a.ino!==b.ino||a.nlink!==1n)continue}
  row.from=from;row.old=src.old;row.before=src.before;paired.add(from)}
 for(const [name,row] of rows){
  if(paired.has(name))continue;
  const {from,old,now,before}=row,after=now.bytes,conflict=conflicts.has(name),sensitive=secret(name)||!!from&&secret(from);
  const blocked=conflict?'Conflicted':now.blocked||(old?.type==='commit'?'Submodule':old?.mode==='120000'?'Symbolic link':'');
  const skipped=blocked||(sensitive?'Possible secret · contents hidden':old?.size>300000||now.size>300000?'File too large to show':binary(before)||binary(after)?'Binary file':'');
  const state=conflict?'Conflicted':from?'Renamed':!old?'New':!now.mode?'Deleted':'Changed';
  const reviewText=text=>mask(text,{review:true,file:name});
  const f={path:name,from,state,size:now.size??old?.size,staged:staged.has(name)||staged.has(from),conflict,secret:sensitive,revision:now.hash??null,oldRevision:old?.oid??null,
   before:old?(skipped?'':before.toString()):null,after:now.mode?(skipped?'':after.toString()):null,skipped,blocked:!!blocked};
  if(!skipped){
   if(ending.has(name))f.after=f.after.replace(/\r\n/g,'\n');
   row.original={before:f.before,after:f.after};Object.assign(f,displayDiff(f.before,f.after,reviewText));
   f.secret=!!f.secretHunks?.length
  }else if(!blocked&&!sensitive&&after&&isUtf8(after))f.secret=reviewText(after.toString()).hidden;
  if(!blocked&&old&&now.mode&&old.mode!==now.mode)f.mode={before:old.mode,after:now.mode};
  if(!old&&!now.mode){f.blocked=true;f.skipped='Only in your staging area'}
  if(!f.blocked&&base==='HEAD'){
   row.proofAt=at=>stamp([opts.cwd,at,branch,name,from,old?.oid,now.lazy??now.hash,now.mode,f.staged,meta.changed.get(name)]);
   f.proof=row.proofAt(head);
   if(now.lazy&&f.secret){if(flagged.size>=1024)flagged.clear();flagged.add(f.proof)}
   if(flagged.has(f.proof))f.secret=true}
  files.push(f);row.f=f}
 const view={head,branch:branch.replace(/^refs\/heads\//,''),detached:!branch,mergeBase:at.slice(0,10),base,total:files.length,files};
 return selection?{view,rows,meta}:view}
export const reviewGit=({base,...opts})=>scan(opts,base);

function selectedBytes(row,item){
 const {f,now}=row;if(item.hunks===undefined)return now.bytes;
 if(f.skipped||f.before==null||f.after==null||!Array.isArray(item.hunks)||!item.hunks.length)fail('Choose valid changes in '+f.path);
 const lines=diffLines(row.original.before,row.original.after),n=markBlocks(lines),take=new Set(item.hunks);
 if([...take].some(i=>!Number.isInteger(i)||i<0||i>=n))fail('Review the changes in '+f.path+' again.');
 return Buffer.from(lines.filter(r=>r.type==='same'||(take.has(r.block)?r.type==='add':r.type==='del')).map(r=>r.text).join('\n'))}
const indexHash=async file=>digest(await readFile(file).catch(missing));
async function checkState(dir){
 for(const name of ['MERGE_HEAD','CHERRY_PICK_HEAD','REVERT_HEAD','rebase-merge','rebase-apply','sequencer'])
  if(await lstat(path.join(dir,name)).catch(missing))fail('Finish or cancel the merge or rebase first.')}
// Retain only object ids. The working file can change again before the
// person opens Push, so both sides always come from Git.
async function checkDiff(run,{tree,commit}){
 const diff=nul(await run(['diff-tree','-r','--no-renames','--raw','-z',tree,commit])),entries=[];
 for(let i=0;i<diff.length;i+=2){
  const [old,mode,from,oid]=diff[i].slice(1).split(' '),path=diff[i+1];
  const change=old==='000000'?'added':mode==='000000'?'removed':'changed';
  const file={path,change};if(change==='changed'&&old!==mode)file.mode=[old,mode];
  entries.push({file,old,mode,from,oid})}
 return entries}
async function checkView(run,{file,from,oid}){
 const blob=id=>/^0+$/.test(id)?null:run(['cat-file','blob',id],{raw:true});
 const [a,b]=await Promise.all([blob(from),blob(oid)]);
 const skipped=a?.length>300000||b?.length>300000?'File too large to show':binary(a)||binary(b)?'Binary file':'';
 const clean=text=>mask(text,{review:true,file:file.path}),view=skipped?{before:a?'':null,after:b?'':null}:displayDiff(a?.toString()??null,b?.toString()??null,clean);
 return {a,b,row:{...file,added:file.change==='added',skipped,...view}}}
// Values stay local to this comparison. An approval belongs only to
// credentials in the selected blob of this file.
function newSecret(file,before,after){
 const accepted=new Set(),current=new Set();
 if(before)mask(before.toString(),{review:true,file,values:accepted});
 mask(after.toString(),{review:true,file,values:current});
 for(const value of current)if(!accepted.has(value))return true;
 return false}
const history=opts=>opts.store?.project(opts.projectId).checked||[];
async function forget(opts,ids){
 if(!ids.length)return;
 const gone=new Set(ids);
 await opts.store.serialize(async()=>{
  opts.store.project(opts.projectId).checked=history(opts).filter(x=>!gone.has(x.commit));
  await opts.store.persist()})}
// Git objects never change, so a summary made once stays right.
const summaries=new Map();
async function summary(run,item){
 const key=item.tree+item.commit;
 if(!summaries.has(key)){
  if(summaries.size>=500)summaries.clear();
  summaries.set(key,(await checkDiff(run,item)).map(e=>e.file))}
 return {commit:item.commit,files:summaries.get(key)}}
// One question to Git for all entries. Its clean-up may have taken the
// selected tree, which no branch keeps. That ends a notice, never Status or Push.
async function pendingChecks(opts,run){
 const saved=history(opts);if(!saved.length)return [];
 const found=(await run(['cat-file','--batch-check'],{input:saved.map(x=>x.commit+'\n'+x.tree+'\n').join('')})).split('\n');
 let kept=saved.filter((x,i)=>!found[2*i].endsWith(' missing')&&!found[2*i+1].endsWith(' missing'));
 const gone=new Set(saved.filter(x=>!kept.includes(x)).map(x=>x.commit));
 let here=[];
 if(kept.length){
  const ids=kept.map(x=>x.commit),without=async refs=>new Set((await run(['rev-list',...ids,'--not',...refs])).split('\n'));
  const [{head},origin,sent]=await Promise.all([headOf(run),run(['remote','get-url','origin']).then(()=>true,()=>false),
   run(['for-each-ref','--count=1','--format=%(refname)','refs/remotes/origin']).then(s=>!!s.trim())]);
  const [away,lost,unsent]=await Promise.all([without(head?[head]:[]),without(['--branches']),sent&&without(['--remotes=origin'])]);
  here=kept.filter(x=>!away.has(x.commit)&&(!unsent||unsent.has(x.commit)));
  // Without a remote nothing is ever pushed. The newest result is enough there.
  if(!origin)here=here.slice(0,1);
  for(const x of kept)if(!here.includes(x)&&(!away.has(x.commit)||lost.has(x.commit)||unsent&&!unsent.has(x.commit)))gone.add(x.commit)}
 await forget(opts,[...gone]);
 return here}
export async function checkedGit(opts,id){
 const run=localGit(opts),here=await pendingChecks(opts,run);
 if(id===undefined)return Promise.all(here.map(x=>summary(run,x)));
 const item=here.find(x=>x.commit===id);
 if(!item)fail('This comparison is no longer available. Review the branch again.');
 const changed=[];for(const entry of await checkDiff(run,item))changed.push((await checkView(run,entry)).row);
 return {commit:id,changed}}
export async function commitGit(opts,{selection,message,allowSecrets=false},guard=()=>{}){
 checkFinishing(opts.cwd);
 if(!Array.isArray(selection)||!selection.length)fail('Choose at least one file.');
 if(typeof message!=='string'||!message.trim()||message.length>2000||message.includes('\0'))fail('Write a commit message.');
 const run=localGit(opts),[dir,hookDir]=(await run(['rev-parse','--absolute-git-dir','--path-format=absolute','--git-path','hooks'])).trimEnd().split('\n'),index=path.join(dir,'index');
 const tx=await reviewLock(dir,opts),{tmp,handle:lock}=tx;let rollback;
 try{
  const [before,{meta,rows}]=await Promise.all([indexHash(index),scan(opts,'HEAD',selection),checkState(dir)]),{head,branch,staged}=meta;
  if(meta.conflicts.size)fail('Resolve the conflicts first.');
  const touched=new Set(),updates=[],zeros='0'.repeat(head.length||((await run(['rev-parse','--show-object-format'])).trim()==='sha256'?64:40));
  // The next group can use the same review only across our own immediately preceding
  // commit, with the very same index, branch, parent blob, disk bytes and status.
  const prior=lastGroup.get(opts.store),own=prior&&prior.commit===head&&prior.index===before&&prior.branch===branch;
  for(const item of selection){
   const name=item?.path,row=rows.get(name),f=row?.f;
   if(!f?.proof||touched.has(name)||item.proof!==f.proof&&!(own&&item.proof===row.proofAt(prior.head)))fail(String(name)+' changed or was not reviewed. Review it again.');
   if(f.secret&&allowSecrets!==true&&(!f.secretHunks||!Array.isArray(item.hunks)||f.secretHunks.some(i=>item.hunks.includes(i))))fail(name+' may contain a secret. Confirm it first.');
   const modeOnly=f.mode&&item.mode===true&&Array.isArray(item.hunks)&&!item.hunks.length;
   const content=modeOnly?undefined:selectedBytes(row,item),partial=modeOnly||item.hunks&&content.toString()!==row.original.after;
   if(f.from){updates.push({name:f.from});touched.add(f.from)}
   const keepMode=f.mode&&item.mode!==true;
   touched.add(name);updates.push({name,content,partial,keepMode,mode:keepMode?row.old.mode:row.now.mode,keep:modeOnly&&row.old.oid})}
  await guard();
  const selected=path.join(tmp,'index'),extra={GIT_INDEX_FILE:selected},next=path.join(tmp,'next');
  const isolated=(args,o={})=>run(['-c','core.hooksPath=/dev/null',...args],{...o,extra});
  const seed=async file=>{
   if(!before)return run(['-c','core.hooksPath=/dev/null','read-tree',head||'--empty'],{extra:{GIT_INDEX_FILE:file}});
   // Keep Git's racy-entry window. Epoch timestamps force it to rehash
   // every tracked file. A new timestamp could hide a same-size edit.
   const mtime=Number((await lstat(index,{bigint:true})).mtimeNs/1000n-1n)/1e6;
   await copyFile(index,file);await utimes(file,mtime,mtime)};
  if(staged.size)await isolated(['read-tree',head||'--empty']);else await seed(selected);
  const paths=updates.filter(u=>u.content).map(u=>u.name+'\0').join(''),lfs=new Set();
  // A changed attributes file need not be in this selection. Check the parent as well.
  const attributes=Promise.all((paths?[[],['--cached']]:[]).map(async flags=>{
   const fields=nul(await (flags.length?isolated:run)(['check-attr',...flags,'--stdin','-z','filter'],{input:paths}));
   for(let i=0;i<fields.length;i+=3)if(fields[i+2]==='lfs')lfs.add(fields[i])})).then(()=>null,e=>e);
  const encode=async u=>{
   if(u.keep){u.oid=u.keep;u.line=u.mode+' '+u.keep+'\t'+u.name+'\0';return}
   if(!u.content){u.line='0 '+zeros+'\t'+u.name+'\0';return}
   const needLfs=()=>fail('Git LFS did not make a pointer for '+u.name+'. Install or repair Git LFS and try again.');
   const hash=await run(['hash-object','-w','--path='+u.name,'--stdin'],{input:u.content}).catch(e=>e),error=await attributes;
   if(error)throw error;if(hash instanceof Error){if(lfs.has(u.name))needLfs();throw hash}
   const oid=hash.trim();
   const raw=createHash(oid.length===64?'sha256':'sha1').update('blob '+u.content.length+'\0').update(u.content).digest('hex');
   if(lfs.has(u.name)){
    if(oid===raw)needLfs();
    const pointer=await isolated(['cat-file','blob',oid],{raw:true});
    if(!pointer.equals(Buffer.from('version https://git-lfs.github.com/spec/v1\noid sha256:'+digest(u.content)+'\nsize '+u.content.length+'\n')))needLfs()}
   else if(oid!==raw){const clean=await isolated(['cat-file','blob',oid],{raw:true});
    if(binary(u.content)||!clean.equals(Buffer.from(u.content.toString().replace(/\r\n/g,'\n'))))fail('A Git filter changed '+u.name+'. Review it in Git first.')}
   u.oid=oid;u.line=u.mode+' '+oid+'\t'+u.name+'\0'}
  for(let i=0;i<updates.length;i+=4)await Promise.all(updates.slice(i,i+4).map(encode));
  await carryStage(isolated,meta,updates,tmp);
  await isolated(['update-index','-z','--index-info'],{input:updates.map(x=>x.line).join('')});
  await guard();await tx.verify();
  const [current,tree,changed]=await Promise.all([headOf(run),isolated(['write-tree']).then(s=>s.trim()),isolated(['diff','--cached','--name-only','--no-renames','-z','--']).then(nul),seed(next)]);
  if(changed.some(n=>!touched.has(n)))fail('The selection would change other files. Review it in Git first.');
  if(!changed.length)fail('These files already match the commit.');

  if(current.head!==head||current.branch!==branch)fail('The branch changed. Review it again.');
  if(await indexHash(index)!==before)fail('The staging area changed. Review the files again.');
  for(const name of touched){
   const prior=rows.get(name).now,now=await disk(opts.cwd,name);
   if(prior.mode!==now.mode||prior.hash!==now.hash)fail(name+' changed. Review the file again.')}
  let finish=await beforeHooks(hookDir,opts,meta,rows,run,disk,touched);
  let commit,warning;const checked=[],expected=new Map();
  try{
   await run(['commit','-qm',message.trim()],{literal:false,extra:{...extra,GIT_REFLOG_ACTION:tx.action,GIT_CONFIG_COUNT:String(Number(opts.env?.GIT_CONFIG_COUNT||0)+1),
    ['GIT_CONFIG_KEY_'+(opts.env?.GIT_CONFIG_COUNT||0)]:'core.logAllRefUpdates',['GIT_CONFIG_VALUE_'+(opts.env?.GIT_CONFIG_COUNT||0)]:'true'},started:tx.started});
   const [tip,log,info]=await Promise.all([headOf(run),run(['reflog','-1','--format=%H %gs','HEAD']),run(['log','-1','--format=%H %T %P'])]);
   const [id,actual,...parents]=info.trim().split(' ');
   if(tip.head!==id||!log.startsWith(id+' '+tx.action+':'))fail('The branch changed. Review it again.');
   commit=id;rollback=()=>run(['-c','core.hooksPath=/dev/null','update-ref','--no-deref',tip.branch||'HEAD',parents[0]||zeros,id]);
   if(tip.branch!==branch||parents.join(' ')!==head)fail('The branch changed. Review it again.');
   if(tree!==actual){
    for(const entry of await checkDiff(run,{tree,commit})){
     const {file:{path:name},old,mode,oid}=entry,u=updates.find(x=>x.name===name);
     if(!u&&(meta.changed.has(name)||staged.has(name)||!await filePolicy(opts.cwd)(name)))fail(name+' changed while the checks ran. It was not selected.',name);
     if(secret(name))fail(name+' may contain a secret. Review it before committing.');
     if(lfs.has(name)||![old,mode].every(m=>['100644','100755','000000'].includes(m)))fail('Review '+name+' in Git first.');
     const {a,b,row}=await checkView(run,entry);
     if(u?.keepMode&&mode!==u.mode||u?.partial&&(!u.content||!b||row.skipped||!withinSelection(rows.get(name).original.before,u.content.toString(),b.toString())))
      fail(name+' changed while the checks ran. Review it again or tick all its changes.',name);
     if((row.secretHunks?.length||row.skipped)&&b&&newSecret(name,u&&allowSecrets===true?a:null,b))fail(name+' may contain a secret. Review it before committing.');
     checked.push(row);
     expected.set(name,{a,b,mode:old,partial:u?.partial});
     const line=(b?mode:'0')+' '+oid+'\t'+name+'\0';
     if(u)u.next=u.reformat?await u.reformat(oid):line;else updates.push({name,line})}}
   await tx.verify();
   if(await indexHash(index)!==before)fail('The staging area changed. Review the files again.');
   const prepare=async()=>{await run(['-c','core.hooksPath=/dev/null','update-index','-z','--index-info'],{input:updates.map(u=>u.next||u.line).join(''),extra:{GIT_INDEX_FILE:next}});
    const replacement=await readFile(next);await lock.writeFile(replacement);await lock.sync();await lock.close();return replacement};
   const record=finish;finish=null;
   const tasks=await Promise.allSettled([prepare(),record?.(expected),headOf(run)]);
   for(const t of tasks)if(t.status==='rejected')throw t.reason;
   const [{value:replacement},{value:notice},{value:final}]=tasks;warning=notice;
   await tx.verify();
   if(final.branch!==branch||final.head!==commit)fail('The branch changed. Review it again.');
   if(checked.length&&opts.store){
    const p=opts.store.project(opts.projectId);
    p.checked=[{commit,tree},...p.checked||[]].slice(0,50);await opts.store.persist()}
   await tx.ready(commit);
   await rename(index+'.lock',index);rollback=null;
   if(opts.store)lastGroup.set(opts.store,{commit,head,branch,index:digest(replacement)});
  }catch(e){
   if(rollback)await rollback();
   const notice=await finish?.(undefined,e.reported);if(notice)fail(e.message+' '+notice);throw e}
  return {commit,changed:checked,warning,output:'Committed '+commit.slice(0,10),staged:[...staged]}
 }finally{await tx.close().catch(()=>{})}}

// No implicit push, global account switch, tag following or configured default refspec.
// Use the exact reviewed object id, even if the local branch advances during transport.
// Only a GitHub CLI sign-in has a name that can be checked. An SSH key and a sign-in saved on the
// computer are shown as what they are, with the exact destination, and the person decides.
export function destination(remote){
 if(path.isAbsolute(remote))return {label:remote,account:'Local folder · no sign-in'};
 const scp=/^(?:[\w.-]+@)?([\w.-]+):(?!\/\/)([\w.~/-]+)$/.exec(remote);
 let u;try{u=new URL(scp?'ssh://'+scp[1]+'/'+scp[2]:remote)}catch{}
 if(!u?.hostname||!['ssh:','https:'].includes(u.protocol)||remote.startsWith('-'))fail('Use an HTTPS or SSH address for origin to push from here.');
 const ssh=u.protocol==='ssh:',where=u.pathname.replace(/^\/+|\/+$/g,''),github=/^(ssh\.)?github\.com$/i.test(u.hostname)&&/^([\w.-]+\/[\w.-]+?)(?:\.git)?$/.exec(where)?.[1];
 return {label:ssh?'ssh://'+u.host+'/'+where:'https://'+u.host+'/'+where,ssh,github,
  account:(ssh?'SSH key for ':u.username?'Sign-in in the address for ':'Sign-in saved on this computer for ')+u.hostname}}
// Git already expanded insteadOf in get-url. Give each transport a single-use alias
// for the exact result. Git expands that alias once and still uses the local SSH and
// credential helpers for the resulting URL. Keep embedded credentials off argv.
async function transport(run,env,remote,args,refs=[]){
 const key=randomUUID(),extra={};let n=Number(env?.GIT_CONFIG_COUNT||0);
 const set=(name,value)=>{extra['GIT_CONFIG_KEY_'+n]=name;extra['GIT_CONFIG_VALUE_'+n++]=value};
 // A blank value resets Git's multivalued URLs. Verify that the installed Git
 // understands the reset before giving it anything to send.
 set('url.'+remote+'.insteadOf',key);
 for(const name of ['remote.origin.url','remote.origin.pushurl']){set(name,'');set(name,key)}
 set('remote.origin.mirror','false');extra.GIT_CONFIG_COUNT=String(n);
 if(!refs.length)return run([...args,'--',key],{extra});
 const pinned=async()=>await run(['remote','get-url','--push','--all','origin'],{extra})===remote+'\n';
 if(!await pinned()){
  // Older Git cannot clear a list. It can still set a single explicit push
  // URL for the usual origin with only a fetch URL. Refuse multiple addresses.
  n=Number(env?.GIT_CONFIG_COUNT||0)+1;set('remote.origin.pushurl',key);set('remote.origin.mirror','false');extra.GIT_CONFIG_COUNT=String(n);
  if(!await pinned())fail('Git could not pin this address. Check origin and update Git before pushing.')}
 return run([...args,'--','origin',...refs],{extra})}
const authConfig=async(run,env)=>digest(JSON.stringify([await run(['config','-z','--get-regexp','^(credential\\.|http\\.|core\\.sshcommand$|ssh\\.variant$)'],{optional:true}),env?.GIT_SSH_COMMAND,env?.GIT_SSH,env?.SSH_AUTH_SOCK]));
export const publishPlan=async(opts,kind)=>(await publication(opts,kind)).plan;
export async function publication(opts,kind='push'){
 checkFinishing(opts.cwd);
 const run=localGit(opts),[{head,branch:ref},push,fetch,auth]=await Promise.all([headOf(run),
  run(['remote','get-url','--push','--all','origin']),run(['remote','get-url','origin']),authConfig(run,opts.env)]);
 const branch=ref.replace(/^refs\/heads\//,'');
 if(!head||!ref.startsWith('refs/heads/')||branch.startsWith('-'))fail('Choose a branch with a commit first.');
 const urls=push.trimEnd().split('\n'),remote=urls[0];
 if(urls.length!==1||remote!==fetch.trimEnd())fail('Review the different push destinations in Git on your computer.');
 const {label,github,ssh,account:unchecked}=destination(remote);
 let account=unchecked,base='';
 if(kind==='pr'&&!github)fail('Pull requests open from here for GitHub repositories only.');
 // Git uses GitHub CLI for this address only when its credential helper says so.
 const viaCli=github&&!ssh&&/(^!|[\\/])gh(?:\.exe)?['"]? auth git-credential$/i.test((await run(['config','--get-urlmatch','credential.helper',remote],{optional:true})).trim());
 if(kind==='pr'||viaCli){
  if(!opts.gh)fail('Sign in to GitHub CLI first.');
  const gh=localGit({...opts,git:opts.gh});
  account=(await gh(['api','--hostname','github.com','user','--jq','.login'])).trim();
  if(!/^[a-z0-9-]+$/i.test(account)||opts.account&&opts.account!==account)fail('Choose the matching GitHub account on this computer.');
  if(kind==='pr')base=(await gh(['api','--hostname','github.com','repos/'+github,'--jq','.default_branch'])).trim()
 }else if(github&&opts.account)fail('This project is set to push as '+opts.account+', and Git here uses its own sign-in, which cannot be checked. Set up Git with GitHub CLI, or clear the account in Project defaults.');
 const refs=(await transport(run,opts.env,remote,['ls-remote','--heads'])).trim().split('\n').filter(Boolean).map(s=>s.split('\t'));
 const old=refs.find(x=>x[1]===ref)?.[0]||'';
 if(kind==='pr'&&old!==head)fail('Push this branch first, then open the pull request.');
 if(old&&old!==head){try{await run(['merge-base','--is-ancestor',old,head])}catch{fail('The remote branch has other commits. Get what is new first.')}}
 let prior=old?[old]:[...new Set(refs.map(x=>x[0]))];
 // For a new branch, leave out remote commits that are not here yet. The list can then name a commit
 // the remote already has, never miss one that goes.
 if(!old&&prior.length){
  const info=(await run(['cat-file','--batch-check'],{input:prior.join('\n')+'\n'})).split('\n');
  prior=prior.filter(x=>info.some(l=>l.startsWith(x+' commit ')))}
 const range=[head,...(prior.length?['--not',...prior]:[]),'--'];
 const [commits,files]=old===head?[[],[]]:await Promise.all([
  run(['log','--format=%H %h %s','-z',...range]).then(nul),
  run(['log','--format=','--name-only','--no-renames','--diff-merges=first-parent','-z',...range]).then(nul)]);
 const pending=new Set(commits.map(s=>s.split(' ',1)[0])),checked=(await checkedGit(opts)).filter(x=>pending.has(x.commit));
 const plan={account,remote:label,branch,head,old,checked,commits:commits.map(s=>diagnostic(s.slice(head.length+1))),files:[...new Set(files)].sort(),base,repo:github||undefined};
 return {plan:{...plan,proof:stamp([kind,plan,remote,auth])},address:remote,auth,viaCli,fingerprint:digest(JSON.stringify([remote,account,auth]))}}
// Transport pins the object by id. Give pre-push the source ref Git
// would report for a branch push, before installing any temporary URL.
async function prePush(opts,run,p,address){
 const [dir,hook]=(await run(['rev-parse','--absolute-git-dir','--path-format=absolute','--git-path','hooks/pre-push'])).trimEnd().split('\n');
 try{await access(hook,constants.X_OK)}catch(e){if(['ENOENT','EACCES'].includes(e.code))return;throw e}
 const ref='refs/heads/'+p.branch,args=['origin',address],input=[ref,p.head,ref,p.old||'0'.repeat(p.head.length)].join(' ')+'\n';
 const help=await run(['hook','run','-h']).catch(e=>e.message);
 if(!help.includes('--to-stdin'))return localGit({...opts,git:hook})(args,{input,literal:false,extra:{GIT_DIR:dir}});
 const file=path.join(dir,'code-push-'+randomUUID());
 await writeFile(file,input,{flag:'wx',mode:0o600});
 try{await run(['hook','run','--to-stdin='+file,'pre-push','--',...args],{literal:false})}finally{await rm(file,{force:true})}}
export async function pushGit(opts,proof,guard=()=>{}){
 const {plan:p,address,auth,viaCli}=await publication(opts);
 if(proof!==p.proof)fail('The account, destination or commits changed. Review the push again.');
 if(p.old===p.head)fail('Nothing to push.');
 const run=localGit(opts),tracking='refs/remotes/origin/'+p.branch;
 const prior=(await run(['rev-parse','--verify','--quiet',tracking],{optional:true})).trim();
 await guard();await prePush(opts,run,p,address);await guard();
 if(auth!==await authConfig(run,opts.env)||viaCli&&(await localGit({...opts,git:opts.gh})(['api','--hostname','github.com','user','--jq','.login'])).trim()!==p.account)fail('The sign-in changed. Review the push again.');
 await verifyBranch(opts,p.branch,p.head);
 // publication verified ancestry. Require the same parent (or absence) at the remote ref update.
 const ref='refs/heads/'+p.branch;
 try{await transport(run,opts.env,address,['-c','push.followTags=false','push','--no-verify','--force-with-lease='+ref+':'+p.old,'--recurse-submodules=no'],[p.head+':'+ref])}
 catch(e){if(/stale info|cannot lock ref|failed to update ref/i.test(e.message))fail('The remote branch changed. Review the push again.');throw e}
 const output='Pushed '+p.head.slice(0,10);
 await forget(opts,p.checked.map(x=>x.commit)).catch(()=>{});
 try{
  if((await run(['remote','get-url','origin'])).trimEnd()!==address)return {output,warning:'Pushed to the reviewed address. The current destination has changed.'};
  if((await run(['rev-parse','--verify','--quiet',tracking],{optional:true})).trim()!==p.head)await run(['update-ref','--no-deref',tracking,p.head,prior||'0'.repeat(p.head.length)]);
  const current=await headOf(run);
  if(current.branch==='refs/heads/'+p.branch&&current.head===p.head&&!await run(['config','--get-all','branch.'+p.branch+'.remote'],{optional:true})&&!await run(['config','--get-all','branch.'+p.branch+'.merge'],{optional:true}))
   await run(['branch','--set-upstream-to=refs/remotes/origin/'+p.branch,'--',p.branch])}
 catch{return {output,warning:'Pushed, but Git could not set up Pull. Check the branch on this computer.'}}
 return {output}}

export async function verifyBranch(opts,from,base){
 const {branch,head}=await headOf(localGit(opts));
 if(!base||head!==base||(branch?branch.slice(11):'detached')!==from)fail('The branch or commit changed. Review where this chat will work.')}

export async function taskCopy(opts,store,p,{branch,base,from}){
 if(typeof branch!=='string'||!/^\w[\w./-]{0,59}$/.test(branch)||branch.includes('..'))fail('Choose a simple branch name.');
 const run=localGit(opts);
 await run(['check-ref-format','--branch',branch]);
 await verifyBranch(opts,from,base);
 // A sibling inside projects/ would be moved away by Workspace.sweep after a restart.
 const dir=p.path?path.dirname(opts.cwd):path.join(store.root,'copies');
 const dest=path.join(dir,path.basename(opts.cwd)+'-'+branch.replaceAll('/','-'));
 if(await lstat(dest).catch(missing))fail('That folder already exists. Choose a different branch.');
 await run(['-c','checkout.workers=4','worktree','add','-b',branch,'--',dest,base]);
 return store.addFolder(dest,{name:p.name+' · '+branch,git:true,worktreeOf:p.id,copyBase:base,section:p.section||null,
  settings:{...p.settings,autofix:false,dokployApp:null}})}

// Status trusts the index flags. Removing a worktree must check the actual work.
async function hiddenEdits(run,cwd){
 const edits=[];let sparse;
 for(const row of nul(await run(['ls-files','-v','--stage','-z']))){
  const m=/^([a-zS]) ([0-7]+) ([a-f0-9]+) [0-3]\t([\s\S]+)$/.exec(row);if(!m)continue;
  const [,flag,mode,oid,name]=m,now=await disk(cwd,name);
  if(!now.mode&&flag.toUpperCase()==='S'){
   sparse??=(await run(['config','--bool','core.sparseCheckout'],{optional:true})).trim()==='true';
   if(sparse)continue}
  if(now.blocked||now.mode!==mode||!now.bytes.equals(await run(['cat-file','--filters','--path='+name,oid],{raw:true})))edits.push(name)}
 return edits}
async function copyPlan(opts,p){
 if(!p.worktreeOf||!p.path)fail('Choose a separate copy.');
 const run=localGit(opts),{branch,head}=await headOf(run);
 if(!branch||!head)fail('Give the current commit a branch before removing this copy.');
 const [status,hidden,commits]=await Promise.all([
  run(['status','--porcelain=v1','-z','--no-renames','--ignored','--untracked-files=all','--ignore-submodules=none']).then(nul),
  hiddenEdits(run,opts.cwd),run(['log','-z','--format=%h %s',head,'--not','--remotes','--']).then(nul)]);
 const files=[...new Set([...status.map(x=>x.slice(3)),...hidden])];
 const proof=stamp([p.id,p.path,branch,head,status,hidden,commits]);
 const archive=!!files.length;
 return {files,commits:commits.map(diagnostic),branch:branch.slice(11),proof,archive}}
export async function removeCopy(opts,store,p,data,guard){
 const plan=await copyPlan(opts,p);
 if(data.preview===true)return plan;
 if(!data.proof||data.force)fail('Review the files and commits before removing a copy.');
 if(plan.proof!==data.proof)fail('The files or commits changed. Review this copy again.');
 guard();
 if(plan.archive){p.archived=true;await store.persist();return {archived:true}}
 // Move the worktree away from writers first. A save made even at the last
 // guard now travels with it, and a later save at the old name is never removed.
 const run=localGit({...opts,cwd:await store.folder(p.worktreeOf)}),aside=p.path+'.removing-'+randomUUID();
 p.removingCopy=aside;await store.persist();
 try{
  guard();await run(['worktree','move','--',p.path,aside]);
  if((await copyPlan({...opts,cwd:aside},p)).proof!==plan.proof)fail('Files changed. Review this copy again.');
  guard();await run(['worktree','remove','--',aside])
 }catch(e){
  if(await lstat(aside).catch(missing)){
   if(!await lstat(p.path).catch(missing))await run(['worktree','move','--',aside,p.path]).catch(()=>{});
   if(await lstat(aside).catch(missing))p.path=aside}
  delete p.removingCopy;await store.persist();throw e}
 await store.removeProject(p.id);return {ok:true}}
