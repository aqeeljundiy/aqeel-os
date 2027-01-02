// Putting a project on Live (boards "d-publish", "d-publishing"): its address with a live check, who can open it, a database,
// then the steps while it builds on the server. The window can be closed, the publish goes on and says when it is done.
// Changing an app that is live already (who can open it, offline, delete) uses the same calls as the Live page.
import { icon } from '../icons.js';
import { esc, alone } from '../fmt.js';
import { btn, two, note, skLines } from '../ui.js';
import { listMenu, ring, copy, cssReady } from './chat-ui.js';
import { C, leftOutNote } from './code-api.js';
import { win, field, inp, check, radio, cancel, col, stepRow, took } from './code-ui.js';
import { askCode } from './code-git.js';
import { conflict, pull } from './code-team.js';

export const host = u => String(u || '').replace(/^https?:\/\//, '').replace(/\/$/, '');
const slugOf = s => String(s || '').toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40);
export const WHO = { unlisted: ['Anyone with the link', 'No sign-in, and no list shows it'], public: ['Everybody', 'No sign-in, and your team finds it under Live'], private: ['Only my team', 'They sign in with aqeelOS'] };
const whoPick = on => `<div class="cp-opts" role="radiogroup">${Object.entries(WHO).map(([k, [a, b]]) => radio('who', k, a, b, k === on)).join('')}</div>`;

const audience = ['private', 'unlisted', 'public'];
const setAudience = (A, id, visibility) => A.ui('/apps/visibility', { body: { id, visibility } });
const access = { public: 'Everybody can open it now', unlisted: 'Anyone with the link can open it now', private: 'Only your team can open it now' };

// what is being published now, by project: it goes on while its window is closed and while you are on another page
const JOBS = new Map();
export const onPublish = new Set();   // told each time one moves on: f(projectId, job)
const moved = (id, j) => { for (const f of [...onPublish]) f(id, j); };

export async function publish(A, pc, p) {
  if (JOBS.has(p.id) && ['send', 'build', 'ask'].includes(JOBS.get(p.id).state) && JOBS.get(p.id).viewer === A.me) return progress(A, pc, p);
  // a shared project: two versions of a file would go live half joined, and older files would replace newer ones
  if (p.team) {
    const s = await A.act(null, () => C.api(pc, '/team/status?projectId=' + p.id).catch(() => ({})));
    if (s?.conflicts?.length) { A.toast('Two people changed the same lines. Choose first, then publish.', 'neg'); return conflict(A, pc, p, { st: s, after: () => {} }); }
    if (s?.n && !await A.confirm({ title: 'Publish without the newest version?', body: `${(s.from || []).join(' and ') || 'Your team'} sent something you do not have yet. The app would go live without it.`, yes: 'Publish Anyway', no: 'Get It First', danger: false })) { const r = await pull(A, pc, p); if (!r || r.conflicts?.length) return; }
  }
  await cssReady(A, 'code-project');
  let slug = p.live?.slug || slugOf(p.name), typed = false, t = 0, seq = 0, app, apps = [];
  const live = !!p.live;
  win({ title: live ? `Update ${p.name} on Live` : `Publish ${p.name}`, width: 520, body: `<div class="cn-col2" data-l><div class="cn-list">${skLines(3)}</div></div>`, acts: cancel + btn(live ? 'Update Live' : 'Publish', { kind: 'dark', attrs: 'data-go disabled' }),
    wire(box, end, v) {
      const l = box.querySelector('[data-l]'), go = box.querySelector('[data-go]'), say = (ic, words, tone = '') => { const n = l.querySelector('[data-say]'); if (n) { n.dataset.tone = tone; n.innerHTML = (ic === 'ring' ? ring(14) : ic ? icon(ic) : '') + `<span>${esc(words)}</span>`; } };
      const atAddress = () => apps.find(a => a.mine !== false && a.slug === slugOf(slug));
      const select = site => {
        if (app?.id === site?.id) return;
        app = site;
        l.querySelector('.cp-opts').outerHTML = whoPick(app?.visibility || 'unlisted');
      };
      const look = async () => {
        const n = ++seq;
        if (slugOf(slug).length < 2) return say('warn', 'The address needs at least 2 letters', 'neg');
        say('ring', 'Looking if it is free');
        try {
          const x = await C.api(pc, '/live-name?slug=' + encodeURIComponent(slugOf(slug)));
          if (n !== seq || !l.isConnected) return;
          if (!x.ok) return say('warn', alone(x.reason || 'This address is taken'), 'neg');
          if (x.mine && !app) {
            const list = await A.ui('/apps', { fresh: true }).catch(() => null);
            if (n !== seq || !l.isConnected) return;
            apps = list?.apps || [];
            select(atAddress());
            if (!app) return say('warn', 'Reopen Publish to check who can open this site.', 'neg');
          }
          say('check', x.mine ? 'It is yours. Publishing replaces what is there.' : 'It is free', 'pos');
        } catch {
          if (n !== seq || !l.isConnected) return;
          say('info', 'Publishing will check this address again.');
        }
        go.disabled = false;
      };
      const edited = () => {
        seq++; go.disabled = true; select(atAddress()); clearTimeout(t); t = setTimeout(look, 350);
      };
      A.ui('/apps', { fresh: true }).catch(() => null).then(x => {
        if (!l.isConnected) return;
        if (!x) { l.innerHTML = note('Could not check who can open the site.', 'warn', 'cau'); go.textContent = 'Try again'; go.disabled = false; go.dataset.go = 'retry'; return; }
        apps = x.apps || [];
        app = live ? apps.find(a => a.id === p.live.id && a.mine !== false) || atAddress() : atAddress();
        const dom = live ? host(p.live.url).split('.').slice(1).join('.') : x.domain || '';
        if (x.connected === false) { l.innerHTML = note(x.admin ? 'Live is not connected to a server yet. Connect it under Code, All apps, then publish.' : 'Live is not connected to a server yet. Ask an admin to connect it.', 'info', 'cau'); if (x.admin) { go.textContent = 'Connect Live'; go.disabled = false; go.dataset.go = 'connect'; } return; }
        l.innerHTML = (live ? '' : field('Name', inp('name', { value: p.name, max: 80 })))
          + field('Address', `<span class="input cp-addr${live ? ' off' : ''}"><input name="slug" value="${esc(slug)}" maxlength="40" autocomplete="off" spellcheck="false" autocapitalize="off"${live ? ' readonly' : ' autofocus'}>${dom ? `<span>.${esc(dom)}</span>` : ''}</span>`) + (live ? '' : '<p class="cp-say" data-say role="status"></p>')
          + `<div class="field"><span>Who can open it</span>${whoPick(app?.visibility || 'unlisted')}</div>`
          + (live && app?.db ? '' : check('db', 'It needs a database', false, 'aqeelOS makes one next to the app and connects them'))
          + '<p class="cp-dim">Hidden files such as .env stay on this computer</p>';
        const nm = l.querySelector('[name=name]'), sl = l.querySelector('[name=slug]');
        if (live) { go.disabled = false; go.focus({ preventScroll: true }); return; }
        sl.addEventListener('input', () => { const at = sl.selectionStart; typed = !!sl.value; slug = sl.value.toLowerCase().replace(/[^a-z0-9-]+/g, '-').slice(0, 40); if (sl.value !== slug) { sl.value = slug; sl.setSelectionRange(at, at); } edited(); });
        nm.addEventListener('input', () => { if (typed) return; slug = slugOf(nm.value); sl.value = slug; edited(); });
        sl.focus(); look();
      });
      go.addEventListener('click', () => {
        if (go.dataset.go === 'retry') { end(); return publish(A, pc, p); }
        if (go.dataset.go === 'connect') { end(); A.go(A.href('code', 'apps')); return; }
        const o = { name: live ? p.name : v('name').trim() || p.name, slug: slugOf(slug), db: v('db') ?? true, ...(v('who') ? { visibility: v('who') } : {}) }; if (!live && o.slug.length < 2) return look();
        end(); start(A, pc, p, o, app); progress(A, pc, p);
      });
    }, onClose: () => clearTimeout(t) });
}

// ---------- the work itself: send the files, then ask the server every 4 seconds for up to 15 minutes ----------
export function publishWarning({ files = [], missing = [], removed = [], leftOut }) {
  return [files.length && files.join(', ') + (files.length === 1 ? ' may hold a key.' : ' may hold keys.'),
    removed.length && 'This update removes ' + removed.join(', ') + '.',
    missing.length && 'The entry page uses these missing files. It may not work without them. ' + missing.join(', '), leftOutNote(leftOut)].filter(Boolean).join('\n\n');
}
// Narrow access before sending files. Widen it only after the upload was accepted,
// never on a request for consent. Retrying access alone must not upload again.
async function widen(A, j) {
  if (A.me !== j.viewer) return;
  try {
    await setAudience(A, j.id, j.o.visibility);
    j.visibility = j.o.visibility; j.retryWho = false;
  } catch {
    if (A.me !== j.viewer) return;
    const x = await A.ui('/apps', { fresh: true }).catch(() => null);
    j.visibility = x?.apps?.find(a => a.id === j.id)?.visibility || j.visibility;
    j.retryWho = j.visibility !== j.o.visibility;
  }
}
async function start(A, pc, p, o, app, allow) {
  const change = app ? audience.indexOf(o.visibility) - audience.indexOf(app.visibility) : 0;
  const j = { state: 'send', viewer: A.me, o, app, t: [Date.now()], name: p.name, url: p.live?.url || '', had: !!p.live || !!app }, set = (state, more = {}) => { Object.assign(j, more, { state }); if (JOBS.get(p.id) === j) moved(p.id, j); };
  JOBS.set(p.id, j); set('send');
  try {
    if (change < 0) {
      await setAudience(A, app.id, o.visibility);
      j.app = { ...app, visibility: o.visibility, narrowed: true };
    }
    if (A.me !== j.viewer) return;
    const a = await C.api(pc, '/publish', { projectId: p.id, ...o, ...(allow && { allow }) });
    if (A.me !== j.viewer) return;
    if (a.ask) {
      const left = publishWarning(a.ask);
      if (!left || !a.ask.proof) throw Error('Update Code on the project computer before publishing.');
      set('ask', { left, keys: !!a.ask.files?.length, proof: a.ask.proof });
      if (!j.open) A.toast('Check the files before publishing.', '', { label: 'Review', run: () => progress(A, pc, p) });
      return;
    }
    j.t[1] = Date.now(); j.id = a.id; j.visibility = a.visibility || j.app?.visibility || o.visibility;
    if (change > 0 && j.visibility !== o.visibility && a.id === app.id) await widen(A, j);
    if (A.me !== j.viewer) return;
    set('build', { url: a.url, left: leftOutNote(a.leftOut) }); C.refresh();
    if (j.retryWho && !j.open) A.toast('Access could not be changed. ' + access[j.visibility], 'neg', { label: 'Review', run: () => progress(A, pc, p) });
    let miss = 0;
    for (;;) {
      await new Promise(ok => setTimeout(ok, 4000)); let s = null;
      if (A.me !== j.viewer) return;
      try { s = await C.api(pc, '/live-status?id=' + encodeURIComponent(a.id)); miss = 0; } catch (e) { if (++miss > 5) throw Error('The server does not say how it goes. Look under Live in a minute.'); }
      if (A.me !== j.viewer) return;
      if (s?.status === 'live') { j.t[2] = Date.now(); set('live', { url: s.url || a.url }); break; }
      if (s?.status === 'failed') throw Error(s.error || 'The app did not build');
      if (Date.now() - j.t[1] > 900000) throw Error('It is still not ready after 15 minutes. Look under Live, it can still finish.');
    }
  } catch (e) { if (A.me !== j.viewer) return; j.at = j.state; j.t[2] = Date.now(); set('failed', { error: alone(e.message) || 'That did not work' }); }
  C.refresh();
  if (!j.open) { if (j.state === 'live') A.toast(`${p.name} is live`, '', { label: 'Open It', run: () => window.open(j.url, '_blank', 'noopener') }); else A.toast(j.had ? `The update of ${p.name} is not live` : `${p.name} is not live`, 'neg', { label: 'See Why', run: () => progress(A, pc, p) }); }
}
function progress(A, pc, p) {
  const j = JOBS.get(p.id); if (!j || j.viewer !== A.me) return; j.open = true; let box = null, tick = 0;
  const redraw = id => { if (id !== p.id || !box?.isConnected) return; const n = JOBS.get(p.id); draw(n); };
  const draw = n => {
    const s = n.state, bad = s === 'failed', at = bad ? n.at : s, dur = (a, b) => (n.t[a] ? took((n.t[b] || Date.now()) - n.t[a]) : '');
    const ask = s === 'ask';
    box.querySelector('.cx-steps').hidden = ask;
    box.querySelector('h3').textContent = ask ? (n.keys ? 'Check for possible keys' : 'Check these files') : s === 'live' ? `${n.name} is live` : bad ? (n.had ? `The update of ${n.name} is not live` : `${n.name} is not live`) : `Publishing ${n.name}`;
    box.querySelector('[data-t]').textContent = ask ? (n.app?.narrowed ? access[n.app.visibility] : n.had ? 'Publishing replaces the live site.' : 'Nothing has been uploaded yet.') : s === 'live' ? host(n.url) : bad ? (n.app?.narrowed && at !== 'send' ? access[n.app.visibility] : n.had ? 'The previous files are still live' + (n.app && n.visibility && n.visibility !== n.app.visibility ? '. ' + access[n.visibility] : '') : 'Nobody can open it yet') : 'You can close this, it goes on';
    box.querySelector('.cx-steps').innerHTML = stepRow({ ic: bad && at === 'send' ? 'warn' : at === 'send' ? 'upload' : 'check', name: at === 'send' ? 'Sending the project' : 'Sent the project', right: dur(0, bad && at === 'send' ? 2 : 1), run: at === 'send' && !bad, fail: bad && at === 'send' })
      + (at === 'send' ? '' : stepRow({ ic: bad ? 'warn' : at === 'build' ? 'server' : 'check', name: at === 'build' ? (bad ? 'Building it' : 'Building it on the server') : 'Built it', sub: '', right: dur(1, 2), run: at === 'build' && !bad, fail: bad }))
      + (s === 'live' ? stepRow({ ic: 'globe', name: 'On the server', sub: host(n.url) }) : '');
    const left = box.querySelector('[data-left]'); left.textContent = n.left || ''; left.hidden = !n.left;
    const who = box.querySelector('[data-who]');
    who.hidden = !n.retryWho;
    if (n.retryWho) who.querySelector('p').textContent = 'Access could not be changed. ' + access[n.visibility] + '.';
    const e = box.querySelector('[data-e]'); e.innerHTML = bad ? note(esc(n.error), 'warn', 'cau') : ''; e.hidden = !bad;
    const acts = ask ? btn('Not now', { kind: 'ghost', attrs: 'data-no' }) + btn('Publish anyway', { kind: 'dark', attrs: 'data-allow' }) : s === 'live' ? btn('Close', { kind: 'ghost', attrs: 'data-no' }) + btn('Copy the Address', { attrs: 'data-copy' }) + btn('Open It', { kind: 'dark', href: n.url, blank: true }) : bad ? btn('Close', { kind: 'ghost', attrs: 'data-no' }) + btn('Ask Code', { attrs: 'data-ask' }) + btn('Try Again', { kind: 'dark', attrs: 'data-again' }) : btn('Close', { kind: 'ghost', attrs: 'data-no' });
    const d = box.querySelector('.dialog-acts'); if (d.dataset.s !== s) { d.dataset.s = s; d.innerHTML = acts; box.scrollTop = 0; d.querySelector('.btn')?.focus({ preventScroll: true }); }
  };
  const w = win({ title: `Publishing ${p.name}`, width: 520, body: '<p data-t></p><div class="cx-steps cp-steps"></div><p data-left hidden style="overflow-wrap:anywhere;white-space:pre-line"></p><div data-who class="cn-col2" hidden><p role="status"></p><div><button type="button" class="btn btn-sm" data-who-retry>Try changing access again</button></div></div><div data-e hidden></div>', acts: ' ',
    wire(b, end) {
      box = b;
      b.addEventListener('click', e => {
        const n = JOBS.get(p.id);
        if (A.me !== n?.viewer) return end();
        const retry = e.target.closest('[data-who-retry]');
        if (retry && n.retryWho) return A.act(retry, async () => {
          await widen(A, n);
          if (A.me !== n.viewer || n !== JOBS.get(p.id)) return;
          draw(n); A.toast(access[n.visibility], n.retryWho ? 'neg' : '');
          if (!n.retryWho) box.querySelector('[data-no]')?.focus();
        });
        if (e.target.closest('[data-allow]') && n.state === 'ask') {
          start(A, pc, p, n.o, n.app, n.proof); JOBS.get(p.id).open = true;
        }
        if (e.target.closest('[data-copy]')) copy(A, n.url, 'Address copied');
        if (e.target.closest('[data-again]')) {
          // The update did not go out: who can open the site may have changed since. Show it again.
          if (n.at === 'send' && n.had) { end(); return publish(A, pc, p); }
          start(A, pc, p, n.o, n.app); JOBS.get(p.id).open = true; }
        if (e.target.closest('[data-ask]')) { end(); askCode({ A, p }, `Publishing this project to Live failed: ${n.error}\nFind out why it does not build or start on the server, fix it, and tell me when I can publish again.`); }
      });
    }, onClose: () => { onPublish.delete(redraw); clearInterval(tick); const n = JOBS.get(p.id); if (n) n.open = false; if (n?.state === 'ask') JOBS.delete(p.id); } });
  onPublish.add(redraw); draw(j); tick = setInterval(() => { const n = JOBS.get(p.id); if (['send', 'build'].includes(n.state)) draw(n); }, 1000);
  return w;
}
export const publishing = id => { const j = JOBS.get(id); return j && ['send', 'build'].includes(j.state) ? j : null; };

// ---------- an app that is live already ----------
export function whoWin(A, app, after) {
  win({ title: `Who can open ${app.name}`, width: 520, body: whoPick(app.visibility), acts: cancel + btn('Save', { kind: 'dark', attrs: 'data-go' }),
    wire(box, end, v) { cssReady(A, 'code-project'); const go = box.querySelector('[data-go]'); go.onclick = async () => { const to = v('who'); if (to === app.visibility) return end(); if (await A.act(go, () => setAudience(A, app.id, to), access[to])) { end(); after(); } }; } });
}
export async function online(A, app, on, b, after) {
  if (!on && !await A.confirm({ title: `Take ${app.name} offline?`, body: 'Its address shows a closed page until you put it online again. The project and its data stay.', yes: 'Take Offline', no: 'Cancel', danger: false })) return;
  if (await A.act(b, () => A.ui('/apps/online', { body: { id: app.id, on } }), on ? `${app.name} is online again` : `${app.name} is offline`)) after();
}
export const liveMenu = (A, b, pc, p, app, after) => listMenu(b, [
  ...(p.live ? [{ label: 'Copy the Address', icon: 'copy', run: () => copy(A, p.live.url, 'Address copied') }] : []),
  { label: 'See Every App', icon: 'globe', run: () => A.go(A.href('code', 'live')) },
  { label: 'Use Your Own Dokploy', icon: 'server', run: () => dokploy(A, pc, p, after) },
  ...(app?.canManage ? ['-', app.status === 'offline' ? { label: 'Put Online', icon: 'play', run: () => online(A, app, true, null, after) } : { label: 'Take Offline', icon: 'pause', run: () => online(A, app, false, null, after) },
    { label: 'Delete From Live', icon: 'trash', danger: true, run: async () => { if (!await A.confirm({ title: `Delete ${app.name} from Live?`, body: `Its address stops working${app.db ? ' and its database goes' : ''}. The project stays in Code. This cannot be undone.`, yes: 'Delete From Live', no: 'Cancel' })) return; if (await A.act(null, () => A.ui('/apps/remove', { body: { id: app.id } }), `${app.name} is not on Live any more`)) after(); } }] : []),
], { width: 260, alignLeft: false, label: 'More for Live' });

// a project that runs on the person's own Dokploy server: which application it is, deploy it, and the last deployments
export async function dokploy(A, pc, p, after) {
  await cssReady(A, 'code-project');
  win({ title: 'Your own Dokploy', text: 'For a project that already runs on a Dokploy server of yours. Its address and key are in the settings of Code.', width: 520, body: col(field('Application', inp('app', { value: p.settings?.dokployApp || '', ph: 'The ID at the end of its page address', max: 60, focus: true })) + (pc.here ? `<div data-l>${p.settings?.dokployApp ? skLines(2) : ''}</div>` : '')), acts: btn('Close', { kind: 'ghost', attrs: 'data-no' }) + btn('Save', { attrs: 'data-save' }) + btn('Deploy Now', { kind: 'dark', attrs: 'data-go' }),
    wire(box, end, v) {
      const l = box.querySelector('[data-l]'), id = () => C.project(p.id)?.p.settings?.dokployApp || '', save = async b => { const to = v('app').trim(); if (to === id()) return true; return A.act(b, () => C.api(pc, '/project/update', { projectId: p.id, settings: { ...(C.project(p.id)?.p.settings || {}), dokployApp: to || null } }).then(() => C.refresh()).then(() => true), 'Saved'); };
      const load = async () => { if (!l || !id()) { if (l) l.innerHTML = ''; return; } try { const x = await C.api(pc, '/deploy/status?projectId=' + p.id); if (!l.isConnected) return; l.innerHTML = !x.configured ? note('Add the address and the key of your server in the settings of Code first.', 'info', 'cau') : (x.deployments || []).length ? `<div class="cn-list cn-scroll">${x.deployments.map(d => `<div class="cn-r"><span class="cn-tile">${icon({ done: 'check', error: 'warn' }[d.status] || 'clock')}</span>${two(esc(d.title || 'Deployment'), esc({ done: 'Done', error: 'It failed', running: 'Running now' }[d.status] || d.status || ''))}</div>`).join('')}</div>` : ''; } catch (e) { if (l.isConnected) l.innerHTML = note(esc(alone(e.message)), 'warn', 'cau'); } };
      box.addEventListener('click', async e => {
        const s = e.target.closest('[data-save]'), g = e.target.closest('[data-go]');
        if (s && await save(s)) { after?.(); load(); }
        if (g) { if (!v('app').trim()) { box.querySelector('[name=app]').focus(); return A.toast('Write which application it is first', 'neg'); } if (!await save(g)) return; if (await A.act(g, () => C.api(pc, '/deploy', { projectId: p.id }), 'Dokploy is deploying it')) load(); }
      });
      load();
    } });
}
