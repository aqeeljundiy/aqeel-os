// Abilities › Achievements (board apps10_aqeelos_abilities_achievements): badges the agent earned from its chats, Copper
// to Olympian. Data (the hermes-achievements plugin): GET /hapi/plugins/hermes-achievements/{achievements,
// recent-unlocks, scan-status}; Rescan History: POST .../rescan. Share draws the badge on a canvas (Copy, Download, Post on X).
import { icon } from '../icons.js';
import { esc, dm, when } from '../fmt.js';
import { head, card, btn, tag, empty, skHead, skLines, stats, chg, scopes } from '../ui.js';
import { bar, dot } from './lib.js';
import { agentPick, abAgent, ctl, wireCtl, line } from './abilities-kit.js';

const TIERS = [['Copper', '#b87333'], ['Silver', '#9aa3ad'], ['Gold', '#d4a017'], ['Diamond', '#4fc3f7'], ['Olympian', '#8e5cff']];
const COL = Object.fromEntries(TIERS);
const RANK = Object.fromEntries(TIERS.map(([t], i) => [t, i]));
const P = '/plugins/hermes-achievements';
const S = { f: 'all', tier: 'all', kind: 'all', pick: null };
const name = a => String(a.name || a.id).replace(/\.$/, '');

export async function render(A, r, el) {
  await A.css('abilities');
  const agent = abAgent(A), who = A.agentName(agent);
  const pick = agentPick(A, agent, a => { abAgent(A, a); S.pick = null; render(A, r, el); });
  const be = bar(A, { buttons: btn('Rescan History', { icon: 'refresh', act: 'rescan' }) });
  be.querySelector('[data-act="rescan"]').onclick = async e => { if (await A.act(e.currentTarget, () => A.h(P + '/rescan', agent, { method: 'POST', body: {} }), 'Reading old chats again.') !== undefined) render(A, r, el); };
  el.innerHTML = skHead() + `<div class="card">${skLines(2)}</div><div class="ac-grid">${`<div class="card">${skLines(3)}</div>`.repeat(8)}</div>`;
  let d, rec, scan;
  try { [d, rec, scan] = await Promise.all([A.h(P + '/achievements', agent), A.h(P + '/recent-unlocks', agent).catch(() => ({ unlocks: [] })), A.h(P + '/scan-status', agent).catch(() => null)]); }
  catch (e) { if (r.alive()) el.innerHTML = head('Achievements.', '') + (e.status === 404 ? card(null, empty('Achievements are not installed.', 'The achievements plugin adds badges. Install it on Plugins, Browse.', 'star', '', btn('Open Plugins', { href: A.href('abilities', 'plugins', 'browse') }))) : A.fail('the badges', e)); return; }
  if (!r.alive()) return;
  const all = (d.achievements || []).filter(a => a.state !== 'secret'), secret = (d.achievements || []).length - all.length;
  // one count everywhere (audit 21 Dec: 10 in the heading, 9 in the tabs): the badges you can see; secret ones apart
  const got = all.filter(a => a.unlocked), total = all.length;
  const week = (rec.unlocks || []).filter(u => Date.now() / 1000 - u.unlocked_at < 7 * 86400).length;
  const kinds = [...new Set(all.map(a => a.category).filter(Boolean))].sort();
  const ring = (a, sz = 56) => `<span class="ac-ring" style="--tier:${a.unlocked ? COL[a.tier] || 'var(--blue)' : 'var(--ring2)'};width:${sz}px;height:${sz}px">${icon(a.unlocked ? 'star' : 'lock')}</span>`;
  const sub = a => a.unlocked ? `${a.tier || 'Unlocked'}, ${when(a.unlocked_at)}` : a.next_threshold ? `${a.progress} of ${a.next_threshold}` : 'Locked';
  const badge = a => `<button type="button" class="ac-badge${a.unlocked ? '' : ' locked'}" data-badge="${esc(a.id)}">${ring(a)}<b>${esc(name(a))}</b><small>${esc(sub(a))}</small>${!a.unlocked && a.next_threshold ? `<span class="ac-bar"><i style="width:${a.progress_pct || 0}%"></i></span>` : ''}</button>`;
  const fbtn = (k, label, v) => `<button class="btn ab-pick" type="button" data-f="${k}" aria-haspopup="menu"><span>${label} ${esc(v === 'all' ? 'All' : v)}</span>${icon('down', 'chev')}</button>`;
  const paint = () => {
    const shown = all.filter(a => (S.f === 'all' || (S.f === 'got') === !!a.unlocked) && (S.tier === 'all' || a.tier === S.tier) && (S.kind === 'all' || a.category === S.kind));
    const sel = all.find(a => a.id === S.pick) || got.slice().sort((a, b) => b.unlocked_at - a.unlocked_at)[0];
    const running = scan && ['running', 'scanning'].includes(scan.state);
    el.innerHTML = head(esc(all.length ? `${who} has unlocked ${got.length} of ${total} badges.` : `${who} has no badges yet.`), esc(`Badges come from the work in ${who}’s chats, from Copper up to Olympian.${secret ? ` ${secret === 1 ? 'One more is secret' : secret + ' more are secret'} until it unlocks.` : ''} Rescan History reads every old chat again after a new badge is added.`)) + ctl(pick.html)
      + (all.length ? stats([{ k: 'Unlocked', v: `${got.length} of ${total}` }, { k: 'Gold or higher', v: String(got.filter(a => RANK[a.tier] >= 2).length) }, { k: 'Last 7 days', v: String(week), chg: week ? chg('+' + week, 'pos') : '' }, { k: 'Secret badges', v: String(secret) }]) : '')
      + (running ? card(null, `<div class="ac-scan"><span>${esc(`Reading old chats again${scan.done != null && scan.total ? `, ${scan.done} of ${scan.total}` : ''}.`)}</span><span class="ac-bar"><i style="width:${scan.total ? Math.round(scan.done / scan.total * 100) : 10}%"></i></span></div>`) : '')
      + (!all.length ? card(null, empty('No badges yet.', `Rescan History reads ${esc(who)}’s chats and unlocks what was earned.`, 'star')) : `<div class="ac-side"><div class="stack">
        <div class="tools-row">${scopes('acf', [['all', 'All', all.length], ['got', 'Unlocked', got.length], ['locked', 'Locked', all.length - got.length]], S.f)}<span class="grow"></span>${fbtn('tier', 'Tier', S.tier)}${kinds.length > 1 ? fbtn('kind', 'Kind', S.kind) : ''}</div>
        ${shown.length ? `<div class="ac-grid">${shown.map(badge).join('')}</div>` : card(null, empty('No badge matches.', 'Pick another tier or kind.', 'filter'))}</div>
        <div class="stack">${got.length ? card('Recently unlocked.', `<div class="ch-rows">${got.slice().sort((a, b) => b.unlocked_at - a.unlocked_at).slice(0, 4).map(a => line(ring(a, 28), esc(name(a) + '.'), esc(`${a.tier || 'Unlocked'}, ${when(a.unlocked_at)}.`), '', `data-badge="${esc(a.id)}"`)).join('')}</div>`, { flush: true }) : ''}
        ${card('The tiers, lowest first.', `<div class="ac-tiers">${TIERS.map(([t, c]) => `<div class="ac-tier"><i style="box-shadow:inset 0 0 0 3px ${c}"></i><span>${t}</span><small>${got.filter(a => a.tier === t).length} unlocked</small></div>`).join('')}</div>`)}
        ${sel ? card(esc(`${name(sel)}, ${sel.unlocked ? sel.tier || 'unlocked' : 'locked'}.`), `<div class="ac-share"><div class="ac-share-pic">${ring(sel, 48)}<b>${esc(`${name(sel)}, ${sel.tier || 'locked'}.`)}</b><small>${esc(dot(sel.criteria || sel.description || ''))}</small></div>
          <p class="ch-quiet">${esc(dot(sel.description || ''))}${sel.unlocked_at ? ` Unlocked ${esc(dm(sel.unlocked_at))}.` : ''}</p>
          ${sel.unlocked ? `<div class="ab-foot">${btn('Copy', { act: 'copy' })}${btn('Download', { act: 'dl' })}${btn('Post on X', { kind: 'dark', act: 'x' })}</div>` : ''}</div>`) : ''}</div></div>`);
  };
  const paint0 = paint; const paintW = () => { paint0(); wireCtl(el, { pick }); };
  paintW();
  const picture = async a => {
    const c = document.createElement('canvas'); c.width = 1200; c.height = 630; const g = c.getContext('2d');
    await document.fonts?.ready;
    g.fillStyle = '#0b1220'; g.fillRect(0, 0, 1200, 630);
    g.lineWidth = 12; g.strokeStyle = COL[a.tier] || '#2f6bff'; g.beginPath(); g.arc(600, 230, 90, 0, Math.PI * 2); g.stroke();
    g.fillStyle = '#fff'; g.textAlign = 'center'; g.font = '500 56px Inter, sans-serif'; g.fillText(`${name(a)}, ${a.tier}.`, 600, 430);
    g.fillStyle = '#ffffffb3'; g.font = '32px Inter, sans-serif'; g.fillText(`${who}, aqeelOS.`, 600, 490);
    return new Promise(res => c.toBlob(res, 'image/png'));
  };
  el.onclick = async e => {
    const s = e.target.closest('[data-scope="acf"] [data-v]'); if (s) { S.f = s.dataset.v; paintW(); return; }
    const f = e.target.closest('[data-f]');
    if (f) { const k = f.dataset.f, opts = k === 'tier' ? TIERS.map(t => t[0]) : kinds; return A.popover(f, ['all', ...opts].map(v => ({ label: v === 'all' ? 'All' : v, on: S[k] === v, run: () => { S[k] = v; paintW(); } }))); }
    const b = e.target.closest('[data-badge]'); if (b) { S.pick = b.dataset.badge; paintW(); el.querySelector('.ac-share')?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); return; }
    const a = all.find(x => x.id === S.pick) || got.slice().sort((x, y) => y.unlocked_at - x.unlocked_at)[0];
    const act = e.target.closest('[data-act]')?.dataset.act; if (!act || !a) return;
    if (act === 'x') return window.open('https://x.com/intent/post?text=' + encodeURIComponent(`${who} unlocked ${name(a)}, ${a.tier}, on aqeelOS.`), '_blank', 'noopener');
    const blob = await picture(a);
    if (act === 'dl') { const u = URL.createObjectURL(blob); const l = document.createElement('a'); l.href = u; l.download = `${a.id}.png`; l.click(); setTimeout(() => URL.revokeObjectURL(u), 2000); }
    if (act === 'copy') { try { await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]); A.toast('Picture copied.'); } catch (er) { A.toast('This browser cannot copy pictures. Use Download.', 'neg'); } }
  };
}
