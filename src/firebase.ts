// Identity Platform / Firebase Auth client init. Per the backend README's "Signing in" section
// (confirmed 2026-12-17, read in full from /mnt/user-data/uploads/OA-Response-SaaS/README.md):
// there is no login endpoint on the gateway at all — auth happens entirely client-side via the
// Firebase/Identity Platform SDK, and every gateway call carries the resulting ID token as a Bearer
// token (gateway verifies it against Google's public keys and reads tenantId from it).
//
// Config values are the staging project's, from the README's environment-configs table — "staging"
// because the frontend's VITE_API_BASE_URL already points at the staging gateway
// (api-gateway-4tsui5nmaa-uw.a.run.app, see .env.example), and the README is explicit that each
// environment has its own separate users ("a dev account can't sign in to staging, etc"), so this
// MUST match whichever gateway VITE_API_BASE_URL points at or every sign-in will look like a wrong
// password. The apiKey is a public-by-design browser key (README: "only works for sign-in from
// authorized origins") — safe to ship in the bundle, same as it would be hardcoded in any Firebase
// web app — but still reads from an env var first so a dev-project build can override it.
import { initializeApp } from "firebase/app";
import { getAuth } from "firebase/auth";

const FIREBASE_PROJECT_ID = import.meta.env.VITE_FIREBASE_PROJECT_ID ?? "oaresponsestg";
const FIREBASE_API_KEY = import.meta.env.VITE_FIREBASE_API_KEY ?? "AIzaSyAbnx2BjMvl65qdOxt_20WiqggQB7sur3I";

export const firebaseApp = initializeApp({
  apiKey: FIREBASE_API_KEY,
  authDomain: `${FIREBASE_PROJECT_ID}.firebaseapp.com`,
  projectId: FIREBASE_PROJECT_ID,
});

export const auth = getAuth(firebaseApp);
