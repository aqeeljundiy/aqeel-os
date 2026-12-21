// Static asset serving with deterministic build hash, zero-read 304 ETag checks,
// immutable caching for versioned ?v= assets, and bounded brotli/gzip compression.
import {stat,readFile} from 'node:fs/promises';
import {readdirSync,readFileSync,statSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {brotliCompressSync,gzipSync,constants as zc} from 'node:zlib';
import path from 'node:path';

const COMP_EXT=new Set(['.js','.css','.html','.svg','.json','.webmanifest']);
const IMMUT_EXT=new Set(['.js','.css','.woff2','.svg','.png']);

// Deterministic 12-hex build hash over app/* and app/vendor/admin-kit/* so server
// restarts without code changes keep ?v= URLs stable and browser caches warm.
export function computeBuildHash(rootDir){
 try{
  const h=createHash('sha256'),dirs=[path.join(rootDir,'app'),path.join(rootDir,'app','vendor','admin-kit'),path.join(rootDir,'app','v3'),path.join(rootDir,'app','v3','pages')];
  let n=0;
  for(const d of dirs){
   let entries;try{entries=readdirSync(d).sort()}catch{continue}
   for(const f of entries){
    if(!/\.(js|css|html|json)$/i.test(f))continue;
    const p=path.join(d,f);
    try{if(!statSync(p).isFile())continue;h.update(path.relative(rootDir,p)+'\0');h.update(readFileSync(p));n++}catch{}
   }
  }
  return n?h.digest('hex').slice(0,12):String(Date.now());
 }catch{return String(Date.now())}
}

function pickEncoding(req){
 const ae=String(req?.headers?.['accept-encoding']||'');
 if(/\bbr\b/i.test(ae))return 'br';
 if(/\bgzip\b/i.test(ae))return 'gzip';
 return '';
}

export function createStaticServe({root,types,security,legalFill,ownerContact,send,maxCache=150}){
 const cache=new Map();   // key: file|etag|enc → Buffer
 const putCache=(k,v)=>{cache.delete(k);cache.set(k,v);if(cache.size>maxCache)cache.delete(cache.keys().next().value)};

 return async function serveFile(res,rel,o={}){
  // a build-stamped v3 address (v2-page.mjs v3Page, 21 Dec 2026): app/v3/_b/<build>/x is app/v3/x, cached for good
  const vb=/^app\/v3\/_b\/[0-9a-z]{6,40}\/(.+)$/.exec(rel);if(vb){rel='app/v3/'+vb[1];o={...o,versioned:true}}
  const file=path.resolve(root,rel);
  const ext=path.extname(file).toLowerCase();
  if(!file.startsWith(root+path.sep)||/\.(mjs|env|md)$|[\\/]\./i.test(rel)||/\.(mjs|env|md)$|[\\/]\./i.test(path.relative(root,file))||!Object.hasOwn(types,ext))return send(res,404,'Not found');
  try{
   const st=await stat(file);if(!st.isFile())throw 0;
   const req=res.req;
   const isHtml=ext==='.html',isDynHtml=isHtml&&rel.startsWith('assets/');
   const etag=isHtml?'"h'+Date.now().toString(36)+'"':'"'+st.size.toString(36)+'-'+Math.round(st.mtimeMs).toString(36)+'"';
   const rawUrl=String(req?.url||'');
   const hasV=o.versioned===true||/[?&]v=[^&#]+/.test(rawUrl);
   const cc=hasV&&IMMUT_EXT.has(ext)?'public, max-age=31536000, immutable'
    :ext==='.png'&&rel.startsWith('assets/emoji/')?'public, max-age=604800'
    :ext==='.woff2'||ext==='.svg'||ext==='.png'?'public, max-age=86400':'no-cache';
   // Check ETag BEFORE reading file from disk (zero-disk-read 304)
   if(!isHtml&&req?.headers?.['if-none-match']===etag){
    res.writeHead(304,{etag,'cache-control':cc,...(COMP_EXT.has(ext)?{vary:'Accept-Encoding'}:{})});
    return res.end();
   }
   let body=await readFile(file);
   if(isDynHtml){
    const contact=typeof ownerContact==='function'?ownerContact():String(ownerContact||'');
    body=Buffer.from(legalFill(body.toString('utf8').replaceAll('{{OWNER_CONTACT}}',contact.replace(/[<>&"]/g,c=>'&#'+c.charCodeAt(0)+';'))));
   }
   const hdr={'content-type':types[ext]||'application/octet-stream','cache-control':cc,etag,...security};
   if(COMP_EXT.has(ext)){
    hdr.vary='Accept-Encoding';
    const enc=body.length>1024?pickEncoding(req):'';
    if(enc){
     const ck=!isDynHtml?file+'|'+etag+'|'+enc:'';
     let out=ck?cache.get(ck):null;
     if(!out){
      out=enc==='br'?brotliCompressSync(body,{params:{[zc.BROTLI_PARAM_QUALITY]:4}}):gzipSync(body,{level:6});
      if(ck)putCache(ck,out);
     }
     body=out;hdr['content-encoding']=enc;
    }
   }
   res.writeHead(200,hdr);
   res.end(req?.method==='HEAD'?undefined:body);
  }catch{send(res,404,'Not found')}
 };
}
