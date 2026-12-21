/* 공부 화면 밖에서 이 폴더가 그리는 것(DB 표시, 백업·불러오기 칸)의 색과 글꼴.
   app/ui/style.css 의 흰 바탕·남색 포인트와 같은 값이다. 이름은 예전 그대로 둔다. */
export const C = {
 purple: '#1E3A8A', purpleDark: '#172C6B', purpleSoft: '#EEF2FB',
 teal: '#16A34A', orange: '#EA580C', orangeDark: '#C2410C', orangeSoft: '#FFF4ED', warn: '#C2410C',
 ink: '#111827', sub: '#6B7280', line: '#E5E7EB', off: '#9CA3AF',
};
export const FONT = `-apple-system,BlinkMacSystemFont,'Apple SD Gothic Neo','Noto Sans KR',system-ui,sans-serif`;

// 평평한 남색 버튼. ghost 는 흰 바탕에 테두리 하나.
export function buttonCSS(sel, ghost) {
 return `${sel}{position:relative;display:flex;align-items:center;justify-content:center;box-sizing:border-box;width:100%;min-height:48px;margin-top:12px;border:0;border-radius:12px;background:${C.purple};color:#fff;font:600 1rem/1.3 ${FONT};cursor:pointer;transition:opacity .12s}
${sel}:active{opacity:.72}
${sel}:disabled,${sel}:has(input:disabled){opacity:.45;cursor:default}
${ghost}{border:1px solid ${C.line};background:#fff;color:${C.ink}}`;
}
