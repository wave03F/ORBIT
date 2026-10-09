"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useQueryClient } from "@tanstack/react-query";
import { apiRequest } from "@/lib/api/client";
import { courierKeys } from "@/lib/api/query-keys";
import {
  courierCreateRequestSchema,
  VEHICLE_TYPES,
  type CourierCreateRequest,
} from "@/lib/validation/courier.schema";
import { isApiError } from "@/lib/errors/api-error";
import type { CourierView } from "@/hooks/queries/use-courier";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { FormField } from "@/components/forms/form-field";
import { ErrorBanner } from "@/components/feedback/error-banner";

export default function NewCourierPage() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const [serverError, setServerError] = useState<unknown>(null);

  const form = useForm<CourierCreateRequest>({
    resolver: zodResolver(courierCreateRequestSchema),
    defaultValues: {
      email: "",
      password: "",
      firstName: "",
      lastName: "",
      phone: "",
      employeeCode: "",
      vehicleType: "BICYCLE",
      vehiclePlate: "",
    },
  });

  const onSubmit = form.handleSubmit(async (values) => {
    setServerError(null);
    const payload: CourierCreateRequest = { ...values };
    if (!payload.vehiclePlate) delete payload.vehiclePlate;
    try {
      const created = await apiRequest<CourierView>("/couriers", {
        method: "POST",
        body: payload,
      });
      queryClient.invalidateQueries({ queryKey: courierKeys.all });
      router.replace(`/couriers/${created.id}`);
    } catch (error) {
      setServerError(error);
      if (isApiError(error) && error.code === "DUPLICATE_RESOURCE") {
        form.setError("employeeCode", {
          message: "Email or employee code already exists.",
        });
      }
    }
  });

  return (
    <div className="mx-auto max-w-md space-y-6">
      <h1 className="text-2xl font-semibold tracking-tight">New courier</h1>
      <form onSubmit={onSubmit} noValidate className="space-y-4">
        <FormField
          label="Email"
          type="email"
          registration={form.register("email")}
          error={form.formState.errors.email}
        />
        <div className="grid grid-cols-2 gap-4">
          <FormField
            label="First name"
            registration={form.register("firstName")}
            error={form.formState.errors.firstName}
          />
          <FormField
            label="Last name"
            registration={form.register("lastName")}
            error={form.formState.errors.lastName}
          />
        </div>
        <FormField
          label="Phone"
          type="tel"
          placeholder="+15551234567"
          registration={form.register("phone")}
          error={form.formState.errors.phone}
        />
        <FormField
          label="Employee code"
          placeholder="ORB-C-ABC123"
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
          label="Vehicle plate (optional)"
          registration={form.register("vehiclePlate")}
          error={form.formState.errors.vehiclePlate}
        />
        <FormField
          label="Temporary password"
          type="password"
          hint="At least 8 chars with upper, lower, a digit, and a symbol."
          registration={form.register("password")}
          error={form.formState.errors.password}
        />
        {serverError ? <ErrorBanner error={serverError} /> : null}
        <div className="flex gap-3">
          <Button type="submit" disabled={form.formState.isSubmitting}>
            {form.formState.isSubmitting ? "Creating…" : "Create courier"}
          </Button>
          <Button
            type="button"
            variant="outline"
            onClick={() => router.push("/couriers")}
          >
            Cancel
          </Button>
        </div>
      </form>
    </div>
  );
}
