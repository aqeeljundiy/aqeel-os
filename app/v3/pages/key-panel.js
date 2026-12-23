// Replace Key (board "The Replace Key panel", 23 Dec 2026): one panel, opened on the page where the broken key shows. It names
// every agent that holds the same key, so nobody is surprised, and Save and Run Again repairs a failed schedule in one step.
// Data: /ui/keys/identity (each key by name and value, with the agents that hold it), PUT /hapi/env for each of those agents,
// then the schedule's own trigger. Admins only, like Keys and secrets.
import { esc, words, wordsLow } from '../fmt.js';
import { btn, tag, field, kv } from '../ui.js';
import { lower, dot } from './lib.js';
import { nice } from './keys.js';

const WORDS = k => lower(k).split('_').filter(w => w.length > 2 && !/^(api|key|token|secret|the)$/.test(w));
// which key a failure means: a refused one of this agent whose name or service the failure says; else its only refused one
export function keyOf(items, agent, why) {
  const bad = items.filter(x => x.status === 'rejected' && (x.agents || []).includes(agent)), s = lower(why);
  const said = bad.filter(x => (x.service && s.includes(lower(x.service))) || WORDS(x.name).some(w => s.includes(w)));
  return said.length === 1 ? said[0] : !said.length && bad.length === 1 ? bad[0] : null;
}
export const keyName = x => { const n = String(x.note?.name || nice(x.name)); return / (key|token)$/i.test(n) ? n : n + ' key'; };
const list = l => (l.length < 2 ? l.join('') : l.slice(0, -1).join(', ') + ' and ' + l[l.length - 1]);

// from a button: <a href="…/keys/<agent>/replace" data-replace="<agent>" data-why="<its words>" data-again="<agent>|<schedule id>">
// data-key="<key name>" when the page knows it. With no key found it goes to the page where every key stands.
export async function openKey(A, a) {
  const agent = a.dataset.replace, items = await A.ui('/keys/identity').then(j => j.items || [], () => []);
  const x = a.dataset.key ? items.find(i => i.name === a.dataset.key && (i.agents || []).includes(agent)) : keyOf(items, agent, a.dataset.why);
  if (!x) return A.go(a.getAttribute('href'));
  return keyPanel(A, { x, agent, why: a.dataset.why, again: a.dataset.again });
}
export function keyPanel(A, { x, agent, why = '', again = '', done }) {
  const who = (x.agents || []).filter(i => A.agents.includes(i)), n = who.length, name = keyName(x), [ra, rid] = again.split('|');
  const old = /expired/i.test((x.detail || '') + why) ? 'Expired' : 'Not working', last = x.last4 ? `It ends in ${esc(x.last4)}.` : 'It is set.';
  const yes = rid ? 'Save and Run Again' : 'Save Key';
  const d = A.drawer({ title: `Replace the ${esc(name)}.`, sub: esc(why ? dot(why.replace(/^./, c => c.toUpperCase())) : x.status === 'rejected' ? 'The service refused the key that is in use now.' : 'The new key takes the place of the one in use now.'),
    body: `<form class="kp" id="kp">${field({ name: 'value', label: 'New key', type: 'password', placeholder: 'Paste the new key', hint: 'It is kept on the AI box and never shown in full again.', attrs: 'required' })}
      ${kv([['Key in use now', `${last}${x.status === 'rejected' ? ' ' + tag(old, 'neg') : ''}`]])}
      <div><p class="nd-t">${words(n)} ${n === 1 ? 'agent uses' : 'agents use'} this key.</p><div class="kp-who">${who.map(i => `<span>${A.av(i, 24)}<span>${esc(A.agentName(i))}</span></span>`).join('')}</div></div>
      <p class="note" data-tone="grey">${n === 1 ? `Saving replaces the key for ${esc(A.agentName(who[0]))}.` : `Saving replaces the key for all ${wordsLow(n)}.`}${rid ? ` ${esc(A.agentName(ra))} then runs the schedule again.` : ''}</p></form>`,
    foot: `<span class="grow"></span>${btn('Cancel', { attrs: 'data-close' })}${btn(yes, { kind: 'dark', attrs: 'data-kp disabled' })}` });
  const f = d.querySelector('#kp'), go = d.querySelector('[data-kp]'), inp = f.elements.value;
  inp.addEventListener('input', () => { go.disabled = !inp.value.trim(); }); inp.focus();
  const save = async () => {
    const value = inp.value.trim(); if (!value || go.classList.contains('busy')) return;
    const bad = [];
    const ok = await A.act(go, async () => {
      for (const i of who) await A.h('/env', i, { method: 'PUT', body: { key: x.name, value } }).catch(() => bad.push(A.agentName(i)));
      if (bad.length === who.length) throw new Error('The key was not saved. Try again.');
      return true;
    });
    if (!ok) return;
    A.closeDrawer();
    if (bad.length) A.toast(`The key is saved, but not for ${list(bad)}. Open Keys and secrets to try again.`, 'neg');
    else if (rid) await A.act(null, () => A.h(`/cron/jobs/${encodeURIComponent(rid)}/trigger`, ra, { body: {} }), 'The key is saved, and the schedule runs again now.');
    else A.toast('The key is saved.');
    // ask the service about the new key at once, so the page does not call it refused until the next round of checks
    const now = await A.ui('/keys/identity').then(j => (j.items || []).find(i => i.name === x.name && i.id !== x.id && (i.agents || []).includes(agent)), () => null);
    if (now) await A.ui('/keys/identity/check', { method: 'POST', body: { id: now.id } }).catch(() => {});
    if (done) done(); else A.go(location.hash);
  };
  go.onclick = save; f.onsubmit = e => { e.preventDefault(); save(); };
  return d;
}
