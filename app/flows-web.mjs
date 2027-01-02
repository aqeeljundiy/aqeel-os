// Resolve the whole answer before connecting. The socket uses only the checked IP, with the original
// host for TLS and HTTP. No pooled sockets, automatic redirects or second DNS lookup (2 Jan 2027).
import {BlockList,isIP} from 'node:net';
import {lookup as resolve} from 'node:dns/promises';
import http from 'node:http';
import https from 'node:https';
import {neverLeft} from './send-once.mjs';

const deny=new BlockList(),global6=new BlockList();
for(const r of '0/8 10/8 100.64/10 127/8 169.254/16 172.16/12 192.0.0/24 192.0.2/24 192.88.99/24 192.168/16 198.18/15 198.51.100/24 224/3'.split(' ')){const [ip,n]=r.split('/');deny.addSubnet([...ip.split('.'),0,0,0].slice(0,4).join('.'),+n)}
global6.addSubnet('2000::',3,'ipv6');
for(const [ip,n] of [['2001::',23],['2001:db8::',32],['2002::',16],['3fff::',20]])deny.addSubnet(ip,n,'ipv6');
const outside=ip=>typeof ip==='string'&&!ip.includes('%')&&(isIP(ip)===4?!deny.check(ip):isIP(ip)===6&&global6.check(ip,'ipv6')&&!deny.check(ip,'ipv6'));
const lookupAll=async host=>(await resolve(host,{all:true})).map(x=>x.address);
function pinned({url,address,method,headers,body,timeout,maxBytes}){
 return new Promise((yes,no)=>{
  const transport=url.startsWith('https:')?https:http;
  const req=transport.request(url,{method,headers,agent:false,autoSelectFamily:false,lookup:(_,o,cb)=>cb(null,address,isIP(address)),signal:AbortSignal.timeout(timeout)},res=>{
   const chunks=[];let size=0;
   res.on('error',no);
   res.on('data',chunk=>{size+=chunk.length;if(size>maxBytes)res.destroy(Error('Too large'));else chunks.push(chunk)});
   res.on('end',()=>yes({status:res.statusCode,headers:res.headers,body:Buffer.concat(chunks).toString()}))});
  req.on('error',no);req.end(body)})}
const fail=(text,flags={})=>({status:400,json:{ok:false,isError:true,text,error:text,...flags}});
const answer=(status,body)=>{const structured={ok:status>=200&&status<300,status,body};return {status:200,json:{ok:true,isError:false,text:JSON.stringify(structured),structured}}};
const bad=()=>fail('Use a public http or https address.');
const maxBytes=2e6;
function parse(raw){
 if(typeof raw!=='string'||!/^https?:\/\//i.test(raw)||/[\x00-\x20\\]/.test(raw))return null;
 try{const url=new URL(raw);if(url.username||url.password||raw.split('/')[2].includes('@'))return null;
  const host=url.hostname.replace(/^\[|\]$|\.$/g,'');
  if(!isIP(host)&&(!host.includes('.')||/(^|\.)(local|internal|localhost|localdomain|lan|home|arpa|onion)$/i.test(host)))return null;
  return {url,host}}catch{return null}}
function deadline(p,ms){
 let timer;return Promise.race([p,new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('Timeout')),ms)})]).finally(()=>clearTimeout(timer))}
export function createFlowWeb({lookup=lookupAll,request=pinned,keyOf=async()=>null,now=Date.now}={}){
 return async function call(agent,{tool,arguments:a={},timeout=60,dry=false}){
  if(!['get','post'].includes(tool)||!a||typeof a!=='object')return fail('Use get or post for a web address.');
  const post=tool==='post',method=post?'POST':'GET',end=now()+Math.min(60000,Math.max(1,Math.floor(Number(timeout)*1000)||60000));
  if(Object.keys(a).some(k=>!['headers','key','url',...(post?['json','form']:[])].includes(k)))return fail('Check the arguments for this web request.');
  const headers={};let body,secret='',url=a.url;
  for(const [k,v] of Object.entries(a.headers||{}))if(/^(accept|accept-language|content-type|user-agent|x-request-id|idempotency-key)$/i.test(k)&&typeof v==='string'&&!/[\r\n]/.test(v))headers[k.toLowerCase()]=v;
  if(post){
   if(a.json!==undefined&&a.form!==undefined)return fail('Choose JSON or a form.');
   if(a.form!==undefined){body=new URLSearchParams(a.form).toString();headers['content-type']='application/x-www-form-urlencoded'}
   else if(a.json!==undefined){body=JSON.stringify(a.json);headers['content-type']='application/json'}
   if(Buffer.byteLength(body||'')>maxBytes)return fail('The web request is too large.')}
  if(a.key!=null){
   if(parse(url)?.url.protocol!=='https:')return fail('A saved key needs an https address.');
   if(!/^[A-Z][A-Z0-9_]{1,60}$/.test(a.key))return fail('Use the name of a saved key.');
   try{secret=await keyOf(agent,a.key)}catch{}
   if(typeof secret!=='string'||!secret||/[\r\n]/.test(secret))return fail('This agent needs the saved key '+a.key+'.');
   headers.authorization='Bearer '+secret}
  for(let i=0;i<5;i++){
   const target=parse(url);if(!target)return bad();
   const {host}=target;let sent=false;
   try{
    if(now()>=end)throw Error('Timeout');
    const ips=isIP(host)?[host]:await deadline(lookup(host),end-now());
    if(!Array.isArray(ips)||!ips.length||!ips.every(outside))return bad();
    const left=end-now();if(left<=0)throw Error('Timeout');
    if(dry)return answer(200,'');
    sent=true;
    const r=await deadline(request({url:target.url.href,address:ips[0],method,headers,body,timeout:left,maxBytes}),left);
    const status=Number(r.status);
    if(!post&&[301,302,303,307,308].includes(status)&&r.headers?.location){
     const dest=new URL(r.headers.location,target.url);
     if(dest.origin!==target.url.origin){
      if(secret)return fail('A saved key cannot go to a different address.');
      for(const k of Object.keys(headers))delete headers[k]}
     url=dest.href;continue}
    if(post&&!(status>=200&&status<300))return fail('The website answered HTTP '+status+'.',{unsure:status>=500||status===408||status<400});
    let data=String(r.body??'');
    if(Buffer.byteLength(data)>maxBytes)return fail('The website returned too much data.',{unsure:post});
    try{data=JSON.parse(data)}catch{}
    if(secret&&[secret,encodeURIComponent(secret)].some(x=>JSON.stringify(data).includes(JSON.stringify(x).slice(1,-1))))data='[key hidden]';
    return answer(status,data)}
   catch(e){if(!post)return answer(0,'');
    const early=!sent||neverLeft(e);return fail(early?'The website could not be reached.':'The website did not confirm delivery.',{early,unsure:!early})}}
  return fail('The website redirects too many times.')}}
