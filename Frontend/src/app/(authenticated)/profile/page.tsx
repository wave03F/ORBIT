"use client";

import { useAuth } from "@/components/providers/auth-provider";
import { CustomerProfile } from "@/components/profile/customer-profile";
import { CourierProfile } from "@/components/profile/courier-profile";

/**
 * Shared profile route (design.md §4). Lives under `(authenticated)` so the
 * single `/profile` URL resolves unambiguously; renders the role-appropriate
 * profile. ADMIN manages its own identity under /account.
 */
export default function ProfilePage() {
  const { role } = useAuth();
  if (role === "CUSTOMER") return <div className="mx-auto max-w-2xl"><CustomerProfile /></div>;
  if (role === "COURIER") return <div className="mx-auto max-w-2xl"><CourierProfile /></div>;
  return (
    <div className="mx-auto max-w-2xl">
      <h1 className="text-2xl font-semibold tracking-tight">Profile</h1>
      <p className="mt-2 text-muted-foreground">
        Manage your account under the Account page.
      </p>
    </div>
  );
}
