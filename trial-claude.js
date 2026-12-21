/* 시험용 사본 전용: Claude 저장소 대신 이 브라우저(localStorage)에 지어낸 기록을 둡니다.
   ?now=2026-12-20T09:00 처럼 주소에 날짜를 붙이면 그 시각으로 엽니다(서울 시각). ?reset=1 이면 기록을 처음 상태로. */
(() => {
 const q = new URLSearchParams(location.search);
 const NS = 'trialdb:';
 if (q.get('reset')) { for (const k of Object.keys(localStorage)) if (k.startsWith(NS) || k.startsWith('jp_') || k.startsWith('iroha')) localStorage.removeItem(k); try { indexedDB.deleteDatabase('study-cloud-cache-v1'); } catch {} }
 const nowParam = q.get('now');
 if (nowParam) {
  const target = Date.parse(nowParam + (/[zZ]|[+-]\d\d:?\d\d$/.test(nowParam) ? '' : '+09:00'));
  if (!isNaN(target)) {
   const Real = Date, offset = target - Real.now();
   class FakeDate extends Real { constructor(...a) { if (a.length) super(...a); else super(Real.now() + offset); } static now() { return Real.now() + offset; } }
   window.Date = FakeDate;
  }
 }
 const read = p => { const v = localStorage.getItem(NS + p); return v === null ? undefined : JSON.parse(v); };
 const write = (p, v) => localStorage.setItem(NS + p, JSON.stringify(v));
 const listeners = new Map();
 const snap = (id, data) => ({id, exists: data !== undefined, data: () => data === undefined ? undefined : JSON.parse(JSON.stringify(data)), metadata: {hasPendingWrites: false}});
 function docRef(path) {
  const id = path.split('/').pop();
  return {
   id, path,
   get: async () => snap(id, read(path)),
   set: async v => { write(path, v); for (const f of listeners.get(path) || []) f(snap(id, v)); },
   delete: async () => { localStorage.removeItem(NS + path); },
   onSnapshot: (ok) => { const s = listeners.get(path) || new Set(); s.add(ok); listeners.set(path, s); setTimeout(() => ok(snap(id, read(path))), 0); return () => s.delete(ok); },
   acquire: async () => ({acquired: true}),
   collection: name => colRef(path + '/' + name)
  };
 }
 function colRef(path) {
  const all = n => { const pre = NS + path + '/', out = []; for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (k.startsWith(pre) && !k.slice(pre.length).includes('/')) out.push(k.slice(pre.length)); } return out.sort().slice(0, n); };
  const q = n => ({get: async () => ({docs: all(n).map(id => snap(id, read(path + '/' + id))), size: all(n).length}), limit: m => q(m)});
  return {doc: id => docRef(path + '/' + id), limit: n => q(n), get: q(1e9).get};
 }
 const db = {doc: docRef, collection: colRef};
 const UID = 'trial-user', BASE = 'data/users/' + UID;
 async function seed() {
  if (read(BASE + '/head')) return;
  const r = await fetch('./trial-seed.json'); if (!r.ok) return;
  const {snapshot, kanji} = await r.json();
  const canonical = Object.keys(snapshot).sort().map(k => [k, snapshot[k]]);
  const b = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(canonical)));
  const fingerprint = Array.from(new Uint8Array(b), n => n.toString(16).padStart(2, '0')).join('');
  const revision = '00000000-0000-4000-8000-000000000001';
  write(BASE + '/store/blobs/base-seed~0', {s: JSON.stringify(snapshot), i: 0, n: 1});
  if (kanji) write(BASE + '/kanji', {revision: kanji.revision, progress: kanji.progress});
  write(BASE + '/head', {v: 1, revision, fingerprint, savedAt: new Date().toISOString(), generation: 1, base: {id: 'base-seed', n: 1}, log: [], recent: []});
 }
 const ready = seed();
 window.claude = {use: async name => { await ready; if (name === 'db') return db; if (name === 'user') return {id: async () => UID}; return null; }};
})();
