// Chat and Code both host this tab. The server writes the sentences, diagram, permissions and counts.
import { esc, alone, clock } from '../fmt.js';
import { seg, working, toggle } from '../ui.js';
import { icon } from '../icons.js';
import { menu, closeMenu, copy, lightbox } from './chat-ui.js';
import { badge, logo, mark, tone, picture, drawEdges, changeText } from './flow-picture.js';
import { pickWord } from './flow-pick.js';
import { putRight } from './flow-host.js';
import { money, loadRate } from './system-lib.js';

const btn = (act, text, cls = '', attrs = '') => `<button class="btn ${cls}" type="button" data-fl="${act}" ${attrs}>${esc(text)}</button>`;
const ib = (act, ic, name, attrs = '') => `<button class="icbtn" type="button" data-fl="${act}" title="${esc(name)}" aria-label="${esc(name)}" ${attrs}>${icon(ic)}</button>`;
const linesOf = v => [...v.starts, ...v.lines];
const locationOf = (l, p) => p.at || l.id.split(':')[0];
const problem = x => x.state !== 'connected';
// A flow that has run keeps its switch where it was, on or off. One that never ran, or cannot run now, has Turn On at the bottom.
const switched = v => v.flow.on || !v.flow.draft && !blocked(v);
const blocked = v => v.gaps?.length || v.needs?.some(x => problem(x) && x.state !== 'waiting');
const loading = () => `<div class="fl-middle" role="status">${working(20)}Loading flows…</div>`;

function allFlows(v) {
  const n = v.flows.filter(x => ['bad', 'wait'].includes(x.tone)).length;
  const here = v.flows.filter(x => x.here), group = (name, rows) => !rows.length ? '' : `<section>${name ? `<h3>${name}</h3>` : ''}${rows.map(x =>
    `<button class="fl-entry" type="button" data-open="${esc(x.id)}">
      ${x.apps?.length ? logo(x.apps[0]) : mark(null, { icon: 'bolt' })}<span><b>${esc(x.name)}</b><small class="${x.tone === 'ok' ? '' : tone(x.tone)}">${esc(x.text + costs(x))}</small></span>
      <span class="fl-owner">${esc(x.agentName)}</span>${icon('right')}</button>`).join('')}</section>`;
  const tip = 'Say in the chat what should happen by itself, and the flow shows up here';
  return `<header class="fl-head fl-list-head"><h2 tabindex="-1">Flows</h2>${n ? badge(n + (n === 1 ? ' needs you' : ' need you'), 'cau') : ''}</header>
    <div class="fl-body fl-list">${v.flows.length ? group('This chat', here) + group(here.length ? 'Other flows' : '', v.flows.filter(x => !x.here)) + `<p>${tip}</p>` :
      `<div class="fl-middle"><span class="icbox">${icon('bolt')}</span><b>No flows yet</b><p>${tip}</p></div>`}</div>`;
}

function header(v, may) {
  const { flow, run } = v, name = run?.title || flow.name;
  const controls = run ? (may.edit ? (run.again ? btn('again', 'Try Again') : '') + (run.stop ? btn('stop', 'Stop') : '') : '') :
    (may.on && switched(v) ? `<span class="fl-on">${flow.on ? 'On' : 'Off'} ${toggle(flow.on, 'data-fl="on"', flow.name + ' on')}</span>` : '') +
    (may.remove || may.edit && switched(v) ? ib('more', 'more', 'Flow options', 'aria-haspopup="dialog" aria-expanded="false"') : '');
  return `<header class="fl-head" data-by="${esc(flow.agentName || '')}">${ib('back', 'left', run ? 'Back to ' + flow.name : 'Back to Flows')}<h2 tabindex="-1" title="${esc(name)}">${esc(name)}</h2>${controls}</header>`;
}

// At list prices, in the currency of the page Usage
let rated;
const costs = x => x?.usd ? `, about ${money(x.usd)}` : '';

// before the first Turn On the marks show what the agent understood: nothing to save or to undo yet
const unsaved = v => v.said ? 0 : v.changes?.length || 0;
// worth a label at its line, not a question before Turn On: nobody answers there, or the agent does as always
const quiet = x => ['silent', 'rest', 'order'].includes(x.kind);

function summary(v, view) {
  const { run, state, replay } = v, s = run || state, changed = unsaved(v) && v.flow.version && v.flow.on;
  const title = changed && s.tone !== 'bad' ? 'The flow still runs the old way' : run ? v.flow.name : s.title;
  const text = changed && s.tone !== 'bad' ? replay?.text || 'Save when it looks right' : s.text;
  // what changed and has no line of its own: a limit of the whole flow, a step that is gone
  const lines = new Set([...v.starts, ...v.lines].flatMap(l => [l.id, ...l.holds || []])), rest = (v.changes || []).filter(c => !lines.has(c.at));
  return `<div class="fl-summary"><p><strong class="${!run && ['bad','wait'].includes(s.tone) ? tone(s.tone) : ''}">${esc(title)}</strong>${esc(alone(text) + costs(s))}${rest.slice(0, 4).map(c => `<small class="fl-change">${esc(c.text)}</small>`).join('')}${(v.also || []).map(x => `<button type="button" class="fl-also" data-open="${esc(x.id)}">${esc(`Also open: “${x.name}”, ${x.text}`)}${icon('right')}</button>`).join('')}${run?.other ? `<button type="button" class="fl-also" data-open="${esc(run.other.id)}">${esc(`Open “${run.other.name}”`)}${icon('right')}</button>` : ''}</p>
    ${v.picture?.rows?.length ? seg('flows', [['sentences', 'Sentences'], ['picture', 'Diagram']], view, 'Show flow as') : ''}</div>`;
}

function repairButton(x, may, cls = '') {
  if (!may.edit || !x.button) return '';
  const b = x.button;
  return btn('fix', b.label, cls, `data-app="${esc(b.app || x.app)}" data-fix="${esc(b.act)}"${b.key ? ` data-word="${esc(b.key)}"` : ''}`);
}
function repair(x, may) {
  return x ? `<div class="fl-fix"><span><b>${esc(x.title)}</b>${esc(alone(x.text || x.todo))}</span>${repairButton(x, may, 'btn-dark')}</div>` : '';
}
// Under the picture: what a step needs that is not about an app. Signed-out apps have their button in the list of apps.
const repairs = (v, may) => Object.entries(v.fixes || {}).filter(([, x]) => !v.needs?.some(n => problem(n) && n.app === x.button?.app)).slice(0, 2)
  .map(([at, x]) => `<div data-line="${esc(at)}">${repair(x, may)}</div>`).join('');
function apps(v, may, expanded) {
  if (!v.needs?.length) return '';
  const sorted = [...v.needs].sort((a,b) => Number(problem(b)) - Number(problem(a)));
  const logos = sorted.slice(0, 5).map(x => logo(x.app, 24, x.name)).join('');
  return `<section class="fl-section"><h3><button class="fl-needs" type="button" data-fl="apps" aria-expanded="${expanded}">
    <span>${esc(v.needText)}</span>${expanded ? '' : `<span class="fl-mini" aria-hidden="true">${logos}</span>`}${icon('down', 'fl-chev')}</button></h3>
    <div class="fl-apps" ${expanded ? '' : 'hidden'}>${sorted.map(x => `<div class="fl-app">${logo(x.app, 28, x.name)}<span><b>${esc(x.name)}</b>${badge(x.label, x.tone)}</span>${repairButton(x, may)}</div>`).join('')}</div></section>`;
}

// Who it is about: two people can have the same name, and a reply reads differently next to what it answers
const wrote = (x, app) => `${app || x.from ? `<p>${esc([x.name, x.from, app].filter(Boolean).join(' · '))}</p>` : ''}${x.said || x.sent ? `<blockquote><span>${x.pics?.length ? x.pics.map(u => `<button type="button" class="fl-pic" data-pic="${esc(u)}" data-name="${esc('Picture from ' + (x.name || x.from || 'them'))}" data-lost="${esc(x.sent)}"><img src="${esc(u)}" alt="${esc('Picture from ' + (x.name || x.from || 'them'))}"></button>`).join('') : x.sent ? `<i>${esc(x.sent)}</i>` : ''}${esc(x.said || '')}</span><time class="num">${esc(clock(x.saidAt))}</time></blockquote>` : ''}`;
// Messages nobody answers yet: you wanted to see the reply first, and the flow cannot go on
function waiters(v, may) {
  const l = v.held || [], name = v.agent, [at, fix] = Object.entries(v.fixes || {}).find(([, x]) => v.needs?.some(n => problem(n) && n.app === x.button?.app)) || Object.entries(v.fixes || {})[0] || [];
  return l.slice(0, 3).map((x, i) => `<section class="fl-reply fl-held" data-held="${esc(x.run)}"><h3>${esc((x.name || 'Somebody') + ' waits for an answer')}</h3>${wrote(x, x.app)}
    <p>${esc(x.give ? `${fix ? fix.title : 'The flow cannot go on yet'}. Once that is put right the flow goes on by itself. Or ${name} answers now, without asking you first.` : `${name} no longer has this message. Write to them yourself.`)}</p>${x.give ? `<div data-line="${esc(at || '')}">${btn('give', `Let ${name} Answer`)}${fix && !i ? repairButton(fix, may, 'btn-dark') : ''}</div>` : ''}</section>`).join('') + (l.length > 3 ? `<p class="fl-more">${l.length - 3} more wait</p>` : '');
}
function replies(v, may, edits) {
  if (!may.answer) return '';
  return (v.asks || []).map((x, i) => {
    const id = x.run + '/' + x.step, choices = x.options || ['no', 'yes'], text = edits.get(id) ?? x.text;
    return `<section class="fl-reply" data-ask="${i}"><h3>${esc(x.question)}</h3>${wrote(x, x.to)}
      ${x.edit ? `<textarea class="input" aria-label="${esc('Reply to ' + (x.name || x.to || 'send'))}" rows="3" data-reply="${esc(id)}">${esc(text)}</textarea>` : text ? `<p class="fl-quote">${esc(text)}</p>` : ''}${(x.goes || []).map((g, n, l) => `<p>${esc((n && l[n - 1].on === g.on ? 'And' : g.on ? `After “${g.on}”` : x.options ? 'Then' : 'After a yes') + (g.later ? ', later: ' : ': ') + g.line)}</p>${g.text ? `<p class="fl-quote">${esc(g.text)}</p>` : ''}`).join('')}
      <div>${choices.map(c => btn('answer', x.options ? c : x.goes ? c === 'yes' ? 'Yes' : 'No' : c === 'yes' ? 'Send' : 'Don’t Send', !x.options && c === 'yes' ? 'btn-dark' : '', `data-choice="${esc(c)}"`)).join('')}</div></section>`;
  }).join('');
}
// One thing that goes out: where to, and its words or the cells of its row
const item = x => `<article>${logo(x.app, 20, x.name)}<div><b>${esc((x.later ? 'Later: ' : '') + (x.tab ? `${x.tab} in ${x.name}${x.where ? ', where ' + x.where : ''}` : [x.name, x.to].filter(Boolean).join(' to ')))}</b>${x.cells?.length ? `<dl>${x.cells.map(c => `<div><dt>${esc(c.label)}</dt><dd${c.text ? '' : ' class="none"'}>${esc(c.text || 'Empty')}</dd></div>`).join('')}</dl>` : x.text ? `<p class="fl-quote">${esc(x.text)}</p>` : ''}</div></article>`;
// A try-out shows what would go out, a run what did, word for word.
function outcome(A, v) {
  const list = v.trial?.sends || v.run?.sends;
  if (!list || v.run && !list.length) return '';
  return `<section class="fl-reply fl-would"><header><h3>${v.run ? 'What went out' : v.trial.line ? esc(v.trial.line) : list.length ? 'What would go out' + (v.trial.of ? `, the first of ${v.trial.of}` : '') : 'Nothing would go out'}</h3>${v.run ? '' : btn('close', 'Close Result')}</header>
    ${list.map(item).join('')}${v.trial?.all?.length > 1 ? `<p>${esc(`One for each: ${v.trial.all.join(' · ')}${v.trial.of > v.trial.all.length ? ` and ${v.trial.of - v.trial.all.length} more` : ''}`)}</p>` : ''}</section>`;
}
// Several messages at once, and who would answer each of them (flows-rehearse.mjs): whom the flow answers by mistake shows here, not with a customer.
// Until the flow is on this is what there is to go by, so it stands above the picture, as one line that opens.
function tried(v, may, opened, open) {
  const x = v.tried; if (!x || !may.edit || v.run || v.trial) return '';
  return `<section class="fl-section fl-tried${switched(v) ? '' : ' fl-above'}"><h3><button class="fl-needs" type="button" data-fl="tried" aria-expanded="${open}"><span>${x.old ? 'Tried before the last change' : `Tried with ${x.rows.length} messages`}<small>${esc(x.sum)}</small></span>${icon('down', 'fl-chev')}</button></h3>${open ? x.rows.map(r => {
    const head = `<span><q>${esc(r.text)}</q><small class="${tone(r.tone)}">${esc(r.line)}</small></span>`;
    return r.reply || r.also?.length ? `<details data-try="${esc(r.text)}"${opened.has(r.text) ? ' open' : ''}><summary>${head}${icon('down', 'fl-chev')}</summary><div class="fl-would">${r.reply ? `<p class="fl-quote">${esc(r.reply)}</p>` : ''}${(r.also || []).map(item).join('')}</div></details>` : `<div>${head}</div>`;
  }).join('') + '<p>Nothing was sent</p>' : ''}${x.old ? btn('repeat', 'Try Them Again', 'fl-again') : ''}</section>`;
}
function lastRuns(v, may) {
  if (!v.last?.length || !may.edit) return '';
  return `<section class="fl-section"><h3>Last runs</h3>${v.week ? `<p class="fl-note num">${esc(v.week + costs({ usd: v.weekUsd }) + (v.weekUsd ? ' at list prices' : ''))}</p>` : ''}${v.last.map(x => `<button type="button" class="fl-last" data-run="${esc(x.id)}"><time class="num">${esc(clock(x.at))}</time><span>${esc(x.name)}<small class="${tone(x.tone)}">${esc(x.text)}</small></span>${icon('right')}</button>`).join('')}${v.failed ? btn('again', v.failed === 1 ? 'Try the Failed Run Again' : `Try ${v.failed} Failed Runs Again`, 'fl-again') : ''}</section>`;
}
// The next step stands at the bottom, Test beside Turn On or Save. What stops it is said there, not only by a grey button.
function bar(v, may) {
  const n = unsaved(v), gaps = v.gaps?.length, off = gaps ? 'disabled' : '', lost = v.needs?.find(x => problem(x) && x.state !== 'waiting');
  if (v.run || !may.edit || !n && switched(v)) return '';
  const text = n ? `${n} ${n === 1 ? 'change' : 'changes'}, not saved yet` : gaps ? `Answer ${gaps === 1 ? 'the open question' : gaps + ' open questions'} first` : lost ? `${lost.name}: ${lost.label.toLowerCase()}` : v.risks?.some(x => x.kind === 'failed') ? 'The last test stopped' : 'Nothing runs until you turn it on';
  return `<footer class="fl-save"><span role="status">${esc(text)}</span>${n ? btn('undo', 'Undo', 'btn-ghost') : ''}${btn('test', 'Test', '', off + ' aria-haspopup="dialog" aria-expanded="false"')}${n ? btn('save', 'Save', 'btn-dark', off) : may.on ? btn('on', 'Turn On', 'btn-dark', blocked(v) ? 'disabled' : '') : ''}</footer>`;
}

function sentences(A, v, may) {
  const edit = may.edit && !v.run;
  function word(l, p) {
    if (p.t != null) return esc(p.t).replace(/^(When|If)\b/, '<b>$1</b>').replace(/^[,.:]/, '<span class="fl-stop">$&</span>');
    if (!p.key) return esc(p.text);
    const at = locationOf(l, p), app = v.needs?.find(x => x.app === p.app);
    const color = p.gap ? 'gap' : p.was != null ? 'changed' : app && problem(app) ? tone(app.tone) : '';
    const lead = p.app && p.app !== l.pic?.app ? logo(p.app, 20, p.logo || (p.kind === 'app' ? p.text : app?.name || p.text)) : '';
    const attrs = edit ? `role="button" tabindex="0" data-at="${esc(at)}" data-key="${esc(p.key)}" aria-haspopup="dialog" aria-expanded="false" aria-label="${esc((p.gap ? 'Fill in ' : 'Change ') + p.text)}"` : '';
    return (p.was != null ? `<del><span class="sr">Previously </span>${esc(p.was)}</del> ` : '') +
      `<span class="fl-word ${color}${String(p.text).length < 15 ? ' short-word' : ''}" ${attrs}><span>${lead}${esc(p.text)}</span></span>`;
  }
  function line(l, first) {
    const match = [l.id, ...(l.holds || [])], fix = match.map(id => v.fixes?.[id]).find(Boolean);
    const result = v.at?.[l.id] || {}, change = v.changes?.find(c => match.includes(c.at));
    const main = l.parts.map(p => word(l, p)).join('').replace(/^or /, v.run && first ? '<b>When</b> ' : 'or '), sub = l.sub?.map(p => word(l, p)).join('');
    const start = v.starts.includes(l) && !v.run, seen = [...l.parts, ...l.sub || []].filter(p => p.was != null).map(p => p.key.split('.')[0]), diff = (change?.diff || []).filter(d => !seen.includes(d.key));
    const risks = (v.risks || []).filter(x => match.includes(x.at));
    return `<div class="fl-line${result.off && !fix ? ' dim' : ''}${!first ? ' fl-or' : ''}" data-line="${esc(l.id)}" tabindex="-1">
      ${first ? `<span class="fl-mark" aria-hidden="true">${mark(A, l.pic)}</span>` : ''}
      <div class="fl-tx${l.changed || change ? ' fl-highlight' : ''}"><div${start ? ' class="fl-start"' : ''}><span>${main}</span>${start && result.text ? `<small class="num">${esc(result.text)}</small>` : ''}</div>
      ${start && l.note ? `<small class="fl-count">${esc(l.note)}</small>` : ''}${sub ? `<div class="fl-sub">${sub}</div>` : ''}${!start && result.text ? `<small class="fl-count ${tone(result.tone)}">${esc(result.text)}</small>` : ''}
      ${change && !seen.length ? `<small class="fl-change">${esc(changeText(change))}</small>` : ''}${diff.map(d => `<div class="fl-diff">${diff.length > 1 || seen.length ? `<b>${esc(d.label)}</b>` : ''}${d.was ? `<del><span class="sr">Was </span>${esc(d.was)}</del>` : ''}${d.now ? `<ins><span class="sr">Now </span>${esc(d.now)}</ins>` : ''}</div>`).join('')}${risks.map(x => `<small class="fl-count ${quiet(x) ? '' : 'cau'}">${esc(x.label)}</small>${x.first && may.edit && !v.run ? btn('first', 'Put This First', 'fl-first') : ''}`).join('')}${repair(fix, may)}</div></div>`;
  }
  // Keep branches as nested lists. Each level owns one stem, ending at its final child.
  const roots = v.starts.length ? [{ lines: v.starts, children: [] }] : [], parents = [roots];
  for (const l of v.lines) {
    const node = { lines: [l], children: [] }, depth = Math.min(l.depth || 0, parents.length - 1);
    parents[depth].push(node); parents.length = depth + 1; parents.push(node.children);
  }
  const list = rows => `<ol>${rows.map(n => `<li><div class="fl-node">${n.lines.map((l,i) => line(l, !i)).join('')}</div>${n.children.length ? list(n.children) : ''}</li>`).join('')}</ol>`;
  return `<div class="fl-sentences" aria-label="What this flow does">${list(roots)}</div>`;
}

const enc = encodeURIComponent;
const message = e => e.status ? alone(e.message) : 'No connection to the AI box';
// chat can be a function: a new chat gets its id later. onShow hears which flow stands here, and of every change of it
export function mountFlows(el, A, { chat = '', agent = '', flow = '', onPick, onShow, onAway } = {}) {
  const life = new AbortController(), { signal } = life, owner = A.me, edits = new Map(), opened = new Set();
  const ready = A.css('../flow'), root = document.createElement('div');
  root.className = 'fl-panel'; root.innerHTML = loading(); el.replaceChildren(root);
  let saveError = '', id = flow, run = '', data, rights, view, expanded, tries = false, ailing = '', revision = 0, reading = false, busy = false, popup, picking, unwatch, lastTap;
  const path = () => '/ui/flows/' + enc(id);
  const route = () => !id ? '/ui/flows?' + new URLSearchParams({ chat: typeof chat === 'function' ? chat() : chat, agent }) : path() + (run ? '/runs/' + enc(run) : '');
  const active = () => !signal.aborted && A.me === owner;
  const visible = () => active() && !document.hidden && root.getClientRects().length && !root.closest('[hidden],[inert],[aria-hidden=true]') && getComputedStyle(root).visibility !== 'hidden';
  const get = url => A.api(url, { signal, fresh: true });
  const post = (url, body) => A.api(url, { body, signal });
  const selected = (sel, key, value) => [...root.querySelectorAll(sel)].find(x => x.dataset[key] === value);
  const wordAt = (at, key) => [...root.querySelectorAll('[data-key]')].find(b => b.dataset.at === at && b.dataset.key === key);
  const dismiss = () => { picking = null; if (popup?.isConnected) closeMenu(false); popup = null; };
  function warn(text) {
    let box = root.querySelector('.fl-notice');
    if (!text) { box?.remove(); return; }
    if (!box) { box = document.createElement('div'); box.className = 'fl-notice'; box.setAttribute('role', 'alert'); root.prepend(box); }
    box.innerHTML = `<span>${esc(text)}</span>${btn('retry', 'Try Again')}`;
  }
  function showSaveError(text) {
    saveError = text;
    root.querySelector('.fl-save-error')?.remove();
    if (!text) return;
    const error = document.createElement('p'); error.className = 'fl-save-error'; error.setAttribute('role', 'alert'); error.textContent = text;
    root.querySelector('.fl-save')?.before(error);
  }
  function paint(v, keep = true) {
    unwatch?.(); unwatch = null;
    const scroll = keep && root.querySelector('.fl-body')?.scrollTop, focus = keep && root.contains(document.activeElement) && document.activeElement;
    // a question that comes in while you are further down is shown from its beginning: who it is for and the price stood above the Send button (2 Jan 2027)
    const asked = x => (x?.asks || []).map(q => q.run + q.step), fresh = data && !v.flows && data.flow?.id === v.flow.id && asked(v).some(k => !asked(data).includes(k)) && document.activeElement?.tagName !== 'TEXTAREA';
    data = v;
    if (v.flows) root.innerHTML = allFlows(v);
    else {
      if (!run) rights = v.may || {};
      const may = v.may || rights || {};
      view ||= !v.flow.version && !run && v.picture?.rows?.length ? 'picture' : 'sentences';
      // an app that stops working opens the list by itself, also while somebody is looking
      const ill = (v.needs || []).filter(problem).map(x => x.app).join();
      if (ill && ill !== ailing) expanded = true; ailing = ill; expanded ??= false;
      const rehearsed = tried(v, may, opened, tries), on = switched(v);
      root.innerHTML = header(v, may) + `<div class="fl-body">${summary(v, view)}${outcome(A, v)}${waiters(v, may)}${replies(v, may, edits)}${on ? '' : rehearsed}
        ${view === 'picture' && v.picture?.rows?.length ? picture(A, v) + repairs(v, may) : sentences(A, v, may)}
        ${on ? rehearsed : ''}${apps(v, may, expanded)}${lastRuns(v, may)}</div>` + bar(v, may);
      if (saveError) showSaveError(saveError);
      const map = root.querySelector('.fl-map');
      if (map) unwatch = drawEdges(map, v.picture.edges);
    }
    onShow?.(v.flows ? null : v.flow);
    if (!rated && (v.weekUsd || v.state?.usd || v.run?.usd || v.flows?.some(x => x.usd))) rated = loadRate(A).then(() => active() && data === v && paint(v));
    if (scroll && !fresh) root.querySelector('.fl-body').scrollTop = scroll;
    if (fresh) root.querySelector('.fl-reply')?.scrollIntoView({ block: 'nearest' });
    if (!keep && !v.flows && v.changes?.length && !v.asks?.length) root.querySelector('.fl-highlight')?.scrollIntoView({ block: 'nearest' });
    if (focus) {
      const keys = ['at','key','fl','choice','app','v','open','run','reply','box','line'];
      const next = [...root.querySelectorAll('button,[tabindex],textarea')].find(b => b.tagName === focus.tagName && keys.every(k => focus.dataset[k] === b.dataset[k]));
      (next || root.querySelector('h2'))?.focus({ preventScroll: true });
    }
  }
  async function read(poll = false) {
    if (!active() || busy || reading || (poll && (!visible() || data?.trial))) return;   // a result stays until it is closed
    const rev = revision; reading = true;
    try {
      const [v] = await Promise.all([get(route()), ready]);
      if (rev !== revision || !active()) return;
      // An open editor owns its DOM and base version until it closes. Never move it on a poll.
      if (poll && (picking || popup?.isConnected || root.querySelector('textarea:focus') || !visible())) return;
      warn('');
      if (!poll || JSON.stringify(v) !== JSON.stringify(data)) paint(v, !!data);
    } catch (err) {
      if (rev !== revision || !active() || (poll && (picking || popup?.isConnected))) return;
      if (!data || [401,403,404].includes(err.status)) {
        unwatch?.(); data = null; edits.clear();
        root.innerHTML = `<div class="fl-middle">${icon('warn')}<b role="alert">${esc(message(err))}</b>${btn('retry', 'Try Again')}${id ? btn('back', 'Back', 'btn-ghost') : ''}</div>`;
      } else warn(message(err));
    } finally { if (rev === revision) reading = false; }
  }
  function go(next, which = '') {
    if (!active()) return;
    dismiss(); unwatch?.(); revision++; reading = busy = false; root.removeAttribute('aria-busy');
    if (id !== next) { edits.clear(); rights = null; onPick?.(next); }
    saveError = ''; id = next; run = which; data = view = expanded = null; tries = false; ailing = ''; root.innerHTML = loading();
    return read();
  }
  function changeView(next, target) {
    view = next; paint(data, false);
    const line = target && selected('[data-line]', 'line', target);
    if (line) { line.focus({ preventScroll: true }); line.scrollIntoView({ block: 'center' }); }
    else root.querySelector('[aria-selected="true"]')?.focus({ preventScroll: true });
  }
  async function send(action, body = {}, word) {
    if (busy || !data) return;
    const rev = ++revision, base = data.flow.version, url = path() + '/' + action;
    showSaveError(''); busy = true; reading = false; root.setAttribute('aria-busy', 'true');
    const said = action === 'test' && root.querySelector('.fl-save [role=status]'); if (said) said.textContent = 'Testing, this takes a moment';
    try {
      // First activation publishes the completed draft. Switching an existing flow never saves edits.
      if (action === 'on' && body.on && !base && data.flow.draft) await post(path() + '/save', { base, mark: data.flow.mark });
      if (!active() || revision !== rev) return;
      const result = await post(url, body);
      if (!active() || revision !== rev) return;
      if (word) dismiss();
      if (action.endsWith('/answer')) edits.delete(action.split('/')[1] + '/' + body.step);
      busy = false; if (action === 'test') tries = true;
      if (result?.flow && result.lines && !!result.run === !!run) paint(result);
      else await read();
      if (result?.trial) { const body = root.querySelector('.fl-body'); if (body) body.scrollTop = 0; }
      else if (action === 'test') root.querySelector('.fl-tried')?.scrollIntoView({ block: 'start' });
      if (rev !== revision || !active()) return;
      if (word) wordAt(word.at, word.key)?.focus({ preventScroll: true });
      const info = result?.note || { again: 'Trying again', save: 'Changes saved', undo: 'Changes undone', on: body.on ? 'Flow turned on' : 'Flow turned off' }[action];
      if (info) A.toast(info);
    } catch (err) {
      if (rev !== revision || !active()) return;
      if (err.status === 409) {
        dismiss(); busy = false;
        A.toast('Someone else changed this. Reloading the latest version. ' + err.message, 'neg');
        await read();
        const b = word && wordAt(word.at, word.key);
        if (b && rev === revision && active()) await pick(b, body.op.value);
      } else if (word && popup?.isConnected) throw Error(message(err));
      else if (action === 'save') showSaveError(message(err));
      else A.toast(message(err), 'neg');
    } finally { if (rev === revision) { busy = false; root.removeAttribute('aria-busy'); } }
  }
  async function pick(b, restore) {
    const { at, key } = b.dataset, gap = data.gaps?.find(g => g.at === at && g.key === key);
    if (b.getAttribute('aria-busy') === 'true') return;
    const token = picking = {}; b.setAttribute('aria-busy', 'true');
    try {
      const p = gap?.options?.length ? { title: gap.question, kind: 'list', options: gap.options, gap: true } :
        await get(path() + '/pick?' + new URLSearchParams({ at, key }));
      if (token !== picking || !active() || !b.isConnected || !visible()) return;
      if (restore !== undefined) Object.assign(p, { value: restore, gap: true, note: 'Your change is still here. Check it before applying again.' });
      popup = pickWord(b, A, p, { onClose: () => { popup = null; }, commit: value => send('draft', { base: data.flow.version, op: { op: 'set', at, key, value } }, { at, key }) });
    } catch (err) {
      if (token === picking && active()) { A.toast(message(err), 'neg'); if (err.status === 409) await read(); }
    } finally { b.removeAttribute('aria-busy'); if (token === picking) picking = null; }
  }
  // Opens the word that is wrong, in the flow as it is now: a run shows an older one that nobody can change.
  async function change(at, key) {
    if (run) await go(id);
    if (view === 'picture') { view = 'sentences'; paint(data); }
    const line = selected('[data-line]', 'line', at), words = [...line?.querySelectorAll('[data-key]') || []];
    const word = words.find(w => w.dataset.key === key) || words.find(w => key.startsWith(w.dataset.key + '.')) || words[0];
    if (!word) return A.toast('Say in the chat what this step should do instead');
    word.scrollIntoView({ block: 'center' }); return pick(word);
  }
  function fix(b) {
    const { app, fix: act } = b.dataset, need = data.needs?.find(x => x.app === app);
    const address = need?.button?.address || need?.address || need?.button?.url || need?.button?.href;
    if (act === 'waiting' && address) return copy(A, address.startsWith('/') ? location.origin + address : address, 'Address copied');
    if (act === 'again') {
      if (run) return send('runs/' + enc(run) + '/again');
      const last = data.last?.find(x => x.tone === 'bad');
      if (last) return go(id, last.id);
      return A.toast('Open the failed run to try it again');
    }
    if (act === 'change') return change(b.closest('[data-line]')?.dataset.line, b.dataset.word || '');
    if (act === 'limits') return A.toast('Ask in the chat to change the limits for this flow');
    // No such app here: what to use instead is a question for the agent, so the words go into the chat box next to this panel, ready to send.
    if (act === 'none') {
      const box = [...document.querySelectorAll('.cx-comp textarea')].find(x => x.offsetParent && !x.value && !x.closest('[inert]'));
      if (!box || matchMedia('(max-width: 640px)').matches) return A.toast('Ask in the chat what else this flow can use');
      box.value = (need?.name || 'This app') + ' is not available here. What else can this flow use?';
      box.dispatchEvent(new Event('input', { bubbles: true })); return box.focus();
    }
    // Connection and webhook setup belong to the existing settings pages. Never invent a hook URL.
    onAway?.();   // on a phone the panel lies over the page it goes to
    if (act === 'waiting') { A.toast('Open the webhook and copy its address'); return A.go(A.href('automations', 'webhooks')); }
    putRight(A, app, act, id, data.flow?.agent);
  }
  function caution(b, save) {
    // Asking first answers only what goes out unseen. Two replies are a choice, not a step that is missing.
    const unseen = data.risks.find(x => x.kind === 'unseen');
    const title = save ? 'Save this change?' : 'Turn on this flow?', list = data.risks.filter(x => save ? x.kind === 'key' : !quiet(x));
    const html = `<div class="fl-caution"><h3>${title}</h3>${[...new Set(list.map(x => x.text))].map(x => `<p>${esc(alone(x))}</p>`).join('')}
      <div>${rights.edit && unseen && !save ? btn('ask', 'Ask Me First') : ''}${rights.edit && !save && list.some(x => x.first) ? btn('first', 'Put This First') : ''}${btn('confirm', save ? 'Save' : 'Turn On', 'btn-dark')}</div></div>`;
    popup = menu(b, html, (box, close) => box.addEventListener('click', e => {
      const choice = e.target.closest('button')?.dataset.fl; if (!choice) return;
      close();
      if (choice === 'first') send('first');
      else if (choice === 'ask') send('draft', { base: data.flow.version, op: { op: 'ask', at: unseen.at } });
      else if (save) send('save', { base: data.flow.version, mark: data.flow.mark });
      else send('on', { on: true });
    }), { width: 332, alignLeft: false, label: title, cls: 'fl-pick', onClose: () => { popup = null; } });
  }
  function more(b) {
    const may = data.may || rights, test = may.edit && switched(data) && !unsaved(data);
    popup = menu(b, `${test ? `<button class="pop-item" type="button" data-act="test">${icon('play')}Test Without Sending</button>` : ''}${may.remove ? `<button class="pop-item neg" type="button" data-act="remove">${icon('trash')}Delete Flow</button>` : ''}`,
      (box, close) => box.addEventListener('click', e => {
        const act = e.target.closest('button')?.dataset.act; if (!act) return;
        close(); if (act === 'test') tryOut(b); else drop(b);
      }), { width: 240, alignLeft: false, label: 'Flow options', onClose: () => { popup = null; } });
  }
  function drop(b) {
    const title = `Delete “${data.flow.name}”?`;
    popup = menu(b, `<div class="fl-caution"><h3>${esc(title)}</h3><p>${data.flow.on ? 'It stops at once, and runs that wait for an answer end' : 'It is gone from the list, with its runs so far'}</p><div>${btn('keep', 'Keep It')}${btn('remove', 'Delete', 'btn-danger')}</div></div>`,
      (box, close) => box.addEventListener('click', async e => {
        const act = e.target.closest('button')?.dataset.fl; if (!act) return;
        close(); if (act !== 'remove') return;
        try { await post(path() + '/remove', { base: data.flow.version }); if (active()) { A.toast('Flow deleted'); go(''); } } catch (err) { if (active()) A.toast(message(err), 'neg'); }
      }), { width: 320, alignLeft: false, label: title, cls: 'fl-pick', onClose: () => { popup = null; } });
  }
  // A flow that answers messages is tried with words: the last ones somebody wrote, or your own.
  async function tryOut(b) {
    if (b.getAttribute('aria-busy') === 'true') return;
    b.setAttribute('aria-busy', 'true');
    let sample;
    try { sample = await get(path() + '/example'); } catch (err) { if (active()) A.toast(message(err), 'neg'); return; } finally { b.removeAttribute('aria-busy'); }
    if (!active() || !b.isConnected || busy) return;
    // a question with choices of its own goes more than one way
    const choices = sample.choices || [], own = choices.length && choices.join() !== 'Yes,No', words = !!sample.message, title = words ? 'Test with messages' : 'Test this flow';
    if (!words && !own) return send('test');
    const pick = (name, label, list, on) => `<fieldset class="field fl-choose"><legend>${label}</legend>${list.map(x => `<label><input type="radio" name="${name}" value="${esc(x.value)}"${x.value === on ? ' checked' : ''}><span>${esc(x.label)}</span></label>`).join('')}</fieldset>`;
    popup = menu(b, `<form novalidate><div class="fl-pick-h"><h3>${title}</h3><button class="icbtn" type="button" data-close aria-label="Close">${icon('x')}</button></div>
      ${words ? `<p class="fl-hint">One message in each line, up to 10${sample.kinds ? `. ${esc(sample.kinds.join(' or '))} stands for one that was sent` : ''}</p><textarea class="input" autofocus rows="6" maxlength="6000" aria-label="What customers write, one message in each line">${esc(sample.texts.join('\n'))}</textarea>${sample.past ? `<button class="btn btn-ghost" type="button" data-past>Use the Last ${sample.past.length} from ${esc(sample.from)}</button>` : ''}` : ''}
      ${choices.length ? pick('choice', 'When it asks you, you say', choices.map(x => ({ value: x, label: x })), choices[0]) : ''}<p class="fl-note">${words ? 'You see who would answer each of them. Nothing goes out' : 'Nothing goes out'}</p><button class="btn btn-dark fl-apply" type="submit">Run Test</button></form>`, (box, close) => {
      const form = box.querySelector('form'), input = form.querySelector('textarea'), val = n => form.elements[n]?.value;
      form.querySelector('[data-close]').onclick = () => close();
      const past = form.querySelector('[data-past]'); if (past) past.onclick = () => { input.value = sample.past.join('\n'); past.remove(); input.focus(); };
      if (input) input.onkeydown = e => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && !e.isComposing) { e.preventDefault(); form.requestSubmit(); } };
      form.onsubmit = e => { e.preventDefault(); if (input && !input.value.trim()) return input.focus(); close(); send('test', { text: input?.value, choice: val('choice') }); };
    }, { width: 336, alignLeft: false, above: true, cls: 'fl-pick', label: title, onClose: () => { popup = null; } });
  }
  function click(e) {
    const b = e.target.closest('button,[data-key]'); if (!b || busy || !active()) return;
    const d = b.dataset, act = d.fl;
    if (act === 'retry' || act === 'close') return read();
    if (act === 'back') return go(run ? id : '');
    if (!data) return;
    if (d.pic) { const l = [...b.parentNode.querySelectorAll('[data-pic]')]; return A.css('chat').then(() => active() && lightbox(l.map(y => ({ url: y.dataset.pic, name: y.dataset.name })), l.indexOf(b))); }
    if (d.open) return go(d.open);
    if (d.run) return go(id, d.run);
    if (d.v) return changeView(d.v);
    if (d.box) {
      const box = data.picture.rows.flat().find(x => x.id === d.box), ids = [box.id, ...(box.holds || [])];
      const match = linesOf(data).find(l => [l.id, ...l.holds || []].some(n => ids.includes(n)));
      return changeView('sentences', match?.id || data.starts[0]?.id);
    }
    if (act === 'apps') { expanded = !expanded; return paint(data); }
    if (act === 'tried') { tries = !tries; return paint(data); }
    if (d.key) return pick(b);
    if (act === 'more') return more(b);
    if (act === 'fix') return fix(b);
    // The first tap can complete and replace a switch before the second tap lands.
    if (act === 'on' && lastTap?.act === act && performance.now() - lastTap.at < 350) return;
    lastTap = { act, at: performance.now() };
    // where nobody answers is what the person asked for: the line says it, a second question does not
    if (act === 'on' && !data.flow.on && data.risks?.some(x => !quiet(x))) return caution(b);
    if (act === 'on') return send('on', { on: !data.flow.on });
    // a saved key that goes somewhere new is said before the flow that is on takes it there
    if (act === 'save' && data.flow.on && data.risks?.some(x => x.kind === 'key')) return caution(b, true);
    if (act === 'save') return send('save', { base: data.flow.version, mark: data.flow.mark });
    if (act === 'undo' || act === 'first') return send(act);
    if (act === 'test') return tryOut(b);
    if (act === 'repeat') return send('test', { text: data.tried.rows.map(x => x.text).join('\n') });
    if (act === 'again' && !run) return send('again');
    if (act === 'again' || act === 'stop') return send('runs/' + enc(run) + '/' + act);
    if (act === 'give') return send('runs/' + enc(b.closest('[data-held]').dataset.held) + '/give');
    if (act === 'answer') {
      const box = b.closest('[data-ask]'), x = data.asks[+box.dataset.ask], input = box.querySelector('textarea');
      if (input && !input.value.trim() && d.choice === 'yes') { input.focus(); return A.toast('Write a reply first', 'neg'); }
      return send('runs/' + enc(x.run) + '/answer', { choice: d.choice, text: input?.value ?? x.text, step: x.step });
    }
  }
  root.addEventListener('click', click);
  // a line that is open stays open while the panel reads the flow again
  root.addEventListener('toggle', e => { const t = e.target.dataset?.try; if (t != null) opened[e.target.open ? 'add' : 'delete'](t); }, true);
  // the engine clears its pictures now and then
  root.addEventListener('error', e => { const b = e.target.closest?.('[data-pic]'); if (b) b.outerHTML = `<i>${esc(b.dataset.lost)}</i>`; }, true);
  // the box keeps the height it had: Send must not move away from under a thumb while a line is taken out
  const hold = e => { const x = e.target; if (x.dataset?.reply && x.offsetHeight > (parseFloat(x.style.minHeight) || 0)) x.style.minHeight = x.offsetHeight + 'px'; };
  root.addEventListener('focusin', hold);
  root.addEventListener('input', e => { hold(e); if (e.target.dataset.reply) edits.set(e.target.dataset.reply, e.target.value); });
  root.addEventListener('keydown', e => {
    const b = e.target;
    if (b.matches('[data-key]') && [' ', 'Enter'].includes(e.key)) { e.preventDefault(); if (!e.repeat) b.click(); }
    if (b.matches('[role="tab"]') && ['ArrowLeft','ArrowRight','Home','End'].includes(e.key)) {
      e.preventDefault(); changeView(e.key === 'Home' ? 'sentences' : e.key === 'End' ? 'picture' : view === 'picture' ? 'sentences' : 'picture');
    }
  });
  const poll = () => read(true), timer = setInterval(poll, 5000);
  document.addEventListener('visibilitychange', poll, { signal });
  read();
  return { open: next => (next === id && !run && data ? read() : go(next)), list: () => go(''), refresh: () => read(), leave() { life.abort(); clearInterval(timer); dismiss(); unwatch?.(); edits.clear(); root.remove(); } };
}
