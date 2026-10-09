"use client";

import { use, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  useShipmentDetail,
  useShipmentTimeline,
} from "@/hooks/queries/use-shipments";
import { useVersionedMutation } from "@/hooks/mutations/use-versioned-mutation";
import { useAuth } from "@/components/providers/auth-provider";
import { useCourierMe } from "@/hooks/queries/use-courier";
import type { ShipmentDetailView } from "@/lib/shipments/types";
import { StatusBadge } from "@/components/shipments/status-badge";
import { AddressCard } from "@/components/shipments/address-card";
import { PackageCard } from "@/components/shipments/package-card";
import { Timeline } from "@/components/shipments/timeline";
import { QrImage } from "@/components/shipments/qr-image";
import {
  StatusTransitionControls,
  type TransitionPayload,
} from "@/components/shipments/status-transition-controls";
import { LocationSharingControl } from "@/components/shipments/location-sharing-control";
import { AdminShipmentControls } from "@/components/shipments/admin-shipment-controls";
import { AiSummaryControl } from "@/components/shipments/ai-summary-control";
import { CopyButton } from "@/components/feedback/copy-button";
import { useTrackingSubscription } from "@/lib/socket/tracking-provider";
import { useQuery } from "@tanstack/react-query";
import { apiRequest } from "@/lib/api/client";
import { shipmentKeys } from "@/lib/api/query-keys";
import { LocationMap } from "@/components/shipments/location-map";
import type { ExactLocationView } from "@/lib/validation/location.schema";
import { isApiError } from "@/lib/errors/api-error";
import { toastSuccess, toastError } from "@/lib/toast";
import { formatDateTime } from "@/lib/format/shipment-format";
import { Button } from "@/components/ui/button";
import {
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from "@/components/ui/tabs";
import { ErrorBanner } from "@/components/feedback/error-banner";
import { Skeleton } from "@/components/ui/skeleton";

const ACTIVE_DELIVERY = new Set(["PICKED_UP", "IN_TRANSIT", "OUT_FOR_DELIVERY"]);

/**
 * Shared shipment detail (design.md §4). Lives under `(authenticated)` so the
 * single `/shipments/[id]` URL resolves unambiguously across roles; the
 * controls shown branch on the decoded role. Addresses render via
 * `renderAddress` (shape-not-role), so a courier with an ended assignment
 * sees redacted addresses automatically.
 */
export default function ShipmentDetailPage({
  params,
}: {
  params: Promise<{ shipmentId: string }>;
}) {
  const { shipmentId } = use(params);
  const detail = useShipmentDetail(shipmentId);

  if (detail.isLoading) return <Skeleton className="mx-auto h-96 max-w-4xl" />;
  if (detail.isError)
    return (
      <div className="mx-auto max-w-4xl">
        <ErrorBanner error={detail.error} title="Couldn't load this shipment" />
      </div>
    );
  if (!detail.data) return null;
  return <Body shipment={detail.data} shipmentId={shipmentId} />;
}

function Body({
  shipment,
  shipmentId,
}: {
  shipment: ShipmentDetailView;
  shipmentId: string;
}) {
  const router = useRouter();
  const { role } = useAuth();
  const timeline = useShipmentTimeline(shipmentId);
  const [conflict, setConflict] = useState(false);
  const [actionError, setActionError] = useState<unknown>(null);

  // Subscribe to the realtime room for the lifetime of this view (design §7).
  useTrackingSubscription(shipmentId);

  // Live exact location (customer owner / active courier / admin). The socket
  // patches shipmentKeys.location directly; this query seeds the initial value
  // and the map re-renders on cache updates.
  const location = useQuery<ExactLocationView | null>({
    queryKey: shipmentKeys.location(shipmentId),
    queryFn: async () => {
      try {
        return await apiRequest<ExactLocationView>(
          `/shipments/${shipmentId}/location`,
          { method: "GET" },
        );
      } catch (e) {
        // No location yet / not entitled → render without a map.
        if (isApiError(e)) return null;
        throw e;
      }
    },
    staleTime: 0,
  });

  const transition = useVersionedMutation<TransitionPayload, ShipmentDetailView>({
    shipmentId,
    method: "PATCH",
    path: `/shipments/${shipmentId}/status`,
    onConflict: () => setConflict(true),
  });

  const submit = (payload: TransitionPayload) => {
    setConflict(false);
    setActionError(null);
    transition.mutate(payload, {
      onSuccess: () => toastSuccess("Status updated."),
      onError: (e) => {
        setActionError(e);
        toastError(e);
      },
    });
  };

  const courierMe = useCourierMe(role === "COURIER");

  // The viewer is THIS shipment's active courier only when their own courier
  // id matches the shipment's currentCourier — not merely any assigned
  // courier. The backend is still authoritative, but this keeps the UI from
  // offering controls that would 403/INVALID_TRANSITION for a non-owning
  // courier (audit WARN #4).
  const isActiveCourier =
    role === "COURIER" &&
    shipment.currentCourier !== null &&
    courierMe.data?.id === shipment.currentCourier.id;
  const canEdit = role === "CUSTOMER" && shipment.status === "CREATED";
  const showSharing =
    role === "COURIER" &&
    isActiveCourier &&
    ACTIVE_DELIVERY.has(shipment.status);
  const backHref = role === "COURIER" ? "/assignments" : "/shipments";

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-1">
          <h1 className="text-2xl font-semibold tracking-tight">
            {shipment.trackingNumber}
          </h1>
          <StatusBadge status={shipment.status} />
          <div className="flex flex-wrap gap-2 pt-1">
            <CopyButton
              value={shipment.trackingNumber}
              label="Copy number"
              copiedLabel="Copied"
              toastMessage="Tracking number copied."
              className="text-muted-foreground hover:bg-muted"
            />
            <CopyButton
              value={
                typeof window !== "undefined"
                  ? `${window.location.origin}/track/${shipment.trackingNumber}`
                  : `/track/${shipment.trackingNumber}`
              }
              label="Share tracking link"
              copiedLabel="Link copied"
              toastMessage="Public tracking link copied."
              className="text-muted-foreground hover:bg-muted"
            />
          </div>
        </div>
        {canEdit ? (
          <Button asChild variant="outline">
            <Link href={`/shipments/${shipmentId}/edit`}>Edit</Link>
          </Button>
        ) : null}
      </div>

      {conflict ? (
        <p role="alert" className="text-sm text-destructive">
          This shipment changed since it was loaded and has been refreshed.
          Review the current status and try again.
        </p>
      ) : null}
      {actionError && !conflict ? <ErrorBanner error={actionError} /> : null}

      {role ? (
        <StatusTransitionControls
          current={shipment.status}
          version={shipment.version}
          role={role}
          isActiveCourier={isActiveCourier}
          pending={transition.isPending}
          onSubmit={submit}
        />
      ) : null}

      {showSharing ? <LocationSharingControl shipmentId={shipmentId} /> : null}

      {role === "ADMIN" ? (
        <AdminShipmentControls shipment={shipment} shipmentId={shipmentId} />
      ) : null}

      <Tabs defaultValue="details">
        <TabsList>
          <TabsTrigger value="details">Details</TabsTrigger>
          <TabsTrigger value="timeline">Timeline</TabsTrigger>
          <TabsTrigger value="qr">QR code</TabsTrigger>
        </TabsList>

        <TabsContent value="details" className="space-y-4 pt-4">
          <dl className="grid grid-cols-2 gap-x-4 gap-y-1 text-sm">
            <dt className="text-muted-foreground">Service level</dt>
            <dd>{shipment.serviceLevel.replace(/_/g, " ")}</dd>
            <dt className="text-muted-foreground">Estimated delivery</dt>
            <dd>{formatDateTime(shipment.estimatedDeliveryAt)}</dd>
            <dt className="text-muted-foreground">Created</dt>
            <dd>{formatDateTime(shipment.createdAt)}</dd>
          </dl>
          <PackageCard pkg={shipment.package} />
          <AiSummaryControl shipmentId={shipmentId} />
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <AddressCard title="Pickup" address={shipment.pickupAddress} />
            <AddressCard title="Delivery" address={shipment.deliveryAddress} />
          </div>
          {location.data ? (
            <div className="space-y-2">
              <h3 className="text-sm font-medium">Live courier location</h3>
              <LocationMap
                latitude={location.data.latitude}
                longitude={location.data.longitude}
                accuracyMeters={location.data.accuracyMeters}
                headingDegrees={location.data.headingDegrees}
              />
              <p className="text-xs text-muted-foreground">
                Updated {formatDateTime(location.data.recordedAt)}
              </p>
            </div>
          ) : null}
        </TabsContent>

        <TabsContent value="timeline" className="pt-4">
          {timeline.isLoading ? (
            <Skeleton className="h-40 w-full" />
          ) : timeline.isError ? (
            <ErrorBanner error={timeline.error} />
          ) : (
            <Timeline events={timeline.data?.events ?? []} />
          )}
        </TabsContent>

        <TabsContent value="qr" className="pt-4">
          <QrImage shipmentId={shipmentId} />
        </TabsContent>
      </Tabs>

      <Button variant="ghost" onClick={() => router.push(backHref)}>
        ← Back
      </Button>
    </div>
  );
}
