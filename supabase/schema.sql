-- OKX 차트: 여러 사용자용 표 (Supabase → SQL Editor → New query에 전부 붙여 넣고 Run)
-- 새 프로젝트에서 한 번 실행하면 됩니다. 다시 실행해도 표와 데이터는 지워지지 않습니다.
-- 각 사용자는 자기 데이터만 보고 고칠 수 있습니다 (RLS). 1분 검사 서버만 전체를 봅니다.

-- 1) 사용자별 설정 (종목, 시간 단위, 지표, 피보나치 기본값)
create table if not exists public.user_settings (
  user_id    uuid primary key default auth.uid() references auth.users on delete cascade,
  data       jsonb not null default '{}'::jsonb,
  updated_at timestamptz default now()
);

-- 2) 사용자별·종목별 그림 (추세선, 수평선, 피보나치)
create table if not exists public.drawings (
  user_id    uuid not null default auth.uid() references auth.users on delete cascade,
  inst       text not null,
  items      jsonb not null default '[]'::jsonb,
  updated_at timestamptz default now(),
  primary key (user_id, inst)
);

-- 3) 알람선 (서버가 1분마다 검사)
create table if not exists public.alert_lines (
  user_id    uuid not null default auth.uid() references auth.users on delete cascade,
  id         text not null,
  inst       text not null,                     -- 종목 예: BTC-USDT-SWAP
  kind       text not null check (kind in ('trend','hline')),
  a_t bigint, a_p double precision,             -- 추세선 시작점 (시각 ms, 가격)
  b_t bigint, b_p double precision,             -- 추세선 끝점
  p   double precision,                         -- 수평선 가격
  ext_r      boolean default false,             -- 추세선 오른쪽 연장
  dir        text default 'any' check (dir in ('any','up','down')),
  basis      text default 'price' check (basis in ('price','close')),
  tf         text,                              -- 봉 마감 기준일 때 시간 단위
  repeat     text default 'once' check (repeat in ('once','every')),
  memo       text default '' check (char_length(memo) <= 80),
  enabled    boolean default true,
  last_side  smallint,                          -- 직전 검사 때 가격이 선의 위(1)/아래(-1)
  last_bar   bigint,                            -- 봉 마감 기준: 마지막으로 본 봉
  last_fired timestamptz,
  updated_at timestamptz default now(),
  primary key (user_id, id)
);
create index if not exists alert_lines_enabled on public.alert_lines (enabled) where enabled;

-- 4) 알람 기록
create table if not exists public.alert_log (
  id      bigserial primary key,
  user_id uuid references auth.users on delete cascade,
  at      timestamptz default now(),
  inst text, msg text, result text
);
create index if not exists alert_log_user on public.alert_log (user_id, id desc);

-- 5) 사용자별 텔레그램 연결 (봇은 하나, 받는 사람은 각자)
create table if not exists public.tg_links (
  user_id   uuid primary key default auth.uid() references auth.users on delete cascade,
  code      text unique,                        -- 연결용 일회용 코드
  code_at   timestamptz,
  chat_id   bigint,
  tg_name   text,
  linked_at timestamptz
);

-- 6) 서버 내부용 (텔레그램 메시지 읽은 위치)
create table if not exists public.app_state (k text primary key, v text);

-- ---------- 자동 처리 ----------
-- 선 위치나 조건이 바뀌거나 알람을 다시 켜면, 이전 위/아래 기록을 지워 처음부터 다시 봄
create or replace function public.alert_lines_touch() returns trigger language plpgsql as $$
begin
  if tg_op = 'INSERT' then
    if (select count(*) from public.alert_lines where user_id = new.user_id) >= 300 then
      raise exception '알람선은 한 사람당 300개까지입니다';
    end if;
  elsif (new.inst, new.kind, new.a_t, new.a_p, new.b_t, new.b_p, new.p, new.ext_r, new.basis, new.tf)
        is distinct from (old.inst, old.kind, old.a_t, old.a_p, old.b_t, old.b_p, old.p, old.ext_r, old.basis, old.tf)
     or (new.enabled and not old.enabled) then
    new.last_side := null; new.last_bar := null;
  end if;
  new.updated_at := now();
  return new;
end $$;
drop trigger if exists alert_lines_touch on public.alert_lines;
create trigger alert_lines_touch before insert or update on public.alert_lines
  for each row execute function public.alert_lines_touch();

-- 연결 코드를 새로 만들면 만든 시각 기록 (15분 지나면 서버가 거절)
create or replace function public.tg_links_touch() returns trigger language plpgsql as $$
begin
  if tg_op = 'INSERT' or new.code is distinct from old.code then new.code_at := now(); end if;
  return new;
end $$;
drop trigger if exists tg_links_touch on public.tg_links;
create trigger tg_links_touch before insert or update on public.tg_links
  for each row execute function public.tg_links_touch();

-- ---------- 보안: 각자 자기 것만 ----------
alter table public.user_settings enable row level security;
alter table public.drawings      enable row level security;
alter table public.alert_lines   enable row level security;
alter table public.alert_log     enable row level security;
alter table public.tg_links      enable row level security;
alter table public.app_state     enable row level security;   -- 규칙 없음 = 서버만

drop policy if exists own on public.user_settings;
create policy own on public.user_settings for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
drop policy if exists own on public.drawings;
create policy own on public.drawings for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
drop policy if exists own on public.alert_lines;
create policy own on public.alert_lines for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
drop policy if exists own on public.alert_log;
create policy own on public.alert_log for select to authenticated
  using (user_id = (select auth.uid()));
drop policy if exists own on public.tg_links;
create policy own on public.tg_links for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

-- 사용자가 직접 고칠 수 있는 칸을 제한 (검사 상태, 텔레그램 채팅 ID는 서버만 씀)
revoke all on public.user_settings, public.drawings, public.alert_lines, public.alert_log, public.tg_links, public.app_state from anon, authenticated;
grant select, insert, update, delete on public.user_settings, public.drawings to authenticated;
grant select, delete on public.alert_lines to authenticated;
grant insert (user_id, id, inst, kind, a_t, a_p, b_t, b_p, p, ext_r, dir, basis, tf, repeat, memo, enabled),
      update (user_id, id, inst, kind, a_t, a_p, b_t, b_p, p, ext_r, dir, basis, tf, repeat, memo, enabled)
  on public.alert_lines to authenticated;
grant select on public.alert_log to authenticated;
grant select, delete on public.tg_links to authenticated;
grant insert (user_id, code), update (user_id, code) on public.tg_links to authenticated;
grant all on public.user_settings, public.drawings, public.alert_lines, public.alert_log, public.tg_links, public.app_state to service_role;
grant usage, select on sequence public.alert_log_id_seq to service_role;

-- 업데이트 2: 피보나치 레벨 알람 + 돈치안 갱신 알람 (update-2.sql과 같은 내용)
alter table public.alert_lines add column if not exists label   text default '' check (char_length(label) <= 40);
alter table public.alert_lines add column if not exists dc_p    int check (dc_p between 1 and 1000);   -- 돈치안 기간
alter table public.alert_lines add column if not exists dc_side text check (dc_side in ('hh','ll','both'));

alter table public.alert_lines drop constraint if exists alert_lines_kind_check;
alter table public.alert_lines add constraint alert_lines_kind_check check (kind in ('trend','hline','fib','dc','ma'));

create or replace function public.alert_lines_touch() returns trigger language plpgsql as $$
begin
  if tg_op = 'INSERT' then
    if (select count(*) from public.alert_lines where user_id = new.user_id) >= 300 then
      raise exception '알람은 한 사람당 300개까지입니다';
    end if;
  elsif (new.inst, new.kind, new.a_t, new.a_p, new.b_t, new.b_p, new.p, new.ext_r, new.basis, new.tf, new.dc_p, new.dc_side)
        is distinct from (old.inst, old.kind, old.a_t, old.a_p, old.b_t, old.b_p, old.p, old.ext_r, old.basis, old.tf, old.dc_p, old.dc_side)
     or (new.enabled and not old.enabled) then
    new.last_side := null; new.last_bar := null;
  end if;
  new.updated_at := now();
  return new;
end $$;

grant insert (label, dc_p, dc_side), update (label, dc_p, dc_side) on public.alert_lines to authenticated;
