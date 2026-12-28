// The install's own build of the desktop app (28 Dec 2026: an install with its own name wanted its program under that name too, next to
// an aqeelOS app of another install on the same computer). It is built with code/desktop/build.config.json (name, icon, port) and put in
// DATA/desktop/named: app.json {"id":"example-os","name":"Example OS","windows":"1.0.10"} and windows.exe or mac.dmg.
// Browsers and that app itself get it; the aqeelOS apps people already have keep getting the aqeelOS release, or they would try to
// update themselves into another program.
import path from 'node:path';
import {readFile,stat} from 'node:fs/promises';
const FILE={windows:'windows.exe',mac:'mac.dmg'};
export function createNamedApp({DATA}){const dir=path.join(DATA,'desktop','named');
 // {id,name,windows?,mac?}: only the systems whose installer is there; null without a build of its own
 async function info(){let j;try{j=JSON.parse(await readFile(path.join(dir,'app.json'),'utf8'))}catch{return null}
  if(!/^[a-z][a-z0-9-]{1,40}$/.test(String(j?.id))||j.id.startsWith('aqeelos')||!/^[\p{L}\p{N}][\p{L}\p{N} ._-]{0,22}[\p{L}\p{N}]$/u.test(String(j?.name)))return null;
  const out={id:j.id,name:j.name};for(const os of Object.keys(FILE))if(/^\d+\.\d+\.\d+$/.test(String(j[os]))&&await stat(path.join(dir,FILE[os])).catch(()=>null))out[os]=j[os];
  return out.windows||out.mac?out:null}
 // the build this request is for, or null: ?app=<id> is that app, no Electron in the user agent is a browser
 async function forRequest(req,url){const a=url.searchParams.get('app'),i=await info();if(!i)return null;return (a?a===i.id:!/\bElectron\//.test(String(req.headers['user-agent']||'')))?i:null}
 // what the page needs (app/v3/brand.js): its link name and the systems it exists for
 async function page(){const i=await info();return i?{id:i.id,os:Object.keys(FILE).filter(o=>i[o])}:null}
 const file=os=>path.join(dir,FILE[os]);
 const title=(i,os)=>(i.name+(os==='mac'?'.dmg':' Setup.exe')).replace(/[^\x20-\x7e]|"/g,'_');
 return {info,forRequest,page,file,title}}
// is version a newer than b? (which installer an install hands out)
export const newerApp=(a,b)=>{if(!a)return false;if(!b)return true;const x=String(a).split('.').map(Number),y=String(b).split('.').map(Number);for(let i=0;i<3;i++){if((x[i]||0)!==(y[i]||0))return (x[i]||0)>(y[i]||0)}return false};
