// A made-up Chrome for the tab tests: the few DevTools calls app/screen-follow.mjs and app/tab-limit.mjs use, over real sockets on 127.0.0.1.
// A tab says itself what the page check would answer (holds: 'form', 'signin', ... or 'silent' for a page that never answers); alone: it has a
// window of its own, so it stays in view when another tab comes to the front.
import {createServer} from 'node:http';
import {acceptWs,wsFrame,wsReader} from '../../app/screen-link.mjs';

export async function fakeChrome({port=0}={}){
 const tabs=[],socks=new Set(),calls=[],samples=[];let n=0,sess=0;const sessions=new Map();const uuid='/devtools/browser/made-up-'+Math.random().toString(16).slice(2);
 const info=t=>({targetId:t.id,type:t.type||'page',title:t.title||'',url:t.url,attached:false});
 const tell=(method,params)=>{const f=wsFrame(Buffer.from(JSON.stringify({method,params})),1);for(const s of socks)if(s.discover)s.write(f)};
 const count=()=>{samples.push([Date.now(),tabs.filter(t=>(t.type||'page')==='page').length])};
 // the most recently opened or fronted tab is first, as in Chrome
 const open=(url,o={})=>{const t={id:'T'+(++n),url,...o};tabs.unshift(t);count();tell('Target.targetCreated',{targetInfo:info(t)});return t};
 const close=id=>{const i=tabs.findIndex(t=>t.id===id);if(i<0)return false;tabs.splice(i,1);count();tell('Target.targetDestroyed',{targetId:id});return true};
 const go=(t,url)=>{t.url=url;tell('Target.targetInfoChanged',{targetInfo:info(t)})};
 const front=id=>{const i=tabs.findIndex(t=>t.id===id);if(i<0)return;for(const t of tabs)t.vis=!!t.alone;const [t]=tabs.splice(i,1);t.vis=true;tabs.unshift(t)};
 const answer={
  'Target.setDiscoverTargets':(p,s)=>{s.discover=true;setImmediate(()=>{for(const t of [...tabs].reverse())if(s.writable)s.write(wsFrame(Buffer.from(JSON.stringify({method:'Target.targetCreated',params:{targetInfo:info(t)}})),1))});return {}},
  'Target.attachToTarget':p=>{if(!tabs.some(t=>t.id===p.targetId))return null;const sessionId='S'+(++sess);sessions.set(sessionId,p.targetId);return {sessionId}},
  'Target.detachFromTarget':p=>(sessions.delete(p.sessionId),{}),
  'Target.activateTarget':p=>(front(p.targetId),{}),
  'Target.createTarget':p=>({targetId:open(p.url).id}),
  'Target.closeTarget':p=>close(p.targetId)?{success:true}:null,
  'Runtime.evaluate':(p,s,sid)=>{const t=tabs.find(t=>t.id===sessions.get(sid));if(!t||t.holds==='silent')return undefined;return {result:{type:'object',value:{keep:t.holds||'',vis:!!(t.vis||t.alone),url:t.at??t.url}}}}};
 const srv=createServer((q,r)=>{calls.push(q.method+' '+q.url);const j=x=>{r.setHeader('content-type','application/json');r.end(JSON.stringify(x))};const p=srv.address().port;
  if(q.url==='/json/version')return j({Browser:'Made-up/1',webSocketDebuggerUrl:'ws://127.0.0.1:'+p+uuid});
  if(q.url==='/json/list')return j(tabs.map(t=>({id:t.id,type:t.type||'page',title:t.title||'',url:t.url})));
  if(q.url.startsWith('/json/new'))return j({id:open(decodeURIComponent(q.url.split('?')[1]||'about:blank')).id});
  if(q.url.startsWith('/json/close/')){close(decodeURIComponent(q.url.slice(12)));return j({})}
  r.statusCode=404;r.end()});
 srv.on('upgrade',(q,sock,head)=>{calls.push('WS '+q.url);if(!acceptWs(q,sock))return;socks.add(sock);sock.on('error',()=>{});sock.on('close',()=>socks.delete(sock));
  const read=wsReader(d=>{const m=JSON.parse(d.toString('utf8'));calls.push(m.method);const out=answer[m.method]?.(m.params||{},sock,m.sessionId);if(out===undefined)return;
   sock.write(wsFrame(Buffer.from(JSON.stringify(out===null?{id:m.id,error:{message:'No target with given id found'}}:{id:m.id,result:out,...(m.sessionId?{sessionId:m.sessionId}:{})})),1))},k=>{if(k==='close')sock.destroy()});
  sock.on('data',read);if(head?.length)read(head);sock.resume()});
 await new Promise(res=>srv.listen(port,'127.0.0.1',res));
 return {port:srv.address().port,uuid,tabs,calls,samples,open,close,go,front,pages:()=>tabs.filter(t=>(t.type||'page')==='page').length,
  // the longest stretch, in ms, with more than `max` tabs open
  longestOver(max){let from=0,most=0;for(const [at,c] of [...samples,[Date.now(),tabs.length]]){if(c>max){from=from||at;most=Math.max(most,at-from)}else if(from){most=Math.max(most,at-from);from=0}}return most},
  most:()=>Math.max(...samples.map(s=>s[1])),
  end:()=>new Promise(res=>{for(const s of socks)s.destroy();srv.closeAllConnections?.();srv.close(res)})}}
