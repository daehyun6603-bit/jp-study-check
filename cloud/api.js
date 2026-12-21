/* The old server API, answered inside the page. The study app keeps calling
   /api/study-sync and /api/study-kanji-cards exactly as before; this module
   answers with the same rules the old server used, against CloudStore. */
import {applyDelta, validateDelta} from '../study-sync-delta.js?v=3e0d41d342';
import {syncKey, canonical, sha256} from '../study-sync-shared.js?v=8e13a3ae50';
import {validateEvents} from '../srv/study-attempts.js?v=0165c9bad3';
import {learningEntries} from '../srv/study-db.js?v=5ba3c22246';
import {handleStudyKanjiCards} from '../srv/study-kanji-cards.js?v=562d5bc953';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const error = (msg, status = 400) => Object.assign(new Error(msg), {status});
const json = (data, status = 200) => new Response(JSON.stringify(data), {status, headers: {'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'private, no-store'}});
const EMPTY = {revision: null, fingerprint: null, savedAt: null};
const asMeta = r => ({revision: r?.revision ?? null, fingerprint: r?.fingerprint ?? null, savedAt: r?.savedAt ?? null, storage: 'd1', generation: r?.generation || 0});
const MAX_CHARS = 12 * 1024 * 1024;
// Same limits as the old server: jp_ keys only, string values, 500 keys and 12M characters at most.
function validateSnapshot(input) {
 if (!input || typeof input !== 'object' || Array.isArray(input)) throw error('저장 기록 형식이 올바르지 않습니다.');
 const items = Object.entries(input);
 if (items.length > 500) throw error('저장 항목 수가 너무 많습니다.');
 const clean = {};
 let chars = 0;
 for (const [key, value] of items) {
  if (!syncKey(key) || typeof value !== 'string' || value.length > 5 * 1024 * 1024) throw error('저장 항목 형식을 확인해 주세요.');
  chars += key.length + value.length;
  if (chars > MAX_CHARS) throw error('학습 기록 허용 용량을 초과했습니다.', 413);
  clean[key] = value;
 }
 return clean;
}
const current = store => store.state ? {...store.state.head, snapshot: store.state.snapshot} : null;

async function syncGet(store, url) {
 const q = url.searchParams;
 if (q.has('analysis')) return json({error: '학습 분석 기능이 종료되었습니다.'}, 410);
 if (q.has('archives')) {
  const list = (await store.archives()).map(a => ({revision: a.revision, fingerprint: a.fingerprint, savedAt: a.savedAt, reason: a.reason}));
  return json({archives: list.sort((a, b) => b.savedAt.localeCompare(a.savedAt)).slice(0, 50)});
 }
 if (q.get('copy') !== null) {
  const id = q.get('copy');
  if (!UUID.test(id)) throw error('보관 기록 번호를 확인해 주세요.');
  const r = await store.archiveCopy(id);
  return r ? json(r) : json({error: '보관 기록을 찾지 못했습니다.'}, 404);
 }
 await store.refreshIfStale();
 const record = current(store);
 if (q.has('meta')) return json({...asMeta(record), recordDelta: true});
 if (q.has('database')) {
  const learning = {};
  for (const key of ['jp_srs_v6', 'jp_skill_v1', 'jp_grammar_mastery_srs_v4', 'jp_kanji_reading_v1', 'jp_mastered_word_check_v1', 'jp_evening_errors_v1', 'jp_practice_question_history_v1'])
   for (const row of learningEntries(key, record?.snapshot?.[key])) learning[row[2]] = (learning[row[2]] || 0) + 1;
  return json({...asMeta(record), backupReady: true, storageKeys: Object.keys(record?.snapshot || {}).length, learning});
 }
 const since = q.get('since');
 if (since !== null && !UUID.test(since)) throw error('기록 버전 정보가 올바르지 않습니다.');
 if (since && record?.revision === since) return json({...asMeta(record), unchanged: true});
 return json({...asMeta(record), snapshot: record?.snapshot ?? null, backupReady: true});
}

async function syncPut(store, body) {
 if (body?.eventsOnly === true) return json({acknowledged: await store.appendEvents(validateEvents(body.events))});
 if (!body || typeof body !== 'object' || !UUID.test(body.mutationId) || (body.baseRevision !== null && !UUID.test(body.baseRevision))) throw error('기록 버전 정보가 올바르지 않습니다.');
 if (body.archiveOnly !== undefined && typeof body.archiveOnly !== 'boolean') throw error('보관 기록 요청이 올바르지 않습니다.');
 if (body.resolve !== undefined && typeof body.resolve !== 'boolean') throw error('기록 선택 정보가 올바르지 않습니다.');
 const events = body.events === undefined ? [] : validateEvents(body.events);
 // Attempt events do not depend on the record: write them alongside it.
 const eventsWrite = events.length ? store.appendEvents(events).catch(() => null) : null;
 const saved = async data => {
  const acknowledged = eventsWrite && await eventsWrite;
  return json(acknowledged ? {...data, acknowledged} : data);
 };

 if (body.delta !== undefined) {
  if (body.resolve || body.archiveOnly || !UUID.test(body.baseRevision) || !/^[a-f0-9]{64}$/.test(body.baseFingerprint) || !/^[a-f0-9]{64}$/.test(body.fingerprint) || !validateDelta(body.delta, syncKey)) throw error('변경 기록 형식을 확인해 주세요.');
  return store.withLease(async () => {
   await store.ensureFresh();
   const previous = current(store);
   if (!previous) throw error('기준 기록이 없습니다.', 409);
   const same = previous.revision === body.baseRevision;
   if ((same ? previous.fingerprint : store.knownFingerprint(body.baseRevision)) !== body.baseFingerprint) return json({...asMeta(previous), conflict: true, needsFull: true}, 409);
   const retry = previous.revision === body.mutationId;
   let local = null;
   if (!same) {
    if (body.snapshot === undefined) return json({...asMeta(previous), conflict: true, needsFull: true}, 409);
    local = validateSnapshot(body.snapshot);
    if (await sha256(canonical(local)) !== body.fingerprint) throw error('이 기기 기록의 무결성을 확인하지 못했습니다.');
   }
   const result = applyDelta(previous.snapshot, body.delta);
   const fingerprint = await sha256(canonical(result.snapshot));
   if (result.conflicts.length || same && fingerprint !== body.fingerprint) {
    if (!local) return json({...asMeta(previous), conflict: true, needsFull: true}, 409);
    const candidate = {revision: retry ? crypto.randomUUID() : body.mutationId, fingerprint: body.fingerprint, savedAt: new Date().toISOString(), snapshot: local};
    return json({...asMeta(previous), conflict: true, archiveId: await store.archive(candidate, 'conflict-device')}, 409);
   }
   const merged = !same && fingerprint !== body.fingerprint;
   if (fingerprint === previous.fingerprint) return saved({...asMeta(previous), alreadySaved: true, merged, ...(merged ? {snapshot: previous.snapshot} : {}), backupReady: true});
   if (retry) throw error('동일한 저장 번호에 다른 기록을 사용할 수 없습니다.', 409);
   const snapshot = validateSnapshot(result.snapshot);
   const candidate = {revision: body.mutationId, fingerprint, savedAt: new Date().toISOString(), snapshot};
   if (merged) await store.archive({revision: crypto.randomUUID(), fingerprint: body.fingerprint, savedAt: candidate.savedAt, snapshot: local}, 'merge-device');
   const committed = await store.commit(candidate, merged ? null : body.delta);
   return saved({...asMeta(committed), merged, ...(merged ? {snapshot} : {}), backupReady: true});
  });
 }

 const snapshot = validateSnapshot(body.snapshot), fingerprint = await sha256(canonical(snapshot));
 const candidate = {revision: body.mutationId, fingerprint, savedAt: new Date().toISOString(), snapshot};
 if (body.archiveOnly) return json({archiveId: await store.archive(candidate, 'conflict-device'), fingerprint, savedAt: candidate.savedAt});
 return store.withLease(async () => {
  await store.ensureFresh();
  const previous = current(store), remote = previous || EMPTY;
  if (remote.revision === candidate.revision) {
   if (remote.fingerprint === candidate.fingerprint) return saved({...asMeta(remote), alreadySaved: true, backupReady: true});
   throw error('동일한 저장 번호에 다른 기록을 사용할 수 없습니다.', 409);
  }
  if (remote.fingerprint === candidate.fingerprint) return saved({...asMeta(remote), alreadySaved: true, backupReady: true});
  if (remote.revision !== body.baseRevision) return json({...asMeta(remote), conflict: true, archiveId: await store.archive(candidate, 'conflict-device')}, 409);
  if (previous && body.resolve) await store.archive({revision: previous.revision, fingerprint: previous.fingerprint, savedAt: previous.savedAt, snapshot: previous.snapshot}, 'conflict-cloud');
  return saved({...asMeta(await store.commit(candidate, null)), backupReady: true});
 });
}

/* A tiny D1 stand-in for lib/study-kanji-cards.mjs: it recognises the few
   statements that module issues and answers them from CloudStore. */
function kanjiD1(store) {
 const lastWordTimes = () => {
  const map = new Map();
  for (const row of learningEntries('jp_srs_v6', store.state?.snapshot?.jp_srs_v6)) if (row[4] !== null) map.set(row[1], Math.max(map.get(row[1]) ?? 0, row[4]));
  for (const e of store.events.values()) if (e.kind === 'word') map.set(e.entry, Math.max(map.get(e.entry) ?? 0, e.at));
  return [...map].map(([entry_key, last_at]) => ({entry_key, last_at}));
 };
 const lastExamTimes = () => {
  const map = new Map();
  for (const e of store.events.values()) if (e.kind === 'exam') map.set(e.key, Math.max(map.get(e.key) ?? 0, e.at));
  return [...map].map(([storage_key, last_at]) => ({storage_key, last_at}));
 };
 const statement = (sql, args = []) => ({
  sql, args,
  bind: (...values) => statement(sql, values),
  async first() {
   if (sql.includes('SELECT revision, progress FROM study_kanji_cards')) return store.kanji ? {revision: store.kanji.revision, progress: store.kanji.progress} : null;
   if (sql.includes("json_extract(progress, '$.day') AS day")) {
    if (!store.kanji) return null;
    const p = JSON.parse(store.kanji.progress), today = args[1], limit = args[2];
    const queue = p.queue || [], completed = (p.completed || []).length;
    const wrong = p.day === today
     ? queue.filter(i => i.kind === 'retry').length + Math.min(Math.max(0, limit - completed), queue.filter(i => i.kind === 'review').length)
     : Math.min(limit, Object.values(p.history || {}).filter(h => h.status === 'review' && h.due <= today).length);
    return {day: p.day, completed, queued: queue.length, wrong};
   }
   throw Error('Unsupported kanji query');
  },
  async all() {
   if (sql.includes('FROM study_learning_index') || sql.includes("kind='exam'")) await store.startEvents();
   if (sql.includes('FROM study_learning_index')) return {success: true, results: lastWordTimes()};
   if (sql.includes("kind='exam'")) return {success: true, results: lastExamTimes()};
   throw Error('Unsupported kanji query');
  },
  async run() {
   const [, a2, a3] = args;
   if (sql.startsWith('INSERT OR IGNORE INTO study_kanji_cards')) {
    if (store.kanji) return {success: true, meta: {changes: 0}};
    await store.saveKanji(1, a2);
    return {success: true, meta: {changes: 1}};
   }
   if (sql.startsWith('UPDATE study_kanji_cards')) {
    if (!store.kanji || store.kanji.revision !== a3) return {success: true, meta: {changes: 0}};
    await store.saveKanji(a3 + 1, a2);
    return {success: true, meta: {changes: 1}};
   }
   throw Error('Unsupported kanji write');
  },
 });
 return {prepare: sql => statement(sql), batch: list => Promise.all(list.map(s => s.all()))};
}

let catalog = null;
async function kanjiCards(store, request) {
 catalog ||= fetch(new URL('../srv/kanji-card-catalog.json', import.meta.url)).then(r => r.json());
 const cards = (await catalog).cards;
 if (request.method === 'POST') {
  return store.withLease(async () => {
   await store.loadKanji();
   return handleStudyKanjiCards(request, kanjiD1(store), store.uid, cards);
  });
 }
 if (new URL(request.url).searchParams.get('view') !== 'home') {
  // A full read may roll the day over, which writes; keep it single-writer.
  return store.withLease(async () => { await store.loadKanji(); return handleStudyKanjiCards(request, kanjiD1(store), store.uid, cards); });
 }
 await store.loadKanji();
 return handleStudyKanjiCards(request, kanjiD1(store), store.uid, cards);
}

export function installApi(store) {
 const original = window.fetch.bind(window);
 const routes = {
  '/api/study-sync': async request => request.method === 'GET' ? syncGet(store, new URL(request.url)) : request.method === 'PUT' ? syncPut(store, await request.json()) : json({error: '지원하지 않는 요청입니다.'}, 405),
  '/api/study-kanji-cards': request => kanjiCards(store, request),
 };
 window.fetch = async function (input, init) {
  let url;
  try { url = new URL(typeof input === 'string' || input instanceof URL ? String(input) : input.url, location.href); } catch { return original(input, init); }
  const route = Object.keys(routes).find(p => url.pathname.endsWith(p));
  if (!route || url.origin !== location.origin) return original(input, init);
  const request = new Request(url, {method: init?.method || (input instanceof Request ? input.method : 'GET'), headers: init?.headers, body: init?.body});
  const log = window.__studyApiLog ||= [], started = Date.now();
  const note = status => { log.push(request.method + ' ' + url.pathname.split('/').pop() + url.search + ' ' + status + ' ' + (Date.now() - started) + 'ms'); if (log.length > 40) log.shift(); };
  try { const r = await routes[route](request); note(r.status); return r; }
  catch (e) { console.warn('Study cloud request failed', e); note('ERR ' + (e?.message || e)); return json({error: e?.status ? e.message : '저장소 연결을 확인해 주세요. 이 기기의 기록은 유지됩니다.'}, e?.status || 503); }
 };
}
