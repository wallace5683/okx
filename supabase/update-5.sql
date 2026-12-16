-- 업데이트 5 (2026-12-16): 알람 반복 "두 번" (한 번 / 두 번 / 매번)
-- Supabase → SQL Editor → New query에 전부 붙여 넣고 Run. 한 번만 실행하면 됩니다 (다시 실행해도 괜찮음).
alter table public.alert_lines drop constraint if exists alert_lines_repeat_check;
alter table public.alert_lines add constraint alert_lines_repeat_check check (repeat in ('once','twice','every'));
alter table public.alert_lines add column if not exists fires int not null default 0;   -- 지금까지 울린 횟수 (두 번 알람용)

create or replace function public.alert_lines_touch() returns trigger language plpgsql as $$
begin
  if tg_op = 'INSERT' then
    if (select count(*) from public.alert_lines where user_id = new.user_id) >= 300 then
      raise exception '알람은 한 사람당 300개까지입니다';
    end if;
  elsif (new.inst, new.kind, new.a_t, new.a_p, new.b_t, new.b_p, new.p, new.ext_r, new.basis, new.tf, new.dc_p, new.dc_side, new.repeat)
        is distinct from (old.inst, old.kind, old.a_t, old.a_p, old.b_t, old.b_p, old.p, old.ext_r, old.basis, old.tf, old.dc_p, old.dc_side, old.repeat)
     or (new.enabled and not old.enabled) then
    new.last_side := null; new.last_bar := null; new.fires := 0;
  end if;
  new.updated_at := now();
  return new;
end $$;
