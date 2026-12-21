// System › Usage (board "Apps9 aqeelOS System Usage"): what the agents cost, from the usage ledger every AI call writes
// (/ui/usage/ledger), in rupiah or US dollars over 7, 30 or 90 days. Figures, cost per day by agent, every AI call by
// agent, person, model, provider or schedule (with each agent's daily budget), token savings, by model, you today, by person.
// Data (old front end pages.js PAGES.usage; server ledger.mjs): /ui/usage/ledger?days=N[&agent=], /ui/usage?days=N,
// /ui/usage/savings, PUT /ui/usage/budget {agent, tokens}, /ui/fx.
import { icon } from '../icons.js';
import { brandLogo } from '../cues.js';
import { esc, big, pct, dm, words, n0, plural, listWords } from '../fmt.js';
import { head, stats, chg, seg, icbtn, empty, skHead, skStats, sk, tag, wireSort } from '../ui.js';
import { usd } from './lib.js';
import { box, money, cur, setCur, loadRate, stackChart, wireChart, SERIES, hbars, rows, failRow } from './system-lib.js';

const VIEWS = [['agent', 'Agent'], ['person', 'Person'], ['model', 'Model'], ['provider', 'Provider'], ['schedule', 'Schedule']];
const modelName = m => String(m || '').replace(/^claude-/, '').replace(/^(\w)/, c => c.toUpperCase()).replace(/-(\d+)-(\d+)$/, ' $1.$2').replace(/-/g, ' ');
const day = d => new Date(d + 'T12:00:00');
// a schedule's folder in brackets ("[Client reports] Weekly report") is the list it sits in, not part of its name
const unbracket = t => String(t || '').replace(/\[[^\]]{1,40}\]\s*/g, '').trim();

export async function render(A, r, el) {
  await A.css('system');
  if (!A.isAdmin() && !A.can('usage')) { el.innerHTML = `<div class="card">${empty('Usage is for admins.', 'Ask an admin if you need to see what the agents cost.', 'pulse')}</div>`; return; }
  let days = +(localStorage.getItem('aq3-usage-days') || 7), view = 'agent';
  // currency, days and Load Again are the page's own controls: a row under the heading, never the top bar (the phone top bar rule)
  A.bar('');
  const tools = () => `<div class="sy-toolrow" id="u-tools">${seg('cur', [['IDR', 'Rupiah'], ['USD', 'US dollars']], cur(), 'Currency')}${seg('days', [['7', '7 days'], ['30', '30 days'], ['90', '90 days']], String(days), 'Days')}<span class="grow"></span>${icbtn('refresh', 'Load again', { attrs: 'id="u-re"' })}</div>`;
  const bh = el;
  bh.addEventListener('click', e => {
    const b = e.target.closest('#u-tools .seg [data-v]'); if (b) { const s = b.closest('.seg').dataset.seg || b.closest('.seg').getAttribute('aria-label');
      if (/cur/i.test(s)) setCur(b.dataset.v); else { days = +b.dataset.v; localStorage.setItem('aq3-usage-days', days); }
      b.closest('.seg').querySelectorAll('[data-v]').forEach(x => x.setAttribute('aria-selected', x === b)); load(); }
    if (e.target.closest('#u-re')) load();
  });
  const loading = () => { el.innerHTML = skHead() + tools() + skStats(4) + `<div class="sy-split"><div class="stack"><section class="card"><div class="card-head"><h3>Cost per day, by agent.</h3></div><div class="card-body">${sk(100, 200)}</div></section></div><div class="stack"><section class="card"><div class="card-head"><h3>By model.</h3></div><div class="card-body">${sk(80)}${sk(60)}${sk(70)}</div></section></div></div><p class="sk-note" data-loading>Reading the usage ledger.</p>`; };
  let L, P, U, S, M, J = [], top = [], per = {};
  const load = async () => {
    loading();
    try {
      [L, P, U, S] = await Promise.all([A.ui('/usage/ledger', { q: { days } }), A.ui('/usage/ledger', { q: { days: days * 2 } }), A.ui('/usage', { q: { days } }).catch(() => null), A.ui('/usage/savings').catch(() => null), loadRate(A)]);
      M = await A.ui('/usage/ledger', { q: { days: 1 } }).catch(() => null);
      // the schedules' names, as Activity shows them, for runs whose name the ledger did not keep
      J = await A.h('/cron/jobs', 'default', { q: { profile: 'all' } }).then(j => (Array.isArray(j) ? j : j?.jobs) || [], () => []);
      top = (L.agent || []).slice().sort((a, b) => b.usd - a.usd).slice(0, 3).map(a => a.key);
      per = Object.fromEntries(await Promise.all(top.map(a => A.ui('/usage/ledger', { q: { days, agent: a } }).then(j => [a, j], () => [a, null]))));
    } catch (e) { if (r.alive()) el.innerHTML = A.fail('usage', e); return; }
    if (r.alive()) draw();
  };
  const draw = () => {
    // the ledger counts today as well: a 7-day chart shows exactly the last 7 days
    if ((L.days || []).length > days) L.days = L.days.slice(-days);
    const T = L.total || {}, prev = (P.days || []).slice(0, Math.max(0, (P.days || []).length - (L.days || []).length)).reduce((s, d) => s + (d.usd || 0), 0);
    const ch = prev > 0 ? (T.usd - prev) / prev : null;
    const chats = U ? Object.values(U.byAgent || {}).reduce((s, a) => s + (a.chats || 0), 0) : null;
    // reuse is the cached share of every token sent, the same split the table's "Where tokens go" shows, so it is the two
    // numbers under it divided (21 Dec audit round 3: 79% over 71,3 jt of 92,9 jt, which is 77%)
    const sent = (T.read || 0) + (T.cached || 0) + (T.written || 0), reuse = sent ? (T.cached || 0) / sent : 0;
    const span = days === 7 ? 'this week' : `in the last ${days} days`;
    const title = !T.calls ? `Your agents made no AI calls ${span}.`
      : `Your agents cost ${money(T.usd)} ${span}${ch == null ? '' : Math.abs(ch) < 0.005 ? ', the same as before' : `, ${pct(Math.abs(ch))} ${ch > 0 ? 'more' : 'less'} than ${days === 7 ? 'last week' : 'the days before'}`}.`;
    const sub = 'Every AI call the agents make is written down: which agent, for whom, on which model, and what it cost at list prices. A Claude or ChatGPT plan is paid monthly, so its cost here is what the same calls would cost through an API key.';
    if (!T.calls) { el.innerHTML = head(title, sub) + tools() + `<div class="card">${empty(`No AI calls in these ${words(days).toLowerCase()} days.`, 'Calls show here as soon as an agent answers a chat or runs a schedule.', 'pulse', '', `<a class="btn" href="${A.href('chat')}">Open Chat</a>`)}</div>`; A.crumb(); return; }

    const st = stats([
      // the change sits on the line under the figure, so every figure in the row starts at the same height
      { k: 'Cost', v: money(T.usd), sub: ch == null ? (T.est ? `${plural(T.est, 'call')} estimated` : 'At list prices') : `${chg((ch > 0 ? '+' : '−') + pct(Math.abs(ch)), Math.abs(ch) < 0.1 ? '' : ch > 0 ? 'neg' : 'pos')} than ${days === 7 ? 'last week' : 'before'}` },
      { k: 'Chats', v: chats == null ? '—' : n0(chats), sub: `${n0(T.calls)} AI calls` },
      { k: 'Saved by reuse', v: pct(reuse), sub: `${big(T.cached || 0)} of ${big(sent)} tokens came from the cache` },
      { k: 'Text handled', v: big(T.tokens || 0), sub: 'Tokens in and out' },
    ]);

    // cost per day, by the top three agents and the rest
    const series = [...top.map((a, i) => ({ name: esc(A.agentName(a)), c: SERIES[i] })), { name: 'Other agents', c: SERIES[3] }];
    const pmap = Object.fromEntries(top.map(a => [a, Object.fromEntries((per[a]?.days || []).map(d => [d.day, d.usd || 0]))]));
    const cols = (L.days || []).map(d => { const parts = top.map(a => pmap[a][d.day] || 0); const rest = Math.max(0, (d.usd || 0) - parts.reduce((s, v) => s + v, 0)); return { x: days > 30 ? '' : days > 7 ? String(day(d.day).getDate()) : day(d.day).toLocaleDateString('en-GB', { weekday: 'short' }), label: dm(day(d.day)), parts: [...parts, rest] }; });
    if (days > 30) cols.forEach((c, i) => { if (i % 14 === 0) c.x = dm(day(L.days[i].day)); });
    const f = (v, axis) => axis ? short(v) : money(v);
    const chart = box('Cost per day, by agent.', stackChart(cols, series, f), { right: `<span class="sy-dim sy-r">At list prices</span>` });

    const tbl = box('Every AI call.', `<div class="card-body" style="padding-bottom:0"><div class="sy-viewseg">${seg('view', VIEWS, view, 'View by')}</div></div><div id="u-tbl">${callTable(view)}</div>`, { flush: true, foot: L.estimatedNote ? `<span>${esc(L.estimatedNote)}</span>` : '' });

    const sched = (L.schedule || []).filter(s => s.kind !== 'chat').sort((a, b) => b.usd - a.usd).slice(0, 6);
    // runs whose schedule name was not kept are grouped per agent under that agent's schedules, by name, never "A scheduled run"
    const named = s => s.name && s.name !== 'A scheduled run';
    const jobsOf = a => J.filter(j => (j.profile || j.agent || 'default') === a).map(j => unbracket(j.name)).filter(Boolean);
    const sname = s => named(s) ? unbracket(s.name) : `${s.agentName || A.agentName(s.agent)}'s schedules`;
    const ssub = s => named(s) ? `${esc(s.agentName || A.agentName(s.agent))}, ${plural(s.calls, 'call')}` : `${esc(listWords(jobsOf(s.agent)) || 'Its schedules')}, ${plural(s.calls, 'call')}`;
    const schedCard = box('Spending by schedule.', sched.length ? rows(sched.map(s => ({ main: esc(sname(s)), sub: ssub(s), right: `<span class="num">${money(s.usd)}</span>` }))) : '<p class="sy-empty-line">No schedule made an AI call in these days.</p>', { flush: true });

    const sv = savings(S);
    const models = (L.model || []).slice().sort((a, b) => b.usd - a.usd);
    const side = [
      box('By model.', models.length ? hbars(models.slice(0, 5).map(m => [`<span class="sy-lg">${brandLogo(m.name, 16)}<span>${esc(modelName(m.name))}</span></span>`, m.usd, `${plural(m.calls, 'call')}, ${big(m.tokens)} tokens`]), money) : '<p class="sy-empty-line">No calls.</p>'),
      box('You today.', meToday(), {}),
      box('By person.', (L.person || []).length ? hbars((L.person || []).slice().sort((a, b) => b.usd - a.usd).slice(0, 6).map(p => [esc(p.key === '_work' ? 'Schedules and background work' : p.name), p.usd, plural(p.calls, 'call')]), money) : '<p class="sy-empty-line">No calls.</p>'),
    ];
    // the two columns end near the same height at 1440: token savings sits under the side cards, and spending by schedule
    // takes the full width under both (21 Dec audit round 3: the right column ended halfway down the page)
    el.innerHTML = head(title, sub) + tools() + `<div class="sy-stats">${st}</div>` + `<div class="sy-split"><div class="stack">${chart}${tbl}</div><div class="stack">${side.join('')}${sv}</div></div><div class="stack sy-after">${schedCard}</div>`;
    wireChart(el, cols, series, v => money(v));
    wireSort(el);
    A.crumb();
  };
  // an agent's average list price per token over the shown days (dollars), for budgets shown in money
  const perTok = a => { const x = (L.agent || []).find(y => y.key === a); return x && x.tokens ? x.usd / x.tokens : 0; };
  const meToday = () => {
    const mine = (M?.person || []).find(p => p.key === A.me.id);
    if (!mine) return '<p class="sy-empty-line" style="padding:0">You made no AI calls today.</p>';
    return `<div class="sy-kv">${[['Cost', money(mine.usd)], ['AI calls', n0(mine.calls)], ['Tokens', big(mine.tokens)]].map(([k, v]) => `<div><span>${k}</span><span class="num">${v}</span></div>`).join('')}</div>`;
  };
  const callTable = v => {
    const list = (L[v] || []).slice().sort((a, b) => b.usd - a.usd);
    if (!list.length) return '<p class="sy-empty-line">No calls in these days.</p>';
    const budgets = Object.fromEntries((L.budgets || []).map(b => [b.agent, b]));
    const name = x => v === 'agent' ? `<span class="who">${A.av(x.key, 24)}${esc(x.name || A.agentName(x.key))}</span>` : v === 'person' ? esc(x.key === '_work' ? 'Schedules and background work' : x.name) : v === 'model' ? esc(modelName(x.name)) : v === 'schedule' ? `<span class="two"><span>${esc(x.name === 'A scheduled run' ? `${x.agentName || A.agentName(x.agent)}'s schedules` : unbracket(x.name))}</span><small>${esc(x.agentName || '')}</small></span>` : esc(String(x.name || x.key).replace(' · ', ', '));
    const share = x => { const all = (x.read || 0) + (x.cached || 0) + (x.written || 0) || 1; return `<span class="sy-share" title="New text ${pct((x.read || 0) / all)}, reused ${pct((x.cached || 0) / all)}"><i><b style="width:${((x.cached || 0) / all * 100).toFixed(1)}%" class="r"></b><b style="left:${((x.cached || 0) / all * 100).toFixed(1)}%;width:${((x.read || 0) / all * 100).toFixed(1)}%"></b></i><small class="num">${pct((x.cached || 0) / all)} reused</small></span>`; };
    const bud = x => { const b = budgets[x.key], ppt = perTok(x.key); return b ? `<button class="txtbtn" data-budget="${esc(x.key)}">${ppt ? `${money(b.used * ppt)} of ${money(b.budget * ppt)}` : `${big(b.used)} of ${big(b.budget)} tokens`}</button>${b.pct >= 80 ? ' ' + tag(b.pct >= 100 ? 'Over' : 'Near', b.pct >= 100 ? 'neg' : 'cau') : ''}` : `<button class="txtbtn" data-budget="${esc(x.key)}">None</button>`; };
    const cols = [{ l: VIEWS.find(x => x[0] === v)[1], sort: 'txt' }, { l: 'Calls', end: true, sort: 'num' }, { l: 'Where tokens go', mid: true }, ...(v === 'agent' && A.isAdmin() ? [{ l: 'Daily budget', mid: true }] : []), { l: 'Cost', end: true, sort: 'num' }];
    return `<div class="tbl-wrap"><table class="tbl"><thead><tr>${cols.map((c, i) => `<th class="${c.end ? 'end' : c.mid ? 'mid' : ''}"${c.sort ? ` data-sort="${c.sort}" data-i="${i}" tabindex="0" aria-sort="none"` : ''}>${c.sort ? `<span>${c.l}</span>${icon('sort', 'srt')}` : c.l}</th>`).join('')}</tr></thead><tbody>${list.map(x => `<tr><td data-v="${esc(x.name || x.key)}">${name(x)}</td><td class="end num" data-v="${x.calls}">${n0(x.calls)}${x.errors ? `<small class="neg"> ${n0(x.errors)} failed</small>` : ''}</td><td class="mid">${share(x)}</td>${v === 'agent' && A.isAdmin() ? `<td class="mid">${bud(x)}</td>` : ''}<td class="end num" data-v="${x.usd}">${money(x.usd)}${x.est ? '<small class="sy-dim"> est.</small>' : ''}</td></tr>`).join('')}</tbody></table></div>`;
  };
  el.addEventListener('click', async e => {
    const s = e.target.closest('[aria-label="View by"] [data-v]');
    if (s) { view = s.dataset.v; s.parentElement.querySelectorAll('[data-v]').forEach(x => x.setAttribute('aria-selected', x === s)); el.querySelector('#u-tbl').innerHTML = callTable(view); wireSort(el); return; }
    const b = e.target.closest('[data-budget]'); if (b) {
      // the engine counts a budget in tokens; people set it in money, at this agent's own average price per token
      const a = b.dataset.budget, cur0 = (L.budgets || []).find(x => x.agent === a)?.budget || 0, ppt = perTok(a), rate = cur() === 'USD' ? 1 : (+localStorage.getItem('aq3-idr') || 16500);
      const unit = cur() === 'USD' ? 'US dollars' : 'rupiah';
      const v = await A.form({ title: `Daily budget for ${A.agentName(a)}.`, sub: ppt ? `In ${unit} a day, counted from midnight, at ${A.agentName(a)}'s average price of the last ${days} days. Health warns you at 80% and at 100%. The agent keeps working; this is a warning, not a stop.` : 'Tokens a day, counted from midnight. This agent made no priced calls yet, so the budget is in tokens. Health warns you at 80% and at 100%.',
        fields: [{ name: 'amt', label: ppt ? `${cur() === 'USD' ? 'Dollars' : 'Rupiah'} a day` : 'Tokens a day', type: 'number', value: cur0 ? String(ppt ? Math.round(cur0 * ppt * rate) : cur0) : '', hint: 'Leave it empty for no budget.' }], yes: 'Save' });
      if (!v) return;
      const tokens = ppt ? Math.round((+v.amt || 0) / rate / ppt) : +v.amt || 0;
      if (await A.act(null, () => A.ui('/usage/budget', { method: 'PUT', body: { agent: a, tokens } }), tokens ? `${A.agentName(a)} has a budget of ${money(tokens * (ppt || 0)) !== '—' && ppt ? money(tokens * ppt) : big(tokens) + ' tokens'} a day.` : `${A.agentName(a)} has no budget.`) !== undefined) load();
    }
  });
  await load();
}

function short(v) {
  if (cur() === 'USD') return v >= 1000 ? '$' + (v / 1000).toFixed(v % 1000 ? 1 : 0) + 'k' : '$' + (v >= 10 ? Math.round(v) : +v.toFixed(1));
  const rp = v * (+localStorage.getItem('aq3-idr') || 16500);
  return rp >= 1e6 ? (rp / 1e6).toFixed(rp % 1e6 ? 1 : 0).replace('.', ',') + ' jt' : rp >= 1e3 ? Math.round(rp / 1e3) + ' rb' : String(Math.round(rp));
}

// what the server does to spend fewer tokens: long chats folded into summaries, code maps
function savings(s) {
  if (!s || (!s.compress && !s.maps)) return '';
  const c = s.compress || {}, m = s.maps || {};
  const fold = c.state === 'on' ? (c.tokensSaved ? [big(c.tokensSaved), 'tokens kept out of long chats' + (c.usdSaved ? `, about ${money(c.usdSaved)} at list prices.` : '.')] : ['None yet.', 'It starts once a chat grows long.'])
    : c.state === 'waiting' ? ['Starting soon.', 'It begins after the engine’s next restart, in the quiet hours.'] : c.state === 'off' ? ['Off.', 'It is switched off on this server.'] : ['Being installed.', 'It is being set up on this server.'];
  const items = [['Shorter long chats', ...fold],
    ['Chats it follows', c.state === 'on' ? n0(c.chats || 0) : 'Not yet.', c.state === 'on' ? plural(c.folds || 0, 'older part') + ' folded into summaries so far.' : 'Counted once it runs.'],
    ['Code maps', m.state === 'on' ? plural(m.agents || 0, 'agent') : 'Being installed.', m.state === 'on' ? 'Can map code and documents, so they read fewer files.' : 'The code map tool is being set up on this server.']];
  return box('Token savings.', `<div class="sy-save">${items.map(([k, b, sm]) => `<div><span class="k">${k}</span><b>${esc(b)}</b><small>${esc(sm)}</small></div>`).join('')}</div>`, { right: '<span class="sy-dim sy-r">Every agent on this server</span>' });
}
