"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
} from "react";
import { createClient } from "@/lib/supabase/client";
import { addMemory, deleteMemory, markMemoriesSeen, setMemoryEvent } from "@/lib/data";
import { fmtFull, todayStr } from "@/lib/seasons";
import type { CalEvent, Memory } from "@/lib/types";
import {
  DetailDialog,
  EmptyNote,
  SectionHeader,
  sectionPanelStyle,
  useBodyScrollLock,
} from "./shared";
import { useBackLayer } from "@/lib/back-nav";

const ROTATIONS = ["-rotate-2", "rotate-1", "-rotate-1", "rotate-2", "rotate-0"];

/** A month's memories, in the order they arrived (newest first). */
interface MonthGroup {
  key: string;
  label: string;
  memories: Memory[];
}

/** Groups memories by the year-month of their date, newest month
 * first. A memory with no usable date lands in an "Undated" group at
 * the end instead of disappearing (memory_date is required, so this
 * should not happen, but backups can carry odd rows). */
function groupByMonth(memories: Memory[]): MonthGroup[] {
  const byKey = new Map<string, MonthGroup>();
  const undated: Memory[] = [];
  for (const m of memories) {
    const match = /^(\d{4})-(\d{2})-\d{2}$/.exec(m.memory_date ?? "");
    if (!match) {
      undated.push(m);
      continue;
    }
    const key = `${match[1]}-${match[2]}`;
    let group = byKey.get(key);
    if (!group) {
      const label = new Date(
        Number(match[1]),
        Number(match[2]) - 1,
        1,
      ).toLocaleDateString("en-US", { month: "long", year: "numeric" });
      group = { key, label, memories: [] };
      byKey.set(key, group);
    }
    group.memories.push(m);
  }
  const groups = [...byKey.values()];
  if (undated.length > 0) {
    groups.push({ key: "undated", label: "Undated", memories: undated });
  }
  return groups;
}

export function ScrapbookSection({
  memories,
  events = [],
  // The photos the signed-in user has already seen fade in (from
  // the memory_views table, migration 0020), loaded with the
  // memories. Null means the seen table is not there yet or the
  // lookup failed — the scrapbook then falls back to the local
  // fresh-only fade, exactly as before.
  seenMemoryIds,
  refresh,
  // Opened from the home scrapbook tile's "+ Add a memory" button:
  // land here with the add pop-out already open. Consumed on mount,
  // so opening the scrapbook normally never auto-opens it.
  autoOpenAdd = false,
  onAutoOpenAddConsumed,
  // Immediate local state update when a photo link changes, so
  // the event side (pill + thumbnail strip) reflects it at once
  // instead of waiting on the full reload.
  onMemoryLinkChanged,
}: {
  memories: Memory[];
  /** Calendar events a photo can be linked to (migration 0023).
   * Empty when the caller doesn't pass them; linking UI hides. */
  events?: CalEvent[];
  seenMemoryIds: ReadonlySet<number> | null;
  refresh: () => void;
  autoOpenAdd?: boolean;
  onAutoOpenAddConsumed?: () => void;
  onMemoryLinkChanged?: (memoryId: number, eventId: number | null) => void;
}) {
  const supabase = createClient();
  const [selected, setSelected] = useState<Memory | null>(null);
  // The add-a-memory pop-out (see MemoryAddForm below), a back step
  // like the enlarged viewer.
  const [showAdd, setShowAdd] = useState(false);

  // Once-only "polaroid developing" fade-in. A photo develops when
  // it is new to the signed-in user: either it was just added (the
  // local fresh path — the id of the photo just saved is kept in
  // state and in localStorage, so a remount before the animation
  // finishes still catches it) or it has no seen row for this user
  // yet (the memory_views table, migration 0020 — so a photo
  // Juliette added develops for Andrew the first time he opens the
  // scrapbook, and never again). Each id is settled after its
  // animation plays — on animation end, or a 4.6s timeout as a
  // backstop — so opening a month, scrolling, or reloading never
  // replays it.
  //
  // The animation lives on the <img>, not the card, and it only
  // starts once that photo's bytes have loaded (loadedIds below):
  // the old card-level animation started at mount while the image
  // still loaded lazily, so the photo could pop in fully formed
  // before, during, or after the develop. A developing photo is
  // hidden until it loads, and it loads eagerly instead of lazily,
  // so the animation never races the network. The white polaroid
  // frame and caption are there from the start; only the photo
  // develops inside the frame.
  const NEW_MEMORIES_KEY = "couples-app-new-memories";
  const [freshIds, setFreshIds] = useState<ReadonlySet<number>>(new Set());
  // Photos settled in this session whose seen rows have not been
  // re-read yet: they must not re-develop before the next load
  // brings the fresh seen set down.
  const [seenLocally, setSeenLocally] = useState<ReadonlySet<number>>(
    new Set(),
  );
  // Photos whose <img> has actually loaded (or failed to). A
  // developing photo stays hidden until its id lands here, and only
  // then gets the photo-develop class, so the animation starts on
  // loaded bytes and never on an empty frame. Idempotent, so the
  // ref callback below can call it for cached images that never
  // fire a load event after mount.
  const [loadedIds, setLoadedIds] = useState<ReadonlySet<number>>(
    new Set(),
  );
  const markLoaded = useCallback((id: number) => {
    setLoadedIds((prev) => {
      if (prev.has(id)) return prev;
      const next = new Set(prev);
      next.add(id);
      return next;
    });
  }, []);

  // Consume any ids left over from an add that happened before a
  // remount, then forget them so a later reload can't replay them.
  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(NEW_MEMORIES_KEY);
      if (raw) {
        const parsed: unknown = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          const ids = parsed.filter(
            (v): v is number => typeof v === "number",
          );
          if (ids.length > 0) setFreshIds(new Set(ids));
        }
        window.localStorage.removeItem(NEW_MEMORIES_KEY);
      }
    } catch {
      // localStorage unavailable or corrupt; no photo develops.
    }
  }, []);

  // The photos currently playing the develop animation: locally
  // fresh ones, plus ones this user has not seen yet. When the seen
  // table is unavailable (seenMemoryIds is null until migration
  // 0020 has run), only the fresh ones develop.
  const animatingIds = useMemo(() => {
    const ids = new Set<number>();
    for (const m of memories) {
      if (freshIds.has(m.id)) {
        ids.add(m.id);
      } else if (
        seenMemoryIds !== null &&
        !seenMemoryIds.has(m.id) &&
        !seenLocally.has(m.id)
      ) {
        ids.add(m.id);
      }
    }
    return ids;
  }, [memories, freshIds, seenMemoryIds, seenLocally]);

  function markFresh(id: number) {
    setFreshIds((prev) => new Set(prev).add(id));
    try {
      const raw = window.localStorage.getItem(NEW_MEMORIES_KEY);
      const parsed: unknown = raw ? JSON.parse(raw) : [];
      const ids = Array.isArray(parsed)
        ? parsed.filter((v): v is number => typeof v === "number")
        : [];
      if (!ids.includes(id)) {
        window.localStorage.setItem(
          NEW_MEMORIES_KEY,
          JSON.stringify([...ids, id]),
        );
      }
    } catch {
      // ignore; the in-memory set still drives the animation.
    }
  }

  function clearFresh(id: number) {
    setFreshIds((prev) => {
      if (!prev.has(id)) return prev;
      const next = new Set(prev);
      next.delete(id);
      return next;
    });
    try {
      const raw = window.localStorage.getItem(NEW_MEMORIES_KEY);
      if (raw) {
        const parsed: unknown = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          const ids = parsed.filter(
            (v): v is number => typeof v === "number" && v !== id,
          );
          if (ids.length > 0) {
            window.localStorage.setItem(
              NEW_MEMORIES_KEY,
              JSON.stringify(ids),
            );
          } else {
            window.localStorage.removeItem(NEW_MEMORIES_KEY);
          }
        }
      }
    } catch {
      // ignore
    }
  }

  // A photo has finished developing (animation end, or the backstop
  // below): it counts as seen for this user now, on this device and
  // every other one. The adder's own photo is not marked at add
  // time — it develops once through the fresh path, then lands here
  // like any other. The DB write is best-effort (a missing table
  // swallows the error), and the local set covers this session
  // until the next load re-reads the seen rows.
  const settleDeveloped = useCallback(
    (id: number) => {
      clearFresh(id);
      setSeenLocally((prev) => {
        if (prev.has(id)) return prev;
        const next = new Set(prev);
        next.add(id);
        return next;
      });
      void markMemoriesSeen(supabase, [id]);
    },
    [supabase],
  );

  // The backstop reads the latest settle through a ref, so the
  // timeout below never resets just because the client identity
  // changed on a re-render.
  const settleRef = useRef(settleDeveloped);
  useEffect(() => {
    settleRef.current = settleDeveloped;
  });

  // Backstop: whatever is still developing 4.6s after it started is
  // settled, so a missed animation end can't leave a photo
  // re-developing forever (e.g. under reduced motion, where the
  // animation never runs). The timeout is the 4s develop animation
  // plus a margin, so it can never fire before the animation ends.
  useEffect(() => {
    if (animatingIds.size === 0) return;
    const ids = [...animatingIds];
    const t = window.setTimeout(() => {
      for (const id of ids) settleRef.current(id);
    }, 4600);
    return () => window.clearTimeout(t);
  }, [animatingIds]);

  // Back navigation: the enlarged memory is a back step (see
  // src/lib/back-nav.ts).
  const viewerNav = useBackLayer("memory-view", selected !== null, () =>
    setSelected(null),
  );

  const addNav = useBackLayer("add-memory", showAdd, () => setShowAdd(false));

  // Land with the add pop-out open when the home scrapbook tile asked
  // for it (see autoOpenAdd above). The section remounts each time
  // the scrapbook view opens, so this runs once per visit.
  useEffect(() => {
    if (autoOpenAdd) {
      setShowAdd(true);
      addNav.open();
      onAutoOpenAddConsumed?.();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Same keyboard dismissal for the add pop-out.
  useEffect(() => {
    if (!showAdd) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") addNav.closeViaUi();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [showAdd, addNav]);

  const rotations = useMemo(() => ROTATIONS, []);
  // Linked event name by id (migration 0023), for the label on a
  // photo and in the enlarged viewer.
  const eventNameById = useMemo(
    () => new Map(events.map((e) => [String(e.id), e.title])),
    [events],
  );
  const monthGroups = useMemo(() => groupByMonth(memories), [memories]);

  return (
    <section
      aria-label="Scrapbook memories"
      className="mt-8 rounded-[1.4rem] border border-[var(--border)] p-4 shadow-sm sm:p-5"
      style={sectionPanelStyle("var(--berry-soft)")}
    >
      <SectionHeader
        emoji="📸"
        label="Scrapbook Memories"
        blurb="The days you've already lived together, kept like polaroids in a book. Tap a photo to see it big."
        color="var(--berry)"
        pill={
          memories.length > 0
            ? `${memories.length} ${memories.length === 1 ? "memory" : "memories"}`
            : undefined
        }
      />

      <div className="mt-3">
        <button
          type="button"
          onClick={() => {
            setShowAdd(true);
            addNav.open();
          }}
          className="rounded-full bg-[var(--berry)] px-4 py-2 text-sm font-semibold text-[var(--bg)]"
        >
          + Add a memory
        </button>
      </div>

      {memories.length === 0 ? (
        <EmptyNote text="No memories pasted in yet. Add your first photo below — a hike, a dinner, an ordinary Tuesday that felt good." />
      ) : (
        <div className="mt-5 space-y-7">
          {monthGroups.map((group) => (
            <div key={group.key}>
              <div className="flex items-baseline gap-2">
                <h3 className="font-display text-2xl italic text-[var(--berry)]">
                  {group.label}
                </h3>
                <span className="text-xs text-[var(--dim)]">
                  {group.memories.length}{" "}
                  {group.memories.length === 1 ? "memory" : "memories"}
                </span>
              </div>
              <div className="mt-3 grid grid-cols-2 gap-4 sm:grid-cols-3">
                {group.memories.map((m, idx) => (
                  <button
                    key={m.id}
                    type="button"
                    aria-label={`View memory: ${m.caption || fmtFull(m.memory_date)}`}
                    onClick={() => {
                      setSelected(m);
                      viewerNav.open();
                    }}
                    className={`tape card-lift relative bg-white p-2 pb-3 text-left shadow-md transition-transform ${rotations[idx % rotations.length] ?? ""}`}
                  >
                    {m.image_url ? (
                      <img
                        ref={(el) => {
                          // Cached images can be complete before
                          // React attaches onLoad; catch those here.
                          if (el?.complete) markLoaded(m.id);
                        }}
                        src={m.image_url}
                        alt={m.caption || `Memory from ${fmtFull(m.memory_date)}`}
                        onLoad={() => markLoaded(m.id)}
                        onError={() => markLoaded(m.id)}
                        onAnimationEnd={(e) => {
                          if (e.animationName === "photo-develop")
                            settleDeveloped(m.id);
                        }}
                        className={`aspect-square w-full object-cover${
                          animatingIds.has(m.id)
                            ? loadedIds.has(m.id)
                              ? " photo-develop"
                              : " photo-develop-pending"
                            : ""
                        }`}
                        loading={animatingIds.has(m.id) ? "eager" : "lazy"}
                      />
                    ) : (
                      <div className="flex aspect-square w-full flex-col items-center justify-center bg-stone-100 p-3 text-center">
                        <span aria-hidden className="text-3xl">
                          🖼️
                        </span>
                        <span className="mt-2 text-xs leading-snug text-stone-500">
                          Photo not in the backup — add it again if you have
                          it.
                        </span>
                      </div>
                    )}
                    <p className="font-display mt-2 line-clamp-2 px-1 text-sm italic leading-snug text-stone-700">
                      {m.caption || " "}
                    </p>
                    <p className="px-1 text-xs text-stone-500">
                      {fmtFull(m.memory_date)}
                    </p>
                    {m.event_id != null && eventNameById.has(String(m.event_id)) && (
                      <p className="px-1 text-xs font-medium text-stone-500">
                        🗓️ {eventNameById.get(String(m.event_id))}
                      </p>
                    )}
                  </button>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Same pop-out as the top button, for the long scroll — both go
        through addMemory and the once-only develop. */}
      <div className="mt-5">
        <button
          type="button"
          onClick={() => {
            setShowAdd(true);
            addNav.open();
          }}
          className="rounded-full bg-[var(--berry)] px-4 py-2 text-sm font-semibold text-[var(--bg)]"
        >
          + Add a memory
        </button>
      </div>

      {showAdd && (
        <DetailDialog label="Add a memory" onClose={() => addNav.closeViaUi()}>
          <MemoryAddForm
            events={events}
            onSaved={(id) => {
              markFresh(id);
              refresh();
              addNav.closeViaUi();
            }}
            onCancel={() => addNav.closeViaUi()}
          />
        </DetailDialog>
      )}

      {selected && (
        <MemoryViewer
          key={selected.id}
          memory={selected}
          events={events}
          refresh={refresh}
          onClose={() => viewerNav.closeViaUi()}
          onMemoryLinkChanged={onMemoryLinkChanged}
        />
      )}
    </section>
  );
}

/** The enlarged-photo viewer, shared by the scrapbook grid and the
 * linked-photo strip inside an event detail. It is an overlay above
 * whatever opened it — closing returns to that place (the scrapbook,
 * or the event detail) instead of navigating anywhere. The caller
 * owns the back layer and passes its close as onClose, so the close
 * button, backdrop, Escape, system back, and edge swipe all unwind
 * the same one step. */
export function MemoryViewer({
  memory,
  events = [],
  refresh,
  onClose,
  onMemoryLinkChanged,
}: {
  memory: Memory;
  events?: CalEvent[];
  refresh: () => void;
  onClose: () => void;
  onMemoryLinkChanged?: (memoryId: number, eventId: number | null) => void;
}) {
  const supabase = createClient();
  // Local copy so the linked-plan label updates the moment the link
  // changes, before the reload lands. Keyed by memory id at the call
  // site, so a different photo starts fresh.
  const [current, setCurrent] = useState(memory);
  const [deleting, setDeleting] = useState(false);

  // Its own overlay (not a DetailDialog), so it takes the same
  // background scroll lock while open.
  useBodyScrollLock(true);

  // Dismiss with the keyboard, not just a tap.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const eventNameById = useMemo(
    () => new Map(events.map((e) => [String(e.id), e.title])),
    [events],
  );

  async function remove() {
    setDeleting(true);
    try {
      await deleteMemory(supabase, current.id);
      onClose();
      refresh();
    } finally {
      setDeleting(false);
    }
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Memory, enlarged"
      className="fixed inset-0 z-[60] flex items-center justify-center overscroll-contain bg-black/70 p-4"
      onClick={onClose}
    >
      <div
        className="tape pop-in relative max-h-full w-full max-w-md overflow-auto overscroll-contain bg-white p-3 pb-4 shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        {current.image_url ? (
          <img
            src={current.image_url}
            alt={current.caption || `Memory from ${fmtFull(current.memory_date)}`}
            className="w-full object-contain"
          />
        ) : (
          <div className="flex aspect-square w-full flex-col items-center justify-center bg-stone-100 p-3 text-center">
            <span aria-hidden className="text-4xl">
              🖼️
            </span>
            <span className="mt-2 text-sm text-stone-500">
              This memory came from a backup without its photo.
            </span>
          </div>
        )}
        <p className="font-display mt-3 px-1 text-lg italic leading-snug text-stone-800">
          {current.caption || "Untitled memory"}
        </p>
        <p className="px-1 text-sm text-stone-500">
          {fmtFull(current.memory_date)}
          {current.event_id != null &&
            eventNameById.has(String(current.event_id)) &&
            ` · 🗓️ ${eventNameById.get(String(current.event_id))}`}
        </p>
        {events.length > 0 && (
          <MemoryEventLink
            memory={current}
            events={events}
            onChanged={(eventId) => {
              setCurrent({ ...current, event_id: eventId });
              onMemoryLinkChanged?.(current.id, eventId);
              refresh();
            }}
          />
        )}
        <div className="mt-3 flex gap-2 px-1">
          <button
            type="button"
            onClick={onClose}
            className="rounded-full border border-stone-300 px-4 py-2 text-sm font-medium text-stone-700"
          >
            Close
          </button>
          <button
            type="button"
            aria-label="Delete this memory"
            onClick={() => void remove()}
            disabled={deleting}
            className="rounded-full bg-[#be6a7a] px-4 py-2 text-sm font-semibold text-white disabled:opacity-40"
          >
            {deleting ? "Removing…" : "Remove from scrapbook"}
          </button>
        </div>
      </div>
    </div>
  );
}

/** The new-memory form (photo, caption, date), shown in the add
 * pop-out — the only place it appears now that the bottom of the
 * scrapbook is a button too. onSaved gets the new memory's id, so the
 * caller can mark it fresh for the once-only develop animation. */
function MemoryAddForm({
  events = [],
  onSaved,
  onCancel,
}: {
  events?: CalEvent[];
  onSaved: (id: number) => void;
  onCancel?: () => void;
}) {
  const supabase = createClient();
  const fileRef = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [caption, setCaption] = useState("");
  const [date, setDate] = useState(todayStr());
  // Optional link to a calendar event (migration 0023), e.g. the
  // trip this photo came from. "" means no link.
  const [eventId, setEventId] = useState("");
  const [formError, setFormError] = useState("");
  const [pending, setPending] = useState(false);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (!file) {
      setFormError("Choose a photo first.");
      return;
    }
    if (!date) {
      setFormError("Pick the date this memory happened.");
      return;
    }
    if (pending) return;
    setPending(true);
    setFormError("");
    try {
      const id = await addMemory(supabase, {
        caption: caption.trim(),
        memory_date: date,
        file,
        event_id: eventId ? Number(eventId) : null,
      });
      setFile(null);
      setPreview(null);
      setCaption("");
      onSaved(id);
    } catch (err) {
      setFormError(
        err instanceof Error
          ? err.message
          : "That photo didn't save. Please try again.",
      );
    } finally {
      setPending(false);
    }
  }

  function onPick(f: File | null) {
    setFormError("");
    if (preview) URL.revokeObjectURL(preview);
    setFile(f);
    setPreview(f ? URL.createObjectURL(f) : null);
  }

  return (
    <form
      onSubmit={onSubmit}
      className="mt-5 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-3"
    >
      <p className="text-sm font-semibold">Paste in a new memory</p>
      <div className="mt-2 flex flex-col gap-3 sm:flex-row">
        <div className="shrink-0">
          {preview ? (
            <img
              src={preview}
              alt="Photo you picked for this memory"
              className="h-28 w-28 rounded-lg object-cover"
            />
          ) : (
            <div className="flex h-28 w-28 items-center justify-center rounded-lg border border-dashed border-[var(--border)] bg-[var(--bg)] text-3xl">
              🖼️
            </div>
          )}
          <input
            ref={fileRef}
            type="file"
            accept="image/*"
            aria-label="Choose a photo for this memory"
            className="hidden"
            onChange={(e) => onPick(e.target.files?.[0] ?? null)}
          />
          <button
            type="button"
            onClick={() => fileRef.current?.click()}
            className="mt-2 w-28 rounded-full border border-[var(--border)] bg-[var(--surface)] px-3 py-1.5 text-sm font-medium"
          >
            {file ? "Change photo" : "Choose photo"}
          </button>
        </div>
        <div className="min-w-0 flex-1">
          <input
            aria-label="Caption for this memory"
            value={caption}
            onChange={(e) => setCaption(e.target.value)}
            placeholder="Caption — what made this day worth keeping?"
            className="w-full rounded-lg border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-base"
          />
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <label
              htmlFor="memory-date"
              className="text-sm text-[var(--dim)]"
            >
              Date it happened
            </label>
            <input
              id="memory-date"
              type="date"
              aria-label="Date this memory happened"
              value={date}
              onChange={(e) => setDate(e.target.value)}
              className="rounded-lg border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-base"
            />
            <button
              type="submit"
              disabled={!file || pending}
              className="rounded-full bg-[var(--berry)] px-4 py-2 text-sm font-semibold text-[var(--bg)] disabled:opacity-40"
            >
              {pending ? "Pasting in…" : "Add to scrapbook"}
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
          {events.length > 0 && (
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <label
                htmlFor="memory-event"
                className="text-sm text-[var(--dim)]"
              >
                Link to a plan (optional)
              </label>
              <select
                id="memory-event"
                aria-label="Link this photo to a calendar plan (optional)"
                value={eventId}
                onChange={(e) => setEventId(e.target.value)}
                className="min-w-0 flex-1 rounded-lg border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-base"
              >
                <option value="">No link</option>
                {[...events].reverse().map((e) => (
                  <option key={e.id} value={e.id}>
                    {e.title} — {fmtFull(e.event_date)}
                  </option>
                ))}
              </select>
            </div>
          )}
          <p className="mt-1.5 text-xs text-[var(--dim)]">
            Big phone photos are shrunk a little so they save fast. JPG and
            PNG work best.
          </p>
        </div>
      </div>
      {formError && (
        <p className="mt-2 text-sm text-[var(--rose)]">{formError}</p>
      )}
    </form>
  );
}

/** Link (or unlink) an existing scrapbook photo to a calendar
 * event, from the enlarged viewer (migration 0023). Saving is
 * immediate on pick. When the column is not there yet, it says so
 * plainly instead of showing the database error. */
function MemoryEventLink({
  memory,
  events,
  onChanged,
}: {
  memory: Memory;
  events: CalEvent[];
  onChanged: (eventId: number | null) => void;
}) {
  const supabase = createClient();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function pick(value: string) {
    const eventId = value ? Number(value) : null;
    setBusy(true);
    setError("");
    try {
      await setMemoryEvent(supabase, memory.id, eventId);
      onChanged(eventId);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "";
      if (/event_id/.test(msg)) {
        setError(
          "Linking photos needs a quick database update first — please run migration 0023 in the Supabase SQL Editor, then try again.",
        );
      } else {
        setError("That didn't save. Please try again.");
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mt-3 px-1">
      <label
        htmlFor="memory-event-link"
        className="text-sm font-medium text-stone-700"
      >
        🗓️ Linked plan
      </label>
      <select
        id="memory-event-link"
        aria-label="Link this photo to a calendar plan"
        value={memory.event_id != null ? String(memory.event_id) : ""}
        disabled={busy}
        onChange={(e) => void pick(e.target.value)}
        className="mt-1 w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-base text-stone-800 disabled:opacity-40"
      >
        <option value="">No link</option>
        {[...events].reverse().map((e) => (
          <option key={e.id} value={e.id}>
            {e.title} — {fmtFull(e.event_date)}
          </option>
        ))}
      </select>
      {error && <p className="mt-1.5 text-sm text-[#be6a7a]">{error}</p>}
    </div>
  );
}
