// node --test scripts/chat-live.test.mjs     Chat in Chrome while an answer is being written, cut off or over (the last review, 2 Jan 2027)
import test from 'node:test';import assert from 'node:assert/strict';
import {chrome,start,sleep,chips,say} from './fixtures/chat-server.mjs';
const browser=await chrome(),now=Date.now()/1000,A='[Use these tools for this: flows for Flow A (fl_a0001)]\n\n';
test.after(()=>browser?.close());
const soon=async(f,ok,why)=>{let v;for(let i=0;i<160;i++){v=await f();if(ok(v))return v;await sleep(100)}assert.fail(why+': '+JSON.stringify(v))};
// two chats of one agent; the first made Flow A
const chat=(name,f)=>test(name,{skip:!browser&&'no Chrome to look with',timeout:60e3},async()=>{const S=await start(browser);S.flow.fl_a0001='Flow A';
 S.chat('lead',[{id:1,role:'user',content:'make A',timestamp:now-300},...S.toolTurn('fl_a0001',now-290),{id:4,role:'assistant',content:'Made A.',timestamp:now-280}]);
 S.chat('other',[{id:1,role:'user',content:'hello',timestamp:now-300},{id:2,role:'assistant',content:'Hi.',timestamp:now-280}]);
 const c=await S.ctx();try{const p=await S.page(c,'chat/donna/lead');await f(S,p,c);assert.deepEqual(p.errs,[])}finally{await c.close();S.close()}});
const open=async p=>{await p.locator('.fl-card').first().click();await soon(()=>chips(p),l=>l.includes('Flow A'),'the flow in the box')};

chat('the x on a flow and on a file works while the answer is being written',async(S,p)=>{await open(p);await say(p,'go');await soon(()=>S.streams.length,n=>n===1,'sent');const t=S.streams[0],write=setInterval(()=>t.say('word '),25);
 try{const press=async sel=>{const b=await p.locator(sel).first().boundingBox();await p.mouse.move(b.x+b.width/2,b.y+b.height/2);await p.mouse.down();await sleep(90);await p.mouse.up();await sleep(150)};
  await press('.cx-atts [data-c=about-off]');assert.deepEqual(await chips(p),[],'one press takes the flow off');
  await p.locator('[data-f=files]').setInputFiles({name:'a.png',mimeType:'image/png',buffer:Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==','base64')});await p.locator('.cx-atts .cx-att').waitFor();
  await press('.cx-atts .cx-att button');assert.equal(await p.locator('.cx-atts .cx-att').count(),0,'one press takes the file off')}finally{clearInterval(write);t.end()}});

chat('the next chat never starts with the flow of the one before, also when its messages do not load',async(S,p)=>{let go;const held=new Promise(r=>go=r);S.handlers.push(async({P,J})=>{if(P.endsWith('/sessions/other/messages')){await held;J({error:'busy'},503);return true}});
 await open(p);await p.evaluate(()=>{location.hash='#/chat/donna/other'});await sleep(500);assert.deepEqual(await chips(p),[],'while it loads');go();await sleep(900);assert.deepEqual(await chips(p),[],'after it failed');
 await say(p,'hello again');await soon(()=>S.streams.at(-1)?.text,t=>t==='hello again','sent without the other flow');S.streams.at(-1).end()});

chat('a correction that came too late and a text that starts with a path keep their flow',async(S,p)=>{await open(p);await say(p,'change the time');await soon(()=>S.streams.length,n=>n===1,'sent');const t=S.streams[0];assert.equal(t.text,A+'change the time');
 await say(p,'and the name');await soon(()=>S.log.find(x=>/steer/.test(x[1]))?.[2]?.text,x=>x==='and the name','told to the running job');t.say('done');t.end({pending_steer:'and the name'});
 await soon(()=>S.streams[1]?.text,x=>x===A+'and the name','its own turn names the flow');S.streams[1].end();await sleep(600);
 await say(p,'/Users/demo/list.csv has the names');await soon(()=>S.streams[2]?.text,x=>x===A+'/Users/demo/list.csv has the names','a path is no command');S.streams[2].end()});

for(const how of ['while it runs','after it ended'])chat('the connection drops and the answer ends '+how+': what waits after it goes, once',async(S,p,c)=>{await say(p,'first');await soon(()=>S.streams.length,n=>n===1,'sent');const t=S.streams[0];t.say('working ');
 const ta=p.locator('.cx-comp textarea');await ta.fill('second');await p.locator('.cx-comp [data-mode=queue]').click();await ta.press('Enter');await p.locator('.cx-qchips',{hasText:'second'}).waitFor();
 await c.setOffline(true);t.subs.forEach(r=>r.destroy());t.subs=[];if(how==='after it ended'){t.say('done');t.end()}await sleep(900);assert.equal(S.streams.length,1);await c.setOffline(false);
 if(how==='while it runs'){await sleep(6000);assert.equal(S.streams.length,1,'not while the first is running');assert.match(await p.locator('.cx-qchips').innerText(),/After/);t.say('done');t.end()}
 await soon(()=>S.streams.map(x=>x.text),l=>l.length===2&&l[1].endsWith('second'),'the waiting message goes');S.streams[1].end();await sleep(1500);assert.equal(S.streams.length,2)});

for(const how of ['was lost','cannot be read for a moment'])chat('the connection drops and the answer '+how+': what waits never says After for good',async(S,p)=>{await say(p,'first');await soon(()=>S.streams.length,n=>n===1,'sent');const t=S.streams[0];t.say('working ');let bad=0;
 S.handlers.push(({P,J})=>{if(bad&&P.endsWith('/messages')){bad--;J({error:'busy'},503);return true}});
 const ta=p.locator('.cx-comp textarea');await ta.fill('second');await p.locator('.cx-comp [data-mode=queue]').click();await ta.press('Enter');const row=p.locator('.cx-qchips',{hasText:'second'});await row.waitFor();
 t.done=true;S.live.delete('lead');if(how!=='was lost'){S.chats.lead.push({id:99,role:'assistant',content:'working done',timestamp:Date.now()/1000});bad=2}t.subs.forEach(r=>r.destroy());t.subs=[];
 if(how==='was lost'){await soon(()=>row.innerText(),x=>/Paused/.test(x),'it says so');await sleep(5500);assert.equal(S.streams.length,1,'and waits for the person');await row.locator('button',{hasText:'Send now'}).click()}
 await soon(()=>S.streams.map(x=>x.text),l=>l.length===2&&l[1].endsWith('second'),'it goes');S.streams[1].end();await sleep(1200);assert.equal(S.streams.length,2)});

chat('a stopped answer still keeps what waits, after a dropped connection too',async(S,p,c)=>{await say(p,'first');await soon(()=>S.streams.length,n=>n===1,'sent');const t=S.streams[0];t.say('working ');const ta=p.locator('.cx-comp textarea');await ta.fill('second');await p.locator('.cx-comp [data-mode=queue]').click();await ta.press('Enter');
 // Stop is away until the page follows the answer again, which it looks for every five seconds
 const stop=p.locator('.cx-runbar [data-run=stop], .cx-comp [data-c=stop]').first();t.subs.forEach(r=>r.destroy());t.subs=[];await soon(()=>t.subs.length,n=>n===1,'the page follows it again');await stop.click({timeout:9000});await sleep(7000);
 assert.equal(S.streams.length,1);assert.match(await p.locator('.cx-qchips').innerText(),/Paused/)});

chat('Change in Chat opens the chat the flow was made in, or a new one when that is gone',async(S,p)=>{const change=async()=>{await p.evaluate(()=>{location.hash='#/automations/flows/fl_a0001'});await p.locator('[data-act=chat]',{hasText:'Change in Chat'}).first().click()};
 await change();await p.waitForURL(/chat\/donna\/lead/);S.sessions=S.sessions.filter(s=>s.id!=='lead');await change();await p.waitForURL(/chat\/donna\/new/);await soon(()=>chips(p),l=>l.includes('Flow A'),'the flow goes along')});
