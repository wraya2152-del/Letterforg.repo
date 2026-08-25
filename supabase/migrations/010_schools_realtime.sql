-- Templates only ever refreshed once, at sign-in — unlike students, which
-- sync live across every open device via Realtime. That gap is exactly
-- what "I save on one computer and the other doesn't see it" turned out
-- to mean: the other computer was never told anything changed, since
-- nothing was listening.
--
-- `templates` already has realtime enabled (migration 008). This migration
-- does the same for `schools`, since that's where active_template_id and
-- builtin_template_config actually live — a school's own built-in
-- settings changing needs to propagate the same way a template does.
do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and tablename = 'schools'
  ) then
    alter publication supabase_realtime add table schools;
  end if;
end $$;

alter table schools replica identity full;
