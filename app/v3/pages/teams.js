// System › Teams (board "Apps9 aqeelOS System Teams"): who you are on each channel, which team looks after which
// agents and who among them hears about problems, where your alerts go (with a test and a pause), the fixer
// (which agent runs it, how many runs a day, minutes per run) and test agents nobody is alerted about.
// New version 23 Dec 2026: the fixer's three numbers wait for Save, as all typed text does; the switch and the agent save at once.
// Data (old front end teams-page.js; server health-routes.mjs): /ui/teams, PUT /ui/teams {teams, owner},
// PUT /ui/teams/fixer, PUT /ui/teams/test {agent, on}, PUT /ui/alerts {kind, channel, chat, chatName},
// POST /ui/alerts/chats {channel}, POST /ui/alerts/test, PUT /ui/alerts/pause.
import { icon } from '../icons.js';
import { esc, listWords, n0, dm, clock, plural } from '../fmt.js';
import { head, btn, field, toggle, saveBar, skHead, sk } from '../ui.js';
import { pickField, wireSelects, selVal } from './abilities-kit.js';
import { box, rows, kvRows, pick, wireMenus, changesSay, quietBar } from './system-lib.js';
import { brandLogo } from '../cues.js';

// round 9: the ids sit under their app's logo instead of the app's name
const idsHtml = p => { const tg = [...(p.telegram_names || []).map(n => '@' + n), ...(p.telegram || [])], wa = p.whatsapp || []; return [[tg, 'telegram'], [wa, 'whatsapp'], [p.slack || [], 'slack']].filter(([l]) => l.length).map(([l, k]) => `<span class="sy-lg">${brandLogo(k, 16)}<span>${esc(l.join(', '))}</span></span>`).join('') || 'No ids yet'; };
const list = v => String(v || '').split(',').map(x => x.trim()).filter(Boolean);
// the person alerts reach by default, never "the owner": "you" when they are the one reading, else their name
const youOf = (A, D) => { const nm = D?.owner?.name, me = A.me?.id === 'owner' || !nm; return { you: me ? 'you' : nm, Your: me ? 'Your' : nm + '’s', your: me ? 'your' : nm + '’s' }; };

export async function render(A, r, el) {
  await A.css('system');
  const admin = A.isAdmin();
  let D, typed = {}, bar; // typed: the fixer's numbers that are not saved yet
  if (admin) A.bar(btn('New Team', { kind: 'dark', icon: 'plus', attrs: 'id="t-new" data-main', cls: 'sy-barbtn' })).querySelector('#t-new').addEventListener('click', () => team(A, D, null, load));
  el.innerHTML = skHead() + `<div class="sy-split"><div class="stack">${['Contact for alerts', 'Teams'].map(t => `<section class="card"><div class="card-head"><h3>${t}</h3></div><div class="card-body">${sk(60)}${sk(45)}</div></section>`).join('')}</div><div></div></div>`;
  const load = async () => {
    try { D = await A.ui('/teams', { fresh: true }); } catch (e) { if (r.alive()) el.innerHTML = A.fail('teams', e); return; }
    if (r.alive()) draw();
  };
  const name = a => D.agents.find(x => x.id === a)?.name || A.agentName(a);
  const draw = () => {
    const T = D.teams || [], o = D.owner || {}, al = D.alerts || {}, ch = D.channels.find(c => c.id === al.channel);
    const Y = youOf(A, D);
    const covered = new Set(T.flatMap(t => t.agents || [])), all = new Set([...D.agents.map(a => a.id), ...covered]).size;
    const title = !T.length ? 'No teams yet' : `${plural(T.length, 'team')} ${T.length === 1 ? 'shares' : 'share'} ${covered.size === all ? 'the ' + all : `${covered.size} of the ${all}`} agents`;
    const on = al.channel ? ` on ${(ch?.name || al.channel).replace(/ \(main\)$/, '')}` : '', line = !T.length ? `Every alert reaches ${Y.you}${on}` : on ? `Alerts reach ${Y.you}${on}` : '';
    const how = `A team looks after some agents. When a fix for one of them needs a person, the team’s contact hears it; everything else reaches ${Y.you}.`;
    const ownerCard = box(`${Y.Your} contact`, o.name ? kvRows([['Name', esc(o.name)], ['Known as', `<span class="sy-ids">${idsHtml(o)}</span>`]]) : `<p class="sy-empty-line" style="padding:0">aqeelOS does not know ${Y.your} Telegram or WhatsApp ids yet. Add them so alerts reach ${Y.you}.</p>`, { right: admin ? btn(o.name ? 'Edit' : 'Add', { attrs: 'id="t-owner"' }) : '' });
    const teamCards = T.length ? T.map((t, i) => box(esc(t.name), kvRows([
      ['Members', esc(listWords((t.members || []).map(m => m.name)) || 'Nobody yet')],
      ['Agents', esc(listWords((t.agents || []).map(name)) || 'None yet')],
      ...(Object.values(t.aliases || {}).flat().length ? [['Other names', esc(Object.entries(t.aliases).filter(([, v]) => v.length).map(([a, v]) => `${name(a)}: ${v.join(', ')}`).join('. '))]] : []),
      ['Problems go to', esc(t.contact || (o.name || 'You'))]]), { right: admin ? btn('Edit', { attrs: `data-team="${i}"` }) : '' })).join('')
      : box('Teams', `<p class="sy-empty-line" style="padding:0">No teams yet. Make one when other people look after some agents.</p>`, {});
    const pause = D.pause?.until > Date.now() ? D.pause : null;
    // one control in the header (Change); Send Test sits under the facts, so the header stays readable
    const where = placeSay(D, al), rep = D.info?.channel ? placeSay(D, D.info) : `${where}, with the alerts`;
    const alertCard = box(`Alerts for ${Y.you}`, kvRows([
      ['Where', esc(where)],
      ['Reports', esc(rep)],
      ['Pause until', pause ? `${dm(pause.until)} at ${clock(pause.until)}` : 'Not paused'],
    ]), { right: admin ? pick('alerts', 'Change') : '', foot: admin ? `<span>A test shows where alerts land</span><span class="grow"></span>${btn('Send Test', { attrs: 'id="t-test"', cls: 'btn-sm sy-tap' })}` : '' });
    const fx = D.fixer || {};
    const fixerCard = box('The fixer', `<div class="sy-fixgrid">
      <span>On</span><span style="justify-self:end">${toggle(fx.on, `id="fx-on"${admin ? '' : ' disabled'}`, 'The fixer is on')}</span>
      <span>Runs as</span>${pick('fx-agent', name(fx.agent || 'default'), { disabled: !admin })}
      <span>Runs a day, at most</span><input class="input num" id="fx-cap" inputmode="numeric" value="${esc(String(typed.cap ?? fx.cap ?? 20))}"${admin ? '' : ' disabled'}>
      <span>Push straight to main</span><span style="justify-self:end">${toggle(fx.ship === 'main', `id="fx-ship"${admin ? '' : ' disabled'}`, 'Code fixes go straight to main, with no pull request')}</span>
      <span>Minutes per run</span><input class="input num" id="fx-min" inputmode="numeric" value="${esc(String(typed.minutes ?? fx.minutes ?? 25))}"${admin ? '' : ' disabled'}>
      <span>Minutes per proof run</span><input class="input num" id="fx-proof" inputmode="numeric" value="${esc(String(typed.proof_minutes ?? fx.proof_minutes ?? 15))}"${admin ? '' : ' disabled'}></div>`, { foot: '<span>Runs a day go from 1 to 100; minutes from 5 to 60</span><div class="sy-save-in" id="fx-save"></div>' });
    const tests = new Set(D.tests || []);
    const testCard = box('Test agents', `<p class="card-note" style="margin:0 0 8px">Nobody is alerted about a test agent. Health still lists it.</p><div class="sy-caps">${D.agents.map(a => `<label class="sy-cap"><span class="who">${A.av(a.id, 24)}${esc(a.name)}</span>${toggle(tests.has(a.id), `data-test="${esc(a.id)}"${admin ? '' : ' disabled'}`, 'Test agent')}</label>`).join('')}</div>`);
    el.innerHTML = head(esc(title), esc(line), how) + (admin ? '' : `<p class="note" data-tone="blue">Only admins can change teams</p>`)
      + `<div class="sy-split sy-wide"><div class="stack">${ownerCard}${teamCards}${testCard}</div><div class="stack">${alertCard}${fixerCard}</div></div>`;
    A.crumb(); bar = saveBar(el.querySelector('#fx-save'), { save: b => saveNumbers(b), discard: () => { typed = {}; draw(); } }); mark();
  };
  const NUM = { 'fx-cap': ['cap', 1, 100], 'fx-min': ['minutes', 5, 60], 'fx-proof': ['proof_minutes', 5, 60] };
  // the bar shows only while a number differs from what is saved
  const mark = () => { const n = Object.keys(typed).length; bar.set(n > 0, changesSay(n)); quietBar(n > 0); };
  const saveNumbers = async b => {
    const ch = {};
    for (const [k, lo, hi] of Object.values(NUM)) if (k in typed) { const v = Number(typed[k]); if (!Number.isInteger(v) || v < lo || v > hi) { A.toast(`${{ cap: 'Runs a day', minutes: 'Minutes per run', proof_minutes: 'Minutes per proof run' }[k]}: use a whole number from ${lo} to ${hi}`, 'neg'); return; } ch[k] = v; }
    return saveFixer(ch, b, () => { typed = {}; });
  };
  const saveFixer = async (ch, x, then) => { const v = await A.act(x, () => A.ui('/teams/fixer', { method: 'PUT', body: ch }), ch.on === true ? 'The fixer is on' : ch.on === false ? 'The fixer is off. Issues wait on Health.' : 'Saved'); if (v) { D.fixer = v.fixer || { ...D.fixer, ...ch }; then?.(); draw(); } return v; };
  el.addEventListener('click', async e => {
    if (!admin) return;
    const t = e.target;
    if (t.closest('#t-owner')) return person(A, D.owner || {}, `${youOf(A, D).Your} contact`, 'aqeelOS knows it is you by these ids, on any channel. Separate several with commas.', async p => { await A.ui('/teams', { method: 'PUT', body: { teams: D.teams, owner: { ...D.owner, ...p } } }); load(); });
    const tb = t.closest('[data-team]'); if (tb) return team(A, D, +tb.dataset.team, load);
    const tt = t.closest('#t-test'); if (tt) { const v = await A.act(tt, () => A.ui('/alerts/test', { method: 'POST', body: {} })); if (v) A.toast(v.bell ? 'No channel to you yet, so the test is in the bell' : `Test sent on ${v.sent}`); return; }
    const ship = t.closest('#fx-ship'); if (ship) return saveFixer({ ship: ship.getAttribute('aria-checked') === 'true' ? 'pr' : 'main' }, ship);
    const on = t.closest('#fx-on'); if (on) return saveFixer({ on: on.getAttribute('aria-checked') !== 'true' }, on);
    const ts = t.closest('[data-test]'); if (ts) { const now = ts.getAttribute('aria-checked') !== 'true'; const v = await A.act(ts, () => A.ui('/teams/test', { method: 'PUT', body: { agent: ts.dataset.test, on: now } }), now ? `${name(ts.dataset.test)} is a test agent. Nobody is alerted about it.` : `${name(ts.dataset.test)} is a normal agent again`); if (v) { D.tests = v.tests || D.tests; ts.setAttribute('aria-checked', now); } }
  });
  el.addEventListener('input', e => {
    const m = NUM[e.target.id]; if (!m) return;
    const v = e.target.value.trim(); if (v === String(D.fixer?.[m[0]] ?? e.target.defaultValue)) delete typed[m[0]]; else typed[m[0]] = v;
    mark();
  });
  el.addEventListener('keydown', e => { if (e.key === 'Enter' && NUM[e.target.id] && Object.keys(typed).length) el.querySelector('#fx-save [data-save]')?.click(); });
  wireMenus(A, el, (n, b) => {
    if (n === 'fx-agent') return D.agents.map(a => ({ label: a.name, on: a.id === D.fixer.agent, run: () => a.id !== D.fixer.agent && saveFixer({ agent: a.id }, b) }));
    if (n === 'alerts') {
      const p = D.pause?.until > Date.now();
      const pz = async ms => { const v = await A.act(null, () => A.ui('/alerts/pause', { method: 'PUT', body: { until: ms ? Date.now() + ms : 0, why: '' } })); if (v !== undefined) { A.toast(ms ? `Alerts are paused until ${dm(Date.now() + ms)} at ${clock(Date.now() + ms)}` : 'Alerts are on again'); load(); } };
      return [{ label: 'Where Alerts Go', icon: 'bell', run: () => goesTo(A, D, 'alerts', load) }, { label: 'Where Reports Go', icon: 'note', run: () => goesTo(A, D, 'info', load) }, '-', { head: 'Pause alerts' },
        ...(p ? [{ label: 'Turn Alerts On Again', run: () => pz(0) }] : [{ label: 'For one hour', run: () => pz(36e5) }, { label: 'Until tomorrow', run: () => pz(864e5) }, { label: 'For a week', run: () => pz(7 * 864e5) }, { label: 'Until a Day and Time', run: () => pauseUntil(A, D, load) }])];
    }
  });
  await load();
}

// the channel and the chat on it, as people know them: the saved name says both ("Telegram, Family group")
export const placeSay = (D, t) => { const c = D.channels.find(x => x.id === t?.channel); return !t?.channel ? 'The main agent’s own chat' : (t.name || c?.name || t.channel).replace(/ \(main\)/, ''); };
// one place for alerts ('alerts') or for reports and model changes ('info'): a channel of the main agent, the chat on it, and
// for reports in a Telegram group the topic. POST /ui/alerts/chats {channel} names the chats, PUT /ui/alerts saves
export const splitTopic = chat => { const m = /^(.*?)(?::(\d+))?$/.exec(String(chat || '')); return [m[1], m[2] || '']; };
function goesTo(A, D, kind, again) {
  const info = kind === 'info', t = (info ? D.info : D.alerts) || {}, [chat0, topic0] = info ? splitTopic(t.chat) : [String(t.chat || ''), ''], own = info ? 'With the alerts' : 'The main agent’s own chat', first = ['', 'Your own chat on it'];
  const chans = [['', own], ...D.channels.map(c => [c.id, c.name.replace(/ \(main\)$/, '')])]; let chats = [first];
  A.css('abilities');
  const d = A.drawer({ title: info ? 'Where reports go' : 'Where alerts go', sub: info ? 'Model changes and other reports that need nothing from you' : 'The main agent sends them', body: `<div class="form" data-go>${pickField({ name: 'channel', label: 'Channel', value: t.channel || '', options: chans })}<div class="form" data-chat hidden></div></div>`,
    foot: `<span class="grow"></span>${btn('Cancel', { attrs: 'data-close' })}${btn('Save', { kind: 'dark', attrs: 'id="go-save"' })}` });
  const f = d.querySelector('[data-go]'), cb = f.querySelector('[data-chat]'), opts = () => ({ channel: chans, chat: chats });
  const look = async id => {
    cb.hidden = !id; if (!id) return; cb.innerHTML = '<p class="card-note">Reading the chats on it</p>';
    let bad = ''; const l = await A.ui('/alerts/chats', { body: { channel: id } }).then(j => j.chats || [], e => { bad = e.message; return []; });
    if (!cb.isConnected || selVal(f, 'channel') !== id) return;
    const same = id === t.channel; chats = [first, ...l.map(c => [c.id, c.name]), ...(same && chat0 && !l.some(c => String(c.id) === chat0) ? [[chat0, (t.name || '').split(', ').slice(1).join(', ') || chat0]] : [])];
    const tg = info && D.channels.find(c => c.id === id)?.platform === 'telegram';
    cb.innerHTML = pickField({ name: 'chat', label: 'Chat', value: same ? chat0 : '', options: chats, hint: bad ? 'The chats could not be read, so only your own chat can be picked' : 'The people and groups approved on this channel' })
      + (tg ? field({ name: 'topic', label: 'Topic number, if the group has topics', value: same ? topic0 : '', placeholder: '2', attrs: 'inputmode="numeric" maxlength="9"', hint: 'The number at the end of a message link in that topic' }) : '');
    wireSelects(A, f, opts(), pickd);
  };
  const pickd = (k, v) => { if (k === 'channel') look(v); };
  wireSelects(A, f, opts(), pickd); look(t.channel || '');
  d.querySelector('#go-save').onclick = async e => {
    const channel = selVal(f, 'channel'), chat = channel ? selVal(f, 'chat') : '', topic = channel && f.querySelector('[name="topic"]')?.value.trim() || '';
    if (topic && !/^\d{1,9}$/.test(topic)) return A.toast('The topic is a number', 'neg');
    if (topic && !chat) return A.toast('A topic needs a group. Pick the chat first.', 'neg');
    const name = chat ? (chats.find(c => String(c[0]) === chat)?.[1] || '') + (topic ? ', topic ' + topic : '') : '';
    if (await A.act(e.currentTarget, () => A.ui('/alerts', { method: 'PUT', body: { kind: info ? 'info' : '', channel, chat: topic ? `${chat}:${topic}` : chat, chatName: name } }), info ? 'Saved' : 'Saved. Send a test to check it arrives.') !== undefined) { A.closeDrawer(); again(); }
  };
}
// alerts off until a day and time, with a reason people read; two weeks at most (the server's own limit)
async function pauseUntil(A, D, again) {
  const p = n => String(n).padStart(2, '0'), s = new Date(D.pause?.until > Date.now() ? D.pause.until : Date.now() + 2 * 36e5);
  const v = await A.form({ title: 'Pause alerts until', yes: 'Pause', fields: [{ name: 'at', label: 'Day and time', type: 'datetime-local', required: true, value: `${s.getFullYear()}-${p(s.getMonth() + 1)}-${p(s.getDate())}T${p(s.getHours())}:${p(s.getMinutes())}`, hint: 'Two weeks at most. Engine restarts by itself wait too.' }, { name: 'why', label: 'Why', placeholder: 'A long build' }] });
  if (!v) return; const t = Date.parse(v.at); if (!(t > Date.now())) return A.toast('Pick a time in the future', 'neg');
  if (await A.act(null, () => A.ui('/alerts/pause', { method: 'PUT', body: { until: t, why: v.why.trim() } }), `Alerts are paused until ${dm(t)} at ${clock(t)}`) !== undefined) again();
}

const personFields = (p, named = true) => `${named ? `<label class="field"><span>Name</span><input class="input" data-f="name" maxlength="60" value="${esc(p.name || '')}" placeholder="Ari"></label>` : ''}
  <label class="field"><span>Telegram user ID</span><input class="input" data-f="telegram" inputmode="numeric" value="${esc((p.telegram || []).join(', '))}" placeholder="1000000002"></label>
  <label class="field"><span>Telegram name</span><input class="input" data-f="telegram_names" value="${esc((p.telegram_names || []).join(', '))}" placeholder="ari"></label>
  <label class="field"><span>WhatsApp number</span><input class="input" data-f="whatsapp" inputmode="tel" value="${esc((p.whatsapp || []).join(', '))}" placeholder="+62 812 3456 7890"></label>
  <label class="field"><span>Slack member ID</span><input class="input" data-f="slack" value="${esc((p.slack || []).join(', '))}" placeholder="U0123ABCD"></label>`;
const readPerson = b => { const v = f => b.querySelector(`[data-f="${f}"]`)?.value || ''; return { name: v('name').trim(), telegram: list(v('telegram')), telegram_names: list(v('telegram_names')).map(x => x.replace(/^@/, '')), whatsapp: list(v('whatsapp')), slack: list(v('slack')) }; };

function person(A, p, title, sub, save) {
  const d = A.drawer({ title, sub, body: `<div class="form">${personFields(p)}</div>`, foot: `<span class="grow"></span>${btn('Cancel', { attrs: 'data-close' })}${btn('Save', { kind: 'dark', attrs: 'id="tp-save"' })}` });
  d.querySelector('#tp-save').onclick = async e => { const x = readPerson(d); if (!x.name) return A.toast('Add a name', 'neg'); if (await A.act(e.currentTarget, () => save(x), 'Saved') !== undefined) A.closeDrawer(); };
}

// a team: name, agents (an agent in another team moves here), members, its contact
function team(A, D, i, again) {
  const Y = youOf(A, D), nobody = `Nobody, so ${Y.you} ${Y.you === 'you' ? 'hear' : 'hears'}`;
  const isNew = i == null, t = isNew ? { name: '', agents: [], members: [], aliases: {} } : structuredClone(D.teams[i]);
  const sel = new Set(t.agents || []); let members = structuredClone(t.members || []);
  const other = a => D.teams.find((x, k) => k !== i && (x.agents || []).includes(a));
  const memberHtml = (m, k) => `<div class="sy-member" data-m="${k}"><div class="sy-mhead"><b>${esc(m.name || 'New member')}</b><button class="icbtn" type="button" data-rm="${k}" aria-label="Remove ${esc(m.name || 'this member')}">${icon('x')}</button></div>${personFields(m)}</div>`;
  const body = () => `<div class="form"><label class="field"><span>Team name</span><input class="input" id="tm-n" maxlength="40" value="${esc(t.name)}" placeholder="Support"></label>
    <div class="field"><span>Agents</span><div class="sy-caps">${D.agents.map(a => `<label class="sy-cap"><span class="two"><span>${esc(a.name)}</span>${other(a.id) && !sel.has(a.id) ? `<small>In ${esc(other(a.id).name)}. Picking it moves it here.</small>` : ''}</span>${toggle(sel.has(a.id), `data-ag="${esc(a.id)}"`, a.name)}</label>`).join('')}</div></div>
    <div class="field"><span>Members</span><div class="stack" id="tm-ms">${members.map(memberHtml).join('')}</div>${btn('Add a Member', { icon: 'plus', attrs: 'id="tm-add"' })}</div>
    <div class="field"><span>Problems go to</span>${pick('contact', t.contact || nobody)}<small class="card-note">Hears when a fix for one of these agents needs a person</small></div></div>`;
  const d = A.drawer({ title: isNew ? 'A new team' : `Edit ${esc(t.name)}`, body: body(),
    foot: `${isNew ? '' : btn('Remove Team', { kind: 'danger-ghost', attrs: 'id="tm-del"' })}<span class="grow"></span>${btn('Cancel', { attrs: 'data-close' })}${btn('Save', { kind: 'dark', attrs: 'id="tm-save"' })}` });
  const grab = () => { d.querySelectorAll('.sy-member').forEach(x => { const k = +x.dataset.m; members[k] = { ...members[k], ...readPerson(x) }; }); t.name = d.querySelector('#tm-n').value; };
  const redraw = () => { d.querySelector('.drawer-body').innerHTML = body(); };
  d.querySelector('.drawer-body').onclick = e => {
    const s = e.target.closest('[data-ag]'); if (s) { const a = s.dataset.ag; sel.has(a) ? sel.delete(a) : sel.add(a); s.setAttribute('aria-checked', sel.has(a)); return; }
    if (e.target.closest('#tm-add')) { grab(); members.push({ name: '' }); redraw(); d.querySelector('.sy-member:last-child [data-f="name"]')?.focus(); return; }
    const rm = e.target.closest('[data-rm]'); if (rm) { grab(); members.splice(+rm.dataset.rm, 1); redraw(); }
  };
  wireMenus(A, d.querySelector('.drawer-body'), (n, b) => { grab(); return [{ label: nobody, on: !t.contact, run: () => { t.contact = ''; b.querySelector('span').textContent = nobody; } }, ...members.filter(m => m.name).map(m => ({ label: m.name, on: m.name === t.contact, run: () => { t.contact = m.name; b.querySelector('span').textContent = m.name; } }))]; });
  d.querySelector('#tm-del')?.addEventListener('click', async e => {
    if (!await A.confirm({ title: `Remove ${t.name}?`, body: `Its agents will have no team, so ${Y.you} ${Y.you === 'you' ? 'hear' : 'hears'} about them. Its members are removed with it.`, yes: 'Remove Team', no: 'Keep' })) return;
    if (await A.act(e.currentTarget, () => A.ui('/teams', { method: 'PUT', body: { teams: D.teams.filter((x, k) => k !== i), owner: D.owner } }), `${t.name} is removed`) !== undefined) { A.closeDrawer(); again(); }
  });
  d.querySelector('#tm-save').onclick = async e => {
    grab(); const name = t.name.trim();
    if (!name) return A.toast('Give the team a name', 'neg');
    if (members.some(m => !m.name)) return A.toast('Every member needs a name', 'neg');
    const next = { ...t, name, agents: [...sel], members, contact: t.contact || '', aliases: Object.fromEntries(Object.entries(t.aliases || {}).filter(([a]) => sel.has(a))) };
    const teams = (isNew ? D.teams : D.teams.filter((x, k) => k !== i)).map(x => ({ ...x, agents: (x.agents || []).filter(a => !sel.has(a)) }));
    if (isNew) teams.push(next); else teams.splice(i, 0, next);
    if (await A.act(e.currentTarget, () => A.ui('/teams', { method: 'PUT', body: { teams, owner: D.owner } }), isNew ? `${name} is made` : 'Saved') !== undefined) { A.closeDrawer(); again(); }
  };
}
