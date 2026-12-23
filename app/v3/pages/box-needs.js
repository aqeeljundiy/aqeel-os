// What the AI box needs a person for, said once for Overview, Agents running and Maintenance (boards "05 Before and After", approved
// 23 Dec 2026): agents that are down, schedules that failed, a late clock, shell hooks and tool servers. Each row says what broke, why,
// and has the button that repairs it. The words and repairs of agents and schedules come from needs.js, as on Agents and Schedules.
// The menu counts agents that are down on the AI box and a failed schedule on Schedules (frame.js); nothing here sets a count.
import { icon } from '../icons.js';
import { esc, words, wordsLow, listWords } from '../fmt.js';
import { btn } from '../ui.js';
import { gb, cap, agentState, channels, dayAt } from './box-lib.js';
import { failedNow, failedTitle, failedText, scheduleFix, runAgain, fixBtn, logHref, low } from './needs.js';

const dot = s => { const x = String(s || '').trim(); return !x ? '' : /[.!?]$/.test(x) ? x : x + '.'; };
const own = n => n + (/s$/i.test(n) ? "'" : "'s");
const bare = n => String(n || 'Untitled').replace(/^\s*\[[^\]]*\]\s*/, '').replace(/\.$/, '').trim();

// ---------- the card: one row per problem, the agent's own picture when the problem is one agent's ----------
// row: { tone: neg | cau, agent, icon, title, text, acts: html, lead: the title inside a longer sentence, kind }
export const needRows = (A, list) => (list.length ? `<section class="card nd-card bx-need"><div class="rows">${list.map(r => `<div class="r">${r.agent
  ? `<span class="bx-pic"${A.agentTitle(r.agent) ? ` title="${esc(A.agentTitle(r.agent))}"` : ''}>${A.av(r.agent, 32, r.tone === 'neg' ? 'fail' : 'you')}</span>` : `<span class="nd-ic" data-tone="${r.tone}">${icon(r.icon || 'warn')}</span>`}<span class="two"><span>${esc(r.title)}</span>${r.text ? `<small>${esc(r.text)}</small>` : ''}</span>${r.acts ? `<span class="nd-acts">${r.acts}</span>` : ''}</div>`).join('')}</div></section>` : '');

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
  return dot(cap(best.say.replace(/\bconfig(uration)? file\b/gi, 'settings file').replace(/^the settings file/i, 'its settings file')));
}
// { agent: reason } for the agents that could not start; an agent whose log does not say why is left out
export async function startReasons(A, st) {
  const l = A.agents.filter(a => agentState(st[a]).label === 'Could not start'), out = {};
  await Promise.all(l.map(async a => { const j = await A.h('/logs', a, { q: { file: 'errors', lines: 100 } }).catch(() => null), s = startReason(j?.lines); if (s) out[a] = s; }));
  return out;
}

// ---------- agents that are down ----------
// more: { why: startReasons, ram: { agent: bytes }, full: true on Agents running, which also says what still works and has Restart and See Log }
export function agentRows(A, st, { why = {}, ram = {}, full = false } = {}) {
  return A.agents.map(a => {
    const eng = st[a], s = agentState(eng), name = A.agentName(a); if (!s.needs) return null;
    const start = kind => btn('Start', { kind, act: 'bx-start', attrs: `data-ag="${esc(a)}"` }), restart = kind => btn('Restart', { kind, act: 'bx-restart', attrs: `data-ag="${esc(a)}"` }), log = (l, kind) => btn(l, { kind, href: logHref(A, a) });
    if (!eng) return { kind: 'agent', tone: 'neg', agent: a, title: `${name} does not answer.`, text: 'aqeelOS asked its engine and got no answer. Try again in a minute.', acts: log('See Log') + btn('Try Again', { kind: 'dark', act: 'bx-again' }) };
    if (s.label === 'Could not start') return { kind: 'agent', tone: 'neg', agent: a, title: `${name} could not start.`, text: (why[a] ? `${why[a]} Correct it, then press Start.` : 'Nobody can chat with it. Its log says why.'), acts: start() + log('Open the Log', 'dark') };
    if (!s.run) return { kind: 'agent', tone: 'neg', agent: a, title: `${name} stopped responding.`, text: 'A restart usually sets it right.', acts: log('See Log') + restart('dark') };
    const raw = Object.entries(eng.gateway_platforms || eng.platforms || {}).filter(([, v]) => (v?.state || v) !== 'connected').map(([k]) => k), off = channels(eng).off.map(n => (n === 'web' ? 'web chat' : n));
    const still = full ? ` It still answers in this app${a in ram ? ` and uses ${gb(ram[a])} of RAM` : ''}.` : '';
    if (!raw.length) return { kind: 'agent', tone: 'cau', agent: a, title: `${name} is slow to answer.`, text: 'It runs, but its engine reports trouble. Health shows what.', acts: restart() + btn('Open Health', { kind: 'dark', href: A.href('system', 'health') }) };
    const web = /^(api_server|webhook)$/.test(raw[0]);
    return { kind: 'agent', tone: 'cau', agent: a, title: `${own(name)} ${listWords(off)} ${off.length === 1 ? 'is' : 'are'} down.`, text: `${cap(listWords(off))} ${off.length === 1 ? 'is' : 'are'} not connected, so messages sent there get no answer.${web ? '' : still}`,
      acts: (full ? log('See Log', 'ghost') + (web ? '' : restart('ghost')) : '') + (web ? restart() : btn('Reconnect', { href: A.href('channels', 'channels', 'add', raw[0], a), cls: 'bx-first' })) };
  }).filter(Boolean).sort((x, y) => (y.tone === 'neg') - (x.tone === 'neg'));   // an agent that does not run comes before one that lost a channel
}

// ---------- schedules ----------
const agentOf = (A, j) => (A.agents.includes(j.profile || j.agent) ? j.profile || j.agent : 'default');
export const jobsOf = cron => (cron && !cron.err ? cron.jobs || (Array.isArray(cron) ? cron : []) : []).filter(Boolean);
// "Donna's run stopped at step 2 of 5: the key had expired. Replace the key, then run it again."
const runText = (who, error) => (/^(stopped|failed|ended|timed out|broke)\b/i.test(String(error || '').trim()) ? `${own(who)} run ${failedText(error).replace(/^./, c => c.toLowerCase())}` : `${who} ran it. ${failedText(error)}`);
// open: true on Maintenance, which also has Open the Schedule and makes the first repair the dark one
export const scheduleRows = (A, jobs, { open = false } = {}) => jobs.filter(failedNow).map(j => {
  const a = agentOf(A, j), title = failedTitle(j.name, j.last_run_at), fix = scheduleFix(A, a, j.id, j.last_error);
  return { kind: 'schedule', tone: 'neg', icon: 'warn', id: j.id, title, lead: title.replace(/ failed .*$/, ' failed'), text: runText(A.agentName(a), j.last_error),
    acts: (open ? btn('Open the Schedule', { kind: 'ghost', href: A.href('automations', 'schedules', j.id), cls: 'bx-last-act' }) : '') + fix.slice(1).map(f => fixBtn(f)).join('') + fixBtn(fix[0], open, 'bx-first') };
});
export const lateRow = (A, jobs) => {
  const j = jobs.find(x => x.enabled !== false && x.scheduler_heartbeat_age_s > 200); if (!j) return null;   // the 200 s rule of Schedules
  const m = Math.round(j.scheduler_heartbeat_age_s / 60), say = `Schedules start ${m} minutes late`;
  return { kind: 'late', tone: 'cau', icon: 'calendar', title: say + '.', lead: say, text: 'Their clock is behind. Restarting the agents sets it right.',
    acts: btn('Open Schedules', { kind: 'ghost', href: A.href('automations', 'schedules') }) + btn('Restart Agents', { act: 'bx-restart-all', cls: 'bx-first' }) };
};

// ---------- shell hooks ----------
const EV = { post_llm_call: 'After a reply', pre_llm_call: 'Before a reply', pre_tool_call: 'Before a tool runs', post_tool_call: 'After a tool runs', on_error: 'On an error', on_session_start: 'When a chat starts', on_session_end: 'When a chat ends' };
export const EVENTS = Object.keys(EV);
export const evName = e => EV[e] || cap(String(e).replace(/_/g, ' '));
// "On an error in the terminal": the event and the tool it is for
export const hookWhen = h => evName(h.event) + (h.matcher ? (/_tool_call$/.test(h.event) ? ', for ' + h.matcher : h.matcher === 'terminal' ? ' in the terminal' : ' in ' + h.matcher) : '');
export const hookWaits = h => (h.allowed ?? h.approved) === false;
export const hookBroken = h => h.executable === false;
// the command that lets the box run the hook's file, or '' when the hook is more than one plain file
export const chmodOf = h => (/^[~/][\w./-]*$/.test(String(h.command || '').trim()) ? 'chmod +x ' + h.command.trim() : '');
const all = n => btn(n > 1 ? 'Manage Hooks' : 'Manage Hook', { act: 'hooks' });
export function hookRows(hooks) {
  const broken = hooks.filter(hookBroken), wait = hooks.filter(h => hookWaits(h) && !hookBroken(h)), out = [];
  if (broken.length) {
    const h = broken[0], n = broken.length, cmd = n === 1 ? chmodOf(h) : '', say = n === 1 ? 'One shell hook does not work' : `${words(n)} shell hooks do not work`;
    out.push({ kind: 'hook', tone: 'neg', icon: 'terminal', title: say + '.', lead: say, n, text: n === 1 ? `${hookWhen(h)}, the box cannot run ${h.command}. ${cmd ? `Run ${cmd} on the server.` : 'Check on the server that the file exists and may run.'}` : `The box cannot run ${listWords(broken.map(x => x.command))}. Manage Hooks says what to do for each.`,
      acts: cmd ? btn('Copy the Command', { icon: 'copy', attrs: `data-copy="${esc(cmd)}"` }) : all(n) });
  }
  if (wait.length) {
    const h = wait[0], n = wait.length, say = n === 1 ? 'One shell hook waits for your approval' : `${words(n)} shell hooks wait for your approval`;
    out.push({ kind: 'hook', tone: 'cau', icon: 'terminal', title: say + '.', lead: say, n, text: n === 1 ? `${hookWhen(h)}, the box would run ${h.command}.` : `The box would run ${listWords(wait.map(x => x.command))}.`,
      acts: n === 1 ? btn('Approve', { attrs: hookAttrs(h) }) : all(n) });
  }
  return out;
}
export const hookAttrs = h => `data-ok-e="${esc(h.event)}" data-ok-c="${esc(h.command)}" data-ok-m="${esc(h.matcher || '')}"`;

// ---------- tool servers, schedules a missing tool stopped, and Python folders (GET /ui/automations) ----------
// { rows: what needs you, quiet: what aqeelOS repaired or repairs now, as sentences, named: the schedules said here }
export function toolRows(A, au) {
  const rows = [], quiet = [], named = new Set();
  const add = (tone, ic, say, text, acts, kind = 'tool') => rows.push({ kind, tone, icon: ic, title: say + '.', lead: say, text, acts });
  for (const a of au?.agents || []) {
    for (const s of a.servers || []) {
      const who = a.name || A.agentName(a.agent), name = `${s.label || s.name} for ${who}`;
      if (s.state === 'repaired') quiet.push(`${name} stopped answering. aqeelOS repaired it${s.repairedAt ? ' on ' + dayAt(s.repairedAt) : ''}.`);
      else if (s.state === 'fixing') quiet.push(`aqeelOS is repairing ${name} now.`);
      else if (s.state === 'signin') add('cau', 'key', `${name} needs a new sign-in`, 'Its tools are off until you sign in.', btn('Sign In Again', { href: A.href('abilities', 'logins') }));
      else if (s.state === 'broken') add('neg', 'warn', `${name} does not start`, s.reason ? dot(cap(s.reason)) : 'Its tools are off until it starts.', btn('Repair It', { attrs: `data-fix="${esc(s.name)}" data-a="${esc(s.agent || a.agent)}"` }));
    }
    for (const j of a.jobs || []) { named.add(j.name); const say = `The ${low(bare(j.name))} failed`;
      rows.push({ kind: 'schedule', tone: 'neg', icon: 'warn', title: failedTitle(j.name, j.at), lead: say, text: `A tool was missing${j.reason ? ': ' + dot(j.reason) : '.'}`, acts: j.offer ? btn('Run Again', { attrs: `data-run="${esc(j.id)}" data-a="${esc(j.agent || a.agent)}"` }) : '' }); }
  }
  for (const v of au?.venvs || []) {
    if (v.state === 'ok') continue; const f = String(v.dir || '').split('/').slice(-2).join('/'), why = v.why ? dot(cap(v.why)) : '';
    if (v.state === 'broken') add('neg', 'warn', `The Python folder ${f} is broken`, why || 'Tools that use it do not start.', btn('Repair It', { attrs: `data-fix="${esc(v.dir)}" data-a="default"` })); else quiet.push(`The Python folder ${f} was repaired.${why ? ' ' + why : ''}`);
  }
  return { rows, quiet, named };
}

// everything Maintenance lists, worst first; Overview's Maintenance line and its number read the same list
// (23 Dec 2026: what failed stands first and the late clock after it; a late clock delays runs, a failed one is work that is missing)
export function maintNeeds(A, { cron, hooks, au }) {
  const jobs = jobsOf(cron), tools = toolRows(A, au), late = lateRow(A, jobs);
  const rows = [...scheduleRows(A, jobs.filter(j => !tools.named.has(j.name)), { open: true }), ...tools.rows, ...hookRows(hooks), late].filter(Boolean);
  const order = r => (r.kind === 'schedule' ? 0 : r.tone === 'neg' ? 1 : r.kind === 'late' ? 2 : 3);
  return { rows: rows.map((r, i) => [r, i]).sort(([a, i], [b, j]) => order(a) - order(b) || i - j).map(([r]) => r), quiet: tools.quiet };
}
// how many things that is: a row for two hooks counts as two
export const needsN = rows => rows.reduce((n, r) => n + (r.n || 1), 0);
// "One report failed, schedules start late, and two hooks need you."
export function maintLine(rows) {
  const n = f => needsN(rows.filter(f)), s = n(r => r.kind === 'schedule'), h = n(r => r.kind === 'hook'), tl = n(r => r.kind === 'tool');
  const say = [s && `${wordsLow(s)} schedule${s > 1 ? 's' : ''} failed`, tl && `${wordsLow(tl)} tool${tl > 1 ? 's need' : ' needs'} you`, rows.some(r => r.kind === 'late') && 'schedules start late', h && `${wordsLow(h)} hook${h > 1 ? 's need' : ' needs'} you`].filter(Boolean);
  return say.length ? cap(say.length > 2 ? say.slice(0, -1).join(', ') + ', and ' + say[say.length - 1] : say.join(' and ')) + '.' : '';
}
// the headline of Maintenance: the first problem by its name, the rest as a number.
// unread: a check that did not answer (23 Dec 2026: the page called the box tidy while it knew nothing about its hooks or schedules)
export function maintTitle(rows, unread = false) {
  if (!rows.length) return unread ? 'Some checks did not answer.' : 'The box is tidy.';
  const n = needsN(rows) - (rows[0].n || 1);
  return rows[0].lead + (n ? `, and ${wordsLow(n)} more thing${n > 1 ? 's need' : ' needs'} you.` : '.');
}
// "Two of six agents are down, and one schedule failed." for Overview and Agents running; '' when nothing is wrong
export function downTitle(A, down, failed) {
  const bits = [down && `${wordsLow(down)} of ${wordsLow(A.agents.length)} agents ${down === 1 ? 'is' : 'are'} down`, failed && `${wordsLow(failed)} schedule${failed > 1 ? 's' : ''} failed`].filter(Boolean);
  return bits.length ? cap(bits.join(', and ')) + '.' : '';
}

// ---------- the buttons, the same on the three pages ----------
// asks first, then starts or restarts one agent; the engine's answer, or undefined when it was not asked
export async function startAgent(A, b, a, start) {
  const name = A.agentName(a), main = a === 'default';
  const ok = await A.confirm({ title: start ? `Start ${name}?` : `Restart ${name}?`,
    body: main ? `${name} is the main agent and runs the engine, so every agent stops for one to three minutes and reconnects. Replies in progress finish first.`
      : start ? `${name} starts and connects its channels. Its schedules run again.` : `Only ${name} stops for a few seconds and reconnects its channels. The other agents keep answering.`,
    yes: start ? `Start ${name}` : main ? 'Restart All' : `Restart ${name}`, no: 'Cancel', danger: false });
  return ok ? A.act(b, () => A.ui('/agent/restart', { body: { agent: a } })) : undefined;
}
export async function restartAgents(A, b) {
  if (!await A.confirm({ title: 'Restart every agent?', body: 'Every engine stops and starts again. Chats and channels stop for about 25 seconds and reconnect by themselves. Replies in progress finish first.', yes: 'Restart All', no: 'Cancel', danger: false })) return undefined;
  const j = await A.act(b, () => A.ui('/gateway/restart', { body: {} }));
  if (j?.waiting) A.toast(`The engine restarts as soon as ${j.waiting === 1 ? 'the reply in progress finishes' : j.waiting + ' replies in progress finish'}.`);
  return j;
}
// approve one hook: asks, approves, restarts the agents so it takes effect
export async function approveHook(A, b) {
  const { okE: event, okC: command, okM: matcher } = b.dataset;
  if (!await A.confirm({ title: 'Approve this hook?', body: `${hookWhen({ event, matcher })}, the box runs ${command}. The agents restart so it takes effect. Chats stop for about 25 seconds.`, yes: 'Approve and Restart', no: 'Cancel', danger: false })) return false;
  if (await A.act(b, () => A.h('/ops/hooks', 'default', { body: { event, command, matcher: matcher || undefined, approve: true } })) === undefined) return false;
  await A.ui('/gateway/restart', { body: {} }).catch(() => {});
  A.toast('Approved. The agents are restarting.'); return true;
}
// one listener for the rows' buttons. on.progress(label, agents) shows a live card where the page has one, else a message says it
export function wireNeeds(A, el, sig, on) {
  const soon = ms => setTimeout(() => on.draw(), ms);
  el.addEventListener('click', async e => {
    const run = e.target.closest('[data-act="nd-run"]'); if (run) { if (await runAgain(A, run) !== undefined) soon(1500); return; }
    const b = e.target.closest('[data-act^="bx-"]'); if (!b) return;
    const k = b.dataset.act, a = b.dataset.ag;
    if (k === 'bx-again') { A.act(b, () => on.draw(true)); return; }
    if (k === 'bx-start' || k === 'bx-restart') {
      const start = k === 'bx-start', j = await startAgent(A, b, a, start); if (j === undefined) return;
      const label = `${start ? 'Starting' : 'Restarting'} ${j?.whole ? 'every agent' : A.agentName(a)}.`;
      if (on.progress) on.progress(label, j?.whole ? A.agents : [a]); else { A.toast(label); soon(4000); }
    }
    if (k === 'bx-restart-all') { const j = await restartAgents(A, b); if (j === undefined) return; if (on.progress) on.progress('Restarting every agent.', A.agents); else { if (!j?.waiting) A.toast('The agents are restarting.'); soon(4000); } }
  }, sig);
}
