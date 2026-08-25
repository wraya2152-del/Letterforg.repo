-- Lets the "Check your email" screen detect confirmation happening on a
-- DIFFERENT device (e.g. clicking the link on a phone while the "Check
-- your email" screen is still open on a computer) — something a browser
-- tab can never know on its own, since a session created elsewhere isn't
-- visible to it. The only reliable way to know is to ask the server
-- directly, which is what this function is for.
--
-- Deliberately returns ONLY a boolean, nothing else about the account —
-- auth.users itself is never exposed to the client, and this function
-- can't be used to enumerate whether an email has an account at all
-- (an unconfirmed OR nonexistent email both just return false).

create or replace function public.is_email_confirmed(check_email text)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  confirmed boolean;
begin
  select (email_confirmed_at is not null) into confirmed
  from auth.users
  where email = check_email
  limit 1;

  return coalesce(confirmed, false);
end;
$$;

-- Callable by anyone, signed in or not — this is what lets it run from the
-- "Check your email" screen, which is by definition a pre-login state.
grant execute on function public.is_email_confirmed(text) to anon, authenticated;
