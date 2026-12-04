// Safe file writes inside agent-owned folders: never follow a symlink in any path segment or the target file (P0-2).
// Audit triage row 8 (4 Dec 2026): checking each folder with lstat and then opening by path left a moment in which the agent
// (who owns those folders) could swap a folder for a link to one of the owner's, and the write landed there. On Linux each folder
// is now opened (O_DIRECTORY|O_NOFOLLOW) and the next name is looked up inside that open folder (/proc/self/fd/<n>/<name>), so
// what was checked is what is written into. The target is opened without truncating, non-blocking (a FIFO planted there no longer
// hangs the app), and refused unless it is a plain file with one name (a hard link to another file is not overwritten).
import {lstat,mkdir,open} from 'node:fs/promises';
import {constants as fsConst,existsSync} from 'node:fs';
import path from 'node:path';

const C=fsConst,NOFOLLOW=C.O_NOFOLLOW||0,NONBLOCK=C.O_NONBLOCK||0,DIRF=C.O_RDONLY|(C.O_DIRECTORY||0)|NOFOLLOW;
const AT=process.platform==='linux'&&existsSync('/proc/self/fd');
const segs=rel=>{const s=String(rel||'');if(!s||s.includes('\0')||path.isAbsolute(s))throw new Error('invalid relative path');
 const parts=s.split(/[\\/]+/).filter(Boolean);if(parts.some(p=>p==='.'||p==='..'))throw new Error('invalid relative path');return parts};
const plain=e=>e.code==='ELOOP'?new Error('symlink not allowed'):e.code==='ENOTDIR'?new Error('not a directory'):e.code==='EISDIR'?new Error('is a directory'):e;
const inDir=(fh,name)=>'/proc/self/fd/'+fh.fd+'/'+name;
// a folder opened with O_DIRECTORY|O_NOFOLLOW that is a link fails as ENOTDIR on Linux (not ELOOP): say which it was
const dirErr=async(p,e)=>{if(e.code==='ENOTDIR'&&(await lstat(p).catch(()=>null))?.isSymbolicLink())return new Error('symlink not allowed');return plain(e)};

// the open handle of root/relDir (Linux), every step inside the folder opened before it
async function openDirs(root,parts,mode){let fh;
 try{fh=await open(root,DIRF)}catch(e){if(e.code!=='ENOENT')throw await dirErr(root,e);await mkdir(root,{recursive:true});fh=await open(root,DIRF).catch(async e=>{throw await dirErr(root,e)})}
 try{for(const seg of parts){const p=inDir(fh,seg);let nx;
   try{nx=await open(p,DIRF)}catch(e){if(e.code!=='ENOENT')throw await dirErr(p,e);try{await mkdir(p,mode!=null?{mode}:undefined)}catch(e2){if(e2.code!=='EEXIST')throw e2}nx=await open(p,DIRF).catch(async e=>{throw await dirErr(p,e)})}
   await fh.close();fh=nx}
  return fh}catch(e){await fh.close().catch(()=>{});throw e}}

export async function ensureDirNoFollow(rootDir,relDir='',mode){
 const root=path.resolve(String(rootDir||'')),s=String(relDir||''),parts=!s||s==='.'?[]:segs(s);
 if(AT){const fh=await openDirs(root,parts,mode);await fh.close();return path.join(root,...parts)}
 const rs=await lstat(root).catch(e=>e.code==='ENOENT'?null:Promise.reject(e));
 if(rs?.isSymbolicLink())throw new Error('symlink not allowed');
 if(!rs)await mkdir(root,{recursive:true});
 else if(!rs.isDirectory())throw new Error('not a directory');
 let cur=root;
 for(const seg of parts){cur=path.join(cur,seg);
  let st=await lstat(cur).catch(e=>e.code==='ENOENT'?null:Promise.reject(e));
  if(!st){try{await mkdir(cur,mode!=null?{mode}:undefined)}catch(e){if(e.code!=='EEXIST')throw e}
   st=await lstat(cur)}
  if(st.isSymbolicLink())throw new Error('symlink not allowed');
  if(!st.isDirectory())throw new Error('not a directory')}
 return cur}

export async function writeNoFollow(rootDir,relPath,data,opts={}){
 const parts=segs(relPath);if(!parts.length)throw new Error('invalid relative path');
 const name=parts.pop(),flags=C.O_WRONLY|C.O_CREAT|NOFOLLOW|NONBLOCK;let fh;
 if(AT){const dir=await openDirs(path.resolve(String(rootDir||'')),parts,opts.dirMode);
  try{fh=await open(inDir(dir,name),flags,opts.mode??0o666)}catch(e){throw plain(e)}finally{await dir.close().catch(()=>{})}}
 else{const full=path.join(await ensureDirNoFollow(rootDir,parts.join('/'),opts.dirMode),name);
  const st=await lstat(full).catch(e=>e.code==='ENOENT'?null:Promise.reject(e));
  if(st?.isSymbolicLink())throw new Error('symlink not allowed');
  if(st?.isDirectory())throw new Error('is a directory');
  try{fh=await open(full,flags,opts.mode??0o666)}catch(e){throw plain(e)}}
 try{const st=await fh.stat();if(!st.isFile())throw new Error('not a plain file');if(st.nlink>1)throw new Error('hard link not allowed');
  await fh.truncate(0);await fh.writeFile(data);if(opts.mode!=null&&process.platform!=='win32')await fh.chmod(opts.mode).catch(()=>{})}finally{await fh.close()}}
