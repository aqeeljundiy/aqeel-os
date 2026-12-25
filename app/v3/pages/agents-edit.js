// One agent (boards "Apps9 aqeelOS Agents Edit ...", 21 Dec 2026): the header with its picture, status and owner, and
// six tabs at #/agents/profiles/<id>/<tab>: Identity, Personality, History, Abilities, Sharing and Access.
// Data (old front end agent-edit.js, optins-page.js, agent-controls.js, people.js):
//   Identity     /ui/identities/<n>, /ui/avatar/<n>, /hapi/profiles/<n>/description, describe-auto, setup-command
//   Personality  /hapi/profiles/<n>/soul (never written back when it could not be read), /ui/instructions/<n>/save
//   History      /ui/agent-versions/<n> (undo), /ui/instructions/<n> (approvals, disagreements, versions, restore)
//   Abilities    /ui/optins (admins change them)
//   Sharing      /ui/agents (owner, shared, private), /ui/people/list, /ui/agents/<n>/share|owner|private
//   Access       /ui/agent-access, /ui/agent-trust, /ui/agent-locks, /ui/agent-safe
import { icon } from '../icons.js';
import { esc, plural, ago as ago0, dm, whenLong, sentence, alone } from '../fmt.js';
const ago = v => ago0(v).replace(/^1 days ago$/, '1 day ago');   // fmt.ago says "1 days ago"
import { tag, btn, icbtn, card, empty, sk, skLines, toggle, kv, note, avatar, saveBar } from '../ui.js';
import { Count, arr } from './lib.js';
import { agentState } from './box-lib.js';
import { statusOf, agentHome, byteLen, pickPhoto, pickPicture } from './agents-lib.js';
import { brandName } from '../cues.js';
import { pic, toolPic, topicPic } from '../pictures.js';
import { friendly } from './abilities-kit.js';
import { agentNeed, runAgain } from './needs.js';
import { setupWords } from './agents.js';
import { problemCard, everything, readErrors, startReason } from './agents-all.js';

const TABS = [['identity', 'Identity'], ['personality', 'Personality'], ['history', 'History'], ['abilities', 'Abilities'], ['sharing', 'Sharing'], ['access', 'Access']];
const BUDGET = 24 * 1024;   // the instructions budget the boards show: more costs more on every message and is followed less well
const enc = encodeURIComponent;
const intro = (name, title) => `You are ${name}${title ? ', ' + title : ''}, the AI agent inside aqeelOS. Always call yourself ${name}. Never claim to be another assistant or say another company made you; if someone asks what model powers you, name the model you are running on.`;
function withIntro(soul, name, title) {
  const s = String(soul || ''), i = intro(name, title);
  if (/^You are [^\n]*?(Nous Research|aqeelOS)[^\n]*?\./.test(s)) return s.replace(/^You are [^\n]*?(?:built by Nous Research\.|Claude\.|aqeelOS\.)(?: Always call yourself[^.]*\.)?(?: Never (?:say|claim)[^.]*\.)?(?:[^.]*(?:run on Claude|running on)\.)?/, i);
  return i + (s ? ' ' + s : '');
}

export async function render(A, r, el, id) {
  const tab = TABS.some(t => t[0] === r.arg[1]) ? r.arg[1] : 'identity';
  const name = A.agentName(id);
  A.crumb(name);
  if (!A.agents.includes(id)) {
    el.innerHTML = `<section class="card">${empty(esc(`There is no agent called ${id}`), 'It may have been deleted, or you cannot open it', 'users', null, `<div class="empty-act">${btn('All Agents', { href: A.href('agents', 'profiles') })}</div>`)}</section>`;
    return;
  }
  // the bar: Chat is the main action; on a phone one ⋯ holds Chat and the rest (21 Dec: one action in the phone bar)
  const bb = A.bar((A.phone() ? '' : btn('Chat With ' + esc(name), { icon: 'chat', href: A.href('chat', id), attrs: 'data-main' })) + icbtn('more', 'More for ' + name, { ring: !A.phone(), attrs: 'id="ag-more" aria-haspopup="menu"' }));
  el.innerHTML = `<div class="ag-prof">${sk(48, 48)}<div class="sk-lines" style="flex:1">${sk(30, 20)}${sk(60)}</div></div><nav class="ag-tabs">${TABS.map(([, l]) => `<span>${l}</span>`).join('')}</nav><div class="ag-tab">${card(null, skLines(5))}</div>`;
  const [profs, accAll, health, setup, eng] = await Promise.all([A.h('/profiles').catch(() => null), A.ui('/agents', { q: { names: id } }).catch(() => ({})),
    A.isAdmin() ? A.ui('/health/agents').catch(() => null) : null, A.isAdmin() ? A.ui('/agent-setup').catch(() => null) : null, A.h('/status', id, { fresh: true }).catch(() => undefined)]);
  if (!r.alive()) return;
  const p = arr(profs, 'profiles').find(x => x.name === id) || A.profiles?.find(x => x.name === id) || { name: id };
  const c = { A, r, id, p, acc: accAll?.[id] || {}, admin: A.isAdmin(), get name() { return A.agentName(id); } };
  c.owner = c.admin || c.acc.access === 'owner' || A.level(id) === 'owner';
  // why it needs you, in the words and with the repair the Agents page uses (needs.js, 23 Dec 2026); one that could not start
  // also says the reason its own log gives
  const hRow = arr(health, 'agents').find(x => x.agent === id), sRow = setup?.agents?.[id];
  c.need = agentNeed(A, id, { eng: eng || null, health: hRow, setup: sRow, setupSay: setupWords(sRow?.failed).replace(/ Press Finish Setup to try again\.$/, '') });
  if (tab === 'identity' && c.need?.tag === 'Could not start' && A.can('system/logs')) c.errors = await readErrors(A, id).catch(() => null);
  if (!r.alive()) return;

  const headHtml = () => {
    const st = c.need ? [c.need.tag, c.need.tone] : statusOf(p, c.acc, hRow, sRow, eng ? agentState(eng) : null), sh = (c.acc.shared || []).length, ttl = A.agentTitle(id);
    const line = ttl || '';
    const mine = !c.acc.owner || c.acc.owner.id === A.me.id || c.acc.owner.name === A.me.name;
    const who = `${mine ? 'Yours' : `Belongs to ${c.acc.owner.name}`}${sh ? `, shared with ${plural(sh, 'person', 'people')}` : ''}.`;
    return `<div class="ag-prof"><span class="ag-prof-av">${A.av(id, 48)}</span><div class="ag-prof-t"><div class="ag-prof-n"><h2>${esc(c.name)}</h2>${id === 'default' ? tag('Main agent', 'blue') : ''}${tag(st[0], st[1])}</div><p>${esc(alone((line ? sentence(line) + ' ' : '') + sentence(who)))}</p></div></div>`;
  };
  c.redrawHead = () => { el.querySelector('.ag-prof').outerHTML = headHtml(); A.crumb(c.name); const cb = bb.querySelector('.btn span'); if (cb) cb.textContent = 'Chat With ' + c.name; };
  // the problem and its repair stand on Identity, the tab that opens first; every tab shows the state in its tag
  const trouble = tab === 'identity' ? problemCard(A, id, c.need, { job: hRow?.problems?.[0]?.job, reason: startReason(c.errors), canStart: c.owner && (c.admin || id !== 'default') }) : '';
  el.innerHTML = headHtml() + trouble + `<nav class="ag-tabs" aria-label="${esc(name)}">${TABS.map(([t, l]) => `<a href="${A.href('agents', 'profiles', id, t === 'identity' ? '' : t)}"${t === tab ? ' aria-current="page"' : ''}>${l}</a>`).join('')}</nav><div class="ag-tab" id="ag-tab"></div>`;
  const box = el.querySelector('#ag-tab');
  // on a phone the tab row scrolls: bring the open tab into view so it is never cut at the edge
  { const nav = el.querySelector('.ag-tabs'), on = nav.querySelector('[aria-current]'); if (on && nav.scrollWidth > nav.clientWidth) nav.scrollLeft = Math.max(0, on.offsetLeft - nav.offsetLeft - (nav.clientWidth - on.offsetWidth) / 2);
    // a tab fades only on the side where more tabs wait
    const cut = () => { nav.classList.toggle('more-l', nav.scrollLeft > 4); nav.classList.toggle('more-r', nav.scrollLeft + nav.clientWidth < nav.scrollWidth - 4); }; cut(); nav.addEventListener('scroll', cut, { passive: true }); }
  el.onclick = async e => {
    const job = e.target.closest('[data-act="nd-run"]'); if (job) return runAgain(A, job);
    const fin = e.target.closest('[data-act="nd-finish"]'); if (fin) { if (await A.act(fin, () => A.ui('/accounts/setup-agent', { body: { name: id } }), 'Setup finished') !== undefined && r.alive()) A.go(location.hash); return; }
    const go = e.target.closest('[data-act="nd-restart"]'); if (!go) return;
    // the main agent runs the engine, so starting it stops every agent for a moment: that one asks first (as Agents running does)
    if (id === 'default' && !await A.confirm({ title: `Restart ${c.name}?`, body: `${c.name} is the main agent and runs the engine, so every agent stops for 1 to 3 minutes and reconnects. Replies in progress finish first.`, yes: 'Restart All', danger: false })) return;
    if (await A.act(go, () => A.ui('/agent/restart', { body: { agent: id } }), `${c.name} is starting. It answers in about a minute.`) !== undefined) setTimeout(() => r.alive() && A.go(location.hash), 5000);
  };
  bb.querySelector('#ag-more').onclick = e => A.popover(e.currentTarget, [
    { label: 'Chat with it', icon: 'chat', href: A.href('chat', id) },
    ...(c.admin ? [{ label: 'Use it on the command line', icon: 'terminal', run: () => A.act(null, () => A.h('/profiles/active', 'default', { body: { name: id } }), `The command line now uses ${c.name}`) }] : []),
    { label: 'Copy setup command', icon: 'copy', run: () => A.act(null, async () => { const j = await A.h(`/profiles/${enc(id)}/setup-command`, id); await navigator.clipboard.writeText(j.command); }, 'Setup command copied') },
    ...(id !== 'default' && c.owner ? ['-', { label: 'Delete', icon: 'trash', danger: true, run: async () => { if (await deleteAgent(A, id)) { A.agents = A.agents.filter(a => a !== id); A.go(A.href('agents', 'profiles')); } } }] : []),
  ], { cls: 'ag-menu' });
  return ({ identity, personality, history, abilities, sharing, access })[tab](c, box);
}

// the question before an agent is deleted, the same from its page and from the list: red, and off until its name is typed
export async function deleteAgent(A, id) {
  const name = A.agentName(id), ask = A.form({ title: `Delete ${name}?`, sub: `It goes to Recently deleted for 30 days, then for good. Type ${id} to confirm.`, fields: [{ name: 'n', label: 'Internal name', required: true, placeholder: id }], yes: 'Delete' });
  const box = [...document.querySelectorAll('form.dialog')].pop(), yes = box.querySelector('[type="submit"]'), inp = box.querySelector('[name="n"]');
  yes.className = 'btn btn-danger'; yes.disabled = true; inp.addEventListener('input', () => { yes.disabled = inp.value.trim() !== id; });
  const v = await ask; if (!v || v.n.trim() !== id) return false;
  return await A.act(null, () => A.h(`/profiles/${enc(id)}`, id, { method: 'DELETE' }), `${name} deleted. It stays in Recently deleted for 30 days.`) !== undefined;
}
const lock = text => note(esc(text), 'lock', 'grey');
// a sticky foot with "N changes not saved.", Discard and Save
const saveFoot = (msg, dirty) => `<div class="ag-save"><span class="ag-save-t">${esc(msg)}</span><span class="grow"></span><button class="btn btn-ghost" type="button" data-discard${dirty ? '' : ' disabled'}>Discard</button><button class="btn btn-dark" type="button" data-save${dirty ? '' : ' disabled'}>Save</button></div>`;

// ================================================================ Identity
async function identity(c, box) {
  const { A, id, p } = c, may = A.mayEdit(id);
  const x = () => A.ids[id] || {};
  const start = { name: c.name, title: A.agentTitle(id), desc: p.description || '' }, cur = { ...start };
  const keys = ['name', 'title', 'desc'], changed = () => keys.filter(k => cur[k].trim() !== start[k].trim()).length;
  const taken = () => { const n = cur.name.trim().toLowerCase(); return n && A.agents.some(a => a !== id && A.agentName(a).toLowerCase() === n) ? `${cur.name.trim()} is taken. Pick another name.` : !n ? 'Give it a name' : ''; };
  const fld = (n, l, v, o = '') => `<label class="field"><span>${l}</span><input class="input" name="${n}" value="${esc(v)}" autocomplete="off" ${o}${may ? '' : ' readonly'}><small class="field-msg"></small></label>`;
  // the form on the left and everything it has on the right; on a phone what it has comes first (board "Agents", 23 Dec 2026)
  const all = everything(A, id, c);
  box.classList.add('ag-split'); box.innerHTML = '<div class="ag-side-l"></div>' + all.html; all.fill(box);
  const left = box.querySelector('.ag-side-l'), form = document.createElement('div'); form.className = 'stack'; left.append(form);
  const bar = saveBar(left, { save: save, discard: () => { Object.assign(cur, start); draw(); } });
  function draw() {
    const xx = x();
    form.innerHTML = card(`Who ${esc(c.name)} is`, `<div class="form">
      <div class="ag-photo-row"><span class="ag-photo big">${A.av(id, 64)}</span><span class="two"><span>Picture</span>${may ? `<span class="ag-photo-acts">${btn(xx.avatar ? 'Pick a Picture' : 'Change Picture', { icon: 'image', cls: 'btn-sm', attrs: 'data-picture aria-haspopup="dialog"' })}${btn(xx.avatar ? 'Change Photo' : 'Upload Photo', { icon: 'upload', cls: 'btn-sm', attrs: 'data-photo' })}${xx.avatar ? btn('Remove Photo', { kind: 'ghost', cls: 'btn-sm', attrs: 'data-unphoto' }) : ''}</span>` : '<small>Only people who can edit it change the picture</small>'}</span></div>
      <div class="ag-pair">${fld('name', 'Name', cur.name, 'maxlength="60"')}${fld('title', 'Title', cur.title, 'maxlength="80" placeholder="Chief of staff"')}</div>
      <label class="field"><span>Description</span><textarea class="input" name="desc" rows="3"${may ? '' : ' readonly'} placeholder="What it is for, in 1 or 2 sentences">${esc(cur.desc)}</textarea>
        <span class="ag-desc-row">${p.description_auto && cur.desc === start.desc ? `<span class="ag-chip">${icon('sparkle')}<span>Written for you, check it</span></span>` : '<small class="field-msg">People see this on its card. The agent reads it too.</small>'}${may ? `<button class="btn btn-sm btn-soft ag-tint" type="button" data-auto>${icon('sparkle')}<span>Write It for Me</span></button>` : ''}</span></label>
      </div>`)
      + `<details class="card ag-fold"><summary>${icon('right', 'chev')}<span>Advanced</span></summary><div class="card-body">${kv([
        ['Internal name', `<span class="ag-code">${esc(id)}</span><small class="card-note">It never changes</small>`],
        ['Folder', `<span class="ag-code">${esc(agentHome(A, id))}</span>`],
        ['Setup command', `<span class="ag-code" id="ag-setup">${c.admin ? '<button class="lnk-btn" type="button" data-setup>Show it</button>' : 'Admins see it'}</span>`],
      ])}</div></details>`
      + (may ? '' : lock(`Only people with full control and people who can edit ${c.name} change who it is`));
  }
  draw();
  const refoot = () => {
    const n = changed(), t = taken(); bar.set(!!n, `${Count(n, 'change')} not saved`);
    // while there is something to save, Save is the dark button and the repair above is a plain one
    document.querySelectorAll('.nd-card .btn-dark, .nd-card .nd-was').forEach(b => { b.classList.toggle('btn-dark', !n); b.classList.toggle('nd-was', !!n); });
    const sv = left.querySelector('.savebar [data-save]'); if (sv) sv.disabled = !!t;
    const nf = box.querySelector('[name="name"]').closest('.field'); nf.classList.toggle('bad', !!t); nf.querySelector('.field-msg').textContent = t;
  };
  box.oninput = e => { const n = e.target.name; if (keys.includes(n)) { cur[n] = e.target.value; refoot(); } };
  const pic = async body => { await A.act(null, async () => { const j = await body(); A.ids = await A.ui('/identities').catch(() => A.ids); return j; }, 'Picture saved'); draw(); c.redrawHead(); };
  box.onclick = async e => {
    const t = e.target;
    if (t.closest('[data-photo]')) { const b = await pickPhoto(A); if (b) pic(() => A.ui('/avatar/' + enc(id), { method: 'PUT', body: b })); return; }
    if (t.closest('[data-unphoto]')) { if (await A.confirm({ title: 'Remove the photo?', body: `${c.name} shows its picture instead`, yes: 'Remove Photo' })) pic(() => A.ui('/avatar/' + enc(id), { method: 'DELETE' })); return; }
    if (t.closest('[data-picture]')) {
      const v = await pickPicture(A, { name: c.name, pic: x().pic, photo: !!x().avatar, id });
      if (v?.photo) { const b = await pickPhoto(A); if (b) pic(() => A.ui('/avatar/' + enc(id), { method: 'PUT', body: b })); }
      else if (v?.pic) pic(() => A.ui('/identities/' + enc(id), { method: 'PUT', body: { pic: v.pic } }));
      return;
    }
    const au = t.closest('[data-auto]');
    if (au) {
      const j = await A.act(au, () => A.h(`/profiles/${enc(id)}/describe-auto`, id, { body: { overwrite: true } }));
      if (j?.description) { start.desc = cur.desc = j.description; p.description = j.description; p.description_auto = true; draw(); A.toast('Description written. Check it.'); }
      return;
    }
    if (t.closest('[data-setup]')) { const j = await A.act(null, () => A.h(`/profiles/${enc(id)}/setup-command`, id)); if (j?.command) box.querySelector('#ag-setup').innerHTML = `${esc(j.command)} <button class="lnk-btn" type="button" data-copy="${esc(j.command)}">Copy</button>`; return; }
    const cp = t.closest('[data-copy]'); if (cp) { navigator.clipboard?.writeText(cp.dataset.copy); A.toast('Copied'); return; }
  };
  async function save() {
    const ok = await A.act(null, async () => {
      if (cur.name.trim() !== start.name.trim() || cur.title.trim() !== start.title.trim()) await A.ui('/identities/' + enc(id), { method: 'PUT', body: { name: cur.name.trim(), title: cur.title.trim() } });
      if (cur.desc.trim() !== start.desc.trim()) await A.h(`/profiles/${enc(id)}/description`, id, { method: 'PUT', body: { description: cur.desc.trim() } });
      A.ids = await A.ui('/identities').catch(() => A.ids); return true;
    }, 'Saved');
    if (ok) { if (cur.desc.trim() !== start.desc.trim()) { p.description = cur.desc.trim(); p.description_auto = false; } Object.keys(start).forEach(k => { start[k] = cur[k] = cur[k].trim(); }); draw(); c.redrawHead(); }
    return ok;
  }
}

// ================================================================ Personality
async function personality(c, box) {
  const { A, id } = c, may = A.mayEdit(id);
  box.innerHTML = card(null, skLines(8));
  const [s, h] = await Promise.all([A.h(`/profiles/${enc(id)}/soul`, id).catch(e => ({ _err: e })), A.ui(`/instructions/${enc(id)}`).catch(() => null)]);
  if (!c.r.alive()) return;
  if (s?._err) { box.innerHTML = `<section class="card">${empty(esc(`Could not read ${c.name}'s instructions`), esc(sentence(s._err.message || 'The AI box did not answer') + ' Nothing was changed.'), 'warn', 'cau', `<div class="empty-act"><button class="btn" type="button" data-retry>Try Again</button></div>`)}</section>`; return; }
  let saved = String(s.content || ''), cur = saved, lastAt = h?.versions?.[0]?.at;
  const kb = n => Math.round(n / 1024);
  const sizeHtml = () => { const n = byteLen(cur); return `<span class="ag-size"${n > BUDGET ? ' data-tone="cau"' : ''}>${kb(n)} of ${kb(BUDGET)} KB</span>`; };
  const warn = () => { const n = byteLen(cur); return n > BUDGET ? `<div class="ag-banner" data-tone="cau" role="status">${icon('warn')}<span>${esc(`${c.name}'s instructions are ${kb(n)} KB, ${Math.max(1, kb(n - BUDGET))} KB over the ${kb(BUDGET)} KB budget. Long instructions cost more on every message and are followed less well. Cut what it does not need.`)}</span></div>` : ''; };
  const firstLine = t => (String(t).match(/^You are [^\n]*?\.(?:\s|$)/) || [''])[0].trim();
  const footMsg = () => cur !== saved ? 'Changes not saved' : lastAt ? `Saved ${ago(lastAt)}` : 'Not changed in aqeelOS yet';
  const draw = () => {
    const il = firstLine(cur);
    box.innerHTML = `<div id="ag-warn">${warn()}</div>`
      + card(`How ${esc(c.name)} introduces itself`, `<p class="ag-quote">${esc(il || `Its instructions do not start with who it is`)}</p>${may ? `<div class="ag-row-end">${btn('Update How It Introduces Itself', { cls: 'btn-sm', attrs: 'data-intro' })}</div>` : ''}`)
      + card('Instructions', `<textarea class="input ag-soul" name="soul" rows="18" spellcheck="false"${may ? '' : ' readonly'} aria-label="Instructions">${esc(cur)}</textarea>${may ? `<label class="field ag-why"><span>Why you changed it</span><input class="input" name="why" autocomplete="off" placeholder="For example: it should ask before it spends money"><small class="field-msg">Kept with the version in History</small></label>` : ''}`, { right: sizeHtml() })
      + (may ? saveFoot(footMsg(), cur !== saved) : lock(`Only people with full control and people who can edit ${c.name} change its instructions`));
  };
  draw();
  const refoot = () => {
    box.querySelector('.ag-size').outerHTML = sizeHtml(); box.querySelector('#ag-warn').innerHTML = warn();
    const f = box.querySelector('.ag-save'); if (!f) return; f.querySelector('.ag-save-t').textContent = footMsg();
    f.querySelector('[data-save]').disabled = f.querySelector('[data-discard]').disabled = cur === saved;
  };
  box.oninput = e => { if (e.target.name === 'soul') { cur = e.target.value; refoot(); } };
  const save = async (content, why, btnEl) => {
    try {
      if (btnEl) { btnEl.disabled = true; btnEl.classList.add('busy'); }
      await A.ui(`/instructions/${enc(id)}/save`, { method: 'PUT', body: { content, why } });
      const prev = saved; saved = cur = content; lastAt = Date.now(); draw();
      A.toast('Instructions saved. They apply from its next message.', '', { label: 'Undo', run: () => save(prev, 'Undid the last change') });
    } catch (e) {
      if (btnEl?.isConnected) { btnEl.disabled = false; btnEl.classList.remove('busy'); }
      A.toast(e.status >= 500 || !e.status ? 'Could not save. The AI box did not answer.' : e.message, 'neg', { label: 'Try Again', run: () => save(content, why) });
    }
  };
  box.onclick = async e => {
    const t = e.target;
    if (t.closest('[data-retry]')) return personality(c, box);
    if (t.closest('[data-discard]')) { cur = saved; draw(); return; }
    const sv = t.closest('[data-save]'); if (sv) return save(cur, box.querySelector('[name="why"]')?.value.trim() || '', sv);
    if (t.closest('[data-intro]')) {
      const next = withIntro(cur, c.name, A.agentTitle(id));
      if (next === cur) { A.toast('It already introduces itself that way'); return; }
      if (!await A.confirm({ title: 'Write how it introduces itself?', body: firstLine(next), yes: 'Write It', no: 'Cancel', danger: false })) return;
      save(next, 'Updated how it introduces itself');
    }
  };
}

// ================================================================ History
async function history(c, box) {
  const { A, id } = c, may = A.mayEdit(id), decide = c.admin || c.owner;
  box.innerHTML = `<div class="two-col ag-hist">${card(null, skLines(5))}${card(null, skLines(4))}</div>`;
  const base = `/instructions/${enc(id)}`;
  const [v, h] = await Promise.all([A.ui(`/agent-versions/${enc(id)}`).catch(e => ({ _err: e })), A.ui(base).catch(e => ({ _err: e }))]);
  if (!c.r.alive()) return;
  let pick = null;
  const items = arr(v, 'items'), events = arr(v, 'events'), props = arr(h, 'proposals'), flags = arr(h, 'flags'), vers = arr(h, 'versions');
  const self = () => {
    if (v?._err) return card(`Changes ${esc(c.name)} made to itself`, `<p class="card-note">${esc('They did not load. ' + alone(v._err.message || 'The AI box did not answer'))}</p>`);
    const rows = [...items.map(x => ({ at: x.at, html: `<div class="r"><span class="ag-date">${esc(dm(x.at))}</span><span class="two"><span>${esc(alone(x.what || 'Changed itself'))}</span><small>${esc(alone([x.why && sentence(x.why), x.by && `By ${x.by}.`].filter(Boolean).join(' ')))}</small></span>${x.undoneAt || x.state === 'undone' ? tag('Undone', 'grey') : x.undoable && may ? `<button class="btn btn-sm" type="button" data-undo="${esc(x.id)}">Undo</button>` : ''}</div>` })),
      ...events.map(x => ({ at: x.at, html: `<div class="r"><span class="ag-date">${esc(dm(x.at))}</span><span class="two"><span>${esc(alone(x.text || 'Put back'))}</span></span>${tag('Put back', 'grey')}</div>` }))].sort((a, b) => b.at - a.at);
    return card(`Changes ${esc(c.name)} made to itself`, rows.length ? `<div class="rows">${rows.map(x => x.html).join('')}</div>` : empty(esc(`${c.name} has not changed itself`), 'When it changes its own skills, schedules or settings, the change shows here with Undo', 'pulse'), { flush: true, right: tag('Last 30 days', 'grey') });
  };
  const waiting = () => !props.length ? card('Instructions waiting for approval', `<p class="card-note ag-pad">${esc(h?._err ? 'It did not load, so something may wait here. Try again in a moment.' : `Nothing waits. When ${c.name} writes new instructions for itself, they wait here until ${decide ? 'you approve them' : 'someone with full control approves them'}.`)}</p>`, { flush: true }) : card('Instructions waiting for approval', props.map(x => `<div class="ag-prop" data-p="${esc(x.id)}"><p>${esc(alone(x.why || 'No reason given'))}</p><small class="card-note">${esc([x.by && `Written by ${x.by}`, x.at && whenLong(x.at).replace(/^[TY]/, l => (x.by ? l.toLowerCase() : l))].filter(Boolean).join(', '))}</small><div class="ag-ba" data-ba><div class="ag-ba-col"><span>Before</span><div class="ag-ba-box">${sk(80)}${sk(60)}</div></div><div class="ag-ba-col"><span>After</span><div class="ag-ba-box">${sk(70)}${sk(50)}</div></div></div>${decide ? `<div class="ag-row-end"><button class="btn btn-ghost" type="button" data-no>Decline</button><button class="btn btn-dark" type="button" data-yes>Approve</button></div>` : `<p class="card-note">Someone with full control approves it</p>`}</div>`).join(''), { right: tag(`${props.length} waiting`, 'cau') });
  // the two pages where the lines stand, so the wrong one can be taken out (Memory opens for admins and people with full control)
  const places = f => { const w = (f.quotes || []).map(q => q.where), mem = c.owner && (!w.length || w.includes('memory')), per = !w.length || w.some(x => x !== 'memory'); return mem || per ? `<span class="nd-acts">${mem ? btn('Open Memory', { cls: 'btn-sm', href: A.href('agents', 'memory') + '?agent=' + enc(id) }) : ''}${per ? btn('Open Personality', { cls: 'btn-sm', href: A.href('agents', 'profiles', id, 'personality') }) : ''}</span>` : ''; };
  const disagree = () => h?._err ? '' : card('Disagreements', flags.length ? `<div class="rows">${flags.map(f => `<div class="r ag-flag"><span class="icbox" data-tone="cau">${icon('warn')}</span><span class="two"><span>${esc(alone(f.title))}</span><small>${esc(f.detail || '')}${(f.quotes || []).map(q => ` "${q.quote}" (${q.where === 'memory' ? 'in its memory' : 'in its instructions'})`).join('')}</small>${places(f)}</span></div>`).join('')}</div>`
    : `<p class="card-note ag-pad">No instructions disagree. Its instructions and memory were checked${h?.checkedAt ? ', ' + esc(ago(h.checkedAt)) : ''}.</p>`, { flush: true, right: may ? `<button class="btn btn-sm" type="button" data-check${h?.checking ? ' disabled' : ''}>${h?.checking ? 'Checking' : 'Check Again'}</button>` : '' });
  const versions = () => h?._err ? card('Versions', `<p class="card-note">${esc('They did not load. ' + alone(h._err.message || 'The AI box did not answer'))}</p>`) : card('Versions', vers.length ? `<div class="rows ag-vers" role="listbox" aria-label="Versions">${vers.map((x, i) => `<button class="r" type="button" role="option" data-v="${x.v}" aria-selected="${pick === x.v}"><span class="ag-vn">${x.v}</span><span class="two"><span>${esc(alone(x.why || 'Changed'))}</span><small>${esc([x.by, x.at && ago(x.at)].filter(Boolean).join(', '))}</small></span>${i === 0 ? tag('Now', 'pos') : ''}</button>`).join('')}</div>`
    : empty('No versions yet', 'Every saved change to its instructions becomes a version you can bring back', 'note'), { flush: true });
  const draw = () => {
    box.innerHTML = `<div class="two-col ag-hist"><div class="stack">${waiting()}${disagree()}${self()}</div><div class="stack">${versions()}<div id="ag-vdiff"></div></div></div>`;
    loadBA();
  };
  const diffHtml = d => { const keep = new Set(); d.forEach((x, i) => { if (x[0] !== ' ') for (let k = i - 2; k <= i + 2; k++) keep.add(k); }); let out = '', gap = 0; const fl = () => { if (gap) out += `<div class="ag-dgap">${plural(gap, 'line')} the same</div>`; gap = 0; };
    d.forEach((x, i) => { if (!keep.has(i)) { gap++; return; } fl(); out += `<div class="ag-dl" data-op="${x[0] === '+' ? 'add' : x[0] === '-' ? 'del' : 'same'}">${esc(x[1]) || '&nbsp;'}</div>`; }); fl(); return out || '<p class="card-note">No lines changed</p>'; };
  async function loadBA() {
    for (const el of box.querySelectorAll('.ag-prop')) {
      const j = await A.ui(`${base}/p/${enc(el.dataset.p)}`).catch(() => null); if (!el.isConnected) return;
      const d = arr(j, 'diff'), cols = el.querySelectorAll('.ag-ba-box'), side = op => d.filter(x => x[0] === op).slice(0, 12).map(x => `<div class="ag-dl" data-op="${op === '+' ? 'add' : 'del'}">${esc(x[1]) || '&nbsp;'}</div>`).join('') || '<p class="card-note">Nothing</p>';
      cols[0].innerHTML = side('-'); cols[1].innerHTML = side('+');
      if (j?.changedSince) el.querySelector('[data-ba]').insertAdjacentHTML('afterend', '<p class="card-note">Its instructions changed after this was written. Approving replaces those changes too. They stay in History.</p>');
    }
  }
  draw();
  box.onclick = async e => {
    const t = e.target;
    const u = t.closest('[data-undo]');
    if (u) { if (await A.act(u, () => A.ui(`/agent-versions/${enc(id)}/undo`, { body: { id: u.dataset.undo } }), 'Undone') !== undefined) history(c, box); return; }
    const ck = t.closest('[data-check]');
    if (ck) { if (await A.act(ck, () => A.ui(base + '/check', { body: {} }), 'Checked again') !== undefined) history(c, box); return; }
    const pr = t.closest('.ag-prop');
    if (pr && t.closest('[data-yes]')) { const j = await A.act(t.closest('[data-yes]'), () => A.ui(base + '/decide', { body: { id: pr.dataset.p, ok: true } })); if (j) { A.toast(`Approved. It is version ${j.version?.v || ''} and applies from its next message.`); history(c, box); } return; }
    if (pr && t.closest('[data-no]')) { if (!await A.confirm({ title: 'Decline these instructions?', body: 'Nothing changes. The agent keeps its current instructions.', yes: 'Decline' })) return; if (await A.act(t.closest('[data-no]'), () => A.ui(base + '/decide', { body: { id: pr.dataset.p, ok: false } }), 'Declined') !== undefined) history(c, box); return; }
    const vb = t.closest('[data-v]');
    if (vb) {
      pick = +vb.dataset.v; box.querySelectorAll('[data-v]').forEach(b => b.setAttribute('aria-selected', b === vb));
      const out = box.querySelector('#ag-vdiff'); out.innerHTML = card(`What version ${pick} changed`, skLines(4));
      const j = await A.ui(`${base}/v/${pick}`).catch(er => ({ _err: er })); if (!out.isConnected) return;
      const latest = vers[0]?.v;
      out.innerHTML = card(`What version ${pick} changed`, j._err ? `<p class="card-note">${esc(j._err.message)}</p>` : `<div class="ag-diff">${diffHtml(arr(j, 'diff'))}</div>${pick !== latest && may ? `<div class="ag-row-end">${btn('Bring This Version Back', { icon: 'refresh', cls: 'btn-sm', attrs: `data-restore="${pick}"` })}</div>` : ''}`);
      return;
    }
    const rs = t.closest('[data-restore]');
    if (rs) { const n = +rs.dataset.restore; if (!await A.confirm({ title: `Bring back version ${n}?`, body: 'Its instructions become this version again. Today\'s stays in History, so you can go back.', yes: 'Bring It Back', danger: false })) return; if (await A.act(rs, () => A.ui(base + '/restore', { body: { v: n } }), `Version ${n} is back`) !== undefined) history(c, box); }
  };
}

// ================================================================ Abilities
// Board "Edit Abilities": six switches for what it may do (the engine's tool groups for this agent, /hapi/tools/toolsets),
// the AdsPower card (/ui/optins + /ui/screens/<n>/adspower) and its sign-in apps (/ui/optins apps).
const ABIL_SAY = { adspower: 'Separate browser profiles for sign-ins that must look like different people. It runs its own app on the AI box, about a gigabyte per agent.' };
const CAN = [
  ['terminal', 'Use the terminal on the AI box', 'Runs commands as its own user'],
  ['browser', 'Browse the web', 'Reads pages and fills forms in its own Chrome'],
  ['web', 'Search the web', 'Looks things up and reads the pages it finds'],
  ['file', 'Read and write files', 'Works in the files of its own folder'],
  ['image_gen', 'Make pictures', 'Draws pictures with the picture model on Models'],
  ['delegation', 'Hand work to helpers', 'Starts short helper runs for parts of a job'],
];
const appName = n => brandName(n) || friendly(n);   // google-drive reads "Google Drive"
const AP_STATE = { running: ['Running', 'pos', 'AdsPower is running'], starting: ['Starting', 'blue', 'AdsPower is starting'], 'signed-out': ['Signed out', 'cau', 'AdsPower is open but not signed in'], resting: ['Resting', 'grey', 'AdsPower rests until it is used, and starts by itself when the agent needs it'], off: ['Stopped', 'grey', 'AdsPower is closed on the AI box, so it cannot open profiles'], missing: ['Not installed', 'grey', 'AdsPower is not installed on the AI box'] };
async function abilities(c, box) {
  const { A, id } = c;
  box.innerHTML = card(null, skLines(5));
  const [d, ts, ap] = await Promise.all([A.ui('/optins', { q: { agent: id } }).catch(e => ({ _err: e })), A.h('/tools/toolsets', id).catch(() => null), A.ui(`/screens/${enc(id)}/adspower`).catch(() => null)]);
  if (!c.r.alive()) return;
  if (d._err) { box.innerHTML = A.fail(`what ${c.name} may do`, d._err); return; }
  const admin = !!d.admin, ab = Object.entries(d.abilities || {}), apps = arr(d, 'apps');
  const sets = Object.fromEntries((Array.isArray(ts) ? ts : ts?.toolsets || []).map(t => [t.name, t]));
  const can = CAN.filter(([k]) => sets[k]);
  const used = u => u ? `Used ${ago(u)}` : 'Not used yet';
  const swRow = (t, sub, on, attrs, p) => `<div class="r">${p}<span class="two"><span>${esc(t)}</span><small>${esc(sub)}</small></span>${toggle(on, attrs + (admin ? '' : ' disabled'), t)}</div>`;
  const apOn = ab.find(([k]) => k === 'adspower')?.[1];
  const apCard = () => {
    if (!apOn) return '';
    const st = AP_STATE[ap?.state] || null, on = !!apOn.on;
    const line = !on ? `${c.name} cannot open AdsPower profiles` : st ? st[2] : 'The AI box did not say whether AdsPower runs';
    return card('AdsPower profiles', `<div class="rows"><div class="r">${pic('adspower')}<span class="two"><span>Browser profiles (AdsPower)</span><small>${esc(alone(ABIL_SAY.adspower + ' ' + used(apOn.used)))}</small></span>${toggle(on, 'data-ab="adspower"' + (admin ? '' : ' disabled'), 'AdsPower')}</div>
      ${on ? `<div class="r">${topicPic('monitor')}<span class="two"><span>${esc(line)}</span><small>${esc(ap?.user ? `It runs as ${ap.user}` : 'Profiles are picked inside AdsPower itself')}</small></span>${st ? tag(st[0], st[1]) : ''}${admin && ap && (ap.state === 'off' || ap.state === 'resting') ? `<button class="btn btn-sm" type="button" data-apstart>Start</button>` : ''}</div>` : ''}</div>`, { flush: true });
  };
  box.innerHTML = (admin ? '' : lock(`Only admins change what an agent may do. Ask an admin.`))
    + card(`What ${esc(c.name)} may do`, can.length ? `<div class="rows">${can.map(([k, t, sub]) => swRow(t, sub, sets[k].enabled !== false, `data-ts="${k}"`, toolPic(k))).join('')}</div>` : empty('The AI box did not list what it may do', 'Try again in a minute', 'sparkle'), { flush: true, right: '<span class="card-note">Admins change these</span>' })
    + apCard()
    + card('Sign-in apps', apps.length ? `<div class="rows">${apps.map(x => `<div class="r">${pic(x.name, '', 32, 'key-round')}<span class="two"><span>${esc(alone(appName(x.name)))}</span><small>${esc(used(x.used))}</small></span>${toggle(x.on, `data-app="${esc(x.name)}"` + (admin ? '' : ' disabled'), appName(x.name))}</div>`).join('')}</div>` : empty('No sign-in app is set up', 'Apps that sign in for it, such as Gmail, show here once they are connected on Connections', 'key', null, A.can('abilities/logins') ? `<div class="empty-act">${btn('Open Connections', { href: A.href('abilities', 'logins') })}</div>` : ''), { flush: true });
  box.onclick = async e => {
    if (e.target.closest('[data-apstart]')) { if (await A.act(e.target.closest('[data-apstart]'), () => A.ui(`/screens/${enc(id)}/adspower/start`, { body: {} }), 'AdsPower is starting') !== undefined) abilities(c, box); return; }
    const sw = e.target.closest('.sw'); if (!sw || sw.disabled) return;
    const on = sw.getAttribute('aria-checked') !== 'true', k = sw.dataset.ab, app = sw.dataset.app, t = sw.dataset.ts;
    const label = t ? CAN.find(x => x[0] === t)[1].replace(/\.$/, '').toLowerCase() : k ? d.abilities[k].label : appName(app);
    if (on && (t === 'terminal' || k) && !await A.confirm({ title: t ? `Let ${c.name} ${label}?` : `Let ${c.name} use ${label}?`, body: k === 'adspower' ? ABIL_SAY.adspower : `${c.name} can do it in every chat from its next message. You can turn it off here at any time.`, yes: 'Turn On', no: 'Cancel', danger: false })) return;
    sw.setAttribute('aria-checked', on); sw.disabled = true;
    const ok = await A.act(null, () => t ? A.h('/tools/toolsets/' + enc(t), id, { method: 'PUT', body: { enabled: on } }) : A.ui('/optins', { method: 'PUT', body: k ? { agent: id, kind: k, on } : { agent: id, kind: 'app', name: app, on } }), `${on ? 'On' : 'Off'} for ${c.name}${k === 'adspower' && on ? '. AdsPower starts within a minute.' : ''}`);
    if (ok === undefined) sw.setAttribute('aria-checked', !on);
    sw.disabled = false;
    if (k && ok !== undefined) { apOn.on = on; abilities(c, box); }
  };
}

// ================================================================ Sharing
// the four levels in the words a person reads (23 Dec 2026); the server keeps its own: '' | chat | edit, and the one it belongs to
const SHARE = { '': ['No access', (n, a) => `${n} cannot open ${a}`], chat: ['Can chat', () => 'Chats with it and sees its answers'], edit: ['Can edit', () => 'Also changes its name, instructions and abilities'], full: ['Full control', () => 'Changes, shares and deletes it'] };
const LEVEL = { chat: SHARE.chat[0], edit: SHARE.edit[0] };
async function sharing(c, box) {
  const { A, id } = c;
  box.innerHTML = card(null, skLines(5));
  const [acc, people] = await Promise.all([A.ui('/agents', { q: { names: id } }).then(j => j?.[id] || {}).catch(e => ({ _err: e })), A.ui('/people/list').catch(() => [])]);
  if (!c.r.alive()) return;
  // never "No people have access." when the list only did not load
  if (acc._err) { box.innerHTML = A.fail(`the people who can use ${c.name}`, acc._err); return; }
  c.acc = acc;
  const may = c.admin || acc.access === 'owner', all = arr(people, 'people').length ? arr(people, 'people') : Array.isArray(people) ? people : [];
  const shared = acc.shared || [], ownerId = acc.owner?.id, inList = new Set([ownerId, ...shared.map(s => s.id)]);
  const free = all.filter(p => !inList.has(p.id));
  const pname = p => p.name || p.username || p.id;
  const n = shared.length + (acc.owner ? 1 : 0);
  box.innerHTML = (may ? '' : lock(`Only admins and people with full control share ${c.name}`))
    // someone who may change nothing here gets no card with only a heading
    + (!may && !acc.canPrivate && !acc.private ? '' : card(`Who can use ${esc(c.name)}`, `<div class="rows">
      ${acc.canPrivate || acc.private ? `<div class="r"><span class="two"><span>Private</span><small>${esc(acc.private ? `Only the people below see ${c.name}. Admins see that it exists, not what it says.` : `Everyone with access to aqeelOS can find ${c.name}. Turn this on to keep it to the people below.`)}</small></span>${toggle(acc.private, `data-private${may && acc.canPrivate ? '' : ' disabled'}`, 'Private')}</div>` : ''}
      ${may ? `<div class="r ag-add-row"><label class="search">${icon('search')}<input list="ag-people" name="who" placeholder="Add people by name" aria-label="Add people by name" autocomplete="off"></label><datalist id="ag-people">${free.map(p => `<option value="${esc(pname(p))}"></option>`).join('')}</datalist>
        <select class="input ag-lvl" name="lvl" aria-label="Level"><option value="chat">Can chat</option><option value="edit">Can edit</option></select>${btn('Add', { kind: 'dark', attrs: 'data-add' })}</div><div id="ag-nobody"></div>` : ''}
      </div>`, { flush: true }))
    + card(`${n === 1 ? '1 person has' : Count(n, 'person', 'people') + ' have'} access`, `<div class="rows">
      ${acc.owner ? `<div class="r"><span class="who">${avatar(ownerId, pname(acc.owner), 32)}<span class="two"><span>${esc(pname(acc.owner))}${ownerId === A.me.id ? ' (you)' : ''}</span><small>${SHARE.full[1]()}</small></span></span><span class="grow"></span>${tag('Full control', 'blue')}</div>` : ''}
      ${shared.map(s => `<div class="r"><span class="who">${avatar(s.id, pname(s), 32)}<span class="two"><span>${esc(pname(s))}${s.id === A.me.id ? ' (you)' : ''}</span><small>${esc(s.level === 'edit' ? 'Chats with it and changes its name, instructions and abilities' : SHARE.chat[1]())}</small></span></span><span class="grow"></span>${may ? `<button class="btn btn-sm" type="button" data-lvl="${esc(s.id)}" aria-haspopup="menu"><span>${LEVEL[s.level] || 'Can chat'}</span>${icon('down', 'chev')}</button>` : tag(LEVEL[s.level] || 'Can chat', 'grey')}</div>`).join('')}
      </div>`, { flush: true });
  // Add is off while the name is one nobody has; typing again turns it on
  box.oninput = e => { if (e.target.name === 'who' && may) { box.querySelector('#ag-nobody').innerHTML = ''; box.querySelector('[data-add]').disabled = false; } };
  const put = (body, msg) => A.act(null, () => A.ui(`/agents/${enc(id)}/share`, { method: 'PUT', body }), msg).then(v => { if (v !== undefined) sharing(c, box).then(() => c.redrawHead()); });
  box.onclick = async e => {
    const t = e.target;
    const pv = t.closest('[data-private]');
    if (pv && !pv.disabled) { const on = pv.getAttribute('aria-checked') !== 'true'; if (await A.act(null, () => A.ui(`/agents/${enc(id)}/private`, { method: 'PUT', body: { on } }), on ? `${c.name} is private` : `${c.name} is no longer private`) !== undefined) sharing(c, box); return; }
    if (t.closest('[data-add]')) {
      const q = box.querySelector('[name="who"]').value.trim(), lvl = box.querySelector('[name="lvl"]').value, out = box.querySelector('#ag-nobody');
      if (!q) return;
      const p = free.find(x => [x.name, x.username, x.id].some(v => String(v || '').toLowerCase() === q.toLowerCase()));
      if (!p) { out.innerHTML = `<div class="r ag-nobody"><span class="two"><span>${esc(`Nobody called ${q} is on aqeelOS yet`)}</span><small>Invite them on People first, then share ${esc(c.name)} with them</small></span>${A.can('system/people') ? btn('Open People', { cls: 'btn-sm', href: A.href('system', 'people') }) : ''}</div>`; t.closest('[data-add]').disabled = true; return; }
      return put({ user: p.id, level: lvl }, `${pname(p)} ${lvl === 'edit' ? 'can edit' : 'can chat with'} ${c.name}`);
    }
    const lb = t.closest('[data-lvl]');
    if (lb) {
      const s = shared.find(x => x.id === lb.dataset.lvl), nm = pname(s);
      const item = (k, run) => ({ label: SHARE[k][0], two: SHARE[k][1](nm, c.name), on: k === (s.level === 'edit' ? 'edit' : 'chat'), run });
      const full = async () => {
        const keeps = !acc.owner ? '' : ` ${ownerId === A.me.id ? 'You keep' : pname(acc.owner) + ' keeps'} Can\u00a0edit.`;
        if (!await A.confirm({ title: `Give ${nm} full control of ${c.name}?`, body: `${nm} can then change, share and delete it${keeps ? '.' + keeps : ''}`, yes: 'Give Full Control', danger: false })) return;
        if (await A.act(null, () => A.ui(`/agents/${enc(id)}/owner`, { method: 'PUT', body: { user: s.id } }), `${nm} has full control of ${c.name} now`) !== undefined) sharing(c, box).then(() => c.redrawHead());
      };
      A.popover(lb, [item('', () => put({ user: s.id, level: '' }, `${nm} no longer has access`)), item('chat', () => put({ user: s.id, level: 'chat' }, `${nm} can chat with ${c.name}`)),
        item('edit', () => put({ user: s.id, level: 'edit' }, `${nm} can edit ${c.name}`)), item('full', full)], { title: `What ${nm} may do`, cls: 'ag-levels' });
    }
  };
}

// ================================================================ Access
// what one agent may do with another, in words a person reads; the server's levels stay none, viewer, editor and manager
const ACC = [['none', 'No access', n => `It cannot see ${n}`], ['viewer', 'Can read', () => 'Reads its chats and settings'], ['editor', 'Can edit', () => 'Reads it and changes its instructions, skills and schedules', 'Also changes its instructions, skills and schedules'], ['manager', 'Full control', () => 'Changes, shares, starts and stops it']];
const OWN_CMD = 'sudo aqeelos agents enable';
async function access(c, box) {
  const { A, id } = c;
  box.innerHTML = card(null, skLines(5));
  const safety = c.admin && id !== 'default' && !id.includes('--');
  const [g, locks, trust, inst] = await Promise.all([A.ui('/agent-access', { q: { agent: id } }).catch(e => ({ _err: e })), safety ? A.ui('/agent-locks', { q: { names: id } }).catch(() => ({})) : null, safety ? A.ui('/agent-trust', { q: { names: id } }).catch(() => null) : null, safety ? A.ui('/install').catch(() => null) : null]);
  const noUsers = inst?.agentUsers?.ok === false;   // "Its own user" needs the installer's agent users first
  if (!c.r.alive()) return;
  if (g._err && g._err.status === 403) { box.innerHTML = lock(`Only admins and people with full control of ${c.name} see what the other agents may do with it`); return; }
  if (g._err) { box.innerHTML = A.fail('the access levels', g._err); return; }
  const others = arr(g, 'agents'), ro = !c.admin;
  const why = String(locks?.[id] || '').replace(/^Its owner (?=isn)/, 'The person it belongs to ').replace(/^Its owner /, ''), byAdmin = /^An admin locked/.test(why), t = trust?.[id] || {};
  const mode = why ? 'safe' : t.trusted ? 'trusted' : 'own';
  // the choice that is set always shows as set; one that cannot be picked now is grey
  const radio = (v, ttl, s, dis, more = '') => `<label class="ag-choice${dis && mode !== v ? ' off' : ''}"><input type="radio" name="safety" value="${v}"${mode === v ? ' checked' : dis ? ' disabled' : ''}><span class="ag-radio" aria-hidden="true"></span><span class="two"><span>${ttl}</span><small>${s}</small>${more}</span></label>`;
  const lv = to => ACC.find(x => x[0] === (g.grants?.[to] || 'none')) || ACC[0];
  const row = a => { const n = A.agentName(a.id) || a.name, l = lv(a.id), ttl = A.agentTitle(a.id); return `<div class="r ag-acc" data-row="${esc(a.id)}"><span class="who">${A.av(a.id, 32)}<span class="two"><span>${esc(n)}</span><small>${esc(alone((ttl ? sentence(ttl) + ' ' : '') + l[2](c.name)))}</small></span></span>${ro ? tag(l[1], 'grey') : `<button class="btn btn-sm" type="button" data-to="${esc(a.id)}" aria-haspopup="menu" aria-label="${esc(`What ${n} may do: ${l[1]}`)}"><span>${l[1]}</span>${icon('down', 'chev')}</button>`}</div>`; };
  const ownWait = noUsers && mode === 'own';
  box.innerHTML = card(`What the other agents may do with ${esc(c.name)}`, others.length ? `<div class="rows">${others.map(row).join('')}</div>`
      : empty('There is no other agent yet', 'When there is, choose here what it may do with this one', 'users'), { flush: true, right: ro ? '<span class="card-note">Admins change these</span>' : '' })
    + (safety ? card('Safety', `<div class="ag-choices col" role="radiogroup" aria-label="Safety">
        ${radio('safe', 'Safe tools only', byAdmin || !why ? 'Terminal, files, code and computer use stay off on every channel' : esc(why))}
        ${ownWait ? radio('own', `Its own user ${tag('Not on yet', 'cau')}`, esc(`This is the choice for ${c.name}. It turns on once this command has run on the AI box. Until then ${c.name} has no terminal, files or code.`), false, `<span class="nd-acts ag-own"><code>${OWN_CMD}</code>${btn('Copy', { icon: 'copy', cls: 'btn-sm', attrs: `data-copy="${OWN_CMD}"` })}</span>`)
          : radio('own', 'Its own user', noUsers ? `Turns on once <code>${OWN_CMD}</code> has run on the AI box. Until then it is off.` : 'Terminal, files and code in its own folder on the AI box. It cannot reach other agents or keys.', noUsers)}
        ${radio('trusted', 'Trusted', t.may ? 'It runs as the box\'s main user, so it can reach everything there: keys, sign-ins and other agents\' folders' : 'Only agents of admins can be trusted. This one belongs to a member, so it always has its own user.', !t.may && !t.trusted)}
      </div>`) : '');
  box.onclick = e => {
    const cp = e.target.closest('[data-copy]'); if (cp) { e.preventDefault(); navigator.clipboard?.writeText(cp.dataset.copy); A.toast('Command copied'); return; }
    const b = e.target.closest('[data-to]'); if (!b || ro) return;
    const to = b.dataset.to, prev = g.grants?.[to] || 'none', n = A.agentName(to);
    A.popover(b, ACC.map(([level, label, say, also]) => ({ label, two: also || say(c.name), on: level === prev, run: async () => {
      if (level === prev) return;
      if (await A.act(null, () => A.ui('/agent-access', { body: { agent: id, to, level } }), `${n}: ${label}`) === undefined) return;
      (g.grants = g.grants || {})[to] = level; const o = others.find(x => x.id === to), at = box.querySelector(`[data-row="${CSS.escape(to)}"]`); if (o && at) at.outerHTML = row(o);
    } })), { title: `What ${n} may do`, cls: 'ag-levels' });
  };
  box.onchange = async e => {
    if (e.target.name !== 'safety') return;
    const v = e.target.value, back = () => { box.querySelector(`[name="safety"][value="${mode}"]`).checked = true; };
    if (v === 'trusted' && !await A.confirm({ title: `Trust ${c.name}?`, body: `${c.name} will run as the box's main user and can reach everything on it. Only for an agent you fully trust.`, yes: 'Trust It', danger: false })) return back();
    if (mode === 'safe' && v !== 'safe' && !await A.confirm({ title: `Unlock ${c.name}?`, body: `${c.name} gets terminal, files, code and computer use back where its owner may have them`, yes: 'Unlock', danger: false })) return back();
    const ok = await A.act(null, async () => {
      if ((v === 'safe') !== (mode === 'safe')) { const r = await A.ui('/agent-safe', { body: { agent: id, safe: v === 'safe' } }); if (r?.still) throw new Error(r.still); }
      if ((v === 'trusted') !== !!t.trusted) await A.ui('/agent-trust', { method: 'PUT', body: { agent: id, trusted: v === 'trusted' } });
      return true;
    }, v === 'safe' ? `${c.name} is locked to safe tools` : v === 'trusted' ? `${c.name} now runs as the main user. The agents restart once nobody is mid-reply.` : `${c.name} runs as its own user`);
    if (ok) access(c, box); else back();
  };
}
