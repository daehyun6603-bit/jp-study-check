// Shared rules for showing a textbook question (v46:663-749, copied as they are): which part is a reading question,
// what to hide before answering, drill option order and prompt, and the blank sentence of a listening item.
// Presentation only: none of these change a question, its correct option or any record.
(() => {
  "use strict";
  const escapeHTML = (v) => window.Iroha.reading.escapeHTML(v);
  const furigana = (w, r) => window.Iroha.reading.furigana(w, r);
  function isReadingQuestion(source) {
    return source?.kind === "meaning" && (source.group === "reading" || /표기|읽|読み/u.test(source.prompt || ""));
  }
  /* Presentation-only: never change the item, correct option or review state.
     Mixed reading/orthography prompts are classified by the marked target and
     the actual answer's surface/reading, not by the global furigana preference. */
  function examAnswerConceal(source) {
    const none = { stem: false, choices: false };
    if (!isReadingQuestion(source)) return none;
    const prompt = String(source.prompt || "");
    const marked = (source.segments || []).filter((p) => p && typeof p === "object");
    const target = String(marked[0]?.text ?? marked[0]?.t ?? "");
    const correct = source.choices?.[source.correct];
    const answer = String(correct?.full || correct?.text || source.answers?.[0]?.[0] || "");
    const sound = String(correct?.reading || source.answers?.[0]?.[1] || "");
    const kanji = /[\u3400-\u9fff々]/u,
      kana = /^[ぁ-ゖァ-ヺー\s・]+$/u;
    const norm = (v) =>
      String(v)
        .normalize("NFKC")
        .replace(/[ァ-ヶ]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 96))
        .replace(/\s+/g, "");
    const explicitReading = /올바른 읽기|읽는 법|발음|読み方/u.test(prompt) && !/표기/u.test(prompt);
    const explicitSpelling = /한자 표기/u.test(prompt) && !/읽기/u.test(prompt);
    if (explicitReading) return { stem: true, choices: false };
    if (explicitSpelling) return { stem: false, choices: true };
    if (/표기|읽기|읽는 법|読み/u.test(prompt) && target) {
      if (kanji.test(target) && kana.test(answer)) return { stem: true, choices: false };
      if (kana.test(target) && kanji.test(answer) && norm(target) === norm(sound)) return { stem: false, choices: true };
    }
    return none;
  }
  /* Deterministic per-round presentation order, with stable answer IDs.
     Only independently scored conjugation drills may use this function. */
  /* A printed erroneous kanji spelling is not a vocabulary reading.
     Match canonical source text as well as newly compiled choices so that old
     stored descriptors preserve ordering, IDs, and correct/incorrect results. */
  function examInvalidSpelling(source, choice) {
    const text = String(
      choice?.full ??
        choice?.text ??
        (Array.isArray(choice?.parts) ? choice.parts.map((p) => p?.t ?? p?.text ?? "").join("") : ""),
    );
    return !!source?.choices?.some((c) => c.invalidSpelling === true && String(c.full ?? c.text ?? "") === text);
  }
  function examChoiceMarkup(source, choice, render, conceal = false) {
    const text = String(
      choice?.full ??
        choice?.text ??
        (Array.isArray(choice?.parts) ? choice.parts.map((p) => p?.t ?? p?.text ?? "").join("") : ""),
    );
    if (conceal) return '<span data-answer-concealed="reading">' + escapeHTML(text) + "</span>";
    if (examInvalidSpelling(source, choice)) return '<span data-invalid-spelling="true">' + escapeHTML(text) + "</span>";
    return render();
  }
  function examDrillOrder(options, seed) {
    const out = options.slice();
    let state = 2166136261;
    for (const char of String(seed)) state = Math.imul(state ^ char.charCodeAt(0), 16777619) >>> 0;
    for (let i = out.length - 1; i > 0; i--) {
      state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
      const j = state % (i + 1);
      [out[i], out[j]] = [out[j], out[i]];
    }
    return out;
  }
  function examDrillPrompt(source) {
    const prompt = String(source?.prompt || "");
    const arrow = prompt.indexOf("→"),
      base = String(source?.choices?.[source.correct]?.full || source?.answers?.[0]?.[0] || "").trim();
    const meaning = String(source?.ko || "").trim();
    if (
      source?.kind === "drill" &&
      arrow >= 0 &&
      base &&
      prompt.slice(0, arrow).trim() === base &&
      /[가-힣]/u.test(meaning)
    )
      return meaning + " " + prompt.slice(arrow);
    return prompt;
  }
  function examListeningBlank(source) {
    if (typeof source?.blankFull === "string" && source.blankFull.trim()) return source.blankFull;
    let stem = String(source?.full || "");
    for (const pair of source?.answers || []) if (pair?.[0]) stem = stem.replace(pair[0], "＿＿");
    return stem;
  }

  // v46:767-857, as it is.
/* Align the canonical complete sentence first, then mask the exact display
   gaps. A ruby token crossing a gap is never emitted, preventing answer leakage. */
function examMaskedFurigana(source, masked) {
  const view = String(masked ?? "");
  const pieces = view.split(/([_＿]{2,})/u),
    isGap = (x) => /^[_＿]{2,}$/u.test(x);
  if (!pieces.some(isGap)) return furigana(view, source?.reading || "");
  const mark = (v) => '<span data-question-emphasis="blank">' + escapeHTML(v) + "</span>";
  const plain = () => pieces.map((p) => (isGap(p) ? mark(p) : escapeHTML(p))).join("");
  const supplied = String(source?.blankReading || source?.reading || "");
  const maskedReading = () => {
    if (
      (supplied.match(/[_＿]{2,}/gu) || []).length !== pieces.filter(isGap).length ||
      /[\u3400-\u9fff々]/u.test(supplied)
    )
      return "";
    const value = furigana(view, supplied);
    return value.includes("<ruby") && !/[\u3400-\u9fff々]/u.test(value.replace(/<ruby\b[^>]*>[\s\S]*?<\/ruby>/gu, ""))
      ? value.replace(/[_＿]{2,}/gu, mark)
      : "";
  };
  const explicit = maskedReading();
  const regexEscape = (v) => v.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const pattern = new RegExp("^" + pieces.map((p) => (isGap(p) ? "([\\s\\S]+?)" : regexEscape(p))).join("") + "$", "u");
  const candidates =
    source?.kind === "blank"
      ? [
          [source.studyFull, source.studyReading],
          [source.full, source.reading],
        ]
      : [
          [source?.full, source?.reading],
          [source?.studyFull, source?.studyReading],
        ];
  for (const [full, reading] of candidates) {
    if (typeof full !== "string" || !reading || /[_＿]{2,}/u.test(full)) continue;
    const matched = pattern.exec(full);
    if (!matched) continue;
    let cursor = 0,
      capture = 1;
    const gaps = [];
    for (const piece of pieces) {
      if (isGap(piece)) {
        const text = matched[capture++];
        gaps.push({ start: cursor, end: cursor + text.length, marker: piece });
        cursor += text.length;
      } else cursor += piece.length;
    }
    if (cursor !== full.length) continue;
    const ruby = furigana(full, reading);
    if (!ruby.includes("<ruby")) continue;
    const template = document.createElement("template");
    template.innerHTML = ruby;
    const tokens = [];
    cursor = 0;
    for (const node of template.content.childNodes) {
      const isRuby = node.nodeType === Node.ELEMENT_NODE && node.tagName === "RUBY";
      const text = isRuby
        ? Array.from(node.childNodes)
            .filter((n) => !(n.nodeType === Node.ELEMENT_NODE && ["RT", "RP"].includes(n.tagName)))
            .map((n) => n.textContent || "")
            .join("")
        : node.textContent || "";
      tokens.push({ start: cursor, end: cursor + text.length, text, html: isRuby ? node.outerHTML : escapeHTML(text) });
      cursor += text.length;
    }
    if (cursor !== full.length || tokens.map((t) => t.text).join("") !== full) continue;
    const visible = (start, end) =>
      tokens
        .filter((t) => t.end > start && t.start < end)
        .map((t) =>
          t.start >= start && t.end <= end
            ? t.html
            : escapeHTML(t.text.slice(Math.max(0, start - t.start), Math.min(t.text.length, end - t.start))),
        )
        .join("");
    let result = "",
      pos = 0;
    for (const gap of gaps) {
      result += visible(pos, gap.start) + mark(gap.marker);
      pos = gap.end;
    }
    const rendered = result + visible(pos, full.length);
    return explicit && /[\u3400-\u9fff々]/u.test(rendered.replace(/<ruby\b[^>]*>[\s\S]*?<\/ruby>/gu, ""))
      ? explicit
      : rendered;
  }
  // A malformed or punctuation-mismatched source can only display its masked
  // surface. Never substitute the complete original when alignment fails.
  return explicit || plain();
}
  // iroha-complete-sentence-ruby-20261106, as it is.
  const completeSentenceRuby = (() => {
  "use strict";
  const own = (value) => String(value ?? "");
  const escape = (value) => escapeHTML(own(value));
  const kanji = /[\u3400-\u9fff々]/u;
  function fallback(source, labelFirst, concealReading) {
    return (source.segments || [])
      .map((part, i) => {
        const raw = typeof part === "string" ? part : part.text || part.t || "";
        const reading = source.segmentReadings?.[i] || "";
        const html =
          concealReading && typeof part !== "string"
            ? '<span data-answer-concealed="reading">' + escape(raw) + "</span>"
            : reading
              ? furigana(raw, reading)
              : escape(raw);
        if (typeof part === "string") return html;
        if (part.wholeSentence === true)
          return (
            '<u class="reading-sentence-target" data-question-emphasis="cue" data-reading-kind="whole" lang="ja">' +
            html +
            "</u>"
          );
        const label = part.label ? "<b>" + escape(part.label) + "</b>" : "";
        const under =
          '<u data-question-emphasis="cue" lang="ja">' + html + "</u>";
        return (
          '<span class="reading-segment"' +
          (label ? ' data-reading-label="' + escape(part.label) + '"' : "") +
          ">" +
          label +
          under +
          "</span>"
        );
      })
      .join("");
  }
  function render(source, labelFirst = false, concealReading = false) {
    if (!Array.isArray(source?.segments) || !source.segments.length)
      return furigana(source?.full || "", source?.reading || "");
    const segments = source.segments;
    const surface = segments
      .map((p) => (typeof p === "string" ? p : p.text || p.t || ""))
      .join("");
    let written = "",
      reading = "";
    if (surface === source.full) {
      written = own(source.full);
      reading = own(source.reading);
    } else if (surface === source.studyFull) {
      written = own(source.studyFull);
      reading = own(source.studyReading);
    } else return fallback(source, labelFirst, concealReading);
    if (!reading || !kanji.test(written))
      return fallback(source, labelFirst, concealReading);
    const complete = furigana(written, reading);
    if (!complete.includes("<ruby"))
      return fallback(source, labelFirst, concealReading);
    const template = document.createElement("template");
    template.innerHTML = complete;
    const tokens = [];
    for (const node of template.content.childNodes) {
      if (node.nodeType === Node.TEXT_NODE) {
        const text = node.textContent || "";
        for (let i = 0; i < text.length; i++)
          tokens.push({ plain: text[i], html: escape(text[i]) });
      } else if (
        node.nodeType === Node.ELEMENT_NODE &&
        node.tagName === "RUBY"
      ) {
        const plain = Array.from(node.childNodes)
          .filter(
            (child) =>
              !(
                child.nodeType === Node.ELEMENT_NODE &&
                ["RT", "RP"].includes(child.tagName)
              ),
          )
          .map((child) => child.textContent || "")
          .join("");
        tokens.push({ plain, html: node.outerHTML });
      } else return fallback(source, labelFirst, concealReading);
    }
    let cursor = 0,
      index = 0,
      result = "";
    for (const segment of segments) {
      const word =
        typeof segment === "string" ? segment : segment.text || segment.t || "";
      const end = cursor + word.length;
      let portion = "";
      while (cursor < end) {
        const token = tokens[index++];
        if (!token || !token.plain || cursor + token.plain.length > end)
          return fallback(source, labelFirst, concealReading);
        portion += token.html;
        cursor += token.plain.length;
      }
      if (typeof segment === "string") result += portion;
      else {
        if (concealReading)
          portion =
            '<span data-answer-concealed="reading">' + escape(word) + "</span>";
        if (segment.wholeSentence === true) {
          result +=
            '<u class="reading-sentence-target" data-question-emphasis="cue" data-reading-kind="whole" lang="ja">' +
            portion +
            "</u>";
          continue;
        }
        const label = segment.label
          ? "<b>" + escape(segment.label) + "</b>"
          : "";
        const under =
          '<u data-question-emphasis="cue" lang="ja">' + portion + "</u>";
        result +=
          '<span class="reading-segment"' +
          (label ? ' data-reading-label="' + escape(segment.label) + '"' : "") +
          ">" +
          label +
          under +
          "</span>";
      }
    }
    if (cursor !== written.length || index !== tokens.length)
      return fallback(source, labelFirst, concealReading);
    return result;
  }
  return Object.freeze({ render });
})();
  window.Iroha.examView = Object.freeze({ examMaskedFurigana, completeSentenceRuby, isReadingQuestion, examAnswerConceal, examInvalidSpelling, examChoiceMarkup, examDrillOrder, examDrillPrompt, examListeningBlank });
})();
