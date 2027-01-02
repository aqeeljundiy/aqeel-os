// The accounts Code works with and the computers it runs on: the windows behind "Computers" and "Accounts Code uses" in Code's
// settings. Everything here belongs to the computer itself (its GitHub sign-in and its programs), so
// most of it can only be changed there; aqeelOS never sees a password or a key.
import { icon } from '../icons.js';
import { esc, plural, when, clock } from '../fmt.js';
import { btn, tag, skLines, tryAgain } from '../ui.js';
import { brandLogo } from '../cues.js';
import { copy } from './chat-ui.js';
import { C, store, pcName } from './code-api.js';
import { sm, field, inp, col, mid, offSince } from './code-ui.js';
import { flow, lister, row, tile, stopped, low, go, closeB } from './code-lists.js';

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
const TOOL = { git: ['Git', 'branch', 'Install it from git-scm.com, then check again'], gh: ['GitHub', 'github', 'Needed to publish to GitHub only. Install it from cli.github.com.'], node: ['Node', 'terminal', 'Install it from nodejs.org, then check again'] };
const seen = pc => 'aq3-cn-check-tools:' + pc.id;
export const lastCheck = pc => store.get(seen(pc), null);
export const checkedAt = at => (new Date(at).toDateString() === new Date().toDateString() ? 'Checked at ' + clock(at) : 'Checked ' + String(when(at)).replace(/^Yesterday/, 'yesterday'));
const version = v => /\d+\.\d+[\w.]*/.exec(v || '')?.[0] || '';
function judge(r) {
  const l = [];
  for (const t of r.tools) {
    const [name, pic, how] = TOOL[t.name], v = version(t.version);
    if (!t.path) l.push({ name, pic, sub: how, state: 'Not here', bad: !t.optional });
    else l.push({ name, pic, sub: v ? 'Version ' + v : 'Installed', state: 'Works' });
  }
  l.push({ name: 'The browser Code opens', pic: 'globe', sub: r.browser ? (/edge/i.test(r.browser) ? 'Edge' : 'Chrome') + ' on this computer' : 'Install Chrome or Edge, then check again', state: r.browser ? 'Works' : 'Not here', bad: !r.browser });
  return l;
}
export function check(A, pc, { done } = {}) {
  const F = flow(A, { title: `Check ${low(pc)}`, done, width: 560 }), no = stopped(pc, true);
  const run = async () => {
    const wait = { title: `Checking ${low(pc)}`, text: 'This takes a few seconds', body: no || skLines(4) }; F.show(no ? { title: `Check ${low(pc)}`, body: no } : wait); if (no) return;
    let r; try { r = await C.api(pc, '/diagnostics?osOnly=1'); delete r.providers; r.tools = r.tools.filter(t => Object.hasOwn(TOOL, t.name)); } catch (e) { return F.open && F.show({ title: `Check ${low(pc)}`, body: mid('warn', 'The check did not finish', e.message, tryAgain('data-w="again"'), 'cau'), on: { again: run } }); }
    const l = judge(r), bad = l.filter(x => x.bad); store.set(seen(pc), { at: Date.now(), bad: bad.map(x => x.name) }); if (!F.open) return;
    const pic = x => (['warn', 'globe', 'terminal', 'branch'].includes(x.pic) ? tile(x.pic) : brandLogo(x.pic, 32));
    F.show({ title: bad.length ? `${plural(bad.length, 'thing')} on ${low(pc)} ${bad.length === 1 ? 'needs' : 'need'} you` : `Everything on ${low(pc)} works`, text: checkedAt(Date.now()), acts: closeB + btn('Copy the Report', { kind: 'ghost', attrs: 'data-w="copy"' }) + go('Check Again', 'again'),
      body: `<div class="cs-scroll" data-scroll><div class="cn-list">${l.map(x => row(pic(x), x.name, x.sub, x.state ? tag(x.state, x.state === 'Works' ? 'pos' : x.bad ? 'neg' : '') : '')).join('')}</div>${r.errors.length ? `<h4 class="cs-h4">What went wrong in the last 7 days</h4><div class="cn-list">${r.errors.slice(0, 20).map(e => row('warn', e.text, [when(e.time), e.where].filter(Boolean).join(', '))).join('')}</div>` : '<p class="cs-ok">Nothing went wrong in the last 7 days</p>'}</div>`,
      on: { again: run, copy: () => copy(A, JSON.stringify(r, null, 2), 'Report copied') } });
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
