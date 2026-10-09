# ORBIT Frontend Technical Design

## Overview

This document defines the implementation architecture for the ORBIT Frontend
specified in `requirements.md`. The system is a single Next.js (App Router)
TypeScript application serving all three authenticated roles (`CUSTOMER`,
`COURIER`, `ADMIN`) plus the unauthenticated public tracking visitor from one
deployable, responsive from 320px to 1920px.

The frontend consumes the orbit-backend REST API under `/api/v1` and the
authenticated Socket.IO namespace `/tracking` exactly as implemented. Every
type, validation boundary, error code, and event payload in this design is
either generated directly from the backend's live OpenAPI document or
hand-mirrored from the backend source facts recorded in `requirements.md`.
No field, endpoint, or behavior is invented.

### 1.1 Goals

- One Next.js deployable; role-based layout and routing resolved from the
  decoded JWT, never from user selection.
- TanStack Query is the single source of truth for server state; Socket.IO
  events only trigger cache invalidation/patch, never a parallel store.
- Generate REST types from `/api/v1/openapi.json`; hand-write nothing that
  the generator already produces.
- zod schemas mirror backend DTO boundaries exactly so a client-side pass
  implies the backend will not reject the request for a boundary reason.
- One refresh-token interceptor, single-flight, used by every authenticated
  request and the Socket.IO handshake.
- One error-code-to-message mapping, used everywhere, never duplicated per
  screen.

### 1.2 Non-goals

Backend work of any kind, native mobile apps, offline-first/local persistence
of business data, a custom design system (shadcn/ui is used as-is), a map
tile provider integration beyond rendering raw lat/lng (open decision, see
§9), and multi-tenant white-labeling are outside scope.

## 2. Design Decisions and Tradeoffs

| Decision | Rationale | Consequence |
|---|---|---|
| Next.js App Router, one app | Single deployable, role-based layout via route groups | Route groups must enforce guards consistently |
| TanStack Query over hand-rolled fetch/cache | 409 `VERSION_CONFLICT` retries and realtime cache patching need declarative invalidation | Query key design becomes a first-class contract |
| openapi-typescript generated client | Backend OpenAPI is the exact-projection contract; drift must fail at build time | Codegen step added to the build pipeline |
| Socket.IO events patch/invalidate TanStack Query cache only | Backend has no replay/backlog; REST stays authoritative on reconnect | No separate "live state" store; a missed event must be recoverable by refetch |
| zod schemas hand-mirrored from backend DTOs | OpenAPI does not express all `class-validator` boundaries (e.g., `Strong_Password`, `Safe_Text`) | Schemas must be kept in sync manually when backend DTOs change |
| Single-flight refresh interceptor | Concurrent 401s must not trigger N refresh calls | One shared in-flight promise guarding `POST /auth/refresh` |
| Session_Store in memory + `httpOnly` refresh cookie is NOT used (see §5) | Backend issues tokens in the response body, not as cookies | Access_Token lives in memory; Refresh_Token persisted client-side (XSS tradeoff documented) |
| Address disclosure rendered by shape, not role | Backend already decided FULL vs LOCALITY; re-deriving client-side would drift | Rendering function keys off `contactName` presence, never off `role` |
| Public tracking page is the one SSR route | Only unauthenticated, cacheable, SEO-relevant route | Every other route is CSR-after-auth-check behind middleware |
| shadcn/ui + Tailwind, no custom component kit | Three roles, many forms/tables; avoid bespoke primitives | Component inventory constrained to what shadcn/ui ships + light composition |

## Architecture

### 3.1 Runtime Context

```mermaid
flowchart LR
    U[Browser - any role]
    V[Browser - public visitor]
    N[Next.js app - App Router]
    API[ORBIT Backend REST /api/v1]
    WS[ORBIT Backend Socket.IO /tracking]
    U -->|HTTPS, Authorization header| N
    V -->|HTTPS, no auth| N
    N -->|REST via generated client| API
    N -->|Socket.IO, auth.accessToken| WS
    N -->|SSR fetch, no auth| API
```

The Next.js server performs no business logic of its own beyond SSR data
fetching for the public tracking route and auth-guard middleware; every
mutation and authenticated read is a direct call from the browser (client
components) to the backend.

### 3.2 Internal Layers

```mermaid
flowchart TB
    R[Routes: App Router pages + layouts per role group]
    G[Guard: middleware.ts + route-group layout auth check]
    H[Hooks: TanStack Query hooks per resource, mutation hooks]
    C[Generated client: openapi-typescript types + typed fetch wrapper]
    X[Cross-cutting: auth interceptor, error mapper, socket client]
    F[Forms: react-hook-form + zod schemas mirroring backend DTOs]
    S[UI: shadcn/ui components + Tailwind]
    R --> G --> H
    H --> C
    H --> X
    F --> H
    R --> F
    R --> S
    X --> WS[Socket.IO client singleton]
```

Routes never call `fetch` directly; every network access goes through a
TanStack Query hook, which goes through the generated client and the shared
auth interceptor. Forms never submit without passing their zod schema.

### 3.3 Route Group Map

```mermaid
flowchart LR
    Root[app/]
    Pub["(public)/ — /login /register /track/[trackingNumber]"]
    Auth["(authenticated)/ layout — guard + shell"]
    Cust["(authenticated)/(customer)/"]
    Cour["(authenticated)/(courier)/"]
    Adm["(authenticated)/(admin)/"]
    Shared["(authenticated)/account /notifications"]
    Root --> Pub
    Root --> Auth
    Auth --> Cust
    Auth --> Cour
    Auth --> Adm
    Auth --> Shared
```

`(authenticated)` is one layout that performs the role check once; `(customer)`,
`(courier)`, `(admin)` are nested route groups whose layouts perform the
additional per-role gate from Requirement 1.4–1.6. `account` and
`notifications` are reachable by every role and live outside the three
role-specific groups.

## Components and Interfaces

### 4. Source Organization

```text
Frontend/
  src/
    app/
      (public)/
        login/page.tsx
        register/page.tsx
        track/[trackingNumber]/page.tsx        # SSR
      (authenticated)/
        layout.tsx                              # session gate, shell, socket provider
        account/page.tsx
        notifications/page.tsx
        (customer)/
          layout.tsx                            # role gate: CUSTOMER
          dashboard/page.tsx
          shipments/page.tsx
          shipments/new/page.tsx
          shipments/[shipmentId]/page.tsx
          profile/page.tsx
        (courier)/
          layout.tsx                            # role gate: COURIER
          dashboard/page.tsx
          assignments/page.tsx
          shipments/[shipmentId]/page.tsx
          profile/page.tsx
          scan/page.tsx
        (admin)/
          layout.tsx                            # role gate: ADMIN
          dashboard/page.tsx
          users/page.tsx
          users/[userId]/page.tsx
          customers/page.tsx
          customers/new/page.tsx
          customers/[customerId]/page.tsx
          couriers/page.tsx
          couriers/new/page.tsx
          couriers/[courierId]/page.tsx
          shipments/page.tsx
          shipments/[shipmentId]/page.tsx
          analytics/page.tsx
          audit-logs/page.tsx
      layout.tsx                                # root: fonts, providers
      error.tsx / not-found.tsx / global-error.tsx
    middleware.ts                                # route-group auth/role redirect (Req 1)
    lib/
      api/
        client.ts                                # typed fetch wrapper + auth interceptor
        generated/                               # openapi-typescript output (git-ignored, generated)
        query-keys.ts                             # one query key factory per resource
      auth/
        session-store.ts                          # in-memory access token + decoded principal
        refresh.ts                                 # single-flight refresh logic
        jwt.ts                                      # decode-only helper (no verification client-side)
      socket/
        tracking-client.ts                         # Socket.IO singleton + reconnect/backoff
        tracking-provider.tsx                       # React context: subscribe/unsubscribe hook
        invalidation-map.ts                         # server event -> query invalidation/patch
      errors/
        stable-error-code.ts                        # the 17-code union, generated-or-mirrored
        error-messages.ts                            # one mapping table (Req 17)
        api-error.ts                                 # typed error thrown by client.ts
      validation/
        primitives.ts                                 # email/password/phone/safeText/uuid/etc. zod primitives
        auth.schema.ts customer.schema.ts courier.schema.ts
        shipment.schema.ts event.schema.ts location.schema.ts
        assignment.schema.ts admin.schema.ts ai.schema.ts
      format/
        address.ts                                    # FULL vs LOCALITY rendering (Req 11)
        money.ts datetime.ts status-labels.ts
    components/
      ui/                                            # shadcn/ui generated primitives
      shell/ (nav, role-switcher-less header, mobile-drawer)
      shipments/ (status-badge, timeline, address-card, package-card, qr-image)
      forms/ (form-field wrappers around react-hook-form + shadcn)
      tables/ (data-table with pagination/sort/filter bound to Reserved_Query_Param)
      feedback/ (error-banner, retry-after-countdown, toast setup)
    hooks/
      queries/ (use-shipments, use-shipment, use-couriers, use-notifications, ...)
      mutations/ (use-create-shipment, use-transition-status, use-assign-courier, ...)
      use-geolocation.ts
      use-tracking-subscription.ts
    styles/globals.css
  public/
  next.config.ts tailwind.config.ts tsconfig.json
  .env.example
  package.json
```

| Directory | Owns | Must not own |
|---|---|---|
| `app/(public)` | Login, register, public tracking SSR page | Any authenticated data fetch |
| `app/(authenticated)` | Session gate, shell, account/notifications shared by all roles | Role-specific business screens |
| `app/(authenticated)/(customer\|courier\|admin)` | Role-specific pages only | Cross-role shared logic (goes in `lib`/`hooks`) |
| `lib/api` | Generated types, typed fetch wrapper, query key factory | React component code |
| `lib/auth` | Token storage, refresh single-flight, JWT decode | Route rendering |
| `lib/socket` | Socket.IO lifecycle, event-to-cache mapping | Direct component state |
| `lib/errors` | Stable_Error_Code union, one message map | Per-screen error strings |
| `lib/validation` | zod schemas mirroring backend DTOs | UI rendering |
| `hooks/queries`, `hooks/mutations` | TanStack Query usage per resource | Raw `fetch` calls |
| `components` | Presentational + composed UI | Data fetching (receives data via props/hooks) |

## 5. Authentication and Session Management

### 5.1 Token storage decision

The backend returns `accessToken` and `refreshToken` in the JSON response
body of `register`/`login`/`refresh` — it does not set cookies. Two options
were evaluated:

| Option | XSS exposure | CSRF exposure | Feasibility |
|---|---|---|---|
| `localStorage` for both tokens | High (any injected script reads them) | None (not auto-sent) | Simple, works with current backend as-is |
| Access_Token in memory only, Refresh_Token in `localStorage` | Access_Token exposure limited to the current tab's lifetime; Refresh_Token still readable by XSS | None | Reduces the window of exposure without backend changes |
| `httpOnly` cookie for both | Low (JS cannot read) | Requires CSRF defense | **Not available** — backend does not set cookies; would require a backend change out of this spec's scope |

**Decision:** Access_Token is held only in memory (`lib/auth/session-store.ts`,
a module-level singleton plus a React context for re-render on change).
Refresh_Token is persisted in `localStorage` so a page reload does not force
a re-login, matching Requirement 2.16's "persist across reload" requirement.
This is a conscious tradeoff: an XSS vulnerability could exfiltrate the
Refresh_Token. It is locked as an explicitly accepted tradeoff rather than
silently assumed; a cookie-based alternative would require a backend change
(setting `httpOnly` cookies from `login`/`refresh`/`register`) that is out of
scope for this frontend-only spec. If the user wants that hardening, it must
be raised as a backend change request. The accepted exposure window is
narrowed by the Content-Security-Policy mitigation locked in §14.1.

### 5.2 Refresh interceptor (single-flight)

```mermaid
sequenceDiagram
    participant A as Request A
    participant B as Request B
    participant I as Interceptor
    participant R as POST /auth/refresh
    A->>I: 401 INVALID_TOKEN
    B->>I: 401 INVALID_TOKEN (concurrent)
    I->>I: in-flight refresh promise? no -> create
    I->>R: refresh(refreshToken)
    B->>I: await existing in-flight promise
    R-->>I: 200 AuthResponse (new pair)
    I->>I: store new tokens, clear in-flight promise
    I-->>A: retry original request once
    I-->>B: retry original request once
```

`client.ts` wraps every authenticated call. On `401 INVALID_TOKEN`, it checks
a module-level `inFlightRefresh: Promise<AuthResponse> | null`. If absent, it
starts one call to `POST /api/v1/auth/refresh` and stores the promise; every
concurrent caller awaits the same promise. After it resolves, each caller
retries its original request exactly once with the new `accessToken`. If the
refresh call itself returns `401 INVALID_REFRESH_TOKEN`, the interceptor clears
the Session_Store, disconnects the socket, and redirects to `/login` — this
happens once regardless of how many requests were waiting on the promise.

A proactive timer (`setTimeout` scheduled from the decoded `accessExpiresIn`)
triggers the same refresh function 60 seconds before expiry while the tab is
visible, per Requirement 2.15, independent of any request failing.

### 5.3 Route guarding

`middleware.ts` cannot read the in-memory Session_Store (it runs in the Edge
runtime, a separate execution context from the browser's JS heap), so route
guarding is split:

1. **Middleware** inspects a lightweight, non-sensitive signal — presence of
   the Refresh_Token in a readable cookie mirror (set by `lib/auth` alongside
   `localStorage` purely as a middleware-visible flag, containing no token
   value, only a boolean-like marker) — to redirect an obviously-unauthenticated
   request away from `(authenticated)` routes before any React code runs.
2. **The `(authenticated)` layout** (a client component) performs the
   authoritative check: it reads the Session_Store, and if empty, attempts a
   silent refresh using the `localStorage` Refresh_Token before deciding to
   redirect to `/login`. This covers the reload case where the middleware
   marker is present but the in-memory Access_Token has not yet been
   rehydrated.
3. **Each role route group's layout** (`(customer)`, `(courier)`, `(admin)`)
   decodes `role` from the Session_Store's principal and redirects to the
   correct role's landing route if it does not match, per Requirement
   1.4–1.6.
4. **Every data-fetching hook still runs**; a `403 FORBIDDEN` or `404
   RESOURCE_NOT_FOUND` from the backend is authoritative per Requirement 1.7
   and renders the shared error view regardless of what the client-side
   guard decided.

## 6. Generated API Client and TanStack Query

### 6.1 Codegen

```bash
openapi-typescript http://localhost:3000/api/v1/openapi.json -o src/lib/api/generated/schema.d.ts
```

Run as an explicit `pnpm generate:api` script (and in CI against the staging
OpenAPI URL) producing `operations`/`components['schemas']` types. The build
fails if `tsc` cannot resolve the generated file against its consumers,
satisfying Requirement 19.2.

### 6.2 Typed fetch wrapper

`lib/api/client.ts` exports one function:

```typescript
async function apiRequest<TResponse>(
  path: string,
  init: { method: HttpMethod; body?: unknown; query?: Record<string, QueryValue> },
): Promise<TResponse> // TResponse is the generated `data` type for that operation
```

It: builds the URL with query params (dropping `undefined`), attaches
`Authorization: Bearer <accessToken>` unless the path is one of the
no-auth routes (Requirement 2.9), parses the `Success_Envelope`/`Error_Envelope`,
throws a typed `ApiError` carrying `{ code: StableErrorCode, message,
details, requestId, retryAfterSeconds? }` on `success: false`, and runs the
refresh-and-retry-once flow from §5.2 on `401 INVALID_TOKEN`. The QR image
endpoint (`GET /shipments/{id}/qr`) uses a separate `apiRequestBlob` variant
that returns a `Blob` instead of parsing JSON, per Requirement 5.15.

### 6.3 Query key structure

One factory per resource in `lib/api/query-keys.ts`, following TanStack
Query's hierarchical array convention so partial invalidation is precise:

```typescript
shipmentKeys = {
  all: ['shipments'] as const,
  list: (filters) => [...shipmentKeys.all, 'list', filters] as const,
  detail: (id) => [...shipmentKeys.all, 'detail', id] as const,
  tracking: (id) => [...shipmentKeys.all, 'tracking', id] as const,
  events: (id, filters) => [...shipmentKeys.all, 'events', id, filters] as const,
  assignments: (id) => [...shipmentKeys.all, 'assignments', id] as const,
  location: (id) => [...shipmentKeys.all, 'location', id] as const,
}
// Equivalent factories: userKeys, customerKeys, courierKeys, notificationKeys,
// adminAnalyticsKeys, adminAuditKeys, adminUserKeys
```

### 6.4 Mutation pattern for `VERSION_CONFLICT`

Every mutation hook that submits a `version` (status transitions, detail
edits, assign/reassign) shares one wrapper, `useVersionedMutation`, built on
`useMutation`:

```mermaid
flowchart TD
    Submit[Form submit with current version] --> Call[Mutation fires]
    Call -->|200/201| Invalidate[Invalidate detail + list + tracking keys]
    Call -->|409 VERSION_CONFLICT| Refetch[Invalidate + refetch detail query]
    Refetch --> Notify[Show 'changed since loaded' message]
    Notify --> Repopulate[Re-open form pre-filled with refreshed data]
    Call -->|other error| Map[Pass to error mapper, Req 17]
```

`useVersionedMutation` never retries automatically on `VERSION_CONFLICT`; it
surfaces the conflict per Requirement 5.12 and leaves re-submission to the
user, now against the refetched `version`.

### 6.5 Cache invalidation on realtime events

`lib/socket/invalidation-map.ts` is the single table translating each of the
four server events into TanStack Query actions:

| Server event | Action |
|---|---|
| `shipment:status-updated` | `setQueryData` to patch `status`, `version`, and the matching lifecycle timestamp on `shipmentKeys.detail(id)`; `invalidateQueries(shipmentKeys.tracking(id))`; `invalidateQueries(shipmentKeys.list)` (broad, matches any filter) |
| `shipment:assignment-updated` | `setQueryData` to patch `currentCourier`, `version` on `shipmentKeys.detail(id)`; `invalidateQueries(shipmentKeys.assignments(id))` |
| `shipment:location-updated` | `setQueryData` to patch `shipmentKeys.location(id)` directly with the pushed `ExactLocationView` (no refetch needed; payload is already the exact view) |
| `notification:created` | `setQueryData` to prepend to `notificationKeys.list` first page when loaded; increment the cached unread count; `invalidateQueries(notificationKeys.unreadCount)` as a correctness backstop |

On socket reconnect (Requirement 12.10), the provider calls
`queryClient.invalidateQueries(shipmentKeys.detail(id))` for every shipment
currently subscribed/visible, because the backend provides no replay.

## 7. Socket.IO Client Integration

```mermaid
sequenceDiagram
    participant P as TrackingProvider (React context)
    participant S as Socket.IO client
    participant WS as Backend /tracking
    P->>S: connect({ auth: { accessToken } })
    S->>WS: handshake
    WS-->>S: connect | connect_error { code }
    alt connect_error INVALID_TOKEN or AUTHENTICATION_REQUIRED
        P->>P: run refresh flow (5.2), reconnect once
    end
    Note over P,S: Page mounts shipment detail
    P->>S: emit tracking:subscribe { shipmentId }
    S-->>P: ack { success, data | error }
    Note over P,S: Page unmounts
    P->>S: emit tracking:unsubscribe { shipmentId }
```

`lib/socket/tracking-client.ts` holds one Socket.IO instance for the whole
app, created when the Session_Store first becomes populated and destroyed on
logout (Requirement 12.11). `lib/socket/tracking-provider.tsx` exposes
`useTrackingSubscription(shipmentId)`, a hook that:

- emits `tracking:subscribe` on mount and `tracking:unsubscribe` on unmount
  or `shipmentId` change,
- maintains an LRU set of at most 50 active subscriptions app-wide (Requirement
  12.5), unsubscribing the least-recently-mounted shipment view before
  subscribing a 51st,
- treats a `RESOURCE_NOT_FOUND` ack as "no realtime channel", leaving the
  REST-backed detail view to render independently,
- re-emits `tracking:subscribe` for every currently-mounted shipment view on
  reconnect, after triggering the refetch from §6.5.

The hook never exposes a generic `emit`; only `subscribe`/`unsubscribe` exist
on its returned interface, enforcing Requirement 12.12 at the type level.

## 8. Validation and Forms

### 8.1 Primitives (`lib/validation/primitives.ts`)

```typescript
export const emailSchema = z.string().trim().toLowerCase().max(254).email();

export const strongPasswordSchema = z
  .string()
  .min(8).max(72)
  .regex(/[A-Z]/).regex(/[a-z]/).regex(/[0-9]/)
  .regex(/[^A-Za-z0-9]/);
// NOT .trim() — backend treats password whitespace as significant.

export const phoneSchema = z.string().trim().regex(/^\+[1-9][0-9]{7,14}$/);

const PROHIBITED_CONTROL = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F]/;
export const safeText = (min: number, max: number) =>
  z.string().trim().min(min).max(max).refine((v) => !PROHIBITED_CONTROL.test(v), {
    message: 'Contains a prohibited control character',
  });
// Verified against src/common/validation/safe-text.validator.ts: C0 controls
// except LF/CR/Tab, plus U+007F and C1 controls (U+0080-U+009F) are rejected;
// everything else, including full Unicode text, is accepted.

export const canonicalUuidSchema = z
  .string()
  .regex(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);

export const trackingNumberSchema = z
  .string()
  .transform((v) => v.toUpperCase())
  .refine((v) => /^ORB-[A-Z0-9]{12}$/.test(v));

export const employeeCodeSchema = z
  .string()
  .transform((v) => v.toUpperCase())
  .refine((v) => /^ORB-C-[A-Z0-9]{6}$/.test(v));

export const countryCodeSchema = z.string().transform((v) => v.toUpperCase()).refine((v) => /^[A-Z]{2}$/.test(v));
export const currencySchema = z.string().transform((v) => v.toUpperCase()).refine((v) => /^[A-Z]{3}$/.test(v));
```

### 8.2 Resource schemas

One file per resource, each schema named after the exact DTO it mirrors so a
reviewer can diff it against the backend source directly:

- `auth.schema.ts`: `registerRequestSchema`, `loginRequestSchema`,
  `passwordChangeRequestSchema`.
- `customer.schema.ts` / `courier.schema.ts`: creation and patch schemas,
  including the courier `vehicleType` enum and the always-present-even-if-null
  `companyName` patch shape (`z.object({ companyName: z.string().max(150).nullable() })`
  with no `.optional()`, matching Requirement 4.2).
- `shipment.schema.ts`: `addressValueSchema`, `packageValueSchema`,
  `shipmentCreateRequestSchema`, `shipmentPatchRequestSchema` (all fields
  optional, `.refine` requiring at least one present), and
  `shipmentStatusRequestSchema` built as a `z.discriminatedUnion('status', ...)`
  over ten branches — one per target status — each branch encoding exactly
  the conditional-field rule from Requirement 7.2–7.4 and the backend's
  conditional-fields-before-matrix order, so the client never offers a
  combination the backend would reject for a boundary reason.
- `event.schema.ts`: `manualEventRequestSchema`, with `occurredAt` validated
  by a `.refine` against the -24h/+5min window at submission time.
- `location.schema.ts`: `locationUpdateRequestSchema` with the lat/lng/accuracy/
  heading/speed ranges from Requirement 5 of the backend contract.
- `assignment.schema.ts`: `assignRequestSchema`, `reassignRequestSchema`.
- `admin.schema.ts`: `userStatusRequestSchema`, analytics query schema
  (`from`/`to`/`timezone`/`bucket`, interval ≤ 366 days enforced by `.refine`).
- `ai.schema.ts`: `aiSummaryRequestSchema` (`question` optional, 1–500 chars).

### 8.3 Form wiring

Every form uses `react-hook-form`'s `zodResolver` against the matching schema
above. `components/forms` provides thin wrappers (`FormField`, `FormSelect`,
`FormTextarea`) that bind a `react-hook-form` field to a shadcn/ui input and
surface the zod error through `aria-describedby`, satisfying Requirement
18.4. Server-side `error.details` field errors (Requirement 17.2) are mapped
onto the same `react-hook-form` field via `setError(fieldName, { message })`
after a failed mutation, keyed by matching `details` keys to form field
names 1:1.

## 9. Component Architecture (shadcn/ui inventory)

| Area | Components used |
|---|---|
| Forms | `form`, `input`, `textarea`, `select`, `checkbox`, `radio-group`, `button`, `label` |
| Tables/lists | `table`, `pagination` (custom, bound to `meta.pagination`), `badge` (status), `skeleton` (loading) |
| Feedback | `toast`/`sonner` (transient errors, Requirement 17), `alert` (persistent error states with `requestId`), `dialog` (confirmations: cancel, deactivate, reassign) |
| Navigation | `navigation-menu` or custom header, `sheet` (mobile drawer, Requirement 1.10) |
| Data display | `card` (shipment summary, courier profile), `tabs` (shipment detail sub-views), `separator` |
| Realtime/status | custom `StatusBadge` (color + text/icon per Requirement 18.7), custom `ConnectivityIndicator` (Requirement 12.13) |

### 9.1 Courier location map — Leaflet (locked)

The backend returns raw `latitude`/`longitude` only (`ExactLocationView` /
`ApproximateLocationView`), with no routing, geocoding, or traffic data. No
provider-specific feature beyond marker placement and pan/zoom is required,
so **Leaflet via `react-leaflet`** is the chosen library:

| Option | Cost | Bundle size | Fit for this scope |
|---|---|---|---|
| **Leaflet + react-leaflet (chosen)** | Free, no API key | ~42 KB | Marker + pan/zoom is all that is needed; matches raw lat/lng contract exactly |
| Mapbox GL JS | Free tier then metered | ~200 KB+ | Adds 3D/vector styling the requirements never ask for |
| Google Maps JS SDK | Metered, requires billing-enabled API key | Comparable to Mapbox | Adds routing/places features out of scope; API key management burden |

Tile provider: `tile.openstreetmap.org` directly is unsuitable for
production traffic under OSM's tile usage policy. The initial implementation
uses the **CARTO free basemap tiles** (no API key required for light
production use); a paid tile provider (MapTiler, Stadia Maps, Mapbox tiles
under Leaflet) can be swapped in later purely as a tile URL/attribution
change if traffic requires it.

`components/shipments/location-map.tsx` wraps `react-leaflet`'s `MapContainer`/
`TileLayer`/`Marker` behind one props interface:

```typescript
interface LocationMapProps {
  latitude: number;
  longitude: number;
  accuracyMeters?: number;
  headingDegrees?: number | null;
}
```

No other component imports `react-leaflet` directly, so a future tile- or
library-level change touches only this file. `react-leaflet` and `leaflet`
are added as pinned dependencies in Phase 1 (`tasks.md`), and the component
is first used in Phase 4 (courier live location) and reused unchanged in
Phase 6 (realtime map updates via `shipment:location-updated`).

## 10. Error Handling

`lib/errors/error-messages.ts` exports one `Record<StableErrorCode, (ctx?) =>
string>` consumed by a single `useApiErrorMessage(error: ApiError)` hook.
Example shape:

```typescript
export const ERROR_MESSAGES: Record<StableErrorCode, (details?: unknown) => string> = {
  VALIDATION_ERROR: () => 'Some fields need correction.',
  AUTHENTICATION_REQUIRED: () => 'Please sign in to continue.',
  INVALID_CREDENTIALS: () => 'Email or password is incorrect.',
  INVALID_TOKEN: () => 'Your session needs to be refreshed.',
  INVALID_REFRESH_TOKEN: () => 'Your session has expired. Please sign in again.',
  FORBIDDEN: () => "You don't have permission to do this.",
  RESOURCE_NOT_FOUND: () => 'This item could not be found.',
  FEATURE_DISABLED: () => 'This feature is currently unavailable.',
  DUPLICATE_RESOURCE: () => 'This already exists.',
  INVALID_TRANSITION: () => 'This action is no longer available for this shipment.',
  VERSION_CONFLICT: () => 'This item changed since it was loaded. Refreshing…',
  ASSIGNMENT_CONFLICT: () => 'This assignment conflicts with the current state.',
  STALE_LOCATION: () => 'That location update was outdated and was skipped.',
  RATE_LIMITED: (ctx) => `Too many attempts. Try again in ${ctx?.retryAfterSeconds ?? 'a moment'}.`,
  DATABASE_UNAVAILABLE: () => 'The service is temporarily unavailable.',
  AI_UNAVAILABLE: () => 'The AI summary is temporarily unavailable.',
  INTERNAL_ERROR: () => 'Something went wrong. Please try again.',
};
```

An `ApiError` whose `code` is not a key of this map falls back to
`INTERNAL_ERROR`'s message while logging the unrecognized code (Requirement
17.4). `app/(authenticated)/error.tsx` and the root `error.tsx` render this
mapping for uncaught render-time errors; `ApiError` instances thrown inside a
query/mutation are instead caught at the call site and rendered inline (toast
for transient, `alert` with `requestId` for persistent), per Requirement 17.6.

## 11. Address Disclosure Rendering

`lib/format/address.ts`:

```typescript
function isFullAddress(a: AddressValueView | RedactedAddressView): a is AddressValueView {
  return 'contactName' in a;
}

export function renderAddress(a: AddressValueView | RedactedAddressView) {
  return isFullAddress(a)
    ? { contactName: a.contactName, contactPhone: a.contactPhone, line1: a.line1, line2: a.line2, ...locality(a), instructions: a.instructions }
    : { ...locality(a) }; // city, stateOrProvince, countryCode, postalCode only
}
```

This function is the only place address shape is interpreted; every shipment
detail component calls it rather than inspecting the raw object itself,
satisfying Requirement 11's shape-not-role rule and preventing a cached full
address from leaking into a later locality-only render for the same
shipment (TanStack Query's `setQueryData` on `shipment:status-updated`/
`assignment-updated` patches only the fields those events carry — `status`,
`version`, lifecycle timestamps, `currentCourier` — and never touches
`pickupAddress`/`deliveryAddress`, so a stale full address is never
synthesized from a partial realtime patch).

## 12. Accessibility Implementation Notes

- A single `<div aria-live="polite" class="sr-only">` region, rendered once
  in the `(authenticated)` layout, receives announcements for: new
  notification arrival, realtime shipment status/assignment changes visible
  on the current page, and socket connectivity transitions (Requirement
  18.5). Focus is never moved into or by this region.
- Route-level focus management: on App Router navigation, focus moves to the
  page's `<h1>` (each page defines exactly one) rather than resetting to
  `<body>`, keeping screen-reader users oriented.
- `StatusBadge` renders a status-specific icon plus text alongside its color,
  never color alone (Requirement 18.7).
- `prefers-reduced-motion` is read once via a CSS media query in
  `globals.css` disabling Tailwind's transition utilities for
  non-functional motion; functional state changes (e.g., a dialog opening)
  still render without animation under this preference rather than being
  skipped entirely.

## 13. Build-Time Verification

| Check | Tool |
|---|---|
| Type correctness incl. generated API types | `tsc --noEmit` |
| Lint | ESLint (Next.js + TypeScript config) |
| Formatting | Prettier |
| Unit tests (schemas, mappers, error map, invalidation map) | **Vitest** (locked, see §14 item 2) |
| Component tests | React Testing Library (on top of Vitest) |
| End-to-end critical paths | Playwright (auth, create shipment, status transition, realtime update, public tracking) |
| Accessibility smoke checks | `@axe-core/playwright` integrated into the e2e suite |

Each phase in `tasks.md` names which of these gates must pass before the
phase is considered complete.

## 14. Locked Decisions

The three items previously open are now locked:

1. **Map library for courier location** (§9.1): **Leaflet + `react-leaflet`**,
   with CARTO free basemap tiles initially. Chosen over Mapbox/Google Maps
   because the backend contract only ever provides raw coordinates — no
   routing, geocoding, or styling features that would justify a metered
   provider. Isolated behind `components/shipments/location-map.tsx` so the
   tile provider can change later without touching call sites.
2. **Test runner** (§13): **Vitest**, paired with React Testing Library.
   Chosen over Jest for faster ESM/TypeScript execution and better alignment
   with Next.js App Router's current tooling guidance; its API is
   Jest-compatible (`describe`/`it`/`expect`/`vi.fn()`), so no unfamiliar
   patterns are introduced.
3. **Token storage tradeoff** (§5.1): confirmed as **Access_Token in memory,
   Refresh_Token in `localStorage`**, accepted as a conscious XSS tradeoff in
   the absence of a backend-issued `httpOnly` cookie (that would require an
   out-of-scope backend change). This is now paired with the explicit
   mitigation in §14.1 below rather than left as a bare tradeoff.

### 14.1 CSP mitigation for token storage (locked)

Because the Refresh_Token lives in `localStorage` and is therefore readable
by any script that achieves XSS, the application sends a restrictive
Content-Security-Policy header to reduce the likelihood of an attacker
getting a script to run in the first place:

```
default-src 'self';
script-src 'self';
style-src 'self' 'unsafe-inline';
img-src 'self' data: https://*.basemaps.cartocdn.com;
connect-src 'self' <ORBIT_API_ORIGIN> <ORBIT_SOCKET_ORIGIN>;
frame-ancestors 'none';
base-uri 'self';
form-action 'self';
object-src 'none';
```

This is set via a `next.config.ts` `headers()` entry (or middleware) applied
to every response, added in Phase 1 alongside the rest of the security/shell
scaffolding. `style-src` permits `'unsafe-inline'` because Tailwind's
runtime-generated utility classes do not require inline `<script>` execution
risk in the same way; `img-src` is scoped to `'self'`, `data:` (for the QR
object-URL blob rendering in §6.2), and the CARTO tile host from §9.1.
`connect-src` is scoped to exactly the configured backend REST and Socket.IO
origins — no wildcard. This CSP is a defense-in-depth measure, not a
replacement for standard output-encoding/sanitization practices elsewhere in
the codebase; it narrows (but does not eliminate) the token-exposure window
documented in §5.1.
