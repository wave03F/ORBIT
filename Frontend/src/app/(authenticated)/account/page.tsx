"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { apiRequest } from "@/lib/api/client";
import { userKeys } from "@/lib/api/query-keys";
import { useAuth } from "@/components/providers/auth-provider";
import { isApiError } from "@/lib/errors/api-error";
import {
  userProfileUpdateSchema,
  type UserProfileUpdate,
} from "@/lib/validation/user.schema";
import {
  passwordChangeRequestSchema,
  type PasswordChangeRequest,
} from "@/lib/validation/auth.schema";
import type { UserView } from "@/lib/auth/types";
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

export default function AccountPage() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const { logout, logoutEverywhere } = useAuth();
  const t = useT();

  const meQuery = useQuery({
    queryKey: userKeys.me(),
    queryFn: () => apiRequest<UserView>("/users/me", { method: "GET" }),
  });

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <h1 className="text-2xl font-semibold tracking-tight">{t("acct.title")}</h1>

      {meQuery.isLoading ? (
        <Skeleton className="h-48 w-full" />
      ) : meQuery.isError ? (
        <ErrorBanner error={meQuery.error} title={t("acct.couldntLoad")} />
      ) : meQuery.data ? (
        <ProfileCard
          user={meQuery.data}
          onSaved={() =>
            queryClient.invalidateQueries({ queryKey: userKeys.me() })
          }
        />
      ) : null}

      <PasswordCard
        onChanged={async () => {
          // Requirement 3.5: a password change forces a logout everywhere.
          await logout();
          router.replace("/login");
        }}
      />

      <SecurityCard
        onSignOutEverywhere={async () => {
          await logoutEverywhere();
          router.replace("/login");
        }}
      />
    </div>
  );
}

function SecurityCard({
  onSignOutEverywhere,
}: {
  onSignOutEverywhere: () => Promise<void>;
}) {
  const [pending, setPending] = useState(false);
  const t = useT();
  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h2>{t("acct.security")}</h2>
        </CardTitle>
        <CardDescription>{t("acct.securityDesc")}</CardDescription>
      </CardHeader>
      <CardContent>
        <Button
          variant="outline"
          disabled={pending}
          onClick={async () => {
            setPending(true);
            try {
              await onSignOutEverywhere();
            } finally {
              setPending(false);
            }
          }}
        >
          {pending ? t("common.saving") : t("acct.signOutEverywhere")}
        </Button>
      </CardContent>
    </Card>
  );
}

function ProfileCard({
  user,
  onSaved,
}: {
  user: UserView;
  onSaved: () => void;
}) {
  const [serverError, setServerError] = useState<unknown>(null);
  const [saved, setSaved] = useState(false);
  const t = useT();
  const form = useForm<UserProfileUpdate>({
    resolver: zodResolver(userProfileUpdateSchema),
    defaultValues: {
      firstName: user.firstName,
      lastName: user.lastName,
      phone: user.phone,
    },
  });

  const onSubmit = form.handleSubmit(async (values) => {
    setServerError(null);
    setSaved(false);
    try {
      await apiRequest<UserView>("/users/me", { method: "PATCH", body: values });
      setSaved(true);
      onSaved();
    } catch (error) {
      setServerError(error);
      if (isApiError(error) && error.code === "VALIDATION_ERROR" && error.details) {
        for (const name of ["firstName", "lastName", "phone"] as const) {
          const detail = (error.details as Record<string, unknown>)[name];
          if (typeof detail === "string") form.setError(name, { message: detail });
        }
      }
    }
  });

  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h2>{t("acct.profile")}</h2>
        </CardTitle>
        <CardDescription>{user.email}</CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={onSubmit} noValidate className="space-y-4">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <FormField
              label={t("acct.firstName")}
              registration={form.register("firstName")}
              error={form.formState.errors.firstName}
            />
            <FormField
              label={t("acct.lastName")}
              registration={form.register("lastName")}
              error={form.formState.errors.lastName}
            />
          </div>
          <FormField
            label={t("acct.phone")}
            type="tel"
            registration={form.register("phone")}
            error={form.formState.errors.phone}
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

function PasswordCard({ onChanged }: { onChanged: () => void }) {
  const [serverError, setServerError] = useState<unknown>(null);
  const t = useT();
  const form = useForm<PasswordChangeRequest>({
    resolver: zodResolver(passwordChangeRequestSchema),
    defaultValues: { currentPassword: "", newPassword: "" },
  });

  const onSubmit = form.handleSubmit(async (values) => {
    setServerError(null);
    try {
      await apiRequest("/users/me/password", { method: "PATCH", body: values });
      await onChanged();
    } catch (error) {
      setServerError(error);
      if (isApiError(error) && error.code === "INVALID_CREDENTIALS") {
        form.setError("currentPassword", {
          message: "Current password is incorrect.",
        });
      }
    }
  });

  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h2>{t("acct.changePassword")}</h2>
        </CardTitle>
        <CardDescription>{t("acct.changePasswordDesc")}</CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={onSubmit} noValidate className="space-y-4">
          <FormField
            label={t("acct.currentPassword")}
            type="password"
            autoComplete="current-password"
            registration={form.register("currentPassword")}
            error={form.formState.errors.currentPassword}
          />
          <FormField
            label={t("acct.newPassword")}
            type="password"
            autoComplete="new-password"
            hint={t("reg.passwordHint")}
            registration={form.register("newPassword")}
            error={form.formState.errors.newPassword}
          />
          {serverError ? <ErrorBanner error={serverError} /> : null}
          <Button type="submit" disabled={form.formState.isSubmitting}>
            {form.formState.isSubmitting ? t("acct.updating") : t("acct.changePassword")}
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}
