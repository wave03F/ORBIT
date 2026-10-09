import { cn } from "cn";
import {
  PROGRESS_STEPS,
  stepIndexForStatus,
} from "@/lib/public-tracking/progress";

/**
 * ORBIT-native progress: the parcel travels along an orbital arc from origin
 * to destination. Distinct from the horizontal "truck → bike" steppers of
 * other couriers — it ties the tracking view to the brand's planet/orbit
 * language (hero + logo). The glowing planet sits at the current step; passed
 * nodes are filled, upcoming nodes are faint. Pure SVG, no animation
 * dependency (a gentle pulse respects reduced-motion via motion-safe).
 */
export function OrbitProgress({
  status,
  originLabel,
  destinationLabel,
}: {
  status: string;
  originLabel: string;
  destinationLabel: string;
}) {
  const current = stepIndexForStatus(status);
  if (current < 0) return null;

  const steps = PROGRESS_STEPS;
  const n = steps.length;

  // Arc geometry: a shallow upward curve across the viewbox.
  const W = 320;
  const H = 120;
  const y0 = 92; // endpoints baseline
  const peak = 24; // arc top
  const x = (i: number) => 20 + (i / (n - 1)) * (W - 40);
  // Quadratic-ish height: nodes rise toward the middle of the arc.
  const y = (i: number) => {
    const t = i / (n - 1); // 0..1
    return y0 - Math.sin(t * Math.PI) * (y0 - peak);
  };

  // Build the full arc path and a dashed "travelled" overlay.
  const pts = steps.map((_, i) => ({ x: x(i), y: y(i) }));
  const pathD = pts
    .map((p, i) => (i === 0 ? `M ${p.x} ${p.y}` : `L ${p.x} ${p.y}`))
    .join(" ");

  const planet = { x: x(current), y: y(current) };

  return (
    <div className="w-full">
      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="w-full"
        role="img"
        aria-label={`${steps[current].label}: step ${current + 1} of ${n}`}
      >
        <defs>
          <linearGradient id="orbit-travelled" x1="0" y1="0" x2="1" y2="0">
            <stop offset="0" stopColor="#5c6bc0" />
            <stop offset="1" stopColor="#f5a623" />
          </linearGradient>
          <radialGradient id="orbit-planet" cx="35%" cy="30%" r="80%">
            <stop offset="0" stopColor="#f6b545" />
            <stop offset="1" stopColor="#f5a623" />
          </radialGradient>
        </defs>

        {/* Full orbit path (faint) */}
        <path
          d={pathD}
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeDasharray="2 6"
          className="text-slate-300 dark:text-slate-600"
        />

        {/* Travelled portion (solid gradient) up to the current node */}
        <path
          d={pts
            .slice(0, current + 1)
            .map((p, i) => (i === 0 ? `M ${p.x} ${p.y}` : `L ${p.x} ${p.y}`))
            .join(" ")}
          fill="none"
          stroke="url(#orbit-travelled)"
          strokeWidth="3"
          strokeLinecap="round"
        />

        {/* Origin + destination markers */}
        <circle cx={pts[0].x} cy={pts[0].y} r="4" className="fill-indigo-500" />
        <circle
          cx={pts[n - 1].x}
          cy={pts[n - 1].y}
          r="4"
          className={current === n - 1 ? "fill-emerald-500" : "fill-slate-300 dark:fill-slate-600"}
        />

        {/* Node dots */}
        {pts.map((p, i) => (
          <circle
            key={i}
            cx={p.x}
            cy={p.y}
            r="3"
            className={cn(
              i < current ? "fill-indigo-400" : i > current ? "fill-slate-300 dark:fill-slate-600" : "fill-transparent",
            )}
          />
        ))}

        {/* The parcel planet at the current step */}
        <g className="motion-safe:animate-pulse">
          <circle cx={planet.x} cy={planet.y} r="11" fill="#f5a623" opacity="0.25" />
          <circle cx={planet.x} cy={planet.y} r="6.5" fill="url(#orbit-planet)" />
          <circle cx={planet.x - 2} cy={planet.y - 2} r="1.6" fill="#fff" opacity="0.7" />
        </g>

        {/* Endpoint labels */}
        <text x={pts[0].x} y={H - 6} textAnchor="start" className="fill-slate-500 text-[9px]">
          {originLabel}
        </text>
        <text x={pts[n - 1].x} y={H - 6} textAnchor="end" className="fill-slate-500 text-[9px]">
          {destinationLabel}
        </text>
      </svg>

      {/* Step labels under the arc */}
      <ol className="mt-1 flex items-start justify-between gap-1">
        {steps.map((step, i) => (
          <li key={step.key} className="flex-1 text-center">
            <span
              className={cn(
                "text-[11px] leading-tight sm:text-xs",
                i === current
                  ? "font-semibold text-indigo-950 dark:text-slate-50"
                  : i < current
                    ? "text-indigo-600 dark:text-indigo-300"
                    : "text-slate-400",
              )}
            >
              {step.label}
            </span>
          </li>
        ))}
      </ol>
    </div>
  );
}
