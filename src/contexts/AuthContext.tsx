// Real sign-in, added 2026-12-17 replacing SignInPage's old fake `navigate("/cases")` placeholder,
// now that the backend has Identity Platform wired up (README's "Signing in" section — see
// src/firebase.ts for the project config and why). onAuthStateChanged is the one source of truth
// for "is someone signed in right now" — not something this app tracks/refreshes itself (the
// Firebase SDK refreshes ID tokens on its own; see api/client.ts's getAuthToken()).
//
// Also fetches GET /v1/me right after a user shows up, because tenant assignment is a separate step
// from sign-in here (README: user creation via idp-user.sh doesn't set a tenant by itself — "a user
// without a tenant can sign in but GET /v1/me shows tenant_id: null and every other route 403s").
// RequireAuth.tsx reads `profile.tenant_id` to decide whether to show the real app or a "pending
// approval" screen, per Daai's explicit decision (2026-12-17) to review/approve new users herself
// rather than have the backend auto-add them.
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from "react";
import {
  createUserWithEmailAndPassword,
  onAuthStateChanged,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signOut as firebaseSignOut,
  type User,
} from "firebase/auth";
import { auth } from "../firebase";
import { getMe, ApiError, type MeResponse } from "../api/client";

interface AuthContextValue {
  user: User | null;
  // True until the first onAuthStateChanged callback fires (Firebase restoring a persisted session
  // on page load) — without this, a signed-in user briefly flashes the sign-in page on every reload.
  authLoading: boolean;
  profile: MeResponse | null;
  profileLoading: boolean;
  // Set when GET /v1/me itself fails for a reason other than "no tenant yet" (network error, 401
  // from a token that Firebase thinks is valid but the gateway rejected, etc) — surfaced so
  // RequireAuth can show a real error instead of silently treating it as "pending approval".
  profileError: string | null;
  signIn: (email: string, password: string) => Promise<void>;
  // 2026-12-25 — Daai's updated decision: self-service sign-up is fine, as long as a freshly
  // self-registered account still can't see any real case data until she grants it a tenant. This
  // reuses that exact gate for free: createUserWithEmailAndPassword makes a real Identity Platform
  // user with no tenant, so onAuthStateChanged picks them up, GET /v1/me comes back tenant_id: null
  // (same as a user she'd have added herself via idp-user.sh), and RequireAuth already shows
  // PendingApprovalPage for that case — nothing about the approval gate itself changes, only how the
  // Identity Platform account gets created in the first place.
  signUp: (email: string, password: string) => Promise<void>;
  signOut: () => Promise<void>;
  resetPassword: (email: string) => Promise<void>;
  refreshProfile: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [profile, setProfile] = useState<MeResponse | null>(null);
  const [profileLoading, setProfileLoading] = useState(false);
  const [profileError, setProfileError] = useState<string | null>(null);

  const loadProfile = useCallback(async () => {
    setProfileLoading(true);
    setProfileError(null);
    try {
      const me = await getMe();
      setProfile(me);
    } catch (err) {
      // A fresh sign-in with no tenant yet still 403s on /v1/me per the README's own wording
      // ("every other route 403s") — but the README's example response shows /v1/me itself returning
      // tenant_id: null rather than 403ing, so treat a 403 here defensively the same way: pending
      // approval, not a real error, since we can't tell them apart from the frontend's side.
      if (err instanceof ApiError && err.status === 403) {
        setProfile({ user_id: "", tenant_id: null, roles: [] });
      } else {
        setProfile(null);
        setProfileError(err instanceof Error ? err.message : String(err));
      }
    } finally {
      setProfileLoading(false);
    }
  }, []);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (firebaseUser) => {
      setUser(firebaseUser);
      setAuthLoading(false);
      if (firebaseUser) {
        void loadProfile();
      } else {
        setProfile(null);
        setProfileError(null);
      }
    });
    return unsubscribe;
  }, [loadProfile]);

  async function signIn(email: string, password: string) {
    await signInWithEmailAndPassword(auth, email, password);
  }

  async function signUp(email: string, password: string) {
    await createUserWithEmailAndPassword(auth, email, password);
  }

  async function signOut() {
    await firebaseSignOut(auth);
  }

  async function resetPassword(email: string) {
    await sendPasswordResetEmail(auth, email);
  }

  return (
    <AuthContext.Provider
      value={{
        user,
        authLoading,
        profile,
        profileLoading,
        profileError,
        signIn,
        signUp,
        signOut,
        resetPassword,
        refreshProfile: loadProfile,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used within an AuthProvider");
  return ctx;
}
