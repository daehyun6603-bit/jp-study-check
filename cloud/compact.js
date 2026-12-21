/* Text fitting (2026-12-18: the old home and menu rules here were for screens that are gone, so only this stays).
   Short choices and answers break only between words, and a short one that wraps onto two lines
   is set on one line when it fits. */
const CSS = `@layer iroha-compact {
html body :is(.exam-choice,#answerArea) {word-break:keep-all!important;overflow-wrap:anywhere!important}
html body .iroha-fit-line{white-space:nowrap!important}
}`;

// A short choice or answer that wraps onto two lines is set on one line when
// it fits, shrinking the type a little at most; long text wraps as before.
const FIT = '.exam-choice,.choices button,.q-main';
function fit(el) {
 const text = el.textContent.trim();
 if (!text || text.length > 26 || el.dataset.fitText === text) return;
 el.dataset.fitText = text;
 el.classList.remove('iroha-fit-line'); el.style.fontSize = '';
 const lh = parseFloat(getComputedStyle(el).lineHeight) || parseFloat(getComputedStyle(el).fontSize) * 1.5;
 if (el.clientHeight && el.scrollHeight <= lh * 1.6 && el.getClientRects().length) return; // already one line
 el.classList.add('iroha-fit-line');
 for (const scale of [1, .94, .88]) {
  if (scale < 1) el.style.fontSize = scale + 'em';
  if (el.scrollWidth <= el.clientWidth + 1) return;
 }
 el.classList.remove('iroha-fit-line'); el.style.fontSize = '';
}
let fitQueued = false;
function fitAll() {
 fitQueued = false;
 for (const el of document.querySelectorAll(FIT)) if (el.offsetParent) fit(el);
}

export function installCompact() {
 if (document.getElementById('iroha-compact-home')) return;
 const style = document.createElement('style');
 style.id = 'iroha-compact-home';
 style.textContent = CSS;
 document.head.prepend(style);
 new MutationObserver(() => { if (!fitQueued) { fitQueued = true; requestAnimationFrame(fitAll); } })
  .observe(document.body, {childList: true, subtree: true});
 addEventListener('resize', () => { document.querySelectorAll('[data-fit-text]').forEach(el => delete el.dataset.fitText); fitAll(); });
 fitAll();
}
