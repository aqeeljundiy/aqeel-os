// System › Usage (board "Apps9 aqeelOS System Usage"): what the agents cost, from the usage ledger every AI call writes
// (/ui/usage/ledger), in rupiah or US dollars over 7, 30 or 90 days. Cost per day by agent, then one table of what it cost by
// agent, model, person, schedule or provider (with each agent's daily budget), then chats and tokens, you today and token
// savings folded. New version 23 Dec 2026: every split of the cost is a tab of the one table; on a phone an agent opens a panel.
// Data (old front end pages.js PAGES.usage; server ledger.mjs): /ui/usage/ledger?days=N[&agent=], /ui/usage?days=N,
// /ui/usage/savings, PUT /ui/usage/budget {agent, tokens}, /ui/fx. At the end what Code used on the person's own computers (code-usage.js).
import { icon } from '../icons.js';
import { brandLogo } from '../cues.js';
import { esc, big, pct, dm, words, n0, plural, listWords, alone, ago } from '../fmt.js';
import { head, seg, icbtn, btn, empty, skHead, sk, tag, field, fold, wireSort } from '../ui.js';
import { usd } from './lib.js';
import { box, money, cur, setCur, loadRate, stackChart, wireChart, SERIES, rows, kvRows } from './system-lib.js';

const VIEWS = [['agent', 'Agent'], ['model', 'Model'], ['person', 'Person'], ['schedule', 'Schedule'], ['provider', 'Provider']];
const modelName = m => String(m || '').replace(/^claude-/, '').replace(/^(\w)/, c => c.toUpperCase()).replace(/-(\d+)-(\d+)$/, ' $1.$2').replace(/-/g, ' ');
const day = d => new Date(d + 'T12:00:00');
// a schedule's folder in brackets ("[Client reports] Weekly report") is the list it sits in, not part of its name
const unbracket = t => String(t || '').replace(/\[[^\]]{1,40}\]\s*/g, '').trim();

export async function render(A, r, el) {
  await A.css('system');
  if (!A.isAdmin() && !A.can('usage')) { el.innerHTML = `<div class="card">${empty('Usage is for admins', 'Ask an admin if you need to see what the agents cost', 'pulse')}</div>`; return; }
  let days = +(localStorage.getItem('aq3-usage-days') || 7), view = 'agent';
  // currency, days and Load Again are the page's own controls: a row under the heading, never the top bar (the phone top bar rule)
  A.bar('');
  const tools = () => `<div class="sy-toolrow" id="u-tools">${seg('cur', [['IDR', 'Rupiah'], ['USD', 'US dollars']], cur(), 'Currency')}${seg('days', [['7', '7 days'], ['30', '30 days'], ['90', '90 days']], String(days), 'Days')}<span class="grow"></span>${icbtn('refresh', 'Load again', { attrs: 'id="u-re"' })}</div>`;
  const bh = el;
  bh.addEventListener('click', e => {
    const b = e.target.closest('#u-tools .seg [data-v]'); if (b) { const s = b.closest('.seg').dataset.seg || b.closest('.seg').getAttribute('aria-label');
      if (/cur/i.test(s)) {
        if (cur() === b.dataset.v) return;
        setCur(b.dataset.v);
        b.closest('.seg').querySelectorAll('[data-v]').forEach(x => x.setAttribute('aria-selected', x === b));
        if (ready) draw(); // a pending ledger will use the newly selected currency when it arrives
        return;
      }
      if (days === +b.dataset.v) return;
      days = +b.dataset.v; localStorage.setItem('aq3-usage-days', days);
      b.closest('.seg').querySelectorAll('[data-v]').forEach(x => x.setAttribute('aria-selected', x === b)); load(); }
    if (e.target.closest('#u-re')) { own?.load(); load(); }
  });
  // the part of the person's own computers stands under the page once the page is drawn, and never holds it up
  let own = null, drawn = false, ready = false; const putOwn = () => { drawn = true; own?.place(days); };
  import('./code-usage.js').then(m => { if (!r.alive()) return; own = m.usagePart(A, r, el); if (drawn) putOwn(); }).catch(() => {});
  const loading = () => { ready = drawn = false; el.innerHTML = skHead() + tools() + `<div class="stack"><section class="card"><div class="card-head"><h3>Cost per day, by agent</h3></div><div class="card-body">${sk(100, 200)}</div></section><section class="card"><div class="card-head"><h3>What it cost</h3></div><div class="card-body">${sk(80)}${sk(60)}${sk(70)}</div></section></div><p class="sk-note" data-loading>Reading the usage ledger</p>`; };
  let L, P, U, S, M, J = [], top = [], per = {}, turn = 0, talk = null, C = null, cFor = 0;
  const load = async () => {
    // only the newest load draws: a slow answer for 7 days never lands on the 30 days picked after it
    const my = ++turn, mine = () => r.alive() && my === turn;
    loading(); talk = null; U = undefined;
    // the count of chats can take a minute after the server restarts (it reads every chat again), and only one row under the
    // table uses it: the page never waits for it, the row fills in when it comes (23 Dec 2026). undefined: still counting
    A.ui('/usage', { q: { days } }).catch(() => null).then(v => { if (!mine()) return; U = v; const d = talk && el.querySelector('#u-talk'); if (d) { const [sub, body] = talk(); d.querySelector('summary small').innerHTML = esc(sub); d.querySelector('.card-body').innerHTML = body; } });
    try {
      const got = await Promise.all([A.ui('/usage/ledger', { q: { days } }), A.ui('/usage/ledger', { q: { days: days * 2 } }), A.ui('/usage/savings').catch(() => null), A.ui('/usage/ledger', { q: { days: 1 } }).catch(() => null),
        // the schedules' names, as Activity shows them, for runs whose name the ledger did not keep
        A.h('/cron/jobs', 'default', { q: { profile: 'all' } }).then(j => (Array.isArray(j) ? j : j?.jobs) || [], () => []), loadRate(A)]);
      if (!mine()) return;
      [L, P, S, M, J] = got;
      top = (L.agent || []).slice().sort((a, b) => b.usd - a.usd).slice(0, 3).map(a => a.key);
      const each = Object.fromEntries(await Promise.all(top.map(a => A.ui('/usage/ledger', { q: { days, agent: a } }).then(j => [a, j], () => [a, null]))));
      if (!mine()) return;
      per = each;
    } catch (e) { if (mine()) { el.innerHTML = A.fail('usage', e); putOwn(); } return; }
    draw();
  };
  const foldOf = (t, sub, body, o) => fold(t, esc(sub), `<div class="card-body">${body}</div>`, o).replace('class="card fold"', 'class="fold"');
  // Code is counted elsewhere and comes in under the page, once per choice of days
  const askCode = async () => { const d = cFor = days; C = null; const v = await A.ui('/code/usage', { q: { days: d } }).catch(() => null); if (!r.alive() || cFor !== d) return; C = codeUse(A, v); if (C && !el.querySelector('#u-code')) el.querySelector('.sy-folds')?.insertAdjacentHTML('beforeend', foldOf('Code', ...C, { id: 'u-code' })); };
  const draw = () => {
    ready = true;
    if (cFor !== days) askCode();
    // the ledger counts today as well: a 7-day chart shows exactly the last 7 days
    if ((L.days || []).length > days) L.days = L.days.slice(-days);
    const T = L.total || {}, prev = (P.days || []).slice(0, Math.max(0, (P.days || []).length - (L.days || []).length)).reduce((s, d) => s + (d.usd || 0), 0);
    const ch = prev > 0 ? (T.usd - prev) / prev : null;
    // reuse is the cached share of every token sent, the same split the table's "Where tokens go" shows, so it is the two
    // numbers under it divided (21 Dec audit round 3: 79% over 71,3 jt of 92,9 jt, which is 77%)
    const sent = (T.read || 0) + (T.cached || 0) + (T.written || 0), reuse = sent ? (T.cached || 0) / sent : 0;
    const span = days === 7 ? 'this week' : `in the last ${days} days`;
    const title = !T.calls ? `No AI calls ${span}` : `${money(T.usd)} ${span}`;
    const line = !T.calls || ch == null ? '' : Math.abs(ch) < 0.005 ? 'The same as before' : `${pct(Math.abs(ch))} ${ch > 0 ? 'more' : 'less'} than ${days === 7 ? 'last week' : 'the days before'}`;
    const how = 'Every AI call the agents make is written down: which agent, for whom, on which model, and what it cost at list prices. A Claude or ChatGPT plan is paid monthly, so its cost here is what the same calls would cost through an API key.';
    if (!T.calls) { el.innerHTML = head(title, line, how) + tools() + `<div class="card">${empty(`No AI calls in these ${words(days).toLowerCase()} days`, 'Calls show here as soon as an agent answers a chat or runs a schedule', 'pulse', '', `<a class="btn" href="${A.href('chat')}">Open Chat</a>`)}</div>`; A.crumb(); putOwn(); return; }

    // cost per day, by the top three agents and the rest
    const series = [...top.map((a, i) => ({ name: esc(A.agentName(a)), c: SERIES[i] })), { name: 'Other agents', c: SERIES[3] }];
    const pmap = Object.fromEntries(top.map(a => [a, Object.fromEntries((per[a]?.days || []).map(d => [d.day, d.usd || 0]))]));
    const cols = (L.days || []).map(d => { const parts = top.map(a => pmap[a][d.day] || 0); const rest = Math.max(0, (d.usd || 0) - parts.reduce((s, v) => s + v, 0)); return { x: days > 30 ? '' : days > 7 ? String(day(d.day).getDate()) : day(d.day).toLocaleDateString('en-GB', { weekday: 'short' }), label: dm(day(d.day)), parts: [...parts, rest] }; });
    if (days > 30) cols.forEach((c, i) => { if (i % 14 === 0) c.x = dm(day(L.days[i].day)); });
    const f = (v, axis) => axis ? short(v) : money(v);
    const chart = box('Cost per day, by agent', stackChart(cols, series, f), { right: `<span class="sy-dim sy-r">At list prices</span>` });

    const tbl = box('What it cost', `<div class="card-body" style="padding-bottom:0"><div class="sy-viewseg">${seg('view', VIEWS, view, 'View by')}</div></div><div id="u-tbl">${callTable(view)}</div>`, { flush: true, foot: L.estimatedNote ? `<span>${esc(alone(L.estimatedNote))}</span>` : '' });

    // what stands under the table: figures worth a look now and then, each said in its own row and opened for the rest
    const used = sent ? `${big(T.cached || 0)} of ${big(sent)} tokens were reused, which is ${pct(reuse)}.` : '';
    talk = () => {
      const chats = U ? Object.values(U.byAgent || {}).reduce((s, a) => s + (a.chats || 0), 0) : null;
      const said = `${chats ? `${plural(chats, 'chat')} made ${plural(T.calls, 'AI call')}` : `The agents made ${plural(T.calls, 'AI call')}`}${used ? '. ' + used : ''}`;
      return [said, kvRows([U === undefined ? ['Chats', 'Still counting'] : chats == null ? null : ['Chats', n0(chats)], ['AI calls', n0(T.calls)], T.errors ? ['Calls that failed', n0(T.errors)] : null, T.est ? ['Calls with an estimated cost', n0(T.est)] : null, ['Tokens sent', big(sent)], ['Reused from the cache', `${big(T.cached || 0)}, ${pct(reuse)}`], ['Tokens in and out', big(T.tokens || 0)]])];
    };
    const mine = (M?.person || []).find(p => p.key === A.me.id), sv = savings(S);
    const more = [['Chats and tokens', ...talk(), { id: 'u-talk' }],
      ['You today', mine ? `You made ${plural(mine.calls, 'AI call')}, which cost ${money(mine.usd)}` : 'You made no AI calls today', mine ? kvRows([['Cost', money(mine.usd)], ['AI calls', n0(mine.calls)], ['Tokens', big(mine.tokens)]]) : '<p class="sy-empty-line" style="padding:0">Your chats with an agent count here, from midnight</p>'],
      ...(sv ? [['Token savings, for every agent on this server', sv.say, sv.body]] : []), ...(C ? [['Code', ...C, { id: 'u-code' }]] : [])];
    el.innerHTML = head(title, line, how) + tools() + `<div class="stack">${chart}${tbl}<section class="card sy-folds">${more.map(x => foldOf(...x)).join('')}</section></div>`;
    wireChart(el, cols, series, v => money(v));
    wireSort(el);
    A.crumb(); putOwn();
  };
  // an agent's average list price per token over the shown days (dollars), for budgets shown in money
  const perTok = a => { const x = (L.agent || []).find(y => y.key === a); return x && x.tokens ? x.usd / x.tokens : 0; };
  // runs whose schedule name was not kept are grouped per agent under that agent's schedules, by name, never "A scheduled run"
  const jobsOf = a => J.filter(j => (j.profile || j.agent || 'default') === a).map(j => unbracket(j.name)).filter(Boolean);
  const schedRows = () => {
    const all = (L.schedule || []).slice().sort((a, b) => b.usd - a.usd), list = all.filter(s => s.kind !== 'chat'), chat = all.filter(s => s.kind === 'chat'), named = s => s.name && s.name !== 'A scheduled run';
    const calls = s => plural(s.calls, 'call') + (s.errors ? `, ${n0(s.errors)} failed` : ''), num = v => `<span class="num">${money(v)}</span>`;
    const out = list.map(s => { const ag = s.agentName || A.agentName(s.agent);
      return named(s) ? { main: esc(unbracket(s.name)), sub: esc(`${ag}, ${calls(s)}`), right: num(s.usd) } : { main: esc(ag + "'s schedules"), sub: esc(`${listWords(jobsOf(s.agent)) || 'Its schedules'}, ${calls(s)}`), right: num(s.usd) }; });
    if (chat.length) out.push({ main: 'Chats, for comparison', sub: esc(`People and channels, ${plural(chat.reduce((n, s) => n + s.calls, 0), 'call')}`), right: num(chat.reduce((n, s) => n + s.usd, 0)) });
    return (list.length ? '' : '<p class="sy-empty-line">No schedule made an AI call in these days</p>') + (out.length ? rows(out) : '');
  };
  // an agent on a phone: a row that opens its panel, where its numbers and its daily budget are (a table is too wide there)
  const budOf = a => (L.budgets || []).find(b => b.agent === a);
  const budSay = (b, ppt) => ppt ? `${money(b.used * ppt)} of ${money(b.budget * ppt)}` : `${big(b.used)} of ${big(b.budget)} tokens`;
  const budTag = b => (b && b.pct >= 80 ? tag(b.pct >= 100 ? 'Over' : 'Near', b.pct >= 100 ? 'neg' : 'cau') : '');
  const agentRows = list => `<div class="rows">${list.map(x => { const b = budOf(x.key); return `<button type="button" class="r sy-open" data-agent="${esc(x.key)}">${A.av(x.key, 32)}<span class="two"><span>${esc(x.name || A.agentName(x.key))}</span><small>${esc(`${plural(x.calls, 'call')}, ${b ? budSay(b, perTok(x.key)) + ' today' : 'no daily budget'}`)}</small></span>${budTag(b)}<span class="num">${money(x.usd)}</span>${icon('right', 'chev')}</button>`; }).join('')}</div>`;
  const callTable = v => {
    const list = (L[v] || []).slice().sort((a, b) => b.usd - a.usd);
    if (!list.length) return '<p class="sy-empty-line">No calls in these days</p>';
    if (v === 'schedule') return schedRows();
    if (v === 'agent' && A.phone()) return agentRows(list);
    const budgets = Object.fromEntries((L.budgets || []).map(b => [b.agent, b]));
    const name = x => v === 'agent' ? `<span class="who">${A.av(x.key, 24)}${esc(x.name || A.agentName(x.key))}</span>` : v === 'person' ? esc(x.key === '_work' ? 'Schedules and background work' : x.name) : v === 'model' ? (m => `<span class="sy-lg">${brandLogo(m.name, 16)}<span>${esc(modelName(m.name))}</span></span>`)(x) : esc(String(x.name || x.key).replace(' · ', ', '));
    const share = x => { const all = (x.read || 0) + (x.cached || 0) + (x.written || 0) || 1; return `<span class="sy-share" title="New text ${pct((x.read || 0) / all)}, reused ${pct((x.cached || 0) / all)}"><i><b style="width:${((x.cached || 0) / all * 100).toFixed(1)}%" class="r"></b><b style="left:${((x.cached || 0) / all * 100).toFixed(1)}%;width:${((x.read || 0) / all * 100).toFixed(1)}%"></b></i><small class="num">${pct((x.cached || 0) / all)} reused</small></span>`; };
    const bud = x => { const b = budgets[x.key]; return b ? `<button class="txtbtn" data-budget="${esc(x.key)}">${budSay(b, perTok(x.key))}</button> ${budTag(b)}` : `<button class="txtbtn sy-setb" data-budget="${esc(x.key)}">Set a Budget</button>`; };
    const cols = [{ l: VIEWS.find(x => x[0] === v)[1], sort: 'txt' }, { l: 'Calls', end: true, sort: 'num' }, ...(v === 'model' ? [{ l: 'Tokens', end: true, sort: 'num' }] : []), { l: 'Where tokens go', mid: true }, ...(v === 'agent' && A.isAdmin() ? [{ l: 'Daily budget', mid: true }] : []), { l: 'Cost', end: true, sort: 'num' }];
    return `<div class="tbl-wrap"><table class="tbl"><thead><tr>${cols.map((c, i) => `<th class="${c.end ? 'end' : c.mid ? 'mid' : ''}"${c.sort ? ` data-sort="${c.sort}" data-i="${i}" tabindex="0" aria-sort="none"` : ''}>${c.sort ? `<span>${c.l}</span>${icon('sort', 'srt')}` : c.l}</th>`).join('')}</tr></thead><tbody>${list.map(x => `<tr><td data-v="${esc(x.name || x.key)}">${name(x)}</td><td class="end num" data-v="${x.calls}">${n0(x.calls)}${x.errors ? `<small class="neg"> ${n0(x.errors)} failed</small>` : ''}</td>${v === 'model' ? `<td class="end num" data-v="${x.tokens || 0}">${big(x.tokens || 0)}</td>` : ''}<td class="mid">${share(x)}</td>${v === 'agent' && A.isAdmin() ? `<td class="mid">${bud(x)}</td>` : ''}<td class="end num" data-v="${x.usd}">${money(x.usd)}${x.est ? '<small class="sy-dim"> est</small>' : ''}</td></tr>`).join('')}</tbody></table></div>`;
  };
  el.addEventListener('click', async e => {
    const s = e.target.closest('[aria-label="View by"] [data-v]');
    if (s) { view = s.dataset.v; s.parentElement.querySelectorAll('[data-v]').forEach(x => x.setAttribute('aria-selected', x === s)); el.querySelector('#u-tbl').innerHTML = callTable(view); wireSort(el); return; }
    const ag = e.target.closest('[data-agent]'); if (ag) return agentPanel(ag.dataset.agent);
    const b = e.target.closest('[data-budget]'); if (b) {
      const a = b.dataset.budget, B = budForm(a);
      const v = await A.form({ title: `Daily budget for ${A.agentName(a)}`, sub: B.sub, fields: [{ name: 'amt', label: B.label, type: 'number', value: B.now, hint: 'Leave it empty for no budget' }], yes: 'Save' });
      if (v) saveBudget(null, a, v.amt);
    }
  });
  // the engine counts a budget in tokens; people set it in money, at this agent's own average price per token
  const inRp = () => (cur() === 'USD' ? 1 : (+localStorage.getItem('aq3-idr') || 16500));
  const budForm = a => { const now = budOf(a)?.budget || 0, ppt = perTok(a), usd_ = cur() === 'USD', n = A.agentName(a);
    return { ppt, now: now ? String(ppt ? +(now * ppt * inRp()).toFixed(usd_ ? 2 : 0) : now) : '', label: ppt ? `${usd_ ? 'Dollars' : 'Rupiah'} a day` : 'Tokens a day', field: ppt ? `Daily budget in ${usd_ ? 'dollars' : 'rupiah'}` : 'Daily budget in tokens',
      sub: ppt ? `In ${usd_ ? 'US dollars' : 'rupiah'} a day, counted from midnight, at ${n}'s average price of the last ${days} days. Health warns you at 80% and at 100%. The agent keeps working; this is a warning, not a stop.` : 'Tokens a day, counted from midnight. This agent made no priced calls yet, so the budget is in tokens. Health warns you at 80% and at 100%.' }; };
  const saveBudget = async (btn_, a, amt) => {
    const ppt = perTok(a), n = Math.max(0, +amt || 0), tokens = ppt ? Math.round(n / inRp() / ppt) : Math.round(n);
    const ok = await A.act(btn_, () => A.ui('/usage/budget', { method: 'PUT', body: { agent: a, tokens } }), tokens ? `${A.agentName(a)} has a budget of ${ppt ? money(tokens * ppt) : big(tokens) + ' tokens'} a day` : `${A.agentName(a)} has no budget`) !== undefined;
    if (ok) load();
    return ok;
  };
  const agentPanel = a => {
    const x = (L.agent || []).find(y => y.key === a); if (!x) return;
    const all = (x.read || 0) + (x.cached || 0) + (x.written || 0) || 1, b = budOf(a), B = budForm(a), n = x.name || A.agentName(a), T = L.total?.usd || 0;
    const d = A.drawer({ title: esc(n.replace(/\.$/, '')), sub: `What it cost in the last ${days} days`,
      body: `<form class="sy-panel" id="u-bf"><div><div class="sy-big num">${money(x.usd)}</div><p class="sy-dim">${T ? `${pct(x.usd / T)} of what all agents cost, at list prices` : 'At list prices'}</p></div>${kvRows([['AI calls', n0(x.calls)], x.errors ? ['Calls that failed', n0(x.errors)] : null, ['Text reused', pct((x.cached || 0) / all)], ['Daily budget', b ? `${budSay(b, B.ppt)} ${budTag(b)}` : 'None']])}
        ${A.isAdmin() ? field({ name: 'amt', label: B.field, type: 'number', value: B.now, placeholder: 'No budget', attrs: 'inputmode="numeric" min="0"', hint: `Counted from midnight. Health warns you at 80% and at 100%. ${n} keeps working; this is a warning, not a stop.` }) : ''}</form>`,
      foot: A.isAdmin() ? `<span class="grow"></span>${btn('Cancel', { attrs: 'data-close' })}${btn(b ? 'Save' : 'Set a Budget', { kind: 'dark', attrs: 'data-bs' })}` : '' });
    d.querySelector('.sy-panel').onsubmit = e => { e.preventDefault(); d.querySelector('[data-bs]')?.click(); };
    const go = d.querySelector('[data-bs]'); if (go) go.onclick = async () => { if (await saveBudget(go, a, d.querySelector('[name=amt]').value)) A.closeDrawer(); };
  };
  await load();
  return () => own?.leave();
}

function short(v) {
  if (cur() === 'USD') return v >= 1000 ? '$' + (v / 1000).toFixed(v % 1000 ? 1 : 0) + 'k' : '$' + (v >= 10 ? Math.round(v) : +v.toFixed(1));
  const rp = v * (+localStorage.getItem('aq3-idr') || 16500);
  return rp >= 1e6 ? (rp / 1e6).toFixed(rp % 1e6 ? 1 : 0).replace('.', ',') + ' jt' : rp >= 1e3 ? Math.round(rp / 1e3) + ' rb' : String(Math.round(rp));
}

// Code runs (the desktop app and online), counted apart from the ledger: by person, agent and project; admins also see what agents
// did in projects on people's computers. /ui/code/usage {byPerson, byAgent, byProject, people, bridge}
export function codeUse(A, c) {
  const l = o => Object.entries(o || {}).sort((a, b) => (b[1].input + b[1].output) - (a[1].input + a[1].output)), runs = l(c?.byPerson).reduce((n, x) => n + (x[1].runs || 0), 0) || l(c?.byAgent).reduce((n, x) => n + (x[1].runs || 0), 0), br = c?.bridge || [];
  if (!runs && !br.length) return null;
  const part = (t, list, name, pic) => (list.length ? `<h4 class="sy-dh">${t}</h4>${rows(list.map(([k, o]) => ({ cls: 'one', lead: pic?.(k), main: esc(name(k)), sub: esc(`${plural(o.runs || 0, 'run')}, ${big(o.cache || 0)} tokens reused`), right: `<span class="num">${big((o.input || 0) + (o.output || 0))} tokens</span>` })))}` : '');
  const who = k => (k === A.me.id ? 'You' : c.people?.[k]?.name || k), ag = k => (k === '(no agent)' ? 'No agent' : A.agentName(k));
  const did = br.length ? `<h4 class="sy-dh">Agents in projects on computers</h4>${rows(br.map(x => ({ cls: 'one', lead: A.av(x.agent, 24), main: esc(`${A.agentName(x.agent)}: ${String(x.tool || '').replace(/^project_/, '').replace(/_/g, ' ')} ${x.what || ''}`.trim()), sub: esc(alone([[x.project, x.userName, x.device].filter(Boolean).join(', '), x.ok ? '' : `Refused: ${x.note || 'no reason given'}`].filter(Boolean).join('. '))), right: `<span class="num">${esc(ago(x.time))}</span>` })))}` : '';
  return [runs ? `${plural(runs, 'run')} in Code, counted apart from the costs above` : `Agents worked in projects on computers ${plural(br.length, 'time')}`,
    part('By person', l(c.byPerson), who) + part('By agent', l(c.byAgent), ag, k => (k === '(no agent)' ? '' : A.av(k, 24))) + part('By project', l(c.byProject), k => k) + did];
}
// what the server does to spend fewer tokens: long chats folded into summaries, code maps
function savings(s) {
  if (!s || (!s.compress && !s.maps)) return null;
  const c = s.compress || {}, m = s.maps || {};
  const folded = c.state === 'on' ? (c.tokensSaved ? [big(c.tokensSaved), 'tokens kept out of long chats' + (c.usdSaved ? `, about ${money(c.usdSaved)} at list prices` : '')] : ['None yet', 'It starts once a chat grows long'])
    : c.state === 'waiting' ? ['Starting soon', 'It begins after the engine’s next restart, in the quiet hours'] : c.state === 'off' ? ['Off', 'It is switched off on this server'] : ['Being installed', 'It is being set up on this server'];
  const items = [['Shorter long chats', ...folded],
    ['Chats it follows', c.state === 'on' ? n0(c.chats || 0) : 'Not yet', c.state === 'on' ? plural(c.folds || 0, 'older part') + ' folded into summaries so far' : 'Counted once it runs'],
    ['Code maps', m.state === 'on' ? plural(m.agents || 0, 'agent') : 'Being installed', m.state === 'on' ? 'Can map code and documents, so they read fewer files' : 'The code map tool is being set up on this server']];
  const on = [c.state === 'on', m.state === 'on'], part = on[0] ? (c.tokensSaved ? `${big(c.tokensSaved)} tokens were kept out of long chats.` : 'Long chats are shortened once they grow long.') : '';
  const say = !on[0] && !on[1] && !/^(off|waiting)$/.test(c.state || '') ? 'Shorter long chats and code maps are being set up. Chats it follows are counted once it runs.'
    : `${part || `Shorter long chats: ${folded[0].toLowerCase()}.`} ${on[1] ? `Code maps work for ${plural(m.agents || 0, 'agent')}.` : 'Code maps are being set up.'}`;
  return { say, body: `<div class="sy-save">${items.map(([k, b, sm]) => `<div><span class="k">${k}</span><b>${esc(b)}</b><small>${esc(sm)}</small></div>`).join('')}</div>` };
}
