// The one search (board "One Search", 23 Dec 2026): what the search window finds besides pages, agents and commands (app.js).
// Every place is asked through the route its own page uses, and only when the person may open that page, so nobody finds what
// they may not open. Lists are read once per opening of the window; only a deliberate choice opens the skill catalogue.
//   Channels   /ui/channels                          People     /ui/people, /hapi/pairing (people who wait)
//   Code       /ui/code/work (code-bell.js)
//   Chats      /ui/chat/conversations, authorized by session before matching messages
//   Task board /hapi/plugins/kanban/board            Schedules  /hapi/cron/jobs?profile=all
//   Apps       /hapi/mcp/catalog                     Skills     opens the catalogue without sending private words
//   Settings   the settings people look for, by name; where alerts go is read from /ui/teams
import { icon } from '../icons.js';
import { esc, t as millis, initials, alone } from '../fmt.js';
import { tag } from '../ui.js';
import { sessionTitle } from './chat-title.js';
import { listHref, locationText } from './chat-conversations.js';
import { plainTitle } from './chat-people.js';
import { accountHref, failedNow, onDay } from './needs.js';
import { needWords } from './chat-bell.js';
import { stripB, prof, human, whereTo } from './schedules.js';
import { platformName } from './box-lib.js';
import { findCode, searchDay } from './code-bell.js';

const up = s => String(s || '').replace(/^./, c => c.toUpperCase());
const low = s => String(s || '').toLowerCase();
const box = (ic, tone) => `<span class="icbox"${tone ? ` data-tone="${tone}"` : ''}>${icon(ic)}</span>`;
const terms = q => (low(q).match(/"[^"]+"|[^"\s]+/g) || []).map(w => w.replace(/^"|"$/g, '').trim()).filter(Boolean);
export const matches = (q, ...parts) => { const t = low(parts.filter(Boolean).join(' ')); const words = terms(q); return !!words.length && words.every(w => t.includes(w)); };
// the words you typed, bold, in text that is escaped piece by piece
export function mark(text, q) {
  const w = terms(q).sort((a, b) => b.length - a.length).map(x => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')); const s = String(text ?? '');
  return w.length ? s.split(new RegExp('(' + w.join('|') + ')', 'ig')).map((p, i) => (i % 2 ? `<b>${esc(p)}</b>` : esc(p))).join('') : esc(s);
}
// the part of a long text around the first word you typed
export function around(text, q, n = 90) {
  const s = String(text || '').replace(/\s+/g, ' ').trim(), at = Math.min(...terms(q).map(w => low(s).indexOf(w)).filter(i => i >= 0));
  if (!isFinite(at)) return s.slice(0, n);
  const from = at <= n / 2 ? 0 : s.indexOf(' ', at - n / 2) + 1, cut = s.slice(from, from + n), whole = from + n >= s.length ? cut : cut.replace(/\s+\S*$/, '');
  return (from ? '... ' : '') + whole + (from + n >= s.length ? '' : ' ...');
}
// the engine's piece of a chat is cut at a number of letters: half words go, and what was cut shows as three points
export function snip(s) {
  let t = String(s || '').replace(/>>>|<<<|<\/?(b|mark|em)>/g, '').replace(/[*`#|]+|-{3,}/g, ' ').replace(/^[.\u2026\s]+|[\u2026\s]+$/g, '').replace(/\s+/g, ' ').trim();
  if (/^[a-z,;:)]/.test(t) && t.includes(' ')) t = '... ' + t.replace(/^\S+\s/, '');
  return !t || /[.!?)]$/.test(t) ? t : t.replace(/\s\S*$/, '') + ' ...';
}
const titleOf = s => s.displayTitle || alone(sessionTitle(s, plainTitle));
const each = (l, f) => Promise.all(l.map(a => Promise.resolve(f(a)).catch(() => null)));
const list = (j, k) => (Array.isArray(j) ? j : j?.[k] || []);
const DOWN = /^(startup_failed|fatal|retrying|disconnected|offline|error|failed)$/;

// one search window: q => { groups: Promise for each place }, with what is read kept while the window is open
export function searcher(A) {
  const viewer = A.me, had = {}, once = (k, f) => (had[k] ||= f().catch(e => { delete had[k]; throw e; }));
  const here = A.curAgent ? A.curAgent() : A.agents[0];
  const chans = () => once('ch', () => A.ui('/channels').then(d => list(d, 'channels').map(c => ({ ...c, ag: String(c.agent).split('--')[0] })).filter(c => A.agents.includes(c.ag))));
  const jobs = () => once('jobs', () => A.h('/cron/jobs', 'default', { q: { profile: 'all' } }).then(j => list(j, 'jobs').filter(x => A.isAdmin() || A.agents.includes(prof(x)))));
  const schedHref = j => A.href('automations', 'schedules', prof(j), j.id);

  const PLACES = [
    ['Channels', 'channels/channels', async q => (await chans()).map(c => {
      const pf = up(platformName(c.id)), bad = !c.paused && (DOWN.test(c.state || '') || c.needs_link);
      const sub = bad ? `${pf} is ${c.needs_link ? 'logged out' : 'not connected'}, so messages sent there get no answer` : c.note || c.description || c.account?.name || (c.paused ? 'Paused' : 'Connected');
      return { label: `${A.agentName(c.ag)} on ${pf}`, sub, lead: A.av(c.ag, 24), end: bad ? tag(c.needs_link ? `${pf} logged out` : `${pf} is down`, 'cau') : '', bad, href: bad ? A.href('channels', 'channels', 'add', c.id, c.ag) : A.href('channels', 'channels') };
    }).filter(x => matches(q, x.label, x.sub)).sort((x, y) => y.bad - x.bad)],
    ['Chats', 'chat', async (q, signal) => {
      const out = [], notes = [];
      await Promise.all(A.agents.map(async agent => {
        const cached = A.chatRows?.(agent) || [];
        const aliases = cached.filter(s => s.displayTitle && matches(q, s.displayTitle)).slice(0, 24).map(s => s.id).join(',');
        try {
          const data = await A.ui('/chat/conversations', { body: { agent, q, aliases, scope: 'all' }, signal, fresh: true });
          if (A.me !== viewer || !A.agents.includes(agent) || signal?.aborted) return;
          if (data.partial) notes.push('Only part of the history for ' + A.agentName(agent) + ' was searched.');
          for (const row of data.hits || data.sessions || []) {
            const prev = cached.find(x => x.id === row.id && x.conversation === row.conversation);
            const s = { ...row, agent, displayTitle: prev?.displayTitle }, label = titleOf(s), at = millis(s.messageAt || s.last_active);
            if (!s.snippet && !matches(q, label, s.originalTitle, s.listInfo?.context, s.title)) continue;
            const sub = [A.agentName(agent), locationText(s), s.sender || s.person].filter(Boolean).join(' · ');
            out.push({ label, sub, lead: A.av(agent, 24), date: searchDay(at), at, snippet: s.snippet,
              href: s.snippet ? A.href('chat', agent, s.id) : listHref(A, s) });
          }
        } catch (e) { if (![401,403,404].includes(e.status) && !signal?.aborted) notes.push('Could not search all chat messages.'); }
      }));
      out.notes = [...new Set(notes)];
      return out.sort((x, y) => !!x.snippet - !!y.snippet || y.at - x.at);
    }],
    ['Code', 'code/build', (q, signal) => findCode(A, q, matches, signal)],
    ['Task board', 'automations/kanban', async q => list(await once('kb', () => A.h('/plugins/kanban/board', 'default', { q: { include_archived: 'false' } })), 'columns').flatMap(c => (c.tasks || []).map(t => ({ ...t, status: t.status || c.name }))).filter(t => matches(q, t.id, t.title, t.body)).map(t => {
      const who = t.assignee ? A.agentName(t.assignee) : '', S = { running: ['Running', 'blue', `${who || 'An agent'} is working on it`], blocked: ['Blocked', 'neg', `${who || 'An agent'} cannot go on without you`], review: ['Review', 'cau', `${who || 'An agent'} finished it and wants your yes`], done: ['Done', 'pos', `${who || 'An agent'} finished it`] }[t.status];
      return { label: alone(t.title), sub: matches(q, t.id, t.title) || !t.body ? S?.[2] || (who ? `Waits for ${who}` : 'No agent has it yet') : around(t.body, q), lead: box('today'), end: S ? tag(S[0], S[1]) : '', href: A.href('automations', 'kanban', t.id) };
    })],
    ['Schedules', 'automations/schedules', async q => (await jobs()).map(j => {
      const [place, to] = whereTo(j.deliver, null, A), h = human(j);
      return { label: alone(up(stripB(j.name))), sub: `${h ? up(h) + ', ' : ''}${h ? 's' : 'S'}ends to ${place}${to ? ', ' + to.replace(/^to /, '') : ''}`, lead: box('calendar', failedNow(j) ? 'neg' : ''), end: failedNow(j) ? tag('Failed', 'neg') : '', href: schedHref(j), all: j.name };
    }).filter(x => matches(q, x.all, x.sub))],
    ['Apps', 'abilities/mcp', async q => {
      const seen = new Set();
      return list(await once('apps', () => A.h('/mcp/catalog', here)), 'entries').map(e => ({ ...e, t: String(e.title || e.name).replace(/\s*\([^)]*\)\s*$/, '').trim() })).filter(e => matches(q, e.t, e.name, e.description) && !seen.has(low(e.t)) && seen.add(low(e.t)))
        .map(e => ({ label: alone(e.t), sub: around(alone(e.description), q, 120), lead: box('link'), href: A.href('abilities', 'mcp') }));
    }],
    ['Skills to add', 'abilities/skills', async () => [{
      label: 'Look in the skill catalogue', sub: 'Opens Skills without sharing your search words.',
      lead: box('sparkle'), last: true, href: A.href('abilities', 'skills', 'find'),
    }]],
    ['People', 'system/people', async q => {
      const d = await once('people', () => A.ui('/people')), role = u => (u.role === 'owner' ? 'Main admin' : u.role === 'admin' ? 'Admin' : d.roles?.[u.roleId]?.name || 'Member');
      return [{ ...d.owner, role: 'owner' }, ...(d.users || [])].filter(u => u?.name && matches(q, u.name, u.username, u.email, role(u))).map(u => ({ label: alone(u.name), sub: [role(u), u.email].filter(Boolean).join(', '), lead: face(u.name), end: u.disabled ? tag('Suspended', 'neg') : '', href: A.href('system', 'people') }))
        .concat((d.invites || []).filter(i => i.name && matches(q, i.name)).map(i => ({ label: alone(i.name), sub: 'Invited, has not joined yet', lead: face(i.name), end: tag('Invited', 'blue'), href: A.href('system', 'people') })));
    }],
    // people who wait to message an agent: only the agents this person may change, the rule of Channels, Who can message
    ['People', 'channels/channels', async q => {
      const ags = [...new Set((await chans()).map(c => c.ag))].filter(a => A.mayEdit(a)), p = await once('pair', () => each(ags, a => A.h('/pairing', a).then(j => list(j, 'pending').map(x => ({ ...x, agent: a })))));
      return p.flat().filter(Boolean).map(x => ({ label: alone(x.user_name || 'Someone'), sub: `Wants to message ${A.agentName(x.agent)} on ${up(platformName(x.platform))}`, lead: face(x.user_name || '?'), end: tag('Waiting', 'cau'), href: A.href('channels', 'channels', 'who') })).filter(x => matches(q, x.label, x.sub));
    }],
    ['Settings', '', async q => {
      const out = [], add = (page, label, sub, words, cat) => { if (A.can(page) && matches(q, label, sub, words)) out.push({ label, sub, lead: box('settings'), href: A.href(...page.split('/')), cat }); };
      if (A.can('system/teams')) { const d = await once('teams', () => A.ui('/teams').catch(() => ({}))), id = d?.alerts?.channel, ch = (d?.channels || []).find(c => c.id === id); add('system/teams', 'Where your alerts go', `${ch ? `They go to ${ch.name.replace(/ \(main\)$/, '')}. ` : 'No channel is picked for them yet. '}Change it in System, Teams.`, 'alert notification telegram'); }
      add('system/settings', 'Email sending', 'The mail account codes and alerts go out from', 'mail smtp', 'mail');
      add('system/settings', 'The evening summary', '1 message a day with what the agents did', 'daily summary notification', 'summary');
      add('system/settings', 'This install', 'Its address, time zone, automatic updates and maintenance window', 'domain timezone update', 'install');
      return out;
    }],
  ];
  return {
    // every place that may hold q, each as its own promise: { g, hits } or { failed }
    find: (q, signal) => PLACES.filter(([, page]) => !page || A.can(page)).map(([g, page, f]) => f(q, signal).then(l => {
      if (viewer !== A.me || signal?.aborted || (page && !A.can(page))) return { g, hits: [] };
      return { g, hits: [...l.filter(x => !x.snippet).slice(0, 6), ...l.filter(x => x.snippet).slice(0, 6)], notes: l.notes };
    }, e => ({ g, hits: [], failed: e.status !== 404 && e.status !== 403 }))),
    order: ['Channels', 'Chats', 'Code', 'Task board', 'Schedules', 'Apps', 'Skills to add', 'People', 'Settings'],
    // before you type: what needs you (the same items as the bell), then the schedules that failed
    needs: () => {
      const { waits = [], needs = [] } = A.needsNow?.() || {}, w = x => needWords(x, A.agentName);
      return [...needs.filter(x => x.kind === 'account'), ...waits, ...needs.filter(x => x.kind !== 'account')].slice(0, 5).map(x => (x.kind === 'code' ? { label: x.chatTitle, sub: `${x.title}, in ${x.name}`, lead: box('key', 'cau'), href: x.href } : x.kind === 'chat'
        ? { label: x.chat || x.title, sub: x.chat ? x.title : `Chat with ${A.agentName(x.agent)}`, lead: A.av(x.agent, 24), href: x.href }
        : { label: w(x).title, sub: w(x).text, lead: box(x.kind === 'account' ? 'key' : x.kind === 'question' ? 'sparkle' : 'warn', w(x).tone || (x.kind === 'question' ? 'blue' : 'cau')), ...(x.kind === 'account' && A.can('models') ? { href: accountHref(A, x.account?.key) } : { run: () => A.openBell?.() }) }));
    },
    failed: async () => (A.can('automations/schedules') ? (await jobs().catch(() => [])).filter(failedNow).slice(0, 4).map(j => ({ label: alone(up(stripB(j.name))), sub: alone(`It failed ${onDay(j.last_run_at) || 'last time'}. ${up(j.last_error || '')}`), lead: box('calendar', 'neg'), href: schedHref(j) })) : []),
    // A saved link can outlive the right to open that chat.
    chat: async (a, sid) => {
      if (!A.can('chat') || !A.agents.includes(a)) return '';
      const s = await A.ui('/chat/history', { q: { agent: a, sid }, fresh: true }).catch(() => null);
      if (viewer !== A.me || !A.can('chat') || !A.agents.includes(a) || s?.id !== sid) return '';
      const prev = A.chatRows?.(a)?.find(x => x.id === sid && x.conversation === s.conversation);
      return titleOf({ ...s, displayTitle: prev?.displayTitle });
    },
  };
}
const face = n => `<span class="av" data-tone="grey" style="--sz:24px">${esc(initials(n))}</span>`;
