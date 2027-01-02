// 2 Jan 2027. A killed helper must not leave a reverse patch staged or remove a terminal's lock.
// A second link identifies the lock for as long as the transaction exists, even after a crash.
import {lstat,link,mkdir,open,readFile,readdir,rename,rm,writeFile} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {writeFileSync} from 'node:fs';
import path from 'node:path';
const absent=e=>{if(e.code!=='ENOENT')throw e};
const stat=file=>lstat(file,{bigint:true}).catch(absent);
const same=(a,b)=>a?.isFile()&&b?.isFile()&&a.dev===b.dev&&a.ino===b.ino;
const place=(dir,key)=>path.join(dir,'code-review-'+key);
async function cleanup(record,tmp,lock){
 const own=await stat(path.join(tmp,'reserved'));
 if(same(own,await stat(lock)))await rm(lock,{force:true});
 await rm(tmp,{recursive:true,force:true});if(record)await rm(record,{force:true})
}
export async function reviewLock(dir,{store,cwd,git}){
 const key=randomUUID(),tmp=place(dir,key),lock=path.join(dir,'index.lock'),reserved=path.join(tmp,'reserved');
 const record=store&&path.join(store.root,'transactions',key+'.json');
 if(record){
  await mkdir(path.dirname(record),{recursive:true,mode:0o700});
  await writeFile(record,JSON.stringify({pid:process.pid,dir,cwd,git}),{flag:'wx',mode:0o600})}
 await mkdir(tmp,{mode:0o700});
 const handle=await open(reserved,'wx',0o600);
 const close=async()=>{await handle.close();await cleanup(record,tmp,lock)};
 try{
  await link(reserved,lock);
  return {tmp,handle,close,action:'commit (Code '+key+')',
   started(pid){if(record&&pid)writeFileSync(path.join(tmp,'child'),String(pid))},
   async ready(commit){if(record)await writeFile(path.join(tmp,'ready'),commit)},
   async verify(){
   if(!same(await stat(reserved),await stat(lock)))throw Error('The staging lock changed. Review the files again.')}}}
 catch(e){await close();throw e.code==='EEXIST'?Error('Git is busy. Try again.'):e}
}
const finishing=new Set();
export function checkFinishing(cwd){
 if(finishing.has(cwd))throw Error('Git is still finishing an earlier commit. Try again in a moment.')}
const alive=pid=>{try{process.kill(pid,0);return true}catch(e){return e.code!=='ESRCH'}};
export async function recoverReviews(root){
 const folder=path.join(root,'transactions');
 for(const file of await readdir(folder).catch(absent)||[]){
  if(!/^[a-f0-9-]{36}\.json$/.test(file))continue;
  const record=path.join(folder,file),data=await readFile(record,'utf8').catch(absent);if(!data)continue;
  let item;try{item=JSON.parse(data)}catch{continue}
  if(!Number.isSafeInteger(item.pid)||item.pid<=0||!path.isAbsolute(item.dir))continue;
  try{process.kill(item.pid,0);continue}catch(e){if(e.code!=='ESRCH')continue}
  const tmp=place(item.dir,file.slice(0,-5)),info=await stat(tmp);
  if(info&&!info.isDirectory())continue;
  // Only the private recovery record can name a program to run.
  const lock=path.join(item.dir,'index.lock'),{cwd,git}=item;
  if(finishing.has(cwd))continue;
  const pid=Number(await readFile(path.join(tmp,'child'),'utf8').catch(absent));
  const owns=async()=>git&&cwd&&same(await stat(lock),await stat(path.join(tmp,'reserved')));
  if(pid>0&&await owns()&&alive(pid)){
   // Allow a process already exiting to settle. Long-running hooks must not
   // hold up other projects or require another restart.
   await new Promise(r=>setTimeout(r,75));
   if(alive(pid)){
    finishing.add(cwd);
    const retry=async()=>{
     if(!alive(pid))try{await reconcile();finishing.delete(cwd);return}catch{}
     setTimeout(retry,250).unref()};
    setTimeout(retry,250).unref();continue}}
  await reconcile();
  async function reconcile(){
   if(await owns()){
   const run=(...a)=>execFileSync(git,['-c','core.fsmonitor=','-c','core.hooksPath=/dev/null',...a],{cwd,encoding:'utf8',stdio:['ignore','pipe','pipe']}).trim();
   let log;try{log=run('reflog','-1','--format=%H %gs','HEAD')}catch{if(run('rev-parse','--git-dir')&&await stat(path.join(item.dir,'logs','HEAD')))return}
   const tip=log?.split(' ')[0];
   if(log?.startsWith(tip+' commit (Code '+file.slice(0,-5)+'):')&&run('rev-parse','HEAD')===tip){
    if(await readFile(path.join(tmp,'ready'),'utf8').catch(absent)===tip)await rename(lock,path.join(item.dir,'index'));
    else run('update-ref','HEAD',run('log','-1','--format=%P')||'0'.repeat(tip.length),tip)}
  }
   await cleanup(record,tmp,lock)
  }
 }
}
