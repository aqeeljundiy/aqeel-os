// A plain zip (stored, no compression) of a folder, for Download as zip. Skips dependencies, git history and hidden files.
import {isUtf8} from 'node:buffer';
import {mask} from './redact.mjs';
import {revision,hardLinks,privateFile,legacySkip,filePolicy} from './workspace.mjs';
import {lstat,open,realpath,constants} from 'node:fs/promises';
import path from 'node:path';
const CRC=(()=>{const t=new Uint32Array(256);for(let n=0;n<256;n++){let c=n;for(let k=0;k<8;k++)c=c&1?0xEDB88320^(c>>>1):c>>>1;t[n]=c>>>0}return b=>{let c=0xFFFFFFFF;for(const x of b)c=t[(c^x)&255]^(c>>>8);return (c^0xFFFFFFFF)>>>0}})();
// Index ordinary paths first so an alias cannot bypass ignore rules at its
// destination. Resolve links against this inventory, never walk through one.
async function archive(dir,leftOut,review){
 const root=await realpath(dir),visible=filePolicy(root),entries=new Map(),children=new Map(),files=[];
 const omit=(kind,name)=>{
  if(review)(review.leftOut[kind]??=[]).push(name);
  const sample=leftOut[kind]??=[];if(sample.length<5)sample.push(name.slice(0,80).toWellFormed())};
 async function scan(base){
  const names=[];children.set(base,names);
  const list=await visible.entries(path.join(root,base),base?base+'/':'',n=>omit('unreadable',n));
  for(const e of list.sort((a,b)=>a.name.localeCompare(b.name))){
   const name=base?base+'/'+e.name:e.name;
   if(!e.isDirectory()&&privateFile(name)){omit('private',name);continue}
   if(legacySkip(e.name))continue;
   if(/[\\:\x00-\x1f]/.test(name)){omit('ignored',name);continue}
   entries.set(name,e);names.push(name);if(e.isDirectory()&&await visible(name))await scan(name)}}
 await scan('');await visible.batch([...entries.keys()]);
 const contained=hardLinks(root,async()=>{
  const names=[];for(const [name,e] of entries)if(e.isFile()&&await visible(name))names.push(name);
  return names});
 let bytes=0;
 async function add(name,alias,parents){
  if(!await visible(name)){omit('ignored',alias);return}
  const source=path.join(root,name),target=await realpath(source).catch(()=>null);
  const key=target&&path.relative(root,target).split(path.sep).join('/'),e=entries.get(key);
  if(!e||parents.has(key)||!await visible(key)){omit('links',alias);return}
  if(e.isDirectory()){
   const next=new Set(parents).add(key);
   for(const sub of children.get(key))await add(sub,alias+sub.slice(key.length),next);
   return}
  if(!e.isFile()){omit('links',alias);return}
  const handle=await open(target,constants.O_RDONLY|(constants.O_NOFOLLOW||0)|(constants.O_NONBLOCK||0));
  try{
   const s=await handle.stat({bigint:true}),safe=s.isFile()&&await contained(s),now=await lstat(target,{bigint:true});
   if(!safe||s.ino!==now.ino||s.dev!==now.dev||s.ctimeNs!==now.ctimeNs||await realpath(source)!==target){omit('links',alias);return}
   if(s.size>400e6-bytes||files.length>=65535)throw Error('This folder is too large. Download it in parts from Files.');
   const data=await handle.readFile();bytes+=data.length;files.push([alias,data])
  }finally{await handle.close()}}
 for(const name of children.get(''))await add(name,name,new Set());
 for(const [name,data] of files){
  if(data.length>2e6||data.includes(0)||!isUtf8(data))continue;
  const text=data.toString().replace(/\b(?:pk_(?:test|live)_|AIza)[\w-]+/g,'pk');
  if(mask(text,{review:true,file:name}).hidden){
   if(review)review.keys.push([name,revision(data)]);else omit('notice',name)}}
 if(review){
  const sent=new Map(files),previous=new Set(review.previous),omitted=new Set(Object.values(review.leftOut).flat());
  review.delivered=[...sent.keys()];review.removed=[];
  for(const name of previous)if(!sent.has(name)&&await stillPresent(root,name))review.removed.push(name);
  review.missing=missingAssets(sent,previous,omitted)}
 return files}
// A directory may have been excluded as a whole. Check just the old path,
// without walking excluded subtrees or following links out of the project.
async function stillPresent(root,name){
 let file=root;
 try{for(const part of name.split('/')){
  file=path.join(file,part);const entry=await lstat(file);
  if(!entry.isDirectory())return entry.isSymbolicLink()||file===path.join(root,name)}
  return false
 }catch(e){return e.code!=='ENOENT'&&e.code!=='ENOTDIR'}}
// A server route is not an absent asset. Check direct local references.
function missingAssets(sent,previous,omitted){
 const html=sent.get('index.html')?.toString()||'',missing=new Set();
 for(const [,attr,a,b,c] of html.matchAll(/\s(src|href|poster|srcset)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/gi)){
  const raw=a??b??c;
  for(const ref of attr.toLowerCase()==='srcset'?raw.split(',').map(s=>s.trim().split(/\s/)[0]):[raw]){
   if(!ref||/^(?:[a-z][a-z0-9+.-]*:|\/\/|#)/i.test(ref.trim()))continue;
   let name;try{name=decodeURIComponent(new URL(ref,'https://site.invalid/').pathname.slice(1))}catch{continue}
   if(sent.has(name))continue;
   const parts=name.split('/');
   if(previous.has(name)||parts.some((p,i)=>p&&legacySkip(p)||omitted.has(parts.slice(0,i+1).join('/'))))missing.add(name)}}
 return [...missing]}
export async function zipFolder(dir,prefix,leftOut={},review){
 if(prefix&&(['.','..'].includes(prefix)||/[\\/:]/.test(prefix)))throw Error('Choose a simple folder name.');
 Object.assign(leftOut,{links:[],ignored:[],private:[]});
 if(review)Object.assign(review,{leftOut:{links:[],ignored:[],private:[],unreadable:[]},keys:[]});
 const files=await archive(dir,leftOut,review);
 const parts=[],central=[];let off=0;
 for(const [n,data] of files){const nb=Buffer.from((prefix?prefix+'/':'')+n);const crc=CRC(data);const lh=Buffer.alloc(30);lh.writeUInt32LE(0x04034b50,0);lh.writeUInt16LE(20,4);lh.writeUInt16LE(0x0800,6);lh.writeUInt32LE(crc,14);lh.writeUInt32LE(data.length,18);lh.writeUInt32LE(data.length,22);lh.writeUInt16LE(nb.length,26);
  parts.push(lh,nb,data);const ch=Buffer.alloc(46);ch.writeUInt32LE(0x02014b50,0);ch.writeUInt16LE(20,4);ch.writeUInt16LE(20,6);ch.writeUInt16LE(0x0800,8);ch.writeUInt32LE(crc,16);ch.writeUInt32LE(data.length,20);ch.writeUInt32LE(data.length,24);ch.writeUInt16LE(nb.length,28);ch.writeUInt32LE(off,42);central.push(ch,nb);off+=30+nb.length+data.length}
 const cd=Buffer.concat(central);const end=Buffer.alloc(22);end.writeUInt32LE(0x06054b50,0);end.writeUInt16LE(files.length,8);end.writeUInt16LE(files.length,10);end.writeUInt32LE(cd.length,12);end.writeUInt32LE(off,16);return Buffer.concat([...parts,cd,end])}
