"use client";

import Link from "next/link";

/**
 * Mobile landing hero (separate from the desktop 3D hero). Phones can't use
 * the drag-to-turn WebGL globe well — it fights scroll, drains battery, and
 * the detail is lost on a small screen — so this is a lightweight, scrollable,
 * touch-first layout with no Three.js scene. It reuses the ORBIT brand palette
 * (indigo + amber) and the same CTAs and story copy as the desktop hero.
 */

const STORIES: { title: string; body: string }[] = [
  {
    title: "Tracked the whole way",
    body: "Every shipment moves through clear stages — confirmed, picked up, in transit, out for delivery, delivered — and you watch it live.",
  },
  {
    title: "Scan or share a link",
    body: "Scan the QR on any parcel for instant status, or share a tracking link that updates in real time without an account.",
  },
  {
    title: "Built for every role",
    body: "Customers create and track. Couriers manage deliveries and share live location. Admins oversee the whole fleet.",
  },
];

export function OrbitDeliveryHeroMobile() {
  return (
    <div className="flex min-h-screen flex-col bg-[radial-gradient(ellipse_at_50%_0%,_#fcfcfb_0%,_#f1f1ee_100%)] text-indigo-950 dark:bg-[radial-gradient(ellipse_at_50%_0%,_#10153a_0%,_#0b0f2e_100%)] dark:text-slate-50">
      {/* Header */}
      <header className="flex h-16 items-center justify-between px-5">
        <Link href="/" aria-label="Orbit Delivery home" className="flex items-center gap-2">
          <svg viewBox="0 0 38 38" aria-hidden className="size-8">
            <defs>
              <radialGradient id="orbit-logo-m" cx="30%" cy="20%">
                <stop stopColor="#5c6bc0" />
                <stop offset="1" stopColor="#1e2a5e" />
              </radialGradient>
            </defs>
            <circle cx="23" cy="15" r="14" fill="url(#orbit-logo-m)" />
            <circle cx="10" cy="27" r="8" fill="#3949ab" />
            <circle cx="15" cy="8" r="3.5" fill="#f5a623" opacity={0.85} />
          </svg>
          <span className="text-xl font-semibold tracking-tight">orbit</span>
        </Link>
        <Link
          href="/login"
          className="text-sm text-slate-600 hover:text-indigo-600 dark:text-slate-300"
        >
          Log in
        </Link>
      </header>

      {/* Hero copy */}
      <section className="px-6 pt-8 pb-10 text-center">
        <p className="mb-3 text-[10px] font-medium uppercase tracking-[0.33em] text-indigo-400">
          Good things, on their way
        </p>
        <h1 className="mb-4 text-[clamp(36px,11vw,56px)] font-medium leading-[1.05] tracking-[-0.04em]">
          Good things.
          <br />
          <em className="font-serif not-italic text-amber-500">A little closer.</em>
        </h1>
        <p className="mx-auto mb-8 max-w-sm text-base leading-relaxed text-slate-500 dark:text-slate-400">
          Track every shipment in real time, from pickup to your door — one
          platform for customers, couriers, and dispatch.
        </p>
        <div className="flex flex-col gap-3">
          <Link
            href="/register"
            className="inline-flex min-h-12 items-center justify-center rounded-full bg-amber-500 px-7 text-base font-medium text-indigo-950 hover:bg-amber-400"
          >
            Get started
          </Link>
          <Link
            href="/track"
            className="inline-flex min-h-12 items-center justify-center rounded-full border border-slate-300 px-7 text-base font-medium text-indigo-950 dark:border-slate-700 dark:text-slate-50"
          >
            Track a shipment
          </Link>
        </div>
      </section>

      {/* Decorative globe strip (static, lightweight — no WebGL) */}
      <div
        aria-hidden
        className="relative mx-6 mb-10 h-40 overflow-hidden rounded-3xl bg-[radial-gradient(circle_at_50%_120%,_#5c6bc0_0%,_#3949ab_45%,_#1e2a5e_100%)]"
      >
        <div className="absolute inset-x-0 bottom-0 h-24 bg-[radial-gradient(ellipse_at_50%_100%,_rgba(255,255,255,0.25)_0%,_transparent_70%)]" />
      </div>

      {/* Stories */}
      <section className="flex-1 space-y-4 px-6 pb-16">
        {STORIES.map((story) => (
          <article
            key={story.title}
            className="rounded-2xl border border-slate-200 bg-white/60 p-5 dark:border-slate-700 dark:bg-slate-900/40"
          >
            <h2 className="mb-1.5 text-lg font-medium tracking-tight">
              {story.title}
            </h2>
            <p className="text-sm leading-relaxed text-slate-500 dark:text-slate-400">
              {story.body}
            </p>
          </article>
        ))}
      </section>
    </div>
  );
}
