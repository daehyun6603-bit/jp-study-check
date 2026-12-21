/* Iroha.content: study content assembled from the content pack (window.IROHA_DATA).
   - core textbook tables (CoreDB with supplements, chapters, sentences, dialogue, grammar)
   - other tables (confusables, conjugation, particles, grammar patterns, feedback, key aliases)
   - word identity: contentId / studyId / SRS keys (old IROHA_IDENTITY, IROHA_LEXEMES)
   - word aliases: one canonical SRS key per word (old IROHA_WORD_ALIASES)
   - exam units built from Iroha.units, with their question and vocabulary arrays
   - the word pools used by review and plan code (old _rbCoreWordItems / _rbCombinedWords)
   IROHA_DATA.decode() hands out a chunk only once, so every chunk is decoded here once and
   cached; other modules read chunks through Iroha.content.chunk(id).
   The order of the assembly steps matters: ids are numbered in table order. */
(() => {
  "use strict";
  const chunkCache = new Map();
  /** Decoded content chunk (decoded once, then shared). Throws "Missing content: id" when absent. */
  function chunk(id) {
    if (!chunkCache.has(id)) chunkCache.set(id, window.IROHA_DATA.decode(id));
    return chunkCache.get(id);
  }

  const cleanText = (value, max = 500) =>
    typeof value !== "string"
      ? ""
      : value
          .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "")
          .replace(/[<>]/g, "")
          .trim()
          .slice(0, max);

  // ---------------------------------------------------------------- core tables
  const CoreDB = chunk("core-main");

  function syncChapters() {
    const chapters = new Set(
      (Array.isArray(CoreDB.chapters) ? CoreDB.chapters : []).map(Number).filter((n) => Number.isInteger(n) && n > 0),
    );
    for (const table of [CoreDB.master, CoreDB.grammar, CoreDB.dialogue])
      for (const row of Array.isArray(table) ? table : []) {
        const ch = Number(row && row.ch);
        if (Number.isInteger(ch) && ch > 0) chapters.add(ch);
      }
    CoreDB.chapters = [...chapters].sort((a, b) => a - b);
    return CoreDB.chapters;
  }

  CoreDB.master.push(...chunk("core-master-supplement-01"));
  CoreDB.grammar.push(...chunk("core-grammar-supplement-02"));
  CoreDB.dialogue.push(chunk("d003"));
  CoreDB.master.push(...chunk("core-master-supplement-03"));
  CoreDB.grammar.push(...chunk("core-grammar-supplement-04"));
  CoreDB.dialogue.push(chunk("d004"));
  CoreDB.sentences = [];

  /** Meanings corrected for words with two common senses (core words and exam vocabulary). */
  const MEANING_FIXES = Object.freeze({
    泊まる: "숙박하다 · 배가 정박하다",
    聞く: "듣다 · 묻다",
    教える: "가르치다 · 알려주다",
    飲む: "마시다 · 약을 먹다",
  });
  for (const row of CoreDB.master) {
    if (row.type === "word" && Object.hasOwn(MEANING_FIXES, row.k)) row.m = MEANING_FIXES[row.k];
    if (row.type === "word" && row.k === "いま" && row.h === "いま") row.libraryVariants = [{ k: "今", h: "いま", m: row.m }];
  }
  syncChapters();

  const ConfuseDB = chunk("d005");
  CoreDB.master.push(...chunk("d006"));
  CoreDB.grammar.push(...chunk("d007"));
  CoreDB.dialogue.push(...chunk("d008"));
  CoreDB.master.push(...chunk("d009"));
  CoreDB.grammar.push(...chunk("d010"));
  CoreDB.dialogue.push(...chunk("d011"));
  CoreDB.grammar.push(...chunk("core-grammar-supplement-05"));
  syncChapters();
  const Chapter28GrammarQuestions = chunk("d012");
  Chapter28GrammarQuestions.push(...chunk("d013"));
  const ConjugationDB = chunk("d014");
  // Extra verb forms added on top of the content (v46:15911-15923), all switched on.
  for (const form of [
    { id: "ba", label: "가정형 ～ば", desc: "~하면" },
    { id: "tara", label: "가정형 ～たら", desc: "~하면/~했을 때" },
    { id: "nakereba", label: "부정 가정 ～なければ", desc: "~하지 않으면" },
    { id: "must", label: "의무 ～なければなりません", desc: "~해야 합니다" },
    { id: "temoii", label: "허가 ～てもいい", desc: "~해도 됩니다" },
    { id: "tewaikenai", label: "금지 ～てはいけない", desc: "~하면 안 됩니다" },
    { id: "nakutemoii", label: "불필요 ～なくてもいい", desc: "~하지 않아도 됩니다" },
  ])
    if (!ConjugationDB.forms.some((f) => f.id === form.id)) ConjugationDB.forms.push({ defaultOn: true, ...form });
  const ParticleDB = chunk("d015");
  const GrammarPatternDB = chunk("d016");
  // Grammar concept split v5 (v46:15958-16035): one pattern = one concept group.
  // _irohaLegacyGroup keeps the old group, so grammar.js can copy old records to the new keys.
  (() => {
    const exact = (map, fallback) => (p) => map[p] || fallback;
    const SPLIT = {
      exp: exact({ ことがありますか: "exp-question", ことがありません: "exp-negative" }, "exp-positive"),
      time: exact({ 前に: "time-before" }, "time-after"),
      diff: exact({ にくい: "diff-hard" }, "diff-easy"),
      te: exact({ ています: "te-progress", てあります: "te-result", てください: "te-request" }, "te-permission"),
      uncertain: exact({ かどうか: "uncertain-whether" }, "uncertain-maybe"),
      habit: exact({ ようにしています: "habit-effort" }, "habit-rule"),
      condition: exact({ たら: "condition-tara" }, "condition-ba"),
      concession: exact({ なくても: "concession-nakutemo", ても: "concession-temo" }, "concession-demo"),
      giving: exact(
        { あげる: "giving-ageru", もらう: "giving-morau", くれる: "giving-kureru", てあげる: "giving-teageru", てもらう: "giving-temorau", てくれる: "giving-tekureru" },
        "giving",
      ),
      request: exact({ てもらえますか: "request-polite" }, "request-want"),
      contrast: exact({ ではなくて: "contrast-not", なのに: "contrast-noun-noni" }, "contrast-verb-noni"),
      inference: (p, desc) =>
        /^よう/.test(p) ? "inference-you" : /^らしい/.test(p) ? "inference-rashii" : p === "そうです" && /전해|전언/.test(desc) ? "inference-sou-hearsay" : "inference-sou-appearance",
    };
    for (const row of GrammarPatternDB?.patterns || []) {
      const legacy = String(row.group || "");
      const group = String(row.group || "grammar");
      const split = SPLIT[group];
      row._irohaLegacyGroup = legacy;
      row.group = split ? split(String(row.p || "").replace(/\s+/g, ""), String(row.desc || "")) : group;
    }
  })();

  // ---------------------------------------------------------------- sentences
  const normalizeExerciseText = (text) => String(text || "").replace(/\s+/g, "").trim();

  /** Example sentences of the master table, minus duplicates and lines of the same chapter's dialogue. */
  function exerciseSentenceRows(chapters = null) {
    const only = chapters ? new Set([...chapters].map(Number)) : null;
    const dialogueLines = new Map();
    for (const scene of CoreDB.dialogue) {
      const ch = Number(scene && scene.ch);
      if (!dialogueLines.has(ch)) dialogueLines.set(ch, new Set());
      for (const line of scene && Array.isArray(scene.lines) ? scene.lines : []) {
        const text = normalizeExerciseText(line && line.j);
        if (text) dialogueLines.get(ch).add(text);
      }
    }
    const seen = new Set();
    return CoreDB.master.filter((row) => {
      if (!row || row.type !== "sentence" || !row.ex_j) return false;
      const ch = Number(row.ch);
      if (only && !only.has(ch)) return false;
      const text = normalizeExerciseText(row.ex_j);
      if (!text || dialogueLines.get(ch)?.has(text)) return false;
      const id = `${ch}|${text}`;
      if (seen.has(id)) return false;
      seen.add(id);
      return true;
    });
  }

  /** Splits a sentence into puzzle blocks at particles and polite endings (old autoSplitJa). */
  function autoSplit(text) {
    let tail = "";
    const end = text.match(/[。、！？!?]+$/);
    if (end) {
      tail = end[0];
      text = text.slice(0, -tail.length);
    }
    const longParticles = ["には", "では", "から", "まで", "より", "ねん", "がつ"];
    const particles = ["は", "が", "を", "に", "で", "へ", "と", "も", "の", "や", "か"];
    let blocks = [];
    let current = "";
    let i = 0;
    while (i < text.length) {
      let found = null;
      for (const p of longParticles)
        if (text.substr(i, p.length) === p) {
          found = p;
          break;
        }
      if (!found)
        for (const p of particles)
          if (text[i] === p) {
            if (p === "で" && /^で(す|した|しょう|も)/.test(text.slice(i))) break;
            found = p;
            break;
          }
      if (found && current.length > 0) {
        blocks.push(current + found);
        current = "";
        i += found.length;
      } else {
        current += text[i];
        i++;
      }
    }
    if (current.length > 0) blocks.push(current);
    const endings = ["じゃありません", "じゃないです", "ではありません", "ですか", "でした", "でしょう", "です"];
    const split = [];
    for (const block of blocks) {
      let done = false;
      for (const ending of endings)
        if (block.length > ending.length && block.endsWith(ending)) {
          const stem = block.slice(0, -ending.length);
          if (stem.length > 0) {
            split.push(stem, ending);
            done = true;
            break;
          }
        }
      if (!done) split.push(block);
    }
    blocks = split;
    if (tail && blocks.length > 0) blocks[blocks.length - 1] += tail;
    return blocks.length > 0 ? blocks : [text + tail];
  }
  function puzzleBlocks(sentence) {
    const text = String(sentence).trim();
    const words = text.split(/\s+/).filter((w) => w.length > 0);
    return words.length >= 2 ? words : autoSplit(text);
  }
  for (const row of exerciseSentenceRows())
    CoreDB.sentences.push({ ch: row.ch, j: row.ex_j, h: row.ex_h, m: row.ex_m, key: row.k, blocks: puzzleBlocks(row.ex_j) });
  CoreDB.master.push(...chunk("core-master-supplement-06"));

  /** words that were only on bundle cards ("これ・それ・あれ・どれ") get a card of their own.
      Appended last so the ids of every existing card stay as they were. */
  const SPLIT_WORDS = [
    [2, "これ", "これ", "이것 (사물)"], [2, "それ", "それ", "그것 (사물)"], [2, "あれ", "あれ", "저것 (사물)"], [2, "どれ", "どれ", "어느 것 (사물)"],
    [2, "この", "この", "이 (명사 앞)"], [2, "その", "その", "그 (명사 앞)"], [2, "あの", "あの", "저 (명사 앞)"], [2, "どの", "どの", "어느 (명사 앞)"],
    [2, "ここ", "ここ", "여기 (장소)"], [2, "そこ", "そこ", "거기 (장소)"], [2, "あそこ", "あそこ", "저기 (장소)"], [2, "どこ", "どこ", "어디 (장소)"],
    [2, "こちら", "こちら", "이쪽 (방향·정중)"], [2, "そちら", "そちら", "그쪽 (방향·정중)"], [2, "あちら", "あちら", "저쪽 (방향·정중)"], [2, "どちら", "どちら", "어느 쪽 (방향·정중)"],
    [4, "どんな", "どんな", "어떤"], [4, "こんな", "こんな", "이런"], [4, "そんな", "そんな", "그런"],
    [4, "春", "はる", "봄"], [4, "夏", "なつ", "여름"],
    [5, "月曜日", "げつようび", "월요일"], [5, "おととい", "おととい", "그저께"],
    [5, "先週", "せんしゅう", "지난주"], [5, "来週", "らいしゅう", "다음 주"],
    [5, "今月", "こんげつ", "이번 달"], [5, "来月", "らいげつ", "다음 달"], [5, "今年", "ことし", "올해"],
    [5, "三百", "さんびゃく", "300 (발음 주의)"], [5, "六百", "ろっぴゃく", "600 (발음 주의)"], [5, "八百", "はっぴゃく", "800 (발음 주의)"],
    [6, "円", "えん", "엔 (일본 화폐 단위)"], [6, "ウォン", "ウォン", "원 (한국 화폐 단위)"],
    [6, "一つ", "ひとつ", "한 개"], [6, "三つ", "みっつ", "세 개"], [6, "四つ", "よっつ", "네 개"], [6, "五つ", "いつつ", "다섯 개"],
    [6, "六つ", "むっつ", "여섯 개"], [6, "七つ", "ななつ", "일곱 개"], [6, "八つ", "やっつ", "여덟 개"], [6, "九つ", "ここのつ", "아홉 개"], [6, "十", "とお", "열 개"],
    [6, "4月", "しがつ", "4월 (발음 주의)"], [6, "7月", "しちがつ", "7월 (발음 주의)"], [6, "9月", "くがつ", "9월 (발음 주의)"],
    [6, "一日", "ついたち", "1일 (날짜)"], [6, "二十日", "はつか", "20일 (날짜)"], [6, "十四日", "じゅうよっか", "14일 (날짜)"], [6, "二十四日", "にじゅうよっか", "24일 (날짜)"],
    [7, "後ろ", "うしろ", "뒤"], [7, "右", "みぎ", "오른쪽"], [7, "左", "ひだり", "왼쪽"], [7, "外", "そと", "밖"], [7, "間", "あいだ", "사이"],
  ];
  CoreDB.master.push(...SPLIT_WORDS.map(([ch, k, h, m]) => ({ type: "word", ch, k, h, m, splitFromBundle: true })));
  syncChapters();

  // ---------------------------------------------------------------- lexemes (word forms)
  /** Maps inflected or variant spellings to one dictionary form (old IROHA_LEXEMES). */
  const lexemes = (() => {
    const kana = (value) =>
      String(value || "")
        .normalize("NFKC")
        .replace(/\s+/g, "")
        .replace(/[ァ-ヶ]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 96));
    const forms = new Map();
    const naAdjectives = [
      ["静か", "しずか"], ["きれい", "きれい"], ["便利", "べんり"], ["上手", "じょうず"], ["下手", "へた"],
      ["有名", "ゆうめい"], ["簡単", "かんたん"], ["親切", "しんせつ"], ["にぎやか", "にぎやか"], ["好き", "すき"],
      ["嫌い", "きらい"], ["真面目", "まじめ"], ["不便", "ふべん"], ["大変", "たいへん"], ["丈夫", "じょうぶ"],
      ["必要", "ひつよう"], ["暇", "ひま"], ["変", "へん"], ["大事", "だいじ"], ["いや", "いや"], ["素直", "すなお"],
      ["新鮮", "しんせん"], ["豊か", "ゆたか"], ["盛ん", "さかん"], ["柔らか", "やわらか"], ["のどか", "のどか"],
      ["楽", "らく"], ["苦手", "にがて"],
    ];
    const endings = [
      "", "だ", "な", "に", "で", "です", "だった", "でした", "なら", "ならば", "ではない", "じゃない",
      "ではありません", "ではなかった", "ではありませんでした", "なので",
    ];
    function add(surface, reading, base, baseReading, form) {
      const own = kana(base) + "|" + kana(baseReading);
      if (!forms.has(own)) forms.set(own, { base, reading: baseReading, form: "" });
      forms.set(kana(surface) + "|" + kana(reading), { base, reading: baseReading, form });
    }
    const formLabel = (ending) =>
      ending === "な" ? "명사 수식 ～な"
      : ending === "に" ? "동작 수식 ～に"
      : ending === "で" ? "상태 연결 ～で"
      : ending.startsWith("なら") ? "가정형 ～なら"
      : ending ? "な형용사 활용"
      : "な형용사 어간";
    for (const [stem, reading] of naAdjectives) {
      const base = stem === "真面目" ? "まじめだ" : stem + "だ";
      for (const ending of endings) add(stem + ending, reading + ending, base, reading + "だ", formLabel(ending));
    }
    for (const [surface, reading, base, baseReading] of [
      ["綺麗", "きれい", "きれいだ", "きれいだ"],
      ["賑やか", "にぎやか", "にぎやかだ", "にぎやかだ"],
      ["嫌", "いや", "いやだ", "いやだ"],
      ["まじめ", "まじめ", "まじめだ", "まじめだ"],
    ])
      for (const ending of endings) add(surface + ending, reading + ending, base, baseReading, "표기·활용 차이");
    for (const ending of ["", "だ", "なら", "ならば"])
      add("同じ" + ending, "おなじ" + ending, "同じ", "おなじ", ending.startsWith("なら") ? "가정형 ～なら" : "同じ의 활용");
    add("親しく", "したしく", "親しい", "したしい", "い형용사 변화형 ～くなる");
    for (const [surface, reading, base] of [
      ["眼鏡", "めがね", "めがね"],
      ["メガネ", "めがね", "めがね"],
      ["友だち", "ともだち", "友達"],
      ["子ども", "こども", "子供"],
      ["ごはん", "ごはん", "ご飯"],
    ])
      add(surface, reading, base, reading, "같은 단어의 표기 차이");

    function resolve(surface, reading) {
      return (
        forms.get(kana(surface) + "|" + kana(reading)) || { base: String(surface || ""), reading: String(reading || ""), form: "" }
      );
    }
    /** "base|reading" for a known form, "" otherwise. */
    function signature(row) {
      const text = row.q || row.k || row.jp || "";
      const reading = row.h || row.reading || "";
      if (!forms.has(kana(text) + "|" + kana(reading))) return "";
      const item = resolve(text, reading);
      return kana(item.base) + "|" + kana(item.reading);
    }
    /** Merges records of one word kept under several keys (kind: related | skills | srs | srs-progress). */
    function merge(records, kind = "related") {
      const rows = records.filter((value) => value !== undefined && value !== null);
      if (!rows.length) return undefined;
      const time = (row) =>
        Math.max(
          ...["lastReviewAt", "lastPracticeAt", "lastAt", "at", "last", "vocabLastAt", "readingAt", "updatedAt"].map(
            (field) => Number(row?.[field]) || 0,
          ),
          Date.parse(row?.lastStudied || "") || 0,
        );
      const ordered = rows.slice().sort((a, b) => time(b) - time(a) || (Number(b?.lapses) || 0) - (Number(a?.lapses) || 0));
      if (!ordered[0] || typeof ordered[0] !== "object" || Array.isArray(ordered[0])) return structuredClone(ordered[0]);
      if (kind === "skills") {
        const result = {};
        for (const row of rows)
          for (const [field, value] of Object.entries(row))
            result[field] = result[field] === undefined ? structuredClone(value) : merge([result[field], value]);
        return result;
      }
      if (kind === "srs-progress") {
        const progressed = rows
          .slice()
          .sort(
            (a, b) =>
              (Number(b.interval) || 0) - (Number(a.interval) || 0) ||
              (Number(b.reps) || 0) - (Number(a.reps) || 0) ||
              time(b) - time(a),
          );
        const latest = rows.slice().sort((a, b) => (Number(b.lastReviewAt) || time(b)) - (Number(a.lastReviewAt) || time(a)))[0];
        const result = { ...(Number(latest?.lastQuality) > 0 && Number(latest.lastQuality) < 3 ? latest : progressed[0]) };
        result.lapses = Math.max(...rows.map((row) => Number(row.lapses) || 0));
        result.lastPracticeAt = Math.max(...rows.map((row) => Number(row.lastPracticeAt) || 0));
        const first = rows.map((row) => Number(row.firstLearnedAt)).filter((v) => Number.isFinite(v) && v > 0);
        if (first.length) result.firstLearnedAt = Math.min(...first);
        return result;
      }
      const result = { ...ordered[0] };
      if (kind === "srs") {
        for (const field of ["nextReviewDate", "interval", "firstLearnedAt"]) {
          const values = rows.map((row) => Number(row[field])).filter((v) => Number.isFinite(v) && v > 0);
          if (values.length) result[field] = Math.min(...values);
        }
        result.lapses = Math.max(...rows.map((row) => Number(row.lapses) || 0));
      }
      return result;
    }
    return Object.freeze({
      kana,
      resolve,
      signature,
      merge,
      sameReading: (a, ar, b, br) => kana(resolve(a, ar).reading) === kana(resolve(b, br).reading),
    });
  })();

  // ---------------------------------------------------------------- identity
  /** Words whose two textbook senses need separate study ids ("chapter|word" -> sense). */
  const WORD_SENSE_OVERRIDES = Object.freeze({
    "19|あげる": "raise-hand",
    "23|あげる": "give",
    "23|かかる": "cost-time",
    "24|かかる": "lock-catch",
  });

  /** contentId / studyId assignment and SRS keys (old IROHA_IDENTITY). */
  const identity = (() => {
    const norm = (text) =>
      String(text || "")
        .replace(/<[^>]*>/g, "")
        .replace(/[\s。、！？!?「」『』（）()［］\[\]【】…：:・･，,]/g, "")
        .trim();
    const pad = (n, width = 3) => String(Math.max(0, Number(n) || 0)).padStart(width, "0");
    const hash = (text) => {
      let h = 2166136261;
      const s = String(text || "");
      for (let i = 0; i < s.length; i++) {
        h ^= s.charCodeAt(i);
        h = Math.imul(h, 16777619) >>> 0;
      }
      return h.toString(16).padStart(8, "0");
    };
    const byChapterText = new Map(); // "ch|norm(text)" -> rows
    const byText = new Map(); // norm(text) -> rows
    const wordsByChapter = new Map(); // "ch|norm(k)" -> word rows
    const wordsByText = new Map(); // norm(k) -> word rows
    const scenesByText = new Map(); // norm(full dialogue text) -> scene
    const registered = [];
    const push = (map, key, row) => {
      if (!key) return;
      if (!map.has(key)) map.set(key, []);
      map.get(key).push(row);
    };
    function register(row, texts = []) {
      if (!row || !row.contentId) return;
      registered.push(row);
      for (const text of texts) {
        const n = norm(text);
        if (!n) continue;
        push(byChapterText, `${Number(row.ch) || 0}|${n}`, row);
        push(byText, n, row);
      }
    }

    const grammarCount = new Map();
    for (const row of CoreDB.grammar || []) {
      const ch = Number(row && row.ch) || 0;
      const n = (grammarCount.get(ch) || 0) + 1;
      grammarCount.set(ch, n);
      row.contentId = row.contentId || `c${pad(ch, 2)}-g${pad(n)}`;
      row.studyId = row.studyId || `st-${row.contentId}`;
      register(row, [row.title]);
    }
    const masterCount = new Map();
    for (const row of CoreDB.master || []) {
      const ch = Number(row && row.ch) || 0;
      const kind = row && row.type === "word" ? "w" : row && row.type === "sentence" ? "e" : "m";
      const n = (masterCount.get(`${ch}|${kind}`) || 0) + 1;
      masterCount.set(`${ch}|${kind}`, n);
      row.contentId = row.contentId || `c${pad(ch, 2)}-${kind}${pad(n)}`;
    }
    const sceneCount = new Map();
    for (const scene of CoreDB.dialogue || []) {
      const ch = Number(scene && scene.ch) || 0;
      const n = (sceneCount.get(ch) || 0) + 1;
      sceneCount.set(ch, n);
      scene.sceneId = scene.sceneId || `c${pad(ch, 2)}-d${pad(n, 2)}`;
      (scene.lines || []).forEach((line, i) => {
        line.contentId = line.contentId || `${scene.sceneId}-l${pad(i + 1, 2)}`;
      });
    }
    // The same word / sentence / line shares one studyId: the first contentId that used it.
    const studyIds = new Map();
    const assignStudyId = (row, identityKey) => {
      if (!studyIds.has(identityKey)) studyIds.set(identityKey, `st-${row.contentId}`);
      row.studyId = row.studyId || studyIds.get(identityKey);
    };
    for (const row of CoreDB.master || []) {
      if (!row) continue;
      if (row.type === "word") {
        const k = norm(row.k);
        const sense = WORD_SENSE_OVERRIDES[`${Number(row.ch) || 0}|${k}`] || "";
        assignStudyId(row, sense ? `word|${k}|${sense}` : `word|${k}`);
        push(wordsByChapter, `${Number(row.ch) || 0}|${k}`, row);
        push(wordsByText, k, row);
        register(row, [row.k, row.h, row.m]);
      } else if (row.type === "sentence") {
        assignStudyId(row, `sentence|${norm(row.ex_j || row.k || "")}`);
        register(row, [row.ex_j, row.k, row.h]);
      } else {
        row.studyId = row.studyId || `st-${row.contentId}`;
        register(row, [row.k, row.h, row.m]);
      }
    }
    for (const scene of CoreDB.dialogue || []) {
      for (const text of [
        (scene.lines || []).map((l) => `${l.speaker ? l.speaker + "：" : ""}${String(l.j || "").trim()}`).join("\n"),
        (scene.lines || []).map((l) => String(l.j || "").trim()).join("\n"),
      ]) {
        const n = norm(text);
        if (n) scenesByText.set(n, scene);
      }
      for (const line of scene.lines || []) {
        assignStudyId(line, `dialogue|${norm(line.j)}`);
        line.ch = Number(line.ch) || Number(scene.ch) || 0;
        register(line, [line.j, line.h, line.m]);
      }
    }
    for (const sentence of CoreDB.sentences || []) {
      const match = (byChapterText.get(`${Number(sentence.ch) || 0}|${norm(sentence.j)}`) || [])[0];
      if (match) {
        sentence.contentId = match.contentId;
        sentence.studyId = match.studyId;
      }
    }

    const pickChapter = (rows, ch = 0) =>
      Array.isArray(rows) && rows.length ? rows.find((r) => Number(r.ch) === Number(ch)) || rows[0] : null;
    /** Core word row for a written form, preferring the given chapter. */
    function findWord(text, ch = 0) {
      const n = norm(text);
      return pickChapter(wordsByChapter.get(`${Number(ch) || 0}|${n}`), ch) || pickChapter(wordsByText.get(n), ch);
    }
    function dynamicSource(row) {
      const ch = Number(row && (row.ch || (row.raw && row.raw.ch))) || 0;
      const text = String((row && (row.full || row.j || row.q || row.target || row.a)) || "unknown");
      const contentId = `dyn-c${pad(ch, 2)}-${hash(`${(row && (row._qmode || row.type)) || "x"}|${norm(text)}`)}`;
      const source = { contentId, studyId: `st-${contentId}`, ch, _dynamic: true };
      return source;
    }
    /** {contentId, studyId, ch, sceneId?} of a study item or question. */
    function sourceFor(item) {
      if (!item || typeof item !== "object") return dynamicSource(item);
      const raw = item.raw && typeof item.raw === "object" ? item.raw : item;
      if (item.contentId || raw.contentId)
        return {
          contentId: item.contentId || raw.contentId,
          studyId: item.studyId || raw.studyId || `st-${item.contentId || raw.contentId}`,
          ch: Number(item.ch || raw.ch) || 0,
          sceneId: item.sceneId || raw.sceneId || "",
        };
      const ch = Number(item.ch || raw.ch) || 0;
      const mode = String(item._qmode || item.type || "");
      if (item.type === "word" || item.type === "conj" || mode === "conj") {
        const word = findWord(item.q || item.k || raw.k, ch);
        if (word) return word;
      }
      if (mode === "examvocab" || item.type === "examvocab") {
        const word = findWord(item.target || item.q, ch);
        if (word && item.vocabType === "reading") return word;
      }
      const scene = scenesByText.get(norm(item.full || item.q));
      if (scene) return { contentId: scene.sceneId, studyId: `st-${scene.sceneId}`, sceneId: scene.sceneId, ch: Number(scene.ch) || ch };
      for (const text of [item.full, item.j, item.q, raw.ex_j, raw.j, raw.k]) {
        const n = norm(text);
        if (!n) continue;
        const sameChapter = pickChapter(byChapterText.get(`${ch}|${n}`), ch);
        if (sameChapter) return sameChapter;
        const any = pickChapter(byText.get(n), ch);
        if (any) return any;
      }
      return dynamicSource(item);
    }
    function grammarPatternId(item) {
      const target = norm(item && (item.targetText || item.a));
      const patterns = GrammarPatternDB && Array.isArray(GrammarPatternDB.patterns) ? GrammarPatternDB.patterns : [];
      const index = patterns.findIndex((p) => norm(p && p.p) === target);
      return index >= 0 ? `gp${pad(index + 1)}` : `gp-${hash(target || (item && item.desc) || "")}`;
    }
    function particleId(particle) {
      const p = String(particle || "").replace(/\s+/g, "");
      const index = ParticleDB && Array.isArray(ParticleDB.list) ? ParticleDB.list.indexOf(p) : -1;
      return index >= 0 ? `pt${pad(index + 1, 2)}` : `pt-${hash(p)}`;
    }
    const modeOf = (item, mode = "") => String(mode || (item && item._qmode) || (item && item.type) || "srs").toLowerCase();
    /** Stable question id "qid:…" (used for non-word SRS keys). */
    function questionId(item, mode = "") {
      if (item && item.questionId) return String(item.questionId);
      const m = modeOf(item, mode);
      const src = sourceFor(item);
      if (m === "srs" || ["word", "sentence", "dialogue"].includes(m))
        return `qid:${src.studyId}:${item && item.type === "word" ? "meaning" : "recall"}`;
      if (m === "conj" || (item && item.type === "conj")) return `qid:${src.studyId}:conj:${cleanText(item.formId, 50) || "base"}`;
      if (m === "listen" || m === "listen-exam") return `qid:${src.studyId}:listen`;
      if (m === "grammar") return `qid:${src.contentId}:grammar:${grammarPatternId(item)}`;
      if (m === "particle") {
        const q = String((item && item.q) || "");
        const at = q.search(/（\s*　?\s*）|〔\s*___\s*〕/);
        const index = at >= 0 ? norm(q.slice(0, at)).length : Number(item && item.targetIndex) || 0;
        return `qid:${src.contentId}:particle:${pad(index, 3)}:${particleId(item && item.a)}`;
      }
      if (m === "cloze") return `qid:${src.contentId}:cloze:${pad(Number(item && item.targetIndex) || 0, 3)}`;
      if (m === "confuse") return `qid:${src.contentId}:confuse:${hash((item && (item.pair || item.a)) || "")}`;
      if (m === "examvocab") {
        const word = findWord(item && (item.target || item.q), Number(item && item.ch) || 0);
        return `qid:${item && item.vocabType === "reading" && word ? word.studyId : src.contentId}:examvocab:${cleanText(item && item.vocabType, 30) || "meaning"}:${pad(Number(item && item.targetIndex) || 0, 3)}`;
      }
      if (m === "advanced")
        return `qid:${src.contentId}:advanced:${cleanText(item && item.advType, 30) || "meaning"}:${pad(Number(item && item.targetIndex) || 0, 3)}`;
      return `qid:${src.contentId}:${m || "practice"}:${hash((item && (item.formId || item.target || item.a || item.q)) || "")}`;
    }
    /** Skill key "sk:…" (canonicalized through the word aliases). */
    function skillId(item, skill = "") {
      const src = sourceFor(item);
      const m = modeOf(item);
      const s = String(skill || "").toLowerCase() || (m === "advanced" ? "reading" : m);
      let id;
      if (s === "listen") id = `sk:${src.studyId}:listen`;
      else if (s === "conj") id = `sk:${src.studyId}:conj:${cleanText(item && item.formId, 50) || "base"}`;
      else if (s === "particle") id = `sk:particle:${particleId(item && item.a)}`;
      else if (s === "grammar" && m === "grammar") id = `sk:grammar:${grammarPatternId(item)}`;
      else if (s === "grammar" && m === "confuse") id = `sk:confuse:${hash((item && (item.pair || item.a)) || "")}`;
      else if (s === "grammar" && m === "cloze") {
        const word = findWord(item && item.a, Number(item && item.ch) || 0);
        id = word ? `sk:${word.studyId}:meaning` : `sk:cloze:${hash((item && item.a) || "")}`;
      } else if (s === "meaning" && m === "examvocab") {
        const word = findWord(item && (item.target || item.q), Number(item && item.ch) || 0);
        id = `sk:${word ? word.studyId : src.studyId}:${item && item.vocabType === "reading" ? "reading" : "meaning"}`;
      } else if (["reading", "recall", "quick", "meaning"].includes(s)) id = `sk:${src.studyId}:${s}`;
      else id = `sk:${src.studyId}:${s || "mixed"}`;
      return aliasReady ? canonical(id) : id;
    }
    function skillIdsForItem(item) {
      const m = modeOf(item);
      const skills = new Set();
      if (item && item.type === "word") ["meaning", "quick", "listen"].forEach((s) => skills.add(s));
      if (item && (item.type === "sentence" || item.type === "dialogue")) ["recall", "listen"].forEach((s) => skills.add(s));
      if (m === "grammar" || m === "cloze" || m === "confuse") skills.add("grammar");
      if (m === "particle") skills.add("particle");
      if (m === "conj") skills.add("conj");
      if (m === "advanced") skills.add("reading");
      if (m === "examvocab") skills.add("meaning");
      return [...skills].map((s) => skillId(item, s));
    }
    /** Raw SRS key before alias canonicalization (old IROHA_IDENTITY.srsKey / getSRSKey). */
    function srsKey(item, mode = "") {
      if (!item || typeof item !== "object") return "";
      const m = modeOf(item, mode);
      const src = sourceFor(item);
      if (m === "conj" || item.type === "conj") return `sid:${src.studyId}:conj:${cleanText(item.formId, 50) || "base"}`;
      if (m === "srs" || ["word", "sentence", "dialogue"].includes(item.type))
        return `sid:${src.studyId}:${item.type === "word" ? "meaning" : "recall"}`;
      return questionId(item, m);
    }
    function baseKey(item) {
      if (!item) return "";
      const src = sourceFor(item);
      const key = src && src.studyId ? `bid:${src.studyId}` : questionId(item);
      return aliasReady ? canonical(key) : key;
    }
    /** Every core study item: words, exercise sentences, dialogue lines (in that order). */
    function allCoreItems() {
      const rows = [];
      for (const w of CoreDB.master || [])
        if (w.type === "word")
          rows.push({ type: "word", ch: w.ch, q: w.k, h: w.h, a: w.m, raw: w, contentId: w.contentId, studyId: w.studyId });
      for (const s of exerciseSentenceRows(CoreDB.chapters))
        rows.push({ type: "sentence", ch: s.ch, q: s.ex_j, h: s.ex_h, a: s.ex_m, raw: s, contentId: s.contentId, studyId: s.studyId });
      for (const scene of CoreDB.dialogue || [])
        for (const line of scene.lines || [])
          rows.push({ type: "dialogue", ch: scene.ch, q: line.j, h: line.h, a: line.m, raw: line, contentId: line.contentId, studyId: line.studyId });
      return rows;
    }
    function audit() {
      const ids = registered.map((r) => r.contentId).filter(Boolean);
      const items = allCoreItems();
      return {
        version: 1,
        contentCount: ids.length,
        uniqueContentCount: new Set(ids).size,
        studyItemCount: items.length,
        uniqueStudyCount: new Set(items.map((r) => sourceFor(r).studyId)).size,
        duplicateContentIds: [...new Set(ids.filter((id, i) => ids.indexOf(id) !== i))],
        unresolved: items.filter((r) => sourceFor(r)._dynamic).length,
      };
    }
    return Object.freeze({
      norm,
      hash,
      sourceFor,
      questionId,
      skillId,
      skillIdsForItem,
      srsKey,
      baseKey,
      allCoreItems,
      findWord,
      audit,
    });
  })();

  // ---------------------------------------------------------------- exam units
  const FEEDBACK = chunk("d042");
  /** Live exam units: registry fields plus the decoded `questions` and `vocab` arrays.
      The arrays are shared objects: patches applied at load (recorded audio) are seen by everyone. */
  const units = window.Iroha.units.map((entry) => {
    const unit = { ...entry, questions: chunk(entry.questionsChunk), vocab: chunk(entry.vocabChunk) };
    for (const row of unit.vocab) if (Object.hasOwn(MEANING_FIXES, row.jp)) row.meaning = MEANING_FIXES[row.jp];
    window.IROHA_BACKUP_JSON_KEYS?.add(unit.dataKey);
    return unit;
  });
  const unitByKey = new Map(units.map((u) => [u.key, u]));
  const sectionOf = (unit) => unit.sectionKey || "listening";

  /** Exam vocabulary as word study rows (old exam.allWordItems with filled ids, before alias rewrite). */
  function rawExamWordItems() {
    const rows = [];
    for (const unit of units)
      unit.vocab.forEach((v, index) => {
        const base = lexemes.resolve(v.jp, v.reading);
        const chapter = Number(v.studyId?.match(/^st-c(\d+)-/)?.[1]) || 0;
        const word = identity.findWord(base.base, chapter);
        const source = word && lexemes.sameReading(word.k, word.h, v.jp, v.reading) ? word : v.studyId ? v : null;
        const row = source
          ? { type: "word", ch: Number(source.ch) || 0, q: v.jp, h: v.reading, a: v.meaning, m: v.meaning, raw: source,
              contentId: source.contentId, studyId: source.studyId, _examVocab: v, _examUnit: unit.key, _examIndex: index }
          : { type: "word", ch: 0, q: v.jp, h: v.reading, a: v.meaning, m: v.meaning, _examVocab: v, _examUnit: unit.key, _examIndex: index };
        // Words with no core match and no own id get a unit-local id.
        const filled = { ...row, _qmode: "srs" };
        if (!filled.studyId) {
          const n = String(index + 1).padStart(3, "0");
          const unitId = String(filled._examUnit || "people").replace(/[^a-z0-9_-]/gi, "") || "people";
          filled.contentId = `exam-${unitId}-vocab-${n}`;
          filled.studyId = `st-exam-${unitId}-vocab-${n}`;
        }
        rows.push(filled);
      });
    return rows;
  }

  // ---------------------------------------------------------------- word aliases
  /** Vetted pairs of study ids that are one word ("from" -> "to"). */
  const ALIAS_PAIRS = [
    ["st-exam-office-vocab-025", "st-c07-w019"], ["st-exam-office-vocab-012", "st-c08-w025"],
    ["st-exam-office-vocab-022", "st-c11-w019"], ["st-exam-office-vocab-010", "st-c14-w031"],
    ["st-exam-station-vocab-030", "st-c14-w033"], ["st-exam-station-vocab-029", "st-c14-w040"],
    ["st-c14-w010", "st-c02-w015"], ["st-exam-reading-practice1-vocab-014", "st-c03-w016"],
    ["st-exam-photo-practice025-vocab-061", "st-c14-w019"], ["st-exam-photo-practice023-vocab-029", "st-exam-landscape-vocab-009"],
    ["st-exam-listening-question029-vocab-012", "st-c03-w020"], ["st-exam-station-vocab-025", "st-c09-w007"],
    ["st-exam-traffic-vocab-007", "st-c09-w007"], ["st-exam-listening-question030-vocab-032", "st-c09-w019"],
    ["st-exam-reading-practice2-vocab-035", "st-c15-w003"], ["st-exam-listening-question029-vocab-010", "st-c24-w027"],
    ["st-exam-photo-practice025-vocab-087", "st-c25-w023"], ["st-exam-listening-question031-vocab-017", "st-c26-w015"],
    ["st-exam-outdoor-vocab-014", "st-grammar-prerequisite-wet"], ["st-exam-listening-question028-vocab-010", "st-exam-animals-vocab-006"],
    ["st-exam-photo-practice025-vocab-145", "st-exam-house-vocab-031"], ["st-exam-station-vocab-004", "st-exam-office-vocab-027"],
    ["st-exam-station-vocab-013", "st-exam-ads-vocab-001"], ["st-exam-traffic-vocab-001", "st-exam-station-vocab-011"],
    ["st-exam-photo-practice025-vocab-007", "st-exam-listening-question028-vocab-009"], ["st-exam-photo-practice023-vocab-023", "st-c07-w006"],
    ["st-exam-photo-practice025-vocab-055", "st-c24-w003"], ["st-exam-house-vocab-006", "st-c12-w001"],
    ["st-exam-photo-practice025-vocab-027", "st-c04-w011"], ["st-exam-listening-question030-vocab-031", "st-c05-w013"],
    ["st-c27-w004", "st-c08-w027"], ["st-exam-people-vocab-017", "st-c11-w012"], ["st-c25-w010", "st-c14-w001"],
    ["st-exam-20261106-soon", "st-c14-w041"], ["st-c27-w028", "st-c16-w018"],
    ["st-exam-listening-question030-vocab-045", "st-c16-w020"], ["st-exam-photo3-vocab-009", "st-exam-animals-vocab-020"],
    ["st-exam-photo-practice023-vocab-040", "st-exam-shop-vocab-005"], ["st-exam-photo2-vocab-044", "st-exam-photo-practice023-vocab-006"],
    ["st-exam-photo-practice025-vocab-066", "st-exam-photo-practice023-vocab-039"], ["st-exam-office-vocab-033", "st-c24-w005"],
    ["st-exam-20261116-verb-vocab-009", "st-c11-w006"], ["st-exam-photo-practice025-vocab-085", "st-exam-20261123-vocab-007"],
    ["st-exam-20261116-verb-vocab-004", "st-exam-landscape-vocab-012"], ["st-exam-20261116-verb-vocab-020", "st-c13-w021"],
    ["st-exam-20261123-vocab-017", "st-exam-reading-na-adj-vocab-020"], ["st-exam-listening-question028-vocab-002", "st-c11-w005"],
    ["st-exam-listening-question028-vocab-004", "st-exam-shop-vocab-004"], ["st-exam-listening-question028-vocab-006", "st-exam-ads-vocab-011"],
    ["st-exam-listening-question028-vocab-013", "st-c01-w001"], ["st-exam-listening-question028-vocab-021", "st-c08-w031"],
    ["st-exam-listening-question028-vocab-031", "st-c02-w007"], ["st-exam-listening-question028-vocab-035", "st-exam-shop-vocab-006"],
    ["st-exam-listening-question029-vocab-011", "st-c04-w024"], ["st-exam-reading-na-connect230-vocab-001", "st-c04-w001"],
    ["st-exam-reading-na-past229-vocab-002", "st-c04-w008"], ["st-exam-reading-na-past229-vocab-003", "st-c04-w003"],
    ["st-exam-reading-na-past229-vocab-014", "st-c04-w014"], ["st-exam-reading-na-past229-vocab-015", "st-c04-w025"],
    ["st-exam-reading-na-past229-vocab-016", "st-c03-w027"], ["st-exam-20261123-vocab-001", "st-exam-20261118-vocab-010"],
    ["st-exam-20261120-vocab-014", "st-c05-w001"], ["st-exam-20261123-vocab-009", "st-exam-ads-vocab-017"],
  ];
  /** Alias targets whose merged record keeps the most progressed schedule ("srs-progress" merge). */
  const PROGRESS_TARGETS = new Set(
    [
      "st-c03-w020", "st-c09-w007", "st-c09-w019", "st-c15-w003", "st-c24-w027", "st-c25-w023", "st-c26-w015",
      "st-grammar-prerequisite-wet", "st-exam-animals-vocab-006", "st-exam-house-vocab-031", "st-exam-office-vocab-027",
      "st-exam-ads-vocab-001", "st-exam-station-vocab-011", "st-exam-listening-question028-vocab-009", "st-c07-w006",
      "st-c24-w003", "st-c12-w001", "st-c04-w011", "st-c05-w013", "st-c08-w027", "st-c11-w012", "st-c14-w001",
      "st-c14-w041", "st-c16-w018", "st-c16-w020", "st-exam-animals-vocab-020", "st-exam-shop-vocab-005",
      "st-exam-photo-practice023-vocab-006", "st-exam-photo-practice023-vocab-039", "st-c24-w005", "st-c05-w001",
      "st-exam-ads-vocab-017",
    ].map((id) => `sid:${id}:meaning`),
  );
  /** Applied last, over whatever the grouping chose (vetted exact word+reading pairs). */
  const VETTED_LAST = [
    ["st-exam-20261116-verb-vocab-009", "st-c11-w006"], ["st-exam-photo-practice025-vocab-085", "st-exam-20261123-vocab-007"],
    ["st-exam-20261116-verb-vocab-004", "st-exam-landscape-vocab-012"], ["st-exam-20261116-verb-vocab-020", "st-c13-w021"],
    ["st-exam-20261123-vocab-017", "st-exam-reading-na-adj-vocab-020"], ["st-exam-listening-question028-vocab-002", "st-c11-w005"],
    ["st-exam-listening-question028-vocab-004", "st-exam-shop-vocab-004"], ["st-exam-listening-question028-vocab-006", "st-exam-ads-vocab-011"],
    ["st-exam-listening-question028-vocab-013", "st-c01-w001"], ["st-exam-listening-question028-vocab-021", "st-c08-w031"],
    ["st-exam-listening-question028-vocab-031", "st-c02-w007"], ["st-exam-listening-question028-vocab-035", "st-exam-shop-vocab-006"],
    ["st-exam-listening-question029-vocab-011", "st-c04-w024"], ["st-exam-reading-na-connect230-vocab-001", "st-c04-w001"],
    ["st-exam-reading-na-past229-vocab-002", "st-c04-w008"], ["st-exam-reading-na-past229-vocab-003", "st-c04-w003"],
    ["st-exam-reading-na-past229-vocab-014", "st-c04-w014"], ["st-exam-reading-na-past229-vocab-015", "st-c04-w025"],
    ["st-exam-reading-na-past229-vocab-016", "st-c03-w027"], ["st-exam-20261123-vocab-001", "st-exam-20261118-vocab-010"],
    ["st-exam-20261120-vocab-014", "st-c05-w001"], ["st-exam-20261123-vocab-009", "st-exam-ads-vocab-017"],
  ];
  const meaningKey = (studyId) => `sid:${studyId}:meaning`;
  const aliases = new Map(ALIAS_PAIRS.map(([from, to]) => [meaningKey(from), meaningKey(to)]));
  const canonicalCache = new Map();
  let aliasReady = false;

  /** Canonical form of an SRS/skill key: follows aliases, also for an embedded "st-…" id. */
  function canonical(value) {
    const raw = String(value);
    if (canonicalCache.has(raw)) return canonicalCache.get(raw);
    const follow = (k) => {
      const visited = new Set();
      while (aliases.has(k) && !visited.has(k)) {
        visited.add(k);
        k = aliases.get(k);
      }
      return k;
    };
    const result = follow(raw).replace(/(^|:)(st-[^:]+)(?=:|$)/g, (match, prefix, id) => {
      const target = follow(meaningKey(id));
      return target === meaningKey(id) ? match : prefix + target.slice(4, -8);
    });
    canonicalCache.set(raw, result);
    return result;
  }

  const rawWordKey = (row) => identity.srsKey(row, "srs");
  const coreWordRows = identity.allCoreItems().filter((row) => row.type === "word");
  const examWordRows = rawExamWordItems();
  const aliasRows = [...coreWordRows, ...examWordRows];
  const rowByRawKey = new Map(aliasRows.map((row) => [rawWordKey(row), row]));
  {
    // Rows with the same written form, reading and meaning are one word. The cache is kept while
    // grouping (as in the old app), so a target is resolved with the aliases known at that moment.
    const groups = new Map();
    const kana = lexemes.kana;
    for (const row of aliasRows) {
      const meaning =
        kana(row.q) === "二人乗り" && kana(row.h) === "ふたりのり" ? "2인승"
        : kana(row.q) === "押す" && kana(row.h) === "おす" ? "누르다"
        : kana(row.a || row.m);
      const signature = lexemes.signature(row) || kana(row.q) + "|" + kana(row.h) + "|" + meaning;
      if (!groups.has(signature)) groups.set(signature, []);
      groups.get(signature).push(row);
    }
    for (const group of groups.values()) {
      const first = group.find((row) => /^c\d/.test(row.contentId || "")) || group[0];
      const target = canonical(rawWordKey(first));
      for (const row of group) if (rawWordKey(row) !== target) aliases.set(rawWordKey(row), target);
    }
    for (const row of aliasRows) {
      const vocab = row._examVocab;
      if (vocab) {
        const oldId =
          vocab.studyId ||
          (row._examUnit && Number.isInteger(row._examIndex)
            ? "st-exam-" + row._examUnit + "-vocab-" + String(row._examIndex + 1).padStart(3, "0")
            : "");
        if (oldId && meaningKey(oldId) !== canonical(rawWordKey(row))) aliases.set(meaningKey(oldId), canonical(rawWordKey(row)));
      }
      if (!row.contentId) continue;
      const old = meaningKey("st-" + row.contentId);
      const target = canonical(rawWordKey(row));
      if (old !== target && !aliases.has(old)) aliases.set(old, target);
    }
    for (const [from, to] of VETTED_LAST) aliases.set(meaningKey(from), meaningKey(to));
    canonicalCache.clear();
    aliasReady = true;
  }

  // ---------------------------------------------------------------- word clean-up
  /** The same word studied on two cards: the second card is followed to the first. Both records stay
      in the store; nothing is deleted. */
  const RECORD_MERGES = [
    ["st-exam-house-vocab-012", "st-c24-w005"], // 掛かる
    ["st-exam-listening-question051-vocab-063", "st-exam-ads-vocab-016"], // ただ
    ["st-exam-reading-verb253-part6-vocab-011", "st-exam-outdoor-vocab-008"], // 咲く
  ].map(([from, to]) => [meaningKey(from), meaningKey(to)]);
  for (const [from, to] of RECORD_MERGES) if (canonical(to) !== from) aliases.set(from, canonical(to));
  canonicalCache.clear();
  /** Bundle cards ("これ・それ・あれ・どれ") left out of the review pool: each word has a card of its own.
      Their records stay in the store. */
  const RETIRED_BUNDLES = new Set(
    ["st-c02-w001", "st-c02-w002", "st-c02-w003", "st-c02-w004", "st-c04-w022", "st-c04-w027", "st-c05-w006",
      "st-c05-w017", "st-c05-w018", "st-c05-w019", "st-c05-w020", "st-c05-w021", "st-c06-w006", "st-c06-w013",
      "st-c06-w017", "st-c06-w018", "st-c06-w019", "st-c07-w001", "st-c07-w002", "st-c07-w003"].map((id) => canonical(meaningKey(id))),
  );
  /** Corrected word text and meanings on the study cards ("word|reading" -> fields). */
  const CARD_FIXES = new Map(
    [
      ["お帰りなさい", "おかえりなさい", { a: "어서 와요 · 다녀오셨어요 (집에 돌아온 사람에게)" }],
      ["歌う", "うたう", { a: "노래하다 · (노래를) 부르다 (1그룹)" }],
      ["空く", "すく", { a: "(배·자리가) 비다 · 한산해지다" }],
      ["旅行", "りょこう", { a: "여행" }],
      ["押す", "おす", { a: "밀다 · 누르다" }],
      ["掛かる", "かかる", { a: "걸리다 (걸려 있다 · 자물쇠가 잠기다)" }],
      ["ただ", "ただ", { a: "공짜 · 무료" }],
      ["咲く", "さく", { a: "(꽃이) 피다" }],
      ["枚 (まい)", "まい", { q: "枚" }],
      ["本 (ほん)", "ほん", { q: "本" }],
      ["個 (こ)", "こ", { q: "個" }],
      // meanings filled in for words of the 052 class list.
      ["結構", "けっこう", { a: "꽤·제법 · (結構です) 괜찮습니다, 됐습니다" }],
      ["売り上げ", "うりあげ", { a: "매상, 매출 (売上로도 씀)" }],
      ["得意だ", "とくいだ", { a: "잘하다·자신 있다 (특기)" }],
    ].map(([q, h, fix]) => [lexemes.kana(q) + "|" + lexemes.kana(h), fix]),
  );
  for (const unit of units)
    for (const v of unit.vocab) {
      const fix = CARD_FIXES.get(lexemes.kana(v.jp) + "|" + lexemes.kana(v.reading));
      if (fix?.a) v.meaning = fix.a;
    }
  function fixCard(row) {
    const fix = row && CARD_FIXES.get(lexemes.kana(row.q) + "|" + lexemes.kana(row.h));
    if (!fix) return row;
    const out = { ...row };
    if (fix.q) out.q = fix.q;
    if (fix.a) out.a = out.m = fix.a;
    return out;
  }

  /** Final SRS key of an item (old app.getItemKey): canonical(identity.srsKey(item, mode)). */
  const itemKey = (item, mode = "srs") => canonical(identity.srsKey(item, mode));
  /** Points a word row at its canonical word's ids. */
  function canonicalRow(row) {
    const target = rowByRawKey.get(canonical(rawWordKey(row)));
    return target && target.studyId !== row.studyId ? { ...row, studyId: target.studyId, contentId: target.contentId } : row;
  }
  /** Merge rule for SRS records of aliased keys. */
  const mergeSRS = (records, target) =>
    lexemes.merge(records, PROGRESS_TARGETS.has(canonical(target)) ? "srs-progress" : "srs");

  // ---------------------------------------------------------------- learning scope
  /** Which words are studied: katakana-only words can be switched off (jp_learning_scope_v1). */
  const scope = (() => {
    const key = "jp_learning_scope_v1";
    let cachedRaw;
    let cached;
    function preferences() {
      const raw = window.IROHA_STORAGE.getItem(key);
      if (cached && raw === cachedRaw) return cached;
      cachedRaw = raw;
      cached = { version: 1, katakanaWords: raw === null || JSON.parse(raw).katakanaWords !== false };
      return cached;
    }
    const katakanaEnabled = () => preferences().katakanaWords !== false;
    function isKatakanaWord(q) {
      if (!q || !(q.type === "word" || q.type === "examvocab" || q._qmode === "examvocab")) return false;
      const text = String(q.type === "examvocab" || q._qmode === "examvocab" ? q.target || q.q || "" : q.k || q.q || "")
        .normalize("NFKC")
        .replace(/\s+/g, "");
      return /\p{Script=Katakana}/u.test(text) && /^[\p{Script=Katakana}ー・]+$/u.test(text);
    }
    return Object.freeze({ key, preferences, katakanaEnabled, isKatakanaWord, allowed: (q) => katakanaEnabled() || !isKatakanaWord(q) });
  })();

  // ---------------------------------------------------------------- word pools
  /** Core textbook words as study rows, one per SRS key (old _rbCoreWordItems). */
  function coreWordItems() {
    const rows = [];
    const seen = new Set();
    for (const item of identity.allCoreItems()) {
      if (!item || item.type !== "word") continue;
      const q = String(item.k || item.q || "").trim();
      const meaning = String(item.m || item.a || "").trim();
      if (!q || !meaning) continue;
      const row = { type: "word", ch: Number(item.ch) || 0, q, h: item.h || "", a: meaning, m: meaning, raw: item,
        contentId: item.contentId || "", studyId: item.studyId || "", _qmode: "srs" };
      const key = itemKey(row);
      if (key && !seen.has(key)) {
        seen.add(key);
        rows.push(fixCard(canonicalRow(row)));
      }
    }
    return rows;
  }
  let examWordsCanonical = null;
  /** Exam vocabulary of every unit as word rows (copies). */
  function examWordItems() {
    if (!examWordsCanonical) examWordsCanonical = examWordRows.map((row) => fixCard(canonicalRow(row)));
    return examWordsCanonical.map((row) => ({ ...row }));
  }
  /** Exam vocabulary of one unit as word rows (old exam.wordItems for the active unit). */
  function unitWordItems(unitKey) {
    return examWordItems().filter((row) => row._examUnit === unitKey);
  }
  let combinedCache = null;
  /** Every word that can be studied: core words, then exam words; one row per SRS key, the
      kanji spelling wins over a kana-only one. This is the "word pool" (old _rbCombinedWords). */
  function combinedWords() {
    if (combinedCache) return combinedCache;
    const rows = [];
    const indexByKey = new Map();
    const add = (row) => {
      const key = itemKey(row);
      if (!key || RETIRED_BUNDLES.has(key)) return;
      const at = indexByKey.get(key);
      if (at === undefined) {
        indexByKey.set(key, rows.length);
        rows.push({ ...row, _qmode: "srs" });
      } else if (!/[一-龯]/.test(rows[at].q || "") && /[一-龯]/.test(row.q || "")) rows[at] = { ...row, _qmode: "srs" };
    };
    coreWordItems().forEach(add);
    examWordItems().forEach(add);
    combinedCache = rows;
    return rows;
  }
  /** Map key -> first row (old _rbMap). */
  function wordMap(rows) {
    const map = new Map();
    for (const row of rows || []) {
      const key = itemKey(row);
      if (key && !map.has(key)) map.set(key, row);
    }
    return map;
  }
  /** A word that the review queues may show: has text and is in the learning scope. */
  const isReviewWord = (row) => !!String((row && (row.q || row.k)) || "").trim() && scope.allowed(row);

  window.Iroha.content = Object.freeze({
    chunk,
    cleanText,
    CoreDB,
    ConfuseDB,
    Chapter28GrammarQuestions,
    ConjugationDB,
    ParticleDB,
    GrammarPatternDB,
    FEEDBACK,
    CONTENT_KEY_ALIASES: Object.freeze(chunk("d017")),
    MEANING_FIXES,
    WORD_SENSE_OVERRIDES,
    syncChapters,
    exerciseSentenceRows,
    puzzleBlocks,
    lexemes,
    identity,
    units,
    unit: (key) => unitByKey.get(key) || null,
    sectionOf,
    aliases: Object.freeze({ canonical, map: aliases, pairs: ALIAS_PAIRS, progressTargets: PROGRESS_TARGETS, mergeSRS, recordMerges: RECORD_MERGES, retired: RETIRED_BUNDLES }),
    itemKey,
    canonicalRow,
    scope,
    coreWordItems,
    examWordItems,
    unitWordItems,
    combinedWords,
    wordMap,
    isReviewWord,
  });
})();
