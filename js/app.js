// OKX 실시간 돈치안 차트 (HSB Wave: DC 12/48/192 + SMA200)
// 서버 없이 브라우저에서 OKX 공개 API(키 불필요)로 캔들을 받아 그립니다.
{
'use strict';
 
// ---------- 기본 설정 ----------
const REST = 'https://www.okx.com';
const WS_URL = 'wss://ws.okx.com/ws/v5/business';
const RULER_AHEAD = 100, RULER_W = 10;           // 눈금자: 현재 봉에서 100봉 오른쪽, 폭 10봉
 
// 시간 단위: 화면 표시 → OKX bar 값. 1D/1W는 UTC 기준(트레이딩뷰와 같음)
const TFS = [
  ['1m','1m',60e3], ['5m','5m',300e3], ['15m','15m',900e3], ['1H','1H',3600e3],
  ['4H','4H',14400e3], ['1D','1Dutc',864e5], ['1W','1Wutc',6048e5],
];
 
// 파인 스크립트와 같은 색 (TradingView 기본 팔레트 값)
const C = {
  up:'#26a69a', down:'#ef5350',
  bgUp:'rgba(0,200,83,0.2)', bgDn:'rgba(213,0,0,0.2)', bgNo:'rgba(120,123,134,0.2)',
};
 
// 지표 기본값 (설정창 '지표 설정'에서 바꿀 수 있음)
const IND_DEF = {
  p:[12, 48, 192],                              // 돈치안 기간
  up:['#FF9800', '#00E676', '#00BCD4'],         // 상단 색
  lo:['#FFEB3B', '#4CAF50', '#2962FF'],         // 하단 색
  w:[1, 1, 2],                                  // 선 굵기
  bg:1,                                         // 배경색 기준 채널 (0=1번, 1=2번, 2=3번)
  smaLen:200, smaCol:'#F23645',
};
 
const DEF = { inst:'BTC-USDT-SWAP', tf:'1H', bars:1000, ind:IND_DEF,
  show:{hh1:1,ll1:1,hh2:1,ll2:1,hh3:1,ll3:1,sma:1,bg:1,f1:1,f2:1,f3:1,mid:0,ruler:1} };
let S;
try {
  S = Object.assign({}, structuredClone(DEF), JSON.parse(localStorage.getItem('okxdc') || '{}'));
  S.show = Object.assign({}, DEF.show, S.show);
  S.ind = Object.assign(structuredClone(IND_DEF), S.ind);
} catch { S = structuredClone(DEF); }
const I = () => S.ind;
const futureLen = () => Math.max(...I().p, RULER_AHEAD + RULER_W + 8) + 4;   // 차트 오른쪽 빈 공간(봉 수)
function togglesList() {
  const d = I(), p = d.p;
  return [
    ['hh1',`HH1 (${p[0]} 상단)`,d.up[0]], ['ll1',`LL1 (${p[0]} 하단)`,d.lo[0]],
    ['hh2',`HH2 (${p[1]} 상단)`,d.up[1]], ['ll2',`LL2 (${p[1]} 하단)`,d.lo[1]],
    ['hh3',`HH3 (${p[2]} 상단)`,d.up[2]], ['ll3',`LL3 (${p[2]} 하단)`,d.lo[2]],
    ['sma',`SMA${d.smaLen}`,d.smaCol], ['bg',`${p[d.bg]} 배경색`,'#7a7f8a'],
    ['f1',`미래선 ${p[0]}`,d.up[0]], ['f2',`미래선 ${p[1]}`,d.up[1]], ['f3',`미래선 ${p[2]}`,d.up[2]],
    ['mid','미래 중간선','#9aa'], ['ruler','10% 눈금자','#ccc'],
  ];
}
const save = () => { try { localStorage.setItem('okxdc', JSON.stringify(S)); } catch {} };
 
// ---------- 화면 요소 ----------
const $ = id => document.getElementById(id);
const chart = echarts.init($('chart'), null, { renderer:'canvas' });
new ResizeObserver(() => chart.resize()).observe($('chart'));
 
let candles = [];      // {t,o,h,l,c,v} 오래된 것 → 최신
let gen = 0;           // 종목/시간 바뀔 때마다 증가 (이전 요청·소켓 무시용)
let firstDraw = true;
let ws = null, pingTimer = null;
 
const tfInfo = () => TFS.find(x => x[0] === S.tf) || TFS[3];
 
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
$('tfs').innerHTML = TFS.map(([k]) => `<button type="button" data-tf="${k}" aria-pressed="${k===S.tf}">${k}</button>`).join('');
function buildToggles() {
  $('toggles').innerHTML = togglesList().map(([k,label,col]) =>
    `<label><input type="checkbox" data-k="${k}" ${S.show[k]?'checked':''}><span class="sw" style="background:${col}"></span>${label}</label>`).join('')
    + '<button type="button" id="btnInd" class="ghost">지표 설정</button>';
}
buildToggles();
 
$('tfs').addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return;
  S.tf = b.dataset.tf;
  const v = $('inst').value.trim().toUpperCase(); if (v) S.inst = v;   // 입력칸의 종목도 함께 적용
  save();
  for (const x of $('tfs').children) x.setAttribute('aria-pressed', x === b);
  reload();
});
$('toggles').addEventListener('change', e => {
  const k = e.target.dataset.k; if (!k) return;
  S.show[k] = e.target.checked ? 1 : 0; save(); render();
});
$('instForm').addEventListener('submit', e => {
  e.preventDefault();
  const v = $('inst').value.trim().toUpperCase();
  if (!v) return;
  S.inst = v; $('inst').value = v; save(); reload();
});
$('bars').addEventListener('change', () => { S.bars = +$('bars').value; save(); reload(); });
$('btnLatest').addEventListener('click', () => { firstDraw = true; render(); });
$('btnPanel').addEventListener('click', () => {
  const p = $('panel'); p.hidden = !p.hidden;
  $('btnPanel').setAttribute('aria-expanded', !p.hidden);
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
const toCandle = a => ({ t:+a[0], o:+a[1], h:+a[2], l:+a[3], c:+a[4], v:+a[5] });
 
// candles(최근 1440봉까지, 1회 300) → 부족하면 history-candles(1회 100)로 더 과거
async function loadHistory(inst, bar, want, myGen) {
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
 
async function reload() {
  const my = ++gen;
  firstDraw = true;
  yR = null; $('btnAutoY').hidden = true;
  closeWS();
  candles = [];
  chart.clear();
  $('draw').innerHTML = '';
  $('qInst').textContent = S.inst; $('qTf').textContent = S.tf;
  $('qPrice').textContent = '-'; $('qChg').textContent = ''; document.title = 'OKX 돈치안 차트';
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
  const [, bar] = tfInfo();
  const sock = new WebSocket(WS_URL);
  ws = sock;
  setConn('wait', '연결 중');
  sock.onopen = () => {
    sock.send(JSON.stringify({ op:'subscribe', args:[{ channel:'candle' + bar, instId:S.inst }] }));
    pingTimer = setInterval(() => { if (sock.readyState === 1) sock.send('ping'); }, 25000);
  };
  sock.onmessage = e => {
    if (my !== gen || e.data === 'pong') return;
    const m = JSON.parse(e.data);
    if (m.event === 'notice') return;
    if (m.event === 'subscribe') { setConn('on', '실시간'); return; }
    if (m.event === 'error') { setConn('off', '구독 오류'); showMsg('실시간 구독 오류: ' + m.msg); return; }
    if (m.data) { for (const a of m.data) upsert(toCandle(a)); scheduleRender(); }
  };
  sock.onclose = () => {
    if (my !== gen) return;
    clearInterval(pingTimer);
    setConn('off', '재연결 대기');
    setTimeout(async () => {      // 끊긴 동안 빠진 봉을 채우고 다시 연결
      if (my !== gen) return;
      try {
        const d = await getJSON(`${REST}/api/v5/market/candles?instId=${encodeURIComponent(S.inst)}&bar=${bar}&limit=300`);
        if (my !== gen) return;
        for (const a of d.reverse()) upsert(toCandle(a));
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
 
function render() {
  const n = candles.length; if (!n) return;
  const ms = tfInfo()[2], total = n + futureLen(), sh = S.show, last = candles[n - 1], d = I();
  const xs = new Array(total);
  for (let i = 0; i < total; i++) xs[i] = fmtT(i < n ? candles[i].t : last.t + (i - n + 1) * ms);
 
  const dc = d.p.map(donchian);                    // [[상단, 하단] × 3]
  const [hh1, ll1] = dc[0], [hh2, ll2] = dc[1], [hh3, ll3] = dc[2];
  const s200 = sma(d.smaLen);
 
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
  document.title = `${fmtP(last.c)} ${S.inst} · 돈치안`;
 
  const line = (name, data, color, width, on, extra) => Object.assign({
    name, type:'line', data: on ? data : [], showSymbol:false, step:'middle', connectNulls:false,
    lineStyle:{ color, width }, itemStyle:{ color }, emphasis:{ disabled:true }, animation:false, z:3,
  }, extra || {});
  const fut = (name, vals, color, on) => line(name, on ? futureSeries(vals, total) : [], color, 1, on,
    { step:false, lineStyle:{ color, width:1, type:'dashed', opacity:0.55 }, silent:true, tooltip:{ show:false } });
  const mid = (h, l) => h && l ? h.map((v, k) => (v + l[k]) / 2) : null;
 
  const pr = {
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
          backgroundColor: dir === 'up' ? C.up : C.down, padding:[2,4], fontFamily:'IBM Plex Mono' },
        data:[{ yAxis:last.c }] } },
    { name:'48배경', type:'custom', z:1, silent:true, animation:false, tooltip:{ show:false },
      data: sh.bg ? bg : [], encode:{ x:0, y:[1,2] },
      renderItem(params, api) {
        const a = api.coord([api.value(0), api.value(1)]), b = api.coord([api.value(0), api.value(2)]);
        const w = api.size([1, 0])[0], st = api.value(3);
        const rect = echarts.graphic.clipRectByRect(
          { x:a[0] - w / 2, y:a[1], width:w + 0.5, height:b[1] - a[1] },
          { x:params.coordSys.x, y:params.coordSys.y, width:params.coordSys.width, height:params.coordSys.height });
        return rect && { type:'rect', shape:rect, style:{ fill: st === 1 ? C.bgUp : st === 2 ? C.bgDn : C.bgNo } };
      } },
    line('SMA', s200, d.smaCol, 2, sh.sma, { step:false }),
    line('HH1', hh1, d.up[0], d.w[0], sh.hh1), line('LL1', ll1, d.lo[0], d.w[0], sh.ll1),
    line('HH2', hh2, d.up[1], d.w[1], sh.hh2), line('LL2', ll2, d.lo[1], d.w[1], sh.ll2),
    line('HH3', hh3, d.up[2], d.w[2], sh.hh3), line('LL3', ll3, d.lo[2], d.w[2], sh.ll3),
    fut('미래HH3', pr.h3, d.up[2], sh.f3), fut('미래LL3', pr.l3, d.lo[2], sh.f3),
    fut('미래HH2', pr.h2, d.up[1], sh.f2), fut('미래LL2', pr.l2, d.lo[1], sh.f2),
    fut('미래HH1', pr.h1, d.up[0], sh.f1), fut('미래LL1', pr.l1, d.lo[0], sh.f1),
    fut('미래중간3', mid(pr.h3, pr.l3), d.up[2], sh.f3 && sh.mid),
    fut('미래중간2', mid(pr.h2, pr.l2), d.up[1], sh.f2 && sh.mid),
    fut('미래중간1', mid(pr.h1, pr.l1), d.up[0], sh.f1 && sh.mid),
    rulerSeries(n, last.c, sh.ruler),
  ];
 
  const opt = {
    backgroundColor:'#0e1116',
    textStyle:{ fontFamily:'IBM Plex Sans KR, sans-serif' },
    grid:{ left:56, right:72, top:12, bottom:54 },
    xAxis:{ type:'category', data:xs, boundaryGap:true,
      axisLine:{ lineStyle:{ color:'#3a4350' } }, axisLabel:{ color:'#8a94a3' },
      splitLine:{ show:true, lineStyle:{ color:'#1a2029' } },
      axisPointer:{ label:{ backgroundColor:'#2a323d' } } },
    yAxis:{ scale:true, position:'right', min:yMin, max:yMax,
      axisLabel:{ color:'#8a94a3', fontFamily:'IBM Plex Mono', formatter:fmtP, showMinLabel:false, showMaxLabel:false },
      splitLine:{ lineStyle:{ color:'#1a2029' } },
      axisPointer:{ label:{ backgroundColor:'#2a323d', formatter:p => fmtP(p.value) } } },
    tooltip:{ trigger:'axis', axisPointer:{ type:'cross' }, backgroundColor:'rgba(21,26,33,0.94)',
      borderColor:'#2a323d', textStyle:{ color:'#d7dde5', fontSize:12 }, formatter:tooltip,
      position:(pt, _p, _d, _r, size) => [pt[0] > size.viewSize[0] / 2 ? 12 : size.viewSize[0] - size.contentSize[0] - 90, 12] },
    series,
  };
  if (firstDraw) {
    opt.dataZoom = [
      { type:'inside', xAxisIndex:0, startValue:Math.max(0, n - 160), endValue:Math.min(total - 1, n + 125), filterMode:'filter' },
      { type:'slider', xAxisIndex:0, startValue:Math.max(0, n - 160), endValue:Math.min(total - 1, n + 125), height:22, bottom:8,
        borderColor:'#262d37', fillerColor:'rgba(0,188,212,0.12)', textStyle:{ color:'#8a94a3' },
        dataBackground:{ lineStyle:{ color:'#3a4350' }, areaStyle:{ color:'#1a2029' } } },
    ];
    firstDraw = false;
    chart.setOption(opt, { notMerge:true });
  } else {
    chart.setOption(opt, { replaceMerge:['series'] });
  }
  render.cache = { hh1, ll1, hh2, ll2, hh3, ll3, s200 };
}
 
// 10% 눈금자: 현재가 기준 ±10%, 1% 눈금, 5% 굵은 선
function rulerSeries(n, price, on) {
  const x0 = n - 1 + RULER_AHEAD, x1 = x0 + RULER_W;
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
      const txt = (v, s, fill) => kids.push({ type:'text', x:r + 4, y:Y(v), style:{ text:s, fill, fontSize:11, verticalAlign:'middle', fontFamily:'IBM Plex Mono' } });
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
function yMin() { return yR ? yR[0] : null; }
function yMax() { return yR ? yR[1] : null; }
function gridRect() {
  try { return chart.getModel().getComponent('grid').coordinateSystem.getRect(); } catch { return null; }
}
function curRange() {
  try { const e = chart.getModel().getComponent('yAxis').axis.scale.getExtent(); return [e[0], e[1]]; } catch { return null; }
}
function applyY(r) {
  yR = r;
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
    if (x > r.x + r.width) return 'axis';
    if (x >= r.x) return 'plot';
    return '';
  };
  let drag = null;
  el.addEventListener('pointerdown', e => {
    if (e.button !== 0) return;
    const w = where(e), base = yR || curRange(); if (!w || !base) return;
    if (w === 'plot' && !yR) return;           // 자동 상태에서는 시간축 이동만
    drag = { w, y:e.clientY, base, h:gridRect().height };
    if (w === 'axis') { el.setPointerCapture(e.pointerId); e.preventDefault(); }
  });
  el.addEventListener('pointermove', e => {
    if (!drag) { el.style.cursor = where(e) === 'axis' ? 'ns-resize' : ''; return; }
    const dy = e.clientY - drag.y;
    if (drag.w === 'axis') scaleY(drag.base, Math.exp(dy * 0.006));    // 위로 끌면 늘어남, 아래로 끌면 줄어듦
    else { const k = (drag.base[1] - drag.base[0]) / drag.h * dy; applyY([drag.base[0] + k, drag.base[1] + k]); }
  });
  const end = () => { drag = null; };
  el.addEventListener('pointerup', end); el.addEventListener('pointercancel', end);
  el.addEventListener('wheel', e => {
    if (where(e) !== 'axis') return;
    e.preventDefault();
    const base = yR || curRange(); if (base) scaleY(base, e.deltaY > 0 ? 1.1 : 1 / 1.1);
  }, { passive:false });
  el.addEventListener('dblclick', e => { if (where(e) === 'axis') applyY(null); });
}
$('btnAutoY').addEventListener('click', () => applyY(null));
 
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
    + row('HH3 ' + p[2], k.hh3[i], d.up[2]) + row('HH2 ' + p[1], k.hh2[i], d.up[1]) + row('HH1 ' + p[0], k.hh1[i], d.up[0])
    + row('SMA' + d.smaLen, k.s200[i], d.smaCol)
    + row('LL1 ' + p[0], k.ll1[i], d.lo[0]) + row('LL2 ' + p[1], k.ll2[i], d.lo[1]) + row('LL3 ' + p[2], k.ll3[i], d.lo[2]) + '</div>';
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
function fibTemplate() {
  try { const t = JSON.parse(localStorage.getItem('okxfibdef') || 'null'); if (t && Array.isArray(t.levels)) return t; } catch {}
  return structuredClone(FIB_BASE);
}
const fibOf = d => d.fib || (d.fib = fibTemplate());
const ov = $('draw');
let drawings = [], sel = -1, tool = 'cursor', pending = null, dragD = null, ver = 0, lastKey = '';
let drawColor = '#2962ff', lastDown = {};
const dKey = () => 'okxdraw:' + S.inst;
function loadDrawings() {
  try { drawings = JSON.parse(localStorage.getItem(dKey()) || '[]'); if (!Array.isArray(drawings)) drawings = []; } catch { drawings = []; }
  sel = -1; pending = null; changed();
}
function saveDrawings() { try { localStorage.setItem(dKey(), JSON.stringify(drawings)); } catch {} }
function changed() { ver++; drawRefresh(); }
 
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
 
function shapeSVG(d, i, V, preview) {
  const col = esc(d.color || '#2962ff'), on = i === sel, g = V.g, R = g.x + g.width;
  let out = '';
  const handle = (x, y, h) => on ? `<circle class="h" data-i="${i}" data-h="${h}" cx="${x}" cy="${y}" r="5" stroke="${col}"/>` : '';
  if (d.type === 'hline') {
    const y = V.Y(d.p);
    out += `<line x1="${g.x}" y1="${y}" x2="${R}" y2="${y}" stroke="${col}" stroke-width="${on?2:1.3}"/>`;
    out += `<rect x="${R + 1}" y="${y - 9}" width="66" height="18" rx="3" fill="${col}"/><text x="${R + 5}" y="${y + 4}" fill="#fff">${fmtP(d.p)}</text>`;
    if (!preview) out += `<line class="hit" data-i="${i}" x1="${g.x}" y1="${y}" x2="${R}" y2="${y}"/>`;
    out += handle((g.x + R) / 2, y, 0);
    return out;
  }
  const x1 = V.X(d.a.t), y1 = V.Y(d.a.p), x2 = V.X(d.b.t), y2 = V.Y(d.b.p);
  if (d.type === 'trend') {
    out += `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${col}" stroke-width="${on?2:1.5}"/>`;
    if (!preview) out += `<line class="hit" data-i="${i}" x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}"/>`;
  } else if (d.type === 'fib') {
    const F = fibOf(d);
    const lv = F.levels.filter(l => l.on && isFinite(l.v)).sort((m, n) => m.v - n.v);
    const [A, B] = F.rev ? [d.b, d.a] : [d.a, d.b];          // 기본: 끝점 0, 시작점 1 (트레이딩뷰와 같음)
    const price = v => B.p + (A.p - B.p) * v;
    const L0 = Math.min(x1, x2), R0 = Math.max(x1, x2, L0 + 2);
    const L = F.extL ? g.x : L0, Rr = F.extR ? R : R0;
    if (F.fill) for (let k = 0; k < lv.length - 1; k++) {
      const ya = V.Y(price(lv[k].v)), yb = V.Y(price(lv[k + 1].v));
      out += `<rect x="${L}" y="${Math.min(ya, yb)}" width="${Rr - L}" height="${Math.abs(yb - ya)}" fill="${esc(lv[k + 1].c)}" fill-opacity="0.1"/>`;
    }
    for (const l of lv) {
      const pv = price(l.v), y = V.Y(pv), c = esc(l.c);
      out += `<line x1="${L}" y1="${y}" x2="${Rr}" y2="${y}" stroke="${c}" stroke-width="1"/>`;
      const txt = (F.label ? String(l.v) : '') + (F.price ? (F.label ? ' (' + fmtP(pv) + ')' : fmtP(pv)) : '');
      if (txt) out += F.extL ? `<text x="${g.x + 4}" y="${y - 3}" fill="${c}">${txt}</text>`
                             : `<text x="${L0 - 4}" y="${y + 4}" fill="${c}" text-anchor="end">${txt}</text>`;
      if (!preview) out += `<line class="hit" data-i="${i}" x1="${L}" y1="${y}" x2="${Rr}" y2="${y}"/>`;
    }
    out += `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${col}" stroke-dasharray="4 4" stroke-width="1"/>`;
    if (!preview) out += `<line class="hit" data-i="${i}" x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}"/>`;
  }
  out += handle(x1, y1, 'a') + handle(x2, y2, 'b');
  return out;
}
function drawRefresh() {
  let V; try { V = view(); } catch { V = null; }
  if (!V || !V.yr) { ov.innerHTML = ''; lastKey = ''; return; }
  const key = [V.ps, V.step, V.yr[0], V.yr[1], V.g.width, V.g.height, ver].join();
  if (key === lastKey) return;
  lastKey = key;
  const g = V.g;
  let body = drawings.map((d, i) => shapeSVG(d, i, V, false)).join('');
  if (pending) body += shapeSVG(pending, -1, V, true);
  ov.innerHTML = `<defs><clipPath id="dclip"><rect x="${g.x - 56}" y="${g.y}" width="${g.width + 128}" height="${g.height}"/></clipPath></defs><g clip-path="url(#dclip)">${body}</g>`;
}
chart.on('rendered', drawRefresh);
 
function setTool(t) {
  tool = t; pending = null;
  for (const b of document.querySelectorAll('[data-tool]')) b.setAttribute('aria-pressed', b.dataset.tool === t);
  ov.classList.toggle('on', t !== 'cursor');
  changed();
}
$('tools').addEventListener('click', e => { const b = e.target.closest('[data-tool]'); if (b) setTool(b.dataset.tool); });
$('dColor').addEventListener('input', e => {
  drawColor = e.target.value;
  if (sel >= 0 && drawings[sel]) { drawings[sel].color = drawColor; saveDrawings(); changed(); }
});
function deleteSel() { if (sel >= 0) { drawings.splice(sel, 1); sel = -1; saveDrawings(); changed(); } }
$('dDel').addEventListener('click', deleteSel);
let clearArm = 0;
$('dClear').addEventListener('click', () => {
  const b = $('dClear');
  if (!clearArm) { b.classList.add('warn'); b.title = '한 번 더 누르면 모두 지워집니다'; clearArm = setTimeout(() => { clearArm = 0; b.classList.remove('warn'); b.title = '이 종목의 그림 모두 지우기'; }, 3000); return; }
  clearTimeout(clearArm); clearArm = 0; b.classList.remove('warn'); b.title = '이 종목의 그림 모두 지우기';
  drawings = []; sel = -1; saveDrawings(); changed();
});
 
ov.addEventListener('pointerdown', e => {
  if (e.button !== 0) return;
  const V = view(); if (!V) return;
  const [x, y] = evXY(e);
  const target = e.target.closest && e.target.closest('[data-i]');
  if (tool === 'cursor') {
    if (!target) return;
    const i = +target.dataset.i, d = drawings[i]; if (!d) return;
    const now = Date.now();
    if (d.type === 'fib' && lastDown.i === i && now - lastDown.t < 400) { lastDown = {}; openFib(i); return; }
    lastDown = { i, t:now };
    sel = i; $('dColor').value = d.color || drawColor;
    dragD = { i, h: target.dataset.h, x, y, orig: JSON.parse(JSON.stringify(d)), V };
    e.preventDefault(); e.stopPropagation(); changed();
    return;
  }
  const pt = V.pt(x, y);
  if (tool === 'hline') { drawings.push({ type:'hline', p:pt.p, color:drawColor }); sel = drawings.length - 1; saveDrawings(); setTool('cursor'); return; }
  if (!pending) { pending = { type:tool, a:pt, b:{ ...pt }, color:drawColor }; if (tool === 'fib') pending.fib = fibTemplate(); changed(); return; }
  pending.b = pt; drawings.push(pending); pending = null; sel = drawings.length - 1; saveDrawings(); setTool('cursor');
});
window.addEventListener('pointermove', e => {
  if (pending) { const V = view(); if (!V) return; const [x, y] = evXY(e); pending.b = V.pt(x, y); changed(); return; }
  if (!dragD) return;
  const V = dragD.V, [x, y] = evXY(e), d = drawings[dragD.i], o = dragD.orig;
  if (!d) return;
  const dp = V.pt(x, y).p - V.pt(dragD.x, dragD.y).p, di = (x - dragD.x) / V.step;
  const mv = q => ({ t: idxToT(tToIdx(q.t) + di), p: q.p + dp });
  if (d.type === 'hline') d.p = o.p + dp;
  else if (dragD.h === 'a') d.a = V.pt(x, y);
  else if (dragD.h === 'b') d.b = V.pt(x, y);
  else { d.a = mv(o.a); d.b = mv(o.b); }
  changed();
});
window.addEventListener('pointerup', () => { if (dragD) { dragD = null; saveDrawings(); } });
$('chart').addEventListener('pointerdown', () => { if (sel >= 0 && tool === 'cursor') { sel = -1; changed(); } });
document.addEventListener('keydown', e => {
  if (/INPUT|SELECT|TEXTAREA/.test(document.activeElement && document.activeElement.tagName)) return;
  if ((e.key === 'Delete' || e.key === 'Backspace') && sel >= 0) { e.preventDefault(); deleteSel(); }
  if (e.key === 'Escape') { sel = -1; setTool('cursor'); }
});
 
// ---------- 설정 대화상자 (지표 설정, 피보나치 설정) ----------
const dlg = $('dlg');
let dlgH = {};
function dlgOpen(title, html, h) {
  $('dlgTitle').textContent = title; $('dlgBody').innerHTML = html; dlgH = h;
  $('dlgSaveDef').hidden = !h.saveDef;
  if (!dlg.open) dlg.showModal();
}
$('dlgOk').addEventListener('click', () => { dlgH.ok && dlgH.ok(); dlgH = {}; dlg.close(); });
$('dlgCancel').addEventListener('click', () => dlg.close());
dlg.addEventListener('close', () => { dlgH.cancel && dlgH.cancel(); dlgH = {}; });
$('dlgReset').addEventListener('click', () => dlgH.reset && dlgH.reset());
$('dlgSaveDef').addEventListener('click', () => dlgH.saveDef && dlgH.saveDef());
$('dlgBody').addEventListener('input', () => dlgH.live && dlgH.live());
$('dlgBody').addEventListener('change', () => dlgH.live && dlgH.live());
$('dlgBody').addEventListener('click', e => dlgH.click && dlgH.click(e));
const num = (v, d) => { const x = parseFloat(v); return isFinite(x) ? x : d; };
 
// 지표 설정: 채널 기간·색·굵기, 배경 기준 채널, SMA
function indForm(d) {
  return `<table class="dt"><thead><tr><th>채널</th><th>기간</th><th>상단 색</th><th>하단 색</th><th>굵기</th></tr></thead><tbody>`
    + [0, 1, 2].map(k => `<tr><td>${k + 1}번</td>
      <td><input type="number" min="2" max="1000" step="1" id="iP${k}" value="${d.p[k]}"></td>
      <td><input type="color" id="iU${k}" value="${esc(d.up[k])}"></td>
      <td><input type="color" id="iL${k}" value="${esc(d.lo[k])}"></td>
      <td><select id="iW${k}">${[1, 2, 3, 4].map(w => `<option ${w === d.w[k] ? 'selected' : ''}>${w}</option>`).join('')}</select></td></tr>`).join('')
    + `</tbody></table>
    <div class="frow"><label>배경색 기준 채널 <select id="iBg">${[0, 1, 2].map(k => `<option value="${k}" ${k === d.bg ? 'selected' : ''}>${k + 1}번 (${d.p[k]})</option>`).join('')}</select></label></div>
    <div class="frow"><label>SMA 기간 <input type="number" min="1" max="1000" id="iSma" value="${d.smaLen}"></label>
    <label>SMA 색 <input type="color" id="iSmaC" value="${esc(d.smaCol)}"></label></div>
    <p class="hint">기간이 길면 '불러올 봉'을 늘려야 앞부분까지 그려집니다.</p>`;
}
function openInd() {
  const before = structuredClone(S.ind);
  const read = () => {
    const d = S.ind;
    for (let k = 0; k < 3; k++) {
      d.p[k] = Math.min(1000, Math.max(2, Math.round(num($('iP' + k).value, d.p[k]))));
      d.up[k] = $('iU' + k).value; d.lo[k] = $('iL' + k).value; d.w[k] = +$('iW' + k).value;
    }
    d.bg = +$('iBg').value;
    d.smaLen = Math.min(1000, Math.max(1, Math.round(num($('iSma').value, d.smaLen))));
    d.smaCol = $('iSmaC').value;
    render();
  };
  dlgOpen('지표 설정', indForm(S.ind), {
    live: read,
    ok: () => { read(); save(); buildToggles(); before.done = 1; },
    cancel: () => { if (!before.done) { S.ind = before; render(); } },
    reset: () => { S.ind = structuredClone(IND_DEF); $('dlgBody').innerHTML = indForm(S.ind); render(); },
  });
}
$('toggles').addEventListener('click', e => { if (e.target.id === 'btnInd') openInd(); });
 
// 피보나치 설정: 레벨 추가·삭제·켜기/끄기·색, 가격/레벨 표시, 배경, 좌우 연장, 뒤집기
function fibForm(F) {
  const ck = (id, on, label) => `<label class="ck"><input type="checkbox" id="${id}" ${on ? 'checked' : ''}> ${label}</label>`;
  return `<table class="dt fibt"><thead><tr><th>표시</th><th>레벨</th><th>색</th><th></th></tr></thead><tbody>`
    + F.levels.map((l, r) => `<tr data-r="${r}">
      <td><input type="checkbox" ${l.on ? 'checked' : ''}></td>
      <td><input type="number" step="0.001" value="${l.v}"></td>
      <td><input type="color" value="${esc(l.c)}"></td>
      <td><button type="button" class="del" data-del="${r}" title="레벨 지우기">✕</button></td></tr>`).join('')
    + `</tbody></table><button type="button" class="add" id="fAdd">+ 레벨 추가</button>
    <div class="frow wrap">${ck('fPrice', F.price, '가격 표시')}${ck('fLabel', F.label, '레벨 표시')}${ck('fFill', F.fill, '배경 채우기')}
    ${ck('fExtL', F.extL, '왼쪽으로 연장')}${ck('fExtR', F.extR, '오른쪽으로 연장')}${ck('fRev', F.rev, '뒤집기 (0과 1 바꾸기)')}</div>`;
}
function openFib(i) {
  const d = i == null ? null : drawings[i];
  let F = d ? fibOf(d) : fibTemplate();
  const before = structuredClone(F);
  const read = () => {
    F.levels = [...$('dlgBody').querySelectorAll('tr[data-r]')].map(tr => {
      const [on, v, c] = tr.querySelectorAll('input');
      return { on:on.checked, v:num(v.value, 0), c:c.value };
    });
    for (const [id, k] of [['fPrice','price'],['fLabel','label'],['fFill','fill'],['fExtL','extL'],['fExtR','extR'],['fRev','rev']]) F[k] = $(id).checked;
    if (d) { d.fib = F; changed(); }
  };
  const redraw = () => { $('dlgBody').innerHTML = fibForm(F); if (d) { d.fib = F; changed(); } };
  let done = false;
  dlgOpen(d ? '피보나치 설정' : '새 피보나치 기본 설정', fibForm(F), {
    live: read,
    click: e => {
      const del = e.target.closest('[data-del]');
      if (del) { read(); F.levels.splice(+del.dataset.del, 1); redraw(); }
      if (e.target.id === 'fAdd') { read(); const mx = Math.max(0, ...F.levels.map(l => l.v)); F.levels.push({ v:+(mx + 0.5).toFixed(3), on:true, c:'#9598a1' }); redraw(); }
    },
    ok: () => { read(); done = true; if (d) saveDrawings(); else try { localStorage.setItem('okxfibdef', JSON.stringify(F)); } catch {} },
    cancel: () => { if (!done && d) { d.fib = before; changed(); } },
    reset: () => { F = structuredClone(FIB_BASE); redraw(); },
    saveDef: () => { read(); try { localStorage.setItem('okxfibdef', JSON.stringify(F)); } catch {} $('dlgSaveDef').textContent = '저장됨 ✓'; setTimeout(() => { $('dlgSaveDef').textContent = '새 피보나치 기본값으로 저장'; }, 1500); },
  });
}
$('dSet').addEventListener('click', () => {
  if (sel >= 0 && drawings[sel] && drawings[sel].type === 'fib') openFib(sel); else openFib(null);
});
 
// 브라우저 탭이 다시 보이면 소켓 상태 점검
document.addEventListener('visibilitychange', () => {
  if (!document.hidden && candles.length && (!ws || ws.readyState > 1)) openWS(gen);
});
 
reload();
}
 