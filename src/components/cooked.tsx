"use client";

import { useEffect, useState, type CSSProperties, type FormEvent, type ReactNode } from "react";
import { createClient } from "@/lib/supabase/client";
import {
  addCookedDish,
  deleteCookedDish,
  rateDish,
} from "@/lib/data";
import { fmtFull, todayStr } from "@/lib/seasons";
import type { CookedDish, DishRating, Person } from "@/lib/types";
import { IdentityMiniPicker } from "./identity";
import { DetailDialog, EmptyNote, SectionHeader, sectionPanelStyle } from "./shared";
import { useBackLayer } from "@/lib/back-nav";

/** Renders stars as filled/empty glyphs, e.g. ★★★☆☆ for 3 of 5.
 * Shared with the Places to Try detail pop-out, which shows each
 * person's stars the same way the dish card does. */
export function Stars({ value, size }: { value: number; size?: string }) {
  const filled = Math.max(0, Math.min(5, Math.round(value)));
  return (
    <span
      aria-label={`${value} out of 5 stars`}
      className={size ?? "text-base leading-none"}
    >
      {"★".repeat(filled)}
      {"☆".repeat(5 - filled)}
    </span>
  );
}

/** The 1–5 tap-to-rate star row, shared by the Cooked together list
 * and the rate-right-after-logging pop-out in the dinner section.
 * Purely presentational: the caller owns saving the rating. Any
 * extra content (e.g. "You gave it 4/5") goes in as children and
 * sits next to the stars, like in the dish card below. */
export function StarPicker({
  value,
  onRate,
  disabled,
  dishTitle,
  children,
}: {
  /** The signed-in person's current rating, or null when unrated. */
  value: number | null;
  onRate: (stars: number) => void;
  disabled?: boolean;
  dishTitle: string;
  children?: ReactNode;
}) {
  // The star just tapped pops with a sparkle. The burst key remounts
  // the tapped star's glyph, so tapping the same star twice replays it.
  const [burst, setBurst] = useState<{ n: number; key: number } | null>(
    null,
  );

  function handleRate(n: number) {
    setBurst({ n, key: Date.now() });
    onRate(n);
  }

  return (
    <div
      className="mt-1.5 flex items-center gap-1"
      role="radiogroup"
      aria-label={`Rate ${dishTitle}`}
    >
      {[1, 2, 3, 4, 5].map((n) => (
        <button
          key={n}
          type="button"
          role="radio"
          aria-checked={value === n}
          aria-label={`${n} star${n === 1 ? "" : "s"}`}
          onClick={() => handleRate(n)}
          disabled={disabled}
          className={`relative text-2xl leading-none disabled:opacity-40 ${
            value && n <= value
              ? "text-[var(--gold)]"
              : "text-[var(--border)]"
          }`}
        >
          <span
            key={burst?.n === n ? burst.key : "idle"}
            className={burst?.n === n ? "star-burst" : undefined}
          >
            ★
          </span>
          {burst?.n === n && (
            <>
              <span
                aria-hidden
                className="sparkle"
                style={
                  {
                    top: -4,
                    right: -4,
                    "--dx": "13px",
                    "--dy": "-16px",
                  } as CSSProperties
                }
              >
                ✦
              </span>
              <span
                aria-hidden
                className="sparkle"
                style={
                  {
                    bottom: -2,
                    left: -5,
                    "--dx": "-15px",
                    "--dy": "13px",
                    animationDelay: "0.08s",
                  } as CSSProperties
                }
              >
                ✦
              </span>
              <span
                aria-hidden
                className="sparkle"
                style={
                  {
                    top: -5,
                    left: -4,
                    "--dx": "-12px",
                    "--dy": "-14px",
                    animationDelay: "0.04s",
                  } as CSSProperties
                }
              >
                ✦
              </span>
            </>
          )}
        </button>
      ))}
      {children}
    </div>
  );
}

export function CookedSection({
  dishes,
  ratings,
  refresh,
  me,
  onPickIdentity,
  onNeedIdentity,
  identitySaving,
  identityError,
  // On the home page the section can be tucked away with the little
  // arrow in its header. When these aren't given, the section is
  // always open and has no arrow.
  collapsed,
  onToggleCollapsed,
}: {
  dishes: CookedDish[];
  ratings: DishRating[];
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
  // The add pop-out (see CookedLogForm below), a back step like the
  // scrapbook's add pop-out.
  const [showAdd, setShowAdd] = useState(false);
  const addNav = useBackLayer("add-cooked", showAdd, () => setShowAdd(false));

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

  return (
    <section
      aria-label="Cooked together"
      className="mt-6 rounded-[1.4rem] border border-[var(--border)] p-4 shadow-sm sm:p-5"
      style={sectionPanelStyle("var(--gold-soft)")}
    >
      <SectionHeader
        emoji="🍳"
        label="Cooked together"
        blurb="The dishes you've made together, and how each of you rated them."
        color="var(--gold)"
        pill={dishes.length > 0 ? `${dishes.length} cooked` : undefined}
        collapsed={collapsed}
        onToggle={onToggleCollapsed}
      />

      {/* Top add button, outside the collapsed block so adding works
          even when the section is tucked away. */}
      {me !== null && (
        <div className="mt-3">
          <button
            type="button"
            onClick={openAdd}
            className="rounded-full bg-[var(--gold)] px-4 py-2 text-sm font-semibold text-[var(--bg)]"
          >
            + Log a dish
          </button>
        </div>
      )}

      {!collapsed && (
        <>
          {dishes.length > 0 ? (
            <ul className="mt-3 space-y-3">
              {dishes.map((dish) => (
                <DishCard
                  key={dish.id}
                  dish={dish}
                  ratings={ratings.filter((r) => r.dish_id === dish.id)}
                  refresh={refresh}
                  me={me}
                  onNeedIdentity={onNeedIdentity}
                />
              ))}
            </ul>
          ) : (
            <EmptyNote text="Nothing cooked yet. Make something together, then log it here — or tap “Cooked it” on a recipe idea." />
          )}

          {/* Log a dish straight from here — logged as whoever is
              signed in. Dishes from a recipe idea come in through
              that idea's “Cooked it” button instead. The form lives
              in the add pop-out; the bottom button opens it. */}
          {me === null ? (
            <div className="mt-3 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-3">
              <p className="text-sm font-semibold">Log a dish you cooked</p>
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
                + Log a dish
              </button>
            </div>
          )}
        </>
      )}

      {showAdd && (
        <DetailDialog
          label="Log a dish you cooked"
          onClose={() => addNav.closeViaUi()}
        >
          <CookedLogForm
            me={me}
            onSaved={() => {
              refresh();
              addNav.closeViaUi();
            }}
            onCancel={() => addNav.closeViaUi()}
          />
        </DetailDialog>
      )}
    </section>
  );
}

/** The log-a-dish form (dish, date), shown in the add pop-out —
 * same fields and validation as the old inline form. */
function CookedLogForm({
  me,
  onSaved,
  onCancel,
}: {
  me: Person | null;
  onSaved: () => void;
  onCancel: () => void;
}) {
  const supabase = createClient();
  const [title, setTitle] = useState("");
  const [date, setDate] = useState(todayStr());
  const [pendingSubmit, setPendingSubmit] = useState(false);
  const [error, setError] = useState("");

  async function onAdd(e: FormEvent) {
    e.preventDefault();
    if (!title.trim() || !date || pendingSubmit || !me) return;
    setPendingSubmit(true);
    setError("");
    try {
      await addCookedDish(supabase, {
        title: title.trim(),
        cooked_date: date,
        cooked_by: me,
      });
      setTitle("");
      setDate(todayStr());
      onSaved();
    } catch {
      setError("That didn't save. Please try again.");
    } finally {
      setPendingSubmit(false);
    }
  }

  return (
    <form
      onSubmit={onAdd}
      className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-3"
    >
      <p className="text-sm font-semibold">Log a dish you cooked</p>
      <div className="mt-2 flex flex-col gap-2 sm:flex-row">
        <input
          aria-label="Dish you cooked"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="What did you make? Sheet-pan chicken, chili…"
          className="min-w-0 flex-1 rounded-lg border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-base"
        />
        <input
          type="date"
          aria-label="Date cooked"
          value={date}
          onChange={(e) => setDate(e.target.value)}
          className="rounded-lg border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-base"
        />
        <button
          type="submit"
          disabled={!title.trim() || !date || pendingSubmit}
          className="rounded-full bg-[var(--gold)] px-4 py-2 text-sm font-semibold text-white disabled:opacity-40"
        >
          {pendingSubmit ? "Saving…" : "Log it →"}
        </button>
        <button
          type="button"
          onClick={onCancel}
          className="rounded-full border border-[var(--border)] bg-[var(--surface)] px-4 py-2 text-sm font-medium"
        >
          Never mind
        </button>
      </div>
      {error && (
        <p className="mt-2 text-sm text-[var(--rose)]">{error}</p>
      )}
    </form>
  );
}

function DishCard({
  dish,
  ratings,
  refresh,
  me,
  onNeedIdentity,
}: {
  dish: CookedDish;
  ratings: DishRating[];
  refresh: () => void;
  /** Who is signed in (null until they have picked a name). */
  me: Person | null;
  /** Open the first-run picker (when an action needs an identity). */
  onNeedIdentity: () => void;
}) {
  const supabase = createClient();
  const myRating = me
    ? (ratings.find((r) => r.rated_by === me) ?? null)
    : null;
  const average =
    ratings.length > 0
      ? ratings.reduce((sum, r) => sum + r.stars, 0) / ratings.length
      : null;

  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  // The signed-in person's note on this dish, kept in step with
  // the saved rating: typing then tapping a star saves both at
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

  async function remove() {
    setBusy(true);
    try {
      await deleteCookedDish(supabase, dish.id);
      refresh();
    } finally {
      setBusy(false);
    }
  }

  return (
    <li
      className="card-lift rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-3.5 shadow-sm"
      style={{ borderLeft: "5px solid var(--gold)" }}
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="font-display text-xl font-semibold leading-tight">
            {dish.title}
          </p>
          <p className="mt-0.5 text-sm text-[var(--dim)]">
            Cooked {fmtFull(dish.cooked_date)}
            {dish.cooked_by ? ` · by ${dish.cooked_by}` : ""}
          </p>
        </div>
        <span className="shrink-0 rounded-full bg-[var(--gold-soft)] px-2.5 py-1 text-sm font-semibold text-[var(--gold)]">
          {average === null ? (
            "No ratings yet"
          ) : (
            <>
              ★ {average.toFixed(1)} · {ratings.length}{" "}
              {ratings.length === 1 ? "rating" : "ratings"}
            </>
          )}
        </span>
      </div>

      {ratings.length > 0 && (
        <ul className="mt-2 space-y-1">
          {ratings.map((r) => (
            <li key={r.id} className="flex flex-wrap items-center gap-2 text-sm">
              <span className="font-medium">{r.rated_by}</span>
              <span className="text-[var(--gold)]">
                <Stars value={r.stars} />
              </span>
              {r.note && (
                <span className="text-[var(--dim)]">— {r.note}</span>
              )}
            </li>
          ))}
        </ul>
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

      <div className="mt-2 flex justify-end">
        {confirmingDelete ? (
          <span className="flex gap-1">
            <button
              type="button"
              aria-label={`Confirm delete cooked dish ${dish.title}`}
              onClick={() => void remove()}
              className="rounded-full bg-[var(--rose)] px-3 py-1.5 text-sm font-semibold text-white"
            >
              Delete
            </button>
            <button
              type="button"
              aria-label="Cancel delete cooked dish"
              onClick={() => setConfirmingDelete(false)}
              className="rounded-full border border-[var(--border)] px-3 py-1.5 text-sm"
            >
              Keep
            </button>
          </span>
        ) : (
          <button
            type="button"
            aria-label={`Delete cooked dish ${dish.title}`}
            onClick={() => setConfirmingDelete(true)}
            className="rounded-full px-2 py-1 text-xs text-[var(--dim)]"
          >
            Remove ✕
          </button>
        )}
      </div>
    </li>
  );
}
