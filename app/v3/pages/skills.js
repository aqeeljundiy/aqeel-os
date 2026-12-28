// Abilities › Skills (boards apps10_aqeelos_abilities_skills, _toolgroups, _findskills). One agent at a time, picked
// in the header bar. Addresses: #/abilities/skills (Installed), .../tools (Tool groups), .../find (Find more skills).
// Data (old front end pages.js, agent-controls.js): /hapi/skills, /hapi/skills/content, /hapi/tools/toolsets,
// /hapi/skills/hub/{sources,search,preview,scan}, /ui/skills-policy (who may use a skill, who added it).
// Changes: PUT /hapi/skills/toggle|content, POST /hapi/skills, POST /hapi/skills/hub/{install,uninstall,update},
// PUT /hapi/tools/toolsets/<name>, PUT /hapi/tools/toolsets/<name>/{env,provider}.
// Under Installed: the skills Code uses on the person's own computers (code-parts.js).
import { icon } from '../icons.js';
import { esc, plural, wordsLow, words, dmy, alone, sentence } from '../fmt.js';
import { head, card, btn, tag, empty, note, skHead, skLines, table, toggle, scopes, seg, kv, field, setHead } from '../ui.js';
import { bar, dot, Count } from './lib.js';
import { linkTabs, pageTabs, wideBar, titleCase, agentPick, abAgent, radios, wireFolds, line, drawerOf, remark, ctl, ctlSearch, wireCtl, friendly, nameWithSlug, sharedWord, loadNames, labelOf, explain } from './abilities-kit.js';
import { copyTargets, copyToAgents, whoGets, duplicate, nameIt, nameable } from './abilities-share.js';
import { pic, toolPic, withPic } from '../pictures.js';
import { needCard } from './needs.js';
import { md } from '../md.js';
import { brandLogo } from '../cues.js';

const pretty = s => { const t = String(s || 'other').replace(/[-_]+/g, ' ').trim(); return (t.charAt(0).toUpperCase() + t.slice(1)).replace(/\b(ai|api|mcp|seo|ui|pdf)\b/gi, w => w.toUpperCase()); };
const builtIn = s => s.provenance === 'bundled' || s.source === 'builtin';
const skillTag = s => s.broken || s.error ? tag('Not working', 'neg') : (s.requires_env || []).length && s.missing ? tag('Needs a key', 'cau') : s.update_available ? tag('Update ready', 'blue') : s.enabled === false ? tag('Off', 'grey') : tag('On', 'pos');
// plain words for the tool groups (old pages.js TS_INFO): what it does and, for the risky ones, what can go wrong
const TS = {
  web: ['Searches the web and reads pages', 'low'], search: ['Searches the web for answers', 'low'],
  browser: ['Opens websites in a real browser, then clicks, types and fills in forms', 'medium', 'Acts on websites with the sign-ins it has: it can submit forms, post and buy'],
  terminal: ['Runs commands on the AI box', 'high', 'Can change or delete anything its user can reach on the AI box, and install software'],
  file: ['Reads, writes and edits files on the AI box', 'medium', 'Can overwrite or delete files'],
  code_execution: ['Writes and runs small programs to work things out', 'high', 'The code runs with the same reach as the terminal'],
  computer_use: ['Uses a computer screen with the mouse and keyboard', 'high', 'Can press anything on its screen, including buttons that send, pay or delete'],
  vision: ['Looks at images and screenshots and says what is in them', 'low'], image_gen: ['Makes images from a description', 'low'], video_gen: ['Makes short videos from a description', 'low'],
  tts: ['Turns text into spoken audio', 'low'], skills: ['Finds and follows its skills, and writes new ones', 'low'], memory: ['Remembers things about you and its work between chats', 'low'],
  session_search: ['Looks back through earlier chats', 'low'], todo: ['Keeps a to-do list while it works through a task', 'low'], clarify: ['Asks you a question when something is unclear', 'low'],
  delegation: ['Hands parts of a task to helper agents that work side by side', 'medium'], cronjob: ['Creates and changes schedules', 'medium'],
  send_message: ['Sends messages to your channels, like Telegram or WhatsApp', 'medium'], messaging: ['Sends messages to your channels, like Telegram or WhatsApp', 'medium'],
  homeassistant: ['Controls smart home devices through Home Assistant', 'medium'], moa: ['Asks several models and combines their answers on hard questions', 'low'],
  kanban: ['Works with tasks on the boards', 'low'], mcp: ['Uses the tools of connected apps', 'medium'],
};
const tsInfo = t => { const x = TS[String(t.name).replace(/[-\s]/g, '_')] || []; return { say: x[0] || alone(String(t.description || '').split('\n')[0]) || `Tools for ${String(t.label || pretty(t.name)).toLowerCase()}`, risk: x[1] || 'low', warn: x[2] || '' }; };
const riskTag = r => r === 'high' ? tag('High risk', 'neg') : r === 'medium' ? tag('Medium risk', 'cau') : tag('Low risk', 'grey');
// where a skill comes from, in its own spelling: GitHub, not Github
const srcName = s => (/^[a-z0-9]+([-_][a-z0-9]+)*$/.test(String(s || '')) ? friendly(s) : pretty(s));
const isBroken = s => !!(s.broken || s.error);
const S = { scope: 'all', q: '', open: {}, by: 'agent', mxOpen: null, hub: { cat: 'popular', q: '', src: 'all' } };

export async function render(A, r, el) {
  await A.css('abilities');
  const view = r.arg[0] === 'tools' ? 'tools' : r.arg[0] === 'find' ? 'find' : 'installed';
  let agent = abAgent(A);
  const base = A.href('abilities', 'skills');
  const pick = agentPick(A, agent, a => { abAgent(A, a); render(A, r, el); });
  const tabs0 = (nSk, nTs) => linkTabs([[base, 'Installed', nSk], [base + '/tools', 'Tool groups', nTs], [base + '/find', 'Find more skills']], view === 'tools' ? base + '/tools' : view === 'find' ? base + '/find' : base, 'Skill views');
  if (view !== 'installed') A.crumb(view === 'tools' ? 'Tool groups' : 'Find more skills');
  // the top bar holds actions only; the tabs stand alone under the heading, and what works on the list is the row below them
  const tabs = (nSk, nTs) => pageTabs(tabs0(nSk, nTs));
  const be = bar(A, view === 'installed' ? { buttons: btn('Learn a Skill', { icon: 'sparkle', act: 'learn', attrs: 'data-wide' }) + btn('New Skill', { kind: 'dark', icon: 'plus', act: 'new', attrs: 'data-main data-keep-ph' }) } : {});
  wideBar();
  let draw = null;
  el._abWire = () => wireCtl(el, { pick, onSearch: view === 'installed' ? q => { S.q = q; draw?.(); } : null });
  if (view === 'installed') {
    be.querySelector('[data-act="learn"]').onclick = () => learn(A, agent);
    be.querySelector('[data-act="new"]').onclick = () => newSkill(A, agent, () => render(A, r, el));
  }
  el.innerHTML = skHead() + `<div class="card">${skLines(8)}</div>`;
  const list = k => x => (Array.isArray(x) ? x : Array.isArray(x?.[k]) ? x[k] : x);
  // Connections is the one source for who has a skill (audit round 2: Skills said All agents, Connections said Nobody)
  const [skills, sets, pol, cx] = await Promise.all([A.h('/skills', agent).then(list('skills')).catch(e => e), A.h('/tools/toolsets', agent).then(list('toolsets')).catch(e => e), A.ui('/skills-policy').catch(() => ({})), view === 'installed' ? A.ui('/connections').catch(() => null) : null, loadNames(A)]);
  if (!r.alive()) return;
  if (Array.isArray(skills)) await explain(A, 'skill', skills.map(s => ({ id: s.name, name: s.name, desc: s.description })));
  if (!r.alive()) return;
  if (Array.isArray(skills)) for (const s of skills) s.description = labelOf('skill', s.name)?.description || s.description;
  const nSk = Array.isArray(skills) ? skills.length : null, nTs = Array.isArray(sets) ? sets.length : null;
  if (view === 'tools') return tools(A, r, el, agent, sets, tabs(nSk, nTs), pick);
  if (view === 'find') return find(A, r, el, agent, skills, tabs(nSk, nTs), pick);
  // the part of the person's own computers comes after the list and is put back each time the list draws itself
  let own = null; el._ownPart = () => own?.place(S.q);
  import('./code-parts.js').then(m => { if (!r.alive()) return; own = m.skillsPart(A, r, el); el._ownPart(); }).catch(() => {});
  const leave = () => { own?.leave(); el._ownPart = null; };
  if (!Array.isArray(skills)) { el.innerHTML = head('Skills', '') + tabs(nSk, nTs) + ctl(pick.html) + A.fail('the skills', skills); el._abWire(); return leave; }
  draw = () => installed(A, r, el, agent, skills, { ...(pol || {}), cx }, tabs(nSk, nTs), pick);
  draw();
  return leave;
}

// ---------------------------------------------------------------- installed
function installed(A, r, el, agent, list, pol, tabsHtml, pick) {
  const name = A.agentName(agent), own = list.filter(s => !builtIn(s)), upd = list.filter(s => s.update_available), ups = upd.length, bad = list.filter(isBroken);
  const off = list.filter(s => s.enabled === false).length;
  const has = `${name} has ${Count(list.length, 'skill').replace(/^./, c => c.toLowerCase())}`, upSay = `${wordsLow(ups)} ${ups === 1 ? 'has' : 'have'} an update`;
  // what is broken comes first; how many there are then opens the line under it
  const title = !list.length ? `${name} has no skills yet` : bad.length ? `${plural(bad.length, 'skill')} ${bad.length === 1 ? 'is' : 'are'} not working${ups ? `, ${upSay}` : ''}` : `${plural(list.length, 'skill')}, ${ups ? upSay : off ? `${off} ${off === 1 ? 'is' : 'are'} off` : 'all on'}`;
  const how = `A skill is a set of instructions the agent reads when a task needs it. ${!own.length ? 'All came with the engine.' : own.length === list.length ? `All ${list.length === 1 ? 'was' : 'were'} added on this OS.` : `${words(list.length - own.length)} came with the engine and ${wordsLow(own.length)} ${own.length === 1 ? 'was' : 'were'} added on this OS.`} Learn a Skill turns a chat that went well into a new one.`;
  // a broken skill: its own reason when the engine gives one, and the button that opens it
  const badRows = bad.slice(0, 3).map((s, i) => ({ tone: 'neg', title: `${friendly(s.name, 'skill')} is not working`, text: `${typeof s.error === 'string' && s.error ? sentence(s.error) + ' ' : ''}${name} cannot use it until it is fixed. Check its instructions${builtIn(s) ? '' : ', or uninstall it'}.`, acts: btn('Open the Skill', { kind: i ? '' : 'dark', act: 'open-bad', attrs: `data-sk="${esc(s.name)}"` }) }));
  const one = upd[0] && titleCase(friendly(upd[0].name, 'skill')), upWord = ups === 1 ? `Update ${one.length > 28 ? 'the Skill' : one}` : `Update All ${ups}`;
  const pool = S.scope === 'own' ? own : S.scope === 'built' ? list.filter(builtIn) : list;
  const shown = pool.filter(s => !S.q || (s.name + ' ' + friendly(s.name, 'skill') + ' ' + (s.description || '') + ' ' + (s.category || '')).toLowerCase().includes(S.q));
  const cats = [...new Set(shown.map(s => s.category || 'other'))].sort((a, b) => a.localeCompare(b));
  // the same owner Connections shows (connections.mjs): who added it, else the main agent, whose copy new agents get
  const cxRow = s => (pol.cx?.rows || []).find(x => x.type === 'skill' && (x.id || x.name) === s.name);
  const owner = s => { const x = cxRow(s), o = x?.owner || pol.owners?.[s.name] || (A.agents.includes('default') ? 'default' : A.agents[0]); return esc(A.agentName(o) || o); };
  // the same words Connections uses: which agents have it on (Everyone, Only Donna, Nobody); else who may have it
  const users = s => { const x = cxRow(s); if (x) return esc(sharedWord(A, x.users, (pol.cx.agents || A.agents).length)); const l = pol.restricted?.[s.name]; return Array.isArray(l) && l.length ? esc(l.length > 2 ? `${A.agentName(l[0])} and ${plural(l.length - 1, 'more')}` : l.map(a => A.agentName(a)).join(', ')) : Array.isArray(pol.open) && !pol.open.some(k => k.split('/').pop() === s.name) ? 'Not shared' : 'Everyone'; };
  const rows = cats.flatMap(c => {
    const inC = shown.filter(s => (s.category || 'other') === c), open = S.q ? true : S.open[c] ?? (cats.length < 4 || cats.indexOf(c) < 2);
    return [{ cls: 'grp', c: [`<button type="button" data-fold="${esc(c)}" aria-expanded="${open}">${icon('down', 'chev')}${icon('folder')}<span>${esc(pretty(c))}</span><span class="count">${inC.length}</span></button>`, '', '', ''] },
      ...inC.map(s => ({ a: `data-in="${esc(c)}" data-open="${esc(s.name)}" tabindex="0"${open ? '' : ' hidden'}`, cls: 'click', c: [withPic(pic(s.name, s.description), `<span class="two sk-name"><span>${nameWithSlug(s.name, 'skill')}</span><small>${esc(alone(s.description || ''))}</small></span>`), owner(s), users(s), skillTag(s)] }))];
  });
  const tbl = rows.length ? table([{ l: 'Skill' }, { l: 'Belongs to', mid: 1 }, { l: 'Who can use', mid: 1 }, { l: 'Status', end: 1 }], rows, { cls: 'sk-tbl' })
    : S.q ? `<div class="card-body">${empty(`No skill matches ${esc(S.q)}`, 'Try fewer letters, or find one in the catalog', 'search')}</div>` : '';
  el.innerHTML = head(esc(title), bad.length ? esc(has) : '', how) + tabsHtml + needCard(badRows)
    + (list.length ? ctl(ctlSearch('Find a skill', S.q), pick.html, scopes('sk', [['all', 'All', list.length], ['own', 'Added on this OS', own.length], ['built', 'Built in', list.length - own.length]].filter(x => x[0] === 'all' || x[2]), S.scope),
      ups ? `<span class="grow"></span><button class="btn sk-up" type="button" data-act="update-all" aria-label="${esc(upWord)}">${icon('refresh')}<span class="ab-long">${esc(upWord)}</span><span class="ab-short">Update</span></button>` : '')
      + card(null, tbl || `<div class="card-body">${empty('Nothing here', S.scope === 'own' ? 'No skill was added on this OS yet' : 'No built-in skill is installed', 'sparkle')}</div>`, { flush: true, foot: `<span class="card-note">Open a skill to turn it on or off for ${esc(name)}</span>` })
      : ctl(pick.html) + card(null, empty(`${esc(name)} has no skills of its own yet`, 'Built-in skills still work. Add one from the catalog.', 'sparkle', '', btn('Find More Skills', { href: A.href('abilities', 'skills', 'find') }))));
  // one dark button on a page: while a skill needs fixing it is that one
  document.querySelector('#bar-extra [data-act="new"]')?.classList.toggle('btn-dark', !bad.length);
  wireFolds(el); el._abWire?.(); remark(el); el._ownPart?.();
  el.onclick = async e => {
    const f = e.target.closest('tr.grp button[data-fold]'); if (f) { S.open[f.dataset.fold] = f.getAttribute('aria-expanded') === 'true'; return; }
    const sc = e.target.closest('[data-scope="sk"] [data-v]'); if (sc) { S.scope = sc.dataset.v; installed(A, r, el, agent, list, pol, tabsHtml, pick); return; }
    if (e.target.closest('[data-act="update-all"]')) { if (await A.act(e.target.closest('button'), () => A.h('/skills/hub/update', agent, { method: 'POST', body: {} }), 'Skills updated') !== undefined) render(A, r, el); return; }
    const fix = e.target.closest('[data-act="open-bad"]'); if (fix) return openSkill(A, r, el, agent, list.find(s => s.name === fix.dataset.sk), owner, users);
    const row = e.target.closest('tr[data-open]'); if (row) openSkill(A, r, el, agent, list.find(s => s.name === row.dataset.open), owner, users);
  };
  el.onkeydown = e => { if (e.key === 'Enter' && e.target.matches('tr[data-open]')) e.target.click(); };
}

async function openSkill(A, r, el, agent, s, owner, users) {
  if (!s) return;
  let mode = 'preview', text = null;
  // round 3: no subline that only repeats the title; the row behind stays highlighted; unknown values are left out
  const same = (a, b) => String(a || '').replace(/\.$/, '').trim().toLowerCase() === String(b || '').replace(/\.$/, '').trim().toLowerCase();
  const d = drawerOf(A, { title: esc(friendly(s.name, 'skill')), sub: same(s.description, friendly(s.name, 'skill')) ? '' : esc(alone(s.description || '')), label: friendly(s.name, 'skill'), body: skLines(5), mark: [el, 'data-open', s.name] });
  const changed = s.updated_at || s.installed_at || s.modified_at;
  // the instructions' own first heading is often the raw slug: show the friendly name instead
  const prose = t => t.replace(/^---[\s\S]*?---\s*/, '').trim().replace(/^#\s+(.+)\n?/, (m, h) => '# ' + (h.trim() === s.name ? friendly(s.name, 'skill') : h.trim()) + '\n');
  const body = d.querySelector('.drawer-body'), foot = d.querySelector('.drawer-foot');
  const x = { kind: 'skill', name: s.name, id: s.name, label: friendly(s.name, 'skill'), from: agent }, again = () => { A.closeDrawer(); render(A, r, el); };
  const uninstall = async () => {
    if (await A.confirm({ title: `Uninstall ${friendly(s.name, 'skill')}?`, body: `${A.agentName(agent)} stops using it at once. Chats that used it keep their answers.`, yes: 'Uninstall' })
      && await A.act(foot.querySelector('[data-act="more"]'), () => A.h('/skills/hub/uninstall', agent, { method: 'POST', body: { name: s.name } }), 'Uninstalled') !== undefined) again();
  };
  const more = () => [A.isAdmin() && A.agents.length > 1 && { label: 'Who Can Use It', icon: 'eye', run: () => whoGets(A, s, x.label, () => render(A, r, el)) },
    copyTargets(A, agent).length && { label: 'Copy to Other Agents', icon: 'users', run: () => copyToAgents(A, x, () => render(A, r, el)) },
    A.mayEdit(agent, 'skills') && { label: 'Make a Second Copy', icon: 'copy', run: () => duplicate(A, x, again) },
    nameable(A, 'skill') && { label: 'Name and Description', icon: 'note', run: () => nameIt(A, { ...x, name: x.label, description: s.description }, again) },
    !builtIn(s) && { label: 'Uninstall', icon: 'trash', danger: true, run: uninstall }].filter(Boolean);
  const paint = () => {
    body.innerHTML = `<div class="ab-form"><div class="ab-swrow"><span class="two"><span>On for ${esc(A.agentName(agent))}</span><small>Off keeps the skill, but the agent stops reading it</small></span>${toggle(s.enabled !== false, 'data-sk-on', 'On for ' + A.agentName(agent))}</div>
      ${kv([['Status', skillTag(s)], ['Belongs to', owner(s)], ['Who can use', users(s)], ['Came from', builtIn(s) ? 'Built in' : 'Added on this OS'], ['Folder', esc(pretty(s.category))], s.version ? ['Version', esc(s.version + (s.update_available ? ', an update is ready' : ''))] : null, changed ? ['Changed', esc(dmy(changed))] : null])}
      ${seg('skv', [['preview', 'Preview'], ['edit', 'Edit']], mode, 'Show')}
      ${text == null ? skLines(4) : mode === 'preview' ? `<div class="md sk-md">${prose(text) ? md(prose(text)) : '<p>This skill has no instructions yet</p>'}</div>` : `<label class="field"><span>Instructions</span><textarea class="input sk-edit" rows="14" spellcheck="false">${esc(text)}</textarea></label>`}</div>`;
    foot.innerHTML = mode === 'edit' ? `<span class="grow"></span>${btn('Cancel', { act: 'cancel' })}${btn('Save', { kind: 'dark', act: 'save' })}`
      // never a dead greyed button: Uninstall only for a skill added on this OS, Update only when one is waiting
      : `${more().length ? btn('More', { act: 'more', attrs: 'aria-haspopup="menu"' }) : ''}<span class="grow"></span>${s.update_available ? btn('Update', { kind: 'dark', act: 'up' }) : `<span class="card-note">${builtIn(s) ? 'Built in. Turn it off to stop using it' : 'No update is waiting'}</span>`}`;
  };
  paint();
  try { text = (await A.h('/skills/content', agent, { q: { name: s.name } })).content ?? ''; } catch (e) { body.innerHTML = A.fail('the instructions', e); return; }
  paint();
  d.onclick = async e => {
    const v = e.target.closest('[data-seg="skv"] [data-v]'); if (v) { mode = v.dataset.v; paint(); return; }
    const sw = e.target.closest('[data-sk-on]');
    if (sw) { const on = sw.getAttribute('aria-checked') !== 'true'; sw.setAttribute('aria-checked', on); if (await A.act(null, () => A.h('/skills/toggle', agent, { method: 'PUT', body: { name: s.name, enabled: on } }), on ? 'On' : 'Off') === undefined) sw.setAttribute('aria-checked', !on); else s.enabled = on; return; }
    const b = e.target.closest('[data-act]'); if (!b) return;
    if (b.dataset.act === 'cancel') { mode = 'preview'; paint(); }
    if (b.dataset.act === 'save') { const t = body.querySelector('textarea').value; if (await A.act(b, () => A.h('/skills/content', agent, { method: 'PUT', body: { name: s.name, content: t } }), 'Saved') !== undefined) { text = t; mode = 'preview'; paint(); } }
    if (b.dataset.act === 'up' && await A.act(b, () => A.h('/skills/hub/update', agent, { method: 'POST', body: { name: s.name } }), 'Updated') !== undefined) { d.querySelector('[data-close]')?.click(); render(A, r, el); }
    if (b.dataset.act === 'more') return A.popover(b, more(), { alignLeft: true, title: x.label });
  };
}

async function newSkill(A, agent, done) {
  const v = await A.form({ title: 'New skill', sub: `Write the instructions ${A.agentName(agent)} reads when a task needs them`, wide: true, yes: 'Add Skill', fields: [
    { name: 'name', label: 'Name', required: true, placeholder: 'weekly-report', hint: 'Small letters, numbers and dashes' },
    { name: 'category', label: 'Folder', placeholder: 'marketing' },
    { name: 'description', label: 'When to use it', required: true, placeholder: 'Builds the weekly report from the sales sheet' },
    { name: 'body', label: 'Instructions', type: 'textarea', required: true }] });
  if (!v) return;
  const name = v.name.trim().toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-+|-+$/g, '');
  const content = `---\nname: ${name}\ndescription: ${v.description.trim()}\n---\n\n${v.body.trim()}\n`;
  if (await A.act(null, () => A.h('/skills', agent, { method: 'POST', body: { name, content, category: v.category.trim() || undefined } }), 'Skill added') !== undefined) done();
}

// Learn a Skill: a new chat with the agent, its box already holding the ask (the composer keeps drafts per chat)
function learn(A, agent) {
  try { localStorage.setItem(`draft:${agent}:new`, JSON.stringify('Look at the last chat that went well and turn how you did it into a new skill. Show me the skill before you save it.')); } catch (e) { /* private mode */ }
  A.go(A.href('chat', agent, 'new'));
}

// ---------------------------------------------------------------- tool groups
// two ways to look at the same switches (23 Dec 2026): one agent's groups, or every group with all agents side by side
const HOT = new Set(['terminal', 'code_execution', 'computer_use']);
const MX = {};   // what each agent answered, kept while the page is open
async function tools(A, r, el, agent, sets, tabsHtml, pick) {
  const intro = 'A tool group is a set of things the agent can do, like search the web or run commands. Risky groups ask before they turn on. A group that needs a key asks for it first.';
  if (!Array.isArray(sets)) { el.innerHTML = head('Tool groups', '') + tabsHtml + ctl(pick.html) + A.fail('the tool groups', sets); el._abWire?.(); return; }
  MX[agent] = sets;
  const ags = A.agents.filter(a => (A.mayEdit ? A.mayEdit(a) : true)), byTabs = () => (ags.length > 1 ? seg('tsby', [['agent', 'By agent'], ['group', 'By tool group']], S.by, 'How to look at the tool groups') : '');
  if (S.by === 'group' && ags.length < 2) S.by = 'agent';
  const again = () => { Object.keys(MX).forEach(k => delete MX[k]); render(A, r, el); };
  const mayHere = A.mayEdit ? A.mayEdit(agent) : true;
  const oneTitle = () => { const on = sets.filter(t => t.enabled && t.configured !== false), need = sets.filter(t => t.configured === false); const uses = `${A.agentName(agent)} uses ${on.length} of ${sets.length}`; return [on.length, ...(need.length ? [`${plural(need.length, 'tool group')} ${need.length === 1 ? 'needs' : 'need'} setting up`, uses] : [`${uses} tool groups`, ''])]; };
  const drawOne = () => {
    const [n, title, line] = oneTitle();
    let dark = false;
    const rows = sets.map(t => {
      const i = tsInfo(t), setupNow = t.configured === false, d = setupNow && mayHere && !dark; if (d) dark = true;
      return `<div class="ab-line ts-row${setupNow ? ' ts-need' : ''}">${toolPic(t.name, i.say)}<span class="two ab-grow"><span>${esc(t.label || pretty(t.name))}</span><small>${esc(i.say)}</small></span><span class="ab-end">${setupNow ? tag('Needs setup', 'cau') : ''}${riskTag(i.risk)}${!mayHere ? (setupNow ? '' : tag(t.enabled ? 'On' : 'Off', t.enabled ? 'pos' : 'grey')) : setupNow ? btn('Set Up', { kind: d ? 'dark' : '', act: 'setup', attrs: `data-ts="${esc(t.name)}"` }) : toggle(t.enabled, `data-ts-sw="${esc(t.name)}"`, t.label || t.name)}</span></div>`;
    }).join('');
    el.innerHTML = head(esc(title), esc(line), intro) + tabsHtml + ctl(pick.html, byTabs()) + card(esc(`${A.agentName(agent)}’s tool groups`), `<div class="ch-rows">${rows}</div>`, { flush: true, right: `<span class="ch-meta ts-n">${n} on</span>` });
    el._abWire?.();
  };
  const drawAll = async () => {
    el.innerHTML = head('Tool groups', '', intro) + tabsHtml + ctl(byTabs()) + `<section class="card" id="ts-all"><div class="card-head"><h3>All agents</h3></div><div class="card-body">${skLines(4)}</div></section>`;
    el._abWire?.();
    await Promise.all(ags.map(a => MX[a] || A.h('/tools/toolsets', a).then(x => { MX[a] = Array.isArray(x) ? x : x?.toolsets || []; }).catch(() => null)));
    if (r.alive() && S.by === 'group') { matrix(A, el, ags); watchWidth(A, el, ags); }
  };
  const draw = () => (S.by === 'group' ? drawAll() : drawOne());
  el.onclick = async e => {
    const sw = e.target.closest('[data-ts-sw],[data-mx]');
    if (sw && !sw.disabled) {
      const ts = sw.dataset.tsSw || sw.dataset.mx, who = sw.dataset.ag || agent, turnOn = sw.getAttribute('aria-checked') !== 'true';
      if (turnOn && (HOT.has(ts) || tsInfo({ name: ts }).risk === 'high') && !await A.confirm({ title: `Let ${A.agentName(who)} ${ts === 'terminal' ? 'run commands' : 'use ' + (sets.find(x => x.name === ts)?.label || pretty(ts)).toLowerCase()}?`, body: `${tsInfo({ name: ts }).warn} ${A.agentName(who)} asks you before each step unless the chat is set to Allow all`, yes: 'Turn On', danger: false })) return;
      sw.setAttribute('aria-checked', turnOn);
      if (await A.act(null, () => A.h('/tools/toolsets/' + encodeURIComponent(ts), who, { method: 'PUT', body: { enabled: turnOn } }), turnOn ? 'On' : 'Off') === undefined) { sw.setAttribute('aria-checked', !turnOn); return; }
      const t = (MX[who] || []).find(x => x.name === ts); if (t) t.enabled = turnOn;
      // the words follow the switch: the headline and count of one agent, or the group's own line on a phone
      if (S.by === 'agent') { const [n, title, line] = oneTitle(), c = el.querySelector('.ts-n'); setHead(el, title, line); if (c) c.textContent = `${n} on`; }
      else { const s = el.querySelector(`[data-ts-say="${CSS.escape(ts)}"]`); if (s) s.textContent = groupSay(A, ags, ts); }
      return;
    }
    const b = e.target.closest('[data-act="setup"]');
    if (b) { const n = b.dataset.ts, whoSet = b.dataset.ag ? [b.dataset.ag] : S.by === 'group' ? ags.filter(a => (MX[a] || []).some(t => t.name === n && t.configured === false)) : [agent]; return setup(A, whoSet, (MX[whoSet[0]] || sets).find(t => t.name === n), again); }
    const v = e.target.closest('[data-seg="tsby"] [data-v]'); if (v) { S.by = v.dataset.v; draw(); el.querySelector(`[data-seg="tsby"] [data-v="${S.by}"]`)?.focus(); }
  };
  draw();
}

// one group across the agents, in a sentence: on for all, for whom only, or for how many
const cellOf = (a, n) => (MX[a] || []).find(t => t.name === n);
export function groupSay(A, ags, n) {
  const have = ags.filter(a => cellOf(a, n)), need = have.filter(a => cellOf(a, n).configured === false), all = have.length === 1 ? A.agentName(have[0]) : `all ${wordsLow(have.length)} agents`;
  if (!have.length) return 'No agent has it';
  if (need.length === have.length) return `It needs setting up for ${all}`;
  const on = have.filter(a => cellOf(a, n).enabled && cellOf(a, n).configured !== false), off = have.filter(a => !on.includes(a) && !need.includes(a));
  const s = !off.length && !need.length ? `On for ${all}` : !on.length ? `Off for ${need.length ? Count(off.length, 'agent').toLowerCase() : all}` : on.length === 1 ? `On for ${A.agentName(on[0])} only` : off.length === 1 && !need.length ? `On for ${wordsLow(on.length)} agents, off for ${A.agentName(off[0])}` : `On for ${wordsLow(on.length)} of ${wordsLow(have.length)} agents`;
  return need.length ? `${s}. It needs setting up for ${need.length === 1 ? A.agentName(need[0]) : need.length + ' of them'}.` : s;
}
// a table only where every agent's column fits; else one row per group that opens to its agents, never a table cut at the edge
const fits = (el, n) => !globalThis.AQ?.phone?.() && el.clientWidth >= 300 + 88 + n * 104 + 40;
let mxObs = null;
function watchWidth(A, el, ags) {
  mxObs?.disconnect(); let was = fits(el, ags.length);
  mxObs = new ResizeObserver(() => { if (!el.querySelector('#ts-all')) { mxObs.disconnect(); return; } const now = fits(el, ags.length); if (now !== was) { was = now; matrix(A, el, ags); } });
  mxObs.observe(el);
}
function matrix(A, el, ags) {
  const box = el.querySelector('#ts-all'); if (!box) return;
  const all = ags.flatMap(a => MX[a] || []), names = [...new Set(all.map(t => t.name))], first = n => all.find(t => t.name === n), label = n => first(n)?.label || pretty(n);
  const needs = names.filter(n => ags.some(a => cellOf(a, n)?.configured === false));
  const share = `${plural(ags.length, 'agent')} ${ags.length === 1 ? 'has' : 'share'} ${plural(names.length, 'group')}`;
  setHead(el, !names.length ? 'Your agents have no tool groups' : needs.length ? `${plural(needs.length, 'tool group')} ${needs.length === 1 ? 'needs' : 'need'} setting up` : share.replace(/group/, 'tool group'), names.length && needs.length ? share : '');
  let dark = false;
  const setBtn = (n, a) => { const k = dark ? '' : 'dark'; dark = true; return btn('Set Up', { kind: k, act: 'setup', attrs: `data-ts="${esc(n)}"${a ? ` data-ag="${esc(a)}"` : ''}` }); };
  const cell = (a, n) => { if (!MX[a]) return '<span class="ch-meta">Not read</span>'; const t = cellOf(a, n); return !t ? '<span class="ch-meta">None</span>' : t.configured === false ? setBtn(n, a) : toggle(t.enabled, `data-mx="${esc(n)}" data-ag="${esc(a)}"`, `${label(n)} for ${A.agentName(a)}`); };
  const allNeed = n => { const have = ags.filter(a => cellOf(a, n)); return have.length > 0 && have.every(a => cellOf(a, n).configured === false); };
  let html;
  if (fits(el, ags.length)) {
    html = `<div class="ts-wrap"><table class="tbl ts-matrix"><thead><tr><th>Tool group</th><th>Risk</th>${ags.map(a => `<th class="end">${esc(A.agentName(a))}</th>`).join('')}</tr></thead><tbody>${names.map(n => { const i = tsInfo(first(n));
      return `<tr><td>${withPic(toolPic(n, i.say), `<span class="two"><span>${esc(label(n))}</span><small>${esc(i.say)}</small></span>`)}</td><td>${tag(pretty(i.risk), i.risk === 'high' ? 'neg' : i.risk === 'medium' ? 'cau' : 'grey')}</td>${allNeed(n) ? `<td colspan="${ags.length}"><span class="ts-set">${tag('Needs setup', 'cau')}${setBtn(n)}</span></td>` : ags.map(a => `<td class="end">${cell(a, n)}</td>`).join('')}</tr>`; }).join('')}</tbody></table></div>`;
  } else {
    // the first group that not every agent shares starts open, because that is the one worth a look
    const mixed = names.find(n => { const l = ags.map(a => cellOf(a, n)).filter(t => t && t.configured !== false); return l.some(t => t.enabled) && l.some(t => !t.enabled); });
    if (S.mxOpen == null) S.mxOpen = mixed || '';
    html = `<div class="ts-list">${names.map(n => `<details class="ts-fold" data-ts-fold="${esc(n)}"${S.mxOpen === n ? ' open' : ''}><summary>${toolPic(n)}<span class="two"><span>${esc(label(n))}</span><small data-ts-say="${esc(n)}">${esc(groupSay(A, ags, n))}</small></span>${riskTag(tsInfo(first(n)).risk)}${icon('down', 'chev')}</summary><div class="ts-blk">${allNeed(n) ? `<div class="ab-line">${`<span class="ab-grow">${tag('Needs setup', 'cau')}</span>`}<span class="ab-end">${setBtn(n)}</span></div>` : ags.map(a => line(A.av(a, 24), esc(A.agentName(a)), '', cell(a, n))).join('')}</div></details>`).join('')}</div>`;
  }
  box.innerHTML = `<div class="card-head"><h3>All agents</h3></div>${html}`;
  box.querySelectorAll('.ts-fold').forEach(d => d.addEventListener('toggle', () => { if (d.open) S.mxOpen = d.dataset.tsFold; else if (S.mxOpen === d.dataset.tsFold) S.mxOpen = ''; }));
}

// whose: the agents it is set up for at once (one, or every agent that still needs it)
async function setup(A, whose, t, done) {
  if (!t || !whose.length) return;
  const agent = whose[0];
  const d = drawerOf(A, { title: esc(`Set up ${t.label || pretty(t.name)}`), sub: esc(`Pick who does the work. The key is kept in Keys and secrets, never in the chat.${whose.length > 1 ? ` It is set up for ${whose.length === A.agents.length ? 'all ' : ''}${wordsLow(whose.length)} agents at once.` : ''}`), body: skLines(5) });
  const body = d.querySelector('.drawer-body'), foot = d.querySelector('.drawer-foot');
  let cfg;
  try { cfg = await A.h(`/tools/toolsets/${encodeURIComponent(t.name)}/config`, agent); } catch (e) { body.innerHTML = A.fail('the providers', e); return; }
  const P = cfg.providers || [];
  let cur = cfg.provider || P[0]?.id;
  const paint = () => {
    const p = P.find(x => x.id === cur) || {};
    body.innerHTML = `<div class="ab-form">${P.length ? radios('ts-prov', P.map(x => [x.id, x.label || pretty(x.id), x.note || ((x.env || []).length ? `Needs ${(x.env || []).join(', ')}` : 'Needs no key')]), cur) : note('This group needs no provider', 'check', 'pos')}
      ${(p.env || []).map(k => field({ name: k, label: k.replace(/_/g, ' ').toLowerCase().replace(/^./, c => c.toUpperCase()), type: 'password', attrs: 'autocomplete="off"' })).join('')}</div>`;
    foot.innerHTML = `<span class="grow"></span>${btn('Cancel', { attrs: 'data-close' })}${btn('Save', { kind: 'dark', act: 'save' })}`;
  };
  paint();
  body.onchange = e => { if (e.target.name === 'ts-prov') { cur = e.target.value; paint(); } };
  foot.onclick = async e => {
    const b = e.target.closest('[data-act="save"]'); if (!b) return;
    const env = Object.fromEntries([...body.querySelectorAll('.field input')].map(i => [i.name, i.value.trim()]).filter(x => x[1]));
    body.querySelectorAll('.field').forEach(f => f.classList.remove('bad'));
    const p = P.find(x => x.id === cur) || {}, miss = (p.env || []).filter(k => !env[k]);
    if (miss.length) { miss.forEach(k => { const f = body.querySelector(`[name="${k}"]`)?.closest('.field'); if (f) { f.classList.add('bad'); f.querySelector('.field-msg').textContent = 'Paste the key first'; } }); return; }
    const ok = await A.act(b, async () => { for (const a of whose) { if (cur) await A.h(`/tools/toolsets/${encodeURIComponent(t.name)}/provider`, a, { method: 'PUT', body: { provider: cur } }); if (Object.keys(env).length) await A.h(`/tools/toolsets/${encodeURIComponent(t.name)}/env`, a, { method: 'PUT', body: { env } }); } return true; }, 'Set up');
    if (ok) { d.querySelector('[data-close]')?.click(); done(); }
  };
}

// ---------------------------------------------------------------- find more skills
async function find(A, r, el, agent, mine, tabsHtml, pick) {
  const name = A.agentName(agent);
  el.innerHTML = head(esc(`Find a skill for ${name}`), 'Each skill gets a security check before it installs', 'Each skill gets a security check before it installs, and you can read its instructions first.') + tabsHtml
    + `<div class="ab-ctl hub-tools"><label class="search ab-q">${icon('search')}<input type="search" id="hub-q" placeholder="Search skills" aria-label="Search skills" value="${esc(S.hub.q)}" autocomplete="off"></label>${pick.html}<span id="hub-src"></span><span id="hub-cats"></span></div>
      <div id="hub-list" class="hub-grid">${`<div class="card hub-card">${skLines(3)}</div>`.repeat(6)}</div>`;
  el._abWire?.();
  const has = new Set((Array.isArray(mine) ? mine : []).map(s => s.name));
  const srcs = await A.h('/skills/hub/sources', agent).catch(() => ({ sources: [] }));
  if (!r.alive()) return;
  const SRC = [['all', 'All'], ...(srcs.sources || []).filter(s => s.id !== 'all').map(s => [s.id, s.label || srcName(s.id)])];
  const srcBtn = () => `<button class="btn ab-pick" type="button" data-hub-src aria-haspopup="menu"><span>Source ${esc((SRC.find(x => x[0] === S.hub.src) || SRC[0])[1])}</span>${icon('down', 'chev')}</button>`;
  el.querySelector('#hub-src').innerHTML = srcBtn();
  let res = [], seq = 0;
  const load = async () => {
    const my = ++seq, list = el.querySelector('#hub-list');
    list.innerHTML = `<div class="card hub-card">${skLines(3)}</div>`.repeat(4);
    try {
      const j = await A.h('/skills/hub/search', agent, { q: { q: S.hub.q, source: S.hub.src === 'all' ? '' : S.hub.src, limit: 24 } });
      if (my !== seq || !r.alive()) return;
      res = j.results || []; const inst = j.installed || {};
      const cats = [...new Set(res.map(x => x.category).filter(Boolean))];
      el.querySelector('#hub-cats').innerHTML = cats.length > 1 ? scopes('hubc', [['popular', 'Popular'], ...cats.map(c => [c, pretty(c), res.filter(x => x.category === c).length])], S.hub.cat) : '';
      const shown = res.filter(x => S.hub.cat === 'popular' || x.category === S.hub.cat);
      el.querySelector('#hub-q').placeholder = j.total ? `Search ${Number(j.total).toLocaleString('en-US')} skills` : 'Search skills';
      list.innerHTML = shown.length ? shown.map(x => { const got = inst[x.identifier] || has.has(x.name); return `<button type="button" class="card hub-card" data-hub="${esc(x.identifier)}"><span class="hub-top">${pic(x.name, x.description)}<b>${nameWithSlug(x.name)}</b>${got ? tag('Installed', 'pos') : `<span class="btn btn-sm">Install</span>`}</span><span class="hub-say">${esc(alone(x.description || ''))}</span><small class="ab-src">${x.trust_level === 'official' ? '' : brandLogo(x.source, 16, false)}${esc([x.trust_level === 'official' ? 'aqeelOS catalog' : srcName(x.source), x.installs ? `${Number(x.installs).toLocaleString('en-US')} installs` : ''].filter(Boolean).join(', '))}</small></button>`; }).join('')
        : `<div class="card hub-none">${empty(S.hub.q ? `No skill matches ${esc(S.hub.q)}` : 'The catalog is empty', `Try fewer words, or ask ${esc(name)} to learn one from a chat`, 'search')}</div>`;
    } catch (e) { if (my === seq) list.innerHTML = `<div class="hub-none">${A.fail('the catalog', e)}</div>`; }
  };
  let t0;
  el.querySelector('#hub-q').oninput = e => { clearTimeout(t0); t0 = setTimeout(() => { S.hub.q = e.target.value.trim(); load(); }, 300); };
  el.onclick = e => {
    const sb = e.target.closest('[data-hub-src]'); if (sb) return A.popover(sb, SRC.map(([v, l]) => ({ label: l, on: v === S.hub.src, run: () => { S.hub.src = v; el.querySelector('#hub-src').innerHTML = srcBtn(); load(); } })));
    const c = e.target.closest('[data-scope="hubc"] [data-v]'); if (c) { S.hub.cat = c.dataset.v; load(); return; }
    const h = e.target.closest('[data-hub]'); if (h) hubDrawer(A, agent, res.find(x => x.identifier === h.dataset.hub), load);
  };
  load();
}

async function hubDrawer(A, agent, x, done) {
  if (!x) return;
  let tab = 'check', scan = null, text = null;
  const d = drawerOf(A, { title: esc(friendly(x.name) + ""), sub: esc(alone(`${dot(x.description || '')} From ${x.trust_level === 'official' ? 'the aqeelOS catalog' : srcName(x.source)}.`)), label: x.name, body: skLines(5) });
  const body = d.querySelector('.drawer-body'), foot = d.querySelector('.drawer-foot');
  const sev = s => s === 'high' || s === 'critical' ? 'neg' : s === 'medium' ? 'cau' : 'grey';
  const paint = () => {
    const bad = scan && (scan.verdict === 'dangerous' || scan.policy === 'block' || scan.verdict === 'blocked');
    body.innerHTML = `<div class="ab-form">${seg('hubt', [['check', 'Security check'], ['text', 'Instructions']], tab, 'Show')}
      ${tab === 'check' ? (scan == null ? skLines(4) : scan.error ? `<div class="banner" data-tone="neg">${icon('warn')}<span>${esc(alone(scan.error))}</span></div>`
        : `${(scan.findings || []).length ? `<div class="ch-rows">${scan.findings.map(f => line('', esc(alone(f.title || f.description || 'A finding')), f.detail ? esc(alone(f.detail)) : '', tag(pretty(f.severity || 'low'), sev(f.severity)))).join('')}</div>` : ''}
          ${note(esc(alone(scan.summary || (scan.verdict === 'safe' ? 'No risky steps found' : 'Read the findings before you install'))), bad ? 'warn' : scan.verdict === 'safe' ? 'check' : 'warn', bad ? 'neg' : scan.verdict === 'safe' ? 'pos' : 'cau')}`)
        : text == null ? skLines(5) : `<pre class="sk-pre">${esc(text.replace(/^---[\s\S]*?---\s*/, '').trim())}</pre>`}</div>`;
    foot.innerHTML = `<span class="grow"></span>${btn(bad ? 'It Cannot Install' : `Install for ${A.agentName(agent)}`, { kind: 'dark', act: 'install', attrs: bad || scan == null ? 'disabled' : '' })}`;
  };
  paint();
  A.h('/skills/hub/scan', agent, { q: { identifier: x.identifier } }).then(j => { scan = j; }, e => { scan = { error: e.message }; }).then(() => d.isConnected && paint());
  d.onclick = async e => {
    const v = e.target.closest('[data-seg="hubt"] [data-v]');
    if (v) { tab = v.dataset.v; paint(); if (tab === 'text' && text == null) { text = (await A.h('/skills/hub/preview', agent, { q: { identifier: x.identifier } }).catch(er => ({ content: `It did not load: ${er.message}` }))).content || ''; if (d.isConnected) paint(); } return; }
    const b = e.target.closest('[data-act="install"]');
    if (b && await A.act(b, () => A.h('/skills/hub/install', agent, { method: 'POST', body: { identifier: x.identifier } }), `${x.name} installed`) !== undefined) { d.querySelector('[data-close]')?.click(); done(); }
  };
}
