"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import {
  loginRequestSchema,
  type LoginRequest,
} from "@/lib/validation/auth.schema";
import { useAuth } from "@/components/providers/auth-provider";
import { isApiError } from "@/lib/errors/api-error";
import { Card, CardContent } from "@/components/ui/card";
import { OrbitBackground } from "@/components/brand/orbit-background";
import { OrbitLogo } from "@/components/brand/orbit-logo";
import { FormField } from "@/components/forms/form-field";
import { RetryAfterCountdown } from "@/components/feedback/retry-after-countdown";

export default function LoginPage() {
  const router = useRouter();
  const { login } = useAuth();
  const [formError, setFormError] = useState<string | null>(null);
  const [retryAfter, setRetryAfter] = useState<number | null>(null);

  const form = useForm<LoginRequest>({
    resolver: zodResolver(loginRequestSchema),
    defaultValues: { email: "", password: "" },
  });

  const onSubmit = form.handleSubmit(async (values) => {
    setFormError(null);
    setRetryAfter(null);
    try {
      await login(values);
      router.replace("/dashboard");
    } catch (error) {
      if (isApiError(error)) {
        if (error.code === "RATE_LIMITED") {
          setRetryAfter(error.retryAfterSeconds ?? 60);
          return;
        }
        // Generic messaging for any auth failure (Requirement 2.5): never
        // reveal whether the email exists.
        if (
          error.code === "INVALID_CREDENTIALS" ||
          error.code === "VALIDATION_ERROR" ||
          error.code === "FORBIDDEN"
        ) {
          setFormError("Email or password is incorrect.");
          return;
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
              Welcome back
            </p>
            <h1 className="text-4xl font-medium tracking-tight text-indigo-950 dark:text-slate-50">
              Sign <em className="font-serif not-italic text-amber-500">in</em>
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
                <FormField
                  label="Password"
                  type="password"
                  autoComplete="current-password"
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
                  {form.formState.isSubmitting ? "Signing in…" : "Sign in"}
                </button>
              </form>
              <p className="mt-4 text-center text-sm text-muted-foreground">
                Don&apos;t have an account?{" "}
                <Link href="/register" className="text-indigo-600 underline-offset-4 hover:underline">
                  Create one
                </Link>
              </p>
            </CardContent>
          </Card>
        </div>
      </main>
    </OrbitBackground>
  );
}
