// Safe file writes inside agent-owned folders: never follow a symlink in any path segment or the target file (P0-2).
import {lstat,mkdir,open} from 'node:fs/promises';
import {constants as fsConst} from 'node:fs';
import path from 'node:path';

const segs=rel=>{const s=String(rel||'');if(!s||s.includes('\0')||path.isAbsolute(s))throw new Error('invalid relative path');
 const parts=s.split(/[\\/]+/).filter(Boolean);if(parts.some(p=>p==='.'||p==='..'))throw new Error('invalid relative path');return parts};

export async function ensureDirNoFollow(rootDir,relDir='',mode){
 const root=path.resolve(String(rootDir||''));
 const rs=await lstat(root).catch(e=>e.code==='ENOENT'?null:Promise.reject(e));
 if(rs?.isSymbolicLink())throw new Error('symlink not allowed');
 if(!rs)await mkdir(root,{recursive:true});
 else if(!rs.isDirectory())throw new Error('not a directory');
 const s=String(relDir||'');if(!s||s==='.')return root;
 let cur=root;
 for(const seg of segs(s)){cur=path.join(cur,seg);
  let st=await lstat(cur).catch(e=>e.code==='ENOENT'?null:Promise.reject(e));
  if(!st){try{await mkdir(cur,mode!=null?{mode}:undefined)}catch(e){if(e.code!=='EEXIST')throw e}
   st=await lstat(cur)}
  if(st.isSymbolicLink())throw new Error('symlink not allowed');
  if(!st.isDirectory())throw new Error('not a directory')}
 return cur}

export async function writeNoFollow(rootDir,relPath,data,opts={}){
 const parts=segs(relPath);if(!parts.length)throw new Error('invalid relative path');
 const name=parts.pop(),dir=await ensureDirNoFollow(rootDir,parts.join('/'),opts.dirMode);
 const full=path.join(dir,name);
 const st=await lstat(full).catch(e=>e.code==='ENOENT'?null:Promise.reject(e));
 if(st?.isSymbolicLink())throw new Error('symlink not allowed');
 if(st?.isDirectory())throw new Error('is a directory');
 const flags=fsConst.O_WRONLY|fsConst.O_CREAT|fsConst.O_TRUNC|(fsConst.O_NOFOLLOW||0);
 let fh;
 try{fh=await open(full,flags,opts.mode??0o666)}catch(e){if(e.code==='ELOOP')throw new Error('symlink not allowed');throw e}
 try{await fh.writeFile(data);if(opts.mode!=null&&process.platform!=='win32')await fh.chmod(opts.mode).catch(()=>{})}finally{await fh.close()}}
