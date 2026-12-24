// The words of what needs you, for the bell, Things stuck and search (boards "Notifications", "Things Stuck" and "An Agent
// Waits While You Are On Another Page", 23 Dec 2026). The server's own titles are kept; only three kinds are said again in
// the one wording of the new version: an AI account, an agent that is blocked, and an old invite link. frame.js draws them.
import { sentence, alone } from '../fmt.js';
import { plainTitle } from './chat-people.js';
import { chatsNow } from './needs.js';
import { chatNeeds } from './chat-agents.js';

const up = s => String(s || '').replace(/^./, c => c.toUpperCase());
// "the Shopify login expired" is a sentence already; "access to the order sheet" is a thing it needs
const SAYS = /\b(is|are|was|were|has|have|had|expired|failed|stopped|ended|cannot|can[’']t|does not|did not|needs?|asks?)\b/i;
const MAIN = /^(main( account)?|claude|main claude( account)?)$/i;

// an AI account: which one and what is wrong with it. null when its state is not one of these (the server's words stay)
export function accountWords(a = {}) {
  const claude = /^claude:/.test(a.key || ''), n = String(a.name || '').trim(), main = a.key === 'claude:main' || (!a.key && MAIN.test(n));
  const who = main ? 'The main Claude account' : !n ? 'An AI account' : `The ${n.replace(/^the /i, '').replace(/ account$/i, '')}${claude && !/claude/i.test(n) ? ' Claude' : ''} account`;
  if (a.state === 'rejected') return { title: `${who} refuses its key`, text: 'Agents that use it cannot answer until you paste a new key', tone: 'neg' };
  if (a.state === 'refused') return { title: `Claude refuses ${who.replace(/^The/, 'the')}`, text: 'Its plan ended or a payment is due. Its agents move to the next account that works', tone: 'neg' };
  if (a.state === 'credit' || a.state === 'exhausted') return null;
  return { title: `${who} is signed out`, text: 'Agents that use it cannot answer until you sign in', tone: 'neg' };
}

// { title, text, tone } of one item of /ui/news needs or /ui/bottlenecks; tone '' leaves the colour to its kind
export function needWords(x, name = id => id) {
  if (x.kind === 'account') { const w = accountWords(x.account); if (w) return w; }
  if (x.kind === 'report' && x.missing) {
    const m = String(x.missing).trim().replace(/\.$/, '').replace(/([^\s]+) expired$/i, (t, w) => (/^(has|have|had|is|are|was|were|it)$/i.test(w) ? t : w + ' has expired')), who = name(x.agent || 'default');
    return { title: SAYS.test(m) ? up(m) : `${who} needs ${m}`, text: alone(`${who} is blocked. ${x.ask || x.text || ''}`), tone: 'neg' };
  }
  if (x.kind === 'invite') return { title: x.invite?.name ? `${x.invite.name}’s invite link has expired` : 'An invite link has expired', text: alone(x.ask || x.text), tone: '' };
  return { title: alone(x.title), text: alone(x.ask || x.text), tone: '' };
}

// your chats that wait for an answer, newest first, with the chat's title and what it asks. An approval brings its command and
// the run it belongs to (chat-extras.mjs); a secret or a page to open is answered in the chat itself.
const titles = new Map();
export async function waitingChats(A) {
  const all = await chatsNow(A); if (!all) return null;
  const l = all.filter(x => x.state === 'you'), miss = [...new Set(l.filter(x => !titles.has(x.agent + '|' + x.sid)).map(x => x.agent))];
  await Promise.all(miss.map(a => A.h('/sessions', a, { q: { limit: 40, offset: 0, order: 'recent' } })
    .then(j => (j?.sessions || []).forEach(s => titles.set(a + '|' + s.id, alone(plainTitle(s.title) || plainTitle(s.preview) || '')))).catch(() => {})));
  // a new chat gets its title a little later: one without is asked for again next time
  return l.sort((p, q) => (q.since || 0) - (p.since || 0)).map(x => {
    const k = x.agent + '|' + x.sid, chat = titles.get(k) || ''; if (!chat) titles.delete(k);
    return { ...x, kind: 'chat', id: `chat|${k}|${x.run || ''}|${x.req?.request_id || ''}`, chat, title: chatNeeds(A.agentName(x.agent), x.ask, x.label), href: A.href('chat', x.agent, x.sid) };
  });
}
// which button says yes: the smallest yes the engine offers, and whether it takes a no
export const YES = { once: 'Approve Once', session: 'Allow for This Chat', always: 'Always Allow' };
export const choiceOf = req => { const c = req?.choices?.length ? req.choices : ['once', 'deny']; return { yes: ['once', 'session', 'always'].find(k => c.includes(k)) || '', no: c.includes('deny') }; };
// the last sentence under a waiting chat: what it is for, and where it was asked
export const askedIn = x => alone([sentence(x.req?.description), x.chat ? sentence(`Asked in ${x.chat}`) : ''].filter(Boolean).join(' '));
