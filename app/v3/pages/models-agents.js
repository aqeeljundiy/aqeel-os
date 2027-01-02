// Models, Agents' models (board "Models Agents") and Pictures and teams (board "Models Pictures").
// Agents' models: each agent's model and effort, which accounts it uses (Important work follows Priority, Routine work uses
// the accounts in Priority that are not Claude, Custom is its own list; move it now; set several), the default effort per model and
// the helper models (one for all, or one per job; Reset). Pictures and teams: who makes pictures (Change), and the teams of
// models: several models answer and one writes the answer (New Team, Edit, Delete, the default team).
// Data (old front end pages.js, people.js, accounts-page.js): /hapi/model/info, /hapi/model/auxiliary, POST /hapi/model/set,
// GET and PUT /hapi/config (agent.reasoning_effort, agent.reasoning_overrides, moa.presets, moa.default_preset),
// /gapi/api/model/options, /ui/accounts (route, priority, orders), PUT /ui/accounts/order, POST /ui/accounts/use,
// /hapi/tools/toolsets/image_gen/config, PUT /hapi/tools/toolsets/image_gen/provider and /env.
import { icon } from '../icons.js';
import { brandLogo } from '../cues.js';
import { esc, words, listWords, plural } from '../fmt.js';
import { head, card, tag, btn, empty, toggle, skLines, skHead, failBox } from '../ui.js';
import { each } from './lib.js';
import { needCard } from './needs.js';
import { addAccount } from './models-add.js';
import { titleCase } from './abilities-kit.js';
import { mname, mid, learn, sources as sources0, sentenceName, routeKey, badTitle, outTitle, isKey, repairBtn, showTab } from './models.js';

const EFF = [['none', 'Off'], ['low', 'Low'], ['medium', 'Medium'], ['high', 'High'], ['xhigh', 'Extra high']];
const effName = e => (EFF.find(x => x[0] === e) || [, { minimal: 'Minimal', max: 'Max', ultra: 'Ultra' }[e] || 'Medium'])[1];
const AUX = { vision: 'Reading pictures', compression: 'Summaries', skills_hub: 'Finding skills', approval: 'Safety checks', mcp: 'Connected apps', title_generation: 'Chat titles', review: 'Reviews', voice_chat: 'Voice replies', triage_specifier: 'Task details', kanban_decomposer: 'Splitting tasks', profile_describer: 'Agent descriptions', curator: 'Skill check-ups', memory: 'Memory notes' };
const auxName = t => AUX[t.task] || t.label || String(t.task).replace(/_/g, ' ').replace(/^./, c => c.toUpperCase());
const usable = p => p.authenticated !== false && (p.models || []).length;
// which accounts an agent uses (old accounts-page.js): Important work, Routine work or Custom
const lvKind = e => (e.key.startsWith('claude:') ? 'claude' : /antigravity/.test(e.key) ? 'google' : /openai-codex/.test(e.key) ? 'chatgpt' : 'other');
const ordId = e => e.key + '|' + (e.model || '');
const routine = main => [...main].map((e, i) => ({ e, i })).sort((a, b) => ['google', 'chatgpt', 'other', 'claude'].indexOf(lvKind(a.e)) - ['google', 'chatgpt', 'other', 'claude'].indexOf(lvKind(b.e)) || a.i - b.i).map(({ e }) => ({ key: e.key, model: e.model || '', ...(lvKind(e) === 'claude' ? { off: true } : {}) }));
const eff = (main, own) => { if (!Array.isArray(own) || !own.length) return main; const o = own.filter(e => !e.off && main.some(m => ordId(m) === ordId(e))); for (const m of main) if (!own.some(e => ordId(e) === ordId(m))) o.push(m); return o; };
const same = (a, b) => a.length === b.length && a.every((e, i) => ordId(e) === ordId(b[i]));
const modeOf = (main, own) => (!Array.isArray(own) || !own.length ? 'priority' : same(eff(main, own), eff(main, routine(main))) ? 'routine' : 'custom');
const MODES = [['priority', 'OS priority', 'Follows Priority, in your order'], ['routine', 'Non-Claude', 'Accounts other than Claude. It never uses Claude.'], ['custom', 'Custom', 'Its own list: pick which accounts and in what order']];
// what each mode means with the accounts that exist now (audit round 2: it named Gemini with no Gemini account, and
// "Claude first" while Priority was empty)
const KIND_ORDER = ['google', 'chatgpt', 'key', 'other'];
const entryName = (src, e) => sentenceName(src.find(s => s.key === e.key)?.name || e.key.replace(/^p:/, ''));
const routineNames = (src, main) => [...new Set(routine(main).filter(e => !e.off).map(e => entryName(src, e)))];
const others = src => src.filter(s => s.kind !== 'claude' && s.ok).sort((a, b) => KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind)).map(s => sentenceName(s.name));
const modeHelp = (src, main) => ({
  priority: main.length ? `Follows Priority: ${[...new Set(main.map(e => entryName(src, e)))].join(', then ')}` : 'Follows Priority. Priority is empty now, so it stays on the account it was given.',
  routine: (l => l.length ? `${l.join(', then ')}. It never uses Claude.` : others(src).length ? `Accounts other than Claude in Priority. Add ${others(src).join(' or ')} to Priority first.` : 'Accounts other than Claude. You have none yet.')(routineNames(src, main)),
  custom: MODES[2][2] });

// a model picker on a button: every model the accounts offer, grouped by provider
const modelItems = (provs, cur, run, extra = []) => [...extra, ...provs.flatMap((p, i) => [...(i || extra.length ? ['-'] : []), { head: p.name }, ...(p.models || []).map(m => { const id = mid(m); return { label: mname(id), av: brandLogo([id, p.slug, p.name], 16, false), on: cur && cur.model === id && (!cur.provider || cur.provider === p.slug), run: () => run(p.slug, id) }; })])];
// round 8: a model button carries its maker's logo (ic: an icon name, or the model id for its logo)
const pickBtn = (attrs, label, ic) => `<button class="btn md-mbtn" type="button" ${attrs} aria-haspopup="menu">${ic ? (ic.startsWith('@') ? brandLogo(ic.slice(1), 16, false) : icon(ic)) : ''}<span>${esc(label)}</span>${icon('down', 'chev')}</button>`;
const setModel = (A, body, agent = 'default') => A.h('/model/set', agent, { body }).then(async x => {
  if (!x?.confirm_required) return x;
  if (!(await A.confirm({ title: 'This model costs a lot', body: x.confirm_message || x.warning || 'This model has unusually high known pricing', yes: 'Switch Anyway', no: 'Cancel', danger: false }))) return null;
  return A.h('/model/set', agent, { body: { ...body, confirm_expensive_model: true } });
});
const patchConfig = async (A, fn, agent) => { const c = await A.h('/config', agent || 'default', { fresh: true }); fn(c); await A.h('/config', agent || 'default', { method: 'PUT', body: { config: c } }); return c; };

// ------------------------------------------------------------------ Agents' models
export async function agentsTab({ A, r, el, tabs }) {
  const sources = d => sources0(d, [], A.me);
  A.bar('');
  el.innerHTML = skHead() + tabs + `<div class="wide-l"><div class="stack"><div class="card">${skLines(7)}</div><div class="two-col"><div class="card">${skLines(4)}</div><div class="card">${skLines(4)}</div></div></div><div class="stack"><div class="card">${skLines(5)}</div></div></div>`;
  let opts, infos, cfgs, aux, acc, cfg0;
  const load = async () => {
    try {
      [opts, aux, acc, infos, cfgs] = await Promise.all([A.g('/api/model/options'), A.h('/model/auxiliary').catch(() => ({ tasks: [] })), A.ui('/accounts').catch(() => null),
        each(A.agents, a => A.h('/model/info', a)), each(A.agents, a => A.h('/config', a))]);
    } catch (e) { if (r.alive()) el.innerHTML = tabs + failBox('the agents’ models', e); return false; }
    learn(opts.providers); cfg0 = cfgs.default || cfgs[A.agents[0]] || {};
    return r.alive();
  };
  if (!(await load())) return;
  let pick = A.agents.includes(r.arg[1]) ? r.arg[1] : A.agents.includes('default') ? 'default' : A.agents[0], perJob = false;

  const draw = () => {
    const provs = (opts.providers || []).filter(usable);
    const thinks = m => provs.some(p => (p.models || []).some(x => mid(x) === m && (typeof x !== 'object' || x.reasoning)));
    const main = acc?.priority || [], route = acc?.route || {}, src = acc ? sources(acc) : [];
    const modeTag = n => { const m = modeOf(main, acc?.orders?.[n]); return `<button class="md-mode" type="button" data-acc="${esc(n)}">${m === 'priority' ? tag('OS priority', 'blue') : tag(m === 'routine' ? 'Non-Claude' : 'Custom', 'grey')}</button>`; };
    const rows = [pick, ...A.agents.filter(n => n !== pick)].filter(Boolean).map(n => { const i = infos[n] || {}, c = cfgs[n] || {}; return `<div class="md-ag">
      <span class="who">${A.av(n, 28)}<span class="two"><span>${esc(A.agentName(n))}</span><small>${esc(A.agentTitle?.(n) || (n === 'default' && A.agentName(n) !== 'Main agent' ? 'Main agent' : ''))}</small></span></span>
      <span class="md-c" data-l="Model">${i.model ? pickBtn(`data-am="${esc(n)}"`, mname(i.model), '@' + i.model) : '<span class="md-muted">Could not be read</span>'}</span>
      <span class="md-c" data-l="Effort">${i.model && !thinks(i.model) ? '<span>Off</span>' : pickBtn(`data-ae="${esc(n)}"`, effName((c.agent?.reasoning_overrides || {})[i.model] ? (o => typeof o === 'object' ? o.effort : o)(c.agent.reasoning_overrides[i.model]) : c.agent?.reasoning_effort || 'medium'))}</span>
      <span class="md-c" data-l="Accounts">${acc ? modeTag(n) : ''}</span></div>`; }).join('');
    const agCard = card('Each agent’s model', `<p class="md-line">Chats can override these defaults.${main.some(e => e.model) ? ' Switching accounts may change the model. <a href="' + A.href('models') + '">Review OS priority</a>' : ''}</p><div class="md-ags"><div class="md-ag md-ag-h"><span>Agent</span><span>Model</span><span>Effort</span><span>Accounts</span></div>${rows}</div>`, { flush: true });
    // the default effort per model (the main agent's config): a model with none of its own uses the agent's effort
    const ov = cfg0.agent?.reasoning_overrides || {};
    const allModels = [...new Set(provs.flatMap(p => (p.models || []).map(mid)))];
    // one source with the chat's model menu (audit round 3): a model that cannot think says Off, never a picker; a model
    // with no effort of its own names the agent's effort
    const agentEff = effName(cfg0.agent?.reasoning_effort || 'medium');
    const effCard = card('Default effort per model', allModels.length ? `<div class="md-rows">${allModels.map(m => `<div class="md-r md-r2"><span class="md-k md-nl">${brandLogo(m, 16, false)}${esc(mname(m))}</span><div class="md-v">${!thinks(m) ? '<span>Off. It answers without thinking first.</span>' : pickBtn(`data-me="${esc(m)}"`, ov[m] ? effName(typeof ov[m] === 'object' ? ov[m].effort : ov[m]) : agentEff + ', the agent’s effort')}</div></div>`).join('')}</div>` : empty('No model yet', 'Add an AI account first', 'cpu'));
    const tasks = aux.tasks || [], pinned = t => !!t.provider && t.provider !== 'auto';
    const one = !perJob && tasks.length > 1 && tasks.every(t => pinned(t) && t.model === tasks[0].model && t.provider === tasks[0].provider);
    const auxCard = card('Helper models', tasks.length ? `<div class="md-rows">
        <div class="md-r md-r2"><span class="md-k">Use</span><div class="md-v"><div class="seg" role="tablist" aria-label="Helper models" id="mdOne"><button type="button" role="tab" data-v="one" aria-selected="${one}">One for all</button><button type="button" role="tab" data-v="each" aria-selected="${!one}">One per job</button></div></div></div>
        ${one ? `<div class="md-r md-r2"><span class="md-k">Every job</span><div class="md-v">${pickBtn('data-aux=""', mname(tasks[0].model), '@' + tasks[0].model)}</div></div>`
          : tasks.map(t => `<div class="md-r md-r2"><span class="md-k">${esc(auxName(t))}</span><div class="md-v">${pickBtn(`data-aux="${esc(t.task)}"`, pinned(t) ? mname(t.model) : 'Automatic', pinned(t) ? '@' + t.model : '')}</div></div>`).join('')}
      </div>` : empty('No helper jobs', 'The engine did not list any helper jobs', 'cpu'), { right: tasks.some(pinned) ? '<button class="txtbtn" type="button" data-act="md-aux-reset">Reset</button>' : '' });
    // which account each agent uses, for the agent picked on the left
    // an account agents are on that cannot answer stands on top, with every way out; the card below then leaves those out
    const stuck = src.filter(s => !s.ok && A.agents.some(n => routeKey(acc, n) === s.key)), pickOn = src.find(s => s.key === routeKey(acc, pick)), lifted = !!pickOn && stuck.includes(pickOn);
    const accCard = acc ? (() => {
      const n = pick, m = modeOf(main, acc.orders?.[n]), on = pickOn;
      return card(esc(A.agentName(n)), `<div class="seg md-modes" role="tablist" aria-label="Which accounts ${esc(A.agentName(n))} uses">${MODES.map(([k, l]) => `<button type="button" role="tab" data-mode="${k}" aria-selected="${k === m}">${l}</button>`).join('')}</div>
        <dl class="md-dl">${MODES.map(([k, l]) => `<div><dt>${l}</dt><dd>${esc(modeHelp(src, main)[k])}</dd></div>`).join('')}</dl>
        ${lifted ? '' : `<p class="md-now">${on && !on.ok ? `${esc(A.agentName(n))} is set to ${esc(sentenceName(on.name))}, but that account is signed out. Sign it in again on AI accounts, or move ${esc(A.agentName(n))} now.` : on ? `${esc(A.agentName(n))} is on ${esc(sentenceName(on.name))}${route[n]?.model ? ' with ' + esc(mname(route[n].model)) : ''} now` : `${esc(A.agentName(n))} is not on an account yet`}</p>
        <div class="md-acts">${btn('Move It Now', { act: 'md-move', cls: 'btn-sm' })}<button class="txtbtn" type="button" data-act="md-several">Set Several Agents</button></div>`}`, { cls: 'md-which' });
    })() : '';
    const need = needCard(stuck.map((s, i) => ({ tone: 'neg', title: stuck.length === 1 && !isKey(s) ? 'Agents that use it cannot answer until you sign in' : stuck.length === 1 ? 'Agents that use it cannot answer until you replace its key' : badTitle(s),
      text: `${stuck.length === 1 ? `The account is ${sentenceName(s.name)}.` : 'Agents that use it cannot answer.'} You can also move agents to another account.`,
      acts: (s === pickOn ? btn('Set Several Agents', { kind: 'ghost', act: 'md-several' }) + btn(`Move ${titleCase(A.agentName(pick))}`, { act: 'md-move' }) : '') + repairBtn(s, i === 0) })));
    el.innerHTML = head(esc(!stuck.length ? 'Agent defaults' : stuck.some(isKey) ? (stuck.length === 1 ? badTitle(stuck[0]) : `${stuck.length} AI accounts need you`) : outTitle(stuck.length, src.length)), '', 'A chat can still pick another model for itself. Helper models do the small jobs, such as chat titles and summaries.') + tabs + need
      + `<div class="wide-l"><div class="stack">${agCard}<div class="two-col md-two">${effCard}${auxCard}</div></div><div class="stack"><p class="md-cap">Account order</p>${accCard || card('Accounts', '<p class="md-why">The accounts could not be read right now</p>')}</div></div>`;
    showTab(el);
  };
  draw();
  const again = async () => { if (await load()) draw(); };

  el.addEventListener('click', async e => {
    const provs = (opts.providers || []).filter(usable);
    const am = e.target.closest('[data-am]');
    if (am) { const n = am.dataset.am, i = infos[n] || {}; A.popover(am, modelItems(provs, i, async (provider, model) => { const x = await A.act(null, () => setModel(A, { scope: 'main', provider, model }, n), A.agentName(n) + ' uses ' + mname(model) + ' now'); if (x) again(); }), { alignLeft: true, checks: true, title: 'Default model for ' + A.agentName(n) }); return; }
    const ae = e.target.closest('[data-ae]');
    if (ae) { const n = ae.dataset.ae, cur = cfgs[n]?.agent?.reasoning_effort || 'medium'; A.popover(ae, EFF.map(([v, l]) => ({ label: l, on: v === cur, run: async () => { if ((await A.act(null, () => patchConfig(A, c => { c.agent = c.agent || {}; c.agent.reasoning_effort = v; }, n), A.agentName(n) + ': ' + l)) !== undefined) again(); } })), { alignLeft: true, checks: true, title: 'Effort for ' + A.agentName(n) }); return; }
    const me = e.target.closest('[data-me]');
    if (me) {
      const m = me.dataset.me, ov = cfg0.agent?.reasoning_overrides || {};
      const save = v => A.act(null, () => patchConfig(A, c => { c.agent = c.agent || {}; c.agent.reasoning_overrides = { ...(c.agent.reasoning_overrides || {}) }; if (v) c.agent.reasoning_overrides[m] = v; else delete c.agent.reasoning_overrides[m]; }), mname(m) + (v ? ': ' + effName(v) : ' uses the agent’s effort')).then(x => x !== undefined && again());
      A.popover(me, [{ label: 'The agent’s effort', on: !ov[m], run: () => save('') }, '-', ...EFF.map(([v, l]) => ({ label: l, on: ov[m] === v, run: () => save(v) }))], { alignLeft: true, checks: true, title: 'Effort for ' + mname(m) });
      return;
    }
    const ax = e.target.closest('[data-aux]');
    if (ax) {
      const task = ax.dataset.aux, t = (aux.tasks || []).find(x => x.task === task) || {};
      const save = (provider, model) => A.act(null, () => setModel(A, { scope: 'auxiliary', task, provider, model }), task ? auxName(t) + (provider === 'auto' ? ' is automatic again' : ' uses ' + mname(model) + ' now') : 'Every helper job uses ' + mname(model) + ' now').then(x => x && again());
      A.popover(ax, modelItems(provs, t.provider && t.provider !== 'auto' ? t : null, save, task ? [{ label: 'Automatic', two: 'The agent’s own model', on: !t.provider || t.provider === 'auto', run: () => save('auto', '') }] : []), { alignLeft: true, checks: true, title: task ? auxName(t) : 'Every job' });
      return;
    }
    const one = e.target.closest('#mdOne [data-v]');
    if (one) {
      if (one.getAttribute('aria-selected') === 'true') return;
      if (one.dataset.v === 'one') { const p = provs[0], m = mid((p?.models || [])[0]); if (!p) return; const t = (aux.tasks || []).find(x => x.provider && x.provider !== 'auto') || { provider: p.slug, model: m }; perJob = false; if ((await A.act(null, () => setModel(A, { scope: 'auxiliary', task: '', provider: t.provider, model: t.model }), 'Every helper job uses ' + mname(t.model) + ' now'))) again(); }
      else { perJob = true; draw(); }
      return;
    }
    if (e.target.closest('[data-act="md-aux-reset"]')) {
      if (!(await A.confirm({ title: 'Reset every helper model?', body: 'Every helper job goes back to automatic and uses the agent’s own model', yes: 'Reset All', no: 'Cancel' }))) return;
      if ((await A.act(null, () => A.h('/model/set', 'default', { body: { scope: 'auxiliary', task: '__reset__', provider: '', model: '' } }), 'Every helper job is automatic again')) !== undefined) again();
      return;
    }
    const md = e.target.closest('[data-acc]'); if (md) { pick = md.dataset.acc; draw(); if (A.phone()) el.querySelector('.md-which')?.scrollIntoView({ behavior: 'smooth', block: 'start' }); return; }
    const mo = e.target.closest('[data-mode]'); if (mo) { if (mo.getAttribute('aria-selected') === 'true' && mo.dataset.mode !== 'custom') return; setMode(pick, mo.dataset.mode); return; }
    if (e.target.closest('[data-act="md-move"]')) { moveNow(e.target.closest('[data-act="md-move"]'), pick); return; }
    if (e.target.closest('[data-act="md-several"]')) { several(); return; }
    const re = e.target.closest('[data-act="md-re"]'); if (re) { const s = sources(acc).find(x => x.key === re.dataset.key); if (s) addAccount(A, { again: s, done: again }); }
  });

  // Important work or Routine work save at once; Custom opens the list of accounts with switches
  async function setMode(n, mode) {
    const main = acc.priority || [];
    if (mode === 'routine' && !main.some(e => lvKind(e) !== 'claude')) return A.toast('Add an account other than Claude to Priority first', 'neg');
    if (mode === 'custom') return custom(n);
    const order = mode === 'priority' ? null : routine(main);
    if ((await A.act(null, () => A.ui('/accounts/order', { method: 'PUT', body: { agent: n, order } }), A.agentName(n) + (mode === 'priority' ? ' follows Priority' : ' uses ' + routineNames(sources(acc), main).join(', then ') + ', never Claude') + ' from its next message')) !== undefined) again();
  }
  function custom(n) {
    const main = acc.priority || [], saved = acc.orders?.[n], src = sources(acc), name = e => sentenceName(src.find(s => s.key === e.key)?.name || e.key.replace(/^p:/, '')) + (e.model ? ', ' + mname(e.model) : '');
    let list = saved ? [...saved.filter(e => main.some(m => ordId(m) === ordId(e))).map(e => ({ key: e.key, model: e.model || '', off: !!e.off })), ...main.filter(m => !saved.some(e => ordId(e) === ordId(m))).map(m => ({ key: m.key, model: m.model || '', off: false }))] : main.map(m => ({ key: m.key, model: m.model || '', off: false }));
    const paint = () => { if (!list.length) { dr.querySelector('.md-ord').innerHTML = empty('Nothing in Priority yet', 'Add accounts to Priority on AI accounts, then pick them here', 'updown', '', `<a class="btn" href="${A.href('models')}">Open AI Accounts</a>`); dr.querySelector('#mdOrdGo').disabled = true; return; } dr.querySelector('.md-ord').innerHTML = list.map((e, i) => `<div class="md-ord-r"><span class="md-n num">${i + 1}</span><span class="md-ord-t">${esc(name(e))}</span><button class="icbtn" type="button" data-mv="${i}:-1" aria-label="Move up"${i ? '' : ' disabled'}>${icon('up')}</button><button class="icbtn" type="button" data-mv="${i}:1" aria-label="Move down"${i < list.length - 1 ? '' : ' disabled'}>${icon('down')}</button>${toggle(!e.off, `data-on="${i}"`, 'Use ' + name(e))}</div>`).join(''); };
    const dr = A.drawer({ title: 'Accounts for ' + esc(A.agentName(n)), sub: 'Its own list: which accounts and in what order. It applies from its next message.', body: '<div class="md-ord"></div>', foot: '<button class="btn" type="button" data-close>Cancel</button><button class="btn btn-dark" type="button" id="mdOrdGo">Save</button>' });
    paint();
    dr.querySelector('.md-ord').addEventListener('click', ev => {
      const mv = ev.target.closest('[data-mv]'); if (mv) { const [i, s] = mv.dataset.mv.split(':').map(Number), j = i + s; if (list[j]) { [list[i], list[j]] = [list[j], list[i]]; paint(); } return; }
      const sw = ev.target.closest('[data-on]'); if (sw) { const i = +sw.dataset.on; list[i].off = !list[i].off; sw.setAttribute('aria-checked', !list[i].off); }
    });
    dr.querySelector('#mdOrdGo').addEventListener('click', async ev => {
      if (list.every(x => x.off)) return A.toast('Keep at least one account on for this agent', 'neg');
      if ((await A.act(ev.currentTarget, () => A.ui('/accounts/order', { method: 'PUT', body: { agent: n, order: list } }), A.agentName(n) + ' uses its own list from its next message')) !== undefined) { A.closeDrawer(); again(); }
    });
  }
  // Move it now: one account (and its model) at once, from its next message
  function moveNow(b, n) {
    const src = sources(acc).filter(s => s.ok), route = acc.route || {};
    A.popover(b, src.length ? src.map(s => ({ label: sentenceName(s.name), two: s.used != null ? s.used + '% used' : s.sub, on: routeKey(acc, n) === s.key, run: async () => { if ((await A.act(null, () => A.ui('/accounts/use', { body: { profile: n, key: s.key, model: '' } }), A.agentName(n) + ' is on ' + sentenceName(s.name) + ' now')) !== undefined) again(); } })) : [{ label: 'No account is signed in', disabled: true }], { alignLeft: true, checks: true, title: 'Move ' + A.agentName(n) + ' to' });
  }
  // Set several: pick agents, then Important work or Routine work for all of them
  function several() {
    let mode = 'priority'; const chosen = new Set();
    const dr = A.drawer({ title: 'Set the accounts for several agents', body: `<div class="md-pick">${A.agents.map(n => `<label class="check md-pick-r"><input type="checkbox" data-ck="${esc(n)}">${A.av(n, 24)}<span>${esc(A.agentName(n))}</span></label>`).join('')}</div>
      <div class="seg md-modes" role="tablist" aria-label="Which accounts" id="mdSevMode">${MODES.slice(0, 2).map(([k, l]) => `<button type="button" role="tab" data-v="${k}" aria-selected="${k === mode}">${l}</button>`).join('')}</div>`,
      foot: '<button class="btn" type="button" data-close>Cancel</button><button class="btn btn-dark" type="button" id="mdSevGo" disabled>Set Agents</button>' });
    const go = dr.querySelector('#mdSevGo');
    const paint = () => { go.disabled = !chosen.size; go.textContent = chosen.size ? `Set ${words(chosen.size)} ${chosen.size === 1 ? 'Agent' : 'Agents'}` : 'Set Agents'; };
    dr.querySelectorAll('[data-ck]').forEach(c => c.addEventListener('change', () => { c.checked ? chosen.add(c.dataset.ck) : chosen.delete(c.dataset.ck); paint(); }));
    dr.querySelector('#mdSevMode').addEventListener('click', ev => { const b = ev.target.closest('[data-v]'); if (!b) return; mode = b.dataset.v; dr.querySelectorAll('#mdSevMode [data-v]').forEach(x => x.setAttribute('aria-selected', x === b)); });
    go.addEventListener('click', async ev => {
      const main = acc.priority || [], order = mode === 'priority' ? null : routine(main);
      if (mode === 'routine' && !main.some(e => lvKind(e) !== 'claude')) return A.toast('Add an account other than Claude to Priority first', 'neg');
      if ((await A.act(ev.currentTarget, async () => { for (const n of chosen) await A.ui('/accounts/order', { method: 'PUT', body: { agent: n, order } }); return true; }, listWords([...chosen].map(n => A.agentName(n))) + (mode === 'priority' ? ' follow Priority' : ' use routine accounts'))) !== undefined) { A.closeDrawer(); again(); }
    });
  }
}

// ------------------------------------------------------------------ Pictures and teams
export async function picturesTab({ A, r, el, tabs }) {
  A.bar('');
  el.innerHTML = skHead() + tabs + `<div class="stack"><div class="card">${skLines(2)}</div><div class="card">${skLines(4)}</div></div>`;
  let img, cfg, opts;
  const load = async () => {
    try { [img, cfg, opts] = await Promise.all([A.h('/tools/toolsets/image_gen/config').catch(() => null), A.h('/config'), A.g('/api/model/options').catch(() => ({ providers: [] }))]); }
    catch (e) { if (r.alive()) el.innerHTML = tabs + failBox('the teams of models', e); return false; }
    learn(opts.providers); return r.alive();
  };
  if (!(await load())) return;
  // the picture makers, however the engine names them
  const makers = () => (img?.providers || []).map(p => ({ id: p.id || p.name, name: p.label || p.name || p.id, active: p.is_active ?? (img.provider && img.provider === (p.id || p.name)), env: p.env_vars || p.env || [] }));
  const teams = () => Object.entries(cfg.moa?.presets || {});
  const teamLine = t => { const refs = (t.reference_models || []).filter(x => x.enabled !== false).map(x => mname(x.model)); return refs.length ? `${listWords(refs)} answer${refs.length === 1 ? 's' : ''}. ${t.aggregator?.model ? mname(t.aggregator.model) + ' writes the answer.' : 'No model writes the answer yet.'}` : 'No model answers yet'; };
  const draw = () => {
    const ms = makers(), now = ms.find(x => x.active), ts = teams(), def = cfg.moa?.default_preset;
    const picCard = card('Who makes pictures', `<div class="md-rows"><div class="md-r"><span class="md-k">Pictures</span><div class="md-v md-inline">${now ? brandLogo([now.id, now.name], 32, 'image') : ''}<span class="two"><span>${now ? esc(now.name) : img ? 'Nobody makes pictures yet' : 'The picture settings could not be read'}</span><small>${now ? 'Agents ask it when a chat needs a picture' : 'Pick who makes them, and agents can answer with pictures'}</small></span>${img ? btn('Change', { act: 'md-pic', cls: 'btn-sm', attrs: 'aria-haspopup="menu"' }) : ''}</div></div></div>`);
    const teamCard = card(ts.length > 1 ? 'Teams of models' : 'Team of models', ts.length ? `<div class="md-teams">${ts.map(([id, t]) => `<div class="md-team">${brandLogo('', 32, 'users')}<span class="two"><span>${esc(sentenceName(t.name || id))}</span><small>${esc(teamLine(t))}</small></span><span class="md-team-a">${id === def ? tag('Default', 'blue') : ''}<button class="btn btn-sm" type="button" data-edit="${esc(id)}">Edit</button><button class="txtbtn neg" type="button" data-del="${esc(id)}">Delete</button></span></div>`).join('')}</div>`
      : empty('No team of models yet', 'Make one when a question needs more than one model', 'users', '', btn('New Team', { act: 'md-team-new', cls: 'btn-sm' })), { flush: true, right: ts.length ? `<button class="btn btn-sm" type="button" data-act="md-team-new">${icon('plus')}<span>New Team</span></button>` : '', foot: ts.length ? '<span>A team costs what all its models cost together</span>' : '' });
    const n = ts.length;
    el.innerHTML = head(now ? '1 model makes pictures' : 'No model makes pictures yet', n ? `${wordsTeams(n)} ${n > 1 ? 'answer' : 'answers'} hard questions` : 'No team of models answers hard questions yet', 'Pictures are separate from chat. In a team, several models answer and one of them writes the final answer. A chat picks a team the same way it picks a model.') + tabs
      + `<div class="stack">${picCard}${teamCard}</div>`;
    showTab(el);
  };
  const wordsTeams = n => `${plural(n, 'team')} of models`;
  draw();
  const again = async () => { if (await load()) draw(); };
  const saveTeams = (fn, msg) => A.act(null, () => patchConfig(A, c => { c.moa = c.moa || {}; c.moa.presets = { ...(c.moa.presets || {}) }; fn(c.moa); }), msg).then(x => { if (x !== undefined) { A.closeDrawer(); again(); } });

  el.addEventListener('click', async e => {
    const pb = e.target.closest('[data-act="md-pic"]');
    if (pb) {
      const ms = makers();
      const use = async m => {
        const env = m.env.map(x => (typeof x === 'string' ? x : x.key || x.name)).filter(Boolean);
        let vals = null;
        if (env.length) { vals = await A.form({ title: m.name + ' needs a key', sub: 'It is stored on the AI box. Leave a field empty to keep the key that is there.', fields: env.map(k => ({ name: k, label: k, type: 'password' })), yes: 'Save' }); if (!vals) return; }
        const res = await A.act(null, async () => { await A.h('/tools/toolsets/image_gen/provider', 'default', { method: 'PUT', body: { provider: m.id } }); const v = vals && Object.fromEntries(Object.entries(vals).filter(([, x]) => x.trim())); if (v && Object.keys(v).length) await A.h('/tools/toolsets/image_gen/env', 'default', { method: 'PUT', body: { env: v } }); return true; }, m.name + ' makes pictures now');
        if (res !== undefined) again();
      };
      A.popover(pb, [{ head: 'Who makes pictures' }, ...ms.map(m => ({ label: m.name, av: brandLogo([m.id, m.name], 16, 'image'), on: m.active, run: () => use(m) })), '-', { label: 'Nobody, agents cannot make pictures', icon: 'x', run: async () => { if ((await A.act(null, () => A.h('/tools/toolsets/image_gen', 'default', { method: 'PUT', body: { enabled: false } }), 'Agents cannot make pictures now')) !== undefined) again(); } }], { checks: true });
      return;
    }
    const ed = e.target.closest('[data-edit]'); if (ed) { editTeam(ed.dataset.edit); return; }
    if (e.target.closest('[data-act="md-team-new"]')) { editTeam(null); return; }
    const dl = e.target.closest('[data-del]');
    if (dl) {
      const id = dl.dataset.del, t = cfg.moa.presets[id];
      if (!(await A.confirm({ title: 'Delete ' + sentenceName(t.name || id) + '?', body: 'Chats that use it go back to their agent’s model', yes: 'Delete Team', no: 'Cancel' }))) return;
      saveTeams(m => { delete m.presets[id]; if (m.default_preset === id) delete m.default_preset; }, sentenceName(t.name || id) + ' is deleted');
    }
  });

  // the team side panel: its name, the models that answer, the one that writes the answer, and the default switch
  function editTeam(id) {
    const t = id ? JSON.parse(JSON.stringify(cfg.moa.presets[id])) : { name: '', reference_models: [], aggregator: null };
    let isDef = id ? cfg.moa?.default_preset === id : !Object.keys(cfg.moa?.presets || {}).length;
    const provs = (opts.providers || []).filter(usable);
    const dr = A.drawer({ title: id ? 'Edit ' + esc(sentenceName(t.name || id)) : 'New team', body: `<div class="form md-form">
        <label class="field" for="mdTn"><span>Name</span><input class="input" id="mdTn" value="${esc(t.name || '')}" placeholder="Second opinion" autocomplete="off"></label>
        <div class="field"><span>Models that answer</span><div class="md-chips" id="mdChips"></div><button class="txtbtn md-addm" type="button" id="mdAddM">${icon('plus')}<span>Add a Model</span></button></div>
        <div class="field"><span>Writes the answer</span><div id="mdAgg"></div></div>
        <div class="md-inline md-def"><span>The default team for new chats</span>${toggle(isDef, 'id="mdDef"', 'The default team for new chats')}</div>
        <p class="md-bad" id="mdTErr" role="alert"></p></div>`,
      foot: '<button class="btn" type="button" data-close>Cancel</button><button class="btn btn-dark" type="button" id="mdTGo">Save Team</button>' });
    const ok = () => !!dr.querySelector('#mdTn').value.trim() && t.reference_models.length >= 2 && !!t.aggregator?.model;
    const paint = () => {
      dr.querySelector('#mdTGo').disabled = !ok();
      dr.querySelector('#mdChips').innerHTML = t.reference_models.map((m, i) => `<span class="md-chip">${brandLogo([m.model, m.provider], 16, false)}${esc(mname(m.model))}<button type="button" data-rm="${i}" aria-label="Take ${esc(mname(m.model))} out">${icon('x')}</button></span>`).join('') || '<small class="md-muted">No model yet</small>';
      dr.querySelector('#mdAgg').innerHTML = pickBtn('id="mdAggB"', t.aggregator?.model ? mname(t.aggregator.model) : 'Pick a model', t.aggregator?.model ? '@' + t.aggregator.model : '');
    };
    paint();
    dr.querySelector('#mdTn').addEventListener('input', () => { dr.querySelector('#mdTGo').disabled = !ok(); });
    dr.addEventListener('click', ev => {
      const rm = ev.target.closest('[data-rm]'); if (rm) { t.reference_models.splice(+rm.dataset.rm, 1); paint(); return; }
      if (ev.target.closest('#mdAddM')) { A.popover(ev.target.closest('#mdAddM'), modelItems(provs, null, (provider, model) => { if (!t.reference_models.some(x => x.model === model && x.provider === provider)) t.reference_models.push({ provider, model, enabled: true }); paint(); }), { alignLeft: true, title: 'Add a model' }); return; }
      if (ev.target.closest('#mdAggB')) { A.popover(ev.target.closest('#mdAggB'), modelItems(provs, t.aggregator, (provider, model) => { t.aggregator = { provider, model }; paint(); }), { alignLeft: true, checks: true, title: 'Writes the answer' }); return; }
      const df = ev.target.closest('#mdDef'); if (df) { isDef = !isDef; df.setAttribute('aria-checked', isDef); }
    });
    dr.querySelector('#mdTGo').addEventListener('click', () => {
      const name = dr.querySelector('#mdTn').value.trim(), err = dr.querySelector('#mdTErr');
      if (!name) { err.textContent = 'Give the team a name'; return; }
      if (t.reference_models.length < 2) { err.textContent = 'Add at least 2 models that answer'; return; }
      if (!t.aggregator?.model) { err.textContent = 'Pick the model that writes the answer'; return; }
      const key = id || name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'team';
      saveTeams(m => { m.presets[key] = { ...t, name }; if (isDef) m.default_preset = key; else if (m.default_preset === key) delete m.default_preset; }, name + ' is saved');
    });
  }
}
