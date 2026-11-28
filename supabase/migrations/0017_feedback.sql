-- ===========================================================================
-- Co-op Mode migration 0017_feedback — feedback queue + admin role
-- ===========================================================================
-- Run by Andrew in the Supabase SQL Editor (Co-op Mode project), after
-- taking the app's built-in JSON export as a backup. Run it in the SAME
-- Supabase project where 0001-0016 already ran. Do not run it in the
-- Bark Park Buddies project. Do not re-run 0001-0016.
--
-- What it does:
--   * adds `role` ('member' | 'admin', default 'member') to profiles.
--     Existing profile upserts insert without a role, so they keep
--     'member'; the admin flag is set with a separate one-line
--     update (see below — NOT in this file, so it never runs by
--     accident on a fresh database).
--   * adds table `feedback`: one row per piece of feedback any
--     signed-in user sends (something they liked, a feature
--     request, or something that isn't working), with the
--     submitter's name and space name snapshotted onto the row.
--     The snapshot matters: the admin reads feedback from ALL
--     spaces, and a join back to profiles would not resolve across
--     spaces under the space-scoped profiles policies, so each row
--     has to carry its own context.
--   * RLS on feedback: anyone signed in can send feedback and read
--     their own rows; only admins can read the whole queue, flip
--     is_resolved, or delete a row. The admin check reads profiles,
--     whose policies never reference feedback, so there is no RLS
--     recursion (profiles policies only call my_space_id()).
--
-- Deploy order: run this migration FIRST (plus the role update
-- below), THEN push the code. The code reads the new `role` column
-- on the profile select, so code deployed first would fail it.
--
-- The admin flag (run separately, after this migration). Grant by
-- user id, never by display name: names repeat across spaces once
-- the app is public, but ids don't. Find the id in the dashboard
-- under Authentication > Users, or with:
--   select id, display_name from public.profiles where display_name = 'Andrew';
-- (read-only lookup only), then run:
--   update public.profiles set role = 'admin' where id = '<uuid>';
-- Migration 0018 adds a trigger so a signed-in user can never
-- change anyone's role through the API, admin or not.
-- ===========================================================================

-- ---------------------------------------------------------------------------
-- Admin role on profiles
-- ---------------------------------------------------------------------------

alter table profiles
  add column if not exists role text not null default 'member'
    check (role in ('member', 'admin'));

-- ---------------------------------------------------------------------------
-- Feedback table
-- ---------------------------------------------------------------------------

create table if not exists feedback (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  user_id uuid not null,
  space_id uuid,
  -- Snapshotted at submit time: the admin reads across spaces, so
  -- the row carries its own who/where instead of joining profiles.
  submitted_by text,
  space_name text,
  kind text not null check (kind in ('like', 'feature', 'bug')),
  message text not null
    check (char_length(message) between 1 and 1000),
  -- Short browser/OS label, e.g. "iPhone · Safari".
  device_info text,
  is_resolved boolean not null default false
);

-- ---------------------------------------------------------------------------
-- Row Level Security
-- ---------------------------------------------------------------------------

alter table feedback enable row level security;

-- Anyone signed in can send feedback, but only as themselves.
drop policy if exists "Users can send their own feedback" on feedback;
create policy "Users can send their own feedback"
  on feedback for insert
  to authenticated
  with check (user_id = auth.uid());

-- Anyone signed in can read their own rows; admins read the whole
-- queue. The admin check reads profiles, whose policies never
-- reference feedback, so this cannot recurse.
drop policy if exists "Users read their own feedback, admins read all" on feedback;
create policy "Users read their own feedback, admins read all"
  on feedback for select
  to authenticated
  using (
    user_id = auth.uid()
    or exists (
      select 1 from public.profiles p
      where p.id = auth.uid() and p.role = 'admin'
    )
  );

-- Only admins can mark feedback resolved or reopen it.
drop policy if exists "Admins can resolve feedback" on feedback;
create policy "Admins can resolve feedback"
  on feedback for update
  to authenticated
  using (
    exists (
      select 1 from public.profiles p
      where p.id = auth.uid() and p.role = 'admin'
    )
  )
  with check (
    exists (
      select 1 from public.profiles p
      where p.id = auth.uid() and p.role = 'admin'
    )
  );

-- Only admins can delete a feedback row.
drop policy if exists "Admins can delete feedback" on feedback;
create policy "Admins can delete feedback"
  on feedback for delete
  to authenticated
  using (
    exists (
      select 1 from public.profiles p
      where p.id = auth.uid() and p.role = 'admin'
    )
  );
