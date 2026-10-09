"use client";

import Link from "next/link";
import { OrbitLogo } from "@/components/brand/orbit-logo";
import { ThemeToggle } from "@/components/providers/theme-toggle";
import { LanguageToggle } from "@/components/providers/language-toggle";
import { useT } from "@/components/providers/i18n-provider";

/**
 * Mobile landing hero (separate from the desktop 3D hero). Phones can't use
 * the drag-to-turn WebGL globe well, so this is a lightweight, scrollable,
 * touch-first layout with no Three.js scene — fully localized.
 */
export function OrbitDeliveryHeroMobile() {
  const t = useT();
  const stories = [
    { title: t("hero.story1Title"), body: t("hero.story1Body") },
    { title: t("hero.story2Title"), body: t("hero.story2Body") },
    { title: t("hero.story3Title"), body: t("hero.story3Body") },
  ];

  return (
    <div className="flex min-h-screen flex-col bg-[radial-gradient(ellipse_at_50%_0%,_#fcfcfb_0%,_#f1f1ee_100%)] text-indigo-950 dark:bg-[radial-gradient(ellipse_at_50%_0%,_#10153a_0%,_#0b0f2e_100%)] dark:text-slate-50">
      {/* Header */}
      <header className="flex h-16 items-center justify-between px-5">
        <OrbitLogo size="sm" />
        <div className="flex items-center gap-2">
          <LanguageToggle />
          <ThemeToggle />
          <Link
            href="/login"
            className="text-sm text-slate-600 hover:text-indigo-600 dark:text-slate-300"
          >
            {t("auth.logIn")}
          </Link>
        </div>
      </header>

      {/* Hero copy */}
      <section className="px-6 pt-8 pb-10 text-center">
        <p className="mb-3 text-[10px] font-medium uppercase tracking-[0.33em] text-indigo-400">
          {t("hero.eyebrow")}
        </p>
        <h1 className="mb-4 text-[clamp(36px,11vw,56px)] font-medium leading-[1.05] tracking-[-0.04em]">
          {t("hero.title1")}
          <br />
          <em className="font-serif not-italic text-brand">
            {t("hero.title2")}
          </em>
        </h1>
        <p className="mx-auto mb-8 max-w-sm text-base leading-relaxed text-slate-500 dark:text-slate-400">
          {t("hero.mobileTagline")}
        </p>
        <div className="flex flex-col gap-3">
          <Link
            href="/track"
            className="inline-flex min-h-12 items-center justify-center rounded-full bg-brand px-7 text-base font-medium text-indigo-950 hover:bg-brand-hover"
          >
            {t("common.trackShipment")}
          </Link>
          <Link
            href="/register"
            className="inline-flex min-h-12 items-center justify-center rounded-full border border-slate-300 px-7 text-base font-medium text-indigo-950 dark:border-slate-700 dark:text-slate-50"
          >
            {t("auth.getStarted")}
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
        {stories.map((story) => (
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
