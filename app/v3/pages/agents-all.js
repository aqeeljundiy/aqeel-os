// "Everything of <agent>." (board "Agents", 23 Dec 2026): one card on an agent's page with what it has, each row a link to the
// page that holds it. Every count comes from what that page itself reads, so the two never disagree; one that does not
// load says so on its own row and the others stay. A row shows only to someone who may open its page.
// Data: /hapi/cron/jobs, /ui/connections, /hapi/skills, /ui/channels, the two notes files, /hapi/files, /ui/usage/ledger, /hapi/logs.
import { icon } from '../icons.js';
import { esc, words, wordsLow, listWords, sentence } from '../fmt.js';
import { btn } from '../ui.js';
import { arr } from './lib.js';
import { needCard, fixBtn, scheduleFix, failedNow, failedTitle, low, logHref } from './needs.js';
import { agentHome, workspace, readText, splitNotes, modelName, providerName } from './agents-lib.js';
import { platformName } from './box-lib.js';
import { refused } from './logins.js';
import { nice } from './keys.js';
import { money } from './system-lib.js';

const cap = s => String(s || '').replace(/^./, c => c.toUpperCase());
const bare = n => String(n || '').replace(/^\s*\[[^\]]*\]\s*/, '').trim().replace(/\.$/, '');
const base = a => String(a || '').split('--')[0];
const LINES = 500;

// ---------- the words of each row: { t, bad } from what its page read ----------
export function schedulesSay(jobs) {
  const n = jobs.length, bad = jobs.filter(failedNow);
  if (!n) return { t: 'None yet' };
  if (n === 1) return { t: bare(jobs[0].name) + (bad.length ? ', and it failed' : ''), bad: !!bad.length };
  return { t: words(n) + (!bad.length ? '' : bad.length === 1 ? `, and the ${low(bare(bad[0].name))} failed` : `, and ${wordsLow(bad.length)} failed`), bad: !!bad.length };
}
// skills have their own row, and Code belongs to people, not to an agent
export function connectionsSay(rows, id) {
  const mine = rows.filter(x => !['skill', 'code'].includes(x.kind) && x.type !== 'skill' && (x.owner === id || (x.users || []).some(u => u.id === id && u.level !== 'off')));
  const bad = mine.filter(x => !x.busy && (x.registered === false || x.status === 'signin' || refused(x)));
  const name = x => (x.type === 'key' ? 'The ' + nice(x.rawName || x.name) : cap(x.name));
  if (!mine.length) return { t: 'None of its own' };
  if (bad.length === 1) return { t: `${name(bad[0])} ${bad[0].status === 'signin' ? 'needs a new sign-in' : bad[0].registered === false ? 'waits for an OK' : 'is not working'}`, bad: true };
  if (bad.length) return { t: `${words(mine.length)}, and ${wordsLow(bad.length)} are not working`, bad: true };
  const names = mine.map(x => (x.type === 'key' ? nice(x.rawName || x.name) : cap(x.name)));
  return { t: names.length <= 3 ? cap(listWords(names)) : words(names.length) };
}
export function skillsSay(list) {
  const n = list.length, b = list.filter(s => s.broken || s.error).length, o = list.filter(s => s.enabled === false).length, is = k => (k === 1 ? 'is' : 'are');
  if (!n) return { t: 'None yet' };
  if (b) return { t: `${words(n)}. ${words(b)} ${is(b)} not working${o ? ` and ${wordsLow(o)} ${is(o)} off` : ''}`, bad: true };
  if (!o) return { t: `${words(n)} ${is(n)} on` };
  return { t: o === n ? `${words(n)}, and ${n === 1 ? 'it is' : 'all are'} off` : `${words(n - o)} ${is(n - o)} on, and ${wordsLow(o)} ${is(o)} off` };
}
export function channelsSay(list) {
  const name = c => c.name || cap(platformName(c.id)), bad = list.filter(c => !c.paused && ['startup_failed', 'fatal', 'retrying'].includes(c.state));
  if (!list.length) return { t: 'None yet' };
  if (bad.length === 1) return { t: `${name(bad[0])} is not connected`, bad: true };
  if (bad.length) return { t: `${listWords(bad.map(name))} are not connected`, bad: true };
  if (list.length === 1) return { t: [name(list[0]), list[0].account?.name].filter(Boolean).join(', ') + (list[0].paused ? ', paused' : '') };
  return { t: list.length <= 4 ? listWords(list.map(name)) : words(list.length) };
}
export const memorySay = (work, you) => ({ t: !work && !you ? 'No notes yet' : !you ? `${words(work)} about its work` : !work ? `${words(you)} about you` : `${words(work)} about its work, ${wordsLow(you)} about you` });
export const filesSay = n => ({ t: n ? `${words(n)} ${n === 1 ? 'item' : 'items'} in its workspace` : 'Its workspace is empty' });
export const logsSay = (n, bad) => ({ t: n ? `${words(n)} ${n === 1 ? 'error' : 'errors'} in the last ${LINES} lines` : `No errors in the last ${LINES} lines`, bad: !!bad && !!n });
export const modelSay = (model, eff, provider, opts) => ({ t: model ? [modelName(model, opts), eff ? eff + ' effort' : '', provider ? providerName(provider, opts) + ' account' : ''].filter(Boolean).join(', ') : 'The same as the main agent' });

export const readErrors = (A, id) => A.h('/logs', id, { q: { file: 'errors', lines: LINES } }).then(j => arr(j, 'lines').map(String));
// why its engine did not start, from its own newest log line that says so; '' when the log does not say
export function startReason(lines) {
  const l = (lines || []).filter(x => /could not start:?\s+\S/i.test(x)).sort((a, b) => (a.slice(0, 19) < b.slice(0, 19) ? 1 : -1))[0];
  const m = /could not start:?\s+(.+)$/i.exec(l || ''); return m ? sentence(cap(m[1].trim())).replace(/^The config file\b/, 'Its settings file') : '';
}

// ---------- the problem under the name: what is wrong, why, and its buttons (the repair is the dark one) ----------
export function problemCard(A, id, need, { job, reason, canStart } = {}) {
  if (!need) return '';
  const name = A.agentName(id), dark = f => fixBtn(f, true);
  if (need.tag === 'Could not start') return needCard([{ tone: 'neg', title: `${name} could not start.`, text: reason || (need.fix ? 'Nobody can chat with it. Its log says why.' : need.say.replace(/^It cannot start, so nobody/, 'Nobody')), acts: (canStart ? btn('Start', { act: 'nd-restart', attrs: `data-ag="${esc(id)}"` }) : '') + dark(need.fix) }]);
  if (job && need.tag === 'Schedule failed') {
    const f = need.fix ? scheduleFix(A, id, job.id, job.error) : [];
    return needCard([{ tone: 'neg', title: failedTitle(job.name, job.at), text: need.say.replace(failedTitle(job.name, job.at), '').trim(), acts: f.slice(1).map(x => fixBtn(x)).join('') + dark(f[0]) }]);
  }
  // "Telegram is not connected, so messages sent there get no answer." reads as a title and a line under it
  const m = /^([^.]+?), so ([^.]+\..*)$/s.exec(need.say) || /^([^.]+)\.\s*(.*)$/s.exec(need.say) || [null, need.say.replace(/\.$/, ''), ''];
  return needCard([{ tone: need.tone, title: m[1] + '.', text: cap(m[2]), acts: dark(need.fix) }]);
}

// ---------- the card ----------
export function everything(A, id, { p = {}, need, errors }) {
  const own = A.isAdmin() || A.level(id) === 'owner', broken = need?.tag === 'Could not start';
  const notes = f => readText(A, id, `${agentHome(A, id)}/memories/${f}`).then(t => splitNotes(t).length, e => { if (e.status === 404) return 0; throw e; });
  const rows = [
    ['Schedules', 'calendar', 'automations/schedules', A.href('automations', 'schedules'), async () => schedulesSay(arr(await A.h('/cron/jobs', 'default', { q: { profile: 'all' } }), 'jobs').filter(j => (j.profile || 'default') === id))],
    ['Connections', 'key', 'abilities/logins', A.href('abilities', 'logins'), async () => connectionsSay(arr(await A.ui('/connections'), 'rows'), id)],
    ['Skills', 'bolt', 'abilities/skills', A.href('abilities', 'skills'), async () => skillsSay(arr(await A.h('/skills', id), 'skills'))],
    ['Channels', 'chat', 'channels/channels', A.href('channels', 'channels'), async () => channelsSay(arr(await A.ui('/channels'), 'channels').filter(c => base(c.agent) === id))],
    ['Memory', 'note', own && 'agents/memory', A.href('agents', 'memory') + '?agent=' + encodeURIComponent(id), async () => memorySay(...await Promise.all([notes('MEMORY.md'), notes('USER.md')]))],
    ['Files', 'folder', 'agents/files', A.href('agents', 'files') + '?agent=' + encodeURIComponent(id), () => A.h('/files', id, { q: { path: workspace(A, id) } }).then(j => filesSay(arr(j, 'entries').filter(x => !/^\./.test(x.name)).length), e => { if (e.status === 404) return { t: 'No workspace yet' }; throw e; })],
    // someone who cannot open Models still reads which model it uses
    ['Model', 'cpu', true, A.can('models') ? A.href('models') : '', async () => { const [opts, cfg] = await Promise.all([A.g('/api/model/options').catch(() => null), A.h('/config', id).catch(() => null)]), m = p.model || cfg?.model?.default || cfg?.model; return modelSay(typeof m === 'string' ? m : '', cfg?.agent?.reasoning_effort, p.provider, opts); }],
    ['Cost', 'doc', A.isAdmin() && 'system/usage', A.href('system', 'usage'), async () => { const u = (await A.ui('/usage/ledger', { q: { days: 7, agent: id } }))?.total?.usd; return { t: u ? `${money(u)} in 7 days` : 'Nothing in 7 days' }; }],
    ['Logs', 'terminal', 'system/logs', logHref(A, id), async () => logsSay((errors || await readErrors(A, id)).length, broken)],
  ].filter(r => r[2] === true || (r[2] && A.can(r[2])));
  // one that could not start: its log comes first, the only place that says why
  if (broken) rows.sort((a, b) => (b[0] === 'Logs') - (a[0] === 'Logs'));
  const html = `<section class="card ag-all"><div class="card-head"><h3>Everything of ${esc(A.agentName(id))}.</h3></div><div class="rows">${rows.map(([l, ic, , href], i) => `<${href ? `a href="${esc(href)}"` : 'div'} class="r" data-all="${i}">${icon(ic)}<span class="two"><span>${l}</span><small><span class="ag-ask" role="status"><span class="ag-spin" aria-hidden="true"></span><span>Asking</span></span></small></span>${href ? icon('right', 'chev') : ''}</${href ? 'a' : 'div'}>`).join('')}</div></section>`;
  const fill = el => {
    rows.forEach(([l, , , , ask], i) => ask().then(v => v, () => ({ t: 'It did not load', bad: true })).then(v => { const r = el.querySelector(`[data-all="${i}"]`); if (!r) return; r.classList.toggle('cau', !!v.bad); r.querySelector('small').textContent = v.t; }));
    // Skills opens with the agent picked last, so it opens with this one
    el.querySelector('.ag-all').addEventListener('click', e => { if (e.target.closest('[data-all]')?.querySelector('.two > span')?.textContent === 'Skills') try { localStorage.setItem('aq3-ab-agent', id); } catch (x) { /* private mode */ } });
  };
  return { html, fill };
}
