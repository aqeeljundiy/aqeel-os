// 2 Jan 2027. Clearing a page cannot clear an HttpOnly cookie. Keep every tab behind
// the same sign-out screen until a confirmed POST or a new, deliberate sign-in.
const PENDING = 'aq3-signing-out', ACCOUNT = 'aq3-account';
// A refused check must leave the field usable. An expired session has its own sign-in screen.
export async function verifySend(A, viewer) {
  if (A.me !== viewer) return false;
  if (!A.session || await A.session.verify(viewer.id)) return A.me === viewer;
  if (A.me === viewer && A.session.current(viewer.id)) A.toast('Could not check your sign-in. Your text is still here. Try again.', 'neg');
  return false;
}
export function browserSession({ hide, waiting, signin, release, request = fetch, target = window }) {
  let account = '', generation = 0, timer, running, fallback = '', recovering = false;
  const read = key => { try { return target.localStorage.getItem(key) || ''; } catch { return key === PENDING ? fallback : account; } };
  const write = (key, value) => {
    if (key === PENDING) fallback = value;
    try { if (value) target.localStorage.setItem(key, value); else target.localStorage.removeItem(key); } catch { /* storage disabled */ }
  };
  const pending = () => read(PENDING) || fallback;
  const current = id => !!id && account === id && read(ACCOUNT) === id && !pending();
  function lock(explicit) {
    generation++; account = ''; clearTimeout(timer); hide(explicit);
  }
  function retryLater(mark, ms) {
    clearTimeout(timer);
    timer = setTimeout(() => { if (!recovering && mark === pending()) retry(); }, ms);
  }
  async function retry() {
    const mark = pending();
    if (!mark || running === mark || recovering) return;
    const all = mark.startsWith('all:');
    running = mark; clearTimeout(timer); waiting(all, false);
    try {
      const r = await request(all ? '/auth/logout-all' : '/auth/logout', {
        method: 'POST', headers: { 'x-hui': '1' }, credentials: 'same-origin', signal: AbortSignal.timeout(10000),
      });
      if (!r.ok || (await r.json())?.ok !== true) throw Error('Not confirmed');
      if (pending() !== mark) return;
      write(PENDING, ''); signin();
    } catch {
      if (pending() !== mark) return;
      waiting(all, true, retry, () => { recovering = true; clearTimeout(timer); signin(); });
      retryLater(mark, 15000);
    } finally { if (running === mark) running = ''; }
  }
  function signOut(route) {
    recovering = false;
    release?.();
    const mark = (route === '/auth/logout-all' ? 'all:' : 'one:') + Date.now();
    write(PENDING, mark); write(ACCOUNT, ''); lock(true);
    // The first write may have hit the quota. The drafts and snapshots are gone now.
    if (!read(PENDING)) write(PENDING, mark);
    return retry();
  }
  function resume() {
    const mark = pending();
    if (!mark) return false;
    lock(true); retry(); return true;
  }
  function expired() {
    if (pending()) return;
    const was = account;
    lock(false);
    if (was && read(ACCOUNT) === was) write(ACCOUNT, '');
    signin();
  }
  function authenticated() {
    recovering = false; generation++; clearTimeout(timer); write(PENDING, ''); write(ACCOUNT, '');
  }
  function accept(id, stamp) {
    if (generation !== stamp || pending()) return false;
    account = id; write(ACCOUNT, id); return true;
  }
  async function verify(id = account) {
    if (!current(id)) return false;
    const stamp = generation;
    try {
      const r = await request('/ui/me', { cache: 'no-store', headers: { 'x-hui': '1' }, signal: AbortSignal.timeout(8000) });
      const me = r.ok ? await r.json() : null;
      if (generation !== stamp || !current(id)) return false;
      if (r.status === 401 || (r.ok && me?.id !== id)) { expired(); return false; }
      return me?.id === id;
    } catch { return current(id) && !target.navigator.onLine; }
  }
  target.addEventListener('storage', e => {
    if (e.key !== ACCOUNT && e.key !== PENDING && e.key !== null) return;
    if (e.key === PENDING || e.key === null) fallback = '';
    const mark = pending();
    if (mark) {
      if (e.key === ACCOUNT) return;
      lock(true); waiting(mark.startsWith('all:'), false);
      // The tab that began sign-out usually finishes it. Take over if it went away.
      retryLater(mark, 12000);
    } else if (e.key === PENDING || (account && !current(account))) { lock(false); signin(); }
  });
  target.addEventListener('online', retry);
  target.addEventListener('pageshow', e => { if (e.persisted) resume() || verify(); });
  target.document.addEventListener('visibilitychange', () => {
    if (!target.document.hidden && account) { if (!current(account)) resume() || expired(); else verify(); }
  });
  return { current, signOut, resume, expired, authenticated, accept, verify, pending, get generation() { return generation; } };
}
