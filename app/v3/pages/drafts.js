const store = { get: (k, d) => { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } }, set: (k, v) => { try { if (v == null) localStorage.removeItem(k); else localStorage.setItem(k, JSON.stringify(v)); store.changed?.(k); } catch (e) { /* private mode */ } } };
export { store };
const defaultStore = store;

// A delayed reply may retire only the copy it read. Verify each replacement before retiring anything.
function persist(storage, key, value) {
  storage.set(key, value); return JSON.stringify(storage.get(key)) === JSON.stringify(value);
}
const kept = kind => 'aq3-keep:code-' + kind + ':';
const keys = () => { try { return Object.keys(localStorage); } catch { return []; } };
const prefixOf = parts => JSON.stringify(parts).slice(0, -1) + ',';
export function editedPaths(scope) {
  const start = kept('editor'), prefix = start + prefixOf(JSON.parse(scope)), old = start + scope + ':', paths = new Set();
  const [owner,, project] = JSON.parse(scope), upgrade = start + prefixOf([owner, '', 'upgrade']);
  for (const k of keys()) {
    if (k.startsWith(old)) paths.add(k.slice(old.length));
    if (k.startsWith(prefix) || k.startsWith(upgrade)) try {
      const parts = JSON.parse(k.slice(start.length));
      if (parts[4] && k.startsWith(prefix)) paths.add(parts[4]);
      else if (parts[3].startsWith(project + ':')) paths.add(parts[3].slice(project.length + 1));
    } catch { /* unreadable key */ }
  }
  return [...paths];
}
// Duplicating a tab copies its sessionStorage. Only the live holder of this
// slot may retire inherited revisions. A new revision is ours immediately.
let slot, claimed = true;
const written = new Set();
function claimSlot() {
  if (slot || !globalThis.navigator?.locks || typeof window === 'undefined') return;
  slot = sessionStorage.getItem('aq3-draft-slot') || crypto.randomUUID();
  sessionStorage.setItem('aq3-draft-slot', slot); claimed = false;
  navigator.locks.request('aq3-drafts:' + slot, { ifAvailable: true }, lock => {
    if (!lock) return;
    claimed = true;
    return new Promise(release => addEventListener('pagehide', () => {
      release(); slot = null; claimed = false;
      addEventListener('pageshow', claimSlot, { once: true });
    }, { once: true }));
  }).catch(() => {});
}
const receipts = new Set(), uploads = new Map();
function notifyReceipt(key) { for (const notify of receipts) notify(key); }
globalThis.addEventListener?.('storage', e => {
  if (e.key === 'aq3-received' && e.newValue) notifyReceipt(e.newValue);
});
// Reuse the upload in this document. Only its temporary id survives a reload.
export function restoring(file, redraw) {
  const live = uploads.get(file.pending);
  live?.ready.then(() => redraw(live)); return live || file;
}
export function draftCopies(scope, path, kind, legacyKey, storage = store, group) {
  const [owner,, project, chat] = JSON.parse(scope), file = path != null, start = kept(kind || (file ? 'editor' : 'draft'));
  const base = start + scope + (file ? ':' + path : ''), legacy = kind ? legacyKey : 'aq3-cn-draft:' + scope;
  const prefix = start + prefixOf([...JSON.parse(scope), ...(file ? [path] : [])]);
  const old = start + JSON.stringify([owner, '', 'upgrade', file ? project + ':' + path : chat || 'new:' + project]);
  const entries = () => keys().filter(k => k === base || (!file && k === legacy) || k.startsWith(prefix));
  const previous = k => !kind && (k === old || k.startsWith(old.slice(0, -1) + ','));
  let selected, revision;
  try { claimSlot(); selected = sessionStorage.getItem(base); } catch { /* storage disabled */ }
  // After the first press, a half-written follow-up belongs to that New.
  // Other New pages can still recover it in Other drafts after a reload.
  const grouped = id => prefix + JSON.stringify(id) + ',';
  const available = entries().filter(k => !group || !k.startsWith(prefix) || !k.slice(prefix.length).includes(','));
  let current = available.includes(selected) ? selected : kind === 'waiting' ? null : available.at(-1);
  const pick = k => {
    revision = null; selected = current = k;
    try { if (k) sessionStorage.setItem(base, k); else sessionStorage.removeItem(base); } catch { /* still saved locally */ }
  };
  const remove = k => { if (k) storage.set(k, null); };
  function received(k) {
    if (!k) return;
    remove(k); notifyReceipt(k);
    try { localStorage.setItem('aq3-received', k); localStorage.removeItem('aq3-received'); } catch { /* storage disabled */ }
    if (k === current) pick(null);
  }
  function onReceipt(fn) {
    const listener = k => { if (k === current) { pick(null); fn(); } };
    receipts.add(listener); return () => receipts.delete(listener);
  }
  const read = () => current ? storage.get(current, null) : null;
  const write = (value, replace = current === selected || current === legacyKey ? current : null) => {
    const k = value && (group?.() ? grouped(group()) : prefix) + JSON.stringify(revision = crypto.randomUUID()) + ']';
    if (k && !persist(storage, k, value)) return false;
    if (!claimed) { if (!written.has(replace)) replace = null; if (k) written.add(k); }
    written.delete(replace); pick(k); remove(replace); return true;
  };
  return {
    moveGroup(to, extra) {
      if (!group?.()) return true;
      const from = grouped(group());
      for (const key of entries().filter(k => k.startsWith(from))) {
        const target = start + prefixOf(JSON.parse(to)) + key.slice(from.length);
        const draft = storage.get(key), value = extra ? { ...draft, ...extra } : draft;
        if (!persist(storage, target, value)) return false;
        received(key);
      }
      return true;
    },
    read, write, key: () => current, blank: () => pick(null), remove, received, onReceipt,
    sendId() {
      // Use the revision both tabs read, including for a draft from before revision keys.
      if (revision) return revision;
      if (current && !current.startsWith(prefix)) write(read(), current);
      return revision ||= current?.startsWith(prefix) ? JSON.parse(current.slice(start.length)).at(-1) : crypto.randomUUID();
    },
    track(file, active) {
      const token = file.pending ||= crypto.randomUUID();
      uploads.set(token, file);
      file.ready.then(() => {
        uploads.delete(token); delete file.pending;
        if (!active() || file.err) return;
        for (const key of entries()) {
          const d = storage.get(key), ref = (d?.attachments || d?.files)?.find(a => a.pending === token);
          if (!ref) continue;
          delete ref.pending; delete ref.err;
          if (file.picture) ref.picture = file.picture;
          else if (file.id) ref.id = file.id;
          else if (file.path) ref.path = file.path;
          else if (file.url?.startsWith('data:')) ref.url = file.url;
          storage.set(key, d);
        }
      });
    },
    others: () => [...entries(), ...keys().filter(previous)].filter(k => k !== current).map(k => ({ key: k, old: previous(k), value: storage.get(k) })).filter(x => x.value),
    select(k) {
      const value = storage.get(k);
      if (!value) return false;
      if (previous(k)) return write(file ? value : { text: value }, k);
      if (!entries().includes(k)) return false;
      pick(k); return true;
    },
  };
}

// Generic keys stay private even if parking the previous owner's values failed.
export function agentDraftStore(A) {
  const viewer = A.me;
  const active = () => viewer && viewer === A.me && (!A.session || A.session.current(viewer.id)) && localStorage.getItem('aq3-draft-of') === viewer.id;
  return {
    get(k, d) { try { const v = active() ? localStorage.getItem(k) : null; return v == null ? d : JSON.parse(v); } catch { return d; } },
    set(k, v) { try { if (!active()) return; if (v == null) localStorage.removeItem(k); else localStorage.setItem(k, JSON.stringify(v)); } catch { /* private mode */ } },
  };
}

// Only a fresh waiting list can retire the link from an edit to a queued item.
export function recoverAfter(scope, after) {
  const prefix = kept('after') + prefixOf(JSON.parse(scope)), waiting = new Set(after.map(x => x.key));
  let count = 0;
  for (const key of keys().filter(k => k.startsWith(prefix))) {
    const draft = store.get(key);
    if (!draft?.text) continue;
    let ids;
    try { ids = JSON.parse(key.slice(kept('after').length)); } catch { continue; }
    if (waiting.has(ids[4])) continue;
    const to = kept('draft') + scope.slice(0,-1) + ',' + JSON.stringify(ids[5] || crypto.randomUUID()) + ']';
    store.set(to, draft);
    if (store.get(to)?.text === draft.text) { store.set(key, null); count++; }
  }
  return count;
}

// Upload ids live on the paired computer. A File, object URL or pending promise is never a durable attachment.
export function messageDraft(scope, group) {
  const copies = draftCopies(scope, null, null, null, store, group);
  return {
    ...copies,
    read() {
      const d = copies.read();
      return { text: typeof d === 'string' ? d : d?.text || '', points: d?.points || [], attachments: d?.attachments || [], ...(d?.historyId && { historyId: d.historyId }), ...(d?.helperId && { helperId: d.helperId }) };
    },
    write(text, attachments, points, { historyId, helperId } = {}, replace) {
      const files = attachments.map(({ id, name, size, pic, pending }) => ({ id, name, size, pic, ...(pending && { pending }), ...(!id ? { err: 'Attach again' } : {}) }));
      return copies.write(text || files.length || points.length ? { text, points, attachments: files, historyId, helperId } : null, replace);
    },
  };
}

// One local entry per press. Concurrent windows cannot lose each other's writes by replacing an array.
export function outbox(scope, store = defaultStore) {
  const prefix = 'aq3-keep:code-queue:' + scope.slice(0, -1) + ',', legacy = 'aq3-cn-queue:' + scope;
  const key = id => prefix + JSON.stringify(id) + ']';
  const list = () => keys().filter(k => k.startsWith(prefix)).map(k => store.get(k)).filter(Boolean)
    .sort((a, b) => a.at - b.at || (a.order || 0) - (b.order || 0));
  const put = item => persist(store, key(item.sendId), { at: Date.now(), ...item });
  return {
    list, put, prefix, read: item => store.get(key(item.sendId)), remove: item => store.set(key(item.sendId), null),
    migrate(source = legacy) {
      const old = store.get(source, []);
      if (!Array.isArray(old)) return false;
      if (!old.length) return true;
      // Assign ids before splitting the old list. A full disk can interrupt the move.
      for (const q of old) q.sendId ||= crypto.randomUUID();
      if (!persist(store, source, old) || !old.every(put)) return false;
      store.set(source, null); return true;
    },
  };
}

export function limitedPermission(saved, shown) {
  const order = ['plan', 'ask', 'auto', 'full'];
  return order[Math.min(order.indexOf(saved), order.indexOf(shown))] || 'plan';
}

const listeners = new Set(), sending = new Set(), readying = new Map();
// One upload for each press, whichever view or button waits for it.
function readied(p, prepare) {
  if (prepare && !readying.has(p.sendId)) readying.set(p.sendId, (async () => {
    let result, error;
    try { result = await prepare(); } catch (e) { error = e; }
    readying.delete(p.sendId);
    return { prepare: () => { if (error) throw error; return result; }, files: p.files, attachments: p.attachments };
  })());
  return readying.get(p.sendId);
}
let page;
export function outgoing(scope, current, storage = store, receipt, started, fresh = false) {
  page ||= crypto.randomUUID(); // deliberately not in sessionStorage, which a duplicate tab inherits
  let box = outbox(scope, storage), tail, group, wake, redraw, join, owners = new Set();
  const lease = () => 'aq3-line:' + box.prefix;
  const locks = () => globalThis.navigator?.locks;
  const exclusive = (p, fn) => locks() ? locks().request('aq3-send:' + p.sendId, { ifAvailable: true }, fn) : fn(true);
  const notify = () => { for (const fn of listeners) fn(box.prefix); };
  const same = item => { const saved = current() && box.read(item); return !!saved && saved.stamp === item.stamp; };
  const update = (p, state, reason = '') => {
    if (!current()) return false;
    const next = { ...p, owner: page, state, reason, stamp: crypto.randomUUID() };
    if (!box.put(next)) return false;
    Object.assign(p, next); notify(); return true;
  };
  const remove = p => { if (same(p)) { box.remove(p); notify(); if (p.uploading) return wake?.(); } };
  const owned = p => p.owner === page;
  const automatic = p => (owned(p) || owners.has(p.owner)) && (!fresh || group && p.group === group) && (p.state === 'waiting' || p.state === 'staged');
  const list = () => current() ? box.list().filter(p => !fresh || (group ? (p.group || p.sendId) === group : !sending.has(p.sendId))) : [];
  const remote = new Set(), busy = p => sending.has(p.sendId) || remote.has(p.sendId);
  // Once posted, only a receipt can rule out a start after a crash.
  function issue(p) {
    p.posted = true; delete p.refused;
    if (!same(p) || !box.put(p)) throw Error('Could not save the message.');
  }
  async function check(p, explicit = false) {
    if (!same(p)) return false;
    if (!p.posted) return true;
    const reason = p.reason;
    if (!update(p, 'checking')) return false;
    let result;
    try { result = await receipt(p); } catch { /* an unavailable receipt proves nothing */ }
    if (!same(p)) return false;
    if (result?.state === 'started') { remove(p); await started?.(p, result); return false; }
    if (result?.state === 'unknown' || (p.refused && result?.state !== 'handed')) {
      p.refused = true; return update(p, 'failed', reason);
    }
    p.checked = explicit; update(p, 'uncertain'); return false;
  }
  function stage(p, draft) {
    p.sendId ||= draft?.sendId() || crypto.randomUUID(); p.at ||= Date.now();
    if (!current() || box.read(p)) return false;
    // Publish 'sending' only under the send lock. Other tabs check it immediately.
    if (fresh) p.group = group ||= p.sendId;
    if (p.early || p.files?.some(f => f.pending) || p.attachments?.some(f => !f.id)) p.uploading = true;
    const last = list().at(-1);
    if (last?.at === p.at) p.order = (last.order || 0) + 1;
    if (!update(p, 'staged')) { if (group === p.sendId) group = null; return false; }
    if (last) setTimeout(() => { if (same(p) && p.state === 'staged') notify(); }, 1000);
    return true;
  }
  // Pick inside the conversation lock. The press lock also covers receipt checks.
  function admit(fn) {
    if (locks()) return locks().request('aq3-admit:' + box.prefix + (fresh ? group : ''), fn);
    const pending = tail = tail ? tail.then(fn) : Promise.resolve(fn());
    return pending.finally(() => { if (tail === pending) tail = null; });
  }
  function dispatch(p, deliver) {
    if (!same(p) || busy(p)) return false;
    return exclusive(p, async lock => {
      if (!lock || !same(p) || !update(p, 'sending')) return false;
      sending.add(p.sendId);
      try {
        const ok = await deliver(p, () => same(p));
        if (ok === true) remove(p);
        else if (same(p)) update(p, ok === 'wait' ? 'waiting' : 'failed', p.reason);
        return ok === true || ok === 'wait';
      } catch (e) {
        if (same(p) && p.posted && !p.refused && (!e.status || [408, 502, 504].includes(e.status) || e.code === 'already_started')) await check(p);
        else if (same(p)) { if (p.posted) p.refused = true; update(p, 'failed', e.message); }
        return false;
      } finally { sending.delete(p.sendId); notify(); }
    });
  }
  function pause(then, after) {
    const rows = list(), start = after ? rows.findIndex(q => q.sendId === after) + 1 : 0;
    for (const q of rows.slice(start)) if (q.sendId !== then && (q.steerFor || !q.posted || q.refused) && ['staged','sending','waiting','sent'].includes(q.state)) update(q, 'paused');
  }
  function line(deliver, ready, urgent) {
    const pending = new Map(); let draining = false;
    return wake = async function later(item, prepare, now = false) {
      if (item) {
        if (!same(item) || busy(item)) return false;
        if (fresh) group ||= item.group || item.sendId;
        const old = pending.get(item.sendId), job = old && same(old.item) ? old : { item, prepare };
        job.now = now; pending.set(item.sendId, job);
        // Reserve the place at the press, but hold neither lock during upload.
        const upload = item.uploading && readied(item, prepare);
        if (upload) {
          if (item.state === 'paused') update(item, 'staged');
          const { prepare: done, files, attachments } = await upload, saved = current() && box.read(item);
          job.prepare = done; delete item.uploading; Object.assign(item, { files, attachments });
          // Stopped, or taken over by another view, while it uploaded: the row keeps its file.
          if (saved?.uploading) { delete saved.uploading; box.put({ ...saved, files, attachments }); notify(); }
          if (!same(item)) { await later(); return false; }
        }
      }
      if (draining || !pending.size && !list().length) return true;
      draining = true;
      return admit(async () => {
        // Free again in the same step as the last look at the list, so no wake-up falls in between.
        try {
          if (locks()?.query && !fresh) {
            const active = new Set((await locks().query()).held.filter(l => l.mode === 'shared' && l.name.startsWith(lease())).map(l => l.name.slice(lease().length)));
            const previous = owners; owners = active;
            for (const id of active) if (id !== page && !previous.has(id)) locks().request(lease() + id, () => { owners.delete(id); if (redraw) { redraw(); later(); } });
            redraw?.();
          }
          let result = true;
          for (;;) {
            for (const [id, job] of pending) if (!same(job.item)) pending.delete(id);
            const queue = list().filter(q => automatic(q) || pending.has(q.sendId));
            const head = queue.find(q => pending.get(q.sendId)?.now || owned(q) && urgent(q)) || queue[0];
            if (!head) return result;
            const job = pending.get(head.sendId), p = job?.item || head;
            if (p.uploading && readying.has(p.sendId) || !job && (!owned(p) || !ready(p))) return result;
            pending.delete(p.sendId);
            const ok = await dispatch(p, (q, valid) => deliver(q, valid, job?.prepare, owners.size > 1));
            if (!ok && p.state === 'failed' && same(p)) pause(null, p.sendId);
            // What was passed because its window is gone stays paused when that window comes back.
            if (ok === true && !fresh) for (const q of list()) if (!automatic(q) && ['waiting','staged'].includes(q.state) && (q.at - p.at || (q.order || 0) - (p.order || 0)) < 0) update(q, 'paused');
            if (p.sendId === item?.sendId) result = ok;
            if (same(p) && (automatic(p) || p.state === 'sending')) return result;
          }
        } finally { draining = false; }
      });
    };
  }
  return {
    group: () => group, line, stage, dispatch: (p, send) => busy(p) ? false : admit(() => dispatch(p, send)), issue, remove, same, automatic, busy, owned,
    async review(p, again = false) {
      if (!same(p) || busy(p)) return false;
      return exclusive(p, async lock => {
        if (!lock) return false;
        if (await check(p, true)) return true;
        if (!again || !same(p) || p.state !== 'uncertain') return false;
        // Explicit Send again is a new instruction. Retry always retains the old ID.
        const next = { ...p, sendId: null, posted: false, checked: false, handed: false, at: Date.now() };
        if (!stage(next)) return false;
        remove(p); Object.assign(p, next); return true;
      });
    },
    list, pause,
    migrate: source => current() && box.migrate(source),
    save: p => same(p) && box.put(p),
    wait: (p, state = 'waiting') => same(p) && update(p, state),
    transfer(p, scope) {
      if (!outgoing(scope, current, storage).stage(p)) return false;
      box.remove(p); notify(); return true;
    },
    move(scope, first) {
      const next = outbox(scope, storage);
      if (box.prefix === next.prefix || !current()) return;
      if (fresh) group ||= first?.group || first?.sendId;
      for (const q of box.list()) {
        if (fresh ? (q.group || q.sendId) !== group : !owned(q)) continue;
        if (next.put(q)) box.remove(q);
      }
      notify(); box = next; fresh = false; join?.(); notify();
    },
    watch(fn) {
      let release; redraw = fn;
      const alive = new Promise(done => { release = done; });
      join = () => locks()?.request(lease() + page, { mode: 'shared' }, () => alive);
      if (!fresh) join();
      const listener = k => { if (current() && k?.startsWith(box.prefix)) fn(); };
      // A closing tab releases its send lock without a storage event.
      const observe = () => {
        if (!current() || !navigator.locks) return;
        for (const p of list()) {
          if (owned(p) || busy(p) || !['sending','checking'].includes(p.state)) continue;
          remote.add(p.sendId); fn();
          const released = async () => {
            remote.delete(p.sendId); fn();
            const saved = current() && box.read(p);
            if (!saved || owned(saved) || !['sending','checking'].includes(saved.state)) return;
            if (saved.posted) await check(saved);
            else update(saved, 'paused');
          };
          navigator.locks.request('aq3-send:' + p.sendId, released);
        }
      };
      queueMicrotask(observe);
      const changed = e => { if (e.key?.startsWith(box.prefix)) { listener(e.key); observe(); wake?.(); } };
      listeners.add(listener); addEventListener('storage', changed);
      return () => { release(); join = redraw = null; listeners.delete(listener); removeEventListener('storage', changed); };
    },
    row(p, { after, target, model, running, fork, held } = {}) {
      const other = remote.has(p.sendId), theirs = !owned(p) && !running && navigator.onLine !== false, failed = p.state === 'failed', uncertain = p.state === 'uncertain';
      const upload = p.uploading && p.state === 'staged' && automatic(p);
      const sending = !upload && !other && owned(p) && (p.state === 'sending' || p.state === 'staged' && Date.now() - p.at < 1000), active = other || sending || p.state === 'checking';
      const status = other ? 'Sending in another tab' : p.state === 'checking' ? 'Checking whether it started' :
        upload ? p.early ? 'Waiting for the model list' : 'Uploading' : sending ? 'Sending' : uncertain ? 'May have started' : failed ? 'Not sent' :
        !automatic(p) && !held ? p.unsure ? 'May have been read' : 'Paused' : target && !p.net ? 'Waiting' : p.retryModels ? 'Waiting for the model list' : theirs ? 'Waiting for another tab' : p.net ? 'Waiting for connection' : 'After';
      const files = [...(p.files || []), ...(p.attachments || []), ...(p.images || []), ...(p.paths || []).map(path => ({ name: path.split('/').pop() }))];
      const text = p.text || files[0]?.name || 'Message', copy = ['copy','Copy'], drop = ['drop','Discard'], edit = ['edit','Edit'];
      const reason = after || p.held || (!/^try again[.!]?$/i.test(p.reason) && p.reason);
      if (active || uncertain) target = '';
      const note = uncertain ? 'Check the chat.' : active ? '' : [model, reason].filter(Boolean).join('. ');
      const short = uncertain ? 'Check chat' : theirs && automatic(p) ? 'Other tab' : p.net && automatic(p) && !p.retryModels ? 'Offline' : target && !after ? status + '. Current job' : '';
      const acts = active ? [] : uncertain ? [['check','Check status'], copy, ...(p.checked ? [['again','Send again']] : []), drop] :
        upload || target && automatic(p) && !p.net ? [copy, drop] : p.busy && failed ? [['after','After'], ...(fork ? [['fork','Separate copy']] : []), edit, drop] :
        p.held ? [['review','Open chat'], copy, drop] :
        [['next', after ? 'Send after' : running ? 'Stop and send' : failed ? 'Retry' : p.unsure ? 'Send again' : 'Send now'], failed ? edit : copy, drop];
      return { id: p.sendId, sending, ic: active ? 'ring' : failed || uncertain ? 'warn' : 'clock', text, status, target, short, note, acts,
        full: [p.text, ...files.map(a => a.name), [status, target, note].filter(Boolean).join('. ')].filter(Boolean).join('\n\n') };
    },
  };
}
