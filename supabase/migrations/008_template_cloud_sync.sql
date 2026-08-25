-- Moves custom templates from browser-local base64 blobs into real cloud
-- storage per school, and gives each one its own settings (school header,
-- GPA scales, pass codes) instead of every template sharing one global
-- config. This is what actually fixes: templates not syncing across a
-- school's devices, the preview/export showing the wrong school's crest
-- once a second template exists, and Settings editing the wrong template's
-- config without realizing it.

-- Each template gets its own settings blob (same shape as the app's
-- CONFIG object) and a real updated_at for conflict/sync purposes,
-- matching the pattern already used on students.
alter table templates add column if not exists config jsonb;
alter table templates add column if not exists updated_at timestamptz not null default now();

-- Which template a school currently has active, so switching templates
-- syncs across every signed-in device the same way editing a student
-- already does — previously this only lived in one browser's localStorage.
alter table schools add column if not exists active_template_id uuid references templates(id) on delete set null;

-- update/delete policies were missing entirely before this — the table
-- could be inserted into and read, but never edited or removed, which
-- meant renaming or deleting an uploaded template could never have worked
-- against the cloud even if the client had tried.
create policy "update own school templates" on templates for update using (
  school_id in (select school_id from profiles where id = auth.uid())
);
create policy "delete own school templates" on templates for delete using (
  school_id in (select school_id from profiles where id = auth.uid())
);

-- Real-time sync for templates, the same way it was enabled for students —
-- see 003_realtime_and_fk_fix.sql for why REPLICA IDENTITY FULL specifically
-- matters here (without it, an UPDATE event's payload silently omits any
-- column that didn't change, which broke the school-scoped filter for
-- students until that was caught).
alter publication supabase_realtime add table templates;
alter table templates replica identity full;
