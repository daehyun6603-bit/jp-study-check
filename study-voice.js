/* Shared playback for prepared Japanese study recordings. If a recording is
   unavailable or ambiguous, the existing browser speech engine is retained.
   No user records or content data are mutated here. */
(()=>{'use strict';
 // 2026-12-20: 문법 정리 예문처럼 <b> 같은 꾸밈 태그가 붙은 문장도 같은 음성을 찾는다.
 const key=v=>String(v??'').replace(/<rt>[\s\S]*?<\/rt>|<rp>[\s\S]*?<\/rp>/g,'').replace(/<[^>]+>/g,'').normalize('NFC').replace(/[\u200b\u2060\ufeff\s。、．，,.！!？?「」『』（）()・…~～]/gu,'');
 const fold=v=>v.replace(/[ァ-ヶ]/g,c=>String.fromCharCode(c.charCodeAt(0)-0x60));
 const jp=/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u;
 const ko=/[가-힣ㄱ-ㅎㅏ-ㅣ]/u;
 const idPattern=/^[a-f0-9]{24}$/;
 const preparedPath=/^\/study-voice\/[a-z0-9_]{2,32}\/[a-f0-9]{24}-[a-f0-9]{12}\.mp3$/;
 const selectedVoice=(cat=index)=>{const ids=(cat?.voices||[]).map(v=>v.id),want=window.IROHA_NEURAL_VOICE?.speaker?.();return ids.includes(want)?want:ids[0]||want||'';};
 const enabled=()=>window.IROHA_NEURAL_VOICE?.enabled?.()===true;
 const pathPattern=/^\/study-voice\/[a-f0-9]{24}-[a-f0-9]{12}\.mp3$/;
 // 4판: 한 줄 배열로 줄인 목록. 3판과 같은 모양으로 펴서 아래 검사를 그대로 탄다.
 function expand(input){
  if(input?.version!==4||!Array.isArray(input.clips)||!input.packs||typeof input.voice!=='string')return input;
  const voice=input.voice;
  const clips=input.clips.map(r=>Array.isArray(r)&&/^[a-f0-9]{12}$/.test(r[1])?{id:r[0],text:r[2],reading:r[3]===0?r[2]:r[3],voice,url:'/study-voice/'+voice+'/'+r[0]+'-'+r[1]+'.mp3',sha12:r[1],seconds:r[4],validationStatus:'automated',...(Array.isArray(r[8])?{alt:r[8]}:{})}:null);
  return {...input,version:3,clips,compact:true};
 }
 function indexManifest(input){
  input=expand(input);
  const byWritten=new Map(),byReading=new Map(),byReadingFold=new Map(),clips=[];
  const add=(map,k,row)=>{if(!k)return;const list=map.get(k)||[];if(!list.some(x=>x.id===row.id))list.push(row);map.set(k,list);};
  if(![1,3].includes(input?.version)||input.version===3&&(input.engine!=='voicevox'||!input.voices||typeof input.voices!=='object')||!Array.isArray(input.clips))return {byWritten,byReading,byReadingFold,clips,credit:'',voices:[]};
  const prepared=input.version>=2,ids=new Set();
  const fallbackInfo=input.version===3&&input.fallbackVoices&&typeof input.fallbackVoices==='object'?Object.fromEntries(Object.entries(input.fallbackVoices).filter(([id,v])=>/^[a-z0-9_]{2,32}$/.test(id)&&v&&typeof v.label==='string').map(([id,v])=>[id,{id,label:v.label,credit:typeof v.credit==='string'?v.credit:'',fallback:true}])):{};
  const voiceInfo=input.version===3?Object.fromEntries(Object.entries(input.voices).filter(([id,v])=>/^[a-z0-9_]{2,32}$/.test(id)&&v&&typeof v.label==='string').map(([id,v])=>[id,{id,label:v.label,credit:typeof v.credit==='string'?v.credit:''}])):{};
  for(const r of input.clips){
   if(!r||!idPattern.test(r.id)||ids.has(r.id)||typeof r.text!=='string'||!jp.test(r.text)||ko.test(r.text)||typeof r.reading!=='string'||!jp.test(r.reading)||ko.test(r.reading)||!Number.isFinite(r.seconds)||r.seconds<=0||r.seconds>120)continue;
   if(prepared){if(r.validationStatus!=='automated'||!preparedPath.test(r.url)||!r.url.startsWith('/study-voice/'+r.voice+'/')||!Object.hasOwn(voiceInfo,r.voice)&&!Object.hasOwn(fallbackInfo,r.voice)||!(input.compact?r.sha12:/^[a-f0-9]{64}$/.test(r.sha256)&&r.sha256.slice(0,12))||!r.url.endsWith('-'+(input.compact?r.sha12:r.sha256.slice(0,12))+'.mp3'))continue;}
   else if(r.reviewStatus!=='approved'||!pathPattern.test(r.url)||!r.url.includes('/'+r.id+'-'))continue;
   ids.add(r.id);const item=Object.freeze({...r});clips.push(item);add(byWritten,key(r.text),item);add(byReading,key(r.reading),item);add(byReadingFold,fold(key(r.reading)),item);if(Array.isArray(r.alt))for(const a of r.alt.slice(0,4))if(typeof a==='string'&&jp.test(a)&&!ko.test(a)){add(byReading,key(a),item);add(byReadingFold,fold(key(a)),item);}
  }
  const used=new Set(clips.map(c=>c.voice)),voices=prepared?Object.values(voiceInfo).filter(v=>used.has(v.id)):[];
  const credit=[typeof input.credit==='string'?input.credit:'',...voices.map(v=>v.credit)].filter(Boolean).filter((v,i,a)=>a.indexOf(v)===i).join(' · ');
  const fallbackVoices=Object.keys(fallbackInfo).filter(id=>used.has(id));
  return {byWritten,byReading,byReadingFold,clips,version:input.version,credit,voices,fallbackVoices};
 }
 let index=indexManifest(window.IROHA_VOICE_ASSETS);
 let catalogState=index.clips.length?'ready':'idle',catalogRequest=null;
 function setCatalogState(state){
  catalogState=state;
  document.dispatchEvent(new CustomEvent('study-voice-catalog'));
 }
 function prepare(){
  if(index.clips.length)return Promise.resolve(true);
  if(catalogRequest)return catalogRequest;
  setCatalogState('loading');
  const script=document.createElement('script');
  script.src='./study-voice-manifest.js?v=6793e03e82';
  script.async=true;
  script.setAttribute('fetchpriority','low');
  catalogRequest=new Promise(resolve=>{
   const settle=ok=>{
    clearTimeout(timeout);script.onload=null;script.onerror=null;script.remove();catalogRequest=null;
    if(ok)index=indexManifest(window.IROHA_VOICE_ASSETS);
    const loaded=!!index.clips.length;
    if(loaded)performance.mark('study-voice-index-ready');
    setCatalogState(loaded?'ready':'error');
    resolve(loaded);
   };
   const timeout=setTimeout(()=>settle(false),12000);
   script.onload=()=>settle(true);script.onerror=()=>settle(false);
   document.head.append(script);
  });
  return catalogRequest;
 }
 function warm(){
  if(!enabled())return;
  const start=()=>{if(enabled())void prepare();};
  // Wait for the visible home frame before downloading or indexing audio.
  requestAnimationFrame(()=>requestAnimationFrame(()=>{
   if(typeof requestIdleCallback==='function')requestIdleCallback(start,{timeout:500});
   else setTimeout(start,0);
  }));
 }
 function resolve(input,preferredReading='',catalog=index){
  const k=key(input),r=key(preferredReading);if(!k||!jp.test(k)||ko.test(k))return null;
  const candidates=list=>{let rows=catalog.version>=2?list.filter(x=>x.voice===selectedVoice(catalog)):list;if(catalog.version>=2&&!rows.length&&catalog.fallbackVoices?.length)rows=list.filter(x=>catalog.fallbackVoices.includes(x.voice));if(!(catalog.version>=2))return rows;return [...new Map(rows.map(x=>[x.sha256||x.sha12,x])).values()];};
  let written=catalog.byWritten.get(k)||[];if(r&&written.some(x=>key(x.reading)===r))written=written.filter(x=>key(x.reading)===r);written=candidates(written);
  if(written.length>1){if(!(catalog.version>=3))return null;written=[written[0]];}
  const alias=candidates(catalog.byReading.get(k)||[]);
  if(written.length===1){if(catalog.version>=3)return written[0];if(!/\p{Script=Han}/u.test(k)&&alias.some(x=>catalog.version>=2?x.sha256!==written[0].sha256:x.id!==written[0].id))return null;return written[0];}
  if(alias.length===1||alias.length>1&&catalog.version>=3)return alias[0];
  // Readings now keep katakana words in katakana (サークル); recordings were
  // catalogued with hiragana readings. Match across the two only as a fallback.
  if(!written.length&&!alias.length&&catalog.byReadingFold){const folded=candidates(catalog.byReadingFold.get(fold(k))||[]);if(folded.length===1||folded.length>1&&catalog.version>=3)return folded[0];}
  return null;
 }
 // Only catalogued non-listening study recordings may replace synthesized speech.
 function allowed(){
  const screen=document.querySelector('.screen.active')?.id;
  if(screen==='screen-settings')return false;
  // 교재 화면(청해·독해)은 교재 원음만 쓰고 학습 음성으로 읽지 않는다 (2026-12-18: 쓰이지 않던 독해·단어 확인을 걷어냄, 동작은 같음).
  if(screen==='screen-exam')return false;
  return true;
 }
 let player=null,unlocked=false,unlockPending=false;
 const getPlayer=()=>{if(!player){player=new Audio();player.preload='none';}return player;};
 // iOS grants media playback from a trusted gesture. Reuse this exact element
 // for delayed automatic answer playback, without downloading a voice model.
 const silent='data:audio/wav;base64,UklGRpYDAABXQVZFZm10IBAAAAABAAEAIlYAAESsAAACABAAZGF0YXIDAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=';
 function unlock(event){
  if(!event.isTrusted||unlocked||unlockPending||document.hidden||typeof Audio!=='function'||!enabled()||!event.target?.closest?.('button,[role="button"],input,select'))return;
  if(!allowed())return;
  const a=getPlayer();if(mediaBusy())return;unlockPending=true;
  try{a.src=silent;const pending=a.play();Promise.resolve(pending).then(()=>{unlocked=true;if(a.src===silent)a.pause();}).catch(()=>{}).finally(()=>{unlockPending=false;});}catch{unlockPending=false;}
 }
 const mediaBusy=()=>!!window.app?.media?._speechFinish;
 for(const event of ['pointerdown','touchend','keydown'])document.addEventListener?.(event,unlock,{capture:true,passive:true});
 const clearTimers=media=>{for(const k of ['_speechWatchdog','_speechGapTimer','_speechResumeTimer'])clearTimeout(media[k]);};
 const MISSING='jp_voice_missing_v1';
 function missingList(){try{const v=JSON.parse(window.IROHA_SESSION_STORAGE?.getItem(MISSING)||'[]');return Array.isArray(v)?v.filter(x=>typeof x==='string'):[];}catch{return [];}}
 function noteMissing(text){const t=String(text??'').trim();if(!t||!jp.test(t)||ko.test(t)||t.length>300)return;const list=missingList();if(list.includes(t))return;list.push(t);try{window.IROHA_SESSION_STORAGE?.setItem(MISSING,JSON.stringify(list.slice(-500)));}catch{}document.dispatchEvent(new CustomEvent('study-voice-missing'));}
 function splitParts(input){return String(input??'').replace(/[~～〜]/gu,' ').split(/(?<=[。！？!?])|\n|→|⇒|\s*\/\s*|／/u).map(x=>x.trim()).filter(x=>x&&jp.test(x)||/^[A-DＡ-Ｄ][。.]?$/u.test(x));}
 function playParts(media,parts,rate,fallback,opts){
  const token=media._speechPartsToken=(Number(media._speechPartsToken)||0)+1;
  return (async()=>{let last={ok:true,reason:'ended'};for(const part of parts){if(media._speechPartsToken!==token)return {ok:false,reason:'superseded'};const r=await playOne(media,part,rate,()=>Promise.resolve({ok:false,reason:'unavailable'}),opts);if(!r||r.ok===false){last=r||{ok:false,reason:'unavailable'};break;}last=r;}return last;})();
 }
 function play(media,input,rate,fallback,opts={}){
  const {preview=false}=opts;
  if(document.hidden||!preview&&!allowed()||typeof Audio!=='function'||!index.clips.length||index.version>=2&&!enabled())return playOne(media,input,rate,fallback,opts);
  if(resolve(input))return playOne(media,input,rate,fallback,opts);
  const parts=splitParts(input);
  if(parts.length>1&&parts.every(p=>resolve(p)))return playParts(media,parts,rate,fallback,opts);
  noteMissing(input);
  return null;
 }
 function playOne(media,input,rate,fallback,{preview=false,useRequestedRate=false}={}){
  if(document.hidden||!preview&&!allowed()||typeof Audio!=='function')return null;
  if(!index.clips.length){
   if(enabled()&&catalogState==='idle')void prepare();
   // Do not delay an early gesture or queue a voice after the user moves on.
   return null;
  }
  if(index.version>=2&&!enabled())return null;
  const clip=resolve(input);if(!clip)return null;
  // Preserve the original stopping contract used by the app and the textbook
  // MP3 player. A recorded source is never fetched before the user's click.
  if(typeof media._speechFinish==='function')media._speechFinish({ok:false,reason:'superseded'});
  clearTimers(media);try{media.synth?.cancel()}catch{}
  const token=media._speechToken=(Number(media._speechToken)||0)+1;
  const srcReady=window.IROHA_CLAUDE_VOICE?window.IROHA_CLAUDE_VOICE.blobUrl(clip.url):Promise.resolve(clip.url);
  return srcReady.then(src=>{if(media._speechToken!==token)return {ok:false,reason:'superseded',token};
  try{getPlayer();player.pause();player.src=src;player.preservesPitch=true;player.webkitPreservesPitch=true;player.playbackRate=Math.max(.5,Math.min(useRequestedRate?1.5:1.25,Number(index.version>=2&&!useRequestedRate?1:rate)||1));}catch{return fallback();}
  return new Promise(resolvePromise=>{
   let settled=false,started=false,watchdog,startTimer;
   const current=()=>media._speechToken===token;
   const emit=(phase,extra={})=>{try{document.dispatchEvent(new CustomEvent('iroha-speech-part',{detail:{phase,token,...extra}}))}catch{}};
   const clear=()=>{clearTimeout(watchdog);clearTimeout(startTimer);player.onplaying=player.onended=player.onerror=null;};
   const finish=(result)=>{if(settled)return;settled=true;clear();if(current()){try{player.pause()}catch{};media._speechFinish=null;emit('finish');}resolvePromise({token,source:index.version>=2?'prepared-recording':'approved-recording',...result});};
   const failure=()=>{if(settled||!current())return;if(started){finish({ok:false,reason:'playback-failed'});return;}settled=true;clear();try{player.pause()}catch{}media._speechFinish=null;emit('finish');try{resolvePromise(Promise.resolve(fallback()))}catch{resolvePromise({ok:false,reason:'playback-failed',token})}};
   media._speechFinish=finish;
   player.onplaying=()=>{if(settled||!current()||player.currentSrc&&!player.currentSrc.endsWith(src))return;started=true;unlocked=true;clearTimeout(startTimer);emit('start',{index:0,part:{text:clip.text,displayText:clip.text,pauseAfter:0},planText:clip.text});};
   player.onended=()=>{if(settled||!current()||!started||player.currentSrc&&!player.currentSrc.endsWith(src))return;emit('end',{index:0,part:{text:clip.text,displayText:clip.text,pauseAfter:0},planText:clip.text});finish({ok:true,reason:'ended'});};
   player.onerror=failure;watchdog=setTimeout(failure,Math.min(180000,Math.max(12000,clip.seconds*1000/(player.playbackRate||1)+10000)));
   startTimer=setTimeout(()=>{if(!started)failure()},2500);
   try{Promise.resolve(player.play()).catch(failure)}catch{failure()}
  });}).catch(()=>fallback());
 }
 window.IROHA_VOICE_AUDIO=Object.freeze({indexManifest,resolve,play,missingList,prepare,warm,catalogState:()=>catalogState,voices:()=>(index.voices||[]).slice(),credit:()=>index.credit||'',get count(){return index.clips.length}});
})();
