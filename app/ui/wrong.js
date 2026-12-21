// 오답 복습 screen (#screen-evening). Draws the views of the old evening-errors screen
// (select, empty, question, complete) from Iroha.wrong and sends each tap to it.
(() => {
  "use strict";
  const Iroha = window.Iroha;
  const { wrong, examView, reading } = Iroha;
  const esc = (v) => reading.escapeHTML(String(v ?? ""));
  const toast = (m, ms) => Iroha.ui.showToast(m, ms);
  const $ = (id) => document.getElementById(id);
  let view = "select";
  let refreshTimer = 0;
  // 오늘 틀린 문제 연습 shares the question view; its answers go to Iroha.practice, never to the records.
  let practice = false;
  const engine = () => (practice ? Iroha.practice : wrong);
  // 청해 오답은 청해 화면과 같게 듣는다: 교재 원음이 있으면 원음, 없을 때만 기기 음성.
  // "먼저 듣기"가 켜져 있으면 끝까지 듣거나 "보기 열기"를 누르기 전엔 문장과 보기를 가린다.
  const LISTEN_FIRST_KEY = "jp_exam_listen_first_v1";
  const listenFirst = () => Iroha.store.get(LISTEN_FIRST_KEY, "on") !== "off";
  const opened = new Set();
  const openKey = (task) => (practice ? "p:" : "w:") + Iroha.time.seoulDay() + ":" + task.id;
  function recordedRef(row) {
    if (row.family !== "exam-listening") return "";
    const ref = wrong.sourceOf(...wrong.splitKey(row.sourceKey)).source?.audioRef;
    return ref && Iroha.recorded?.has(ref) ? ref : "";
  }
  function stopAudio() {
    try {
      Iroha.recorded?.stop(false);
    } catch {}
    Iroha.audio?.stop();
  }

  // Back goes to the step before (the 오답 복습 list) or the screen this one was opened from.
  let origin = "screen-zen";
  let fromSelect = false;
  function show() {
    const from = document.body.dataset.screen;
    if (from && from !== "screen-evening") origin = from;
    for (const s of document.querySelectorAll(".screen")) s.classList.toggle("active", s.id === "screen-evening");
    document.body.dataset.screen = "screen-evening";
    window.scrollTo?.(0, 0);
  }
  const screen = () => $("screen-evening");
  const checkMark = () => window.IROHA_STUDY_MARKUP?.icon?.("check", 32) || "";
  function header(title, count = "") {
    return window.IROHA_STUDY_MARKUP.head({ back: 'data-evening="back"', backLabel: "뒤로", title, sub: count, furi: true });
  }

  // ------------------------------------------------------------------ text with readings (eve:1775-1802)
  function partsHTML(ps, withReading = true, answer = "", concealTargets = false) {
    return ps
      .map((p) => {
        const hidden = !withReading || (concealTargets && p.hideReading === true);
        const value = hidden
          ? '<span data-answer-concealed="reading">' + esc(p.t) + "</span>"
          : reading.questionFurigana(p.t, p.r || "", answer);
        if (p.wholeSentence === true) return '<u class="seg-whole" lang="ja">' + value + "</u>";
        return Object.hasOwn(p, "label") && typeof p.label === "string"
          ? '<span class="seg">' + (p.label ? "<b>" + esc(p.label) + "</b>" : "") + '<u lang="ja">' + value + "</u></span>"
          : value;
      })
      .join("");
  }
  function questionPrompt(q) {
    if (!reading.questionHasAnswer(q.prompt, q.answerText)) return q.prompt;
    const cue = q.translation.filter((v) => !reading.questionHasAnswer(v, q.answerText)).join(" ");
    return "문장의 뜻에 맞는 표현을 고르세요." + (cue ? "\n" + cue : "");
  }
  /** Old 문법 오답 keep "안내\n한국어 뜻\n일본어 문장" in one line: split it so each part gets its own look. */
  const KANA = /[\u3040-\u30ff]/u, HANGUL = /[\uac00-\ud7a3]/u;
  /** Old grammar misses (12-16) kept guide, meaning and sentence as one string with no line breaks
   *  ("…고르세요.사진을 찍지 마세요.写真を ＿＿＿で ください。"); give them their breaks back for display only. */
  function unglue(t) {
    t = String(t);
    if (t.includes("\n") || !KANA.test(t) || !HANGUL.test(t)) return t;
    let last = -1;
    for (let i = 0; i < t.length; i++) if (HANGUL.test(t[i])) last = i;
    let cut = last + 1;
    while (cut < t.length && /[\s.。?？!！]/u.test(t[cut])) cut++;
    const ko = t.slice(0, cut).trim(), ja = t.slice(cut).trim();
    if (!ja || HANGUL.test(ja) || !KANA.test(ja) || /[\u3040-\u30ff\u4e00-\u9fff]/u.test(ko)) return t;
    const g = ko.match(/^(.+?(?:세요|하시오)[.。])\s*(.+)$/u);
    return (g ? g[1] + "\n" + g[2] : ko) + "\n" + ja;
  }
  function stemRows(l) {
    const p = l.parts;
    if (p.length !== 1) return null;
    const text = unglue(p[0].t);
    if (!text.includes("\n")) return null;
    const rows = text.split("\n").map((t) => t.trim()).filter(Boolean);
    if (rows.length < 2 || !rows.some((t) => KANA.test(t)) || !rows.some((t) => HANGUL.test(t) && !KANA.test(t))) return null;
    const read = String(p[0].r || "");
    const ja = rows.filter((t) => KANA.test(t));
    const out = [];
    rows.forEach((t, i) => {
      if (KANA.test(t)) out.push({ kind: "ja", t, r: ja.length === 1 && read ? read.split("\n").filter((x) => KANA.test(x) && !HANGUL.test(x)).pop() || "" : "" });
      else out.push({ kind: i === 0 && /(세요|하시오)[.。]?$/.test(t) ? "guide" : "ko", t });
    });
    return out;
  }
  /** One answer per gap ("ひどく / 医者") shows as "① ひどく ② 医者". */
  function optionHTML(parts, withReading) {
    if (parts.length === 1 && /\s\/\s/.test(parts[0].t))
      return Iroha.blanks.answerHTML(parts[0].t, parts[0].r || "", (t, r) => partsHTML([{ ...parts[0], t, r }], withReading));
    return partsHTML(parts, withReading);
  }
  function photoHTML(ref) {
    if (!ref) return "";
    const { source } = wrong.sourceOf(ref.unit, ref.id);
    if (!source) return "";
    return Iroha.explain.photoHTML(source);
  }
  const LETTERS = "ABCDEFGHIJ";

  // ------------------------------------------------------------------ views
  function selectHTML() {
    const a = wrong.availability();
    const n = a.ready.length;
    const slot = Iroha.plan?.roadmap?.status?.("wrong");
    const total = slot ? slot.count + slot.left : 0;
    let html = header("오답 복습", total ? "오늘 " + slot.count + " / " + total : "") + '<main class="card wr-body">';
    html += n
      ? '<button type="button" class="btn-primary wr-start" data-evening="start" data-value="all">오답 복습 시작 · ' + n + "문제</button>"
      : '<p class="wr-empty">지금 풀 수 있는 오답이 없어요.</p>';
    if (n) {
      const chips = [];
      let retry = "";
      for (const f of wrong.FILTERS) {
        if (f.id === "all") continue;
        const c = a.ready.filter((row) => wrong.matchesFilter(row, f.id)).length;
        if (!c) continue;
        const label = f.id === "retry" ? "다시 틀린 문제" : f.name.replace(/\s*오답$/, "");
        const b = '<button type="button" class="wr-chip" data-evening="start" data-value="' + f.id + '" title="' + esc(f.description) + '">' + esc(label) + " <b>" + c + "</b></button>";
        if (f.id === "retry") retry = b;
        else chips.push(b);
      }
      // Show the type chip even when every item is one type, so the row always names what is left (청해 2 · 다시 틀린 문제 1).
      if (chips.length || retry) html += '<div class="wr-chips"><span>유형만 풀기</span>' + chips.join("") + retry + "</div>";
    }
    if (a.waiting) {
      const groups = [a.confirmation, a.retry, a.fresh, a.carried].filter((g) => g && g.count && g.nextAt);
      const first = groups.length ? Math.min(...groups.map((g) => g.nextAt)) : 0;
      html +=
        '<p class="wr-waiting">복습 대기 <b>' + a.waiting + "문제</b>" +
        (first ? ' · <time datetime="' + new Date(first).toISOString() + '">' + esc(wrong.dueLabel(first)) + "</time>부터 순차적으로" : "") +
        "</p>";
    }
    html += practiceEntryHTML();
    html +=
      '<details class="wr-rules"><summary>오답 복습 규칙</summary><p>틀린 문제는 다음 날부터 나와요. 교재 청해·독해는 여기서 한 번 맞히면 끝나요. 그 밖의 문제는 맞힌 뒤 3일 뒤에 한 번 더 확인해요. 다시 틀리면 다음 날 또 나와요. 하루 최대 ' +
      wrong.availability().cap + "문제까지 나와요.</p></details>";
    clearTimeout(refreshTimer);
    if (a.refreshAt != null)
      refreshTimer = setTimeout(() => screen()?.classList.contains("active") && view === "select" && render(), Math.max(0, a.refreshAt - Date.now() + 30));
    return html + "</main>";
  }
  function practiceEntryHTML() {
    const { total, left } = Iroha.practice.counts();
    if (!total) return "";
    if (!left) return '<p class="wr-practice-done">오늘 틀린 ' + total + "문제를 연습에서 모두 맞혔어요.</p>";
    return (
      '<section class="wr-practice" aria-label="오늘 틀린 문제 연습"><button type="button" class="btn-secondary wr-practice-btn" data-evening="practice">오늘 틀린 문제 연습 · ' + left + "문제</button>" +
      "<p>연습용이라 기록과 복습 일정은 바뀌지 않아요.</p></section>"
    );
  }
  function practiceCompleteHTML() {
    const r = Iroha.practice.result();
    return (
      header("연습 완료") +
      '<main class="card wr-body wr-complete"><div class="complete-mark" aria-hidden="true">' + checkMark() + '</div><h2>오늘 틀린 문제 연습</h2>' +
      "<p>" + (r.left ? "아직 안 푼 문제 " + r.left + "개" : "오늘 연습 1바퀴 끝! 다시 연습은 하루 1바퀴까지예요.") + "</p>" +
      (r.hard ? "<p>오늘 연습에서 틀린 문제 " + r.hard + "개 (총 " + r.missed + "번)는 내일 오답 복습 앞쪽에 먼저 나와요.</p>" : "") +
      '<p class="wr-note">연습 기록은 오답 복습 일정에 반영되지 않아요. 내일 오답 복습에는 그대로 나와요.</p>' +
      (r.left ? '<button type="button" class="btn-primary" data-evening="practice">남은 ' + r.left + "문제 다시 풀기</button>" : "") +
      '<button type="button" class="btn-secondary" data-evening="select">오답 복습 화면</button>' +
      '<button type="button" class="btn-secondary" data-evening="home">홈으로</button></main>'
    );
  }
  function completeHTML() {
    const r = wrong.result();
    return (
      header("복습 완료") +
      '<main class="card wr-body wr-complete"><div class="complete-mark" aria-hidden="true">' + checkMark() + '</div><h2>오답 복습 완료</h2>' +
      "<p>이번 복습 " + r.complete + " / " + r.total + "개 · 해결 " + r.solved + "개 · 재오답 " + r.repeated + "개</p>" +
      "<p>지금 복습할 오답 " + r.next + "개</p><p>다음 복습일 대기 " + r.waiting + "개</p>" +
      (r.next ? '<button type="button" class="btn-primary" data-evening="select">다음 복습 선택 · ' + r.next + "문제</button>" : "") +
      '<button type="button" class="btn-secondary" data-evening="home">홈으로</button></main>'
    );
  }
  function familyLabel(row) {
    const g = wrong.reviewGroup(row.family);
    return g === "listening" ? "청해 오답" : g === "reading" ? "독해 오답" : g === "kanji" ? "한자 읽기 오답" : g === "grammar" ? "문법 오답" : "기타 오답";
  }
  /** The explanation after an answer, drawn by the shared Iroha.explain. */
  function resultHTML({ row, task, q, result, source, kanjiRecall, moveLines }) {
    const X = Iroha.explain;
    const exam = row.family.startsWith("exam-");
    const [unit, id] = exam ? wrong.splitKey(row.sourceKey) : ["", ""];
    const tr = q.translation.filter(Boolean);
    let lines = [], rest = "", linesTitle = "문장";
    const notes = [];
    if (exam && source) {
      const photo = Array.isArray(source.choices) && !source.kind;
      if (!photo && source.kind !== "drill") {
        const p = row.family === "exam-listening"
          ? X.pairs(source.full, source.reading, source.ko)
          : X.pairs(source.studyFull || source.full, source.studyReading || source.reading, source.ko);
        lines = p.rows;
        rest = p.rest;
        if (source.kind === "response") linesTitle = "질문";
        else if (source.kind === "error") linesTitle = "바른 문장";
      }
      if (source.kind === "error" && source.correction) notes.push({ label: "고치기", text: source.correction });
      const answerChoice = Array.isArray(source.choices) ? source.choices[source.correct] : null;
      if (answerChoice?.why) notes.push({ text: answerChoice.why });
      if (source.evidence) notes.push({ text: source.evidence });
      if (source.explanationKo) notes.push({ text: source.explanationKo });
    } else if (!kanjiRecall) {
      const split = moveLines && q.lines.length === 1 ? stemRows(q.lines[0]) : null;
      if (split) {
        const kos = split.filter((x) => x.kind === "ko").map((x) => x.t);
        const jas = split.filter((x) => x.kind === "ja");
        lines = jas.map((x, i) => ({ html: partsHTML([{ ...q.lines[0].parts[0], t: x.t, r: x.r }], true, q.answerText), ko: i === jas.length - 1 ? kos.join(" ") || tr.join(" ") : "" }));
        if (kos.length && tr.length && !tr.every((t) => kos.includes(t))) rest = tr.filter((t) => !kos.includes(t)).join("\n");
      } else if (moveLines && q.lines.length && tr.length === q.lines.length)
        lines = q.lines.map((l, i) => ({ speaker: l.speaker, html: partsHTML(l.parts, true, q.answerText), ko: tr[i] }));
      else {
        if (moveLines) lines = q.lines.map((l) => ({ speaker: l.speaker, html: partsHTML(l.parts, true, q.answerText) }));
        rest = tr.join("\n");
      }
      if (q.explanation) notes.push({ text: q.explanation });
    } else if (q.explanation) notes.push({ text: q.explanation });
    let choices = [], answerHTML = "";
    if (q.mode === "choice") {
      const options = wrong.reviewOptions(row, task, q);
      const picked = result?.selected?.[0];
      const withChoices = exam && Array.isArray(source?.choices);
      const reasons = withChoices
        ? X.choiceNotes(options.map((o) => source.choices[Number(o.id)]?.why || ""), notes.map((n) => n.text))
        : options.map(() => "");
      choices = options.map((o, i) => ({
        html: optionHTML(o.parts, true),
        ko: withChoices ? X.choiceKo(unit, id, Number(o.id), source.choices[Number(o.id)]) : X.phraseKo(o.parts.map((p) => p.t).join("")),
        note: reasons[i],
        answer: o.id === q.answer,
        picked: o.id === picked && !result.correct,
        // 청해 화면처럼 보기마다 다시 듣기 (원음 구간, 없으면 기기 음성).
        audio:
          withChoices && row.family === "exam-listening"
            ? '<button type="button" class="btn-text xp-replay" data-evening="choice-audio" data-value="' + esc(o.id) + '">' + LETTERS[i] + " 다시 듣기</button>"
            : "",
      }));
    } else if (!kanjiRecall) answerHTML = optionHTML([{ t: q.answerText, r: "" }], true);
    const answerLetter = choices.length ? LETTERS[choices.findIndex((c) => c.answer)] || "" : "";
    return X.render({ correct: result.correct, answerLetter, resultId: "eveningResult", answerHTML, lines, rest, linesTitle, choices, notes, ko: (source && source.ko) || (Array.isArray(q.translation) ? q.translation.join(" ") : q.translation || "") });
  }
  function questionHTML(s) {
    const { session, task, row, draft } = s;
    const q = wrong.reviewQuestion(row);
    const result = session.answers[task.id];
    const position = session.index + 1 + " / " + session.tasks.length;
    let source = null;
    if (row.family.startsWith("exam-")) source = wrong.sourceOf(...wrong.splitKey(row.sourceKey)).source;
    const conceal = source ? examView.examAnswerConceal(source) : { stem: false, choices: false };
    const kanjiRecall = row.family === "kanji-reading" && q.mode === "recall";
    const concealed = !result && !draft.revealed;
    // After the answer the sentence moves into the explanation, each line with its translation (error questions keep their marked sentence).
    const moveLines = !!result && !kanjiRecall && (source ? source.kind !== "error" : !row.family.startsWith("exam-"));
    // Old rule (eve:2186-2300): kanji recall never shows the readings in the sentence; the answer block shows them.
    const hideStemReading = (concealed && row.family === "kanji-reading") || (conceal.stem && !result);
    const prompt =
      source?.kind === "drill"
        ? examView.examDrillPrompt(source)
        : kanjiRecall && concealed
          ? q.kanjiSentence ? q.prompt : "읽는 법과 뜻을 떠올리세요."
          : concealed && (row.family === "exam-listening" || row.family === "listening")
            ? q.prompt
            : concealed ? questionPrompt(q) : q.prompt;
    const head = practice ? "오늘 틀린 문제 연습" : row.family === "exam-listening" ? "청해 오답" : row.family === "exam-reading" ? "독해 오답" : kanjiRecall ? (q.kanjiSentence ? row.title : "읽기 오답") : row.title || familyLabel(row);
    // 오답 복습 shows the home ① count (done today / today's total); 연습 keeps its place in the batch.
    const slot = practice ? null : Iroha.plan?.roadmap?.status?.("wrong");
    const total = slot ? slot.count + slot.left : 0;
    const count = total ? "오늘 " + slot.count + " / " + total : position;
    const ratio = total ? slot.count / total : session.index / session.tasks.length;
    let html = header(head, count);
    html += '<div class="progress-bar" aria-hidden="true"><i style="width:' + Math.round(ratio * 100) + '%"></i></div>';
    html += '<main class="card wr-body">';
    html += '<h2 id="eveningQuestionTitle" class="wr-prompt">' + esc(prompt).replace(/\n/g, "<br>") + "</h2>";
    html += photoHTML(q.image);
    const listening = row.family === "exam-listening";
    const gated = listening && !result && listenFirst() && !opened.has(openKey(task));
    const canPlay = (q.audio || recordedRef(row)) && (!concealed || !kanjiRecall);
    const audioLabel = listening ? (result ? "문제 다시 듣기" : "문제 듣기") : q.audioFirst ? "문제 듣기" : q.kanjiSentence ? "문장 듣기" : "일본어 듣기";
    const button = '<button type="button" class="speaker-btn" data-evening="audio">' + window.IROHA_STUDY_MARKUP.icon("speaker", 16) + audioLabel + "</button>";
    const audio = !canPlay ? "" : gated ? '<div class="ex-audio">' + button + '<button type="button" class="btn-text" data-evening="open">보기 열기</button></div>' : button;
    if (kanjiRecall) {
      html += '<div class="wr-lines wr-kanji" lang="ja">' + q.lines.map((l) => "<p>" + partsHTML(l.parts, false, q.answerText, true) + "</p>").join("") + "</div>" + audio;
      if (q.kanjiSentence && concealed && q.readingCue) html += '<p class="ko">' + esc(q.readingCue) + "</p>";
      if (!concealed)
        html +=
          '<p class="wr-answer" lang="ja"><strong>' + esc(q.kanjiSentence ? q.answerText : q.audio || q.answerText.split("\n")[0]) + "</strong></p>" +
          '<p class="ko">' + esc(q.translation.join(" · ")) + "</p>";
    } else {
      if (q.lines.length && !moveLines && !gated && (!q.audioFirst || result || draft.hinted))
        html +=
          '<div class="wr-lines" data-blank-scope>' +
          q.lines
            .map((l) => {
              const rows = stemRows(l);
              if (rows)
                return rows
                  .map((x) =>
                    x.kind === "ja"
                      ? '<p lang="ja">' + partsHTML([{ ...l.parts[0], t: x.t, r: x.r }], !hideStemReading, q.answerText, concealed) + "</p>"
                      : '<p class="' + (x.kind === "guide" ? "wr-guide" : "ko") + '">' + esc(x.t) + "</p>",
                  )
                  .join("");
              return '<p lang="ja">' + (l.speaker ? "<b>" + esc(l.speaker) + "</b> " : "") + partsHTML(l.parts, !hideStemReading, q.answerText, concealed) + "</p>";
            })
            .join("") +
          "</div>";
      html += audio;
    }
    if (draft.hinted && !result && q.translation.length && row.family !== "exam-listening" && row.family !== "listening")
      html += '<p class="wr-hint">힌트 · ' + esc(q.translation.filter(Boolean).join(" ")) + "</p>";
    if (q.mode === "choice" && !result && !gated) {
      const options = wrong.reviewOptions(row, task, q);
      const picked = result?.selected?.[0];
      html +=
        '<div class="wr-options" role="group" aria-label="보기">' +
        options
          .map((o, i) => {
            const state = result ? (o.id === q.answer ? " is-answer" : o.id === picked ? " is-picked" : "") : "";
            const hideChoice = conceal.choices && !result;
            const label = result ? (o.id === q.answer ? '<em>정답</em>' : o.id === picked ? '<em>내 답</em>' : "") : "";
            return (
              '<button type="button" class="wr-option' + state + '" data-evening="choice" data-value="' + esc(o.id) + '"' + (result ? " disabled" : "") + ">" +
              "<span class=\"wr-letter\">" + LETTERS[i] + "</span><span lang=\"ja\">" + optionHTML(o.parts, !hideChoice) + "</span>" + label + "</button>"
            );
          })
          .join("") +
        "</div>";
    }
    if (q.mode === "input") {
      const mine = result ? String(result.selected?.[0] ?? "") : draft.input;
      html +=
        '<label class="wr-input-label" for="wrInput">답 입력</label>' +
        '<input id="wrInput" class="wr-input" lang="ja" autocomplete="off" autocapitalize="off" spellcheck="false" value="' + esc(mine) + '"' + (result ? " disabled" : "") + ">";
      if (result && !result.correct && mine) html += '<p class="wr-mine">내 답 · <span lang="ja">' + esc(mine) + "</span></p>";
    }
    if (q.mode === "order") {
      const picked = (result ? result.selected : draft.selected).map(Number);
      const chunkText = (i) => partsHTML(q.chunks[i] || [], !concealed);
      html +=
        '<div class="wr-order-picked" lang="ja" aria-label="고른 순서">' +
        (picked.length ? picked.map((i) => '<span class="wr-chunk is-picked">' + chunkText(i) + "</span>").join("") : '<span class="wr-order-empty">아래 조각을 순서대로 누르세요 (' + q.orderLength + "개)</span>") +
        "</div>";
      if (!result)
        html +=
          '<div class="wr-order-pool" role="group" aria-label="조각">' +
          q.chunks
            .map((c, i) => '<button type="button" class="wr-chunk" data-evening="order-pick" data-value="' + i + '"' + (picked.includes(i) ? " disabled" : "") + ' lang="ja">' + chunkText(i) + "</button>")
            .join("") +
          "</div>";
    }
    if (result) {
      html += resultHTML({ row, task, q, result, source, kanjiRecall, moveLines });
    } else if (q.mode === "recall") {
      if (!draft.revealed) html += '<button type="button" class="btn-primary" data-evening="reveal">정답 확인</button>';
      else
        html +=
          (kanjiRecall ? "" : '<p class="wr-answer" lang="ja"><strong>' + partsHTML([{ t: q.answerText, r: "" }]) + "</strong></p>" + q.translation.filter(Boolean).map((t) => '<p class="ko">' + esc(t) + "</p>").join("")) +
          '<div class="wr-self"><button type="button" class="btn-secondary" data-evening="self-wrong">다시 확인할게요</button><button type="button" class="btn-primary" data-evening="self-good">맞혔어요</button></div>';
    } else if (q.mode === "choice" && gated) {
      html += "";
    } else if (q.mode === "choice") {
      html += '<div class="wr-help"><button type="button" class="btn-text" data-evening="hint">힌트 보기</button><button type="button" class="btn-text" data-evening="unknown">모르겠어요</button></div>';
    } else if (q.mode === "input" || q.mode === "order") {
      const ready = q.mode === "order" ? draft.selected.length === q.orderLength : true;
      html +=
        '<div class="wr-self">' +
        (q.mode === "order" ? '<button type="button" class="btn-secondary" data-evening="order-undo"' + (draft.selected.length ? "" : " disabled") + ">하나 지우기</button>" : "") +
        '<button type="button" class="btn-primary" data-evening="check"' + (ready ? "" : " disabled") + ">확인</button></div>" +
        '<div class="wr-help"><button type="button" class="btn-text" data-evening="hint">힌트 보기</button><button type="button" class="btn-text" data-evening="unknown">모르겠어요</button></div>';
    } else {
      html += '<p class="wr-empty">이 문제는 지금 열 수 없어요. 다음 문제로 넘어가 주세요.</p>';
    }
    html += "</main>";
    if (result)
      html +=
        '<footer class="study-dock"><button type="button" class="btn-primary" data-evening="next">' +
        (session.index + 1 >= session.tasks.length ? "결과 보기" : "다음 문제") +
        "</button></footer>";
    return html;
  }

  function render() {
    const el = screen();
    if (!el) return;
    try {
      let s = null;
      if (practice && (view === "question" || view === "complete")) {
        s = Iroha.practice.current();
        if (!s.task) view = "complete";
      } else if (view === "question" || view === "complete") {
        const root = wrong.read();
        if (root.session?.date !== Iroha.time.seoulDay()) view = "select";
        else {
          s = wrong.current(root);
          if (!s.task) view = "complete";
        }
      }
      el.dataset.view = view;
      el.innerHTML = view === "question" ? questionHTML(s) : view === "complete" ? (practice ? practiceCompleteHTML() : completeHTML()) : selectHTML();
    } catch (error) {
      el.innerHTML = header("기록 확인") + '<main class="card wr-body"><p role="alert">' + esc(error.message) + '</p><button type="button" class="btn-primary" data-evening="home">홈으로</button></main>';
    }
    const focus = el.querySelector("#eveningResult,#eveningQuestionTitle,h2");
    if (focus) {
      focus.tabIndex = -1;
      focus.focus?.({ preventScroll: true });
    }
  }
  function home() {
    stopAudio();
    Iroha.ui.active.slot = null;
    view = "select";
    practice = false;
    Iroha.ui.home.go("screen-zen");
    document.dispatchEvent(new Event("iroha-home-updated"));
  }
  function back() {
    if (view !== "select" && fromSelect) return open();
    if (origin === "screen-practice" && Iroha.ui.nav?.openPractice) {
      stopAudio();
      Iroha.ui.active.slot = null;
      view = "select";
      practice = false;
      return Iroha.ui.nav.openPractice();
    }
    return home();
  }
  /** Open the screen at its selection view (old app.startWrongNote). */
  function open() {
    fromSelect = false;
    view = "select";
    practice = false;
    stopAudio();
    show();
    render();
  }
  function speak() {
    try {
      const { row, task } = engine().current();
      const q = wrong.reviewQuestion(row);
      const listening = row.family === "exam-listening";
      const ref = recordedRef(row);
      const control = screen()?.querySelector("[data-evening='audio']") || null;
      const played = ref
        ? Iroha.recorded.playStudy(ref, "evening", control)
        : Iroha.audio.media.speak(q.audio, listening ? Iroha.ui.settings?.listenRate?.() || 0.8 : undefined);
      if (!listening) return played;
      const key = openKey(task);
      return Promise.resolve(played).then((r) => {
        // Heard to the end: open the sentence and the choices, as on the 청해 screen.
        if (r?.ok === false || opened.has(key) || view !== "question") return r;
        const now = engine().current();
        if (now?.task?.id !== task.id || now.session?.answers?.[task.id]) return r;
        opened.add(key);
        render();
        return r;
      });
    } catch (error) {
      toast(error.message, 3000);
    }
  }
  /** One answer choice again, as on the 청해 screen: the recorded A–D part when there is one, else the device voice. */
  function speakChoice(index) {
    const { row } = engine().current();
    if (!row || !Number.isInteger(index)) return;
    const { source } = wrong.sourceOf(...wrong.splitKey(row.sourceKey));
    const control = screen()?.querySelector("[data-evening='choice-audio'][data-value='" + index + "']") || null;
    const ref = recordedRef(row), range = source?.audioChoiceRanges?.[index];
    if (ref && range) return Iroha.recorded.play(ref, range, { control, choiceIndex: index });
    const c = source?.choices?.[index];
    if (c) return Iroha.audio.media.speak(c.tts || c.reading || c.full, Iroha.ui.settings?.listenRate?.() || 0.8);
  }
  function dispatch(action, value) {
    try {
      if (action === "home") return home();
      if (action === "back") return back();
      if (action === "select") return open();
      if (action === "practice") return startPractice();
      if (action === "start") {
        if (!wrong.start(value || "all")) {
          view = "select";
          toast("지금 풀 수 있는 오답이 없어요.");
          return render();
        }
        view = "question";
        fromSelect = true;
        return render();
      }
      if (action === "audio") return speak();
      if (action === "choice-audio") return speakChoice(Number(value));
      if (action === "open") {
        const { task } = engine().current();
        if (task) opened.add(openKey(task));
        return render();
      }
      if (action === "choice") {
        if (!engine().patch((d) => { d.selected = [value]; })) return;
        engine().grade("check");
        return render();
      }
      if (action === "order-pick") {
        engine().patch((d) => { if (!d.selected.includes(String(value))) d.selected = [...d.selected, String(value)]; });
        return render();
      }
      if (action === "order-undo") {
        engine().patch((d) => { d.selected = d.selected.slice(0, -1); });
        return render();
      }
      if (action === "check") {
        const box = screen()?.querySelector("#wrInput");
        if (box) {
          if (!box.value.trim()) return toast("답을 입력해 주세요.");
          engine().patch((d) => { d.input = box.value; });
        }
        engine().grade("check");
        return render();
      }
      if (action === "hint") {
        engine().patch((d) => { d.hinted = true; });
        return render();
      }
      if (action === "reveal") {
        engine().patch((d) => { d.revealed = true; });
        return render();
      }
      if (["unknown", "self-good", "self-wrong", "self-partial"].includes(action)) {
        engine().grade(action);
        return render();
      }
      if (action === "next") {
        stopAudio();
        engine().next();
        return render();
      }
    } catch (error) {
      toast(error.message, 3500);
    }
  }
  /** Open 오늘 틀린 문제 연습 (old startPractice). */
  function startPractice() {
    try {
      stopAudio();
      const here = !!screen()?.classList.contains("active");
      fromSelect = here && view === "select";
      const why = Iroha.practice.start();
      if (why) {
        // Nothing to practise: say so where the button was, without opening 오답 복습.
        if (here) {
          practice = false;
          view = "select";
          render();
        }
        return toast(why, 3200);
      }
      show();
      practice = true;
      view = "question";
      render();
    } catch (error) {
      toast(error.message, 3500);
    }
  }
  function install() {
    const el = screen();
    if (!el) return;
    el.addEventListener("click", (e) => {
      const b = e.target.closest("button[data-evening]");
      if (b && !b.disabled) dispatch(b.dataset.evening, b.dataset.value);
    });
    el.addEventListener("keydown", (e) => {
      if (e.key === "Enter" && e.target.id === "wrInput" && !e.isComposing) {
        e.preventDefault();
        dispatch("check");
      }
    });
  }
  Iroha.ui.wrong = Object.freeze({ open, render, install, dispatch, startPractice });
})();
