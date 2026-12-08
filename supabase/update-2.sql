-- 업데이트 2 (2026-12-08): 피보나치 레벨 알람 + 돈치안 갱신 알람
-- Supabase → SQL Editor → New query에 전부 붙여 넣고 Run. 한 번만 실행하면 됩니다 (다시 실행해도 괜찮음).
alter table public.alert_lines add column if not exists label   text default '' check (char_length(label) <= 40);
alter table public.alert_lines add column if not exists dc_p    int check (dc_p between 1 and 1000);   -- 돈치안 기간
alter table public.alert_lines add column if not exists dc_side text check (dc_side in ('hh','ll','both'));

alter table public.alert_lines drop constraint if exists alert_lines_kind_check;
alter table public.alert_lines add constraint alert_lines_kind_check check (kind in ('trend','hline','fib','dc'));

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
