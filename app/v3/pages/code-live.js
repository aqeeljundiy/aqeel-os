// Code, Live and All apps (boards "Code Live", "Code All Apps"; pages of their own in the menu since 28 Dec 2026). Live
// (#/code/live): the apps published from Code, each with its address, who can open it, Take offline and Delete. All apps
// (#/code/apps, admins): every app in one table, Count visits, connect Live to the server, team folders and the old Code
// sign-ins. An app that could not start comes first with its reason and Open the Log.
// Data: /ui/apps (+ /visibility, /online, /remove, /check, /connect, /visits), /ui/team-folders, /ui/accounts/old-code
// (+ /import, DELETE /<provider>/<id>).
import { icon } from '../icons.js';
import { esc, words, wordsLow, n0, when, dm, clock, listWords, plural, alone } from '../fmt.js';
import { head, card, tag, btn, icbtn, empty, skLines, skHead, failBox, avatar, table, two } from '../ui.js';
import { brandLogo } from '../cues.js';
import { needCard } from './needs.js';


const ST = { live: ['Live', 'pos'], building: ['Publishing', 'blue'], failed: ['Could not start', 'neg'], offline: ['Offline', 'grey'] };
const VIS = { public: ['Public, anyone', 'globe'], unlisted: ['Anyone with the link', 'link'], private: ['Only the team', 'lock'] };
const stTag = a => { const [l, t] = ST[a.status] || [a.status, 'grey']; return tag(l, t); };
const host = u => String(u || '').replace(/^https?:\/\//, '').replace(/\/$/, '');
// a date for people: today 09:12, yesterday 18:40, 19 Dec
const pubAt = t => { const w = String(when(t)); return w === clock(t) ? 'today ' + clock(t) : /^yesterday/i.test(w) ? 'yesterday ' + clock(t) : dm(t); };
const top = (title, sub, say, how) => head(title, sub, how) + (say ? `<p class="cd-explain">${say}</p>` : '');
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

export async function render(A, r, el) {
  await A.css('code');
  A.crumb();
  const P = { A, r, el };
  return r.page.id === 'apps' ? allApps(P) : live(P);
}

// ------------------------------------------------------------------ Live
async function live({ A, r, el }) {
  let q = '', d = null, tick = 0, n = 0;
  A.bar('');
  el.innerHTML = skHead() + `<div class="grid2"><div class="card">${skLines(5)}</div><div class="card">${skLines(5)}</div></div>`;
  let teams = null;
  const load = async () => {
    try { [d, teams] = await Promise.all([A.ui('/apps'), A.ui('/team-folders').catch(() => null)]); }
    catch (e) { if (r.alive()) el.innerHTML = top('Apps on Live', 'Code publishes apps from your projects, each at its own address') + failBox('the apps', e); return false; }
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
    el.innerHTML = top(esc(title), esc(rest), '',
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
async function allApps({ A, r, el }) {
  let d, teams, old = null, q = '', who = '', state = '';
  el.innerHTML = skHead() + `<div class="wide-l"><div class="card">${skLines(8)}</div><div class="stack"><div class="card">${skLines(3)}</div></div></div>`;
  const load = async () => {
    try { [d, teams, old] = await Promise.all([A.ui('/apps'), A.ui('/team-folders').catch(() => null), A.ui('/accounts/old-code').then(x => x.signins || []).catch(() => null)]); }
    catch (e) { if (r.alive()) el.innerHTML = top('Every app on Live', 'Admins see every person’s apps here') + failBox('the apps', e); return false; }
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
    el.innerHTML = top(!apps.length ? 'The team has no app on Live yet' : nf ? `${nf} of the team's ${plural(apps.length, 'app')} could not start` : `The team has ${plural(apps.length, 'app')} on Live`, '', '', 'Admins see every person’s apps here. Old Code sign-ins can be moved in or removed.')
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
