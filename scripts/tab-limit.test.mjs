// At most 12 tabs per agent browser, live, and what is never closed (app/tab-limit.mjs through app/screen-follow.mjs and app/browser-tidy.mjs,
// the page check in engine/aqeelos-tabs/tab_probe.py). Made-up agents, a made-up Chrome; the page check also runs in a real one when there is
// one (CHROME=<path>). Run: node --test scripts/tab-limit.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,mkdirSync,writeFileSync,readFileSync,existsSync,statSync,rmSync} from 'node:fs';
import {createServer} from 'node:http';
import {spawn,spawnSync} from 'node:child_process';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {fakeChrome} from './lib/fake-chrome.mjs';
import {agentChromes,cleanAddress,createTabLimit,LIMIT,NOTED,RUN_TABS} from '../app/tab-limit.mjs';
import {startScreenFollow} from '../app/screen-follow.mjs';
import {createBrowserTidy,IDLE,QUIET} from '../app/browser-tidy.mjs';

const wait=ms=>new Promise(r=>setTimeout(r,ms)),WARM=1700;
const until=async(f,ms=6000)=>{const end=Date.now()+ms;while(Date.now()<end){if(await f())return true;await wait(25)}return false};
// one agent's Chrome with the follower on it. main: the main agent's, which chose its own port (written in its profile folder)
async function rig(t,{main=false,agent=main?'default':'made-up',watched=()=>0,open=[],settle=100,...o}={}){
 const root=mkdtempSync(path.join(tmpdir(),'aq-tabs-')).replace(/\\/g,'/'),DATA=root+'/data',c=await fakeChrome(),logs=[];
 const homeOf=a=>a==='default'?root+'/hermes':root+'/hermes/profiles/'+a;
 const dir=main?root+'/hermes/bot-desktop/browser-profile':root+'/workspaces/'+agent+'/.browser';mkdirSync(dir,{recursive:true});
 if(main)writeFileSync(dir+'/DevToolsActivePort',c.port+'\n'+c.uuid+'\n');
 const line='/opt/made-up/chrome --user-data-dir='+dir+' --remote-debugging-port='+(main?0:c.port)+' about:blank';
 const tabs=open.map(x=>c.open(...[].concat(x)));
 const lim=createTabLimit({DATA,homeOf,watched,log:m=>logs.push(m),settle,...o});
 const fol=startScreenFollow({tabs:lim,every:60,log:()=>{},ps:async()=>line+'\n/opt/made-up/chrome --type=renderer --remote-debugging-port=1\n'});
 t.after(async()=>{fol.stop();await c.end();rmSync(root,{recursive:true,force:true,maxRetries:9,retryDelay:100})});   // a note may still be on its way to disk
 assert.ok(await until(()=>c.calls.includes('Target.setDiscoverTargets')),'connected');
 const note=()=>{try{return JSON.parse(readFileSync(DATA+'/closed-tabs/'+agent+'.json','utf8'))}catch{return []}};
 return {c,lim,fol,logs,tabs,DATA,root,agent,homeOf,note,has:x=>c.tabs.includes(x)}}
const pageUrl=i=>'https://shop.example/thing/'+i;

test('whose Chrome is it: by its profile folder; the main agent\'s too, with its own port',()=>{
 const ps=['/opt/x/chrome --no-first-run --user-data-dir=/srv/made/workspaces/ag-one/.browser --remote-debugging-port=19601 about:blank',
  '/opt/x/chrome --remote-debugging-port=0 --user-data-dir=/srv/made/.hermes/bot-desktop/browser-profile --no-first-run',
  '/opt/x/chrome --user-data-dir="/srv/made/.hermes/profiles/two/bot-desktop/browser-profile" --remote-debugging-port=0 --headless=new',
  '/opt/ads/chrome --user-data-dir=/srv/made/ads/123 --remote-debugging-port=40001','/opt/x/chrome --type=renderer --remote-debugging-port=19601','node chrome-less.mjs'].join('\n');
 assert.deepEqual(agentChromes(ps).map(c=>[c.agent,c.port,c.headless]),[['ag-one',19601,false],['default',0,false],['two',0,true],[null,40001,false]])});

for(const main of [false,true])test('a stuck run opens 100 tabs: never more than 12 for long ('+(main?'the main agent':'a normal agent')+')',{timeout:60000},async t=>{
 const r=await rig(t,{main,settle:500,open:[['https://shop.example/form',{holds:'form'}],['https://accounts.shop.example/',{holds:'signin'}]]});await wait(WARM);
 for(let i=0;i<100;i++){r.c.open(pageUrl(i));await wait(30)}
 assert.ok(await until(()=>r.c.pages()<=LIMIT,6000),'back at 12, now '+r.c.pages());await wait(700);
 assert.equal(r.c.pages(),LIMIT);assert.ok(r.c.most()<90,'at most for a moment: '+r.c.most());assert.ok(r.c.longestOver(LIMIT)<8000,'over 12 for '+r.c.longestOver(LIMIT)+' ms');
 assert.ok(r.tabs.every(r.has),'the form and the sign-in, the oldest of all, are still open');
 assert.deepEqual(r.c.tabs.slice(0,RUN_TABS).map(x=>x.url),[99,98,97].map(pageUrl),'the newest stay');
 assert.deepEqual(r.c.tabs.filter(x=>!x.holds).map(x=>x.url),Array.from({length:10},(_,i)=>pageUrl(99-i)),'the longest unused went first');
 assert.equal(r.note().length,NOTED,'the list of closed tabs has an end')});

test('12 tabs are fine, the 13th closes one, within a second or so',async t=>{const r=await rig(t,{settle:500,open:Array.from({length:12},(_,i)=>pageUrl(i))});await wait(WARM+300);
 assert.equal(r.c.pages(),12);assert.ok(!r.c.calls.includes('Runtime.evaluate'),'at 12 no page is asked anything');
 const at=Date.now();r.c.open(pageUrl(12));assert.ok(await until(()=>r.c.pages()===12,5000));t.diagnostic('the 13th tab was answered in '+(Date.now()-at)+' ms');assert.ok(!r.has(r.tabs[0]),'the oldest');assert.ok(await until(()=>r.logs.length===1))});

test('at rest it asks nothing: no page, no list, no call',async t=>{const r=await rig(t,{open:[pageUrl(1),pageUrl(2)]});await wait(WARM);const before=r.c.calls.length;await wait(600);assert.equal(r.c.calls.length,before)});

test('what holds something stays, whatever its age: a typed form, sign-in, paying, an upload, playing, a call, a page just used, one that does not answer',async t=>{
 const kinds=['form','signin','checkout','upload','media','call','active','unsure','silent'];
 const r=await rig(t,{open:kinds.map((k,i)=>['https://shop.example/'+k,{holds:k}])});await wait(WARM);
 for(let i=0;i<14;i++)r.c.open(pageUrl(i));
 assert.ok(await until(()=>r.c.pages()===LIMIT,12000),String(r.c.pages()));assert.deepEqual(kinds.filter((k,i)=>!r.has(r.tabs[i])),[])});

test('a tab still on its way to its page is not judged by the empty page it shows',async t=>{const r=await rig(t,{open:[['https://slow.example/',{at:'about:blank'}]]});await wait(WARM);
 for(let i=0;i<13;i++)r.c.open(pageUrl(i));assert.ok(await until(()=>r.c.pages()===LIMIT));assert.ok(r.has(r.tabs[0]))});

test('the tab a person watches stays, and so does one where they hold the controls',async t=>{
 for(const how of ['watched','lease','unknown']){let on=0;const r=await rig(t,{open:Array.from({length:3},(_,i)=>pageUrl('w'+i)),watched:()=>{if(how==='unknown'&&on)throw Error('not known yet');return how==='watched'?on:0}});await wait(WARM);on=1;
  if(how==='lease'){mkdirSync(r.homeOf(r.agent)+'/bot-desktop',{recursive:true});writeFileSync(r.homeOf(r.agent)+'/bot-desktop/lease.json',JSON.stringify({holder:'human'}))}
  r.tabs[0].alone=true;   // the person has the oldest tab in view while the agent opens others
  for(let i=0;i<14;i++)r.c.open(pageUrl(i));
  assert.ok(await until(()=>r.c.pages()===LIMIT));assert.ok(r.has(r.tabs[0]),how);assert.ok(!r.has(r.tabs[1]),'the ones behind it are not')}});

test('nobody watching: many windows with a tab in front each are no way around the limit',async t=>{const r=await rig(t);await wait(WARM);
 for(let i=0;i<30;i++)r.c.open(pageUrl(i),{alone:true});assert.ok(await until(()=>r.c.pages()===LIMIT),String(r.c.pages()))});

test('the tab a run works in stays: the one its helper marks, and the one written down by the engine plugin',async t=>{
 const r=await rig(t,{open:[[pageUrl('driven'),{title:'\u{1F434} Things'}],pageUrl('run'),pageUrl('old-run'),pageUrl('plain')]});
 const dir=r.homeOf(r.agent)+'/cache/browser-use/aq-tabs';mkdirSync(dir,{recursive:true});const s=Date.now()/1000;
 writeFileSync(dir+'/a.json',JSON.stringify({run:'r1',at:s,ended:0,current:r.tabs[1].id,tabs:[r.tabs[1].id],person:true}));
 writeFileSync(dir+'/b.json',JSON.stringify({run:'r2',at:s-3600,ended:0,current:r.tabs[2].id,tabs:[r.tabs[2].id],person:true}));
 await wait(WARM);for(let i=0;i<14;i++)r.c.open(pageUrl(i));
 assert.ok(await until(()=>r.c.pages()===LIMIT));assert.deepEqual(r.tabs.map(r.has),[true,true,false,false])});

test('everything over the limit is in use: nothing is closed and the log says so once',async t=>{const r=await rig(t,{open:Array.from({length:12},(_,i)=>['https://shop.example/f'+i,{holds:'form'}])});await wait(WARM);
 for(let i=0;i<5;i++){r.c.open('https://shop.example/g'+i,i<3?{holds:'form'}:{});await wait(250)}   // the last two are empty, but the newestawait wait(400);
 assert.equal(r.c.pages(),17);assert.ok(!r.c.calls.includes('Target.closeTarget'));assert.equal(r.logs.length,1,r.logs.join('\n'));assert.match(r.logs[0],/none was closed/);assert.ok(!/shop\.example/.test(r.logs[0]),'no address in the log')});

test('without the page check nothing is closed',async t=>{const r=await rig(t,{probeFile:'/nowhere/at/all.py'});await wait(WARM);for(let i=0;i<14;i++)r.c.open(pageUrl(i));await wait(900);assert.equal(r.c.pages(),14)});

test('a run that ended: its extra tabs go, the one a chat may go on in stays, a schedule keeps none; what holds something stays',async t=>{
 const r=await rig(t,{open:[...['a','b','c','d','e','f'].map(pageUrl),[pageUrl('typed'),{holds:'form'}],pageUrl('not-its')]});await wait(WARM);
 const id=i=>r.tabs[i].id,dir=r.homeOf(r.agent)+'/cache/browser-use/aq-tabs',s=Date.now()/1000;mkdirSync(dir,{recursive:true});
 writeFileSync(dir+'/busy.json',JSON.stringify({run:'r0',at:s,ended:0,current:id(5),tabs:[id(4),id(5)],person:true}));await wait(250);assert.equal(r.c.pages(),8,'a run at work keeps its tabs');
 writeFileSync(dir+'/chat.json',JSON.stringify({run:'r1',at:s,ended:s,current:id(1),tabs:[id(0),id(1),id(6)],person:true}));
 writeFileSync(dir+'/job.json',JSON.stringify({run:'r2',at:s,ended:s,current:id(3),tabs:[id(2),id(3)],person:false}));
 assert.ok(await until(()=>r.c.pages()===5),String(r.c.pages()));await wait(200);
 assert.deepEqual(r.tabs.map(r.has),[false,true,false,false,true,true,true,true]);assert.ok(!existsSync(dir+'/job.json'),'a finished schedule needs no file');assert.ok(existsSync(dir+'/chat.json'));
 assert.ok(r.note().every(x=>x.why==='run ended')&&r.note().length===3)});

test('closed tabs are noted: address, title and time, only for the app to read, at most 30',async t=>{const r=await rig(t,{open:[['https://shop.example/thing?q=red+shoes&access_token=abc123def456ghi789&page=2#k=v',{title:'\u{1F434} Red shoes, ask someone@mail.example'}],'about:blank']});await wait(WARM);
 r.c.go(r.tabs[0],r.tabs[0].url);r.tabs[0].title='Red shoes, ask someone@mail.example';
 for(let i=0;i<12;i++)r.c.open(pageUrl(i));assert.ok(await until(()=>r.note().length===1),JSON.stringify(r.note()));const [x]=r.note();
 assert.equal(x.url,'https://shop.example/thing?q=red+shoes&page=2#k=v');assert.equal(x.title,'Red shoes, ask …');assert.ok(Date.now()-Date.parse(x.at)<60000);assert.equal(x.why,'limit');
 if(process.platform!=='win32')assert.equal(statSync(r.DATA+'/closed-tabs/'+r.agent+'.json').mode&0o777,0o600)});

test('an address without its secrets',()=>{const eq=(a,b)=>assert.equal(cleanAddress(a),b);
 eq('https://user:pw@shop.example/a?id=42&sig=zz&Key=1','https://shop.example/a?id=42');
 eq('https://shop.example/cb?code=1&state=2&ok=1#access_token=x&expires=9','https://shop.example/cb?ok=1#expires=9');
 eq('https://shop.example/r?x=eyJhbGciOi.J9&y=9f8e7d6c5b4a39281706&z=hello&m=a@b.example&n=628120000000','https://shop.example/r?z=hello');
 eq('https://shop.example/reset-password/9f8e7d6c5b/again?lang=id','https://shop.example/reset-password?lang=id');eq('https://shop.example/invite/zzz','https://shop.example/invite');
 eq('https://wa.me/628120000000?text=hi','https://wa.me/…?text=hi');
 eq('https://docs.google.com/spreadsheets/d/1AbCdEfGhIjKlMnOpQrStUvWxYz0123456789_-made/edit#gid=0','https://docs.google.com/spreadsheets/d/1AbCdEfGhIjKlMnOpQrStUvWxYz0123456789_-made/edit#gid=0');
 eq('https://app.example/#/board?sessionId=4&view=list','https://app.example/#/board?view=list');eq('https://app.example/#9f8e7d6c5b4a39281706','https://app.example/');
 eq('data:text/html,secret','data:');eq('file:///home/made/up','file:');eq('nonsense','')});

/* ---- a sleeping browser, the 15-minute round and the memory guard ---- */
test('a sleeping browser is not woken: nothing but housekeeping calls reach its door',async t=>{const root=mkdtempSync(path.join(tmpdir(),'aq-tabs-')),got=[];t.after(()=>rmSync(root,{recursive:true,force:true}));
 const door=createServer((q,r)=>{got.push([q.url,q.headers['x-aqeel-poll']]);r.statusCode=503;r.end()});door.on('upgrade',(q,s)=>{got.push(['ws',null]);s.destroy()});await new Promise(r=>door.listen(0,'127.0.0.1',r));t.after(()=>door.close());
 writeFileSync(root+'/ports','sleeper 42 '+door.address().port+'\n');mkdirSync(root+'/hermes/bot-desktop/browser-profile',{recursive:true});writeFileSync(root+'/hermes/bot-desktop/browser-profile/DevToolsActivePort',door.address().port+'\n/devtools/browser/old\n');
 const lim=createTabLimit({DATA:root,homeOf:a=>root+'/hermes',log(){}});let ps='';const fol=startScreenFollow({tabs:lim,every:40,log(){},ps:async()=>ps});t.after(()=>fol.stop());
 const tidy=createBrowserTidy({tabs:lim,portsFile:root+'/ports',log(){},lastActive:async()=>Date.now()-IDLE-1});
 await wait(200);assert.equal(await tidy.tick(),0);assert.equal(await lim.trim('sleeper',{max:2}),0);
 assert.ok(got.length>0&&got.every(([,poll])=>poll==='1'),JSON.stringify(got));
 // a profile folder still naming the port of a Chrome that is gone: another program behind that port is left alone
 got.length=0;ps='/opt/x/chrome --user-data-dir='+root.replace(/\\/g,'/')+'/hermes/bot-desktop/browser-profile --remote-debugging-port=0';await wait(200);assert.ok(!got.some(x=>x[0]==='ws'));assert.deepEqual(lim.agents(),[])});

test('a port file left by a Chrome that is gone never leads to another browser',async t=>{const r=await rig(t,{main:true}),dir=r.root+'/hermes/profiles/two/bot-desktop/browser-profile';mkdirSync(dir,{recursive:true});writeFileSync(dir+'/DevToolsActivePort',r.c.port+'\n/devtools/browser/old\n');
 assert.equal(await r.lim.portOf({port:0,dir}),0);assert.equal(await r.lim.portOf({port:0,dir:r.root+'/hermes/bot-desktop/browser-profile'}),r.c.port)});

test('the 15-minute round covers the main agent, with the same protection, and leaves one agent\'s tabs for another alone',async t=>{
 const open=[['https://shop.example/form',{holds:'form'}],['https://login.shop.example/',{holds:'signin'}],pageUrl(1),pageUrl(1),pageUrl(2),pageUrl(3),pageUrl(4)];
 const r=await rig(t,{main:true,open});await wait(WARM);let last=Date.now()-QUIET-1;const logs=[];
 const tidy=createBrowserTidy({tabs:r.lim,portsFile:r.root+'/none',log:m=>logs.push(m),lastActive:async a=>a==='default'?last:null});
 assert.equal(await tidy.tick(),1);assert.ok(!r.has(r.tabs[2])&&r.has(r.tabs[3]),'the older of two copies');assert.match(logs[0],/closed 1 extra tab\(s\) of default/);
 last=Date.now()-IDLE-1;assert.equal(await tidy.tick(),4);assert.deepEqual(r.c.tabs.map(x=>x.url).sort(),['about:blank','https://login.shop.example/','https://shop.example/form'],'after 3 quiet hours only what holds something and one empty tab');
 assert.equal(await tidy.tick(),0);assert.equal(r.c.pages(),3)});

test('after 3 quiet hours the tab a person watches still stays',async t=>{const r=await rig(t,{main:true,watched:()=>1,open:Array.from({length:6},(_,i)=>pageUrl(i))});await wait(WARM);r.c.front(r.tabs[0].id);
 const tidy=createBrowserTidy({tabs:r.lim,portsFile:r.root+'/none',log(){},lastActive:async()=>Date.now()-IDLE-1});await tidy.tick();
 assert.ok(r.has(r.tabs[0]),'the one in front');assert.deepEqual(r.c.tabs.map(x=>x.url),['about:blank',pageUrl(0),pageUrl(5)],'and the newest, which they may go back to')});

test('memory guard: down to 2, but never what holds something, and never the last tab',async t=>{const r=await rig(t,{open:[['https://shop.example/form',{holds:'form'}],...Array.from({length:6},(_,i)=>pageUrl(i))]});await wait(WARM);
 assert.equal(await r.lim.trim(r.agent,{max:2,newest:1,reason:'memory'}),5);assert.deepEqual(r.c.tabs.map(x=>x.url),[pageUrl(5),'https://shop.example/form']);
 r.tabs[0].holds='';assert.equal(await r.lim.close(r.agent,r.c.tabs.map(x=>x.id),{idle:true}),1);assert.equal(r.c.pages(),1)});

/* ---- the page check itself, in a real Chrome ---- */
const bin=(()=>{if(process.env.CHROME)return process.env.CHROME;for(const c of ['google-chrome','google-chrome-stable','chromium','chromium-browser']){const r=spawnSync('which',[c],{encoding:'utf8'});if(r.status===0&&r.stdout.trim()&&!/^[A-Z]:|^\/[a-z]\//.test(r.stdout.trim()))return r.stdout.trim()}
 return ['/usr/bin/google-chrome','/Applications/Google Chrome.app/Contents/MacOS/Google Chrome','C:/Program Files/Google/Chrome/Application/chrome.exe'].find(existsSync)||null})();
const PROBE=/PROBE = r"""([\s\S]*?)"""/.exec(readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)),'..','engine','aqeelos-tabs','tab_probe.py'),'utf8'))[1];
const tone=`const n=8000,b=new ArrayBuffer(44+n*4),d=new DataView(b),w=(o,s)=>[...s].forEach((c,i)=>d.setUint8(o+i,c.charCodeAt(0)));w(0,'RIFF');d.setUint32(4,36+n*4,true);w(8,'WAVEfmt ');d.setUint32(16,16,true);d.setUint16(20,1,true);d.setUint16(22,1,true);d.setUint32(24,8000,true);d.setUint32(28,8000,true);d.setUint16(32,1,true);d.setUint16(34,8,true);w(36,'data');d.setUint32(40,n*4,true);const a=document.querySelector('audio');a.src=URL.createObjectURL(new Blob([b]));a.play()`;
// [what it is, address, page, expected, done to it first: {js} runs in the page, {type:[selector,text]} are real keys, {click}, {file}]
const PAGES=[
 ['an article','/story','<p>Hello</p><input name=email>',''],
 ['a search box with words in it','/story','<input type=search id=a><input name=q placeholder="Search things" id=b>','',{js:'a.value="red shoes";b.value="red shoes";b.focus()'}],
 ['a page that came with a filled-in field nobody touched','/story','<input name=city value=Madeup>',''],
 ['how many pieces: 1','/story','<input name=quantity id=a>','',{js:'a.value=1'}],
 ['a sign-in box that is not shown','/story','<div style="display:none"><input type=password><input name=x id=a></div>','',{js:'a.value="x"'}],
 ['a silent sound that repeats','/story','<audio loop muted></audio>','',{js:tone}],
 ['a page about paying, by a word in its address','/story/payment-tips','<h1>Tips</h1>',''],
 ['typed with keys','/story','<form><input name=city id=a></form>','form',{type:['#a','Madeup']}],
 ['typed with keys, then left','/story','<input name=city id=a value=x><input name=b id=b>','form',{type:['#a','y'],js:'b.focus()'}],
 ['filled in by a script','/story','<input name=city id=a>','form',{js:'a.value="Madeup"'}],
 ['filled in on a React page, which copies the text into the default','/story','<input name=city id=a>','form',{js:'a.value="Madeup";a.defaultValue="Madeup";a.__reactProps$x={}'}],
 ['a long text','/story','<textarea id=a>x</textarea>','form',{js:'a.value="Dear"'}],
 ['a message box','/story','<div contenteditable=true id=a style="height:40px"></div>','form',{js:'a.textContent="Hi"'}],
 ['an empty message box','/story','<div contenteditable=true id=a style="height:40px">\u200b</div>',''],
 ['a field inside a component','/story','<div id=h></div>','form',{js:'h.attachShadow({mode:"open"}).innerHTML="<input name=city>";h.shadowRoot.querySelector("input").value="Madeup"'}],
 ['a field inside a frame of the same site','/story','<iframe srcdoc="<textarea></textarea>" id=f></iframe>','form',{js:'await new Promise(r=>setTimeout(r,300));f.contentDocument.querySelector("textarea").value="Dear"'}],
 ['the cursor in a frame of another site','/story','<iframe src="http://other.test:PORT/frame" id=f></iframe>','form',{js:'await new Promise(r=>setTimeout(r,300));f.focus()'}],
 ['a ticked box in a form','/story','<form><input type=checkbox id=a></form>','form',{js:'a.checked=true'}],
 ['a choice made in a form','/story','<form><select id=a><option>1<option>2</select></form>','form',{js:'a.selectedIndex=1'}],
 ['an untouched choice','/story','<form><select><option>1<option selected>2</select></form>',''],
 ['a password box','/story','<input type=password>','signin'],['a code box','/story','<input autocomplete=one-time-code>','signin'],
 ['a box per digit','/story','<input maxlength=1>'.repeat(6),'signin'],
 ['a sign-in address','/account/login','<p>..</p>','signin'],['a sign-in host','http://accounts.made.test:PORT/','<p>..</p>','signin'],['a check for people','/story','<p>..</p>','signin',{js:'document.title="\u{1F434} Just a moment..."'}],
 ['a card box','/story','<input autocomplete=cc-number>','checkout'],['a checkout','/en/checkout','<p>..</p>','checkout'],['a payment frame of another site','/story','<iframe src="http://other.test:PORT/payments/card" height=80></iframe>','checkout'],
 ['a chosen file','/story','<input type=file id=a style="display:none">','upload',{file:'#a'}],
 ['an upload under way','/story','<div>Uploading your film <progress max=100 value=40></progress></div>','upload'],['another bar','/story','<div>Your storage <progress max=100 value=40></progress></div>',''],
 ['a sound that plays','/story','<audio></audio>','media',{js:tone}],['a camera picture','/story','<canvas id=c></canvas><video id=v muted autoplay></video>','media',{js:'c.getContext("2d").fillRect(0,0,9,9);v.srcObject=c.captureStream(5)'}],
 ['pressed a moment ago','/story','<button style="width:200px;height:200px">Go</button>','active',{click:[50,50]}]];

test('the page check and the limit in a real Chrome',{skip:!bin&&'no Chrome on this machine (set CHROME=<path>)',timeout:110000},async t=>{
 const root=mkdtempSync(path.join(tmpdir(),'aq-tabs-')).replace(/\\/g,'/'),dir=root+'/hermes/bot-desktop/browser-profile';mkdirSync(dir,{recursive:true});writeFileSync(root+'/film.txt','x');
 const web=createServer((q,r)=>{r.setHeader('content-type','text/html; charset=utf-8');const i=/[?&]n=(\d+)/.exec(q.url)?.[1];r.end('<!doctype html><title>Made up</title>'+(i?PAGES[i][2].replace(/PORT/g,web.address().port):'<p>frame</p>'))});await new Promise(r=>web.listen(0,'127.0.0.1',r));const wp=web.address().port;
 const args=['--headless=new','--no-sandbox','--disable-gpu','--disable-dev-shm-usage','--no-first-run','--no-default-browser-check','--mute-audio','--autoplay-policy=no-user-gesture-required','--host-resolver-rules=MAP *.test 127.0.0.1','--user-data-dir='+dir,'--remote-debugging-port=0','about:blank'];
 const p=spawn(bin,args,{stdio:'ignore'});const over=new Promise(r=>p.once('exit',r));let fol,ws;
 t.after(async()=>{fol?.stop();try{ws?.close()}catch{}p.kill();await Promise.race([over,wait(4000)]);web.close();web.closeAllConnections?.();await wait(300);try{rmSync(root,{recursive:true,force:true,maxRetries:5,retryDelay:200})}catch{}});
 assert.ok(await until(()=>existsSync(dir+'/DevToolsActivePort')&&readFileSync(dir+'/DevToolsActivePort','utf8').includes('/devtools/'),30000),'Chrome started');
 const port=readFileSync(dir+'/DevToolsActivePort','utf8').split('\n')[0].trim(),v=await (await fetch('http://127.0.0.1:'+port+'/json/version')).json();
 ws=new WebSocket(v.webSocketDebuggerUrl);await new Promise(r=>ws.onopen=r);let n=0;const w=new Map();ws.onmessage=e=>{const m=JSON.parse(e.data);w.get(m.id)?.(m.error?null:m.result);w.delete(m.id)};
 const call=(method,params={},sessionId)=>new Promise(r=>{w.set(++n,r);ws.send(JSON.stringify({id:n,method,params,...(sessionId?{sessionId}:{})}))});
 const list=async()=>(await (await fetch('http://127.0.0.1:'+port+'/json/list')).json()).filter(x=>x.type==='page');
 const put=async(i,act)=>{const [,addr]=PAGES[i],u=(addr.startsWith('http')?addr.replace('PORT',wp):'http://shop.test:'+wp+addr)+'?n='+i;const {targetId}=await call('Target.createTarget',{url:u});const {sessionId:s}=await call('Target.attachToTarget',{targetId,flatten:true});
  const js=x=>call('Runtime.evaluate',{expression:x,returnByValue:true,awaitPromise:true},s);assert.ok(await until(async()=>(await js('document.readyState+location.protocol'))?.result?.value==='completehttp:'),u);
  if(act?.type){await js('document.querySelector('+JSON.stringify(act.type[0])+').focus()');await call('Input.insertText',{text:act.type[1]},s)}
  if(act?.js)await js('(async()=>{'+act.js+'})()');if(act?.js===tone)assert.ok(await until(async()=>(await js('document.querySelector("audio").readyState>1'))?.result?.value));
  if(act?.file){const {root:d}=await call('DOM.getDocument',{},s),{nodeId}=await call('DOM.querySelector',{nodeId:d.nodeId,selector:act.file},s);await call('DOM.setFileInputFiles',{files:[path.resolve(root+'/film.txt')],nodeId},s)}
  if(act?.click)for(const type of ['mousePressed','mouseReleased'])await call('Input.dispatchMouseEvent',{type,x:act.click[0],y:act.click[1],button:'left',clickCount:1},s);
  return {targetId,s,js}};
 const wrong=[];for(const [i,[what,,,want,act]] of PAGES.entries()){const x=await put(i,act);const r=await call('Runtime.evaluate',{expression:PROBE,returnByValue:true},x.s);const got=r?.result?.value?.keep;if(got!==want)wrong.push(what+': '+JSON.stringify(got)+', expected '+JSON.stringify(want));
  assert.ok(!/Madeup|Dear/.test(JSON.stringify(r)),'nothing typed leaves the page');await call('Target.closeTarget',{targetId:x.targetId})}
 assert.deepEqual(wrong,[]);
 // the limit on this Chrome: it chose its own port, as the main agent's does
 const at=x=>PAGES.findIndex(p=>p[0]===x),held=[];for(const x of ['typed with keys','a password box','filled in by a script'])held.push((await put(at(x),PAGES[at(x)][4])).targetId);
 const lim=createTabLimit({DATA:root+'/data',homeOf:()=>root+'/hermes',log(){}});fol=startScreenFollow({tabs:lim,every:200,log(){},ps:async()=>'chrome '+args.join(' ')});assert.ok(await until(()=>lim.agents()[0]==='default'));await wait(WARM);
 let most=0;for(let i=0;i<100;i++){await call('Target.createTarget',{url:'http://shop.test:'+wp+'/thing/'+i,background:true});await wait(40);if(i%10===9)most=Math.max(most,(await list()).length)}
 assert.ok(await until(async()=>(await list()).length<=LIMIT,15000),'now '+(await list()).length+', most '+most);await wait(700);const l=await list();assert.equal(l.length,LIMIT);assert.ok(held.every(id=>l.some(x=>x.id===id)),'the typed forms and the sign-in are still open');assert.ok(l.some(x=>x.url.endsWith('/thing/99')));
 t.diagnostic('real Chrome '+v.Browser+': at most '+most+' tabs at a look, '+l.length+' in the end')});
