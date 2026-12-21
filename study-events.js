/* Observe only actual, verified local grade writes after the app boots.
   This outbox is independent of the canonical snapshot, never replaces it,
   and is sent only to the same owner-private endpoint. */
(()=>{'use strict';
 const OUTBOX='study_attempt_outbox_v1',MAX=5000,listenCounts=new Map(),valid=v=>v&&typeof v==='object'&&!Array.isArray(v);
 const parse=(s,fallback={})=>{try{return s==null?fallback:JSON.parse(s)}catch{return fallback}};
 const int=v=>Number.isSafeInteger(v)&&v>=0?v:null;
 function records(key,raw){
  const v=parse(raw);if(!valid(v))return {};
  if(key==='jp_srs_v6'||key==='jp_grammar_mastery_srs_v4')return v;
  if(key==='jp_kanji_reading_v1'||key==='jp_evening_errors_v1')return valid(v.records)?v.records:{};
  if(key==='jp_mastered_word_check_v1')return valid(v.history)?v.history:{};
  if(key.startsWith('jp_exam_book_'))return valid(v.qSrs)?v.qSrs:{};
  return {};
 }
 function format(key,r){
  if(!valid(r))return null;
  if(key==='jp_srs_v6')return ['word',r.lastReviewAt,r.lastQuality];
  if(key==='jp_grammar_mastery_srs_v4')return ['grammar',r.lastAt??r.last,r.lastQuality??r.quality];
  if(key==='jp_kanji_reading_v1')return ['kanji',r.lastAt,r.quality];
  if(key==='jp_evening_errors_v1')return ['wrong',r.lastReviewAt,typeof r.lastReviewCorrect==='boolean'?(r.lastReviewCorrect?4:1):null];
  if(key==='jp_mastered_word_check_v1')return ['mastered',r.at,typeof r.correct==='boolean'?(r.correct?4:1):null];
  if(key.startsWith('jp_exam_book_'))return ['exam',r.last,r.lastQuality];
  return null;
 }
 function extract({key,previous,value},now,context={}){
  const before=records(key,previous),after=records(key,value),events=[];
  for(const [entry,r] of Object.entries(after)){
   if(!entry||entry.length>4096)continue;
   const a=format(key,r),b=format(key,before[entry]);if(!a)continue;
   const [kind,at,quality]=a;
   if(!Number.isSafeInteger(at)||at<=0||at===b?.[1]||Math.abs(now-at)>120000||![1,2,3,4,5].includes(quality))continue;
   events.push({id:JSON.stringify([key,entry,at]),key,entry,kind,at,quality,direction:typeof r.direction==='string'&&['produce','recognize','meaning','reading'].includes(r.direction)?r.direction:context.direction??null,responseMs:kind==='word'?int(context.responseMs):null,hinted:null,listens:kind==='exam'?int(context.listens):null});
  }
  return events;
 }
 function read(){const v=parse(window.IROHA_SESSION_STORAGE.getItem(OUTBOX),[]);return Array.isArray(v)?v:[];}
 function capture(detail){
  if(!detail||!window.IROHA_BOOT_DIAGNOSTICS?.timing?.ready||window.IROHA_HOME_BOOT_PENDING)return;
  if(window.__studyApplyingRemote)return;
  const page=document.querySelector('.screen.active')?.id;
  if(!['screen-study','screen-listening','screen-exam','screen-kanji','screen-evening'].includes(page))return;
  try{
   const state=window.app?.state,row=state?.queue?.[state.idx];
   let direction=page==='screen-kanji'?'reading':null;
   if(page==='screen-study'&&state?.mode==='srs'&&row?.type==='word'){
    direction=state.sessionKind==='masteredcheck'?row._masteredDirection==='produce'?'produce':'recognize':state.stage===2||state.recallDirection==='produce'?'produce':'meaning';
   }
   const events=extract(detail,Date.now(),{direction,responseMs:window.app?._recallResponseMs||null});
   if(detail.key.startsWith('jp_exam_book_')){
    try{const exam=window.app.exam,unit=exam.reviewInventory().find(u=>u.dataKey===detail.key);
     for(const event of events){const q=unit?.questions.find(q=>String(q.id)===event.entry),ref=q?.audioRef;if(ref&&listenCounts.has(ref)){event.listens=listenCounts.get(ref);listenCounts.delete(ref)}}
    }catch{}
   }
   if(!events.length)return;
   queueMicrotask(()=>{
    try{
     // A later synchronous failure may have rolled a transaction back.
     const committed=records(detail.key,window.IROHA_SESSION_STORAGE.getItem(detail.key));
     const queue=read(),ids=new Set(queue.map(e=>e.id));
     for(const event of events){const actual=format(event.key,committed[event.entry]);if(actual?.[1]!==event.at||actual?.[2]!==event.quality||ids.has(event.id))continue;
       if(queue.length>=MAX){window.app?.showToast?.('상세 학습 이력 전송이 밀려 있어요. 학습 기록은 그대로 저장돼요.');break;}
       queue.push(event);ids.add(event.id);
     }
     window.IROHA_SESSION_STORAGE.setItem(OUTBOX,JSON.stringify(queue));
    }catch{}
   });
  }catch{ /* Main study record remains authoritative. */ }
 }
 function acknowledge(ids){const done=new Set(ids);window.IROHA_SESSION_STORAGE.setItem(OUTBOX,JSON.stringify(read().filter(e=>!done.has(e.id))));}
 window.addEventListener('study-sync-local-write',event=>capture(event.detail));
 window.IROHA_STUDY_EVENTS=Object.freeze({extract,pending:()=>read().slice(0,200),acknowledge,noteListen(ref){if(typeof ref==='string'&&document.querySelector('#screen-exam.active')){listenCounts.set(ref,(listenCounts.get(ref)||0)+1);if(listenCounts.size>64)listenCounts.delete(listenCounts.keys().next().value);}}});
})();
