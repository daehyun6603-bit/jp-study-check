import {databaseSession} from './study-db.js?v=5ba3c22246';
import {sha256} from '../study-sync-shared.js?v=8e13a3ae50';

const DAY = 86_400_000;
const SEOUL_OFFSET = 9 * 3_600_000;
const DAILY_LIMIT = 20;
const NEW_SHARE = 5; // new cards kept free in each day's 20
const isWrong = item => item.kind === 'review' || item.kind === 'retry';
// 2026-12-13: the app-wide review ladder. streak k waits GAP[k-1] days:
// 1, 3, 7, 14, 30, 60, then a check every 90 days. A miss steps down one
// rung; a second miss in a row (or a miss at the first rung) means tomorrow.
// Same values as Iroha.review.ladder (app/engines/review.js). This module loads
// before the app scripts, so it keeps its own copy; change both together.
const GAP = [1, 3, 7, 14, 30, 60];
const RESURFACE = 90;
// Cards marked known by the old one-answer rule come back once for a check.
const dueDay = record => record.status === 'known' ? 0 : record.due ?? 0;
const isDue = (record, today) => (record.status === 'review' || record.status === 'graduated' || record.status === 'known') && dueDay(record) <= today;
const isMiss = record => record?.status === 'review' && !record.streak;
export const studyCardDay = (now = Date.now()) => Math.floor((now + SEOUL_OFFSET) / DAY);
const publicJson = (body, status = 200) => Response.json(body, {status, headers:{'Cache-Control':'private, no-store'}});

function plan(cards, state, quantity, today, studied) {
 const finished = new Set([...state.completed,...state.queue].map(item => item.id));
 const due = [], fresh = [];
 for (const card of cards) {
  if (finished.has(card.id)) continue;
  const previous = state.history[card.id];
  if (!previous) fresh.push(card);
  else if (isDue(previous, today)) due.push(card);
 }
 due.sort((a, b) => dueDay(state.history[a.id]) - dueDay(state.history[b.id]) || a.order - b.order);
 const priority = new Map(fresh.map(card => [card.id, {
  word: Math.max(0, ...card.studyIds.map(id => studied.words.get(id) ?? 0)),
  source: Math.max(0, ...card.sources.map(source => studied.sources.get(source.key) ?? 0)),
 }]));
 fresh.sort((a, b) => {
  const left = priority.get(a.id), right = priority.get(b.id);
  return right.word - left.word || right.source - left.source ||
   b.added.localeCompare(a.added) || a.order - b.order;
 });
 const dueRows = due.map(({id}) => ({id,kind:isMiss(state.history[id]) ? 'review' : 'spaced'}));
 const newRows = fresh.map(({id}) => ({id,kind:'new'}));
 // 2026-12-16: up to NEW_SHARE of the day's cards are new ones, so reviews alone never fill the day.
 const newSoFar = [...state.completed, ...state.queue].filter(item => item.kind === 'new').length;
 const reserved = Math.min(newRows.length, Math.max(0, NEW_SHARE - newSoFar), quantity);
 const reviews = dueRows.slice(0, quantity - reserved);
 return [...reviews, ...newRows.slice(0, quantity - reviews.length)];
}

async function studiedLessons(db, owner, cards) {
 const [wordRows, examRows] = await db.batch([
  db.prepare(`SELECT entry_key, MAX(at) AS last_at FROM (
   SELECT entry_key, last_at AS at FROM study_learning_index WHERE owner=?1 AND storage_key='jp_srs_v6' AND last_at IS NOT NULL
   UNION ALL
   SELECT entry_key, happened_at FROM study_attempt_events WHERE owner=?1 AND kind='word'
  ) GROUP BY entry_key`).bind(owner),
  db.prepare("SELECT storage_key, MAX(happened_at) AS last_at FROM study_attempt_events WHERE owner=?1 AND kind='exam' GROUP BY storage_key").bind(owner),
 ]);
 const words = new Map();
 for (const row of wordRows.results) {
  const id = row.entry_key.match(/^sid:([^:]+):meaning$/)?.[1];
  if (id) words.set(id, row.last_at);
 }
 const sources = new Map(examRows.results.map(row => [row.storage_key, row.last_at]));
 for (const card of cards) {
  for (const id of card.studyIds) {
   const chapter = id.match(/^st-c(\d+)-w\d+$/)?.[1];
   if (!chapter || !words.has(id)) continue;
   const key = 'chapter:' + Number(chapter);
   sources.set(key, Math.max(sources.get(key) ?? 0, words.get(id)));
  }
 }
 return {words, sources};
}

async function read(db, owner) {
 const row = await db.prepare('SELECT revision, progress FROM study_kanji_cards WHERE owner=?1').bind(owner).first();
 return row ? {revision:row.revision, state:JSON.parse(row.progress)} : {revision:0, state:null};
}

async function homeSummary(db, owner, today, now) {
 const row = await db.prepare(`SELECT
  json_extract(progress, '$.day') AS day,
  json_array_length(progress, '$.completed') AS completed,
  json_array_length(progress, '$.queue') AS queued,
  CASE WHEN json_extract(progress, '$.day') = ?2 THEN
   (SELECT COUNT(*) FROM json_each(progress, '$.queue') WHERE json_extract(value, '$.kind') = 'retry')
   + MIN(MAX(0, ?3 - json_array_length(progress, '$.completed')),
    (SELECT COUNT(*) FROM json_each(progress, '$.queue') WHERE json_extract(value, '$.kind') = 'review'))
  ELSE
   MIN(?3, (SELECT COUNT(*) FROM json_each(progress, '$.history')
    WHERE json_extract(value, '$.status') = 'review' AND COALESCE(json_extract(value, '$.streak'), 0) = 0 AND json_extract(value, '$.due') <= ?2))
  END AS wrong
  FROM study_kanji_cards WHERE owner=?1`).bind(owner,today,DAILY_LIMIT).first();
 const current = row?.day === today;
 return {
  goal:DAILY_LIMIT,
  completed:current ? Math.min(DAILY_LIMIT,row.completed) : 0,
  exhausted:current && row.queued === 0 && row.completed < DAILY_LIMIT,
  wrongCount:row?.wrong ?? 0,
  resetAfterMs:(today + 1) * DAY - SEOUL_OFFSET - now,
 };
}

// This read does not allocate or change the day's card queue.
function sentenceReviews(state, cards, today) {
 return cards.flatMap(card => {
  const record = state?.history?.[card.id];
  // Existing untouched mistakes have a due date exactly one day after the miss.
  const missDay = record?.missDay ?? (record?.status === 'review' && record.streak === 0 ? record.due - 1 : null);
  if (!Number.isSafeInteger(missDay) || missDay < 1 || missDay > today || !card.example) return [];
  return [{id:card.id, at:missDay * DAY - SEOUL_OFFSET, example:card.example, ...(record.reason ? {reason:record.reason} : {})}];
 });
}

async function commit(db, owner, revision, state) {
 const progress = JSON.stringify(state);
 const result = revision === 0
  ? await db.prepare('INSERT OR IGNORE INTO study_kanji_cards(owner,revision,progress) VALUES (?1,1,?2)').bind(owner,progress).run()
  : await db.prepare('UPDATE study_kanji_cards SET revision=revision+1, progress=?2 WHERE owner=?1 AND revision=?3').bind(owner,progress,revision).run();
 if (!result.success) throw Error('Card progress commit failed');
 return result.meta.changes === 1;
}

function moreWords(state, cards) {
 const finished = new Set(state.completed.map(item => item.id));
 return cards.some(({id}) => {
  if (finished.has(id)) return false;
  const word = state.history[id];
  return !word || isDue(word, state.day);
 });
}

function dailyQueue(state, available) {
 let open = DAILY_LIMIT - state.completed.length;
 return state.queue.filter(item => {
  if (!available.has(item.id)) return false;
  if (item.kind === 'retry') return true;
  if (open <= 0) return false;
  open--;
  return true;
 });
}

async function current(db, owner, today, cards, available) {
 for (let attempt = 0; attempt < 3; attempt++) {
  const {revision, state} = await read(db, owner);
  let next;
  if (state?.day >= today) {
   const needsRefill = !state.queue.length && state.completed.length < DAILY_LIMIT && moreWords(state,cards);
   if (state.limit === DAILY_LIMIT && !needsRefill && state.queue.every(item => available.has(item.id))) return {revision, state};
   next = {...state, limit:DAILY_LIMIT, queue:dailyQueue(state,available)};
  } else {
   next = {day:today, limit:DAILY_LIMIT, completed:[], queue:[], history:state?.history ?? {}, mutation:null};
  }
  const ungraded = next.queue.filter(item => item.kind !== 'retry').length;
  const slots = DAILY_LIMIT - next.completed.length - ungraded;
  if (slots > 0) next.queue.push(...plan(cards,next,slots,next.day,await studiedLessons(db,owner,cards)));
  if (await commit(db, owner, revision, next)) return {revision:revision + 1, state:next};
 }
 throw Error('Card progress changed during day rollover');
}

function summary({revision, state}, available) {
 const completed = state.completed.slice(0,DAILY_LIMIT);
 const assigned = [...completed,...state.queue];
 const wrong = state.queue.filter(isWrong);
 const scheduled = new Set(wrong.map(item => item.id));
 const waiting = Object.entries(state.history)
  .filter(([id,record]) => isMiss(record) && available.has(id) && !scheduled.has(id))
  .sort(([,left],[,right]) => left.due - right.due || (right.missDay ?? 0) - (left.missDay ?? 0));
 const waitingIds = waiting.map(([id]) => id);
 const nextWrongDay = waiting.length ? Math.max(state.day + 1, waiting[0][1].due) : null;
 return {
  revision, day:state.day, limit:DAILY_LIMIT, completed:completed.length,
  newCount:assigned.filter(item => item.kind === 'new').length,
  reviewCount:assigned.filter(item => item.kind === 'review' || item.kind === 'spaced').length,
  repeats:state.queue.filter(item => item.kind === 'retry').length,
  next:state.queue[0] ?? null, wrongNext:wrong[0] ?? null, wrongCount:wrong.length,
  wrongWaiting:waitingIds.length, waitingIds, nextWrongDay,
  records:Object.fromEntries(Object.entries(state.history).map(([id, entry]) => [id,entry.status])),
  reasons:Object.fromEntries(Object.entries(state.history).filter(([, entry]) => isMiss(entry) && entry.reason).map(([id, entry]) => [id,entry.reason])),
 };
}

const REASONS = new Set(['voicing', 'long', 'sokuon', 'yoon', 'word', 'other', 'unknown']);
function grade(state, correct, index, reason) {
 const [item] = state.queue.splice(index,1);
 const {id,kind} = item;
 if (kind === 'retry') return;
 state.completed.push(item);
 const previous = state.history[id] ?? {};
 const rung = previous.status === 'known' || !state.history[id] ? 0 : previous.status === 'graduated' ? GAP.length + 1 : previous.streak ?? 0;
 if (!correct) {
  const down = rung <= 1 ? 0 : rung - 1;
  state.history[id] = {status:'review', streak:down, due:state.day + (down ? GAP[down - 1] : 1), missDay:state.day, ...(REASONS.has(reason) ? {reason} : {})};
  state.queue.splice(Math.min(4, state.queue.length), 0, {id,kind:'retry'});
  return;
 }
 const missDay = previous.missDay ?? (previous.status === 'review' && previous.streak === 0 ? previous.due - 1 : null);
 const streak = Math.min(GAP.length + 1, rung + 1);
 state.history[id] = streak > GAP.length
  ? {status:'graduated', streak:GAP.length + 1, due:state.day + RESURFACE, ...(missDay === null ? {} : {missDay})}
  : {status:'review', streak, due:state.day + GAP[streak - 1], ...(missDay === null ? {} : {missDay})};
}

function valid(action) {
 return /^[0-9a-f-]{36}$/.test(action?.mutation ?? '') && Number.isSafeInteger(action?.day) &&
  Number.isSafeInteger(action?.revision) && (action?.type === 'extend' ||
   action?.type === 'grade' && (action.view === undefined || action.view === 'wrong') && typeof action.correct === 'boolean' && /^[0-9a-f]{24}$/.test(action.id) &&
   (action.reason === undefined || REASONS.has(action.reason)));
}

export async function handleStudyKanjiCards(request, binding, userId, cards, now = Date.now()) {
 if (!userId) return publicJson({error:'sign_in'},401);
 if (!binding) return publicJson({error:'unavailable'},503);
 let action;
 if (request.method === 'POST') {
  const origin = request.headers.get('Origin'), site = request.headers.get('Sec-Fetch-Site');
  if (origin && origin !== new URL(request.url).origin || site && !['same-origin','none'].includes(site))
   return publicJson({error:'forbidden_origin'},403);
  if (!request.headers.get('Content-Type')?.startsWith('application/json')) return publicJson({error:'bad_request'},400);
  const body = await request.text();
  if (body.length > 1024) return publicJson({error:'bad_request'},400);
  try { action = JSON.parse(body); } catch { return publicJson({error:'bad_request'},400); }
  if (!valid(action)) return publicJson({error:'bad_request'},400);
 }
 const db = databaseSession(binding);
 const owner = await sha256(userId);
 const today = studyCardDay(now);
 if (request.method === 'GET') {
  const params = new URL(request.url).searchParams;
  if (params.get('view') === 'home') {
   const home = await homeSummary(db, owner, today, now);
   if (params.get('sentenceReview') === '1') {
    const {state} = await read(db, owner);
    home.sentenceReviews = sentenceReviews(state, cards, today);
   }
   return publicJson(home);
  }
 }
 const available = new Set(cards.map(card => card.id));
 const entry = await current(db, owner, today, cards, available);
 const respond = (value,status) => publicJson(summary(value,available),status);
 const {state, revision} = entry;
 if (!action) return respond(entry);
 // Older open tabs can refresh their state after tapping the retired control.
 if (action.type === 'extend') return respond(entry,409);
 if (action.mutation === state.mutation) return respond(entry);
 if (action.day !== state.day || action.revision !== revision)
  return respond(entry,409);
 const index = action.view === 'wrong' ? state.queue.findIndex(isWrong) : 0;
 if (action.id !== state.queue[index]?.id) return respond(entry,409);
 grade(state,action.correct,index,action.reason);
 state.mutation = action.mutation;
 if (!await commit(db,owner,revision,state))
  return respond(await read(db,owner),409);
 return respond({revision:revision+1,state});
}
