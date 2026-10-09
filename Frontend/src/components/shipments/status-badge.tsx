"use client";

import {
  CheckCircle2,
  Circle,
  Clock,
  PackageCheck,
  Truck,
  XCircle,
  RotateCcw,
  AlertTriangle,
  type LucideIcon,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { statusLabel } from "@/lib/format/shipment-format";
import { useT } from "@/components/providers/i18n-provider";
import type { ShipmentStatus } from "@/lib/validation/shipment.schema";

/**
 * Status indicator conveying state by icon + text alongside color, never
 * color alone (Requirement 18.7). The icon gives a color-independent cue.
 */
const CONFIG: Record<
  ShipmentStatus,
  { icon: LucideIcon; variant: "default" | "secondary" | "destructive" | "outline" }
> = {
  CREATED: { icon: Circle, variant: "outline" },
  CONFIRMED: { icon: CheckCircle2, variant: "secondary" },
  ASSIGNED: { icon: Clock, variant: "secondary" },
  PICKED_UP: { icon: PackageCheck, variant: "secondary" },
  IN_TRANSIT: { icon: Truck, variant: "default" },
  OUT_FOR_DELIVERY: { icon: Truck, variant: "default" },
  DELIVERED: { icon: CheckCircle2, variant: "default" },
  CANCELLED: { icon: XCircle, variant: "destructive" },
  DELIVERY_FAILED: { icon: AlertTriangle, variant: "destructive" },
  RETURNED: { icon: RotateCcw, variant: "outline" },
};

export function StatusBadge({ status }: { status: ShipmentStatus }) {
  const t = useT();
  const config = CONFIG[status] ?? CONFIG.CREATED;
  const Icon = config.icon;
  return (
    <Badge variant={config.variant}>
      <Icon aria-hidden />
      {t(`status.${status}` as never, statusLabel(status))}
    </Badge>
  );
}
