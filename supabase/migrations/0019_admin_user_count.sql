-- ===========================================================================
-- Co-op Mode migration 0019_admin_user_count — total user count for
-- the admin dashboard
-- ===========================================================================
-- Run by Andrew in the Supabase SQL Editor (Co-op Mode project),
-- BEFORE the code that reads it is pushed. Deploy order: this
-- migration first, then the code push.
--
-- Why a function, not a query: the profiles table is space-scoped
-- (migration 0007: space_id = my_space_id()), so a client-side
-- count of profiles would only ever count the admin's own space.
-- The total user count has to come from auth.users, which only a
-- SECURITY DEFINER function can read for the caller. The function
-- refuses anyone who is not an admin, using the same check as the
-- feedback policies in migration 0017.
--
-- What "total" means: every registered account in auth.users,
-- including accounts that signed up but never finished setup
-- (e.g. test accounts). It is a headcount of accounts, not of
-- active spaces or people who picked a name.
--
-- Verification (run after this migration, signed in as the admin):
--   select public.admin_user_count();
-- If the code is pushed before this migration runs, the dashboard
-- still loads — the count just shows "—" until then, because the
-- app treats a failed count lookup as "unknown", never as a fatal
-- error.
-- ===========================================================================

create or replace function public.admin_user_count()
returns integer
language plpgsql
security definer
set search_path = public
as $$
begin
  if not exists (
    select 1 from public.profiles p
    where p.id = auth.uid() and p.role = 'admin'
  ) then
    raise exception 'admins only';
  end if;
  return (select count(*)::integer from auth.users);
end $$;

grant execute on function public.admin_user_count() to authenticated;
