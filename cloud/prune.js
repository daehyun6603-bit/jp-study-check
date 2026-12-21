/* 보관함 정리 (2026-12-11).
   기기 사이 충돌이나 복원 때마다 store/arch 에 학습 기록 전체 사본이 하나씩
   쌓인다(사본 하나에 기록 조각 1~4개, 약 0.2~0.8MB). 지우는 곳이 없어서
   저장 공간 대부분을 이 사본들이 차지했다.
   앱이 열리고 잠시 뒤 한 번, 가장 최근 사본 KEEP 개만 남기고 나머지를 지운다.
   - 지우는 것은 store/arch 문서와 그 문서가 가리키는 'arch-' 기록 조각뿐이다.
     지금 기록(head)과 그 기록 조각, 한자 진도, 학습 이력은 건드리지 않는다.
   - 보관함 목록을 다시 읽어 최신순으로 정렬한 뒤 지우므로, 다른 기기가
     동시에 정리해도 남는 사본은 같다.
   - 지워진 사본은 '전체 백업 파일 받기'로 받은 파일에는 남아 있다. */

const KEEP = 10;

export async function pruneArchives(store, keep = KEEP) {
 const list = (await store.archives())
  .filter(a => a && typeof a.revision === 'string' && typeof a.savedAt === 'string')
  .sort((a, b) => b.savedAt.localeCompare(a.savedAt));
 let removed = 0;
 for (const a of list.slice(keep)) {
  const blob = a.blob;
  if (!blob || typeof blob.id !== 'string' || blob.id !== 'arch-' + a.revision || !(blob.n >= 1 && blob.n <= 50)) continue;
  try {
   await store.sub('arch').doc(a.revision).delete();
   await store.dropBlob(blob);
   removed++;
  } catch (err) { console.warn('Archive prune failed', a.revision, err); break; }
 }
 if (removed) console.info('Archive prune: removed ' + removed + ', kept ' + Math.min(list.length, keep));
 return removed;
}
