-- Fixes a real bug in 013_student_expiry_warning_email.sql: the trigger
-- fires on every insert/update to `students`, but its own body does
-- `update students set expiry_warned_at = ...` on that SAME table — which
-- fires the SAME trigger again, recursively. If that recursion ever
-- errors (stack depth, or several students in the warning window at
-- once), Postgres rolls back the ENTIRE original transaction — including
-- whatever real edit the user was actually trying to save. This is the
-- most likely explanation for "I edited something and it just reverted."
--
-- Standard fix: pg_trigger_depth() reports how many trigger levels deep
-- the current execution is. The very first (real) call is depth 1; any
-- call caused by a statement run FROM WITHIN this function is depth 2+.
-- Skip all of this function's logic once depth > 1 — the outer,
-- top-level invocation already does everything that needs doing for
-- this write; the recursive invocation has nothing new to contribute
-- and only exists as an unwanted side effect of updating this same
-- table from inside its own trigger.

create or replace function cleanup_expired_students()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  resend_api_key text := 'RESEND_API_KEY_HERE';   -- <-- fill in (same value as in 013)
  admin_email text := 'ADMIN_EMAIL_HERE';          -- <-- fill in (same value as in 013)
  expiring record;
  school_name text;
  student_name text;
  days_left integer;
begin
  if pg_trigger_depth() > 1 then
    return new; -- a nested call caused by this function's own writes below — do nothing, avoid recursing further
  end if;

  for expiring in
    select id, school_id, data, updated_at
    from students
    where updated_at < now() - interval '4 days'
      and updated_at >= now() - interval '5 days'
      and expiry_warned_at is null
  loop
    select name into school_name from schools where id = expiring.school_id;
    student_name := coalesce(expiring.data->>'name', '(unnamed student)');
    days_left := ceil(extract(epoch from ((expiring.updated_at + interval '5 days') - now())) / 86400.0);

    perform net.http_post(
      url := 'https://api.resend.com/emails',
      headers := jsonb_build_object(
        'Authorization', 'Bearer ' || resend_api_key,
        'Content-Type', 'application/json'
      ),
      body := jsonb_build_object(
        'from', 'Transcripta <onboarding@resend.dev>',
        'to', admin_email,
        'subject', 'Transcripta: a student expires in ' || greatest(days_left, 0) || ' day(s)',
        'text',
          'School: ' || coalesce(school_name, '(unknown)') || E'\n' ||
          'Student: ' || student_name || E'\n' ||
          'Last touched: ' || expiring.updated_at::text || E'\n\n' ||
          'This student hasn''t been opened or saved in a while and will be ' ||
          'automatically removed from the cloud in about ' || greatest(days_left, 0) ||
          ' day(s) unless it''s opened and saved again before then.'
      )
    );

    update students set expiry_warned_at = now() where id = expiring.id;
  end loop;

  delete from students where updated_at < now() - interval '5 days';
  return new;
end;
$$;
