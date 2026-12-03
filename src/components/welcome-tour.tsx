"use client";

import { useEffect, useRef, useState } from "react";
import { SEASON_EMOJI, seasonFor } from "@/lib/seasons";
import {
  DetailDialog,
  HOME_SECTION_IDS,
  HOME_SECTION_LABELS,
  type HomeSectionId,
} from "./shared";

/** localStorage key marking the welcome tour as seen on this device.
 * The tour shows once, right after a new user finishes account
 * setup. Finishing it, skipping it, or closing it from anywhere
 * sets this flag, so it never nags; the small "Take the tour"
 * button at the bottom of the home page runs it again on demand. */
export const WELCOME_TOUR_DONE_KEY = "co-op-mode-welcome-tour-done";

/** True when the tour has already been shown and closed on this
 * device (or the user installed from it). */
export function isWelcomeTourDone(): boolean {
  try {
    return window.localStorage.getItem(WELCOME_TOUR_DONE_KEY) !== null;
  } catch {
    return false;
  }
}

/** Marks the tour as seen, so it doesn't pop up again on this
 * device. Every close path (Done, Skip, backdrop, system back)
 * calls this, and the home-page button reopens it on demand. */
export function dismissWelcomeTour(): void {
  try {
    window.localStorage.setItem(WELCOME_TOUR_DONE_KEY, "1");
  } catch {
    // Storage unavailable; the tour just shows again next setup.
  }
}

/** One line per home section, for the tour's picker. Labels come
 * from HOME_SECTION_LABELS; the blurbs are short on purpose, so
 * fifteen cards still fit on a phone screen. */
const TOUR_SECTION_BLURBS: Record<HomeSectionId, string> = {
  "coming-up": "Your next plans, in order.",
  "dinner-week": "Suggest a dinner for a night this week, and see what is decided.",
  cravings: "Craving something, or looking for a thing? Post it here.",
  "grocery-list": "What do we need from the shop? Add it here and check it off together.",
  "tell-you-later": "Things to tell each other later, reminders to do, and good news.",
  seasonal: "Little things to savor before the season turns.",
  "collection-longterm": "The big dreams you are saving up for, together.",
  "collection-places": "Restaurants, cafés, and spots around town you want to try together.",
  "collection-date": "For the next time one of you asks, what should we do?",
  "collection-dinner": "Tonight's answer, ready before anyone gets hangry.",
  "collection-recipe": "Dishes to try together, and the hits worth repeating.",
  "cooked-together": "The dishes you have made together, and how each of you rated them.",
  "collection-craft": "Projects for a cozy afternoon at the kitchen table.",
  "pick-tonight": "Can't decide? Let the app pick from your ideas.",
  scrapbook: "The days you have already lived together, kept like polaroids.",
};

const TOUR_SECTION_EMOJI: Record<HomeSectionId, string> = {
  "coming-up": "🗓️",
  "dinner-week": "🍽️",
  cravings: "🤤",
  "grocery-list": "🛒",
  "tell-you-later": "💬",
  seasonal: SEASON_EMOJI[seasonFor(new Date())],
  "collection-longterm": "🌙",
  "collection-places": "📍",
  "collection-date": "💌",
  "collection-dinner": "🍽️",
  "collection-recipe": "🥘",
  "cooked-together": "🍳",
  "collection-craft": "🎨",
  "pick-tonight": "🎲",
  scrapbook: "📸",
};

/** The welcome tour, in the same bottom-sheet shell as the install
 * guide. Three short screens: a welcome, the "grow your space"
 * picker, and how to grow it later. Only the Done button on the
 * last screen applies the picks; Skip and every close path
 * (backdrop, system back, Escape) leave the home layout exactly
 * as it was. The picker starts with the sections already visible
 * on the home page selected, so replaying the tour shows the
 * current layout, and a brand-new user starts with everything
 * picked. */
export function WelcomeTourCard({
  initialSelected,
  onApply,
  onClose,
}: {
  initialSelected: HomeSectionId[];
  onApply: (ids: HomeSectionId[]) => void;
  onClose: () => void;
}) {
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [selected, setSelected] = useState<ReadonlySet<HomeSectionId>>(
    () => new Set(initialSelected),
  );

  // Escape closes the tour, like the other pop-outs. The close
  // itself goes through onClose, so every path marks the tour done.
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onCloseRef.current();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  function toggle(id: HomeSectionId) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  /** The picks, in default home order (not tap order), ready to
   * become the visible home sections. */
  function pickedInOrder(): HomeSectionId[] {
    return HOME_SECTION_IDS.filter((id) => selected.has(id));
  }

  function finish() {
    onApply(pickedInOrder());
    onClose();
  }

  return (
    <DetailDialog label="Welcome tour" onClose={onClose}>
      <p className="text-xs font-medium tracking-wide text-[var(--dim)]">
        Step {step} of 3
      </p>

      {step === 1 && (
        <>
          <h2 className="font-display mt-1 text-xl font-semibold leading-tight">
            Welcome to your space 🌱
          </h2>
          <p className="mt-2 text-sm leading-relaxed">
            Co-op Mode is a little shared space for you and your person.
            Plans, dates, dinners, cravings, and photos, all in one
            place.
          </p>
          <p className="mt-2 text-sm leading-relaxed text-[var(--dim)]">
            Let&apos;s grow it your way, starting with what you want to
            see first.
          </p>
          <button
            type="button"
            onClick={() => setStep(2)}
            className="mt-4 w-full rounded-full bg-[var(--accent)] px-4 py-2.5 text-base font-semibold text-white"
          >
            Grow my space
          </button>
        </>
      )}

      {step === 2 && (
        <>
          <h2 className="font-display mt-1 text-xl font-semibold leading-tight">
            How would you like to grow your space?
          </h2>
          <p className="mt-1 text-sm leading-relaxed text-[var(--dim)]">
            Pick the sections you want on your home page. You can add
            the rest later, nothing is gone for good.
          </p>

          <div className="mt-2 flex gap-4">
            <button
              type="button"
              onClick={() => setSelected(new Set(HOME_SECTION_IDS))}
              className="text-sm font-semibold text-[var(--accent)]"
            >
              Show everything
            </button>
            <button
              type="button"
              onClick={() => setSelected(new Set())}
              className="text-sm font-semibold text-[var(--accent)]"
            >
              Clear
            </button>
            <span className="ml-auto text-sm text-[var(--dim)]">
              {selected.size} picked
            </span>
          </div>

          <ul className="mt-3 space-y-2">
            {HOME_SECTION_IDS.map((id) => {
              const picked = selected.has(id);
              return (
                <li key={id}>
                  <button
                    type="button"
                    aria-pressed={picked}
                    onClick={() => toggle(id)}
                    className={`flex w-full items-start gap-3 rounded-[1rem] border p-3 text-left ${
                      picked
                        ? "border-[var(--accent)] bg-[var(--accent-soft)]"
                        : "border-[var(--border)] bg-[var(--bg)]"
                    }`}
                  >
                    <span aria-hidden className="text-xl leading-none">
                      {TOUR_SECTION_EMOJI[id]}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-sm font-semibold">
                        {HOME_SECTION_LABELS[id]}
                      </span>
                      <span className="block text-xs leading-snug text-[var(--dim)]">
                        {TOUR_SECTION_BLURBS[id]}
                      </span>
                    </span>
                    <span
                      aria-hidden
                      className={`mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full border text-sm font-bold ${
                        picked
                          ? "border-[var(--accent)] bg-[var(--accent)] text-white"
                          : "border-[var(--border)] text-transparent"
                      }`}
                    >
                      ✓
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>

          <div className="mt-4 flex gap-2">
            <button
              type="button"
              onClick={() => setStep(1)}
              className="flex-1 rounded-full border border-[var(--border)] bg-[var(--bg)] px-4 py-2.5 text-sm font-medium"
            >
              Back
            </button>
            <button
              type="button"
              onClick={() => setStep(3)}
              className="flex-1 rounded-full bg-[var(--accent)] px-4 py-2.5 text-sm font-semibold text-white"
            >
              Next
            </button>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="mt-2 w-full py-1 text-center text-sm text-[var(--dim)]"
          >
            Skip for now
          </button>
        </>
      )}

      {step === 3 && (
        <>
          <h2 className="font-display mt-1 text-xl font-semibold leading-tight">
            Grow it later, too
          </h2>
          <p className="mt-2 text-sm leading-relaxed">
            Every section has a + add button at the top for adding
            something new.
          </p>
          <p className="mt-2 text-sm leading-relaxed">
            And Edit layout lets you show, hide, or reorder sections
            any time, so your space can change as you do. Sections you
            leave out wait in Hidden sections at the bottom of your
            home page.
          </p>
          <div className="mt-4 flex gap-2">
            <button
              type="button"
              onClick={() => setStep(2)}
              className="flex-1 rounded-full border border-[var(--border)] bg-[var(--bg)] px-4 py-2.5 text-sm font-medium"
            >
              Back
            </button>
            <button
              type="button"
              onClick={finish}
              className="flex-1 rounded-full bg-[var(--accent)] px-4 py-2.5 text-sm font-semibold text-white"
            >
              Done
            </button>
          </div>
        </>
      )}
    </DetailDialog>
  );
}
