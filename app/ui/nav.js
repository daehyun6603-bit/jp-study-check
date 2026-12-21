// Menu drawer and the 교재·자료 screen. Spec: spec/E-screens.md §1.2, §4.
// The old 복습 item only went home (bug noted in the spec); here it opens 오답 복습.
(() => {
  "use strict";
  const Iroha = window.Iroha;
  const { store, content } = Iroha;
  const $ = (id) => document.getElementById(id);

  const TITLES = {
    "screen-zen": "오늘 학습",
    "screen-practice": "교재·자료",
    "screen-library": "자료",
    "screen-settings": "설정",
    "screen-study": "단어 카드",
    "screen-evening": "오답 복습",
    "screen-exam": "교재",
    "screen-complete": "학습 결과",
  };
  const UNIT_TITLES = {
    people: "PART 1 · 사람",
    animals: "PART 1 · 동물",
    house: "PART 1 · 집안",
    office: "PART 1 · 사무실",
    station: "PART 1 · 역내",
    photo2: "사진묘사",
    photo3: "실전문제",
  };

  function isOpen() {
    return $("irohaMenuDrawer")?.classList.contains("open");
  }
  /** Today's progress at the top of the menu. */
  function paintToday() {
    const box = $("menuToday");
    if (!box || window.IROHA_HOME_BOOT_PENDING) return;
    try {
      const v = Iroha.plan.roadmap.view();
      const p = v.total ? Math.round((v.done / v.total) * 100) : 0;
      box.innerHTML = `<div class="menu-today-top"><span>오늘</span><span>연속 ${v.streak}일</span></div>
        <b>${v.done} / ${v.total}단계</b><div class="hm-bar" aria-hidden="true"><i style="width:${p}%"></i></div>`;
      box.hidden = false;
    } catch {
      box.hidden = true;
    }
  }
  function setDrawer(open, restoreFocus = false) {
    const drawer = $("irohaMenuDrawer");
    const backdrop = $("irohaMenuBackdrop");
    const btn = $("navDrawerBtn");
    if (!drawer) return;
    drawer.classList.toggle("open", open);
    drawer.setAttribute("aria-hidden", String(!open));
    if (backdrop) backdrop.hidden = !open;
    btn?.setAttribute("aria-expanded", String(open));
    if (open) {
      paintToday();
      const screen = document.body.dataset.screen || "screen-zen";
      const map = { "screen-zen": "zen", "screen-practice": "textbook", "screen-library": "textbook", "screen-settings": "settings", "screen-evening": "review" };
      for (const item of drawer.querySelectorAll(".menu-item")) item.classList.toggle("active", item.dataset.menuTarget === map[screen]);
      drawer.querySelector(".menu-item.active, .menu-item")?.focus({ preventScroll: true });
    } else if (restoreFocus) btn?.focus({ preventScroll: true });
  }

  function unitTitle(section) {
    const key = store.get("jp_exam_active_unit_v1", "");
    const unit = content.unit(key);
    if (unit && content.sectionOf(unit) === section) return UNIT_TITLES[key] || unit.topic || "";
    const inv = Iroha.examReview?.inventory?.().filter((u) => u.section === section) || [];
    const u = inv.find((x) => Iroha.ui.exam.progressFor(x).total > 0 && !Iroha.ui.exam.progressFor(x).complete) || inv[inv.length - 1];
    return u ? u.title || "" : "";
  }
  function openPractice(scrollTo) {
    for (const s of document.querySelectorAll("[data-prac-unit]")) {
      try {
        s.textContent = unitTitle(s.dataset.pracUnit);
      } catch {
        s.textContent = "";
      }
    }
    Iroha.ui.home.go("screen-practice");
    if (scrollTo === "library") {
      const d = $("studyMaterialsDetails");
      if (d) d.open = true;
      d?.scrollIntoView?.({ block: "start" });
    }
  }
  function go(target) {
    setDrawer(false);
    window.app?.stopAllAudio?.();
    if (target === "zen") return Iroha.ui.home.go("screen-zen");
    if (target === "textbook") return openPractice("textbook");
    if (target === "library") return openPractice("library");
    if (target === "review") return Iroha.ui.wrong.open();
    if (target === "settings") return Iroha.ui.settings.open();
  }
  function syncTitle() {
    const id = document.body.dataset.screen || "screen-zen";
    const h = $("topNavTitle");
    if (h && TITLES[id] && h.textContent !== TITLES[id]) h.textContent = TITLES[id];
  }

  function onClick(e) {
    const m = e.target.closest("[data-menu]");
    if (m) return m.dataset.menu === "open" ? setDrawer(!isOpen()) : setDrawer(false, true);
    const t = e.target.closest("[data-menu-target]");
    if (t) return go(t.dataset.menuTarget);
    const p = e.target.closest("[data-prac]");
    if (p && p.dataset.prac === "exam") {
      const section = p.dataset.section;
      return Iroha.ui.exam.openNew(section);
    }
    const lib = e.target.closest("#screen-practice [data-lib]");
    if (lib) return Iroha.ui.library.show(lib.dataset.lib);
  }
  function install() {
    document.addEventListener("click", onClick);
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && isOpen()) setDrawer(false, true);
    });
    document.addEventListener("iroha-screen", syncTitle);
    new MutationObserver(syncTitle).observe(document.body, { attributes: true, attributeFilter: ["data-screen"] });
    syncTitle();
  }

  Iroha.ui.nav = Object.freeze({ install, go, openPractice, setDrawer });
})();
