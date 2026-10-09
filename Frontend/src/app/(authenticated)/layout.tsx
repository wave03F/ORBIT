"use client";

import { useEffect, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "@/components/providers/auth-provider";
import { AppShell } from "@/components/shell/app-shell";
import { TrackingProvider } from "@/lib/socket/tracking-provider";

/**
 * Authenticated route-group gate (design.md §5.3 step 2). The authoritative
 * client-side session check: while the AuthProvider finishes its
 * silent-refresh-on-reload attempt it renders a lightweight loading state;
 * once settled, an empty session redirects to /login, otherwise the app
 * shell wraps the role-specific page. The backend remains authoritative —
 * any 403/404 from a data hook still renders the shared error view
 * regardless of this guard (Requirement 1.7).
 */
export default function AuthenticatedLayout({
  children,
}: {
  children: ReactNode;
}) {
  const router = useRouter();
  const { isAuthenticated, initializing } = useAuth();

  useEffect(() => {
    if (!initializing && !isAuthenticated) {
      router.replace("/login");
    }
  }, [initializing, isAuthenticated, router]);

  if (initializing) {
    return (
      <div
        role="status"
        aria-live="polite"
        className="flex min-h-screen items-center justify-center text-sm text-muted-foreground"
      >
        Loading your session…
      </div>
    );
  }

  if (!isAuthenticated) {
    // Redirect effect is in flight; render nothing to avoid a flash.
    return null;
  }

  return (
    <TrackingProvider>
      <AppShell>{children}</AppShell>
    </TrackingProvider>
  );
}
