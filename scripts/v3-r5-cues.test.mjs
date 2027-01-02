// Round 5 of /v3 (21 Dec 2026, boards "Apps9 aqeelOS R5"): one standard for channel logos, agent pictures a person picks (a line
// icon on a colour) with a state ring, chats titled by the person, the state words, motion, and one shared status answer.
// Each test fails if its change is undone.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
const src = f => fs.readFileSync(new URL('../app/v3/' + f, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const app = f => fs.readFileSync(new URL('../app/' + f, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
import { PIC_ICONS, PIC_COLORS, okPic } from '../app/agent-pic.mjs';
import { PICS } from '../app/v3/pics.js';
import { MARKS } from '../app/v3/marks.js';
import { noteChatName, readChatNames } from '../app/kirimdev-agent.mjs';

test('the server and the browser list the same picture icons and colours', async () => {
  assert.deepEqual([...PIC_ICONS].sort(), Object.keys(PICS).sort());
  const pal = /export const PALETTE = \{([\s\S]*?)\};/.exec(src('cues.js'))[1];
  assert.deepEqual(PIC_COLORS, [...pal.matchAll(/(\w+): \['/g)].map(m => m[1]));
  assert.ok(okPic('bird:blue') && okPic('') && okPic(undefined));
  for (const bad of ['bird', 'bird:red', 'nope:blue', 'bird:blue:x', '<svg>:blue']) assert.equal(okPic(bad), false, bad);
});

test('every channel kind has a mark we ship, in the one tile', async () => {
  const kinds = /export const KINDS = \{([\s\S]*?)\n\};/.exec(src('cues.js'))[1];
  const marks = [...kinds.matchAll(/\['[^']+', '([^']+)', (?:'#[0-9a-f]{6}'|NIGHT|BLUE)/g)].map(m => m[1]);
  assert.ok(marks.length >= 25, 'all the kinds the boards draw');
  for (const m of marks) assert.ok(m.startsWith('@') || MARKS[m], 'no mark for ' + m);
  assert.match(src('cues.js'), /<span class="chl\$\{size >= 40 \? ' lg' : ''\}" style="--sz:\$\{size\}px;--c:\$\{k\[2\]\}"/);
  assert.match(src('aqeelos.css'), /\.chl svg \{ width: 58%; height: 58%;/);
});

test('the identity route saves a drawn picture, checks it, and a photo or an emoji replaces it', () => {
  const r = app('identities-routes.mjs');
  assert.match(r, /if\('pic' in b&&!okPic\(b\.pic\)\)return send\(res,400/);
  assert.match(r, /if\('pic' in b\)\{const v=String\(b\.pic\|\|''\);if\(!v\)delete next\.pic;else\{next\.pic=v;delete next\.emoji;await dropPhoto\(cur,next\)\}\}/);
  assert.match(r, /const \{emoji:_e,pic:_p,\.\.\.rest\}=cur;/);
});

test('agents show their photo or their drawn picture, never the 3D emoji, with the state as a ring', () => {
  const a = src('app.js');
  assert.match(a, /return picTile\(picOf\(id, x\?\.pic\), size, state\);/);
  assert.doesNotMatch(a, /assets\/emoji/);
  assert.match(src('pages/agents.js'), /A\.av\(x\.id, 40, RING\[x\.st\[1\]\] \|\| ''\)/);
  assert.match(src('pages/chat.js'), /pic = A\.av\(a, size, A\.agentRing \? A\.agentRing\(a\) : ''\)/);
  assert.match(src('aqeelos.css'), /\.av\.st-run::after \{ border-color: transparent; background: conic-gradient/);
});

test('the picture is picked in a dialog: 36 icons, 8 colours, or a photo', () => {
  const l = src('pages/agents-lib.js');
  assert.match(l, /export function pickPicture\(A, \{ name, pic, photo, id \}\)/);
  assert.match(l, /Save Picture/);
  assert.match(l, /Upload a Photo/);
  assert.doesNotMatch(l, /emojiMenu|pickEmoji/);
  assert.match(src('pages/agents-edit.js'), /A\.ui\('\/identities\/' \+ enc\(id\), \{ method: 'PUT', body: \{ pic: v\.pic \} \}\)/);
  assert.match(src('pages/agents-new.js'), /\.\.\.\(S\.pic \? \{ pic: S\.pic \} : \{\}\)/);
});

test('Channels lists Kirimdev lines too and offers every kind the engine has, grouped', () => {
  const c = src('pages/channels.js');
  assert.match(c, /A\.h\('\/messaging\/platforms', A\.agents\[0\] \|\| 'default'\)/);
  assert.match(c, /GROUPS\.map\(\(\[g, t\]\)/);
  assert.match(c, /data-kline=/);
  assert.doesNotMatch(c, /\['telegram', 'whatsapp', 'whatsapp_cloud', 'slack', 'email'\]\.map\(id => `<a class="card ch-add"/);
});

test('a Kirimdev chat is titled by the person, from the names saved per thread', async () => {
  const c = src('pages/chat.js');
  assert.match(c, /const KD = \/\^kirimdev-\[a-f0-9\]\{64\}\$\/;/);
  assert.match(c, /A\.ui\('\/kirimdev', \{ q: \{ names: '1' \} \}\)/);
  assert.match(app('connected-routes.mjs'), /p==='\/ui\/kirimdev'&&url\.searchParams\.get\('names'\)==='1'/);
  assert.match(app('kirimdev.mjs'), /who:\{name:p\.name\|\|'',phone:p\.from\|\|''\}\}/);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kd-names-'));
  const t = 'kirimdev-' + 'a'.repeat(64);
  await noteChatName(dir, 'sana', t, { name: 'Budi Santoso', phone: '+62 800 0000 001' });
  await noteChatName(dir, 'sana', t, { name: 'customer', phone: '628000000001' });   // the default name never replaces a real one
  const n = await readChatNames(dir);
  assert.equal(n.sana[t].name, 'Budi Santoso');
  assert.equal(n.sana[t].phone, '628000000001');
  fs.rmSync(dir, { recursive: true, force: true });
});

test('the shell resizes Menu and Chats independently, and outside chats show the channel logo', () => {
  const c = src('pages/chat.js');
  const shell = src('app.js');
  assert.match(shell, /edge\.className = 'side-edge'[\s\S]*edge\.setAttribute\('role', 'separator'\)/);
  assert.match(shell, /Math\.min\(420, Math\.max\(col\.min,/);
  assert.match(shell, /column\(menuButton, side, 'aq3-rail', 'aq3-side-w', 220, 256\)/);
  assert.match(shell, /column\(chatsButton, work, 'aq3-chats-folded', 'aq3-cx-list', 240, 288\)/);
  assert.match(shell, /ArrowLeft: -16, ArrowRight: 16/);
  assert.doesNotMatch(c, /cx-grip|aq3-cx-list/);
  // 23 Dec 2026, chats per agent: the list is one agent's, so its picture stands once on top and a row has only the app's logo
  assert.match(c, /kind && !AUTO\.includes\(s\.source\) \? chLogo\(kind, 16\) : icon\(srcIcon\(s\.source\)\)/);
});

test('state words name the part that is down, and the account button shows only the person', () => {
  assert.doesNotMatch(src('pages/box-lib.js'), /label: 'Partly working'/);
  assert.doesNotMatch(src('pages/agents-lib.js'), /\['Partly working'/);
  assert.match(src('pages/box-lib.js'), /const down = n => `\$\{n\} channel\$\{n === 1 \? '' : 's'\} down`/);
  assert.match(src('frame.js'), /delete btn\.dataset\.state; btn\.querySelector\('\.acct-st'\)\?\.remove\(\);/);
});

test('folders and the side panel move, and every page shares one status answer', () => {
  assert.match(src('pages/chat-screen.css'), /\.cx-scr\.leaving \{ animation: scr-out/);
  assert.match(src('pages/chat-screen.js'), /node\.classList\.add\('leaving'\)/);
  assert.match(src('pages/abilities-kit.js'), /tr\.classList\.add\('fold-in'\)/);
  assert.match(src('aqeelos.css'), /details\.card::details-content \{ height: 0;/);
  assert.match(src('pages/box-lib.js'), /Date\.now\(\) - SHARED\.at < 15e3\) return SHARED\.p;/);
});
