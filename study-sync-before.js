// Only the DB-verified bootstrap may create the learning runtime.
(()=>{
 if(!window.__studyDbBoot||!window.IROHA_SESSION_STORAGE)throw Error('DB 초기화가 필요합니다.');
 function entryButton(event){
  const button=event.target?.closest?.('button');if(!button||button.disabled||button.closest('#studySyncCard,#study-stamps,#irohaMenuDrawer,.reading-save-status')||button.id==='navDrawerBtn'||button.matches('[aria-label="뒤로"],[aria-label="닫기"],[aria-label="홈으로"],.btn-back,[data-evening="home"],.home-choices-close'))return null;
  if(button.matches('#iroha-home-choices button[data-source]'))return {button,mode:'entry'};
  const screen=document.querySelector('.screen.active')?.id;
  if(screen==='screen-zen'&&button.closest('#screen-zen')&&button.matches('.rb-task,#irohaNextStudyAction,[data-slot]'))return {button,mode:'entry'};
  if(screen==='screen-practice'&&button.closest('#screen-practice')&&button.matches('.rb-task,#rbExamHubHomeBtn,.iroha-home-group'))return {button,mode:'entry'};
  if(screen==='screen-exam'&&window.app?.exam?.view==='hub'&&button.closest('#examView'))return {button,mode:'entry'};
  if(button.matches('#btnSpeaker,.listen-play,.exam-mini-play,.exam-audio,.exam-example-audio,.iroha-photo3-all-audio,.iroha-photo3-play')&&!button.closest('#complete-overlay'))return null;
  if(['screen-study','screen-listening','screen-exam','screen-kanji','screen-evening'].includes(screen)&&(button.closest('.screen.active')||button.closest('#complete-overlay')))return {button,mode:'study'};
  return null;
 }
 document.addEventListener('click',event=>{const entry=entryButton(event);if(!entry)return;const guard=window.__studySyncEntryGuard;if(guard&&guard(entry.button,entry.mode))return;if(!guard&&entry.mode==='entry')window.__studySyncEarlyEntry=entry.button;event.preventDefault();event.stopImmediatePropagation()},true);
})();
