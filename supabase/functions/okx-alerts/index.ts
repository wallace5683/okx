// OKX 추세선·수평선 이탈 알람 서버 (Supabase Edge Function) — 여러 사용자용 · 버전 2026-12-29 v7.7 (10분봉 = 5분봉 2개를 모아서, DC 중심선 돌파 알람 · update-6.sql 필요, 알람 반복 한 번·두 번·매번 · update-5.sql 필요, 단계 알림 조건 상승·하락·자동, 이평 크로스 알람 · update-4.sql 필요, 피보 단계 알림 종료 뒤 나머지 끄기, 피보나치 레벨 + 돈치안 갱신 알람 + 공유)
// - action "check": 1분마다 Cron이 호출 (x-okx-key 필요). 모든 사용자의 알람선을 OKX 시세로 검사하고
//   각자 연결한 텔레그램으로 보냄. 텔레그램 연결 요청(/start 코드)도 이때 처리
// - action "ping" / "test" / "tglink": 로그인한 사용자가 차트 페이지에서 호출
// - action "signal": 로그인한 누구나. 롱·숏·청산 신호를 텔레그램 연결한 사람들에게 보냄 (보낸 사람 받기를 끈 사람은 빼고, 실제 주문 없음)
// 필요한 Secrets: TELEGRAM_TOKEN, ALERT_KEY  (SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY는 자동으로 있음)
import { createClient } from "jsr:@supabase/supabase-js@2";

const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
  auth: { persistSession: false, autoRefreshToken: false },
});
const KEY = Deno.env.get("ALERT_KEY") ?? "";
const TG_TOKEN = Deno.env.get("TELEGRAM_TOKEN") ?? "";
const OKX = "https://www.okx.com";
const BAR: Record<string, string> = { "1m": "1m", "3m": "3m", "5m": "5m", "10m": "5m", "15m": "15m", "30m": "30m", "1H": "1H", "2H": "2H", "4H": "4H", "6H": "6Hutc", "12H": "12Hutc", "1D": "1Dutc", "2D": "2Dutc", "3D": "3Dutc", "1W": "1Wutc", "1M": "1Mutc" };
const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-okx-key",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (b: unknown, status = 200) =>
  new Response(JSON.stringify(b), { status, headers: { ...CORS, "Content-Type": "application/json" } });

type Row = {
  user_id: string; id: string; inst: string; kind: string; a_t: number | null; a_p: number | null;
  b_t: number | null; b_p: number | null; p: number | null; ext_r: boolean; dir: string; basis: string;
  tf: string | null; repeat: string; memo: string; enabled: boolean; fires?: number | null;
  last_side: number | null; last_bar: number | null; last_fired: string | null; updated_at: string | null;
  label: string | null; dc_p: number | null; dc_side: string | null; shared?: boolean | null;
};

const fmt = (v: number) => (v >= 1000 ? v.toFixed(1) : v >= 1 ? v.toFixed(3) : v.toPrecision(4));
const kst = () => new Date().toLocaleString("ko-KR", { timeZone: "Asia/Seoul", hour12: false });

// ---------- 텔레그램 ----------
async function tgApi(method: string, body: unknown) {
  const r = await fetch(`https://api.telegram.org/bot${TG_TOKEN}/${method}`, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
  });
  return await r.json();
}
async function tgSend(chat: number | string | null | undefined, text: string): Promise<string> {
  if (!TG_TOKEN) return "서버에 TELEGRAM_TOKEN 없음";
  if (!chat) return "텔레그램 미연결";
  try {
    const j = await tgApi("sendMessage", { chat_id: chat, text });
    return j.ok ? "보냄" : "오류: " + (j.description ?? "");
  } catch (e) { return "실패: " + String(e); }
}
// 봇에게 온 메시지 처리: "/start 코드" → 그 코드를 만든 사용자와 이 채팅을 연결, "/stop" → 연결 끊기
async function pollTelegram(): Promise<number> {
  if (!TG_TOKEN) return 0;
  const { data: st } = await sb.from("app_state").select("v").eq("k", "tg_offset").maybeSingle();
  const offset = st ? Number(st.v) : 0;
  const j = await tgApi("getUpdates", { offset, timeout: 0, allowed_updates: ["message"] });
  if (!j.ok) return 0;
  let next = offset, linked = 0;
  for (const u of j.result ?? []) {
    next = Math.max(next, u.update_id + 1);
    const m = u.message;
    if (!m?.text || m.chat?.type !== "private") continue;
    const t = String(m.text).trim();
    const code = t.match(/^\/start(?:@\w+)?\s+([A-Za-z0-9_-]{8,64})$/)?.[1];
    if (code) {
      const { data: link } = await sb.from("tg_links").select("user_id, code_at").eq("code", code).maybeSingle();
      const fresh = link?.code_at && Date.now() - Date.parse(link.code_at) < 15 * 60_000;
      if (link && fresh) {
        await sb.from("tg_links").update({
          chat_id: m.chat.id, tg_name: m.from?.username ? "@" + m.from.username : (m.from?.first_name ?? ""),
          code: null, linked_at: new Date().toISOString(),
        }).eq("user_id", link.user_id);
        await tgSend(m.chat.id, "✅ 연결됐어요. 이제 차트에서 만든 알람이 여기로 옵니다.\n끊으려면 /stop 을 보내세요.");
        linked++;
      } else {
        await tgSend(m.chat.id, "연결 코드가 맞지 않거나 15분이 지났어요. 차트 페이지에서 '텔레그램 연결'을 다시 눌러 주세요.");
      }
    } else if (/^\/stop/.test(t)) {
      await sb.from("tg_links").update({ chat_id: null, linked_at: null }).eq("chat_id", m.chat.id);
      await tgSend(m.chat.id, "알람 연결을 끊었어요. 다시 받으려면 차트 페이지에서 '텔레그램 연결'을 눌러 주세요.");
    } else if (/^\/start/.test(t)) {
      await tgSend(m.chat.id, "차트 페이지에 로그인한 뒤 설정 ▾ → 알람·텔레그램 → '텔레그램 연결'로 들어와 주세요.");
    }
  }
  if (next !== offset) await sb.from("app_state").upsert({ k: "tg_offset", v: String(next) });
  return linked;
}

// ---------- OKX ----------
async function okx(path: string) {
  const r = await fetch(OKX + path);
  const j = await r.json();
  if (j.code !== "0") throw new Error(`OKX ${j.code} ${j.msg}`);
  return j.data;
}
// 시각 t에서 선의 가격 (선 범위 밖이면 null). 코인은 24시간 거래라 시간에 비례해 계산
function lineAt(r: Row, t: number): number | null {
  if (r.kind === "hline" || r.kind === "fib") return r.p;
  if (r.a_t == null || r.b_t == null || r.a_p == null || r.b_p == null || r.a_t === r.b_t) return null;
  const lo = Math.min(r.a_t, r.b_t), hi = Math.max(r.a_t, r.b_t);
  if (t < lo) return null;
  if (t > hi && !r.ext_r) return null;
  return r.a_p + (r.b_p - r.a_p) * (t - r.a_t) / (r.b_t - r.a_t);
}

// 울린 뒤 끄기: 한 번 = 바로, 두 번 = 두 번째에, 매번 = 안 끔 (fires 칸은 update-5.sql 이후에만 있음)
function offAfter(r: Row, upd: Record<string, unknown>) {
  const n = (r.fires ?? 0) + 1;
  if ("fires" in r) upd.fires = n;
  if (r.repeat === "every") return;
  if (r.repeat === "twice" && n < 2 && "fires" in r) return;
  upd.enabled = false;
}

// OKX에 없는 시간봉: 작은 봉 k개를 모음 (새 봉부터인 목록 → 새 봉부터인 목록, 덜 모인 봉은 마감 아님)
const VBAR: Record<string, [number, number]> = { "10m": [2, 600_000] };
function aggBars(d: string[][], k: number, ms: number): string[][] {
  const m = new Map<number, { o: string; h: number; l: number; c: string; v: number; x: boolean; n: number; first: number }>();
  for (const a of [...d].reverse()) {                         // 옛 봉부터
    const t = Math.floor(+a[0] / ms) * ms, b = m.get(t);
    if (!b) m.set(t, { o: a[1], h: +a[2], l: +a[3], c: a[4], v: +a[5], x: a[8] === "1", n: 1, first: +a[0] });
    else { b.h = Math.max(b.h, +a[2]); b.l = Math.min(b.l, +a[3]); b.c = a[4]; b.v += +a[5]; b.x = b.x && a[8] === "1"; b.n++; }
  }
  return [...m.entries()].filter(([t, b]) => b.first === t)  // 앞부분이 잘린 봉은 버림
    .map(([t, b]) => [String(t), b.o, String(b.h), String(b.l), b.c, String(b.v), "", "", b.x && b.n >= k ? "1" : "0"]).reverse();
}
// 최근 봉 need개 (새 봉부터). candles는 한 번에 300개까지라 나눠서 받음
async function candlesN(inst: string, tf: string, need: number): Promise<string[][]> {
  const vb = VBAR[tf];
  if (vb) return aggBars(await candlesBase(inst, tf, need * vb[0] + vb[0]), vb[0], vb[1]).slice(0, need);
  return candlesBase(inst, tf, need);
}
async function candlesBase(inst: string, tf: string, need: number): Promise<string[][]> {
  const out: string[][] = []; let after = "", hist = false;
  while (out.length < need) {
    const lim = Math.min(hist ? 100 : 300, need - out.length);     // candles는 최근 1440봉까지, 그보다 옛날은 history-candles
    const d = await okx(`/api/v5/market/${hist ? "history-candles" : "candles"}?instId=${encodeURIComponent(inst)}&bar=${BAR[tf] ?? "1H"}&limit=${lim}` + (after ? `&after=${after}` : ""));
    if (!d.length) { if (!hist && after) { hist = true; continue; } break; }
    out.push(...d); after = d[d.length - 1][0];
    if (d.length < lim) { if (hist) break; hist = true; }
  }
  return out;
}

// 돈치안 갱신: 지금 봉(또는 마지막 마감 봉)의 고가가 이전 N봉 최고가를 넘으면 상단 갱신, 저가가 이전 N봉 최저가 아래면 하단 갱신
async function checkDc(rows: Row[], chatOf: Map<string, number>, errors: string[], sctx: ShareCtx | null) {
  const need = new Map<string, number>();
  for (const r of rows) { const k = r.inst + "|" + r.tf; need.set(k, Math.max(need.get(k) ?? 0, Math.min(1000, r.dc_p ?? 0) + 3)); }
  const bars = new Map<string, string[][]>();
  for (const [k, n] of need) {
    const [inst, tf] = k.split("|");
    try { bars.set(k, await candlesN(inst, tf, n)); } catch (e) { if (errors.length < 5) errors.push(k + ": " + String(e)); }
  }
  let fired = 0;
  for (const r of rows) {
    const arr = bars.get(r.inst + "|" + r.tf), p = r.dc_p ?? 0;
    if (!arr || p < 1) continue;
    const i0 = r.basis === "close" ? arr.findIndex((a) => a[8] === "1") : 0;
    if (i0 < 0) continue;
    if (r.dc_side === "mid") {                       // 중심선 돌파: (N봉 최고 + 최저) / 2 를 종가가 넘을 때 (dir up = 위로, down = 아래로, any = 둘 다)
      const win = arr.slice(i0, i0 + p); if (win.length < p) continue;
      const m = (Math.max(...win.map((a) => +a[2])) + Math.min(...win.map((a) => +a[3]))) / 2, c = +arr[i0][4], t = +arr[i0][0];
      const side = c > m ? 1 : c < m ? -1 : 0, upd: Record<string, unknown> = {};
      if (side && r.last_side == null) upd.last_side = side;
      else if (side && r.last_side && side !== r.last_side) {
        upd.last_side = side;
        const up = side > 0;
        if ((r.dir !== "down" || !up) && (r.dir !== "up" || up) && r.last_bar !== t) {
          const title = `${r.inst} ${r.tf} DC ${p} 중심선 ${up ? "상향 돌파" : "하향 이탈"}`;
          const text = `${r.inst} ${r.tf} DC ${p} 중심선${r.basis === "close" ? " (봉 마감 기준)" : ""}\n${up ? "위로 돌파 🟢⬆" : "아래로 이탈 🔴⬇"}\n`
            + (r.memo ? `💬 ${r.memo}\n` : "") + `종가 ${fmt(c)} / 중심선 ${fmt(m)}\n시각 ${kst()}`;
          const res = await tgSend(chatOf.get(r.user_id), text);
          await fanout(sctx, r, text);
          await sb.from("alert_log").insert({ user_id: r.user_id, inst: r.inst, msg: title, result: res });
          upd.last_bar = t; upd.last_fired = new Date().toISOString();
          offAfter(r, upd);
          fired++;
        }
      }
      if (Object.keys(upd).length) await sb.from("alert_lines").update(upd).eq("user_id", r.user_id).eq("id", r.id);
      continue;
    }
    const prevs = arr.slice(i0 + 1, i0 + 1 + p);
    if (prevs.length < p) continue;
    const cur = arr[i0], t = +cur[0];
    const hh = Math.max(...prevs.map((a) => +a[2])), ll = Math.min(...prevs.map((a) => +a[3]));
    const newH = r.dc_side !== "ll" && +cur[2] > hh, newL = r.dc_side !== "hh" && +cur[3] < ll;
    const upd: Record<string, unknown> = {};
    if (r.last_side == null) {                       // 처음 보는 알람: 만들기 전에 이미 갱신된 봉은 건너뜀
      upd.last_side = 0; if (newH || newL) upd.last_bar = t;
    } else if ((newH || newL) && r.last_bar !== t) {
      const what = [newH ? "상단 갱신 (신고가)" : "", newL ? "하단 갱신 (신저가)" : ""].filter(Boolean).join(" · ");
      const title = `${r.inst} ${r.tf} DC ${p} ${what}`;
      // 상단 갱신 🟢⬆ / 하단 갱신 🔴⬇ 이 한눈에 보이게
      const text = `${r.inst} ${r.tf} DC ${p}${r.basis === "close" ? " (봉 마감 기준)" : ""}\n`
        + (newH ? `상단 갱신 🟢⬆(신고가)\n고가 ${fmt(+cur[2])} / 이전 ${p}봉 최고 ${fmt(hh)}\n` : "")
        + (newL ? `하단 갱신 🔴⬇(신저가)\n저가 ${fmt(+cur[3])} / 이전 ${p}봉 최저 ${fmt(ll)}\n` : "")
        + (r.memo ? `메모: ${r.memo}\n` : "") + `시각 ${kst()}`;
      const res = await tgSend(chatOf.get(r.user_id), text);
      await fanout(sctx, r, text);
      await sb.from("alert_log").insert({ user_id: r.user_id, inst: r.inst, msg: title, result: res });
      upd.last_bar = t; upd.last_fired = new Date().toISOString();
      offAfter(r, upd);
      fired++;
    }
    if (Object.keys(upd).length) await sb.from("alert_lines").update(upd).eq("user_id", r.user_id).eq("id", r.id);
  }
  return fired;
}

// 이평 크로스: 마감된 봉 기준으로 짧은 SMA(dc_p)와 긴 SMA(p)가 교차하면 한 번 (dir up = 골든, down = 데드, any = 둘 다)
async function checkMa(rows: Row[], chatOf: Map<string, number>, errors: string[], sctx: ShareCtx | null) {
  const need = new Map<string, number>();
  for (const r of rows) { const k = r.inst + "|" + r.tf; need.set(k, Math.max(need.get(k) ?? 0, Math.min(2000, Math.round(r.p ?? 0)) + 4)); }
  const bars = new Map<string, string[][]>();
  for (const [k, n] of need) {
    const [inst, tf] = k.split("|");
    try { bars.set(k, await candlesN(inst, tf, n)); } catch (e) { if (errors.length < 5) errors.push(k + ": " + String(e)); }
  }
  const sma = (a: string[][], from: number, n: number) => { let s = 0; for (let i = from; i < from + n; i++) s += +a[i][4]; return s / n; };
  let fired = 0;
  for (const r of rows) {
    const arr = bars.get(r.inst + "|" + r.tf), f = r.dc_p ?? 0, sl = Math.round(r.p ?? 0);
    if (!arr || f < 1 || sl <= f) continue;
    const i0 = arr.findIndex((a) => a[8] === "1");     // 마지막 마감 봉 (새 봉부터)
    if (i0 < 0 || arr.length < i0 + sl + 1) continue;
    const t = +arr[i0][0];
    const d0 = sma(arr, i0, f) - sma(arr, i0, sl), d1 = sma(arr, i0 + 1, f) - sma(arr, i0 + 1, sl);
    const gold = d1 <= 0 && d0 > 0, dead = d1 >= 0 && d0 < 0;
    const hit = (gold && r.dir !== "down") || (dead && r.dir !== "up");
    const upd: Record<string, unknown> = {};
    if (r.last_side == null) { upd.last_side = 0; upd.last_bar = t; }      // 처음 보는 알람: 만들기 전 봉은 건너뜀
    else if (hit && r.last_bar !== t) {
      const what = gold ? "골든크로스 🟢⬆" : "데드크로스 🔴⬇";
      const title = `${r.inst} ${r.tf} SMA ${f}/${sl} ${gold ? "골든크로스" : "데드크로스"}`;
      const text = `${r.inst} ${r.tf} SMA ${f} / ${sl} (봉 마감 기준)\n${what}\n` + (r.memo ? `💬 ${r.memo}\n` : "")
        + `SMA ${f} ${fmt(sma(arr, i0, f))} / SMA ${sl} ${fmt(sma(arr, i0, sl))}\n종가 ${fmt(+arr[i0][4])}\n시각 ${kst()}`;
      const res = await tgSend(chatOf.get(r.user_id), text);
      await fanout(sctx, r, text);
      await sb.from("alert_log").insert({ user_id: r.user_id, inst: r.inst, msg: title, result: res });
      upd.last_bar = t; upd.last_fired = new Date().toISOString();
      offAfter(r, upd);
      fired++;
    } else if (r.last_bar !== t) upd.last_bar = t;
    if (Object.keys(upd).length) await sb.from("alert_lines").update(upd).eq("user_id", r.user_id).eq("id", r.id);
  }
  return fired;
}

// 공유한 알람: 보낸 사람의 알람을 받기로 한 다른 사람들에게도 보냄
type ShareCtx = { chats: { user_id: string; chat_id: number }[]; off: Set<string>; names: Map<string, string> };
async function shareCtx(rows: Row[]): Promise<ShareCtx | null> {
  if (!rows.some((r) => r.shared)) return null;
  try {
    const { data: links } = await sb.from("tg_links").select("user_id, chat_id").not("chat_id", "is", null);
    const { data: offs } = await sb.from("share_prefs").select("user_id, sender_id").eq("alert", false);
    const { data: ps } = await sb.from("profiles").select("user_id, name");
    return { chats: (links ?? []) as ShareCtx["chats"], off: new Set((offs ?? []).map((o) => o.sender_id + ":" + o.user_id)),
      names: new Map((ps ?? []).map((p) => [p.user_id, p.name])) };
  } catch { return null; }
}
async function fanout(ctx: ShareCtx | null, r: Row, text: string) {
  if (!ctx || !r.shared) return;
  const who = ctx.names.get(r.user_id) || "다른 사람";
  const to = [...new Set(ctx.chats.filter((l) => l.user_id !== r.user_id && !ctx.off.has(r.user_id + ":" + l.user_id)).map((l) => l.chat_id))];
  await Promise.all(to.map((c) => tgSend(c, `[공유 알람 · ${who}]\n` + text)));
}

async function check() {
  const { data, error } = await sb.from("alert_lines").select("*").eq("enabled", true).limit(5000);
  if (error) throw error;
  const rows = (data ?? []) as Row[];
  if (!rows.length) return { checked: 0, fired: 0 };
  const users = [...new Set(rows.map((r) => r.user_id))];
  const { data: links } = await sb.from("tg_links").select("user_id, chat_id").in("user_id", users).not("chat_id", "is", null);
  const chatOf = new Map((links ?? []).map((l) => [l.user_id, l.chat_id]));
  const errors: string[] = [];
  const sctx = await shareCtx(rows);
  const dcFired = await checkDc(rows.filter((r) => r.kind === "dc"), chatOf, errors, sctx);
  const maFired = await checkMa(rows.filter((r) => r.kind === "ma"), chatOf, errors, sctx);
  const lineRows = rows.filter((r) => r.kind !== "dc" && r.kind !== "ma");

  // 종목별 현재가, 종목·시간 단위별 마지막 마감 봉 (같은 종목은 한 번만 물어봄)
  // 실시간 기준: 지금 가격 + 지난 검사 이후의 1분봉 고가·저가 (1분 사이에 잠깐 뚫고 돌아온 것도 잡기 위해)
  const price = new Map<string, { t: number; c: number; ks: { t: number; o: number; h: number; l: number }[] }>();
  const bars = new Map<string, { t: number; c: number }>();
  for (const r of lineRows) {
    try {
      if (r.basis === "close") {
        const k = r.inst + "|" + r.tf;
        if (!bars.has(k)) {
          const d = VBAR[r.tf ?? ""] ? await candlesN(r.inst, r.tf!, 3) : await okx(`/api/v5/market/candles?instId=${encodeURIComponent(r.inst)}&bar=${BAR[r.tf ?? "1H"] ?? "1H"}&limit=3`);
          const c = d.find((a: string[]) => a[8] === "1");           // 가장 최근 마감 봉
          if (c) bars.set(k, { t: +c[0], c: +c[4] });
        }
      } else if (!price.has(r.inst)) {
        const d = await okx(`/api/v5/market/candles?instId=${encodeURIComponent(r.inst)}&bar=1m&limit=3`);
        if (d.length) price.set(r.inst, { t: Date.now(), c: +d[0][4], ks: d.map((a: string[]) => ({ t: +a[0], o: +a[1], h: +a[2], l: +a[3] })) });
      }
    } catch (e) { if (errors.length < 5) errors.push(r.inst + ": " + String(e)); }
  }

  let fired = dcFired + maFired;
  for (const r of lineRows) {
    const q = r.basis === "close" ? bars.get(r.inst + "|" + r.tf) : price.get(r.inst);
    if (!q) continue;
    if (r.basis === "close" && r.last_bar === q.t) continue;           // 이미 본 봉
    const l = lineAt(r, q.t);
    if (l == null) continue;
    let prev = r.last_side, since = r.last_bar;
    // 방금 만든(또는 고친) 알람: 저장한 그 분의 시가를 기준으로 삼아, 첫 검사 전에 넘은 것도 잡음
    if (prev == null && r.basis !== "close" && r.updated_at && "ks" in q) {
      const u = Date.parse(r.updated_at), k0 = q.ks.find((k) => k.t <= u && u < k.t + 60_000);
      const l0 = k0 ? lineAt(r, u) : null;
      if (k0 && l0 != null && k0.o !== l0) { prev = k0.o > l0 ? 1 : -1; since = u; }
    }
    const s = q.c > l ? 1 : q.c < l ? -1 : 0;
    // 선을 넘었는지: 지금 가격이 반대쪽이거나, 지난 검사 뒤 1분봉의 저가/고가가 선을 건드렸으면
    let cross = 0, both = false;                                        // both: 뚫었다가 다시 돌아옴 (위·아래 둘 다 일어남)
    if (prev != null && s && s !== prev) cross = s;
    if (!cross && prev != null && r.basis !== "close" && since && "ks" in q) {
      for (const k of q.ks) {
        if (k.t + 60_000 <= since) continue;                         // 지난 검사 전에 끝난 봉
        if (r.last_fired && Date.parse(r.last_fired) >= k.t) continue;      // 이 봉으로 이미 울림
        const lk = lineAt(r, Math.min(k.t + 30_000, q.t));
        if (lk == null) continue;
        if (prev === 1 && k.l < lk) { cross = -1; both = true; }
        if (prev === -1 && k.h > lk) { cross = 1; both = true; }
      }
    }
    // 아래로 뚫었다가 돌아오면 '위로 돌파'도 일어난 것 (반대도 마찬가지): 방향을 정한 알람이면 그 방향으로 울림
    if (both && ((r.dir === "up" && cross < 0) || (r.dir === "down" && cross > 0))) cross = -cross;
    const upd: Record<string, unknown> = { last_side: s || prev, last_bar: q.t };
    if (!upd.last_side) { await sb.from("alert_lines").update(upd).eq("user_id", r.user_id).eq("id", r.id); continue; }
    if (cross) {
      const up = cross > 0;
      const okDir = r.dir === "any" || (r.dir === "up" && up) || (r.dir === "down" && !up);
      const cool = r.repeat === "every" && r.last_fired && Date.now() - Date.parse(r.last_fired) < 60_000;
      if (okDir && !cool) {
        const what = r.label || (r.kind === "hline" ? "수평선" : r.kind === "fib" ? "피보나치" : "추세선");
        const title = `${r.inst} ${what} ${up ? "위로 돌파" : "아래로 이탈"}`;
        const brief = both ? "\n(1분 안에 선을 넘었다가 돌아옴)" : "";
        const text = `${r.inst}${r.tf ? " " + r.tf : ""} ${what}${r.basis === "close" ? " (봉 마감 기준)" : ""}\n${up ? "위로 돌파 🟢⬆" : "아래로 이탈 🔴⬇"}\n가격 ${fmt(q.c)} / 선 ${fmt(l)}${brief}`
          + (r.memo ? `\n메모: ${r.memo}` : "") + `\n시각 ${kst()}`;
        const res = await tgSend(chatOf.get(r.user_id), text);
        await fanout(sctx, r, text);
        await sb.from("alert_log").insert({ user_id: r.user_id, inst: r.inst, msg: title + " · " + fmt(q.c), result: res });
        upd.last_fired = new Date().toISOString();
        offAfter(r, upd);
        fired++;
        const caf = /^(.*)~c(?:x|r[touda]e[^~]*)$/.exec(r.id);        // 피보 단계 알림: "종료" 단계가 울리면 남은 단계 알림을 끔
        if (caf) await sb.from("alert_lines").update({ enabled: false }).eq("user_id", r.user_id).like("id", caf[1] + "~c%");
      }
    }
    await sb.from("alert_lines").update(upd).eq("user_id", r.user_id).eq("id", r.id);
  }
  return { checked: rows.length, fired, errors };
}

// 페이지에서 보낸 로그인 토큰으로 사용자 확인
async function userOf(req: Request) {
  const tok = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
  if (!tok) return null;
  const { data, error } = await sb.auth.getUser(tok);
  return error ? null : data.user;
}
async function linkOf(uid: string) {
  const { data } = await sb.from("tg_links").select("chat_id, tg_name").eq("user_id", uid).maybeSingle();
  return data;
}

// 로그인할 수 있는 사람(가입자) 모두를 공유 목록(profiles)에 올림. 아직 사이트에 안 들어온 사람도 보이게
async function syncPeople() {
  const { data, error } = await sb.auth.admin.listUsers({ page: 1, perPage: 200 });
  if (error) return { error: String(error.message ?? error) };
  const { data: have } = await sb.from("profiles").select("user_id");
  const got = new Set((have ?? []).map((p) => p.user_id));
  const add = (data?.users ?? []).filter((u) => !got.has(u.id)).map((u) => {
    const m = (u.user_metadata ?? {}) as Record<string, unknown>;
    return { user_id: u.id, name: String(m.name || m.full_name || (u.email ?? "").split("@")[0] || "이름 없음").slice(0, 40) };
  });
  if (add.length) await sb.from("profiles").upsert(add, { onConflict: "user_id", ignoreDuplicates: true });
  return { users: data?.users?.length ?? 0, added: add.length };
}

// ---------- 롱·숏·청산 신호 (누구나 → 받기를 켜 둔 사람들) ----------
async function signal(user: { id: string; email?: string; user_metadata?: Record<string, unknown> }, b: Record<string, unknown>): Promise<[unknown, number]> {
  const side = b.side === "buy" || b.side === "sell" || b.side === "close" ? b.side : null;
  const inst = String(b.inst ?? "").toUpperCase();
  const tf = String(b.tf ?? "");
  if (!side || !/^[A-Z0-9]{1,15}(-[A-Z0-9]{1,15}){1,3}$/.test(inst)) return [{ error: "신호 내용이 올바르지 않습니다" }, 400];
  const memo = String(b.memo ?? "").slice(0, 200);
  const num = (v: unknown) => (v === "" || v == null ? null : Number(v));
  const target = num(b.target), sl = num(b.sl), tp = num(b.tp);
  for (const v of [target, sl, tp]) if (v != null && !(isFinite(v) && v > 0)) return [{ error: "가격이 올바르지 않습니다" }, 400];
  const levN = num(b.lev), lev = levN != null && isFinite(levN) ? Math.round(levN) : null;
  if (lev != null && !(lev >= 1 && lev <= 125)) return [{ error: "레버리지는 1~125배로 적어 주세요" }, 400];
  const pos = side === "close" ? (["long", "short", "all"].includes(String(b.pos)) ? String(b.pos) : "all") : null;
  // 같은 신호를 실수로 두 번 누른 것 막기 (15초 안에 같은 종목·같은 방향)
  const since = new Date(Date.now() - 15000).toISOString();
  const { count: dup } = await sb.from("signals").select("id", { count: "exact", head: true })
    .eq("user_id", user.id).eq("inst", inst).eq("side", side).gte("at", since);
  if (dup) return [{ error: "방금 같은 신호를 보냈습니다. 15초 뒤에 다시 보낼 수 있어요" }, 429];
  let price: number | null = null;
  try { price = +(await okx(`/api/v5/market/ticker?instId=${inst}`))[0].last; } catch { price = null; }
  const { data: links } = await sb.from("tg_links").select("user_id, chat_id").not("chat_id", "is", null);
  const { data: offs } = await sb.from("share_prefs").select("user_id").eq("sender_id", user.id).eq("tg", false);
  const off = new Set((offs ?? []).map((o) => o.user_id));
  const chats = [...new Set((links ?? []).filter((l) => !off.has(l.user_id)).map((l) => l.chat_id))];
  const { data: prof } = await sb.from("profiles").select("name").eq("user_id", user.id).maybeSingle();
  const meta = user.user_metadata ?? {};
  const who = String(prof?.name || meta.name || meta.full_name || (user.email ?? "").split("@")[0] || "누군가").slice(0, 40);
  const posName: Record<string, string> = { long: "롱 포지션", short: "숏 포지션", all: "전체 포지션" };
  const head = side === "buy" ? "🟢 롱 진입 신호" : side === "sell" ? "🔴 숏 진입 신호" : `⚪ 청산 신호 (${posName[pos ?? "all"]})`;
  const pct = (v: number) => (price && isFinite(price) ? ` (현재가 대비 ${v >= price ? "+" : ""}${((v - price) / price * 100).toFixed(2)}%)` : "");
  const base = target ?? (price && isFinite(price) ? price : null), dir = side === "sell" ? -1 : 1;
  const pnl = (v: number) => {                 // 진입가 대비 손익 % (롱·숏 방향 반영), 레버리지면 곱한 값도
    if (!base) return "";
    const x = (v - base) / base * 100 * dir, s = (n: number, d: number) => (n >= 0 ? "+" : "") + n.toFixed(d) + "%";
    return ` (손익 ${s(x, 2)}${lev && lev > 1 ? `, ${lev}배 ${s(x * lev, 1)}` : ""})`;
  };
  const text = [
    `${head}  ${inst}${BAR[tf] ? ` (${tf})` : ""}`,
    `보낸 사람: ${who}`,
    `현재가: ${price != null && isFinite(price) ? fmt(price) : "확인 실패"}`,
    side === "close" ? (target != null ? `청산가: ${fmt(target)}${pct(target)}` : "청산가: 현재가 (시장가)")
      : target != null ? `진입가: ${fmt(target)}${pct(target)}` : "진입가: 현재가 (시장가)",
    side !== "close" && lev ? `레버리지: ${lev}배` : "",
    side !== "close" && sl != null ? `손절가: ${fmt(sl)}${pnl(sl)}` : "",
    side !== "close" && tp != null ? `익절가: ${fmt(tp)}${pnl(tp)}` : "",
    memo ? `메모: ${memo}` : "",
    `시각: ${kst()}`,
    "※ 신호 공유. 받기/끄기: 차트→설정→공유 설정",
  ].filter(Boolean).join("\n");
  const res = await Promise.all(chats.map((c) => tgSend(c, text)));
  const sent = res.filter((r) => r === "보냄").length;
  const row = { user_id: user.id, inst, tf: BAR[tf] ? tf : null, side, price, target, memo, sent, total: chats.length };
  const { error: insErr } = await sb.from("signals").insert({ ...row, sl: side === "close" ? null : sl, tp: side === "close" ? null : tp, lev: side === "close" ? null : lev, pos });
  if (insErr && side !== "close") await sb.from("signals").insert(row);   // update-3.sql 최신을 아직 안 돌린 경우
  return [{ ok: true, sent, total: chats.length, price }, 200];
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  try {
    const b = await req.json().catch(() => ({}));
    if (b.action === "check") {
      if (!KEY || req.headers.get("x-okx-key") !== KEY) return json({ error: "알람 키가 맞지 않습니다" }, 401);
      let linked = 0; try { linked = await pollTelegram(); } catch { /* 텔레그램 오류여도 검사는 계속 */ }
      return json({ ...(await check()), linked });
    }
    const user = await userOf(req);
    if (!user) return json({ error: "로그인이 필요합니다" }, 401);
    switch (b.action) {
      case "ping": {
        const { count } = await sb.from("alert_lines").select("id", { count: "exact", head: true }).eq("user_id", user.id).eq("enabled", true);
        let okxOk = true; try { await okx("/api/v5/market/ticker?instId=BTC-USDT-SWAP"); } catch { okxOk = false; }
        const link = await linkOf(user.id);
        return json({ ok: true, lines: count ?? 0, bot: !!TG_TOKEN, linked: !!link?.chat_id, name: link?.tg_name ?? "", okx: okxOk });
      }
      case "test": {
        const link = await linkOf(user.id);
        return json({ result: await tgSend(link?.chat_id, `[OKX 알람] 테스트 메시지입니다. ${kst()}`) });
      }
      case "tglink": {                       // 연결 버튼을 누른 뒤 페이지가 몇 초마다 물어봄
        try { await pollTelegram(); } catch { /* 무시 */ }
        const link = await linkOf(user.id);
        return json({ linked: !!link?.chat_id, name: link?.tg_name ?? "" });
      }
      case "signal": return json(...(await signal(user, b)));
      case "people": return json(await syncPeople());
      default: return json({ error: "알 수 없는 요청" }, 400);
    }
  } catch (e) {
    return json({ error: String(e) }, 500);
  }
});
