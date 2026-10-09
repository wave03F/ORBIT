# ORBIT Frontend

The web client for **ORBIT Delivery** — a real-time shipment-tracking platform
serving three authenticated roles (**Customer**, **Courier**, **Admin**) plus
an unauthenticated public tracking view. Built as a single Next.js (App Router)
app that consumes the ORBIT backend REST API and its Socket.IO `/tracking`
namespace.

> Backend lives in [`../Backend`](../Backend). This README covers the frontend only.

---

## Tech stack

| Area | Choice |
|------|--------|
| Framework | Next.js 16 (App Router, Turbopack) + React 19 |
| Language | TypeScript (strict) |
| Styling | Tailwind CSS v4 + shadcn/ui (Radix) |
| Server state | TanStack Query v5 |
| Forms / validation | react-hook-form + Zod |
| Realtime | socket.io-client (`/tracking` namespace) |
| Map | Leaflet + react-leaflet (CARTO tiles) |
| 3D hero | three.js + @react-three/fiber (desktop only) |
| Theming | next-themes (light default, dark toggle) |
| i18n | custom lightweight provider (English / ไทย) |
| Toasts | sonner |
| Tests | Vitest + Testing Library (unit) · Playwright + axe (e2e/a11y) |
| Package manager | pnpm |

---

## Getting started

```bash
pnpm install
pnpm dev            # http://localhost:3000
```

Create `.env.local` pointing at a running backend:

```bash
# ORBIT backend origin (the client appends /api/v1). No trailing slash.
NEXT_PUBLIC_ORBIT_API_ORIGIN=http://localhost:3001
# Socket.IO origin (usually the same host).
NEXT_PUBLIC_ORBIT_SOCKET_ORIGIN=http://localhost:3001
```

> The Next dev server owns port 3000, so run the backend on another port
> (e.g. 3001) and point the two vars above at it.

---

## Scripts

| Command | What it does |
|---------|--------------|
| `pnpm dev` | Start the dev server |
| `pnpm build` | Production build |
| `pnpm start` | Serve the production build |
| `pnpm lint` | ESLint (Next + TypeScript rules) |
| `pnpm typecheck` | `tsc --noEmit` |
| `pnpm test` | Unit/component tests (Vitest) |
| `pnpm test:watch` | Vitest watch mode |
| `pnpm test:e2e` | Playwright end-to-end + axe a11y |
| `pnpm generate:api` | Regenerate the typed API client from `openapi.json` |

---

## Project structure

```
src/
  app/
    (public)/            login, register, track/[trackingNumber], track
    (authenticated)/     session gate + app shell
      (customer)/        shipments CRUD, company profile
      (courier)/         assignments, scan
      (admin)/           users, customers, couriers, analytics, audit-logs
      dashboard, account, notifications, shipments/[id]   (shared, role-branched)
    layout.tsx           providers (theme, i18n, query, auth) + Toaster
    icon.svg             favicon (orbit glyph)
  components/
    ui/                  shadcn/ui primitives
    brand/               OrbitLogo, OrbitBackground, OrbitDecor
    shell/               AppShell, nav items, RoleGate
    shipments/           status badge, timeline, map, transition/location/admin controls
    public-tracking/     OrbitProgress stepper, tracking panel, lookup
    forms/               FormField, PhoneField (country dialing code)
    feedback/            ErrorBanner, EmptyState, CopyButton, RetryAfterCountdown
    providers/           auth, theme, i18n, query, live-region
    profile/, tables/
  lib/
    api/                 typed client (apiRequest), query keys, generated/schema.d.ts
    auth/                in-memory session store, single-flight refresh, JWT decode
    socket/              tracking client singleton, provider, invalidation map
    validation/          Zod schemas mirroring backend DTOs
    errors/              17-code stable error union + message map
    i18n/                en/th dictionary
    format/, shipments/, public-tracking/, phone/, config/
  middleware.ts          edge presence-marker route guard
```

---

## Key architecture notes

- **Auth** — the access token is held in memory only; the refresh token in
  `localStorage` with a non-sensitive cookie marker for the Edge middleware.
  A single-flight interceptor refreshes on `401 INVALID_TOKEN` and retries once.
- **Role routing** — route groups `(customer)/(courier)/(admin)` each gate on
  the decoded JWT role. Pages that share a URL across roles (`/dashboard`,
  `/profile`, `/shipments/[id]`, `/shipments`) are single pages that branch on
  role, to avoid Next.js route-group URL collisions.
- **Server state** — TanStack Query is the source of truth; Socket.IO events
  only patch/invalidate the cache via `lib/socket/invalidation-map.ts`.
- **Validation** — every form's Zod schema mirrors the backend DTO boundaries,
  so a client-side pass implies the backend won't reject for a boundary reason.
- **Typed API** — `pnpm generate:api` regenerates `src/lib/api/generated/schema.d.ts`
  from `openapi.json` (produced from the backend's live OpenAPI document).

---

## Theming & i18n

- **Theme** — light by default; a sun/moon toggle (next-themes, `class` strategy)
  switches to dark. CSS variables in `app/globals.css` drive both modes.
- **Language** — EN / ไทย toggle (persisted in `localStorage`). Translations
  live in `src/lib/i18n/dictionary.ts`; use via `const t = useT()` → `t("key")`.
  Backend-provided data (names, addresses) is never translated.

Both toggles appear in the app shell header and on the public hero / auth pages.

---

## 3D hero assets

The landing hero renders a WebGL globe + courier on desktop only (mobile gets a
lightweight non-WebGL hero). Assets are self-hosted under `public/models/`:

- `whimsical-world.glb`, `courier.glb` — PNG-textured GLB (converted from WebP
  so textures load on the main thread; see `scripts/convert-webp-glb.mjs`).
- `public/draco/` — self-hosted DRACO decoder (no gstatic CDN dependency).

Helper scripts for swapping in a new courier model:
- `public/models/orbit-courier-fixer.py` — Blender: rename bones/mesh + add the
  `CourierBag` bone and `Delivery_Bag` mesh the runtime requires.
- `public/models/validate-courier-glb.mjs` — validate a GLB meets the ORBIT
  rig contract before use: `node public/models/validate-courier-glb.mjs <file.glb>`.

---

## Testing

```bash
pnpm test        # unit/component (Vitest) — ~100 tests
pnpm test:e2e    # Playwright + axe (needs a browser; some specs need a backend)
```

End-to-end specs live in `e2e/`. The non-backend specs (smoke, auth render,
public-tracking not-found, a11y of public routes) run against the dev server;
full critical-path specs need a running backend.

---

## Deployment (Vercel)

Deployed from the monorepo with **Root Directory = `Frontend`**. Config is in
`vercel.json` (framework `nextjs`, region `sin1`).

1. Import the repo on Vercel, set Root Directory to `Frontend`.
2. Add env vars `NEXT_PUBLIC_ORBIT_API_ORIGIN` and
   `NEXT_PUBLIC_ORBIT_SOCKET_ORIGIN` pointing at the deployed backend.
3. Deploy. Then add the resulting Vercel URL to the backend's `CORS_ORIGINS`.

A restrictive Content-Security-Policy is set in `next.config.ts`; its
`connect-src` is scoped to the configured backend origin.
