// Memory (board "Apps9 aqeelOS Agents Memory Notes", 21 Dec 2026): what one agent has learned (MEMORY.md) and what it
// knows about you (USER.md), as notes you can edit or clear; the memory provider and the context engine.
// The "Showing" picker under the heading picks the agent; the three dots beside it clear the notes (board "Agents", 23 Dec
// 2026). Only for who has full control of the agent (people.js applyRole).
// Data (old front end pages.js memory panel, all-agents-more.js): /hapi/files and /hapi/files/read on
// <home>/memories, /hapi/files/upload-stream to write, /hapi/memory/reset {target}, /hapi/memory and
// /hapi/memory/provider, /hapi/memory/providers/<n>/config|setup, /hapi/dashboard/plugins/hub and plugin-providers.
import { icon } from '../icons.js';
import { esc, ago, bytes, alone, plural, sentence } from '../fmt.js';
import { head, tag, btn, icbtn, card, empty, sk, skHead, skLines, stateCard, tryAgain } from '../ui.js';
import { arr, Count } from './lib.js';
import { pic, topicPic } from '../pictures.js';
import { agentHome, readText, writeText, splitNotes, joinNotes, byteLen, showingBtn, pickedAgent, rememberAgent } from './agents-lib.js';

const FILES = [['MEMORY.md', 'memory', n => `What ${n} has learned`], ['USER.md', 'user', n => `What ${n} knows about you`]];
const KEEPS = 'Notes it keeps between chats. It reads them at the start of every chat, so short and true is best.';
// what the notes are about: "3 about its work and 2 about you"; a side with none is not named
export const remembers = (work, you) => (work && you ? `${work} about its work and ${you} about you` : `About ${work ? 'its work' : 'you'}`);
const pretty = s => String(s || '').replace(/[-_]+/g, ' ').replace(/^./, c => c.toUpperCase());

export async function render(A, r, el) {
  await A.css('agents');
  const list = A.agents.filter(a => A.isAdmin() || A.level(a) === 'owner');
  if (!list.length) { el.innerHTML = `<section class="card">${empty('You have full control of no agent yet', 'Memory shows what the agents you have full control of remember', 'users')}</section>`; return; }
  let id = pickedAgent(A, list, 'memory');
  const go = a => { id = a; rememberAgent('memory', a); page(); };
  let turn = 0; // the newest showing wins: an answer for the agent shown before is dropped
  async function page() {
    const mine = ++turn, on = () => mine === turn && r.alive();
    const name = A.agentName(id), dir = agentHome(A, id) + '/memories';
    // the top bar stays empty: the Showing picker and the three dots sit on the page under the heading (21 Dec phone bar rule)
    A.bar('');
    el.innerHTML = skHead() + `<div class="two-col">${card(null, skLines(5))}${card(null, skLines(4))}</div>` + card(null, skLines(3));
    // The notes are quick to read, the memory providers and the engine's plugin list take seconds (27 Dec 2026: 1 to 6 s and
    // 10 s, and the whole page waited for them). So the notes come first, then the rest, one question at a time.
    let mem, hub; // undefined = still asked
    const [ls, t1, t2] = await Promise.all([
      A.h('/files', id, { q: { path: dir } }).catch(() => null),
      readText(A, id, dir + '/MEMORY.md').catch(e => (e.status === 404 ? '' : { _err: e })),
      readText(A, id, dir + '/USER.md').catch(e => (e.status === 404 ? '' : { _err: e })),
    ]);
    if (!on()) return;
    const meta = Object.fromEntries(arr(ls, 'entries').map(f => [f.name, f]));
    const S = { 'MEMORY.md': { text: t1 }, 'USER.md': { text: t2 } };
    for (const [f] of FILES) { const s = S[f]; s.err = s.text?._err; if (s.err) s.text = ''; s.notes = splitNotes(s.text); s.edit = null; s.conflict = null; }
    const size = f => meta[f]?.size ?? byteLen(S[f].text);
    const anyNotes = () => S['MEMORY.md'].notes.length + S['USER.md'].notes.length > 0;
    const nWork = () => S['MEMORY.md'].notes.length, nYou = () => S['USER.md'].notes.length, someErr = () => S['MEMORY.md'].err || S['USER.md'].err, allErr = () => S['MEMORY.md'].err && S['USER.md'].err;
    const headHtml = () => (someErr() ? head(esc(`${name}'s notes`), 'Notes it keeps between chats', KEEPS)
      : !anyNotes() ? head('No notes yet', esc(`${name} writes notes as it works with you`), 'It writes notes as it works with you and reads them at the start of every chat.')
      : head(plural(nWork() + nYou(), 'note'), remembers(nWork(), nYou()), KEEPS))
      + `<div class="ag-tools ag-mtools">${showingBtn(A, id)}<span class="grow"></span>${anyNotes() ? icbtn('more', 'Clear these notes', { attrs: 'id="ag-mdots" aria-haspopup="menu"' }) : ''}</div>`;

    const noteCard = ([f, target, title]) => {
      const s = S[f], m = meta[f];
      const right = m?.mtime && s.notes.length ? `<span class="card-note">Changed ${esc(ago(m.mtime))}</span>` : '';
      let body;
      if (s.err) body = `<p class="card-note ag-pad">It did not load. Nothing was changed.</p>`;
      else if (s.edit) body = `${s.conflict ? `<div class="ag-banner" data-tone="cau" role="status">${icon('warn')}<span>${esc(`${name} changed this note while you edited it`)}</span><button class="btn btn-sm" type="button" data-keep>Keep Mine</button><button class="btn btn-sm btn-ghost" type="button" data-theirs>Load Its Version</button></div>` : ''}
        <div class="ag-notes-edit">${s.edit.map((n, i) => `<div class="ag-note-ed"><textarea class="input" rows="${Math.min(6, Math.max(2, Math.ceil(n.length / 70)))}" data-i="${i}" aria-label="Note ${i + 1}">${esc(n)}</textarea><button class="icbtn" type="button" data-rm="${i}" aria-label="Remove this note" title="Remove this note">${icon('x')}</button></div>`).join('')}
        <button class="btn btn-sm btn-ghost" type="button" data-addnote>${icon('plus')}<span>Add a Note</span></button></div>`;
      else body = s.notes.length ? `<ul class="ag-notes">${s.notes.map(n => `<li>${esc(n)}</li>`).join('')}</ul>` : empty(target === 'user' ? `${esc(name)} knows nothing about you yet` : `${esc(name)} has not learned anything yet`, 'It writes notes here as it works with you', 'journal');
      const foot = s.err ? '' : s.edit ? `<span class="grow"></span><button class="btn btn-ghost" type="button" data-cancel>Cancel</button><button class="btn btn-dark" type="button" data-save>Save</button>`
        : `<span class="card-note">${s.notes.length ? `${Count(s.notes.length, 'note')}, ${esc(bytes(size(f)))}` : ''}</span><button class="btn btn-sm" type="button" data-edit>Edit</button>`;
      return `<section class="card ag-mem" data-f="${f}"><div class="card-head"><h3>${esc(title(name))}</h3>${right}</div><div class="card-body">${body}</div>${foot ? `<div class="card-foot">${foot}</div>` : ''}</section>`;
    };
    const provHtml = () => {
      if (mem === undefined) return card('Memory provider', skLines(3));
      if (mem?._err) return card('Memory provider', `<p class="card-note">The memory providers did not load</p>`);
      const ps = arr(mem, 'providers'), act = mem?.active || '';
      // On or Off; what still has to happen first is a sentence beside it, not a second tag
      const first = p => (p.name === act || p.status === 'ready' ? '' : p.status === 'needs_config' ? ' It needs a key first' : ' It is not installed yet'), OFF = tag('Off', 'grey');
      const row = (key, ttl, sub, tags, acts) => `<div class="r">${key ? pic(key, sub, 32, 'brain') : topicPic('notebook-pen')}<span class="two"><span>${esc(ttl)}</span><small>${esc(alone(sub))}</small></span><span class="ag-acts">${tags}${acts}</span></div>`;
      return card('Memory provider', `<div class="rows">${row('', 'Built in', 'The notes above, kept in files on the AI box', act ? OFF : tag('On', 'pos'), act ? `<button class="btn btn-sm" type="button" data-use="">Use It</button>` : '')}
        ${ps.map(p => row(p.name, alone(pretty(p.name)), ((p.description ? sentence(p.description) : '') + first(p)).trim(), p.name === act ? tag('On', 'pos') : OFF, p.name === act ? `<button class="btn btn-sm" type="button" data-setup="${esc(p.name)}">Settings</button>` : p.status === 'ready' ? `<button class="btn btn-sm" type="button" data-use="${esc(p.name)}">Use It</button>` : `<button class="btn btn-sm" type="button" data-setup="${esc(p.name)}">Set Up</button>`)).join('')}</div>`, { flush: true, right: '<span class="card-note">Another memory works next to the notes</span>' });
    };
    const ctxHtml = () => {
      const pv = hub?.providers; if (!pv) return '';
      const opts = arr(pv, 'context_options'), cur = pv.context_engine || '';
      return card('Long chats', `<div class="ag-ctx"><span class="ag-ctx-say">What ${esc(name)} does when a chat grows past what it can read at once</span><select class="input ag-ctx-sel" name="ctx" aria-label="Long chats">${[...(opts.some(o => o.name === cur) || !cur ? [] : [{ name: cur }]), ...opts].map(o => `<option value="${esc(o.name)}"${o.name === cur ? ' selected' : ''}>${esc(o.description ? alone(o.description) : pretty(o.name))}</option>`).join('')}</select></div>`);
    };
    const draw = () => { el.innerHTML = headHtml() + (allErr() ? stateCard('The notes did not load', 'The AI box did not send them. Try again in a moment. If it keeps failing, look at Health.', tryAgain()) : `<div class="two-col ag-mems">${FILES.map(noteCard).join('')}</div>`) + `<div class="ag-mlate">${provHtml() + ctxHtml()}</div>`; };
    draw();
    // only the lower part is drawn again when it arrives: a note someone is writing above it stays as it is
    const late = () => { const b = el.querySelector('.ag-mlate'); if (b) b.innerHTML = provHtml() + ctxHtml(); };
    (async () => {
      const m = await A.h('/memory', id).catch(e => ({ _err: e })); if (!on()) return; mem = m; late();
      const h = await A.h('/dashboard/plugins/hub', id).catch(() => null); if (!on()) return; hub = h; late();
    })();

    const cardOf = t => t.closest('[data-f]')?.dataset.f;
    const collect = f => { const s = S[f]; el.querySelectorAll(`[data-f="${f}"] textarea[data-i]`).forEach(t => { s.edit[+t.dataset.i] = t.value; }); };
    async function save(f, force) {
      const s = S[f], path = dir + '/' + f, mine = joinNotes(s.edit);
      const btnEl = el.querySelector(`[data-f="${f}"] [data-save]`);
      const ok = await A.act(btnEl, async () => {
        if (!force) { const now = await readText(A, id, path).catch(e => (e.status === 404 ? '' : Promise.reject(e))); if (now !== s.text) { s.conflict = now; return 'conflict'; } }
        await writeText(A, id, path, mine); return 'ok';
      });
      if (ok === 'conflict') { draw(); return; }
      if (ok === 'ok') { s.text = mine; s.notes = splitNotes(mine); s.edit = null; s.conflict = null; meta[f] = { ...(meta[f] || {}), size: byteLen(mine), mtime: Date.now() / 1000 }; draw(); A.toast('Notes saved'); }
    }
    async function clearMem(cl, tg) {
      const what = tg === 'all' ? `everything ${name} remembers` : tg === 'user' ? `what ${name} knows about you` : `what ${name} has learned`;
      if (!await A.confirm({ title: `Clear ${what}?`, body: 'The notes are deleted. It starts learning again from its next chat. This cannot be undone.', yes: 'Clear' })) return;
      if (await A.act(cl, () => A.h('/memory/reset', id, { body: { target: tg } }), 'Cleared') !== undefined) page();
    }
    el.onclick = async e => {
      const t = e.target, f = cardOf(t);
      const sh = t.closest('#ag-show');
      if (sh) return A.popover(sh, [{ head: 'Agents' }, ...list.map(a => ({ label: A.agentName(a), av: A.av(a, 20), note: a === 'default' ? 'Main agent' : A.agentTitle(a), on: a === id, run: () => go(a) }))], { role: 'listbox' });
      const md = t.closest('#ag-mdots');
      if (md) return A.popover(md, [nWork() && ['Clear What It Has Learned', 'memory'], nYou() && ['Clear What It Knows About You', 'user'], nWork() && nYou() && ['Clear Both', 'all']].filter(Boolean)
        .map(([label, tg]) => ({ label, icon: 'trash', danger: true, run: () => clearMem(md, tg) })), { title: 'These notes', cls: 'ag-notes-menu' });
      if (!f) {
        const u = t.closest('[data-use]');
        if (u) { if (await A.act(u, () => A.h('/memory/provider', id, { method: 'PUT', body: { provider: u.dataset.use } }), u.dataset.use ? `${pretty(u.dataset.use)} is the memory provider` : 'Built-in memory only') !== undefined) page(); return; }
        const sp = t.closest('[data-setup]'); if (sp) return setup(A, id, sp.dataset.setup, page);
        return;
      }
      const s = S[f];
      if (t.closest('[data-edit]')) { s.edit = s.notes.length ? [...s.notes] : ['']; draw(); el.querySelector(`[data-f="${f}"] textarea`)?.focus(); return; }
      if (t.closest('[data-cancel]')) { s.edit = null; s.conflict = null; draw(); return; }
      if (t.closest('[data-addnote]')) { collect(f); s.edit.push(''); draw(); const ts = el.querySelectorAll(`[data-f="${f}"] textarea`); ts[ts.length - 1]?.focus(); return; }
      const rm = t.closest('[data-rm]'); if (rm) { collect(f); s.edit.splice(+rm.dataset.rm, 1); draw(); return; }
      if (t.closest('[data-save]')) { collect(f); return save(f, false); }
      if (t.closest('[data-keep]')) { collect(f); s.text = s.conflict; return save(f, true); }
      if (t.closest('[data-theirs]')) { s.text = s.conflict; s.notes = splitNotes(s.conflict); s.edit = [...s.notes]; s.conflict = null; draw(); }
    };
    el.onchange = async e => {
      if (e.target.name !== 'ctx') return;
      const v = e.target.value;
      if (await A.act(null, () => A.h('/dashboard/plugin-providers', id, { method: 'PUT', body: { context_engine: v } }), 'Saved. It applies to new chats.') === undefined) page();
    };
  }
  page();
}

// a memory provider's settings: what to install first (with the command), then its fields
async function setup(A, id, name, done) {
  const d = A.drawer({ title: `Set up ${esc(pretty(name))}`, sub: 'Its keys stay on the AI box', body: skLines(4) });
  const c = await A.h(`/memory/providers/${encodeURIComponent(name)}/config`, id).catch(e => ({ _err: e }));
  if (!d.isConnected) return;
  const body = d.querySelector('.drawer-body'), foot = d.querySelector('.drawer-foot');
  if (c._err) { body.innerHTML = `<p class="card-note">${esc(c._err.message)}</p>`; return; }
  const fields = arr(c, 'fields').length ? arr(c, 'fields') : Object.entries(c.schema?.properties || {}).map(([key, v]) => ({ key, label: v.title || key, kind: /key|secret|token/i.test(key) ? 'secret' : 'text', required: (c.schema.required || []).includes(key), placeholder: v.default || '' }));
  const deps = arr(c.setup, 'external_dependencies'), need = deps.length && !c.setup?.dependencies_installed;
  body.innerHTML = `<div class="form">${need ? `<div class="field"><span>Install it first.</span>${deps.map(x => `<div class="ag-cmd"><code>${esc(x.install || x.name)}</code><button class="btn btn-sm ag-cmd-copy" type="button" data-copy="${esc(x.install || x.name)}">${icon('copy')}<span>Copy</span></button></div>`).join('')}<small class="field-msg">Save runs it on the AI box for you</small></div>` : ''}
    ${fields.map(x => `<label class="field"><span>${esc(x.label || x.key)}</span><input class="input" name="${esc(x.key)}" type="${x.kind === 'secret' ? 'password' : 'text'}" autocomplete="off" placeholder="${esc(x.placeholder || '')}"${x.required ? ' required' : ''}><small class="field-msg">${esc(x.description || (x.required ? 'Needed' : ''))}</small></label>`).join('') || '<p class="card-note">It needs no settings</p>'}</div>`;
  foot.hidden = false;
  foot.innerHTML = `<button class="btn" type="button" data-close>Cancel</button><button class="btn btn-dark" type="button" data-go>Save</button>`;
  d.onclick = e => { const cp = e.target.closest('[data-copy]'); if (cp) { navigator.clipboard?.writeText(cp.dataset.copy); A.toast('Command copied'); } };
  foot.querySelector('[data-go]').onclick = async e => {
    const values = Object.fromEntries([...body.querySelectorAll('input[name]')].map(i => [i.name, i.value.trim()]));
    const miss = fields.find(x => x.required && !values[x.key]); if (miss) { A.toast(`Fill in ${miss.label || miss.key}`, 'neg'); return; }
    const ok = await A.act(e.currentTarget, async () => {
      if (need) await A.h(`/memory/providers/${encodeURIComponent(name)}/setup`, id, { body: { values } });
      return A.h(`/memory/providers/${encodeURIComponent(name)}/config`, id, { method: 'PUT', body: { values } });
    }, `${pretty(name)} is set up`);
    if (ok !== undefined) { A.closeDrawer(); done(); }
  };
}
