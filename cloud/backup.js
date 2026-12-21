/* 전체 기록 백업 (2026-12-10).
   설정 화면에 "기록 백업" 칸을 붙인다. 버튼을 누르면 Claude 저장소에 있는
   이 사람의 기록 문서(헤드, 한자 진도, 설정, 가져온 표, 기록 조각, 학습 이력,
   보관함)를 하나도 바꾸지 않고 그대로 읽어 JSON 파일 하나로 내려받게 한다.
   이 파일이 있으면 Claude 밖(local/claude-shim.js)에서도 같은 기록으로 앱을 열 수 있다.
   읽기만 하고 쓰지 않는다. */

import {C, buttonCSS} from './look.js?v=e39ccb72c6';

const DOCS = ['head', 'kanji', 'prefs', 'imported', 'lock'];
const SUBS = ['blobs', 'events', 'arch'];
const PAGE = 1000;

const stamp = () => {
 const d = new Date(Date.now() + 9 * 3600e3);
 return d.toISOString().slice(0, 16).replace('T', '_').replace(':', '');
};

export async function collectBackup(store, progress = () => {}) {
 const db = store.db, base = store.base;
 const docs = [];
 progress('기록 헤드 읽는 중');
 for (const name of DOCS) {
  const snap = await db.doc(base + '/' + name).get();
  if (snap.exists) docs.push({path: base + '/' + name, data: snap.data()});
 }
 const counts = {};
 for (const name of SUBS) {
  progress(name === 'blobs' ? '기록 조각 읽는 중' : name === 'events' ? '학습 이력 읽는 중' : '보관함 읽는 중');
  const snap = await db.doc(base + '/store').collection(name).limit(PAGE).get();
  if (snap.docs.length >= PAGE) throw Error('문서가 너무 많아 한 번에 읽지 못했어요: ' + name);
  counts[name] = snap.docs.length;
  for (const d of snap.docs) docs.push({path: base + '/store/' + name + '/' + d.id, data: d.data()});
 }
 const head = docs.find(d => d.path === base + '/head')?.data;
 if (!head) throw Error('기록 헤드가 없어요.');
 return {
  format: 'iroha-claude-db-backup-v1',
  exportedAt: new Date().toISOString(),
  uid: store.uid,
  base,
  revision: head.revision || null,
  savedAt: head.savedAt || null,
  counts: {docs: docs.length, ...counts},
  docs,
 };
}

export function installBackup(store) {
 // 설정의 백업 칸 모양.
 const CSS = `
.backup-section{margin:18px 0 0;padding:16px 0 0;border-top:1px solid ${C.line}}
.backup-section h3{margin:0;color:${C.ink};font-size:1rem;font-weight:600;line-height:1.4}
.backup-section .backup-btn{width:100%;margin-top:10px}
.set-group .backup-note{margin:4px 0 0;color:${C.sub};font-size:.875rem;line-height:1.6;word-break:keep-all}
${buttonCSS('.set-group .backup-btn', '.set-group .backup-btn.ghost')}
.set-group .backup-btn input{position:absolute;opacity:0;width:1px;height:1px}
.set-group .backup-status{margin:8px 0 0;font-size:.8125rem;line-height:1.6;color:${C.ink};word-break:keep-all}
.set-group .backup-status:empty{display:none}
.set-group .backup-status.warn{color:${C.warn}}
`;
 let busy = false;
 function build() {
  const g = document.createElement('section');
  g.className = 'backup-section'; g.id = 'irohaBackupGroup';
  g.innerHTML = '<h3>기록 백업</h3>'
   + '<p class="backup-note">학습 기록 전체를 파일 하나로 받아요. 약 30MB라 와이파이에서 받는 게 좋아요.</p>'
   + '<button type="button" class="backup-btn">전체 백업 파일 받기</button>'
   + '<p class="backup-status" role="status"></p>';
  const btn = g.querySelector('.backup-btn'), status = g.querySelector('.backup-status');
  const say = (t, warn) => { status.textContent = t; status.classList.toggle('warn', !!warn); };
  btn.onclick = async () => {
   if (busy) return;
   busy = true; btn.disabled = true;
   try {
    const downloads = await window.claude?.use?.('downloads');
    if (!downloads) throw Error('이 화면에서는 파일을 내려받을 수 없어요. 컴퓨터 브라우저에서 열어 주세요.');
    const data = await collectBackup(store, t => say(t + '…'));
    const text = JSON.stringify(data);
    say('파일 만드는 중… 문서 ' + data.counts.docs + '개');
    const blob = new Blob([text], {type: 'application/json'});
    await downloads.save({filename: '일본어학습_전체백업_' + stamp() + '.json', data: blob});
    say('받기 완료. 문서 ' + data.counts.docs + '개 (기록 조각 ' + data.counts.blobs + ', 학습 이력 ' + data.counts.events + ', 보관함 ' + data.counts.arch + ') · ' + (blob.size / 1048576).toFixed(1) + 'MB · 마지막 저장 ' + (data.savedAt ? new Date(data.savedAt).toLocaleString('ko-KR') : '-'));
   } catch (err) {
    const code = err?.code;
    say(code === 'declined' ? '받기를 취소했어요.' : code === 'host_unavailable' ? '이 앱에서는 파일을 저장할 수 없어요. 브라우저나 컴퓨터에서 열어 주세요.' : '받지 못했어요: ' + (err?.message || err), code !== 'declined');
   } finally { busy = false; btn.disabled = false; }
  };
  return g;
 }
 function place() {
  // 설정의 '기록' 탭 안에 둔다. 탭이 아직 없으면 생길 때 다시 시도한다.
  const area = document.getElementById('iroha-settings-panel-data');
  if (!area || document.getElementById('irohaBackupGroup')) return;
  if (!document.getElementById('irohaBackupStyle')) {
   const s = document.createElement('style'); s.id = 'irohaBackupStyle'; s.textContent = CSS; document.head.append(s);
  }
  area.append(build());
 }
 place();
 let queued = false;
 new MutationObserver(() => { if (!queued) { queued = true; requestAnimationFrame(() => { queued = false; place(); }); } })
  .observe(document.documentElement, {childList: true, subtree: true});
}
