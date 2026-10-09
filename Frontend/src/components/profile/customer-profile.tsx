"use client";

import { useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { apiRequest } from "@/lib/api/client";
import { customerKeys } from "@/lib/api/query-keys";
import {
  customerUpdateSchema,
  type CustomerUpdate,
} from "@/lib/validation/customer.schema";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { FormField } from "@/components/forms/form-field";
import { ErrorBanner } from "@/components/feedback/error-banner";
import { Skeleton } from "@/components/ui/skeleton";
import { useT } from "@/components/providers/i18n-provider";

interface CustomerView {
  id: string;
  companyName: string | null;
  user: { email: string; firstName: string; lastName: string };
}

export function CustomerProfile() {
  const queryClient = useQueryClient();
  const t = useT();
  const meQuery = useQuery({
    queryKey: customerKeys.me(),
    queryFn: () => apiRequest<CustomerView>("/customers/me", { method: "GET" }),
  });

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-semibold tracking-tight">{t("prof.companyProfile")}</h1>
      {meQuery.isLoading ? (
        <Skeleton className="h-40 w-full" />
      ) : meQuery.isError ? (
        <ErrorBanner error={meQuery.error} title={t("acct.couldntLoad")} />
      ) : meQuery.data ? (
        <Form
          data={meQuery.data}
          onSaved={() =>
            queryClient.invalidateQueries({ queryKey: customerKeys.me() })
          }
        />
      ) : null}
    </div>
  );
}

function Form({ data, onSaved }: { data: CustomerView; onSaved: () => void }) {
  const [serverError, setServerError] = useState<unknown>(null);
  const [saved, setSaved] = useState(false);
  const t = useT();
  const form = useForm<CustomerUpdate>({
    resolver: zodResolver(customerUpdateSchema),
    defaultValues: { companyName: data.companyName },
  });

  const onSubmit = form.handleSubmit(async (values) => {
    setServerError(null);
    setSaved(false);
    try {
      await apiRequest("/customers/me", { method: "PATCH", body: values });
      setSaved(true);
      onSaved();
    } catch (error) {
      setServerError(error);
    }
  });

  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h2>{t("prof.details")}</h2>
        </CardTitle>
        <CardDescription>
          {data.user.firstName} {data.user.lastName} · {data.user.email}
        </CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={onSubmit} noValidate className="space-y-4">
          <FormField
            label={t("prof.companyName")}
            hint={t("prof.companyNameHint")}
            registration={form.register("companyName", {
              setValueAs: (v) => (v === "" ? null : v),
            })}
            error={form.formState.errors.companyName}
          />
          {serverError ? <ErrorBanner error={serverError} /> : null}
          {saved ? (
            <p role="status" className="text-sm text-primary">
              {t("acct.profileUpdated")}
            </p>
          ) : null}
          <Button type="submit" disabled={form.formState.isSubmitting}>
            {form.formState.isSubmitting ? t("common.saving") : t("common.save")}
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}
