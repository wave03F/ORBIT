"use client";

import { use, useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useQueryClient } from "@tanstack/react-query";
import { apiRequest } from "@/lib/api/client";
import { courierKeys } from "@/lib/api/query-keys";
import { useAdminCourier } from "@/hooks/queries/use-admin";
import type { CourierView } from "@/hooks/queries/use-courier";
import {
  courierUpdateRequestSchema,
  VEHICLE_TYPES,
  type CourierUpdateRequest,
} from "@/lib/validation/courier.schema";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { FormField } from "@/components/forms/form-field";
import { ErrorBanner } from "@/components/feedback/error-banner";
import { Skeleton } from "@/components/ui/skeleton";

export default function AdminCourierDetailPage({
  params,
}: {
  params: Promise<{ courierId: string }>;
}) {
  const { courierId } = use(params);
  const query = useAdminCourier(courierId);

  if (query.isLoading) return <Skeleton className="mx-auto h-80 max-w-2xl" />;
  if (query.isError)
    return (
      <div className="mx-auto max-w-2xl">
        <ErrorBanner error={query.error} title="Couldn't load this courier" />
      </div>
    );
  if (!query.data) return null;
  return <Body courier={query.data} courierId={courierId} />;
}

function Body({
  courier,
  courierId,
}: {
  courier: CourierView;
  courierId: string;
}) {
  const queryClient = useQueryClient();
  const [serverError, setServerError] = useState<unknown>(null);
  const [saved, setSaved] = useState(false);

  const form = useForm<CourierUpdateRequest>({
    resolver: zodResolver(courierUpdateRequestSchema),
    defaultValues: {
      employeeCode: courier.employeeCode,
      vehicleType: courier.vehicleType,
      vehiclePlate: courier.vehiclePlate ?? undefined,
    },
  });

  const onSubmit = form.handleSubmit(async (values) => {
    setServerError(null);
    setSaved(false);
    try {
      const updated = await apiRequest<CourierView>(`/couriers/${courierId}`, {
        method: "PATCH",
        body: values,
      });
      queryClient.setQueryData(courierKeys.detail(courierId), updated);
      queryClient.invalidateQueries({ queryKey: courierKeys.all });
      setSaved(true);
    } catch (error) {
      setServerError(error);
    }
  });

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <h1 className="text-2xl font-semibold tracking-tight">
        {courier.user.firstName} {courier.user.lastName}
      </h1>
      <Card>
        <CardHeader>
          <CardTitle>
            <h2>{courier.user.email}</h2>
          </CardTitle>
        </CardHeader>
        <CardContent>
          <form onSubmit={onSubmit} noValidate className="space-y-4">
            <FormField
              label="Employee code"
              registration={form.register("employeeCode")}
              error={form.formState.errors.employeeCode}
            />
            <div className="space-y-1.5">
              <Label htmlFor="vehicleType">Vehicle type</Label>
              <select
                id="vehicleType"
                className="h-9 w-full rounded-lg border border-input bg-transparent px-2.5 text-sm"
                {...form.register("vehicleType")}
              >
                {VEHICLE_TYPES.map((v) => (
                  <option key={v} value={v}>
                    {v}
                  </option>
                ))}
              </select>
            </div>
            <FormField
              label="Vehicle plate"
              registration={form.register("vehiclePlate")}
              error={form.formState.errors.vehiclePlate}
            />
            {serverError ? <ErrorBanner error={serverError} /> : null}
            {saved ? (
              <p role="status" className="text-sm text-primary">
                Courier updated.
              </p>
            ) : null}
            <Button type="submit" disabled={form.formState.isSubmitting}>
              {form.formState.isSubmitting ? "Saving…" : "Save changes"}
            </Button>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
