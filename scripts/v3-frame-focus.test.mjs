import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
const read = path => readFileSync(new URL('../app/v3/' + path, import.meta.url), 'utf8'), app = read('app.js');

test('what a side panel covers is inert through tab changes, what stands beside it is not, Escape restores the draft, and a docked panel leaves chat usable', () => {
  const listeners = {}, document = { body: { children: [] }, addEventListener(k, f) { listeners[k] = f; } };
  class MutationObserver { constructor(f) { listeners.sync = f; } observe() {} disconnect() {} }
  const dead = area => area?.inert || [nodes['.main'], work].includes(area) && nodes['#app'].inert;
  const work = {}, leaf = area => ({ isConnected: true, closest: s => s === '[inert]' ? dead(area) : s.startsWith('.dialog') && area === panel ? area : null,
    focus() { if (dead(area)) return; document.activeElement = this; listeners.focusin({ target: this }); } });
  const nodes = { '#app': { contains: b => b === draft || b === row }, '#tabs': {}, '.main': {} }, draft = leaf(nodes['.main']), row = leaf(work);
  let code = false;
  const panel = { matches: s => s === '.cn-panel,.is-big' ? code : s.includes('.cx-scr'), contains: b => b === tab,
    querySelector: s => s === '.cx-scr-h' ? {} : s.startsWith('[data-p=x]') ? { click: close } : tab, setAttribute() {}, removeAttribute() {} };
  let tab = leaf(panel);
  const c = { placeNotice() {}, document, MutationObserver, work, innerWidth: 1440, focused: false, $: s => nodes[s], root: { classList: { contains: () => false } }, addEventListener(k, f) { listeners[k] = f; } };
  c.side = c.root;
  function close() { document.body.children = []; listeners.sync(); }
  runInNewContext(app.slice(app.indexOf('function coverFocus()'), app.indexOf('\ncoverFocus();') + 14), c);
  draft.focus(); document.body.children = [panel]; listeners.sync(); assert.equal(document.activeElement, draft);
  // [width, Code's panel]: a tablet keeps the menu, and in Chat the list; Code's panel lies over its list; a phone has only the panel
  for (const [width, isCode, blocked] of [[768, false, ['.main']], [768, true, ['.main', 'work']], [375, false, ['#app']]]) {
    c.innerWidth = width; code = isCode; listeners.resize(); assert.equal(document.activeElement, tab);
    assert.deepEqual([...['.main', '#app'].filter(k => nodes[k].inert), ...(work.inert ? ['work'] : [])], blocked);
    row.focus(); listeners.sync(); assert.equal(document.activeElement, width === 768 && !isCode ? row : tab, 'the list beside the panel keeps the focus'); tab.focus();
    tab.isConnected = false; tab = leaf(panel); document.activeElement = document.body; document.body.closest = () => null;
    listeners.sync(); assert.equal(document.activeElement, tab);
  }
  listeners.keydown({ key: 'Escape', preventDefault() {}, stopPropagation() {} });
  assert.ok(![nodes['#app'], nodes['.main'], work].some(x => x.inert)); assert.equal(document.activeElement, draft);
});

test('one notice moves above the active area, without stacking or floating above the next decision', () => {
  const slot = () => ({ parentNode: { insertBefore(node, ref) { assert.equal(ref.parentNode, this); node.parentNode = this; } } });
  const page = slot(), panel = slot(), nodes = { '#page': page }, notices = { firstElementChild: {} };
  const c = { root: { classList: { contains: k => k === 'cx-on' } }, notices, focused: false, document: { querySelectorAll: () => [] },
    $: s => s.includes('cn-panes') ? nodes.panel : nodes[s] };
  runInNewContext(app.slice(app.indexOf('function placeNotice()'), app.indexOf('// A.toast(text')), c);
  c.placeNotice(); assert.equal(notices.parentNode, page.parentNode);
  nodes.panel = panel; c.placeNotice(); assert.equal(notices.parentNode, panel.parentNode);
  c.focused = true; c.placeNotice(); assert.equal(notices.parentNode, page.parentNode);
  assert.match(app, /notices\.replaceChildren\(t\); placeNotice\(\)/);
  assert.match(read('aqeelos.css'), /#toasts \{ position: static; flex: none/);
});

test('menus wrap in both directions, respect text editing and follow the same or next control across updates', () => {
  let refresh, all, focused;
  const events = {}, document = { body: {} }, box = {
    addEventListener(k, f) { events[k] = f; }, removeEventListener(k) { delete events[k]; },
    querySelectorAll() { return all; }, isConnected: true,
  };
  class MutationObserver { constructor(f) { refresh = f; } observe() {} disconnect() { refresh = null; } }
  const row = (textContent, offsetWidth = 10) => ({ textContent, offsetWidth, closest: () => null, matches: () => false, getAttribute: () => '',
    focus() { document.activeElement = focused = this; events.focusin({ target: this }); } });
  const key = key => events.keydown({ key, target: focused, preventDefault() {} });
  const ui = read('ui.js'), c = { MutationObserver, document };
  runInNewContext(ui.slice(ui.indexOf('const controls ='), ui.indexOf('// A limit meter')).replaceAll('export function ', 'function '), c);
  const release = c.menuKeys(box);
  all = [row('First'), row('Hidden', 0), row('Second'), row('Last')]; all[0].focus();
  key('ArrowDown'); assert.equal(focused.textContent, 'Second'); key('End'); assert.equal(focused.textContent, 'Last');
  key('ArrowRight'); assert.equal(focused.textContent, 'First'); key('ArrowUp'); assert.equal(focused.textContent, 'Last');
  key('Home'); assert.equal(focused.textContent, 'First'); key('ArrowLeft'); assert.equal(focused.textContent, 'Last');
  all = [row('First'), row('Last'), row('New')]; document.activeElement = document.body; refresh(); assert.equal(focused, all[1]);
  all.splice(1, 1); document.activeElement = document.body; refresh(); assert.equal(focused.textContent, 'New');
  focused = { matches: s => s === 'input' }; key('Home'); assert.equal(focused.textContent, undefined);
  release(); assert.equal(refresh, null);
  assert.match(read('pages/chat-ui.js'), /release: menuKeys\(el\)/);
  assert.equal(app.match(/release: menuKeys\(el\)/g).length, 2);
});
