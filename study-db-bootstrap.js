import {bootstrapDb,createStudySessionStorage} from './study-db-boot-core.js?v=79073509bc';

const home = document.getElementById('studyDbBoot');
const message = document.getElementById('studyDbBootMessage');
const retry = document.getElementById('studyDbBootRetry');
const shell = document.getElementById('studyDbBootScript').dataset.shell;
const date = new Intl.DateTimeFormat('ko-KR',{month:'numeric',day:'numeric',weekday:'short'}).format(new Date());
document.getElementById('studyDbBootDate').textContent = date;
performance.mark('study-home-shell');
let running = false;

async function fetchShell(){
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(),12000);
  // Started early by cloud/boot.js while the record was loading.
  const early = window.__studyShellText;
  window.__studyShellText = null;
  try {
    let html = null;
    if (early) { try { html = await early; } catch { html = null; } }
    if (html === null) {
      const response = await fetch(shell,{credentials:'same-origin',signal:controller.signal});
      if (!response.ok) throw Error('학습 화면 응답 오류');
      html = await response.text();
    }
    if (!html.startsWith('<!DOCTYPE html>') || !html.includes('./study-sync-before.js?v=')) {
      throw Error('학습 화면 버전 오류');
    }
    performance.mark('study-runtime-shell-ready');
    return html;
  } finally {
    clearTimeout(timeout);
  }
}

async function start(){
  if (running) return;
  running = true;
  home.dataset.state = 'loading';
  retry.hidden = true;
  message.textContent = '오늘 학습 불러오는 중';
  try {
    if (!navigator.onLine) throw Error('오프라인');
    let native = null, idb = null;
    try { native = window.localStorage; } catch {}
    try { idb = window.indexedDB; } catch {}
    performance.mark('study-db-start');
    const db = bootstrapDb({fetcher:fetch.bind(window),native,idb}).then(boot => {
      performance.mark('study-db-ready');
      return boot;
    });
    const [boot, html] = await Promise.all([db,fetchShell()]);
    window.__studyDbBoot = boot;
    // 2026-12-17: the learning records live only here; a later script must not replace them.
    const session = createStudySessionStorage({...boot,native});
    Object.defineProperty(window, 'IROHA_SESSION_STORAGE', {configurable: true, enumerable: true, get: () => session,
      set: () => console.warn('IROHA_SESSION_STORAGE is fixed for this page; the new value was ignored.')});
    // Keep the same visible home while the parser-ordered learning engine starts.
    document.open();
    document.write(html.replace('<time id="studyDbBootDate"></time>', '<time id="studyDbBootDate">'+date+'</time>'));
    document.close();
  } catch (error) {
    home.dataset.state = 'error';
    message.textContent = navigator.onLine ? '학습 기록을 불러오지 못했어요.' : '인터넷 연결을 확인해 주세요.';
    retry.hidden = false;
    running = false;
    console.warn('Study startup:',error?.message);
  }
}

retry.addEventListener('click',start);
start();
