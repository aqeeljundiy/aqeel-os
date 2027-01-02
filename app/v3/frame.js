// aqeelOS v3, the frame around every page (21 Dec 2026, boards "Apps9 aqeelOS Frame"): the top bar's own buttons (things
// stuck, the bell, search, light or dark), the banner under the bar, the account menu with Preferences and Switch agent,
// your profile, and the menu counts. Everything comes from the server; nothing is shown that it did not say.
//   Things stuck: /ui/bottlenecks, only what truly needs a person (bottlenecks.mjs), each with the one button that does it.
//   The bell: /ui/news, "Needs you" (the same items) and "You started it" (runs you asked for that finished), and before them your
//   chats that wait for a yes (/ui/chat/now), which you can answer here (23 Dec 2026, boards "Notifications").
import { brandLogo, brandOf } from './cues.js';
import { icon } from './icons.js';
import { keyNames, esc, ago, plural, initials, toneOf, listWords, words, alone } from './fmt.js';
import { empty, skLines, tag, toggle, field, codeBoxes, wireCode, steps as stepList, banner } from './ui.js';
import { needWords, waitingChats, waitingAge, choiceOf, askedIn, YES } from './pages/chat-bell.js';
import { codeNow, listWaits, sameChat, hear, waitRow, tellOutside, alertsOn, soundOn, setAlerts, setSound } from './pages/code-bell.js';
import { accountHref, loginHref, low } from './pages/needs.js';
import { designActs, stepsOf, needActs, otherAnswer, placeHref, whyLines } from './pages/repairs.js';
import { mainStatus } from './pages/box-lib.js';
import { agentTags } from './pages/chat-agents.js';
import { startFresh } from './fresh.js';

let A, $, emojis = null, noBoard = false;   // noBoard: the task board plugin is not installed, so it is not asked again
// A profile edit may replace A.me. A new sign-in, even to the same account, starts a new frame.
let sameFrame = () => false;
const later = new Map();
function beginFrame() {
  const id = A.me.id, current = () => sameFrame === current && !!A.me && A.me.id === id;
  sameFrame = current;
  for (const timer of later.values()) clearTimeout(timer);
  later.clear();
  return current;
}
const poll = (name, fn, every, first = 1500, background = false) => {
  const current = sameFrame;
  const run = async () => {
    if (!current()) return;
    if (background || !document.hidden) await fn().catch(() => {});
    if (current()) later.set(name, setTimeout(run, every));
  };
  clearTimeout(later.get(name)); later.set(name, setTimeout(run, first));
};

// ---------------------------------------------------------------- what needs a person: actions per kind (old bottlenecks.js)
const KIND_IC = { cadence: 'calendar', design: 'calendar', budget: 'pulse', estop: 'pause', conflict: 'warn', instructions: 'doc', access: 'lock', signin: 'key', account: 'key', schedule: 'calendar', invite: 'applicants', report: 'warn', down: 'pulse', update: 'refresh', ticket: 'note', channel: 'chat', system: 'settings', question: 'sparkle', accounts: 'key', apps: 'link', kirimdev: 'phone', group: 'users', stopped: 'calendar', repeat: 'chat', alerts: 'bell', wagroup: 'users', dropped: 'chat', handoff: 'chat', customer: 'chat', comment: 'chat', unanswered: 'chat', twice: 'pulse', skill: 'note', google_api: 'globe', github_token: 'key' };
const KIND_TONE = { estop: 'neg', report: 'neg', down: 'neg', budget: 'cau', conflict: 'cau', account: 'cau', signin: 'cau', question: 'blue', access: 'blue', invite: 'blue', ticket: 'blue' };
const post = (path, body) => A.ui(path, { body: body || {} });
const away = href => () => { A.closeDrawer(); A.go(href); return 'away'; };

// one item about several schedules: each schedule stands on its own line with its own buttons (25 Dec 2026: the name after each button, five in a row, could not be read)
const perJob = (x, j) => (x.jobs.length > 1 ? { job: String(j.name || '').replace(/^\[[^\]]*\]\s*/, '') || 'A schedule', id: j.job } : null);
// [label, run, primary, {step, say, done} or {job, id}]; run returns 'away' when it left the page, 'field' when it opened words
function actions(x) {
  const ids = [x.id, ...(x.also || [])];
  const done = () => Promise.all(ids.map(id => post('/bottlenecks/done', { id })));
  const remind = () => Promise.all(ids.map(id => post('/bottlenecks/later', { id }))).then(() => A.toast('It comes back tomorrow'));
  const k = x.kind;
  if (k === 'question') return null;   // drawn as choices
  if (k === 'account') { const s = x.account?.state; return s === 'exhausted' || s === 'credit' ? [['Add an Account', away('#/models'), true]] : [s === 'rejected' ? ['Paste a New Key', away('#/models'), true] : ['Sign In Again', away(accountHref(A, x.account?.key)), true]]; }
  if (k === 'google_api') return [['Switch On the Google APIs', () => { if (x.data?.link) window.open(x.data.link, '_blank', 'noopener'); }, true]];
  if (k === 'github_token') return [['Paste the Token', c => wordsField(c, { ph: 'github_pat_', go: 'Save', secret: true }, async v => { await post('/health/fixer-token', { token: v }); A.toast('Saved. The fixer opens its pull requests.'); }), true]];
  const retry = first => ['Ask ' + (A.agentName(x.agent) || 'the agent') + ' to Retry', async () => { await done(); A.prompt_(x.agent, 'That should be fixed now: ' + needWords(x, A.agentName).title.replace(/\.$/, '') + '. Please try again.', x.from?.chat); return 'away'; }, first, { btn: true }];
  // what repairs it comes first, then asking the agent to go on (board "Things Stuck", 23 Dec 2026: Ask to Retry stood alone)
  if (x.acts?.length && ['report', 'alerts', 'apps'].includes(k)) return [...needActs(x.acts, a => needAct(a, x)), ...(k === 'report' ? [retry(false)] : [])];
  if (k === 'instructions') return [['Read the Changes', away(A.href('agents', 'profiles', x.agent || 'default')), true]];
  if (k === 'signin') return [['Sign In Again', away(loginHref(A, x.signin?.name)), true]];
  if (k === 'cadence') return (x.jobs || []).flatMap(j => { const g = perJob(x, j); return [...(j.suggest ? [['Add a Check', async () => { await post('/run-gates/decide', { agent: x.agent, job: j.job, choice: 'check' }); A.toast('Check added'); }, true, g]] : []), ['Keep Every ' + j.every + ' Min', async () => { await post('/run-gates/decide', { agent: x.agent, job: j.job, choice: 'keep' }); A.toast('Kept as it is'); }, !j.suggest, g]]; });
  // what a button cannot change here, the agent is asked to change: the words come from the server (design-guard.mjs askFor)
  if (k === 'design') return (x.jobs || []).flatMap(j => designActs(j).map(([label, choice, main]) => [label, async () => {
    const r = await post('/design-guard/decide', { agent: x.agent, job: j.job, choice });
    if (choice === 'keep' || choice === 'apply') { A.toast(choice === 'keep' ? 'Kept as it is' : j.how === 'script' ? 'Done. It runs as a script now, with no AI' : 'Done. A check runs before each start now'); return; }
    A.prompt_(r.agent || x.agent, r.ask); return 'away';
  }, main, perJob(x, j)]));
  // the sides stand in the item in full, each with its letter; none is preferred
  if (k === 'conflict') return [...(x.sides || []).map((d, i) => ['Keep ' + letter(i), async () => { await post('/conflicts/decide', { cid: x.cid, choice: d.key }); A.toast('Done. The other versions are removed.'); }, false, { btn: true }]),
    ['Something Else', c => wordsField(c, { rows: true, label: 'What should count instead', go: 'Choose' }, async v => { await post('/conflicts/decide', { cid: x.cid, ...otherAnswer(v) }); A.toast('Done. Your words count now.'); }), false]];
  if (k === 'access') return A.isAdmin() ? [['Allow', async () => { await post('/access/decide', { rid: x.rid, ok: true }); A.toast('Allowed. It is ready in about a minute.'); }, true], ['Decline', async () => { await post('/access/decide', { rid: x.rid, ok: false }); A.toast('Declined'); }, false]] : [];
  if (k === 'schedule') return [['Run Again', async () => { await A.h('/cron/jobs/' + encodeURIComponent(x.job.id) + '/trigger', x.agent, { method: 'POST', body: {} }); await done(); A.toast('Running again'); }, true], ['Open Schedules', away('#/automations/schedules'), false]];
  if (k === 'invite') return [['Make a New Link', async () => { const i = x.invite; const r = await post('/people/invite', { name: i.name, role: i.role, roleId: i.roleId, caps: i.caps, agents: i.agents, ownAgent: i.ownAgent }); await navigator.clipboard.writeText(location.origin + '/#invite/' + r.code).catch(() => {}); await done(); A.toast('A new link is copied. It works for 7 days.'); }, true]];
  if (k === 'report') return [retry(true)];
  if (k === 'accounts') { const id = x.data?.account; return id ? [['Keep It', async () => { await post('/connected-accounts/approve', { id }); await done(); A.toast('Kept. It shows under Connections.'); }, true], ['Disconnect', async () => { if (!await A.confirm({ title: 'Disconnect ' + (x.data.label || 'this login') + '?', body: 'Every agent loses it at once. To use it again, someone has to sign in again.', yes: 'Disconnect', no: 'Keep' })) return 'kept'; await post('/connected-accounts/disconnect', { id }); await done(); A.toast('Disconnected'); }, false]] : [['Open Connections', away('#/abilities/logins'), true]]; }
  if (k === 'apps') return [['Open Apps', away('#/abilities/mcp'), true]];
  if (k === 'channel') { const c = x.channel || {}; return [[c.id === 'whatsapp' && c.needs_link ? 'Link WhatsApp Again' : 'Reconnect It', c.id === 'whatsapp' && c.needs_link ? away('#/channels/channels/add/whatsapp/' + encodeURIComponent(c.agent || 'default')) : async () => { await post('/channels/reconnect', { agent: c.agent, platform: String(c.id).split('-')[0] }); A.toast('Reconnecting'); }, true]]; }
  if (k === 'wagroup') return [['Reconnect WhatsApp', async () => { await post('/channels/reconnect', { agent: x.agent, platform: 'whatsapp' }); A.toast('Reconnecting WhatsApp'); }, true]];
  if (k === 'estop') return [['Lift the Stop', async () => { await post('/engine/resume', {}); A.toast('Lifted. The agents take new work again.'); }, true]];
  if (k === 'budget') return [['Open Usage', away('#/system/usage'), true]];
  if (k === 'repeat') return [['Open the Post', () => { const u = x.data?.post || (/https:\/\/\S+?(?=\.?\s|$)/.exec(x.text || '') || [])[0]; if (u) window.open(u, '_blank', 'noopener'); }, true], ['I Deleted It', done, false]];
  if (k === 'kirimdev' && !x.info) return [['Open Kirimdev', away('#/channels/kirimdev'), true]];
  if (k === 'stopped') return [['Open Schedules', away('#/automations/schedules'), true]];
  if (k === 'group') { const tt = String(x.title || ''), dg = String(x.data?.group || '').replace(/\.$/, ''), g = (/Telegram group (.+?)\.?$/.exec(tt) || /\bto the (.+?) group\b/i.exec(tt))?.[1] || (dg && dg.split(' ').length <= 4 ? dg : '') || 'the group', bot = x.data?.bot ? '@' + x.data.bot : 'the agent\u2019s bot'; return [['Check Again', async () => { await post('/health/issues/retry', { id: x.id }).catch(() => {}); A.toast('Checking the group again'); }, true, { step: 1, say: 'Open the group ' + g + ' on Telegram' }], ['', null, false, { step: 2, say: 'Tap the group name, then Add members' }], ['', null, false, { step: 3, say: 'Search for ' + bot + ' and add it' }], ['', null, false, { step: 4, say: 'If it must read every message in the group, make it an admin' }]]; }
  if (k === 'ticket') return [['Answer Tickets', away('#/help/admin'), true]];
  if (k === 'alerts') { const id = /\bissue (i[0-9a-f]{8})\b/.exec((x.title || '') + ' ' + (x.text || ''))?.[1]; return id ? [['Try the Fix Again', async () => { await post('/health/issues/retry', { id }); await done(); A.toast('The fixer tries again'); }, true]] : [['Open Health', away('#/system/health'), true]]; }
  return [];
}
// a need the server worked out a button for (need-action.mjs)
function needAct(a, x) {
  switch (a.do) {
    case 'signin-app': return away(loginHref(A, a.name))();
    case 'signin-account': return away(accountHref(A, a.key))();
    // the sign-in belongs to the agent the item is about, so the page opens on that agent
    case 'google': return import('./pages/abilities-kit.js').then(k => { k.abAgent(A, a.agent || x.agent || 'default'); return away(A.href('abilities', 'logins', 'add', 'google'))(); });
    case 'screen': return import('./pages/chat-screen.js').then(m => { const id = a.agent || x.agent || 'default'; away(A.href('chat', id))(); m.openScreen(A, 'box', { agent: id }); return 'away'; });
    case 'copy': return navigator.clipboard.writeText(a.cmd).then(() => A.toast('Copied. Run it on the AI box, then press Check Again.'));
    case 'go': return away(placeHref(a))();
    case 'unlist-account': return A.confirm({ title: 'Take ' + a.name + ' out of the priority list?', body: 'Agents stop trying it. It stays on Models, where you can put it back.', yes: 'Take It Out', no: 'Keep', danger: false }).then(ok => ok ? post('/accounts/unlist', { key: a.key }).then(() => A.toast(a.name + ' is out of the priority list')) : 'kept');
    case 'remove-app': return A.confirm({ title: 'Remove ' + (a.app || a.name) + ' from ' + A.agentName(a.agent) + '?', body: 'That agent stops trying to use it. Nothing else changes.', yes: 'Remove', no: 'Keep' }).then(ok => ok ? A.h('/mcp/servers/' + encodeURIComponent(a.name), a.agent, { method: 'DELETE' }).then(() => A.toast((a.app || a.name) + ' is removed')) : 'kept');
    case 'recheck': return post('/health/issues/retry', { id: x.id }).then(() => A.toast('Checking it again'));
    case 'done': return Promise.resolve('kept');
    // a newer server may know a repair this page does not: say what still works, never send anyone to the old design
    default: return Promise.reject(new Error('This button needs a newer page. Reload aqeelOS, then press it again.'));
  }
}
// words typed right in the item: a key, or what to do instead
function wordsField(c, o, save) {
  const { box, back } = c;
  box.innerHTML = `<div class="st-in">${o.rows ? `<label class="field"><span>${esc(o.label || 'Tell the agent what to do instead')}</span><textarea class="input" rows="3" maxlength="400" placeholder="${esc(o.ph || '')}"></textarea></label>` : `<input class="input" type="${o.secret ? 'password' : 'text'}" autocomplete="off" spellcheck="false" placeholder="${esc(o.ph || '')}" aria-label="${esc(o.ph || o.go)}">`}<div class="st-acts"><button class="btn btn-sm btn-ghost" type="button" data-no>Cancel</button><button class="btn btn-sm btn-dark" type="button" data-ok>${esc(o.go)}</button></div></div>`;
  const inp = box.querySelector('input,textarea'); inp.focus(); oneDark(box.closest('.drawer-body'));
  box.querySelector('[data-no]').onclick = back;
  const go = async () => { const v = inp.value.trim(); if (!v) return inp.focus(); const b = box.querySelector('[data-ok]'); b.disabled = true; try { await save(v); c.after(); } catch (e) { b.disabled = false; A.toast(e.message || 'That did not work', 'neg'); } };
  box.querySelector('[data-ok]').onclick = go;
  inp.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); go(); } });
  return 'field';
}
// one dark button in the panel: the first thing that repairs something (23 Dec 2026; every item's was the same white)
function oneDark(root) {
  if (!root) return;
  root.querySelectorAll('.btn-dark[data-mainb]').forEach(b => b.classList.remove('btn-dark'));
  if (!root.querySelector('.st-in')) root.querySelector('[data-mainb]')?.classList.add('btn-dark');
}
// the buttons of one item: the one main button, then Remind Me Later and Custom Prompt as quiet links
function paintActs(box, x, after) {
  box.replaceChildren();
  const ids = [x.id, ...(x.also || [])];
  const done = () => Promise.all(ids.map(id => post('/bottlenecks/done', { id })));
  const remind = () => Promise.all(ids.map(id => post('/bottlenecks/later', { id }))).then(() => A.toast('It comes back tomorrow'));
  const root = box.closest('.drawer-body');
  const c = { box, back: () => { paintActs(box, x, after); oneDark(root); }, after };
  let acts = actions(x);
  const opts = x.kind === 'question' ? [...(x.options || [])].sort((p, q) => (q.recommended ? 1 : 0) - (p.recommended ? 1 : 0)) : [];
  // one place to go and nothing to choose (a flow that waits): one button, and Remind Me Later is the "later"
  const one = opts.length === 2 && opts[0].go && opts[1].label === 'Later' && opts[0];
  if (one) acts = [[one.label, away('#' + one.go.replace(/^#?\/?/, '/')), true]];
  else if (x.kind === 'question') {
    let pick = opts[0]?.key;
    box.innerHTML = `<div class="st-opts" role="radiogroup" aria-label="${esc(x.title)}">${opts.map((o, i) => `<button type="button" role="radio" class="st-opt" data-k="${esc(o.key)}" aria-checked="${i === 0}"><span class="two"><span>${esc(o.label)}</span>${o.text ? `<small>${esc(o.text)}</small>` : ''}</span>${o.recommended ? tag('Recommended', 'blue') : ''}</button>`).join('')}</div><div class="st-acts"><button class="btn btn-sm" type="button" data-choose data-mainb>Choose</button><span class="st-q"><button class="txtbtn" type="button" data-later>Remind Me Later</button>${x.allowOther !== false ? '<button class="txtbtn" type="button" data-custom>Custom Prompt</button>' : ''}</span></div>`;
    box.querySelectorAll('.st-opt').forEach(b => b.onclick = () => { pick = b.dataset.k; const to = opts.find(y => y.key === pick)?.go; if (to) { A.closeDrawer(); return A.go('#' + to.replace(/^#?\/?/, '/')); } box.querySelectorAll('.st-opt').forEach(o => o.setAttribute('aria-checked', o === b)); });
    box.querySelector('[data-choose]').onclick = e => A.act(e.currentTarget, async () => { const o = opts.find(y => y.key === pick); if (o?.go) { A.closeDrawer(); A.go('#' + o.go.replace(/^#?\/?/, '/')); return; } const r = await post('/questions/answer', { qid: x.qid, choice: pick }); A.toast('Answered: ' + (r.answer || o?.label)); after(); });
    box.querySelector('[data-later]').onclick = e => A.act(e.currentTarget, async () => { await remind(); after(); });
    box.querySelector('[data-custom]')?.addEventListener('click', () => wordsField(c, { rows: true, go: 'Send', ph: 'What should happen instead?' }, async v => { const r = await post('/questions/answer', { qid: x.qid, choice: 'other', text: v }); A.toast('Answered'); }));
    return;
  }
  acts = acts || [];
  const steps = stepsOf(acts), now = steps.now;
  if (steps.many) box.insertAdjacentHTML('beforeend', stepList(steps.list.map(p => ({ say: esc(p.say), done: p.done }))));
  const row = document.createElement('div'); row.className = 'st-acts';
  let into = row;
  const mk = (label, run, kind) => {
    const b = document.createElement('button'); b.type = 'button'; b.className = kind === 'link' || !kind ? 'txtbtn' : 'btn btn-sm'; b.textContent = label; if (kind === 'main') b.dataset.mainb = '';
    b.onclick = async () => { b.disabled = true; let r; try { r = await run(c); } catch (e) { A.toast(e.message || 'That did not work', 'neg'); } finally { if (b.isConnected) b.disabled = false; } if (r !== 'away' && r !== 'field' && r !== 'kept') after(); };
    into.append(b);
  };
  // the steps that wait for their turn keep their own buttons, in their line of the list: nobody has to finish one to reach the next
  if (steps.many) steps.list.forEach((p, i) => { if (p === now || !p.acts.length) return; into = document.createElement('span'); into.className = 'st-sub'; box.querySelectorAll('.nsteps li')[i].lastElementChild.append(into); p.acts.forEach(a => mk(a[0], a[1], 'link')); });
  let main = false;
  for (const id of new Set(acts.map(a => a[3]?.id).filter(Boolean))) {
    const own = acts.filter(a => a[3]?.id === id), g = document.createElement('div'); g.className = 'st-job'; g.innerHTML = `<span>${esc(own[0][3].job)}</span><span class="st-acts"></span>`; box.append(g); into = g.lastElementChild;
    own.forEach(a => { mk(a[0], a[1], a[2] ? (main ? 'btn' : 'main') : 'link'); if (a[2]) main = true; });
  }
  into = row;
  for (const a of acts) { if (!a[1] || a[3]?.done || a[3]?.id) continue; if (steps.many && a[3]?.step && a[3].step !== now?.n) continue; mk(a[0], a[1], !main && a[2] ? 'main' : a[3]?.btn ? 'btn' : 'link'); if (a[2]) main = true; }
  if (x.kind !== 'system') {
    into = document.createElement('span'); into.className = 'st-q'; row.append(into);
    mk('Remind Me Later', async () => { await remind(); });
    if (x.kind !== 'access' && !one) mk('Custom Prompt', c2 => wordsField(c2, { rows: true, go: 'Send', ph: '' }, async v => { await done(); A.prompt_(x.agent || 'default', 'About: ' + String(x.title || '') + (x.ask ? ' (' + x.ask + ')' : '') + '\n\n' + v); }));
  }
  if (row.childElementCount) box.append(row);
  const it = box.closest('.st-item');
  if (it && x.kind !== 'system' && !one && !it.querySelector('.st-ign')) {
    it.insertAdjacentHTML('beforeend', `<button class="icbtn nt-x st-ign" type="button" aria-label="Ignore" title="Ignore">${icon('x')}</button>`);
    it.querySelector('.st-ign').onclick = async e => { e.currentTarget.disabled = true; try { await done(); A.toast('Ignored'); } catch (er) { A.toast(er.message, 'neg'); } after(); };
  }
}
// round 8: a note about an outside app or account shows that app's logo; the app's own notes keep their icons
const BRAND_KINDS = new Set(['google_api', 'github_token', 'kirimdev', 'channel', 'account', 'signin']);
const noteMark = x => { if (!BRAND_KINDS.has(x.kind)) return ''; const names = [x.kind === 'kirimdev' ? 'kirimdev' : '', x.platform, x.provider, x.kind.replace(/_.*/, ''), x.title]; return brandOf(...names) || names.some(n => n === 'kirimdev') ? brandLogo(names, 28, false) : ''; };
// two instructions that disagree: each one in full, so the button that keeps one is never a guess
const letter = i => String.fromCharCode(65 + i);
const sidesHtml = x => (x.kind === 'conflict' && x.sides?.length ? `<ul class="st-sides">${x.sides.map((d, i) => `<li><i>${letter(i)}</i><span>${esc(alone(d.text || d.label))}</span></li>`).join('')}</ul>` : '');
const itemHtml = (x, i, when) => { const w = needWords(x, A.agentName), t = w.tone || KIND_TONE[x.kind] || 'cau'; return `<div class="st-item" data-i="${i}">${(!w.tone && noteMark(x)) || `<span class="icbox" data-tone="${t}">${icon(KIND_IC[x.kind] || 'warn')}</span>`}<div class="st-body"><div class="st-top"><b>${esc(w.title)}</b>${when ? `<small class="num">${esc(when)}</small>` : ''}</div>${w.text ? `<p>${esc(w.text)}</p>` : ''}${sidesHtml(x)}${whyLines(x, x.from?.at ? hhmm(x.from.at) : '').map(l => `<p class="st-why">${esc(l)}</p>`).join('')}<div class="st-box"></div></div></div>`; };
// a flag stays in one piece at the end of a line ("--all", not "--" and "all")
const cmdHtml = c => esc(c).replace(/(^|\s)(--?[a-z][\w-]{0,24})(?=\s|$)/gi, '$1<span class="nb">$2</span>');
// a chat that waits for a yes: what it wants to run, said in full, and the answer here (the same call the open chat makes)
const waitHtml = (x, i) => {
  const { yes, no } = choiceOf(x.req), can = x.ask === 'approve' && x.run && x.req, p = askedIn(x);
  return `<div class="st-item st-wait" data-w="${i}"><span class="icbox" data-tone="cau">${icon('key')}</span><div class="st-body"><div class="st-top"><b>${esc(x.title)}</b><small class="num">${waitingAge(x.since)}</small></div>${p ? `<p>${esc(p)}</p>` : ''}${x.req?.command ? `<pre class="st-req">${cmdHtml(x.req.command)}</pre>` : ''}<div class="st-acts">${can && yes ? `<button class="btn btn-sm" type="button" data-say="${yes}" data-mainb>${YES[yes]}</button>` : ''}<button class="btn btn-sm" type="button" data-openchat${can && yes ? '' : ' data-mainb'}>Open the Chat</button>${can && no ? '<span class="grow"></span><button class="btn btn-sm btn-danger-ghost" type="button" data-say="deny">Deny</button>' : ''}</div></div></div>`;
};
// what stops an agent stands before what can wait
const urgent = l => [...l].sort((p, q) => (needWords(q).tone === 'neg') - (needWords(p).tone === 'neg'));
// 10:42 today, 12 Dec before that: one format in light and dark (21 Dec 2026 audit: "Sun" next to "21 Dec")
const hhmm = v => { const t = ms(v); if (!t) return ''; const d = new Date(t), now = new Date(); if (d.toDateString() === now.toDateString()) return d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }); return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }); };

// one item on its own in the panel, with its repair: Health shows a problem it has no shorter repair for this way (25 Dec 2026)
const F_canFix = x => x.kind === 'question' || !!actions(x)?.length;
function F_showNeed(x, after) {
  A.css('repairs');
  const el = A.drawer({ title: 'What repairs it', sub: esc(x.agent ? A.agentName(x.agent) : ''), label: 'What repairs it', body: `<div class="st-list">${itemHtml(x, 0)}</div>` });
  paintActs(el.querySelector('.st-box'), x, () => { A.closeDrawer(); after?.(); }); oneDark(el);
}

// ---------------------------------------------------------------- things stuck
const stuck = { items: [], loaded: false };
async function loadStuck() { const current = sameFrame, d = await A.ui('/bottlenecks'); if (!current()) return; stuck.items = d.items || []; stuck.loaded = true; paintTools(); return stuck.items; }
function openStuck() {
  const current = sameFrame;
  A.css('repairs');
  const draw = () => {
    if (!current()) return;
    const n = stuck.items.length;
    const el = A.drawer({ title: 'Things stuck', sub: !stuck.loaded ? 'Loading' : n ? `${plural(n, 'thing waits', 'things wait')} for you` : 'Nothing waits for you', label: 'Things stuck',
      body: !stuck.loaded ? skLines(6) : n ? `<div class="st-list">${stuck.items.map((x, i) => itemHtml(x, i)).join('')}</div>`
        : empty('Nothing is stuck', 'Only what needs you shows up here. Everything else is fixed by itself and shows on Health.', 'check', 'pos') });
    el.querySelectorAll('.st-item').forEach(it => paintActs(it.querySelector('.st-box'), stuck.items[+it.dataset.i], async () => { await loadStuck().catch(() => {}); if (document.documentElement.classList.contains('drawer-open')) draw(); }));
    oneDark(el);
  };
  draw();
  if (!stuck.loaded) loadStuck().then(draw, e => current() && A.drawer({ title: 'Things stuck', body: A.fail('things stuck', e) }));
  else loadStuck().then(draw).catch(() => {});
}

// ---------------------------------------------------------------- the bell
const bell = { items: [], needs: [], waits: [], code: { waits: [], done: [] }, loaded: false };
const said = new Set();   // answered here a moment ago: not shown again while the engine takes the answer in
// Both the open page and the background checks publish here. All five marks
// and the live list use the exact same authorized rows, even on a different page.
const waiting = key => key === 'chat' ? bell.waits : key === 'code' ? bell.code.waits : [...bell.waits, ...bell.code.waits];
let drawingWaits, codeRead = 0;
function syncWaits(key, rows) {
  if (!sameFrame()) return;
  if (key === 'chat') rows = rows.filter(x => !said.has(x.id));
  const changed = JSON.stringify(waiting(key)) !== JSON.stringify(rows);
  if (key === 'chat') bell.waits = rows; else bell.code.waits = rows;
  A.setCount(key, rows.length, true);
  if (changed) { paintTools(); A.panelWaits?.(); }
  drawingWaits?.();
}
function openWaits(key, navigate = href => A.go(href)) {
  const rows = waiting(key); if (!rows.length) return openBell();
  if (rows.length === 1) { A.closeDrawer(); navigate(rows[0].href); return; }
  const el = A.drawer({ title: 'Needs you', body: '<div class="wait-list"></div>', foot: '<button class="txtbtn" type="button" data-all-notes>All notifications</button>', onClose: () => { drawingWaits = null; } });
  const list = el.querySelector('.wait-list');
  el.querySelector('[data-all-notes]').onclick = () => { drawingWaits = null; openBell(); };
  list.onclick = e => {
    const a = e.target.closest('a'); if (!a || e.ctrlKey || e.metaKey) return;
    e.preventDefault(); A.closeDrawer(); navigate(a.getAttribute('href'));
  };
  drawingWaits = () => {
    if (!list.isConnected) { drawingWaits = null; return; }
    const html = waiting(key).map(x => {
      const place = x.kind === 'code' ? [x.name, x.computer].filter(Boolean).join(' · ') : A.agentName(x.agent);
      const title = x.chatTitle || x.chat || place, age = waitingAge(x.since);
      const label = [title, x.reason, title !== place && place, age].filter(Boolean).join(', ');
      return `<a href="${esc(x.href)}" aria-label="${esc(label)}"><span><b>${esc(title)}</b><small><strong>${esc(x.reason)}</strong> · ${esc(place)}</small></span><small class="num">${age}</small>${icon('right')}</a>`;
    }).join('') || '<p role="status">No chats are waiting.</p>';
    if (list._html !== html) { list.innerHTML = html; list._html = html; }
  };
  drawingWaits();
}
async function loadWaits() { if (!A.can('chat')) return; const current = sameFrame, l = await waitingChats(A).catch(() => null); if (current() && l) syncWaits('chat', l); }
// your Code chats, on your own computers: asked for every 20 s, also while the window is behind others, so a note can still come
let codeKnown = null, checkedWork = 0;
// /now includes approvals and completions only. Check for work in progress only if its menu
// row is visible and Code is not already watching the project list (including the local computer).
async function checkCodeWork() {
  if (!A.can('code/build') || document.hidden || A.codeRows || A.counts.code || !$('#nav')?.offsetWidth || Date.now() - checkedWork < 15000) return;
  const current = sameFrame; checkedWork = Date.now();
  const d = await A.ui('/code/work').catch(e => e.status === 403 ? { computers: [] } : null);
  if (!d || !current() || A.codeRows) return;
  A.setWorking('code', (d.computers || []).some(c => c.on && !c.off && !c.denied && c.projects?.some(p => !p.archived && p.chats?.some(x => !x.archived && x.busy === 'running'))));
}
async function loadCode() {
  if (!A.can('code/build')) return; const current = sameFrame, token = ++codeRead, d = await codeNow(A); if (!current() || !d || token !== codeRead) return;
  const local = A.codeRows?.();
  if (local) d.waits = listWaits(A, local.computers); else checkCodeWork();
  syncWaits('code', d.waits);
  const all = [...d.waits, ...d.done], fresh = codeKnown ? all.filter(x => !codeKnown.has(x.id + x.state)) : [];
  codeKnown = new Set(all.map(x => x.id + x.state)); bell.code = d; paintTools();
  for (const x of fresh.slice(0, 3)) if (!tellOutside(A, x) && !sameChat(location.hash, x.href) && !document.documentElement.classList.contains('drawer-open')) A.toast(`${x.title}: ${x.chatTitle}`, x.state === 'failed' ? 'neg' : null, { label: 'Open', run: () => A.go(x.href) });
}
// something you started that finished while you were here gets a toast with Open (board Notifications)
async function loadBell() {
  const current = sameFrame, d = await A.ui('/news'); if (!current()) return;
  const was = bell.loaded ? new Set(bell.items.map(x => String(x.id))) : null;
  bell.items = Array.isArray(d.items) ? d.items : []; bell.needs = Array.isArray(d.needs) ? urgent(d.needs) : bell.needs; bell.loaded = true; paintTools();
  const fresh = was ? bell.items.filter(x => !x.read && !was.has(String(x.id))) : [];
  if (fresh.length === 1 && !document.documentElement.classList.contains('drawer-open')) { const x = fresh[0]; A.toast(x.title, null, x.go ? { label: x.label || 'Open', run: () => A.go('#' + String(x.go).replace(/^#?\/?/, '/')) } : null); }
  return d;
}
const ms = t => { const n = typeof t === 'string' ? Date.parse(t) : +t || 0; return n > 1e12 ? n : n * 1000; };
const needN = () => bell.waits.length + bell.code.waits.length + bell.needs.length;
// one number: what needs you, dark; only when nothing does, the updates you have not seen, light blue (23 Dec 2026)
const bellCount = () => needN() || bell.items.filter(x => !x.read).length + bell.code.done.length;
// a thing stuck that the bell already lists under Needs you (same id, like a signed-out account) is counted once, in the bell
const stuckOnly = () => stuck.items.filter(x => !bell.needs.some(n => String(n.id) === String(x.id)));
function openBell() {
  const current = sameFrame;
  A.css('repairs');
  const draw = () => {
    if (!current()) return;
    const W = bell.waits, CW = bell.code.waits, nn = needN(), l = [...bell.code.done, ...bell.items].sort((x, y) => ms(y.t || y.at) - ms(x.t || x.at));
    const un = l.filter(x => !x.read).length, sn = phone() ? stuckOnly().length : 0;
    const stuckCard = sn ? `<button class="st-item nt-stuck" type="button" data-stuck><span class="icbox" data-tone="cau">${icon('warn')}</span><span class="st-body"><b>${plural(sn, 'thing is', 'things are')} stuck</b><small>${sn === 1 ? 'Open it to answer or fix it' : 'Open them to answer or fix them'}</small></span>${icon('right')}</button>` : '';
    let body;
    if (!bell.loaded) body = `<div class="nt-load">${skLines(6)}</div>`;
    else if (!nn && !l.length && !sn) body = empty('Nothing needs you', 'What needs a yes, a sign-in or an answer shows up here', 'bell');
    else {
      const need = nn ? `<div class="nt-group nt-needs"><div class="nt-h">Needs you</div>${W.map(waitHtml).join('')}${CW.map(waitRow).join('')}${bell.needs.map((x, i) => itemHtml(x, i, hhmm(x.at || x.t))).join('')}</div>` : '', mine = l.length ? `<div class="nt-group"><div class="nt-h"><span>You started it</span><button class="txtbtn" type="button" data-clear>Clear</button></div>${l.map(x => `<div class="st-item nt-mine${x.read ? '' : ' unread'}" data-id="${esc(x.id)}"><span class="icbox" data-tone="${x.kind === 'warn' || x.kind === 'neg' ? 'cau' : 'pos'}">${icon(x.kind === 'warn' || x.kind === 'neg' ? 'warn' : 'check')}</span><div class="st-body"><div class="st-top"><b>${esc(alone(x.title))}</b><small class="num">${esc(hhmm(x.t || x.at))}</small></div>${x.text ? `<p>${esc(alone(x.text))}</p>` : ''}${x.go ? `<div class="st-acts"><button class="btn btn-sm" type="button" data-go>${esc(x.label || 'Open')}</button></div>` : ''}</div><button class="icbtn nt-x" type="button" data-x aria-label="Clear">${icon('x')}</button></div>`).join('')}</div>` : '';
      // an agent that waits for a yes stands before the things that are stuck, everything else after them
      body = W.length || CW.length ? need + stuckCard + mine : stuckCard + need + mine;
    }
    const el = A.drawer({ title: 'Notifications', sub: bell.loaded ? alone([nn ? `${plural(nn, 'thing needs', 'things need')} you.` : sn ? '' : 'Nothing needs you.', sn ? `${plural(sn, 'thing is', 'things are')} stuck.` : '', un ? `${plural(un, 'new update')}.` : ''].filter(Boolean).join(' ')) : 'Loading', label: 'Notifications', body,
      foot: `<a class="txtbtn" href="#/system/activity">${icon('right')}<span>Open Activity</span></a>` });
    el.querySelector('[data-stuck]')?.addEventListener('click', () => { A.closeDrawer(); openStuck(); });
    el.querySelectorAll('.nt-needs .st-item[data-i]').forEach(it => paintActs(it.querySelector('.st-box'), bell.needs[+it.dataset.i], async () => { await loadBell().catch(() => {}); draw(); }));
    el.querySelectorAll('[data-cw]').forEach(it => it.querySelector('[data-opencode]').addEventListener('click', () => { A.closeDrawer(); A.go(CW[+it.dataset.cw].href); }));
    el.querySelectorAll('.st-wait').forEach(it => {
      const x = W[+it.dataset.w], name = A.agentName(x.agent);
      it.querySelector('[data-openchat]').onclick = () => { A.closeDrawer(); A.go(x.href); };
      it.querySelectorAll('[data-say]').forEach(b => b.onclick = async () => {
        const no = b.dataset.say === 'deny';
        const ok = await A.act(b, () => A.g(`/v1/runs/${encodeURIComponent(x.run)}/approval`, x.agent, { body: { choice: b.dataset.say, ...(x.req.request_id ? { request_id: x.req.request_id } : {}) } }), no ? `Denied. ${name} goes on without it.` : `Approved. ${name} goes on.`);
        if (ok !== undefined) { said.add(x.id); syncWaits('chat', bell.waits); }
        await loadWaits(); if (el.contains(it)) draw();
      });
    });
    oneDark(el);
    el.querySelector('[data-clear]')?.addEventListener('click', async () => { const all = bell.items; bell.items = []; hear(bell.code.done.map(x => x.id)); bell.code.done = []; draw(); paintTools(); await Promise.all(all.map(x => post('/news/hide', { id: x.id }).catch(() => {}))); });
    el.querySelectorAll('.nt-mine').forEach(it => {
      const x = l.find(y => String(y.id) === it.dataset.id);
      if (x.chat) {
        const off = () => { hear([x.id]); bell.code.done = bell.code.done.filter(y => y !== x); paintTools(); };
        it.querySelector('[data-x]').onclick = () => { off(); draw(); }; it.querySelector('[data-go]').addEventListener('click', () => { off(); A.closeDrawer(); A.go(x.go); }); return;
      }
      it.querySelector('[data-x]').onclick = () => { bell.items = bell.items.filter(y => y !== x); post('/news/hide', { id: x.id }).catch(() => {}); draw(); paintTools(); };
      it.querySelector('[data-go]')?.addEventListener('click', () => { post('/news/hide', { id: x.id }).catch(() => {}); bell.items = bell.items.filter(y => y !== x); paintTools(); A.closeDrawer(); A.go('#' + String(x.go).replace(/^#?\/?/, '/')); });
    });
    // what you started counts as read once you have seen the list
    const unread = bell.items.filter(x => !x.read).map(x => x.id);
    if (unread.length) setTimeout(() => { post('/news/read', { ids: unread }).catch(() => {}); bell.items.forEach(x => { x.read = true; }); paintTools(); }, 3000);
  };
  draw();
  Promise.all([loadBell(), loadWaits(), loadCode().catch(() => {})]).then(draw, e => { if (current() && !bell.loaded) A.drawer({ title: 'Notifications', body: A.fail('notifications', e) }); });
}

// ---------------------------------------------------------------- the top bar's own buttons
const nfmt = n => (n > 99 ? '99+' : String(n));
const phone = () => matchMedia('(max-width: 640px)').matches;
// 21 Dec 2026 (owner: the phone bar is "hella cramped"): on a phone the bar holds the menu, the title, one action and the
// bell, nothing else. The things-stuck count goes into the bell (one number, its sheet lists both). On a computer the bar
// keeps the agent's screen, my browser, things stuck and the bell; the star (light or dark) left, it is in the account menu,
// and the search icon hides on pages with their own search. The two screen buttons are the old app's (core.js topbar),
// on every page, so the agent's screen can be watched from anywhere.
let scr = null, scrOpen = () => null; const scrMod = () => (scr ||= import('./pages/chat-screen.js').then(m => { scrOpen = m.isOpen; return m; }));
// the bell with its one number; Chat's phone header shows the same button (A.bellHtml), repainted here
function bellHtml(attr) {
  const s = stuckOnly().length, ph = phone(), n = (ph ? s : 0) + bellCount(), requests = waiting();
  const hint = requests.length ? requests.map(x => x.reason + ' · ' + waitingAge(x.since)).slice(0, 5).join(', ') : 'Notifications';
  return `<button class="tb-btn tb-bell${n ? '' : ' none'}" type="button" ${attr} aria-label="${n ? plural(n, 'notification') : 'Notifications'}" title="${esc(hint)}">${icon('bell')}${n ? `<span ${n === requests.length ? 'data-waits-only ' : ''}class="tb-n${(ph && s) || needN() ? '' : ' blue'}">${nfmt(n)}</span>` : ''}</button>`;
}
function paintTools() {
  document.querySelectorAll('#page [data-b="bell"]').forEach(x => { x.outerHTML = bellHtml('data-b="bell"'); });
  const box = $('#bar-tools'); if (!box || !A.me) return;
  const s = stuckOnly().length, b = bellCount(), ph = phone(), n = ph ? s + b : b;
  scrMod().then(m => { box.querySelectorAll('[data-tb=watch]').forEach(x => x.setAttribute('aria-pressed', String(!!m.isOpen()))); });
  // round 7 (board "R7 Top Bar"): one Watch button holds both live views (the agent's screen, my browser); it was two
  // buttons side by side. The bar is the page's one main action, ⋯ for the rest, a divider, Watch and the bell.
  box.innerHTML = (A.can('chat') ? `<span class="tb-div tb-wide" aria-hidden="true"></span><button class="icbtn tb-wide tb-scr" type="button" data-tb="watch" aria-label="Watch an agent work" title="Watch an agent work" aria-haspopup="menu" aria-expanded="false" aria-pressed="false">${icon('eye')}<span class="tb-l" aria-hidden="true">Watch</span></button>` : '')
    + (s && !ph ? `<button class="tb-btn tb-stuck" type="button" data-tb="stuck" aria-label="${plural(s, 'thing', 'things')} stuck" title="Things stuck">${icon('warn')}<span class="tb-n">${nfmt(s)}</span></button>` : '')
    + bellHtml('data-tb="bell"')
    // round 3: no search icon in the bar; the sidebar and the rail always have Search (Ctrl K), the phone has it in the menu
    + '';
}
const F_setTheme = dark => {
  document.documentElement.classList.toggle('dark', dark);
  try { localStorage.setItem('aq3-theme', dark ? 'dark' : 'light'); } catch (e) { /* private mode */ }
  A.ui('/prefs', { method: 'PUT', body: { set: { 'hui-theme': dark ? 'dark' : 'light' }, del: [] } }).catch(() => {});
  paintTools();
};

// ---------------------------------------------------------------- the banner under the bar: one at a time, the most urgent first
const BAN_ORDER = { neg: 0, cau: 1, blue: 2 };
const seenBan = () => { try { return JSON.parse(localStorage.getItem('aq3-ban') || '{}'); } catch (e) { return {}; } };
let bans = [];
function paintBanner() {
  const box = $('#banners'); if (!box) return;
  const gone = seenBan(), b = bans.filter(x => gone[x.key] == null || (x.level || 0) > gone[x.key]).sort((p, q) => BAN_ORDER[p.tone] - BAN_ORDER[q.tone])[0];
  if (!b) { box.innerHTML = ''; return; }
  if (box.dataset.key === b.key && box.firstChild) return;
  box.dataset.key = b.key;
  box.innerHTML = banner(b.text, { tone: b.tone, icon: b.icon, key: b.key, action: b.action, action2: b.action2 });
  box.querySelector('[data-close]').onclick = () => { const g = seenBan(); g[b.key] = b.level || 0; try { localStorage.setItem('aq3-ban', JSON.stringify(g)); } catch (e) { /* private mode */ } box.dataset.key = ''; paintBanner(); };
  box.querySelectorAll('[data-act]').forEach(btn => btn.onclick = () => { const a = btn.dataset.act; if (a === 'reload') location.reload(); else if (a === 'later') box.querySelector('[data-close]').click(); });
}
const build = () => document.querySelector('meta[name="build"]')?.content || '';
let seenBuild = '';
const READY = { tone: 'blue', icon: 'sparkle', text: 'A new version of aqeelOS is ready', action: { label: 'Reload', act: 'reload' }, action2: { label: 'Later', act: 'later' } };
// in the aqeelOS app everybody hears of a new version, not only admins, while it waits for a quiet moment (fresh.js)
const newVersion = b => { seenBuild = b; bans = [...bans.filter(x => !x.key.startsWith('build-')), { key: 'build-' + b, ...READY }]; paintBanner(); };
async function checkBanners(initialProfiles) {
  const current = sameFrame;
  const out = [];
  // a new version of aqeelOS (the build number in /healthz)
  const hz = await fetch('/healthz', { cache: 'no-store' }).then(r => r.json()).catch(() => null);
  if (!current()) return;
  // round 4 (live, 21 Dec): during a deploy that was then put back, the banner came up for a build that was gone a minute later
  // and stayed on every page. It shows only once the box has answered with the same other build on two checks in a row.
  const other = build() && hz?.build && String(hz.build) !== build() ? String(hz.build) : '';
  const steady = other && seenBuild === other; seenBuild = other;
  if (steady) out.push({ key: 'build-' + hz.build, ...READY });
  if (!A.isAdmin()) { bans = out; paintBanner(); return; }
  // agents that stopped answering (the engine's own list)
  const [profs, pz] = await Promise.all([initialProfiles || A.h('/profiles').catch(() => null), A.ui('/agents/paused').then(j => j?.paused || [], () => [])]);   // an agent a person paused is no alarm
  if (!current()) return;
  if (profs && Array.isArray(profs.profiles) && profs.profiles.length > 1) {
    A.profiles = profs.profiles;
    const off = profs.profiles.filter(p => p.gateway_running === false && !pz.includes(p.name)), on = profs.profiles.filter(p => p.gateway_running !== false);
    A._boxN = off.length; A.setCount('box', off.length, true); A.setCount('box/running', off.length, true);
    // round 2: the badge counts what the AI box pages call "needs you" (a channel offline, could not start), so the menu
    // says 2 when Overview says "two agents need you"
    import('./pages/box-lib.js').then(async m => { if (!current() || !A.agents?.length) return; const all = await m.statuses(A); if (!current()) return; if (Object.values(all).every(v => !v)) return;   // no agent answered: that is one lost connection, not every agent down; the engine's own list above stays
      const n = m.needCount(all); A._boxN = n; A._eng = Object.fromEntries(Object.entries(all).map(([k, v]) => [k, m.agentState(v)])); paintAccount(); A.setCount('box', n, true); A.setCount('box/running', n, true); }).catch(() => {});
    if (off.length) out.push({ key: 'agents-off', level: off.length, tone: 'neg', icon: 'warn', text: on.length ? `Only ${listWords(on.slice(0, 3).map(p => A.agentName(p.name)))}${on.length > 3 ? ' and others are' : on.length > 1 ? ' are' : ' is'} answering. ${listWords(off.slice(0, 3).map(p => A.agentName(p.name)))}${off.length > 3 ? ' and others' : ''} stopped.` : 'No agent is answering. They all stopped.', action: { label: 'Fix on Health', href: '#/system/health' } });
  }
  // the AI box running out of memory (box-routes.mjs /ui/box)
  const box = await A.ui('/box').catch(() => null);
  if (!current()) return;
  const m = box?.memory;
  if (m && typeof m.pct === 'number' && m.pct >= 85) out.push({ key: 'box-mem', level: Math.floor(m.pct / 5), tone: m.pct >= 95 ? 'neg' : 'cau', icon: 'cpu', text: `Memory on the AI box is at ${Math.round(m.pct)}%. Big replies may stop.`, action: { label: 'Open Overview', href: '#/box/overview' } });
  // health problems that need a person: the menu count on Health. A signed-out AI account counts on Models and a channel that is
  // down on Channels, the pages that fix them (23 Dec 2026: every problem is counted once)
  const iss = await A.ui('/health/issues').catch(() => null);
  if (!current()) return;
  const ha = await A.ui('/health/agents').catch(() => null);
  if (!current()) return;
  const own = (ha?.agents || []).find(x => !x.agent)?.problems || [], selfN = own.filter(p => p.kind !== 'account').length;
  if (ha) {
    A.setCount('models', own.filter(p => p.kind === 'account').length, true);
    A.setPageCount('channels', 'channels', (ha.agents || []).filter(x => x.agent).flatMap(x => x.problems || []).filter(p => p.kind === 'channel').length);
  }
  if (iss && Array.isArray(iss.items)) { A._healthN = iss.items.filter(i => i.state === 'needs_human' || (i.state === 'stuck' && i.need)).length + selfN; A.setCount('system', A._healthN, true); A.setCount('system/health', A._healthN, true); }
  bans = out; paintBanner();
}
// the task board's count: cards that are blocked or wait for a review
async function checkBoard() {
  const current = sameFrame;
  // schedules whose last run failed, by the page's own rule (needs.js), so the menu and the page always agree
  if (A.can('automations/schedules')) A.h('/cron/jobs', 'default', { q: { profile: 'all' } }).then(async j => { const m = await import('./pages/needs.js'); if (!current()) return; const l = Array.isArray(j) ? j : j?.jobs || []; A.setPageCount('automations', 'schedules', l.filter(x => (A.isAdmin() || A.agents.includes(x.profile || 'default')) && m.failedNow(x)).length); }).catch(() => {});
  if (!A.can('automations/kanban')) return;
  if (noBoard) return;
  const d = await A.h('/plugins/kanban/board', 'default', { q: { include_archived: 'false' } }).catch(e => { if (current() && e.status === 404) noBoard = true; return null; });
  if (!current() || !d || !Array.isArray(d.columns)) return;
  const n = d.columns.filter(c => c.name === 'blocked' || c.name === 'review').reduce((t, c) => t + (c.tasks || []).length, 0);
  A.setPageCount('automations', 'kanban', n);
}

// ---------------------------------------------------------------- the account menu, Preferences, Switch agent
const STATE = { online: ['Online', 'pos'], starting: ['Starting', 'blue'], stopped: ['Stopped', 'grey'], offline: ['Offline', 'grey'] };
// the agent you talk to: the one picked in this tab, and until then your own (People, Their agent), so everyone opens in theirs
const F_agent = (() => { try { return sessionStorage.getItem('aq3-agent') || ''; } catch (e) { return ''; } })();
const F_setAgent = id => { A.agent = id; try { id ? sessionStorage.setItem('aq3-agent', id) : sessionStorage.removeItem('aq3-agent'); } catch (e) { /* private mode */ } paintAccount(); };
// words typed for a new chat go along to the agent you switch to
const F_carryDraft = (a, b) => { try { const K = x => `draft:${x}:new`, get = x => JSON.parse(localStorage.getItem(K(x)) || '""'), t = get(a); if (a === b || !t) return; localStorage.setItem(K(b), JSON.stringify([get(b), t].filter(Boolean).join('\n\n'))); localStorage.removeItem(K(a)); } catch (e) { /* private mode */ } };
const F_homeAgent = () => (A.agents.includes(A.me?.agent) ? A.me.agent : A.agents[0] || 'default');
const F_curAgent = () => (A.agent && A.agents.includes(A.agent) ? A.agent : F_homeAgent());
// a chat that should open with words already typed (Custom Prompt, Ask to Retry): Chat takes them with A.takePrompt(agent)
// with sid the words wait in that chat (Ask to Retry goes back to where it was asked), as that chat's own draft
const F_prompt_ = (agent, text, sid) => { A.closeDrawer(); if (sid) { try { localStorage.setItem(`draft:${agent || 'default'}:${sid}`, JSON.stringify(text)); } catch (e) { /* private mode */ } A.go(A.href('chat', agent || 'default', sid)); return; } try { sessionStorage.setItem('aq3-prompt', JSON.stringify({ agent: agent || 'default', text })); } catch (e) { /* private mode */ } A.go(A.href('chat', agent || 'default', 'new')); };
const F_takePrompt = agent => { try { const p = JSON.parse(sessionStorage.getItem('aq3-prompt') || 'null'); if (p && (!agent || p.agent === agent)) { sessionStorage.removeItem('aq3-prompt'); return p.text; } } catch (e) { /* none */ } return ''; };
// the engine's own state (box-lib's agentState, as on Health, Agents and Agents running); the profile is the fallback
function agentState(id) {
  const k = A._eng?.[id];
  if (k) return [k.label, k.tone];
  const p = (A.profiles || []).find(x => x.name === id);
  if (!p) return null;
  return p.gateway_running === false ? STATE.stopped : STATE.online;
}
// round 5: an agent's state as the ring on its picture ('' online, run working, you needs you, off stopped, fail not starting)
const F_agentRing = id => { const s = agentState(id); return s ? ({ pos: '', cau: 'you', neg: 'fail', grey: 'off', blue: 'run' })[s[1]] ?? '' : ''; };
const modelName = m => String(m || '').replace(/^claude-/, '').replace(/^(opus|sonnet|haiku)-(\d+)-(\d+)$/, (x, a, b, c) => a[0].toUpperCase() + a.slice(1) + ' ' + b + '.' + c).replace(/^gpt-/i, 'GPT ');
function paintAccount() {
  const id = A.curAgent(), st = agentState(id), btn = $('#account');
  if (!btn || !A.me) return;
  // round 5 (owner: "Partly working" next to his own name read as if he was partly working): the account button shows only the
  // person; the agent's state is the ring on its picture in the chat header and on Agents
  delete btn.dataset.state; btn.querySelector('.acct-st')?.remove();
}
// the account menu starts with you (board "Your Menu", 23 Dec 2026): your picture, name and role. The agent you talk to, its model
// and what is wrong with it moved from the heading into Switch agent, where they matter
const ROLE = { owner: 'Main admin', admin: 'Admin' };
const lowTag = t => (/ is down$| logged out$/.test(t) ? t : low(t));
function openAccount(e) {
  const btn = e.currentTarget, id = A.curAgent(), st = agentState(id), p = (A.profiles || []).find(x => x.name === id), adm = A.isAdmin(), me = A.me || {};
  const active = A._active || 0, line = w => [A.agentName(id), p?.model ? modelName(p.model) : '', w].filter(Boolean).join(', ');
  const el = A.popover(btn, [
    { html: `<div class="acc-me">${personAv(me, 32)}<span class="two"><span>${esc(me.name || me.username || 'You')}</span><small>${esc(ROLE[me.role] || (adm ? 'Admin' : 'Member'))}</small></span></div>` },
    { label: 'Your chats', icon: 'chat', note: active ? `${active} active now` : '', href: '#/chat' },
    { label: 'Your profile', icon: 'applicants', run: openProfile },
    { label: 'Switch agent', two: line(st ? lowTag(st[0]) : ''), icon: 'users', sub: true, run: () => setTimeout(() => openSwitch(btn)) },
    { label: 'Preferences', icon: 'settings', sub: true, run: () => setTimeout(() => openPrefs(btn)) },
    ...(adm ? [/* round 4: "Agent heal..." was cut against its note */ { label: 'Health', icon: 'pulse', note: A._healthN ? `${words(A._healthN)} ${A._healthN === 1 ? 'needs' : 'need'} you` : '', href: '#/system/health' }] : []),
    '-', { label: 'Sign out', icon: 'logout', run: () => A.signOut() },
  ], { alignLeft: true, cls: 'pop-acc' });
  // what is wrong with the agent in the words Agents uses ("Schedule failed", not the engine's "Online")
  if (el) agentTags(A).then(t => { const s = t[id], sm = el.isConnected && el.querySelector('.pop-item .two small'); if (s && sm) sm.textContent = line(lowTag(s.tag)); }).catch(() => {});
}
function openSwitch(btn) {
  const id = A.curAgent();
  A.popover(btn, [
    ...A.agents.map(a => ({ label: A.agentName(a), two: A.agentTitle(a) || (a === 'default' ? 'Main agent' : ''), av: A.av(a, 24), on: a === id, run: () => { if (/^#\/chat(\/[^/]+(\/new)?)?$/.test(location.hash)) A.carryDraft(id, a); A.setAgent(a); A.toast('Now talking to ' + A.agentName(a)); A.go(A.href('chat', a)); } })),
    ...(A.isAdmin() ? ['-', { label: 'Manage agents', icon: 'settings', href: '#/agents/profiles' }] : []),
  ], { alignLeft: true, search: A.agents.length > 5 ? 'Find an agent' : false, checks: true, cls: 'pop-wide', title: 'Switch agent', again: true });
}
function openPrefs(btn) {
  const dark = document.documentElement.classList.contains('dark'), idr = A.currency === 'IDR';
  A.popover(btn, [
    { head: 'Preferences' },
    { label: 'Light', icon: 'star', on: !dark, run: () => A.setTheme(false) }, { label: 'Dark', icon: 'star', on: dark, run: () => A.setTheme(true) }, '-',
    { label: 'Costs in Rupiah', icon: 'doc', on: idr, run: () => setCurrency('IDR') }, { label: 'Costs in US dollars', icon: 'doc', on: !idr, run: () => setCurrency('USD') }, '-',
    { label: 'English', icon: 'globe', on: true, run: () => {} }, { label: 'Bahasa Indonesia', icon: 'globe', note: 'Not ready yet', disabled: true }, '-',
    ...(A.can('code/build') ? [{ label: 'Tell me when Code is done', icon: 'bell', on: alertsOn(), run: () => setAlerts(A, !alertsOn()) }, { label: 'With a sound', icon: 'bell', on: soundOn(), run: () => setSound(!soundOn()) }, '-'] : []),
    { label: 'Keyboard shortcuts', icon: 'key', kbd: keyNames('Ctrl /'), run: () => A.shortcuts() },
    ...(A.isAdmin() ? [{ label: 'Development board', icon: 'bolt', href: '/backlog', blank: true }] : []),
  ], { alignLeft: true, checks: true, cls: 'pop-wide', title: 'Preferences', again: true });
}
async function loadFx() { if (A.fx) return; const r = await A.ui('/fx').catch(() => null); if (r?.rates) A.fx = r.rates; }
// what the install shows people who never picked a currency (System › Settings); kept here, so the next visit starts with it
function defaultCurrency(c) {
  try { localStorage.setItem('aq3-cur-default', c); if (localStorage.getItem('hui-currency')) return; } catch (e) { /* private mode */ }
  A.currency = c; if (c === 'IDR') loadFx();
}
function setCurrency(c) {
  A.currency = c; try { localStorage.setItem('hui-currency', c); localStorage.removeItem('aq3-cur'); } catch (e) { /* private mode */ }
  A.ui('/prefs', { method: 'PUT', body: { set: { 'hui-currency': c }, del: [] } }).catch(() => {});
  (c === 'IDR' ? loadFx() : Promise.resolve()).then(() => { A.toast(c === 'IDR' ? 'Costs now show in Rupiah' : 'Costs now show in US dollars'); A.go(location.hash); });
}

// ---------------------------------------------------------------- your profile (board Profile Drawer; endpoints as old people.js)
function personAv(me, size) {
  if (me.avatar) return `<span class="av" style="--sz:${size}px"><img src="/ui/avatar/user-${esc(me.id)}?v=${esc(me.avatar)}" alt=""></span>`;
  if (me.emoji) return `<span class="av emo" style="--sz:${size}px"><img src="/assets/emoji/${encodeURIComponent(me.emoji)}.png" alt=""></span>`;
  return `<span class="av" data-tone="${toneOf(me.name || me.username || 'you')}" style="--sz:${size}px">${esc(initials(me.name || me.username || 'You'))}</span>`;
}
const F_personAv = personAv;
function openProfile() {
  const me = A.me || {}, owner = me.id === 'owner';   // the built-in sign-in: only it has a recovery code
  const role = { owner: 'main admin', admin: 'admin', member: 'member' }[me.role] || '';
  const mailTag = me.email ? (me.emailVerified ? tag('Confirmed', 'pos') : tag('Not confirmed', 'cau')) : '';
  const el = A.drawer({
    title: 'Your profile', sub: esc(me.name || me.username || '') + (role ? ', ' + role : ''), label: 'Your profile',
    body: `<div class="pf-pic"><span id="pf-av">${personAv(me, 64)}</span><div class="pf-pic-acts"><button class="btn btn-sm" type="button" id="pf-up">${icon('upload')}<span>Upload Photo</span></button><button class="txtbtn" type="button" id="pf-rm"${me.avatar || me.emoji ? '' : ' hidden'}>Remove</button><span class="pf-emo-l">Or an emoji:</span><button class="btn btn-sm btn-ghost" type="button" id="pf-emo" aria-haspopup="menu">${esc(me.emoji && !me.avatar ? me.emoji.replace(/[-_]+/g, ' ') : 'Auto')}${icon('down')}</button><input type="file" id="pf-file" accept="image/jpeg,image/png,image/webp" hidden></div></div>
      <div class="pf-crop" id="pf-crop" hidden></div>
      <form class="form" id="pf-form" novalidate>
        ${field({ name: 'name', label: 'Name', value: me.name || '', auto: 'name' })}
        ${field({ name: 'username', label: 'Username', value: me.username || '', hint: 'You sign in with it', auto: 'username', attrs: 'autocapitalize="none" spellcheck="false"' })}
        <div class="pf-mail">${field({ name: 'email', label: 'Email', value: me.email || '', type: 'email', hint: 'Codes and alerts go here', auto: 'email', attrs: 'autocapitalize="none" spellcheck="false" inputmode="email"' })}<span class="pf-mail-tag">${mailTag}</span></div>
        <div class="pf-verify" id="pf-verify"${me.email && !me.emailVerified ? '' : ' hidden'}><span class="k">Enter the code sent to <span class="pf-to">${esc(me.email || '')}</span>.</span>${codeBoxes('code')}<div class="st-acts"><button class="btn btn-sm btn-dark" type="button" id="pf-verify-go">Confirm Email</button><button class="txtbtn" type="button" id="pf-resend">Send a New Code</button></div></div>
      </form>
      <div class="rows pf-rows">
        <div class="r"><span class="two"><span>Two-step sign-in</span><small>${me.emailVerified ? 'After your password, a 6-digit code goes to your email' : 'Confirm your email first. Then a code goes to it after your password.'}</small></span>${toggle(!!me.twoStep, `id="pf-2s"${me.emailVerified ? '' : ' disabled'}`, 'Two-step sign-in')}</div>
        ${owner ? `<div class="r"><span class="two"><span>Your recovery code</span><small>${me.recovery ? 'You have one. It opens aqeelOS once if your email is lost. A new one replaces it.' : 'Opens aqeelOS once if your email is lost. Keep it in your password manager.'}</small></span><button class="btn btn-sm" type="button" id="pf-rec">${me.recovery ? 'Make a New Code' : 'Make a Code'}</button></div>` : ''}
      </div>
      <div class="pf-more"><button class="btn btn-sm" type="button" id="pf-pw">${icon('lock')}<span>Change Password</span></button><button class="txtbtn" type="button" id="pf-all">Sign Out on Every Device</button></div>`,
  });
  const reload = async () => { A.me = { ...A.me, ...(await A.ui('/me')) }; A.paintMe(); };
  const saved = r => { A.me = { ...A.me, avatar: r.avatar || null, emoji: r.emoji || null }; el.querySelector('#pf-av').innerHTML = personAv(A.me, 64); el.querySelector('#pf-rm').hidden = !A.me.avatar && !A.me.emoji; A.paintMe(); };
  el.querySelector('#pf-up').onclick = () => el.querySelector('#pf-file').click();
  el.querySelector('#pf-file').onchange = e => { const f = e.target.files[0]; e.target.value = ''; if (f) crop(el.querySelector('#pf-crop'), f, async blob => { const r = await A.api('/ui/me/avatar', { method: 'PUT', body: blob, headers: { 'content-type': blob.type } }); saved(r); A.toast('Photo saved'); }); };
  el.querySelector('#pf-emo').onclick = async e => {
    const btn = e.currentTarget;
    if (!emojis) emojis = await fetch('/assets/emoji/list.json').then(r => (r.ok ? r.json() : [])).catch(() => []);
    if (!emojis.length) return A.toast('The emoji list did not load. Try again.', 'neg');
    const pick = async slug => { try { saved(await A.ui('/me/emoji', { method: 'PUT', body: { emoji: slug } })); btn.firstChild.textContent = slug ? slug.replace(/[-_]+/g, ' ') : 'Auto'; A.toast('Picture updated'); } catch (er) { A.toast(er.message, 'neg'); } };
    A.popover(btn, [{ label: 'Auto', two: 'Your initials', on: !A.me.emoji, run: () => pick('') }, ...emojis.slice(0, 400).map(m => ({ label: m.name || m.slug, av: `<span class="av emo" style="--sz:20px"><img src="/assets/emoji/${encodeURIComponent(m.slug)}.png" alt="" loading="lazy"></span>`, on: A.me.emoji === m.slug, run: () => pick(m.slug) }))], { search: 'Find an emoji', checks: true, cls: 'pop-wide pop-emo', title: 'Or an emoji' });
  };
  el.querySelector('#pf-rm').onclick = e => A.act(e.currentTarget, async () => { saved(A.me.avatar ? await A.ui('/me/avatar', { method: 'DELETE' }) : await A.ui('/me/emoji', { method: 'PUT', body: { emoji: '' } })); }, 'Picture removed');
  let vkey = null;
  wireCode(el);
  el.querySelector('#pf-verify-go').onclick = e => A.act(e.currentTarget, async () => {
    if (!vkey) vkey = (await A.ui('/me/email/resend', { body: {} })).key;
    await A.ui('/me/email/verify', { body: { key: vkey, code: el.querySelector('#pf-verify input[type=hidden]').value } }); await reload(); A.toast('Email confirmed'); openProfile();
  });
  el.querySelector('#pf-resend').onclick = e => A.act(e.currentTarget, async () => { vkey = (await A.ui('/me/email/resend', { body: {} })).key; }, 'A new code is sent. Check spam too.');
  el.querySelector('#pf-2s').addEventListener('click', async e => {
    const sw = e.currentTarget, on = sw.getAttribute('aria-checked') !== 'true';
    let current;
    if (!on) { const v = await A.form({ title: 'Turn off two-step sign-in?', sub: 'Type your password to turn it off', fields: [{ name: 'current', label: 'Current password', type: 'password', required: true }], yes: 'Turn Off' }); if (!v) return; current = v.current; }
    const r = await A.act(sw, () => A.ui('/me/two-step', { method: 'PUT', body: { on, current } }), on ? 'Two-step sign-in is on' : 'Two-step sign-in is off');
    if (r !== undefined) { sw.setAttribute('aria-checked', on); await reload(); }
  });
  el.querySelector('#pf-rec')?.addEventListener('click', async () => {
    const v = await A.form({ title: 'Make a recovery code', sub: 'The old code stops working', fields: [{ name: 'current', label: 'Current password', type: 'password', required: true }], yes: 'Make the Code' }); if (!v) return;
    const r = await A.act(null, () => A.ui('/me/recovery', { body: { current: v.current } })); if (!r) return;
    A.me.recovery = true;
    await A.form({ title: 'Your recovery code', sub: 'Save it in your password manager. It opens aqeelOS once if you lose your password or email.', fields: [{ name: 'c', label: 'Recovery code', value: r.code }], yes: 'Done', no: 'Close' });
  });
  el.querySelector('#pf-pw').onclick = async () => {
    const v = await A.form({ title: 'Change your password', fields: [{ name: 'current', label: 'Current password', type: 'password', required: true, placeholder: 'Your password' }, { name: 'next', label: 'New password', type: 'password', required: true, placeholder: 'At least 8 characters', hint: 'Other devices are signed out after' }], yes: 'Change Password' });
    if (v) await A.act(null, () => A.ui('/me/password', { method: 'PUT', body: { current: v.current, next: v.next } }), 'Password changed');
  };
  el.querySelector('#pf-all').onclick = async () => {
    if (await A.confirmSignOut(true)) await A.session.signOut('/auth/logout-all');
  };
  // name and username save when you leave the field; an error shows under it and the old value stays on the server
  const fieldErr = (inp, msg) => { const lab = inp.closest('.field'); lab.classList.toggle('bad', !!msg); inp.toggleAttribute('aria-invalid', !!msg); lab.querySelector('.field-msg').textContent = msg || lab.dataset.hint || ''; };
  el.querySelectorAll('#pf-form .field').forEach(l => { l.dataset.hint = l.querySelector('.field-msg').textContent; });
  ['name', 'username'].forEach(k => el.querySelector(`#pf-form [name=${k}]`).addEventListener('change', async e => {
    const inp = e.currentTarget, v = k === 'username' ? inp.value.trim().toLowerCase() : inp.value.trim();
    if (!v) return fieldErr(inp, k === 'name' ? 'Your name cannot be empty' : 'Your username cannot be empty');
    try { await A.ui('/me', { method: 'PUT', body: { name: k === 'name' ? v : A.me.name, username: k === 'username' ? v : A.me.username } }); fieldErr(inp, ''); await reload(); A.toast(k === 'name' ? 'Name saved' : 'Username saved'); }
    catch (x) { fieldErr(inp, x.message); }
  }));
  el.querySelector('#pf-form [name=email]').addEventListener('change', async e => {
    const inp = e.currentTarget, mail = inp.value.trim().toLowerCase();
    if (mail === (A.me.email || '')) return fieldErr(inp, '');
    if (mail && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(mail)) return fieldErr(inp, 'Add the part after the @, for example sari@example.com');
    let current = '';
    if (A.me.email) { const v = await A.form({ title: mail ? 'Change the sign-in email' : 'Remove your email', fields: [{ name: 'current', label: 'Password', type: 'password', required: true, placeholder: 'Your password' }], yes: 'Save' }); if (!v) { inp.value = A.me.email || ''; return fieldErr(inp, ''); } current = v.current; }
    try {
      const r = await A.ui('/me/email', { method: 'PUT', body: { email: mail, current } }); fieldErr(inp, '');
      if (r?.key) { vkey = r.key; el.querySelector('#pf-verify').hidden = false; el.querySelector('.pf-to').textContent = mail; el.querySelector('.pf-mail-tag').innerHTML = tag('Not confirmed', 'cau'); el.querySelector('#pf-verify .code-box').focus(); A.toast('A code went to ' + mail); }
      else { await reload(); A.toast('Email saved'); }
    } catch (x) { fieldErr(inp, x.message); }
  });
}
// the photo in a round frame: drag to move, the slider or the wheel to zoom; saves a 512 px square
function crop(host, file, save) {
  const url = URL.createObjectURL(file), img = new Image();
  host.hidden = false;
  host.innerHTML = `<div class="crop"><div class="crop-vp" tabindex="0" aria-label="Drag to move the photo"><img alt=""><span class="crop-ring"></span></div><label class="crop-z"><span>Zoom</span><input type="range" min="1" max="4" step="0.01" value="1" aria-label="Zoom"></label><div class="st-acts"><span class="grow"></span><button class="btn btn-sm btn-ghost" type="button" data-no>Cancel</button><button class="btn btn-sm btn-dark" type="button" data-ok>Save Photo</button></div></div>`;
  const vp = host.querySelector('.crop-vp'), im = host.querySelector('img'), zr = host.querySelector('input');
  let z = 1, x = 0, y = 0, base = 1, S = 240;
  const draw = () => { const w = img.width * base * z, h = img.height * base * z; x = Math.min(0, Math.max(S - w, x)); y = Math.min(0, Math.max(S - h, y)); im.style.width = w + 'px'; im.style.transform = `translate(${x}px,${y}px)`; };
  img.onload = () => { S = vp.clientWidth || 240; base = S / Math.min(img.width, img.height); im.src = url; x = (S - img.width * base) / 2; y = (S - img.height * base) / 2; draw(); };
  img.src = url;
  const zoomTo = (nz, cx = S / 2, cy = S / 2) => { nz = Math.min(4, Math.max(1, nz)); x = cx - (cx - x) * nz / z; y = cy - (cy - y) * nz / z; z = nz; zr.value = z; draw(); };
  zr.oninput = () => zoomTo(+zr.value);
  vp.addEventListener('wheel', e => { e.preventDefault(); const r = vp.getBoundingClientRect(); zoomTo(z * (e.deltaY < 0 ? 1.08 : 1 / 1.08), e.clientX - r.left, e.clientY - r.top); }, { passive: false });
  vp.addEventListener('pointerdown', e => { vp.setPointerCapture(e.pointerId); let lx = e.clientX, ly = e.clientY; const mv = ev => { x += ev.clientX - lx; y += ev.clientY - ly; lx = ev.clientX; ly = ev.clientY; draw(); }; const up = () => { vp.removeEventListener('pointermove', mv); vp.removeEventListener('pointerup', up); }; vp.addEventListener('pointermove', mv); vp.addEventListener('pointerup', up); });
  vp.addEventListener('keydown', e => { const d = { ArrowLeft: [8, 0], ArrowRight: [-8, 0], ArrowUp: [0, 8], ArrowDown: [0, -8] }[e.key]; if (d) { e.preventDefault(); x += d[0]; y += d[1]; draw(); } if (e.key === '+' || e.key === '=') zoomTo(z * 1.1); if (e.key === '-') zoomTo(z / 1.1); });
  const end = () => { URL.revokeObjectURL(url); host.hidden = true; host.innerHTML = ''; };
  host.querySelector('[data-no]').onclick = end;
  host.querySelector('[data-ok]').onclick = e => A.act(e.currentTarget, async () => {
    const c = document.createElement('canvas'); c.width = c.height = 512; const k = 512 / S;
    c.getContext('2d').drawImage(img, x * k, y * k, img.width * base * z * k, img.height * base * z * k);
    const blob = await new Promise(r => c.toBlob(r, 'image/jpeg', 0.9)); await save(blob); end();
  });
}

// ---------------------------------------------------------------- the page's bar buttons on a phone
// One action at most (21 Dec 2026). A page marks its main action data-main. Alone, it shows as a 44 px icon with no
// border. With other buttons beside it, all of them go into one "⋯" sheet, the main one first. Search fields, pickers
// and filters never belong in the bar; pages put them in the page body, so they are hidden here if one slips through.
const label = b => (b.getAttribute('aria-label') || b.title || b.textContent || '').trim().replace(/\s+/g, ' ');
function foldBar() {
  const ex = $('#bar-extra'), more = $('#bar-more'); if (!ex || !more) return;
  const kids = [...ex.children];
  kids.forEach(k => k.classList.remove('ph-hide', 'ph-main'));
  const acts = kids.filter(k => k.matches('button, a') && !k.hidden && !k.matches('.search, [data-keep-wide]'));
  const main = acts.find(k => k.matches('[data-main]')) || (acts.length === 1 ? acts[0] : null);
  // a lone action with no icon would show as an empty 44 px square on a phone (round 2: New Webhook, Save Rules, Invite),
  // so it goes into the ⋯ sheet instead: one main action in the bar, everything else in ⋯, never dropped
  const fold = phone() && (acts.length > 1 || (acts.length === 1 && !acts[0].querySelector('svg, .ic-slot')));
  // round 3, Aqeel: "Keep four". A phone bar holds menu or back, the title, one icon and the bell. With more than one action
  // that icon is ⋯, and the main action is the first row of its sheet; a lone action keeps its own icon, with no ⋯
  // Schedules keeps its plus next to ⋯ (board "05 Before and After", 23 Dec 2026): title, plus, ⋯ and bell are still four
  const keep = main && fold && main.matches('[data-keep-ph]') ? main : null;
  if (phone()) kids.forEach(k => { if (k === keep || (!fold && k === main)) k.classList.add('ph-main'); else k.classList.add('ph-hide'); });
  const rest = [main, ...acts.filter(k => k !== main)].filter(k => k && k !== keep);
  more.hidden = !fold || !rest.length;
  const sheet = list => () => A.popover(more, list.filter(Boolean).map(k => ({ label: label(k), danger: k.matches('.danger, [data-danger]'), run: () => k.click() })), { title: 'More for this page' });
  more.onclick = sheet(rest);
  more.classList.remove('fit-on');
  if (phone()) return;
  // round 7 (board "R7 Top Bar"): on a tablet or computer too the bar shows one main action; every other button is in ⋯
  // (Schedules had New Folder, Run Rules and New Schedule side by side). The main one is data-main, else the dark button.
  kids.forEach(k => k.classList.remove('fit-hide'));
  // only plain buttons fold: a picker or a menu of its own (the chat's agent picker and its ⋯, anything with aria-haspopup)
  // stays in the bar. Round 7 folded the chat's agent picker into a second ⋯ (owner, 21 Dec 2026: "the UI glitches").
  const plain = acts.filter(k => !k.matches('[aria-haspopup], .icbtn'));
  const wmain = plain.length > 1 ? (main && plain.includes(main) ? main : plain.find(k => k.matches('.btn-dark, .primary')) || plain[plain.length - 1]) : null;
  const others = wmain ? plain.filter(k => k !== wmain) : [];
  if (others.length) { others.forEach(k => k.classList.add('fit-hide')); more.hidden = false; more.classList.add('fit-on'); more.onclick = sheet([...others]); }
  // round 2 (768 wide: "Automations /" with the name gone, "AI box / Ba"): on a computer or tablet the extra buttons
  // fold into ⋯ one by one, last first, only while they would cut the page title; the main action goes last
  const cr = $('#crumb');
  const cut = () => !!cr && (cr.scrollWidth > cr.clientWidth + 1 || [...cr.querySelectorAll('.cur, .cur *')].some(e => e.scrollWidth > e.clientWidth + 1));
  if (!cut()) return;
  // still cut (a narrow tablet bar): the rest folds into ⋯ one by one, last first, until the title fits (round 2 rule)
  const hid = [...others];
  for (const k of [...acts.filter(k => !others.includes(k) && k !== wmain).reverse(), wmain].filter(Boolean)) {
    k.classList.add('fit-hide'); hid.unshift(k); more.hidden = false; more.classList.add('fit-on');
    if (!cut()) break;
  }
  more.onclick = sheet(hid);
}
let foldObs = null;
function watchBar() {
  const ex = $('#bar-extra'); if (!ex || foldObs) return;
  foldObs = new MutationObserver(() => { foldBar(); paintTools(); setTimeout(foldBar, 250); }); foldObs.observe(ex, { childList: true });
  matchMedia('(max-width: 640px)').addEventListener('change', () => { foldBar(); paintTools(); });
  let rt = 0; addEventListener('resize', () => { clearTimeout(rt); rt = setTimeout(foldBar, 120); });
  const cr = $('#crumb'); if (cr) new MutationObserver(() => requestAnimationFrame(foldBar)).observe(cr, { childList: true, subtree: true, characterData: true });
}

// ---------------------------------------------------------------- start: wire the buttons, then keep the counts fresh
// what the search window finds besides pages and commands: read when it is opened for the first time
export const searchPlaces = () => import('./pages/chat-search.js');
export function initFrame(app) {
  A = app; $ = s => document.querySelector(s);
  Object.assign(A, { setTheme: F_setTheme, agent: F_agent, setAgent: F_setAgent, curAgent: F_curAgent, homeAgent: F_homeAgent, carryDraft: F_carryDraft, prompt_: F_prompt_, showNeed: F_showNeed, canFix: F_canFix, takePrompt: F_takePrompt, personAv: F_personAv, agentRing: F_agentRing, agentSt: agentState });
  $('#bar-tools').addEventListener('click', e => {
    const b = e.target.closest('[data-tb]'); if (!b) return;
    const v = b.dataset.tb; if (v === 'box' || v === 'mine') { scrMod().then(m => m.toggleScreen(A, v)); return; }
    if (v === 'watch') { scrMod().then(m => { const on = m.isOpen(); A.popover(b, [{ head: 'Watch an agent work' },
      { label: "The agent's screen", two: 'The AI box, live', icon: 'image', on: on === 'box', run: () => m.toggleScreen(A, 'box') },
      { label: 'My browser', two: 'Agents work in your own Chrome', icon: 'globe', on: on === 'mine', run: () => m.toggleScreen(A, 'mine') }], { cls: 'pop-wide', title: 'Watch an agent work' }); }); return; }
    ({ stuck: openStuck, bell: A.openBell, search: () => A.openSearch() })[v]();
  });
  $('#account').addEventListener('click', openAccount);
  // Rupiah unless the person picked dollars (21 Dec 2026: the boards are in Rp, and US dollars was ticked while pages showed Rp)
  A.currency = (() => { try { return localStorage.getItem('hui-currency') || localStorage.getItem('aq3-cur-default') || ''; } catch (e) { return ''; } })() || 'IDR';
  A.defaultCurrency = defaultCurrency;
  A.checkCodeWork = checkCodeWork;
  A.openProfile = openProfile; A.openStuck = openStuck; A.openBell = () => waiting().length && !bell.needs.length && (!phone() || !stuckOnly().length) ? openWaits() : openBell();
  A.openWaits = openWaits; A.loadBell = loadBell;
  A.syncChat = rows => syncWaits('chat', rows);
  A.syncCode = rows => syncWaits('code', rows);
  A.clearAttention = () => { sameFrame = () => false; drawingWaits = null; bell.waits = []; bell.code = { waits: [], done: [] }; bell.needs = []; bell.items = []; };
  A.bellHtml = bellHtml; A.needsNow = () => ({ waits: [...bell.waits, ...bell.code.waits], needs: bell.needs }); A.foldBar = () => { foldBar(); setTimeout(foldBar, 250); setTimeout(foldBar, 900); }; document.fonts?.ready.then(() => foldBar());
  // aqeelOS installs as an app (board Phone Install): the browser offers it once; More and search then list Add to Home Screen
  addEventListener('beforeinstallprompt', e => { e.preventDefault(); A.install = async () => { e.prompt(); await e.userChoice.catch(() => {}); A.install = null; }; });
  addEventListener('appinstalled', () => { A.install = null; });
  // offline: a note over the page until the connection is back (board Phone Offline). An open chat says it itself, above its
  // message box, so what was said can still be read (board "When Something Does Not Load", 23 Dec 2026). reached: the server answered
  // although the browser says there is no internet
  const off = $('#offline');
  const net = reached => { const hide = navigator.onLine || reached === true || !!document.querySelector('#page .cx-off, #page .cn-comp'); off.hidden = hide; off.innerHTML = hide ? '' : `<div class="card">${empty('You are offline', 'aqeelOS needs the internet to reach your agents. Your draft is kept on this device.', 'globe', null, '<button class="btn" type="button" data-retry-net>' + icon('refresh') + '<span>Try Again</span></button>')}</div>`; off.querySelector('[data-retry-net]')?.addEventListener('click', () => location.reload()); };
  A.netCheck = net;
  addEventListener('online', () => net()); addEventListener('offline', () => net()); net();
  startFresh({ build, sending: () => A.sending, watching: () => scrOpen(), onReady: newVersion });
  document.addEventListener('visibilitychange', () => { if (!document.hidden && A.me) { loadStuck().catch(() => {}); loadBell().catch(() => {}); loadWaits(); loadCode().catch(() => {}); } });
}
export async function startFrame() {
  const current = beginFrame(), started = Date.now();
  let initial = A.profiles?.length ? { profiles: A.profiles } : null;
  noBoard = false; checkedWork = 0; said.clear(); A._eng = null; A._healthN = A._boxN = 0;
  bans = bans.filter(b => b.key.startsWith('build-')); paintBanner();
  // another person may have signed in on this same page: nothing of the last one stays in the bell (23 Dec 2026)
  Object.assign(bell, { items: [], needs: [], waits: [], code: { waits: [], done: [] }, loaded: false }); codeKnown = null; Object.assign(stuck, { items: [], loaded: false });
  // preferences saved on the account (old Prefs: hui-theme, hui-currency)
  A.ui('/prefs').then(({ prefs = {} }) => {
    if (!current()) return;
    if (localStorage.getItem('hui-currency')) { /* picked in this browser */ } else if (prefs['hui-currency']) A.currency = prefs['hui-currency'];
    else A.ui('/defaults').then(d => current() && d?.currency && defaultCurrency(d.currency)).catch(() => {});
    // kept for boot.js: without it the next page opened in the computer's own light or dark and changed when this answer came
    const look = prefs['hui-theme'];
    if (look) localStorage.setItem('hui-theme', look); else localStorage.removeItem('hui-theme');
    if (!localStorage.getItem('aq3-theme')) { document.documentElement.classList.toggle('dark', look ? look === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches); paintTools(); }
    if (A.currency === 'IDR') loadFx();
  }).catch(() => {});
  paintTools(); paintAccount(); watchBar();
  A._active = 0;
  if (A.agents.includes('default')) mainStatus(A).then(s => { if (current()) A._active = s?.active_sessions || 0; }).catch(() => {});
  poll('stuck', loadStuck, 120000, 600);
  poll('bell', loadBell, 60000, 900);
  // Help shows New while an answer waits there; Team view tells everybody who chats that admins can review chats
  poll('help', async () => { const d = await A.ui('/help/peek'); if (current()) A.helpNew(d.unseen > 0 && !/^#\/help/.test(location.hash)); }, 300000, 2000);
  // the last answer is kept, so the first chat after a reload says it from its first drawing
  A.teamView = localStorage.getItem('aq3-team-view') === '1'; A.ui('/supervision').then(v => { if (!current()) return; A.teamView = !!v.on; localStorage.setItem('aq3-team-view', v.on ? '1' : '0'); }, () => {});
  poll('banners', async () => {
    const first = Date.now() - started < 10000 ? initial : null; initial = null;
    await checkBanners(first); if (current()) paintAccount();
  }, 120000, 1200);
  poll('board', checkBoard, 300000, 400);
  // chats that wait for your answer count on Chat on every page, not only after Chat was opened
  if (A.can('chat')) poll('chatnow', loadWaits, 10000, 500);
  if (A.can('code/build')) poll('code', loadCode, 10000, 500, true);
}

// Replace Key opens its panel on the page you are on (pages/key-panel.js); its address, Keys and secrets, is where it leads when
// the key is not known, or in a new tab. Caught before the link itself, so every page's button works without wiring it
document.addEventListener('click', e => {
  const a = e.target.closest('a[data-replace]'); if (!a || e.ctrlKey || e.metaKey || e.shiftKey || !A.isAdmin()) return;
  e.preventDefault(); e.stopPropagation(); import('./pages/key-panel.js').then(m => m.openKey(A, a));
}, true);
