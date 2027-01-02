import { readFileSync } from 'node:fs';
import test from 'node:test';
import assert from 'node:assert/strict';
globalThis.localStorage = {getItem:()=>null};
const { activeModel, modelLimit, limitWindow } = await import('../app/v3/pages/code-usage.js');

const now = Date.UTC(2026,6,4,10), resets = now+7200000;
const week = {used:72,resets}, usage = {session:{used:21,resets}, week, opus:{used:92,resets}};
const own = {id:'mine',label:'Personal',usageAt:now-120000,usage};
const models = {route:{test:{entry:'claude:mine',provider:'source'}},accounts:[own,{...own,id:'other',label:'Other',usage:{week:{used:95}}}],groups:[{next:'claude:other'}]};
const choice = {provider:'aqeelos',id:'source::opus-5'};
const last = {provider:'aqeelos',model:choice.id,account:'Personal (aqeelOS Models)'};

test('the routed or reported account identifies the limit, including the most used applicable window',()=>{
 const current = activeModel({choice,agent:'test'},last,false);
 const limit = modelLimit(current,models,{},now);
 assert.equal(current.label,'Selected');assert.equal(limit.who,'Personal');
 assert.match(limit.summary,/92% used · Resets .* · Read /);
 assert.equal(limit.lines.length,3);
 assert.match(limit.short,/^Model week 92% used · Resets /,'close to the limit, the reset stands beside it');
 assert.equal(modelLimit({...current,model:'source::haiku-5'},models,{},now).short,'Week 72% used');
 assert.equal(modelLimit(current,null,{},now).short,'','an unknown reading takes no room beside the message box');
 assert.equal(modelLimit({...current,model:'source::sonnet-5'},models,{},now).lines.length,2);
 const live=activeModel({choice,liveModel:'sonnet-5',liveAccount:'Other'},last,true);
 assert.match(modelLimit(live,models,{},now).summary,/Other · Week · 95% used · Reset unknown/);
 assert.equal(modelLimit({...current,model:'different::opus-5'},models).who,'Account unknown');
 assert.equal(modelLimit({...current,model:'default'},models,{},now).who,'Personal');
});
test('a prior reply, duplicate labels, a pool suggestion and another provider never stand in for the selected account',()=>{
 const prior=activeModel({choice},last,false);
 assert.equal(prior.label,'Last reply');
 assert.equal(modelLimit(prior,models,{},now).who,'Personal');
 const next=activeModel({choice:{...choice,id:'other::opus-5'}},last,false);
 assert.equal(next.label,'Selected');
 assert.equal(modelLimit(next,models,{},now).who,'Account unknown');
 assert.match(modelLimit(prior,{accounts:[own,{...own,id:'collision'}]}, {},now).summary,/Limit and reset unknown/);
 assert.match(modelLimit(prior,null,{one:{provider:'codex',account:'Personal',windows:[week]}},now).summary,/Limit and reset unknown/);
 assert.match(modelLimit({provider:'codex',account:'Local'},null,{one:{provider:'codex',account:'Local',at:now,windows:[{label:'5 hours',usedPercent:0,resetsAt:resets}]}},now).summary,/0% used · Resets .* · Read /);
 assert.equal(activeModel({},last,false),null);
});
test('missing or expired readings are unknown and a genuine zero still counts',()=>{
 assert.equal(limitWindow({used:100,resets:now},now).usage,'Usage unknown');
 assert.equal(limitWindow({used:null},now).usage,'Usage unknown');
 assert.equal(limitWindow({usedPercent:0},now).usage,'0% used');
 assert.equal(limitWindow({resets:'invalid'},now).when,'Reset unknown');
 assert.match(modelLimit(last,null).summary,/Last read unknown/);
});

test('the next picker limit follows the selected agent, never a live or previous account',async()=>{
 const {nextModel}=await import('../app/v3/pages/code-usage.js');
 const info={choice,agent:'test',liveModel:'other',liveAccount:'Other'};
 assert.equal(modelLimit(nextModel(info),models,{},now).short,'');
 const ref=nextModel({...info,nextAgent:'test'});
 assert.equal(ref.label,'Next');assert.equal(ref.model,choice.id);
 assert.equal(modelLimit(ref,models,{},now).who,'Personal');
 assert.equal(nextModel({}),null);
});

test('a reported running account has its own usage and never supplies a missing next account', async () => {
 const { nextModel } = await import('../app/v3/pages/code-usage.js');
 const info = { choice, liveModel: 'source::opus-5', liveAccount: last.account };
 const running = modelLimit(activeModel(info, null, true), models, {}, now);
 assert.match(running.summary, /Personal · Model week · 92% used · Resets .+ · Read /);
 const next = modelLimit(nextModel(info), models, {}, now);
 assert.equal(next.who,'Account unknown');assert.equal(next.short,'');
});

test('chat totals and last plan come only from this project and chat on the queried computer', async () => {
  const { chatUsage } = await import('../app/v3/pages/code-usage.js');
  const here = { projectId: 'one', chatId: 'thread', ...last };
  const data = { lines: [
    { ...here, time: 2, input: 10, cachedInput: 12, cacheWrite: 3, output: 4, reasoning: 7 },
    { ...here, time: 1, input: 2, account: 'Other' },
    { ...here, time: 3, chatId: 'another', input: 100, account: 'Other' },
    { ...here, time: 4, projectId: 'two', output: 200, account: 'Other' },
  ] };
  const usage = chatUsage(data, 'one', 'thread', { choice, nextAgent: 'test', context: { pct: 0 } });
  assert.equal(usage.tokens, 38);
  assert.equal(usage.context, 0);
  assert.equal(usage.ref.account, last.account);
  assert.equal(chatUsage(null, 'one', 'thread', {}).tokens, null);
  assert.equal(chatUsage(data, 'one', undefined, {}).tokens, 0);
  assert.equal(chatUsage(data, 'one', 'new', { choice, nextAgent: 'test' }).ref, null);
});

test('a running chat uses its reported plan even when its last reply and next agent disagree', async () => {
  const { chatUsage } = await import('../app/v3/pages/code-usage.js');
  const data = { lines: [{ projectId: 'one', chatId: 'thread', ...last, time: 1 }] };
  const info = { current: 'Working', choice, liveModel: choice.id, nextAgent: 'test', context: { pct: 42 } };
  const usage = chatUsage(data, 'one', 'thread', { ...info, liveAccount: 'Other' });
  assert.equal(usage.context, 42);
  assert.equal(modelLimit(usage.ref, models, {}, now).windows[0].left, '5% left');
  const unknown = chatUsage(data, 'one', 'thread', info);
  assert.deepEqual(modelLimit(unknown.ref, models, {}, now).windows, []);
  assert.equal(chatUsage(data, 'one', 'thread', {}).context, null);
  assert.equal(limitWindow({ used: 100, resets }, now).left, '0% left');
  assert.equal(limitWindow({ used: 0, resets }, now).left, '100% left');
  assert.equal(limitWindow({ used: 24, resets: now }, now).left, null);
});

test('Code settings: few rows at first, every setting still there, and usage one press or key away', () => {
  const src = name => readFileSync(new URL('../app/v3/pages/' + name, import.meta.url), 'utf8'), set = src('code-settings.js'), thread = src('code-thread.js');
  const [daily, rest] = set.slice(set.indexOf('function rows(pc)'), set.indexOf('const pcRow =')).split('const left = [');
  const has = (part, k) => new RegExp(`(?:press|sw|sm)\\([^\\n]*'${k}'|data-do="${k}"`).test(part), own = set.split('const local = ')[1].split('function rows')[0], DO = set.slice(set.indexOf('const DO = {')).split('\n  };')[0];
  const all = 'who model mode style sendkey size instructions memory memoryOn prompts ds tools helpers hooks web fast apps grants sites browser add check github dokploy secrets editor'.split(' ');
  for (const k of all) { assert.ok(has(daily, k) || has(rest, k) || has(own, k), k + ' has a row'); assert.match(DO, new RegExp(`\\b${k}(?:\\(pc, b\\)|:)`)); }
  for (const k of ['who', 'model', 'mode', 'style', 'instructions', 'memory']) assert.ok(has(daily, k), k);
  assert.ok(!has(daily, 'tools') && !has(daily, 'dokploy')); assert.match(set, /only \? only\.includes\(name\) : more\(\) \|\| !REST\.includes\(name\)/);
  assert.match(thread, /if \(n === 'usage'\) return host\.querySelector\('\.cn-limit'\)\?\.click\(\)/); assert.match(thread, /is\('U'\)/);
  assert.match(src('code-actions.js'), /label: 'Usage', icon: 'chart', run: o\.usage/);
});
