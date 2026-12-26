// System › Settings › Anonymous usage (25 Dec 2026: only the old design had it, boot.js Metrics): may the engine count which features an
// agent uses, and may those counts go to its makers. Each agent answers for itself, so every agent has its row. No pop-up asks for it
// (owner, 7 Nov 2026: annoying). Data: GET and PUT /hapi/shared-metrics/consent { enabled, send }, read when this group is opened.
import { esc, alone } from '../fmt.js';
import { note, preCard } from '../ui.js';
import { box, rows, pick } from './system-lib.js';

export const CHOICES = [['send', 'Share the counts', 'They go to Nous, the makers of the engine', { enabled: true, send: true }],
  ['local', 'Keep on this box', 'Counted, and sent to nobody', { enabled: true, send: false }], ['off', 'No thanks', 'Nothing is counted', { enabled: false, send: false }]];
export const choiceOf = c => (!c || !c.decided ? '' : !c.enabled ? 'off' : c.send ? 'send' : 'local');
export function countSay(c) {
  if (!c || c._err) return `Its choice did not load. ${alone(c?._err?.message || 'The engine did not answer')}.`;
  if (c.managed) return 'Set by the policy of your organisation, so it cannot be changed here';
  if (c.reask) return 'Please choose again: an older version could save “No thanks” before anyone saw the question';
  return { send: 'Counts go to the makers of the engine', local: 'Counts stay on this box', off: 'Nothing is counted', '': 'Not chosen yet, so nothing is sent' }[choiceOf(c)];
}
export const readCounts = async A => Object.fromEntries(await Promise.all(A.agents.map(async a => [a, await A.h('/shared-metrics/consent', a).catch(e => ({ _err: e }))])));
export function countsCard(A, U) {
  if (!U) return `<section class="card">${preCard('Asking every agent')}</section>`;
  return box('Anonymous usage counts', rows(A.agents.map(a => { const c = U[a], now = CHOICES.find(x => x[0] === choiceOf(c));
    return { lead: A.av(a, 24), main: esc(A.agentName(a)), sub: esc(countSay(c)), right: pick('count:' + a, c?._err ? 'Try Again' : now ? now[1] : 'Choose', { disabled: !!c?.managed, attrs: `aria-label="Anonymous usage of ${esc(A.agentName(a))}"` }) }; }), { cls: 'sy-counts' }), { flush: true })
    + note('Only counts: how often features run, how long things take and how often something fails. Never what you or an agent write, your files, folder names, keys or error texts.', 'info', '');
}
// what the picker of one agent offers; done(agent, answer) after the engine saved it
export function countMenu(A, U, agent, done) {
  const c = U?.[agent];
  if (c?._err) { A.act(null, () => A.h('/shared-metrics/consent', agent, { fresh: true })).then(v => v !== undefined && done(agent, v)); return []; }
  return CHOICES.map(([k, l, two, body]) => ({ label: l, two, on: choiceOf(c) === k, run: async () => {
    const v = await A.act(null, () => A.h('/shared-metrics/consent', agent, { method: 'PUT', body }), k === 'off' ? `Nothing is counted for ${A.agentName(agent)}` : k === 'send' ? `${A.agentName(agent)} shares anonymous counts now` : `The counts of ${A.agentName(agent)} stay on this box`);
    if (v !== undefined) done(agent, v || { decided: true, ...body });
  } }));
}
