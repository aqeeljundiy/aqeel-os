// The Terminal tab (board "Terminal"): the commands Code ran in the open chat, the log of the project's own server, and terminals of
// your own in the project's folder. A terminal is the computer itself, so it opens only there; from a browser you can read the rest.
import { esc } from '../fmt.js';
import { listMenu } from './chat-ui.js';
import { ib, sm } from './code-ui.js';
import { Screen, renderRow, keyBytes } from './code-vt.js';

export function termTab(ctx, tools, body) {
  const A = ctx.A, id = ctx.p.id, here = () => ctx.pc.here, views = new Map(); let shells = [], on = 'code', gone = false, seen = true, dev = null, pending = '', keyT = 0, frame = 0, reading = '', poll = 0, seq = 0;
  body.innerHTML = '<pre class="cn-term" tabindex="0"></pre><form class="cn-tin" hidden><input class="input" aria-label="Command" placeholder="Write a command" autocomplete="off" autocapitalize="off" spellcheck="false" enterkeyhint="send"></form>';
  const scr = body.querySelector('.cn-term'), form = body.querySelector('.cn-tin'), input = form.firstChild, ruler = document.createElement('span'); ruler.className = 'cn-ruler'; ruler.textContent = 'MMMMMMMMMM';
  const shell = () => shells.find(s => s.id === on), pty = () => !!shell()?.pty, end = () => scr.scrollHeight - scr.scrollTop - scr.clientHeight < 40, plain = s => String(s || '').replace(/\x1b\[[0-9;?]*[ -\/]*[@-~]/g, '').replace(/\r(?!\n)/g, '\n');
  const fail = e => { if (!gone) A.toast(e.message, 'neg'); };

  function bar() {
    const t = (k, n, x) => `<button type="button" class="cn-tt${k === on ? ' on' : ''}" role="tab" aria-selected="${k === on}" data-t="${esc(k)}"${x ? ' data-own' : ''}><span>${esc(n)}</span></button>`, node = dev?.info?.kind === 'node', st = dev?.server?.state, run = ['running', 'starting', 'installing'].includes(st), s = shell();
    const h = `<div class="cn-tts" role="tablist" aria-label="Terminals">${t('code', 'Code’s commands')}${node ? t('dev', 'Dev server') : ''}${shells.map(x => t(x.id, x.name, true)).join('')}</div>${here() ? ib('plus', 'New terminal', '', 'data-n="new"') : ''}<span class="grow"></span>${s ? (s.alive ? sm('Stop', { attrs: `data-n="stop" title="${pty() ? 'Ctrl C' : 'Stops what runs and starts the terminal again in the same folder'}"` }) : '') + ib('more', 'More for this terminal', '', 'data-n="more" aria-haspopup="menu" aria-expanded="false"') : on === 'dev' && node ? sm(run ? 'Stop' : dev.info.installed ? 'Start' : 'Get It Ready', { attrs: `data-n="${run ? 'dev-stop' : dev.info.installed ? 'dev-start' : 'dev-install'}"` }) : ''}`;
    if (tools.dataset.h !== h) { tools.dataset.h = h; tools.innerHTML = h; tools.querySelector('.cn-tt.on')?.scrollIntoView({ inline: 'nearest', block: 'nearest' }); }
    form.hidden = !s || !s.alive || (pty() && !matchMedia('(pointer:coarse)').matches);
  }
  const text = h => { if (scr.dataset.h === h) return; const e = end(); scr.dataset.h = h; scr.innerHTML = h; if (e) scr.scrollTop = scr.scrollHeight; };
  function draw() {
    if (gone) return; bar(); scr.classList.toggle('pty', pty());
    if (on === 'code') { const l = ctx.chat?.commands?.() || []; return text(l.length ? l.slice(-60).map(c => `<p><span class="g">&gt;</span> ${esc(c.command)}</p>${c.out ? `<p class="d">${esc(plain(c.out).trimEnd().slice(-6000))}</p>` : ''}${c.on ? '<p><span class="c"></span></p>' : c.code ? `<p class="r">Stopped with code ${esc(c.code)}</p>` : ''}`).join('') : '<p class="d">What Code runs in this chat shows here</p>'); }
    if (on === 'dev') return text(dev?.server?.log ? `<p>${esc(plain(dev.server.log).slice(-60000))}</p>` : '<p class="d">The server of this project has not run yet</p>');
    if (pty()) screen();
  }
  // ---------- a real terminal: a screen fed by the computer; every key goes straight to it ----------
  const view = k => { let v = views.get(k); if (!v) views.set(k, v = { s: new Screen(100, 30, { onReply: d => send(k, d) }), end: 0 }); return v; };
  function send(k, d) { pending += d; clearTimeout(keyT); keyT = setTimeout(() => { const x = pending; pending = ''; ctx.api('/terminal/keys', { id: k, data: x }).catch(fail); }, 8); }
  function screen() { cancelAnimationFrame(frame); frame = requestAnimationFrame(() => { if (gone || !pty()) return; const s = view(on).s, e = end(), f = document.activeElement === scr; scr.dataset.h = ''; scr.innerHTML = (s.altActive ? [] : s.history.slice(-1000).map(l => renderRow(l))).concat(s.lines.map((l, y) => renderRow(l, f && s.cursorVisible && y === s.y ? s.x : -1))).join('\n'); scr.append(ruler); if (e) scr.scrollTop = scr.scrollHeight; }); }
  function fit() { if (!pty() || !scr.clientWidth) return; if (!ruler.isConnected) scr.append(ruler); const r = ruler.getBoundingClientRect(), c = getComputedStyle(scr); if (!r.width) return; const cols = Math.max(20, Math.floor((scr.clientWidth - parseFloat(c.paddingLeft) * 2) / (r.width / 10))), rows = Math.max(5, Math.floor((scr.clientHeight - parseFloat(c.paddingTop) * 2) / parseFloat(c.lineHeight))); if (view(on).s.resize(cols, rows)) { ctx.api('/terminal/resize', { id: on, cols, rows }).catch(() => {}); screen(); } }
  const ro = new ResizeObserver(fit); ro.observe(scr);
  async function read(k) {
    if (reading === k) return; reading = k; const v = view(k);
    try { while (!gone && seen && on === k) { const r = await ctx.api(`/terminal/read?id=${k}&after=${v.end}&wait=20000`, undefined, { ms: 40000 }); if (gone) return; if (r.reset) { v.s.reset(); v.s.history = []; } if (r.data) v.s.write(r.data); v.end = r.end; if (r.data) screen(); const s = shells.find(x => x.id === k); if (s && s.alive !== r.alive) { s.alive = r.alive; bar(); } if (!r.alive) break; } } catch (e) { await new Promise(r => setTimeout(r, 1500)); } finally { if (reading === k) reading = ''; }
  }
  // a terminal without a screen (no node-pty on that computer) takes whole commands and is read again and again
  async function readLines() { const s = shell(); if (!s || s.pty || !seen) return; try { const r = await ctx.api(`/terminal/read?id=${s.id}&after=${seq}`); if (gone || on !== s.id) return; if (r.output !== null) { seq = r.seq; text(`<p>${esc(r.output)}</p>`); } if (s.alive !== r.alive) { s.alive = r.alive; bar(); } } catch (e) { /* closed */ } }

  const load = async () => { try { const [t, d] = await Promise.all([here() ? ctx.api('/terminals?projectId=' + id).then(x => x.terminals) : [], ctx.api('/dev?projectId=' + id).catch(() => null)]); if (gone) return; shells = t; dev = d; if (!['code', 'dev'].includes(on) && !shell()) on = 'code'; draw(); } catch (e) { /* read again in a moment */ } };
  function pick(k) { on = k; seq = 0; scr.dataset.h = ''; scr.innerHTML = ''; draw(); scr.scrollTop = scr.scrollHeight; if (pty()) { read(k); requestAnimationFrame(fit); if (!ctx.phone) scr.focus(); } else if (shell()) { readLines(); if (!ctx.phone) input.focus(); } }
  async function open(b) { const s = await A.act(b, () => ctx.api('/terminal/open', { projectId: id })); if (s) { await load(); pick(s.id); } }
  async function shut(k) { try { await ctx.api('/terminal/close', { id: k }); views.delete(k); if (on === k) on = 'code'; await load(); pick(on); } catch (e) { fail(e); } }
  const rename = async s => { const n = await A.prompt({ title: 'Name this terminal', label: 'Name', value: s.name, yes: 'Save' }); if (n) { try { await ctx.api('/terminal/rename', { id: s.id, name: n }); await load(); } catch (e) { fail(e); } } };
  const paste = t => { if (t) send(on, view(on).s.bracketed ? `\x1b[200~${t}\x1b[201~` : t); };

  tools.addEventListener('click', async e => {
    const t = e.target.closest('[data-t]'), b = e.target.closest('[data-n]'); if (t) return pick(t.dataset.t); if (!b) return; const n = b.dataset.n, s = shell();
    if (n === 'new') open(b); if (n === 'stop') { if (pty()) { send(on, '\x03'); scr.focus(); } else { const x = await A.act(b, () => ctx.api('/terminal/interrupt', { id: on })); if (x) { await load(); pick(x.id); } } }
    if (n === 'more') listMenu(b, [{ label: 'Rename', icon: 'text', run: () => rename(s) }, { label: 'Copy What Is on Screen', icon: 'copy', run: () => { navigator.clipboard.writeText(scr.innerText.replace(/M{10}$/, '').trimEnd()).then(() => A.toast('Copied'), () => A.toast('Select the text and copy it yourself', 'neg')); } }, { label: 'Show It to Code', icon: 'reply', run: () => { if (!ctx.chat) return A.toast('Open a chat first', 'neg'); ctx.chat.point({ label: s.name, text: `This is what the terminal shows:\n\`\`\`\n${scr.innerText.replace(/M{10}$/, '').trimEnd().slice(-4000)}\n\`\`\`` }); A.toast('It is in your message'); } }, '-', { label: 'Close This Terminal', icon: 'x', danger: true, run: () => shut(s.id) }], { width: 240, alignLeft: false, label: s.name });
    if (n.startsWith('dev-')) { const x = await A.act(b, () => ctx.api('/dev/' + n.slice(4), { projectId: id })); if (x) { dev = { ...dev, server: x }; draw(); } }
  });
  tools.addEventListener('dblclick', e => { const t = e.target.closest('[data-own]'); if (t) rename(shells.find(s => s.id === t.dataset.t)); });
  scr.addEventListener('keydown', e => { if (!pty()) return; const c = e.ctrlKey || e.metaKey, k = e.key.toLowerCase(); if ((c && k === 'c' && String(getSelection())) || (c && k === 'v') || e.metaKey || (e.altKey && /^Digit[1-5]$/.test(e.code))) return; const x = keyBytes(e, view(on).s.appCursor); if (x === null) return; e.preventDefault(); e.stopPropagation(); send(on, x); });
  scr.addEventListener('paste', e => { if (pty()) { e.preventDefault(); paste((e.clipboardData?.getData('text/plain') || '').replace(/\r?\n/g, '\r')); } });
  scr.addEventListener('focus', () => pty() && screen()); scr.addEventListener('blur', () => pty() && screen());
  form.addEventListener('submit', async e => { e.preventDefault(); const t = input.value; if (pty()) { send(on, t + '\r'); input.value = ''; return; } if (!t.trim()) return; input.value = ''; try { await ctx.api('/terminal/input', { id: on, text: t }); readLines(); } catch (er) { fail(er); } });

  let n = 0; const tick = async () => { if (gone) return; if (seen && document.visibilityState !== 'hidden') { n++; if (on === 'code') draw(); else if (shell()) readLines(); if (on === 'dev' || n % 8 === 0) { const d = await ctx.api('/dev?projectId=' + id).catch(() => null); if (d && !gone) { dev = d; on === 'dev' ? draw() : bar(); } } if (pty()) read(on); } poll = setTimeout(tick, 1000); };
  draw(); const first = load().then(() => { if (here() && shells.length && !ctx.chat?.commands?.().length && on === 'code') pick(shells[0].id); poll = setTimeout(tick, 1000); });
  return { shown() { seen = true; load(); if (pty()) { read(on); requestAnimationFrame(fit); } }, hid() { seen = false; }, pointed: draw, async go(k) { await first; if (k === 'dev' || shells.some(s => s.id === k)) pick(k); }, leave() { gone = true; ro.disconnect(); clearTimeout(poll); clearTimeout(keyT); cancelAnimationFrame(frame); } };
}
