// End of start-up (old home-boot-finalize + IROHA_PREPARE_STARTUP): draw home, apply or hold the
// start-up record changes, then take the start screen away.
(() => {
  "use strict";
  const Iroha = window.Iroha;
  function banner(text) {
    if (document.getElementById("iroha-migration-banner")) return;
    const el = document.createElement("div");
    el.id = "iroha-migration-banner";
    el.className = "banner";
    el.setAttribute("role", "alert");
    el.innerHTML = `<span></span><button type="button">다시 연결</button>`;
    el.querySelector("span").textContent = text;
    el.querySelector("button").addEventListener("click", () => location.reload());
    document.body.prepend(el);
  }
  function finish() {
    document.getElementById("studyDbBoot")?.remove();
    document.documentElement.classList.add("study-home-ready");
    window.IROHA_BOOT_DIAGNOSTICS.timing.ready = performance.now();
    try { window.IROHA_VOICE_AUDIO?.warm?.(); } catch {}
  }
  function start() {
    Iroha.ui.home.install();
    Iroha.ui.study.install();
    Iroha.ui.wrong.install();
    Iroha.ui.exam.install();
    Iroha.ui.car?.install();
    Iroha.ui.settings.install();
    Iroha.ui.library.install();
    Iroha.ui.nav.install();
    // 쉰 날이 지나갔으면 오늘 목록을 만들기 전에 그날 안 푼 복습 날짜를 하루씩 민다.
    // 시작 때 쓰기는 시작 점검 뒤에만 저장되므로, 그 점검을 먼저 한다.
    try {
      if (Iroha.rest?.waiting().length) {
        const st = window.IROHA_STORAGE.status();
        if (!st.readFailed && !st.conflict && !window.IROHA_STARTUP_RECORDS.prepare()) {
          Iroha.rest.markReady();
          Iroha.rest.catchUp();
        }
      }
    } catch (err) {
      console.warn("쉬는 날 날짜 옮기기 실패", err);
    }
    window.IROHA_HOME_BOOT_PENDING = false;
    Iroha.ui.home.render();
    document.dispatchEvent(new Event("iroha-home-updated"));
    window.IROHA_SHARED_UI.refresh();
    requestAnimationFrame(() => {
      const st = window.IROHA_STORAGE.status();
      if (st.readFailed || st.conflict) banner("학습 기록을 읽지 못했어요. 기존 기록은 그대로 있어요. 새로고침해 주세요.");
      else if (window.IROHA_STARTUP_RECORDS.prepare()) {
        window.addEventListener("study-startup-migration-status", (e) => {
          if (e.detail?.error) banner("DB 기록 준비를 완료하지 못했어요. 기존 기록은 유지됩니다. 자동으로 다시 시도합니다.");
          else if (!window.IROHA_STARTUP_RECORDS.pending()) {
            document.getElementById("iroha-migration-banner")?.remove();
            Iroha.rest?.markReady();
          }
        });
      } else Iroha.rest?.markReady();
      Iroha.ui.home.refresh();
      finish();
    });
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", () => setTimeout(start, 0));
  else setTimeout(start, 0);
})();
