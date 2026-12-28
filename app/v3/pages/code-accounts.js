// The accounts Code works with and the computers it runs on: the windows behind "Computers" and "Accounts Code uses" in Code's
// settings. Everything here belongs to the computer itself (its GitHub, Claude, ChatGPT and Gemini sign-ins, its programs), so
// most of it can only be changed there; aqeelOS never sees a password or a key.
import { icon } from '../icons.js';
import { esc, plural, when, clock } from '../fmt.js';
import { btn, toggle, tag, skLines, tryAgain } from '../ui.js';
import { brandLogo } from '../cues.js';
import { copy } from './chat-ui.js';
import { C, store, pcName } from './code-api.js';
import { sm, field, inp, col, mid, offSince } from './code-ui.js';
import { models } from './code-models.js';
import { flow, lister, row, rowMenu, tile, more, stopped, low, go, backB, closeB } from './code-lists.js';

const outside = (url, words, k = 'dark') => `<a class="btn${k ? ' btn-' + k : ''}" href="${esc(url)}" target="_blank" rel="noopener noreferrer">${icon('external')}<span>${esc(words)}</span></a>`;
// ask again every few seconds while a view is open; it stops by itself when the view or the window is left
function watch(F, view, ms, ask) { const t = async () => { if (!F.open || F.cur !== view) return; if (await ask() !== true && F.open && F.cur === view) setTimeout(t, ms); }; setTimeout(t, ms); }

// ---------- GitHub ----------
export function github(A, pc, { done } = {}) {
  const F = flow(A, { title: 'GitHub', done });
  const L = lister(F, pc, {
    title: 'GitHub', here: true, text: `Code sends and gets projects with this account on ${low(pc)}`, add: 'Add an Account',
    load: async () => (await C.api(pc, '/github/accounts')).accounts || [],
    rows: l => l.map((a, i) => row(brandLogo('github', 32), a.user, a.active ? 'Used now' : 'Signed in', a.active ? icon('check', 'cs-on') : sm('Use This One', { attrs: `data-w="use" data-i="${i}"` }))).join(''),
    none: mid('user', 'Not signed in to GitHub', 'Add your account to publish, share and get projects'),
    on: {
      use: (b, i) => A.act(b, async () => { const user = L.data[i].user; await C.api(pc, '/github/account/switch', { user }); L.data = L.data.map(a => ({ ...a, active: a.user === user })); L.paint(); return true; }, `Code uses ${L.data[i].user} now`),
      async add(b) {
        const had = L.data.length, x = await A.act(b, () => C.api(pc, '/github/account/add', {})); if (!x || !F.open) return;
        const view = { title: 'Sign in to GitHub', text: 'Open the page, sign in, and type this code there', back: L.load, body: `<div class="cn-code2">${esc(x.code || '')}</div>`, acts: btn('Copy the Code', { kind: 'ghost', attrs: 'data-w="copy"' }) + outside('https://github.com/login/device', 'Open GitHub'), on: { copy: () => copy(A, x.code || '', 'Code copied') } };
        F.show(view); watch(F, view, 3000, async () => { const y = await C.api(pc, '/github/accounts').catch(() => null); if (!y || y.signingIn) return; A.toast(y.accounts.length > had ? 'GitHub is connected' : 'The sign-in did not finish. Try it again.', y.accounts.length > had ? '' : 'neg'); L.load(); return true; });
      },
    },
  });
}

// ---------- Claude, ChatGPT and Gemini: the subscriptions Code works with on this computer ----------
const AI = { claude: ['Claude', 'claude'], codex: ['ChatGPT', 'openai'], gemini: ['Gemini', 'gemini'] };
const PLAN = { max: 'Max', pro: 'Pro', plus: 'Plus', team: 'Team', free: 'Free' }, planOf = p => (p ? PLAN[String(p).toLowerCase()] || String(p) : '');
const OPENS = ['claude.ai', 'claude.com', 'platform.claude.com', 'console.anthropic.com', 'auth.anthropic.com', 'auth.openai.com', 'chatgpt.com', 'accounts.google.com'];
const nameOf = a => (a.id === 'desktop' ? 'The account of this computer' : a.label);
export async function aiState(pc) { const [claude, codex] = await Promise.all(['claude', 'codex'].map(p => C.api(pc, '/api/accounts?provider=' + p))); return { claude, codex, gemini: !!models(pc, '').cat?.ready?.includes('gemini') }; }
export function aiAccounts(A, pc, { done } = {}) {
  const F = flow(A, { title: 'Claude and ChatGPT', done, width: 520 }), all = d => ['claude', 'codex'].flatMap(p => d[p].profiles.map(a => ({ ...a, p, on: a.id === d[p].active })));
  const act = (b, body, w) => A.act(b, async () => { const x = await C.api(pc, '/api/accounts', body); L.data[body.provider] = x; L.paint(); return x; }, w);
  const L = lister(F, pc, {
    title: 'Claude and ChatGPT', here: true, text: `Your own subscriptions, signed in on ${low(pc)}`, add: 'Add an Account', load: () => aiState(pc),
    rows: d => all(d).map((a, i) => row(brandLogo(AI[a.p][1], 32), a.ready ? a.account?.email || nameOf(a) : `${AI[a.p][0]}${a.id === 'desktop' ? '' : ', ' + a.label}`,
      a.ready ? [AI[a.p][0] + (planOf(a.account?.plan) ? ' ' + planOf(a.account.plan) : ''), a.id === 'desktop' ? '' : a.label, a.on && d[a.p].profiles.length > 1 ? 'used now' : ''].filter(Boolean).join(', ') : a.installed === false ? 'Not on this computer yet' : 'Not signed in',
      !a.ready ? sm('Sign In', { attrs: `data-w="in" data-i="${i}"` }) : a.on ? more(i, a.label) : sm('Use This One', { attrs: `data-w="use" data-i="${i}"` }) + more(i, a.label))).join('')
      + row(brandLogo('gemini', 32), 'Gemini', d.gemini ? 'Signed in' : 'Not signed in', d.gemini ? icon('check', 'cs-on') : sm('Sign In', { attrs: 'data-w="gem"' })),
    under: d => { const l = ['claude', 'codex'].filter(p => d[p].profiles.length > 1); return l.length ? `<div class="cn-list">${l.map((p, i) => row('refresh', `Change the ${AI[p][0]} account by itself`, 'When one reaches its limit, Code goes on with the next', toggle(d[p].autoSwitch, `data-w="auto" data-i="${+(p === 'codex')}"`, `Change the ${AI[p][0]} account by itself`))).join('')}</div>` : ''; },
    on: {
      in: (b, i) => signIn(b, all(L.data)[i].p, all(L.data)[i].id), gem: b => signIn(b, 'gemini'),
      use: (b, i) => { const a = all(L.data)[i]; act(b, { provider: a.p, action: 'select', id: a.id }, 'New work uses this account'); },
      auto: (b, i) => { const p = i ? 'codex' : 'claude'; act(b, { provider: p, action: 'settings', autoSwitch: !L.data[p].autoSwitch }, L.data[p].autoSwitch ? 'Code stays on one account' : 'Code changes the account at the limit'); },
      more: (b, i) => { const a = all(L.data)[i]; rowMenu(b, [{ label: 'Sign In Again', icon: 'refresh', run: () => signIn(null, a.p, a.id) }], nameOf(a)); },
      add: () => F.show({ title: 'Add an account', text: 'Code can use more than one, for example yours and your team’s', back: L.paint, acts: backB + go('Go On to Sign In', 'next'),
        body: col(`<div class="field" role="radiogroup" aria-label="Which one"><span>Which one</span>${['claude', 'codex'].map((p, i) => `<button type="button" class="cn-radio" role="radio" data-radio="p" data-v="${p}" aria-checked="${!i}"><i></i><span class="two"><span>${AI[p][0]}</span></span></button>`).join('')}</div>` + field('A name for it', inp('label', { ph: 'Team', max: 60, focus: true }))),
        on: { next: async b => { const label = F.v('label').trim(), p = F.v('p'); if (!label) return A.toast('Give the account a name', 'neg'); const x = await act(b, { provider: p, action: 'create', label }); if (x) signIn(null, p, x.profiles.at(-1).id); } } }),
    },
  });
  // the program of the AI does the sign-in and says what to do; the page shows its link and its code, and passes a code back
  async function signIn(b, p, profileId) {
    const name = AI[p][0], first = await A.act(b, () => C.api(pc, '/api/login/start', { provider: p, ...(profileId ? { profileId } : {}) })); if (!first || !F.open) return;
    let s = first.session, view = null, drawn = '';
    const stop = async () => { if (s?.state === 'running') await C.api(pc, '/api/login/stop', { id: s.id }).catch(() => {}); L.load(); };
    const links = () => [...new Set(String(s.output || '').match(/https:\/\/[^\s<>\x1b"']+/g) || [])].filter(u => { try { return OPENS.includes(new URL(u).hostname); } catch (e) { return false; } });
    const paint = () => {
      const url = links()[0], code = p === 'codex' ? /\b[A-Z0-9]{4}-[A-Z0-9]{4,6}\b/.exec(String(s.output || ''))?.[0] : '', key = [s.state, url, code].join('|'); if (key === drawn) return; drawn = key;
      const v = { title: `Sign in to ${name}`, back: stop, acts: closeB };
      if (s.state === 'running') { Object.assign(v, { text: !url ? '' : code ? 'Open the page, sign in, and type this code there' : p === 'claude' ? 'Open the page and sign in. When it shows a code, paste it here.' : 'Open the page and sign in. This window goes on by itself.', body: !url ? skLines(2) : (code ? `<div class="cn-code2">${esc(code)}</div>` : '') + (p === 'claude' ? field('The code from the page', `<span class="cn-inv">${inp('code', { ph: 'Paste it here' })}${btn('Send', { attrs: 'data-w="send"' })}</span>`) : ''), acts: backB + (url ? outside(url, `Open ${name}`) : ''),
        on: { send: async q => { const value = F.v('code').trim(); if (!value) return A.toast('Paste the code first', 'neg'); if (await A.act(q, () => C.api(pc, '/api/login/input', { id: s.id, value }))) A.toast('Sent. This takes a few seconds.'); } } }); }
      else { const ok = s.state === 'complete'; Object.assign(v, { back: L.load, body: ok ? mid('check', `${name} is signed in`, `Code on ${low(pc)} can use it now`) : mid('warn', 'The sign-in did not finish', s.error || String(s.output || '').trim().split('\n').at(-1) || 'It was stopped', '', 'cau'), acts: btn('Back', { kind: ok ? 'dark' : 'ghost', attrs: 'data-w="back"' }) + (ok ? '' : go('Try Again', 'again')), on: { again: q => signIn(q, p, profileId) } }); if (ok) models(pc, '').at = 0; }
      view = v; F.show(v); if (s.state === 'running') watch(F, v, 1200, tick);
    };
    const tick = async () => { const x = await C.api(pc, '/api/login').catch(() => null); if (!x?.session || x.session.id !== s.id) return; const was = view; s = x.session; paint(); return view !== was; };
    paint();
  }
}

// ---------- Dokploy: where the projects go when they are put online with it ----------
export const hostOf = u => { try { return new URL(u).host; } catch (e) { return u || ''; } };
export function dokploy(A, pc, { done } = {}) {
  const F = flow(A, { title: 'Dokploy', done }), no = stopped(pc, true); let d = null;
  const open = async () => {
    F.show({ title: 'Dokploy', body: no || skLines(2) }); if (no) return;
    try { d = (await C.api(pc, '/settings')).dokploy || {}; } catch (e) { return F.open && F.show({ title: 'Dokploy', body: mid('warn', 'This did not load', e.message, tryAgain('data-w="retry"'), 'cau'), on: { retry: open } }); }
    if (!F.open) return;
    const put = (b, x, w) => A.act(b, async () => { await C.api(pc, '/settings', { dokploy: x }); return true; }, w).then(ok => ok && F.end()), main = { title: 'Dokploy', text: 'New apps go to this server when you publish them there',
      body: col(field('Its address', inp('url', { value: d.url, ph: 'https://dokploy.example.com', focus: !d.url })) + field('Its key', `<input class="input" type="password" name="key" placeholder="${d.key ? 'Saved, type to change it' : 'Paste it here'}" autocomplete="new-password">`, 'In Dokploy: Settings, Profile, API/CLI Keys')),
      acts: (d.url ? btn('Disconnect', { kind: 'ghost', attrs: 'data-w="off"' }) : btn('Cancel', { kind: 'ghost', attrs: 'data-no' })) + go('Save the Server', 'save'),
      on: { save: b => { const url = F.v('url').trim().replace(/\/+$/, ''), key = F.v('key').trim() || d.key; if (!/^https?:\/\/[^\s/]+/.test(url)) return A.toast('Write the address with https:// in front', 'neg'); if (!key) return A.toast('Paste the key first', 'neg'); return put(b, { url, key }, 'Dokploy is connected'); },
        off: () => F.ask({ title: 'Disconnect Dokploy?', text: 'Apps that are online stay online. Code can no longer put new ones there.', yes: 'Disconnect', back: () => F.show(main), run: b => put(b, { url: '', key: '' }, 'Dokploy is disconnected') }) } };
    F.show(main);
  };
  open();
}

// ---------- the check: does everything Code needs work on this computer ----------
const TOOL = { claude: ['Claude Code', 'claude', 'Install it from claude.com/code, then check again'], codex: ['Codex', 'openai', 'Needed for ChatGPT only. Install it from openai.com/codex.'], git: ['Git', 'branch', 'Install it from git-scm.com, then check again'], gh: ['GitHub', 'github', 'Needed to publish to GitHub only. Install it from cli.github.com.'], node: ['Node', 'terminal', 'Install it from nodejs.org, then check again'] };
const seen = pc => 'aq3-cn-check:' + pc.id;
export const lastCheck = pc => store.get(seen(pc), null);
export const checkedAt = at => (new Date(at).toDateString() === new Date().toDateString() ? 'Checked at ' + clock(at) : 'Checked ' + String(when(at)).replace(/^Yesterday/, 'yesterday'));
const version = v => /\d+\.\d+[\w.]*/.exec(v || '')?.[0] || '';
function judge(r) {
  const ai = n => r.providers.find(p => p.name.toLowerCase().includes(n)) || {}, l = [];
  for (const t of r.tools) {
    const [name, pic, how] = TOOL[t.name] || [t.name, 'terminal', ''], p = t.name === 'claude' ? ai('claude') : t.name === 'codex' ? ai('codex') : null, v = version(t.version);
    if (!t.path) l.push({ name, pic, sub: how, state: 'Not here', bad: !t.optional && !p });
    else if (p) l.push({ name, pic, sub: p.ready ? [p.account, v && 'version ' + v].filter(Boolean).join(', ') || 'Signed in' : 'Sign in to use it', state: p.ready ? 'Works' : 'Not signed in', sign: !p.ready, ready: p.ready });
    else l.push({ name, pic, sub: v ? 'Version ' + v : 'Installed', state: 'Works' });
  }
  const g = ai('gemini'); l.push({ name: 'Gemini', pic: 'gemini', sub: g.ready ? g.account || 'Signed in' : 'Needed for Gemini only', state: g.ready ? 'Works' : 'Not signed in', sign: !g.ready, ready: g.ready });
  l.push({ name: 'The browser Code opens', pic: 'globe', sub: r.browser ? (/edge/i.test(r.browser) ? 'Edge' : 'Chrome') + ' on this computer' : 'Install Chrome or Edge, then check again', state: r.browser ? 'Works' : 'Not here', bad: !r.browser });
  if (!l.some(x => x.ready)) l.unshift({ name: 'No AI is signed in', pic: 'warn', sub: 'Sign in to Claude, ChatGPT or Gemini, so Code can work', state: '', bad: true, sign: true });
  return l;
}
export function check(A, pc, { done } = {}) {
  const F = flow(A, { title: `Check ${low(pc)}`, done, width: 560 }), no = stopped(pc, true);
  const run = async () => {
    const wait = { title: `Checking ${low(pc)}`, text: 'This takes a few seconds', body: no || skLines(4) }; F.show(no ? { title: `Check ${low(pc)}`, body: no } : wait); if (no) return;
    let r; try { r = await C.api(pc, '/diagnostics'); } catch (e) { return F.open && F.show({ title: `Check ${low(pc)}`, body: mid('warn', 'The check did not finish', e.message, tryAgain('data-w="again"'), 'cau'), on: { again: run } }); }
    const l = judge(r), bad = l.filter(x => x.bad); store.set(seen(pc), { at: Date.now(), bad: bad.map(x => x.name) }); if (!F.open) return;
    const pic = x => (['warn', 'globe', 'terminal', 'branch'].includes(x.pic) ? tile(x.pic) : brandLogo(x.pic, 32));
    F.show({ title: bad.length ? `${plural(bad.length, 'thing')} on ${low(pc)} ${bad.length === 1 ? 'needs' : 'need'} you` : `Everything on ${low(pc)} works`, text: checkedAt(Date.now()), acts: closeB + btn('Copy the Report', { kind: 'ghost', attrs: 'data-w="copy"' }) + go('Check Again', 'again'),
      body: `<div class="cs-scroll" data-scroll><div class="cn-list">${l.map(x => row(pic(x), x.name, x.sub, x.sign ? sm('Sign In', { attrs: 'data-w="sign"' }) : x.state ? tag(x.state, x.state === 'Works' ? 'pos' : x.bad ? 'neg' : '') : '')).join('')}</div>${r.errors.length ? `<h4 class="cs-h4">What went wrong in the last 7 days</h4><div class="cn-list">${r.errors.slice(0, 20).map(e => row('warn', e.text, [when(e.time), e.where].filter(Boolean).join(', '))).join('')}</div>` : '<p class="cs-ok">Nothing went wrong in the last 7 days</p>'}</div>`,
      on: { again: run, copy: () => copy(A, JSON.stringify(r, null, 2), 'Report copied'), sign: () => { F.end(); aiAccounts(A, pc, { done }); } } });
  };
  run();
}

// ---------- the computers ----------
const upWords = x => ({ current: 'This is the newest version', waiting: `Version ${x.version} comes when Code is done with its work`, updated: `Version ${x.version} is in, and Code starts again in a moment`, failed: 'The update did not work. ' + (x.error || 'Try it again later.') })[x.state] || 'This copy does not update by itself';
const folderOf = path => String(path || '').replace(/[\\/][^\\/]+$/, '');
// where new projects go; a computer whose Code can keep another folder says so in its settings (projectsFolder)
export const placeOf = async pc => folderOf((await C.api(pc, '/project/place?name=x')).path);
export function thisPc(A, pc, { done } = {}) {
  const F = flow(A, { title: pcName(pc), done, width: 520 }); let up = null;
  const L = lister(F, pc, {
    title: pcName(pc), here: true, text: pc.name && pc.name !== pcName(pc) ? pc.name : '',
    load: async () => { const [s, place] = await Promise.all([C.api(pc, '/settings'), placeOf(pc)]); return { s, place }; },
    rows: ({ s, place }) => row('download', 'Version ' + (pc.version || 'not known'), up ? upWords(up) : 'Updates come by themselves', sm('Check for an Update', { attrs: 'data-w="up"' }))
      + row('folder', 'Projects go to', s.projectsFolder || place, (typeof s.projectsFolder === 'string' ? sm('Change', { attrs: 'data-w="place"' }) : '') + sm('Copy', { attrs: 'data-w="copy" data-i="0"' }))
      + row('server', 'Chats and history are kept in', s.dataFolder, sm('Copy', { attrs: 'data-w="copy" data-i="1"' })),
    none: '', on: {
      async up(b) { const x = await A.act(b, () => C.api(pc, '/api/aqeelos/update', {})); if (!x) return; up = x; L.paint(); A.toast(upWords(x), x.state === 'failed' ? 'neg' : ''); },
      copy: (b, i) => copy(A, i ? L.data.s.dataFolder : L.data.s.projectsFolder || L.data.place, 'Path copied'),
      async place(b) { const x = await A.act(b, () => C.api(pc, '/folder/pick', {})); if (!x?.path) return; if (await A.act(b, () => C.api(pc, '/settings', { projectsFolder: x.path }), 'New projects go there')) L.load(); },
    },
  });
}
export function otherPc(A, pc, { done } = {}) {
  const F = flow(A, { title: pcName(pc), done }), n = (pc.projects || []).filter(p => !p.archived).length;
  const main = { title: pcName(pc), text: pc.on ? 'On' : offSince(pc), acts: closeB + go('Show Its Projects', 'go'), body: `<div class="cn-list">${row('folder', plural(n, 'project'), pc.on ? 'You can work in them from here' : 'You can read them, and what you write waits until it is on')}${pc.version ? row('download', 'Version ' + pc.version, 'Updates come by themselves') : ''}${row('settings', 'Its settings', 'See and change them here while it is on', sm('Show', { attrs: 'data-w="set"' }))}${row('trash', 'Take it off the list', 'For a computer you no longer use', sm('Take It Off', { attrs: 'data-w="off"' }))}</div>`,
    on: { go: () => { F.end(); C.choose(pc.id); A.go(A.href('code', 'build')); }, set: () => { F.end(); C.choose(pc.id); },
      off: () => F.ask({ title: `Take ${pcName(pc)} off the list?`, text: 'aqeelOS forgets it and no longer shows its chats. Its projects stay on that computer, and it comes back when you sign in there again.', yes: 'Take It Off', back: () => F.show(main), run: b => A.act(b, async () => { await A.ui('/code/unpair', { body: { id: pc.id } }); await C.refresh(true); return true; }, `${pcName(pc)} is off the list`).then(ok => ok && F.end()) }) } };
  F.show(main);
}
