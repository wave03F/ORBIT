"use client";

import type { ReactNode } from "react";
import { RoleGate } from "@/components/shell/role-gate";

/** CUSTOMER route-group gate (Requirement 1.4). */
export default function CustomerLayout({ children }: { children: ReactNode }) {
  return <RoleGate required="CUSTOMER">{children}</RoleGate>;
}
