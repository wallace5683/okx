// OKX 실시간 돈치안 차트 (HSB Wave: DC 12/48/192 + SMA200)
// 서버 없이 브라우저에서 OKX 공개 API(키 불필요)로 캔들을 받아 그립니다.
{
'use strict';
 
// ---------- 기본 설정 ----------
const REST = 'https://www.okx.com';
const WS_URL = 'wss://ws.okx.com/ws/v5/business';
const RULER_W = 10;                              // 눈금자 폭 10봉 (현재 봉에서 몇 봉 오른쪽인지는 S.rulerAhead, 기본 80)
const rulerAhead = () => S.rulerAhead >= 5 && S.rulerAhead <= 500 ? Math.round(S.rulerAhead) : 80;
 
// 시간 단위: 화면 표시 → OKX bar 값. 1D/1W는 UTC 기준(트레이딩뷰와 같음)
// OKX가 주는 시간봉 전부. 위쪽 막대에 보일 것은 막대 끝 ⚙에서 고름 (S.tfList)
const TFS = [
  ['1m','1m',60e3,'1분'], ['3m','3m',180e3,'3분'], ['5m','5m',300e3,'5분'], ['10m','10m',600e3,'10분'], ['15m','15m',900e3,'15분'], ['30m','30m',1800e3,'30분'],
  ['1H','1H',3600e3,'1시간'], ['2H','2H',7200e3,'2시간'], ['4H','4H',14400e3,'4시간'], ['6H','6Hutc',21600e3,'6시간'], ['12H','12Hutc',43200e3,'12시간'],
  ['1D','1Dutc',864e5,'일'], ['2D','2Dutc',1728e5,'2일'], ['3D','3Dutc',2592e5,'3일'], ['1W','1Wutc',6048e5,'주'], ['1M','1Mutc',2592e6,'월'],
];
const TF_DEF = ['1m', '5m', '10m', '15m', '30m', '1H', '2H', '4H', '1D', '1W'];
 
// 파인 스크립트와 같은 색 (TradingView 기본 팔레트 값)
const C = {
  up:'#26a69a', down:'#ef5350',
  bgUp:'rgba(0,200,83,0.2)', bgDn:'rgba(213,0,0,0.2)', bgNo:'rgba(120,123,134,0.2)',
};
 
// 지표 기본값 (설정창 '지표 설정'에서 바꿀 수 있음)
const IND_DEF = {
  p:[28, 333, 777],                             // 돈치안 기간 (사람이 정한 기본값 2026-12-17)
  up:['#00B4FF', '#8782FF', '#00D619'],         // 상단 색
  lo:['#00B4FF', '#8782FF', '#00D619'],         // 하단 색
  w:[2, 2, 2],                                  // 선 굵기
  bg:0,                                         // 배경색 기준 채널 (0=1번, 1=2번, 2=3번)
  smaLen:200, smaCol:'#F23645', sma2Len:800, sma2Col:'#FF9800', sma2W:2,        // SMA 2: 1시간 800 = 4시간 200
  smaW:2, bbLen:40, bbMult:2, bbV:2, bbCol:'#B388FF', bbW:1, bbFill:1,          // 볼린저밴드 (기간, 표준편차 배수, 색)
};
 
// 볼린저 기본 기간을 20 → 40으로 바꿈: 예전 기본값(20)을 그대로 쓰던 저장값은 40으로 옮김
function bbMig(ind, raw) { if (raw && raw.bbV !== 2) { if (raw.bbLen == null || raw.bbLen === 20) ind.bbLen = 40; ind.bbV = 2; } return ind; }
// DC 설정을 사람이 정한 값으로 한 번 맞춤 (2026-12-18 "이렇게 픽스해줘"): 저장된 설정도 한 번 바꿈, 그 뒤로는 각자 바꾼 값 유지
function dcMig(s) {
  if (!s || !s.ind || s.ind.dcV === 2) return false;
  for (const k of ['p', 'up', 'lo', 'w', 'bg']) s.ind[k] = structuredClone(IND_DEF[k]);
  for (const k of ['hh1', 'll1', 'hh2', 'll2', 'hh3', 'll3', 'md1', 'md2', 'md3', 'bg', 'f1', 'f2', 'f3', 'mid']) s.show[k] = DEF.show[k];
  s.ind.dcV = 2; return true;
}
const DEF = { inst:'BTC-USDT-SWAP', tf:'15m', tfList:TF_DEF, itf:'', bars:2000, barsV:2, rulerAhead:80, ind:IND_DEF,
  show:{dc:1,bb:1,lg:1,hh1:1,ll1:1,hh2:1,ll2:1,hh3:0,ll3:0,sma:1,sma2:1,bg:1,f1:1,f2:1,f3:0,mid:1,md1:1,md2:1,md3:0,ruler:1,info:0,xpc:1,xmb:0,fN:1,fL:1,fM:1,fS:1,tl:0,tlV:1} };
const BAR_OPTS = [1000, 2000, 3000, 5000];    // 불러올 봉 선택지 (기본 2000)
// 기본을 3000 → 2000으로 바꿈: 예전 기본값(3000)을 그대로 쓰던 저장값은 2000으로
const barsMig = (b, raw) => raw && raw.barsV !== 2 && (+b === 3000 || !b) ? 2000 : (BAR_OPTS.includes(+b) ? +b : 2000);
let S;
try {
  S = Object.assign({}, structuredClone(DEF), JSON.parse(localStorage.getItem('okxdc') || '{}'));
  S.show = Object.assign({}, DEF.show, S.show);
  if (S.show.tlV !== 1) { S.show.tl = 0; S.show.tlV = 1; }   // 자동 추세선은 처음엔 꺼 둠 (잠깐 켜져 있던 것도 끔)
  { const raw = JSON.parse(localStorage.getItem('okxdc') || '{}'); S.bars = barsMig(S.bars, raw); S.barsV = 2; }
  S.ind = bbMig(Object.assign(structuredClone(IND_DEF), S.ind), S.ind);
  dcMig(S); if (S.tfV !== 2) tf10(S);
} catch { S = structuredClone(DEF); }
const I = () => S.ind;
let insp = false;                              // 길게 눌러서 십자선·가격 정보를 보는 중
const FUTURE_MIN = 500;                          // 오른쪽 빈 공간을 넉넉히 (끌어서 차트를 왼쪽으로 밀 수 있게)
const futureLen = () => Math.max(...I().p, rulerAhead() + RULER_W + 8, FUTURE_MIN) + 4;   // 차트 오른쪽 빈 공간(봉 수)
const IND_NAME = { dc:'DC 설정', bb:'BB 설정', sma:'SMA 설정', sma2:'SMA 2 설정' };
const FS_DEF = { N:'#9aa4b2', L:'#ffca28', M:'#ab47bc', S:'#4caf50' }, FS_COL = { ...FS_DEF }, FS_NAME = { N:'일반', L:'라지', M:'미디엄', S:'스몰' };
function applyFsCol() { const o = (S.show && S.show.fsc) || {}; for (const k of ['L', 'M', 'S']) FS_COL[k] = /^#[0-9a-f]{6}$/i.test(o[k] || '') ? o[k] : FS_DEF[k]; }
const fsUni = d => !!d.uc || (S.show.fsu === 1 && fibSc(d) !== 'N');   // 피보 한 색: 직접 고른 색(d.uc) 또는 크기 색
const fibUC = d => d.uc || FS_COL[fibSc(d)];
const FS_KEYS = ['N', 'L', 'M', 'S'], fsShort = k => k === 'N' ? '일반' : k;
const GROUPS = () => { const d = I(), x = itfInfo(), sfx = x ? ' · ' + x[3] : ''; return [
  ['dc', `DC ${d.p.join('·')}${sfx}`, d.up[1]], ['bb', `BB ${d.bbLen}, ${d.bbMult}${sfx}`, d.bbCol]]; };   // SMA 두 개는 차트에서 뺌 (사람 요청 2026-12-17; 이평 크로스 알람은 그대로)
const DC_KEYS = ['hh1', 'll1', 'hh2', 'll2', 'hh3', 'll3', 'md1', 'md2', 'md3', 'bg', 'f1', 'f2', 'f3', 'mid'];   // 돈치안 세부 표시 (지표 설정 창에서)
function togglesList() {
  const d = I(), p = d.p;
  return [
    ['hh1',`HH1 (${p[0]} 상단)`,d.up[0]], ['ll1',`LL1 (${p[0]} 하단)`,d.lo[0]],
    ['hh2',`HH2 (${p[1]} 상단)`,d.up[1]], ['ll2',`LL2 (${p[1]} 하단)`,d.lo[1]],
    ['hh3',`HH3 (${p[2]} 상단)`,d.up[2]], ['ll3',`LL3 (${p[2]} 하단)`,d.lo[2]],
    ['md1',`중심선 ${p[0]}`,d.up[0]], ['md2',`중심선 ${p[1]}`,d.up[1]], ['md3',`중심선 ${p[2]}`,d.up[2]],
    ['bg',`${p[d.bg]} 배경색`,'#7a7f8a'],
    ['f1',`미래선 ${p[0]}`,d.up[0]], ['f2',`미래선 ${p[1]}`,d.up[1]], ['f3',`미래선 ${p[2]}`,d.up[2]],
    ['mid','미래 중간선','#9aa'], ['ruler','10% 눈금자','#ccc'], ['info','데이터 창','#9aa'],
    ['xpc','십자선 항상 (PC)','#d7dde5'], ['xmb','십자선 항상 (폰)','#d7dde5'],
  ];
}
const save = () => { try { localStorage.setItem('okxdc', JSON.stringify(S)); } catch {} cloudSaveSettings(); };
 
// ---------- 로그인 (Supabase, 구글) ----------
// js/config.js에 주소와 키가 있으면 로그인 버튼이 보이고, 로그인하면 설정·그림·알람이 계정에 저장됩니다.
const CFG = window.OKX_CONFIG || {};
const cloudReady = !!(CFG.supabaseUrl && CFG.supabaseKey && window.supabase && window.supabase.createClient);
let sbc = null;
try { if (cloudReady) sbc = window.supabase.createClient(CFG.supabaseUrl, CFG.supabaseKey); } catch (e) { console.error(e); }
let user = null;                       // 로그인한 사용자 (없으면 null)
const errText = e => (e && (e.message || e.error_description)) || String(e);
let setTimer = 0;
function cloudSaveSettings() {
  if (!user || !sbc) return;
  clearTimeout(setTimer);
  const uid0 = user.id;
  setTimer = setTimeout(async () => {
    const data = { inst:S.inst, tf:S.tf, tfList:S.tfList, tfV:2, itf:S.itf || '', bars:S.bars, barsV:2, show:S.show, ind:S.ind, fibdef:fibTemplate(), rulerAhead:S.rulerAhead, scale:S.scale };
    const { error } = await sbc.from('user_settings').upsert({ user_id:uid0, data, updated_at:new Date().toISOString() }, { onConflict:'user_id' });
    if (error) toast('설정 저장 실패: ' + errText(error), false);
  }, 1500);
}
 
// ---------- 화면 요소 ----------
const $ = id => document.getElementById(id);
const chart = echarts.init($('chart'), null, { renderer:'canvas' });
new ResizeObserver(() => chart.resize()).observe($('chart'));
 
let candles = [];      // {t,o,h,l,c,v} 오래된 것 → 최신
let gen = 0;           // 종목/시간 바뀔 때마다 증가 (이전 요청·소켓 무시용)
let firstDraw = true;
const sliderH = () => matchMedia('(pointer:coarse)').matches ? 40 : 28;     // 아래 이동 막대 높이 (폰은 더 두껍게)
let ws = null, pingTimer = null;
 
const tfLabel = k => (TFS.find(x => x[0] === k) || [, , , k])[3];
const tfInfo = () => TFS.find(x => x[0] === S.tf) || TFS[2];
 
function showMsg(text, info) {
  const m = $('msg');
  if (!text) { m.hidden = true; return; }
  m.hidden = false; m.textContent = text; m.className = 'msg' + (info ? ' info' : '');
}
function setConn(state, text) {
  const el = $('qConn'); el.className = 'conn ' + state; el.querySelector('b').textContent = text;
}
 
// ---------- 설정창 ----------
$('inst').value = S.inst; $('bars').value = String(S.bars);
if (!TFS.some(x => x[0] === S.tf)) S.tf = '15m';
// 10분봉을 새로 넣으면서 (사람 요청 2026-12-29) 저장된 막대 목록에도 한 번 넣어 줌
function tf10(s) { if (Array.isArray(s.tfList) && !s.tfList.includes('10m')) s.tfList = TFS.map(x => x[0]).filter(k => k === '10m' || s.tfList.includes(k)); s.tfV = 2; }
const tfShown = () => { const l = Array.isArray(S.tfList) && S.tfList.length ? S.tfList : TF_DEF; return TFS.filter(x => l.includes(x[0]) || x[0] === S.tf); };
function buildTfBar() {
  $('tfs').innerHTML = tfShown().map(([k, , , label]) => `<button type="button" data-tf="${k}" aria-pressed="${k===S.tf}">${label}</button>`).join('')
    + '<button type="button" class="tfset" data-tfset="1" title="시간봉 고르기 (막대에 보일 것)">⚙</button>'
    + '<span class="udg"><button type="button" id="tUndo" title="되돌리기 (Ctrl+Z)" disabled><svg viewBox="0 0 24 24"><path d="M9 6L4 11l5 5"/><path d="M4 11h10a5 5 0 0 1 0 10h-3"/></svg></button>'
    + '<button type="button" id="tRedo" title="다시 실행 (Ctrl+Y)" disabled><svg viewBox="0 0 24 24"><path d="M15 6l5 5-5 5"/><path d="M20 11H10a5 5 0 0 0 0 10h3"/></svg></button></span>'
    + `<label class="itf" title="지표(DC·BB)를 계산할 시간봉. 예: 5분 차트에 4시간 DC"><span>지표 시간봉</span><select id="itf"><option value="">차트 시간봉</option>${
      TFS.filter(x => x[2] !== tfInfo()[2] || x[0] === S.itf).map(([k, , , l]) => `<option value="${k}" ${k === S.itf ? 'selected' : ''}>${l} 고정</option>`).join('')}</select></label>`;
  $('tfs').classList.toggle('itfOn', !!itfInfo()); undoMarkBtns();
}
buildTfBar();
function openTfSet() {
  const cur = new Set(tfShown().map(x => x[0]));
  const form = on => `<p class="hint" style="margin-top:0">위쪽 막대에 보일 시간봉을 고르세요.</p><div class="tfpick">${TFS.map(([k, , , l]) =>
    `<label class="ck"><input type="checkbox" data-tfk="${k}" ${on.has(k) ? 'checked' : ''}> ${l}</label>`).join('')}</div>`;
  dlgOpen('시간봉 고르기', form(cur), {
    reset: () => { $('dlgBody').innerHTML = form(new Set(TF_DEF)); },
    ok: () => {
      const l = [...$('dlgBody').querySelectorAll('[data-tfk]')].filter(c => c.checked).map(c => c.dataset.tfk);
      S.tfList = l.length ? l : TF_DEF.slice(); save(); buildTfBar();
    },
  });
}
function buildToggles() {
  // 지표(DC·BB·SMA) 켜기·설정은 차트 왼쪽 위 목록에서 (여기서는 화면 표시만)
  $('toggles').innerHTML = '<div class="grp sub"><b>화면</b>' + togglesList().filter(t => !DC_KEYS.includes(t[0])).map(([k,label,col]) =>
    `<label><input type="checkbox" data-k="${k}" ${S.show[k]?'checked':''}><span class="sw" style="background:${col}"></span>${label}</label>`).join('')
    + `<div class="fzrow"><span>글자 크기</span><span class="seg">${FZ_OPTS.map(([v, t]) => `<button type="button" data-fz="${v}" aria-pressed="${FZ() === v}">${t}</button>`).join('')}</span></div>`
    + '</div>';
  buildLegend();
}
// 글자 크기 (설정 ▾ → 화면): 차트 위 글자(피보 라벨, 단계 알림, 포지션, 이름표 등), 가격·시간 축, 지표 목록
const FZ_OPTS = [[0.9, '작게'], [1, '보통'], [1.15, '크게'], [1.3, '아주 크게']];
const FZ = () => { const v = +(S.show && S.show.fz); return FZ_OPTS.some(o => o[0] === v) ? v : 1; };
const FZ_SEL = (id, v) => `<select id="${id}"><option value="0">공통 크기</option>${FZ_OPTS.map(([x, t]) => `<option value="${x}"${+v === x ? ' selected' : ''}>${t}</option>`).join('')}</select>`;
const fzOf = v => FZ_OPTS.some(o => o[0] === +v) ? +v : 0;     // 따로 정한 크기 (0 = 공통 크기를 따름)
const applyFz = () => document.documentElement.style.setProperty('--fz', FZ());
applyFz();
$('toggles').addEventListener('click', e => {
  const b = e.target.closest('[data-fz]'); if (!b) return;
  S.show.fz = +b.dataset.fz; save(); applyFz(); buildToggles(); lastKey = ''; if (candles.length) render(); changed();
});
buildToggles();
 
$('tfs').addEventListener('change', e => {
  if (e.target.id !== 'itf') return;
  S.itf = e.target.value; save(); buildTfBar(); buildLegend(); htf = []; htfKey = ''; render(); loadHTF(gen);
});
$('tfs').addEventListener('click', e => {
  if (e.target.closest('.itf')) return;
  const b = e.target.closest('button'); if (!b) return;
  if (b.dataset.tfset) { openTfSet(); return; }
  S.tf = b.dataset.tf;
  const v = $('inst').value.trim().toUpperCase(); if (v) S.inst = v;   // 입력칸의 종목도 함께 적용
  save();
  buildTfBar();
  reload();
});
$('toggles').addEventListener('change', e => {
  if (e.target.dataset.pk != null) {
    const k = +e.target.dataset.pk, v = Math.round(parseFloat(e.target.value));
    if (!isFinite(v)) { e.target.value = I().p[k]; return; }
    I().p[k] = Math.min(1000, Math.max(2, v)); save(); buildToggles(); render(); return;
  }
  const k = e.target.dataset.k; if (!k) return;
  S.show[k] = e.target.checked ? 1 : 0; save(); buildLegend(); render();
});
$('instForm').addEventListener('submit', e => {
  e.preventDefault();
  const v = $('inst').value.trim().toUpperCase();
  if (!v) return;
  S.inst = v; $('inst').value = v; save(); reload();
});
$('bars').addEventListener('change', () => { S.bars = +$('bars').value; save(); reload(); });
$('zLatest').addEventListener('click', () => { firstDraw = true; render(); });
$('zRuler').addEventListener('click', () => { S.show.ruler = S.show.ruler ? 0 : 1; save(); buildToggles(); render(); });
$('btnPanel').addEventListener('click', () => {
  const p = $('panel'); p.hidden = !p.hidden;
  $('btnPanel').setAttribute('aria-expanded', !p.hidden);
});
 
// ---------- 차트 왼쪽 위 지표 목록: 눈 버튼으로 켜고 끄기, ⚙ 로 설정 (트레이딩뷰처럼) ----------
function EYE(on) { return `<svg viewBox="0 0 24 24"><path d="M2 12s3.6-6 10-6 10 6 10 6-3.6 6-10 6S2 12 2 12z"/><circle cx="12" cy="12" r="2.8"/>${on ? '' : '<path d="M4 20L20 4"/>'}</svg>`; }
function buildLegend() {
  const el = $('legend'); if (!el) return; applyFsCol();
  const open = !!S.show.lg;
  const split = l => { const k = l.indexOf(' '); return k < 0 ? [l, ''] : [l.slice(0, k), l.slice(k + 1)]; };
  const ic = (k, on, setBtn) => `<span class="ic"><button type="button" data-eye="${k}" title="${on ? '숨기기' : '보이기'}">${EYE(on)}</button>${setBtn ? `<button type="button" data-set="${k}" title="설정"><svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M4.9 19.1L7 17M17 7l2.1-2.1"/></svg></button>` : ''}</span>`;
  el.innerHTML = (open ? GROUPS().map(([k, label, col]) => { const [nm, val] = split(label); const fzk = fzOf((S.ind.fz || {})[k]); return `<div class="lg${S.show[k] ? '' : ' off'}" data-g="${k}"${fzk ? ` style="font-size:${12 * fzk}px"` : ''}>
      <i class="sw" style="background:${col}"></i><span class="nm">${nm}</span><span class="val">${val}</span>${ic(k, !!S.show[k], true)}</div>`; }).join('')
      + `<div class="lg fibrow"><i class="sw" style="background:#9aa4b2"></i><span class="nm">피보나치</span><span class="fl">${FS_KEYS.map(k => `<button type="button" class="ft${S.show['f' + k] !== 0 ? ' on' : ''}" data-fsc="${k}" title="${FS_NAME[k]} 보이기/숨기기"><i class="dot" style="background:${FS_COL[k]}"></i>${fsShort(k)}</button>`).join('')}<span class="vsep"></span><button type="button" class="ft${S.show.ftag !== 0 ? ' on' : ''}" data-ftag="1" title="피보 라벨 보이기/숨기기">라벨</button></span></div>`
      + (user && others.length ? `<div class="lg oth${S.show.oth !== 0 ? '' : ' off'}" data-oth="1"><i class="sw" style="background:#9aa4b2"></i><span class="nm">공유 드로잉</span><span class="val">${others.length}</span><span class="ic"><button type="button" data-oth="1" title="다른 사람이 공유한 드로잉 보이기/숨기기">${EYE(S.show.oth !== 0)}</button></span></div>` : '') : '')
    + `<button type="button" class="fold" data-fold="1" title="${open ? '지표 목록 접기' : '지표 목록 펼치기'}">${open ? '<svg viewBox="0 0 24 24"><path d="M6 15l6-6 6 6"/></svg>' : '지표 <svg viewBox="0 0 24 24"><path d="M6 9l6 6 6-6"/></svg>'}</button>`;
}
$('legend').addEventListener('pointerdown', e => e.stopPropagation());
$('legend').addEventListener('click', e => {
  const b = e.target.closest('button'), row = e.target.closest('.lg');
  if (b && b.dataset.fold) { S.show.lg = S.show.lg ? 0 : 1; save(); buildLegend(); return; }
  if (b && b.dataset.set) { openInd(b.dataset.set); return; }
  if (b && b.dataset.fsc) { const k = 'f' + b.dataset.fsc; S.show[k] = S.show[k] === 0 ? 1 : 0; if (sel >= 0 && !fibVis(drawings[sel])) sel = -1; save(); buildLegend(); changed(); return; }
  if (b && b.dataset.fset) { openFsCol(); return; }
  if (b && b.dataset.ftag) { S.show.ftag = S.show.ftag === 0 ? 1 : 0; save(); buildLegend(); changed(); return; }
  if ((b && b.dataset.oth) || (row && row.dataset.oth)) { S.show.oth = S.show.oth === 0 ? 1 : 0; save(); buildLegend(); changed(); toast(S.show.oth ? '공유 그림을 보여요.' : '공유 그림을 숨겼어요. (나에게만 적용)', true, 1); return; }
  if (row && row.classList.contains('fibrow')) return;
  const k = (b && b.dataset.eye) || (row && row.dataset.g); if (!k) return;
  S.show[k] = S.show[k] ? 0 : 1; save(); buildToggles(); render();
});

// ---------- OKX REST: 과거 캔들 ----------
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function getJSON(url) {
  const r = await fetch(url);
  if (!r.ok) throw new Error('HTTP ' + r.status);
  const j = await r.json();
  if (j.code === '51001') throw new Error('그런 종목이 없습니다. 예: BTC-USDT-SWAP (선물), BTC-USDT (현물)');
  if (j.code !== '0') throw new Error(j.msg || ('오류 코드 ' + j.code));
  return j.data;
}
const toCandle = a => ({ t:+a[0], o:+a[1], h:+a[2], l:+a[3], c:+a[4], v:+a[5], x:a[8] === '1' });   // x: 마감된 봉
// OKX에 없는 시간봉: 작은 봉을 모아서 만듦 (10분 = 5분 2개)
const VBAR = { '10m':['5m', 2, 600e3] };
function aggBars(list, k, ms) {                 // list: 오름차순 작은 봉 → 큰 봉 (덜 찬 마지막 봉은 진행 중)
  const out = [];
  for (const c of list) {
    const t = Math.floor(c.t / ms) * ms, o = out[out.length - 1];
    if (!o || o.t !== t) out.push({ t, o:c.o, h:c.h, l:c.l, c:c.c, v:c.v, x:c.x, n:1 });
    else { o.h = Math.max(o.h, c.h); o.l = Math.min(o.l, c.l); o.c = c.c; o.v += c.v; o.x = o.x && c.x; o.n++; }
  }
  for (const o of out) { o.x = o.x && o.n >= k; delete o.n; }
  return out;
}
 
// candles(최근 1440봉까지, 1회 300) → 부족하면 history-candles(1회 100)로 더 과거
async function loadHistory(inst, bar, want, myGen) {
  const vb = VBAR[bar];
  if (vb) { const r = await loadHistory(inst, vb[0], want * vb[1] + vb[1], myGen); return r && aggBars(r, vb[1], vb[2]).slice(-want); }
  const map = new Map();
  let after = '', ep = 'candles';
  while (map.size < want) {
    const lim = ep === 'candles' ? 300 : 100;
    const url = `${REST}/api/v5/market/${ep}?instId=${encodeURIComponent(inst)}&bar=${bar}&limit=${lim}` + (after ? `&after=${after}` : '');
    const d = await getJSON(url);
    if (myGen !== gen) return null;
    if (!d.length) { if (ep === 'candles') { ep = 'history-candles'; continue; } break; }
    for (const a of d) map.set(+a[0], toCandle(a));
    after = d[d.length - 1][0];
    showMsg(`과거 캔들 불러오는 중… ${Math.min(map.size, want)} / ${want}`, true);
    await sleep(ep === 'candles' ? 80 : 120);   // OKX 요청 한도 여유
  }
  return [...map.values()].sort((a, b) => a.t - b.t).slice(-want);
}
 
// ---------- 지표 기준 시간봉 고정 (예: 5분 차트에 4시간 DC·BB·SMA) ----------
let htf = [], htfKey = '';
function itfInfo() { const x = S && S.itf ? TFS.find(y => y[0] === S.itf) : null; return x && typeof candles !== 'undefined' && x[2] !== tfInfo()[2] ? x : null; }   // 차트보다 크거나 작은 시간봉 모두
async function loadHTF(my) {
  const x = itfInfo(); if (!x || !candles.length) { htf = []; htfKey = ''; return; }
  const d = I(), span = Math.ceil((candles[candles.length - 1].t - candles[0].t) / x[2]);
  try {
    const data = await loadHistory(S.inst, x[1], Math.min(3000, Math.max(...d.p, d.bbLen) + span + 5), my);
    if (!data || my !== gen || S.itf !== x[0]) return;
    htf = data; ltfAt = Date.now(); htfKey = S.inst + '|' + x[0]; showMsg(''); render();
  } catch (e) { if (my === gen) showMsg('지표 기준 시간봉을 불러오지 못했습니다: ' + e.message); }
}
// 큰 시간봉의 봉마다 고가·저가·종가 + 차트 봉마다 '그 큰 봉에서 지금까지의' 고가·저가 (미래 값을 미리 쓰지 않음)
function mtfBase() {
  const x = itfInfo(); if (!x || x[2] < tfInfo()[2] || !htf.length || htfKey !== S.inst + '|' + x[0]) return null;
  const n = candles.length, st = htf.map(b => b.t);
  const next = t => { if (x[0] !== '1M') return t + x[2]; const d = new Date(t); return Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1); };
  while (next(st[st.length - 1]) <= candles[n - 1].t) st.push(next(st[st.length - 1]));
  const m = st.length, H = new Array(m), L = new Array(m), C = new Array(m);
  for (let j = 0; j < htf.length; j++) { H[j] = htf[j].h; L[j] = htf[j].l; C[j] = htf[j].c; }
  const bi = new Int32Array(n), ph = new Array(n), pl = new Array(n), c0 = candles[0].t;
  let j = 0, cur = -1, mh = -Infinity, ml = Infinity;
  for (let i = 0; i < n; i++) {
    const c = candles[i];
    while (j + 1 < m && st[j + 1] <= c.t) j++;
    if (st[j] > c.t) { bi[i] = -1; continue; }
    if (j !== cur) { cur = j; mh = -Infinity; ml = Infinity; }
    if (c.h > mh) mh = c.h; if (c.l < ml) ml = c.l;
    bi[i] = j; ph[i] = mh; pl[i] = ml;
    if (st[j] >= c0) { H[j] = mh; L[j] = ml; C[j] = c.c; }       // 차트 봉으로 다 덮이는 큰 봉은 차트 봉으로 다시 계산 (실시간 반영)
  }
  return { bi, ph, pl, H, L, C };
}
// 차트보다 작은 시간봉으로 고정 (예: 1일 차트에 4시간 DC): 작은 봉으로 계산하고, 차트 봉마다 그 봉 안의 마지막 작은 봉 값 (트레이딩뷰 request.security 와 같음)
let ltfAt = 0;
function ltfBase() {
  const x = itfInfo(); if (!x || x[2] > tfInfo()[2] || !htf.length || htfKey !== S.inst + '|' + x[0]) return null;
  const n = candles.length, a = htf.slice(), last = candles[n - 1], k = a.length - 1, now = Date.now();
  if (a[k].t + x[2] > now && a[k].t >= last.t) a[k] = { ...a[k], c: last.c, h: Math.max(a[k].h, last.c), l: Math.min(a[k].l, last.c) };   // 실시간 가격 반영
  else if (a[k].t + x[2] <= now && now - ltfAt > 10000) { ltfAt = now; refreshLTF(x); }   // 새 작은 봉이 생겼으면 최근 봉 다시 받기
  const m = a.length, mi = new Int32Array(n).fill(-1);
  let j = -1;
  for (let i = 0; i < n; i++) {
    const end = i + 1 < n ? candles[i + 1].t : Infinity;
    while (j + 1 < m && a[j + 1].t < end) j++;
    if (j >= 0 && a[j].t >= candles[i].t) mi[i] = j;
  }
  return { mi, H: a.map(b => b.h), L: a.map(b => b.l), C: a.map(b => b.c) };
}
async function refreshLTF(x) {
  try {
    const r = await loadHistory(S.inst, x[1], 100, gen);
    if (!r || !r.length || htfKey !== S.inst + '|' + x[0]) return;
    const t0 = r[0].t; htf = htf.filter(b => b.t < t0).concat(r); render();
  } catch (e) { /* 다음 기회에 다시 */ }
}
const ltfMap = (B, arr) => { const o = new Array(B.mi.length).fill(null); for (let i = 0; i < o.length; i++) if (B.mi[i] >= 0) o[i] = arr[B.mi[i]]; return o; };
function ltfDonchian(B, p) {
  const m = B.H.length, hh = new Array(m).fill(null), ll = new Array(m).fill(null);
  for (let j = p - 1; j < m; j++) { let h = -Infinity, l = Infinity; for (let k = j - p + 1; k <= j; k++) { if (B.H[k] > h) h = B.H[k]; if (B.L[k] < l) l = B.L[k]; } hh[j] = h; ll[j] = l; }
  return [ltfMap(B, hh), ltfMap(B, ll)];
}
function ltfBand(B, len, mult) {
  const m = B.C.length, mid = new Array(m).fill(null), up = new Array(m).fill(null), lo = new Array(m).fill(null);
  let a = 0, b = 0;
  for (let j = 0; j < m; j++) {
    const c = B.C[j]; a += c; b += c * c;
    if (j >= len) { const o = B.C[j - len]; a -= o; b -= o * o; }
    if (j >= len - 1) { const mm = a / len, sd = Math.sqrt(Math.max(0, b / len - mm * mm)); mid[j] = mm; up[j] = mm + mult * sd; lo[j] = mm - mult * sd; }
  }
  return [ltfMap(B, mid), ltfMap(B, up), ltfMap(B, lo)];
}
function mtfDonchian(B, p) {
  const n = candles.length, hh = new Array(n).fill(null), ll = new Array(n).fill(null), memo = new Map();
  for (let i = 0; i < n; i++) {
    const j = B.bi[i]; if (j < p - 1) continue;
    let w = memo.get(j);
    if (!w) { let h = -Infinity, l = Infinity; for (let k = j - p + 1; k < j; k++) { if (B.H[k] > h) h = B.H[k]; if (B.L[k] < l) l = B.L[k]; } w = [h, l]; memo.set(j, w); }
    hh[i] = Math.max(w[0], B.ph[i]); ll[i] = Math.min(w[1], B.pl[i]);
  }
  return [hh, ll];
}
function mtfBand(B, len, mult) {                 // [가운데(SMA), 위, 아래]: 큰 봉 len-1개 종가 + 지금 가격
  const n = candles.length, mid = new Array(n).fill(null), up = new Array(n).fill(null), lo = new Array(n).fill(null), memo = new Map();
  for (let i = 0; i < n; i++) {
    const j = B.bi[i]; if (j < len - 1) continue;
    let w = memo.get(j);
    if (!w) { let a = 0, b = 0; for (let k = j - len + 1; k < j; k++) { a += B.C[k]; b += B.C[k] * B.C[k]; } w = [a, b]; memo.set(j, w); }
    const c = candles[i].c, m = (w[0] + c) / len, sd = Math.sqrt(Math.max(0, (w[1] + c * c) / len - m * m));
    mid[i] = m; up[i] = m + mult * sd; lo[i] = m - mult * sd;
  }
  return [mid, up, lo];
}
async function reload() {
  const my = ++gen;
  firstDraw = true;
  yR = null; $('btnAutoY').hidden = true;
  closeWS();
  candles = [];
  chart.clear();
  $('draw').innerHTML = '';
  $('qInst').textContent = S.inst; $('qTf').textContent = tfInfo()[3];
  $('qPrice').textContent = '-'; $('qChg').textContent = ''; document.title = 'OKX_W';
  setConn('wait', '불러오는 중');
  const [, bar] = tfInfo();
  try {
    const data = await loadHistory(S.inst, bar, S.bars, my);
    if (!data || my !== gen) return;
    if (!data.length) throw new Error('캔들이 없습니다. 종목 이름을 확인해 주세요.');
    candles = data;
    showMsg('');
    render();
    loadDrawings();
    openWS(my);
    htf = []; htfKey = ''; loadHTF(my);
  } catch (err) {
    if (my !== gen) return;
    setConn('off', '실패');
    const net = err instanceof TypeError;
    showMsg(net
      ? 'OKX 서버에 접속하지 못했습니다. 인터넷 연결 또는 브라우저 차단(CORS)을 확인해 주세요. (' + err.message + ')'
      : 'OKX 데이터를 가져오지 못했습니다: ' + err.message);
  }
}
 
// ---------- OKX WebSocket: 실시간 ----------
function closeWS() {
  clearInterval(pingTimer);
  if (ws) { ws.onclose = null; try { ws.close(); } catch {} ws = null; }
}
function openWS(my) {
  closeWS();
  const [, bar] = tfInfo(), vb = VBAR[bar], sub = vb ? vb[0] : bar;
  const feed = a => { const k = toCandle(a); if (!vb) return k;     // 작은 봉을 지금 큰 봉에 합침 (고가·저가는 줄지 않으니 합쳐도 맞음)
    const ms = vb[2], t0 = Math.floor(k.t / ms) * ms, L = candles[candles.length - 1], prev = L && L.t === t0 ? L : null;
    const x = k.x && k.t + ms / vb[1] >= t0 + ms;                  // 마지막 작은 봉이 마감되면 큰 봉도 마감
    return prev ? { t:t0, o:prev.o, h:Math.max(prev.h, k.h), l:Math.min(prev.l, k.l), c:k.c, v:prev.v, x }
                : { t:t0, o:k.o, h:k.h, l:k.l, c:k.c, v:k.v, x }; };
  const sock = new WebSocket(WS_URL);
  ws = sock;
  setConn('wait', '연결 중');
  sock.onopen = () => {
    sock.send(JSON.stringify({ op:'subscribe', args:[{ channel:'candle' + sub, instId:S.inst }] }));
    pingTimer = setInterval(() => { if (sock.readyState === 1) sock.send('ping'); }, 25000);
  };
  sock.onmessage = e => {
    if (my !== gen || e.data === 'pong') return;
    const m = JSON.parse(e.data);
    if (m.event === 'notice') return;
    if (m.event === 'subscribe') { setConn('on', '실시간'); return; }
    if (m.event === 'error') { setConn('off', '구독 오류'); showMsg('실시간 구독 오류: ' + m.msg); return; }
    if (m.data) { for (const a of m.data) { const k = feed(a); if (k) { upsert(k); checkAlerts(k); } } scheduleRender(); }
  };
  sock.onclose = () => {
    if (my !== gen) return;
    clearInterval(pingTimer);
    setConn('off', '재연결 대기');
    setTimeout(async () => {      // 끊긴 동안 빠진 봉을 채우고 다시 연결
      if (my !== gen) return;
      try {
        const d = await getJSON(`${REST}/api/v5/market/candles?instId=${encodeURIComponent(S.inst)}&bar=${sub}&limit=300`);
        if (my !== gen) return;
        const ks = d.reverse().map(toCandle);
        for (const k of vb ? aggBars(ks, vb[1], vb[2]).slice(1) : ks) upsert(k);   // 맨 앞 큰 봉은 덜 모였을 수 있어 뺌
        scheduleRender();
      } catch {}
      openWS(my);
    }, 3000);
  };
}
function upsert(k) {
  const last = candles[candles.length - 1];
  if (!last || k.t > last.t) candles.push(k);
  else if (k.t === last.t) candles[candles.length - 1] = k;
  else { const i = candles.findIndex(x => x.t === k.t); if (i >= 0) candles[i] = k; }
}
let renderTimer = 0;
function scheduleRender() {
  if (renderTimer) return;
  renderTimer = setTimeout(() => { renderTimer = 0; render(); }, 250);
}
 
// ---------- 지표 계산 (파인 스크립트와 같은 방식) ----------
function donchian(p) {
  const n = candles.length, hh = new Array(n).fill(null), ll = new Array(n).fill(null);
  for (let i = p - 1; i < n; i++) {
    let h = -Infinity, l = Infinity;
    for (let j = i - p + 1; j <= i; j++) { if (candles[j].h > h) h = candles[j].h; if (candles[j].l < l) l = candles[j].l; }
    hh[i] = h; ll[i] = l;
  }
  return [hh, ll];
}
function sma(len) {
  const n = candles.length, out = new Array(n).fill(null);
  let s = 0;
  for (let i = 0; i < n; i++) {
    s += candles[i].c; if (i >= len) s -= candles[i - len].c;
    if (i >= len - 1) out[i] = s / len;
  }
  return out;
}
// 볼린저밴드: 가운데 = SMA, 위·아래 = SMA ± 배수 × 표준편차 (트레이딩뷰 ta.stdev와 같은 방식)
function bollinger(len, mult) {
  const n = candles.length, mid = sma(len), up = new Array(n).fill(null), lo = new Array(n).fill(null);
  for (let i = len - 1; i < n; i++) {
    let v = 0; for (let j = i - len + 1; j <= i; j++) { const x = candles[j].c - mid[i]; v += x * x; }
    const sd = Math.sqrt(v / len); up[i] = mid[i] + mult * sd; lo[i] = mid[i] - mult * sd;
  }
  return [mid, up, lo];
}
// 미래 k봉 뒤 투영값: 창 안에 남는 현재 봉들의 최고/최저 (k = 0 ~ p-1)
function projection(p, isHigh) {
  const n = candles.length; if (n < p) return null;
  const vals = new Array(p); let m = null;
  for (let last = 0; last < p; last++) {
    const c = candles[n - 1 - last], v = isHigh ? c.h : c.l;
    m = m === null ? v : (isHigh ? Math.max(m, v) : Math.min(m, v));
    vals[p - 1 - last] = m;
  }
  return vals;
}
// 미래 구간 데이터: 현재 봉 위치부터 p봉, 끝에서 한 봉 더 연장
function futureSeries(vals, total) {
  const n = candles.length, out = new Array(total).fill(null);
  if (!vals) return out;
  for (let k = 0; k < vals.length; k++) out[n - 1 + k] = vals[k];
  out[n - 1 + vals.length] = vals[vals.length - 1];
  return out;
}
 
// ---------- 그리기 ----------
const fmtP = v => v == null ? '-' : (v >= 1000 ? v.toFixed(1) : v >= 1 ? v.toFixed(3) : v.toPrecision(4));
const pad = x => String(x).padStart(2, '0');
function fmtT(t) {
  const d = new Date(t), ms = tfInfo()[2];
  return ms >= 864e5 ? `${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}`
                     : `${pad(d.getMonth()+1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
 
// 그리기 도구를 접으면 그 자리까지 차트로 씀
const gridL = () => (document.body.classList.contains('toolsFold') ? 8 : 56) + (SC().left ? 72 : 0);
function render() {
  const n = candles.length; if (!n) return;
  const ms = tfInfo()[2], total = n + futureLen(), sh = S.show, last = candles[n - 1], d = I();
  $('zRuler').setAttribute('aria-pressed', sh.ruler ? 'true' : 'false');
  const xs = new Array(total);
  for (let i = 0; i < total; i++) xs[i] = fmtT(i < n ? candles[i].t : last.t + (i - n + 1) * ms);
 
  const MB = mtfBase(), LB = MB ? null : ltfBase();   // 지표 기준 시간봉을 고정했으면 그 시간봉으로 계산 (MB 큰 봉 / LB 작은 봉)
  const dc = MB ? d.p.map(p => mtfDonchian(MB, p)) : LB ? d.p.map(p => ltfDonchian(LB, p)) : d.p.map(donchian);   // [[상단, 하단] × 3]
  const [hh1, ll1] = dc[0], [hh2, ll2] = dc[1], [hh3, ll3] = dc[2];
  const s200 = [], s800 = [];                      // SMA 표시 없앰
  const dcOn = !!sh.dc, bb = sh.bb ? (MB ? mtfBand(MB, d.bbLen, d.bbMult) : LB ? ltfBand(LB, d.bbLen, d.bbMult) : bollinger(d.bbLen, d.bbMult)) : [[], [], []];
  const bbFill = []; if (sh.bb && d.bbFill) for (let i = 1; i < n; i++) if (bb[1][i - 1] != null) bbFill.push([i - 1, bb[1][i - 1], bb[2][i - 1], bb[1][i], bb[2][i]]);
 
  // 기준 채널(기본 48) 터치 배경: 상단 터치 → 초록, 하단 터치 → 빨강
  const [bh, bl] = dc[d.bg] || dc[1];
  const bg = []; let tu = false, td = false;
  for (let i = 0; i < n; i++) {
    if (bh[i] == null) continue;
    if (candles[i].h >= bh[i]) { tu = true; td = false; }
    if (candles[i].l <= bl[i]) { td = true; tu = false; }
    bg.push([i, bh[i], bl[i], tu ? 1 : td ? 2 : 0]);
  }
 
  // 시세 표시
  const prev = n > 1 ? candles[n - 2].c : last.o;
  const ch = (last.c - prev) / prev * 100, dir = ch >= 0 ? 'up' : 'down';
  $('qPrice').textContent = fmtP(last.c); $('qPrice').className = 'price ' + dir;
  $('qChg').textContent = (ch >= 0 ? '+' : '') + ch.toFixed(2) + '%'; $('qChg').className = 'chg ' + dir;
  document.title = 'OKX_W';
 
  const line = (name, data, color, width, on, extra) => Object.assign({
    name, type:'line', data: on ? data : [], showSymbol:false, step:'middle', connectNulls:false,
    lineStyle:{ color, width }, itemStyle:{ color }, emphasis:{ disabled:true }, animation:false, z:3,
  }, extra || {});
  const fut = (name, vals, color, on) => line(name, on ? futureSeries(vals, total) : [], color, 1, on,
    { step:false, lineStyle:{ color, width:1, type:'dashed', opacity:0.55 }, silent:true, tooltip:{ show:false } });
  const mid = (h, l) => h && l ? h.map((v, k) => (v + l[k]) / 2) : null;
 
  const pr = MB || LB ? {} : {                          // 미래선은 차트 시간봉 기준일 때만
    h1: projection(d.p[0], true), l1: projection(d.p[0], false),
    h2: projection(d.p[1], true), l2: projection(d.p[1], false),
    h3: projection(d.p[2], true), l3: projection(d.p[2], false),
  };
 
  const series = [
    { name:'캔들', type:'candlestick', z:4, animation:false,
      data: candles.map(c => [c.o, c.c, c.l, c.h]),
      itemStyle:{ color:C.up, color0:C.down, borderColor:C.up, borderColor0:C.down },
      markLine:{ symbol:'none', silent:true, animation:false,
        lineStyle:{ color: dir === 'up' ? C.up : C.down, type:'dotted', width:1 },
        label:{ position:'end', formatter: () => fmtP(last.c), color:'#fff',
          backgroundColor: dir === 'up' ? C.up : C.down, padding:[2,4], fontFamily:'IBM Plex Mono', fontSize:Math.round(12 * FZ()) },
        data:[{ yAxis:last.c }] } },
    { name:'48배경', type:'custom', z:1, silent:true, animation:false, tooltip:{ show:false },
      data: sh.bg && dcOn ? bg : [], encode:{ x:0, y:[1,2] },
      renderItem(params, api) {
        const a = api.coord([api.value(0), api.value(1)]), b = api.coord([api.value(0), api.value(2)]);
        const w = api.size([1, 0])[0], st = api.value(3);
        const rect = echarts.graphic.clipRectByRect(
          { x:a[0] - w / 2, y:a[1], width:w + 0.5, height:b[1] - a[1] },
          { x:params.coordSys.x, y:params.coordSys.y, width:params.coordSys.width, height:params.coordSys.height });
        return rect && { type:'rect', shape:rect, style:{ fill: st === 1 ? C.bgUp : st === 2 ? C.bgDn : C.bgNo } };
      } },
    { name:'BB배경', type:'custom', z:2, silent:true, animation:false, tooltip:{ show:false }, data:bbFill, encode:{ x:[0], y:[1, 2] },
      renderItem(params, api) {
        const a = api.coord([api.value(0), api.value(1)]), b = api.coord([api.value(0), api.value(2)]);
        const c = api.coord([api.value(0) + 1, api.value(3)]), e = api.coord([api.value(0) + 1, api.value(4)]);
        return { type:'polygon', shape:{ points:[a, c, e, b] }, style:{ fill:d.bbCol, opacity:0.08 },
          clipPath:{ type:'rect', shape:{ x:params.coordSys.x, y:params.coordSys.y, width:params.coordSys.width, height:params.coordSys.height } } };
      } },
    line('BB중간', bb[0], d.bbCol, 1, sh.bb, { step:false, lineStyle:{ color:d.bbCol, width:d.bbW || 1, type:'dashed', opacity:0.8 } }),
    line('BB상단', bb[1], d.bbCol, d.bbW || 1, sh.bb, { step:false }),
    line('BB하단', bb[2], d.bbCol, d.bbW || 1, sh.bb, { step:false }),
    line('HH1', hh1, d.up[0], d.w[0], dcOn && sh.hh1), line('LL1', ll1, d.lo[0], d.w[0], dcOn && sh.ll1),
    line('HH2', hh2, d.up[1], d.w[1], dcOn && sh.hh2), line('LL2', ll2, d.lo[1], d.w[1], dcOn && sh.ll2),
    line('HH3', hh3, d.up[2], d.w[2], dcOn && sh.hh3), line('LL3', ll3, d.lo[2], d.w[2], dcOn && sh.ll3),
    ...[0, 1, 2].map(k => line('DC중심' + (k + 1), mid(dc[k][0], dc[k][1]), d.up[k], 1, dcOn && sh['md' + (k + 1)], { lineStyle:{ color:d.up[k], width:1, type:'dashed', opacity:0.85 } })),
    fut('미래HH3', pr.h3, d.up[2], dcOn && sh.f3), fut('미래LL3', pr.l3, d.lo[2], dcOn && sh.f3),
    fut('미래HH2', pr.h2, d.up[1], dcOn && sh.f2), fut('미래LL2', pr.l2, d.lo[1], dcOn && sh.f2),
    fut('미래HH1', pr.h1, d.up[0], dcOn && sh.f1), fut('미래LL1', pr.l1, d.lo[0], dcOn && sh.f1),
    fut('미래중간3', mid(pr.h3, pr.l3), d.up[2], dcOn && sh.f3 && sh.mid),
    fut('미래중간2', mid(pr.h2, pr.l2), d.up[1], dcOn && sh.f2 && sh.mid),
    fut('미래중간1', mid(pr.h1, pr.l1), d.up[0], dcOn && sh.f1 && sh.mid),
    rulerSeries(n, last.c, sh.ruler),
  ];
 
  const opt = {
    backgroundColor:'#0e1116',
    textStyle:{ fontFamily:'IBM Plex Sans KR, sans-serif' },
    grid:{ left:gridL(), right:Math.round(72 * FZ()), top:12, bottom:sliderH() + 34 },
    xAxis:{ type:'category', data:xs, boundaryGap:true,
      axisLine:{ lineStyle:{ color:'#3a4350' } }, axisLabel:{ color:'#8a94a3', fontSize:Math.round(12 * FZ()) },
      splitLine:{ show:true, lineStyle:{ color:'#1a2029' } },
      axisPointer:{ label:{ backgroundColor:'#2a323d', fontSize:Math.round(12 * FZ()) } } },
    yAxis:{ type:SC().mode === 'log' ? 'log' : 'value', logBase:10, scale:true, position:SC().left ? 'left' : 'right', inverse:!!SC().invert, min:yMin, max:yMax,
      axisLabel:{ color:'#8a94a3', fontSize:Math.round(12 * FZ()), fontFamily:'IBM Plex Mono', formatter:axisFmt, showMinLabel:false, showMaxLabel:false },
      splitLine:{ lineStyle:{ color:'#1a2029' } },
      axisPointer:{ label:{ backgroundColor:'#2a323d', fontSize:Math.round(12 * FZ()), formatter:p => axisFmt(p.value) } } },
    // PC는 마우스를 올리면 십자선과 가격 표시. 폰은 길게 누를 때. 값 목록(정보창)은 설정에서 켰을 때만
    tooltip:tipOpt(),
    series,
  };
  if (firstDraw) {
    // 처음 보기: PC는 최근 봉 약 1400개 + 오른쪽 빈 공간 약 680봉 (사람이 고른 화면 2026-12-18, 15분봉 2주치), 폰은 예전처럼 160봉
    const back = touchUI ? 160 : 1400, ahead = Math.max(rulerAhead() + RULER_W + 6, touchUI ? 0 : 680);
    const z0 = Math.max(0, n - back), z1 = Math.min(total - 1, n + ahead);
    opt.dataZoom = [
      { type:'inside', xAxisIndex:0, startValue:z0, endValue:z1, filterMode:'filter' },
      { type:'slider', xAxisIndex:0, startValue:z0, endValue:z1, height:sliderH(), bottom:6,
        handleSize:'120%', moveHandleSize:touchUI ? 12 : 7,
        borderColor:'#262d37', fillerColor:'rgba(0,188,212,0.12)', textStyle:{ color:'#8a94a3' },
        dataBackground:{ lineStyle:{ color:'#3a4350' }, areaStyle:{ color:'#1a2029' } } },
    ];
    firstDraw = false;
    chart.setOption(opt, { notMerge:true });
  } else {
    chart.setOption(opt, { replaceMerge:['series'] });
  }
  render.cache = { hh1, ll1, hh2, ll2, hh3, ll3, s200, s800, bb, dcOn };
  traceUpd();
  try { const z = (chart.getOption().dataZoom || [])[0]; if (z && z.startValue != null) zWin = [z.startValue, z.endValue]; } catch {}
}
 
// 10% 눈금자: 현재가 기준 ±10%, 1% 눈금, 5% 굵은 선
function rulerSeries(n, price, on) {
  const x0 = n - 1 + rulerAhead(), x1 = x0 + RULER_W;
  return { name:'눈금자', type:'custom', z:5, silent:true, animation:false, tooltip:{ show:false },
    data: on ? [[x0, price]] : [], encode:{ x:0, y:1 },
    renderItem(params, api) {
      const X = i => api.coord([i, price])[0], Y = v => api.coord([x0, v])[1];
      const l = X(x0) - api.size([1,0])[0] / 2, r = X(x1) + api.size([1,0])[0] / 2;
      const kids = [], dense = Math.abs(Y(price * 1.01) - Y(price)) < 13;
      const box = (top, bot, fill) => kids.push({ type:'rect', shape:{ x:l, y:Y(top), width:r - l, height:Y(bot) - Y(top) }, style:{ fill } });
      box(price * 1.10, price * 1.05, 'rgba(242,54,69,0.25)');
      box(price * 1.05, price,        'rgba(255,152,0,0.25)');
      box(price,        price * 0.95, 'rgba(76,175,80,0.25)');
      box(price * 0.95, price * 0.90, 'rgba(41,98,255,0.25)');
      const hl = (v, stroke, w) => kids.push({ type:'line', shape:{ x1:l, y1:Y(v), x2:r, y2:Y(v) }, style:{ stroke, lineWidth:w } });
      const txt = (v, s, fill) => kids.push({ type:'text', x:r + 4, y:Y(v), style:{ text:s, fill, fontSize:Math.round(11 * FZ()), verticalAlign:'middle', fontFamily:'IBM Plex Mono' } });
      for (let i = 1; i <= 9; i++) {
        if (i !== 5) { hl(price * (1 + i/100), 'rgba(178,181,190,0.6)', 1); hl(price * (1 - i/100), 'rgba(178,181,190,0.6)', 1); }
        if (i !== 5 && dense) continue;   // 화면이 좁으면 5%·10% 글자만
        txt(price * (1 + i/100), '+' + i + '%', '#b2b5be'); txt(price * (1 - i/100), '-' + i + '%', '#b2b5be');
      }
      hl(price * 1.05, 'rgba(255,255,255,0.8)', 2); hl(price * 0.95, 'rgba(255,255,255,0.8)', 2);
      hl(price, '#fff', 2);
      kids.push({ type:'rect', shape:{ x:l, y:Y(price * 1.1), width:r - l, height:Y(price * 0.9) - Y(price * 1.1) },
        style:{ fill:'none', stroke:'rgba(120,123,134,0.7)', lineWidth:2 } });
      txt(price * 1.1, '+10%', '#fff'); txt(price, '0%', '#fff'); txt(price * 0.9, '-10%', '#fff');
      return { type:'group', children:kids, clipPath:{ type:'rect', shape:{ x:params.coordSys.x, y:params.coordSys.y, width:params.coordSys.width + 70, height:params.coordSys.height } } };
    } };
}
 
// ---------- 가격 축 늘이기/줄이기 (트레이딩뷰 방식) ----------
// 가격 축 위에서 위아래로 끌기 = 늘이기/줄이기, 휠 = 확대/축소, 더블클릭 = 자동 맞춤
// 수동 상태에서는 차트 안을 위아래로 끌면 가격도 함께 이동
let yR = null;                       // null이면 자동, [최저, 최고]면 수동
// 가격 눈금 설정 (가격 눈금 메뉴): 잠금·가격만·뒤집기·보기 방식·왼쪽
const SC = () => (S.scale = Object.assign({ lock:false, priceOnly:false, invert:false, mode:'reg', left:false }, S.scale || {}));
let zWin = null;                     // 지금 보이는 봉 범위 [시작, 끝]
function priceOnlyRange() {          // 가격차트만 스케일: 보이는 봉의 고가·저가만으로 맞춤
  if (!candles.length) return null;
  const n = candles.length, [a, b] = zWin || [Math.max(0, n - 160), n - 1];
  let lo = Infinity, hi = -Infinity;
  for (let i = Math.max(0, Math.floor(a)); i <= Math.min(n - 1, Math.ceil(b)); i++) { lo = Math.min(lo, candles[i].l); hi = Math.max(hi, candles[i].h); }
  if (!isFinite(lo)) return null;
  const pad = (hi - lo) * 0.08 || hi * 0.01;
  return [SC().mode === 'log' ? Math.max(lo - pad, lo * 0.5) : lo - pad, hi + pad];
}
function yMin(e) { return yR ? yR[0] : SC().priceOnly ? (priceOnlyRange() || [e.min])[0] : null; }
function yMax(e) { return yR ? yR[1] : SC().priceOnly ? (priceOnlyRange() || [0, e.max])[1] : null; }
// 눈금 글자: 레귤러(가격) / 퍼센트(첫 보이는 봉 대비) / 처음을 100으로
function scaleRef() { if (!candles.length) return null; const i = zWin ? Math.max(0, Math.min(candles.length - 1, Math.round(zWin[0]))) : 0; return candles[i].c; }
function axisFmt(v) {
  const m = SC().mode, r = scaleRef();
  if (m === 'pct' && r) { const x = (v / r - 1) * 100; return (x >= 0 ? '+' : '') + x.toFixed(2) + '%'; }
  if (m === 'idx' && r) return (v / r * 100).toFixed(2);
  return fmtP(v);
}
function gridRect() {
  try { return chart.getModel().getComponent('grid').coordinateSystem.getRect(); } catch { return null; }
}
function curRange() {
  try { const e = chart.getModel().getComponent('yAxis').axis.scale.getExtent(); return [e[0], e[1]]; } catch { return null; }
}
let lockRatio = null;                // 바 대비 가격 잠금: (가격 폭) ÷ (보이는 봉 수)
function applyY(r) {
  yR = r;
  if (SC().lock && r && zWin) lockRatio = (r[1] - r[0]) / Math.max(1, zWin[1] - zWin[0]);
  $('btnAutoY').hidden = !r;
  chart.setOption({ yAxis:{ min:yMin, max:yMax } });
}
function scaleY(base, factor) {      // 가운데를 기준으로 늘이기/줄이기
  const mid = (base[0] + base[1]) / 2, half = (base[1] - base[0]) / 2 * factor;
  if (half <= 0 || !isFinite(half)) return;
  applyY([mid - half, mid + half]);
}
{
  const el = $('chart');
  const where = e => {
    const r = gridRect(); if (!r) return '';
    const b = el.getBoundingClientRect(), x = e.clientX - b.left, y = e.clientY - b.top;
    if (y < r.y || y > r.y + r.height) return '';
    if (SC().left ? x < r.x : x > r.x + r.width) return 'axis';
    if (x >= r.x && x <= r.x + r.width) return 'plot';
    return '';
  };
  let drag = null;
  const fingers = new Set();                     // 두 손가락(확대·축소) 중에는 가격 끌기를 하지 않음
  const lift = e => fingers.delete(e.pointerId);
  el.addEventListener('pointerdown', e => { if (e.pointerType === 'touch') { fingers.add(e.pointerId); if (fingers.size > 1) drag = null; } }, true);
  el.addEventListener('pointerup', lift, true); el.addEventListener('pointercancel', lift, true);
  window.addEventListener('pointerup', lift);
  el.addEventListener('pointerdown', e => {
    if (e.button !== 0) return;
    if (fingers.size > 1) return;
    const w = where(e); if (!w) return;
    // 차트 안을 끌면: 좌우는 ECharts가 시간 이동, 위아래는 여기서 가격 이동 (트레이딩뷰처럼)
    const base = w === 'axis' ? (yR || curRange()) : yR; if (w === 'axis' && !base) return;
    drag = { w, x:e.clientX, y:e.clientY, base, h:gridRect().height };
    if (w === 'axis') { el.setPointerCapture(e.pointerId); e.preventDefault(); }
  });
  el.addEventListener('pointermove', e => {
    if (!drag) { el.style.cursor = where(e) === 'axis' ? 'ns-resize' : ''; return; }
    if (fingers.size > 1) { drag = null; return; }
    let dy = (e.clientY - drag.y) * (SC().invert && drag.w === 'plot' ? -1 : 1);   // 뒤집힌 눈금이면 끄는 방향도 반대로
    if (drag.w === 'plot' && !drag.base) {     // 가격 자동 상태: 좌우로 끌면 자동 맞춤 유지 (트레이딩뷰처럼), 분명히 위아래로 끌 때만 가격도 이동
      const dx = e.clientX - drag.x;
      if (Math.abs(dx) > 12 && Math.abs(dx) > Math.abs(dy)) { drag.horiz = true; }
      if (drag.horiz || Math.abs(dy) < 40 || Math.abs(dy) < Math.abs(dx) * 2) return;
      drag.base = curRange(); drag.y = e.clientY; dy = 0; if (!drag.base) { drag = null; return; }
    }
    if (drag.w === 'axis') scaleY(drag.base, Math.exp(dy * 0.006));    // 위로 끌면 늘어남, 아래로 끌면 줄어듦
    else { const k = (drag.base[1] - drag.base[0]) / drag.h * dy; applyY([drag.base[0] + k, drag.base[1] + k]); }
  });
  const end = () => { drag = null; };
  el.addEventListener('pointerup', end); el.addEventListener('pointercancel', end);
  window.addEventListener('pointerup', end);   // 차트 밖에서 손을 떼도 끝내기
  el.addEventListener('wheel', e => {
    if (where(e) !== 'axis') return;
    e.preventDefault();
    const base = yR || curRange(); if (base) scaleY(base, e.deltaY > 0 ? 1.1 : 1 / 1.1);
  }, { passive:false });
  el.addEventListener('dblclick', e => { if (where(e) === 'axis') applyY(null); });
}
$('btnAutoY').addEventListener('click', () => applyY(null));

// 보이는 범위가 바뀔 때: 가격차트만 스케일이면 다시 맞추고, 바 대비 가격 잠금이면 가격 폭도 같은 비율로
chart.on('datazoom', () => {
  const dz = (chart.getOption().dataZoom || [])[0]; if (!dz || dz.startValue == null) return;
  { const n = candles.length, span = dz.endValue - dz.startValue, keep = Math.max(5, Math.round(span * 0.1));   // 오른쪽 빈 공간으로 밀어도 최근 봉 몇 개는 화면에 남김
    if (n && dz.startValue > n - keep) { const s0 = Math.max(0, n - keep); chart.dispatchAction({ type:'dataZoom', dataZoomIndex:0, startValue:s0, endValue:s0 + span }); return; } }
  const prev = zWin; zWin = [dz.startValue, dz.endValue];
  if (SC().lock && lockRatio && prev && (prev[1] - prev[0]) !== (zWin[1] - zWin[0])) {
    const r = yR || curRange(); if (!r) return;
    const mid = (r[0] + r[1]) / 2, half = lockRatio * (zWin[1] - zWin[0]) / 2;
    applyY([mid - half, mid + half]); return;
  }
  if (!yR && (SC().priceOnly || SC().mode !== 'reg')) chart.setOption({ yAxis:{ min:yMin, max:yMax } });
});

// ---------- 가격 눈금 메뉴 (가격 눈금 오른쪽 클릭, 폰은 길게 누르기, 또는 오른쪽 아래 ⚙) ----------
const scaleMenu = document.createElement('div');
scaleMenu.id = 'scaleMenu'; scaleMenu.hidden = true; scaleMenu.setAttribute('role', 'menu');
document.body.appendChild(scaleMenu);
function scaleMenuHTML() {
  const c = SC(), ck = on => `<span class="ck">${on ? '✓' : ''}</span>`, it = (k, on, label, key) =>
    `<button type="button" role="menuitem" data-sm="${k}">${ck(on)}<span class="lb">${label}</span><span class="key">${key || ''}</span></button>`;
  return it('reset', false, '↺ 가격 스케일 초기화', 'Alt+R') + '<hr>'
    + it('auto', !yR, '오토 (화면에 데이터 맞춤)')
    + it('lock', c.lock, '바 대비 가격 잠금')
    + it('priceOnly', c.priceOnly, '가격차트만 스케일')
    + it('invert', c.invert, '인버트 스케일 (위아래 뒤집기)', 'Alt+I') + '<hr>'
    + it('m:reg', c.mode === 'reg', '레귤러') + it('m:pct', c.mode === 'pct', '퍼센트', 'Alt+P')
    + it('m:idx', c.mode === 'idx', '처음을 100으로 잡기') + it('m:log', c.mode === 'log', '로그', 'Alt+L') + '<hr>'
    + it('left', false, c.left ? '스케일 오른쪽으로 옮기기' : '스케일 왼쪽으로 옮기기')
    + it('latest', false, '→ 최근 봉으로 이동');
}
function openScaleMenu(x, y) {
  scaleMenu.innerHTML = scaleMenuHTML(); scaleMenu.hidden = false;
  const w = scaleMenu.offsetWidth, h = scaleMenu.offsetHeight;
  scaleMenu.style.left = Math.max(4, Math.min(innerWidth - w - 4, x - w)) + 'px';
  scaleMenu.style.top = Math.max(4, Math.min(innerHeight - h - 4, y)) + 'px';
}
const closeScaleMenu = () => { scaleMenu.hidden = true; };
function scaleAct(k) {
  const c = SC();
  if (k === 'reset' || k === 'auto') { lockRatio = null; applyY(null); }
  else if (k === 'lock') {
    c.lock = !c.lock; lockRatio = null;
    if (c.lock) { const r = yR || curRange(); if (r && zWin) { yR = r; lockRatio = (r[1] - r[0]) / Math.max(1, zWin[1] - zWin[0]); $('btnAutoY').hidden = false; } }
  }
  else if (k === 'priceOnly') { c.priceOnly = !c.priceOnly; applyY(null); }
  else if (k === 'invert') c.invert = !c.invert;
  else if (k.startsWith('m:')) { const m = k.slice(2); c.mode = c.mode === m && m !== 'reg' ? 'reg' : m; if (c.mode === 'log' || m === 'log') yR = null; }
  else if (k === 'left') c.left = !c.left;
  else if (k === 'latest') { firstDraw = true; }
  save(); render(); lastKey = ''; changed();
}
scaleMenu.addEventListener('click', e => { const b = e.target.closest('[data-sm]'); if (!b) return; closeScaleMenu(); scaleAct(b.dataset.sm); });
document.addEventListener('pointerdown', e => { if (!scaleMenu.hidden && !scaleMenu.contains(e.target) && e.target.id !== 'btnScale') closeScaleMenu(); });
document.addEventListener('keydown', e => {
  if ((e.ctrlKey || e.metaKey) && !e.altKey && /^[zy]$/i.test(e.key) && !/INPUT|SELECT|TEXTAREA/.test(document.activeElement && document.activeElement.tagName) && !dlg.open) {
    e.preventDefault(); undoDo(e.key.toLowerCase() === 'y' || e.shiftKey); return;
  }
  if (e.key === 'Escape') closeScaleMenu();
  // 키보드 ← → : 한 봉씩 이동 (Shift를 같이 누르면 10봉), End: 최근 봉으로
  if (!e.altKey && !e.ctrlKey && !e.metaKey && (e.key === 'ArrowLeft' || e.key === 'ArrowRight' || e.key === 'End')
      && !/INPUT|SELECT|TEXTAREA/.test(document.activeElement && document.activeElement.tagName) && !dlg.open) {
    e.preventDefault();
    if (e.key === 'End') { firstDraw = true; render(); return; }
    const z = (chart.getOption().dataZoom || [])[0]; if (!z || z.startValue == null) return;
    const total = candles.length + futureLen(), step = (e.key === 'ArrowLeft' ? -1 : 1) * (e.shiftKey ? 10 : 1);
    let s = z.startValue + step, en = z.endValue + step;
    if (s < 0) { en -= s; s = 0; } if (en > total - 1) { s -= en - (total - 1); en = total - 1; }
    chart.dispatchAction({ type:'dataZoom', dataZoomIndex:0, startValue:s, endValue:en });
    return;
  }
  if (!e.altKey || /INPUT|SELECT|TEXTAREA/.test(document.activeElement && document.activeElement.tagName)) return;
  const k = { r:'reset', i:'invert', p:'m:pct', l:'m:log' }[e.key.toLowerCase()];
  if (k) { e.preventDefault(); scaleAct(k); }
});
$('btnScale').addEventListener('click', e => { if (!scaleMenu.hidden) { closeScaleMenu(); return; } const b = e.currentTarget.getBoundingClientRect(); openScaleMenu(b.right, Math.max(4, b.top - 420)); });
{
  const el = $('chart');
  const onAxis = (cx, cy) => { const r = gridRect(); if (!r) return false; const b = el.getBoundingClientRect(), x = cx - b.left, y = cy - b.top;
    return y >= r.y && y <= r.y + r.height && (SC().left ? x < r.x : x > r.x + r.width); };
  el.addEventListener('contextmenu', e => { if (onAxis(e.clientX, e.clientY)) { e.preventDefault(); openScaleMenu(e.clientX, e.clientY); } });
  let lp = 0;                                       // 폰: 가격 눈금을 길게 누르면 메뉴
  el.addEventListener('pointerdown', e => {
    if (e.pointerType !== 'touch' || !onAxis(e.clientX, e.clientY)) return;
    const x = e.clientX, y = e.clientY; clearTimeout(lp); lp = setTimeout(() => openScaleMenu(x, y), 550);
  });
  const cancel = () => clearTimeout(lp);
  el.addEventListener('pointermove', e => { if (e.pointerType === 'touch' && Math.abs(e.movementY) + Math.abs(e.movementX) > 3) cancel(); });
  el.addEventListener('pointerup', cancel); el.addEventListener('pointercancel', cancel);
}

// ---------- 길게 누르면 십자선 + 가격 정보 (폰: 손가락으로 꾹, PC: 마우스를 오래 누르기) ----------
// 누른 채 움직이면 십자선이 따라가고 차트는 밀리지 않음. PC는 떼면 사라지고, 폰은 다음에 화면을 톡 누를 때까지 남음.
{
  const el = $('chart'), HOLD = 450;
  let t = 0, st = null, n = 0;
  const loc = e => { const b = el.getBoundingClientRect(); return [e.clientX - b.left, e.clientY - b.top]; };
  const inPlot = (x, y) => { const g = gridRect(); return g && x >= g.x && x <= g.x + g.width && y >= g.y && y <= g.y + g.height; };
  const show = (x, y) => chart.dispatchAction({ type:'showTip', x, y });
  const setInsp = on => { insp = on; document.body.classList.toggle('insp', on); chart.setOption({ tooltip:tipOpt() }); if (!on) chart.dispatchAction({ type:'hideTip' }); };
  const stop = () => { clearTimeout(t); st = null; if (insp) setInsp(false); };
  el.addEventListener('pointerdown', e => {
    if (e.pointerType === 'touch') n++;
    if (insp && e.pointerType !== 'mouse') { stop(); return; }           // 폰: 십자선이 떠 있을 때 톡 → 닫기
    clearTimeout(t); st = null;
    if (e.button !== 0 || n > 1 || tool !== 'cursor' || pickMode) return;
    const [x, y] = loc(e); if (!inPlot(x, y)) return;
    st = { x, y, id:e.pointerId, type:e.pointerType };
    t = setTimeout(() => {
      if (!st) return;
      setInsp(true); show(st.x, st.y); st.on = true;
      const sx = st.x, sy = st.y; setTimeout(() => { if (insp && st && st.on && st.x === sx) show((st.lx ?? sx) + 0.5, st.ly ?? sy); }, 40);   // 처음 한 번은 정보창이 늦게 뜨는 경우가 있어 다시
      if (st.type !== 'mouse' && navigator.vibrate) try { navigator.vibrate(12); } catch {}
    }, HOLD);
  }, true);
  el.addEventListener('pointermove', e => {
    if (!st || e.pointerId !== st.id) return;
    const [x, y] = loc(e);
    if (!st.on) { if (Math.hypot(x - st.x, y - st.y) > 8) { clearTimeout(t); st = null; } return; }
    e.stopPropagation(); e.preventDefault(); st.lx = x; st.ly = y; show(x, y);                 // 차트·가격이 같이 밀리지 않게
  }, true);
  const up = e => {
    if (e.pointerType === 'touch') n = Math.max(0, n - 1);
    if (!st || e.pointerId !== st.id) return;
    clearTimeout(t);
    if (st.on && st.type === 'mouse') { stop(); return; }
    if (st.on) { const [x, y] = loc(e); setTimeout(() => insp && show(x, y), 60); }   // 폰: 손을 떼도 남겨 두기
    st = null;
  };
  window.addEventListener('pointerup', up, true); window.addEventListener('pointercancel', e => { if (e.pointerType === 'touch') n = 0; if (st && !st.on) { clearTimeout(t); st = null; } }, true);
  el.addEventListener('pointerout', e => { if (insp && e.pointerType !== 'mouse') e.stopPropagation(); }, true);
  el.addEventListener('contextmenu', e => { if (st || insp) e.preventDefault(); });
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && insp) stop(); });
}

// ---------- 확대·축소 버튼 (오른쪽 끝을 고정하고 보이는 봉 수를 줄이고 늘림, 트레이딩뷰처럼) ----------
function zoomBy(f) {
  const dz = (chart.getOption().dataZoom || [])[0]; if (!dz) return;
  const total = candles.length + futureLen();
  let s = dz.startValue, e = dz.endValue; if (s == null || e == null) return;
  const span = Math.max(20, Math.min(total - 1, Math.round((e - s) * f)));
  s = e - span; if (s < 0) { s = 0; e = Math.min(total - 1, span); }
  chart.dispatchAction({ type:'dataZoom', dataZoomIndex:0, startValue:s, endValue:e });
}
$('zIn').addEventListener('click', () => zoomBy(0.75));
$('zOut').addEventListener('click', () => zoomBy(1 / 0.75));

// ---------- 10% 눈금자 위치: 눈금자를 더블클릭하면 현재 봉에서 몇 봉 오른쪽에 둘지 정하기 ----------
function rulerHit(x, y) {
  if (!S.show.ruler || !candles.length) return false;
  const g = gridRect(); if (!g || y < g.y || y > g.y + g.height || x > g.x + g.width) return false;
  try {
    const x0 = candles.length - 1 + rulerAhead(), w = chart.convertToPixel({ xAxisIndex:0 }, x0 + 1) - chart.convertToPixel({ xAxisIndex:0 }, x0);
    const l = chart.convertToPixel({ xAxisIndex:0 }, x0) - w / 2, r = chart.convertToPixel({ xAxisIndex:0 }, x0 + RULER_W) + w / 2;
    const c = candles[candles.length - 1].c, t = chart.convertToPixel({ yAxisIndex:0 }, c * 1.1), b = chart.convertToPixel({ yAxisIndex:0 }, c * 0.9);
    return x >= l - 6 && x <= r + 6 && y >= Math.min(t, b) - 6 && y <= Math.max(t, b) + 6;
  } catch { return false; }
}
function openRuler() {
  dlgOpen('10% 눈금자 위치', `<div class="frow"><label>현재 봉에서 <input type="number" id="rA" min="5" max="500" step="1" value="${rulerAhead()}"> 봉 오른쪽</label></div>
    <div class="frow sgBtns">${[20, 40, 60, 80, 100, 150].map(v => `<button type="button" data-ra="${v}">${v}</button>`).join('')}</div>
    <p class="hint">기본은 80봉이에요. 숫자가 작을수록 눈금자가 마지막 봉에 가까워져요.</p>`, {
    click: e => { const b = e.target.closest('[data-ra]'); if (b) $('rA').value = b.dataset.ra; },
    ok: () => { const v = Math.round(parseFloat($('rA').value)); if (v >= 5 && v <= 500) { S.rulerAhead = v; save(); firstDraw = true; render(); changed(); } },
  });
}
{
  let lastTap = { t:0, x:0, y:0 };
  $('chart').addEventListener('dblclick', e => { const b = $('chart').getBoundingClientRect(); if (rulerHit(e.clientX - b.left, e.clientY - b.top)) openRuler(); });
  $('chart').addEventListener('pointerup', e => {             // 폰: 두 번 톡
    if (e.pointerType !== 'touch') return;
    const b = $('chart').getBoundingClientRect(), x = e.clientX - b.left, y = e.clientY - b.top, now = Date.now();
    if (now - lastTap.t < 350 && Math.hypot(x - lastTap.x, y - lastTap.y) < 30 && rulerHit(x, y)) { lastTap = { t:0, x:0, y:0 }; openRuler(); return; }
    lastTap = { t:now, x, y };
  });
}
 
// 정보창(가격 정보) 위치: 손가락·마우스 반대쪽 위. 왼쪽이면 지표 목록 아래로
function tipOpt() {
  const sh = S.show, on = !!sh.info, cross = on || insp || (touchUI ? !!sh.xmb : !!sh.xpc);   // 십자선·가격: PC는 늘, 폰은 길게 누를 때. 정보창(값 목록)은 켰을 때만
  return { trigger:'axis', showContent:on, axisPointer:{ type:cross ? 'cross' : 'none', lineStyle:{ color:'rgba(215,221,229,0.45)', width:1, type:'dashed' }, crossStyle:{ color:'rgba(215,221,229,0.45)', width:1, type:'dashed' } }, backgroundColor:'rgba(21,26,33,0.94)',
    borderColor:'#2a323d', textStyle:{ color:'#d7dde5', fontSize:Math.round(12 * FZ()) }, formatter:tooltip, transitionDuration:0,
    position:(pt, _p, _d, _r, size) => {
      const W = size.viewSize[0], H = size.viewSize[1], cw = size.contentSize[0], ch = size.contentSize[1], lg = $('legend');
      if (W < cw * 2 + 40) {                     // 폰처럼 좁은 화면: 손가락과 위아래 반대쪽에 (가리지 않게)
        const g = gridRect() || { y:8, height:H - 16 }, x = Math.max(4, Math.min(W - cw - 70, pt[0] < W / 2 ? W - cw - 70 : 60));
        return [x, pt[1] > g.y + g.height / 2 ? g.y + 4 : Math.max(g.y + 4, g.y + g.height - ch - 4)];
      }
      if (pt[0] > W / 2) {
        const x = (lg ? lg.offsetLeft : 12), y = lg ? lg.offsetTop + lg.offsetHeight + 6 : 12;
        return pt[0] > W / 2 ? [x, y] : [W - cw - 76, y];
      }
      return [W - cw - 76, 12];
    } };
}
function tooltip(ps) {
  if (!ps || !ps.length) return '';
  const i = ps[0].dataIndex, c = candles[i], k = render.cache, d = I(), p = d.p;
  if (!c || !k) return '';
  const row = (lab, v, col) => v == null ? '' : `<div style="display:flex;justify-content:space-between;gap:14px"><span style="color:${col||'#8a94a3'}">${lab}</span><b style="font-family:IBM Plex Mono;font-weight:500">${fmtP(v)}</b></div>`;
  const chg = (c.c - c.o) / c.o * 100;
  return `<div style="min-width:170px"><div style="color:#8a94a3;margin-bottom:4px">${fmtT(c.t)}</div>`
    + row('시가', c.o) + row('고가', c.h) + row('저가', c.l) + row('종가', c.c)
    + `<div style="text-align:right;color:${chg>=0?C.up:C.down}">${chg>=0?'+':''}${chg.toFixed(2)}%</div>`
    + '<hr style="border:0;border-top:1px solid #2a323d;margin:4px 0">'
    + (!k.dcOn ? '' : row('HH3 ' + p[2], k.hh3[i], d.up[2]) + row('HH2 ' + p[1], k.hh2[i], d.up[1]) + row('HH1 ' + p[0], k.hh1[i], d.up[0]))
    + (S.show.bb ? row('BB 상단', k.bb[1][i], d.bbCol) + row('BB 중간', k.bb[0][i], d.bbCol) + row('BB 하단', k.bb[2][i], d.bbCol) : '')
    + (!k.dcOn ? '' : row('LL1 ' + p[0], k.ll1[i], d.lo[0]) + row('LL2 ' + p[1], k.ll2[i], d.lo[1]) + row('LL3 ' + p[2], k.ll3[i], d.lo[2])) + '</div>';
}
 
// ---------- 그리기 도구 (추세선, 수평선, 피보나치) ----------
// 점은 {t: 시각(ms), p: 가격}으로 저장 → 확대/이동/가격축 조정, 다른 시간 단위에서도 같은 자리에 표시
// 종목별로 브라우저에 저장 (트레이딩뷰처럼 시간 단위끼리 공유)
// 피보나치 기본 설정 (트레이딩뷰 기본 레벨과 색)
const FIB_BASE = { levels:[
    { v:0, on:true, c:'#787b86' }, { v:0.236, on:true, c:'#f23645' }, { v:0.382, on:true, c:'#ff9800' },
    { v:0.5, on:true, c:'#4caf50' }, { v:0.618, on:true, c:'#089981' }, { v:0.786, on:true, c:'#00bcd4' },
    { v:1, on:true, c:'#787b86' }, { v:1.618, on:true, c:'#2962ff' }, { v:2.618, on:false, c:'#f23645' },
    { v:3.618, on:false, c:'#9c27b0' }, { v:4.236, on:false, c:'#e91e63' } ],
  price:true, label:true, fill:true, extL:false, extR:false, rev:false };
// 설정 창에 늘 보이는 여분 레벨 4칸 (꺼진 채로, 숫자를 바꿔 쓰면 됨)
const FIB_EXTRA = [{ v:1.272, c:'#81c784' }, { v:1.414, c:'#4db6ac' }, { v:2, c:'#7986cb' }, { v:3, c:'#ba68c8' }];
function padFib(F) { for (const x of FIB_EXTRA) if (!F.levels.some(l => Math.abs(l.v - x.v) < 1e-9)) F.levels.push({ v:x.v, on:false, c:x.c }); F.levels.sort((a, b) => a.v - b.v); return F; }
function fibTemplate() {
  try { const t = JSON.parse(localStorage.getItem('okxfibdef') || 'null'); if (t && Array.isArray(t.levels)) return t; } catch {}
  return structuredClone(FIB_BASE);
}
function setFibDef(F) { try { localStorage.setItem('okxfibdef', JSON.stringify(F)); } catch {} cloudSaveSettings(); }
const lastFs = () => { try { const v = localStorage.getItem('okxfs'); return FS_COL[v] ? v : 'N'; } catch { return 'N'; } };
// 크기 고르기: 일반, L, M, M-1, M-2, S (번호는 미디엄만, d.fn 1·2)
const FS_OPTS = [['N', 0], ['L', 0], ['M', 0], ['M', 1], ['M', 2], ['S', 0]];
const fsOptName = (k, n) => fsShort(k) + (k === 'M' && n > 0 ? '-' + n : '');
const fnOf = d => fibSc(d) === 'M' && d.fn >= 1 ? d.fn : 0;
function setFsN(d, k, n) { d.fs = k; if (k === 'M' && n > 0) d.fn = n; else delete d.fn; }
const lastFn = () => { try { const n = +localStorage.getItem('okxfn2'); return lastFs() === 'M' && n >= 1 && n <= 2 ? n : 0; } catch { return 0; } };
const setLastFs = (k, n) => { try { localStorage.setItem('okxfs', k); localStorage.setItem('okxfn2', String(k === 'M' ? n || 0 : 0)); } catch {} };
const fsMenu = (attr, k0, n0) => `<div class="fsmenu">${FS_OPTS.map(([k, n]) => `<button type="button" class="fsi${k === k0 && n === n0 ? ' on' : ''}" ${attr}="${k}${n}"><i class="dot" style="background:${FS_COL[k]}"></i>${fsOptName(k, n)}</button>`).join('')}</div>`;
const fsChips = (attr, k0, n0, cls = '') => FS_OPTS.map(([k, n]) => `<button type="button" class="${cls}" ${attr}="${k}${n}" aria-pressed="${k === k0 && n === n0}"><b class="fsb" style="--fc:${FS_COL[k]}">${fsOptName(k, n)}</b></button>`).join('');
const fibOf = d => d.fib || (d.fib = fibTemplate());
const ov = $('draw');
// 터치(모바일): 그리는 중 안내선, 선택한 그림 위 작은 메뉴
let touchUI = matchMedia('(pointer:coarse)').matches, guide = null, tdraw = null;
const selBar = document.createElement('div');
selBar.id = 'selbar'; selBar.hidden = true;
ov.parentNode.appendChild(selBar);
let drawings = [], sel = -1, tool = 'cursor', pending = null, dragD = null, ver = 0, lastKey = '';
let drawColor = '#ffffff', lastDown = {};   // 기본 선 색 흰색 (사람 요청 2026-12-17)
// 색 바탕 위 글자색: 밝은 바탕이면 검정, 어두우면 흰색
function ink(c) { const m = /^#?([0-9a-f]{6})$/i.exec(String(c || '')); if (!m) return '#fff'; const v = parseInt(m[1], 16), r = v >> 16, g = v >> 8 & 255, b = v & 255; return (0.299 * r + 0.587 * g + 0.114 * b) > 150 ? '#000' : '#fff'; }
// 로그인 안 함: 이 브라우저에만 저장 / 로그인: 계정에 저장 (이 브라우저에는 빠른 표시용 사본)
const dKey = (inst = S.inst) => 'okxdraw:' + (user ? user.id + ':' : '') + inst;
const readLocal = k => { try { const a = JSON.parse(localStorage.getItem(k) || '[]'); return Array.isArray(a) ? a : []; } catch { return []; } };
const writeLocal = () => { try { localStorage.setItem(dKey(), JSON.stringify(drawings)); } catch {} };
let dGen = 0, dDirty = false;
const dSaveTimers = new Map();
function loadDrawings() {
  drawings = migAll(readLocal(dKey())); sel = -1; pending = null; undoReset(); initAlerts(); others = []; changed(); if (candles.length) traceUpd();
  if (user) { cloudLoadDrawings(); loadOthers(); }
}
async function cloudLoadDrawings() {
  const my = ++dGen, inst = S.inst, uid0 = user.id; dDirty = false;
  const { data, error } = await sbc.from('drawings').select('items').eq('user_id', uid0).eq('inst', inst).maybeSingle();
  if (my !== dGen || !user || user.id !== uid0 || inst !== S.inst) return;
  if (error) { toast('그림 불러오기 실패: ' + errText(error), false); return; }
  if (dDirty) { cloudSaveDrawings(); syncAlerts(); return; }          // 불러오는 사이에 그린 것은 그대로 올림
  if (data && Array.isArray(data.items)) drawings = migAll(data.items);
  else {                                                              // 처음 로그인: 이 브라우저의 그림을 계정으로 옮김
    if (!drawings.length) drawings = migAll(readLocal('okxdraw:' + inst));
    if (drawings.length) { cloudSaveDrawings(); syncAlerts(); }
  }
  writeLocal(); sel = -1; undoReset(); initAlerts(); changed(); if (candles.length) traceUpd(); pullServerState();
}
function cloudSaveDrawings() {
  if (!user || !sbc) return;
  const inst = S.inst, items = JSON.parse(JSON.stringify(drawings)), uid0 = user.id;
  clearTimeout(dSaveTimers.get(inst));
  dSaveTimers.set(inst, setTimeout(async () => {
    dSaveTimers.delete(inst);
    const { error } = await sbc.from('drawings').upsert({ user_id:uid0, inst, items, updated_at:new Date().toISOString() }, { onConflict:'user_id,inst' });
    if (error) toast('그림 저장 실패: ' + errText(error), false);
    else if (user && user.id === uid0) cloudSaveShared(inst, items);   // 공유를 모두 끄거나 지우면 빈 목록으로 덮어씀
  }, 800));
}
// 되돌리기 (Ctrl+Z) / 다시 실행 (Ctrl+Y, Ctrl+Shift+Z): 저장할 때마다 직전 상태를 쌓아 둠 (종목마다 새로 시작)
const undoS = [], redoS = []; let undoBase = '[]';
function undoReset() { undoS.length = 0; redoS.length = 0; undoBase = JSON.stringify(drawings); }
function undoMark() { const now = JSON.stringify(drawings); if (now === undoBase) return; undoS.push(undoBase); if (undoS.length > 60) undoS.shift(); redoS.length = 0; undoBase = now; }
function undoDo(redo) {
  const from = redo ? redoS : undoS, to = redo ? undoS : redoS; if (!from.length) return;
  to.push(JSON.stringify(drawings)); drawings = JSON.parse(from.pop()); undoBase = JSON.stringify(drawings);
  sel = -1; pending = null; writeLocal(); dDirty = true; initAlerts(); cloudSaveDrawings(); syncAlerts(); changed();
}
function saveDrawings() { undoMark(); writeLocal(); dDirty = true; initAlerts(); cloudSaveDrawings(); syncAlerts(); }
function undoMarkBtns() { try { const u = $('tUndo'), r = $('tRedo'); if (u) u.disabled = !undoS.length; if (r) r.disabled = !redoS.length; } catch {} }
function changed() { ver++; drawRefresh(); lockAllMark(); undoMarkBtns(); const ot = $('otree'); if (ot && !ot.hidden) buildTree(); const b = $('dShare'); if (b) b.setAttribute('aria-pressed', sel >= 0 && drawings[sel] && drawings[sel].shared ? 'true' : 'false'); }
 
// 시각 ↔ 봉 위치(소수 가능)
function tToIdx(t) {
  const n = candles.length, ms = tfInfo()[2];
  if (t >= candles[n - 1].t) return n - 1 + (t - candles[n - 1].t) / ms;
  if (t <= candles[0].t) return (t - candles[0].t) / ms;
  let lo = 0, hi = n - 1;
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (candles[m].t <= t) lo = m; else hi = m; }
  return lo + (t - candles[lo].t) / (candles[hi].t - candles[lo].t);
}
function idxToT(i) {
  const n = candles.length, ms = tfInfo()[2], r = Math.round(i);
  if (r >= n - 1) return candles[n - 1].t + (r - n + 1) * ms;
  if (r <= 0) return candles[0].t + r * ms;
  return candles[r].t;
}
// 현재 화면의 좌표 변환
function view() {
  const g = gridRect(); if (!g || !candles.length) return null;
  const ext = chart.getModel().getComponent('xAxis').axis.scale.getExtent();
  const s = ext[0], e = ext[1] > ext[0] ? ext[1] : ext[0] + 1;
  const ps = chart.convertToPixel({ xAxisIndex:0 }, s), pe = chart.convertToPixel({ xAxisIndex:0 }, e);
  const step = (pe - ps) / (e - s);
  const yr = curRange();
  return { g, s, ps, step, yr,
    X: t => ps + (tToIdx(t) - s) * step,
    Y: p => chart.convertToPixel({ yAxisIndex:0 }, p),
    pt: (x, y) => ({ t: idxToT(s + (x - ps) / step), p: chart.convertFromPixel({ yAxisIndex:0 }, y) }) };
}
function evXY(e) { const b = ov.getBoundingClientRect(); return [e.clientX - b.left, e.clientY - b.top]; }
const esc = c => String(c).replace(/[^#0-9a-fA-F]/g, '');
 
// 기간 글자: 2일 3시간, 3시간 45분, 45분
function durText(ms) {
  const m = Math.round(ms / 60000), dd = Math.floor(m / 1440), hh = Math.floor(m % 1440 / 60), mm = m % 60;
  return dd ? `${dd}일${hh ? ' ' + hh + '시간' : ''}` : hh ? `${hh}시간${mm ? ' ' + mm + '분' : ''}` : `${mm}분`;
}
// 알람이 켜진 선 옆에 작은 종 표시
const bellSVG = (x, y, col) => `<g transform="translate(${x},${y})"><rect width="16" height="16" rx="4" fill="#0e1116" stroke="${col}"/><path d="M8 3.5c-2 0-3 1.4-3 3.2V9l-1 1.6h8L11 9V6.7c0-1.8-1-3.2-3-3.2zM6.8 12a1.2 1.2 0 0 0 2.4 0" fill="none" stroke="#ffd54f" stroke-width="1.2"/></g>`;
// 피보나치 크기: L(라지·장기 큰 파동) / M(미디엄·지금 파동의 목표) / S(스몰·그 안의 반등/반락), 번호(M-2 등)와 목표 방향
const fibSc = d => FS_COL[d.fs] ? d.fs : 'N';                 // 크기를 안 정한 피보 = 일반
const fibTag = d => fsOptName(fibSc(d), fnOf(d));
function fibDir(d) {                     // 1 너머 확장 레벨(1.618 …)이 가는 쪽 = 목표 방향 (직접 정했으면 그것)
  if (d.fd === 'up' || d.fd === 'down') return d.fd;
  if (!d.a || !d.b) return 'up';
  const F = fibOf(d), [A, B] = F.rev ? [d.b, d.a] : [d.a, d.b]; return A.p >= B.p ? 'up' : 'down';
}
// 추적 피보 (사람 요청 2026-12-24): 찍은 점(b, 0)은 고정, 1(a)은 그 봉 이후의 최고가(저점에서 찍음) / 최저가(고점에서 찍음)를 실시간으로 따라감
function traceEnd(d) {
  const n = candles.length; if (!n || !d.b) return null;
  const i0 = d.b.t < candles[0].t ? 0 : Math.max(0, Math.ceil(tToIdx(d.b.t) - 1e-6)); if (i0 >= n) return null;
  let k = i0; for (let i = i0; i < n; i++) if (d.tu ? candles[i].h > candles[k].h : candles[i].l < candles[k].l) k = i;
  const e = { t:candles[k].t, p:d.tu ? candles[k].h : candles[k].l }, o = d.a;
  // 이 차트가 못 보는 구간(불러온 봉보다 오래됨, 큰 시간봉의 찍은 봉 안)에서 찾은 값은 지켜 둠
  if (o && o.t >= d.b.t && o.t < candles[i0].t && (d.tu ? o.p > e.p : o.p < e.p)) return o;
  return e;
}
let traceTimer = 0;
function traceUpd() {
  let ch = false;
  for (const d of drawings) if (d.type === 'fib' && d.trace) {
    const e = traceEnd(d); if (!e || (d.a && d.a.t === e.t && d.a.p === e.p)) continue;
    d.a = e; ch = true;
  }
  if (!ch) return;
  changed();
  if (!traceTimer) traceTimer = setTimeout(() => { traceTimer = 0; writeLocal(); dDirty = true; initAlerts(); cloudSaveDrawings(); syncAlerts(); }, 3000);   // 알림 가격도 새 피보로 (3초에 한 번)
}
// 찍은 자리 근처(PC ±12px, 폰 ±24px, 최소 ±2봉)에서 가장 낮은 저가 / 가장 높은 고가 중 손가락·마우스에 가까운 쪽에 붙임
function traceSnap(V, x, y) {
  const n = candles.length; if (!n || !V) return null;
  const pt = V.pt(x, y), ic = Math.round(tToIdx(pt.t)), r = Math.max(2, Math.ceil((touchUI ? 24 : 12) / Math.max(0.5, V.step)));
  const a = Math.max(0, ic - r), b = Math.min(n - 1, ic + r); if (a > b) return null;
  let lo = a, hi = a; for (let i = a; i <= b; i++) { if (candles[i].l < candles[lo].l) lo = i; if (candles[i].h > candles[hi].h) hi = i; }
  const tu = pt.p <= (candles[lo].l + candles[hi].h) / 2, k = tu ? lo : hi;   // 근처 봉들의 가운데보다 아래를 찍으면 저점
  return { t:candles[k].t, p:tu ? candles[k].l : candles[k].h, tu };
}
// 끈 구간: 구간 가운데보다 아래에서 끌면 구간의 최저점, 위에서 끌면 최고점이 기준
const traceBoxDir = (hi, lo, p) => p <= (candles[lo].l + candles[hi].h) / 2;
function traceBox(bx) {
  const n = candles.length; let i0 = Math.max(0, Math.round(tToIdx(Math.min(bx.a.t, bx.b.t)))), i1 = Math.min(n - 1, Math.round(tToIdx(Math.max(bx.a.t, bx.b.t))));
  if (i1 < i0) return;
  let hi = i0, lo = i0; for (let i = i0; i <= i1; i++) { if (candles[i].h > candles[hi].h) hi = i; if (candles[i].l < candles[lo].l) lo = i; }
  const tu = traceBoxDir(hi, lo, bx.a.p), k = tu ? lo : hi;
  traceAdd({ t:candles[k].t, p:tu ? candles[k].l : candles[k].h, tu });
}
function traceNew(V, x, y) { const sn = traceSnap(V, x, y); if (sn) traceAdd(sn); }
function traceAdd(sn) {
  const tu = sn.tu, c = candles[Math.round(tToIdx(sn.t))];
  const d = { type:'fib', trace:1, tu:tu ? 1 : 0, b:{ t:sn.t, p:sn.p }, a:{ t:c.t, p:tu ? c.h : c.l }, color:drawColor, fib:fibTemplate(), fs:lastFs() };
  if (lastFn() > 0) d.fn = lastFn();
  const e = traceEnd(d); if (e) d.a = e;
  drawings.push(d); sel = drawings.length - 1; saveDrawings(); setTool('cursor');
}
// 피보 안에서 어디까지 왔는지: 0 = 끝점, 1 = 시작점, 1 넘으면 목표 쪽 확장 (현재 / 끝점 이후 최고)
function fibDepth(d) {
  if (!candles.length) return null;
  const F = fibOf(d), [A, B] = F.rev ? [d.b, d.a] : [d.a, d.b], span = A.p - B.p; if (!span) return null;
  const n = candles.length, lv = p => (p - B.p) / span, from = Math.max(0, Math.ceil(tToIdx(Math.max(d.a.t, d.b.t))));
  let mx = null; for (let i = from; i < n; i++) { const v = lv(span > 0 ? candles[i].h : candles[i].l); if (mx == null || v > mx) mx = v; }
  return { now:lv(candles[n - 1].c), max:mx };
}
const fibName = d => `${d.nm ? d.nm + ' · ' : ''}${fibTag(d)} ${fibDir(d) === 'up' ? '상승' : '하락'}`;   // d.nm = 직접 붙인 이름
const fibVis = d => d.type !== 'fib' || S.show['f' + fibSc(d)] !== 0;
// 선 굵기(d.w 1~4)와 모양(d.ls: 실선 / dash 파선 / dot 점선)
const DASH = { dash:'7 5', dot:'1.5 4' };
function LA(d, on, base) {
  const w = (d.w || base) + (on ? 0.8 : 0), da = DASH[d.ls];
  return `stroke-width="${w}"${da ? ` stroke-dasharray="${da}" stroke-linecap="round"` : ''}`;
}
function shapeSVG(d, i, V, preview) {
  const col = esc(d.color || '#2962ff'), on = i === sel, g = V.g, R = g.x + g.width;
  let out = '';
  const handle = (x, y, h) => !on ? '' : touchUI
    ? `<circle class="h" data-i="${i}" data-h="${h}" cx="${x}" cy="${y}" r="9" stroke="${col}"/><circle class="h hbig" data-i="${i}" data-h="${h}" cx="${x}" cy="${y}" r="22"/>`
    : `<circle class="h" data-i="${i}" data-h="${h}" cx="${x}" cy="${y}" r="5" stroke="${col}"/>`;
  if (d.type === 'pos') return posSVG(d, i, V, on, preview);
  if (d.type === 'fibbox') {                                    // 피보 영역 고르는 중: 끈 구간 + 그 안의 최고·최저
    const xa = V.X(d.a.t), xb = V.X(d.b.t), L = Math.min(xa, xb), W = Math.abs(xb - xa);
    let h = -Infinity, l = Infinity, hi = -1, lo = -1; const n = candles.length, i0 = Math.max(0, Math.round(tToIdx(Math.min(d.a.t, d.b.t)))), i1 = Math.min(n - 1, Math.round(tToIdx(Math.max(d.a.t, d.b.t))));
    for (let k = i0; k <= i1; k++) { if (candles[k].h > h) { h = candles[k].h; hi = k; } if (candles[k].l < l) { l = candles[k].l; lo = k; } }
    out += `<rect x="${L}" y="${g.y}" width="${W}" height="${g.height}" fill="#2962ff" fill-opacity="0.08" stroke="#2962ff" stroke-dasharray="4 3"/>`;
    if (isFinite(h) && d.trace) { const tu = traceBoxDir(hi, lo, d.a.p), p = tu ? l : h, k = tu ? lo : hi, sx = V.X(candles[k].t), sy = V.Y(p);   // 추적 피보: 구간의 저점(또는 고점)만
      out += `<circle cx="${sx}" cy="${sy}" r="6" fill="none" stroke="#fff" stroke-width="2"/><text class="cafst" x="${sx + 9}" y="${sy + (tu ? 16 : -8)}" fill="#fff">${tu ? '저점 0 → 이후 최고가 추적' : '고점 0 → 이후 최저가 추적'} (${fmtP(p)})</text>`;
    } else if (isFinite(h)) { const up = fibAUp(hi, lo);
      for (const [p, t] of [[h, up ? '1' : '0'], [l, up ? '0' : '1']]) out += `<line x1="${L}" y1="${V.Y(p)}" x2="${L + W}" y2="${V.Y(p)}" stroke="#d7dde5" stroke-dasharray="2 2"/><text class="cafst" x="${L + W + 4}" y="${V.Y(p) + 4}" fill="#d7dde5">${t} (${fmtP(p)})</text>`; }
    return out;
  }   // 포지션: 점 + 진입선 + 피보마다 조정 %
  if (d.type === 'text') {                                      // 글자: 찍은 시각·가격에 붙어 다님
    const x = V.X(d.a.t), y = V.Y(d.a.p), fz = d.fsz || 14, lines = String(d.txt || '').split('\n');
    const w = Math.max(...lines.map(l => [...l].reduce((m, ch) => m + (ch.charCodeAt(0) > 255 ? fz : fz * 0.6), 0))) + 12, h = lines.length * fz * 1.3 + 8;
    if (d.bg) out += `<rect x="${x - 6}" y="${y - fz - 4}" width="${w}" height="${h}" rx="4" fill="${col}"/>`;   // 상자: 선 색 바탕 + 대비 글자색
    if (on) out += `<rect x="${x - 6}" y="${y - fz - 4}" width="${w}" height="${h}" rx="4" fill="none" stroke="${col}" stroke-dasharray="3 3"/>`;
    out += `<text class="dtext" x="${x}" y="${y}" fill="${d.bg ? ink(d.color || drawColor) : col}" style="font-size:${fz}px">${lines.map((l, k) => `<tspan x="${x}" dy="${k ? fz * 1.3 : 0}">${escH(l) || ' '}</tspan>`).join('')}</text>`;
    if (!preview) out += `<rect class="hitfill" data-i="${i}" x="${x - 6}" y="${y - fz - 4}" width="${w}" height="${h}"/>`;
    return out;
  }
  if (d.type === 'vline') {                                     // 수직선: 시간 표시 (미래 빈 곳에도)
    const x = V.X(d.t), B = g.y + g.height;
    out += `<line x1="${x}" y1="${g.y}" x2="${x}" y2="${B}" stroke="${col}" ${LA(d, on, 1.3)}/>`;
    if (!preview) out += `<line class="hit" data-i="${i}" x1="${x}" y1="${g.y}" x2="${x}" y2="${B}"/>`;
    out += handle(x, g.y + g.height / 2, 0);
    return out;
  }
  if (d.type === 'hline') {                                     // 수평선 (d.ray = 수평 레이: 찍은 시각부터 오른쪽으로만)
    const y = V.Y(d.p), xr = d.ray ? V.X(d.t) : g.x, x0 = Math.max(g.x, xr);
    if (x0 < R) out += `<line x1="${x0}" y1="${y}" x2="${R}" y2="${y}" stroke="${col}" ${LA(d, on, 1.3)}/>`;
    if (d.ray && xr >= g.x && xr <= R) out += `<circle cx="${xr}" cy="${y}" r="2.5" fill="${col}"/>`;
    out += `<rect x="${R + 1}" y="${y - 9}" width="66" height="18" rx="3" fill="${col}"/><text x="${R + 5}" y="${y + 4}" fill="${ink(d.color || '#2962ff')}">${fmtP(d.p)}</text>`;
    if (!preview && x0 < R) out += `<line class="hit" data-i="${i}" x1="${x0}" y1="${y}" x2="${R}" y2="${y}"/>`;
    if (d.alert && d.alert.on) out += bellSVG(R - 24, y - 20, col);
    out += handle(d.ray ? xr : (g.x + R) / 2, y, 0);
    return out;
  }
  if (d.type === 'path') {                                      // 패스: 점을 차례로 이은 꺾은선 + 끝에 화살표
    const P = [...(d.pts || []), ...(d.cur ? [d.cur] : [])].map(q => [V.X(q.t), V.Y(q.p)]);
    if (P.length < 1) return out;
    const pts = P.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(' ');
    out += `<polyline points="${pts}" fill="none" stroke="${col}" ${LA(d, on, 1.6)} stroke-linejoin="round"/>`;
    if (P.length > 1) {                                         // 화살촉
      const [xa, ya] = P[P.length - 2], [xb, yb] = P[P.length - 1], ang = Math.atan2(yb - ya, xb - xa), L = 11 + (d.w || 1) * 2;
      const p1 = [xb - L * Math.cos(ang - 0.45), yb - L * Math.sin(ang - 0.45)], p2 = [xb - L * Math.cos(ang + 0.45), yb - L * Math.sin(ang + 0.45)];
      out += `<polyline points="${p1.join(',')} ${xb},${yb} ${p2.join(',')}" fill="none" stroke="${col}" stroke-width="${1.6 + ((d.w || 1) - 1)}" stroke-linecap="round" stroke-linejoin="round"/>`;
    }
    if (!preview) out += `<polyline class="hit" data-i="${i}" points="${pts}"/>`;
    if (on || preview) (d.pts || []).forEach((q, k) => { const x = V.X(q.t), y = V.Y(q.p);
      out += on ? handle(x, y, 'p' + k) : `<circle cx="${x}" cy="${y}" r="4" fill="#0e1116" stroke="${col}" stroke-width="1.5"/>`; });
    return out;
  }
  if (d.type === 'pen') {                                       // 펜: 자유 곡선
    const pts = (d.pts || []).map(q => `${V.X(q.t).toFixed(1)},${V.Y(q.p).toFixed(1)}`).join(' ');
    out += `<polyline points="${pts}" fill="none" stroke="${col}" ${LA(d, on, 2)} stroke-linecap="round" stroke-linejoin="round"/>`;
    if (!preview) out += `<polyline class="hit" data-i="${i}" points="${pts}"/>`;
    return out;
  }
  const x1 = V.X(d.a.t), y1 = V.Y(d.a.p), x2 = V.X(d.b.t), y2 = V.Y(d.b.p);
  if (d.type === 'range') {                                     // 날짜·가격 범위: 가격 변화, 봉 수, 기간
    const L = Math.min(x1, x2), Rr = Math.max(x1, x2), T = Math.min(y1, y2), B = Math.max(y1, y2);
    const up = d.b.p >= d.a.p, c = up ? '#2962ff' : '#f23645', mx = (L + Rr) / 2, my = (T + B) / 2;
    const dp = d.b.p - d.a.p, pct = d.a.p ? dp / d.a.p * 100 : 0, sg = dp >= 0 ? '+' : '-';
    const bars = Math.round(tToIdx(d.b.t) - tToIdx(d.a.t)), span = durText(Math.abs(d.b.t - d.a.t));
    const arrow = (xa, ya, xb, yb) => { const a = Math.atan2(yb - ya, xb - xa), k = 7;
      return `<line x1="${xa}" y1="${ya}" x2="${xb}" y2="${yb}" stroke="${c}" stroke-width="1.5"/>`
        + `<path d="M${xb},${yb} L${xb - k * Math.cos(a - 0.45)},${yb - k * Math.sin(a - 0.45)} L${xb - k * Math.cos(a + 0.45)},${yb - k * Math.sin(a + 0.45)}Z" fill="${c}"/>`; };
    out += `<rect x="${L}" y="${T}" width="${Math.max(1, Rr - L)}" height="${Math.max(1, B - T)}" fill="${c}" fill-opacity="0.15" stroke="${c}" stroke-opacity="0.6"/>`;
    if (Math.abs(y2 - y1) > 10) out += arrow(mx, y1, mx, y2);
    if (Math.abs(x2 - x1) > 10) out += arrow(x1, my, x2, my);
    const t1 = `${sg}${fmtP(Math.abs(dp))} (${sg}${Math.abs(pct).toFixed(2)}%)`, t2 = `${Math.abs(bars)}봉 · ${span}`;
    const w = Math.max(t1.length, t2.length * 1.25) * 6.8 + 16, ly = up ? T - 42 : B + 6;
    out += `<rect x="${mx - w / 2}" y="${ly}" width="${w}" height="36" rx="4" fill="${c}"/>`
      + `<text x="${mx}" y="${ly + 15}" fill="#fff" text-anchor="middle">${t1}</text>`
      + `<text x="${mx}" y="${ly + 30}" fill="#fff" text-anchor="middle">${t2}</text>`;
    if (!preview) out += `<polyline class="hit" data-i="${i}" points="${L},${T} ${Rr},${T} ${Rr},${B} ${L},${B} ${L},${T}"/>`
      + `<rect class="hitfill" data-i="${i}" x="${L}" y="${T}" width="${Math.max(1, Rr - L)}" height="${Math.max(1, B - T)}"/>`;
  } else if (d.type === 'trend') {
    let ex = x2, ey = y2;
    if (d.extR && x2 !== x1) { ex = x2 > x1 ? R : g.x; ey = y2 + (y2 - y1) / (x2 - x1) * (ex - x2); }   // 오른쪽(끝점 방향)으로 연장
    out += `<line x1="${x1}" y1="${y1}" x2="${ex}" y2="${ey}" stroke="${col}" ${LA(d, on, 1.5)}/>`;
    if (!preview) out += `<line class="hit" data-i="${i}" x1="${x1}" y1="${y1}" x2="${ex}" y2="${ey}"/>`;
    if (d.alert && d.alert.on) out += bellSVG(x2 + 8, y2 - 18, col);
  } else if (d.type === 'fib') {
    const F = fibOf(d);
    const lv = F.levels.filter(l => l.on && isFinite(l.v)).sort((m, n) => m.v - n.v);
    const [A, B] = F.rev ? [d.b, d.a] : [d.a, d.b];          // 기본: 끝점 0, 시작점 1 (트레이딩뷰와 같음)
    const price = v => B.p + (A.p - B.p) * v;
    const alv = d.alert && d.alert.on ? (d.alert.levels || []) : [];
    const L0 = Math.min(x1, x2), R0 = Math.max(x1, x2, L0 + 2);
    const L = F.extL ? g.x : L0, Rr = F.extR ? R : R0;
    if (F.fill) for (let k = 0; k < lv.length - 1; k++) {
      const ya = V.Y(price(lv[k].v)), yb = V.Y(price(lv[k + 1].v));
      out += `<rect x="${L}" y="${Math.min(ya, yb)}" width="${Rr - L}" height="${Math.abs(yb - ya)}" fill="${esc(fsUni(d) ? fibUC(d) : lv[k + 1].c)}" fill-opacity="${fsUni(d) ? 0.05 : 0.1}"/>`;
    }
    const rlv = d.alert && d.alert.rOn && d.alert.rshow !== 0 && F.lpos === 'R' && F.extR ? fibRules(d.alert).filter(x => x.m).map(x => x.v) : [];   // 메시지 있는 레벨만 (메시지 글자에 비율이 들어 있음)   // 단계 알림 글자와 겹치는 오른쪽 라벨은 생략
    for (const l of lv) {
      const pv = price(l.v), y = V.Y(pv), c = esc(fsUni(d) ? fibUC(d) : l.c);
      out += `<line x1="${L}" y1="${y}" x2="${Rr}" y2="${y}" stroke="${c}" stroke-width="1"/>`;
      const txt = (F.label ? String(l.v) : '') + (F.price ? (F.label ? ' (' + fmtP(pv) + ')' : fmtP(pv)) : '');
      if (txt && !rlv.some(v => Math.abs(v - l.v) < 1e-9)) out += F.lpos === 'R'                         // 라벨 오른쪽
        ? (F.extR ? `<text x="${R - 4}" y="${y - 3}" fill="${c}" text-anchor="end">${txt}</text>` : (Rr + 4 + txtW(txt) > R ? `<text x="${R - 4}" y="${y - 3}" fill="${c}" text-anchor="end">${txt}</text>` : `<text x="${Rr + 4}" y="${y + 4}" fill="${c}">${txt}</text>`))
        : F.extL || L0 - 4 - txtW(txt) < g.x ? `<text x="${g.x + 4}" y="${y - 3}" fill="${c}">${txt}</text>`   // 시작점이 화면 왼쪽 밖이면 화면 안쪽에
                 : `<text x="${L0 - 4}" y="${y + 4}" fill="${c}" text-anchor="end">${txt}</text>`;
      if (!preview) out += `<line class="hit" data-i="${i}" x1="${L}" y1="${y}" x2="${Rr}" y2="${y}"/>`;
      if (alv.includes(l.v)) out += bellSVG(F.lpos === 'R' && F.extR ? L + 4 : Rr - 22, y - 18, c);
    }
    out += `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${col}" stroke-dasharray="4 4" stroke-width="1"/>`;
    if (!preview || i === -2) out += ruleSVG(d, V);           // -2 = 다른 사람이 공유한 그림
    {                                                        // 크기·방향 이름표 (예: M-2 하락 목표)
      const fc = FS_COL[fibSc(d)], up = fibDir(d) === 'up', dp = preview && i === -1 ? null : fibDepth(d);
      const txt = `${d.trace ? '추적 · ' : ''}${d.nm ? d.nm + ' · ' : ''}${fibTag(d)} ${up ? '▲ 상승' : '▼ 하락'}` + (dp ? ` · 현재 ${dp.now.toFixed(3)}` + (dp.max != null ? ` · 최대 ${dp.max.toFixed(3)}` : '') : '');
      const tx = Math.max(g.x + 2, Math.min(x1, x2)), ty = Math.min(y1, y2) - 8, tw = [...txt].reduce((w, ch) => w + (ch.charCodeAt(0) > 255 ? 11.5 : 6.8), 12);
      if (S.show.ftag !== 0 || i === sel) out += `<g class="ftag"><rect x="${tx}" y="${ty - 14}" width="${tw}" height="18" rx="4" fill="${fc}" fill-opacity="0.92"/><text x="${tx + 6}" y="${ty - 1}" fill="#0e1116">${txt}</text></g>`;
    }
    if (!preview) out += `<line class="hit" data-i="${i}" x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}"/>`;
  }
  out += handle(x1, y1, 'a') + handle(x2, y2, 'b');
  return out;
}
// 그림 옆 작은 이름표 (공유한 사람 / 내 공유 표시)
function byTag(d, V, text, other) {
  const g = V.g; let x, y;
  if (d.type === 'hline') {                                    // 수평선: 지표 목록에 가리지 않게 마지막 봉 오른쪽에 (레이는 시작점 옆)
    const lx = candles.length ? V.X(candles[candles.length - 1].t) + 12 : g.x + 6;
    x = d.ray ? Math.max(g.x, V.X(d.t)) + 6 : Math.max(g.x + 6, Math.min(lx, g.x + g.width - 140)); y = V.Y(d.p) - 6; }
  else if (d.type === 'trend' && d.b) { const e = d.b.t >= d.a.t ? d.b : d.a; x = Math.min(V.X(e.t) + 6, g.x + g.width - 120); y = V.Y(e.p) - 8; }   // 추세선: 오른쪽 끝점 옆
  else if (d.type === 'vline') { x = V.X(d.t) + 4; y = g.y + 18; }
  else if (d.type === 'pen' || d.type === 'path') { const q = (d.pts || [])[0]; if (!q) return ''; x = V.X(q.t); y = V.Y(q.p) - 8; }
  else if (d.type === 'fib' && d.b) { x = Math.min(V.X(d.a.t), V.X(d.b.t)); y = Math.max(V.Y(d.a.p), V.Y(d.b.p)) + 22; }   // 피보: 아래쪽 끝 밑에 (피보 이름표와 겹치지 않게)
  else { x = V.X(d.a.t); y = V.Y(d.a.p) - 8; }
  const t = (other ? '👤 ' : text.startsWith('🔒') ? '' : '⇪ ') + text, w = t.length * 7 + 10;
  return `<g class="bytag"><rect x="${x}" y="${y - 13}" width="${w}" height="16" rx="3" fill="#0e1116" fill-opacity="0.85" stroke="${esc(d.color || '#888')}"/><text x="${x + 5}" y="${y - 1}" fill="#d7dde5">${escH(t)}</text></g>`;
}
const snapT = t => idxToT(Math.round(tToIdx(t)));             // 봉 위치에 맞추기 (미래 빈 곳 포함)
function vLabel(d, V) {                                         // 수직선 시간 글자: 시간 축 위에 (차트 밖이라 잘라내기 없이)
  const g = V.g, x = V.X(d.t); if (x < g.x || x > g.x + g.width) return '';
  const B = g.y + g.height, lb = fmtT(d.t), w = lb.length * 6.8 + 12, col = esc(d.color || '#2962ff');
  return `<rect x="${x - w / 2}" y="${B + 2}" width="${w}" height="18" rx="3" fill="${col}"/><text x="${x}" y="${B + 15}" fill="${ink(d.color || '#2962ff')}" text-anchor="middle">${lb}</text>`;
}
function fzScale(fz) {                            // 차트 위 글자 크기 키우기/줄이기 (글자 뒤 상자도 같이)
  const tx = [...ov.querySelectorAll('text')], fs = tx.map(t => parseFloat(getComputedStyle(t).fontSize) || 11);
  tx.forEach((t, k) => {
    const w0 = t.closest('[data-fz]'), z = w0 ? +w0.dataset.fz : fz; if (z === 1) return;
    t.style.fontSize = (fs[k] * z) + 'px';
    const r = t.previousElementSibling;
    if (r && r.tagName === 'rect' && r.parentNode === t.parentNode && r.parentNode !== ov) {
      const x = +r.getAttribute('x'), y = +r.getAttribute('y'), w = +r.getAttribute('width'), h = +r.getAttribute('height');
      if (!isFinite(w) || !isFinite(h)) return;
      const mid = t.getAttribute('text-anchor') === 'middle';
      r.setAttribute('width', w * z); r.setAttribute('height', h * z); r.setAttribute('y', y + h - h * z);
      if (mid) r.setAttribute('x', x + w / 2 - w * z / 2);
    }
  });
}
function drawRefresh() {
  let V; try { V = view(); } catch { V = null; }
  if (!V || !V.yr) { ov.innerHTML = ''; lastKey = ''; return; }
  const key = [V.ps, V.step, V.yr[0], V.yr[1], V.g.width, V.g.height, ver].join();
  if (key === lastKey) return;
  lastKey = key;
  const g = V.g;
  // 다른 사람이 공유한 그림 (보기 전용, 흐리게 + 이름)
  let body = (S.show.oth === 0 ? [] : others).filter(d => fibVis(d) && !othHidden(d)).map(d => `<g class="other" opacity="0.7">${shapeSVG(d, -2, V, true)}${byTag(d, V, nameOf(d._by), true)}</g>`).join('');
  const fzw = (d, h) => { const z = fzOf(d.type === 'fib' ? (d.fib || {}).fz : d.fz); return z ? `<g data-fz="${z}">${h}</g>` : h; };
  body += drawings.map((d, i) => !fibVis(d) || (d.hide && i !== sel) ? '' : fzw(d, shapeSVG(d, i, V, false)) + (d.shared || d.lock ? byTag(d, V, d.lock ? (d.shared ? '🔒 잠금 · 공유' : '🔒 잠금') : '공유', false) : '')).join('');
  if (pending) body += shapeSVG(pending, -1, V, true);
  let guideT = '';
  if (guide) {                                                   // 그리는 중 (PC 마우스 · 터치): 화면 전체 십자선 + 가격·시간: 손가락에 가려도 위치가 보이게 십자 안내선
    const R = g.x + g.width, gy = Math.max(g.y, Math.min(g.y + g.height, guide.y)), gx = Math.max(g.x, Math.min(R, guide.x));
    body += `<g class="guide"><line x1="${g.x}" y1="${gy}" x2="${R}" y2="${gy}"/><line x1="${gx}" y1="${g.y}" x2="${gx}" y2="${g.y + g.height}"/>`
      + `<circle cx="${gx}" cy="${gy}" r="4"/><rect x="${R + 1}" y="${gy - 10}" width="70" height="20" rx="3"/><text x="${R + 5}" y="${gy + 4}">${fmtP(V.pt(gx, gy).p)}</text></g>`;
    const lb = fmtT(snapT(V.pt(gx, gy).t)), w = lb.length * 6.8 + 12, B = g.y + g.height;   // 시간 축 위 시간 글자
    guideT = `<g class="guide"><rect x="${gx - w / 2}" y="${B + 2}" width="${w}" height="18" rx="3"/><text x="${gx}" y="${B + 15}" text-anchor="middle">${lb}</text></g>`;
    if (tool === 'fibT' && !pending) { const sn = traceSnap(V, gx, gy); if (sn) { const sx = V.X(sn.t), sy = V.Y(sn.p);   // 추적 피보: 붙을 자리 미리 보기
      body += `<circle cx="${sx}" cy="${sy}" r="6" fill="none" stroke="#fff" stroke-width="2"/><text x="${sx + 9}" y="${sy + (sn.tu ? 16 : -8)}" fill="#fff">${sn.tu ? '저점' : '고점'} ${fmtP(sn.p)}</text>`; } }
  }
  ov.innerHTML = `<defs><clipPath id="dclip"><rect x="${g.x - 56}" y="${g.y}" width="${g.width + 128}" height="${g.height}"/></clipPath></defs><g clip-path="url(#dclip)">${body}</g>${[...others, ...drawings, ...(pending ? [pending] : [])].filter(d => d.type === 'vline').map(d => vLabel(d, V)).join('')}${guideT}`;
  const fz = FZ(); if (fz !== 1 || ov.querySelector('[data-fz]')) fzScale(fz);
  placeSelBar(V);
}
// ---------- 터치(모바일) 전용: 선택한 그림 위에 뜨는 작은 메뉴 ----------
const SB_ICON = {
  grip:'<svg viewBox="0 0 24 24"><g fill="currentColor" stroke="none"><circle cx="9" cy="6" r="1.4"/><circle cx="15" cy="6" r="1.4"/><circle cx="9" cy="12" r="1.4"/><circle cx="15" cy="12" r="1.4"/><circle cx="9" cy="18" r="1.4"/><circle cx="15" cy="18" r="1.4"/></g></svg>',
  pen:'<svg viewBox="0 0 24 24"><path d="M5 16l9.5-9.5 3 3L8 19H5z"/><path d="M13 8l3 3"/></svg>',
  set:'<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M4.9 19.1L7 17M17 7l2.1-2.1"/></svg>',
  alert:'<svg viewBox="0 0 24 24"><path d="M12 4c-3 0-5 2.2-5 5v4l-2 3h14l-2-3V9c0-2.8-2-5-5-5zM10 19a2 2 0 0 0 4 0"/></svg>',
  del:'<svg viewBox="0 0 24 24"><path d="M5 7h14M9 7V4h6v3M7 7l1 13h8l1-13"/></svg>',
  close:'<svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg>',
  lock:'<svg viewBox="0 0 24 24"><rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/></svg>',
  unlock:'<svg viewBox="0 0 24 24"><rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 7.5-1.9"/></svg>',
  share:'<svg viewBox="0 0 24 24"><circle cx="18" cy="5" r="2.5"/><circle cx="6" cy="12" r="2.5"/><circle cx="18" cy="19" r="2.5"/><path d="M8.2 10.8l7.6-4.4M8.2 13.2l7.6 4.4"/></svg>' };
const lineIcon = (w, ls) => `<svg viewBox="0 0 24 24"><path d="M3 12h18" stroke-width="${w}"${DASH[ls] ? ` stroke-dasharray="${ls === 'dot' ? '1 3.2' : '4.5 3'}"` : ''}/></svg>`;
const SB_W = [1, 2, 3, 4], SB_LS = [['', '실선'], ['dash', '파선'], ['dot', '점선']];
// 선택 막대 위치: 그립(⠿)으로 끌어서 옮기면 그 자리에 고정 (트레이딩뷰처럼). 그립을 더블클릭하면 다시 그림을 따라다님
let sbPin = null; try { sbPin = JSON.parse(localStorage.getItem('okxsbpin') || 'null'); } catch {}
let selBarKey = '';
function setTouchUI(on) { if (touchUI === on) return; touchUI = on; document.body.classList.toggle('touch', on); lastKey = ''; if (candles.length) render(); changed(); }
document.body.classList.toggle('touch', touchUI);
function placeSelBar(V) {
  const d = sel >= 0 ? drawings[sel] : null;
  if (!d || dragD || pending || tool !== 'cursor') { selBar.hidden = true; selBarKey = ''; return; }
  const key = sel + ':' + d.type + ':' + touchUI;
  if (key !== selBarKey) {
    selBarKey = key;
    const b = (k, t, inner) => `<button type="button" data-sb="${k}" title="${t}">${inner || SB_ICON[k] || ''}</button>`;
    const lined = ['trend', 'hline', 'vline', 'pen', 'path'].includes(d.type), hl = d.type === 'hline';
    if (d.type === 'pos') selBar.innerHTML = `<span class="grip" data-sb="grip" title="끌어서 옮기기 (더블클릭: 원래 자리로)">${SB_ICON.grip}</span>`
      + `<label class="sbc" title="진입선 색">${SB_ICON.pen}<i class="cbar"></i><input type="color" data-sb="color" value="${esc(d.color || posCol(d))}"></label>` + b('w', '선 굵기', '') + b('ls', '선 모양', '') + '<span class="sep"></span>'
      + b('set', '포지션 설정') + b('share', '공유 켜기/끄기') + b('lock', '잠금 (지우기·옮기기 막기)') + b('del', '청산 (지우기)') + (touchUI ? b('close', '선택 해제') : '') + '<div class="sbpop" hidden></div>';
    else selBar.innerHTML = `<span class="grip" data-sb="grip" title="끌어서 옮기기 (더블클릭: 원래 자리로)">${SB_ICON.grip}</span>`
      + `<label class="sbc" title="선 색">${SB_ICON.pen}<i class="cbar"></i><input type="color" data-sb="color" value="${esc(d.type === 'fib' ? (d.uc || FS_COL[fibSc(d)]) : (d.color || drawColor))}"></label>`
      + (lined ? b('w', '선 굵기', '') + b('ls', '선 모양', '') : '')
      + `<span class="sep"></span>`
      + (d.type === 'fib' ? b('fs', '피보 구분 (일반·L·M·S)', '') : '')
      + (d.type === 'text' ? b('set', '텍스트 편집') : d.type === 'fib' ? b('set', '피보나치 설정') : hl || d.type === 'trend' ? b('alert', hl ? (d.ray ? '수평 레이 설정 (가격·알람)' : '수평선 설정 (가격·알람)') : '추세선 알람', SB_ICON[hl ? 'set' : 'alert']) : '')
      + (d.type === 'fib' ? b('alert', '알람') : '')
      + b('share', '공유 켜기/끄기') + b('lock', '잠금 (지우기·옮기기 막기)') + b('del', '지우기') + (touchUI ? b('close', '선택 해제') : '')
      + '<div class="sbpop" hidden></div>';
  }
  selBar.hidden = false;
  const shb = selBar.querySelector('[data-sb=share]'); if (shb) shb.setAttribute('aria-pressed', !!d.shared);
  const lkb = selBar.querySelector('[data-sb=lock]'); if (lkb) { lkb.setAttribute('aria-pressed', !!d.lock); lkb.innerHTML = d.lock ? SB_ICON.lock : SB_ICON.unlock; }
  const dlb = selBar.querySelector('[data-sb=del]'); if (dlb) dlb.classList.toggle('dim', !!d.lock);
  const cb = selBar.querySelector('.cbar'); if (cb) cb.style.background = esc(d.color || drawColor);
  const wb = selBar.querySelector('[data-sb=w]'); if (wb) wb.innerHTML = '<svg viewBox="0 0 24 24"><path d="M4 6h16" stroke-width="1"/><path d="M4 12h16" stroke-width="2"/><path d="M4 18.5h16" stroke-width="3.2"/></svg>' + `<span>${d.w || 1}px</span>`;
  const fsb = selBar.querySelector('[data-sb=fs]'); if (fsb) fsb.innerHTML = `<i class="dot" style="background:${FS_COL[fibSc(d)]}"></i><span class="fsl">${fibTag(d)} ▾</span>`;
  const lb = selBar.querySelector('[data-sb=ls]'); if (lb) lb.innerHTML = lineIcon(1.6, d.ls || '');
  if (sbPin) {                                          // 옮겨 둔 자리
    const W = ov.clientWidth, H = ov.clientHeight, w = selBar.offsetWidth, h = selBar.offsetHeight;
    selBar.style.left = Math.max(2, Math.min(W - w - 2, sbPin.x)) + 'px'; selBar.style.top = Math.max(2, Math.min(H - h - 2, sbPin.y)) + 'px'; return;
  }
  // 그림의 위쪽 끝 위에 띄우고, 자리가 없으면 아래쪽에
  const g = V.g, ys = [], xs = [];
  if (d.type === 'hline') { ys.push(V.Y(d.p)); xs.push(d.ray ? (Math.max(g.x, V.X(d.t)) + g.x + g.width) / 2 : g.x + g.width / 2); }
  else if (d.type === 'vline') { ys.push(g.y + 60); xs.push(V.X(d.t)); }
  else if (d.type === 'pen' || d.type === 'path') for (const q of d.pts || []) { xs.push(V.X(q.t)); ys.push(V.Y(q.p)); }
  else if (d.type === 'text') { xs.push(V.X(d.a.t) + 30); ys.push(V.Y(d.a.p) - (d.fsz || 14) - 4); }
  else if (d.type === 'pos') { xs.push(V.X(d.a.t)); ys.push(V.Y(d.a.p) - 10); }
  else { xs.push(V.X(d.a.t), V.X(d.b.t)); ys.push(V.Y(d.a.p), V.Y(d.b.p)); }
  if (d.type === 'fib') { const F = fibOf(d), [A, B] = F.rev ? [d.b, d.a] : [d.a, d.b];
    for (const l of F.levels) if (l.on && isFinite(l.v)) ys.push(V.Y(B.p + (A.p - B.p) * l.v)); }
  const w = selBar.offsetWidth || 200, h = selBar.offsetHeight || 44;
  const top = Math.min(...ys), bot = Math.max(...ys), cx = xs.reduce((m, n) => m + n, 0) / (xs.length || 1);
  let y = top - h - 14; if (y < g.y + 2) y = bot + 14; if (y + h > g.y + g.height) y = g.y + 4;
  const x = Math.max(g.x + 4, Math.min(g.x + g.width - w - 4, cx - w / 2));
  selBar.style.left = x + 'px'; selBar.style.top = y + 'px';
}
selBar.addEventListener('pointerdown', e => {
  e.stopPropagation();
  const gp = e.target.closest('[data-sb=grip]'); if (!gp) return;
  e.preventDefault();
  const x0 = e.clientX - selBar.offsetLeft, y0 = e.clientY - selBar.offsetTop;
  const mv = ev => { sbPin = { x:ev.clientX - x0, y:ev.clientY - y0 }; selBar.style.left = sbPin.x + 'px'; selBar.style.top = sbPin.y + 'px'; };
  const up = () => { window.removeEventListener('pointermove', mv); window.removeEventListener('pointerup', up); try { localStorage.setItem('okxsbpin', JSON.stringify(sbPin)); } catch {} };
  window.addEventListener('pointermove', mv); window.addEventListener('pointerup', up);
});
selBar.addEventListener('dblclick', e => { if (e.target.closest('[data-sb=grip]')) { sbPin = null; try { localStorage.removeItem('okxsbpin'); } catch {} selBarKey = ''; changed(); } });
function sbPop(kind, btn) {                              // 굵기·모양 고르는 작은 목록
  const pop = selBar.querySelector('.sbpop'), d = drawings[sel]; if (!pop || !d) return;
  if (!pop.hidden && pop.dataset.k === kind) { pop.hidden = true; return; }
  pop.dataset.k = kind;
  pop.innerHTML = kind === 'fs'
    ? fsMenu('data-pfs', fibSc(d), fnOf(d))
    : kind === 'w'
    ? SB_W.map(w => `<button type="button" data-pw="${w}" aria-pressed="${(d.w || 1) === w}">${lineIcon(w, '')}<span>${w}px</span></button>`).join('')
    : SB_LS.map(([k, t]) => `<button type="button" data-pls="${k}" aria-pressed="${(d.ls || '') === k}">${lineIcon(1.6, k)}<span>${t}</span></button>`).join('');
  pop.hidden = false; pop.style.left = btn.offsetLeft + 'px';
}
selBar.addEventListener('click', e => {
  const k = e.target.closest('[data-sb]'); if (!k || sel < 0) return;
  const i = sel;
  if (k.dataset.sb === 'set') { const ty = drawings[i].type; if (ty === 'text') openText(i); else if (ty === 'pos') openPos(i); else openFib(i); }
  else if (k.dataset.sb === 'alert') openAlert(i);
  else if (k.dataset.sb === 'del') deleteSel();
  else if (k.dataset.sb === 'share') toggleShare();
  else if (k.dataset.sb === 'lock') { const d = drawings[i]; if (d.lock) delete d.lock; else d.lock = true; saveDrawings(); changed(); toast(d.lock ? '🔒 잠갔어요. 지우기·옮기기·가격 바꾸기가 막혀요.' : '잠금을 풀었어요.', true, 1); }
  else if (k.dataset.sb === 'close') { sel = -1; changed(); }
  else if (k.dataset.sb === 'w' || k.dataset.sb === 'ls' || k.dataset.sb === 'fs') sbPop(k.dataset.sb, k);
});
selBar.addEventListener('click', e => {
  const p = e.target.closest('[data-pw],[data-pls],[data-pfs]'), d = drawings[sel]; if (!p || !d) return;
  if (p.dataset.pfs) { const n = +p.dataset.pfs.slice(1); setFsN(d, p.dataset.pfs[0], n); setLastFs(d.fs, n); fibToolMark(); selBar.querySelector('.sbpop').hidden = true; selBarKey = ''; saveDrawings(); changed(); return; }
  if (p.dataset.pw) { const w = +p.dataset.pw; if (w === 1) delete d.w; else d.w = w; lastStyle.w = d.w; }
  else { if (p.dataset.pls) d.ls = p.dataset.pls; else delete d.ls; lastStyle.ls = d.ls; }
  selBar.querySelector('.sbpop').hidden = true; saveDrawings(); changed();
});
const lastStyle = {};
selBar.addEventListener('input', e => {
  if (e.target.dataset.sb !== 'color') return;
  $('dColor').value = e.target.value; $('dColor').dispatchEvent(new Event('input'));
});
chart.on('rendered', drawRefresh);
 
function setTool(t) {
  if (pending && pending.type === 'path' && t !== 'path' && pending.pts.length > 1) { const d = pending; delete d.cur; drawings.push(d); saveDrawings(); }
  tool = t; pending = null; if (t === 'cursor') guide = null; pathBarShow();
  for (const b of document.querySelectorAll('[data-tool]')) b.setAttribute('aria-pressed', b.dataset.tool === t);
  ov.classList.toggle('on', t !== 'cursor');
  changed();
}
function toolClick(e) {
  const b = e.target.closest('[data-tool]'); if (!b) return;
  const t = b.dataset.tool;
  if (t === 'posC') { fibToolPop(false); setTool('cursor'); posClose(); return; }
  if (t === 'posL' || t === 'posS') { posSide = t === 'posL' ? 'long' : 'short'; try { localStorage.setItem('okxpside', posSide); } catch {} }
  if (t === 'fib') { const open = !fibPop.hidden; fibAPop(false); setTool('fib'); fibToolPop(!open); return; }
  if (t === 'fibA') { const open = !fibAP.hidden; fibToolPop(false); setTool('fibA'); fibAPop(!open); return; }
  fibAPop(false);
  fibToolPop(false); setTool(t);
}
$('tools').addEventListener('click', toolClick);
$('posBtns').addEventListener('click', toolClick);
// 도구 막대의 피보 버튼: 누르면 이번에 그릴 피보 크기(일반·L·M·S, 1~3번)를 고르는 작은 창
const fibPop = document.createElement('div'); fibPop.id = 'fibpop'; fibPop.hidden = true; document.body.appendChild(fibPop);
function fibToolMark() {
  const b = document.querySelector('.tools [data-tool=fibA]'); if (!b) return;
  let m = b.querySelector('.fsmark'); if (!m) { m = document.createElement('b'); m.className = 'fsmark'; b.appendChild(m); }
  const k = lastFs(), n = lastFn();
  m.textContent = k === 'N' ? '' : fsOptName(k, n); m.style.background = FS_COL[k];
}
function fibToolPop(on) {
  if (!on) { fibPop.hidden = true; return; }
  const k0 = lastFs(), n0 = lastFn();
  fibPop.innerHTML = `<div class="fph">피보나치 되돌림</div>${fsMenu('data-tfs', k0, n0)}`;
  const r = document.querySelector('.tools [data-tool=fib]').getBoundingClientRect();
  fibPop.hidden = false;
  const h = fibPop.offsetHeight, w = fibPop.offsetWidth;
  fibPop.style.left = Math.min(r.right + 6, innerWidth - w - 4) + 'px';
  fibPop.style.top = Math.max(4, Math.min(r.top, innerHeight - h - 4)) + 'px';
}
// 피보 영역: 차트를 끌어 고른 구간의 최고가·최저가로 피보를 자동으로 (상승 = 저점 0 → 고점 1, 하락 = 고점 0 → 저점 1)
let fibANm = '';                                   // 다음에 그릴 피보 이름 (그리면 비움)
let fibADir = 'auto'; try { const v = localStorage.getItem('okxfad2'); if (v === 'up' || v === 'down') fibADir = v; } catch {}
// 자동: 구간 안에서 저점이 먼저, 고점이 나중이면 상승 마디 / 고점이 먼저면 하락 마디 (같은 봉이면 양봉 = 상승)
const fibAUp = (hi, lo) => fibADir === 'auto' ? (lo !== hi ? lo < hi : candles[hi].c >= candles[hi].o) : fibADir === 'up';
const fibAP = document.createElement('div'); fibAP.className = 'tpop'; fibAP.hidden = true; document.body.appendChild(fibAP);
function fibAPop(on) {
  if (!on) { fibAP.hidden = true; return; }
  const it = (k, t) => `<button type="button" data-fad="${k}"${fibADir === k ? ' class="on"' : ''}>${fibADir === k ? '✓ ' : ''}${t}</button>`;
  fibAP.innerHTML = `<div class="fph">피보나치 (끌어서 구간 고르기)</div>` + it('auto', '자동 · 저점·고점 순서로 판단') + it('up', '상승 · 저점 0 → 고점 1') + it('down', '하락 · 고점 0 → 저점 1')
    + `<i class="sep"></i><div class="fph">크기</div>${fsMenu('data-tfs', lastFs(), lastFn())}`
    + `<i class="sep"></i><div class="fph">이름 (선택, 알림에 붙음)</div><input type="text" id="fibANm" maxlength="20" value="${escH(fibANm)}" placeholder="예: 4H 하락파동" style="margin:0 8px 6px;width:calc(100% - 16px);box-sizing:border-box">`;
  const r = document.querySelector('.tools [data-tool=fibA]').getBoundingClientRect(); fibAP.hidden = false;
  fibAP.style.left = Math.min(r.right + 6, innerWidth - fibAP.offsetWidth - 4) + 'px';
  fibAP.style.top = Math.max(4, Math.min(r.top, innerHeight - fibAP.offsetHeight - 4)) + 'px';
}
fibAP.addEventListener('pointerdown', e => e.stopPropagation());
fibAP.addEventListener('input', e => { if (e.target.id === 'fibANm') fibANm = e.target.value.slice(0, 20); });
fibAP.addEventListener('keydown', e => { if (e.target.id === 'fibANm' && e.key === 'Enter') { fibAPop(false); setTool('fibA'); } e.stopPropagation(); });
fibAP.addEventListener('click', e => {
  const z = e.target.closest('[data-tfs]'); if (z) { setLastFs(z.dataset.tfs[0], +z.dataset.tfs.slice(1)); fibToolMark(); fibAPop(true); return; }
  const b = e.target.closest('[data-fad]'); if (!b) return; fibADir = b.dataset.fad; try { localStorage.setItem('okxfad2', fibADir); } catch {} fibAPop(false); setTool('fibA'); });
function fibAFinish(bx) {                         // 끈 구간 안 봉들의 최고가·최저가 → 피보
  const n = candles.length; let i0 = Math.round(tToIdx(Math.min(bx.a.t, bx.b.t))), i1 = Math.round(tToIdx(Math.max(bx.a.t, bx.b.t)));
  i0 = Math.max(0, i0); i1 = Math.min(n - 1, i1);
  if (i1 - i0 < 1) { toast('봉이 있는 구간을 좌우로 끌어 주세요', false); return; }
  let hi = i0, lo = i0;
  for (let i = i0; i <= i1; i++) { if (candles[i].h > candles[hi].h) hi = i; if (candles[i].l < candles[lo].l) lo = i; }
  const H = { t:candles[hi].t, p:candles[hi].h }, L = { t:candles[lo].t, p:candles[lo].l };
  const up = fibAUp(hi, lo), d = { type:'fib', a:up ? H : L, b:up ? L : H, color:drawColor, fib:fibTemplate(), fs:lastFs() };   // 0 = b, 1 = a
  if (lastFn() > 0) d.fn = lastFn();
  if (fibANm.trim()) { d.nm = fibANm.trim(); fibANm = ''; }
  drawings.push(d); sel = drawings.length - 1; saveDrawings(); setTool('cursor');
}
fibPop.addEventListener('pointerdown', e => e.stopPropagation());
fibPop.addEventListener('click', e => {
  const p = e.target.closest('[data-tfs]'); if (!p) return;
  const k = p.dataset.tfs[0], n = +p.dataset.tfs.slice(1);
  setLastFs(k, n); fibToolMark(); fibToolPop(false); setTool('fib');
  toast(`피보 ${fsOptName(k, n)}(으)로 그려요. 시작점과 끝점을 찍어 주세요.`, true, 1);
});
document.addEventListener('pointerdown', e => { if (!fibPop.hidden && !e.target.closest('.tools [data-tool=fib]')) fibToolPop(false); });
fibToolMark();

// ---------- 피보 단계 알림: 레벨 · 돌파/복귀 · 메시지 · 종료 (피보 알람 창에서 입력) ----------
// 돌파 = 피보 목표 방향(1 넘어가는 쪽)으로 레벨을 지날 때, 복귀 = 반대쪽으로 지날 때. 종료 단계가 울리면 이 피보의 나머지 단계도 멈춤
// 조건: t 돌파 (목표 방향) · o 복귀 (반대) · u 상승 (위로 지날 때) · d 하락 (아래로) · a 자동 (어느 쪽이든 닿으면)
const RULE_W = { t:'돌파', o:'복귀', u:'상승', d:'하락', a:'자동' };
const ruleW = x => RULE_W[x.w] || '돌파';
const RULES_DEF = [{ v:1, w:'t', m:'추세 진행 확정' }, { v:1.618, w:'t', m:'절반 익절 권유' }, { v:2, w:'t', m:'전량 청산 권유', e:1 }, { v:1, w:'o', m:'청산 권유 (남은 물량 포함)', e:1 }];
const ruleKey = x => 'r' + x.w + (x.e ? 'e' : '') + x.v;            // 서버 알림 id: <피보id>~c<키> (종료 단계면 서버가 나머지를 끔)
const normRules = t => (Array.isArray(t) ? t : []).filter(x => x && String(x.v).trim() !== '' && isFinite(+x.v)).map(x => ({ v:+x.v, w:RULE_W[x.w] ? x.w : 't', m:String(x.m || '').trim().slice(0, 40), e:x.e ? 1 : 0 }));
const rulesTpl = () => { const t = normRules(S.show.frt); return t.length ? t : RULES_DEF.map(x => ({ ...x })); };
const fibRules = A => A && A.rOn ? normRules(A.rules) : [];
function ruleDone(d, k) { const A = d.alert; if (!A) return; A.rdone = A.rdone || {}; A.rdone[k] = true; if (/^r[touda]e/.test(k)) A.rend = k; }
function ruleFired(d) {                          // 울린 단계 (서버가 끄기 전 방금 울린 것 포함)
  const A = d.alert || {}, dn = { ...(A.rdone || {}) };
  if (!d._by) for (const x of fibRules(A)) if (firedOnce.has(d.id + "~c" + ruleKey(x))) dn[ruleKey(x)] = true;
  return dn;
}
function rulesReset(d) {                         // 울린 단계 기록 지우기 → 다시 켜짐 (서버 알림도 다시 켜짐)
  const A = d.alert; if (!A) return;
  for (const k of Object.keys({ ...(A.rdone || {}), ...ruleFired(d) })) firedOnce.delete(d.id + '~c' + k);
  for (const k of [...aCount.keys()]) if (k.startsWith(d.id + '~c')) aCount.delete(k);
  delete A.rdone; delete A.rend; saveDrawings(); changed();
}
function setRules(d, rs, show) {                 // 단계 알림 저장: 표가 바뀌면 울린 기록을 지우고 처음부터 다시
  rs = normRules(rs); const A0 = d.alert || {}, same = !!A0.rOn && JSON.stringify(normRules(A0.rules)) === JSON.stringify(rs);
  if (!d.alert) { if (!rs.length) return; d.id = d.id || newId(); d.alert = { ...ALERT_DEF, on:false, levels:[] }; }
  const A = d.alert; A.rules = rs; if (rs.length) A.rOn = 1; else delete A.rOn;
  if (show === false) A.rshow = 0; else if (show === true) delete A.rshow;
  if (!same) { delete A.rdone; delete A.rend; for (const x of rs) firedOnce.delete(d.id + '~c' + ruleKey(x)); }
}
function ruleTargets(d) {
  const A = d.alert, td = fibDir(d), od = td === 'up' ? 'down' : 'up', dn = A.rdone || {}, T = fibRules(A), seen = new Set(), out = [];
  for (const x of T) {
    const k = ruleKey(x); if (seen.has(k)) continue; seen.add(k);
    const ms = T.filter(y => ruleKey(y) === k).map(y => y.m).filter(Boolean).join(' / ');    // 같은 레벨·조건 줄은 메시지를 합침
    const nx = x.w === 't' ? T.filter(y => y.w === 't' && y.v > x.v).sort((a, b) => a.v - b.v)[0] : null;
    out.push({ id:d.id + '~c' + k, d, A, kind:'fib', line:{ type:'hline', p:fibPrice(d, x.v) }, label:`피보 ${fibName(d)} ${x.v} ${ruleW(x)}`,
      memo:(ms || '알림') + (nx ? ` · 다음 ${nx.v} (${fmtP(fibPrice(d, nx.v))})` : ''), dir:{ t:td, o:od, u:'up', d:'down', a:'any' }[x.w] || td, once:!A.rrep || A.rrep === 'once', repeat:A.rrep || 'once', basis:A.rbasis === 'close' ? 'close' : 'price', tf:A.rbasis === 'close' ? A.rtf || S.tf : null, rk:k, on:true, done:!!A.rend || !!dn[k] });
  }
  return out;
}
// 차트: 단계 레벨마다 점선 + 오른쪽 끝에 "1.618 돌파 · 절반 익절 권유 (가격)". 울린 단계는 흐리게, 다시 살아나면 또렷하게. A.rshow === 0 이면 숨김
function txtW(t) { return [...String(t)].reduce((w, ch) => w + (ch.charCodeAt(0) > 255 ? 11.5 : 6.8), 0) * FZ(); }
function ruleSVG(d, V) {
  const A = d.alert; if (!A || !A.rOn || A.rshow === 0 || d.hide) return '';
  const T = fibRules(A); if (!T.length) return '';
  const g = V.g, R = g.x + g.width, dn = ruleFired(d), F = fibOf(d), end = !!A.rend || T.some(x => x.e && dn[ruleKey(x)]);
  const by = new Map(); for (const x of T) { const k = String(x.v); if (!by.has(k)) by.set(k, []); by.get(k).push(x); }
  const x0 = Math.max(g.x, Math.max(V.X(d.a.t), V.X(d.b.t)));
  let out = '';
  for (const [k, xs] of by) {
    const p = fibPrice(d, +k), y = V.Y(p); if (y < g.y || y > g.y + g.height) continue;
    const lv = F.levels.find(l => Math.abs(l.v - +k) < 1e-9), col = esc(fsUni(d) || !lv ? fibUC(d) : lv.c);
    const done = end || xs.every(x => dn[ruleKey(x)]);
    const ms = xs.filter(x => x.m);
    if (!ms.length) {                                          // 메시지 없는 알림: 레벨선 위에 종 아이콘만
      const bx = Math.max(g.x + 2, Math.min(Math.max(V.X(d.a.t), V.X(d.b.t)), R) - 22);
      out += `<g opacity="${done ? 0.35 : 1}">${bellSVG(bx, y - 18, col)}</g>`; continue;
    }
    const part = ms.map(x => `<tspan${!done && dn[ruleKey(x)] ? ' fill-opacity="0.4"' : ''}>${escH(`${ruleW(x)} · ${x.m}`)}</tspan>`).join('<tspan>  |  </tspan>');
    out += `<g opacity="${done ? 0.35 : 0.95}"><line x1="${Math.min(x0, R - 60)}" y1="${y}" x2="${R}" y2="${y}" stroke="${col}" stroke-width="1" stroke-dasharray="1 3"/>`
      + `<text class="cafst" x="${R - 6}" y="${y - 4}" text-anchor="end" fill="${col}">${escH(k)} ${part}  (${fmtP(p)})</text></g>`;
  }
  return out;
}
// 예전 저장 형식 정리: 익절 알림(tp) → 단계 알림, CAF → 포지션 (L·M·S 피보는 일반 피보로 남음)
function migDrawing(d) {
  if (!d || typeof d !== 'object') return d;
  const A = d.alert;
  if (d.type === 'fib' && A && A.tp) {
    if (A.tp.on && !A.rules) {
      A.rules = [{ v:+A.tp.half || 1.618, w:'t', m:'절반 익절' }, { v:+A.tp.full || 3, w:'t', m:'완전 익절', e:1 }]; A.rOn = 1;
      A.rdone = {}; if (A.tp.hDone) A.rdone[ruleKey(A.rules[0])] = true; if (A.tp.fDone) { A.rdone[ruleKey(A.rules[1])] = true; A.rend = ruleKey(A.rules[1]); }
    }
    delete A.tp;
  }
  if (d.type === 'fib' && A && Array.isArray(A.levels) && A.levels.length) {   // 예전 레벨 알람 → 단계 알림 (피보 설정 한 곳에서)
    if (A.on) {
      const rs = normRules(A.rules), w = { up:'u', down:'d' }[A.dir] || 'a';
      for (const v of A.levels) if (!rs.some(x => Math.abs(x.v - v) < 1e-9)) rs.push({ v:+v, w, m:A.memo || '', e:0 });
      A.rules = rs; if (rs.length) A.rOn = 1;
      if (A.basis === 'close') { A.rbasis = 'close'; A.rtf = A.tf || S.tf; }
    }
    A.levels = []; A.on = false;
  }
  if (d.type === 'caf') {
    const o = { type:'pos', id:d.id, a:d.a, side:d.side === 'long' ? 'long' : 'short' };
    for (const k of ['color', 'w', 'ls', 'ext', 'lock', 'hide', 'shared']) if (d[k] != null) o[k] = d[k];
    return o;
  }
  return d;
}
const migAll = a => (Array.isArray(a) ? a : []).map(migDrawing);

// ---------- 포지션: 진입 자리(롱/숏)를 찍으면 내 피보마다 그 자리가 몇 % 조정인지 표시 ----------
// 보는 방향 기준: 롱 = 저점 0 → 고점 1, 숏 = 고점 0 → 저점 1 (피보를 어느 쪽으로 그었든 같음). 조정 % = (1 − 위치) × 100
const posCol = d => d.side === 'long' ? '#26a69a' : '#ef5350';
const posSideK = d => d.side === 'long' ? '롱' : '숏';
let posSide = 'long'; try { posSide = localStorage.getItem('okxpside') === 'short' ? 'short' : 'long'; } catch {}
function posLv(f, p, side) { const hi = Math.max(f.a.p, f.b.p), lo = Math.min(f.a.p, f.b.p), s = hi - lo; return s ? (side === 'long' ? (p - lo) / s : (hi - p) / s) : null; }
const FS_ORD = { L:0, M:1, S:2, N:3 };
function posRows(d) {                            // 내 피보(숨기지 않은 것)마다 위치 · 조정 %
  const fs = (d._by ? others.filter(x => x._by === d._by) : drawings).filter(f => f.type === 'fib' && !f.hide)
    .sort((a, b) => (FS_ORD[fibSc(a)] - FS_ORD[fibSc(b)]) || ((fnOf(a) || 0) - (fnOf(b) || 0)));
  return fs.slice(0, 8).map(f => {
    const v = posLv(f, d.a.p, d.side);
    const t = v == null ? '-' : v > 1 ? `${v.toFixed(3)} · 목표 구간` : v < 0 ? `${v.toFixed(3)} · 범위 밖` : `${v.toFixed(3)} · ${Math.round((1 - v) * 100)}% 조정`;
    return { f, txt:`${fibTag(f)}  ${t}` };
  });
}
function posSVG(d, i, V, on, preview) {
  const g = V.g, R = g.x + g.width, x = V.X(d.a.t), y = V.Y(d.a.p), c = esc(d.color || posCol(d)), sh = d.side !== 'long';
  let out = '';
  if (d.ext !== 'N') out += `<line x1="${Math.max(g.x, x)}" y1="${y}" x2="${R}" y2="${y}" stroke="${c}" ${LA({ ls:'dot', ...d }, on, 1)} opacity="0.85"/>`;
  out += `<circle cx="${x}" cy="${y}" r="${on ? 7 : 5.5}" fill="${c}" stroke="#0e1116" stroke-width="1.5"/>`;
  const rows = posRows(d), lines = [`${posSideK(d)} ${fmtP(d.a.p)}`, ...rows.map(r => r.txt)];
  const y0 = sh ? y - 9 - (lines.length - 1) * 15 : y + 18;
  lines.forEach((t, k) => { const col = k ? esc(FS_COL[fibSc(rows[k - 1].f)]) : c;
    out += `<text class="cafst" x="${x + 10}" y="${y0 + k * 15}" fill="${col}"${k ? '' : ' style="font-weight:600"'}>${escH(t)}</text>`; });
  if (!preview) out += `<circle class="hitfill" data-i="${i}" cx="${x}" cy="${y}" r="${touchUI ? 18 : 10}"/>`;
  return out;
}
function posPlace(pt) {
  const d = { type:'pos', id:newId(), a:{ t:pt.t, p:roundP(pt.p) }, side:posSide };
  drawings = drawings.filter(x => x.type !== 'pos' || x.lock);    // 포지션은 하나: 새로 찍으면 이전 것을 바꿈 (잠근 것은 남김)
  drawings.push(d); sel = drawings.length - 1; setTool('cursor'); saveDrawings(); changed();
}
function posClose() {                           // 청산: 포지션 표시를 지움 (잠근 것은 남김)
  const n = drawings.length; drawings = drawings.filter(x => x.type !== 'pos' || x.lock);
  if (drawings.length !== n) { sel = -1; saveDrawings(); changed(); }
  else if (drawings.some(x => x.type === 'pos')) toast('🔒 잠긴 포지션이라 지울 수 없어요. 고르고 자물쇠를 눌러 잠금을 푼 뒤 청산해 주세요.', false);
}
function openPos(i) {                            // 포지션 설정: 방향 · 진입가 · 색 · 선
  const d = drawings[i]; if (!d || d.type !== 'pos') return;
  const m = { side:d.side, ep:d.a.p, color:d.color || posCol(d), ext:d.ext || 'R' };
  const seg = (attr, cur, opts) => `<span class="seg">${opts.map(([v, t]) => `<button type="button" ${attr}="${v}" aria-pressed="${String(v) === String(cur)}">${t}</button>`).join('')}</span>`;
  const row = (lab, html, hint) => `<div class="cfr"><span class="cfl">${lab}</span><span class="cfc">${html}${hint ? `<span class="cfh">${hint}</span>` : ''}</span></div>`;
  const body = () => `<div class="cpane" style="min-height:0">` + row('방향', seg('data-ps', m.side, [['long', '롱'], ['short', '숏']]))
    + row('진입가', `<input id="pEp" type="number" step="any" value="${m.ep}" ${d.lock ? 'disabled' : ''}>`)
    + row('색', `<input id="pCol" type="color" value="${esc(m.color)}">`)
    + row('진입선', seg('data-px', m.ext, [['R', '오른쪽으로 연장'], ['N', '표시 안 함']]))
    + `<p class="hint">차트에 내 피보나치마다 이 자리의 위치와 조정 비율이 표시됩니다.<br>롱은 저점 0 → 고점 1, 숏은 고점 0 → 저점 1 기준 · 조정 % = 1에서 되돌아온 비율</p></div>`;
  const read = () => { if ($('pEp')) m.ep = $('pEp').value; if ($('pCol')) m.color = $('pCol').value; };
  dlgOpen('포지션 설정', body(), {
    live: read,
    click: e => { const b = e.target.closest('button'); if (!b) return; read();
      if (b.dataset.ps) { if (m.color === posCol({ side:m.side })) m.color = posCol({ side:b.dataset.ps }); m.side = b.dataset.ps; }
      else if (b.dataset.px) m.ext = b.dataset.px; else return;
      $('dlgBody').innerHTML = body(); },
    ok: () => {
      read();
      if (!d.lock) d.a.p = num(m.ep, d.a.p);
      d.side = m.side; posSide = m.side; try { localStorage.setItem('okxpside', m.side); } catch {}
      if (m.color === posCol(d)) delete d.color; else d.color = m.color;
      if (m.ext === 'N') d.ext = 'N'; else delete d.ext;
      saveDrawings(); changed();
    },
  });
}

// ---------- 개체 목록 (트레이딩뷰 object tree처럼): 눌러서 고르기, 눈으로 숨기기 (나에게만) ----------
function othKey(d) { return d._by + ':' + d.id; }
function othHidden(d) { return (S.show.hb || []).includes(d._by) || (S.show.ho || []).includes(othKey(d)); }
const toggleIn = (k, v) => { const a = new Set(S.show[k] || []); a.has(v) ? a.delete(v) : a.add(v); S.show[k] = [...a]; save(); };
function objName(d) {
  if (d.type === 'fib') return '피보나치 · ' + fibName(d);
  if (d.type === 'hline') return (d.ray ? '수평 레이 ' : '수평선 ') + fmtP(d.p);
  if (d.type === 'pos') return `포지션 · ${posSideK(d)} ${fmtP(d.a.p)}`;
  if (d.type === 'text') { const t = String(d.txt || '').split('\n')[0]; return '텍스트 · ' + ([...t].length > 14 ? [...t].slice(0, 14).join('') + '…' : t); }
  return { trend:'추세선', vline:'수직선', pen:'펜', range:'범위', path:'패스' }[d.type] || d.type;
}
const objT = d => d.type === 'pen' || d.type === 'path' ? (d.pts || [{}])[0].t : d.a ? Math.min(d.a.t, d.b ? d.b.t : d.a.t) : d.t;
function objRow(d, attr, hidden, on) {
  const col = d.type === 'fib' ? FS_COL[fibSc(d)] : (d.color || '#9aa4b2');
  const icons = (d.lock ? '🔒' : '') + (d.alert && d.alert.on ? '🔔' : '') + (d.shared ? '👥' : '');
  return `<div class="orow${on ? ' on' : ''}${hidden ? ' off' : ''}" ${attr}><span class="sw" style="background:${col}"></span><span class="onm">${escH(objName(d))}</span><span class="oic">${icons}</span><button type="button" class="oeye" title="${hidden ? '보이기' : '숨기기'}">${EYE(!hidden)}</button></div>`;
}
function buildTree() {
  const el = $('otree'); if (el.hidden) return;
  let h = `<div class="oth"><b>개체 트리</b><span class="hint">눌러서 선택 · 눈은 나에게만 숨김</span><button type="button" data-oclose title="닫기">✕</button></div>`;
  h += `<div class="ogrp">내 드로잉 (${drawings.length})</div>` + (drawings.length ? drawings.map((d, i) => objRow(d, `data-oi="${i}"`, !!d.hide || !fibVis(d), i === sel)).reverse().join('') : '<div class="oempty">아직 없어요</div>');
  if (user) {
    const by = new Map(); for (const d of others) { if (!by.has(d._by)) by.set(d._by, []); by.get(d._by).push(d); }
    for (const [uid, list] of by) {
      const hb = (S.show.hb || []).includes(uid);
      h += `<div class="ogrp orow${hb ? ' off' : ''}" data-ob="${escH(uid)}">👤 ${escH(nameOf(uid))} (${list.length})<button type="button" class="oeye" title="이 사람 그림 모두 ${hb ? '보이기' : '숨기기'}">${EYE(!hb)}</button></div>`
        + list.map(d => objRow(d, `data-oo="${escH(othKey(d))}"`, hb || (S.show.ho || []).includes(othKey(d)) || S.show.oth === 0, false)).join('');
    }
  }
  el.innerHTML = h;
}
function goToObj(d) {                                     // 화면 밖이면 그 그림이 보이게 옮기기
  const t = objT(d); if (t == null) return;
  const dz = (chart.getOption().dataZoom || [])[0]; if (!dz || dz.startValue == null) return;
  const i = Math.max(0, Math.min(candles.length - 1, tToIdx(t))), s = dz.startValue, e = dz.endValue, span = e - s;
  if (i >= s && i <= e) return;
  const ns = Math.max(0, Math.round(i - span * 0.3));
  chart.dispatchAction({ type:'dataZoom', dataZoomIndex:0, startValue:ns, endValue:ns + span });
}
$('tTree').addEventListener('click', () => { const el = $('otree'); el.hidden = !el.hidden; $('tTree').setAttribute('aria-pressed', !el.hidden); buildTree(); });
$('otree').addEventListener('pointerdown', e => e.stopPropagation());
$('otree').addEventListener('click', e => {
  if (e.target.closest('[data-oclose]')) { $('otree').hidden = true; $('tTree').setAttribute('aria-pressed', false); return; }
  const eye = e.target.closest('.oeye'), r = e.target.closest('[data-oi],[data-oo],[data-ob]'); if (!r) return;
  if (r.dataset.ob) { toggleIn('hb', r.dataset.ob); if (S.show.oth === 0) { S.show.oth = 1; save(); buildLegend(); } changed(); return; }
  if (r.dataset.oo) { if (eye) { toggleIn('ho', r.dataset.oo); if (S.show.oth === 0) { S.show.oth = 1; save(); buildLegend(); } changed(); } return; }
  const i = +r.dataset.oi, d = drawings[i]; if (!d) return;
  if (eye) {
    if (!fibVis(d)) { S.show['f' + fibSc(d)] = 1; save(); buildLegend(); delete d.hide; }
    else if (d.hide) delete d.hide; else { d.hide = true; if (sel === i) sel = -1; }
    saveDrawings(); changed(); return;
  }
  if (d.hide) delete d.hide;
  if (!fibVis(d)) { S.show['f' + fibSc(d)] = 1; save(); buildLegend(); }
  if (tool !== 'cursor') setTool('cursor');
  sel = i; goToObj(d); saveDrawings();
  if (innerWidth <= 600) { $('otree').hidden = true; $('tTree').setAttribute('aria-pressed', false); }   // 폰: 목록이 차트를 가리니 고르면 닫기
  changed();
});
// 그리기 도구 막대 접기 (이 기기에 기억, 폰은 처음엔 접힌 채로)
function setToolsFold(on) { document.body.classList.toggle('toolsFold', on); if (typeof candles !== 'undefined' && candles.length) { chart.setOption({ grid:{ left:gridL() } }); lastKey = ''; chart.resize(); changed(); } $('tFold').title = on ? '그리기 도구 펴기' : '그리기 도구 접기'; try { localStorage.setItem('okxtfold', on ? '1' : '0'); } catch {} }
{ let v = null; try { v = localStorage.getItem('okxtfold'); } catch {} setToolsFold(v == null ? matchMedia('(pointer:coarse)').matches : v === '1'); }
$('tFold').addEventListener('click', () => setToolsFold(!document.body.classList.contains('toolsFold')));
$('dColor').addEventListener('input', e => {
  drawColor = e.target.value;
  if (sel >= 0 && drawings[sel]) { const d = drawings[sel]; d.color = drawColor; if (d.type === 'fib') d.uc = drawColor; saveDrawings(); changed(); }
});
function deleteSel() {
  if (sel < 0) return;
  if (drawings[sel] && drawings[sel].lock) { toast('🔒 잠긴 그림이라 지울 수 없어요. 그림을 고르고 자물쇠를 눌러 잠금을 푼 뒤 지워 주세요.', false); return; }
  const d = drawings[sel];
  drawings.splice(sel, 1); sel = -1; saveDrawings(); changed();
}
$('dDel').addEventListener('click', deleteSel);
// 모두 잠그기 / 잠금 풀기 (하나라도 풀려 있으면 모두 잠금)
function lockAllMark() { const b = $('tLock'); if (!b) return; const all = drawings.length > 0 && drawings.every(d => d.lock); b.setAttribute('aria-pressed', all); b.title = all ? '모든 드로잉 잠금 해제' : '모든 드로잉 잠그기'; }
$('tLock').addEventListener('click', () => {
  if (!drawings.length) return;
  const all = drawings.every(d => d.lock);
  for (const d of drawings) { if (all) delete d.lock; else d.lock = true; }
  saveDrawings(); changed();
});
let clearArm = 0;
$('dClear').addEventListener('click', () => {
  const b = $('dClear');
  if (!clearArm) { b.classList.add('warn'); b.title = '한 번 더 누르면 모두 지워집니다'; clearArm = setTimeout(() => { clearArm = 0; b.classList.remove('warn'); b.title = '이 종목의 그림 모두 지우기'; }, 3000); return; }
  clearTimeout(clearArm); clearArm = 0; b.classList.remove('warn'); b.title = '이 종목의 그림 모두 지우기';
  const kept = drawings.filter(d => d.lock);                    // 잠긴 그림은 남김
  drawings = kept; sel = -1; saveDrawings(); changed();
  if (kept.length) toast(`잠긴 그림 ${kept.length}개는 남겨 두었어요.`, true, 1);
});
 
// 도구를 고른 상태에서 오른쪽 클릭 = 도구 해제 (그리던 것은 취소, 경로는 2점 이상이면 남김)
ov.addEventListener('contextmenu', e => {
  if (tool === 'cursor' && !pickMode) return;
  e.preventDefault(); e.stopPropagation();
  if (pickMode) { endPick(null); return; }
  if (pending && pending.type !== 'path') pending = null;
  fibToolPop(false); fibAPop(false); setTool('cursor');
});
ov.addEventListener('pointerdown', e => {
  if (e.button !== 0) return;
  const V = view(); if (!V) return;
  if (pickMode) {                                                 // 신호 가격을 차트에서 고르는 중
    const [x, y] = evXY(e); e.preventDefault(); e.stopPropagation();
    if (e.pointerType === 'mouse') { endPick(V.pt(x, y).p); return; }
    guide = { x, y }; pickTouch = true; changed(); return;          // 터치: 끌어서 맞추고 떼면 선택
  }
  const [x, y] = evXY(e), touch = e.pointerType === 'touch' || e.pointerType === 'pen';
  setTouchUI(touch);
  const target = e.target.closest && e.target.closest('[data-i]');
  if (tool === 'cursor') {
    if (!target) return;
    const i = +target.dataset.i, d = drawings[i]; if (!d) return;
    const now = Date.now();
    if (lastDown.i === i && now - lastDown.t < 400) { lastDown = {}; if (d.type === 'fib') openFib(i); else if (d.type === 'text') openText(i); else if (d.type === 'pos') openPos(i); else openAlert(i); return; }
    lastDown = { i, t:now };
    sel = i; $('dColor').value = d.color || drawColor;
    if (d.lock) { e.preventDefault(); e.stopPropagation(); changed(); return; }   // 잠긴 그림: 고르기만 (옮기기 막음)
    dragD = { i, h: target.dataset.h, x, y, orig: JSON.parse(JSON.stringify(d)), V, touch };
    if (touch && target.dataset.h) guide = { x, y };
    e.preventDefault(); e.stopPropagation(); changed();
    return;
  }
  const pt = V.pt(x, y);
  if (tool === 'posL' || tool === 'posS') { e.preventDefault(); posPlace(pt); return; }
  if (tool === 'fibT') { e.preventDefault(); try { ov.setPointerCapture(e.pointerId); } catch {} pending = { type:'fibbox', trace:1, a:pt, b:{ ...pt }, x0:x, y0:y }; guide = { x, y }; changed(); return; }   // 끌면 구간, 톡 찍으면 근처
  if (tool === 'fibA') { e.preventDefault(); fibAPop(false); try { ov.setPointerCapture(e.pointerId); } catch {} pending = { type:'fibbox', a:pt, b:{ ...pt } }; guide = { x, y }; changed(); return; }
  if (tool === 'path') {                                        // 패스: 누를 때마다 점 추가, 완료 버튼·더블클릭·Enter로 끝
    e.preventDefault();
    if (!pending || pending.type !== 'path') pending = { type:'path', pts:[], color:drawColor };
    const last = pending.pts[pending.pts.length - 1];
    if (last && e.pointerType === 'mouse' && Math.abs(V.X(last.t) - x) < 5 && Math.abs(V.Y(last.p) - y) < 5) { finishPath(); return; }  // 같은 점 다시 = 끝
    pending.pts.push(pt); delete pending.cur; pathBarShow(); changed(); return;
  }
  if (tool === 'text') { e.preventDefault(); drawings.push({ type:'text', a:pt, txt:'', color:drawColor, fsz:lastTextSz, ...(lastTextBg ? { bg:true } : {}) }); sel = drawings.length - 1; setTool('cursor'); openText(sel, true); return; }
  if (tool === 'pen') { pending = { type:'pen', pts:[pt], color:drawColor, lx:x, ly:y }; ov.setPointerCapture(e.pointerId); changed(); return; }
  if (touch && tool !== 'pen') {                                 // 터치: 누른 채 끌어서 그리기 (떼면 완성)
    e.preventDefault();
    try { ov.setPointerCapture(e.pointerId); } catch {}
    guide = { x, y };
    if (tool === 'hray') { pending = { type:'hline', ray:true, t:snapT(pt.t), p:pt.p, color:drawColor }; tdraw = { x, y, second:true }; changed(); return; }
    if (tool === 'hline') { pending = { type:'hline', p:pt.p, color:drawColor }; tdraw = { x, y, second:true }; changed(); return; }
    if (tool === 'vline') { pending = { type:'vline', t:snapT(pt.t), color:drawColor }; tdraw = { x, y, second:true }; changed(); return; }
    if (!pending) { pending = { type:tool, a:pt, b:{ ...pt }, color:drawColor }; if (tool === 'fib') { pending.fib = fibTemplate(); pending.fs = lastFs(); if (lastFn() > 0) pending.fn = lastFn(); fibToolPop(false); } tdraw = { x, y, second:false }; }
    else { pending.b = pt; tdraw = { x, y, second:true }; }             // 두 번째 점: 톡 누르고 끌어서 맞추기
    changed(); return;
  }
  if (tool === 'hray') { drawings.push({ type:'hline', ray:true, t:snapT(pt.t), p:pt.p, color:drawColor }); sel = drawings.length - 1; saveDrawings(); setTool('cursor'); return; }
  if (tool === 'hline') { drawings.push({ type:'hline', p:pt.p, color:drawColor }); sel = drawings.length - 1; saveDrawings(); setTool('cursor'); return; }
  if (tool === 'vline') { drawings.push({ type:'vline', t:snapT(pt.t), color:drawColor }); sel = drawings.length - 1; saveDrawings(); setTool('cursor'); return; }
  if (!pending) { pending = { type:tool, a:pt, b:{ ...pt }, color:drawColor }; if (tool === 'fib') { pending.fib = fibTemplate(); pending.fs = lastFs(); if (lastFn() > 0) pending.fn = lastFn(); fibToolPop(false); } changed(); return; }
  pending.b = pt; drawings.push(pending); pending = null; sel = drawings.length - 1; saveDrawings(); setTool('cursor');
});
let pickTouch = false;
window.addEventListener('pointermove', e => {
  if (e.pointerType === 'mouse' && tool !== 'cursor' && !dragD && (e.target === ov || ov.contains(e.target))) { const [x, y] = evXY(e); guide = { x, y }; if (!pending) { changed(); return; } }   // 그리기 도구: 마우스 따라 십자선
  if (pickMode) { if (e.pointerType !== 'mouse' && !pickTouch) return; const [x, y] = evXY(e); guide = { x, y }; changed(); return; }
  if (pending && pending.type === 'pen') {                       // 펜: 누른 채로 움직이는 동안 점 추가
    const V = view(); if (!V) return; const [x, y] = evXY(e);
    if (Math.hypot(x - pending.lx, y - pending.ly) < 3) return;
    pending.lx = x; pending.ly = y; pending.pts.push(V.pt(x, y)); changed(); return;
  }
  if (pending) {
    if (tdraw && e.pointerType === 'mouse') return;
    const V = view(); if (!V) return; const [x, y] = evXY(e), pt = V.pt(x, y);
    if (tdraw) guide = { x, y };
    if (pending.type === 'path') { if (e.pointerType === 'mouse' && pending.pts.length) { pending.cur = pt; changed(); } return; }
    if (pending.type === 'hline') { pending.p = pt.p; if (pending.ray) pending.t = snapT(pt.t); } else if (pending.type === 'vline') pending.t = snapT(pt.t); else pending.b = pt;
    changed(); return;
  }
  if (!dragD) return;
  const V = dragD.V, [x, y] = evXY(e), d = drawings[dragD.i], o = dragD.orig;
  if (!d) return;
  const dp = V.pt(x, y).p - V.pt(dragD.x, dragD.y).p, di = (x - dragD.x) / V.step;
  const mv = q => ({ t: idxToT(tToIdx(q.t) + di), p: q.p + dp });
  if (d.type === 'hline') { d.p = o.p + dp; if (d.ray) d.t = snapT(idxToT(tToIdx(o.t) + di)); }
  else if (d.type === 'vline') d.t = snapT(idxToT(tToIdx(o.t) + di));
  else if (d.type === 'pen') d.pts = o.pts.map(mv);
  else if (d.type === 'text' || d.type === 'pos') d.a = mv(o.a);
  else if (d.type === 'path') { if (dragD.h && dragD.h[0] === 'p') { const k = +dragD.h.slice(1); d.pts = o.pts.slice(); d.pts[k] = V.pt(x, y); } else d.pts = o.pts.map(mv); }
  else if (dragD.h === 'a') d.a = V.pt(x, y);
  else if (dragD.h === 'b') d.b = V.pt(x, y);
  else { d.a = mv(o.a); d.b = mv(o.b); }
  if (dragD.h) guide = { x, y };
  changed();
});
window.addEventListener('pointerup', e => {
  if (pickMode && pickTouch) { pickTouch = false; const V = view(); if (V && guide) endPick(V.pt(guide.x, guide.y).p); return; }
  if (pending && pending.type === 'fibbox') { const bx = pending; pending = null; guide = null;
    if (bx.trace) { const V = view(), [x] = evXY(e); if (V && Math.abs(x - bx.x0) < 6) traceNew(V, bx.x0, bx.y0); else traceBox(bx); } else fibAFinish(bx);
    changed(); return; }
  if (pending && pending.type === 'pen') {                       // 펜 한 획 끝 (펜 도구는 그대로 유지)
    const d = pending; pending = null; delete d.lx; delete d.ly;
    if (d.pts.length > 1) { drawings.push(d); saveDrawings(); }
    changed(); return;
  }
  if (pending && tdraw) {                                         // 터치로 그리던 것 마무리
    const moved = Math.hypot(e.clientX - ov.getBoundingClientRect().left - tdraw.x, e.clientY - ov.getBoundingClientRect().top - tdraw.y) > 12;
    if (tdraw.second || moved) {
      guide = null;
      const d = pending; pending = null; tdraw = null;
      drawings.push(d); sel = drawings.length - 1; saveDrawings(); setTool('cursor');
    } else { tdraw = null; changed(); }                    // 끌지 않고 톡: 두 번째 점을 톡 찍으면 완성
    return;
  }
  if (dragD) { dragD = null; guide = null; saveDrawings(); changed(); }
});
window.addEventListener('pointercancel', () => {
  if (tdraw) { pending = null; tdraw = null; }
  if (dragD) { dragD = null; saveDrawings(); }
  guide = null; changed();
});
$('chart').addEventListener('pointerdown', () => { if (sel >= 0 && tool === 'cursor') { sel = -1; changed(); } });
document.addEventListener('keydown', e => {
  if (/INPUT|SELECT|TEXTAREA/.test(document.activeElement && document.activeElement.tagName)) return;
  if ((e.key === 'Delete' || e.key === 'Backspace') && sel >= 0) { e.preventDefault(); deleteSel(); }
  if ((e.key === 'Enter' || e.key === 'Escape') && pending && pending.type === 'path') { e.preventDefault(); finishPath(); return; }
  if (e.key === 'Escape') { if (pickMode) { endPick(null); return; } sel = -1; setTool('cursor'); }
});
 
// ---------- 설정 대화상자 (지표 설정, 피보나치 설정) ----------
const dlg = $('dlg');
let dlgH = {};
// 피보 크기별 색: 라지·미디엄·스몰 피보를 레벨마다 다른 색 대신 한 색으로 (한꺼번에 바꾸기)
function openFsCol() {
  const old = JSON.stringify({ fsc:S.show.fsc, fsu:S.show.fsu });
  const row = k => `<label>${FS_NAME[k]} <input type="color" id="fsc${k}" value="${FS_COL[k]}"></label>`;
  const read = () => { S.show.fsc = { L:$('fscL').value, M:$('fscM').value, S:$('fscS').value }; S.show.fsu = $('fsuOn').checked ? 1 : 0; applyFsCol(); buildLegend(); fibToolMark(); selBarKey = ''; changed(); };
  dlgOpen('피보 크기별 색', `<div class="frow"><label class="ck"><input type="checkbox" id="fsuOn" ${S.show.fsu === 1 ? 'checked' : ''}> 라지·미디엄·스몰 피보는 모든 레벨을 한 색으로</label></div>
    <div class="frow wrap">${['L', 'M', 'S'].map(row).join('')}</div>
    <p class="hint">이미 그린 피보에도 바로 적용돼요. 일반 피보는 지금처럼 레벨마다 다른 색이에요. 이 설정은 나에게만 적용돼요.</p>`, {
    live: read, ok: () => { read(); save(); },
    cancel: () => { const o = JSON.parse(old); S.show.fsc = o.fsc; S.show.fsu = o.fsu; if (o.fsc === undefined) delete S.show.fsc; if (o.fsu === undefined) delete S.show.fsu; applyFsCol(); buildLegend(); fibToolMark(); selBarKey = ''; changed(); },
    reset: () => { $('fscL').value = FS_DEF.L; $('fscM').value = FS_DEF.M; $('fscS').value = FS_DEF.S; $('fsuOn').checked = true; read(); } });
}
// 패스 마무리 + 안내 막대 (폰은 '완료' 버튼으로 끝)
ov.addEventListener('pointerleave', e => { if (e.pointerType === 'mouse' && tool !== 'cursor' && guide) { guide = null; changed(); } });
$('pathBar').addEventListener('pointerdown', e => e.stopPropagation());
$('pathBar').addEventListener('click', e => {
  if (e.target.closest('[data-pdone]')) finishPath();
  else if (e.target.closest('[data-pcan]')) { pending = null; setTool('cursor'); changed(); }
});
ov.addEventListener('dblclick', () => { if (pending && pending.type === 'path') { pending.pts.pop(); finishPath(); } });   // 더블클릭: 두 번째 클릭으로 생긴 점은 빼고 끝
function finishPath() {
  const d = pending; if (!d || d.type !== 'path') return;
  delete d.cur; pending = null;
  if (d.pts.length > 1) { drawings.push(d); sel = drawings.length - 1; saveDrawings(); }
  setTool('cursor');
}
function pathBarShow() {
  const b = $('pathBar'); if (!b) return;
  const on = tool === 'path';
  b.hidden = !on; if (!on) return;
  const n = pending && pending.type === 'path' ? pending.pts.length : 0;
  b.querySelector('span').textContent = n ? `점 ${n}개 · 계속 찍거나 완료를 누르세요` : '패스: 점을 차례로 찍으세요';
  b.querySelector('[data-pdone]').disabled = n < 2;
}
// 글자 넣기·고치기
let lastTextSz = 14;
try { lastTextSz = +localStorage.getItem('okxtsz') || 14; } catch {}
let lastTextBg = true; try { lastTextBg = localStorage.getItem('okxtbg') !== '0'; } catch {}   // 새 글자 기본: 상자 (흰 바탕 검정 글자)
function openText(i, isNew) {
  const d = drawings[i]; if (!d) return;
  const old = { txt:d.txt, fsz:d.fsz, bg:d.bg };
  const SZ = [[12, '작게'], [14, '보통'], [18, '크게'], [24, '아주 크게']];
  const body = () => `<textarea id="tTxt" rows="3" placeholder="예: Large 파동 시작" style="width:100%;font-size:16px">${escH(d.txt || '')}</textarea>
    <div class="fset2" style="margin-top:10px"><div class="frow"><span class="flab">크기</span>${SZ.map(([z, t]) => `<button type="button" class="fchip${(d.fsz || 14) === z ? ' on' : ''}" data-tsz="${z}">${t}</button>`).join('')}</div>
    <div class="frow"><span class="flab">배경</span><button type="button" class="fchip${d.bg ? '' : ' on'}" data-tbg="0">없음</button><button type="button" class="fchip${d.bg ? ' on' : ''}" data-tbg="1">상자</button></div></div>
    <p class="hint">색은 글자를 선택했을 때 뜨는 메뉴에서 바꿔요. 끌어서 옮길 수 있어요.</p>`;
  let done = false;
  dlgOpen(isNew ? '텍스트' : '텍스트 편집', body(), {
    live: () => { d.txt = $('tTxt').value; changed(); },
    click: e => {
      const z = e.target.closest('[data-tsz]'), b = e.target.closest('[data-tbg]'); if (!z && !b) return;
      d.txt = $('tTxt').value;
      if (z) { d.fsz = +z.dataset.tsz; lastTextSz = d.fsz; try { localStorage.setItem('okxtsz', d.fsz); } catch {} }
      if (b) { if (b.dataset.tbg === '1') d.bg = true; else delete d.bg; lastTextBg = !!d.bg; try { localStorage.setItem('okxtbg', d.bg ? '1' : '0'); } catch {} }
      $('dlgBody').innerHTML = body(); changed();
    },
    ok: () => { done = true; d.txt = $('tTxt').value.trim(); if (!d.txt) { const k = drawings.indexOf(d); if (k >= 0) drawings.splice(k, 1); sel = -1; } saveDrawings(); changed(); },
    cancel: () => { if (done) return; if (isNew) { const k = drawings.indexOf(d); if (k >= 0) drawings.splice(k, 1); sel = -1; } else Object.assign(d, old); if (!d.bg) delete d.bg; changed(); },
  });
  setTimeout(() => { const t = $('tTxt'); if (t) { t.focus(); t.setSelectionRange(t.value.length, t.value.length); } }, 50);
}
function dlgOpen(title, html, h) {
  $('dlgTitle').textContent = title; $('dlgBody').innerHTML = html; dlgH = h;
  $('dlgSaveDef').hidden = !h.saveDef; $('dlgReset').hidden = !h.reset;
  const ok = $('dlgOk'); ok.textContent = h.okText || '확인'; ok.classList.remove('sig', 'buy', 'sell'); if (h.okClass) ok.classList.add(...h.okClass);
  if (!dlg.open) dlg.showModal();
  dlgPlace();
}
$('dlgOk').addEventListener('click', () => { dlgH.ok && dlgH.ok(); dlgH = {}; dlg.close(); });
$('dlgCancel').addEventListener('click', () => { const h = dlgH; dlgH = {}; h.cancel && h.cancel(); dlg.close(); });
dlg.addEventListener('close', () => { if (dlg.open) return; dlgH.cancel && dlgH.cancel(); dlgH = {}; });   // 늦게 온 닫힘 신호가 새 창을 건드리지 않게
$('dlgReset').addEventListener('click', () => dlgH.reset && dlgH.reset());
// 설정 창 옮기기: 제목줄을 끌면 움직임 (더블클릭하면 가운데로). 옮긴 자리는 새로고침 전까지 유지
let dlgPos = null;
function dlgPlace() {
  if (!dlgPos) { for (const k of ['margin', 'left', 'top', 'right', 'bottom']) dlg.style[k] = ''; return; }
  const w = dlg.offsetWidth, h = dlg.offsetHeight;
  const x = w >= innerWidth - 12 ? 0 : Math.max(4 - w + 80, Math.min(innerWidth - 80, dlgPos.x)),   // 폰(화면 폭 창)은 위아래로만
    y = Math.max(0, Math.min(innerHeight - 40, dlgPos.y));
  Object.assign(dlg.style, { margin:'0', left:x + 'px', top:y + 'px', right:'auto', bottom:'auto' });
}
{
  const t = $('dlgTitle'); let dr = null;
  t.style.cursor = 'move'; t.style.touchAction = 'none'; t.title = '끌어서 창 옮기기 (더블클릭: 가운데로)';
  t.addEventListener('pointerdown', e => { const r = dlg.getBoundingClientRect(); dr = { dx:e.clientX - r.left, dy:e.clientY - r.top }; t.setPointerCapture(e.pointerId); e.preventDefault(); });
  t.addEventListener('pointermove', e => { if (!dr) return; dlgPos = { x:e.clientX - dr.dx, y:e.clientY - dr.dy }; dlgPlace(); });
  t.addEventListener('pointerup', () => { dr = null; });
  t.addEventListener('pointercancel', () => { dr = null; });
  t.addEventListener('dblclick', () => { dlgPos = null; dlgPlace(); });
}
$('dlgSaveDef').addEventListener('click', () => dlgH.saveDef && dlgH.saveDef());
$('dlgBody').addEventListener('input', () => dlgH.live && dlgH.live());
$('dlgBody').addEventListener('change', () => dlgH.live && dlgH.live());
$('dlgBody').addEventListener('click', e => dlgH.click && dlgH.click(e));
const num = (v, d) => { const x = parseFloat(v); return isFinite(x) ? x : d; };
 
// 지표 설정: 채널 기간·색·굵기, 배경 기준 채널, SMA
const wSel = (id, v) => `<select id="${id}">${[1, 2, 3, 4].map(w => `<option ${w === v ? 'selected' : ''}>${w}</option>`).join('')}</select>`;
function indForm(d, g) {
  if (g === 'sma2') return `<div class="frow"><label>기간 <input type="number" min="1" max="3000" id="iSma2" value="${d.sma2Len}"></label>
    <label>색 <input type="color" id="iSma2C" value="${esc(d.sma2Col)}"></label><label>굵기 ${wSel('iSma2W', d.sma2W)}</label></div>
    <p class="hint">1시간봉 800 = 4시간봉 200과 같은 길이입니다. 기간이 길면 '봉 개수'를 늘려야 앞부분까지 그려집니다.</p>`;
  if (g === 'sma') return `<div class="frow"><label>기간 <input type="number" min="1" max="1000" id="iSma" value="${d.smaLen}"></label>
    <label>색 <input type="color" id="iSmaC" value="${esc(d.smaCol)}"></label><label>굵기 ${wSel('iSmaW', d.smaW)}</label></div>
    <p class="hint">기간이 길면 '봉 개수'를 늘려야 앞부분까지 그려집니다.</p>`;
  if (g === 'bb') return `<div class="frow"><label>기간 <input type="number" min="2" max="1000" id="iBb" value="${d.bbLen}"></label>
    <label>배수 (표준편차) <input type="number" min="0.1" max="10" step="0.1" id="iBbM" value="${d.bbMult}"></label></div>
    <div class="frow"><label>색 <input type="color" id="iBbC" value="${esc(d.bbCol)}"></label><label>굵기 ${wSel('iBbW', d.bbW)}</label>
    <label class="ck"><input type="checkbox" id="iBbF" ${d.bbFill ? 'checked' : ''}> 밴드 안쪽 배경</label></div>`;
  return `<table class="dt"><thead><tr><th>채널</th><th>기간</th><th>상단 색</th><th>하단 색</th><th>굵기</th></tr></thead><tbody>`
    + [0, 1, 2].map(k => `<tr><td>${k + 1}번</td>
      <td><input type="number" min="2" max="1000" step="1" id="iP${k}" value="${d.p[k]}"></td>
      <td><input type="color" id="iU${k}" value="${esc(d.up[k])}"></td>
      <td><input type="color" id="iL${k}" value="${esc(d.lo[k])}"></td>
      <td>${wSel('iW' + k, d.w[k])}</td></tr>`).join('')
    + `</tbody></table>
    <h3>선 보이기</h3><div class="dcShow">${togglesList().filter(t => DC_KEYS.includes(t[0])).map(([k, label, col]) =>
      `<label class="ck"><input type="checkbox" data-sk="${k}" ${S.show[k] ? 'checked' : ''}><span class="sw" style="background:${col}"></span>${label}</label>`).join('')}</div>
    <div class="frow"><label>배경색 기준 채널 <select id="iBg">${[0, 1, 2].map(k => `<option value="${k}" ${k === d.bg ? 'selected' : ''}>${k + 1}번 (${d.p[k]})</option>`).join('')}</select></label></div>
    <p class="hint">기간이 길면 '봉 개수'를 늘려야 앞부분까지 그려집니다. 중심선 = (N봉 최고 + 최저) ÷ 2.</p>
    ${user ? '<div class="frow"><button type="button" class="add" id="iDcAl">🔔 DC 알람 걸기 (신고가·신저가·중심선)</button></div>' : ''}`;
}
// 지표마다 따로 여는 설정 창 (돈치안 / SMA / 볼린저)
function openInd(g = 'dc') {
  const before = structuredClone(S.ind), beforeShow = { ...S.show };
  const read = () => {
    const d = S.ind;
    if (g === 'dc') {
      for (let k = 0; k < 3; k++) {
        d.p[k] = Math.min(1000, Math.max(2, Math.round(num($('iP' + k).value, d.p[k]))));
        d.up[k] = $('iU' + k).value; d.lo[k] = $('iL' + k).value; d.w[k] = +$('iW' + k).value;
      }
      d.bg = +$('iBg').value;
      for (const c of $('dlgBody').querySelectorAll('[data-sk]')) S.show[c.dataset.sk] = c.checked ? 1 : 0;
    } else if (g === 'sma2') {
      d.sma2Len = Math.min(3000, Math.max(1, Math.round(num($('iSma2').value, d.sma2Len))));
      d.sma2Col = $('iSma2C').value; d.sma2W = +$('iSma2W').value;
    } else if (g === 'sma') {
      d.smaLen = Math.min(1000, Math.max(1, Math.round(num($('iSma').value, d.smaLen))));
      d.smaCol = $('iSmaC').value; d.smaW = +$('iSmaW').value;
    } else {
      d.bbLen = Math.min(1000, Math.max(2, Math.round(num($('iBb').value, d.bbLen))));
      d.bbMult = Math.min(10, Math.max(0.1, num($('iBbM').value, d.bbMult)));
      d.bbCol = $('iBbC').value; d.bbW = +$('iBbW').value; d.bbFill = $('iBbF').checked ? 1 : 0;
    }
    if ($('iFz')) { S.ind.fz = { ...(S.ind.fz || {}) }; const z = fzOf($('iFz').value); if (z) S.ind.fz[g] = z; else delete S.ind.fz[g]; }
    buildLegend(); render();
  };
  const KEYS = { dc:['p', 'up', 'lo', 'w', 'bg'], sma:['smaLen', 'smaCol', 'smaW'], sma2:['sma2Len', 'sma2Col', 'sma2W'], bb:['bbLen', 'bbMult', 'bbCol', 'bbW', 'bbFill'] }[g];
  const form = () => indForm(S.ind, g) + `<div class="frow"><label>글자 크기 ${FZ_SEL('iFz', (S.ind.fz || {})[g])}</label><span class="hint">지표 목록의 이 줄 글자</span></div>`;
  dlgOpen(IND_NAME[g], form(), {
    live: read,
    click: e => { if (e.target.id === 'iDcAl') { read(); save(); buildToggles(); before.done = 1; openTg(); setTimeout(() => { const h = [...$('dlgBody').querySelectorAll('h3')].find(x => x.textContent.startsWith('DC 알람')); if (h) h.scrollIntoView({ block:'start' }); }, 50); } },
    ok: () => { read(); save(); buildToggles(); before.done = 1; },
    cancel: () => { if (!before.done) { S.ind = before; S.show = beforeShow; buildLegend(); render(); } },
    reset: () => {                                   // 이 지표만 기본값으로
      for (const k of KEYS) S.ind[k] = structuredClone(IND_DEF[k]);
      if (g === 'dc') for (const k of DC_KEYS) S.show[k] = DEF.show[k];
      S.ind.fz = { ...(S.ind.fz || {}) }; delete S.ind.fz[g];
      $('dlgBody').innerHTML = form(); buildLegend(); render();
    },
  });
}
$('toggles').addEventListener('click', e => { const b = e.target.closest('[data-iset]'); if (b) { e.preventDefault(); openInd(b.dataset.iset); } });
 
// 피보나치 설정: 레벨 추가·삭제·켜기/끄기·색, 가격/레벨 표시, 배경, 좌우 연장, 뒤집기
function fibForm(F, RR, dn) {                      // RR: 레벨마다 단계 알림 {w, m, e} (그린 피보를 고칠 때만), dn: 울린 단계
  const ck = (id, on, label) => `<label class="ck"><input type="checkbox" id="${id}" ${on ? 'checked' : ''}> ${label}</label>`;
  const rc = !!RR, opt = (w0) => `<option value="">없음</option>` + Object.entries(RULE_W).map(([w, t]) => `<option value="${w}"${w0 === w ? ' selected' : ''}>${t}</option>`).join('');
  return `<table class="dt fibt${rc ? ' fibr' : ''}"><thead><tr><th>표시</th><th>레벨</th><th>색</th>${rc ? '<th>알림</th><th>메시지</th><th title="울리면 이 피보의 나머지 단계 알림도 멈춤">종료</th>' : ''}<th></th></tr></thead><tbody>`
    + F.levels.map((l, r) => { const x = rc ? RR[r] || {} : null, fired = rc && x.w && dn && dn[ruleKey({ v:l.v, w:x.w, e:x.e })];
      return `<tr data-r="${r}">
      <td><input type="checkbox" ${l.on ? 'checked' : ''}></td>
      <td><input type="number" step="0.001" value="${l.v}"></td>
      <td><input type="color" value="${esc(l.c)}"></td>
      ${rc ? `<td><select data-rw>${opt(x.w || '')}</select></td><td><input type="text" data-rm maxlength="40" value="${escH(x.m || '')}" placeholder="${fired ? '울림' : '보낼 메시지'}"${fired ? ' class="fired" title="이미 울린 단계"' : ''}></td><td class="cc"><input type="checkbox" data-re${x.e ? ' checked' : ''}></td>` : ''}
      <td><button type="button" class="del" data-del="${r}" title="레벨 지우기">✕</button></td></tr>`; }).join('')
    + `</tbody></table><button type="button" class="add" id="fAdd">+ 레벨 추가</button>
    ${rc ? `<h3 style="margin:12px 0 4px">레벨 선 없이 알림만</h3>
    <table class="dt fibt fibr fibx"><thead><tr><th>레벨</th><th>알림</th><th>메시지</th><th>종료</th><th></th></tr></thead><tbody>`
      + (RR.extra || []).map((x, k) => `<tr data-x="${k}"><td><input type="number" step="any" data-xv value="${escH(String(x.v))}"></td><td><select data-rw>${opt(x.w || 'a').replace('<option value="">없음</option>', '')}</select></td>`
        + `<td><input type="text" data-rm maxlength="40" value="${escH(x.m || '')}" placeholder="보낼 메시지"${dn && dn[ruleKey(x)] ? ' class="fired" title="이미 울린 단계"' : ''}></td><td class="cc"><input type="checkbox" data-re${x.e ? ' checked' : ''}></td><td><button type="button" class="del" data-xdel="${k}" title="지우기">✕</button></td></tr>`).join('')
      + `</tbody></table><button type="button" class="add" id="fXadd">+ 알림만 추가</button>
    <p class="hint" style="margin:4px 0 8px">알림: 기본은 자동 (어느 쪽으로든 닿으면) · 없음 = 이 레벨은 알리지 않음 · 메시지가 없으면 차트에는 레벨선 위 종 아이콘만 · 돌파 = 목표 방향으로 지날 때 · 복귀 = 반대로 · 상승/하락 = 위로/아래로 · 각각 한 번, 텔레그램으로 메시지를 보내요. 종료: 울리면 나머지 단계도 멈춤.</p>
    ${dn && Object.keys(dn).length ? `<div class="frow"><button type="button" class="add" id="fRreset" title="울려서 꺼진 알림을 다시 켜고 처음부터 감시">↺ 울린 알림 다시 켜기 (${Object.keys(dn).length}개)</button></div>` : ''}
    <div class="frow wrap">${ck('fRshow', RR.show, '알림 메시지를 차트에 표시 (울린 단계는 흐리게)')}
      <label>반복 <select id="fRr"><option value="once">한 번 (울리면 꺼짐)</option><option value="twice"${RR.rep === 'twice' ? ' selected' : ''}>두 번</option><option value="every"${RR.rep === 'every' ? ' selected' : ''}>항상 (계속 켜 둠)</option></select></label>
      <label>기준 <select id="fRb"><option value="price">실시간 (닿는 순간)</option><option value="close"${RR.basis === 'close' ? ' selected' : ''}>${escH(RR.basis === 'close' ? RR.tf : S.tf)} 봉 마감</option></select></label>
      ${user ? ck('fRsh', RR.share, '👥 알림 공유 (다른 사람 텔레그램에도)') : ''}</div>
    <p class="hint">텔레그램: ${tgStatusText()}</p>` : ''}
    <div class="frow wrap">${ck('fPrice', F.price, '가격 표시')}${ck('fLabel', F.label, '레벨 표시')}${ck('fFill', F.fill, '배경 채우기')}
    ${ck('fExtL', F.extL, '왼쪽으로 연장')}${ck('fExtR', F.extR, '오른쪽으로 연장')}${ck('fRev', F.rev, '뒤집기 (0과 1 바꾸기)')}</div>
    <div class="frow"><label>라벨 위치 <select id="fLpos"><option value="">왼쪽</option><option value="R" ${F.lpos === 'R' ? 'selected' : ''}>오른쪽</option></select></label><label>글자 크기 ${FZ_SEL('fFz', F.fz)}</label></div>`;
}
function openFib(i) {
  const d = i == null ? null : drawings[i];
  let F = padFib(d ? fibOf(d) : fibTemplate());
  const before = structuredClone(F);
  // 단계 알림: 레벨 줄마다 하나 (같은 레벨의 두 번째 조건 등 줄에 안 맞는 것은 그대로 둠)
  let RR = null;
  if (d) {
    const rs = d.alert && Array.isArray(d.alert.rules) ? normRules(d.alert.rules) : [], used = new Set();
    const fresh = !(d.alert && d.alert.rset);                    // 아직 설정 창에서 알림을 정한 적 없으면 보이는 레벨은 기본 '자동'
    RR = F.levels.map(l => { const k = rs.findIndex((x, j) => !used.has(j) && Math.abs(x.v - l.v) < 1e-9); if (k < 0) return fresh && l.on ? { w:'a', m:'', e:0 } : {}; used.add(k); return { ...rs[k] }; });
    RR.extra = rs.filter((x, j) => !used.has(j));
    RR.show = !(d.alert && d.alert.rshow === 0);
    RR.basis = d.alert && d.alert.rbasis === 'close' ? 'close' : 'price'; RR.tf = (d.alert && d.alert.rtf) || S.tf; RR.share = !!(d.alert && d.alert.share); RR.rep = (d.alert && d.alert.rrep) || 'once';
  }
  const read = () => {
    const trs = [...$('dlgBody').querySelectorAll('tr[data-r]')];
    F.levels = trs.map(tr => {
      const [on, v, c] = tr.querySelectorAll('input');
      return { on:on.checked, v:num(v.value, 0), c:c.value };
    });
    if (RR) { const sh = RR.show, bs = RR.basis, tf0 = RR.tf, sr = RR.share, rp = RR.rep;
      const ex = [...$('dlgBody').querySelectorAll('tr[data-x]')].map(tr => ({ v:tr.querySelector('[data-xv]').value, w:tr.querySelector('[data-rw]').value, m:tr.querySelector('[data-rm]').value, e:tr.querySelector('[data-re]').checked ? 1 : 0 }));
      RR = trs.map(tr => { const w = tr.querySelector('[data-rw]'); if (w && !w.value && tr.querySelector('[data-rm]').value.trim()) w.value = 'a';   // 메시지를 쓰면 조건은 자동으로
      return w && w.value ? { w:w.value, m:tr.querySelector('[data-rm]').value, e:tr.querySelector('[data-re]').checked ? 1 : 0 } : {}; }); RR.show = $('fRshow') ? $('fRshow').checked : sh;
      RR.extra = ex; RR.basis = $('fRb') ? $('fRb').value : bs; RR.tf = RR.basis === 'close' && bs !== 'close' ? S.tf : tf0; RR.share = $('fRsh') ? $('fRsh').checked : sr; RR.rep = $('fRr') ? $('fRr').value : rp; }
    for (const [id, k] of [['fPrice','price'],['fLabel','label'],['fFill','fill'],['fExtL','extL'],['fExtR','extR'],['fRev','rev']]) F[k] = $(id).checked;
    if ($('fLpos').value === 'R') F.lpos = 'R'; else delete F.lpos;
    if ($('fFz')) { const z = fzOf($('fFz').value); if (z) F.fz = z; else delete F.fz; }
    readFs();
    if (d && $('fNm')) { const nm = $('fNm').value.trim().slice(0, 20); if (nm) d.nm = nm; else delete d.nm; }
    if (d && $('fTr')) { d.trace = $('fTr').checked ? 1 : 0; if (d.trace) { const e = traceEnd(d); if (e) d.a = e; } }
    const ucv = $('fUcv'); if (d && ucv && ucv.value !== ucv.defaultValue) { d.uc = ucv.value; ucv.defaultValue = ucv.value; const lb = ucv.closest('label'); lb.classList.add('on'); lb.querySelector('.csw').style.background = ucv.value; for (const x of $('dlgBody').querySelectorAll('[data-cuc]')) x.classList.remove('on'); $('dlgBody').querySelector('.dt.fibt').closest('div').classList.add('unic'); }
    if (d) { d.fib = F; changed(); }
  };
  const redraw = () => { $('dlgBody').innerHTML = fibForm2(F); if (d) { d.fib = F; changed(); } };
  const rulesOut = () => [...F.levels.map((l, r) => RR[r] && RR[r].w ? { v:l.v, ...RR[r] } : null).filter(Boolean), ...RR.extra];
  let done = false;
  // 위쪽: 크기·번호·방향·색을 버튼으로 바로 고르기 (드롭다운 대신)
  const chip = (attr, v, on, html, st = '') => `<button type="button" class="fchip${on ? ' on' : ''}" ${attr}="${v}" ${st}>${html}</button>`;
  const fsRow = () => {
    if (!d) return '';
    const k = fibSc(d), n = fnOf(d), fd = d.fd || '', auto = fibDir(Object.assign({}, d, { fd:'' })) === 'up' ? '상승' : '하락', uc = d.uc;
    return `<div class="fset2">
      <div class="frow"><span class="flab">이름</span><input type="text" id="fNm" maxlength="20" value="${escH(d.nm || '')}" placeholder="예: 4시간 하락 파동 (알림에 이 이름이 붙어요)" style="flex:1;min-width:0"></div>
      ${d.trace != null ? `<div class="frow"><span class="flab">추적</span><label class="ck"><input type="checkbox" id="fTr" ${d.trace ? 'checked' : ''}> 1을 찍은 점 이후의 ${d.tu ? '최고가' : '최저가'}에 맞춰 계속 움직이기</label></div>` : ''}
      <div class="frow"><span class="flab">구분</span>${FS_OPTS.map(([x, m]) => chip('data-cfs', x + m, x === k && m === n, `<i class="csw" style="background:${FS_COL[x]};width:8px;height:8px;border-radius:50%"></i>` + fsOptName(x, m))).join('')}</div>
      <div class="frow"><span class="flab">방향</span>${chip('data-cfd', '', !fd, '자동 (' + auto + ')')}${chip('data-cfd', 'up', fd === 'up', '▲ 상승')}${chip('data-cfd', 'down', fd === 'down', '▼ 하락')}</div>
      <div class="frow"><span class="flab">색</span>${chip('data-cuc', '0', !uc && !fsUni(d), '레벨별')}${k !== 'N' ? chip('data-cuc', 's', !uc && fsUni(d), `<i class="csw" style="background:${FS_COL[k]}"></i>${fsShort(k)} 공통색`) : ''}
        <label class="fchip${uc ? ' on' : ''}"><i class="csw" style="background:${esc(uc || FS_COL[k])}"></i>단색<input type="color" id="fUcv" value="${esc(uc || FS_COL[k])}"></label></div>
      ${k !== 'N' ? `<div class="frow"><button type="button" class="fbulk" data-cbulk="1">모든 ${fsShort(k)} 피보에 적용</button></div>` : ''}
      <input type="hidden" id="fFs" value="${k}"><input type="hidden" id="fFn" value="${n}"><input type="hidden" id="fFd" value="${fd}"></div>`;
  };
  const fsBefore = d ? { fs:d.fs, fn:d.fn, fd:d.fd, uc:d.uc, nm:d.nm } : null;
  const fsShowBefore = JSON.stringify({ fsc:S.show.fsc, fsu:S.show.fsu });
  const readFs = () => { if (!d || !$('fFs')) return; const n = +$('fFn').value; setFsN(d, $('fFs').value, n); const v = $('fFd').value; if (v) d.fd = v; else delete d.fd; setLastFs(d.fs, n); fibToolMark(); };
  const chipClick = e => {
    const c = e.target.closest('[data-cfs],[data-cfn],[data-cfd],[data-cuc],[data-cbulk]'); if (!c || !d) return false;
    read();
    if (c.dataset.cfs) setFsN(d, c.dataset.cfs[0], +c.dataset.cfs.slice(1));
    else if (c.dataset.cfd != null && 'cfd' in c.dataset) { if (c.dataset.cfd) d.fd = c.dataset.cfd; else delete d.fd; }
    else if (c.dataset.cuc === '0') { delete d.uc; if (fibSc(d) !== 'N' && S.show.fsu === 1) { S.show.fsu = 0; } }
    else if (c.dataset.cuc === 's') { delete d.uc; S.show.fsu = 1; }
    else if (c.dataset.cbulk) {                                     // 같은 크기 피보 전부 이 색 (나에게만)
      const k = fibSc(d), col = d.uc || FS_COL[k];
      S.show.fsc = { ...(S.show.fsc || {}), [k]:col }; S.show.fsu = 1; applyFsCol();
      for (const x of drawings) if (x.type === 'fib' && fibSc(x) === k) delete x.uc;
      toast(`${FS_NAME[k]} 피보를 모두 이 색으로 바꿨어요.`, true, 1);
    }
    setLastFs(fibSc(d), fnOf(d)); applyFsCol(); buildLegend(); fibToolMark(); selBarKey = '';
    redraw(); $('dlgTitle').textContent = `피보나치 되돌림 설정 · ${fibTag(d)}`; return true;
  };
  const _fibForm = fibForm; const fibForm2 = F2 => fsRow() + `<div class="${d && fsUni(d) ? 'unic' : ''}">${_fibForm(F2, RR, d ? ruleFired(d) : null)}</div>`;
  dlgOpen(d ? `피보나치 되돌림 설정 · ${fibTag(d)}` : '피보나치 되돌림 기본 설정', fibForm2(F), {
    live: read,
    click: e => {
      if (chipClick(e)) return;
      const del = e.target.closest('[data-del]');
      if (del) { read(); F.levels.splice(+del.dataset.del, 1); if (RR) RR.splice(+del.dataset.del, 1); redraw(); }
      if (e.target.id === 'fRreset') { read(); rulesReset(d); redraw(); return; }
      const xd = e.target.closest('[data-xdel]');
      if (xd) { read(); RR.extra.splice(+xd.dataset.xdel, 1); redraw(); return; }
      if (e.target.id === 'fXadd') { read(); RR.extra.push({ v:0.1, w:'a', m:'', e:0 }); redraw(); return; }
      if (e.target.id === 'fAdd') { read(); const mx = Math.max(0, ...F.levels.map(l => l.v)); F.levels.push({ v:+(mx + 0.5).toFixed(3), on:true, c:'#9598a1' }); if (RR) RR.push({ w:'a', m:'', e:0 }); redraw(); }
    },
    ok: () => { read(); done = true; if (d) { setRules(d, rulesOut(), RR.show);
      if (!d.alert) { d.id = d.id || newId(); d.alert = { ...ALERT_DEF, on:false, levels:[] }; }
      if (d.alert) { d.alert.rset = 1; if (RR.rep !== (d.alert.rrep || 'once')) { if (RR.rep === 'once') delete d.alert.rrep; else d.alert.rrep = RR.rep; rulesReset(d); } if (RR.basis === 'close') { d.alert.rbasis = 'close'; d.alert.rtf = RR.tf; } else { delete d.alert.rbasis; delete d.alert.rtf; } if (user) d.alert.share = !!RR.share; }
      saveDrawings(); save(); changed(); } else setFibDef(F); },
    cancel: () => { if (!done && d) { d.fib = before; Object.assign(d, fsBefore); { const o = JSON.parse(fsShowBefore); S.show.fsc = o.fsc; S.show.fsu = o.fsu; if (o.fsc === undefined) delete S.show.fsc; if (o.fsu === undefined) delete S.show.fsu; applyFsCol(); buildLegend(); } for (const k of ['fn', 'fd', 'uc', 'nm']) if (d[k] == null) delete d[k]; changed(); } },
    reset: () => { F = structuredClone(FIB_BASE); redraw(); },
    saveDef: () => { read(); setFibDef(F); $('dlgSaveDef').textContent = '저장됨 ✓'; setTimeout(() => { $('dlgSaveDef').textContent = '기본값으로 저장'; }, 1500); },
  });
}
$('dSet').addEventListener('click', () => {
  if (sel >= 0 && drawings[sel] && drawings[sel].type === 'fib') openFib(sel); else openFib(null);
});
 
// ---------- 알람 (추세선·수평선 이탈 → 화면 알림 + 텔레그램) ----------
// 로그인함: 서버가 1분마다 검사해 각자 연결한 텔레그램으로 보냄 (페이지를 닫아도 동작)
// 로그인 안 함: 이 페이지가 열려 있는 동안만, 이 브라우저에 넣은 봇으로 보냄
const escH = t => String(t).replace(/[&<>"']/g, c => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[c]));
const TG = () => { try { return JSON.parse(localStorage.getItem('okxtg') || '{}'); } catch { return {}; } };
const tgOn = () => { const t = TG(); return !!(t.token && t.chat); };
const ALERT_DEF = { on:true, dir:'any', basis:'price', repeat:'once', memo:'' };
function fibPrice(d, v) { const F = fibOf(d), [A, B] = F.rev ? [d.b, d.a] : [d.a, d.b]; return B.p + (A.p - B.p) * v; }
// 알람을 볼 대상 목록: 추세선·수평선은 선 하나, 피보나치는 고른 레벨마다 수평선 하나
function alertTargets() {
  const out = [];
  for (const d of drawings) {
    const A = d.alert; if (!A || !d.id) continue;
    if (d.type === 'fib') {
      for (const v of A.levels || []) out.push({ id:d.id + '~' + v, d, A, kind:'fib', line:{ type:'hline', p:fibPrice(d, v) }, label:'피보 ' + fibName(d) + ' ' + v });
      out.push(...ruleTargets(d));                                  // 단계 알림 (메시지)
    }
    else if (d.type === 'trend' || d.type === 'hline') out.push({ id:d.id, d, A, kind:d.type, line:d, label:d.type === 'hline' ? (d.ray ? '수평 레이' : '수평선') : '추세선' });
  }
  return out;
}
let tgLink = null;                 // 로그인 사용자의 텔레그램 연결 {linked, name}
const firedOnce = new Set();       // 로그인 상태에서 이미 화면에 띄운 '한 번만' 알람 (서버가 끄면 반영)
const syncTimers = new Map();
let syncMsg = '';
 
// 이 종목의 알람선 전체를 계정(서버)에 저장 → 서버가 1분마다 검사
function syncAlerts() {
  if (!user || !sbc) return;
  const inst = S.inst, uid0 = user.id, T = v => v == null ? null : Math.round(v);
  const REPS = ['once', 'twice', 'every'];
  const rows = alertTargets().map(({ id, d, A, kind, line, label, dir, once, done, memo, basis, tf, on, repeat:rpt }) => ({
    user_id:uid0, id, inst, kind, label:String(label || '').slice(0, 40),
    a_t:kind === 'trend' ? T(d.a.t) : null, a_p:kind === 'trend' ? d.a.p : null,
    b_t:kind === 'trend' ? T(d.b.t) : null, b_p:kind === 'trend' ? d.b.p : null,
    p:kind === 'trend' ? null : line.p, ext_r:kind === 'trend' && !!d.extR,
    dir:dir || (['up', 'down'].includes(A.dir) ? A.dir : 'any'), basis:(basis || A.basis) === 'close' ? 'close' : 'price',
    tf:tf || A.tf || null, repeat:REPS.includes(rpt || (once ? 'once' : A.repeat)) ? rpt || (once ? 'once' : A.repeat) : 'once',
    memo:String(memo != null ? memo : A.memo || '').slice(0, 80), enabled:!!(on != null ? on : A.on) && !done, shared:!!d.shared || !!A.share }));
  clearTimeout(syncTimers.get(inst));
  syncTimers.set(inst, setTimeout(async () => {
    syncTimers.delete(inst);
    try {
      const { data:old, error:e1 } = await sbc.from('alert_lines').select('id, kind').eq('user_id', uid0).eq('inst', inst);
      if (e1) throw e1;
      const keep = new Set(rows.map(r => r.id));
      const gone = (old || []).filter(o => o.kind !== 'dc' && o.kind !== 'ma' && !keep.has(o.id)).map(o => o.id);   // 돈치안 갱신·이평 크로스 알람은 따로 관리
      if (gone.length) { const { error } = await sbc.from('alert_lines').delete().eq('user_id', uid0).eq('inst', inst).in('id', gone); if (error) throw error; }
      if (rows.length) {
        let { error } = await sbc.from('alert_lines').upsert(rows, { onConflict:'user_id,id' });
        if (error && /shared/i.test(errText(error))) {                     // update-3.sql 전: 공유 표시 없이 저장
          ({ error } = await sbc.from('alert_lines').upsert(rows.map(({ shared, ...r }) => r), { onConflict:'user_id,id' }));
          if (!error && rows.some(r => r.shared)) toast('알람 공유를 쓰려면 Supabase에서 update-3.sql을 실행해 주세요', false);
        }
        if (error && /repeat_check/i.test(errText(error))) {                // update-5.sql 전: '두 번'은 한 번으로
          ({ error } = await sbc.from('alert_lines').upsert(rows.map(r => r.repeat === 'twice' ? { ...r, repeat:'once' } : r), { onConflict:'user_id,id' }));
          if (!error) toast('"두 번" 반복을 쓰려면 Supabase에서 update-5.sql을 실행해 주세요 (지금은 한 번으로 저장)', false);
        }
        if (error && /label|kind_check|column/i.test(errText(error))) {   // 서버에 update-2.sql을 아직 안 돌린 경우: 예전 방식으로 저장
          const old = rows.filter(r => r.kind === 'trend' || r.kind === 'hline').map(({ label, shared, ...r }) => r);
          ({ error } = old.length ? await sbc.from('alert_lines').upsert(old, { onConflict:'user_id,id' }) : { error:null });
          if (!error && old.length < rows.length) toast('피보나치 알람을 쓰려면 Supabase에서 update-2.sql을 실행해 주세요', false);
        }
        if (error) throw error;
      }
      syncMsg = '알람이 서버에 저장됨 ' + nowText();
    } catch (e) { syncMsg = '서버 저장 실패: ' + errText(e); toast('서버 알람 저장 실패: ' + errText(e), false); }
  }, 1000));
}
// 서버가 이미 울리고 끈 '한 번만' 알람을 페이지에도 반영
async function pullServerState() {
  if (!user || !sbc) return;
  const inst = S.inst;
  const { data, error } = await sbc.from('alert_lines').select('id, enabled').eq('user_id', user.id).eq('inst', inst);
  if (error || inst !== S.inst || !data) return;
  let ch = false;
  const on = new Map();                               // 그림마다: 서버에서 하나라도 켜져 있으면 켜짐
  for (const l of data) {
    const [id, k] = String(l.id).split('~');
    if (k && k[0] === 'c') {                          // 피보 단계 알림: 서버가 울리고 껐으면 지난 단계로 기록 (흐리게)
      const d = drawings.find(x => x.id === id && x.type === 'fib'), A = d && d.alert, s = k.slice(1);
      if (A && A.rOn && !l.enabled && !(A.rdone || {})[s] && !A.rend) { ruleDone(d, s); ch = true; }
      continue;
    }
    on.set(id, (on.get(id) || false) || l.enabled);
  }
  for (const [id, en] of on) {
    const d = drawings.find(x => x.id === id);
    if (d && d.alert && d.alert.on !== en) { d.alert.on = en; ch = true; }
  }
  if (ch) { writeLocal(); cloudSaveDrawings(); initAlerts(); changed(); }
}
setInterval(() => { if (user && !document.hidden) pullServerState(); }, 60000);
 
const aState = new Map();          // 선마다 직전에 가격이 선의 위(1)/아래(-1) 어느 쪽이었는지
const aCount = new Map();         // 이 페이지에서 울린 횟수 (두 번 알람)
const aLast = new Map();           // '매번' 알람의 마지막 발송 시각 (1분 간격)
let alertLog = []; try { alertLog = JSON.parse(localStorage.getItem('okxalertlog') || '[]'); } catch {}
 
function lineAt(d, t) {            // 시각 t에서 선의 가격 (없으면 null)
  if (d.type === 'hline') return d.p;
  if (d.type !== 'trend') return null;
  const ia = tToIdx(d.a.t), ib = tToIdx(d.b.t), it = tToIdx(t);
  if (ia === ib) return null;
  const lo = Math.min(ia, ib), hi = Math.max(ia, ib);
  if (it < lo) return null;
  if (it > hi && !d.extR) return null;            // 연장하지 않은 추세선은 끝점 이후 감시 안 함
  return d.a.p + (d.b.p - d.a.p) * (it - ia) / (ib - ia);
}
const sideOf = (p, l) => p > l ? 1 : p < l ? -1 : 0;
const newId = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
function initAlerts() {
  aState.clear();
  const n = candles.length; if (!n) return;
  for (const d of drawings) if (d.alert) d.id = d.id || newId();
  for (const x of alertTargets()) {
    if (!(x.on != null ? x.on : x.A.on)) continue;
    const k = (x.basis || x.A.basis) === 'close' ? candles[n - 2] : candles[n - 1];   // 마지막 마감 봉 / 현재가
    if (!k) continue;
    const l = lineAt(x.line, k.t); if (l == null) continue;
    const s = sideOf(k.c, l); if (s) aState.set(x.id, s);
  }
}
function checkAlerts(k) {
  for (const x of alertTargets()) {
    const A = x.A; if (!(x.on != null ? x.on : A.on) || x.done) continue;
    if (user && firedOnce.has(x.id)) continue;
    if ((x.basis || A.basis) === 'close' && (!k.x || (x.tf || A.tf) !== S.tf)) continue;
    const l = lineAt(x.line, k.t); if (l == null) continue;
    const s = sideOf(k.c, l); if (!s) continue;
    const prev = aState.get(x.id); aState.set(x.id, s);
    if (prev === undefined || prev === s || x.wait) continue;
    const up = s > prev;
    const dir = x.dir || A.dir;
    if ((dir === 'up' && !up) || (dir === 'down' && up)) continue;
    const rep = x.rk ? x.repeat || 'once' : A.repeat || 'once';    // 반복: once 한 번 / twice 두 번 / every 매번
    if (rep !== 'once' && Date.now() - (aLast.get(x.id) || 0) < 60000) continue;
    aLast.set(x.id, Date.now());
    const n = (aCount.get(x.id) || 0) + 1; aCount.set(x.id, n);
    const last = rep === 'once' || (rep === 'twice' && n >= 2);  // 이번에 울리고 꺼지는지
    if (x.rk) {                                              // 단계 알림 (로그인 상태면 서버가 텔레그램 보내고 끔)
      fireAlert(x, up, k.c, l, k);
      if (last) { if (user) { firedOnce.add(x.id); setTimeout(pullServerState, 90000); } else { ruleDone(x.d, x.rk); writeLocal(); } }
      changed(); continue;
    }
    fireAlert(x, up, k.c, l, k);
    if (last) {
      if (user) { firedOnce.add(x.id); setTimeout(pullServerState, 90000); }   // 끄는 건 서버가 (텔레그램 발송 뒤)
      else if (x.kind === 'fib') {                                  // 울린 레벨만 빼고, 다 울리면 끔
        A.levels = (A.levels || []).filter(v => x.d.id + '~' + v !== x.id); if (!A.levels.length) A.on = false; writeLocal(); changed();
      } else { A.on = false; writeLocal(); changed(); }
    }
  }
}
const pad2 = x => String(x).padStart(2, '0');
function nowText() { const d = new Date(); return `${d.getFullYear()}-${pad2(d.getMonth()+1)}-${pad2(d.getDate())} ${pad2(d.getHours())}:${pad2(d.getMinutes())}:${pad2(d.getSeconds())}`; }
async function fireAlert(x, up, price, line, k) {
  const d = x.d, what = x.label;
  const title = `${S.inst} ${S.tf} ${what} ${up ? '위로 돌파' : '아래로 이탈'}`;
  const memo = x.memo != null ? x.memo : d.alert.memo;
  const text = `${S.inst} ${S.tf} ${what}${(x.basis || d.alert.basis) === 'close' ? ' (봉 마감 기준)' : ''}\n${up ? '위로 돌파 🟢⬆' : '아래로 이탈 🔴⬇'}\n가격 ${fmtP(price)} / 선 ${fmtP(line)}`
    + (memo ? `\n메모: ${memo}` : '') + `\n시각 ${nowText()}`;
  toast(x.rk ? `${what} · ${memo}` : title + ` · ${fmtP(price)}`, up);
  beep();
  let res;
  if (user) res = tgLink && tgLink.linked ? '서버가 텔레그램 발송 (1분 안에)' : '텔레그램 미연결';
  else res = tgOn() ? await tgSend(text) : '텔레그램 연결 안 됨';
  alertLog.unshift({ t:nowText(), title, price:fmtP(price), res });
  alertLog = alertLog.slice(0, 30);
  try { localStorage.setItem('okxalertlog', JSON.stringify(alertLog)); } catch {}
}
async function tgSend(text, cfg) {
  const t = cfg || TG(); if (!t.token || !t.chat) return '텔레그램 연결 안 됨';
  const url = `https://api.telegram.org/bot${encodeURIComponent(t.token).replace(/%3A/gi, ':')}/sendMessage`;
  const body = new URLSearchParams({ chat_id:t.chat, text });
  try {
    const r = await fetch(url, { method:'POST', body }); const j = await r.json();
    return j.ok ? '텔레그램 보냄' : '텔레그램 오류: ' + (j.description || r.status);
  } catch {
    try { await fetch(url, { method:'POST', body, mode:'no-cors' }); return '텔레그램 보냄 (확인 불가)'; }
    catch { return '텔레그램 연결 실패 (인터넷 확인)'; }
  }
}
function toast(msg, up, info) {
  if (info) return;                                   // 작업 중 안내·확인 말풍선은 띄우지 않음 (알람·오류만)
  const el = document.createElement('div'); el.className = 'toast ' + (up ? 'up' : 'down'); el.textContent = msg;
  $('toasts').appendChild(el); setTimeout(() => el.remove(), 15000);
  el.addEventListener('click', () => el.remove());
}
let actx = null;
function beep() {
  try {
    actx = actx || new AudioContext();
    const o = actx.createOscillator(), g = actx.createGain();
    o.frequency.value = 880; g.gain.value = 0.15; o.connect(g); g.connect(actx.destination);
    o.start(); o.stop(actx.currentTime + 0.35);
  } catch {}
}
 
// 선 하나의 알람 설정
function tgStatusText() {
  if (user) return tgLink && tgLink.linked ? `서버가 내 텔레그램(${escH(tgLink.name || '연결됨')})으로 보냄` : '연결 안 됨 (설정 ▾ → "알람·텔레그램"에서 연결)';
  return tgOn() ? '이 브라우저에서 보냄' : '연결 안 됨 (설정 ▾ → "알람·텔레그램"에서 연결)';
}
// 피보 알람 레벨 빠른 고르기: 조정(0~1) / 목표(1~5) / 해제
$('dlgBody').addEventListener('click', e => {
  const b = e.target.closest('[data-frg]'); if (!b) return;
  const [lo, hi] = b.dataset.frg ? b.dataset.frg.split(',').map(Number) : [1, 0];
  for (const c of $('dlgBody').querySelectorAll('[data-flv]')) { const v = +c.dataset.flv; c.checked = v >= lo - 1e-9 && v <= hi + 1e-9; }
  for (const x of $('dlgBody').querySelectorAll('[data-frg]')) x.setAttribute('aria-pressed', x === b && !!b.dataset.frg);
});
// 단계 알림 표: 레벨 · 조건 · 메시지 · 종료 · ✕ (rs = 지금 화면의 줄들)
function rulesTable(rs) {
  return `<table class="caftbl" id="cTg"><colgroup><col class="c1"><col class="c2"><col><col class="c4"><col class="c5"></colgroup><tr><th>레벨</th><th>조건</th><th>메시지</th><th title="이 알림이 울리면 이 피보의 나머지 단계 알림도 멈춤">종료</th><th></th></tr>`
    + rs.map((x, k) => `<tr><td><input type="number" step="any" data-tgv="${k}" value="${escH(String(x.v))}"></td>`
      + `<td><select data-tgw="${k}">${Object.entries(RULE_W).map(([w, t]) => `<option value="${w}"${(RULE_W[x.w] ? x.w : 't') === w ? ' selected' : ''}>${t}</option>`).join('')}</select></td>`
      + `<td><input type="text" maxlength="40" data-tgm="${k}" value="${escH(x.m || '')}" placeholder="보낼 메시지"></td>`
      + `<td class="cc"><input type="checkbox" data-tge="${k}"${x.e ? ' checked' : ''}></td><td><button type="button" class="fdel" data-tgdel="${k}" title="지우기">✕</button></td></tr>`).join('')
    + `</table><button type="button" class="cadd" data-tgadd>+ 알림 추가</button>`;
}
function rulesRead() {
  const b = $('dlgBody'), rs = [];
  for (const e of b.querySelectorAll('[data-tgv]')) { const k = +e.dataset.tgv; rs[k] = { v:e.value, w:'t', m:'', e:0 }; }
  for (const e of b.querySelectorAll('[data-tgw]')) if (rs[+e.dataset.tgw]) rs[+e.dataset.tgw].w = e.value;
  for (const e of b.querySelectorAll('[data-tgm]')) if (rs[+e.dataset.tgm]) rs[+e.dataset.tgm].m = e.value;
  for (const e of b.querySelectorAll('[data-tge]')) if (rs[+e.dataset.tge]) rs[+e.dataset.tge].e = e.checked ? 1 : 0;
  return rs.filter(Boolean);
}
function rulesBlock(d, A) {
  const rs = Array.isArray(A.rules) && A.rules.length ? A.rules : rulesTpl(), dn = ruleFired(d);
  const fired = fibRules(A).filter(x => dn[ruleKey(x)]).map(x => `${x.v} ${ruleW(x)}`);
  return `<div class="cpane" style="min-height:0"><div class="frow"><label class="ck"><input type="checkbox" id="rOn" ${A.rOn ? 'checked' : ''}> 단계 알림 사용</label>
      <label class="ck"><input type="checkbox" id="rShow" ${A.rshow === 0 ? '' : 'checked'}> 차트에 표시</label></div>
    <div id="rTbl">${rulesTable(rs)}</div>
    <p class="hint">돌파: 목표 방향(${fibDir(d) === 'up' ? '위' : '아래'})으로 레벨을 지날 때 · 복귀: 반대로 지날 때 · 상승/하락: 위로/아래로 지날 때 · 자동: 어느 쪽이든 닿으면 · 각각 한 번 · 종료: 울리면 이 피보의 나머지 단계 알림도 멈춤<br>
    울린 단계는 차트에서 흐리게 보입니다${fired.length ? ` (지금 울린 단계: ${escH(fired.join(', '))})` : ''}. 표를 바꾸고 확인하면 처음부터 다시 감시해요.</p></div>`;
}
function alertForm(d, A) {
  const sel = (id, opts, v) => `<select id="${id}">${opts.map(([k, l]) => `<option value="${k}" ${k === v ? 'selected' : ''}>${l}</option>`).join('')}</select>`;
  const now = d.type === 'fib' ? null : candles.length ? lineAt(d, candles[candles.length - 1].t) : null;
  const fibRows = d.type !== 'fib' ? '' : `<div class="frow wrap"><span>알람 받을 레벨</span><span class="frg"><button type="button" data-frg="0,1">조정 0~1</button><button type="button" data-frg="1,5">목표 1~5</button><button type="button" data-frg="">해제</button></span></div><div class="frow wrap">${fibOf(d).levels.filter(l => l.on && isFinite(l.v)).sort((m, n) => m.v - n.v)
    .map(l => `<label class="ck"><input type="checkbox" data-flv="${l.v}" ${(A.levels || [0.618]).includes(l.v) ? 'checked' : ''}> ${l.v} <small>(${fmtP(fibPrice(d, l.v))})</small></label>`).join('')}</div>`;
  const T = A.tp || {}, dp = d.type === 'fib' ? fibDepth(d) : null;
  const tpRows = d.type !== 'fib' ? '' : `${dp ? `<p class="hint" style="margin-top:8px">지금 위치: <b>${dp.now.toFixed(3)}</b>${dp.max != null ? ` · 끝점 이후 최고 <b>${dp.max.toFixed(3)}</b>` : ''} (0 = 끝점, 1 = 시작점, 1 넘으면 ${fibDir(d) === 'up' ? '상승' : '하락'} 목표 쪽)</p>` : ''}
    <p class="hint">단계 알림 메시지(레벨마다 돌파·복귀 등)는 피보나치 설정(⚙)의 레벨 표에서 정해요.${A.rOn ? ` 지금 ${fibRules(A).length}개 사용 중.` : ''}</p><h3>레벨 알람</h3>`;
  return `${tpRows}<div class="frow"><label class="ck"><input type="checkbox" id="aOn" ${A.on ? 'checked' : ''}> ${d.type === 'fib' ? '레벨 알람 켜기' : '알람 켜기'}</label></div>${fibRows}
    <div class="frow"><label>조건 ${sel('aDir', [['any','어느 쪽이든 선을 벗어나면'],['up','위로 뚫고 올라가면'],['down','아래로 뚫고 내려가면']], A.dir)}</label></div>
    <div class="frow"><label>기준 ${sel('aBasis', [['price','실시간 가격 (바로 알림)'],['close', S.tf + ' 봉 마감 가격 (가짜 돌파 줄이기)']], A.basis === 'close' ? 'close' : 'price')}</label></div>
    <div class="frow"><label>반복 ${sel('aRep', [['once','한 번 (울리면 꺼짐)'],['twice','두 번 (두 번 울리면 꺼짐)'],['every','항상 (계속 켜 둠 · 1분 간격)']], A.repeat)}</label></div>
    ${d.type === 'trend' ? `<div class="frow"><label class="ck"><input type="checkbox" id="aExt" ${d.extR || !d.alert ? 'checked' : ''}> 추세선을 오른쪽으로 연장 (끝점 이후에도 감시)</label></div>` : ''}
    <div class="frow"><label>메모 <input type="text" id="aMemo" maxlength="80" value="${escH(A.memo || '')}" placeholder="예: 48채널 하단 지지선"></label></div>
    ${user ? `<div class="frow"><label class="ck"><input type="checkbox" id="aShare" ${A.share || d.shared ? 'checked' : ''} ${d.shared ? 'disabled' : ''}> 👥 이 알람 공유 (울리면 다른 사람 텔레그램에도 보내기)</label></div>
    ${d.shared ? '<p class="hint">이 그림을 공유 중이라 알람도 자동으로 공유돼요.</p>' : ''}` : ''}
    <p class="hint">지금 선 위치: ${now == null ? '(선 범위 밖)' : fmtP(now)} · 텔레그램: ${tgStatusText()}<br>
    ${user ? '로그인되어 있어 페이지를 닫아도 서버가 1분마다 검사합니다.'
      : '로그인하지 않아 이 페이지가 열려 있는 동안만 감시합니다.' + (sbc ? ' 위쪽 "로그인"을 하면 페이지를 닫아도 서버가 검사해요.' : '')}</p>`;
}
function openAlert(i) {
  const d = drawings[i]; if (d && d.type === 'fib') { openFib(i); return; }    // 피보 알림은 피보 설정 창에서 (한 곳)
  if (!d || !['trend', 'hline'].includes(d.type)) return;
  const A = Object.assign({}, ALERT_DEF, d.alert || {});
  const hl = d.type === 'hline', p0 = d.p;
  if (d.type === 'fib' && !d.alert) A.on = false;   // 피보: 처음 열면 레벨 알람은 꺼 둔 채로 (단계 알림만 쓸 수 있게)
  if (hl && !d.alert) A.on = false;            // 수평선: 가격만 고치려고 연 경우 알람이 저절로 켜지지 않게
  const priceRow = !hl ? '' : `<div class="sgRow"><div class="sgTop"><b>가격</b>
      <input type="number" inputmode="decimal" step="any" id="hP" value="${fmtP(d.p)}" ${d.lock ? 'disabled' : ''}></div>
    ${d.lock ? '<p class="hint" style="margin-top:6px">🔒 잠긴 선이라 가격을 바꿀 수 없어요. 선을 고르고 자물쇠를 눌러 잠금을 풀면 바꿀 수 있어요.</p>' : `<div class="sgBtns"><button type="button" data-hs="-1" title="한 칸 내리기">▼</button><button type="button" data-hs="1" title="한 칸 올리기">▲</button>
      <button type="button" data-hcur="1">현재가</button></div>`}</div><h3>알람</h3>`;
  const setP = (v, typed) => { if (v > 0 && !d.lock) { d.p = typed ? +v.toFixed(8) : roundP(v); changed(); } };
  dlgOpen(hl ? (d.ray ? '수평 레이 설정' : '수평선 설정') : { trend:'추세선', fib:'피보나치 ' + (d.type === 'fib' ? fibName(d) : '') }[d.type] + ' 알람', priceRow + alertForm(d, A), {
    live: () => { if (hl && document.activeElement === $('hP')) setP(parseFloat($('hP').value), true); },
    click: e => {
      const b = e.target.closest('button'); if (!b) return;
      if (b.dataset.tgadd != null || b.dataset.tgdel != null) {      // 단계 알림 줄 더하기 / 지우기
        const rs = rulesRead(); if (b.dataset.tgadd != null) rs.push({ v:1, w:'o', m:'', e:0 }); else rs.splice(+b.dataset.tgdel, 1);
        $('rTbl').innerHTML = rulesTable(rs); return;
      }
      if (!hl) return;
      if (b.dataset.hs) { setP(d.p + priceStep(d.p) * +b.dataset.hs); $('hP').value = fmtP(d.p); }
      if (b.dataset.hcur && candles.length) { setP(candles[candles.length - 1].c); $('hP').value = fmtP(d.p); }
    },
    cancel: () => { if (hl && d.p !== p0) { d.p = p0; changed(); } },
    ok: () => {
      if (hl && !d.lock) { const v = parseFloat($('hP').value); if (v > 0) d.p = +v.toFixed(8); }
      if (hl && !d.alert && !$('aOn').checked) { saveDrawings(); changed(); return; }   // 가격만 바꿈
      d.id = d.id || newId();
      d.alert = { on:$('aOn').checked, dir:$('aDir').value, basis:$('aBasis').value, repeat:$('aRep').value,
        memo:$('aMemo').value.slice(0, 80), tf:S.tf, share:!!($('aShare') && $('aShare').checked) };
      if (d.type === 'fib') {
        d.alert.levels = [...$('dlgBody').querySelectorAll('[data-flv]')].filter(c => c.checked).map(c => +c.dataset.flv);
        if (!d.alert.levels.length) d.alert.on = false;
        for (const v of d.alert.levels) firedOnce.delete(d.id + '~' + v);
        for (const k of ['rules', 'rOn', 'rshow', 'rdone', 'rend']) if (A[k] != null) d.alert[k] = A[k];   // 단계 알림은 피보 설정에서 (그대로 둠)
      }
      if (d.type === 'trend') d.extR = $('aExt').checked;
      firedOnce.delete(d.id); aCount.delete(d.id);
      saveDrawings(); changed();
    },
  });
}
 
// ---------- 로그인 / 로그아웃 ----------
async function login() {
  if (!sbc) return;
  const { error } = await sbc.auth.signInWithOAuth({ provider:'google', options:{ redirectTo:location.origin + location.pathname } });
  if (error) toast('로그인 실패: ' + errText(error), false);
}
function updateWho() {
  const b = $('btnLogin'); if (!b) return;
  b.hidden = !sbc;
  if (!user) { b.textContent = '로그인'; b.title = '구글 계정으로 로그인 (그림·설정·알람을 계정에 저장)'; return; }
  const name = (user.user_metadata && (user.user_metadata.name || user.user_metadata.full_name)) || user.email || '내 계정';
  b.textContent = name.length > 14 ? name.slice(0, 13) + '…' : name; b.title = (user.email || '') + ' 로그인됨';
}
function applyUiFromS() {
  $('inst').value = S.inst; $('bars').value = String(S.bars);
  buildTfBar();
}
async function cloudLoadSettings() {
  const { data, error } = await sbc.from('user_settings').select('data').eq('user_id', user.id).maybeSingle();
  if (error) { toast('설정 불러오기 실패: ' + errText(error), false); return; }
  const v = data && data.data;
  if (v && Object.keys(v).length) {
    if (v.inst) S.inst = v.inst;
    if (v.tf && TFS.some(x => x[0] === v.tf)) S.tf = v.tf;
    if (typeof v.itf === 'string') S.itf = TFS.some(x => x[0] === v.itf) ? v.itf : '';
    if (Array.isArray(v.tfList) && v.tfList.length) S.tfList = v.tfList.filter(k => TFS.some(x => x[0] === k));
    if (v.tfV !== 2) tf10(S);
    if (v.bars) { S.bars = barsMig(v.bars, v); S.barsV = 2; }
    if (v.rulerAhead) S.rulerAhead = +v.rulerAhead;
    if (v.scale) S.scale = v.scale;
    if (v.show) { S.show = Object.assign({}, DEF.show, v.show); if (S.show.tlV !== 1) { S.show.tl = 0; S.show.tlV = 1; } }
    if (v.ind) S.ind = bbMig(Object.assign(structuredClone(IND_DEF), v.ind), v.ind);
    if (dcMig(S)) setTimeout(cloudSaveSettings, 0);
    if (v.fibdef && Array.isArray(v.fibdef.levels)) try { localStorage.setItem('okxfibdef', JSON.stringify(v.fibdef)); } catch {}
    try { localStorage.setItem('okxdc', JSON.stringify(S)); } catch {}
  } else cloudSaveSettings();                 // 처음 로그인: 지금 설정을 계정에 올림
}
async function refreshTgLink() {
  if (!user) { tgLink = null; return; }
  const { data } = await sbc.from('tg_links').select('chat_id, tg_name').eq('user_id', user.id).maybeSingle();
  tgLink = { linked:!!(data && data.chat_id), name:(data && data.tg_name) || '' };
}
// ---------- 서로 공유하기: 롱·숏·청산 신호, 그림 공유, 받기 설정 (update-3.sql 필요) ----------
let people = new Map(), prefs = new Map(), others = [], shareTimer = 0;   // people: user_id → 이름, prefs: 보낸 사람 → {tg, chart}
const pref = uid => Object.assign({ tg:true, alert:true, chart:true }, prefs.get(uid) || {});
const nameOf = uid => people.get(uid) || '이름 없음';
async function loadPeople() {
  if (!user) return;
  try {
    const [{ data: ps }, { data: pf }] = await Promise.all([
      sbc.from('profiles').select('user_id, name'), sbc.from('share_prefs').select('sender_id, tg, alert, chart')]);
    people = new Map((ps || []).map(r => [r.user_id, r.name]));
    prefs = new Map((pf || []).map(r => [r.sender_id, { tg:r.tg, alert:r.alert, chart:r.chart }]));
    if (ps && !people.has(user.id)) {                       // 처음: 구글 이름으로 내 이름 만들기
      const m = user.user_metadata || {}, nm = String(m.name || m.full_name || (user.email || '').split('@')[0] || '').slice(0, 40);
      people.set(user.id, nm);
      await sbc.from('profiles').upsert({ user_id:user.id, name:nm }, { onConflict:'user_id' });
    }
  } catch {}
}
// 다른 사람이 공유한 그림 (지금 종목만, 1분마다 새로)
async function loadOthers() {
  clearTimeout(shareTimer);
  if (!user) { others = []; changed(); return; }
  const inst = S.inst;
  try {
    const { data, error } = await sbc.from('shared_drawings').select('user_id, items').eq('inst', inst);
    if (!error && inst === S.inst) {
      others = (data || []).filter(r => r.user_id !== user.id && pref(r.user_id).chart && Array.isArray(r.items))
        .flatMap(r => r.items.filter(d => d && d.type).map(d => ({ ...migDrawing(JSON.parse(JSON.stringify(d))), _by:r.user_id })));
      buildLegend(); changed();
    }
  } catch {}
  shareTimer = setTimeout(loadOthers, 60000);
}
// 내 그림 중 공유를 켠 것만 올리기 (알람 설정은 빼고)
function cloudSaveShared(inst, items) {
  const pub = items.filter(d => d.shared).map(d => { const c = { ...d }, A = d.alert; delete c.alert; delete c.shared; delete c.hide;
    if (d.type === 'fib' && A && A.rOn) c.alert = { rOn:1, rules:A.rules, rshow:A.rshow, rdone:A.rdone, rend:A.rend };   // 단계 알림 메시지는 보이게 (알람 설정 자체는 빼고)
    return c; });
  sbc.from('shared_drawings').upsert({ user_id:user.id, inst, items:pub, updated_at:new Date().toISOString() }, { onConflict:'user_id,inst' })
    .then(({ error }) => { if (error && pub.length) toast('그림 공유 저장 실패 (update-3.sql 실행했는지 확인): ' + errText(error), false); }, () => {});
}
// 공유 버튼: 드로잉을 선택했으면 그것만, 아니면 일괄 공유 메뉴
const sharePop = document.createElement('div'); sharePop.id = 'sharepop'; sharePop.className = 'tpop'; sharePop.hidden = true; document.body.appendChild(sharePop);
function sharePopShow(on) {
  if (!on) { sharePop.hidden = true; return; }
  const n = drawings.length;
  const it = (k, t, dis) => `<button type="button" data-shk="${k}"${dis ? ' disabled' : ''}>${t}</button>`;
  sharePop.innerHTML = `<div class="fph">공유</div>`
    + it('all1', `모든 드로잉 공유 <span>${n}</span>`, !n) + it('all0', '모든 드로잉 공유 해제', !drawings.some(d => d.shared))
    + '<i class="sep"></i>' + it('set', '공유 설정…');
  const r = $('dShare').getBoundingClientRect(); sharePop.hidden = false;
  const h = sharePop.offsetHeight, w = sharePop.offsetWidth;
  sharePop.style.left = Math.min(r.right + 6, innerWidth - w - 4) + 'px';
  sharePop.style.top = Math.max(4, Math.min(r.top, innerHeight - h - 4)) + 'px';
}
sharePop.addEventListener('pointerdown', e => e.stopPropagation());
document.addEventListener('pointerdown', e => { if (!sharePop.hidden && !e.target.closest('#dShare')) sharePop.hidden = true; });
sharePop.addEventListener('click', e => {
  const b = e.target.closest('[data-shk]'); if (!b || b.disabled) return;
  const k = b.dataset.shk; sharePop.hidden = true;
  if (k === 'set') { openShare(); return; }
  if (!user) { toast('공유하려면 먼저 로그인해 주세요', false); return; }
  const on = k.endsWith('1');
  for (const d of drawings) { if (on) d.shared = true; else delete d.shared; }
  saveDrawings(); changed();
});
function toggleShare() {
  if (sel < 0 || !drawings[sel]) { sharePopShow(sharePop.hidden); return; }
  if (!user) { toast('그림을 공유하려면 먼저 로그인해 주세요', false); return; }
  const d = drawings[sel]; d.shared = !d.shared;
  saveDrawings(); changed();
  toast(d.shared ? '이 그림을 공유했어요. 다른 사람 차트에도 보입니다.' : '이 그림 공유를 껐어요.', true, 1);
}
// 롱·숏·청산 신호 기능은 뺐음 (사용자 요청 2026-12-13). 아래는 다른 곳에서 쓰는 가격 도우미.
let sigDraft = null, pickMode = null;
function endPick() { pickMode = null; guide = null; }
const curPrice = () => candles.length ? candles[candles.length - 1].c : null;
function priceStep(p) { return p > 0 ? Math.pow(10, Math.floor(Math.log10(p)) - 3) : 0.01; }   // 66416 → 10, 3.2 → 0.001
function roundP(v) { const st = priceStep(v) / 10; return +(Math.round(v / st) * st).toFixed(8); }
// 공유 설정: 내 이름, 사람별로 텔레그램 신호 받기 / 차트에 그림 보기
async function openShare() {
  if (!user) { toast('공유 기능은 로그인 후에 쓸 수 있어요', false); return; }
  try { await fnCall('people'); } catch {}         // 가입한 사람 모두를 목록에 (서버 함수 v6.4부터)
  await loadPeople();
  const rows = [...people].filter(([id]) => id !== user.id).sort((a, b) => a[1].localeCompare(b[1]));
  dlgOpen('공유 설정', `<div class="frow"><label>내 이름 (다른 사람에게 보이는 이름) <input type="text" id="shName" maxlength="40" value="${escH(people.get(user.id) || '')}"></label></div>
    <h3>받기 설정 (사람별로 켜고 끄기)</h3>
    ${rows.length ? `<table class="dt"><thead><tr><th>사람</th><th>공유 알람</th><th>차트에 드로잉</th></tr></thead><tbody>${rows.map(([id, nm]) => {
      const p = pref(id); return `<tr><td>${escH(nm || '이름 없음')}<input type="checkbox" hidden data-ptg="${id}" ${p.tg ? 'checked' : ''}></td>
        <td><label class="ck"><input type="checkbox" data-pal="${id}" ${p.alert ? 'checked' : ''}> 받기</label></td>
        <td><label class="ck"><input type="checkbox" data-pch="${id}" ${p.chart ? 'checked' : ''}> 보기</label></td></tr>`; }).join('')}</tbody></table>`
      : '<p class="hint">아직 다른 사람이 없어요. 다른 사람이 한 번 로그인하면 여기에 나옵니다.</p>'}
    <p class="hint">내 드로잉 공유: 드로잉을 선택했을 때 뜨는 메뉴의 공유 버튼을 누르면 그 그림만 다른 사람 차트에 보여요 (보기 전용). 다시 누르면 꺼집니다.
    공유한 드로잉에 알람을 켜 두면, 울릴 때 다른 사람 텔레그램에도 갑니다.</p>`, {
    ok: async () => {
      const nm = $('shName').value.trim().slice(0, 40);
      const ups = rows.map(([id]) => ({ user_id:user.id, sender_id:id,
        tg:$('dlgBody').querySelector(`[data-ptg="${id}"]`).checked, alert:$('dlgBody').querySelector(`[data-pal="${id}"]`).checked, chart:$('dlgBody').querySelector(`[data-pch="${id}"]`).checked }));
      try {
        if (nm && nm !== people.get(user.id)) { const { error } = await sbc.from('profiles').upsert({ user_id:user.id, name:nm, updated_at:new Date().toISOString() }, { onConflict:'user_id' }); if (error) throw error; }
        if (ups.length) { const { error } = await sbc.from('share_prefs').upsert(ups, { onConflict:'user_id,sender_id' }); if (error) throw error; }
        toast('공유 설정을 저장했어요', true, 1);
      } catch (e) { toast('공유 설정 저장 실패 (update-3.sql 실행했는지 확인): ' + errText(e), false); }
      await loadPeople(); loadOthers();
    },
  });
}
$('btnShare').addEventListener('click', openShare);
$('dShare').addEventListener('click', toggleShare);

async function onUser() {
  updateWho(); tgLink = null; firedOnce.clear(); people = new Map(); prefs = new Map(); others = [];
  if (user) loadPeople().then(loadOthers);
  if (user) {
    const before = [S.inst, S.tf, S.bars].join('|');
    await cloudLoadSettings();
    if (!user) return;
    refreshTgLink();
    applyUiFromS(); buildToggles();
    if ([S.inst, S.tf, S.bars].join('|') !== before) { reload(); return; }
    if (candles.length) render();
  }
  if (candles.length) loadDrawings();          // 아직 불러오는 중이면 reload가 끝나고 불러옴
}
if (sbc) {
  sbc.auth.onAuthStateChange((ev, session) => {
    const nu = session ? session.user : null;
    if ((nu && nu.id) === (user && user.id)) { user = nu; return; }
    user = nu; setTimeout(onUser, 0);         // 이 안에서 바로 Supabase를 부르면 멈출 수 있어 한 박자 뒤에
  });
}
async function fnCall(action, extra) {      // 서버 함수 호출 (로그인 토큰이 자동으로 붙음)
  const { data, error } = await sbc.functions.invoke(CFG.functionName || 'okx-alerts', { body:{ ...(extra || {}), action } });
  if (error) {
    let m = errText(error);
    try { const j = await error.context.json(); if (j && j.error) m = j.error; } catch {}
    throw new Error(m);
  }
  return data;
}
const randCode = () => { const a = new Uint8Array(18); crypto.getRandomValues(a); return [...a].map(x => 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789'[x % 56]).join(''); };
 
// 알람·텔레그램 창: 로그인·텔레그램 연결, 알람 목록, 최근 알람
function tgForm() {
  const t = TG();
  const list = drawings.map((d, i) => d.alert ? `<tr><td>${{ trend:'추세선', hline:d.ray ? '수평 레이' : '수평선', fib:'피보 ' + fibName(d) + ' ' + [d.alert.on ? (d.alert.levels || []).join(', ') : '', d.alert.rOn ? '단계 알림 ' + fibRules(d.alert).length + '개' : ''].filter(Boolean).join(' · ') }[d.type] || ''}</td>
      <td>${{ any:'벗어나면', up:'위로 돌파', down:'아래로 이탈' }[d.alert.dir] || ''}${d.alert.basis === 'close' ? ' · ' + escH(d.alert.tf || '') + ' 마감' : ''}</td>
      <td>${escH(d.alert.memo || '')}</td>
      <td class="oic" title="${[d.lock ? '잠금' : '', d.shared || d.alert.share ? '공유' : ''].filter(Boolean).join(' · ')}">${d.lock ? '🔒' : ''}${d.shared || d.alert.share ? '👥' : ''}</td>
      <td><label class="ck"><input type="checkbox" data-aon="${i}" ${d.alert.on ? 'checked' : ''}> 켜짐</label></td>
      <td><button type="button" class="del" data-adel="${i}" title="알람 지우기">✕</button></td></tr>` : '').join('');
  const log = alertLog.slice(0, 10).map(a => `<li>${escH(a.t)} · ${escH(a.title)} · ${escH(a.price)} · ${escH(a.res)}</li>`).join('');
  let acct;
  if (!sbc) acct = `<h3>로그인·서버 알람</h3><p class="hint">아직 서버가 설정되지 않았어요. js/config.js에 Supabase 주소와 키를 넣으면 로그인과 서버 알람(페이지를 닫아도 텔레그램)이 켜집니다.</p>`;
  else if (!user) acct = `<h3>로그인·서버 알람</h3>
    <p class="hint">로그인하면 그림·설정·알람이 내 계정에 저장되어 PC와 휴대폰에서 같이 보이고, 페이지를 닫아도 서버가 1분마다 검사해서 내 텔레그램으로 보내요.</p>
    <div class="frow"><button type="button" class="add" id="uLogin">구글로 로그인</button></div>`;
  else acct = `<h3>내 텔레그램 · ${escH(user.email || '')}</h3>
    <p class="hint" id="sMsg">${tgLink && tgLink.linked ? '연결됨: ' + escH(tgLink.name || '텔레그램') + ' · 알람은 서버가 1분마다 검사해서 여기로 보내요.' : '아직 연결 안 됨. "텔레그램 연결"을 누른 뒤 나오는 링크로 텔레그램을 열고 시작(START)을 눌러 주세요.'}</p>
    <div class="frow wrap"><button type="button" class="add" id="sLink">${tgLink && tgLink.linked ? '다른 텔레그램으로 다시 연결' : '텔레그램 연결'}</button>
      <span id="sGo"></span>
      <button type="button" class="add" id="sTest">테스트 보내기</button>
      <button type="button" class="add" id="sPing">서버 연결 확인</button>
      ${tgLink && tgLink.linked ? '<button type="button" class="add" id="sUnlink">연결 끊기</button>' : ''}</div>
    <p class="hint">${escH(syncMsg)}</p>`;
  const guestTg = user ? '' : `<h3>브라우저 텔레그램 · 로그인 없이 쓸 때 (이 페이지가 열려 있을 때만)</h3>
    <ol class="steps">
      <li>텔레그램에서 <b>@BotFather</b>에게 <code>/newbot</code>을 보내 봇을 만들고, 받은 토큰을 아래에 붙여 넣어요.</li>
      <li>만든 봇과 대화를 열어 아무 말이나 한 번 보낸 뒤 "채팅 ID 찾기"를 눌러요.</li>
      <li>"테스트 보내기"로 메시지가 오는지 확인하고 확인을 눌러요.</li></ol>
    <div class="frow"><label>봇 토큰 <input type="password" id="tTok" autocomplete="off" spellcheck="false" value="${escH(t.token || '')}" placeholder="123456:ABC..."></label></div>
    <div class="frow"><label>채팅 ID <input type="text" id="tChat" spellcheck="false" value="${escH(t.chat || '')}"></label>
      <button type="button" class="add" id="tFind">채팅 ID 찾기</button><button type="button" class="add" id="tTest">테스트 보내기</button></div>
    <p class="hint" id="tMsg">토큰은 이 브라우저에만 저장되고 GitHub에는 올라가지 않아요.</p>`;
  const dcSec = !user ? '' : `<h3>DC 알람 · 신고가·신저가 · 중심선</h3>
    <p class="hint">DC 채널 상단이 새로 높아지면(이전 N봉 최고가를 넘으면) 또는 하단이 새로 낮아지면 텔레그램으로 알려 줘요. 지금 보는 종목에, 고른 시간봉(기본 15분)으로 만들어집니다. 만든 알람의 시간봉은 아래 목록에서 바꿀 수 있어요.</p>
    <div class="frow wrap">
      <label>시간봉 <select id="dcTf">${TFS.map(([k, , , l]) => `<option value="${k}" ${k === '15m' ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
      <label>채널 <select id="dcP">${I().p.map(v => `<option value="${v}">${v}</option>`).join('')}</select></label>
      <label>종류 <select id="dcSide"><option value="hh">상단 갱신 (신고가)</option><option value="ll">하단 갱신 (신저가)</option><option value="both">둘 다</option><option value="mid:up">중심선 위로 돌파</option><option value="mid:down">중심선 아래로 이탈</option><option value="mid:any">중심선 돌파·이탈 둘 다</option></select></label>
      <label>기준 <select id="dcBasis"><option value="price">실시간 (뚫는 순간)</option><option value="close">봉 마감</option></select></label>
      <label>반복 <select id="dcRep"><option value="every">항상 (봉마다 한 번)</option><option value="twice">두 번</option><option value="once">한 번</option></select></label>
      <label class="ck"><input type="checkbox" id="dcShare"> 👥 공유</label>
      <button type="button" class="add" id="dcAdd">+ ${escH(S.inst)} 에 추가</button></div>
    <div id="dcList"><p class="hint">불러오는 중…</p></div>`;
  const maSec = !user ? '' : `<div id="maSec" hidden><h3>이평 크로스 알람</h3><p class="hint">이평 크로스 도구는 없앴어요. 남아 있는 알람은 여기서 끄거나 지울 수 있어요.</p>
    <div id="maList"></div></div>`;   // 크로스 도구 삭제 (사람 요청 2026-12-17): 남은 알람만 보여 줌
  return acct + dcSec + maSec + guestTg + `
    <h3>${escH(S.inst)} 알람</h3>
    ${list ? `<table class="dt">${list}</table>` : '<p class="hint">아직 알람이 없어요. 추세선이나 수평선을 더블클릭하거나, 선택한 뒤 왼쪽 종 버튼을 눌러 만들어요.</p>'}
    <h3>${user ? '최근 알람 (서버)' : '최근 알람 (이 브라우저)'}</h3>
    <div id="logBox">${user ? '<p class="hint">불러오는 중…</p>' : log ? `<ul class="log">${log}</ul>` : '<p class="hint">아직 울린 알람이 없어요.</p>'}</div>`;
}
let linkWait = 0;
function openTg() {
  const tok = () => $('tTok') ? { token:$('tTok').value.trim(), chat:$('tChat').value.trim() } : TG();
  const msg = t => { if ($('tMsg')) $('tMsg').textContent = t; };
  const smsg = t => { if ($('sMsg')) $('sMsg').textContent = t; };
  const loadLog = async () => {
    if (!user) return;
    const { data, error } = await sbc.from('alert_log').select('at, inst, msg, result').eq('user_id', user.id).order('id', { ascending:false }).limit(10);
    if (!$('logBox')) return;
    $('logBox').innerHTML = error ? `<p class="hint">불러오지 못했어요: ${escH(errText(error))}</p>`
      : data.length ? `<ul class="log">${data.map(a => `<li>${escH(new Date(a.at).toLocaleString('ko-KR', { hour12:false }))} · ${escH(a.msg)} · ${escH(a.result)}</li>`).join('')}</ul>`
      : '<p class="hint">아직 서버가 보낸 알람이 없어요.</p>';
  };
  const dcText = r => `${r.inst} · DC ${r.dc_p} ${(r.dc_side === 'mid' ? '중심선 ' + ({ up:'위로 돌파', down:'아래로 이탈' }[r.dir] || '돌파·이탈') : { hh:'상단 갱신', ll:'하단 갱신', both:'상단·하단 갱신' }[r.dc_side] || '')} · ${r.basis === 'close' ? '봉 마감' : '실시간'} · ${{ every:'항상', twice:'두 번' }[r.repeat] || '한 번'}`;
  const loadDc = async () => {
    if (!user || !$('dcList')) return;
    let { data, error } = await sbc.from('alert_lines').select('id, inst, tf, dc_p, dc_side, dir, basis, repeat, enabled, shared').eq('user_id', user.id).eq('kind', 'dc');
    if (error && /shared/i.test(errText(error))) ({ data, error } = await sbc.from('alert_lines').select('id, inst, tf, dc_p, dc_side, basis, repeat, enabled').eq('user_id', user.id).eq('kind', 'dc'));
    if (!$('dcList')) return;
    $('dcList').innerHTML = error ? `<p class="hint">불러오지 못했어요: ${escH(errText(error))} (Supabase에 update-2.sql을 실행했는지 확인)</p>`
      : data.length ? `<table class="dt">${data.map(r => `<tr><td><select data-dctf="${escH(r.id)}" data-was="${escH(r.tf || '')}">${TFS.map(([k, , , l]) => `<option value="${k}" ${k === r.tf ? 'selected' : ''}>${l}</option>`).join('')}</select></td><td>${escH(dcText(r))}</td>
          <td><label class="ck"><input type="checkbox" data-dcon="${escH(r.id)}" data-was="${r.enabled}" ${r.enabled ? 'checked' : ''}> 켜짐</label></td>
          ${'shared' in r ? `<td><label class="ck"><input type="checkbox" data-dcsh="${escH(r.id)}" data-was="${!!r.shared}" ${r.shared ? 'checked' : ''}> 👥 공유</label></td>` : ''}
          <td><button type="button" class="del" data-dcdel="${escH(r.id)}" title="지우기">✕</button></td></tr>`).join('')}</table>`
      : '<p class="hint">아직 DC 갱신 알람이 없어요.</p>';
  };
  const redraw = () => { $('dlgBody').innerHTML = tgForm(); loadLog(); loadDc(); loadMa(); };
  const waitLink = () => {                      // 텔레그램에서 시작을 누를 때까지 4초마다 확인 (최대 3분)
    const my = ++linkWait, until = Date.now() + 180000;
    const tick = async () => {
      if (my !== linkWait || !dlg.open || !user) return;
      try {
        const j = await fnCall('tglink');
        if (j.linked) { tgLink = { linked:true, name:j.name }; redraw(); smsg('✅ 연결됐어요: ' + (j.name || '텔레그램') + '. 텔레그램에도 확인 메시지가 갔어요.'); return; }
      } catch (e) { smsg('확인 중 오류: ' + e.message); }
      if (Date.now() < until) setTimeout(tick, 4000); else smsg('아직 연결되지 않았어요. 텔레그램에서 시작(START)을 눌렀는지 확인하고 다시 "텔레그램 연결"을 눌러 주세요.');
    };
    setTimeout(tick, 4000);
  };
  dlgOpen('알람·텔레그램', tgForm(), {
    ok: () => { if (!user && $('tTok')) try { localStorage.setItem('okxtg', JSON.stringify(tok())); } catch {} },
    cancel: () => { linkWait++; },
    click: async e => {
      const id = e.target.id;
      if (e.target.dataset.adel) { const d = drawings[+e.target.dataset.adel]; if (d) { delete d.alert; saveDrawings(); changed(); redraw(); } return; }
      if (id === 'uLogin') login();
      if (id === 'maOpen') { openMa(); return; }
      if (e.target.dataset.madel) { await sbc.from('alert_lines').delete().eq('user_id', user.id).eq('id', e.target.dataset.madel); loadMa(); return; }
      if (id === 'dcAdd') {
        const row = { user_id:user.id, id:'dc' + newId(), inst:S.inst, kind:'dc', tf:$('dcTf').value, dc_p:+$('dcP').value, dc_side:$('dcSide').value.split(':')[0],
          basis:$('dcBasis').value, repeat:$('dcRep').value, dir:$('dcSide').value.split(':')[1] || 'any', memo:'', enabled:true, label:'DC ' + $('dcP').value + ($('dcSide').value.startsWith('mid') ? ' 중심선' : '') };
        if ($('dcShare').checked) row.shared = true;
        let { error } = await sbc.from('alert_lines').upsert(row, { onConflict:'user_id,id' });
        if (error && row.shared && /shared/i.test(errText(error))) {
          delete row.shared; ({ error } = await sbc.from('alert_lines').upsert(row, { onConflict:'user_id,id' }));
          toast('알람 공유를 쓰려면 Supabase에서 update-3.sql을 실행해 주세요', false);
        }
        if (error) toast(/dc_side_check|check constraint/i.test(errText(error)) ? '중심선 알람을 쓰려면 Supabase에서 update-6.sql을 실행해 주세요' : 'DC 알람 저장 실패: ' + errText(error), false);
        loadDc(); return;
      }
      if (e.target.dataset.dcdel) { await sbc.from('alert_lines').delete().eq('user_id', user.id).eq('id', e.target.dataset.dcdel); loadDc(); return; }
      if (id === 'sLink') {
        if (!CFG.telegramBot) { smsg('js/config.js의 telegramBot에 봇 아이디를 먼저 넣어 주세요.'); return; }
        smsg('연결 코드 만드는 중…');
        const code = randCode();
        const { error } = await sbc.from('tg_links').upsert({ user_id:user.id, code }, { onConflict:'user_id' });
        if (error) { smsg('실패: ' + errText(error)); return; }
        const url = `https://t.me/${encodeURIComponent(String(CFG.telegramBot).replace(/^@/, ''))}?start=${code}`;
        $('sGo').innerHTML = `<a class="add golink" href="${url}" target="_blank" rel="noopener">텔레그램 열기 ↗</a>`;
        smsg('"텔레그램 열기"를 누르고, 텔레그램에서 시작(START)을 눌러 주세요. 연결되면 여기에 표시돼요. (15분 안에)');
        waitLink();
      }
      if (id === 'sTest') { smsg('보내는 중…'); try { const j = await fnCall('test'); smsg('서버 → 텔레그램: ' + j.result); } catch (err) { smsg('실패: ' + err.message); } }
      if (id === 'sPing') {
        smsg('확인 중…');
        try { const j = await fnCall('ping');
          smsg(`서버 연결됨 · 켜진 알람 ${j.lines}개 · 봇 ${j.bot ? '설정됨' : 'TELEGRAM_TOKEN 없음'} · 내 텔레그램 ${j.linked ? '연결됨 ' + (j.name || '') : '미연결'} · OKX 시세 ${j.okx ? '정상' : '접속 실패'}`); }
        catch (err) { smsg('서버 연결 실패: ' + err.message); }
      }
      if (id === 'sUnlink') {
        const { error } = await sbc.from('tg_links').delete().eq('user_id', user.id);
        if (error) { smsg('실패: ' + errText(error)); return; }
        tgLink = { linked:false, name:'' }; redraw(); smsg('연결을 끊었어요.');
      }
      if (id === 'tTest') { msg('보내는 중…'); msg(await tgSend('[OKX 알람] 테스트 메시지입니다. ' + nowText(), tok())); }
      if (id === 'tFind') {
        const c = tok(); if (!c.token) { msg('먼저 봇 토큰을 넣어 주세요.'); return; }
        msg('찾는 중…');
        try {
          const r = await fetch(`https://api.telegram.org/bot${c.token}/getUpdates`); const j = await r.json();
          if (!j.ok) { msg('오류: ' + (j.description || r.status)); return; }
          const u = j.result.reverse().find(x => (x.message || x.channel_post || x.my_chat_member));
          const chat = u && (u.message || u.channel_post || u.my_chat_member).chat;
          if (!chat) { msg('봇에게 온 메시지가 없어요. 텔레그램에서 봇에게 아무 말이나 보낸 뒤 다시 눌러 주세요.'); return; }
          $('tChat').value = chat.id; msg('채팅 ID를 찾았어요: ' + chat.id + ' (' + (chat.first_name || chat.title || '') + ')');
        } catch { msg('텔레그램에 접속하지 못했어요. 브라우저 주소창에 https://api.telegram.org/bot<토큰>/getUpdates 를 열어 "chat":{"id": 뒤의 숫자를 넣어도 돼요.'); }
      }
    },
    live: () => {
      for (const c of $('dlgBody').querySelectorAll('[data-dcon]')) {
        if (c.dataset.was === String(c.checked)) continue;
        c.dataset.was = String(c.checked);
        sbc.from('alert_lines').update({ enabled:c.checked }).eq('user_id', user.id).eq('id', c.dataset.dcon).then(({ error }) => { if (error) toast('저장 실패: ' + errText(error), false); });
      }
      for (const c of $('dlgBody').querySelectorAll('[data-mamemo]')) {        // 이평 크로스 알람 메시지 고치기 (입력 멈추면 저장)
        if (c.dataset.was === c.value) continue;
        c.dataset.was = c.value; clearTimeout(c._t);
        c._t = setTimeout(() => sbc.from('alert_lines').update({ memo:c.value.trim().slice(0, 80) }).eq('user_id', user.id).eq('id', c.dataset.mamemo)
          .then(({ error }) => { if (error) toast('저장 실패: ' + errText(error), false); }), 800);
      }
      for (const c of $('dlgBody').querySelectorAll('[data-dctf]')) {           // 돈치안 알람 시간봉 바꾸기
        if (c.dataset.was === c.value) continue;
        c.dataset.was = c.value;
        sbc.from('alert_lines').update({ tf:c.value }).eq('user_id', user.id).eq('id', c.dataset.dctf)
          .then(({ error }) => toast(error ? '저장 실패: ' + errText(error) : 'DC 알람 시간봉을 ' + tfLabel(c.value) + '으로 바꿨어요', !error, !error));
      }
      for (const c of $('dlgBody').querySelectorAll('[data-dcsh]')) {
        if (c.dataset.was === String(c.checked)) continue;
        c.dataset.was = String(c.checked);
        sbc.from('alert_lines').update({ shared:c.checked }).eq('user_id', user.id).eq('id', c.dataset.dcsh).then(({ error }) => { if (error) toast('저장 실패: ' + errText(error), false); });
      }
      for (const c of $('dlgBody').querySelectorAll('[data-aon]')) {
        const d = drawings[+c.dataset.aon];
        if (d && d.alert && d.alert.on !== c.checked) { d.alert.on = c.checked; if (c.checked) firedOnce.delete(d.id); saveDrawings(); changed(); }
      }
    },
  });
  loadLog(); loadDc(); loadMa();
  if (user) refreshTgLink().then(() => { if (dlg.open && $('sGo') && !$('sGo').innerHTML && $('sMsg').textContent.indexOf('…') < 0) redraw(); });
}
const maDirT = { up:'골든크로스', down:'데드크로스', any:'골든·데드' };
async function loadMa() {
    if (!user || !$('maList')) return;
    const { data, error } = await sbc.from('alert_lines').select('*').eq('user_id', user.id).eq('kind', 'ma');
    if (!$('maList')) return;
    if ($('maSec')) $('maSec').hidden = !error && !data.length;
    $('maList').innerHTML = error ? `<p class="hint">불러오지 못했어요: ${escH(errText(error))}</p>`
      : data.length ? `<table class="dt">${data.map(r => `<tr><td>${escH(r.inst)} · ${escH(tfLabel(r.tf || ''))} · SMA ${r.dc_p} / ${Math.round(r.p)} · ${maDirT[r.dir] || ''} · ${{ every:'항상', twice:'두 번' }[r.repeat] || '한 번'}${r.shared ? ' · 👥 공유' : ''}</td>
          <td><input type="text" maxlength="80" data-mamemo="${escH(r.id)}" data-was="${escH(r.memo || '')}" value="${escH(r.memo || '')}" placeholder="메시지" style="width:14em"></td>
          <td><label class="ck"><input type="checkbox" data-dcon="${escH(r.id)}" data-was="${r.enabled}" ${r.enabled ? 'checked' : ''}> 켜짐</label></td>
          <td><button type="button" class="del" data-madel="${escH(r.id)}" title="지우기">✕</button></td></tr>`).join('')}</table>`
      : '<p class="hint">아직 이평 크로스 알람이 없어요.</p>';
}
// 이평 크로스 알람 (왼쪽 도구 막대 버튼): 서버가 마감 봉마다 두 SMA의 교차를 확인해 텔레그램으로 보냄
function openMa() {
  const html = !user ? `<p class="hint">이평 크로스 알람은 서버가 1분마다 확인해서 텔레그램으로 보내요. 먼저 오른쪽 위 "로그인"을 하고 텔레그램을 연결해 주세요.</p>` : `    <p class="hint">두 단순 이동평균(SMA)이 교차하면 텔레그램으로 알려 줘요. 봉 마감 기준이라 크로스가 확정된 봉에서 한 번 울립니다. 예: 1분봉 200 / 800.</p>
    <div class="frow wrap">
      <label>시간봉 <select id="maTf">${TFS.map(([k, , , l]) => `<option value="${k}" ${k === '1m' ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
      <label>짧은 이평 <input type="number" id="maF" min="1" max="1000" step="1" value="200" style="width:6em"></label>
      <label>긴 이평 <input type="number" id="maS" min="2" max="2000" step="1" value="800" style="width:6em"></label>
      <label>종류 <select id="maDir"><option value="any">골든·데드 둘 다</option><option value="up">골든크로스 (짧은 선이 위로)</option><option value="down">데드크로스 (짧은 선이 아래로)</option></select></label>
      <label>반복 <select id="maRep"><option value="every">항상</option><option value="twice">두 번</option><option value="once">한 번</option></select></label>
      <label>메시지 <input type="text" id="maMemo" maxlength="80" placeholder="예: 단기 추세 전환 · 롱 준비" style="width:16em"></label>
      <label class="ck"><input type="checkbox" id="maShare"> 👥 공유</label>
      <button type="button" class="add" id="maAdd">+ ${escH(S.inst)} 에 추가</button></div>
    <p class="hint" id="maMsg"></p>
    <div id="maList"><p class="hint">불러오는 중…</p></div>`;
  dlgOpen('이평 크로스 알람', html, {
    click: async e => {
      const id = e.target.id;
      if (id === 'maAdd') {
        const f = Math.round(+$('maF').value), sl = Math.round(+$('maS').value), mm = t => { if ($('maMsg')) $('maMsg').textContent = t; };
        if (!(f >= 1 && f <= 1000 && sl >= 2 && sl <= 2000 && f < sl)) { mm('짧은 이평은 1~1000, 긴 이평은 2~2000이고, 짧은 이평이 더 작아야 해요.'); return; }
        const row = { user_id:user.id, id:'ma' + newId(), inst:S.inst, kind:'ma', tf:$('maTf').value, dc_p:f, p:sl, dir:$('maDir').value,
          basis:'close', repeat:$('maRep').value, memo:$('maMemo').value.trim().slice(0, 80), enabled:true, label:`SMA ${f}/${sl} 크로스` };
        if ($('maShare').checked) row.shared = true;
        const { error } = await sbc.from('alert_lines').upsert(row, { onConflict:'user_id,id' });
        if (error) mm(/kind_check|check constraint/i.test(errText(error)) ? '서버에 아직 이평 알람 준비가 안 됐어요. Supabase에서 update-4.sql을 실행해 주세요.' : '저장 실패: ' + errText(error));
        else mm('');
        loadMa(); return;
      }
      if (e.target.dataset.madel) { await sbc.from('alert_lines').delete().eq('user_id', user.id).eq('id', e.target.dataset.madel); loadMa(); return; }
    },
    live: () => {
      for (const c of $('dlgBody').querySelectorAll('[data-mamemo]')) {        // 이평 크로스 알람 메시지 고치기 (입력 멈추면 저장)
        if (c.dataset.was === c.value) continue;
        c.dataset.was = c.value; clearTimeout(c._t);
        c._t = setTimeout(() => sbc.from('alert_lines').update({ memo:c.value.trim().slice(0, 80) }).eq('user_id', user.id).eq('id', c.dataset.mamemo)
          .then(({ error }) => { if (error) toast('저장 실패: ' + errText(error), false); }), 800);
      }
      for (const c of $('dlgBody').querySelectorAll('[data-dcon]')) {
        if (c.dataset.was === String(c.checked)) continue;
        c.dataset.was = String(c.checked);
        sbc.from('alert_lines').update({ enabled:c.checked }).eq('user_id', user.id).eq('id', c.dataset.dcon).then(({ error }) => { if (error) toast('저장 실패: ' + errText(error), false); });
      }
    },
  });
  loadMa();
}
// 계정 버튼: 로그인 안 했으면 구글 로그인, 했으면 계정 창
$('btnLogin').addEventListener('click', () => {
  if (!user) { login(); return; }
  dlgOpen('내 계정', `<p>${escH(user.email || '')} 로 로그인되어 있어요.</p>
    <p class="hint">그림·지표 설정·알람이 이 계정에 저장되어 다른 PC나 휴대폰에서 로그인해도 같이 보여요.
    텔레그램 알람: ${tgStatusText()}</p>
    <div class="frow"><button type="button" class="add" id="uOut">로그아웃</button></div>`, {
    click: async e => { if (e.target.id === 'uOut') { await sbc.auth.signOut(); dlg.close(); } },
  });
});
updateWho();
 
$('dAlert').addEventListener('click', () => {
  const d = drawings[sel];
  if (d && ['trend', 'hline', 'fib'].includes(d.type)) openAlert(sel); else openTg();
});
$('btnTg').addEventListener('click', openTg);
$('tMa').addEventListener('click', openMa);
$('tfs').addEventListener('click', e => { const b = e.target.closest('#tUndo, #tRedo'); if (b) undoDo(b.id === 'tRedo'); });   // 되돌리기 버튼은 시간봉 막대에
 
// 브라우저 탭이 다시 보이면 소켓 상태 점검
document.addEventListener('visibilitychange', () => {
  if (!document.hidden && candles.length && (!ws || ws.readyState > 1)) openWS(gen);
});
 
reload();
}
 