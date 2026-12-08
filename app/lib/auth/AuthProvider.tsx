// Website › shared logic (lib › auth)
// What it does: Keeps the signed-in user and their permissions available to every page (useAuth).
"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { useRouter } from "next/navigation";
import { getCurrentUser, logout, type CurrentUser } from "../api-client";
import { setMoneySettings } from "../money";
import { portalForRole, portalLoginPath } from "../portals";

type AuthState =
  | { status: "loading"; user: null; error: null }
  | { status: "authenticated"; user: CurrentUser; error: null }
  | { status: "error"; user: null; error: string };

type AuthContextValue = AuthState & {
  /** Re-reads the signed-in user, e.g. after a profile change. */
  reload: () => Promise<void>;
  signOut: () => Promise<void>;
  can: (permission: string) => boolean;
  /** Applies a server-confirmed (or optimistic) change to the signed-in user without a refetch. */
  updateUser: (updater: (user: CurrentUser) => CurrentUser) => void;
};

const AuthContext = createContext<AuthContextValue | null>(null);

/**
 * The single source of the signed-in user for every workspace. The session lives
 * in HttpOnly cookies; nothing about it is stored in browser storage.
 */
export function AuthProvider({ children }: { children: ReactNode }) {
  const router = useRouter();
  const [state, setState] = useState<AuthState>({ status: "loading", user: null, error: null });

  /** Resolves the next state, or null after redirecting a signed-out visitor. */
  const resolveSession = useCallback(async (): Promise<AuthState | null> => {
    try {
      const user = await getCurrentUser();
      if (!user) {
        // Clear any stale cookies so the proxy stops routing this browser as signed in.
        await logout();
        const next = window.location.pathname + window.location.search;
        router.replace(`/login?next=${encodeURIComponent(next)}`);
        return null;
      }
      // Signed in with the hospital's starter key: choosing a password comes before anything else.
      if (user.firstSignIn) {
        router.replace("/set-password");
        return null;
      }
      // Set before any page is shown, so no amount ever appears in the wrong currency.
      setMoneySettings(user.organization);
      return { status: "authenticated", user, error: null };
    } catch (error) {
      return {
        status: "error",
        user: null,
        error: error instanceof Error ? error.message : "Your session could not be verified.",
      };
    }
  }, [router]);

  const load = useCallback(async ({ silent = false }: { silent?: boolean } = {}) => {
    const next = await resolveSession();
    // Background re-checks keep the current screen through transient network errors.
    if (!next || (silent && next.status === "error")) return;
    setState(next);
  }, [resolveSession]);

  useEffect(() => {
    let cancelled = false;
    void resolveSession().then((next) => {
      if (!cancelled && next) setState(next);
    });
    return () => {
      cancelled = true;
    };
  }, [resolveSession]);

  // Re-verify when a tab regains focus so a session ended elsewhere
  // (sign-out, deactivation) does not linger on screen.
  useEffect(() => {
    function onVisible() {
      if (document.visibilityState === "visible") void load({ silent: true });
    }
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [load]);

  // Signing out returns to the login page of the portal the user belongs to.
  const signedInRole = state.user?.role;
  const signOut = useCallback(async () => {
    await logout();
    router.replace(signedInRole ? portalLoginPath(portalForRole(signedInRole).slug) : "/portals");
  }, [router, signedInRole]);

  const updateUser = useCallback((updater: (user: CurrentUser) => CurrentUser) => {
    setState((current) =>
      current.status === "authenticated" ? { ...current, user: updater(current.user) } : current,
    );
  }, []);

  const value = useMemo<AuthContextValue>(() => ({
    ...state,
    reload: () => load({ silent: true }),
    signOut,
    can: (permission) => state.user?.permissions.includes(permission) ?? false,
    updateUser,
  }), [state, load, signOut, updateUser]);

  if (state.status === "loading") {
    return <FullPageMessage kind="status">Verifying your secure session…</FullPageMessage>;
  }

  if (state.status === "error") {
    return (
      <FullPageMessage kind="alert">
        <span className="block font-semibold text-ink">We couldn&apos;t verify your session</span>
        <span className="mt-1 block">{state.error}</span>
        <button
          type="button"
          onClick={() => {
            setState({ status: "loading", user: null, error: null });
            void load();
          }}
          className="mt-4 rounded-lg bg-navy px-4 py-2 text-sm font-semibold text-white hover:bg-navy-deep"
        >
          Try again
        </button>
      </FullPageMessage>
    );
  }

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue & { status: "authenticated"; user: CurrentUser } {
  const context = useContext(AuthContext);
  if (!context || context.status !== "authenticated") {
    throw new Error("useAuth must be used inside an authenticated AuthProvider.");
  }
  return context as AuthContextValue & { status: "authenticated"; user: CurrentUser };
}

function FullPageMessage({ kind, children }: { kind: "status" | "alert"; children: ReactNode }) {
  return (
    <main className="flex min-h-screen items-center justify-center bg-canvas p-6">
      <div
        role={kind}
        className="max-w-md rounded-2xl border border-line bg-surface px-6 py-5 text-center text-sm text-ink-muted shadow-sm"
      >
        {children}
      </div>
    </main>
  );
}
