/* 학습 음성(冥鳴ひまり, VOICEVOX) 켜짐 여부와 목소리. 속도는 1배로 고정 (2026-12-18).
   기기 설정만 읽는다. 학습 기록은 여기 없다. 예전 Kokoro 목소리·속도 설정 화면은 지웠다. */
(()=>{'use strict';
 const storage=()=>window.IROHA_SESSION_STORAGE;
 const enabled=()=>storage()?.getItem('jp_neural_voice_v1')==='on';
 const voices=()=>window.IROHA_VOICE_AUDIO?.voices?.()||[];
 const speaker=()=>{const want=storage()?.getItem('jp_neural_speaker_v1'),list=voices().map(v=>v.id);return list.includes(want)?want:list[0]||'';};
 const speed=()=>1;
 window.IROHA_NEURAL_VOICE=Object.freeze({play:()=>null,enabled,speaker,speed});
})();
