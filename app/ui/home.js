// Home screen: the next task card, this week's streak, today's 5 steps, and 더 하기 (extra rows, kanji cards).
// Data comes from Iroha.plan; this file only draws it and routes presses.
(() => {
  "use strict";
  const Iroha = window.Iroha;
  const { plan } = Iroha;
  const $ = (id) => document.getElementById(id);
  const esc = Iroha.util.esc;
  const toast = (m, ms) => Iroha.ui.showToast(m, ms);

  // ---------------------------------------------------------------- screens
  function go(id) {
    for (const el of document.querySelectorAll(".screen"))
      el.classList.toggle("active", el.id === id);
    document.body.dataset.screen = id;
    document.dispatchEvent(new CustomEvent("iroha-screen", { detail: id }));
    window.scrollTo?.(0, 0);
    if (id === "screen-zen") render();
  }

  // ---------------------------------------------------------------- drawing
  const DAYS = ["월", "화", "수", "목", "금", "토", "일"];
  const CHECK = window.IROHA_STUDY_MARKUP?.icon?.("check", 14) || "";

  /** 주간 줄의 오늘 한 양: 단어 카드는 문제와 따로 장으로 센다. */
  function todayLine(v) {
    const cards = v.cards || 0, solved = Math.max(0, (v.solved || 0) - cards);
    if (!cards) return `오늘 ${solved}문제 풀었어요`;
    return solved ? `오늘 문제 ${solved}개 · 단어 ${cards}장 했어요` : `오늘 단어 ${cards}장 했어요`;
  }
  /** Progress of one slot as 0-100. */
  function pct(s) {
    const goal = s.goal || s.count + (s.left || 0);
    return goal ? Math.min(100, Math.round((Math.min(s.count, goal) / goal) * 100)) : s.done ? 100 : 0;
  }
  function dateLine(day) {
    const d = new Date(day + "T00:00:00Z");
    return `${d.getUTCMonth() + 1}월 ${d.getUTCDate()}일 ${DAYS[(d.getUTCDay() + 6) % 7]}요일`;
  }

  /** The one card at the top: what to do next, with a single button. */
  function hero(v) {
    const i = v.slots.findIndex((x) => x.slot.id === v.next);
    if (i < 0) {
      const title = v.stamped ? "오늘 도장을 받았어요" : "오늘 할 일을 모두 마쳤어요";
      return `<section class="hm-hero is-done" aria-labelledby="rmTitle">
        <div class="hm-hero-top"><span class="hm-label">오늘 할 일</span><span class="hm-step">${v.done} / ${v.total}단계</span></div>
        <h2 id="rmTitle" class="hm-title">${esc(title)}</h2>
        <p class="hm-detail">더 하고 싶으면 아래 더 하기에서 골라요.</p>
        <div class="hm-bar" aria-hidden="true"><i style="width:100%"></i></div>
        <button type="button" class="btn-secondary" data-home="more">더 하기 열기</button></section>`;
    }
    const { slot, status: s } = v.slots[i];
    const p = pct(s);
    return `<section class="hm-hero" aria-labelledby="rmTitle">
      <div class="hm-hero-top"><span class="hm-label">${v.resting ? "쉬는 날 · 하고 싶으면" : "다음 할 일"}</span><span class="hm-step">${v.done} / ${v.total}단계</span></div>
      <h2 id="rmTitle" class="hm-title">${esc(slot.title)}</h2>
      <p class="hm-detail">${esc(s.detail)}</p>
      <div class="hm-bar" role="progressbar" aria-label="${esc(slot.title)} 진행" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${p}"><i style="width:${p}%"></i></div>
      <button type="button" class="btn-primary" data-slot="${slot.id}">${s.count > 0 ? "이어서 하기" : "시작하기"}</button></section>`;
  }

  /** Mon-Sun of this week: stamped days filled, today ringed, rest days dashed with 쉼. */
  function week(v) {
    const t = Iroha.time;
    const stamped = new Set(plan.stamps.read().done);
    const dow = (new Date(v.day + "T00:00:00Z").getUTCDay() + 6) % 7;
    const days = DAYS.map((name, k) => {
      const d = t.addDays(v.day, k - dow);
      const today = d === v.day;
      const state = stamped.has(d) ? "done" : d <= v.day && Iroha.rest?.isRest(d) ? "rest" : today ? "today" : d < v.day ? "miss" : "todo";
      const label = state === "done" ? `${name}요일 도장` : state === "rest" ? `${name}요일 쉼` : `${name}요일`;
      return `<li data-s="${state}"${today ? " data-today" : ""} aria-label="${label}"><i>${state === "done" ? CHECK : state === "rest" ? "쉼" : ""}</i><span>${name}</span></li>`;
    }).join("");
    const restBtn = v.canRest
      ? `<button type="button" class="hm-rest" data-home="${v.resting ? "unrest" : "rest"}">${v.resting ? "쉬기 취소" : "오늘은 쉬기"}</button>`
      : "";
    return `<section class="hm-week" aria-label="이번 주 학습">
      <div class="hm-week-head"><b>연속 학습 ${v.streak}일</b><small>${v.resting ? "오늘은 쉬는 날" : todayLine(v)}</small></div>
      <ol class="hm-days">${days}</ol>${restBtn}</section>`;
  }

  function slotRow({ slot, status: s }, next) {
    const state = s.done ? "done" : slot.id === next ? "next" : "todo";
    return `<li data-state="${state}">
      <button type="button" class="hm-row" data-slot="${slot.id}">
        <span class="hm-no" aria-hidden="true">${s.done ? CHECK : esc(slot.no)}</span>
        <span class="hm-text"><b>${esc(slot.title)}</b><small>${esc(s.detail)}</small></span>
        <span class="hm-count">${esc(s.badge)}</span>
      </button></li>`;
  }

  const lineIcon = (name) => window.IROHA_STUDY_MARKUP?.icon?.(name, 18) || "";
  function taskRow(row, kind) {
    const attr = kind === "more" ? `data-more="${esc(row.slot)}" data-start="${row.start ? 1 : 0}"` : `data-action="${esc(row.action)}"`;
    return `<button type="button" class="rb-task extra-btn hm-row" ${attr}>
      <span class="hm-icon" aria-hidden="true">${lineIcon(row.icon || "plus")}</span>
      <span class="hm-text"><b>${esc(row.title)}</b>${row.detail ? `<small>${esc(row.detail)}</small>` : ""}</span>
      <span class="hm-count">${esc(row.badge || "")}</span></button>`;
  }

  /** 오늘 틀린 문제 연습 button. */
  function practiceRow() {
    if (!Iroha.practice) return "";
    const { total, left, tried } = Iroha.practice.counts();
    const detail = left
      ? "연습용 · 하루 1바퀴 · 남은 " + left + "개"
      : tried
        ? "오늘 연습 1바퀴 완료 · 하루 1바퀴까지"
        : total
          ? "오늘 틀린 " + total + "문제 모두 맞힘"
          : "오늘 틀린 문제가 아직 없어요 · 틀리면 여기 모여요";
    return taskRow({ action: "todayPractice", icon: left ? "again" : "check", title: "오늘 틀린 문제 연습", detail, badge: left ? left + "개" : total ? "완료" : "없음" }, "new");
  }
  /** The 더 하기 line names what is inside, so it can stay closed. */
  function moreHint() {
    const hint = $("homeMoreHint");
    if (!hint) return;
    // "신규 단어 · 오늘 수업" -> "신규 단어", so the line does not repeat "오늘 수업".
    const names = [...document.querySelectorAll("#homeExtra .hm-text b")].map((b) => b.textContent.split(" · ")[0].trim());
    names.push("한자·문법");
    hint.textContent = names.slice(0, 3).join(" · ") + (names.length > 3 ? ` 외 ${names.length - 3}개` : "");
  }
  let last = "";
  function render() {
    if (window.IROHA_HOME_BOOT_PENDING) return;
    const root = $("rmRoot");
    if (!root || !$("screen-zen")?.classList.contains("active")) return;
    let v;
    try {
      // 쉰 날이 지나갔으면 그날 안 푼 복습 날짜를 먼저 하루씩 민다.
      if (Iroha.rest?.catchUp()) plan.roadmap.reset();
      v = plan.roadmap.view();
      // give today's stamp here. Nothing else called it after the rewrite.
      if (!v.stamped && plan.stamps.today()) v = plan.roadmap.view();
    } catch (err) {
      console.warn("로드맵을 그리지 못했어요", err);
      root.innerHTML = `<p class="hm-error">오늘 할 일을 그리지 못했어요. 새로고침해 주세요.</p>`;
      return;
    }
    const note = v.stamped ? "" : v.remaining || "";
    const html = `
      <p class="hm-date">${esc(dateLine(v.day))}</p>
      ${hero(v)}
      ${week(v)}
      <h2 class="hm-section" id="hmListTitle">오늘 할 일 <small>${v.done} / ${v.total}</small></h2>
      <ol class="hm-list" aria-labelledby="hmListTitle">${v.slots.map((x) => slotRow(x, v.next)).join("")}</ol>
      ${note ? `<p class="hm-note">${esc(note)}</p>` : ""}`;
    const extra = v.newRows.map((r) => taskRow(r, "new")).join("") + v.more.map((r) => taskRow(r, "more")).join("") + practiceRow();
    const key = html + extra;
    if (key === last) return;
    last = key;
    root.innerHTML = html;
    const list = $("homeExtra");
    list.innerHTML = extra;
    moreHint();
  }
  const refresh = () => {
    last = "";
    render();
  };

  // ---------------------------------------------------------------- presses
  const SOON = "이 화면은 지금 열 수 없어요. 잠시 뒤에 다시 눌러 주세요.";
  // Which slot started the running session (old roadmap `active`): the solved-count rules use it.
  Iroha.ui = Iroha.ui || {};
  Iroha.ui.active = { slot: null };
  // Home action id → word session kind. Other ids open in later trials.
  const WORD_RUN = { rbWordReviewBtn: "dailyword", rbMasteredCheckBtn: "masteredcheck", extraWordReview: "extra50", extraMasteredCheck: "masteredcheck", rbNewWordsBtn: "dailynew" };
  const EXAM_RUN = { rbExamReviewHomeBtn: ["listening", false], extraListeningReview: ["listening", true], rbExamReadingHomeBtn: ["reading", false], extraReadingReview: ["reading", true] };
  function run(id, slot) {
    if (EXAM_RUN[id]) {
      const [section, extra] = EXAM_RUN[id];
      const cap = slot ? plan.roadmap.status(slot).left : Infinity;
      Iroha.ui.active.slot = slot || null;
      if (!Iroha.ui.exam.start(section, { extra, cap: cap > 0 ? cap : Infinity })) Iroha.ui.active.slot = null;
      return;
    }
    const kind = WORD_RUN[id];
    if (!kind) return toast(SOON, 3200);
    Iroha.ui.active.slot = slot;
    if (!Iroha.ui.study.start(kind)) Iroha.ui.active.slot = null;
  }
  function launch(slotId) {
    const s = plan.roadmap.status(slotId);
    const slot = plan.SLOTS.find((x) => x.id === slotId);
    if (slotId === "kanji") {
      // 5번 한자·문법: 한자 읽기 카드와 품사접속을 한 화면에서
      if (Iroha.ui.kg) return Iroha.ui.kg.open();
      return toast(SOON);
    }
    if (slotId === "wrong") {
      Iroha.ui.active.slot = "wrong";
      return Iroha.ui.wrong.open();
    }
    if (s.full) return toast(`${slot.no} ${slot.title}는 오늘 분량을 다 했어요.`);
    const id = (slot.ids || []).find((x) => plan.home.available(x) > 0);
    if (!id) return toast("지금 풀 수 있는 문제가 없어요.");
    run(id, slotId);
  }
  function onClick(e) {
    // 한자·문법 줄: 한자 읽기 카드와 품사접속을 한 화면에서 연다
    if (e.target.closest("#studyKanjiCardsLink")) {
      e.preventDefault();
      return Iroha.ui.kg?.open();
    }
    const b = e.target.closest("button");
    if (!b) return;
    if (b.dataset.slot) return launch(b.dataset.slot);
    if (b.dataset.more) {
      if (b.dataset.start === "1") plan.roadmap.addMore(b.dataset.more);
      refresh();
      return launch(b.dataset.more);
    }
    if (b.dataset.action) {
      if (b.dataset.action === "rbNewWordsBtn") {
        Iroha.ui.active.slot = "new";
        if (!Iroha.ui.study.start("dailynew")) Iroha.ui.active.slot = null;
        return;
      }
      if (b.dataset.action === "wrong-review") return Iroha.ui.wrong.open();
      if (b.dataset.action === "todayPractice") {
        Iroha.ui.active.slot = null;
        return Iroha.ui.wrong.startPractice();
      }
      if (b.dataset.action === "rbExamDrillReviewBtn") {
        Iroha.ui.active.slot = null;
        return Iroha.ui.exam.startDrill();
      }
      if (b.dataset.action === "rbExamListeningNewHomeBtn" || b.dataset.action === "rbExamReadingNewHomeBtn") {
        Iroha.ui.active.slot = "new";
        if (!Iroha.ui.exam.openNew(b.dataset.action === "rbExamListeningNewHomeBtn" ? "listening" : "reading")) Iroha.ui.active.slot = null;
        return;
      }
      if (EXAM_RUN[b.dataset.action] || WORD_RUN[b.dataset.action]) return run(b.dataset.action, null);
      return toast(SOON, 3200);
    }
    if (b.dataset.home === "rest" || b.dataset.home === "unrest") {
      const on = b.dataset.home === "rest";
      if (!Iroha.rest?.setRest(on)) return toast("지금은 바꿀 수 없어요. 잠시 뒤에 다시 눌러 주세요.");
      refresh();
      return toast(on ? "오늘은 쉬는 날이에요. 연속 학습은 이어지고, 안 푼 복습은 하루씩 뒤로 미뤄져요." : "쉬기를 취소했어요. 오늘도 평소처럼 해요.", 3600);
    }
    if (b.dataset.home === "more") {
      const more = $("homeExtraWrap");
      if (more) {
        more.open = true;
        more.scrollIntoView?.({ block: "start", behavior: "smooth" });
      }
      return;
    }
    if (b.dataset.go) return go(b.dataset.go);
  }

  function install() {
    document.addEventListener("click", onClick);
    document.addEventListener("iroha-home-updated", render);
    // 돌아왔을 때는 바뀐 게 있을 때만 다시 그린다. 그대로인데 다시 그리면
    // 화면을 처음 누를 때(창이 focus를 받는 순간) 버튼이 바뀌어 그 누름이 사라진다.
    document.addEventListener("visibilitychange", () => !document.hidden && render());
    window.addEventListener("focus", render);
    window.addEventListener("study-sync-local-write", () => setTimeout(render, 50));
    setInterval(() => !document.hidden && render(), 60000);
  }

  Iroha.ui.home = Object.freeze({ render, refresh, go, install, launch });
})();
