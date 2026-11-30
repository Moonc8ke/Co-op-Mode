-- ===========================================================================
-- Co-op Mode migration 0020_memory_seen — who has seen which scrapbook photo
-- ===========================================================================
-- Run by Andrew in the Supabase SQL Editor (Co-op Mode project), after
-- taking the app's built-in JSON export as a backup. Run it in the SAME
-- Supabase project where 0001-0019 already ran. Do not run it in the
-- Bark Park Buddies project. Do not re-run 0001-0019.
--
-- What it does:
--   * adds table `memory_views`: one row per (photo, person) the first
--     time that person sees the photo fade in, in the scrapbook.
--     The scrapbook then plays the develop animation for a photo only
--     when the signed-in user has no row for it — so Juliette adding
--     a photo makes it fade in for Andrew the first time he opens
--     the scrapbook, and never again after that, on any device.
--     The adder's own new photo is NOT marked seen at add time: it
--     fades once for them through the local fresh path, then gets a
--     row when the animation plays.
--   * `memory_id` is bigint, NOT uuid: memories.id is
--     `bigint generated always as identity` (migration 0001), and a
--     foreign key has to match the referenced column's type exactly.
--   * one row per (memory_id, user_id), enforced by a unique
--     constraint, so re-marking a photo as seen is a harmless
--     no-op (the app upserts with ON CONFLICT DO NOTHING).
--   * deleting a photo deletes its view rows too (on delete cascade),
--     so no orphaned rows pile up.
--   * RLS: a member can only read their own rows and only insert
--     rows for themself, and only for photos in their own space (the
--     space is reached through the memory row, since the view rows
--     carry no space_id of their own). There are no update or delete
--     policies, so view rows can never be changed or removed through
--     the API — the cascade is the only way they go away.
--
-- Deploy order: run this migration FIRST, THEN push the code. The
-- code degrades gracefully if the table is not there yet (the
-- scrapbook falls back to the local fresh-only fade), but the
-- unseen-photo fade only starts working once the migration has run.
-- ===========================================================================

-- ---------------------------------------------------------------------------
-- Seen-photos table
-- ---------------------------------------------------------------------------

create table if not exists memory_views (
  id uuid primary key default gen_random_uuid(),
  -- bigint, matching memories.id (migration 0001: bigint identity).
  memory_id bigint not null references memories (id) on delete cascade,
  -- The auth uid of the person who saw it (same pattern as the
  -- feedback table's user_id).
  user_id uuid not null,
  viewed_at timestamptz not null default now(),
  unique (memory_id, user_id)
);

-- ---------------------------------------------------------------------------
-- Row Level Security
-- ---------------------------------------------------------------------------

alter table memory_views enable row level security;

-- A member reads only their own view rows, and only for photos in
-- their own space. The space check goes through the memory row;
-- memory_views carries no space_id of its own.
drop policy if exists "Members read their own seen photos" on memory_views;
create policy "Members read their own seen photos"
  on memory_views for select
  to authenticated
  using (
    user_id = auth.uid()
    and exists (
      select 1 from public.memories m
      where m.id = memory_views.memory_id
        and m.space_id = public.my_space_id()
    )
  );

-- A member marks photos seen only as themself, and only for photos
-- in their own space.
drop policy if exists "Members mark their own photos seen" on memory_views;
create policy "Members mark their own photos seen"
  on memory_views for insert
  to authenticated
  with check (
    user_id = auth.uid()
    and exists (
      select 1 from public.memories m
      where m.id = memory_views.memory_id
        and m.space_id = public.my_space_id()
    )
  );

-- No update or delete policies on purpose: view rows are append-only
-- and disappear only when their photo is deleted (on delete cascade).

-- Table-level access for signed-in users (RLS still filters every row).
grant select, insert on memory_views to authenticated;
