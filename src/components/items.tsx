"use client";

import { useEffect, useState, type FormEvent } from "react";
import { createClient } from "@/lib/supabase/client";
import {
  addCookedDish,
  addItem,
  deleteItem,
  ratePlace,
  setItemStatus,
  updateItem,
} from "@/lib/data";
import { CATEGORY_META, SEASONAL_SUGGESTIONS, SUGGESTIONS } from "@/lib/suggestions";
import { fmtFull, SEASONS, seasonFor, SEASON_EMOJI, todayStr } from "@/lib/seasons";
import type { Category, Item, Person, PlaceRating, Season } from "@/lib/types";
import { DetailDialog, EmptyNote, SectionHeader, sectionPanelStyle } from "./shared";
import { StarPicker, Stars } from "./cooked";
import { useBackLayer } from "@/lib/back-nav";

export function CategorySection({
  category,
  items,
  refresh,
  // On the home page the collections are browse-only: the add form and
  // suggestion chips stay on the Add & browse page, which is the place
  // for adding new things.
  showAdd = true,
  // ...except for one small add button at the top, which opens the
  // same add pop-out. No bottom button, no suggestion chips.
  topAddOnly = false,
  // On the home page each section can be tucked away with the little
  // arrow in its header. When these aren't given (the Add & browse
  // page), the section is always open and has no arrow.
  collapsed,
  onToggleCollapsed,
  // Who is signed in, so a recipe idea's "Cooked it" button can
  // record who cooked it. Only recipe cards use it.
  me,
  // Star ratings on places (migration 0021), loaded with the rest
  // of the data. Only place cards use them.
  placeRatings,
  // Open the first-run picker (when an action needs an identity).
  onNeedIdentity,
}: {
  category: Category;
  items: Item[];
  refresh: () => void;
  showAdd?: boolean;
  topAddOnly?: boolean;
  collapsed?: boolean;
  onToggleCollapsed?: () => void;
  me?: Person | null;
  placeRatings?: PlaceRating[];
  onNeedIdentity?: () => void;
}) {
  const meta = CATEGORY_META[category];
  const mine = items.filter((i) => i.category === category);
  const open = mine.filter((i) => i.status === "idea");
  // Done items read as memories, so newest completion first. Items
  // without a done_at (checked off before dates were recorded) sink
  // to the bottom. ISO timestamps sort correctly as strings.
  const done = mine
    .filter((i) => i.status === "done")
    .sort((a, b) => (b.done_at ?? "").localeCompare(a.done_at ?? ""));

  // The add pop-out (see AddItemForm below), a back step like the
  // scrapbook's add pop-out. One per category, so the back-layer key
  // carries the category.
  const [showAddDialog, setShowAddDialog] = useState(false);
  const addNav = useBackLayer(`add-item-${category}`, showAddDialog, () =>
    setShowAddDialog(false),
  );

  function openAdd() {
    setShowAddDialog(true);
    addNav.open();
  }

  // Dismiss the add pop-out with the keyboard, like the scrapbook's.
  useEffect(() => {
    if (!showAddDialog) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") addNav.closeViaUi();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [showAddDialog, addNav]);

  // The done pop-out: tapping the "N/M done" pill in the header opens
  // a pop-out listing this section's completed items, so a checked-off
  // item can be viewed (and moved back to ideas) without digging
  // through the inline list. Same back/Escape/backdrop behavior as
  // the add pop-out. The pill only opens it when there is at least
  // one done item; an empty pop-out would be pointless.
  const [showDoneDialog, setShowDoneDialog] = useState(false);
  const doneNav = useBackLayer(
    `done-items-${category}`,
    showDoneDialog,
    () => setShowDoneDialog(false),
  );

  function openDone() {
    setShowDoneDialog(true);
    doneNav.open();
  }

  useEffect(() => {
    if (!showDoneDialog) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") doneNav.closeViaUi();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [showDoneDialog, doneNav]);

  return (
    <section
      aria-label={meta.label}
      className="mt-8 rounded-[1.4rem] border border-[var(--border)] p-4 shadow-sm sm:p-5"
      style={sectionPanelStyle(meta.soft)}
    >
      <SectionHeader
        emoji={
          category === "seasonal"
            ? SEASON_EMOJI[seasonFor(new Date())]
            : meta.emoji
        }
        label={meta.label}
        blurb={meta.blurb}
        color={meta.color}
        pill={
          mine.length > 0 ? `${done.length}/${mine.length} done` : undefined
        }
        onPillClick={done.length > 0 ? openDone : undefined}
        collapsed={collapsed}
        onToggle={onToggleCollapsed}
      />

      {/* Top add button — the full add surface on the Add & browse
          page, and a single top button on the home page when
          topAddOnly. */}
      {(showAdd || topAddOnly) && (
        <div className="mt-3">
          <button
            type="button"
            onClick={openAdd}
            className="rounded-full px-4 py-2 text-sm font-semibold text-[var(--bg)]"
            style={{ background: meta.color }}
          >
            + Add to {meta.label}
          </button>
        </div>
      )}

      {!collapsed && (
        <>
          {category === "seasonal" ? (
            <SeasonalLists open={open} done={done} refresh={refresh} />
          ) : (
            <>
              {open.length === 0 && done.length === 0 ? (
                <EmptyNote
                  text={
                    showAdd
                      ? "Nothing here yet. Add your first idea below, or tap a suggestion."
                      : topAddOnly
                        ? "Nothing here yet. Tap the button above to add your first idea."
                        : "Nothing here yet. Tap “Add new things” to add your first idea."
                  }
                />
              ) : (
                <ul className="mt-3 space-y-2">
                  {open.map((i) => (
                    <ItemCard
                      key={i.id}
                      item={i}
                      refresh={refresh}
                      me={me}
                      placeRatings={placeRatings}
                      onNeedIdentity={onNeedIdentity}
                    />
                  ))}
                </ul>
              )}
              {done.length > 0 && (
                <DoneGroup
                  done={done}
                  label="Done together"
                  refresh={refresh}
                  me={me}
                  placeRatings={placeRatings}
                  onNeedIdentity={onNeedIdentity}
                />
              )}
            </>
          )}

          {showAdd && (
            <>
              {/* The form lives in the add pop-out; the bottom button
                  opens it. Suggestion chips stay inline below. */}
              <div className="mt-3">
                <button
                  type="button"
                  onClick={openAdd}
                  className="rounded-full px-4 py-2 text-sm font-semibold text-[var(--bg)]"
                  style={{ background: meta.color }}
                >
                  + Add to {meta.label}
                </button>
              </div>
              <Suggestions
                category={category}
                existing={mine}
                refresh={refresh}
              />
            </>
          )}
        </>
      )}

      {showAddDialog && (
        <DetailDialog
          label={`Add to ${meta.label}`}
          onClose={() => addNav.closeViaUi()}
        >
          <AddItemForm
            category={category}
            refresh={refresh}
            onSaved={() => addNav.closeViaUi()}
            onCancel={() => addNav.closeViaUi()}
          />
        </DetailDialog>
      )}

      {showDoneDialog && (
        <DetailDialog
          label={`Done: ${meta.label}`}
          onClose={() => doneNav.closeViaUi()}
        >
          <p className="text-sm text-[var(--dim)]">
            {done.length} checked off — tap one to see its details, or
            move it back to ideas.
          </p>
          <ul className="mt-3 space-y-2">
            {done.map((i) => (
              <ItemCard
                key={i.id}
                item={i}
                refresh={refresh}
                me={me}
                placeRatings={placeRatings}
                onNeedIdentity={onNeedIdentity}
              />
            ))}
          </ul>
          <div className="mt-4">
            <button
              type="button"
              onClick={() => doneNav.closeViaUi()}
              className="rounded-full px-5 py-2.5 text-sm font-semibold text-white"
              style={{ background: meta.color }}
            >
              Close
            </button>
          </div>
        </DetailDialog>
      )}
    </section>
  );
}

function SeasonalLists({
  open,
  done,
  refresh,
}: {
  open: Item[];
  done: Item[];
  refresh: () => void;
}) {
  const current = seasonFor(new Date());
  const start = SEASONS.indexOf(current);
  const ordered = [...SEASONS.slice(start), ...SEASONS.slice(0, start)];
  const anyOpen = open.length > 0;
  return (
    <div className="mt-3 space-y-4">
      {!anyOpen && done.length === 0 && (
        <EmptyNote text="Nothing here yet. Add a wish for this season below, or tap a suggestion." />
      )}
      {ordered.map((s) => {
        const group = open.filter((i) => i.season === s);
        if (group.length === 0) return null;
        return (
          <div key={s}>
            <h3 className="text-sm font-semibold tracking-wide text-[var(--dim)]">
              {SEASON_EMOJI[s]} {s}
              {s === current ? " · this season" : ""}
            </h3>
            <ul className="mt-2 space-y-2">
              {group.map((i) => (
                <ItemCard key={i.id} item={i} refresh={refresh} />
              ))}
            </ul>
          </div>
        );
      })}
      {done.length > 0 && (
        <DoneGroup done={done} label="Seasonal memories" refresh={refresh} />
      )}
    </div>
  );
}

export function DoneGroup({
  done,
  label,
  refresh,
  me,
  placeRatings,
  onNeedIdentity,
}: {
  done: Item[];
  label: string;
  refresh: () => void;
  me?: Person | null;
  placeRatings?: PlaceRating[];
  onNeedIdentity?: () => void;
}) {
  return (
    <details className="mt-3">
      <summary className="cursor-pointer py-1 text-sm font-medium text-[var(--sage)]">
        ✓ {label} ({done.length}) · tap to expand
      </summary>
      <ul className="mt-2 space-y-2">
        {done.map((i) => (
          <ItemCard
            key={i.id}
            item={i}
            refresh={refresh}
            me={me}
            placeRatings={placeRatings}
            onNeedIdentity={onNeedIdentity}
          />
        ))}
      </ul>
    </details>
  );
}

export function ItemCard({
  item,
  refresh,
  me,
  placeRatings,
  onNeedIdentity,
}: {
  item: Item;
  refresh: () => void;
  /** Who is signed in, so a recipe idea's "Cooked it" button can
   * record who cooked it. Only recipe cards use it. */
  me?: Person | null;
  /** Star ratings on places (migration 0021). Only place cards
   * use them. */
  placeRatings?: PlaceRating[];
  /** Open the first-run picker (when rating needs an identity). */
  onNeedIdentity?: () => void;
}) {
  const supabase = createClient();
  const meta = CATEGORY_META[item.category];
  const [confirming, setConfirming] = useState(false);
  const [showDetail, setShowDetail] = useState(false);
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const isDone = item.status === "done";

  // Ratings for this place (places only): the average, and the
  // signed-in person's own rating. Same shape as a dish card.
  const placeRatingsForItem =
    item.category === "places"
      ? (placeRatings ?? []).filter((r) => r.place_id === item.id)
      : [];
  const placeAverage =
    placeRatingsForItem.length > 0
      ? placeRatingsForItem.reduce((sum, r) => sum + r.stars, 0) /
        placeRatingsForItem.length
      : null;
  const myPlaceRating = me
    ? (placeRatingsForItem.find((r) => r.rated_by === me) ?? null)
    : null;
  const [ratingError, setRatingError] = useState("");

  // The signed-in person's note on this place, same shape as the
  // dish card: typing then tapping a star saves both at once, and
  // the Save button below updates just the note.
  const [placeNote, setPlaceNote] = useState(myPlaceRating?.note ?? "");
  useEffect(() => {
    setPlaceNote(myPlaceRating?.note ?? "");
  }, [myPlaceRating?.note]);

  async function onRatePlace(stars: number) {
    if (busy) return;
    if (!me) {
      if (onNeedIdentity) {
        onNeedIdentity();
        return;
      }
      setRatingError("Pick your name first, then tap a star to rate it.");
      return;
    }
    setBusy(true);
    setRatingError("");
    try {
      await ratePlace(supabase, {
        place_id: item.id,
        rated_by: me,
        stars,
        note: placeNote,
      });
      refresh();
    } catch {
      setRatingError("That rating didn't save. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  async function savePlaceNote() {
    if (busy || !me || !myPlaceRating) return;
    setBusy(true);
    setRatingError("");
    try {
      await ratePlace(supabase, {
        place_id: item.id,
        rated_by: me,
        stars: myPlaceRating.stars,
        note: placeNote,
      });
      refresh();
    } catch {
      setRatingError("That note didn't save. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  // "Cooked it" (recipe ideas only): log this dish in Cooked
  // together, with the date editable and defaulting to today.
  const [showCookedForm, setShowCookedForm] = useState(false);
  const [cookedDate, setCookedDate] = useState(todayStr());
  const [cookedSaved, setCookedSaved] = useState(false);
  const [cookedError, setCookedError] = useState("");

  async function logCooked(e: FormEvent) {
    e.preventDefault();
    if (!cookedDate || busy) return;
    setBusy(true);
    setCookedError("");
    try {
      await addCookedDish(supabase, {
        title: item.title,
        cooked_date: cookedDate,
        item_id: item.id,
        cooked_by: me ?? null,
      });
      setCookedSaved(true);
      setShowCookedForm(false);
      refresh();
    } catch {
      setCookedError("That didn't save. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  // Back navigation: the detail is a back step (see src/lib/back-nav.ts).
  // Closing the detail also leaves edit mode, so the next open shows
  // the details, not a stale edit form.
  const detailNav = useBackLayer("item-detail", showDetail, () => {
    setShowDetail(false);
    setEditing(false);
  });

  useEffect(() => {
    if (!showDetail) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") detailNav.closeViaUi();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [showDetail, detailNav]);

  async function toggleDone(checked: boolean) {
    setBusy(true);
    try {
      await setItemStatus(supabase, item.id, checked ? "done" : "idea");
      refresh();
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    setBusy(true);
    try {
      await deleteItem(supabase, item.id);
      // Same shared-delete shape as calendar events: closing from
      // inside the detail unwinds its history entry; deleting from
      // the list row just runs the close with nothing to unwind.
      detailNav.closeViaUi();
      refresh();
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <li
        className="card-lift flex items-start gap-3 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-3 shadow-sm"
        style={{ borderLeft: `5px solid ${meta.color}` }}
      >
        <input
          type="checkbox"
          checked={isDone}
          disabled={busy}
          aria-label={`Mark “${item.title}” as done`}
          onChange={(e) => void toggleDone(e.target.checked)}
          className="mt-1 h-5 w-5 shrink-0"
          style={{ accentColor: meta.color }}
        />
        <button
          type="button"
          onClick={() => {
            setShowDetail(true);
            detailNav.open();
          }}
          aria-label={`View details for ${item.title}`}
          aria-haspopup="dialog"
          className="min-w-0 flex-1 rounded-lg text-left"
        >
          <span
            className={`block font-medium ${isDone ? "text-[var(--dim)] line-through decoration-2" : ""}`}
          >
            {item.title}
          </span>
          {item.notes && (
            <span className="mt-0.5 line-clamp-2 block text-sm text-[var(--dim)]">
              {item.notes}
            </span>
          )}
          {isDone && item.done_at && (
            <span className="mt-0.5 block text-xs font-medium text-[var(--sage)]">
              ✓ Done {fmtFull(item.done_at.slice(0, 10))}
              {placeAverage !== null &&
                ` · ★ ${placeAverage.toFixed(1)}`}
            </span>
          )}
          <span
            className="mt-1 block text-xs font-semibold"
            style={{ color: meta.color }}
          >
            Tap for details →
          </span>
        </button>
        <button
          type="button"
          aria-label={`Edit “${item.title}”`}
          onClick={() => {
            setEditing(true);
            setShowDetail(true);
            detailNav.open();
          }}
          className="shrink-0 rounded-full px-2 py-1.5 text-[var(--dim)]"
        >
          ✎
        </button>
        {confirming ? (
          <span className="flex shrink-0 gap-1">
            <button
              type="button"
              aria-label={`Confirm delete “${item.title}”`}
              onClick={() => void remove()}
              className="rounded-full bg-[var(--rose)] px-3 py-1.5 text-sm font-semibold text-white"
            >
              Delete
            </button>
            <button
              type="button"
              aria-label="Cancel delete"
              onClick={() => setConfirming(false)}
              className="rounded-full border border-[var(--border)] px-3 py-1.5 text-sm"
            >
              Keep
            </button>
          </span>
        ) : (
          <button
            type="button"
            aria-label={`Delete “${item.title}”`}
            onClick={() => setConfirming(true)}
            className="shrink-0 rounded-full px-2 py-1.5 text-[var(--dim)]"
          >
            ✕
          </button>
        )}
      </li>

      {showDetail && (
        <DetailDialog
          label={editing ? `Edit ${item.title}` : `Details for ${item.title}`}
          onClose={() => detailNav.closeViaUi()}
        >
          {editing ? (
            <ItemEditForm
              item={item}
              refresh={refresh}
              onDone={() => setEditing(false)}
            />
          ) : (
          <>
          <div className="flex items-start gap-3">
            <span
              aria-hidden
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl text-[22px] shadow-sm"
              style={{ background: meta.color }}
            >
              {meta.emoji}
            </span>
            <div className="min-w-0 flex-1">
              <p
                className="text-xs font-semibold uppercase tracking-wide"
                style={{ color: meta.color }}
              >
                {meta.label}
                {item.season ? ` · ${item.season}` : ""}
                {isDone ? " · Done" : " · Still to do"}
              </p>
              <h3 className="font-display mt-1 text-2xl font-semibold leading-tight">
                {item.title}
              </h3>
            </div>
            <button
              type="button"
              aria-label="Close details"
              onClick={() => detailNav.closeViaUi()}
              className="shrink-0 rounded-full border border-[var(--border)] bg-[var(--bg)] px-3 py-1.5 text-sm font-medium"
            >
              ✕
            </button>
          </div>

          <div className="mt-4 space-y-3">
            <div className="rounded-xl bg-[var(--bg)] p-3">
              <p className="text-xs font-semibold uppercase tracking-wide text-[var(--dim)]">
                About this one
              </p>
              <p className="mt-0.5 whitespace-pre-wrap text-base leading-relaxed">
                {item.notes ? (
                  item.notes
                ) : (
                  <span className="text-[var(--dim)]">
                    No extra details were added for this one yet.
                  </span>
                )}
              </p>
              <p className="mt-1 text-sm text-[var(--dim)]">{meta.blurb}</p>
            </div>
            <div className="rounded-xl bg-[var(--bg)] p-3">
              <p className="text-xs font-semibold uppercase tracking-wide text-[var(--dim)]">
                Status
              </p>
              <p className="mt-0.5 text-base">
                {isDone
                  ? `✓ Checked off${item.done_at ? ` on ${fmtFull(item.done_at.slice(0, 10))}` : ""} — kept as a memory.`
                  : "Still an idea, waiting for its moment."}
              </p>
              {item.season && (
                <p className="mt-0.5 text-sm text-[var(--dim)]">
                  Season: {item.season} {SEASON_EMOJI[item.season]}
                </p>
              )}
            </div>
            {item.category === "places" && (
              <div className="rounded-xl bg-[var(--bg)] p-3">
                <p className="text-xs font-semibold uppercase tracking-wide text-[var(--dim)]">
                  Rating
                </p>
                {isDone ? (
                  <>
                    {placeRatingsForItem.length > 0 && (
                      <>
                        <p className="mt-0.5 text-base">
                          ★ {placeAverage!.toFixed(1)} ·{" "}
                          {placeRatingsForItem.length}{" "}
                          {placeRatingsForItem.length === 1 ? "rating" : "ratings"}
                        </p>
                        <ul className="mt-2 space-y-1">
                          {placeRatingsForItem.map((r) => (
                            <li
                              key={r.id}
                              className="flex flex-wrap items-center gap-2 text-sm"
                            >
                              <span className="font-medium">{r.rated_by}</span>
                              <span className="text-[var(--gold)]">
                                <Stars value={r.stars} />
                              </span>
                              {r.note && (
                                <span className="text-[var(--dim)]">
                                  — {r.note}
                                </span>
                              )}
                            </li>
                          ))}
                        </ul>
                      </>
                    )}
                    <div className="mt-3 border-t border-[var(--border)] pt-3">
                      <p className="text-sm font-medium">
                        {myPlaceRating
                          ? `Your rating: ${myPlaceRating.stars} of 5 — tap to change it`
                          : "How was it? Tap a star to rate it"}
                      </p>
                      <StarPicker
                        value={myPlaceRating?.stars ?? null}
                        onRate={(n) => void onRatePlace(n)}
                        disabled={busy}
                        dishTitle={item.title}
                      >
                        {myPlaceRating && (
                          <span className="ml-2 text-sm text-[var(--dim)]">
                            You gave it {myPlaceRating.stars}/5
                          </span>
                        )}
                      </StarPicker>
                      <div className="mt-2 flex gap-2">
                        <input
                          aria-label={`Note on ${item.title} (optional)`}
                          value={placeNote}
                          onChange={(e) => setPlaceNote(e.target.value)}
                          maxLength={280}
                          placeholder="Add a note, e.g. great patio, too loud"
                          disabled={busy}
                          className="min-w-0 flex-1 rounded-lg border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-sm"
                        />
                        <button
                          type="button"
                          onClick={() => void savePlaceNote()}
                          disabled={
                            busy ||
                            !myPlaceRating ||
                            placeNote.trim() === (myPlaceRating?.note ?? "")
                          }
                          title={
                            myPlaceRating
                              ? "Save your note"
                              : "Tap a star first, then add a note"
                          }
                          className="shrink-0 rounded-full border border-[var(--border)] bg-[var(--surface)] px-3 py-1.5 text-sm font-medium disabled:opacity-40"
                        >
                          Save note
                        </button>
                      </div>
                      {ratingError && (
                        <p className="mt-1.5 text-sm text-[var(--rose)]">
                          {ratingError}
                        </p>
                      )}
                    </div>
                  </>
                ) : (
                  <p className="mt-0.5 text-base">
                    Mark it done once you&apos;ve been, then you can both
                    rate it here.
                  </p>
                )}
              </div>
            )}
            {item.category === "recipe" && (
              <div className="rounded-xl bg-[var(--bg)] p-3">
                <p className="text-xs font-semibold uppercase tracking-wide text-[var(--dim)]">
                  Cooked together
                </p>
                {cookedSaved ? (
                  <p className="mt-0.5 text-base">
                    ✓ Logged in Cooked together — rate it there.
                  </p>
                ) : showCookedForm ? (
                  <form
                    onSubmit={logCooked}
                    className="mt-2 flex flex-wrap items-center gap-2"
                  >
                    <input
                      type="date"
                      aria-label="Date cooked"
                      value={cookedDate}
                      onChange={(e) => setCookedDate(e.target.value)}
                      className="rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-base"
                    />
                    <button
                      type="submit"
                      disabled={!cookedDate || busy}
                      className="rounded-full bg-[var(--gold)] px-4 py-2 text-sm font-semibold text-white disabled:opacity-40"
                    >
                      {busy ? "Saving…" : "Log it ✓"}
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowCookedForm(false)}
                      className="rounded-full border border-[var(--border)] bg-[var(--surface)] px-3 py-1.5 text-sm font-medium"
                    >
                      Never mind
                    </button>
                  </form>
                ) : (
                  <>
                    <p className="mt-0.5 text-base">
                      Made this one? Log it so you can both rate it.
                    </p>
                    <button
                      type="button"
                      onClick={() => {
                        setCookedDate(todayStr());
                        setCookedError("");
                        setShowCookedForm(true);
                      }}
                      className="mt-2 rounded-full bg-[var(--gold)] px-4 py-2 text-sm font-semibold text-white"
                    >
                      🍳 Cooked it
                    </button>
                  </>
                )}
                {cookedError && (
                  <p className="mt-1.5 text-sm text-[var(--rose)]">
                    {cookedError}
                  </p>
                )}
              </div>
            )}
          </div>

          <div className="mt-4 flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => detailNav.closeViaUi()}
              className="rounded-full px-5 py-2.5 text-sm font-semibold text-white"
              style={{ background: meta.color }}
            >
              Close
            </button>
            <button
              type="button"
              onClick={() => void toggleDone(!isDone)}
              className="rounded-full border border-[var(--border)] px-4 py-2.5 text-sm font-medium"
            >
              {isDone ? "Move back to ideas" : "Mark as done ✓"}
            </button>
            {confirming ? (
              <>
                <button
                  type="button"
                  aria-label={`Confirm delete “${item.title}”`}
                  onClick={() => void remove()}
                  disabled={busy}
                  className="rounded-full bg-[var(--rose)] px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-40"
                >
                  {busy ? "Deleting…" : "Confirm delete"}
                </button>
                <button
                  type="button"
                  onClick={() => setConfirming(false)}
                  className="rounded-full border border-[var(--border)] px-4 py-2.5 text-sm font-medium"
                >
                  Keep it
                </button>
              </>
            ) : (
              <button
                type="button"
                aria-label={`Delete “${item.title}”`}
                onClick={() => setConfirming(true)}
                className="rounded-full border border-[var(--border)] px-4 py-2.5 text-sm font-medium text-[var(--rose)]"
              >
                Delete
              </button>
            )}
          </div>
          </>
          )}
        </DetailDialog>
      )}
    </>
  );
}

/** Edit a bucket-list item: title, notes, and — for seasonal items —
 * which season it belongs to, so a fall idea can move to winter.
 * Saving keeps the item's status and done_at untouched, and stays
 * silent (no push notification for item edits). */
function ItemEditForm({
  item,
  refresh,
  onDone,
}: {
  item: Item;
  refresh: () => void;
  onDone: () => void;
}) {
  const supabase = createClient();
  const meta = CATEGORY_META[item.category];
  const [title, setTitle] = useState(item.title);
  const [notes, setNotes] = useState(item.notes ?? "");
  const [season, setSeason] = useState<Season>(
    item.season ?? seasonFor(new Date()),
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function onSave(e: FormEvent) {
    e.preventDefault();
    if (!title.trim() || busy) return;
    setBusy(true);
    setError("");
    try {
      await updateItem(supabase, item.id, {
        title: title.trim(),
        notes: notes.trim(),
        ...(item.category === "seasonal" ? { season } : {}),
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
    <form onSubmit={onSave}>
      <p className="text-sm font-semibold">Edit this one</p>
      <input
        aria-label="Title"
        value={title}
        onChange={(e) => setTitle(e.target.value)}
        autoFocus
        className="mt-2 w-full rounded-lg border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-base"
      />
      <input
        aria-label="Notes (optional)"
        value={notes}
        onChange={(e) => setNotes(e.target.value)}
        placeholder="Notes (optional)"
        className="mt-2 w-full rounded-lg border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-sm"
      />
      {item.category === "seasonal" && (
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <label htmlFor="item-season" className="text-sm text-[var(--dim)]">
            Season
          </label>
          <select
            id="item-season"
            aria-label="Season for this idea"
            value={season}
            onChange={(e) => setSeason(e.target.value as Season)}
            className="rounded-lg border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-base"
          >
            {SEASONS.map((s) => (
              <option key={s} value={s}>
                {SEASON_EMOJI[s]} {s}
              </option>
            ))}
          </select>
          <span className="text-xs text-[var(--dim)]">
            Move it to another season when plans change.
          </span>
        </div>
      )}
      <div className="mt-3 flex flex-wrap gap-2">
        <button
          type="submit"
          disabled={!title.trim() || busy}
          className="rounded-full px-4 py-2 text-sm font-semibold text-white disabled:opacity-40"
          style={{ background: meta.color }}
        >
          {busy ? "Saving…" : "Save changes"}
        </button>
        <button
          type="button"
          onClick={onDone}
          className="rounded-full border border-[var(--border)] bg-[var(--surface)] px-4 py-2 text-sm font-medium"
        >
          Cancel
        </button>
      </div>
      {error && <p className="mt-2 text-sm text-[var(--rose)]">{error}</p>}
    </form>
  );
}

/** The add-an-idea form (title, notes, season for seasonal), shown
 * in the add pop-out — same fields and validation as the old inline
 * form. When onSaved is given, the form calls it after saving (the
 * pop-out closes); otherwise it just refreshes in place. */
export function AddItemForm({
  category,
  refresh,
  onSaved,
  onCancel,
}: {
  category: Category;
  refresh: () => void;
  onSaved?: () => void;
  onCancel?: () => void;
}) {
  const supabase = createClient();
  const meta = CATEGORY_META[category];
  const [title, setTitle] = useState("");
  const [notes, setNotes] = useState("");
  const [season, setSeason] = useState<Season>(seasonFor(new Date()));
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (!title.trim() || pending) return;
    setPending(true);
    setError("");
    try {
      await addItem(supabase, {
        category,
        title: title.trim(),
        notes: notes.trim(),
        season: category === "seasonal" ? season : null,
      });
      setTitle("");
      setNotes("");
      refresh();
      onSaved?.();
    } catch {
      setError("That didn't save. Please try again.");
    } finally {
      setPending(false);
    }
  }

  return (
    <form
      onSubmit={onSubmit}
      className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-3"
    >
      <div className="flex flex-col gap-2 sm:flex-row">
        <input
          aria-label={`New ${meta.label} idea`}
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder={
            category === "places"
              ? "Add a place — restaurant, café, park, shop…"
              : `Add to ${meta.label.toLowerCase()}…`
          }
          className="min-w-0 flex-1 rounded-lg border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-base"
        />
        {category === "seasonal" && (
          <select
            aria-label="Season for this idea"
            value={season}
            onChange={(e) => setSeason(e.target.value as Season)}
            className="rounded-lg border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-base"
          >
            {SEASONS.map((s) => (
              <option key={s} value={s}>
                {SEASON_EMOJI[s]} {s}
              </option>
            ))}
          </select>
        )}
        <button
          type="submit"
          disabled={!title.trim() || pending}
          className="rounded-full px-4 py-2 text-sm font-semibold text-[var(--bg)] disabled:opacity-40"
          style={{ background: meta.color }}
        >
          {pending ? "Adding…" : "Add"}
        </button>
        {onCancel && (
          <button
            type="button"
            onClick={onCancel}
            className="rounded-full border border-[var(--border)] bg-[var(--surface)] px-4 py-2 text-sm font-medium"
          >
            Never mind
          </button>
        )}
      </div>
      <input
        aria-label={`Notes for new ${meta.label} idea (optional)`}
        value={notes}
        onChange={(e) => setNotes(e.target.value)}
        placeholder={
          category === "places"
            ? "Notes (optional) — neighborhood, cuisine, or why you want to try it"
            : "Notes (optional) — a place, a link, a detail to remember"
        }
        className="mt-2 w-full rounded-lg border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-sm"
      />
      {error && <p className="mt-2 text-sm text-[var(--rose)]">{error}</p>}
    </form>
  );
}

function Suggestions({
  category,
  existing,
  refresh,
}: {
  category: Category;
  existing: Item[];
  refresh: () => void;
}) {
  const supabase = createClient();
  const meta = CATEGORY_META[category];
  const [pendingTitle, setPendingTitle] = useState<string | null>(null);
  const existingTitles = new Set(existing.map((i) => i.title.toLowerCase()));
  const suggestionList =
    category === "seasonal"
      ? SEASONAL_SUGGESTIONS[seasonFor(new Date())]
      : SUGGESTIONS[category];
  const remaining = suggestionList.filter(
    (s) => !existingTitles.has(s.toLowerCase()),
  );
  if (remaining.length === 0) return null;

  async function addSuggestion(title: string) {
    setPendingTitle(title);
    try {
      await addItem(supabase, {
        category,
        title,
        notes: "",
        season: category === "seasonal" ? seasonFor(new Date()) : null,
      });
      refresh();
    } finally {
      setPendingTitle(null);
    }
  }

  return (
    <div className="mt-3">
      <p className="text-xs font-semibold uppercase tracking-wide text-[var(--dim)]">
        {category === "seasonal"
          ? `Need a spark? ${seasonFor(new Date())} ideas — tap to add`
          : "Need a spark? Tap to add"}
      </p>
      <div className="mt-1.5 flex flex-wrap gap-1.5">
        {remaining.map((s) => (
          <button
            key={s}
            type="button"
            aria-label={`Add suggestion: ${s}`}
            disabled={pendingTitle === s}
            onClick={() => void addSuggestion(s)}
            className="rounded-full border px-3 py-1.5 text-sm font-medium disabled:opacity-40"
            style={{
              background: "var(--surface)",
              borderColor: meta.color,
              color: meta.color,
            }}
          >
            + {s}
          </button>
        ))}
      </div>
    </div>
  );
}
