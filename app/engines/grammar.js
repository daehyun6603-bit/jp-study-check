// Grammar: concepts, examples, records and the daily grammar plan.
// Port of the old grammar core (v46:16556-17660, IROHA_GRAMMAR_CORE), the conjugation helpers
// (v46:1046-1253), the v44 daily plan (v46:23690-23785, IROHA_SRS_V44.grammarPlan) and the
// daily-20 trimming (daily-20-policy grammar/grammarView). Keys kept: jp_grammar_mastery_srs_v4,
// jp_grammar_mastery_daily_v3. Question screens use Iroha.grammar.examples(concept).
(() => {
  "use strict";
  const Iroha = window.Iroha;
  const { content, store, review, time } = Iroha;
  /** Old app.getUnlockedForms(): forms marked defaultOn. */
  const unlockedForms = () =>
    [...content.ConjugationDB.forms, ...content.ConjugationDB.adjForms].filter((f) => f.defaultOn).map((f) => f.id);

  /** Concept split v5 record copy (v46:16036-16081): a record of an old grouped concept is copied
      (softened) to each split concept that has none. Runs at load, as before. */
  (function migrateSplitRecords() {
    const groups = new Map();
    for (const row of content.GrammarPatternDB?.patterns || []) {
      const from = row._irohaLegacyGroup;
      if (from && row.group && from !== row.group) (groups.get(from) || groups.set(from, new Set()).get(from)).add(row.group);
    }
    for (const key of ["jp_grammar_mastery_srs_v4", "jp_grammar_mastery_srs_v3", "jp_conjugation_concept_srs_v2"]) {
      let data;
      try {
        data = JSON.parse(store.get(key, null) || "{}");
      } catch {
        continue;
      }
      if (!data || typeof data !== "object" || Array.isArray(data)) continue;
      const now = Date.now();
      let changed = false;
      for (const [from, targets] of groups) {
        const rec = data["gm:connector:" + from] || data["concept:connector:" + from];
        if (!rec) continue;
        for (const to of targets) {
          const k = "gm:connector:" + to;
          if (data[k]) continue;
          data[k] = {
            ...rec,
            reps: Math.min(1, Math.max(0, Number(rec.reps) || 0)),
            interval: 1,
            next: Math.min(Number(rec.next) || now, now + 864e5),
            lastQuality: Math.min(2, Math.max(1, Number(rec.lastQuality) || 1)),
            migratedFromGrouped: true,
          };
          changed = true;
        }
      }
      if (changed)
        try {
          store.set(key, JSON.stringify(data));
        } catch {}
    }
    try {
      if (store.get("jp_grammar_concept_split_v5", null) !== "1") {
        store.remove("jp_grammar_mastery_daily_v3");
        store.set("jp_grammar_concept_split_v5", "1");
      }
    } catch {}
  })();

  // ---------------------------------------------------------------- conjugation (v46:1046-1253)
function conjugateBase(e, t, n) {
  const s = e.trim().split(" ")[0];
  if ("いらっしゃる" === s && "masu" === n) return "いらっしゃいます";
  if ("いく" === s)
    return { te: "いって", nai: "いかない", ta: "いった", masu: "いきます", tai: "いきたい", teiru: "いっている" }[n];
  if (3 === t)
    return /する$/.test(s)
      ? s.slice(0, -2) + { te: "して", nai: "しない", ta: "した", masu: "します", tai: "したい", teiru: "している" }[n]
      : { te: "きて", nai: "こない", ta: "きた", masu: "きます", tai: "きたい", teiru: "きている" }[n];
  if (2 === t) {
    const e = s.slice(0, -1);
    return { te: e + "て", nai: e + "ない", ta: e + "た", masu: e + "ます", tai: e + "たい", teiru: e + "ている" }[n];
  }
  const r = s.slice(-1),
    a = s.slice(0, -1),
    i = {
      te: {
        く: "いて",
        ぐ: "いで",
        す: "して",
        つ: "って",
        む: "んで",
        ぶ: "んで",
        ぬ: "んで",
        う: "って",
        る: "って",
      },
      nai: {
        く: "かない",
        ぐ: "がない",
        す: "さない",
        つ: "たない",
        む: "まない",
        ぶ: "ばない",
        ぬ: "なない",
        う: "わない",
        る: "らない",
      },
      ta: {
        く: "いた",
        ぐ: "いだ",
        す: "した",
        つ: "った",
        む: "んだ",
        ぶ: "んだ",
        ぬ: "んだ",
        う: "った",
        る: "った",
      },
      masu: {
        く: "きます",
        ぐ: "ぎます",
        す: "します",
        つ: "ちます",
        む: "みます",
        ぶ: "びます",
        ぬ: "にます",
        う: "います",
        る: "ります",
      },
      tai: {
        く: "きたい",
        ぐ: "ぎたい",
        す: "したい",
        つ: "ちたい",
        む: "みたい",
        ぶ: "びたい",
        ぬ: "にたい",
        う: "いたい",
        る: "りたい",
      },
      teiru: {
        く: "いている",
        ぐ: "いでいる",
        す: "している",
        つ: "っている",
        む: "んでいる",
        ぶ: "んでいる",
        ぬ: "んでいる",
        う: "っている",
        る: "っている",
      },
    },
    o = i[n] && i[n][r];
  return o ? a + o : null;
}
/** Base forms plus the extra forms (v46:15924-15955): ば, たら, なければ, なければなりません,
    てもいいです, てはいけません, なくてもいいです. */
function conjugate(base, group, form) {
  const r = String(base || "").trim().split(" ")[0];
  if (form === "ba") {
    if (group === 3) return /する$/.test(r) ? r.slice(0, -2) + "すれば" : "くれば";
    if (group === 2) return r.slice(0, -1) + "れば";
    const e = { う: "え", く: "け", ぐ: "げ", す: "せ", つ: "て", ぬ: "ね", ぶ: "べ", む: "め", る: "れ" }[r.slice(-1)];
    return e ? r.slice(0, -1) + e + "ば" : null;
  }
  if (["tara", "nakereba", "must", "temoii", "tewaikenai", "nakutemoii"].includes(form)) {
    const ta = conjugateBase(r, group, "ta");
    const te = conjugateBase(r, group, "te");
    const nai = conjugateBase(r, group, "nai");
    if (form === "tara") return ta ? ta + "ら" : null;
    const nakereba = nai ? nai.replace(/ない$/, "なければ") : null;
    if (form === "nakereba") return nakereba;
    if (form === "must") return nakereba ? nakereba + " なりません" : null;
    if (form === "temoii") return te ? te + "も いいです" : null;
    if (form === "tewaikenai") return te ? te + "は いけません" : null;
    if (form === "nakutemoii") return nai ? nai.replace(/ない$/, "なくても いいです") : null;
  }
  return conjugateBase(base, group, form);
}
function classifyVerbs() {
  const e = { する: "する", くる: "くる", 来る: "くる" },
    t = [];
  return (
    content.CoreDB.master.forEach((n) => {
      if ("word" !== n.type) return;
      if (!/[うくぐすつぬぶむる]$/.test((n.k || "").trim()) || n.k === "～やれば できる") return;
      if (!/[\u3041-\u309f\u30a0-\u30ff]/.test(n.h || "")) return;
      if (!/다(?:\s*\([123]그룹(?: 동사)?\))?$/.test((n.m || "").trim())) return;
      const s = (n.h || "").trim().replace(/\s+/g, "");
      if (!s) return;
      if (s.endsWith("ます")) return;
      if (s.endsWith("する") && "する" !== s) return void t.push({ ...n, group: 3, baseH: s });
      if (e[n.k] || e[s]) return void t.push({ ...n, group: 3, baseH: e[n.k] || e[s] || s });
      const r = ["着る", "見る", "寝る", "起きる", "降りる", "借りる", "足りる", "似る", "煮る", "落ちる"],
        a = ["かえる", "はいる", "はしる", "しる", "いる", "かぎる", "へる", "しゃべる", "まいる", "きる", "きにいる"];
      if (s.endsWith("る")) {
        if (r.includes(n.k)) return void t.push({ ...n, group: 2, baseH: s });
        if (a.includes(s)) return void t.push({ ...n, group: 1, baseH: s });
        const e = s.slice(-2, -1);
        if (/[いえきけぎげにねびべみめりれてでせぜ]/.test(e)) return void t.push({ ...n, group: 2, baseH: s });
      }
      /[うくぐすつむぬぶる]$/.test(s) && t.push({ ...n, group: 1, baseH: s });
    }),
    t
  );
}
const IROHA_NO_TAI_QUESTION_WORDS = new Set([
  "降る",
  "雨が降る",
  "おなかがすく",
  "事故にあう",
  "開く",
  "増える",
  "寒くなる",
  "困る",
]);
function buildConjugationPool(e) {
  const t = classifyVerbs(),
    n = [];
  return (
    t.forEach((t) => {
      e.forEach((e) => {
        if (Array.isArray(t.allowedForms) && !t.allowedForms.includes(e)) return;
        if ("tai" === e && IROHA_NO_TAI_QUESTION_WORDS.has(t.k)) return;
        const s = conjugate(t.baseH, t.group, e);
        if (!s) return;
        const r = content.ConjugationDB.forms.find((t) => t.id === e);
        n.push({
          type: "conj",
          ch: t.ch,
          q: t.k,
          h: t.baseH,
          a: s,
          m: t.m,
          formId: e,
          formLabel: r?.label || e,
          group: t.group,
          baseH: t.baseH,
        });
      });
    }),
    n
  );
}
function classifyAdjectives() {
  const e = [];
  return (
    content.CoreDB.master.forEach((t) => {
      if ("word" !== t.type) return;
      if (!/다(?:\s*\(い형용사\))?$/.test((t.m || "").trim())) return;
      const n = (t.h || "").trim().split(" ")[0];
      n &&
        ("心配" === t.k
          ? e.push({ ...t, adjType: "na", baseH: n })
          : /する$|くる$/.test(n) ||
            (n.endsWith("だ")
              ? e.push({ ...t, adjType: "na", baseH: n })
              : n.endsWith("い") && /[いぃ]$/.test((t.k || "").trim()) && e.push({ ...t, adjType: "i", baseH: n })));
    }),
    e
  );
}
function conjugateAdj(e, t, n) {
  const s = e.trim().split(" ")[0];
  if ("i" === t) {
    if ("いい" === s || "よい" === s) return { a_nai: "よくない", a_ta: "よかった", a_te: "よくて" }[n];
    const e = s.slice(0, -1);
    return { a_nai: e + "くない", a_ta: e + "かった", a_te: e + "くて" }[n];
  }
  if ("na" === t) {
    const e = s.slice(0, -1);
    return { a_nai: e + "じゃない", a_ta: e + "だった", a_te: e + "で" }[n];
  }
  return null;
}
function buildAdjPool(e) {
  const t = classifyAdjectives(),
    n = [];
  return (
    t.forEach((t) => {
      e.forEach((e) => {
        const s = conjugateAdj(t.baseH, t.adjType, e);
        if (!s) return;
        const r = content.ConjugationDB.adjForms.find((t) => t.id === e);
        n.push({
          type: "conj",
          ch: t.ch,
          q: t.k,
          h: t.baseH,
          a: s,
          m: t.m,
          formId: e,
          formLabel: r?.label || e,
          adjType: t.adjType,
          baseH: t.baseH,
          isAdj: !0,
        });
      });
    }),
    n
  );
}

  // ---------------------------------------------------------------- concepts and examples (grammar core)
    const eligibleExamples = new WeakMap();
    const t = Iroha.grammarVocab,
      s = 20,
      r = 864e5,
      a = "jp_grammar_mastery_srs_v4",
      i = "jp_grammar_mastery_daily_v3",
      o = ["jp_grammar_mastery_srs_v3", "jp_conjugation_concept_srs_v2"],
      c = (e, t) => {
        try {
          const n = JSON.parse(store.get(e) || "null");
          return null == n ? t : n;
        } catch {
          return t;
        }
      },
      l = (e, t) => {
        try {
          return (store.set(e, JSON.stringify(t)), !0);
        } catch {
          return !1;
        }
      },
      d = (e) => [...new Set((e || []).map(String).filter(Boolean))],
      u = () => {
        const e = new Date();
        return `${e.getFullYear()}-${String(e.getMonth() + 1).padStart(2, "0")}-${String(e.getDate()).padStart(2, "0")}`;
      },
      h = (t) => Iroha.util.shuffled(t),
      m = new Set(["teiru", "tara", "nakereba", "must", "temoii", "tewaikenai", "nakutemoii"]),
      p = (e) => {
        if (e.isAdj) return e.adjType;
        if (3 === e.group) return /する$/.test(e.baseH) ? "suru" : "kuru";
        if (2 === e.group) return "g2";
        const t = String(e.baseH || "");
        return ["te", "ta"].includes(e.formId) && "いく" === t ? "g1-iku-irregular" : `g1-${t.slice(-1)}`;
      },
      g = (e, t, n) => {
        if ("ある" === e) {
          const e = { nai: "ない", nakereba: "なければ", must: "なければ なりません", nakutemoii: "なくても いいです" };
          if (e[n]) return e[n];
        }
        return conjugate(e, t, n);
      },
      y = (e) =>
        e.isAdj
          ? `gm:adj:${e.adjType}:${e.formId}`
          : m.has(e.formId)
            ? `gm:pattern:${e.formId}`
            : `gm:verb:${e.formId}:${p(e)}`,
      f = (e) =>
        e.isAdj
          ? `${"i" === e.adjType ? "い" : "な"}형용사 · ${e.formLabel}`
          : m.has(e.formId)
            ? e.formLabel
            : `${p(e).replace("g1-", "1그룹 ").replace("g2", "2그룹").replace("suru", "する").replace("kuru", "来る")} · ${e.formLabel}`,
      b = new Set([
        "においがする",
        "見える",
        "晴れる",
        "死ぬ",
        "できる",
        "決まる",
        "消える",
        "閉まる",
        "変わる",
        "なる",
        "助かる",
      ]),
      w = (e) => {
        const t = String(e?.q || "").trim(),
          n = String(e?.baseH || "").trim(),
          s = String(e?.formId || "");
        return !(
          !t ||
          !n ||
          /[~～]/.test(t) ||
          /[~～]/.test(n) ||
          (["tai", "must", "temoii", "tewaikenai", "nakutemoii"].includes(s) && b.has(t))
        );
      },
      v = content.chunk("d029").grammar,
      _ = new Set(Object.keys(v).map((e) => "gm:connector:" + e));
    let S = null,
      x = "";
    const k = new WeakMap(),
      A = () => {
        const n = unlockedForms(),
          s = n.join("|") + "|" + String(store.get("jp_active_ch", "") || "") + "|" + t.signature();
        if (S && s === x) return S;
        const r = [
            ...buildConjugationPool(n.filter((e) => !e.startsWith("a_"))),
            ...buildAdjPool(n.filter((e) => e.startsWith("a_"))),
          ],
          a = new Map(),
          seenQuestionIds = new Set();
        for (const t of r) {
          if (!/^[ぁ-ゖー]+$/.test(t.baseH || "") || (!t.isAdj && !/^[123]$/.test(String(t.group)))) continue;
          const n = {
            ...t,
            _gmWordKey: content.itemKey({ type: "word", ch: t.ch, q: t.q, h: t.h, a: t.m }, "srs"),
            _gmBaseWord: t.q,
            _gmWordMeaning: t.m,
          };
          if (n.isAdj)
            ("しんぱい" === n.baseH && ((n.adjType = "na"), (n.baseH = "しんぱいだ"), (n.q = "心配だ")),
              (n.a = conjugateAdj(n.baseH, n.adjType, n.formId)));
          else {
            if ("複雑" === n.q) continue;
            ("寒くなる" === n.q && (n.baseH = "さむくなる"),
              "おちる" === n.baseH && (n.group = 2),
              "きにいる" === n.baseH && (n.group = 1),
              (n.a = g(n.baseH, n.group, n.formId)));
          }
          if (!w(n) || !n.a || /undefined|NaN/.test(n.a)) continue;
          const questionId = content.itemKey(n, "conj");
          if (questionId && seenQuestionIds.has(questionId)) continue;
          questionId && seenQuestionIds.add(questionId);
          const s = y(n);
          (a.has(s) || a.set(s, { key: s, kind: "conj", label: f(n), items: [] }), a.get(s).items.push(n));
        }
        for (const [e, t] of I()) {
          const n = `gm:connector:${e}`,
            s = d(t.map((e) => String(e.desc || "").trim()).filter(Boolean));
          a.set(n, { key: n, kind: "connector", label: `문법 접속 · ${s.join(" / ") || e}`, patterns: t });
        }
        for (const [e, t] of Object.entries(v)) {
          const n = "gm:connector:" + e;
          a.has(n)
            ? (a.get(n)._550Rows = t)
            : a.set(n, { key: n, kind: "connector", label: "550 문장 적용 · " + t[0].rule, patterns: [], _550Rows: t });
        }
        return ((S = a), (x = s), a);
      },
      I = () => {
        const e = new Map();
        for (const t of content.GrammarPatternDB.patterns || []) {
          const n = String(t.group || "").trim();
          n && (e.has(n) || e.set(n, []), e.get(n).push(t));
        }
        return e;
      },
      E = () =>
        (() => {
          const e = c(a, null);
          if (e && "object" == typeof e && !Array.isArray(e)) return e;
          const t = o
              .map((e) => ({ key: e, data: c(e, {}) }))
              .filter((e) => e.data && "object" == typeof e.data && !Array.isArray(e.data)),
            n = Date.now(),
            s = new Set(I().keys()),
            i = {},
            d = new Set([
              "gm:verb:te:g1-u-tsu-ru",
              "gm:verb:ta:g1-u-tsu-ru",
              "gm:verb:te:g1-mu-bu-nu",
              "gm:verb:ta:g1-mu-bu-nu",
              "gm:verb:te:g1-く",
              "gm:verb:ta:g1-く",
            ]),
            u = (e) => {
              const [t, n] = e.split(":").slice(-2),
                s = `gm:verb:${t}:`;
              return (
                "g1-u-tsu-ru" === n
                  ? ["g1-う", "g1-つ", "g1-る"]
                  : "g1-mu-bu-nu" === n
                    ? ["g1-む", "g1-ぶ", "g1-ぬ"]
                    : ["g1-く", "g1-iku-irregular"]
              ).map((e) => `${s}${e}`);
            },
            h = (e, t) => {
              const s = i[e];
              i[e] = s
                ? {
                    ...s,
                    reps: Math.min(Number(s.reps) || 0, Number(t.reps) || 0),
                    lapses: Math.max(Number(s.lapses) || 0, Number(t.lapses) || 0),
                    interval: Math.min(Number(s.interval) || 1, Number(t.interval) || 1),
                    next: Math.min(Number(s.next) || n, Number(t.next) || n),
                    last: Math.max(Number(s.last) || 0, Number(t.last) || 0),
                    lastQuality: Math.min(Number(s.lastQuality) || 1, Number(t.lastQuality) || 1),
                  }
                : { ...t };
            };
          for (const e of t)
            for (const [t, a] of Object.entries(e.data)) {
              const e = a && "object" == typeof a ? a : {};
              let i = t.replace(/^concept:(adj|pattern|verb):/, "gm:$1:");
              if (i.startsWith("gm:connector:")) {
                const e = i
                  .slice(13)
                  .split(":")[0]
                  .replace(/-(appearance|hearsay)$/, "");
                if (!s.has(e)) continue;
                i = `gm:connector:${e}`;
              }
              if (d.has(i))
                for (const t of u(i))
                  h(t, {
                    ...e,
                    reps: 0,
                    interval: 1,
                    next: Math.min(Number(e.next) || n, n + r),
                    lastQuality: 1,
                    migratedFromGrouped: !0,
                  });
              else h(i, e);
            }
          return (l(a, i), i);
        })(),
      C = (n) => !!n._gmWordKey && t.hasRecord(review.words.data()[n._gmWordKey]),
      N = (e) => T(e).length > 0,
      T = (e) => {
        const signature =
          t.currentSignature() +
          "|" +
          ("conj" === e.kind
            ? e.items.map((row) => Number(t.hasRecord(review.words.data()[row._gmWordKey]))).join("")
            : "");
        let cached = eligibleExamples.get(e);
        if (!cached || cached.signature !== signature) {
          cached = {
            signature,
            rows: Y(e)
              .map(t.annotate)
              .filter((e) => e && t.eligible(e)),
          };
          eligibleExamples.set(e, cached);
        }
        return cached.rows.map((row) => ({ ...row, _gmRequiredWords: row._gmRequiredWords.slice() }));
      },
      j = (e) => {
        const n = new Set();
        for (const t of e.values()) if ("conj" === t.kind) for (const e of t.items) C(e) && n.add(e._gmWordKey);
        return t.signature() + ":" + n.size + ":" + content.identity.hash([...n].sort().join("|"));
      },
      R = (e, t, n) => {
        const s = E(),
          i = s[e] || {},
          L = review.ladder,
          m = Date.now(),
          x = L
            ? L.schedule(i, t)
            : {
                days: Number(t) >= 3 ? 1 : 1,
                reps: Number(t) >= 3 ? (Number(i.reps) || 0) + 1 : 0,
                miss: Number(t) < 3,
              },
          o = !x.miss,
          c = x.reps,
          d = (Number(i.lapses) || 0) + (x.miss ? 1 : 0),
          h = x.days,
          p = [...(i.recentLexemes || [])];
        if (n?._gmItemToken) for (p.push(n._gmItemToken); p.length > 2; ) p.shift();
        const g = o && Number(i.reps) > 0 && Number(i.next) > m;
        ((s[e] = {
          ...i,
          reps: g ? i.reps : c,
          lapses: d,
          interval: g ? i.interval : h,
          next: g ? i.next : L ? L.dueAt(m, h) : m + h * r,
          last: g ? i.last : m,
          lastPracticeAt: m,
          lastQuality: g ? i.lastQuality : Number(t) || 1,
          lastVariant: n?._gmStage || i.lastVariant || "",
          patternCursor: (Number(i.patternCursor) || 0) + (n?._gmPatternId ? 1 : 0),
          exampleCursor: (Number(i.exampleCursor) || 0) + 1,
          recentLexemes: p,
        }),
          l(a, s));
      },
      q = content.chunk("d030"),
      D = [
        ["た형", "登る"],
        ["た형", "寝て"],
        ["た형", "読む"],
        ["사전형", "寝た"],
        ["た형", "食べる"],
        ["ない형", "来ない"],
        ["ます형 어간", "歩く"],
        ["ます형 어간", "読む"],
        ["て형", "読む"],
        ["て형", "開ける"],
        ["て형", "書く"],
        ["て형", "撮る"],
        ["ない형", "撮って"],
        ["ない형", "行かない"],
        ["ます형 어간", "聞く"],
        ["동사 보통형", "降って"],
        ["동사 보통형", "来て"],
        ["인용할 말·이름", ""],
        ["사전형·ない형", "歩いて"],
        ["사전형·ない형", "食べて"],
        ["사전형·ない형", "寝て"],
        ["た형", "着く"],
        ["ば형과 사전형", "勉強して"],
        ["동사의 가정 활용", "走る"],
        ["ない형", "行かない"],
        ["동사 보통형", "待って"],
        ["て형", "降る"],
        ["명사", ""],
        ["た형", "帰って"],
        ["동사 보통형", "降って"],
        ["사전형·가능형·ない형", "忘れて"],
        ["인용할 말·이름", ""],
        ["받는 사람に · 물건を", "もらいました"],
        ["주는 사람に/から · 물건を", "あげました"],
        ["받는 사람은 화자 쪽", "あげました"],
        ["て형", "教える"],
        ["て형", "教える"],
        ["て형", "手伝う"],
        ["て형", "開ける"],
        ["て형", "手伝う"],
        ["ます형 어간", "食べる"],
        ["て형", "食べる"],
        ["명사", ""],
        ["동사 보통형", "降る"],
        ["동사 보통형", "降って"],
        ["ます형 어간", "降る"],
        ["동사 보통형", "降り"],
        ["동사 보통형", "勉強して"],
        ["명사·な형용사 어간", ""],
        ["인용할 말·이름", "行ったら"],
      ];
    if (D.length !== q.length) throw Error("Grammar practice rows do not match connector rows");
    const $ = {
        た형: ["사전형", "て형", "ます형 어간"],
        사전형: ["た형", "て형", "ない형"],
        ない형: ["た형", "て형", "ます형 어간"],
        "ます형 어간": ["た형", "て형", "ない형"],
        て형: ["た형", "ない형", "ます형 어간"],
        "동사 보통형": ["て형", "ます형 어간", "명사"],
        "사전형·ない형": ["た형", "て형", "ます형 어간"],
        "사전형·가능형·ない형": ["た형", "て형", "ます형 어간"],
        "ば형과 사전형": ["て형과 ます형 어간", "た형과 ない형", "명사와 て형"],
        "동사의 가정 활용": ["동사의 과거 활용", "동사의 부정 활용", "동사의 ます형 어간"],
        "인용할 말·이름": ["동사 て형", "수량 표현", "장소 조사"],
        명사: ["동사 て형", "동사 た형", "ます형 어간"],
        "명사·な형용사 어간": ["동사 て형", "동사 た형", "ます형 어간"],
      },
      L = {
        32: {
          q: "「あげる」で 받는 사람과 물건에 각각 어떤 조사를 붙이나요?",
          opts: ["받는 사람に · 물건を", "받는 사람を · 물건に", "받는 사람で · 물건が", "받는 사람が · 물건へ"],
        },
        33: {
          q: "「もらう」で 주는 사람과 물건에 각각 어떤 조사를 붙이나요?",
          opts: ["주는 사람に/から · 물건を", "주는 사람を · 물건に", "주는 사람で · 물건が", "주는 사람が · 물건へ"],
        },
        34: {
          q: "「くれる」에서 물건을 받는 사람은 누구 쪽인가요?",
          opts: ["받는 사람은 화자 쪽", "항상 주는 사람 본인", "항상 관계없는 제삼자", "받는 사람이 누구든 상관없음"],
        },
      },
      B = {
        17: ["という", "と"],
        27: ["でも", "に"],
        31: ["という", "と"],
        42: ["では なくて", "を なくて"],
        48: ["なのに", "のに"],
      },
      H = {
        masu: "ます형 (정중형)",
        tai: "たい형 (희망)",
        te: "て형 (연결)",
        teiru: "ている형 (진행·상태)",
        ta: "た형 (과거)",
        nai: "ない형 (부정)",
        ba: "ば형 (가정)",
        tara: "たら형 (조건)",
        nakereba: "なければ형 (부정 조건)",
        must: "의무 (~해야 한다)",
        temoii: "허가 (~해도 된다)",
        tewaikenai: "금지 (~하면 안 된다)",
        nakutemoii: "불필요 (~하지 않아도 된다)",
        a_nai: "형용사 부정형",
        a_ta: "형용사 과거형",
        a_te: "형용사 연결형",
      },
      K = content.chunk("d031"),
      F = (e, n, s = null) => {
        const r = new Set([String(e).replace(/\s+/g, "")]);
        return [
          e,
          ...h(d(n))
            .filter((e) => {
              const n = String(e).replace(/\s+/g, "");
              return !(!n || r.has(n) || (s ? !t.known(s) : !t.optionKnown(e)) || (r.add(n), 0));
            })
            .slice(0, 3),
        ];
      },
      W = content.chunk("d032"),
      G = (e, t, n) => {
        const s = n || e.items[Math.floor(Math.random() * e.items.length)],
          r = H[s.formId] || s.formLabel,
          a = [s.a, (s.q || s.baseH) + " → " + s.a, s.baseH + " → " + s.a, (s._gmWordMeaning || s.m) + " · " + r];
        if (!a) throw Error("Missing example: " + s.formId);
        const i = {
          type: "grammar",
          _qmode: "grammar",
          ch: s.ch,
          desc: r,
          _gmFeedbackVersion: 1,
          formId: s.formId,
          formLabel: r,
          baseH: s.baseH,
          group: s.group,
          isAdj: !!s.isAdj,
          adjType: s.adjType,
          _gmWordKey: s._gmWordKey,
          _gmBaseWord: s._gmBaseWord,
          _gmBaseReading: s.baseH,
          _gmWordMeaning: s._gmWordMeaning,
          ...((o = a), { exampleJ: o[1], exampleH: o[2], exampleK: o[3] }),
          explanation: `${r} 형태를 확인해요.`,
          exampleLabel: "단어 활용 확인",
        };
        var o;
        const c = [
          ...(s.isAdj ? content.ConjugationDB.adjForms : content.ConjugationDB.forms).map((e) =>
            s.isAdj ? conjugateAdj(s.baseH, s.adjType, e.id) : g(s.baseH, s.group, e.id),
          ),
          ...(s.isAdj ? [s.baseH] : []),
        ].filter(Boolean);
        return {
          ...i,
          q: `「${s.q || s.baseH}」를 ${r}으로 바꾸세요.`,
          promptWordReading: s.baseH,
          qReading: s.baseH,
          a: s.a,
          opts: F(s.a, c, s._gmBaseWord),
          full: `${s.baseH} → ${s.a}`,
          h: `${s.baseH} → ${s.a}`,
          m: `${r}의 형태를 확인했어요.`,
          explanation: `${s.baseH}의 ${r}은 ${s.a}입니다.`,
          _gmStage: "형태 만들기",
        };
      },
      J = content.chunk("d033"),
      Q = (e, t, n, s = 0) => {
        const r = n || e.patterns[Math.floor(Math.random() * e.patterns.length)];
        let a = ((e) => {
          let t = String(e.p || "").replace(/\s+/g, "");
          "そうです" === t && (t += /전해|전언/.test(e.desc) ? ":hearsay" : ":appearance");
          const n = q.findIndex((e) => e[0].split("|").some((e) => e.replace(/\s+/g, "") === t)),
            s = q[n];
          if (!s) throw Error("Unmapped grammar: " + e.p);
          const r = { index: n, rule: s[1], target: s[2], targetH: s[6], j: s[3], h: s[4], k: s[5] };
          return "ことがありますか" === t
            ? {
                ...r,
                rule: "た형 + ことが ありますか",
                j: "富士山に 登った ことが ありますか。",
                h: "ふじさんに のぼった ことが ありますか。",
                k: "후지산에 올라가 본 적이 있습니까?",
              }
            : "ことがありません" === t
              ? {
                  ...r,
                  rule: "た형 + ことが ありません",
                  j: "富士山に 登った ことが ありません。",
                  h: "ふじさんに のぼった ことが ありません。",
                  k: "후지산에 올라가 본 적이 없습니다.",
                }
              : "ほうがいいですよ" === t
                ? {
                    ...r,
                    j: "早く 寝た ほうが いいですよ。",
                    h: "はやく ねた ほうが いいですよ。",
                    k: "일찍 자는 편이 좋아요.",
                  }
                : "なくてもいい" === t
                  ? {
                      ...r,
                      target: "心配しなくても",
                      targetH: "しんぱいしなくても",
                      j: "心配しなくても いいです。",
                      h: "しんぱいしなくても いいです。",
                      k: "걱정하지 않아도 됩니다.",
                    }
                  : "ようです" === t
                    ? {
                        ...r,
                        j: "地面が 濡れて います。雨が 降った ようです。",
                        h: "じめんが ぬれて います。あめが ふった ようです。",
                        k: "땅이 젖어 있습니다. 비가 내린 것 같습니다.",
                      }
                    : "らしいです" === t
                      ? {
                          ...r,
                          j: "明日は 雨が 降るらしいです。",
                          h: "あしたは あめが ふるらしいです。",
                          k: "내일은 비가 온다고 합니다.",
                        }
                      : "そうで" === t
                        ? {
                            ...r,
                            j: "空が 暗く、雨が 降りそうで、傘を 持って 行きます。",
                            h: "そらが くらく、あめが ふりそうで、かさを もって いきます。",
                            k: "하늘이 어둡고 비가 올 것 같아서 우산을 가져갑니다.",
                          }
                        : "たことがあります" === t
                          ? {
                              ...r,
                              target: "行った",
                              targetH: "いった",
                              j: "日本へ 行った ことが あります。",
                              h: "にほんへ いった ことが あります。",
                              k: "일본에 가 본 적이 있습니다.",
                              wrong: "行って",
                            }
                          : "たほうがいい" === t
                            ? {
                                ...r,
                                target: "飲んだ",
                                targetH: "のんだ",
                                j: "薬を 飲んだ ほうが いいです。",
                                h: "くすりを のんだ ほうが いいです。",
                                k: "약을 먹는 편이 좋습니다.",
                                wrong: "飲んで",
                              }
                            : r;
        })(r);
        const i = {
          ことがありますか: {
            target: "行った",
            targetH: "いった",
            j: "京都に 行った ことが ありますか。",
            h: "きょうとに いった ことが ありますか。",
            k: "교토에 가 본 적이 있습니까?",
          },
          ことがありません: {
            target: "行った",
            targetH: "いった",
            j: "京都に 行った ことが ありません。",
            h: "きょうとに いった ことが ありません。",
            k: "교토에 가 본 적이 없습니다.",
          },
          ほうがいいですよ: {
            target: "飲んだ",
            targetH: "のんだ",
            j: "薬を 飲んだ ほうが いいですよ。",
            h: "くすりを のんだ ほうが いいですよ。",
            k: "약을 먹는 편이 좋아요.",
          },
          なくてもいい: {
            target: "来なくても",
            targetH: "こなくても",
            j: "明日は 来なくても いいです。",
            h: "あしたは こなくても いいです。",
            k: "내일은 오지 않아도 됩니다.",
          },
          たことがあります: {
            target: "登った",
            targetH: "のぼった",
            j: "富士山に 登った ことが あります。",
            h: "ふじさんに のぼった ことが あります。",
            k: "후지산에 올라가 본 적이 있습니다.",
          },
          たほうがいい: {
            target: "寝た",
            targetH: "ねた",
            j: "早く 寝た ほうが いいです。",
            h: "はやく ねた ほうが いいです。",
            k: "일찍 자는 편이 좋습니다.",
          },
        }[String(r.p || "").replace(/\s+/g, "")];
        (s % 2 == 1 && i && (a = { ...a, ...i }),
          (a = ((e, t) => {
            const n = J[e.index]?.[t - 1];
            if (!n) return e;
            if (0 !== e.index) return { ...e, ...n };
            const s = /ありません/.test(e.j),
              r = /か[。？?]?$/.test(e.j),
              a = s ? "ありません" : r ? "ありますか" : "あります",
              i = n.k.replace(/있습니다\.$/, "");
            return {
              ...e,
              ...n,
              j: n.prefix + n.target + " ことが " + a + "。",
              h: n.prefixH + n.targetH + " ことが " + a + "。",
              k: s ? i + "없습니다." : r ? i + "있습니까?" : n.k,
            };
          })(a, s)));
        const o = D[a.index],
          c = B[a.index],
          l = L[a.index],
          d = new Set([0, 1, 5, 15, 16, 18, 19, 20, 23, 24, 25, 28, 29, 30, 32, 33, 34, 43, 44, 45, 46, 47, 49]).has(
            a.index,
          ),
          u = {
            type: "grammar",
            _qmode: "grammar",
            _gmMeaningRequired: d,
            _gmFeedbackVersion: 1,
            _gmConnectorIndex: a.index,
            _gmTarget: a.target,
            _gmTargetReading: a.targetH,
            full: a.j,
            h: a.h,
            m: a.k,
            desc: a.rule,
            explanation: `결합 규칙: ${a.rule}. 문장 속 형태: ${a.target} (${a.targetH}).`,
            exampleJ: a.j,
            exampleH: a.h,
            exampleK: a.k,
          },
          h = String(r.p)
            .replace(/:(appearance|hearsay)/g, "")
            .replace(/^た\s+(?=ことが|ほうが)/, ""),
          m = 45 === a.index ? "눈앞의 징후를 보고 추측할 때" : 46 === a.index ? "들은 내용을 전할 때" : a.k;
        if (0 === t) {
          const e = o[0],
            t =
              3 === a.index
                ? "「寝る 前に」와 「寝た 後で」를 비교하세요.\n「前に」 앞의 동사는 어떤 형태인가요?"
                : 4 === a.index
                  ? "「寝る 前に」와 「寝た 後で」를 비교하세요.\n「後で」 앞의 동사는 어떤 형태인가요?"
                  : "",
            n =
              l?.q ||
              t ||
              `「${h}」 앞말의 형태를 고르세요.${[45, 46].includes(a.index) ? "\n" + m : d ? "\n의미: " + a.k : ""}`,
            s = (l?.opts.slice(1) || $[e])?.map((e) => (1 === a.index && "사전형" === e ? "ば형" : e));
          if (!s || s.length < 3) throw Error("Missing grammar formation choices: " + a.index);
          return {
            ...u,
            q: n,
            qReading: "",
            a: e,
            opts: F(e, s),
            promptPhraseReadings: t ? { "寝る 前に": "ねる まえに", "寝た 後で": "ねた あとで" } : void 0,
            _gmStage: "결합 규칙",
            explanation: `${h} 앞의 형태는 ${e}입니다. ${a.j} (${a.k})`,
          };
        }
        const p = c?.[0] || a.target,
          g = c?.[1] || a.wrong || o[1],
          y = c
            ? 27 === a.index
              ? ["という", "のに", "では なくて", "まで", "から", "と"]
              : 48 === a.index
                ? ["のに", "という", "では なくて", "から", "に", "と"]
                : ["という", "でも", "では なくて", "なのに", "に", "から", "のに", "と"]
            : 16 === a.index
              ? ["来て", "来ます", "来れば"]
              : ((e, t) => W[e] || t)(
                  p,
                  q.map((e) => e[2]),
                );
        if (1 === t) {
          const e = String(a.j).replace(p, "＿＿＿");
          if (e === a.j) throw Error("Missing grammar blank: " + a.index);
          return {
            ...u,
            q: `${34 === a.index ? "받는 사람이 나인 문장에 맞는 수수 표현을 고르세요." : "문장의 뜻에 맞는 활용형이나 표현을 고르세요."}\n${a.k}\n${e}`,
            qReading: "",
            _gmStemReading: a.h.replace(c ? p : a.targetH, "＿＿＿"),
            a: p,
            opts: F(p, 49 === a.index ? y.filter((e) => "行きます" !== e) : y),
            _gmStage: "문장 적용",
            explanation: `${a.k} 빈칸에는 「${p}」를 넣습니다. ${a.rule}.`,
          };
        }
        if (!g || g === p) throw Error("Missing grammar correction: " + a.index);
        const f = String(a.j).replace(p, `「${g}」`);
        if (f === a.j) throw Error("Missing grammar error target: " + a.index);
        return {
          ...u,
          q: `표시된 부분을 문장의 뜻에 맞게 바꾸세요.\n${a.k}\n${f}`,
          qReading: "",
          _gmStemReading: a.h.replace(c ? p : a.targetH, "＿＿＿"),
          a: p,
          opts: F(p, 49 === a.index ? y.filter((e) => "行きます" !== e) : y),
          _gmWrong: g,
          _gmStage: "활용 오류 고치기",
        };
      },
      U = (e) => {
        const t = {
          来る: "くる",
          来た: "きた",
          来て: "きて",
          来ます: "きます",
          あれば: "あれば",
          嫌いな: "きらいな",
          いらっしゃいます: "いらっしゃいます",
          おります: "おります",
          まいります: "まいります",
          うかがいます: "うかがいます",
          おいでになります: "おいでになります",
          お帰りになります: "おかえりになります",
          申します: "もうします",
          おっしゃいます: "おっしゃいます",
          なさいます: "なさいます",
        };
        return t[e]
          ? t[e]
          : String(e).replace(
              /申し込|確認|説明|手伝|予約|嫌|前|調|置|書|終|忘|歩|飲|降|着|並|呼|食|読|安/g,
              (e) =>
                ({
                  申し込: "もうしこ",
                  確認: "かくにん",
                  説明: "せつめい",
                  手伝: "てつだ",
                  予約: "よやく",
                  前: "まえ",
                  嫌: "きら",
                  調: "しら",
                  置: "お",
                  書: "か",
                  終: "お",
                  忘: "わす",
                  歩: "ある",
                  飲: "の",
                  降: "ふ",
                  着: "つ",
                  並: "なら",
                  呼: "よ",
                  食: "た",
                  読: "よ",
                  安: "やす",
                })[e],
            );
      },
      Y = (e) => {
        if (k.has(e)) return k.get(e);
        const t = e._550Rows
          ? ((e) =>
              (e._550Rows || []).flatMap((e) => {
                const t =
                    {
                      歩く: "사전형",
                      飲まない: "ない형",
                      降る: "사전형",
                      降った: "た형",
                      説明した: "た형",
                      なのに: "명사 + なのに",
                      着いたら: "た형 + ら",
                      降っても: "て형 + も",
                      申し込まなければ: "ない형의 ない → なければ",
                      並ばなくても: "ない형의 ない → なくても",
                    }[e.target] ||
                    ("嫌いな" === e.target
                      ? "な형용사 어간 + な"
                      : "安い" === e.target
                        ? "い형용사 보통형"
                        : e.formation),
                  n =
                    "嫌いな" === e.target
                      ? "な형용사 어간 + な + わけではない"
                      : "安い" === e.target
                        ? "い형용사 보통형 + わけではない"
                        : e.rule,
                  s = {
                    type: "grammar",
                    _qmode: "grammar",
                    full: e.j,
                    h: e.h,
                    m: e.k,
                    desc: n,
                    exampleJ: e.j,
                    exampleH: e.h,
                    exampleK: e.k,
                    _gmLevel: 2,
                    _gmFeedbackVersion: 1,
                    _gmRequiredForm: t,
                    _gmTarget: e.target,
                    explanation: e.why,
                    optionReadings: Object.fromEntries(e.opts.map((e) => [e, U(e)])),
                  },
                  r = e.cue || e.k,
                  a = U(e.target),
                  i = e.h.replace(new RegExp([...a.replace(/\s/g, "")].join("\\s*")), "＿＿＿"),
                  o = {
                    ...s,
                    q: "문맥과 뜻에 맞는 표현을 고르세요.\n" + r + "\n" + e.j.replace(e.target, "＿＿＿"),
                    _gmStemReading: i,
                    qReading: "",
                    a: e.target,
                    opts: e.opts,
                    _gmMeaningRequired: !0,
                    _gmStage: "문장 적용",
                  },
                  c = e.opts[1],
                  l = {
                    ...o,
                    q: "표시된 부분을 뜻에 맞게 바꾸세요.\n" + r + "\n" + e.j.replace(e.target, "「" + c + "」"),
                    _gmWrong: c,
                    _gmStage: "활용 오류 고치기",
                  },
                  u = d([
                    t,
                    "사전형",
                    "た형",
                    "て형",
                    "ない형",
                    "ます형 어간",
                    "수동형",
                    "사역형",
                    "존경 표현",
                    "겸양 표현",
                    "い형용사 보통형",
                    "な형용사 어간 + な",
                  ]).slice(0, 4);
                return [
                  {
                    ...s,
                    q: "빈칸에 쓸 표현의 형태·접속 방식을 고르세요.\n" + r + "\n" + e.j.replace(e.target, "＿＿＿"),
                    _gmStemReading: i,
                    qReading: "",
                    a: t,
                    opts: u,
                    optionReadings: {},
                    _gmMeaningRequired: !0,
                    _gmStage: "결합 규칙",
                    explanation: n + " · " + e.why,
                  },
                  o,
                  l,
                ];
              }))(e)
          : [];
        if ("conj" === e.kind)
          for (const n of e.items)
            try {
              t.push(G(e, 0, n));
            } catch {}
        else
          for (const n of e.patterns)
            for (const s of [0, 1, 2, 3])
              for (const r of [0, 1, 2])
                try {
                  t.push(Q(e, r, n, s));
                } catch {}
        const n = new Set(),
          s = t.filter((e) => {
            const t = String(e.q) + "|" + String(e.a),
              s = e.opts || [];
            return (
              !(
                4 !== s.length ||
                4 !== new Set(s.map((e) => String(e || "").replace(/\s+/g, ""))).size ||
                !s.includes(e.a) ||
                /undefined|NaN/.test(e.q + e.a + e.full)
              ) &&
              !!("문장 적용" !== e._gmStage || (e.q.includes("＿＿＿") && e._gmStemReading?.includes("＿＿＿"))) &&
              !n.has(t) &&
              (n.add(t), !0)
            );
          });
        return (k.set(e, s), s);
      };

  // ---------------------------------------------------------------- daily limit 20 (daily-20-policy)
  const limit = 20;
  function trimDaily(plan) {
    const selected = new Set();
    for (const kind of ["new", "review"]) {
      const rows = plan.items.filter((row) => row.kind === kind);
      let slots = Math.max(
        0,
        limit -
          rows.reduce(
            (n, row) => n + Number(plan.progress[row.key]?.done || 0),
            0,
          ),
      );
      for (const row of rows)
        if (plan.progress[row.key]?.done > 0) selected.add(row.key);
      for (const row of rows) {
        const progress = plan.progress[row.key];
        const remaining = Math.max(0, progress.total - progress.done);
        if (!remaining || !slots) continue;
        selected.add(row.key);
        slots -= Math.min(slots, remaining);
      }
    }
    plan.items = plan.items.filter((row) => selected.has(row.key));
    plan.dailyLimit = limit;
    plan.done = ["new", "review"].every((kind) => grammarView(plan, kind).done);
    return plan;
  }
  function grammarView(plan, kind) {
    const rows = plan.items.filter((row) => row.kind === kind);
    const answered = rows.reduce(
      (n, row) => n + Number(plan.progress[row.key]?.done || 0),
      0,
    );
    const pending = rows.reduce(
      (n, row) =>
        n +
        Math.max(0, plan.progress[row.key].total - plan.progress[row.key].done),
      0,
    );
    const remaining = Math.min(pending, Math.max(0, limit - answered));
    return {
      assigned: answered + remaining,
      answered,
      remaining,
      done: !remaining,
    };
  }
  // ---------------------------------------------------------------- daily plan (v44, v46:23690-23785)
  const dailyPlan = (() => {
    const o = 20;
    const l = (rows) => [...new Set(rows || [])];
    const d = (v) => content.identity.hash(String(v));
    const p = (key, value) => {
      const raw = JSON.stringify(value);
      if (store.get(key, null) !== raw) store.set(key, raw);
      return value;
    };
  let grammarPlanCache = null;
  function N(e, t, n, s, r) {
    const raw = store.get("jp_grammar_mastery_daily_v3"),
      records = JSON.stringify(t),
      now = Date.now();
    if (
      grammarPlanCache &&
      grammarPlanCache.concepts === e &&
      grammarPlanCache.examples === n &&
      grammarPlanCache.signature === s &&
      grammarPlanCache.date === r &&
      grammarPlanCache.records === records &&
      grammarPlanCache.raw === raw &&
      now >= grammarPlanCache.at &&
      now < grammarPlanCache.expires
    )
      return JSON.parse(raw);
    const a = raw === null ? null : JSON.parse(raw),
      i = a?.date === r,
      c = [],
      u = {},
      h = new Set(),
      g = Date.now(),
      y = [...e.values()].filter((e) => n(e).length),
      f = i && 44 === a.srsPolicy ? l(a.newKeys || []) : [],
      b = (s, r, o = null) => {
        if (h.has(s) || !e.has(s) || !n(e.get(s)).length) return;
        const l = e.get(s),
          d = (t[s] || {}).lastVariant;
        let m = "conj" === l.kind ? "형태 만들기" : "문장 적용" === d ? "활용 오류 고치기" : "문장 적용";
        "new" === r && "connector" === l.kind && (m = "결합 규칙");
        const p = i ? a.items?.find((e) => e.key === s) : null;
        (c.push({ key: s, isNew: "new" === r, kind: r, mode: (o?.done && p?.mode) || m }),
          (u[s] = o
            ? { ...o, total: Math.max(Number(o.done) || 0, Number(o.total) || 1) }
            : { done: 0, correct: 0, total: 1 }),
          h.add(s));
      };
    if (i)
      for (const e of a.items || []) {
        const t = a.progress?.[e.key];
        t?.done && b(e.key, 44 === a.srsPolicy ? e.kind : e.isNew ? "new" : "review", t);
      }
    const w = y
      .filter((e) => t[e.key] && Number(t[e.key].next || 0) <= g)
      .sort(
        (e, n) =>
          Number(t[n.key].lastQuality < 3) - Number(t[e.key].lastQuality < 3) ||
          Number(t[e.key].next || 0) - Number(t[n.key].next || 0) ||
          e.key.localeCompare(n.key),
      );
    for (const e of w) {
      if (h.has(e.key)) continue;
      const t = i ? a.progress?.[e.key] : null;
      b(e.key, "review", t?.done && t.done < t.total ? t : null);
    }
    if (i)
      for (const e of a.items || [])
        !e.isNew || t[e.key] || h.has(e.key) || (f.length < o && !f.includes(e.key) && f.push(e.key));
    const v = y
      .filter((e) => !t[e.key] && !h.has(e.key) && !f.includes(e.key))
      .sort((e, t) => d(r + "|" + e.key).localeCompare(d(r + "|" + t.key)));
    for (; f.length < o && v.length; ) f.push(v.shift().key);
    for (const e of f) (t[e] && !h.has(e)) || b(e, "new");
    const _ = {
      ...(i ? a : {}),
      schema: 47,
      srsPolicy: 44,
      date: r,
      vocabularySignature: s,
      items: c,
      progress: u,
      newKeys: f,
      done: c.every((e) => u[e.key].done >= u[e.key].total),
      createdAt: (i && a.createdAt) || g,
    };
    const result = p("jp_grammar_mastery_daily_v3", trimDaily(_));
    let expires = Infinity;
    for (const row of Object.values(t)) {
      const next = Number(row?.next || 0);
      if (next > now) expires = Math.min(expires, next);
    }
    grammarPlanCache = {
      concepts: e,
      examples: n,
      signature: s,
      date: r,
      records,
      raw: store.get("jp_grammar_mastery_daily_v3"),
      at: now,
      expires,
    };
    return result;
  }
    return N;
  })();
  /** Today's grammar plan (old IROHA_HOME_V17.getGrammar().plan). Day = device local day. */
  const plan = () => dailyPlan(A(), E(), T, j(A()), time.localDay());
  function audit(e = plan()) {
    const t = A();
    const row = (k) => e.progress[k.key];
    return {
      version: 47,
      concepts: t.size,
      conjugation: [...t.values()].filter((x) => "conj" === x.kind).length,
      connectors: [...t.values()].filter((x) => "connector" === x.kind).length,
      targetScore: 550,
      advancedConcepts: _.size,
      newConcepts: e.items.filter((x) => x.isNew).length,
      formQuestions: e.items.filter((x) => "conj" === t.get(x.key)?.kind).reduce((n, x) => n + row(x).total, 0),
      totalQuestions: e.items.reduce((n, x) => n + row(x).total, 0),
      remaining: e.items.reduce((n, x) => n + Math.max(0, row(x).total - row(x).done), 0),
      done: e.done,
    };
  }
  const Z = (e) => !(!e || (!e._gmKey && !String(e.questionId || "").startsWith("gm38:")));
  /** A saved wrong-note grammar row, rebuilt from today's examples (old rehydrateWrongNoteItem patch). */
  function rehydrate(e) {
    if (!Z(e)) return null;
    t.refresh();
    const m = String(e.questionId || "").match(/^gm38:(.*):stage-(\d)(?::|$)/);
    const key = e._gmKey || (m && m[1]);
    if (t.eligible(e) && 552 === e._gmContentVersion && 1 === e._gmFeedbackVersion) return t.annotate(e);
    const c = A().get(key);
    const rows = c ? T(c) : [];
    const hit =
      rows.find((x) => x._gmStage === e._gmStage && x.full === e.full && x.a === e.a) ||
      rows.find((x) => x._gmStage === e._gmStage && x._gmBaseWord === e._gmBaseWord) ||
      rows.find((x) => x._gmStage === e._gmStage) ||
      rows[0];
    return hit ? { ...hit, _gmKey: key, _gmContentVersion: 552, questionId: e.questionId, studyId: e.studyId } : { ...e, _gmUnavailable: true };
  }

  Iroha.grammar = Object.freeze({
    KEYS: Object.freeze({ records: a, daily: i }),
    LIMIT: s,
    concepts: A,
    records: E,
    examples: T,
    allExamples: Y,
    signature: () => j(A()),
    plan,
    view: (kind, e = plan()) => grammarView(e, kind),
    audit,
    grade: R,
    rehydrate,
    isGrammarItem: Z,
    conjugate,
    conjugateAdj,
    buildConjugationPool,
    buildAdjPool,
    unlockedForms,
  });
})();
