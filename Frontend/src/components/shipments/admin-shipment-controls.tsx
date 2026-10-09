"use client";

import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { apiRequest } from "@/lib/api/client";
import { shipmentKeys } from "@/lib/api/query-keys";
import { useVersionedMutation } from "@/hooks/mutations/use-versioned-mutation";
import { isApiError } from "@/lib/errors/api-error";
import {
  manualEventRequestSchema,
  MANUAL_EVENT_TYPES,
  EVENT_VISIBILITIES,
} from "@/lib/validation/event.schema";
import type { ShipmentDetailView } from "@/lib/shipments/types";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ErrorBanner } from "@/components/feedback/error-banner";
import { formatDateTime } from "@/lib/format/shipment-format";

interface AssignmentHistoryEntry {
  id: string;
  courier: { id: string; firstName: string; lastName: string } | null;
  assignedAt: string;
  endedAt: string | null;
  reason: string | null;
}

/**
 * ADMIN-only controls for the shipment detail: assign/reassign a courier
 * (Requirement 9.1), the assignment history, and a manual NOTE/EXCEPTION
 * event form (Requirement 9.1 manual events, occurredAt window enforced by
 * the schema).
 */
export function AdminShipmentControls({
  shipment,
  shipmentId,
}: {
  shipment: ShipmentDetailView;
  shipmentId: string;
}) {
  return (
    <div className="space-y-6">
      <AssignPanel shipment={shipment} shipmentId={shipmentId} />
      <ManualEventPanel shipmentId={shipmentId} />
      <HistoryPanel shipmentId={shipmentId} />
    </div>
  );
}

function AssignPanel({
  shipment,
  shipmentId,
}: {
  shipment: ShipmentDetailView;
  shipmentId: string;
}) {
  const hasCourier = shipment.currentCourier !== null;
  const [courierId, setCourierId] = useState("");
  const [reason, setReason] = useState("");
  const [conflict, setConflict] = useState(false);
  const [error, setError] = useState<unknown>(null);

  const mutation = useVersionedMutation<
    { courierId: string; version: number; reason?: string },
    ShipmentDetailView
  >({
    shipmentId,
    method: "POST",
    path: `/shipments/${shipmentId}/${hasCourier ? "reassign" : "assign"}`,
    onConflict: () => setConflict(true),
  });

  const submit = () => {
    setConflict(false);
    setError(null);
    const body = hasCourier
      ? { courierId, version: shipment.version, reason }
      : { courierId, version: shipment.version };
    mutation.mutate(body, {
      onSuccess: () => {
        setCourierId("");
        setReason("");
      },
      onError: (e) => setError(e),
    });
  };

  const canSubmit =
    courierId.trim() !== "" && (!hasCourier || reason.trim() !== "");

  return (
    <div className="space-y-3 rounded-lg border p-4">
      <h3 className="text-sm font-medium">
        {hasCourier ? "Reassign courier" : "Assign courier"}
      </h3>
      <div className="space-y-1.5">
        <Label htmlFor="courierId">Courier ID</Label>
        <Input
          id="courierId"
          value={courierId}
          onChange={(e) => setCourierId(e.target.value.trim())}
          placeholder="Courier UUID"
        />
      </div>
      {hasCourier ? (
        <div className="space-y-1.5">
          <Label htmlFor="reason">Reason</Label>
          <Input
            id="reason"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            maxLength={500}
          />
        </div>
      ) : null}
      {conflict ? (
        <p role="alert" className="text-sm text-destructive">
          This shipment changed since it was loaded and has been refreshed.
          Review and try again.
        </p>
      ) : null}
      {error && !conflict ? <ErrorBanner error={error} /> : null}
      <Button onClick={submit} disabled={!canSubmit || mutation.isPending}>
        {mutation.isPending
          ? "Saving…"
          : hasCourier
            ? "Reassign"
            : "Assign"}
      </Button>
    </div>
  );
}

function ManualEventPanel({ shipmentId }: { shipmentId: string }) {
  const queryClient = useQueryClient();
  const [type, setType] = useState<string>("NOTE");
  const [visibility, setVisibility] = useState<string>("INTERNAL");
  const [description, setDescription] = useState("");
  const [locationText, setLocationText] = useState("");
  const [error, setError] = useState<unknown>(null);
  const [saved, setSaved] = useState(false);
  const [pending, setPending] = useState(false);

  const submit = async () => {
    setError(null);
    setSaved(false);
    const candidate = {
      type,
      visibility,
      description,
      ...(locationText.trim() ? { locationText: locationText.trim() } : {}),
    };
    const parsed = manualEventRequestSchema.safeParse(candidate);
    if (!parsed.success) {
      setError({ code: "VALIDATION_ERROR", message: parsed.error.message });
      return;
    }
    setPending(true);
    try {
      await apiRequest(`/shipments/${shipmentId}/events`, {
        method: "POST",
        body: parsed.data,
      });
      queryClient.invalidateQueries({
        queryKey: shipmentKeys.tracking(shipmentId),
      });
      setSaved(true);
      setDescription("");
      setLocationText("");
    } catch (e) {
      setError(e);
    } finally {
      setPending(false);
    }
  };

  return (
    <div className="space-y-3 rounded-lg border p-4">
      <h3 className="text-sm font-medium">Add manual event</h3>
      <div className="grid grid-cols-2 gap-3">
        <div className="space-y-1.5">
          <Label htmlFor="eventType">Type</Label>
          <select
            id="eventType"
            className="h-9 w-full rounded-lg border border-input bg-transparent px-2.5 text-sm"
            value={type}
            onChange={(e) => setType(e.target.value)}
          >
            {MANUAL_EVENT_TYPES.map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </select>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="eventVisibility">Visibility</Label>
          <select
            id="eventVisibility"
            className="h-9 w-full rounded-lg border border-input bg-transparent px-2.5 text-sm"
            value={visibility}
            onChange={(e) => setVisibility(e.target.value)}
          >
            {EVENT_VISIBILITIES.map((v) => (
              <option key={v} value={v}>
                {v}
              </option>
            ))}
          </select>
        </div>
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="eventDescription">Description</Label>
        <Input
          id="eventDescription"
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          maxLength={500}
        />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="eventLocation">Location (optional)</Label>
        <Input
          id="eventLocation"
          value={locationText}
          onChange={(e) => setLocationText(e.target.value)}
          maxLength={200}
        />
      </div>
      {error ? <ErrorBanner error={error} /> : null}
      {saved ? (
        <p role="status" className="text-sm text-primary">
          Event added.
        </p>
      ) : null}
      <Button onClick={submit} disabled={pending || description.trim() === ""}>
        {pending ? "Adding…" : "Add event"}
      </Button>
    </div>
  );
}

function HistoryPanel({ shipmentId }: { shipmentId: string }) {
  const query = useQuery({
    queryKey: shipmentKeys.assignments(shipmentId),
    queryFn: () =>
      apiRequest<AssignmentHistoryEntry[]>(
        `/shipments/${shipmentId}/assignments`,
        { method: "GET" },
      ),
  });

  if (query.isLoading) return null;
  if (query.isError) {
    if (isApiError(query.error) && query.error.code === "RESOURCE_NOT_FOUND") {
      return null;
    }
    return <ErrorBanner error={query.error} />;
  }
  const entries = query.data ?? [];
  if (entries.length === 0) return null;

  return (
    <div className="space-y-2 rounded-lg border p-4">
      <h3 className="text-sm font-medium">Assignment history</h3>
      <ol className="space-y-2 text-sm">
        {entries.map((e) => (
          <li key={e.id} className="text-muted-foreground">
            {e.courier
              ? `${e.courier.firstName} ${e.courier.lastName}`
              : "Unassigned"}{" "}
            · {formatDateTime(e.assignedAt)}
            {e.endedAt ? ` → ${formatDateTime(e.endedAt)}` : " (current)"}
            {e.reason ? ` · ${e.reason}` : ""}
          </li>
        ))}
      </ol>
    </div>
  );
}
