"use client";

import type { ReactNode } from "react";
import { RoleGate } from "@/components/shell/role-gate";

/** ADMIN route-group gate (Requirement 1.6). */
export default function AdminLayout({ children }: { children: ReactNode }) {
  return <RoleGate required="ADMIN">{children}</RoleGate>;
}
