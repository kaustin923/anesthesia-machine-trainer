-- New training tracks: usage counts for drills, Vent Lab and Skill Checks, and sign-up roles beyond anesthesia.
do $$ declare c text; begin
  for c in select conname from pg_constraint where conrelid = 'public.events'::regclass and contype = 'c' and pg_get_constraintdef(oid) like '%sim_open%'
    loop execute format('alter table public.events drop constraint %I', c); end loop;
  for c in select conname from pg_constraint where conrelid = 'public.profiles'::regclass and contype = 'c' and pg_get_constraintdef(oid) like '%srna%'
    loop execute format('alter table public.profiles drop constraint %I', c); end loop;
end $$;

alter table public.events add constraint events_name_check check (name in (
  'visit', 'sim_open', 'case_start', 'case_finish', 'tour', 'signup', 'signin', 'feedback', 'lead',
  'drill_start', 'vent_open', 'vent_start', 'vent_finish', 'skills_open', 'skill_start', 'skill_finish'));

alter table public.profiles add constraint profiles_role_check check (role in (
  'srna', 'crna', 'nursing_student', 'aa_student', 'resident', 'educator', 'other',
  'rn', 'rt_student', 'rt', 'paramedic'));

create or replace function public.handle_new_user() returns trigger language plpgsql security definer set search_path = '' as $$
declare m jsonb := coalesce(new.raw_user_meta_data, '{}'::jsonb); r text := m ->> 'role'; y int;
begin
  if r is null or r not in ('srna', 'crna', 'nursing_student', 'aa_student', 'resident', 'educator', 'other', 'rn', 'rt_student', 'rt', 'paramedic') then r := null; end if;
  begin y := (m ->> 'grad_year')::int; exception when others then y := null; end;
  if y is not null and (y < 2020 or y > 2045) then y := null; end if;
  insert into public.profiles (id, display_name, role, program, grad_year)
  values (new.id, left(m ->> 'display_name', 60), r, left(m ->> 'program', 120), y);
  return new;
end $$;
revoke all on function public.handle_new_user() from public, anon, authenticated;

create or replace view public.owner_daily with (security_invoker = true) as
select d::date as day,
  (select count(*) from public.events e where e.name = 'visit' and e.created_at::date = d::date) as visits,
  (select count(distinct e.anon_id) from public.events e where e.created_at::date = d::date) as visitors,
  (select count(*) from public.events e where e.name = 'case_start' and e.created_at::date = d::date) as cases_started,
  (select count(*) from public.events e where e.name = 'case_finish' and e.created_at::date = d::date) as cases_finished,
  (select count(*) from public.profiles p where p.created_at::date = d::date) as signups,
  (select count(*) from public.leads l where l.created_at::date = d::date) as leads,
  (select count(*) from public.feedback f where f.created_at::date = d::date) as feedback,
  (select count(*) from public.events e where e.name = 'drill_start' and e.created_at::date = d::date) as drills_started,
  (select count(*) from public.events e where e.name = 'vent_start' and e.created_at::date = d::date) as vent_started,
  (select count(*) from public.events e where e.name = 'skill_start' and e.created_at::date = d::date) as skills_started
from generate_series(current_date - 29, current_date, interval '1 day') d order by 1 desc;
revoke all on public.owner_daily from anon, authenticated;
