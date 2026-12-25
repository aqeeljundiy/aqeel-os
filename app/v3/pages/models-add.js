// Add account (board "Models Add Account"): one side panel, three steps. Pick the provider (with search), then Sign in or
// API key; a sign-in opens the provider's page, shows the code to type or asks for the code it shows, counts down, and
// cancels on the server when the panel closes; a key is tested by aqeelOS before it is saved. Reconnect is the same panel
// for an account that is there, so its name, place in Priority and agents stay.
// Data (old front end connect.js): /hapi/providers/oauth, /hapi/env, /ui/antigravity/status; Claude: POST /ui/accounts,
// /ui/accounts/<id>/code|login|cancel|reconnect; the engine: /hapi/providers/oauth/<id>/start|submit|poll, DELETE
// /hapi/providers/oauth/sessions/<id>; Google: /ui/antigravity/start|code|cancel; another ChatGPT: /ui/pools/chatgpt/add;
// a key: POST /ui/connect/key, then POST /ui/accounts/allow.
import { icon } from '../icons.js';
import { brandLogo } from '../cues.js';
import { esc, sentence } from '../fmt.js';
import { empty, skLines } from '../ui.js';

const NAMES = { claude: 'Claude, by Anthropic', 'openai-codex': 'ChatGPT, by OpenAI', 'antigravity-subscription': 'Gemini, by Google', 'openai-api': 'OpenAI API', anthropic: 'Anthropic API', gemini: 'Gemini API', xai: 'xAI', deepseek: 'DeepSeek', openrouter: 'OpenRouter', nous: 'Nous Portal', minimax: 'MiniMax', huggingface: 'Hugging Face', copilot: 'GitHub Copilot', custom: 'Another provider' };
const FIRST = ['claude', 'openai-codex', 'antigravity-subscription', 'anthropic', 'openai-api', 'openrouter', 'xai', 'deepseek', 'nous', 'gemini'];
// the engine's word for a provider, as people write it: openrouter is OpenRouter
export const provName = p => { const n = NAMES[p] || NAMES[String(p).toLowerCase()]; return n ? n.split(',')[0] : String(p || '').replace(/^[a-z]/, c => c.toUpperCase()); };
const clean = n => String(n || '').replace(/\s*\([^)]*\)/g, '').replace(/\s*OAuth\b/gi, '').replace(/\s+(Subscription|Account)$/i, '').trim();
const left = ms => { const s = Math.max(0, Math.round(ms / 1000)); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };
const sleep = ms => new Promise(r => setTimeout(r, ms));

async function providers(A) {
  const [oa, env, agy] = await Promise.all([A.h('/providers/oauth').catch(() => ({ providers: [] })), A.h('/env').catch(() => ({})), A.ui('/antigravity/status').catch(() => null)]);
  const P = new Map(), get = (id, name) => { if (!P.has(id)) P.set(id, { id, name: NAMES[id] || clean(name) || id }); return P.get(id); };
  Object.assign(get('claude'), { signin: { kind: 'claude' }, key: { slug: 'anthropic' } });
  for (const [k, v] of Object.entries(env || {})) if (v && v.category === 'provider' && v.provider && /_(API_KEY|TOKEN|KEY)$/.test(k) && !/^(ANTHROPIC_TOKEN|CLAUDE_CODE_OAUTH_TOKEN|HERMES_)/.test(k)) { if (v.provider === 'anthropic') continue; get(v.provider, v.provider_label).key = { slug: v.provider }; }
  for (const o of oa.providers || []) { if (/^(anthropic|claude-code)$/.test(o.id)) continue; const base = o.id.replace(/-(oauth|acp)$/, ''); const x = get(P.has(base) ? base : o.id, o.name); x.signin = o.flow === 'external' ? { kind: 'external', id: o.id, cmd: o.cli_command || '' } : { kind: 'engine', id: o.id, flow: o.flow }; }
  if (agy?.installed) Object.assign(get('antigravity-subscription'), { signin: { kind: 'google' } });
  Object.assign(get('custom'), { key: { slug: 'custom' }, custom: true });
  const rank = x => { const i = FIRST.indexOf(x.id); return x.custom ? 999 : i < 0 ? 100 : i; };
  return [...P.values()].sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name));
}
const way = p => (p.signin && p.key ? 'Sign in or API key' : p.signin ? 'Sign in' : p.custom ? 'Address and API key' : 'API key');

// o: { provider: id to start at, again: the account to sign in again ({ key, name, kind, id }), done: called once it is added,
// closed: called when the panel closes }
export async function addAccount(A, o = {}) {
  let stop = null, list = null;
  // the panel says what it does in its title and which account it is for under it
  const which = o.again ? String(o.again.name).replace(/\.$/, '') : '';
  const panel = A.drawer({ title: o.again ? 'Sign in again' : 'Add an AI account', sub: which ? esc(which) : '', body: skLines(6), foot: '', onClose: () => { stop?.(); stop = null; o.closed?.(); } });
  const view = (title, body, foot) => { stop?.(); stop = null; if (!panel.isConnected) return; panel.querySelector('.drawer-head h3').innerHTML = title; panel.querySelector('.drawer-body').innerHTML = body; const f = panel.querySelector('.drawer-foot'); f.innerHTML = foot; f.hidden = !foot; setTimeout(() => panel.querySelector('.drawer-body input:not([type=hidden])')?.focus(), 40); };
  const close = () => A.closeDrawer();
  const finished = msg => { close(); A.toast(msg); o.done?.(); };
  try { list = await providers(A); } catch (e) { view('Add an AI account', `<p class="md-why">${esc(e.message || 'The providers could not be read')}</p>`, '<button class="btn" type="button" data-close>Close</button>'); return; }

  // ---- step 1: the provider
  function pick() {
    let chosen = list[0], how = chosen.signin ? 'signin' : 'key';
    view('Add an AI account', `<label class="search md-find">${icon('search')}<input type="search" id="mdQ" placeholder="Find a provider" aria-label="Find a provider" autocomplete="off"></label>
      <div class="md-provs" role="listbox" aria-label="Providers">${list.map((p, i) => `<button type="button" class="md-prov" role="option" data-id="${esc(p.id)}" aria-selected="${i === 0}">${brandLogo([p.id, p.name], 32, 'key')}<span class="two"><span>${esc(p.name)}</span><small>${way(p)}</small></span>${icon('check', 'md-tick')}</button>`).join('')}</div>
      <div class="md-none" hidden></div>
      <div class="md-how"><p class="md-cap">How to add it</p><div class="seg" role="tablist" aria-label="How to add it" id="mdHow"><button type="button" role="tab" data-v="signin">Sign in</button><button type="button" role="tab" data-v="key">API key</button></div></div>`,
      '<button class="btn" type="button" data-close>Cancel</button><button class="btn btn-dark" type="button" id="mdNext">Next</button>');
    const paintHow = () => { panel.querySelectorAll('#mdHow [data-v]').forEach(b => { const ok = b.dataset.v === 'signin' ? !!chosen.signin : !!chosen.key; b.disabled = !ok; b.setAttribute('aria-selected', b.dataset.v === how); }); };
    paintHow();
    panel.querySelectorAll('.md-prov').forEach(b => b.addEventListener('click', () => {
      chosen = list.find(x => x.id === b.dataset.id); how = chosen.signin ? 'signin' : 'key';
      panel.querySelectorAll('.md-prov').forEach(x => x.setAttribute('aria-selected', x === b)); paintHow();
    }));
    panel.querySelector('#mdHow').addEventListener('click', e => { const b = e.target.closest('[data-v]'); if (!b || b.disabled) return; how = b.dataset.v; paintHow(); });
    const q = panel.querySelector('#mdQ'), none = panel.querySelector('.md-none');
    q.addEventListener('input', () => {
      const t = q.value.trim().toLowerCase(); let n = 0;
      panel.querySelectorAll('.md-prov').forEach(b => { const hit = !t || b.textContent.toLowerCase().includes(t); b.hidden = !hit; n += hit; });
      none.hidden = !!n; none.innerHTML = n ? '' : empty('No provider called ' + esc(q.value.trim()), 'Pick Another provider and give its address and key', 'search');
      if (!n) { const c = panel.querySelector('.md-prov[data-id="custom"]'); if (c) c.hidden = false; }
    });
    panel.querySelector('#mdNext').addEventListener('click', () => (how === 'signin' ? signin(chosen, pick) : key(chosen, pick)));
  }

  // ---- step 2a: sign in, the same four parts for every kind (start, send the code, ask how it goes, cancel)
  const FLOWS = {
    claude: again => { let id = again?.id || ''; return {
      start: async () => { const st = again ? await A.ui('/accounts/' + encodeURIComponent(again.id) + '/reconnect', { method: 'POST' }) : await A.ui('/accounts', { body: {} }); id = st.id || id; if (!st.url) throw new Error('Claude did not start a sign-in'); return { url: st.url, paste: true, expires: 6e5, every: 4000, site: 'claude.ai', tips: ['Open claude.ai in the window that opened', 'Sign in as the account you want to ' + (again ? 'reconnect' : 'add'), 'Copy the code it shows and paste it here'] }; },
      submit: async code => { const x = await A.ui('/accounts/' + encodeURIComponent(id) + '/code', { body: { code } }); return x.state === 'done' ? { done: true } : x.state === 'running' ? { pending: x.hint || 'Still checking' } : { error: x.hint || 'The sign-in did not finish' }; },
      poll: async () => { const l = await A.ui('/accounts/' + encodeURIComponent(id) + '/login'); return l.state === 'done' ? 'done' : l.state === 'running' ? 'pending' : { error: l.hint || 'The sign-in did not finish' }; },
      cancel: () => { if (id) A.ui('/accounts/' + encodeURIComponent(id) + '/cancel', { method: 'POST' }).catch(() => {}); } }; },
    engine: p => { const oid = encodeURIComponent(p.signin.id), P = '/providers/oauth/'; let s = null; return {
      start: async () => { s = await A.h(P + oid + '/start', 'default', { body: {} }); const pk = s.flow === 'pkce'; return { url: pk ? s.auth_url : s.verification_url, paste: pk, code: pk ? '' : s.user_code, expires: +s.expires_in > 0 ? s.expires_in * 1000 : 9e5, every: (s.poll_interval || 3) * 1000, tips: ['Open the sign-in page', 'Sign in with the ' + p.name.split(',')[0] + ' account you want to use', pk ? 'Copy the code it shows and paste it here' : 'Approve it there. This panel finishes by itself.'] }; },
      submit: async code => { const x = await A.h(P + oid + '/submit', 'default', { body: { session_id: s.session_id, code } }); return x.ok === false || x.status === 'error' ? { error: (x.message || 'That code did not work') + '. Paste it again, or start again.' } : { done: true }; },
      poll: async () => { const x = await A.h(P + oid + '/poll/' + encodeURIComponent(s.session_id)); return x.status === 'approved' ? 'done' : x.status === 'pending' ? 'pending' : { error: x.error_message || (x.status === 'denied' ? 'The sign-in was refused' : x.status === 'expired' ? 'The code ran out of time' : 'The sign-in did not finish') }; },
      cancel: () => { if (s?.session_id) A.h(P + 'sessions/' + encodeURIComponent(s.session_id), 'default', { method: 'DELETE' }).catch(() => {}); } }; },
    google: (p, again, more) => ({
      start: async () => { const x = await A.ui('/antigravity/start', { body: more ? { account: 'new' } : {} }); return x.signedIn ? { done: true } : { url: x.url, paste: true, expires: 12e5, tips: ['Open the Google page', more ? 'Choose the other Google account, the one not connected yet' : 'Choose the Google account that has Google AI Pro', 'Allow access, then copy the code Google shows and paste it here'] }; },
      submit: async code => { const x = await A.ui('/antigravity/code', { body: { code } }); return x.ok ? { done: true } : { error: x.error || 'Google did not accept that code' }; },
      cancel: () => A.ui('/antigravity/cancel', { method: 'POST' }).catch(() => {}) }),
    chatgptMore: () => ({
      start: async () => { const x = await A.ui('/pools/chatgpt/add', { body: {} }); return { url: x.url, paste: false, code: x.code, expires: x.expires || 9e5, every: 3000, tips: ['Open the ChatGPT page', 'Sign in with the other ChatGPT account, the one not connected yet', 'Approve it there. This panel finishes by itself.'] }; },
      submit: async () => ({ error: 'Approve it on the ChatGPT page. This panel finishes by itself.' }),
      poll: async () => { const x = await A.ui('/pools/chatgpt/add'); return x.state === 'done' ? 'done' : x.state === 'waiting' ? 'pending' : { error: x.error || (x.state === 'expired' ? 'The code ran out of time' : 'The sign-in did not finish') }; },
      cancel: () => A.ui('/pools/chatgpt/add', { method: 'DELETE' }).catch(() => {}) }),
  };
  const have = p => !!o.done && p.signin && (p.id === 'openai-codex' || p.id === 'antigravity-subscription');
  async function signin(p, back, again) {
    const title = 'Sign in to ' + esc(p.name.split(',')[0]) + (again ? ' again' : '');
    const openBtn = u => `<a class="btn md-open" href="${esc(u)}" target="_blank" rel="noopener">${icon('external')}<span>Open the Sign-In Page</span></a>`;
    const s = p.signin;
    if (s.kind === 'external') { view(title, `<p class="md-why">${esc(p.name)} signs in through its own app on the AI box, not here. Ask whoever looks after the AI box to sign it in there.</p>`, `${back ? '<button class="btn btn-ghost" type="button" id="mdBack">Back</button>' : ''}<button class="btn" type="button" data-close>Close</button>`); panel.querySelector('#mdBack')?.addEventListener('click', back); return; }
    const more = !again && o.provider && have(p);
    const F = s.kind === 'claude' ? FLOWS.claude(again) : s.kind === 'google' ? FLOWS.google(p, again, more) : more && p.id === 'openai-codex' ? FLOWS.chatgptMore(p) : FLOWS.engine(p);
    view(title, `<div class="md-wait">${icon('refresh')}<span>Getting the sign-in page</span></div>`, `${back ? '<button class="btn btn-ghost" type="button" id="mdBack">Back</button>' : ''}<button class="btn" type="button" data-close>Cancel</button>`);
    panel.querySelector('#mdBack')?.addEventListener('click', back);
    let over = false, timer = null;
    const end = () => { clearInterval(timer); if (!over) { over = true; F.cancel(); } };
    stop = end;
    let x;
    // a server without the Claude app or the engine's Claude part (P&P): installed from here, once, then the sign-in goes on by itself
    if (s.kind === 'claude') {
      const c = await A.ui('/install/claude').catch(() => null); if (stop !== end) return;
      if (c && !(c.cli && c.plugin && c.on)) { over = true; stop = null; return install(c); }
    }
    try { x = await F.start(); } catch (e) { if (stop !== end) return; over = true; stop = null; trouble(e.message || 'The sign-in did not start'); return; }
    if (stop !== end) return F.cancel();
    if (x.done) { over = true; stop = null; return finished(p.name.split(',')[0] + ' is connected'); }
    function install(c) {
      const j = c.job || {}, run = j.state === 'running', bad = j.state === 'failed', st = j.steps || [], miss = [!c.cli && 'the Claude app on the server', !(c.plugin && c.on) && 'the Claude part of the engine'].filter(Boolean).join(' and ');
      view(title, `<p class="md-why">${run || bad ? 'Installing what a Claude sign-in needs. It takes a few minutes and is needed once.' : `A Claude sign-in needs ${miss}. aqeelOS can install it now. It takes a few minutes and is needed once.`}</p>
        ${st.length ? `<ol class="md-steps">${st.map((t, i) => `<li><i class="num">${i + 1}</i><span>${esc(t)}</span></li>`).join('')}</ol>` : ''}${bad ? `<div class="banner md-trouble">${icon('warn')}<span>${esc(j.error || 'It did not install')}</span></div>` : ''}`,
      `${back ? '<button class="btn btn-ghost" type="button" id="mdBack">Back</button>' : ''}<button class="btn" type="button" data-close>${run ? 'Close' : 'Cancel'}</button><button class="btn btn-dark" type="button" id="mdIns"${run ? ' disabled' : ''}>${run ? 'Installing' : bad ? 'Try Again' : 'Install'}</button>`);
      let gone = false; const leave = () => { gone = true; }; stop = leave;
      panel.querySelector('#mdBack')?.addEventListener('click', () => { leave(); back(); });
      const again2 = async () => { await sleep(2000); if (gone || !panel.isConnected) return; const n = await A.ui('/install/claude').catch(() => c); if (gone) return; gone = true; stop = null; if (n.job?.state === 'done' || (n.cli && n.plugin && n.on)) return signin(p, back, again); install(n); };
      if (run) again2();
      panel.querySelector('#mdIns').addEventListener('click', async e => { if (await A.act(e.currentTarget, () => A.ui('/install/claude', { body: {} })) === undefined || gone) return; gone = true; stop = null; install({ ...c, job: { state: 'running', steps: [] } }); });
    }
    function trouble(msg) {
      view(title, `<div class="banner md-trouble">${icon('warn')}<span>${esc(msg)}</span><button class="btn btn-sm" type="button" id="mdAgain">Start Again</button></div>`, `${back ? '<button class="btn btn-ghost" type="button" id="mdBack">Back</button>' : ''}<button class="btn" type="button" data-close>Cancel</button>`);
      panel.querySelector('#mdAgain').addEventListener('click', () => signin(p, back, again)); panel.querySelector('#mdBack')?.addEventListener('click', back);
    }
    const tips = x.tips || [], until = Date.now() + x.expires;
    stop = null;
    view(title, `<ol class="md-steps">${tips.map((t, i) => `<li><i class="num">${i + 1}</i><span>${esc(t)}</span></li>`).join('')}</ol>${openBtn(x.url)}
      ${x.paste ? `<label class="field" for="mdCode"><span>Code</span><input class="input" id="mdCode" autocomplete="off" spellcheck="false" placeholder="Paste the code here"></label>` : `<div class="md-code"><span class="md-cap">Type this code there</span><b class="num">${esc(x.code)}</b><button class="btn btn-sm" type="button" data-copy="${esc(x.code)}">${icon('copy')}<span>Copy</span></button></div>`}
      <p class="md-left num" id="mdLeft"></p><span class="md-bar"><i id="mdLeftBar" style="--f:1"></i></span>
      <p class="md-st" id="mdSt" role="status" aria-live="polite">${x.paste ? '' : 'Waiting for you to approve it'}</p>
      ${again ? '<p class="md-why">Its name, place in Priority and agents stay as they are</p>' : ''}`,
      `${back ? '<button class="btn btn-ghost" type="button" id="mdBack">Back</button>' : '<button class="btn" type="button" data-close>Cancel</button>'}${x.paste ? `<button class="btn btn-dark" type="button" id="mdGo" disabled>${again ? 'Sign In' : 'Add Account'}</button>` : ''}`);
    stop = end;
    try { window.open(x.url, '_blank', 'noopener'); } catch { /* the link is on the page */ }
    panel.querySelector('#mdBack')?.addEventListener('click', () => { end(); back(); });
    panel.querySelector('[data-copy]')?.addEventListener('click', async e => { try { await navigator.clipboard.writeText(e.currentTarget.dataset.copy); A.toast('Code copied'); } catch { A.toast('The browser did not allow copying', 'neg'); } });
    const say = (m, bad) => { const st = panel.querySelector('#mdSt'); if (st) { st.textContent = m; st.classList.toggle('bad', !!bad); } };
    const tick = () => { const l = until - Date.now(), t = panel.querySelector('#mdLeft'), b = panel.querySelector('#mdLeftBar'); if (!t) return clearInterval(timer); if (l > 0) { t.textContent = 'The code works for ' + left(l) + ' more'; b.style.setProperty('--f', Math.max(0, l / x.expires).toFixed(3)); return; } clearInterval(timer); end(); trouble('The code ran out after ' + Math.round(x.expires / 60000) + ' minutes. Start the sign-in again.'); };
    tick(); timer = setInterval(tick, 1000);
    const ok = async () => { if (over) return; clearInterval(timer); over = true; stop = null; const k = s.kind === 'google' ? 'p:antigravity-subscription' : s.kind === 'engine' ? 'p:' + s.id : ''; if (k) await A.ui('/accounts/allow', { body: { key: k } }).catch(() => {}); finished(again ? String(again.name).replace(/\.$/, '') + ' is connected again' : p.name.split(',')[0] + ' is added at the bottom of Priority'); };
    const watch = async () => { let bad = 0; while (panel.isConnected && !over && Date.now() < until) { await sleep(x.every || 3000); if (over || !F.poll) return; try { const v = await F.poll(); bad = 0; if (v === 'done') return ok(); if (v !== 'pending') { over = true; clearInterval(timer); return trouble(v.error); } } catch (e) { if (++bad >= 3) say('Could not check the sign-in: ' + sentence(e.message || 'no answer') + ' Still trying.', true); } } };
    if (!x.paste) { watch(); return; }
    const inp = panel.querySelector('#mdCode'), go = panel.querySelector('#mdGo');
    inp.addEventListener('input', () => { go.disabled = over || !inp.value.trim(); });
    inp.addEventListener('keydown', e => { if (e.key === 'Enter' && !go.disabled) { e.preventDefault(); go.click(); } });
    let watching = false;
    go.addEventListener('click', async () => {
      const code = inp.value.trim(); if (!code || over) return; go.disabled = true; say(s.kind === 'google' ? 'Checking with Google' : 'Checking the code');
      try { const v = await F.submit(code); if (v.done) return ok(); if (v.pending) { say(v.pending); if (!watching && F.poll) { watching = true; watch(); } return; } say(v.error, true); go.disabled = false; }
      catch (e) { say(e.message || 'That code did not work', true); go.disabled = false; }
    });
  }

  // ---- step 2b: an API key, tested before it is saved
  function key(p, back, again) {
    // the title names the key; a second line that only repeats it goes
    if (again && which === p.name.split(',')[0]) panel.querySelector('.drawer-head p')?.remove();
    const slug = p.key?.slug || 'custom', title = again ? 'Replace the ' + esc(p.name.split(',')[0]) + ' key' : 'Add an API key';
    view(title, `<div class="form md-form">
      <label class="field"><span>Provider</span><input class="input" value="${esc(p.custom ? 'Another provider' : p.name.split(',')[0])}" disabled></label>
      ${p.custom ? '<label class="field" for="mdBase"><span>Address</span><input class="input" id="mdBase" placeholder="https://api.example.com/v1" autocomplete="off" value="' + esc(p.base || '') + '"></label>' : ''}
      <label class="field" for="mdKey"><span>Key</span><input class="input" id="mdKey" type="password" autocomplete="off" spellcheck="false"><small class="card-note">It is stored on the AI box and shown only as its last 4</small></label>
      <label class="field" for="mdName"${p.base ? ' hidden' : ''}><span>Name</span><input class="input" id="mdName" placeholder="${esc((p.name.split(',')[0]) + ' key')}" autocomplete="off"></label>
      <div id="mdRes"></div></div>`,
      `${back ? '<button class="btn btn-ghost" type="button" id="mdBack">Back</button>' : ''}<button class="btn" type="button" data-close>Cancel</button><button class="btn btn-dark" type="button" id="mdGo">${again ? 'Replace Key' : 'Add Key'}</button>`);
    panel.querySelector('#mdBack')?.addEventListener('click', back);
    const go = panel.querySelector('#mdGo'), res = panel.querySelector('#mdRes'), k = panel.querySelector('#mdKey');
    go.addEventListener('click', async () => {
      const v = k.value.trim(); if (!v && !p.custom) { k.setAttribute('aria-invalid', 'true'); res.innerHTML = '<p class="md-bad">Paste the key first</p>'; return; }
      go.disabled = true; res.innerHTML = `<p class="md-why">Testing the key with ${esc(p.name.split(',')[0])}</p>`;
      try {
        const x = await A.ui('/connect/key', { body: { provider: slug === 'anthropic' && p.id === 'claude' ? 'anthropic' : slug, key: v, base: panel.querySelector('#mdBase')?.value.trim() || undefined, name: panel.querySelector('#mdName').value.trim() || (p.base ? p.name : undefined), id: again?.key?.slice(2) } });
        if (x.ok === false) throw new Error(x.message || 'The provider refused this key');
        if (x.key) await A.ui('/accounts/allow', { body: { key: x.key } }).catch(() => {});
        res.innerHTML = `<p class="md-good">${icon('check')}<span>${esc(x.message || 'The key works')}</span></p>`;
        setTimeout(() => finished(again ? 'The key is saved' : 'The key is added at the bottom of Priority'), 600);
      } catch (e) { k.setAttribute('aria-invalid', 'true'); res.innerHTML = `<p class="md-bad">${esc(sentence(e.message || 'The provider refused this key'))} Check that you copied all of it.</p>`; go.disabled = false; go.querySelector('span') ? null : (go.textContent = 'Test Again'); }
    });
  }

  // where to start: a reconnect goes straight to its account's way in; a named provider skips the list
  if (o.again) {
    const a = o.again, id = a.kind === 'claude' ? 'claude' : a.kind === 'google' ? 'antigravity-subscription' : a.key.slice(2).split('#')[0];
    let p = list.find(x => x.id === id);
    // not a provider the engine knows: one of your own addresses, which keeps its address and name; only the key is new
    if (!p) { const own = (await A.ui('/connect/custom').catch(() => null))?.endpoints?.find(x => x.id === id); p = own ? { id: 'custom', name: own.name, custom: true, base: own.base_url, key: { slug: 'custom' } } : { id, name: String(a.name).replace(/\.$/, ''), key: { slug: id } }; }
    return p.signin ? signin(p, null, a.kind === 'claude' ? a : { ...a }) : key(p, null, a);
  }
  if (o.provider) { const p = list.find(x => x.id === o.provider); if (p) return p.signin ? signin(p, pick) : key(p, pick); }
  pick();
}
