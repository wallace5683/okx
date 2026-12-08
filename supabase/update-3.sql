-- 업데이트 3 (2026-12-08): 서로 공유하기
--  - 롱·숏·청산 신호: 로그인한 누구나 보낼 수 있고, 텔레그램을 연결한 사람들에게 감 (실제 주문 없음)
--  - 그림 공유: 내 그림 중 "공유"를 켠 것만 다른 사람 차트에 보임 (보기 전용)
--  - 알람 공유: 공유한 그림에 알람이 켜져 있으면, 그 알람이 울릴 때 다른 사람 텔레그램에도 감
--  - 받는 사람은 보낸 사람별로 신호 받기 / 공유 알람 받기 / 차트에 그림 보기를 따로 껐다 켤 수 있음
-- Supabase → SQL Editor → New query에 전부 붙여 넣고 Run. 다시 실행해도 괜찮습니다.

-- 다른 사람에게 보이는 내 이름
create table if not exists public.profiles (
  user_id    uuid primary key default auth.uid() references auth.users on delete cascade,
  name       text not null default '' check (char_length(name) <= 40),
  updated_at timestamptz default now()
);

-- 받는 사람의 설정: 보낸 사람별로 (줄이 없으면 둘 다 켜짐)
create table if not exists public.share_prefs (
  user_id   uuid not null default auth.uid() references auth.users on delete cascade,   -- 받는 사람
  sender_id uuid not null references auth.users on delete cascade,                     -- 보낸 사람
  tg        boolean not null default true,     -- 텔레그램 매수·매도 신호 받기
  alert     boolean not null default true,     -- 그 사람이 공유한 알람을 텔레그램으로 받기
  chart     boolean not null default true,     -- 차트에 그 사람 공유 그림 보기
  primary key (user_id, sender_id)
);

alter table public.share_prefs add column if not exists alert boolean not null default true;

-- 알람선에 '공유' 표시 (공유한 그림의 알람)
alter table public.alert_lines add column if not exists shared boolean not null default false;
grant insert (shared), update (shared) on public.alert_lines to authenticated;

-- 공유한 그림 (종목별). 차트 페이지가 "공유"를 켠 그림만 골라 올림
create table if not exists public.shared_drawings (
  user_id    uuid not null default auth.uid() references auth.users on delete cascade,
  inst       text not null,
  items      jsonb not null default '[]'::jsonb check (pg_column_size(items) < 300000),
  updated_at timestamptz default now(),
  primary key (user_id, inst)
);

-- 매수·매도 신호 기록 (서버 함수만 씀)
create table if not exists public.signals (
  id       bigserial primary key,
  at       timestamptz not null default now(),
  user_id  uuid references auth.users on delete set null,   -- 보낸 사람
  inst     text not null,
  tf       text,
  side     text not null check (side in ('buy','sell')),
  price    numeric,                                          -- 보낼 때 서버가 OKX에서 받은 현재가
  target   numeric,                                          -- 보낸 사람이 적은 가격 (선택)
  memo     text default '' check (char_length(memo) <= 200),
  sent     int not null default 0,                           -- 텔레그램이 실제로 간 사람 수
  total    int not null default 0                            -- 받기로 된 사람 수
);
create index if not exists signals_at on public.signals (at desc);
alter table public.signals add column if not exists sl numeric;      -- 손절가 (선택)
alter table public.signals add column if not exists tp numeric;      -- 익절가 (선택)
alter table public.signals add column if not exists lev int check (lev between 1 and 125);   -- 레버리지 (선택)
alter table public.signals add column if not exists pos text check (pos in ('long','short','all'));   -- 청산: 어느 포지션
-- 선물이라 롱(buy)·숏(sell)·청산(close)
alter table public.signals drop constraint if exists signals_side_check;
alter table public.signals add constraint signals_side_check check (side in ('buy','sell','close'));

alter table public.profiles        enable row level security;
alter table public.share_prefs     enable row level security;
alter table public.shared_drawings enable row level security;
alter table public.signals         enable row level security;

-- 이름, 공유 그림, 신호 기록: 로그인한 사람 모두 읽기. 쓰기는 자기 것만 (신호는 서버만)
drop policy if exists readall on public.profiles;
create policy readall on public.profiles for select to authenticated using (true);
drop policy if exists own on public.profiles;
create policy own on public.profiles for insert to authenticated with check (user_id = (select auth.uid()));
drop policy if exists ownup on public.profiles;
create policy ownup on public.profiles for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

drop policy if exists own on public.share_prefs;
create policy own on public.share_prefs for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

drop policy if exists readall on public.shared_drawings;
create policy readall on public.shared_drawings for select to authenticated using (true);
drop policy if exists own on public.shared_drawings;
create policy own on public.shared_drawings for insert to authenticated with check (user_id = (select auth.uid()));
drop policy if exists ownup on public.shared_drawings;
create policy ownup on public.shared_drawings for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
drop policy if exists owndel on public.shared_drawings;
create policy owndel on public.shared_drawings for delete to authenticated using (user_id = (select auth.uid()));

drop policy if exists readall on public.signals;
create policy readall on public.signals for select to authenticated using (true);

revoke all on public.profiles, public.share_prefs, public.shared_drawings, public.signals from anon, authenticated;
grant select, insert, update on public.profiles to authenticated;
grant select, insert, update, delete on public.share_prefs, public.shared_drawings to authenticated;
grant select on public.signals to authenticated;
grant all on public.profiles, public.share_prefs, public.shared_drawings, public.signals to service_role;
grant usage, select on sequence public.signals_id_seq to service_role;
