"use client";

import { Fragment, useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { createClient } from "@/lib/supabase/client";
import {
  buildBackup,
  carryOverItems,
  createMySpace,
  deleteFeedback,
  deriveSpaceName,
  downloadBackup,
  getMyProfile,
  getMySpaceId,
  getMySpaceInfo,
  getTotalUserCount,
  importBackup,
  INVITE_CODE_STORAGE_KEY,
  joinSpaceByCode,
  listAllFeedback,
  listCookedDishes,
  listCravings,
  listDinnerProposals,
  listDishRatings,
  listEventPlans,
  listEvents,
  listGroceryItems,
  listItems,
  listMemories,
  listPlaceRatings,
  listSeenMemoryIds,
  listTellYouLater,
  regenerateInviteCode,
  setFeedbackResolved,
  setMyProfile,
  submitFeedback,
  NAME_TAKEN_MESSAGE,
  NO_SPACE_MESSAGE,
  type ImportResult,
} from "@/lib/data";
import { CATEGORY_META } from "@/lib/suggestions";
import {
  SEASONS,
  SEASON_EMOJI,
  fmtFull,
  seasonFor,
  seasonOffset,
  todayStr,
} from "@/lib/seasons";
import type {
  CalEvent,
  CookedDish,
  Craving,
  DinnerProposal,
  EventPlan,
  DishRating,
  Feedback,
  GroceryItem,
  Item,
  Memory,
  Person,
  PlaceRating,
  Season,
  SpaceInfo,
  SpaceKind,
  TellYouLater,
} from "@/lib/types";
import {
  useBackLayer,
  useBackNavigation,
  useEdgeSwipeBack,
} from "@/lib/back-nav";
import { AddItemForm, CategorySection, DoneGroup, ItemCard } from "./items";
import { AddEventForm, CalendarSection, EventCard } from "./calendar";
import { CravingsSection } from "./cravings";
import { CookedSection } from "./cooked";
import { DinnerDecisionsSection } from "./dinner";
import { AdminDashboard, FeedbackFormCard } from "./feedback";
import { GrocerySection } from "./grocery";
import { IdentityPickerModal } from "./identity";
import {
  InstallGuideCard,
  dismissInstallGuide,
  isAppInstalled,
  isInstallGuideDismissed,
  useInstallPrompt,
} from "./install-guide";
import {
  WelcomeTourCard,
  dismissWelcomeTour,
  isWelcomeTourDone,
} from "./welcome-tour";
import { PushBanner } from "./push-banner";
import { MemoryViewer, ScrapbookSection } from "./scrapbook";
import { SpaceInviteCard, SpaceSetupModal } from "./space-setup";
import SproutLoader from "./sprout-loader";
import WinterCheer from "./winter-cheer";
import { TellYouLaterSection } from "./tell-you-later";
import {
  DetailDialog,
  EmptyNote,
  HOME_SECTION_LABELS,
  SectionHeader,
  sectionPanelStyle,
  useCollapsedSections,
  useHomeLayout,
  type HomeSectionId,
} from "./shared";

type View = "home" | "add" | "scrapbook" | "admin";

/** The little control row shown above a section while the home page is
 * in Edit layout mode: up/down arrows to move it, and Hide to tuck it
 * away. Arrows only — no drag-and-drop, which is fiddly on a phone. */
function LayoutEditBar({
  id,
  isFirst,
  isLast,
  onMoveUp,
  onMoveDown,
  onHide,
}: {
  id: HomeSectionId;
  isFirst: boolean;
  isLast: boolean;
  onMoveUp: () => void;
  onMoveDown: () => void;
  onHide: () => void;
}) {
  const label = HOME_SECTION_LABELS[id];
  return (
    <div className="mb-2 flex flex-wrap items-center gap-2 rounded-full border border-[var(--border)] bg-[var(--surface)] px-3 py-1.5 text-sm shadow-sm">
      <span className="font-semibold">{label}</span>
      <span className="flex-1" />
      <button
        type="button"
        onClick={onMoveUp}
        disabled={isFirst}
        aria-label={`Move ${label} up`}
        className="rounded-full border border-[var(--border)] bg-[var(--bg)] px-2.5 py-1 text-sm font-semibold disabled:opacity-40"
      >
        ↑ Up
      </button>
      <button
        type="button"
        onClick={onMoveDown}
        disabled={isLast}
        aria-label={`Move ${label} down`}
        className="rounded-full border border-[var(--border)] bg-[var(--bg)] px-2.5 py-1 text-sm font-semibold disabled:opacity-40"
      >
        ↓ Down
      </button>
      <button
        type="button"
        onClick={onHide}
        aria-label={`Hide ${label}`}
        className="rounded-full border border-[var(--border)] bg-[var(--bg)] px-2.5 py-1 text-sm font-semibold"
      >
        Hide
      </button>
    </div>
  );
}

const SEEN_SEASON_KEY = "couples-app-season-seen";

export default function CouplesApp({ userEmail }: { userEmail: string }) {
  const supabase = createClient();
  const [items, setItems] = useState<Item[]>([]);
  const [events, setEvents] = useState<CalEvent[]>([]);
  const [proposals, setProposals] = useState<DinnerProposal[]>([]);
  const [cravings, setCravings] = useState<Craving[]>([]);
  const [tellYouLater, setTellYouLater] = useState<TellYouLater[]>([]);
  const [memories, setMemories] = useState<Memory[]>([]);
  // The scrapbook photos the signed-in user has already seen fade
  // in (migration 0020). Null means the seen table is not there yet
  // or the lookup failed — the scrapbook then falls back to the
  // local fresh-only fade, exactly as before. Loaded with the
  // memories so the develop class is decided in the same render
  // pass, with no flash of un-animated photos.
  const [seenMemoryIds, setSeenMemoryIds] =
    useState<ReadonlySet<number> | null>(null);
  const [groceryItems, setGroceryItems] = useState<GroceryItem[]>([]);
  const [cookedDishes, setCookedDishes] = useState<CookedDish[]>([]);
  const [dishRatings, setDishRatings] = useState<DishRating[]>([]);
  // Star ratings on Places to Try (migration 0021), loaded with
  // the rest of the data like dish ratings.
  const [placeRatings, setPlaceRatings] = useState<PlaceRating[]>([]);
  // Trip plans inside events (migration 0023). Null means the
  // table is not there yet; the event detail shows a short note.
  const [eventPlans, setEventPlans] = useState<EventPlan[] | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [view, setView] = useState<View>("home");
  // Pull-to-refresh reloads the page; without this the app always
  // landed back on home, even mid-scrapbook. The current view (and
  // scroll spot) is kept in sessionStorage, so a refresh returns
  // to the same page, while a fresh visit still starts at home.
  const VIEW_KEY = "couples-app-view";
  const SCROLL_KEY = "couples-app-view-scroll";
  const restoredViewRef = useRef(false);
  const [inviteOpen, setInviteOpen] = useState(false);

  // Back navigation: the system back gesture and a swipe from the left
  // edge step back through the views and pop-outs instead of leaving
  // the app mid-task. The Add and scrapbook views are back layers;
  // home is the base, so back from home exits the app as usual.
  // See src/lib/back-nav.ts.
  useBackNavigation();
  useEdgeSwipeBack();
  const addNav = useBackLayer("view:add", view === "add", () =>
    setView("home"),
  );
  const scrapbookNav = useBackLayer(
    "view:scrapbook",
    view === "scrapbook",
    () => setView("home"),
  );
  // Restore the pre-refresh view once, on mount. Admin is not
  // restored (it is gated on role, which loads later). The back
  // layer gets a history entry so system back returns home
  // instead of leaving the app.
  useEffect(() => {
    if (restoredViewRef.current) return;
    restoredViewRef.current = true;
    try {
      const saved = window.sessionStorage.getItem(VIEW_KEY);
      if (saved === "scrapbook" || saved === "add") {
        setView(saved);
        if (saved === "scrapbook") scrapbookNav.open();
        else addNav.open();
      }
    } catch {
      // sessionStorage unavailable; start at home as before.
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // Remember view + scroll for the next refresh.
  useEffect(() => {
    try {
      if (view === "admin") window.sessionStorage.removeItem(VIEW_KEY);
      else window.sessionStorage.setItem(VIEW_KEY, view);
    } catch {
      // ignore
    }
  }, [view]);
  useEffect(() => {
    let ticking = false;
    const onScroll = () => {
      if (ticking) return;
      ticking = true;
      window.requestAnimationFrame(() => {
        ticking = false;
        try {
          window.sessionStorage.setItem(
            SCROLL_KEY,
            JSON.stringify({ view, y: window.scrollY }),
          );
        } catch {
          // ignore
        }
      });
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, [view]);
  // A linked photo tapped inside an event detail opens the enlarged
  // viewer as an overlay above that detail — no view switch — so
  // closing it (button, backdrop, Escape, system back, edge swipe)
  // lands back on the event, not the scrapbook page. Its own back
  // layer, stacked above the event detail's.
  const [linkedPhoto, setLinkedPhoto] = useState<Memory | null>(null);
  const linkedPhotoNav = useBackLayer(
    "linked-photo-view",
    linkedPhoto !== null,
    () => setLinkedPhoto(null),
  );
  function openLinkedPhoto(memory: Memory) {
    setLinkedPhoto(memory);
    linkedPhotoNav.open();
  }
  // Immediate local update when a photo link changes in the viewer,
  // so the event's pill/strip reflect it at once (see scrapbook).
  function handleMemoryLinkChanged(memoryId: number, eventId: number | null) {
    setMemories((rows) =>
      rows.map((m) => (m.id === memoryId ? { ...m, event_id: eventId } : m)),
    );
  }
  // The invite pop-out is a back layer too, so the system back
  // gesture and an edge swipe close it like the other pop-outs.
  const inviteNav = useBackLayer("invite", inviteOpen, () =>
    setInviteOpen(false),
  );
  // Home-page add buttons for the two hand-rolled sections (Coming up
  // and the seasonal bucket list): each opens its add form in a
  // pop-out, like the other sections' top buttons. Distinct back-layer
  // keys from the Add & browse page's versions of the same forms.
  const [showAddEvent, setShowAddEvent] = useState(false);
  const addEventNav = useBackLayer("add-event-home", showAddEvent, () =>
    setShowAddEvent(false),
  );
  const [showAddSeasonal, setShowAddSeasonal] = useState(false);
  const addSeasonalNav = useBackLayer(
    "add-item-seasonal-home",
    showAddSeasonal,
    () => setShowAddSeasonal(false),
  );
  // The home scrapbook tile's "+ Add a memory" button: land in the
  // scrapbook view with the add pop-out already open.
  const [scrapbookAddRequest, setScrapbookAddRequest] = useState(false);
  // Dismiss the home add pop-outs with the keyboard, like the
  // sections' own pop-outs.
  useEffect(() => {
    if (!showAddEvent) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") addEventNav.closeViaUi();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [showAddEvent, addEventNav]);
  useEffect(() => {
    if (!showAddSeasonal) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") addSeasonalNav.closeViaUi();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [showAddSeasonal, addSeasonalNav]);
  // The seasonal done pop-out: tapping the "N/M done" pill opens a
  // scrollable list of the viewed season's completed wishes. Every
  // other collection gets this from CategorySection; the seasonal
  // section is hand-built, so it needs its own. Without it the pill
  // was a plain badge and tapping it just toggled the section.
  const [showSeasonDone, setShowSeasonDone] = useState(false);
  const seasonDoneNav = useBackLayer(
    "done-seasonal-home",
    showSeasonDone,
    () => setShowSeasonDone(false),
  );
  useEffect(() => {
    if (!showSeasonDone) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") seasonDoneNav.closeViaUi();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [showSeasonDone, seasonDoneNav]);
  // The Coming up pop-out: tapping the count pill opens the upcoming
  // plans (with completed ones below them) in a scrollable list, the
  // same treatment the bucket lists got.
  const [showComingUp, setShowComingUp] = useState(false);
  const comingUpNav = useBackLayer("coming-up-home", showComingUp, () =>
    setShowComingUp(false),
  );
  useEffect(() => {
    if (!showComingUp) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") comingUpNav.closeViaUi();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [showComingUp, comingUpNav]);
  // Install guide: a one-time pop-up after a new user finishes
  // account setup, showing how to install the app from the browser.
  // The prompt event is captured early (see useInstallPrompt), so
  // the guide can offer the browser's own one-tap install when it
  // is available. A back layer like the invite pop-out; closing it
  // from anywhere marks it dismissed for this device.
  const [installGuideOpen, setInstallGuideOpen] = useState(false);
  const { installEvent, installed: isInstalled } = useInstallPrompt();
  const installGuideNav = useBackLayer(
    "install-guide",
    installGuideOpen,
    () => {
      setInstallGuideOpen(false);
      dismissInstallGuide();
    },
  );

  // Welcome tour: a one-time walkthrough right after a new user
  // finishes account setup, showing how to grow their space. A
  // back layer like the install guide; closing it from anywhere
  // marks it done for this device. When it fired itself after
  // setup (tourFromSetup), closing it brings up the install guide
  // next, so a new user meets the tour first and the install guide
  // second; the replay button opens it without that follow-on.
  const [welcomeTourOpen, setWelcomeTourOpen] = useState(false);
  const tourFromSetupRef = useRef(false);
  const welcomeTourNav = useBackLayer(
    "welcome-tour",
    welcomeTourOpen,
    () => {
      setWelcomeTourOpen(false);
      dismissWelcomeTour();
      if (tourFromSetupRef.current) {
        tourFromSetupRef.current = false;
        maybeShowInstallGuide();
      }
    },
  );

  // Share the app: the sign-in page link for people who might like
  // the app itself (no invite code, no space info). "Link copied"
  // is the in-place confirmation when the native share sheet
  // isn't available; shareLinkShown is the last resort, when even
  // copying failed and the link is shown to copy by hand.
  const [shareCopied, setShareCopied] = useState(false);
  const [shareLinkShown, setShareLinkShown] = useState(false);

  // Feedback: the send form is a pop-out open to everyone; the
  // admin dashboard is a full view open only to admins (see
  // myRole below). The list is loaded only when an admin opens the
  // view, so a non-admin never triggers the admin query.
  const [feedbackOpen, setFeedbackOpen] = useState(false);
  const feedbackNav = useBackLayer("feedback", feedbackOpen, () =>
    setFeedbackOpen(false),
  );
  const adminNav = useBackLayer("view:admin", view === "admin", () =>
    setView("home"),
  );
  const [feedbackItems, setFeedbackItems] = useState<Feedback[]>([]);
  const [feedbackLoading, setFeedbackLoading] = useState(false);
  const [feedbackError, setFeedbackError] = useState("");
  /** Total registered accounts for the dashboard stat; null while
   * unknown (migration 0019 not run yet renders as "—"). */
  const [totalUserCount, setTotalUserCount] = useState<number | null>(null);

  // Identity: who is signed in. Read from the profiles table on session
  // load, so the dinner and cravings forms already know who's typing.
  // Null until the person has picked a name.
  const [me, setMe] = useState<Person | null>(null);
  // The signed-in user's role (migration 0017): 'admin' sees the
  // admin dashboard button and the whole feedback queue; everyone
  // else is 'member'. Rows read before 0017 ran have no role, which
  // reads as 'member' here.
  const [myRole, setMyRole] = useState<"member" | "admin">("member");
  // The space's display name for the header (e.g. "Andrew and
  // Juliette's space"). Null until loaded, or when the account has
  // no space yet. Derived from the space's members (see
  // deriveSpaceName), so it grows as people join.
  const [spaceName, setSpaceName] = useState<string | null>(null);
  // The full space record for the invite card (code, expiry, kind).
  // Null until loaded, or when the account has no space yet.
  const [spaceInfo, setSpaceInfo] = useState<SpaceInfo | null>(null);
  // Whether the account belongs to a space yet. Null until the
  // identity load has run; false for a spaceless account, which
  // can't save a name and sees empty lists.
  const [hasSpace, setHasSpace] = useState<boolean | null>(null);
  // Invite code from a shared link (?invite=… on the login page),
  // stashed in localStorage there and read here after sign-in, so
  // the setup flow can prefill the join step.
  const [prefilledInviteCode, setPrefilledInviteCode] = useState("");
  // Regenerating the invite code, and any error from it.
  const [regenPending, setRegenPending] = useState(false);
  const [regenError, setRegenError] = useState("");
  const [identityModal, setIdentityModal] = useState<
    "first-run" | "edit-name" | null
  >(null);
  const [identitySaving, setIdentitySaving] = useState(false);
  const [identityError, setIdentityError] = useState("");
  // The first-run picker is offered once per session; dismissing it
  // doesn't reopen it on every refresh, the forms show their own
  // compact chooser instead.
  const identityPromptedRef = useRef(false);

  // Monotonic load sequence: only the newest load may write state.
  // Without this, two overlapping refreshes (e.g. unlink a photo,
  // then immediately relink it) could finish out of order and the
  // older result would overwrite the newer one, making a saved
  // photo link vanish from the event side until the next reload.
  const loadSeqRef = useRef(0);
  const load = useCallback(async () => {
    const seq = ++loadSeqRef.current;
    const results = await Promise.allSettled([
      listItems(supabase),
      listEvents(supabase),
      listDinnerProposals(supabase),
      listCravings(supabase),
      listTellYouLater(supabase),
      listMemories(supabase),
      // Never throws (null when the seen table is not there yet).
      listSeenMemoryIds(supabase),
      listGroceryItems(supabase),
      listCookedDishes(supabase),
      listDishRatings(supabase),
      listPlaceRatings(supabase),
      // Never throws (null when migration 0023 has not run).
      listEventPlans(supabase),
    ]);
    // A newer load started while this one was in flight; its
    // result wins, this one is stale and must not write state.
    if (seq !== loadSeqRef.current) return;
    const setters = [
      setItems,
      setEvents,
      setProposals,
      setCravings,
      setTellYouLater,
      setMemories,
      setSeenMemoryIds,
      setGroceryItems,
      setCookedDishes,
      setDishRatings,
      setPlaceRatings,
      setEventPlans,
    ] as const;
    let failures = 0;
    results.forEach((r, i) => {
      if (r.status === "fulfilled") {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        (setters[i] as (v: any) => void)(r.value);
      } else {
        failures += 1;
      }
    });
    // Partial failure on a refresh keeps the previous data for the
    // failed lists instead of freezing every list (the old
    // Promise.all behavior) or blanking the page. Only a load
    // where everything failed is a hard error.
    if (failures === results.length) {
      setLoadError("Something didn't load. Please try again.");
    } else {
      setLoadError("");
    }
    setLoading(false);
    // Identity is fetched separately, so a profiles-table problem never
    // blocks the lists above.
    try {
      const profile = await getMyProfile(supabase);
      if (profile) {
        setMe(profile.display_name);
        setMyRole(profile.role === "admin" ? "admin" : "member");
      } else if (!identityPromptedRef.current) {
        identityPromptedRef.current = true;
        setIdentityModal("first-run");
      }
      // Whether the account belongs to a space yet. A spaceless
      // account can't save a name (migration 0007's WITH CHECK
      // rejects a null space_id), so the picker says so up front
      // instead of failing only on save.
      try {
        setHasSpace((await getMySpaceId(supabase)) !== null);
      } catch {
        setHasSpace(null);
      }
      // The space name and invite code are separate from the
      // profile: they come from the spaces table (plus the member
      // names the display name is derived from), and a missing one
      // just falls back to "Our book" in the header.
      try {
        const info = await getMySpaceInfo(supabase);
        setSpaceInfo(info);
        setSpaceName(
          info
            ? deriveSpaceName(
                info.kind,
                info.family_name,
                info.member_names,
                info.stored_name,
              )
            : null,
        );
      } catch {
        setSpaceInfo(null);
        setSpaceName(null);
      }
    } catch {
      // Most likely the profiles table doesn't exist yet (migration 0003
      // hasn't run). The lists above still work; the picker explains
      // what to do when saving fails.
      setMe(null);
      setIdentityError(
        "We couldn't load your name yet — if migration 0003 hasn't run in Supabase, run it first, then pick your name.",
      );
      if (!identityPromptedRef.current) {
        identityPromptedRef.current = true;
        setIdentityModal("first-run");
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /** Loads the whole feedback queue. Admins only — never called for
   * anyone else, so a non-admin never triggers the admin query.
   * The list is also filtered by RLS, so even a stray call from a
   * non-admin would only return their own rows. The user count is
   * fetched alongside it; a failed count lookup (migration 0019
   * not run yet) leaves the stat as "—" and never blocks the list. */
  const loadFeedback = useCallback(async () => {
    if (myRole !== "admin") return;
    setFeedbackLoading(true);
    try {
      setFeedbackItems(await listAllFeedback(supabase));
      setFeedbackError("");
    } catch {
      setFeedbackError("Couldn't load feedback. Please try again.");
    } finally {
      setFeedbackLoading(false);
    }
    try {
      setTotalUserCount(await getTotalUserCount(supabase));
    } catch {
      setTotalUserCount(null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [myRole]);

  // Opening the admin view loads the queue (admins only).
  useEffect(() => {
    if (view === "admin" && myRole === "admin") void loadFeedback();
  }, [view, myRole, loadFeedback]);

  /** Flips one feedback row between open and resolved, updating the
   * list in place instead of reloading the whole queue. */
  async function onToggleFeedbackResolved(id: string, resolved: boolean) {
    try {
      await setFeedbackResolved(supabase, id, resolved);
      setFeedbackItems((rows) =>
        rows.map((r) => (r.id === id ? { ...r, is_resolved: resolved } : r)),
      );
    } catch {
      setFeedbackError("Couldn't update that one. Please try again.");
    }
  }

  /** Deletes one feedback row, dropping it from the list in place. */
  async function onDeleteFeedback(id: string) {
    try {
      await deleteFeedback(supabase, id);
      setFeedbackItems((rows) => rows.filter((r) => r.id !== id));
    } catch {
      setFeedbackError("Couldn't delete that one. Please try again.");
    }
  }

  /** Saves a picked name to the signed-in account's profile row. */
  async function saveIdentity(person: Person) {
    setIdentitySaving(true);
    setIdentityError("");
    try {
      await setMyProfile(supabase, person);
      setMe(person);
      setIdentityModal(null);
      setIdentityError("");
      // A name change can change the derived space name (a
      // relationship space is named after its members), so refresh
      // it rather than showing the old one.
      try {
        const info = await getMySpaceInfo(supabase);
        setSpaceInfo(info);
        setSpaceName(
          info
            ? deriveSpaceName(
                info.kind,
                info.family_name,
                info.member_names,
                info.stored_name,
              )
            : null,
        );
      } catch {
        // Keep the old space name; the lists still reloaded.
      }
    } catch (err) {
      // The "name taken" message is written for the user, so show it
      // verbatim in the picker. A spaceless account can't save a name
      // at all — the profiles upsert fails migration 0007's WITH
      // CHECK, which null never satisfies — so say that plainly
      // instead of blaming migration 0003, which has run. Anything
      // else keeps the generic hint, since a raw database error is
      // no help here.
      if (err instanceof Error && err.message === NAME_TAKEN_MESSAGE) {
        setIdentityError(err.message);
      } else {
        let noSpace = false;
        try {
          noSpace = (await getMySpaceId(supabase)) === null;
        } catch {
          noSpace = false;
        }
        setIdentityError(
          noSpace
            ? NO_SPACE_MESSAGE
            : "That didn't save. If migration 0003 hasn't run in Supabase yet, run it first, then try again.",
        );
      }
    } finally {
      setIdentitySaving(false);
    }
  }

  useEffect(() => {
    void load();
  }, [load]);

  // A shared invite link lands on the login page with ?invite=…,
  // which stashes the code in localStorage; pick it up here so the
  // setup flow can prefill the join step after sign-in.
  useEffect(() => {
    try {
      const code = window.localStorage.getItem(INVITE_CODE_STORAGE_KEY);
      if (code) setPrefilledInviteCode(code);
    } catch {
      // localStorage unavailable; the code just won't prefill.
    }
  }, []);

  /** Clears a consumed invite code from localStorage and state. */
  function clearPrefilledInviteCode() {
    setPrefilledInviteCode("");
    try {
      window.localStorage.removeItem(INVITE_CODE_STORAGE_KEY);
    } catch {
      // ignore
    }
  }

  /** Shows the install guide once, right after a new user finishes
   * account setup. Never when the app is already installed, and
   * never twice on a device — dismissing it once is enough, and the
   * "Install the app" button at the bottom of the home page reopens
   * it on demand. */
  function maybeShowInstallGuide() {
    if (isAppInstalled()) return;
    if (isInstallGuideDismissed()) return;
    setInstallGuideOpen(true);
    installGuideNav.open();
  }

  /** Shows the welcome tour once, right after a new user finishes
   * account setup. Never twice on a device, and never for an
   * existing user — only createSpace and joinSpace call this, and
   * spaceless accounts that haven't finished setup never reach
   * them. Returns true when it opened, so the caller can skip the
   * install guide (it follows when the tour closes instead). */
  function maybeShowWelcomeTour(): boolean {
    if (isWelcomeTourDone()) return false;
    tourFromSetupRef.current = true;
    setWelcomeTourOpen(true);
    welcomeTourNav.open();
    return true;
  }

  /** Creates a space for a spaceless account (kind picker, family
   * asks for a last name) and saves their first name onto it. */
  async function createSpace(args: {
    kind: SpaceKind;
    displayName: string;
    familyName?: string;
  }) {
    setIdentitySaving(true);
    setIdentityError("");
    try {
      await createMySpace(supabase, args);
      clearPrefilledInviteCode();
      setIdentityModal(null);
      setIdentityError("");
      await load();
      if (!maybeShowWelcomeTour()) maybeShowInstallGuide();
    } catch (err) {
      setIdentityError(
        err instanceof Error
          ? err.message
          : "That didn't save. Please try again.",
      );
    } finally {
      setIdentitySaving(false);
    }
  }

  /** Joins a space with an invite code and saves the joiner's first
   * name onto it. Errors are the invite RPC's friendly messages
   * (wrong code, expired code, name already taken). */
  async function joinSpace(args: { code: string; displayName: string }) {
    setIdentitySaving(true);
    setIdentityError("");
    try {
      await joinSpaceByCode(supabase, args);
      clearPrefilledInviteCode();
      setIdentityModal(null);
      setIdentityError("");
      await load();
      if (!maybeShowWelcomeTour()) maybeShowInstallGuide();
    } catch (err) {
      setIdentityError(
        err instanceof Error
          ? err.message
          : "That didn't save. Please try again.",
      );
    } finally {
      setIdentitySaving(false);
    }
  }

  /** Swaps in a fresh invite code for this space; the old code stops
   * working at once. */
  async function onRegenerateCode() {
    setRegenPending(true);
    setRegenError("");
    try {
      await regenerateInviteCode(supabase);
      await load();
    } catch (err) {
      setRegenError(
        err instanceof Error
          ? err.message
          : "That didn't work. Please try again.",
      );
    } finally {
      setRegenPending(false);
    }
  }

  // Start each view at the top so switching feels like turning a
  // page. After a pull-to-refresh restore, put the scroll spot
  // back once data has loaded instead.
  const scrollRestoredRef = useRef(false);
  useEffect(() => {
    if (!scrollRestoredRef.current) return;
    window.scrollTo({ top: 0 });
  }, [view]);
  useEffect(() => {
    if (loading || scrollRestoredRef.current) return;
    scrollRestoredRef.current = true;
    try {
      const raw = window.sessionStorage.getItem(SCROLL_KEY);
      if (raw) {
        const saved = JSON.parse(raw) as { view?: string; y?: number };
        if (saved.view === view && typeof saved.y === "number" && saved.y > 0) {
          window.scrollTo({ top: saved.y });
          return;
        }
      }
    } catch {
      // ignore
    }
    window.scrollTo({ top: 0 });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loading]);

  const season = seasonFor(new Date());
  // Home-page sections can be tucked away with the little arrow in
  // their header. The choice is kept in localStorage, so it sticks on
  // this device. The Add & browse page doesn't pass these props, so its
  // sections stay as they are.
  const { isCollapsed, toggle: toggleSection } = useCollapsedSections();
  const collapseProps = (id: string) => ({
    collapsed: isCollapsed(id),
    onToggleCollapsed: () => toggleSection(id),
  });
  // Home-page layout: which sections are shown, and in what order.
  // Kept in localStorage per device, so each person arranges their own
  // home page. Hiding a section never deletes anything. The Add &
  // browse page reads the same order (see addSections below), but not
  // the visibility — a section hidden on the home page still shows
  // there, since hiding is a home display choice, not a removal.
  const layout = useHomeLayout();
  const [editingLayout, setEditingLayout] = useState(false);
  // Renders the edit controls above one section while Edit layout mode
  // is on: up/down arrows to move it, Hide to tuck it away.
  const editBar = (id: HomeSectionId) => {
    if (!editingLayout) return null;
    const at = layout.indexOf(id);
    return (
      <LayoutEditBar
        id={id}
        isFirst={at <= 0}
        isLast={at < 0 || at >= layout.order.length - 1}
        onMoveUp={() => layout.moveUp(id)}
        onMoveDown={() => layout.moveDown(id)}
        onHide={() => layout.hide(id)}
      />
    );
  };
  // The seasonal panel can browse any season, not just the current one;
  // it starts on the current season.
  const [viewSeason, setViewSeason] = useState<Season>(season);
  const seasonItems = items.filter(
    (i) => i.category === "seasonal" && i.season === viewSeason,
  );
  const seasonOpen = seasonItems.filter((i) => i.status === "idea");
  // Completed wishes, newest first — they read as memories, and each
  // card shows the date it was checked off.
  const seasonDoneItems = seasonItems
    .filter((i) => i.status === "done")
    .sort((a, b) => (b.done_at ?? "").localeCompare(a.done_at ?? ""));
  const seasonDone = seasonDoneItems.length;
  const seasonPct =
    seasonItems.length === 0
      ? 0
      : Math.round((seasonDone / seasonItems.length) * 100);
  const today = todayStr();
  const upcomingEvents = events.filter(
    (e) => e.event_date >= today && e.is_done !== true,
  );
  // Completed plans, newest first. They stay out of Coming up's list,
  // but the pill pop-out and the expandable group under the list keep
  // them one tap away, like the bucket lists' done items.
  const doneEvents = events
    .filter((e) => e.is_done === true)
    .sort((a, b) =>
      (b.done_at ?? b.event_date).localeCompare(a.done_at ?? a.event_date),
    );
  const doneCount = items.filter((i) => i.status === "done").length;

  // Season-change moment: when the calendar season has moved on since the
  // last visit, greet the new season once and offer to carry last season's
  // unfinished wishes over. The last-seen season is kept in localStorage.
  const [prevSeason, setPrevSeason] = useState<Season | null>(null);
  useEffect(() => {
    try {
      const stored = window.localStorage.getItem(SEEN_SEASON_KEY);
      if (stored && SEASONS.includes(stored as Season) && stored !== season) {
        setPrevSeason(stored as Season);
      } else if (stored !== season) {
        window.localStorage.setItem(SEEN_SEASON_KEY, season);
      }
    } catch {
      // localStorage unavailable; the greeting just won't persist.
    }
    // Runs once on mount; `season` is fixed for the life of the page.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const prevSeasonItems =
    prevSeason === null
      ? []
      : items.filter(
          (i) => i.category === "seasonal" && i.season === prevSeason,
        );
  const prevSeasonOpen = prevSeasonItems.filter((i) => i.status === "idea");
  const prevSeasonDone = prevSeasonItems.length - prevSeasonOpen.length;
  const [carryPending, setCarryPending] = useState(false);
  const [carryError, setCarryError] = useState("");

  function dismissSeasonGreeting() {
    try {
      window.localStorage.setItem(SEEN_SEASON_KEY, season);
    } catch {
      // ignore
    }
    setPrevSeason(null);
  }

  async function onCarryOver() {
    setCarryPending(true);
    setCarryError("");
    try {
      await carryOverItems(
        supabase,
        prevSeasonOpen.map((i) => i.id),
        season,
      );
      dismissSeasonGreeting();
      void load();
    } catch {
      setCarryError("That didn't carry over. Please try again.");
    } finally {
      setCarryPending(false);
    }
  }

  const [pickedId, setPickedId] = useState<number | null>(null);
  const pickPool = items.filter(
    (i) =>
      (i.category === "date" ||
        i.category === "dinner" ||
        i.category === "places") &&
      i.status === "idea",
  );
  const picked = pickPool.find((i) => i.id === pickedId) ?? null;

  function pickForTonight() {
    if (pickPool.length === 0) return;
    let next = pickPool[Math.floor(Math.random() * pickPool.length)];
    if (pickPool.length > 1) {
      while (next && next.id === pickedId) {
        next = pickPool[Math.floor(Math.random() * pickPool.length)];
      }
    }
    setPickedId(next ? next.id : null);
  }

  function exportBackup() {
    downloadBackup(
      buildBackup(
        items,
        events,
        proposals,
        cravings,
        tellYouLater,
        memories,
        groceryItems,
        cookedDishes,
        dishRatings,
        placeRatings,
      ),
    );
  }

  /** The link shared by "Share Co-op Mode": the sign-in page, so a
   * friend creates their own account and space. No invite code, no
   * space info — this shares the app, not a space. */
  function shareAppUrl(): string {
    return `${window.location.origin}/login`;
  }

  const SHARE_APP_TEXT =
    "Co-op Mode is a shared little space for you and your person — plans, dates, dinners, cravings, and photos, all in one place.";

  // Copy the app link, with the same textarea fallback as the
  // invite card's copy for browsers that block the clipboard.
  // Returns false only when nothing could be copied at all.
  async function copyShareLink(): Promise<boolean> {
    const url = shareAppUrl();
    try {
      await navigator.clipboard.writeText(url);
      return true;
    } catch {
      const ta = document.createElement("textarea");
      ta.value = url;
      document.body.appendChild(ta);
      ta.select();
      try {
        document.execCommand("copy");
      } catch {
        document.body.removeChild(ta);
        return false;
      }
      document.body.removeChild(ta);
      return true;
    }
  }

  // Share the app: the native share sheet when the browser has
  // one, otherwise copy the link. Closing the share sheet
  // (AbortError) is not an error — leave quietly, no message.
  async function shareApp() {
    const url = shareAppUrl();
    if (typeof navigator.share === "function") {
      try {
        await navigator.share({
          title: "Co-op Mode",
          text: SHARE_APP_TEXT,
          url,
        });
        return;
      } catch (err) {
        if (err instanceof DOMException && err.name === "AbortError") {
          return;
        }
        // Anything else (e.g. the browser refused the share) falls
        // through to copying the link instead.
      }
    }
    if (await copyShareLink()) {
      setShareLinkShown(false);
      setShareCopied(true);
      window.setTimeout(() => setShareCopied(false), 2000);
    } else {
      setShareLinkShown(true);
    }
  }

  // Import a backup file (the prototype's export format, or one from
  // this app). Scrapbook photos are not in the file, so imported
  // memories come in as caption-only entries.
  const importRef = useRef<HTMLInputElement>(null);
  const [importResult, setImportResult] = useState<ImportResult | null>(null);
  const [importError, setImportError] = useState("");
  const [importPending, setImportPending] = useState(false);

  async function onImportFile(file: File | null) {
    if (!file || importPending) return;
    setImportPending(true);
    setImportError("");
    setImportResult(null);
    try {
      const text = await file.text();
      const payload: unknown = JSON.parse(text);
      const result = await importBackup(supabase, payload);
      setImportResult(result);
      void load();
    } catch (err) {
      setImportError(
        err instanceof Error
          ? err.message
          : "That file couldn't be imported. Please check it and try again.",
      );
    } finally {
      setImportPending(false);
      if (importRef.current) importRef.current.value = "";
    }
  }

  async function signOut() {
    await supabase.auth.signOut();
    window.location.href = "/login";
  }

  // Add & browse page: every addable section, in the same order as the
  // home page on this device (same layout hook, same localStorage).
  // Sections hidden on the home page still show here, after the
  // visible ones in default order — hiding is a home display choice,
  // and the user still needs to add to that collection. "Pick for
  // tonight" and the scrapbook have no add form, so they don't appear
  // here; photos live in the scrapbook view. Anything not in the
  // layout registry at all keeps its current relative order at the end
  // (Array.sort is stable), rather than disappearing.
  const addSections = (() => {
    const sections: { id: HomeSectionId; el: ReactNode }[] = [
      {
        id: "seasonal",
        el: (
          <CategorySection category="seasonal" items={items} refresh={load} />
        ),
      },
      {
        id: "coming-up",
        el: (
          <CalendarSection
            events={events}
            plans={eventPlans}
            me={me}
            memories={memories}
            onOpenPhoto={openLinkedPhoto}
            refresh={load}
          />
        ),
      },
      {
        id: "collection-longterm",
        el: (
          <CategorySection category="longterm" items={items} refresh={load} />
        ),
      },
      {
        id: "collection-date",
        el: <CategorySection category="date" items={items} refresh={load} />,
      },
      {
        id: "collection-places",
        el: (
          <CategorySection
            category="places"
            items={items}
            refresh={load}
            me={me}
            placeRatings={placeRatings}
            onNeedIdentity={() => setIdentityModal("first-run")}
          />
        ),
      },
      {
        id: "dinner-week",
        el: (
          <DinnerDecisionsSection
            proposals={proposals}
            dinnerIdeas={items.filter(
              (i) => i.category === "dinner" && i.status === "idea",
            )}
            cookedDishes={cookedDishes}
            dishRatings={dishRatings}
            compact
            refresh={load}
            me={me}
            onPickIdentity={(person) => void saveIdentity(person)}
            onNeedIdentity={() => setIdentityModal("first-run")}
            identitySaving={identitySaving}
            identityError={identityError}
          />
        ),
      },
      {
        id: "cravings",
        el: (
          <CravingsSection
            cravings={cravings}
            compact
            refresh={load}
            me={me}
            onPickIdentity={(person) => void saveIdentity(person)}
            onNeedIdentity={() => setIdentityModal("first-run")}
            identitySaving={identitySaving}
            identityError={identityError}
          />
        ),
      },
      {
        id: "grocery-list",
        el: (
          <GrocerySection
            items={groceryItems}
            refresh={load}
            me={me}
            onPickIdentity={(person) => void saveIdentity(person)}
            onNeedIdentity={() => setIdentityModal("first-run")}
            identitySaving={identitySaving}
            identityError={identityError}
          />
        ),
      },
      {
        id: "tell-you-later",
        el: (
          <TellYouLaterSection
            entries={tellYouLater}
            compact
            refresh={load}
            me={me}
            onPickIdentity={(person) => void saveIdentity(person)}
            onNeedIdentity={() => setIdentityModal("first-run")}
            identitySaving={identitySaving}
            identityError={identityError}
          />
        ),
      },
      {
        id: "collection-dinner",
        el: (
          <CategorySection category="dinner" items={items} refresh={load} />
        ),
      },
      {
        id: "collection-recipe",
        el: (
          <CategorySection
            category="recipe"
            items={items}
            refresh={load}
            me={me}
          />
        ),
      },
      {
        id: "cooked-together",
        el: (
          <CookedSection
            dishes={cookedDishes}
            ratings={dishRatings}
            refresh={load}
            me={me}
            onPickIdentity={(person) => void saveIdentity(person)}
            onNeedIdentity={() => setIdentityModal("first-run")}
            identitySaving={identitySaving}
            identityError={identityError}
          />
        ),
      },
      {
        id: "collection-craft",
        el: <CategorySection category="craft" items={items} refresh={load} />,
      },
    ];
    const orderIndex = new Map(
      [...layout.order, ...layout.hidden].map((id, i) => [id, i] as const),
    );
    return [...sections]
      .sort(
        (a, b) =>
          (orderIndex.get(a.id) ?? Number.POSITIVE_INFINITY) -
          (orderIndex.get(b.id) ?? Number.POSITIVE_INFINITY),
      )
      .map((s) => <Fragment key={s.id}>{s.el}</Fragment>);
  })();

  return (
    <div className="min-h-screen bg-[var(--bg)] text-[var(--text)]">
      <main className="mx-auto w-full max-w-3xl px-4 pb-16">
        {loading && <SproutLoader />}
        {loadError && !loading && (
          <div className="mt-10 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-4">
            <p className="font-medium">Something didn&apos;t load.</p>
            <p className="mt-1 text-sm text-[var(--dim)]">{loadError}</p>
            <button
              type="button"
              onClick={() => {
                setLoading(true);
                void load();
              }}
              className="mt-2 rounded-full bg-[var(--accent)] px-4 py-2 text-sm font-semibold text-white"
            >
              Try again
            </button>
          </div>
        )}

        {!loading && !loadError && view === "home" && (
          <>
            {/* December touch: snowfall + twinkling lights, winter only. */}
            <WinterCheer />
            {/* Hero: just what's coming up, plus one way in to add things. */}
            <header className="pt-6">
              <div className="flex items-center justify-end">
                <div className="flex items-center gap-2">
                  {me && (
                    <button
                      type="button"
                      onClick={() => setIdentityModal("edit-name")}
                      className="rounded-full border border-[var(--border)] bg-[var(--surface)] px-3 py-1 text-xs font-medium text-[var(--dim)]"
                      aria-label={`Change your name, currently ${me}`}
                    >
                      ✎ {me}
                    </button>
                  )}
                  {hasSpace && spaceInfo?.invite_code && (
                    <button
                      type="button"
                      onClick={() => {
                        setInviteOpen(true);
                        inviteNav.open();
                      }}
                      className="rounded-full border border-[var(--border)] bg-[var(--surface)] px-3 py-1 text-xs font-medium text-[var(--dim)]"
                      aria-label="Invite someone to your space"
                    >
                      Invite
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => void signOut()}
                    className="rounded-full border border-[var(--border)] bg-[var(--surface)] px-3 py-1 text-xs font-medium text-[var(--dim)]"
                    aria-label={`Sign out of ${userEmail}`}
                  >
                    Sign out
                  </button>
                </div>
              </div>
              <p className="mt-2 text-center text-base font-medium tracking-wide text-[var(--accent)]">
                {spaceName ?? "Our book"}
              </p>
              <h1 className="font-display mt-1 text-4xl font-semibold leading-tight">
                {season} together {SEASON_EMOJI[season]}
              </h1>
              <p className="mt-2 max-w-md text-base text-[var(--dim)]">
                This is your space — what&apos;s coming up, what you&apos;re
                dreaming of, and what you&apos;ve shared, all in one place.
                Tap “Add new things” when you want to add an idea or plan.
              </p>
              <button
                type="button"
                onClick={() => {
                  setView("add");
                  addNav.open();
                }}
                className="mt-4 inline-flex items-center gap-2 rounded-full bg-[var(--accent)] px-5 py-2.5 text-base font-semibold text-white shadow-sm"
              >
                <span aria-hidden className="text-lg leading-none">
                  +
                </span>
                Add new things
              </button>
              <button
                type="button"
                onClick={() => setEditingLayout((v) => !v)}
                aria-pressed={editingLayout}
                className="ml-2 mt-4 inline-flex items-center gap-2 rounded-full border border-[var(--border)] bg-[var(--surface)] px-5 py-2.5 text-base font-semibold shadow-sm"
              >
                {editingLayout ? "✓ Done" : "Edit layout"}
              </button>
              {editingLayout && (
                <button
                  type="button"
                  onClick={() => layout.reset()}
                  className="ml-2 mt-4 inline-flex items-center gap-2 rounded-full border border-[var(--border)] bg-[var(--surface)] px-5 py-2.5 text-base font-semibold shadow-sm"
                >
                  Reset layout
                </button>
              )}
              {editingLayout && (
                <p className="mt-2 text-sm text-[var(--dim)]">
                  Use the arrows to move a section, Hide to tuck it away.
                  Hidden sections can be brought back from the bottom of the
                  page.
                </p>
              )}
            </header>

            {/* Not part of a space yet: the way back into the setup
                flow when the first-run picker was dismissed. */}
            {hasSpace === false && (
              <section
                aria-label="Set up your space"
                className="mt-6 rounded-[1.4rem] border border-[var(--border)] bg-[var(--surface)] p-4 shadow-sm sm:p-5"
              >
                <h2 className="font-display text-2xl font-semibold leading-tight">
                  You&apos;re not part of a space yet
                </h2>
                <p className="mt-0.5 text-sm text-[var(--dim)]">
                  Create a space for you and your people, or join one
                  with a code someone shared. Nothing shows up here
                  until then.
                </p>
                <button
                  type="button"
                  onClick={() => setIdentityModal("first-run")}
                  className="mt-3 rounded-full bg-[var(--accent)] px-5 py-2.5 text-base font-semibold text-white"
                >
                  Set up my space
                </button>
              </section>
            )}

            {/* Push notifications: a one-time, dismissible offer to get
                a ping when someone else in your space posts something. */}
            <PushBanner me={me} />

            {/* Season-change greeting: shown once when a new season begins. */}
            {prevSeason && (
              <section
                aria-label={`Welcome to ${season}`}
                className="pop-in mt-6 rounded-[1.4rem] border border-[var(--border)] p-4 shadow-sm sm:p-5"
                style={sectionPanelStyle("var(--sky-soft)")}
              >
                <div className="flex items-start gap-3">
                  <span
                    aria-hidden
                    className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-[var(--sky)] text-[22px] shadow-sm"
                  >
                    {SEASON_EMOJI[season]}
                  </span>
                  <div className="min-w-0 flex-1">
                    <h2 className="font-display text-2xl font-semibold leading-tight">
                      Welcome to {season}!
                    </h2>
                    <p className="mt-0.5 text-sm text-[var(--dim)]">
                      {prevSeason} is in the books
                      {prevSeasonItems.length > 0
                        ? ` — you checked off ${prevSeasonDone} of ${prevSeasonItems.length} ${prevSeason} ${
                            prevSeasonItems.length === 1 ? "wish" : "wishes"
                          }.`
                        : "."}
                      {prevSeasonOpen.length > 0
                        ? ` ${prevSeasonOpen.length} ${
                            prevSeasonOpen.length === 1
                              ? "wish didn't"
                              : "wishes didn't"
                          } happen — want to carry ${
                            prevSeasonOpen.length === 1 ? "it" : "them"
                          } into ${season}?`
                        : ""}
                    </p>
                  </div>
                </div>
                <div className="mt-3 flex flex-wrap gap-2">
                  {prevSeasonOpen.length > 0 && (
                    <button
                      type="button"
                      onClick={() => void onCarryOver()}
                      disabled={carryPending}
                      className="rounded-full bg-[var(--accent)] px-4 py-2 text-sm font-semibold text-white disabled:opacity-40"
                    >
                      {carryPending
                        ? "Carrying over…"
                        : `Carry ${prevSeasonOpen.length} into ${season}`}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={dismissSeasonGreeting}
                    className="rounded-full border border-[var(--border)] bg-[var(--surface)] px-4 py-2 text-sm font-medium"
                  >
                    {prevSeasonOpen.length > 0
                      ? `Leave them in ${prevSeason}`
                      : "Lovely, thanks"}
                  </button>
                </div>
                {carryError && (
                  <p className="mt-2 text-sm text-[var(--rose)]">
                    {carryError}
                  </p>
                )}
              </section>
            )}

            {/* Home sections, in the saved layout order. The wrapper is a
                flex column so each section can be moved with the `order`
                style; hiding one just leaves it out. In Edit layout mode
                the container gets a gap between sections and each panel's
                own top margin is flattened, so the edit bar sits tight
                against its own section instead of against the one above. */}
            {editingLayout && (
              <style>{`.layout-editing > div > section { margin-top: 0.25rem; }`}</style>
            )}
            <div
              className={
                editingLayout
                  ? "layout-editing flex flex-col gap-6"
                  : "flex flex-col"
              }
            >
            {layout.isVisible("coming-up") && (
              <div style={{ order: layout.indexOf("coming-up") }}>
                {editBar("coming-up")}
            {/* Coming up: the next plans on the calendar, soonest first. */}
            <section
              aria-label="Coming up"
              className="mt-7 rounded-[1.4rem] border border-[var(--border)] p-4 shadow-sm sm:p-5"
              style={sectionPanelStyle("var(--teal-soft)")}
            >
              <SectionHeader
                emoji="🗓️"
                label="Coming up"
                blurb="Your next plans, in order."
                color="var(--teal)"
                pill={
                  upcomingEvents.length > 0
                    ? `${upcomingEvents.length} coming up`
                    : doneEvents.length > 0
                      ? `${doneEvents.length} done`
                      : undefined
                }
                onPillClick={
                  upcomingEvents.length > 0 || doneEvents.length > 0
                    ? () => {
                        setShowComingUp(true);
                        comingUpNav.open();
                      }
                    : undefined
                }
                collapsed={isCollapsed("coming-up")}
                onToggle={() => toggleSection("coming-up")}
              />
              {/* Top add button — works even when the section is tucked
                  away; the form opens in a pop-out. */}
              <div className="mt-3">
                <button
                  type="button"
                  onClick={() => {
                    setShowAddEvent(true);
                    addEventNav.open();
                  }}
                  className="rounded-full bg-[var(--teal)] px-4 py-2 text-sm font-semibold text-[var(--bg)]"
                >
                  + Add a plan
                </button>
              </div>
              {!isCollapsed("coming-up") && (
                <>
                  {upcomingEvents.length === 0 ? (
                    <EmptyNote text="Nothing on the calendar yet. Tap “+ Add a plan” above to put your next plan in." />
                  ) : (
                    <ul className="mt-3 space-y-2">
                      {upcomingEvents.map((e) => (
                        <EventCard
                          key={e.id}
                          event={e}
                          plans={eventPlans}
                          me={me}
                          memories={memories}
                          onOpenPhoto={openLinkedPhoto}
                          refresh={load}
                        />
                      ))}
                    </ul>
                  )}
                  {doneEvents.length > 0 && (
                    <details className="mt-3">
                      <summary className="cursor-pointer py-1 text-sm font-medium text-[var(--sage)]">
                        ✓ Done together ({doneEvents.length}) · tap to
                        expand
                      </summary>
                      <ul className="mt-2 space-y-2">
                        {doneEvents.map((e) => (
                          <EventCard
                          key={e.id}
                          event={e}
                          plans={eventPlans}
                          me={me}
                          memories={memories}
                          onOpenPhoto={openLinkedPhoto}
                          refresh={load}
                        />
                        ))}
                      </ul>
                    </details>
                  )}
                </>
              )}
            </section>
              </div>
            )}

            {/* Dinner decisions: suggest, accept, decline, or counter. */}
            {layout.isVisible("dinner-week") && (
              <div style={{ order: layout.indexOf("dinner-week") }}>
                {editBar("dinner-week")}
            <DinnerDecisionsSection
              proposals={proposals}
              dinnerIdeas={items.filter(
                (i) => i.category === "dinner" && i.status === "idea",
              )}
              cookedDishes={cookedDishes}
              dishRatings={dishRatings}
              refresh={load}
              me={me}
              onPickIdentity={(person) => void saveIdentity(person)}
              onNeedIdentity={() => setIdentityModal("first-run")}
              identitySaving={identitySaving}
              identityError={identityError}
              {...collapseProps("dinner-week")}
            />
              </div>
            )}

            {/* Cravings: post a hankering, someone else can surprise you. */}
            {layout.isVisible("cravings") && (
              <div style={{ order: layout.indexOf("cravings") }}>
                {editBar("cravings")}
            <CravingsSection
              cravings={cravings}
              refresh={load}
              me={me}
              onPickIdentity={(person) => void saveIdentity(person)}
              onNeedIdentity={() => setIdentityModal("first-run")}
              identitySaving={identitySaving}
              identityError={identityError}
              {...collapseProps("cravings")}
            />
              </div>
            )}

            {/* Grocery list: what to pick up at the shop. */}
            {layout.isVisible("grocery-list") && (
              <div style={{ order: layout.indexOf("grocery-list") }}>
                {editBar("grocery-list")}
            <GrocerySection
              items={groceryItems}
              refresh={load}
              me={me}
              onPickIdentity={(person) => void saveIdentity(person)}
              onNeedIdentity={() => setIdentityModal("first-run")}
              identitySaving={identitySaving}
              identityError={identityError}
              {...collapseProps("grocery-list")}
            />
              </div>
            )}

            {/* Tell you later: something to tell everyone else, a thing to
                remember to do, or good news to celebrate later. */}
            {layout.isVisible("tell-you-later") && (
              <div style={{ order: layout.indexOf("tell-you-later") }}>
                {editBar("tell-you-later")}
            <TellYouLaterSection
              entries={tellYouLater}
              refresh={load}
              me={me}
              onPickIdentity={(person) => void saveIdentity(person)}
              onNeedIdentity={() => setIdentityModal("first-run")}
              identitySaving={identitySaving}
              identityError={identityError}
              {...collapseProps("tell-you-later")}
            />
              </div>
            )}

            {/* Seasonal bucket list: browse any season, current one first. */}
            {layout.isVisible("seasonal") && (
              <div style={{ order: layout.indexOf("seasonal") }}>
                {editBar("seasonal")}
            <section
              aria-label="Seasonal bucket list"
              className="mt-6 rounded-[1.4rem] border border-[var(--border)] p-4 shadow-sm sm:p-5"
              style={sectionPanelStyle("var(--accent-soft)")}
            >
              <SectionHeader
                emoji={SEASON_EMOJI[viewSeason]}
                label="Seasonal bucket list"
                blurb="Wishes for this season and the ones coming up. Check one off when you've lived it."
                color="var(--accent)"
                pill={
                  seasonItems.length > 0
                    ? `${seasonDone}/${seasonItems.length} done`
                    : undefined
                }
                onPillClick={
                  seasonDone > 0
                    ? () => {
                        setShowSeasonDone(true);
                        seasonDoneNav.open();
                      }
                    : undefined
                }
                collapsed={isCollapsed("seasonal")}
                onToggle={() => toggleSection("seasonal")}
              />
              {/* Top add button — works even when the section is tucked
                  away; the form (with the season picker) opens in a
                  pop-out. */}
              <div className="mt-3">
                <button
                  type="button"
                  onClick={() => {
                    setShowAddSeasonal(true);
                    addSeasonalNav.open();
                  }}
                  className="rounded-full bg-[var(--accent)] px-4 py-2 text-sm font-semibold text-white"
                >
                  + Add to Seasonal Bucket List
                </button>
              </div>
              {!isCollapsed("seasonal") && (
                <>
              <div
                className="mt-3 flex flex-wrap gap-1.5"
                role="tablist"
                aria-label="Choose a season to view"
              >
                {SEASONS.map((s) => {
                  const offset = seasonOffset(season, s);
                  const active = s === viewSeason;
                  return (
                    <button
                      key={s}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      aria-label={`View ${s} bucket list${offset === 0 ? " (this season)" : offset === 1 ? " (up next)" : ""}`}
                      onClick={() => setViewSeason(s)}
                      className={`rounded-full px-3.5 py-2 text-sm font-semibold ${
                        active
                          ? "text-white shadow-sm"
                          : "border border-[var(--border)] bg-[var(--surface)]"
                      }`}
                      style={
                        active ? { background: "var(--accent)" } : undefined
                      }
                    >
                      {SEASON_EMOJI[s]} {s}
                      {offset === 0 && (
                        <span className="ml-1 text-xs font-medium opacity-80">
                          · now
                        </span>
                      )}
                      {offset === 1 && (
                        <span className="ml-1 text-xs font-medium opacity-80">
                          · up next
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
              <div
                className="mt-3 h-3 overflow-hidden rounded-full bg-[var(--accent-soft)]"
                role="progressbar"
                aria-valuenow={seasonPct}
                aria-valuemin={0}
                aria-valuemax={100}
                aria-label={`${viewSeason} bucket list progress`}
              >
                <div
                  className="h-full rounded-full bg-[var(--accent)] transition-all"
                  style={{ width: `${seasonPct}%` }}
                />
              </div>
              {seasonOpen.length === 0 ? (
                <EmptyNote
                  text={
                    seasonItems.length > 0
                      ? `Every ${viewSeason} wish is checked off. Nice work, everyone.`
                      : viewSeason === season
                        ? `No ${viewSeason} wishes yet. Tap “+ Add to Seasonal Bucket List” above to dream a few up.`
                        : `Nothing on the ${viewSeason} list yet. Tap “+ Add to Seasonal Bucket List” above to start dreaming it up.`
                  }
                />
              ) : (
                <ul className="mt-3 space-y-2">
                  {seasonOpen.map((i) => (
                    <ItemCard key={i.id} item={i} refresh={load} />
                  ))}
                </ul>
              )}
              {seasonDoneItems.length > 0 && (
                <DoneGroup
                  done={seasonDoneItems}
                  label="Seasonal memories"
                  refresh={load}
                />
              )}
                </>
              )}
            </section>
              </div>
            )}

            {/* Long-term bucket list, places, and idea collections —
                on the home page too, each with a single add button at
                the top. The full add surface (bottom button,
                suggestions) stays on the Add & browse page. */}
            {layout.isVisible("collection-longterm") && (
              <div style={{ order: layout.indexOf("collection-longterm") }}>
                {editBar("collection-longterm")}
            <CategorySection
              category="longterm"
              items={items}
              refresh={load}
              showAdd={false} topAddOnly
              {...collapseProps("collection-longterm")}
            />
              </div>
            )}
            {layout.isVisible("collection-places") && (
              <div style={{ order: layout.indexOf("collection-places") }}>
                {editBar("collection-places")}
            <CategorySection
              category="places"
              items={items}
              refresh={load}
              showAdd={false} topAddOnly
              me={me}
              placeRatings={placeRatings}
              onNeedIdentity={() => setIdentityModal("first-run")}
              {...collapseProps("collection-places")}
            />
              </div>
            )}
            {layout.isVisible("collection-date") && (
              <div style={{ order: layout.indexOf("collection-date") }}>
                {editBar("collection-date")}
            <CategorySection
              category="date"
              items={items}
              refresh={load}
              showAdd={false} topAddOnly
              {...collapseProps("collection-date")}
            />
              </div>
            )}
            {layout.isVisible("collection-dinner") && (
              <div style={{ order: layout.indexOf("collection-dinner") }}>
                {editBar("collection-dinner")}
            <CategorySection
              category="dinner"
              items={items}
              refresh={load}
              showAdd={false} topAddOnly
              {...collapseProps("collection-dinner")}
            />
              </div>
            )}
            {layout.isVisible("collection-recipe") && (
              <div style={{ order: layout.indexOf("collection-recipe") }}>
                {editBar("collection-recipe")}
            <CategorySection
              category="recipe"
              items={items}
              refresh={load}
              showAdd={false} topAddOnly
              me={me}
              {...collapseProps("collection-recipe")}
            />
              </div>
            )}
            {layout.isVisible("cooked-together") && (
              <div style={{ order: layout.indexOf("cooked-together") }}>
                {editBar("cooked-together")}
            <CookedSection
              dishes={cookedDishes}
              ratings={dishRatings}
              refresh={load}
              me={me}
              onPickIdentity={(person) => void saveIdentity(person)}
              onNeedIdentity={() => setIdentityModal("first-run")}
              identitySaving={identitySaving}
              identityError={identityError}
              {...collapseProps("cooked-together")}
            />
              </div>
            )}
            {layout.isVisible("collection-craft") && (
              <div style={{ order: layout.indexOf("collection-craft") }}>
                {editBar("collection-craft")}
            <CategorySection
              category="craft"
              items={items}
              refresh={load}
              showAdd={false} topAddOnly
              {...collapseProps("collection-craft")}
            />
              </div>
            )}

            {/* Pick for tonight */}
            {layout.isVisible("pick-tonight") && (
              <div style={{ order: layout.indexOf("pick-tonight") }}>
                {editBar("pick-tonight")}
            <section
              aria-label="Pick for tonight"
              className="mt-6 rounded-[1.4rem] border border-[var(--border)] bg-[var(--surface)] p-4 shadow-sm sm:p-5"
            >
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="font-display text-2xl font-semibold leading-tight">
                    Can&apos;t decide tonight?
                  </h2>
                  <p className="mt-0.5 text-sm text-[var(--dim)]">
                    Let the book pick a date, dinner, or place to try for you.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={pickForTonight}
                  disabled={pickPool.length === 0}
                  className="rounded-full bg-[var(--accent)] px-4 py-2 text-sm font-semibold text-white disabled:opacity-40"
                >
                  🎲 Pick for tonight
                </button>
              </div>
              {pickPool.length === 0 && (
                <p className="mt-2 text-sm text-[var(--dim)]">
                  Add a date, dinner, or places idea first, under “Add new
                  things.”
                </p>
              )}
              {picked && (
                <div
                  key={picked.id}
                  className="pop-in mt-3 rounded-xl bg-[var(--rose-soft)] p-3"
                >
                  <p className="text-xs font-semibold uppercase tracking-wide text-[var(--rose)]">
                    Tonight&apos;s pick · {CATEGORY_META[picked.category].label}
                  </p>
                  <p className="font-display mt-1 text-xl font-semibold">
                    {picked.title}
                  </p>
                  {picked.notes && (
                    <p className="mt-1 text-sm text-[var(--dim)]">
                      {picked.notes}
                    </p>
                  )}
                  <button
                    type="button"
                    onClick={pickForTonight}
                    className="mt-2 rounded-full border border-[var(--border)] bg-[var(--surface)] px-3 py-1.5 text-sm font-medium"
                  >
                    Pick again
                  </button>
                </div>
              )}
              {doneCount > 0 && (
                <p className="mt-3 text-sm text-[var(--dim)]">
                  ✨ {doneCount} {doneCount === 1 ? "thing" : "things"} checked
                  off together so far.
                </p>
              )}
            </section>
              </div>
            )}

            {/* Scrapbook: a peek at the latest photos, and the way in. */}
            {layout.isVisible("scrapbook") && (
              <div style={{ order: layout.indexOf("scrapbook") }}>
                {editBar("scrapbook")}
            <section
              aria-label="Scrapbook"
              className="mt-6 rounded-[1.4rem] border border-[var(--border)] p-4 shadow-sm sm:p-5"
              style={sectionPanelStyle("var(--berry-soft)")}
            >
              <SectionHeader
                emoji="📸"
                label="Scrapbook"
                blurb="The days you've already lived together, kept like polaroids."
                color="var(--berry)"
                pill={
                  memories.length > 0
                    ? `${memories.length} ${memories.length === 1 ? "memory" : "memories"}`
                    : undefined
                }
                collapsed={isCollapsed("scrapbook")}
                onToggle={() => toggleSection("scrapbook")}
              />
              {/* Top add button — opens the scrapbook with the add
                  pop-out already open. */}
              <div className="mt-3">
                <button
                  type="button"
                  onClick={() => {
                    setScrapbookAddRequest(true);
                    setView("scrapbook");
                    scrapbookNav.open();
                  }}
                  className="rounded-full bg-[var(--berry)] px-4 py-2 text-sm font-semibold text-[var(--bg)]"
                >
                  + Add a memory
                </button>
              </div>
              {!isCollapsed("scrapbook") && (
                <>
              {memories.length > 0 ? (
                <div className="mt-3 grid grid-cols-3 gap-2">
                  {memories.slice(0, 3).map((m) => (
                    <div
                      key={m.id}
                      className="aspect-square w-full overflow-hidden rounded-lg bg-stone-100"
                    >
                      {m.image_url ? (
                        <img
                          src={m.image_url}
                          alt={
                            m.caption || `Memory from ${fmtFull(m.memory_date)}`
                          }
                          className="h-full w-full object-cover"
                          loading="lazy"
                        />
                      ) : (
                        <div className="flex h-full w-full items-center justify-center text-2xl">
                          🖼️
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              ) : (
                <EmptyNote text="No photos pasted in yet. Your first memory is waiting." />
              )}
              <button
                type="button"
                onClick={() => {
                  setView("scrapbook");
                  scrapbookNav.open();
                }}
                className="mt-3 rounded-full bg-[var(--berry)] px-4 py-2 text-sm font-semibold text-[var(--bg)]"
              >
                {memories.length > 0
                  ? "Open the scrapbook →"
                  : "Start the scrapbook →"}
              </button>
                </>
              )}
            </section>
              </div>
            )}
            </div>

            {/* Hidden sections: only appears when at least one section is
                tucked away. Each one gets its own Show button, so any
                single section comes back without resetting the layout. */}
            {layout.hidden.length > 0 && (
              <section
                aria-label="Hidden sections"
                className="mt-6 rounded-[1.4rem] border border-dashed border-[var(--border)] bg-[var(--surface)] p-4 shadow-sm sm:p-5"
              >
                <h2 className="font-display text-xl font-semibold leading-tight">
                  Hidden sections
                </h2>
                <p className="mt-0.5 text-sm text-[var(--dim)]">
                  Tucked away for now. Show one to bring it back at the
                  bottom of your home page, then move it where you like.
                </p>
                <ul className="mt-3 space-y-2">
                  {layout.hidden.map((id) => (
                    <li
                      key={id}
                      className="flex items-center justify-between gap-3"
                    >
                      <span className="text-sm font-medium">
                        {HOME_SECTION_LABELS[id]}
                      </span>
                      <button
                        type="button"
                        onClick={() => layout.show(id)}
                        aria-label={`Show ${HOME_SECTION_LABELS[id]}`}
                        className="rounded-full bg-[var(--accent)] px-4 py-1.5 text-sm font-semibold text-white"
                      >
                        Show
                      </button>
                    </li>
                  ))}
                </ul>
              </section>
            )}

            {/* Backup: download everything, or restore from a file. */}
            <div className="mt-8 text-center">
              <button
                type="button"
                onClick={exportBackup}
                className="rounded-full border border-[var(--border)] bg-[var(--surface)] px-4 py-2 text-sm font-medium"
              >
                ⬇ Back up everything
              </button>
              <input
                ref={importRef}
                type="file"
                accept="application/json,.json"
                aria-label="Choose a backup file to import"
                className="hidden"
                onChange={(e) => void onImportFile(e.target.files?.[0] ?? null)}
              />
              <button
                type="button"
                onClick={() => importRef.current?.click()}
                disabled={importPending}
                className="ml-2 rounded-full border border-[var(--border)] bg-[var(--surface)] px-4 py-2 text-sm font-medium disabled:opacity-40"
              >
                {importPending ? "Importing…" : "⬆ Import a backup"}
              </button>
              {/* Install the app: the way back to the install guide
                  after dismissing it once. Hidden when the app is
                  already installed. The header already holds the
                  name, Invite, and Sign out buttons, so this lives
                  here instead of crowding the top row. */}
              {!isInstalled && (
                <button
                  type="button"
                  onClick={() => {
                    setInstallGuideOpen(true);
                    installGuideNav.open();
                  }}
                  className="ml-2 rounded-full border border-[var(--border)] bg-[var(--surface)] px-4 py-2 text-sm font-medium"
                  aria-label="How to install Co-op Mode on your home screen"
                >
                  Install the app
                </button>
              )}
              {/* Share the app: the sign-in page link (no invite code)
                  for people who might like the app itself. Next to
                  Install so both live at the bottom of the home page,
                  not the header. Shows for any signed-in user —
                  sharing the app needs no space. */}
              <button
                type="button"
                onClick={() => void shareApp()}
                className="ml-2 rounded-full border border-[var(--border)] bg-[var(--surface)] px-4 py-2 text-sm font-medium"
                aria-label="Share Co-op Mode with someone who might like it"
              >
                {shareCopied ? "Link copied!" : "↗ Share Co-op Mode"}
              </button>
              {/* Take the tour again: the welcome walkthrough, for
                  anyone who skipped it or wants to re-pick their home
                  sections. Only once there is a space to grow — a
                  spaceless account has no sections to arrange. Opens
                  without the install guide following it. */}
              {hasSpace && (
                <button
                  type="button"
                  onClick={() => {
                    tourFromSetupRef.current = false;
                    setWelcomeTourOpen(true);
                    welcomeTourNav.open();
                  }}
                  className="ml-2 rounded-full border border-[var(--border)] bg-[var(--surface)] px-4 py-2 text-sm font-medium"
                  aria-label="Take the welcome tour again"
                >
                  🌱 Take the tour
                </button>
              )}
              {shareLinkShown && (
                <p className="mt-2 break-all text-sm text-[var(--dim)]">
                  Copy this link by hand: {shareAppUrl()}
                </p>
              )}
              {/* Send feedback: open to any signed-in user, including
                  spaceless accounts — it goes straight to the admin.
                  Lives here with Install and Share, not the header. */}
              <button
                type="button"
                onClick={() => {
                  setFeedbackOpen(true);
                  feedbackNav.open();
                }}
                className="ml-2 rounded-full border border-[var(--border)] bg-[var(--surface)] px-4 py-2 text-sm font-medium"
                aria-label="Send feedback about Co-op Mode"
              >
                💬 Send feedback
              </button>
              {/* Admin dashboard: only for admins. The view itself
                  is gated a second time below, and the list only
                  loads when the role is 'admin', so a non-admin
                  never triggers the admin query. */}
              {myRole === "admin" && (
                <button
                  type="button"
                  onClick={() => {
                    setView("admin");
                    adminNav.open();
                  }}
                  className="ml-2 rounded-full border border-[var(--border)] bg-[var(--surface)] px-4 py-2 text-sm font-medium"
                  aria-label="Open the admin dashboard"
                >
                  🛠 Admin dashboard
                </button>
              )}
              {importResult && (
                <p className="mt-2 text-sm text-[var(--dim)]">
                  Imported {importResult.items} ideas, {importResult.events}{" "}
                  plans, {importResult.proposals} dinner suggestions,{" "}
                  {importResult.cravings} cravings,{" "}
                  {importResult.tellYouLater} tell-you-later notes,{" "}
                  {importResult.groceryItems} grocery items,{" "}
                  {importResult.cookedDishes} cooked dishes,{" "}
                  {importResult.dishRatings} dish ratings,{" "}
                  {importResult.placeRatings} place ratings, and{" "}
                  {importResult.memories} memories
                  {importResult.skipped > 0
                    ? ` (${importResult.skipped} rows skipped)`
                    : ""}
                  . Scrapbook photos aren&apos;t in backup files, so imported
                  memories come in without photos.
                </p>
              )}
              {importError && (
                <p className="mt-2 text-sm text-[var(--rose)]">
                  {importError}
                </p>
              )}
            </div>
          </>
        )}

        {!loading && !loadError && view === "add" && (
          <>
            {/* Add page: every collection, its add form, and suggestions,
                in the same order as the home page (see addSections). */}
            <header className="pt-6">
              <button
                type="button"
                onClick={() => addNav.closeViaUi()}
                className="rounded-full border border-[var(--border)] bg-[var(--surface)] px-4 py-2 text-sm font-semibold"
              >
                ← Back to what&apos;s coming up
              </button>
              <h1 className="font-display mt-4 text-3xl font-semibold leading-tight">
                Add &amp; browse
              </h1>
              <p className="mt-1 max-w-md text-base text-[var(--dim)]">
                Every list lives here: add new ideas, tap a suggestion, and
                plan what&apos;s next. Photos live in the scrapbook, one tap
                from the home page.
              </p>
            </header>

            {addSections}

            <p className="mt-10 text-center">
              <button
                type="button"
                onClick={() => addNav.closeViaUi()}
                className="rounded-full bg-[var(--accent)] px-5 py-2.5 text-sm font-semibold text-white"
              >
                ← Done — back to what&apos;s coming up
              </button>
            </p>
          </>
        )}

        {!loading && !loadError && view === "scrapbook" && (
          <>
            {/* Scrapbook page: the full polaroid book, reached from home. */}
            <header className="pt-6">
              <button
                type="button"
                onClick={() => scrapbookNav.closeViaUi()}
                className="rounded-full border border-[var(--border)] bg-[var(--surface)] px-4 py-2 text-sm font-semibold"
              >
                ← Back to what&apos;s coming up
              </button>
            </header>
            <ScrapbookSection
              memories={memories}
              events={events}
              seenMemoryIds={seenMemoryIds}
              refresh={load}
              autoOpenAdd={scrapbookAddRequest}
              onAutoOpenAddConsumed={() => setScrapbookAddRequest(false)}
              onMemoryLinkChanged={handleMemoryLinkChanged}
            />
            <p className="mt-10 text-center">
              <button
                type="button"
                onClick={() => scrapbookNav.closeViaUi()}
                className="rounded-full bg-[var(--accent)] px-5 py-2.5 text-sm font-semibold text-white"
              >
                ← Done — back to what&apos;s coming up
              </button>
            </p>
          </>
        )}

        {!loading && !loadError && view === "admin" && myRole === "admin" && (
          <>
            {/* Admin dashboard: the feedback queue from every space,
                newest first. Gated a second time here (the button
                above is the first gate), and the list only loads
                when the role is 'admin', so a non-admin never
                triggers the admin query or sees this view. */}
            <header className="pt-6">
              <button
                type="button"
                onClick={() => adminNav.closeViaUi()}
                className="rounded-full border border-[var(--border)] bg-[var(--surface)] px-4 py-2 text-sm font-semibold"
              >
                ← Back to what&apos;s coming up
              </button>
              <h1 className="font-display mt-4 text-3xl font-semibold leading-tight">
                Admin dashboard
              </h1>
              <p className="mt-1 max-w-md text-base text-[var(--dim)]">
                Feedback from every space, newest first. Only you can
                see this.
              </p>
            </header>

            <AdminDashboard
              items={feedbackItems}
              loading={feedbackLoading}
              error={feedbackError}
              totalUsers={totalUserCount}
              onToggleResolved={onToggleFeedbackResolved}
              onDelete={onDeleteFeedback}
              onRefresh={loadFeedback}
            />

            <p className="mt-10 text-center">
              <button
                type="button"
                onClick={() => adminNav.closeViaUi()}
                className="rounded-full bg-[var(--accent)] px-5 py-2.5 text-sm font-semibold text-white"
              >
                ← Done — back to what&apos;s coming up
              </button>
            </p>
          </>
        )}

        {/* Who are you? — the setup flow the first time someone
            signs in (create or join a space, saving their first name
            with it), and the name-change form when opened from the
            header. After the name is saved, the dinner and cravings
            forms post as them silently. */}
        {identityModal === "first-run" && (
          <SpaceSetupModal
            prefilledCode={prefilledInviteCode}
            saving={identitySaving}
            error={identityError}
            onCreate={(args) => void createSpace(args)}
            onJoin={(args) => void joinSpace(args)}
            onDismiss={() => setIdentityModal(null)}
          />
        )}
        {identityModal === "edit-name" && (
          <IdentityPickerModal
            saving={identitySaving}
            error={identityError}
            noSpace={hasSpace === false}
            initialName={me ?? ""}
            onPick={(person) => void saveIdentity(person)}
            onDismiss={() => setIdentityModal(null)}
          />
        )}

        {/* Invite pop-out: the current code, a copyable link, and a
            way to swap in a fresh one. Opens from the button above. */}
        {inviteOpen && hasSpace && spaceInfo?.invite_code && (
          <SpaceInviteCard
            inviteCode={spaceInfo.invite_code}
            inviteExpiresAt={spaceInfo.invite_expires_at}
            regenerating={regenPending}
            regenError={regenError}
            onRegenerate={() => void onRegenerateCode()}
            onClose={() => inviteNav.closeViaUi()}
          />
        )}

        {/* Install guide: shows once after a new user finishes
            account setup (see maybeShowInstallGuide), or from the
            "Install the app" button at the bottom of the home page.
            Closing it marks it dismissed for this device. */}
        {installGuideOpen && (
          <InstallGuideCard
            installEvent={installEvent}
            onClose={() => installGuideNav.closeViaUi()}
          />
        )}

        {/* Welcome tour: shows once after a new user finishes
            account setup (see maybeShowWelcomeTour), or from the
            "Take the tour" button at the bottom of the home page.
            The picker starts with the sections already visible on
            the home page selected; Done applies the picks to the
            home layout, and every other close path leaves the
            layout as it was. Closing it marks it done for this
            device, and when it fired after setup the install guide
            follows. */}
        {welcomeTourOpen && (
          <WelcomeTourCard
            initialSelected={layout.order}
            onApply={(ids) => layout.setVisible(ids)}
            onClose={() => welcomeTourNav.closeViaUi()}
          />
        )}

        {/* Send feedback: open to any signed-in user. The form sends
            as their display name (or email when they haven't picked
            one), with the device label shown under "Info that will
            be sent". */}
        {feedbackOpen && (
          <FeedbackFormCard
            submittedBy={me ?? userEmail}
            onSubmit={(args) =>
              submitFeedback(supabase, {
                ...args,
                submittedBy: me ?? userEmail,
              })
            }
            onClose={() => feedbackNav.closeViaUi()}
          />
        )}

        {/* Home-page add pop-outs for Coming up and the seasonal
            bucket list (their top buttons live in those sections). */}
        {showAddEvent && (
          <DetailDialog
            label="Add a plan"
            onClose={() => addEventNav.closeViaUi()}
          >
            <AddEventForm
              refresh={load}
              onSaved={() => addEventNav.closeViaUi()}
              onCancel={() => addEventNav.closeViaUi()}
            />
          </DetailDialog>
        )}
        {showAddSeasonal && (
          <DetailDialog
            label="Add to Seasonal Bucket List"
            onClose={() => addSeasonalNav.closeViaUi()}
          >
            <AddItemForm
              category="seasonal"
              refresh={load}
              onSaved={() => addSeasonalNav.closeViaUi()}
              onCancel={() => addSeasonalNav.closeViaUi()}
            />
          </DetailDialog>
        )}
        {/* The seasonal done pop-out, opened from the count pill. */}
        {showSeasonDone && (
          <DetailDialog
            label={`Done: ${viewSeason} bucket list`}
            onClose={() => seasonDoneNav.closeViaUi()}
          >
            <p className="text-sm text-[var(--dim)]">
              {seasonDoneItems.length} checked off — tap one to see its
              details, or move it back to ideas.
            </p>
            <ul className="mt-3 space-y-2">
              {seasonDoneItems.map((i) => (
                <ItemCard key={i.id} item={i} refresh={load} />
              ))}
            </ul>
            <div className="mt-4">
              <button
                type="button"
                onClick={() => seasonDoneNav.closeViaUi()}
                className="rounded-full bg-[var(--accent)] px-5 py-2.5 text-sm font-semibold text-white"
              >
                Close
              </button>
            </div>
          </DetailDialog>
        )}
        {/* The Coming up pop-out, opened from the count pill: the
            upcoming plans first, then completed ones as memories. */}
        {showComingUp && (
          <DetailDialog
            label="Coming up"
            onClose={() => comingUpNav.closeViaUi()}
          >
            {upcomingEvents.length > 0 ? (
              <>
                <p className="text-sm text-[var(--dim)]">
                  {upcomingEvents.length} coming up, soonest first.
                </p>
                <ul className="mt-3 space-y-2">
                  {upcomingEvents.map((e) => (
                    <EventCard
                          key={e.id}
                          event={e}
                          plans={eventPlans}
                          me={me}
                          memories={memories}
                          onOpenPhoto={openLinkedPhoto}
                          refresh={load}
                        />
                  ))}
                </ul>
              </>
            ) : (
              <p className="text-sm text-[var(--dim)]">
                Nothing on the calendar right now.
              </p>
            )}
            {doneEvents.length > 0 && (
              <>
                <h3 className="mt-5 text-sm font-semibold text-[var(--sage)]">
                  ✓ Done together ({doneEvents.length})
                </h3>
                <ul className="mt-2 space-y-2">
                  {doneEvents.map((e) => (
                    <EventCard
                          key={e.id}
                          event={e}
                          plans={eventPlans}
                          me={me}
                          memories={memories}
                          onOpenPhoto={openLinkedPhoto}
                          refresh={load}
                        />
                  ))}
                </ul>
              </>
            )}
            <div className="mt-4">
              <button
                type="button"
                onClick={() => comingUpNav.closeViaUi()}
                className="rounded-full bg-[var(--teal)] px-5 py-2.5 text-sm font-semibold text-[var(--bg)]"
              >
                Close
              </button>
            </div>
          </DetailDialog>
        )}
      </main>

      {/* Enlarged linked photo, over the event detail it was opened
        from. Closing returns to that detail. */}
      {linkedPhoto && (
        <MemoryViewer
          key={linkedPhoto.id}
          memory={linkedPhoto}
          events={events}
          refresh={load}
          onClose={() => linkedPhotoNav.closeViaUi()}
          onMemoryLinkChanged={handleMemoryLinkChanged}
        />
      )}
    </div>
  );
}
