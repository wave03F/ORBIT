import type { ReactNode } from "react";
import Link from "next/link";
import type { Route } from "next";
import { PackageOpen } from "lucide-react";
import { Button } from "@/components/ui/button";

/**
 * Friendly empty state for list screens — an icon, a heading, a short line,
 * and an optional call to action — instead of a bare "no results" sentence.
 */
export function EmptyState({
  icon,
  title,
  description,
  actionHref,
  actionLabel,
}: {
  icon?: ReactNode;
  title: string;
  description?: string;
  actionHref?: string;
  actionLabel?: string;
}) {
  return (
    <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-slate-300 bg-white/40 px-6 py-16 text-center dark:border-slate-700 dark:bg-slate-900/30">
      <div className="mb-4 flex size-14 items-center justify-center rounded-full bg-indigo-50 text-indigo-500 dark:bg-indigo-500/15 dark:text-indigo-300">
        {icon ?? <PackageOpen className="size-7" aria-hidden />}
      </div>
      <p className="text-base font-medium text-indigo-950 dark:text-slate-50">
        {title}
      </p>
      {description ? (
        <p className="mt-1 max-w-sm text-sm text-muted-foreground">
          {description}
        </p>
      ) : null}
      {actionHref && actionLabel ? (
        <Button asChild className="mt-5">
          <Link href={actionHref as Route}>{actionLabel}</Link>
        </Button>
      ) : null}
    </div>
  );
}
