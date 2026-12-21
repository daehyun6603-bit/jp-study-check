/* Iroha.time: the day helpers used by records, review and plan code.
   The old app used several day functions. Each one is kept here under a clear name,
   because their outputs differ in format (padded or not) and in time zone (device or Seoul).
   On the user's device (KST) the device day and the Seoul day are the same day. */
(() => {
  "use strict";
  const DAY_MS = 864e5;
  const seoulFormat = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Seoul" });
  const pad = (n) => String(n).padStart(2, "0");

  /** Device-local day "YYYY-MM-DD" (zero padded). Old IROHA_REVIEW_POLICY.day(). */
  function localDay(at = Date.now()) {
    const d = new Date(at);
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  }

  /** Seoul day "YYYY-MM-DD". Used by the ladder, evening errors and roadmap date math. */
  function seoulDay(at = Date.now()) {
    return seoulFormat.format(new Date(at));
  }

  /** Epoch ms of 00:00 KST of the Seoul day that contains `at`. */
  function seoulMidnight(at = Date.now()) {
    return Date.parse(seoulDay(at) + "T00:00:00+09:00");
  }

  /** Roadmap "today starts": 00:00 KST of the device-local day (old roadmap todayStart()). */
  function roadmapDayStart(at = Date.now()) {
    return Date.parse(localDay(at) + "T00:00:00+09:00");
  }

  /** Kanji card day number: whole days since epoch in KST. */
  function kanjiDayNumber(at = Date.now()) {
    return Math.floor((at + 9 * 3600e3) / DAY_MS);
  }

  /** Device-local day number, as used by the conjugation connection trainer. */
  function localDayNumber(at = Date.now()) {
    return Math.floor((at - new Date(at).getTimezoneOffset() * 6e4) / DAY_MS);
  }

  /** Unpadded device-local day "Y-M-D" (old app._todayStr()); jp_wrongnote and mastered check dates. */
  function unpaddedDay(at = Date.now()) {
    const d = new Date(at);
    return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
  }

  /** Date.toDateString() form, e.g. "Mon Dec 14 2026" (SRS lastStudied, jp_today_new). */
  function dateString(at = Date.now()) {
    return new Date(at).toDateString();
  }

  /** "YYYY-MM-DD" n days from day string d (computed at KST noon, so DST cannot shift it). */
  function addDays(d, n) {
    return seoulDay(Date.parse(d + "T12:00:00+09:00") + n * DAY_MS);
  }

  /** True when day string d is a Sunday in KST. */
  function isSunday(d) {
    return new Date(Date.parse(d + "T12:00:00+09:00")).getUTCDay() === 0;
  }

  /** Normalizes "Y-M-D" or "YYYY-MM-DD" to the padded form ("" when not a date). */
  function padDay(d) {
    const m = String(d || "").match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
    return m ? `${m[1]}-${pad(m[2])}-${pad(m[3])}` : "";
  }

  window.Iroha = window.Iroha || {};
  window.Iroha.time = Object.freeze({
    DAY_MS,
    localDay,
    seoulDay,
    seoulMidnight,
    roadmapDayStart,
    kanjiDayNumber,
    localDayNumber,
    unpaddedDay,
    dateString,
    addDays,
    isSunday,
    padDay,
  });
})();
