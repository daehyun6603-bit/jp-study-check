// 차에서 듣기. Audio only: plays a listening unit question by question, with A–D replay and covered translations.
// Writes only jp_car_repeat_v1 and jp_car_listening_checkpoint_v1, in the old shapes; never SRS, attempts or scores.
// the recorded questions of a run are joined into one MP3 track (app/engines/mp3-track.js) and played by one
// <audio> element, pauses included, so the run goes on with the screen off and the lock screen can pause it.
// Questions without a recording are read by the device voice, which only works while the screen is on;
// with the screen off they are passed over so the recorded ones go on.
(() => {
  "use strict";
  const Iroha = window.Iroha;
  const { store, examReview: E, reading } = Iroha;
  const M = Iroha.mp3Track;
  const $ = (id) => document.getElementById(id);
  const toast = (m, ms) => Iroha.ui.showToast(m, ms);
  const unsaved = () => store.storage.status().unsaved;
  const LABELS = ["A", "B", "C", "D"];
  const GAP_MS = 900, MAX_RESUME = 3600;
  // Time to say each part aloud before moving on: about as long as it took to hear it, plus a second (1.5–8 s).
  const followPause = (ms) => Math.min(8000, Math.max(1500, Math.round((Number(ms) || 0) * 0.9) + 1000));
  const rate = () => Iroha.ui.settings?.listenRate?.() || 0.8;

  // ------------------------------------------------------------------ repeat setting
  const REPEAT_KEY = "jp_car_repeat_v1";
  let memRepeat = null;
  function repeatSetting() {
    if (memRepeat) return memRepeat;
    const v = store.parseJSON(store.get(REPEAT_KEY), null);
    const n = Number(v?.n);
    return { n: Number.isInteger(n) && n >= 1 && n <= 5 ? n : 1, mode: v?.mode === "loop" ? "loop" : "each" };
  }
  function saveRepeat(next) {
    const v = { ...repeatSetting(), ...next };
    try {
      store.set(REPEAT_KEY, JSON.stringify({ n: v.n, mode: v.mode }));
      memRepeat = null;
    } catch (error) {
      console.warn("차에서 듣기 반복 설정 저장", error);
      toast("반복 설정을 저장하지 못했어요. 이번 듣기에만 적용돼요.");
      memRepeat = v;
    }
    if (run && run.rep > v.n) run.rep = v.n;
  }
  const loops = () => repeatSetting().mode === "loop";

  // ------------------------------------------------------------------ checkpoint (old validateCheckpoint, as it was)
  const CP_KEY = "jp_car_listening_checkpoint_v1";
  function validate(root) {
    if (!root || root.version !== 1 || !root.units || typeof root.units !== "object" || Array.isArray(root.units) || Object.keys(root.units).length > 100)
      throw Error("이어 듣기 저장 형식을 확인해 주세요.");
    const idList = (v) => Array.isArray(v) && v.length <= 500 && v.every((x) => typeof x === "string" && x.length > 0 && x.length <= 200) && new Set(v).size === v.length;
    for (const [unit, row] of Object.entries(root.units))
      if (
        !unit || unit.length > 200 || !row || typeof row.questionId !== "string" || !row.questionId || row.questionId.length > 200 ||
        !idList(row.queueIds) || !idList(row.selectedIds) || typeof row.queueEnabled !== "boolean" || typeof row.complete !== "boolean" ||
        !Number.isFinite(row.at) || row.at < 0 ||
        (row.resumeAt !== undefined && (!Number.isFinite(row.resumeAt) || row.resumeAt < 0 || row.resumeAt > MAX_RESUME))
      )
        throw Error("이어 듣기 문항 정보를 확인해 주세요.");
    return root;
  }
  function readCP() {
    const raw = store.get(CP_KEY);
    return raw === null ? { version: 1, units: {} } : validate(JSON.parse(raw));
  }
  let warned = false;
  function persist() {
    if (!run || run.transient || unsaved()) return false;
    try {
      const q = run.questions[run.index];
      if (!q) return false;
      const ids = (list) => [...new Set([...list].map((i) => String(run.questions[i]?.id ?? "")).filter(Boolean))];
      const state = {
        questionId: String(q.id), queueIds: ids(order()), selectedIds: ids(run.queueSelected),
        queueEnabled: true, complete: stage === "complete", resumeAt: Math.min(MAX_RESUME, Math.max(0, Math.round((run.resumeAt || 0) * 1000) / 1000)),
      };
      const root = readCP(), old = Object.hasOwn(root.units, run.unit) ? root.units[run.unit] : null;
      if (old && Object.keys(state).every((k) => JSON.stringify(old[k]) === JSON.stringify(state[k]))) return true;
      const units = Object.fromEntries(Object.entries(root.units).filter(([k]) => k !== run.unit));
      if (Object.keys(units).length >= 100) delete units[Object.entries(units).sort((a, b) => a[1].at - b[1].at)[0][0]];
      Object.defineProperty(units, run.unit, { value: { ...state, at: Date.now() }, enumerable: true, writable: true, configurable: true });
      const next = validate({ version: 1, units });
      store.set(CP_KEY, JSON.stringify(next));
      warned = false;
      return true;
    } catch (error) {
      if (!warned) (warned = true), console.warn("이어 듣기 위치 저장", error);
      return false;
    }
  }
  function savedFor(unit) {
    try {
      const units = readCP().units, row = Object.hasOwn(units, unit.key) ? units[unit.key] : null;
      if (!row) return null;
      const ids = new Map(unit.questions.map((q, i) => [String(q.id), i])), index = ids.get(row.questionId);
      if (!Number.isInteger(index)) return null;
      const map = (items) => items.filter((id) => ids.has(id)).map((id) => ids.get(id));
      const queueIndices = map(row.queueIds), selected = map(row.selectedIds);
      // "번호 고르기" was on when the saved order is exactly the picked numbers (and not every number).
      const pick = row.queueEnabled && selected.length > 0 && queueIndices.length < unit.questions.length &&
        queueIndices.length === selected.length && queueIndices.every((i) => selected.includes(i));
      return { index, queueSelected: selected, pick, complete: row.complete, resumeAt: row.resumeAt ?? 0, at: row.at };
    } catch {
      return null;
    }
  }
  /** Hub button label: "차에서 듣기" or "차에서 듣기 · N번부터". */
  function label(unitKey) {
    const unit = E.inventory().find((u) => u.key === unitKey);
    const saved = unit && savedFor(unit);
    return saved && saved.index > 0 && !saved.complete ? "차에서 듣기 · " + (saved.index + 1) + "번부터" : "차에서 듣기";
  }

  // ------------------------------------------------------------------ run state
  let run = null, stage = "paused", epoch = 0, note = "";
  const sleepers = new Map();
  const isActive = () => !!run && !!document.querySelector("#screen-exam.active .car-player");
  const source = () => run?.questions[run.index] || null;
  /** The numbers this run plays, in order: every number, or the picked ones. */
  function order() {
    if (!run) return [];
    if (run.transient) return run.questions.map((_, i) => i);
    if (run.pick && run.queueSelected.size) return [...run.queueSelected].sort((a, b) => a - b);
    return run.questions.map((_, i) => i);
  }
  function entries(q = source()) {
    if (!q || !Array.isArray(q.choices) || q.choices.length !== 4) return [];
    const rows = q.choices.map((row, index) => {
      const c = typeof row === "string" ? { full: row } : row || {};
      return {
        label: LABELS[index],
        full: String(c.full || c.text || c.label || c.reading || c.tts || "").trim(),
        reading: String(c.reading || c.tts || "").trim(),
        ko: String(c.ko || c.translation || c.meaning || "").trim(),
      };
    });
    return rows.every((r) => r.full || r.reading) ? rows : [];
  }
  function clearDelays() {
    for (const [timer, done] of sleepers) clearTimeout(timer), done(false);
    sleepers.clear();
  }
  const sleep = (ms, t) =>
    new Promise((resolve) => {
      const timer = setTimeout(() => (sleepers.delete(timer), resolve(t === epoch && !!run?.playing)), ms);
      sleepers.set(timer, resolve);
    });

  // ------------------------------------------------------------------ recorded clips
  const clips = new Map(); // ref -> parsed clip | null (not usable)
  const recData = () => Iroha.recordedData || { manifest: [], src: {} };
  const leadSkip = (ref) => (recData().manifest.some((c) => c.ref === ref && c.track === "005" && c.unit === "photo2") ? 1.1 : 0);
  // The same bytes as cloud/runtime.js gives the player: apack/audio-index.json says pack, offset and length;
  // a pack stored with extra bytes in front moves every clip by that many bytes.
  let packIndex = null;
  const packParts = new Map();
  async function packBytes(url) {
    packIndex ||= fetch("./apack/audio-index.json?v=1d11bc8169").then((r) => r.json());
    const all = await packIndex, entry = all[url];
    if (!entry) return null;
    const [name, offset, length] = entry, expected = (all._packs || {})[name], path = "./apack/" + name;
    const range = async (a, b) => {
      const r = await fetch(path, { headers: { Range: "bytes=" + a + "-" + b } });
      if (r.status === 206) return { buf: await r.arrayBuffer(), total: +(/\/(\d+)$/.exec(r.headers.get("Content-Range") || "") || [])[1] || 0 };
      if (!packParts.has(name)) packParts.set(name, r.arrayBuffer());
      const whole = await packParts.get(name);
      return { buf: whole.slice(a, b + 1), total: whole.byteLength };
    };
    const head = await range(0, 9), u = new Uint8Array(head.buf);
    const tag = u[0] === 0x49 && u[1] === 0x44 && u[2] === 0x33 ? 10 + ((u[6] << 21) | (u[7] << 14) | (u[8] << 7) | u[9]) : 0;
    const shift = expected && head.total > expected ? head.total - expected : expected ? 0 : tag;
    const got = await range(offset + shift, offset + shift + length - 1);
    return got.buf.byteLength === length ? got.buf : null;
  }
  async function loadClip(ref) {
    if (clips.has(ref)) return clips.get(ref);
    let clip = null;
    try {
      const url = recData().src[ref], packs = window.IROHA_CLAUDE_AUDIO;
      if (url && packs && !packs.missing(url)) {
        if (!packs.url(url)) await packs.load(url);
        const blobUrl = packs.url(url);
        let buf = null;
        try {
          if (blobUrl) buf = await (await fetch(blobUrl)).arrayBuffer();
        } catch {}
        // If the page may not read blob: addresses, read the same bytes from the pack.
        if (!buf) buf = await packBytes(url);
        if (buf) clip = M.parse(buf);
      }
    } catch (error) {
      console.warn("차에서 듣기 녹음 불러오기", ref, error);
    }
    if (clip) clips.set(ref, clip);
    return clip;
  }
  async function loadClips(indices) {
    const refs = [...new Set(indices.map((i) => run.questions[i]?.audioRef).filter((r) => r && !clips.has(r)))];
    let next = 0;
    const worker = async () => {
      while (next < refs.length) await loadClip(refs[next++]);
    };
    await Promise.all([worker(), worker(), worker()]);
  }
  const clipOf = (qi) => {
    const ref = run.questions[qi]?.audioRef;
    return ref ? clips.get(ref) || null : null;
  };

  // ------------------------------------------------------------------ plan: what plays from here to the end
  /** Items from the current place to the end of the run: {qi, rep, pos, from}. */
  function planItems() {
    const L = order(), { n } = repeatSetting();
    let pos = L.indexOf(run.index);
    if (pos < 0) {
      pos = Math.max(0, L.findIndex((i) => i > run.index));
      run.index = L[pos];
      run.resumeAt = 0;
    }
    const rep0 = Math.min(Math.max(1, run.rep || 1), n), items = [];
    if (loops()) for (let lap = rep0; lap <= n; lap++) for (let p = lap === rep0 ? pos : 0; p < L.length; p++) items.push({ qi: L[p], rep: lap, pos: p });
    else for (let p = pos; p < L.length; p++) for (let r = p === pos ? rep0 : 1; r <= n; r++) items.push({ qi: L[p], rep: r, pos: p });
    if (items.length) items[0].from = run.resumeAt > 0 ? run.resumeAt : 0;
    return items;
  }
  /** Steps: runs of recorded items in one MP3 format become one track; other items are read by the device voice. */
  function planSteps(items) {
    const steps = [];
    items.forEach((item, k) => {
      const clip = clipOf(item.qi), last = steps[steps.length - 1];
      if (clip && last?.kind === "track" && last.key === clip.key) last.to = k;
      else steps.push(clip ? { kind: "track", key: clip.key, from: k, to: k } : { kind: "voice", from: k, to: k });
    });
    return steps;
  }
  const waitReal = (spokeMs) => Math.max(GAP_MS, followPause(spokeMs));

  // ------------------------------------------------------------------ the one player element
  let el = null, trackUrl = "", play = null; // play: {items, steps, si, segs, mode:"run"|"choice", t}
  const SILENT = "data:audio/wav;base64,UklGRrQBAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YZABAACAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICA";
  let unlocked = false, ownPause = false, lastSeg = -1, stallAt = 0, stallTime = -1, watch = 0, errorRetry = false;
  let skippedOff = new Set(); // unrecorded questions passed over while the screen was off
  // iOS: say this page plays media, so the sound goes on with the screen off (Safari 17+; others ignore it).
  function audioSessionPlayback(on) {
    try {
      if (navigator.audioSession) navigator.audioSession.type = on ? "playback" : "auto";
    } catch {}
  }
  /** Silence on the player, looped, started inside a tap: the sound stays on while the recordings load. */
  function keepAlive() {
    const a = player();
    if (!a.paused && a.getAttribute("src") === SILENT) return;
    try {
      a.loop = true;
      a.src = SILENT;
      Promise.resolve(a.play()).then(() => (unlocked = true), () => {});
    } catch {}
  }
  function player() {
    if (el) return el;
    el = new Audio();
    el.preload = "auto";
    el.setAttribute("playsinline", "");
    el.setAttribute("webkit-playsinline", "");
    el.addEventListener("timeupdate", onTime);
    el.addEventListener("ended", onEnded);
    el.addEventListener("pause", onPauseEvent);
    el.addEventListener("play", onPlayEvent);
    el.addEventListener("playing", () => {
      unlocked = true;
      if (Math.abs(el.playbackRate - rate()) > 0.001) el.playbackRate = rate();
    });
    el.addEventListener("error", onError);
    return el;
  }
  function setTrack(parts) {
    const a = player();
    const url = URL.createObjectURL(new Blob(parts, { type: "audio/mpeg" }));
    if (trackUrl) URL.revokeObjectURL(trackUrl);
    trackUrl = url;
    // The looped silence may still be playing: the new source replaces it without a pause, so iOS keeps
    // the sound going with the screen off.
    a.loop = false;
    a.src = url;
    a.defaultPlaybackRate = rate();
    a.playbackRate = rate();
    a.preservesPitch = true;
    a.webkitPreservesPitch = true;
    errorRetry = false;
    lastSeg = -1;
  }
  function silenceMedia() {
    if (!el) return;
    ownPause = !el.paused;
    try {
      el.pause();
    } catch {}
  }
  /** Build the track of step si and start it. Synchronous, so it also runs inside "ended" with the screen off. */
  function startTrack(si) {
    const step = play.steps[si], parts = [], segs = [];
    let t = 0;
    for (let k = step.from; k <= step.to; k++) {
      const item = play.items[k], clip = clipOf(item.qi);
      const from = Math.max(item.from || 0, leadSkip(run.questions[item.qi].audioRef));
      const c = M.cut(clip, from);
      segs.push({ kind: "item", k, t0: t, t1: t + c.seconds, from });
      parts.push(...c.parts);
      t += c.seconds;
      if (k < play.items.length - 1) {
        const s = M.silence(clip, (waitReal((c.seconds * 1000) / rate()) / 1000) * rate());
        segs.push({ kind: "gap", k, t0: t, t1: t + s.seconds });
        parts.push(...s.parts);
        t += s.seconds;
      }
    }
    play.si = si;
    play.segs = segs;
    const first = play.items[step.from];
    if (run.index !== first.qi) (run.selected = null), (run.revealed = false);
    run.index = first.qi;
    run.rep = first.rep;
    stage = "speaking";
    setTrack(parts);
    update();
    const t0 = play.t;
    Promise.resolve(el.play()).catch((error) => {
      if (t0 !== epoch || !run) return;
      console.warn("차에서 듣기 재생 시작", error);
      syncFromTrack();
      run.playing = false;
      stage = document.hidden ? "paused" : "failed";
      update();
    });
    startWatch();
  }
  function currentSeg() {
    if (!play?.segs || !el) return -1;
    const t = el.currentTime || 0, segs = play.segs;
    for (let i = 0; i < segs.length; i++) if (t < segs[i].t1 - 0.001) return i;
    return segs.length - 1;
  }
  /** Move run.index / rep / resumeAt to where the track is now. */
  function syncFromTrack() {
    if (!play || play.mode !== "run") return;
    const step = play.steps[play.si];
    if (step?.kind !== "track" || !play.segs) return;
    const si = currentSeg(), seg = play.segs[si];
    if (!seg) return;
    const item = play.items[seg.k];
    if (seg.kind === "item") {
      run.index = item.qi;
      run.rep = item.rep;
      const at = seg.from + Math.max(0, (el.currentTime || 0) - seg.t0);
      run.resumeAt = at - seg.from > 0.3 ? Math.round(at * 1000) / 1000 : seg.from > 0 ? seg.from : 0;
    } else {
      const nextItem = play.items[seg.k + 1];
      if (nextItem) (run.index = nextItem.qi), (run.rep = nextItem.rep), (run.resumeAt = 0);
    }
  }
  function onTime() {
    if (!play || !run) return;
    stallTime = el.currentTime;
    stallAt = Date.now();
    if (play.mode !== "run") return;
    const si = currentSeg();
    if (si < 0) return;
    if (si !== lastSeg) {
      lastSeg = si;
      const seg = play.segs[si], item = play.items[seg.k];
      if (seg.kind === "item") {
        const moved = run.index !== item.qi || run.rep !== item.rep;
        run.index = item.qi;
        run.rep = item.rep;
        run.resumeAt = 0;
        stage = "speaking";
        if (moved) (run.selected = null), (run.revealed = false);
        mediaInfo();
      } else {
        const nextItem = play.items[seg.k + 1];
        stage = nextItem && nextItem.qi === item.qi ? "repeat-gap" : "gap";
      }
      update();
    } else paintProgress();
  }
  function onEnded() {
    if (!play || !run) return;
    if (play.mode === "choice") {
      play = null;
      stage = "choice-paused";
      return update();
    }
    nextStep(play.si + 1);
  }
  function nextStep(si) {
    if (!play || !run) return;
    if (si >= play.steps.length) return finishRun();
    const step = play.steps[si];
    if (step.kind === "track") return startTrack(si);
    voiceStep(si);
  }
  function finishRun() {
    play = null;
    run.playing = false;
    run.resumeAt = 0;
    stage = "complete";
    stopWatch();
    mediaState();
    update();
  }
  function onPauseEvent() {
    if (ownPause) return void (ownPause = false);
    // A pause left over from swapping the source while playing: it is already playing again.
    if (!el.paused) return;
    if (!run || !play || el.ended || !trackUrl || el.getAttribute("src") !== trackUrl) return;
    // Paused from outside: the lock screen, headphones, a call.
    if (play.mode === "choice") {
      play = null;
      stage = "choice-paused";
      return update();
    }
    syncFromTrack();
    run.playing = false;
    epoch++;
    clearDelays();
    stage = "paused";
    stopWatch();
    mediaState();
    update();
  }
  function onPlayEvent() {
    if (!run || run.playing || !play || play.mode !== "run") return;
    // Played again from outside (lock screen) on the same track.
    run.playing = true;
    play.t = ++epoch;
    stage = "speaking";
    startWatch();
    mediaState();
    update();
  }
  function onError() {
    if (!play || !run || !el.getAttribute("src")) return;
    const at = el.currentTime || 0;
    if (!errorRetry) {
      errorRetry = true;
      try {
        el.src = trackUrl;
        el.currentTime = at;
        el.playbackRate = rate();
        Promise.resolve(el.play()).catch(() => {});
        return;
      } catch {}
    }
    console.warn("차에서 듣기 재생 오류", el.error);
    if (play.mode === "choice") {
      play = null;
      stage = "failed-choice";
      return update();
    }
    syncFromTrack();
    run.playing = false;
    play = null;
    stage = "failed";
    update();
  }
  function startWatch() {
    stopWatch();
    stallAt = Date.now();
    stallTime = -1;
    watch = setInterval(() => {
      if (!run || !play || !el || el.paused || document.hidden) return;
      if (Date.now() - stallAt > 15000) {
        stallAt = Date.now();
        // Nudge once; if it still does not move, say so.
        if (stallTime === el.currentTime) {
          Promise.resolve(el.play()).catch(() => {});
          setTimeout(() => {
            if (run && play && stallTime === el.currentTime && !el.paused && !document.hidden) {
              syncFromTrack();
              silenceMedia();
              run.playing = false;
              play = null;
              stage = "failed";
              update();
            }
          }, 5000);
        }
      }
    }, 3000);
  }
  function stopWatch() {
    clearInterval(watch);
    watch = 0;
  }

  // ------------------------------------------------------------------ device voice (questions without a recording)
  function speechRows(q) {
    if (q?.choices?.length && !q.kind)
      return q.choices
        .map((c, i) => (["いちばん", "にばん", "さんばん", "よんばん"][i] || String(i + 1)) + "。" + (c.reading || c.full || c.tts || ""))
        .filter((row) => row.trim().length > 3);
    const full = q?.tts || q?.reading || q?.full || "";
    return full.trim() ? [full] : [];
  }
  async function voiceStep(si) {
    if (document.hidden) return skipHiddenVoice(si);
    const t = play.t, step = play.steps[si];
    play.si = si;
    play.segs = null;
    silenceMedia();
    for (let k = step.from; k <= step.to; k++) {
      const item = play.items[k];
      run.index = item.qi;
      run.rep = item.rep;
      run.resumeAt = 0;
      run.selected = null;
      run.revealed = false;
      stage = "speaking";
      mediaInfo();
      update();
      if (document.hidden) return stopForScreen(t);
      let spoke = 0, result = { ok: true };
      try {
        const rows = speechRows(run.questions[item.qi]);
        if (!rows.length) throw Error("읽을 수 있는 문제 음성이 없어요.");
        for (let i = 0; i < rows.length; i++) {
          const from = Date.now();
          result = await Iroha.audio.media.speak(rows[i], rate());
          spoke = Date.now() - from;
          if (t !== epoch || !run?.playing) return;
          if (result?.ok === false) break;
          if (i < rows.length - 1 && !(await sleep(followPause(spoke), t))) return;
        }
      } catch (error) {
        console.warn("차에서 듣기 기기 음성", error);
        result = { ok: false };
      }
      if (t !== epoch || !run?.playing) return;
      if (result?.ok === false) {
        if (document.hidden || result.reason === "hidden") return stopForScreen(t);
        run.playing = false;
        play = null;
        stage = "failed";
        return update();
      }
      if (k < play.items.length - 1) {
        const nextItem = play.items[k + 1];
        stage = nextItem.qi === item.qi ? "repeat-gap" : "gap";
        update();
        if (!(await sleep(waitReal(spoke), t))) return;
      }
    }
    if (t === epoch && run?.playing) nextStep(si + 1);
  }
  /** Screen off when an unrecorded question comes up: pass it over and go on to the next recorded one. */
  function skipHiddenVoice(si) {
    const step = play.steps[si];
    for (let k = step.from; k <= step.to; k++) skippedOff.add(play.items[k].qi);
    note = "화면이 꺼져 있어서 녹음이 없는 " + [...skippedOff].sort((a, b) => a - b).map((i) => i + 1).join("·") + "번은 건너뛰었어요.";
    play.si = si;
    play.segs = null;
    nextStep(si + 1);
  }
  function stopForScreen(t) {
    if (t !== epoch || !run) return;
    run.playing = false;
    play = null;
    stage = "paused";
    note = "녹음이 없는 " + (run.index + 1) + "번은 기기 음성이라 화면이 꺼지면 멈춰요.";
    mediaState();
    update();
  }

  // ------------------------------------------------------------------ controls
  function invalidate() {
    epoch++;
    clearDelays();
    stopWatch();
    silenceMedia();
    play = null;
    try {
      Iroha.recorded?.stop(false);
      Iroha.audio.stop();
    } catch (error) {
      console.warn("차에서 듣기 음성 중지", error);
    }
  }
  async function begin() {
    if (!run) return;
    const t = ++epoch;
    clearDelays();
    note = "";
    skippedOff = new Set();
    run.playing = true;
    const L = order(), missing = L.some((i) => run.questions[i]?.audioRef && !clips.has(run.questions[i].audioRef));
    // The element is started inside the tap: iOS then lets the same element play later without another tap
    // (after the recordings load, and from one track to the next with the screen off).
    // A looped silence keeps it playing while the recordings load, so turning the screen off right after the tap
    // does not stop the run before it starts.
    audioSessionPlayback(true);
    keepAlive();
    if (missing) {
      stage = "loading";
      update();
      await loadClips(L);
      if (t !== epoch || !run?.playing) return;
    }
    const items = planItems();
    if (!items.length) return finishRun();
    play = { items, steps: planSteps(items), si: 0, segs: null, mode: "run", t };
    stage = "speaking";
    mediaInfo();
    mediaState();
    update();
    nextStep(0);
  }
  function resume() {
    if (!run || !isActive()) return;
    if (stage === "complete") {
      run.index = order()[0] ?? 0;
      run.rep = 1;
      run.resumeAt = 0;
    }
    if (!run.rep) run.rep = 1;
    run.selected = null;
    run.revealed = false;
    begin();
  }
  function pause() {
    if (!run) return;
    if (stage === "choice-speaking") {
      invalidate();
      stage = "choice-paused";
      return update();
    }
    if (!run.playing && stage !== "loading") return;
    syncFromTrack();
    run.playing = false;
    invalidate();
    stage = "paused";
    mediaState();
    update();
  }
  /** Settings or numbers changed: carry on from the same place with the new plan. */
  function replan() {
    if (!run) return;
    if (run.playing) {
      syncFromTrack();
      invalidate();
      begin();
    } else update();
  }
  function neighbor(step) {
    const L = order(), p = L.indexOf(run.index);
    if (p < 0) return step > 0 ? L.find((i) => i > run.index) ?? -1 : [...L].reverse().find((i) => i < run.index) ?? -1;
    return L[p + step] ?? -1;
  }
  function jump(step) {
    if (!run) return;
    const nx = neighbor(step);
    if (nx < 0) return;
    const was = run.playing;
    syncFromTrack();
    invalidate();
    run.index = nx;
    run.resumeAt = 0;
    run.selected = null;
    run.revealed = false;
    if (!loops()) run.rep = 1;
    if (was) return begin();
    stage = "paused";
    update();
  }
  function restart() {
    if (!run) return;
    const was = run.playing;
    invalidate();
    run.index = order()[0] ?? 0;
    run.rep = 1;
    run.resumeAt = 0;
    run.selected = null;
    run.revealed = false;
    if (was) return begin();
    run.playing = false;
    stage = "paused";
    update();
  }
  async function playChoice(i) {
    const options = entries();
    if (!run || !isActive() || !options[i]) return;
    if (run.playing) syncFromTrack();
    run.playing = false;
    invalidate();
    if (run.selected !== i) run.revealed = false;
    run.selected = i;
    stage = "choice-speaking";
    mediaState();
    update();
    const t = epoch, q = source(), c = options[i];
    const range = q.audioChoiceRanges?.[i];
    if (q.audioRef && range) {
      player();
      const clip = clips.get(q.audioRef) || (await loadClip(q.audioRef));
      if (t !== epoch) return;
      if (clip) {
        const part = M.cut(clip, range.start, range.end);
        play = { mode: "choice", t, segs: null, items: [], steps: [] };
        setTrack(part.parts);
        Promise.resolve(el.play()).catch(() => {
          if (t !== epoch) return;
          play = null;
          stage = "failed-choice";
          update();
        });
        return;
      }
    }
    let result = { ok: true };
    try {
      const text = c.reading || c.full;
      if (!text) throw Error("이 선택지에 읽을 일본어 문장이 없어요.");
      result = await Iroha.audio.media.speak(text, rate());
    } catch (error) {
      console.warn("차에서 듣기 선택지 재생 오류", error);
      result = { ok: false };
    }
    if (t !== epoch || !run || run.selected !== i) return;
    stage = result?.ok === false ? "failed-choice" : "choice-paused";
    update();
  }

  // ------------------------------------------------------------------ lock screen
  const session = () => ("mediaSession" in navigator ? navigator.mediaSession : null);
  function mediaInfo() {
    const ms = session();
    if (!ms || !run || typeof MediaMetadata !== "function") return;
    try {
      const where = run.transient ? (run.origins[run.index] || "") : run.title || "";
      ms.metadata = new MediaMetadata({ title: run.index + 1 + "번 문제", artist: where, album: "차에서 듣기" });
    } catch {}
  }
  function mediaState() {
    const ms = session();
    if (!ms) return;
    try {
      ms.playbackState = run?.playing ? "playing" : run ? "paused" : "none";
    } catch {}
  }
  function mediaHandlers(on) {
    const ms = session();
    if (!ms) return;
    const set = (name, fn) => {
      try {
        ms.setActionHandler(name, on ? fn : null);
      } catch {}
    };
    set("play", () => run && !run.playing && (play?.mode === "run" && el?.getAttribute("src") ? el.play() : resume()));
    set("pause", () => pause());
    set("nexttrack", () => jump(1));
    set("previoustrack", () => jump(-1));
  }

  // ------------------------------------------------------------------ view
  const ICON = {
    prev: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 5v14M19 5.5v13L9.5 12z" fill="currentColor" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/></svg>',
    next: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M17 5v14M5 5.5v13l9.5-6.5z" fill="currentColor" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/></svg>',
    play: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5.5v13L18.5 12z" fill="currentColor" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/></svg>',
    pause: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5v14M16 5v14" stroke="currentColor" stroke-width="3.5" stroke-linecap="round"/></svg>',
  };
  function lapText() {
    const { n } = repeatSetting();
    if (n < 2) return "";
    return loops() ? run.rep + " / " + n + "바퀴" : run.rep + " / " + n + "번째";
  }
  function statusText() {
    const lap = lapText(), withLap = (s) => (lap ? s + " · " + lap : s);
    switch (stage) {
      case "loading": return "녹음 준비 중";
      case "speaking": return withLap("듣는 중");
      case "gap": return withLap("다음 문제 전에 잠깐 쉬어요");
      case "repeat-gap": return withLap("같은 문제를 한 번 더 들어요");
      case "choice-speaking": return (LABELS[run.selected] || "") + " 선택지 듣는 중";
      case "complete": return "끝까지 다 들었어요";
      case "failed": return "재생이 멈췄어요. 재생 버튼을 다시 눌러 주세요.";
      case "failed-choice": return "선택지를 재생하지 못했어요. 다시 눌러 주세요.";
      default: return run.resumeAt > 0 ? "일시정지 · 누르면 이어서 들어요" : "일시정지";
    }
  }
  function repeatHelp() {
    const { n, mode } = repeatSetting();
    if (n === 1) return "한 번씩 듣고 다음 문제로 넘어가요.";
    return mode === "each"
      ? "한 문제를 " + n + "번 듣고 다음 문제로 넘어가요. 1번 ×" + n + " → 2번 ×" + n + " …"
      : "처음부터 끝까지 다 듣고 다시 처음으로, " + n + "바퀴 들어요.";
  }
  function voiceNote() {
    const L = order(), count = L.filter((i) => !run.questions[i]?.audioRef).length;
    return count ? "녹음이 없는 " + count + "문제는 기기 음성으로 읽어요. 화면이 꺼져 있으면 이 문제들은 건너뛰어요." : "";
  }
  function render() {
    const el2 = $("screen-exam");
    if (!el2 || !run) return;
    const total = run.questions.length;
    el2.innerHTML =
      window.IROHA_STUDY_MARKUP.head({ back: 'data-car="exit"', backLabel: run.transient ? "결과 화면으로" : "단원 화면으로", title: "차에서 듣기", sub: run.title || "" }) +
      '<main class="car-player" aria-label="차에서 듣기">' +
      '<section class="card car-now">' +
      '<p class="car-where" id="carWhere"></p>' +
      '<p class="car-num"><strong id="carNum"></strong><span id="carTotal"></span></p>' +
      '<p class="car-status" id="carStatus" role="status"></p>' +
      '<div class="progress-bar car-bar" aria-hidden="true"><i id="carBar"></i></div>' +
      '<div class="car-transport">' +
      '<button type="button" class="car-skip" id="carPrev" data-car="prev" aria-label="이전 문제">' + ICON.prev + "<span>이전</span></button>" +
      '<button type="button" class="car-play" id="carToggle" data-car="toggle"></button>' +
      '<button type="button" class="car-skip" id="carNext" data-car="next" aria-label="다음 문제">' + ICON.next + "<span>다음</span></button>" +
      "</div>" +
      '<p class="car-note" id="carNote" hidden></p>' +
      "</section>" +
      '<section class="card car-set" aria-label="듣기 설정">' +
      '<div class="car-row"><span>반복</span><div class="car-seg">' + [1, 2, 3, 4, 5].map((k) => '<button type="button" data-car="repeat-n" data-n="' + k + '">' + k + "번</button>").join("") + "</div></div>" +
      '<div class="car-row" id="carModeRow"><span>순서</span><div class="car-seg"><button type="button" data-car="repeat-mode" data-mode="each">한 문제씩</button><button type="button" data-car="repeat-mode" data-mode="loop">전체 바퀴</button></div></div>' +
      '<p id="carRepeatHelp" class="car-help"></p>' +
      (run.transient
        ? ""
        : '<div class="car-row"><span>범위</span><div class="car-seg"><button type="button" data-car="scope" data-scope="all">전체 ' + total + "문제</button>" +
          '<button type="button" data-car="scope" data-scope="pick">번호 고르기</button></div></div>' +
          '<div id="carPick" class="car-pick" hidden><div class="car-numbers" role="group" aria-label="들을 번호">' +
          run.questions.map((q, i) => '<button type="button" data-car="num" data-i="' + i + '">' + (i + 1) + "</button>").join("") +
          '</div><p id="carPickHelp" class="car-help"></p></div>') +
      '<p id="carVoiceNote" class="car-help" hidden></p>' +
      '<button type="button" class="btn-text car-restart" data-car="restart">처음 번호부터 다시</button>' +
      "</section>" +
      '<section class="card car-choices" id="carChoices" hidden><h3 class="car-sub">선택지 다시 듣기</h3>' +
      '<div id="carChoiceButtons" class="car-choice-grid" role="group" aria-label="선택지 다시 듣기"></div>' +
      '<div id="carChoiceDetail" class="car-detail" hidden><p id="carJapanese" lang="ja"></p><p id="carReading" class="car-reading" lang="ja" hidden></p>' +
      '<button type="button" id="carReveal" data-car="reveal" class="car-translation" aria-expanded="false"><span id="carMeaning"></span></button></div>' +
      "</section></main>";
    update();
  }
  function paintProgress() {
    const bar = $("carBar");
    if (!bar || !run) return;
    const L = order(), { n } = repeatSetting(), p = Math.max(0, L.indexOf(run.index));
    let frac = 0;
    if (play?.mode === "run" && play.segs && el && !el.paused) {
      const seg = play.segs[currentSeg()];
      if (seg?.kind === "item" && seg.t1 > seg.t0) frac = Math.min(1, Math.max(0, (el.currentTime - seg.t0) / (seg.t1 - seg.t0)));
      else if (seg?.kind === "gap") frac = 1;
    }
    const rep = Math.min(run.rep || 1, n), totalUnits = L.length * n;
    const done = stage === "complete" ? totalUnits : loops() ? (rep - 1) * L.length + p + frac : p * n + (rep - 1) + frac;
    bar.style.width = Math.round((1000 * done) / Math.max(1, totalUnits)) / 10 + "%";
  }
  function update() {
    if (!isActive()) return;
    const L = order(), p = L.indexOf(run.index);
    const picked = !run.transient && run.pick && run.queueSelected.size;
    $("carWhere").textContent = run.transient
      ? (run.origins[run.index] || "") + " · " + (source()?.sourceNo ?? source()?.id ?? "") + "번"
      : picked ? "고른 " + L.length + "문제 중 " + (p + 1) + "번째" : "";
    $("carWhere").hidden = !$("carWhere").textContent;
    $("carNum").textContent = String(run.index + 1);
    $("carTotal").textContent = " / " + run.questions.length;
    $("carStatus").textContent = statusText();
    const busy = run.playing || stage === "choice-speaking" || stage === "loading";
    const toggle = $("carToggle");
    toggle.innerHTML = (busy ? ICON.pause : ICON.play) + "<span>" + (busy ? "멈춤" : stage === "complete" ? "처음부터" : run.resumeAt > 0 ? "이어 듣기" : "재생") + "</span>";
    toggle.setAttribute("aria-label", busy ? "멈춤" : "재생");
    toggle.classList.toggle("is-playing", busy);
    $("carPrev").disabled = neighbor(-1) < 0;
    $("carNext").disabled = neighbor(1) < 0;
    $("carNote").textContent = note;
    $("carNote").hidden = !note;
    const rp = repeatSetting();
    for (const b of document.querySelectorAll('#screen-exam [data-car="repeat-n"]')) b.setAttribute("aria-pressed", String(Number(b.dataset.n) === rp.n));
    for (const b of document.querySelectorAll('#screen-exam [data-car="repeat-mode"]')) b.setAttribute("aria-pressed", String(b.dataset.mode === rp.mode));
    $("carModeRow").hidden = rp.n === 1;
    $("carRepeatHelp").textContent = repeatHelp();
    if (!run.transient) {
      for (const b of document.querySelectorAll('#screen-exam [data-car="scope"]')) b.setAttribute("aria-pressed", String((b.dataset.scope === "pick") === !!run.pick));
      $("carPick").hidden = !run.pick;
      for (const b of document.querySelectorAll('#screen-exam [data-car="num"]')) b.setAttribute("aria-pressed", String(run.queueSelected.has(Number(b.dataset.i))));
      $("carPickHelp").textContent = run.queueSelected.size
        ? "고른 번호 " + run.queueSelected.size + "개만 순서대로 들어요."
        : "들을 번호를 눌러 주세요. 고르지 않으면 전체를 들어요.";
    }
    const vn = voiceNote();
    $("carVoiceNote").textContent = vn;
    $("carVoiceNote").hidden = !vn;
    paintProgress();
    persist();
    updateChoices();
  }
  function updateChoices() {
    const options = entries(), box = $("carChoices"), grid = $("carChoiceButtons"), detail = $("carChoiceDetail");
    box.hidden = !options.length;
    if (!options.length) return (detail.hidden = true), grid.replaceChildren();
    if (grid.dataset.q !== String(run.index)) {
      grid.innerHTML = options.map((o, i) => '<button type="button" data-car="choice" data-choice-index="' + i + '" aria-label="' + o.label + ' 선택지 다시 듣기">' + o.label + "</button>").join("");
      grid.dataset.q = String(run.index);
    }
    for (const b of grid.children) b.setAttribute("aria-pressed", String(Number(b.dataset.choiceIndex) === run.selected));
    const c = run.selected === null ? null : options[run.selected];
    detail.hidden = !c;
    if (!c) return;
    $("carJapanese").textContent = c.label + ". " + (c.full || c.reading || "일본어 문장이 없어요.");
    const r = $("carReading");
    r.textContent = c.reading !== c.full ? c.reading : "";
    r.hidden = !r.textContent;
    const m = $("carMeaning");
    m.textContent = !c.ko ? "한국어 해석이 없어요." : run.revealed ? c.ko : "해석 보기";
    m.classList.toggle("masked", !!c.ko && !run.revealed);
    $("carReveal").disabled = !c.ko;
    $("carReveal").setAttribute("aria-expanded", String(!!run.revealed));
  }

  // ------------------------------------------------------------------ open / leave
  function exit() {
    if (run) syncFromTrack(), persist();
    invalidate();
    if (el) {
      el.removeAttribute("src");
      try {
        el.load();
      } catch {}
    }
    if (trackUrl) URL.revokeObjectURL(trackUrl);
    trackUrl = "";
    mediaHandlers(false);
    audioSessionPlayback(false);
    const ms = session();
    if (ms) {
      try {
        ms.metadata = null;
        ms.playbackState = "none";
      } catch {}
    }
    run = null;
    stage = "paused";
    note = "";
  }
  function openRun(state, complete) {
    exit();
    run = { ...state, rep: 1 };
    stage = complete ? "complete" : "paused";
    for (const s of document.querySelectorAll(".screen")) s.classList.toggle("active", s.id === "screen-exam");
    document.body.dataset.screen = "screen-exam";
    mediaHandlers(true);
    audioSessionPlayback(true);
    render();
    resume();
  }
  /** Start the listening unit from where it was left. */
  function start(unitKey) {
    if (unsaved()) return toast("미저장 기록을 먼저 확인해 주세요."), false;
    const unit = E.inventory().find((u) => u.key === unitKey && u.section === "listening");
    if (!unit?.questions?.length) return toast("현재 단원에 들을 청해 문제가 없어요."), false;
    const saved = savedFor(unit);
    openRun(
      {
        unit: unit.key, title: unit.title, questions: unit.questions.slice(), index: saved?.index ?? 0, playing: false,
        selected: null, revealed: false, queueEnabled: true, pick: !!saved?.pick,
        queueSelected: new Set(saved?.queueSelected ?? []), resumeAt: saved?.resumeAt ?? 0,
      },
      saved?.complete,
    );
    return true;
  }
  /** "틀린 문제 N개 듣기": a one-off run over [{unit, id}] (old mountWrongButton). */
  function startWrong(rows) {
    const units = new Map(E.inventory().filter((u) => u.section === "listening").map((u) => [u.key, u]));
    const used = new Set();
    const queue = rows.flatMap((r) => {
      const unit = units.get(r.unit), q = unit?.questions.find((x) => String(x.id) === String(r.id)), key = r.unit + ":" + r.id;
      if (!q || used.has(key)) return [];
      used.add(key);
      return [{ q, title: unit.title }];
    });
    if (!queue.length) return false;
    openRun({
      transient: true, title: "틀린 문제 듣기", index: 0, questions: queue.map((x) => x.q), origins: queue.map((x) => x.title),
      playing: false, selected: null, revealed: false, queueEnabled: true, pick: false, queueSelected: new Set(), resumeAt: 0,
    });
    return true;
  }
  /** Back goes to the screen that opened the run: the unit screen, or the result card that offered "틀린 문제 듣기". */
  function leave() {
    const transient = !!run?.transient;
    const unit = transient ? null : run?.unit;
    exit();
    if (unit) Iroha.ui.exam.openHub("listening", unit);
    else if (transient && Iroha.ui.exam?.session?.()) Iroha.ui.exam.render();
    else Iroha.ui.home.go("screen-zen");
  }

  function install() {
    const root = $("screen-exam");
    if (!root) return;
    root.addEventListener("click", (e) => {
      const b = e.target.closest("[data-car]");
      if (!b || b.disabled || !run) return;
      switch (b.dataset.car) {
        case "toggle": return run.playing || stage === "choice-speaking" || stage === "loading" ? pause() : resume();
        case "prev": return jump(-1);
        case "next": return jump(1);
        case "choice": return playChoice(Number(b.dataset.choiceIndex));
        case "reveal":
          if (run.selected !== null && entries()[run.selected]?.ko) (run.revealed = !run.revealed), updateChoices();
          return;
        case "restart": return restart();
        case "repeat-n":
          saveRepeat({ n: Number(b.dataset.n) });
          if (!run.playing && stage === "complete") run.rep = 1;
          return replan();
        case "repeat-mode":
          saveRepeat({ mode: b.dataset.mode === "loop" ? "loop" : "each" });
          run.rep = Math.min(run.rep || 1, repeatSetting().n);
          return replan();
        case "scope":
          run.pick = b.dataset.scope === "pick";
          return replan();
        case "num": {
          const i = Number(b.dataset.i);
          if (!Number.isInteger(i) || i < 0 || i >= run.questions.length) return;
          run.queueSelected.has(i) ? run.queueSelected.delete(i) : run.queueSelected.add(i);
          return replan();
        }
        case "exit": return leave();
      }
    });
    // Leaving the player any other way (home, another screen) saves the place and stops the sound.
    new MutationObserver(() => run && !isActive() && exit()).observe(root, { childList: true, attributes: true, attributeFilter: ["class"] });
    // The screen turning off no longer pauses: the track keeps playing. Coming back repaints the place.
    document.addEventListener("visibilitychange", () => !document.hidden && run && isActive() && (syncFromTrack(), update()), true);
    window.addEventListener("pagehide", () => run && (syncFromTrack(), persist()), true);
  }
  Iroha.ui.car = Object.freeze({
    install, start, startWrong, label, exit, pause, resume, validate,
    state: () => (run ? { unit: run.unit, index: run.index, total: run.questions.length, playing: run.playing, stage, selected: run.selected, revealed: run.revealed, rep: run.rep, order: order(), pick: !!run.pick, queueSelected: [...run.queueSelected], resumeAt: run.resumeAt } : null),
  });
})();
