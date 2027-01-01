// The AI box section's shared parts (boards "Apps9 aqeelOS Box *", brand-system/apps10_aqeelos_box.py, 21 Dec 2026): sizes in
// GB the way the boards write them (9.9 of 16 GB), fact lists, setting rows (name left, what it is right), the working ring,
// banners, each agent's engine state in plain words, a three-button question, a job's live log, a command to copy, and the
// lock shown to members. Every page of the section loads box.css through A.css('box').
import { icon } from '../icons.js';
import { esc, t, dm, clock, words, wordsLow, listWords } from '../fmt.js';
import { head, tag, empty, btn, icbtn, preMark } from '../ui.js';

export const GB = 1024 ** 3;
const one = v => (Math.round(v * 10) / 10).toFixed(1).replace(/\.0$/, '');
export const gb = b => (!Number.isFinite(b) || b == null ? '—' : b >= GB ? one(b / GB) + ' GB' : Math.max(1, Math.round(b / 1048576)) + ' MB');
// "9.9 of 16 GB"
export const gbOf = (used, total) => (!Number.isFinite(used) || !Number.isFinite(total) ? '—' : total >= GB ? `${one(used / GB)} of ${one(total / GB)} GB` : `${gb(used)} of ${gb(total)}`);
export const dayTime = v => { const d = t(v); return isFinite(d) ? dm(d) + ', ' + clock(d) : ''; };
export const dayAt = v => { const d = t(v); return isFinite(d) ? dm(d) + ' at ' + clock(d) : ''; };
const day0 = d => { const x = new Date(d); x.setHours(0, 0, 0, 0); return x.getTime(); };
export const daysAgo = v => Math.round((day0(Date.now()) - day0(t(v))) / 864e5);
// "03:00 today", "yesterday at 03:00", "12 Dec at 03:00"
export const relAt = v => { const n = daysAgo(v); return n <= 0 ? clock(v) + ' today' : n === 1 ? 'yesterday at ' + clock(v) : dayAt(v); };
const DAY = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'], MON = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
// "Tuesday 22 December", the way a headline and a list of days say it
export const dayLong = v => { const d = new Date(t(v)); return isFinite(d) ? `${DAY[d.getDay()]} ${d.getDate()} ${MON[d.getMonth()]}` : ''; };
export const took = s => (s >= 120 ? Math.round(s / 60) + ' min' : Math.round(s) + ' s');
export const cap = s => String(s || '').replace(/^./, c => c.toUpperCase());
export { words, wordsLow, listWords };

export const ring = (cls = '') => `<span class="bx-ring ${cls}" aria-hidden="true"></span>`;
export const facts = rows => `<dl class="bx-facts">${rows.filter(Boolean).map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${v}</dd></div>`).join('')}</dl>`;
// a setting or fact row: its name on the left, what it is and what to do on the right
export const row = (k, v) => `<div class="bx-row"><span class="bx-k">${esc(k)}</span><div class="bx-v">${v}</div></div>`;
export const rows = list => `<div class="bx-rows">${list.filter(Boolean).join('')}</div>`;
export const sub = s => `<small>${s}</small>`;
export const panel = (title, body, o = {}) => `<section class="card${o.cls ? ' ' + o.cls : ''}"${o.id ? ` id="${o.id}"` : ''}><div class="card-head"><h3>${title}</h3>${o.right || ''}</div>${body}${o.foot ? `<div class="card-foot">${o.foot}</div>` : ''}</section>`;
export const banner = (tone, ic, text, action = '') => `<div class="banner bx-banner" data-tone="${tone}">${icon(ic)}<span>${text}</span>${action}</div>`;
export const track = (f, tone = 'blue') => `<span class="meter-bar bx-track" data-tone="${tone}"><i style="--f:${Math.max(0.02, Math.min(1, f || 0)).toFixed(3)}"></i></span>`;
// a command to run on another computer, with Copy
export const command = text => `<div class="bx-cmd"><code>${esc(text)}</code><button class="icbtn" type="button" data-copy="${esc(text)}" aria-label="Copy the command" title="Copy">${icon('copy')}</button></div>`;
export function wireCopy(A, el, sig) {
  el.addEventListener('click', async e => {
    const c = e.target.closest('[data-copy]'); if (!c) return;
    try { await navigator.clipboard.writeText(c.dataset.copy); A.toast('Copied'); } catch (x) { A.toast('Copy did not work. Select the text and copy it.', 'neg'); }
  }, sig);
}
// the AI box is for admins: a member sees this instead of a page they cannot use
export const memberLock = (title = 'Only admins can open this page', text = 'Ask an admin of this aqeelOS if something here needs to change') =>
  `<div class="card">${empty(title, text, 'lock', 'grey')}</div>`;

// ---------- an agent's engine in plain words (the engine's /status: gateway_state, gateway_platforms) ----------
const PL = { telegram: 'Telegram', whatsapp: 'WhatsApp', slack: 'Slack', discord: 'Discord', signal: 'Signal', email: 'Email', api_server: 'web', webhook: 'webhooks', matrix: 'Matrix', sms: 'SMS', homeassistant: 'Home Assistant', 'wa-cloud': 'WhatsApp Business' };
export const platformName = k => PL[k] || cap(String(k).replace(/[_-]+/g, ' '));
// "its Telegram", "its Telegram and Slack"
const listOff = l => 'its ' + (l.length < 2 ? l[0] : l.slice(0, -1).join(', ') + ' and ' + l[l.length - 1]);
// one shared engine lists the other agents' channels as well ("ops:telegram"); each of those is told by its own agent
export const ownPlatforms = st => Object.entries(st?.gateway_platforms || st?.platforms || {}).filter(([k]) => !k.includes(':'));
export function channels(st) {
  const p = ownPlatforms(st);
  const on = p.filter(([, v]) => (v?.state || v) === 'connected').map(([k]) => platformName(k));
  const off = p.filter(([, v]) => (v?.state || v) !== 'connected').map(([k]) => platformName(k));
  return { on, off };
}
// { label, tone, busy, needs, run, why } where run says whether its engine is up
export function agentState(st) {
  if (st?.aq_paused) return { label: 'Paused', tone: 'grey', run: false, paused: true };   // stopped by a person: no alarm
  if (!st) return { label: 'Not reachable', tone: 'neg', needs: true, run: false, why: 'does not answer' };
  const s = st.gateway_state || (st.gateway_running ? 'running' : 'stopped'), ch = channels(st);
  // round 5 (board Status Words): the tag says which part is down, never "Partly working"
  const down = n => `${n} channel${n === 1 ? '' : 's'} down`, offWhy = () => `answers, but ${listOff(ch.off)} ${ch.off.length === 1 ? 'is' : 'are'} not answering`;
  if (s === 'running' && ch.off.length) return { label: down(ch.off.length), tone: 'cau', needs: true, run: true, why: offWhy() };
  if (s === 'running') return { label: 'Online', tone: 'pos', run: true };
  if (s === 'degraded') return st.gateway_running === false ? { label: 'Not responding', tone: 'cau', needs: true, run: false, why: 'stopped responding' } : ch.off.length ? { label: down(ch.off.length), tone: 'cau', needs: true, run: true, why: offWhy() } : { label: 'Slow to answer', tone: 'cau', needs: true, run: true, why: 'runs, but its engine reports trouble. Health shows what' };
  if (s === 'starting') return { label: 'Starting', tone: 'blue', busy: true, run: true };
  if (s === 'draining') return { label: 'Stopping', tone: 'grey', busy: true, run: true };
  if (s === 'startup_failed') return { label: 'Could not start', tone: 'neg', needs: true, run: false, why: 'could not start' };
  return { label: 'Stopped', tone: 'grey', run: false };
}
export const stateTag = s => (s.busy ? `<span class="bx-busy">${ring()}<span>${esc(s.label)}</span></span>` : tag(s.label, s.tone));
// every agent's /status at once; an agent that does not answer gives null
// every agent's engine state, asked of all agents at once. Round 5 (task test: each page asked again, 2.7 to 5.4 s on first open):
// one answer is shared for 15 seconds by the frame's badge, Agents, AI box and Health; force asks again (after a start or a stop)
let SHARED = null;
// the agents a person stopped, and whether this engine can stop one alone
export const pausedOf = A => A.ui('/agents/paused').then(j => ({ can: !!j?.can, paused: j?.paused || [] }), () => ({ can: false, paused: [] }));
// A cold Agents module can open after the frame's request finished. Share a successful result within the
// same 15-second window as the other agent cards. A failed request or a forced refresh invalidates it.
let main = null;
export const mainStatus = (A, force = false) => {
  if (!force && main && main.me === A.me && Date.now() - main.at < 15e3) return main.p;
  const p = A.h('/status', 'default', force ? { fresh: true } : {});
  const drop = () => { if (main?.p === p) main = null; };
  p.then(value => { if (!value) drop(); }, drop);
  main = { me: A.me, at: Date.now(), p }; return p;
};
// Keep each answer as a promise so a slow agent never makes the cards ask everyone again (1 Jan 2027).
export const statusReads = (A, force = false) => {
  if (!force && SHARED && SHARED.me === A.me && SHARED.agents === A.agents.join() && Date.now() - SHARED.at < 15e3) return SHARED.p;
  const paused = pausedOf(A);
  const p = new Map(A.agents.map(a => {
    const read = a === 'default' ? mainStatus(A, force) : A.h('/status', a, force ? { fresh: true } : {});
    return [a, Promise.all([paused, read.catch(() => null)]).then(([pz, v]) => pz.paused.includes(a) ? { ...v, aq_paused: true } : v)];
  }));
  SHARED = { at: Date.now(), me: A.me, agents: A.agents.join(), p };
  return p;
};
export const statuses = async (A, force = false) => Object.fromEntries(await Promise.all(Array.from(statusReads(A, force), async ([a, p]) => [a, await p])));
// "Rafi has a channel offline and Kirana could not start."
export const needLine = (A, st) => { const l = A.agents.map(a => [a, agentState(st[a])]).filter(([, s]) => s.needs).map(([a, s]) => A.agentName(a) + ' ' + s.why); return l.length ? cap(listWords(l)) : ''; };
export const needCount = st => Object.values(st).filter(s => agentState(s).needs).length;

// ---------- a question with up to three answers (Update Now or Update Tonight); resolves with the answer's value or null ----------
export function ask(A, { title, body = '', html = '', buttons }) {
  return new Promise(done => {
    const scrim = document.createElement('div'); scrim.className = 'scrim top';
    const box = document.createElement('div'); box.className = 'dialog bx-dialog'; box.setAttribute('role', 'alertdialog'); box.setAttribute('aria-label', title);
    box.innerHTML = `<h3>${esc(title)}</h3>${body ? `<p>${esc(body)}</p>` : ''}${html}<div class="dialog-acts">${buttons.map(([l, v, k]) => `<button class="btn${k ? ' btn-' + k : ''}" type="button" data-v="${esc(v)}">${esc(l)}</button>`).join('')}</div>`;
    const end = v => { scrim.remove(); box.remove(); removeEventListener('keydown', key, true); done(v); };
    const key = e => { if (e.key === 'Escape') { e.stopPropagation(); end(null); } };
    addEventListener('keydown', key, true);
    scrim.addEventListener('click', () => end(null));
    box.addEventListener('click', e => { const b = e.target.closest('[data-v]'); if (b) end(b.dataset.v === '' ? null : b.dataset.v); });
    document.body.append(scrim, box); (box.querySelector('.btn-ghost') || box.querySelector('.btn'))?.focus();
  });
}

// ---------- a background job of the engine (POST returns { name }) and its live log (/actions/<name>/status) ----------
// draws into slot a card: ring, title, seconds, the log; done(ok) when it ends. Returns a stop function.
export function follow(A, slot, title, name, done) {
  const t0 = Date.now(); let alive = true, timer = 0;
  slot.innerHTML = `<section class="card bx-job"><div class="bx-job-top">${ring()}<b>${esc(title)}</b><span class="bx-secs num">0 s</span></div><pre class="bx-log" role="log" aria-live="polite">Starting</pre></section>`;
  slot.scrollIntoView?.({ block: 'nearest', behavior: 'smooth' });
  const top = slot.querySelector('.bx-job-top'), log = slot.querySelector('.bx-log'), secs = slot.querySelector('.bx-secs');
  const tick = setInterval(() => { if (!slot.isConnected) { clearInterval(tick); return; } secs.textContent = took((Date.now() - t0) / 1000); }, 1000);
  const end = (ok, text) => {
    clearInterval(tick); clearTimeout(timer);
    top.querySelector('.bx-ring')?.replaceWith(Object.assign(document.createElement('span'), { className: 'bx-done', innerHTML: icon(ok ? 'check' : 'warn') }));
    top.classList.add(ok ? 'ok' : 'bad'); top.querySelector('b').textContent = ok ? title.replace(/\.$/, '') + ', done' : title.replace(/\.$/, '') + ', stopped with an error';
    if (text) log.textContent += '\n' + text;
    done && done(ok);
  };
  const poll = async () => {
    if (!alive || !slot.isConnected) return;
    let st; try { st = await A.h('/actions/' + encodeURIComponent(name) + '/status', 'default', { q: { lines: 400 } }); } catch (e) { end(false, e.message); return; }
    if (!alive) return;
    const txt = (st.lines || []).join('').trim(); log.textContent = txt || 'No output yet'; log.scrollTop = log.scrollHeight;
    if (st.running) { timer = setTimeout(poll, 1500); return; }
    end(st.exit_code === 0 || st.exit_code == null, st.exit_code ? 'It stopped with exit code ' + st.exit_code : '');
  };
  poll();
  return () => { alive = false; clearInterval(tick); clearTimeout(timer); };
}
// start an engine job and follow it in slot
export async function job(A, slot, title, path, body = {}, done) {
  const r = await A.act(null, () => A.h(path, 'default', { body }));
  if (r === undefined) return null;
  if (r && r.ok === false) { A.toast(r.error || r.message || 'That did not work', 'neg'); return null; }
  if (r && r.name) return follow(A, slot, title, r.name, done);
  A.toast(title.replace(/\.$/, '') + ', done'); done && done(true); return null;
}

// a page that loads (one look for loading, approved 23 Dec 2026): its name stays, the aqeelOS mark and what is read stand in one card.
// The hidden .sk and data-loading tell snap.js the page is not drawn yet, so the page you saw last still shows first
export const loading = (title, say) => head(esc(title)) + `<section class="card"><div class="pre-card bx-load" data-loading role="status">${preMark(56)}<span>${esc(say)}</span><span class="sk" style="display:none"></span></div></section>`;

// a call that never throws: its value, or { err } with what went wrong
export const settle = p => Promise.resolve(p).then(v => v ?? {}, err => ({ err }));
export const bad = v => !v || !!v.err;
// days and hours since a start, for "Up for"
export const upFor = s => (!Number.isFinite(s) ? '—' : s >= 2 * 86400 ? Math.floor(s / 86400) + ' days' : s >= 86400 ? '1 day' : s >= 7200 ? Math.floor(s / 3600) + ' hours' : Math.max(1, Math.round(s / 60)) + ' min');
// the phone's 2 x 2 numbers: stats() wrapped so box.css can fold it
export const strip = html => `<div class="bx-stats">${html}</div>`;

// a bar button (21 Dec 2026, the phone top bar rule): always its words; the page's one main action carries data-main, and on
// a phone the frame keeps that one and folds the others into its ⋯ sheet
export const barBtn = (A, label, o = {}) => btn(label, { ...o, attrs: [o.attrs, o.main ? 'data-main' : ''].filter(Boolean).join(' ') });
// a loopback address is the dev machine, never the box: callers fall back to the box's own name
export const loop = h => !h || /^(localhost|127\.|0\.0\.0\.0|::1|\[::1\])/i.test(String(h));
export { whyFailed } from '../ui.js';
// a server's error in plain words: never a bare "Not Found" or a status code
export const plainErr = (e, what = 'It') => { const m = String(e?.message || e || ''); return !m || /^(not found|internal server error|bad gateway|forbidden)\.?$/i.test(m.trim()) || /^\d{3}\b/.test(m) ? `${what} did not answer. Try again in a minute.` : m.replace(/\s*\(\d{3,4}\)/g, ''); };
