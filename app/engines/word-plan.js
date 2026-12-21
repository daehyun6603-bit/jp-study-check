// Word plans: today's word review (fixed 40), new words, extra words, and the long-term
// (mastered) word check. Spec: spec/B-review-plan.md §4 and §5.
// Old sources: v46 _rbEnsurePlan closure (v46:12700-13047), startExtra30 / _rbExtraCandidates
// (v46:15829), _masteredCheckProgress (v46:21890), mastered-balance plan (mb).
// Storage keys and shapes are unchanged:
//   jp_rebuild_daily_plan_v1, jp_exam_new_catalog_v3 (v2/v1 read only), jp_rebuild_pending_new_v1,
//   jp_rebuild_word_inventory_v1, jp_new_word_sources_v1, jp_daily_new_actual_v1,
//   jp_new_word_learning_log_v1, jp_fresh_content_batches_v1, jp_mastered_word_check_v1
(() => {
  "use strict";
  const Iroha = (window.Iroha = window.Iroha || {});
  const { time, store, content, review, planPolicy } = Iroha;
  const DAY = time.DAY_MS;
  const KEYS = Object.freeze({
    plan: "jp_rebuild_daily_plan_v1",
    catalog: "jp_exam_new_catalog_v3",
    pending: "jp_rebuild_pending_new_v1",
    inventory: "jp_rebuild_word_inventory_v1",
    sources: "jp_new_word_sources_v1",
    actual: "jp_daily_new_actual_v1",
    log: "jp_new_word_learning_log_v1",
    fresh: "jp_fresh_content_batches_v1",
    mastered: "jp_mastered_word_check_v1",
  });
  const uniq = (values) => [...new Set((Array.isArray(values) ? values : []).map(String).filter(Boolean))];
  const day = (t = Date.now()) => time.seoulDay(t);
  const read = (key, fallback) => {
    const v = store.getJSON(key, null);
    return v ?? fallback;
  };
  const write = (key, value) => {
    const raw = JSON.stringify(value);
    if (store.get(key) !== raw) store.set(key, raw);
  };
  const srs = () => review.words.data();
  const canon = (key) => content.aliases.canonical(String(key));
  /** Old hasWordStudyRecord: a record that shows any study. */
  function studied(key) {
    const r = srs()[canon(key)];
    return (
      !!r &&
      (Number(r.reps) > 0 ||
        Number(r.lapses) > 0 ||
        Number(r.lastQuality) > 0 ||
        Number(r.lastReviewAt) > 0 ||
        Number(r.lastPracticeAt) > 0 ||
        Number(r.firstLearnedAt) > 0 ||
        !!r.lastStudied)
    );
  }
  let wordMapCache = null;
  /** key → word row for words in the learning scope (old f(app, "dailyword")). */
  function dailyWordMap() {
    const rows = content.combinedWords();
    const scopeRaw = store.get(content.scope.key);
    if (!wordMapCache || wordMapCache.rows !== rows || wordMapCache.scope !== scopeRaw)
      wordMapCache = { rows, scope: scopeRaw, value: content.wordMap(rows.filter((q) => content.scope.allowed(q))) };
    return wordMapCache.value;
  }
  const canonIn = (keys, map) => uniq(keys).map(canon).filter((k) => map.has(k));

  // ------------------------------------------------------------------ new-word catalog
  let catalogCache = null;
  function examCatalog(now) {
    const items = content.examWordItems();
    if (catalogCache && catalogCache.items === content.combinedWords()) return catalogCache.value;
    const norm = (v) => String(v || "").replace(/\s+/g, "").normalize("NFKC");
    const fingerprint = (w) => {
      const q = norm(w.q), h = norm(w.h);
      const meaning = q === "二人乗り" && h === "ふたりのり" ? "2인승" : q === "押す" && h === "おす" ? "누르다" : norm(w.a || w.m);
      return `${w._examUnit || ""}${w.q || ""}${w.h || ""}${meaning}`;
    };
    const units = {};
    for (const w of items) if (w._examUnit && w.q) (units[w._examUnit] ||= []).push(fingerprint(w));
    const v3 = read(KEYS.catalog, null), v2 = read("jp_exam_new_catalog_v2", null), v1 = read("jp_exam_new_catalog_v1", null);
    const latest = v3 || v2;
    const knownUnits = latest?.units || v1?.units;
    const today = day(now);
    let cohort = uniq(latest?.cohortKeys).map(canon);
    let focusDate = String(latest?.focusDate || "");
    if (!v3 && v2 && focusDate)
      cohort = cohort.filter((k) => {
        const t = Date.parse(srs()[k]?.lastStudied || "");
        return !t || day(t) >= focusDate;
      });
    const added = [];
    if (knownUnits)
      for (const w of items) {
        const known = new Set(knownUnits[w._examUnit] || []);
        const short = `${w._examUnit || ""}${w.q || ""}${w.h || ""}`;
        if (!(known.has(fingerprint(w)) || known.has(short) || [...known].some((x) => x.startsWith(short + "\x01"))))
          added.push(w);
      }
    if (!v3 && !v2) {
      const FIRST = ["house", "office", "shop", "ads", "station", "reading-i-adj", "traffic", "road", "street",
        "reading-practice1", "photo-practice024", "photo-practice025"];
      if (!knownUnits || Object.hasOwn(knownUnits, "house")) added.push(...items.filter((w) => FIRST.includes(w._examUnit)));
      for (const fp of uniq(v1?.active)) {
        const w = items.find((x) => fingerprint(x) === fp || `${x._examUnit || ""}${x.q || ""}${x.h || ""}` === fp);
        if (w) added.push(w);
      }
    }
    const fresh = uniq(added.filter((w) => !w._examVocab?.reuse).map((w) => content.itemKey(w)).filter((k) => !studied(k)));
    if (fresh.length) {
      cohort = focusDate === today ? uniq([...cohort, ...fresh]) : fresh;
      focusDate = today;
    }
    const liveRaw = new Set(items.map((w) => content.itemKey(w)));
    cohort = cohort.filter((k) => liveRaw.has(k));
    const value = { version: 3, units, cohortKeys: cohort, focusDate };
    write(KEYS.catalog, value);
    catalogCache = { items: content.combinedWords(), value };
    return value;
  }

  // ------------------------------------------------------------------ daily plan (§4)
  const EMPTY_PLAN = (date) => ({
    version: 1, date, reviewKeys: [], reviewAnswered: [], newKeys: [], newAnswered: [],
    contextKeys: [], contextAnswered: [], contextDone: false,
    extraKeys: [], extraAnswered: [], extraSeenKeys: [], extraRuns: 0,
  });
  const hooks = {
    bootPending: () => !!window.IROHA_HOME_BOOT_PENDING,
    grammarPlan: () => null, // grammar engine sets this; gives {items, progress, done}
    contextPlan: null, // (plan) → void; context sentences are outside the roadmap
  };

  /** Build (and save) today's word plan. Same rules as the old _rbEnsurePlan. */
  function ensure(now = Date.now()) {
    const today = day(now);
    if (hooks.bootPending()) {
      const stored = read(KEYS.plan, null), known = read(KEYS.inventory, null);
      if (stored?.date === today && Array.isArray(known?.keys)) {
        const live = dailyWordMap(), expected = new Set(known.keys);
        if (live.size !== expected.size || [...live.keys()].some((k) => !expected.has(k))) return stored;
      }
    }
    const data = srs();
    const stored = read(KEYS.plan, null);
    const sameDay = stored?.date === today;
    const plan = sameDay ? { ...stored } : EMPTY_PLAN(today);
    const map = dailyWordMap();
    const liveKeys = [...map.keys()];
    const inMap = (keys) => canonIn(keys, map);
    const yesterday = day(time.seoulMidnight(now) - DAY / 2);

    // ---- review keys: fixed 40 a day
    const loggedYesterday = inMap(read(KEYS.log, {})[yesterday]).filter(
      (k) => data[k] && Number(data[k].nextReviewDate || 0) <= now,
    );
    const due = review.words.dueRows(now);
    const dueKeys = new Set(due.map((r) => r.key));
    const missedToday = new Set(
      due
        .filter((r) => [1, 2].includes(Number(data[r.key]?.lastQuality)) && day(Number(data[r.key]?.lastReviewAt) || 0) === today)
        .map((r) => r.key),
    );
    const checkedInMastered = inMap(plan.reviewKeys).filter((k) => {
      const r = data[k];
      return !!r && day(Number(r.masteredCheckAt) || 0) === today && Number(r.lastQuality) >= 3;
    });
    const reviewedToday = (k) => Number(data[k]?.lastReviewAt) > 0 && day(Number(data[k].lastReviewAt)) === today;
    const credited = inMap([
      ...(plan.reviewAnswered || []),
      ...inMap(plan.reviewKeys).filter((k) => day(Number(data[k]?.lastReviewAt) || 0) === today),
      ...checkedInMastered,
    ]).filter((k) => !missedToday.has(k));
    const creditedSet = new Set(credited), yesterdaySet = new Set(loggedYesterday);
    const session = inMap(plan.reviewSessionKeys?.length ? plan.reviewSessionKeys : plan.reviewKeys).filter(
      (k) => dueKeys.has(k) || creditedSet.has(k) || yesterdaySet.has(k),
    );
    const ranked = due
      .slice()
      .sort((a, b) => Number(b.missed) - Number(a.missed) || b.score - a.score || a.next - b.next || a.key.localeCompare(b.key, "ja"));
    const completed = uniq([...(plan.reviewAnswered || []), ...credited, ...inMap(plan.reviewKeys).filter(reviewedToday)]);
    const candidates = uniq([...loggedYesterday, ...session, ...ranked.map((r) => r.key)])
      .filter((k) => dueKeys.has(k) || completed.includes(k))
      .map((key) => ({ key, group: String(map.get(key)?.ch || map.get(key)?._examUnit || "other") }));
    const previous = plan.dailyReviewCapVersion === "fixed40-v1" ? { day: today, keys: inMap(plan.reviewKeys) } : null;
    // hard, mid and easy words mixed about 3:4:3. Yesterday's new words and words
    // overdue 3 weeks or more still come in first, up to half the list (planPolicy.balance).
    const firstIn = new Set(loggedYesterday);
    const overdueSince = now - planPolicy.URGENT_DAYS * DAY;
    const fixed = planPolicy.fixed({
      previous, day: today, cap: planPolicy.LIMITS.word, candidates, completed,
      level: (row) => planPolicy.level(data[row.key]),
      urgent: (row) => firstIn.has(row.key) || Number(data[row.key]?.nextReviewDate || 0) <= overdueSince,
    });
    plan.reviewKeys = fixed.keys.filter((k) => map.has(k));
    plan.reviewAnswered = fixed.completed.filter((k) => plan.reviewKeys.includes(k));
    plan.reviewDone = plan.reviewKeys.every((k) => plan.reviewAnswered.includes(k));
    plan.reviewSessionStarted = true;
    plan.reviewSessionKeys = plan.reviewKeys.slice();
    plan.recallPlanVersion = 10;
    plan.dailyReviewCapVersion = "fixed40-v1";
    plan.wordPolicyVersion = 16;
    plan.wordQueueVersion = 18;
    plan.wordCombinedVersion = 23;

    // ---- new keys (no count cap here; the roadmap guard limits new words per day)
    const catalog = examCatalog(now);
    const sources = read(KEYS.sources, null);
    const inventory = read(KEYS.inventory, null) || read("jp_content_inventory_v1", null);
    const knownKeys = new Set(uniq(sources?.keys || inventory?.keys || liveKeys).map(canon));
    const pendingNew = new Set(
      inMap([...read(KEYS.pending, []), ...(sources?.pendingKeys || []), ...(plan.newKeys || [])]).filter((k) => !studied(k)),
    );
    for (const key of liveKeys)
      if ((!knownKeys.has(key) || map.get(key)?.studyId?.startsWith("st-grammar-prerequisite-")) && !studied(key))
        pendingNew.add(key);
    for (const batch of read(KEYS.fresh, {}).batches || [])
      for (const item of batch.items || []) {
        const k = canon(item?.key);
        if (item?.type === "word" && !item.done?.d0 && map.has(k) && !studied(k)) pendingNew.add(k);
      }
    const cohort = catalog.focusDate === today ? inMap(catalog.cohortKeys) : [];
    const actual = read(KEYS.actual, null);
    const log = read(KEYS.log, {});
    const learnedToday = new Set(inMap([...(actual?.date === today ? actual.keys : []), ...(log[today] || [])]).filter(studied));
    for (const k of inMap(plan.newKeys)) {
      const t = Number(data[k]?.firstLearnedAt);
      if (studied(k) && t && day(t) === today) learnedToday.add(k);
    }
    const ordered = uniq([...cohort, ...(sameDay ? inMap(plan.newKeys) : []), ...pendingNew]);
    plan.newKeys = uniq([...ordered.filter((k) => !studied(k)), ...learnedToday]);
    plan.newAnswered = plan.newKeys.filter((k) => learnedToday.has(k));
    plan.newDone = plan.newKeys.length === plan.newAnswered.length;
    plan.newPlanUnifiedVersion = 2;
    const stillPending = plan.newKeys.filter((k) => !learnedToday.has(k));
    write(KEYS.pending, stillPending);
    write(KEYS.sources, { version: 1, keys: liveKeys, pendingKeys: stillPending });
    if (!(inventory && JSON.stringify(inventory.keys) === JSON.stringify(liveKeys)))
      write(KEYS.inventory, { version: 1, updatedAt: now, keys: liveKeys });

    // ---- context sentences (kept as they are unless the context engine re-plans them)
    if (hooks.contextPlan) hooks.contextPlan(plan);

    // ---- extra words and conjugation
    plan.extraKeys = inMap(plan.extraKeys).filter((k) => data[k]);
    plan.extraAnswered = inMap(plan.extraAnswered).filter((k) => plan.extraKeys.includes(k));
    plan.extraSeenKeys = inMap(plan.extraSeenKeys);
    plan.extraRuns = Math.max(0, Number(plan.extraRuns) || 0);
    plan.extraDone = false;
    plan.freeReviewVersion = 30;
    const grammar = hooks.grammarPlan();
    if (grammar) {
      plan.conjKeys = grammar.items.map((x) => x.key);
      plan.conjAnswered = grammar.items.filter((x) => grammar.progress[x.key].done >= grammar.progress[x.key].total).map((x) => x.key);
      plan.conjDone = grammar.done;
    }
    write(KEYS.plan, plan);
    return plan;
  }

  // ------------------------------------------------------------------ extra words (§4.6)
  function extraCandidates(plan = ensure(), now = Date.now()) {
    return planPolicy.extraWordRows(review.words.dueRows(now), plan, mastered.plan(now).keys || [], (t) => day(t), srs());
  }
  /** Keys of the current extra round, making a new round of 30 when none is pending. */
  function extraRound(now = Date.now()) {
    const plan = ensure(now);
    const rows = extraCandidates(plan, now);
    const eligible = new Set(rows.map((r) => r.key));
    const pending = uniq(plan.extraKeys).filter((k) => eligible.has(k));
    if (!pending.length) {
      plan.extraKeys = planPolicy
        .balance(rows.sort((a, b) => a.next - b.next || b.score - a.score), {
          group: (r) => String(r.item?.ch || r.item?._examUnit || "other"),
          level: (r) => planPolicy.level(srs()[r.key]),
          limit: 30,
        })
        .map((r) => r.key);
      plan.extraAnswered = [];
      plan.extraDone = false;
      plan.freeReviewVersion = 30;
    } else plan.extraKeys = uniq([...plan.extraAnswered, ...pending]);
    write(KEYS.plan, plan);
    return plan;
  }
  /** Close an extra round (the old completion hook). */
  function finishExtraRound(keys, now = Date.now()) {
    if (!keys.length) return;
    const plan = ensure(now);
    plan.extraRuns = (Number(plan.extraRuns) || 0) + 1;
    plan.extraSeenKeys = uniq([...(plan.extraSeenKeys || []), ...keys]);
    plan.extraKeys = [];
    plan.extraAnswered = [];
    plan.extraDone = false;
    plan.freeReviewVersion = 30;
    write(KEYS.plan, plan);
  }
  /** The home number for "추가 단어 30개". */
  function extraWaiting(plan = ensure(), now = Date.now()) {
    const due = review.words.dueRows(now);
    const extra = extraCandidates(plan, now);
    const eligible = new Set(extra.map((r) => r.key));
    const pending = uniq(plan.extraKeys).filter((k) => !plan.extraAnswered.includes(k) && eligible.has(k));
    return { due: due.length, waiting: extra.length, sessionRemaining: pending.length, nextCount: pending.length || Math.min(30, extra.length) };
  }

  // ------------------------------------------------------------------ progress after a grade (§4.5)
  function recordAnswer(kind, key, now = Date.now()) {
    const plan = ensure(now);
    const k = canon(key);
    if (kind === "dailyword") plan.reviewAnswered = uniq([...plan.reviewAnswered, k]);
    else if (kind === "extra50") plan.extraAnswered = uniq([...plan.extraAnswered, k]);
    else if (kind === "dailycontext") plan.contextAnswered = uniq([...(plan.contextAnswered || []), k]);
    else if (kind === "dailynew") plan.newAnswered = plan.newKeys.filter((x) => srs()[x]);
    write(KEYS.plan, plan);
    if (kind === "dailynew") {
      const today = day(now);
      const actual = read(KEYS.actual, null);
      const keys = uniq([...(actual?.date === today ? actual.keys : []), k]);
      write(KEYS.actual, { version: 1, date: today, keys, updatedAt: now });
    }
  }

  /** Distinct new words learned today outside today's class words (roadmap guard). */
  function newWordsToday(classKeys = new Set(), now = Date.now()) {
    const actual = read(KEYS.actual, null);
    if (actual?.date !== day(now)) return 0;
    return uniq(actual.keys).filter((k) => !classKeys.has(k)).length;
  }

  // ------------------------------------------------------------------ summary parts (§4.7)
  function part(keys, answered, map) {
    const list = uniq(keys).filter((k) => map.has(k));
    const done = new Set(answered || []);
    const remaining = list.filter((k) => !done.has(k));
    return { assigned: list.length, answered: list.length - remaining.length, remaining, done: !remaining.length };
  }
  function summary(now = Date.now()) {
    const plan = ensure(now);
    const map = dailyWordMap();
    return {
      date: plan.date,
      word: part(plan.reviewKeys, plan.reviewAnswered, map),
      newlyAdded: part(plan.newKeys, plan.newAnswered, map),
      mastered: mastered.progress(false, now),
      masteredExtra: mastered.progress(true, now),
      extra: extraWaiting(plan, now),
    };
  }

  // ------------------------------------------------------------------ mastered check (§5)
  const mastered = (() => {
    const LIMIT = 30, BASE = 20, TARGET = 15, VERSION = 5;
    const DIRS = ["produce", "recognize"];
    const num = (v) => (Number.isFinite(Number(v)) ? Math.max(0, Number(v)) : 0);
    const hash = Iroha.util.hash;
    const unpadded = (d) => String(d).replace(/-(0)([1-9])(?=-|$)/g, "-$2");
    const todayStr = (now) => unpadded(day(now));
    const stateOf = () => read(KEYS.mastered, null) || { version: 1, history: {} };

    function plan(now = Date.now()) {
      const state = stateOf();
      const words = dailyWordMap();
      const data = srs();
      const date = todayStr(now);
      const midnight = time.seoulMidnight(now);
      state.history = state.history || {};
      const same = state.date === date;
      const upgrade = state.balanceVersion !== VERSION;
      const answered = same ? uniq(state.answered).filter((k) => data[k]) : [];
      const done = new Set(answered);
      const qualified = (k) => {
        const r = data[k], w = words.get(k);
        return !!(
          w && content.scope.allowed(w) && r &&
          String(w.q || w.k || "").trim() && String(w.a || w.m || "").trim() &&
          num(r.interval) >= 14 && (num(r.successStreak) >= 2 || num(r.reps) >= 4) && num(r.lastQuality) >= 3
        );
      };
      const tier = (k) => (review.words.isMastered(data[k]) ? "long" : "settling");
      const chapter = (k) => String(words.get(k)?.ch || words.get(k)?.raw?.ch || 0);
      const hist = (k) => state.history[k] || {};
      const cooldown = (k) => {
        const h = hist(k), a = h.directions?.produce, b = h.directions?.recognize;
        return h.correct === false ? 7 : a?.correct && b?.correct ? (num(a.streak) >= 2 && num(b.streak) >= 2 ? 28 : 21) : h.correct === true ? 7 : 0;
      };
      const eligible = (k) =>
        qualified(k) && num(data[k].nextReviewDate) > now && num(data[k].lastReviewAt) < midnight && now - num(hist(k).at) >= cooldown(k) * DAY;
      // A word with a pending evening-errors row in one direction is not checked in that direction.
      const blocked = new Map();
      for (const row of Object.values(read("jp_evening_errors_v1", {}).records || {})) {
        if (row.family !== "word" || row.status !== "pending") continue;
        const d = row.question?.prompt === "뜻을 보고 일본어를 떠올리세요." ? "produce" : row.question?.prompt === "읽는 법과 뜻을 떠올리세요." ? "recognize" : null;
        if (!d) continue;
        if (!blocked.has(row.sourceKey)) blocked.set(row.sourceKey, new Set());
        blocked.get(row.sourceKey).add(d);
      }
      const can = (k, d) => !blocked.get(k)?.has(d);
      const dirs = {}, tiers = {}, chapterCounts = new Map();
      const tierCounts = { long: 0, settling: 0 };
      const dirCounts = { long: { produce: 0, recognize: 0 }, settling: { produce: 0, recognize: 0 } };
      const selected = [], seen = new Set();
      const storedTier = (k) => (state.tiers?.[k] === "long" ? "long" : state.tiers?.[k] === "settling" ? "settling" : tier(k));
      function add(k, d, t) {
        if (seen.has(k) || selected.length >= Math.max(LIMIT, answered.length)) return;
        seen.add(k);
        selected.push(k);
        tiers[k] = t;
        dirs[k] = d;
        tierCounts[t]++;
        dirCounts[t][d]++;
        chapterCounts.set(chapter(k), (chapterCounts.get(chapter(k)) || 0) + 1);
      }
      for (const k of answered) {
        const d = state.directions?.[k] || hist(k).direction;
        add(k, DIRS.includes(d) ? d : "produce", storedTier(k));
        if (!DIRS.includes(d)) {
          delete dirs[k];
          dirCounts[tiers[k]].produce--;
        }
      }
      if (same)
        for (const k of state.keys || []) {
          const d = state.directions?.[k] === "recognize" ? "recognize" : "produce";
          if (!done.has(k) && words.has(k) && data[k]) add(k, d, storedTier(k));
        }
      const age = (at) => Math.max(0, (now - num(at)) / DAY);
      const skills = read("jp_skill_v1", {});
      function score(k, d) {
        const r = data[k], h = hist(k), dh = h.directions?.[d];
        const other = h.directions?.[d === "produce" ? "recognize" : "produce"];
        const sinceReview = age(r.lastReviewAt || r.lastPracticeAt || now);
        const sinceCheck = h.at ? age(h.at) : sinceReview;
        const sid = k.startsWith("sid:") ? k.split(":")[1] : "";
        const kind = d === "produce" ? "recall" : "meaning";
        const skill = sid ? skills["sk:" + sid + ":" + kind]?.[kind] : null;
        const risk = Math.min(30, 8 * Math.log2(1 + num(r.lapses))) + (num(r.lastQuality) === 3 ? 8 : 0) +
          Math.min(10, num(r.avgResponseMs) / 1000) + (skill ? (16 * num(skill.wrong)) / Math.max(1, num(skill.seen)) : 0);
        const directional = dh ? (dh.correct === false ? 28 : -Math.min(18, 6 * num(dh.streak))) : other ? 18 : 12;
        const slowRecall = num(dh?.responseSamples) > 0 ? Math.min(8, Math.max(0, num(dh.avgResponseMs) / 1000 - 3)) : 0;
        const previousFailure = h.correct === false ? 20 : 0;
        const freshness = h.at ? Math.min(10, sinceCheck / 4) : 12;
        return risk + directional + slowRecall + previousFailure + freshness +
          Math.min(24, (24 * sinceReview) / Math.max(14, num(r.interval))) +
          Math.min(60, (dh?.at ? age(dh.at) : sinceCheck) * 0.6) -
          (h.correct === true && !dh && !other ? 6 : 0);
      }
      let assignedWord = new Set();
      const daily = read(KEYS.plan, {});
      if (unpadded(daily.date || "") === unpadded(date))
        assignedWord = new Set([...(daily.reviewKeys || []), ...(daily.newKeys || []), ...(daily.extraKeys || []), ...(daily.extraSeenKeys || [])]);
      const candidates = [...words.keys()].filter((k) => !seen.has(k) && !assignedWord.has(k) && eligible(k) && DIRS.some((d) => can(k, d)));
      const scores = new Map(candidates.map((k) => [k, { produce: score(k, "produce"), recognize: score(k, "recognize") }]));
      const quotas = { produce: 10, recognize: 5 };
      while ((!same || upgrade) && selected.length < LIMIT && candidates.length) {
        const available = ["long", "settling"].filter((t) => candidates.some((k) => tier(k) === t));
        available.sort((a, b) => Number(tierCounts[a] >= TARGET) - Number(tierCounts[b] >= TARGET) || tierCounts[a] - tierCounts[b]);
        const t = available[0];
        const ds = DIRS.slice().sort(
          (a, b) => Number(dirCounts[t][a] >= quotas[a]) - Number(dirCounts[t][b] >= quotas[b]) || dirCounts[t][a] / quotas[a] - dirCounts[t][b] / quotas[b],
        );
        const d = ds.find((x) => candidates.some((k) => tier(k) === t && can(k, x)));
        let best = -1, bestValue = -Infinity;
        for (let i = 0; i < candidates.length; i++) {
          const k = candidates[i];
          if (tier(k) !== t || !can(k, d)) continue;
          const value = scores.get(k)[d] - 3 * (chapterCounts.get(chapter(k)) || 0) + parseInt(hash(date + "|" + k + "|" + d), 36) / 4294967296;
          if (value > bestValue) {
            best = i;
            bestValue = value;
          }
        }
        if (best < 0) break;
        add(candidates.splice(best, 1)[0], d, t);
      }
      const previousBase = same ? (Array.isArray(state.baseKeys) ? state.baseKeys : state.keys || []) : [];
      const baseKeys = same && previousBase.length ? previousBase.filter((k) => seen.has(k)) : selected.slice(0, BASE);
      const baseSet = new Set(baseKeys);
      Object.assign(state, {
        baseKeys,
        extraKeys: selected.filter((k) => !baseSet.has(k)),
        version: 1,
        srsPolicy: 44,
        balanceVersion: VERSION,
        limit: LIMIT,
        minInterval: 14,
        poolSize: [...words.keys()].filter(qualified).length,
        date,
        keys: selected,
        directions: dirs,
        tiers,
        answered: answered.filter((k) => seen.has(k)),
        failed: ((same && state.failed) || []).filter((k) => done.has(k)),
        shared: ((same && state.shared) || []).filter((k) => seen.has(k)),
      });
      write(KEYS.mastered, state);
      return state;
    }
    function progress(extra = false, now = Date.now()) {
      const p = plan(now);
      const keys = extra ? p.extraKeys || [] : p.baseKeys || p.keys;
      const keySet = new Set(keys), done = new Set(p.answered);
      const remaining = keys.filter((k) => !done.has(k));
      return {
        assigned: keys.length,
        answered: keys.length - remaining.length,
        remaining,
        failed: p.failed.filter((k) => keySet.has(k)).length,
        shared: p.shared.filter((k) => keySet.has(k)).length,
        done: !remaining.length,
      };
    }
    /** Record the result of one check (v46:21982-22060). A pass leaves the schedule untouched;
        a miss sends the word back to relearning. The check and the word record are saved together. */
    function grade(key, quality, responseMs, at = Date.now()) {
      const p = plan(at);
      if (p.answered.includes(key) || !p.keys.includes(key)) return false;
      const miss = Number(quality) < 3;
      p.answered.push(key);
      if (miss) p.failed.push(key);
      const previous = p.history[key] || {};
      const direction = p.directions?.[key] === "recognize" ? "recognize" : "produce";
      const prior = previous.directions?.[direction] || {};
      const timing =
        Number.isFinite(responseMs) && responseMs >= 0 && responseMs <= 120000
          ? {
              lastResponseMs: Math.round(responseMs),
              avgResponseMs: Math.round((Number(prior.responseSamples) > 0 ? Number(prior.avgResponseMs) || 0 : responseMs) * 0.75 + responseMs * 0.25),
              responseSamples: (Number(prior.responseSamples) || 0) + 1,
            }
          : {};
      const outcome = { at, correct: !miss, quality: Number(quality) };
      p.history[key] = {
        ...previous,
        ...outcome,
        direction,
        directions: {
          ...previous.directions,
          [direction]: {
            ...prior,
            ...timing,
            ...outcome,
            streak: miss ? 0 : (Number(prior.streak) || 0) + 1,
            checks: (Number(prior.checks) || 0) + 1,
            failures: (Number(prior.failures) || 0) + (miss ? 1 : 0),
          },
        },
      };
      const all = srs();
      const r = all[key] || {};
      const next = miss
        ? { ...r, ef: 2.5, interval: 0, reps: 0, successStreak: 0, lastQuality: 1, lapses: num(r.lapses) + 1,
            lastReviewAt: at, lastStudied: new Date(at).toDateString(), nextReviewDate: at + 300000, masteredCheckAt: at }
        : { ...r, masteredCheckAt: at, lastPracticeAt: at };
      store.commit([[review.words.KEY, { ...all, [key]: next }], [KEYS.mastered, p]]);
      review.words.reload();
      return true;
    }
    return Object.freeze({ LIMIT, BASE, plan, progress, grade, direction: (key) => (stateOf().directions?.[key] === "recognize" ? "recognize" : "produce") });
  })();

  window.Iroha.wordPlan = Object.freeze({
    KEYS,
    hooks,
    studied,
    dailyWordMap,
    examCatalog,
    ensure,
    extraCandidates,
    extraRound,
    finishExtraRound,
    extraWaiting,
    recordAnswer,
    newWordsToday,
    summary,
    mastered,
  });
})();
