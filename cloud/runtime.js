/* Page-level adapters for hosting inside a Claude artifact.
   1. Prepared voice clips live in 1.5 MB packs; play a clip from its pack.
   2. Old absolute paths (/audio/..., /study-photos/...) become relative. */
const KNOWN = /^\/(?:audio\/|study-photos\/|study-assets\/|study[\w.-]*\.(?:js|css|html|json))/;
const fix = value => typeof value === 'string' && KNOWN.test(value) ? '.' + value : value;

function patchProperty(proto, name) {
 const d = Object.getOwnPropertyDescriptor(proto, name);
 if (!d?.set) return;
 Object.defineProperty(proto, name, {...d, set(v) { d.set.call(this, fix(v)); }});
}

let installed = false;
export function installRuntime() {
 // 교재 사진이 없으면 깨진 그림 대신 "사진 없음" 칸을 보인다.
 const NO_PHOTO = 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="320" height="200"><rect width="320" height="200" rx="12" fill="#F5F6F8" stroke="#E5E7EB"/><text x="160" y="106" text-anchor="middle" font-family="sans-serif" font-size="16" fill="#6B7280">사진 없음</text></svg>');
 document.addEventListener('error', e => {
  const img = e.target;
  if (img instanceof HTMLImageElement && /study-photos\//.test(img.getAttribute('src') || '') && img.src !== NO_PHOTO) img.src = NO_PHOTO;
 }, true);
 if (installed) return;
 installed = true;
 patchProperty(HTMLMediaElement.prototype, 'src');
 patchProperty(HTMLImageElement.prototype, 'src');
 patchProperty(HTMLScriptElement.prototype, 'src');
 patchProperty(HTMLLinkElement.prototype, 'href');
 patchProperty(HTMLSourceElement.prototype, 'src');
 const setAttribute = Element.prototype.setAttribute;
 Element.prototype.setAttribute = function (name, value) {
  return setAttribute.call(this, name, (name === 'src' || name === 'href') ? fix(value) : value);
 };
 const sweep = node => {
  if (node.nodeType !== 1) return;
  for (const el of [node, ...node.querySelectorAll('[src],[href]')]) {
   for (const attr of ['src', 'href']) {
    const v = el.getAttribute?.(attr);
    if (v && KNOWN.test(v)) setAttribute.call(el, attr, '.' + v);
   }
  }
 };
 new MutationObserver(list => { for (const m of list) for (const n of m.addedNodes) sweep(n); })
  .observe(document, {childList: true, subtree: true});

 window.IROHA_CLAUDE_VOICE = voice;
 window.IROHA_CLAUDE_AUDIO = audio;
}

// ---- prepared voice from packs ----
let indexPromise = null;
const packs = new Map(), blobs = new Map();
let rangeWorks = null;
// 목록을 못 받았으면 다음에 다시 받는다 (한 번 실패로 그날 내내 기기 목소리가 되지 않게).
const getJson = url => fetch(url).then(r => { if (!r.ok) throw Error(r.status); return r.json(); });
// 목소리 목록(study-voice-manifest.js 4판)에 팩 위치가 같이 있다. 재생 주소도 이 목록에서 나오므로 따로 받을 파일은 없다.
function fromManifest() {
 const m = window.IROHA_VOICE_ASSETS;
 if (m?.version !== 4 || !Array.isArray(m.clips) || !m.packs) return null;
 const names = Object.keys(m.packs), out = {_packs: m.packs};
 for (const r of m.clips) out['/study-voice/' + m.voice + '/' + r[0] + '-' + r[1] + '.mp3'] = [names[r[5]], r[6], r[7]];
 return out;
}
function index() {
 if (!indexPromise) { const built = fromManifest(); if (!built) return Promise.reject(Error('voice list not loaded')); indexPromise = Promise.resolve(built); }
 return indexPromise;
}
async function pack(name, dir = '../voice/') {
 const key = dir + name;
 if (!packs.has(key)) packs.set(key, fetch(new URL(dir + name, import.meta.url)).then(r => { if (!r.ok) throw Error(r.status); return r.arrayBuffer(); }).catch(e => { packs.delete(key); throw e; }));
 return packs.get(key);
}
const bytes = (name, offset, length) => bytesFrom('../voice/', name, offset, length);
async function bytesFrom(dir, name, offset, length) {
 if (packs.has(dir + name)) return (await pack(name, dir)).slice(offset, offset + length);
 if (rangeWorks !== false) {
  try {
   const r = await fetch(new URL(dir + name, import.meta.url), {headers: {Range: 'bytes=' + offset + '-' + (offset + length - 1)}});
   if (r.status === 206) { const b = await r.arrayBuffer(); if (b.byteLength === length) { rangeWorks = true; return b; } }
   // 서버가 부분 받기를 안 줄 때만 통째 받기로 바꾼다. 잠깐 끊긴 것은 다음에 다시 부분 받기를 한다.
   if (r.ok) rangeWorks = false;
  } catch {}
 }
 return (await pack(name, dir)).slice(offset, offset + length);
}
const voice = {
 async blobUrl(url) {
  if (blobs.has(url)) return blobs.get(url);
  const entry = (await index())[url];
  if (!entry) throw Error('voice clip not packed');
  const [name, offset, length] = entry;
  const shift = await packShift(name, ((await index())._packs || {})[name], '../voice/');
  const objectUrl = URL.createObjectURL(new Blob([await bytes(name, offset + shift, length)], {type: 'audio/mpeg'}));
  blobs.set(url, objectUrl);
  if (blobs.size > 300) { const [oldest, old] = blobs.entries().next().value; blobs.delete(oldest); URL.revokeObjectURL(old); }
  return objectUrl;
 },
};

// ---- listening recordings from packs ----
// File storage can put a metadata tag in front of a pack, which moves every clip by the tag size.
// audio-index.json keeps each pack's own size under "_packs"; the extra bytes at the front are skipped.
let audioIndex = null;
const audioBlobs = new Map(), audioMissing = new Map(), packShifts = new Map();
// 못 받은 녹음은 1분 동안 다시 받지 않는다 (재생 쪽이 실패 뒤 또 부르면 끝없이 돌지 않게).
// 1분이 지나면 다시 받아 본다. 목록에 아예 없는 녹음은 계속 기기 목소리로 읽는다.
const RETRY_MS = 60000;
const isMissing = url => { const t = audioMissing.get(url); if (t === undefined) return false; if (t === Infinity || Date.now() - t < RETRY_MS) return true; audioMissing.delete(url); return false; };
const tagSize = u => u[0] === 0x49 && u[1] === 0x44 && u[2] === 0x33 ? 10 + ((u[6] << 21) | (u[7] << 14) | (u[8] << 7) | u[9]) : 0;
function packShift(name, expected, dir = '../apack/') {
 const key = dir + name;
 if (!packShifts.has(key)) packShifts.set(key, (async () => {
  let total = 0, head = null;
  if (rangeWorks !== false) {
   try {
    const r = await fetch(new URL(dir + name, import.meta.url), {headers: {Range: 'bytes=0-9'}});
    const m = /\/(\d+)$/.exec(r.headers.get('Content-Range') || '');
    if (r.status === 206 && m) { total = +m[1]; head = new Uint8Array(await r.arrayBuffer()); }
   } catch {}
  }
  if (!head) { const whole = await pack(name, dir); total = whole.byteLength; head = new Uint8Array(whole, 0, 10); }
  const extra = expected ? total - expected : 0;
  if (extra > 0) return extra;
  return expected ? 0 : tagSize(head);
 })().catch(e => { packShifts.delete(key); throw e; }));
 return packShifts.get(key);
}
const audio = {
 ready: url => audioBlobs.has(url) || isMissing(url),
 missing: url => isMissing(url),
 url: url => audioBlobs.get(url) || null,
 async load(url) {
  if (audioBlobs.has(url)) return audioBlobs.get(url);
  audioIndex ||= getJson(new URL('../apack/audio-index.json?v=1d11bc8169', import.meta.url)).catch(e => { audioIndex = null; throw e; });
  let objectUrl;
  try {
   const entry = (await audioIndex)[url];
   if (!entry) { audioMissing.set(url, Infinity); throw Error('recording not packed'); }
   const [name, offset, length] = entry;
   const shift = await packShift(name, ((await audioIndex)._packs || {})[name]);
   objectUrl = URL.createObjectURL(new Blob([await bytesFrom('../apack/', name, offset + shift, length)], {type: 'audio/mpeg'}));
  } catch (e) { if (!audioMissing.has(url)) audioMissing.set(url, Date.now()); throw e; }
  audioBlobs.set(url, objectUrl);
  if (audioBlobs.size > 60) { const [k, v] = audioBlobs.entries().next().value; audioBlobs.delete(k); URL.revokeObjectURL(v); }
  return objectUrl;
 },
};
