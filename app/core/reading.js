// Readings: ruby markup for Japanese text (old v46 furigana(), unchanged logic).
// Also exposed as window.furigana / window.escapeHTML because keep-layer files (word examples)
// look for those globals.
(() => {
  "use strict";
  function escapeHTML(e) {
    return String(e).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  }
  function furigana(written, reading) {
    const source = String(written ?? "");
    const supplied = String(reading ?? "");
    if (!source || !supplied || source === supplied || !/[\u3400-\u9fff々]/u.test(source)) return escapeHTML(source);
    if (/[\u3400-\u9fff々가-힣ㄱ-ㅎㅏ-ㅣ]/u.test(supplied)) return escapeHTML(source);
    const hira = (value) =>
      String(value)
        .normalize("NFKC")
        .replace(/[ァ-ヶ]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 96));
    // Paired dot-delimited vocabulary is multiple independent words, not one
    // pronunciation alignment. Splitting both sides prevents ruby spillover.
    if (/[・･]/u.test(source) && /[・･]/u.test(supplied)) {
      const left = source.split(/([・･])/u),
        right = supplied.split(/([・･])/u);
      if (
        left.length === right.length &&
        left.length >= 3 &&
        left.every((piece, index) => (index % 2 === 0 ? !!piece : piece === "・" || piece === "･")) &&
        right.every((piece, index) => (index % 2 === 0 ? !!piece : piece === "・" || piece === "･"))
      ) {
        return left.map((piece, index) => (index % 2 === 1 ? escapeHTML(piece) : furigana(piece, right[index]))).join("");
      }
    }
    const alternatives = [
      ...new Set(
        supplied
          .split(/[／/]/)
          .map((value) => hira(value).trim())
          .filter(Boolean),
      ),
    ];
    if (
      /^[\u3400-\u9fff々]+$/u.test(source) &&
      alternatives.length > 1 &&
      alternatives.every((value) => /^[ぁ-ゖー]+$/u.test(value))
    )
      return "<ruby>" + escapeHTML(source) + "<rt>" + escapeHTML(alternatives.join("／")) + "</rt></ruby>";
    const compact = (value) =>
      hira(value).replace(/[\s\u3000。、，,.「」『』【】〔〕（）()［］\[\]・･！？!?：:；;…~～〜\-–—\/_＿]/g, "");
    const spoken = compact(supplied);
    // Spaces in the reading mark word breaks; prefer ruby that ends on one.
    const breaks = new Set();
    {
      let count = 0;
      for (const c of supplied) {
        if (/\s/u.test(c)) breaks.add(count);
        else count += compact(c).length;
      }
    }
    if (!spoken || spoken.length > 900 || source.length > 750) return escapeHTML(source);
    const chunks =
      source.match(
        /\([ぁ-ゖァ-ヺー\s]*\)|（[ぁ-ゖァ-ヺー\s]*）|[\u3400-\u9fff々0-9０-９ヶヵゕゖ]+|[ぁ-ゖァ-ヺー]+|[A-Za-zＡ-Ｚａ-ｚ%％]+|[\s\S]/g,
      ) || [];
    const segments = chunks.map((text) => {
      const kanji = /[\u3400-\u9fff々]/u.test(text);
      const kana = /^[ぁ-ゖァ-ヺー]+$/u.test(text);
      const opaque = !kanji && /^[A-Za-zＡ-Ｚａ-ｚ0-9０-９%％]+$/u.test(text);
      return { text, type: kanji ? "kanji" : kana ? "kana" : opaque ? "opaque" : "separator", norm: compact(text) };
    });
    const memo = new Map();
    function solve(i, pos) {
      const key = i * (spoken.length + 1) + pos;
      if (memo.has(key)) return memo.get(key);
      if (i === segments.length) {
        const tail = pos === spoken.length ? { cost: 0, end: pos } : null;
        memo.set(key, tail);
        return tail;
      }
      const seg = segments[i];
      if (seg.type === "separator") {
        const next = solve(i + 1, pos);
        const result = next ? { cost: next.cost, end: pos } : null;
        memo.set(key, result);
        return result;
      }
      if (seg.type === "kana") {
        const length = seg.norm.length;
        if (!spoken.startsWith(seg.norm, pos)) {
          memo.set(key, null);
          return null;
        }
        const next = solve(i + 1, pos + length);
        const result = next ? { cost: next.cost, end: pos + length } : null;
        memo.set(key, result);
        return result;
      }
      let best = null;
      const kanjiCount = (seg.text.match(/[\u3400-\u9fff々]/g) || []).length;
      const numCount = (seg.text.match(/[0-9０-９]/g) || []).length;
      const typical = seg.type === "kanji" ? 1.85 * kanjiCount + 1.8 * numCount : 2 * seg.text.length;
      const maxSlice = seg.type === "kanji" ? 7 * kanjiCount + 7 * numCount + 3 : 8 * seg.text.length + 7;
      const min = seg.type === "kanji" ? 1 : 0;
      const maximum = Math.min(spoken.length - pos, maxSlice);
      for (let length = min; length <= maximum; length++) {
        const slice = spoken.slice(pos, pos + length);
        if (seg.type === "kanji" && !/[ぁ-ゖー]/u.test(slice)) continue;
        const next = solve(i + 1, pos + length);
        if (!next) continue;
        let cost = Math.pow(length - typical, 2) * 0.52;
        if (seg.type === "kanji") {
          if (/[A-Za-z]/.test(slice)) cost += 45;
          // A reading never begins with a small kana, a long mark or ん.
          if (/^[ぁぃぅぇぉっゃゅょゎゕゖーん]/u.test(slice)) cost += 60;
          if (/^\s/u.test(segments[i + 1]?.text || "") && breaks.has(pos + length)) cost -= 6;
        } else if (seg.norm && slice === seg.norm) cost -= 8;
        const total = cost + next.cost;
        if (!best || total < best.cost) best = { cost: total, end: pos + length };
      }
      memo.set(key, best);
      return best;
    }
    const alignment = solve(0, 0);
    if (!alignment) return escapeHTML(source);
    let position = 0;
    let out = "";
    for (let i = 0; i < segments.length; i++) {
      const seg = segments[i],
        next = memo.get(i * (spoken.length + 1) + position);
      if (!next) return escapeHTML(source);
      const value = spoken.slice(position, next.end);
      if (seg.type === "kanji" && /[ぁ-ゖー]/u.test(value))
        out += "<ruby>" + escapeHTML(seg.text) + "<rt>" + escapeHTML(value) + "</rt></ruby>";
      else out += escapeHTML(seg.text);
      position = next.end;
    }
    return out;
  }
  // Question sentences with a blank (v46:610-662, 874-903, copied as they are).
  function blankFurigana(e, t, n, s, targetIndex) {
    ((e = String(e || "")), (n = String(n || "")));
    const r = targetIndex === undefined ? e.indexOf(n) : targetIndex;
    if (targetIndex !== undefined && (!Number.isInteger(r) || r < 0 || e.slice(r, r + n.length) !== n))
      throw new RangeError("빈칸 대상 위치가 원문과 일치하지 않습니다.");
    if (-1 === r || !n) return furigana(e, t);
    const a = furigana(e, t);
    if ("undefined" == typeof document) return escapeHTML(e.slice(0, r)) + s + escapeHTML(e.slice(r + n.length));
    const i = document.createElement("template");
    i.innerHTML = a;
    const o = r,
      c = r + n.length;
    let l = 0,
      d = !1,
      u = "";
    return (
      Array.from(i.content.childNodes).forEach((e) => {
        const t = ((e) =>
            e.nodeType === Node.TEXT_NODE
              ? e.textContent || ""
              : e.nodeType === Node.ELEMENT_NODE && "RUBY" === e.tagName
                ? Array.from(e.childNodes)
                    .filter((e) => !(e.nodeType === Node.ELEMENT_NODE && "RT" === e.tagName))
                    .map((e) => e.textContent || "")
                    .join("")
                : e.textContent || "")(e),
          n = l,
          r = l + t.length;
        if (r > o && n < c) {
          const e = Math.max(0, o - n),
            r = Math.min(t.length, c - n);
          (e > 0 && (u += escapeHTML(t.slice(0, e))),
            d || ((u += s), (d = !0)),
            r < t.length && (u += escapeHTML(t.slice(r))));
        } else u += ((e) => (e.nodeType === Node.TEXT_NODE ? escapeHTML(e.textContent || "") : e.outerHTML))(e);
        l = r;
      }),
      d ? u : escapeHTML(e.slice(0, r)) + s + escapeHTML(e.slice(r + n.length))
    );
  }
  function questionHasAnswer(text, answer) {
    const compact = (value) =>
      String(value || "")
        .normalize("NFKC")
        .replace(/\s+/g, "");
    const source = compact(text);
    return String(answer || "")
      .split(/\n|[／/]| · /u)
      .some((value) => {
        const part = compact(value);
        return part && !/^[A-D]$/u.test(part) && source.includes(part);
      });
  }
  function questionFurigana(written, reading, answer) {
    const source = String(written || ""),
      gaps = [...source.matchAll(/〔\s*[_＿]+\s*〕|[_＿]{2,}|（[\s　]*）|\([\s　]+\)/gu)];
    if (!gaps.length) return furigana(source, reading);
    if (gaps.length !== 1 || !answer) return escapeHTML(source);
    const gap = gaps[0],
      full = source.slice(0, gap.index) + answer + source.slice(gap.index + gap[0].length);
    return questionBlankFurigana(source, full, reading, answer, escapeHTML(gap[0]));
  }
  function questionBlankFurigana(question, full, reading, answer, marker) {
    const source = String(question || ""),
      value = String(answer || "");
    const gaps = [...source.matchAll(/〔\s*[_＿]+\s*〕|[_＿]{2,}|（[\s　]*）|\([\s　]+\)/gu)];
    if (gaps.length !== 1 || !value) return escapeHTML(source);
    const gap = gaps[0],
      start = gap.index;
    const filled = source.slice(0, start) + value + source.slice(start + gap[0].length);
    const compact = (text) => String(text || "").replace(/\s+/g, "");
    if (compact(filled) === compact(full)) return blankFurigana(filled, reading, value, marker, start);
    const reference = String(full || ""),
      offset = reference ? filled.indexOf(reference) : -1;
    const index = start - offset;
    if (offset >= 0 && index >= 0 && reference.slice(index, index + value.length) === value)
      return (
        escapeHTML(filled.slice(0, offset)) +
        blankFurigana(reference, reading, value, marker, index) +
        escapeHTML(filled.slice(offset + reference.length))
      );
    return escapeHTML(source.slice(0, start)) + marker + escapeHTML(source.slice(start + gap[0].length));
  }
  const Iroha = (window.Iroha = window.Iroha || {});
  Iroha.reading = Object.freeze({ furigana, escapeHTML, questionFurigana, questionHasAnswer });
  window.furigana = furigana;
  window.escapeHTML = escapeHTML;
})();
