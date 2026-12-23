// What is wrong with each agent, in one or two words, for the places that let you pick one: the phone's agent sheet in Chat and
// the account menu (boards "New Chat", "Your Menu", 23 Dec 2026). The words come from needs.js, the same as on Agents; asked
// once and shared for 15 seconds. A member gets what their own agents' engines say, without the admins' health list.
import { statuses, agentState } from './box-lib.js';
import { agentNeed, low } from './needs.js';

let had = null;
export function agentTags(A) {
  if (had && had.of === A.agents.join() && Date.now() - had.at < 15e3) return had.p;
  const p = Promise.all([statuses(A), A.isAdmin() ? A.ui('/health/agents').catch(() => null) : null]).then(([st, h]) => Object.fromEntries(A.agents.map(a => {
    const s = agentState(st[a]); if (s.busy) return [a, { tag: s.label, tone: s.tone }];
    const n = agentNeed(A, a, { eng: st[a], health: (h?.agents || []).find(x => x.agent === a) });
    return [a, n ? { tag: n.tag, tone: n.tone } : s.run ? null : { tag: s.label, tone: s.tone }];
  })));
  had = { of: A.agents.join(), at: Date.now(), p }; p.catch(() => { had = null; });
  return p;
}

// what a waiting chat needs, with the agent's name in it, for the places that stand outside its row: notifications, search, Manage chats
export const chatNeeds = (name, ask, label) => (ask === 'secret' ? `${name} needs ${label ? low(String(label).trim().replace(/\.$/, '')) : 'a secret'}.` : ask === 'browser' ? `${name} asks where to open a page.` : `${name} wants to run a command.`);
