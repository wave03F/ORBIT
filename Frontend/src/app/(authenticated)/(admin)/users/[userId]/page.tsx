"use client";

import { use, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { apiRequest } from "@/lib/api/client";
import { userKeys } from "@/lib/api/query-keys";
import { useAdminUser } from "@/hooks/queries/use-admin";
import { isApiError } from "@/lib/errors/api-error";
import { toastSuccess, toastError } from "@/lib/toast";
import type { UserView } from "@/lib/auth/types";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { ErrorBanner } from "@/components/feedback/error-banner";
import { Skeleton } from "@/components/ui/skeleton";
import { formatDateTime } from "@/lib/format/shipment-format";

export default function AdminUserDetailPage({
  params,
}: {
  params: Promise<{ userId: string }>;
}) {
  const { userId } = use(params);
  const query = useAdminUser(userId);

  if (query.isLoading) return <Skeleton className="mx-auto h-72 max-w-2xl" />;
  if (query.isError)
    return (
      <div className="mx-auto max-w-2xl">
        <ErrorBanner error={query.error} title="Couldn't load this user" />
      </div>
    );
  if (!query.data) return null;
  return <Body user={query.data} userId={userId} />;
}

function Body({ user, userId }: { user: UserView; userId: string }) {
  const queryClient = useQueryClient();
  const [error, setError] = useState<unknown>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const setStatus = useMutation({
    mutationFn: (isActive: boolean) =>
      apiRequest<UserView>(`/admin/users/${userId}/status`, {
        method: "PATCH",
        body: { isActive },
      }),
    onSuccess: (updated) => {
      queryClient.setQueryData(userKeys.detail(userId), updated);
      queryClient.invalidateQueries({ queryKey: userKeys.all });
      setNotice("Status updated.");
      toastSuccess(updated.isActive ? "User activated." : "User deactivated.");
    },
    onError: (e) => {
      if (isApiError(e) && e.code === "ASSIGNMENT_CONFLICT") {
        const msg =
          "This courier has active assignments and can't be deactivated yet.";
        setNotice(msg);
        toastError(e, msg);
        return;
      }
      setError(e);
      toastError(e);
    },
  });

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <h1 className="text-2xl font-semibold tracking-tight">
        {user.firstName} {user.lastName}
      </h1>
      <Card>
        <CardHeader>
          <CardTitle>
            <h2>{user.email}</h2>
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <dl className="grid grid-cols-2 gap-x-4 gap-y-1 text-sm">
            <dt className="text-muted-foreground">Role</dt>
            <dd>{user.role}</dd>
            <dt className="text-muted-foreground">Status</dt>
            <dd>
              <Badge variant={user.isActive ? "default" : "destructive"}>
                {user.isActive ? "Active" : "Inactive"}
              </Badge>
            </dd>
            <dt className="text-muted-foreground">Phone</dt>
            <dd>{user.phone}</dd>
            <dt className="text-muted-foreground">Last login</dt>
            <dd>{formatDateTime(user.lastLoginAt)}</dd>
            <dt className="text-muted-foreground">Created</dt>
            <dd>{formatDateTime(user.createdAt)}</dd>
          </dl>

          <div className="flex items-center gap-3">
            <Button
              variant={user.isActive ? "destructive" : "default"}
              disabled={setStatus.isPending}
              onClick={() => {
                setError(null);
                setNotice(null);
                setStatus.mutate(!user.isActive);
              }}
            >
              {setStatus.isPending
                ? "Saving…"
                : user.isActive
                  ? "Deactivate"
                  : "Activate"}
            </Button>
            {notice ? (
              <p role="status" className="text-sm text-muted-foreground">
                {notice}
              </p>
            ) : null}
          </div>
          {error ? <ErrorBanner error={error} /> : null}
        </CardContent>
      </Card>
    </div>
  );
}
