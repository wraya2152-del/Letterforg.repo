-- Warns before a student's cloud copy is actually deleted by the 5-day
-- expiry in 012_student_cloud_expiry.sql, rather than it just quietly
-- disappearing with no notice. Explicitly only warns about students that
-- STILL EXIST and haven't been deleted yet — a student already past 5
-- days is removed first in this same pass, and never reaches the
-- warning step at all, since there's nothing left to warn about once
-- it's actually gone.
--
-- Same email mechanism as 007_ticket_notifications.sql (Resend via
-- pg_net, straight from a database trigger) and the same real
-- constraint that comes with it: Resend's shared/unverified sender can
-- only deliver to the account's OWN registered address, not to
-- arbitrary users. So for now this warns the app's admin about ANY
-- school's expiring student, not each teacher about their own — a
-- real limitation worth knowing about, not a secret one. Sending to
-- the actual teacher who owns the data would need a verified sending
-- domain in Resend first.
--
-- expiry_warned_at prevents re-sending the same warning on every single
-- write while a student sits in the warning window — this trigger fires
-- on every students insert/update (piggybacking on normal traffic, same
-- as the cleanup itself), so without tracking "already warned," the
-- same student could generate a new email dozens of times before it
-- either gets touched again or actually expires.
--
-- ============================================================
-- BEFORE RUNNING THIS: fill in the same two values already used in
-- 007_ticket_notifications.sql (RESEND_API_KEY, ADMIN_EMAIL).
-- ============================================================

alter table students add column if not exists expiry_warned_at timestamptz;

create or replace function cleanup_expired_students()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  resend_api_key text := 'RESEND_API_KEY_HERE';   -- <-- fill in
  admin_email text := 'ADMIN_EMAIL_HERE';          -- <-- fill in
  expiring record;
  school_name text;
  student_name text;
  days_left integer;
begin
  -- Warn first, on whatever's still genuinely about to expire (between 4
  -- and 5 days untouched) and hasn't been warned about yet. Runs BEFORE
  -- the delete below on purpose, so a student that's already past 5 days
  -- gets removed without ever generating a warning for data that's
  -- already gone.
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
