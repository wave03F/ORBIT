"use client";

import { use, useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useQueryClient } from "@tanstack/react-query";
import { apiRequest } from "@/lib/api/client";
import { customerKeys } from "@/lib/api/query-keys";
import { useAdminCustomer, type CustomerView } from "@/hooks/queries/use-admin";
import {
  customerUpdateSchema,
  type CustomerUpdate,
} from "@/lib/validation/customer.schema";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { FormField } from "@/components/forms/form-field";
import { ErrorBanner } from "@/components/feedback/error-banner";
import { Skeleton } from "@/components/ui/skeleton";
import { formatDateTime } from "@/lib/format/shipment-format";

export default function AdminCustomerDetailPage({
  params,
}: {
  params: Promise<{ customerId: string }>;
}) {
  const { customerId } = use(params);
  const query = useAdminCustomer(customerId);

  if (query.isLoading) return <Skeleton className="mx-auto h-72 max-w-2xl" />;
  if (query.isError)
    return (
      <div className="mx-auto max-w-2xl">
        <ErrorBanner error={query.error} title="Couldn't load this customer" />
      </div>
    );
  if (!query.data) return null;
  return <Body customer={query.data} customerId={customerId} />;
}

function Body({
  customer,
  customerId,
}: {
  customer: CustomerView;
  customerId: string;
}) {
  const queryClient = useQueryClient();
  const [serverError, setServerError] = useState<unknown>(null);
  const [saved, setSaved] = useState(false);

  const form = useForm<CustomerUpdate>({
    resolver: zodResolver(customerUpdateSchema),
    defaultValues: { companyName: customer.companyName },
  });

  const onSubmit = form.handleSubmit(async (values) => {
    setServerError(null);
    setSaved(false);
    try {
      const updated = await apiRequest<CustomerView>(
        `/customers/${customerId}`,
        { method: "PATCH", body: values },
      );
      queryClient.setQueryData(customerKeys.detail(customerId), updated);
      queryClient.invalidateQueries({ queryKey: customerKeys.all });
      setSaved(true);
    } catch (error) {
      setServerError(error);
    }
  });

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <h1 className="text-2xl font-semibold tracking-tight">
        {customer.user.firstName} {customer.user.lastName}
      </h1>
      <Card>
        <CardHeader>
          <CardTitle>
            <h2>{customer.user.email}</h2>
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <dl className="grid grid-cols-2 gap-x-4 gap-y-1 text-sm">
            <dt className="text-muted-foreground">Phone</dt>
            <dd>{customer.user.phone}</dd>
            <dt className="text-muted-foreground">Created</dt>
            <dd>{formatDateTime(customer.createdAt)}</dd>
          </dl>
          <form onSubmit={onSubmit} noValidate className="space-y-4">
            <FormField
              label="Company name"
              hint="Leave blank to clear it."
              registration={form.register("companyName", {
                setValueAs: (v) => (v === "" ? null : v),
              })}
              error={form.formState.errors.companyName}
            />
            {serverError ? <ErrorBanner error={serverError} /> : null}
            {saved ? (
              <p role="status" className="text-sm text-primary">
                Customer updated.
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
