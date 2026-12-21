// MP3 clips joined into one track (차에서 듣기). One <audio> element plays the whole run, with silent frames
// for the pauses, so playback goes on when the screen is off and no timer has to start the next clip.
// Pure functions only: parse frames, cut a clip by time, make silent frames, join.
(() => {
  "use strict";
  const Iroha = (window.Iroha = window.Iroha || {});
  const RATES = { 3: [44100, 48000, 32000], 2: [22050, 24000, 16000], 0: [11025, 12000, 8000] };
  const BR1 = [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320];
  const BR2 = [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160];

  function header(u8, i) {
    if (i + 4 > u8.length || u8[i] !== 0xff || (u8[i + 1] & 0xe0) !== 0xe0) return null;
    const h = ((u8[i] << 24) | (u8[i + 1] << 16) | (u8[i + 2] << 8) | u8[i + 3]) >>> 0;
    const ver = (h >>> 19) & 3, layer = (h >>> 17) & 3, bri = (h >>> 12) & 15, sri = (h >>> 10) & 3;
    if (ver === 1 || layer !== 1 || bri === 0 || bri === 15 || sri === 3) return null;
    const rate = RATES[ver][sri], kbps = (ver === 3 ? BR1 : BR2)[bri], pad = (h >>> 9) & 1, mode = (h >>> 6) & 3;
    const size = Math.floor(((ver === 3 ? 144 : 72) * kbps * 1000) / rate) + pad;
    return { ver, bri, sri, rate, kbps, mode, size, spf: ver === 3 ? 1152 : 576, crc: ((h >>> 16) & 1) === 0 };
  }
  function isInfoFrame(u8, at, size) {
    const end = Math.min(at + size, at + 64);
    for (let i = at + 4; i + 4 <= end; i++) {
      const s = String.fromCharCode(u8[i], u8[i + 1], u8[i + 2], u8[i + 3]);
      if (s === "Xing" || s === "Info" || s === "VBRI") return true;
    }
    return false;
  }
  /** Frames of one clip: {u8, frames:[[offset,size]], rate, spf, channels, key, bri, ver, sri, mode, seconds}. */
  function parse(input) {
    const u8 = input instanceof Uint8Array ? input : new Uint8Array(input);
    let i = 0;
    if (u8[0] === 0x49 && u8[1] === 0x44 && u8[2] === 0x33 && u8.length > 10)
      i = 10 + (((u8[6] & 0x7f) << 21) | ((u8[7] & 0x7f) << 14) | ((u8[8] & 0x7f) << 7) | (u8[9] & 0x7f)) + (u8[5] & 0x10 ? 10 : 0);
    // Find the first frame whose next frame also lines up (skips stray bytes).
    let first = null;
    for (let scan = 0; i < u8.length && scan < 65536; i++, scan++) {
      const h = header(u8, i);
      if (h && header(u8, i + h.size)) {
        first = h;
        break;
      }
    }
    if (!first) return null;
    const frames = [];
    let bytes = 0;
    while (i < u8.length) {
      const h = header(u8, i);
      if (!h || i + h.size > u8.length) break;
      if (h.ver !== first.ver || h.sri !== first.sri || (h.mode === 3) !== (first.mode === 3)) break;
      frames.push([i, h.size]);
      bytes += h.size;
      i += h.size;
    }
    if (frames.length && isInfoFrame(u8, frames[0][0], frames[0][1])) bytes -= frames.shift()[1];
    if (!frames.length) return null;
    const channels = first.mode === 3 ? 1 : 2;
    return {
      u8, frames, rate: first.rate, spf: first.spf, channels, ver: first.ver, sri: first.sri, mode: first.mode,
      bri: header(u8, frames[0][0]).bri, key: first.ver + ":" + first.rate + ":" + channels,
      seconds: (frames.length * first.spf) / first.rate, bytes,
    };
  }
  const frameAt = (clip, sec) => Math.max(0, Math.min(clip.frames.length, Math.round((Math.max(0, sec) * clip.rate) / clip.spf)));
  /** Byte views for clip time [from, to) (to = end when missing). Returns {parts, seconds}. */
  function cut(clip, from = 0, to = Infinity) {
    const a = frameAt(clip, from), b = to === Infinity ? clip.frames.length : Math.max(a, frameAt(clip, to));
    if (b <= a) return { parts: [], seconds: 0 };
    const start = clip.frames[a][0], last = clip.frames[b - 1];
    // Frames of one clip sit back to back, so one view covers them.
    return { parts: [clip.u8.subarray(start, last[0] + last[1])], seconds: ((b - a) * clip.spf) / clip.rate };
  }
  const silentCache = new Map();
  /** Silent frames in the clip's format: a valid header with an all-zero body decodes to silence. */
  function silence(clip, seconds) {
    const count = Math.max(0, Math.round((seconds * clip.rate) / clip.spf));
    if (!count) return { parts: [], seconds: 0 };
    const k = clip.key + ":" + clip.bri + ":" + clip.mode;
    let frame = silentCache.get(k);
    if (!frame) {
      const kbps = (clip.ver === 3 ? BR1 : BR2)[clip.bri];
      const size = Math.floor(((clip.ver === 3 ? 144 : 72) * kbps * 1000) / clip.rate);
      frame = new Uint8Array(size);
      frame[0] = 0xff;
      frame[1] = 0xe0 | (clip.ver << 3) | (1 << 1) | 1; // Layer III, no CRC
      frame[2] = (clip.bri << 4) | (clip.sri << 2); // no padding
      frame[3] = clip.mode << 6;
      silentCache.set(k, frame);
    }
    return { parts: new Array(count).fill(frame), seconds: (count * clip.spf) / clip.rate };
  }
  Iroha.mp3Track = Object.freeze({ parse, cut, silence, header });
})();
