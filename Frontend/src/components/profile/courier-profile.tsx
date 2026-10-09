"use client";

import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { apiRequest } from "@/lib/api/client";
import { courierKeys } from "@/lib/api/query-keys";
import { useCourierMe, type CourierView } from "@/hooks/queries/use-courier";
import { toastSuccess, toastError } from "@/lib/toast";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { ErrorBanner } from "@/components/feedback/error-banner";
import { Skeleton } from "@/components/ui/skeleton";
import { useT } from "@/components/providers/i18n-provider";

export function CourierProfile() {
  const me = useCourierMe();
  const t = useT();
  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-semibold tracking-tight">{t("nav.profile")}</h1>
      {me.isLoading ? (
        <Skeleton className="h-56 w-full" />
      ) : me.isError ? (
        <ErrorBanner error={me.error} title={t("acct.couldntLoad")} />
      ) : me.data ? (
        <Body courier={me.data} />
      ) : null}
    </div>
  );
}

function Body({ courier }: { courier: CourierView }) {
  const queryClient = useQueryClient();
  const [error, setError] = useState<unknown>(null);
  const t = useT();

  const toggle = useMutation({
    mutationFn: (isAvailable: boolean) =>
      apiRequest<CourierView>("/couriers/me/availability", {
        method: "PATCH",
        body: { isAvailable },
      }),
    onSuccess: (updated) => {
      queryClient.setQueryData(courierKeys.me(), updated);
      toastSuccess(
        updated.isAvailable ? "You're now available." : "You're now offline.",
      );
    },
    onError: (e) => {
      setError(e);
      toastError(e);
    },
  });

  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h2>
            {courier.user.firstName} {courier.user.lastName}
          </h2>
        </CardTitle>
        <CardDescription>{courier.user.email}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <dl className="grid grid-cols-2 gap-x-4 gap-y-1 text-sm">
          <dt className="text-muted-foreground">{t("prof.employeeCode")}</dt>
          <dd>{courier.employeeCode}</dd>
          <dt className="text-muted-foreground">{t("prof.vehicle")}</dt>
          <dd>
            {courier.vehicleType}
            {courier.vehiclePlate ? ` · ${courier.vehiclePlate}` : ""}
          </dd>
          <dt className="text-muted-foreground">{t("acct.phone")}</dt>
          <dd>{courier.user.phone}</dd>
        </dl>

        <div className="flex items-center justify-between rounded-lg border p-4">
          <div>
            <p className="text-sm font-medium">{t("prof.availability")}</p>
            <p className="text-sm text-muted-foreground">
              {courier.isAvailable
                ? t("prof.available")
                : t("prof.offline")}
            </p>
          </div>
          <Button
            variant={courier.isAvailable ? "outline" : "default"}
            disabled={toggle.isPending}
            aria-pressed={courier.isAvailable}
            onClick={() => {
              setError(null);
              toggle.mutate(!courier.isAvailable);
            }}
          >
            {toggle.isPending
              ? t("common.saving")
              : courier.isAvailable
                ? t("prof.goOffline")
                : t("prof.goAvailable")}
          </Button>
        </div>
        {error ? <ErrorBanner error={error} /> : null}
      </CardContent>
    </Card>
  );
}
