// The repairs of Things stuck, the bell and Health that need some thought before they are a button (25 Dec 2026, everything the old
// bottlenecks.js could do): a schedule that wakes the AI for nothing, a repair in several steps, an answer in your own words, and
// where a place the server names is in this design. No page and no network here, so scripts/v3-system-repairs.test.mjs reads it as it is.
import { alone } from '../fmt.js';

// a schedule that mostly woke the AI for nothing (design-guard.mjs): change it here when a button can, else the agent is asked to
// change it. [label, choice, the main one]; choice 'apply' and 'keep' act at once, the others come back with the words for the agent
export function designActs(j) {
  const first = j.mechanical ? [[j.label || 'Apply It', 'apply', true]]
    : j.how === 'slim' ? [['Ask to Make It Lighter', 'slim', true]]
      : [[j.checked ? 'Ask for a Sharper Check' : 'Make It a Check', 'check', true], ...(j.events?.length ? [['Start It from an Event', 'event', false]] : [])];
  return [...first, ['Keep as It Is', 'keep', false]];
}

// the steps of a repair, from acts [label, run, main, { step, say, alt, done }]: each step once, with its own buttons; an alternative
// ("Take it out of the priority list" next to a sign-in) belongs to its step and is never a step of its own.
// now: the first step still open that has a button; its buttons are the item's own, the other open steps keep theirs in the list
export function stepsOf(acts) {
  const all = (acts || []).filter(a => a[3]?.step), list = [...new Set(all.filter(a => !a[3].alt).map(a => a[3].step))].map(n => {
    const own = all.filter(a => a[3].step === n), head = own.find(a => !a[3].alt);
    return { n, say: head[3].say || head[0], done: !!head[3].done, acts: head[3].done ? [] : own.filter(a => a[1]) };
  });
  return { list, many: list.length > 1, now: list.find(s => !s.done && s.acts.length) || null };
}
// the server's acts of a need in that form: the first open one that is not an alternative leads
export function needActs(acts, run) {
  const first = acts.find(a => a.do !== 'done' && !a.alt);
  return acts.map(a => [a.label, a.do === 'done' ? null : () => run(a), a === first, a.step ? { step: a.step, say: a.say, alt: !!a.alt, done: a.do === 'done' } : null]);
}

// an answer in your own words: a bare number also goes along as a number (times and limits)
export const otherAnswer = v => { const text = String(v || '').trim(); return { choice: 'other', text, ...(/^[0-9]+$/.test(text) ? { value: +text } : {}) }; };

// a place the server names by its old address (need-action.mjs PLACES), here
export function placeHref(a) {
  const to = String(a.to || '/system/health').replace(/^#?\/?/, '/'), tab = a.tab?.[1];
  if (to === '/models/models') return '#/models';
  if (to === '/abilities/connections') return tab === 'Apps' ? '#/abilities/mcp' : '#/abilities/logins';
  return '#' + to;
}

const SRC = { whatsapp: 'WhatsApp', telegram: 'Telegram', slack: 'Slack', discord: 'Discord', signal: 'Signal', api_server: 'aqeelOS', cli: 'the command line', cron: 'a schedule' };
// why an agent needs it, how often it said so, and where it was asked, as short lines under an item; none when the server kept nothing
export function whyLines(x, when = '') {
  const p = String(x.purpose || '').trim(), f = x.from || {}, ask = String(f.ask || '').trim(), src = f.source ? SRC[f.source] || f.source : '';
  return [p ? 'Why: ' + alone(p.replace(/^to /i, '')) : '', ask ? `Asked for “${alone(ask)}”` + ([f.who, src, when].some(Boolean) ? ', ' + [f.who, src, when].filter(Boolean).join(', ') : '') : '', x.count > 1 ? `Reported ${x.count} times` : ''].filter(Boolean);
}
