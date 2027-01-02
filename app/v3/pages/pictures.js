// Keep a picture once. A draft or outgoing row carries only its owner-scoped reference.
const open = () => new Promise((resolve, reject) => {
  const req = indexedDB.open('aq3-pictures', 1);
  req.onupgradeneeded = () => req.result.createObjectStore('pictures');
  req.onerror = () => reject(req.error);
  req.onsuccess = () => resolve(req.result);
});
async function use(mode, action) {
  const db = await open();
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction('pictures', mode), result = action(tx.objectStore('pictures'));
      tx.oncomplete = () => resolve(result?.result);
      tx.onabort = () => reject(tx.error);
    });
  } finally { db.close(); }
}
export async function savePicture(owner, id, file, active) {
  localStorage.setItem('aq3-pictures', '1');
  await use('readwrite', table => {
    if (!active()) throw Error('Signed out');
    return table.put(file, [owner, id]);
  });
}
// A pre-picture-store draft can fill more than half the local quota. Replace
// the bytes in that same revision only after the picture transaction commits.
export async function migratePicture(owner, file, active, revision, store) {
  const id = crypto.randomUUID(), [head, data] = file.url.split(',');
  const blob = new Blob([Uint8Array.from(atob(data), c => c.charCodeAt(0))], { type: head.slice(5, -7) });
  await savePicture(owner, id, blob, active);
  if (!active()) return;
  const key = revision(), draft = key && store.get(key), ref = draft?.files?.find(a => a.url === file.url);
  if (!ref) return;
  ref.picture = id; delete ref.url; store.set(key, draft);
  if (!store.get(key)?.files?.some(a => a.picture === id)) return;
  file.picture = id; delete file.url; file.thumb = URL.createObjectURL(blob);
}
export async function picture(owner, file) {
  const blob = await use('readonly', table => table.get([owner, file.picture]));
  if (!blob) throw Error('Attach ' + file.name + ' again.');
  return blob;
}
export async function inlinePictures(owner, images) {
  return Promise.all(images.map(async file => {
    if (!file.picture) return file;
    const blob = await picture(owner, file);
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve({ name: file.name, url: reader.result });
      reader.onerror = () => reject(reader.error);
      reader.readAsDataURL(blob);
    });
  }));
}
export function keptPictures(owner) {
  const refs = new Set();
  for (const key of Object.keys(localStorage)) {
    const scope = key.replace(/^aq3-keep:code-(agent|queue|edit|waiting):/, '');
    if (scope === key || !scope.startsWith('[' + JSON.stringify(owner) + ',')) continue;
    let item;
    try { item = JSON.parse(localStorage.getItem(key)); } catch { continue; }
    for (const p of Array.isArray(item) ? item : [item])
      for (const f of p?.files || p?.images || []) if (f.picture) refs.add(f.picture);
  }
  return refs;
}
export function clearPictures(owner, all) {
  return use('readwrite', table => {
    const range = IDBKeyRange.bound([owner], [owner, []]);
    if (all) return table.delete(range);
    const refs = keptPictures(owner);
    const cursor = table.openKeyCursor(range);
    cursor.onsuccess = () => {
      const row = cursor.result;
      if (!row) return;
      if (!refs.has(row.key[1])) table.delete(row.key);
      row.continue();
    };
  });
}
