/* 한자 읽기 카드: 본체 앱 안 화면 (2026-12-16). 예전 별도 페이지
   예전 한자 카드 페이지와 같은 카드 규칙·기록을 그대로 쓴다. */
const VIEW = document.createElement('div');
VIEW.id = 'kanjiCardsView'; VIEW.className = 'kc-root';
VIEW.setAttribute('role', 'dialog'); VIEW.setAttribute('aria-label', '한자 읽기 카드');
// 2026-12-17: 머리줄은 청해, 독해, 오답 화면과 같은 공통 머리줄(.study-head)이다. 읽는 법은 정답 전까지 가림.
const HEAD = '<div class="study-head"><button type="button" class="icon-btn back-btn" data-kc-close aria-label="한자·문법으로 돌아가기">' +
 (window.IROHA_STUDY_MARKUP?.backIcon || '') + '</button><div class="study-head-text"><b>한자 읽기 카드</b><small id="kc-head-sub"></small></div>' +
 (window.IROHA_READING ? window.IROHA_READING.html(false, true) : '') + '</div>';
VIEW.innerHTML = '<main class="wrap">' + "" + HEAD + " <section class=\"progress-card\" aria-label=\"오늘 분량\"> <div class=\"progress-head\"><strong id=\"kc-progress-text\">오늘 학습</strong><span id=\"kc-mix\"></span></div> <progress id=\"kc-progress\" max=\"30\" value=\"0\" aria-label=\"오늘 학습 진행\"></progress> <p id=\"kc-sync\" role=\"status\">학습 기록 불러오는 중…</p> </section> <nav aria-label=\"한자 카드 메뉴\"> <button id=\"kc-study-tab\" type=\"button\" aria-pressed=\"true\">오늘 학습</button> <button id=\"kc-wrong-tab\" type=\"button\" aria-pressed=\"false\">오답 복습</button> </nav> <div class=\"connection\"> <p id=\"kc-message\" role=\"status\"></p> <button id=\"kc-retry\" type=\"button\" hidden>다시 연결</button> <span id=\"kc-sign-in\" hidden></span> </div> <section id=\"kc-study\" aria-label=\"한자 카드\"> <div id=\"kc-waiting-with-card\"></div> <section id=\"kc-practice\" class=\"practice-panel\" aria-labelledby=\"kc-practice-title\" hidden> <div class=\"practice-header\"> <h2 id=\"kc-practice-title\">대기 중 오답</h2> <p id=\"kc-practice-progress\" role=\"status\"></p> <button id=\"kc-practice-back\" class=\"icon-btn\" type=\"button\" aria-label=\"오답 복습 목록으로\"><svg class=\"design-back-icon\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.8\" stroke-linecap=\"round\" stroke-linejoin=\"round\" aria-hidden=\"true\"><path d=\"m14 5-7 7 7 7\"/></svg></button> </div> <p id=\"kc-practice-note\">오늘 분량과 복습 일정에는 반영되지 않아요.</p> </section> <div id=\"kc-card\" class=\"card\" hidden> <span class=\"tag\" id=\"kc-kind\"></span> <div class=\"prompt\"><div class=\"kanji\" lang=\"ja\" id=\"kc-word\"></div><p id=\"kc-cue\"></p></div> <div class=\"answer-slot\"> <div id=\"kc-hint\">읽는 법을 골라 보세요.</div> <div id=\"kc-choices\" class=\"choices\" role=\"group\" aria-label=\"읽는 법 고르기\"></div> <div id=\"kc-answer\" class=\"answer\" hidden tabindex=\"-1\"> <p id=\"kc-verdict\" class=\"verdict\" role=\"status\"></p> <div class=\"reading\"><span lang=\"ja\" id=\"kc-reading\"></span><button id=\"kc-listen\" type=\"button\">듣기</button></div> <div id=\"kc-meaning\"></div> <div id=\"kc-bridge\" class=\"bridge\" aria-label=\"한자음으로 풀어 보기\"></div> <p id=\"kc-chosen-note\" class=\"chosen-note\"></p> <div id=\"kc-family\" class=\"family\" aria-label=\"같은 한자가 든 단어\"></div> </div> </div> </div> <div class=\"actions\" id=\"kc-actions\" hidden> <button id=\"kc-reveal\" class=\"miss\" type=\"button\">모르겠어요</button> <button id=\"kc-miss\" class=\"miss\" type=\"button\" hidden>모름</button> <button id=\"kc-know\" class=\"primary\" type=\"button\" hidden>다음</button> <button id=\"kc-practice-next\" class=\"primary\" type=\"button\" hidden>다음 카드</button> </div> <div class=\"card finish\" id=\"kc-finish\" hidden> <h2 id=\"kc-finish-title\" tabindex=\"-1\">오늘 분량 완료</h2><p id=\"kc-finish-note\"></p> <button class=\"primary\" id=\"kc-wrong-continue\" type=\"button\" hidden>다음 오답 보기</button> <div id=\"kc-waiting-with-summary\"> <div id=\"kc-waiting\" class=\"waiting\" hidden> <p id=\"kc-waiting-count\"></p> <p id=\"kc-waiting-date\"></p> <button id=\"kc-waiting-open\" type=\"button\">대기 중 오답 확인하기</button> </div> </div> </div> <p class=\"repeats\" id=\"kc-repeats\"></p> </section>" + '</main>';
document.body.append(VIEW);
document.documentElement.classList.add('kc-open');
const $ = id => document.getElementById('kc-' + id);

const endpoint = '/api/study-kanji-cards';
const labels = {new:'새 카드', review:'복습', spaced:'다시 확인', retry:'오늘 다시 보기'};
const WRONG_BATCH = 10;
const dateLabel = new Intl.DateTimeFormat('ko-KR',{timeZone:'UTC',month:'long',day:'numeric'});
let cards = new Map(), progress = null, current = null, revealed = false;
let busy = false, loading = false, pending = null, retryTimer;
let view = new URLSearchParams(location.search).get('view') === 'wrong' ? 'wrong' : 'daily';
let wrongChecked = 0, activeItem = null, ready = false;
let practiceIds = [], practiceChecked = 0;
let hanja = {}, choice = null; // choice: {id, options, chosen, correct}
let splits = {};                // card id -> [[kanji, reading, plain reading if it changed]]
let practiceSource = 'waiting', practiceReason = null; // practice from waiting misses, or one mistake type

// ---- reading choices ----
const VOICE = {か:'が',き:'ぎ',く:'ぐ',け:'げ',こ:'ご',さ:'ざ',し:'じ',す:'ず',せ:'ぜ',そ:'ぞ',た:'だ',ち:'ぢ',つ:'づ',て:'で',と:'ど',は:'ば',ひ:'び',ふ:'ぶ',へ:'べ',ほ:'ぼ'};
const UNVOICE = Object.fromEntries(Object.entries(VOICE).map(([a, b]) => [b, a]));
const HALF = {は:'ぱ',ひ:'ぴ',ふ:'ぷ',へ:'ぺ',ほ:'ぽ'};
const O_ROW = new Set('おこごそぞとどのほぼぽもよろょ'), E_ROW = new Set('えけげせぜてでねへべぺめれ');
const SMALL = {ゃ:'や',ゅ:'ゆ',ょ:'よ'}, BIG = {や:'ゃ',ゆ:'ゅ',よ:'ょ'};
const GEM = new Set('かきくけこさしすせそたちつてとぱぴぷぺぽ');
function variants(r) {
 const out = new Set(), at = (i, t, cut = 1) => out.add(r.slice(0, i) + t + r.slice(i + cut));
 for (let i = 0; i < r.length; i++) {
  const c = r[i];
  if (VOICE[c]) at(i, VOICE[c]);
  if (UNVOICE[c]) at(i, UNVOICE[c]);
  if (HALF[c]) at(i, HALF[c]);
  if (SMALL[c]) at(i, SMALL[c]);
  if (BIG[c] && i > 0 && 'きぎしじちにひびぴみり'.includes(r[i - 1])) at(i, BIG[c]);
  if (c === 'う' && i > 0 && (O_ROW.has(r[i - 1]) || r[i - 1] === 'ゅ')) at(i, '');
  if (c === 'い' && i > 0 && E_ROW.has(r[i - 1])) at(i, '');
  if ((O_ROW.has(c) || c === 'ゅ') && r[i + 1] !== 'う' && i < r.length - 1) at(i + 1, 'う', 0);
  if (c === 'っ') at(i, '');
  if (i > 0 && GEM.has(c) && r[i - 1] !== 'っ' && r[i - 1] !== 'ん') at(i, 'っ' + c);
 }
 out.delete(r);
 return [...out].filter(v => v && /^[ぁ-ゖー]+$/.test(v));
}
const shuffle = list => window.Iroha.util.shuffled(list);
function makeChoices(card) {
 const right = card.reading, picks = new Set();
 const real = new Set([...cards.values()].map(c => c.reading));
 const near = shuffle(variants(right));
 // Prefer a look-alike that is itself a real word, then sound-alikes, then
 // readings of words that share a kanji, then words of similar length.
 for (const v of near) if (real.has(v) && picks.size < 1) picks.add(v);
 for (const v of near) if (picks.size < 2) picks.add(v);
 const kanji = [...card.text].filter(ch => /\p{Script=Han}/u.test(ch));
 const kin = shuffle([...cards.values()].filter(c => c.id !== card.id && c.reading !== right && kanji.some(k => c.text.includes(k))).map(c => c.reading));
 for (const v of kin) if (picks.size < 3) picks.add(v);
 for (const v of near) if (picks.size < 3) picks.add(v);
 const similar = shuffle([...cards.values()].filter(c => c.reading !== right && Math.abs(c.reading.length - right.length) <= 1).map(c => c.reading));
 for (const v of similar) if (picks.size < 3) picks.add(v);
 picks.delete(right);
 return shuffle([right, ...[...picks].slice(0, 3)]);
}
function renderChoices() {
 const box = $('choices');
 box.textContent = '';
 box.dataset.covered = 'false';
 if (!current || !choice) return;
 // Recall first: the hiragana choices stay covered until asked for.
 if (!revealed && !choice.shown) {
  box.dataset.covered = 'true';
  const cover = document.createElement('button');
  cover.type = 'button';
  cover.className = 'choices-cover';
  cover.textContent = '속으로 읽어 본 뒤 선택지 보기';
  cover.onclick = () => {
   if (!choice || revealed) return;
   choice.shown = true;
   renderChoices();
   $('hint').textContent = '읽는 법을 골라 보세요.';
   box.querySelector('button')?.focus({preventScroll:true});
  };
  box.append(cover);
  $('hint').textContent = '먼저 소리 내어 읽어 보세요.';
  return;
 }
 for (const option of choice.options) {
  const b = document.createElement('button');
  b.type = 'button';
  b.lang = 'ja';
  b.textContent = option;
  if (revealed) {
   b.disabled = true;
   if (option === current.reading) b.dataset.state = 'right';
   else if (option === choice.chosen) b.dataset.state = 'wrong';
  }
  b.onclick = () => pick(option);
  box.append(b);
 }
}
const FINAL = {1:['ㄱ','く·き'],4:['ㄴ','ん'],8:['ㄹ','つ·ち'],16:['ㅁ','ん'],17:['ㅂ','う'],21:['ㅇ','う·い']};
function renderExplanation() {
 const verdict = $('verdict'), bridge = $('bridge'), family = $('family'), note = $('chosen-note');
 bridge.textContent = ''; family.textContent = ''; note.textContent = '';
 if (!current || !revealed || !choice) { verdict.textContent = ''; return; }
 verdict.dataset.ok = String(choice.correct);
 verdict.textContent = choice.correct ? '정답이에요' : choice.chosen ? '아쉬워요' : '정답을 확인하세요';
 // One line: how the word's reading is built from each kanji's reading,
 // with sound changes such as さら→ざら marked.
 const parts = splits[current.id];
 if (parts?.length) {
  const line = document.createElement('p'); line.className = 'split-line'; line.lang = 'ja';
  parts.forEach(([kanji, reading, plain], i) => {
   if (i) line.append(document.createTextNode(' + '));
   const k = document.createElement('b'); k.textContent = kanji;
   const r = document.createElement('span'); r.textContent = ' ' + (plain ? plain + '→' : '');
   if (plain) { const m = document.createElement('mark'); m.textContent = reading; r.append(m); } else r.append(reading);
   line.append(k, r);
  });
  bridge.append(line);
 }
 // 2026-12-06: the hanja-reading rows and related words are no longer shown.
 for (const ch of []) {
  const ko = hanja[ch], code = ko.charCodeAt(0) - 0xAC00, rule = FINAL[code >= 0 ? code % 28 : -1];
  const row = document.createElement('div'); row.className = 'bridge-row';
  const k = document.createElement('span'); k.className = 'kanji'; k.lang = 'ja'; k.textContent = ch;
  const b = document.createElement('b'); b.textContent = ko;
  row.append(k, b);
  if (rule) { const r = document.createElement('span'); r.className = 'rule'; r.textContent = rule[0] + '받침 → ' + rule[1]; row.append(r); }
  bridge.append(row);
 }
 if (!choice.correct && choice.chosen) {
  const owner = [...cards.values()].find(c => c.reading === choice.chosen && c.id !== current.id);
  const why = REASON_LABEL[mistake(choice.chosen, current.reading)];
  verdict.textContent = '아쉬워요 · ' + why;
  note.textContent = owner ? '고른 「' + choice.chosen + '」는 「' + owner.text + '」(' + owner.meanings[0] + ')의 읽기예요.' : '고른 「' + choice.chosen + '」는 이 단어의 읽기가 아니에요. 탁음·장음·촉음을 확인해 보세요.';
 }
 const kanji = [...current.text].filter(ch => /\p{Script=Han}/u.test(ch));
 for (const c of []) {
  const s = document.createElement('span'); s.lang = 'ja';
  s.textContent = c.text + ' ' + c.reading + ' · ' + c.meanings[0];
  family.append(s);
 }
}
const REASON_LABEL = {voicing:'탁음·반탁음', long:'장음', sokuon:'촉음(っ)', yoon:'요음(ゃゅょ)', word:'다른 단어와 혼동', other:'읽기 혼동', unknown:'몰랐음'};
const plain = r => r.replace(/[がぎぐげござじずぜぞだぢづでどばびぶべぼぱぴぷぺぽ]/g, c => UNVOICE[c] || {ぱ:'は',ぴ:'ひ',ぷ:'ふ',ぺ:'へ',ぽ:'ほ'}[c] || c);
function mistake(chosen, right) {
 if (!chosen) return 'unknown';
 if (plain(chosen) === plain(right)) return 'voicing';
 if (chosen.replace(/っ/g, '') === right.replace(/っ/g, '')) return 'sokuon';
 const big = t => t.replace(/[ゃゅょ]/g, c => SMALL[c]);
 if (big(chosen) === big(right)) return 'yoon';
 const short = t => t.replace(/(?<=[おこごそぞとどのほぼぽもよろょゅ])う|(?<=[えけげせぜてでねへべぺめれ])い/g, '');
 if (short(chosen) === short(right)) return 'long';
 if ([...cards.values()].some(c => c.reading === chosen && c.reading !== right)) return 'word';
 return 'other';
}
function pick(option) {
 if (!current || revealed || loading || busy || pending || !choice) return;
 choice.chosen = option;
 choice.correct = option === current.reading;
 openAnswer();
}
function openAnswer() {
 revealed = true;
 renderChoices();
 renderExplanation();
 controls();
 $('answer').focus({preventScroll:true});
 if (preference('jp_auto_tts') !== 'off') speak(current);
}

// 2026-12-17: read settings from the app's own storage. This file used to replace
// window.IROHA_SESSION_STORAGE, which emptied every learning record on screen.
const preference = key => { try { return window.IROHA_SESSION_STORAGE?.getItem?.(key) ?? localStorage.getItem(key); } catch { return null; } };
const synth = window.speechSynthesis;
const media = {synth};
function speak(word) {
 if (!word) return;
 const fallback = () => {
  if (!synth) return Promise.resolve({ok:false});
  synth.cancel();
  const utterance = new SpeechSynthesisUtterance(word.reading);
  utterance.lang = 'ja-JP';
  utterance.rate = .9;
  const voices = synth.getVoices();
  utterance.voice = voices.find(v => /^ja/i.test(v.lang) && v.voiceURI === preference('jp_voice_uri')) ??
   voices.find(v => /^ja/i.test(v.lang)) ?? null;
  synth.speak(utterance);
  return Promise.resolve({ok:true});
 };
 window.IROHA_VOICE_AUDIO?.play(media,word.reading,.9,fallback) ?? fallback();
}
function stopSound() {
 media._speechFinish?.({ok:false,reason:'navigation'});
 synth?.cancel();
}

function feedback(text = '', retry = false, signIn = false) {
 $('message').textContent = text;
 $('retry').hidden = !retry;
 $('sign-in').hidden = !signIn;
}

function controls() {
 const card = !!current, blocked = loading || busy || !!pending;
 const practicing = view === 'practice';
 $('card').hidden = !card;
 $('card').dataset.mode = view;
 $('kind').hidden = practicing;
 $('actions').hidden = !card;
 $('finish').hidden = !progress || card || !!activeItem;
 $('wrong-continue').disabled = blocked;
 $('waiting-open').disabled = blocked;
 $('study-tab').setAttribute('aria-pressed',String(view === 'daily'));
 $('wrong-tab').setAttribute('aria-pressed',String(view !== 'daily'));
 $('reveal').hidden = revealed;
 $('hint').hidden = revealed;
 $('answer').hidden = !revealed;
 $('miss').hidden = true;
 $('choices').hidden = !card;
 $('know').hidden = !revealed || practicing;
 $('practice-next').hidden = !revealed || !practicing;
 for (const id of ['reveal','miss','know','practice-next','practice-back']) $(id).disabled = blocked;
}

function draw(next, focus = false) {
 if (progress?.day !== next.day) {
  wrongChecked = 0;
  if (view === 'practice') {
   view = 'wrong';
   practiceIds = [];
   practiceChecked = 0;
  }
 }
 const wrongView = view === 'wrong';
 const practicing = view === 'practice';
 const waitingIds = next.waitingIds ?? [];
 if (practicing) {
  const available = practiceSource === 'type'
   ? new Set(Object.entries(next.reasons || {}).filter(([, r]) => r === practiceReason).map(([id]) => id))
   : new Set(waitingIds);
  practiceIds = practiceIds.filter(id => available.has(id));
 }
 const practiceItem = practiceIds[0] ? {id:practiceIds[0],kind:'practice'} : null;
 const item = practicing ? practiceItem : wrongView ? (wrongChecked < WRONG_BATCH ? next.wrongNext : null) : next.next;
 const changed = progress?.day !== next.day || progress?.revision !== next.revision ||
  activeItem?.id !== item?.id || activeItem?.kind !== item?.kind;
 progress = next;
 activeItem = item;
 if (changed) { revealed = false; stopSound(); }
 if (changed || choice?.id !== item?.id) choice = item && cards.has(item.id) ? {id:item.id, options:makeChoices(cards.get(item.id)), chosen:null, correct:false, shown:false} : null;
 current = item ? cards.get(item.id) : null;
 if (current) {
  if (!practicing) {
   $('kind').textContent = labels[item.kind];
   $('kind').dataset.kind = item.kind;
  }
  $('word').textContent = current.text;
  const lastWhy = item.kind !== 'new' && next.reasons?.[item.id];
  $('cue').textContent = [current.cue ? '뜻 힌트 · ' + current.cue : '', lastWhy ? '지난번 실수 · ' + REASON_LABEL[lastWhy] : ''].filter(Boolean).join('  ');
  $('reading').textContent = current.reading;
  $('meaning').textContent = current.meanings.join(' / ');
 }
 renderChoices();
 renderExplanation();
 $('progress-text').textContent = (next.completed === next.limit ? '오늘 학습 완료' : '오늘 학습') +
  ' · ' + next.completed + '/' + next.limit + '개';
 $('mix').textContent = '복습 ' + next.reviewCount + ' · 새 카드 ' + next.newCount;
 $('head-sub').textContent = '오늘 ' + next.completed + ' / ' + next.limit;
 $('progress').max = next.limit;
 $('progress').value = next.completed;
 $('repeats').textContent = next.repeats ? '오늘 다시 볼 단어 ' + next.repeats + '개' : '';
 $('wrong-tab').textContent = next.wrongCount ? '오답 복습 · ' + next.wrongCount + '개' : '오답 복습';
 const waiting = $('waiting');
 const showWaiting = wrongView && waitingIds.length > 0;
 waiting.hidden = !showWaiting;
 if (showWaiting) {
  const container = $(item ? 'waiting-with-card' : 'waiting-with-summary');
  if (waiting.parentElement !== container) container.append(waiting);
  $('waiting-count').textContent = '대기 중인 오답 ' + next.wrongWaiting + '개';
  $('waiting-date').textContent = Number.isFinite(next.nextWrongDay)
   ? '다음 복습: ' + dateLabel.format(next.nextWrongDay * 86_400_000) : '';
 }
 $('practice').hidden = !practicing;
 renderReasonSets(next, wrongView && !practicing);
 if (practicing) {
  $('practice-title').textContent = practiceSource === 'type' ? REASON_LABEL[practiceReason] + ' 연습' : '대기 중 오답';
  $('practice-progress').hidden = !item;
  $('practice-note').hidden = !item;
  if (item) {
   $('practice-progress').textContent = (practiceChecked + 1) + ' / ' + (practiceChecked + practiceIds.length);
  }
  $('practice-next').textContent = practiceIds.length === 1 ? '완료' : '다음 카드';
 }
 const anotherBatch = wrongView && !item && next.wrongCount > 0;
 $('wrong-continue').hidden = !anotherBatch;
 const title = $('finish-title'), note = $('finish-note');
 if (practicing) {
  title.textContent = practiceSource === 'type' ? REASON_LABEL[practiceReason] + ' 연습 완료' : '대기 중 오답 확인 완료';
  note.textContent = practiceChecked ? practiceChecked + '개를 다시 확인했어요.' : '다시 확인할 카드가 없어요.';
 } else if (!wrongView) {
  title.textContent = '오늘 분량 완료';
  note.textContent = next.completed === next.limit ? '오늘 ' + next.limit + '개를 마쳤어요.' : '오늘 풀 수 있는 카드를 모두 확인했어요.';
 } else if (anotherBatch) {
  title.textContent = '이번 오답 ' + WRONG_BATCH + '개 완료';
  note.textContent = '오늘 볼 오답 ' + next.wrongCount + '개 남았어요.';
 } else if (pending) {
  title.textContent = '오답 기록 확인 중';
  note.textContent = '저장이 끝나면 오늘 볼 오답이 표시돼요.';
 } else {
  title.textContent = wrongChecked ? '오늘 오답 복습 완료' : '지금 복습할 오답이 없어요';
  note.textContent = showWaiting || wrongChecked ? '' : '한자 카드에서 모름을 누르면 여기에 표시돼요.';
 }
 controls();
 if (focus) (current ? $('reveal') : anotherBatch ? $('wrong-continue') : $('finish-title')).focus({preventScroll:true});
}

function network(path, options) {
 return fetch(path,{cache:'no-store',credentials:'same-origin',signal:AbortSignal.timeout(12000),...options});
}

async function ensureWord(next) {
 const ids = [next.next?.id,next.wrongNext?.id,...(next.waitingIds ?? [])].filter(Boolean);
 if (ids.some(id=>!cards.has(id))) {
  await loadCatalog();
  if (ids.some(id=>!cards.has(id))) throw Error('Card is missing from catalog');
 }
}
async function loadCatalog() {
 network('./study-kanji-split.json?v=1').then(r => r.ok ? r.json() : null).then(data => { if (data && typeof data === 'object') { splits = data; renderExplanation(); } }).catch(() => {});
 // One catalogue for the app: the same file the kanji API reads (cloud/api.js), so the
 // browser keeps one copy. Sources there are {key,label}; this screen shows the labels.
 const response = await fetch('./srv/kanji-card-catalog.json',{credentials:'same-origin',signal:AbortSignal.timeout(12000)});
 if (!response.ok) throw Error('Could not load catalogue');
 cards = new Map((await response.json()).cards.map(({id,text,reading,meanings,sources,cue}) => [id,{id,text,reading,meanings,sources:sources.map(s => s.label),...(cue === undefined ? {} : {cue})}]));
 if (!cards.size) throw Error('Empty catalogue');
}
async function load({quiet = false} = {}) {
 if (loading || busy || pending) return;
 loading = true;
 controls();
 if (!quiet) {
  $('sync').textContent = '학습 기록 불러오는 중…';
  feedback();
 }
 try {
  const request = network(endpoint);
  const catalog = ready ? Promise.resolve() : loadCatalog();
  const [response] = await Promise.all([request,catalog]);
  if (response.status === 401) {
   $('sync').textContent = '로그인 필요';
   feedback('계정에 저장된 학습 기록을 불러오려면 로그인해 주세요.',false,true);
   return;
  }
  if (!response.ok) throw Error('Could not load progress');
  const next = await response.json();
  await ensureWord(next);
  ready = true;
  $('sync').textContent = '계정에 저장됨';
  feedback();
  draw(next);
 } catch {
  $('sync').textContent = '서버 연결 끊김';
  feedback('학습 기록을 불러오지 못했어요.',true);
 } finally {
  loading = false;
  controls();
 }
}

function submit(correct) {
 if (loading || busy || pending || !activeItem || !revealed || view === 'practice') return;
 pending = {type:'grade',correct,id:activeItem.id,revision:progress.revision,day:progress.day,mutation:crypto.randomUUID()};
 if (!correct && current) pending.reason = mistake(choice?.chosen, current.reading);
 if (view === 'wrong') pending.view = 'wrong';
 void send();
}

async function send() {
 if (!pending || busy) return;
 clearTimeout(retryTimer);
 busy = true;
 controls();
 $('sync').textContent = '저장 중…';
 feedback();
 try {
  const response = await network(endpoint,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(pending),keepalive:true});
  if (response.status === 401) {
   $('sync').textContent = '로그인 필요';
   feedback('아직 저장하지 못했어요. 로그인한 뒤 다시 연결해 주세요.',true,true);
   return;
  }
  if (!response.ok && response.status !== 409) throw Error('Could not save progress');
  const next = await response.json();
  await ensureWord(next);
  if (response.ok && pending.view === 'wrong' && pending.day === next.day) wrongChecked++;
  pending = null;
  $('sync').textContent = '계정에 저장됨';
  feedback(response.status === 409 ? '최신 학습 기록을 불러왔어요.' : '');
  busy = false;
  draw(next,true);
 } catch {
  $('sync').textContent = '저장 대기 중';
  feedback('아직 저장하지 못했어요. 연결되면 다시 저장할게요.',true);
  retryTimer = setTimeout(() => { if (!document.hidden && navigator.onLine) void send(); },5000);
 } finally {
  busy = false;
  controls();
 }
}

function show(nextView) {
 view = nextView;
 if (nextView !== 'practice') {
  practiceSource = 'waiting'; practiceReason = null;
  practiceIds = [];
  practiceChecked = 0;
  wrongChecked = 0;
 }
 revealed = false;
 stopSound();
 if (progress) draw(progress,!busy && !pending && !loading);
 else controls();
 if (!progress || nextView === 'wrong' && !progress.wrongCount) void load({quiet:!!progress});
}

$('study-tab').onclick = () => { if (view !== 'daily') show('daily'); };
$('wrong-tab').onclick = () => { if (view !== 'wrong') show('wrong'); };
$('wrong-continue').onclick = () => show('wrong');
// Practice sets by mistake type (voicing, long vowel, ...), from every card
// whose last miss had that cause. Like the waiting practice, they do not
// change today's count or the review schedule.
function renderReasonSets(next, visible) {
 let box = $('reason-sets');
 if (!box) {
  box = document.createElement('section');
  box.id = 'kc-reason-sets'; box.className = 'reason-sets'; box.setAttribute('aria-label', '실수 유형별 연습');
  $('study').prepend(box);
 }
 const counts = {};
 for (const [id, r] of Object.entries(next.reasons || {})) if (cards.has(id) && REASON_LABEL[r]) counts[r] = (counts[r] || 0) + 1;
 const order = ['voicing', 'long', 'sokuon', 'yoon', 'word', 'other', 'unknown'].filter(r => counts[r]);
 box.hidden = !visible || !order.length;
 if (box.hidden) return;
 const key = order.map(r => r + counts[r]).join('|');
 if (box.dataset.key === key) return;
 box.dataset.key = key;
 box.replaceChildren();
 const h = document.createElement('h2'); h.textContent = '실수 유형별 연습'; box.append(h);
 const row = document.createElement('div'); row.className = 'reason-row';
 for (const r of order) {
  const b = document.createElement('button'); b.type = 'button';
  b.textContent = REASON_LABEL[r] + ' ' + counts[r];
  b.onclick = () => {
   if (loading || busy || pending || !progress) return;
   practiceSource = 'type'; practiceReason = r;
   practiceIds = shuffle(Object.entries(progress.reasons || {}).filter(([id, x]) => x === r && cards.has(id)).map(([id]) => id));
   practiceChecked = 0;
   show('practice');
  };
  row.append(b);
 }
 box.append(row);
}
$('waiting-open').onclick = () => {
 if (view !== 'wrong' || loading || busy || pending || !progress?.waitingIds?.length) return;
 practiceSource = 'waiting'; practiceReason = null;
 practiceIds = [...progress.waitingIds];
 practiceChecked = 0;
 show('practice');
};
$('practice-back').onclick = () => show('wrong');
$('practice-next').onclick = () => {
 if (view !== 'practice' || loading || busy || pending || !revealed || !practiceIds.length) return;
 practiceIds.shift();
 practiceChecked++;
 draw(progress,true);
};
$('reveal').onclick = () => {
 if (!current || revealed || loading || busy || pending || !choice) return;
 choice.chosen = null;
 choice.correct = false;
 openAnswer();
};
$('listen').onclick = () => speak(current);
$('miss').onclick = () => submit(false);
$('know').onclick = () => submit(!!choice?.correct);
$('retry').onclick = () => pending ? void send() : void load();
const resume = () => { if (pending) void send(); else if (!VIEW.hidden && !revealed) void load({quiet:ready}); };
window.addEventListener('online',resume);
window.addEventListener('pageshow',event => { if (event.persisted) resume(); });
document.addEventListener('visibilitychange',() => {
 if (document.hidden) stopSound();
 else resume();
});
window.addEventListener('beforeunload',event => {
 if (pending) { event.preventDefault(); event.returnValue = ''; }
});
function closeView() {
 stopSound();
 VIEW.hidden = true;
 document.documentElement.classList.remove('kc-open');
 document.dispatchEvent(new CustomEvent('iroha-home-updated'));
}
VIEW.addEventListener('click', event => { if (event.target.closest('[data-kc-close]')) closeView(); });
window.IROHA_KANJI_CARDS = Object.freeze({
 open(next) { VIEW.hidden = false; document.documentElement.classList.add('kc-open'); VIEW.scrollTop = 0; if ((next === 'daily' || next === 'wrong') && next !== view) show(next); else resume(); },
 close: closeView,
});
window.IROHA_VOICE_AUDIO?.warm();
void load();
