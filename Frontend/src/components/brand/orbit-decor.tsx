/**
 * Decorative, non-interactive orbit rings + soft glows for the brand
 * backdrop. Hidden on small screens (md:block) so phones stay light, and
 * `aria-hidden` + `pointer-events-none` so it never affects reading or input.
 * Honors reduced-motion via Tailwind's motion-safe for the slow drift.
 */
export function OrbitDecor() {
  return (
    <div
      aria-hidden
      className="pointer-events-none absolute inset-0 hidden overflow-hidden md:block"
    >
      {/* Soft amber glow, top-right */}
      <div className="absolute -right-32 -top-32 size-[28rem] rounded-full bg-amber-300/20 blur-3xl dark:bg-amber-500/10" />
      {/* Soft indigo glow, bottom-left */}
      <div className="absolute -bottom-40 -left-32 size-[32rem] rounded-full bg-indigo-400/20 blur-3xl dark:bg-indigo-500/15" />

      {/* Concentric orbit rings, centered on the right, slowly drifting */}
      <div className="absolute top-1/2 right-[-10%] -translate-y-1/2">
        <div className="relative size-[46rem] motion-safe:animate-[spin_90s_linear_infinite]">
          <div className="absolute inset-0 rounded-full border border-indigo-300/25 dark:border-indigo-400/15" />
          <div className="absolute inset-[12%] rounded-full border border-indigo-300/20 dark:border-indigo-400/10" />
          <div className="absolute inset-[26%] rounded-full border border-amber-300/25 dark:border-amber-400/15" />
          {/* A planet dot riding the outer ring */}
          <div className="absolute left-1/2 top-0 size-3 -translate-x-1/2 rounded-full bg-amber-400/70 shadow-[0_0_18px_4px_rgba(245,166,35,0.35)]" />
          {/* A smaller dot on the middle ring */}
          <div className="absolute left-full top-1/2 size-2 -translate-x-1/2 -translate-y-1/2 rounded-full bg-indigo-400/70" style={{ left: "88%" }} />
        </div>
      </div>
    </div>
  );
}
