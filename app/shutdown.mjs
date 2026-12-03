// Coordinated graceful shutdown, fatal uncaughtException handling, and bounded tail log reader (audit 2 Dec 2026).
import {openSync,fstatSync,readSync,closeSync} from 'node:fs';

export function tailSync(file,maxBytes=3e6){
 let fd;
 try{
  fd=openSync(file,'r');
  const size=fstatSync(fd).size;
  const len=Math.min(size,maxBytes);
  if(len<=0)return '';
  const buf=Buffer.allocUnsafe(len);
  const n=readSync(fd,buf,0,len,Math.max(0,size-len));
  return buf.subarray(0,n).toString('utf8');
 }catch{return ''}
 finally{if(fd!==undefined)try{closeSync(fd)}catch{}}
}

export function installShutdown({server,resume,flushStores,onStop,graceMs=8000}={}){
 let stopping=false;
 const finish=(code,why)=>{
  if(stopping)return;
  stopping=true;
  try{resume?.planned?.(why)}catch{}
  try{onStop?.()}catch{}
  try{server?.close?.()}catch{}
  const hard=setTimeout(()=>process.exit(code),graceMs+2000);
  hard.unref?.();
  Promise.race([Promise.resolve().then(()=>flushStores?.()),new Promise(r=>setTimeout(r,graceMs))])
   .catch(()=>{})
   .finally(()=>process.exit(code));
 };
 for(const sig of ['SIGTERM','SIGHUP','SIGINT'])process.on(sig,()=>finish(0,'restart'));
 process.on('unhandledRejection',e=>console.error('unhandled:',e?.stack||e));
 process.on('uncaughtException',e=>{console.error('uncaught:',e?.stack||e);finish(1,'crash')});
 return finish;
}
