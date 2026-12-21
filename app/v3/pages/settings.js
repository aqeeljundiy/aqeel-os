// System › Settings (boards "Apps9 aqeelOS System Settings" and "This install"): one agent's engine settings by group,
// from the engine's own schema, saved as you change them, each with Reset when it differs from the engine's default;
// Edit as YAML, Import and Export. Below the engine's groups: this install (address, time zone, Online Code, app
// addresses, automatic updates, maintenance window, frequent schedules, supervision), email sending and the evening summary.
// Data (old front end pages.js PAGES.settings, install-page.js, people.js mailPanel): /hapi/config[/schema|/defaults|/raw],
// /ui/install, POST /ui/install/{address,timezone,online-code,hosts,auto-update,maintenance,cadence-rule,supervision},
// /ui/mail (PUT), POST /ui/mail/test, /ui/notify-settings (PUT), /ui/cloud-fixer.
import { icon } from '../icons.js';
import { esc, words, wordsLow, n0 } from '../fmt.js';
import { head, btn, toggle, empty, skHead, sk, tag, seg } from '../ui.js';
import { lower, dot } from './lib.js';
import { brandLogo } from '../cues.js';
import { box, pick, wireMenus, failRow } from './system-lib.js';

const CAT = { agent: 'Chat', model: 'Model', memory: 'Memory', compression: 'Memory', tools: 'Tools', terminal: 'Tools', browser: 'Tools', platforms: 'Channels', gateway: 'Channels', cron: 'Schedules', security: 'Safety', approvals: 'Safety', display: 'Display', voice: 'Voice', tts: 'Voice', stt: 'Voice', logging: 'Logs' };
const OWN = [['install', 'This install'], ['mail', 'Email sending'], ['summary', 'Evening summary']];
const get = (o, p) => p.split('.').reduce((x, k) => (x == null ? undefined : x[k]), o);
const set = (o, p, v) => { const ks = p.split('.'); let x = o; for (const k of ks.slice(0, -1)) x = (x[k] = x[k] && typeof x[k] === 'object' ? x[k] : {}); x[ks[ks.length - 1]] = v; };
const same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
const pretty = k => k.split('.').pop().replace(/_/g, ' ').replace(/^./, c => c.toUpperCase());
// values as people say them: model ids as model names, short option codes as words
const OPTW = { low: 'Low', medium: 'Medium', high: 'High', auto: 'Automatic', en: 'English', id: 'Indonesian', off: 'Off', new: 'New steps only', all: 'Every step', ask: 'Ask first', smart: 'Ask for risky ones', DEBUG: 'Everything', INFO: 'Normal', WARNING: 'Warnings only' };
const modelWord = m => /^(claude|gpt|gemini|o\d)/i.test(String(m)) ? String(m).replace(/^claude-/, '').replace(/^gpt-/, 'GPT ').replace(/^(\w)/, c => c.toUpperCase()).replace(/-(\d+)-(\d+)$/, ' $1.$2').replace(/-/g, ' ') : String(m);
const TZ = (() => { try { return Intl.supportedValuesOf('timeZone'); } catch (e) { return ['Asia/Jakarta', 'Asia/Singapore', 'Europe/Stockholm', 'Europe/London', 'America/New_York', 'UTC']; } })();

export async function render(A, r, el) {
  await A.css('system');
  if (!A.isAdmin()) { el.innerHTML = `<div class="card">${empty('Only admins change settings.', 'Your own profile and password are under your name, bottom left.', 'settings')}</div>`; return; }
  let agent = A.agents.includes(sessionStorage.getItem('aq3-set-agent')) ? sessionStorage.getItem('aq3-set-agent') : (A.agents[0] || 'default');
  let cat = sessionStorage.getItem('aq3-set-cat') || '', adv = localStorage.getItem('aq3-set-adv') === '1', q = '';
  let S = {}, C = {}, DEF = {}, I = null, M = null, N = null, CF = null, EU = null, MO = [], err = null, saveT, qt = 0;
  // search, the agent and YAML are the page's own controls: a row under the heading (the phone top bar rule).
  // The agent picker and YAML show only on an agent's groups; install-wide pages are not one agent's.
  A.bar('');
  // on a phone the agent picker takes the row and Edit as YAML moves into More, so the row never wraps (21 Dec audit round 3:
  // "Showing Donna", "Edit as YAML" and "More" wrapped two and one)
  const tools = own => `<div class="sy-toolrow"><label class="search sy-search">${icon('search')}<input type="search" id="s-q" placeholder="Search settings" aria-label="Search settings" value="${esc(q)}" autocomplete="off"></label>${own ? '' : A.phone() ? `${pick('agent', 'Showing ' + A.agentName(agent), { icon: 'users', cls: 'sy-fill' })}${pick('more', 'More', { icon: 'more', attrs: 'aria-label="Edit as YAML, import or export"' })}` : `${pick('agent', 'Showing ' + A.agentName(agent), { icon: 'users' })}<span class="grow"></span>${btn('Edit as YAML', { icon: 'doc', attrs: 'id="s-yaml"' })}${pick('more', 'More', { icon: 'more', attrs: 'aria-label="Import or export"' })}`}</div>`;
  el.addEventListener('input', e => { if (e.target.id !== 's-q') return; q = lower(e.target.value.trim()); clearTimeout(qt); qt = setTimeout(() => { draw(); const i = el.querySelector('#s-q'); i?.focus(); i?.setSelectionRange(i.value.length, i.value.length); }, 200); });
  el.innerHTML = skHead() + `<div class="sy-cfg"><div class="sy-cats">${sk(80)}${sk(70)}${sk(75)}${sk(60)}</div><section class="card"><div class="card-body">${sk(70)}${sk(55)}${sk(62)}${sk(48)}</div></section></div>`;
  const load = async () => {
    try { [S, C, DEF] = await Promise.all([A.h('/config/schema', agent), A.h('/config', agent), A.h('/config/defaults', agent).catch(() => ({}))]); err = null; }
    catch (e) { err = e; S = { fields: {} }; C = {}; }
    [I, M, N, CF, EU, MO] = await Promise.all([A.ui('/install').catch(e => ({ _err: e })), A.ui('/mail').catch(e => ({ _err: e })), A.ui('/notify-settings').catch(e => ({ _err: e })), A.ui('/cloud-fixer').catch(() => null), A.ui('/engine-updates').catch(() => null),
      A.h('/model/options', agent).then(o => (o?.providers || []).filter(p => p.authenticated !== false).flatMap(p => (p.models || []).map(m => typeof m === 'string' ? { id: m, label: m, from: p.name } : { ...m, from: p.name }))).catch(() => [])]);
    if (r.alive()) draw();
  };
  const fields = () => Object.entries(S.fields || {}).map(([k, f]) => ({ k, ...f, group: CAT[f.category] || CAT[k.split('.')[0]] || pretty(f.category || k.split('.')[0]) })).filter(f => adv || !f.advanced || f.group !== 'Logs' || cat === 'Logs');
  const draw = () => {
    const F = fields(), groups = [...new Set(F.map(f => f.group))];
    const all = [...groups.map(g => [g, g, F.filter(f => f.group === g).length]), ...OWN.map(([id, l]) => [id, l, null])];
    if (!all.some(x => x[0] === cat)) cat = all[0]?.[0] || 'install';
    const diff = F.filter(f => get(C, f.k) !== undefined && get(DEF, f.k) !== undefined && !same(get(C, f.k), get(DEF, f.k)));
    const own = OWN.find(x => x[0] === cat);
    const mailOk = M && !M._err && (M.mode === 'smtp' ? !!(M.host && M.user) : true);
    const title = own ? (cat === 'install' ? installTitle(I) : cat === 'mail' ? (M && !M._err ? (M.mode === 'smtp' ? `Email goes out through ${esc(M.user || 'a mail account')}.` : 'Email goes out from the server itself, and may land in spam.') : 'Email sending.') : 'The evening summary.') : `${cat} settings for ${esc(A.agentName(agent))}.`;
    const sub = own ? (cat === 'install' ? 'Settings for the whole install, not one agent. Some take effect after aqeelOS restarts; it says so when they do.' : '') : 'Each agent has its own settings. Changes save as you make them; the engine picks them up on the next message.';
    // on a phone the ten groups are one picker that names the open group, beside the Advanced switch (round 3: the sideways
    // row showed three of ten with nothing saying there were more)
    const curL = (all.find(x => x[0] === cat) || [])[1] || '';
    const nav = A.phone() ? `<div class="sy-catrow">${pick('cat', q ? 'Pick a group' : curL, { cls: 'sy-fill', attrs: 'aria-label="Setting group"' })}<label class="sy-adv"><span>Advanced</span>${toggle(adv, 'id="s-adv"', 'Show advanced settings')}</label></div>`
      : `<nav class="sy-cats" aria-label="Setting groups"><label class="sy-adv"><span>Advanced</span>${toggle(adv, 'id="s-adv"', 'Show advanced settings')}</label>${all.map(([id, l, n]) => `<button type="button" data-cat="${esc(id)}" aria-current="${id === cat && !q}"><span>${esc(l)}</span>${n != null ? `<span class="count">${n}</span>` : ''}</button>`).join('')}</nav>`;
    let main;
    if (q) {
      const hit = F.filter(f => lower(f.k + ' ' + (f.description || '') + ' ' + f.group).includes(q));
      main = hit.length ? box(`Settings matching “${esc(q)}”.`, hit.map(setRow).join(''), { flush: true }) : `<section class="card">${empty(`No setting matches “${esc(q)}”.`, 'Try one word, like memory or model. Advanced settings show with the Advanced switch.', 'search')}</section>`;
    } else if (cat === 'install') main = installCard(A, I, EU);
    else if (cat === 'mail') main = mailCard(M, mailOk);
    else if (cat === 'summary') main = summaryCard(N, CF);
    else {
      const gf = F.filter(f => f.group === cat), gd = gf.filter(f => diff.includes(f));
      main = err ? `<section class="card">${failRow(`${A.agentName(agent)}’s settings`, err)}</section>` : box(`${esc(cat)}.`, gf.map(setRow).join(''), { flush: true, foot: `<span>Changes save as you make them. ${gd.length ? `${gd.length === 1 ? 'One differs' : words(gd.length) + ' differ'} from the engine’s default.` : 'All are the engine’s default.'}</span>${gd.length ? `<span class="grow"></span>${btn('Reset All', { attrs: 'id="s-reset"' })}` : ''}` });
    }
    el.innerHTML = head(title, sub) + tools(!!own && !q) + `<div class="sy-cfg">${nav}<div class="stack">${main}</div></div>`;
    A.crumb(own ? own[1] : null);
    // on a phone the groups scroll sideways: keep the chosen one in view, so the highlighted tab is the one shown
    const cur = el.querySelector('.sy-cats [aria-current="true"]'); if (cur && A.phone()) cur.scrollIntoView({ block: 'nearest', inline: 'center' });
  };
  const word = (k, v) => v == null ? v : /(^|\.)model(\.|$)/.test(k) && typeof v === 'string' ? (MO.find(m => m.id === v)?.label || modelWord(v)) : typeof v === 'string' && OPTW[v] ? OPTW[v] : v;
  const setRow = f => {
    const v = get(C, f.k), d = get(DEF, f.k), changed = v !== undefined && d !== undefined && !same(v, d);
    const id = 'f-' + f.k.replace(/\W/g, '-');
    let ctl;
    if (f.type === 'boolean') ctl = toggle(!!v, `data-k="${esc(f.k)}" data-t="bool"`, pretty(f.k));
    else if (/(^|\.)model(\.default)?$|^model\.(default|fallback|summary)/.test(f.k) && MO.length) { const cur = MO.find(m => m.id === (v ?? d)); ctl = pick('model:' + f.k, (cur?.label || v || d || 'Not set') + (v === undefined && d !== undefined ? ', the default' : '')).replace('aria-expanded="false">', 'aria-expanded="false">' + (v ?? d ? brandLogo([v ?? d, cur?.from], 16, false) : '')); }
    else if (f.type === 'select' || Array.isArray(f.options)) ctl = pick('opt:' + f.k, String(v != null ? word(f.k, v) : d !== undefined ? word(f.k, d) + ', the default' : 'Not set'));
    else if (f.type === 'number' || f.type === 'integer' || f.type === 'float') ctl = `<input class="input num" id="${id}" data-k="${esc(f.k)}" data-t="num" inputmode="decimal" value="${esc(v ?? '')}" placeholder="${esc(d ?? '')}">`;
    else if (f.type === 'list' || f.type === 'text' || (typeof v === 'string' && v.length > 60)) ctl = `<textarea class="input" id="${id}" rows="3" data-k="${esc(f.k)}" data-t="${f.type === 'list' ? 'list' : 'str'}">${esc(Array.isArray(v) ? v.join('\n') : v ?? '')}</textarea>`;
    else ctl = `<input class="input" id="${id}" data-k="${esc(f.k)}" data-t="str" value="${esc(v ?? '')}" placeholder="${esc(d ?? 'Not set')}">`;
    const wide = /textarea/.test(ctl);
    // the sentence leads; the raw key ("agent.max_turns") is only in the tooltip and the search, never a label
    return `<div class="sy-set${wide ? ' wide' : ''}${changed ? ' changed' : ''}" title="${esc(f.k)}"><span class="two"><span>${esc(dot(f.description ? f.description.split(/(?<=\.)\s/)[0] : pretty(f.k)))}</span>${changed ? `<small><button type="button" class="txtbtn" data-reset="${esc(f.k)}">Reset to ${esc(fmtVal(word(f.k, d)))}</button></small>` : ''}</span><span class="ctl">${ctl}</span></div>`;
  };
  const save = async (k, v, msg) => {
    const prev = get(C, k); set(C, k, v);
    try { await A.h('/config', agent, { method: 'PUT', body: { config: C } }); A.toast(msg || `Saved for ${A.agentName(agent)}.`); }
    catch (e) { set(C, k, prev); A.toast(e.message, 'neg'); }
    draw();
  };
  el.addEventListener('click', async e => {
    const t = e.target;
    const c = t.closest('[data-cat]'); if (c) { cat = c.dataset.cat; sessionStorage.setItem('aq3-set-cat', cat); q = ''; return draw(); }
    if (t.closest('#s-yaml')) return yaml(A, agent, load);
    const um = t.closest('[data-seg="upd"] [data-v]'); if (um && um.getAttribute('aria-selected') !== 'true') { const mode = um.dataset.v; if (await A.act(null, () => A.ui('/engine-updates/mode', { body: { mode } }), mode === 'off' ? 'Automatic updates are off.' : mode === 'ask' ? 'aqeelOS asks first.' : 'Adaptive updates are on.') !== undefined) { EU = { ...EU, mode }; draw(); } return; }
    const a = t.closest('#s-adv'); if (a) { adv = !adv; localStorage.setItem('aq3-set-adv', adv ? '1' : '0'); return draw(); }
    const sw = t.closest('.sw[data-t="bool"]'); if (sw) return save(sw.dataset.k, sw.getAttribute('aria-checked') !== 'true');
    const rs = t.closest('[data-reset]'); if (rs) return save(rs.dataset.reset, structuredClone(get(DEF, rs.dataset.reset)), 'Back to the engine’s default.');
    if (t.closest('#s-reset')) {
      const gd = fields().filter(f => f.group === cat && get(C, f.k) !== undefined && get(DEF, f.k) !== undefined && !same(get(C, f.k), get(DEF, f.k)));
      if (!await A.confirm({ title: `Reset ${gd.length === 1 ? 'one setting' : wordsLow(gd.length) + ' settings'} in ${cat}?`, body: `They go back to the engine’s default for ${A.agentName(agent)}.`, yes: 'Reset', no: 'Keep', danger: false })) return;
      const prev = structuredClone(C); gd.forEach(f => set(C, f.k, structuredClone(get(DEF, f.k))));
      try { await A.h('/config', agent, { method: 'PUT', body: { config: C } }); A.toast('Reset to the engine’s default.'); } catch (x) { C = prev; A.toast(x.message, 'neg'); }
      return draw();
    }
    const ia = t.closest('[data-inst]'); if (ia) return install(A, ia, I, load);
    if (t.closest('#m-test')) { const to = el.querySelector('#m-to')?.value.trim(); if (!to) return A.toast('Type an address to send the test to.', 'neg'); return A.act(t.closest('#m-test'), () => A.ui('/mail/test', { method: 'POST', body: { to } }), 'Test sent. Check the inbox and the spam folder.'); }
    if (t.closest('#m-save')) return mailSave(A, el, load);
    const ns = t.closest('#n-daily'); if (ns) { const on = ns.getAttribute('aria-checked') !== 'true'; if (await A.act(ns, () => A.ui('/notify-settings', { method: 'PUT', body: { daily: on } }), on ? 'The evening summary is on.' : 'The evening summary is off.') !== undefined) { N = { ...N, daily: on }; draw(); } }
  });
  el.addEventListener('change', e => {
    const x = e.target.closest('[data-k]'); if (!x || x.classList.contains('sw')) return;
    let v = x.value; if (x.dataset.t === 'num') { if (v.trim() === '') v = null; else if (!isFinite(+v)) return A.toast('Use a number.', 'neg'); else v = +v; }
    if (x.dataset.t === 'list') v = v.split('\n').map(s => s.trim()).filter(Boolean);
    clearTimeout(saveT); saveT = setTimeout(() => save(x.dataset.k, v), 50);
  });
  wireMenus(A, el, (n, b) => {
    if (n === 'agent') return A.agents.map(a => ({ label: A.agentName(a), on: a === agent, run: () => { agent = a; sessionStorage.setItem('aq3-set-agent', a); load(); } }));
    if (n === 'cat') { const F = fields(), all = [...[...new Set(F.map(f => f.group))].map(g => [g, g]), ...OWN]; return all.map(([id, l]) => ({ label: l, on: id === cat && !q, run: () => { cat = id; sessionStorage.setItem('aq3-set-cat', cat); q = ''; draw(); } })); }
    if (n === 'more') return [...(A.phone() ? [{ label: 'Edit as YAML', icon: 'doc', run: () => yaml(A, agent, load) }] : []), { label: 'Import a YAML File', icon: 'upload', run: () => importYaml(A, agent, load) }, { label: 'Export as YAML', icon: 'down', run: () => exportYaml(A, agent) }];
    if (n.startsWith('model:')) { const k = n.slice(6); return [...new Set(MO.map(m => m.from))].flatMap((g, i) => [...(i ? ['-'] : []), { head: g + '.' }, ...MO.filter(m => m.from === g).map(m => ({ label: m.label || m.id, av: brandLogo([m.id, m.from], 16, false), on: get(C, k) === m.id, run: () => save(k, m.id, `New chats start with ${m.label || m.id}.`) }))]); }
    if (n.startsWith('opt:')) { const k = n.slice(4), f = S.fields[k]; return (f.options || []).map(o => ({ label: String(word(k, o)), on: same(get(C, k), o), run: () => save(k, o) })); }
    if (n === 'tz') return TZ.filter(z => /^(Asia|Europe|America|Australia|Africa|Pacific)\//.test(z) || z === 'UTC').map(z => ({ label: z, on: z === (I.timezone.zone || I.timezone.box), run: () => A.act(null, () => A.ui('/install/timezone', { method: 'POST', body: { zone: z } }), `Times now show in ${z}.`).then(v => v !== undefined && load()) }));
    if (n === 'mode') return [['direct', 'From the server'], ['smtp', 'Through a mail account']].map(([v, l]) => ({ label: l, on: M.mode === v, run: () => { M.mode = v; draw(); } }));
  });
  await load();
}

const fmtVal = v => v === true ? 'on' : v === false ? 'off' : v == null || v === '' ? 'empty' : Array.isArray(v) ? (v.length ? v.join(', ') : 'empty') : String(v).length > 24 ? String(v).slice(0, 24) + '…' : String(v);
const installTitle = I => !I || I._err ? 'This install.' : `This install runs at ${esc(String(I.address?.url || '').replace(/^https?:\/\//, ''))} on ${esc(String(I.timezone?.zone || I.timezone?.box || 'UTC').split('/').pop().replace(/_/g, ' '))} time.`;

// ---------- this install
function installCard(A, I, EU) {
  if (!I || I._err) return `<section class="card">${failRow('This install', I?._err)}</section>`;
  const row = (t, s, ctl) => `<div class="sy-set"><span class="two"><span>${t}</span><small>${s}</small></span><span class="ctl">${ctl}</span></div>`;
  const sw = (k, on, lbl, dis) => toggle(on, `data-inst="${k}"${dis ? ' disabled' : ''}`, lbl);
  const H = I.hosts || {}, mw = I.maintenance || {};
  return box('This install.', [
    row('Address.', I.address.local ? 'Only this computer reaches it now. Set the address people open it at.' : 'Where people open aqeelOS. Invite links and emails use it.', `<span class="sy-val">${esc(I.address.url)}</span>${btn('Change', { attrs: 'data-inst="address"' })}`),
    row('Time zone.', `Schedules and times in the app use it. The AI box itself runs on ${esc(I.timezone.box || 'UTC')}.`, pick('tz', I.timezone.zone || I.timezone.box || 'UTC')),
    row('Online Code.', I.onlineCode.from === 'env' ? 'Set in this install’s environment, so it can’t be changed here.' : 'Code opens on its own address, so you can use it from your phone. aqeelOS restarts to apply it.', sw('online-code', I.onlineCode.on, 'Online Code', I.onlineCode.from === 'env')),
    row('App addresses.', esc(['Code at ' + (H.codeHost?.value || ''), 'previews at ' + (H.codePreviewHost?.value || ''), 'live apps at ' + (H.liveDomain?.value || '')].join(', ') + '.'), btn('Change', { attrs: 'data-inst="hosts"' })),
    // the same three choices as the AI box's Updates page, saved to the same place
    EU?.mode ? row('Automatic updates.', { off: 'Nothing installs by itself. Updates wait on the AI box’s Updates page.', ask: 'aqeelOS asks you before it installs a new version.', adaptive: 'New versions install by themselves in the maintenance window, and roll back if a channel breaks.' }[EU.mode] || '', seg('upd', [['off', 'Off'], ['ask', 'Ask'], ['adaptive', 'Adaptive']], EU.mode, 'Automatic updates'))
      : row('Automatic updates.', I.autoUpdate.last ? `The last update came ${esc(new Date(I.autoUpdate.last).toLocaleDateString('en-GB', { day: 'numeric', month: 'long' }))}.` : 'New versions install by themselves in the maintenance window.', sw('auto-update', I.autoUpdate.on, 'Automatic updates')),
    row('Maintenance window.', `${esc(dot(mw.text || `${mw.from} to ${mw.to}`))} Updates and engine reloads wait for it, so no reply is cut off.`, btn('Change', { attrs: 'data-inst="maintenance"' })),
    row('Frequent schedules.', 'Asks before an agent makes a schedule that runs more than once an hour.', sw('cadence-rule', I.cadenceRule.on, 'Frequent schedules rule')),
    row('Supervision.', 'A second model reads risky steps before an agent takes them.', sw('supervision', I.supervision.on, 'Supervision')),
    row('Engine.', I.engine?.state === 'ok' ? 'It answers. Its version and uptime are on Health.' : esc(dot(I.engine?.why || 'It does not answer.')), I.engine?.state === 'ok' ? tag('Running', 'pos') : tag('Down', 'neg')),
  ].join(''), { flush: true, foot: `<span>Memory, disk, backups and restarts are in the AI box section.</span><span class="grow"></span><a class="lnk" href="${A.href('box', 'overview')}">Open the AI Box</a>` });
}
async function install(A, b, I, again) {
  const k = b.dataset.inst;
  if (b.classList.contains('sw')) { const on = b.getAttribute('aria-checked') !== 'true'; const v = await A.act(b, () => A.ui('/install/' + k, { method: 'POST', body: { on } }), on ? 'Turned on.' : 'Turned off.'); if (v !== undefined) { if (v?.restart) A.toast('Saved. aqeelOS restarts to apply it.'); again(); } return; }
  if (k === 'address') {
    const f = await A.form({ title: 'The address of this install', sub: 'The full address people open, like https://ai.example.com. aqeelOS checks that it reaches this install.', fields: [{ name: 'url', label: 'Address', value: I.address.url, required: true }], yes: 'Check and Save' });
    if (!f) return;
    const v = await A.act(null, () => A.ui('/install/address', { method: 'POST', body: { url: f.url } })); if (!v) return;
    if (v.saved) { A.toast(`The address is ${v.url}.`); return again(); }
    if (await A.confirm({ title: 'The address did not answer.', body: `${dot(v.check?.why || 'It did not reach this install.')} Save it anyway if the domain is still being set up.`, yes: 'Save Anyway', no: 'Cancel', danger: false }) && await A.act(null, () => A.ui('/install/address', { method: 'POST', body: { url: f.url, anyway: true } }), 'Saved without the check.') !== undefined) again();
  }
  if (k === 'hosts') {
    const H = I.hosts || {}, keys = Object.entries(H);
    const f = await A.form({ title: 'App addresses', sub: 'Host names for Code, its previews and the live apps. aqeelOS restarts to apply them.', fields: keys.map(([k2, h]) => ({ name: k2, label: { codeHost: 'Code', codePreviewHost: 'Code previews', liveDomain: 'Live apps' }[k2] || k2, value: h.value, hint: h.from === 'env' ? `Set by ${h.env} in the environment.` : '' })), yes: 'Save' });
    if (f && await A.act(null, () => A.ui('/install/hosts', { method: 'POST', body: Object.fromEntries(keys.filter(([k2, h]) => h.from !== 'env' && f[k2] !== h.value).map(([k2]) => [k2, f[k2]])) }), 'Saved. aqeelOS restarts to apply them.') !== undefined) again();
  }
  if (k === 'maintenance') {
    const m = I.maintenance || {};
    const f = await A.form({ title: 'Maintenance window', sub: `Updates and engine reloads wait for these hours, in ${m.tz || 'the install’s time zone'}.`, fields: [{ name: 'from', label: 'From', value: m.from, required: true, hint: 'Like 00:00.' }, { name: 'to', label: 'To', value: m.to, required: true }], yes: 'Save' });
    if (f && await A.act(null, () => A.ui('/install/maintenance', { method: 'POST', body: { from: f.from, to: f.to, tz: m.tz } }), 'Saved.') !== undefined) again();
  }
}

// ---------- email sending
function mailCard(M, ok) {
  if (!M || M._err) return `<section class="card">${failRow('Email settings', M?._err)}</section>`;
  const smtp = M.mode === 'smtp';
  // the chip says what we know: set up, or not set up yet; a test is what proves it works
  return box('How email goes out.', `<div class="form">
    <div class="field"><span>Send</span>${pick('mode', smtp ? 'Through a mail account' : 'From the server')}<small class="card-note">${smtp ? 'Reliable: mail goes out through your own account.' : 'Free, and may land in spam. A mail account is more reliable.'}</small></div>
    <label class="field"><span>Send from</span><input class="input" id="m-from" value="${esc(M.from || '')}"></label>
    ${smtp ? `<div class="grid2"><label class="field"><span>Server</span><input class="input" id="m-host" value="${esc(M.host || '')}" placeholder="smtp.gmail.com"></label><label class="field"><span>Port</span><input class="input" id="m-port" inputmode="numeric" value="${esc(String(M.port || ''))}" placeholder="587"></label></div>
    <div class="grid2"><label class="field"><span>Username</span><input class="input" id="m-user" value="${esc(M.user || '')}" autocomplete="off"></label><label class="field"><span>Password</span><input class="input" id="m-pass" type="password" autocomplete="new-password" placeholder="${M.hasPass ? 'Saved. Type to replace it.' : 'An app password'}"></label></div>
    <p class="card-note" style="margin:0">For Gmail, turn on two-step sign-in, make an app password and use smtp.gmail.com on port 587.</p>` : ''}
    <label class="field"><span>Send a test to</span><input class="input" id="m-to" type="email" placeholder="you@example.com"></label></div>`,
  { right: ok ? tag(smtp ? 'Account set' : 'Server', 'grey') : tag('Not set up', 'cau'), foot: `${btn('Send a Test Email', { icon: 'send', attrs: 'id="m-test"' })}<span class="grow"></span>${btn('Save', { kind: 'dark', attrs: 'id="m-save"' })}` });
}
async function mailSave(A, el, again) {
  const v = id => el.querySelector(id)?.value ?? '';
  const mode = el.querySelector('[data-pick="mode"] span').textContent.startsWith('Through') ? 'smtp' : 'direct';
  if (await A.act(el.querySelector('#m-save'), () => A.ui('/mail', { method: 'PUT', body: { mode, from: v('#m-from'), host: v('#m-host'), port: v('#m-port'), user: v('#m-user'), pass: v('#m-pass') || undefined } }), 'Email settings are saved.') !== undefined) again();
}

// ---------- the evening summary, and the cloud fixer's state
function summaryCard(N, CF) {
  const ok = N && !N._err;
  const cf = CF?.rows || [];
  return box('The evening summary.', ok ? `<div class="sy-set" style="padding:0"><span class="two"><span>Send a summary every evening.</span><small>One message with what aqeelOS did by itself that day. It goes where alerts go, set on Teams.</small></span><span class="ctl">${toggle(!!N.daily, 'id="n-daily"', 'Evening summary')}</span></div>` : failRow('The evening summary', N?._err, false))
    + box('The cloud fixer.', cf.length ? cf.map(x => `<div class="sy-set"><span class="two"><span>${esc(x.label)}.</span><small>${esc(x.signedIn ? (x.testOk === false ? 'Signed in, and the last test failed.' : 'Signed in. It takes fixes for aqeelOS’s own code.') : 'Not signed in, so fixes to aqeelOS’s own code wait for a person.')}</small></span><span class="ctl">${x.signedIn ? tag('Signed in', 'pos') : tag('Not signed in', 'grey')}</span></div>`).join('') : '<p class="sy-empty-line">No cloud fixer accounts are set up.</p>', { flush: true });
}

// ---------- YAML: edit, import, export
async function yaml(A, agent, again) {
  let raw = ''; try { raw = (await A.h('/config/raw', agent)).yaml || ''; } catch (e) { return A.toast(e.message, 'neg'); }
  const d = A.drawer({ title: `${esc(A.agentName(agent))}’s settings as YAML.`, sub: 'The whole file. It is checked before it is saved; a mistake shows here and nothing changes.',
    body: `<textarea class="sy-yaml" id="y-t" spellcheck="false" aria-label="Settings as YAML">${esc(raw)}</textarea><p class="note" data-tone="neg" id="y-err" hidden></p>`,
    foot: `<span class="grow"></span>${btn('Cancel', { attrs: 'data-close' })}${btn('Save', { kind: 'dark', attrs: 'id="y-save"' })}` });
  d.querySelector('#y-save').onclick = async e => {
    const er = d.querySelector('#y-err'); er.hidden = true;
    try { e.currentTarget.disabled = true; await A.h('/config/raw', agent, { method: 'PUT', body: { yaml_text: d.querySelector('#y-t').value } }); A.toast('Saved.'); A.closeDrawer(); again(); }
    catch (x) { er.hidden = false; er.innerHTML = `${icon('warn')}<span>${esc(dot(x.message))} Nothing was saved.</span>`; }
    finally { if (e.currentTarget) e.currentTarget.disabled = false; }
  };
}
function importYaml(A, agent, again) {
  const inp = document.createElement('input'); inp.type = 'file'; inp.accept = '.yaml,.yml,text/yaml';
  inp.onchange = async () => {
    const f = inp.files[0]; if (!f) return;
    if (!await A.confirm({ title: `Replace ${A.agentName(agent)}’s settings?`, body: `Every setting is replaced by the ones in ${f.name}. Export the current ones first if you may want them back.`, yes: 'Replace', no: 'Cancel', danger: false })) return;
    if (await A.act(null, async () => A.h('/config/raw', agent, { method: 'PUT', body: { yaml_text: await f.text() } }), `${A.agentName(agent)}’s settings are replaced.`) !== undefined) again();
  };
  inp.click();
}
async function exportYaml(A, agent) {
  try { const y = (await A.h('/config/raw', agent)).yaml || ''; const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([y], { type: 'text/yaml' })); a.download = `${agent}-settings.yaml`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000); }
  catch (e) { A.toast(e.message, 'neg'); }
}
