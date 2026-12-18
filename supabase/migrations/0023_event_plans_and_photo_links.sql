-- ===========================================================================
-- Co-op Mode migration 0023_event_plans_and_photo_links
-- Trip plans inside events + scrapbook photos linked to events
-- ===========================================================================
-- Run by Andrew in the Supabase SQL Editor (Co-op Mode project), after
-- taking the app's built-in JSON export as a backup. Run it in the SAME
-- Supabase project where 0001-0022 already ran. Do not run it in the
-- Bark Park Buddies project. Do not re-run 0001-0022.
--
-- What it does:
--   * adds table `event_plans`: one row per thing you want to do
--     inside an event (a hike, a restaurant, a scenic drive on a
--     trip). title is the idea, note is an optional detail or link,
--     is_done / done_by / done_at track checking it off. Done plans
--     stay attached to the event as a record of the trip.
--   * event_id is bigint, matching events.id (migration 0001:
--     bigint identity). Deleting an event deletes its plans too
--     (on delete cascade), so no orphaned rows pile up.
--   * space_id is on the table from the start, with the same
--     space-scoped RLS as grocery_items (migration 0011): each
--     space sees only its own rows.
--   * adds `event_id` to `memories`: the event a scrapbook photo
--     belongs to, when it was linked to one (null for unlinked
--     photos, which is every photo added before this migration).
--     Deleting an event does NOT delete its photos: the foreign
--     key is ON DELETE SET NULL, so the memory stays in the
--     scrapbook, just unlinked.
--
-- Deploy order: run this migration FIRST, THEN push the code. The
-- code degrades gracefully if the table/column are not there yet
-- (the Trip plans section shows a short "needs a quick database
-- update" note instead of plans, and photo linking quietly does
-- nothing), but both features only start working once the
-- migration has run.
-- ===========================================================================

-- ---------------------------------------------------------------------------
-- Trip plans inside events
-- ---------------------------------------------------------------------------

create table if not exists event_plans (
  id bigint generated always as identity primary key,
  -- bigint, matching events.id (migration 0001: bigint identity).
  event_id bigint not null references events (id) on delete cascade,
  title text not null,
  note text not null default '',
  is_done boolean not null default false,
  done_by text,
  done_at timestamptz,
  created_by text,
  space_id uuid references spaces (id),
  created_at timestamptz not null default now()
);

create index if not exists event_plans_event_idx
  on event_plans (event_id, id);

-- ---------------------------------------------------------------------------
-- Row Level Security: each space sees only its own rows.
-- A user with no space (my_space_id() IS NULL) sees nothing.
-- ---------------------------------------------------------------------------

alter table event_plans enable row level security;

drop policy if exists "Space members can read and write" on event_plans;
create policy "Space members can read and write"
  on event_plans for all
  to authenticated
  using (space_id = public.my_space_id())
  with check (space_id = public.my_space_id());

-- Table-level access for signed-in users (RLS still filters every row).
grant select, insert, update, delete on event_plans to authenticated;

-- ---------------------------------------------------------------------------
-- Scrapbook photos linked to an event
-- ---------------------------------------------------------------------------

alter table memories
  add column if not exists event_id bigint
    references events (id) on delete set null;

create index if not exists memories_event_idx
  on memories (event_id)
  where event_id is not null;
