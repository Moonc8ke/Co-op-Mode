"use client";

import { useEffect, useState } from "react";
import { DetailDialog } from "./shared";

/** localStorage key marking the install guide as seen on this device.
 * The guide shows once, right after a new user finishes account
 * setup. Dismissing it (or installing) sets this flag, so it never
 * nags; the small "Install the app" button at the bottom of the home
 * page is the way back to it. */
export const INSTALL_GUIDE_DISMISSED_KEY =
  "co-op-mode-install-guide-dismissed";

/** The browser's install prompt event. Not in lib.dom yet, so the
 * shape is declared here: prompt() shows the native install sheet,
 * and userChoice settles with whether they went through with it. */
export interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed"; platform: string }>;
}

/** True when the app is already running installed (standalone), so
 * the guide and the install button should never appear. */
export function isAppInstalled(): boolean {
  if (typeof window === "undefined") return false;
  if (window.matchMedia("(display-mode: standalone)").matches) return true;
  return (
    (window.navigator as Navigator & { standalone?: boolean }).standalone ===
    true
  );
}

/** True when the guide has already been shown and dismissed on this
 * device (or the user installed from it). */
export function isInstallGuideDismissed(): boolean {
  try {
    return window.localStorage.getItem(INSTALL_GUIDE_DISMISSED_KEY) !== null;
  } catch {
    return false;
  }
}

/** Marks the guide as seen, so it doesn't pop up again on this
 * device. Every close path (button, backdrop, system back) calls
 * this — the home-page button reopens it on demand. */
export function dismissInstallGuide(): void {
  try {
    window.localStorage.setItem(INSTALL_GUIDE_DISMISSED_KEY, "1");
  } catch {
    // Storage unavailable; the guide just shows again next setup.
  }
}

/**
 * Capture the browser's install prompt as early as possible, and
 * remember whether the app is installed. Mount this once in
 * CouplesApp: the event usually fires shortly after load, before
 * the guide itself ever opens, so a hook inside the card alone
 * would miss it. preventDefault() holds back Chrome's own
 * mini-infobar — the guide (and the "Install the app" button) is
 * the install path now.
 */
export function useInstallPrompt(): {
  installEvent: BeforeInstallPromptEvent | null;
  installed: boolean;
} {
  const [installEvent, setInstallEvent] =
    useState<BeforeInstallPromptEvent | null>(null);
  const [installed, setInstalled] = useState(false);

  useEffect(() => {
    if (isAppInstalled()) setInstalled(true);
    const onBeforeInstall = (e: Event) => {
      e.preventDefault();
      setInstallEvent(e as BeforeInstallPromptEvent);
    };
    const onInstalled = () => {
      setInstalled(true);
      setInstallEvent(null);
    };
    window.addEventListener("beforeinstallprompt", onBeforeInstall);
    window.addEventListener("appinstalled", onInstalled);
    return () => {
      window.removeEventListener("beforeinstallprompt", onBeforeInstall);
      window.removeEventListener("appinstalled", onInstalled);
    };
  }, []);

  return { installEvent, installed };
}

type Platform = "ios" | "android" | "desktop" | "other";

function detectPlatform(): Platform {
  if (typeof window === "undefined") return "other";
  const ua = window.navigator.userAgent;
  const isIOS =
    /iPad|iPhone|iPod/.test(ua) ||
    (window.navigator.platform === "MacIntel" &&
      window.navigator.maxTouchPoints > 1);
  if (isIOS) return "ios";
  if (/Android/.test(ua)) return "android";
  if (/Windows|Macintosh|Linux/.test(ua)) return "desktop";
  return "other";
}

/** True when this iOS browser is Safari itself. Installing from
 * Chrome, Firefox, or Edge on iPhone doesn't work — Safari only. */
function isIOSSafari(): boolean {
  if (typeof window === "undefined") return false;
  const ua = window.navigator.userAgent;
  return /Safari/.test(ua) && !/CriOS|FxiOS|EdgiOS/.test(ua);
}

function Steps({ children }: { children: React.ReactNode }) {
  return (
    <ol className="mt-3 list-decimal space-y-1.5 pl-5 text-sm leading-relaxed">
      {children}
    </ol>
  );
}

/** The install guide pop-up, in the same bottom-sheet shell as the
 * invite card. Shows one-tap install when the browser offered its
 * prompt, and the manual steps for the user's platform otherwise.
 * Closing it (button, backdrop, or system back) marks it dismissed
 * — see dismissInstallGuide in CouplesApp. */
export function InstallGuideCard({
  installEvent,
  onClose,
}: {
  installEvent: BeforeInstallPromptEvent | null;
  onClose: () => void;
}) {
  const [platform] = useState<Platform>(detectPlatform);
  const [promptDeclined, setPromptDeclined] = useState(false);
  const [installing, setInstalling] = useState(false);

  // The native install button only makes sense while the captured
  // prompt is still unused. If they said no to the native sheet,
  // fall through to the manual steps instead of asking again.
  const showInstallButton = installEvent !== null && !promptDeclined;

  async function installNow() {
    if (!installEvent) return;
    setInstalling(true);
    try {
      await installEvent.prompt();
      const choice = await installEvent.userChoice;
      if (choice.outcome === "accepted") {
        onClose();
      } else {
        setPromptDeclined(true);
      }
    } catch {
      setPromptDeclined(true);
    } finally {
      setInstalling(false);
    }
  }

  return (
    <DetailDialog label="Install Co-op Mode" onClose={onClose}>
      <h2 className="font-display text-xl font-semibold leading-tight">
        Put Co-op Mode on your home screen
      </h2>
      <p className="mt-0.5 text-sm text-[var(--dim)]">
        Your space is ready. Installed, it opens like a real app — one
        tap away, full screen, no browser bar in the way.
      </p>

      {showInstallButton && (
        <>
          <button
            type="button"
            disabled={installing}
            onClick={() => void installNow()}
            className="mt-4 w-full rounded-full bg-[var(--accent)] px-4 py-2.5 text-base font-semibold text-white disabled:opacity-40"
          >
            {installing ? "Installing…" : "Install Co-op Mode"}
          </button>
          <p className="mt-2 text-sm text-[var(--dim)]">
            Or add it by hand — the steps are just below.
          </p>
        </>
      )}

      {platform === "ios" && (
        <>
          <Steps>
            <li>
              Tap the Share button — the square with an arrow pointing
              up — in Safari&apos;s toolbar.
            </li>
            <li>
              Scroll down and tap &ldquo;Add to Home Screen&rdquo;.
            </li>
            <li>
              Tap &ldquo;Add&rdquo;. Co-op Mode shows up on your home screen
              like a real app.
            </li>
          </Steps>
          {!isIOSSafari() && (
            <p className="mt-2 text-sm text-[var(--dim)]">
              Installing only works from Safari on iPhone — open this
              page in Safari first, then follow the steps above.
            </p>
          )}
        </>
      )}

      {platform === "android" && (
        <Steps>
          <li>
            Tap the ⋮ menu in the top-right corner of Chrome.
          </li>
          <li>
            Tap &ldquo;Install app&rdquo; — or &ldquo;Add to Home Screen&rdquo; if
            that&apos;s what you see.
          </li>
        </Steps>
      )}

      {platform === "desktop" && (
        <Steps>
          <li>
            Look for the install icon in the address bar — or open the
            browser menu (⋮) and choose &ldquo;Install Co-op Mode&rdquo;.
          </li>
          <li>Confirm, and it lands on your desktop like a real app.</li>
        </Steps>
      )}

      {platform === "other" && (
        <p className="mt-3 text-sm leading-relaxed">
          Open your browser&apos;s menu and look for &ldquo;Install app&rdquo; or
          &ldquo;Add to Home Screen&rdquo;.
        </p>
      )}

      <button
        type="button"
        onClick={onClose}
        className="mt-4 w-full rounded-full border border-[var(--border)] bg-[var(--bg)] px-4 py-2 text-sm font-medium"
      >
        Not now
      </button>
    </DetailDialog>
  );
}
