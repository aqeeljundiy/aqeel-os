// Company-pack & plugin loader (Phase 1 of open-source core + private company packs).
// Each install may keep private company extensions under <DATA>/packs/<id>/pack.json (outside git, never leaking across
// installs or into open-source main). Manifests are validated strictly, paths are confined inside each pack directory,
// and a broken pack is reported in its own status entry without ever crashing aqeelOS core.
import {readdir,readFile,stat} from 'node:fs/promises';
import path from 'node:path';

const PACK_ID=/^[a-z0-9][a-z0-9_-]{0,48}$/;
const inside=(root,rel)=>{if(!rel||typeof rel!=='string')return null;const r=path.resolve(root),t=path.resolve(r,rel);
 return t===r||t.startsWith(r+path.sep)?t:null};

export function validatePackManifest(raw,dir){
 if(!raw||typeof raw!=='object'||Array.isArray(raw))return {ok:false,error:'pack.json must be a JSON object'};
 const id=String(raw.id||path.basename(dir||'')).trim();
 if(!PACK_ID.test(id))return {ok:false,error:'invalid pack id: '+id};
 const name=String(raw.name||id).trim().slice(0,80);
 const version=String(raw.version||'0.1.0').trim().slice(0,32);
 const enabled=raw.enabled!==false;
 let skillsDir=null;
 if(raw.skillsDir){skillsDir=inside(dir,raw.skillsDir);if(!skillsDir)return {ok:false,error:'skillsDir escapes pack directory'}}
 let routesFile=null;
 if(raw.routes){routesFile=inside(dir,raw.routes);if(!routesFile)return {ok:false,error:'routes escapes pack directory'}}
 const mcpServers=raw.mcpServers&&typeof raw.mcpServers==='object'&&!Array.isArray(raw.mcpServers)?raw.mcpServers:{};
 return {ok:true,pack:{id,name,version,enabled,dir:path.resolve(dir),skillsDir,routesFile,mcpServers,description:String(raw.description||'').trim().slice(0,200)}}}

export function createPackLoader({DATA,log=()=>{}}={}){
 const root=path.join(String(DATA||''),'packs');
 async function list(){
  const entries=await readdir(root,{withFileTypes:true}).catch(()=>[]);
  const out=[];
  for(const e of entries.sort((a,b)=>a.name.localeCompare(b.name))){
   if(!e.isDirectory()||e.name.startsWith('.'))continue;
   const dir=path.join(root,e.name),mf=path.join(dir,'pack.json');
   if(!await stat(mf).then(s=>s.isFile(),()=>false))continue;
   let raw;try{raw=JSON.parse(await readFile(mf,'utf8'))}catch(err){out.push({id:e.name,ok:false,enabled:false,error:'invalid JSON: '+err.message});continue}
   const v=validatePackManifest(raw,dir);
   if(!v.ok){log('packs: skipped '+e.name+': '+v.error);out.push({id:e.name,ok:false,enabled:false,error:v.error});continue}
   out.push({ok:true,...v.pack})}
  return out}
 async function enabled(){return (await list()).filter(p=>p.ok&&p.enabled)}
 async function skillsDirs(){const out=[];for(const p of await enabled())if(p.skillsDir&&await stat(p.skillsDir).then(s=>s.isDirectory(),()=>false))out.push({pack:p.id,dir:p.skillsDir});return out}
 async function mcpServers(){const out={};for(const p of await enabled())for(const [k,v] of Object.entries(p.mcpServers||{}))if(v&&typeof v==='object')out[k]={...v,_pack:p.id};return out}
 return {root,list,enabled,skillsDirs,mcpServers}}
