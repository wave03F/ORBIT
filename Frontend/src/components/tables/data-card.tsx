import type { ReactNode } from "react";
import { cn } from "cn";

/**
 * Mobile card primitives that replace a data table row on small screens.
 * Pages render a `<Table>` wrapped in `hidden md:block` and a `DataCardList`
 * wrapped in `md:hidden` — a pure-CSS switch (no JS/hydration branch) that is
 * SSR-safe and keeps one data source.
 */

export function DataCardList({ children }: { children: ReactNode }) {
  return <ul className="space-y-3 md:hidden">{children}</ul>;
}

export function DataCard({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <li
      className={cn(
        "rounded-xl border bg-card p-4 text-card-foreground ring-1 ring-foreground/10",
        className,
      )}
    >
      {children}
    </li>
  );
}

/** A label/value row inside a DataCard. */
export function DataCardRow({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) {
  return (
    <div className="flex items-center justify-between gap-3 py-0.5 text-sm">
      <span className="text-muted-foreground">{label}</span>
      <span className="text-right font-medium">{children}</span>
    </div>
  );
}
