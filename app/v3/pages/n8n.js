// n8n (board "Apps9 aqeelOS Automations n8n", 21 Dec 2026): every agent has its own n8n space of workflows. The connection
// (address and owner sign-in), a table of spaces with who may use each, and a space panel to open it in n8n, give it to
// another agent or take it away. Before n8n is connected admins see the setup form; members see an empty state.
// Data (old front end n8n-page.js): GET /ui/n8n/status?agent=default ({reach, ready, base, user}); GET /ui/n8n/spaces
// ({spaces: agent, name, email, workflows, shared}, agents, canEdit, partial); POST /ui/n8n/share {space, agent, on};
// POST /ui/n8n/base {url}; POST /ui/n8n/owner {email, password}; POST /ui/n8n/open {agent} or {owner: true} ({url}).
// The new version (23 Dec 2026): the spaces first, the open space and the connection on the right; on a phone All Workflows is under the list.
// Sharing is on or off, so the board's middle level ("Can find its workflows") has no server side and is left out.
import { icon } from '../icons.js';
import { esc, n0, words } from '../fmt.js';
import { tag, btn, empty, sk, skHead, failBox } from '../ui.js';
import { arr, dot } from './lib.js';
import { brandLogo } from '../cues.js';
import { barBtns, kvCard, ring, visit } from './automations-ui.js';

const V = visit(); // this page's listeners on el and document, dropped on leaving

let pick = null; // the space open in the panel

export async function render(A, r, el) {
  const stop = V.start();
  await A.css('automations');
  const admin = A.isAdmin();
  A.bar('');
  el.innerHTML = skHead() + `<div class="au-grid"><div class="au-col"><div class="card">${Array.from({ length: 2 }, () => `<div class="au-sk-row">${sk(18)}${sk(50)}</div>`).join('')}</div><div class="card">${Array.from({ length: 5 }, () => `<div class="au-sk-row">${sk(30)}${sk(14)}${sk(20)}</div>`).join('')}</div></div></div>`;
  let st, sp;
  try { st = await A.ui('/n8n/status', { q: { agent: 'default' } }); } catch (e) { if (r.alive()) el.innerHTML = failBox('n8n', e); return; }
  if (!r.alive()) return;
  const open = async (body, b) => { const w = window.open('', '_blank'); const j = await A.act(b, () => A.ui('/n8n/open', { body })); if (j && /^https?:/.test(j.url)) w.location = j.url; else w?.close(); };

  // ---------- not connected: admins connect it here ----------
  if (!st.ready) {
    const f = { url: st.base || '', email: '', err: '', busy: false };
    const draw = () => {
      el.innerHTML = `<div class="head"><h2>n8n is not connected yet.</h2><p>${admin ? 'n8n runs workflows that call your agents, and your agents can build them. Connect it once, and every agent gets its own space.' : 'n8n runs workflows that call your agents. An admin connects it once for everyone.'}</p></div>
        <div class="au-grid"><div class="card">${admin ? `<div class="card-head">${brandLogo('n8n', 24)}<h3>Connect n8n.</h3>${st.reach?.ok === false ? tag('Not reached', 'cau') : tag('Needs the n8n account', 'cau')}</div><form class="card-body au-form" id="n8-f" novalidate>
          ${st.reach?.ok === false ? `<p class="au-err" role="status">${esc(dot(`aqeelOS could not reach n8n${st.base ? ' at ' + st.base : ''}${st.reach.error || st.reach.why ? '. ' + String(st.reach.error || st.reach.why).replace(/^./, c => c.toUpperCase()) : '. Nothing answered'}`))}</p>` : ''}
          <label class="field${f.err && f.errAt === 'url' ? ' bad' : ''}"><span>n8n address</span><input class="input" name="url" value="${esc(f.url)}" placeholder="https://n8n.example.com" inputmode="url" autocomplete="off">${f.err && f.errAt === 'url' ? `<small class="au-err">${esc(f.err)}</small>` : ''}</label>
          <div class="row2"><label class="field"><span>n8n account email</span><input class="input" name="email" type="email" value="${esc(f.email)}" placeholder="The email you sign in to n8n with" autocomplete="off"></label>
          <label class="field"><span>n8n account password</span><input class="input" name="password" type="password" autocomplete="new-password" placeholder="At least 8 characters"></label></div>
          <p class="card-note">If n8n has no account yet, aqeelOS makes this one. If it has one, use its email and password.</p>
          ${f.err && f.errAt !== 'url' ? `<p class="au-err" role="alert">${esc(f.err)}</p>` : ''}
          <div class="au-form-foot">${f.busy ? `<span class="au-wait" style="color:var(--blue)">${ring()}<span>Checking…</span></span>` : ''}<button class="btn btn-dark" type="submit"${f.busy ? ' disabled' : ''}>Connect</button></div></form>`
          : empty('No n8n spaces yet.', 'Ask an admin to connect aqeelOS to n8n on this page.', 'lock')}</div></div>`;
      el.querySelector('#n8-f')?.addEventListener('submit', connect);
    };
    const connect = async e => {
      e.preventDefault(); const fd = new FormData(e.target); f.url = String(fd.get('url') || '').trim(); f.email = String(fd.get('email') || '').trim(); const pw = String(fd.get('password') || '');
      f.err = ''; f.errAt = '';
      if (!/^https?:\/\/\S+$/.test(f.url)) { f.err = 'Write the whole address, starting with https://'; f.errAt = 'url'; draw(); return; }
      if (!f.email || !pw) { f.err = 'Write the n8n account email and password.'; draw(); return; }
      f.busy = true; draw();
      try {
        if (f.url !== st.base || st.reach?.ok === false) await A.ui('/n8n/base', { body: { url: f.url } });
        const s2 = await A.ui('/n8n/status', { q: { agent: 'default' } });
        if (s2.reach?.ok === false) { f.busy = false; f.err = 'Nothing answers at that address.'; f.errAt = 'url'; draw(); return; }
        await A.ui('/n8n/owner', { body: { email: f.email, password: pw } });
        A.toast('n8n is connected.'); render(A, r, el);
      } catch (x) { f.busy = false; f.err = x.message || 'It did not connect.'; draw(); }
    };
    draw();
    return;
  }

  // ---------- connected ----------
  if (admin && !A.phone()) A.bar(barBtns(A, [{ label: 'All Workflows', icon: 'external', act: 'all' }]));
  try { sp = await A.ui('/n8n/spaces'); } catch (e) { if (r.alive()) el.innerHTML = failBox('the n8n spaces', e); return; }
  if (!r.alive()) return;
  const spaces = arr(sp, 'spaces'), canEdit = sp.canEdit !== false && admin;
  const total = spaces.reduce((s, x) => s + (+x.workflows || 0), 0);
  const nm = s => s.name || `${A.agentName(s.agent)}'s space`;
  const users = s => [s.agent, ...(s.shared || []).filter(a => a !== s.agent)];
  let gone = false;
  const countOf = s => (s.workflows == null ? 'Workflows not counted yet' : n0(s.workflows) + (s.workflows === 1 ? ' workflow' : ' workflows'));
  const panel = s => `<div class="card"><div class="card-head"><div class="two" style="flex:1"><h3>${esc(nm(s).replace(/\.?$/, '.'))}</h3><small>${esc(countOf(s))}</small></div><button class="icbtn" type="button" data-act="x" aria-label="Close">${icon('x')}</button></div>${panelBody(s)}</div>`;
  const panelBody = s => `${kvCard([['Belongs to', esc(A.agentName(s.agent))], s.email ? ['n8n login', esc(s.email)] : null])}
      <div class="card-body au-form"><p class="au-txt">${esc(`Who can use ${nm(s)}.`)}</p>
        <div>${users(s).map(a => `<div class="au-row" style="padding-left:0;padding-right:0">${A.av(a, 24)}<span class="two"><span>${esc(A.agentName(a))}</span><small>${a === s.agent ? 'Its own space' : 'Can find and run its workflows'}</small></span>${a !== s.agent && canEdit ? `<button class="btn btn-ghost btn-sm" type="button" data-level="${esc(a)}" aria-haspopup="menu">${esc('Can use it')}${icon('down')}</button>` : ''}</div>`).join('')}</div>
        <div class="au-acts">${canEdit && A.agents.some(a => !users(s).includes(a)) ? `<button class="btn btn-sm" type="button" data-act="give">${icon('plus')}<span>Give It to Another Agent</span>${icon('down')}</button>` : ''}${btn('Open in n8n', { cls: 'btn-sm', icon: 'external', attrs: `data-open="${esc(s.agent)}"` })}</div></div>`;
  const draw = () => {
    const cur = spaces.find(s => s.agent === pick);
    el.innerHTML = `<div class="head"><h2>${spaces.length ? 'Every agent has its own n8n space.' : 'n8n is connected, and no space is ready yet.'}</h2><p>Each agent can find and run the workflows in its space.${spaces.length ? ' Click a row to see who can use it and to give it to other agents.' : ''}</p></div>
      ${gone ? `<div class="au-banner" data-tone="neg">${icon('warn')}<span>That n8n space is gone. Reload the page.</span><button class="btn btn-sm" type="button" data-act="reload">Reload</button></div>` : ''}
      ${sp.partial ? `<div class="au-banner">${icon('warn')}<span>Some spaces did not answer, so their counts are missing.</span></div>` : ''}
      <div class="au-grid"><div class="au-col">
        <div class="card"><div class="card-head"><h3>Spaces.</h3>${spaces.length ? `<span class="card-note">${esc(`${n0(spaces.length)} ${spaces.length === 1 ? 'space' : 'spaces'}, ${n0(total)} ${total === 1 ? 'workflow' : 'workflows'}`)}</span>` : ''}</div>
          ${spaces.length ? `<div class="tbl-wrap"><table class="tbl au-stack"><thead><tr><th>Space</th><th class="au-ph-hide">Belongs to</th><th>Who can use</th><th class="end">Workflows</th></tr></thead><tbody>${spaces.map(s => `<tr data-space="${esc(s.agent)}" tabindex="0"${s.agent === pick ? ' class="on"' : ''}><td class="st-main">${esc(nm(s).replace(/\.?$/, '.'))}</td><td class="au-ph-hide">${esc(A.agentName(s.agent))}</td><td class="st-full st-sub st-below">${A.phone() ? 'Used by ' : ''}${esc(users(s).map(A.agentName).join(', '))}</td><td class="end">${s.workflows == null ? '<span class="muted">Not counted yet</span>' : n0(s.workflows) + (A.phone() ? (s.workflows === 1 ? ' workflow' : ' workflows') : '')}</td></tr>`).join('')}</tbody></table></div><div class="card-foot"><span class="card-note">A new agent gets its own space within a few minutes.</span></div>${admin && A.phone() ? `<div class="card-foot">${btn('All Workflows', { icon: 'external', act: 'all', cls: 'au-wide' })}</div>` : ''}`
            : `<div class="card-body"><p class="au-txt muted">A new agent gets its own space within a few minutes.</p></div>`}</div>
      </div><div class="au-col au-n8-side">${cur && !A.phone() ? panel(cur) : ''}
        <div class="card"><div class="card-head">${brandLogo('n8n', 24)}<h3>The connection.</h3>${st.reach?.ok === false ? tag('Not reached', 'cau') : tag('Working', 'pos')}</div>${kvCard([['Address', esc(st.base || '')], ['n8n account', esc(st.user ? `Signed in as ${st.user.email || st.user}.` : 'Signed in.'), admin ? btn('Change', { cls: 'btn-sm', act: 'owner' }) : '']])}</div></div></div>`;
  };
  draw();
  const share = async (s, a, on, b) => {
    try { if (b) b.disabled = true; await A.ui('/n8n/share', { body: { space: s.agent, agent: a, on } }); }
    catch (e) { if (b) b.disabled = false; if (/gone|no such|not found/i.test(e.message || '')) { gone = true; draw(); } else A.toast(e.message || 'That did not work.', 'neg'); return; }
    s.shared = on ? [...new Set([...(s.shared || []), a])] : (s.shared || []).filter(x => x !== a);
    A.toast(on ? `${A.agentName(a)} can use ${nm(s)} now.` : `${A.agentName(a)} can no longer use ${nm(s)}.`);
    show();
  };
  const show = () => { if (!A.phone()) { draw(); return; } const s = spaces.find(x => x.agent === pick); if (!s) return; A.drawer({ title: esc(nm(s).replace(/\.?$/, '.')), sub: esc(countOf(s)), body: `<div class="au-sheet">${panelBody(s)}</div>`, onClose: () => { pick = null; } }); };
  const onClick = async e => {
    const t = e.target, act = t.closest('[data-act]')?.dataset.act;
    if (act === 'all') { open({ owner: true }, t.closest('button')); return; }
    if (act === 'x') { pick = null; draw(); return; }
    if (act === 'reload') { gone = false; render(A, r, el); return; }
    if (act === 'owner') { const v = await A.form({ title: 'Change the n8n account.', sub: 'aqeelOS signs in to n8n with this account to make and share spaces.', yes: 'Save', fields: [{ name: 'email', label: 'n8n account email', value: st.user || '', required: true }, { name: 'password', label: 'n8n account password', type: 'password', required: true }] }); if (v && await A.act(null, () => A.ui('/n8n/owner', { body: v }), 'Saved.') !== undefined) render(A, r, el); return; }
    const s = spaces.find(x => x.agent === pick);
    if (act === 'give' && s) { A.popover(t.closest('button'), A.agents.filter(a => !users(s).includes(a)).map(a => ({ label: A.agentName(a), av: A.av(a, 18), run: () => share(s, a, true) })), { alignLeft: true }); return; }
    const lv = t.closest('[data-level]'); if (lv && s) { A.popover(lv, [{ label: 'Can find and run its workflows', icon: 'check', on: true, run: () => {} }, '-', { label: 'No access', icon: 'lock', run: () => share(s, lv.dataset.level, false, lv) }]); return; }
    const op = t.closest('[data-open]'); if (op) { open({ agent: op.dataset.open }, op); return; }
    const row = t.closest('tr[data-space]'); if (row) { pick = row.dataset.space === pick && !A.phone() ? null : row.dataset.space; show(); }
  };
  V.on(el, 'click', onClick);
  const drawerClick = e => { if (A.phone() && e.target.closest('.drawer')) onClick(e); };
  V.on(document, 'click', drawerClick);
  V.on(el, 'keydown', e => { if (e.key === 'Enter' && e.target.matches('tr[data-space]')) e.target.click(); });
  document.querySelector('#bar-extra [data-act="all"]')?.addEventListener('click', e => open({ owner: true }, e.currentTarget));
  return stop;
}
