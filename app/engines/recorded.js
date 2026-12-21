// Recorded JPT audio (old jpt-recorded-audio-20261111): binds the manifest and the text corrections onto the
// shared exam question objects, then plays clips from the apack packs through IROHA_CLAUDE_AUDIO.
// A missing clip falls back to the device voice, as before.
(() => {
  "use strict";
  const Iroha = window.Iroha;
  const data = Iroha.recordedData || { manifest: [], corrections: [], src: {} };
  const unitOf = (key) => Iroha.content.unit(key);
  const findQ = (unitKey, id) => unitOf(unitKey)?.questions.find((row) => Number(row.id) === Number(id)) || null;

  // ------------------------------------------------------------------ binding (jpt:672-692)
  const problems = [];
  (function bind() {
    const threeBlank = findQ("listening-expression039", 7);
    if (
      threeBlank &&
      JSON.stringify(threeBlank.answers) === '[["電車","でんしゃ"],["電車","でんしゃ"],["来ない","こない"]]' &&
      !threeBlank.distractors?.length
    )
      threeBlank.distractors = [
        [["バス", "バス"], ["バス", "バス"], ["来ない", "こない"]],
        [["電車", "でんしゃ"], ["電車", "でんしゃ"], ["動かない", "うごかない"]],
        [["電車", "でんしゃ"], ["電車", "でんしゃ"], ["止まらない", "とまらない"]],
      ];
    for (const clip of data.manifest) {
      const q = findQ(clip.unit, clip.id);
      if (!q) {
        problems.push("원음 문항을 찾지 못했어요: " + clip.unit + ":" + clip.id);
        continue;
      }
      q.audioRef = clip.ref;
      q.audioChoiceRanges = clip.choices || null;
      q.sourceTrack = clip.track;
      q.sourceType = q.sourceType ? q.sourceType.replace("synthesized", "recorded") : "textbook-exercise-with-recorded-audio";
    }
    for (const change of data.corrections) {
      const q = findQ(change.unit, change.id);
      if (!q) {
        problems.push("원음 문구를 확인해 주세요: " + change.unit + ":" + change.id);
        continue;
      }
      Object.assign(q, change.patch || {});
      for (const [index, patch] of Object.entries(change.choices || {})) Object.assign(q.choices[index], patch);
      q.audioTextRevision = 1;
    }
    // 033 #1-15 (old iroha-audio-033-binding): ref by sourceNo or id.
    for (const q of unitOf("listening-question033")?.questions || []) {
      const n = Number(q.sourceNo || q.id);
      if (n >= 1 && n <= 15) {
        q.audioRef = "jpt-audio-033-" + String(n).padStart(2, "0");
        q.sourceTrack = "033";
        q.sourceType = q.sourceType ? q.sourceType.replace("synthesized", "recorded") : "textbook-exercise-with-recorded-audio";
      }
    }
    if (problems.length) console.warn("원음 연결 확인", problems);
  })();

  const clipsByRef = new Map(data.manifest.map((clip) => [clip.ref, clip]));
  const leadSkip = new Map(data.manifest.filter((c) => c.track === "005" && c.unit === "photo2").map((c) => [c.ref, 1.1]));
  const has = (ref) => !!data.src[ref];

  // ------------------------------------------------------------------ player (jpt:755-930)
  let player = null, currentRef = "", objectURL = "", pending = null, epoch = 0, segment = null;
  let studyPlayback = null, studyResume = null, watch = 0, lastTime = 0, lastMove = 0, releaseControl = null;
  const rate = () => Iroha.ui?.settings?.listenRate?.() || 0.8;
  const toast = (m, ms) => Iroha.ui?.showToast?.(m, ms);

  function finish(result) {
    clearInterval(watch);
    watch = 0;
    releaseControl?.();
    releaseControl = null;
    const p = pending;
    pending = null;
    studyPlayback = null;
    p?.(result);
  }
  function holdControl(control) {
    if (!control) return null;
    control.classList.add("is-playing");
    control.setAttribute("aria-pressed", "true");
    return () => {
      control.classList.remove("is-playing");
      control.removeAttribute("aria-pressed");
    };
  }
  function stop(interrupted = document.hidden) {
    let saved = false;
    if (interrupted && studyPlayback && player && studyPlayback.ref === currentRef) {
      const at = player.currentTime || 0, begin = leadSkip.get(currentRef) || 0;
      if (at > begin + 0.05 && (!player.duration || at < player.duration)) {
        studyResume = { ...studyPlayback, at };
        if (studyPlayback.control) studyPlayback.control.textContent = "이어서 듣기";
        saved = true;
      }
    }
    epoch++;
    if (player) {
      try {
        player.pause();
        player.currentTime = 0;
      } catch {}
    }
    if (pending) finish({ ok: false, reason: saved ? "interrupted" : "stopped", source: "recorded" });
  }
  function release(interrupted = document.hidden) {
    stop(interrupted);
    if (player) player.removeAttribute("src");
    objectURL = "";
    currentRef = "";
  }
  function questionFor(ref) {
    for (const unit of Iroha.content.units || [])
      for (const q of unit.questions || []) if (q.audioRef === ref) return q;
    return null;
  }
  function speakInstead(ref, choiceIndex) {
    const q = questionFor(ref);
    let text = "";
    if (q && Array.isArray(q.choices)) {
      const line = (c) => c?.tts || c?.full || c?.reading || "";
      text = Number.isInteger(choiceIndex) ? line(q.choices[choiceIndex]) : q.choices.map(line).filter(Boolean).join("。 ") + "。";
    }
    if (!text && q) text = q.tts || q.full || q.reading || "";
    if (!text) {
      toast("이 문항의 원음이 없어요.", 3000);
      return Promise.resolve({ ok: false, reason: "missing-recording" });
    }
    return Promise.resolve(Iroha.audio.media.speak(text, rate())).then((r) => ({ ok: true, ...(r || {}), source: "device-voice" }));
  }
  async function play(ref, range = null, { resumeAt = 0, control = null, study = null, choiceIndex = null } = {}) {
    const url = data.src[ref];
    const packs = window.IROHA_CLAUDE_AUDIO;
    if (!url || !packs || packs.missing(url)) return speakInstead(ref, choiceIndex);
    if (!packs.ready(url)) {
      try {
        await packs.load(url);
      } catch {}
      if (packs.missing(url) || !packs.url(url)) return speakInstead(ref, choiceIndex);
    }
    if (document.hidden) return { ok: false, reason: "hidden", source: "recorded" };
    try {
      window.app?.stopAllAudio?.();
    } catch {}
    Iroha.audio.stop?.();
    stop(false);
    const token = ++epoch;
    if (!player) {
      player = new Audio();
      player.preload = "none";
    }
    // The blob URL belongs to the pack cache (cloud/runtime.js); it is never revoked here. Revoking it broke every
    // later play of the same clip (이전 문제, 다시 듣기, 2바퀴째) with "원음을 재생하지 못했어요".
    const blob = packs.url(url);
    if (currentRef !== ref || objectURL !== blob) {
      objectURL = blob;
      player.src = blob;
      currentRef = ref;
    }
    player.playbackRate = rate();
    const r = range && Number.isFinite(range.start) && Number.isFinite(range.end) && range.start >= 0 && range.end > range.start ? range : null;
    segment = r ? { start: r.start, end: r.end } : null;
    const beginning = segment?.start ?? leadSkip.get(ref) ?? 0;
    const end = segment?.end || 0;
    const seek = () => {
      const limit = end || player.duration || Infinity;
      try {
        player.currentTime = resumeAt > beginning && resumeAt < limit ? resumeAt : beginning;
      } catch {}
    };
    return new Promise((resolve) => {
      pending = resolve;
      studyPlayback = study;
      releaseControl = holdControl(control);
      const mine = () => token === epoch;
      player.onloadedmetadata = () => mine() && seek();
      if (player.readyState > 0) seek();
      player.onended = () => mine() && finish({ ok: true, source: "recorded" });
      player.ontimeupdate = () => {
        if (!mine()) return;
        if (Math.abs(player.currentTime - lastTime) > 0.015) (lastTime = player.currentTime), (lastMove = Date.now());
        if (end && player.currentTime >= end) {
          player.pause();
          finish({ ok: true, source: "recorded" });
        }
      };
      let retried = false;
      const fail = () => {
        if (!mine()) return;
        // One quiet retry with a fresh load before telling the learner.
        if (!retried) {
          retried = true;
          try {
            player.src = packs.url(url) || objectURL;
            player.playbackRate = rate();
            if (player.readyState > 0) seek();
            Promise.resolve(player.play()).catch(fail);
            return;
          } catch {}
        }
        toast("원음을 재생하지 못했어요. 듣기 버튼을 다시 눌러 주세요.", 3500);
        finish({ ok: false, reason: "playback-failed", source: "recorded" });
      };
      player.onerror = fail;
      lastTime = -1;
      lastMove = Date.now();
      watch = setInterval(() => {
        if (!mine()) return clearInterval(watch);
        if (document.hidden) return stop();
        if (Date.now() - lastMove > 15000) {
          player.pause();
          toast("원음 재생이 멈췄어요. 다시 듣기를 눌러 주세요.", 3500);
          finish({ ok: false, reason: "stalled", source: "recorded" });
        }
      }, 2000);
      Promise.resolve(player.play()).then(
        () => {
          if (mine() && !segment && resumeAt <= 0) window.IROHA_STUDY_EVENTS?.noteListen?.(ref);
        },
        fail,
      );
    });
  }
  function playStudy(ref, lane, control = null) {
    control = control || document.querySelector("#screen-exam.active [data-exam='listen']");
    let resumeAt = 0;
    if (studyResume && studyResume.ref === ref && studyResume.lane === lane) resumeAt = studyResume.at;
    studyResume = null;
    if (control && resumeAt <= 0 && control.textContent === "이어서 듣기") control.textContent = "문제 듣기";
    return play(ref, null, { resumeAt, control, study: { ref, lane, control } });
  }
  function playChoice(ref, index, control) {
    const range = clipsByRef.get(ref)?.choices?.[index] || questionFor(ref)?.audioChoiceRanges?.[index];
    if (!range) return speakInstead(ref, index);
    return play(ref, range, { control, choiceIndex: index });
  }
  function positionFor(ref) {
    return player && currentRef === ref && !segment && !player.paused ? player.currentTime : null;
  }
  /** A saved review descriptor of a question whose text was corrected gets the fresh text (jpt:935). */
  function refreshQuestion(unitKey, id, saved) {
    const source = findQ(unitKey, id);
    if (!source?.audioTextRevision || !saved) return saved;
    const fresh = Iroha.wrong?.examDescriptor?.(unitKey, id)?.question;
    if (!fresh) return saved;
    if (source.choices) return { ...saved, ...fresh };
    const answer = (source.answers || []).map((row) => row[0]).join(" / ");
    const readingText = (source.answers || []).map((row) => row[1]).join(" / ");
    return {
      ...saved,
      lines: fresh.lines,
      audio: fresh.audio,
      translation: fresh.translation,
      explanation: fresh.explanation,
      answerText: answer,
      options: (saved.options || []).map((o) => (o.id === saved.answer ? { ...o, parts: [{ t: answer, r: readingText }] } : o)),
    };
  }

  document.addEventListener("visibilitychange", () => {
    if (document.hidden) stop(true);
  });
  window.addEventListener("pagehide", () => release(true));

  const api = Object.freeze({
    play, playStudy, playChoice, positionFor, stop, release, refreshQuestion, has, problems,
    manifest: data.manifest,
    stats: () => ({ currentRef, playing: !!player && !player.paused, currentTime: player?.currentTime || 0, rate: player?.playbackRate || 0, segment }),
  });
  Iroha.recorded = api;
  window.IROHA_RECORDED_AUDIO = api;
})();
