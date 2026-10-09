import type { Role } from "@/lib/auth/types";

export interface NavItem {
  href: string;
  label: string;
}

/**
 * Role-appropriate primary navigation (design.md §4 route map,
 * Requirement 1.8). Only routes a role is entitled to appear; the role gate
 * still enforces access, this just avoids showing links that would redirect.
 * Shared routes (account, notifications) are appended for every role.
 */
const SHARED: NavItem[] = [
  { href: "/notifications", label: "Notifications" },
  { href: "/account", label: "Account" },
];

const BY_ROLE: Record<Role, NavItem[]> = {
  CUSTOMER: [
    { href: "/dashboard", label: "Dashboard" },
    { href: "/shipments", label: "Shipments" },
    { href: "/profile", label: "Company profile" },
  ],
  COURIER: [
    { href: "/dashboard", label: "Dashboard" },
    { href: "/assignments", label: "Assignments" },
    { href: "/scan", label: "Scan QR" },
    { href: "/profile", label: "Profile" },
  ],
  ADMIN: [
    { href: "/dashboard", label: "Dashboard" },
    { href: "/shipments", label: "Shipments" },
    { href: "/users", label: "Users" },
    { href: "/customers", label: "Customers" },
    { href: "/couriers", label: "Couriers" },
    { href: "/analytics", label: "Analytics" },
    { href: "/audit-logs", label: "Audit logs" },
  ],
};

export function navItemsForRole(role: Role): NavItem[] {
  return [...BY_ROLE[role], ...SHARED];
}
