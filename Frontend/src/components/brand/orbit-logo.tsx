import Link from "next/link";
import { cn } from "cn";

/**
 * The ORBIT wordmark + orbit glyph, matching the landing hero. One source of
 * the brand logo so every page's header is identical. `size` scales the glyph
 * and wordmark together.
 */
export function OrbitLogo({
  href = "/",
  size = "md",
  className,
}: {
  href?: string | null;
  size?: "sm" | "md";
  className?: string;
}) {
  const glyph = size === "sm" ? "size-7" : "size-9";
  const word = size === "sm" ? "text-lg" : "text-2xl";
  const id = `orbit-logo-${size}`;

  const content = (
    <span className={cn("flex items-center gap-2", className)}>
      <svg viewBox="0 0 38 38" aria-hidden className={glyph}>
        <defs>
          <radialGradient id={id} cx="30%" cy="20%">
            <stop stopColor="#5c6bc0" />
            <stop offset="1" stopColor="#1e2a5e" />
          </radialGradient>
        </defs>
        <circle cx="23" cy="15" r="14" fill={`url(#${id})`} />
        <circle cx="10" cy="27" r="8" fill="#3949ab" />
        <circle cx="15" cy="8" r="3.5" fill="#f5a623" opacity={0.85} />
      </svg>
      <span className={cn("font-semibold tracking-tight text-indigo-950 dark:text-slate-50", word)}>
        orbit
      </span>
    </span>
  );

  if (href === null) return content;
  return (
    <Link href={href} aria-label="Orbit Delivery home">
      {content}
    </Link>
  );
}
