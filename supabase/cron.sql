-- 1분마다 okx-alerts 함수를 실행 (Supabase → SQL Editor에 붙여 넣고 Run)
-- 아래 두 곳을 바꾸세요:
--   YOUR_PROJECT_REF : 프로젝트 주소의 앞부분 (https://abcd1234.supabase.co 라면 abcd1234)
--   YOUR_ALERT_KEY   : 함수 Secrets에 넣은 ALERT_KEY 값 (이 파일은 GitHub에 올릴 때 바꾸기 전 원본으로 두세요)
create extension if not exists pg_cron;
create extension if not exists pg_net;

select cron.schedule(
  'okx-alerts-every-minute',
  '* * * * *',
  $$
  select net.http_post(
    url := 'https://yumzhqaqiilfjpaikchv.supabase.co/functions/v1/okx-alerts',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-okx-key', 'lSYQmz9DOpXFr7faHNjbKAtWU04ZovPg1C8snVLG'),
    body := '{"action":"check"}'::jsonb,
    timeout_milliseconds := 20000
  );
  $$
);

-- 멈추고 싶을 때:  select cron.unschedule('okx-alerts-every-minute');
