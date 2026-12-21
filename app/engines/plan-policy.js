// Fixed daily lists and mixed ordering. Port of the old study-plan-policy.js (IROHA_DAILY_PLAN_V2),
// which stays the reference for numbers. Pure functions: no storage here.
(() => {
  "use strict";
  const Iroha = (window.Iroha = window.Iroha || {});

  // Daily sizes. Listening review is 10, raised to 20 by the roadmap when much is overdue (spec B §9.3).
  const LIMITS = Object.freeze({ word: 40, mastered: 20, listening: 10, reading: 10 });
  const TOTAL = Object.freeze({ mastered: 30, listening: 30, reading: 40 });
  const uniq = (values) => [...new Set(values.map(String).filter(Boolean))];

  /**
   * Keep each row's order, but never more than `maxRun` rows of one group in a row
   * when another group is waiting.
   */
  function mix(rows, { key = (r) => r.key, group = (r) => r.group || "other", limit = Infinity, maxRun = 2 } = {}) {
    const seen = new Set();
    const pool = [];
    for (const row of rows) {
      const id = String(key(row));
      if (!id || seen.has(id)) continue;
      seen.add(id);
      pool.push(row);
    }
    const selected = [];
    let last = null;
    let run = 0;
    while (pool.length && selected.length < limit) {
      let i = 0;
      if (run >= maxRun && String(group(pool[0])) === last) {
        const next = pool.findIndex((r) => String(group(r)) !== last);
        if (next >= 0) i = next;
      }
      const [row] = pool.splice(i, 1);
      const g = String(group(row));
      run = g === last ? run + 1 : 1;
      last = g;
      selected.push(row);
    }
    return selected;
  }

  // ---------------------------------------------------------------- difficulty mix
  // Textbook questions and words carry no difficulty mark, so the level comes from the person's own
  // record: missed twice, missed last time (or "헷갈렸어요"), or missed once and not yet back to a
  // 14-day gap → hard; never missed and already 7 days or more apart → easy; the rest → mid.
  const LEVELS = Object.freeze(["mid", "hard", "easy"]); // order inside the day
  const SHARE = Object.freeze({ hard: 3, mid: 4, easy: 3 }); // about 3:4:3
  const URGENT_DAYS = 21; // overdue this long: taken first whatever the level
  function level(record) {
    const r = record || {};
    const lapses = Math.max(0, +r.lapses || 0);
    const lq = +r.lastQuality || 0;
    const gap = Math.max(0, +r.interval || 0);
    if (lapses >= 2 || (lq > 0 && lq < 3) || (lapses >= 1 && gap < 14)) return "hard";
    if (lapses === 0 && gap >= 7) return "easy";
    return "mid";
  }
  /** How many of `limit` each level gets, 3:4:3, before short levels hand their room on. */
  function quotas(limit) {
    const total = SHARE.hard + SHARE.mid + SHARE.easy;
    const q = { hard: Math.floor((limit * SHARE.hard) / total), easy: Math.floor((limit * SHARE.easy) / total) };
    q.mid = limit - q.hard - q.easy;
    return q;
  }
  /**
   * Pick up to `limit` rows, keeping each level's own order (oldest first), about 3:4:3
   * hard:mid:easy. Rows for which urgent(row) is true come in first, up to half the list. A level with too few rows
   * hands its room to the others, in the incoming order. Then the day is ordered mid → hard →
   * easy in turn, so one level never runs on while another waits, and no group runs past maxRun.
   */
  function balance(rows, { key = (r) => r.key, group = (r) => r.group || "other", level: levelOf = (r) => r.level || "mid", urgent = () => false, limit = Infinity, maxRun = 2 } = {}) {
    const seen = new Set();
    const pool = [];
    for (const row of rows) {
      const id = String(key(row));
      if (!id || seen.has(id)) continue;
      seen.add(id);
      pool.push(row);
    }
    const cap = Math.min(limit, pool.length);
    if (!(cap > 0)) return [];
    const lv = (row) => (LEVELS.includes(levelOf(row)) ? levelOf(row) : "mid");
    const chosen = new Set();
    const urgentCap = Math.ceil(cap / 2); // urgent rows take at most half the list
    for (const row of pool) if (chosen.size < urgentCap && urgent(row)) chosen.add(row);
    const room = quotas(cap);
    for (const row of chosen) room[lv(row)]--;
    for (const name of LEVELS)
      for (const row of pool) {
        if (room[name] <= 0 || chosen.size >= cap) break;
        if (!chosen.has(row) && lv(row) === name) {
          chosen.add(row);
          room[name]--;
        }
      }
    for (const row of pool) if (chosen.size < cap && !chosen.has(row)) chosen.add(row);
    // order: spread each level evenly through the day (the level furthest behind its share goes
    // next, mid → hard → easy on a tie, never the same level twice when another is waiting). Inside
    // a level keep the incoming order, but skip a row whose group already ran maxRun times.
    const queues = Object.fromEntries(LEVELS.map((name) => [name, pool.filter((r) => chosen.has(r) && lv(r) === name)]));
    const size = Object.fromEntries(LEVELS.map((name) => [name, queues[name].length]));
    const placed = { mid: 0, hard: 0, easy: 0 };
    const out = [];
    let lastGroup = null;
    let lastLevel = null;
    let run = 0;
    while (out.length < chosen.size) {
      const open = LEVELS.filter((n) => queues[n].length);
      const choices = open.length > 1 ? open.filter((n) => n !== lastLevel) : open;
      let name = choices[0];
      for (const n of choices) if ((placed[n] + 0.5) / size[n] < (placed[name] + 0.5) / size[name]) name = n;
      placed[name]++;
      lastLevel = name;
      const q = queues[name];
      let i = 0;
      if (run >= maxRun && String(group(q[0])) === lastGroup) {
        const other = q.findIndex((r) => String(group(r)) !== lastGroup);
        if (other >= 0) i = other;
      }
      const [row] = q.splice(i, 1);
      const g = String(group(row));
      run = g === lastGroup ? run + 1 : 1;
      lastGroup = g;
      out.push(row);
    }
    return out;
  }

  /**
   * Today's fixed list. A list already made today is reused; when the cap went down (trim),
   * answered keys all stay and only unanswered ones are cut. Answered keys are never dropped.
   */
  function fixed({ previous, day, cap, candidates = [], completed = [], key = (r) => r.key, group = (r) => r.group || "other", trim = false, level = null, urgent = () => false }) {
    const done = uniq(completed);
    if (previous?.day === day && Array.isArray(previous.keys)) {
      let keys = uniq(previous.keys);
      const solved = keys.filter((k) => done.includes(k));
      const open = keys.filter((k) => !done.includes(k));
      if (trim && Number.isFinite(cap) && keys.length > cap)
        keys = uniq([...solved, ...open.slice(0, Math.max(0, cap - solved.length))]);
      // when today's size went up (e.g. listening 20 -> 30), the list grows to it.
      if (Number.isFinite(cap) && keys.length < cap) {
        const have = new Set(keys);
        const more = (level ? balance : mix)(candidates.filter((r) => !have.has(String(key(r)))), { key, group, level, urgent, limit: cap - keys.length });
        keys = uniq([...keys, ...more.map(key)]);
      }
      return { day, keys, completed: done.filter((k) => keys.includes(k)) };
    }
    const doneSet = new Set(done);
    const pick = level ? balance : mix;
    const pending = pick(
      candidates.filter((r) => !doneSet.has(String(key(r)))),
      { key, group, level, urgent, limit: Math.max(0, cap - done.length) },
    );
    return { day, keys: uniq([...done, ...pending.map(key)]), completed: done };
  }

  const remaining = (plan, done) => {
    const d = new Set(done);
    return plan.keys.filter((k) => !d.has(k));
  };

  /** Rows for "추가 단어": not in today's review list, not already shown or answered today. */
  function extraWordRows(rows, plan, masteredKeys = [], dayKey = () => "", records = {}) {
    const excluded = new Set([...(plan.reviewKeys || []), ...(plan.extraSeenKeys || []), ...(plan.extraAnswered || []), ...masteredKeys]);
    return rows.filter(
      (r) => !excluded.has(r.key) && !(records[r.key]?.lastReviewAt && dayKey(records[r.key].lastReviewAt) === plan.date),
    );
  }

  Iroha.planPolicy = Object.freeze({ LIMITS, TOTAL, uniq, mix, balance, level, URGENT_DAYS, fixed, remaining, extraWordRows });
})();
