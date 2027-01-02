import test from 'node:test';
import assert from 'node:assert/strict';
import { runDetails, workspaceTab, fileCounts } from '../app/v3/pages/code-workspace.js';

test('Workspace shows the live plan and approval state without exposing markup or guessing usage', () => {
  const text = runDetails({model:'<model>', mode:'ask', plan:[{status:'inProgress',text:'<details>'}], waiting:true, waitReason:'approval', current:'Running', context:{pct:104}});
  assert.match(text, /Approve/);
  assert.match(runDetails({waiting:true,waitReason:'question'}), /Question/);
  assert.match(runDetails({waiting:true}), /Needs you/);
  assert.doesNotMatch(runDetails({waiting:true}), /approv/i);
  assert.doesNotMatch(text, /Running|model|<details>/);
  assert.match(text, /&lt;details&gt;/);
  assert.match(text, /100% context used/);
  assert.doesNotMatch(runDetails({model:'Model',context:{}}), /progress/);
  assert.match(runDetails({context:{pct:0}}), /0% context used/);
});

function fixture() {
  const cells = {}, calls = [], state = {model:'Example',mode:'ask'};
  const el = () => ({
    isConnected:true, parentNode:{hidden:false}, classList:{add(){}},
    querySelector(key) { return cells[key] ||= {}; },
    addEventListener(k,f) { this[k] = f; }, removeEventListener(k) { delete this[k]; },
  });
  const tools = el(), body = el();
  const ctx = { A:{me:{id:'a'}}, p:{id:'project', name:'Example', chats:[{id:'open'}, {id:'old', title:'Hidden', archived:true}]},
    pc:{id:'paired',name:'Project PC',on:true}, c:{id:'open'}, phone:true, overlay:true, git:{git:true,branch:'<release>',changed:2},
    chat:{workspace:()=>state, insertDraft(text,mode){ calls.push([text,mode]); return true; }, focus(){}},
    work: () => Promise.resolve([{path:'src/<entry>.js', before:'one', after:'two'},{path:'src/new.js',before:null,after:'file'}]),
    close:()=>calls.push('close'), open:(...args)=>calls.push(args) };
  const tab = workspaceTab(ctx,tools,body);
  const click = (cw,index) => body.click({target:{closest:()=>({dataset:{cw,index}})}});
  return {ctx,tab,click,body,cells,calls,state};
}
test('Workspace opens passively, lists changes without duplicate tabs, and every draft needs an explicit action', async () => {
  const {tab,cells,click,calls,body} = fixture();
  assert.deepEqual(calls, []);
  await Promise.resolve();
  assert.doesNotMatch(cells['.cw-git'].innerHTML,/data-cw="(?:terminal|files|browser|art)"|Command log/);
  assert.match(cells['.cw-device'].innerHTML,/Runs on Project PC · Paired/);
  assert.match(cells['.cw-files'].innerHTML,/2 changed files.*src\/&lt;entry&gt;\.js.*\+1.*−1/);
  click('file',0); assert.deepEqual(calls.shift(), ['changes','','src/<entry>.js']);
  assert.match(cells['.cw-git'].innerHTML,/&lt;release&gt;/);
  assert.equal(cells['.cw-runs'], undefined);
  assert.doesNotMatch(body.innerHTML + Object.values(cells).map(x => x.innerHTML).join(''), /Hidden|cw-runs|data-cw="(?:thread|new)"|>Chats</);
  assert.doesNotMatch(cells['.cw-device'].innerHTML,/Show project folder/);
  for (const [key,mode] of [['plan','plan'],['review','plan'],['test','ask']]) {
    click(key); const draft = calls.shift();
    assert.ok(draft[0].length); assert.equal(draft[1],mode); assert.equal(calls.shift(),'close');
  }
  tab.leave(); assert.equal(body.click,undefined);
});
test('Workspace stops offering drafts during work, approval, or sync and rejects stale device actions', () => {
  const {tab,ctx,cells,click,calls,state} = fixture();
  for (const k of ['current','waiting','synced']) {
    state[k]=true; tab.activity(); click('review'); assert.deepEqual(calls,[]); state[k]=false;
  }
  tab.activity(); click('review'); assert.equal(calls.shift()[1],'plan'); assert.equal(calls.shift(),'close');
  ctx.pc.denied=true; click('review'); ctx.pc.denied=false;
  ctx.pc.on=false; click('changes'); ctx.pc.on=true;
  ctx.p={id:'other'}; click('changes'); ctx.p={id:'project'};
  ctx.A.me={id:'other'}; click('review');
  assert.deepEqual(calls,[]);
});

test('line counts exclude unchanged lines and omit unknown, oversized or binary changes', () => {
  assert.match(fileCounts({before:'a\nb\nc',after:'a\nb\nd\nc'}), /\+1/);
  assert.match(fileCounts({before:'a\nb',after:null}), /−2/);
  assert.equal(fileCounts({before:'a',after:'a'}), '');
  assert.equal(fileCounts({before:'a',after:'b',skipped:'Binary file'}), '');
  assert.equal(fileCounts({before:'a\n'.repeat(500),after:'b\n'.repeat(500)}), '');
  assert.equal(fileCounts({path:'file'}), '');
});
test('non-Git versions open the selected file in its version, stale lists cannot overwrite it', async () => {
  const {tab,ctx,cells,click,calls} = fixture();
  ctx.git = {git:false}; ctx.versions = [{id:'v1',files:['new.js']}]; tab.changed();
  await Promise.resolve(); assert.match(cells['.cw-files'].innerHTML,/Latest version.*new.js/);
  assert.doesNotMatch(cells['.cw-files'].innerHTML,/entry/);
  click('file',0); assert.deepEqual(calls,[['changes','v1','new.js']]);
});
test('an overlay shares the live count and uses Workspace navigation back to the chat',()=>{
 const {ctx,tab,cells,click,calls}=fixture();
 ctx.A.needsNow=()=>({waits:[{},{}]});ctx.A.panelWaits();
 assert.equal(cells['[data-cw=waits]'].textContent,'2 waiting');
 ctx.navigate=href=>calls.push(href);ctx.A.openWaits=(_,go)=>go('question');
 click('waits');assert.deepEqual(calls,['question']);
 ctx.A.needsNow=()=>({waits:[]});ctx.A.panelWaits();
 assert.ok(cells['[data-cw=waits]'].hidden);tab.leave();assert.ok(!ctx.A.panelWaits);
});

test('Workspace shows a failed comparison and lets the person retry in Changes',async()=>{
 const {ctx,tab,cells,click,calls}=fixture();
 ctx.work=async()=>Object.assign([],{error:'<Missing base>'});tab.changed();
 await Promise.resolve();
 assert.match(cells['.cw-files'].innerHTML,/Could not compare files.*&lt;Missing base&gt;.*Retry/);
 click('changes');assert.deepEqual(calls,[['changes']]);
});
