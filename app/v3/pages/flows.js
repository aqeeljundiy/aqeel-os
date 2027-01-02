// Flows (2 Jan 2027, in place of n8n): every flow you may see, on a page of its own with room for the picture. It is the same tab as
// in the side panel of Chat and Code (flow-tab.js). Words are said in a chat: New Flow opens a new one with your agent, Change in Chat
// the one the flow was made in. #/automations/flows/<id> is one flow, for a link in a message or under Needs you.
import { btn, failBox, preCard } from '../ui.js';
import { mountTab, keepFlow } from './flow-host.js';
import { openScreen, close } from './chat-screen.js';
import { takesMessages } from './chat-thread.js';

export async function render(A, r, el) {
  const styled = A.css('automations');
  el.innerHTML = `<div class="card fl-page">${preCard('Loading flows')}</div>`;
  let now = null, t = null;
  // the chat it was made in, when it is still there and yours to write in
  const chatOf = async (a, id) => {
    if (!id || id.startsWith('code:')) return 'new';
    try { const h = await A.ui('/chat/history', { q: { agent: a, sid: id } }); return h.id === id && !h.external && !h.person && takesMessages(h.source) ? id : 'new'; }
    catch (e) { return [403, 404].includes(e.status) ? 'new' : id; }
  };
  const toChat = async f => {
    const a = f?.agent || A.curAgent(), chat = await chatOf(a, f?.chat); if (!r.alive()) return;
    if (f) keepFlow(f);
    if (!A.phone()) openScreen(A, 'flows', { agent: a, flow: f?.id || '' });
    A.go(A.href('chat', a, chat));
  };
  const draw = () => {
    const bar = A.bar(now ? btn('Change in Chat', { act: 'chat', icon: 'chat' }) : btn('New Flow', { act: 'chat', icon: 'plus', kind: 'dark' }));
    bar.onclick = e => { if (e.target.closest('[data-act="chat"]')) toChat(now); };
  };
  close(); draw();
  try {
    const tab = mountTab(el.firstElementChild, A, {
      flow: r.arg[0] || '', gone: () => !r.alive(),
      onPick: id => history.pushState(null, '', A.href('automations', 'flows', id)),
      onShow: f => { const was = now?.id; now = f || null; if (r.alive() && was !== now?.id) { A.crumb(now?.name); draw(); } },
    });
    [t] = await Promise.all([tab, styled]);
  } catch (e) { if (r.alive()) el.innerHTML = failBox('the flows', e); }
  return () => { t?.leave(); const bar = document.querySelector('#bar-extra'); if (bar) bar.onclick = null; };
}
