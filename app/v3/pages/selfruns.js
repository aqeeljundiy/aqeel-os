// Runs itself (board "Apps9 aqeelOS Automations Runs itself", 21 Dec 2026): agents that start a run on their own when a
// trusted person asks from a chat app, each with a daily limit. Paused agents, what runs now, each agent's limit and
// switch, the trusted people, recent runs; on the right the code that adds a person, an agent's limits, a run's details
// and who was refused lately. Admins only.
// Data (old front end self-runs-page.js): GET /ui/self-runs ({agents, codes, trusted, recent, refused});
// GET /ui/self-runs/run?id=; POST /ui/self-runs/settings {agent, on} or {agent, cap, cron, chat}, /resume {agent},
// /stop {id}, /code {name} ({code, exp}), /code/cancel {code}, /untrust {id}. There is no per-agent time limit (every
// run may take 25 minutes), so the board's "Time limit" column shows where an agent may start from instead.
import { icon } from '../icons.js';
import { esc, words, wordsLow, clock, dm, t as tms } from '../fmt.js';
import { tag, btn, toggle, empty, sk, skHead, failBox, avatar } from '../ui.js';
import { arr, wireSwitch, dot } from './lib.js';
import { brandLogo } from '../cues.js';
import { barBtns, ring, kvCard, visit, msOf } from './automations-ui.js';

const V = visit(); // this page's listeners on el and document, dropped on leaving

const STATE = { waiting: ['Waiting', 'grey'], running: ['Running', 'blue'], ok: ['Finished', 'pos'], done: ['Finished', 'pos'], failed: ['Failed', 'neg'], timeout: ['Ran out of time', 'cau'], stopped: ['Stopped', 'grey'], interrupted: ['Interrupted', 'cau'] };
const FROM = { both: 'Schedules and chats', cron: 'Schedules only', chat: 'Chats only' };
const fromOf = a => (a.cron && a.chat ? 'both' : a.cron ? 'cron' : 'chat');
const PLATS = { telegram: 'Telegram', whatsapp: 'WhatsApp', discord: 'Discord', slack: 'Slack', signal: 'Signal', email: 'Email' };
const platName = p => PLATS[String(p).toLowerCase()] || String(p).charAt(0).toUpperCase() + String(p).slice(1);
const byOf = x => { const b = x.by; if (!b) return ''; if (typeof b === 'string') return b; return [b.who || b.name, b.platform && platName(b.platform)].filter(Boolean).join(', '); };
const PLAT = p => (p ? platName(p) : '');
const dayTime = v => { const d = tms(v); if (!isFinite(d)) return ''; const k = new Date(d).toDateString() === new Date().toDateString() ? 'Today' : new Date(d + 864e5).toDateString() === new Date().toDateString() ? 'Yesterday' : dm(d); return k + ' ' + clock(d); };

let app = 'telegram'; // the chat app the code panel explains, a tab (board "Runs itself": Telegram, WhatsApp, Discord)
const HOW = { telegram: 'opens Telegram and sends this code to the agent\'s bot', whatsapp: 'opens WhatsApp and sends this code to the agent\'s number', discord: 'opens Discord and sends this code to the agent in a direct message' };
const left_ = c => Math.max(0, Math.round((msOf(c.exp) - Date.now()) / 1000));
const leftText = s => (s > 0 ? `It expires in ${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}.` : 'The code has expired.');
let side = null; // what the right column shows: {code} | {limits: agent} | {run: id} | 'add'; kept between draws

export async function render(A, r, el) {
  const stop = V.start();
  await A.css('automations');
  if (!A.isAdmin()) { A.bar(''); el.innerHTML = `<div class="card">${empty('Only admins see this page.', 'Ask an admin to let an agent run itself.', 'lock')}</div>`; return; }
  A.bar(barBtns(A, [{ label: 'Add a Trusted Person', kind: 'dark', icon: 'plus', act: 'add' }]));
  el.innerHTML = skHead() + `<div class="au-grid"><div class="au-col">${'<div class="card">' + Array.from({ length: 3 }, () => `<div class="au-sk-row">${sk(4, 24)}${sk(30)}${sk(14)}</div>`).join('') + '</div>'}<div class="card">${Array.from({ length: 4 }, () => `<div class="au-sk-row">${sk(40)}${sk(14)}</div>`).join('')}</div></div><div class="card"><div class="card-body">${sk(60)}${sk(80)}</div></div></div>`;
  let j;
  const load = async () => { j = await A.ui('/self-runs'); };
  try { await load(); } catch (e) { if (r.alive()) el.innerHTML = failBox('who may run itself', e); return; }
  if (!r.alive()) return;
  const S = '/self-runs';
  const av = (id, name) => (id ? A.av(id, 24) : avatar(name, name, 24));
  let runCache = {};
  const codePanel = () => {
    const c = arr(j, 'codes')[0], left = c ? left_(c) : 0;
    if (side === 'add' || !c) return `<p class="au-sub">Add a trusted person.</p><div class="card"><div class="card-body au-form">
      <p class="au-txt">aqeelOS makes a code. The person sends it to an agent from Telegram, WhatsApp or Discord, and from then on they may ask it to run itself.</p>
      <label class="field"><span>Their name</span><input class="input" id="sr-name" placeholder="Rina" autocomplete="off"></label>
      ${side?.expired ? `<div class="au-banner" data-tone="neg">${icon('warn')}<span>The code expired or was cancelled. Make a new one.</span></div>` : ''}
      <div class="au-form-foot">${btn('Cancel', { kind: 'ghost', act: 'side-x' })}${btn('Make a Code', { kind: 'dark', act: 'code' })}</div></div></div>`;
    const sp = String(c.code).replace(/\s/g, '');
    return `<p class="au-sub">Add a trusted person.</p><div class="card"><div class="card-body au-form">
      <div class="seg" role="tablist" aria-label="Chat app" data-seg="app">${[['telegram', 'Telegram'], ['whatsapp', 'WhatsApp'], ['discord', 'Discord']].map(([v, l]) => `<button type="button" role="tab" class="au-segl" data-v="${v}" aria-selected="${app === v}">${brandLogo(v, 16, false).replace('role="img"', 'aria-hidden="true"')}<span>${l}</span></button>`).join('')}</div>
      <p class="au-txt">${esc(`${c.name} ${HOW[app]}.`)} <span data-left>${esc(leftText(left))}</span></p>
      <div class="au-code-row"><b class="au-big">${esc(sp.length === 6 ? sp.slice(0, 3) + ' ' + sp.slice(3) : sp)}</b><button class="btn btn-sm" type="button" data-copy="${esc(sp)}">${icon('copy')}<span>Copy the Code</span></button></div>
      ${left > 0 ? `<p class="au-wait">${ring()}<span>Waiting for the code.</span></p>` : ''}
      <div class="au-form-foot">${btn('Cancel the Code', { kind: 'ghost', act: 'cancel-code', attrs: `data-code="${esc(c.code)}"` })}</div></div></div>`;
  };
  const limitsPanel = a => `<p class="au-sub">Limits for an agent.</p><div class="card"><div class="card-head"><h3>${esc(`Limits for ${A.agentName(a.agent)}.`)}</h3></div><div class="card-body au-form">
      <div class="row2"><label class="field"><span>Runs a day</span><input class="input" type="number" min="1" max="500" id="sr-cap" value="${esc(a.cap || 20)}" inputmode="numeric"></label>
      <label class="field"><span>May start from</span><button class="input au-pick" type="button" data-pick="from" data-v="${fromOf(a)}" aria-haspopup="listbox"><span>${esc(FROM[fromOf(a)])}</span>${icon('down')}</button></label></div>
      <p class="card-note">Each run may take up to 25 minutes. That is the same for every agent.</p>
      <div class="au-form-foot">${btn('Cancel', { kind: 'ghost', act: 'side-x' })}${btn('Save', { kind: 'dark', act: 'save-limits', attrs: `data-a="${esc(a.agent)}"` })}</div></div></div>`;
  const runPanel = id => {
    const x = runCache[id] || arr(j, 'recent').find(y => y.id === id); if (!x) return '';
    const s = STATE[x.state] || [x.state, 'grey'];
    return `<p class="au-sub">A run.</p><div class="card"><div class="card-head"><h3>${esc(dot(String(x.reason || x.prompt || 'A run').split('\n')[0].slice(0, 80)))}</h3>${tag(s[0], s[1])}</div>
      ${kvCard([['Agent', esc(A.agentName(x.agent))], ['Asked by', esc(byOf(x) || 'The agent itself')], ['Started', esc(dayTime(x.started || x.at))], x.secs ? ['Took', esc(x.secs < 60 ? x.secs + ' seconds' : Math.round(x.secs / 60) + ' minutes')] : null, x.stoppedBy ? ['Stopped by', esc(x.stoppedBy)] : null])}
      ${x.error ? `<div class="card-body"><div class="au-banner" data-tone="neg"><span>${esc(dot((x.exit != null ? `Exit code ${x.exit}. ` : '') + x.error))}</span></div></div>` : x.answer ? `<div class="card-body"><pre class="au-pre">${esc(String(x.answer).slice(0, 1200))}</pre></div>` : runCache[id] ? '' : `<div class="card-body">${sk(70)}</div>`}
      <div class="card-foot">${btn('Close', { kind: 'ghost', act: 'side-x', cls: 'btn-sm' })}</div></div>`;
  };
  const sideHtml = () => {
    const ag = arr(j, 'agents');
    const lim = side?.limits && ag.find(a => a.agent === side.limits);
    const main = lim ? limitsPanel(lim) : side?.run ? runPanel(side.run) : side === 'add' || side?.expired || arr(j, 'codes').length ? codePanel() : '';
    const refused = arr(j, 'refused');
    const whoOn = x => { const b = x.by || {}; return typeof b === 'string' ? b : [b.who || b.name || 'Someone', b.platform && 'on ' + platName(b.platform)].filter(Boolean).join(' '); };
    return main + (refused.length ? `<p class="au-sub">Refused lately.</p>${refused.slice(0, 3).map(x => `<div class="au-banner" data-tone="grey">${icon('lock')}<span>${esc(`${whoOn(x)} asked ${x.agentName || A.agentName(x.agent)} to run itself and was not allowed. ${dayTime(x.at)}${x.why ? '. ' + dot(x.why) : '.'}`)}</span></div>`).join('')}` : '');
  };
  const draw = () => {
    const ag = arr(j, 'agents'), recent = arr(j, 'recent'), trusted = arr(j, 'trusted');
    const paused = ag.filter(a => a.paused), running = ag.flatMap(a => a.running || []), full = ag.filter(a => a.on && a.cap && a.today >= a.cap);
    const phone = A.phone();
    // with no agents the headline says so and the Agents card only says how to fix it, never the same sentence twice (21 Dec audit round 2)
    el.innerHTML = `<div class="head"><h2>${ag.length ? 'Agents run themselves when a trusted person asks.' : 'No agent can run itself yet.'}</h2><p>Admins only. A trusted person can ask an agent, from Telegram, WhatsApp or Discord, to start a run on its own. Each agent has a daily limit.${full.length ? ` ${full.map(a => A.agentName(a.agent)).join(' and ')} reached it today.` : ''}</p></div>
    <div class="au-grid"><div class="au-col">
      ${paused.length ? `<div class="card"><div class="card-head"><h3>Paused agents.</h3></div>${paused.map(a => `<div class="au-row">${av(a.agent)}<span class="two"><span>${esc(A.agentName(a.agent))}</span><small>${esc(a.paused.why === 'cap' ? `It reached today's limit of ${a.cap} runs.` : a.paused.why === 'fails' || a.fails >= 3 ? `Its last ${a.fails || 3} runs failed. Look at them below, then resume.` : dot(a.paused.why || 'Paused.'))}</small></span><span class="au-acts">${a.paused.why === 'cap' ? btn('Raise the Limit', { cls: 'btn-sm', attrs: `data-limits="${esc(a.agent)}"` }) + btn('Resume', { kind: 'ghost', cls: 'btn-sm', attrs: `data-resume="${esc(a.agent)}"` }) : btn('Resume', { cls: 'btn-sm', attrs: `data-resume="${esc(a.agent)}"` })}</span></div>`).join('')}</div>` : ''}
      ${running.length ? `<div class="card"><div class="card-head"><h3>Running now.</h3></div><div class="tbl-wrap"><table class="tbl au-stack"><thead><tr><th>Agent</th><th>Asked by</th><th>Running for</th><th class="end" aria-label="Details and stop"></th></tr></thead><tbody>${running.map(x => `<tr data-run="${esc(x.id)}" tabindex="0"><td class="st-main"><span class="who">${av(x.agent)}<span>${esc(A.agentName(x.agent))}</span></span></td><td class="st-full st-below"><span class="two"><span>${esc(byOf(x) || 'Itself')}</span><small>${esc(String(x.reason || x.prompt || '').split('\n')[0].slice(0, 60))}</small></span></td><td><span class="au-wait" style="justify-content:flex-start;color:var(--blue)">${ring()}<span>${esc((x.minutes ?? Math.round((Date.now() - tms(x.started || x.at)) / 6e4)) + ' min')}</span></span></td><td class="end"><span class="au-tbl-acts">${phone ? '' : btn('Details', { kind: 'ghost', cls: 'btn-sm', attrs: `data-run="${esc(x.id)}"` })}${btn('Stop', { cls: 'btn-sm', attrs: `data-stop="${esc(x.id)}"` })}</span></td></tr>`).join('')}</tbody></table></div></div>` : ''}
      <div class="card"><div class="card-head"><h3>Agents.</h3></div>${ag.length ? `<div class="tbl-wrap"><table class="tbl au-stack"><thead><tr><th>Agent</th><th>Runs today</th><th class="au-ph-hide">May start from</th><th class="end" aria-label="On and limits"></th></tr></thead><tbody>${ag.map(a => `<tr><td class="st-main"><span class="who">${av(a.agent)}<span>${esc(A.agentName(a.agent))}</span></span></td><td class="st-full st-sub st-below">${a.on ? `<span class="${a.cap && a.today >= a.cap ? 'cau' : ''}">${esc(`${a.today || 0} of ${a.cap}`)}</span>` : '<span class="muted">Switched off: it cannot run itself</span>'}</td><td class="au-ph-hide">${a.on ? esc(FROM[fromOf(a)]) : ''}</td><td class="end"><span class="au-tbl-acts">${toggle(a.on, `data-sw data-a="${esc(a.agent)}"`, 'Runs itself: ' + A.agentName(a.agent))}${btn('Limits', { kind: 'ghost', cls: 'btn-sm', attrs: `data-limits="${esc(a.agent)}"` })}</span></td></tr>`).join('')}</tbody></table></div>`
        : `<div class="card-body"><p class="au-txt muted">${esc(`Only an agent with its own box account can run itself. aqeelOS makes that account for every new agent within a few minutes, except ${A.agentName('default')} and agents marked Trusted under Edit agent.`)} <a class="lnk" href="${A.href('agents', 'profiles')}">Make an agent on Agents</a>, or turn Trusted off for one.</p></div>`}</div>
      <div class="card"><div class="card-head"><h3>Trusted people.</h3></div>${trusted.length ? trusted.map(p => `<div class="au-row">${av(null, p.name)}<span class="two"><span>${esc(p.name)}</span><small>${esc(p.at ? 'Since ' + dm(p.at) : '')}</small></span>${p.platform ? `<span class="au-logo au-plat">${brandLogo(p.platform, 16, 'chat').replace('role="img"', 'aria-hidden="true"')}<span>${esc(PLAT(p.platform))}</span></span>` : ''}${btn('Remove', { kind: 'ghost', cls: 'btn-sm', attrs: `data-untrust="${esc(p.id)}" data-n="${esc(p.name)}"` })}</div>`).join('') : `<div class="card-body"><p class="au-txt muted">Nobody yet. Add a trusted person to let them ask an agent to run itself.</p></div>`}</div>
      <div class="card"><div class="card-head"><h3>Runs.</h3></div>${recent.length ? `<div class="tbl-wrap"><table class="tbl au-stack"><thead><tr><th>Run</th><th class="au-ph-hide">Asked by</th><th class="end">Ended</th></tr></thead><tbody>${recent.slice(0, 12).map(x => { const s = STATE[x.state] || [x.state, 'grey']; return `<tr data-run="${esc(x.id)}" tabindex="0"><td class="wrap st-main"><span class="two"><span>${esc(String(x.reason || x.prompt || 'A run').split('\n')[0].slice(0, 70))}</span><small>${esc(A.agentName(x.agent) + ', ' + dayTime(x.started || x.at))}</small></span></td><td class="au-ph-hide">${esc((byOf(x) || 'Itself').split(',')[0])}</td><td class="end">${tag(s[0], s[1])}</td></tr>`; }).join('')}</tbody></table></div><div class="card-foot"><span class="card-note">The start of what was asked, who asked and how it ended.</span></div>` : `<div class="card-body"><p class="au-txt muted">No runs yet.</p></div>`}</div>
    </div><div class="au-col" id="sr-side">${phone ? '' : sideHtml()}</div></div>`;
  };
  draw();
  const openSide = () => {
    if (!A.phone()) { draw(); el.querySelector('#sr-name, #sr-cap')?.focus(); return; }
    const html = sideHtml(); if (!html) return;
    const d = A.drawer({ title: side?.limits ? 'Limits.' : side?.run ? 'A run.' : 'Add a trusted person.', body: html, onClose: () => { side = null; } });
    d.querySelectorAll('.au-sub').forEach(x => x.remove());
  };
  wireSwitch(A, el, (sw, v) => A.ui(S + '/settings', { body: { agent: sw.dataset.a, on: v } }));
  const refresh = async () => { await load(); if (r.alive()) draw(); };
  const onClick = async e => {
    const t = e.target;
    const cp = t.closest('[data-copy]'); if (cp) { navigator.clipboard?.writeText(cp.dataset.copy).then(() => A.toast('Code copied.'), () => A.toast('Select the code and copy it.', 'neg')); return; }
    const tab = t.closest('[data-seg="app"] [data-v]'); if (tab) { app = tab.dataset.v; A.phone() ? openSide() : draw(); return; }
    const act = t.closest('[data-act]')?.dataset.act;
    if (act === 'side-x') { side = null; A.phone() ? A.closeDrawer() : draw(); return; }
    if (act === 'code') {
      const n = (document.querySelector('#sr-name')?.value || '').trim(); if (!n) { document.querySelector('#sr-name')?.focus(); A.toast('Write their name first.', 'neg'); return; }
      const c = await A.act(t.closest('button'), () => A.ui(S + '/code', { body: { name: n } })); if (!c) return;
      side = 'code'; j.codes = [{ code: c.code, name: n, exp: c.exp }]; A.phone() ? openSide() : draw(); return;
    }
    if (act === 'cancel-code') { const b = t.closest('[data-code]'); if (await A.act(b, () => A.ui(S + '/code/cancel', { body: { code: b.dataset.code } }), 'Code cancelled.') !== undefined) { side = null; A.phone() && A.closeDrawer(); refresh(); } return; }
    if (act === 'save-limits') {
      const b = t.closest('[data-a]'), cap = +document.querySelector('#sr-cap').value, from = document.querySelector('[data-pick="from"]').dataset.v;
      if (!(cap >= 1 && cap <= 500)) { A.toast('Runs a day is a number from 1 to 500.', 'neg'); return; }
      if (await A.act(b, () => A.ui(S + '/settings', { body: { agent: b.dataset.a, cap, cron: from !== 'chat', chat: from !== 'cron' } }), 'Limits saved.') !== undefined) { side = null; A.phone() && A.closeDrawer(); refresh(); }
      return;
    }
    const pk = t.closest('[data-pick="from"]'); if (pk) { A.popover(pk, Object.entries(FROM).map(([v, l]) => ({ label: l, on: v === pk.dataset.v, run: () => { pk.dataset.v = v; pk.querySelector('span').textContent = l; } })), { role: 'listbox', alignLeft: true }); return; }
    const lim = t.closest('[data-limits]'); if (lim) { side = { limits: lim.dataset.limits }; openSide(); return; }
    const rs = t.closest('[data-resume]'); if (rs) { if (await A.act(rs, () => A.ui(S + '/resume', { body: { agent: rs.dataset.resume } }), `${A.agentName(rs.dataset.resume)} may run itself again.`) !== undefined) refresh(); return; }
    const st = t.closest('[data-stop]'); if (st) { if (await A.confirm({ title: 'Stop this run?', body: 'The agent\'s run ends now. What it already did stays done.', yes: 'Stop Run' }) && await A.act(st, () => A.ui(S + '/stop', { body: { id: st.dataset.stop } }), 'Stopping.') !== undefined) refresh(); return; }
    const un = t.closest('[data-untrust]'); if (un) { if (await A.confirm({ title: `Stop trusting ${un.dataset.n}?`, body: 'They can no longer ask an agent to run itself. You can add them again with a new code.', yes: 'Remove' }) && await A.act(un, () => A.ui(S + '/untrust', { body: { id: un.dataset.untrust } }), 'Removed.') !== undefined) refresh(); return; }
    const rn = t.closest('[data-run]'); if (rn && !t.closest('[data-stop]')) {
      const id = rn.dataset.run; side = { run: id }; openSide();
      if (!runCache[id]) A.ui(S + '/run', { q: { id } }).then(x => { if (x) { runCache[id] = x; if (side?.run === id && r.alive()) openSide(); } }).catch(() => {});
    }
  };
  V.on(el, 'click', onClick);
  const drawerClick = e => { const d = e.target.closest('.drawer'); if (d && A.phone()) onClick(e); };
  V.on(document, 'click', drawerClick);
  document.querySelector('#bar-extra [data-act="add"]')?.addEventListener('click', () => { side = 'add'; openSide(); });
  // the code's countdown, and a fresh read while a code waits or a run runs
  const tick = setInterval(async () => {
    const c = arr(j, 'codes')[0], left = document.querySelector('[data-left]');
    if (c && left) left.textContent = leftText(left_(c));
    if (document.visibilityState !== 'visible') return;
    const busy = arr(j, 'codes').length || arr(j, 'agents').some(a => (a.running || []).length);
    if (busy && Date.now() % 8000 < 1000) {
      const had = arr(j, 'codes')[0]; await load().catch(() => {}); if (!r.alive()) return;
      if (had && !arr(j, 'codes').length) { const t2 = arr(j, 'trusted').find(p => p.name === had.name); if (t2) { A.toast(`${had.name} is trusted now.`); side = null; } else side = { expired: true }; A.phone() ? A.closeDrawer() : 0; }
      if (!el.contains(document.activeElement) || !document.activeElement.matches('input')) draw();
    }
  }, 1000);
  return () => { clearInterval(tick); stop(); };
}
