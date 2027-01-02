// node --test scripts/flows-screens.test.mjs
// node scripts/flows-screens.test.mjs --shots /path/to/folder   also saves the review pictures
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { demo } from './fixtures/flows/demo/server.mjs';
import { VIEWS, TOOL } from './fixtures/flows/api.mjs';
import { flowCard, flowAsk } from '../app/v3/pages/flow-cards.js';

const shots = process.argv.includes('--shots') && process.argv[process.argv.indexOf('--shots') + 1];
const api = '/ui/flows/fl_leads01';
const pick = (at,key) => `[data-at="${at}"][data-key="${key}"]`;
const score = pick('a5','test.gte.1'), job = pick('a4','job'), apply = '.fl-apply', popup = '.fl-pick';
const picks = {
  number:score, text:job, app:pick('a1','reads.0.app'), place:pick('a8','to'), list:pick('a6','to'), time:pick('s3','at'),
  reads:pick('a4','reads'), agent:pick('a4','agent'), think:pick('a4','think'), people:pick('flow','approver.users'), tokens:pick('a4','maxTokens')
};
test('cards escape the tool result, questions allow zero options, and read-only questions stay out', () => {
  const A = {css(){}}, hostile = '<img src=x onerror="bad()">', f = {...TOOL.sketch,name:hostile,ask:[{question:hostile,options:[{label:hostile}]}]};
  // one app that is signed out is put right from the chat; with two, the flow says which
  const lost = {flow:'fl_a',name:'Orders',needs:[{app:'google',name:'Google',state:'signin',label:'Signed out',tone:'neg',button:{label:'Sign In Again',act:'signin'}},{app:'slack',name:'Slack',state:'connected',label:'Connected',tone:'ok'}]};
  assert.match(flowCard(lost,A),/data-fl-mend="google" data-act="signin">Sign In Again</);
  assert.doesNotMatch(flowCard({...lost,needs:lost.needs.map(x=>({...x,button:null}))},A),/data-fl-mend/);
  for (const html of [flowCard(f,A),flowAsk(f,A)]) { assert.ok(html.includes('&lt;img')); assert.ok(!html.includes('<img')); }
  assert.match(flowAsk({ask:[{question:'Which list?'}]},A),/Type your answer/);
  assert.equal(flowAsk({...f,may:{edit:false}},A),'');
});

test('Flows in Chrome', {timeout:180000}, async t => {
  const path = join(homedir(),'code/ui-gate/node_modules/playwright-core/index.mjs');
  let chromium;
  if (existsSync(path)) ({chromium} = await import(pathToFileURL(path)));
  else try { ({chromium} = await import('playwright-core')); } catch (e) { if (e.code === 'ERR_MODULE_NOT_FOUND') return t.skip('playwright-core is not installed'); throw e; }
  let browser;
  try { browser = await chromium.launch({channel:'chrome',headless:true}); }
  catch (e) { if (/not found|not installed|doesn't exist/i.test(e.message)) return t.skip(e.message); throw e; }
  const d = await demo(); t.after(async()=>{ d.close(); await browser.close(); });
  const p = await browser.newPage({reducedMotion:'reduce',timezoneId:'Asia/Jakarta',permissions:['clipboard-read','clipboard-write']});
  const errors = []; p.on('pageerror',e=>errors.push(e.message)); p.setDefaultTimeout(3500);
  const loc = s=>p.locator(s), click=s=>loc(s).first().click(), wait=s=>loc(s).first().waitFor(), gone=s=>loc(s).first().waitFor({state:'hidden'});
  const writes = () => d.requests.filter(r=>r.body);
  let width,theme;
  async function size(w=420,mode='light') {
    width=w; theme=mode; await p.setViewportSize({width:w<=390?w:w+620,height:w<=390?812:900});
  }
  async function open(state, ready='.fl-body') {
    await p.goto(d.url+`/?state=${state}&width=${width}&theme=${theme}`);
    await wait(state === 'run' ? '[data-fl=stop]' : state === 'chat' ? '.fl-card' : ready);
    await p.evaluate(()=>document.fonts.ready);
  }
  async function inspect() {
    const problems = await p.evaluate(()=>{
      const bad=[];
      const line=document.querySelector('.fl-line:not(.dim) .fl-tx');
      if (line && document.documentElement.classList.contains('dark') && +getComputedStyle(line).color.match(/\d+/)[0]<160) bad.push('low contrast in dark mode');
      for (const n of document.querySelectorAll('.fl-panel,.fl-body,.fl-map,.fl-pick,.fl-reply,.fl-line,.fl-box,.fl-save,.fl-card,.fl-q')) {
        if (n.scrollWidth>n.clientWidth+2) bad.push(n.className+' overflows by '+(n.scrollWidth-n.clientWidth));
      }
      for (const n of document.querySelectorAll('button,input,textarea,[role=button]')) {
        if (!n.getClientRects().length) continue;
        if (!n.getAttribute('aria-label') && !n.textContent.trim()) bad.push('no name '+n.outerHTML.slice(0,90));
        const r=n.getBoundingClientRect();
        if (innerWidth<=390 && n.closest('.fl-panel,.fl-pick,.fl-q') && !n.matches('.sw,[type=search]') && (r.height<43.9 || r.width<43.9)) bad.push('small '+n.outerHTML.slice(0,75));
      }
      if (document.querySelector('.fl-save')?.getBoundingClientRect().bottom>innerHeight) bad.push('save bar cut off');
      if (innerWidth<=390 && [...document.querySelectorAll('aside .fl-head,aside .cx-scr-h')].filter(x=>x.offsetHeight).length>1) bad.push('two phone headers');
      return bad;
    });
    assert.deepEqual(problems,[],p.url()+': '+problems.join(', '));
  }
  async function photo(name,chat=false) {
    await inspect(); if (!shots) return;
    await p.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve()))));
    const rect = await loc(chat?'#chat':'aside').boundingBox();
    assert.equal(rect.width,width,name+' panel width');
    const clip = { x:rect.x, y:rect.y, width:Math.min(width,rect.width), height:rect.height };
    await p.screenshot({path:join(shots,`${name}-${width}-${theme}.png`),clip,animations:'disabled'});
  }
  await size();
  await t.test('chat, list, picture, runs, app labels and access',async()=>{
    await open('list'); assert.deepEqual(d.requests.at(-1).query,{agent:'donna',chat:'demo'});
    assert.equal(await loc('.fl-entry').count(),4);
    await click('.fl-card'); await wait(score);
    await click('[data-fl=back]'); await wait('.fl-entry'); await click('.fl-entry'); await wait(score);
    assert.equal(await loc('aside').getAttribute('data-selected'),'fl_leads01');
    await click('[data-v=picture]'); await wait('.fl-map svg path');
    assert.equal(await loc('.fl-box').count(),10);
    const stems=await loc('.fl-map').evaluate(el=>{
      const r=el.getBoundingClientRect(),a=el.querySelector('[data-box=a5]').getBoundingClientRect();
      return [...el.querySelector('path').getAttribute('d').matchAll(/M([\d.]+) ([\d.]+)/g)].filter(m=>Math.abs(+m[2]-a.bottom+r.top)<1).map(m=>+m[1]);
    });
    assert.equal(stems.length,2); assert.equal(stems[0],stems[1]);
    await click('[data-box=a5]'); await wait(score); assert.ok(await loc('[data-line=a5]').evaluate(el=>el===document.activeElement));
    await click('[data-fl=apps]'); assert.equal(await loc('.fl-app:visible').count(),5);
    await click('[data-run=run_1]'); await wait('[data-fl=stop]'); assert.match(await loc('.fl-body').innerText(),/Scored 82/);
    assert.equal(await loc('[data-key]').count(),0);
    await click('[data-fl=stop]'); await click('[data-fl=again]'); await wait('[data-fl=stop]');
    await click('[data-fl=back]'); await wait(score);
    await open('look'); assert.equal(await loc('[data-key],.fl-last,.fl-save,.fl-reply,[data-fl=on],[data-fl=more]').count(),0);
    await click('[data-fl=apps]'); assert.equal(await loc('[data-fix]').count(),0);
    await open('broken'); await click('.fl-fix button'); assert.ok(p.url().endsWith('#/abilities/logins/open/notion'));
    await open('apps'); assert.equal(await loc('.fl-app').count(),7);
    for (const [act,route] of [['off','logins/open/slack'],['connect','abilities/mcp/connect/notion/donna'],['access','logins/open/gmail']]) {
      await click('[data-fix='+act+']'); assert.ok(p.url().endsWith(route),p.url());
    }
    // an app that is not here: the question goes into the chat box, and words somebody already wrote there stay
    await p.evaluate(()=>document.body.insertAdjacentHTML('beforeend','<div class="cx-comp" id="box" style="position:fixed;left:0;bottom:0;z-index:9"><textarea></textarea></div>'));
    await click('[data-fix=none]'); assert.match(await loc('#box textarea').inputValue(),/ is not available here\. What else can this flow use\?$/);
    await loc('#box textarea').fill('my words'); await click('[data-fix=none]'); await wait('.toast:has-text("Ask in the chat")'); assert.equal(await loc('#box textarea').inputValue(),'my words'); await p.evaluate(()=>document.getElementById('box').remove());
    await click('[data-fix=waiting]'); await wait('.toast'); assert.equal(await p.evaluate(()=>navigator.clipboard.readText()),'https://example.com/demo');
    await open('wait'); await wait('[data-line=s1] .fl-sub:has-text("each new row")');
    await click('[data-key=until]'); await loc('[type=time]').fill('13:30'); await click(apply); await gone(popup);
    assert.equal(writes().at(-1).body.op.value,'13:30');
    await open('empty'); assert.match(await loc('.fl-body').innerText(),/No flows yet/);
    await open('chat'); await click('[data-fl-say="70"]'); assert.equal(await loc('.user').last().innerText(),'70');
    assert.ok(await loc('[data-fl-say="60"]').isDisabled()); await click('.fl-card'); await wait(score);
  });
  await t.test('pickers, draft, replay, undo, save, test and switch',async()=>{
    await open('live'); await loc(score).focus(); await p.keyboard.press('Enter'); await wait(popup);
    await click('[data-delta="1"]'); await click(apply); await wait('.fl-save');
    assert.deepEqual(writes().at(-1).body,{base:3,op:{op:'set',at:'a5',key:'test.gte.1',value:80}});
    assert.match(await loc('.fl-summary').innerText(),/2 of the last 6/); assert.match(await loc('del').innerText(),/70/);
    await click('[data-fl=undo]'); await gone('.fl-save'); assert.equal(await loc(score).innerText(),'70');
    for (const [kind,selector] of Object.entries(picks)) {
      await click(selector); await wait(popup); await inspect();
      if (kind==='list') {
        await loc('input[type=search]').fill('not a channel'); await wait('.cmd-empty'); await loc('input[type=search]').fill('team');
        await p.keyboard.press('ArrowDown'); await p.keyboard.press('Enter');
      } else if (kind==='number'||kind==='tokens') { await click('[data-delta="1"]'); await click(apply); }
      else if (kind==='time') { await click('[data-add]'); await loc('[type=time]').last().fill('12:00'); await click(apply); }
      else if (kind==='text'||kind==='place') { await loc('.fl-pick .input').fill('A <b>test</b>'); await click(apply); }
      else { await click('[data-opt="1"]:not([aria-pressed=true]),[data-opt="2"]'); if (kind==='reads'||kind==='people') await click(apply); }
      await gone(popup); await wait('.fl-save');
      const op=writes().at(-1).body.op;
      assert.equal(pick(op.at,op.key),selector);
      if (kind==='time') assert.deepEqual(op.value,['08:00','12:00']);
      if (kind==='list') assert.equal(op.value,'#team');
      if (kind==='text') {assert.equal(await loc(job).innerText(),'A <b>test</b>');assert.equal(await loc(job+' b').count(),0);}
      if (kind==='reads'||kind==='people') assert.ok(Array.isArray(op.value));
    }
    await click('[data-fl=save]'); await gone('.fl-save'); assert.deepEqual(writes().at(-1).body,{base:3});
    await click('[data-fl=more]'); await click('.pop-item'); await wait('.fl-pick textarea'); await inspect();
    assert.equal(await loc('.fl-pick textarea').inputValue(),'How much is a full set?');
    await click('[data-past]'); assert.equal(await loc('.fl-pick textarea').inputValue(),'Is the blue one still there?\nThank you!'); assert.equal(await loc('[data-past]').count(),0); await loc('.fl-pick textarea').fill('Do you deliver to Ubud?'); await click('.fl-apply');
    await wait('.fl-summary:has-text("Tried on 10")'); assert.deepEqual([writes().at(-1).path,writes().at(-1).body],[api+'/test',{text:'Do you deliver to Ubud?'}]);
    await click('[data-fl=on]'); await wait('[role=switch]');
    assert.deepEqual(writes().slice(-2).map(x=>x.path),[api+'/save',api+'/on']);
    await open('live'); const before=writes().length; await loc('[role=switch]').dblclick(); await wait('[role=switch][aria-checked=false]'); assert.equal(writes().length,before+1);
    assert.equal(await loc('.fl-save').count(),0,'the switch stays where it was, so there is no second way to turn it on');
    await open('made'); assert.ok(await loc('[data-fl=on]').isDisabled());
    await click('[data-v=sentences]'); await click('.fl-word.gap'); await click('[data-opt="0"]'); await gone(popup);
    assert.equal(writes().at(-1).body.op.value,'sheet-leads');
  });
  await t.test('a value is picked by its name, never typed as code',async()=>{
    const text=pick('a8','text'), rowKey=pick('a9','args.values');
    await open('live'); await click(text); await wait('.fl-insert'); await inspect(); const box=loc('.fl-pick textarea');
    assert.equal(await box.inputValue(),'Hi [Name], [Text you said yes to]');
    await box.evaluate(x=>x.setSelectionRange(x.value.length,x.value.length)); await click('.fl-insert button:has-text("Contact")'); await click(apply); await gone(popup);
    assert.equal(writes().at(-1).body.op.value,'Hi {start.name}, {a7.text}{start.contact}');
    await open('live'); await click(rowKey); await wait('.fl-cells');
    assert.deepEqual(await loc('.fl-cell > button').evaluateAll(l=>l.map(b=>b.innerText.replace(/\s+/g,' ').trim())),['Name Name','Phone Contact','Status New','Note Empty']);
    await click('[data-cell="2"]'); await wait('.fl-cell:nth-child(3) .fl-options'); await inspect(); await p.waitForFunction(()=>document.querySelector('.fl-pick').getBoundingClientRect().bottom<=innerHeight); assert.equal(await loc('.fl-cell:nth-child(3) [data-own]').inputValue(),'New');
    await click('.fl-cell:nth-child(3) [data-put="a4.score"]'); await gone('.fl-cell:nth-child(3) .fl-options'); assert.equal(await loc('.fl-cell:nth-child(3) > button span').innerText(),'Score');
    await click('[data-cell="3"]'); await loc('.fl-cell:nth-child(4) [data-own]').fill('From [Name]'); await p.keyboard.press('Enter'); await click(apply); await gone(popup);
    assert.deepEqual(writes().at(-1).body.op.value,[['{start.name}','{start.contact}','{a4.score}','From {start.name}']]);
  });
  await t.test('the way out of a fault: the word that is wrong, the failed runs again, what went out, and a flow that goes',async()=>{
    await open('fix'); await click('.fl-fix [data-fix=change]'); await wait('.fl-cells'); await p.keyboard.press('Escape');
    await click('[data-fl=again]:has-text("Try 2 Failed Runs Again")'); await gone('.fl-last ~ [data-fl=again]'); assert.equal(writes().at(-1).path,api+'/again');
    await open('live'); await click('[data-run=run_1]'); await wait('.fl-would:has-text("What went out")'); assert.match(await loc('.fl-would').innerText(),/Slack to #sales[\s\S]*Ayu Lestari: 82/);
    await open('made'); assert.match(await loc('.fl-save').innerText(),/Answer 2 open questions first/); assert.ok(await loc('[data-fl=test]').isDisabled());
    await open('risky'); await click('[data-fl=test]'); await wait('.fl-pick textarea'); await p.keyboard.press('Escape');
    const before=writes().length; await click('[data-fl=more]'); await click('.pop-item'); await wait('.fl-caution:has-text("Delete")'); await inspect(); await click('[data-fl=keep]'); await gone('.fl-caution'); assert.equal(writes().length,before);
    await click('[data-fl=more]'); await click('.pop-item'); await click('[data-fl=remove]'); await wait('.fl-entry'); assert.equal(writes().at(-1).path,api+'/remove');
  });
  await t.test('approval, opposite answers, and a risk before activation',async()=>{
    await open('asks'); const reply='An edited reply <safe>'; await loc('[data-reply]').fill(reply);
    await click('[data-v=picture]'); assert.equal(await loc('[data-reply]').inputValue(),reply);
    await loc('[data-choice=yes]').dblclick(); await gone('.fl-reply');
    assert.deepEqual(writes().at(-1).body,{choice:'yes',text:reply,step:'a7'});
    assert.equal(writes().filter(r=>r.path.endsWith('/answer')).length,1);
    await open('asks'); await click('[data-choice=no]'); await gone('.fl-reply'); assert.equal(writes().at(-1).body.choice,'no');
    await p.route('**/ui/flows/fl_leads01',r=>{
      const v=VIEWS.asks(); v.may={edit:false,on:false,answer:true}; v.asks[0].options=['Blog','Email']; v.asks[0].edit=false;
      return r.fulfill({json:v});
    },{times:1});
    await open('asks'); assert.equal(await loc('[data-key],.fl-last,textarea,[data-fl=on]').count(),0);
    await click('[data-choice=Blog]'); await gone('.fl-reply'); assert.equal(writes().at(-1).body.choice,'Blog');
    await open('risky'); await wait('.fl-box:has-text("Goes out without asking you")');
    await click('[data-v=sentences]'); await wait('[data-line=a8] .cau');
    const before=writes().length; await click('[data-fl=on]'); await wait('.fl-caution'); assert.equal(writes().length,before);
    await click('[data-fl=ask]'); await wait('[data-fl=undo]');
    assert.deepEqual(writes().at(-1).body.op,{op:'ask',at:'a8'});
    await open('risky'); await click('[data-fl=on]'); await click('[data-fl=confirm]'); await wait('[role=switch]');
    // two replies are a choice: its own words on the start, and no button that asks first, unless something also goes out unseen
    const twice={at:'s1',kind:'double',label:'Donna answers here too',text:'Donna also answers here, so people may get two replies'};
    for(const more of [[],VIEWS.risky().risks]){
      await p.route('**/ui/flows/fl_leads01',r=>{const v=VIEWS.risky(); v.risks=[twice,...more]; return r.fulfill({json:v})},{times:1});
      await open('risky'); await wait('.fl-box:has-text("Donna answers here too")');
      assert.equal(await loc('.fl-box:has-text("Goes out without asking you")').count(),more.length);
      await click('[data-v=sentences]'); await wait('[data-line=s1] .cau:has-text("Donna answers here too")');
      await click('[data-fl=on]'); await wait('.fl-caution p:has-text("two replies")');
      assert.equal(await loc('.fl-caution p').count(),1+more.length); assert.equal(await loc('.fl-caution [data-fl=ask]').count(),more.length);
      if(more.length){await click('[data-fl=ask]'); await wait('[data-fl=undo]'); assert.deepEqual(writes().at(-1).body.op,{op:'ask',at:'a8'})}
      else await p.keyboard.press('Escape');
    }
  });
  const fail = (suffix,status=500) => p.route('**/ui/flows/fl_leads01'+suffix, r=>r.fulfill({status,json:{error:status===409?'Test teammate saved first.':'Could not save the change.'}}),{times:1});
  await t.test('no connection, failed draft and failed save keep the work, conflicts reload',async()=>{
    await p.route('**/ui/flows/fl_leads01',r=>r.abort(),{times:1}); await open('live','[data-fl=retry]'); await click('[data-fl=retry]'); await wait(score);
    await fail('/draft'); await click(job); await loc('textarea').fill('Keep me'); await click(apply); await wait('.fl-error:not(:empty)');
    assert.equal(await loc('textarea').inputValue(),'Keep me'); await click(apply); await gone(popup);
    await fail('/save'); await click('[data-fl=save]'); await wait('.fl-save-error'); await wait('.fl-save'); assert.equal(await loc(job).innerText(),'Keep me');
    await open('changed'); await fail('/save',409); await click('[data-fl=save]'); await wait('.toast:has-text("Test teammate")');
    await open('live'); await fail('/draft',409); await click(job); await loc('textarea').fill('Still here'); await click(apply);
    await wait('.fl-note:has-text("still here")'); assert.equal(await loc('textarea').inputValue(),'Still here'); await p.keyboard.press('Escape');
    await open('asks'); await fail('/runs/run_1/answer'); await loc('[data-reply]').fill('Try this'); await click('[data-choice=yes]'); await wait('.toast'); assert.equal(await loc('[data-reply]').inputValue(),'Try this');
  });
  await t.test('visible polls leave the open editor alone, hiding and leaving stop reads',async()=>{
    await p.clock.install(); await open('live'); await click(job); await wait(popup);
    await loc('textarea').fill('In the middle of an edit');
    const scroll = ()=>loc('.fl-body').evaluate(x=>x.scrollTop), top=await scroll(), n=d.requests.length;
    d.view.flow.name='Changed in chat';
    const received=p.waitForResponse(r=>r.url().endsWith(api)); await p.clock.fastForward(5100); await received;
    assert.equal(d.requests.length,n+1); assert.equal(await scroll(),top);
    assert.equal(await loc('textarea').inputValue(),'In the middle of an edit');
    await p.keyboard.press('Escape'); assert.ok(await loc(job).evaluate(x=>x===document.activeElement));
    await p.clock.fastForward(5100); await wait('h2:has-text("Changed in chat")');
    // the result of a try-out stays until it is closed, with the words that would have gone out
    await click('[data-fl=more]'); await click('.pop-item'); await click('.fl-apply'); await wait('.fl-would'); const tried=d.requests.length;
    assert.match(await loc('.fl-would').innerText(),/What would go out[\s\S]*WhatsApp to Example Customer[\s\S]*180 cm/); await inspect();
    await p.clock.fastForward(21000); assert.equal(d.requests.length,tried); assert.equal(await loc('.fl-would').count(),1);
    await click('.fl-would [data-fl=close]'); await gone('.fl-would'); assert.equal(d.requests.length,tried+1); await p.clock.fastForward(5100); await p.waitForTimeout(100); assert.ok(d.requests.length>tried+1,'reading goes on');
    await click('#hide'); const after=d.requests.length; await p.clock.fastForward(11000); assert.equal(d.requests.length,after);
    await click('#show'); await p.evaluate(()=>window.demo.leave()); await p.clock.fastForward(11000);
    assert.equal(d.requests.length,after); await gone('.fl-panel');
  });
  await t.test('phone and wide layouts',async()=>{
    for (const w of [375,390,420,480,860]) {
      await size(w,'dark'); await open('long'); assert.equal(await loc('[data-line]').count(),43); await inspect();
      await click('[data-v=picture]'); await inspect(); await click('[data-box=a40]'); await inspect();
      await open('live'); await click(job); await wait(popup); await inspect();
      assert.equal(await loc('.fl-pick.as-sheet').count(),w<=390?1:0); await p.keyboard.press('Escape');
      if (w<=390) {
        await click(score); await wait('.fl-pick.as-sheet'); await click('[data-delta="1"]'); await click(apply); await wait('.fl-save');
        assert.equal(await loc(score).innerText(),'80'); await click('[data-fl=save]'); await gone('.fl-save');
      }
      await open('changed'); await inspect(); await click('[data-fl=undo]'); await gone('.fl-save');
    }
  });
  if (shots) await t.test('review each fixture, sheet, failure, and chat at each width and theme',async()=>{
    mkdirSync(shots,{recursive:true});
    for (const w of [420,480,375]) for (const mode of ['light','dark']) {
      await size(w,mode);
      for (const s of ['list','empty','made','live','changed','tried','broken','asks','look','risky','apps','run','long','code','fix','wait','chat']) {
        await open(s);
        if (s==='fix') await loc('.fl-fix').scrollIntoViewIfNeeded();
        if (s==='apps') await loc('.fl-apps').scrollIntoViewIfNeeded();
        if (s==='risky') assert.equal(await loc('.fl-box .cau').innerText(),'Goes out without asking you');
        await photo(s,s==='chat');
        if (s==='live') { await loc('.fl-last').last().scrollIntoViewIfNeeded(); await photo('last'); }
        if (s==='risky') { await click('[data-fl=on]'); await wait('.fl-caution'); await photo('approval'); await p.keyboard.press('Escape'); }
        if (['made','live','run','broken','changed','risky','tried'].includes(s)) {
          await click('[data-v='+(['made','tried','risky'].includes(s)?'sentences':'picture')+']'); await photo(s+'-other');
        }
      }
      await open('live');
      assert.equal(await loc('[data-key=at]').innerText(),'08:00');
      for(const [kind,selector] of Object.entries(picks)){
        await click(selector); await wait(popup); await photo('pick-'+kind); await p.keyboard.press('Escape');
      }
      await fail('/draft'); await click(job); await loc('textarea').fill('Keep this edited instruction'); await click(apply); await wait('.fl-error:not(:empty)'); await photo('draft-error'); await p.keyboard.press('Escape');
      await open('changed'); await fail('/save'); await click('[data-fl=save]'); await wait('.fl-save-error'); await photo('save-error');
      let release; const hold = new Promise(resolve=>release=resolve);
      await p.route('**/ui/flows/fl_leads01',async r=>{await hold; await r.abort();},{times:1});
      await open('live','.fl-middle'); await photo('loading'); release(); await wait('[data-fl=retry]'); await photo('offline');
    }
  });
  assert.deepEqual(errors,[]);
});
