import test from 'node:test';
import assert from 'node:assert/strict';
import {browserSession} from '../app/v3/session.js';
function browser(){
 const data=new Map(),windows=[];
 function tab(request){
  const calls=[],events={},target={navigator:{onLine:true},addEventListener:(k,f)=>events[k]=f};
  target.document=target;
  target.localStorage={getItem:k=>data.get(k),setItem:(k,v)=>change(k,v),removeItem:k=>change(k,'')};
  function change(key,value){
   const oldValue=data.get(key);if(value===oldValue||(!oldValue&&!value))return;
   if(value)data.set(key,value);else data.delete(key);
   for(const other of windows)if(other!==events)queueMicrotask(()=>other.storage({key,oldValue,newValue:value}));
  }
  windows.push(events);
  const session=browserSession({target,request,hide:yes=>calls.push(['hide',yes]),waiting:(...args)=>calls.push(['cover',...args]),signin:()=>calls.push(['login'])});
  return {session,calls,events,target};
 }
 return {data,tab};
}
const ok=()=>Response.json({ok:true});
for(const path of ['/auth/logout','/auth/logout-all'])test(path+' hides immediately, survives a failed POST and reload, retries in the same scope',async()=>{
 const {tab}=browser(),slow=Promise.withResolvers(),a=tab(()=>slow.promise),b=tab(ok);
 for(const t of [a,b])assert.ok(t.session.accept('first',0));
 const job=a.session.signOut(path);
 assert.deepEqual(a.calls[0],['hide',true]);assert.equal(b.session.current('first'),false);
 slow.resolve(Response.json({ok:false},{status:503}));await job;
 assert.deepEqual(b.calls[0],['hide',true]);assert.equal(a.calls.at(-1)[2],true);
 assert.equal(a.session.accept('first',0),false);
 const urls=[],c=tab((url,o)=>{urls.push([url,o.method,o.headers['x-hui']]);return ok()});
 assert.ok(c.session.resume());await new Promise(r=>setImmediate(r));
 assert.deepEqual(urls,[[path,'POST','1']]);
 for(const t of [a,b,c]){assert.equal(t.calls.at(-1)[0],'login');assert.equal(t.session.pending(),'');assert.equal(t.session.current('first'),false)}
});
test('a stale lock permits deliberate login and a changed or expired account cannot write from a resumed tab',async()=>{
 const {tab,data}=browser();data.set('aq3-signing-out','stale');
 const a=tab(()=>Response.json({id:'second'}));
 a.session.resume();await new Promise(r=>setImmediate(r));a.calls.at(-1)[4]();assert.ok(a.session.pending());
 a.session.authenticated();assert.equal(a.session.pending(),'');assert.ok(a.session.accept('first',a.session.generation));
 assert.equal(await a.session.verify('first'),false);assert.equal(a.session.current('first'),false);
 assert.deepEqual(a.calls.slice(-2),[['hide',false],['login']]);
});

test('a full browser retries the persistent mark after removing the signed-out content',async()=>{
 const {tab,data}=browser(),a=tab(()=>Response.json({ok:false},{status:503}));
 a.session.accept('first',0);
 const storage=a.target.localStorage,save=storage.setItem;
 storage.setItem=(k,v)=>{if(data.has('aq3-account'))throw Error('full');save(k,v)};
 await a.session.signOut('/auth/logout-all');
 assert.match(data.get('aq3-signing-out')||'',/^all:/);
 const again=tab(ok);assert.ok(again.session.resume());await new Promise(r=>setImmediate(r));
 assert.equal(a.session.pending(),'');
});
