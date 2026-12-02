"use client";

import { useEffect, useState } from "react";
import type { CSSProperties } from "react";
import { seasonFor } from "@/lib/seasons";

/** December touch: a gentle snowfall and a few twinkling lights on
 * the home page, winter only. The app's season is calendar-month
 * based (seasonFor in lib/seasons), so winter starts Dec 1 and runs
 * through Feb — the overlay simply isn't there the rest of the year.
 * The snow is a short hello, not a permanent storm: it fades out
 * about 15 seconds after the page opens, so it never distracts from
 * using the app. The lights keep twinkling. Coming back to home
 * starts a fresh 15 seconds of snow. CSS-only flakes (small pixel
 * squares, Stardew style) and dots, in a fixed overlay that never
 * takes taps (pointer-events: none) and sits under the dialogs
 * (z-30 vs their z-50). Under reduced motion the whole overlay is
 * hidden by globals.css. */

// A fixed flake set, so the layout is stable across re-renders:
// left position, fall duration, start delay (negative = already
// falling when the page opens), size, sideways drift, opacity.
const FLAKES: {
  left: number;
  duration: number;
  delay: number;
  size: number;
  drift: number;
  opacity: number;
}[] = [
  { left: 3, duration: 13, delay: -2, size: 7, drift: 14, opacity: 0.85 },
  { left: 9, duration: 16, delay: -11, size: 5, drift: -12, opacity: 0.6 },
  { left: 15, duration: 11, delay: -6, size: 8, drift: 18, opacity: 0.9 },
  { left: 22, duration: 14, delay: -1, size: 6, drift: -16, opacity: 0.7 },
  { left: 29, duration: 17, delay: -13, size: 5, drift: 10, opacity: 0.55 },
  { left: 36, duration: 12, delay: -4, size: 9, drift: -10, opacity: 0.85 },
  { left: 43, duration: 15, delay: -9, size: 6, drift: 16, opacity: 0.65 },
  { left: 51, duration: 10, delay: -3, size: 7, drift: -14, opacity: 0.8 },
  { left: 58, duration: 14, delay: -14, size: 5, drift: 12, opacity: 0.6 },
  { left: 65, duration: 12, delay: -7, size: 8, drift: -18, opacity: 0.9 },
  { left: 72, duration: 16, delay: -2, size: 6, drift: 14, opacity: 0.7 },
  { left: 80, duration: 11, delay: -10, size: 7, drift: -12, opacity: 0.85 },
  { left: 88, duration: 15, delay: -5, size: 5, drift: 10, opacity: 0.6 },
  { left: 95, duration: 13, delay: -12, size: 8, drift: -16, opacity: 0.8 },
];

// A few warm lights strung across the top of the page, twinkling on
// staggered delays.
const LIGHTS: { left: number; delay: number; color: string }[] = [
  { left: 6, delay: 0, color: "var(--gold)" },
  { left: 16, delay: 0.4, color: "#ff776a" },
  { left: 27, delay: 0.9, color: "var(--sage)" },
  { left: 38, delay: 0.2, color: "var(--plum)" },
  { left: 49, delay: 1.2, color: "var(--gold)" },
  { left: 60, delay: 0.6, color: "#ff776a" },
  { left: 71, delay: 1.4, color: "var(--sage)" },
  { left: 82, delay: 0.3, color: "var(--plum)" },
  { left: 92, delay: 0.8, color: "var(--gold)" },
  { left: 97, delay: 1.1, color: "#ff776a" },
];

export default function WinterCheer() {
  // The snow fades out ~15s after the home page opens, then unmounts
  // once the 2s fade finishes. The lights stay. A fresh visit to home
  // remounts this component and starts a fresh 15 seconds of snow.
  const [snowFading, setSnowFading] = useState(false);
  const [snowGone, setSnowGone] = useState(false);
  useEffect(() => {
    const fade = setTimeout(() => setSnowFading(true), 15000);
    const gone = setTimeout(() => setSnowGone(true), 17000);
    return () => {
      clearTimeout(fade);
      clearTimeout(gone);
    };
  }, []);
  if (seasonFor(new Date()) !== "Winter") return null;
  return (
    <div className="winter-cheer" aria-hidden="true">
      {!snowGone && (
        <span
          style={{
            opacity: snowFading ? 0 : 1,
            transition: "opacity 2s ease",
          }}
        >
          {FLAKES.map((f, i) => (
            <span
              key={i}
              className="winter-flake"
              style={
                {
                  left: `${f.left}%`,
                  width: f.size,
                  height: f.size,
                  opacity: f.opacity,
                  animationDuration: `${f.duration}s`,
                  animationDelay: `${f.delay}s`,
                  "--drift": `${f.drift}px`,
                } as CSSProperties
              }
            />
          ))}
        </span>
      )}
      {LIGHTS.map((l, i) => (
        <span
          key={i}
          className="winter-light"
          style={{
            left: `${l.left}%`,
            background: l.color,
            boxShadow: `0 0 8px 2px ${l.color}`,
            animationDelay: `${l.delay}s`,
          }}
        />
      ))}
    </div>
  );
}
