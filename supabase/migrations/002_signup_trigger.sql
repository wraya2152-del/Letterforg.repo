-- Self-serve school signup: automatically creates a school + profile the
-- moment someone signs up, reading the school name and full name they typed
-- into the signup form (passed in as auth user metadata). Without this, a
-- new signup would have a login but no school and no way to see any data
-- (every RLS policy above depends on a profile existing).

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  new_school_id uuid;
  school_name_input text;
begin
  school_name_input := coalesce(new.raw_user_meta_data->>'school_name', 'Unnamed School');

  insert into public.schools (name)
  values (school_name_input)
  returning id into new_school_id;

  insert into public.profiles (id, school_id, full_name)
  values (new.id, new_school_id, new.raw_user_meta_data->>'full_name');

  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();
