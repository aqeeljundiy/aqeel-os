// Code (boards "Code Build", "Code Browser", "Code Live", "Code All Apps", "Code Phone"): three in-page tabs.
// Build (#/code): the aqeelOS Code app from this computer, shown in a frame; its projects and chats in a list beside it.
// In a plain browser Code is locked: it opens only in the aqeelOS app, with the downloads; on a phone the link goes to
// the person's computer. Live (#/code/live): the apps published from Code, each with its address, who can open it, Take
// offline and Delete. All apps (#/code/apps, admins): every app in one table, Count visits, connect Live to the server,
// team folders and the old Code sign-ins. "Open in Code" from a chat is #/code/code/<id>.
// 23 Dec 2026, board "Agents": the heading stands above the tabs on every tab, and an app that could not start comes first with its
// reason and Open the Log.
// Data (old front end code-ui.js): the app at http://127.0.0.1:4321 by messages (hello, state, pong, paired, error;
// we send hello, open, newChat, newProject, menu, viewing, prefill, pair, ping), POST /ui/code/pair, /ui/code/handoff,
// /ui/code/download/<os>?check=1, /ui/apps (+ /visibility, /online, /remove, /check, /connect, /visits),
// /ui/team-folders, /ui/accounts/old-code (+ /import, DELETE /<provider>/<id>).
import { icon } from '../icons.js';
import { esc, words, wordsLow, n0, when, dm, clock, listWords, plural, alone } from '../fmt.js';
import { head, card, tag, btn, icbtn, empty, skLines, skHead, failBox, avatar, table, two } from '../ui.js';
import { brandLogo } from '../cues.js';
import { needCard } from './needs.js';
import { codeSays } from '../fresh.js';
import { BRAND, OWN_APP } from '../brand.js';

// an install's own build of the app runs Code on a port of its own, so both can be open on one computer (code/desktop/build.mjs)
const APP = 'http://127.0.0.1:' + (globalThis.aqDesktop?.port === 4331 ? 4331 : 4321);
const ST = { live: ['Live', 'pos'], building: ['Publishing', 'blue'], failed: ['Could not start', 'neg'], offline: ['Offline', 'grey'] };
const VIS = { public: ['Public, anyone', 'globe'], unlisted: ['Anyone with the link', 'link'], private: ['Only the team', 'lock'] };
const stTag = a => { const [l, t] = ST[a.status] || [a.status, 'grey']; return tag(l, t); };
const host = u => String(u || '').replace(/^https?:\/\//, '').replace(/\/$/, '');
const isPhone = () => /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent) || (navigator.maxTouchPoints > 1 && /Macintosh/.test(navigator.userAgent)) || matchMedia('(hover:none) and (pointer:coarse)').matches;
const isMac = () => /Mac/i.test(navigator.platform || navigator.userAgent);
// a date for people: today 09:12, yesterday 18:40, 19 Dec
const pubAt = t => { const w = String(when(t)); return w === clock(t) ? 'today ' + clock(t) : /^yesterday/i.test(w) ? 'yesterday ' + clock(t) : dm(t); };
// the page's heading, then the tabs: the title is this tab's own, so it stands above them
const top = (tabs, title, sub, say, how) => head(title, sub, how) + (say ? `<p class="cd-explain">${say}</p>` : '') + tabs;
const failedFirst = l => [...l.filter(a => a.status === 'failed'), ...l.filter(a => a.status !== 'failed')];
const whyNot = a => alone(a.error || 'It stopped while starting');
// how many apps are in each state, as a sentence: "Two are live, one is publishing and one is offline."
const inState = (apps, not) => { const n = k => apps.filter(a => a.status === k).length, l = [['live', 'live'], ['building', 'publishing'], ['offline', 'offline']].filter(x => x[0] !== not && n(x[0])).map(([k, w]) => `${wordsLow(n(k))} ${n(k) === 1 ? 'is' : 'are'} ${w}`); return l.length ? listWords(l).replace(/^./, c => c.toUpperCase()) : ''; };
export function liveTitle(apps) {
  const n = apps.length, nf = apps.filter(a => a.status === 'failed').length, nl = apps.filter(a => a.status === 'live').length, nb = apps.filter(a => a.status === 'building').length;
  if (!n) return ['No app is on Live yet', ''];
  if (n === 1) return [nf ? 'Your app could not start' : `1 app, and it is ${(ST[apps[0].status]?.[0] || apps[0].status).toLowerCase()}`, ''];
  if (nf) return [nf === n ? `None of the ${wordsLow(n)} apps could start` : `${words(nf)} of ${wordsLow(n)} apps could not start`, inState(apps)];
  return [`${nl ? `${words(nl)} of ${wordsLow(n)} apps ${nl === 1 ? 'is' : 'are'}` : `None of the ${wordsLow(n)} apps is`} live`, nl === n ? '' : inState(apps, 'live')];
}
// what Code on this computer is doing now, from its own list of projects and chats
export function buildTitle(projects) {
  const on = projects.filter(p => (p.chats || []).some(c => c.busy)), n = on.reduce((k, p) => k + p.chats.filter(c => c.busy).length, 0);
  if (n) return `${words(n)} ${n === 1 ? 'chat is' : 'chats are'} working in ${on.length === 1 ? on[0].name : wordsLow(on.length) + ' projects'}`;
  return projects.length ? `Code has ${wordsLow(projects.length)} ${projects.length === 1 ? 'project' : 'projects'} on this computer` : 'Code has no project on this computer yet';
}
const seen = () => { try { return localStorage.getItem('aq-code-seen') === '1'; } catch { return false; } };

export async function render(A, r, el) {
  await A.css('code');
  const tab = r.arg[0] === 'live' ? 'live' : r.arg[0] === 'apps' && A.isAdmin() ? 'apps' : 'build';
  const tabs = `<nav class="seg seg-nav md-tabs cd-tabs" aria-label="Code">${[['build', 'Build', A.href('code')], ['live', 'Live', A.href('code', 'live')], ...(A.isAdmin() ? [['apps', 'All apps', A.href('code', 'apps')]] : [])].map(([id, l, h]) => `<a href="${h}"${id === tab ? ' aria-current="page"' : ''}>${l}</a>`).join('')}</nav>`;
  // Build, Live and All apps are sibling tabs, so all three keep the same bar (audit round 3: Build had the menu while Live
  // and All apps had a back arrow, because a crumb part makes the frame draw Back). The tab row names the open tab.
  A.crumb();
  const P = { A, r, el, tabs };
  if (tab === 'live') return live(P);
  if (tab === 'apps') return allApps(P);
  return build(P, r.arg[0] === 'code' && /^[\w-]{10,40}$/.test(r.arg[1] || '') ? r.arg[1] : '');
}

// ------------------------------------------------------------------ Build
async function build({ A, r, el, tabs }, handoff) {
  A.bar('');
  const desk = !!window.aqDesktop, phone = isPhone();
  if (!desk) {
    // a browser cannot open the folders on this computer: the lock, with the downloads (on a phone, the link instead)
    const mineBox = `<div class="stack" id="cdMine">${card('Your live apps', skLines(3), { flush: false })}</div>`;
    el.innerHTML = phone ? top(tabs, 'Code runs on a computer', '', 'Code opens your project folders and runs commands, so it needs aqeelOS Code on a computer. Send yourself the link and open it there.')
      + `<div class="stack"><button class="btn btn-dark cd-send" type="button" data-act="cd-send">${icon('up')}<span>Send the Link to My Computer</span></button>${mineBox}</div><p class="cd-foot">Apps open from here. Publishing and code changes happen on the computer.</p>`
      // one tab set at every width (audit round 2): Build, Live, All apps under the heading; the two cards side by side, one height
      : top(tabs, 'Code opens in the aqeelOS app', 'A browser cannot open the folders on your computer', '', 'This is a browser, and a browser cannot open the folders on your computer. Install the app once, then open Code from it. Your projects and chats are the same there.') + `<div class="cd-pair">${lockCard()}${mineBox}</div>`;
    wireDownloads(A, el);
    el.querySelector('[data-act="cd-send"]')?.addEventListener('click', () => sendLink(A));
    // the apps this person published; one that could not start is first, with its reason and its log
    const mini = a => (a.status === 'failed' ? `<div class="cd-mini-r cd-mini-f"><span class="two"><span>${esc(a.name)}</span><small>${esc(whyNot(a))}</small></span>${stTag(a)}${btn('Open the Log', { cls: 'btn-sm', attrs: `data-log="${esc(a.id)}"` })}</div>`
      : `<a class="cd-mini-r" href="${esc(a.url)}" target="_blank" rel="noopener"><span>${esc(a.name)}</span>${stTag(a)}</a>`);
    const showMine = async () => {
      const d = await A.ui('/apps'); if (!r.alive()) return; const box = el.querySelector('#cdMine'), mine = failedFirst((d.apps || []).filter(a => a.mine || !d.admin));
      box.innerHTML = card('Your live apps', mine.length ? `<div class="cd-mini">${mine.map(mini).join('')}</div>` : empty('Nothing is published yet', 'Ask Code to publish a project, and its app shows here', 'website'), { flush: true, right: `<a class="txtbtn" href="${A.href('code', 'live')}">See Live</a>` });
      box.onclick = e => appActions(A, e, d, () => showMine().catch(() => {}));
    };
    try { await showMine();
    } catch (e) { const box = el.querySelector('#cdMine'); if (box) box.innerHTML = failBox('your live apps', e); }
    return;
  }
  // in the aqeelOS app: Code from this computer in a frame, its projects and chats beside it
  let st = { projects: [], project: '', chat: '' }, state = 'wait', q = '', filter = 'All', open = {}, asked = 0, timer = 0, beat = 0, old = [];
  el.innerHTML = top(tabs, 'Code on this computer') + `<div class="cd-build"><aside class="cd-side" id="cdSide"></aside><section class="cd-main"><div class="cd-state" id="cdState"></div><iframe class="cd-frame" title="aqeelOS Code" allow="local-network-access; clipboard-read; clipboard-write; microphone" hidden></iframe></section></div>`;
  const f = el.querySelector('iframe'), post = m => f.contentWindow?.postMessage(m, APP);
  const say = () => {
    const box = el.querySelector('#cdState'); if (!box) return;
    box.hidden = state === 'on'; f.hidden = state !== 'on';
    if (state === 'wait') box.innerHTML = `<div class="cd-wait"><span class="wring" aria-hidden="true"></span><span>Looking for aqeelOS Code on this computer</span></div>`;
    if (state === 'lock') box.innerHTML = seen() ? card('Code is not running', `<ol class="cd-steps"><li><i class="num">1</i><span>${isMac() ? 'It starts by itself when you log in to your Mac. If it does not, run the installer again; it keeps your projects.' : 'Open aqeelOS Code from the Start menu'}</span></li><li><i class="num">2</i><span>Sign in as ${esc(A.me?.name || 'yourself')} if it asks</span></li><li><i class="num">3</i><span>Come back here. This page finds it by itself.</span></li></ol><p class="cd-perm" hidden></p>`, { right: btn('Look Again', { act: 'cd-again', cls: 'btn-sm' }) })
      : card('Install aqeelOS Code once', `<p class="cd-why">Code needs the app on this computer to open its folders and run commands</p><div class="cd-dl">${dls()}</div><p class="cd-or">There is no app for Linux yet</p><p class="cd-perm" hidden></p>`);
    if (state === 'lock') perm();
  };
  const perm = async () => { let s = ''; for (const n of ['local-network-access', 'loopback-network']) { try { s = (await navigator.permissions.query({ name: n })).state; break; } catch { /* not this name */ } }
    const b = el.querySelector('.cd-perm'); if (!b) return;
    if (s === 'denied') { b.hidden = false; b.textContent = 'This browser blocks aqeelOS from reaching apps on this computer. Open the site settings left of the address bar, allow Local network access, then reload.'; }
    else if (s === 'prompt') { b.hidden = false; b.textContent = 'When the app runs, the browser asks whether aqeelOS may reach apps on this computer. Choose Allow.'; } };
  const side = () => {
    const box = el.querySelector('#cdSide'); if (!box) return;
    el.querySelector('.head h2').textContent = state === 'on' ? buildTitle(st.projects || []) : 'Code on this computer';
    if (state !== 'on') { box.innerHTML = state === 'lock' ? '<p class="cd-hint">Your projects show here once Code runs on this computer</p>' : skLines(5); return; }
    const t = q.toLowerCase(), all = st.projects || [];
    const chats = p => (p.chats || []).filter(c => (!t || (c.title + ' ' + p.name).toLowerCase().includes(t)) && (filter !== 'Active' || c.busy) && (filter !== 'Unread' || c.unread)).sort((a, b) => (b.updated || 0) - (a.updated || 0));
    const cnt = k => all.reduce((s, p) => s + (p.chats || []).filter(c => k === 'All' || (k === 'Active' ? c.busy : c.unread)).length, 0);
    box.innerHTML = `<div class="cd-side-top"><button class="txtbtn" type="button" data-act="cd-new">${icon('plus')}<span>New Chat</span></button></div>
      <label class="search cd-q">${icon('search')}<input type="search" id="cdQ" placeholder="Find a chat" aria-label="Find a chat" value="${esc(q)}" autocomplete="off"></label>
      <div class="cd-flt" role="tablist">${['All', 'Active', 'Unread'].map(k => `<button type="button" role="tab" data-f="${k}" aria-selected="${filter === k}">${k} <span class="num">${cnt(k)}</span></button>`).join('')}</div>
      <div class="cd-tree">${all.map(p => { const o = open[p.id] ?? p.id === st.project, cs = chats(p); if (t && !cs.length && !p.name.toLowerCase().includes(t)) return '';
        return `<button class="cd-p" type="button" data-proj="${esc(p.id)}" aria-expanded="${o}">${icon(o ? 'down' : 'right', 'cd-chev')}${icon('folder')}<span>${esc(p.name)}</span><small class="num">${cs.length || ''}</small></button>
          ${o ? cs.map(c => `<button class="cd-c" type="button" data-p="${esc(p.id)}" data-c="${esc(c.id)}"${c.id === st.chat ? ' aria-current="true"' : ''}><span>${esc(String(c.title || '').trim() || 'New chat')}</span>${c.busy ? '<span class="wring" aria-label="Working"></span>' : c.unread ? `<span class="cd-unread num">${c.unread === true ? 1 : c.unread}</span>` : ''}</button>`).join('') || '<p class="cd-hint cd-in">No chats yet</p>' : ''}`; }).join('') || empty('No projects yet', 'Make a project, or open a folder on this computer', 'folder', '', btn('New Project', { act: 'cd-newproj', cls: 'btn-sm' }))}</div>
      <div class="cd-side-foot"><button class="txtbtn" type="button" data-act="cd-newproj">${icon('plus')}<span>New Project</span></button>${old.length ? `<button class="txtbtn" type="button" data-act="cd-old">${icon('key')}<span>Old Code sign-ins</span><small class="num">${old.length}</small></button>` : ''}</div>`;
    box.querySelector('#cdQ').addEventListener('input', e => { q = e.target.value; const pos = e.target.selectionStart; side(); const n = el.querySelector('#cdQ'); n.focus(); n.setSelectionRange(pos, pos); });
  };
  const lock = () => { if (!r.alive()) return; codeSays(null); state = 'lock'; say(); side(); clearTimeout(timer); timer = setTimeout(start, 6000); };
  const start = () => { if (!r.alive()) return; state = 'wait'; say(); side(); f.src = APP + '/?embed=aqeelos'; clearTimeout(timer); timer = setTimeout(() => { if (state !== 'on') lock(); }, 9000); };
  f.addEventListener('load', () => { post({ aq: 'hello' }); });
  const onMsg = async e => {
    if (e.origin !== APP || !e.data?.cba) return; const m = e.data;
    if (m.type === 'pong') { asked = 0; codeSays(m); return; }
    if (m.type === 'openModels') { A.go(A.href('models')); return; }
    if (m.type === 'hello') {
      try { localStorage.setItem('aq-code-seen', '1'); } catch { /* private window */ }
      clearTimeout(timer); state = 'on'; asked = 0; codeSays({}); st = { projects: m.projects || [], project: m.project, chat: m.chat }; say(); side();
      post({ aq: 'theme', dark: false }); post({ aq: 'viewing', id: 'default' });
      // gone after two unanswered pings, counted and not timed: a hidden window's timers run once a minute, and by the clock Code was
      // loaded again and again there, with the words that waited in its box
      clearInterval(beat); beat = setInterval(() => { if (state === 'on' && asked >= 2) { clearInterval(beat); start(); } else { asked++; post({ aq: 'ping' }); } }, 10000);
      if (handoff) { const id = handoff; handoff = ''; history.replaceState(null, '', A.href('code')); A.ui('/code/handoff', { q: { id } }).then(h => post({ aq: 'prefill', prompt: h.text, agent: h.agent })).catch(er => A.toast(er.message, 'neg')); }
      if (!m.paired) { try { const x = await A.ui('/code/pair', { body: { name: isMac() ? 'Mac' : /Win/i.test(navigator.platform) ? 'Windows PC' : 'Computer' } }); post({ aq: 'pair', token: x.token, base: location.origin }); } catch (er) { A.toast('Pairing did not work: ' + er.message, 'neg'); } }
      return;
    }
    if (m.type === 'state') { st = { projects: m.projects || [], project: m.project, chat: m.chat }; side(); return; }
    if (m.type === 'paired') { A.toast(m.ok ? 'This computer is paired with aqeelOS' : 'Pairing did not work: ' + (m.error || 'no reason given') + '. Start again on the app.', m.ok ? '' : 'neg'); return; }
    if (m.type === 'error') A.toast(m.error, 'neg');
  };
  addEventListener('message', onMsg);
  el.addEventListener('click', e => {
    if (e.target.closest('[data-act="cd-new"]')) return post({ aq: 'newChat', project: st.project });
    if (e.target.closest('[data-act="cd-newproj"]')) return post({ aq: 'newProject' });
    if (e.target.closest('[data-act="cd-again"]')) return start();
    if (e.target.closest('[data-act="cd-old"]')) return oldSignins(A, () => A.ui('/accounts/old-code').then(x => { old = x.signins || []; side(); }));
    const fl = e.target.closest('[data-f]'); if (fl) { filter = fl.dataset.f; side(); return; }
    const p = e.target.closest('[data-proj]'); if (p) { const id = p.dataset.proj, was = open[id] ?? id === st.project; open[id] = !was; if (!was && id !== st.project) post({ aq: 'open', project: id }); side(); return; }
    const c = e.target.closest('[data-c]'); if (c) { st.project = c.dataset.p; st.chat = c.dataset.c; post({ aq: 'open', project: c.dataset.p, chat: c.dataset.c }); side(); }
  });
  wireDownloads(A, el);
  if (A.isAdmin()) A.ui('/accounts/old-code').then(x => { old = x.signins || []; side(); }).catch(() => {});
  start();
  return () => { codeSays(null); clearTimeout(timer); clearInterval(beat); removeEventListener('message', onMsg); };
}
const LINK = OWN_APP ? BRAND.app.id : 'aqeelos';
const dls = () => `${dl('windows', !isMac())}${dl('mac', isMac())}`;
const dl = (os, main) => `<a class="btn${main ? ' btn-dark' : ''}" href="/ui/code/download/${os}" data-dl="${os}" download><span>Download for ${os === 'mac' ? 'Mac' : 'Windows'}</span></a>`;
const lockCard = () => `<section class="card cd-lock">${empty('Install aqeelOS Code on this computer', 'It signs in with your aqeelOS account and finds this page by itself', 'lock', '', `<div class="cd-dl">${dls()}</div><p class="cd-or">There is no app for Linux yet. Already installed? <a class="lnk" href="${LINK}://code">Open the aqeelOS app</a> and sign in.</p>`)}</section>`;
// a download is checked first, so a missing build says so instead of a broken file
function wireDownloads(A, el) {
  el.addEventListener('click', async e => {
    const a = e.target.closest('a[data-dl]'); if (!a || a.dataset.ok) return; e.preventDefault();
    const x = await A.act(null, () => A.ui('/code/download/' + a.dataset.dl, { q: { check: 1 } }));
    if (x === undefined) return;
    if (x.ok) { a.dataset.ok = '1'; a.click(); delete a.dataset.ok; } else A.toast('The aqeelOS app for ' + (a.dataset.dl === 'mac' ? 'Mac' : 'Windows') + ' is not ready yet. Ask an admin.', 'neg');
  });
}
async function sendLink(A) {
  const url = location.origin + location.pathname + '#/code';
  if (navigator.share) { try { await navigator.share({ title: 'aqeelOS Code', text: 'Open this on your computer to install aqeelOS Code', url }); return; } catch (e) { if (e?.name === 'AbortError') return; } }
  try { await navigator.clipboard.writeText(url); A.toast('Link copied. Open it on your computer.'); } catch { A.toast('The browser did not allow copying. The address is ' + url, 'neg'); }
}

// ------------------------------------------------------------------ Live
async function live({ A, r, el, tabs }) {
  let q = '', d = null, tick = 0, n = 0;
  A.bar('');
  el.innerHTML = skHead() + tabs + `<div class="grid2"><div class="card">${skLines(5)}</div><div class="card">${skLines(5)}</div></div>`;
  let teams = null;
  const load = async () => {
    try { [d, teams] = await Promise.all([A.ui('/apps'), A.ui('/team-folders').catch(() => null)]); }
    catch (e) { if (r.alive()) el.innerHTML = top(tabs, 'Apps on Live', 'Code publishes apps from your projects, each at its own address') + failBox('the apps', e); return false; }
    return r.alive();
  };
  if (!(await load())) return;
  const appCard = (a, i) => {
    const v = VIS[a.visibility] || VIS.unlisted, by = a.mine ? (A.me?.name ? A.me.name + ' (you)' : 'You') : a.ownerName || 'Someone', t = a.updated || a.created;
    return `<section class="card cd-app" id="app-${esc(a.id)}"><div class="cd-app-h">${icon('website')}<b>${esc(a.name)}</b>${a.status === 'building' ? '<span class="wring" aria-hidden="true"></span>' : ''}${stTag(a)}${a.canManage ? `<button class="icbtn" type="button" data-amenu="${esc(a.id)}" aria-haspopup="menu" aria-label="More for ${esc(a.name)}">${icon('more')}</button>` : ''}</div>
      ${a.status === 'building' ? '<p class="cd-why">Building the app. This takes a minute or two.</p><span class="cd-prog"><i></i></span>' : ''}
      ${a.status === 'failed' ? `<p class="cd-err">${icon('warn')}<span>${esc(whyNot(a))}</span></p>` : ''}
      <dl class="cd-kv"><div><dt>Address</dt><dd>${esc(host(a.url))}</dd></div><div><dt>${a.status === 'offline' ? 'Taken offline by' : 'Published by'}</dt><dd>${esc(by)}${t ? ', ' + esc(pubAt(t)) : ''}</dd></div>
        ${d.stats ? `<div><dt>Visits</dt><dd>${a.visits30 ? esc(n0(a.visits30)) + ' in 30 days' : 'No visits in 30 days'}</dd></div>` : ''}${a.repo ? `<div><dt>Repository</dt><dd class="cd-lv">${brandLogo(a.repo, 16, 'link')}<span>${esc(a.repo.replace(/^https:\/\/github.com\//, ''))}</span></dd></div>` : ''}${a.db ? '<div><dt>Database</dt><dd>Yes</dd></div>' : ''}</dl>
      <div class="cd-acts">${a.status === 'failed' ? `${btn('Open the Log', { kind: i ? '' : 'dark', cls: 'btn-sm', attrs: `data-log="${esc(a.id)}"` })}${a.canManage ? btn('Start Again', { cls: 'btn-sm', attrs: `data-on="1" data-id="${esc(a.id)}"` }) : ''}` : a.status === 'offline' ? (a.canManage ? btn('Put Online', { cls: 'btn-sm', attrs: `data-on="1" data-id="${esc(a.id)}"` }) : '') : `<a class="btn btn-sm" href="${esc(a.url)}" target="_blank" rel="noopener">Open</a>`}
        ${a.canManage && a.status !== 'offline' ? `<button class="btn btn-sm" type="button" data-vis="${esc(a.id)}" aria-haspopup="menu">${icon(v[1])}<span>${esc(v[0] === 'Public, anyone' ? 'Public' : v[0])}</span>${icon('down', 'chev')}</button>` : a.canManage ? '' : `<span class="cd-vis">${icon(v[1])}<span>${esc(v[0])}</span></span>`}</div></section>`;
  };
  function draw() {
    const apps = failedFirst(d.apps || []), shown = apps.filter(a => !q || (a.name + ' ' + a.url + ' ' + (a.ownerName || '')).toLowerCase().includes(q));
    const tf = teams?.folders, [title, rest] = liveTitle(apps);
    el.innerHTML = top(tabs, esc(title), esc(rest), '',
      `Code publishes apps from your projects. Each has its own address${d.domain && !/localhost/.test(d.domain) ? ' on ' + d.domain : ''}${d.stats ? ', a lock for who can open it, and visits counted from the server’s request log' : ' and a lock for who can open it'}.`)
      + (!d.connected && d.admin ? `<div class="banner cd-live-ban" data-tone="blue">${icon('website')}<span>Live is not connected to the server yet, so nobody can publish</span><a class="btn btn-sm" href="${A.href('code', 'apps')}">Connect Live</a></div>` : '')
      + (apps.length ? `<label class="search cd-find">${icon('search')}<input type="search" id="cdFind" placeholder="Find an app" aria-label="Find an app" value="${esc(q)}" autocomplete="off"></label>` : '')
      + (shown.length ? `<div class="grid2 cd-apps">${shown.map(appCard).join('')}</div>` : `<div class="card">${q ? empty('No app matches', 'Try other words', 'search') : empty('Nothing is published yet', 'Ask Code to publish a project, and its app shows here', 'website')}</div>`)
      + (tf ? teamCard(A, tf) : '');
    const fi = el.querySelector('#cdFind');
    if (fi) fi.addEventListener('input', () => { const pos = fi.selectionStart; q = fi.value.trim().toLowerCase(); draw(); const n = el.querySelector('#cdFind'); n.focus(); n.setSelectionRange(pos, pos); });
  }
  draw();
  el.addEventListener('click', e => appActions(A, e, d, async () => { if (await load()) draw(); }));
  // apps that are publishing are checked every 8 seconds; the whole list every 32, so changes made elsewhere show
  tick = setInterval(async () => {
    if (!r.alive()) return clearInterval(tick);
    if (++n % 4 === 0) { try { const x = await A.ui('/apps'); if (r.alive() && JSON.stringify(x) !== JSON.stringify(d) && !el.contains(document.activeElement)) { d = x; draw(); } } catch { /* next time */ } return; }
    const busy = (d.apps || []).filter(a => a.status === 'building'); let changed = false;
    for (const a of busy) { try { const x = await A.ui('/apps/check', { body: { id: a.id } }); if (x.status !== a.status) { a.status = x.status; a.error = x.error; changed = true; } } catch { /* next time */ } }
    if (changed && r.alive()) draw();
  }, 8000);
  return () => clearInterval(tick);
}
const teamCard = (A, tf) => card('Team folders', tf.length ? `<div class="cd-teams">${tf.map(f => `<div class="cd-team"><span class="two"><span>${esc(f.name)}</span><small>${esc(f.ownerName || 'Someone')} shared it${f.members?.length ? '. ' + listWords(f.members.map(m => m.name + (m.role === 'pull' ? ' can pull' : ' can push'))) : '. No members yet'}. ${f.last ? 'Last push ' + String(when(f.last.at)).toLowerCase() + ' by ' + f.last.name + '.' : 'No pushes yet.'}</small></span>${f.role ? '' : tag('Not in it', 'grey')}</div>`).join('')}</div>`
  : empty('No team folders yet', 'In Code, open a project and choose Team, then Share to team', 'folder'), { flush: true, foot: '<span>Everyone works in their own copy and uses Push and Pull in Code</span>' });

// the app menu, who can open it, take offline, put online and delete: the same on Live and All apps
async function appActions(A, e, d, again) {
  const find = id => (d.apps || []).find(a => a.id === id);
  const v = e.target.closest('[data-vis]');
  if (v) { const a = find(v.dataset.vis); A.popover(v, [{ head: 'Who can open ' + a.name }, ...Object.entries(VIS).map(([k, [l, ic]]) => ({ label: l, icon: ic, on: a.visibility === k, run: async () => { if ((await A.act(null, () => A.ui('/apps/visibility', { body: { id: a.id, visibility: k } }), a.name + ': ' + l.toLowerCase().replace('public, anyone', 'public'))) !== undefined) again(); } }))], { alignLeft: true, checks: true }); return; }
  const lg = e.target.closest('[data-log]');
  if (lg) { const a = find(lg.dataset.log); A.drawer({ title: 'Why ' + esc(a.name) + ' could not start', sub: 'aqeelOS keeps the last error of each app. The full log of every start is on the server, in Dokploy.', body: `<p class="cd-err">${icon('warn')}<span>${esc(a.error || 'It stopped while starting, and the server gave no reason')}</span></p>`, foot: `<button class="btn" type="button" data-close>Close</button>${a.canManage ? `<button class="btn btn-dark" type="button" data-close data-on="1" data-id="${esc(a.id)}">Start Again</button>` : ''}` }).addEventListener('click', ev => { const s = ev.target.closest('[data-on]'); if (s) online(A, a, true, null, again); }); return; }
  const on = e.target.closest('[data-on]');
  if (on) { const a = find(on.dataset.id); return online(A, a, on.dataset.on === '1', on, again); }
  const m = e.target.closest('[data-amenu]');
  if (m) {
    const a = find(m.dataset.amenu);
    A.popover(m, [{ label: 'Open in a new tab', icon: 'external', href: a.url, blank: true, disabled: a.status === 'offline' },
      { label: 'Copy the address', icon: 'copy', run: async () => { try { await navigator.clipboard.writeText(a.url); A.toast('Address copied'); } catch { A.toast('The browser did not allow copying', 'neg'); } } }, '-',
      a.status === 'offline' ? { label: 'Put online', icon: 'play', run: () => online(A, a, true, null, again) } : { label: 'Take offline', icon: 'pause', run: () => online(A, a, false, null, again) },
      { label: 'Delete', icon: 'trash', danger: true, run: async () => {
        if (!(await A.confirm({ title: 'Delete ' + a.name + '?', body: 'Its address stops working' + (a.db ? ', its database goes' : '') + ' and its visit count goes. The project and its code stay in Code. This cannot be undone.', yes: 'Delete App', no: 'Cancel' }))) return;
        if ((await A.act(null, () => A.ui('/apps/remove', { body: { id: a.id } }), a.name + ' is deleted')) !== undefined) again();
      } }], { title: a.name });
  }
}
async function online(A, a, on, b, again) {
  if (!on && !(await A.confirm({ title: 'Take ' + a.name + ' offline?', body: 'Its address shows a closed page until you put it online again. The project and its visits stay.', yes: 'Take Offline', no: 'Cancel', danger: false }))) return;
  if ((await A.act(b, () => A.ui('/apps/online', { body: { id: a.id, on } }), on ? (a.status === 'failed' ? a.name + ' is starting again' : a.name + ' is online again') : a.name + ' is offline')) !== undefined) again();
}

// ------------------------------------------------------------------ All apps (admins)
async function allApps({ A, r, el, tabs }) {
  let d, teams, old = null, q = '', who = '', state = '';
  el.innerHTML = skHead() + tabs + `<div class="wide-l"><div class="card">${skLines(8)}</div><div class="stack"><div class="card">${skLines(3)}</div></div></div>`;
  const load = async () => {
    try { [d, teams, old] = await Promise.all([A.ui('/apps'), A.ui('/team-folders').catch(() => null), A.ui('/accounts/old-code').then(x => x.signins || []).catch(() => null)]); }
    catch (e) { if (r.alive()) el.innerHTML = top(tabs, 'Every app on Live', 'Admins see every person’s apps here') + failBox('the apps', e); return false; }
    return r.alive();
  };
  if (!(await load())) return;
  const drawBar = () => { const b = A.bar(d.stats ? '' : btn('Count Visits', { icon: 'visits', act: 'cd-visits', attrs: 'data-main' })); b.querySelector('[data-act="cd-visits"]')?.addEventListener('click', countVisits); };
  const STATES = { '': 'Every state', live: 'Live', building: 'Publishing', failed: 'Could not start', offline: 'Offline', unused: 'Unused' };
  function draw() {
    drawBar();
    const meName = A.me?.name || 'You', ownName = a => (a.mine ? meName + ' (you)' : a.ownerName || 'Someone'), ownAv = (a, sz) => (a.mine && A.personAv ? A.personAv(A.me, sz) : avatar(a.owner || a.ownerName || 'x', a.ownerName || 'Someone', sz));
    const apps = d.apps || [], owners = [...new Map(apps.map(a => [a.owner || a.ownerName, ownName(a)])).entries()];
    const rows = apps.filter(a => (!q || (a.name + ' ' + a.url).toLowerCase().includes(q)) && (!who || (a.owner || a.ownerName) === who) && (!state || (state === 'unused' ? a.unused : a.status === state)));
    const bad = apps.filter(a => a.status === 'failed'), nf = bad.length, vis = a => (a.visits30 ? n0(a.visits30) + (a.visits30 === 1 ? ' visit' : ' visits') : 'no visits');
    // what could not start is first, with its reason, its log and Start Again
    const need = needCard(bad.map((a, i) => ({ tone: 'neg', icon: 'warn', title: `${a.name} could not start`, text: whyNot(a), acts: (a.canManage ? btn('Start Again', { attrs: `data-on="1" data-id="${esc(a.id)}"` }) : '') + btn('Open the Log', { kind: i ? '' : 'dark', attrs: `data-log="${esc(a.id)}"` }) })));
    const phone = A.phone();
    // on a phone each app is one stacked row: name and address, owner and state, the menu
    const stacked = l => l.length ? `<div class="cd-rows">${l.map(a => `<div class="cd-row"><span class="two"><a class="lnk" href="${esc(a.url)}" target="_blank" rel="noopener">${esc(a.name)}</a><small>${esc(host(a.url))}</small></span><span class="cd-row-m">${ownAv(a, 20)}<span>${esc(ownName(a))}</span>${stTag(a)}</span><span class="cd-row-s">${esc((VIS[a.visibility] || VIS.unlisted)[0].replace('Public, anyone', 'Public'))}${d.stats ? ', ' + esc(vis(a)) : ''}</span><button class="icbtn cd-row-x" type="button" data-amenu="${esc(a.id)}" aria-label="More for ${esc(a.name)}">${icon('more')}</button></div>`).join('')}</div>` : empty('No app matches', 'Try other words or another filter', 'search');
    const tbl = card('Every app on Live', apps.length && phone ? stacked(rows) : apps.length ? table([{ l: 'App', sort: 'text' }, { l: 'Belongs to' }, { l: 'State' }, { l: 'Who can open' }, { l: 'Visits', end: 1, sort: 'num' }, { l: '', end: 1, w: 48 }],
      rows.map(a => ({ c: [{ h: two(`<a class="lnk" href="${esc(a.url)}" target="_blank" rel="noopener">${esc(a.name)}</a>`, esc(host(a.url))), v: a.name }, `<span class="who">${ownAv(a, 24)}<span>${esc(ownName(a))}</span></span>`,
        stTag(a), esc((VIS[a.visibility] || VIS.unlisted)[0].replace('Public, anyone', 'Public')), { h: d.stats ? (a.visits30 ? n0(a.visits30) : 'None') : '<span class="cd-muted">Not counted</span>', v: a.visits30 || 0 },
        `<button class="icbtn" type="button" data-amenu="${esc(a.id)}" aria-label="More for ${esc(a.name)}">${icon('more')}</button>`] })), { empty: empty('No app matches', 'Try other words or another filter', 'search') })
      : empty('Nothing is published yet', 'Apps people publish from Code show here', 'website'), { flush: true, foot: apps.length ? `<span>${d.stats ? 'Visits are pages opened in 30 days, counted from the server’s request log' : 'Visits are not counted yet. Count Visits turns it on.'}</span>` : '' });
    const conn = d.connected ? card('Live is connected to the server', `<p class="cd-why">Apps publish to ${esc(d.domain)}. ${apps.length ? words(apps.length) + (apps.length === 1 ? ' app is' : ' apps are') + ' on it.' : 'Nothing is on it yet.'}</p>`, { right: tag('Connected', 'pos') })
      : card('Connect Live to the server', `<p class="cd-why">Once, so anyone can publish. In Dokploy open Settings, Profile, API keys and create one, then paste it here with the server’s address.</p>
        <form class="form cd-form" id="cdConn" autocomplete="off"><label class="field" for="cdUrl"><span>Server address</span><input class="input" id="cdUrl" name="aq-dokploy-address" placeholder="https://dokploy.example.com" data-1p-ignore data-lpignore="true" value="${esc(/\./.test(d.domain || '') && !/localhost/.test(d.domain) ? 'https://dokploy.' + d.domain : '')}"></label>
        <label class="field" for="cdKey"><span>API key</span><input class="input" id="cdKey" name="aq-dokploy-key" type="password" autocomplete="new-password" data-1p-ignore data-lpignore="true"></label>
        <div><button class="btn btn-dark" type="submit">Connect</button></div></form>`);
    const oldCard = old && old.length ? card(`${words(old.length)} ${old.length === 1 ? 'sign-in' : 'sign-ins'} from the old Code app`, oldRows(old), { flush: true, id: 'cdOld' }) : '';
    el.innerHTML = top(tabs, !apps.length ? 'The team has no app on Live yet' : nf ? `${nf} of the team's ${plural(apps.length, 'app')} could not start` : `The team has ${plural(apps.length, 'app')} on Live`, '', '', 'Admins see every person’s apps here. Old Code sign-ins can be moved in or removed.')
      + need + `<div class="wide-l cd-grid"><div class="stack">${apps.length ? `<div class="cd-filters"><label class="search">${icon('search')}<input type="search" id="cdAQ" placeholder="Find an app" aria-label="Find an app" value="${esc(q)}" autocomplete="off"></label>
          <button class="btn" type="button" id="cdWho" aria-haspopup="menu">${icon('users')}<span>${esc(who ? owners.find(o => o[0] === who)?.[1] || 'Someone' : 'Everyone')}</span>${icon('down', 'chev')}</button>
          <button class="btn" type="button" id="cdSt" aria-haspopup="menu">${icon('filter')}<span>${esc(STATES[state])}</span>${icon('down', 'chev')}</button></div>` : ''}
        ${tbl}${teams?.folders ? teamCard(A, teams.folders) : ''}</div><div class="stack">${conn}${oldCard}</div></div>`;
    A.wire(el);
    const f = el.querySelector('#cdAQ'); f?.addEventListener('input', () => { q = f.value.trim().toLowerCase(); const pos = f.selectionStart; draw(); const n = el.querySelector('#cdAQ'); n.focus(); n.setSelectionRange(pos, pos); });
    el.querySelector('#cdWho')?.addEventListener('click', e => A.popover(e.currentTarget, [{ label: 'Everyone', on: !who, run: () => { who = ''; draw(); } }, ...owners.map(([k, l]) => ({ label: l, on: who === k, run: () => { who = k; draw(); } }))], { alignLeft: true, checks: true, title: 'Belongs to' }));
    el.querySelector('#cdSt')?.addEventListener('click', e => A.popover(e.currentTarget, Object.entries(STATES).map(([k, l]) => ({ label: l, on: state === k, run: () => { state = k; draw(); } })), { alignLeft: true, checks: true, title: 'State' }));
    el.querySelector('#cdConn')?.addEventListener('submit', async ev => { ev.preventDefault(); const b = ev.target.querySelector('button'); if ((await A.act(b, () => A.ui('/apps/connect', { body: { url: el.querySelector('#cdUrl').value.trim(), key: el.querySelector('#cdKey').value } }), 'Live is connected')) !== undefined && (await load())) draw(); });
  }
  async function countVisits() {
    if (!(await A.confirm({ title: 'Count visits?', body: 'Visits are not counted yet, because the server’s request log is off. Turning it on counts pages opened from now on.', yes: 'Count Visits', no: 'Not Now', danger: false }))) return;
    if ((await A.act(null, () => A.ui('/apps/visits', { body: { on: true } }), 'Visits are counted from now on')) !== undefined && (await load())) draw();
  }
  draw();
  el.addEventListener('click', async e => {
    if (e.target.closest('[data-amenu],[data-vis],[data-on],[data-log]')) return appActions(A, e, d, async () => { if (await load()) draw(); });
    const im = e.target.closest('[data-import]'), rm = e.target.closest('[data-oldrm]');
    if (im || rm) await oldAction(A, im, rm, async () => { if (await load()) draw(); });
  });
}

// ------------------------------------------------------------------ old Code sign-ins (admins)
const oldRows = l => `<div class="cd-old">${l.map(x => `<div class="cd-old-r"><span class="two"><span>${esc(x.label)}</span><small>${esc([x.provider === 'claude' ? 'Claude' : 'ChatGPT', x.signedIn ? (x.email ? 'signed in as ' + x.email : 'signed in') : 'not signed in', x.active ? 'Code uses it now' : ''].filter(Boolean).join(', '))}</small></span>
  ${x.provider === 'claude' && x.signedIn ? `<button class="btn btn-sm" type="button" data-import="${esc(x.id)}" data-l="${esc(x.label)}">Move In</button>` : ''}<button class="txtbtn neg" type="button" data-oldrm="${esc(x.id)}" data-p="${esc(x.provider)}" data-l="${esc(x.label)}">Remove</button></div>`).join('')}</div>`;
async function oldAction(A, im, rm, again) {
  if (im) {
    if (!(await A.confirm({ title: 'Move ' + im.dataset.l + ' into aqeelOS?', body: 'It becomes one of your AI accounts on Models, and you can give it to agents. Code stops using it as its own.', yes: 'Move In', no: 'Cancel', danger: false }))) return;
    const x = await A.act(im, () => A.ui('/accounts/old-code/import', { body: { id: im.dataset.import } })); if (x !== undefined) { A.toast((x.label || im.dataset.l) + ' is now one of your AI accounts'); again(); }
    return;
  }
  if (!(await A.confirm({ title: 'Remove ' + rm.dataset.l + '?', body: 'Its sign-in folder is deleted from the AI box. You can sign in to that account again on Models at any time.', yes: 'Remove', no: 'Cancel' }))) return;
  if ((await A.act(rm, () => A.ui('/accounts/old-code/' + encodeURIComponent(rm.dataset.p) + '/' + encodeURIComponent(rm.dataset.oldrm), { method: 'DELETE' }), rm.dataset.l + ' is removed')) !== undefined) again();
}
function oldSignins(A, again) {
  A.ui('/accounts/old-code').then(x => {
    const dr = A.drawer({ title: 'Old Code sign-ins', sub: 'Accounts the old Code app signed in to on the AI box. Code now uses each agent’s AI account, so move a Claude one in or remove it.', body: (x.signins || []).length ? oldRows(x.signins) : empty('None left', 'Code uses the AI account each agent is on', 'check', 'pos'), foot: '<button class="btn" type="button" data-close>Done</button>' });
    dr.querySelector('.drawer-body').addEventListener('click', async e => { const im = e.target.closest('[data-import]'), rm = e.target.closest('[data-oldrm]'); if (im || rm) await oldAction(A, im, rm, () => { again(); oldSignins(A, again); }); });
  }).catch(e => A.toast(e.message, 'neg'));
}
