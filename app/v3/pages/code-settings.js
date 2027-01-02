// Code, Settings (#/code/settings, board "Settings"): what a new chat starts with, what Code knows about the person, its tools, what
// it may do on the computer, the computers, the accounts it uses and how files are shown. What belongs to one computer is kept there
// (its own Code), so a row says when it can only be changed on the computer itself or when that computer is off. What a new chat
// starts with is kept on this device, as the message box keeps its last model.
//   #/code/settings?check=1   opens with the check of the computer
//   #/code/settings/usage, /skills, /schedules   for a person who does not have those pages of aqeelOS: the part of their own computers
import { icon } from '../icons.js';
import { keyNames, esc, plural, listWords, alone } from '../fmt.js';
import { head, card, two, toggle, failBox } from '../ui.js';
import { brandLogo } from '../cues.js';
import { cssReady, listMenu } from './chat-ui.js';
import { C, store, desk, silent, pcName } from './code-api.js';
import { sm, mid, whoAv, modelLogo, modelName, twin, EFFORT, modeOf, allowAll, offSince, downloads, wireDownloads, MODES, noAppHere } from './code-ui.js';
import { osModels, osChoice, defaultModelKey, find, effortsOf } from './code-models.js';
import { actions } from './code-actions.js';
import { HERE_ONLY, low, nice, hookWords, notesOf, toolServers, helperAgents, hooks, prompts, instructions, memory, secrets, sites } from './code-lists.js';
import { github, dokploy, hostOf, check, lastCheck, checkedAt, thisPc, otherPc, placeOf } from './code-accounts.js';

const STYLE = [['default', 'Normal answers', 'What it did and what is next'], ['concise', 'Short answers', 'Only what you need to know'], ['explanatory', 'Answers that explain', 'Why it chose this way'], ['learning', 'Answers that teach', 'It leaves small parts for you to write']];
const SIZE = [12, 13, 14, 16, 18];
// what is known of each computer, kept while aqeelOS is open so the page is there at once the next time
const KNOWN = new WeakMap();
// asked only once More settings is open
const REST = ['ds', 'guard', 'ext', 'secrets', 'gh', 'prompts'];
// a folder in the person's own home without the long way to it
const short = p => { const s = String(p).replace(/^([A-Z]:\\Users|\/Users|\/home)[\\/][^\\/]+[\\/]/i, ''); return s.length > 40 ? s.split(/[\\/]/).slice(-2).join(s.includes('\\') ? '\\' : '/') : s; };
const names = l => (l.length > 3 ? l.slice(0, 2).join(', ') + ` and ${l.length - 2} more` : listWords(l));

// What Code used, its skills and its schedules stand on the pages of aqeelOS. A person without one of those pages finds the part of
// their own computers here: [the right of the page, icon, name, what it says, the section whose styles it uses, how it is made]
const OWN = {
  usage: ['system/usage', 'chart', 'What Code used', 'Answers, tokens and cost on your computers', 'system', (A, r, el) => import('./code-usage.js').then(m => m.usagePart(A, r, el))],
  skills: ['abilities/skills', 'sparkle', 'Skills of Code', 'What Code knows how to do on your computers', 'abilities', (A, r, el) => import('./code-parts.js').then(m => m.skillsPart(A, r, el))],
  schedules: ['automations/schedules', 'clock', 'Schedules of Code', 'What Code does by itself on your computers', 'automations', (A, r, el) => Promise.all([import('./code-parts.js'), import('./schedules.js')]).then(([m, s]) => m.schedulesPart(A, r, el, { day: s.dayWord }))],
};
const ownFor = A => Object.entries(OWN).filter(([, o]) => !A.can(o[0]));
async function ownPage(A, r, el, [, ic, name, say, css, make]) {
  A.crumb(name); await Promise.all([A.css(css), cssReady(A, 'code')]); if (!r.alive()) return;
  el.innerHTML = head(name, say) + `<section class="card cs-none-yet">${mid(ic, 'Nothing here yet', 'It shows when Code has something on a computer of yours that is on')}</section>`;
  const own = await make(A, r, el); if (!r.alive()) return own.leave();
  own.place(css === 'system' ? 30 : ''); return () => own.leave();
}

export async function render(A, r, el) {
  const alone1 = ownFor(A).find(([k]) => k === r.arg[0]); if (alone1) return ownPage(A, r, el, alone1[1]);
  await Promise.all([cssReady(A, 'chat'), cssReady(A, 'code'), cssReady(A, 'code-settings')]);
  if (!r.alive()) return;
  C.start(A);
  const session = A.me, cache = KNOWN.get(session) || new Map(); KNOWN.set(session, cache);
  const X = actions(A); let drawn = '', pcId = '', raf = 0, asked = /[?&]check=1/.test(location.hash);
  if (asked) history.replaceState(null, '', location.hash.replace(/\?.*$/, ''));   // so going back here does not run it again

  // ---------- what the computer says: each part by itself, so a slow one holds up nothing ----------
  const know = pc => { let k = cache.get(pc.id); if (!k) cache.set(pc.id, k = { d: {}, err: {}, at: 0 }); return k; };
  const part = async (pc, name, ask) => { const k = know(pc); try { k.d[name] = await ask(); delete k.err[name]; } catch (e) { k.err[name] = e.message || 'It did not answer'; } later(); };
  function load(pc, only) {
    if (!pc?.on) return; const k = know(pc), get = route => () => C.api(pc, route), id = pc.projects?.[0]?.id;
    const all = {
      memory: () => C.api(pc, '/memory?scope=global').then(x => notesOf(x.text).length), ds: get('/design-systems'), guard: () => C.api(pc, '/browser/status').then(x => x.guard || {}),
      ...(pc.here ? { set: get('/settings'), ext: get('/extensions?projectId='), secrets: () => C.api(pc, '/secrets').then(x => x.names || []), place: () => placeOf(pc), browser: get('/from-browser'),
        gh: () => C.api(pc, '/github/accounts').then(x => { const a = x.accounts?.find(y => y.active) || x.accounts?.[0]; if (a) part(pc, 'repos', () => C.api(pc, '/github/repos').then(y => y.repos.length)); return a?.user || ''; }) }
        : { prompts: () => (id ? C.api(pc, '/prompts?projectId=' + id).then(x => x.prompts.filter(p => p.source === 'Saved').length) : 0) }),
    };
    if (!only) k.at = Date.now();
    for (const [name, ask] of Object.entries(all)) if (only ? only.includes(name) : more() || !REST.includes(name)) part(pc, name, ask);
  }

  // ---------- the rows ----------
  const box = (title, rows2, right) => card(title, rows2, { flush: true, right });
  const row = (pic, a, b, end) => `<div class="cn-r">${pic[0] === '<' ? pic : `<span class="cn-tile">${icon(pic)}</span>`}${two(a, b)}${end || ''}</div>`;
  // why a row cannot be changed now: '' when it can. here: only the computer itself may
  // (on the computer itself its own Code can be away for a moment, after an update for example: that is not another computer)
  const stop = (pc, here) => (!pc.on ? 'The computer is off' : !here || pc.here ? '' : desk() && !C.here ? 'Code on this computer does not answer now' : HERE_ONLY);
  // from a browser such a row only says what it is: one line above the page says where the rest is changed
  const press = (label, k, no = '', name = '') => no === HERE_ONLY ? '' : sm(label, { attrs: `data-do="${k}"${name ? ` aria-label="${esc(label + ', ' + name)}"` : ''}${no ? ` disabled title="${esc(no)}"` : ''}` });
  // These two preferences belong to this window. They work even while the desktop helper connects.
  const grid = (a, b) => `<div class="cn-pg even cs-grid"><div class="cn-col">${a.join('')}</div><div class="cn-col">${b.join('')}</div></div>`, more = () => !!store.get('aq3-cn-set-more', 0);
  const local = () => {
    const ctrl = store.get('aq3-cn-sendkey', 'enter') === 'ctrl';
    return row('send', ctrl ? keyNames('Ctrl + Enter to send') : 'Enter to send', ctrl ? 'Enter for a new line' : 'Shift + Enter for a new line', press('Change', 'sendkey', '', 'send shortcut'))
      + row('text', 'File text size', esc(store.get('aq3-cn-text', 12)) + ' px', press('Change', 'size', '', 'file text size'));
  };
  function rows(pc) {
    const k = know(pc), { d, err } = k, wait = 'Loading', s = d.set || {}, away = stop(pc, true), off = stop(pc);
    // a second line: why it cannot be changed, the words, why it did not load, or a grey line while it loads
    const say = t => (away && away !== HERE_ONLY ? esc(away) : t);
    const sub = (name, words, no, plain) => (no === HERE_ONLY ? plain : no ? esc(no) : name in d ? esc(words()) : err[name] ? 'Did not load: ' + esc(alone(err[name])) : wait);
    const me = choice(pc), mode = store.get('aq3-cn-new-mode:' + (session.id || session.username), 'ask'), who = newAgent(), style = STYLE.find(x => x[0] === (s.outputStyle || 'default')) || STYLE[0], tools = (s.mcpServers || []).filter(m => m.enabled !== false), ext = d.ext || {}, rules = (ext.hooks || []).filter(h => h.enabled !== false), last = lastCheck(pc);
    const sw = (k2, on, no, label) => no === HERE_ONLY ? '' : toggle(on, `data-do="${k2}"${no || !d.set ? ' disabled' : ''}${no ? ` title="${esc(no)}"` : ''}`, label), here = low(pc), saved = pc.here ? (ext.prompts || []).length : d.prompts || 0;
    const g = d.guard || {}, others = C.computers.filter(c => c.id !== pc.id);
    // what most people change stands first; everything else is one press away, and stays open on this device once opened
    const chats = box('Chat defaults', row(whoAv(A, who, 32), who && A.ids[who] ? esc(A.agentName(who)) : 'Code only', 'Agent', press('Change', 'who', '', 'default agent'))
        + row(me.m ? modelLogo(me.m, 32) : 'cpu', me.m ? esc(modelName(me.m.name) + (EFFORT[me.effort] ? ', ' + EFFORT[me.effort].toLowerCase() : '')) : me.catalog.busy ? wait : !pc.on ? 'Model' : me.catalog.err ? 'Could not load models' : 'No models available', !pc.on ? 'Computer offline' : me.m || me.catalog.busy ? 'Model' : 'Refresh or switch agents.', press(me.m ? 'Change' : 'Refresh', 'model', off || (!me.m && me.catalog.busy ? wait : ''), 'the model'))
        + row(modeOf(mode).icon, modeOf(mode).label, modeOf(mode).sub, press('Change', 'mode', '', 'permissions'))
        + row('text', d.set ? style[1] : away ? 'Response style' : err.set ? 'Answers' : wait, say('Tone and length'), press('Change', 'style', away || (!d.set && 'Loading'), 'how Code writes'))
      ),
    you = box('Personalization', row('pen', 'Your instructions', say('Applies to all projects'), press('Edit', 'instructions', away, 'your instructions'))
        + row('note', 'Memory', sub('memory', () => (s.memory === false ? 'Off' : d.memory ? plural(d.memory, 'note') : 'No notes yet'), off), press('Open', 'memory', off, 'the memory') + (typeof s.memory === 'boolean' ? sw('memoryOn', s.memory, away, 'Memory') : ''))),
    computers = box('Computers', pcRow(pc, d, wait) + others.map(c => pcRow(c, know(c).d, '')).join('')
        + (pc.here ? row('forward', 'Browser access', sub('browser', () => (d.browser.on ? 'Start work here from another device' : 'Start work on this computer only')), toggle(!!d.browser?.on, `data-do="browser"${d.browser ? '' : ' disabled'}`, `Use ${here} from a browser`)) : '')
        + row('pulse', !last ? `Check ${esc(here)}` : last.bad.length ? `${plural(last.bad.length, 'thing')} on ${esc(here)} ${last.bad.length === 1 ? 'needs' : 'need'} you` : `Everything on ${esc(here)} works`, away === HERE_ONLY ? 'Check required programs' : away || (last ? esc((last.bad.length ? names(last.bad) + ', c' : 'C') + checkedAt(last.at).slice(1)) : 'Check required programs'), press(last ? 'Recheck' : 'Check', 'check', away)), sm('Add computer', { attrs: 'data-do="add"' }));
    const left = [
      box('Tools', row('sparkle', 'Tool servers', sub('set', () => (tools.length ? names([...new Set(tools.map(m => m.service || nice(m.name)))]) : 'None yet'), away, 'Connected tools'), press('Open', 'tools', away, 'tool servers'))
        + row('users', 'Helper agents', sub('set', () => ((s.agents || []).length ? `${s.agents.length}, ${names(s.agents.map(a => nice(a.name)))}` : 'None yet'), away, 'Specialists for specific tasks'), press('Open', 'helpers', away, 'helper agents'))
        + row('bolt', 'After-change rules', sub('ext', () => (rules.length ? `${plural(rules.length, 'rule')}, ${hookWords(rules[0].command).replace(/^[A-Z](?=[a-z])/, c => c.toLowerCase())}` : 'No rules yet'), away, 'Run a command after each change'), press('Open', 'hooks', away, 'the rules'))
        + row('chat', 'Saved prompts', sub(pc.here ? 'ext' : 'prompts', () => (saved ? `${plural(saved, 'prompt')}, type / to use one` : 'Type / in a chat'), off), press('Open', 'prompts', off, 'saved prompts'))
        + row('layers', 'Design systems', sub('ds', () => { const l = (d.ds?.designSystems || []).map(x => x.name); return l.length ? `${l.length}, ${names(l)}` : 'None yet'; }, off), press('Open', 'ds', off, 'design systems'))),
      box('Keyboard and files', local() + row('code', 'Open files in VS Code', say(`The editor on ${esc(here)}`), press('Open', 'editor', away, 'VS Code'))),
      ownFor(A).length ? box('More of Code', ownFor(A).map(([k, o]) => row(o[1], o[2], o[3], sm('Open', { href: A.href('code', 'settings', k), attrs: `aria-label="Open ${esc(o[2])}"` }))).join('')) : '',
    ];
    const right = [
      box(`Permissions on ${esc(here)}`, row('globe', 'Search the web', say('Show sources'), sw('web', s.webAccess !== false && !!d.set, away, 'Search the web'))
        + row('lock', 'Site access', sub('guard', () => (g.only ? (g.sites?.length ? `${plural(g.sites.length, 'site')}, it asks for a new one` : 'It asks for each new site') : 'Ask before camera or file access'), off), press('Change', 'sites', off, 'the sites'))
        + row('pick', 'Use other apps', say('Click and type in approved apps'), ((s.desktopGrants || []).length ? press('Apps', 'grants', away, 'the apps it may use') : '') + sw('apps', !!s.computerUse, away, 'Use other apps'))
        + row('bolt', 'Faster answers', say('Leaves less usage for later'), sw('fast', !!s.fastMode, away, 'Faster answers'))),
      box('Connections', row(brandLogo('github', 32), 'GitHub', sub('gh', () => (d.gh ? d.gh + ('repos' in d ? ', ' + (d.repos === 1 ? '1 repository' : d.repos + ' repositories') : '') : 'Not signed in'), away, 'Source repositories'), press(d.gh === '' ? 'Sign In' : 'Change', 'github', away, 'GitHub'))
        + row('server', 'Dokploy', sub('set', () => (s.dokploy?.url ? `${hostOf(s.dokploy.url)}, new apps go there` : 'Not connected'), away, 'App deployments'), press(d.set && !s.dokploy?.url ? 'Connect' : 'Change', 'dokploy', away, 'Dokploy'))
        + row('key', 'Secrets', sub('secrets', () => (d.secrets.length ? plural(d.secrets.length, 'saved secret') : 'None yet'), away, 'Stored on the computer'), press('Open', 'secrets', away, 'secrets'))),
    ];
    return `${away === HERE_ONLY ? `<div class="banner cs-far" data-tone="blue">${icon('laptop')}<span>What is grey here can be changed in the desktop app on ${esc(here)}.</span></div>` : ''}${grid([chats], [you, computers])}<button type="button" class="cs-more" data-do="more" aria-expanded="${more()}"><span class="two"><span>More settings</span><small>Tools, permissions, connections, keyboard and files</small></span>${icon('down', 'chev')}</button>${more() ? grid(left, right) : ''}`;
  }
  const pcRow = (c, d, wait) => row('laptop', esc(pcName(c)), c.here ? (d.place || !wait ? esc(['On', c.version && 'version ' + c.version, d.place && 'projects go to ' + short(d.set?.projectsFolder || d.place)].filter(Boolean).join(', ')) : wait) : c.on ? esc(['On', plural((c.projects || []).filter(p => !p.archived).length, 'project')].join(', ')) : esc(offSince(c)), press(c.here ? 'Change' : 'Open', 'pc:' + c.id, '', pcName(c)));
  // the model a new chat starts with: the one used last on this device, else the first that works
  const newAgent = () => { const agent = store.get('aq3-cn-new-agent:' + (session.id || session.username), ''); return A.ids[agent] ? agent : ''; };
  let pending;
  function choice(pc, refresh = false) {
    const catalog = osModels(session, pc, newAgent(), refresh), l = catalog.list;
    if (catalog.busy && pending !== catalog.busy) { pending = catalog.busy; pending.then(later); }
    const m = find(l, store.get(defaultModelKey(session, pc, newAgent()), null)) || l.find(x => x.isDefault) || l[0] || null;
    const effort = m && osChoice(l, { provider: m.provider, model: m.id }, store.get(defaultModelKey(session, pc, newAgent()), {})?.effort).effort;
    return { l, m, effort, catalog };
  }

  // ---------- drawing: only when something changed, and the focus stays where it was ----------
  const later = () => { if (!raf) raf = requestAnimationFrame(() => { raf = 0; draw(); }); };
  function draw() {
    if (!r.alive() || session !== A.me) return; const pc = desk() && !C.here && !silent() ? null : C.pc;   // in the app: first this computer's own answer
    if (pc && pc.id + pc.on + pc.here !== pcId) { pcId = pc.id + pc.on + pc.here; load(pc); }
    if (pc && asked && pc.here) { asked = false; check(A, pc, { done: later }); }
    const pairing = C.pairInfo;
    const device = pairing ? '<section class="card">' + mid('laptop', pairing.title, pairing.text, sm(pairing.action, { kind: 'dark', attrs: 'data-do="pair"' + (pairing.busy ? ' disabled' : '') })) + '</section>' : pc ? rows(pc)
      : C.state === 'fail' ? failBox('settings of Code', C.err) : C.state === 'load' || (desk() && !silent()) ? '<p class="cs-linking" role="status">Connecting to the computer…</p>'
        : `<section class="card">${mid('laptop', 'Connect a computer', ('Sign in to the desktop app to manage this computer. ' + noAppHere()).trim(), downloads())}</section>`;
    const html = head('Code settings', 'Projects can override chat defaults.') + device + (pc && !pairing ? '' : grid([box('Keyboard and files', local())], []));
    if (html === drawn) return; drawn = html;
    const was = el.contains(document.activeElement) ? document.activeElement.dataset.do : '';
    el.innerHTML = html; if (!pc && el.querySelector('[data-dl]')) wireDownloads(A, el.querySelector('[data-dl]').closest('.card'));
    if (was) el.querySelector(`[data-do="${CSS.escape(was)}"]`)?.focus({ preventScroll: true });
  }

  // ---------- the presses ----------
  const set = (pc, b, body, words) => A.act(b, async () => { await C.api(pc, '/settings', body); Object.assign(know(pc).d.set, body); return true; }, words).then(ok => { drawn = ''; draw(); return ok; });
  const keep = (k, v, words) => { store.set(k, v); A.toast(words); draw(); };
  const menu = (b, items, w = 280) => listMenu(b, items, { width: w, alignLeft: false, cls: 'cn-choice-menu' });
  const DO = {
    who: (pc, b) => menu(b, [{ head: 'Default agent' }, ...['', ...A.agents.map(a => a.id || a).filter(id => A.ids[id])].map(id => ({ label: id ? A.agentName(id) : 'Code only', lead: whoAv(A, id, 24), on: store.get('aq3-cn-new-agent:' + (session.id || session.username), '') === id, run: () => keep('aq3-cn-new-agent:' + (session.id || session.username), id || null, id ? `New chats use ${A.agentName(id)}` : 'No agent attached by default') }))]),
    model: (pc, b) => {
      const { l, m, effort } = choice(pc); if (!l.length) { choice(pc, true); draw(); return; }
      menu(b, [{ head: 'Default model' }, ...l.map(x => ({ label: modelName(x.name), sub: twin(x, l), lead: modelLogo(x, 20), on: x === m, run: () => keep(defaultModelKey(session, pc, newAgent()), { provider: x.provider, model: x.id }, `New chats use ${modelName(x.name)}`) })),
        ...(effortsOf(m).length ? ['-', { head: 'Thinking time' }, ...effortsOf(m).map(e => ({ label: e ? EFFORT[e] || e : 'It decides', on: e === effort, run: () => keep(defaultModelKey(session, pc, newAgent()), { provider: m.provider, model: m.id, effort: e }, e ? `${modelName(m.name)} thinks: ${(EFFORT[e] || e).toLowerCase()}` : `${modelName(m.name)} decides how long it thinks`) }))] : [])]);
    },
    mode: (pc, b) => menu(b, [{ head: 'Permissions' }, ...MODES.map(m => ({ label: m.label, sub: m.sub, icon: m.icon, on: m.id === store.get('aq3-cn-new-mode:' + (session.id || session.username), 'ask'), run: async () => { if (m.id === 'full' && !await allowAll(A, low(pc))) return; keep('aq3-cn-new-mode:' + (session.id || session.username), m.id, `Permissions set to ${m.label}`); } }))], 300),
    style: (pc, b) => menu(b, [{ head: 'Tone and length' }, ...STYLE.map(([v, label, sub]) => ({ label, sub, on: (know(pc).d.set?.outputStyle || 'default') === v, run: () => set(pc, null, { outputStyle: v }, `${label} from the next message on`) }))], 300),
    sendkey: (pc, b) => menu(b, [{ head: 'Send shortcut' }, ...[['enter', 'Enter', 'Shift Enter makes a new line'], ['ctrl', keyNames('Ctrl Enter'), 'Enter makes a new line']].map(([v, label, sub]) => ({ label, sub, on: store.get('aq3-cn-sendkey', 'enter') === v, run: () => keep('aq3-cn-sendkey', v, `${label} sends the message`) }))]),
    size: (pc, b) => menu(b, [{ head: 'File text size' }, ...SIZE.map(n => ({ label: String(n), sub: n === 12 ? 'Default' : '', on: store.get('aq3-cn-text', 12) === n, run: () => keep('aq3-cn-text', n, `File text set to ${n} px`) }))], 220),
    instructions: pc => instructions(A, pc, { done: () => load(pc, ['set']) }), memory: pc => memory(A, pc, { done: () => load(pc, ['memory']) }), prompts: pc => prompts(A, pc, { done: () => load(pc, ['ext', 'prompts']) }),
    memoryOn: (pc, b) => set(pc, b, { memory: !know(pc).d.set.memory }, know(pc).d.set.memory ? 'Code stops using its notes' : 'Code uses its notes again'),
    ds: async (pc, b) => { const m = await A.act(b, () => import('./code-ds.js')); m?.designSystems(A, pc, { done: () => load(pc, ['ds']) }); },
    tools: pc => toolServers(A, pc, { done: () => load(pc, ['set']) }), helpers: pc => helperAgents(A, pc, { done: () => load(pc, ['set']) }), hooks: pc => hooks(A, pc, { done: () => load(pc, ['ext']) }),
    web: (pc, b) => { const on = know(pc).d.set.webAccess === false; return set(pc, b, { webAccess: on }, on ? 'Code may search the web' : 'Code no longer searches the web'); },
    fast: (pc, b) => { const on = !know(pc).d.set.fastMode; return set(pc, b, { fastMode: on }, on ? 'Answers come faster from the next message on' : 'Answers come at the normal speed'); },
    async apps(pc, b) {
      const on = !know(pc).d.set.computerUse;
      if (on && !await A.confirm({ title: `Let Code use the apps on ${low(pc)}?`, body: 'Code can see your screen, click and type. It asks before using each app for the first time.', yes: 'Allow apps', no: 'Cancel', danger: false })) return;
      await set(pc, b, { computerUse: on }, on ? 'Code asks before it uses an app' : 'Code no longer uses other apps');
    },
    grants: (pc, b) => menu(b, [{ head: 'Apps Code may use without asking' }, ...know(pc).d.set.desktopGrants.map(g => ({ label: g, icon: 'pick', note: 'Stop', run: () => set(pc, null, { desktopGrants: know(pc).d.set.desktopGrants.filter(x => x !== g) }, `Code asks again before it uses ${g}`) }))]),
    sites: pc => sites(A, pc, { done: () => load(pc, ['guard']) }), add: () => X.addComputer(), check: pc => check(A, pc, { done: later }),
    browser: async (pc, b) => { const now = !know(pc).d.browser.on, x = await A.act(b, () => C.api(pc, '/from-browser', { on: now }), now ? `You can work on ${low(pc)} from a browser` : `Only ${low(pc)} itself starts work now`); if (x) { know(pc).d.browser = { on: now }; draw(); } },
    github: pc => github(A, pc, { done: () => load(pc, ['gh']) }), dokploy: pc => dokploy(A, pc, { done: () => load(pc, ['set']) }), secrets: pc => secrets(A, pc, { done: () => load(pc, ['secrets']) }),
    editor: (pc, b) => { const p = (pc.projects || []).find(x => !x.archived); return p ? A.act(b, () => C.api(pc, '/reveal', { projectId: p.id, target: 'editor' }), `${p.name} opens in VS Code`) : A.toast('Make a project first', 'neg'); },
  };
  // the page's element is shared by every page, so its handler is set, not added
  el.onclick = e => {
    const b = e.target.closest('[data-do]'); if (!b || b.disabled || !el.contains(b)) return; const k = b.dataset.do, pc = C.pc;
    if (k.startsWith('pc:')) { const c = C.computers.find(x => x.id === k.slice(3)); if (c) (c.here ? thisPc : otherPc)(A, c, { done: () => c.here && load(c, ['set']) }); return; }
    if (k === 'more') { store.set('aq3-cn-set-more', more() ? 0 : 1); if (pc && more()) load(pc, REST); draw(); return; }
    if (k === 'pair') return void C.pair();
    if (k === 'add') return void DO.add(); if (pc || k === 'size' || k === 'sendkey') DO[k]?.(pc, b);
  };
  const off = C.on(later); draw();
  return () => { off(); cancelAnimationFrame(raf); el.onclick = null; C.stop(); };
}
