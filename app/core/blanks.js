// Blanks: one look for every fill-in gap in the app.
// The data writes a gap as a run of full-width low lines (＿＿＿), the 품사접속 bank as （　　）; iPhone fonts draw the first as "_ _ _".
// Every screen's gap becomes one solid underline, and when a sentence has two or more gaps they are
// numbered ① ② so they line up with answers written "① ひどく ② 医者".
(() => {
  "use strict";
  const Iroha = (window.Iroha = window.Iroha || {});
  const RUN = /＿{2,}|_{3,}|（　+）/g;
  const HAS_RUN = /＿{2,}|_{3,}|（　+）/;
  const NUMS = "①②③④⑤⑥⑦⑧⑨⑩";
  const SKIP = new Set(["SCRIPT", "STYLE", "TEXTAREA", "INPUT", "RT", "RP", "SELECT", "OPTION", "TITLE", "CODE", "PRE"]);
  const SEL = '[data-question-emphasis="blank"]';
  const SCOPE = "[data-blank-scope], p, li, h1, h2, h3, h4, button, label, td, th, div";

  const mark = (run) => {
    const s = document.createElement("span");
    s.setAttribute("data-question-emphasis", "blank");
    s.textContent = run;
    return s;
  };
  function skipped(node) {
    for (let el = node.parentElement; el; el = el.parentElement) {
      if (SKIP.has(el.tagName) || el.isContentEditable || el.hasAttribute("data-blank-skip")) return true;
      if (el.matches(SEL)) return true;
    }
    return false;
  }
  /** Wrap gap runs in text nodes under root. Text content stays the same (the low lines stay inside the span). */
  function wrap(root) {
    if (!root) return [];
    const found = [];
    const take = (n) => {
      if (n.nodeType === 3 && HAS_RUN.test(n.data) && !skipped(n)) found.push(n);
    };
    if (root.nodeType === 3) take(root);
    else if (root.nodeType === 1 || root.nodeType === 9 || root.nodeType === 11) {
      const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      for (let n = w.nextNode(); n; n = w.nextNode()) take(n);
    }
    const scopes = new Set();
    for (const n of found) {
      const parent = n.parentNode;
      if (!parent) continue;
      const frag = document.createDocumentFragment();
      let last = 0;
      n.data.replace(RUN, (run, at) => {
        if (at > last) frag.appendChild(document.createTextNode(n.data.slice(last, at)));
        frag.appendChild(mark(run));
        last = at + run.length;
        return run;
      });
      if (last < n.data.length) frag.appendChild(document.createTextNode(n.data.slice(last)));
      parent.replaceChild(frag, n);
      scopes.add(parent.closest ? parent.closest(SCOPE) || parent : parent);
    }
    return [...scopes];
  }
  /** Number the gaps inside each sentence that has two or more. */
  function number(scope) {
    if (!scope || !scope.querySelectorAll) return;
    const own = [...scope.querySelectorAll(SEL)].filter((b) => (b.parentElement.closest(SCOPE) || scope) === scope || scope.matches("[data-blank-scope]"));
    own.forEach((b, i) => {
      const label = own.length > 1 ? NUMS[i] || String(i + 1) : "";
      if ((b.getAttribute("data-blank-no") || "") !== label) {
        if (label) b.setAttribute("data-blank-no", label);
        else b.removeAttribute("data-blank-no");
      }
    });
  }
  function decorate(root) {
    const scopes = wrap(root);
    // Blanks already drawn as spans (examMaskedFurigana) are numbered too.
    if (root && root.querySelectorAll) for (const b of root.querySelectorAll(SEL)) scopes.push(b.parentElement.closest(SCOPE) || b.parentElement);
    if (root && root.nodeType === 1 && root.matches(SEL)) scopes.push(root.parentElement.closest(SCOPE) || root.parentElement);
    for (const s of new Set(scopes)) number(s.closest("[data-blank-scope]") || s);
  }

  /** "ひどく / 医者" (one answer per gap) → pieces; a single answer stays one piece. */
  const pieces = (text) => String(text ?? "").split(/\s+\/\s+/);
  /** HTML of a multi-gap answer: "① ひどく ② 医者". render(t, r) draws one piece (ruby etc.). */
  function answerHTML(text, read, render) {
    const ts = pieces(text);
    if (ts.length < 2) return render(String(text ?? ""), String(read ?? ""));
    const rs = pieces(read);
    return ts
      .map((t, i) => '<span class="blank-answer"><span class="blank-no" aria-hidden="true">' + (NUMS[i] || i + 1) + "</span>" + render(t, rs.length === ts.length ? rs[i] : "") + "</span>")
      .join(" ");
  }
  /** Plain text of the same: "① 심하게 ② 의사". */
  function answerText(text) {
    const ts = pieces(text);
    return ts.length < 2 ? String(text ?? "") : ts.map((t, i) => (NUMS[i] || i + 1) + " " + t).join(" ");
  }

  let queued = new Set(), timer = 0;
  function flush() {
    timer = 0;
    const roots = [...queued];
    queued = new Set();
    for (const r of roots) if (r.isConnected) decorate(r);
  }
  function watch() {
    if (!document.body || watch.on) return;
    watch.on = true;
    decorate(document.body);
    new MutationObserver((records) => {
      for (const m of records) {
        if (m.type === "characterData") queued.add(m.target.parentElement || m.target);
        else for (const n of m.addedNodes) if (n.nodeType === 1 || n.nodeType === 3) queued.add(n.nodeType === 3 ? n.parentElement || n : n);
      }
      if (queued.size && !timer) timer = (window.queueMicrotask ? (queueMicrotask(flush), 1) : setTimeout(flush, 0));
    }).observe(document.body, { childList: true, subtree: true, characterData: true });
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", watch);
  else watch();

  Iroha.blanks = Object.freeze({ decorate, answerHTML, answerText, pieces, NUMS });
})();
