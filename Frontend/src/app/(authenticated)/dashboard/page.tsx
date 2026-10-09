"use client";

import { useAuth } from "@/components/providers/auth-provider";

const ROLE_LABEL: Record<string, string> = {
  CUSTOMER: "Customer",
  COURIER: "Courier",
  ADMIN: "Admin",
};

/**
 * Shared dashboard landing (design.md §4). Lives directly under
 * `(authenticated)` rather than inside a role group so the single `/dashboard`
 * URL resolves unambiguously; it branches on the decoded role. Role-specific
 * deep screens live under their role groups (e.g. /assignments, /users).
 * Rich per-role dashboards are filled in from Phase 3 onward.
 */
export default function DashboardPage() {
  const { role } = useAuth();

  return (
    <div className="mx-auto max-w-5xl space-y-4">
      <h1 className="text-2xl font-semibold tracking-tight">Dashboard</h1>
      <p className="text-muted-foreground">
        Signed in as {role ? ROLE_LABEL[role] : "…"}. Your role-specific tools
        are in the navigation.
      </p>
    </div>
  );
}
