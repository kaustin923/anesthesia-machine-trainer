-- OR Sim platform: accounts, saved attempts, feedback, interest list, anonymous usage counts.
-- Every table has row level security on. The browser only ever holds the public (anon) key.

-- ---------------------------------------------------------------- profiles
create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  display_name text check (char_length(display_name) <= 60),
  role text check (role in ('srna', 'crna', 'nursing_student', 'aa_student', 'resident', 'educator', 'other')),
  program text check (char_length(program) <= 120),
  grad_year int check (grad_year between 2020 and 2045),
  plan text not null default 'free' check (plan in ('free', 'pro', 'program')),
  created_at timestamptz not null default now()
);
alter table public.profiles enable row level security;
create policy "read own profile" on public.profiles for select to authenticated using (id = (select auth.uid()));
create policy "update own profile" on public.profiles for update to authenticated using (id = (select auth.uid())) with check (id = (select auth.uid()));
-- A signed-in user can edit their details but never their plan. Plans are set by the server only.
revoke all on public.profiles from anon, authenticated;
grant select on public.profiles to authenticated;
grant update (display_name, role, program, grad_year) on public.profiles to authenticated;

create function public.handle_new_user() returns trigger language plpgsql security definer set search_path = '' as $$
declare m jsonb := coalesce(new.raw_user_meta_data, '{}'::jsonb); r text := m ->> 'role'; y int;
begin
  if r is null or r not in ('srna', 'crna', 'nursing_student', 'aa_student', 'resident', 'educator', 'other') then r := null; end if;
  begin y := (m ->> 'grad_year')::int; exception when others then y := null; end;
  if y is not null and (y < 2020 or y > 2045) then y := null; end if;
  insert into public.profiles (id, display_name, role, program, grad_year)
  values (new.id, left(m ->> 'display_name', 60), r, left(m ->> 'program', 120), y);
  return new;
end $$;
revoke all on function public.handle_new_user() from public, anon, authenticated;
create trigger on_auth_user_created after insert on auth.users for each row execute function public.handle_new_user();

-- ---------------------------------------------------------------- attempts (one row per graded case)
create table public.attempts (
  id bigint generated always as identity primary key,
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  client_id text not null check (char_length(client_id) between 8 and 64),
  patient text not null check (char_length(patient) <= 40),
  mode text not null check (mode in ('guided', 'exam')),
  comp text check (char_length(comp) <= 20),
  fault boolean not null default false,
  machine text check (char_length(machine) <= 20),
  pct int not null check (pct between 0 and 100),
  letter text not null check (letter in ('A', 'B', 'C', 'F')),
  passed boolean not null,
  case_seconds int check (case_seconds between 0 and 100000),
  min_spo2 int check (min_spo2 between 0 and 100),
  items jsonb not null default '[]'::jsonb check (pg_column_size(items) < 16000),
  app_version text check (char_length(app_version) <= 20),
  created_at timestamptz not null default now(),
  unique (user_id, client_id)
);
create index attempts_user_time on public.attempts (user_id, created_at desc);
alter table public.attempts enable row level security;
create policy "read own attempts" on public.attempts for select to authenticated using (user_id = (select auth.uid()));
create policy "add own attempts" on public.attempts for insert to authenticated with check (user_id = (select auth.uid()));
create policy "delete own attempts" on public.attempts for delete to authenticated using (user_id = (select auth.uid()));
revoke all on public.attempts from anon, authenticated;
grant select, insert, delete on public.attempts to authenticated;

-- ---------------------------------------------------------------- feedback (write only from the browser)
create table public.feedback (
  id bigint generated always as identity primary key,
  user_id uuid default auth.uid() references auth.users (id) on delete set null,
  email text check (char_length(email) <= 200),
  message text not null check (char_length(message) between 3 and 4000),
  page text check (char_length(page) <= 200),
  context jsonb check (pg_column_size(context) < 4000),
  created_at timestamptz not null default now()
);
alter table public.feedback enable row level security;
create policy "anyone can send feedback" on public.feedback for insert to anon, authenticated with check (user_id is null or user_id = (select auth.uid()));
revoke all on public.feedback from anon, authenticated;
grant insert on public.feedback to anon, authenticated;

-- ---------------------------------------------------------------- interest list (programs and individuals; write only)
create table public.leads (
  id bigint generated always as identity primary key,
  email text not null check (char_length(email) between 5 and 200 and email ~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$'),
  kind text not null default 'individual' check (kind in ('individual', 'program')),
  role text check (char_length(role) <= 40),
  program text check (char_length(program) <= 160),
  note text check (char_length(note) <= 2000),
  created_at timestamptz not null default now()
);
alter table public.leads enable row level security;
create policy "anyone can join the list" on public.leads for insert to anon, authenticated with check (true);
revoke all on public.leads from anon, authenticated;
grant insert on public.leads to anon, authenticated;

-- ---------------------------------------------------------------- anonymous usage counts (write only; no personal data)
create table public.events (
  id bigint generated always as identity primary key,
  name text not null check (name in ('visit', 'sim_open', 'case_start', 'case_finish', 'tour', 'signup', 'signin', 'feedback', 'lead')),
  anon_id text check (char_length(anon_id) <= 40),
  signed_in boolean not null default false,
  props jsonb check (pg_column_size(props) < 2000),
  created_at timestamptz not null default now()
);
create index events_time on public.events (created_at desc);
alter table public.events enable row level security;
create policy "anyone can log an event" on public.events for insert to anon, authenticated with check (true);
revoke all on public.events from anon, authenticated;
grant insert on public.events to anon, authenticated;

-- ---------------------------------------------------------------- let a user delete their own account and everything attached to it
create function public.delete_my_account() returns void language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  delete from auth.users where id = auth.uid();
end $$;
revoke all on function public.delete_my_account() from public, anon;
grant execute on function public.delete_my_account() to authenticated;

-- ---------------------------------------------------------------- owner's view of the numbers (dashboard / SQL editor only)
create view public.owner_daily with (security_invoker = true) as
select d::date as day,
  (select count(*) from public.events e where e.name = 'visit' and e.created_at::date = d::date) as visits,
  (select count(distinct e.anon_id) from public.events e where e.created_at::date = d::date) as visitors,
  (select count(*) from public.events e where e.name = 'case_start' and e.created_at::date = d::date) as cases_started,
  (select count(*) from public.events e where e.name = 'case_finish' and e.created_at::date = d::date) as cases_finished,
  (select count(*) from public.profiles p where p.created_at::date = d::date) as signups,
  (select count(*) from public.leads l where l.created_at::date = d::date) as leads,
  (select count(*) from public.feedback f where f.created_at::date = d::date) as feedback
from generate_series(current_date - 29, current_date, interval '1 day') d order by 1 desc;
revoke all on public.owner_daily from anon, authenticated;
