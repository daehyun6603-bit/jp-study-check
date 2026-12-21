// Constructor migrations are staged in RAM. Preserve the verified D1 original
// on the server before applying them; no download or local backup is required.
import {syncedSnapshot,canonical,fingerprint} from './study-sync-shared.js?v=8e13a3ae50';
export function createStartupMigration({records,baseline,archive}){
 let receipt=null;const mutationId=crypto.randomUUID();
 return async function apply(){
  if(!records?.pending())return null;
  const original=syncedSnapshot(records.original());
  if(canonical(original)!==canonical(baseline))throw Error('기록 변환의 원본 DB 버전을 확인하지 못했습니다. 다시 연결해 주세요.');
  const hash=await fingerprint(original);
  if(!receipt){
   const response=await archive({mutationId,baseRevision:null,archiveOnly:true,snapshot:original});
   if(!response?.archiveId||response.fingerprint!==hash)throw Error('변환 전 DB 기록의 서버 보관을 확인하지 못했습니다.');
   receipt={archiveId:response.archiveId,fingerprint:hash};
  }
  records.apply();
  if(records.pending())throw Error('DB 기록 형식 정리를 완료하지 못했습니다.');
  return receipt;
 };
}
