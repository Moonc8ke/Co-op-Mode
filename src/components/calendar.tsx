"use client";

import { useEffect, useState, type FormEvent } from "react";
import { createClient } from "@/lib/supabase/client";
import {
  addEvent,
  addEventPlan,
  deleteEvent,
  deleteEventPlan,
  setEventDone,
  setEventPlanDone,
  updateEventPlan,
  updateEvent,
} from "@/lib/data";
import { countdownLabel, fmtDay, fmtFull, relDay, todayStr } from "@/lib/seasons";
import type { CalEvent, EventPlan, Memory, Person } from "@/lib/types";
import { DetailDialog, EmptyNote, SectionHeader, sectionPanelStyle } from "./shared";
import { useBackLayer } from "@/lib/back-nav";

export function CalendarSection({
  events,
  plans,
  me,
  memories,
  onOpenPhoto,
  refresh,
}: {
  events: CalEvent[];
  /** Trip plans for every event (migration 0023). Null means the
   * table is not there yet; the event detail says so plainly. */
  plans: EventPlan[] | null;
  me: Person | null;
  memories: Memory[];
  onOpenPhoto: (memory: Memory) => void;
  refresh: () => void;
}) {
  const today = todayStr();
  // Done plans leave "coming up" whatever their date is, and show in
  // their own collapsible list below. is_done is treated as false when
  // the field is missing (rows read before migration 0008 ran).
  const upcoming = events.filter(
    (e) => e.event_date >= today && e.is_done !== true,
  );
  const done = events.filter((e) => e.is_done === true);
  const past = events.filter(
    (e) => e.event_date < today && e.is_done !== true,
  );

  // The add pop-out (see AddEventForm below), a back step like the
  // scrapbook's add pop-out.
  const [showAdd, setShowAdd] = useState(false);
  const addNav = useBackLayer("add-event", showAdd, () => setShowAdd(false));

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
      aria-label="Shared calendar"
      className="mt-8 rounded-[1.4rem] border border-[var(--border)] p-4 shadow-sm sm:p-5"
      style={sectionPanelStyle("var(--teal-soft)")}
    >
      <SectionHeader
        emoji="🗓️"
        label="Shared Calendar"
        blurb="Plans you're looking forward to, in one place you both check."
        color="var(--teal)"
        pill={upcoming.length > 0 ? `${upcoming.length} coming up` : undefined}
      />

      <div className="mt-3">
        <button
          type="button"
          onClick={openAdd}
          className="rounded-full bg-[var(--teal)] px-4 py-2 text-sm font-semibold text-[var(--bg)]"
        >
          + Add a plan
        </button>
      </div>

      {upcoming.length === 0 ? (
        <EmptyNote text="No plans coming up. Add your next date, trip, or just a cozy night in." />
      ) : (
        <ul className="mt-3 space-y-2">
          {upcoming.map((e) => (
            <EventCard key={e.id} event={e} plans={plans} me={me} memories={memories} onOpenPhoto={onOpenPhoto} refresh={refresh} />
          ))}
        </ul>
      )}

      {/* The form lives in the add pop-out; the bottom button opens it. */}
      <div className="mt-3">
        <button
          type="button"
          onClick={openAdd}
          className="rounded-full bg-[var(--teal)] px-4 py-2 text-sm font-semibold text-[var(--bg)]"
        >
          + Add a plan
        </button>
      </div>

      {done.length > 0 && (
        <details className="mt-3">
          <summary className="cursor-pointer py-1 text-sm font-medium text-[var(--dim)]">
            ✓ Done plans ({done.length})
          </summary>
          <ul className="mt-2 space-y-2">
            {[...done].reverse().map((e) => (
              <EventCard key={e.id} event={e} plans={plans} me={me} memories={memories} onOpenPhoto={onOpenPhoto} refresh={refresh} />
            ))}
          </ul>
        </details>
      )}

      {past.length > 0 && (
        <details className="mt-3">
          <summary className="cursor-pointer py-1 text-sm font-medium text-[var(--dim)]">
            Past plans ({past.length})
          </summary>
          <ul className="mt-2 space-y-2">
            {[...past].reverse().map((e) => (
              <EventCard key={e.id} event={e} past plans={plans} me={me} memories={memories} onOpenPhoto={onOpenPhoto} refresh={refresh} />
            ))}
          </ul>
        </details>
      )}

      {showAdd && (
        <DetailDialog
          label="Add a plan"
          onClose={() => addNav.closeViaUi()}
        >
          <AddEventForm
            refresh={refresh}
            onSaved={() => addNav.closeViaUi()}
            onCancel={() => addNav.closeViaUi()}
          />
        </DetailDialog>
      )}
    </section>
  );
}

export function EventCard({
  event,
  past,
  plans,
  me,
  memories,
  onOpenPhoto,
  refresh,
}: {
  event: CalEvent;
  past?: boolean;
  /** Trip plans for every event (migration 0023), filtered to this
   * event in the detail. Null = table not there yet. Optional so
   * older call sites keep working; they just show no plans. */
  plans?: EventPlan[] | null;
  me?: Person | null;
  /** Scrapbook photos, for the linked-photos strip in the detail. */
  memories?: Memory[];
  onOpenPhoto?: (memory: Memory) => void;
  refresh: () => void;
}) {
  const supabase = createClient();
  const [confirming, setConfirming] = useState(false);
  const [showDetail, setShowDetail] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  // is_done is missing on rows read before migration 0008 ran; treat
  // those as not done.
  const isDone = event.is_done === true;
  const rel = relDay(event.event_date);
  // Opt-in countdown (migration 0013): only when the event asked for
  // one, and never for past or done events. show_countdown is missing
  // on rows read before migration 0013 ran; treat those as off.
  const countdown =
    !isDone && event.show_countdown === true
      ? countdownLabel(event.event_date)
      : null;

  // Edit form state, filled from the event when editing starts.
  const [editing, setEditing] = useState(false);
  const [editTitle, setEditTitle] = useState("");
  const [editDate, setEditDate] = useState("");
  const [editTime, setEditTime] = useState("");
  const [editLocation, setEditLocation] = useState("");
  const [editNotes, setEditNotes] = useState("");
  const [editCountdown, setEditCountdown] = useState(false);

  // Back navigation: the detail is a back step, and the edit form
  // inside it is another one — back from editing returns to the
  // details, back from the details closes them. See src/lib/back-nav.ts.
  const detailNav = useBackLayer("event-detail", showDetail, () =>
    setShowDetail(false),
  );
  const editNav = useBackLayer("event-edit", editing, () =>
    setEditing(false),
  );

  function startEdit() {
    setEditTitle(event.title);
    setEditDate(event.event_date);
    setEditTime(event.event_time);
    setEditLocation(event.location);
    setEditNotes(event.notes);
    setEditCountdown(event.show_countdown === true);
    setError("");
    setEditing(true);
    editNav.open();
  }

  async function saveEdit(e: FormEvent) {
    e.preventDefault();
    if (!editTitle.trim() || !editDate || busy) return;
    setBusy(true);
    setError("");
    try {
      await updateEvent(supabase, event.id, {
        title: editTitle.trim(),
        event_date: editDate,
        event_time: editTime.trim(),
        location: editLocation.trim(),
        notes: editNotes.trim(),
        show_countdown: editCountdown,
      });
      // Saving finishes the edit, so unwind the history entry the edit
      // form pushed when it opened (closeViaUi also closes the form).
      editNav.closeViaUi();
      refresh();
    } catch {
      setError("That didn't save. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  async function toggleDone(next: boolean) {
    setBusy(true);
    setError("");
    try {
      await setEventDone(supabase, event.id, next);
      refresh();
    } catch (err) {
      // A missing is_done column means migration 0008 hasn't run yet.
      // Say so plainly instead of showing the database error.
      const code = (err as { code?: string } | null)?.code;
      const msg = err instanceof Error ? err.message : "";
      if (code === "PGRST204" || /is_done/i.test(msg)) {
        setError(
          "Marking plans done needs a quick database update first — please run migration 0008 in the Supabase SQL Editor, then try again.",
        );
      } else {
        setError("That didn't save. Please try again.");
      }
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    if (!showDetail) return;
    const onKey = (e: KeyboardEvent) => {
      // Escape closes the topmost layer: the edit form first, then the
      // details themselves.
      if (e.key === "Escape") {
        if (editing) editNav.closeViaUi();
        else detailNav.closeViaUi();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [showDetail, editing, detailNav, editNav]);

  async function remove() {
    setBusy(true);
    setError("");
    try {
      await deleteEvent(supabase, event.id);
      // Deleting from inside the detail closes it (and unwinds its
      // history entry); deleting from the list row just runs the close
      // with no history to unwind — closeViaUi is safe either way.
      detailNav.closeViaUi();
      refresh();
    } catch {
      setError("That didn't delete. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <li
        className={`card-lift flex items-start gap-2 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-3 shadow-sm ${past ? "opacity-70" : ""}`}
      >
        <button
          type="button"
          onClick={() => {
            setShowDetail(true);
            detailNav.open();
          }}
          aria-label={`View details for ${event.title}`}
          aria-haspopup="dialog"
          className="flex min-w-0 flex-1 items-start gap-3 rounded-lg text-left"
        >
          <span className="w-14 shrink-0 rounded-lg bg-[var(--teal-soft)] px-1 py-1.5 text-center">
            <span className="block text-[11px] font-bold uppercase tracking-wide text-[var(--teal)]">
              {new Date(`${event.event_date}T00:00:00`).toLocaleDateString(
                "en-US",
                { month: "short" },
              )}
            </span>
            <span className="font-display block text-xl font-bold leading-none text-[var(--teal)]">
              {Number(event.event_date.slice(8, 10))}
            </span>
          </span>
            <span className="min-w-0 flex-1">
            <span
              className={`block font-medium ${isDone ? "text-[var(--dim)] line-through decoration-2" : ""}`}
            >
              {event.title}
            </span>
            <span className="mt-0.5 block text-sm text-[var(--dim)]">
              {fmtDay(event.event_date)}
              {rel ? ` · ${rel}` : ""}
              {event.event_time ? ` · ${event.event_time}` : ""}
              {event.location ? ` · ${event.location}` : ""}
            </span>
            {countdown && (
              <span className="mt-1 inline-block rounded-full bg-[var(--teal-soft)] px-2.5 py-0.5 text-xs font-semibold text-[var(--teal)]">
                ⏳ {countdown}
              </span>
            )}
            {isDone && event.done_at && (
              <span className="mt-0.5 block text-sm text-[var(--teal)]">
                ✓ Done {fmtFull(event.done_at.slice(0, 10))}
              </span>
            )}
            {event.notes && (
              <span className="mt-0.5 line-clamp-2 block text-sm text-[var(--dim)]">
                {event.notes}
              </span>
            )}
            {memories && memories.some((m) => m.event_id != null && String(m.event_id) === String(event.id)) && (
              <span className="mt-1 inline-block rounded-full bg-[var(--berry-soft,#f6e3e8)] px-2.5 py-0.5 text-xs font-semibold text-[var(--berry,#a34a63)]">
                📸 {memories.filter((m) => m.event_id != null && String(m.event_id) === String(event.id)).length} linked {memories.filter((m) => m.event_id != null && String(m.event_id) === String(event.id)).length === 1 ? "photo" : "photos"}
              </span>
            )}
            <span className="mt-1 block text-xs font-semibold text-[var(--teal)]">
              Tap for details →
            </span>
          </span>
        </button>
        {confirming ? (
          <span className="flex shrink-0 gap-1">
            <button
              type="button"
              aria-label={`Confirm delete plan “${event.title}”`}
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
            aria-label={`Delete plan “${event.title}”`}
            onClick={() => setConfirming(true)}
            className="shrink-0 rounded-full px-2 py-1.5 text-[var(--dim)]"
          >
            ✕
          </button>
        )}
      </li>

      {showDetail && (
        <DetailDialog
          label={`Details for ${event.title}`}
          onClose={() => detailNav.closeViaUi()}
        >
          <div className="flex items-start gap-3">
            <div className="w-16 shrink-0 rounded-xl bg-[var(--teal-soft)] px-1 py-2 text-center">
              <div className="text-[11px] font-bold uppercase tracking-wide text-[var(--teal)]">
                {new Date(`${event.event_date}T00:00:00`).toLocaleDateString(
                  "en-US",
                  { month: "short" },
                )}
              </div>
              <div className="font-display text-2xl font-bold leading-none text-[var(--teal)]">
                {Number(event.event_date.slice(8, 10))}
              </div>
              <div className="mt-0.5 text-[11px] font-medium text-[var(--teal)]">
                {new Date(`${event.event_date}T00:00:00`).toLocaleDateString(
                  "en-US",
                  { weekday: "short" },
                )}
              </div>
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-xs font-semibold uppercase tracking-wide text-[var(--teal)]">
                🗓️ Calendar plan{rel ? ` · ${rel}` : ""}
              </p>
              <h3 className="font-display mt-1 text-2xl font-semibold leading-tight">
                {event.title}
              </h3>
              <p className="mt-1 text-sm text-[var(--dim)]">
                {fmtFull(event.event_date)}
              </p>
            </div>
            <button
              type="button"
              aria-label="Close event details"
              onClick={() => detailNav.closeViaUi()}
              className="shrink-0 rounded-full border border-[var(--border)] bg-[var(--bg)] px-3 py-1.5 text-sm font-medium"
            >
              ✕
            </button>
          </div>

          {editing ? (
            <form onSubmit={saveEdit} className="mt-4 space-y-2">
              <input
                aria-label="Plan title"
                value={editTitle}
                onChange={(e) => setEditTitle(e.target.value)}
                placeholder="Plan title"
                className="w-full rounded-lg border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-base"
              />
              <div className="flex flex-col gap-2 sm:flex-row">
                <input
                  type="date"
                  aria-label="Plan date"
                  value={editDate}
                  onChange={(e) => setEditDate(e.target.value)}
                  className="rounded-lg border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-base"
                />
                <input
                  aria-label="Plan time (optional)"
                  value={editTime}
                  onChange={(e) => setEditTime(e.target.value)}
                  placeholder="Time (optional) — e.g. 7pm"
                  className="min-w-0 flex-1 rounded-lg border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-sm"
                />
              </div>
              <input
                aria-label="Plan location (optional)"
                value={editLocation}
                onChange={(e) => setEditLocation(e.target.value)}
                placeholder="Where? (optional)"
                className="w-full rounded-lg border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-sm"
              />
              <input
                aria-label="About this event (optional)"
                value={editNotes}
                onChange={(e) => setEditNotes(e.target.value)}
                placeholder="About this event (optional) — tickets, what to bring, who's driving"
                className="w-full rounded-lg border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-sm"
              />
              <label className="flex cursor-pointer items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={editCountdown}
                  onChange={(e) => setEditCountdown(e.target.checked)}
                  className="h-5 w-5"
                  style={{ accentColor: "var(--teal)" }}
                />
                Count down to this
              </label>
              <div className="flex flex-wrap gap-2 pt-1">
                <button
                  type="submit"
                  disabled={!editTitle.trim() || !editDate || busy}
                  className="rounded-full bg-[var(--teal)] px-5 py-2.5 text-sm font-semibold text-white disabled:opacity-40"
                >
                  {busy ? "Saving…" : "Save changes"}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    editNav.closeViaUi();
                    setError("");
                  }}
                  className="rounded-full border border-[var(--border)] px-4 py-2.5 text-sm font-medium"
                >
                  Cancel
                </button>
              </div>
            </form>
          ) : (
          <dl className="mt-4 space-y-3">
            <div className="rounded-xl bg-[var(--bg)] p-3">
              <dt className="text-xs font-semibold uppercase tracking-wide text-[var(--dim)]">
                Status
              </dt>
              <dd className="mt-0.5 text-base">
                {isDone
                  ? `✓ Done${event.done_at ? ` on ${fmtFull(event.done_at.slice(0, 10))}` : ""} — kept as a memory.`
                  : "Still coming up."}
              </dd>
            </div>

            <div className="rounded-xl bg-[var(--bg)] p-3">
              <dt className="text-xs font-semibold uppercase tracking-wide text-[var(--dim)]">
                When
              </dt>
              <dd className="mt-0.5 text-base">
                {fmtDay(event.event_date)} — {fmtFull(event.event_date)}
                {rel ? (
                  <span className="text-[var(--dim)]"> ({rel})</span>
                ) : null}
              </dd>
              {countdown && (
                <dd className="mt-1.5">
                  <span className="inline-block rounded-full bg-[var(--teal-soft)] px-2.5 py-1 text-sm font-semibold text-[var(--teal)]">
                    ⏳ {countdown}
                  </span>
                </dd>
              )}
              {event.event_time ? (
                <dd className="mt-0.5 text-sm text-[var(--dim)]">
                  Time: {event.event_time}
                </dd>
              ) : (
                <dd className="mt-0.5 text-sm text-[var(--dim)]">
                  No set time — an all-day plan
                </dd>
              )}
            </div>

            <div className="rounded-xl bg-[var(--bg)] p-3">
              <dt className="text-xs font-semibold uppercase tracking-wide text-[var(--dim)]">
                Where
              </dt>
              <dd className="mt-0.5 text-base">
                {event.location ? (
                  event.location
                ) : (
                  <span className="text-[var(--dim)]">
                    No location added yet
                  </span>
                )}
              </dd>
            </div>

            {/* About only shows when something was written; an empty
                one is just clutter. It can be added any time from the
                Edit button (the edit form has the field). */}
            {event.notes.trim() && (
              <div className="rounded-xl bg-[var(--bg)] p-3">
                <dt className="text-xs font-semibold uppercase tracking-wide text-[var(--dim)]">
                  About this event
                </dt>
                <dd className="mt-0.5 whitespace-pre-wrap text-base leading-relaxed">
                  {event.notes}
                </dd>
              </div>
            )}
          </dl>
          )}

          {!editing && memories && (
            <LinkedPhotos
              event={event}
              memories={memories}
              onOpenPhoto={onOpenPhoto}
            />
          )}

          {/* Trip plans shows in edit mode too, so a past event whose
              empty section is hidden can still get plans added later
              via the Edit button. */}
          <TripPlans
            event={event}
            plans={plans === undefined ? [] : plans}
            me={me ?? null}
            pastOrDone={isDone || event.event_date < todayStr()}
            forceShow={editing}
            refresh={refresh}
          />

          {!editing && (
          <div className="mt-4 flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => detailNav.closeViaUi()}
              className="rounded-full bg-[var(--teal)] px-5 py-2.5 text-sm font-semibold text-white"
            >
              Close
            </button>
            <button
              type="button"
              onClick={() => void toggleDone(!isDone)}
              disabled={busy}
              className="rounded-full border border-[var(--border)] px-4 py-2.5 text-sm font-medium disabled:opacity-40"
            >
              {isDone ? "Move back to plans" : "Mark as done ✓"}
            </button>
            <button
              type="button"
              aria-label={`Edit plan “${event.title}”`}
              onClick={startEdit}
              className="rounded-full border border-[var(--border)] px-4 py-2.5 text-sm font-medium"
            >
              Edit
            </button>
            {confirming ? (
              <>
                <button
                  type="button"
                  aria-label={`Confirm delete plan “${event.title}”`}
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
                aria-label={`Delete plan “${event.title}”`}
                onClick={() => setConfirming(true)}
                className="rounded-full border border-[var(--border)] px-4 py-2.5 text-sm font-medium text-[var(--rose)]"
              >
                Delete this plan
              </button>
            )}
          </div>
          )}
          {error && (
            <p className="mt-2 text-sm text-[var(--rose)]">{error}</p>
          )}
        </DetailDialog>
      )}
    </>
  );
}

/** The add-a-plan form (title, date, time, location, notes, and the
 * opt-in countdown), shown in the add pop-out — same fields and
 * validation as the old inline form. When onSaved is given, the form
 * calls it after saving (the pop-out closes); otherwise it just
 * refreshes in place. */
export function AddEventForm({
  refresh,
  onSaved,
  onCancel,
}: {
  refresh: () => void;
  onSaved?: () => void;
  onCancel?: () => void;
}) {
  const supabase = createClient();
  const [title, setTitle] = useState("");
  const [date, setDate] = useState(todayStr());
  const [time, setTime] = useState("");
  const [location, setLocation] = useState("");
  const [notes, setNotes] = useState("");
  const [countdown, setCountdown] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (!title.trim() || !date || pending) return;
    setPending(true);
    setError("");
    try {
      await addEvent(supabase, {
        title: title.trim(),
        event_date: date,
        event_time: time.trim(),
        location: location.trim(),
        notes: notes.trim(),
        show_countdown: countdown,
      });
      setTitle("");
      setTime("");
      setLocation("");
      setNotes("");
      setCountdown(false);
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
          aria-label="New plan title"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="Add a plan — dinner out, a hike, a trip…"
          className="min-w-0 flex-1 rounded-lg border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-base"
        />
        <input
          type="date"
          aria-label="Plan date"
          value={date}
          onChange={(e) => setDate(e.target.value)}
          className="rounded-lg border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-base"
        />
        <button
          type="submit"
          disabled={!title.trim() || !date || pending}
          className="rounded-full bg-[var(--teal)] px-4 py-2 text-sm font-semibold text-[var(--bg)] disabled:opacity-40"
        >
          {pending ? "Adding…" : "Add plan"}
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
      <div className="mt-2 flex flex-col gap-2 sm:flex-row">
        <input
          aria-label="Plan time (optional)"
          value={time}
          onChange={(e) => setTime(e.target.value)}
          placeholder="Time (optional) — e.g. 7pm"
          className="min-w-0 flex-1 rounded-lg border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-sm"
        />
        <input
          aria-label="Plan location (optional)"
          value={location}
          onChange={(e) => setLocation(e.target.value)}
          placeholder="Where? (optional)"
          className="min-w-0 flex-1 rounded-lg border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-sm"
        />
      </div>
      <input
        aria-label="About this event (optional)"
        value={notes}
        onChange={(e) => setNotes(e.target.value)}
        placeholder="About this event (optional) — tickets, what to bring, who's driving"
        className="mt-2 w-full rounded-lg border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-sm"
      />
      <label className="mt-2 flex cursor-pointer items-center gap-2 text-sm">
        <input
          type="checkbox"
          checked={countdown}
          onChange={(e) => setCountdown(e.target.checked)}
          className="h-5 w-5"
          style={{ accentColor: "var(--teal)" }}
        />
        Count down to this
      </label>
      {error && <p className="mt-2 text-sm text-[var(--rose)]">{error}</p>}
    </form>
  );
}

/** The trip-planning layer inside an event (migration 0023):
 * things you want to do on the trip, added by either partner,
 * checked off as you do them, and kept on the event afterward as
 * a record. plans is null when the table is not there yet — then
 * this shows a short plain-language note instead of failing. */
function TripPlans({
  event,
  plans,
  me,
  pastOrDone,
  forceShow,
  refresh,
}: {
  event: CalEvent;
  plans: EventPlan[] | null;
  me: Person | null;
  /** Past or done events hide the section when it is empty — it is
   * clutter on a memory. Upcoming events keep it (with the add
   * input) so the feature stays discoverable before a trip. */
  pastOrDone: boolean;
  /** Edit mode forces the section open, so plans can be added to a
   * past event later via the Edit button. */
  forceShow: boolean;
  refresh: () => void;
}) {
  const supabase = createClient();
  const [title, setTitle] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [confirmingId, setConfirmingId] = useState<number | null>(null);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [editTitle, setEditTitle] = useState("");
  const [editNote, setEditNote] = useState("");

  const mine = (plans ?? []).filter((pl) => String(pl.event_id) === String(event.id));
  const open = mine.filter((pl) => pl.is_done !== true);
  const done = mine.filter((pl) => pl.is_done === true);

  // Nothing added and the event is behind them: hide the whole
  // section. Plans with content (done ones included) always show
  // as the trip record, and edit mode always shows it.
  if (mine.length === 0 && pastOrDone && !forceShow) return null;

  async function add(e: FormEvent) {
    e.preventDefault();
    if (!title.trim() || busy) return;
    setBusy(true);
    setError("");
    try {
      await addEventPlan(supabase, {
        event_id: event.id,
        title: title.trim(),
        note: note.trim(),
        created_by: me,
      });
      setTitle("");
      setNote("");
      refresh();
    } catch {
      setError("That didn't save. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  async function toggle(plan: EventPlan) {
    setBusy(true);
    setError("");
    try {
      await setEventPlanDone(supabase, plan.id, plan.is_done !== true, me);
      refresh();
    } catch {
      setError("That didn't save. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  async function remove(plan: EventPlan) {
    setBusy(true);
    setError("");
    try {
      await deleteEventPlan(supabase, plan.id);
      setConfirmingId(null);
      refresh();
    } catch {
      setError("That didn't delete. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  async function saveEdit(plan: EventPlan) {
    if (!editTitle.trim() || busy) return;
    setBusy(true); setError("");
    try {
      await updateEventPlan(supabase, plan.id, { title: editTitle, note: editNote });
      setEditingId(null);
      refresh();
    } catch { setError("That edit didn't save. Please try again."); }
    finally { setBusy(false); }
  }

  function planRow(plan: EventPlan) {
    const isDone = plan.is_done === true;
    const isLink = /^https?:\/\//i.test(plan.note.trim());
    return (
      <li
        key={plan.id}
        className="flex items-start gap-2 rounded-xl bg-[var(--surface)] p-2.5"
      >
        <input
          type="checkbox"
          checked={isDone}
          disabled={busy}
          onChange={() => void toggle(plan)}
          aria-label={`Mark “${plan.title}” ${isDone ? "not done" : "done"}`}
          className="mt-0.5 h-5 w-5 shrink-0"
          style={{ accentColor: "var(--teal)" }}
        />
        {editingId === plan.id ? (
          <span className="min-w-0 flex-1 space-y-2">
            <input aria-label="Edit trip plan title" value={editTitle} onChange={(e)=>setEditTitle(e.target.value)} className="w-full rounded-lg border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-base" autoFocus />
            <input aria-label="Edit trip plan note or link (optional)" value={editNote} onChange={(e)=>setEditNote(e.target.value)} placeholder="Note or link (optional)" className="w-full rounded-lg border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-sm" />
            <span className="flex gap-2">
              <button type="button" disabled={!editTitle.trim()||busy} onClick={()=>void saveEdit(plan)} className="rounded-full bg-[var(--teal)] px-4 py-1.5 text-sm font-semibold text-white disabled:opacity-40">{busy?"Saving…":"Save"}</button>
              <button type="button" disabled={busy} onClick={()=>setEditingId(null)} className="rounded-full border border-[var(--border)] px-4 py-1.5 text-sm">Cancel</button>
            </span>
          </span>
        ) : (
        <button type="button" aria-label={`Edit trip plan “${plan.title}”`} onClick={()=>{setEditingId(plan.id);setEditTitle(plan.title);setEditNote(plan.note);setConfirmingId(null);}} className="min-w-0 flex-1 rounded-lg text-left">
          <span
            className={`block text-base ${isDone ? "text-[var(--dim)] line-through decoration-2" : ""}`}
          >
            {plan.title}
          </span>
          {plan.note &&
            (isLink ? (
              <a
                href={plan.note.trim()}
                target="_blank"
                rel="noreferrer"
                onClick={(e) => e.stopPropagation()}
                className="mt-0.5 block break-all text-sm font-medium text-[var(--teal)] underline"
              >
                {plan.note.trim()}
              </a>
            ) : (
              <span className="mt-0.5 block text-sm text-[var(--dim)]">
                {plan.note}
              </span>
            ))}
          <span className="mt-0.5 block text-xs text-[var(--dim)]">
            {isDone && plan.done_by
              ? `✓ Done by ${plan.done_by}`
              : plan.created_by
                ? `Added by ${plan.created_by}`
                : ""}
          </span>
          <span className="mt-0.5 block text-xs font-medium text-[var(--teal)]">Tap to edit ✏️</span>
        </button>
        )}
        {confirmingId === plan.id ? (
          <span className="flex shrink-0 gap-1">
            <button
              type="button"
              aria-label={`Confirm delete “${plan.title}”`}
              onClick={() => void remove(plan)}
              disabled={busy}
              className="rounded-full bg-[var(--rose)] px-3 py-1.5 text-sm font-semibold text-white disabled:opacity-40"
            >
              Delete
            </button>
            <button
              type="button"
              onClick={() => setConfirmingId(null)}
              className="rounded-full border border-[var(--border)] px-3 py-1.5 text-sm"
            >
              Keep
            </button>
          </span>
        ) : (
          <button
            type="button"
            aria-label={`Delete “${plan.title}”`}
            onClick={() => setConfirmingId(plan.id)}
            className="shrink-0 rounded-full px-2 py-1.5 text-[var(--dim)]"
          >
            ✕
          </button>
        )}
      </li>
    );
  }

  return (
    <div className="mt-3 rounded-xl bg-[var(--bg)] p-3">
      <div className="flex items-baseline justify-between gap-2">
        <h4 className="text-xs font-semibold uppercase tracking-wide text-[var(--dim)]">
          🧳 Trip plans
        </h4>
        {mine.length > 0 && (
          <span className="text-xs font-semibold text-[var(--teal)]">
            {done.length}/{mine.length} done
          </span>
        )}
      </div>
      {plans === null ? (
        <p className="mt-1.5 text-sm text-[var(--dim)]">
          Trip plans need a quick database update first — please run
          migration 0023 in the Supabase SQL Editor, then reopen this
          plan.
        </p>
      ) : (
        <>
          {mine.length === 0 ? (
            <p className="mt-1.5 text-sm text-[var(--dim)]">
              Nothing here yet. Add the things you want to do — a hike,
              a restaurant, a scenic drive.
            </p>
          ) : (
            <ul className="mt-2 space-y-2">
              {open.map(planRow)}
              {done.map(planRow)}
            </ul>
          )}
          <form onSubmit={add} className="mt-3 space-y-2">
            <input
              aria-label="New trip plan"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Add something to do…"
              className="w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-base"
            />
            <div className="flex gap-2">
              <input
                aria-label="Trip plan note or link (optional)"
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="Note or link (optional)"
                className="min-w-0 flex-1 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm"
              />
              <button
                type="submit"
                disabled={!title.trim() || busy}
                className="shrink-0 rounded-full bg-[var(--teal)] px-4 py-2 text-sm font-semibold text-white disabled:opacity-40"
              >
                {busy ? "Adding…" : "Add"}
              </button>
            </div>
          </form>
        </>
      )}
      {error && <p className="mt-2 text-sm text-[var(--rose)]">{error}</p>}
    </div>
  );
}

/** Scrapbook photos linked to this event (migration 0023), as a
 * thumbnail strip in the event detail. Tapping one opens that
 * exact photo in the scrapbook viewer. Hidden entirely when nothing is linked, so events
 * without photos look exactly as before. */
function LinkedPhotos({
  event,
  memories,
  onOpenPhoto,
}: {
  event: CalEvent;
  memories: Memory[];
  onOpenPhoto?: (memory: Memory) => void;
}) {
  const linked = memories.filter((m) => m.event_id != null && String(m.event_id) === String(event.id));
  if (linked.length === 0) return null;
  return (
    <div className="mt-3 rounded-xl bg-[var(--bg)] p-3">
      <h4 className="text-xs font-semibold uppercase tracking-wide text-[var(--dim)]">
        📸 Photos from this plan
      </h4>
      <div className="mt-2 grid grid-cols-3 gap-2 sm:grid-cols-4">
        {linked.map((m) => (
          <button
            key={m.id}
            type="button"
            onClick={() => onOpenPhoto?.(m)}
            aria-label={`Open scrapbook photo: ${m.caption || fmtFull(m.memory_date)}`}
            className="overflow-hidden rounded-lg bg-white p-1 shadow-sm"
          >
            {m.image_url ? (
              <img
                src={m.image_url}
                alt={m.caption || `Photo from ${fmtFull(m.memory_date)}`}
                className="aspect-square w-full rounded object-cover"
                loading="lazy"
              />
            ) : (
              <span className="flex aspect-square w-full items-center justify-center bg-stone-100 text-2xl">
                🖼️
              </span>
            )}
          </button>
        ))}
      </div>
      <p className="mt-1.5 text-xs text-[var(--dim)]">
        Tap a photo to see it in the scrapbook.
      </p>
    </div>
  );
}
