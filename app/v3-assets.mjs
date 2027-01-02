// A folder swap precedes the restart. Keep serving the bytes we stamped, even while a different app/ is on
// disk. Never answer an old build with today's file (an immutable response would keep the mistake for a year).
import {readdirSync,readFileSync,existsSync} from 'node:fs';
import {join,extname} from 'node:path';
import {createHash} from 'node:crypto';
import {brotliCompress,gzip,constants as zc} from 'node:zlib';
import {promisify} from 'node:util';
import {computeBuildHash,createStaticServe} from './static-serve.mjs';

const br=promisify(brotliCompress),gz=promisify(gzip);
const prefix='app/v3/_b/',immutable='public, max-age=31536000, immutable';
// A page kept from an older build still asks for its app.js. Nothing of that build is left, and a page from before the check
// in boot.js would stay blank. Answer with what reloads it once, then says so. The fetch replaces a copy of this answer in
// the browser's cache, in case that build comes back. Every other old name stays 410.
const gone=Buffer.from(`await fetch(import.meta.url,{cache:'reload'}).catch(()=>{});
if(window.aqLost)aqLost();else{
 let again=true;try{again=Date.now()-sessionStorage.getItem('aq3-again')<60000;if(!again)sessionStorage.setItem('aq3-again',Date.now())}catch{}
 if(!again)location.reload();else{
  const box=document.createElement('div'),b=document.createElement('button');
  box.setAttribute('role','alert');box.style.cssText='position:fixed;inset:0;z-index:200;display:grid;place-content:center;justify-items:center;gap:16px;padding:24px;text-align:center;font:14px/1.45 system-ui,sans-serif;color:#0b1633;background:#fdfdfd';
  b.style.cssText='height:40px;padding:0 20px;border:0;border-radius:8px;font:inherit;color:#fff;background:#0158cb';b.type='button';b.textContent='Reload';b.onclick=()=>location.reload();
  box.append(document.title+' was updated. Reload to open it.',b);document.body.append(box)}}
`);
function release(root,legacy=false){
 const files=new Map(),base=computeBuildHash(root),hash=createHash('sha256').update(base);
 // Walk only public assets. No HTML, symlinks, dotfiles, data folders or server sources.
 function walk(dir,sub=''){
  for(const entry of readdirSync(dir,{withFileTypes:true}).sort((a,b)=>a.name<b.name?-1:a.name>b.name?1:0)){
   const name=entry.name,file=join(dir,name),key=sub+name;
   if(entry.isDirectory()&&/^[\w-]+$/.test(name))walk(file,key+'/');
   if(!entry.isFile()||!/^[-\w.]+\.(?:js|css|woff2)$/.test(name)||name.startsWith('.'))continue;
   let body=readFileSync(file);
   // The plain CSS also works in the unbuilt source tree. In the stamped copy, keep its font in this release too.
   if(!legacy&&key==='aqeelos.css')body=Buffer.from(body.toString().replaceAll('/app/v3/inter.woff2','./inter.woff2'));
   hash.update(key+'\0'+body.length+'\0').update(body);
   files.set(key,{body,ext:extname(key)});
  }
 }
 walk(join(root,'app','v3'));
 return {id:legacy?base:hash.digest('hex').slice(0,12),files};
}

export function createWebAssets(options){
 const {root,send,security,types}=options,plain=createStaticServe(options),current=release(root);
 const builds=new Map([[current.id,current.files]]),prev=join(root,'.prev');
 // box-live.sh keeps one release for undo. An open tab may still need a lazy import from it. Installer
 // installs need no such folder. Also recognise the last release from before fonts were part of the stamp.
 if(existsSync(join(prev,'app','v3')))try{
  const old=release(prev,!existsSync(join(prev,'app','v3-assets.mjs')));
  if(old.id!==current.id)builds.set(old.id,old.files);
 }catch(e){console.warn('Previous UI files unavailable:',e.message)}
 async function serveFile(res,rel){
  if(!rel.startsWith(prefix))return plain(res,rel);
  const path=rel.slice(prefix.length),cut=path.indexOf('/'),id=path.slice(0,cut),files=builds.get(id);
  if(!files&&/^[0-9a-f]{12}\/app\.js$/.test(path)){
   res.writeHead(200,{'cache-control':'no-store','content-type':types['.js'],...security,'content-length':gone.length});
   return res.end(res.req.method==='HEAD'?undefined:gone)}
  if(cut<0||!files)return send(res,410,'The app was updated. Reload to continue.',{'cache-control':'no-store'});
  const key=path.slice(cut+1),f=files.get(key);
  if(!f)return send(res,404,'Not found',{'cache-control':'no-store'});
  const req=res.req,ae=req.headers['accept-encoding']||'';
  const enc=f.ext==='.woff2'||f.body.length<=1024?'':/\bbr\b/i.test(ae)?'br':/\bgzip\b/i.test(ae)?'gzip':'';
  const etag='"'+id+'-'+key+'-'+enc+'"',headers={'cache-control':immutable,'content-type':types[f.ext],vary:'Accept-Encoding',etag,...security};
  if(req.headers['if-none-match']===etag){res.writeHead(304,headers);return res.end()}
  let body=f.body;
  if(enc){
   headers['content-encoding']=enc;
   // One job per variant, off the event loop. A first visit asks for dozens of these together.
   const job=f[enc]||=(enc==='br'?br(body,{params:{[zc.BROTLI_PARAM_QUALITY]:4}}):gz(body,{level:6}));
   try{body=await job}catch(err){if(f[enc]===job)delete f[enc];throw err}
  }
  res.writeHead(200,{...headers,'content-length':body.length});
  return res.end(req.method==='HEAD'?undefined:body);
 }
 return {serveFile,BUILD:current.id};
}
