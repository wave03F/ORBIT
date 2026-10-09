"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  applyAuthResponse,
  clearSession,
  getAccessExpiresAtMs,
  getPrincipal,
  getRefreshToken,
  isAuthenticated,
  subscribe,
} from "@/lib/auth/session-store";
import {
  refreshSession,
  registerTerminalHandler,
} from "@/lib/auth/refresh";
import { setRefreshHandler } from "@/lib/api/client";
import { apiRequest } from "@/lib/api/client";
import { teardownTracking } from "@/lib/socket/tracking-provider";
import type { AuthResponse, Role } from "@/lib/auth/types";
import type { DecodedPrincipal } from "@/lib/auth/jwt";
import type {
  LoginRequest,
  RegisterRequest,
} from "@/lib/validation/auth.schema";

interface AuthContextValue {
  principal: DecodedPrincipal | null;
  role: Role | null;
  isAuthenticated: boolean;
  /** True until the initial reload-rehydration attempt completes. */
  initializing: boolean;
  login: (body: LoginRequest) => Promise<void>;
  register: (body: RegisterRequest) => Promise<void>;
  logout: () => Promise<void>;
  logoutEverywhere: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

const PROACTIVE_REFRESH_LEAD_MS = 60_000;

export function AuthProvider({ children }: { children: ReactNode }) {
  const [, force] = useState(0);
  const [initializing, setInitializing] = useState(true);
  const refreshTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const scheduleRef = useRef<() => void>(() => {});

  // Re-render on any Session_Store change.
  useEffect(() => subscribe(() => force((n) => n + 1)), []);

  // Terminal refresh failure (design.md §5.2): clear + redirect to /login.
  useEffect(() => {
    registerTerminalHandler(() => {
      teardownTracking();
      if (typeof window !== "undefined") {
        // Hard navigation: a terminal session loss must fully reset app state
        // and this fires from a module-level handler with no router access.
        // eslint-disable-next-line @next/next/no-location-assign-relative-destination
        window.location.href = "/login";
      }
    });
    setRefreshHandler(refreshSession);
    return () => setRefreshHandler(null);
  }, []);

  // Proactive refresh 60s before access-token expiry while the tab is
  // visible (Requirement 2.15). The timer re-arms itself through a ref to
  // avoid a self-referential callback declaration.
  const scheduleProactiveRefresh = useCallback(() => {
    if (refreshTimer.current) clearTimeout(refreshTimer.current);
    const expiresAt = getAccessExpiresAtMs();
    if (!expiresAt) return;
    const delay = Math.max(0, expiresAt - Date.now() - PROACTIVE_REFRESH_LEAD_MS);
    refreshTimer.current = setTimeout(() => {
      if (
        typeof document !== "undefined" &&
        document.visibilityState === "hidden"
      ) {
        return;
      }
      refreshSession()
        .then(() => scheduleRef.current())
        .catch(() => {
          /* terminal handler already fired */
        });
    }, delay);
  }, []);

  useEffect(() => {
    scheduleRef.current = scheduleProactiveRefresh;
    const unsub = subscribe(scheduleProactiveRefresh);
    scheduleProactiveRefresh();
    return () => {
      unsub();
      if (refreshTimer.current) clearTimeout(refreshTimer.current);
    };
  }, [scheduleProactiveRefresh]);

  // Silent rehydrate on first mount if a refresh token survived a reload
  // (design.md §5.3 step 2). The settle is always deferred to a microtask so
  // no synchronous setState runs inside the effect body.
  useEffect(() => {
    let cancelled = false;
    const settle = () => {
      if (!cancelled) setInitializing(false);
    };
    if (isAuthenticated() || !getRefreshToken()) {
      void Promise.resolve().then(settle);
      return () => {
        cancelled = true;
      };
    }
    refreshSession()
      .catch(() => {
        /* terminal handler clears + redirects */
      })
      .finally(settle);
    return () => {
      cancelled = true;
    };
  }, []);

  const login = useCallback(async (body: LoginRequest) => {
    const auth = await apiRequest<AuthResponse>("/auth/login", {
      method: "POST",
      body,
      noAuth: true,
    });
    applyAuthResponse(auth);
  }, []);

  const register = useCallback(async (body: RegisterRequest) => {
    const auth = await apiRequest<AuthResponse>("/auth/register", {
      method: "POST",
      body,
      noAuth: true,
    });
    applyAuthResponse(auth);
  }, []);

  const logout = useCallback(async () => {
    const refreshToken = getRefreshToken();
    try {
      await apiRequest("/auth/logout", {
        method: "POST",
        body: { refreshToken },
        noAuth: true,
      });
    } catch {
      /* best-effort; clear locally regardless */
    }
    teardownTracking();
    clearSession();
  }, []);

  const logoutEverywhere = useCallback(async () => {
    try {
      await apiRequest("/auth/logout-all", { method: "POST", body: {} });
    } catch {
      /* best-effort */
    }
    teardownTracking();
    clearSession();
  }, []);

  const principal = getPrincipal();
  const value: AuthContextValue = {
    principal,
    role: principal?.role ?? null,
    isAuthenticated: isAuthenticated(),
    initializing,
    login,
    register,
    logout,
    logoutEverywhere,
  };

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used within an AuthProvider");
  return ctx;
}
