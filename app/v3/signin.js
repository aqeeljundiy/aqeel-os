// aqeelOS v3, the screens before you are signed in (21 Dec 2026, boards "Sign In", "Invite" and the part sheets): the password
// and the two-step code, a forgotten password, the owner's recovery code, the first-run owner account, an invite link
// (/#invite/<code>) and a reset link (/#reset/<token>). Server: signin-routes.mjs and account-auth.mjs, as the old front end.
import { icon, mark } from './icons.js';
import { esc } from './fmt.js';
import { field, codeBoxes, wireCode } from './ui.js';

const post = async (path, body) => {
  const r = await fetch(path, { method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json', 'x-hui': '1' }, body: JSON.stringify(body) });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(d.error || (r.status === 429 ? 'Too many tries. Wait a few minutes, then try again.' : 'That did not work. Try again.')), { status: r.status });
  return d;
};
const card = (inner, cls = '') => `<form class="signin-card${cls ? ' ' + cls : ''}" novalidate><div class="si-brand"><span class="brand-mark">${mark()}</span><span>aqeelOS</span></div>${inner}</form>`;
const head = (h, p) => `<div class="si-head"><h1>${esc(h)}</h1>${p ? `<p>${p}</p>` : ''}</div>`;
const pwField = (name, label, auto, hint) => `<label class="field" for="si-${name}"><span>${esc(label)}</span><span class="si-pw"><input class="input" id="si-${name}" name="${name}" type="password" autocomplete="${auto}" required><button class="icbtn si-eye" type="button" aria-label="Show the password" aria-pressed="false">${icon('eye')}</button></span>${hint ? `<small class="field-msg">${esc(hint)}</small>` : ''}</label>`;
function shake(f) { f.classList.remove('shake'); void f.offsetWidth; f.classList.add('shake'); }
function wire(el, submit) {
  const f = el.querySelector('form'), err = el.querySelector('.signin-err'), b = f.querySelector('button[type=submit]');
  el.querySelectorAll('.si-eye').forEach(e => e.addEventListener('click', () => { const i = e.parentElement.querySelector('input'), on = i.type === 'password'; i.type = on ? 'text' : 'password'; e.setAttribute('aria-pressed', on); e.setAttribute('aria-label', on ? 'Hide the password' : 'Show the password'); }));
  f.addEventListener('submit', async e => {
    e.preventDefault(); err.textContent = '';
    b.disabled = true;
    try { await submit(Object.fromEntries(new FormData(f)), f); }
    catch (x) { err.textContent = x.message; shake(f); }
    finally { if (b.isConnected) b.disabled = false; }
  });
  (f.querySelector('input:not([type=hidden])'))?.focus();
  return f;
}
const need = (v, say) => { if (!String(v || '').trim()) throw new Error(say); return String(v).trim(); };

export function signinScreens(A, el, start, loaderDone) {
  const S = {};
  S.password = () => {
    loaderDone();
    el.innerHTML = card(`${head('Sign in to aqeelOS.', 'Your agents, chats and automations.')}
      <label class="field" for="si-name"><span>Username</span><input class="input" id="si-name" name="name" autocomplete="username" required autocapitalize="none" spellcheck="false"></label>
      ${pwField('password', 'Password', 'current-password')}
      <p class="signin-err" role="alert"></p>
      <button class="btn btn-dark" type="submit">Sign In</button>
      <div class="si-links"><button class="txtbtn" type="button" data-forgot>Forgot your password?</button></div>`);
    el.querySelector('[data-forgot]').onclick = () => S.forgot();
    wire(el, async d => {
      const name = need(d.name, 'Enter your username or email.');
      if (!d.password) throw new Error('Enter your password.');
      let j;
      try { j = await post('/auth/login', { name, password: d.password }); }
      catch (x) { if (x.status === 401 || x.status === 400 || x.status === 403) throw new Error(x.message && !/^That did not work/.test(x.message) && !/password/i.test(x.message) ? x.message : 'That password is not right. Try again, or ask an admin for a new one.'); throw x; }
      if (j && j.needCode) return S.code(j, { name, password: d.password });
      await start();
    });
  };
  // the two-step code: six boxes, a new code after 60 seconds (the password is sent again, which mails a new one)
  S.code = (j, again) => {
    el.innerHTML = card(`${head('Enter the code.', `We sent it to ${esc(j.to || 'your email')}. It works for 10 minutes.`)}
      <div class="field"><span>Code from your email</span>${codeBoxes('code')}</div>
      <p class="signin-err" role="alert"></p>
      <button class="btn btn-dark" type="submit">Confirm</button>
      <div class="si-links"><span class="si-wait num" aria-live="polite"></span><button class="txtbtn" type="button" data-resend hidden>Send a New Code</button><span class="grow"></span><button class="txtbtn" type="button" data-back>Back</button></div>`);
    let key = j.key, left = 60, tm;
    const wait = el.querySelector('.si-wait'), rs = el.querySelector('[data-resend]');
    const tick = () => { if (!wait.isConnected) return clearInterval(tm); if (left <= 0) { clearInterval(tm); wait.textContent = ''; rs.hidden = false; return; } wait.textContent = `Send a new code in 0:${String(left).padStart(2, '0')}.`; left--; };
    tm = setInterval(tick, 1000); tick();
    rs.onclick = async () => { rs.hidden = true; try { const n = await post('/auth/login', again); key = n.key || key; A.toast('A new code is on its way.'); } catch (x) { el.querySelector('.signin-err').textContent = x.message; } left = 60; tm = setInterval(tick, 1000); tick(); };
    el.querySelector('[data-back]').onclick = () => { clearInterval(tm); S.password(); };
    const f = wire(el, async d => {
      const code = String(d.code || '');
      if (code.length < 6) throw new Error('Enter all 6 digits.');
      try { await post('/auth/code', { key, code }); }
      catch (x) { f.querySelectorAll('.code-box').forEach(i => { i.value = ''; }); f.querySelector('.code-box').focus(); throw new Error(x.status === 429 ? x.message : 'That code is not right. Check the newest email and try again.'); }
      clearInterval(tm); await start();
    });
    wireCode(el, () => f.requestSubmit());
    f.querySelector('.code-box').focus();
  };
  S.forgot = () => {
    el.innerHTML = card(`${head('Reset your password.', 'Type your username or email. If it has an email, a link to set a new password goes there.')}
      ${field({ name: 'who', label: 'Username or email', auto: 'username', attrs: 'autocapitalize="none" spellcheck="false"' })}
      <p class="signin-err" role="alert"></p>
      <button class="btn btn-dark" type="submit">Send the Link</button>
      <div class="si-links"><button class="txtbtn" type="button" data-rec>I have a recovery code</button><span class="grow"></span><button class="txtbtn" type="button" data-back>${icon('back')}<span>Back</span></button></div>`);
    el.querySelector('[data-back]').onclick = () => S.password();
    el.querySelector('[data-rec]').onclick = () => S.recover();
    wire(el, async d => {
      await post('/auth/forgot', { who: need(d.who, 'Enter your username or email.') });
      el.innerHTML = card(`${head('Check your email.', 'If that account has an email, a reset link is on its way. It works for one hour. No email on the account? Ask an admin for a new password.')}<p class="signin-err" role="alert"></p><button class="btn" type="submit">Back to Sign In</button>`);
      wire(el, async () => S.password());
    });
  };
  S.recover = () => {
    el.innerHTML = card(`${head('Use a recovery code.', 'For the owner. It sets a new password and turns two-step sign-in off. You get a new code after.')}
      ${field({ name: 'code', label: 'Recovery code', attrs: 'autocapitalize="none" spellcheck="false"' })}
      ${pwField('password', 'New password', 'new-password', 'At least 8 characters.')}
      <p class="signin-err" role="alert"></p>
      <button class="btn btn-dark" type="submit">Set the Password</button>
      <div class="si-links"><span class="grow"></span><button class="txtbtn" type="button" data-back>${icon('back')}<span>Back</span></button></div>`);
    el.querySelector('[data-back]').onclick = () => S.password();
    wire(el, async d => { const r = await post('/auth/recover', { code: need(d.code, 'Enter the recovery code.'), password: need(d.password, 'Enter a new password.') }); S.showCode(r.recovery, 'You are back in.'); });
  };
  // the owner account, the first time aqeelOS runs
  S.setup = () => {
    loaderDone();
    el.innerHTML = card(`${head('Make the owner account.', 'You are the first person here. The owner can add everyone else.')}
      ${field({ name: 'name', label: 'Your name', auto: 'name' })}
      ${field({ name: 'email', label: 'Email', type: 'email', auto: 'email', hint: 'You sign in with it. Codes and alerts go here.', attrs: 'autocapitalize="none" spellcheck="false" inputmode="email"' })}
      ${pwField('password', 'Password', 'new-password', 'At least 8 characters.')}
      <p class="signin-err" role="alert"></p>
      <button class="btn btn-dark" type="submit">Make the Account</button>`);
    wire(el, async d => { const r = await post('/auth/setup', { name: need(d.name, 'Enter your name.'), email: need(d.email, 'Enter your email.'), password: need(d.password, 'Enter a password.') }); S.showCode(r.recovery, 'Your account is ready.'); });
  };
  // a recovery code is shown once, with a copy button
  S.showCode = (code, h) => {
    if (!code) return start();
    el.innerHTML = card(`${head(h, 'This is your owner recovery code. Save it in your password manager. It opens aqeelOS once if you lose your password or email. It is shown only now.')}
      <div class="si-code"><code>${esc(code)}</code><button class="btn btn-sm" type="button" data-copy>${icon('copy')}<span>Copy</span></button></div>
      <p class="signin-err" role="alert"></p>
      <button class="btn btn-dark" type="submit">I Saved It</button>`);
    el.querySelector('[data-copy]').onclick = async e => { const ok = await navigator.clipboard.writeText(code).then(() => true, () => false); e.currentTarget.innerHTML = icon(ok ? 'check' : 'copy') + `<span>${ok ? 'Copied' : 'Copy'}</span>`; };
    wire(el, async () => { history.replaceState(null, '', '#/chat'); await start(); });
  };
  // /#invite/<code>: who sent it, then a name, email and password (board Invite)
  S.invite = async code => {
    loaderDone();
    el.innerHTML = card(`${head('Opening your invite.', '')}<p class="signin-err" role="alert"></p><button class="btn btn-dark" type="submit" disabled>Join</button>`);
    let info = null;
    try { const r = await fetch('/auth/invite?code=' + encodeURIComponent(code), { headers: { 'x-hui': '1' } }); if (r.ok) info = await r.json(); } catch (e) { /* shown as gone */ }
    if (!info) {
      el.innerHTML = card(`<span class="icbox">${icon('link')}</span>${head('This invite link no longer works.', 'It was used already or is older than 7 days. Ask the person who sent it for a new link.')}<p class="signin-err" role="alert"></p><button class="btn" type="submit">Go to Sign In</button>`, 'si-gone');
      wire(el, async () => { history.replaceState(null, '', '/v3#/chat'); S.password(); });
      return;
    }
    const role = info.role === 'admin' ? 'an admin' : 'a member';
    el.innerHTML = card(`${head('Join aqeelOS.', `You join as ${role}. An admin decides which agents you can use.`)}
      ${field({ name: 'name', label: 'Your name', value: info.name || '', auto: 'name' })}
      ${field({ name: 'email', label: 'Email', value: info.email || '', type: 'email', auto: 'email', hint: 'You sign in with it.', attrs: 'autocapitalize="none" spellcheck="false" inputmode="email"' })}
      ${pwField('password', 'Password', 'new-password', 'At least 8 characters.')}
      <p class="signin-err" role="alert"></p>
      <button class="btn btn-dark" type="submit">Join</button>`);
    wire(el, async d => {
      await post('/auth/accept', { code, name: need(d.name, 'Enter your name.'), email: String(d.email || '').trim(), password: need(d.password, 'Enter a password.'), username: info.username });
      history.replaceState(null, '', '/v3#/chat'); await start();
    });
  };
  // /#reset/<token>: the link from the email
  S.reset = async tok => {
    loaderDone();
    let info = null;
    try { const r = await fetch('/auth/reset?t=' + encodeURIComponent(tok), { headers: { 'x-hui': '1' } }); if (r.ok) info = await r.json(); } catch (e) { /* shown as gone */ }
    if (!info) {
      el.innerHTML = card(`<span class="icbox">${icon('link')}</span>${head('This reset link no longer works.', 'It was used already or is older than one hour. Ask for a new one.')}<p class="signin-err" role="alert"></p><button class="btn" type="submit">Ask for a New Link</button>`, 'si-gone');
      wire(el, async () => { history.replaceState(null, '', '/v3#/chat'); S.forgot(); });
      return;
    }
    el.innerHTML = card(`${head('Set a new password.', info.name ? esc(info.name) + ', pick a password you do not use anywhere else.' : 'Pick a password you do not use anywhere else.')}
      ${pwField('password', 'New password', 'new-password', 'At least 8 characters. Other devices are signed out.')}
      <p class="signin-err" role="alert"></p>
      <button class="btn btn-dark" type="submit">Set the Password</button>`);
    wire(el, async d => { await post('/auth/reset', { t: tok, password: need(d.password, 'Enter a new password.') }); history.replaceState(null, '', '/v3#/chat'); await start(); });
  };
  return S;
}
