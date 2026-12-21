/* Save warning in the home screen's top bar (2026-12-18).
   It shows only when the record is not being saved (no connection, or a save failed),
   so a normal day keeps the top bar clean. */
import {health} from './store.js?v=0e9ead5e2f';
import {C, FONT, buttonCSS} from './look.js?v=e39ccb72c6';

const CSS = `
#studyDbLight{display:inline-flex;align-items:center;gap:6px;min-height:36px;padding:0 12px;margin-right:6px;border:1px solid ${C.line};border-radius:999px;background:#fff;color:${C.ink};font:500 .875rem/1 ${FONT};white-space:nowrap}
#studyDbLight[hidden]{display:none}
#studyDbLight i{width:10px;height:10px;border-radius:50%;background:${C.off};flex:none}
#studyDbLight[data-s=ok] i{background:${C.teal};box-shadow:0 0 0 3px ${C.teal}33}
#studyDbLight[data-s=busy] i{background:${C.purple};animation:studyDbPulse 1s ease-in-out infinite}
#studyDbLight[data-s=bad]{border-color:${C.orange};color:${C.warn}}
#studyDbLight[data-s=bad] i{background:${C.orange};box-shadow:0 0 0 3px ${C.orange}33}
@keyframes studyDbPulse{50%{opacity:.35}}
@media (prefers-reduced-motion:reduce){#studyDbLight[data-s=busy] i{animation:none}}
#studyDbInfo{position:fixed;z-index:2147483001;top:calc(64px + env(safe-area-inset-top,0px));right:12px;width:min(320px,calc(100vw - 24px));padding:16px;border:1px solid ${C.line};border-radius:16px;background:#fff;color:${C.ink};box-shadow:0 12px 32px rgba(17,24,39,.12);font:.875rem/1.55 ${FONT}}
#studyDbInfo[hidden]{display:none}
#studyDbInfo b{display:block;font:600 1rem/1.4 ${FONT};margin-bottom:4px}
#studyDbInfo dl{display:grid;grid-template-columns:auto 1fr;gap:2px 12px;margin:8px 0 0}
#studyDbInfo dt{color:${C.sub}}#studyDbInfo dd{margin:0;text-align:right;font-variant-numeric:tabular-nums}
${buttonCSS('#studyDbInfo :is(button,label.pick)', '#studyDbInfo .ghost')}
#studyDbInfo .restore{margin-top:14px;padding-top:12px;border-top:1px solid ${C.line}}
#studyDbInfo .restore p{margin:6px 0 0;color:${C.sub};font-size:.8125rem;word-break:keep-all}
#studyDbInfo .restore p.warn{color:${C.warn}}
`;

const sec = ms => ms == null ? '–' : (ms / 1000).toFixed(1) + '초';
const clock = t => t ? new Intl.DateTimeFormat('ko-KR', {hour: '2-digit', minute: '2-digit', second: '2-digit'}).format(new Date(t)) : '–';

export function installStatus(store, tools = {}) {
 if (document.getElementById('studyDbLight')) return;
 const style = document.createElement('style');
 style.textContent = CSS;
 // A plain indicator: tapping it does nothing (2026-12-06).
 const light = document.createElement('span');
 light.id = 'studyDbLight'; light.setAttribute('role', 'status'); light.hidden = true;
 light.innerHTML = '<i aria-hidden="true"></i><span>DB</span>';
 const info = document.createElement('div');
 info.id = 'studyDbInfo'; info.hidden = true; info.setAttribute('role', 'dialog'); info.setAttribute('aria-label', 'DB 연결 상태');
 let lastSaved = null, state = 'busy', why = '';
 const top = document.createElement('div'), restoreHost = document.createElement('div');

 const syncState = () => document.querySelector('#studySyncCard .sync-chip')?.dataset.state || '';
 function judge() {
  const sync = syncState();
  if (health.fatal) return ['bad', health.fatal];
  if (!navigator.onLine) return ['bad', '인터넷 연결이 끊겼어요'];
  if (health.ok === false) return ['bad', 'DB에 연결하지 못했어요'];
  if (['error', 'offline', 'conflict', 'blocked'].includes(sync)) return ['bad', sync === 'conflict' || sync === 'blocked' ? '기록 확인이 필요해요' : '저장하지 못했어요'];
  if (health.busy > 0 || sync === 'syncing' || sync === 'pending') return ['busy', '저장 중'];
  if (health.ok) return ['ok', '연결됨'];
  return ['busy', '연결 중'];
 }
 function paint() {
  [state, why] = judge();
  if (state === 'ok' && store.state?.head?.savedAt) lastSaved = store.state.head.savedAt;
  const label = state === 'ok' ? '저장됨' : state === 'busy' ? why : '저장 안 됨';
  // Touch the DOM only on change: the page watches its own mutations.
  if (light.dataset.s !== state) light.dataset.s = state;
  const span = light.querySelector('span');
  if (span.textContent !== label) span.textContent = label;
  if (light.getAttribute('aria-label') !== '기록 저장 상태: ' + why) light.setAttribute('aria-label', '기록 저장 상태: ' + why);
  if (!info.hidden) fill();
  place();
 }
 function fill() {
  const t = window.__studyBootTiming || {};
  // Only the status part is redrawn; the restore part keeps its own state
  // (a file picker may be open on it).
  if (!top.isConnected) info.prepend(top);
  if (tools.restore && !restoreHost.isConnected) { info.append(restoreHost); renderRestore(); }
  top.replaceChildren();
  const title = document.createElement('b');
  title.textContent = state === 'ok' ? '기록이 잘 저장되고 있어요' : why;
  title.style.color = state === 'bad' ? C.warn : state === 'ok' ? C.teal : C.purple;
  const dl = document.createElement('dl');
  const rows = [
   ['마지막 저장', clock(lastSaved ? Date.parse(lastSaved) : 0)],
   ['마지막 응답', clock(health.at)],
   ['시작 전체', sec(t.ready)],
   ['· 저장소 연결', sec(t.connected)],
   ['· 기록 불러오기', sec(t.loaded != null && t.connected != null ? t.loaded - t.connected : null)],
   ['· 화면 준비', sec(t.ready != null && t.loaded != null ? t.ready - t.loaded : null)],
   ['기기 사본', store.fromCache || '–'],
  ];
  if (health.error && state === 'bad') rows.push(['오류', String(health.error).slice(0, 80)]);
  for (const [k, v] of rows) { const dt = document.createElement('dt'), dd = document.createElement('dd'); dt.textContent = k; dd.textContent = v; dl.append(dt, dd); }
  top.append(title, dl);
  if (state === 'bad') {
   const retry = document.createElement('button');
   retry.type = 'button'; retry.textContent = '다시 연결';
   retry.onclick = () => location.reload();
   top.append(retry);
  }
 }
 function renderRestore() { restoreHost.replaceChildren(restoreBox()); }

 // Restore from an export file: pick → check → confirm → restore → reload.
 let restoring = null; // {phase, text, data}
 function restoreBox() {
  const box = document.createElement('div');
  box.className = 'restore';
  const h = document.createElement('b'); h.textContent = '기록 파일로 복원'; box.append(h);
  const note = (text, warn) => { const p = document.createElement('p'); p.textContent = text; if (warn) p.className = 'warn'; box.append(p); };
  const phase = restoring?.phase || 'idle';
  if (phase === 'idle' || phase === 'error') {
   note('예전 사이트에서 받은 jpt-study-export 파일로 지금 기록을 바꿔요. 지금 기록은 먼저 보관함에 백업해요.');
   if (phase === 'error') note(restoring.text, true);
   const pick = document.createElement('label'); pick.className = 'pick ghost'; pick.textContent = '기록 파일 고르기';
   const input = document.createElement('input'); input.type = 'file'; input.accept = 'application/json,.json';
   input.style.cssText = 'position:absolute;opacity:0;width:1px;height:1px';
   input.onchange = async () => {
    const file = input.files?.[0]; if (!file) return;
    restoring = {phase: 'checking', text: '파일 검증 중…'}; renderRestore();
    try {
     const data = await tools.read(file);
     restoring = {phase: 'ready', data}; renderRestore();
    } catch (err) { restoring = {phase: 'error', text: '복원할 수 없는 파일이에요: ' + (err?.message || err)}; renderRestore(); }
   };
   pick.append(input); box.append(pick);
  } else if (phase === 'ready') {
   const {head, snapshot, e} = restoring.data;
   note('파일 기록: ' + new Intl.DateTimeFormat('ko-KR', {month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit'}).format(new Date(head.saved_at)) + ' 저장 · 학습 항목 ' + Object.keys(snapshot).length + '개 · 학습 이력 ' + e.tables.study_attempt_events.length + '건');
   note('복원하면 이 앱의 지금 기록은 보관함으로 옮겨지고, 파일 기록으로 바뀌어요.', true);
   const go = document.createElement('button'); go.type = 'button'; go.textContent = '이 파일로 복원하기';
   go.onclick = async () => {
    const data = restoring.data;
    restoring = {phase: 'running', text: '복원 시작'}; renderRestore();
    try {
     await tools.restore(data, text => { restoring = {phase: 'running', text: text + '…'}; renderRestore(); });
     restoring = {phase: 'done', text: '복원 완료. 새 기록으로 다시 여는 중이에요.'}; renderRestore();
     setTimeout(() => location.reload(), 900);
    } catch (err) { restoring = {phase: 'error', text: '복원하지 못했어요: ' + (err?.message || err) + ' · 백업이 만들어졌다면 보관함에 남아 있어요.'}; renderRestore(); }
   };
   const cancel = document.createElement('button'); cancel.type = 'button'; cancel.className = 'ghost'; cancel.textContent = '취소';
   cancel.onclick = () => { restoring = null; renderRestore(); };
   box.append(go, cancel);
  } else note(restoring.text);
  return box;
 }


 // Show only on the home screen (top bar title "오늘 학습"), and only when saving is in trouble.
 function place() {
  const actions = document.querySelector('.top-app-bar .top-actions');
  if (actions && light.parentElement !== actions) actions.prepend(light);
  if (!style.isConnected) document.head.append(style);

  const title = document.getElementById('topNavTitle')?.textContent.trim();
  const home = title === '오늘 학습';
  const hide = !actions || !home || state !== 'bad';
  if (light.hidden !== hide) light.hidden = hide;
  if (!home && !info.hidden && restoring?.phase !== 'running') info.hidden = true;
 }
 let queued = false;
 new MutationObserver(() => { if (!queued) { queued = true; requestAnimationFrame(() => { queued = false; paint(); }); } })
  .observe(document.documentElement, {childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ['data-state']});
 window.addEventListener('study-db-health', paint);
 window.addEventListener('online', paint);
 window.addEventListener('offline', paint);
 setInterval(paint, 5000);
 paint();
}
