// Settings screen: one page in four groups (학습 / 소리 / 표시 / 기록). Spec: spec/E-screens.md §6, spec/F-audio.md.
// Every control writes the same jp_* key as the old app; the 기록 tab is filled by the keep-layer
// backup and study-sync scripts, which mount into #iroha-settings-panel-data by id.
// Each switch is a button with role=switch; its text 켜짐/꺼짐 is kept for screen readers.
(() => {
  "use strict";
  const Iroha = window.Iroha;
  const { store, content } = Iroha;
  const $ = (id) => document.getElementById(id);
  const esc = Iroha.util.esc;
  const toast = (m) => Iroha.ui.showToast?.(m);

  const RATES = [0.8, 1, 1.1, 1.2, 1.3];
  const LEGACY_RATE = { 0.6: 0.8, 0.7: 0.8, 0.75: 0.8, 0.8: 0.8, 0.9: 1, 1: 1, 1.05: 1.1, 1.1: 1.1, 1.2: 1.2, 1.3: 1.3, 1.5: 1.3 };

  // ---------------------------------------------------------------- shared readers
  /** Listening speed (old LISTEN_SPEED.read, v46:19297-19325). */
  function listenRate() {
    const v = Number(store.get("jp_exam_tts_rate_v1", ""));
    if (RATES.includes(v)) return v;
    const legacy = Number(store.get("jp_listen_rate", ""));
    return LEGACY_RATE[legacy] || 0.8;
  }
  const isOn = (key) => store.get(key, "on") !== "off";
  function chapters() {
    return (content.CoreDB.chapters || []).slice().sort((a, b) => a - b);
  }
  function activeChapters() {
    const all = chapters();
    const raw = store.getJSON ? store.getJSON("jp_active_ch", null) : JSON.parse(store.get("jp_active_ch", "null") || "null");
    const list = Array.isArray(raw) ? raw.filter((c) => all.includes(c)) : [];
    return new Set(list.length ? list : all);
  }
  function uiSections() {
    try {
      const v = JSON.parse(store.get("jp_ui_sections_v1", "null") || "null");
      return v && typeof v === "object" && !Array.isArray(v) ? v : {};
    } catch {
      return {};
    }
  }
  function questionSize() {
    const v = uiSections().listeningQuestionSize;
    return v === "large" || v === "xlarge" ? v : "normal";
  }
  function furiModes() {
    try {
      const v = JSON.parse(store.get("jp_furigana_modes_v1", "null") || "null");
      if (v && typeof v === "object") return { version: 1, enabled: !!v.enabled, modes: { study: true, exam: true, library: true, ...(v.modes || {}) } };
    } catch {}
    return { version: 1, enabled: false, modes: { study: true, exam: true, library: true } };
  }
  function applyDisplay() {
    document.documentElement.dataset.listeningQuestionSize = questionSize();
  }

  // ---------------------------------------------------------------- markup
  // One page in four groups (학습 · 소리 · 표시 · 기록), each a white card of rows:
  // name and a short note on the left, the control on the right.
  const CHEV = '<span class="set-chev" aria-hidden="true">' + window.IROHA_STUDY_MARKUP.icon("chevRight", 18) + "</span>";
  const sw = (id, on, label) =>
    `<button type="button" class="audio-switch" role="switch" id="${id}" aria-checked="${on}" aria-label="${esc(label)}">${on ? "켜짐" : "꺼짐"}</button>`;
  const row = (title, note, control) =>
    `<div class="set-line"><div class="set-line-text"><b>${esc(title)}</b>${note ? `<small>${esc(note)}</small>` : ""}</div>${control}</div>`;
  const group = (title, id, body) => `<section class="set-section"${id ? ` id="${id}"` : ""}><h2 class="set-caption">${esc(title)}</h2><div class="set-card">${body}</div></section>`;

  function pageHTML() {
    const all = chapters();
    const on = activeChapters();
    const allOn = on.size === all.length;
    const chips = all
      .map((c) => `<button type="button" class="zh-ps-chip${on.has(c) ? " on" : ""}" data-ch="${c}" aria-pressed="${on.has(c)}" aria-label="${c}장 ${on.has(c) ? "선택됨" : "선택 안 됨"}">${c}장</button>`)
      .join("");
    const modes = furiModes();
    const sel = (mode) =>
      `<select data-furi-mode="${mode}"><option value="on"${modes.modes[mode] !== false ? " selected" : ""}>켜짐</option><option value="off"${modes.modes[mode] === false ? " selected" : ""}>꺼짐</option></select>`;
    const size = questionSize();
    const sizeOpt = (v, t) => `<option value="${v}"${size === v ? " selected" : ""}>${t}</option>`;
    const rate = listenRate();
    const rates = RATES.map((r) => `<option value="${r}"${r === rate ? " selected" : ""}>${r === 1 ? "1.0" : r}배</option>`).join("");
    const voices = Iroha.audio.japaneseVoices();
    const stored = store.get("jp_voice_uri", "");
    const vopts =
      `<option value="">자동 선택</option>` +
      voices.map((v) => `<option value="${esc(v.voiceURI)}"${v.voiceURI === stored || v.name === stored ? " selected" : ""}>${esc(v.name)}</option>`).join("");
    const study = `
      <details id="studyScopeDetails" class="set-disclose">
        <summary class="set-line"><div class="set-line-text"><b>출제 범위</b><small id="zhScopeLabel">${allOn ? "모든 장에서 출제" : on.size + "개 장 선택"}</small></div>${CHEV}</summary>
        <div class="set-disclose-body">
          <div id="zhPracChips" class="zh-chips">${chips}</div>
          <button type="button" id="zhScopeAllBtn" class="chip-btn" data-set="all-ch">${allOn ? "선택 해제" : "전체 선택"}</button>
        </div>
      </details>
      ${row("카타카나 단어 출제", "카타카나로만 된 단어도 문제로 내요.", sw("katakanaWordsSetting", content.scope.katakanaEnabled(), "카타카나 단어 출제"))}
      <div id="irohaHomonymSettingGroup">${row("동음이의어 문맥 표시", "소리가 같은 단어에 쓰임을 함께 보여 줘요.", sw("irohaHomonymToggle", isOn("jp_homonym_context_on_v1"), "동음이의어 문맥 표시"))}</div>`;
    const sound = `
      ${row("정답 후 자동 발음", "", sw("autoTTSSetting", isOn("jp_auto_tts"), "정답 후 자동 발음"))}
      ${row("판정 효과음", "", sw("feedbackSoundSetting", isOn("jp_feedback_sound"), "판정 효과음"))}
      ${row("청해 배속", "교재 원음과 일반 청해에 함께 적용해요.", `<select id="iroha-listening-rate" aria-label="청해 배속">${rates}</select>`)}
      <details id="studyDeviceVoiceSettings" class="set-disclose">
        <summary class="set-line"><div class="set-line-text"><b>대체 재생 목소리</b><small>준비된 음성이 없을 때 읽는 기기 목소리</small></div>${CHEV}</summary>
        <div class="set-disclose-body">
          <select id="jaVoiceSelect" class="set-wide-select" aria-label="대체 재생 목소리">${vopts}</select>
          <p id="jaVoiceHelp" class="set-note">${voices.length ? "고른 목소리로 읽어요. 자동 선택이 가장 무난해요." : "이 기기에서 일본어 목소리를 찾지 못했어요."}</p>
          <button type="button" class="chip-btn" data-set="preview">목소리 들어보기</button>
        </div>
      </details>`;
    const display = `
      <section id="furiganaModeSettings">
        ${modes.enabled ? row("읽는 법 표시", "학습 종류별로 따로 정하고 있어요.", "") : row("읽는 법 표시", "한자 위에 읽는 법을 보여 줘요.", sw("iroha-global-reading-switch", window.app.furiOn, "읽는 법 표시"))}
        ${row("학습 종류별로 따로 설정", "", `<input type="checkbox" class="set-switch" role="switch" id="furiganaModeEnabled" aria-label="학습 종류별로 따로 설정"${modes.enabled ? " checked" : ""}>`)}
        ${modes.enabled ? row("단어·문장 학습", "", sel("study")) + row("교재", "", sel("exam")) + row("자료", "", sel("library")) : ""}
      </section>
      ${row("듣기 우선", "청해 보기를 직접 열 때까지 숨겨요.", sw("iroha-listening-learning", isOn("jp_exam_listen_first_v1"), "듣기 우선"))}
      ${row("청해 문제 글자 크기", "", `<select id="iroha-question-size" aria-label="청해 문제 글자 크기">${sizeOpt("normal", "기본")}${sizeOpt("large", "크게")}${sizeOpt("xlarge", "아주 크게")}</select>`)}`;
    return group("학습", "", study) + group("소리", "", sound) + group("표시", "iroha-settings-panel-reading", display);
  }

  // ---------------------------------------------------------------- page
  /** Older code asked for a tab; the page now shows every group, so this only scrolls to it. */
  function selectTab(tab) {
    const el = tab === "data" ? $("iroha-settings-panel-data") : $("iroha-settings-panel-scope");
    el?.scrollIntoView?.({ block: "start" });
  }
  function render() {
    const page = $("iroha-settings-panel-scope");
    if (page) page.innerHTML = pageHTML();
  }
  function open() {
    window.app?.stopAllAudio?.();
    render();
    Iroha.ui.home.go("screen-settings");
  }

  // ---------------------------------------------------------------- actions
  function setSwitch(btn, on) {
    btn.setAttribute("aria-checked", String(on));
    btn.textContent = on ? "켜짐" : "꺼짐";
  }
  function toggleChapter(c) {
    const on = activeChapters();
    if (on.has(c)) {
      if (on.size <= 1) return toast("최소 한 장은 선택해야 해요");
      on.delete(c);
    } else on.add(c);
    saveChapters(on);
  }
  function saveChapters(set) {
    store.set("jp_active_ch", JSON.stringify([...set].sort((a, b) => a - b)));
    const open = $("studyScopeDetails")?.open;
    render();
    if (open) $("studyScopeDetails").open = true;
    document.dispatchEvent(new Event("iroha-home-updated"));
  }
  function onSwitch(btn) {
    const on = btn.getAttribute("aria-checked") !== "true";
    switch (btn.id) {
      case "katakanaWordsSetting":
        try {
          store.set(content.scope.key, JSON.stringify({ version: 1, katakanaWords: on }));
        } catch (e) {
          return toast("설정을 저장하지 못했어요. " + (e?.message || ""));
        }
        window.app?.stopAllAudio?.();
        Iroha.plan?.home?.invalidate?.();
        document.dispatchEvent(new Event("iroha-home-updated"));
        break;
      case "iroha-listening-learning":
        store.set("jp_exam_listen_first_v1", on ? "on" : "off");
        break;
      case "iroha-global-reading-switch":
        if (window.app.furiOn !== on) window.app.toggleFurigana();
        break;
      case "irohaHomonymToggle":
        store.set("jp_homonym_context_on_v1", on ? "on" : "off");
        window.IROHA_SHARED_UI.refresh();
        break;
      case "autoTTSSetting":
        store.set("jp_auto_tts", on ? "on" : "off");
        break;
      case "feedbackSoundSetting":
        store.set("jp_feedback_sound", on ? "on" : "off");
        break;
      default:
        return;
    }
    setSwitch(btn, on);
  }
  function onChange(e) {
    const t = e.target;
    if (t.id === "iroha-question-size") {
      store.set("jp_ui_sections_v1", JSON.stringify({ ...uiSections(), listeningQuestionSize: t.value }));
      applyDisplay();
    } else if (t.id === "iroha-listening-rate") {
      const v = Number(t.value);
      if (RATES.includes(v)) store.set("jp_exam_tts_rate_v1", String(v));
    } else if (t.id === "jaVoiceSelect") {
      store.set("jp_voice_uri", t.value);
      Iroha.audio.media._jaVoice = null;
    } else if (t.id === "furiganaModeEnabled") {
      store.set("jp_furigana_modes_v1", JSON.stringify({ ...furiModes(), enabled: t.checked }));
      render();
      window.IROHA_SHARED_UI.refresh();
    } else if (t.dataset.furiMode) {
      const m = furiModes();
      m.modes[t.dataset.furiMode] = t.value !== "off";
      store.set("jp_furigana_modes_v1", JSON.stringify(m));
      window.IROHA_SHARED_UI.refresh();
    }
  }
  function onClick(e) {
    if (!e.target.closest("#screen-settings")) return;
    const chip = e.target.closest("[data-ch]");
    if (chip) return toggleChapter(Number(chip.dataset.ch));
    const sw = e.target.closest(".audio-switch");
    if (sw) return onSwitch(sw);
    const act = e.target.closest("[data-set]")?.dataset.set;
    if (act === "all-ch") {
      const all = chapters();
      return saveChapters(activeChapters().size === all.length ? new Set([all[0]]) : new Set(all));
    }
    if (act === "preview") {
      Iroha.audio.media._jaVoice = null;
      Iroha.audio.media._speakDevice?.("こんにちは。日本語の勉強をしましょう。", 1);
    }
  }
  function install() {
    document.addEventListener("click", onClick);
    document.addEventListener("change", onChange);
    window.IROHA_SHARED_UI.onRefresh(() => {
      const b = $("iroha-global-reading-switch");
      if (b) setSwitch(b, window.app.furiOn);
    });
    applyDisplay();
    render();
  }

  Iroha.ui.settings = Object.freeze({ install, open, render, selectTab, listenRate, furiModes });
})();
