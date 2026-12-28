// The install's own name and mark (28 Dec 2026: one install wanted its own name in the new design; only the classic one read
// System › Branding). The server writes them into the page as <meta name="aq-brand"> (v2-page.mjs, brand.mjs page()), so the first
// paint already has them. An install without its own name has no such tag, and nothing here runs.
export const NAME0 = 'aqeelOS';
const read = () => { try { return JSON.parse(document.querySelector('meta[name="aq-brand"]').content); } catch (e) { return null; } };
export const BRAND = typeof document === 'undefined' ? null : read();
export const NAME = BRAND?.name || NAME0;
// this install has a desktop app under its own name for this computer's system (app/named-app.mjs)
export const OWN_APP = !!BRAND?.app?.os?.includes(/Mac/i.test(globalThis.navigator?.platform || '') ? 'mac' : 'windows');
// names of real things keep theirs: the program on people's computers and the folder in their Drive
const WORD = OWN_APP ? /aqeelOS(?! (?:helper|Backups)\b)/g : /aqeelOS(?! (?:Code|app|helper|Backups)\b)/g;
export const renamed = (s, name = NAME) => String(s).replace(WORD, () => name);
// what people, agents, files and logs say is never reworded
const RAW = '.md,.cx-u,.cx-think,.cx-step,.cx-sys > :not(.cx-fold),.cx-quote,.cx-title,.cx-rows,.cx-log,.ag-pv,.ag-quote,.ag-log,.sy-log,.sy-raw,.bx-log,.bx-raw,pre,code,textarea,script,style,[contenteditable],[data-raw]';
const ATTRS = ['placeholder', 'title', 'aria-label'];
const text = n => { if (n.nodeValue.includes(NAME0) && !n.parentElement?.closest(RAW)) { const v = renamed(n.nodeValue); if (v !== n.nodeValue) n.nodeValue = v; } };
const attrs = e => { for (const k of ATTRS) { const v = e.getAttribute(k); if (v && v.includes(NAME0)) { const t = renamed(v); if (t !== v) e.setAttribute(k, t); } } };
function walk(root) {
  if (root.nodeType === 3) return text(root);
  if (root.nodeType !== 1) return;
  attrs(root); root.querySelectorAll('[placeholder],[title],[aria-label]').forEach(attrs);
  const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT); for (let n; (n = w.nextNode());) text(n);
}
// runs before the browser paints what was added, so the old name never shows
export function startBrand() {
  if (!BRAND) return;
  const h = document.documentElement; h.classList.add('branded');
  if (BRAND.colour) h.style.setProperty('--brand-tile', BRAND.colour);
  if (BRAND.accent) h.style.setProperty('--brand-ink', BRAND.accent);
  if (NAME === NAME0) return;
  walk(document.body);
  new MutationObserver(l => l.forEach(m => { if (m.type === 'childList') m.addedNodes.forEach(walk); else if (m.type === 'attributes') attrs(m.target); else text(m.target); }))
    .observe(document.body, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ATTRS });
}
