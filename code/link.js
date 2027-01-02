// The page between aqeelOS and this computer's Code (28 Dec 2026). Code's screens are aqeelOS pages now; they load this
// empty page in a hidden frame and ask it to call this computer's own server for them. The server lets only the paired
// aqeelOS show the frame (frame-ancestors), this page answers only that window, and the server's key never leaves here.
const OPEN=/^\/api\/(workspace(?:[/?]|$)|models(?:\?|$)|aqeelos(?:\/(?:agents|update))?(?:\?|$)|accounts(?:[/?]|$)|login(?:[/?]|$))/;
let token='',origin='',allowed=[],about={};
const json=async(r,o)=>{const x=await fetch(r,o);if(!x.ok)throw Error((await x.json().catch(()=>({}))).error||'aqeelOS Code answered '+x.status);return x.json()};
const say=(m,move)=>{if(origin)parent.postMessage({cba:true,link:1,...m},origin,move||[])};
async function hello(){[{token},about]=await Promise.all([json('/api/session'),json('/api/aqeelos')]);allowed=about.origins||[];
 for(const o of location.ancestorOrigins||[])if(allowed.includes(o))origin=o;
 say({type:'hello',paired:about.paired,version:about.version,device:about.device||'',os:about.os||'',desktop:Boolean(window.cbaDesktop)})}
// one request of the page: the answer is JSON, or the bytes with their type
async function call(m){
 if(!about.paired||!m.device||m.device!==about.device)return {status:403,json:{error:'Check this computer in aqeelOS before opening it.'}};
 const route=String(m.route||'');if(!OPEN.test(route))return {status:403,json:{error:'Code does not open that for aqeelOS.'}};
 const go=()=>fetch(route,{method:m.body===undefined?'GET':'POST',headers:{'x-local-token':token,'x-aq-device':m.device,...(m.body===undefined?{}:{'content-type':'application/json'})},...(m.body===undefined?{}:{body:JSON.stringify(m.body)}),signal:m.id&&stops.get(m.id)?.signal});
 let r=await go();if(r.status===409&&r.headers.get('x-aq-pairing')==='changed'){await hello();return {status:403,json:{error:'Computer access changed.'}}}
 // the app started again since (an update): its key is new, so take that one and ask once more
 if(r.status===403){const s=await json('/api/session').catch(()=>null);if(s?.token&&s.token!==token){token=s.token;
  if(m.body?.helperId||m.body?.after?.helperId)return {status:409,json:{code:'helper_changed',error:'Check the chat, this may already have run.'}};
  r=await go()}}
 const type=r.headers.get('content-type')||'';if(/^application\/json/.test(type))return {status:r.status,json:await r.json().catch(()=>({}))};
 const data=await r.arrayBuffer();return {status:r.status,type,data,leftOut:r.headers.get('x-code-left-out')||'',seq:Number(r.headers.get('x-frame-seq'))||0,name:r.headers.get('content-disposition')||''}}
const stops=new Map();
addEventListener('message',async e=>{const m=e.data;if(e.source!==parent||!m||typeof m!=='object'||!allowed.includes(e.origin))return;origin=e.origin;
 if(m.aq==='hello')return void hello().catch(()=>{});
 if(m.aq==='stage')return void window.cbaDesktop?.stage(m.rect||{x:0,y:0,width:0,height:0,visible:false,overlays:[]});
 if(m.aq==='stop')return void stops.get(m.id)?.abort();
 if(m.aq==='pair'&&m.base===e.origin){try{const s=await json('/api/aqeelos/pair',{method:'POST',headers:{'content-type':'application/json','x-local-token':token},body:JSON.stringify({base:m.base,token:m.token})});say({type:'paired',ok:true,user:s.user});await hello()}catch(err){say({type:'paired',ok:false,error:err.message})}return}
 if(m.aq==='call'){stops.set(m.id,new AbortController());try{const a=await call(m);say({...a,mime:a.type,type:'reply',id:m.id},a.data?[a.data]:[])}catch(err){say({type:'reply',id:m.id,status:0,json:{error:err.name==='AbortError'?'Stopped.':err.message}})}finally{stops.delete(m.id)}}});
const gone=()=>{for(const c of stops.values())c.abort();window.cbaDesktop?.stage({x:0,y:0,width:0,height:0,visible:false,overlays:[]})};addEventListener('pagehide',gone);
hello().catch(()=>{});
