// The windows behind the rows of Code's settings (board "d-prompts"): saved prompts, tool servers, helper agents, what runs by
// itself after a change, the sites, the instructions, the memory and the secrets. A project's own page and the message box open the
// same ones, with {p}: the project. Accounts and computers are in code-accounts.js.
// One window at a time: a form or a question takes the place of the list inside it, and Esc or Cancel goes back to the list.
import { icon } from '../icons.js';
import { esc } from '../fmt.js';
import { btn, two, toggle, skLines, tryAgain } from '../ui.js';
import { brandLogo } from '../cues.js';
import { topicOf, topicSvg } from '../pictures.js';
import { listMenu, closeMenu, copy, cssReady } from './chat-ui.js';
import { C, pcName } from './code-api.js';
import { ib, sm, field, inp, area, radio, sel, col, win, mid, pickOne, modelName } from './code-ui.js';

export const HERE_ONLY = 'Only on the computer itself';
// two models with one name (one model from two accounts, or in two sizes): the words that tell them apart. The message box says the same
export const twin = (m, l) => {
  if (!m.id && l.length > 1) return 'The usual one';
  if (l.filter(x => modelName(x.name) === modelName(m.name)).length < 2) return '';
  const from = String(m.id).split('::');
  return String(m.name).split(' \u00b7 ').slice(1).join(', ') || (from.length > 1 ? from[0].replace(/-/g, ' ').replace(/^./, c => c.toUpperCase()) : '');
};
export const low = pc => pcName(pc).replace(/^This/, 'this');   // "This PC" inside a sentence
export const tile = p => `<span class="cn-tile">${p[0] === '<' ? p : icon(p)}</span>`;
export const closeB = btn('Close', { kind: 'ghost', attrs: 'data-no' }), backB = btn('Cancel', { kind: 'ghost', attrs: 'data-w="back"' });
export const go = (label, k, o = {}) => btn(label, { kind: 'dark', attrs: `data-w="${k}"`, ...o });
const slugOf = (s, n = 40) => String(s || '').toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, n);
export const nice = n => { const s = String(n || '').replace(/[-_]+/g, ' ').trim(); return s ? s[0].toUpperCase() + s.slice(1) : ''; };
// one row of a list: a picture, two lines (a press opens it when `i` is given), and what stands at its end
export const row = (pic, a, b = '', end = '', i) => `<div class="cn-r">${pic[0] === '<' ? pic : tile(pic)}${i === undefined ? two(esc(a), esc(b)) : `<button type="button" class="cs-go" data-w="open" data-i="${i}">${two(esc(a), esc(b))}</button>`}${end}</div>`;
export const more = (i, name) => ib('more', 'More for ' + name, '', `data-w="more" data-i="${i}" aria-haspopup="menu"`);

// ---------- the window ----------
export function flow(A, o = {}) {
  cssReady(A, 'code-settings');
  const from = document.activeElement, key = from?.dataset?.do, F = { open: true, cur: null };
  // this listener comes before the window's own, so Esc closes the menu, or goes back one step, and only then the window
  const esc1 = e => {
    if (e.key !== 'Escape') return; const menu = document.querySelector('.cx-menu');
    if (!menu && !F.cur?.back) return; e.preventDefault(); e.stopImmediatePropagation(); if (menu) closeMenu(); else F.cur.back();
  };
  addEventListener('keydown', esc1, true);
  win({ title: o.title, acts: closeB, width: o.width || 480, cls: 'cs-win', wire(box, end, v) { Object.assign(F, { box, end, v }); },
    onClose() { F.open = false; removeEventListener('keydown', esc1, true); o.done?.(); const b = from?.isConnected ? from : key ? document.querySelector(`[data-do="${CSS.escape(key)}"]`) : null; b?.focus?.({ preventScroll: true }); } });
  const sig = a => (!a || !F.box.contains(a) ? '' : a.dataset.w ? `[data-w="${a.dataset.w}"]${a.dataset.i === undefined ? '' : `[data-i="${a.dataset.i}"]`}` : a.matches('[data-no]') ? '[data-no]' : '');
  // view: {key, title, text, body, acts, on: {name(button, i)}, back, wire}. The same key drawn again keeps the scroll and the focus
  F.show = view => {
    const same = view.key && view.key === F.cur?.key, y = same ? F.box.querySelector('[data-scroll]')?.scrollTop || 0 : 0, was = same ? sig(document.activeElement) : '';
    F.cur = view; F.box.setAttribute('aria-label', view.title);
    F.box.innerHTML = `<h3>${esc(view.title)}</h3>${view.text ? `<p>${esc(view.text)}</p>` : ''}${view.body || ''}<div class="dialog-acts">${view.acts ?? closeB}</div>`;
    const s = F.box.querySelector('[data-scroll]'); if (s && y) s.scrollTop = y;
    view.wire?.(F.box);
    ((was && F.box.querySelector(was)) || F.box.querySelector('[autofocus]') || F.box.querySelector('.dialog-acts .btn-dark:not([disabled])') || F.box.querySelector('button'))?.focus({ preventScroll: true });
  };
  F.box.addEventListener('click', e => { const b = e.target.closest('[data-w]'); if (!b || b.disabled) return; if (b.dataset.w === 'back') F.cur.back?.(); else F.cur.on?.[b.dataset.w]?.(b, b.dataset.i === undefined ? undefined : +b.dataset.i); });
  F.ask = q => F.show({ title: q.title, text: q.text, body: q.body, acts: backB + btn(q.yes, { kind: q.danger === false ? 'dark' : 'danger', attrs: 'data-w="yes"' }), back: q.back, on: { yes: q.run } });
  return F;
}
// what this window cannot do from here, and why
export const stopped = (pc, here) => (!pc.on ? mid('laptop', 'The computer is off', `Turn on ${pcName(pc)} to see and change this`) : here && !pc.here ? mid('laptop', HERE_ONLY, `Open aqeelOS on ${pcName(pc)} to see and change this`) : '');
// a list in the window: it opens at once, says when it did not load, and is drawn again after a change.
// l: {title, text, here, load() -> data, rows(data) -> html, none: html, add: words, under(data) -> html, on}
export function lister(F, pc, l) {
  const L = { data: null, err: null }, no = stopped(pc, l.here);
  L.paint = () => {
    if (!F.open) return;
    const h = no || (L.err ? mid('warn', 'This did not load', L.err.message, tryAgain('data-w="retry"'), 'cau') : !L.data ? skLines(3) : l.rows(L.data) || l.none);
    F.show({ key: 'list', title: l.title, text: l.text, body: `<div class="cn-list cs-scroll" data-scroll>${h}</div>${L.data && !no && l.under ? l.under(L.data) : ''}`, acts: closeB + (L.data && !no && l.add ? go(l.add, 'add') : ''), on: { retry: () => L.load(), ...l.on } });
  };
  L.load = async () => { L.err = null; L.paint(); if (no) return; try { L.data = await l.load(); } catch (e) { L.err = e; } if (F.cur?.key === 'list') L.paint(); };
  L.load();
  return L;
}
const say = (A, m) => { A.toast(m, 'neg'); };
// a menu of a row in a window stands over that window
export const rowMenu = (b, items, label) => listMenu(b, items, { width: 260, label, cls: 'cn-pop', alignLeft: false });

// ---------- saved prompts ----------
const FROM = { Project: 'From the project', Claude: 'From Claude Code', Codex: 'From Codex' };
export function prompts(A, pc, { p, onPick, done } = {}) {
  const F = flow(A, { title: 'Saved prompts', done }), first = t => String(t || '').trim().split('\n')[0].slice(0, 120);
  const own = () => L.data.own, at = i => [...L.data.own, ...L.data.files][i];
  const save = (b, list, words) => A.act(b, async () => { await C.api(pc, '/extensions', { prompts: list }); L.data.own = list; L.paint(); return true; }, words);
  const L = lister(F, pc, {
    title: 'Saved prompts', text: 'Type / in a chat to use one', add: pc.here ? 'New Prompt' : '',
    async load() {
      if (pc.here) { const x = await C.api(pc, '/extensions?projectId=' + (p?.id || '')); return { own: x.prompts || [], files: (x.commandFiles || []).filter(f => f.source !== 'Saved' && (p || f.source !== 'Project')) }; }
      const id = p?.id || pc.projects?.[0]?.id; if (!id) return { own: [], files: [] };
      const l = (await C.api(pc, '/prompts?projectId=' + id)).prompts || []; return { own: l.filter(f => f.source === 'Saved'), files: l.filter(f => f.source !== 'Saved' && (p || f.source !== 'Project')) };
    },
    rows: d => d.own.map((x, i) => row('chat', '/' + x.name, x.description || first(x.text), more(i, x.name), i)).join('')
      + d.files.map((x, i) => row('chat', '/' + x.name, x.description || first(x.text), `<span class="cn-v">${esc(FROM[x.source] || x.source)}</span>${more(d.own.length + i, x.name)}`, d.own.length + i)).join(''),
    none: mid('chat', 'No saved prompts yet', 'Save a request you write often, and use it with / in any chat'),
    on: {
      add: () => edit(null), open: (b, i) => (onPick ? pick(i) : i < own().length && pc.here ? edit(i) : look(i)),
      more: (b, i) => { const x = at(i), mine = i < own().length, no = { disabled: !pc.here, sub: pc.here ? '' : HERE_ONLY };
        rowMenu(b, [...(onPick ? [{ label: 'Use It', icon: 'chat', run: () => pick(i) }] : []), { label: 'See the Words', icon: 'doc', run: () => look(i) }, { label: 'Copy the Words', icon: 'copy', run: () => copy(A, x.text || '', 'Copied') },
          ...(mine ? [{ label: 'Edit', icon: 'pen', ...no, run: () => edit(i) }, '-', { label: 'Delete', icon: 'trash', danger: true, ...no, run: () => F.ask({ title: `Delete /${x.name}?`, text: 'It goes away in every project', yes: 'Delete the Prompt', back: L.paint, run: q => save(q, own().filter((_, k) => k !== i), 'Prompt deleted') }) }] : [])], '/' + x.name); },
    },
  });
  const pick = i => { const x = at(i); F.end(); onPick(x); };
  const look = i => { const x = at(i); F.show({ title: '/' + x.name, text: x.description || '', body: `<pre class="cs-pre">${esc(x.text || '')}</pre>`, acts: btn('Back', { kind: 'ghost', attrs: 'data-w="back"' }) + go('Copy the Words', 'copy'), back: L.paint, on: { copy: () => copy(A, x.text || '', 'Copied') } }); };
  const edit = i => {
    const was = i == null ? null : own()[i];
    F.show({ title: was ? 'Edit /' + was.name : 'New prompt', text: 'Type / and its name in a chat to use it', back: L.paint, acts: backB + go('Save the Prompt', 'save'),
      body: col(field('Name', inp('name', { value: was?.name, ph: 'review', max: 40, focus: true })) + field('What it is for', inp('about', { value: was?.description, ph: 'Read my changes and say what is wrong', max: 120 })) + field('The prompt', area('text', { value: was?.text, rows: 7 }), 'Write $ARGUMENTS where your own words go')),
      on: { save: b => {
        const name = slugOf(F.v('name')), text = F.v('text').trim(); if (!/^[a-z]/.test(name)) return say(A, 'Give it a name that starts with a letter'); if (!text) return say(A, 'Write the prompt first');
        if (own().some((x, k) => x.name === name && k !== i)) return say(A, `There is a prompt named /${name} already`);
        const x = { name, text, description: F.v('about').trim() }; return save(b, was ? own().map((o, k) => (k === i ? x : o)) : [...own(), x], was ? 'Prompt saved' : `Saved. Type /${name} in a chat to use it.`);
      } } });
  };
}

// ---------- tool servers: extra tools Code can use. One service can have more accounts, each with its own keys ----------
const KEEP = v => /^•+ saved$/.test(String(v || ''));   // a saved key comes back as this, and sent back it stays as it is
const CATALOG = [
  ['GitHub', 'Repositories, issues and pull requests', 'npx', '-y @modelcontextprotocol/server-github', ['GITHUB_PERSONAL_ACCESS_TOKEN']],
  ['Notion', 'Pages and databases', 'npx', '-y @notionhq/notion-mcp-server', ['NOTION_TOKEN']],
  ['Figma', 'Reads designs', 'npx', '-y figma-developer-mcp --stdio', ['FIGMA_API_KEY']],
  ['Slack', 'Reads and writes messages', 'npx', '-y @modelcontextprotocol/server-slack', ['SLACK_BOT_TOKEN', 'SLACK_TEAM_ID']],
  ['Google Drive', 'Finds and reads files', 'npx', '-y @modelcontextprotocol/server-gdrive', []],
  ['Postgres', 'Reads a database', 'npx', '-y @modelcontextprotocol/server-postgres postgresql://user:password@localhost/db', []],
  ['Brave Search', 'Searches the web', 'npx', '-y @modelcontextprotocol/server-brave-search', ['BRAVE_API_KEY']],
  ['Playwright', 'Clicks through a site and tests it', 'npx', '-y @playwright/mcp', []],
  ['A server on the web', 'One with its own address, such as Higgsfield', 'npx', '-y mcp-remote https://example.com/mcp --header Authorization:${AUTH_HEADER}', ['AUTH_HEADER'], { AUTH_HEADER: 'Bearer ' }],
];
export const toolPicture = (name, about = '') => brandLogo(name, 32, false) || tile(topicSvg(topicOf(name, about, 'shapes')));
// what went wrong in one line; the row's menu shows all of it
const why = e => { const t = String(e || '').split(/\n|(?<=[.!?])\s/)[0].replace(/[.\s]+$/, ''); return t ? t[0].toLowerCase() + t.slice(1, 120) : 'it gave no reason'; };
const words = args => (args || []).map(a => (/\s/.test(a) ? `"${a}"` : a)).join(' ');
const split = s => (String(s || '').match(/"[^"]*"|\S+/g) || []).map(a => a.replace(/^"(.*)"$/, '$1'));
export function toolServers(A, pc, { p, done } = {}) {
  const F = flow(A, { title: 'Tool servers', done, width: 520 }); let health = {}, only = p && Array.isArray(p.settings?.tools) ? [...p.settings.tools] : null;
  const list = () => L.data, on = m => m.enabled !== false, used = m => (p ? on(m) && (!only || only.includes(m.name)) : on(m));
  const save = (b, l, say2) => A.act(b, async () => { await C.api(pc, '/settings', { mcpServers: l.map(m => ({ ...m, permission: m.permission || 'ask' })) }); L.data = (await C.api(pc, '/settings')).mcpServers || []; return true; }, say2);
  const state = m => { const h = health[m.name]; return !on(m) ? 'Off' : h === 'now' ? 'Trying it now' : !h ? 'Not tried yet' : h.ok ? `Works, ${h.tools.length} ${h.tools.length === 1 ? 'tool' : 'tools'}` : 'Does not work: ' + why(h.error); };
  const L = lister(F, pc, {
    title: 'Tool servers', here: true, add: 'Add a Tool Server',
    text: p ? `Turn one off here and only ${p.name} stops using it` : 'Extra tools Code can use in every project',
    async load() { const s = await C.api(pc, '/settings'); C.api(pc, '/mcp/health').then(h => { health = { ...h.health, ...health }; if (F.cur?.key === 'list') L.paint(); }).catch(() => {}); return s.mcpServers || []; },
    rows: l => l.map((m, i) => row(toolPicture(m.service || m.name), (m.service || nice(m.name)) + (m.account ? ', ' + m.account : ''), state(m), toggle(used(m), `data-w="sw" data-i="${i}"${p && !on(m) ? ' disabled title="Off in the settings of Code"' : ''}`, 'Use ' + (m.service || m.name)) + more(i, m.service || m.name), i)).join(''),
    none: mid('sparkle', 'No tool servers yet', 'Connect one, and Code can use its tools in a chat'),
    under: () => `<div class="cn-list">${row('download', 'Add a bundle', 'A file with skills, tool servers and prompts', sm('Choose a File', { attrs: 'data-w="bundle"' }))}</div>`,
    on: {
      add: () => catalog(), open: (b, i) => edit(list()[i], i), bundle: b => addBundle(A, pc, b).then(x => x && L.load()),
      async sw(b, i) {
        const m = list()[i], now = !used(m), say2 = `${m.service || m.name} is ${now ? 'on' : 'off'}${p ? ' in ' + p.name : ''}`;
        if (p) { const all = list().filter(on).map(x => x.name), next = now ? [...(only || all), m.name] : (only || all).filter(n => n !== m.name), v = all.every(n => next.includes(n)) ? null : next;
          if (await A.act(b, async () => { await C.api(pc, '/project/update', { projectId: p.id, settings: { ...(p.settings || {}), tools: v } }); only = v; p.settings = { ...(p.settings || {}), tools: v }; C.refresh(); return true; }, say2)) L.paint(); return; }
        if (await save(b, list().map((x, k) => (k === i ? { ...x, enabled: now } : x)), say2)) L.paint();
      },
      more: (b, i) => { const m = list()[i], nm = m.service || nice(m.name);
        rowMenu(b, [...(typeof health[m.name] === 'object' && !health[m.name].ok ? [{ label: 'See What Went Wrong', icon: 'warn', run: () => F.show({ title: `${nm} does not work`, text: 'This is what it said', body: `<pre class="cs-pre">${esc(health[m.name].error || 'It gave no reason')}</pre>`, back: L.paint, acts: btn('Back', { kind: 'ghost', attrs: 'data-w="back"' }) + go('Try It Again', 'again'), on: { again: () => { L.paint(); test(m); } } }) }] : []), { label: 'Try It', icon: 'pulse', sub: on(m) ? '' : 'Turn it on first', disabled: !on(m), run: () => test(m) }, { label: 'Edit', icon: 'pen', run: () => edit(m, i) }, { label: 'Add Another Account', icon: 'plus', run: () => edit({ service: m.service || nice(m.name), command: m.command, args: m.args, env: Object.fromEntries(Object.keys(m.env || {}).map(k => [k, ''])) }) }, '-', { head: 'When Code uses it' },
          ...[['ask', 'Ask me first'], ['allow', 'Always allow']].map(([v, label]) => ({ label, on: (m.permission || 'ask') === v, run: async () => { if (await save(null, list().map((x, k) => (k === i ? { ...x, permission: v } : x)), v === 'ask' ? `Code asks before it uses ${nm}` : `Code uses ${nm} without asking`)) L.paint(); } })), '-',
          { label: 'Remove', icon: 'trash', danger: true, run: () => F.ask({ title: `Remove ${nm}?`, text: 'Code can no longer use it in any project. Its saved keys go away too.', yes: 'Remove It', back: L.paint, run: async q => { if (await save(q, list().filter((_, k) => k !== i), `${nm} is removed`)) L.paint(); } }) }], nm); },
    },
  });
  async function test(m) {
    health[m.name] = 'now'; L.paint();
    try { health[m.name] = await C.api(pc, '/mcp/test', { name: m.name }); } catch (e) { health[m.name] = { ok: false, error: e.message, tools: [] }; }
    if (F.cur?.key === 'list') L.paint(); const h = health[m.name]; if (F.open) A.toast(h.ok ? `${m.service || m.name} works, with ${h.tools.length} ${h.tools.length === 1 ? 'tool' : 'tools'}` : `${m.service || m.name} does not work: ${why(h.error)}`, h.ok ? '' : 'neg');
  }
  const catalog = () => F.show({ title: 'Add a tool server', text: 'It runs on ' + low(pc) + ' and starts when Code needs it', back: L.paint, acts: btn('Back', { kind: 'ghost', attrs: 'data-w="back"' }),
    body: `<div class="cn-list cs-scroll" data-scroll>${CATALOG.map(([n, about], i) => row(n[0] === 'A' && n[1] === ' ' ? tile('globe') : toolPicture(n, about), n, about, sm('Add', { attrs: `data-w="use" data-i="${i}"` }))).join('')}${row('code', 'Another tool server', 'One you start with a command', sm('Add', { attrs: 'data-w="own"' }))}</div>`,
    on: { use: (b, i) => { const [n, , command, args, env, start = {}] = CATALOG[i]; edit({ service: n.startsWith('A server') ? '' : n, command, args: split(args), env: Object.fromEntries(env.map(k => [k, start[k] || ''])) }); }, own: () => edit({ service: '', command: '', args: [], env: {} }) } });
  const keyRow = (k = '', v = '') => `<div class="cs-key"><input class="input" data-k value="${esc(k)}" placeholder="API_KEY" aria-label="Name of the key" autocomplete="off" spellcheck="false">${KEEP(v) ? '<input class="input" type="password" data-v data-kept placeholder="Saved, type to change it" aria-label="Value" autocomplete="new-password">' : `<input class="input" type="password" data-v value="${esc(v)}" placeholder="Paste it here" aria-label="Value" autocomplete="new-password">`}${ib('x', 'Remove this key', '', 'data-w="nokey"')}</div>`;
  // i: its place in the list, or nothing for a new one
  function edit(m, i) {
    const env = Object.entries(m.env || {});
    F.show({ title: i === undefined ? (m.service ? 'Add ' + m.service : 'Add a tool server') : m.service || nice(m.name), text: 'Its keys stay on ' + low(pc) + ' and are never shown again', back: i === undefined && !m.name ? (list().length || m.service ? catalog : L.paint) : L.paint, acts: backB + go(i === undefined ? 'Add It' : 'Save', 'save'),
      body: `<div class="cs-scroll" data-scroll>${col(field('Service', inp('service', { value: m.service || (i === undefined ? '' : nice(m.name)), ph: 'Higgsfield', max: 40, focus: !m.service })) + field('Account', inp('account', { value: m.account, ph: 'Client A', max: 40, focus: !!m.service }), 'Only when you connect it more than once')
        + `<div class="field"><span>Keys</span><div class="cs-keys" data-keys>${env.map(([k, v]) => keyRow(k, v)).join('')}</div>${sm('Add a Key', { icon: 'plus', attrs: 'data-w="key"', cls: 'cs-start' })}</div>`
        + field('The command that starts it', inp('command', { value: m.command, ph: 'npx' })) + field('What comes after the command', inp('args', { value: words(m.args), ph: '-y @higgsfield/mcp' })))}</div>`,
      on: {
        key: () => { const k = F.box.querySelector('[data-keys]'); k.insertAdjacentHTML('beforeend', keyRow()); k.lastElementChild.querySelector('input').focus(); }, nokey: b => b.closest('.cs-key').remove(),
        async save(b) {
          const service = F.v('service').trim(), account = F.v('account').trim(), command = F.v('command').trim(); if (!service) return say(A, 'Give the service a name'); if (!command) return say(A, 'Write the command that starts it');
          const base = slugOf(service, 20) || 'tool', name = i !== undefined && service === (m.service || nice(m.name)) && account === (m.account || '') ? m.name : account ? base + '-' + slugOf(account, 20) : base;
          if (list().some((x, k) => x.name === name && k !== i)) return say(A, account ? `${service} has an account named ${account} already` : `${service} is connected already. Give this one an account name.`);
          const keys = {}; for (const r of F.box.querySelectorAll('.cs-key')) { const k = r.querySelector('[data-k]').value.trim(), f = r.querySelector('[data-v]'); if (k) keys[k] = !f.value && 'kept' in f.dataset ? (m.env || {})[k] ?? '' : f.value.trim(); }
          const x = { ...m, name, service, account, command, args: split(F.v('args')), env: keys, enabled: i === undefined ? true : on(m), ...(i !== undefined && m.name !== name ? { was: m.name } : {}) };
          if (await save(b, i === undefined ? [...list(), x] : list().map((o, k) => (k === i ? x : o)))) { L.paint(); test(x); }
        },
      } });
  }
}
// a bundle: skills, tool servers and prompts in one file; a file with one skill (SKILL.md) works too
export function addBundle(A, pc, b) {
  return new Promise(done => {
    const f = Object.assign(document.createElement('input'), { type: 'file', accept: '.json,.md,application/json,text/markdown', hidden: true }); document.body.append(f);
    f.addEventListener('cancel', () => { f.remove(); done(null); });
    f.onchange = async () => {
      const file = f.files[0]; f.remove(); if (!file) return done(null);
      done(await A.act(b, async () => {
        const text = await file.text(); let bundle;
        if (/\.md$/i.test(file.name)) { const name = /^name:\s*["']?(.+?)["']?\s*$/m.exec(text.slice(0, 2000))?.[1] || file.name.replace(/\.md$/i, ''); bundle = { skills: [{ name: slugOf(name) || 'skill', content: text }] }; }
        else { try { bundle = JSON.parse(text); } catch (e) { throw Error('This file is not a bundle. Choose a .json bundle or a SKILL.md file.'); } }
        const { added = [] } = await C.api(pc, '/bundle', { bundle }); A.toast(added.length ? 'Added ' + added.join(', ') : 'Everything in this file is here already'); return { added };
      }) || null);
    };
    f.click();
  });
}

// ---------- helper agents: Code can hand a part of the work to one ----------
const MODEL = [['', 'The same as the chat'], ['opus', 'Opus'], ['sonnet', 'Sonnet'], ['haiku', 'Haiku']];
export function helperAgents(A, pc, { done } = {}) {
  const F = flow(A, { title: 'Helper agents', done });
  const save = (b, l, words2) => A.act(b, async () => { await C.api(pc, '/settings', { agents: l }); L.data = l; L.paint(); return true; }, words2);
  const L = lister(F, pc, {
    title: 'Helper agents', here: true, text: 'Code can hand a part of the work to one of them', add: 'New Helper',
    load: async () => (await C.api(pc, '/settings')).agents || [],
    rows: l => l.map((a, i) => row(tile(topicSvg(topicOf(a.name, a.description, 'users'))), nice(a.name), a.description, more(i, nice(a.name)), i)).join(''),
    none: mid('users', 'No helpers yet', 'Make one with a job of its own, such as a reviewer or a copy editor'),
    on: { add: () => edit(), open: (b, i) => edit(i), more: (b, i) => { const a = L.data[i]; rowMenu(b, [{ label: 'Edit', icon: 'pen', run: () => edit(i) }, '-', { label: 'Delete', icon: 'trash', danger: true, run: () => F.ask({ title: `Delete ${nice(a.name)}?`, text: 'Code does its part of the work by itself again', yes: 'Delete the Helper', back: L.paint, run: q => save(q, L.data.filter((_, k) => k !== i), 'Helper deleted') }) }], nice(a.name)); } },
  });
  const edit = i => {
    const a = i === undefined ? {} : L.data[i]; let model = a.model || '';
    F.show({ title: i === undefined ? 'New helper' : nice(a.name), back: L.paint, acts: backB + go('Save the Helper', 'save'),
      body: `<div class="cs-scroll" data-scroll>${col(field('Name', inp('name', { value: nice(a.name), ph: 'Reviewer', max: 40, focus: true })) + field('When Code should ask it', inp('about', { value: a.description, ph: 'After every change, to look for mistakes', max: 300 })) + field('What it should do', area('text', { value: a.instructions, rows: 6, ph: 'Read the changes and say what is wrong, with the file and the line' })) + `<div class="field"><span>Model</span>${sel('model', MODEL.find(m => m[0] === model)?.[1] || model)}<small class="cn-h">Counts when Claude does the work</small></div>`)}</div>`,
      wire: box => { const b = box.querySelector('[data-sel]'); b.onclick = () => pickOne(b, MODEL.map(([value, label]) => ({ value, label })), model, v => { model = v; }, { cls: 'cn-pop' }); },
      on: { save: b => {
        const name = slugOf(F.v('name')), description = F.v('about').trim(); if (!name) return say(A, 'Give the helper a name'); if (!description) return say(A, 'Say when Code should ask it');
        if (L.data.some((x, k) => x.name === name && k !== i)) return say(A, `There is a helper named ${nice(name)} already`);
        const x = { name, description, instructions: F.v('text').trim(), model }; return save(b, i === undefined ? [...L.data, x] : L.data.map((o, k) => (k === i ? x : o)), 'Helper saved');
      } } });
  };
}

// ---------- a command that runs by itself: after a change, before the work starts, or when it is done ----------
const EVENTS = [['files-changed', 'After files change', 'The names of the changed files are in CBA_FILES'], ['run-finished', 'After each answer', 'CBA_STATUS says how it ended'], ['run-start', 'Before Code starts', 'When the command fails, Code does not start']];
const eventWords = h => EVENTS.find(x => x[0] === h.event)?.[1] || h.event;
// what a known command does, in words; any other command is shown as it is
export const hookWords = c => (/prettier|\bblack\b|gofmt|rustfmt|\bformat\b/.test(c) ? 'Run the formatter' : /eslint|\blint\b|\bruff\b/.test(c) ? 'Check the code' : /\btest\b|vitest|jest|pytest/.test(c) ? 'Run the tests' : /\bbuild\b|\btsc\b/.test(c) ? 'Build the project' : String(c || '').slice(0, 60));
export function hooks(A, pc, { done } = {}) {
  const F = flow(A, { title: 'Do something after each change', done, width: 520 });
  const save = (b, l, words2) => A.act(b, async () => { await C.api(pc, '/extensions', { hooks: l }); L.data = l; L.paint(); return true; }, words2);
  const L = lister(F, pc, {
    title: 'Do something after each change', here: true, text: `A command that runs by itself on ${low(pc)}, in every project`, add: 'New Rule',
    load: async () => (await C.api(pc, '/extensions?projectId=')).hooks || [],
    rows: l => l.map((h, i) => row('bolt', hookWords(h.command), hookWords(h.command) === h.command ? eventWords(h) : `${eventWords(h)}: ${h.command}`, toggle(h.enabled !== false, `data-w="sw" data-i="${i}"`, hookWords(h.command)) + more(i, hookWords(h.command)), i)).join(''),
    none: mid('bolt', 'No rules yet', 'For example, tidy the code after every change'),
    on: { add: () => edit(), open: (b, i) => edit(i), sw: (b, i) => { const now = L.data[i].enabled === false; save(b, L.data.map((h, k) => (k === i ? { ...h, enabled: now } : h)), now ? 'The rule is on' : 'The rule is off'); },
      more: (b, i) => rowMenu(b, [{ label: 'Edit', icon: 'pen', run: () => edit(i) }, { label: 'Copy the Command', icon: 'copy', run: () => copy(A, L.data[i].command, 'Copied') }, '-', { label: 'Delete', icon: 'trash', danger: true, run: () => F.ask({ title: 'Delete this rule?', text: 'The command no longer runs by itself', yes: 'Delete the Rule', back: L.paint, run: q => save(q, L.data.filter((_, k) => k !== i), 'Rule deleted') }) }], 'Rule') },
  });
  const edit = (i, draft) => {
    const h = draft || (i === undefined ? { event: 'files-changed', command: '', enabled: true } : L.data[i]);
    F.show({ title: i === undefined ? 'New rule' : 'Edit the rule', back: L.paint, acts: backB + go('Save the Rule', 'save'),
      body: col(`<div class="field" role="radiogroup" aria-label="When"><span>When</span>${EVENTS.map(([v, l, sub]) => radio('event', v, l, sub, v === h.event)).join('')}</div>` + field('The command', inp('command', { value: h.command, ph: 'npx prettier --write .', max: 1000, focus: true }), 'It runs in the folder of the project')),
      on: { save: b => {
        const x = { ...h, event: F.v('event'), command: F.v('command').trim() }; if (!x.command) return say(A, 'Write the command first');
        const l = i === undefined ? [...L.data, x] : L.data.map((o, k) => (k === i ? x : o)); if (x.command === L.data[i]?.command) return save(b, l, 'Rule saved');
        // a new command runs without anybody watching, so it is shown once more before it is kept
        F.ask({ title: 'Run this command by itself?', text: `${eventWords(x)}, in every project on ${low(pc)}, without asking you. Keep it only when you trust it.`, body: `<pre class="cs-pre">${esc(x.command)}</pre>`, yes: 'Save the Rule', danger: false, back: () => edit(i, x), run: q => save(q, l, 'Rule saved') });
      } } });
  };
}

// ---------- the sites Code may open in its browser ----------
export function sites(A, pc, { done } = {}) {
  const F = flow(A, { title: 'Sites it may open', done });
  // `only` is there when the computer's Code can keep to the list; without it every site is open and the list does nothing
  const can = g => typeof g.only === 'boolean', set = (b, x, w) => A.act(b, async () => { L.data = (await C.api(pc, '/browser/guard', x)).guard || { ...L.data, ...x }; L.paint(); return true; }, w);
  const L = lister(F, pc, {
    title: 'Sites it may open', text: 'It always asks before a site uses the camera, the microphone or a file',
    load: async () => { const g = (await C.api(pc, '/browser/status')).guard || {}; return { ...g, sites: g.sites || [] }; },
    rows: g => (can(g) ? `<div role="radiogroup" aria-label="Which sites">${[[false, 'Any site', 'Code opens what it needs'], [true, 'Only the sites below', 'It asks you before it opens a new one']].map(([v, a, b2]) => `<button type="button" class="cn-r cs-choice" role="radio" aria-checked="${g.only === v}" data-w="only" data-i="${+v}">${tile(v ? 'lock' : 'globe')}${two(a, b2)}${g.only === v ? icon('check') : ''}</button>`).join('')}</div>` : row('globe', 'Any site', 'Code opens what it needs, in a tab of its own'))
      + (can(g) && g.only ? g.sites.map((s, i) => row('globe', s, '', ib('x', 'Remove ' + s, '', `data-w="del" data-i="${i}"`))).join('') + (g.sites.length ? '' : row('info', 'No site is on the list yet', 'Code asks you the first time it needs one')) : ''),
    none: '', under: g => (can(g) && g.only ? `<div class="cn-inv">${inp('site', { ph: 'docs.google.com' })}${btn('Allow', { attrs: 'data-w="allow"' })}</div>` : ''),
    on: {
      only: (b, i) => set(b, { only: !!i }, i ? 'Code keeps to the list' : 'Code may open any site'), del: (b, i) => set(b, { sites: L.data.sites.filter((_, k) => k !== i) }, 'Removed'),
      allow: b => { const s = F.v('site').trim().toLowerCase().replace(/^https?:\/\//, '').replace(/\/.*$/, '').replace(/^www\./, ''); if (!/^[a-z0-9.-]+\.[a-z]{2,}$/.test(s)) return say(A, 'Write a site such as docs.google.com'); return set(b, { sites: [...new Set([...L.data.sites, s])] }, s + ' is allowed'); },
    },
  });
}

// ---------- your instructions: for every project, or one project's own (its AGENTS.md, which Claude and ChatGPT both read) ----------
export function instructions(A, pc, { p, done } = {}) {
  const F = flow(A, { title: 'Your instructions', done, width: 640 }), title = p ? `Instructions for ${p.name}` : 'Your instructions', no = stopped(pc, !p); let file = 'AGENTS.md', was = '';
  const text = p ? 'Every chat in this project reads them first' : 'Every chat in every project reads them first';
  const open = async () => {
    F.show({ title, text, body: no || skLines(3) }); if (no) return;
    try {
      if (!p) was = (await C.api(pc, '/settings')).instructions || '';
      else for (const f of ['AGENTS.md', 'CLAUDE.md']) { const x = await C.api(pc, `/file?projectId=${p.id}&path=${f}`).catch(e => { if (e.status === 0) throw e; return null; }); if (x?.content?.trim()) { was = x.content; file = f; break; } }
    } catch (e) { return F.open && F.show({ title, text, body: mid('warn', 'They did not load', e.message, tryAgain('data-w="retry"'), 'cau'), on: { retry: open } }); }
    if (!F.open) return;
    F.show({ title, text, body: `<label class="field cs-write"><textarea class="input" name="text" rows="14" aria-label="${esc(title)}"${p ? '' : ' maxlength="8000"'} placeholder="${p ? 'What this project is, how it is built, and what Code must never change' : 'Write in plain English. Ask before you add a new package.'}" autofocus>${esc(was)}</textarea><small class="cn-h">${p ? `They are kept in the file ${file} of the project` : 'Up to 8,000 characters'}</small></label>`, acts: btn('Cancel', { kind: 'ghost', attrs: 'data-no' }) + go('Save', 'save'),
      on: { save: async b => { const v = F.v('text'); if (v !== was && !await A.act(b, async () => { await C.api(pc, ...(p ? ['/file', { projectId: p.id, path: file, content: v }] : ['/settings', { instructions: v }])); return true; }, 'Saved. The next message reads them.')) return; F.end(); } } });
  };
  open();
}

// ---------- the memory: one note on each line, written by Code while it works and by you ----------
export const notesOf = t => String(t || '').split('\n').map(l => l.replace(/^\s*[-*]\s+/, '').trim()).filter(Boolean);
export function memory(A, pc, { p, done } = {}) {
  const F = flow(A, { title: 'Memory', done, width: 520 }), scope = p ? p.id : 'global';
  const save = (b, l, w) => A.act(b, async () => { await C.api(pc, '/memory', { scope, text: l.map(x => '- ' + x).join('\n') + (l.length ? '\n' : '') }); L.data = l; L.paint(); return true; }, w);
  const L = lister(F, pc, {
    title: p ? `What Code remembers about ${p.name}` : 'What Code remembers', text: p ? 'It counts in this project only' : 'It counts in every project', add: 'Add a Note',
    load: async () => notesOf((await C.api(pc, '/memory?scope=' + scope)).text),
    rows: l => l.map((x, i) => row('note', x, '', ib('trash', 'Delete this note', '', `data-w="del" data-i="${i}"`), i)).join(''),
    none: mid('note', 'No notes yet', 'Code writes down what it should not forget, and you can add your own'),
    on: { add: () => edit(), open: (b, i) => edit(i), del: (b, i) => F.ask({ title: 'Delete this note?', text: L.data[i], yes: 'Delete the Note', back: L.paint, run: q => save(q, L.data.filter((_, k) => k !== i), 'Note deleted') }) },
  });
  const edit = i => F.show({ title: i === undefined ? 'New note' : 'Edit the note', back: L.paint, acts: backB + go('Save the Note', 'save'), body: field('The note', area('text', { value: i === undefined ? '' : L.data[i], rows: 4, ph: 'Prices are always in rupiah, without decimals', focus: true })),
    on: { save: b => { const v = F.v('text').replace(/\s*\n\s*/g, ' ').trim(); if (!v) return say(A, 'Write the note first'); return save(b, i === undefined ? [...L.data, v] : L.data.map((x, k) => (k === i ? v : x)), 'Note saved'); } } });
}

// ---------- secrets: a value goes to the computer and never comes back; only the names are listed ----------
export function secrets(A, pc, { done } = {}) {
  const F = flow(A, { title: 'Secrets', done });
  const L = lister(F, pc, {
    title: 'Secrets', here: true, text: 'Code can use them, but never shows them in a chat', add: 'Add a Secret',
    load: async () => (await C.api(pc, '/secrets')).names || [],
    rows: l => l.map((n, i) => row('key', n, 'Saved', sm('Replace', { attrs: `data-w="open" data-i="${i}"` }) + ib('trash', 'Delete ' + n, '', `data-w="del" data-i="${i}"`))).join(''),
    none: mid('key', 'No secrets yet', 'Save a key here, and ask Code to use it by its name'),
    on: { add: () => edit(), open: (b, i) => edit(L.data[i]), del: (b, i) => { const name = L.data[i]; F.ask({ title: `Delete ${name}?`, text: 'What uses it stops working. The value cannot be brought back.', yes: 'Delete the Secret', back: L.paint, run: q => put(q, name, '', `${name} is deleted`) }); } },
  });
  const put = (b, name, value, w) => A.act(b, async () => { L.data = (await C.api(pc, '/secret', { name, value })).names || L.data; L.paint(); return true; }, w);
  const edit = name => F.show({ title: name ? `Replace ${name}` : 'Add a secret', text: 'Code can use it, but never shows it in a chat', back: L.paint, acts: backB + go('Save the Secret', 'save'),
    body: col((name ? '' : field('Name', inp('name', { ph: 'MAIL_KEY', max: 60, focus: true }))) + field('Value', inp('value', { type: 'password', focus: !!name }))),
    on: { save: b => { const n = name || F.v('name').trim().toUpperCase().replace(/[^A-Z0-9]+/g, '_').replace(/^_+|_+$/g, ''); if (!/^[A-Z][A-Z0-9_]+$/.test(n)) return say(A, 'Give it a name of two letters or more'); if (!F.v('value')) return say(A, 'Paste the value first'); return put(b, n, F.v('value'), `${n} is saved on ${low(pc)}`); } } });
}
