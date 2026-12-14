-- 업데이트 4 (2026-12-15): 이평 크로스 알람 (예: 1분봉 SMA 200/800 골든·데드크로스)
-- Supabase → SQL Editor → New query에 전부 붙여 넣고 Run. 한 번만 실행하면 됩니다 (다시 실행해도 괜찮음).
-- 이평 크로스 알람은 kind 'ma', 짧은 이평 기간은 dc_p, 긴 이평 기간은 p 칸에 저장됩니다.
alter table public.alert_lines drop constraint if exists alert_lines_kind_check;
alter table public.alert_lines add constraint alert_lines_kind_check check (kind in ('trend','hline','fib','dc','ma'));
