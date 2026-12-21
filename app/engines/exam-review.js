// Exam review engine: listening and reading questions, and the evening wrong review.
// Spec: spec/B-review-plan.md §6 and §7. Old sources: v46 exam (reviewInventory, allDueQuestions,
// nextExamSchedule, scheduleQuestion, markReadingPracticeUnsure), daily-20-policy (ledger, caps,
// fixed and extra plans, summary, 오늘 수업), review ladder extend, evening-errors availability.
// Storage keys and record shapes are unchanged:
//   jp_exam_book_*            one record book per unit {version:4, progress, qSrs, wrong, dailyLearning, dailyReview}
//   jp_fixed_exam_plan_v1     today's fixed review list per section
//   jp_extra_exam_plan_v1     today's frozen "더 풀기" list per section
//   jp_evening_errors_v1      wrong review ① records
//   jp_today_wrong_practice_v1  today's wrong practice (only its prev.misses is read here)
(() => {
  "use strict";
  const Iroha = (window.Iroha = window.Iroha || {});
  const { time, store, content, review, planPolicy } = Iroha;
  const DAY = time.DAY_MS;
  const day = (t) => time.seoulDay(t ?? Date.now());
  const uniq = (values) => [...new Set(values)];
  const isObject = (v) => !!v && typeof v === "object" && !Array.isArray(v);

  // ------------------------------------------------------------------ limits (d20)
  const LIMITS = Object.freeze({
    grammar: 20,
    newExam: 10,
    listeningReview: 40, // room for 30 a day (large backlog) plus "10 more"
    reading: 40,
    allReview: 70,
    drill: 15,
  });
  const sectionLimit = (section) => (section === "reading" ? LIMITS.reading : LIMITS.listeningReview);
  const SECTIONS = Object.freeze(["listening", "reading"]);

  // Hooks other modules set (kept as hooks so this file has no load-order cycle).
  const hooks = {
    listeningCap: () => planPolicy.LIMITS.listening, // plan.js sets the roadmap's 10, 20 or 30
    persist: () => !window.IROHA_HOME_BOOT_PENDING, // no plan writes while home is still booting
    onMiss: null, // (unitKey, id, options) → wrong descriptor, set by the question screens
  };

  // ------------------------------------------------------------------ record books
  function normalizeBook(raw, questionCount) {
    const e = isObject(raw) ? raw : {};
    const p = isObject(e.progress) ? e.progress : {};
    return {
      ...e,
      version: 4,
      progress: {
        order: Array.isArray(p.order) ? p.order.map(Number) : null,
        index: Math.max(0, Math.min(questionCount, Number(p.index) || 0)),
        attempted: Array.isArray(p.attempted)
          ? p.attempted.filter((x) => Number.isFinite(Number(x))).map(Number).slice(0, questionCount)
          : [],
      },
      qSrs: isObject(e.qSrs) ? e.qSrs : {},
      wrong: isObject(e.wrong) ? e.wrong : {},
      dailyLearning: e.dailyLearning || null,
      dailyReview: isObject(e.dailyReview)
        ? { date: String(e.dailyReview.date || ""), done: Math.max(0, Number(e.dailyReview.done) || 0) }
        : { date: "", done: 0 },
    };
  }
  const unitList = () => content.units;
  const unitOf = (key) => content.unit(key);
  const sectionKey = (unit) => unit?.sectionKey || "listening";
  const isDrill = (unit, q) => sectionKey(unit) === "reading" && q?.kind === "drill";
  const hasQuestion = (unit, id, { drills = true } = {}) =>
    !!unit?.questions.some((q) => Number(q.id) === Number(id) && (drills || !isDrill(unit, q)));
  const question = (unit, id) => unit?.questions.find((q) => Number(q.id) === Number(id)) || null;

  /** The unit's record book, read fresh from storage (raw shape, as the old inventory read it). */
  function readBook(unit) {
    return store.getJSON(unit.dataKey, {}) || {};
  }
  function book(unitKey) {
    const unit = unitOf(unitKey);
    return unit ? normalizeBook(readBook(unit), unit.questions.length) : null;
  }
  function saveBook(unitKey, data) {
    const unit = unitOf(unitKey);
    if (!unit) throw Error("교재 단원을 찾지 못했어요: " + unitKey);
    store.setJSON(unit.dataKey, data);
  }
  /** Same rows as the old exam.reviewInventory(). */
  function inventory() {
    return unitList().map((u) => ({
      key: u.key,
      dataKey: u.dataKey,
      section: sectionKey(u),
      title: u.topic,
      questions: u.questions,
      data: readBook(u),
      unit: u,
    }));
  }

  // ------------------------------------------------------------------ daily ledger (d20:62-81)
  function ledger(data, now = Date.now()) {
    const today = day(now);
    if (data.dailyLearning?.date === today) return data.dailyLearning;
    const graded = Object.entries(data.qSrs || {})
      .filter(([, row]) => Number(row.last) > 0 && day(row.last) === today)
      .map(([id]) => Number(id));
    const legacyReview =
      data.dailyReview?.date === today ? Math.max(0, Number(data.dailyReview.done) || 0) : 0;
    return { version: 1, date: today, new: [], review: [], legacyIds: graded, legacyNew: graded.length, legacyReview };
  }

  function examProgress(section, kind, inv = inventory(), now = Date.now()) {
    let answered = 0,
      totalAnswered = 0,
      unlearned = 0;
    for (const row of inv.filter((r) => r.section === section)) {
      const record = ledger(row.data, now);
      const excluded = new Set(row.questions.filter((q) => isDrill(row.unit, q)).map((q) => Number(q.id)));
      const included = (ids) => ids.filter((id) => !excluded.has(Number(id)));
      const learned = included(record.new),
        reviewed = included(record.review),
        legacy = included(record.legacyIds);
      const excludedLegacy = record.legacyIds.length - legacy.length;
      const legacyNew = Math.max(0, Number(record.legacyNew || 0) - excludedLegacy);
      const legacyReview = Math.max(0, Number(record.legacyReview || 0) - excludedLegacy);
      answered += kind === "new" ? learned.length + legacyNew : reviewed.length + legacyReview;
      totalAnswered += uniq([...learned, ...reviewed, ...legacy]).length + Math.max(0, legacyReview - legacy.length);
      if (kind === "new")
        unlearned += row.questions.filter((q) => !isDrill(row.unit, q) && !row.data.qSrs?.[String(q.id)]).length;
    }
    const remaining = kind === "new" ? unlearned : Math.max(0, sectionLimit(section) - answered);
    return { answered, remaining, totalAnswered };
  }

  // ------------------------------------------------------------------ 오늘 수업
  // The newest study date among questions and new (non-reuse) exam words is "today's class".
  // Class questions can be done whatever the daily new limit; once done they are normal reviews.
  const qDate = (q) => String(q?.studyDate || q?.sourceDate || "");
  const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
  let classCache = null;
  function classDate() {
    if (classCache && Date.now() - classCache.at < 3000) return classCache.date;
    let d = "";
    for (const u of unitList())
      for (const q of u.questions) {
        const v = qDate(q);
        if (DATE_RE.test(v) && v > d) d = v;
      }
    for (const w of content.examWordItems?.() || []) {
      const v = String(w?._examVocab?.sourceDate || "");
      if (!w?._examVocab?.reuse && DATE_RE.test(v) && v > d) d = v;
    }
    classCache = { at: Date.now(), date: d };
    return d;
  }
  const isClassQuestion = (q) => {
    const d = classDate();
    return !!d && qDate(q) === d;
  };
  function classUnits(section, inv = inventory()) {
    const d = classDate();
    if (!d) return [];
    const out = [];
    for (const row of inv.filter((r) => r.section === section)) {
      const qs = row.questions.filter((q) => qDate(q) === d && !isDrill(row.unit, q));
      if (!qs.length) continue;
      out.push({
        key: row.key,
        title: row.title,
        total: qs.length,
        left: qs.filter((q) => !row.data.qSrs?.[String(q.id)]).length,
        ids: new Set(qs.map((q) => Number(q.id))),
      });
    }
    return out;
  }
  const classLeft = (section, inv) => classUnits(section, inv).reduce((n, u) => n + u.left, 0);
  function classAnsweredToday(section, inv = inventory(), now = Date.now()) {
    let n = 0;
    for (const u of classUnits(section, inv)) {
      const row = inv.find((r) => r.key === u.key);
      n += ledger(row.data, now).new.filter((id) => u.ids.has(Number(id))).length;
    }
    return n;
  }
  const regularNew = (section, inv = inventory(), now = Date.now()) =>
    Math.max(0, examProgress(section, "new", inv, now).answered - classAnsweredToday(section, inv, now));

  /** May this question be answered now? `view` is "lesson" | "review" | other. */
  function canAnswer(unitKey, id, { view = "lesson" } = {}) {
    const unit = unitOf(unitKey);
    if (!hasQuestion(unit, id)) return false;
    const data = book(unitKey);
    const kind = data.qSrs[String(id)] ? "review" : "new";
    if (kind === "new") {
      if (isClassQuestion(question(unit, id))) return true;
      return regularNew(sectionKey(unit)) < LIMITS.newExam;
    }
    if (view === "lesson") return true;
    return examProgress(sectionKey(unit), "review").remaining > 0;
  }

  // ------------------------------------------------------------------ grading (spec B §6.2)
  /** Old base rule; only its lapses, last and lastQuality survive the ladder. */
  function baseSchedule(previous, quality, now) {
    const r = { ...(previous || { lapses: 0 }) };
    if (quality < 3) {
      r.reps = 0;
      r.interval = 0;
      r.lapses = (r.lapses || 0) + 1;
      r.next = now + 6 * 3600000;
    } else {
      r.reps = (r.reps || 0) + 1;
      r.interval = r.reps === 1 ? 1 : r.reps === 2 ? 3 : Math.min(30, Math.max(4, Math.round(1.8 * (r.interval || 2))));
      r.next = now + DAY * r.interval;
    }
    return { ...r, last: now, lastQuality: quality };
  }
  /** Ladder extend: re-schedule on the shared ladder, with "헷갈렸음" undo of a same-day correct. */
  function ladderSchedule(before, after, quality, t0) {
    const undo =
      quality === 2 &&
      before &&
      before.lastQuality >= 3 &&
      Number.isFinite(before.ladderPrev) &&
      day(before.last) === day(t0);
    const base = undo
      ? { interval: before.ladderPrev, reps: before.ladderPrevReps, lastQuality: before.ladderPrevQ }
      : before || {};
    const nx = review.ladder.schedule(base, quality, { minMiss: 3 });
    after.ladderPrev = +base.interval || 0;
    after.ladderPrevReps = +base.reps || 0;
    after.ladderPrevQ = +base.lastQuality || 0;
    after.reps = nx.reps;
    after.interval = nx.days;
    after.next = review.ladder.dueAt(after.last, nx.days);
    return after;
  }
  function recordLedger(data, id, quality, view, now) {
    const record = ledger(data, now);
    const numeric = Number(id);
    if (Number(quality) === 2 && view === "lesson" && (record.new.includes(numeric) || record.review.includes(numeric)))
      return;
    const kind = view === "review" ? "review" : data.qSrs[String(id)] ? "review" : "new";
    record[kind] = uniq([...record[kind], numeric]);
    data.dailyLearning = record;
    if (kind === "review")
      data.dailyReview = { date: record.date, done: record.review.length + Number(record.legacyReview || 0) };
  }
  /**
   * Grade one question, as the old final exam.scheduleQuestion(id, q) chain did:
   * evening-error capture of a miss, ledger, practice-only correct, base rule, ladder, wrong cleanup.
   * quality: 4 correct, 1 wrong, 2 "헷갈렸음" after a correct answer.
   */
  function grade(unitKey, id, quality, { view = "lesson", now = Date.now(), missOptions = null } = {}) {
    const unit = unitOf(unitKey);
    if (!hasQuestion(unit, id)) return null;
    const q = Number(quality) || 1;
    const key = String(id);
    const data = book(unitKey);
    const before = data.qSrs[key] ? { ...data.qSrs[key] } : null;
    if (q < 3 && hooks.onMiss) {
      try {
        const descriptor = hooks.onMiss(unitKey, id, missOptions);
        if (descriptor) wrong.record(descriptor, "exam:" + unitKey + ":" + key + ":" + now, now);
      } catch (error) {
        console.warn("오답 기록을 남기지 못했어요", error);
      }
    }
    recordLedger(data, id, q, view, now);
    const prev = data.qSrs[key];
    const practiced = q >= 3 && prev && prev.reps > 0 && Number(prev.next) > now;
    if (practiced) {
      data.qSrs[key] = { ...prev, lastPracticeAt: now };
    } else {
      const after = baseSchedule(prev, q, now);
      data.qSrs[key] = ladderSchedule(before, after, q, now);
    }
    if (q >= 3 && data.wrong[key]) delete data.wrong[key];
    saveBook(unitKey, data);
    return data.qSrs[key];
  }
  /** Reading practice "애매해요": keep the step, come back tomorrow at the latest. */
  function markUnsure(unitKey, id, attemptAt, now = Date.now()) {
    const unit = unitOf(unitKey);
    // 단원 연습의 헷갈렸어요는 청해·독해 모두.
    if (!["reading", "listening"].includes(sectionKey(unit)) || !hasQuestion(unit, id, { drills: false })) return false;
    if (!Number.isFinite(attemptAt) || attemptAt <= 0) return false;
    const data = readBook(unit);
    const key = String(id);
    const previous = data.qSrs?.[key];
    if (Number(previous?.practiceUnsureAt) >= attemptAt) return true;
    const record = { ...(previous || { lapses: 0 }), last: now, lastQuality: 2 };
    record.interval = Math.max(1, Number(previous?.interval) || 1);
    const tomorrow = review.ladder.dueAt(now, 1);
    record.next = Number(previous?.next) > 0 ? Math.min(previous.next, tomorrow) : tomorrow;
    record.practiceUnsureAt = attemptAt;
    store.setJSON(unit.dataKey, { ...data, qSrs: { ...data.qSrs, [key]: record } });
    return true;
  }

  // ------------------------------------------------------------------ due lists and plans (§6.3)
  const rowKey = (row) => row.unit + ":" + row.id;

  /** 오답에 있는 교재 문제. 끝나기 전과 끝낸 그날은 청해·독해 복습에서 뺀다. */
  function heldByWrong(now = Date.now()) {
    const root = store.getJSON("jp_evening_errors_v1", null);
    const held = new Set();
    for (const r of Object.values(root?.records || {}))
      if (String(r?.family).startsWith("exam-") && (r.status !== "done" || day(r.resolvedAt) === day(now))) held.add(r.sourceKey);
    return held;
  }
  /** Every due question (no drills), oldest first. Same as old allDueQuestions(). */
  function allDue(now = Date.now(), inv = inventory()) {
    const rows = [];
    const held = heldByWrong(now);
    for (const r of inv)
      rows.push(
        ...Object.entries(r.data.qSrs || {})
          .filter(([id, s]) => s && Number(s.next || 0) <= now && hasQuestion(r.unit, id) && !held.has(r.key + ":" + id))
          .sort((a, b) => Number(a[1].next) - Number(b[1].next))
          .map(([id, s]) => ({ unit: r.key, id: Number(id), r: s })),
      );
    return orderDue(rows, inv);
  }
  function orderDue(rows, inv) {
    const byKey = new Map(inv.map((r) => [r.key, r]));
    const seen = new Set();
    return rows
      .slice()
      .sort((a, b) => Number(a.r?.next || 0) - Number(b.r?.next || 0) || rowKey(a).localeCompare(rowKey(b)))
      .filter((row) => {
        const source = byKey.get(row.unit);
        const k = rowKey(row);
        if (!source || seen.has(k) || !hasQuestion(source.unit, row.id, { drills: false })) return false;
        seen.add(k);
        return true;
      });
  }

  const FIXED_KEY = "jp_fixed_exam_plan_v1";
  const EXTRA_KEY = "jp_extra_exam_plan_v1";
  const BROKEN = Symbol("broken");
  function doneToday(section, inv, now, { drills = true } = {}) {
    const done = [];
    for (const r of inv.filter((x) => x.section === section)) {
      const l = ledger(r.data, now);
      for (const id of [...l.review, ...l.legacyIds])
        if (drills ? true : hasQuestion(r.unit, id, { drills: false })) done.push(r.key + ":" + id);
    }
    return done;
  }
  /** Today's fixed review list for one section (d20 fixedPlan). Persists unless booting. */
  function fixedPlan(section, rows, inv = inventory(), now = Date.now()) {
    const today = day(now);
    const raw = store.get(FIXED_KEY, null);
    let root = raw == null ? null : store.parseJSON(raw, BROKEN);
    if (root === BROKEN) throw Error("오늘 교재 복습 계획을 확인해 주세요.");
    if (!root || root.date !== today) root = { version: 1, date: today, sections: {} };
    if (!isObject(root.sections)) throw Error("오늘 교재 복습 계획을 확인해 주세요.");
    const units = new Map(inv.filter((u) => u.section === section).map((u) => [u.key, u]));
    const group = (row) => {
      const u = units.get(row.unit);
      const q = u && question(u.unit, row.id);
      return (q?.kind || u?.key || "other") + "|" + (u?.key || "");
    };
    const held = heldByWrong(now);
    const done = doneToday(section, inv, now, { drills: false });
    let previous = root.sections[section];
    if (previous && Array.isArray(previous.keys))
      previous = { ...previous, keys: previous.keys.filter((k) => !held.has(k) || done.includes(k)) };
    const plan = planPolicy.fixed({
      previous,
      day: today,
      cap: section === "listening" ? hooks.listeningCap() : planPolicy.LIMITS[section],
      candidates: rows.filter((row) => units.has(row.unit)),
      completed: done,
      key: rowKey,
      group,
      trim: true,
      // hard, mid and easy questions mixed about 3:4:3 (planPolicy.balance)
      level: (row) => planPolicy.level(row.r),
      urgent: (row) => Number(row.r?.next || 0) <= now - planPolicy.URGENT_DAYS * DAY,
    });
    if (hooks.persist()) {
      const next = { day: plan.day, keys: plan.keys, completed: plan.completed };
      if (JSON.stringify(root.sections[section]) !== JSON.stringify(next)) {
        root.sections[section] = next;
        store.setJSON(FIXED_KEY, root);
      }
    }
    return plan;
  }
  function frozenExtra(fresh, { rowsByKey, allFixed, inv, room, now }) {
    const today = day(now);
    const sectionOf = new Map(inv.map((u) => [u.key, u.section]));
    let root = store.getJSON(EXTRA_KEY, null);
    if (!isObject(root) || root.version !== 1 || root.date !== today || !isObject(root.sections))
      root = { version: 1, date: today, sections: {} };
    const out = [];
    let changed = false;
    for (const section of SECTIONS) {
      const done = new Set(doneToday(section, inv, now));
      const saved = Array.isArray(root.sections[section]) ? root.sections[section] : [];
      let pending = saved.filter(
        (k) => !done.has(k) && rowsByKey.has(k) && !allFixed.has(k) && sectionOf.get(rowsByKey.get(k).unit) === section,
      );
      if (!pending.length) {
        const next = fresh.filter((row) => sectionOf.get(row.unit) === section).map(rowKey);
        if (JSON.stringify(next) !== JSON.stringify(saved)) {
          root.sections[section] = next;
          changed = true;
        }
        pending = next;
      }
      out.push(...pending.slice(0, room[section]).map((k) => rowsByKey.get(k)));
    }
    if (changed && hooks.persist()) store.setJSON(EXTRA_KEY, root);
    return out;
  }
  /**
   * Due rows filtered for a list:
   *   mode false    every due row (allDueQuestions)
   *   mode "fixed"  today's fixed lists, still open (the home ② ③ count)
   *   mode "extra"  the frozen "더 풀기" list after the fixed lists
   */
  function dueList(mode = false, { now = Date.now(), inv = inventory(), rows } = {}) {
    const ordered = rows ? orderDue(rows, inv) : allDue(now, inv);
    if (!mode) return ordered;
    const slots = Object.fromEntries(SECTIONS.map((s) => [s, examProgress(s, "review", inv, now).remaining]));
    const plans = Object.fromEntries(SECTIONS.map((s) => [s, fixedPlan(s, ordered, inv, now)]));
    const selected = new Set(Object.values(plans).flatMap((p) => p.keys.filter((k) => !p.completed.includes(k))));
    const allFixed = new Set(Object.values(plans).flatMap((p) => p.keys));
    const rowsByKey = new Map(ordered.map((row) => [rowKey(row), row]));
    const openFixed = (s) => plans[s].keys.filter((k) => selected.has(k) && rowsByKey.has(k)).length;
    if (mode === "extra") {
      const sectionOf = new Map(inv.map((u) => [u.key, u.section]));
      const room = Object.fromEntries(SECTIONS.map((s) => [s, Math.max(0, slots[s] - openFixed(s))]));
      const eligible = ordered.filter((row) => !allFixed.has(rowKey(row)) && slots[sectionOf.get(row.unit)] > 0);
      const fresh = planPolicy.balance(eligible, { key: rowKey, group: (row) => row.unit, level: (row) => planPolicy.level(row.r) }).filter((row) => {
        const s = sectionOf.get(row.unit);
        if (slots[s] <= openFixed(s)) return false;
        slots[s]--;
        return true;
      });
      return frozenExtra(fresh, { rowsByKey, allFixed, inv, room, now });
    }
    return Object.values(plans).flatMap((p) =>
      p.keys.filter((k) => selected.has(k) && rowsByKey.has(k)).map((k) => rowsByKey.get(k)),
    );
  }
  /** Home and hub numbers for exam review (d20 examSummary). */
  function summary(now = Date.now()) {
    const inv = inventory();
    const due = allDue(now, inv);
    const rows = dueList("fixed", { now, inv, rows: due });
    const sectionOf = new Map(inv.map((u) => [u.key, u]));
    const result = { all: rows.length, assigned: 0, answered: 0, selected: rows.length, batch: Math.min(LIMITS.allReview, rows.length) };
    for (const section of SECTIONS) {
      const selected = rows.filter((row) => sectionOf.get(row.unit)?.section === section);
      const plan = fixedPlan(section, due, inv, now);
      result[section] = {
        all: selected.length,
        assigned: plan.keys.length,
        answered: plan.completed.length,
        batch: Math.min(sectionLimit(section), selected.length),
        wrong: selected.filter((row) => Number(sectionOf.get(row.unit)?.data.wrong?.[row.id]?.count) > 0).length,
      };
      result.assigned += result[section].assigned;
      result.answered += plan.completed.length;
    }
    return result;
  }

  // ------------------------------------------------------------------ conjugation drills (§6.4)
  const DRILL_EXTRA_UNIT = "reading-verb-forms244";
  function drillDue(now = Date.now(), inv = inventory()) {
    const today = day(now);
    let doneTodayCount = 0;
    const rows = [];
    for (const r of inv.filter((x) => x.section === "reading")) {
      const l = ledger(r.data, now);
      const reviewed = new Set(l.review.map(Number));
      for (const q of r.questions.filter((x) => x.kind === "drill")) {
        const s = r.data.qSrs?.[String(q.id)];
        const today_ = reviewed.has(Number(q.id)) || (s && Number(s.last) > 0 && day(s.last) === today);
        if (today_) {
          doneTodayCount++;
          continue;
        }
        if (s && Number(s.next || 0) <= now) rows.push({ unit: r.key, id: Number(q.id), r: s });
        else if (!s && r.key === DRILL_EXTRA_UNIT) rows.push({ unit: r.key, id: Number(q.id), r: { next: now + Number(q.id) } });
      }
    }
    rows.sort((a, b) => Number(a.r.next) - Number(b.r.next) || rowKey(a).localeCompare(rowKey(b)));
    const available = Math.max(0, LIMITS.drill - doneTodayCount);
    return { rows: rows.slice(0, available), doneToday: doneTodayCount, available, limit: LIMITS.drill };
  }

  // ------------------------------------------------------------------ wrong review ① (§7)
  const WRONG_KEY = "jp_evening_errors_v1";
  const PRACTICE_KEY = "jp_today_wrong_practice_v1";
  const WRONG_DAILY_CAP = 40;
  const midnight = (t) => time.seoulMidnight(t);
  const newWrongRoot = () => ({ version: 1, records: {}, session: null, dailyChecks: null, migration: { legacyImported: false } });
  const isRetryRow = (row) =>
    row.status === "pending" && row.lastReviewCorrect === false && Number(row.lastReviewAt) >= Number(row.lastAt);

  function wrongRoot() {
    const root = store.getJSON(WRONG_KEY, null);
    if (!isObject(root) || !isObject(root.records)) return newWrongRoot();
    return root;
  }
  function saveWrongRoot(root) {
    const raw = JSON.stringify(root);
    if (raw.length > 4800000) throw Error("오답 기록을 저장할 공간이 부족해요. 백업과 저장 상태를 확인해 주세요.");
    if (store.get(WRONG_KEY) !== raw) store.set(WRONG_KEY, raw);
  }
  /** Miss counts from the last practice day before today (shown first in wrong review). */
  function practiceBoost(now = Date.now()) {
    const s = store.getJSON(PRACTICE_KEY, null);
    if (!isObject(s) || s.version !== 1 || typeof s.date !== "string") return {};
    const misses = isObject(s.misses) ? s.misses : {};
    if (s.date !== day(now)) return Object.keys(misses).length ? misses : isObject(s.prev?.misses) ? s.prev.misses : {};
    return isObject(s.prev?.misses) ? s.prev.misses : {};
  }
  function todaysAnswers(root, now) {
    const today = day(now);
    return root.dailyChecks?.date === today
      ? root.dailyChecks.answers || {}
      : root.session?.date === today
        ? root.session.answers || {}
        : {};
  }
  function availability(root = wrongRoot(), now = Date.now()) {
    const today = day(now);
    const nextMidnight = midnight(now) + DAY;
    const midnightAfter = (t) => midnight(t) + DAY;
    let ready = [];
    const group = () => ({ count: 0, nextAt: null });
    const retry = group(), confirmation = group(), fresh = group(), carried = group();
    const add = (g, due) => {
      g.count++;
      g.nextAt = g.nextAt === null ? due : Math.min(g.nextAt, due);
    };
    for (const row of Object.values(root.records)) {
      if (row.status !== "pending" || row.family === "word") continue;
      const unreviewed = !(Number(row.lastReviewAt) >= Number(row.lastAt));
      const recheck =
        Number(row.recheckAfter) > 0 && Number(row.confirmationAt) > 0
          ? Math.min(Number(row.recheckAfter), midnight(Number(row.confirmationAt)) + 3 * DAY)
          : Number(row.recheckAfter) || 0;
      const due = Math.max(
        row.checkedDay === today ? nextMidnight : 0,
        recheck,
        unreviewed && row.lastAt ? midnightAfter(row.lastAt) : 0,
      );
      if (due <= now) ready.push(row);
      else add(row.recheckAfter ? confirmation : unreviewed ? fresh : retry, due);
    }
    const quota = Math.max(0, WRONG_DAILY_CAP - Object.keys(todaysAnswers(root, now)).length);
    if (ready.length > quota) {
      const boost = practiceBoost(now);
      const rank = (row) => (Number(boost[row.id]) > 0 ? -1 : isRetryRow(row) ? 0 : row.recheckAfter ? 2 : 1);
      ready.sort(
        (a, b) =>
          rank(a) - rank(b) ||
          (Number(a.recheckAfter) || a.lastAt) - (Number(b.recheckAfter) || b.lastAt) ||
          a.id.localeCompare(b.id),
      );
      for (const _ of ready.slice(quota)) add(carried, nextMidnight);
      ready = ready.slice(0, quota);
    }
    const waiting = retry.count + confirmation.count + fresh.count + carried.count;
    const refreshAt = waiting
      ? Math.min(nextMidnight, retry.nextAt ?? Infinity, confirmation.nextAt ?? Infinity, fresh.nextAt ?? Infinity)
      : null;
    return { ready, waiting, retry, confirmation, fresh, carried, refreshAt, cap: WRONG_DAILY_CAP };
  }
  /** Session order: yesterday's practice misses first, then retries, then the rest, round-robin by family. */
  function batch(root = wrongRoot(), filter = (row) => true, avail = availability(root), now = Date.now()) {
    const eligible = avail.ready
      .filter(filter)
      .sort((a, b) => Number(isRetryRow(b)) - Number(isRetryRow(a)) || a.lastAt - b.lastAt || a.id.localeCompare(b.id));
    const boost = practiceBoost(now);
    const b = (row) => Number(boost[row.id]) || 0;
    const selected = eligible
      .filter((row) => b(row) > 0)
      .sort((x, y) => b(y) - b(x) || x.lastAt - y.lastAt || x.id.localeCompare(y.id));
    for (const tier of [
      eligible.filter((row) => !b(row) && isRetryRow(row)),
      eligible.filter((row) => !b(row) && !isRetryRow(row)),
    ]) {
      const buckets = new Map();
      for (const row of tier) {
        if (!buckets.has(row.family)) buckets.set(row.family, []);
        buckets.get(row.family).push(row);
      }
      while ([...buckets.values()].some((items) => items.length))
        for (const items of buckets.values()) if (items.length) selected.push(items.shift());
    }
    return { rows: selected, total: eligible.length };
  }
  function wrongSummary(now = Date.now()) {
    const root = wrongRoot();
    const { ready, waiting, retry, confirmation, refreshAt } = availability(root, now);
    const answered = Object.keys(todaysAnswers(root, now)).length;
    return {
      total: Object.keys(root.records).length,
      ready: ready.length,
      readyTotal: ready.length,
      retryReady: ready.filter(isRetryRow).length,
      reserved: waiting,
      retry,
      confirmation,
      refreshAt,
      assigned: answered + ready.length,
      answered,
      normal: [],
      exam: [],
      writing: [],
    };
  }
  /** Add a miss. Word misses are left to the word review's own schedule. */
  function recordWrong(descriptor, event, at = Date.now()) {
    if (!descriptor || !descriptor.question?.answerText || descriptor.family === "word") return false;
    const root = wrongRoot();
    const prior = root.records[descriptor.id];
    if (prior?.lastEvent === event) return false;
    if (prior?.imported && prior.lastAt >= at) return false;
    const recordedAt = Number.isFinite(at) ? Math.min(at, Date.now()) : Date.now();
    const stamp = Math.max(recordedAt, prior ? prior.lastAt + 1 : 0);
    root.records[descriptor.id] = {
      ...descriptor,
      firstAt: prior?.firstAt ?? stamp,
      lastAt: stamp,
      count: (prior?.count || 0) + 1,
      countIncludesReview: true,
      status: "pending",
      resolvedAt: prior?.resolvedAt || 0,
      checkedDay: "",
      lastEvent: event,
      imported: false,
      reviewWrongCount: prior?.reviewWrongCount || 0,
      reviewAttempts: prior?.reviewAttempts || 0,
      correctStreak: 0,
    };
    saveWrongRoot(root);
    return true;
  }
  /** Apply one wrong-review answer to the root (eve:2895-2945), without saving.
      result = {correct, hinted, selected, at}. The session's own answer is the caller's. */
  function applyWrongGrade(root, task, result, sessionAnswers = {}) {
    const today = day(result.at);
    if (root.dailyChecks?.date !== today) root.dailyChecks = { date: today, answers: { ...sessionAnswers } };
    root.dailyChecks.answers[task.id] = result;
    const row = root.records[task.recordId];
    if (!row || row.lastAt !== task.errorAt) return row || null;
    const correct = result.correct;
    row.checkedDay = today;
    row.lastReviewAt = result.at;
    row.lastReviewCorrect = correct;
    row.reviewAttempts = (row.reviewAttempts || 0) + 1;
    if (!correct) {
      row.reviewWrongCount = (row.reviewWrongCount || 0) + 1;
      row.count = (row.count || 0) + 1;
    }
    // Textbook questions resolve on one correct answer; other kinds need a second correct day 3 days later.
    const priorConfirmation = Number(row.confirmationAt) || 0;
    const priorStreak = Math.min(3, Number(row.correctStreak) || 0);
    row.correctStreak = correct
      ? priorConfirmation && day(priorConfirmation) !== today
        ? priorStreak + 1
        : Math.max(1, priorStreak)
      : 0;
    if (correct && (row.correctStreak >= 2 || String(row.family).startsWith("exam-"))) {
      row.status = "done";
      row.resolvedAt = result.at;
      delete row.recheckAfter;
      delete row.confirmationAt;
    } else {
      row.status = "pending";
      if (correct) {
        row.confirmationAt = result.at;
        row.recheckAfter = midnight(result.at) + 3 * DAY;
      } else {
        delete row.confirmationAt;
        delete row.recheckAfter;
      }
    }
    return row;
  }
  function gradeWrong(task, result) {
    const root = wrongRoot();
    const row = applyWrongGrade(root, task, result);
    saveWrongRoot(root);
    return row;
  }
  const wrong = Object.freeze({
    KEY: WRONG_KEY,
    CAP: WRONG_DAILY_CAP,
    root: wrongRoot,
    newRoot: newWrongRoot,
    save: saveWrongRoot,
    isRetryRow,
    availability,
    batch,
    summary: wrongSummary,
    record: recordWrong,
    grade: gradeWrong,
    applyGrade: applyWrongGrade,
  });

  window.Iroha.examReview = Object.freeze({
    LIMITS,
    SECTIONS,
    sectionLimit,
    hooks,
    normalizeBook,
    book,
    saveBook,
    inventory,
    ledger,
    progress: examProgress,
    classDate,
    isClassQuestion,
    classUnits,
    classLeft,
    regularNew,
    canAnswer,
    grade,
    markUnsure,
    allDue,
    dueList,
    fixedPlan,
    summary,
    drillDue,
    wrong,
  });
})();
