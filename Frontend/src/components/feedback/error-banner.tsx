"use client";

import { AlertCircle } from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { useApiErrorMessage } from "@/hooks/use-api-error-message";
import { cn } from "cn";

export interface ErrorBannerProps {
  /** Any thrown value; resolved through the single ERROR_MESSAGES mapping. */
  error: unknown;
  /** Optional heading above the message. */
  title?: string;
  className?: string;
}

/**
 * Reusable persistent-error surface (design.md §10, Requirement 17.6).
 * Renders the mapped message and, when present, the `meta.requestId` so a
 * user can quote it in a support request. Transient errors use a toast
 * instead; this component is for inline, persistent error states.
 */
export function ErrorBanner({ error, title, className }: ErrorBannerProps) {
  const { message, requestId } = useApiErrorMessage(error);

  return (
    <Alert variant="destructive" className={cn(className)}>
      <AlertCircle />
      {title ? <AlertTitle>{title}</AlertTitle> : null}
      <AlertDescription>
        <span>{message}</span>
        {requestId ? (
          <span className="mt-1 block text-xs text-muted-foreground">
            Reference: <code>{requestId}</code>
          </span>
        ) : null}
      </AlertDescription>
    </Alert>
  );
}
