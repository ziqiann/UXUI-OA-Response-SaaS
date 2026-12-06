// Shared "has this page got edits that aren't saved yet" flag, added 2026-12-06 per Daai's UX review
// request. Any page with free-text edits (currently Step4's claim text, Step5's argument text, Step6's
// document/summary text — Step1/2/3 are confirm-only, nothing to lose there) reports its own dirty state
// here via useReportUnsavedChanges(isDirty). Two things consume it:
//   1. This provider's own window.beforeunload listener — covers closing the tab / reloading / typing a
//      new URL, which no in-app code can intercept.
//   2. useGuardedNavigate() — covers in-app navigation this app actually controls (AppHeader's "Cases"
//      link, a completed StepStepper item, ReadOnlyBanner's link): asks window.confirm() first instead of
//      silently discarding the edit.
// NOT covered: the browser's own back/forward buttons when BrowserRouter (not a data router) is in use —
// react-router's useBlocker needs a data router (createBrowserRouter), which this app doesn't use. Flagged
// here rather than silently pretended to be handled; beforeunload still catches the "close the tab" case.
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { useNavigate, type NavigateOptions, type To } from "react-router-dom";

interface UnsavedChangesContextValue {
  isDirty: boolean;
  setDirty: (dirty: boolean) => void;
  // Returns true if navigation should proceed (not dirty, or the user confirmed leaving).
  confirmLeave: () => boolean;
}

const UnsavedChangesContext = createContext<UnsavedChangesContextValue | null>(null);

export function UnsavedChangesProvider({ children }: { children: ReactNode }) {
  const [isDirty, setIsDirty] = useState(false);
  const isDirtyRef = useRef(isDirty);
  useEffect(() => {
    isDirtyRef.current = isDirty;
  }, [isDirty]);

  useEffect(() => {
    function onBeforeUnload(e: BeforeUnloadEvent) {
      if (!isDirtyRef.current) return;
      e.preventDefault();
      // Chrome ignores a custom returnValue string and shows its own generic text, but setting it is
      // still what triggers the native prompt at all in every browser that supports this event.
      e.returnValue = "";
    }
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, []);

  const confirmLeave = useCallback(() => {
    if (!isDirtyRef.current) return true;
    return window.confirm("You have unsaved changes on this page. Leave without saving?");
  }, []);

  return (
    <UnsavedChangesContext.Provider value={{ isDirty, setDirty: setIsDirty, confirmLeave }}>
      {children}
    </UnsavedChangesContext.Provider>
  );
}

function useUnsavedChangesContext(): UnsavedChangesContextValue {
  const ctx = useContext(UnsavedChangesContext);
  if (!ctx) throw new Error("useUnsavedChanges* must be used inside <UnsavedChangesProvider>");
  return ctx;
}

// Call from a page with editable state: useReportUnsavedChanges(isDocEdited || isSummaryEdited). Clears
// itself on unmount so navigating away (including the guarded path below, once confirmed) never leaves a
// stale "dirty" flag blocking the NEXT page.
export function useReportUnsavedChanges(dirty: boolean) {
  const { setDirty } = useUnsavedChangesContext();
  useEffect(() => {
    setDirty(dirty);
  }, [dirty, setDirty]);
  useEffect(() => () => setDirty(false), [setDirty]);
}

// Drop-in replacement for react-router's useNavigate() that asks first when the current page is dirty.
export function useGuardedNavigate() {
  const navigate = useNavigate();
  const { confirmLeave } = useUnsavedChangesContext();
  return useCallback(
    (to: To | number, options?: NavigateOptions) => {
      if (!confirmLeave()) return;
      if (typeof to === "number") navigate(to);
      else navigate(to, options);
    },
    [navigate, confirmLeave]
  );
}

// For components that need the raw confirm (e.g. an onClick that isn't a navigate call, or a plain <a>/
// <Link> it wants to intercept) without pulling in useNavigate.
export function useConfirmLeave() {
  return useUnsavedChangesContext().confirmLeave;
}
