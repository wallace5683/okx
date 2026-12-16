-- 업데이트 6 (2026-12-17): DC 중심선 돌파 알람
-- Supabase → SQL Editor → New query에 전부 붙여 넣고 Run. 한 번만 실행하면 됩니다 (다시 실행해도 괜찮음).
alter table public.alert_lines drop constraint if exists alert_lines_dc_side_check;
alter table public.alert_lines add constraint alert_lines_dc_side_check check (dc_side in ('hh','ll','both','mid'));
