"use client";

import { useState } from "react";
import type { Feedback, FeedbackKind } from "@/lib/types";
import { DetailDialog } from "./shared";

/** Short browser/OS label attached to each piece of feedback, e.g.
 * "iPhone · Safari". Shown to the sender under "Info that will be
 * sent", and to the admin on each card. */
export function deviceLabel(): string {
  if (typeof window === "undefined") return "";
  const ua = window.navigator.userAgent;
  const os =
    /iPad/.test(ua) ||
    (window.navigator.platform === "MacIntel" &&
      window.navigator.maxTouchPoints > 1)
      ? "iPad"
      : /iPhone|iPod/.test(ua)
        ? "iPhone"
        : /Android/.test(ua)
          ? "Android"
          : /Windows/.test(ua)
            ? "Windows"
            : /Macintosh/.test(ua)
              ? "Mac"
              : /Linux/.test(ua)
                ? "Linux"
                : "Unknown device";
  const browser = /CriOS/.test(ua)
    ? "Chrome"
    : /FxiOS/.test(ua)
      ? "Firefox"
      : /EdgiOS/.test(ua)
        ? "Edge"
        : /Edg\//.test(ua)
          ? "Edge"
          : /Chrome\//.test(ua)
            ? "Chrome"
            : /Firefox\//.test(ua)
              ? "Firefox"
              : /Safari\//.test(ua)
                ? "Safari"
                : "Browser";
  return `${os} · ${browser}`;
}

const KIND_META: Record<
  FeedbackKind,
  { chip: string; color: string; soft: string }
> = {
  like: {
    chip: "💛 Something I liked",
    color: "var(--gold)",
    soft: "var(--gold-soft)",
  },
  feature: {
    chip: "💡 Feature request",
    color: "var(--sky)",
    soft: "var(--sky-soft)",
  },
  bug: {
    chip: "🐞 Something isn't working",
    color: "var(--rose)",
    soft: "var(--rose-soft)",
  },
};

const MAX_MESSAGE_LENGTH = 1000;

/** The feedback form, in the same bottom-sheet shell as the invite
 * card. Three kind pills, a message box capped at 1000 characters
 * with a count, and the device label shown under "Info that will
 * be sent" — mirroring the Bark Park Buddies feedback screen.
 * After a successful submit the form is replaced by a thanks state.
 * Open to any signed-in user, including spaceless accounts. */
export function FeedbackFormCard({
  submittedBy,
  onSubmit,
  onClose,
}: {
  /** The name the feedback is sent as (the signed-in person's
   * display name, or their email when they haven't picked one). */
  submittedBy: string | null;
  onSubmit: (args: {
    kind: FeedbackKind;
    message: string;
    deviceInfo: string;
  }) => Promise<void>;
  onClose: () => void;
}) {
  const [kind, setKind] = useState<FeedbackKind>("like");
  const [message, setMessage] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const [sent, setSent] = useState(false);
  const [label] = useState(deviceLabel);

  const trimmed = message.trim();
  const canSend = trimmed.length > 0 && !sending;

  async function send() {
    if (!canSend) return;
    setSending(true);
    setError("");
    try {
      await onSubmit({ kind, message, deviceInfo: label });
      setSent(true);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "That didn't send. Please try again.",
      );
    } finally {
      setSending(false);
    }
  }

  return (
    <DetailDialog label="Send feedback" onClose={onClose}>
      {sent ? (
        <>
          <h2 className="font-display text-xl font-semibold leading-tight">
            Thanks for your feedback!
          </h2>
          <p className="mt-1 text-sm text-[var(--dim)]">
            It&apos;s in the queue — the admin reads every note.
          </p>
          <button
            type="button"
            onClick={onClose}
            className="mt-4 w-full rounded-full bg-[var(--accent)] px-4 py-2.5 text-base font-semibold text-white"
          >
            Done
          </button>
        </>
      ) : (
        <>
          <h2 className="font-display text-xl font-semibold leading-tight">
            Send feedback
          </h2>
          <p className="mt-0.5 text-sm text-[var(--dim)]">
            Something you liked, an idea, or something that isn&apos;t
            working — it goes straight to the person who builds the app.
          </p>

          <div
            className="mt-4 flex flex-wrap gap-2"
            role="group"
            aria-label="What kind of feedback is this?"
          >
            {(Object.keys(KIND_META) as FeedbackKind[]).map((k) => (
              <button
                key={k}
                type="button"
                aria-pressed={kind === k}
                onClick={() => setKind(k)}
                className={`rounded-full px-3.5 py-1.5 text-sm font-semibold ${
                  kind === k
                    ? "text-white shadow-sm"
                    : "border border-[var(--border)] bg-[var(--bg)]"
                }`}
                style={
                  kind === k
                    ? { background: KIND_META[k].color }
                    : undefined
                }
              >
                {KIND_META[k].chip}
              </button>
            ))}
          </div>

          <label className="mt-4 block text-sm font-semibold" htmlFor="feedback-message">
            What&apos;s on your mind?
          </label>
          <textarea
            id="feedback-message"
            value={message}
            maxLength={MAX_MESSAGE_LENGTH}
            rows={5}
            onChange={(e) => setMessage(e.target.value)}
            placeholder="Tell us what happened, or what you'd love to see…"
            className="mt-1 w-full rounded-[var(--radius)] border border-[var(--border)] bg-[var(--bg)] p-3 text-sm leading-relaxed"
          />
          <p className="mt-1 text-right text-xs text-[var(--dim)]">
            {message.length}/{MAX_MESSAGE_LENGTH}
          </p>

          <p className="mt-2 text-sm text-[var(--dim)]">
            Info that will be sent: {label || "this device"}
            {submittedBy ? ` · as ${submittedBy}` : ""}
          </p>

          {error && (
            <p className="mt-2 text-sm text-[var(--rose)]">{error}</p>
          )}

          <button
            type="button"
            disabled={!canSend}
            onClick={() => void send()}
            className="mt-3 w-full rounded-full bg-[var(--accent)] px-4 py-2.5 text-base font-semibold text-white disabled:opacity-40"
          >
            {sending ? "Sending…" : "Send feedback"}
          </button>
          <button
            type="button"
            onClick={onClose}
            className="mt-2 w-full rounded-full border border-[var(--border)] bg-[var(--bg)] px-4 py-2 text-sm font-medium"
          >
            Not now
          </button>
        </>
      )}
    </DetailDialog>
  );
}

/** "5m ago" / "2h ago" / "3d ago" for a feedback card, falling back
 * to a short date for older rows. */
function relativeTime(iso: string): string {
  const t = new Date(iso).getTime();
  if (Number.isNaN(t)) return iso;
  const diff = Date.now() - t;
  if (diff < 60_000) return "just now";
  const mins = Math.floor(diff / 60_000);
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  if (days < 7) return `${days}d ago`;
  return new Date(t).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

type AdminFilter = "all" | FeedbackKind | "unresolved";

const FILTERS: Array<{ key: AdminFilter; label: string }> = [
  { key: "all", label: "All" },
  { key: "like", label: "Likes" },
  { key: "feature", label: "Feature requests" },
  { key: "bug", label: "Bugs" },
  { key: "unresolved", label: "Unresolved" },
];

/** The admin dashboard body: the feedback queue from every space,
 * newest first, mirroring the Bark Park Buddies admin Feedback tab.
 * Filter pills, a kind badge and relative time per card, who
 * submitted it and from which space, a "Mark resolved" toggle
 * (resolved cards dim), and a two-tap delete. Rendered only for
 * admins — the parent gates both the button and this view, and only
 * loads the list when the signed-in user's role is 'admin'. */
export function AdminDashboard({
  items,
  loading,
  error,
  totalUsers,
  onToggleResolved,
  onDelete,
  onRefresh,
}: {
  items: Feedback[];
  loading: boolean;
  error: string;
  /** Total registered accounts, or null when unknown (migration
   * 0019 not run yet) — rendered as "—". */
  totalUsers: number | null;
  onToggleResolved: (id: string, resolved: boolean) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
  onRefresh: () => void;
}) {
  const [filter, setFilter] = useState<AdminFilter>("all");
  const [confirmingDelete, setConfirmingDelete] = useState<string | null>(
    null,
  );
  const [pendingId, setPendingId] = useState<string | null>(null);

  const visible = items.filter((f) =>
    filter === "all"
      ? true
      : filter === "unresolved"
        ? !f.is_resolved
        : f.kind === filter,
  );
  const countFor = (key: AdminFilter): number =>
    key === "all"
      ? items.length
      : key === "unresolved"
        ? items.filter((f) => !f.is_resolved).length
        : items.filter((f) => f.kind === key).length;

  async function toggleResolved(item: Feedback) {
    if (pendingId) return;
    setPendingId(item.id);
    try {
      await onToggleResolved(item.id, !item.is_resolved);
    } finally {
      setPendingId(null);
    }
  }

  async function remove(item: Feedback) {
    if (pendingId) return;
    setPendingId(item.id);
    try {
      await onDelete(item.id);
      setConfirmingDelete(null);
    } finally {
      setPendingId(null);
    }
  }

  return (
    <section className="mt-4">
      <div className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-4 shadow-sm">
        <p className="text-sm font-semibold text-[var(--dim)]">
          👥 Total users
        </p>
        <p className="font-display mt-1 text-3xl font-semibold leading-tight">
          {totalUsers ?? "—"}
        </p>
        <p className="mt-1 text-xs text-[var(--dim)]">
          Every registered account, including accounts that never
          finished setup.
        </p>
      </div>

      <div
        className="mt-4 flex flex-wrap gap-2"
        role="group"
        aria-label="Filter feedback"
      >
        {FILTERS.map((f) => (
          <button
            key={f.key}
            type="button"
            aria-pressed={filter === f.key}
            onClick={() => setFilter(f.key)}
            className={`rounded-full px-3.5 py-1.5 text-sm font-semibold ${
              filter === f.key
                ? "bg-[var(--accent)] text-white shadow-sm"
                : "border border-[var(--border)] bg-[var(--surface)]"
            }`}
          >
            {f.label} ({countFor(f.key)})
          </button>
        ))}
        <span className="flex-1" />
        <button
          type="button"
          onClick={onRefresh}
          disabled={loading}
          className="rounded-full border border-[var(--border)] bg-[var(--surface)] px-3.5 py-1.5 text-sm font-semibold disabled:opacity-40"
        >
          ↻ Refresh
        </button>
      </div>

      {error && (
        <p className="mt-3 text-sm text-[var(--rose)]">{error}</p>
      )}

      {loading ? (
        <p className="mt-4 text-sm text-[var(--dim)]">Loading feedback…</p>
      ) : visible.length === 0 ? (
        <p className="mt-4 rounded-[var(--radius)] border border-dashed border-[var(--border)] bg-[var(--surface)] p-4 text-sm text-[var(--dim)]">
          {items.length === 0
            ? "No feedback yet — when someone sends some, it'll show up here."
            : "Nothing matches this filter."}
        </p>
      ) : (
        <ul className="mt-4 space-y-3">
          {visible.map((item) => {
            const meta = KIND_META[item.kind];
            const who = item.submitted_by ?? "Someone";
            const where = item.space_name ?? "No space";
            return (
              <li
                key={item.id}
                className={`rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-4 shadow-sm ${
                  item.is_resolved ? "opacity-60" : ""
                }`}
              >
                <div className="flex flex-wrap items-center gap-2">
                  <span
                    className="rounded-full px-2.5 py-0.5 text-xs font-semibold text-white"
                    style={{ background: meta.color }}
                  >
                    {meta.chip}
                  </span>
                  <span className="text-xs text-[var(--dim)]">
                    {relativeTime(item.created_at)}
                  </span>
                  {item.is_resolved && (
                    <span className="rounded-full bg-[var(--sage-soft)] px-2.5 py-0.5 text-xs font-semibold text-[var(--sage)]">
                      ✓ Resolved
                    </span>
                  )}
                </div>
                <p className="mt-2 whitespace-pre-wrap text-sm leading-relaxed">
                  {item.message}
                </p>
                <p className="mt-2 text-xs text-[var(--dim)]">
                  {who} · {where}
                  {item.device_info ? ` · ${item.device_info}` : ""}
                </p>
                <div className="mt-3 flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={pendingId === item.id}
                    onClick={() => void toggleResolved(item)}
                    className="rounded-full border border-[var(--border)] bg-[var(--bg)] px-3 py-1.5 text-sm font-semibold disabled:opacity-40"
                  >
                    {item.is_resolved ? "Reopen" : "✓ Mark resolved"}
                  </button>
                  {confirmingDelete === item.id ? (
                    <>
                      <button
                        type="button"
                        disabled={pendingId === item.id}
                        onClick={() => void remove(item)}
                        className="rounded-full bg-[var(--rose)] px-3 py-1.5 text-sm font-semibold text-white disabled:opacity-40"
                      >
                        Yes, delete it
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmingDelete(null)}
                        className="rounded-full border border-[var(--border)] bg-[var(--bg)] px-3 py-1.5 text-sm font-semibold"
                      >
                        Keep it
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmingDelete(item.id)}
                      className="rounded-full border border-[var(--border)] bg-[var(--bg)] px-3 py-1.5 text-sm font-semibold"
                    >
                      Delete
                    </button>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
