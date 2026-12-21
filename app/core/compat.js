// Globals and the window.app facade that the unchanged keep-layer files expect (spec A §3).
// Only the shapes those files read are provided here; the app itself uses window.Iroha.*.
(() => {
  "use strict";
  const Iroha = window.Iroha;
  const { time, store, review, plan, examReview } = Iroha;

  // ---------------------------------------------------------------- boot state
  window.IROHA_HOME_BOOT_PENDING = true;
  window.IROHA_BOOT_DIAGNOSTICS = window.IROHA_BOOT_DIAGNOSTICS || {
    events: [],
    timing: { started: performance.now(), ready: 0 },
  };

  // ---------------------------------------------------------------- toast
  // One message at a time at the bottom of the screen. The whole text always shows: long
  // messages wrap onto more lines and stay up longer. A new message replaces the old one.
  // Tap to close. showToast(text, ms, { kind: "info" | "success" | "error", action: { label, run } })
  const TOAST_ICON = {
    success: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="m4 8.5 2.5 2.5L12 5.5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    error: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 4.5v4.5" stroke="currentColor" stroke-width="2" stroke-linecap="round"/><circle cx="8" cy="11.8" r="1.1" fill="currentColor"/></svg>',
  };
  const toastKind = (t) =>
    /못했|실패|오류|않았|확인해 주세요|먼저 /.test(t) ? "error" : /완료|끝냈|모두 (풀|확인|했|맞)|다 했|저장했|받았어요/.test(t) ? "success" : "info";
  let toastTimer = 0;
  function showToast(message, ms = 2200, opts = {}) {
    const text = String(message ?? "").trim();
    if (!text) return;
    let el = document.getElementById("irohaToast");
    if (!el) {
      el = document.createElement("div");
      el.id = "irohaToast";
      el.className = "toast";
      el.setAttribute("role", "status");
      el.setAttribute("aria-live", "polite");
      el.innerHTML = '<span class="toast-icon"></span><p class="toast-text"></p><button type="button" class="toast-action" hidden></button>';
      el.addEventListener("click", (e) => {
        const act = e.target.closest(".toast-action");
        if (act && typeof el._run === "function") el._run();
        clearTimeout(toastTimer);
        delete el.dataset.show;
      });
      document.body.append(el);
    }
    const kind = opts.kind || toastKind(text);
    el.dataset.kind = kind;
    el.querySelector(".toast-icon").innerHTML = TOAST_ICON[kind] || "";
    el.querySelector(".toast-text").textContent = text;
    const act = el.querySelector(".toast-action");
    act.hidden = !opts.action;
    act.textContent = opts.action ? String(opts.action.label || "") : "";
    el._run = opts.action?.run || null;
    el.dataset.show = "1";
    clearTimeout(toastTimer);
    const wait = Math.max(Number(ms) || 2200, Math.min(7000, 1400 + text.length * 65));
    toastTimer = setTimeout(() => delete el.dataset.show, wait);
  }

  // ---------------------------------------------------------------- small shared helpers
  const backIcon =
    '<svg class="design-back-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m14 5-7 7 7 7"/></svg>';
  // One header for every study screen: back button, title with a small line under it, and
  // (when asked) the shared 읽는 법 switch. exam.js, wrong.js and car.js all draw it from here.
  const escHead = (v) => String(v ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
  function studyHead({ back = "", backLabel = "뒤로", title = "", sub = "", furi = false } = {}) {
    const on = window.app ? window.app.furiOn : true;
    return '<div class="study-head"><button type="button" class="icon-btn back-btn" ' + back + ' aria-label="' + escHead(backLabel) + '">' + backIcon + "</button>" +
      '<div class="study-head-text"><b>' + escHead(title) + "</b>" + (sub ? "<small>" + escHead(sub) + "</small>" : "") + "</div>" +
      (furi ? readingHtml(on, false, "data-furi") : "") + "</div>";
  }
  // Line icons shared by the study screens (no more "✓", "→", "↻" text glyphs).
  const icon = (d, size = 24) =>
    '<svg class="line-icon" viewBox="0 0 24 24" width="' + size + '" height="' + size + '" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + d + "</svg>";
  const ICONS = Object.freeze({
    check: '<path d="m5 12.5 4.5 4.5L19 7.5"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    again: '<path d="M4 12a8 8 0 1 0 2.3-5.6"/><path d="M4 4v4h4"/>',
    word: '<rect x="4" y="7" width="13" height="13" rx="2"/><path d="M8 4h10a2 2 0 0 1 2 2v10"/>',
    listen: '<path d="M4 15v-3a8 8 0 0 1 16 0v3"/><rect x="3" y="14" width="4" height="6" rx="1.5"/><rect x="17" y="14" width="4" height="6" rx="1.5"/>',
    read: '<path d="M6 3h9l4 4v14H6z"/><path d="M14 3v5h5M9 12h7M9 16h7"/>',
    kanji: '<rect x="4" y="4" width="16" height="16" rx="2"/><path d="M12 4v16M4 12h16"/>',
    sentence: '<path d="M4 6h16M4 12h16M4 18h10"/>',
    dialogue: '<path d="M5 5h14a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1h-8l-4 3v-3H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1z"/>',
    grammar: '<path d="M5 4h11a3 3 0 0 1 3 3v13H8a3 3 0 0 1-3-3z"/><path d="M5 17a3 3 0 0 1 3-3h11"/>',
    chevDown: '<path d="m6 9 6 6 6-6"/>',
    chevRight: '<path d="m9 6 6 6-6 6"/>',
    speaker: '<path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z"/><path d="M15.5 9a4 4 0 0 1 0 6M18 6.5a7.5 7.5 0 0 1 0 11"/>',
    play: '<path d="M8 5.5v13L18.5 12z" fill="currentColor"/>',
    stop: '<rect x="6.5" y="6.5" width="11" height="11" rx="1.5" fill="currentColor"/>',
  });
  const iconHtml = (name, size) => icon(ICONS[name] || "", size);
  // Static markup (the app shell) asks for an icon with data-icon="name" (and data-icon-size).
  const paintIcons = (root = document) => root.querySelectorAll("[data-icon]").forEach((el) => {
    if (!el.firstElementChild) el.innerHTML = iconHtml(el.dataset.icon, Number(el.dataset.iconSize) || 20);
  });
  window.IROHA_STUDY_MARKUP = Object.freeze({ backIcon, head: (o) => studyHead(o), icon: iconHtml, paintIcons });
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", () => paintIcons(), { once: true });
  else paintIcons();

  const ON = "읽는 법 켜짐", OFF = "읽는 법 꺼짐", LOCK = "읽는 법 가림";
  const label = (on, locked) => (locked ? LOCK : on ? ON : OFF);
  function readingHtml(on, locked = false, attrs = "", extra = "") {
    const cls = "furi-toggle compact" + (on && !locked ? " is-on" : "") + (!on && !locked ? " off" : "") +
      (locked ? " exam-lock" : "") + (extra ? " " + extra : "");
    return `<button type="button" class="${cls}" aria-pressed="${!!on && !locked}" aria-disabled="${!!locked}"${attrs ? " " + attrs : ""}>${label(!!on, !!locked)}</button>`;
  }
  function readingPaint(button, on, locked = false) {
    if (!button) return;
    button.textContent = label(!!on, !!locked);
    button.classList.add("furi-toggle");
    button.classList.toggle("is-on", !!on && !locked);
    button.classList.toggle("off", !on && !locked);
    button.classList.toggle("exam-lock", !!locked);
    button.setAttribute("aria-pressed", String(!!on && !locked));
  }
  window.IROHA_READING = Object.freeze({ ON, OFF, LOCK, label, html: readingHtml, paint: readingPaint });

  // day() stays a string as before; the conjugation trainer then uses its own day number.
  window.IROHA_REVIEW_POLICY = Object.freeze({ day: () => time.localDay(), commit: store.commit });
  window.IROHA_REVIEW_LADDER = review.ladder;

  const refreshers = new Set();
  window.IROHA_SHARED_UI = Object.freeze({
    refresh: () => refreshers.forEach((f) => { try { f(); } catch (e) { console.warn(e); } }),
    refreshLibraryContent: () => {},
    onRefresh: (f) => refreshers.add(f),
  });
  window.IROHA_EVENING_ERRORS = Object.freeze({
    summary: () => examReview.wrong.summary(),
  });

  // ---------------------------------------------------------------- window.app facade
  const furiOn = () => store.get("jp_furi", "on") !== "off";
  // Apply the saved choice at start, and keep every [data-furi] switch showing the same words.
  document.documentElement.classList.toggle("furi-off", !furiOn());
  refreshers.add(() => {
    document.documentElement.classList.toggle("furi-off", !furiOn());
    document.querySelectorAll("button[data-furi], button.ct-furi").forEach((b) => readingPaint(b, furiOn()));
  });
  const app = {
    get furiOn() { return furiOn(); },
    toggleFurigana() {
      store.set("jp_furi", furiOn() ? "off" : "on");
      document.documentElement.classList.toggle("furi-off", !furiOn());
      window.IROHA_SHARED_UI.refresh();
      return furiOn();
    },
    isEvaluating: false,
    state: { queue: [], idx: 0, mode: null, sessionKind: null, stage: null },
    _recallResponseMs: 0,
    showToast,
    stopAllAudio() {
      try { Iroha.audio ? Iroha.audio.stop() : window.speechSynthesis?.cancel(); } catch {}
      // The recorded player is not in the page, so stop it by name too (menu, settings, library).
      try { window.IROHA_RECORDED_AUDIO?.stop?.(false); } catch {}
      document.querySelectorAll("audio").forEach((a) => { try { a.pause(); } catch {} });
    },
    media: Iroha.audio ? Iroha.audio.media : { speak() {}, synth: window.speechSynthesis || null },
    exam: {
      view: "hub",
      reviewInventory: () => examReview.inventory(),
    },
    backup: {
      captureStorageSnapshot: () => store.backup.captureSnapshot(),
      validateStorageSnapshot: (o, opts) => store.backup.validateSnapshot(o, opts),
    },
    applyDbSnapshot(snapshot) {
      const hydrate = () => {
        review.words.reload();
        plan.home.invalidate();
        plan.roadmap.reset?.();
      };
      window.IROHA_SESSION_STORAGE.applyRemoteSnapshot(snapshot, hydrate);
    },
    refreshDbLearningView() {
      document.dispatchEvent(new Event("iroha-home-updated"));
      window.IROHA_SHARED_UI.refresh();
    },
    getStudySummary() {
      const rows = plan.home.basePlan();
      const summary = plan.home.snapshot().summary;
      return {
        ...summary,
        requiredTotal: rows.reduce((a, r) => a + r.assigned, 0),
        requiredAnswered: rows.reduce((a, r) => a + r.answered, 0),
      };
    },
  };
  window.app = app;
  Iroha.ui = Object.assign(Iroha.ui || {}, { showToast });
})();
