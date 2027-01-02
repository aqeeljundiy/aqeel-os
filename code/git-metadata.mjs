import path from 'node:path';
import {destination} from './git-review.mjs';
import {locate,tool} from './github.mjs';

// Use the same Git destination for status and publication. A folder on this
// computer is useful in a push review, but never belongs in published metadata.
export function gitMetadata(raw){
 const value=String(raw||'').trim();
 if(value&&!path.isAbsolute(value)&&!/[\r\n]/.test(value)){
  try{
   const {label,github}=destination(value);
   return {remote:label,github:github||null,repo:github?'https://github.com/'+github:label.replace(/\.git$/,'')};
  }catch{/* No unambiguous public address. */}
 }
 return {remote:null,github:null,repo:''};
}
export async function publicationRepo(folder,findExecutable){
 if(process.env.CBA_ONLINE)return '';
 const git=await locate('git',findExecutable).catch(()=>null);
 if(!git)return '';
 const r=await tool(git,['remote','get-url','origin'],{cwd:folder,timeout:10000}).catch(()=>null);
 return r?.code===0?gitMetadata(r.stdout).repo:'';
}
