// D1 is the only source of live learning records. Legacy browser records
// are archived once, without comparing them to or overwriting D1.
import {syncKey,syncedSnapshot,fingerprint} from './study-sync-shared.js?v=8e13a3ae50';
// In the Claude-hosted app the record was answered inside this page from a
// snapshot the store has just proven against this fingerprint.
const provenHere=f=>!!f&&globalThis.__studyCloud?.verified===f&&globalThis.__studyCloud?.state?.head?.fingerprint===f;
const API='/api/study-sync',META='study_sync_meta_v1',REV='iroha_storage_revision_v1',OUTBOX='study_attempt_outbox_v1',LEGACY_BASE='study-sync-baseline-v1';
export const DEVICE_PREFS=new Set(['jp_neural_voice_v1','jp_neural_speaker_v1','jp_neural_rate_v1','jp_voice_uri','jp_auto_tts','jp_feedback_sound','jp_exam_tts_rate_v1','jp_listen_rate','jp_settings_panel_v1','jp_ui_sections_v1','jp_home_optional_open_v1','jp_last_backup_v1']);
export async function dbRequest(fetcher,query='',options={}){
 const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),12000);
 try{
  const r=await fetcher(API+query,{credentials:'same-origin',cache:'no-store',...options,signal:controller.signal});
  if(!(r.headers.get('content-type')||'').includes('application/json'))throw Error('DB 응답 형식을 확인할 수 없습니다.');
  const data=await r.json();if(!r.ok&&!(r.status===409&&data.conflict))throw Error(data.error||'DB 연결을 확인해 주세요.');return data;
 }finally{clearTimeout(timer)}
}
export async function verifyRemote(remote){
 if(!remote||remote.storage!=='d1')throw Error('DB 저장소를 연결하지 못했습니다.');
 if(!remote.revision){if(remote.snapshot!==null||remote.fingerprint)throw Error('빈 DB 기록 형식이 올바르지 않습니다.');return remote}
 if(!remote.snapshot||Array.isArray(remote.snapshot)||typeof remote.snapshot!=='object'||Object.entries(remote.snapshot).some(([k,v])=>!syncKey(k)||typeof v!=='string')||(!provenHere(remote.fingerprint)&&await fingerprint(remote.snapshot)!==remote.fingerprint))throw Error('DB 기록 무결성을 확인하지 못했습니다.');
 return remote;
}
function captureLegacy(native){
 const entries={};try{for(let i=0;i<native.length;i++){const k=native.key(i);if(k?.startsWith('jp_')||[META,REV,OUTBOX].includes(k)){const v=native.getItem(k);if(v!==null)entries[k]=v}}return {entries,failed:false}}
 catch{return {entries:{},failed:true}}
}
async function clearLegacyBaseline(idb){
 if(!idb)return true;
 if(typeof idb.databases==='function'){try{if(!(await idb.databases()).some(db=>db.name===LEGACY_BASE))return true}catch{}}
 return new Promise(resolve=>{try{const r=idb.deleteDatabase(LEGACY_BASE);let done=false;const finish=v=>{if(!done){done=true;clearTimeout(timer);resolve(v)}};const timer=setTimeout(()=>finish(false),1500);r.onsuccess=()=>finish(true);r.onerror=()=>finish(false);r.onblocked=()=>finish(false)}catch{resolve(false)}});
}
export const jsonPut=data=>({method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)});
// Exact bytes, not a local-vs-DB comparison: never remove an old tab's
// changed records or records for which archival was not acknowledged.
function purgeLegacy(native,entries){
 const keys=Object.keys(entries).filter(k=>!DEVICE_PREFS.has(k));
 for(const k of keys)if(native.getItem(k)!==entries[k])throw Error('다른 탭의 과거 기록이 변경되었습니다. 이전 앱을 닫고 다시 연결해 주세요.');
 for(const k of keys)native.removeItem(k);
 for(const k of keys)if(native.getItem(k)!==null)throw Error('과거 기기 기록을 정리하지 못했습니다. DB 기록은 보존되었습니다.');
 if(Object.keys(captureLegacy(native).entries).some(k=>!DEVICE_PREFS.has(k)))throw Error('이전 앱에서 새 기록이 생성되었습니다. 이전 탭을 닫고 다시 연결해 주세요.');
}
export async function bootstrapDb({fetcher,native,idb,legacyClear=clearLegacyBaseline}){
 const {entries,failed}=captureLegacy(native),legacy=syncedSnapshot(entries),prefs={...Object.fromEntries(Object.entries(entries).filter(([k])=>DEVICE_PREFS.has(k))),...Object.fromEntries(Object.entries(globalThis.__studyCloudPrefs||{}).filter(([k,v])=>DEVICE_PREFS.has(k)&&typeof v==='string'))};
 let notice='',archiveId=null;
 // A recovery-only copy is neither merged nor selected as the live record.
 // No old cache fingerprint is compared to the active database.
 if(Object.keys(legacy).length){
  const hash=await fingerprint(legacy);
  const result=await dbRequest(fetcher,'',jsonPut({mutationId:crypto.randomUUID(),baseRevision:null,archiveOnly:true,snapshot:legacy}));
  if(!result.archiveId||result.fingerprint!==hash)throw Error('과거 기기 기록을 서버에 보관하지 못했습니다. 기존 기록은 삭제하지 않았습니다.');
  archiveId=result.archiveId;notice='과거 기기 기록은 서버 보관함에 보존했습니다. 현재 DB 기록을 사용합니다.';
 }
 if(entries[OUTBOX]!==undefined){
  let events;try{events=JSON.parse(entries[OUTBOX])}catch{throw Error('기존 상세 학습 기록을 확인해 주세요.')}
  if(!Array.isArray(events))throw Error('기존 상세 학습 기록을 확인해 주세요.');
  for(let i=0;i<events.length;i+=200){const batch=events.slice(i,i+200),result=await dbRequest(fetcher,'',jsonPut({eventsOnly:true,events:batch})),ack=new Set(result.acknowledged||[]);if(batch.some(e=>!ack.has(e.id)))throw Error('기존 상세 학습 기록 보존을 완료하지 못했습니다.')}
 }
 // Only this verified response is used to initialize the learning engine.
 const response=globalThis.__studyCloud?.directRecord?.()||await dbRequest(fetcher);
 performance.mark('study-record-response');
 const remote=await verifyRemote(response);
 performance.mark('study-record-verified');
 if(!failed)purgeLegacy(native,entries);
 // The obsolete mirror is never read by the current app. Finish cleanup
 // independently of startup after the active DB record is verified.
 const legacyCleanup=Promise.resolve().then(()=>legacyClear(idb)).catch(()=>false);
 if(failed)notice+=(notice?' ':'')+'과거 기기 저장소에 접근할 수 없었습니다. 현재 DB 기록만 사용합니다.';
 return {remote,prefs,notice,archiveId,legacyCleanup};
}
// Volatile working state to support the existing synchronous quiz engine.
// Only independent display/speech preferences use native storage.
export function createStudySessionStorage({remote,prefs={},native=null}){
 let map=new Map(Object.entries({...remote.snapshot,...prefs}));
 return Object.freeze({
  applyRemoteSnapshot(snapshot, hydrate){
   const previous=map;
   map=new Map([...previous].filter(([key])=>!syncKey(key)));
   for(const [key,value] of Object.entries(snapshot))map.set(key,value);
   try{return hydrate()}catch(error){map=previous;throw error}
  },
  get length(){return map.size},key:i=>[...map.keys()][Number(i)]??null,getItem:k=>map.get(String(k))??null,setItem(k,v){k=String(k);v=String(v);map.set(k,v);if(DEVICE_PREFS.has(k)){try{native?.setItem(k,v)}catch{}try{globalThis.__studyCloudSavePref?.(k,v)}catch{}}},removeItem(k){k=String(k);map.delete(k);if(DEVICE_PREFS.has(k)){try{native?.removeItem(k)}catch{}try{globalThis.__studyCloudSavePref?.(k,null)}catch{}}}});
}
