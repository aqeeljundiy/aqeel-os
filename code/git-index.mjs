import {writeFile} from 'node:fs/promises';
import path from 'node:path';
// Carry hand staging over the reviewed change, never restore a blob whose
// parent is now obsolete. Git merge-file writes a blob, never a checkout.
export async function carryStage(run,meta,updates,tmp){
 for(const u of updates){
  const {name}=u;
  if(!meta.staged.has(name))continue;
  const fields=meta.changed.get(name)?.split(' ');
  if(!fields)continue; // source of a staged rename
  const [base,stage]=fields.slice(6,8),oid=u.oid;
  const overlap=()=>{throw Error(name+' also has staged changes that overlap. Commit or unstage them in Git first.')};
  if(!stage)overlap();
  const mode=fields[4]!==fields[3]&&u.mode===fields[3]?fields[4]:u.mode;
  if(!mode){if(!/^0+$/.test(stage)&&stage!==base)overlap();continue}
  const merge=async selected=>{
   if(stage===base||stage===oid)return selected;
   if(base===selected)return stage;
   if([base,stage,selected].some(x=>/^0+$/.test(x)))overlap();
   const files=await Promise.all([selected,base,stage].map(async(ref,i)=>{
    const file=path.join(tmp,'part-'+i);
    await writeFile(file,await run(['cat-file','blob',ref],{raw:true}));return file}));
   const input=await run(['merge-file','-p',...files],{raw:true}).catch(overlap);
   return (await run(['hash-object','-w','--stdin'],{input})).trim()};
  const line=async selected=>mode+' '+await merge(selected)+'\t'+name+'\0';
  u.next=await line(oid);
  u.reformat=line
 }}
