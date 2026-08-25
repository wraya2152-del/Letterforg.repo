-- Rate limiting on student writes. Transcripta has no server of its own in
-- front of requests (the browser talks to Supabase directly), so this is
-- the real, available layer: a Postgres trigger that refuses an insert or
-- update if the same logged-in user has made too many in the last minute.
-- This protects against a compromised session or a runaway script hammering
-- the database — not against anonymous abuse, which Supabase's own Auth
-- rate limits (dashboard: Authentication -> Rate Limits) already cover.
--
-- The limit is set generously (60/minute = 1/second sustained) specifically
-- so it never fires during normal use: autosave/cloud sync are already
-- debounced client-side to roughly one write every 1.5 seconds even during
-- continuous typing, so a real user should never get anywhere near this.

create table if not exists rate_limit_events (
  id bigserial primary key,
  user_id uuid not null,
  action text not null,
  created_at timestamptz not null default now()
);

-- No RLS policies granted on purpose — this table is only ever touched by
-- the security-definer function below, never directly by a client. With
-- RLS enabled and zero policies, that's a hard default-deny for any direct
-- client access, which is exactly what's wanted here.
alter table rate_limit_events enable row level security;

create or replace function enforce_student_write_rate_limit()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  recent_count integer;
begin
  -- opportunistic cleanup, piggybacking on normal traffic — keeps this
  -- table from growing unbounded without needing a separate scheduled job
  delete from rate_limit_events where created_at < now() - interval '5 minutes';

  select count(*) into recent_count
  from rate_limit_events
  where user_id = auth.uid()
    and action = 'student_write'
    and created_at > now() - interval '1 minute';

  if recent_count >= 60 then
    raise exception 'rate_limit_exceeded' using errcode = 'P0001';
  end if;

  insert into rate_limit_events (user_id, action) values (auth.uid(), 'student_write');
  return new;
end;
$$;

create trigger rate_limit_students_write
  before insert or update on students
  for each row execute function enforce_student_write_rate_limit();
