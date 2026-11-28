-- ===========================================================================
-- Co-op Mode migration 0016_invite_function_fix — fix "column reference
-- 'space_id' is ambiguous" in the 0015 invite functions
-- ===========================================================================
-- Run by Andrew in the Supabase SQL Editor (Co-op Mode project).
--
-- What broke: create_space and join_space_by_code declare their
-- results with RETURNS TABLE, so `space_id` (and `invite_code` in
-- join) became variables inside the function. Their internal checks
-- then said e.g. `where ... space_id is not null` without saying
-- which table's column that was, and Postgres refuses to guess.
-- That is why creating a space failed the same way for both the
-- family route and the relationship route: both call create_space,
-- and the failing check runs before anything is saved.
--
-- What this does: re-creates both functions with the exact same
-- names, parameters, and returned columns (the app reads space_id /
-- invite_code / invite_expires_at back, so those must not change),
-- but every column reference inside is qualified with its table
-- name (profiles.space_id, spaces.invite_code, ...), so there is
-- nothing left to guess at.
--
-- regenerate_invite_code needs no change: its only statements set
-- columns by name and filter on id, with no ambiguous reference.
-- No app code changes with this migration.
-- ===========================================================================

-- ---------------------------------------------------------------------------
-- create_space — same signature and results as 0015, qualified columns
-- ---------------------------------------------------------------------------

create or replace function public.create_space(
  p_kind text,
  p_display_name text,
  p_family_name text default null
)
returns table (
  space_id uuid,
  invite_code text,
  invite_expires_at timestamptz,
  space_name text
)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user uuid := auth.uid();
  v_space_id uuid;
  v_code text;
  v_expires timestamptz := now() + interval '7 days';
  v_name text;
  v_attempts int := 0;
begin
  if v_user is null then
    raise exception 'not signed in';
  end if;
  if p_kind not in ('relationship', 'family') then
    raise exception 'invalid space kind';
  end if;
  if p_display_name is null or btrim(p_display_name) = '' then
    raise exception 'name required';
  end if;
  if p_kind = 'family' and (p_family_name is null or btrim(p_family_name) = '') then
    raise exception 'family name required';
  end if;
  if exists (
    select 1 from public.profiles
    where profiles.id = v_user and profiles.space_id is not null
  ) then
    raise exception 'already in a space';
  end if;

  v_name := case
    when p_kind = 'family'
      then 'the ' || btrim(p_family_name) || ' family space'
    else btrim(p_display_name) || '''s space'
  end;

  -- A 12-hex-char code collides only in theory; retry a few times
  -- on the unique index instead of failing the whole call.
  loop
    v_attempts := v_attempts + 1;
    v_code := substr(md5(random()::text || clock_timestamp()::text), 1, 12);
    begin
      insert into public.spaces (name, kind, family_name, invite_code, invite_expires_at)
        values (v_name, p_kind, nullif(btrim(p_family_name), ''), v_code, v_expires)
        returning id into v_space_id;
      exit;
    exception when unique_violation then
      if v_attempts >= 10 then raise; end if;
    end;
  end loop;

  insert into public.profiles (id, display_name, space_id)
    values (v_user, btrim(p_display_name), v_space_id)
    on conflict (id) do update
      set display_name = excluded.display_name,
          space_id = excluded.space_id;

  return query select v_space_id, v_code, v_expires, v_name;
end $$;

-- ---------------------------------------------------------------------------
-- join_space_by_code — same signature and results as 0015, qualified columns
-- ---------------------------------------------------------------------------

create or replace function public.join_space_by_code(
  p_code text,
  p_display_name text
)
returns table (
  space_id uuid,
  space_name text,
  space_kind text,
  family_name text
)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user uuid := auth.uid();
  v_space public.spaces%rowtype;
begin
  if v_user is null then
    raise exception 'not signed in';
  end if;
  if p_display_name is null or btrim(p_display_name) = '' then
    raise exception 'name required';
  end if;

  select * into v_space
    from public.spaces
    where spaces.invite_code = lower(btrim(p_code));
  if not found then
    raise exception 'CODE_NOT_FOUND';
  end if;
  if v_space.invite_expires_at is not null
     and v_space.invite_expires_at < now() then
    raise exception 'CODE_EXPIRED';
  end if;
  if exists (
    select 1 from public.profiles
    where profiles.id = v_user and profiles.space_id is not null
  ) then
    raise exception 'already in a space';
  end if;
  if exists (
    select 1 from public.profiles
    where profiles.space_id = v_space.id
      and lower(profiles.display_name) = lower(btrim(p_display_name))
      and profiles.id <> v_user
  ) then
    raise exception 'NAME_TAKEN';
  end if;

  begin
    insert into public.profiles (id, display_name, space_id)
      values (v_user, btrim(p_display_name), v_space.id)
      on conflict (id) do update
        set display_name = excluded.display_name,
            space_id = excluded.space_id;
  exception when unique_violation then
    -- Two people joining with the same name at the same moment:
    -- the unique index (migration 0010) rejected the second save.
    raise exception 'NAME_TAKEN';
  end;

  return query select v_space.id, v_space.name, v_space.kind, v_space.family_name;
end $$;

-- Grants are unchanged from 0015 (CREATE OR REPLACE keeps them),
-- so no grant statements are needed here.
