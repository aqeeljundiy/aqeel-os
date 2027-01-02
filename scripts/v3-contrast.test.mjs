// Small text on a filled mark and on the chosen chat row, measured from the real style sheets in both themes (WCAG AA, 4.5 to 1).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
const root = new URL('../app/v3/', import.meta.url), read = f => readFileSync(new URL(f, root), 'utf8');
const css = read('aqeelos.css'), chat = read('pages/chat.css');
const vars = block => Object.fromEntries([...block.matchAll(/--([\w-]+):\s*([^;]+);/g)].map(m => [m[1], m[2].trim()]));
const light = vars(css.match(/:root \{([\s\S]*?)\n\}/)[1]), dark = { ...light, ...vars(css.match(/\nhtml\.dark \{([\s\S]*?)\n\}/)[1]) };
const rgba = h => { const x = h.slice(1).match(/../g).map(v => parseInt(v, 16)); return [x[0], x[1], x[2], x.length > 3 ? x[3] / 255 : 1]; };
const over = (top, under) => { const a = rgba(top), b = rgba(under); return '#' + [0, 1, 2].map(i => Math.round(a[i] * a[3] + b[i] * (1 - a[3])).toString(16).padStart(2, '0')).join(''); };
const lum = h => rgba(h).slice(0, 3).map(v => v / 255).map(v => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)).reduce((n, v, i) => n + v * [0.2126, 0.7152, 0.0722][i], 0);
const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
const reads = (name, text, fill) => assert.ok(ratio(text, fill) >= 4.5, `${name}: ${text} on ${fill} is ${ratio(text, fill).toFixed(2)} to 1`);

test('counts, warnings and ticks read on their blue or red fill in light and dark', () => {
  for (const [name, t] of Object.entries({ light, dark })) for (const fill of ['blue', 'neg']) reads(`${name} ${fill}`, t.on, t[fill]);
  const files = ['aqeelos.css', ...readdirSync(new URL('pages/', root)).filter(f => f.endsWith('.css')).map(f => 'pages/' + f)];
  for (const f of files) for (const [, rule, body] of read(f).matchAll(/([^{}]*)\{([^{}]*)\}/g))
    if (/background: var\(--(blue|neg)\)/.test(body)) assert.doesNotMatch(body, /(?<![-\w])color: #fff\b/, `${f} ${rule.trim()}: use --on`);
});
test('the quiet words of the chosen chat row read on its grey', () => {
  const own = vars(chat.match(/html:not\(\.dark\) \.cx-row\.on \{([^}]*)\}/)[1]), row = { ...light, ...own, ink3: light.ink2 };
  for (const key of ['ink3', 'cau', 'pos', 'neg', 'blue']) {
    reads('light ' + key, row[key], over(light['nav-on'], light.sunk));
    reads('dark ' + key, dark[key], over(dark['nav-on'], dark.sunk));
  }
});

test('list details, activity, navigation counts, badges and notices meet 4.5 to 1 in each theme', () => {
  assert.match(chat, /\.cx-row\.is-run \.cx-say \{ color: var\(--ink2\)/);
  assert.match(chat, /\.cx-when\.now \{ color: var\(--ink2\)/);
  assert.match(css, /#nav \[aria-current="page"\] \.count \{ color: var\(--ink2\)/);
  assert.match(css, /\.toast \{ [^}]*background: var\(--ink\); color: #fff;/);
  const darkNotice = css.match(/html\.dark \.toast \{ background: (#[\da-f]+); color: var\(--ink\)/)[1];
  const hover = css.match(/\.toast-act:hover \{ background: (#[\da-f]+);/)[1];
  const badge = /\.tabs \.tab-n \{ background: (#[\da-f]+);/g, fills = [...css.matchAll(badge)].map(m => m[1]);
  for (const [name, t] of Object.entries({ light, dark })) {
    for (const fill of [t.bg, t.card, t.sunk, over(t['grey-t'], t.sunk)])
      for (const k of ['ink3', 'ink2', 'blue', 'cau', 'pos', 'neg']) reads(name + ' list ' + k, t[k], fill);
    reads(name + ' current count', t.ink2, over(t['nav-on'], t.sunk));
    reads(name + ' waiting count', t.card, t.ink);
    reads(name + ' tab badge', t.ink, fills[t === light ? 0 : 1]);
    const text = t === light ? '#ffffff' : t.ink, fill = t === light ? t.ink : darkNotice;
    reads(name + ' notice', text, fill); reads(name + ' notice action', text, over(hover, fill));
  }
});
