-- ===========================================================================
-- Co-op Mode migration 0022_dinner_cooked_link — link dinners to their
-- cooked log, and notes on place ratings
-- ===========================================================================
-- Run by Andrew in the Supabase SQL Editor (Co-op Mode project), after
-- taking the app's built-in JSON export as a backup. Run it in the SAME
-- Supabase project where 0001-0021 already ran. Do not run it in the
-- Bark Park Buddies project. Do not re-run 0001-0021.
--
-- What it does:
--   * adds `dinner_proposal_id` to `cooked_dishes`: the dinner
--     suggestion a cooked dish was logged from, when it came from
--     one (null for dishes logged straight from a recipe idea or
--     from the Cooked together form). The type is bigint, matching
--     dinner_proposals.id (migration 0001: bigint identity), and a
--     foreign key has to match the referenced column's type exactly.
--   * deleting a dinner does NOT delete its cooked record: the
--     foreign key is ON DELETE SET NULL, so the dish stays in
--     Cooked together with its ratings, just unlinked.
--   * a unique partial index on dinner_proposal_id means one dinner
--     can link to at most one cooked dish — tapping "Cooked it"
--     twice, or editing the dinner after logging it, can no longer
--     create a second copy.
--   * adds `note` to `place_ratings`, mirroring dish_ratings.note
--     (migration 0012): an optional short thought with a place
--     rating ("great patio", "too loud"). Dish notes already had
--     their column since 0012; only the place side needed one.
--
-- No backfill: dishes logged before this migration have no link,
-- and the app keeps matching those on title and night, as before,
-- so nothing already logged moves or disappears.
--
-- Deploy order: run this migration FIRST, THEN push the code. The
-- code degrades gracefully if the columns are not there yet (the
-- dinner link is only sent when it has a value, and place notes
-- fall back to stars-only), but linking and place notes only start
-- working once the migration has run.
-- ===========================================================================

-- ---------------------------------------------------------------------------
-- Dinner -> cooked dish link
-- ---------------------------------------------------------------------------

alter table cooked_dishes
  add column if not exists dinner_proposal_id bigint
    references dinner_proposals (id) on delete set null;

-- One cooked dish per dinner (nulls never collide, so the partial
-- index only constrains rows that actually have a link).
create unique index if not exists cooked_dishes_dinner_proposal_unique
  on cooked_dishes (dinner_proposal_id)
  where dinner_proposal_id is not null;

-- ---------------------------------------------------------------------------
-- Notes on place ratings
-- ---------------------------------------------------------------------------

alter table place_ratings
  add column if not exists note text not null default '';
