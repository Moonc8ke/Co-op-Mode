import type { SupabaseClient } from "@supabase/supabase-js";
import type {
  BackupPayload,
  CalEvent,
  Category,
  CookedDish,
  Craving,
  CravingKind,
  DinnerProposal,
  EventPlan,
  DishRating,
  Feedback,
  FeedbackKind,
  GroceryItem,
  Item,
  ItemStatus,
  Memory,
  Person,
  PlaceRating,
  Profile,
  Season,
  SpaceInfo,
  SpaceKind,
  TellYouLater,
  TellYouLaterKind,
} from "./types";

export const SCRAPBOOK_BUCKET = "scrapbook-photos";

const isValidDate = (s: unknown): s is string =>
  typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s);

/** A name from a backup row: any non-empty string (free-form since
 * migration 0009), trimmed, or null when the value isn't usable. */
const asName = (v: unknown): string | null =>
  typeof v === "string" && v.trim() ? v.trim().slice(0, 40) : null;

/* ---------------- Profile (who is signed in) ---------------- */

/** Reads the signed-in account's profile row, or null when they have not
 * picked a name yet. Throws when the profiles table is missing (run
 * migration 0003) or the request fails. */
export async function getMyProfile(
  supabase: SupabaseClient,
): Promise<Profile | null> {
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return null;
  const { data, error } = await supabase
    .from("profiles")
    .select("*")
    .eq("id", user.id)
    .maybeSingle();
  if (error) throw error;
  return data as Profile | null;
}

/** The signed-in user's space id, read from their profiles row and
 * cached once per session (keyed by auth user id, so signing in as
 * someone else re-reads it). Null when the account has no space yet.
 * Needs migration 0007_spaces.sql — before it ran, profiles has no
 * space_id column and this returns null. Reading the row works under
 * the new policies because the row's own space_id equals
 * my_space_id(). */
let cachedSpaceId: { userId: string; spaceId: string | null } | null = null;

export async function getMySpaceId(
  supabase: SupabaseClient,
): Promise<string | null> {
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return null;
  if (cachedSpaceId?.userId === user.id) return cachedSpaceId.spaceId;
  const profile = await getMyProfile(supabase);
  const spaceId = profile?.space_id ?? null;
  cachedSpaceId = { userId: user.id, spaceId };
  return spaceId;
}

/** localStorage key where the login page stashes an invite code
 * from a shared link (?invite=…), so the space-setup flow can
 * prefill it after sign-in. */
export const INVITE_CODE_STORAGE_KEY = "couples-app-invite-code";

/** Friendly message shown when a name is already taken in the space.
 * Thrown by setMyProfile and surfaced verbatim by the identity
 * pickers (full modal and mini chooser), so the user can pick another
 * name instead of seeing a raw database error. */
export const NAME_TAKEN_MESSAGE =
  "That name's already taken in your space, try another one";

/** Shown when saving a name fails because the account isn't part of
 * a space yet (no profiles row, so no space_id). The profiles
 * upsert fails migration 0007's WITH CHECK — null never satisfies
 * it — so the account needs a space assigned in SQL first. */
export const NO_SPACE_MESSAGE =
  "This account isn't part of a space yet. Ask the person who shared the app with you to add it, then try again.";

/** True when another member of the signed-in user's space already
 * uses this name (compared case-insensitively, trimmed). The user's
 * own current name doesn't count — re-saving it is fine. Returns
 * false when the account has no space yet (nothing to compare
 * against) or the lookup fails; the unique index from migration
 * 0010 is the backstop in that case. */
export async function isNameTaken(
  supabase: SupabaseClient,
  candidate: string,
): Promise<boolean> {
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return false;
  const spaceId = await getMySpaceId(supabase);
  if (!spaceId) return false;
  const wanted = candidate.trim().toLowerCase();
  if (!wanted) return false;
  const { data, error } = await supabase
    .from("profiles")
    .select("id, display_name")
    .eq("space_id", spaceId);
  if (error || !data) return false;
  return (data as Array<{ id: string; display_name: string }>).some(
    (p) => p.id !== user.id && p.display_name.toLowerCase() === wanted,
  );
}

/** Saves (or changes) the signed-in account's name. Upserts by the
 * auth user id, so changing names later just overwrites the one row.
 * Includes the user's space_id, or the upsert fails the new profiles
 * policy's WITH CHECK (space_id = my_space_id()) from migration 0007.
 * A brand-new account with no space yet cannot save a name — it needs
 * a space assigned in SQL first (an invite flow is still to come).
 * Names are free-form since migration 0009 — any name, any number of
 * people per space — and unique within a space since migration 0010:
 * a name another member already uses is rejected here, and the
 * unique index is the backstop if two people pick the same name at
 * the same moment. */
export async function setMyProfile(
  supabase: SupabaseClient,
  displayName: Person,
): Promise<void> {
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) throw new Error("You need to be signed in.");
  const name = displayName.trim();
  if (!name) throw new Error("Please enter a name first.");
  if (await isNameTaken(supabase, name)) {
    throw new Error(NAME_TAKEN_MESSAGE);
  }
  const { error } = await supabase.from("profiles").upsert({
    id: user.id,
    display_name: name,
    space_id: await getMySpaceId(supabase),
  });
  if (error) {
    // Race backstop: two people picking the same name at the same
    // moment both pass the check above, and the unique index rejects
    // the second save. Say so plainly instead of the raw error.
    if (
      error.code === "23505" ||
      /duplicate key value/i.test(error.message ?? "")
    ) {
      throw new Error(NAME_TAKEN_MESSAGE);
    }
    throw error;
  }
}

/** The signed-in user's space name (e.g. "Andrew and Juliette's
 * space"), or null when the account has no space yet. The name is
 * derived from the space's members (see deriveSpaceName), so it
 * grows as people join and follows a name change — the stored
 * `name` column in the spaces table is only a creation-time label.
 * Needs migration 0015_invites.sql for the kind/family columns; if
 * it hasn't run yet, the full select fails and the stored name is
 * used instead, so the header never breaks mid-deploy. */
export async function getMySpaceName(
  supabase: SupabaseClient,
): Promise<string | null> {
  const info = await getMySpaceInfo(supabase);
  if (!info) return null;
  return deriveSpaceName(
    info.kind,
    info.family_name,
    info.member_names,
    info.stored_name,
  );
}

/* ---------------- Invites & space names (migration 0015) ---------------- */

/** Friendly messages for the invite flow, surfaced verbatim by the
 * space-setup modal. */
export const INVITE_CODE_INVALID_MESSAGE =
  "That code didn't work — check it and try again.";
export const INVITE_CODE_EXPIRED_MESSAGE =
  "That code has expired. Ask someone in the space to share a fresh one.";
export const INVITES_NOT_READY_MESSAGE =
  "The invites update (migration 0015) hasn't run in Supabase yet — run it first, then try again.";

/** The display name of a space, derived from its members so it
 * always matches who is actually in it. A family space is "the
 * Smith family space"; a relationship space is "Brian's space",
 * "Brian and Luisa's space", or "Brian, Luisa, and Sarah's space"
 * as members join. Falls back to the stored creation-time label
 * when a relationship space has no member names to derive from. */
export function deriveSpaceName(
  kind: SpaceKind,
  familyName: string | null,
  memberNames: string[],
  storedName?: string | null,
): string {
  if (kind === "family") {
    const last = (familyName ?? "").trim();
    if (last) return `the ${last} family space`;
    return storedName ?? "the family space";
  }
  const names = memberNames.map((n) => n.trim()).filter(Boolean);
  if (names.length === 0) return storedName ?? "Our space";
  if (names.length === 1) return `${names[0]}'s space`;
  if (names.length === 2) return `${names[0]} and ${names[1]}'s space`;
  return `${names.slice(0, -1).join(", ")}, and ${names[names.length - 1]}'s space`;
}

/** The signed-in user's space: kind, family name, invite code and
 * expiry, and the member names the display name is derived from.
 * Null when the account has no space yet. Members can read their
 * own space's row and each other's profiles under the space-scoped
 * policies (migration 0007). */
export async function getMySpaceInfo(
  supabase: SupabaseClient,
): Promise<SpaceInfo | null> {
  const spaceId = await getMySpaceId(supabase);
  if (!spaceId) return null;
  const { data: space, error } = await supabase
    .from("spaces")
    .select("name, kind, family_name, invite_code, invite_expires_at")
    .eq("id", spaceId)
    .maybeSingle();
  if (error) {
    // Migration 0015 hasn't run yet, so the kind/family columns
    // don't exist and the select fails. Fall back to the stored
    // name rather than leaving the header blank.
    if (/kind|family_name|invite_expires_at/i.test(error.message ?? "")) {
      const fallback = await supabase
        .from("spaces")
        .select("name")
        .eq("id", spaceId)
        .maybeSingle();
      if (fallback.error) throw fallback.error;
      if (!fallback.data) return null;
      return {
        id: spaceId,
        kind: "relationship",
        family_name: null,
        invite_code: null,
        invite_expires_at: null,
        member_names: [],
        stored_name: fallback.data.name as string | null,
      };
    }
    throw error;
  }
  if (!space) return null;
  const row = space as {
    name: string | null;
    kind: string | null;
    family_name: string | null;
    invite_code: string | null;
    invite_expires_at: string | null;
  };
  // A failed member lookup must not hide the space itself; the
  // derived name just falls back to the stored label.
  let memberNames: string[] = [];
  try {
    const { data: members, error: membersError } = await supabase
      .from("profiles")
      .select("display_name")
      .eq("space_id", spaceId)
      .order("created_at", { ascending: true });
    if (!membersError && members) {
      memberNames = (
        members as Array<{ display_name: string }>
      ).map((m) => m.display_name);
    }
  } catch {
    memberNames = [];
  }
  return {
    id: spaceId,
    kind: row.kind === "family" ? "family" : "relationship",
    family_name: row.family_name,
    invite_code: row.invite_code,
    invite_expires_at: row.invite_expires_at,
    member_names: memberNames,
    stored_name: row.name,
  };
}

/** Clears the cached space id (see getMySpaceId). Creating or
 * joining a space changes it, and the cached null from before would
 * otherwise stick for the rest of the session. */
function clearCachedSpaceId(): void {
  cachedSpaceId = null;
}

/** Turns a database error from one of the invite RPCs into a
 * message written for the user. The RPCs raise short codes
 * (CODE_NOT_FOUND, CODE_EXPIRED, NAME_TAKEN) that PostgREST
 * surfaces in the error message. */
function mapInviteRpcError(error: { message?: string; code?: string }): Error {
  const msg = error.message ?? "";
  if (/CODE_EXPIRED/.test(msg)) return new Error(INVITE_CODE_EXPIRED_MESSAGE);
  if (/CODE_NOT_FOUND/.test(msg)) return new Error(INVITE_CODE_INVALID_MESSAGE);
  if (/NAME_TAKEN/.test(msg)) return new Error(NAME_TAKEN_MESSAGE);
  if (/Could not find the function/i.test(msg) || error.code === "PGRST202") {
    return new Error(INVITES_NOT_READY_MESSAGE);
  }
  return new Error(msg || "That didn't work. Please try again.");
}

/** Creates a space for a spaceless account and saves their first
 * name onto it in one step (the profiles upsert needs a space, so
 * the two can't happen separately). A relationship space is named
 * after its members; a family space needs a last name. Returns the
 * new space id and its invite code, which expires in 7 days.
 * Needs migration 0015_invites.sql (the create_space function). */
export async function createMySpace(
  supabase: SupabaseClient,
  args: {
    kind: SpaceKind;
    displayName: Person;
    familyName?: string;
  },
): Promise<{
  spaceId: string;
  inviteCode: string;
  inviteExpiresAt: string;
}> {
  const { data, error } = await supabase.rpc("create_space", {
    p_kind: args.kind,
    p_display_name: args.displayName.trim(),
    p_family_name: (args.familyName ?? "").trim() || null,
  });
  if (error) throw mapInviteRpcError(error);
  const row = (Array.isArray(data) ? data[0] : data) as
    | {
        space_id: string;
        invite_code: string;
        invite_expires_at: string;
      }
    | undefined;
  if (!row) throw new Error("That didn't save. Please try again.");
  clearCachedSpaceId();
  return {
    spaceId: row.space_id,
    inviteCode: row.invite_code,
    inviteExpiresAt: row.invite_expires_at,
  };
}

/** Joins a space with its invite code and saves the joiner's first
 * name onto it in one step. The code must exist and be inside its
 * 7-day window; a name another member already uses is refused with
 * the usual "already taken" message. Needs migration
 * 0015_invites.sql (the join_space_by_code function). */
export async function joinSpaceByCode(
  supabase: SupabaseClient,
  args: { code: string; displayName: Person },
): Promise<{ spaceId: string }> {
  const { data, error } = await supabase.rpc("join_space_by_code", {
    p_code: args.code.trim(),
    p_display_name: args.displayName.trim(),
  });
  if (error) throw mapInviteRpcError(error);
  const row = (Array.isArray(data) ? data[0] : data) as
    | { space_id: string }
    | undefined;
  if (!row) throw new Error("That didn't save. Please try again.");
  clearCachedSpaceId();
  return { spaceId: row.space_id };
}

/** Swaps in a fresh invite code for the signed-in user's space,
 * with a new 7-day expiry; the old code stops working at once.
 * Any member can do this. Needs migration 0015_invites.sql (the
 * regenerate_invite_code function). */
export async function regenerateInviteCode(
  supabase: SupabaseClient,
): Promise<{ inviteCode: string; inviteExpiresAt: string }> {
  const { data, error } = await supabase.rpc("regenerate_invite_code");
  if (error) throw mapInviteRpcError(error);
  const row = (Array.isArray(data) ? data[0] : data) as
    | {
        invite_code: string;
        invite_expires_at: string;
      }
    | undefined;
  if (!row) throw new Error("That didn't save. Please try again.");
  return {
    inviteCode: row.invite_code,
    inviteExpiresAt: row.invite_expires_at,
  };
}

/* ---------------- Reads ---------------- */

export async function listItems(supabase: SupabaseClient): Promise<Item[]> {
  const spaceId = await getMySpaceId(supabase);
  // A spaceless account has no rows by definition. Return early:
  // `.eq("space_id", null)` sends `space_id=eq.null`, which
  // PostgREST rejects, so querying here would throw and the home
  // page would show its load-error banner.
  if (!spaceId) return [];
  const { data, error } = await supabase
    .from("items")
    .select("*")
    .eq("space_id", spaceId)
    .order("id", { ascending: true });
  if (error) throw error;
  return data as Item[];
}

export async function listEvents(supabase: SupabaseClient): Promise<CalEvent[]> {
  const spaceId = await getMySpaceId(supabase);
  // A spaceless account has no rows by definition. Return early:
  // `.eq("space_id", null)` sends `space_id=eq.null`, which
  // PostgREST rejects, so querying here would throw and the home
  // page would show its load-error banner.
  if (!spaceId) return [];
  const { data, error } = await supabase
    .from("events")
    .select("*")
    .eq("space_id", spaceId)
    .order("event_date", { ascending: true })
    .order("event_time", { ascending: true });
  if (error) throw error;
  // Normalize bigint ids to numbers: PostgREST can return bigint as
  // string, and strict-equality matching against memories.event_id
  // would then silently never match.
  return (data as CalEvent[]).map((e) => ({ ...e, id: Number(e.id) }));
}

export async function listDinnerProposals(
  supabase: SupabaseClient,
): Promise<DinnerProposal[]> {
  const spaceId = await getMySpaceId(supabase);
  // A spaceless account has no rows by definition. Return early:
  // `.eq("space_id", null)` sends `space_id=eq.null`, which
  // PostgREST rejects, so querying here would throw and the home
  // page would show its load-error banner.
  if (!spaceId) return [];
  const { data, error } = await supabase
    .from("dinner_proposals")
    .select("*")
    .eq("space_id", spaceId)
    .order("dinner_date", { ascending: true, nullsFirst: false })
    .order("id", { ascending: false });
  if (error) throw error;
  return data as DinnerProposal[];
}

/** How long a scrapbook signed URL stays valid, in seconds (1 hour).
 * The home page re-signs on every load, so a short life is fine and
 * limits how useful a copied link is after the fact. */
const SIGNED_PHOTO_URL_TTL_SECONDS = 3600;

/** Turns stored scrapbook paths into short-lived signed URLs for
 * display. The bucket is private (migration 0014), so public URLs no
 * longer work — signing needs the SELECT policy from that migration.
 * Paths that fail to sign (e.g. the file was removed) come back as
 * null and the photo renders as its caption-only placeholder. */
async function signPhotoUrls(
  supabase: SupabaseClient,
  paths: (string | null)[],
): Promise<(string | null)[]> {
  const toSign = [...new Set(paths.filter((p): p is string => p !== null))];
  if (toSign.length === 0) return paths.map(() => null);
  const { data, error } = await supabase.storage
    .from(SCRAPBOOK_BUCKET)
    .createSignedUrls(toSign, SIGNED_PHOTO_URL_TTL_SECONDS);
  if (error || !data) return paths.map(() => null);
  const byPath = new Map(
    data.map((entry) => [entry.path, entry.signedUrl ?? null]),
  );
  return paths.map((p) => (p === null ? null : (byPath.get(p) ?? null)));
}

function memoryFromRow(
  row: Record<string, unknown>,
  signedUrl: string | null,
): Memory {
  return {
    id: Number(row.id),
    caption: (row.caption as string) ?? "",
    memory_date: row.memory_date as string,
    space_id: (row.space_id as string | null) ?? null,
    event_id: row.event_id == null ? null : Number(row.event_id),
    image_url: signedUrl,
    mime_type: (row.mime_type as string | null) ?? null,
    created_at: row.created_at as string,
  };
}

export async function listMemories(
  supabase: SupabaseClient,
): Promise<Memory[]> {
  const spaceId = await getMySpaceId(supabase);
  // A spaceless account has no rows by definition. Return early:
  // `.eq("space_id", null)` sends `space_id=eq.null`, which
  // PostgREST rejects, so querying here would throw and the home
  // page would show its load-error banner.
  if (!spaceId) return [];
  const { data, error } = await supabase
    .from("memories")
    .select("*")
    .eq("space_id", spaceId)
    .order("memory_date", { ascending: false })
    .order("id", { ascending: false });
  if (error) throw error;
  const rows = data as Record<string, unknown>[];
  const signed = await signPhotoUrls(
    supabase,
    rows.map((row) => row.storage_path as string | null),
  );
  return rows.map((row, i) => memoryFromRow(row, signed[i] ?? null));
}

export async function listCravings(
  supabase: SupabaseClient,
): Promise<Craving[]> {
  const spaceId = await getMySpaceId(supabase);
  // A spaceless account has no rows by definition. Return early:
  // `.eq("space_id", null)` sends `space_id=eq.null`, which
  // PostgREST rejects, so querying here would throw and the home
  // page would show its load-error banner.
  if (!spaceId) return [];
  const { data, error } = await supabase
    .from("cravings")
    .select("*")
    .eq("space_id", spaceId)
    .order("id", { ascending: false });
  if (error) throw error;
  return data as Craving[];
}

export async function listTellYouLater(
  supabase: SupabaseClient,
): Promise<TellYouLater[]> {
  const spaceId = await getMySpaceId(supabase);
  // A spaceless account has no rows by definition. Return early:
  // `.eq("space_id", null)` sends `space_id=eq.null`, which
  // PostgREST rejects, so querying here would throw and the home
  // page would show its load-error banner.
  if (!spaceId) return [];
  const { data, error } = await supabase
    .from("tell_you_later")
    .select("*")
    .eq("space_id", spaceId)
    .order("created_at", { ascending: false });
  if (error) throw error;
  return data as TellYouLater[];
}

/* ---------------- Items ---------------- */

export async function addItem(
  supabase: SupabaseClient,
  args: {
    category: Category;
    title: string;
    notes?: string;
    season?: Season | null;
  },
): Promise<number> {
  const { data, error } = await supabase
    .from("items")
    .insert({
      category: args.category,
      title: args.title.trim(),
      notes: (args.notes ?? "").trim(),
      season: args.category === "seasonal" ? (args.season ?? null) : null,
      space_id: await getMySpaceId(supabase),
    })
    .select("id")
    .single();
  if (error) throw error;
  return data.id as number;
}

export async function setItemStatus(
  supabase: SupabaseClient,
  id: number,
  status: ItemStatus,
): Promise<void> {
  const { error } = await supabase
    .from("items")
    .update({
      status,
      done_at: status === "done" ? new Date().toISOString() : null,
    })
    .eq("id", id);
  if (error) throw error;
}

/** Edits a bucket-list item's title and notes, and — for seasonal
 * items — which season it belongs to, so a fall idea can move to
 * winter. Status and done_at are untouched, so editing never
 * un-does a checked-off item, and edits are silent: the push
 * function never notifies for item changes. No migration needed —
 * the season column has existed since migration 0001. */
export async function updateItem(
  supabase: SupabaseClient,
  id: number,
  args: { title: string; notes?: string; season?: Season | null },
): Promise<void> {
  const { error } = await supabase
    .from("items")
    .update({
      title: args.title.trim(),
      notes: (args.notes ?? "").trim(),
      ...(args.season !== undefined ? { season: args.season } : {}),
    })
    .eq("id", id);
  if (error) throw error;
}

export async function deleteItem(
  supabase: SupabaseClient,
  id: number,
): Promise<void> {
  const { error } = await supabase.from("items").delete().eq("id", id);
  if (error) throw error;
}

/** Moves unfinished seasonal items into another season (the season-change
 * carry-over). Only open seasonal items are moved. */
export async function carryOverItems(
  supabase: SupabaseClient,
  ids: number[],
  toSeason: Season,
): Promise<number> {
  if (ids.length === 0) return 0;
  const { data, error } = await supabase
    .from("items")
    .update({ season: toSeason })
    .eq("category", "seasonal")
    .eq("status", "idea")
    .in("id", ids)
    .select("id");
  if (error) throw error;
  return data.length;
}

/* ---------------- Events ---------------- */

export async function addEvent(
  supabase: SupabaseClient,
  args: {
    title: string;
    event_date: string;
    event_time?: string;
    location?: string;
    notes?: string;
    /** Opt this event in to a countdown in Coming up. Needs
     * migration 0013_event_countdown.sql; the insert is retried
     * without it when the column doesn't exist yet. */
    show_countdown?: boolean;
  },
): Promise<number> {
  const base = {
    title: args.title.trim(),
    event_date: args.event_date,
    event_time: (args.event_time ?? "").trim(),
    location: (args.location ?? "").trim(),
    notes: (args.notes ?? "").trim(),
    space_id: await getMySpaceId(supabase),
  };
  let { data, error } = await supabase
    .from("events")
    .insert({ ...base, show_countdown: args.show_countdown ?? false })
    .select("id")
    .single();
  if (error && /show_countdown/i.test(error.message ?? "")) {
    ({ data, error } = await supabase
      .from("events")
      .insert(base)
      .select("id")
      .single());
  }
  if (error) throw error;
  if (!data) throw new Error("That didn't save. Please try again.");
  return data.id as number;
}

export async function deleteEvent(
  supabase: SupabaseClient,
  id: number,
): Promise<void> {
  const { error } = await supabase.from("events").delete().eq("id", id);
  if (error) throw error;
}

/** Updates a plan's details (title, date, time, location, notes,
 * countdown opt-in). Works without any migration — the columns
 * already exist. When show_countdown is left out it is left alone;
 * when migration 0013 hasn't run yet, an update that includes it is
 * retried without it instead of failing. */
export async function updateEvent(
  supabase: SupabaseClient,
  id: number,
  args: {
    title: string;
    event_date: string;
    event_time?: string;
    location?: string;
    notes?: string;
    show_countdown?: boolean;
  },
): Promise<void> {
  const base = {
    title: args.title.trim(),
    event_date: args.event_date,
    event_time: (args.event_time ?? "").trim(),
    location: (args.location ?? "").trim(),
    notes: (args.notes ?? "").trim(),
  };
  const withCountdown =
    args.show_countdown !== undefined
      ? { ...base, show_countdown: args.show_countdown }
      : base;
  let { error } = await supabase
    .from("events")
    .update(withCountdown)
    .eq("id", id);
  if (error && /show_countdown/i.test(error.message ?? "")) {
    ({ error } = await supabase.from("events").update(base).eq("id", id));
  }
  if (error) throw error;
}

/** Marks a plan done (or moves it back to upcoming). Marking done
 * stamps done_at with now; undoing clears it. Needs migration
 * 0008_event_done.sql — without it the update fails because the
 * is_done column does not exist yet. */
export async function setEventDone(
  supabase: SupabaseClient,
  id: number,
  done: boolean,
): Promise<void> {
  const { error } = await supabase
    .from("events")
    .update({
      is_done: done,
      done_at: done ? new Date().toISOString() : null,
    })
    .eq("id", id);
  if (error) throw error;
}

/* ---------------- Dinner proposals ---------------- */

export async function proposeDinner(
  supabase: SupabaseClient,
  args: {
    title: string;
    notes?: string;
    suggested_by: Person;
    /** The night this dinner is for (YYYY-MM-DD), or null for no day. */
    dinner_date?: string | null;
    /** Space to tag the proposal with. Defaults to the signed-in
     * user's own space; the counter path passes the original
     * proposal's space instead. */
    space_id?: string | null;
  },
): Promise<number> {
  const { data, error } = await supabase
    .from("dinner_proposals")
    .insert({
      title: args.title.trim(),
      notes: (args.notes ?? "").trim(),
      suggested_by: args.suggested_by,
      status: "pending",
      dinner_date: args.dinner_date ?? null,
      space_id: args.space_id ?? (await getMySpaceId(supabase)),
    })
    .select("id")
    .single();
  if (error) throw error;
  return data.id as number;
}

/** Records the logged-in person's reply to a pending suggestion.
 * `me` is who is answering (the app knows this from their profile);
 * who suggested it is recorded on the proposal itself. */
export async function respondToDinnerProposal(
  supabase: SupabaseClient,
  id: number,
  response: "accepted" | "declined",
  me: Person,
): Promise<void> {
  const { data, error } = await supabase
    .from("dinner_proposals")
    .select("status")
    .eq("id", id)
    .single();
  if (error) throw error;
  if (data.status !== "pending") {
    throw new Error("That suggestion is no longer waiting for a reply.");
  }
  const { error: updateError } = await supabase
    .from("dinner_proposals")
    .update({
      status: response,
      responded_by: me,
      responded_at: new Date().toISOString(),
    })
    .eq("id", id);
  if (updateError) throw updateError;
}

/** Counters a pending suggestion with a new one from the logged-in
 * person. The original is marked countered, answered by the same
 * person. The counter is for the same night as the original. */
export async function counterDinnerProposal(
  supabase: SupabaseClient,
  id: number,
  args: { title: string; notes?: string },
  me: Person,
): Promise<number> {
  const { data, error } = await supabase
    .from("dinner_proposals")
    .select("status, dinner_date, space_id")
    .eq("id", id)
    .single();
  if (error) throw error;
  if (data.status !== "pending") {
    throw new Error("That suggestion is no longer waiting for a reply.");
  }
  const { error: updateError } = await supabase
    .from("dinner_proposals")
    .update({
      status: "countered",
      responded_by: me,
      responded_at: new Date().toISOString(),
    })
    .eq("id", id);
  if (updateError) throw updateError;
  return proposeDinner(supabase, {
    title: args.title,
    notes: args.notes,
    suggested_by: me,
    dinner_date: (data.dinner_date as string | null) ?? null,
    space_id: (data.space_id as string | null) ?? null,
  }).then(async (newId) => {
    const { error: linkError } = await supabase
      .from("dinner_proposals")
      .update({ counter_of_id: id })
      .eq("id", newId);
    if (linkError) throw linkError;
    return newId;
  });
}

export async function deleteDinnerProposal(
  supabase: SupabaseClient,
  id: number,
): Promise<void> {
  const { error } = await supabase
    .from("dinner_proposals")
    .delete()
    .eq("id", id);
  if (error) throw error;
}

/** Edits a dinner suggestion's text, night, and notes — including
 * one that was already accepted. The status is untouched, so an
 * accepted dinner stays accepted and needs no re-acceptance; it is
 * the same dinner, moved or reworded. The change stays silent: the
 * send-push function only notifies when a proposal's status leaves
 * "pending" for accepted/declined, which this never does. The edit
 * also carries over to the cooked dish this dinner was logged as
 * (migration 0022's dinner_proposal_id link), so the title and
 * night stay in step and tapping "Cooked it" again can't log a
 * second copy. Clearing the night leaves the cooked date alone,
 * since a dish needs a date. The carry-over is best effort: if the
 * link column isn't there yet the proposal edit still stands. */
export async function updateDinnerProposal(
  supabase: SupabaseClient,
  id: number,
  args: { title: string; dinner_date?: string | null; notes?: string },
): Promise<void> {
  const { error } = await supabase
    .from("dinner_proposals")
    .update({
      title: args.title.trim(),
      dinner_date: args.dinner_date ?? null,
      notes: (args.notes ?? "").trim(),
    })
    .eq("id", id);
  if (error) throw error;
  // Keep the linked cooked dish in step. The result is ignored on
  // purpose: a missing link column (migration 0022 not run) just
  // means there is nothing to sync, and the proposal edit above
  // is the part that matters.
  await supabase
    .from("cooked_dishes")
    .update({
      title: args.title.trim(),
      ...(args.dinner_date ? { cooked_date: args.dinner_date } : {}),
    })
    .eq("dinner_proposal_id", id);
}

/* ---------------- Cravings ---------------- */

export async function addCraving(
  supabase: SupabaseClient,
  args: {
    title: string;
    kind: CravingKind;
    note?: string;
    wanted_by: Person;
  },
): Promise<number> {
  const { data, error } = await supabase
    .from("cravings")
    .insert({
      title: args.title.trim(),
      kind: args.kind,
      note: (args.note ?? "").trim(),
      wanted_by: args.wanted_by,
      status: "open",
      space_id: await getMySpaceId(supabase),
    })
    .select("id")
    .single();
  if (error) throw error;
  return data.id as number;
}

/** Marks an open craving as fulfilled, recording who got it and an
 * optional note (e.g. where they found it). Throws when the craving is
 * no longer open. */
export async function fulfillCraving(
  supabase: SupabaseClient,
  id: number,
  args: { fulfilled_by: Person; fulfilled_note?: string },
): Promise<void> {
  const { data, error } = await supabase
    .from("cravings")
    .select("status")
    .eq("id", id)
    .single();
  if (error) throw error;
  if (data.status !== "open") {
    throw new Error("That craving was already taken care of.");
  }
  const { error: updateError } = await supabase
    .from("cravings")
    .update({
      status: "fulfilled",
      fulfilled_by: args.fulfilled_by,
      fulfilled_note: (args.fulfilled_note ?? "").trim(),
      fulfilled_at: new Date().toISOString(),
    })
    .eq("id", id);
  if (updateError) throw updateError;
}

export async function deleteCraving(
  supabase: SupabaseClient,
  id: number,
): Promise<void> {
  const { error } = await supabase.from("cravings").delete().eq("id", id);
  if (error) throw error;
}

/* ---------------- Tell you later ---------------- */

export async function addTellYouLater(
  supabase: SupabaseClient,
  args: {
    text: string;
    kind: TellYouLaterKind;
    note?: string;
    wanted_by: Person;
  },
): Promise<string> {
  const { data, error } = await supabase
    .from("tell_you_later")
    .insert({
      text: args.text.trim(),
      kind: args.kind,
      note: (args.note ?? "").trim(),
      wanted_by: args.wanted_by,
      is_done: false,
      space_id: await getMySpaceId(supabase),
    })
    .select("id")
    .single();
  if (error) throw error;
  return data.id as string;
}

/** Marks an open note as told / done / celebrated, recording who did
 * it. Throws when the note is already done. */
export async function markTellYouLaterDone(
  supabase: SupabaseClient,
  id: string,
  args: { done_by: Person },
): Promise<void> {
  const { data, error } = await supabase
    .from("tell_you_later")
    .select("is_done")
    .eq("id", id)
    .single();
  if (error) throw error;
  if (data.is_done) {
    throw new Error("That one was already taken care of.");
  }
  const { error: updateError } = await supabase
    .from("tell_you_later")
    .update({
      is_done: true,
      done_by: args.done_by,
      done_at: new Date().toISOString(),
    })
    .eq("id", id);
  if (updateError) throw updateError;
}

export async function deleteTellYouLater(
  supabase: SupabaseClient,
  id: string,
): Promise<void> {
  const { error } = await supabase
    .from("tell_you_later")
    .delete()
    .eq("id", id);
  if (error) throw error;
}

/* ---------------- Grocery list ---------------- */

export async function listGroceryItems(
  supabase: SupabaseClient,
): Promise<GroceryItem[]> {
  const spaceId = await getMySpaceId(supabase);
  // A spaceless account has no rows by definition. Return early:
  // `.eq("space_id", null)` sends `space_id=eq.null`, which
  // PostgREST rejects, so querying here would throw and the home
  // page would show its load-error banner.
  if (!spaceId) return [];
  const { data, error } = await supabase
    .from("grocery_items")
    .select("*")
    .eq("space_id", spaceId)
    .order("id", { ascending: false });
  if (error) throw error;
  return data as GroceryItem[];
}

export async function addGroceryItem(
  supabase: SupabaseClient,
  args: {
    title: string;
    note?: string;
    wanted_by: Person;
  },
): Promise<number> {
  const { data, error } = await supabase
    .from("grocery_items")
    .insert({
      title: args.title.trim(),
      note: (args.note ?? "").trim(),
      wanted_by: args.wanted_by,
      is_done: false,
      space_id: await getMySpaceId(supabase),
    })
    .select("id")
    .single();
  if (error) throw error;
  return data.id as number;
}

/** Checks an item off as picked up (or puts it back). Checking off
 * stamps done_by and done_at; undoing clears both. */
export async function setGroceryItemDone(
  supabase: SupabaseClient,
  id: number,
  done: boolean,
  doneBy: Person | null,
): Promise<void> {
  const { error } = await supabase
    .from("grocery_items")
    .update({
      is_done: done,
      done_by: done ? doneBy : null,
      done_at: done ? new Date().toISOString() : null,
    })
    .eq("id", id);
  if (error) throw error;
}

export async function deleteGroceryItem(
  supabase: SupabaseClient,
  id: number,
): Promise<void> {
  const { error } = await supabase
    .from("grocery_items")
    .delete()
    .eq("id", id);
  if (error) throw error;
}

/* ---------------- Cooked dishes & ratings ---------------- */

export async function listCookedDishes(
  supabase: SupabaseClient,
): Promise<CookedDish[]> {
  const spaceId = await getMySpaceId(supabase);
  // A spaceless account has no rows by definition. Return early:
  // `.eq("space_id", null)` sends `space_id=eq.null`, which
  // PostgREST rejects, so querying here would throw and the home
  // page would show its load-error banner.
  if (!spaceId) return [];
  const { data, error } = await supabase
    .from("cooked_dishes")
    .select("*")
    .eq("space_id", spaceId)
    .order("cooked_date", { ascending: false })
    .order("id", { ascending: false });
  if (error) throw error;
  return data as CookedDish[];
}

export async function listDishRatings(
  supabase: SupabaseClient,
): Promise<DishRating[]> {
  const spaceId = await getMySpaceId(supabase);
  // Same spaceless early return as the other list functions.
  if (!spaceId) return [];
  const { data, error } = await supabase
    .from("dish_ratings")
    .select("*")
    .eq("space_id", spaceId)
    .order("id", { ascending: true });
  if (error) throw error;
  return data as DishRating[];
}

/** Records a dish the space cooked together — from a recipe idea
 * (pass its item id) or a standalone title. The date defaults to
 * today. Needs migration 0012_cooked_ratings.sql. The dinner link
 * (migration 0022) is only sent when it has a value, so dishes
 * logged before that migration ran still insert cleanly. */
export async function addCookedDish(
  supabase: SupabaseClient,
  args: {
    title: string;
    cooked_date?: string;
    item_id?: number | null;
    dinner_proposal_id?: number | null;
    cooked_by?: Person | null;
  },
): Promise<number> {
  const { data, error } = await supabase
    .from("cooked_dishes")
    .insert({
      title: args.title.trim(),
      cooked_date: args.cooked_date ?? new Date().toISOString().slice(0, 10),
      item_id: args.item_id ?? null,
      ...(args.dinner_proposal_id
        ? { dinner_proposal_id: args.dinner_proposal_id }
        : {}),
      cooked_by: args.cooked_by ?? null,
      space_id: await getMySpaceId(supabase),
    })
    .select("id")
    .single();
  if (error) throw error;
  return data.id as number;
}

/** Logs an accepted dinner as a cooked dish, so it can be rated in
 * Cooked together without retyping it. The date is the dinner's
 * night when it has one, otherwise today; there is no recipe-idea
 * link (item_id stays null). The dinner link (migration 0022) is
 * stored when the proposal id is passed, and a dish already linked
 * to this dinner is returned instead of logging a second one.
 * Dishes logged before the migration have no link, so the old
 * title-and-night match stays as the fallback: when it finds one,
 * the link is healed onto that row, so a later edit to the dinner
 * can no longer strand a duplicate either. */
export async function logDinnerAsCooked(
  supabase: SupabaseClient,
  args: {
    title: string;
    dinner_date?: string | null;
    dinner_proposal_id?: number | null;
    cooked_by?: Person | null;
  },
): Promise<number> {
  const spaceId = await getMySpaceId(supabase);
  // Unreachable in the app (decided dinners only exist inside a
  // space), but guard anyway: `.eq("space_id", null)` sends
  // `space_id=eq.null`, which PostgREST rejects.
  if (!spaceId) throw new Error("This account isn't part of a space yet.");
  const cookedDate =
    args.dinner_date ?? new Date().toISOString().slice(0, 10);
  const title = args.title.trim();
  // Link first: one dinner links to at most one cooked dish
  // (migration 0022's unique index). A failed lookup — the link
  // column isn't there yet — just falls through to the old match.
  if (args.dinner_proposal_id) {
    const { data: linked, error: linkError } = await supabase
      .from("cooked_dishes")
      .select("id")
      .eq("space_id", spaceId)
      .eq("dinner_proposal_id", args.dinner_proposal_id)
      .limit(1);
    if (!linkError && linked && linked.length > 0) {
      return linked[0].id as number;
    }
  }
  let query = supabase
    .from("cooked_dishes")
    .select("id, dinner_proposal_id")
    .eq("space_id", spaceId)
    .ilike("title", title)
    .order("id", { ascending: false })
    .limit(1);
  if (args.dinner_date) query = query.eq("cooked_date", cookedDate);
  let { data: existing, error: lookupError } = await query;
  // The link column isn't there yet (migration 0022 not run):
  // retry the same match without it, so old dishes still reuse.
  // The retried rows carry no link, so they are treated as
  // unlinked below.
  if (lookupError && /dinner_proposal_id/.test(lookupError.message ?? "")) {
    let retry = supabase
      .from("cooked_dishes")
      .select("id")
      .eq("space_id", spaceId)
      .ilike("title", title)
      .order("id", { ascending: false })
      .limit(1);
    if (args.dinner_date) retry = retry.eq("cooked_date", cookedDate);
    const retryResult = await retry;
    if (retryResult.error) throw retryResult.error;
    existing = (retryResult.data ?? []).map((row) => ({
      ...row,
      dinner_proposal_id: null,
    }));
    lookupError = null;
  }
  if (lookupError) throw lookupError;
  if (existing && existing.length > 0) {
    const dish = existing[0] as { id: number; dinner_proposal_id: number | null };
    // Heal the link onto a pre-migration row so this dinner is
    // linked from here on. Best effort: if the column isn't there
    // yet the update fails silently and the dish is still reused.
    if (args.dinner_proposal_id && !dish.dinner_proposal_id) {
      await supabase
        .from("cooked_dishes")
        .update({ dinner_proposal_id: args.dinner_proposal_id })
        .eq("id", dish.id);
    }
    return dish.id;
  }
  return addCookedDish(supabase, {
    title,
    cooked_date: cookedDate,
    item_id: null,
    dinner_proposal_id: args.dinner_proposal_id ?? null,
    cooked_by: args.cooked_by ?? null,
  });
}

/** Sets (or changes) the signed-in person's star rating on a dish.
 * Each person has one rating per dish (migration 0012's unique
 * index), so rating again overwrites. The lookup is
 * case-insensitive on the name; the index is the backstop if two
 * ratings race and the second insert hits a 23505. The note is an
 * optional short thought with the rating, capped at 280
 * characters. */
export async function rateDish(
  supabase: SupabaseClient,
  args: {
    dish_id: number;
    rated_by: Person;
    stars: number;
    note?: string;
  },
): Promise<void> {
  const stars = Math.max(1, Math.min(5, Math.round(args.stars)));
  const name = args.rated_by.trim();
  const note = (args.note ?? "").trim().slice(0, 280);
  if (!name) throw new Error("You need a name to rate a dish.");
  const { data: existing } = await supabase
    .from("dish_ratings")
    .select("id")
    .eq("dish_id", args.dish_id)
    .ilike("rated_by", name)
    .maybeSingle();
  if (existing) {
    const { error } = await supabase
      .from("dish_ratings")
      .update({ stars, note })
      .eq("id", (existing as { id: number }).id);
    if (error) throw error;
    return;
  }
  const { error } = await supabase.from("dish_ratings").insert({
    dish_id: args.dish_id,
    rated_by: name,
    stars,
    note,
    space_id: await getMySpaceId(supabase),
  });
  if (error) {
    // Race backstop: another rating for the same dish and name
    // landed first and the unique index rejected this insert.
    // Update the row that won instead of showing a raw error.
    if (
      error.code === "23505" ||
      /duplicate key value/i.test(error.message ?? "")
    ) {
      const { data: winner } = await supabase
        .from("dish_ratings")
        .select("id")
        .eq("dish_id", args.dish_id)
        .ilike("rated_by", name)
        .maybeSingle();
      if (winner) {
        const { error: updateError } = await supabase
          .from("dish_ratings")
          .update({ stars, note })
          .eq("id", (winner as { id: number }).id);
        if (updateError) throw updateError;
        return;
      }
    }
    throw error;
  }
}

/** Deletes a cooked dish; its ratings go with it (on delete
 * cascade). */
export async function deleteCookedDish(
  supabase: SupabaseClient,
  id: number,
): Promise<void> {
  const { error } = await supabase
    .from("cooked_dishes")
    .delete()
    .eq("id", id);
  if (error) throw error;
}

/* ---------------- Place ratings ---------------- */

/** All star ratings on places in the space, for the Places to Try
 * detail pop-outs and the average on done place cards. Needs
 * migration 0021_place_ratings.sql. Unlike listDishRatings this
 * never throws: when the table is not there yet (migration 0021
 * not run) the query fails and this returns [], so it can sit
 * inside CouplesApp's Promise.all load without taking the whole
 * page down with it — the same fail-soft shape as
 * listSeenMemoryIds. The space scoping comes from the RLS policy
 * (through the place row), so there is no space_id filter here. */
export async function listPlaceRatings(
  supabase: SupabaseClient,
): Promise<PlaceRating[]> {
  try {
    const { data, error } = await supabase
      .from("place_ratings")
      .select("*")
      .order("id", { ascending: true });
    if (error) return [];
    return (data ?? []) as PlaceRating[];
  } catch {
    return [];
  }
}

/** Sets (or changes) the signed-in person's star rating on a place.
 * Each person has one rating per place (migration 0021's unique
 * index), so rating again overwrites. The lookup is
 * case-insensitive on the name; the index is the backstop if two
 * ratings race and the second insert hits a 23505. Mirrors
 * rateDish, including the optional short note with the rating,
 * capped at 280 characters (migration 0022 added the note column;
 * when it isn't there yet the rating still saves stars-only, the
 * same fallback shape as the events import). */
export async function ratePlace(
  supabase: SupabaseClient,
  args: {
    place_id: number;
    rated_by: Person;
    stars: number;
    note?: string;
  },
): Promise<void> {
  const stars = Math.max(1, Math.min(5, Math.round(args.stars)));
  const name = args.rated_by.trim();
  const note = (args.note ?? "").trim().slice(0, 280);
  if (!name) throw new Error("You need a name to rate a place.");
  const { data: existing } = await supabase
    .from("place_ratings")
    .select("id")
    .eq("place_id", args.place_id)
    .ilike("rated_by", name)
    .maybeSingle();
  if (existing) {
    const { error } = await supabase
      .from("place_ratings")
      .update({ stars, note })
      .eq("id", (existing as { id: string }).id);
    // The note column isn't there yet (migration 0022 not run):
    // keep the stars and drop the note, rather than failing the
    // whole rating.
    if (error && /note/.test(error.message ?? "")) {
      const { error: starsOnlyError } = await supabase
        .from("place_ratings")
        .update({ stars })
        .eq("id", (existing as { id: string }).id);
      if (starsOnlyError) throw starsOnlyError;
      return;
    }
    if (error) throw error;
    return;
  }
  const { error } = await supabase.from("place_ratings").insert({
    place_id: args.place_id,
    rated_by: name,
    stars,
    note,
  });
  if (error) {
    // The note column isn't there yet: retry stars-only, same as
    // the update path above.
    if (/note/.test(error.message ?? "")) {
      const { error: starsOnlyError } = await supabase
        .from("place_ratings")
        .insert({
          place_id: args.place_id,
          rated_by: name,
          stars,
        });
      if (starsOnlyError) throw starsOnlyError;
      return;
    }
    // Race backstop: another rating for the same place and name
    // landed first and the unique index rejected this insert.
    // Update the row that won instead of showing a raw error.
    if (
      error.code === "23505" ||
      /duplicate key value/i.test(error.message ?? "")
    ) {
      const { data: winner } = await supabase
        .from("place_ratings")
        .select("id")
        .eq("place_id", args.place_id)
        .ilike("rated_by", name)
        .maybeSingle();
      if (winner) {
        const { error: updateError } = await supabase
          .from("place_ratings")
          .update({ stars, note })
          .eq("id", (winner as { id: string }).id);
        if (updateError) throw updateError;
        return;
      }
    }
    throw error;
  }
}

/* ---------------- Scrapbook memories ---------------- */

/** Shrinks big phone photos before upload so they save fast. Same rule as
 * the prototype: files under ~1.5 MB go up as-is; larger ones are resized
 * to at most 1600 px on the long edge and re-encoded as JPEG. */
export async function preparePhoto(
  file: File,
): Promise<{ blob: Blob; mimeType: string }> {
  if (file.size <= 1_500_000) return { blob: file, mimeType: file.type };
  try {
    const bitmap = await createImageBitmap(file);
    const maxDim = 1600;
    const scale = Math.min(1, maxDim / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    const ctx = canvas.getContext("2d");
    if (!ctx) return { blob: file, mimeType: file.type };
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, "image/jpeg", 0.85),
    );
    if (!blob) return { blob: file, mimeType: file.type };
    return { blob, mimeType: "image/jpeg" };
  } catch {
    return { blob: file, mimeType: file.type };
  }
}

export async function addMemory(
  supabase: SupabaseClient,
  args: { caption: string; memory_date: string; file: File; event_id?: number | null },
): Promise<number> {
  if (!args.file.type.startsWith("image/")) {
    throw new Error("Only image uploads are supported.");
  }
  // Photos live under the space's own folder, so the storage rules in
  // migration 0014 can tell one space's photos from another's. A
  // spaceless account has no folder to upload to.
  const spaceId = await getMySpaceId(supabase);
  if (!spaceId) throw new Error(NO_SPACE_MESSAGE);
  const { blob, mimeType } = await preparePhoto(args.file);
  if (blob.size === 0) throw new Error("That photo looks empty.");
  if (blob.size > 12 * 1024 * 1024) {
    throw new Error("That photo is larger than 12 MB.");
  }
  const ext = mimeType === "image/png" ? "png" : mimeType === "image/webp" ? "webp" : "jpg";
  const path = `${spaceId}/memories/${Date.now()}-${Math.random().toString(36).slice(2, 10)}.${ext}`;
  const { error: uploadError } = await supabase.storage
    .from(SCRAPBOOK_BUCKET)
    .upload(path, blob, { contentType: mimeType, upsert: false });
  if (uploadError) throw uploadError;
  const row: Record<string, unknown> = {
    caption: args.caption.trim(),
    memory_date: args.memory_date,
    storage_path: path,
    mime_type: mimeType,
    space_id: spaceId,
  };
  // Only sent when a link was picked, so adding a photo keeps
  // working before migration 0023 adds the column.
  if (args.event_id != null) row.event_id = args.event_id;
  let { data, error } = await supabase
    .from("memories")
    .insert(row)
    .select("id")
    .single();
  if (error && args.event_id != null && /event_id/.test(error.message ?? "")) {
    // Migration 0023 hasn't run yet: save the photo unlinked
    // rather than failing the whole add.
    delete row.event_id;
    ({ data, error } = await supabase
      .from("memories")
      .insert(row)
      .select("id")
      .single());
  }
  if (error || !data) {
    // Don't leave an orphaned file behind if the row didn't save.
    await supabase.storage.from(SCRAPBOOK_BUCKET).remove([path]);
    throw error ?? new Error("That photo didn't save. Please try again.");
  }
  return data.id as number;
}

export async function deleteMemory(
  supabase: SupabaseClient,
  id: number,
): Promise<void> {
  const { data } = await supabase
    .from("memories")
    .select("storage_path")
    .eq("id", id)
    .single();
  if (data?.storage_path) {
    await supabase.storage
      .from(SCRAPBOOK_BUCKET)
      .remove([data.storage_path as string]);
  }
  const { error } = await supabase.from("memories").delete().eq("id", id);
  if (error) throw error;
}

/* ---------------- Seen scrapbook photos (migration 0020) ---------------- */

/** The memory ids the signed-in user has already seen fade in, or
 * null when the seen table is not there yet (migration 0020 not
 * run), the user is not signed in, or the lookup failed. Null is
 * the fallback signal: the scrapbook then plays the develop
 * animation for locally fresh photos only, exactly as it did before
 * the table existed. Never throws, so it can sit inside CouplesApp's
 * Promise.all load without taking the whole page down with it. */
export async function listSeenMemoryIds(
  supabase: SupabaseClient,
): Promise<ReadonlySet<number> | null> {
  try {
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) return null;
    const { data, error } = await supabase
      .from("memory_views")
      .select("memory_id")
      .eq("user_id", user.id);
    if (error) return null;
    return new Set((data ?? []).map((row) => row.memory_id as number));
  } catch {
    return null;
  }
}

/** Records memory ids as seen by the signed-in user. Best-effort:
 * re-marking is harmless (the unique (memory_id, user_id) pair
 * makes the upsert a no-op), and a missing table (migration 0020
 * not run yet) or any other failure is swallowed — a photo's
 * "seen" state is a nicety, never something that should surface an
 * error. A photo left unrecorded simply fades again next load. */
export async function markMemoriesSeen(
  supabase: SupabaseClient,
  memoryIds: number[],
): Promise<void> {
  try {
    if (memoryIds.length === 0) return;
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) return;
    const rows = memoryIds.map((memory_id) => ({
      memory_id,
      user_id: user.id,
    }));
    const { error } = await supabase
      .from("memory_views")
      .upsert(rows, { onConflict: "memory_id,user_id", ignoreDuplicates: true });
    if (error) throw error;
  } catch {
    // Best-effort only; see above.
  }
}

/* ---------------- Trip plans inside events (migration 0023) ---------------- */

/** Every trip plan in the space, oldest first within each event.
 * Never throws: when the table is not there yet (migration 0023
 * not run) it returns null, the signal for the event detail to
 * show its short "needs a quick database update" note instead of
 * the plans list. An empty array means the table exists and there
 * are simply no plans yet. */
export async function listEventPlans(
  supabase: SupabaseClient,
): Promise<EventPlan[] | null> {
  try {
    const spaceId = await getMySpaceId(supabase);
    if (!spaceId) return [];
    const { data, error } = await supabase
      .from("event_plans")
      .select("*")
      .eq("space_id", spaceId)
      .order("event_id", { ascending: true })
      .order("id", { ascending: true });
    if (error) return null;
    return ((data ?? []) as EventPlan[]).map((pl) => ({
      ...pl,
      id: Number(pl.id),
      event_id: Number(pl.event_id),
    }));
  } catch {
    return null;
  }
}

export async function addEventPlan(
  supabase: SupabaseClient,
  args: { event_id: number; title: string; note?: string; created_by: Person | null },
): Promise<number> {
  const { data, error } = await supabase
    .from("event_plans")
    .insert({
      event_id: args.event_id,
      title: args.title.trim(),
      note: (args.note ?? "").trim(),
      is_done: false,
      created_by: args.created_by,
      space_id: await getMySpaceId(supabase),
    })
    .select("id")
    .single();
  if (error) throw error;
  return data.id as number;
}

/** Checks a trip plan off (or puts it back). Checking off stamps
 * done_by and done_at; undoing clears both. */
export async function setEventPlanDone(
  supabase: SupabaseClient,
  id: number,
  done: boolean,
  doneBy: Person | null,
): Promise<void> {
  const { error } = await supabase
    .from("event_plans")
    .update({
      is_done: done,
      done_by: done ? doneBy : null,
      done_at: done ? new Date().toISOString() : null,
    })
    .eq("id", id);
  if (error) throw error;
}

export async function deleteEventPlan(
  supabase: SupabaseClient,
  id: number,
): Promise<void> {
  const { error } = await supabase.from("event_plans").delete().eq("id", id);
  if (error) throw error;
}

/** Links a scrapbook photo to an event, or unlinks it with null
 * (migration 0023). Throws when the column is not there yet; the
 * caller shows the plain-language migration note. */
export async function setMemoryEvent(
  supabase: SupabaseClient,
  memoryId: number,
  eventId: number | null,
): Promise<void> {
  const { data, error } = await supabase
    .from("memories")
    .update({ event_id: eventId })
    .eq("id", memoryId)
    .select("id, event_id");
  if (error) throw error;
  // An update filtered out by RLS succeeds with zero rows; treat
  // that as failure instead of silently pretending the link saved.
  if (!data || data.length === 0) {
    throw new Error("That link didn't save. Please try again.");
  }
  // Verify the value that came back is the link we asked for, not
  // just that some row updated.
  const saved = (data[0] as { event_id: unknown }).event_id;
  const savedId = saved == null ? null : Number(saved);
  if (savedId !== eventId) {
    throw new Error("That link didn't save. Please try again.");
  }
}

/** Edits a trip plan's title/note in place (tap-to-edit). Done
 * state is untouched. Verified like setMemoryEvent. */
export async function updateEventPlan(
  supabase: SupabaseClient,
  id: number,
  args: { title: string; note?: string },
): Promise<void> {
  const { data, error } = await supabase
    .from("event_plans")
    .update({ title: args.title.trim(), note: (args.note ?? "").trim() })
    .eq("id", id)
    .select("id");
  if (error) throw error;
  if (!data || data.length === 0) {
    throw new Error("That edit didn't save. Please try again.");
  }
}

/* ---------------- Feedback (migration 0017) ---------------- */

/** Sends one piece of feedback: something the user liked, a feature
 * request, or something that isn't working. Works for any signed-in
 * user, including spaceless accounts (the row just carries a null
 * space). The submitter's name and space name are snapshotted onto
 * the row: the admin reads feedback from ALL spaces, and a join
 * back to profiles would not resolve across spaces under the
 * space-scoped profiles policies. */
export async function submitFeedback(
  supabase: SupabaseClient,
  args: {
    kind: FeedbackKind;
    message: string;
    deviceInfo: string;
    submittedBy: string | null;
  },
): Promise<void> {
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) throw new Error("You need to be signed in.");
  const message = args.message.trim();
  if (!message) throw new Error("Please write a little something first.");
  if (message.length > 1000) {
    throw new Error("Keep it to 1000 characters or fewer.");
  }
  const spaceId = await getMySpaceId(supabase);
  // A failed space-name lookup must not block the feedback itself;
  // the row just carries no space name.
  let spaceName: string | null = null;
  if (spaceId) {
    try {
      spaceName = await getMySpaceName(supabase);
    } catch {
      spaceName = null;
    }
  }
  const { error } = await supabase.from("feedback").insert({
    user_id: user.id,
    space_id: spaceId,
    submitted_by: args.submittedBy?.trim() || null,
    space_name: spaceName,
    kind: args.kind,
    message,
    device_info: args.deviceInfo || null,
  });
  if (error) throw error;
}

/** The whole feedback queue, newest first. RLS decides what comes
 * back: an admin sees every space's rows, anyone else sees only
 * their own. Callers must check the signed-in user's role first
 * and never run this for a non-admin (see the admin view). */
export async function listAllFeedback(
  supabase: SupabaseClient,
): Promise<Feedback[]> {
  const { data, error } = await supabase
    .from("feedback")
    .select("*")
    .order("created_at", { ascending: false });
  if (error) throw error;
  return (data ?? []) as Feedback[];
}

/** Flips a feedback row between open and resolved. Admins only —
 * the RLS policy rejects anyone else. */
export async function setFeedbackResolved(
  supabase: SupabaseClient,
  id: string,
  resolved: boolean,
): Promise<void> {
  const { error } = await supabase
    .from("feedback")
    .update({ is_resolved: resolved })
    .eq("id", id);
  if (error) throw error;
}

/** Deletes a feedback row. Admins only — the RLS policy rejects
 * anyone else. */
export async function deleteFeedback(
  supabase: SupabaseClient,
  id: string,
): Promise<void> {
  const { error } = await supabase.from("feedback").delete().eq("id", id);
  if (error) throw error;
}

/** Total registered accounts, for the admin dashboard stat. Counts
 * every row in auth.users via the SECURITY DEFINER function from
 * migration 0019 (a client-side profiles count would only ever see
 * the admin's own space under the space-scoped policies). Returns
 * null on any failure — the function raises for non-admins, and
 * the rpc itself errors if migration 0019 has not run yet — so a
 * missing migration never breaks the dashboard; the stat just
 * shows "—". Callers must check the signed-in user's role first
 * and never run this for a non-admin (see the admin view). */
export async function getTotalUserCount(
  supabase: SupabaseClient,
): Promise<number | null> {
  const { data, error } = await supabase.rpc("admin_user_count");
  if (error) return null;
  return typeof data === "number" ? data : null;
}

/* ---------------- Backup: export / import ---------------- */

/** The export format is identical to the prototype's, so backups move
 * between the prototype and this app. Note: scrapbook photos are NOT in
 * the file, only each memory's caption and date — photos have to be
 * re-added after an import. Feedback is deliberately NOT in the
 * backup: it is the admin's cross-space queue, not per-space user
 * data to restore — importing it into another space would mix other
 * people's feedback into yours. */
export function buildBackup(
  items: Item[],
  events: CalEvent[],
  proposals: DinnerProposal[],
  cravings: Craving[],
  tellYouLater: TellYouLater[],
  memories: Memory[],
  groceryItems: GroceryItem[],
  cookedDishes: CookedDish[],
  dishRatings: DishRating[],
  placeRatings: PlaceRating[],
): BackupPayload {
  return {
    exported_at: new Date().toISOString(),
    items,
    events,
    dinner_proposals: proposals,
    cravings,
    tell_you_later: tellYouLater,
    grocery_items: groceryItems,
    cooked_dishes: cookedDishes,
    dish_ratings: dishRatings,
    place_ratings: placeRatings,
    memories: memories.map((m) => ({
      id: m.id,
      caption: m.caption,
      memory_date: m.memory_date,
      space_id: m.space_id,
    })),
  };
}

export function downloadBackup(payload: BackupPayload): void {
  const blob = new Blob([JSON.stringify(payload, null, 2)], {
    type: "application/json",
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = "couples-app-backup.json";
  a.click();
  URL.revokeObjectURL(url);
}

export interface ImportResult {
  items: number;
  events: number;
  proposals: number;
  cravings: number;
  tellYouLater: number;
  groceryItems: number;
  cookedDishes: number;
  dishRatings: number;
  placeRatings: number;
  memories: number;
  skipped: number;
}

const VALID_CATEGORIES = new Set([
  "seasonal",
  "longterm",
  "date",
  "dinner",
  "recipe",
  "craft",
  "places",
]);
const VALID_SEASONS = new Set(["Spring", "Summer", "Fall", "Winter"]);

/** Imports a backup file in the prototype's export format. Rows are
 * inserted fresh (old ids are ignored); dinner counters are re-linked to
 * the new ids. Memories come in without photos, since the backup file
 * carries no photo bytes — they show as caption-only entries until a
 * photo is added. Returns a count of what was added and skipped. */
export async function importBackup(
  supabase: SupabaseClient,
  payload: unknown,
): Promise<ImportResult> {
  const result: ImportResult = {
    items: 0,
    events: 0,
    proposals: 0,
    cravings: 0,
    tellYouLater: 0,
    groceryItems: 0,
    cookedDishes: 0,
    dishRatings: 0,
    placeRatings: 0,
    memories: 0,
    skipped: 0,
  };
  if (!payload || typeof payload !== "object") {
    throw new Error("That file doesn't look like a couples-app backup.");
  }
  const raw = payload as Record<string, unknown>;

  // Restoring a backup always lands in the importer's own space
  // (migration 0007): every insert must carry space_id or it fails
  // the new WITH CHECK and is counted as skipped. A row's own
  // space_id is kept only when it already matches; anything else
  // (missing, or another space's) is replaced with the importer's.
  const mySpaceId = await getMySpaceId(supabase);
  const importSpaceId = (row: Record<string, unknown>): string | null =>
    typeof row.space_id === "string" && row.space_id === mySpaceId
      ? row.space_id
      : mySpaceId;

  // Items are inserted in original order and their new ids are
  // recorded, so place ratings below can re-link to the new place
  // ids (the same re-linking the dish loop does for dish ratings).
  const itemIdMap = new Map<number, number>();
  const rawItems = Array.isArray(raw.items) ? raw.items : [];
  for (const r of rawItems) {
    const row = r as Record<string, unknown>;
    if (
      typeof row.title !== "string" ||
      !row.title.trim() ||
      typeof row.category !== "string" ||
      !VALID_CATEGORIES.has(row.category)
    ) {
      result.skipped += 1;
      continue;
    }
    const season =
      typeof row.season === "string" && VALID_SEASONS.has(row.season)
        ? row.season
        : null;
    const status = row.status === "done" ? "done" : "idea";
    const { data, error } = await supabase
      .from("items")
      .insert({
        category: row.category,
        title: row.title.trim().slice(0, 200),
        notes: typeof row.notes === "string" ? row.notes.slice(0, 1000) : "",
        season: row.category === "seasonal" ? season : null,
        status,
        done_at:
          status === "done" && typeof row.done_at === "string"
            ? row.done_at
            : null,
        space_id: importSpaceId(row),
      })
      .select("id")
      .single();
    if (error || !data) {
      result.skipped += 1;
      continue;
    }
    result.items += 1;
    if (typeof row.id === "number") itemIdMap.set(row.id, data.id as number);
  }

  const rawEvents = Array.isArray(raw.events) ? raw.events : [];
  for (const r of rawEvents) {
    const row = r as Record<string, unknown>;
    if (typeof row.title !== "string" || !row.title.trim() || !isValidDate(row.event_date)) {
      result.skipped += 1;
      continue;
    }
    const isDone = row.is_done === true;
    const eventBase = {
      title: row.title.trim().slice(0, 200),
      event_date: row.event_date,
      event_time: typeof row.event_time === "string" ? row.event_time.slice(0, 10) : "",
      location: typeof row.location === "string" ? row.location.slice(0, 200) : "",
      notes: typeof row.notes === "string" ? row.notes.slice(0, 1000) : "",
      // Shared by both the primary insert and the no-is_done
      // fallback below, so the retry keeps the space tag too.
      space_id: importSpaceId(row),
    };
    // Carry the done state and the countdown opt-in when the backup
    // has them. If migration 0008 or 0013 hasn't run yet the is_done
    // or show_countdown column doesn't exist, so fall back to
    // importing the plan without those instead of dropping the whole
    // event.
    let { error } = await supabase.from("events").insert({
      ...eventBase,
      is_done: isDone,
      done_at:
        isDone && typeof row.done_at === "string" ? row.done_at : null,
      show_countdown: row.show_countdown === true,
    });
    if (error && /(is_done|show_countdown)/.test(error.message ?? "")) {
      ({ error } = await supabase.from("events").insert(eventBase));
    }
    if (error) result.skipped += 1;
    else result.events += 1;
  }

  const rawProposals = Array.isArray(raw.dinner_proposals)
    ? raw.dinner_proposals
    : [];
  // Insert in original order so counter links resolve in a second pass.
  const idMap = new Map<number, number>();
  const pendingLinks: Array<{ newId: number; oldCounterOf: number }> = [];
  for (const r of rawProposals) {
    const row = r as Record<string, unknown>;
    const suggestedBy = asName(row.suggested_by);
    if (
      typeof row.title !== "string" ||
      !row.title.trim() ||
      !suggestedBy
    ) {
      result.skipped += 1;
      continue;
    }
    const status =
      row.status === "accepted" ||
      row.status === "declined" ||
      row.status === "countered"
        ? row.status
        : "pending";
    const { data, error } = await supabase
      .from("dinner_proposals")
      .insert({
        title: row.title.trim().slice(0, 200),
        notes: typeof row.notes === "string" ? row.notes.slice(0, 1000) : "",
        suggested_by: suggestedBy,
        status,
        responded_by: asName(row.responded_by),
        responded_at:
          typeof row.responded_at === "string" ? row.responded_at : null,
        dinner_date: isValidDate(row.dinner_date) ? row.dinner_date : null,
        space_id: importSpaceId(row),
      })
      .select("id")
      .single();
    if (error || !data) {
      result.skipped += 1;
      continue;
    }
    result.proposals += 1;
    if (typeof row.id === "number") idMap.set(row.id, data.id as number);
    if (typeof row.counter_of_id === "number") {
      pendingLinks.push({
        newId: data.id as number,
        oldCounterOf: row.counter_of_id,
      });
    }
  }
  for (const link of pendingLinks) {
    const target = idMap.get(link.oldCounterOf);
    if (!target) continue;
    await supabase
      .from("dinner_proposals")
      .update({ counter_of_id: target })
      .eq("id", link.newId);
  }

  const rawMemories = Array.isArray(raw.memories) ? raw.memories : [];
  for (const r of rawMemories) {
    const row = r as Record<string, unknown>;
    if (typeof row.caption !== "string" && !isValidDate(row.memory_date)) {
      result.skipped += 1;
      continue;
    }
    if (!isValidDate(row.memory_date)) {
      result.skipped += 1;
      continue;
    }
    const { error } = await supabase.from("memories").insert({
      caption: typeof row.caption === "string" ? row.caption.slice(0, 300) : "",
      memory_date: row.memory_date,
      storage_path: null,
      mime_type: null,
      space_id: importSpaceId(row),
    });
    if (error) result.skipped += 1;
    else result.memories += 1;
  }

  // Cravings are new in migration 0002, so older backups may not have
  // them at all — that is fine, nothing is skipped for a missing list.
  const rawCravings = Array.isArray(raw.cravings) ? raw.cravings : [];
  for (const r of rawCravings) {
    const row = r as Record<string, unknown>;
    const wantedBy = asName(row.wanted_by);
    if (
      typeof row.title !== "string" ||
      !row.title.trim() ||
      (row.kind !== "craving" && row.kind !== "looking_for") ||
      !wantedBy
    ) {
      result.skipped += 1;
      continue;
    }
    const status = row.status === "fulfilled" ? "fulfilled" : "open";
    const { error } = await supabase.from("cravings").insert({
      title: row.title.trim().slice(0, 200),
      kind: row.kind,
      note: typeof row.note === "string" ? row.note.slice(0, 1000) : "",
      wanted_by: wantedBy,
      status,
      fulfilled_by: asName(row.fulfilled_by),
      fulfilled_note:
        typeof row.fulfilled_note === "string"
          ? row.fulfilled_note.slice(0, 1000)
          : "",
      fulfilled_at:
        status === "fulfilled" && typeof row.fulfilled_at === "string"
          ? row.fulfilled_at
          : null,
      space_id: importSpaceId(row),
    });
    if (error) result.skipped += 1;
    else result.cravings += 1;
  }

  // "Tell you later" notes are new in migration 0005, so older backups
  // may not have them at all — that is fine, nothing is skipped for a
  // missing list.
  const rawTellYouLater = Array.isArray(raw.tell_you_later)
    ? raw.tell_you_later
    : [];
  for (const r of rawTellYouLater) {
    const row = r as Record<string, unknown>;
    const wantedBy = asName(row.wanted_by);
    if (
      typeof row.text !== "string" ||
      !row.text.trim() ||
      (row.kind !== "tell" && row.kind !== "do" && row.kind !== "news") ||
      !wantedBy
    ) {
      result.skipped += 1;
      continue;
    }
    const isDone = row.is_done === true;
    const { error } = await supabase.from("tell_you_later").insert({
      kind: row.kind,
      text: row.text.trim().slice(0, 500),
      note: typeof row.note === "string" ? row.note.slice(0, 1000) : "",
      wanted_by: wantedBy,
      is_done: isDone,
      done_by: asName(row.done_by),
      done_at:
        isDone && typeof row.done_at === "string" ? row.done_at : null,
      space_id: importSpaceId(row),
    });
    if (error) result.skipped += 1;
    else result.tellYouLater += 1;
  }

  // Grocery items are new in migration 0011, so older backups may
  // not have them at all — that is fine, nothing is skipped for a
  // missing list.
  const rawGrocery = Array.isArray(raw.grocery_items)
    ? raw.grocery_items
    : [];
  for (const r of rawGrocery) {
    const row = r as Record<string, unknown>;
    const wantedBy = asName(row.wanted_by);
    if (typeof row.title !== "string" || !row.title.trim() || !wantedBy) {
      result.skipped += 1;
      continue;
    }
    const isDone = row.is_done === true;
    const { error } = await supabase.from("grocery_items").insert({
      title: row.title.trim().slice(0, 200),
      note: typeof row.note === "string" ? row.note.slice(0, 200) : "",
      wanted_by: wantedBy,
      is_done: isDone,
      done_by: asName(row.done_by),
      done_at:
        isDone && typeof row.done_at === "string" ? row.done_at : null,
      space_id: importSpaceId(row),
    });
    if (error) result.skipped += 1;
    else result.groceryItems += 1;
  }

  // Cooked dishes are new in migration 0012, so older backups may not
  // have them at all. Dishes are inserted in original order so the
  // ratings below can re-link to the new ids; the link back to the
  // recipe idea (item_id) is not preserved, since items get new ids
  // on import too. The link back to the dinner suggestion
  // (dinner_proposal_id, migration 0022) IS re-linked through the
  // proposal map above, when the backup has one.
  const dishIdMap = new Map<number, number>();
  const rawDishes = Array.isArray(raw.cooked_dishes)
    ? raw.cooked_dishes
    : [];
  for (const r of rawDishes) {
    const row = r as Record<string, unknown>;
    if (typeof row.title !== "string" || !row.title.trim()) {
      result.skipped += 1;
      continue;
    }
    if (!isValidDate(row.cooked_date)) {
      result.skipped += 1;
      continue;
    }
    const dishBase = {
      title: row.title.trim().slice(0, 200),
      cooked_date: row.cooked_date,
      item_id: null,
      cooked_by: asName(row.cooked_by),
      space_id: importSpaceId(row),
    };
    const dinnerProposalId =
      typeof row.dinner_proposal_id === "number"
        ? idMap.get(row.dinner_proposal_id)
        : undefined;
    // Built with a spread (like addCookedDish) so the insert
    // type-checks whether or not the link column is known yet.
    const dishInsert = {
      ...dishBase,
      ...(dinnerProposalId
        ? { dinner_proposal_id: dinnerProposalId }
        : {}),
    };
    let { data, error } = await supabase
      .from("cooked_dishes")
      .insert(dishInsert)
      .select("id")
      .single();
    // The link column isn't there yet (migration 0022 not run):
    // import the dish unlinked instead of dropping it.
    if (error && dinnerProposalId && /dinner_proposal_id/.test(error.message ?? "")) {
      ({ data, error } = await supabase
        .from("cooked_dishes")
        .insert(dishBase)
        .select("id")
        .single());
    }
    if (error || !data) {
      result.skipped += 1;
      continue;
    }
    result.cookedDishes += 1;
    if (typeof row.id === "number") dishIdMap.set(row.id, data.id as number);
  }

  // Dish ratings are new in migration 0012. A rating whose dish
  // wasn't imported has nowhere to go, so it is skipped.
  const rawRatings = Array.isArray(raw.dish_ratings)
    ? raw.dish_ratings
    : [];
  for (const r of rawRatings) {
    const row = r as Record<string, unknown>;
    const ratedBy = asName(row.rated_by);
    const stars =
      typeof row.stars === "number" ? Math.round(row.stars) : 0;
    const newDishId =
      typeof row.dish_id === "number"
        ? dishIdMap.get(row.dish_id)
        : undefined;
    if (!ratedBy || stars < 1 || stars > 5 || newDishId === undefined) {
      result.skipped += 1;
      continue;
    }
    const { error } = await supabase.from("dish_ratings").insert({
      dish_id: newDishId,
      rated_by: ratedBy,
      stars,
      note: typeof row.note === "string" ? row.note.slice(0, 280) : "",
      space_id: importSpaceId(row),
    });
    if (error) result.skipped += 1;
    else result.dishRatings += 1;
  }

  // Place ratings are new in migration 0021. A rating whose place
  // wasn't imported has nowhere to go, so it is skipped. The place
  // ids are re-linked through the item map built in the items loop
  // above, exactly the way dish ratings re-link through dishIdMap.
  // The note (migration 0022) rides along when the backup has one;
  // if the column isn't there yet the rating still imports
  // stars-only, the same fallback shape as the events import.
  const rawPlaceRatings = Array.isArray(raw.place_ratings)
    ? raw.place_ratings
    : [];
  for (const r of rawPlaceRatings) {
    const row = r as Record<string, unknown>;
    const ratedBy = asName(row.rated_by);
    const stars =
      typeof row.stars === "number" ? Math.round(row.stars) : 0;
    const newPlaceId =
      typeof row.place_id === "number"
        ? itemIdMap.get(row.place_id)
        : undefined;
    if (!ratedBy || stars < 1 || stars > 5 || newPlaceId === undefined) {
      result.skipped += 1;
      continue;
    }
    const note =
      typeof row.note === "string" ? row.note.slice(0, 280) : "";
    let { error } = await supabase.from("place_ratings").insert({
      place_id: newPlaceId,
      rated_by: ratedBy,
      stars,
      note,
    });
    if (error && note && /note/.test(error.message ?? "")) {
      ({ error } = await supabase.from("place_ratings").insert({
        place_id: newPlaceId,
        rated_by: ratedBy,
        stars,
      }));
    }
    if (error) result.skipped += 1;
    else result.placeRatings += 1;
  }

  return result;
}
