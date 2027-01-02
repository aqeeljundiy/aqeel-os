// Where Flows meets Chat and Code (2 Jan 2027, owner: no prompt bar of its own, it stands in the right panel and the chat is where
// you say things). Small, because Chat loads it with every chat: the tab, the cards and their styles come when a flow is there.
//   flowsOf(steps)       the flows an answer made, changed or tried out, from the steps of its "flows" tool
//   aboutLine/aboutOf    a message about the open flow says so in the line that names tools, which every list and title already hides
//   mountTab(el, A, o)   the tab, for Chat's panel, Code's panel and the Flows page; openFlow() and onFlow(fn) say which flow stands in it
//   flowCards(A, o)      the card and the questions under an answer, always with the flow as it is now
const TOOL = /(^|_)flows$/, ID = /\bfl_\w+/, ABOUT = /^flows for (.+) \((fl_\w+)\)$/;
const MAKES = ['draft', 'change', 'test'];
export const flowStep = s => TOOL.test(s?.tool || '') && MAKES.includes(s.args?.action);
export const flowsOf = steps => [...new Set((steps || []).filter(s => flowStep(s) && s.done && !s.failed && !s.slip).map(s => ID.exec(String(s.out || ''))?.[0]).filter(Boolean))];
// A draft the tool refused and the agent then put right is a try of its own, not a failure for you to read about.
// While the agent works (live) nothing is called failed, afterwards only what it never got right.
export function mend(steps, live) {
  let ok = !!live;
  for (const s of [...steps].reverse()) {
    if (!s.done || !TOOL.test(s.tool || '')) continue;
    if (s.failed || s.slip) { s.slip = true; s.failed = !ok; } else if (MAKES.includes(s.args?.action)) ok = true;
  }
}
export const aboutLine = f => `flows for ${String(f.name || 'this flow').replace(/[,()[\]\n]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60) || 'this flow'} (${f.id})`;
export const aboutOf = t => { const m = ABOUT.exec(String(t || '')); return m ? { id: m[2], name: m[1] } : null; };

// Where a lost app is put right. You are on another page by then, so the flow says itself that the app is back, with the way to it:
// a tester signed in, saw "Working" and then had to look for the order it was about (2 Jan 2027).
let watch = 0;
export function putRight(A, app, act, id, agent) {
  clearInterval(watch); let n = 0;
  const me = A.me, lost = c => c.state === 'broken' || c.needs?.some(x => x.app === app && !['connected', 'waiting'].includes(x.state));
  if (id) watch = setInterval(async () => {
    if (++n > 75 || A.me !== me) return clearInterval(watch);
    const c = document.hidden ? null : await A.ui('/flows/' + encodeURIComponent(id) + '/card').catch(() => null);
    if (!c || lost(c) || n > 75) return;
    clearInterval(watch); n = 99; A.loadBell?.().catch(() => {});
    if (open?.id === id) return;
    A.toast(`${c.needs?.find(x => x.app === app)?.name || 'The app'} ${act === 'connect' ? 'is connected' : 'works again'}${c.state === 'draft' ? '' : `, “${c.name}” goes on`}`, '', { label: 'Open Flow', stay: 30000, run: () => A.go(A.href('automations', 'flows', id)) });
  }, 4000);
  A.go(act === 'connect' ? A.href('abilities', 'mcp', 'connect', app, ...agent ? [agent] : []) : A.href('abilities', 'logins', 'open', app));
}

let open = null, next = null; const subs = new Set();
export const openFlow = () => open;
export const onFlow = fn => { subs.add(fn); return () => subs.delete(fn); };
function tell(f) { open = f?.id ? { id: f.id, name: f.name, agent: f.agent, chat: f.chat } : null; for (const fn of [...subs]) try { fn(open); } catch (e) { console.error(e); } }
// Change in Chat on the Flows page: the chat it takes you to starts with that flow as what you talk about
export const keepFlow = f => { next = f; };
export const keptFlow = agent => { const f = next; next = null; return f && f.agent === agent ? f : null; };
// chats with a flow carry a bolt in the list; asked at most once a minute per agent, and a refusal is no flows
const CHATS = new Map();
export async function flowChats(A, agent) {
  const was = CHATS.get(agent); if (was && was.me === A.me && Date.now() - was.at < 60000) return was.ids;
  const ids = await A.ui('/flows', { q: { agent } }).then(x => new Set((x?.flows || []).map(f => f.chat).filter(Boolean)), () => was?.me === A.me ? was.ids : new Set());
  CHATS.set(agent, { me: A.me, at: Date.now(), ids }); return ids;
}

export async function mountTab(el, A, o = {}) {
  // asked for together: on a slow line one after the other took many times as long
  const [m] = await Promise.all([import('./flow-tab.js'), import('./flow-picture.js'), import('./flow-pick.js'), import('./system-lib.js'), A.css('../flow')]);
  if (!el.isConnected || o.gone?.()) return null;
  const t = m.mountFlows(el, A, { ...o, onShow: f => { tell(f); o.onShow?.(f); } });
  return { ...t, leave() { t.leave(); tell(null); } };
}

// Code's side panel (code-panel.js): flows live on the AI box, so this tab also works while the computer is off
export function flowsTab(ctx, tools, body) {
  let t = null, left = false, want = '';
  const chat = () => (ctx.c?.id ? 'code:' + ctx.c.id : '');
  mountTab(body, ctx.A, { chat, flow: want, gone: () => left }).then(x => { t = x; if (want) t?.open(want); });
  return { leave() { left = true; t?.leave(); }, go(id) { want = id || ''; if (t) want ? t.open(want) : t.list(); }, changed: () => t?.refresh?.(), shown: () => t?.refresh?.(), pointed: () => t?.list() };
}

// o: { el (one element that outlives repaints), soon(), say(text, id), open(id) }
export function flowCards(A, o) {
  const got = new Map(), asked = new Map(); let lib = null, unwire = null, gone = false;
  async function load(id) {
    const n = (asked.get(id) || 0) + 1; asked.set(id, n);
    try {
      const [m, f] = await Promise.all([import('./flow-cards.js'), A.ui('/flows/' + encodeURIComponent(id) + '/card')]);
      if (gone || asked.get(id) !== n) return;
      if (!lib) { lib = m; unwire = m.wire(o.el, A, { say: text => o.say(text, last), open: o.open }); }
      if (JSON.stringify(got.get(id)) !== JSON.stringify(f)) { got.set(id, f); o.soon(); }
    } catch (e) { if (!gone && asked.get(id) === n && [401, 403, 404].includes(e.status)) { got.set(id, null); o.soon(); } }   // deleted, or not yours: no card
  }
  let last = '';
  return {
    html(id, ask) {
      if (ask) last = id;
      if (!asked.has(id)) load(id);
      const f = got.get(id); return f && lib ? lib.flowCard(f, A) + (ask ? lib.flowAsk(f, A) : '') : '';
    },
    name: id => (got.get(id) || {}).name || '',
    again() { for (const id of asked.keys()) load(id); },
    leave() { gone = true; unwire?.(); },
  };
}
