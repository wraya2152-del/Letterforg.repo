-- Initial schema: multi-tenant structure for Transcripta's backend.
-- Every table is owned by a school, and row-level security is what
-- actually keeps one school's data invisible to another's — not app code.
-- Run this first, before any other migration in this folder.

-- Tenants
create table schools (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  created_at timestamptz not null default now()
);

-- Extends Supabase's built-in auth.users with which school a login belongs to
create table profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  school_id uuid not null references schools(id) on delete cascade,
  full_name text,
  created_at timestamptz not null default now()
);

-- Transcript data. Stored as jsonb so it maps directly onto the app's
-- existing student object shape — no separate columns per field needed.
create table students (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references schools(id) on delete cascade,
  data jsonb not null,
  created_by uuid references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Docx templates (starts with York Castle's, grows as other schools add theirs)
create table templates (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references schools(id) on delete cascade,
  name text not null,
  docx_base64 text not null,
  created_at timestamptz not null default now()
);

-- Lock every table down by default, then open narrow, school-scoped holes.
alter table schools enable row level security;
alter table profiles enable row level security;
alter table students enable row level security;
alter table templates enable row level security;

create policy "view own profile" on profiles for select using (auth.uid() = id);
create policy "update own profile" on profiles for update using (auth.uid() = id);

create policy "view own school" on schools for select using (
  id in (select school_id from profiles where id = auth.uid())
);

create policy "view own school students" on students for select using (
  school_id in (select school_id from profiles where id = auth.uid())
);
create policy "insert own school students" on students for insert with check (
  school_id in (select school_id from profiles where id = auth.uid())
);
create policy "update own school students" on students for update using (
  school_id in (select school_id from profiles where id = auth.uid())
);
create policy "delete own school students" on students for delete using (
  school_id in (select school_id from profiles where id = auth.uid())
);

create policy "view own school templates" on templates for select using (
  school_id in (select school_id from profiles where id = auth.uid())
);
create policy "insert own school templates" on templates for insert with check (
  school_id in (select school_id from profiles where id = auth.uid())
);
