// 오늘 틀린 문제 연습 (old evening-errors-runtime eve:40-330, 1750-1772, 2475-2680, 2890-2910).
// Practice only: it never changes jp_evening_errors_v1 records, schedules or daily counts.
// State lives in jp_today_wrong_practice_v1 with the old shape, so the old app can read it:
//   { version:1, date, words:{key:at}, misses:{id:n}, cleared:[id], tried:[id], prev:{date, misses},
//     seq, tasks:[{id, recordId, errorAt}], index, answers:{taskId:result}, draft }
// A miss here counts toward tomorrow's wrong review order (exam-review.js practiceBoost reads prev.misses).
// 하루 1바퀴: a question tried once today does not come back today.
(() => {
  "use strict";
  const Iroha = window.Iroha;
  const { store, time, content, wrong } = Iroha;
  const KEY = "jp_today_wrong_practice_v1";
  const day = (t = Date.now()) => time.seoulDay(t);
  const object = (v) => !!v && typeof v === "object" && !Array.isArray(v);
  const unsaved = () => store.storage.status().unsaved;
  const plain = (v) => String(v ?? "").replace(/<[^>]*>/gu, "").slice(0, 12000);
  const strings = (v) => (Array.isArray(v) ? v.filter((x) => typeof x === "string") : []);
  const emptyDraft = wrong.emptyDraft;

  function fresh(date, prev) {
    return { version: 1, date, words: {}, misses: {}, cleared: [], tried: [], prev: prev || { date: "", misses: {} }, seq: 0, tasks: [], index: 0, answers: {}, draft: emptyDraft() };
  }
  /** Today's state. A new day starts fresh and keeps yesterday's misses as prev (eve:70-130). */
  function read() {
    const today = day();
    const s = store.parseJSON(store.get(KEY), null);
    if (!object(s) || s.version !== 1 || typeof s.date !== "string") return fresh(today, null);
    const misses = object(s.misses) ? s.misses : {};
    if (s.date !== today) {
      const had = Object.keys(misses).length;
      return fresh(today, had ? { date: s.date, misses } : object(s.prev) && object(s.prev.misses) ? s.prev : null);
    }
    s.words = object(s.words) ? s.words : {};
    s.misses = misses;
    s.cleared = strings(s.cleared);
    s.tried = strings(s.tried);
    s.prev = object(s.prev) && object(s.prev.misses) ? s.prev : { date: "", misses: {} };
    s.tasks = Array.isArray(s.tasks) ? s.tasks.filter((t) => object(t) && typeof t.id === "string" && typeof t.recordId === "string") : [];
    s.answers = object(s.answers) ? s.answers : {};
    s.seq = Number(s.seq) || 0;
    s.index = Number.isInteger(s.index) && s.index >= 0 ? Math.min(s.index, s.tasks.length) : 0;
    if (!object(s.draft) || s.draft.taskId !== (s.tasks[s.index]?.id || "complete")) s.draft = emptyDraft(s.tasks[s.index]?.id);
    if (!Array.isArray(s.draft.selected)) s.draft.selected = [];
    return s;
  }
  function write(s) {
    if (unsaved()) throw Error("미저장 기록을 먼저 다시 저장해 주세요.");
    const raw = JSON.stringify(s);
    if (raw.length > 2000000) throw Error("연습 기록이 너무 커요.");
    if (store.get(KEY) !== raw) store.set(KEY, raw);
  }

  // ------------------------------------------------------------------ words missed today
  let mapCache = null;
  function words() {
    if (mapCache && Date.now() - mapCache.at < 30000) return mapCache.map;
    let map = new Map();
    try {
      map = content.wordMap(content.combinedWords());
    } catch {}
    mapCache = { at: Date.now(), map };
    return map;
  }
  const srs = () => {
    try {
      return Iroha.review.words.data() || {};
    } catch {
      return {};
    }
  };
  /** Words graded 1 or 2 today in jp_srs_v6, plus those captured as they happened (eve:160-185). */
  function todayWordMisses(state) {
    const today = day();
    const out = new Map(Object.entries(state.words || {}).filter(([, at]) => day(Number(at)) === today).map(([k, at]) => [k, Number(at)]));
    for (const [key, r] of Object.entries(srs())) {
      const q = Number(r?.lastQuality), at = Number(r?.lastReviewAt);
      if ((q === 1 || q === 2) && at > 0 && day(at) === today && !out.has(key)) out.set(key, at);
    }
    return out;
  }
  /** A word as a recall question: see the word, recall its meaning (old studyDescriptor, family "word"). */
  function wordRow(id, state) {
    if (!id.startsWith("wordp:")) return null;
    const key = id.slice(6), raw = words().get(key);
    if (!raw) return null;
    const answer = plain(raw.a || raw.m || "");
    if (!answer) return null;
    const at = Number(state?.words?.[key]) || Number(srs()[key]?.lastReviewAt) || Date.now();
    const front = plain(raw.q || raw.k || raw.j || "");
    const question = {
      mode: "recall", prompt: "뜻을 떠올려 보세요.", lines: [{ speaker: "", parts: [{ t: front, r: plain(raw.h || "") }] }],
      options: [], answer: "", answerText: answer, translation: [], explanation: plain(raw.explanation || ""),
      audio: plain(raw.h || raw.q || ""), sensitive: false, audioFirst: false, chunks: [], orders: [], accepted: [],
      orderLength: 0, looseOrder: false, image: null,
    };
    return { id, family: "word", title: "단어", sourceKey: key, question, lastAt: at, firstAt: at, count: 1, status: "pending", practiceWord: true };
  }
  const rowFor = (root, id, state) => root.records[id] || wordRow(id, state);
  /** Today's misses: records missed or re-missed today, then today's word misses (eve:214-232). */
  function todayRows(root = wrong.read(), state = read()) {
    const today = day(), cleared = new Set(state.cleared);
    const rows = Object.values(root.records).filter(
      (r) =>
        r.family !== "word" &&
        ((Number(r.lastAt) > 0 && day(r.lastAt) === today) ||
          (Number(r.lastReviewAt) > 0 && r.lastReviewCorrect === false && day(r.lastReviewAt) === today)),
    );
    const map = words();
    for (const [key] of todayWordMisses(state)) {
      if (!map.has(key)) continue;
      const row = wordRow("wordp:" + key, state);
      if (row) rows.push(row);
    }
    return rows.map((row) => ({ row, cleared: cleared.has(row.id) }));
  }
  function counts() {
    try {
      const state = read(), tried = new Set(state.tried), rows = todayRows(wrong.read(), state);
      return { total: rows.length, left: rows.filter((x) => !x.cleared && !tried.has(x.row.id)).length, tried: tried.size };
    } catch {
      return { total: 0, left: 0, tried: 0 };
    }
  }

  // Word misses are captured as they happen, so a word answered right later today still counts (eve:233-290).
  const capture = [];
  let captureTimer = 0;
  function flush() {
    captureTimer = 0;
    if (!capture.length) return;
    if (unsaved()) {
      captureTimer = setTimeout(flush, 3000);
      return;
    }
    try {
      const s = read();
      let changed = false;
      for (const { key, at } of capture.splice(0)) {
        if (day(at) !== s.date) continue;
        if (Number(s.words[key]) !== at) {
          s.words[key] = at;
          changed = true;
        }
        const i = s.cleared.indexOf("wordp:" + key);
        if (i >= 0) {
          s.cleared.splice(i, 1);
          changed = true;
        }
      }
      if (changed) {
        write(s);
        document.dispatchEvent(new Event("iroha-home-updated"));
      }
    } catch (error) {
      console.warn("오늘 틀린 단어를 기록하지 못했어요", error);
    }
  }
  window.addEventListener("study-sync-local-write", (event) => {
    const d = event.detail;
    if (!d || d.key !== "jp_srs_v6" || window.__studyApplyingRemote || d.previous === d.value) return;
    try {
      const before = JSON.parse(d.previous || "{}"), after = JSON.parse(d.value || "{}"), now = Date.now();
      for (const [key, r] of Object.entries(after || {})) {
        const q = Number(r?.lastQuality), at = Number(r?.lastReviewAt);
        if ((q === 1 || q === 2) && at > 0 && Math.abs(now - at) < 120000 && Number(before?.[key]?.lastReviewAt) !== at) capture.push({ key, at });
      }
      if (capture.length && !captureTimer) captureTimer = setTimeout(flush, 50);
    } catch {}
  });

  // ------------------------------------------------------------------ session
  /** Start or resume today's round. Returns "" when started, or the reason it could not (eve:2497-2600). */
  function start() {
    if (unsaved()) throw Error("미저장 기록을 먼저 다시 저장해 주세요.");
    const root = wrong.read(), s = read();
    const tried = new Set(s.tried);
    const all = todayRows(root, s);
    const open = all.filter((x) => !x.cleared && !tried.has(x.row.id));
    const openIds = new Set(open.map((x) => x.row.id));
    // Resume only when the rest of the list is exactly what home shows as left.
    const rest = s.tasks.slice(s.index).map((t) => t.recordId);
    const resumable = s.index < s.tasks.length && rest.every((id) => rowFor(root, id, s) && openIds.has(id)) && new Set(rest).size === openIds.size;
    if (resumable) return "";
    const rows = open
      .map((x) => x.row)
      .sort((a, b) => (Number(s.misses[b.id]) || 0) - (Number(s.misses[a.id]) || 0) || a.lastAt - b.lastAt || a.id.localeCompare(b.id));
    if (!rows.length)
      return tried.size
        ? "오늘 연습은 1바퀴 다 했어요. 틀린 건 내일 오답 복습에 먼저 나와요."
        : all.length
          ? "오늘 틀린 문제를 연습에서 모두 맞혔어요."
          : "오늘 틀린 문제가 아직 없어요.";
    s.seq = (s.seq || 0) + 1;
    s.tasks = rows.map((row) => ({ id: "practice:" + row.id + ":s" + s.seq, recordId: row.id, errorAt: row.lastAt, drillOrderV2: true }));
    s.index = 0;
    s.answers = {};
    s.draft = emptyDraft(s.tasks[0].id);
    write(s);
    return "";
  }
  function current(root = wrong.read()) {
    const s = read();
    // A question whose source is gone (a word left the scope) is passed over.
    let skipped = false;
    while (s.tasks[s.index] && !rowFor(root, s.tasks[s.index].recordId, s)) {
      s.index++;
      skipped = true;
    }
    if (skipped) {
      s.draft = emptyDraft(s.tasks[s.index]?.id);
      if (!unsaved()) write(s);
    }
    const task = s.tasks[s.index];
    return { root, session: s, task, row: task && rowFor(root, task.recordId, s), draft: s.draft, practice: true };
  }
  function patch(fn) {
    const c = current();
    if (!c.task || c.session.answers[c.task.id]) return false;
    fn(c.draft, c);
    write(c.session);
    return true;
  }
  /** Grade without touching wrong records (eve:2890-2910). */
  function grade(action) {
    const { session: s, task, row, draft } = current();
    if (!task || !row || s.answers[task.id]) return null;
    const q = wrong.reviewQuestion(row);
    const norm = (v) => plain(v).normalize("NFKC").replace(/[ァ-ヶ]/gu, (c) => String.fromCharCode(c.charCodeAt(0) - 96)).replace(/[\s。、,.!?！？]/gu, "");
    let correct = false, selected = [...draft.selected];
    if (action === "self-good") {
      if (q.mode !== "recall" || !draft.revealed) return null;
      correct = true;
    } else if (action === "self-wrong" || action === "self-partial") {
      if (q.mode !== "recall" || !draft.revealed) return null;
      if (action === "self-partial") draft.hinted = true;
    } else if (action !== "unknown") {
      if (q.mode === "choice") {
        if (!q.options.some((o) => o.id === selected[0])) return null;
        correct = selected[0] === q.answer;
      } else if (q.mode === "input") {
        selected = [draft.input];
        if (!draft.input.trim()) return null;
        correct = q.accepted.some((v) => norm(v) === norm(draft.input));
      } else if (q.mode === "order") {
        if (selected.length !== q.orderLength) return null;
        const order = selected.map(Number);
        correct = q.looseOrder
          ? order.length === q.chunks.length && order.every((v, i) => v === i)
          : q.orders.some((e) => e.length === order.length && e.every((v, i) => v === order[i]));
      } else return null;
    }
    const result = { correct, hinted: draft.hinted, selected, at: Date.now() };
    s.answers[task.id] = result;
    if (!s.tried.includes(row.id)) s.tried.push(row.id);
    if (correct) {
      if (!s.cleared.includes(row.id)) s.cleared.push(row.id);
    } else s.misses[row.id] = (Number(s.misses[row.id]) || 0) + 1;
    if (q.mode === "recall" && ["self-good", "self-wrong", "self-partial"].includes(action)) {
      s.index++;
      s.draft = emptyDraft(s.tasks[s.index]?.id);
    }
    write(s);
    return result;
  }
  function next() {
    const s = read(), task = s.tasks[s.index];
    if (!task || !s.answers[task.id]) return false;
    s.index++;
    s.draft = emptyDraft(s.tasks[s.index]?.id);
    write(s);
    return true;
  }
  /** Numbers for the completion card (eve:2602-2640). */
  function result() {
    const s = read(), tried = new Set(s.tried);
    const left = todayRows(wrong.read(), s).filter((x) => !x.cleared && !tried.has(x.row.id)).length;
    const misses = Object.values(s.misses).map(Number).filter((n) => n > 0);
    return { left, hard: misses.length, missed: misses.reduce((a, n) => a + n, 0) };
  }

  Iroha.practice = Object.freeze({ KEY, read, counts, todayRows, start, current, patch, grade, next, result });
})();
