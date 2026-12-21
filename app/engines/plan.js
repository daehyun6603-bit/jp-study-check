// Today's plan: home actions, the roadmap (5 slots), the auto plan, stamps and the streak.
// Spec: spec/B-review-plan.md §9, §10, §11. Old sources: roadmap-c436c2bd1a15b8f3.js (the final
// owner of home state), game-home (streak, solved today), v46 IROHA_HOME_ACTIONS.
// Storage keys and shapes are unchanged: jp_roadmap_v1, jp_roadmap_week_v1, jp_stamp_quota_v1.
// The roadmap's "new rows" filter is written as the 12/15 hotfix intended: a row shows when it has
// something to start or class items left (the old code referenced an undefined `id` there).
(() => {
  "use strict";
  const Iroha = (window.Iroha = window.Iroha || {});
  const { time, store, examReview, wordPlan, review } = Iroha;
  const day = (t = Date.now()) => time.seoulDay(t);
  const { addDays } = time;
  // 일요일도 5칸 모두. 쉬는 날은 토·일에 "오늘은 쉬기"로 고른다 (app/engines/rest.js).
  const rest = () => Iroha.rest;

  const KEY = "jp_roadmap_v1";
  const WEEK = "jp_roadmap_week_v1";
  const STAMP_KEY = "jp_stamp_quota_v1";
  const FROM = "2026-12-09";
  const OLD_FROM = "2026-12-06";
  const BUSY_WORDS = 30;

  const SLOTS = Object.freeze([
    { id: "wrong", no: "1", title: "오답 다시 풀기", min: 8 },
    { id: "listening", no: "2", title: "청해 문제", base: 10, more: 10, min: 15, ids: ["rbExamReviewHomeBtn", "extraListeningReview"] },
    { id: "reading", no: "3", title: "독해 문제", base: 10, more: 10, min: 10, ids: ["rbExamReadingHomeBtn", "extraReadingReview"] },
    { id: "word", no: "4", title: "단어 카드", base: 100, more: 50, min: 12, ids: ["rbWordReviewBtn", "rbMasteredCheckBtn", "extraWordReview"] },
    { id: "kanji", no: "5", title: "한자·문법", base: 30, kanji: 20, grammar: 10, min: 12 },
  ].map((s) => Object.freeze(s)));
  const BY = Object.fromEntries(SLOTS.map((s) => [s.id, s]));
  const NEW_EXAM = Object.freeze({ rbExamListeningNewHomeBtn: "listening", rbExamReadingNewHomeBtn: "reading" });

  // Hooks for parts built elsewhere (kanji cards, grammar, conjugation trainer, boot state).
  const hooks = {
    bootPending: () => !!window.IROHA_HOME_BOOT_PENDING,
    unsaved: () => false,
    // Kanji cards (keep layer, separate page) sync their progress through __studyCloud.kanji.progress.
    // Same day number as the old roadmap: Seoul day since epoch.
    kanjiProgress: () => {
      const p = store.parseJSON(window.__studyCloud?.kanji?.progress, null);
      if (!p) return null;
      const kday = Math.floor((Date.now() + 9 * 3600e3) / 864e5);
      return { done: p.day === kday ? (p.completed || []).length : 0, exhausted: p.day === kday && !!p.exhausted };
    },
    grammarPlan: () => {
      try {
        return window.Iroha.grammar?.plan() || null;
      } catch {
        return null;
      }
    },
    // 품사접속 trainer (keep layer, conn-trainer-*.js) counts today's answers in IROHA_CONN.
    connDone: () => {
      try {
        return Number(window.IROHA_CONN?._state?.().day?.done) || 0;
      } catch {
        return 0;
      }
    },
  };

  // ------------------------------------------------------------------ home actions (§11)
  let memo = null;
  /** Every home count at once (old describeHomeAction, cached per render). */
  function snapshot(at) {
    if (memo && (at !== undefined ? memo.now === at : memo.free && Date.now() - memo.at < 250)) return memo.value;
    const now = at ?? Date.now();
    const words = wordPlan.summary(now);
    const exam = examReview.summary(now);
    const extraExam = examReview.dueList("extra", { now });
    const inv = examReview.inventory();
    const sectionOf = new Map(inv.map((u) => [u.key, u.section]));
    const wrong = examReview.wrong.summary(now);
    const drill = examReview.drillDue(now, inv);
    const extraMastered = words.mastered.done ? words.masteredExtra.remaining.length : 0;
    const value = {
      summary: { ...words, exam, wrong },
      counts: {
        rbWordReviewBtn: words.word.remaining.length,
        rbNewWordsBtn: newWordKeys(now).length,
        rbMasteredCheckBtn: words.mastered.remaining.length,
        rbExamReviewHomeBtn: exam.listening.all,
        rbExamReadingHomeBtn: exam.reading.all,
        rbExamListeningNewHomeBtn: examReview.progress("listening", "new", inv, now).remaining,
        rbExamReadingNewHomeBtn: examReview.progress("reading", "new", inv, now).remaining,
        extraWordReview: words.extra.nextCount,
        extraMasteredCheck: extraMastered,
        extraListeningReview: extraExam.filter((r) => sectionOf.get(r.unit) === "listening").length,
        extraReadingReview: extraExam.filter((r) => sectionOf.get(r.unit) === "reading").length,
        rbExamDrillReviewBtn: drill.rows.length,
        "wrong-review": wrong.ready,
      },
      wrongWaiting: wrong.reserved,
      wrongRefreshAt: wrong.refreshAt,
    };
    memo = { now, at: Date.now(), free: at === undefined, value };
    return value;
  }
  const invalidate = () => (memo = null);
  const GROUPS = Object.freeze({
    review: ["rbWordReviewBtn", "rbExamReviewHomeBtn", "rbExamReadingHomeBtn", "wrong-review", "rbMasteredCheckBtn"],
    new: ["rbNewWordsBtn", "rbExamListeningNewHomeBtn", "rbExamReadingNewHomeBtn"],
    extra: ["extraWordReview", "extraMasteredCheck", "extraListeningReview", "extraReadingReview", "rbExamDrillReviewBtn"],
  });
  function actionState(id, now) {
    const s = snapshot(now);
    const count = Math.max(0, Number(s.counts[id]) || 0);
    const state = { id, count, disabled: !count };
    if (id === "wrong-review") Object.assign(state, { waiting: s.wrongWaiting, refreshAt: s.wrongRefreshAt });
    return state;
  }
  /** Count usable now (0 when disabled), as the roadmap's st(id). */
  const st = (id, now) => {
    const s = actionState(id, now);
    return s.disabled ? 0 : s.count;
  };
  /** Base plan rows (old IROHA_DAILY_PLAN_V2.homePlan). */
  function basePlan(now) {
    const { summary } = snapshot(now);
    const row = (assigned, answered, remaining) => {
      const total = answered + remaining;
      return { assigned: total, answered: Math.min(total, answered), remaining };
    };
    return [
      ["rbWordReviewBtn", row(summary.word.assigned, summary.word.answered, summary.word.remaining.length)],
      ["rbNewWordsBtn", row(summary.newlyAdded.assigned, summary.newlyAdded.answered, summary.newlyAdded.remaining.length)],
      ["rbMasteredCheckBtn", row(summary.mastered.assigned, summary.mastered.answered, summary.mastered.remaining.length)],
      ["rbExamReviewHomeBtn", row(0, summary.exam.listening.answered, summary.exam.listening.all)],
      ["rbExamReadingHomeBtn", row(0, summary.exam.reading.answered, summary.exam.reading.all)],
      ["wrong-review", row(summary.wrong.assigned, summary.wrong.answered, summary.wrong.ready)],
    ].map(([id, r]) => ({ id, ...r }));
  }

  // ------------------------------------------------------------------ roadmap day state (§9.2)
  let mem = null;
  function read(now = Date.now()) {
    const d = day(now);
    if (mem?.day === d) return mem;
    const v = store.getJSON(KEY, null);
    mem = v && v.v === 2 && v.day === d && v.n
      ? v
      : { v: 2, day: d, n: { wrong: 0, listening: 0, reading: 0, word: 0 }, more: {}, seen: [], fast: v?.fast || {} };
    return mem;
  }
  const save = () => store.setJSON(KEY, mem);
  const reset = () => (mem = null);

  function weekRead() {
    const v = store.getJSON(WEEK, null);
    return v && v.v === 1 && v.days ? v : { v: 1, days: {} };
  }
  function weekAdd(slot, ok, now = Date.now()) {
    const w = weekRead();
    const d = day(now);
    const row = (w.days[d] ||= {});
    const c = (row[slot] ||= [0, 0]);
    c[0]++;
    if (ok) c[1]++;
    const keep = Object.keys(w.days).sort().slice(-21);
    w.days = Object.fromEntries(keep.map((k) => [k, w.days[k]]));
    store.setJSON(WEEK, w);
  }

  // ------------------------------------------------------------------ auto plan (§9.3)
  function overdueListening(now) {
    const start = time.roadmapDayStart(now);
    let n = 0;
    for (const u of examReview.inventory()) {
      if (u.section !== "listening") continue;
      const srs = u.data?.qSrs || {};
      for (const q of u.questions) {
        const t = Number(srs[q.id]?.next);
        if (t > 0 && t < start) n++;
      }
    }
    return n;
  }
  function dayPlan(now = Date.now()) {
    const r = read(now);
    if (r.auto && r.auto.v === 3) return r.auto;
    if (hooks.bootPending()) return null;
    const words = review.words.overdueCount(now);
    const listening = overdueListening(now);
    r.auto = {
      v: 3,
      words,
      listening,
      newWords: words < 150 ? 30 : words <= 300 ? 10 : 0,
      // a large listening backlog (150+) gets 30 a day until it is under 150.
      listeningBase: listening >= 150 ? 30 : listening >= 50 ? 20 : 10,
    };
    save();
    return r.auto;
  }
  const newWordDay = (now) => dayPlan(now)?.newWords ?? 30;
  const listeningBase = (now) => dayPlan(now)?.listeningBase ?? 10;
  const baseOf = (slot, now) => (slot.id === "listening" ? listeningBase(now) : slot.base);
  const cap = (slot, r = read(), now) => (baseOf(slot, now) || 0) + (r.more[slot.id] ? slot.more || 0 : 0);
  examReview.hooks.listeningCap = () => listeningBase();

  function grammarToday() {
    const p = hooks.grammarPlan();
    let done = 0, left = 0;
    for (const it of p?.items || []) {
      const g = p.progress?.[it.key] || {};
      const total = Number(g.total) || 0, d = Number(g.done) || 0;
      done += d;
      left += Math.max(0, total - d);
    }
    return { done, left };
  }

  // ------------------------------------------------------------------ slot status (§9.4)
  function status(slot, now = Date.now()) {
    const r = read(now);
    if (slot.id === "wrong") {
      const ready = st("wrong-review", now);
      const n = r.n.wrong;
      const waiting = Number(actionState("wrong-review", now).waiting) || 0;
      return {
        done: !ready,
        count: n,
        left: ready,
        // Same form as the other slots: done today / today's total, as the 오답 복습 screen shows it.
        badge: ready || n ? `${n}/${n + ready}` : "없음",
        detail: ready
          ? n ? `오늘 ${n}개 풀었어요, ${ready}개 남음` : `전날까지 틀린 문제 ${ready}개`
          : n ? `오늘 ${n}개 다시 풀었어요` : "오늘 다시 풀 오답이 없어요" + (waiting ? `, 오늘 틀린 ${waiting}개는 내일 나와요` : ""),
      };
    }
    if (slot.id === "kanji") {
      const p = hooks.kanjiProgress();
      const k = Math.min(slot.kanji, p?.done || 0);
      const kDone = k >= slot.kanji || !!p?.exhausted;
      const g = Math.min(slot.grammar, grammarToday().done + (Number(hooks.connDone()) || 0));
      const gDone = g >= slot.grammar;
      return {
        done: kDone && gDone,
        kDone,
        gDone,
        gCount: g,
        count: k + g,
        goal: slot.base,
        left: (kDone ? 0 : slot.kanji - k) + (gDone ? 0 : slot.grammar - g),
        badge: `${k + g}/${slot.base}`,
        detail: `한자 ${k}/${slot.kanji} · 문법 ${g}/${slot.grammar}` + (kDone && k < slot.kanji ? ", 오늘 볼 한자 카드는 끝" : ""),
      };
    }
    const goal = cap(slot, r, now);
    const n = r.n[slot.id] || 0;
    const avail = slot.ids.reduce((a, id) => a + st(id, now), 0);
    const exam = slot.id === "listening" || slot.id === "reading";
    // an exam slot shows what its button opens: today's list first, then "더 풀기".
    const listOpen = exam ? st(slot.ids[0], now) : 0;
    const left = exam
      ? listOpen > 0 ? listOpen : Math.min(Math.max(0, goal - n), avail)
      : Math.max(0, goal - n);
    return {
      done: n >= baseOf(slot, now) || !avail,
      count: n,
      goal,
      left,
      avail,
      full: n >= goal,
      // 풀 게 없어 끝난 칸은 "0/10"이 아니라 "없음" (오답 칸과 같은 말).
      badge: !avail && !n ? "없음" : `${Math.min(n, goal)}/${goal}`,
      detail:
        !avail && n < baseOf(slot, now)
          ? n ? "오늘 풀 문제를 모두 풀었어요" : "오늘 풀 문제가 없어요"
          : exam && left && n < goal
            ? `남은 ${left}문제` + (r.more[slot.id] ? ` (더 풀기 포함 ${goal}개)` : "")
            : slot.id === "word" && n < goal && wordBatch(now)
              ? wordBatchText(wordBatch(now), goal - n)
              : n >= goal
                ? slot.id === "word" ? `오늘 ${n}장 넘겼어요` : `오늘 ${n}문제 풀었어요`
                : r.more[slot.id] ? `더 풀기 포함 ${goal}개` : `약 ${slot.min}분`,
    };
  }
  /**
   * How far a slot is, as one number pair: the 더 하기 part once it is open and reached, else the day's goal.
   * The home "더 하기 이어서" badge and the study screen header both read this, so they always match.
   */
  function progress(slotId, now = Date.now()) {
    const slot = BY[slotId];
    const r = read(now);
    const n = r.n[slotId] || 0;
    const base = baseOf(slot, now);
    if (slot.more && r.more[slotId] && n >= base) return { more: true, done: Math.min(n - base, slot.more), total: slot.more };
    const goal = cap(slot, r, now);
    return { more: false, done: Math.min(n, goal), total: goal };
  }
  const progressText = (slotId, now) => {
    const p = progress(slotId, now);
    return `${p.done}/${p.total}`;
  };
  /** The word batch the ④ button opens next, counted the way the study screen counts it. */
  function wordBatch(now) {
    const { summary, counts } = snapshot(now);
    if (st("rbWordReviewBtn", now) > 0) return { total: summary.word.assigned, done: summary.word.answered };
    if (st("rbMasteredCheckBtn", now) > 0) return { total: summary.mastered.assigned, done: summary.mastered.answered };
    if (st("extraWordReview", now) > 0) return { total: counts.extraWordReview, done: 0 };
    return null;
  }
  // The batch stops at the day's goal, so it never shows more cards than are left today.
  const wordBatchText = (b, left = Infinity) => `이번 묶음 ${Math.min(b.total, b.done + left)}장` + (b.done ? ` 중 ${b.done}장 했어요` : "");
  const allDone = (now) => SLOTS.every((s) => status(s, now).done);
  const busyDone = (now) =>
    status(BY.wrong, now).done && ((Number(read(now).n.word) || 0) >= BUSY_WORDS || status(BY.word, now).done);
  const stampable = (now) => allDone(now) || busyDone(now);

  /** Everything the roadmap card shows, as data. */
  function view(now = Date.now()) {
    seed(now);
    const r = read(now);
    const shown = SLOTS.map((slot) => ({ slot, status: status(slot, now) }));
    const next = shown.find(({ status: s }) => !s.done)?.slot.id || null;
    const more = [];
    for (const { slot, status: s } of shown) {
      if (!slot.more) continue;
      const base = baseOf(slot, now);
      if (s.count >= base && !r.more[slot.id] && s.avail)
        more.push({ key: "more:" + slot.id, slot: slot.id, title: `${slot.title} ${slot.more}개 더 하기`, badge: "+" + slot.more, start: true });
      else if (r.more[slot.id] && s.count >= base && !s.full && s.avail)
        more.push({ key: "more:" + slot.id, slot: slot.id, title: `${slot.title} 더 하기 이어서`, badge: progressText(slot.id, now), start: false });
    }
    const stamped = stampRead().done.includes(r.day);
    return {
      day: r.day,
      resting: !stamped && !!rest()?.restingToday(now),
      canRest: !stamped && !!rest()?.canRest(now),
      auto: dayPlan(now),
      slots: shown,
      next,
      more,
      newRows: newRows(now),
      done: shown.filter(({ status: s }) => s.done).length,
      total: shown.length,
      solved: solvedToday(now),
      cards: Number(read(now).n.word) || 0,
      streak: streak(now),
      stamped,
      remaining: remainingText(now),
      top: visibleTotal(shown),
    };
  }
  /** "+더 풀기" was pressed: raise the slot's goal for today (once). */
  function addMore(slotId, now = Date.now()) {
    const r = read(now);
    if (!BY[slotId]?.more || r.more[slotId]) return false;
    r.more[slotId] = true;
    save();
    return true;
  }

  // ------------------------------------------------------------------ new rows (오늘 수업, 신규)
  let classWordMemo = null;
  function classWordKeys() {
    if (classWordMemo && Date.now() - classWordMemo.at < 3000) return classWordMemo.keys;
    const d = examReview.classDate();
    const keys = [];
    if (d)
      for (const w of Iroha.content.combinedWords()) {
        const v = w?._examVocab;
        if (!v || v.reuse || String(v.sourceDate || "") !== d) continue;
        if (!Iroha.content.scope.allowed(w.type ? w : { ...w, type: "word" })) continue;
        const k = Iroha.content.itemKey(w);
        if (k && !keys.includes(k)) keys.push(k);
      }
    classWordMemo = { at: Date.now(), keys };
    return keys;
  }
  const classWordsLeft = () => classWordKeys().filter((k) => !wordPlan.studied(k));
  /** The words a "신규 단어" session shows now: today's class words, then new words up to today's
      limit. Home and the study screen both use this list, so their numbers match. */
  function newWordKeys(now = Date.now()) {
    const map = wordPlan.dailyWordMap();
    const fresh = (k) => map.has(k) && !wordPlan.studied(k);
    const classKeys = classWordKeys();
    const out = classKeys.filter(fresh);
    let room = Math.max(0, newWordDay(now) - newWordsToday(now));
    for (const k of wordPlan.ensure(now).newKeys || []) {
      if (room <= 0) break;
      if (out.includes(k) || classKeys.includes(k) || !fresh(k)) continue;
      out.push(k);
      room--;
    }
    return out;
  }
  const isClassWord = (row) => classWordKeys().includes(Iroha.content.itemKey(row));
  const newWordsToday = (now) => wordPlan.newWordsToday(new Set(classWordKeys()), now);
  const classExamLeft = (id) => examReview.classLeft(NEW_EXAM[id]);
  const newExamToday = (id) => examReview.regularNew(NEW_EXAM[id]);
  const newExamFull = (id) => newExamToday(id) >= examReview.LIMITS.newExam;

  function newWordDetail(nw, max, now) {
    const w = Number(dayPlan(now)?.words);
    const known = Number.isFinite(w);
    const backlog = known ? `밀린 단어 ${w}개` : "";
    if (!max)
      return known ? `${backlog} · 300개 이하로 줄면 다음 날부터 하루 10개 (${w - 300}개 더 복습)` : "밀린 단어 복습이 많아서 오늘은 쉬어요";
    const base = nw >= max ? `오늘 ${max}개 완료, 내일 이어서` : `오늘 ${max}개까지, ${nw}개 했어요`;
    if (!known) return base;
    return max === 10 ? `${base} · ${backlog}, 150개 미만이면 하루 30개` : `${base} · ${backlog}`;
  }
  function newRows(now = Date.now()) {
    const cw = classWordsLeft().length;
    const nw = newWordsToday(now);
    const max = newWordDay(now);
    const out = [];
    for (const [id, title, icon] of [
      ["rbNewWordsBtn", "신규 단어", "word"],
      ["rbExamListeningNewHomeBtn", "신규 청해", "listen"],
      ["rbExamReadingNewHomeBtn", "신규 독해", "read"],
    ]) {
      const n = st(id, now);
      const isWords = id === "rbNewWordsBtn";
      const classLeft = isWords ? cw : classExamLeft(id);
      if (!(n > 0 || classLeft > 0)) continue;
      const row = { key: "new:" + id, action: id, icon };
      if (classLeft)
        out.push({ ...row, title: title + " · 오늘 수업", badge: (isWords ? n : classLeft) + "개",
          detail: isWords
            ? `오늘 수업 단어 ${cw}개` + (n > cw ? ` · 새 단어 ${n - cw}개` : "") + " · 수업 단어는 한도 없이 먼저"
            : `오늘 수업 문제 ${classLeft}개 남음 · 한도 없이 먼저 풀어요` });
      else if (isWords)
        out.push({ ...row, title, detail: newWordDetail(nw, max, now), badge: !max ? "쉼" : nw >= max || !n ? "완료" : n + "개" });
      else if (newExamFull(id)) out.push({ ...row, title, detail: "오늘 10개 완료, 내일 이어서", badge: "완료" });
      // The badge is what can still be solved today (10 a day), as the unit screen allows it.
      else out.push({ ...row, title, detail: `하루 10개까지, 오늘 ${newExamToday(id)}개 했어요`,
        badge: Math.min(n, Math.max(0, examReview.LIMITS.newExam - newExamToday(id))) + "개" });
    }
    return out;
  }
  /** May a new word be started now? Class words have no limit. */
  function canLearnNewWord(row, now = Date.now()) {
    if (isClassWord(row)) return { ok: true };
    const max = newWordDay(now);
    if (newWordsToday(now) < max) return { ok: true };
    const w = Number(dayPlan(now)?.words);
    return {
      ok: false,
      message: max ? `오늘 신규 단어는 ${max}개까지예요` : `밀린 단어가 ${w}개예요. 300개 이하로 줄면 다음 날부터 새 단어를 시작해요`,
    };
  }

  // ------------------------------------------------------------------ counting solved items (§9.6)
  /**
   * Count one graded item into a slot. The screens call this after a grade, with the slot they
   * belong to (screen rules of the old classify()). Duplicate events are ignored.
   */
  function count(slotId, entry, at, quality, now = Date.now()) {
    if (!BY[slotId] || slotId === "kanji" || hooks.bootPending()) return false;
    const r = read(now);
    const id = slotId + "|" + entry + "|" + at;
    if (r.seen.includes(id)) return false;
    r.seen.push(id);
    if (r.seen.length > 400) r.seen = r.seen.slice(-400);
    r.n[slotId] = (r.n[slotId] || 0) + 1;
    weekAdd(slotId, quality >= 3, now);
    save();
    invalidate();
    return true;
  }
  /** Where a cap sheet is due after counting (old afterCount): "base" | "cap" | "over" | null. */
  function capState(slotId, now = Date.now()) {
    const slot = BY[slotId];
    if (!slot?.more) return null;
    const r = read(now);
    const n = r.n[slotId] || 0;
    const goal = cap(slot, r, now);
    if (n > goal) return "over";
    if (n === goal) return r.more[slotId] ? "cap" : "base";
    return null;
  }

  let seedAt = 0;
  /** Raise slot counts to what the records already show (the word count can also come down, see below). */
  function seed(now = Date.now()) {
    if (Date.now() - seedAt < 4000 || hooks.unsaved()) return;
    seedAt = Date.now();
    const { summary } = snapshot(now);
    const r = read(now);
    let changed = false;
    const up = (id, v) => {
      v = Math.max(0, Math.trunc(Number(v) || 0));
      if (v > (r.n[id] || 0)) {
        r.n[id] = v;
        changed = true;
      }
    };
    up("listening", summary.exam?.listening?.answered);
    up("reading", summary.exam?.reading?.answered);
    // Every word card graded today counts, new words included.
    // count each card once. A 장기 단어 점검 answer can also update the word record,
    // so adding the two lists counted those cards twice (home said 1/50 while 95 were done).
    const graded = new Set();
    for (const [key, rec] of Object.entries(review.words.data())) {
      if (!key.endsWith(":meaning")) continue;
      const at = Number(rec?.lastReviewAt);
      if (at > 0 && day(at) === r.day) graded.add(key);
    }
    for (const key of wordPlan.mastered.plan(now).answered || []) graded.add(key);
    const seenWords = r.seen.filter((x) => String(x).startsWith("word|")).length;
    const words = Math.max(graded.size, seenWords, Number(summary.word?.answered) || 0);
    if ((r.n.word || 0) > words) {
      // Only an earlier double count can be above this, so bring it back down.
      r.n.word = words;
      if (r.more.word && words < BY.word.base) delete r.more.word;
      changed = true;
    } else up("word", words);
    up("wrong", summary.wrong?.answered);
    if (changed) save();
  }

  // ------------------------------------------------------------------ stamps and streak (§9.8, §10)
  function stampRead() {
    const v = store.getJSON(STAMP_KEY, null);
    return v && v.version === 1 && Array.isArray(v.done) ? v : { version: 1, done: [], plan: null };
  }
  function stampMark(d) {
    const v = stampRead();
    if (v.done.includes(d)) return true;
    if (hooks.unsaved()) return false;
    v.done = [...v.done, d].slice(-4000);
    return store.setJSON(STAMP_KEY, v);
  }
  /** Stamp today when it is earned. Stamps are never removed. */
  function stampToday(now = Date.now()) {
    const today = day(now);
    if (hooks.bootPending() || today < FROM || stampRead().done.includes(today)) return false;
    return stampable(now) && stampMark(today);
  }
  /** Days before 12/06 from the old study-day list (the days that counted then). */
  const oldStudyDays = () => {
    const list = store.getJSON("jp_study_days_v1", []);
    return Array.isArray(list) ? list.map(time.padDay).filter((d) => d && d < OLD_FROM) : [];
  };
  function remainingText(now = Date.now()) {
    if (hooks.bootPending() || stampRead().done.includes(day(now))) return "";
    const left = SLOTS.map((s) => [s, status(s, now)])
      .filter(([, x]) => !x.done)
      .map(([s, x]) => s.no + " " + s.title + " " + (s.id !== "kanji" && x.goal ? Math.max(0, Math.min(x.goal, baseOf(s, now)) - x.count) : x.left));
    return left.length
      ? rest()?.restingToday(now)
        ? "오늘은 쉬는 날이에요. 안 푼 복습은 하루씩 뒤로 미뤄져요. 다 하면 도장으로 바뀌어요: " + left.join(", ") + "."
        : "오늘 도장까지: " + left.join(", ") + `. 바쁜 날은 1번 오답과 단어 ${BUSY_WORDS}개만 해도 도장이 찍혀요.`
      : "";
  }
  /** Days in a row: old study days before 12/06, then stamped days. A rest day (pressed on a weekend,
      or an unstamped Sunday before 12/20) neither breaks nor adds. */
  function streak(now = Date.now()) {
    const set = new Set([...oldStudyDays(), ...stampRead().done]);
    const t = day(now);
    let d = set.has(t) ? t : addDays(t, -1);
    let n = 0;
    for (let i = 0; i < 6000; i++) {
      if (set.has(d)) n++;
      else if (!rest()?.isRest(d)) break;
      d = addDays(d, -1);
    }
    return n;
  }
  const solvedToday = (now) => Object.values(read(now).n).reduce((a, v) => a + (Number(v) || 0), 0);
  function visibleTotal(shown) {
    let assigned = 0, answered = 0;
    for (const { status: s } of shown) {
      const goal = s.goal || s.count + (s.left || 0);
      assigned += goal;
      answered += s.done ? goal : Math.min(s.count, goal);
    }
    return { assigned, answered, remaining: assigned - answered, percent: assigned ? Math.floor((answered / assigned) * 100) : 0 };
  }

  window.Iroha.plan = Object.freeze({
    hooks,
    SLOTS,
    BUSY_WORDS,
    home: Object.freeze({ GROUPS, snapshot, state: actionState, available: st, basePlan, invalidate }),
    roadmap: Object.freeze({
      read,
      reset,
      dayPlan,
      newWordDay,
      listeningBase,
      baseOf,
      status: (id, now) => status(BY[id], now),
      progress,
      allDone,
      stampable,
      view,
      addMore,
      newRows,
      canLearnNewWord,
      newWordKeys,
      isClassWord,
      classWordKeys,
      count,
      capState,
      seed,
      weekRead,
    }),
    stamps: Object.freeze({ read: stampRead, today: stampToday, remainingText }),
    streak,
    solvedToday,
  });
})();
