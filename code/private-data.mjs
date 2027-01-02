import path from 'node:path';
import {chmod,lstat,mkdir,open,readFile,readdir,rename,unlink} from 'node:fs/promises';
import {constants} from 'node:fs';
import {randomUUID} from 'node:crypto';

const posix=process.platform!=='win32';
const entries=dir=>readdir(dir,{withFileTypes:true}).catch(e=>{if(e.code==='ENOENT')return [];throw e});
const info=file=>lstat(file).catch(e=>{if(e.code!=='ENOENT')return null;throw e});
export async function privateDir(dir){
 await mkdir(dir,{recursive:true,mode:0o700});
 const s=await lstat(dir);
 if(!s.isDirectory())throw Error('Expected a private data folder.');
 if(posix&&(s.mode&0o777)!==0o700)await chmod(dir,0o700);
}
export async function privateWrite(file,data,{flag}={}){
 await privateDir(path.dirname(file));
 const f=await open(file,constants.O_WRONLY|constants.O_CREAT|(constants.O_NOFOLLOW||0)|(flag==='wx'?constants.O_EXCL:0),0o600);
 try{
  const s=await f.stat();if(!s.isFile()||s.nlink!==1)throw Error('Expected a private data file.');
  if(posix&&(s.mode&0o777)!==0o600)await f.chmod(0o600);
  await f.truncate(0);await f.writeFile(data);
 }finally{await f.close()}
}
// Restrict traversal to the helper's own stores. Never walk projects, external
// folders, comparison checkouts, links or a CLI's installed tools.
const stores=new Set(['acts','accounts','accounts-claude','comments','design-systems','memory','shares','uploads','draft-uploads','skills','deleted-skills']);
export async function tightenPrivateData(dir,top=true){
 await privateDir(dir);
 if(!posix)return;
 for(const e of await entries(dir)){
  const file=path.join(dir,e.name);
  if(e.isDirectory()&&(!top||stores.has(e.name))){
   if(/^(accounts|accounts-claude)$/.test(path.basename(path.dirname(dir))))continue;
   await tightenPrivateData(file,false);
  }else if(e.isFile()){
   const s=await info(file);
   if(s?.isFile()&&s.nlink===1&&(s.mode&0o777)!==0o600&&!(s.mode&0o111))await chmod(file,0o600);
  }
 }
}
const upload=/^[0-9a-f-]{36}\.[a-z0-9]{1,10}$/;
const id=/^[0-9a-f-]{36}$/;
// Each browser gives only an opaque key and attachment ids. No draft words,
// file names, account information or local storage keys are copied here.
export async function draftUploads(dir,owner,ids){
 if(typeof owner!=='string'||!id.test(owner)||!Array.isArray(ids)||ids.length>10000||ids.some(x=>typeof x!=='string'||!upload.test(x)))throw Error('Invalid draft attachments.');
 const file=path.join(dir,'draft-uploads',owner+'.json'),tmp=file+'.'+randomUUID()+'.tmp';
 if(!ids.length){await unlink(file).catch(e=>{if(e.code!=='ENOENT')throw e});return}
 await privateWrite(tmp,JSON.stringify([...new Set(ids)]),{flag:'wx'});await rename(tmp,file);
}
export async function expireUploads(dir,state,now=Date.now()){
 const folder=path.join(dir,'uploads'),drafts=path.join(dir,'draft-uploads'),keep=new Set();
 if(!(await info(folder))?.isDirectory())return;
 const refs=await info(drafts);if(refs&&!refs.isDirectory())return;
 for(const e of await entries(drafts)){
  if(!e.name.endsWith('.json'))continue;
  if(!e.isFile())return;
  const ids=JSON.parse(await readFile(path.join(drafts,e.name),'utf8'));
  if(!Array.isArray(ids))return;
  for(const x of ids)keep.add(x);
 }
 const visit=o=>{if(!o||typeof o!=='object')return;
  if(Array.isArray(o.attachments))for(const a of o.attachments)keep.add(a?.id);
  for(const x of Object.values(o))if(x&&typeof x==='object')visit(x)};
 for(const p of state.projects)for(const c of p.chats)visit(c);
 for(const e of await entries(folder)){
  if(!e.isFile()||!upload.test(e.name)||keep.has(e.name))continue;
  const file=path.join(folder,e.name),s=await info(file);
  if(s?.isFile()&&s.nlink===1&&s.mtimeMs<now-30*86400000)await unlink(file);
 }
}
