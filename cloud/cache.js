/* Device copy of the last verified learning record (IndexedDB).
   Opening the app then needs only the small head document: when the stored
   head matches, the record is not downloaded again; when only a few change
   logs are new, only those are fetched. The database stays the source of
   truth and every copy is checked against the head's fingerprint before use.
   Any storage error simply means "no copy". */
const NAME = 'study-cloud-cache-v1', STORE = 'kv';
let opening = null;

function open() {
 opening ||= new Promise(resolve => {
  let done = false;
  const finish = db => { if (!done) { done = true; clearTimeout(timer); resolve(db); } };
  const timer = setTimeout(() => finish(null), 1500);
  try {
   const r = indexedDB.open(NAME, 1);
   r.onupgradeneeded = () => { try { r.result.createObjectStore(STORE); } catch {} };
   r.onsuccess = () => finish(r.result);
   r.onerror = r.onblocked = () => finish(null);
  } catch { finish(null); }
 });
 return opening;
}

function run(mode, work) {
 return open().then(db => db && new Promise(resolve => {
  try {
   const tx = db.transaction(STORE, mode), req = work(tx.objectStore(STORE));
   tx.oncomplete = () => resolve(req.result ?? null);
   tx.onerror = tx.onabort = () => resolve(null);
  } catch { resolve(null); }
 })).catch(() => null);
}

export const cacheGet = key => run('readonly', s => s.get(key));
export const cachePut = (key, value) => run('readwrite', s => s.put(value, key));
export const cacheDrop = key => run('readwrite', s => s.delete(key));
