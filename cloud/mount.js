/* Put the study app's HTML into this document the way the HTML parser would,
   without document.open(): open() erases every window listener, including
   the one Claude's storage connection answers on. Scripts run in document
   order against the DOM built so far, readyState reads "loading" until the
   end, then DOMContentLoaded and load fire as after a real page load. */
const NON_JS = /^(?!$|text\/javascript$|module$|application\/javascript$)/i;

function runScript(source, parent) {
 const s = document.createElement('script');
 for (const a of source.attributes) s.setAttribute(a.name, a.value);
 const type = (source.getAttribute('type') || '').trim();
 if (!source.hasAttribute('src')) {
  s.text = source.text;
  parent.append(s);          // inline classic runs now; data blocks never run
  return null;
 }
 if (NON_JS.test(type)) { parent.append(s); return null; }
 s.async = false;
 return new Promise(resolve => {
  s.addEventListener('load', resolve, {once: true});
  s.addEventListener('error', () => { console.warn('script failed', s.src); resolve(); }, {once: true});
  parent.append(s);
 });
}

// 옮겨 둔 시작 화면이 있으면 앱 화면 틀에 들어 있는 같은 시작 화면은 넣지 않는다 (2026-12-14).
// 둘 다 넣으면 id가 겹쳐 하나만 지워지고, 남은 하나가 화면을 덮어 '불러오는 중'에서 멈춘다.
let skipBoot = false;
async function build(from, into) {
 for (const node of [...from.childNodes]) {
  if (skipBoot && node.nodeType === 1 && node.id === 'studyDbBoot') continue;
  if (node.nodeName === 'SCRIPT') { const wait = runScript(node, into); if (wait) await wait; continue; }
  const copy = document.importNode(node, false);
  into.append(copy);
  // 스타일시트는 HTML 파서처럼 다 받을 때까지 기다린다 (2026-12-14). 최대 3초.
  if (node.nodeName === 'LINK' && /\bstylesheet\b/i.test(node.getAttribute('rel') || '') && !copy.sheet) {
   await new Promise(resolve => {
    const done = () => { clearTimeout(t); resolve(); };
    const t = setTimeout(done, 3000);
    copy.addEventListener('load', done, {once: true});
    copy.addEventListener('error', done, {once: true});
   });
  }
  if (node.childNodes.length && node.nodeName !== 'TEMPLATE') await build(node, copy);
  else if (node.nodeName === 'TEMPLATE') copy.content.append(document.importNode(node.content, true));
 }
}

export async function mountHtml(html) {
 const parsed = new DOMParser().parseFromString(html, 'text/html');
 let state = 'loading';
 Object.defineProperty(document, 'readyState', {configurable: true, get: () => state});
 const root = document.documentElement;
 for (const a of [...root.attributes]) root.removeAttribute(a.name);
 for (const a of parsed.documentElement.attributes) root.setAttribute(a.name, a.value);
 const head = document.createElement('head'), body = document.createElement('body');
 for (const a of parsed.body.attributes) body.setAttribute(a.name, a.value);
 // 시작 화면과 그 스타일·글꼴은 그대로 옮겨 둔다 (2026-12-14). 앱 화면이 준비될 때까지 시작 화면이 보인다.
 const keepStyles = [...document.head.querySelectorAll('link[rel~="stylesheet"],style')];
 const keepBoot = document.getElementById('studyDbBoot');
 root.replaceChildren(head, body);
 head.append(...keepStyles);
 if (keepBoot) { body.append(keepBoot); skipBoot = true; }
 // Ask for every script at once, as the HTML parser's preload scanner does;
 // they still run one by one in document order below.
 for (const css of parsed.querySelectorAll('link[rel~="stylesheet"][href]')) {
  const link = document.createElement('link');
  link.rel = 'preload'; link.as = 'style'; link.href = css.getAttribute('href');
  head.append(link);
 }
 for (const sc of parsed.querySelectorAll('script[src]')) {
  const type = (sc.getAttribute('type') || '').trim();
  if (NON_JS.test(type) && type !== 'module') continue;
  const link = document.createElement('link');
  link.rel = type === 'module' ? 'modulepreload' : 'preload';
  if (type !== 'module') link.as = 'script';
  link.href = sc.getAttribute('src');
  head.append(link);
 }
 await build(parsed.head, head);
 await build(parsed.body, body);
 state = 'interactive';
 document.dispatchEvent(new Event('readystatechange'));
 document.dispatchEvent(new Event('DOMContentLoaded', {bubbles: true}));
 await new Promise(r => setTimeout(r, 0));
 state = 'complete';
 delete document.readyState;
 document.dispatchEvent(new Event('readystatechange'));
 window.dispatchEvent(new Event('load'));
}

// study-db-bootstrap.js calls open/write/close in one go; capture and mount.
export function captureDocumentWrite(onError) {
 const original = {open: document.open, write: document.write, close: document.close};
 let buffer = '';
 document.open = function () { buffer = ''; return document; };
 document.write = function (...parts) { buffer += parts.join(''); };
 document.close = function () {
  Object.assign(document, original);
  delete document.open; delete document.write; delete document.close;
  mountHtml(buffer).catch(onError);
 };
}
