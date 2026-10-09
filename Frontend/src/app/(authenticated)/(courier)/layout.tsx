"use client";

import type { ReactNode } from "react";
import { RoleGate } from "@/components/shell/role-gate";

/** COURIER route-group gate (Requirement 1.5). */
export default function CourierLayout({ children }: { children: ReactNode }) {
  return <RoleGate required="COURIER">{children}</RoleGate>;
}
