// AI box, Console (board "Apps9 aqeelOS Box Console"): the engine's own commands for one agent, one at a time, its answers
// shown as they come. Admins only; it never reaches the box's shell (the server relays it and refuses shell, chat and server
// commands, app/engine-console.mjs). Enter runs, Up and Down bring back earlier commands, Ctrl C stops one, Ctrl L clears.
// Data: WebSocket /ui/console/ws?agent=<a>. In: ready { prompt }, output { data, stream }, error { message },
// confirm_required { command, message }, complete { status, prompt }, clear. Out: input { line }, cancel, confirm { command },
// ping every 20 s.
import { icon } from '../icons.js';
import { esc } from '../fmt.js';
import { head, btn, icbtn } from '../ui.js';
import { memberLock } from './box-lib.js';

const hist = [];
// the engine's own name and colour codes never reach the screen
const conText = t => String(t ?? '').replace(/\x1b\[[0-9;?]*[ -\/]*[@-~]/g, '').replace(/\x1b\][^\x07]*\x07/g, '').replace(/\r(?!\n)/g, '')
  .replace(/(^|\n|[.!?]\s+)Hermes Agent\b/g, '$1The engine').replace(/\bHermes Agent\b/g, 'the engine').replace(/\bHermes\b/g, 'aqeelOS').replace(/\bhermes(?=[ >-])/g, 'aqeelos');
// a socket close code or status in brackets, like "(1006)", becomes plain words
const plain = m => { const s = String(m || ''); return /\(\s*10\d\d\s*\)|\b10(0[0-9]|1[0-5])\b/.test(s) ? 'The connection to the engine dropped. Press Reconnect.' : s.replace(/\s*\(\d{3,4}\)/g, ''); };
const ST = { connecting: ['grey', 'Connecting'], ready: ['pos', 'Connected'], running: ['cau', 'Running'], closed: ['grey', 'Closed'], error: ['grey', 'Not connected'] };

export async function render(A, r, el) {
  await A.css('box');
  if (!A.isAdmin()) {
    A.bar('');
    el.innerHTML = head('The console runs the engine\'s own commands.', 'Admins only.') + memberLock('Only admins can use the console.', 'Ask an admin if a command needs to run.');
    return;
  }
  let agent = A.agents.includes(r.arg[0]) ? r.arg[0] : A.agents.includes('default') ? 'default' : A.agents[0];
  let ws = null, state = 'connecting', pending = null, hi = null, prompt = 'engine>', told = false, beat = 0, lostOnce = false;
  // the agent picker and Clear belong to the console card, not the top bar (the phone top bar rule)
  A.bar('');
  // round 3: a touch screen has no Ctrl key, so it gets no Ctrl hints; the run button stops a running command there instead
  const touch = matchMedia('(pointer: coarse)').matches;
  el.innerHTML = head('The console runs the engine\'s own commands.', 'Admins only. It talks to the engine of the agent you pick, never to the box\'s shell.')
    + `<section class="bx-con" aria-label="Engine console"><div class="bx-con-top"><button class="btn btn-sm bx-pick" type="button" data-act="pick" aria-haspopup="menu" title="Pick the agent"><span>${esc(A.agentName(agent))}</span>${icon('down', 'chev')}</button><span class="tag" id="bx-st"></span><span id="bx-for"></span>${btn('Reconnect', { act: 're', icon: 'refresh', attrs: 'hidden', cls: 'btn-sm' })}${btn('Clear', { kind: 'ghost', act: 'clear', cls: 'btn-sm' })}</div>
      <div class="bx-out" id="bx-out" role="log" aria-live="polite"></div><div id="bx-ask"></div>
      <div class="bx-in"><label for="bx-cmd" id="bx-pr">engine&gt;</label><input id="bx-cmd" autocomplete="off" autocapitalize="none" spellcheck="false" aria-label="Command">${icbtn('send', 'Run the command', { act: 'send' })}</div></section>
      <p class="bx-help">${touch ? 'The arrow runs a command. While one runs, it turns into Stop.' : 'Enter runs a command. Up and down bring back earlier ones. Ctrl C stops one, Ctrl L clears the screen.'}</p>`;
  const out = el.querySelector('#bx-out'), inp = el.querySelector('#bx-cmd'), pr = el.querySelector('#bx-pr'), stEl = el.querySelector('#bx-st'), re = el.querySelector('[data-act="re"]'), askEl = el.querySelector('#bx-ask');
  const forLine = () => { el.querySelector('#bx-for').textContent = `For ${A.agentName(agent)}${agent === 'default' ? ', the agent you chat with' : ''}.`; };
  const setSt = s => {
    state = s; const [tone, label] = ST[s];
    stEl.dataset.tone = tone; stEl.textContent = label; re.hidden = !(s === 'closed' || s === 'error');
    const sb = el.querySelector('[data-act="send"]'), stop = touch && s === 'running';
    inp.disabled = !(s === 'ready'); sb.disabled = s !== 'ready' && !stop;
    sb.innerHTML = icon(stop ? 'stop' : 'send'); sb.setAttribute('aria-label', stop ? 'Stop the command' : 'Run the command'); sb.title = sb.getAttribute('aria-label');
    inp.placeholder = s === 'running' ? (touch ? 'Running. Stop ends it.' : 'Running. Ctrl C stops it.') : s === 'ready' ? (pending != null ? 'Type y to go ahead. Anything else cancels.' : A.phone() ? 'Type a command' : 'Type a command, for example config show') : '';
    if (s === 'ready' && !A.phone()) inp.focus({ preventScroll: true });
  };
  const write = (t, cls = '') => {
    const atEnd = out.scrollHeight - out.scrollTop - out.clientHeight < 40;
    for (const l of conText(t).replace(/\n$/, '').split('\n')) { const d = document.createElement('div'); if (cls) d.className = cls; d.textContent = l || ' '; out.append(d); }
    while (out.childElementCount > 3000) out.firstElementChild.remove();
    if (atEnd) out.scrollTop = out.scrollHeight;
  };
  const showAsk = msg => { askEl.innerHTML = msg ? `<div class="bx-ask">${icon('warn')}<span>${esc(conText(msg))}</span>${btn('Cancel', { kind: 'ghost', act: 'no' })}${btn('Go Ahead', { act: 'yes' })}</div>` : ''; };
  const frame = f => {
    if (f.type === 'ready') { prompt = conText(f.prompt || 'engine> ').trim() || 'engine>'; pr.textContent = prompt; if (!lostOnce) out.innerHTML = ''; write(`Connected for ${A.agentName(agent)}. Type a command and press Enter.`, 'dim'); setSt('ready'); return; }
    if (f.type === 'output') { if (f.data) write(f.data, f.stream === 'stderr' ? 'w' : ''); return; }
    if (f.type === 'error') { told = true; write(plain(f.message) || 'The command failed.', 'e'); return; }
    if (f.type === 'confirm_required') { pending = String(f.command || ''); showAsk(f.message || 'This command changes something. Go ahead?'); pr.textContent = 'Go ahead? y/N'; setSt('ready'); return; }
    if (f.type === 'complete') {
      if (f.prompt) prompt = conText(f.prompt).trim() || prompt;
      if (f.status === 'confirm_required') return;
      if (f.status === 'exit') { setSt('closed'); write('Console closed.', 'dim'); ws?.close(); return; }
      if (f.status === 'timeout') write('The command took too long and was stopped.', 'e');
      if (f.status === 'cancelled') write('Cancelled.', 'w');
      pending = null; showAsk(''); pr.textContent = prompt; setSt('ready'); return;
    }
    if (f.type === 'clear') out.innerHTML = '';
  };
  const send = o => { if (ws?.readyState !== 1) return false; ws.send(JSON.stringify(o)); return true; };
  const connect = () => {
    try { ws?.close(); } catch (e) { /* already closed */ }
    ws = null; pending = null; told = false; showAsk(''); setSt('connecting'); write('Connecting.', 'dim');
    const w = ws = new WebSocket((location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + '/ui/console/ws?agent=' + encodeURIComponent(agent));
    w.onmessage = e => { if (ws !== w) return; let f; try { f = JSON.parse(e.data); } catch (x) { write('The engine sent something the console could not read.', 'e'); return; } frame(f); };
    w.onclose = () => {
      if (ws !== w) return; ws = null; pending = null; showAsk(''); pr.textContent = prompt;
      if (state === 'closed') return;
      if (!told) write(state === 'connecting' ? 'The console could not connect. Check that the agents are running, then press Reconnect.' : 'The engine restarted or the connection dropped. The commands you typed are kept. Press Reconnect.', 'e');
      lostOnce = true; setSt('error');
    };
  };
  const run = () => {
    if (state !== 'ready') return;
    const line = inp.value.trim(); inp.value = ''; hi = null;
    write(pr.textContent + ' ' + line, 'me');
    if (pending != null) { const c = pending; pending = null; showAsk(''); pr.textContent = prompt; setSt('running'); send(/^(y|yes)$/i.test(line) ? { type: 'confirm', command: c } : { type: 'cancel' }); return; }
    if (!line) return;
    hist.splice(0, hist.length, ...hist.filter(x => x !== line), line); if (hist.length > 200) hist.shift();
    setSt('running'); if (!send({ type: 'input', line })) { write('The console is not connected.', 'e'); setSt('error'); }
  };
  inp.addEventListener('keydown', e => {
    const k = e.key.toLowerCase();
    if (e.ctrlKey && k === 'l') { e.preventDefault(); out.innerHTML = ''; return; }
    if (e.ctrlKey && k === 'c' && !getSelection().toString() && inp.selectionStart === inp.selectionEnd) { e.preventDefault(); write(pr.textContent + ' ' + inp.value + '^C', 'dim'); if (state === 'running' || pending != null) { pending = null; showAsk(''); send({ type: 'cancel' }); } inp.value = ''; hi = null; return; }
    if (k === 'arrowup' || k === 'arrowdown') {
      if (!hist.length || state !== 'ready' || pending != null) return; e.preventDefault();
      if (k === 'arrowup') hi = hi == null ? hist.length - 1 : Math.max(0, hi - 1); else { if (hi == null) return; if (++hi >= hist.length) { hi = null; inp.value = ''; return; } }
      inp.value = hist[hi]; requestAnimationFrame(() => inp.setSelectionRange(inp.value.length, inp.value.length)); return;
    }
    if (k === 'enter') { e.preventDefault(); run(); }
  });
  // Ctrl C while something runs, even with the focus outside the input
  el.querySelector('.bx-con').addEventListener('click', e => {
    const b = e.target.closest('[data-act]'); if (!b) return;
    if (b.dataset.act === 're') connect();
    if (b.dataset.act === 'send') { if (state === 'running') { write(pr.textContent + ' ^C', 'dim'); send({ type: 'cancel' }); } else run(); }
    if (b.dataset.act === 'yes' || b.dataset.act === 'no') { inp.value = b.dataset.act === 'yes' ? 'y' : 'n'; run(); }
  });
  el.querySelector('[data-act="clear"]').addEventListener('click', () => { out.innerHTML = ''; inp.focus(); });
  const pick = el.querySelector('[data-act="pick"]');
  pick.addEventListener('click', () => A.popover(pick, A.agents.map(a => ({ label: A.agentName(a), av: '', on: a === agent, run: () => {
    if (a === agent) return; agent = a; const lb = pick.querySelector('span'); if (lb) lb.textContent = A.agentName(a); history.replaceState(null, '', A.href('box', 'console', a)); out.innerHTML = ''; lostOnce = false; forLine(); connect();
  } })), { alignLeft: true, checks: true }));
  forLine(); connect();
  const t = setInterval(() => { if (++beat % 20 === 0) send({ type: 'ping' }); }, 1000);
  return () => { clearInterval(t); const w = ws; ws = null; try { w?.close(); } catch (e) { /* gone */ } };
}
