// Shared, single notification mechanism for "something just happened" — added 2026-12-06 per Daai's UX
// review request: every step page previously showed its own ad hoc inline red <p> for errors (different
// position/style on every page, easy to miss if it renders below the fold). This doesn't remove those
// inline messages (several still carry page-specific context, e.g. "which export failed"), it ADDS one
// consistent, impossible-to-miss toast alongside every setXError(...) call, so the user always gets the
// same visual signal regardless of which page they're on or how far they've scrolled.
import { createContext, useCallback, useContext, useRef, useState, type ReactNode } from "react";
import { CheckCircleIcon, CancelIcon, WarningIcon } from "./Icons";

export type ToastTone = "error" | "success" | "info";

interface ToastItem {
  id: number;
  message: string;
  tone: ToastTone;
}

interface ToastContextValue {
  showToast: (message: string, tone?: ToastTone) => void;
}

const ToastContext = createContext<ToastContextValue | null>(null);

const TONE_STYLE: Record<ToastTone, { bg: string; fg: string; border: string; Icon: typeof CheckCircleIcon }> = {
  error: { bg: "var(--red-soft)", fg: "var(--red)", border: "var(--red)", Icon: CancelIcon },
  success: { bg: "var(--green-soft)", fg: "var(--green)", border: "var(--green)", Icon: CheckCircleIcon },
  info: { bg: "var(--blue-soft)", fg: "var(--blue)", border: "var(--blue)", Icon: WarningIcon },
};

const AUTO_DISMISS_MS = 6000;

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const nextId = useRef(0);

  const dismiss = useCallback((id: number) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const showToast = useCallback(
    (message: string, tone: ToastTone = "error") => {
      const id = nextId.current++;
      setToasts((prev) => [...prev, { id, message, tone }]);
      setTimeout(() => dismiss(id), AUTO_DISMISS_MS);
    },
    [dismiss]
  );

  return (
    <ToastContext.Provider value={{ showToast }}>
      {children}
      <div
        style={{
          position: "fixed",
          right: 20,
          bottom: 20,
          zIndex: 1000,
          display: "flex",
          flexDirection: "column",
          gap: 8,
          maxWidth: 420,
        }}
      >
        {toasts.map((t) => {
          const style = TONE_STYLE[t.tone];
          return (
            <div
              key={t.id}
              role="alert"
              style={{
                display: "flex",
                alignItems: "flex-start",
                gap: 10,
                padding: "10px 12px",
                borderRadius: 8,
                background: style.bg,
                border: `1px solid ${style.border}`,
                color: style.fg,
                fontSize: 13,
                boxShadow: "0 4px 16px rgba(0,0,0,0.12)",
              }}
            >
              <style.Icon size={16} />
              <span style={{ flex: 1, lineHeight: 1.5 }}>{t.message}</span>
              <button
                type="button"
                onClick={() => dismiss(t.id)}
                aria-label="Dismiss"
                style={{
                  background: "none",
                  border: "none",
                  color: "inherit",
                  cursor: "pointer",
                  fontSize: 15,
                  lineHeight: 1,
                  padding: 0,
                  opacity: 0.7,
                }}
              >
                ×
              </button>
            </div>
          );
        })}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast(): ToastContextValue {
  const ctx = useContext(ToastContext);
  if (!ctx) throw new Error("useToast must be used inside <ToastProvider>");
  return ctx;
}
