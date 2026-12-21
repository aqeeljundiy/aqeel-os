// System › People (board "Apps9 aqeelOS System People"): everyone who signs in, their role, what they may do, their daily
// limit and the agents shared with them; roles; invites waiting to be used; how sharing works. A row opens Edit access
// (role, agents, allowed to, models, daily limit); the ⋯ menu holds the admin's tools for one person (new password,
// sign-in email, sign out everywhere, two-step off, suspend, share an agent, remove or take over).
// Data (old front end people.js, people-admin.js; server users.mjs): /ui/people, /ui/people/<id> (PATCH, DELETE),
// /ui/people/<id>/{password,email,signout,two-step-off,suspend}, /ui/people/share, /ui/people/invite[/<code>[/email|/renew]],
// /ui/roles[/<id>].
import { icon } from '../icons.js';
import { esc, dmy, words, initials, toneOf, n0, big, listWords } from '../fmt.js';
import { head, tag, btn, icbtn, toggle, empty, skHead, sk } from '../ui.js';
import { lower } from './lib.js';
import { brandLogo } from '../cues.js';
import { box, rows, pick, wireMenus, copy } from './system-lib.js';

const LEVEL = { chat: 'Can chat', edit: 'Can edit', owner: 'Full control' };
const face = (name, size = 24) => `<span class="av" data-tone="${toneOf(name)}" style="--sz:${size}px">${esc(initials(name))}</span>`;
const lowFirst = s => String(s).charAt(0).toLowerCase() + String(s).slice(1);
const days = ms => Math.max(0, Math.ceil((ms - Date.now()) / 864e5));
const link = code => location.origin + '/#invite/' + code;

export async function render(A, r, el) {
  await A.css('system');
  if (!A.isAdmin()) { el.innerHTML = `<div class="card">${empty('Only admins see People.', 'Ask an admin to change who can use aqeelOS.', 'key')}</div>`; return; }
  let q = '';
  // the page's own search (class "search") is drawn before the bar is set, so the frame sees it and hides its own search
  const find = () => `<div class="sy-toolrow"><label class="search sy-search">${icon('search')}<input type="search" id="p-q" placeholder="Find a person" aria-label="Find a person" value="${esc(q)}" autocomplete="off"></label></div>`;
  el.innerHTML = skHead() + find();
  // the bar keeps Invite Someone; the search is the first row under the heading (the phone top bar rule)
  A.bar(btn('Invite Someone', { kind: 'dark', icon: 'plus', act: 'invite', attrs: 'data-main', cls: 'sy-barbtn' })).querySelector('[data-act="invite"]').addEventListener('click', () => invite(A, d, load));
  el.addEventListener('input', e => { if (e.target.id === 'p-q') { q = lower(e.target.value.trim()); filter(); } });
  el.innerHTML = skHead() + find() + `<div class="sy-split"><div class="stack">${['People.', 'Roles.', 'Waiting to join.'].map(t => `<section class="card"><div class="card-head"><h3>${t}</h3></div><div class="card-body">${sk(70)}${sk(55)}${sk(62)}</div></section>`).join('')}</div><div></div></div>`;
  let d;
  const load = async () => {
    try { d = await A.ui('/people', { fresh: true }); } catch (e) { if (r.alive()) el.innerHTML = A.fail('people', e); return; }
    if (!r.alive()) return;
    draw();
  };
  const filter = () => {
    el.querySelectorAll('[data-q]').forEach(x => { x.hidden = !!q && !x.dataset.q.includes(q); });
    const none = el.querySelector('#sy-none'); if (none) none.hidden = !q || !!el.querySelector('#sy-people tbody tr[data-q]:not([hidden])');
  };
  const draw = () => {
    const me = A.me, owner = me.role === 'owner';
    const all = [{ ...d.owner, role: 'owner' }, ...d.users];
    const inv = d.invites || [], exp = d.expired || [];
    const shared = id => Object.entries(d.shares || {}).filter(([, m]) => m[id]).map(([a, m]) => [a, m[id]]);
    // a person with no saved role has their own rights: Custom, the same word Edit Access uses
    const roleOf = u => u.role === 'owner' ? 'Main admin' : u.role === 'admin' ? 'Admin' : d.roles[u.roleId]?.name || 'Custom';
    const capsOf = u => (u.roleId && d.roles[u.roleId] ? d.roles[u.roleId].caps : u.caps) || [];
    const allowed = u => {
      if (u.role === 'owner') return 'Everything';
      if (u.role === 'admin') return 'Make agents, people, keys and settings';
      const ag = shared(u.id).map(([a]) => A.agentName(a)), caps = capsOf(u);
      const bits = [ag.length ? 'Chat with ' + listWords(ag) : 'No agents shared yet', ...caps.slice(0, 2).map(c => lowFirst(d.caps[c] || c))];
      return bits.join(', ');
    };
    const limitOf = u => { const l = (u.roleId && d.roles[u.roleId] ? d.roles[u.roleId].limit : u.limit); return l?.tokens ? big(l.tokens) + ' tokens' : 'None'; };
    const roleTag = u => u.disabled ? tag('Suspended', 'neg') : tag(roleOf(u), u.role === 'owner' ? 'blue' : 'grey');
    const waiting = inv.map(i => i.name || 'someone').filter(Boolean);
    const title = `${words(all.length)} ${all.length === 1 ? 'person uses' : 'people use'} aqeelOS${inv.length ? `, and ${listWords(waiting.slice(0, 2))}${waiting.length > 2 ? ' and others' : ''} ${inv.length === 1 ? 'has' : 'have'} not joined yet` : ''}.`;

    const ppl = `<div class="tbl-wrap"><table class="tbl" id="sy-people"><thead><tr><th>Person</th><th>Role</th><th class="mid">Allowed to</th><th class="end">Daily limit</th><th></th></tr></thead><tbody>${all.map(u => {
      const can = u.role !== 'owner' && (owner || u.role !== 'admin');
      return `<tr data-q="${esc(lower(u.name + ' ' + u.username + ' ' + (u.email || '')))}"${can ? ` data-open="${esc(u.id)}" tabindex="0"` : ''}>
        <td><span class="who">${face(u.name)}<span class="two"><span>${esc(u.name)}</span>${u.email ? `<small>${esc(u.email)}</small>` : ''}</span></span></td>
        <td>${roleTag(u)}</td><td class="mid wrap sy-dim">${esc(allowed(u))}</td><td class="end num">${esc(limitOf(u))}</td>
        <td class="end">${can ? `<span class="sy-acts">${icbtn('more', 'More for ' + u.name, { attrs: `data-menu="${esc(u.id)}"` })}${A.phone() ? `<span class="sy-chev" aria-hidden="true">${icon('right')}</span>` : ''}</span>` : ''}</td></tr>`;
    }).join('')}</tbody></table></div><p class="sy-empty-line" id="sy-none" hidden>Nobody matches the search.</p>`;

    const roleRows = [{ main: 'Admin.', sub: `Everything but ${A.me.role === 'owner' ? 'your' : esc((d.owner?.name || 'the main') + '’s')} own account and billing.`, right: '<span class="sy-acts sy-role-r"><span class="sy-dim sy-r">May own any agent</span></span>' },
      ...Object.entries(d.roles || {}).map(([id, ro]) => ({ main: esc(ro.name) + '.', sub: esc(roleSummary(ro, d.caps)), right: `<span class="sy-acts sy-role-r"><span class="sy-dim sy-r">May own ${ro.maxAgents ? words(ro.maxAgents).toLowerCase() + (ro.maxAgents === 1 ? ' agent' : ' agents') : 'no agent'}</span>${btn('Edit', { attrs: `data-role="${esc(id)}"` })}</span>` }))];

    const invRows = [...inv.map(i => ({ lead: face(i.name || '?'), a: `data-q="${esc(lower((i.name || '') + ' ' + (i.email || '')))}"`, main: esc([i.name || 'Anyone with the link', i.email].filter(Boolean).join(', ')),
      sub: `Invited${i.by ? ' by ' + esc(i.by === 'owner' ? d.owner.name : (d.users.find(u => u.id === i.by)?.name || 'an admin')) : ''} as ${i.role === 'admin' ? 'an admin' : 'a ' + lower(d.roles[i.roleId]?.name || 'member')}. The link works for ${days(i.expires) === 1 ? 'one more day' : words(days(i.expires)).toLowerCase() + ' more days'}.`,
      right: `<span class="sy-acts">${btn('Copy Link', { attrs: `data-copy="${esc(i.code)}"` })}${icbtn('trash', 'Cancel the invite', { attrs: `data-uninvite="${esc(i.code)}"`, cls: 'sy-ic44' })}</span>` })),
      ...exp.map(i => ({ lead: face(i.name || '?'), main: esc(i.name || 'Anyone with the link'), sub: `The link expired on ${dmy(i.expired)}. Renew it to send the same link again.`, right: `${btn('Renew', { attrs: `data-renew="${esc(i.code)}"` })}` }))];

    el.innerHTML = head(title, 'Admins see this page. Each person has a role, what they are allowed to do, which models they may use and a daily limit. Agents are shared per person: can chat, can edit, or owner.')
      + find()
      + `<div class="sy-split"><div class="stack">`
      + box('People.', ppl, { flush: true, foot: '<span>Models and agents per person are in Edit Access. Open a person to change them.</span>' })
      + box('Roles.', rows(roleRows), { flush: true, right: btn('New Role', { attrs: 'data-role="new"' }) })
      + (invRows.length ? box('Waiting to join.', rows(invRows), { flush: true }) : box('Waiting to join.', `<p class="sy-empty-line">Nobody is waiting. Invite someone to give them a link that works once, for 7 days.</p>`))
      + `</div><div class="stack">`
      + box('How sharing works.', `<div class="sy-kv">${[['Can chat.', 'Talks to the agent. Sees only their own chats.'], ['Can edit.', 'Also changes its instructions, skills and schedules.'], ['Full control.', 'Also shares it with others and deletes it.']].map(([k, v]) => `<div><span>${k}</span><span>${v}</span></div>`).join('')}</div>`)
      + (all.some(u => u.disabled) ? box('Suspended.', rows(all.filter(u => u.disabled).map(u => ({ lead: face(u.name), main: esc(u.name), sub: 'Cannot sign in. Their chats and agents are kept.', right: tag('Suspended', 'neg') }))), { flush: true }) : '')
      + `</div></div>`;
    A.crumb(); filter();
  };

  el.addEventListener('click', async e => {
    const t = e.target;
    const m = t.closest('[data-menu]'); if (m) { e.stopPropagation(); return personMenu(A, d, m, load); }
    const o = t.closest('tr[data-open]'); if (o) return editAccess(A, d, o.dataset.open, load);
    const c = t.closest('[data-copy]'); if (c) return copy(A, link(c.dataset.copy), 'Invite link copied. Send it to them.');
    const u = t.closest('[data-uninvite]'); if (u) {
      if (!await A.confirm({ title: 'Cancel this invite?', body: 'The link stops working at once. You can invite them again later.', yes: 'Cancel Invite', no: 'Keep' })) return;
      if (await A.act(u, () => A.ui('/people/invite/' + encodeURIComponent(u.dataset.uninvite), { method: 'DELETE' }), 'The invite is cancelled.') !== undefined) load(); return;
    }
    const rn = t.closest('[data-renew]'); if (rn) { if (await A.act(rn, () => A.ui('/people/invite/' + encodeURIComponent(rn.dataset.renew) + '/renew', { method: 'POST' })) !== undefined) { await copy(A, link(rn.dataset.renew), 'Renewed for 7 days. The link is copied.'); load(); } return; }
    const ro = t.closest('[data-role]'); if (ro) return roleDrawer(A, d, ro.dataset.role === 'new' ? null : ro.dataset.role, load);
  });
  el.addEventListener('keydown', e => { const o = e.target.closest('tr[data-open]'); if (o && e.key === 'Enter') editAccess(A, d, o.dataset.open, load); });
  await load();
}

function roleSummary(ro, caps) {
  const c = (ro.caps || []).map(k => lowFirst(caps?.[k] || k));
  return c.length ? sentenceList(c) : 'Chats with the agents shared with them.';
}
const sentenceList = l => { const s = listWords(l.slice(0, 3)); return s.charAt(0).toUpperCase() + s.slice(1) + (l.length > 3 ? ', and more.' : '.'); };

// ---------- the person menu
function personMenu(A, d, b, again) {
  const u = d.users.find(x => x.id === b.dataset.menu); if (!u) return;
  const id = encodeURIComponent(u.id), owner = A.me.role === 'owner';
  const go = async (path, body, msg) => { if (await A.act(null, () => A.ui('/people/' + id + '/' + path, { method: 'POST', body }), msg) !== undefined) again(); };
  A.popover(b, [
    ...(owner ? [{ label: u.role === 'admin' ? 'Make Member' : 'Make Admin', icon: 'users', run: async () => { if (await A.confirm({ title: u.role === 'admin' ? `Make ${u.name} a member?` : `Make ${u.name} an admin?`, body: u.role === 'admin' ? 'They keep the agents shared with them and lose every admin page.' : 'They can then change agents, people, keys and settings.', yes: u.role === 'admin' ? 'Make Member' : 'Make Admin', no: 'Keep', danger: false }) && await A.act(null, () => A.ui('/people/' + id, { method: 'PATCH', body: { role: u.role === 'admin' ? 'member' : 'admin' } }), 'Saved.') !== undefined) again(); } }] : []),
    { label: 'Edit Access', icon: 'settings', run: () => editAccess(A, d, u.id, again) },
    { label: 'Share an Agent', icon: 'forward', run: () => shareAgent(A, d, u, again) },
    '-',
    { label: 'Set a New Password', icon: 'key', run: async () => {
      const v = await A.form({ title: `New password for ${u.name}`, sub: 'They are signed out everywhere. Tell them the new password yourself; they can change it in their profile.', fields: [{ name: 'password', label: 'New password', type: 'password', required: true, hint: 'At least 8 characters.' }, ...(u.twoStep ? [{ name: 'two', label: 'Two-step sign-in', type: 'select', value: 'off', options: [['off', 'Turn it off too'], ['keep', 'Keep it on']] }] : [])], yes: 'Set Password' });
      if (!v) return; if (v.password.length < 8) return A.toast('Use at least 8 characters.', 'neg');
      go('password', { password: v.password, twoStepOff: v.two === 'off' }, `New password set for ${u.name}.`);
    } },
    { label: u.email ? 'Change Sign-in Email' : 'Add Sign-in Email', icon: 'mail', run: async () => { const v = await A.form({ title: `${u.name}’s sign-in email`, fields: [{ name: 'email', label: 'Email', type: 'email', value: u.email || '', required: true }], yes: 'Save' }); if (v?.email?.trim()) go('email', { email: v.email.trim() }, `${u.name} signs in with ${v.email.trim().toLowerCase()}.`); } },
    { label: 'Sign Out Everywhere', icon: 'logout', run: async () => { if (await A.confirm({ title: `Sign ${u.name} out everywhere?`, body: 'Every browser and phone signed in as them is signed out. They can sign in again with their password.', yes: 'Sign Out', no: 'Keep', danger: false })) go('signout', {}, `${u.name} is signed out everywhere.`); } },
    ...(u.twoStep ? [{ label: 'Turn Off Two-step', icon: 'lock', run: async () => { if (await A.confirm({ title: `Turn off two-step for ${u.name}?`, body: 'They sign in with their password only, until they turn it on again. Use it when they lost access to their email.', yes: 'Turn Off', no: 'Keep', danger: false })) go('two-step-off', {}, `Two-step is off for ${u.name}.`); } }] : []),
    '-',
    u.disabled ? { label: 'Let Them Sign In Again', icon: 'check', run: () => go('suspend', { on: false }, `${u.name} can sign in again.`) }
      : { label: 'Suspend', icon: 'pause', run: async () => { if (await A.confirm({ title: `Suspend ${u.name}?`, body: 'They are signed out and cannot sign in until you let them again. Their chats and agents are kept.', yes: 'Suspend', no: 'Keep' })) go('suspend', { on: true }, `${u.name} is suspended.`); } },
    { label: 'Remove or Take Over', icon: 'trash', danger: true, run: () => remove(A, u, again) },
  ]);
}

async function remove(A, u, again) {
  if (!await A.confirm({ title: `Remove ${u.name}?`, body: 'They can no longer sign in. Their chats stay on the AI box.', yes: 'Remove', no: 'Keep' })) return;
  try { await A.ui('/people/' + encodeURIComponent(u.id), { method: 'DELETE' }); A.toast(`${u.name} is removed.`); again(); }
  catch (e) {
    if (e.status !== 409 || e.body?.code !== 'owns-agents' || A.me.role !== 'owner') return A.toast(e.message, 'neg');
    const n = listWords((e.body.agents || []).map(a => A.agentName(a)));
    if (!await A.confirm({ title: `Take over ${n}?`, body: `${u.name} owns ${n}, private to them. Removing them makes you the owner.`, yes: 'Take Over and Remove', no: 'Keep' })) return;
    if (await A.act(null, () => A.ui('/people/' + encodeURIComponent(u.id) + '?agents=take', { method: 'DELETE' }), `${u.name} is removed. You now own ${n}.`) !== undefined) again();
  }
}

async function shareAgent(A, d, u, again) {
  const taken = new Set(Object.entries(d.shares || {}).filter(([, m]) => m[u.id]).map(([a]) => a));
  const free = A.agents.filter(a => !taken.has(a));
  if (!free.length) return A.toast(`Every agent is already shared with ${u.name}.`);
  const v = await A.form({ title: `Share an agent with ${u.name}`, sub: 'They see it in their chats at once. You can change or take it back in Edit Access.', fields: [
    { name: 'agent', label: 'Agent', type: 'select', value: free[0], options: free.map(a => [a, A.agentName(a)]) },
    { name: 'level', label: 'They can', type: 'select', value: 'chat', options: [['chat', 'Chat with it'], ['edit', 'Chat and edit it']] }], yes: 'Share' });
  if (v && await A.act(null, () => A.ui('/people/share', { method: 'PUT', body: { agent: v.agent, user: u.id, level: v.level } }), `${A.agentName(v.agent)} is shared with ${u.name}.`) !== undefined) again();
}

// ---------- Edit access: role, agents, allowed to, models, daily limit
async function editAccess(A, d, id, again) {
  const u = d.users.find(x => x.id === id); if (!u) return;
  const owner = A.me.role === 'owner';
  let role = u.role === 'admin' ? 'admin' : (u.roleId && d.roles[u.roleId] ? u.roleId : 'custom');
  const levels = Object.fromEntries(A.agents.map(a => [a, d.shares?.[a]?.[u.id] || '']));
  let caps = new Set(u.caps || []), models = u.models ? [...u.models] : null;
  let opts = [];
  const roles = [...(owner ? [['admin', 'Admin']] : []), ...Object.entries(d.roles).map(([k, ro]) => [k, ro.name]), ['custom', 'Custom']];
  const body = () => {
    const fixed = role !== 'custom' && role !== 'admin' ? d.roles[role] : null, cs = fixed ? new Set(fixed.caps) : caps;
    const lim = (fixed ? fixed.limit : u.limit)?.tokens || '';
    const ms = fixed ? fixed.models : models;
    return `<div class="form">
      <div class="field"><span>Role</span><div class="seg sy-seg" role="tablist" data-seg="role">${roles.map(([k, l]) => `<button type="button" role="tab" data-v="${esc(k)}" aria-selected="${k === role}">${esc(l)}</button>`).join('')}</div>
        ${fixed ? `<small class="card-note">The ${esc(fixed.name)} role sets what they may do, their models and their limit. Pick Custom to set them for ${esc(u.name)} alone.</small>` : role === 'admin' ? '<small class="card-note">Admins may do everything but change the owner. They see every agent.</small>' : ''}</div>
      ${role === 'admin' ? '' : `<div class="field"><span>Agents</span><div class="sy-agents">${A.agents.map(a => `<div class="sy-agent">${A.av(a, 24)}<span>${esc(A.agentName(a))}</span>${pick('lvl:' + a, levels[a] ? LEVEL[levels[a]] : 'No access')}</div>`).join('')}</div></div>
      <div class="field"><span>Allowed to</span><div class="sy-caps">${Object.entries(d.caps).map(([k, l]) => `<label class="sy-cap"><span>${esc(l)}</span>${toggle(cs.has(k), `data-cap="${esc(k)}"${fixed ? ' disabled' : ''}`, l)}</label>`).join('')}</div></div>
      <div class="field"><span>Models</span>${pick('models', ms && ms.length ? ms.map(modelName).join(', ') : 'Every model', { disabled: !!fixed })}</div>
      <label class="field"><span>Daily limit in tokens</span><input class="input" id="sy-limit" inputmode="numeric" placeholder="No limit" value="${esc(String(lim))}"${fixed ? ' disabled' : ''}><small class="card-note">Chats stop for the day at the limit. Schedules keep running.</small></label>`}
    </div>`;
  };
  const dr = A.drawer({ title: `Edit access for ${esc(u.name)}.`, sub: esc(u.email || u.username || ''), body: body(), foot: `<span class="grow"></span>${btn('Cancel', { attrs: 'data-close' })}${btn('Save', { kind: 'dark', attrs: 'id="sy-save"' })}` });
  const redraw = () => { dr.querySelector('.drawer-body').innerHTML = body(); };
  A.h('/model/options').then(o => { opts = (o?.providers || []).filter(p => p.authenticated !== false).flatMap(p => (p.models || []).map(m => ({ ...(typeof m === 'string' ? { id: m } : m), prov: p.slug || p.name }))); }).catch(() => {});
  dr.querySelector('.drawer-body').onclick = e => {
    const s = e.target.closest('[data-seg="role"] [data-v]'); if (s) { role = s.dataset.v; redraw(); return; }
    const sw = e.target.closest('.sw[data-cap]'); if (sw && !sw.disabled) { const k = sw.dataset.cap; caps.has(k) ? caps.delete(k) : caps.add(k); sw.setAttribute('aria-checked', caps.has(k)); }
  };
  wireMenus(A, dr.querySelector('.drawer-body'), (name, b) => {
    if (name.startsWith('lvl:')) { const a = name.slice(4); return [['', 'No access'], ['chat', 'Can chat'], ['edit', 'Can edit']].map(([v, l]) => ({ label: l, on: levels[a] === v, run: () => { levels[a] = v; b.querySelector('span').textContent = l; } })); }
    if (name === 'models') {
      if (!opts.length) return [{ label: 'No model list came from the engine.', disabled: true }];
      return [{ label: 'Every model', on: !models, run: () => { models = null; redraw(); } }, '-', ...opts.map(m => ({ label: m.label || modelName(m.id), av: brandLogo([m.id, m.prov], 16, false), on: !!models && models.includes(m.id), run: () => { models = models || []; models = models.includes(m.id) ? models.filter(x => x !== m.id) : [...models, m.id]; if (!models.length) models = null; redraw(); } }))];
    }
  });
  dr.querySelector('#sy-save').onclick = async e => {
    const b = e.currentTarget, lim = dr.querySelector('#sy-limit')?.value.trim();
    if (lim && !(+lim > 0)) return A.toast('The daily limit is a number of tokens, or empty for no limit.', 'neg');
    const res = await A.act(b, async () => {
      const patch = role === 'admin' ? { role: 'admin' } : { ...(owner && u.role === 'admin' ? { role: 'member' } : {}), roleId: role === 'custom' ? null : role, ...(role === 'custom' ? { caps: [...caps], models, limit: lim ? { tokens: +lim } : null } : {}) };
      await A.ui('/people/' + encodeURIComponent(u.id), { method: 'PATCH', body: patch });
      if (role !== 'admin') for (const a of A.agents) if ((d.shares?.[a]?.[u.id] || '') !== levels[a]) await A.ui('/people/share', { method: 'PUT', body: { agent: a, user: u.id, level: levels[a] } });
      return true;
    }, `Access for ${u.name} is saved.`);
    if (res) { A.closeDrawer(); again(); }
  };
}
const modelName = m => String(m || '').replace(/^claude-/, '').replace(/^(\w)/, c => c.toUpperCase()).replace(/-(\d+)-(\d+)$/, ' $1.$2').replace(/-/g, ' ');

// ---------- a role: name, what it may do, how many agents its people may own, their daily limit
function roleDrawer(A, d, id, again) {
  const ro = id ? d.roles[id] : { name: '', caps: [], maxAgents: 0, limit: null };
  const caps = new Set(ro.caps || []);
  const dr = A.drawer({ title: id ? `The ${esc(ro.name)} role.` : 'A new role.', sub: 'Everyone with this role gets the same rights. Change it here and it changes for all of them.',
    body: `<div class="form"><label class="field"><span>Name</span><input class="input" id="sy-rn" value="${esc(ro.name)}" placeholder="Ads team" maxlength="40"></label>
      <div class="field"><span>Allowed to</span><div class="sy-caps">${Object.entries(d.caps).map(([k, l]) => `<label class="sy-cap"><span>${esc(l)}</span>${toggle(caps.has(k), `data-cap="${esc(k)}"`, l)}</label>`).join('')}</div></div>
      <label class="field"><span>Agents each person may own</span><input class="input" id="sy-rm" inputmode="numeric" value="${esc(String(ro.maxAgents ?? 0))}"></label>
      <label class="field"><span>Daily limit in tokens</span><input class="input" id="sy-rl" inputmode="numeric" placeholder="No limit" value="${esc(String(ro.limit?.tokens || ''))}"></label></div>`,
    foot: `${id ? btn('Delete Role', { kind: 'danger-ghost', attrs: 'id="sy-rdel"' }) : ''}<span class="grow"></span>${btn('Cancel', { attrs: 'data-close' })}${btn(id ? 'Save' : 'Create Role', { kind: 'dark', attrs: 'id="sy-rsave"' })}` });
  dr.querySelector('.drawer-body').onclick = e => { const sw = e.target.closest('.sw[data-cap]'); if (sw) { const k = sw.dataset.cap; caps.has(k) ? caps.delete(k) : caps.add(k); sw.setAttribute('aria-checked', caps.has(k)); } };
  dr.querySelector('#sy-rsave').onclick = async e => {
    const name = dr.querySelector('#sy-rn').value.trim(), mx = +dr.querySelector('#sy-rm').value || 0, lim = dr.querySelector('#sy-rl').value.trim();
    if (!name) return A.toast('Give the role a name.', 'neg');
    const body = { name, caps: [...caps], maxAgents: mx, limit: lim && +lim > 0 ? { tokens: +lim } : null };
    if (await A.act(e.currentTarget, () => A.ui('/roles' + (id ? '/' + encodeURIComponent(id) : ''), { method: id ? 'PUT' : 'POST', body }), id ? 'The role is saved.' : 'The role is made.') !== undefined) { A.closeDrawer(); again(); }
  };
  dr.querySelector('#sy-rdel')?.addEventListener('click', async e => {
    if (!await A.confirm({ title: `Delete the ${ro.name} role?`, body: 'Only a role nobody has can go. Move its people to another role first.', yes: 'Delete Role', no: 'Keep' })) return;
    if (await A.act(e.currentTarget, () => A.ui('/roles/' + encodeURIComponent(id), { method: 'DELETE' }), 'The role is deleted.') !== undefined) { A.closeDrawer(); again(); }
  });
}

// ---------- invite: name, email, role, agents; the link works once, for 7 days
function invite(A, d, again) {
  if (!d) return;
  const owner = A.me.role === 'owner', picked = {};
  const roles = [...Object.entries(d.roles).map(([k, ro]) => [k, ro.name]), ...(owner ? [['admin', 'Admin']] : [])];
  let role = roles[0][0];
  const agents = () => role === 'admin' ? '<small class="card-note">Admins see every agent.</small>' : `<div class="sy-agents">${A.agents.map(a => `<div class="sy-agent">${A.av(a, 24)}<span>${esc(A.agentName(a))}</span>${pick('lvl:' + a, picked[a] ? LEVEL[picked[a]] : 'No access')}</div>`).join('')}</div>`;
  const dr = A.drawer({ title: 'Invite someone.', sub: 'They get a link that works once, for 7 days. They choose their own password.',
    body: `<div class="form"><label class="field"><span>Their name</span><input class="input" id="iv-n" placeholder="Sari" maxlength="60"></label>
      <label class="field"><span>Their email</span><input class="input" id="iv-e" type="email" placeholder="sari@example.com"><small class="card-note">We email them the link. You get it to copy as well.</small></label>
      <div class="field"><span>Role</span>${pick('role', roles[0][1])}</div>
      <div class="field"><span>Agents they can use</span><div id="iv-ag">${agents()}</div></div></div>`,
    foot: `<span class="grow"></span>${btn('Cancel', { attrs: 'data-close' })}${btn('Make the Link', { kind: 'dark', attrs: 'id="iv-go"' })}` });
  wireMenus(A, dr.querySelector('.drawer-body'), (name, b) => {
    if (name === 'role') return roles.map(([k, l]) => ({ label: l, on: k === role, run: () => { role = k; b.querySelector('span').textContent = l; dr.querySelector('#iv-ag').innerHTML = agents(); } }));
    if (name.startsWith('lvl:')) { const a = name.slice(4); return [['', 'No access'], ['chat', 'Can chat'], ['edit', 'Can edit']].map(([v, l]) => ({ label: l, on: (picked[a] || '') === v, run: () => { if (v) picked[a] = v; else delete picked[a]; b.querySelector('span').textContent = l; } })); }
  });
  dr.querySelector('#iv-go').onclick = async e => {
    const name = dr.querySelector('#iv-n').value.trim(), to = dr.querySelector('#iv-e').value.trim();
    const res = await A.act(e.currentTarget, () => A.ui('/people/invite', { method: 'POST', body: { name, role: role === 'admin' ? 'admin' : 'member', roleId: role === 'admin' ? null : role, caps: [], agents: role === 'admin' ? {} : picked, noLead: true, email: to } }));
    if (!res) return;
    if (to) { try { await A.ui('/people/invite/' + res.code + '/email', { method: 'POST', body: { to, link: link(res.code) } }); A.toast(`The invite is emailed to ${to}.`); } catch (x) { A.toast(`The email did not go out: ${x.message} Copy the link instead.`, 'neg'); } }
    dr.querySelector('.drawer-body').innerHTML = `<div class="form"><p class="sy-dim">The link works once, for 7 days. Send it to ${esc(name || 'them')} yourself if the email does not arrive.</p><div class="sy-secret"><code>${esc(link(res.code))}</code>${btn('Copy', { icon: 'copy', attrs: 'id="iv-copy"' })}</div></div>`;
    dr.querySelector('.drawer-foot').innerHTML = `<span class="grow"></span>${btn('Done', { kind: 'dark', attrs: 'data-close' })}`;
    dr.querySelector('#iv-copy').onclick = () => copy(A, link(res.code), 'Invite link copied.');
    again();
  };
}
