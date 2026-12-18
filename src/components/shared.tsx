import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";

/** Every section gets its own tinted panel, a filled icon chip in the
 * section's color, and a count pill, so sections read as distinct places
 * instead of one long undifferentiated list. */
export function sectionPanelStyle(soft: string): { background: string } {
  return {
    background: `color-mix(in srgb, ${soft} 60%, var(--surface))`,
  };
}

const COLLAPSED_SECTIONS_KEY = "couples-app-collapsed-sections";

/** Which home-page sections are tucked away, kept in localStorage so the
 * choice sticks on this device. Every section starts open; the saved set
 * is read once on mount (localStorage isn't there during the server
 * render, so the first paint is all-open, then this applies). */
export function useCollapsedSections() {
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(new Set());
  const collapsedRef = useRef(collapsed);
  collapsedRef.current = collapsed;

  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(COLLAPSED_SECTIONS_KEY);
      if (raw) {
        const parsed: unknown = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          const ids = parsed.filter(
            (v): v is string => typeof v === "string",
          );
          if (ids.length > 0) setCollapsed(new Set(ids));
        }
      }
    } catch {
      // localStorage unavailable or corrupt; everything just stays open.
    }
  }, []);

  const toggle = useCallback((id: string) => {
    const next = new Set(collapsedRef.current);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    collapsedRef.current = next;
    setCollapsed(next);
    try {
      window.localStorage.setItem(
        COLLAPSED_SECTIONS_KEY,
        JSON.stringify([...next]),
      );
    } catch {
      // ignore
    }
  }, []);

  const isCollapsed = useCallback(
    (id: string) => collapsed.has(id),
    [collapsed],
  );

  return { isCollapsed, toggle };
}

const HOME_LAYOUT_KEY = "couples-app-home-layout";

/** The home-page sections, in their default top-to-bottom order. Every
 * section in this list can be hidden or moved; anything not listed here
 * (the header, the push banner, the one-time season greeting, the
 * backup buttons, the footer) stays fixed. */
export const HOME_SECTION_IDS = [
  "coming-up",
  "dinner-week",
  "cravings",
  "grocery-list",
  "tell-you-later",
  "seasonal",
  "collection-longterm",
  "collection-places",
  "collection-date",
  "collection-dinner",
  "collection-recipe",
  "cooked-together",
  "collection-craft",
  "pick-tonight",
  "scrapbook",
] as const;

export type HomeSectionId = (typeof HOME_SECTION_IDS)[number];

export const HOME_SECTION_LABELS: Record<HomeSectionId, string> = {
  "coming-up": "Coming up",
  "dinner-week": "Dinner this week",
  cravings: "Cravings",
  "grocery-list": "Grocery list",
  "tell-you-later": "Tell you later",
  seasonal: "Seasonal bucket list",
  "collection-longterm": "Long-term bucket list",
  "collection-places": "Places to try",
  "collection-date": "Date ideas",
  "collection-dinner": "Dinner ideas",
  "collection-recipe": "Recipe ideas",
  "cooked-together": "Cooked together",
  "collection-craft": "Craft ideas",
  "pick-tonight": "Pick for tonight",
  scrapbook: "Scrapbook",
};

function isHomeSectionId(value: unknown): value is HomeSectionId {
  return (
    typeof value === "string" &&
    (HOME_SECTION_IDS as readonly string[]).includes(value)
  );
}

/** Which home-page sections are shown, and in what order, kept in
 * localStorage so the choice sticks on this device. Only the visible
 * order is stored; hidden sections are the ones missing from it. The
 * saved order is read once on mount (localStorage isn't there during
 * the server render, so the first paint is the default order, then this
 * applies). Hiding a section never deletes anything; it only leaves it
 * out of this list.
 *
 * What is stored alongside the order is the list of sections that
 * existed when the layout was last saved (`known`). That is what
 * tells a hidden section apart from a brand-new one: on mount, a
 * section missing from the order but present in `known` was hidden
 * on purpose and stays hidden, while one missing from both is new
 * in this version and is appended at the end, in default order.
 * Layouts saved before `known` existed are plain arrays; those are
 * read as if everything in them was known, so their missing sections
 * are appended once, exactly as before, and the next save writes
 * the new shape. */
type StoredHomeLayout = { order: HomeSectionId[]; known: HomeSectionId[] };

function readStoredHomeLayout(): StoredHomeLayout | null {
  try {
    const raw = window.localStorage.getItem(HOME_LAYOUT_KEY);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      const ids = parsed.filter(isHomeSectionId);
      return ids.length > 0 ? { order: ids, known: ids } : null;
    }
    if (parsed !== null && typeof parsed === "object") {
      const o = parsed as { order?: unknown; known?: unknown };
      const order = Array.isArray(o.order)
        ? o.order.filter(isHomeSectionId)
        : [];
      const known = Array.isArray(o.known)
        ? o.known.filter(isHomeSectionId)
        : order;
      return order.length > 0 ? { order, known } : null;
    }
    return null;
  } catch {
    // localStorage unavailable or corrupt; the default order stands.
    return null;
  }
}

export function useHomeLayout() {
  const [order, setOrder] = useState<HomeSectionId[]>([...HOME_SECTION_IDS]);
  const orderRef = useRef(order);
  orderRef.current = order;

  useEffect(() => {
    const stored = readStoredHomeLayout();
    if (stored) {
      const fresh = HOME_SECTION_IDS.filter(
        (id) => !stored.known.includes(id) && !stored.order.includes(id),
      );
      setOrder([...stored.order, ...fresh]);
    }
  }, []);

  const persist = useCallback((next: HomeSectionId[]) => {
    orderRef.current = next;
    setOrder(next);
    try {
      window.localStorage.setItem(
        HOME_LAYOUT_KEY,
        JSON.stringify({ order: next, known: [...HOME_SECTION_IDS] }),
      );
    } catch {
      // ignore
    }
  }, []);

  const moveUp = useCallback(
    (id: HomeSectionId) => {
      const current = orderRef.current;
      const at = current.indexOf(id);
      if (at <= 0) return;
      const next = [...current];
      next[at - 1] = current[at] as HomeSectionId;
      next[at] = current[at - 1] as HomeSectionId;
      persist(next);
    },
    [persist],
  );

  const moveDown = useCallback(
    (id: HomeSectionId) => {
      const current = orderRef.current;
      const at = current.indexOf(id);
      if (at < 0 || at >= current.length - 1) return;
      const next = [...current];
      next[at + 1] = current[at] as HomeSectionId;
      next[at] = current[at + 1] as HomeSectionId;
      persist(next);
    },
    [persist],
  );

  const hide = useCallback(
    (id: HomeSectionId) => {
      persist(orderRef.current.filter((v) => v !== id));
    },
    [persist],
  );

  const show = useCallback(
    (id: HomeSectionId) => {
      // A re-shown section goes to the bottom of the visible list;
      // the arrows can move it from there.
      if (!orderRef.current.includes(id)) {
        persist([...orderRef.current, id]);
      }
    },
    [persist],
  );

  /** Replace the visible sections with exactly these ids, in
   * default home order. The welcome tour applies its picks this
   * way; ids left out are hidden, exactly as if the user had
   * hidden them in Edit layout. */
  const setVisible = useCallback(
    (ids: HomeSectionId[]) => {
      persist(HOME_SECTION_IDS.filter((id) => ids.includes(id)));
    },
    [persist],
  );

  const reset = useCallback(() => {
    orderRef.current = [...HOME_SECTION_IDS];
    setOrder([...HOME_SECTION_IDS]);
    try {
      window.localStorage.removeItem(HOME_LAYOUT_KEY);
    } catch {
      // ignore
    }
  }, []);

  const hidden = HOME_SECTION_IDS.filter((id) => !order.includes(id));

  return {
    order,
    hidden,
    isVisible: useCallback((id: HomeSectionId) => order.includes(id), [order]),
    indexOf: useCallback((id: HomeSectionId) => order.indexOf(id), [order]),
    moveUp,
    moveDown,
    hide,
    show,
    setVisible,
    reset,
  };
}

export function SectionHeader({
  emoji,
  label,
  blurb,
  color,
  pill,
  // When given, the count pill becomes a button that opens something
  // (e.g. a pop-out listing the done items). The click stops
  // propagation so it does NOT also toggle the section collapse —
  // the header itself toggles when onToggle is set.
  onPillClick,
  // When onToggle is given, the header gets a little chevron that tucks
  // the section's contents away (down arrow) or brings them back (up
  // arrow). Tapping the header does the same. No words, just the arrow;
  // the aria-label carries the meaning for screen readers.
  collapsed,
  onToggle,
}: {
  emoji: string;
  label: string;
  blurb: string;
  color: string;
  pill?: string;
  onPillClick?: () => void;
  collapsed?: boolean;
  onToggle?: () => void;
}) {
  return (
    <div
      className={`flex items-start gap-3 ${onToggle ? "cursor-pointer select-none" : ""}`}
      onClick={onToggle}
    >
      <span
        aria-hidden
        className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl text-[22px] shadow-sm"
        style={{ background: color }}
      >
        {emoji}
      </span>
      <div className="min-w-0 flex-1">
        <h2 className="font-display text-2xl font-semibold leading-tight">
          {label}
        </h2>
        <p className="mt-0.5 text-sm text-[var(--dim)]">{blurb}</p>
      </div>
      {pill &&
        (onPillClick ? (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onPillClick();
            }}
            aria-label={`View done ${label}`}
            className="mt-1 shrink-0 cursor-pointer rounded-full px-3 py-1.5 text-xs font-semibold"
            style={{ background: color, color: "var(--bg)" }}
          >
            {pill} ›
          </button>
        ) : (
          <span
            className="mt-1 shrink-0 rounded-full px-2.5 py-1 text-xs font-semibold"
            style={{ background: color, color: "var(--bg)" }}
          >
            {pill}
          </span>
        ))}
      {onToggle && (
        <button
          type="button"
          aria-label={collapsed ? `Show ${label}` : `Hide ${label}`}
          aria-expanded={!collapsed}
          onClick={(e) => {
            e.stopPropagation();
            onToggle();
          }}
          className="mt-1 shrink-0 rounded-full border border-[var(--border)] bg-[var(--surface)] p-1.5 text-[var(--dim)]"
        >
          <svg
            aria-hidden
            width="16"
            height="16"
            viewBox="0 0 16 16"
            fill="none"
            className={`transition-transform ${collapsed ? "" : "rotate-180"}`}
          >
            <path
              d="M3 5.5 8 10.5 13 5.5"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </button>
      )}
    </div>
  );
}

export function EmptyNote({ text }: { text: string }) {
  return (
    <p className="mt-3 rounded-[var(--radius)] border border-dashed border-[var(--border)] bg-[var(--surface)] p-4 text-sm text-[var(--dim)]">
      {text}
    </p>
  );
}

/** Body scroll lock for pop-outs. While any drawer/dialog is open the
 * page behind it must not scroll: without this, scrolling to the end
 * of a pop-out chains into the background (Andrew hit this in the
 * event drawer). overflow:hidden alone is not enough on iOS Safari,
 * which keeps scrolling the page behind a fixed overlay, so the body
 * is pinned with position:fixed at the current scroll offset and the
 * offset is restored on close, landing the page exactly where it was.
 * Reference-counted, so stacked pop-outs (e.g. a rating pop-out over
 * a detail drawer) keep the lock until the last one closes. */
let scrollLockCount = 0;
let savedScrollY = 0;
let savedBodyStyles: {
  position: string;
  top: string;
  left: string;
  right: string;
  width: string;
  overflow: string;
  paddingRight: string;
} | null = null;

function lockBodyScroll() {
  scrollLockCount += 1;
  if (scrollLockCount > 1) return;
  const body = document.body;
  savedScrollY = window.scrollY;
  savedBodyStyles = {
    position: body.style.position,
    top: body.style.top,
    left: body.style.left,
    right: body.style.right,
    width: body.style.width,
    overflow: body.style.overflow,
    paddingRight: body.style.paddingRight,
  };
  // Keep the layout from jumping sideways when the scrollbar vanishes.
  const scrollbarWidth =
    window.innerWidth - document.documentElement.clientWidth;
  if (scrollbarWidth > 0) {
    body.style.paddingRight = `${scrollbarWidth}px`;
  }
  body.style.position = "fixed";
  body.style.top = `-${savedScrollY}px`;
  body.style.left = "0";
  body.style.right = "0";
  body.style.width = "100%";
  body.style.overflow = "hidden";
}

function unlockBodyScroll() {
  scrollLockCount = Math.max(0, scrollLockCount - 1);
  if (scrollLockCount > 0 || !savedBodyStyles) return;
  const body = document.body;
  body.style.position = savedBodyStyles.position;
  body.style.top = savedBodyStyles.top;
  body.style.left = savedBodyStyles.left;
  body.style.right = savedBodyStyles.right;
  body.style.width = savedBodyStyles.width;
  body.style.overflow = savedBodyStyles.overflow;
  body.style.paddingRight = savedBodyStyles.paddingRight;
  savedBodyStyles = null;
  window.scrollTo(0, savedScrollY);
}

/** Lock the background page while `active` (a pop-out is open). */
export function useBodyScrollLock(active: boolean) {
  useEffect(() => {
    if (!active) return;
    lockBodyScroll();
    return unlockBodyScroll;
  }, [active]);
}

/** Shared bottom-sheet / centered dialog shell used by the detail pop-outs. */
export function DetailDialog({
  label,
  onClose,
  children,
}: {
  label: string;
  onClose: () => void;
  children: ReactNode;
}) {
  useBodyScrollLock(true);
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={label}
      className="fixed inset-0 z-50 flex items-end justify-center overscroll-contain bg-black/60 p-0 sm:items-center sm:p-4"
      onClick={onClose}
    >
      <div
        className="pop-in max-h-[92vh] w-full max-w-md overflow-auto overscroll-contain rounded-t-[1.4rem] border border-[var(--border)] bg-[var(--surface)] p-5 shadow-xl sm:rounded-[1.4rem]"
        onClick={(e) => e.stopPropagation()}
      >
        {children}
      </div>
    </div>
  );
}
