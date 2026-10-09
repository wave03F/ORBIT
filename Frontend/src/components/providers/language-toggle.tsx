"use client";

import { useI18n } from "@/components/providers/i18n-provider";
import { LOCALES } from "@/lib/i18n/dictionary";
import { cn } from "cn";

/**
 * Compact EN / ไทย language switch. Segmented control so the current locale
 * is obvious at a glance.
 */
export function LanguageToggle({ className }: { className?: string }) {
  const { locale, setLocale } = useI18n();
  return (
    <div
      role="group"
      aria-label="Language"
      className={cn(
        "inline-flex items-center rounded-full border border-slate-200 p-0.5 dark:border-slate-700",
        className,
      )}
    >
      {LOCALES.map((l) => (
        <button
          key={l.code}
          type="button"
          onClick={() => setLocale(l.code)}
          aria-pressed={locale === l.code}
          className={cn(
            "rounded-full px-2.5 py-0.5 text-xs font-medium transition-colors",
            locale === l.code
              ? "bg-indigo-600 text-white"
              : "text-muted-foreground hover:text-foreground",
          )}
        >
          {l.label}
        </button>
      ))}
    </div>
  );
}
