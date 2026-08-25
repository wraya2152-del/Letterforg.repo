-- Emails you directly the moment a new support ticket comes in, instead
-- of relying on remembering to check the table manually.
--
-- Uses Postgres's pg_net extension to call Resend's API directly from a
-- database trigger — no server, no Edge Function needed. This works even
-- though the Resend account isn't set up for general outbound email yet
-- (auth confirmation emails are still going through Supabase's own
-- sender): Resend's shared/unverified address can only send to the
-- account's OWN registered email, which was the blocker for confirming
-- OTHER people's signups — but is exactly what this needs, since the
-- recipient here is always you.
--
-- ============================================================
-- BEFORE RUNNING THIS: fill in the two placeholders below.
--   RESEND_API_KEY   — the same key from console.resend.com you already
--                       generated earlier (starts with re_)
--   ADMIN_EMAIL      — the address Resend calls "your own" — the one you
--                       signed up to Resend with, since that's the only
--                       address the shared sender is allowed to email
-- ============================================================

create extension if not exists pg_net;

create or replace function public.notify_new_support_ticket()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  resend_api_key text := 'RESEND_API_KEY_HERE';   -- <-- fill in
  admin_email text := 'ADMIN_EMAIL_HERE';          -- <-- fill in
  school_name text;
begin
  select name into school_name from schools where id = new.school_id;

  perform net.http_post(
    url := 'https://api.resend.com/emails',
    headers := jsonb_build_object(
      'Authorization', 'Bearer ' || resend_api_key,
      'Content-Type', 'application/json'
    ),
    body := jsonb_build_object(
      'from', 'Transcripta <onboarding@resend.dev>',
      'to', admin_email,
      'subject', 'New Transcripta report: ' || new.subject,
      'text',
        'School: ' || coalesce(school_name, '(unknown)') || E'\n' ||
        'Subject: ' || new.subject || E'\n\n' ||
        'Message:' || E'\n' || new.message || E'\n\n' ||
        'Context: ' || coalesce(new.context::text, '(none)') || E'\n' ||
        'Submitted: ' || new.created_at::text
    )
  );

  return new;
end;
$$;

create trigger on_support_ticket_created
  after insert on support_tickets
  for each row execute function public.notify_new_support_ticket();
