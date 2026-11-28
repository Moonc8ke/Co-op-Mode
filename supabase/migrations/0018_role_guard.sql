-- ===========================================================================
-- Co-op Mode migration 0018_role_guard — stop anyone promoting
-- themselves (or anyone else) to admin
-- ===========================================================================
-- Run by Andrew in the Supabase SQL Editor (Co-op Mode project).
--
-- Why: migration 0007's profiles policy is `for all ... using
-- (space_id = my_space_id())`, which constrains the space but not
-- the role column. The app itself only ever writes display_name
-- and space_id, but any signed-in member could call the API
-- directly (PATCH /rest/v1/profiles) and set their own role to
-- 'admin'. Separately, the admin flag in migration 0017 was
-- granted by display_name, which repeats across spaces once the
-- app is public — grants must be by user id instead (see the
-- corrected note in 0017).
--
-- What this does: a BEFORE UPDATE trigger on profiles. A role
-- change is allowed only when the caller is already an admin, or
-- when there is no signed-in user at all — that is the Supabase
-- dashboard SQL Editor and the service-role key, i.e. Andrew's
-- own admin work. Everyone else gets 'only admins can change
-- roles'. Inserts are untouched (new profiles default to
-- 'member'), and the app's own profile saves only touch
-- display_name and space_id, so they pass through unchanged.
--
-- Verification (run after this migration):
--   select id, display_name, role from public.profiles
--     where role = 'admin';
-- That should list Andrew only. To grant admin to someone else,
-- find their id in Authentication > Users and run:
--   update public.profiles set role = 'admin'
--     where id = '<uuid>';
-- Never grant by display_name.
-- ===========================================================================

create or replace function public.prevent_role_escalation()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if NEW.role is distinct from OLD.role then
    -- No signed-in user: the Supabase dashboard SQL Editor or
    -- the service-role key, i.e. the owner's own admin work.
    if auth.uid() is not null and not exists (
      select 1 from public.profiles p
      where p.id = auth.uid() and p.role = 'admin'
    ) then
      raise exception 'only admins can change roles';
    end if;
  end if;
  return NEW;
end $$;

drop trigger if exists profiles_role_guard on public.profiles;
create trigger profiles_role_guard
  before update on public.profiles
  for each row execute function public.prevent_role_escalation();
