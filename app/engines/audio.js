// Speech: app.media.speak(text, rate). Spec: spec/F-audio.md §1b, §3. The prepared VOICEVOX voice
// (keep-layer study-voice.js, IROHA_VOICE_AUDIO) is tried first, then the device voice.
// The device voice is the old MediaEngine reduced to one path: clean text, Japanese voice by score,
// one utterance per sentence turn. Dialogue pauses and particle readings come in the listening trial.
(() => {
  "use strict";
  const Iroha = (window.Iroha = window.Iroha || {});
  const { store } = Iroha;
  const synth = window.speechSynthesis || null;
  const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);

  const media = {
    synth,
    voices: [],
    unlocked: false,
    _jaVoice: null,
    _speechToken: 0,
    _speechPartsToken: 0,
    _speechFinish: null,
    _speechWatchdog: null,
    _speechGapTimer: null,
    _speechResumeTimer: null,
  };
  function loadVoices() {
    try {
      media.voices = synth ? synth.getVoices() || [] : [];
    } catch {
      media.voices = [];
    }
    media._jaVoice = null;
  }
  const japaneseVoices = () =>
    media.voices.filter((v) => /^ja(?:[-_]|$)/i.test(v.lang || "")).sort((a, b) => a.name.localeCompare(b.name, "ja"));
  function pickJaVoice() {
    if (media._jaVoice) return media._jaVoice;
    const list = japaneseVoices();
    if (!list.length) return null;
    const stored = store.get("jp_voice_uri", "");
    let v = stored && list.find((x) => x.voiceURI === stored || x.name === stored);
    if (!v) {
      const score = (x) => {
        const n = `${x.name} ${x.voiceURI}`.toLowerCase();
        return (/premium/.test(n) ? 10 : 0) + (/enhanced/.test(n) ? 9 : 0) + (/siri/.test(n) ? 8 : 0) +
          (/neural/.test(n) ? 7 : 0) + (/natural/.test(n) ? 7 : 0) + (/kyoko|otoya|o-ren|nanami/.test(n) ? 5 : 0) +
          (/google/.test(n) ? 4 : 0) + (x.localService === false ? 3 : 0);
      };
      v = list.reduce((best, x) => (score(x) > score(best) ? x : best), list[0]);
    }
    return (media._jaVoice = v);
  }
  if (synth) {
    loadVoices();
    synth.onvoiceschanged = loadVoices;
    let tries = 0;
    const poll = setInterval(() => {
      loadVoices();
      if (media.voices.length || ++tries >= 11) clearInterval(poll);
    }, 250);
  }

  /** Text for the device voice: no ruby readings, tags or bracket notes (prepareSpeech stage 1). */
  function clean(input) {
    return String(input ?? "")
      .replace(/<rt>[\s\S]*?<\/rt>|<rp>[\s\S]*?<\/rp>/g, "")
      .replace(/<[^>]+>/g, "")
      .replace(/（[^）]*）|\([^)]*\)|\[[^\]]*\]/g, "")
      .replace(/[→⇒➡]/g, " ")
      .replace(/[・･]/g, "、")
      .replace(/\s+/g, " ")
      .trim();
  }
  function stopDevice() {
    clearTimeout(media._speechWatchdog);
    clearTimeout(media._speechGapTimer);
    clearTimeout(media._speechResumeTimer);
    if (typeof media._speechFinish === "function") {
      const f = media._speechFinish;
      media._speechFinish = null;
      try {
        f({ ok: false, reason: "superseded" });
      } catch {}
    }
    try {
      synth?.cancel();
    } catch {}
  }
  function speakDevice(input, rate = 1) {
    stopDevice();
    const token = ++media._speechToken;
    if (document.hidden) return Promise.resolve({ token, ok: false, reason: "hidden" });
    if (!synth || typeof SpeechSynthesisUtterance === "undefined") {
      Iroha.ui?.showToast?.("이 기기에서는 음성 재생을 지원하지 않아요.");
      return Promise.resolve({ token, ok: false, reason: "unsupported" });
    }
    const text = clean(input);
    if (!text) return Promise.resolve({ token, ok: false, reason: "empty" });
    const korean = /[가-힣]/.test(text);
    const lang = korean ? "ko-KR" : "ja-JP";
    const voice = korean ? null : pickJaVoice();
    if (!korean && !voice && media.voices.length && !japaneseVoices().length) {
      Iroha.ui?.showToast?.("일본어 음성이 없어요. 기기 음성 설정에서 일본어 음성을 추가해 주세요.", 3000);
      return Promise.resolve({ token, ok: false, reason: "voice-unavailable" });
    }
    const r = Math.min(1.5, Math.max(0.5, Number(rate) || 1));
    return new Promise((resolve) => {
      let done = false;
      const finish = (result) => {
        if (done) return;
        done = true;
        clearTimeout(media._speechWatchdog);
        if (media._speechFinish === finish) media._speechFinish = null;
        window.dispatchEvent(new CustomEvent("iroha-speech-part", { detail: { phase: "finish", token } }));
        resolve({ token, ...result });
      };
      media._speechFinish = finish;
      const u = new SpeechSynthesisUtterance(text);
      u.lang = lang;
      u.rate = r;
      u.pitch = 1;
      if (voice) u.voice = voice;
      u.onstart = () => window.dispatchEvent(new CustomEvent("iroha-speech-part", { detail: { phase: "start", token, index: 0, part: text } }));
      u.onend = () => finish({ ok: true, reason: "ended" });
      u.onerror = (e) => finish({ ok: false, reason: e.error || "error" });
      media._speechWatchdog = setTimeout(() => {
        finish({ ok: false, reason: "timeout" });
        try {
          synth.cancel();
        } catch {}
      }, Math.min(60000, Math.max(5000, (300 * text.length) / r)));
      if (synth.paused) synth.resume();
      synth.speak(u);
      media.unlocked = true;
      if (isIOS) media._speechResumeTimer = setTimeout(() => synth.paused && synth.resume(), 100);
    });
  }
  media._speakDevice = speakDevice;
  media.stop = stopDevice;
  media.speak = function speak(input, rate = 1) {
    const fallback = () => speakDevice(input, rate);
    try {
      const prepared = window.IROHA_VOICE_AUDIO?.play?.(media, input, rate, fallback, {});
      if (prepared) return prepared;
    } catch {}
    return fallback();
  };

  // Feedback tones (spec F-audio §11): off when 판정 효과음 is off. One shared AudioContext, resumed on a tap.
  let toneCtx = null;
  function tone(correct) {
    try {
      if (Iroha.store.get("jp_feedback_sound", "on") === "off") return;
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      toneCtx = toneCtx || new AC();
      if (toneCtx.state === "suspended") toneCtx.resume?.();
      const notes = correct
        ? [["sine", 660, 0, 0.075, 0.045], ["sine", 880, 0.085, 0.09, 0.045]]
        : [["triangle", 245, 0, 0.09, 0.035], ["triangle", 190, 0.075, 0.12, 0.035]];
      const t0 = toneCtx.currentTime + 0.005;
      for (const [type, freq, at, len, peak] of notes) {
        const osc = toneCtx.createOscillator(), gain = toneCtx.createGain();
        osc.type = type;
        osc.frequency.value = freq;
        gain.gain.setValueAtTime(0.0001, t0 + at);
        gain.gain.exponentialRampToValueAtTime(peak, t0 + at + 0.012);
        gain.gain.exponentialRampToValueAtTime(0.0001, t0 + at + len);
        osc.connect(gain).connect(toneCtx.destination);
        osc.start(t0 + at);
        osc.stop(t0 + at + len + 0.02);
      }
    } catch {}
  }
  document.addEventListener("pointerdown", () => toneCtx?.state === "suspended" && toneCtx.resume?.(), true);

  Iroha.audio = Object.freeze({ media, clean, pickJaVoice, japaneseVoices, stop: stopDevice, tone });
})();
