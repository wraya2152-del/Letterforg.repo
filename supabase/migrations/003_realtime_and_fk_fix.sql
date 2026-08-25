-- Two independent fixes, bundled together since both were found while
-- testing real usage rather than planned upfront:

-- 1. Allow deleting a user (e.g. cleaning up test accounts) without being
--    blocked by their old students still referencing them as created_by.
--    Deleting a user now just clears that reference instead of refusing
--    the deletion outright — the student data itself is untouched.
alter table students drop constraint if exists students_created_by_fkey;
alter table students add constraint students_created_by_fkey
  foreign key (created_by) references auth.users(id) on delete set null;

-- 2. Enable real-time change broadcasting for the students table (off by
--    default for every table, for performance reasons — opted in here).
alter publication supabase_realtime add table students;

-- 3. REPLICA IDENTITY FULL is required alongside step 2 — without it,
--    Postgres only includes CHANGED columns in a row's update event. Since
--    school_id never changes on a normal edit, the per-school realtime
--    filter (school_id=eq.<id>) had nothing to match against and silently
--    delivered nothing to anyone. This was a real, hard-to-diagnose bug in
--    testing before this fix — see project history for the full story.
alter table students replica identity full;
