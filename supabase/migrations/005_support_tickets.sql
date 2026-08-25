-- Lightweight in-app "Report a problem" feature. Tickets are stored right
-- in the existing Supabase project rather than a separate paid tool — the
-- right scope for where Transcripta is right now (few users, one operator
-- checking these directly in Supabase's own Table Editor, not a dedicated
-- support inbox/dashboard yet). Revisit with a real helpdesk tool once
-- ticket volume actually justifies one.

create table support_tickets (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references schools(id) on delete cascade,
  created_by uuid references auth.users(id) on delete set null,
  subject text not null,
  message text not null,
  -- free-form diagnostic context (current tab, browser, timestamp, app
  -- version) captured automatically so a bug report doesn't rely on the
  -- person remembering to describe what they were doing
  context jsonb,
  created_at timestamptz not null default now()
);

alter table support_tickets enable row level security;

create policy "insert own school support tickets" on support_tickets for insert with check (
  school_id in (select school_id from profiles where id = auth.uid())
);
-- no update/delete policy — a submitted ticket is meant to stay as
-- originally reported, not be editable after the fact
create policy "view own school support tickets" on support_tickets for select using (
  school_id in (select school_id from profiles where id = auth.uid())
);
