import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,mkdirSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {setTimeout as wait} from 'node:timers/promises';
import {fakeChrome} from './lib/fake-chrome.mjs';
import {startScreenFollow} from '../app/screen-follow.mjs';
import {showWindow} from '../app/window-focus.mjs';
import {createTabLimit} from '../app/tab-limit.mjs';
import {createScreens} from '../app/screens.mjs';

const until=async f=>{for(let i=0;i<120;i++){if(f())return;await wait(25)}assert.fail('timed out')};
function scratch(t){const d=mkdtempSync(path.join(tmpdir(),'aq-follow-'));t.after(()=>rmSync(d,{recursive:true,force:true}));return d}

test('follow the last switch in a burst and return to a reused tab, including a switch without a URL change',async t=>{
 const c=await fakeChrome();let manual=false;
 const screen={mayFollow:async()=>!manual,displayEnv:async()=>({})};
 const fol=startScreenFollow({screen,ps:async()=>'/bin/chrome --user-data-dir=/test/workspaces/one/.browser --remote-debugging-port='+c.port});
 t.after(async()=>{fol.stop();await c.end()});
 await until(()=>c.calls.includes('Target.setDiscoverTargets'));await wait(100);
 const a=c.open('https://example.com/a'),b=c.open('about:blank');
 const count=()=>c.calls.filter(m=>m==='Target.activateTarget').length;
 await until(()=>count()===1);
 c.go(a,'https://example.com/new');c.go(b,'https://example.com/b');
 await until(()=>count()===2);assert.equal(c.tabs[0],b);
 c.front(a.id);c.go(b,'https://example.com/again');await until(()=>count()===3);assert.equal(c.tabs[0],b);
 a.title='🐴 Page';c.go(a,a.url);await until(()=>count()===4);assert.equal(c.tabs[0],a);
 manual=true;c.go(b,'https://example.com/held');await wait(650);assert.equal(count(),4);
 manual=false;c.go(b,'https://example.com/gone');c.close(b.id);await wait(600);assert.equal(count(),4)});

test('raise only the matching process and window on the authenticated display, never guess between duplicates',async()=>{
 let titles=['Notes - Chrome','Orders - Chrome'],pid='87',allowed=true;const raised=[];
 const run=async(e,[op,arg,...rest])=>{assert.deepEqual(e,{DISPLAY:':12',XAUTHORITY:'/test/auth'});
  if(op==='search'){assert.deepEqual(rest,['--pid','87']);return '123\n456'}
  if(op==='getwindowname')return titles[arg==='123'?0:1];
  if(op==='getwindowpid')return pid;
  if(op==='windowactivate')raised.push(rest[0]);
  return '456'};
 const show=()=>showWindow({env:{DISPLAY:':12',XAUTHORITY:'/test/auth',OTHER:'unused'},pid:87,title:'Orders',current:async()=>allowed,run});
 assert.ok(await show());titles[0]=titles[1];assert.ok(!await show());
 titles[0]='Notes';pid='88';assert.ok(!await show());pid='87';allowed=false;assert.ok(!await show());assert.deepEqual(raised,['456'])});

test('profile checks and a human lease are scoped to the installation and agent',async t=>{
 const root=scratch(t),sc=createScreens({hermesHome:root,workspaces:root+'/workspaces'});
 assert.ok(await sc.ownsProfile('one',path.join(root,'workspaces','one','.browser')));
 assert.ok(!await sc.ownsProfile('two',path.join(root,'workspaces','one','.browser')));
 assert.ok(!await sc.ownsProfile('one',root+'/test/workspaces/one/.browser'));
 const dir=path.join(sc.homeOf('one'),'bot-desktop');mkdirSync(dir,{recursive:true});
 for(const data of ['{"holder":"human"}','{']){writeFileSync(dir+'/lease.json',data);assert.ok(!await sc.mayFollow('one'));assert.ok(await sc.mayFollow('two'))}});

test('a disconnected script loses only its own unused scratch tabs, with a grace period to reconnect',async t=>{
 const root=scratch(t),closed=[],probes=new Set();let time=1000;
 const list=['latest','scratch','draft','visible','attached','resumed','manual','popup','older','late','busy'].map(id=>({type:'page',id,url:'https://example.com/'+id}));
 const lim=createTabLimit({homeOf:()=>root,now:()=>time,fetchImpl:async()=>({ok:true,json:()=>list})});
 const b=lim.join('one',1234,async(m,p,s)=>{
  if(m==='Target.attachToTarget'){assert.ok(probes.has(p.targetId));return {sessionId:p.targetId}}
  if(m==='Runtime.evaluate')return {result:{value:{keep:s==='draft'?'form':'',vis:s==='visible',url:'https://example.com/'+s}}};
  if(m==='Target.getTargetInfo')return {targetInfo:{attached:p.targetId==='busy',url:'https://example.com/'+p.targetId}};
  if(m==='Target.closeTarget'){closed.push(p.targetId);return {success:true}}},probes);
 for(const {id} of list){
  b.seen(id,true);b.activity(id,{created:id!=='older',blank:id!=='manual',opener:id==='popup'?'other':''});
  if(id==='late')continue;
  b.activity(id,{attached:true});if(id!=='attached')b.activity(id,{attached:false})}
 time+=59000;await b.pass();assert.deepEqual(closed,[]);
 b.activity('resumed',{attached:true});b.activity('late',{attached:true});b.activity('late',{attached:false});
 time+=61000;await b.pass();assert.deepEqual(closed,['scratch']);assert.equal(probes.size,0);b.leave()});
