// Loaded on the first visit to examples, conversation, or grammar.
export function renderLibraryDetails(e,library){
const $platform=library.platform,$data=library.data;
const status=$platform.document.getElementById("libVocabResultStatus"),n=$platform.document.getElementById("libBody"),r=$platform.document.getElementById("grammarCards");
if(e==="grammar"){
$platform.document.getElementById("libTitle").innerText="문법 정리",r.style.display="flex",r.style.textAlign="left";
const e=[];
if(library.context.libChapter==='all')e.push(`<details class="gr-card gr-note-card phase6-contrast"><summary><div><div class="gr-title">헷갈리는 부정 연결 표현</div><p>ないで · なくて · なく · ではない</p></div><span class="gr-open-label">열기</span></summary><div class="gr-note-body"><section class="gr-note-section"><h4>부정 형태와 연결 방법</h4><div class="gr-rule"><b lang="ja">ないで</b> — 동사 부정 + で: ~하지 않고 / ~하지 마세요(ないでください).</div><div class="gr-ex notranslate"><span lang="ja">朝ご飯を食べないで出かけた。</span><br><span lang="ko">아침을 먹지 않고 외출했다.</span></div><div class="gr-rule"><b lang="ja">なくて</b> — ない의 て형: 원인·이유, 상태 연결 등에 사용.</div><div class="gr-ex notranslate"><span lang="ja">お金がなくて困った。</span><br><span lang="ko">돈이 없어서 곤란했다.</span></div><div class="gr-rule"><b lang="ja">なく</b> — ない의 연용형: 문어적 연결 또는 なくなる 등.</div><div class="gr-ex notranslate"><span lang="ja">時間がなく、参加できなかった。</span><br><span lang="ko">시간이 없어 참가하지 못했다.</span></div><div class="gr-rule"><b lang="ja">ではない</b> — 명사·な형용사의 부정 서술. 연결형은 ではなく / ではなくて.</div><div class="gr-ex notranslate"><span lang="ja">学生ではなく、会社員です。</span><br><span lang="ko">학생이 아니라 회사원입니다.</span></div><div class="gr-note">ないで와 なくて는 문맥에 따라 일부 겹치므로 원인·동반 상황·요청의 의미를 확인하세요.</div><div class="gr-note"><b>관련 교재:</b> 독해 245쪽 PART 6, 11번(起きないで → 起きなくて). 교재 메뉴에서 해당 문제를 찾아 연습하세요.</div></section><section class="gr-note-section"><h4>스스로 확인하기 (기록에 반영되지 않음)</h4><details><summary>약을 먹지 않고 잤다 → 어떤 표현?</summary><div class="gr-ex notranslate" lang="ja">薬を飲まないで寝た。</div></details><details><summary>시간이 없어서 못 갔다 → 어떤 표현?</summary><div class="gr-ex notranslate" lang="ja">時間がなくて行けなかった。</div></details></section></div></details>`);
if(status)status.textContent=($data.CoreDB.grammar.filter(x=>library.actions.libHasCh(x.ch)).length+(library.context.libChapter==="all"?1:0))+"개 문법";return $data.CoreDB.chapters.filter(e=>library.actions.libHasCh(e)).forEach(t=>{const n=$data.CoreDB.grammar.filter(e=>e.ch===t);n.length>0&&(e.push(`<div class="gr-ch-head">${t}장 · ${n.length}개 문법</div>`),n.forEach((t,n)=>{e.push(library.actions._renderGrammarRuleCard(t,"all"!==library.context.libChapter&&0===n));}));}),void(r.innerHTML=e.join(""));
}
else if("sentence"===e){
$platform.document.getElementById("libTitle").innerText="예문";
let t=(0,$data.getExerciseSentenceRows)().filter(e=>library.actions.libHasCh(e.ch));
library.context.libCache&&library.context.libCacheType===e||(library.context.libCache=[...t].sort((a,b)=>Number(a.ch)-Number(b.ch)),library.context.libCacheType=e);
const s=[];
library.context.libCache.forEach((e,i)=>{if(i===0||library.context.libCache[i-1].ch!==e.ch)s.push(`<tr class="lib-section-row"><td><span>${e.ch}장</span></td></tr>`);s.push(`<tr class="lib-sentence-row"><td>\n                    <div class="lib-sentence-head">\n                        <button type="button" class="notranslate lib-sentence-ja lib-resource-speech" aria-label="예문 듣기" onclick="window.app.media.speak(this.dataset.speech)" data-speech="${(0,$data.escapeHTML)(e.ex_h||e.ex_j)}"><span class="lib-japanese-text" lang="ja">${(0,$data.furigana)(e.ex_j,e.ex_h)}</span><span class="lib-sound-icon" aria-hidden="true">${window.IROHA_STUDY_MARKUP.icon("speaker",16)}</span></button>\n                    </div>\n                    <button type="button" class="lib-mask chat-meaning-mask" data-answer-kind="translation" aria-label="예문 해석 보기" aria-expanded="false" onclick="window.app.toggleLibraryMeaning(this,'예문')"><span lang="ko">${e.ex_m}</span></button>\n                </td></tr>`);}),n.innerHTML=s.length?s.join(""):'<tr class="lib-empty-row"><td><div class="lib-empty-state" role="status">선택한 범위에 독립 예문이 없어요.<small>전체 범위 또는 해당 장의 회화를 확인해 주세요.</small></div></td></tr>';if(status)status.textContent=library.context.libCache.length+"개 예문";
}
else if("dialogue"===e){
$platform.document.getElementById("libTitle").innerText="회화";
const e=[];
const scenes=$data.CoreDB.dialogue.filter(x=>library.actions.libHasCh(x.ch));if(status)status.textContent=scenes.length+"개 장면 · "+scenes.reduce((sum,g)=>sum+g.lines.length,0)+"개 문장";$data.CoreDB.chapters.filter(e=>library.actions.libHasCh(e)).forEach(t=>{const n=$data.CoreDB.dialogue.filter(e=>e.ch===t);if(n.length)e.push(`<tr class="lib-section-row"><td colspan="2"><span>${t}장</span></td></tr>`);0!==n.length&&n.forEach(t=>{const n=[];t.lines.forEach(e=>{n.includes(e.speaker)||n.push(e.speaker);});const s=String(t.title||"본문 회화").replace(/^会話\s*\d+\s*:\s*/,""),r=t.lines.map((e,t)=>`<div class="chat-msg ${Math.max(0,n.indexOf(e.speaker))%2==0?"left":"right"}" data-turn="${t+1}" data-speaker="${(0,$data.escapeHTML)(e.speaker||"")}">\n                            <div class="chat-avatar notranslate" aria-hidden="true">${String(e.speaker||"?").trim().slice(0,1)}</div>\n                            <div class="chat-stack">\n                                <div class="chat-speaker notranslate"><span>${e.speaker}</span></div>\n                                <div class="chat-bubble">\n                                    <button type="button" class="chat-ja notranslate lib-resource-speech" aria-label="회화 문장 듣기" onclick="window.app.media.speak(this.dataset.speech)" data-speech="${(0,$data.escapeHTML)(e.h||e.j)}"><span class="lib-japanese-text" lang="ja">${(0,$data.furigana)(e.j,e.h)}</span><span class="lib-sound-icon" aria-hidden="true">${window.IROHA_STUDY_MARKUP.icon("speaker",16)}</span></button>\n                                    <button type="button" class="lib-mask chat-meaning-mask" data-answer-kind="translation" aria-label="회화 해석 보기" aria-expanded="false" onclick="window.app.toggleLibraryMeaning(this,'회화')"><span lang="ko">${e.m}</span></button>\n                                </div>\n                            </div>\n                        </div>`).join("");const roles=n.map(x=>`<button type="button" class="chat-role" data-role="${(0,$data.escapeHTML)(x)}" aria-pressed="false">${(0,$data.escapeHTML)(x)} 역할</button>`).join("");e.push(`<tr class="dialogue-scene-row"><td colspan="2" class="dialogue-cell"><section class="chat-scene"><div class="chat-scene-title"><div><strong>${s}</strong></div></div><div class="chat-practice" role="group" aria-label="회화 연습"><button type="button" class="chat-play" aria-pressed="false">${playLabel(false)}</button>${roles}</div><div class="chat-thread">${r}</div></section></td></tr>`);});}),n.innerHTML=e.join("");installDialoguePractice($platform,n);
}window.IROHA_SHARED_UI?.refreshLibraryContent($platform.document.getElementById("libResults"));
}

/* Conversation role practice (2026-12-05).
   Pick a speaker: their lines hide the Japanese and show the Korean, so the
   learner recalls the line first and taps to check it. "대화 듣기" plays the
   scene in order and waits at the learner's own lines until they reveal them. */
let playing=null;
// 대화 듣기 / 멈춤: the shared line icons with a word (2026-12-18, no ▶ ■ text glyphs).
const playLabel=on=>(window.IROHA_STUDY_MARKUP?.icon?.(on?"stop":"play",16)||"")+"<span>"+(on?"멈춤":"대화 듣기")+"</span>";
function installDialoguePractice($platform,body){
 if(body.dataset.practiceReady)return;
 body.dataset.practiceReady="1";
 body.addEventListener("click",event=>{
  const role=event.target.closest?.(".chat-role"),play=event.target.closest?.(".chat-play"),line=event.target.closest?.(".chat-msg.chat-hidden .chat-ja");
  if(role){setRole(role.closest(".chat-scene"),role);return;}
  if(play){togglePlay(play.closest(".chat-scene"),play);return;}
  if(line){event.preventDefault();event.stopPropagation();reveal(line.closest(".chat-msg"));}
 },true);
}
function setRole(scene,button){
 const next=button.getAttribute("aria-pressed")==="true"?"":button.dataset.role;
 for(const b of scene.querySelectorAll(".chat-role"))b.setAttribute("aria-pressed",String(b.dataset.role===next&&!!next));
 scene.dataset.role=next;
 for(const msg of scene.querySelectorAll(".chat-msg")){
  const mine=!!next&&msg.dataset.speaker===next;
  msg.classList.toggle("chat-hidden",mine);
  const mask=msg.querySelector(".chat-meaning-mask");
  if(mine&&mask&&mask.getAttribute("aria-expanded")!=="true")window.app?.toggleLibraryMeaning?.(mask,"회화");
 }
}
function speakLine(msg){
 const text=msg.querySelector(".chat-ja")?.dataset.speech;
 try{return Promise.resolve(window.app?.media?.speak?.(text)).catch(()=>{});}catch{return Promise.resolve();}
}
function reveal(msg){
 msg.classList.remove("chat-hidden");
 msg.dispatchEvent(new CustomEvent("chat-revealed"));
 if(!msg.classList.contains("chat-current"))void speakLine(msg);
}
async function togglePlay(scene,button){
 if(playing){playing.stop();if(playing.scene===scene){return;}}
 const run={scene,stopped:false,stop(){this.stopped=true;button.setAttribute("aria-pressed","false");button.innerHTML=playLabel(false);scene.querySelector(".chat-current")?.classList.remove("chat-current");try{window.app?.stopAllAudio?.()}catch{};playing=null;}};
 playing=run;button.setAttribute("aria-pressed","true");button.innerHTML=playLabel(true);
 for(const msg of scene.querySelectorAll(".chat-msg")){
  if(run.stopped||!scene.isConnected)return;
  scene.querySelector(".chat-current")?.classList.remove("chat-current");
  msg.classList.add("chat-current");
  msg.scrollIntoView({block:"nearest",behavior:"smooth"});
  if(msg.classList.contains("chat-hidden"))await new Promise(done=>msg.addEventListener("chat-revealed",done,{once:true}));
  if(run.stopped)return;
  await speakLine(msg);
  await new Promise(r=>setTimeout(r,350));
 }
 if(!run.stopped)run.stop();
}
