import type { ReactNode } from "react";
import { cn } from "cn";

/**
 * The ORBIT brand backdrop — the same cream radial gradient (light) / deep
 * indigo radial (dark) the landing hero uses, so public and authenticated
 * screens share one visual language. Wrap a page's content in this to put it
 * on-brand.
 */
export function OrbitBackground({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "min-h-screen text-indigo-950 antialiased",
        "bg-[radial-gradient(ellipse_at_6%_15%,_#fcfcfb_0%,_#f7f7f5_38%,_#f1f1ee_100%)]",
        "dark:text-slate-50 dark:bg-[radial-gradient(ellipse_at_6%_15%,_#10153a_0%,_#0b0f2e_50%,_#0d1130_100%)]",
        className,
      )}
    >
      {children}
    </div>
  );
}
