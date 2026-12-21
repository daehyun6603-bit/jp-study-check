// 주말 쉬는 날. 토·일 홈의 "오늘은 쉬기"로 그날을 쉬는 날로 한다.
// - 달력에 '쉼', 도장 없음, 연속 학습은 이어진다 (쉰 날은 건너뛴다).
// - 그날 하루는 복습 날짜가 멈춘다. 날이 바뀐 뒤 처음 열 때 한 번, 쉰 날 이후로 잡혀 있던
//   복습 중 그날 풀지 않은 것을 하루씩 뒤로 민다 (단어, 오답, 청해·독해, 문법, 품사접속, 한자 카드).
//   그날 푼 문제는 푼 때를 기준으로 평소처럼 잡혀 있으니 그대로 둔다.
// - 쉬는 날에 도장을 받으면 (5칸을 다 하면) 평소 공부한 날이라 날짜를 밀지 않는다.
// 기록: jp_rest_days_v1 = {v:1, days:{"YYYY-MM-DD":{at}}, applied:{"YYYY-MM-DD":{at, n}}}
// 한자 카드 기록은 따로 저장되므로, 민 날은 그 기록 안 history["~rest"].days 에 남긴다.
(() => {
  "use strict";
  const Iroha = (window.Iroha = window.Iroha || {});
  const { time, store, review, examReview } = Iroha;
  const KEY = "jp_rest_days_v1";
  const STAMP_KEY = "jp_stamp_quota_v1";
  const CONN_KEY = "jp_conn_trainer_v1";
  const GRAMMAR_KEY = "jp_grammar_mastery_srs_v4";
  const WRONG_KEY = "jp_evening_errors_v1";
  const DAY = 864e5;
  const KANJI_GAP = review.ladder.LADDER; // the shared ladder (engines/review.js)
  const KANJI_MARK = "~rest";
  // 이날 전 일요일은 예전 규칙(일요일은 쉬는 날)으로 이미 '쉼'이었다.
  const OLD_SUNDAY_UNTIL = "2026-12-20";

  const today = (now = Date.now()) => time.seoulDay(now);
  const dayStart = (d) => Date.parse(d + "T00:00:00+09:00");
  const dayNumber = (d) => Math.floor((dayStart(d) + 9 * 3600e3) / DAY);
  const weekday = (d) => new Date(Date.parse(d + "T12:00:00+09:00")).getUTCDay();
  const isWeekend = (d) => weekday(d) === 0 || weekday(d) === 6;

  function read() {
    const v = store.getJSON(KEY, null);
    return v && v.v === 1 && v.days && typeof v.days === "object"
      ? { v: 1, days: v.days, applied: v.applied && typeof v.applied === "object" ? v.applied : {} }
      : { v: 1, days: {}, applied: {} };
  }
  const trim = (o) => Object.fromEntries(Object.keys(o).sort().slice(-400).map((k) => [k, o[k]]));
  const stamped = (d) => {
    const v = store.getJSON(STAMP_KEY, null);
    return !!(v && Array.isArray(v.done) && v.done.includes(d));
  };
  const writable = () => {
    const st = window.IROHA_STORAGE?.status?.();
    return !!st && !st.readFailed && !st.conflict && !st.migrationPending;
  };

  /** Was day d a rest day (pressed, or an old unstamped Sunday)? Stamped days are never rest days. */
  function isRest(d) {
    if (!d || stamped(d)) return false;
    if (read().days[d]) return true;
    return d < OLD_SUNDAY_UNTIL && weekday(d) === 0;
  }
  /** Rest was pressed for today and the day has no stamp. */
  const restingToday = (now = Date.now()) => {
    const d = today(now);
    return !!read().days[d] && !stamped(d);
  };
  /** The button shows on Saturday and Sunday until the day is stamped. */
  const canRest = (now = Date.now()) => {
    const d = today(now);
    return isWeekend(d) && !stamped(d);
  };

  function setRest(on, now = Date.now()) {
    const d = today(now);
    if (!isWeekend(d) || !writable()) return false;
    const v = read();
    if (on) {
      if (stamped(d)) return false;
      v.days[d] = { at: now };
    } else delete v.days[d];
    v.days = trim(v.days);
    return store.setJSON(KEY, v);
  }

  // ---------------------------------------------------------------- moving the dates
  /** One rest day: every review due on or after it, not answered on or after it, moves a day later. */
  function shiftSnapshot(d) {
    const start = dayStart(d);
    const num = dayNumber(d);
    const entries = [];
    const n = { words: 0, exam: 0, wrong: 0, grammar: 0, conn: 0 };

    // 단어·문장 (jp_srs_v6): nextReviewDate, 채점 때 lastReviewAt. 미리 복습(lastPracticeAt)은 날짜를 안 바꾼다.
    const words = store.getJSON(review.words.KEY, null);
    if (words && typeof words === "object") {
      let changed = false;
      for (const rec of Object.values(words)) {
        const due = Number(rec?.nextReviewDate);
        if (!(due >= start) || Number(rec.lastReviewAt) >= start) continue;
        rec.nextReviewDate = due + DAY;
        changed = true;
        n.words++;
      }
      if (changed) entries.push([review.words.KEY, words]);
    }

    // 청해·독해 (jp_exam_book_*): qSrs[id].next, 채점 때 last.
    for (const u of examReview.inventory()) {
      const data = u.data;
      const srs = data?.qSrs;
      if (!srs || typeof srs !== "object") continue;
      let changed = false;
      for (const rec of Object.values(srs)) {
        const due = Number(rec?.next);
        if (!(due >= start) || Number(rec.last) >= start) continue;
        rec.next = due + DAY;
        changed = true;
        n.exam++;
      }
      if (changed) entries.push([u.dataKey, data]);
    }

    // 오답 복습 (jp_evening_errors_v1): 맞힌 뒤 3일 뒤 확인 문제만 앞으로 날짜가 잡혀 있다.
    const wrong = store.getJSON(WRONG_KEY, null);
    if (wrong?.records && typeof wrong.records === "object") {
      let changed = false;
      for (const row of Object.values(wrong.records)) {
        if (row?.status !== "pending" || !(Number(row.recheckAfter) >= start) || Number(row.lastReviewAt) >= start) continue;
        row.recheckAfter = Number(row.recheckAfter) + DAY;
        if (Number(row.confirmationAt) > 0) row.confirmationAt = Number(row.confirmationAt) + DAY;
        changed = true;
        n.wrong++;
      }
      if (changed) entries.push([WRONG_KEY, wrong]);
    }

    // 문법 (jp_grammar_mastery_srs_v4): next, 채점 때 last.
    const grammar = store.getJSON(GRAMMAR_KEY, null);
    if (grammar && typeof grammar === "object") {
      let changed = false;
      for (const rec of Object.values(grammar)) {
        const due = Number(rec?.next);
        if (!(due >= start) || Number(rec.last) >= start) continue;
        rec.next = due + DAY;
        changed = true;
        n.grammar++;
      }
      if (changed) entries.push([GRAMMAR_KEY, grammar]);
    }

    // 품사접속 (jp_conn_trainer_v1): q[id][4] = 다음 날(날 번호), [6] = 간격. 푼 날 = [4] - [6].
    const conn = store.getJSON(CONN_KEY, null);
    if (conn?.q && typeof conn.q === "object") {
      let changed = false;
      for (const r of Object.values(conn.q)) {
        if (!Array.isArray(r)) continue;
        const due = Number(r[4]);
        if (!(due >= num)) continue;
        const gap = Number(r[6]);
        if (gap > 0 && due - gap >= num) continue;
        r[4] = due + 1;
        changed = true;
        n.conn++;
      }
      if (changed) entries.push([CONN_KEY, conn]);
    }
    return { entries, n };
  }

  /** Kanji cards keep their own record (history[id].due = day number). Marked inside, so it runs once. */
  let kanjiBusy = null;
  const kanjiDone = new Set();
  function shiftKanji(days) {
    const cloud = window.__studyCloud;
    days = days.filter((d) => !kanjiDone.has(d));
    if (!days.length || !cloud?.withLease || kanjiBusy) return kanjiBusy;
    kanjiBusy = cloud
      .withLease(async () => {
        await cloud.loadKanji();
        const k = cloud.kanji;
        const p = k?.progress ? JSON.parse(k.progress) : null;
        const h = p?.history && typeof p.history === "object" ? p.history : null;
        if (!h) {
          days.forEach((d) => kanjiDone.add(d));
          return 0;
        }
        const mark = h[KANJI_MARK] && Array.isArray(h[KANJI_MARK].days) ? h[KANJI_MARK] : { status: "rest", days: [] };
        let moved = 0;
        const todo = days.filter((d) => !mark.days.includes(d)).sort();
        if (!todo.length) {
          days.forEach((d) => kanjiDone.add(d));
          return 0;
        }
        for (const d of todo) {
          const num = dayNumber(d);
          for (const [id, rec] of Object.entries(h)) {
            if (id === KANJI_MARK || !rec || rec.status === "known") continue;
            const due = Number(rec.due);
            if (!(due >= num) || (rec.status !== "review" && rec.status !== "graduated")) continue;
            const streak = Number(rec.streak) || 0;
            const answered =
              rec.status === "graduated" ? due - review.ladder.GRADUATE : streak === 0 ? (rec.missDay ?? due - 1) : due - KANJI_GAP[streak - 1];
            if (answered >= num) continue;
            if (rec.status === "review" && streak === 0 && rec.missDay == null) rec.missDay = due - 1;
            rec.due = due + 1;
            moved++;
          }
          mark.days = [...mark.days, d].slice(-400);
        }
        h[KANJI_MARK] = mark;
        await cloud.saveKanji(k.revision + 1, JSON.stringify(p));
        days.forEach((d) => kanjiDone.add(d));
        return moved;
      })
      .catch((err) => {
        console.warn("한자 카드 쉬는 날 날짜를 옮기지 못했어요", err);
        return 0;
      })
      .then((moved) => {
        if (days.every((d) => kanjiDone.has(d))) {
          const v = read();
          for (const d of days) if (v.applied[d]) v.applied[d].kanji = true;
          store.setJSON(KEY, v);
        }
        return moved;
      })
      .finally(() => (kanjiBusy = null));
    return kanjiBusy;
  }

  /**
   * After a rest day has passed, move its dates once. Runs at start-up and when the day turns
   * while the app is open. A stamped rest day was a normal study day: nothing moves.
   */
  // Start-up writes are held until the start-up check (store.js); dates move only after it.
  let ready = false;
  const markReady = () => (ready = true);
  const waiting = (now = Date.now()) => {
    const t = today(now);
    const v = read();
    return Object.keys(v.days).filter((d) => d < t && !v.applied[d]).sort();
  };
  function catchUp(now = Date.now()) {
    if (!ready || !writable()) return false;
    const t = today(now);
    const v = read();
    const due = waiting(now);
    let changed = false;
    for (const d of due) {
      const skip = stamped(d);
      const { entries, n } = skip ? { entries: [], n: null } : shiftSnapshot(d);
      v.applied[d] = { at: now, ...(skip ? { stamped: true } : { n }) };
      v.applied = trim(v.applied);
      try {
        store.commit([...entries, [KEY, v]]);
      } catch (err) {
        console.warn("쉬는 날 날짜를 옮기지 못했어요", err);
        return false;
      }
      changed = true;
    }
    // 한자 카드는 아직 안 옮긴 쉰 날 모두 (기록 안의 표시로 한 번만 옮긴다).
    const pending = Object.keys(v.applied).filter((d) => d < t && !v.applied[d].stamped && !v.applied[d].kanji && v.days[d]);
    if (pending.length) shiftKanji(pending);
    if (changed) {
      try {
        review.words.reload();
      } catch {}
      // 오늘 계획(밀린 양)을 옮긴 날짜로 다시 잡는다.
      try {
        const r = store.getJSON("jp_roadmap_v1", null);
        if (r?.day === t && r.auto) {
          delete r.auto;
          store.setJSON("jp_roadmap_v1", r);
        }
        Iroha.plan?.roadmap?.reset?.();
      } catch {}
      window.dispatchEvent(new Event("study-sync-applied"));
      Iroha.plan?.home?.invalidate?.();
    }
    return changed;
  }

  Iroha.rest = Object.freeze({ KEY, isRest, restingToday, canRest, setRest, catchUp, markReady, waiting, isWeekend, _shiftSnapshot: shiftSnapshot, _shiftKanji: shiftKanji });
})();
