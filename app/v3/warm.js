// Less waiting (owner, 23 Dec 2026: loading "is not smooth"). A page often asked for one thing, waited, then asked for the
// next. The addresses a page read last time are kept on this device (never the answers), and the next time they are all asked
// for at once: when the page opens, or already when the pointer rests on its menu row or a finger lands on it.
// An answer is used once, by the page it was read for, within 10 s; anything that writes throws the waiting answers away.
const AGE = 10e3, MOST = 14;
export function createWarm(call, store) {
  const got = new Map();   // address -> { at, p, key }
  let rec = null;          // the page loading now: { key, urls }
  const plain = o => (!o.method || o.method === 'GET') && o.body === undefined && !o.raw && !o.headers;
  const load = key => {
    for (const u of store.get(key) || []) {
      if (got.has(u) && Date.now() - got.get(u).at < AGE) continue;
      const fresh = u.startsWith('fresh '), p = call(fresh ? u.slice(6) : u, fresh ? { fresh: true } : {});
      p.catch(() => {});   // the page that asks for it gets the error
      got.set(u, { at: Date.now(), p, key });
    }
  };
  return {
    api(path, o = {}) {
      if (!plain(o)) { if (o.method && o.method !== 'GET' || o.body !== undefined) got.clear(); return call(path, o); }
      const u = (o.fresh ? 'fresh ' : '') + path, w = got.get(u);
      // an address with a clock in it is never asked for twice
      if (rec && rec.urls.size < MOST && !/\d{12,}/.test(path)) rec.urls.add(u);
      if (w) { got.delete(u); if (Date.now() - w.at < AGE) return w.p; }
      return call(path, o);
    },
    clear() { got.clear(); rec = null; },
    ahead: load,
    start(key) { rec = { key, urls: new Set() }; load(key); },
    done() { if (!rec) return; const { key, urls } = rec; rec = null; if (urls.size) store.set(key, [...urls]); for (const [u, w] of got) if (w.key === key) got.delete(u); },
  };
}
