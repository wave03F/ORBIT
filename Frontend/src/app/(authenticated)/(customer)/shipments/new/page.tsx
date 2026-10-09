"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useQueryClient } from "@tanstack/react-query";
import { apiRequest } from "@/lib/api/client";
import { shipmentKeys } from "@/lib/api/query-keys";
import {
  shipmentCreateRequestSchema,
  SERVICE_LEVELS,
  type ShipmentCreateRequest,
} from "@/lib/validation/shipment.schema";
import { isApiError } from "@/lib/errors/api-error";
import { toastSuccess, toastError } from "@/lib/toast";
import type { ShipmentDetailView } from "@/lib/shipments/types";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { AddressFields } from "@/components/shipments/address-fields";
import { PackageFields } from "@/components/shipments/package-fields";
import { ErrorBanner } from "@/components/feedback/error-banner";
import { useT } from "@/components/providers/i18n-provider";

export default function NewShipmentPage() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const [serverError, setServerError] = useState<unknown>(null);
  const t = useT();

  const form = useForm<ShipmentCreateRequest>({
    resolver: zodResolver(shipmentCreateRequestSchema),
    defaultValues: {
      serviceLevel: "STANDARD",
    },
  });

  const onSubmit = form.handleSubmit(async (values) => {
    setServerError(null);
    try {
      const created = await apiRequest<ShipmentDetailView>("/shipments", {
        method: "POST",
        body: values,
      });
      queryClient.invalidateQueries({ queryKey: shipmentKeys.all });
      toastSuccess("Shipment created.");
      router.replace(`/shipments/${created.id}`);
    } catch (error) {
      setServerError(error);
      toastError(error);
      // Equivalent pickup/delivery address is a 400 the backend surfaces as
      // VALIDATION_ERROR; show it inline (Requirement 5.5).
      if (
        isApiError(error) &&
        error.code === "VALIDATION_ERROR" &&
        error.details
      ) {
        const details = error.details as Record<string, unknown>;
        for (const key of Object.keys(details)) {
          const message = details[key];
          if (typeof message === "string") {
            form.setError(key as keyof ShipmentCreateRequest, { message });
          }
        }
      }
    }
  });

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <h1 className="text-2xl font-semibold tracking-tight">{t("sc.title")}</h1>
      <form onSubmit={onSubmit} noValidate className="space-y-6">
        <div className="space-y-1.5">
          <Label htmlFor="serviceLevel">{t("sc.serviceLevel")}</Label>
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

        {serverError ? <ErrorBanner error={serverError} /> : null}

        <div className="flex gap-3">
          <Button type="submit" disabled={form.formState.isSubmitting}>
            {form.formState.isSubmitting ? t("sc.creating") : t("sc.createShipment")}
          </Button>
          <Button
            type="button"
            variant="outline"
            onClick={() => router.push("/shipments")}
          >
            {t("common.cancel")}
          </Button>
        </div>
      </form>
    </div>
  );
}
