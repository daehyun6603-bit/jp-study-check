import {createStartupMigration} from './study-db-startup.js?v=6b92fbae3c';
import {syncKey,syncedSnapshot,fingerprint,canonical,makeDelta,applyDelta} from './study-sync-shared.js?v=8e13a3ae50';
import {dbRequest,verifyRemote,jsonPut} from './study-db-boot-core.js?v=79073509bc';
const app=()=>window.app,store=()=>window.IROHA_STORAGE;
const active=()=>document.querySelector('.screen.active')?.id;
const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const isBusy=()=>!!(store()?.status?.().unsaved||window.IROHA_STARTUP_RECORDS?.pending());
const canApply=()=>{
 const screen=active(),dialog=document.querySelector('dialog[open]');
 return !isBusy()&&!app()?.isEvaluating&&(['screen-zen','screen-settings','screen-practice'].includes(screen)||screen==='screen-exam'&&app()?.exam?.view==='hub')&&(!dialog||['iroha-home-choices','textbookPicker'].includes(dialog.id));
};
function current(){if(isBusy())throw Error('학습 기록 저장 상태를 확인해 주세요.');return syncedSnapshot(app().backup.captureStorageSnapshot())}
let meta=null,base={},ready=false,busy=false,dirty=false,epoch=0,scheduled=null,queued=false,applyingRemote=false,lastCheck=0,nextAllowed=0,retryDelay=1000,pending=null,remoteChanged=false,card=null,state='connecting',stateMessage='',pendingEntry=null,notice=null,noticeTimer=null,dirtySince=0,readingStatus=null;
const text={empty:'연결 전',connecting:'연결 중',syncing:'저장 중',synced:'저장됨',offline:'오프라인',pending:'저장 대기',newer:'새 기록 있음',conflict:'기록 확인 필요',blocked:'기록 확인 필요',error:'연결 확인 필요'};
const dateText=value=>value?new Date(value).toLocaleString('ko-KR',{timeZone:'Asia/Seoul',month:'long',day:'numeric',hour:'numeric',minute:'2-digit'}):'기록 없음';
const request=(query='',options={},keepalive=false)=>dbRequest(fetch.bind(window),query,{...options,...(keepalive&&(options.body==null||typeof options.body==='string'&&new TextEncoder().encode(options.body).length<58000)?{keepalive:true}:{})});
function readingBlock(){
 if(!navigator.onLine||state==='offline')return {message:'연결이 끊겼어요. 인터넷에 연결하면 답안을 제출할 수 있어요.',retry:true};
 if(state==='conflict')return {message:'설정에서 최신 DB 기록을 열어 주세요.'};
 if(state==='newer'||remoteChanged)return {message:'홈으로 돌아가 최신 학습 기록을 불러와 주세요.'};
 if(isBusy())return {message:'이전 답안의 저장을 확인한 뒤 계속해 주세요.',retry:true};
 if(state==='blocked')return {message:'설정에서 DB 저장 상태를 확인해 주세요.'};
 if(!ready||applyingRemote||state==='error'||dirty&&dirtySince&&Date.now()-dirtySince>30000)
  return {message:state==='error'?'학습 기록 저장 연결을 확인해 주세요.':'학습 기록 저장을 확인하고 있어요.',retry:true};
 return null;
}
function paintReadingStatus(){
 if(!readingStatus)return;
 const {panel,label,retry}=readingStatus;
 if(!panel.isConnected){readingStatus=null;return;}
 const block=readingBlock();
 label.textContent=block?.message||'저장할 수 있어요. 답안을 다시 선택해 주세요.';
 retry.hidden=!block?.retry;
 retry.disabled=!ready||busy||applyingRemote||!navigator.onLine;
}
function showReadingStatus(card){
 if(!card?.querySelector('.exam-choice'))return false;
 if(!readingStatus?.panel.isConnected||readingStatus.panel.parentElement!==card){
  const panel=document.createElement('div'),label=document.createElement('span'),retry=document.createElement('button');
  panel.className='reading-save-status';
  label.setAttribute('role','status');
  retry.type='button';retry.textContent='다시 연결';
  retry.addEventListener('click',()=>{
   if(isBusy()&&!store()?.retry?.()){paintReadingStatus();return;}
   kick(true);paintReadingStatus();
  });
  panel.append(label,retry);
  const options=card.querySelector('.exam-options');
  if(options?.parentElement===card)options.before(panel);else card.append(panel);
  readingStatus={panel,label,retry};
 }
 paintReadingStatus();
 return true;
}
function paintStatus(){
 if(!document.body)return;
 paintReadingStatus();
 const urgent=['error','offline','blocked','conflict'].includes(state),show=urgent;
 if(!show){clearTimeout(noticeTimer);noticeTimer=null;if(notice)notice.hidden=true;return}
 const draw=()=>{noticeTimer=null;if(!dirty&&!['error','offline','blocked','conflict'].includes(state))return;
 if(!notice){notice=document.createElement('div');notice.id='studyDbSaveStatus';notice.setAttribute('role','status');notice.setAttribute('aria-live','polite');document.body.append(notice)}
 notice.dataset.state=state;notice.textContent=state==='offline'||state==='error'?'DB 연결 필요 · 저장 전 종료하지 마세요':state==='conflict'?'서버 보관 완료 · 최신 DB 확인 필요':state==='blocked'?'기록 확인 필요':'DB 연결 확인 중';notice.hidden=false;};
 if(urgent||notice&&!notice.hidden){clearTimeout(noticeTimer);draw()}else if(!noticeTimer)noticeTimer=setTimeout(draw,250);
}
function rejectEntry(message){app()?.showToast?.(message,2200);return false}
function entryValid(entry){
 const button=entry?.button;
 return !!(button?.isConnected&&!button.disabled&&entry.screen===active()&&entry.dialog===document.querySelector('dialog[open]')&&entry.action===button.dataset?.direct&&button.getClientRects().length);
}
function handleEntry(button,mode='entry'){
 const readingCard=mode==='study'&&button.matches?.('.exam-choice')&&button.closest('.reading-question');
 if(readingCard){
  if(readingBlock()){showReadingStatus(readingCard);return false;}
  if(readingStatus?.panel.parentElement===readingCard){readingStatus.panel.remove();readingStatus=null;}
 }
 if(applyingRemote){
  if(mode==='entry')rememberEntry(button);
  return false;
 }
 if(!navigator.onLine||state==='offline')return rejectEntry('DB에 연결해야 학습할 수 있어요.');
 if(state==='conflict')return rejectEntry('설정에서 최신 DB 기록을 열어 주세요. 현재 변경 기록은 서버 보관함에 있어요.');
 if(state==='blocked')return rejectEntry('기록 저장 상태를 먼저 확인해 주세요.');
 if(state==='newer'&&mode==='study')return rejectEntry('홈으로 돌아가 최신 DB 기록을 불러와 주세요.');
 if(mode==='study'){
  // Never replay a grade or answer click: the underlying question may change.
  if(!ready||state==='error'||state==='newer'||remoteChanged||dirty&&dirtySince&&Date.now()-dirtySince>30000){if(ready&&!busy)kick(true);paintStatus();return rejectEntry('저장을 확인하고 있어요. 잠시 후 다시 눌러 주세요.')}
  return true;
 }
 if(ready&&!busy&&!dirty&&!remoteChanged&&['synced','empty'].includes(state)&&Date.now()-lastCheck<15000)return true;
 rememberEntry(button);
 if(ready&&!busy)kick(true);return false;
}
function rememberEntry(button){
 pendingEntry={button,screen:active(),dialog:document.querySelector('dialog[open]'),action:button.dataset?.direct};
}
function finishEntry(){
 const entry=pendingEntry;if(!entry)return;
 if(applyingRemote||!entryValid(entry)){pendingEntry=null;return}
 if(['error','offline','conflict','blocked','newer'].includes(state)){pendingEntry=null;return}
 if(!dirty&&!busy&&['synced','empty'].includes(state)){pendingEntry=null;queueMicrotask(()=>{if(!applyingRemote&&entryValid(entry))entry.button.click()})}
}
window.__studySyncEntryGuard=handleEntry;
function setState(next,msg=''){
 const changed=state!==next;state=next;stateMessage=msg;
 paintStatus();if(!card)mount();
 if(card){
  const chip=card.querySelector('.sync-chip'),desc=card.querySelector('.sync-description'),choice=card.querySelector('.sync-choice');
  chip.textContent=text[next]||next;chip.dataset.state=next;
  card.querySelector('.sync-head').hidden=false;
  card.querySelector('.sync-description').hidden=false;
  const retry=card.querySelector('[data-sync="now"]');if(retry)retry.hidden=!['error','blocked','offline','pending','newer'].includes(next);
  const time=meta?.savedAt?'마지막 저장 '+dateText(meta.savedAt):'아직 저장된 학습 기록이 없어요.';
  const backend=meta?.storage==='d1'&&meta.baseRevision&&meta.backupReady===false?' · 복구 사본 준비 중':'';
  desc.textContent=(msg?msg+' · ':'')+time+backend;
  choice.hidden=next!=='conflict'&&!meta?.conflict;
  card.querySelectorAll('button').forEach(b=>b.disabled=busy);
 }
 if(changed&&next==='conflict')app()?.showToast?.('다른 기기에서 동시에 변경한 기록을 서버 보관함에 보호했어요. 최신 DB를 열어 주세요.',3500);
 if(changed&&next==='error')app()?.showToast?.('DB 저장에 실패했어요. 저장을 완료할 때까지 앱을 닫지 마세요.',3000);
}
function mount(){
 const panel=document.getElementById('iroha-settings-panel-data');
 if(!panel||document.getElementById('studySyncCard'))return;
 card=document.createElement('section');card.id='studySyncCard';card.setAttribute('aria-label','DB 학습 기록');
 card.innerHTML='<div class="sync-head"><h3>학습 기록 저장</h3><span class="sync-chip" role="status" aria-live="polite">확인 중</span></div><p class="sync-description">학습 기록은 DB에만 저장해요.</p><div class="sync-actions"><button type="button" data-sync="now" hidden>다시 연결</button></div><div class="sync-choice" hidden><p>동시에 변경한 기록은 서버 보관함에 보존돼요. 현재 DB를 다시 불러와 학습을 계속하세요.</p><button type="button" data-sync="remote">최신 DB 기록 열기</button></div>';
 const title=panel.querySelector('.set-group-title');if(title)title.after(card);else panel.prepend(card);
 card.addEventListener('click',e=>{const b=e.target.closest('button[data-sync]');if(!b||busy)return;const key=b.dataset.sync;if(key==='now'){nextAllowed=0;kick(true)}else if(key==='remote')void reconcile({acceptConflict:true});});
}
function setDbHead(record,snapshot){
 meta={baseRevision:record.revision||null,baseFingerprint:record.fingerprint||null,savedAt:record.savedAt||null,storage:'d1',backupReady:record.backupReady??null,conflict:null};
 base=snapshot||{};lastCheck=Date.now();nextAllowed=0;retryDelay=1000;
}
async function flushStudyEvents(){
 const collector=window.IROHA_STUDY_EVENTS;if(!collector)return;
 for(let i=0;i<26;i++){
 const events=collector.pending();if(!events.length)return;
 const ack=new Set((await request('',jsonPut({eventsOnly:true,events}))).acknowledged||[]);
 if(events.some(e=>!ack.has(e.id)))throw Error('상세 학습 기록 저장을 확인하지 못했어요.');
 collector.acknowledge([...ack]);
 }
 throw Error('상세 학습 기록 전송을 완료하지 못했어요.');
}
async function archiveLateChanges(p){
 for(let i=0;i<3;i++){
  const latest=current();if(canonical(latest)===canonical(p.snapshot))return null;
  const hash=await fingerprint(latest),r=await request('',jsonPut({mutationId:crypto.randomUUID(),baseRevision:null,archiveOnly:true,snapshot:latest}));
  if(!r.archiveId||r.fingerprint!==hash)throw Error('추가 변경 기록의 보존을 확인하지 못했어요.');
  if(canonical(current())===canonical(latest))return r.archiveId;
 }
 throw Error('추가 변경 기록을 저장 중이에요. 다시 시도해 주세요.');
}
async function makePending(snapshot,baseline=base,head=meta,capturedEpoch=epoch){
 app().backup.validateStorageSnapshot(snapshot,{allowEmpty:true});
 const hash=await fingerprint(snapshot),id=crypto.randomUUID(),full={mutationId:id,baseRevision:head.baseRevision,snapshot};
 const delta=head.baseRevision?{mutationId:id,baseRevision:head.baseRevision,baseFingerprint:head.baseFingerprint,fingerprint:hash,delta:makeDelta(baseline,snapshot)}:null;
 return {snapshot,hash,id,epoch:capturedEpoch,full,delta,useDelta:!!delta};
}
async function saveChanges(keepalive=false){
 // The only comparison is the volatile working snapshot with the DB snapshot
 // from this same runtime, to send a compact delta. No device cache exists.
 const snapshot=current(),capturedEpoch=epoch;
 if(!pending&&canonical(snapshot)===canonical(base)){
  await flushStudyEvents();dirty=epoch!==capturedEpoch;if(!dirty)dirtySince=0;return;
 }
 if(!pending)pending=await makePending(snapshot,base,meta,capturedEpoch);
 const p=pending,events=window.IROHA_STUDY_EVENTS?.pending()||[];
 const send=data=>request('',jsonPut(events.length?{...data,events}:data),keepalive);
 let result=await send(p.useDelta?p.delta:p.full);
 if(p.useDelta&&result.needsFull){
  if(result.revision!==meta.baseRevision)result=await send({...p.delta,snapshot:p.snapshot});
  if(result.needsFull)result=await send(p.full);
 }
 if(Array.isArray(result.acknowledged))window.IROHA_STUDY_EVENTS?.acknowledge(result.acknowledged);
 if(result.conflict){
  if(!result.archiveId)throw Error('충돌 기록을 확인하거나 보존하지 못했어요.');
  // This attempt was performed, even if its SRS branch cannot be merged.
  // Preserve the event before releasing the server recovery copy.
  await flushStudyEvents();const extraArchive=await archiveLateChanges(p);pending=null;dirty=false;remoteChanged=true;
  meta={...meta,conflict:{archiveId:extraArchive||result.archiveId}};setState('conflict','서버 보관함에 기록을 보존했어요. 최신 DB 기록을 불러와 주세요.');return;
 }
 if(result.merged||p.rebased){
  const server=result.merged?result.snapshot:p.snapshot;
  if(!server||await fingerprint(server)!==result.fingerprint)throw Error('DB 병합 응답 검증에 실패했어요.');
  // Stop accepting further grades once a remote branch was discovered. Keep
  // grades entered during the earlier network request and rebase their tail.
  remoteChanged=true;setState('newer','다른 기기의 기록과 이번 학습을 함께 저장해요.');
  await flushStudyEvents();const local=current(),captured=epoch,tail=applyDelta(server,makeDelta(p.localSnapshot||p.snapshot,local));
  if(tail.conflicts.length){
   const archiveId=await archiveLateChanges(p);if(!archiveId)throw Error('동시 변경 기록 보존을 확인하지 못했어요.');
   pending=null;dirty=false;meta={...meta,conflict:{archiveId}};setState('conflict');return;
  }
  setDbHead(result,server);
  if(canonical(tail.snapshot)!==canonical(server)){
   pending=await makePending(tail.snapshot,server,meta,captured);pending.localSnapshot=local;pending.rebased=true;dirty=true;queued=true;return;
  }
  pending=null;dirty=false;dirtySince=0;setState('newer','최신 DB에 반영했어요. 홈에서 최신 기록을 불러옵니다.');return;
 }
 if(result.fingerprint!==p.hash||!result.revision)throw Error('DB 저장을 확인하지 못했어요.');
 // A lost history response is retried independently without resubmitting an
 // already committed grade. The queue retains unacknowledged detail events.
 setDbHead(result,p.snapshot);pending=null;remoteChanged=false;
 await flushStudyEvents();dirty=epoch!==p.epoch||canonical(current())!==canonical(base);if(!dirty)dirtySince=0;
}
async function openCurrentDb(response){
 if(applyingRemote||dirty||pending||window.IROHA_STUDY_EVENTS?.pending().length||!canApply())return false;
 const capturedEpoch=epoch;
 applyingRemote=true;
 try{
  const remote=await verifyRemote(response??await request());
  if(dirty||pending||epoch!==capturedEpoch||window.IROHA_STUDY_EVENTS?.pending().length||!canApply())return false;
  const snapshot=remote.snapshot||{};
  app().backup.validateStorageSnapshot(snapshot,{allowEmpty:true});
  app().applyDbSnapshot(snapshot);
  setDbHead(remote,snapshot);
  remoteChanged=false;
  setState(remote.revision?'synced':'empty');
  const dialog=document.querySelector('dialog[open]');
  if(dialog?.id==='iroha-home-choices')dialog.close();
  app().refreshDbLearningView(active());
  return true;
 }finally{applyingRemote=false;}
}
async function checkDbRevision(){
 const known=meta.baseRevision;
 const r=await request(known&&canApply()?'?since='+encodeURIComponent(known):'?meta=1');
 if(r.storage!=='d1')throw Error('DB 연결을 확인해 주세요.');
 lastCheck=Date.now();nextAllowed=0;retryDelay=1000;
 if(r.revision!==meta.baseRevision){
  remoteChanged=true;setState('newer','최신 DB 기록으로 갱신해요.');
  if(dirty||pending)queued=true;else if(canApply())await openCurrentDb(Object.hasOwn(r,'snapshot')?r:undefined);
 }else{remoteChanged=false;meta={...meta,backupReady:r.backupReady??meta.backupReady};setState(r.revision?'synced':'empty');}
}
async function reconcile({keepalive=false,forceCheck=false,acceptConflict=false}={}){
 if(!ready||busy||applyingRemote)return;
 if(!navigator.onLine){setState('offline','DB 연결 후 저장할 수 있어요.');return}
 if(isBusy()){setState('blocked','기존 기록 변경 또는 복원 작업을 확인해 주세요.');return}
 if(state==='conflict'&&!acceptConflict)return;
 const conflict=state==='conflict';
 busy=true;
 try{
  if(conflict){await openCurrentDb();}
  else if(dirty||pending||window.IROHA_STUDY_EVENTS?.pending().length){
   setState('syncing');await saveChanges(keepalive);
   if(state==='newer'&&canApply())await openCurrentDb();
   if(!remoteChanged&&state!=='conflict'){setState(dirty?'pending':meta.baseRevision?'synced':'empty');if(dirty)queued=true;}
  }else if(remoteChanged){if(canApply())await openCurrentDb()}else if(forceCheck||Date.now()-lastCheck>=15000)await checkDbRevision();
 }catch(e){console.warn('DB record:',e?.message);if(conflict&&meta?.conflict){setState('conflict','최신 학습 기록을 불러오지 못했어요. 다시 시도해 주세요.');return;}nextAllowed=Date.now()+retryDelay;retryDelay=Math.min(15000,retryDelay*2);setState(navigator.onLine?'error':'offline','DB 연결을 확인해 주세요. 저장 전 앱을 닫지 마세요.');if(!applyingRemote)schedule(retryDelay);}
 finally{busy=false;paintStatus();if(card)card.querySelectorAll('button').forEach(b=>b.disabled=false);if(queued){queued=false;schedule(80)}finishEntry()}
}
function kick(force=false,keepalive=false){if(!ready||applyingRemote)return;if(busy){queued=true;return}if(!force&&Date.now()<nextAllowed)return;void reconcile({keepalive,forceCheck:force})}
function schedule(ms=80){if(!ready||applyingRemote)return;clearTimeout(scheduled);scheduled=setTimeout(()=>kick(),Math.max(ms,nextAllowed-Date.now()))}
async function init(){
 try{
  const boot=window.__studyDbBoot;if(!boot?.remote||!window.IROHA_SESSION_STORAGE)throw Error('DB 초기화가 필요해요.');
  setDbHead(boot.remote,boot.remote.snapshot||{});delete window.__studyDbBoot;
  for(let i=0;i<120;i++){if(window.IROHA_BOOT_DIAGNOSTICS?.timing?.ready&&!window.IROHA_HOME_BOOT_PENDING)break;await delay(75)}
  if(!window.IROHA_BOOT_DIAGNOSTICS?.timing?.ready||!app()?.backup||!store())throw Error('학습 화면 초기화를 완료하지 못했어요.');
  if(window.IROHA_STARTUP_RECORDS?.pending()){
   const applyMigration=createStartupMigration({records:window.IROHA_STARTUP_RECORDS,baseline:base,archive:body=>request('',jsonPut(body))});
   let retry=1000;
   while(window.IROHA_STARTUP_RECORDS.pending()){
    try{await applyMigration();window.dispatchEvent(new CustomEvent('study-startup-migration-status',{detail:{error:null}}));}
    catch(error){setState('error','DB 기록 준비를 다시 시도해요.');window.dispatchEvent(new CustomEvent('study-startup-migration-status',{detail:{error:String(error.message||error)}}));await delay(retry);retry=Math.min(15000,retry*2);}
   }
  }
  ready=true;mount();
  window.addEventListener('study-sync-local-write',event=>{const d=event.detail;if(!d||!syncKey(d.key)||d.previous===d.value||window.__studyApplyingRemote)return;epoch++;dirty=true;if(!dirtySince)dirtySince=Date.now();paintStatus();if(busy)queued=true;else schedule(0)});
  window.addEventListener('iroha-storage-status',()=>{paintReadingStatus();if(!isBusy())schedule(80)});
  window.addEventListener('online',()=>{nextAllowed=0;kick(true)});
  window.addEventListener('offline',()=>setState('offline','DB에 연결된 상태에서만 학습할 수 있어요.'));
  const unconfirmed=()=>dirty||pending||window.IROHA_STUDY_EVENTS?.pending().length;
  window.addEventListener('beforeunload',event=>{if(unconfirmed()){kick(true,true);event.preventDefault();event.returnValue=''}});
  const wake=()=>{if(applyingRemote||!dirty&&!remoteChanged&&Date.now()-lastCheck<1500)return;nextAllowed=0;kick(true)};
  window.addEventListener('focus',wake);window.addEventListener('pageshow',wake);
  const flushOnExit=()=>{if(!unconfirmed())return;if(busy&&pending){const body=JSON.stringify({...pending[pending.useDelta?'delta':'full'],events:window.IROHA_STUDY_EVENTS?.pending()||[]});if(new TextEncoder().encode(body).length<58000)void request('',{method:'PUT',headers:{'Content-Type':'application/json'},body},true).catch(()=>{});}else kick(true,true)};
  document.addEventListener('visibilitychange',()=>{if(document.hidden)flushOnExit();else wake()});
  window.addEventListener('pagehide',flushOnExit);
  document.addEventListener('iroha-home-updated',()=>{if(remoteChanged&&state!=='conflict'&&canApply()&&!busy)schedule(0)});
  setInterval(()=>{if(!document.hidden&&(dirty||remoteChanged||Date.now()-lastCheck>=15000))kick()},15000);
  // Any constructor-generated learning data must also be committed to D1.
  if(!isBusy())dirty=canonical(current())!==canonical(base);
  setState(dirty?'pending':meta.baseRevision?'synced':'empty');
  if(boot.notice)app()?.showToast?.(boot.notice,6000);
  boot.legacyCleanup?.then(cleaned=>{
   if(!cleaned)app()?.showToast?.('이전 앱 탭이 열려 있어 과거 캐시 정리가 지연될 수 있어요.',6000);
  });
  const early=window.__studySyncEarlyEntry;window.__studySyncEarlyEntry=null;if(early?.isConnected)handleEntry(early);
  if(dirty)kick();
 }catch(e){setState('blocked',e.message||'DB 초기화를 확인해 주세요.');console.warn('DB initialization:',e?.message)}
}
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init,{once:true});else init();
