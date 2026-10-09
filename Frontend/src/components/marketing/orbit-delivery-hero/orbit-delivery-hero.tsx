"use client";

import { Component, type ReactNode, Suspense, lazy, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { createMotion, type MotionState } from "./motion";

const PlanetScene = lazy(() => import("./planet-scene"));

class SceneBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error: unknown) {
    console.error("3D scene failed:", error);
  }

  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div className="absolute inset-[35%_20%] z-10 text-center text-sm text-slate-500 dark:text-slate-400">
        <p>We couldn&apos;t load this little world.</p>
        <button
          onClick={() => location.reload()}
          className="mt-2 rounded-full bg-amber-500 px-5 py-2 text-indigo-950"
        >
          Try again
        </button>
      </div>
    );
  }
}

const stories: Record<string, { title: string; paragraphs: string[] }> = {
  "How it works": {
    title: "From pickup to your door — tracked the whole way.",
    paragraphs: [
      "Every shipment moves through a clear set of stages — confirmed, assigned, picked up, in transit, out for delivery, delivered — and you can watch it happen live.",
      "Scan the QR code on any parcel to pull up its status instantly, or share a tracking link that updates in real time without an account.",
    ],
  },
  "For business": {
    title: "Built for teams that ship and teams that deliver.",
    paragraphs: [
      "Customers create and track shipments. Couriers manage their own deliveries and share live location while en route. Admins oversee the whole fleet, assign couriers, and watch performance analytics update as it happens.",
      "One dashboard, three roles, the same real-time picture for everyone.",
    ],
  },
  "Our story": {
    title: "Every parcel brings us closer.",
    paragraphs: [
      "A gift for someone far away. An order someone has been waiting for. An everyday essential, right at the door.",
      "Orbit Delivery is built around a simple idea: what we carry matters, and so does how we get it there.",
    ],
  },
};

function StoryDialog({ story, onClose }: { story: string; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const node = dialog.current;
    node?.showModal();
    return () => node?.close();
  }, []);

  return (
    <dialog
      ref={dialog}
      className="max-w-[510px] w-[calc(100%-32px)] rounded-[22px] border border-slate-200 bg-slate-50 p-12 text-slate-950 shadow-2xl backdrop:bg-slate-900/20 backdrop:backdrop-blur-sm dark:border-slate-700 dark:bg-slate-900 dark:text-slate-50"
      onCancel={onClose}
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <button
        className="absolute right-5 top-2.5 text-3xl text-slate-400"
        aria-label="Close"
        onClick={onClose}
      >
        &times;
      </button>
      <span className="text-xs font-medium uppercase tracking-[0.36em] text-indigo-400">{story}</span>
      <h2 className="mt-5 mb-5 text-4xl font-medium tracking-tight text-indigo-950 dark:text-slate-50">{stories[story].title}</h2>
      {stories[story].paragraphs.map((p) => (
        <p key={p} className="text-sm leading-7 text-slate-500 dark:text-slate-400">
          {p}
        </p>
      ))}
      <button
        className="mt-4 inline-flex items-center gap-2 rounded-full bg-amber-500 px-6 py-2.5 text-sm font-medium text-indigo-950 hover:bg-amber-400"
        onClick={onClose}
      >
        Meet our world <ArrowRight className="size-4" />
      </button>
    </dialog>
  );
}

export interface OrbitDeliveryHeroProps {
  /** Follows the app's theme system; defaults to following `.dark`/`data-theme`. */
  theme?: "auto" | "light" | "dark";
}

/**
 * Orbit Delivery marketing hero: an interactive 3D planet with a courier
 * character, built on `three`/`@react-three/fiber`. All assets are loaded
 * from this app's own `/public/models/` directory (see that directory's
 * README) — no third-party repository serves any part of this scene.
 *
 * Not part of the authenticated ORBIT application; intended for a public
 * marketing page only, per the integration constraints agreed for this
 * component.
 */
export default function OrbitDeliveryHero({ theme = "auto" }: OrbitDeliveryHeroProps) {
  const motion = useRef<MotionState>(createMotion());
  const interaction = useRef<HTMLDivElement>(null);
  const drag = useRef<{ id: number; x: number; y: number } | null>(null);

  const [visible, setVisible] = useState(true);
  const [tabVisible, setTabVisible] = useState(() => (typeof document === "undefined" ? true : !document.hidden));
  const [reduced, setReduced] = useState(() =>
    typeof matchMedia === "undefined" ? false : matchMedia("(prefers-reduced-motion: reduce)").matches,
  );
  const [sceneMounted, setSceneMounted] = useState(false);
  const [auto, setAuto] = useState(true);
  const [dragging, setDragging] = useState(false);
  const [ready, setReady] = useState(false);
  const [story, setStory] = useState<string | null>(null);

  useEffect(() => {
    const query = matchMedia("(prefers-reduced-motion: reduce)");
    const change = () => setReduced(query.matches);
    query.addEventListener("change", change);

    const onVisibility = () => {
      setTabVisible(!document.hidden);
      if (document.hidden) {
        motion.current.dragging = false;
        drag.current = null;
        setDragging(false);
      }
    };
    document.addEventListener("visibilitychange", onVisibility);

    const observer = new IntersectionObserver(([entry]) => setVisible(entry.isIntersecting), {
      threshold: 0.01,
    });
    if (interaction.current) observer.observe(interaction.current);

    return () => {
      query.removeEventListener("change", change);
      document.removeEventListener("visibilitychange", onVisibility);
      observer.disconnect();
    };
  }, []);

  useEffect(() => {
    let frame = 0;
    let timeout = 0;
    frame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(() => {
        timeout = window.setTimeout(() => setSceneMounted(true), 100);
      });
    });
    return () => {
      cancelAnimationFrame(frame);
      clearTimeout(timeout);
    };
  }, []);

  const release = (id: number) => {
    if (drag.current?.id !== id) return;
    drag.current = null;
    motion.current.dragging = false;
    motion.current.lastInteraction = motion.current.time;
    setDragging(false);
  };

  const toggleMotion = () => {
    const next = !auto;
    setAuto(next);
    const m = motion.current;
    m.dragging = false;
    if (drag.current && interaction.current?.hasPointerCapture(drag.current.id)) {
      interaction.current.releasePointerCapture(drag.current.id);
    }
    drag.current = null;
    setDragging(false);
    m.planetVelocity = m.pitchVelocity = 0;
    m.dragTarget = m.planetAngle;
    m.pitchTarget = m.pitchAngle;
    if (next) m.lastInteraction = m.time - 4;
  };

  const nudge = (direction: number) => {
    if (!auto) return;
    motion.current.planetVelocity += direction * 0.65;
    motion.current.lastInteraction = motion.current.time;
  };

  const explore = () => {
    interaction.current?.focus({ preventScroll: true });
    if (window.innerWidth < 760) {
      interaction.current?.scrollIntoView({ behavior: reduced ? "instant" : "smooth", block: "center" });
    }
    if (!reduced) nudge(1);
  };

  return (
    <div
      data-theme={theme}
      className="relative flex h-screen max-h-screen w-screen max-w-[100vw] flex-col overflow-hidden bg-[radial-gradient(ellipse_at_6%_15%,_#fcfcfb_0%,_#f7f7f5_38%,_#f1f1ee_100%)] text-indigo-950 antialiased dark:bg-[radial-gradient(ellipse_at_6%_15%,_#10153a_0%,_#0b0f2e_50%,_#0d1130_100%)] dark:text-slate-50"
    >
      <header className="flex h-20 items-center justify-between px-[6.5%] max-[1150px]:h-[76px] max-[1150px]:px-[5%] max-[759px]:h-[76px] max-[759px]:px-6">
        <a href="./" aria-label="Orbit Delivery home" className="flex items-center gap-3">
          <svg viewBox="0 0 38 38" aria-hidden className="size-9">
            <defs>
              <radialGradient id="orbit-logo-gradient" cx="30%" cy="20%">
                <stop stopColor="#5c6bc0" />
                <stop offset="1" stopColor="#1e2a5e" />
              </radialGradient>
            </defs>
            <circle cx="23" cy="15" r="14" fill="url(#orbit-logo-gradient)" />
            <circle cx="10" cy="27" r="8" fill="#3949ab" />
            <circle cx="15" cy="8" r="3.5" fill="#f5a623" opacity={0.85} />
          </svg>
          <span className="flex flex-col gap-1 text-3xl font-semibold tracking-tight text-indigo-950 max-[759px]:text-2xl dark:text-slate-50">
            orbit
            <small className="ml-0.5 text-[8px] font-medium uppercase tracking-[0.24em] text-slate-400 max-[759px]:text-[7px]">
              delivery
            </small>
          </span>
        </a>
        <nav
          aria-label="Main navigation"
          className="absolute left-1/2 flex -translate-x-1/2 items-center gap-12 max-[759px]:hidden"
        >
          <button onClick={explore} className="py-3 text-sm text-slate-500 hover:text-indigo-600">
            Delivery
          </button>
          <Link href="/track" className="py-3 text-sm text-slate-500 hover:text-indigo-600">
            Track a shipment
          </Link>
          {Object.keys(stories).map((item) => (
            <button
              key={item}
              onClick={() => setStory(item)}
              className="py-3 text-sm text-slate-500 hover:text-indigo-600"
            >
              {item}
            </button>
          ))}
        </nav>
        <div className="flex items-center gap-3">
          <Link
            href="/login"
            className="hidden text-sm text-slate-600 hover:text-indigo-600 max-[759px]:flex max-[759px]:text-xs sm:flex dark:text-slate-300"
          >
            Log in
          </Link>
          <Link
            href="/register"
            className="rounded-full bg-amber-500 px-7 py-3.5 text-sm font-medium text-indigo-950 hover:bg-amber-400 max-[759px]:px-4 max-[759px]:py-3 max-[759px]:text-xs"
          >
            Get started
          </Link>
        </div>
      </header>

      <main className="flex flex-1 min-h-0">
        <section aria-labelledby="hero-title" className="relative w-full">
          <div className="relative z-[3] ml-[6.5%] w-[45%] pt-[clamp(24px,6vh,100px)] max-[1150px]:ml-[5%] max-[1150px]:w-[48%] max-[1150px]:pt-[48px] max-[759px]:mx-6 max-[759px]:w-[calc(100%-48px)] max-[759px]:pt-6">
            <p className="mb-2 text-xs font-medium uppercase tracking-[0.36em] text-indigo-400 max-[759px]:mb-3 max-[759px]:text-[9px] max-[759px]:tracking-[0.33em]">
              Good things, on their way
            </p>
            <h1
              id="hero-title"
              className="mb-3 text-[clamp(32px,4vh,100px)] font-medium leading-[1.03] tracking-[-0.064em] text-indigo-950 max-[1150px]:text-[clamp(32px,4.5vh,65px)] max-[759px]:mb-4 max-[759px]:text-[clamp(40px,10vw,80px)] max-[759px]:leading-[1.025] dark:text-slate-50"
            >
              Good things.
              <br />
              Delivered
              <br />
              <em className="font-serif text-[1.12em] not-italic leading-[0.92] tracking-[-0.035em] text-amber-500">
                with care.
              </em>
            </h1>
            <p className="mb-4 max-w-[370px] text-[clamp(13px,1.6vh,21px)] leading-[1.45] tracking-[-0.3px] text-slate-500 max-[759px]:mb-5 max-[759px]:max-w-[340px] max-[759px]:text-[15px] max-[759px]:leading-[1.6]">
              Parcels, packages, and a little peace of mind.
              <br className="hidden min-[760px]:inline" /> From your doorstep to theirs.
            </p>
            <Link
              href="/register"
              className="inline-flex min-h-[44px] min-w-[183px] items-center justify-center gap-2 rounded-full bg-amber-500 px-7 py-2.5 text-base font-medium text-indigo-950 hover:bg-amber-400 max-[759px]:min-h-[51px] max-[759px]:min-w-[163px] max-[759px]:px-6 max-[759px]:py-3.5 max-[759px]:text-sm"
            >
              Meet your courier <ArrowRight className="size-5" />
            </Link>
          </div>

          <div className="absolute -right-[5%] top-0 z-[1] h-[calc(100%+12px)] w-[76%] max-[759px]:relative max-[759px]:-left-[17%] max-[759px]:right-auto max-[759px]:mt-[-8px] max-[759px]:h-[clamp(445px,112vw,670px)] max-[759px]:w-[134%]">
            <div
              ref={interaction}
              id="planet"
              className={`relative h-full w-full touch-none select-none outline-none ${dragging ? "cursor-grabbing" : "cursor-grab"} focus-visible:rounded-[36px] focus-visible:outline focus-visible:outline-dashed focus-visible:outline-1 focus-visible:-outline-offset-[15px] focus-visible:outline-indigo-200`}
              tabIndex={0}
              role="group"
              aria-roledescription="interactive 3D planet"
              aria-label="Rotate the planet"
              aria-describedby="planet-instructions"
              onPointerDown={(event) => {
                if (!auto || !event.isPrimary || event.button !== 0) return;
                event.currentTarget.setPointerCapture(event.pointerId);
                drag.current = { id: event.pointerId, x: event.clientX, y: event.clientY };
                const m = motion.current;
                m.dragTarget = m.planetAngle;
                m.pitchTarget = m.pitchAngle;
                m.dragging = true;
                m.lastInteraction = m.time;
                setDragging(true);
              }}
              onPointerMove={(event) => {
                if (!auto || drag.current?.id !== event.pointerId) return;
                const dx = event.clientX - drag.current.x;
                const dy = event.clientY - drag.current.y;
                const sensitivity = 5 / Math.max(360, event.currentTarget.clientWidth);
                const m = motion.current;
                m.dragTarget = Math.max(
                  m.planetAngle - 0.5,
                  Math.min(m.planetAngle + 0.5, m.dragTarget + dx * sensitivity),
                );
                m.pitchTarget = Math.max(
                  m.pitchAngle - 0.4,
                  Math.min(m.pitchAngle + 0.4, m.pitchTarget + dy * sensitivity * 0.7),
                );
                drag.current.x = event.clientX;
                drag.current.y = event.clientY;
                m.lastInteraction = m.time;
              }}
              onPointerUp={(event) => release(event.pointerId)}
              onPointerCancel={(event) => release(event.pointerId)}
              onLostPointerCapture={(event) => release(event.pointerId)}
              onKeyDown={(event) => {
                if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
                  event.preventDefault();
                  nudge(event.key === "ArrowRight" ? 1 : -1);
                }
                if (auto && (event.key === "ArrowUp" || event.key === "ArrowDown")) {
                  event.preventDefault();
                  motion.current.pitchVelocity += event.key === "ArrowDown" ? 0.4 : -0.4;
                  motion.current.lastInteraction = motion.current.time;
                }
                if (event.key === " ") {
                  event.preventDefault();
                  if (!event.repeat) toggleMotion();
                }
              }}
            >
              {sceneMounted && (
                <SceneBoundary>
                  <Suspense fallback={null}>
                    <PlanetScene
                      motion={motion}
                      active={visible && tabVisible && !story}
                      auto={auto}
                      reduced={reduced}
                      onReady={setReady}
                    />
                  </Suspense>
                </SceneBoundary>
              )}
              {!ready && (
                <div
                  role="status"
                  className="absolute left-[25%] right-[20%] top-[42%] flex items-center justify-center gap-3 text-xs text-slate-400"
                >
                  <span className="size-4 animate-spin rounded-full border border-indigo-100 border-t-indigo-500" />
                  Your little world is taking shape&hellip;
                </div>
              )}
            </div>
          </div>

          <div
            aria-hidden
            className={`pointer-events-none absolute right-[6.2%] top-[17%] z-[3] w-40 text-slate-300 transition-opacity max-[1150px]:right-[4%] max-[1150px]:top-[18%] max-[1150px]:w-[115px] max-[759px]:bottom-[290px] max-[759px]:right-4 max-[759px]:top-auto max-[759px]:w-24 ${dragging ? "opacity-60" : ""}`}
          >
            <p className="m-0 text-right text-sm italic leading-[1.35] max-[1150px]:text-xs max-[759px]:text-[11px]">
              {!auto ? "Press Start" : dragging ? "Good things." : "Drag to turn"}
              <br />
              {!auto ? "to keep moving" : dragging ? "On their way." : "the world"}
            </p>
          </div>

          <p id="planet-instructions" className="sr-only">
            Drag in any direction, or use the arrow keys, to rotate the 3D planet. Space pauses the
            planet and lets the courier wave; press again to start. Rotation is locked while paused.
            On touch screens, swipe outside the planet to scroll the page.
          </p>
        </section>
      </main>

      <footer className="pointer-events-none absolute bottom-6 left-[6.5%] right-[5.1%] z-[4] flex items-end justify-between max-[759px]:bottom-4 max-[759px]:left-6 max-[759px]:right-6">
        <p className="m-0 text-[10px] uppercase leading-[1.8] tracking-[0.25em] text-slate-400 max-[759px]:text-[8px] max-[759px]:tracking-[0.18em]">
          Small parcels
          <br />
          Big possibilities
        </p>
        <button
          onClick={toggleMotion}
          aria-pressed={!auto}
          aria-label={auto ? "Pause and greet the courier" : "Start moving"}
          className="pointer-events-auto flex items-center gap-2 px-2 text-[10px] text-slate-400 opacity-80 hover:opacity-100"
        >
          <span>{auto ? "Pause" : "Start"}</span>
        </button>
        <p className="m-0 text-right text-[10px] uppercase leading-[1.8] tracking-[0.25em] text-slate-400 max-[759px]:text-[8px] max-[759px]:tracking-[0.18em]">
          A little
          <br />
          closer
          <br />
          to you
        </p>
      </footer>

      {story && <StoryDialog story={story} onClose={() => setStory(null)} />}
    </div>
  );
}
