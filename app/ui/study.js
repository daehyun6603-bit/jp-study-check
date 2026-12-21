// Word card screen (#screen-study): daily word review, mastered check, extra round, new words.
// Spec: spec/C-questions.md §4.1, §6.1, §8, §10; spec/E-screens.md §7. One owner for the card:
// the old word-recall, word-engine, homonym and grade hooks are written here as plain steps.
// Not in this trial yet: daily sentence cards, homonym panel, vocabulary audit notes, "이전 답안 수정".
(() => {
  "use strict";
  const Iroha = (window.Iroha = window.Iroha || {});
  const { store, content, review, wordPlan, plan, reading } = Iroha;
  const $ = (id) => document.getElementById(id);
  const esc = reading.escapeHTML;
  const toast = (m, ms) => Iroha.ui.showToast(m, ms);

  // 40 scenes [verb, noun, ko, ja] for "익힌 단어 · 상황 회상" (v46:18595-18638).
  const SCENES = [
    ["借りる", "本", "책을 빌리다", "本を借りる"],
    ["読む", "本", "책을 읽다", "本を読む"],
    ["読む", "新聞", "신문을 읽다", "新聞を読む"],
    ["買う", "本", "책을 사다", "本を買う"],
    ["買う", "切符", "표를 사다", "切符を買う"],
    ["飲む", "水", "물을 마시다", "水を飲む"],
    ["飲む", "薬", "약을 먹다", "薬を飲む"],
    ["食べる", "ご飯", "밥을 먹다", "ご飯を食べる"],
    ["食べる", "朝ご飯", "아침밥을 먹다", "朝ご飯を食べる"],
    ["行く", "学校", "학교에 가다", "学校に行く"],
    ["行く", "駅", "역에 가다", "駅に行く"],
    ["帰る", "家", "집에 돌아가다", "家に帰る"],
    ["乗る", "電車", "전철을 타다", "電車に乗る"],
    ["乗る", "バス", "버스를 타다", "バスに乗る"],
    ["降りる", "電車", "전철에서 내리다", "電車を降りる"],
    ["会う", "友達", "친구를 만나다", "友達に会う"],
    ["聞く", "音楽", "음악을 듣다", "音楽を聞く"],
    ["撮る", "写真", "사진을 찍다", "写真を撮る"],
    ["書く", "手紙", "편지를 쓰다", "手紙を書く"],
    ["送る", "手紙", "편지를 보내다", "手紙を送る"],
    ["送る", "荷物", "짐을 보내다", "荷物を送る"],
    ["作る", "料理", "요리를 만들다", "料理を作る"],
    ["開ける", "窓", "창문을 열다", "窓を開ける"],
    ["開ける", "ドア", "문을 열다", "ドアを開ける"],
    ["閉める", "窓", "창문을 닫다", "窓を閉める"],
    ["閉める", "ドア", "문을 닫다", "ドアを閉める"],
    ["洗う", "手", "손을 씻다", "手を洗う"],
    ["洗う", "顔", "얼굴을 씻다", "顔を洗う"],
    ["使う", "電話", "전화를 사용하다", "電話を使う"],
    ["待つ", "バス", "버스를 기다리다", "バスを待つ"],
    ["持つ", "荷物", "짐을 들다", "荷物を持つ"],
    ["置く", "本", "책을 놓다", "本を置く"],
    ["消す", "電気", "불을 끄다", "電気を消す"],
    ["つける", "電気", "불을 켜다", "電気をつける"],
    ["休む", "会社", "회사에 출근하지 않고 쉬다", "会社を休む"],
    ["習う", "日本語", "일본어를 배우다", "日本語を習う"],
    ["教える", "日本語", "일본어를 가르치다", "日本語を教える"],
    ["泳ぐ", "海", "바다에서 수영하다", "海で泳ぐ"],
    ["歩く", "公園", "공원을 걷다", "公園を歩く"],
    ["渡る", "橋", "다리를 건너다", "橋を渡る"],
  ];
  const LABEL = { dailyword: "단어 복습", dailynew: "추가 단어 첫 학습", extra50: "추가 단어 복습", masteredcheck: "장기 단어 점검" };
  const fnv = (s) => {
    let h = 2166136261;
    for (const c of s) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
    return h >>> 0;
  };
  const pad2 = (n) => String(n).padStart(2, "0");
  const localDay = (t = Date.now()) => {
    const d = new Date(t);
    return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
  };
  const srs = () => review.words.data();
  const keyOf = (row) => content.itemKey(row);
  const good = (r) => !!r && Number(r.reps) >= 1 && Number(r.lastQuality) >= 3;

  let S = null; // the running session

  // ------------------------------------------------------------------ queues (§4.1)
  function allWordMap() {
    return content.wordMap(content.combinedWords());
  }
  function queueFor(kind) {
    const map = wordPlan.dailyWordMap();
    if (kind === "dailyword") {
      const p = wordPlan.ensure();
      const done = new Set(p.reviewAnswered || []);
      return { keys: (p.reviewKeys || []).filter((k) => !done.has(k) && map.has(k)), map, total: (p.reviewKeys || []).length, answered: done.size };
    }
    if (kind === "masteredcheck") {
      let prog = wordPlan.mastered.progress(false);
      const extra = prog.done;
      if (extra) prog = wordPlan.mastered.progress(true);
      const all = allWordMap();
      return { keys: prog.remaining.filter((k) => all.has(k)), map: all, total: prog.assigned, answered: prog.answered, extra };
    }
    if (kind === "extra50") {
      const p = wordPlan.extraRound();
      const done = new Set(p.extraAnswered || []);
      return { keys: (p.extraKeys || []).filter((k) => !done.has(k) && map.has(k)), map, total: (p.extraKeys || []).length, answered: done.size };
    }
    if (kind === "dailynew") {
      // Same list as the home "신규 단어" number: class words, then new words up to today's limit.
      const keys = plan.roadmap.newWordKeys().filter((k) => map.has(k));
      return { keys, map, total: keys.length, answered: 0 };
    }
    return { keys: [], map, total: 0, answered: 0 };
  }

  // ------------------------------------------------------------------ direction (IROHA_RECALL_POLICY v35)
  function recognizeSet(queue) {
    const day = localDay();
    const keys = [...new Set(queue.filter((row) => Number(srs()[row._key]?.reps) >= 1).map((row) => row._key))].sort(
      (a, b) => fnv(day + "|" + a) - fnv(day + "|" + b) || a.localeCompare(b),
    );
    return new Set(keys.slice(0, keys.length > 1 ? Math.max(1, Math.round(0.2 * keys.length)) : 0));
  }
  function direction(row) {
    if (S.kind === "masteredcheck") return wordPlan.mastered.direction(row._key);
    if (S.kind === "dailynew") return "recognize";
    const r = srs()[row._key];
    if (!r || Number(r.reps) < 1) return "recognize";
    if (S.recognize.has(row._key)) return "recognize";
    const day = localDay();
    if (good(r) && Number(r.reps) >= 3 && fnv(day + "|" + row._key) % 5 === 0) {
      const words = content.combinedWords();
      const scenes = SCENES.filter((s) => s[0] === row.q && words.some((w) => w.q === s[1] && good(srs()[keyOf(w)])));
      if (scenes.length) return scenes[fnv(day + "|scene|" + row._key) % scenes.length];
    }
    return "produce";
  }

  // ------------------------------------------------------------------ text helpers
  const furiOn = () => window.app?.furiOn !== false;
  const ruby = (q, h) => (furiOn() ? reading.furigana(q, h) : esc(q));
  /** Meaning cue for the produce direction: grammar labels and parentheses that give the answer away removed. */
  function cueFor(row) {
    const audited = Iroha.vocabAudit?.detailFor(row)?.cue;
    if (audited) return audited;
    let m = String(row.a || row.m || "").replace(/\s*\((?:[1-3]그룹 동사|い형용사|な형용사|명사|부사)\)\s*$/u, "");
    m = m.replace(/[（(][^()（）]*[぀-ヿ㐀-鿿][^()（）]*[)）]/gu, "").trim();
    return m || String(row.a || row.m || "");
  }
  const gloss = (m) => esc(String(m || "").replace(/\s*;\s*/g, " · "));
  function example(row) {
    const raw = row.raw || {};
    if (raw.ex_j && raw.ex_h && raw.ex_m) return { j: raw.ex_j, h: raw.ex_h, m: raw.ex_m };
    // Examples written later for textbook words (keep-layer word-examples, app.wordExampleFor).
    try {
      return window.app?.wordExampleFor?.(row) || null;
    } catch {
      return null;
    }
  }

  // ------------------------------------------------------------------ screen
  function show(id) {
    for (const s of document.querySelectorAll(".screen")) s.classList.toggle("active", s.id === id);
    document.body.dataset.screen = id;
    window.scrollTo?.(0, 0);
  }
  function start(kind) {
    const q = queueFor(kind);
    if (!q.keys.length) {
      if (kind === "dailynew") toast("오늘 신규 단어는 모두 확인했어요");
      else if (kind === "extra50") toast("자유 복습할 학습 단어가 아직 없어요");
      else toast("이 학습은 오늘 완료했어요");
      return false;
    }
    const queue = q.keys.map((k) => ({ ...q.map.get(k), _key: k, _qmode: "srs" }));
    S = { kind, queue, idx: 0, total: q.total, answered: q.answered, extra: !!q.extra, recognize: null, done: 0 };
    S.recognize = recognizeSet(queue);
    window.app.state = Object.assign(window.app.state || {}, { sessionKind: kind, mode: "srs", queue, idx: 0 });
    show("screen-study");
    render();
    return true;
  }
  function current() {
    return S && S.queue[S.idx];
  }
  function render() {
    const row = current();
    if (!row) return finish();
    if (kindBlocked(row)) return;
    const dir = direction(row);
    S.dir = dir;
    S.revealed = false;
    S.shownAt = Date.now();
    const scene = Array.isArray(dir);
    const label = S.kind === "masteredcheck" ? "장기 단어 점검" : LABEL[S.kind];
    const n = S.kind === "dailynew" ? S.queue.length : S.total;
    const i = Math.min(n, (S.kind === "dailynew" ? 0 : S.answered) + S.done + 1);
    $("studyTitle").textContent = label;
    // Started from ④ on home: show the same count the home row shows, not this batch's place.
    const slotP = S.kind !== "dailynew" && Iroha.ui.active?.slot === "word" ? plan.roadmap.progress("word") : null;
    if (slotP) {
      $("studyProgress").textContent = `${slotP.more ? "더 하기" : "오늘"} ${slotP.done} / ${slotP.total}`;
      $("studyProgFill").style.width = `${slotP.total ? Math.round((slotP.done / slotP.total) * 100) : 0}%`;
    } else if (S.kind === "dailynew") {
      // 신규 단어: the same number as the home row ("N개" left today), counted down as cards are seen.
      $("studyProgress").textContent = `오늘 ${Math.max(0, n - S.done)}개 남음`;
      $("studyProgFill").style.width = `${n ? Math.round((S.done / n) * 100) : 0}%`;
    } else {
      $("studyProgress").textContent = `${i} / ${n}`;
      $("studyProgFill").style.width = `${n ? Math.round(((i - 1) / n) * 100) : 0}%`;
    }
    $("qTypeLabel").textContent =
      S.kind === "masteredcheck"
        ? dir === "recognize" ? "장기 단어 점검 · 일본어 → 뜻" : "장기 단어 점검 · 뜻 → 일본어"
        : dir === "recognize" ? "일본어 → 뜻 · 속으로 답하기" : scene ? "익힌 단어 · 상황 회상" : "뜻 → 일본어 · 속으로 답하기";
    const main = $("qMainText");
    if (dir === "recognize") {
      // Masteredcheck recognize tests the reading too, so no ruby before the answer.
      main.innerHTML = S.kind === "masteredcheck" ? esc(row.q) : ruby(row.q, row.h);
      main.lang = "ja";
      $("qGuide").textContent = S.kind === "masteredcheck" ? "읽기·뜻을 모두 떠올리세요." : "뜻을 떠올리세요.";
    } else {
      main.textContent = scene ? dir[2] : cueFor(row);
      main.lang = "ko";
      const hint = scene ? "" : Iroha.vocabAudit?.hintFor(row) || "";
      $("qGuide").textContent = "표기·읽기를 떠올리세요." + (hint ? " " + hint : "");
    }
    $("answerArea").hidden = true;
    $("answerArea").innerHTML = "";
    $("evalContainer").hidden = true;
    $("flashcardCover").hidden = false;
    $("btnSpeaker").hidden = dir !== "recognize";
    window.app.state.idx = S.idx;
    $("flashcardCover").focus?.();
  }
  /** New words: a non-class word stops once today's limit is reached (§9.7 guardNew). */
  function kindBlocked(row) {
    if (S.kind !== "dailynew") return false;
    const ok = plan.roadmap.canLearnNewWord(row);
    if (ok.ok) return false;
    finish(ok.message);
    return true;
  }
  function reveal() {
    const row = current();
    if (!row || S.revealed || busy) return;
    S.revealed = true;
    S.responseMs = Date.now() - S.shownAt;
    const scene = Array.isArray(S.dir);
    const main = $("qMainText");
    if (S.dir !== "recognize") {
      main.innerHTML = scene ? esc(S.dir[2]) : esc(cueFor(row));
    } else main.innerHTML = reading.furigana(row.q, row.h);
    const parts = [];
    if (scene) parts.push(`<p class="ans-word" lang="ja">${reading.furigana(S.dir[3], "")}</p>`);
    parts.push(`<p class="ans-word" lang="ja">${reading.furigana(row.q, row.h)}</p>`);
    if (row.h && row.h !== row.q) parts.push(`<p class="ans-kana" lang="ja">${esc(row.h)}</p>`);
    parts.push(`<p class="ans-mean">${gloss(row.a || row.m)}</p>`);
    const ex = example(row);
    if (ex)
      parts.push(
        `<section class="ans-example" aria-label="예문"><h3>예문</h3><button type="button" class="ex-jp" lang="ja" data-speak="${esc(ex.h || ex.j)}">${ruby(ex.j, ex.h)}</button><p>${esc(ex.m)}</p></section>`,
      );
    const audit = row.type === "word" || row.type === undefined ? Iroha.vocabAudit?.contentHTML(row, esc, ruby) : "";
    if (audit) parts.push(`<section class="audit-answer" aria-label="단어의 뜻과 쓰임"><h3>뜻과 쓰임</h3>${audit}</section>`);
    $("answerArea").innerHTML = parts.join("");
    $("answerArea").hidden = false;
    $("flashcardCover").hidden = true;
    $("evalContainer").hidden = false;
    $("btnSpeaker").hidden = false;
    // 정답 후 자동 발음 (old app.autoTTS(260), spec F-audio §3; jp_auto_tts "off" turns it off).
    if (Iroha.store.get("jp_auto_tts", "on") !== "off") {
      const token = S;
      setTimeout(() => S === token && S.revealed && speak(), 260);
    }
    $("gradeGuide").textContent =
      S.dir === "recognize" ? "답을 보기 전에 떠올렸으면 ‘혼자 떠올림’, 아니면 ‘모름’." : "답을 보기 전에 모두 떠올렸을 때만 ‘혼자 떠올림’.";
  }

  // ------------------------------------------------------------------ grading (§8)
  function readJSON(key, fallback) {
    const v = store.getJSON(key, null);
    return v && typeof v === "object" && !Array.isArray(v) ? v : fallback;
  }
  function recordSkill(row, ok) {
    let id;
    try {
      id = content.aliases.canonical(content.identity.skillId(row, "meaning"));
    } catch {
      return;
    }
    if (!id) return;
    const all = readJSON("jp_skill_v1", {});
    const rec = (all[id] = all[id] || {});
    const s = (rec.meaning = rec.meaning || { seen: 0, correct: 0, wrong: 0, last: 0 });
    s.seen++;
    ok ? s.correct++ : s.wrong++;
    s.last = Date.now();
    store.setJSON("jp_skill_v1", all);
  }
  function addWrongNote(row) {
    const note = store.getJSON("jp_wrongnote", null);
    const items = Array.isArray(note?.items) ? note.items : Array.isArray(note) ? note : [];
    if (items.some((x) => x && content.itemKey(x) === row._key)) return;
    const lite = { type: row.type || "word", ch: row.ch, q: row.q, h: row.h, a: row.a, m: row.m, contentId: row.contentId, studyId: row.studyId, _qmode: "srs" };
    store.setJSON("jp_wrongnote", { date: Iroha.time.unpaddedDay(), items: [...items, lite] });
  }
  function firstLearned(key) {
    const log = readJSON("jp_new_word_learning_log_v1", {});
    const today = localDay();
    log[today] = [...new Set([...(log[today] || []), key])];
    const cut = new Date();
    cut.setDate(cut.getDate() - 14);
    for (const d of Object.keys(log)) if (d < localDay(cut.getTime())) delete log[d];
    store.setJSON("jp_new_word_learning_log_v1", log);
    const all = srs();
    if (all[key] && !all[key].firstLearnedAt) {
      all[key].firstLearnedAt = Date.now();
      review.words.save();
    }
  }
  function recallStats(q) {
    if (!["dailyword", "extra50"].includes(S.kind) || ![1, 2, 4].includes(q)) return;
    const v = readJSON("jp_weekly_recall_stats_v1", {});
    const today = localDay();
    const dir = S.dir === "recognize" ? "recognize" : "produce";
    const day = (v[today] = v[today] || { total: 0, immediate: 0, partial: 0, miss: 0 });
    day.directions = day.directions || {};
    day.directions[dir] = day.directions[dir] || { total: 0, immediate: 0, partial: 0, miss: 0 };
    const field = q === 4 ? "immediate" : q === 2 ? "partial" : "miss";
    for (const o of [day, day.directions[dir]]) {
      o.total = (Number(o.total) || 0) + 1;
      o[field] = (Number(o[field]) || 0) + 1;
    }
    const cut = new Date();
    cut.setHours(12, 0, 0, 0);
    cut.setDate(cut.getDate() - 34);
    for (const d of Object.keys(v)) if (d < localDay(cut.getTime())) delete v[d];
    store.setJSON("jp_weekly_recall_stats_v1", v);
  }
  function noteServed(row) {
    const list = store.getJSON("jp_recent_served_v2", []);
    const arr = Array.isArray(list) ? list : [];
    const now = Date.now();
    const key = "bid:" + (row.studyId || row._key);
    const last = arr[arr.length - 1];
    if (last && last.key === key && last.mode === "srs" && now - last.at < 15000) return;
    arr.push({ key, ch: Number(row.ch) || 0, mode: "srs", at: now });
    store.setJSON("jp_recent_served_v2", arr.filter((e) => e && e.at >= now - 12096e5).slice(-420));
  }
  let busy = false;
  function grade(q) {
    const row = current();
    if (!row || !S.revealed || busy) return;
    busy = true;
    try {
      const key = row._key;
      const ok = q >= 3;
      Iroha.audio.tone?.(ok);
      if (S.kind === "masteredcheck") {
        wordPlan.mastered.grade(key, q, S.responseMs);
      } else {
        const isNew = !srs()[key];
        review.words.setRecallResponseMs(S.responseMs);
        review.words.grade(key, q);
        if (S.kind !== "dailynew") review.words.recordResponseTime(key, S.responseMs);
        wordPlan.recordAnswer(S.kind, key);
        if (isNew) firstLearned(key);
        recallStats(q);
      }
      recordSkill(row, ok);
      if (!ok) addWrongNote(row);
      noteServed(row);
      plan.home.invalidate();
    } catch (e) {
      busy = false;
      toast(e?.name === "IROHAStorageError" || e?.message ? e.message : "기록을 저장하지 못했어요. 다시 눌러 주세요.", 3000);
      return;
    }
    S.done++;
    S.idx++;
    // A second tap before the next card is drawn must not grade the next card unseen.
    S.revealed = false;
    if (S.kind !== "dailynew" && Iroha.ui.active?.slot === "word") {
      const cap = plan.roadmap.capState("word");
      if (cap === "base" || cap === "cap" || cap === "over") {
        busy = false;
        return finish(cap === "base" ? "단어 카드 오늘 분량 끝!" : "단어 카드 더 하기까지 끝!");
      }
    }
    const token = S;
    setTimeout(() => {
      busy = false;
      if (S === token) render();
    }, 80);
  }

  // ------------------------------------------------------------------ end (§10)
  function finish(message) {
    if (!S) return;
    const { kind, done } = S;
    if (kind === "extra50" && !queueFor("extra50").keys.length) wordPlan.finishExtraRound(S.queue.map((r) => r._key));
    let title = "학습 완료";
    let sub = `이번에 ${done}장 했어요.`;
    if (kind === "dailynew") {
      // Today's count, as on home, not the whole new-word list.
      const left = plan.roadmap.newWordKeys().length;
      title = left ? "신규 단어 학습 종료" : "오늘 신규 단어 완료";
      sub = `이번에 ${done}개를 확인했어요.` + (left ? ` 오늘 ${left}개 남았어요.` : " 오늘 할 신규 단어를 모두 봤어요.");
    } else if (Iroha.ui.active?.slot === "word") {
      const p = plan.roadmap.progress("word");
      sub += ` ${p.more ? "더 하기" : "오늘"} ${p.done} / ${p.total}`;
    }
    if (message) sub = message + (done ? ` · 이번에 ${done}${kind === "dailynew" ? "개" : "장"} 했어요.` : "");
    S = null;
    window.app.state = Object.assign(window.app.state || {}, { sessionKind: null, queue: [], idx: 0 });
    // ④에서 시작했고 오늘 분량이 남았으면 홈에 가지 않고 다음 묶음을 바로 이어서 한다.
    plan.home.invalidate();
    const left = Iroha.ui.active?.slot === "word" && kind !== "dailynew" ? plan.roadmap.status("word").left || 0 : 0;
    // 오늘 분량이 남았는데 그만두면 "학습 완료"가 아니라 여기까지 한 것.
    if (left && !message) title = "여기까지 했어요";
    $("completeTitle").textContent = title;
    $("completeSub").textContent = sub;
    const next = $("completeNext"), homeBtn = $("completeHome");
    if (next) {
      next.hidden = !left;
      next.textContent = left ? `이어서 하기 · 남은 ${left}장` : "";
    }
    if (homeBtn) homeBtn.className = left ? "btn-secondary" : "btn-primary";
    show("screen-complete");
    plan.home.invalidate();
    window.dispatchEvent(new Event("iroha-home-updated"));
  }
  function leave() {
    if (S && S.done) return finish();
    S = null;
    Iroha.ui.home.go("screen-zen");
  }
  /** 완료 화면의 이어서 하기: 홈의 ④ 버튼을 누른 것과 같게 연다 (저장 확인도 같은 길로 간다). */
  function nextBatch() {
    Iroha.ui.home.go("screen-zen");
    document.querySelector('#rmRoot [data-slot="word"]')?.click();
  }
  function speak() {
    const row = current();
    if (!row) return;
    const text = Array.isArray(S.dir) && S.revealed ? S.dir[3] : row.h || row.q;
    window.app?.media?.speak?.(text);
  }

  function install() {
    document.addEventListener("click", (e) => {
      const t = e.target.closest("[data-study]");
      if (t) {
        const a = t.dataset.study;
        if (a === "reveal") reveal();
        else if (a === "grade") grade(Number(t.dataset.q));
        else if (a === "back") leave();
        else if (a === "next") nextBatch();
        else if (a === "speak") speak();
        return;
      }
      if (e.target.closest("[data-furi]")) {
        window.app?.toggleFurigana?.();
        if (S && current()) {
          if (S.revealed) {
            S.revealed = false;
            reveal();
          } else if (S.dir === "recognize" && S.kind !== "masteredcheck") $("qMainText").innerHTML = ruby(current().q, current().h);
        }
        return;
      }
      const sp = e.target.closest("[data-speak]");
      if (sp) window.app?.media?.speak?.(sp.dataset.speak);
    });
    document.addEventListener("keydown", (e) => {
      if (!S || !$("screen-study")?.classList.contains("active")) return;
      if (e.key === " " || e.key === "Enter") {
        if (!S.revealed) {
          e.preventDefault();
          reveal();
        }
      } else if (S.revealed && (e.key === "1" || e.key === "4")) grade(Number(e.key));
    });
  }

  Iroha.ui = Iroha.ui || {};
  Iroha.ui.study = Object.freeze({ start, reveal, grade, finish, install, current, session: () => S, queueFor, direction: (r) => direction(r) });
})();
