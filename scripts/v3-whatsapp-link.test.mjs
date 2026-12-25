// Linking WhatsApp in the new design (25 Dec 2026): a link that works is never touched by opening the page, and whatever was set
// aside goes back when the person leaves. The engine's answers here have the names its own code uses (messaging.py).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { waLink, digits } from '../app/v3/pages/channels-wa.js';

function box({ connected = false, scanAfter = 2, kept = 'session.unlinked-1', status = null } = {}) {
  const log = [], said = []; let looks = 0;
  const api = {
    prepare: async replace => { log.push('prepare' + (replace ? ' replace' : '')); if (connected && !replace) throw Object.assign(new Error('This WhatsApp is connected'), { status: 409, body: { connected: true, account: { phone: '1' } } }); return { ok: true, kept }; },
    start: async mode => { log.push('start ' + mode); return { pairing_id: 'P1', status: 'starting' }; },
    status: async id => { log.push('look ' + id); if (status) return status(++looks); return ++looks >= scanAfter ? { pairing_id: id, status: 'connected', account_phone: '62811' } : { pairing_id: id, status: 'waiting', qr_payload: 'q' }; },
    cancel: async id => { log.push('cancel ' + id); },
    apply: async (id, b) => { log.push('apply ' + id + ' ' + b.mode); return { ok: true }; },
    restore: async (k, force) => { log.push('restore ' + k + (force ? ' force' : '')); },
  };
  const w = waLink(api, (s, d) => said.push([s, d]), { every: 1 });
  return { w, log, said, states: () => said.map(x => x[0]).filter((x, i, l) => x !== l[i - 1]) };
}

test('a number that is connected is left alone until replacing it is asked for', async () => {
  const b = box({ connected: true });
  await b.w.start({});
  assert.deepEqual(b.log, ['prepare'], 'the engine is not asked for anything');
  assert.deepEqual(b.states(), ['wait', 'connected']);
  await b.w.stop();
  assert.deepEqual(b.log, ['prepare'], 'leaving changes nothing either');
  await b.w.start({ replace: true });
  assert.equal(b.log[1], 'prepare replace');
});

test('a code, a scan, then switched on; leaving afterwards puts nothing back', async () => {
  const b = box();
  await b.w.start({ mode: 'bot' });
  assert.deepEqual(b.states(), ['wait', 'code', 'linked']);
  assert.ok(b.w.linked());
  await b.w.apply({ mode: 'self-chat' });
  await b.w.stop();
  assert.deepEqual(b.log, ['prepare', 'start bot', 'look P1', 'look P1', 'apply P1 self-chat']);
});

test('leaving before the scan stops the pairing and puts the old login back; after the scan it is forced back', async () => {
  const a = box({ scanAfter: 1e9 });
  const p = a.w.start({}); await new Promise(r => setTimeout(r, 20)); await a.w.stop(); await p;
  assert.deepEqual(a.log.slice(-2), ['cancel P1', 'restore session.unlinked-1']);
  assert.equal(a.log.filter(x => x.startsWith('restore')).length, 1, 'once');
  const b = box(); await b.w.start({}); await b.w.stop();
  assert.deepEqual(b.log.slice(-2), ['cancel P1', 'restore session.unlinked-1 force']);
});

test('starting again waits until the first try is put back', async () => {
  const b = box({ scanAfter: 1e9 });
  b.w.start({}); await new Promise(r => setTimeout(r, 10));
  b.w.start({}); await new Promise(r => setTimeout(r, 10)); await b.w.stop();
  const two = b.log.map((x, i) => [x, i]).filter(([x]) => x === 'prepare').map(x => x[1]), back = b.log.indexOf('restore session.unlinked-1');
  assert.equal(two.length, 2); assert.ok(back > two[0] && back < two[1], b.log.join(' > '));
});

test('an expired or refused code says so and puts things back; one missed answer does not end it', async () => {
  const e = box({ status: () => ({ status: 'expired' }) }); await e.w.start({});
  assert.deepEqual(e.states().at(-1), 'failed'); assert.ok(e.log.includes('restore session.unlinked-1'));
  const m = box({ status: n => { if (n === 1) throw new Error('blip'); return { status: 'connected' }; } }); await m.w.start({});
  assert.equal(m.states().at(-1), 'linked');
});

test('the page uses it: the engine is only reached through these steps, and the numbers are digits', () => {
  const s = fs.readFileSync(new URL('../app/v3/pages/channels.js', import.meta.url), 'utf8');
  assert.match(s, /prepare: replace => A\.ui\('\/channels\/whatsapp\/prepare', \{ body: \{ agent: ag, replace \} \}\)/);
  assert.match(s, /restore: \(kept, force\) => A\.ui\('\/channels\/whatsapp\/restore', \{ body: \{ agent: ag, kept, force \} \}\)/);
  assert.equal((s.match(/whatsapp\/onboarding\/start/g) || []).length, 1);
  assert.deepEqual(digits('+62 800-0000 0001, 6289876543210'), ['6280000000001', '6289876543210']);
});
