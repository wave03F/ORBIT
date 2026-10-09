"use client";

import { useState } from "react";
import { Check, Copy } from "lucide-react";
import { toastSuccess } from "@/lib/toast";
import { cn } from "cn";

/**
 * Copies the given text to the clipboard with inline + toast feedback.
 * Used for tracking numbers and share links on the tracking screens.
 */
export function CopyButton({
  value,
  label = "Copy",
  copiedLabel = "Copied",
  toastMessage,
  className,
}: {
  value: string;
  label?: string;
  copiedLabel?: string;
  toastMessage?: string;
  className?: string;
}) {
  const [copied, setCopied] = useState(false);

  const onCopy = async () => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      if (toastMessage) toastSuccess(toastMessage);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      /* clipboard unavailable */
    }
  };

  return (
    <button
      type="button"
      onClick={onCopy}
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full border border-current/20 px-3 py-1 text-xs font-medium transition-colors",
        className,
      )}
      aria-label={copied ? copiedLabel : label}
    >
      {copied ? (
        <Check className="size-3.5" aria-hidden />
      ) : (
        <Copy className="size-3.5" aria-hidden />
      )}
      {copied ? copiedLabel : label}
    </button>
  );
}
