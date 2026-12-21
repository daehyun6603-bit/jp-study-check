// Review engine: one owner for every "when does this come back" rule.
// Spec: spec/B-review-plan.md §0.3, §2, §3, §6, §7, §8. Storage keys and record shapes are the
// old app's, unchanged, so the same records keep working.
//
// Parts:
//   ladder   the shared review ladder 1 → 3 → 7 → 14 → 30 → 60 → 90 days
//   words    jp_srs_v6 (words, sentences, conjugations): grading, due rows, mastered
//   exam     listening and reading questions (qSrs in jp_exam_book_*)        → engines/exam-review.js
//   wrong    evening wrong review (jp_evening_errors_v1)                       → engines/exam-review.js
(() => {
  "use strict";
  const Iroha = (window.Iroha = window.Iroha || {});
  const { time, store } = Iroha;
  const DAY = time.DAY_MS;

  // ---------------------------------------------------------------- ladder (spec B §2)
  const LADDER = Object.freeze([1, 3, 7, 14, 30, 60]);
  const GRADUATE = 90;
  function nextStep(interval) {
    const i = Math.max(0, +interval || 0);
    return LADDER.find((s) => s > i) || GRADUATE;
  }
  function stepDown(interval) {
    const i = Math.max(0, +interval || 0);
    let d = 1;
    for (const s of LADDER) if (s < i) d = s;
    return d;
  }
  /** Next interval for a graded answer. q≥3 good, q==2 "알겠음" keeps the gap, below is a miss. */
  function schedule(prev, quality, { minMiss = 1 } = {}) {
    const q = Number(quality) || 1;
    const i = Math.max(0, +prev.interval || 0);
    const reps = Math.max(0, +prev.reps || 0);
    if (q >= 3) return { days: reps === 0 && i === 0 ? 1 : nextStep(i), reps: reps + 1, miss: false };
    if (q === 2) return { days: i > 0 ? i : 1, reps, miss: false };
    const lq = +prev.lastQuality || 0;
    const again = lq > 0 && lq < 2;
    return { days: Math.max(minMiss, again || i <= 1 ? 1 : stepDown(i)), reps: 0, miss: true };
  }
  /** Due from Seoul midnight of the answer day plus `days`. */
  const dueAt = (now, days) => time.seoulMidnight(now) + days * DAY;
  const label = (days) => (days >= GRADUATE ? "90일 뒤 · 장기 점검" : days <= 1 ? "내일" : `${days}일 뒤`);
  const ladder = Object.freeze({ LADDER, GRADUATE, nextStep, stepDown, schedule, dueAt, label });

  // ---------------------------------------------------------------- words (spec B §3)
  const SRS_KEY = "jp_srs_v6";
  let data = null;

  function load() {
    const raw = store.getJSON(SRS_KEY, {});
    data = raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {};
    return data;
  }
  const words = () => data || load();
  const persist = () => store.setJSON(SRS_KEY, words());

  const isMastered = (r) => !!r && +r.interval >= 30 && (+r.successStreak >= 2 || +r.reps >= 4);

  /** The grading plan for one answer (old ladder _planItem). Does not save. */
  function planItem(key, quality, now) {
    const q = Math.min(5, Math.max(1, Number(quality) || 1));
    const prev = words()[key] || { ef: 2.5, interval: 0, reps: 0, lapses: 0, successStreak: 0, lastStudied: null };
    const prevInterval = Math.max(0, +prev.interval || 0);
    const reps = Math.max(0, +prev.reps || 0);
    if (q >= 3 && +prev.nextReviewDate > now && reps > 0)
      return { item: { ...prev, lastPracticeAt: now }, prevInterval, delayMs: prev.nextReviewDate - now, earlyReview: true };
    const next = schedule(prev, q);
    const item = { lastPracticeAt: 0, ...prev };
    item.lastReviewAt = now;
    item.lastQuality = q;
    item.lastStudied = new Date(now).toDateString();
    item.ef = Math.min(3.2, Math.max(1.3, +item.ef || 2.5));
    item.lapses = Math.max(0, +item.lapses || 0) + (next.miss ? 1 : 0);
    item.successStreak = q >= 3 ? Math.max(0, +item.successStreak || 0) + 1 : 0;
    if (next.miss) item.ef = Math.max(1.3, item.ef - 0.2);
    item.reps = next.reps;
    item.interval = item.ladderStep = next.days;
    item.nextReviewDate = dueAt(now, next.days);
    return { item, prevInterval, delayMs: item.nextReviewDate - now };
  }

  let lastGrade = { key: "", at: 0, result: false };
  let recallResponseMs = 0;

  /**
   * Grade a word/sentence/conjugation answer. Returns true when the item just became mastered.
   * The same key graded again within 700 ms returns the previous result (double tap guard).
   */
  function grade(key, quality, sentenceIndex, now = Date.now()) {
    if (lastGrade.key === key && now - lastGrade.at < 700) return lastGrade.result;
    const all = words();
    const wasMastered = isMastered(all[key]);
    const plan = planItem(key, quality, now);
    const item = plan.item;
    if (sentenceIndex === 0 || sentenceIndex === 1) {
      item.sentenceReviewIndex = sentenceIndex;
      item.sentenceReviewFollowup = sentenceIndex === 0 && quality >= 3;
    }
    all[key] = item;
    persist();
    const result = !wasMastered && isMastered(item);
    lastGrade = { key, at: now, result };
    return result;
  }

  function recordResponseTime(key, ms) {
    const record = words()[key];
    if (!record || !(ms > 0)) return;
    record.lastResponseMs = ms;
    record.responseSamples = Math.min(99, (+record.responseSamples || 0) + 1);
    record.avgResponseMs = record.avgResponseMs ? Math.round(0.8 * record.avgResponseMs + 0.2 * ms) : ms;
    persist();
  }

  /** Due review words, scored for order (old _rbDueWordRows). */
  function dueRows(now = Date.now()) {
    const { content } = Iroha;
    const all = words();
    const rows = [];
    const seen = new Set();
    for (const w of content.combinedWords()) {
      if (!content.isReviewWord(w)) continue;
      const key = content.itemKey(w);
      if (!key || seen.has(key)) continue;
      seen.add(key);
      const r = all[key];
      if (!r) continue;
      const next = +r.nextReviewDate || 0;
      if (next > now) continue;
      const last = +r.lastReviewAt || Date.parse(r.lastStudied) || 0;
      const daysOver = Math.max(0, (now - next) / DAY);
      const recent = (+r.reps || 0) <= 2 && last > 0 && now - last <= 7 * DAY;
      const missed = +r.lastQuality > 0 && +r.lastQuality < 3;
      rows.push({ key, word: w, next, last, recent, missed, score: 4 * daysOver + (recent ? 6 : 0) + (missed ? 8 : 0) });
    }
    return rows;
  }

  /** Review words whose due time is before today's midnight (roadmap auto plan, §9.3). */
  function overdueWordCount(now = Date.now()) {
    const { content } = Iroha;
    const start = time.roadmapDayStart(now);
    const all = words();
    const seen = new Set();
    let n = 0;
    for (const w of content.combinedWords()) {
      if (!content.isReviewWord(w)) continue;
      const key = content.itemKey(w);
      if (!key || seen.has(key)) continue;
      seen.add(key);
      const t = +all[key]?.nextReviewDate;
      if (t > 0 && t < start) n++;
    }
    return n;
  }

  const wordApi = Object.freeze({
    KEY: SRS_KEY,
    data: words,
    reload: load,
    save: persist,
    isMastered,
    planItem,
    grade,
    recordResponseTime,
    dueRows,
    overdueCount: overdueWordCount,
    setRecallResponseMs: (ms) => (recallResponseMs = +ms || 0),
  });

  Iroha.review = Object.assign(Iroha.review || {}, { ladder, words: wordApi });
})();
