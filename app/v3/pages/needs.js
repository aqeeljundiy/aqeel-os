// What needs a person, said once for every page (boards "05 Before and After", approved 23 Dec 2026): the reason in one or
// two sentences and the one button that repairs it. Agents, Schedules, Runs and the menu counts all read it here, so the
// same problem never has two names or two buttons. Each problem is counted once, on the page that fixes it.
// Reasons come from what the server already sends: the engine's /status, /ui/health/agents (each problem has a kind) and a
// schedule's last_error. Nothing is guessed: with no known repair the button opens the page that shows more.
import { icon } from '../icons.js';
import { esc, wordsLow, dm, t as tms, alone, sentence } from '../fmt.js';
import { btn, tag } from '../ui.js';
import { dot } from './lib.js';
import { agentState, channels, ownPlatforms, platformName } from './box-lib.js';

const cap = s => String(s || '').replace(/^./, c => c.toUpperCase());
// inside a sentence: "Weekly report" reads "weekly report", "SEO report" and "CPL check" stay as they are
export const low = s => String(s || '').replace(/^[A-Z](?=[a-z\s])/, c => c.toLowerCase());
// "[Client reports] Weekly report" is filed under Client reports; the folder is not part of its name
const bare = n => String(n || '').replace(/^\s*\[[^\]]*\]\s*/, '').trim();
const day0 = v => { const d = new Date(v); d.setHours(0, 0, 0, 0); return d.getTime(); };
// when something went wrong, inside a sentence: "today", "yesterday", "on Monday", "on 12 Dec"
export function onDay(v, now = Date.now()) {
  const d = tms(v); if (!isFinite(d)) return '';
  const k = Math.round((day0(now) - day0(d)) / 864e5);
  return k <= 0 ? 'today' : k === 1 ? 'yesterday' : k < 7 ? 'on ' + ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'][new Date(d).getDay()] : 'on ' + dm(d);
}
// what a failure's own words ask for: a new key, a sign-in, or neither
export function causeOf(text) {
  const s = String(text || '');
  if (/\bkeys?\b[^.]*\b(expired|rejected|invalid|revoked|refused|not valid)\b|\b(expired|rejected|invalid|revoked|incorrect)\b[^.]{0,30}\bkeys?\b/i.test(s)) return 'key';
  if (/\bsign(ed|ing)?[ -]?(in|out)\b|\blog(ged|ging)?[ -]?(in|out)\b|\bre-?auth|\bunauthori[sz]ed\b|\btoken\b[^.]*\b(expired|revoked|invalid)\b/i.test(s)) return 'signin';
  return '';
}
const AI = /\b(claude|anthropic|openai|chatgpt|codex|gemini|openrouter|ai account|model)\b/i;
// a schedule whose last run failed and that is still on; one that is running again is not a problem while it runs
export const failedNow = j => j.enabled !== false && j.state !== 'paused' && j.state !== 'running' && (j.last_status === 'error' || !!j.last_error || j.state === 'error');

// a failed schedule in words, the same on Agents, Schedules, Runs and its own page: "The weekly report failed on Monday."
export const failedTitle = (name, at) => `The ${low(bare(name) || 'schedule').replace(/\.$/, '')} failed ${onDay(at) || 'last time'}`;
// its own words, then what to do about it when a key or a sign-in is the cause
export const failedText = error => { const c = causeOf(error), s = String(error || '').trim(); return alone(`${s ? dot(cap(s)) : 'Its log says why.'}${c === 'key' ? ' Replace the key, then run it again.' : c === 'signin' ? ' Sign in again, then run it again.' : ''}`); };
// run a schedule again from any of these buttons: data-job="<agent>|<id>"
export const runAgain = (A, b) => { const [a, id] = b.dataset.job.split('|'); return A.act(b, () => A.h(`/cron/jobs/${encodeURIComponent(id)}/trigger`, a, { body: {} }), 'It runs again now. The result goes where it always goes.'); };

// where the repairs live, so every page's button opens the thing itself: Replace Key (a panel on the page you are on, key-panel.js),
// an AI account's sign-in panel, a connection's own panel, and the errors of one agent's log
export const keyFix = (A, agent, error = '', job = '') => ({ label: 'Replace Key', href: A.href('system', 'keys', agent, 'replace'), attrs: `data-replace="${esc(agent)}" data-why="${esc(String(error || '').slice(0, 400))}"${job ? ` data-again="${esc(agent + '|' + job)}"` : ''}` });
export const accountHref = (A, id) => A.href('models', 'accounts', 'signin', id);
export const loginHref = (A, id) => (id ? A.href('abilities', 'logins', 'open', id) : A.href('abilities', 'logins'));
export const logHref = (A, id) => A.href('system', 'logs', id, 'errors');

// the repair of a failed schedule: { label, href } or { label, act, attrs }
export function scheduleFix(A, agent, id, error) {
  const c = causeOf(error), again = { label: 'Run Again', act: 'nd-run', attrs: `data-job="${esc(agent + '|' + id)}"` };
  if (c === 'key' && A.can('system/keys')) return [keyFix(A, agent, error, id), again];
  if (c === 'signin' && AI.test(error) && A.can('models')) return [{ label: 'Sign In Again', href: accountHref(A) }, again];
  if (c === 'signin' && A.can('abilities/logins')) return [{ label: 'Sign In Again', href: A.href('abilities', 'logins') }, again];
  return [again];
}
const reconnect = (A, id, pf) => (A.can('channels/channels') ? { label: 'Reconnect', href: A.href('channels', 'channels', 'add', pf, id) } : null);
const restart = (A, id) => (A.isAdmin() ? { label: 'Restart', act: 'nd-restart', attrs: `data-ag="${esc(id)}"` } : null);

// ---------- why an engine did not start: its own log's last word about it ----------
// "... ERROR gateway: The engine could not start: the config file has a mistake on line 41." gives "Its settings file has a mistake on line 41."
// A line that is long, holds a path or looks like it holds a key is not repeated here: the log itself is one button away.
export function startReason(lines) {
  let best = null;
  for (const l of lines || []) {
    const m = /(?:could not|couldn.t|cannot|can.t|failed to) start\b[^:]*:\s*(.+)$/i.exec(String(l)); if (!m) continue;
    const at = Date.parse(String(l).slice(0, 19).replace(' ', 'T')) || 0;
    if (!best || at >= best.at) best = { at, say: m[1].trim() };
  }
  if (!best || best.say.length > 140 || /[A-Za-z0-9_-]{24,}|[/\\{}<>]|\bsk-|\btoken=/i.test(best.say)) return '';
  return alone(cap(best.say.replace(/\bconfig(uration)? file\b/gi, 'settings file').replace(/^the settings file/i, 'its settings file')));
}
// { agent: reason } for the agents that could not start; an agent whose log does not say why is left out
export async function startReasons(A, st) {
  const l = A.agents.filter(a => agentState(st[a]).label === 'Could not start'), out = {};
  await Promise.all(l.map(async a => { const j = await A.h('/logs', a, { q: { file: 'errors', lines: 100 } }).catch(() => null), s = startReason(j?.lines); if (s) out[a] = s; }));
  return out;
}

// why one agent needs you, or null: { tag, tone, say, fix }. eng is its raw /status, health its row of /ui/health/agents,
// setup its row of /ui/agent-setup with the words for it
// someone the agent is only shared with for chatting cannot repair it: they read who can, and get no button that leads nowhere
export function agentNeed(A, id, x) {
  const n = needOf(A, id, x); if (!n) return n;
  if (n.fix?.act !== 'nd-ask' && !A.isAdmin() && !['edit', 'owner'].includes(A.me?.agents?.[id])) n.fix = null;
  return n.fix || A.isAdmin() ? n : { ...n, say: sentence(n.say) + ' An admin can repair it.' };
}
function needOf(A, id, { eng, health, setup, setupSay, why }) {
  const s = agentState(eng), probs = health?.problems || [];
  // what else is wrong with it, so one reason never hides another
  const more = n => (n > 0 && A.isAdmin() ? ` ${cap(wordsLow(n))} more ${n === 1 ? 'problem is' : 'problems are'} on Health.` : '');
  if (s.needs && !s.run) {
    if (!eng) return { tag: 'Not answering', tone: 'neg', say: 'It does not answer', fix: { label: 'Try Again', act: 'nd-ask', attrs: `data-retry="${esc(id)}"` } };
    if (s.label === 'Could not start') return { tag: s.label, tone: 'neg', say: (why ? `${sentence(why)} It cannot start, so nobody can chat with it.` : 'It cannot start, so nobody can chat with it. Its log says why.') + more(probs.length), fix: A.can('system/logs') ? { label: 'Open the Log', href: logHref(A, id) } : null };
    return { tag: s.label, tone: s.tone, say: 'It stopped responding. A restart usually sets it right.' + more(probs.length), fix: restart(A, id) };
  }
  if ((setup?.failed || []).length) return { tag: 'Setup not finished', tone: 'cau', say: setupSay, fix: { label: 'Finish Setup', act: 'nd-finish', attrs: `data-finish="${esc(id)}"` } };
  if (s.needs) {
    const raw = ownPlatforms(eng).filter(([, v]) => (v?.state || v) !== 'connected').map(([k]) => k), off = channels(eng).off.map(n => (n === 'web' ? 'The web chat' : cap(n)));
    if (raw.length) return { tag: raw.length === 1 ? `${cap(platformName(raw[0]))} is down` : s.label, tone: 'cau',
      say: `${off.length === 1 ? off[0] : off.slice(0, -1).join(', ') + ' and ' + off[off.length - 1]} ${off.length === 1 ? 'is' : 'are'} not connected, so messages sent there get no answer.` + more(probs.filter(p => p.kind !== 'channel').length),
      fix: /^(api_server|webhook)$/.test(raw[0]) ? restart(A, id) : reconnect(A, id, raw[0]) };
    return { tag: s.label, tone: 'cau', say: 'It runs, but its engine reports trouble', fix: A.isAdmin() ? { label: 'Open Health', href: A.href('system', 'health') } : null };
  }
  const p = probs[0]; if (!p) return null;
  const rest = more(probs.length - 1);
  if (p.kind === 'schedule' && p.job) {
    return { tag: 'Schedule failed', tone: 'cau', say: `${sentence(failedTitle(p.job.name, p.job.at))} ${p.job.error ? sentence(cap(p.job.error)) : 'Its log says why.'}` + rest, fix: scheduleFix(A, id, p.job.id, p.job.error)[0] };
  }
  if (p.kind === 'channel') {
    const pf = p.channel?.id || '', n = cap(platformName(pf));
    return { tag: p.channel?.needs_link ? `${n} logged out` : `${n} is down`, tone: 'cau', say: `${n} is ${p.channel?.needs_link ? 'logged out' : 'not connected'}, so messages sent there get no answer.` + rest, fix: reconnect(A, id, pf) };
  }
  if (p.kind === 'signin') return { tag: 'Needs sign-in', tone: 'cau', say: alone(`${sentence(cap(p.title))} ${p.text ? sentence(p.text) : ''}${rest}`), fix: A.can('abilities/logins') ? { label: 'Sign In', href: A.href('abilities', 'logins') } : null };
  return { tag: 'Has a problem', tone: 'cau', say: alone(rest ? sentence(bare(p.title)) + rest : bare(p.title)), fix: A.isAdmin() ? { label: 'Open Health', href: A.href('system', 'health') } : null };
}

// ---------- the parts ----------
// a repair as a button; the first repair of a row is the dark one
export const fixBtn = (f, dark, cls = '') => (f ? btn(f.label, { kind: dark ? 'dark' : '', href: f.href, act: f.act, attrs: f.attrs, cls }) : '');
// the card on top of a page: what is wrong, why, and its buttons. rows: [{ tone: neg | cau, icon, title, text, acts: html }]
export const needCard = rows => (rows.length ? `<section class="card nd-card"><div class="rows">${rows.map(r => `<div class="r"><span class="nd-ic" data-tone="${r.tone}">${icon(r.icon || 'warn')}</span><span class="two"><span>${esc(r.title)}</span>${r.text ? `<small>${esc(r.text)}</small>` : ''}</span>${r.acts ? `<span class="nd-acts">${r.acts}</span>` : ''}</div>`).join('')}</div></section>` : '');
// a quiet notice at the foot of a page, with a command to copy
export const footNote = (text, cmd) => `<div class="nd-note">${icon('terminal')}<span>${esc(text)}</span><code>${esc(cmd)}</code><button class="btn" type="button" data-copy="${esc(cmd)}">${icon('copy')}<span>Copy</span></button></div>`;
export const groupTitle = t => `<h3 class="nd-t">${esc(t)}</h3>`;
export const needTag = n => tag(n.tag, n.tone);

// ---------- your chats that work right now or wait for your answer (GET /ui/chat/now): the menu's number on Chat and the list's two first groups ----------
export async function chatsNow(A) {
  const r = await A.ui('/chat/now').catch(() => null); if (!r || !Array.isArray(r.chats)) return null;
  A.setCount('chat', r.chats.filter(x => x.state === 'you').length, true);
  return r.chats;
}
// what a waiting chat asks, and what a working chat does, in the words its row shows
export const askWords = (ask, label) => ask === 'browser' ? 'It asks where to open a page' : ask === 'secret' ? `It asks for a secret${label ? ': ' + String(label).replace(/\.$/, '') : ''}` : 'It needs your yes to run a command';
export const stepWords = (now, step, total, tool) => { const w = String(now || tool || '').trim().replace(/[.\s]+$/, ''); return w ? w + (now && total > 1 ? `, step ${step} of ${total}` : '') : 'It is thinking'; };
