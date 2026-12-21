// Counts solved items into today's roadmap slots (old roadmap onWrite/classify, roadmap:700-772).
// It watches record writes, takes the study events from the keep-layer IROHA_STUDY_EVENTS.extract,
// and decides the slot from the screen that is showing and the slot that started the session.
(() => {
  "use strict";
  const Iroha = window.Iroha;
  const { plan, store } = Iroha;
  const KEYS = /^jp_(srs_v6|exam_book_|evening_errors_v1|mastered_word_check_v1)/;

  function prevRecord(detail, entry) {
    const v = store.parseJSON(detail.previous, {}) || {};
    if (detail.key === "jp_srs_v6") return v[entry];
    if (detail.key.startsWith("jp_exam_book_")) return v.qSrs?.[entry];
    return null;
  }
  function classify(ev, detail, page) {
    const active = Iroha.ui.active?.slot || null;
    if (ev.kind === "wrong") return page === "screen-evening" || active === "wrong" ? "wrong" : null;
    if (ev.kind === "exam") {
      if (page !== "screen-exam" || active === "new") return null;
      const exam = window.app?.exam;
      if (exam?.view === "lesson" || !prevRecord(detail, ev.entry)) return null;
      const unit = exam?.reviewInventory?.().find((u) => u.dataKey === detail.key);
      return unit?.section === "reading" ? "reading" : unit?.section === "listening" ? "listening" : null;
    }
    if (ev.kind === "word" || ev.kind === "mastered") {
      // Every word card graded on the study screen counts, new words included.
      if (page !== "screen-study") return null;
      return "word";
    }
    return null;
  }
  function onWrite(e) {
    const detail = e.detail;
    if (!detail || !detail.key || window.__studyApplyingRemote || window.IROHA_HOME_BOOT_PENDING) return;
    if (!KEYS.test(detail.key)) return;
    let events = [];
    try {
      events = window.IROHA_STUDY_EVENTS?.extract?.(detail, Date.now(), {}) || [];
    } catch {
      return;
    }
    if (!events.length) return;
    const page = document.querySelector(".screen.active")?.id;
    for (const ev of events) {
      const slot = classify(ev, detail, page);
      if (slot) plan.roadmap.count(slot, ev.entry, ev.at, ev.quality);
    }
  }
  window.addEventListener("study-sync-local-write", onWrite);
  Iroha.ui = Iroha.ui || {};
  Iroha.ui.count = Object.freeze({ classify });
})();
