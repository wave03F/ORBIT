"use client";

import { useEffect } from "react";
import { Button } from "@/components/ui/button";
import { ErrorBanner } from "@/components/feedback/error-banner";

/**
 * Root error boundary (design.md §10). Renders uncaught render-time errors
 * through the single ERROR_MESSAGES mapping. `ApiError` instances thrown
 * inside queries/mutations are handled inline at their call sites instead.
 */
export default function RootError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <main className="flex min-h-screen items-center justify-center p-6">
      <div className="w-full max-w-md space-y-4">
        <ErrorBanner error={error} title="Something went wrong" />
        <Button onClick={reset}>Try again</Button>
      </div>
    </main>
  );
}
