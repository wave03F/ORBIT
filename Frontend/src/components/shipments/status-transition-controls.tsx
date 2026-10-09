"use client";

import { useState } from "react";
import type { Role } from "@/lib/auth/types";
import type { ShipmentStatus } from "@/lib/validation/shipment.schema";
import {
  permittedTransitions,
  reasonDomainFor,
} from "@/lib/shipments/transitions";
import { statusLabel } from "@/lib/format/shipment-format";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Input } from "@/components/ui/input";

export interface TransitionPayload {
  status: ShipmentStatus;
  version: number;
  reasonCode?: string;
  note?: string;
  deliveredTo?: string;
}

/**
 * Renders exactly the status transitions the given actor may perform from the
 * current status (Requirement 7.1–7.6), with the conditional-field form each
 * target requires: `deliveredTo` for DELIVERED; `reasonCode` (+ note, required
 * when OTHER) for reason targets. The parent submits via useVersionedMutation.
 */
export function StatusTransitionControls({
  current,
  version,
  role,
  isActiveCourier,
  pending,
  onSubmit,
}: {
  current: ShipmentStatus;
  version: number;
  role: Role;
  isActiveCourier: boolean;
  pending: boolean;
  onSubmit: (payload: TransitionPayload) => void;
}) {
  const [target, setTarget] = useState<ShipmentStatus | null>(null);
  const [reasonCode, setReasonCode] = useState("");
  const [note, setNote] = useState("");
  const [deliveredTo, setDeliveredTo] = useState("");

  const targets = permittedTransitions(current, role, isActiveCourier);
  if (targets.length === 0) {
    return (
      <p className="text-sm text-muted-foreground">
        No status actions are available to you right now.
      </p>
    );
  }

  const reasons = target ? reasonDomainFor(target) : null;
  const needsDeliveredTo = target === "DELIVERED";
  const noteRequired = reasonCode === "OTHER";

  const canSubmit =
    target !== null &&
    (!reasons || reasonCode !== "") &&
    (!needsDeliveredTo || deliveredTo.trim() !== "") &&
    (!noteRequired || note.trim() !== "");

  const reset = () => {
    setTarget(null);
    setReasonCode("");
    setNote("");
    setDeliveredTo("");
  };

  const submit = () => {
    if (!target) return;
    const payload: TransitionPayload = { status: target, version };
    if (reasons && reasonCode) payload.reasonCode = reasonCode;
    if (note.trim()) payload.note = note.trim();
    if (needsDeliveredTo && deliveredTo.trim())
      payload.deliveredTo = deliveredTo.trim();
    onSubmit(payload);
  };

  return (
    <div className="space-y-4 rounded-lg border p-4">
      <h3 className="text-sm font-medium">Update status</h3>
      <div className="flex flex-wrap gap-2">
        {targets.map((t) => (
          <Button
            key={t}
            variant={target === t ? "default" : "outline"}
            size="sm"
            onClick={() => {
              setTarget(t);
              setReasonCode("");
              setNote("");
              setDeliveredTo("");
            }}
          >
            {statusLabel(t)}
          </Button>
        ))}
      </div>

      {target ? (
        <div className="space-y-3">
          {needsDeliveredTo ? (
            <div className="space-y-1.5">
              <Label htmlFor="deliveredTo">Delivered to (recipient)</Label>
              <Input
                id="deliveredTo"
                value={deliveredTo}
                onChange={(e) => setDeliveredTo(e.target.value)}
                maxLength={100}
              />
            </div>
          ) : null}

          {reasons ? (
            <div className="space-y-1.5">
              <Label htmlFor="reasonCode">Reason</Label>
              <select
                id="reasonCode"
                className="h-9 w-full rounded-lg border border-input bg-transparent px-2.5 text-sm"
                value={reasonCode}
                onChange={(e) => setReasonCode(e.target.value)}
              >
                <option value="">Select a reason…</option>
                {reasons.map((r) => (
                  <option key={r} value={r}>
                    {r.replace(/_/g, " ")}
                  </option>
                ))}
              </select>
            </div>
          ) : null}

          {reasons || needsDeliveredTo ? (
            <div className="space-y-1.5">
              <Label htmlFor="note">
                Note{noteRequired ? " (required)" : " (optional)"}
              </Label>
              <Input
                id="note"
                value={note}
                onChange={(e) => setNote(e.target.value)}
                maxLength={500}
              />
            </div>
          ) : null}

          <div className="flex gap-2">
            <Button onClick={submit} disabled={!canSubmit || pending}>
              {pending ? "Updating…" : `Set ${statusLabel(target)}`}
            </Button>
            <Button variant="ghost" onClick={reset} disabled={pending}>
              Cancel
            </Button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
