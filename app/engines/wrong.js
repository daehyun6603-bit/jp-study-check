// Wrong review ① session (오답 복습, old evening-errors-runtime). Records live in jp_evening_errors_v1 with the old shape,
// checked by the same validate(), so the old app can still read what this one writes.
// Availability, batch and the per-answer rule are shared with the roadmap through Iroha.examReview.wrong.
// 오늘 틀린 문제 연습 lives in engines/practice.js. Input and order modes are drawn in ui/wrong.js.
(() => {
  "use strict";
  const Iroha = window.Iroha;
  const { store, time, examReview, examView } = Iroha;
  const W = examReview.wrong;
  const KEY = W.KEY;
  const day = (t = Date.now()) => time.seoulDay(t);
  const object = (v) => !!v && typeof v === "object" && !Array.isArray(v),
    finite = (v) => Number.isFinite(v) && v >= 0,
    clone = (v) => structuredClone(v),
    hash = Iroha.util.hash;
  const plain = (value) => String(value ?? "").replace(/<[^>]*>/gu, "").slice(0, 12000);
  const norm = (value) =>
    plain(value)
      .normalize("NFKC")
      .replace(/[ァ-ヶ]/gu, (c) => String.fromCharCode(c.charCodeAt(0) - 96))
      .replace(/[\s。、,.!?！？]/gu, "");
  const part = (t, r = "") => ({ t: plain(t), r: plain(r) }),
    text = (ps) => ps.map((p) => p.t).join("");
  const line = (t, r = "") => ({ speaker: "", parts: [part(t, r)] });
  const unsaved = () => store.storage.status().unsaved;
  function fail() {
    throw Error("통합 오답 기록의 형식을 확인해 주세요. 기존 기록은 유지했어요.");
  }
  // ------------------------------------------------------------------ record check (eve:382-572, as it was)
  function validate(root) {
    if (
      !object(root) ||
      root.version !== 1 ||
      !object(root.records) ||
      !object(root.migration) ||
      Object.keys(root.records).length > 10000
    )
      fail();
    const validQuestion = (q) => {
      if (
        !object(q) ||
        !["choice", "input", "order", "recall"].includes(q.mode) ||
        typeof q.prompt !== "string" ||
        !Array.isArray(q.lines) ||
        !Array.isArray(q.options) ||
        q.options.length > 20 ||
        typeof q.answer !== "string" ||
        typeof q.answerText !== "string" ||
        !Array.isArray(q.translation) ||
        q.translation.some((v) => typeof v !== "string") ||
        typeof q.explanation !== "string" ||
        typeof q.audio !== "string" ||
        typeof q.sensitive !== "boolean" ||
        typeof q.audioFirst !== "boolean" ||
        !Array.isArray(q.chunks) ||
        q.chunks.length > 40 ||
        !Array.isArray(q.orders) ||
        !Array.isArray(q.accepted) ||
        q.accepted.some((v) => typeof v !== "string")
      )
        return false;
      const ps = (values) =>
        Array.isArray(values) &&
        values.length <= 80 &&
        values.every(
          (p) =>
            object(p) &&
            typeof p.t === "string" &&
            typeof p.r === "string" &&
            p.t.length <= 12000 &&
            p.r.length <= 12000,
        );
      if (
        !q.lines.every(
          (l) => object(l) && typeof l.speaker === "string" && ps(l.parts),
        ) ||
        !q.options.every(
          (o) => object(o) && typeof o.id === "string" && ps(o.parts),
        ) ||
        new Set(q.options.map((o) => o.id)).size !== q.options.length ||
        !q.chunks.every(ps) ||
        !q.orders.every(
          (order) =>
            Array.isArray(order) &&
            order.every(
              (i) => Number.isInteger(i) && i >= 0 && i < q.chunks.length,
            ),
        )
      )
        return false;
      if (
        q.mode === "choice" &&
        (q.options.length < 2 || !q.options.some((o) => o.id === q.answer))
      )
        return false;
      if (
        (q.mode === "input" && !q.accepted.length) ||
        (q.mode === "order" &&
          (!q.chunks.length ||
            !Number.isInteger(q.orderLength) ||
            q.orderLength < 1 ||
            q.orderLength > q.chunks.length))
      )
        return false;
      return true;
    };
    for (const [id, r] of Object.entries(root.records))
      if (
        !object(r) ||
        r.id !== id ||
        typeof r.family !== "string" ||
        typeof r.title !== "string" ||
        typeof r.sourceKey !== "string" ||
        !finite(r.firstAt) ||
        !finite(r.lastAt) ||
        !finite(r.resolvedAt) ||
        !Number.isInteger(r.count) ||
        r.count < 1 ||
        !["pending", "done"].includes(r.status) ||
        typeof r.lastEvent !== "string" ||
        typeof r.checkedDay !== "string" ||
        !validQuestion(r.question)
      )
        fail();
    for (const r of Object.values(root.records)) {
      if (
        (r.confirmationAt !== undefined && !finite(r.confirmationAt)) ||
        (r.recheckAfter !== undefined && !finite(r.recheckAfter))
      )
        fail();
      if (
        r.reviewWrongCount !== undefined &&
        (!Number.isInteger(r.reviewWrongCount) || r.reviewWrongCount < 0)
      )
        fail();
      if (
        r.reviewAttempts !== undefined &&
        (!Number.isInteger(r.reviewAttempts) || r.reviewAttempts < 0)
      )
        fail();
      if (
        r.correctStreak !== undefined &&
        (!Number.isInteger(r.correctStreak) ||
          r.correctStreak < 0 ||
          r.correctStreak > 4)
      )
        fail();
    }
    if (root.dailyChecks !== undefined && root.dailyChecks !== null) {
      const d = root.dailyChecks;
      if (
        !object(d) ||
        !/^\d{4}-\d{2}-\d{2}$/.test(d.date) ||
        !object(d.answers) ||
        Object.keys(d.answers).length > 10000 ||
        Object.values(d.answers).some(
          (a) =>
            !object(a) ||
            typeof a.correct !== "boolean" ||
            typeof a.hinted !== "boolean" ||
            !Array.isArray(a.selected) ||
            a.selected.some((v) => typeof v !== "string") ||
            !finite(a.at),
        )
      )
        fail();
    }
    const session = root.session;
    if (session) {
      if (
        !object(session) ||
        typeof session.date !== "string" ||
        !Array.isArray(session.tasks) ||
        session.tasks.length > 10000 ||
        !Number.isInteger(session.index) ||
        session.index < 0 ||
        session.index > session.tasks.length ||
        !object(session.answers) ||
        !object(session.draft)
      )
        fail();
      const seen = new Set();
      for (const task of session.tasks) {
        if (
          !object(task) ||
          typeof task.id !== "string" ||
          seen.has(task.id) ||
          !root.records[task.recordId] ||
          !finite(task.errorAt)
        )
          fail();
        seen.add(task.id);
      }
      for (const [id, a] of Object.entries(session.answers))
        if (
          !seen.has(id) ||
          !object(a) ||
          typeof a.correct !== "boolean" ||
          typeof a.hinted !== "boolean" ||
          !Array.isArray(a.selected) ||
          a.selected.some((v) => typeof v !== "string") ||
          !finite(a.at)
        )
          fail();
      for (let i = 0; i < session.index; i++)
        if (!session.answers[session.tasks[i].id]) fail();
      const d = session.draft;
      if (
        d.taskId !== (session.tasks[session.index]?.id || "complete") ||
        !Array.isArray(d.selected) ||
        d.selected.some((v) => typeof v !== "string") ||
        typeof d.input !== "string" ||
        d.input.length > 12000 ||
        typeof d.hinted !== "boolean" ||
        typeof d.revealed !== "boolean"
      )
        fail();
    }
    return root;
  }

  const emptyDraft = (id) => ({ taskId: id || "complete", selected: [], input: "", hinted: false, revealed: false });
  // ------------------------------------------------------------------ one-time upgrades on read (eve:1100-1178, as they were)
  function reconcileSession(root, session) {
    const before = session.tasks.length;
    session.tasks = session.tasks.filter(
      (t) =>
        session.answers[t.id] ||
        (root.records[t.recordId]?.status === "pending" &&
          root.records[t.recordId].lastAt === t.errorAt),
    );
    const taskId = session.tasks[session.index]?.id || "complete";
    if (session.draft.taskId !== taskId) session.draft = emptyDraft(taskId);
    return before !== session.tasks.length;
  }
  function upgradeOneCorrect(root) {
    let changed = false;
    for (const record of Object.values(root.records)) {
      if (
        record.status !== "pending" ||
        record.confirmationAt ||
        !(record.correctStreak >= 1 || record.lastReviewCorrect === true)
      )
        continue;
      record.status = "done";
      record.correctStreak = 1;
      record.resolvedAt = record.lastReviewAt || record.lastAt || Date.now();
      changed = true;
    }
    if (changed && root.session) {
      const session = root.session;
      // Remove unattempted retries of newly resolved records, retaining history.
      reconcileSession(root, session);
    }
    return changed;
  }
  function normalizeFixedSession(root) {
    const session = root.session;
    if (!session || session.roundPolicy === 1 || session.roundPolicy === 2)
      return false;
    const seen = new Set(
      session.tasks.filter((t) => session.answers[t.id]).map((t) => t.recordId),
    );
    session.tasks = session.tasks.filter((t) => {
      if (session.answers[t.id]) return true;
      const row = root.records[t.recordId];
      if (
        seen.has(t.recordId) ||
        row?.status !== "pending" ||
        row.lastAt !== t.errorAt
      )
        return false;
      seen.add(t.recordId);
      return true;
    });
    const currentId = session.tasks[session.index]?.id || "complete";
    if (session.draft.taskId !== currentId)
      session.draft = emptyDraft(currentId);
    session.roundPolicy = 1;
    session.roundId = "legacy:" + session.date;
    return true;
  }
  function upgradeDrillOrder(root) {
    if (!root.session) return false;
    let changed = false;
    for (const task of root.session.tasks)
      if (!root.session.answers[task.id] && task.drillOrderV2 !== true) {
        task.drillOrderV2 = true;
        changed = true;
      }
    return changed;
  }
  function upgradeWrongCounts(root) {
    let changed = false;
    for (const row of Object.values(root.records))
      if (row.countIncludesReview !== true) {
        row.count += row.reviewWrongCount || 0;
        row.countIncludesReview = true;
        changed = true;
      }
    return changed;
  }

  // ------------------------------------------------------------------ read / write (eve:1179-1214)
  let cacheRaw, cacheState;
  const newRoot = W.newRoot;
  function read() {
    const raw = store.get(KEY);
    if (raw !== null && raw === cacheRaw && cacheState) return clone(cacheState);
    // A missing record is left missing here: the old app imports legacy notes on its first read.
    const state = raw === null ? newRoot() : validate(JSON.parse(raw));
    const changed = [upgradeOneCorrect(state), normalizeFixedSession(state), upgradeDrillOrder(state), upgradeWrongCounts(state)];
    if (raw !== null && changed.some(Boolean)) {
      write(state);
      return clone(state);
    }
    cacheRaw = raw;
    cacheState = clone(state);
    return state;
  }
  function write(state) {
    if (unsaved()) throw Error("미저장 기록을 먼저 다시 저장해 주세요.");
    validate(state);
    const raw = JSON.stringify(state);
    if (raw.length > 4800000) throw Error("오답 기록을 저장할 공간이 부족해요. 백업과 저장 상태를 확인해 주세요.");
    if (store.get(KEY) !== raw) store.set(KEY, raw);
    cacheRaw = raw;
    cacheState = clone(state);
    if (unsaved()) throw Error("오답 기록이 아직 저장되지 않았어요. 다시 저장한 뒤 이어가 주세요.");
  }

  // ------------------------------------------------------------------ filters and labels (eve:311-370)
  const dueDateFormat = new Intl.DateTimeFormat("ko-KR", { timeZone: "Asia/Seoul", month: "long", day: "numeric" });
  const dueTimeFormat = new Intl.DateTimeFormat("ko-KR", { timeZone: "Asia/Seoul", hour: "numeric", minute: "2-digit", hour12: true });
  function dueLabel(at, now = Date.now()) {
    const dueDay = day(at);
    const date = dueDay === day(now) ? "오늘" : dueDay === day(now + 86400000) ? "내일" : dueDateFormat.format(at);
    const midnight = (at + 9 * 3600000) % 86400000 === 0;
    return date + " " + (midnight ? "0시" : dueTimeFormat.format(at));
  }
  const reviewGroup = (family) =>
    family === "word" ? "word"
      : family === "exam-listening" || family === "listening" ? "listening"
      : family === "exam-reading" ? "reading"
      : family === "kanji-reading" ? "kanji"
      : family === "grammar" ? "grammar"
      : "other";
  const FILTERS = Object.freeze([
    { id: "all", name: "전체 오답", description: "모든 유형" },
    { id: "retry", name: "재오답 복습", description: "이전 복습에서 다시 틀린 문제" },
    { id: "listening", name: "청해 오답", description: "듣기·보기 선택" },
    { id: "reading", name: "독해 오답", description: "지문·해설" },
    { id: "kanji", name: "한자 오답", description: "한자 카드 오답으로 만든 예문 · 단어 읽기 오답" },
    { id: "grammar", name: "문법 오답", description: "문법·활용" },
    { id: "other", name: "기타 오답", description: "예문·회화·응용" },
  ]);
  const matchesFilter = (row, filter) =>
    filter === "all" || (filter === "retry" ? W.isRetryRow(row) : reviewGroup(row.family) === filter);

  // ------------------------------------------------------------------ textbook descriptor (eve:761-870)
  const emptyQuestion = () => ({
    mode: "recall", prompt: "정답을 떠올린 뒤 확인하세요.", lines: [], options: [], answer: "", answerText: "",
    translation: [], explanation: "", audio: "", sensitive: false, audioFirst: false, chunks: [], orders: [],
    accepted: [], orderLength: 0, looseOrder: false, image: null,
  });
  function sourceOf(unit, id) {
    const row = examReview.inventory().find((r) => r.key === unit);
    return { row, source: row?.questions.find((q) => String(q.id) === String(id)) };
  }
  function choiceQuestion(q, values, answer) {
    const unique = [...new Set(values.map(plain).filter(Boolean))];
    const idx = unique.findIndex((value) => norm(value) === norm(answer));
    if (unique.length >= 2 && idx >= 0) {
      q.mode = "choice";
      q.options = unique.map((value, index) => ({ id: String(index), parts: [part(value)] }));
      q.answer = String(idx);
      q.answerText = unique[idx];
    }
    return q;
  }
  function examDescriptor(unit, id, options = null) {
    const { row, source } = sourceOf(unit, id);
    if (!source) return null;
    const q = emptyQuestion();
    q.prompt = plain(source.prompt || "사진 장면에 맞는 표현을 고르세요.");
    q.translation = [plain(source.ko || "")];
    q.explanation = plain(source.evidence || "");
    q.audio = plain(source.reading || source.full || "");
    if (source.choices) {
      q.mode = "choice";
      q.options = source.choices.map((o, i) => ({ id: String(i), parts: [part(o.full || o.text || o.label || "", o.reading || "")] }));
      q.answer = String(source.correct);
      q.answerText =
        source.kind === "error"
          ? String.fromCharCode(65 + source.correct) + " · " + plain(source.correction || source.choices[source.correct]?.full || "")
          : text(q.options[source.correct]?.parts || []);
      if (source.kind === "response") q.lines = [line(source.blankFull || source.full, source.blankReading || source.reading)];
      else if (source.kind === "blank") q.lines = [line(source.full, source.reading || source.studyReading || "")];
      else if (source.kind && source.segments)
        q.lines = [{
          speaker: "",
          parts: source.segments.map((p, i) =>
            typeof p === "string"
              ? part(p, source.segmentReadings?.[i] || "")
              : {
                  ...part(p.text || p.t || "", source.segmentReadings?.[i] || ""),
                  label: p.label || "",
                  hideReading: examView.isReadingQuestion(source),
                  ...(p.wholeSentence === true ? { wholeSentence: true } : {}),
                },
          ),
        }];
      else if (source.kind) q.lines = [line(source.studyFull || source.full, source.studyReading || source.reading)];
      q.sensitive = !!source.kind;
      q.readingQuestion = examView.isReadingQuestion(source);
      if (!source.kind) {
        q.image = { unit, id: String(id) };
        q.prompt = "사진을 보고 알맞은 문장을 고르세요.";
        q.audio = q.options.map((o) => o.parts.map((p) => p.r || p.t).join("")).join("。");
      }
    } else {
      q.prompt = "문장을 듣고 빈칸에 들어갈 표현을 확인하세요.";
      q.audioFirst = false;
      q.lines = [line(examView.examListeningBlank(source), source.blankReading || "")];
      const opts = options || [];
      const correct = opts.find((o) => o.id === source.id);
      const answer = (correct ? correct.answers || [] : source.answers || []).map((a) => a[0]).join(" / ");
      q.answerText = answer;
      choiceQuestion(q, opts.map((o) => (o.answers || []).map((a) => a[0]).join(" / ")), answer);
      const readings = new Map();
      for (const option of opts) {
        const pairs = option.answers || [],
          written = pairs.map((a) => a[0]).join(" / "),
          sound = pairs.map((a) => a[1]).join(" / ");
        if (!written || !sound) continue;
        if (!readings.has(written)) readings.set(written, new Set());
        readings.get(written).add(sound);
      }
      for (const option of q.options)
        for (const p of option.parts) {
          const sounds = readings.get(p.t);
          if (!p.r && sounds?.size === 1) p.r = [...sounds][0];
        }
    }
    return {
      id: "exam:" + unit + ":" + id,
      family: row.section === "reading" ? "exam-reading" : "exam-listening",
      title: row.section === "reading" ? "교재 독해" : "교재 청해",
      sourceKey: unit + ":" + id,
      question: q,
    };
  }
  const splitKey = (key) => {
    const p = key.lastIndexOf(":");
    return [key.slice(0, p), key.slice(p + 1)];
  };
  /** The question as shown (eve:1986-2050). Stored ids and answers are never changed. */
  function reviewQuestion(row) {
    const touchOnly = (q) => {
      if (q?.mode !== "input") return q;
      const options = Array.isArray(q.options) ? q.options : [];
      if (options.length >= 2 && options.some((o) => o.id === q.answer)) return { ...q, mode: "choice" };
      return { ...q, mode: "recall", sensitive: true };
    };
    if (row.family === "transfer-grammar") return touchOnly(row.question);
    if (row.family === "exam-reading") {
      const [unit, id] = splitKey(row.sourceKey);
      const fresh = examDescriptor(unit, id)?.question;
      if (fresh) {
        const old = row.question;
        const { source } = sourceOf(unit, id);
        const options = old.options.map((opt) => {
          const n = Number(opt.id), candidate = source?.choices?.[n];
          if (!candidate || !Number.isInteger(n) || n < 0 || candidate.full !== text(opt.parts)) return opt;
          return { ...opt, parts: [part(candidate.full, candidate.reading || "")] };
        });
        return touchOnly({
          ...old,
          options,
          lines: fresh.lines?.length ? fresh.lines : old.lines,
          prompt: fresh.prompt || old.prompt,
          readingQuestion: fresh.readingQuestion,
          answerText: fresh.answerText || old.answerText,
          ...(source?.studyFull ? { studyFull: source.studyFull, studyReading: source.studyReading || source.reading || "" } : {}),
        });
      }
    }
    if (row.family === "exam-listening" && window.Iroha.recorded) {
      const [unit, id] = splitKey(row.sourceKey);
      return touchOnly(window.Iroha.recorded.refreshQuestion(unit, id, row.question));
    }
    return touchOnly(row.question);
  }
  /** Option order: drills shuffle by task (v46 examDrillOrder), others by a fixed hash (eve:2051-2059). */
  function reviewOptions(row, task, q) {
    if (row.family.startsWith("exam-")) {
      const [unit, id] = splitKey(row.sourceKey);
      const { source } = sourceOf(unit, id);
      if (source?.kind === "drill" && task.drillOrderV2) return examView.examDrillOrder(q.options, task.id);
      if (source) return q.options;
    }
    return q.options.slice().sort((a, b) => parseInt(hash(task.id + "|" + b.id), 36) - parseInt(hash(task.id + "|" + a.id), 36));
  }

  // ------------------------------------------------------------------ session (eve:1671-1775, 2802-3000)
  function availability(root = read(), now = Date.now()) {
    return W.availability(root, now);
  }
  function start(filter) {
    if (!FILTERS.some((f) => f.id === filter)) throw Error("지원하지 않는 오답 유형이에요.");
    if (unsaved()) throw Error("미저장 기록을 먼저 다시 저장해 주세요.");
    const root = read();
    const rows = W.batch(root, (row) => matchesFilter(row, filter), W.availability(root)).rows;
    if (!rows.length) return false;
    const session = {
      date: day(),
      filter,
      roundPolicy: 2,
      roundId: Date.now().toString(36) + ":" + Math.random().toString(36).slice(2),
      tasks: [],
      index: 0,
      answers: {},
      draft: emptyDraft(),
    };
    session.tasks = rows.map((row) => ({
      id: row.id + ":" + row.lastAt + ":round:" + session.roundId,
      recordId: row.id,
      errorAt: row.lastAt,
      drillOrderV2: true,
    }));
    session.draft = emptyDraft(session.tasks[0]?.id);
    root.session = session;
    write(root);
    return true;
  }
  function current(root = read()) {
    const session = root.session;
    if (!session || session.date !== day()) throw Error("날짜가 바뀌었어요. 홈의 오답 복습에서 다시 시작해 주세요.");
    const task = session.tasks[session.index];
    return { root, session, task, row: task && root.records[task.recordId], draft: session.draft };
  }
  /** Change the draft of the current unanswered task. */
  function patch(fn) {
    if (unsaved()) throw Error("미저장 기록을 먼저 다시 저장해 주세요.");
    const s = current();
    if (!s.task || s.session.answers[s.task.id]) return false;
    fn(s.draft, s);
    write(s.root);
    return true;
  }
  /** Grade the current task (eve:2839-2980). action: "check" | "unknown" | "self-good" | "self-wrong" | "self-partial". */
  function grade(action) {
    if (unsaved()) throw Error("미저장 기록을 먼저 다시 저장해 주세요.");
    const { root, session, task, row, draft } = current();
    if (!task || session.answers[task.id] || row.family === "word") return null;
    const q = reviewQuestion(row);
    let correct = false;
    let selected = [...draft.selected];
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
    session.answers[task.id] = result;
    W.applyGrade(root, task, result, session.answers);
    // Fixed round: a miss stays pending for another day. Recall answers move on at once.
    if (q.mode === "recall" && ["self-good", "self-wrong", "self-partial"].includes(action)) {
      session.index++;
      session.draft = emptyDraft(session.tasks[session.index]?.id);
    }
    write(root);
    return result;
  }
  function next() {
    if (unsaved()) throw Error("미저장 기록을 먼저 다시 저장해 주세요.");
    const s = current();
    const { session, task } = s;
    if (!task || !session.answers[task.id]) return false;
    session.index++;
    session.draft = emptyDraft(session.tasks[session.index]?.id);
    write(s.root);
    return true;
  }
  /** Numbers for the completion card (eve:2432-2474). */
  function result(root = read()) {
    const session = root.session, latest = new Map();
    for (const task of session?.tasks || []) {
      const answer = session.answers[task.id];
      if (answer) latest.set(task.recordId, { task, answer });
    }
    const total = new Set((session?.tasks || []).map((t) => t.recordId)).size;
    const solved = [...latest.values()].filter(
      ({ task, answer }) => answer.correct && root.records[task.recordId]?.status === "done" && root.records[task.recordId].lastAt === task.errorAt,
    ).length;
    const repeated = [...latest.values()].filter(({ answer }) => !answer.correct).length;
    const a = W.availability(root);
    return { complete: latest.size, total, solved, repeated, next: a.ready.length, waiting: a.waiting };
  }

  // A textbook miss becomes a record through this descriptor (eve:1439, set for the question screens).
  examReview.hooks.onMiss = (unit, id, options) => examDescriptor(unit, id, options);

  Iroha.wrong = Object.freeze({
    KEY, FILTERS, read, validate, availability, start, current, patch, grade, next, result,
    reviewQuestion, reviewOptions, examDescriptor, sourceOf, splitKey, reviewGroup, matchesFilter, dueLabel, emptyDraft,
  });
})();
