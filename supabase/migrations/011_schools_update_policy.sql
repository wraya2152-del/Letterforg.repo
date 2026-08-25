-- THE missing piece behind "I save on one computer and the other never sees
-- it," and it hid for a long time because of how RLS reports failure.
--
-- The schools table has only ever had a SELECT policy (001_initial_schema).
-- RLS denies by default, so every UPDATE against it — the built-in
-- template's settings (009) and which template is active (008) — was
-- silently blocked.
--
-- The reason this looked like a client bug rather than a permissions one:
-- Postgres does NOT raise an error when RLS blocks an UPDATE. The statement
-- simply matches zero rows and reports success. So the app's error handling
-- was working perfectly and had nothing to report: no error, modal closes,
-- local state shows the new values, and the database was never written to
-- at all. Nothing to sync, because nothing was ever saved.
--
-- Mirrors the existing "update own school students" policy on students,
-- scoped so a user can only ever update the school their profile belongs to.
create policy "update own school" on schools for update using (
  id in (select school_id from profiles where id = auth.uid())
);
