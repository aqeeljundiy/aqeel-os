// What Code used on the person's own computers, at the end of Usage (it had a page of its own before 28 Dec 2026): tokens per day by
// AI, one table by model, day, project, account or computer, what is left of the Claude and ChatGPT plans, and the prices the cost is
// worked out with. Every computer that is on answers for itself (/usage: one line per answer an AI gave); the page adds them up.
import { icon } from '../icons.js';
import { esc, big, plural, n0, dm, t, clock, alone } from '../fmt.js';
import { btn, seg, table, two, meter, note, preCard } from '../ui.js';
import { brandLogo } from '../cues.js';
import { box, money, pick, wireMenus, stackChart, wireChart, SERIES, rows } from './system-lib.js';
import { win } from './code-ui.js';
import { C, pcName } from './code-api.js';
import { part, quiet, modelWord, AI } from './code-parts.js';

const COLOUR = { claude: SERIES[0], codex: SERIES[1], gemini: SERIES[2] };
const RANGES = [['1', 'Today'], ['7', 'Last 7 days'], ['30', 'Last 30 days'], ['90', 'Last 90 days'], ['0', 'All the time']];
const VIEWS = [['model', 'Model'], ['day', 'Day'], ['project', 'Project'], ['account', 'Account'], ['pc', 'Computer']];
const S = { page: 0, range: '7', view: 'model', ai: '', account: '', project: '' };   // kept while aqeelOS is open
const HERE = 'Only on the computer itself';
const all = l => (l.input || 0) + (l.cachedInput || 0) + (l.cacheWrite || 0) + (l.output || 0) + (l.reasoning || 0);
// what a line would cost at list prices, in dollars; a model without a price falls back to what Claude Code said itself (est)
function costOf(l, prices) {
  const p = prices?.models?.[l.model]; if (!p || p.input == null || p.output == null) return l.reportedCost != null ? { v: l.reportedCost, est: true } : { v: null };
  return { v: ((l.input || 0) * p.input + (l.cachedInput || 0) * (p.cachedInput ?? p.input) + (l.cacheWrite || 0) * (p.cacheWrite ?? p.input) + ((l.output || 0) + (l.reasoning || 0)) * p.output) / 1e6 };
}
const day0 = v => { const d = new Date(v); d.setHours(0, 0, 0, 0); return d.getTime(); };
const add = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x.getTime(); };   // a day is not always 24 hours

// The engine names the account it actually used. Before it answers, only the
// selected agent's matching route can identify a plan. A model name, a pool's
// next member or a local CLI sign-in does not identify a managed account.
const selections = new WeakMap(), readings = new WeakMap();
const modelsAccess = A => !!A.me && A.isAdmin() && A.can('models');
function accounts(A) {
  const me = A.me; if (!modelsAccess(A)) return Promise.resolve(null);
  let read = readings.get(me);
  if (!read || Date.now() - read.at >= 60000) {
    read = { at: Date.now(), result: A.ui('/accounts').catch(() => null) };
    readings.set(me, read);
  }
  return read.result.then(d => A.me === me && modelsAccess(A) ? d : null);
}
const stamped = v => t(v) > 0 && Number.isFinite(t(v));
const timeOf = (v, now) => (day0(t(v)) === day0(now) ? '' : dm(v) + ' ') + clock(v);
const readAt = (v, now) => stamped(v) ? 'Read ' + timeOf(v, now) : 'Last read unknown';
export function limitWindow(w, now = Date.now()) {
  const used = w.usedPercent ?? w.used, reset = w.resetsAt ?? w.resets;
  const expired = stamped(reset) && t(reset) <= now;
  const percent = !expired && Number.isFinite(used) && used >= 0 ? used : null;
  const usage = percent == null ? 'Usage unknown' : percent + '% used';
  const when = !stamped(reset) ? 'Reset unknown' : (expired ? 'Reset ' : 'Resets ') + timeOf(reset, now);
  const left = percent == null ? null : Math.max(0, +(100 - percent).toFixed(2)) + '% left';
  return { label: w.label || 'Plan', percent, usage, left, when };
}
const cleanAccount = s => String(s || '').replace(/ \(aqeelOS Models\)$/, '').replace(/^(aqeelOS Models|default)$/, '');
export function modelLimit(ref, models, limits = {}, now = Date.now()) {
  const { provider, account, agent, model } = ref;
  const name = cleanAccount(account), route = agent && models?.route?.[agent];
  const engine = model?.includes('::') ? model.split('::')[0] : ref.engine;
  const routed = !name && route && (engine ? route.provider === engine : model === 'default') && route.entry;
  let owner = name, windows = [], at;
  if (provider === 'aqeelos') {
    const claude = (models?.accounts || []).filter(a => routed ? routed === 'claude:' + a.id : name && name === a.label);
    const other = (models?.providers || []).filter(p => routed ? routed === 'p:' + p.slug : name && [p.name, p.label].includes(name) && (!engine || p.slug.split('#')[0] === engine));
    if (claude.length + other.length === 1) {
      const a = claude[0] || other[0], key = claude.length ? 'claude:' + a.id : 'p:' + a.slug;
      owner = models.labels?.[key] || a.label || a.email || owner || a.name;
      at = a.usageAt;
      if (claude.length) {
        const u = a.usage || {}, variant = /opus/i.test(model) ? u.opus : /sonnet/i.test(model) ? u.sonnet : null;
        windows = [['5 hours', u.session], ['Week', u.week], ['Model week', variant]].filter(([, w]) => w).map(([label, w]) => ({ ...w, label }));
      } else windows = (a.windows || []).filter(w => !w.scope || w.scope === 'account');
    }
  } else if (name) {
    const exact = Object.values(limits).filter(l => l.provider === provider && l.account === name);
    if (exact.length === 1) { const l = exact[0]; at = l.at; owner = l.email || name; windows = l.windows || []; }
  }
  const all = windows.map(w => limitWindow(w, now)).sort((a, b) => (b.percent ?? -1) - (a.percent ?? -1));
  const who = owner || 'Account unknown', read = readAt(at, now);
  const lines = all.map(w => w.label + ' · ' + w.usage + ' · ' + w.when);
  if (!lines.length) lines.push('Limit and reset unknown');
  const top = all[0];
  const short = top?.percent == null ? '' : `${top.label} ${top.usage}${top.percent >= 75 ? ' · ' + top.when : ''}`;
  return { who, read, lines, windows: all, short, summary: [who, lines[0], read].join(' · ') };
}
export function activeModel(info, last, running) {
  if (running) return { model: info.liveModel || '', engine: info.liveProvider, provider: 'aqeelos', account: info.liveAccount, label: 'In use' };
  if (!info.choice) return null;
  const model = info.choice.id || 'default';
  const chosen = { provider: info.choice.provider, model, name: info.choice.name, agent: info.agent, label: 'Selected' };
  if (info.agent || last?.provider !== chosen.provider || last.model !== model || !cleanAccount(last.account)) return chosen;
  return { ...chosen, account: last.account, label: 'Last reply' };
}
// The picker describes the next prompt. Its agent and account can both differ from this turn.
export function nextModel(info) {
  const choice = activeModel({ choice: info.choice, agent: info.nextAgent }, null, false);
  return choice && { ...choice, label: 'Next' };
}
// A computer's log covers all its projects. Only finished turns are recorded.
// Neither the model picker nor a pool's next account tells us what ran here.
export function chatUsage(data, project, id, info) {
  const lines = id ? data?.lines?.filter(l => l.projectId === project && l.chatId === id) : [];
  const tokens = lines ? lines.reduce((sum, l) => sum + all(l), 0) : null;
  const last = lines?.reduce((a, l) => !a || l.time >= a.time ? l : a, null);
  const ref = info.current || info.liveModel || info.liveAccount ? activeModel(info, null, true)
    : last ? { ...last, label: 'Last reply' } : null;
  const pct = info.context?.pct;
  return { tokens, ref, context: Number.isFinite(pct) && pct >= 0 ? pct : null };
}

function showUsage(A, w, chat) {
  const me = A.me, href = A.can('system/usage') ? A.href('system', 'usage') : A.href('code', 'settings', 'usage');
  return win({ title: 'Chat usage', width: 380, body: '<div role="status">Reading usage…</div>',
    acts: btn('Full usage', { href, attrs: 'data-no' }) + btn('Close', { attrs: 'data-no' }),
    async wire(box) {
      const data = w.c?.id && w.pc.on ? await C.api(w.pc, '/usage').catch(() => null) : null;
      if (!box.isConnected || A.me !== me) return;
      const info = chat.workspace(), body = box.querySelector('[role=status]');
      if (!info) { body.textContent = 'Usage unavailable'; return; }
      const { tokens, context, ref } = chatUsage(data, w.p.id, w.c?.id, info);
      const models = ref?.provider === 'aqeelos' && ref.account ? await accounts(A) : null;
      if (!box.isConnected || A.me !== me) return;
      const plan = ref && modelLimit(ref, models, data?.limits);
      const row = (name, value, sub = '') => '<div class="cn-r">' + two(esc(name), esc(sub)) + '<b>' + esc(value) + '</b></div>';
      body.innerHTML = row('This chat', tokens == null ? 'Unavailable' : n0(tokens) + ' tokens', info.current ? 'Finished turns' : '')
        + row('Context', context == null ? 'Unavailable' : context + '% full')
        + (plan?.windows.some(w => w.left) ? row(plan.who, '', ref.label + ' · ' + plan.read)
          + plan.windows.map(w => row(w.label, w.left || 'Unknown', w.when)).join('') : '<div class="cn-r">Plan usage unavailable</div>');
    },
  });
}

// Never read usage logs from the computer while typing.
export function showModelLimit(A, host, chat, w) {
  const me = A.me, crow = host.querySelector('.cn-comp .cx-crow');
  if (!crow) return;
  const el = document.createElement('button'); el.type = 'button'; el.className = 'cn-limit quiet';
  el.setAttribute('aria-haspopup', 'dialog'); el.textContent = 'Usage';
  host.querySelector('.cn-comp').parentNode.append(el);
  let seq = 0, dialog;
  el.onclick = () => { if (A.me === me && !dialog?.box.isConnected) dialog = showUsage(A, w, chat); };
  async function draw() {
    const n = ++seq;
    if (!el.isConnected || A.me !== me) return;
    const info = chat.workspace(), ref = info && nextModel(info);
    const live = info?.liveModel || info?.liveAccount ? activeModel(info, null, true) : null;
    if (ref) selections.set(me, { pc: w.pc.id, project: w.p.id, chat: w.c?.id, ref, live });
    else selections.delete(me);
    const data = live?.account || ref?.agent ? await accounts(A) : null;
    if (n !== seq || !el.isConnected || A.me !== me) return;
    const { summary, short } = live ? modelLimit(live, data) : {};
    el.dataset.running = live ? 'Running now · ' + modelWord(live.model.split('::').at(-1)) + ' · ' + summary : '';
    const picker = document.querySelector('.cn-choice-menu [data-running-limit]');
    if (picker) { picker.textContent = el.dataset.running; picker.hidden = !el.dataset.running; }
    const label = short ? 'Usage · ' + short : 'Usage';
    if (el.textContent !== label) el.textContent = label; el.classList.toggle('quiet', !short);
    el.title = el.dataset.running || 'Chat usage';
  }
  const watch = new MutationObserver(draw);
  for (const node of [crow, host.querySelector('.cx-tin'), host.querySelector('.cx-runbar')]) if (node) watch.observe(node, { childList: true });
  const timer = setInterval(draw, 10000); draw();
  return () => { seq++; watch.disconnect(); clearInterval(timer); if (dialog?.box.isConnected) dialog.end(); el.remove(); };
}

export function usagePart(A, r, el) {
  let modelData;
  // every line of every computer that answered, with its cost, its project's name and its computer
  const linesOf = list => list.filter(x => x.d && x.pc.on).flatMap(({ pc, d }) => { const names = Object.fromEntries((d.projects || []).map(p => [p.id, p.name])); return d.lines.map(l => ({ ...l, ...costOf(l, d.prices), pc, projectName: l.projectId === 'system' ? 'Code itself' : names[l.projectId] || 'A project that is gone' })); });
  const inRange = l => { const n = +S.range; return !n || l.time >= add(day0(Date.now()), 1 - n); };
  const kept = l => inRange(l) && (!S.ai || l.provider === S.ai) && (!S.account || l.account === S.account) && (!S.project || l.projectId === S.project);
  let CH = null, every = [], D = null;   // what the chart and the menus use, from the last drawing

  function chart(l) {
    const n = +S.range, today = day0(Date.now()), ais = Object.keys(AI).filter(k => every.some(x => x.provider === k)), series = ais.map(k => ({ name: AI[k], c: COLOUR[k] })), first = l.reduce((m, x) => Math.min(m, x.time), Date.now());
    let B = [];   // [start, end, name on the axis, name in the bubble]
    if (n === 1) { for (let h = 0; h < 24; h++) { const a = new Date(today); a.setHours(h); const z = new Date(today); z.setHours(h + 1); B.push([+a, +z, h % 6 ? '' : String(h).padStart(2, '0') + ':00', `${String(h).padStart(2, '0')}:00 to ${String((h + 1) % 24).padStart(2, '0')}:00`]); } }
    else {
      const days = n || Math.max(7, Math.round((today - day0(first)) / 864e5) + 1);
      if (days > 92) { const a = new Date(first); a.setDate(1); a.setHours(0, 0, 0, 0); while (+a <= Date.now()) { const s = +a, name = dm(a).replace(/^\d+ /, ''), year = a.getFullYear(); a.setMonth(a.getMonth() + 1); B.push([s, +a, name, name + ' ' + year]); } }
      else for (let i = days - 1; i >= 0; i--) { const a = add(today, -i), d = new Date(a); B.push([a, add(a, 1), days > 30 ? ((days - 1 - i) % 14 ? '' : dm(a)) : days > 7 ? (A.phone() && i % 5 ? '' : String(d.getDate())) : d.toLocaleDateString('en-GB', { weekday: 'short' }), dm(a)]); }
    }
    const cols = B.map(([a, z, x, label]) => ({ x, label, parts: ais.map(k => l.reduce((s, y) => s + (y.provider === k && y.time >= a && y.time < z ? all(y) : 0), 0)) }));
    CH = { cols, series };
    return stackChart(cols, series, v => big(v));
  }
  function grouped(l) {
    const G = new Map(), v = S.view, key = x => (v === 'model' ? x.provider + '|' + x.model : v === 'day' ? day0(x.time) : v === 'project' ? x.projectId : v === 'account' ? x.provider + '|' + x.account : x.pc.id);
    for (const x of l) { const k = key(x); let g = G.get(k); if (!g) G.set(k, g = { k, x, calls: 0, sent: 0, cached: 0, out: 0, think: 0, cost: 0, none: 0, est: false });
      g.calls++; g.sent += (x.input || 0) + (x.cacheWrite || 0); g.cached += x.cachedInput || 0; g.out += x.output || 0; g.think += x.reasoning || 0; if (x.v == null) g.none++; else { g.cost += x.v; g.est ||= x.est; } }
    return [...G.values()].sort((a, b) => (v === 'day' ? b.k - a.k : b.cost - a.cost || b.calls - a.calls));
  }
  const nameOf = g => ({ model: () => esc(modelWord(g.x.model, g.x.provider)), day: () => esc(dm(g.k)), project: () => esc(g.x.projectName), account: () => esc(accountName(g.x)), pc: () => esc(pcName(g.x.pc)) })[S.view]();
  const accountName = x => (x.account && x.account !== 'default' ? x.account : `The ${AI[x.provider] || ''} account`);
  const leadOf = g => (S.view === 'model' ? brandLogo(g.x.model, 16, false) || brandLogo(g.x.provider, 16) : S.view === 'account' ? brandLogo(g.x.provider, 16) : '');
  const costSay = g => (g.none === g.calls ? 'No price' : money(g.cost) + (g.est ? '*' : ''));
  function what(l) {
    const full = grouped(l), list = S.full ? full : full.slice(0, 31), views = VIEWS.filter(([k]) => k !== 'pc' || D.filter(x => x.d).length > 1), num = v => `<span class="num">${v}</span>`;
    const body = !list.length ? '<p class="sy-empty-line">Code used nothing in these days</p>'
      : A.phone() ? rows(list.map(g => ({ lead: leadOf(g), main: nameOf(g), sub: esc(`${plural(g.calls, 'answer')}, ${big(g.sent + g.cached + g.out + g.think)} tokens`), right: num(costSay(g)) })))
        : table([{ l: VIEWS.find(x => x[0] === S.view)[1] }, ...['Answers', 'Sent', 'Reused', 'Written', 'Thinking', 'Cost'].map(x => ({ l: x, end: true }))], list.map(g => ({ c: [`<span class="sy-lg">${leadOf(g)}<span>${nameOf(g)}</span></span>`, ...[n0(g.calls), big(g.sent), big(g.cached), big(g.out), big(g.think), costSay(g)].map(num)] })));
    const none = new Set(l.filter(x => x.v == null).map(x => x.model)).size, say = [none && `${plural(none, 'model')} ${none === 1 ? 'has' : 'have'} no price yet, so ${none === 1 ? 'its' : 'their'} cost is missing.`, l.some(x => x.est) && 'A cost with a star is what Claude Code said itself.'].filter(Boolean).join(' ');
    const here = D.find(x => x.pc.here && x.d);
    const more = full.length > list.length ? `<div class="cs-more">${btn(`Show All ${full.length}`, { kind: 'ghost', cls: 'btn-sm', attrs: 'data-cp="full"' })}</div>` : '';
    return box('What Code used', `<div class="card-body cs-tools"><div class="sy-viewseg">${seg('cuse', views, S.view, 'Show by')}</div></div>${body}${more}`, { flush: true,
      foot: `<span>${esc(alone(say) || (here ? `Prices of ${dm(here.d.prices.updatedAt)}, in dollars for a million tokens` : 'At list prices'))}</span>${btn('Prices', { cls: 'btn-sm', attrs: `data-cp="prices"${here ? '' : ` disabled title="${HERE}"`}` })}` });
  }
  // Account labels on different computers can be the same. Keep each reading
  // on its own computer and attach the applicable windows to the last selection.
  function applied() {
    const saved = selections.get(A.me);
    const active = D.find(({pc, d}) => d && pc.on && pc.id === saved?.pc && pc.projects?.some(p => p.id === saved.project && !p.archived && (!saved.chat || p.chats?.some(c => c.id === saved.chat && !c.archived))));
    const latest = every.reduce((v, l) => !v || l.time > v.time ? l : v, null);
    const pc = active?.pc || latest?.pc;
    if (!pc) return '';
    const ref = active ? saved.ref : { ...latest, label: 'Last reply', model: latest.requestedModel || latest.model };
    const current = modelLimit(ref, modelsAccess(A) ? modelData : null, D.find(x => x.pc.id === pc.id)?.d?.limits);
    const model = ref.name || modelWord(ref.model?.split('::').at(-1), ref.provider);
    const run = active && saved.live && active.pc.projects.find(p => p.id === saved.project)?.chats?.find(c => c.id === saved.chat && c.busy);
    const live = run ? '<div class="cs-current"><strong>Running now · ' + esc(modelWord(saved.live.model.split('::').at(-1))) + '</strong><p>' + esc(modelLimit(saved.live, modelsAccess(A) ? modelData : null).summary) + '</p></div>' : '';
    return box('Code · Usage left', live + '<div class="cs-current"><strong>' + esc([ref.label === 'In use' ? 'Last seen' : ref.label, model, pcName(pc)].join(' · ')) + '</strong><p>' + esc(current.who + ' · ' + current.read) + '</p>' + current.lines.map(s => '<p>' + esc(s) + '</p>').join('') + '</div>');
  }
  function plans() {
    const list = D.filter(x => x.pc.on).flatMap(({pc,d}) => Object.values(d?.limits || {}).map(l => ({ ...l, pc })));
    const here = D.some(x => x.pc.here && x.pc.on);
    const window = w => {
      if (Number.isFinite(w.balance)) return '<p>Credits left · ' + w.balance.toFixed(2) + '</p>';
      const {label, percent, usage, when} = limitWindow(w);
      if (percent === null) return '<p>' + esc([label, usage, when].join(' · ')) + '</p>';
      return meter(esc(label) + '<span class="sy-dim"> · ' + esc(when) + '</span>', percent + '%', 'used', Math.min(1, percent / 100));
    };
    const one = l => '<div class="cs-plan"><div class="cs-plan-h">' + brandLogo(l.provider, 32) + two(esc(l.email || cleanAccount(l.account) || 'Account unknown'), esc([pcName(l.pc), AI[l.provider], l.plan, readAt(l.at, Date.now())].filter(Boolean).join(' · '))) + '</div><div>' + ((l.windows || []).map(window).join('') || 'Limit and reset unknown') + '</div></div>';
    return box('What you used of your plans', list.length ? `<div class="cs-plans">${list.map(one).join('')}</div>` : '<p class="cs-none">Nothing is read yet. It comes with the next answer of Claude, or press Read Now.</p>', { flush: true,
      right: btn('Read Now', { icon: 'refresh', cls: 'btn-sm', attrs: `data-cp="limits"${here ? '' : ` disabled title="${HERE}"`}` }) });
  }
  const filterSay = () => [S.ai && AI[S.ai], S.account && accountName({ account: S.account, provider: S.ai }), S.project && every.find(l => l.projectId === S.project)?.projectName].filter(Boolean).join(', ') || 'Everything';

  const P = part(A, r, el, 'usage', {
    ask: async pc => {
      const data = await C.api(pc, '/usage');
      if (modelsAccess(A) && (selections.has(A.me) || data.lines.some(l => l.provider === 'aqeelos'))) {
        accounts(A).then(d => { if (d && P.open) { modelData = d; P.later(); } });
      }
      return { ...data, pcId: pc.id };
    }, has: d => selections.get(A.me)?.pc === d.pcId || d.lines.length > 0 || Object.keys(d.limits || {}).length > 0,
    html(list) {
      D = list; every = linesOf(list); CH = null;
      // a page that shows other days takes this part along; after that the part can look at days of its own
      if (P?.at && P.at !== S.page) { S.page = P.at; S.range = String(P.at); }
      if (S.project && !every.some(l => l.projectId === S.project)) S.project = ''; if (S.account && !every.some(l => l.account === S.account)) S.account = '';
      if (S.view === 'pc' && list.filter(x => x.d).length < 2) S.view = 'model';
      const off = list.map(x => quiet(x, 'What it used shows when it is on again.')).join(''), told = list.some(x => x.d && x.pc.on), l = every.filter(kept), T = l.reduce((t, x) => ({ n: t.n + all(x), out: t.out + (x.output || 0) + (x.reasoning || 0), v: t.v + (x.v || 0) }), { n: 0, out: 0, v: 0 }), acc = new Set(l.map(x => x.provider + x.account)).size;
      const say = l.length ? `${plural(l.length, 'answer')} with ${plural(acc, 'account')}: ${big(T.n)} tokens, of which the AI wrote ${big(T.out)}. That is worth ${money(T.v)} at list prices. A Claude or ChatGPT plan is paid monthly, so this is not an extra bill.` : 'Code used nothing here in these days';
      return (told ? `${applied()}<div class="sy-toolrow">${pick('days', RANGES.find(x => x[0] === S.range)[1], { icon: 'calendar' })}${pick('only', filterSay(), { icon: 'filter' })}</div><p class="cs-say">${say}</p>
        ${l.length ? box('Tokens per ' + (S.range === '1' ? 'hour' : CH_day()) + ', by AI', chart(l)) : ''}${what(l)}${plans()}` : list.some(x => x.pc.on && !x.err) ? preCard('Asking your computers') : '') + (off ? `<section class="card"><div class="rows">${off}</div></section>` : '');
    },
    after(host) { if (CH) wireChart(host, CH.cols, CH.series, v => big(v)); },
    wire(host) {
      wireMenus(A, host, k => (k === 'days' ? RANGES.map(([v, label]) => ({ label, on: v === S.range, run: () => { S.range = v; P.draw(); } })) : only()));
      host.addEventListener('click', e => { const v = e.target.closest('[data-seg="cuse"] [data-v]'); if (v) { S.view = v.dataset.v; S.full = false; P.draw(); host.querySelector(`[data-seg="cuse"] [data-v="${S.view}"]`)?.focus({ preventScroll: true }); } });
    },
    on: {
      async limits(b) { const pc = C.here, x = await A.act(b, () => C.api(pc, '/usage/limits/sync', {}), 'Your plans are read again'); if (x) { P.know(pc).d.limits = x.limits; P.draw(); } },
      full: () => { S.full = true; P.draw(); },
      prices: () => prices(),
    },
  });
  const CH_day = () => (S.range === '0' && every.length && (day0(Date.now()) - day0(Math.min(...every.map(l => l.time)))) / 864e5 > 91 ? 'month' : 'day');
  // one choice of each kind at a time; a second press takes it away again
  function only() {
    const uniq = (k, name) => [...new Map(every.filter(l => l[k]).map(l => [l[k], name(l)]))], set = (k, v) => { S[k] = S[k] === v ? '' : v; P.draw(); };
    const g = (head, k, l) => (l.length > 1 || S[k] ? [{ head }, ...l.map(([v, label]) => ({ label, on: S[k] === v, run: () => set(k, v) }))] : []);
    return [{ label: 'Everything', on: !S.ai && !S.account && !S.project, run: () => { S.ai = S.account = S.project = ''; P.draw(); } }, ...g('Only this AI', 'ai', uniq('provider', l => AI[l.provider] || l.provider)), ...g('Only this account', 'account', uniq('account', accountName)), ...g('Only this project', 'project', uniq('projectId', l => l.projectName).sort((a, b) => a[1].localeCompare(b[1])))];
  }

  // ---------- the prices, in a panel: dollars for a million tokens, by hand or read from the official pages ----------
  const KINDS = [['input', 'Sent'], ['cachedInput', 'Reused'], ['cacheWrite', 'Kept to reuse'], ['output', 'Written']];
  function prices() {
    const pc = C.here, k = P.know(pc); let t = 0, open = true, busy = '';
    const used = () => new Set(k.d.lines.map(l => l.model)), needs = id => { const p = k.d.prices.models[id]; return used().has(id) && (p?.input == null || p.output == null); };
    const row = id => `<fieldset class="cs-price"><legend>${brandLogo(id, 16, false)}<span>${esc(modelWord(id))}</span>${needs(id) ? '<span class="tag" data-tone="cau">Needs a price</span>' : ''}</legend>${KINDS.map(([f, label]) => `<label><span>${label}</span><input class="input" inputmode="decimal" data-id="${esc(id)}" data-kind="${f}" value="${esc(k.d.prices.models[id]?.[f] ?? '')}" placeholder="None" autocomplete="off"></label>`).join('')}</fieldset>`;
    const d = A.drawer({ title: 'Prices', sub: '', onClose: () => { open = false; clearTimeout(t); } }), body = d.querySelector('.drawer-body'), foot = d.querySelector('.drawer-foot');
    const paint = () => {
      const ids = [...new Set([...Object.keys(k.d.prices.models), ...used()])].filter(m => m && m !== 'default').sort(), mine = ids.filter(m => used().has(m)), rest = ids.filter(m => !used().has(m));
      const sub = d.querySelector('.drawer-head p'); sub.hidden = false; sub.textContent = `US dollars for a million tokens, from ${dm(k.d.prices.updatedAt)}`;
      body.innerHTML = `<div class="cs-stack"><div data-busy role="status">${busy}</div>${mine.length ? `<h4 class="cs-h4">Models Code used</h4>${mine.map(row).join('')}` : ''}${rest.length ? `<h4 class="cs-h4">Other models</h4>${rest.map(row).join('')}` : ''}<p class="cs-hint">${esc(String(k.d.prices.source || '').replace(/ Use Sync prices.*$/, ''))}</p></div>`;
      foot.innerHTML = `${btn('More', { attrs: 'data-x="more" aria-haspopup="menu"' })}<span class="grow"></span>${btn('Cancel', { attrs: 'data-close' })}${btn('Save', { kind: 'dark', attrs: 'data-x="save"' })}`; foot.hidden = false;
    };
    const say = html => { busy = html; const b = body.querySelector('[data-busy]'); if (b) b.innerHTML = html; };
    // an AI on this computer opens the official pages and reads them; it is asked every 2 seconds how far it is, only while the panel is open
    async function read(ai) {
      say(note(`${AI[ai]} opens the official price pages`, 'refresh'));
      try {
        const { id } = await C.api(pc, '/usage/prices/sync', { provider: ai });
        for (;;) {
          await new Promise(ok => { t = setTimeout(ok, 2000); }); if (!open) return;
          const x = await C.api(pc, '/usage/prices/sync?id=' + id); if (!open) return;
          if (['running', 'waiting'].includes(x.state)) { const last = x.events.filter(e => e.type === 'tool').at(-1); say(note(`${AI[ai]} reads the price pages${last ? '. ' + esc(String(last.detail || last.text).slice(0, 60)) : ''}`, 'refresh')); continue; }
          if (x.error || !x.prices) throw Error(x.error || 'No prices came back');
          k.d.prices = x.prices; busy = ''; paint(); P.draw(); A.toast('Prices are read from the official pages'); return;
        }
      } catch (e) { if (open) say(note(`The prices were not read. ${esc(e.message)} You can try again, or write them here.`, 'warn', 'cau')); }
    }
    paint();
    d.onclick = async e => {
      const b = e.target.closest('[data-x]'); if (!b) return;
      if (b.dataset.x === 'more') return A.popover(b, [{ label: 'Read With Claude', icon: 'refresh', run: () => read('claude') }, { label: 'Read With ChatGPT', icon: 'refresh', run: () => read('codex') }, '-',
        { label: 'Back to the First Prices', icon: 'undo', run: async () => { if (!await A.confirm({ title: 'Go back to the first prices?', body: 'The prices you wrote or read since then go away.', yes: 'Go Back' })) return; const x = await A.act(b, () => C.api(pc, '/usage/prices/reset', {}), 'The first prices are back'); if (x) { k.d.prices = x; paint(); P.draw(); } } }], { alignLeft: true });
      const bad = [...body.querySelectorAll('[data-id]')].find(i => i.value.trim() && !(Number(i.value.replace(',', '.')) >= 0)); if (bad) { bad.focus(); return A.toast('Write a price as a number, like 2.5', 'neg'); }
      const models = {}; for (const i of body.querySelectorAll('[data-id]')) (models[i.dataset.id] ??= {})[i.dataset.kind] = i.value.trim().replace(',', '.');
      // a cost needs both what was sent and what was written: half a price would save and still leave the cost empty
      const half = Object.entries(models).find(([, p]) => Object.values(p).some(Boolean) && !(p.input && p.output));
      if (half) { const [id, p] = half, f = p.input ? 'output' : 'input'; [...body.querySelectorAll('[data-id]')].find(i => i.dataset.id === id && i.dataset.kind === f)?.focus(); return A.toast(`${modelWord(id)} also needs the price for ${f === 'input' ? 'sent' : 'written'} words`, 'neg'); }
      const x = await A.act(b, () => C.api(pc, '/usage/prices', { models }), 'Prices saved'); if (x) { k.d.prices = x; P.draw(); A.closeDrawer(); }
    };
  }
  return P;
}
