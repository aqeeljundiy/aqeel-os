import {openSync,closeSync,readSync,fstatSync,lstatSync,realpathSync,renameSync,unlinkSync} from 'node:fs';
import {open,copyFile,constants,readFile,writeFile,mkdir,readdir,realpath,lstat,rename,link,unlink,rm,rmdir,chmod} from 'node:fs/promises';
import {recoverReviews} from './git-lock.mjs';
import {execFile} from 'node:child_process';
import {isUtf8} from 'node:buffer';
import {redact,mask} from './redact.mjs';
import {killProcessesIn} from './platform.mjs';
import path from 'node:path';
import {randomUUID,createHash} from 'node:crypto';
import {diffLines,markBlocks,blockText,revertBlock,displayDiff} from './diff.mjs';
// 1 Jan 2027: the discovery limit and text editor rules used to double as the backup policy.
export const IMAGES=new Set(['.png','.jpg','.jpeg','.gif','.webp','.avif','.ico','.bmp'])
export const isImage=name=>IMAGES.has(path.extname(name).toLowerCase())
const MIB=1024*1024,MAX_FILE=16*MIB,MAX_BATCH=64*MIB,MAX_HISTORY=512*MIB;
// One classification for source, recovery, review and archives. A data file can
// be a credential store. A component named credentials-form.tsx is source.
const sample=/^\.env\.(?:example|sample|template)$/i;
const keyDirectory=/(?:^|\/)\.(?:ssh|aws|gnupg|gcloud|azure|kube)(?:\/|$)/i;
export function privateFile(name){
 const s=path.posix.basename(name);
 return keyDirectory.test(name)||/(?:^|\/)\.?secrets\/(?:[^./]+|[^/]*\.txt)$/i.test(name)||!sample.test(s)&&(
 /^\.env(?:\.|$)|\.(?:pem|key|p12|pfx|jks|kdbx|keystore)$|^\.(?:npmrc|netrc)$|^id_(?:rsa|dsa|ecdsa|ed25519)(?:_sk)?$/i.test(s)||
 /(?:^|[._-])(?:env|password|passwd|credentials?|secrets?|private[-_]?key|api[-_]?key|service[-_]?account|access[-_]?token)(?:\.(?:json|ya?ml|toml|ini|properties|txt|csv|env))?$/i.test(s))}
// Git metadata is never a project file. The dependency shortcuts apply only
// to discovery. Exact reads, snapshots and review are not discovery.
export const excludedName=name=>keyDirectory.test(name)||/(?:^|\/)\.git(?:\/|$)/i.test(name);
const dependencies=/^(?:node_modules|bower_components|\.venv|venv|__pycache__|\.next|\.cache|\.turbo)$/;
export const legacySkip=s=>s.startsWith('.')||['node_modules','dist','__pycache__'].includes(s);
const allowed=s=>!!s&&!excludedName(s)&&!/[. ]$/.test(s)&&!/^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(s);
export function validateFile(name,asset=false){
 if(typeof name!=='string'||name.length>1024||privateFile(name)||/[\x00-\x1f\\:<>?"*|]/.test(name)||!name.split('/').every(allowed)||/\.(ps1|exe|dll|cmd|bat|com|msi|scr|lnk)$/i.test(name)||(!asset&&/\.(pdf|mp4|webm)$/i.test(name)))throw Error('Choose a regular project file outside private folders.');return name}
// Each operation gets a fresh index. Split at nested repositories and gitlinks
// so a parent never gets a pathspec inside a child repository.
const repository=dir=>{
 const marker=path.join(dir,'.git');
 return syncStat(marker)?.isFile()||!!syncStat(path.join(marker,'HEAD'))};
function gitPaths(cwd,args,input){
 return new Promise((resolve,reject)=>{
  const child=execFile('git',['-c','core.fsmonitor=','-c','core.hooksPath=/dev/null',...args],{cwd,env:{...process.env,LC_ALL:'C',GIT_LITERAL_PATHSPECS:undefined,GIT_OPTIONAL_LOCKS:'0'},maxBuffer:64*1024*1024,timeout:30000,windowsHide:true},(e,out,err)=>{
   if(!e||input&&e.code===1)return resolve(new Set(out.split('\0').filter(Boolean)));
   if(e.code==='ENOENT'||/not a git repository/i.test(err))return resolve(null);
   reject(Error(args.includes('mv')?'Git could not rename this file. Check the staging area and try again.':'Git could not check the project’s ignore rules. Check the repository and try again.'))});
  child.stdin.on('error',()=>{});child.stdin.end(input)})}
async function indexPaths(cwd){
 const paths=await gitPaths(cwd,['ls-files','--cached','-z']);
 if(paths)for(const n of paths){
  for(let i=n.lastIndexOf('/');i>0;i=n.lastIndexOf('/',i-1)){
   const parent=n.slice(0,i);if(paths.has(parent))break;paths.add(parent)}}
 return paths}
export function filePolicy(root){
 const cache=new Map(),known=new Map(),folders=new Map();
 let git=false;for(let dir=root;dir!==path.dirname(dir);dir=path.dirname(dir))if(repository(dir)){git=true;break}
 folders.set('',{cwd:root,prefix:'',git});
 function scope(folder){
  if(folders.has(folder))return folders.get(folder);
  const parent=scope(path.posix.dirname(folder)==='.'?'':path.posix.dirname(folder)),cwd=path.join(root,folder);
  const repo=repository(cwd)?{cwd,prefix:folder+'/',git:true}:parent;
  folders.set(folder,repo);return repo}
 const owner=name=>scope(name.slice(0,Math.max(0,name.lastIndexOf('/'))));
 async function rules(folder){const file=path.join(folder,'.gitignore');
  try{const s=await lstat(file);if(!s.isFile()||s.size>1024*1024)throw Error('Cannot check ignore rules in '+folder);
   return (await readFile(file,'utf8')).split(/\r?\n/).map(x=>x.trim()).filter(x=>x&&!x.startsWith('#')).map(x=>{
    const include=x.startsWith('!'),dir=x.endsWith('/'),pat=x.replace(/^!/,'').replace(/\/$/,'').replace(/\\([ #!])/g,'$1');
    return {include,dir,relative:pat.includes('/'),pat:pat.replace(/^\//,'')}})}
  catch(e){if(e.code==='ENOENT')return [];throw e}}
 async function fallback(name){
  const parts=name.split('/'),layers=[];let folder=root;
  for(let i=0;i<parts.length;i++){
   const part=parts[i];if(legacySkip(part)&&part!=='.github'&&!sample.test(part))return false;
   if(!cache.has(folder))cache.set(folder,rules(folder));
   layers.push(await cache.get(folder));
   let ignored=false;
   for(let j=0;j<layers.length;j++)for(const r of layers[j]){
    if(r.dir&&i===parts.length-1&&!syncStat(path.join(root,name))?.isDirectory())continue;
    if(path.matchesGlob(r.relative?parts.slice(j,i+1).join('/'):part,r.pat))ignored=!r.include}
   if(ignored)return false;
   folder=path.join(folder,part)}
  return true}
 const indexed=repo=>repo.git?(repo.index??=indexPaths(repo.cwd)):null;
 async function batch(names,foldersOnly=false){
  const groups=new Map();
  for(const name of new Set(names)){
   if(name==='.'||known.has(name)||excludedName(name)||privateFile(name)&&!syncStat(path.join(root,name))?.isDirectory())continue;
   const repo=owner(name);if(!groups.has(repo))groups.set(repo,[]);groups.get(repo).push(name)}
  await Promise.all([...groups].map(async([repo,list])=>{
   if(repo.prefix&&!await visible(repo.prefix.slice(0,-1))){for(const n of list)known.set(n,false);return}
   if(repo.git){
    // Let Git check the index directly for an exact read or a small save.
    // For large inventories avoid searching the entire index once per input.
    const tracked=foldersOnly||repo.index||list.length>64?await indexed(repo):null,pending=[];
    for(const n of list){const rel=n.slice(repo.prefix.length);if(tracked?.has(rel))known.set(n,true);else pending.push('./'+rel)}
    if(!pending.length)return;
    const ignored=await gitPaths(repo.cwd,['check-ignore',...(tracked?['--no-index']:[]),'--stdin','-z'],pending.join('\0')+'\0');
    if(ignored){for(const n of pending)known.set(repo.prefix+n.slice(2),!ignored.has(n));return}}
   for(const n of list)known.set(n,await fallback(n))
  }))}
 const visible=async name=>{if(name==='.')return true;if(!known.has(name))await batch([name]);return known.get(name)===true};
 async function entries(dir,prefix,unreadable){
  let items;
  try{items=await readdir(dir,{withFileTypes:true})}
  catch(e){
   if(!unreadable||!prefix||!['EACCES','EPERM'].includes(e.code))throw e;
   unreadable(prefix.slice(0,-1));return []}
  await batch(items.filter(e=>e.isDirectory()).map(e=>prefix+e.name),true);
  return items}
 async function descend(name,discovery){
  if(!discovery||!dependencies.test(path.posix.basename(name)))return visible(name);
  const repo=owner(name);return !!(await indexed(repo))?.has(name.slice(repo.prefix.length))}
 return Object.assign(visible,{batch,descend,entries})}
// Account for every physical name of an inode. A directory alias must
// never supply a second name. Rebuild on each review and before commit.
export function hardLinks(root,inventory){
 let counts;
 const key=s=>[s.dev,s.ino,s.ctimeNs].join(':');
 return async stat=>{
  if(stat.nlink===1n)return true;
  if(!counts){
   counts=new Map();
   const names=inventory?await inventory():await gitPaths(root,['ls-files','--cached','--others','--exclude-standard','-z']);
   for(const name of names||[]){
    if(privateFile(name)||excludedName(name))continue;
    const file=path.join(root,name),s=syncStat(file);
    if(!s?.isFile()||s.nlink<2n||realpathSync(file)!==file)continue;
    const id=key(s);counts.set(id,(counts.get(id)||0n)+1n)}}
  return counts.get(key(stat))===stat.nlink}}
export const revision=b=>b==null?null:createHash('sha256').update(b).digest('hex');
const requireRead=(name,expected)=>{if(expected===undefined)throw Error('Read '+name+' again before replacing or deleting it. Update the page if needed.')};
const changed=name=>Error(name+' changed. Read the file again before trying this change.');
export async function diskBytes(target,name){
 try{const s=await lstat(target);if(!s.isFile()||s.nlink!==1)throw Error(name+' must be a regular, unlinked file.');
  if(s.size>MAX_FILE)throw Error(name+' is over 16 MiB. Code cannot save a recovery copy. No change made.');
  return await readFile(target)}
 catch(e){if(e.code==='ENOENT')return null;throw e}}
const inventory=Symbol('inventory');
const signature=s=>[s.dev,s.ino,s.size,s.mtimeNs,s.ctimeNs,s.mode].join(':');
const fileMode=async(file,b)=>b==null?null:(await lstat(file)).mode&0o777;
const raw=v=>v==null?null:Buffer.from(v);
const toText=b=>b==null?null:b.length>1200000||b.includes(0)||!isUtf8(b)||b.toString().length>300000?undefined:b.toString();
// An open editor keeps writing to the old inode after rename. Keep a descriptor
// for one more check after unlink without holding the save request open.
const inode=s=>s&&s.dev+':'+s.ino;
const optional=e=>{if(e.code!=='ENOENT')throw e};
const stat=file=>lstat(file,{bigint:true}).catch(optional);
const syncStat=file=>lstatSync(file,{bigint:true,throwIfNoEntry:false});
const readHandle=async handle=>{
 const s=await handle.stat({bigint:true});if(s.size>MAX_FILE)throw Error('Recovery copy exceeds 16 MiB.');
 const b=Buffer.alloc(Number(s.size));let off=0;
 while(off<b.length){const {bytesRead}=await handle.read(b,off,b.length-off,off);if(!bytesRead)break;off+=bytesRead}
 return b.subarray(0,off)};
export async function replaceFile(target,name,content,expected,check,{recover,mode,expectedMode,journal,later,track}={}){
 const dir=path.dirname(target);if(content!==null)await mkdir(dir,{recursive:true});
 const key=randomUUID(),tmp=path.join(dir,'.code-'+key),held=tmp+'-previous',record=journal&&path.join(journal.root,'saves',key+'.json');
 const retained=record&&path.join(path.dirname(record),key+'.previous');
 const parent=inode(await stat(dir)),initial=await stat(target);
 if((expected===null)!==!initial||initial&&(!initial.isFile()||initial.nlink!==1n))throw changed(name);
 const row={...journal,name,expected,after:revision(content),parent,original:inode(initial),pid:process.pid,at:Date.now()};
 const safe=()=>realpathSync(dir)===dir&&inode(syncStat(dir))===parent;
 const own=(file,id)=>id&&inode(syncStat(file))===id;
 let old,published=false,kept=expected,linked=false,delayed=false;
 const capture=async()=>{
  const bytes=await readHandle(old),hash=revision(bytes);if(hash===kept)return false;
  if(recover)await recover(bytes,Number(initial.mode)&0o777);
  kept=hash;return true};
 try{
  if(record){
   await mkdir(path.dirname(record),{recursive:true,mode:0o700});
   await writeFile(record,JSON.stringify(row),{flag:'wx',mode:0o600,flush:true})}
  if(content!==null){
   const file=await open(tmp,'wx',0o600);
   try{row.tmp=inode(await file.stat({bigint:true}));await file.writeFile(content);
    await file.chmod(mode??(initial?Number(initial.mode)&0o777:0o666&~process.umask()));await file.sync()}
   finally{await file.close()}}
  await check();if(!safe())throw changed(name);
  if(initial){
   old=await open(target,constants.O_RDONLY|(constants.O_NOFOLLOW||0));
   if(inode(await old.stat({bigint:true}))!==row.original)throw changed(name);
   try{await link(target,held);linked=true}
   catch(e){
    if(!['ENOTSUP','EOPNOTSUPP','EPERM','EXDEV','ENOSYS','EMLINK'].includes(e.code))throw e;
    await copyFile(target,held,constants.COPYFILE_EXCL)}
   if(!safe())throw changed(name);
   const info=await stat(held);row.held=inode(info);
   if(!info?.isFile()||linked&&row.held!==row.original)throw changed(name);
   const saved=linked?await readHandle(old):await readFile(held);
   if(revision(saved)!==expected||expectedMode!=null&&(Number(info.mode)&0o777)!==expectedMode)throw changed(name);
   await check();
   // There is deliberately no await from the final identity and timestamp checks to publication.
   if(!safe()||!own(held,row.held)||content!==null&&!own(tmp,row.tmp))throw changed(name);
   const current=syncStat(target);
   if(!current||signature(current)!==signature(linked?info:initial)||current.nlink!==(linked?2n:1n))throw changed(name);
   if(content===null)unlinkSync(target);else renameSync(tmp,target);
   published=true
  }else{
   if(!own(tmp,row.tmp))throw changed(name);
   await link(tmp,target);published=true}
 }catch(e){if(['EEXIST','ENOENT','ELOOP'].includes(e.code))throw changed(name);throw e}
 finally{
  try{
   if(!safe())throw changed(name);
   let conflict=old&&await capture();
   // Leave a restart witness while an editor may still have the old file open.
   // A workspace on a different device can only keep the open descriptor.
   const watch=old&&published&&later;
   const retainedOld=watch&&linked&&retained&&own(held,row.original)&&
    await link(held,retained).then(()=>true,()=>false);
   if(own(held,row.held))await unlink(held);
   if(old&&await capture())conflict=true;
   if(own(tmp,row.tmp))await unlink(tmp);
   if(retainedOld&&track)track({record,retained,row,kept});
   else if(watch){
    const finish=async()=>{
     await capture();
     if(retainedOld&&own(retained,row.original))await unlink(retained);
     if(record)await unlink(record).catch(optional)};
    delayed=true;setTimeout(()=>later(finish).catch(()=>{}).finally(()=>old.close().catch(()=>{})),1000).unref()
   }else if(record)await unlink(record).catch(optional);
   if(conflict)throw changed(name)
  }finally{if(!delayed)await old?.close().catch(()=>{})}
 }}
async function privatePath(file,dir=false){
 const info=await lstat(file).catch(e=>{if(e.code!=='ENOENT')throw e});
 if(!info)return false;
 if(dir?!info.isDirectory():!info.isFile()||info.nlink!==1)throw Error('Cannot secure linked workspace data.');
 const mode=dir?0o700:0o600;if((info.mode&0o777)!==mode)await chmod(file,mode);return info}
async function privateCopies(dir,sizes){
 if(!await privatePath(dir,true))return;
 for(const e of await readdir(dir,{withFileTypes:true})){
  const file=path.join(dir,e.name);
  if(e.isDirectory())await privateCopies(file,sizes);else if(e.isFile()){const info=await privatePath(file);if(info)sizes?.set(file,info.size)}}}
// Use bounded reads from the inventoried inode. Yield between small batches
// instead of sending several thread-pool jobs per tiny source file.
function inventoryBytes(root,name,s,entry){
 const file=path.join(root,name),fd=openSync(file,constants.O_RDONLY|(constants.O_NOFOLLOW||0)|(constants.O_NONBLOCK||0));
 try{
  const opened=fstatSync(fd,{bigint:true});
  if(!opened.isFile()||opened.nlink!==1n||opened.size!==s.size||inode(opened)!==inode(s))throw changed(name);
  if(signature(opened)!==entry.key){entry.unstable=true;entry.key=signature(opened)}
  const bytes=Buffer.alloc(Number(s.size));let off=0;
  while(off<bytes.length){const n=readSync(fd,bytes,off,bytes.length-off,off);if(!n)throw changed(name);off+=n}
  if(signature(fstatSync(fd,{bigint:true}))!==entry.key||signature(syncStat(file))!==entry.key)throw changed(name);
  return bytes
 }finally{closeSync(fd)}}
export class Workspace {
 constructor(root){this.root=root;this.projectsRoot=path.join(root,'projects');this.statePath=path.join(root,'workspace.json');this.queue=Promise.resolve()}
 async init(){
  await mkdir(this.root,{recursive:true,mode:0o700});await privatePath(this.root,true);
  await recoverReviews(this.root);await privatePath(this.statePath);await privatePath(this.statePath+'.tmp');
  const sizes=new Map();await privateCopies(path.join(this.root,'backups'));await privateCopies(path.join(this.root,'versions'),sizes);
  let restored=false;
  await mkdir(this.projectsRoot,{recursive:true});try{this.state=JSON.parse(await readFile(this.statePath,'utf8'));this.lastBackup=null}catch(e){if(e.code!=='ENOENT')throw e;
  // no project list: restore the newest backup if there is one, and only start fresh on a truly new install
  restored=true;const dir=path.join(this.root,'backups');const last=(await readdir(dir).catch(()=>[])).filter(f=>f.startsWith('workspace-')).sort().pop();
  if(last){this.state=JSON.parse(await readFile(path.join(dir,last),'utf8'));await this.persist();console.warn('workspace.json was missing: restored '+last)}else{this.state={projects:[]};await this.createProject('First website')}}await this.reconcileVersions(sizes,restored);await this.recoverSaves();
  // A batch can stop between two file journals. Verify the whole promised
  // result, including paths for which publication never began.
  for(const p of this.state.projects)for(const v of p.versions)if(v.applying){
   for(const [i,name] of v.files.entries())try{
    const file=await this.file(p.id,name,true),bytes=await diskBytes(file,name),e=v.entries[i];
    if(revision(bytes)!==e.after||await fileMode(file,bytes)!==e.afterMode)v.incomplete=true
   }catch{v.incomplete=true}
   delete v.applying;await this.persist()}
  for(const p of [...this.state.projects])if(p.worktreeOf&&p.removingCopy){
   if((await stat(p.removingCopy))?.isDirectory())p.path=p.removingCopy;
   else if(!await stat(p.path)){await this.removeProject(p.id);continue}
   delete p.removingCopy;await this.persist()}
  return this}
 async reconcileVersions(sizes,restored){
  const dir=path.join(this.root,'versions'),known=new Set();let changed=false;
  for(const p of this.state.projects)for(const v of p.versions){
   known.add(v.id);if(!v.entries)continue;
   let bytes=4096,missing=false;
   for(const [i,e] of v.entries.entries()){
    if(e.offset!=null){const size=sizes.get(path.join(dir,v.id,'before.bin'));
     if(size==null||size<e.offset+e.length)missing=true;else bytes+=4096+e.length;continue}
    const required=[];if(e.before!==null)required.push(i+'.bin');if(v.recorded&&e.after!==null)required.push(i+'.after');
    for(const file of required){
     const n=sizes.get(path.join(dir,v.id,file));if(n===undefined)missing=true;else bytes+=4096+n}}
   if(missing&&(!v.incomplete||bytes!==v.bytes)){v.incomplete=true;v.bytes=bytes;changed=true}}
  // A restored workspace list can be older than the backups. Only discard confirmed
  // removals or unpublished copies. Quarantine unknown older data for recovery.
  for(const entry of await readdir(dir,{withFileTypes:true}).catch(optional)||[]){
   if(!entry.isDirectory()||known.has(entry.name)||!/^[a-f0-9-]{36}$/.test(entry.name))continue;
   const file=path.join(dir,entry.name);
   if(!restored&&this.state.removing?.includes(entry.name))await rm(file,{recursive:true,force:true});
   else{const aside=path.join(this.root,'orphaned');await mkdir(aside,{recursive:true,mode:0o700});
    await rename(file,path.join(aside,'version-'+entry.name+'-'+randomUUID()))}}
  const aside=path.join(this.root,'orphaned'),orphans=new Map();
  for(const d of await readdir(aside,{withFileTypes:true}).catch(optional)||[])if(d.isDirectory()&&/^version-[a-f0-9-]{73}$/.test(d.name))await privateCopies(path.join(aside,d.name),orphans);
  this.orphanedBytes=[...orphans.values()].reduce((sum,n)=>sum+n+4096,0);
  if(this.state.removing){delete this.state.removing;changed=true}
  if(changed)await this.persist()
 }
 // An editor may keep the replaced inode open for minutes. Reopen our private
 // link for each check so rapid saves do not exhaust the process's open files.
 watchPrevious({record,retained,row,kept}){
  const {id,name,original}=row,key=id+'/'+name,watches=this.watches??=new Map(),pending=watches.get(key)||new Set();
  const inspect=async last=>{
   if(!pending.has(inspect))return;
   const info=await stat(retained);
   if(info?.isFile()&&inode(info)===original){
    const bytes=await diskBytes(retained,name),hash=revision(bytes);
    if(hash!==kept){await this.recoverEdit(id,name,bytes,Number(info.mode)&0o777);kept=hash}
    if(!last)return;
    if(inode(syncStat(retained))===original)await unlink(retained)}
   pending.delete(inspect);if(!pending.size)watches.delete(key);await unlink(record).catch(optional)};
  pending.add(inspect);watches.set(key,pending);
  const age=Math.max(0,Date.now()-(row.at||Date.now()));
  for(const ms of [1000,10000,60000,600000])if(ms>age||ms===600000)
   setTimeout(()=>this.serialize(()=>inspect(ms===600000)).catch(()=>{}),Math.max(0,ms-age)).unref()
 }
 async recoverSaves(){
  const folder=path.join(this.root,'saves');
  for(const file of await readdir(folder).catch(optional)||[]){
   if(!/^[a-f0-9-]{36}\.json$/.test(file))continue;
   const record=path.join(folder,file);let r;
   try{r=JSON.parse(await readFile(record,'utf8'))}catch{continue}
   if(!Number.isSafeInteger(r.pid)||r.pid<=0)continue;
   try{process.kill(r.pid,0);continue}catch(e){if(e.code!=='ESRCH')continue}
   const p=this.state.projects.find(p=>p.id===r.id);if(!p)continue;
   const target=await this.file(r.id,r.name,true).catch(()=>null);if(!target)continue;
   const dir=path.dirname(target);
   const same=inode(await stat(dir))===r.parent,tmp=path.join(dir,'.code-'+file.slice(0,-5)),held=tmp+'-previous',prev=same?await stat(held):null,next=same?await stat(tmp):null;
   const retained=path.join(folder,file.slice(0,-5)+'.previous'),saved=await stat(retained);
   const source=inode(prev)===r.original&&prev?.isFile()?held:inode(saved)===r.original&&saved?.isFile()?retained:null;
   let kept=r.expected;
   if(source){
    const bytes=await readFile(source);kept=revision(bytes);
    if(revision(bytes)!==r.expected)await this.recoverEdit(r.id,r.name,bytes,Number((source===held?prev:saved).mode)&0o777)}
   if(prev?.isFile()&&(inode(prev)===r.original||revision(await readFile(held))===r.expected)&&inode(syncStat(held))===inode(prev))unlinkSync(held);

   if(next?.isFile()&&revision(await readFile(tmp))===r.after&&inode(syncStat(tmp))===inode(next))unlinkSync(tmp);
   // This private link is made only after publication. A subsequent edit may
   // already have replaced the new file by the time this process restarts.
   if(!(saved?.isFile()&&inode(saved)===r.original)&&revision(await diskBytes(target,r.name).catch(()=>null))!==r.after){
    const v=p.versions.find(v=>v.id===r.version);if(v){v.incomplete=true;await this.persist()}}
   if(saved?.isFile()&&inode(saved)===r.original)this.watchPrevious({record,retained,row:r,kept});
   else await unlink(record).catch(optional)
  }}
 async recoverEdit(id,name,bytes,mode){
  const target=await this.file(id,name,true),after=await readFile(target).catch(optional);
  return this.backupRows(id,[{name,before:bytes,beforeMode:mode,after:after??null}],name+' changed in another editor. Restore its save from Versions.')
 }

 serialize(fn){const pending=this.queue.then(fn);this.queue=pending.catch(()=>{});return pending}
 async persist(){const text=JSON.stringify(this.state,null,2);await writeFile(this.statePath+'.tmp',text,{mode:0o600});await rename(this.statePath+'.tmp',this.statePath);await this.backup(text).catch(()=>{})}
 // a copy of the project list at most every 10 minutes, and always when the number of projects changes; the last 30 are kept
 async backup(text){const dir=path.join(this.root,'backups');const n=this.state.projects.length;if(this.lastBackup&&Date.now()-this.lastBackup.at<600000&&this.lastBackup.n===n)return;
  await mkdir(dir,{recursive:true,mode:0o700});await writeFile(path.join(dir,'workspace-'+new Date().toISOString().replace(/[:.]/g,'-')+'-'+n+'p.json'),text,{mode:0o600});this.lastBackup={at:Date.now(),n};
  const all=(await readdir(dir)).filter(f=>f.startsWith('workspace-')).sort();for(const f of all.slice(0,Math.max(0,all.length-30)))await unlink(path.join(dir,f)).catch(()=>{})}
 project(id){const p=this.state.projects.find(p=>p.id===id);if(!p)throw Error('Project not found.');return p}
 async folder(id){const p=this.project(id);return p.path||path.join(this.projectsRoot,id)}
 async file(id,name,asset=false){validateFile(name,asset);const root=await this.folder(id);const target=path.join(root,name);let parent=target;while(parent!==root){try{const info=await lstat(parent);if(info.isSymbolicLink())throw Error('Linked files and folders cannot be edited here.')}catch(e){if(e.code!=='ENOENT')throw e}parent=path.dirname(parent)}const resolved=await realpath(root);if(process.platform==='win32'?resolved.toLowerCase()!==root.toLowerCase():resolved!==root)throw Error('Project folder must not be a symbolic link.');return target}
 async createProject(name,opts={}){if(typeof name!=='string'||!name.trim()||name.length>80)throw Error('Name your project (up to 80 characters).');const id=randomUUID();const p={id,name:name.trim(),chats:[{id:randomUUID(),title:'New chat',messages:[]}],versions:[],createdAt:Date.now(),...(opts.path?{path:opts.path}:{}),...(opts.owner?{owner:opts.owner}:opts.pairing?{pairing:opts.pairing}:{})};{const d=opts.path||path.join(this.projectsRoot,id);await mkdir(d,{recursive:true,...(process.env.CBA_ONLINE?{mode:0o700}:{})});if(process.env.CBA_ONLINE)await chmod(d,0o700).catch(()=>{})}   // the box: a new project is closed to agents' own users until a turn lets one in
  this.state.projects.push(p);await this.persist();return p}
 async createChat(id){const p=this.project(id);const chat={id:randomUUID(),title:'New chat',messages:[]};p.chats.unshift(chat);await this.persist();return chat}
 chat(id,chatId){const c=this.project(id).chats.find(c=>c.id===chatId);if(!c)throw Error('Chat not found.');return c}
 async listFiles(id,stats,discovery=true,unreadable=[]){const root=await this.folder(id),result=[],visible=filePolicy(root);
  async function walk(dir,prefix=''){for(const item of await visible.entries(dir,prefix,n=>unreadable.push(n))){
   const name=prefix+item.name;if(item.isSymbolicLink()||excludedName(item.name)||!item.isDirectory()&&privateFile(name))continue;
   if(item.isDirectory()){if(await visible.descend(name,discovery))await walk(path.join(dir,item.name),name+'/')}else if(item.isFile()){try{validateFile(name,true)}catch{continue}const s=syncStat(path.join(dir,item.name));if(s?.isFile()&&s.nlink===1n){result.push(name);stats?.set(name,s)}else if(stats&&!s)stats.set(name,null)}}}
  await walk(root);await visible.batch(result);
  const names=[];for(const n of result)if(await visible(n))names.push(n);else stats?.delete(n);
  return names.sort()}
 async *searchFiles(id,unreadable=[]){
  const root=await this.folder(id),stats=new Map(),cache=this.cache?.id===id?this.cache.files:null;
  let i=0;for(const name of await this.listFiles(id,stats,true,unreadable)){
   if(++i%64===0)await new Promise(setImmediate);
   const s=stats.get(name);if(!s||s.size>2e6||isImage(name))continue;
   try{
    validateFile(name);const key=signature(s),prior=cache?.[inventory].get(name);
    const hit=s.ino&&s.ctimeNs%1000000000n&&prior?.key===key&&!prior.unstable?cache[name]:undefined;
    const text=hit===undefined?inventoryBytes(root,name,s,{key}).toString():hit.toString();
    if(!text.includes('\0'))yield [name,text]
   }catch{continue}}
 }
 async outside(id){const p=this.project(id),base=Math.max(p.seenAt||0,p.versions[0]?.time||0),files=[];if(!base)return {files,at:0};const root=await this.folder(id);let at=0;
  // what the project itself keeps while it runs (its data, pictures, artifacts) is not somebody's edit
  for(const name of await this.listFiles(id)){if(/^(outputs|media|data)\//.test(name))continue;const s=await lstat(path.join(root,name)).catch(()=>null);if(s&&s.mtimeMs>base+3000){files.push(name);at=Math.max(at,s.mtimeMs)}}
  return {files,at:Math.round(at),git:!!await lstat(path.join(root,'.git')).catch(()=>null)}}
 async seen(id){this.project(id).seenAt=Date.now();await this.persist()}
 async read(id,name){if(!await filePolicy(await this.folder(id))(validateFile(name)))throw Error('This file is ignored.');return this.#readText(id,name)}
 async #readText(id,name){if(isImage(name))throw Error('Images open in the preview, not the text editor.');const b=await diskBytes(await this.file(id,name),name);
  if(b===null)throw Error('File not found.');const text=toText(b);if(text===undefined)throw Error('Binary file or too large for the editor.');return text}
 async context(id){let context='';for(const name of await this.listFiles(id)){if(isImage(name))continue;let text;try{text=await this.#readText(id,name)}catch{continue}if(context.length+text.length>110000)continue;context+='\nFILE '+name+'\n'+redact(text,{sure:true,file:name})+'\n'}return context}
 async apply(id,files,label,opts={}){const limit=opts.limit!==false;if(!Array.isArray(files)||limit&&files.length>40)throw Error('Too many files.');let size=0;for(const f of files){validateFile(f.path);if(typeof f.content!=='string'||(size+=f.content.length)>700000&&limit)throw Error('Generated files are too large.')}
  return this.change(id,files.map(f=>({path:f.path,content:f.content,expected:Object.hasOwn(f,'expected')?f.expected:opts.expected})),label,{...opts,requireExpected:opts.requireExpected||Object.hasOwn(opts,'expected')})}
 // One write barrier for the editor, project tools, assets, deletes, moves and undo. The caller owns store.serialize.
 async change(id,files,label,opts={}){
  const rows=[],seen=new Set(),visible=filePolicy(await this.folder(id));let size=0;
  await visible.batch(files.map(f=>validateFile(f.path,true)));
  for(const {path:name,content,expected,mode,expectedMode} of files){if(seen.has(name))throw Error('Duplicate file path.');seen.add(name);
   const target=await this.file(id,name,true);if(!await visible(name))throw Error(name+' is ignored. No change made.');
   for(const inspect of this.watches?.get(id+'/'+name)||[])await inspect(false);
   const before=await diskBytes(target,name),after=raw(content);
   if(opts.requireExpected&&(before!==null||after===null))requireRead(name,expected);
   if(expected!==undefined&&expected!==revision(before))throw changed(name);
   if(after?.length>MAX_FILE)throw Error(name+' is over 16 MiB. No change made.');
   if((size+=(before?.length||0)+(after?.length||0))>MAX_BATCH)throw Error('Changes over 64 MiB must be split into smaller steps.');
   const beforeMode=await fileMode(target,before),afterMode=after===null?null:mode??beforeMode??(0o666&~process.umask());
   if(expectedMode!==undefined&&beforeMode!==expectedMode)throw changed(name);
   if(revision(before)!==revision(after)||beforeMode!==afterMode)rows.push({name,target,before,after,beforeMode,afterMode})}
  if(!rows.length)return null;
  const verify=async r=>{await this.file(id,r.name,true);if(!await filePolicy(await this.folder(id))(r.name))throw Error(r.name+' is ignored. No change made.');await opts.guard?.()};
  const p=this.project(id),last=p.versions[0],v=await this.backupRows(id,rows,label,{...opts,applying:rows.length>1});
  try{
   // Before starting a batch, preflight every item. replaceFile also checks
   // each revision and the current ignore rules immediately before its write.
   if(rows.length===1){await this.file(id,rows[0].name,true);await opts.guard?.()}
   else for(const r of rows){await verify(r);if(revision(await diskBytes(r.target,r.name))!==revision(r.before))throw changed(r.name)}
   for(const r of rows){await replaceFile(r.target,r.name,r.after,revision(r.before),()=>verify(r),{
    mode:r.afterMode,expectedMode:r.beforeMode,journal:{root:this.root,id,version:v.id},
    recover:(bytes,bits)=>this.recoverEdit(id,r.name,bytes,bits),later:fn=>this.serialize(fn),track:x=>this.watchPrevious(x)});if(!r.after)await this.prune(id,r.target)}
   if(v.applying){delete v.applying;await this.persist()}
  }catch(e){delete v.applying;v.incomplete=true;await this.persist();throw Error(rows.map(r=>r.name).join(', ')+': '+e.message+' Check Versions for the copy saved before this action.')}
  // Combine consecutive editor saves only after the new file has been published.
  if(!v.chatId&&/^Edit /.test(label)&&rows.length===1&&last?.label===label&&!last.incomplete&&!last.chatId&&last.by===v.by&&last.files.length===1&&last.files[0]===v.files[0]&&last.entries?.[0].after===v.entries[0].before&&last.entries[0].afterMode===v.entries[0].beforeMode&&Date.now()-last.time<120000){
   const entry=last.entries[0];entry.after=v.entries[0].after;entry.afterMode=v.entries[0].afterMode;last.time=v.time;p.versions.shift();await this.persist();
   await rm(path.join(this.root,'versions',v.id),{recursive:true,force:true}).catch(()=>{});return last}
  return v}
 // Reserve space for the pre-check files before launching Git. If history
 // is nearly full, leave oversized paths as metadata-only observations.
 async checkBackup(id,root,names,chosen){
  const p=this.project(id),before=new Map(),skipped=new Map(),cache=new Map();
  const unchanged=(name,key)=>{const st=syncStat(path.join(root,name));return (st&&signature(st))===key};
  let left=Math.min(MAX_BATCH,MAX_HISTORY-p.versions.reduce((n,v)=>n+(v.bytes||0),4096));
  for(const name of names){
   const file=path.join(root,name),stat=syncStat(file);
   if(stat&&!stat.isFile())continue;
   const size=Number(stat?.size||0),key=stat&&signature(stat);
   if(size>MAX_FILE||size+4096>left||stat&&stat.nlink!==1n){skipped.set(name,key);continue}
   try{
    const old=this.checkFiles?.get(file),entry={key};
    const bytes=!stat?null:old?.key===key?old.bytes:inventoryBytes(root,name,stat,entry);
    if(stat)cache.set(file,{key:entry.key,bytes});
    before.set(name,{name,before:bytes,after:bytes,beforeMode:stat?(stat.mode&0o100n?0o755:0o644):null});
    left-=size+4096
   }catch{skipped.set(name,key)}}
  this.checkFiles=cache;
  const options=rows=>({unmentioned:rows.map(r=>r.name).filter(n=>!chosen.has(n))});
  const rows=[...before.values()],pending=rows.length&&await this.backupRows(id,rows,'Before Git checks',{...options(rows),pack:true});
  return {before,skipped,unchanged:name=>{
   const prior=cache.get(path.join(root,name));return prior&&unchanged(name,prior.key)},finish:async edits=>{
   // Keep the durable pre-check version if recording both sides would run
   // out of room. A full history must not cancel an ordinary Git commit.
   if(edits.length)try{await this.backupRows(id,edits,'Changed while the checks ran',{recorded:true,...options(edits)})}
   catch(e){if(!e.message.startsWith('Versions would exceed'))throw e;return}
   if(pending){
    p.versions=p.versions.filter(v=>v!==pending);await this.persist();
    await rm(path.join(this.root,'versions',pending.id),{force:true,recursive:true})}},
   missed:()=>[...skipped].filter(([name,key])=>!unchanged(name,key)).map(([n])=>n)}}
 async backupRows(id,rows,label,{chatId,turnId,by,rewind,branchSwitch,applying,unmentioned,pack=false,recorded=!!turnId}={}){
  const p=this.project(id),files=rows.map(r=>r.name),entries=rows.map(r=>({before:revision(r.before),after:revision(r.after),beforeMode:r.beforeMode,afterMode:r.afterMode}));
  const bytes=rows.reduce((n,r)=>n+4096+(r.before?.length||0)+(recorded&&r.after?4096+r.after.length:0),4096);
  if(p.versions.reduce((n,v)=>n+(v.bytes||0),bytes)>MAX_HISTORY)throw Error('Versions would exceed 512 MiB. Open Changes and remove the oldest versions to free space.');
  const v={id:randomUUID(),label,time:Date.now(),files,entries,bytes,...(unmentioned?.length?{unmentioned}:{}),...(applying?{applying:true}:{}),...(recorded?{recorded:true}:{}),...(branchSwitch?{branchSwitch:true}:{}),...(chatId&&turnId?{chatId,turnId}:{}),...(rewind?{rewind}:{}),...(by?{by}:{})};
  const dir=path.join(this.root,'versions',v.id);await mkdir(dir,{recursive:true,mode:0o700});
  try{
   if(pack){
    const parts=[];let offset=0;
    for(const [i,r] of rows.entries())if(r.before!==null){
     entries[i].offset=offset;entries[i].length=r.before.length;offset+=r.before.length;parts.push(r.before)}
    await writeFile(path.join(dir,'before.bin'),Buffer.concat(parts),{mode:0o600,flag:'wx'})
   }else for(const [i,r] of rows.entries())if(r.before!==null)await writeFile(path.join(dir,i+'.bin'),r.before,{mode:0o600,flag:'wx'});
   if(recorded)for(const [i,r] of rows.entries())if(r.after!==null)await writeFile(path.join(dir,i+'.after'),r.after,{mode:0o600,flag:'wx'});
   p.versions.unshift(v);await this.persist();return v}
  catch(e){if(p.versions[0]===v)p.versions.shift();await rm(dir,{recursive:true,force:true}).catch(()=>{});throw e}}
 versionList(id){
  const all=[...this.project(id).versions].sort((a,b)=>b.time-a.time);
  const versions=all.slice(0,200).map(({id,label,time,files,incomplete})=>({id,label,time,files,...(incomplete?{incomplete:true}:{})}));
  if(all.length&&!process.env.CBA_ONLINE){
   const used=all.reduce((sum,v)=>sum+(v.bytes||0),0);let count=0,bytes=0;
   for(const v of all.reverse()){bytes+=v.bytes||0;count++;if(bytes>=64*MIB||count>=Math.ceil(all.length/10))break}
   versions[0].storage={used,limit:MAX_HISTORY,count,bytes,through:all[count-1].time,token:revision(JSON.stringify([id,all.map(v=>[v.id,v.time,v.bytes])]))}}
  return {versions,...(this.orphanedBytes?{orphanedBytes:this.orphanedBytes}:{})}}
 async removeOldest(id,token){
  const p=this.project(id),plan=this.versionList(id).versions[0]?.storage;
  if(!plan||plan.token!==token)throw Error('Versions changed. Review the oldest versions again.');
  const old=p.versions,keep=[...old].sort((a,b)=>b.time-a.time),drop=keep.splice(-plan.count);
  if(drop.some(v=>!/^[a-zA-Z0-9_-]+$/.test(v.id)))throw Error('Cannot verify the saved folders.');
  p.versions=keep;this.state.removing=drop.map(v=>v.id);
  try{await this.persist()}catch(e){p.versions=old;delete this.state.removing;throw e}
  for(const v of drop)await rm(path.join(this.root,'versions',v.id),{recursive:true,force:true});
  delete this.state.removing;await this.persist();return {removed:drop.length}}
 async removeProject(id){const i=this.state.projects.findIndex(p=>p.id===id);if(i<0)return;const p=this.state.projects[i];
  // delete the app-made folder first (retrying while Windows releases files), and only then drop the project from the list;
  // folders you opened from elsewhere are never deleted from disk
  if(!p.path){try{await killProcessesIn(path.join(this.projectsRoot,id));await rm(path.join(this.projectsRoot,id),{recursive:true,force:true,maxRetries:10,retryDelay:300})}catch(e){if(e.code==='EBUSY'||e.code==='EPERM')throw Error('A program is still using this project folder. Close it (for example an editor or terminal open in that folder) and try again.');throw e}}
  this.state.projects.splice(i,1);await this.persist()}
 // remove app-made project folders that no project points to (left by an earlier failed delete)
 async sweep(){if(!this.state.projects.length)return;const keep=new Set(this.state.projects.map(p=>p.id));const aside=path.join(this.root,'orphaned');
  for(const d of await readdir(this.projectsRoot,{withFileTypes:true}).catch(()=>[]))if(d.isDirectory()&&!keep.has(d.name)){await killProcessesIn(path.join(this.projectsRoot,d.name));await mkdir(aside,{recursive:true});await rename(path.join(this.projectsRoot,d.name),path.join(aside,d.name+'-'+Date.now())).catch(()=>{})}}
 async addFolder(folder,extra={}){const real=await realpath(folder);const info=await lstat(real);if(!info.isDirectory())throw Error('Choose a folder.');
  const same=(a,b)=>process.platform==='win32'?a.toLowerCase()===b.toLowerCase():a===b;const existing=this.state.projects.find(p=>p.path&&same(p.path,real));if(existing)return existing;
  const pairing=extra.worktreeOf&&this.project(extra.worktreeOf).pairing;
  const p={id:randomUUID(),...(pairing?{pairing}:{}),name:extra.name||path.basename(real),path:real,chats:[{id:randomUUID(),title:'New chat',messages:[]}],versions:[],createdAt:Date.now(),...extra};this.state.projects.push(p);await this.persist();return p}
 async writeAsset(id,name,buffer,expected){const source=/(^|\/)sources\/[^/]+\.(pdf|txt|md)$/i.test(name),video=/\.(webm|mp4)$/i.test(name);if(!isImage(name)&&!source&&!video)throw Error('Upload PNG, JPEG, GIF, WebP, AVIF or ICO images.');if(buffer.length>(source?15:video?9:8)*1024*1024)throw Error(source?'Sources must be under 15 MB.':'Images must be under 8 MB.');await this.change(id,[{path:name,content:buffer,expected}],'Upload '+name,{requireExpected:arguments.length>=4});return name}
 // External programs cannot report authorship. Keep their diff separate and never use it for chat rewind.
 async snapshot(id){
  const files=Object.create(null),stats=new Map(),meta=new Map(),cache=this.cache?.id===id?this.cache:null;
  Object.defineProperty(files,inventory,{value:meta});
  const unreadable=[],names=await this.listFiles(id,stats,false,unreadable),pending=[],root=await this.folder(id);let size=0;
  meta.unreadable=unreadable;
  for(const [name,s] of stats)if(!s)meta.set(name,{unstable:true});
  // Prefer smaller files when a few large assets would use up the whole budget.
  names.sort((a,b)=>Number(stats.get(a).size-stats.get(b).size));
  for(const name of names){
   const s=stats.get(name),key=signature(s),mode=Number(s.mode)&0o777,skip=s.size>MAX_FILE||size+Number(s.size)>MAX_BATCH;
   meta.set(name,{key,skip,mode});if(skip)continue;
   size+=Number(s.size);
   if(s.ino&&s.ctimeNs%1000000000n&&cache?.files[inventory].get(name)?.key===key&&!cache.files[inventory].get(name).unstable&&cache.files[name]!==undefined){files[name]=cache.files[name];continue}
   pending.push(name)}
  // An unstable path is a gap for that file alone. Read from the inventoried inode,
  // and check both it and its name again after reading. Bound open files and memory.
  for(let i=0;i<pending.length;i++){
   if(i%64===63)await new Promise(setImmediate);
   const name=pending[i],entry=meta.get(name);
   try{const bytes=inventoryBytes(root,name,stats.get(name),entry);files[name]=toText(bytes)??bytes}
   catch{entry.unstable=true}}
  this.cache={id,files};return files}
 async record(id,before,label,uncovered=[],command){const after=await this.snapshot(id),rows=[],aMeta=before[inventory],bMeta=after[inventory];
  for(const name of [...new Set([...Object.keys(before),...Object.keys(after),...aMeta?.keys()||[],...bMeta.keys()])].sort()){
   const a=aMeta?.get(name),b=bMeta.get(name);
   if([...(aMeta?.unreadable||[]),...bMeta.unreadable].some(d=>name.startsWith(d+'/'))){uncovered.push(name);continue}
   if(a?.unstable||b?.unstable){
    if(before[name]===undefined||after[name]===undefined||revision(before[name])!==revision(after[name])||a?.mode!==b?.mode)uncovered.push(name);
    continue}
   if(a?.skip||b?.skip){if(a?.key!==b?.key)uncovered.push(name);continue}
   if(before[name]===after[name]&&a?.mode===b?.mode)continue;
   const x=raw(before[name]),y=raw(after[name]);if(revision(x)!==revision(y)||a?.mode!==b?.mode)rows.push({name,before:x,after:y,beforeMode:a?.mode,afterMode:b?.mode})}
  if(!rows.length)return [];
  // Two inventories show what changed, never who changed it. Keep only the
  // suggested selection, not the command's possibly sensitive output.
  const unmentioned=command===undefined?[]:rows.map(x=>x.name).filter(n=>!new RegExp('(?:^|[^\\w.-])'+n.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')+'(?=$|[^\\w.-])').test(command));
  const last=new Set(unmentioned);rows.sort((a,b)=>last.has(a.name)-last.has(b.name));
  return this.backupRows(id,rows,label,{recorded:true,unmentioned,branchSwitch:label.startsWith('Switched to ')})}
 // 2 Jan: a failed recovery copy after a command must never turn success into a request to run it again.
 async beginUndo(id){
  const before=await this.snapshot(id).catch(()=>null);
  return async(label,command)=>{
   const uncovered=[];let version,warning='';
   try{if(before)version=await this.serialize(()=>this.record(id,before,label,uncovered,command));
    else warning='Code could not save an undo copy.'}
   catch(e){warning=/512 MiB/.test(e.message)?e.message:'Code could not save an undo copy.'}
   const now=Date.now();
   if(this.undoNotice?.id!==id||now-this.undoNotice.at>10000)this.undoNotice={id,names:new Set(),at:now};
   const fresh=uncovered.filter(name=>!this.undoNotice.names.has(name));
   if(fresh.length)warning+=(warning?' ':'')+fresh.join(', ')+' not covered by undo.';
   for(const name of fresh)this.undoNotice.names.add(name);
   return {version,warning}}}
 async previousBytes(v,name){const i=v?.files.indexOf(name)??-1;if(i<0)throw Error('That file is not part of this change.');
  const dir=path.join(this.root,'versions',v.id);
  if(!v.entries){const x=JSON.parse(await readFile(path.join(dir,encodeURIComponent(name)+'.json'),'utf8'));if(x.path!==name||!(x.previous===null||typeof x.previous==='string'))throw Error('Invalid version.');return raw(x.previous)}
  const {before:h,offset,length}=v.entries[i];if(h===null)return null;
  let b;
  if(offset==null)b=await readFile(path.join(dir,i+'.bin')).catch(optional);
  else if(Number.isSafeInteger(length)&&length>=0&&length<=MAX_FILE){
   const file=await open(path.join(dir,'before.bin'),constants.O_RDONLY|constants.O_NOFOLLOW).catch(optional);
   if(file)try{b=Buffer.alloc(length);if(length&&(await file.read(b,0,length,offset)).bytesRead!==length)b=null}finally{await file.close()}}
  if(!b)throw Error('The saved copy of '+name+' is missing. Choose another version.');if(revision(b)!==h)throw Error('The saved copy of '+name+' is damaged.');return b}
 async previous(versionId,name){const v=this.state.projects.flatMap(p=>p.versions).find(v=>v.id===versionId);const text=toText(await this.previousBytes(v,name));if(text===undefined)throw Error('Use Undo This File for large or binary files.');return text}
 async changes(id,versionId,{recorded=false}={}){const v=this.project(id).versions.find(v=>v.id===versionId);if(!v)throw Error('Version not found.');const out=[];
  for(const [i,name] of v.files.entries()){
   const a=await this.previousBytes(v,name),entry=v.entries?.[i],saved=recorded&&v.recorded;
   const file=saved?null:await this.file(id,name,true);
   const b=saved?(entry.after===null?null:await readFile(path.join(this.root,'versions',v.id,i+'.after'))):await diskBytes(file,name);
   if(saved&&revision(b)!==entry.after)throw Error('The saved result of '+name+' is damaged.');
   const before=toText(a),after=toText(b),unavailable=recorded&&entry&&entry.after!==revision(b);
   const skipped=unavailable?'Earlier result unavailable':isImage(name)||a?.includes(0)||b?.includes(0)?'Binary file':before===undefined||after===undefined?'File too large to show':'';
   const beforeMode=entry?.beforeMode,afterMode=saved?entry.afterMode:await fileMode(file,b);
   out.push({path:name,beforeMode,afterMode,oldRevision:revision(a),revision:unavailable?entry.after:revision(b),...(skipped?{skipped,before:a===null?null:'',after:b===null?null:'',same:unavailable||revision(a)===revision(b)}:displayDiff(before,after,x=>mask(x,{sure:true,file:name})))})}
  return {version:v,files:out}}
 async revertFile(id,versionId,name,expected){if(arguments.length>=4)requireRead(name,expected);const v=this.project(id).versions.find(v=>v.id===versionId);return this.change(id,[{path:name,content:await this.previousBytes(v,name),mode:v.entries?.[v.files.indexOf(name)].beforeMode,expected}],'Revert '+name)}
 async moveFile(id,from,to,expected){if(arguments.length>=4)requireRead(from,expected);if(from===to)return null;const src=await this.file(id,from,true),dest=await this.file(id,to,true);
  const info=await stat(src),content=await diskBytes(src,from);if(!info||content===null)throw Error(from+' no longer exists.');
  if(expected!==undefined&&expected!==revision(content))throw changed(from);
  const exists=await diskBytes(dest,to)!==null;
  if(path.dirname(src)===path.dirname(dest)&&from.toLowerCase()===to.toLowerCase()){
   if(exists&&inode(await stat(dest))!==inode(info))throw Error(to+' already exists.');
   const dir=path.dirname(src),old=path.basename(src),next=path.basename(dest);
   const tracked=(await gitPaths(dir,['--literal-pathspecs','ls-files','--cached','-z','--',old]))?.has(old);
   const visible=filePolicy(await this.folder(id));
   if(!await visible(from)||!tracked&&!await visible(to))throw Error(to+' is ignored. No change made.');
   const current=syncStat(src);
   if(!current||signature(current)!==signature(info)||exists&&inode(syncStat(dest))!==inode(info))throw changed(from);
   if(tracked){await gitPaths(dir,['--literal-pathspecs','mv',...(exists?['-f']:[]),'--',old,next]);return null}
   if(exists){renameSync(src,dest);return null}}
  if(exists)throw Error(to+' already exists.');
  const mode=await fileMode(src,content);
  return this.change(id,[{path:to,content,expected:null,mode},{path:from,content:null,expected:revision(content),expectedMode:mode}],'Move '+from+' to '+to)}
 async prune(id,file){const root=await this.folder(id);let d=path.dirname(file);while(d.length>root.length&&d.startsWith(root)){try{await rmdir(d)}catch{break}d=path.dirname(d)}}
 async deleteFile(id,name,expected){if(arguments.length>=3)requireRead(name,expected);const b=await diskBytes(await this.file(id,name,true),name);if(b===null)throw Error(name+' no longer exists.');
  if(expected!==undefined&&expected!==revision(b))throw changed(name);return this.change(id,[{path:name,content:null,expected:revision(b)}],'Delete '+name)}
 async revertBlock(id,versionId,name,index,expect,expected){if(arguments.length>=6)requireRead(name,expected);const v=this.project(id).versions.find(v=>v.id===versionId);if(!v||!v.files.includes(name))throw Error('That file is not part of this change.');const before=await this.previous(versionId,name);const after=await this.read(id,name);if(expected!==undefined&&revision(after)!==expected)throw changed(name)
  if(before===null)throw Error('Use Remove file for a new file.');const lines=diffLines(before,after);markBlocks(lines);
  const view=displayDiff(before,after,x=>mask(x,{sure:true,file:name})),shown=view.hidden?diffLines(view.before,view.after):lines;markBlocks(shown);
  if(blockText(shown,index)!==expect)throw Error(name+' changed since this list was shown. Refresh and try again.');
  return this.apply(id,[{path:name,content:revertBlock(lines,index)}],'Revert a change in '+name,{expected:revision(after)})}
 // Newest first. A later writer or a break between two of our writes needs an explicit choice,
 // even when the last writer was us. Comparing only today's bytes misses A -> B -> A.
 // The card lists versions *after* each action. Undo only newer actions under this exact output.
 async artifactPlan(id,v,slug){
  if(typeof slug!=='string'||!/^[a-z0-9][a-z0-9-]{0,59}$/.test(slug))throw Error('Choose an artifact.');
  const prefix='outputs/'+slug+'/',inside=x=>x.files.some(name=>name.startsWith(prefix)),all=this.project(id).versions;
  if(!inside(v))throw Error('Choose a version of this artifact.');
  return this.planRestore(id,all.slice(0,all.indexOf(v)).filter(inside),[slug,v.id],{prefix,origin:v})}
 async planRestore(id,versions,anchor,{prefix,origin,owner}={}){
  const chosen=new Set(versions),paths=new Map(),seen=new Set(),chains=new Map(),visible=filePolicy(await this.folder(id));
  for(const v of this.project(id).versions){
   for(const [i,name] of v.files.entries()){
    if(prefix&&!name.startsWith(prefix))continue;
    // 2 Jan: a rewind cancels its recorded writes only on paths actually restored. Follow
    // every intermediate revision so that even a hand edit between two writes breaks the chain.
    if(owner){
     const entry=v.entries?.[i],chain=chains.get(name)||{ids:new Set(),expected:entry?.after,mode:entry?.afterMode};
     if(!entry||v.incomplete||chain.expected!==entry?.after||chain.mode!==entry?.afterMode)seen.add(name);
     chain.expected=entry?.before;chain.mode=entry?.beforeMode;chains.set(name,chain);
     // Branch checkouts can cancel one another. Check every intervening link and
     // compare the resulting bytes and permissions below. Other authors still count.
     if(v.branchSwitch&&!chosen.has(v))continue;
     if(v.rewind?.chatId===owner.chatId&&v.by===owner.by){for(const vid of v.rewind.ids)chain.ids.add(vid);continue}
     if(chain.ids.has(v.id)&&v.chatId===owner.chatId&&v.by===owner.by&&!chosen.has(v))continue}
    if(chosen.has(v)){const entry=v.entries?.[i],prev=paths.get(name);
     const row=prev||{path:name,latest:entry?.after,latestMode:entry?.afterMode,conflict:!entry||seen.has(name)};
     if((prev&&(prev.before!==entry?.after||prev.mode!==entry?.afterMode))||v.incomplete||seen.has(name))row.conflict=true;
     if(origin&&(!v.chatId||origin.chatId!==v.chatId||origin.by!==v.by))row.conflict=true;
     row.version=v;row.before=entry?.before;row.mode=entry?.beforeMode;paths.set(name,row);seen.delete(name)}
    else seen.add(name)}}
  const files=[],rows=new Map();
  await visible.batch([...paths.keys()]);
  for(const row of paths.values()){const {path:name,version:v}=row;
   try{const target=await this.file(id,name,true);if(!await visible(name))throw Error('Ignored file');
    const disk=await diskBytes(target,name),expected=revision(disk),old=await this.previousBytes(v,name),wanted=revision(old),expectedMode=await fileMode(target,disk);if(expected===wanted&&(row.mode===undefined||row.mode===expectedMode))continue;
    const before=prefix?toText(old):undefined,after=prefix?toText(disk):undefined;
    files.push({path:name,...(v.unmentioned?.includes(name)?{selected:false}:{}),...(prefix?{...displayDiff(before,after,x=>mask(x,{sure:true,file:name})),skipped:before===undefined||after===undefined}:{}),conflict:row.conflict||row.latest!==expected||row.latestMode!==undefined&&row.latestMode!==expectedMode,action:wanted===null?'Delete':expected===null?'Restore':'Replace'});
    rows.set(name,{path:name,expected,wanted,expectedMode,mode:row.mode,versionId:v.id})}
   catch(e){files.push({path:name,blocked:true,reason:e.code?'Recovery copy unavailable':e.message})}}
  const token=revision(JSON.stringify([id,anchor,versions.map(v=>v.id),files,[...rows.values()]]));return {files,token,rows}}
 async applyPlan(id,plan,data,label,guard,opts={}){
  if(!data.token||!Array.isArray(data.paths))throw Error('Update Code and preview the files before going back.');
  if(plan.token!==data.token)throw Error('The chat or files changed. Review the preview again.');
  const files=[];let size=0;
  for(const name of new Set(data.paths)){const r=plan.rows.get(name);if(!r)throw Error('Choose only files in the preview.');
   const v=this.project(id).versions.find(x=>x.id===r.versionId),content=await this.previousBytes(v,name);
   if(revision(content)!==r.wanted)throw changed(name);
   if((size+=content?.length||0)>MAX_BATCH)throw Error('Choose fewer files. The limit per action is 64 MiB.');
   files.push({path:name,expected:r.expected,expectedMode:r.expectedMode,mode:r.mode,content})}
  guard();return this.change(id,files,label,{...opts,guard})}
 async restore(id,versionId){const v=this.project(id).versions.find(v=>v.id===versionId);if(!v)throw Error('Version not found.');const files=[];
  for(const [i,name] of v.files.entries())files.push({path:name,content:await this.previousBytes(v,name),mode:v.entries?.[i].beforeMode});return this.change(id,files,'Restore before '+v.label)}
}
