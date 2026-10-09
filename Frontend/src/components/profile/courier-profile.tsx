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

export function CourierProfile() {
  const me = useCourierMe();
  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-semibold tracking-tight">Profile</h1>
      {me.isLoading ? (
        <Skeleton className="h-56 w-full" />
      ) : me.isError ? (
        <ErrorBanner error={me.error} title="Couldn't load your profile" />
      ) : me.data ? (
        <Body courier={me.data} />
      ) : null}
    </div>
  );
}

function Body({ courier }: { courier: CourierView }) {
  const queryClient = useQueryClient();
  const [error, setError] = useState<unknown>(null);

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
          <dt className="text-muted-foreground">Employee code</dt>
          <dd>{courier.employeeCode}</dd>
          <dt className="text-muted-foreground">Vehicle</dt>
          <dd>
            {courier.vehicleType}
            {courier.vehiclePlate ? ` · ${courier.vehiclePlate}` : ""}
          </dd>
          <dt className="text-muted-foreground">Phone</dt>
          <dd>{courier.user.phone}</dd>
        </dl>

        <div className="flex items-center justify-between rounded-lg border p-4">
          <div>
            <p className="text-sm font-medium">Availability</p>
            <p className="text-sm text-muted-foreground">
              {courier.isAvailable
                ? "You're available for new assignments."
                : "You're not accepting new assignments."}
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
              ? "Saving…"
              : courier.isAvailable
                ? "Go offline"
                : "Go available"}
          </Button>
        </div>
        {error ? <ErrorBanner error={error} /> : null}
      </CardContent>
    </Card>
  );
}
