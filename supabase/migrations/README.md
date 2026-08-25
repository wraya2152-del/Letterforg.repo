# Supabase migrations

These are the exact SQL statements that built Transcripta's database,
in the order they were actually run — checked into version control instead
of only existing in Supabase's dashboard history (which has no diff view,
no rollback, and nothing to look back at if a policy gets changed later and
nobody remembers why).

## Setting up a fresh Supabase project from these

1. Create a new Supabase project.
2. Open the SQL Editor.
3. Run each file in this folder **in numeric order** — `001_...` first,
   then `002_...`, then `003_...`. Each one depends on the tables/policies
   the previous one created.
4. Get your Project URL and anon key from Settings → API, and set
   `SUPABASE_URL` / `SUPABASE_ANON_KEY` at the top of `src/backend.js`
   (see that file for exactly where).

## Adding a new migration later

Don't edit an old file once it's been run against the real project —
add a new one instead (`004_whatever_you_re_adding.sql`), same as you
wouldn't rewrite git history. This is what keeps this folder trustworthy
as a record of what actually happened, not just what the schema currently
looks like.
