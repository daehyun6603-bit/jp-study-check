// Explanation after an answer: one look for 청해·독해 복습, 새 학습, 단원 연습 and 오답 복습.
// Each Japanese line has its Korean translation right under it, every choice shows its meaning,
// and the 해설 comes last. Readings follow the 읽는 법 switch (html.furi-off) like every other ruby.
(() => {
  "use strict";
  const Iroha = window.Iroha;
  const { reading } = Iroha;
  const esc = (v) => reading.escapeHTML(String(v ?? ""));
  const LETTERS = "ABCDEFGHIJ";
  const gloss = () => Iroha.gloss || { phrases: {}, choices: {} };
  const clean = (v) => String(v ?? "").trim();
  const norm = (v) => clean(v).replace(/\s+/g, "");

  /** Korean meaning of an answer phrase; "a / b" (two blanks) is read part by part. */
  // Words whose meaning depends on how they are read here (方 as ほう is "편", not "분").
  const BY_READING = { "方|ほう": "편, 쪽" };
  /** Korean meaning of an answer phrase; "a / b" (two blanks) is read part by part. readings: one per part. */
  function phraseKo(text, readings) {
    const t = clean(text);
    if (!t) return "";
    const g = gloss().phrases;
    const parts = t.split(/\s+\/\s+/);
    const rd = Array.isArray(readings) ? readings : [];
    const one = (p, i) => BY_READING[p + "|" + clean(rd[i])] || g[p];
    if (parts.length === 1) return one(t, 0) || "";
    if (g[t]) return g[t];
    // One meaning per gap, numbered like the gaps: "① 심하게 ② 의사".
    if (parts.every((p, i) => one(p, i))) return parts.map((p, i) => "①②③④⑤⑥⑦⑧⑨⑩"[i] + " " + one(p, i)).join(" ");
    return "";
  }
  /** Meaning of one textbook choice: its own ko, else the meaning written for it here. */
  function choiceKo(unit, id, index, choice) {
    return clean(choice?.ko) || clean(gloss().choices[unit + ":" + id]?.[index]) || "";
  }

  /** Lines of a passage with the translation of each line. Falls back to one translation under all lines. */
  function pairs(full, read, ko) {
    const ja = String(full || "").split("\n");
    const rd = String(read || "").split("\n");
    const rows = ja.map((t, i) => ({ ja: t.trim(), r: rd.length === ja.length ? (rd[i] || "").trim() : "" })).filter((x) => x.ja);
    const k = clean(ko);
    if (rows.length > 1 && k) {
      let kos = k.split("\n").map(clean).filter(Boolean);
      if (kos.length !== rows.length) kos = k.split(/\s+\/\s+/).map(clean).filter(Boolean);
      if (kos.length === rows.length) return { rows: rows.map((x, i) => ({ ...x, ko: kos[i] })), rest: "" };
    }
    if (rows.length === 1 && k) return { rows: [{ ...rows[0], ko: k }], rest: "" };
    return { rows, rest: k };
  }

  /** Pictures known to be absent from the app (none now: the 025 set was re-added from the book on 2026-12-18). */
  const MISSING_PHOTO = null;
  const photoMissing = (src) => !!MISSING_PHOTO && MISSING_PHOTO.test(String(src || ""));
  /** Photo or, when the picture is not in the app, where to find it in the book. */
  /** 024 pictures are in the app but its questions carry no photoSrc (the old photo024 runtime linked them by number). */
  const PHOTO024 = ["7b36e4a38b84", "1fc755df77e8", "bbbc49d3f0d6", "5267ae8f1d36", "0cf9577f76fa", "9703ffb5fcca", "763b19716c3f", "b995fee598fb", "670a2707cb8d", "977db37d532f"];
  function photoSrcOf(source) {
    if (source.photoSrc) return source.photoSrc;
    const n = Number(source.sourceNo || source.id);
    if (source.group === "photo-practice024" && PHOTO024[n - 1])
      return "/study-photos/photo-practice024-" + String(n).padStart(2, "0") + "-" + PHOTO024[n - 1] + ".webp";
    return "";
  }
  function photoHTML(source, { answered = false } = {}) {
    if (!source) return "";
    const src = photoSrcOf(source);
    if (src && !photoMissing(src))
      return '<figure class="wr-photo"><img src="' + esc(src) + '" alt="' + esc(source.scene || "문제 사진") + '"></figure>';
    if (src) {
      const where = [source.sourcePage ? "교재 " + source.sourcePage + "쪽" : "", source.sourceNo ? source.sourceNo + "번" : ""].filter(Boolean).join(" ");
      return (
        '<div class="xp-photo-missing"><p>이 사진은 앱에 없어요. ' + esc(where ? where + " 사진을" : "교재 사진을") + " 보면서 풀어 주세요.</p>" +
        (source.scene ? "<p>장면 · " + esc(source.scene) + "</p>" : "") +
        "</div>"
      );
    }
    return source.scene ? '<p class="wr-scene">' + esc(source.scene) + "</p>" : "";
  }

  /** Explanation text without bookkeeping: source tags (교재 쪽·음원·대본), the printed answer and the translation again. */
  const META = /^(교재 .*(\d+쪽|\d+번)(\(.*\))?|해설집 .*|실전 모의 테스트 질문 \d+번|사용자가 보낸 문항 글|원음 대조|JPT\d+_\d+\.mp3|음원 .*|.*원음 \d+|제공 대본|문맥 기준 답안(\(.*\))?|인쇄 답안.*|녹음 대본.*)$/;
  const META_TAIL = /\s*\((원음·)?문맥 기준 답안\)/g;
  const META_SENTENCE = /(제공해 주신 정답|반영했습니다|판정했습니다)/;
  const loose = (v) => String(v || "").replace(/(^|\s)[A-Z][:：]\s*/g, " ").replace(/[\s/·.。、,，?？!！]/g, "");
  function tidy(text, ko) {
    const k = loose(ko);
    return String(text || "")
      .split("\n")
      .map((line) => {
        if (/^\s*교재 정답\s*[:：]/.test(line)) return "";
        let rest = line
          .split(/\s+·\s+/)
          .map(clean)
          .filter((seg) => seg && !META.test(seg))
          .join(" · ");
        rest = rest
          .split(/(?<=[.。])\s+/)
          .filter((t) => !META_SENTENCE.test(t))
          .join(" ")
          .replace(META_TAIL, "");
        if (k && loose(rest) === k) return "";
        return clean(rest);
      })
      .filter(Boolean)
      .join("\n");
  }
  const jaHTML = (t, r) => reading.furigana(t || "", r || "");
  const textBlock = (t) =>
    String(t || "")
      .split("\n")
      .map(clean)
      .filter(Boolean)
      .map((p) => "<p>" + esc(p) + "</p>")
      .join("");

  /**
   * One explanation section.
   * correct: bool; answerLetter: "B"; resultId: id for the heading (focus); answerHTML: the answer when there are no choices;
   * lines: [{ja, r, ko, html?}] (html = ready ruby markup); rest: translation that could not be split;
   * choices: [{ja, r, html?, ko, note, answer, picked, audio?}] (audio = extra html, e.g. a replay button);
   * notes: [{label, text}] (ko = the sentence's translation, so the 해설 does not repeat it); actions: html for the buttons at the end.
   */
  function render(o) {
    const correct = !!o.correct;
    let html = '<section class="wr-feedback xp ' + (correct ? "is-correct" : "is-wrong") + '">';
    html +=
      "<h3 class=\"xp-result\"" + (o.resultId ? ' id="' + esc(o.resultId) + '" tabindex="-1"' : "") + ">" +
      (correct ? "정답입니다" : "오답입니다") +
      (!correct && o.answerLetter ? " <span>정답 " + esc(o.answerLetter) + "</span>" : "") +
      "</h3>";
    if (o.answerHTML) html += '<p class="xp-answer"><span>정답</span> <strong lang="ja">' + o.answerHTML + "</strong></p>";
    const lines = (o.lines || []).filter((l) => l && (l.ja || l.html));
    if (lines.length || clean(o.rest)) {
      html += '<div class="xp-block"><h4>' + esc(o.linesTitle || "문장") + "</h4>";
      html += lines
        .map(
          (l) =>
            '<div class="xp-pair"><p lang="ja">' + (l.speaker ? "<b>" + esc(l.speaker) + "</b> " : "") + (l.html || jaHTML(l.ja, l.r)) + "</p>" +
            (clean(l.ko) ? '<p class="xp-ko">' + esc(l.ko) + "</p>" : "") +
            "</div>",
        )
        .join("");
      if (clean(o.rest))
        html += '<div class="xp-pair">' + String(o.rest).split("\n").map(clean).filter(Boolean).map((t) => '<p class="xp-ko">' + esc(t) + "</p>").join("") + "</div>";
      html += "</div>";
    }
    const choices = o.choices || [];
    if (choices.length) {
      html += '<div class="xp-block"><h4>보기</h4><ol class="xp-choices">';
      html += choices
        .map((c, i) => {
          const cls = c.answer ? " is-answer" : c.picked ? " is-picked" : "";
          const tag = c.answer ? "정답" : c.picked ? "내 답" : "";
          return (
            '<li class="xp-choice' + cls + '">' +
            '<span class="xp-letter">' + LETTERS[i] + "</span>" +
            '<div class="xp-choice-body">' +
            '<p lang="ja">' + (c.html || jaHTML(c.ja, c.r)) + "</p>" +
            (clean(c.ko) ? '<p class="xp-ko">' + esc(c.ko) + "</p>" : "") +
            (clean(c.note) ? '<p class="xp-note">' + esc(c.note) + "</p>" : "") +
            (c.audio || "") +
            "</div>" +
            (tag ? '<em class="xp-tag">' + tag + "</em>" : "") +
            "</li>"
          );
        })
        .join("");
      html += "</ol></div>";
    }
    const notes = (o.notes || []).map((n) => n && { ...n, text: tidy(n.text, o.ko) }).filter((n) => n && clean(n.text));
    const seen = new Set();
    const uniq = notes.filter((n) => {
      const k = norm(n.text);
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    });
    if (uniq.length) {
      html += '<div class="xp-block xp-explain"><h4>해설</h4>';
      html += uniq.map((n) => (n.label ? '<p class="xp-label">' + esc(n.label) + "</p>" : "") + textBlock(n.text)).join("");
      html += "</div>";
    }
    html += o.actions || "";
    html += "</section>";
    return html;
  }

  /** Per-choice reasons worth showing: drop the ones repeated across choices or already in the 해설. */
  function choiceNotes(whys, explained) {
    const count = new Map();
    for (const w of whys) if (clean(w)) count.set(norm(w), (count.get(norm(w)) || 0) + 1);
    const shown = new Set((explained || []).map(norm));
    return whys.map((w) => (clean(w) && count.get(norm(w)) === 1 && !shown.has(norm(w)) ? clean(w) : ""));
  }

  Iroha.explain = Object.freeze({ phraseKo, choiceKo, pairs, tidy, photoMissing, photoHTML, render, choiceNotes, LETTERS });
})();
