import test from 'node:test';
import assert from 'node:assert/strict';
import {SideBrowser} from '../browser.mjs';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';

function rig(t){
 const dir=mkdtempSync(path.join(tmpdir(),'preview-')),b=new SideBrowser(dir);
 t.after(()=>{process.off('exit',b.exit);b.stop();rmSync(dir,{recursive:true,force:true})});
 b.state='running';b.target='one';b.chat='here';b.owner.set('one','here');return b
}
test('an attached desktop supplies a picture only on demand, even while hidden',async t=>{
 const b=rig(t),calls=[];b.ctlUrl='desktop';b.send=async method=>{calls.push(method);return {data:Buffer.from('page').toString('base64')}};
 await b.applyView();assert.ok(!calls.includes('Page.startScreencast'));assert.ok(!calls.includes('Page.captureScreenshot'));
 await Promise.all([b.nextFrame(0,10),b.nextFrame(0,10)]);
 assert.equal(b.frame?.toString(),'page');assert.equal(b.frameSeq,1);assert.equal(calls.filter(x=>x==='Page.captureScreenshot').length,1);
});
test('a late desktop picture never moves into another chat',async t=>{
 const b=rig(t),pending=Promise.withResolvers();b.ctlUrl='desktop';b.send=()=>pending.promise;
 const first=b.nextFrame(0,10);b.target='two';pending.resolve({data:'YQ=='});await first;assert.equal(b.frame,null)
});
test('the AI tab belongs to the open chat and a person cannot switch to another chat’s tab by id',async t=>{
 const b=rig(t);b.aiTarget='other';b.aiTargets.set('away','other');b.owner.set('other','away');
 assert.equal(b.status().aiTab,null);b.devtools=async()=>[{type:'page',id:'other'}];
 await assert.rejects(b.switchTab('other'),/closed|chat/);
});

// a stand-in tab: what the address answers, and what can be seen on the page
function site(b,{nav={loaderId:'new'},seen=true,status=200,state='complete',url='https://example.com/'}={}){
 b.refreshTabs=b.refreshTitle=b.aiGate=b.say=b.robotCheck=async()=>{};let loader='old';b.docs.set(b.target,'old');
 b.eval=async()=>loader==='old'?{url:'https://before.example/',state:'complete',seen:true}:{url,state,status,seen};
 b.send=async m=>{if(m==='Page.navigate'){const r=await nav;if(!r.errorText)setTimeout(()=>b.arrived('one',{url,loaderId:loader='redirected'}),20);return r}return {}}}
test('a page that cannot be reached is an error for the AI and for the person, with a way to try again',async t=>{
 const b=rig(t),answer=Promise.withResolvers();site(b,{nav:answer.promise});
 const go=b.navigate('https://example.com','ai');await new Promise(r=>setTimeout(r,20));
 assert.equal(b.status().loading,'https://example.com');answer.resolve({errorText:'net::ERR_CONNECTION_REFUSED'});
 await assert.rejects(go,/Nothing answers/);assert.match(b.status().loadError,/Nothing answers/);assert.equal(b.status().retryUrl,'https://example.com');
 b.arrived('one',{unreachableUrl:'https://example.com/'});assert.ok(b.status().loadError,'the browser’s own error page is not a page');
 b.arrived('one',{url:'https://example.com/'});assert.equal(b.status().loadError,undefined,'the page came after all');
 await assert.rejects(b.navigate('about:blank','ai'),/blank/)});
test('a page is open once it can be seen: also after a redirect, with an error code, or while it still loads',async t=>{
 for(const [what,note] of [[{},''],[{status:500},'It answered HTTP 500.'],[{seen:false},'Nothing can be seen on it yet.']]){
  const b=rig(t);site(b,what);const r=await b.navigate('https://example.com','ai');
  assert.equal(r.note,note);assert.equal(r.url,'https://example.com/');assert.equal(b.status().loadError,undefined);assert.equal(b.status().loading,undefined)}});
test('another address written before the first one came is no error, and the first one does not come back',async t=>{
 const b=rig(t),first=Promise.withResolvers();site(b,{nav:first.promise});const a=b.navigate('https://one.example');
 await new Promise(r=>setTimeout(r,10));const late=b.send;site(b);const second=b.navigate('https://two.example');
 first.resolve({errorText:'net::ERR_ABORTED'});void late;await a;await second;assert.equal(b.status().loadError,undefined);assert.equal(b.status().loading,undefined)});
test('the AI takes another tab once the person went on in its own',async t=>{
 const b=rig(t);site(b);b.aiTargets.set('here','one');await b.navigate('https://mine.example');assert.equal(b.aiTargets.has('here'),false)});
test('a page that stands still sends no new picture',async t=>{
 const b=rig(t);let page='a';b.ctlUrl='desktop';b.send=async()=>({data:Buffer.from(page).toString('base64')});
 await b.nextFrame(0,10);assert.equal(b.frameSeq,1);await b.nextFrame(1,10);assert.equal(b.frameSeq,1);
 page='b';await b.nextFrame(1,2000);assert.equal(b.frameSeq,2);assert.equal(b.frame.toString(),'b')});
test('the AI hears what it opened, what is odd about it, and never that it is on the person’s screen',async t=>{
 const {createServer}=await import('node:http'),{spawn}=await import('node:child_process'),{once}=await import('node:events');
 const s=createServer(async(q,r)=>{for await(const _ of q);r.setHeader('content-type','application/json');r.end(JSON.stringify(q.url.endsWith('/app-tool')?{title:'Plan'}:{title:'Oops',url:'https://example.com/',note:'It answered HTTP 500.'}))});
 s.listen(0,'127.0.0.1');await once(s,'listening');t.after(()=>{s.close();s.closeAllConnections()});
 const ask=async(file,name,args)=>{const p=spawn(process.execPath,[new URL('../'+file,import.meta.url).pathname],{env:{PATH:process.env.PATH,CBA_URL:'http://127.0.0.1:'+s.address().port,CBA_TOKEN:'t',CBA_RUN:'r'}});
  let out='';p.stdout.on('data',d=>{out+=d;if(out.includes('\n'))p.stdin.end()});p.stdin.write(JSON.stringify({jsonrpc:'2.0',id:1,method:'tools/call',params:{name,arguments:args}})+'\n');await once(p,'close');return JSON.parse(out.split('\n')[0]).result.content[0].text};
 const [page,art]=await Promise.all([ask('browser-mcp.mjs','browser_open',{url:'https://example.com'}),ask('app-mcp.mjs','show_output',{slug:'plan'})]);
 assert.match(page,/Oops/);assert.match(page,/It answered HTTP 500\./);assert.match(page,/may need to press Show/);assert.match(art,/"Plan" is in the Artifacts tab\. The person may need to press Open/)
});
