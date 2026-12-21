/* Start-up for the Claude-hosted study app: connect to the private store,
   import the old server's export once if the store is empty, then hand over
   to the unchanged study app bootstrap. */
import {CloudStore, sha256} from './store.js?v=0e9ead5e2f';
import {installApi} from './api.js?v=6dd37b7c5d';
import {installRuntime} from './runtime.js?v=7dbddd0bf8';
import {captureDocumentWrite} from './mount.js?v=6ba60248a9';
import {installStatus} from './status.js?v=1c3476fb8a';
import {installCompact} from './compact.js?v=0cb5ab7f5e';
import {installBackup} from './backup.js?v=918583d021';
import {readBackup, copyBackup} from './restore.js?v=b97a163257';
import {pruneArchives} from './prune.js?v=a378161a4f';
import {canonical, syncKey} from '../study-sync-shared.js?v=8e13a3ae50';

const sleep = ms => new Promise(r => setTimeout(r, ms));
const doc = globalThis.document;
const say = text => { const el = doc?.getElementById('studyDbBootMessage'); if (el) el.textContent = text; };

// Fetch the study screen and ask for its scripts and styles while the
// learning record loads, instead of only after it.
const NON_JS = /^(?!$|text\/javascript$|module$|application\/javascript$)/i;
function prefetchShell() {
 const url = doc?.getElementById('studyDbBootScript')?.dataset.shell;
 if (!url || window.__studyShellText) return;
 const text = fetch(url, {credentials: 'same-origin'}).then(r => { if (!r.ok) throw Error('학습 화면 응답 오류'); return r.text(); });
 window.__studyShellText = text;
 text.then(html => {
  const parsed = new DOMParser().parseFromString(html, 'text/html');
  const add = (href, as) => { const l = doc.createElement('link'); l.rel = 'preload'; l.as = as; l.href = href; doc.head.append(l); };
  for (const sc of parsed.querySelectorAll('script[src]')) if (!NON_JS.test((sc.getAttribute('type') || '').trim())) add(sc.getAttribute('src'), 'script');
  for (const l of parsed.querySelectorAll('link[rel=stylesheet][href]')) add(l.getAttribute('href'), 'style');
 }).catch(() => {});
}

export async function connect() {
 for (let i = 0; i < 100 && !window.claude?.use; i++) await sleep(100);
 if (!window.claude?.use) throw Error('Claude 앱 안에서 열어 주세요.');
 const [db, user] = await Promise.all([window.claude.use('db'), window.claude.use('user')]);
 const uid = await user?.id?.();
 if (!db || !uid) throw Error('Claude 계정으로 로그인한 상태에서 열어 주세요.');
 return new CloudStore(db, uid);
}

// ---- one-time import of /api/study-export ----
export async function verifyExport(e) {
 const fail = text => { throw Error(text); };
 if (e?.format !== 'jpt-study-d1-export-v1') fail('학습 기록 내보내기 파일이 아니에요.');
 const t = e.tables, head = t?.study_sync_head?.[0];
 if (!head || head.revision !== e.revision) fail('기록 헤드가 없어요.');
 for (const [name, rows] of Object.entries(t)) if (rows.length !== e.counts[name]) fail('행 수가 맞지 않아요: ' + name);
 const digests = new Map(e.verification.fragments.map(f => [f.storage_key + '#' + f.chunk_index, f]));
 const rows = [...t.study_storage_fragments].sort((a, b) => a.storage_key < b.storage_key ? -1 : a.storage_key > b.storage_key ? 1 : a.chunk_index - b.chunk_index);
 for (const r of rows) {
  const d = digests.get(r.storage_key + '#' + r.chunk_index);
  if (!d || d.length !== r.payload.length || d.sha256 !== await sha256(r.payload)) fail('기록 조각이 손상됐어요: ' + r.storage_key);
 }
 const snapshot = {};
 let key = null, parts = [], next = 0;
 const flush = () => { if (key !== null) snapshot[key] = JSON.parse(parts.join('')); };
 for (const r of rows) {
  if (r.storage_key !== key) { flush(); key = r.storage_key; parts = []; next = 0; }
  if (r.chunk_index !== next++) fail('기록 조각 순서가 맞지 않아요.');
  parts.push(r.payload);
 }
 flush();
 if (Object.entries(snapshot).some(([k, v]) => !syncKey(k) || typeof v !== 'string')) fail('기록 항목 형식이 맞지 않아요.');
 if (await sha256(canonical(snapshot)) !== head.fingerprint) fail('학습 기록 지문이 맞지 않아요.');
 const kanji = t.study_kanji_cards[0] || null;
 if (kanji && await sha256(kanji.progress) !== e.verification.kanjiProgress?.sha256) fail('한자 카드 기록이 손상됐어요.');
 return {head, snapshot, kanji};
}

export async function importExport(store, file, progress) {
 progress('파일 읽는 중');
 const e = JSON.parse(await file.text());
 progress('기록 검증 중');
 const {head, snapshot, kanji} = await verifyExport(e);
 await store.withLease(async () => {
  if (await store.exists()) throw Error('이미 기록이 들어 있어요. 다시 가져오지 않았어요.');
  progress('학습 상태 올리는 중');
  const base = await store.putBlob('base-' + head.revision + '-' + head.generation, JSON.stringify(snapshot));
  if (kanji) { progress('한자 카드 기록 올리는 중'); await store.saveKanji(kanji.revision, kanji.progress); }
  progress('학습 이력 올리는 중');
  await store.appendEvents(e.tables.study_attempt_events.map(r => ({id: r.event_id, key: r.storage_key, entry: r.entry_key, kind: r.kind, at: r.happened_at, quality: r.quality, direction: r.direction, responseMs: r.response_ms, hinted: r.hinted, listens: r.listens})));
  progress('이전 서버 기록 보관 중');
  const keep = {};
  for (const name of ['study_sync_history', 'study_learning_index', 'study_day_plans'])
   keep[name] = await store.putBlob('imported-' + name, JSON.stringify(e.tables[name].map(({owner, ...row}) => row)));
  await store.importedRef().set({...keep, sourceOwner: e.owner, sourceRevision: head.revision, exportedAt: e.exportedAt, importedAt: new Date().toISOString()});
  const recent = [...e.tables.study_sync_history].sort((a, b) => a.generation - b.generation).filter(r => r.revision !== head.revision).slice(-60).map(r => ({r: r.revision, f: r.fingerprint}));
  progress('마무리 중');
  await store.headRef().set({v: 1, revision: head.revision, fingerprint: head.fingerprint, savedAt: head.saved_at, generation: head.generation, base, log: [], recent});
 });
}

// ---- restore from an export file over an existing record ----
// The current record and kanji progress are kept in the archive first, so a
// restore can be undone. Then the file's record becomes the new base.
export async function readExport(file) {
 const e = JSON.parse(await file.text());
 const verified = await verifyExport(e);
 return {e, ...verified};
}
export async function restoreExport(store, {e, head, snapshot, kanji}, progress) {
 await store.withLease(async () => {
  progress('지금 기록 확인 중');
  await store.load();
  await store.loadKanji();
  await store.startEvents();
  const prev = store.state?.head, now = new Date().toISOString();
  let backup = null;
  if (prev) {
   progress('지금 기록을 보관함에 백업 중');
   backup = await store.archive({revision: crypto.randomUUID(), fingerprint: prev.fingerprint, savedAt: now, snapshot: store.state.snapshot}, 'before-restore');
  }
  const kanjiBackup = store.kanji ? await store.putBlob('kanji-before-restore-' + Date.now(), store.kanji.progress) : null;
  progress('파일 기록 올리는 중');
  const generation = (prev?.generation || 0) + 1;
  const base = await store.putBlob('base-' + head.revision + '-' + generation, JSON.stringify(snapshot));
  const next = {v: 1, revision: head.revision, fingerprint: head.fingerprint, savedAt: now, generation, base, log: [],
   recent: [...(prev?.recent || []), ...(prev ? [{r: prev.revision, f: prev.fingerprint}] : [])].slice(-60)};
  await store.headRef().set(next);
  store.state = {head: next, snapshot};
  store.verified = next.fingerprint;
  store.remoteRevision = next.revision;
  store.remember();
  if (prev) for (const ref of [prev.base, ...prev.log]) store.dropBlob(ref).catch(() => {});
  if (kanji) {
   progress('한자 카드 기록 올리는 중');
   await store.saveKanji(Math.max((store.kanji?.revision || 0) + 1, kanji.revision), kanji.progress);
  }
  progress('학습 이력 합치는 중');
  await store.appendEvents(e.tables.study_attempt_events.map(r => ({id: r.event_id, key: r.storage_key, entry: r.entry_key, kind: r.kind, at: r.happened_at, quality: r.quality, direction: r.direction, responseMs: r.response_ms, hinted: r.hinted, listens: r.listens})));
  progress('마무리 중');
  const keep = {};
  for (const name of ['study_sync_history', 'study_learning_index', 'study_day_plans'])
   keep[name] = await store.putBlob('imported-' + name + '-' + head.generation, JSON.stringify(e.tables[name].map(({owner, ...row}) => row)));
  const old = (await store.importedRef().get()).data() || {};
  await store.importedRef().set({...old, ...keep, sourceRevision: head.revision, exportedAt: e.exportedAt, restoredAt: now,
   restores: [...(old.restores || []), {at: now, from: head.revision, backup, kanjiBackup, replaced: prev?.revision || null}].slice(-20)});
 });
}

async function startEmpty(store) {
 await store.withLease(async () => {
  if (await store.exists()) return;
  const snapshot = {}, revision = crypto.randomUUID(), now = new Date().toISOString();
  const fingerprint = await sha256(canonical(snapshot));
  const base = await store.putBlob('base-' + revision + '-1', JSON.stringify(snapshot));
  await store.headRef().set({v: 1, revision, fingerprint, savedAt: now, generation: 1, base, log: [], recent: []});
 });
}

function askForImport(store) {
 return new Promise(resolve => {
  const box = doc.createElement('div');
  box.className = 'study-boot-import';
  box.innerHTML = '<p>저장소가 비어 있어요. 설정에서 받은 <b>전체 백업 파일</b>이나 옛 사이트의 기록 파일을 고르면 그 기록으로 시작해요.</p>'
   + '<label class="study-boot-btn">기록 파일 고르기<input type="file" accept="application/json,.json"></label>'
   + '<button type="button" class="study-boot-btn ghost imp-empty">빈 기록으로 시작</button>'
   + '<p class="study-boot-status imp-status" role="status"></p>';
  const action = doc.querySelector('#studyDbBoot .study-boot-card .study-boot-action');
  action.hidden = true;
  action.before(box);
  const input = box.querySelector('input'), status = box.querySelector('.imp-status');
  say('기록 가져오기');
  const empty = box.querySelector('.imp-empty');
  // Trial copy only: start this copy's own database with an empty record.
  empty.addEventListener('click', async () => {
   empty.disabled = true; input.disabled = true;
   status.textContent = '빈 기록을 만드는 중…';
   try {
    await startEmpty(store);
    box.remove(); action.hidden = false;
    resolve();
   } catch (err) {
    status.textContent = '빈 기록을 만들지 못했어요: ' + (err?.message || err);
    empty.disabled = false; input.disabled = false;
   }
  });
  input.addEventListener('change', async () => {
   const file = input.files?.[0];
   if (!file) return;
   input.disabled = true;
   try {
    const head = (await file.slice(0, 200).text());
    if (head.includes('iroha-claude-db-backup-v1')) {
     const data = await readBackup(file, text => { status.textContent = text + '…'; });
     await copyBackup(store, data, text => { status.textContent = text + '…'; });
    } else await importExport(store, file, text => { status.textContent = text + '…'; });
    status.textContent = '가져오기 완료. 학습 화면을 여는 중이에요.';
    box.remove(); action.hidden = false;
    resolve();
   } catch (err) {
    status.textContent = '가져오지 못했어요: ' + (err?.message || err);
    input.disabled = false; input.value = '';
   }
  });
 });
}

async function start() {
 doc.getElementById('studyDbBoot').dataset.state = 'cloud';
 try {
  prefetchShell();
  say('Claude 저장소 연결 중');
  const timing = window.__studyBootTiming = {};
  const store = await connect();
  timing.connected = performance.now();
  say('학습 기록 불러오는 중');
  const kanji = store.loadKanji();
  kanji.catch(() => {});
  const prefs = store.loadPrefs();
  if (!(await store.load())) {
   await askForImport(store);
   await store.load();
  }
  await kanji;
  window.__studyCloudPrefs = await prefs;
  window.__studyCloudSavePref = (key, value) => store.savePref(key, value);
  timing.loaded = performance.now();
  store.startEvents().catch(err => console.warn('Study history load failed', err));
  if (!store.state) throw Error('학습 기록을 불러오지 못했어요.');
  store.watchHead();
  window.__studyCloud = store;
  installRuntime();
  installApi(store);
  // Natural prepared voice on by default on a new device (a device setting).
  try { if (localStorage.getItem('jp_neural_voice_v1') === null) localStorage.setItem('jp_neural_voice_v1', 'on'); } catch {}
  captureDocumentWrite(err => { console.warn('Study screen mount failed', err); say('학습 화면을 열지 못했어요. 새로고침해 주세요.'); });
  window.addEventListener('load', () => {
   try { installCompact(); } catch (err) { console.warn('Compact layout failed', err); }
   try { installBackup(store); } catch (err) { console.warn('Backup panel failed', err); }
   try { installStatus(store, {read: readExport, restore: (data, progress) => restoreExport(store, data, progress)}); } catch (err) { console.warn('Status light failed', err); }
   const until = Date.now() + 20000;
   const wait = () => { const r = window.IROHA_BOOT_DIAGNOSTICS?.timing?.ready; if (r) timing.ready = r; else if (Date.now() < until) setTimeout(wait, 100); };
   wait();
   // A base saved before compression existed is large (~24 chunks): rewrite
   // it once, compressed, a little after the screen is up.
   setTimeout(() => { if ((store.state?.head?.base?.n || 0) >= 10) store.compact(true).catch(err => console.warn('Record compaction failed', err)); }, 15000);
   // Old full-record copies in the archive pile up with every conflict;
   // keep the newest few, a little after the screen is up.
   setTimeout(() => pruneArchives(store).catch(err => console.warn('Archive prune failed', err)), 25000);
  }, {once: true});
  await import('../study-db-bootstrap.js?v=71fa1dfb9f');
 } catch (err) {
  say(err?.message || '학습 기록을 불러오지 못했어요.');
  const retry = doc.getElementById('studyDbBootRetry');
  if (retry) { retry.hidden = false; retry.onclick = () => location.reload(); }
  console.warn('Study cloud start failed', err);
 }
}
if (doc?.getElementById('studyDbBoot')) start();
