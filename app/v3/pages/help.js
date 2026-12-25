// Help (boards "Apps9 aqeelOS Help Chat", "Help Tickets", "Help Phone"): each person's own chat about how aqeelOS works
// and what went wrong. The server (help.mjs) adds what Help may know about them and reads the ticket Help files at the end
// of a reply; this page sends the page they came from and the errors in this tab, streams the answer, and shows the
// ticket under the reply that sent it. Admins also get #/help/admin: the open tickets (Resolve, Not now), the Help model
// and daily limit, and a support report with links that delete themselves.
// Boards "The new version, agents" (23 Dec 2026): Tickets is a button of its own in the bar, each ticket says what happens to it,
// a phone keeps the tickets in a fold above the conversation, and Resolve asks for an answer the sender reads here.
// Data (old front end help.js): GET /ui/help/state, POST /ui/help/send (a stream), /ui/help/stop, /ui/help/new,
// /ui/help/tickets (+ /decide), /ui/help/settings (GET, PUT), POST /hapi/ops/debug-share.
import { icon } from '../icons.js';
import { esc, clock, whenLong, dm, words, wordsLow, sentence, alone, plural } from '../fmt.js';
import { md } from '../md.js';
import { brandLogo } from '../cues.js';
import { head, card, tag, btn, empty, toggle, skLines, skHead, table, avatar, failBox, working, fold, prow } from '../ui.js';
import { causeOf, keyFix, fixBtn } from './needs.js';

const HELP_AV = '<span class="av hp-av" style="--sz:28px">HP</span>';
// errors in this tab since it opened, for "What went wrong just now?" (the frame may keep its own list: A.errors())
const ERRS = [];
addEventListener('error', e => { ERRS.push(String(e.message || 'Script error')); ERRS.splice(0, ERRS.length - 10); });
addEventListener('unhandledrejection', e => { const m = String(e.reason?.message || e.reason || ''); if (m) { ERRS.push(m); ERRS.splice(0, ERRS.length - 10); } });
// the page someone came from before Help: kept here while this module is loaded, else the frame's A.prevHash
let FROM = '';
addEventListener('hashchange', e => { const old = '#' + (String(e.oldURL || '').split('#')[1] || ''); if (old.length > 2 && !/^#\/help(\/|$)/.test(old)) FROM = old.split('?')[0]; });
// the ticket marker Help ends a reply with is read by the server; people never see it, not even half-written
const TICKET_RE = /\[\[ticket\]\][\s\S]*?(\[\[\/ticket\]\]|$)/gi;
const shown = s => { s = String(s || '').replace(TICKET_RE, ''); const k = s.lastIndexOf('['); if (k >= 0 && s.length - k < 11 && '[[ticket]]'.startsWith(s.slice(k).toLowerCase())) s = s.slice(0, k); return s.trim(); };
// a page Help names is a button that opens that page; any other link shows as its plain words (a reply never leads out)
const html = s => md(shown(s)).replace(/<a\b[^>]*href="(#\/[^"]*)"[^>]*>([\s\S]*?)<\/a>/gi, (m, h, l) => `<button type="button" class="hp-go" data-go="${h}">${icon('forward')}<span>${l.replace(/<[^>]+>/g, '')}</span></button>`)
  .replace(/<a\b[^>]*>([\s\S]*?)<\/a>/gi, (m, l) => `<span>${l.replace(/<[^>]+>/g, ' ').trim()}</span>`).replace(/<img\b[^>]*>/gi, '');

// ---------------------------------------------------------------- tickets in words (tested on their own)
// what happens to a ticket, for the person who sent it
export const ticketSays = t => (t.status === 'resolved' ? `An admin resolved it${t.resolvedAt ? ' on ' + dm(t.resolvedAt) : ''}` : 'Waiting for an admin');
// "One waits for an admin, and one is resolved."
export function ticketsSay(list) {
  const done = list.filter(t => t.status === 'resolved').length, open = list.length - done;
  const o = open ? `${words(open)} ${open === 1 ? 'waits' : 'wait'} for an admin` : '', d = done ? `${open ? wordsLow(done) : words(done)} ${done === 1 ? 'is' : 'are'} resolved` : '';
  return o || d ? [o, d].filter(Boolean).join(', and ') : 'None yet';
}
// each fact about a ticket is its own small line: their words, what Help checked, where it came from
export function ticketFacts(t) {
  const c = alone(t.checked), n = t.count || 1, from = t.page && !/^\(/.test(t.page) ? ` from ${t.page}` : '';   // "(opened Help directly)" is no page
  return [t.said && `“${String(t.said).trim()}”`,
    // Help writes "the schedule log and the key" or a sentence of its own; only the first reads on after "Help checked"
    c && (/^[a-z]/.test(c) ? 'Help checked ' + c : 'What Help checked: ' + c),
    n > 1 ? alone(`Sent ${n} times${from}`) : from && alone('Sent' + from),
    t.later && 'Put off until tomorrow'].filter(Boolean);
}
// the key a ticket is about: only one the service refused, and only when the ticket names it or its service. Never a guess
export function ticketKey(t, keys) {
  const say = [t.what, t.error, t.checked].filter(Boolean).join(' ').toLowerCase(); if (causeOf(say) !== 'key') return null;
  const parts = k => String(k.name || '').toLowerCase().split('_').filter(w => w.length > 2 && !/^(api|key|token|secret|the)$/.test(w));
  const hit = (keys || []).filter(k => k.status === 'rejected' && (k.agents || []).length && ((k.service && say.includes(String(k.service).toLowerCase())) || parts(k).some(w => say.includes(w))));
  return hit.length === 1 ? hit[0] : null;
}

export async function render(A, r, el) {
  await A.css('help');
  if (r.arg[0] === 'admin' && A.isAdmin()) return admin(A, r, el);
  return conversation(A, r, el);
}

// ---------------------------------------------------------------- the conversation
async function conversation(A, r, el) {
  const from = A.prevHash || FROM;
  let st = null, turns = [], running = false, abort = null, draft = '';
  const pageOf = h => { const p = String(h || '').replace(/^#\/?/, '').split('/'); const s = A.sections().find(x => x.id === p[0]); if (!s) return ''; if (!s.pages) return s.label; const g = s.pages.find(x => x.id === p[1]) || s.pages[0]; return s.label + ', ' + g.label; };
  el.innerHTML = `<div class="hp">
    <section class="hp-main"><div class="hp-fold" id="hpFold"></div><div class="hp-scroll" id="hpScroll"><div class="hp-in">${head('Ask about anything in aqeelOS', 'When Help cannot fix it, your question goes to the admins', 'Help knows every page and reads the last errors. When it cannot fix something, it sends a ticket to the admins, and you see the answer here.')}<div class="hp-thread" id="hpThread">${skLines(5)}</div></div></div>
      <div class="hp-comp-wrap"><div class="hp-tip" id="hpTip"></div>
        <form class="hp-comp" id="hpComp"><textarea id="hpMsg" rows="1" placeholder="Message Help" aria-label="Message Help"></textarea>
          <div class="hp-comp-bar"><span id="hpAsk"></span><span class="hp-grow"></span><small class="hp-keys">Enter sends</small><button class="hp-send" type="submit" id="hpSend" aria-label="Send">${icon('up')}</button></div></form>
      </div></section>
    <aside class="hp-side" aria-label="Your tickets"><div class="hp-side-in" id="hpSide">${skLines(4)}</div></aside></div>`;
  const $ = s => el.querySelector(s);
  const ta = $('#hpMsg'), send = $('#hpSend');

  const drawBar = () => {
    // admins have no daily limit, so they see no count; New Conversation is the page's one action
    const left = !A.isAdmin() && st && st.left != null && st.limit ? `${st.left} of ${st.limit} left today` : '';
    const ready = st && st.ready !== false && !st.err;
    // Tickets stands beside New Conversation, not behind three dots; on a phone both are in the bar's menu
    A.bar(`${left ? `<span class="bar-note num">${esc(left)}</span>` : ''}${A.isAdmin() ? btn('Tickets', { icon: 'mail', href: '#/help/admin', attrs: `aria-label="Tickets and settings"${A.phone() ? '' : ' data-keep-wide'}` }) : ''}${ready ? btn('New Conversation', { icon: 'plus', act: 'hp-new', attrs: `data-main${!turns.length || running ? ' disabled' : ''}` }) : ''}`)
      .querySelector('[data-act="hp-new"]')?.addEventListener('click', fresh);
  };
  const drawSide = () => {
    const tk = st?.tickets || [];
    const list = `<ul class="hp-tks">${tk.slice(0, 12).map(t => `<li><span class="two"><span>${esc(t.what)}</span><small>${esc(ticketSays(t))}</small>${t.answer ? `<small class="hp-ans">“${esc(t.answer)}”</small>` : ''}</span>${t.status === 'resolved' ? tag('Resolved', 'pos') : tag('Sent', 'blue')}</li>`).join('')}</ul>`;
    $('#hpSide').innerHTML = `<p class="hp-label">Your tickets</p>${tk.length ? list : '<p class="hp-none">No tickets yet. Help sends one when something needs an admin.</p>'}`;
    const was = $('#hpFold details')?.open; $('#hpFold').innerHTML = tk.length ? fold('Your tickets', ticketsSay(tk), list, { open: was }) : '';
  };

  const ticketHtml = x => {
    if (x.error) return `<div class="hp-ticket bad">${icon('warn')}<div><b>No ticket sent</b><small>${x.error === 'limit' ? 'You already sent today’s tickets. Tell an admin directly.' : 'Help’s ticket could not be read. Ask it again in other words.'}</small></div></div>`;
    const t = x.ticket || {}, ok = t.status === 'resolved';
    return `<div class="hp-ticket${ok ? ' ok' : ''}">${icon(ok ? 'check' : 'up')}<div><b>${ok ? esc(t.what || 'Ticket resolved') : x.dup ? 'The admins already have this ticket' : 'Ticket sent to the admins'}</b><small>${ok ? esc(ticketSays(t)) : esc(sentence(t.what)) + ' Waiting for an admin.'}</small></div>${ok ? tag('Resolved', 'pos') : tag('Sent', 'blue')}</div>`;
  };
  const itemHtml = (t, last) => {
    if (t.role === 'user') return `<div class="hp-msg me"><div class="hp-bub">${esc(t.text).replace(/\n/g, '<br>')}</div></div>`;
    if (t.role === 'notice') return `<div class="hp-notice">${icon('check')}<span>${esc(t.text)}${t.answer ? `<span class="hp-ans">The admin wrote: “${esc(t.answer)}”</span>` : ''}</span>${t.at ? `<small class="num">${esc(whenLong(t.at))}</small>` : ''}</div>`;
    const txt = shown(t.text), busy = running && last && !t.error;
    const body = txt ? `<div class="hp-text md">${html(t.text)}</div>` : busy ? `<div class="hp-working">${working(16)}<span>Help is reading the page and the logs</span><button class="btn btn-sm" type="button" data-act="hp-stop">${icon('stop')}<span>Stop</span></button></div>` : '';
    const err = t.error ? `<div class="hp-err">${icon('warn')}<span>${esc(t.error)}</span>${last && !t.limit ? `<button class="btn" type="button" data-act="hp-retry">Try Again</button>` : ''}</div>` : '';
    return `<div class="hp-msg ai">${HELP_AV}<div class="hp-body"><div class="hp-who"><b>Help</b>${t.at ? `<small class="num">${esc(clock(t.at))}</small>` : ''}</div>${body}${err}${t.ticket ? ticketHtml(t.ticket) : ''}</div></div>`;
  };
  const emptyHtml = () => {
    if (st && st.err) return `<div class="hp-empty">${failBox('Help', st.err)}</div>`;
    if (st && st.ready === false) return `<div class="hp-empty">${empty('Help is not ready yet', esc(st.why || 'An admin turns it on in Help, Tickets and settings'), 'note')}</div>`;
    return `<p class="hp-start">Ask in your own words, like “Why did my schedule not run?” Help answers from this aqeelOS</p>`;
  };
  const paint = jump => {
    const th = $('#hpThread'), sc = $('#hpScroll'); if (!th) return;
    const atEnd = sc.scrollHeight - sc.scrollTop - sc.clientHeight < 120;
    th.innerHTML = turns.length ? turns.map((t, i) => itemHtml(t, i === turns.length - 1)).join('') : emptyHtml();
    el.querySelector('.hp').classList.toggle('has-turns', turns.length > 0);
    if (jump || atEnd) sc.scrollTop = sc.scrollHeight;
    composer();
  };
  // nothing typed, nothing to send: the button waits for the first word, and stays Stop while Help answers
  const sendable = off => { send.disabled = !running && (!!off || !ta.value.trim()); };
  const composer = () => {
    const out = st && st.left === 0 && !running, off = !st || st.ready === false || st.err || out;
    ta.disabled = !!off; sendable(off);
    send.innerHTML = icon(running ? 'stop' : 'up'); send.setAttribute('aria-label', running ? 'Stop' : 'Send'); send.classList.toggle('stop', running);
    $('#hpAsk').innerHTML = !running && !off ? `<button class="hp-chip" type="button" data-ask="What went wrong just now?">${icon('sparkle')}<span>What went wrong just now?</span></button>` : '';
    $('#hpTip').innerHTML = out ? `<p class="note cau">${icon('warn')}<span>You used today’s ${st.limit} messages. Tell an admin directly, or ask again tomorrow.</span></p>` : '';
    drawBar();
  };

  async function load() {
    try {
      const d = await A.ui('/help/state'); if (!r.alive()) return;
      st = d; A.helpNew?.(false);   // reading it marks it read
      if (!running) {
        const seen = d.seenBefore || 0, h = (d.turns || []).map(t => ({ ...t }));
        // a ticket sits under the reply that sent it (the closest one before); notices from admins where they happened
        for (const t of d.tickets || []) { const ai = [...h].reverse().find(x => x.role === 'ai' && (x.at || 0) <= t.at / 1000 + 10); if (ai && !ai.ticket) ai.ticket = { ticket: t }; }
        const nts = (d.notices || []).filter(n => (d.session && h.length ? n.at / 1000 >= (h[0].at || 0) : n.at > seen)).map(n => ({ role: 'notice', text: n.text, answer: n.answer, at: n.at / 1000 }));
        turns = [...h, ...nts].sort((a, b) => (a.at || 0) - (b.at || 0));
      }
    } catch (e) { if (!r.alive()) return; st = { ready: false, err: e, tickets: [] }; }
    drawSide(); paint(true);
  }

  async function go(text) {
    text = String(text ?? ta.value).trim(); if (!text || running || !st || st.ready === false) return;
    ta.value = ''; draft = ''; fit();
    const ai = { role: 'ai', text: '', at: Date.now() / 1000 };
    turns.push({ role: 'user', text, at: Date.now() / 1000 }, ai); running = true; paint(true);
    const ctl = new AbortController(); abort = ctl;
    try {
      const res = await A.api('/ui/help/send', { raw: true, signal: ctl.signal, body: { text, page: from || '(opened Help directly)', pageName: from ? pageOf(from) : '', agent: 'default', errors: (A.errors?.() || ERRS).slice(-5) } });
      await readStream(res, e => {
        switch (e.type) {
          case 'aqeelos.help': if (st) { st.left = e.left; st.session = e.session; } break;
          case 'assistant.delta': ai.text += e.delta || e.text || ''; break;
          case 'assistant.completed': { const c = typeof e.content === 'string' ? e.content : Array.isArray(e.content) ? e.content.map(x => x.text || '').join('') : ''; if (c && c.length >= ai.text.length) ai.text = c; break; }
          case 'run.failed': ai.error = e.error?.message || e.error || 'Help stopped with an error'; break;
          case 'run.cancelled': case 'run.interrupted': ai.text += (ai.text ? '\n\n' : '') + '*Stopped.*'; break;
          case 'aqeelos.ticket': ai.ticket = e; if (e.ticket) { A.toast(e.dup ? 'The admins already have this ticket' : 'Ticket sent to the admins'); const l = st?.tickets; if (l && !l.some(x => x.id === e.ticket.id)) { l.unshift(e.ticket); drawSide(); } } break;
        }
        if (r.alive()) paint();
      });
    } catch (e) {
      if (e.name !== 'AbortError') {
        let d = {}; try { d = JSON.parse(e.body || e.message); } catch { /* plain words */ }
        ai.error = d.error || (/network|failed to fetch|load failed/i.test(e.message || '') ? 'Help could not reach aqeelOS. Check the connection, then try again.' : 'Help could not answer, because ' + String(e.message || 'the model did not reply').replace(/^[A-Z]/, c => c.toLowerCase()).replace(/\.?$/, '.'));
        ai.limit = !!d.limit; if (d.limit && st) st.left = 0;
      }
    } finally { if (!ai.text && !ai.error && ctl.signal.aborted) ai.text = '*Stopped.*'; running = false; abort = null; if (r.alive()) paint(); }
  }
  async function stop() { if (!running) return; const a = abort; try { await A.ui('/help/stop', { method: 'POST' }); } catch { /* the stream ends anyway */ } setTimeout(() => { if (abort === a) a?.abort(); }, 1500); }
  async function fresh() {
    if (running) return A.toast('Wait for the answer to finish, or stop it first', 'neg');
    if (r.page?.id || r.arg.length) return A.go('#/help');
    const res = await A.act(null, () => A.ui('/help/new', { method: 'POST' }), 'New conversation');
    if (res === undefined) return; turns = []; if (st) st.session = null; paint(true); ta.focus();
  }
  const fit = () => { ta.style.height = 'auto'; ta.style.height = Math.min(ta.scrollHeight, 200) + 'px'; };
  ta.addEventListener('input', () => { draft = ta.value; fit(); sendable(ta.disabled); });
  ta.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); go(); } if (e.key === 'Escape' && running) { e.preventDefault(); stop(); } });
  $('#hpComp').addEventListener('submit', e => { e.preventDefault(); running ? stop() : go(); });
  el.addEventListener('click', e => {
    const g = e.target.closest('[data-go]'); if (g) { A.go(g.dataset.go); return; }
    const k = e.target.closest('[data-ask]'); if (k) { go(k.dataset.ask); return; }
    if (e.target.closest('[data-act="hp-stop"]')) { stop(); return; }
    if (e.target.closest('[data-act="hp-retry"]')) { const u = [...turns].reverse().find(t => t.role === 'user'); if (!u || running) return; turns.splice(turns.lastIndexOf(u)); go(u.text); }
  });
  A.crumb();
  const mq = matchMedia('(max-width: 640px)'), again = () => drawBar(); mq.addEventListener('change', again);
  drawBar(); await load();
  if (matchMedia('(pointer:fine)').matches && !ta.disabled) ta.focus();
  return () => { mq.removeEventListener('change', again); abort?.abort(); };
}

// the engine's event stream: blank-line separated "data:" lines with JSON
async function readStream(res, on) {
  const rd = res.body.getReader(), dec = new TextDecoder(); let buf = '';
  for (;;) {
    const { value, done } = await rd.read(); if (done) break; buf += dec.decode(value, { stream: true }); let i;
    while ((i = buf.search(/\r?\n\r?\n/)) >= 0) {
      const raw = buf.slice(0, i); buf = buf.slice(i).replace(/^\r?\n\r?\n/, ''); let ev = 'message', data = '';
      for (const line of raw.split(/\r?\n/)) { if (line.startsWith(':')) continue; if (line.startsWith('event:')) ev = line.slice(6).trim(); else if (line.startsWith('data:')) data += line.slice(5).trimStart(); }
      if (!data) continue; let d; try { d = JSON.parse(data); } catch { d = { text: data }; } on({ type: d.type || ev, ...d });
    }
  }
}

// ---------------------------------------------------------------- admins: tickets and settings
async function admin(A, r, el) {
  document.documentElement.classList.remove('full');   // this view scrolls like any page
  A.crumb('Tickets and settings');
  // on a phone the way back stands in the page, under its heading; the bar keeps the title and the bell
  const back = btn('Conversation', { icon: 'chat', href: '#/help' });
  A.bar(A.phone() ? '' : back);
  el.innerHTML = skHead() + `<div class="wide-l"><div class="stack"><div class="card">${skLines(5)}</div><div class="card">${skLines(4)}</div></div><div class="stack"></div></div>`;
  let items = [], keys = [], set = null, setErr = null, report = null, redact = true, making = false;
  const load = async () => {
    const [tk, s] = await Promise.all([A.ui('/help/tickets').catch(e => ({ err: e })), A.ui('/help/settings').catch(e => { setErr = e; return null; })]);
    if (!r.alive()) return false;
    if (tk.err) { el.innerHTML = failBox('the tickets', tk.err); return false; }
    items = tk.items || []; set = s;
    // a ticket about a key gets Replace Key when the service refused exactly the key it names; without the list there is no button
    keys = items.some(t => causeOf([t.what, t.error, t.checked].filter(Boolean).join(' ')) === 'key') ? await A.ui('/keys/identity').then(j => j.items || [], () => []) : [];
    return r.alive();
  };
  const open = () => items.filter(t => !t.later);
  const sentAt = t => { const d = new Date(t.at); return Date.now() - d < 864e5 ? clock(t.at) : dm(t.at) + ', ' + clock(t.at); };
  const modelName = (s, prov, id) => { for (const p of s.providers || []) { const m = (p.models || []).find(x => (x.id || x) === id && (!prov || p.slug === prov)); if (m) return m.label || m.id || m; } return id || ''; };
  const draw = () => {
    const n = open().length;
    const fix = t => { const k = ticketKey(t, keys), ag = k && (k.agents.find(i => A.agents.includes(i)) || k.agents[0]); return k ? { ...keyFix(A, ag, t.what), attrs: keyFix(A, ag, t.what).attrs + ` data-key="${esc(k.name)}"` } : null; };
    const at = t => `data-id="${esc(t.id)}"`, who = t => t.who || 'Someone';
    const later = (t, cls) => (t.later ? '' : btn('Not Now', { kind: 'ghost', cls, attrs: 'data-ha="later" ' + at(t) })), done = (t, cls) => btn('Resolve', { cls, attrs: 'data-ha="done" ' + at(t) });
    const list = A.phone()
      ? `<div class="rows">${items.map(t => prow({ pic: avatar(who(t), who(t), 32), name: esc(t.what), lines: [`${who(t)}, ${sentAt(t)}`, ...ticketFacts(t)].map(esc), acts: fixBtn(fix(t), true) + done(t) + later(t), attrs: t.later ? 'data-later' : '' })).join('')}</div>`
      : table([{ l: 'From' }, { l: 'Ticket' }, { l: 'Sent', w: 104 }, { l: '', end: 1, w: 272 }], items.map(t => ({ cls: 'hp-tr' + (t.later ? ' hp-later' : ''), c: [
        `<span class="who">${avatar(who(t), who(t), 24)}<span>${esc(who(t))}</span></span>`,
        { h: `<span class="two"><span>${esc(t.what)}</span>${ticketFacts(t).map(l => `<small>${esc(l)}</small>`).join('')}</span>` },
        `<span class="num">${esc(sentAt(t))}</span>`,
        `<span class="hp-acts">${later(t, 'btn-sm')}${done(t, 'btn-sm')}${fixBtn(fix(t), true, 'btn-sm')}</span>`] })));
    const tkCard = card('Open tickets', items.length ? list : empty('No open tickets', 'New tickets from Help show here and on the bell', 'check', 'pos'), { flush: true, foot: items.length ? '<span>Not Now hides a ticket until tomorrow</span>' : '' });
    const setCard = set ? card('Help settings', `<div class="hp-rows">
        <div class="hp-row"><span class="hp-k">Help model</span><div class="hp-v"><button class="btn" type="button" id="hsModel" aria-haspopup="menu">${(set.model && brandLogo([set.model, set.provider], 16, false)) || icon('sparkle')}<span>${esc(set.model ? modelName(set, set.provider, set.model) : 'The main agent’s model')}</span>${icon('down', 'chev')}</button>
          <small>${set.model ? 'Everyone uses this model, whatever their role' : `${esc(A.agentName('default'))}’s model answers${set.fallback?.model ? ', now ' + esc(modelName(set, set.fallback.provider, set.fallback.model)) : ''}`}</small></div></div>
        <div class="hp-row"><span class="hp-k">Messages a day</span><div class="hp-v"><button class="btn" type="button" id="hsLimit" aria-haspopup="menu"><span>${esc(set.limit)} per person</span>${icon('down', 'chev')}</button><small>Admins have no limit. The count starts again at midnight.</small></div></div>
        <div class="hp-row"><span class="hp-k">Tickets a day</span><div class="hp-v"><span>${esc(set.ticketsPerDay || 5)} per person</span><small>Help sends at most this many tickets for one person a day</small></div></div>
      </div>`) : setErr ? failBox('the Help settings', setErr) : '';
    const repCard = card('Share a support report', `<div class="hp-rows">
        <div class="hp-row"><span class="hp-k">What it holds</span><div class="hp-v"><span>The logs of the last few hours, the settings and every version. It goes to whoever helps you.</span></div></div>
        <div class="hp-row"><span class="hp-k">Hide keys</span><div class="hp-v hp-inline"><span>Keys and passwords are blanked out before upload</span>${toggle(redact, 'id="hsRedact"', 'Hide keys')}</div></div>
        <div class="hp-row"><span class="hp-k">Link</span><div class="hp-v"><span>It deletes itself after 6 hours</span><small>Anyone with the link can read the report until then</small></div></div>
      </div>`, { foot: `<span></span>${btn(making ? 'Making the Report' : 'Make Report', { act: 'hs-report', attrs: making ? 'disabled' : '' })}` });
    const out = report ? card('The report is uploaded', `${Object.entries(report.urls || {}).map(([l, u]) => `<div class="hp-link"><span class="hp-k">${esc(l)}</span><code>${esc(u)}</code><button class="icbtn" type="button" data-copy="${esc(u)}" aria-label="Copy the link">${icon('copy')}</button></div>`).join('')}
        <p class="card-note">It deletes itself in ${Math.max(1, Math.round((report.auto_delete_seconds || 21600) / 3600))} hours.${report.redacted ? ' Keys are hidden.' : ' Keys are not hidden.'}</p>`) : '';
    el.innerHTML = head(n ? `${plural(n, 'ticket')} ${n === 1 ? 'waits' : 'wait'} for an admin` : 'No ticket waits for an admin', '',
      'People send tickets from Help when it cannot fix something. Resolve one when it is done, and the sender sees it in Help.')
      + (A.phone() ? `<div class="hp-back">${back}</div>` : '')
      + (out ? `<div class="wide-l"><div class="stack">${tkCard}${setCard}${repCard}</div><div class="stack">${out}</div></div>` : `<div class="stack">${tkCard}${setCard}${repCard}</div>`);
    A.wire(el);
  };
  if (!(await load())) return;
  draw();
  const saveSet = async (body, msg) => { const res = await A.act(null, () => A.ui('/help/settings', { method: 'PUT', body }), msg); if (res === undefined) return; set = await A.ui('/help/settings').catch(() => set); if (r.alive()) draw(); };
  el.addEventListener('click', async e => {
    const h = e.target.closest('[data-ha]');
    if (h) {
      const t = items.find(x => x.id === h.dataset.id); if (!t) return;
      const decide = (body, msg) => A.act(h, () => A.ui('/help/tickets/decide', { body: { id: t.id, ...body } }), msg);
      let res;
      if (h.dataset.ha === 'later') res = await decide({ how: 'later' }, 'Put off until tomorrow');
      else {
        // Resolve asks once, with room for an answer in the admin's own words. If it could not be saved, the words are still there
        const who = t.who || 'the sender'; let answer = '';
        for (;;) {
          const v = await A.form({ title: 'Resolve this ticket?', sub: `${sentence(t.what)} ${who.replace(/^./, c => c.toUpperCase())} sees it in Help as resolved.`, fields: [{ name: 'answer', label: `Answer for ${who}, if you want to add one`, type: 'textarea', rows: 3, value: answer, placeholder: `Say what you did, or what ${who} should do next` }], yes: 'Resolve' });
          if (!v) return; answer = v.answer.trim();
          res = await decide({ how: 'done', ...(answer ? { answer } : {}) }, answer ? `Resolved. ${who.replace(/^./, c => c.toUpperCase())} sees your answer in Help.` : 'Resolved. They see it in Help.');
          if (res !== undefined || !answer) break;
        }
      }
      if (res !== undefined && await load()) draw(); return;
    }
    if (e.target.closest('#hsModel')) {
      const b = e.target.closest('#hsModel');
      A.popover(b, [{ head: 'Help model' }, { label: 'The main agent’s model', on: !set.model, run: () => saveSet({ model: '', provider: '' }, 'Help uses the main agent’s model') },
        ...(set.providers || []).flatMap(p => ['-', { head: p.name }, ...(p.models || []).map(m => { const id = m.id || m; const lg = brandLogo([id, p.slug, p.name], 16, false); return { label: m.label || id, ...(lg ? { av: lg } : { icon: 'sparkle' }), on: set.model === id && set.provider === p.slug, run: () => saveSet({ model: id, provider: p.slug }, 'Help uses ' + (m.label || id) + ' now') }; })])], { alignLeft: true });
      return;
    }
    if (e.target.closest('#hsLimit')) {
      A.popover(e.target.closest('#hsLimit'), (set.limits || []).map(n => ({ label: n + ' per person', on: n === set.limit, run: () => saveSet({ limit: n }, 'Help allows ' + n + ' messages a day') })), { alignLeft: true });
      return;
    }
    if (e.target.closest('#hsRedact')) { redact = !redact; e.target.closest('#hsRedact').setAttribute('aria-checked', redact); return; }
    const c = e.target.closest('[data-copy]');
    if (c) { try { await navigator.clipboard.writeText(c.dataset.copy); A.toast('Link copied'); } catch { A.toast('The browser did not allow copying', 'neg'); } return; }
    if (e.target.closest('[data-act="hs-report"]')) {
      if (!redact && !(await A.confirm({ title: 'Upload without hiding keys?', body: 'Keys and passwords in the logs would be readable by anyone with the link', yes: 'Upload Anyway', no: 'Cancel' }))) return;
      making = true; draw();
      const res = await A.act(null, () => A.h('/ops/debug-share', 'default', { body: { redact, lines: 200 } }), 'The report is uploaded');
      making = false; if (res !== undefined) report = res; if (r.alive()) draw();
    }
  });
}
