// New agent (board "Apps9 aqeelOS Agents New Agent", 21 Dec 2026): five steps, Basics, Model, Skills, Apps and Review.
// How to start: fresh, copy settings (model, skills, apps, instructions) or a full copy (memory too). Nothing is made
// until Create, which stands on the first step already with what the agent starts with in one sentence (board "Agents", 23 Dec
// 2026); then the steps show as they finish. What is filled in waits in this browser, for this person only, until it is made.
// Data (old front end pages.js newAgent): POST /hapi/profiles {name, description, clone_from, clone_all, provider, model,
// mcp_servers}, then POST /ui/accounts/setup-agent; the name, title and picture go to /ui/identities and /ui/avatar,
// an owner other than you to /ui/agents/<n>/owner, skills left out to /hapi/skills/toggle, effort to /hapi/config.
import { icon } from '../icons.js';
import { esc, plural, sentence, wordsLow, listWords } from '../fmt.js';
import { head, btn, card, sk, skHead, seg, kv, working, fold, stateCard } from '../ui.js';
import { arr, wirePick } from './lib.js';
import { modelName, slugOf, NAME_OK, pickPhoto, pickPicture } from './agents-lib.js';
import { picOf, picTile, brandLogo } from '../cues.js';
import { friendly } from './abilities-kit.js';

const STEPS = ['Basics', 'Model', 'Skills', 'Apps', 'Review'];

// ---------- the draft: this browser only, one per person; never a photo, and never a text that looks like a key or a token ----------
const DRAFT = id => 'aq3-new-agent-' + id;
const SECRET = /\b(sk|pk|rk|ghp|gho|xox[a-z]|glpat|AIza|EAA)[-_]?[\w-]{12,}|\b(?=[\w-]*\d)(?=[\w-]*[a-z])[\w-]{28,}\b|-----BEGIN|\b(password|passwort|secret|token|api[ _-]?key)\s*[:=]\s*\S/i;
export function draftOf(S) {
  const safe = t => (SECRET.test(t) ? '' : t);
  return { how: S.how, from: S.from, name: safe(S.name), title: safe(S.title), desc: safe(S.desc), owner: S.owner, model: S.model, effort: S.effort, off: [...S.off], apps: [...S.apps], pic: S.pic };
}
// only what still exists comes back: an agent, a person, a model, a skill or an app that is gone is left out
export function useDraft(S, d, { agents, people, models, skills, apps }) {
  if (!d || typeof d !== 'object' || ![d.name, d.title, d.desc].some(x => typeof x === 'string' && x.trim())) return false;
  for (const k of ['name', 'title', 'desc', 'pic']) if (typeof d[k] === 'string') S[k] = d[k];
  if (['cfg', 'all'].includes(d.how) && agents.includes(d.from)) { S.how = d.how; S.from = d.from; }
  if (people.includes(d.owner)) S.owner = d.owner;
  if (models.includes(d.model)) S.model = d.model;
  if (['low', 'medium', 'high'].includes(d.effort)) S.effort = d.effort;
  if (Array.isArray(d.off)) S.off = new Set(d.off.filter(x => skills.includes(x)));
  if (Array.isArray(d.apps)) S.apps = new Set(d.apps.filter(x => apps.includes(x)));
  return true;
}

export async function render(A, r, el) {
  A.crumb('New agent');
  // the address alone opens nothing to someone who may not make agents: the server would refuse at the very end
  if (!A.isAdmin() && !A.me.canMake && !(A.me.caps || []).includes('create')) { el.innerHTML = stateCard('You cannot make agents yet.', 'An admin can give you that right on People.', btn('All Agents', { href: A.href('agents', 'profiles') })); return; }
  A.css('agents-logos');
  A.noTabs?.(true);   // the phone tab bar hides in the wizard (the frame resets it on the next page)
  A.bar(A.phone() ? '' : btn('Cancel', { kind: 'ghost', href: A.href('agents', 'profiles'), attrs: 'data-main' }));
  el.innerHTML = skHead() + `<div class="ag-wiz">${card(null, sk(60) + sk(90) + sk(40))}</div>`;
  const admin = A.isAdmin();
  const [opts, skills, apps, people] = await Promise.all([
    A.g('/api/model/options').catch(() => null),
    A.h('/skills').catch(() => null),
    A.h('/mcp/servers').catch(() => null),
    admin ? A.ui('/people/list').catch(() => []) : [],
  ]);
  if (!r.alive()) return;
  const provs = arr(opts, 'providers').filter(p => p.authenticated !== false && (p.models || []).length);
  const skl = arr(skills, 'skills').filter(s => s.enabled !== false);
  const appl = arr(apps, 'servers').filter(s => s.enabled !== false);
  const first = () => ({ how: 'fresh', from: 'default', name: '', title: '', desc: '', owner: A.me.id, model: '', effort: 'medium', off: new Set(), apps: new Set(appl.map(a => a.name)), photo: null, pic: '' });
  const S = { at: 0, ...first() };
  const key = DRAFT(A.me.id), forget = () => { try { localStorage.removeItem(key); } catch (e) { /* private mode */ } };
  const keep = () => { if (!S.name.trim() && !S.title.trim() && !S.desc.trim()) return forget(); try { localStorage.setItem(key, JSON.stringify(draftOf(S))); } catch (e) { /* private mode or full */ } };
  let back = false;
  try { back = useDraft(S, JSON.parse(localStorage.getItem(key) || 'null'), { agents: A.agents, people: people.map(p => p.id), models: provs.flatMap(p => p.models.map(m => p.slug + '|' + (m.id || m))), skills: skl.map(s => s.name), apps: appl.map(a => a.name) }); } catch (e) { forget(); }
  const taken = n => A.agents.includes(n);
  const nameErr = () => { const id = slugOf(S.name); return !S.name.trim() ? '' : !NAME_OK.test(id) ? 'Use letters or numbers in the name.' : taken(id) ? `${S.name.trim()} is taken. Pick another name.` : ''; };
  const okBasics = () => S.name.trim() && !nameErr() && S.desc.trim().split(/\s+/).length >= 3;

  const choice = (v, t, s) => `<label class="ag-choice"><input type="radio" name="how" value="${v}"${S.how === v ? ' checked' : ''}><span class="ag-radio" aria-hidden="true"></span><span class="two"><span>${t}</span><small>${s}</small></span></label>`;
  const stepper = () => `<ol class="ag-steps" aria-label="Steps">${STEPS.map((s, i) => `${i ? '<li class="ag-step-line" aria-hidden="true"></li>' : ''}<li class="ag-step${i === S.at ? ' on' : i < S.at ? ' done' : ''}"${i === S.at ? ' aria-current="step"' : ''}><i>${i < S.at ? icon('check') : i + 1}</i><span>${s}</span></li>`).join('')}</ol>`;
  const pic = () => S.photo ? `<img src="${S.photoUrl}" alt="">` : picTile(picOf(S.name || 'new', S.pic), 64);
  // round 9 (21 Dec 2026): the model is our own picker, not a native select, so each model shows its maker's logo
  // (owner: no native <select>; round 8 boards: the maker's logo wherever a model is named)
  const mOf = v => { const [slug, ...mm] = String(v || '').split('|'); return [slug, mm.join('|')]; };
  const mLabel = v => { const [slug, id] = mOf(v), m = provs.find(p => p.slug === slug)?.models.find(x => (x.id || x) === id); return m?.label || modelName(id, opts); };
  const modelBtn = () => `<button class="input ag-mpick" type="button" data-mpick aria-haspopup="listbox">${S.model ? brandLogo([mOf(S.model)[1], mOf(S.model)[0]], 16, false) : ''}<span>${esc(S.model ? mLabel(S.model) : 'Same as the main agent')}</span>${icon('down')}</button>`;
  const modelItems = () => [{ label: 'Same as the main agent', on: !S.model, run: () => { S.model = ''; keep(); draw(); } },
    ...provs.flatMap(p => ['-', { head: p.name + '.' }, ...p.models.map(m => { const id = m.id || m, v = p.slug + '|' + id; return { label: m.label || modelName(id, opts), av: brandLogo([id, p.slug, p.name], 16, false), on: S.model === v, run: () => { S.model = v; keep(); draw(); } }; })])];

  const how = () => `<div class="ag-choices" role="radiogroup" aria-label="How to start">${choice('fresh', 'Start fresh.', 'An empty agent with the main agent\'s model and safe tools.')}${choice('cfg', 'Copy settings.', 'Model, skills, apps and instructions from an agent. No memory.')}${choice('all', 'Full copy.', 'Everything, memory too. The copy knows what the first one knows.')}</div>
        <label class="field ag-from"${S.how === 'fresh' ? ' hidden' : ''}><span>Copy from</span><select class="input" name="from">${A.agents.map(a => `<option value="${esc(a)}"${a === S.from ? ' selected' : ''}>${esc(A.agentName(a))}</option>`).join('')}</select></label>`;
  const howSay = () => S.how === 'fresh' ? 'Start fresh, with the main agent\'s model and safe tools. You can also copy an agent.' : S.how === 'all' ? `A full copy of ${A.agentName(S.from)}, memory too.` : `The settings of ${A.agentName(S.from)}, without its memory.`;
  // what it starts with if it is made right now, from the same lists the next steps show
  const startsWith = () => {
    if (S.how !== 'fresh') return S.how === 'all' ? `It starts as a full copy of ${A.agentName(S.from)}, memory too.` : `It starts with ${A.agentName(S.from)}'s model, skills, apps and instructions. Its memory is empty.`;
    const sk = skl.filter(s => !S.off.has(s.name)).map(s => friendly(s.name)), ap = [...S.apps].map(friendly), named = (l, one, many) => `${wordsLow(l.length)} ${l.length === 1 ? one : many}${l.length <= 3 ? ', ' + listWords(l) : ''}`;
    return `It starts with ${S.model ? mLabel(S.model) : 'the main agent\'s model'} at ${S.effort} effort and ${sk.length ? named(sk, 'skill', 'skills') : 'no skills'}. It has ${ap.length ? named(ap, 'app', 'apps') : 'no apps'} and its memory is empty.`;
  };
  const panes = [
    () => card('Basics.', `<div class="form">
        <div class="ag-photo-row"><span class="ag-photo">${pic()}</span><span class="two"><span>Picture.</span><span class="ag-photo-acts">${btn('Pick a Picture', { icon: 'image', cls: 'btn-sm', attrs: 'data-picture aria-haspopup="dialog"' })}${btn('Upload Photo', { icon: 'upload', cls: 'btn-sm', attrs: 'data-photo' })}</span></span></div>
        <div class="ag-pair"><label class="field${nameErr() ? ' bad' : ''}"><span>Name</span><input class="input" name="name" value="${esc(S.name)}" autocomplete="off" maxlength="60" placeholder="Shop helper"><small class="field-msg">${esc(nameErr() || (S.name.trim() ? `Its internal name is ${slugOf(S.name)}.` : ''))}</small></label>
        <label class="field"><span>Title</span><input class="input" name="title" value="${esc(S.title)}" autocomplete="off" maxlength="80" placeholder="Marketing assistant"></label></div>
        <label class="field"><span>What this agent is for</span><textarea class="input" name="desc" rows="3" placeholder="Writes captions for the shop and checks them against the brand rules.">${esc(S.desc)}</textarea><small class="field-msg">The agent reads this first in every chat. Two sentences are enough.</small></label>
        ${admin && people.length > 1 ? `<label class="field"><span>Belongs to</span><select class="input" name="owner">${people.map(p => `<option value="${esc(p.id)}"${p.id === S.owner ? ' selected' : ''}>${esc(p.name || p.username)}</option>`).join('')}</select><small class="field-msg">This person has full control and can share it.</small></label>` : ''}
      </div>`) + (A.phone() ? fold('How to start.', `<span class="ag-how-say">${esc(howSay())}</span>`, how()) : card('How to start.', how())),
    () => card('Model.', `<div class="form"><div class="field"><span>Model</span>${modelBtn()}<small class="field-msg">${provs.length ? 'You can change it any time on Models.' : 'No model account is signed in, so it uses the main agent\'s model.'}</small></div>
        <div class="field"><span>Effort</span>${seg('effort', [['low', 'Low'], ['medium', 'Medium'], ['high', 'High']], S.effort, 'Effort')}<small class="field-msg">How hard it thinks before it answers. Higher is slower and costs more.</small></div></div>`),
    () => card('Skills.', S.how !== 'fresh' ? `<p class="card-note">A copy brings ${esc(A.agentName(S.from))}'s skills. Turn any off on its Skills page once it is made.</p>`
      : skl.length ? `<p class="card-note ag-gap">It gets the main agent's skills. Untick the ones it does not need.</p><div class="ag-checks">${skl.map(s => `<label class="ag-check"><input type="checkbox" name="sk" value="${esc(s.name)}"${S.off.has(s.name) ? '' : ' checked'}><span>${esc(sentence(s.description || s.name))}</span></label>`).join('')}</div>`
        : '<p class="card-note">The main agent has no skills yet. Add them later on Skills.</p>'),
    () => card('Apps.', S.how !== 'fresh' ? `<p class="card-note">A copy brings ${esc(A.agentName(S.from))}'s apps.</p>`
      : appl.length ? `<p class="card-note ag-gap">Apps give it tools, such as Gmail or a database. These are the main agent's apps.</p><div class="ag-checks">${appl.map(a => `<label class="ag-check"><input type="checkbox" name="app" value="${esc(a.name)}"${S.apps.has(a.name) ? ' checked' : ''}><span>${esc(a.name)}</span></label>`).join('')}</div>`
        : '<p class="card-note">No app is connected yet. Add them later on Apps.</p>'),
    () => {
      const m = S.model ? modelName(S.model.split('|').slice(1).join('|'), opts) : 'Same as the main agent';
      const nSk = S.how === 'fresh' ? skl.length - S.off.size : null, nAp = S.how === 'fresh' ? [...S.apps] : null;
      return card('Review.', kv([
        ['Name', esc(S.name.trim()) + `<small class="card-note">Internal name ${esc(slugOf(S.name))}.</small>`],
        S.title.trim() && ['Title', esc(S.title.trim())],
        ['What it is for', esc(S.desc.trim())],
        ['Starts from', S.how === 'fresh' ? 'Fresh.' : (S.how === 'all' ? 'A full copy of ' : 'The settings of ') + esc(A.agentName(S.from)) + '.'],
        ['Model', esc(m) + ', ' + S.effort + ' effort.'],
        ['Skills', nSk == null ? 'Copied.' : nSk ? plural(nSk, 'skill') + '.' : 'None.'],
        ['Apps', nAp == null ? 'Copied.' : nAp.length ? esc(nAp.join(', ')) + '.' : 'None.'],
        ['Memory', S.how === 'all' ? 'Copied.' : 'Starts empty.'],
      ]) + '<p class="card-note ag-gap-t">Nothing is made until you press Create.</p>');
    },
  ];
  const make = () => okBasics() ? `<span>You can create it now.</span><small>${esc(startsWith())}</small>` : '<span>Give it a name and say what it is for.</span><small>Three words are enough for now. Then you can create it, or choose its model, skills and apps first.</small>';
  const foot = () => S.at === 0 ? `<section class="card ag-make-now"><span class="two" id="ag-make">${make()}</span><span class="ag-make-foot"><span class="card-note">Step 1 of ${STEPS.length}.</span><span class="nd-acts">${btn('Choose Model, Skills and Apps', { attrs: `data-next${okBasics() ? '' : ' disabled'}` })}${btn('Create', { kind: 'dark', attrs: `data-create${okBasics() ? '' : ' disabled'}` })}</span></span></section>`
    : `<div class="ag-wiz-foot"><span class="card-note">Step ${S.at + 1} of ${STEPS.length}.</span><span class="grow"></span>${btn('Back', { kind: 'ghost', attrs: 'data-back' })}${btn(S.at === STEPS.length - 1 ? 'Create' : 'Next', { kind: 'dark', attrs: S.at === STEPS.length - 1 ? 'data-create' : 'data-next' })}</div>`;

  function draw() {
    el.innerHTML = head('Make a new agent.', 'Start fresh, or copy an agent you have. A full copy also takes its memory. Nothing is made until you press Create.')
      + `<div class="ag-wiz">${stepper()}${back && S.at === 0 ? `<div class="nd-note ag-draft">${icon('note')}<span>Your draft from before is back.</span>${btn('Start Over', { attrs: 'data-over' })}</div>` : ''}${panes[S.at]()}${foot()}</div>`;
    wirePick(el, '[data-seg="effort"]', v => { S.effort = v; keep(); });
  }
  const sync = () => {
    keep(); if (S.at !== 0) return;
    const no = !okBasics(); el.querySelectorAll('[data-next], [data-create]').forEach(b => { b.disabled = no; }); el.querySelector('#ag-make').innerHTML = make();
    const h = el.querySelector('.ag-how-say'); if (h) h.textContent = howSay();
  };
  el.oninput = e => {
    const t = e.target;
    if (t.name === 'name') { S.name = t.value; const f = t.closest('.field'), m = f.querySelector('.field-msg'), er = nameErr(); f.classList.toggle('bad', !!er); m.textContent = er || (S.name.trim() ? `Its internal name is ${slugOf(S.name)}.` : ''); }
    if (t.name === 'title') S.title = t.value;
    if (t.name === 'desc') S.desc = t.value;
    sync();
  };
  el.onchange = e => {
    const t = e.target;
    if (t.name === 'how') { S.how = t.value; el.querySelector('.ag-from').hidden = S.how === 'fresh'; }
    if (t.name === 'from') S.from = t.value;
    if (t.name === 'owner') S.owner = t.value;
    if (t.name === 'sk') t.checked ? S.off.delete(t.value) : S.off.add(t.value);
    if (t.name === 'app') t.checked ? S.apps.add(t.value) : S.apps.delete(t.value);
    sync();
  };
  el.onclick = async e => {
    const t = e.target;
    const photo = async () => { const b = await pickPhoto(A); if (b) { S.photo = b; S.photoUrl = URL.createObjectURL(b); S.pic = ''; keep(); draw(); } };
    if (t.closest('[data-photo]')) return photo();
    if (t.closest('[data-picture]')) {
      const v = await pickPicture(A, { name: S.name.trim() || 'the new agent', pic: S.pic || picOf(S.name || 'new').icon + ':' + picOf(S.name || 'new').color, photo: !!S.photo });
      if (v?.photo) return photo();
      if (v?.pic) { S.pic = v.pic; S.photo = null; keep(); draw(); }
      return;
    }
    const mp = t.closest('[data-mpick]');
    if (mp) { A.popover(mp, modelItems(), { alignLeft: true, checks: true, role: 'listbox', title: 'Model.', search: provs.reduce((n, p) => n + p.models.length, 0) > 12 ? 'Find a model' : false }); return; }
    if (t.closest('[data-back]')) { S.at--; draw(); return; }
    if (t.closest('[data-over]')) { forget(); Object.assign(S, first()); back = false; draw(); el.querySelector('[name="name"]').focus(); return; }
    if (t.closest('[data-create]')) { if (okBasics()) create(); return; }
    if (t.closest('[data-next]')) { if (!okBasics()) return; S.at++; draw(); el.querySelector('.ag-wiz')?.scrollIntoView({ block: 'start' }); }
  };
  draw();

  async function create() {
    const id = slugOf(S.name), [provider, ...mm] = (S.model || '|').split('|'), model = mm.join('|');
    const body = { name: id, description: S.desc.trim(), clone_from_default: false, clone_from: S.how !== 'fresh' ? S.from : undefined, clone_all: S.how === 'all', provider: provider || undefined, model: model || undefined,
      mcp_servers: S.how === 'fresh' && S.apps.size ? appl.filter(a => S.apps.has(a.name)) : undefined };
    const lines = [`Make ${S.name.trim()} with its model.`, 'Make its user and folder on the AI box.', 'Give it its name and picture.', S.how === 'fresh' && S.off.size ? `Leave out ${plural(S.off.size, 'skill')}.` : 'Set its skills.', 'Add it to your agents.'];
    const st = lines.map(() => 'wait'), msg = lines.map(() => '');
    const paint = (busy) => {
      const done = st.filter(x => x === 'ok').length;
      el.querySelector('.ag-wiz').innerHTML = stepper() + card(null, `<div class="ag-make"><div class="ag-make-top">${busy ? working(16) : icon(st.includes('bad') ? 'warn' : 'check', st.includes('bad') ? 'cau' : 'pos')}<b>${busy ? `Making ${esc(S.name.trim())}.` : st.includes('bad') ? `${esc(S.name.trim())} is made, with a step to finish.` : `${esc(S.name.trim())} is ready.`}</b><span class="grow"></span><span class="card-note">${done} of ${lines.length}</span></div>
        <ol class="ag-log">${lines.map((l, i) => `<li data-st="${st[i]}">${st[i] === 'ok' ? icon('check') : st[i] === 'bad' ? icon('warn') : st[i] === 'run' ? working(14) : '<i></i>'}<span>${esc(l)}${msg[i] ? `<small>${esc(msg[i])}</small>` : ''}</span></li>`).join('')}</ol></div>`)
        + (busy ? '' : `<div class="ag-wiz-foot"><span class="grow"></span>${btn('Open ' + esc(S.name.trim()), { href: A.href('agents', 'profiles', id) })}${btn('Chat With It', { kind: 'dark', icon: 'chat', href: A.href('chat', id) })}</div>`);
    };
    const step = async (i, fn) => { st[i] = 'run'; paint(true); try { const m = await fn(); st[i] = 'ok'; if (m) msg[i] = m; } catch (e) { st[i] = 'bad'; msg[i] = e.message || 'It did not finish.'; } };
    paint(true);
    st[0] = 'run'; paint(true);
    try { const res = await A.h('/profiles', 'default', { body }); st[0] = 'ok'; forget(); if (model && res?.model_set === false) msg[0] = 'Its model was not saved. Pick it on Models.'; }
    catch (e) { st[0] = 'bad'; msg[0] = e.message || 'The agent was not made.'; paint(false); el.querySelector('.ag-wiz-foot').innerHTML = `<span class="grow"></span>${btn(S.at ? 'Back to Review' : 'Back', { kind: 'dark', attrs: 'data-retry-wiz' })}`; el.querySelector('[data-retry-wiz]').onclick = draw; return; }
    await step(1, async () => { const s = await A.ui('/accounts/setup-agent', { body: { name: id } }); if (s?.ok === false) throw new Error((s.failed || []).join(' ') || 'A step did not finish. Finish it on Agents.'); });
    await step(2, async () => {
      await A.ui('/identities/' + encodeURIComponent(id), { method: 'PUT', body: { name: S.name.trim(), title: S.title.trim(), ...(S.pic ? { pic: S.pic } : {}) } });
      if (S.photo) await A.ui('/avatar/' + encodeURIComponent(id), { method: 'PUT', body: S.photo });
      if (admin && S.owner && S.owner !== A.me.id) await A.ui(`/agents/${encodeURIComponent(id)}/owner`, { method: 'PUT', body: { user: S.owner } });
    });
    await step(3, async () => {
      for (const n of S.how === 'fresh' ? S.off : []) await A.h('/skills/toggle', id, { method: 'PUT', body: { name: n, enabled: false } });
      if (S.effort !== 'medium') { const c = await A.h('/config', id); c.agent = c.agent || {}; c.agent.reasoning_effort = S.effort; await A.h('/config', id, { method: 'PUT', body: { config: c } }); }
    });
    await step(4, async () => { A.agents = [...A.agents, id]; A.ids = await A.ui('/identities').catch(() => A.ids); });
    paint(false);
  }
}
