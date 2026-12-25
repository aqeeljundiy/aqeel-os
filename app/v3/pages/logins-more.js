// Abilities › Connections, the parts that sit in and under its panel (25 Dec 2026, brought over from the classic design:
// access-ask.js, connected-accounts.js, connections.js, google-connect.js): asking for something another agent has, which
// agent a connection belongs to, what a login may do, who may share it, an added app's address and key, keys nothing reads.
import { icon } from '../icons.js';
import { esc, alone } from '../fmt.js';
import { btn, card, field, note, toggle, tag, skLines } from '../ui.js';
import { pic } from '../pictures.js';
import { appLogo, drawerOf, line, pickField, wireSelects, selVal, plainName, agentPick } from './abilities-kit.js';
import { nice } from './keys.js';

/* ---------- ask for it: a person who uses an agent asks, an admin decides (the bell) ---------- */
export const ASKABLE = ['mcp', 'google', 'plugin', 'key'];
export async function askFor(A, x, agent) {
  const v = await A.form({ title: `Ask for ${x.name}`, sub: `An admin decides. Nothing is shared with ${A.agentName(agent)} before that.`, yes: 'Ask',
    fields: [{ name: 'why', label: `What ${A.agentName(agent)} needs it for`, type: 'textarea', rows: 3, placeholder: 'It answers customers and needs to see their orders' }] });
  if (!v) return false;
  const j = await A.act(null, () => A.ui('/access/ask', { body: { kind: x.kind, id: x.id, agent, why: v.why.trim() } }));
  if (j === undefined) return false;
  A.toast(j.already ? `${A.agentName(agent)} can use it already` : 'Asked. An admin decides');
  return true;
}
const ASK_IC = { plugin: 'puzzle', key: 'key-round' };
const askPic = x => (x.kind === 'mcp' ? appLogo([x.label, x.id], 28) : x.kind === 'google' ? appLogo(['google'], 28) : pic([x.id, x.label], '', 28, ASK_IC[x.kind]));
const askName = x => (x.kind === 'key' ? nice(x.id) : x.kind === 'google' ? x.id : plainName(x.label));
// what the other agents have that this one does not, under the list (names only). It loads after the page, at its end
export async function othersCard(A, r, box) {
  if (A.isAdmin() || !A.agents.length) return;
  let agent = A.agents.includes(othersCard.agent) ? othersCard.agent : A.agents[0];
  const draw = async () => {
    const d = await A.ui('/access/others', { q: { agent } }).catch(() => null);
    if (!r.alive() || !d) return;
    const asked = new Set(d.asked || []), l = d.items || [], pick = A.agents.length > 1 ? agentPick(A, agent, a => { agent = othersCard.agent = a; draw(); }) : null;
    box.innerHTML = l.length || pick ? card('Other agents have', l.length ? `<div class="ab-lines">${l.map((x, i) => line(askPic(x), esc(askName(x)), esc(`${{ mcp: 'App', google: 'Login', plugin: 'Plugin', key: 'Key' }[x.kind]} of ${A.agentName(x.owner)}`),
      asked.has(`${x.kind}|${x.id}`) ? tag('Asked', 'cau') : btn('Ask for It', { cls: 'btn-sm', attrs: `data-askfor="${i}"` }))).join('')}</div>` : `<p class="ab-lead">${esc(A.agentName(agent))} can use everything the other agents have</p>`,
    { flush: true, right: pick ? pick.html : '' }) : '';
    pick?.wire(box);
    box.onclick = async e => { const b = e.target.closest('[data-askfor]'); if (!b) return; const x = l[+b.dataset.askfor]; if (await askFor(A, { ...x, name: askName(x) }, agent)) b.outerHTML = tag('Asked', 'cau'); };
  };
  await draw();
}

/* ---------- which agent a connection belongs to ---------- */
export function ownerMenu(A, b, x, name, done) {
  A.popover(b, [{ head: 'Belongs to' }, ...A.agents.map(a => ({ label: A.agentName(a), av: A.av(a, 18), on: a === x.owner, note: (x.users || []).some(u => u.id === a) ? '' : 'Gets it first', run: async () => {
    if (a === x.owner) return;
    const has = (x.users || []).some(u => u.id === a), n = A.agentName(a);
    if (!await A.confirm({ title: `Move ${name} to ${n}?`, body: has ? `The sign-in goes along. ${n} decides from now on who else can use it.` : `${n} gets it first, with the same sign-in, and decides from now on who else can use it.`, yes: 'Move', danger: false })) return;
    if (await A.act(b, () => A.ui('/connections/owner', { body: { key: x.key, agent: a } }), `${name} belongs to ${n} now`) !== undefined) done();
  } }))], { search: A.agents.length > 8 ? 'Find an agent' : '', title: 'Belongs to' });
}

/* ---------- a login that acts as a person (admins): what it may do, and who may share it ---------- */
const CAN = [['read', 'Read', 'Look things up'], ['edit', 'Edit', 'Change sheets, documents and files'], ['draft', 'Draft', 'Save drafts, never send them'], ['send', 'Send', 'Send, post and change things as you']];
const HOLD = { gapi: 'Google refuses the rest at once', tools: 'The tools for the rest are taken away in about a minute', note: 'Kept as a note. aqeelOS cannot hold this login to it yet' };
const SHARE = [['manager', 'May share it', 'It can give it to other agents too'], ['editor', 'May not share it', 'It uses it at the level above'], ['viewer', 'Never more than read', 'Whatever its level says']];
export const shareOf = async (A, id) => { const d = await A.ui('/sharing', { q: { type: 'account', id } }).catch(() => null); return d?.enabled && d.resource ? d.resource : null; };
export const shareSay = (res, agent) => (!res || agent === res.owner ? '' : ({ manager: 'May share it', viewer: 'Never more than read' })[res.grants?.[agent]] || '');
export const shareItems = (A, res, id, agent, done) => (!res || agent === res.owner ? [] : ['-', { head: 'Sharing' }, ...SHARE.map(([v, l, two]) => ({ label: l, two, on: (res.grants?.[agent] || 'editor') === v, run: async () => {
  if (await A.act(null, () => A.ui('/sharing/share', { body: { type: 'account', id, agent, level: v } }), 'Saved') !== undefined) { (res.grants ||= {})[agent] = v; done(); }
} }))]);
export const canHtml = c => `<h4 class="ch-sub">What this login may do</h4><div class="ch-rows">${CAN.map(([k, l, s]) => line('', l, esc(s), toggle(c.can.includes(k), `data-can="${k}"${k === 'read' ? ' disabled' : ''}`, l))).join('')}</div><p class="ch-quiet">${esc(`${HOLD[c.enforce] || HOLD.note}. An agent with a level of its own keeps that level.`)}</p>`;
export async function setCan(A, b, c) {
  const k = b.dataset.can, on = b.getAttribute('aria-checked') !== 'true', next = on ? [...new Set([...c.can, k])] : c.can.filter(y => y !== k);
  b.setAttribute('aria-checked', on);
  const j = await A.act(b, () => A.ui('/connected-accounts/can', { body: { id: c.id, can: next } }), on ? 'Allowed' : 'No longer allowed');
  if (j === undefined) b.setAttribute('aria-checked', !on); else c.can = j.can || next;
}

/* ---------- an app that is already added: its address and key, or its command ---------- */
export async function editApp(A, x, name, done) {
  const agent = x.owner || x.users?.[0]?.id || 'default';
  const dr = drawerOf(A, { title: `Edit ${esc(name)}`, sub: esc(`On ${A.agentName(agent)}. Saving restarts the agents, so they use it after their current reply.`), body: skLines(5) });
  const body = dr.querySelector('.drawer-body'), foot = dr.querySelector('.drawer-foot');
  let m, k;
  try { const [a, l] = await Promise.all([A.ui('/mcp/server', { q: { agent, name: x.id } }), A.ui('/mcp/keys', { q: { agent } }).then(j => j.keys || [], () => [])]); m = a; k = l.find(y => y.key === m.key && !y.used); } catch (e) { body.innerHTML = A.fail(`${name}’s settings`, e); return; }
  const AUTH = [['none', 'No sign-in'], ['header', 'A key'], ['oauth', 'Sign in with the service']];
  const old = k ? `<div class="mo-old">${note(esc(alone(k.text)), 'warn', 'cau')}<div>${btn('Remove This Key', { icon: 'trash', act: 'rmkey' })}</div></div>` : '';
  body.innerHTML = `<div class="ab-form">${m.kind === 'url'
    ? `${field({ name: 'url', label: 'Address', value: m.url, type: 'url' })}${pickField({ name: 'auth', label: 'How it signs in', value: m.auth, options: AUTH })}
      <div data-tok${m.auth === 'header' ? '' : ' hidden'}>${field({ name: 'token', label: 'Key', type: 'password', placeholder: m.hasKey ? 'Saved. Paste a new one to replace it' : 'Paste the key', hint: 'It is never shown again' })}</div>
      <p class="ch-quiet" data-oa${m.auth === 'oauth' ? '' : ' hidden'}>After saving, open the connection and press Sign In</p>`
    : `${field({ name: 'command', label: 'Command', value: m.command })}${field({ name: 'args', label: 'Arguments', value: m.args.join(' ') })}
      <label class="field"><span>Settings</span><textarea class="input" name="env" rows="4" spellcheck="false" placeholder="NAME=value">${esc(m.envSet.map(n => n + '=').join('\n'))}</textarea><small class="card-note">One a line. Left empty, a value stays as saved. A line taken out is removed</small></label>`}${old}<p class="signin-err" role="alert"></p></div>`;
  foot.innerHTML = `<span class="grow"></span>${btn('Cancel', { attrs: 'data-close' })}${btn('Save', { kind: 'dark', act: 'save' })}`;
  wireSelects(A, dr, { auth: AUTH }, (n, v) => { body.querySelector('[data-tok]').hidden = v !== 'header'; body.querySelector('[data-oa]').hidden = v !== 'oauth'; });
  const val = n => body.querySelector(`[name="${n}"]`)?.value ?? '', err = body.querySelector('.signin-err');
  dr.onclick = async e => {
    const b = e.target.closest('[data-act]'); if (!b) return;
    if (b.dataset.act === 'rmkey') { if (await A.act(b, () => A.ui('/mcp/keys', { method: 'DELETE', body: { agent, key: m.key } }), 'The key is removed') !== undefined) body.querySelector('.mo-old').remove(); return; }
    if (b.dataset.act !== 'save') return;
    const out = { agent, name: x.id };
    if (m.kind === 'url') { out.url = val('url').trim(); out.auth = selVal(body, 'auth'); if (val('token').trim()) out.token = val('token').trim(); }
    else { out.command = val('command'); out.args = val('args'); out.env = Object.fromEntries(val('env').split('\n').map(s => s.trim()).filter(Boolean).map(s => { const i = s.indexOf('='); return i < 0 ? [s, ''] : [s.slice(0, i).trim(), s.slice(i + 1).trim()]; })); }
    err.textContent = ''; b.disabled = true; b.classList.add('busy');
    try { await A.ui('/mcp/server', { method: 'PUT', body: out }); } catch (ex) { err.textContent = ex.message || 'It was not saved'; b.disabled = false; b.classList.remove('busy'); return; }
    A.toast(`${name} is saved`); A.closeDrawer(); done();
  };
}

/* ---------- keys of apps that nothing reads (admins), at the end of the page ---------- */
export async function unusedKeys(A, r, box, openApp) {
  if (!A.isAdmin()) return;
  const l = await A.ui('/mcp/keys', { q: { all: 1 } }).then(j => (j.keys || []).filter(k => !k.used), () => []);
  if (!r.alive() || !l.length) return;
  const draw = () => { box.innerHTML = l.length ? card(l.length === 1 ? 'One key nothing uses' : `${l.length} keys nothing uses`, `<div class="ab-lines">${l.map((k, i) => line(`<span class="icbox">${icon('key')}</span>`, esc(k.key), esc(`${alone(k.text)}${A.agents.length > 1 ? ` (${A.agentName(k.agent)})` : ''}`),
    (k.server ? btn(k.why === 'oauth' ? 'Open and Sign In' : 'Open', { cls: 'btn-sm', attrs: `data-kapp="${i}"` }) : '') + btn('Remove', { cls: 'btn-sm', kind: 'danger-ghost', attrs: `data-krm="${i}"` }))).join('')}</div>`, { flush: true }) : ''; };
  draw();
  box.onclick = async e => {
    const o = e.target.closest('[data-kapp]'); if (o) return openApp(l[+o.dataset.kapp]);
    const b = e.target.closest('[data-krm]'); if (!b) return;
    const k = l[+b.dataset.krm];
    if (await A.act(b, () => A.ui('/mcp/keys', { method: 'DELETE', body: { agent: k.agent, key: k.key } }), 'The key is removed') !== undefined) { l.splice(l.indexOf(k), 1); draw(); }
  };
}

// a Google account's name and what it is for, as its agents read them (/ui/google-accounts, kept per agent): with two accounts,
// "send it from my work account" picks the right one. Every agent of it that you may change gets the same words
export async function purpose(A, x) {
  const own = [...new Set([x.owner, ...(x.users || []).map(u => u.id)])].filter(a => a && A.mayEdit(a)), same = y => String(y.email).toLowerCase() === String(x.id).toLowerCase();
  const got = await A.act(null, () => Promise.all(own.map(a => A.ui('/google-accounts', { q: { agent: a } }).then(j => (j.accounts || []).filter(same).map(y => ({ ...y, a })))))); if (!got) return;
  const l = got.flat(), first = l.find(y => y.note || y.label) || l[0], who = l.map(y => A.agentName(y.a));
  if (!first) return A.toast('No agent you may change uses this account', 'neg');
  const v = await A.form({ title: 'What this account is for', sub: `${who.length === 1 ? who[0] + ' reads' : 'Its agents read'} this to pick the right account. Nothing has to sign in again.`, yes: 'Save', fields: [
    { name: 'label', label: 'What you call it', value: first.label || '', placeholder: 'Work' },
    { name: 'note', label: 'What it is for', type: 'textarea', rows: 3, value: first.note || '', placeholder: 'Client emails and invoices. Use it for anything about the shop' }] });
  if (v) await A.act(null, () => Promise.all(l.map(y => A.ui('/google-accounts', { method: 'PUT', q: { agent: y.a }, body: { name: y.name, label: v.label.trim(), note: v.note.trim() } }))), `Saved. ${who.length === 1 ? who[0] + ' goes' : 'Its agents go'} by it from the next message`);
}
