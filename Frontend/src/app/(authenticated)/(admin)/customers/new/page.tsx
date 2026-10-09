"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useQueryClient } from "@tanstack/react-query";
import { apiRequest } from "@/lib/api/client";
import { customerKeys } from "@/lib/api/query-keys";
import {
  registerRequestSchema,
  type RegisterRequest,
} from "@/lib/validation/auth.schema";
import { isApiError } from "@/lib/errors/api-error";
import type { CustomerView } from "@/hooks/queries/use-admin";
import { Button } from "@/components/ui/button";
import { FormField } from "@/components/forms/form-field";
import { ErrorBanner } from "@/components/feedback/error-banner";

export default function NewCustomerPage() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const [serverError, setServerError] = useState<unknown>(null);

  const form = useForm<RegisterRequest>({
    resolver: zodResolver(registerRequestSchema),
    defaultValues: {
      email: "",
      password: "",
      firstName: "",
      lastName: "",
      phone: "",
      companyName: "",
    },
  });

  const onSubmit = form.handleSubmit(async (values) => {
    setServerError(null);
    const payload: RegisterRequest = { ...values };
    if (!payload.companyName) delete payload.companyName;
    try {
      const created = await apiRequest<CustomerView>("/customers", {
        method: "POST",
        body: payload,
      });
      queryClient.invalidateQueries({ queryKey: customerKeys.all });
      router.replace(`/customers/${created.id}`);
    } catch (error) {
      setServerError(error);
      if (isApiError(error) && error.code === "DUPLICATE_RESOURCE") {
        form.setError("email", {
          message: "An account with this email already exists.",
        });
      }
    }
  });

  return (
    <div className="mx-auto max-w-md space-y-6">
      <h1 className="text-2xl font-semibold tracking-tight">New customer</h1>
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
          label="Company name (optional)"
          registration={form.register("companyName")}
          error={form.formState.errors.companyName}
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
            {form.formState.isSubmitting ? "Creating…" : "Create customer"}
          </Button>
          <Button
            type="button"
            variant="outline"
            onClick={() => router.push("/customers")}
          >
            Cancel
          </Button>
        </div>
      </form>
    </div>
  );
}
