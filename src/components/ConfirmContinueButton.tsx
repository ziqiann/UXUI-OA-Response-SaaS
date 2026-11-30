// Shared "Confirm & Continue" / "Done" button, used at the bottom of every step page.
//
// Daai's feedback (2026-11-30): a grayed-out disabled button gives no feedback when clicked — the attorney
// has no way to find out what's still missing. A plain HTML `disabled` button doesn't even fire onClick, so
// there's nowhere to hook an explanation. Fix: never set the DOM `disabled` attribute for "blocked" (only for
// `busy`, mid-submit) — it LOOKS disabled (dimmed, not-allowed cursor) via style alone, but a click while
// blocked is caught in onClick and shows blockedReason instead of silently doing nothing.
import { useState } from "react";

export function ConfirmContinueButton({
  onClick,
  busy,
  blockedReason,
  label = "Confirm & Continue →",
  busyLabel = "Submitting…",
}: {
  onClick: () => void;
  busy: boolean;
  // Why the attorney can't continue yet, in plain language (e.g. "Resolve the issues flagged above first") —
  // null/undefined means nothing is blocking.
  blockedReason?: string | null;
  label?: string;
  busyLabel?: string;
}) {
  const [showReason, setShowReason] = useState(false);
  const blocked = !!blockedReason;

  return (
    <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-end", gap: 6 }}>
      <button
        onClick={() => {
          if (blocked) {
            setShowReason(true);
            return;
          }
          setShowReason(false);
          onClick();
        }}
        disabled={busy}
        aria-disabled={blocked}
        style={{
          padding: "10px 20px",
          fontWeight: 600,
          opacity: blocked ? 0.5 : 1,
          cursor: blocked ? "not-allowed" : busy ? "default" : "pointer",
        }}
      >
        {busy ? busyLabel : label}
      </button>
      {showReason && blocked && (
        <p style={{ color: "var(--red)", fontSize: 12.5, margin: 0, maxWidth: 420, textAlign: "right", lineHeight: 1.5 }}>
          {blockedReason}
        </p>
      )}
    </div>
  );
}
