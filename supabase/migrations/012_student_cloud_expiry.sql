-- Temporary cloud storage for student data: a student stays synced to the
-- cloud only while it's actually being worked on. If nobody touches it for
-- 5 days, it's opportunistically deleted — the same "piggyback on normal
-- traffic" pattern already used for rate_limit_events in
-- 004_rate_limiting.sql, rather than a separate scheduled job (pg_cron
-- isn't guaranteed available/enabled on every Supabase tier, and this
-- keeps the whole feature to one trigger with no extra infrastructure).
--
-- updated_at is already set explicitly on every real save (see
-- src/backend.js's saveStudent, `.update({ data: payload, updated_at: ... })`),
-- so it's a reliable "last actually touched" timestamp to expire against —
-- confirmed directly in the app code before relying on it here, not assumed.
--
-- Deliberately global (every school's stale students, not just the
-- current one) — same reasoning as the rate-limit cleanup: piggybacking
-- on ANY school's activity means cleanup still happens even while a
-- particular school is quiet, rather than only cleaning up a school's
-- own backlog when that specific school happens to be active.

create or replace function cleanup_expired_students()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  delete from students where updated_at < now() - interval '5 days';
  return new;
end;
$$;

create trigger cleanup_expired_students_on_write
  after insert or update on students
  for each row execute function cleanup_expired_students();
