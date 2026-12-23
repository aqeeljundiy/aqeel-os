// Webhooks (board "Apps9 aqeelOS Automations Webhooks", 21 Dec 2026): addresses other apps call to start an agent. A table
// of webhooks with the events they take, where the result goes, a switch, copy and delete; a new webhook is made in the
// right column (a sheet on phones) and shows its address and secret once. Direct webhooks skip the agent.
// Data (old front end pages.js, all-agents.js): GET /hapi/webhooks per agent ({enabled, subscriptions: name,
// description, url_path, events, deliver, deliver_only, enabled}); PUT /hapi/webhooks/<name>/enabled; DELETE;
// POST /hapi/webhooks (returns the secret once); POST /hapi/webhooks/enable; /hapi/cron/delivery-targets for where it
// delivers; POST /ui/agent/restart after a change. There is no list of calls yet, so one
// sentence under the list says where a call shows. The new version (23 Dec 2026): with none, or with webhooks off, one card holds the one button.
import { icon } from '../icons.js';
import { esc, words, alone, plural } from '../fmt.js';
import { btn, toggle, tag, sk, skHead, failBox, stateCard, head } from '../ui.js';
import { each, arr, bar, wireSwitch } from './lib.js';
import { copyLine, swRow, wireCopy, barBtns, visit } from './automations-ui.js';
import { whereLogo } from './schedules.js';
import { pic } from '../pictures.js';

const V = visit(); // this page's listeners on el and document, dropped on leaving

let restartFor = null; // the webhook just made, until the agents restart (kept while the person moves between pages)

export async function render(A, r, el) {
  const stop = V.start();
  await A.css('automations');
  const agents = A.agents.filter(a => A.mayEdit(a));
  A.bar('');
  el.innerHTML = skHead() + `<div class="au-grid"><div class="card">${Array.from({ length: 4 }, () => `<div class="au-sk-row">${sk(40)}${sk(14)}${sk(14)}${sk(8)}</div>`).join('')}</div><div class="card"><div class="card-body">${sk(60)}${sk(80)}</div></div></div>`;
  const got = await each(agents, a => A.h('/webhooks', a));
  if (!r.alive()) return;
  if (agents.length && agents.every(a => !got[a])) { el.innerHTML = failBox('the webhooks', 'No agent answered'); return; }
  const rows = agents.flatMap(a => arr(got[a], 'subscriptions').map(s => ({ ...s, agent: a })));
  const off = agents.filter(a => got[a] && got[a].enabled === false);
  const link = s => location.origin + (s.url_path || '/webhooks/' + s.name);
  const short = s => '…/' + String(s.url_path || '/webhooks/' + s.name).split('/').slice(-2).join('/');
  const nice = s => alone(s.description || s.name.replace(/[-_]+/g, ' ').replace(/^./, c => c.toUpperCase()));
  const targets = {};
  const delivers = s => s.deliver === 'log' || !s.deliver ? A.agentName(s.agent) : targets[s.agent]?.find(t => t.id === s.deliver)?.name || s.deliver.replace(/^(\w)(\w*):/, (m, a, b) => a.toUpperCase() + b + ' ');
  let pane = null; // null | 'new' | {made}
  const nw = { name: '', events: '', agent: agents.includes('default') ? 'default' : agents[0], deliver: 'log', direct: false, prompt: '', err: '' };
  // on a phone each row is one stacked line and opens a sheet with its switch, copy and delete (21 Dec audit: they were gone);
  // a 44 px "⋯" at the end of the row shows that it opens (round 2: nothing said the row could be tapped)
  const table = () => `<div class="tbl-wrap"><table class="tbl au-stack"><thead><tr><th>Webhook</th><th>Events</th><th>Delivers to</th><th class="end" aria-label="On, copy, delete"></th></tr></thead><tbody>${rows.map((s, i) => `<tr${A.phone() ? ` data-wh="${i}" tabindex="0"` : ''}>
      <td class="st-full${A.phone() ? ' au-wh-main' : ''}"><span class="with-pic">${pic([s.name, nice(s)], (s.events || []).join(' '), 32, 'plug')}<span class="two"><span class="au-nm">${esc(nice(s))}${s.deliver_only ? tag('Direct', 'blue') : ''}${A.phone() && s.enabled === false ? tag('Off', 'grey') : ''}</span><small class="au-path">${esc(short(s))}</small></span></span>${A.phone() ? `<button class="icbtn au-wh-more" type="button" aria-label="${esc('Open ' + nice(s))}" aria-haspopup="dialog">${icon('more')}</button>` : ''}</td>
      <td class="st-sub">${esc((s.events || []).join(', ') || 'Any event')}</td><td class="st-sub"><span class="au-logo">${whereLogo(s.deliver)}<span>${A.phone() ? 'to ' : ''}${esc(delivers(s))}</span></span></td>
      <td class="end au-ph-hide"><span class="au-tbl-acts">${toggle(s.enabled !== false, `data-sw data-n="${esc(s.name)}" data-a="${esc(s.agent)}"`, nice(s) + ' on')}<button class="icbtn" type="button" data-copy="${esc(link(s))}" aria-label="Copy the address of ${esc(s.name)}" title="Copy the address">${icon('copy')}</button><button class="icbtn" type="button" data-del="${esc(s.name)}" data-a="${esc(s.agent)}" aria-label="Delete ${esc(s.name)}" title="Delete">${icon('trash')}</button></span></td></tr>`).join('')}</tbody></table></div>`;
  const newForm = () => `<div class="card-body au-form">
      <label class="field"><span>Name</span><input class="input" id="wh-name" value="${esc(nw.name)}" placeholder="Typeform leads" autocomplete="off"></label>
      <label class="field"><span>Events</span><input class="input" id="wh-events" value="${esc(nw.events)}" placeholder="form sent, order paid" autocomplete="off"></label>
      <label class="field"><span>Which agent gets it</span><button class="input au-pick" type="button" data-pick="agent" aria-haspopup="listbox"><span>${esc(A.agentName(nw.agent) + (A.agentTitle(nw.agent) ? ', ' + A.agentTitle(nw.agent) : ''))}</span>${icon('down')}</button></label>
      <label class="field"><span>Where it delivers</span><button class="input au-pick" type="button" data-pick="deliver" aria-haspopup="listbox"><span>${esc(nw.deliver === 'log' ? `A new chat with ${A.agentName(nw.agent)}` : targets[nw.agent]?.find(t => t.id === nw.deliver)?.name || nw.deliver)}</span>${icon('down')}</button></label>
      ${swRow('Direct', 'Skip the agent and deliver the event as it is', nw.direct, 'data-x="direct"')}
      ${nw.direct ? '' : `<label class="field"><span>What the agent does with it</span><textarea class="input" id="wh-prompt" rows="3" placeholder="Add the lead to the sheet and tell me if it is a big one">${esc(nw.prompt)}</textarea></label>`}
      ${nw.err ? `<p class="au-err" role="alert">${esc(nw.err)}</p>` : ''}
      <div class="au-form-foot">${btn('Cancel', { act: 'cancel' })}${btn('Create Webhook', { kind: 'dark', act: 'create' })}</div></div>`;
  const madeCard = m => `<div class="card-body au-form"><p class="au-txt">${esc(`Copy these into ${m.app} now`)}</p>
      <div class="field"><span>Address</span>${copyLine(m.url)}</div>
      ${m.secret ? `<div class="field"><span>Secret</span>${copyLine(m.secret, m.secret.slice(0, 10) + '…' + m.secret.slice(-4))}</div><div class="au-banner">${icon('lock')}<span>aqeelOS shows the secret only once. Make a new webhook if it is lost.</span></div>` : ''}
      <div class="au-form-foot">${btn('Done', { kind: 'dark', act: 'done' })}</div></div>`;
  const draw = () => {
    const allOff = agents.length && off.length === agents.length, open = pane && !A.phone();
    // the bar has New Webhook only beside a list; with none yet the card has it, and never both
    const bb = rows.length && !allOff ? 'new' : ''; if (barHas !== bb) { barHas = bb; A.bar(bb ? barBtns(A, [{ label: 'New Webhook', icon: 'plus', kind: 'dark', act: 'new' }]) : ''); document.querySelector('#bar-extra [data-act="new"]')?.addEventListener('click', openNew); }
    // the heading says what the webhooks really do: a Direct one passes the event on without an agent (21 Dec audit round 3:
    // "lets other apps start the agents" over a single Direct webhook)
    const onN = rows.filter(s => s.enabled !== false).length;
    const direct = rows.filter(s => s.deliver_only).length, starts = rows.length - direct;
    const h = allOff ? 'Webhooks are off on this box' : !rows.length ? (agents.length ? 'Let another app start an agent' : 'No other app can start the agents yet') : plural(rows.length, 'webhook');
    const one = rows.length === 1, line = !rows.length || allOff ? '' : !starts ? (one ? 'It delivers the event as it is' : 'They deliver the event as it is')
      : direct ? `${starts} ${starts === 1 ? 'starts' : 'start'} an agent, and ${direct} ${direct === 1 ? 'delivers' : 'deliver'} the event as it is` : one ? 'It starts an agent' : 'They start an agent';
    const sub = !rows.length || allOff ? 'Another app calls the address, and the agent you chose gets the event. Direct ones skip the agent and deliver the event as it is.'
      : !starts ? `Another app calls the address, and the event goes on as it is, without an agent. A webhook that is not Direct starts an agent instead.`
      : direct ? 'Another app calls the address, and the agent you chose gets the event. Direct ones skip the agent and deliver the event as it is.'
      : 'Another app calls the address, and the agent you chose gets the event.';
    el.innerHTML = `${head(esc(h), esc(line), sub)}
      ${restartFor ? `<div class="au-banner" data-tone="blue">${icon('refresh')}<span>${esc(`Restart ${A.agentName(restartFor.agent)} so the new ${restartFor.name} webhook starts working`)}</span><button class="btn btn-sm" type="button" data-act="restart">Restart Agents</button></div>` : ''}
      ${off.length && !allOff ? `<div class="au-banner">${icon('warn')}<span>${esc(`Webhooks are off for ${off.map(A.agentName).join(', ')}`)}</span><button class="btn btn-sm" type="button" data-act="enable">Turn On Webhooks</button></div>` : ''}
      <div class="${open ? 'au-grid' : 'au-one'}"><div class="au-col">
        ${allOff ? stateCard('Turn them on once', 'Turn webhooks on, then restart the agents once. After that, other apps can call an address here.', btn('Turn On Webhooks', { kind: 'dark', act: 'enable' }))
        : !rows.length ? stateCard('No webhooks yet', 'A webhook gives another app an address to call. Each call starts an agent.', agents.length && !open ? btn('New Webhook', { kind: 'dark', icon: 'plus', act: 'new' }) : '')
        : `<div class="card"><div class="card-head"><h3>Webhooks</h3>${onN ? `<span class="card-note">${esc(words(onN))} on</span>` : '<span class="card-note">All off</span>'}</div>${table()}</div>
        <p class="au-under">aqeelOS does not keep a list of calls yet. Each call shows in the chats of the agent it started.</p>`}
      </div>${open ? `<div class="au-col" id="wh-side">${side()}</div>` : ''}</div>`;
  };
  const side = () => pane === 'new' ? `<p class="au-sub">A new webhook</p><div class="card">${newForm()}</div>` : `<p class="au-sub">Created: the secret shows once</p><div class="card">${madeCard(pane.made)}</div>`;
  const keep = () => { const v = id => el.ownerDocument.querySelector(id)?.value; if (v('#wh-name') != null) nw.name = v('#wh-name'); if (v('#wh-events') != null) nw.events = v('#wh-events'); if (v('#wh-prompt') != null) nw.prompt = v('#wh-prompt'); };
  let dr = null, barHas = null;
  const openNew = () => { pane = 'new'; nw.err = ''; show(); };
  // a phone's sheet for one webhook: its address to copy, the switch and delete
  const rowSheet = s => A.drawer({ title: nice(s), sub: s.deliver_only ? 'Direct: it skips the agent' : `${A.agentName(s.agent)} gets each call`, body: `<div class="au-form">
      <div class="field"><span>Address</span>${copyLine(link(s))}</div>
      ${swRow('On', 'While it is off, calls to its address do nothing', s.enabled !== false, `data-sw data-n="${esc(s.name)}" data-a="${esc(s.agent)}"`)}
      <div class="au-form-foot">${btn('Delete Webhook', { kind: 'danger-ghost', attrs: `data-del="${esc(s.name)}" data-a="${esc(s.agent)}"` })}</div></div>` });
  const show = () => { // on a computer in the right column, on a phone in a sheet
    if (!A.phone()) { draw(); el.querySelector('#wh-name')?.focus(); return; }
    if (!pane) { A.closeDrawer(); return; }
    dr = A.drawer({ title: pane === 'new' ? 'A new webhook' : 'Your webhook is ready', sub: pane === 'new' ? 'Another app calls its address to start an agent' : 'Copy the secret now. It shows only once.', body: pane === 'new' ? newForm() : madeCard(pane.made), onClose: () => { if (pane && pane !== 'new') { pane = null; render(A, r, el); } else pane = null; } });
  };
  draw();
  if (agents.length) each([...new Set(rows.map(s => s.agent).concat(nw.agent))], a => A.h('/cron/delivery-targets', a)).then(t => { for (const [a, v] of Object.entries(t)) targets[a] = arr(v, 'targets'); if (r.alive() && rows.some(s => s.deliver && s.deliver !== 'log')) draw(); });
  const setOn = (sw, on) => A.h(`/webhooks/${encodeURIComponent(sw.dataset.n)}/enabled`, sw.dataset.a, { method: 'PUT', body: { enabled: on } }).then(x => { const w = rows.find(y => y.name === sw.dataset.n && y.agent === sw.dataset.a); if (w) w.enabled = on; const c = el.querySelector('.card-head > .card-note'), n = rows.filter(y => y.enabled !== false).length; if (c) c.textContent = n ? words(n) + ' on' : 'All off'; return x; });
  wireSwitch(A, el, setOn);
  wireCopy(A, el, V.sig);
  const onClick = async e => {
    const a = e.target.closest('[data-act]'), act = a?.dataset.act;
    const sw = e.target.closest('.sw[data-x="direct"]'); if (sw) { keep(); nw.direct = !nw.direct; show(); return; }
    if (act === 'new') { openNew(); return; }
    if (act === 'cancel') { pane = null; A.phone() ? A.closeDrawer() : draw(); return; }
    if (act === 'done') { pane = null; A.phone() ? A.closeDrawer() : render(A, r, el); return; }
    if (act === 'create') return create(a);
    if (act === 'restart') { if (await A.act(a, () => A.ui('/agent/restart', { body: { agent: restartFor.agent } }), 'The agent is restarting') !== undefined) { restartFor = null; draw(); } return; }
    if (act === 'enable') { if (await A.act(a, () => Promise.all((off.length ? off : agents).map(x => A.h('/webhooks/enable', x, { body: {} }))), 'Turned on. The agents restart.') !== undefined) setTimeout(() => r.alive() && render(A, r, el), 3000); return; }
    const p = e.target.closest('[data-pick]');
    if (p) { keep(); const items = p.dataset.pick === 'agent' ? agents.map(x => ({ label: A.agentName(x), note: A.agentTitle(x), av: A.av(x, 18), on: x === nw.agent, run: () => { nw.agent = x; nw.deliver = 'log'; show(); if (!targets[x]) A.h('/cron/delivery-targets', x).then(t => { targets[x] = arr(t, 'targets'); }).catch(() => {}); } }))
      : [{ label: `A new chat with ${A.agentName(nw.agent)}`, on: nw.deliver === 'log', run: () => { nw.deliver = 'log'; show(); } }, ...(targets[nw.agent] || []).map(t => ({ label: t.name, av: whereLogo(t.id, 18) || undefined, on: nw.deliver === t.id, run: () => { nw.deliver = t.id; show(); } }))];
      A.popover(p, items, { role: 'listbox', alignLeft: true }); return; }
    const wr = e.target.closest('tr[data-wh]'); if (wr && A.phone()) { const sh = dr = rowSheet(rows[+wr.dataset.wh]); wireSwitch(A, sh, setOn); wireCopy(A, sh, V.sig); return; }
    const d = e.target.closest('[data-del]');
    if (d && A.phone()) A.closeDrawer();
    if (d && await A.confirm({ title: `Delete ${d.dataset.del}?`, body: 'Calls to its address stop working at once' }) && await A.act(d, () => A.h(`/webhooks/${encodeURIComponent(d.dataset.del)}`, d.dataset.a, { method: 'DELETE' }), 'Deleted') !== undefined) render(A, r, el);
  };
  V.on(el, 'click', onClick);
  const drawerClick = e => { if (dr && dr.contains(e.target)) onClick(e); };
  V.on(document, 'click', drawerClick);
  async function create(b) {
    keep(); nw.err = '';
    const name = nw.name.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
    if (!name) nw.err = 'Give it a name'; else if (!nw.direct && !nw.prompt.trim()) nw.err = 'Say what the agent does with the event, or make it Direct'; else if (rows.some(s => s.agent === nw.agent && s.name === name)) nw.err = `${A.agentName(nw.agent)} already has a webhook called ${name}`;
    if (nw.err) { show(); return; }
    const j = await A.act(b, () => A.h('/webhooks', nw.agent, { body: { name, description: nw.name.trim(), events: nw.events.split(',').map(x => x.trim()).filter(Boolean), deliver: nw.deliver, deliver_only: nw.direct, prompt: nw.direct ? '' : nw.prompt.trim() } }));
    if (!j) return;
    restartFor = { agent: nw.agent, name: nw.name.trim() };
    pane = { made: { url: location.origin + (j.url_path || `/webhooks/${name}`), secret: j.secret || '', app: nw.name.trim().split(/\s+/)[0] || 'the other app' } };
    Object.assign(nw, { name: '', events: '', prompt: '', direct: false, deliver: 'log' });
    rows.push({ ...j, name, agent: restartFor.agent, description: restartFor.name, enabled: true, deliver_only: j.deliver_only });
    if (A.phone()) draw(); // the restart banner and the new row show under the sheet too
    show();
  }
  return stop;
}
