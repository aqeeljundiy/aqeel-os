import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {SideBrowser} from './browser.mjs';
// owner, 15 Nov 2026: "per session needs to have different browser ... should be like claude code"
function rig(){const b=new SideBrowser(mkdtempSync(path.join(tmpdir(),'sb-')));let n=1;const pages=[{id:'t1',type:'page',url:'https://shop.test/',title:'Shop'}];
 b.state='running';b.ensure=async()=>{};b.note=()=>{};b.target='t1';
 b.devtools=async(route)=>{if(route==='list')return pages.map(p=>({...p}));if(route.startsWith('new?')){const id='t'+(++n);pages.push({id,type:'page',url:'about:blank',title:''});return {id}}return {}};
 b.switchTab=async id=>{b.target=id;await b.refreshTabs();return b.status()};b.connectAi=async id=>{b.aiWs={readyState:1};b.aiWsId=id};
 return {b,pages}}
test('each chat sees only its own tabs and comes back to the tab it left',async()=>{const {b}=rig();
 await b.useChat('A');await b.refreshTabs();assert.deepEqual(b.tabs.map(t=>t.id),['t1'],'a tab no one claimed is the open chat\'s');
 await b.useChat('B');assert.equal(b.tabs.length,1);assert.notEqual(b.target,'t1','chat B gets a tab of its own');const bTab=b.target;
 await b.useChat('A');assert.equal(b.target,'t1');assert.deepEqual(b.tabs.map(t=>t.id),['t1'],'chat B\'s tab is not in chat A');
 await b.useChat('B');assert.equal(b.target,bTab,'back to the tab left in chat B')});
test('another chat\'s AI works in a tab of its own chat and never moves the person\'s view',async()=>{const {b}=rig();
 await b.useChat('A');await b.refreshTabs();
 await b.aiTab('B');assert.equal(b.target,'t1','the person still sees chat A\'s tab');assert.notEqual(b.aiTarget,'t1');assert.equal(b.owner.get(b.aiTarget),'B');
 assert.ok(!b.tabs.some(t=>t.id===b.aiTarget),'B\'s AI tab is not listed in chat A');const first=b.aiTarget;
 await b.aiTab('B');assert.equal(b.aiTarget,first,'the same AI tab next time');
 await b.aiTab('A');assert.notEqual(b.aiTarget,first,'chat A\'s AI has its own tab')});

test('a reconnect keeps the session and a handover changes both Chrome and desktop profiles',async t=>{
 const {b}=rig(),dir=path.join(b.dataDir,'people','second'),calls=[];
 t.after(()=>{process.off('exit',b.exit)});
 b.ctlUrl='http://127.0.0.1:1/test';b.desktopPort=1;
 t.mock.method(SideBrowser.prototype,'ctl',async function(route,args){calls.push([route,args.dir,args.downloads])});
 const old=b.profile;let closed=0,denied=false;
 b.ws=b.aiWs={close(){closed++}};b.log.push({action:'private'});b.frame=Buffer.from('personal');
 b.guard.ask={done:ok=>denied=!ok};b.perms={site:{name:'granted'}};
 assert.equal(await b.handover(b.dataDir,false),b);assert.equal(closed,0);assert.deepEqual(calls,[]);
 const next=await b.handover(dir,true);assert.ok(denied);assert.equal(closed,2);assert.equal(b.frame,null);
 assert.deepEqual(calls,[['profile',path.join(dir,'browser-profile'),path.join(dir,'Downloads')]]);
 assert.equal(next.guard.ask,undefined);assert.deepEqual(next.perms,{});assert.deepEqual(next.log,[]);
 assert.equal(next.tabs.length,0);assert.equal(next.desktopPort,1);
 await assert.rejects(b.action('earlier',()=>{}),/access changed/);
 await next.useProject(b.dataDir);assert.ok(next.profile.startsWith(dir+path.sep));
 const back=await next.handover(b.dataDir,false);assert.equal(back.profile,old);
 assert.equal(calls[1][1],old);process.off('exit',back.exit)
});

test('simultaneous AI reads keep their own tab, title, URL and text',async()=>{
 const {b}=rig();b.url='https://first.test/';b.title='private';
 b.eval=async()=>{await new Promise(resolve=>setImmediate(resolve));return b.owner.get(b.aiTarget)};
 const read=chat=>b.action(chat,async()=>{b.aiTitle=chat;b.aiUrl='https://'+chat+'.test/';return b.text()});
 const rows=await Promise.all(['one','two','one'].map(read));
 assert.deepEqual(rows,['one','two','one'].map(title=>({title,url:'https://'+title+'.test/',text:title})));
 assert.equal(b.target,'t1')
});

test('a queued action checks once after selecting its tab and before input, even after a wait',async()=>{
 const {b}=rig(),hold=Promise.withResolvers(),ready=Promise.withResolvers(),order=[];
 b.aiTab=async chat=>{order.push(chat);if(chat==='busy')await hold.promise};
 b.ws={readyState:1,send(s){order.push(JSON.parse(s).method);throw Error('sent')}};
 b.pending=new Map();
 const first=b.action('busy',async()=>{});
 const click=b.action('stopped',async()=>{await ready.promise;await b.mouse(1,1)},null,async()=>{order.push('check');throw Error('Stopped')});
 const read=b.action('reader',async()=>order.push('read'));
 await firstTick();assert.deepEqual(order,['busy']);hold.resolve();await first;await firstTick();
 assert.deepEqual(order,['busy','stopped']);ready.resolve();await assert.rejects(click,/Stopped/);await read;
 assert.deepEqual(order,['busy','stopped','check','reader','read']);
 function firstTick(){return new Promise(resolve=>setImmediate(resolve))}
});
test('a click in a tab behind another one sends no mouse move, which Chrome would hold for five seconds',async()=>{
 const {b}=rig(),sent=[];b.send=async(method,{type})=>{sent.push(type)};
 await b.mouse(1,1);assert.deepEqual(sent.splice(0),['mouseMoved','mousePressed','mouseReleased']);
 b.aiTab=async()=>{b.aiTarget='behind';b.aiWs={}};b.target='front';
 await b.action('chat',()=>b.mouse(1,1));assert.deepEqual(sent,['mousePressed','mouseReleased'])
});
test('a refused action cannot scroll a target into view, draw a pointer or announce a click',async t=>{
 const {b}=rig(),effects=[];t.after(()=>process.off('exit',b.exit));
 b.aiTab=async()=>{};
 b.eval=async()=>{effects.push('scroll');return {x:1,y:1}};
 b.say=async()=>effects.push('message');b.point=async()=>effects.push('pointer');
 b.note=e=>effects.push(e.action);
 for(const action of [()=>b.clickRef(1),()=>b.navigate('https://test.invalid','ai'),()=>b.type('draft','ai')]){
  await assert.rejects(b.action('stopped',action,null,async()=>{throw Error('Stopped')}),/Stopped/);
  assert.deepEqual(effects,[])
 }
});
