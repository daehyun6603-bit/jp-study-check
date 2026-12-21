/* Private learning-record store on Claude's artifact database.
   Layout under data/users/<id>/ (private to the signed-in person):
     head            current revision, fingerprint, base snapshot ref, change log refs
     lock            lease document so only one tab/device writes at a time
     kanji           kanji-card progress {revision, progress | blob ref}
     imported        refs to tables kept from the old server (history etc.)
     store/blobs/*   immutable text chunks (<=180 KB UTF-8 each)
     store/events/*  attempt events grouped by Seoul day
     store/arch/*    conflict archives
   A save writes one small change-log blob, then switches the head. The head
   is the only mutable pointer, so a half-finished save never corrupts data. */
import {applyDelta} from '../study-sync-delta.js?v=3e0d41d342';
import {canonical, sha256} from '../study-sync-shared.js?v=8e13a3ae50';
import {cacheGet, cachePut, cacheDrop} from './cache.js?v=9a7c5e2b78';

const CHUNK_BYTES = 200_000;
const EVENT_BYTES = 40_000;
const COMPACT_AFTER = 40;   // with the device copy, a longer log costs little
const RECENT_REVISIONS = 60;
const enc = new TextEncoder();

export {sha256};
const fingerprintOf = snapshot => sha256(canonical(snapshot));
const seoulDay = ms => new Date(ms + 9 * 3600e3).toISOString().slice(0, 10);
const sleep = ms => new Promise(r => setTimeout(r, ms));

// Size each chunk by its JSON-escaped UTF-8 length, which is what the
// 256 KiB document limit measures.
function splitUtf8(text) {
 const parts = [];
 let start = 0, bytes = 0;
 for (let i = 0; i < text.length; i++) {
  const c = text.charCodeAt(i);
  const size = c === 34 || c === 92 ? 2 : c < 0x20 ? 6 : c < 0x80 ? 1 : c < 0x800 ? 2 : (c >= 0xd800 && c <= 0xdbff) ? 4 : 3;
  if (size === 4) i++;
  if (bytes + size > CHUNK_BYTES) { parts.push(text.slice(start, size === 4 ? i - 1 : i)); start = size === 4 ? i - 1 : i; bytes = 0; }
  bytes += size;
 }
 parts.push(text.slice(start));
 return parts;
}

// Connection health for the status light: every database answer counts.
export const health = {ok: null, at: 0, error: null, busy: 0};
const report = (ok, error = null) => {
 health.ok = ok; health.at = Date.now(); health.error = error;
 try { window.dispatchEvent(new CustomEvent('study-db-health')); } catch {}
};
export const noteHealth = report;

// Retry once on a transient platform answer, as the db contract asks.
async function call(fn) {
 health.busy++;
 try {
  let value;
  try { value = await fn(); }
  catch (e) {
   if (e?.code === 'unavailable' || e?.code === 'resource_exhausted') { await sleep(400 + Math.random() * 600); value = await fn(); }
   else throw e;
  }
  report(true);
  return value;
 } catch (e) {
  report(false, e?.message || String(e));
  throw e;
 } finally { health.busy--; }
}

// Big blobs are stored gzip-compressed (base64), about 6x smaller. Chunks
// written before this change have no "z" flag and are read as before.
const canZip = typeof CompressionStream === 'function' && typeof DecompressionStream === 'function';
async function zip(text) {
 const bytes = new Uint8Array(await new Response(new Blob([text]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer());
 let bin = '';
 for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
 return btoa(bin);
}
export async function unzip(b64) {
 const bin = atob(b64), bytes = new Uint8Array(bin.length);
 for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
 return new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).text();
}
const INLINE_ONE = 16_000, INLINE_ALL = 96_000;

export class CloudStore {
 constructor(db, uid) {
  this.db = db;
  this.uid = uid;
  this.base = 'data/users/' + uid;
  // Same holder across page navigations on this device, so a page that just
  // closed does not block the next one with its lock.
  let holder = null;
  try { holder = localStorage.getItem('study_cloud_holder_v1') || null; if (!holder) { holder = crypto.randomUUID(); localStorage.setItem('study_cloud_holder_v1', holder); } } catch {}
  this.tab = holder || crypto.randomUUID();
  this.state = null;         // {head, snapshot}
  this.events = new Map();   // event id -> event
  this.eventDocs = new Map();// doc id -> rows
  this.kanji = null;         // {revision, progress}
  this.remoteRevision = null;
  this.unsubscribe = null;
  this.verified = null;      // fingerprint of the snapshot last proven here
  this.kanjiBlob = null;     // blob ref of the stored kanji progress, if any
  this.eventsReady = null;   // promise of the first loadEvents()
 }
 cacheKey() { return 'record:' + this.uid; }
 remember() {
  const s = this.state;
  if (!s) return;
  cachePut(this.cacheKey(), {revision: s.head.revision, fingerprint: s.head.fingerprint, baseId: s.head.base.id, logIds: s.head.log.map(r => r.id), snapshot: s.snapshot});
 }
 headRef() { return this.db.doc(this.base + '/head'); }
 lockRef() { return this.db.doc(this.base + '/lock'); }
 kanjiRef() { return this.db.doc(this.base + '/kanji'); }
 importedRef() { return this.db.doc(this.base + '/imported'); }
 prefsRef() { return this.db.doc(this.base + '/prefs'); }
 // Voice and display settings (speed, voice, auto-play …). The browser's own
 // storage is often emptied on iPhone, so they are kept in the database too.
 async loadPrefs() {
  try { const d = await call(() => this.prefsRef().get()); this.prefs = d.exists ? (d.data().values || {}) : {}; }
  catch { this.prefs = {}; }
  return this.prefs;
 }
 savePref(key, value) {
  this.prefs = {...(this.prefs || {})};
  if (value === null) delete this.prefs[key]; else this.prefs[key] = String(value);
  clearTimeout(this.prefsTimer);
  this.prefsTimer = setTimeout(() => { call(() => this.prefsRef().set({values: this.prefs})).catch(() => {}); }, 600);
 }
 sub(name) { return this.db.doc(this.base + '/store').collection(name); }

 async putBlob(id, text) {
  let z = 0;
  if (canZip && text.length > 20_000) { try { text = await zip(text); z = 1; } catch { z = 0; } }
  const parts = splitUtf8(text);
  // A few chunks at a time instead of one by one (a full base is ~24).
  let next = 0;
  const worker = async () => { while (next < parts.length) { const i = next++; await call(() => this.sub('blobs').doc(id + '~' + i).set(z ? {s: parts[i], i, n: parts.length, z} : {s: parts[i], i, n: parts.length})); } };
  await Promise.all(Array.from({length: Math.min(6, parts.length)}, worker));
  return {id, n: parts.length};
 }
 async getBlob(ref) {
  if (typeof ref.t === 'string') return ref.t;   // small change log kept in the head
  const docs = await Promise.all(Array.from({length: ref.n}, (_, i) => call(() => this.sub('blobs').doc(ref.id + '~' + i).get())));
  if (docs.some(d => !d.exists)) throw Error('저장된 기록 조각이 없습니다: ' + ref.id);
  const text = docs.map(d => d.data().s).join('');
  return docs[0].data().z ? unzip(text) : text;
 }
 async dropBlob(ref) {
  if (typeof ref.t === 'string') return;
  for (let i = 0; i < ref.n; i++) { try { await this.sub('blobs').doc(ref.id + '~' + i).delete(); } catch {} }
 }

 // A lease taken a moment ago is still ours (15 s), so back-to-back saves
 // skip asking again. leaseRun counts unbroken holding: while it holds and
 // the live head shows no other writer, the head need not be read again.
 // Writes from this page also run one at a time, so a background compaction
 // can never interleave with a save.
 withLease(work) {
  const run = (this.leaseChain || Promise.resolve()).then(() => this.leased(work));
  this.leaseChain = run.catch(() => {});
  return run;
 }
 async leased(work) {
  if (this.leaseAt && Date.now() - this.leaseAt < 5000) return work();
  for (let tries = 0; tries < 45; tries++) {
   const t = Date.now();
   const lease = await call(() => this.lockRef().acquire({holder: this.tab, ttlMs: 15000}));
   if (lease.acquired) {
    if (!this.leaseAt || t - this.leaseAt >= 14000) this.leaseRun = (this.leaseRun || 0) + 1;
    this.leaseAt = t;
    return work();
   }
   await sleep(400);
  }
  throw Object.assign(Error('다른 기기에서 저장 중입니다. 잠시 후 다시 저장할게요.'), {status: 503});
 }

 watchHead() {
  if (this.unsubscribe) return;
  this.unsubscribe = this.headRef().onSnapshot(s => { report(true); if (s.exists && !s.metadata.hasPendingWrites) this.remoteRevision = s.data().revision; }, e => { this.unsubscribe = null; report(false, e?.message || '실시간 연결 끊김'); setTimeout(() => this.watchHead(), 5000); });
 }

 async exists() { return (await call(() => this.headRef().get())).exists; }

 // Rebuild the snapshot from its base and change log, then prove it.
 // A verified copy on this device is reused: same revision → no download;
 // same base with an older log → only the newer change logs are fetched.
 async load(prefetched) {
  const h = prefetched || await call(() => this.headRef().get());
  if (!h.exists) { this.state = null; return null; }
  const head = h.data();
  const logIds = head.log.map(r => r.id);
  const cached = await cacheGet(this.cacheKey());
  let snapshot = null, exact = false;
  try {
   if (cached?.snapshot && cached.revision === head.revision && cached.fingerprint === head.fingerprint) { snapshot = cached.snapshot; exact = true; }
   else if (cached?.snapshot && cached.baseId === head.base.id && Array.isArray(cached.logIds) && cached.logIds.length <= logIds.length && cached.logIds.every((id, i) => id === logIds[i])) {
    const texts = await Promise.all(head.log.slice(cached.logIds.length).map(ref => this.getBlob(ref)));
    snapshot = this.replay(cached.snapshot, texts);
   }
   // An exact copy was proven before it was stored; a replayed one is proven now.
   if (snapshot && !exact && await fingerprintOf(snapshot) !== head.fingerprint) snapshot = null;
  } catch { snapshot = null; }
  this.fromCache = snapshot ? (exact ? '그대로 사용' : '바뀐 부분만 받음') : '전체 받음';
  // An exact copy skips the proof at start-up; prove it soon after instead.
  if (snapshot && exact) setTimeout(async () => {
   try {
    if (this.state?.snapshot === snapshot && await fingerprintOf(snapshot) !== head.fingerprint) {
     cacheDrop(this.cacheKey());
     health.fatal = '이 기기의 기록 사본이 맞지 않아요. 다시 열어 주세요.';
     report(false, health.fatal);
    }
   } catch {}
  }, 8000);
  if (!snapshot) {
   if (cached) cacheDrop(this.cacheKey());
   // Base and every change log in parallel; applied in order below.
   const [baseText, ...logTexts] = await Promise.all([head.base, ...head.log].map(ref => this.getBlob(ref)));
   snapshot = this.replay(JSON.parse(baseText), logTexts);
   if (await fingerprintOf(snapshot) !== head.fingerprint) throw Error('저장된 학습 기록의 무결성을 확인하지 못했습니다.');
  }
  this.state = {head, snapshot};
  this.verified = head.fingerprint;
  this.remoteRevision = head.revision;
  this.freshRun = this.leaseRun;
  if (cached?.revision !== head.revision) this.remember();
  return this.state;
 }
 replay(snapshot, logTexts) {
  for (const text of logTexts) {
   const entry = JSON.parse(text);
   if (entry.kind === 'full') snapshot = entry.snapshot;
   else {
    const result = applyDelta(snapshot, entry.delta);
    if (result.conflicts.length) throw Error('변경 기록을 적용하지 못했습니다.');
    snapshot = result.snapshot;
   }
  }
  return snapshot;
 }
 // Attempt history is not needed to open the app; it loads in the
 // background and anything that reads or appends events waits for it.
 startEvents() {
  this.eventsReady ||= this.loadEvents().catch(e => { this.eventsReady = null; throw e; });
  return this.eventsReady;
 }
 async loadEvents() {
  const snap = await call(() => this.sub('events').limit(1000).get());
  this.events.clear(); this.eventDocs.clear();
  for (const d of snap.docs) { const rows = d.data().rows || []; this.eventDocs.set(d.id, rows); for (const e of rows) this.events.set(e.id, e); }
 }
 async loadKanji() {
  const k = await call(() => this.kanjiRef().get());
  if (!k.exists) { this.kanji = null; return; }
  const v = k.data();
  this.kanjiBlob = v.blob || null;
  this.kanji = {revision: v.revision, progress: v.blob ? await this.getBlob(v.blob) : v.progress};
 }
 async refreshIfStale() {
  if (this.state && this.remoteRevision && this.remoteRevision !== this.state.head.revision) await this.load();
 }
 // Inside the lease, always compare against the stored head.
 async ensureFresh() {
  // Our lease has not lapsed since we last knew the head, and the live head
  // agrees: nobody else can have written.
  if (this.state && this.leaseRun && this.freshRun === this.leaseRun && this.unsubscribe && this.remoteRevision === this.state.head.revision) return;
  const h = await call(() => this.headRef().get());
  if (!h.exists) { this.state = null; return; }
  if (!this.state || h.data().revision !== this.state.head.revision) await this.load(h);
  this.freshRun = this.leaseRun;
 }

 // The current record for the study app's first read, handed over directly
 // instead of as a 5 MB JSON response it would parse again.
 directRecord() {
  const s = this.state;
  if (!s) return null;
  return {revision: s.head.revision, fingerprint: s.head.fingerprint, savedAt: s.head.savedAt ?? null, storage: 'd1', generation: s.head.generation || 0, snapshot: {...s.snapshot}, backupReady: true};
 }

 knownFingerprint(revision) {
  const h = this.state?.head;
  if (!h) return null;
  if (h.revision === revision) return h.fingerprint;
  return h.recent?.find(r => r.r === revision)?.f ?? null;
 }

 // Called inside withLease after ensureFresh. candidate: {revision,fingerprint,savedAt,snapshot}
 async commit(candidate, delta) {
  const prev = this.state?.head;
  const generation = prev ? prev.generation + 1 : 1;
  let base, log;
  if (prev) {
   const entry = delta ? {kind: 'delta', delta} : {kind: 'full', snapshot: candidate.snapshot};
   const text = JSON.stringify(entry), id = 'log-' + candidate.revision + '-' + generation;
   const inline = prev.log.reduce((sum, r) => sum + (typeof r.t === 'string' ? r.t.length : 0), 0);
   base = prev.base;
   // A small change goes into the head itself: one write per save.
   log = [...prev.log, text.length <= INLINE_ONE && inline + text.length <= INLINE_ALL ? {id, t: text} : await this.putBlob(id, text)];
  } else {
   base = await this.putBlob('base-' + candidate.revision + '-' + generation, JSON.stringify(candidate.snapshot));
   log = [];
  }
  const head = {
   v: 1, revision: candidate.revision, fingerprint: candidate.fingerprint, savedAt: candidate.savedAt, generation, base, log,
   recent: [...(prev?.recent || []), ...(prev ? [{r: prev.revision, f: prev.fingerprint}] : [])].slice(-RECENT_REVISIONS),
  };
  await call(() => this.headRef().set(head));
  this.state = {head, snapshot: candidate.snapshot};
  this.verified = head.fingerprint;
  this.remoteRevision = head.revision;
  this.freshRun = this.leaseRun;
  this.remember();
  if (head.log.length >= COMPACT_AFTER) this.compact().catch(() => {});
  return {revision: head.revision, fingerprint: head.fingerprint, savedAt: head.savedAt, generation};
 }
 async compact(force = false) {
  await this.withLease(async () => {
   await this.ensureFresh();
   const {head, snapshot} = this.state;
   if (!head.log.length && !force) return;
   const base = await this.putBlob('base-' + head.revision + '-' + head.generation, JSON.stringify(snapshot));
   const next = {...head, base, log: []};
   await call(() => this.headRef().set(next));
   this.state = {head: next, snapshot};
   this.remember();
   for (const ref of [head.base, ...head.log]) if (ref.id !== base.id) await this.dropBlob(ref);
  });
 }

 // One append at a time: two at once could rewrite the same day document.
 appendEvents(events) {
  const run = (this.eventChain || Promise.resolve()).then(() => this.appendNow(events));
  this.eventChain = run.catch(() => {});
  return run;
 }
 async appendNow(events) {
  await this.startEvents();
  const fresh = events.filter(e => !this.events.has(e.id));
  if (fresh.length) {
   const byDay = new Map();
   for (const e of fresh) { const day = seoulDay(e.at); if (!byDay.has(day)) byDay.set(day, []); byDay.get(day).push(e); }
   for (const [day, rows] of byDay) {
    let k = 0;
    while (this.eventDocs.has(day + '-' + (k + 1))) k++;
    let id = day + '-' + k, next = [...(this.eventDocs.get(id) || [])];
    let size = enc.encode(JSON.stringify(next)).length;
    // Keep each day document small, since every save rewrites the last one.
    if (next.length && size > EVENT_BYTES) { k++; id = day + '-' + k; next = []; size = 2; }
    for (const e of rows) {
     const add = enc.encode(JSON.stringify(e)).length + 1;
     if (next.length && size + add > EVENT_BYTES) {
      await call(() => this.sub('events').doc(id).set({rows: next}));
      this.eventDocs.set(id, next);
      k++; id = day + '-' + k; next = []; size = 2;
     }
     next.push(e); size += add;
    }
    await call(() => this.sub('events').doc(id).set({rows: next}));
    this.eventDocs.set(id, next);
   }
   for (const e of fresh) this.events.set(e.id, e);
  }
  return events.map(e => e.id);
 }

 async saveKanji(revision, progress) {
  const body = enc.encode(JSON.stringify(progress)).length > CHUNK_BYTES
   ? {revision, blob: await this.putBlob('kanji-' + revision + '-' + Date.now(), progress)}
   : {revision, progress};
  // The previous blob ref is known from loadKanji(), which always runs
  // just before a save, so no extra read is needed here.
  const oldBlob = this.kanjiBlob;
  await call(() => this.kanjiRef().set(body));
  this.kanjiBlob = body.blob || null;
  if (oldBlob) this.dropBlob(oldBlob).catch(() => {});
  this.kanji = {revision, progress};
 }

 async archive(record, reason) {
  const blob = await this.putBlob('arch-' + record.revision, JSON.stringify(record.snapshot));
  await call(() => this.sub('arch').doc(record.revision).set({revision: record.revision, fingerprint: record.fingerprint, savedAt: record.savedAt, reason, blob}));
  return record.revision;
 }
 async archives() {
  const snap = await call(() => this.sub('arch').limit(200).get());
  return snap.docs.map(d => d.data());
 }
 async archiveCopy(id) {
  const d = await call(() => this.sub('arch').doc(id).get());
  if (!d.exists) return null;
  const v = d.data();
  return {revision: v.revision, fingerprint: v.fingerprint, savedAt: v.savedAt, snapshot: JSON.parse(await this.getBlob(v.blob))};
 }
}
