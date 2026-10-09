"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import {
  registerRequestSchema,
  type RegisterRequest,
} from "@/lib/validation/auth.schema";
import { useAuth } from "@/components/providers/auth-provider";
import { isApiError } from "@/lib/errors/api-error";
import { Card, CardContent } from "@/components/ui/card";
import { OrbitBackground } from "@/components/brand/orbit-background";
import { OrbitLogo } from "@/components/brand/orbit-logo";
import { FormField } from "@/components/forms/form-field";
import { RetryAfterCountdown } from "@/components/feedback/retry-after-countdown";

const FIELD_NAMES: (keyof RegisterRequest)[] = [
  "email",
  "password",
  "firstName",
  "lastName",
  "phone",
  "companyName",
];

export default function RegisterPage() {
  const router = useRouter();
  const { register: registerUser } = useAuth();
  const [formError, setFormError] = useState<string | null>(null);
  const [retryAfter, setRetryAfter] = useState<number | null>(null);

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
    setFormError(null);
    setRetryAfter(null);
    // Drop an empty optional companyName so it is omitted, not sent as "".
    const payload: RegisterRequest = { ...values };
    if (!payload.companyName) delete payload.companyName;
    try {
      await registerUser(payload);
      router.replace("/dashboard");
    } catch (error) {
      if (isApiError(error)) {
        if (error.code === "RATE_LIMITED") {
          setRetryAfter(error.retryAfterSeconds ?? 60);
          return;
        }
        if (error.code === "DUPLICATE_RESOURCE") {
          form.setError("email", {
            message: "An account with this email already exists.",
          });
          return;
        }
        if (error.code === "VALIDATION_ERROR" && error.details) {
          // Map field-level server errors onto the matching form fields
          // 1:1 (Requirement 17.2).
          let mapped = false;
          for (const name of FIELD_NAMES) {
            const detail = (error.details as Record<string, unknown>)[name];
            if (typeof detail === "string") {
              form.setError(name, { message: detail });
              mapped = true;
            } else if (Array.isArray(detail) && typeof detail[0] === "string") {
              form.setError(name, { message: detail[0] as string });
              mapped = true;
            }
          }
          if (mapped) return;
        }
      }
      setFormError("Something went wrong. Please try again.");
    }
  });

  const disabled = form.formState.isSubmitting || retryAfter !== null;

  return (
    <OrbitBackground className="flex min-h-screen flex-col">
      <header className="flex h-16 items-center px-6">
        <OrbitLogo size="sm" />
      </header>
      <main className="flex flex-1 items-center justify-center p-6">
        <div className="w-full max-w-md">
          <div className="mb-6 text-center">
            <p className="mb-2 text-[10px] font-medium uppercase tracking-[0.33em] text-indigo-400">
              Good things, on their way
            </p>
            <h1 className="text-4xl font-medium tracking-tight text-indigo-950 dark:text-slate-50">
              Create your{" "}
              <em className="font-serif not-italic text-amber-500">account</em>
            </h1>
          </div>
          <Card className="w-full">
            <CardContent className="pt-6">
              <form onSubmit={onSubmit} noValidate className="space-y-4">
            <FormField
              label="Email"
              type="email"
              autoComplete="email"
              registration={form.register("email")}
              error={form.formState.errors.email}
              disabled={disabled}
            />
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <FormField
                label="First name"
                autoComplete="given-name"
                registration={form.register("firstName")}
                error={form.formState.errors.firstName}
                disabled={disabled}
              />
              <FormField
                label="Last name"
                autoComplete="family-name"
                registration={form.register("lastName")}
                error={form.formState.errors.lastName}
                disabled={disabled}
              />
            </div>
            <FormField
              label="Phone"
              type="tel"
              autoComplete="tel"
              placeholder="+15551234567"
              hint="Include the country code, e.g. +1."
              registration={form.register("phone")}
              error={form.formState.errors.phone}
              disabled={disabled}
            />
            <FormField
              label="Company name (optional)"
              autoComplete="organization"
              registration={form.register("companyName")}
              error={form.formState.errors.companyName}
              disabled={disabled}
            />
            <FormField
              label="Password"
              type="password"
              autoComplete="new-password"
              hint="At least 8 characters with upper, lower, a digit, and a symbol."
              registration={form.register("password")}
              error={form.formState.errors.password}
              disabled={disabled}
            />
            {formError ? (
              <p role="alert" className="text-sm text-destructive">
                {formError}
              </p>
            ) : null}
            {retryAfter !== null ? (
              <RetryAfterCountdown
                key={retryAfter}
                seconds={retryAfter}
                onElapsed={() => setRetryAfter(null)}
              />
            ) : null}
            <button
              type="submit"
              disabled={disabled}
              className="inline-flex min-h-11 w-full items-center justify-center rounded-full bg-amber-500 px-7 text-sm font-medium text-indigo-950 transition-colors hover:bg-amber-400 disabled:opacity-50"
            >
              {form.formState.isSubmitting ? "Creating account…" : "Create account"}
            </button>
          </form>
          <p className="mt-4 text-center text-sm text-muted-foreground">
            Already have an account?{" "}
            <Link href="/login" className="text-indigo-600 underline-offset-4 hover:underline">
              Sign in
            </Link>
          </p>
            </CardContent>
          </Card>
        </div>
      </main>
    </OrbitBackground>
  );
}
