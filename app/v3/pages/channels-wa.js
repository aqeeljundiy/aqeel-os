// Linking a WhatsApp number to an agent, step by step and without risk to a link that works (the classic design's linkWhatsApp).
// The new design started the engine's pairing at once: it waited for a state the engine never sends, read its id under the
// wrong name, and never put anything back (audit, 25 Dec 2026). The order that is safe:
//   prepare  the server refuses when the number is connected, unless replacing it was asked for; an ended login is set aside
//   start    the engine makes a code; looked at again every 2 s until a phone scans it
//   apply    only now the channel is switched on with the new phone
//   leaving before that: the pairing is stopped and the login that was set aside goes back
// One step at a time: a new start, or leaving, waits for the step that is on its way, so nothing is put back too early.
// say(state, data): wait | code | linked | connected (it works already) | failed. No page code here, so the test can run it.
export function waLink(api, say, { every = 2000 } = {}) {
  let run = 0, pid = null, kept = null, scanned = false, done = false, wake = null, last = Promise.resolve();
  const nap = () => new Promise(ok => { const t = setTimeout(ok, every); wake = () => { clearTimeout(t); ok(); }; });
  const undo = async () => {
    const p = pid, k = kept, f = scanned; pid = kept = null; scanned = false;
    if (done) return;
    if (p) await api.cancel(p).catch(() => {});
    // once a phone was scanned its login is written already: force sets that one aside and puts the old one back
    if (k) await api.restore(k, f).catch(() => {});
  };
  async function go(me, o) {
    const mine = () => me === run;
    await undo(); if (!mine()) return;
    try {
      kept = (await api.prepare(!!o.replace))?.kept || null; if (!mine()) return;
      let s = await api.start(o.mode || 'bot'), miss = 0;
      pid = s.pairing_id || s.id || null;
      for (;;) {
        if (!mine()) return;
        if (s.status === 'connected') { scanned = true; say('linked', s); return; }
        if (/error|expired|cancel/.test(s.status || '')) { await undo(); if (mine()) say('failed', { error: /expired/.test(s.status) ? 'Nobody scanned the code in time' : s.error || 'WhatsApp could not start the link' }); return; }
        say(s.qr_data_url || s.qr_payload ? 'code' : 'wait', s);
        await nap(); if (!mine()) return;
        try { s = await api.status(pid); miss = 0; }
        catch (e) { const end = Date.parse(s.expires_at || ''); if (e.status === 404 || ++miss >= 6 || (isFinite(end) && Date.now() >= end)) throw e; }
      }
    } catch (e) {
      await undo(); if (!mine()) return;
      if (e.status === 409 && e.body?.connected) say('connected', { error: e.message, account: e.body.account });
      else say('failed', { error: e.message });
    }
  }
  const next = f => { wake?.(); return last = last.then(f, f); };
  return {
    start(o = {}) { const me = ++run; say('wait', {}); return next(() => go(me, o)); },
    stop() { run++; return next(undo); },
    linked: () => scanned,
    async apply(body) { const j = await api.apply(pid, body); done = true; return j; },
  };
}
// how the numbers typed under Allowed numbers go to the engine: digits only, comma separated
export const digits = s => (String(s || '').match(/\+?\d[\d\s-]{5,}\d/g) || []).map(x => x.replace(/\D/g, ''));
