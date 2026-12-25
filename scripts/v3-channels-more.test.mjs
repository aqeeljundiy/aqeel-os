// The Channels functions that only the classic design had (25 Dec 2026): who a channel belongs to, sharing it, one message to a person,
// reconnecting, a second number of the same agent, WhatsApp Business. Every call here goes to a stand-in; nothing reaches an engine.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { baseOf, extraNo, shortId, withExtras, needsSetup, moreRows, setOwner, moveSay, again, another, rename, dropExtra, sendOne } from '../app/v3/pages/channels-more.js';
import { cloudCheck, cloudSave, cloudBody, moreEnv, cloudDone } from '../app/v3/pages/channels-cloud.js';

const NAMES = { default: 'Donna', 'ads-bot': 'Ads Bot', fixer: 'Fixer' };
function app({ yes = true, answers = {}, form = null } = {}) {
  const log = [], asked = [], said = [];
  const call = (kind, path, o = {}) => { log.push([o.method || (o.body ? 'POST' : 'GET'), path, o.body, ...(o.q ? [o.q] : [])]); const a = answers[path]; if (a instanceof Error) throw a; return a ?? { ok: true }; };
  return { log, asked, said, agents: Object.keys(NAMES), agentName: a => NAMES[a] || a, agentTitle: () => '', av: () => '', mayEdit: () => true, closeDrawer: () => log.push(['close']), go: h => log.push(['go', h]),
    ui: async (p, o) => call('ui', p, o), h: async (p, ag, o) => call('h', ag + ' ' + p, o),
    act: async (b, fn, ok) => { try { const j = await fn(); if (ok) said.push(ok); return j; } catch (e) { said.push('failed: ' + e.message); } },
    confirm: async o => { asked.push(o); return yes; }, form: async () => form, toast: (t, tone) => said.push(tone ? tone + ': ' + t : t) };
}
const WA = { agent: 'default', id: 'whatsapp', state: 'connected' };

test('a second number is a row of its own, right under the first, and one that did not answer is not called unlinked', () => {
  const links = [{ name: 'default--whatsapp-3', agent: 'default', platform: 'whatsapp', n: 3, label: null }, { name: 'default--whatsapp-2', agent: 'default', platform: 'whatsapp', n: 2, label: 'Support line' }, { name: 'fixer--telegram-2', agent: 'fixer', platform: 'telegram', n: 2, label: null }];
  const rows = [WA, { agent: 'default', id: 'slack' }, { agent: 'default--whatsapp-2', id: 'whatsapp', state: 'connected' }];
  const got = withExtras(rows, links, ['fixer--telegram-2']);
  assert.deepEqual(got.map(c => [c.agent, c.id, c.n, c.own, !!c.unset]), [['default', 'whatsapp', undefined, undefined, false], ['default--whatsapp-2', 'whatsapp', 2, 'Support line', false], ['default--whatsapp-3', 'whatsapp', 3, '', true], ['default', 'slack', undefined, undefined, false]]);
  assert.equal(withExtras(rows, links).at(-1).agent, 'fixer--telegram-2', 'the first one missing: it still shows');
  assert.equal(withExtras([{ agent: 'default--whatsapp-2', id: 'whatsapp' }], [])[0].n, 2, 'the list of links did not load: the number comes from the name');
  assert.equal(baseOf('default--whatsapp-2'), 'default'); assert.equal(extraNo('default--whatsapp-12'), 12); assert.equal(extraNo('my-agent-2'), 0);
});

test('the name agents use for a second number is the server\'s own', () => {
  const src = fs.readFileSync(new URL('../app/relay.mjs', import.meta.url), 'utf8');
  const slug = Function(`return ${/const slug=(v=>.+?);\r?\n/.exec(src)[1]}`)(); // the line itself, so a change there is noticed here
  for (const l of ['Support line!', '  Toko #2 (Jogja) ', 'ÉTÉ', '!!', '']) assert.equal(shortId('whatsapp', 2, l), slug(l) || 'whatsapp-2', l);
  assert.equal(shortId('whatsapp', 2, 'Support line!'), 'support-line'); assert.equal(shortId('whatsapp', 2, ''), 'whatsapp-2'); assert.equal(shortId('whatsapp', 2, '!!'), 'whatsapp-2');
});

test('a refused login needs its setup, anything else is only started again', () => {
  for (const c of [{ needs_link: true }, { identity_error: 'x' }, { error: 'Telegram refused the bot token' }, { error: 'Logged out' }, { error: '401 Unauthorized' }]) assert.equal(needsSetup(c), true, JSON.stringify(c));
  for (const c of [{}, { error: 'Connection timed out' }, { error: 'socket hang up' }]) assert.equal(needsSetup(c), false, JSON.stringify(c));
});

test('the rows: all for an admin, only its connection for an owner, no save on sharing that did not load', () => {
  const acts = h => [...h.matchAll(/data-act="([a-z]+)"/g)].map(m => m[1]), x = { nm: 'WhatsApp', shares: {}, setup: '#', phone: '' };
  assert.deepEqual(acts(moreRows(app(), WA, { ...x, admin: true, owns: true })), ['owner', 'share', 'label', 'again', 'another']);
  assert.deepEqual(acts(moreRows(app(), WA, { ...x, admin: false, owns: true })), ['again']);
  assert.deepEqual(acts(moreRows(app(), WA, { ...x, admin: true, owns: true, shares: null })), ['owner', 'label', 'again', 'another']);
  assert.match(moreRows(app(), WA, { ...x, admin: true, owns: true, shares: null }), /did not load/);
  assert.deepEqual(acts(moreRows(app(), { agent: 'default--whatsapp-2', id: 'whatsapp', n: 2 }, { ...x, admin: true, owns: true })), ['rename', 'again'], 'a second number has no other owner and is not shared');
  assert.deepEqual(acts(moreRows(app(), { ...WA, moving: { to: 'fixer' } }, { ...x, admin: true, owns: true })), [], 'nothing to press while it moves');
  assert.match(moreRows(app(), WA, { ...x, admin: true, owns: true, shares: { 'default|whatsapp': { senders: ['ads-bot', 'fixer'], chat: '' } } }), /Ads Bot and Fixer/);
});

test('moving asks first, and a no changes nothing', async () => {
  const no = app({ yes: false }); let done = 0;
  await setOwner(no, WA, 'fixer', { nm: 'WhatsApp' }, false, () => done++);
  assert.equal(no.asked.length, 1); assert.deepEqual(no.log, []); assert.equal(done, 0);
  const A = app({ answers: { '/channels/move': { ok: true, pending: 'restart' } } });
  await setOwner(A, WA, 'fixer', { nm: 'WhatsApp' }, false, () => done++);
  assert.deepEqual(A.log, [['POST', '/channels/move', { platform: 'whatsapp', from: 'default', to: 'fixer' }]]); assert.equal(done, 1);
  assert.match(A.asked[0].body, /Every agent restarts/); assert.match(A.said[0], /once the replies in progress are finished/);
  assert.doesNotMatch(JSON.stringify(moveSay({ ok: true }, 'Fixer', 'WhatsApp')), /neg/); assert.equal(moveSay({ on: false }, 'Fixer', 'WhatsApp')[1], 'neg');
});

test('an agent with one of its own is never overwritten, nobody and back again are a pause', async () => {
  const A = app(); await setOwner(A, WA, 'fixer', { nm: 'WhatsApp' }, true, () => {});
  assert.deepEqual(A.log, []); assert.match(A.said[0], /has its own WhatsApp/);
  await setOwner(A, WA, null, { nm: 'WhatsApp' }, false, () => {}); await setOwner(A, { ...WA, paused: true }, 'default', { nm: 'WhatsApp' }, false, () => {});
  assert.deepEqual(A.log.map(x => x[2]), [{ agent: 'default', platform: 'whatsapp', on: false }, { agent: 'default', platform: 'whatsapp', on: true }]);
  A.log.length = 0; await setOwner(A, WA, 'default', { nm: 'WhatsApp' }, false, () => {}); await setOwner(A, { ...WA, paused: true }, null, { nm: 'WhatsApp' }, false, () => {});
  assert.deepEqual(A.log, []); assert.equal(A.said.slice(-2).every(s => /already/.test(s)), true, 'the same choice again still answers');
});

test('one message: nothing leaves before the yes, and the question names the person and the words', async () => {
  const m = { owner: 'default', platform: 'whatsapp', chat: '7', text: 'Hello there' }, name = () => 'Rina';
  const no = app({ yes: false }); await sendOne(no, null, m, 'Donna’s WhatsApp', name);
  assert.deepEqual(no.log, []); assert.match(no.asked[0].title, /Rina/); assert.match(no.asked[0].body, /Donna’s WhatsApp.*Hello there/);
  const A = app(); await sendOne(A, null, m, 'Donna’s WhatsApp', name);
  assert.deepEqual(A.log, [['POST', '/channels/send', { from: 'default', ...m }]]); assert.deepEqual(A.said, ['Sent to Rina']);
  for (const bad of [{ ...m, text: '' }, { ...m, chat: '' }]) { const B = app(); await sendOne(B, null, bad, 'x', name); assert.equal(B.asked.length + B.log.length, 0); assert.match(B.said[0], /^neg/); }
});

test('reconnecting the main agent asks first, because every agent pauses', async () => {
  const no = app({ yes: false }); assert.equal(await again(no, null, WA, 'WhatsApp'), false); assert.deepEqual(no.log, []);
  const A = app({ answers: { '/channels/reconnect': { ok: true, restarting: true, waiting: 2 } } }); assert.equal(await again(A, null, WA, 'WhatsApp'), true); assert.match(A.said[0], /2 replies/);
  const B = app(); await again(B, null, { agent: 'fixer--telegram-2', id: 'telegram' }, 'Telegram 2');
  assert.equal(B.asked.length, 0); assert.deepEqual(B.log[0][2], { agent: 'fixer--telegram-2', platform: 'telegram' }, 'a second bot is reconnected as itself');
});

test('a second number: added after a yes and opened to be linked, named and removed under its own name', async () => {
  const A = app({ answers: { '/channels/links': { name: 'default--whatsapp-2' } }, form: { v: '  Support line ' } });
  await another(A, null, WA, 'WhatsApp', '#/channels/channels');
  assert.deepEqual(A.log, [['POST', '/channels/links', { agent: 'default', platform: 'whatsapp' }], ['close'], ['go', '#/channels/channels/add/whatsapp/default--whatsapp-2']]);
  A.log.length = 0; const c = { agent: 'default--whatsapp-2', id: 'whatsapp', n: 2 };
  assert.equal(await rename(A, c, 'WhatsApp 2'), true); await dropExtra(A, null, c);
  assert.deepEqual(A.log, [['PUT', '/channels/links', { agent: 'default', name: c.agent, label: 'Support line' }], ['DELETE', '/channels/links', { agent: 'default', name: c.agent }]]);
  const no = app({ yes: false }); await another(no, null, WA, 'WhatsApp', '#'); assert.deepEqual(no.log, []);
});

test('WhatsApp Business: what is missing is said at its field, a saved value may stay empty', () => {
  assert.equal(cloudCheck({}, {})[0], 'phone_number_id'); assert.equal(cloudCheck({ phone_number_id: '+62 811', access_token: 'x' }, {})[0], 'phone_number_id');
  assert.equal(cloudCheck({ phone_number_id: '106540352242922' }, {})[0], 'access_token'); assert.equal(cloudCheck({ access_token: 'a b' }, { phone_number_id: true })[0], 'access_token');
  assert.equal(cloudCheck({}, { phone_number_id: true, access_token: true }), null);
  assert.deepEqual(moreEnv([{ key: 'WHATSAPP_CLOUD_ACCESS_TOKEN' }, { key: 'WHATSAPP_CLOUD_VERIFY_TOKEN' }, { key: 'WHATSAPP_CLOUD_APP_ID' }]).map(e => e.key), ['WHATSAPP_CLOUD_APP_ID'], 'nothing is asked twice');
});

test('WhatsApp Business: only what was typed is saved, a refused token saves nothing else, and the address shows with the check word', async () => {
  const A = app({ answers: { '/channels/wa-cloud': { ok: true, on: true, callback: 'https://x/hook', verify_token: 'w1' } } });
  const j = await cloudSave(A, 'fixer', { phone_number_id: '123456', access_token: '', app_secret: '' }, { WHATSAPP_CLOUD_APP_ID: '9' });
  assert.deepEqual(A.log, [['POST', '/channels/wa-cloud', { phone_number_id: '123456' }, { agent: 'fixer' }], ['PUT', 'fixer /messaging/platforms/whatsapp_cloud', { env: { WHATSAPP_CLOUD_APP_ID: '9' } }]]);
  assert.match(cloudDone(j), /https:\/\/x\/hook/); assert.match(cloudDone(j), /w1/);
  const B = app({ answers: { '/channels/wa-cloud': new Error('refused') } });
  await assert.rejects(cloudSave(B, 'fixer', { access_token: 'x' }, { A: '1' }), /refused/); assert.equal(B.log.length, 1);
  const C = app(); await cloudSave(C, 'fixer', { access_token: '' }, {}); assert.deepEqual(C.log.map(x => x[0]), ['GET'], 'nothing typed, nothing written');
  assert.doesNotMatch(cloudBody({ set: {} }, []), /Callback URL/, 'no address before there is a check word');
});
