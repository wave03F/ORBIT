"use client";

import { useEffect, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "@/components/providers/auth-provider";
import type { Role } from "@/lib/auth/types";

/**
 * Per-role route-group gate (design.md §5.3 step 3, Requirement 1.4–1.6).
 * Decodes `role` from the Session_Store principal and redirects to the
 * user's own landing route if it does not match the group's required role,
 * without issuing the underlying page's data request first.
 */
export function RoleGate({
  required,
  children,
}: {
  required: Role;
  children: ReactNode;
}) {
  const router = useRouter();
  const { role } = useAuth();

  useEffect(() => {
    if (role && role !== required) {
      // Every role currently lands on /dashboard; its own role group renders
      // the correct dashboard. Redirecting there avoids a cross-role request.
      router.replace("/dashboard");
    }
  }, [role, required, router]);

  if (role !== required) return null;
  return <>{children}</>;
}
