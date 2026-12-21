// 한자·문법 화면: 한자 읽기 카드와 품사접속을 한 화면에서 연다.
// 두 학습의 문제 규칙과 기록은 그대로다. 한자 카드는 study-assets/kanji-cards-*.js,
// 품사접속은 study-assets/conn-trainer-*.js 가 위에 겹쳐 열리고, 닫으면 이 화면으로 돌아온다.
(() => {
  "use strict";
  const Iroha = window.Iroha;
  const { plan } = Iroha;
  const toast = (m, ms) => Iroha.ui.showToast(m, ms);
  const esc = Iroha.util.esc;
  const CHEV = '<span class="set-chev" aria-hidden="true">' + window.IROHA_STUDY_MARKUP.icon("chevRight", 18) + "</span>";
  const SLOT = plan.SLOTS.find((x) => x.id === "kanji") || { kanji: 20, grammar: 10, base: 30 };

  let root = null;
  let kanjiLoad = null;

  /** 오늘 한자 k장, 문법 g문제. 홈 5번과 같은 수를 쓴다. */
  // 일요일도 평일처럼 분량이 있다 (쉬는 날은 홈의 "오늘은 쉬기").
  function today() {
    const s = plan.roadmap.status("kanji");
    return { k: (s.count || 0) - (s.gCount || 0), g: s.gCount || 0, kDone: !!s.kDone, gDone: !!s.gDone, done: !!s.done };
  }
  const bar = (n, max) => `<div class="progress-bar" aria-hidden="true"><i style="width:${Math.round(Math.min(1, max ? n / max : 0) * 100)}%"></i></div>`;
  const row = (act, title, note, badge) =>
    `<button type="button" class="set-line kg-row" data-kg="${act}"><span class="set-line-text"><b>${esc(title)}</b>${note ? `<small>${esc(note)}</small>` : ""}</span>${badge ? `<span class="kg-badge">${esc(badge)}</span>` : ""}${CHEV}</button>`;

  function html() {
    const t = today();
    const kLeft = Math.max(0, SLOT.kanji - t.k), gLeft = Math.max(0, SLOT.grammar - t.g);
    let next = "";
    if (t.done) next = `<p class="kg-note kg-done">오늘 한자·문법 분량을 다 했어요.</p>`;
    else if (!t.kDone) next = `<button type="button" class="btn-primary" data-kg="next">이어서 하기 · 한자 ${kLeft}장 남음</button>`;
    else next = `<button type="button" class="btn-primary" data-kg="next">이어서 하기 · 문법 ${gLeft}문제 남음</button>`;
    const conf = Number(window.IROHA_CONN?.confusedCount?.()) || 0;
    return `
      <div class="kg-body">
        ${window.IROHA_STUDY_MARKUP.head({ back: 'data-kg="close"', backLabel: "홈으로 돌아가기", title: "한자·문법", sub: `오늘 ${t.k + t.g} / ${SLOT.base}`, furi: true })}
        <section class="kg-today" aria-label="오늘 분량">
          <div class="kg-top"><h2>오늘</h2><strong>${t.k + t.g}/${SLOT.base}</strong></div>
          <div class="kg-line"><span>한자 읽기${t.kDone && t.k < SLOT.kanji ? " · 오늘 볼 카드는 끝" : ""}</span><b>${t.k}/${SLOT.kanji}</b></div>
          ${bar(t.k, SLOT.kanji)}
          <div class="kg-line"><span>문법 (품사접속)</span><b>${t.g}/${SLOT.grammar}</b></div>
          ${bar(t.g, SLOT.grammar)}
          ${next}
        </section>
        <section class="set-section">
          <h2 class="set-caption">따로 하기</h2>
          <div class="set-card">
            ${row("kanji", "한자 읽기 카드", "오늘 볼 카드를 이어서 봐요.", "")}
            ${row("conn", "품사접속", "주제별 문제, 정리표, 표현 문제", "")}
          </div>
        </section>
        <section class="set-section">
          <h2 class="set-caption">복습</h2>
          <div class="set-card">
            ${row("kanji-wrong", "한자 오답 복습", "틀린 카드와 실수 유형별 연습", "")}
            ${row("confused", "헷갈린 품사접속 다시 풀기", "하루 1번", conf ? String(conf) : "")}
          </div>
        </section>
      </div>`;
  }

  function mount() {
    if (root) return root;
    root = document.createElement("div");
    root.id = "kgHub";
    root.className = "kg-root";
    root.hidden = true;
    root.setAttribute("role", "dialog");
    root.setAttribute("aria-label", "한자·문법");
    root.addEventListener("click", onClick);
    document.body.append(root);
    return root;
  }
  function render() {
    if (!root || root.hidden) return;
    root.innerHTML = html();
  }
  function open() {
    mount();
    root.hidden = false;
    document.documentElement.classList.add("kg-open");
    root.scrollTop = 0;
    render();
  }
  function close() {
    if (root) root.hidden = true;
    document.documentElement.classList.remove("kg-open");
    Iroha.ui.home.refresh();
  }

  /** 한자 읽기 카드: 처음 한 번만 불러오고, 그다음부터는 바로 연다. */
  function openKanji(view) {
    if (window.IROHA_KANJI_CARDS) return window.IROHA_KANJI_CARDS.open(view);
    if (!window.__studyCloud) return toast("학습 기록을 불러오는 중이에요. 잠시 뒤 다시 눌러 주세요.");
    if (kanjiLoad) return;
    const src = document.getElementById("studyKanjiCardsLink")?.dataset.module;
    if (!src) return toast("한자 읽기 카드를 열지 못했어요.");
    kanjiLoad = import(new URL(src, document.baseURI).href)
      .then(() => { if (view === "wrong") window.IROHA_KANJI_CARDS?.open("wrong"); })
      .catch((err) => {
        kanjiLoad = null;
        console.warn("Kanji cards failed to open", err);
        toast("한자 읽기 카드를 열지 못했어요. 다시 눌러 주세요.");
      });
  }
  function conn() {
    if (!window.IROHA_CONN) { toast("품사접속을 불러오는 중이에요. 잠시 뒤 다시 눌러 주세요."); return null; }
    return window.IROHA_CONN;
  }
  /** 이어서 하기: 한자 카드가 남았으면 한자, 다 봤으면 품사접속을 푼다. */
  function next() {
    const t = today();
    if (t.done) return toast("오늘 한자·문법 분량을 다 했어요.");
    if (!t.kDone) return openKanji("daily");
    const c = conn();
    if (c) (c.openPlan || c.open)(Math.max(1, SLOT.grammar - t.g));
  }

  function onClick(e) {
    if (e.target.closest("[data-furi]")) {
      window.app?.toggleFurigana?.();
      return;
    }
    const b = e.target.closest("[data-kg]");
    if (!b) return;
    const act = b.dataset.kg;
    if (act === "close") return close();
    if (act === "next") return next();
    if (act === "kanji") return openKanji("daily");
    if (act === "kanji-wrong") return openKanji("wrong");
    if (act === "conn") return conn()?.open();
    if (act === "confused") {
      const c = conn();
      if (c) (c.openConfused || c.open)();
    }
  }

  // 위에 열렸던 한자 카드·품사접속을 닫으면 수가 바뀌었을 수 있다.
  document.addEventListener("iroha-home-updated", render);
  document.addEventListener("visibilitychange", () => !document.hidden && render());

  Iroha.ui.kg = Object.freeze({ open, close, render, next, openKanji });
})();
