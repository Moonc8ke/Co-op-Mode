-- ===========================================================================
-- Co-op Mode migration 0021_place_ratings — star ratings on Places to Try
-- ===========================================================================
-- Run by Andrew in the Supabase SQL Editor (Co-op Mode project), after
-- taking the app's built-in JSON export as a backup. Run it in the SAME
-- Supabase project where 0001-0020 already ran. Do not run it in the
-- Bark Park Buddies project. Do not re-run 0001-0020.
--
-- What it does:
--   * adds table `place_ratings`: one rating per person per place.
--     stars is 1-5, same as cooked-dish ratings (migration 0012).
--     The unique index on (place_id, lower(rated_by)) means each
--     person has exactly one rating per place — rating again
--     overwrites it — and names compare case-insensitively.
--   * `place_id` is bigint, NOT uuid: items.id is
--     `bigint generated always as identity` (migration 0001), and a
--     foreign key has to match the referenced column's type exactly.
--   * deleting a place deletes its ratings too (on delete cascade),
--     so no orphaned rows pile up.
--   * RLS: a member can only read or write ratings for places in
--     their own space. The space is reached through the place row,
--     since the rating rows carry no space_id of their own — the
--     same pattern as memory_views (migration 0020). The single
--     for-all policy covers the upsert path too: rating again
--     updates the existing row, which needs the update privilege.
--
-- Deploy order: run this migration FIRST, THEN push the code. The
-- code degrades gracefully if the table is not there yet (the
-- place detail shows no ratings section until the table exists),
-- but rating only starts working once the migration has run.
-- ===========================================================================

-- ---------------------------------------------------------------------------
-- Place ratings table
-- ---------------------------------------------------------------------------

create table if not exists place_ratings (
  id uuid primary key default gen_random_uuid(),
  -- bigint, matching items.id (migration 0001: bigint identity).
  place_id bigint not null references items (id) on delete cascade,
  rated_by text not null,
  stars smallint not null check (stars between 1 and 5),
  created_at timestamptz not null default now()
);

-- One rating per person per place (case-insensitive on the name).
create unique index if not exists place_ratings_place_person_unique
  on place_ratings (place_id, lower(rated_by));

-- ---------------------------------------------------------------------------
-- Row Level Security
-- ---------------------------------------------------------------------------

alter table place_ratings enable row level security;

-- Space members can read and write ratings, but only for places in
-- their own space. The space check goes through the place row;
-- place_ratings carries no space_id of its own.
drop policy if exists "Space members can read and write" on place_ratings;
create policy "Space members can read and write"
  on place_ratings for all
  to authenticated
  using (
    exists (
      select 1 from public.items i
      where i.id = place_ratings.place_id
        and i.space_id = public.my_space_id()
    )
  )
  with check (
    exists (
      select 1 from public.items i
      where i.id = place_ratings.place_id
        and i.space_id = public.my_space_id()
    )
  );

-- Table-level access for signed-in users (RLS still filters every row).
grant select, insert, update, delete on place_ratings to authenticated;
