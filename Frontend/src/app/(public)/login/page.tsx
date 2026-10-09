"use client";

import { useEffect, useState } from "react";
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
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { OrbitBackground } from "@/components/brand/orbit-background";
import { OrbitLogo } from "@/components/brand/orbit-logo";
import { ThemeToggle } from "@/components/providers/theme-toggle";
import { LanguageToggle } from "@/components/providers/language-toggle";
import { useT } from "@/components/providers/i18n-provider";
import { FormField } from "@/components/forms/form-field";
import { RetryAfterCountdown } from "@/components/feedback/retry-after-countdown";

const REMEMBER_KEY = "orbit.rememberedEmail";

export default function LoginPage() {
  const router = useRouter();
  const { login } = useAuth();
  const t = useT();
  const [formError, setFormError] = useState<string | null>(null);
  const [retryAfter, setRetryAfter] = useState<number | null>(null);
  const [remember, setRemember] = useState(false);

  const form = useForm<LoginRequest>({
    resolver: zodResolver(loginRequestSchema),
    defaultValues: { email: "", password: "" },
  });

  // Prefill a remembered email (not the password) on mount.
  useEffect(() => {
    let saved: string | null = null;
    try {
      saved = window.localStorage.getItem(REMEMBER_KEY);
    } catch {
      /* storage unavailable */
    }
    if (saved) {
      queueMicrotask(() => {
        form.setValue("email", saved as string);
        setRemember(true);
      });
    }
  }, [form]);

  const onSubmit = form.handleSubmit(async (values) => {
    setFormError(null);
    setRetryAfter(null);
    // Persist (or clear) the remembered email — never the password.
    try {
      if (remember) window.localStorage.setItem(REMEMBER_KEY, values.email);
      else window.localStorage.removeItem(REMEMBER_KEY);
    } catch {
      /* storage unavailable */
    }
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
      <header className="flex h-16 items-center justify-between px-6">
        <OrbitLogo size="sm" />
        <div className="flex items-center gap-2">
          <LanguageToggle />
          <ThemeToggle />
        </div>
      </header>
      <main className="flex flex-1 items-center justify-center p-6">
        <div className="w-full max-w-md">
          <div className="mb-6 text-center">
            <p className="mb-2 text-[10px] font-medium uppercase tracking-[0.33em] text-indigo-400">
              {t("auth.welcomeBack")}
            </p>
            <h1 className="text-4xl font-medium tracking-tight text-indigo-950 dark:text-slate-50">
              {t("auth.signIn")}
            </h1>
          </div>
          <Card className="w-full border-white/60 bg-white/80 shadow-xl shadow-indigo-950/5 backdrop-blur-sm dark:border-slate-700/60 dark:bg-slate-900/70">
            <CardContent className="pt-6">
              <form onSubmit={onSubmit} noValidate className="space-y-4">
                <FormField
                  label={t("auth.email")}
                  type="email"
                  autoComplete="email"
                  registration={form.register("email")}
                  error={form.formState.errors.email}
                  disabled={disabled}
                />
                <FormField
                  label={t("auth.password")}
                  type="password"
                  autoComplete="current-password"
                  registration={form.register("password")}
                  error={form.formState.errors.password}
                  disabled={disabled}
                />
                <div className="flex items-center gap-2">
                  <Checkbox
                    id="remember"
                    checked={remember}
                    onCheckedChange={(c) => setRemember(c === true)}
                    disabled={disabled}
                  />
                  <Label htmlFor="remember" className="text-sm font-normal text-muted-foreground">
                    {t("auth.rememberEmail")}
                  </Label>
                </div>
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
                  className="inline-flex min-h-11 w-full items-center justify-center rounded-full bg-brand px-7 text-sm font-medium text-indigo-950 transition-colors hover:bg-brand-hover disabled:opacity-50"
                >
                  {form.formState.isSubmitting ? t("common.saving") : t("auth.signIn")}
                </button>
              </form>
              <p className="mt-4 text-center text-sm text-muted-foreground">
                {t("auth.noAccount")}{" "}
                <Link href="/register" className="text-indigo-600 underline-offset-4 hover:underline">
                  {t("auth.createOne")}
                </Link>
              </p>
            </CardContent>
          </Card>
        </div>
      </main>
    </OrbitBackground>
  );
}
