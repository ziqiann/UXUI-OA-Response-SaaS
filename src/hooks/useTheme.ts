// Manual light/dark override, added 2026-12-06 per Daai's UX review request. tokens.css (see its own header
// comment) already does everything via CSS light-dark() driven by the `color-scheme` property, which by
// default is `color-scheme: light dark` on :root — the browser picks a side purely from
// prefers-color-scheme, with no manual override. Per the light-dark() spec, light-dark() resolves against
// the USED value of `color-scheme` on the nearest ancestor that sets it, so forcing
// document.documentElement.style.colorScheme to exactly "light" or "dark" (instead of "light dark") makes
// every existing light-dark() token resolve to that side, overriding the OS preference — no change needed
// to tokens.css itself. "system" clears the inline override, handing color-scheme back to the :root rule's
// "light dark" default.
//
// NOTE: only affects browsers with light-dark() support (Baseline since 2024-05-13). tokens.css's older-
// browser fallback (the @supports not (...) block) is driven purely by prefers-color-scheme and has no
// manual-override path — an older browser keeps following the OS setting regardless of this toggle. Not
// fixing that here: light-dark() is now solidly Baseline, and duplicating the fallback block's logic for a
// toggle that very few users would ever exercise isn't worth the upkeep.
import { useCallback, useEffect, useState } from "react";

export type ThemePreference = "system" | "light" | "dark";

const STORAGE_KEY = "claimshield:theme";

function readStored(): ThemePreference {
  try {
    const v = localStorage.getItem(STORAGE_KEY);
    return v === "light" || v === "dark" ? v : "system";
  } catch {
    return "system";
  }
}

function apply(pref: ThemePreference) {
  document.documentElement.style.colorScheme = pref === "system" ? "light dark" : pref;
}

export function useTheme(): [ThemePreference, (pref: ThemePreference) => void] {
  const [pref, setPref] = useState<ThemePreference>(() => {
    const stored = readStored();
    apply(stored);
    return stored;
  });

  useEffect(() => {
    apply(pref);
  }, [pref]);

  const setTheme = useCallback((next: ThemePreference) => {
    setPref(next);
    try {
      localStorage.setItem(STORAGE_KEY, next);
    } catch {
      // Private window / blocked storage — the toggle still works for this tab, just doesn't persist.
    }
  }, []);

  return [pref, setTheme];
}
