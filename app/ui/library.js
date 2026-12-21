// 자료: 단어장 (search, chapter range, memory filter, 40-row batches) and the 문법 / 예문 / 회화
// views, which still come from the keep-layer study-library-details.js. Spec: spec/E-screens.md §5;
// old LibraryService v46:9431-10010 and getMemoryState v46:25081.
(() => {
  "use strict";
  const Iroha = window.Iroha;
  const { content, reading } = Iroha;
  const $ = (id) => document.getElementById(id);
  const esc = reading.escapeHTML;
  const toHira = (s) => String(s).replace(/[ァ-ヶ]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 96));

  const ctx = { type: "vocab", chapter: "all", cache: null, cacheType: null, query: "", filter: "all", frame: 0, renderId: 0, retry: 0 };
  const LEVEL = { new: 0, learning: 1, settling: 2, mastered: 3 };
  const TITLES = { vocab: "단어장", grammar: "문법 정리", sentence: "예문", dialogue: "회화" };
  let observer = null;
  const searchIndex = new WeakMap();

  // ---------------------------------------------------------------- memory state
  function memoryState(row) {
    const key = content.itemKey(row, "srs");
    const rec = key && Iroha.review.words.data()[key];
    if (!rec) return { level: 0, label: "처음", cls: "mem-new" };
    if (Iroha.review.words.isMastered(rec)) return { level: 3, label: "장기 기억", cls: "mem-mastered" };
    if ((Number(rec.interval) || 0) >= 5 || (Number(rec.reps) || 0) >= 3) return { level: 2, label: "정착", cls: "mem-settling" };
    return { level: 1, label: "학습 중", cls: "mem-learning" };
  }

  // ---------------------------------------------------------------- chapters
  const hasCh = (ch) => ctx.chapter === "all" || ctx.chapter === ch;
  function renderChips() {
    const grid = $("libChapterDrawerGrid");
    const label = ctx.chapter === "all" ? "모든 장" : ctx.chapter + "장";
    $("libChapterTriggerText").textContent = label;
    $("libChapterDrawerCurrent").textContent = label;
    if (!grid) return;
    const opt = (text, value, cls = "") => {
      const on = ctx.chapter === value;
      return `<button type="button" class="lib-ch-drawer-option${cls ? " " + cls : ""}${on ? " active" : ""}" data-lib-ch="${value}" aria-pressed="${on}">${text}</button>`;
    };
    grid.innerHTML = opt("모든 장", "all", "all") + content.CoreDB.chapters.slice().sort((a, b) => a - b).map((c) => opt(c + "장", c)).join("");
  }
  function setChapterDrawer(open) {
    const o = $("libChapterDrawerOverlay");
    const t = $("libChapterTrigger");
    if (!o) return;
    if (open) renderChips();
    o.classList.toggle("open", open);
    o.setAttribute("aria-hidden", String(!open));
    t?.setAttribute("aria-expanded", String(open));
    if (open) requestAnimationFrame(() => o.querySelector(".lib-ch-drawer-option.active")?.focus({ preventScroll: true }));
    else t?.focus({ preventScroll: true });
  }
  function selectChapter(v) {
    ctx.chapter = v === "all" ? "all" : Number(v);
    ctx.cache = null;
    setChapterDrawer(false);
    render(ctx.type);
  }

  // ---------------------------------------------------------------- grammar cards (v46:9562-9619)
  const stripEmoji = (s) => String(s || "").replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE0F}]/gu, "").replace(/^\s+/, "");
  function formatGrammar(text) {
    const lines = stripEmoji(text).split(/<br\s*\/?>/i).map((x) => x.trim()).filter(Boolean);
    const forms = [];
    const examples = [];
    const warnings = [];
    for (const x of lines) {
      if (x.startsWith("▶")) forms.push(`<div class="gr-rule">${x.replace(/^▶\s*/, "")}</div>`);
      else if (x.startsWith("예:") || x.startsWith("예)")) {
        const v = x.replace(/^예[:)]\s*/, "");
        const m = /^(.*?)[（(]([가-힣][^()（）]*)[）)]$/u.exec(v);
        if (m && !/[가-힣]/u.test(m[1])) {
          const jp = m[1].trim();
          const q = jp.replace(/&/g, "&amp;").replace(/"/g, "&quot;");
          examples.push(
            `<div class="gr-ex gr-ex-recall notranslate"><button type="button" class="lib-resource-speech gr-ex-jp" lang="ja" aria-label="예문 듣기" data-speech="${q}" onclick="window.app.media.speak(this.dataset.speech)">${jp}</button><button type="button" class="lib-mask chat-meaning-mask" data-answer-kind="translation" aria-label="예문 뜻 보기" aria-expanded="false" onclick="window.app.toggleLibraryMeaning(this,'문법')"><span lang="ko">${m[2]}</span></button></div>`,
          );
        } else examples.push(`<div class="gr-ex notranslate">${v}</div>`);
      } else if (x.startsWith("※") || x.startsWith("⚠")) warnings.push(`<div class="gr-warning">${x}</div>`);
      else forms.push(`<div class="gr-note">${x}</div>`);
    }
    return (
      (forms.length ? `<h5 class="gr-sub">형태와 뜻</h5>${forms.join("")}` : "") +
      (examples.length ? `<h5 class="gr-sub">예문 · 뜻을 떠올린 뒤 눌러 확인</h5>${examples.join("")}` : "") +
      (warnings.length ? `<h5 class="gr-sub">주의</h5>${warnings.join("")}` : "")
    );
  }
  function grammarPreview(rule) {
    const lines = stripEmoji(rule?.content || "").split(/<br\s*\/?>/i).map((x) => x.trim()).filter(Boolean);
    const n = (lines.find((x) => x.startsWith("▶")) || lines[0] || "").replace(/^▶\s*/, "").replace(/<[^>]*>/g, "");
    return n.length > 70 ? n.slice(0, 68) + "…" : n;
  }
  function grammarCard(rule, open = false) {
    return `<details class="gr-card gr-note-card" ${open ? "open" : ""}>
            <summary><div><div class="gr-title">${stripEmoji(rule.title)}</div><p>${grammarPreview(rule)}</p></div><span class="gr-open-label">열기</span></summary>
            <div class="gr-note-body">
                <section class="gr-note-section">${formatGrammar(rule.content)}</section>
            </div>
        </details>`;
  }
  function toggleMeaning(btn, kind = "") {
    if (!btn) return;
    const on = btn.classList.toggle("reveal");
    btn.setAttribute("aria-expanded", String(on));
    btn.setAttribute("aria-label", `${kind ? kind + " " : ""}${kind ? "해석" : "뜻"} ${on ? "가리기" : "보기"}`);
  }
  /** The object the keep-layer study-library-details.js reads (old LibraryService shape). */
  const detailsHost = {
    platform: { document, requestAnimationFrame: (f) => requestAnimationFrame(f), cancelAnimationFrame: (n) => cancelAnimationFrame(n) },
    data: { CoreDB: content.CoreDB, getExerciseSentenceRows: () => content.exerciseSentenceRows(), escapeHTML: esc, furigana: reading.furigana },
    context: {
      get libChapter() { return ctx.chapter; },
      get libCache() { return ctx.cache; },
      set libCache(v) { ctx.cache = v; },
      get libCacheType() { return ctx.cacheType; },
      set libCacheType(v) { ctx.cacheType = v; },
    },
    actions: { libHasCh: hasCh, _renderGrammarRuleCard: grammarCard },
  };

  // ---------------------------------------------------------------- vocabulary rows (v46:9673-9923)
  function filterRows(rows, memo) {
    const q = toHira(String(ctx.query || "").toLocaleLowerCase()).replace(/\s+/g, "");
    const f = ctx.filter || "all";
    if (f === "all" && !q) return rows.slice();
    return rows.filter((row) => {
      if (f !== "all") {
        const m = memoryState(row);
        memo.set(row, m);
        if (m.level !== LEVEL[f]) return false;
      }
      if (!q) return true;
      const source = [row.k, row.h, row.m, ...(row.libraryVariants || []).flatMap((v) => [v.k, v.h, v.m])].join(" ");
      let entry = searchIndex.get(row);
      if (!entry || entry.source !== source) {
        entry = { source, normalized: toHira(source.toLocaleLowerCase()).replace(/\s+/g, "") };
        searchIndex.set(row, entry);
      }
      return entry.normalized.includes(q);
    });
  }
  const ICON =
    '<span class="lib-sound-icon" aria-hidden="true">' + window.IROHA_STUDY_MARKUP.icon("speaker", 16) + "</span>";
  /** "쓰임·비슷한 표현" under an audited word (old decorateLibraryRow). */
  function auditRow(row) {
    const html = Iroha.vocabAudit?.contentHTML(row, esc, (j, h) => reading.furigana(j, h));
    return html ? `<tr class="lib-vocab-audit"><td colspan="2"><details class="audit-details"><summary>쓰임·비슷한 표현</summary><div class="audit-body">${html}</div></details></td></tr>` : "";
  }
  const speech = (row) =>
    `<button type="button" class="notranslate lib-vocab-word lib-resource-speech" aria-label="${esc(row.k)} 듣기" data-speak="${esc(row.h || row.k)}"><span class="lib-japanese-text">${reading.furigana(row.k, row.h)}</span>${ICON}</button>`;

  function renderVocabRows() {
    cancelAnimationFrame(ctx.frame);
    ctx.frame = 0;
    const body = $("libBody");
    if (!body) return;
    const raw = Array.isArray(ctx.cache) ? ctx.cache : [];
    const memo = new Map();
    const matched = new Set(filterRows(raw, memo));
    const all = ctx.chapter === "all";
    const groups = new Map();
    raw.forEach((row, index) => {
      const key = content.itemKey(row, "srs");
      const id = all && key ? key : "row:" + index;
      if (!groups.has(id)) groups.set(id, { row, key, rows: [], matched: false });
      const g = groups.get(id);
      g.rows.push(row);
      if (matched.has(row)) g.matched = true;
    });
    const visible = [...groups.values()].filter((g) => g.matched);
    $("libVocabResultStatus").textContent = visible.length + " / " + groups.size + "개 단어";
    const renderRow = (item, index) => {
      const row = item.row;
      const mem = memo.get(row) || memoryState(row);
      const heading = index === 0 || visible[index - 1].row.ch !== row.ch ? `<tr class="lib-section-row"><td colspan="2"><span>${row.ch}장</span></td></tr>` : "";
      const chs = [...new Set(item.rows.map((v) => v.ch))].sort((a, b) => a - b);
      const appear = all && chs.length > 1 ? `<small class="lib-word-chapters">등장 · ${chs.map((c) => esc(c + "장")).join(", ")}</small>` : "";
      const members = all ? item.rows.flatMap((v) => [v, ...(v.libraryVariants || [])]) : item.rows;
      const forms = new Map();
      const glosses = new Map();
      for (const v of members) {
        const sig = JSON.stringify([String(v.k), String(v.h || "")]);
        if (!forms.has(sig)) forms.set(sig, v);
        const g = String(v.m || "");
        if (g && !glosses.has(g)) glosses.set(g, v);
      }
      const variants = [...forms.values()].filter((v) => String(v.k) !== String(row.k) || String(v.h || "") !== String(row.h || ""));
      const alt = variants.length ? `<div class="lib-word-variants"><small>다른 표기·형태</small>${variants.map(speech).join("")}</div>` : "";
      const meanings = [...glosses]
        .map(([m, v]) => `<span class="lib-word-gloss">${glosses.size > 1 && variants.length ? `<small class="lib-word-gloss-label">${esc(v.k)}</small>` : ""}${esc(m)}</span>`)
        .join("");
      return (
        heading +
        `<tr class="lib-vocab-row" data-srs-key="${esc(item.key)}"><td class="lib-vocab-ja"><div class="lib-card-meta"><span class="v4-memory-badge ${mem.cls}">${mem.label}</span>${appear}</div>${speech(row)}${alt}</td>` +
        `<td class="lib-vocab-meaning"><button type="button" class="lib-mask lib-vocab-mask" aria-label="뜻 보기" aria-expanded="false" data-mask=""><span>${meanings}</span></button></td></tr>` +
        auditRow(row)
      );
    };
    observer?.disconnect();
    if (!visible.length) {
      body.innerHTML = '<tr class="lib-vocab-empty"><td>조건에 맞는 단어가 없습니다.<small>검색어나 기억 상태를 바꿔 보세요.</small></td></tr>';
      return;
    }
    const BATCH = 40;
    let end = Math.min(BATCH, visible.length);
    const range = (a, b) => visible.slice(a, b).map((item, i) => renderRow(item, a + i)).join("");
    body.innerHTML = range(0, end) + (end < visible.length ? '<tr class="lib-word-more"><td colspan="2"><button type="button">단어 더 보기</button></td></tr>' : "");
    if (end === visible.length) return;
    const marker = body.lastElementChild;
    const append = (manual) => {
      if (marker.parentNode !== body || !$("screen-library").classList.contains("active")) return;
      const start = end;
      end = Math.min(end + BATCH, visible.length);
      const prev = marker.previousElementSibling;
      marker.insertAdjacentHTML("beforebegin", range(start, end));
      if (manual) {
        const first = prev.nextElementSibling;
        (first.classList.contains("lib-vocab-row") ? first : first.nextElementSibling)?.querySelector("button")?.focus({ preventScroll: true });
      }
      if (end === visible.length) {
        observer?.disconnect();
        marker.remove();
      }
    };
    marker.querySelector("button").onclick = () => append(true);
    if (typeof IntersectionObserver !== "function") return;
    observer = new IntersectionObserver((es) => es.some((x) => x.target === marker && x.isIntersecting) && append(false), {
      root: $("libResults"),
      rootMargin: "260px 0px",
    });
    observer.observe(marker);
  }

  // ---------------------------------------------------------------- screen
  function libraryFuriOn() {
    const m = Iroha.ui.settings?.furiModes?.();
    return m && m.enabled ? m.modes.library !== false : window.app.furiOn;
  }
  function paintFuri() {
    const on = libraryFuriOn();
    $("screen-library")?.classList.toggle("lib-furi-off", !on);
    $("screen-library")?.classList.toggle("lib-furi-on", on);
    const b = $("btnFuri");
    if (b) window.IROHA_READING.paint(b, on);
  }
  function render(type) {
    observer?.disconnect();
    ctx.type = type;
    const id = ++ctx.renderId;
    renderChips();
    paintFuri();
    const page = $("screen-library");
    page.dataset.libraryCategory = type;
    const status = $("libVocabResultStatus");
    status.textContent = "";
    const body = $("libBody");
    const table = $("listTable");
    const cards = $("grammarCards");
    $("libVocabSearchControl").hidden = type !== "vocab";
    $("libVocabMemoryFilter").hidden = type !== "vocab";
    body.replaceChildren();
    cards.innerHTML = "";
    table.style.display = type === "grammar" ? "none" : "";
    cards.style.display = "none";
    table.classList.toggle("dialogue-table", type === "dialogue");
    table.classList.toggle("vocab-table", type === "vocab");
    table.classList.toggle("sentence-table", type === "sentence");
    $("libTitle").textContent = TITLES[type] || "자료";
    if (type !== "vocab") {
      status.textContent = "자료를 불러오는 중";
      const current = () => ctx.renderId === id && page.classList.contains("active");
      import(new URL("./study-library-details.js?v=4ab7a3ce51", document.baseURI).href + (ctx.retry ? "&retry=" + ctx.retry : ""))
        .then((mod) => current() && mod.renderLibraryDetails(type, detailsHost))
        .catch(() => {
          if (!current()) return;
          const retry = document.createElement("button");
          retry.type = "button";
          retry.textContent = "다시 불러오기";
          retry.onclick = () => {
            ctx.retry++;
            render(type);
          };
          status.replaceChildren("자료를 불러오지 못했어요. ", retry);
        });
      return;
    }
    if (!ctx.cache || ctx.cacheType !== type) {
      ctx.cache = content.CoreDB.master
        .filter((row) => row && row.type === "word" && String(row.k || row.q || "").trim() && hasCh(row.ch))
        .sort((a, b) => Number(a.ch) - Number(b.ch));
      ctx.cacheType = type;
    }
    const input = $("libVocabSearch");
    if (input.value !== ctx.query) input.value = ctx.query;
    $("libVocabMemoryFilter").value = ctx.filter;
    renderVocabRows();
  }
  function show(type) {
    window.app?.stopAllAudio?.();
    ctx.cache = null;
    Iroha.ui.home.go("screen-library");
    $("libResults").scrollTop = 0;
    render(type);
  }

  function onClick(e) {
    if (!e.target.closest("#screen-library")) return;
    const ch = e.target.closest("[data-lib-ch]");
    if (ch) return selectChapter(ch.dataset.libCh);
    const mask = e.target.closest("[data-mask]");
    if (mask) return toggleMeaning(mask, mask.dataset.mask);
    const sp = e.target.closest("[data-speak]");
    if (sp) return Iroha.audio.media.speak(sp.dataset.speak);
    if (e.target === $("libChapterDrawerOverlay")) return setChapterDrawer(false);
    const a = e.target.closest("[data-lib]")?.dataset.lib;
    if (a === "back") {
      window.app?.stopAllAudio?.();
      return Iroha.ui.nav.openPractice("library");
    }
    if (a === "chapters") return setChapterDrawer(true);
    if (a === "chapters-close") return setChapterDrawer(false);
    if (a === "furi") {
      const m = Iroha.ui.settings?.furiModes?.();
      if (m && m.enabled) {
        m.modes.library = !libraryFuriOn();
        Iroha.store.set("jp_furigana_modes_v1", JSON.stringify(m));
      } else window.app.toggleFurigana();
      return paintFuri();
    }
  }
  function onSearch(e) {
    if (e.target.id !== "libVocabSearch") return;
    ctx.query = String(e.target.value || "");
    cancelAnimationFrame(ctx.frame);
    if (e.isComposing) return;
    ctx.frame = requestAnimationFrame(() => {
      ctx.frame = 0;
      if (ctx.type === "vocab" && $("screen-library").classList.contains("active")) {
        $("libResults").scrollTop = 0;
        renderVocabRows();
      }
    });
  }
  function install() {
    document.addEventListener("click", onClick);
    document.addEventListener("input", onSearch);
    document.addEventListener("compositionend", onSearch);
    document.addEventListener("change", (e) => {
      if (e.target.id !== "libVocabMemoryFilter") return;
      const v = e.target.value;
      ctx.filter = Object.hasOwn(LEVEL, v) ? v : "all";
      $("libResults").scrollTop = 0;
      if (ctx.type === "vocab") renderVocabRows();
    });
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && $("libChapterDrawerOverlay")?.classList.contains("open")) setChapterDrawer(false);
    });
    window.IROHA_SHARED_UI.onRefresh(() => $("screen-library")?.classList.contains("active") && paintFuri());
  }

  window.app.toggleLibraryMeaning = toggleMeaning;
  Iroha.ui.library = Object.freeze({ install, show, render, memoryState, detailsHost });
})();
