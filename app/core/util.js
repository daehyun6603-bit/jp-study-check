/* Iroha.util: small helpers that several screens share, kept in one place.
   esc      text → safe HTML text (& < > " ')
   shuffled a shuffled copy of a list (Fisher–Yates, Math.random)
   hash     a short FNV-1a string hash, for steady per-day orders */
(() => {
  "use strict";
  const Iroha = (window.Iroha = window.Iroha || {});
  const ESC = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ESC[c]);
  function shuffled(list) {
    const out = Array.from(list);
    for (let i = out.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [out[i], out[j]] = [out[j], out[i]];
    }
    return out;
  }
  function hash(value) {
    let h = 2166136261;
    for (const c of value) h = Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0;
    return h.toString(36);
  }
  Iroha.util = Object.freeze({ esc, shuffled, hash });
})();
