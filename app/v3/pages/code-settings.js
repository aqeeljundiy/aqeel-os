// Code, Settings (#/code/settings, board "Settings"): what a new chat starts with, what Code knows about the person, its tools, what
// it may do on the computer, the computers, the accounts it uses and how files are shown. What belongs to one computer is kept there
// (its own Code), so a row says when it can only be changed on the computer itself or when that computer is off. What a new chat
// starts with is kept on this device, as the message box keeps its last model.
//   #/code/settings?check=1   opens with the check of the computer
//   #/code/settings/usage, /skills, /schedules   for a person who does not have those pages of aqeelOS: the part of their own computers
import { icon } from '../icons.js';
import { esc, plural, listWords, alone } from '../fmt.js';
import { head, card, two, toggle, preCard, failBox } from '../ui.js';
import { brandLogo } from '../cues.js';
import { cssReady, listMenu } from './chat-ui.js';
import { C, store, desk, silent, pcName } from './code-api.js';
import { sm, mid, whoAv, modelLogo, modelName, twin, EFFORT, modeOf, allowAll, offSince, downloads, wireDownloads, MODES, noAppHere } from './code-ui.js';
import { models, known, find, effortsOf, startEffort } from './code-models.js';
import { actions } from './code-actions.js';
import { HERE_ONLY, low, nice, hookWords, notesOf, toolServers, helperAgents, hooks, prompts, instructions, memory, secrets, sites } from './code-lists.js';
import { github, aiAccounts, aiState, dokploy, hostOf, check, lastCheck, checkedAt, thisPc, otherPc, placeOf } from './code-accounts.js';

const HEAD = { ask: 'Code asks you before it runs a command', auto: 'Code asks you before a risky command', plan: 'Code writes a plan before it changes anything', full: 'Code works without asking you' };
const MODE_SUB = { ask: 'Before it runs a command', auto: 'It asks only before a risky command', plan: 'It writes a plan and changes nothing', full: 'It never asks' };
const STYLE = [['default', 'Normal answers', 'What it did and what is next'], ['concise', 'Short answers', 'Only what you need to know'], ['explanatory', 'Answers that explain', 'Why it chose this way'], ['learning', 'Answers that teach', 'It leaves small parts for you to write']];
const SIZE = [12, 13, 14, 16, 18];
// what is known of each computer, kept while aqeelOS is open so the page is there at once the next time
const KNOWN = new Map();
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
  const X = actions(A); let drawn = '', pcId = '', raf = 0, asked = /[?&]check=1/.test(location.hash);
  if (asked) history.replaceState(null, '', location.hash.replace(/\?.*$/, ''));   // so going back here does not run it again

  // ---------- what the computer says: each part by itself, so a slow one holds up nothing ----------
  const know = pc => { let k = KNOWN.get(pc.id); if (!k) KNOWN.set(pc.id, k = { d: {}, err: {}, at: 0 }); return k; };
  const part = async (pc, name, ask) => { const k = know(pc); try { k.d[name] = await ask(); delete k.err[name]; } catch (e) { k.err[name] = e.message || 'It did not answer'; } later(); };
  function load(pc, only) {
    if (!pc?.on) return; const k = know(pc), get = route => () => C.api(pc, route), id = pc.projects?.[0]?.id;
    const all = {
      memory: () => C.api(pc, '/memory?scope=global').then(x => notesOf(x.text).length), ds: get('/design-systems'), guard: () => C.api(pc, '/browser/status').then(x => x.guard || {}),
      ...(pc.here ? { set: get('/settings'), ext: get('/extensions?projectId='), secrets: () => C.api(pc, '/secrets').then(x => x.names), ai: () => aiState(pc), place: () => placeOf(pc), browser: get('/from-browser'),
        gh: () => C.api(pc, '/github/accounts').then(x => { const a = x.accounts.find(y => y.active) || x.accounts[0]; if (a) part(pc, 'repos', () => C.api(pc, '/github/repos').then(y => y.repos.length)); return a?.user || ''; }) }
        : { prompts: () => (id ? C.api(pc, '/prompts?projectId=' + id).then(x => x.prompts.filter(p => p.source === 'Saved').length) : 0) }),
    };
    if (!only) k.at = Date.now();
    for (const [name, ask] of Object.entries(all)) if (!only || only.includes(name)) part(pc, name, ask);
  }

  // ---------- the rows ----------
  const box = (title, rows2, right) => card(title, rows2, { flush: true, right });
  const row = (pic, a, b, end) => `<div class="cn-r">${pic[0] === '<' ? pic : `<span class="cn-tile">${icon(pic)}</span>`}${two(a, b)}${end || ''}</div>`;
  // why a row cannot be changed now: '' when it can. here: only the computer itself may
  // (on the computer itself its own Code can be away for a moment, after an update for example: that is not another computer)
  const stop = (pc, here) => (!pc.on ? 'The computer is off' : !here || pc.here ? '' : desk() && !C.here ? 'Code on this computer does not answer now' : HERE_ONLY);
  // from a browser such a row only says what it is: one line above the page says where the rest is changed
  const press = (label, k, no = '', name = '') => no === HERE_ONLY ? '' : sm(label, { attrs: `data-do="${k}"${name ? ` aria-label="${esc(label + ', ' + name)}"` : ''}${no ? ` disabled title="${esc(no)}"` : ''}` });
  function rows(pc) {
    const k = know(pc), { d, err } = k, wait = 'Loading', s = d.set || {}, away = stop(pc, true), off = stop(pc);
    // a second line: why it cannot be changed, the words, why it did not load, or a grey line while it loads
    const say = t => (away && away !== HERE_ONLY ? esc(away) : t);
    const sub = (name, words, no, plain) => (no === HERE_ONLY ? plain : no ? esc(no) : name in d ? esc(words()) : err[name] ? 'Did not load: ' + esc(alone(err[name])) : wait);
    const me = choice(pc), mode = store.get('aq3-cn-new-mode', 'ask'), who = store.get('aq3-cn-new-agent', ''), style = STYLE.find(x => x[0] === (s.outputStyle || 'default')) || STYLE[0], tools = (s.mcpServers || []).filter(m => m.enabled !== false), ext = d.ext || {}, rules = (ext.hooks || []).filter(h => h.enabled !== false), last = lastCheck(pc);
    const sw = (k2, on, no, label) => no === HERE_ONLY ? '' : toggle(on, `data-do="${k2}"${no || !d.set ? ' disabled' : ''}${no ? ` title="${esc(no)}"` : ''}`, label), here = low(pc), saved = pc.here ? (ext.prompts || []).length : d.prompts || 0;
    const left = [
      box('New chats start with', row(whoAv(A, who, 32), who && A.ids[who] ? esc(A.agentName(who)) : 'Code on its own', 'Who works', press('Change', 'who', '', 'who works'))
        + row(me.m ? modelLogo(me.m, 32) : 'cpu', me.m ? esc(modelName(me.m.name) + (EFFORT[me.effort] ? ', ' + EFFORT[me.effort].toLowerCase() : '')) : pc.on && !models(pc, who).cat && !models(pc, who).err ? wait : pc.on ? 'No model is signed in' : 'The model', me.m || pc.on ? 'The model' : 'The computer is off', press('Change', 'model', me.m || pc.on ? '' : 'The computer is off', 'the model'))
        + row(modeOf(mode).icon, modeOf(mode).label, MODE_SUB[mode] || MODE_SUB.ask, press('Change', 'mode', '', 'when Code asks'))
        + row('text', d.set ? style[1] : away ? 'How long answers are' : err.set ? 'Answers' : wait, say('How Code writes to you'), press('Change', 'style', away || (!d.set && 'Loading'), 'how Code writes'))
        + row('send', store.get('aq3-cn-sendkey', 'enter') === 'ctrl' ? 'Ctrl Enter sends' : 'Enter sends', store.get('aq3-cn-sendkey', 'enter') === 'ctrl' ? 'Enter makes a new line' : 'Shift Enter makes a new line', press('Change', 'sendkey', '', 'the key that sends'))),
      box('What Code knows about you', row('pen', 'Your instructions', say('Counts in every project'), press('Edit', 'instructions', away, 'your instructions'))
        + row('note', 'Memory', sub('memory', () => (s.memory === false ? 'Off' : d.memory ? plural(d.memory, 'note') : 'No notes yet'), off), press('Open', 'memory', off, 'the memory') + (typeof s.memory === 'boolean' ? sw('memoryOn', s.memory, away, 'Memory') : ''))
        + row('chat', 'Saved prompts', sub(pc.here ? 'ext' : 'prompts', () => (saved ? `${plural(saved, 'prompt')}, type / to use one` : 'None yet, type / in a chat to use one'), off), press('Open', 'prompts', off, 'saved prompts'))
        + row('layers', 'Design systems', sub('ds', () => { const l = d.ds.designSystems.map(x => x.name); return l.length ? `${l.length}, ${names(l)}` : 'None yet'; }, off), press('Open', 'ds', off, 'design systems'))),
      box('Tools', row('sparkle', 'Tool servers', sub('set', () => (tools.length ? names([...new Set(tools.map(m => m.service || nice(m.name)))]) : 'None yet'), away, 'More tools Code may use'), press('Open', 'tools', away, 'tool servers'))
        + row('users', 'Helper agents', sub('set', () => ((s.agents || []).length ? `${s.agents.length}, ${names(s.agents.map(a => nice(a.name)))}` : 'None yet'), away, 'Each has one job, such as checking the work'), press('Open', 'helpers', away, 'helper agents'))
        + row('bolt', 'Do something after each change', sub('ext', () => (rules.length ? `${plural(rules.length, 'rule')}, ${hookWords(rules[0].command).replace(/^[A-Z](?=[a-z])/, c => c.toLowerCase())}` : 'No rules yet'), away, 'A command that runs by itself'), press('Open', 'hooks', away, 'the rules'))),
      ownFor(A).length ? box('More of Code', ownFor(A).map(([k, o]) => row(o[1], o[2], o[3], sm('Open', { href: A.href('code', 'settings', k), attrs: `aria-label="Open ${esc(o[2])}"` }))).join('')) : '',
    ];
    const g = d.guard || {}, others = C.computers.filter(c => c.id !== pc.id), ai = d.ai && ['claude', 'codex'].flatMap(p => (d.ai[p].profiles.some(a => a.ready) ? [p === 'claude' ? 'Claude' : 'ChatGPT'] : [])).concat(d.ai.gemini ? ['Gemini'] : []);
    const right = [
      box(`What Code may do on ${esc(here)}`, row('globe', 'Search the web', say('It says which pages it read'), sw('web', s.webAccess !== false && !!d.set, away, 'Search the web'))
        + row('lock', 'Sites it may open', sub('guard', () => (g.only ? (g.sites?.length ? `${plural(g.sites.length, 'site')}, it asks for a new one` : 'It asks for each new site') : 'Any site, it asks before a camera or a file'), off), press('Change', 'sites', off, 'the sites'))
        + row('pick', 'Use other apps', say('It clicks and types in the apps you allow'), ((s.desktopGrants || []).length ? press('Apps', 'grants', away, 'the apps it may use') : '') + sw('apps', !!s.computerUse, away, 'Use other apps'))
        + row('bolt', 'Faster answers', say('Costs more of your limit'), sw('fast', !!s.fastMode, away, 'Faster answers'))),
      box('Computers', pcRow(pc, d, wait) + others.map(c => pcRow(c, know(c).d, '')).join('')
        + (pc.here ? row('forward', 'Use this PC from a browser'.replace('this PC', here), sub('browser', () => (d.browser.on ? 'aqeelOS can start work here when you write from another device' : 'Only this computer can start work here')), toggle(!!d.browser?.on, `data-do="browser"${d.browser ? '' : ' disabled'}`, `Use ${here} from a browser`)) : '')
        + row('pulse', !last ? `Check ${esc(here)}` : last.bad.length ? `${plural(last.bad.length, 'thing')} on ${esc(here)} ${last.bad.length === 1 ? 'needs' : 'need'} you` : `Everything on ${esc(here)} works`, away === HERE_ONLY ? 'It checks the programs and accounts Code needs' : away || (last ? esc((last.bad.length ? names(last.bad) + ', c' : 'C') + checkedAt(last.at).slice(1)) : 'See if everything Code needs is there'), press(last ? 'Check Again' : 'Check Now', 'check', away)), sm('Add a Computer', { attrs: 'data-do="add"' })),
      box('Accounts Code uses', row(brandLogo('github', 32), 'GitHub', sub('gh', () => (d.gh ? d.gh + ('repos' in d ? ', ' + (d.repos === 1 ? '1 repository' : d.repos + ' repositories') : '') : 'Not signed in'), away, 'Where your repositories are'), press(d.gh === '' ? 'Sign In' : 'Change', 'github', away, 'GitHub'))
        + row('sparkle', 'Claude and ChatGPT', sub('ai', () => (ai.length ? names(ai) : 'Not signed in'), away, 'The accounts that do the work'), press(d.ai && !ai.length ? 'Sign In' : 'Change', 'ai', away, 'Claude and ChatGPT'))
        + row('server', 'Dokploy', sub('set', () => (s.dokploy?.url ? `${hostOf(s.dokploy.url)}, new apps go there` : 'Not connected'), away, 'Where new apps go'), press(d.set && !s.dokploy?.url ? 'Connect' : 'Change', 'dokploy', away, 'Dokploy'))
        + row('key', 'Secrets', sub('secrets', () => (d.secrets.length ? `${d.secrets.length}, Code uses them and never shows them` : 'None yet'), away, 'Code uses them and never shows them'), press('Open', 'secrets', away, 'secrets'))),
      box('Files', row('code', 'Open files in VS Code', say(`The editor on ${esc(here)}`), press('Try It', 'editor', away, 'VS Code'))
        + row('text', 'Size of the text in files', String(store.get('aq3-cn-text', 12)), press('Change', 'size', '', 'the size of the text'))),
    ];
    return `${away === HERE_ONLY ? `<div class="banner cs-far" data-tone="blue">${icon('laptop')}<span>You see ${esc(here)} from a browser. What has no button here is changed in the aqeelOS app on that computer.</span></div>` : ''}<div class="cn-pg even"><div class="cn-col">${left.join('')}</div><div class="cn-col">${right.join('')}</div></div>`;
  }
  const pcRow = (c, d, wait) => row('laptop', esc(pcName(c)), c.here ? (d.place || !wait ? esc(['On', c.version && 'version ' + c.version, d.place && 'projects go to ' + short(d.set?.projectsFolder || d.place)].filter(Boolean).join(', ')) : wait) : c.on ? esc(['On', plural((c.projects || []).filter(p => !p.archived).length, 'project')].join(', ')) : esc(offSince(c)), press(c.here ? 'Change' : 'Open', 'pc:' + c.id, '', pcName(c)));
  // the model a new chat starts with: the one used last on this device, else the first that works
  function choice(pc) {
    const l = known(pc, store.get('aq3-cn-new-agent', '')).filter(m => !m.off), last = store.get('aq3-cn-last', null), m = find(l, last) || l.find(x => x.isDefault) || l[0] || null;
    return { l, m, effort: m ? store.get(`aq3-cn-effort:${m.provider}:${m.id}`, startEffort(m)) : '' };
  }

  // ---------- drawing: only when something changed, and the focus stays where it was ----------
  const later = () => { if (!raf) raf = requestAnimationFrame(() => { raf = 0; draw(); }); };
  function draw() {
    if (!r.alive()) return; const pc = desk() && !C.here && !silent() ? null : C.pc;   // in the app: first this computer's own answer
    if (pc && pc.id + pc.on + pc.here !== pcId) { pcId = pc.id + pc.on + pc.here; load(pc); }
    if (pc && asked && pc.here) { asked = false; check(A, pc, { done: later }); }
    const mode = store.get('aq3-cn-new-mode', 'ask');
    const html = pc ? head(esc(HEAD[mode] || HEAD.ask), 'These choices count for every project, and a project can have its own') + rows(pc)
      : C.state === 'fail' ? failBox('settings of Code', C.err) : C.state === 'load' || (desk() && !silent()) ? preCard('Loading the settings')
        : `<section class="card">${mid('laptop', 'Code has no computer yet', ('Install the aqeelOS app on your computer and sign in there. Its settings then show here. ' + noAppHere()).trim(), downloads())}</section>`;
    if (html === drawn) return; drawn = html;
    const was = el.contains(document.activeElement) ? document.activeElement.dataset.do : '';
    el.innerHTML = html; if (!pc && el.querySelector('[data-dl]')) wireDownloads(A, el.querySelector('.card'));
    if (was) el.querySelector(`[data-do="${CSS.escape(was)}"]`)?.focus({ preventScroll: true });
  }

  // ---------- the presses ----------
  const set = (pc, b, body, words) => A.act(b, async () => { await C.api(pc, '/settings', body); Object.assign(know(pc).d.set, body); return true; }, words).then(ok => { drawn = ''; draw(); return ok; });
  const keep = (k, v, words) => { store.set(k, v); A.toast(words); draw(); };
  const menu = (b, items, w = 280) => listMenu(b, items, { width: w, alignLeft: false });
  const DO = {
    who: (pc, b) => menu(b, [{ head: 'Who works in a new chat' }, ...['', ...A.agents.map(a => a.id || a).filter(id => A.ids[id])].map(id => ({ label: id ? A.agentName(id) : 'Code on its own', sub: id ? '' : 'One model does everything', lead: whoAv(A, id, 24), on: store.get('aq3-cn-new-agent', '') === id, run: () => keep('aq3-cn-new-agent', id || null, id ? `New chats start with ${A.agentName(id)}` : 'New chats start with Code on its own') }))]),
    model: (pc, b) => {
      const { l, m, effort } = choice(pc); if (!l.length) return A.toast(pc.on ? 'No model is signed in on this computer. Sign in under Accounts Code uses.' : 'The computer is off', 'neg');
      menu(b, [{ head: 'The model of a new chat' }, ...l.map(x => ({ label: modelName(x.name), sub: twin(x, l), lead: modelLogo(x, 20), on: x === m, run: () => keep('aq3-cn-last', { provider: x.provider, model: x.id }, `New chats start with ${modelName(x.name)}`) })),
        ...(effortsOf(m).length ? ['-', { head: `How long ${modelName(m.name)} thinks` }, ...effortsOf(m).map(e => ({ label: e ? EFFORT[e] || e : 'It decides', on: e === effort, run: () => keep(`aq3-cn-effort:${m.provider}:${m.id}`, e, e ? `${modelName(m.name)} thinks: ${(EFFORT[e] || e).toLowerCase()}` : `${modelName(m.name)} decides how long it thinks`) }))] : [])]);
    },
    mode: (pc, b) => menu(b, [{ head: 'When Code asks' }, ...MODES.map(m => ({ label: m.label, sub: MODE_SUB[m.id], icon: m.icon, on: m.id === store.get('aq3-cn-new-mode', 'ask'), run: async () => { if (m.id === 'full' && !await allowAll(A, low(pc))) return; keep('aq3-cn-new-mode', m.id, HEAD[m.id]); } }))], 300),
    style: (pc, b) => menu(b, [{ head: 'How Code writes to you' }, ...STYLE.map(([v, label, sub]) => ({ label, sub, on: (know(pc).d.set?.outputStyle || 'default') === v, run: () => set(pc, null, { outputStyle: v }, `${label} from the next message on`) }))], 300),
    sendkey: (pc, b) => menu(b, [{ head: 'What sends a message' }, ...[['enter', 'Enter', 'Shift Enter makes a new line'], ['ctrl', 'Ctrl Enter', 'Enter makes a new line']].map(([v, label, sub]) => ({ label, sub, on: store.get('aq3-cn-sendkey', 'enter') === v, run: () => keep('aq3-cn-sendkey', v, `${label} sends the message`) }))]),
    size: (pc, b) => menu(b, [{ head: 'Size of the text in files' }, ...SIZE.map(n => ({ label: String(n), sub: n === 12 ? 'The normal size' : '', on: store.get('aq3-cn-text', 12) === n, run: () => keep('aq3-cn-text', n, `Files show their text at ${n}`) }))], 220),
    instructions: pc => instructions(A, pc, { done: () => load(pc, ['set']) }), memory: pc => memory(A, pc, { done: () => load(pc, ['memory']) }), prompts: pc => prompts(A, pc, { done: () => load(pc, ['ext', 'prompts']) }),
    memoryOn: (pc, b) => set(pc, b, { memory: !know(pc).d.set.memory }, know(pc).d.set.memory ? 'Code stops using its notes' : 'Code uses its notes again'),
    ds: async (pc, b) => { const m = await A.act(b, () => import('./code-ds.js')); m?.designSystems(A, pc, { done: () => load(pc, ['ds']) }); },
    tools: pc => toolServers(A, pc, { done: () => load(pc, ['set']) }), helpers: pc => helperAgents(A, pc, { done: () => load(pc, ['set']) }), hooks: pc => hooks(A, pc, { done: () => load(pc, ['ext']) }),
    web: (pc, b) => { const on = know(pc).d.set.webAccess === false; return set(pc, b, { webAccess: on }, on ? 'Code may search the web' : 'Code no longer searches the web'); },
    fast: (pc, b) => { const on = !know(pc).d.set.fastMode; return set(pc, b, { fastMode: on }, on ? 'Answers come faster from the next message on' : 'Answers come at the normal speed'); },
    async apps(pc, b) {
      const on = !know(pc).d.set.computerUse;
      if (on && !await A.confirm({ title: `Let Code use the apps on ${low(pc)}?`, body: 'It can then see the screen, click and type. It asks you for each app the first time.', yes: 'Let It Use Apps', no: 'Cancel', danger: false })) return;
      await set(pc, b, { computerUse: on }, on ? 'Code asks before it uses an app' : 'Code no longer uses other apps');
    },
    grants: (pc, b) => menu(b, [{ head: 'Apps Code may use without asking' }, ...know(pc).d.set.desktopGrants.map(g => ({ label: g, icon: 'pick', note: 'Stop', run: () => set(pc, null, { desktopGrants: know(pc).d.set.desktopGrants.filter(x => x !== g) }, `Code asks again before it uses ${g}`) }))]),
    sites: pc => sites(A, pc, { done: () => load(pc, ['guard']) }), add: () => X.addComputer(), check: pc => check(A, pc, { done: () => { load(pc, ['ai']); later(); } }),
    browser: async (pc, b) => { const now = !know(pc).d.browser.on, x = await A.act(b, () => C.api(pc, '/from-browser', { on: now }), now ? `You can work on ${low(pc)} from a browser` : `Only ${low(pc)} itself starts work now`); if (x) { know(pc).d.browser = { on: now }; draw(); } },
    github: pc => github(A, pc, { done: () => load(pc, ['gh']) }), ai: pc => aiAccounts(A, pc, { done: () => load(pc, ['ai']) }), dokploy: pc => dokploy(A, pc, { done: () => load(pc, ['set']) }), secrets: pc => secrets(A, pc, { done: () => load(pc, ['secrets']) }),
    editor: (pc, b) => { const p = (pc.projects || []).find(x => !x.archived); return p ? A.act(b, () => C.api(pc, '/reveal', { projectId: p.id, target: 'editor' }), `${p.name} opens in VS Code`) : A.toast('Make a project first', 'neg'); },
  };
  // the page's element is shared by every page, so its handler is set, not added
  el.onclick = e => {
    const b = e.target.closest('[data-do]'); if (!b || b.disabled || !el.contains(b)) return; const k = b.dataset.do, pc = C.pc;
    if (k.startsWith('pc:')) { const c = C.computers.find(x => x.id === k.slice(3)); if (c) (c.here ? thisPc : otherPc)(A, c, { done: () => c.here && load(c, ['set']) }); return; }
    if (k === 'add') return void DO.add(); if (pc) DO[k]?.(pc, b);
  };
  const off = C.on(later); draw();
  return () => { off(); cancelAnimationFrame(raf); el.onclick = null; C.stop(); };
}
