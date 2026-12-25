// The Tebar webhook of one agent (25 Dec 2026, from the classic design's tebar.js): the address to give Tebar, the secret
// Tebar shows once (never shown back here), and which events it passes on. Opened from the Tebar app's panel on Connections.
// Data: GET, POST {agent, secret?, events?} and DELETE /ui/tebar/hook.
import { icon } from '../icons.js';
import { esc, ago, alone } from '../fmt.js';
import { btn, tag, toggle, skLines, note, field } from '../ui.js';
import { drawerOf, line, copyRow, wireCopy, guide } from './abilities-kit.js';

export const isTebar = x => x?.kind === 'mcp' && x.type === 'app' && !x.own && (x.logo === 'tebar.app' || /^tebar(\b|[-_])/i.test(String(x.id || '')));
const MAIN = ['post.failed', 'account.expired', 'account.disconnected', 'comment.created', 'message.received'];

export async function tebarHook(A, agent) {
  const who = A.agentName(agent);
  const dr = drawerOf(A, { title: 'Tebar webhook', sub: esc(`Tebar tells ${who} when a post fails, an account needs a new sign-in, or a comment comes in`), label: 'Tebar webhook', body: skLines(6) });
  const body = dr.querySelector('.drawer-body'), foot = dr.querySelector('.drawer-foot'), url = '/tebar/hook';
  let v, all = false;
  const row = e => line('', esc(e.words), '', toggle(v.events.includes(e.id), `data-ev="${esc(e.id)}"`, e.words));
  const paint = () => {
    const main = v.all.filter(e => MAIN.includes(e.id)), rest = v.all.filter(e => !MAIN.includes(e.id)), recent = (v.recent || []).slice(0, 5);
    body.innerHTML = `<div class="ab-form">${v.reach?.ok ? '' : note(esc(alone(v.reach?.why || 'Tebar cannot reach this address yet')), 'warn', 'cau')}
      ${guide([{ title: 'Add a webhook in Tebar', say: 'Open Integrasi, turn on Developer mode, then press Tambah webhook' },
    { title: 'Paste this address there', body: copyRow('Address', v.url) },
    { title: v.hasSecret ? 'The secret is saved' : 'Paste the secret Tebar shows', say: v.hasSecret ? 'Paste a new one only when you made a new webhook' : 'Tebar shows it once. It starts with whsec_', body: field({ name: 'secret', label: 'Secret', type: 'password', placeholder: v.hasSecret ? 'Saved. Paste a new one to replace it' : 'whsec_' }) + `<div>${btn('Save the Secret', { act: 'save', cls: 'btn-sm', attrs: 'disabled' })}</div>` }])}
      <h4 class="ch-sub">Tell ${esc(who)} when</h4><div class="ch-rows">${main.map(row).join('')}${all ? rest.map(row).join('') : ''}</div>
      ${rest.length ? `<div>${btn(all ? 'Show Fewer' : `Show ${rest.length} More`, { kind: 'ghost', act: 'all' })}</div>` : ''}
      ${recent.length ? `<h4 class="ch-sub">Last events</h4><div class="ch-rows">${recent.map(x => line(`<span class="icbox">${icon('bell')}</span>`, esc(v.all.find(e => e.id === x.type)?.words || x.type), esc(ago(x.at / 1000)), x.picked ? '' : tag('Not picked', 'grey'))).join('')}</div>` : v.set ? '<p class="ch-quiet">Nothing came from Tebar yet. Press Test on the webhook in Tebar.</p>' : ''}</div>`;
    foot.innerHTML = `${v.set ? btn('Remove', { kind: 'danger-ghost', act: 'rm' }) : ''}<span class="grow"></span>${btn('Done', { kind: 'dark', attrs: 'data-close' })}`;
  };
  try { v = await A.ui(url, { q: { agent } }); } catch (e) { body.innerHTML = A.fail('the Tebar webhook', e); return; }
  paint(); wireCopy(A, dr);
  dr.oninput = e => { if (e.target.name === 'secret') body.querySelector('[data-act="save"]').disabled = !e.target.value.trim(); };
  dr.onclick = async e => {
    const t = e.target.closest('[data-ev]');
    if (t) {
      const on = t.getAttribute('aria-checked') !== 'true', events = on ? [...v.events, t.dataset.ev] : v.events.filter(x => x !== t.dataset.ev);
      if (!events.length) return A.toast('Keep one event on, or remove the webhook', 'neg');
      t.setAttribute('aria-checked', on);
      const j = await A.act(t, () => A.ui(url, { body: { agent, events } }), 'Saved');
      if (j) v = j; else t.setAttribute('aria-checked', !on);
      return;
    }
    const b = e.target.closest('[data-act]'); if (!b) return;
    if (b.dataset.act === 'all') { all = !all; paint(); }
    if (b.dataset.act === 'save') { const secret = body.querySelector('[name="secret"]').value.trim(), j = secret && await A.act(b, () => A.ui(url, { body: { agent, secret } }), 'The secret is saved'); if (j) { v = j; paint(); } }
    if (b.dataset.act === 'rm' && await A.confirm({ title: 'Remove the Tebar webhook?', body: `${who} no longer hears from Tebar. Delete the webhook in Tebar too.`, yes: 'Remove' })) { const j = await A.act(b, () => A.ui(url, { method: 'DELETE', body: { agent } }), 'Removed. Delete the webhook in Tebar too'); if (j !== undefined) { v = await A.ui(url, { q: { agent } }).catch(() => v); paint(); } }
  };
}
