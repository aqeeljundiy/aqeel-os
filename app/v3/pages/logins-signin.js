// Connections, signing in to a Google, Microsoft or Slack account (25 Dec 2026, brought over from the classic design:
// google-connect.js, microsoft-connect.js, slack-connect.js). The provider's page opens in its own tab; this panel stays,
// says what to press there, asks the server until it is done, and says why when it did not work.
//   POST /ui/<kind>/connect {agent, name, services, reconnect} -> {url, state, paste} (Slack: {url, flow})
//   GET /ui/<kind>/result?state=   GET /ui/slack/flow?agent=&id=   POST /ui/google/finish {address} (a Desktop client:
//   Google ends on a page that does not load, and its address is pasted here)
import { esc, alone, listWords } from '../fmt.js';
import { btn, field, note, toggle } from '../ui.js';
import { drawerOf, line } from './abilities-kit.js';
import { ring } from './chat-ui.js';

const NAMES = { google: 'Google', microsoft: 'Microsoft', slack: 'Slack' };
const wait = ms => new Promise(r => setTimeout(r, ms));
// what the server says about a sign-in, in one shape: { waiting } | { ok, email, apisOff } | { error }
export function outcome(kind, j) {
  if (kind !== 'slack') return j?.waiting ? { waiting: true } : j?.ok ? j : { error: alone(String(j?.error || '').replace(/\s*Press (Connect|Try again)( again)?\.?\s*$/, '') || 'The sign-in did not finish') };
  const s = String(j?.status || '');
  return /complete|success|done|approved/.test(s) ? { ok: true } : /fail|error|expired|cancel/.test(s) ? { error: alone('Slack did not finish the sign-in' + (j.error ? ': ' + j.error : '')) } : { waiting: true };
}

// c: { kind, agent, name?, services?, reconnect?, email? }; done() after it worked
export async function signInAt(A, b, c, done) {
  const NAME = NAMES[c.kind], who = A.agentName(c.agent);
  // the tab opens on the press itself: a tab opened after a wait is blocked as a pop-up
  const w = window.open('about:blank', '_blank');
  const j = await A.act(b, () => A.ui(`/${c.kind}/connect`, { body: { agent: c.agent, name: c.name || undefined, services: c.services, reconnect: !!c.reconnect } }));
  if (!j?.url || !/^https?:\/\//i.test(j.url)) { w?.close(); return; }
  if (w) { w.opener = null; w.location.href = j.url; }
  const again = () => signInAt(A, null, c, done);
  const d = drawerOf(A, { title: c.reconnect ? `Sign in to ${NAME} again` : `Connect ${NAME}`, sub: esc(c.email ? `${c.email}, for ${who}` : `For ${who}`), label: `Sign in to ${NAME}`, body: '' });
  const body = d.querySelector('.drawer-body'), foot = d.querySelector('.drawer-foot'), open = label => btn(label, { href: j.url, blank: 1, icon: 'external' });
  body.innerHTML = `<div class="ab-form"><div class="cn-wait" role="status">${ring(20)}<span class="two"><span>${esc(w ? `Finish in the ${NAME} tab that opened` : `Open ${NAME} to sign in`)}</span><small>${esc(w ? 'Press Allow there. This updates by itself.' : 'Your browser did not open it by itself')}</small></span></div>
    ${j.paste ? field({ name: 'address', label: 'The address Google ended on', placeholder: 'http://localhost/?state=...', hint: 'After you press Allow, Google opens a page that does not load. Copy its whole address and paste it here.' }) : ''}
    ${c.kind === 'slack' ? '<p class="ch-quiet">If Slack says the app needs approval, an admin of the Slack workspace approves it once</p>' : ''}</div>`;
  foot.innerHTML = `${open(w ? `Open ${NAME} Again` : `Open ${NAME}`)}<span class="grow"></span>${j.paste ? btn('Finish', { kind: 'dark', act: 'finish' }) : btn('Close', { attrs: 'data-close' })}`;
  let live = true; const here = () => live && body.isConnected && !!body.querySelector('.cn-wait');
  const good = x => {
    live = false; A.closeDrawer();
    A.toast(`${x.email || NAME} is connected to ${who}${x.apisOff?.length ? `. ${listWords(x.apisOff)} ${x.apisOff.length > 1 ? 'are' : 'is'} switched off in Google Cloud, so turn ${x.apisOff.length > 1 ? 'them' : 'it'} on there` : ''}`);
    done?.(x);
  };
  const bad = why => {
    live = false; if (!body.isConnected) return;
    body.innerHTML = `<div class="ab-form">${note(esc(why), 'warn', 'neg')}</div>`;
    foot.innerHTML = `<span class="grow"></span>${btn('Close', { attrs: 'data-close' })}${btn('Try Again', { kind: 'dark', act: 'again' })}`;
  };
  foot.onclick = async e => {
    const t = e.target.closest('[data-act]'); if (!t) return;
    if (t.dataset.act === 'again') return again();
    const i = body.querySelector('[name="address"]'), f = i.closest('.field'), v = i.value.trim();
    f.classList.toggle('bad', !v); if (!v) { f.querySelector('.field-msg').textContent = 'Paste the address first'; return i.focus(); }
    const x = await A.act(t, () => A.ui('/google/finish', { body: { address: v } })); if (x && here()) good(x);
  };
  const ask = () => (c.kind === 'slack' ? A.ui('/slack/flow', { q: { agent: c.agent, id: j.flow } }) : A.ui(`/${c.kind}/result`, { q: { state: j.state } }));
  if (!(c.kind === 'slack' ? j.flow : j.state)) return;
  for (let n = 0; n < 150; n++) {
    await wait(2000); if (!here()) return;
    let x; try { x = outcome(c.kind, await ask()); } catch (e) { continue; } // not reached this time: asked again
    if (!here()) return;
    if (x.ok) return good(x);
    if (x.error) return bad(x.error);
  }
  if (here()) bad('This sign-in took too long');
}

// a new Google account: what it may be used for, and a short name when the agent has one already
// services: { drive: 'Drive', ... } from /ui/google/state
export function googleForm(A, agent, services, second, done) {
  const keys = Object.keys(services || {}), on = new Set(keys);
  const d = drawerOf(A, { title: 'Connect a Google account', sub: esc(`For ${A.agentName(agent)}`), body: `<div class="ab-form">
    ${second ? field({ name: 'name', label: 'A short name', placeholder: 'work', hint: `${A.agentName(agent)} has a Google account already, and tells them apart by this name` }) : ''}
    <div class="field"><span>What it may use</span><div class="ch-rows">${keys.map(k => line('', esc(services[k]), '', toggle(true, `data-svc="${esc(k)}"`, services[k]))).join('')}</div></div></div>`,
  foot: `<span class="grow"></span>${btn('Cancel', { attrs: 'data-close' })}${btn('Connect', { kind: 'dark', act: 'go' })}` });
  d.querySelector('.drawer-body').onclick = e => { const t = e.target.closest('[data-svc]'); if (!t) return; const v = t.getAttribute('aria-checked') !== 'true'; t.setAttribute('aria-checked', v); on[v ? 'add' : 'delete'](t.dataset.svc); };
  d.querySelector('.drawer-foot').onclick = e => {
    const b = e.target.closest('[data-act="go"]'); if (!b) return;
    const i = d.querySelector('[name="name"]');
    if (i && !i.value.trim()) { const f = i.closest('.field'); f.classList.add('bad'); f.querySelector('.field-msg').textContent = 'Give it a short name first'; return i.focus(); }
    if (!on.size) return A.toast('Pick at least one thing it may use', 'neg');
    signInAt(A, b, { kind: 'google', agent, name: i?.value.trim() || '', services: keys.filter(k => on.has(k)) }, done);
  };
}
