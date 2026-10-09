"use client";

import { use, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useShipmentDetail } from "@/hooks/queries/use-shipments";
import { useVersionedMutation } from "@/hooks/mutations/use-versioned-mutation";
import {
  shipmentPatchRequestSchema,
  SERVICE_LEVELS,
  type ShipmentPatchRequest,
} from "@/lib/validation/shipment.schema";
import type {
  AddressValueView,
  ShipmentDetailView,
} from "@/lib/shipments/types";
import { isFullAddress } from "@/lib/format/address";
import { AddressFields } from "@/components/shipments/address-fields";
import { PackageFields } from "@/components/shipments/package-fields";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { ErrorBanner } from "@/components/feedback/error-banner";
import { Skeleton } from "@/components/ui/skeleton";

export default function EditShipmentPage({
  params,
}: {
  params: Promise<{ shipmentId: string }>;
}) {
  const { shipmentId } = use(params);
  const detail = useShipmentDetail(shipmentId);

  if (detail.isLoading) return <Skeleton className="mx-auto h-96 max-w-3xl" />;
  if (detail.isError)
    return (
      <div className="mx-auto max-w-3xl">
        <ErrorBanner error={detail.error} />
      </div>
    );
  if (!detail.data) return null;
  if (detail.data.status !== "CREATED") {
    return (
      <div className="mx-auto max-w-3xl space-y-4">
        <h1 className="text-2xl font-semibold">Edit shipment</h1>
        <p className="text-muted-foreground">
          This shipment can no longer be edited.
        </p>
      </div>
    );
  }
  return <EditForm shipment={detail.data} shipmentId={shipmentId} />;
}

function toAddressDefaults(a: AddressValueView) {
  return {
    contactName: a.contactName,
    contactPhone: a.contactPhone,
    line1: a.line1,
    line2: a.line2 ?? "",
    city: a.city,
    stateOrProvince: a.stateOrProvince,
    postalCode: a.postalCode,
    countryCode: a.countryCode,
    instructions: a.instructions ?? "",
  };
}

function EditForm({
  shipment,
  shipmentId,
}: {
  shipment: ShipmentDetailView;
  shipmentId: string;
}) {
  const router = useRouter();
  const [conflict, setConflict] = useState(false);
  const [serverError, setServerError] = useState<unknown>(null);

  // Only full addresses can seed an edit form; a customer always sees full.
  const pickup = isFullAddress(shipment.pickupAddress)
    ? shipment.pickupAddress
    : null;
  const delivery = isFullAddress(shipment.deliveryAddress)
    ? shipment.deliveryAddress
    : null;

  const form = useForm<ShipmentPatchRequest>({
    resolver: zodResolver(shipmentPatchRequestSchema),
    defaultValues: {
      version: shipment.version,
      serviceLevel: shipment.serviceLevel,
      package: shipment.package,
      pickupAddress: pickup ? toAddressDefaults(pickup) : undefined,
      deliveryAddress: delivery ? toAddressDefaults(delivery) : undefined,
    },
  });

  // Keep the version field in sync if the detail refreshes after a conflict.
  useEffect(() => {
    form.setValue("version", shipment.version);
  }, [shipment.version, form]);

  const mutation = useVersionedMutation<ShipmentPatchRequest, ShipmentDetailView>(
    {
      shipmentId,
      method: "PATCH",
      path: `/shipments/${shipmentId}`,
      onConflict: () => setConflict(true),
    },
  );

  const onSubmit = form.handleSubmit((values) => {
    setConflict(false);
    setServerError(null);
    mutation.mutate(values, {
      onSuccess: () => router.replace(`/shipments/${shipmentId}`),
      onError: (e) => setServerError(e),
    });
  });

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <h1 className="text-2xl font-semibold tracking-tight">Edit shipment</h1>
      {conflict ? (
        <p role="alert" className="text-sm text-destructive">
          This shipment changed since it was loaded and has been refreshed.
          Review your changes and submit again.
        </p>
      ) : null}
      <form onSubmit={onSubmit} noValidate className="space-y-6">
        <div className="space-y-1.5">
          <Label htmlFor="serviceLevel">Service level</Label>
          <select
            id="serviceLevel"
            className="h-9 w-full rounded-lg border border-input bg-transparent px-2.5 text-sm"
            {...form.register("serviceLevel")}
          >
            {SERVICE_LEVELS.map((level) => (
              <option key={level} value={level}>
                {level.replace(/_/g, " ")}
              </option>
            ))}
          </select>
        </div>
        <PackageFields
          prefix="package"
          register={form.register}
          errors={form.formState.errors}
        />
        <AddressFields
          legend="Pickup address"
          prefix="pickupAddress"
          register={form.register}
          errors={form.formState.errors}
        />
        <AddressFields
          legend="Delivery address"
          prefix="deliveryAddress"
          register={form.register}
          errors={form.formState.errors}
        />
        {serverError && !conflict ? <ErrorBanner error={serverError} /> : null}
        <div className="flex gap-3">
          <Button type="submit" disabled={mutation.isPending}>
            {mutation.isPending ? "Saving…" : "Save changes"}
          </Button>
          <Button
            type="button"
            variant="outline"
            onClick={() => router.push(`/shipments/${shipmentId}`)}
          >
            Cancel
          </Button>
        </div>
      </form>
    </div>
  );
}
