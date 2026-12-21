// 교재 청해·독해 복습 screen (#screen-exam). Same session as the old home review (daily-20-ui openExamReviewHome):
// the day's fixed review rows of one section, graded through Iroha.examReview.grade (ladder, ledger, 오답 capture).
// Options follow old makeQOptions (v46:12239 blank listening, v46:22579 choices); the listen-first gate follows v46:19073-19222.
(() => {
  "use strict";
  const Iroha = window.Iroha;
  const { examReview: E, examView, reading, store } = Iroha;
  const esc = (v) => reading.escapeHTML(String(v ?? ""));
  const toast = (m, ms) => Iroha.ui.showToast(m, ms);
  const $ = (id) => document.getElementById(id);
  const LETTERS = "ABCD";
  const NAMES = { listening: "청해", reading: "독해" };
  const LISTEN_FIRST_KEY = "jp_exam_listen_first_v1";
  const PRACTICE_KEY = "jp_exam_practice_v1";
  const PRACTICE_DAY_KEY = "jp_exam_practice_day_v1";
  const PRACTICE_DAILY = 20;
  let session = null;
  let autoTimer = 0;

  const listenFirst = () => store.get(LISTEN_FIRST_KEY, "on") !== "off";
  const unsaved = () => !!store.storage?.status?.().unsaved;
  const unitOf = (key) => E.inventory().find((u) => u.key === key);
  const sourceOf = (unit, id) => unit?.questions.find((q) => String(q.id) === String(id)) || null;
  const shuffle = (list) => Iroha.util.shuffled(list);
  const answerText = (o) => (o.answers || []).map((a) => a[0]).join(" / ");
  const setView = (v) => {
    if (window.app?.exam) window.app.exam.view = v;
  };
  const isDrill = (unit, q) => unit.section === "reading" && q?.kind === "drill";
  /** Old progressFor(unit): questions answered at least once (attempted or with a review record), drills left out. */
  function progressFor(unit) {
    const data = E.book(unit.key);
    const qs = unit.questions.filter((q) => !isDrill(unit, q));
    const seen = new Set(data.progress.attempted.map(Number));
    for (const id of Object.keys(data.qSrs)) seen.add(Number(id));
    const done = qs.filter((q) => seen.has(Number(q.id))).map((q) => Number(q.id));
    return { total: qs.length, done: done.length, ids: done, complete: qs.length > 0 && done.length >= qs.length };
  }
  /** Old randomQuestionOrder (v46:12210): 24 shuffles, fewest source neighbours side by side. */
  function randomOrder(unit, ids, previous = []) {
    if (ids.length < 2) return ids.slice();
    const pos = new Map(unit.questions.map((q, i) => [Number(q.id), i]));
    const prev = previous.filter((x) => ids.includes(x));
    let best = ids.slice(),
      score = Infinity;
    for (let k = 0; k < 24; k++) {
      const o = shuffle(ids);
      const sc = 10 * o.slice(1).reduce((t, n, r) => t + (Math.abs(pos.get(n) - pos.get(o[r])) === 1 ? 1 : 0), 0) + o.reduce((t, n, r) => t + (prev[r] === n ? 1 : 0), 0);
      if (sc < score) {
        best = o;
        score = sc;
        if (sc === 0) break;
      }
    }
    return best;
  }

  // ------------------------------------------------------------------ options (old makeQOptions)
  function makeOptions(unit, q) {
    if (Array.isArray(q.choices) && q.choices.length) {
      let options = q.choices.map((c, n) => ({
        id: n === q.correct ? q.id : -(10 * q.id + n + 1),
        answers: [[c.full, c.reading || ""]],
        choiceIndex: n,
        full: c.full,
        reading: c.reading || "",
        ko: c.ko || "",
        why: c.why || "",
      }));
      if (q.kind === "drill") options = shuffle(options);
      return options;
    }
    const same = unit.questions.filter((t) => t.id !== q.id && t.group === q.group && t.answers?.length === q.answers.length);
    const any = unit.questions.filter((t) => t.id !== q.id && t.answers?.length === q.answers.length);
    const picked = [q];
    const has = (o) => picked.some((t) => answerText(t) === answerText(o));
    for (const t of shuffle(same)) if (picked.length < 4 && !has(t)) picked.push(t);
    for (const [i, answers] of (q.distractors || []).entries()) {
      const o = { id: "distractor-" + q.id + "-" + i, answers };
      if (picked.length < 4 && !has(o)) picked.push(o);
    }
    for (const t of shuffle(any)) if (picked.length < 4 && !has(t)) picked.push(t);
    return shuffle(picked.slice(0, 4).map((t) => ({ id: t.id, answers: t.answers })));
  }

  // ------------------------------------------------------------------ text
  function optionHTML(q, o, conceal) {
    if (o.full !== undefined)
      return examView.examChoiceMarkup(q, o, () => reading.furigana(o.full, o.reading), conceal);
    const ans = o.answers || [];
    if (ans.length < 2) return ans.map((a) => reading.furigana(a[0], a[1])).join("");
    // One answer per gap: "① ひどく ② 医者", numbered like the gaps in the sentence (app/core/blanks.js).
    return Iroha.blanks.answerHTML(ans.map((a) => a[0]).join(" / "), ans.map((a) => a[1] || "").join(" / "), (t, r) => reading.furigana(t, r));
  }

  // ------------------------------------------------------------------ audio
  function stopAudio() {
    clearTimeout(autoTimer);
    try {
      window.IROHA_RECORDED_AUDIO?.stop?.();
    } catch {}
    Iroha.audio.stop();
  }
  function questionSpeech(q) {
    if (Array.isArray(q.choices) && !q.kind)
      return q.choices.map((c, i) => ["いちばん", "にばん", "さんばん", "よんばん"][i] + "。" + (c.reading || c.full)).join("。 ");
    return q.tts || q.full || q.reading;
  }
  function speakQuestion() {
    const cur = current();
    if (!cur || cur.section !== "listening") return Promise.resolve({ ok: false });
    clearTimeout(autoTimer);
    const q = cur.q;
    let played = null;
    if (q.audioRef && Iroha.recorded?.has(q.audioRef)) {
      try {
        played = Iroha.recorded.playStudy(q.audioRef, "review", document.querySelector("#screen-exam [data-exam='audio']"));
      } catch {}
    }
    const token = cur.key;
    return Promise.resolve(played || Iroha.audio.media.speak(questionSpeech(q), Iroha.ui.settings?.listenRate?.() || 0.8)).then((r) => {
      const now = current();
      if (now && now.key === token && !now.answered && r?.ok !== false && listenFirst() && !now.revealed) {
        now.revealed = true;
        render();
      }
      return r;
    });
  }
  /** One answer choice again: the recorded A–D segment when there is one, else the device voice (old speakChoice). */
  function speakChoice(index, control) {
    const cur = current();
    if (!cur || !Number.isInteger(index)) return;
    clearTimeout(autoTimer);
    const q = cur.q, range = q.audioChoiceRanges?.[index];
    if (q.audioRef && range && Iroha.recorded?.has(q.audioRef)) return Iroha.recorded.play(q.audioRef, range, { control, choiceIndex: index });
    const c = q.choices?.[index];
    if (c) return Iroha.audio.media.speak(c.tts || c.reading || c.full, Iroha.ui.settings?.listenRate?.() || 0.8);
  }
  function scheduleAuto() {
    clearTimeout(autoTimer);
    const cur = current();
    if (!cur || cur.section !== "listening" || cur.answered || cur.q.audioRef) return;
    const key = cur.key;
    autoTimer = setTimeout(() => {
      if (document.hidden || !$("screen-exam")?.classList.contains("active")) return;
      const now = current();
      if (now && now.key === key && !now.answered) speakQuestion();
    }, 3000);
  }

  // ------------------------------------------------------------------ session
  function current() {
    if (!session || session.idx >= session.rows.length) return null;
    const row = session.rows[session.idx];
    if (!session.current || session.current.key !== row.unit + ":" + row.id) {
      const unit = unitOf(row.unit);
      const q = sourceOf(unit, row.id);
      session.current = {
        key: row.unit + ":" + row.id,
        row,
        unit,
        q,
        section: unit.section,
        options: makeOptions(unit, q),
        answered: false,
        selected: -1,
        revealed: false,
        unsure: false,
      };
    }
    return session.current;
  }
  function start(section, { extra = false, cap = Infinity } = {}) {
    if (unsaved()) return toast("미저장 기록을 먼저 다시 저장해 주세요."), false;
    const inv = E.inventory();
    const sectionOf = new Map(inv.map((u) => [u.key, u.section]));
    const rows = E.dueList(extra ? "extra" : true, { inv }).filter((r) => sectionOf.get(r.unit) === section);
    if (!rows.length) return toast("지금 복습할 문제가 없어요."), false;
    const limit = Math.min(E.sectionLimit(section) || E.LIMITS.allReview, Number.isFinite(cap) ? cap : Infinity);
    session = { mode: "review", section, extra, cap, rows: rows.slice(0, limit), idx: 0, current: null, correct: 0, wrong: 0 };
    setView("review");
    show();
    render();
    return true;
  }
  function choose(index) {
    const cur = current();
    if (!cur || cur.answered) return;
    if (unsaved()) return toast("미저장 기록을 먼저 다시 저장해 주세요.");
    if (session.mode === "practice") return choosePractice(cur, index);
    const view = session.mode === "lesson" ? "lesson" : "review";
    if (session.mode !== "drill" && !E.canAnswer(cur.row.unit, cur.row.id, { view })) {
      if (view === "lesson") session.limited = true;
      session.idx = session.rows.length;
      return render();
    }
    stopAudio();
    const option = cur.options[index];
    const correct = option && String(option.id) === String(cur.q.id);
    cur.answered = true;
    cur.selected = index;
    if (session.section === "listening") Iroha.audio.tone?.(!!correct);
    if (correct) session.correct++;
    else session.wrong++, (session.misses = session.misses || []).push({ unit: cur.row.unit, id: cur.row.id });
    E.grade(cur.row.unit, cur.row.id, correct ? 4 : 1, { view, missOptions: cur.options });
    if (!correct || view === "lesson") {
      const data = E.book(cur.row.unit);
      const key = String(cur.row.id);
      if (!correct) {
        const prev = data.wrong[key] || {};
        data.wrong[key] = { ...prev, count: (Number(prev.count) || 0) + 1, last: Date.now(), picked: option ? (option.full ?? answerText(option)) : "" };
      }
      if (view === "lesson") {
        const id = Number(cur.row.id);
        const attempted = data.progress.attempted.includes(id) ? data.progress.attempted : [...data.progress.attempted, id];
        const rest = (data.progress.order || cur.unit.questions.map((q) => Number(q.id))).filter((x) => !attempted.includes(x));
        data.progress = { ...data.progress, attempted, index: attempted.length, order: [...attempted, ...rest] };
      }
      E.saveBook(cur.row.unit, data);
    }
    document.dispatchEvent(new Event("iroha-home-updated"));
    render();
  }
  function markUnsure() {
    const cur = current();
    if (!cur || !cur.answered || cur.unsure || cur.selected < 0) return;
    if (String(cur.options[cur.selected]?.id) !== String(cur.q.id)) return;
    if (unsaved()) return toast("미저장 기록을 먼저 다시 저장해 주세요.");
    if (session.mode === "practice") {
      const answer = session.run.answers[cur.key];
      if (!answer || !E.markUnsure(cur.row.unit, cur.row.id, Number(answer.at))) return;
      cur.unsure = true;
      document.dispatchEvent(new Event("iroha-home-updated"));
      return render();
    }
    cur.unsure = true;
    E.grade(cur.row.unit, cur.row.id, 2, { view: session.mode === "lesson" ? "lesson" : "review", missOptions: cur.options });
    const data = E.book(cur.row.unit);
    const key = String(cur.row.id);
    const prev = data.wrong[key] || {};
    data.wrong[key] = { ...prev, count: Math.max(1, Number(prev.count) || 0), last: Date.now(), unsure: true };
    E.saveBook(cur.row.unit, data);
    render();
  }
  function next() {
    stopAudio();
    if (!session) return;
    session.idx++;
    session.current = null;
    if (session.mode === "practice") {
      session.run.index = session.idx;
      savePractice();
      return render();
    }
    const view = session.mode === "lesson" ? "lesson" : "review";
    if (session.mode !== "drill" && session.idx < session.rows.length && !E.canAnswer(session.rows[session.idx].unit, session.rows[session.idx].id, { view })) {
      if (view === "lesson") session.limited = true;
      session.idx = session.rows.length;
    }
    render();
  }

  // ------------------------------------------------------------------ views
  // The screen this one was opened from: the header's back button returns there (like 품사접속).
  let origin = "screen-zen";
  const checkMark = () => window.IROHA_STUDY_MARKUP?.icon?.("check", 32) || "";
  function show() {
    const from = document.body.dataset.screen;
    if (from && from !== "screen-exam") origin = from;
    for (const s of document.querySelectorAll(".screen")) s.classList.toggle("active", s.id === "screen-exam");
    document.body.dataset.screen = "screen-exam";
    window.scrollTo?.(0, 0);
  }
  function lessonCount(cur) {
    const cls = E.classUnits(cur.section).find((u) => u.key === cur.unit.key && u.ids.has(Number(cur.q.id)));
    // Same numbers as the home row: class questions left in this section, else new questions left today.
    if (cls) return "오늘 수업 " + E.classLeft(cur.section) + "개 남음";
    return "오늘 " + newLeft(cur.section, null).left + "개 남음";
  }
  function header(title, count) {
    return window.IROHA_STUDY_MARKUP.head({ back: 'data-exam="back"', backLabel: "뒤로", title, sub: count, furi: true });
  }
  const NEW_ACTION = { listening: "rbExamListeningNewHomeBtn", reading: "rbExamReadingNewHomeBtn" };
  /** New questions still open today, counted as the home "신규 청해/독해" row counts them. */
  function newLeft(section, unitKey) {
    const cls = E.classUnits(section).find((u) => u.key === unitKey && u.left > 0);
    if (cls) return { cls: true, left: cls.left };
    const avail = Number(Iroha.plan?.home?.available?.(NEW_ACTION[section])) || 0;
    return { cls: false, left: Math.min(avail, Math.max(0, E.LIMITS.newExam - E.regularNew(section))) };
  }
  function questionHTML(cur) {
    const { q, unit, section } = cur;
    const pos = session.idx + 1 + " / " + session.rows.length;
    const listening = section === "listening";
    if (session.mode === "practice" && session.run.openOptions?.[cur.key]) cur.revealed = true;
    const gated = listening && listenFirst() && !cur.answered && !cur.revealed;
    const photo = Array.isArray(q.choices) && !q.kind;
    const conceal = !listening && !cur.answered ? examView.examAnswerConceal(q) : { stem: false, choices: false };
    const title =
      session.mode === "drill" ? "활용 복습" : session.mode === "practice" ? "단원 연습" : NAMES[section] + (session.mode === "lesson" ? " 새 학습" : " 복습");
    // 청해·독해 복습을 홈 칸에서 열었으면 홈과 같은 숫자(오늘 푼 수 / 오늘 목표)를 보여 준다.
    const slotP = session.mode === "review" && Iroha.ui.active?.slot === section ? Iroha.plan?.roadmap?.progress?.(section) : null;
    const count = slotP
      ? (slotP.more ? "더 하기 " : "오늘 ") + slotP.done + " / " + slotP.total
      : session.mode === "drill" ? pos + " · 하루 최대 " + E.LIMITS.drill + "문제" : session.mode === "practice" ? pos + " · 오늘 " + practiceDay().n + "/" + PRACTICE_DAILY
      : session.mode === "lesson" ? lessonCount(cur) : pos;
    let html = header(title, count);
    html += '<main class="card ex-card' + (gated ? " is-gated" : "") + '">';
    html += '<p class="ex-meta">' + esc(unit.title || unit.key) + (q.part ? " · " + esc(q.part) : "") + "</p>";
    // prompt
    let prompt;
    if (listening) prompt = photo ? (q.sourceNo || q.id) + "번 사진묘사" : q.kind === "response" ? q.prompt : "듣고 빈칸에 들어갈 표현을 고르세요";
    else prompt = q.kind === "drill" ? examView.examDrillPrompt(q) : q.prompt;
    html += '<p class="ex-prompt">' + esc(prompt) + ' <small>' + cur.options.length + "지선다</small></p>";
    if (photo) html += Iroha.explain.photoHTML(q, { answered: cur.answered });
    // stem
    if (listening) {
      const keepStem = photo;
      if (!photo && !gated && !cur.answered)
        html += '<div class="ex-stem ex-lines" lang="ja" data-blank-scope>' + examView.examMaskedFurigana(q, examView.examListeningBlank(q)) + "</div>";
      else if (keepStem) html += "";
      html +=
        '<div class="ex-audio"><button type="button" class="btn-secondary" data-exam="audio">' +
        (cur.answered ? "문제 다시 듣기" : "문제 듣기") + "</button>" +
        (gated ? '<button type="button" class="btn-text" data-exam="open">보기 열기</button>' : "") +
        "</div>";
    } else if (q.kind === "drill") {
      html += "";
    } else if (cur.answered && q.kind !== "error") {
      html += "";
    } else if (Array.isArray(q.segments)) {
      html += '<div class="ex-stem"><p lang="ja" class="ex-segments">' + examView.completeSentenceRuby.render(q, true, conceal.stem) + "</p>" + (q.kind === "error" ? '<p class="reading-label-guide"></p>' : "") + "</div>";
    } else {
      const stem = q.kind === "blank" ? examView.examMaskedFurigana(q, q.full) : reading.furigana(q.full, q.reading);
      html += '<div class="ex-stem"><p lang="ja">' + (conceal.stem ? esc(q.full) : stem) + "</p></div>";
    }
    // options (after the answer they move into the explanation, with their meanings)
    if (!cur.answered) {
      html += '<div class="wr-options ex-options"' + (gated ? " hidden inert" : "") + ' role="group" aria-label="보기">';
      cur.options.forEach((o, i) => {
        html +=
          '<button type="button" class="wr-option" data-exam-choice="' + i + '">' +
          "<b>" + LETTERS[i] + "</b><span>" + optionHTML(q, o, conceal.choices) + "</span></button>";
      });
      html += "</div>";
    }
    if (cur.answered) html += feedbackHTML(cur);
    html += "</main>";
    if (cur.answered)
      html += '<footer class="study-dock"><button type="button" class="btn-primary" data-exam="next">' + (session.idx + 1 < session.rows.length ? "다음 문제" : "결과 보기") + "</button></footer>";
    return html;
  }
  function feedbackHTML(cur) {
    const { q, section, unit } = cur;
    const X = Iroha.explain;
    const listening = section === "listening";
    const photo = Array.isArray(q.choices) && !q.kind;
    const correct = String(cur.options[cur.selected]?.id) === String(q.id);
    const answerIndex = cur.options.findIndex((o) => String(o.id) === String(q.id));
    // the sentence, line by line with its translation
    let lines = [], rest = "", linesTitle = "문장";
    if (!photo && q.kind !== "drill") {
      const p = listening ? X.pairs(q.full, q.reading, q.ko) : X.pairs(q.studyFull || q.full, q.studyReading || q.reading, q.ko);
      lines = p.rows;
      rest = p.rest;
      if (q.kind === "response") linesTitle = "질문";
      else if (q.kind === "error") linesTitle = "바른 문장";
    }
    // the explanation
    const notes = [];
    if (q.kind === "error" && q.correction) notes.push({ label: "고치기", text: q.correction });
    const answerChoice = Array.isArray(q.choices) ? q.choices[q.correct] : null;
    if (answerChoice?.why) notes.push({ text: answerChoice.why });
    if (q.evidence) notes.push({ text: q.evidence });
    if (q.explanationKo) notes.push({ text: q.explanationKo });
    // every choice with its meaning
    const reasons = X.choiceNotes(cur.options.map((o) => o.why || ""), notes.map((n) => n.text));
    const choices = cur.options.map((o, i) => {
      const fromChoice = Number.isInteger(o.choiceIndex);
      return {
        html: optionHTML(q, o, false),
        ko: fromChoice ? X.choiceKo(unit.key, q.id, o.choiceIndex, q.choices[o.choiceIndex]) : X.phraseKo(answerText(o), (o.answers || []).map((a) => a[1])),
        note: reasons[i],
        answer: i === answerIndex,
        picked: i === cur.selected && !correct,
        audio:
          listening && fromChoice
            ? '<button type="button" class="btn-text xp-replay" data-exam="choice-audio" data-choice-index="' + o.choiceIndex + '">' + LETTERS[i] + " 다시 듣기</button>"
            : "",
      };
    });
    // 헷갈렸어요: 맞혔을 때 모든 화면에서 같은 말. 다음 버튼은 화면 아래(오답 복습과 같은 자리).
    let html = "";
    if (correct && !(session.mode === "practice" && q.kind === "drill"))
      html += '<div class="wr-actions"><button type="button" class="btn-secondary" data-exam="unsure"' + (cur.unsure ? " disabled" : "") + ">" + (cur.unsure ? "헷갈림 기록됨" : "헷갈렸어요") + "</button></div>";
    return X.render({ correct, answerLetter: LETTERS[answerIndex], lines, rest, linesTitle, choices, notes, ko: q.ko, actions: html });
  }
  function completeHTML() {
    const s = session.section;
    const name = NAMES[s];
    const sum = E.summary()[s];
    const limit = E.sectionLimit(s);
    const answered = sum.answered;
    const left = sum.all;
    const capped = answered >= limit;
    // Opened from the home slot: the same "오늘 d / t" as home and the question screen.
    const slotP = Iroha.ui.active?.slot === s ? Iroha.plan?.roadmap?.progress?.(s) : null;
    const slotDone = !!slotP && slotP.done >= slotP.total;
    const title = slotDone
      ? (slotP.more ? name + " 더 하기 " : "오늘 " + name + " 복습 ") + slotP.total + "개 완료"
      : capped ? "오늘 " + name + " 복습 " + limit + "개 완료" : left > 0 ? "이번 복습 묶음 완료" : "지금 가능한 복습 완료";
    const todayLine = slotP ? (slotP.more ? "더 하기 " : "오늘 ") + slotP.done + " / " + slotP.total : "오늘 복습 " + answered + "개 완료";
    let html = header(name + " 복습", slotP ? todayLine : "") + '<main class="card wr-complete">';
    html += '<p class="wr-check">' + checkMark() + '</p><h2>' + esc(title) + "</h2>";
    html += "<p>이번 복습 " + (session.correct + session.wrong) + "문제 · 맞음 " + session.correct + " · 놓침 " + session.wrong + "</p>";
    html += "<p>" + todayLine + (left > 0 ? " · 지금 가능 " + left + "문제" : "") + "</p>";
    html += '<div class="wr-actions">' + carWrongButton();
    if (left > 0 && !capped) html += '<button type="button" class="btn-primary" data-exam="continue">남은 복습 계속하기 · 다음 ' + Math.min(left, limit) + "문제</button>";
    html += '<button type="button" class="btn-secondary" data-exam="home">홈으로</button></div></main>';
    return html;
  }
  // ------------------------------------------------------------------ new questions: unit hub and lesson (§7.2, §8.1-8.3)
  /** Home "신규 청해/독해": today's class unit first, else the first unit with an unlearned question (old openExamNewHome). */
  function openNew(section) {
    const inv = E.inventory().filter((u) => u.section === section && progressFor(u).total > 0);
    const cls = E.classUnits(section).find((u) => u.left > 0);
    const unit = (cls && inv.find((u) => u.key === cls.key)) || inv.find((u) => !progressFor(u).complete) || inv[inv.length - 1];
    if (!unit) return toast("새로 풀 " + NAMES[section] + " 문제가 없어요."), false;
    return openHub(section, unit.key);
  }
  function openHub(section, unitKey) {
    stopAudio();
    session = { mode: "hub", section, unitKey, picking: false };
    setView("hub");
    show();
    render();
    return true;
  }
  function hubHTML() {
    const { section } = session;
    const units = E.inventory().filter((u) => u.section === section);
    let html = header(NAMES[section] + " 교재", "");
    if (session.picking) {
      html += '<main class="card ex-card"><h2>단원 고르기</h2><div class="ex-units">';
      for (const u of units) {
        const p = progressFor(u);
        if (!p.total) continue;
        html += '<button type="button" class="ex-unit' + (u.key === session.unitKey ? " is-current" : "") + '" data-exam-unit="' + esc(u.key) + '"><span>' + esc(u.title || u.key) + "</span><small>" + p.done + "/" + p.total + (p.complete ? " · 완료" : "") + "</small></button>";
      }
      return html + "</div></main>";
    }
    const unit = units.find((u) => u.key === session.unitKey) || units[0];
    const p = progressFor(unit);
    const cls = E.classUnits(section).find((u) => u.key === unit.key && u.left > 0);
    html += '<main class="card ex-card ex-hub">';
    html += '<p class="ex-meta">' + esc(unit.unit?.part || unit.unit?.sectionTitle || "") + "</p><h2>" + esc(unit.title || unit.key) + "</h2>";
    html += '<p class="ex-progress">진도 ' + p.done + "/" + p.total + '</p><div class="progress-bar" aria-hidden="true"><i style="width:' + (p.total ? Math.round((100 * p.done) / p.total) : 0) + '%"></i></div>';
    if (cls) html += '<p class="ko">오늘 수업 문제 ' + cls.left + "개 남음 · 한도 없이 먼저 풀어요</p>";
    html += '<div class="wr-actions">';
    if (p.complete) html += '<button type="button" class="btn-secondary" disabled>실전 학습 완료</button>';
    else {
      const today = newLeft(section, unit.key);
      const n = Math.min(p.total - p.done, today.left);
      html += n > 0
        ? '<button type="button" class="btn-primary" data-exam="lesson">실전 문제 · 오늘 ' + n + "문제</button>"
        : '<button type="button" class="btn-secondary" disabled>오늘 새 문제 ' + E.LIMITS.newExam + "개 완료 · 내일 이어서</button>";
    }
    html += '<button type="button" class="btn-secondary" data-exam="practice">단원 연습 · 하루 ' + PRACTICE_DAILY + "문제</button>";
    if (section === "listening" && Iroha.ui.car) html += '<button type="button" class="btn-secondary" data-exam="car">' + esc(Iroha.ui.car.label(unit.key)) + "</button>";
    html += '<button type="button" class="btn-secondary" data-exam="pick">다른 단원</button></div>';
    html += '<p class="ex-note">새 문제는 하루 10개까지예요. 오늘 수업 문제는 한도 없이 풀 수 있어요.</p></main>';
    return html;
  }
  function startLesson(unitKey) {
    if (unsaved()) return toast("미저장 기록을 먼저 다시 저장해 주세요."), false;
    const unit = unitOf(unitKey);
    if (!unit) return false;
    const p = progressFor(unit);
    if (p.complete) return toast("이 단원의 실전 문제를 모두 풀었어요."), false;
    const data = E.book(unit.key);
    const all = unit.questions.filter((q) => !isDrill(unit, q)).map((q) => Number(q.id));
    const done = new Set(p.ids);
    let ids;
    if (unit.section === "listening") {
      const order = Array.isArray(data.progress.order) ? data.progress.order : [];
      const rest = randomOrder(unit, all.filter((x) => !done.has(x)), order);
      data.progress = { ...data.progress, attempted: all.filter((x) => done.has(x)), index: done.size, order: [...all.filter((x) => done.has(x)), ...rest] };
      E.saveBook(unit.key, data);
      ids = rest;
    } else ids = all.filter((x) => !done.has(x));
    session = { mode: "lesson", section: unit.section, unitKey: unit.key, rows: ids.map((id) => ({ unit: unit.key, id })), idx: 0, current: null, correct: 0, wrong: 0, limited: false };
    setView("lesson");
    const first = session.rows[0];
    if (first && !E.canAnswer(first.unit, first.id, { view: "lesson" })) {
      session.limited = true;
      session.idx = session.rows.length;
    }
    show();
    render();
    return true;
  }
  /** "틀린 문제 N개 듣기" on a listening completion card (old car mountWrongButton). */
  function carWrongButton() {
    const n = session.section === "listening" && Iroha.ui.car ? new Set((session.misses || []).map((m) => m.unit + ":" + m.id)).size : 0;
    return n ? '<button type="button" class="btn-secondary" data-exam="car-wrong">틀린 문제 ' + n + "개 듣기</button>" : "";
  }
  function lessonDoneHTML() {
    const { section, unitKey } = session;
    const name = NAMES[section];
    const classLeft = E.classLeft(section);
    let html = header(name + " 새 학습", "") + '<main class="card wr-complete"><p class="wr-check">' + checkMark() + '</p>';
    if (session.limited) {
      html += "<h2>오늘 신규 " + name + " 10문제 끝!</h2><p>이번에 " + (session.correct + session.wrong) + "문제 · 맞음 " + session.correct + " · 놓침 " + session.wrong + "</p>";
      html += '<div class="wr-actions">' + carWrongButton();
      if (classLeft > 0) html += '<button type="button" class="btn-primary" data-exam="class">오늘 수업 ' + classLeft + "문제</button>";
    } else {
      html += "<h2>완료</h2><p>이번에 " + (session.correct + session.wrong) + "문제 · 맞음 " + session.correct + " · 놓침 " + session.wrong + "</p><p>복습일에 실전 복습으로 다시 나와요.</p>";
      html += '<div class="wr-actions">' + carWrongButton() + '<button type="button" class="btn-secondary" data-exam="hub">' + esc(unitOf(unitKey)?.title || "단원") + " 화면으로</button>";
    }
    return html + '<button type="button" class="btn-secondary" data-exam="home">홈으로</button></div></main>';
  }
  function openClass(section) {
    const cls = E.classUnits(section).find((u) => u.left > 0);
    if (!cls) return toast("오늘 수업 문제를 모두 풀었어요.");
    startLesson(cls.key);
  }

  // ------------------------------------------------------------------ 활용 복습 (§8.5, iroha-drill-review-fifteen)
  function startDrill() {
    if (unsaved()) return toast("미저장 기록을 먼저 다시 저장해 주세요."), false;
    const due = E.drillDue();
    if (!due.rows.length) return toast(due.available > 0 ? "지금 복습할 활용 문제가 없어요." : "오늘 활용 복습 " + due.limit + "문제를 완료했어요."), false;
    session = { mode: "drill", section: "reading", rows: due.rows.map((r) => ({ unit: r.unit, id: r.id })), idx: 0, current: null, correct: 0, wrong: 0 };
    setView("review");
    show();
    render();
    return true;
  }
  function drillWaiting(now = Date.now()) {
    let n = 0;
    for (const u of E.inventory().filter((x) => x.section === "reading"))
      for (const q of u.questions.filter((x) => x.kind === "drill")) if (Number(u.data.qSrs?.[String(q.id)]?.next) > now) n++;
    return n;
  }
  function drillDoneHTML() {
    const due = E.drillDue();
    let html = header("활용 복습", "") + '<main class="card wr-complete"><p class="wr-check">' + checkMark() + '</p><h2>오늘 활용 복습 완료</h2>';
    html += "<p>이번 복습 " + (session.correct + session.wrong) + "문제 · 맞음 " + session.correct + " · 놓침 " + session.wrong + "</p>";
    html += "<p>오늘 " + due.doneToday + "/" + due.limit + "문제 학습 · 다음 일정 대기 " + drillWaiting() + "문제</p>";
    html += '<p class="ex-note">활용 연습은 독해 복습 ' + E.sectionLimit("reading") + "문제에 포함되지 않아요.</p>";
    html += '<div class="wr-actions">';
    if (due.rows.length) html += '<button type="button" class="btn-primary" data-exam="drill">이어서 ' + due.rows.length + "문제</button>";
    return html + '<button type="button" class="btn-secondary" data-exam="home">홈으로</button></div></main>';
  }

  // ------------------------------------------------------------------ 단원 연습 (§8.6, exam-free-practice)
  // No qSrs, no ledger, no book.wrong: only the day count, the run, and an 오답 record on a miss.
  function practiceRoot() {
    const root = store.getJSON(PRACTICE_KEY, null);
    return root && typeof root === "object" ? { version: 1, run: root.run || null, parked: root.parked || {} } : { version: 1, run: null, parked: {} };
  }
  function practiceDay() {
    const today = Iroha.time.seoulDay();
    const d = store.getJSON(PRACTICE_DAY_KEY, null);
    return d && d.d === today ? { d: today, n: Number(d.n) || 0 } : { d: today, n: 0 };
  }
  function savePractice() {
    if (!session?.run) return;
    const root = practiceRoot();
    root.run = session.run;
    store.setJSON(PRACTICE_KEY, root);
  }
  const scopeKey = (run) => JSON.stringify([run.section, run.unitFilter, run.kind]);
  const runDone = (run) => !run || run.index >= run.rows.length;
  function startPractice(section, unitKey, { kind = "all", fresh = false } = {}) {
    if (unsaved()) return toast("미저장 기록을 먼저 다시 저장해 주세요."), false;
    const unit = unitOf(unitKey);
    if (!unit) return false;
    const root = practiceRoot();
    const scope = JSON.stringify([section, unit.key, kind]);
    let run = null;
    if (root.run && !runDone(root.run) && scopeKey(root.run) !== scope) root.parked[scopeKey(root.run)] = root.run;
    if (!fresh) {
      if (root.run && scopeKey(root.run) === scope && !runDone(root.run)) run = root.run;
      else if (root.parked[scope] && !runDone(root.parked[scope])) run = root.parked[scope];
    }
    delete root.parked[scope];
    if (!run) {
      const qs = unit.questions.filter((q) => (kind === "drills" ? isDrill(unit, q) : kind === "practical" ? !isDrill(unit, q) : true));
      if (!qs.length) return toast("연습할 문제가 없어요."), false;
      run = {
        id: Date.now().toString(36) + ":" + Math.random().toString(36).slice(2, 13),
        section, unitFilter: unit.key, kind,
        rows: shuffle(qs.map((q) => ({ unit: unit.key, id: String(q.id) }))),
        index: 0, answers: {}, questions: {}, openOptions: {},
      };
    }
    root.run = run;
    store.setJSON(PRACTICE_KEY, root);
    session = { mode: "practice", section, unitKey: unit.key, run, rows: run.rows, idx: run.index, current: null, correct: 0, wrong: 0, limited: false };
    setView("practice");
    show();
    render();
    return true;
  }
  function choosePractice(cur, index) {
    const day = practiceDay();
    if (day.n >= PRACTICE_DAILY) {
      session.limited = true;
      session.idx = session.rows.length;
      return render();
    }
    stopAudio();
    const option = cur.options[index];
    const correct = option && String(option.id) === String(cur.q.id);
    const at = Date.now();
    cur.answered = true;
    cur.selected = index;
    if (session.section === "listening") Iroha.audio.tone?.(!!correct);
    if (correct) session.correct++;
    else session.wrong++;
    const run = session.run;
    run.answers = { ...run.answers, [cur.key]: { selected: String(option?.id ?? ""), correct: !!correct, at } };
    if (!run.questions[cur.key]) {
      const d = Iroha.wrong.examDescriptor(cur.row.unit, cur.row.id, cur.options);
      if (d?.question) run.questions = { ...run.questions, [cur.key]: cur.q.kind === "drill" ? { ...d.question, drillOrderV2: true } : d.question };
    }
    store.setJSON(PRACTICE_DAY_KEY, { d: day.d, n: day.n + 1 });
    savePractice();
    if (!correct) {
      try {
        const d = Iroha.wrong.examDescriptor(cur.row.unit, cur.row.id, cur.options);
        if (d) E.wrong.record(d, "exam-practice:" + run.id + ":" + session.idx, at);
      } catch (error) {
        console.warn("오답 기록을 남기지 못했어요", error);
      }
    }
    document.dispatchEvent(new Event("iroha-home-updated"));
    render();
  }
  function practiceDoneHTML() {
    const unit = unitOf(session.unitKey);
    const answered = Object.values(session.run.answers || {});
    let html = header("단원 연습", "") + '<main class="card wr-complete"><p class="wr-check">' + checkMark() + '</p>';
    if (session.limited) html += "<h2>오늘 단원 연습 " + PRACTICE_DAILY + "문제 끝!</h2><p>내일 이어서 풀 수 있어요. 푼 기록은 그대로 남아 있어요.</p>";
    else
      html += "<h2>단원 연습 완료</h2><p>" + answered.length + "문제 · 맞음 " + answered.filter((a) => a.correct).length + " · 놓침 " + answered.filter((a) => !a.correct).length + "</p><p>틀린 문제는 오답 다시 풀기에 들어가요.</p>";
    html += '<div class="wr-actions">';
    if (!session.limited) html += '<button type="button" class="btn-primary" data-exam="again">다시 연습하기</button>';
    html += '<button type="button" class="btn-secondary" data-exam="hub">' + esc(unit?.title || "단원") + " 화면으로</button>";
    return html + '<button type="button" class="btn-secondary" data-exam="home">홈으로</button></div></main>';
  }

  function render() {
    const el = $("screen-exam");
    if (!el || !session) return;
    if (session.mode === "hub") {
      el.innerHTML = hubHTML();
      return;
    }
    const cur = current();
    el.innerHTML = cur
      ? questionHTML(cur)
      : session.mode === "lesson" ? lessonDoneHTML() : session.mode === "drill" ? drillDoneHTML() : session.mode === "practice" ? practiceDoneHTML() : completeHTML();
    if (cur) scheduleAuto();
  }
  function home() {
    stopAudio();
    session = null;
    setView("hub");
    Iroha.ui.active.slot = null;
    Iroha.ui.home.go("screen-zen");
    document.dispatchEvent(new Event("iroha-home-updated"));
  }
  /** Header back: a lesson or 단원 연습 goes back to its unit, the unit list closes, anything else returns to the screen it came from. */
  function back() {
    if (!session) return home();
    if (session.mode === "hub" && session.picking) return (session.picking = false), render();
    if ((session.mode === "lesson" || session.mode === "practice") && session.unitKey) return openHub(session.section, session.unitKey);
    if (origin === "screen-practice" && Iroha.ui.nav?.openPractice) {
      stopAudio();
      session = null;
      setView("hub");
      Iroha.ui.active.slot = null;
      Iroha.ui.nav.openPractice();
      return document.dispatchEvent(new Event("iroha-home-updated"));
    }
    if (origin === "screen-evening" && Iroha.ui.wrong?.open) {
      stopAudio();
      session = null;
      setView("hub");
      Iroha.ui.active.slot = null;
      return Iroha.ui.wrong.open();
    }
    return home();
  }
  function onClick(e) {
    const b = e.target.closest("button");
    if (!b || !$("screen-exam")?.contains(b)) return;
    if (b.dataset.examChoice !== undefined) return choose(Number(b.dataset.examChoice));
    const a = b.dataset.exam;
    if (a === "home") return home();
    if (a === "back") return back();
    if (a === "next") return next();
    if (a === "unsure") return markUnsure();
    if (a === "audio") return speakQuestion();
    if (a === "choice-audio") return speakChoice(Number(b.dataset.choiceIndex), b);
    if (a === "open") {
      const cur = current();
      if (!cur) return;
      cur.revealed = true;
      if (session.mode === "practice") {
        session.run.openOptions = { ...(session.run.openOptions || {}), [cur.key]: true };
        savePractice();
      }
      return render();
    }
    if (b.dataset.examUnit) return (session.unitKey = b.dataset.examUnit), (session.picking = false), render();
    if (a === "pick") return (session.picking = true), render();
    if (a === "lesson") return startLesson(session.unitKey);
    if (a === "hub") return openHub(session.section, session.unitKey);
    if (a === "class") return openClass(session.section);
    if (a === "practice") return startPractice(session.section, session.unitKey);
    if (a === "again") return startPractice(session.section, session.unitKey, { fresh: true });
    if (a === "drill") return startDrill();
    if (a === "car") return Iroha.ui.car.start(session.unitKey);
    if (a === "car-wrong") return Iroha.ui.car.startWrong(session.misses || []);
    if (a === "continue") {
      const { section, extra } = session;
      return start(section, { extra });
    }
  }
  function install() {
    document.addEventListener("click", onClick);
    document.addEventListener("visibilitychange", () => document.hidden && stopAudio());
  }
  Iroha.ui.exam = Object.freeze({ start, startDrill, startPractice, openNew, openHub, startLesson, progressFor, render, install, current: () => current(), session: () => session });
})();
