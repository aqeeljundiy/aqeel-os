// Abilities › Plugins (board apps10_aqeelos_abilities_plugins): what the agent picked in the header bar has installed,
// and Browse (install from GitHub or the catalog). Addresses: #/abilities/plugins, .../browse.
// Data (old pages.js): GET /hapi/dashboard/plugins/hub, /hapi/dashboard/plugins/catalog, /hapi/dashboard/plugins/rescan.
// Changes: POST /ui/plugins/toggle {agent,name,enabled}; POST /hapi/dashboard/agent-plugins/install {identifier,
// catalog_name, force, enable}; POST .../agent-plugins/<name>/update; DELETE .../agent-plugins/<name>;
// POST /hapi/dashboard/plugins/<name>/visibility {hidden}.
import { icon } from '../icons.js';
import { esc, plural, alone, sentence } from '../fmt.js';
import { head, card, btn, tag, empty, skHead, skLines, table, field } from '../ui.js';
import { bar, dot } from './lib.js';
import { brandLogo } from '../cues.js';
import { needCard } from './needs.js';
import { pic, withPic } from '../pictures.js';
import { linkTabs, pageTabs, wideBar, titleCase, agentPick, abAgent, wireFolds, line, ctl, wireCtl, friendly, nameWithSlug, loadNames, labelOf, explain } from './abilities-kit.js';
import { copyTargets, copyToAgents, nameIt, nameable } from './abilities-share.js';

const plainName = n => friendly(n, 'plugin');

const stTag = p => p.update_available ? tag('Update ready', 'blue') : p.runtime_status === 'enabled' || p.enabled ? tag('On', 'pos') : p.runtime_status === 'error' ? tag('Not working', 'neg') : tag('Off', 'grey');

export async function render(A, r, el) {
  // the page a plugin brings itself; its host is fetched only here
  if (r.arg[0] === 'page') return (await import('./plugin-page.js')).pluginPage(A, r, el, r.arg[1]);
  await A.css('abilities'); await A.css('channels');
  const view = r.arg[0] === 'browse' ? 'browse' : 'installed', agent = abAgent(A), base = A.href('abilities', 'plugins');
  if (view === 'browse') A.crumb('Browse');
  const pick = agentPick(A, agent, a => { abAgent(A, a); render(A, r, el); });
  const re = o => btn('Rescan', { icon: 'refresh', act: 'rescan', ...o });
  // on a phone Browse has one quiet action: it stands in the page with its word, not in the bar as a bare icon
  const inPage = view === 'browse' && A.phone();
  const be = bar(A, { buttons: inPage ? '' : re({ attrs: 'data-wide' }) + (view === 'browse' ? '' : btn('Install From GitHub', { icon: 'plus', href: base + '/browse', attrs: 'data-main data-keep-ph' })) }); wideBar();
  const rescan = async e => { const j = await A.act(e.currentTarget, () => A.h('/dashboard/plugins/rescan', agent), 'Rescanned'); if (j) render(A, r, el); };
  be.querySelector('[data-act="rescan"]')?.addEventListener('click', rescan);
  el.innerHTML = skHead() + `<div class="card">${skLines(6)}</div>`;
  let hub;
  try { [hub] = await Promise.all([A.h('/dashboard/plugins/hub', agent), loadNames(A)]); } catch (e) { if (r.alive()) el.innerHTML = A.fail('the plugins', e); return; }
  await explain(A, 'plugin', (hub.plugins || []).map(p => ({ id: p.name, name: p.name, desc: p.description })));
  if (!r.alive()) return;
  const list = (hub.plugins || []).map(p => ({ ...p, description: labelOf('plugin', p.name)?.description || p.description })), ups = list.filter(p => p.update_available).length;
  const tabs = pageTabs(linkTabs([[base, 'Installed', list.length], [base + '/browse', 'Browse']], view === 'browse' ? base + '/browse' : base, 'Plugin views'));
  if (view === 'browse') return browse(A, r, el, agent, list, tabs + ctl(pick.html, inPage ? re() : ''), pick, inPage && rescan);
  // an update that waits stands on top with its button; the version in use keeps working, so it is not a fault
  const need = needCard(list.filter(p => p.update_available && p.can_update_git).map((p, i) => ({ tone: 'blue', icon: 'refresh', title: `${plainName(p.name)} has an update`,
    text: alone(`${p.description ? dot(p.description) + ' ' : ''}The version you have keeps working until you update.`), acts: btn('Update', { kind: i ? '' : 'dark', attrs: `data-up="${esc(p.name)}" aria-label="${esc('Update ' + titleCase(plainName(p.name)))}"` }) })));
  const title = !list.length ? `${A.agentName(agent)} has no plugins yet` : ups ? `${ups} of ${plural(list.length, 'plugin')} ${ups === 1 ? 'has' : 'have'} an update` : `${plural(list.length, 'plugin')} installed`;
  const own = list.filter(p => p.source !== 'bundled'), built = list.filter(p => p.source === 'bundled');
  const grp = (key, label, l) => l.length ? [{ cls: 'grp', c: [`<button type="button" data-fold="${key}" aria-expanded="true">${icon('down', 'chev')}${icon('folder')}<span>${esc(label)}</span><span class="count">${l.length}</span></button>`, '', '', ''] },
    ...l.map(p => ({ a: `data-in="${key}"`, c: [withPic(pic(p.name, p.description), `<span class="two"><span>${nameWithSlug(p.name, 'plugin')}</span><small>${esc(alone(p.description || ''))}</small></span>`), p.source === 'git' ? `<span class="ab-src">${brandLogo('github', 16)}<span>GitHub</span></span>` : esc(p.source === 'bundled' ? 'Built in' : 'This box'), `${stTag(p)}`, `<span class="ab-end">${p.can_remove || p.can_update_git || p.has_dashboard_manifest ? '' : ''}<button class="icbtn" type="button" data-menu="${esc(p.name)}" aria-label="More for ${esc(plainName(p.name))}" aria-haspopup="menu">${icon('more')}</button></span>`] }))] : [];
  el.innerHTML = head(esc(title), '', 'A plugin adds tools, skills or a page to aqeelOS. Rescan looks for plugins copied onto the box by hand.') + tabs + need + ctl(pick.html)
    + (list.length ? card(null, table([{ l: 'Plugin' }, { l: 'From', mid: 1 }, { l: 'State' }, { l: '', end: 1, w: 56 }], [...grp('own', `${A.agentName(agent)}’s plugins`, own), ...grp('built', 'Everyone’s plugins', built)], { cls: 'pl-tbl' }), { flush: true, foot: '<span class="card-note">Turning a plugin off changes only this agent</span>' })
      : card(null, empty('Nothing is installed', 'Install one from GitHub or the catalog', 'bolt', '', btn('Browse', { href: base + '/browse' }))));
  wireFolds(el); wireCtl(el, { pick });
  el.onclick = async e => {
    const up = e.target.closest('[data-up]'); if (up) return update(A, agent, up.dataset.up, () => render(A, r, el), up);
    const m = e.target.closest('[data-menu]'); if (!m) return;
    const p = list.find(x => x.name === m.dataset.menu), on = p.runtime_status === 'enabled' || p.enabled, pb = '/dashboard/agent-plugins/' + encodeURIComponent(p.name);
    A.popover(m, [
      p.has_dashboard_manifest && { label: 'Open its page', icon: 'external', href: A.href('abilities', 'plugins', 'page', p.name) },
      p.update_available && p.can_update_git && { label: p.latest ? `Update to ${p.latest}` : 'Update', icon: 'refresh', run: () => update(A, agent, p.name, () => render(A, r, el)) },
      { label: on ? 'Turn off' : 'Turn on', icon: on ? 'pause' : 'play', run: async () => { if (await A.act(null, () => A.ui('/plugins/toggle', { body: { agent, name: p.name, enabled: !on } }), `${plainName(p.name)} ${on ? 'off' : 'on'} for ${A.agentName(agent)}`) !== undefined) render(A, r, el); } },
      p.has_dashboard_manifest && { label: p.user_hidden ? 'Show in the menu' : 'Hide from the menu', icon: 'eye', run: async () => { if (await A.act(null, () => A.h(`/dashboard/plugins/${encodeURIComponent(p.name)}/visibility`, agent, { method: 'POST', body: { hidden: !p.user_hidden } }), 'Saved') !== undefined) render(A, r, el); } },
      copyTargets(A, agent).length && { label: 'Copy to other agents', icon: 'users', run: () => copyToAgents(A, { kind: 'plugin', name: p.name, label: plainName(p.name), from: agent }, () => render(A, r, el)) },
      nameable(A, 'plugin') && { label: 'Name and description', icon: 'note', run: () => nameIt(A, { kind: 'plugin', id: p.name, name: plainName(p.name), description: p.description }, () => render(A, r, el)) },
      ...(p.can_remove ? ['-', { label: 'Uninstall', icon: 'trash', danger: true, run: async () => { if (await A.confirm({ title: `Uninstall ${plainName(p.name)}?`, body: 'It is deleted from the box. Files it made stay where they are.', yes: 'Uninstall' }) && await A.act(null, () => A.h(pb, agent, { method: 'DELETE' }), `${plainName(p.name)} uninstalled`) !== undefined) render(A, r, el); } }] : [])].filter(Boolean));
  };
}

async function update(A, agent, n, done, b = null) {
  const base = '/dashboard/agent-plugins/' + encodeURIComponent(n);
  let j = await A.act(b, () => A.h(base + '/update', agent, { method: 'POST', body: { accept_capabilities: false } }));
  if (j?.consent_required) { if (!await A.confirm({ title: `Let ${plainName(n)} do more?`, body: `The new version adds: ${sentence((j.delta_lines || []).join(' '))} Nothing changes unless you allow it.`, yes: 'Allow and Update', danger: false })) return; j = await A.act(null, () => A.h(base + '/update', agent, { method: 'POST', body: { accept_capabilities: true } })); }
  if (j) { A.toast(j.unchanged ? `${plainName(n)} is up to date` : `${plainName(n)} updated`); done(); }
}

async function browse(A, r, el, agent, mine, tabs, pick, rescan) {
  el.innerHTML = head('Install a plugin', 'From GitHub or the catalog', 'A plugin from GitHub needs a plugin.yaml file. It is checked before it installs.') + tabs
    + card(null, `<div class="pl-gh">${field({ name: 'gh', label: 'GitHub address', placeholder: 'github.com/owner/plugin' })}${btn('Install', { kind: 'dark', act: 'gh', attrs: 'disabled' })}</div>`)
    + `<div id="pl-cat">${card('The catalog', skLines(4), { flush: false })}</div>`;
  wireCtl(el, { pick });
  if (rescan) el.querySelector('[data-act="rescan"]').onclick = rescan;
  // nothing to install until an address is typed
  const gh = el.querySelector('[name="gh"]'), go = el.querySelector('[data-act="gh"]');
  gh.oninput = () => { go.disabled = !gh.value.trim(); };
  gh.onkeydown = e => { if (e.key === 'Enter' && !go.disabled) go.click(); };
  const has = new Set(mine.map(p => p.name));
  const box = el.querySelector('#pl-cat');
  let cat;
  try { cat = await A.h('/dashboard/plugins/catalog', agent); } catch (e) { box.innerHTML = card('The catalog', A.fail('the catalog', e)); }
  if (cat && r.alive()) {
    const l = cat.entries || [];
    box.innerHTML = card('The catalog', l.length ? `<div class="ch-rows">${l.map(x => line(pic(x.name, x.description), nameWithSlug(x.name, 'plugin'), esc(alone(x.description || '')), has.has(x.name) ? (mine.find(p => p.name === x.name)?.update_available ? btn('Update', { attrs: `data-up="${esc(x.name)}"` }) : tag('Installed', 'pos')) : x.installed ? btn(`Turn On for ${A.agentName(agent)}`, { attrs: `data-on="${esc(x.name)}"` }) : btn('Install', { attrs: `data-cat="${esc(x.name)}"` }))).join('')}</div>` : `<div class="card-body">${empty('The catalog is empty', 'Install one from GitHub instead', 'bolt')}</div>`, { flush: true });
  }
  const install = (b, body, what) => A.act(b, () => A.h('/dashboard/agent-plugins/install', agent, { method: 'POST', body }), `${plainName(what)} installed`);
  el.onclick = async e => {
    const c = e.target.closest('[data-cat]'); if (c) { if (await install(c, { identifier: '', catalog_name: c.dataset.cat, force: false, enable: false }, c.dataset.cat) !== undefined) render(A, r, el); return; }
    const u = e.target.closest('[data-up]'); if (u) return update(A, agent, u.dataset.up, () => render(A, r, el), u);
    // on the box already, but not on for this agent: Installed and Browse count the same plugins (audit 21 Dec)
    const o = e.target.closest('[data-on]'); if (o) { if (await A.act(o, () => A.ui('/plugins/toggle', { body: { agent, name: o.dataset.on, enabled: true } }), `${plainName(o.dataset.on)} is on for ${A.agentName(agent)}`) !== undefined) render(A, r, el); return; }
    const g = e.target.closest('[data-act="gh"]'); if (!g) return;
    const f = el.querySelector('[name="gh"]').closest('.field'), v = el.querySelector('[name="gh"]').value.trim().replace(/^https?:\/\//, '');
    f.classList.remove('bad');
    if (!/^github\.com\/[\w.-]+\/[\w.-]+/.test(v)) { f.classList.add('bad'); f.querySelector('.field-msg').textContent = 'Type a GitHub address, like github.com/owner/plugin'; return; }
    g.disabled = true;
    try { await A.h('/dashboard/agent-plugins/install', agent, { method: 'POST', body: { identifier: 'https://' + v, force: false, enable: true } }); A.toast('Installed'); render(A, r, el); }
    catch (er) { g.disabled = false; f.classList.add('bad'); f.querySelector('.field-msg').textContent = alone(er.message || 'It did not install'); }
  };
}
