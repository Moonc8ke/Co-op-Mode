"use client";

import { useEffect, useState, type FormEvent } from "react";
import { createClient } from "@/lib/supabase/client";
import {
  counterDinnerProposal,
  deleteDinnerProposal,
  logDinnerAsCooked,
  proposeDinner,
  rateDish,
  respondToDinnerProposal,
  updateDinnerProposal,
} from "@/lib/data";
import { useBackLayer } from "@/lib/back-nav";
import { fmtDay, fmtFull, fmtWhen, relDay, todayStr } from "@/lib/seasons";
import type {
  CookedDish,
  DinnerProposal,
  DishRating,
  Item,
  Person,
} from "@/lib/types";
import { StarPicker } from "./cooked";
import { IdentityMiniPicker } from "./identity";
import {
  DetailDialog,
  EmptyNote,
  SectionHeader,
  sectionPanelStyle,
} from "./shared";

export function DinnerDecisionsSection({
  proposals,
  dinnerIdeas,
  cookedDishes,
  dishRatings,
  compact,
  refresh,
  me,
  onPickIdentity,
  onNeedIdentity,
  identitySaving,
  identityError,
  // On the home page the section can be tucked away with the little
  // arrow in its header. When these aren't given (the Add & browse
  // page), the section is always open and has no arrow.
  collapsed,
  onToggleCollapsed,
}: {
  proposals: DinnerProposal[];
  dinnerIdeas: Item[];
  /** Dishes already in Cooked together, so a decided dinner that
   * was logged shows its logged state instead of the button. */
  cookedDishes: CookedDish[];
  /** Star ratings, so the rate-after-logging pop-out can show the
   * signed-in person's current rating on the dish. */
  dishRatings: DishRating[];
  compact?: boolean;
  refresh: () => void;
  /** Who is signed in (null until they have picked a name). */
  me: Person | null;
  /** Save a name picked in the inline mini-picker. */
  onPickIdentity: (person: Person) => void;
  /** Open the first-run picker (when an action needs an identity). */
  onNeedIdentity: () => void;
  identitySaving: boolean;
  identityError: string;
  collapsed?: boolean;
  onToggleCollapsed?: () => void;
}) {
  const today = todayStr();

  // The add pop-out (see DinnerSuggestForm below), a back step like
  // the scrapbook's add pop-out.
  const [showAdd, setShowAdd] = useState(false);
  const addNav = useBackLayer("add-dinner", showAdd, () => setShowAdd(false));

  function openAdd() {
    setShowAdd(true);
    addNav.open();
  }

  // Dismiss the add pop-out with the keyboard, like the scrapbook's.
  useEffect(() => {
    if (!showAdd) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") addNav.closeViaUi();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [showAdd, addNav]);

  // Rate right after logging: the "Cooked it" button opens a pop-out
  // for the just-logged dish (or the already-logged one), so the
  // stars are right there instead of a hunt through Cooked together.
  // A back layer like the invite pop-out, so system back, edge
  // swipe, backdrop tap, and Done all close it.
  const [ratingDish, setRatingDish] = useState<CookedDish | null>(null);
  const rateNav = useBackLayer("rate-dinner-dish", ratingDish !== null, () =>
    setRatingDish(null),
  );
  function openRating(dish: CookedDish) {
    setRatingDish(dish);
    rateNav.open();
  }
  // "This week" means today onward. Suggestions from before dates were
  // added have no dinner_date and stay visible under "No day picked yet";
  // suggestions for nights that have already passed move to Past dinners.
  const current = proposals.filter(
    (p) => p.dinner_date == null || p.dinner_date >= today,
  );
  const past = proposals.filter(
    (p) => p.dinner_date != null && p.dinner_date < today,
  );
  const pending = current.filter((p) => p.status === "pending");
  const accepted = current.filter((p) => p.status === "accepted");
  const history = current.filter(
    (p) => p.status === "declined" || p.status === "countered",
  );

  // Lay the week's suggestions out by day, soonest first, like the
  // calendar does. Undated suggestions go last.
  type DayGroup = {
    key: string;
    date: string | null;
    pending: DinnerProposal[];
    decided: DinnerProposal[];
  };
  const groups: DayGroup[] = [];
  const byKey = new Map<string, DayGroup>();
  for (const p of [...pending, ...accepted]) {
    const key = p.dinner_date ?? "undated";
    let g = byKey.get(key);
    if (!g) {
      g = { key, date: p.dinner_date, pending: [], decided: [] };
      byKey.set(key, g);
      groups.push(g);
    }
    if (p.status === "pending") g.pending.push(p);
    else g.decided.push(p);
  }
  groups.sort((a, b) => {
    if (a.date == null) return 1;
    if (b.date == null) return -1;
    return a.date < b.date ? -1 : a.date > b.date ? 1 : 0;
  });

  return (
    <>
    <section
      aria-label="Dinner this week"
      className={`${compact ? "mt-8" : "mt-6"} rounded-[1.4rem] border border-[var(--border)] p-4 shadow-sm sm:p-5`}
      style={sectionPanelStyle("var(--gold-soft)")}
    >
      <SectionHeader
        emoji="🍽️"
        label="Dinner this week"
        blurb="Suggest a dinner for a night this week — anyone else can say yes, pass, or propose something else instead."
        color="var(--gold)"
        pill={
          pending.length > 0
            ? `${pending.length} waiting for a reply`
            : accepted.length > 0
              ? "Decided ✓"
              : undefined
        }
        collapsed={collapsed}
        onToggle={onToggleCollapsed}
      />

      {/* Top add button, outside the collapsed block so suggesting
          works even when the section is tucked away. */}
      {me !== null && (
        <div className="mt-3">
          <button
            type="button"
            onClick={openAdd}
            className="rounded-full bg-[var(--gold)] px-4 py-2 text-sm font-semibold text-[var(--bg)]"
          >
            + Suggest a dinner
          </button>
        </div>
      )}

      {!collapsed && (
        <>
      {groups.length > 0 ? (
        groups.map((g) => (
          <div key={g.key} className="mt-4">
            <p className="text-sm font-semibold">
              {g.date ? (
                <>
                  {fmtDay(g.date)}
                  {relDay(g.date) ? (
                    <span className="font-normal text-[var(--dim)]">
                      {" "}
                      · {relDay(g.date)}
                    </span>
                  ) : null}
                </>
              ) : (
                "No day picked yet"
              )}
            </p>
            {g.decided.map((p) => (
              <DecidedBanner
                key={p.id}
                proposal={p}
                day={g.date}
                me={me}
                cookedDishes={cookedDishes}
                refresh={refresh}
                onNeedIdentity={onNeedIdentity}
                onLogged={openRating}
              />
            ))}
            {g.pending.length > 0 && (
              <ul className="mt-2 space-y-3">
                {g.pending.map((p) => (
                  <DinnerProposalCard
                    key={p.id}
                    proposal={p}
                    allProposals={proposals}
                    cookedDishes={cookedDishes}
                    refresh={refresh}
                    me={me}
                    onNeedIdentity={onNeedIdentity}
                    onLogged={openRating}
                  />
                ))}
              </ul>
            )}
          </div>
        ))
      ) : (
        <EmptyNote text="No dinners on the table this week yet. Suggest something below and let everyone else decide." />
      )}

      {/* Suggest a dinner — posted as whoever is signed in. The form
          lives in the add pop-out; the bottom button opens it. */}
      {me === null ? (
        <div className="mt-3 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-3">
          <p className="text-sm font-semibold">Suggest a dinner</p>
          <IdentityMiniPicker
            saving={identitySaving}
            error={identityError}
            onPick={onPickIdentity}
            accent="var(--gold)"
          />
        </div>
      ) : (
        <div className="mt-3">
          <button
            type="button"
            onClick={openAdd}
            className="rounded-full bg-[var(--gold)] px-4 py-2 text-sm font-semibold text-[var(--bg)]"
          >
            + Suggest a dinner
          </button>
        </div>
      )}

      {past.length > 0 && (
        <details className="mt-3">
          <summary className="cursor-pointer py-1 text-sm font-medium text-[var(--dim)]">
            Past dinners ({past.length})
          </summary>
          <ul className="mt-2 space-y-2">
            {[...past].reverse().map((p) => (
              <DinnerProposalCard
                key={p.id}
                proposal={p}
                allProposals={proposals}
                cookedDishes={cookedDishes}
                refresh={refresh}
                me={me}
                onNeedIdentity={onNeedIdentity}
                onLogged={openRating}
                showDay
              />
            ))}
          </ul>
        </details>
      )}

      {history.length > 0 && (
        <details className="mt-3">
          <summary className="cursor-pointer py-1 text-sm font-medium text-[var(--dim)]">
            Earlier suggestions ({history.length})
          </summary>
          <ul className="mt-2 space-y-2">
            {history.map((p) => (
              <DinnerProposalCard
                key={p.id}
                proposal={p}
                allProposals={proposals}
                cookedDishes={cookedDishes}
                refresh={refresh}
                me={me}
                onNeedIdentity={onNeedIdentity}
                onLogged={openRating}
                showDay
              />
            ))}
          </ul>
        </details>
      )}
        </>
      )}
    </section>
      {ratingDish && (
        <RateDishDialog
          dish={ratingDish}
          ratings={dishRatings.filter((r) => r.dish_id === ratingDish.id)}
          me={me}
          refresh={refresh}
          onNeedIdentity={onNeedIdentity}
          onClose={() => rateNav.closeViaUi()}
        />
      )}
      {showAdd && (
        <DetailDialog
          label="Suggest a dinner"
          onClose={() => addNav.closeViaUi()}
        >
          <DinnerSuggestForm
            me={me}
            dinnerIdeas={dinnerIdeas}
            onSaved={() => {
              refresh();
              addNav.closeViaUi();
            }}
            onCancel={() => addNav.closeViaUi()}
          />
        </DetailDialog>
      )}
    </>
  );
}

/** The suggest-a-dinner form (dish, night, notes, plus chips from
 * the dinner ideas), shown in the add pop-out — same fields and
 * validation as the old inline form. */
function DinnerSuggestForm({
  me,
  dinnerIdeas,
  onSaved,
  onCancel,
}: {
  me: Person | null;
  dinnerIdeas: Item[];
  onSaved: () => void;
  onCancel: () => void;
}) {
  const supabase = createClient();
  const [title, setTitle] = useState("");
  const [date, setDate] = useState(todayStr());
  const [notes, setNotes] = useState("");
  const [pendingSubmit, setPendingSubmit] = useState(false);
  const [error, setError] = useState("");

  async function onPropose(e: FormEvent) {
    e.preventDefault();
    if (!title.trim() || pendingSubmit || !me) return;
    setPendingSubmit(true);
    setError("");
    try {
      await proposeDinner(supabase, {
        title: title.trim(),
        notes: notes.trim(),
        suggested_by: me,
        dinner_date: date || null,
      });
      setTitle("");
      setNotes("");
      onSaved();
    } catch {
      setError("That suggestion didn't send. Please try again.");
    } finally {
      setPendingSubmit(false);
    }
  }

  return (
    <form
      onSubmit={onPropose}
      className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-3"
    >
      <p className="text-sm font-semibold">Suggest a dinner</p>
      <div className="mt-2 flex flex-col gap-2 sm:flex-row">
        <input
          aria-label="Dinner idea to suggest"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="What are you thinking? Tacos, that chili, takeout…"
          className="min-w-0 flex-1 rounded-lg border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-base"
        />
        <input
          type="date"
          aria-label="Night for this dinner"
          value={date}
          onChange={(e) => setDate(e.target.value)}
          className="rounded-lg border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-base"
        />
        <button
          type="submit"
          disabled={!title.trim() || pendingSubmit}
          className="rounded-full bg-[var(--gold)] px-4 py-2 text-sm font-semibold text-white disabled:opacity-40"
        >
          {pendingSubmit ? "Sending…" : "Suggest dinner →"}
        </button>
        <button
          type="button"
          onClick={onCancel}
          className="rounded-full border border-[var(--border)] bg-[var(--surface)] px-4 py-2 text-sm font-medium"
        >
          Never mind
        </button>
      </div>
      <input
        aria-label="Notes for this dinner suggestion (optional)"
        value={notes}
        onChange={(e) => setNotes(e.target.value)}
        placeholder="Notes (optional) — we have the ingredients, 30 mins, cozy night in…"
        className="mt-2 w-full rounded-lg border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-sm"
      />
      {dinnerIdeas.length > 0 && (
        <div className="mt-2">
          <p className="text-xs font-semibold uppercase tracking-wide text-[var(--dim)]">
            Or pick from your dinner ideas
          </p>
          <div className="mt-1.5 flex flex-wrap gap-1.5">
            {dinnerIdeas.slice(0, 6).map((idea) => (
              <button
                key={idea.id}
                type="button"
                aria-label={`Suggest dinner idea: ${idea.title}`}
                onClick={() => {
                  setTitle(idea.title);
                  if (idea.notes) setNotes(idea.notes);
                }}
                className="rounded-full border px-3 py-1.5 text-sm font-medium"
                style={{
                  background: "var(--surface)",
                  borderColor: "var(--gold)",
                  color: "var(--gold)",
                }}
              >
                {idea.title}
              </button>
            ))}
          </div>
        </div>
      )}
      {error && <p className="mt-2 text-sm text-[var(--rose)]">{error}</p>}
    </form>
  );
}

/** The cooked-dish row this dinner was already logged as, if any:
 * first the dinner link (migration 0022), then the old match —
 * same title (case-insensitive) and, when the dinner has a night,
 * the same date — which still covers dishes logged before the
 * migration. An undated dinner matches on title alone, since its
 * logged date is just the day it was tapped. */
function findLoggedDish(
  dishes: CookedDish[],
  proposal: DinnerProposal,
): CookedDish | null {
  const linked =
    dishes.find((d) => d.dinner_proposal_id === proposal.id) ?? null;
  if (linked) return linked;
  const title = proposal.title.trim().toLowerCase();
  return (
    dishes.find(
      (d) =>
        d.title.trim().toLowerCase() === title &&
        (proposal.dinner_date == null ||
          d.cooked_date === proposal.dinner_date),
    ) ?? null
  );
}

function isDinnerLogged(
  dishes: CookedDish[],
  proposal: DinnerProposal,
): boolean {
  return findLoggedDish(dishes, proposal) !== null;
}

/** One-tap "we made this" for an accepted dinner: logs it in
 * Cooked together (title and night prefilled, no retyping) and
 * opens the rating pop-out for it, so the stars are right there.
 * After logging it shows a logged state instead of the button;
 * tapping that state opens the rating pop-out for the dish that
 * is already there. The data layer reuses an existing matching
 * dish rather than creating a duplicate. */
function CookedItButton({
  proposal,
  me,
  cookedDishes,
  refresh,
  onNeedIdentity,
  onLogged,
}: {
  proposal: DinnerProposal;
  me: Person | null;
  cookedDishes: CookedDish[];
  refresh: () => void;
  /** Open the first-run picker (when an action needs an identity). */
  onNeedIdentity: () => void;
  /** Open the rating pop-out for the dish that was just logged
   * (or was already logged). */
  onLogged: (dish: CookedDish) => void;
}) {
  const supabase = createClient();
  const [busy, setBusy] = useState(false);
  // The dish this tap just logged, so the logged pill can open the
  // rating pop-out for it right away, even before the refresh
  // brings the new row back down.
  const [savedDish, setSavedDish] = useState<CookedDish | null>(null);
  const [error, setError] = useState("");

  // The local flag flips the button the moment the tap lands, even
  // before the refresh brings the new dish back down.
  const logged = savedDish !== null || isDinnerLogged(cookedDishes, proposal);

  async function onCooked() {
    if (busy || logged) return;
    if (!me) {
      onNeedIdentity();
      return;
    }
    setBusy(true);
    setError("");
    try {
      const dishId = await logDinnerAsCooked(supabase, {
        title: proposal.title,
        dinner_date: proposal.dinner_date,
        dinner_proposal_id: proposal.id,
        cooked_by: me,
      });
      const dish: CookedDish = {
        id: dishId,
        title: proposal.title.trim(),
        cooked_date:
          proposal.dinner_date ?? new Date().toISOString().slice(0, 10),
        item_id: null,
        dinner_proposal_id: proposal.id,
        cooked_by: me,
        space_id: proposal.space_id,
        created_at: new Date().toISOString(),
      };
      setSavedDish(dish);
      refresh();
      onLogged(dish);
    } catch {
      setError("That didn't save. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  function openLogged() {
    const dish = savedDish ?? findLoggedDish(cookedDishes, proposal);
    if (dish) onLogged(dish);
  }

  if (logged) {
    return (
      <button
        type="button"
        aria-label={`Rate ${proposal.title} in Cooked together`}
        onClick={openLogged}
        className="rounded-full bg-[var(--sage-soft)] px-4 py-2 text-sm font-semibold text-[var(--sage)]"
      >
        ✓ In Cooked together · Rate it
      </button>
    );
  }

  return (
    <span className="inline-flex flex-col items-start gap-1">
      <button
        type="button"
        aria-label={`Log ${proposal.title} as a cooked dish to rate it`}
        onClick={() => void onCooked()}
        disabled={busy}
        className="rounded-full bg-[var(--gold)] px-4 py-2 text-sm font-semibold text-white disabled:opacity-40"
      >
        {busy ? "Saving…" : "🍳 Cooked it"}
      </button>
      {error && <span className="text-sm text-[var(--rose)]">{error}</span>}
    </span>
  );
}

/** Inline edit for a dinner suggestion: dish, night, and notes,
 * prefilled like the suggest form. Saving keeps the proposal's
 * status (an accepted dinner stays accepted, no re-acceptance)
 * and stays silent — no push notification for an edit. */
function DinnerEditForm({
  proposal,
  refresh,
  onDone,
}: {
  proposal: DinnerProposal;
  refresh: () => void;
  onDone: () => void;
}) {
  const supabase = createClient();
  const [title, setTitle] = useState(proposal.title);
  const [date, setDate] = useState(proposal.dinner_date ?? "");
  const [notes, setNotes] = useState(proposal.notes ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function onSave(e: FormEvent) {
    e.preventDefault();
    if (!title.trim() || busy) return;
    setBusy(true);
    setError("");
    try {
      await updateDinnerProposal(supabase, proposal.id, {
        title: title.trim(),
        dinner_date: date || null,
        notes: notes.trim(),
      });
      refresh();
      onDone();
    } catch {
      setError("That edit didn't save. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form
      onSubmit={onSave}
      className="mt-2 rounded-xl bg-[var(--bg)] p-3"
    >
      <p className="text-sm font-medium">Edit this dinner</p>
      <div className="mt-2 flex flex-col gap-2 sm:flex-row">
        <input
          aria-label="Dinner"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="What are you thinking? Tacos, that chili, takeout…"
          autoFocus
          className="min-w-0 flex-1 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-base"
        />
        <input
          type="date"
          aria-label="Night for this dinner"
          value={date}
          onChange={(e) => setDate(e.target.value)}
          className="rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-base"
        />
        <button
          type="submit"
          disabled={!title.trim() || busy}
          className="rounded-full px-4 py-2 text-sm font-semibold text-white disabled:opacity-40"
          style={{ background: "var(--gold)" }}
        >
          {busy ? "Saving…" : "Save changes"}
        </button>
      </div>
      <input
        aria-label="Notes for this dinner (optional)"
        value={notes}
        onChange={(e) => setNotes(e.target.value)}
        placeholder="Notes (optional)"
        className="mt-2 w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm"
      />
      <button
        type="button"
        onClick={onDone}
        className="mt-2 rounded-full border border-[var(--border)] bg-[var(--surface)] px-3 py-1.5 text-sm font-medium"
      >
        Cancel
      </button>
      {error && <p className="mt-2 text-sm text-[var(--rose)]">{error}</p>}
    </form>
  );
}

/** Rate a just-logged (or already-logged) dish without leaving the
 * dinner section: the dish name and night, the same star picker as
 * Cooked together, and a Done button. Rating saves through the
 * existing rateDish path and updates in place. */
function RateDishDialog({
  dish,
  ratings,
  me,
  refresh,
  onNeedIdentity,
  onClose,
}: {
  dish: CookedDish;
  ratings: DishRating[];
  me: Person | null;
  refresh: () => void;
  /** Open the first-run picker (when an action needs an identity). */
  onNeedIdentity: () => void;
  onClose: () => void;
}) {
  const supabase = createClient();
  const myRating = me
    ? (ratings.find((r) => r.rated_by === me) ?? null)
    : null;
  const average =
    ratings.length > 0
      ? ratings.reduce((sum, r) => sum + r.stars, 0) / ratings.length
      : null;

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  // The signed-in person's note on this dish, same shape as the
  // Cooked together card: typing then tapping a star saves both at
  // once, and the Save button below updates just the note.
  const [note, setNote] = useState(myRating?.note ?? "");
  useEffect(() => {
    setNote(myRating?.note ?? "");
  }, [myRating?.note]);

  async function onRate(stars: number) {
    if (busy) return;
    if (!me) {
      onNeedIdentity();
      return;
    }
    setBusy(true);
    setError("");
    try {
      await rateDish(supabase, {
        dish_id: dish.id,
        rated_by: me,
        stars,
        note,
      });
      refresh();
    } catch {
      setError("That rating didn't save. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  async function saveNote() {
    if (busy || !me || !myRating) return;
    setBusy(true);
    setError("");
    try {
      await rateDish(supabase, {
        dish_id: dish.id,
        rated_by: me,
        stars: myRating.stars,
        note,
      });
      refresh();
    } catch {
      setError("That note didn't save. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <DetailDialog label={`Rate ${dish.title}`} onClose={onClose}>
      <p className="font-display text-xl font-semibold leading-tight">
        {dish.title}
      </p>
      <p className="mt-0.5 text-sm text-[var(--dim)]">
        Cooked {fmtFull(dish.cooked_date)}
        {dish.cooked_by ? ` · by ${dish.cooked_by}` : ""}
      </p>
      {average !== null && (
        <p className="mt-1 text-sm font-semibold text-[var(--gold)]">
          ★ {average.toFixed(1)} · {ratings.length}{" "}
          {ratings.length === 1 ? "rating" : "ratings"}
        </p>
      )}
      <div className="mt-3 border-t border-[var(--border)] pt-3">
        <p className="text-sm font-medium">
          {myRating
            ? `Your rating: ${myRating.stars} of 5 — tap to change it`
            : "How was it? Tap a star to rate it"}
        </p>
        <StarPicker
          value={myRating?.stars ?? null}
          onRate={(n) => void onRate(n)}
          disabled={busy}
          dishTitle={dish.title}
        >
          {myRating && (
            <span className="ml-2 text-sm text-[var(--dim)]">
              You gave it {myRating.stars}/5
            </span>
          )}
        </StarPicker>
        <div className="mt-2 flex gap-2">
          <input
            aria-label={`Note on ${dish.title} (optional)`}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            maxLength={280}
            placeholder="Add a note, e.g. too salty, make again!"
            disabled={busy}
            className="min-w-0 flex-1 rounded-lg border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-sm"
          />
          <button
            type="button"
            onClick={() => void saveNote()}
            disabled={
              busy || !myRating || note.trim() === (myRating?.note ?? "")
            }
            title={
              myRating
                ? "Save your note"
                : "Tap a star first, then add a note"
            }
            className="shrink-0 rounded-full border border-[var(--border)] bg-[var(--surface)] px-3 py-1.5 text-sm font-medium disabled:opacity-40"
          >
            Save note
          </button>
        </div>
        {error && <p className="mt-1.5 text-sm text-[var(--rose)]">{error}</p>}
      </div>
      <div className="mt-4 flex justify-end">
        <button
          type="button"
          onClick={onClose}
          className="rounded-full bg-[var(--gold)] px-4 py-2 text-sm font-semibold text-white"
        >
          Done
        </button>
      </div>
    </DetailDialog>
  );
}

/** The green "It's decided" banner for one night's accepted dinner. */
function DecidedBanner({
  proposal,
  day,
  me,
  cookedDishes,
  refresh,
  onNeedIdentity,
  onLogged,
}: {
  proposal: DinnerProposal;
  day: string | null;
  me: Person | null;
  cookedDishes: CookedDish[];
  refresh: () => void;
  /** Open the first-run picker (when an action needs an identity). */
  onNeedIdentity: () => void;
  /** Open the rating pop-out for the dish that was just logged
   * (or was already logged). */
  onLogged: (dish: CookedDish) => void;
}) {
  const [editing, setEditing] = useState(false);

  return (
    <div className="pop-in card-lift mt-2 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-3.5">
      <p className="text-xs font-semibold uppercase tracking-wide text-[var(--sage)]">
        ✓ It&apos;s decided
        {day ? ` — ${fmtDay(day)}` : ""}
      </p>
      <p className="font-display mt-1 text-xl font-semibold leading-tight">
        {proposal.title}
      </p>
      {proposal.notes && (
        <p className="mt-1 text-sm text-[var(--dim)]">{proposal.notes}</p>
      )}
      <p className="mt-1.5 text-sm text-[var(--dim)]">
        {proposal.suggested_by} suggested it
        {proposal.responded_by
          ? ` · ${proposal.responded_by} said yes`
          : ""}
        {proposal.responded_at
          ? ` · ${fmtWhen(proposal.responded_at)}`
          : ""}
      </p>
      {editing ? (
        <DinnerEditForm
          proposal={proposal}
          refresh={refresh}
          onDone={() => setEditing(false)}
        />
      ) : (
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <CookedItButton
            proposal={proposal}
            me={me}
            cookedDishes={cookedDishes}
            refresh={refresh}
            onNeedIdentity={onNeedIdentity}
            onLogged={onLogged}
          />
          <button
            type="button"
            aria-label={`Edit dinner ${proposal.title}`}
            onClick={() => setEditing(true)}
            className="rounded-full border border-[var(--border)] px-3 py-2 text-sm font-medium"
          >
            ✎ Edit
          </button>
        </div>
      )}
    </div>
  );
}

function DinnerProposalCard({
  proposal,
  allProposals,
  cookedDishes,
  refresh,
  me,
  onNeedIdentity,
  onLogged,
  showDay,
}: {
  proposal: DinnerProposal;
  allProposals: DinnerProposal[];
  cookedDishes: CookedDish[];
  refresh: () => void;
  /** Who is signed in (null until they have picked a name). */
  me: Person | null;
  /** Open the first-run picker (when an action needs an identity). */
  onNeedIdentity: () => void;
  /** Open the rating pop-out for the dish that was just logged
   * (or was already logged). */
  onLogged: (dish: CookedDish) => void;
  /** Show which night this is for (cards outside a day group). */
  showDay?: boolean;
}) {
  const supabase = createClient();
  // The person answering is whoever is signed in — the buttons below
  // act as them. (It used to be "the other partner"; a space can hold
  // any number of people now.)
  const responder = me ?? "You";
  // The person who suggested a dinner can't answer it themselves —
  // the reply is for everyone else. A counter is a new row suggested
  // by someone else, so the original suggester can answer that one.
  // Names are unique within a space (migration 0010), so comparing
  // the signed-in name to the row's suggester is the identity check.
  const isSuggester = me !== null && me === proposal.suggested_by;
  const counterOf =
    proposal.counter_of_id != null
      ? (allProposals.find((p) => p.id === proposal.counter_of_id) ?? null)
      : null;

  const [showCounter, setShowCounter] = useState(false);
  const [counterTitle, setCounterTitle] = useState("");
  const [counterNotes, setCounterNotes] = useState("");
  const [editing, setEditing] = useState(false);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function respond(response: "accepted" | "declined") {
    if (!me) {
      onNeedIdentity();
      return;
    }
    setBusy(true);
    setError("");
    try {
      await respondToDinnerProposal(supabase, proposal.id, response, me);
      refresh();
    } catch {
      setError("That didn't save. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  async function onCounter(e: FormEvent) {
    e.preventDefault();
    if (!counterTitle.trim() || busy) return;
    if (!me) {
      onNeedIdentity();
      return;
    }
    setBusy(true);
    setError("");
    try {
      await counterDinnerProposal(
        supabase,
        proposal.id,
        {
          title: counterTitle.trim(),
          notes: counterNotes.trim(),
        },
        me,
      );
      setShowCounter(false);
      setCounterTitle("");
      setCounterNotes("");
      refresh();
    } catch {
      setError("That counter didn't send. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    setBusy(true);
    try {
      await deleteDinnerProposal(supabase, proposal.id);
      refresh();
    } finally {
      setBusy(false);
    }
  }

  const isPending = proposal.status === "pending";
  const isAccepted = proposal.status === "accepted";

  return (
    <li
      className={`card-lift rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-3.5 shadow-sm ${!isPending && !isAccepted ? "opacity-80" : ""}`}
      style={{ borderLeft: "5px solid var(--gold)" }}
    >
      <div className="flex flex-wrap items-center gap-2">
        <span
          className="rounded-full px-2.5 py-1 text-xs font-semibold text-white"
          style={{ background: "var(--gold)" }}
        >
          {proposal.suggested_by} suggested
        </span>
        {counterOf && (
          <span className="rounded-full bg-[var(--gold-soft)] px-2.5 py-1 text-xs font-medium text-[var(--gold)]">
            Instead of: {counterOf.title}
          </span>
        )}
        <span className="text-xs text-[var(--dim)]">
          {fmtWhen(proposal.created_at)}
          {showDay
            ? proposal.dinner_date
              ? ` · ${fmtDay(proposal.dinner_date)}`
              : " · No day picked"
            : ""}
        </span>
        {!isPending && (
          <span
            className={`ml-auto rounded-full px-2.5 py-1 text-xs font-semibold ${
              isAccepted
                ? "bg-[var(--sage-soft)] text-[var(--sage)]"
                : proposal.status === "countered"
                  ? "bg-[var(--gold-soft)] text-[var(--gold)]"
                  : "bg-[var(--rose-soft)] text-[var(--rose)]"
            }`}
          >
            {isAccepted
              ? "✓ Accepted"
              : proposal.status === "countered"
                ? "↩ Countered"
                : "✕ Declined"}
          </span>
        )}
      </div>

      <p className="font-display mt-2 text-xl font-semibold leading-tight">
        {proposal.title}
      </p>
      {proposal.notes && (
        <p className="mt-1 text-sm leading-relaxed text-[var(--dim)]">
          {proposal.notes}
        </p>
      )}

      {!isPending && proposal.responded_by && (
        <p className="mt-1.5 text-sm text-[var(--dim)]">
          {isAccepted
            ? `${proposal.responded_by} said yes`
            : proposal.status === "countered"
              ? `${proposal.responded_by} proposed something else instead`
              : `${proposal.responded_by} passed on this one`}
          {proposal.responded_at
            ? ` · ${fmtWhen(proposal.responded_at)}`
            : ""}
        </p>
      )}

      {isPending && editing && (
        <DinnerEditForm
          proposal={proposal}
          refresh={refresh}
          onDone={() => setEditing(false)}
        />
      )}
      {isPending && !editing && isSuggester && (
        <div className="mt-3 border-t border-[var(--border)] pt-3">
          <p className="text-sm text-[var(--dim)]">
            You suggested this — waiting for everyone else to weigh in.
          </p>
          <div className="mt-2 flex flex-wrap gap-2">
            <button
              type="button"
              aria-label={`Edit suggestion ${proposal.title}`}
              onClick={() => setEditing(true)}
              className="rounded-full border border-[var(--border)] bg-[var(--surface)] px-4 py-2 text-sm font-medium"
            >
              ✎ Edit
            </button>
            {confirmingDelete ? (
              <span className="flex gap-1">
                <button
                  type="button"
                  aria-label={`Confirm delete suggestion ${proposal.title}`}
                  onClick={() => void remove()}
                  className="rounded-full bg-[var(--rose)] px-3 py-2 text-sm font-semibold text-white"
                >
                  Delete
                </button>
                <button
                  type="button"
                  aria-label="Cancel delete suggestion"
                  onClick={() => setConfirmingDelete(false)}
                  className="rounded-full border border-[var(--border)] px-3 py-2 text-sm"
                >
                  Keep
                </button>
              </span>
            ) : (
              <button
                type="button"
                aria-label={`Delete suggestion ${proposal.title}`}
                onClick={() => setConfirmingDelete(true)}
                className="rounded-full px-2 py-2 text-sm text-[var(--dim)]"
              >
                ✕
              </button>
            )}
          </div>
        </div>
      )}
      {isPending && !editing && !isSuggester && (
        <div className="mt-3 border-t border-[var(--border)] pt-3">
          <p className="text-sm font-medium">
            {responder}, what do you think?
          </p>
          {!showCounter ? (
            <div className="mt-2 flex flex-wrap gap-2">
              <button
                type="button"
                aria-label={`${responder} accepts dinner: ${proposal.title}`}
                onClick={() => void respond("accepted")}
                disabled={busy}
                className="rounded-full bg-[var(--sage)] px-4 py-2 text-sm font-semibold text-white disabled:opacity-40"
              >
                {busy ? "…" : "✓ Sounds good"}
              </button>
              <button
                type="button"
                aria-label={`${responder} declines dinner: ${proposal.title}`}
                onClick={() => void respond("declined")}
                disabled={busy}
                className="rounded-full border border-[var(--border)] bg-[var(--surface)] px-4 py-2 text-sm font-medium disabled:opacity-40"
              >
                ✕ Not this one
              </button>
              <button
                type="button"
                aria-label={`${responder} proposes something else instead of ${proposal.title}`}
                onClick={() => setShowCounter(true)}
                className="rounded-full px-4 py-2 text-sm font-semibold text-white"
                style={{ background: "var(--gold)" }}
              >
                💡 Propose something else
              </button>
              <button
                type="button"
                aria-label={`Edit suggestion ${proposal.title}`}
                onClick={() => setEditing(true)}
                className="rounded-full border border-[var(--border)] bg-[var(--surface)] px-4 py-2 text-sm font-medium"
              >
                ✎ Edit
              </button>
              {confirmingDelete ? (
                <span className="flex gap-1">
                  <button
                    type="button"
                    aria-label={`Confirm delete suggestion ${proposal.title}`}
                    onClick={() => void remove()}
                    className="rounded-full bg-[var(--rose)] px-3 py-2 text-sm font-semibold text-white"
                  >
                    Delete
                  </button>
                  <button
                    type="button"
                    aria-label="Cancel delete suggestion"
                    onClick={() => setConfirmingDelete(false)}
                    className="rounded-full border border-[var(--border)] px-3 py-2 text-sm"
                  >
                    Keep
                  </button>
                </span>
              ) : (
                <button
                  type="button"
                  aria-label={`Delete suggestion ${proposal.title}`}
                  onClick={() => setConfirmingDelete(true)}
                  className="rounded-full px-2 py-2 text-sm text-[var(--dim)]"
                >
                  ✕
                </button>
              )}
            </div>
          ) : (
            <form
              onSubmit={onCounter}
              className="mt-2 rounded-xl bg-[var(--bg)] p-3"
            >
              <p className="text-sm font-medium">
                {responder}&apos;s counter-suggestion
              </p>
              <div className="mt-2 flex flex-col gap-2 sm:flex-row">
                <input
                  aria-label={`${responder}'s counter dinner idea`}
                  value={counterTitle}
                  onChange={(e) => setCounterTitle(e.target.value)}
                  placeholder="How about instead…"
                  autoFocus
                  className="min-w-0 flex-1 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-base"
                />
                <button
                  type="submit"
                  disabled={!counterTitle.trim() || busy}
                  className="rounded-full px-4 py-2 text-sm font-semibold text-white disabled:opacity-40"
                  style={{ background: "var(--gold)" }}
                >
                  {busy ? "Sending…" : "Send counter →"}
                </button>
              </div>
              <input
                aria-label="Notes for counter suggestion (optional)"
                value={counterNotes}
                onChange={(e) => setCounterNotes(e.target.value)}
                placeholder="Notes (optional) — why this one, or what you fancy instead"
                className="mt-2 w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm"
              />
              <button
                type="button"
                onClick={() => setShowCounter(false)}
                className="mt-2 rounded-full border border-[var(--border)] bg-[var(--surface)] px-3 py-1.5 text-sm font-medium"
              >
                Never mind, back to deciding
              </button>
              {error && (
                <p className="mt-2 text-sm text-[var(--rose)]">{error}</p>
              )}
            </form>
          )}
          {error && !showCounter && (
            <p className="mt-2 text-sm text-[var(--rose)]">{error}</p>
          )}
        </div>
      )}

      {!isPending && editing && (
        <DinnerEditForm
          proposal={proposal}
          refresh={refresh}
          onDone={() => setEditing(false)}
        />
      )}
      {!isPending && !editing && (
        <div className="mt-2 flex flex-wrap items-center justify-end gap-2">
          {isAccepted && (
            <CookedItButton
              proposal={proposal}
              me={me}
              cookedDishes={cookedDishes}
              refresh={refresh}
              onNeedIdentity={onNeedIdentity}
              onLogged={onLogged}
            />
          )}
          <button
            type="button"
            aria-label={`Edit suggestion ${proposal.title}`}
            onClick={() => setEditing(true)}
            className="rounded-full border border-[var(--border)] px-3 py-1.5 text-sm font-medium"
          >
            ✎ Edit
          </button>
          {confirmingDelete ? (
            <span className="flex gap-1">
              <button
                type="button"
                aria-label={`Confirm delete suggestion ${proposal.title}`}
                onClick={() => void remove()}
                className="rounded-full bg-[var(--rose)] px-3 py-1.5 text-sm font-semibold text-white"
              >
                Delete
              </button>
              <button
                type="button"
                aria-label="Cancel delete suggestion"
                onClick={() => setConfirmingDelete(false)}
                className="rounded-full border border-[var(--border)] px-3 py-1.5 text-sm"
              >
                Keep
              </button>
            </span>
          ) : (
            <button
              type="button"
              aria-label={`Delete suggestion ${proposal.title}`}
              onClick={() => setConfirmingDelete(true)}
              className="rounded-full px-2 py-1 text-xs text-[var(--dim)]"
            >
              Remove ✕
            </button>
          )}
        </div>
      )}
    </li>
  );
}
