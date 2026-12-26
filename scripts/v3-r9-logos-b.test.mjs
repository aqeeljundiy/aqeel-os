// Round 9, lane B (21 Dec 2026): makers' and apps' logos where round 8 left text, on Automations (webhooks, Runs itself,
// n8n), the AI box (channels cell), System (keys, health, the model pickers in Settings, People and Help, memory providers,
// Telegram ids under Teams) and Abilities (where a plugin or skill comes from). Each check fails if its change is undone.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const v3 = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'app', 'v3');
const read = f => readFileSync(path.join(v3, f), 'utf8').replace(/\r\n/g, '\n');
const IMP = /import \{ brandLogo \} from '\.\.\/cues\.js';/;

test('automations: webhooks deliver with the app logo, Runs itself shows chat apps as logos, n8n shows its mark', () => {
  const wh = read('pages/webhooks.js'), sr = read('pages/selfruns.js'), n8 = read('pages/n8n.js'), css = read('pages/automations.css');
  assert.match(wh, /import \{ whereLogo \} from '\.\/schedules\.js';/);
  assert.match(wh, /<span class="au-logo">\$\{whereLogo\(s\.deliver\)\}/);                       // Delivers to column
  assert.match(wh, /label: t\.name, av: whereLogo\(t\.id, 18\)/);                                 // the Delivers to menu
  assert.match(sr, IMP);
  assert.match(sr, /class="au-segl"[^`]*\$\{brandLogo\(v, 16, false\)/);                          // Telegram, WhatsApp, Discord tabs
  assert.match(sr, /au-plat">\$\{brandLogo\(p\.platform, 16, 'chat'\)/);                           // trusted people
  assert.doesNotMatch(sr, /\$\{tag\(PLAT\(p\.platform\), 'grey'\)\}/);
  assert.match(n8, IMP);
  assert.equal(n8.split("${brandLogo('n8n', 24)}").length - 1, 2);                                 // connect card and connection card
  assert.match(css, /\.seg \.au-segl \{ display: inline-flex;/);
  // merge, 21 Dec 2026: the lanes' local copies moved into one shared rule in aqeelos.css, as both lanes asked
  assert.match(read('aqeelos.css'), /\.pop-item > span:not\(\.two\):not\(\.av\):not\(\.chl\) \{ flex: 1;/);
});

test('AI box: the channels cell shows each connected app as its logo, and web gets none', () => {
  const js = read('pages/box-running.js'), css = read('pages/box.css');
  assert.match(js, IMP);
  assert.match(js, /brandLogo\(p, 16, false\)/);
  assert.match(js, /<span class="bx-chs"><span class="bx-lgs">\$\{lg\(true\)\}<\/span>/);
  assert.match(js, /<span class="bx-chs bx-off"><span class="bx-lgs">\$\{lg\(false\)\}<\/span>/);
  assert.match(css, /\.bx-lgs \{ display: inline-flex;/);
  assert.match(css, /\.bx-lgs:empty \{ display: none; \}/);                                    // web alone: no empty gap
});

test('system: keys, health, model pickers, memory providers and Teams ids carry logos', () => {
  const keys = read('pages/keys.js'), health = read('pages/health.js'), set = read('pages/settings.js'), ppl = read('pages/people.js');
  const help = read('pages/help.js'), mem = read('pages/memory.js'), teams = read('pages/teams.js');
  // 23 Dec 2026, the approved new version: on Health a signed-out account is said in words with a warning sign, as every row of Needs you
  for (const f of [set, ppl, help, teams]) assert.match(f, IMP);
  for (const f of [keys, mem]) assert.match(f, /import \{ pic\b[^}]*\} from '\.\.\/pictures\.js';/);   // 23 Dec 2026: one place decides every picture
  assert.match(keys, /<span class="sy-lg">\$\{pic\(\[v\.provider_label, k, String\(k\)\.split\('_'\)\[0\]\.toLowerCase\(\)\], '', 24, 'key-round'\)\}/);
  assert.match(health, /selfTitle\(p\)/);
  assert.match(set, /label: m\.label \|\| m\.id, av: brandLogo\(\[m\.id, m\.from\], 16, false\)/);   // menu items
  assert.match(set, /'aria-expanded="false">' \+ \(v \?\? d \? brandLogo\(/);                         // the button
  assert.match(ppl, /prov: p\.slug \|\| p\.name/);
  assert.match(ppl, /av: brandLogo\(\[m\.id, m\.prov\], 16, false\)/);
  assert.match(help, /\(set\.model && brandLogo\(\[set\.model, set\.provider\], 16, false\)\) \|\| icon\('sparkle'\)/);
  assert.match(help, /const lg = brandLogo\(\[id, p\.slug, p\.name\], 16, false\)/);
  assert.match(mem, /<div class="r">\$\{key \? pic\(key, sub, 32, 'brain'\) : topicPic\('notebook-pen'\)\}/);
  assert.match(teams, /\[\[tg, 'telegram'\], \[wa, 'whatsapp'\], \[p\.slack \|\| \[\], 'slack'\]\]/);
  assert.match(teams, /\['Known as', `<span class="sy-ids">\$\{idsHtml\(o\)\}<\/span>`\]/);
  assert.doesNotMatch(teams, /'Telegram ' \+ n/);
  assert.match(read('pages/system.css'), /\.sy-ids \{ display: inline-flex; flex-wrap: wrap;/);
  // merge, 21 Dec 2026: the lanes' local copies moved into one shared rule in aqeelos.css, as both lanes asked
  assert.match(read('aqeelos.css'), /\.pop-item > span:not\(\.two\):not\(\.av\):not\(\.chl\) \{ flex: 1;/);
});

test('abilities: a plugin from GitHub and a hub skill show where they come from as a logo', () => {
  const pl = read('pages/plugins.js'), sk = read('pages/skills.js');
  assert.match(pl, IMP); assert.match(sk, IMP);
  assert.match(pl, /p\.source === 'git' \? `<span class="ab-src">\$\{brandLogo\('github', 16\)\}<span>GitHub<\/span><\/span>`/);
  assert.match(sk, /<small class="ab-src">\$\{x\.trust_level === 'official' \? '' : brandLogo\(x\.source, 16, false\)\}/);
  assert.match(read('pages/abilities.css'), /\.ab-src \{ display: inline-flex;/);
});

test('the names these pages pass find the right logo', async () => {
  const { brandLogo } = await import('../app/v3/cues.js');
  const label = h => (/aria-label="([^"]+)"/.exec(h) || [])[1] || '';
  assert.equal(label(brandLogo('n8n', 24)), 'n8n');
  assert.equal(label(brandLogo('github', 16)), 'GitHub');
  assert.equal(label(brandLogo('telegram', 16)), 'Telegram');
  assert.equal(label(brandLogo('whatsapp', 16)), 'WhatsApp');
  assert.equal(label(brandLogo([undefined, 'TELEGRAM_BOT_TOKEN', 'telegram'], 24, 'key')), 'Telegram');   // a key named for a chat app
  assert.equal(label(brandLogo(['Anthropic', 'ANTHROPIC_API_KEY', 'anthropic'], 24, 'key')), 'Anthropic');
  assert.equal(brandLogo('web', 16, false), '');                                                         // web gets no logo
  assert.match(brandLogo('mem0', 32, 'sparkle'), /class="chl gen/);                                       // unknown: plain grey icon
});
