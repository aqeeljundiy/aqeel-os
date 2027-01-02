// Presentation groups never select a recipient. Message reads, approvals and links
// always name a single authorized session, even when several people share a row.
import { esc, when, plural } from '../fmt.js';
import { icon } from '../icons.js';
import { srcName } from './chat-ui.js';
import { channelContext } from './chat-title.js';

export const records = s => s.members?.length ? s.members : [s];
export const includesSession = (s, id) => s.id === id || records(s).some(x => x.id === id);
export const pinKey = s => s.agent + '|' + (s.conversation ? 'conversation:' + s.conversation : s.id);
export const historyHref = (A, s) => A.href('chat', s.agent, s.id, 'history');
export const listHref = (A, s) => s.routeCount > 1 ? historyHref(A, s) : A.href('chat', s.agent, s.id);
export const sessionRow = (s, id) => s.id === id ? s : { ...s, ...records(s).find(m => m.id === id), id };
export function unreadCount(s, seen) {
  return records(s).reduce((n, m) => {
    const was = seen[s.agent + '|' + m.id];
    return n + (was != null ? Math.max(0, (m.message_count || 0) - was) : 0);
  }, 0);
}
export function shortTitle(title, length = 30) {
  const split = title.lastIndexOf(' / ');
  if (split < 1 || title.length <= length) return title;
  const prefix = title.slice(0, split), suffix = title.slice(split);
  const keep = Math.max(2, length - suffix.length - 1);
  return prefix.length <= keep ? title : prefix.slice(0, keep) + '…' + suffix;
}
export const locationText = s => channelContext(s) || (s.kd ? 'WhatsApp / Customer' : ['api_server', 'web', 'bot_room'].includes(s.source || 'web') ? 'aqeelOS' : srcName(s.source));
export function sourceType(place, hasLogo, title) {
  // Ordinals distinguish channels sharing a name, even with an abbreviated logo label.
  const generic = /^(WhatsApp|Telegram) (group|direct chat|chat)$/.test(title);
  if (generic && hasLogo) return place.match(/ · (\d+)$/)?.[1] ? 'No. ' + place.split(' · ').at(-1) : '';
  return hasLogo && place.includes(' / ') ? place.split(' / ').slice(1).join(' / ') : place;
}
export const searchRow = (s, title, q) => [title, s.originalTitle, locationText(s), s.said, s.preview].some(v => String(v || '').toLowerCase().includes(q));

export const senderLabel = s => s.routes?.length > 1 ? s.routes.find(g => g.route === s.route)?.label || '' : '';

export function historyHtml(A, agent, h, status) {
  const rows = (h.routes || []).map((group, i) => {
    const label = group.label || 'Conversation ' + (i + 1);
    const links = group.sessions.map(s => {
      const date = when(s.last_active || s.started_at), state = status(s.id);
      const title = s.active ? 'Current' : 'Earlier';
      const note = [date, s.boundary, plural(s.message_count || 0, 'message')].filter(Boolean).join(' · ');
      return `<a class="cx-history-link" href="${esc(A.href('chat', agent, s.id))}">${icon(s.active ? 'chat' : 'clock')}<span class="two"><span>${title}</span><small>${esc(note)}</small></span>${state ? `<span class="tag">${esc(state)}</span>` : ''}${icon('right', 'chev')}</a>`;
    }).join('');
    return `<section>${h.routes.length > 1 ? `<h3>${esc(label)}</h3>` : ''}${links}</section>`;
  }).join('');
  const manual = h.external && h.route && h.routes?.length === 1 && h.routes[0].route === h.route && ['telegram', 'whatsapp'].includes(h.source) && !h.person;
  return `<div class="cx-history"><h2>Conversation history</h2>${h.routes?.length > 1 ? '<p>Choose a sender to view their history.</p>' : ''}${rows || '<p>No history available.</p>'}${manual ? `<p class="cx-history-help">Use the reset command in the original ${esc(srcName(h.source))} chat or topic to start fresh. History stays here.</p>` : ''}</div>`;
}

// Validate the exact sender route again at the moment of the click. A history
// result displayed five minutes ago is not permission to reuse a private chat.
export async function followUp(A, s, start, alive) {
  const viewer = A.me, agent = s.agent;
  const h = await A.ui('/chat/history', { q: { agent, sid: s.id } });
  if (A.me !== viewer || !alive()) return;
  const group = h.routes?.find(g => g.sessions.some(x => x.id === s.id));
  if (!group?.route || group.route !== h.route || h.person || !!h.external !== !!s.external || (s.route && s.route !== group.route) || (s.conversation && s.conversation !== h.conversation)) throw Error('This conversation changed. Open it again.');
  if (h.external && h.privateSid) return A.go(A.href('chat', agent, h.privateSid));
  start({ id: s.id, title: [s.name || h.listInfo?.title || h.title || 'Original chat', senderLabel(h)].filter(Boolean).join(' · '), private: !!h.external, route: group.route, conversation: h.conversation });
}

// Recheck before first send, including when the draft was queued offline.
export async function mayStartPrivate(A, agent, from) {
  const viewer = A.me;
  const h = await A.ui('/chat/history', { q: { agent, sid: from.id } });
  return viewer === A.me && !!h.external && !h.person && !h.privateSid &&
    !!from.route && h.route === from.route && h.conversation === from.conversation &&
    !!h.routes?.some(g => g.route === from.route && g.sessions.some(x => x.id === from.id));
}
