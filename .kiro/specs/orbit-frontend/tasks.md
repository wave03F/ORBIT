# Implementation Plan: ORBIT Frontend

## Overview

Implement the ORBIT Frontend as a single Next.js (App Router) TypeScript
application in the `Frontend` workspace only, per `requirements.md` and
`design.md`. Execute the phases below in order. Each phase ends with a
required validation gate; no task in a later phase starts until that gate
passes. Role scope is NOT phased — every phase that touches a role-specific
screen builds it completely for that role in one pass — but the BUILD order
below is: scaffold → auth/shell → CUSTOMER → COURIER → ADMIN →
realtime/QR/public-tracking → notifications/AI/error-polish →
responsive/accessibility/testing hardening. Do not create or modify any
`Backend` file.

Three decisions previously open in `design.md` are now locked and apply from
the phase noted: the unit/component test runner is **Vitest** (Phase 1), the
courier-location map library is **Leaflet + `react-leaflet`** with CARTO
basemap tiles (first built in Phase 4, reused in Phase 6), and a restrictive
Content-Security-Policy header mitigating the Refresh_Token's `localStorage`
exposure is added in Phase 1 (`design.md` §14).

## Tasks

- [ ] 1. Phase 1 — Scaffold the application and generated API client
  - [ ] 1.1 Initialize the Next.js project and quality tooling
    - Create the Next.js (App Router) + TypeScript project under `Frontend` with `package.json`, pinned dependency versions, ESLint, Prettier, and strict `tsconfig.json`.
    - Install and configure **Vitest** (locked test runner) plus React Testing Library, and configure Playwright for end-to-end tests.
    - _Requirements: 19.1–19.2_

  - [ ] 1.2 Install and configure Tailwind CSS and shadcn/ui
    - Configure Tailwind CSS, initialize shadcn/ui, and generate the component inventory listed in `design.md` §9 (form, table, badge, dialog, toast/sonner, navigation-menu/sheet, card, tabs, separator, skeleton, pagination).
    - Establish the base `globals.css`, including the `prefers-reduced-motion` handling from Requirement 18.9.
    - _Requirements: 18.1–18.9_

  - [ ] 1.3 Generate the typed API client from the live OpenAPI document
    - Add the `openapi-typescript` codegen script against `/api/v1/openapi.json`, wire it as `pnpm generate:api`, and commit the generated-output path as a build dependency (not hand-edited).
    - Implement `lib/api/client.ts` (`apiRequest`/`apiRequestBlob`), the `ApiError` type, and the query-key factories in `lib/api/query-keys.ts` from `design.md` §6.
    - _Requirements: 19.1–19.2_

  - [ ] 1.4 Configure environment, base layout, and the Content-Security-Policy header
    - Add `.env.example` with the ORBIT API origin and Socket.IO origin, and the runtime config loader that reads them.
    - Build the root `app/layout.tsx` (fonts, `QueryClientProvider`, global `aria-live` region per Requirement 18.5) and the root `error.tsx`/`not-found.tsx`/`global-error.tsx`.
    - Add the CSP header from `design.md` §14.1 via `next.config.ts` `headers()`, scoping `connect-src`/`img-src` to the configured backend origins and the CARTO tile host.
    - _Requirements: 1.1, 17.1, 18.5_

  - [ ] 1.5 Implement the stable error code union and message mapping
    - Add `lib/errors/stable-error-code.ts` (the 17-code union) and `lib/errors/error-messages.ts` (the one `ERROR_MESSAGES` map from `design.md` §10).
    - Wire the mapping into a shared `useApiErrorMessage` hook and a reusable `error-banner`/`alert` component showing `meta.requestId` for persistent errors.
    - _Requirements: 17.1–17.6_

  - [ ] 1.6 Write unit tests for the generated client, error mapping, and query keys
    - Test `apiRequest`'s envelope parsing (success and error), the `ApiError` shape, every entry in `ERROR_MESSAGES`, and the unrecognized-code fallback.
    - _Requirements: 17.1, 17.4_

  - [ ] 1.7 Pass the Phase 1 validation gate
    - Run install, lint, format check, `tsc --noEmit`, the production build, and the Phase 1 unit tests; verify only `Frontend` files changed.
    - _Requirements: 19.1–19.2_

- [ ] 2. Phase 2 — Authentication, session management, and application shell
  - [ ] 2.1 Implement validation primitives and the auth zod schemas
    - Add `lib/validation/primitives.ts` exactly as specified in `design.md` §8.1 (email, Strong_Password untrimmed, phone, SafeText with the verified `PROHIBITED_CONTROL` regex, canonical UUID, tracking number, employee code, country/currency codes).
    - Add `lib/validation/auth.schema.ts` (`registerRequestSchema`, `loginRequestSchema`, `passwordChangeRequestSchema`).
    - _Requirements: 2.1–2.2, 3.4, 19.3_

  - [ ] 2.2 Implement the Session_Store and single-flight refresh interceptor
    - Add `lib/auth/session-store.ts` (in-memory access token + decoded principal, React context), `lib/auth/jwt.ts` (decode-only), and `lib/auth/refresh.ts` (single-flight refresh per `design.md` §5.2).
    - Wire the interceptor into `lib/api/client.ts`'s 401 handling and the proactive 60-second-before-expiry refresh timer.
    - _Requirements: 2.9–2.17_

  - [ ] 2.3 Implement registration and login pages
    - Build `app/(public)/register/page.tsx` and `app/(public)/login/page.tsx` with `react-hook-form` + the auth schemas, exact field allowlists, generic invalid-credentials messaging, and the `429` retry-after countdown.
    - _Requirements: 2.1–2.8_

  - [ ] 2.4 Implement middleware and route-group guards
    - Add `middleware.ts` (Edge-safe presence-marker redirect) and the `(authenticated)` layout's authoritative client-side session check with silent-refresh-on-reload, per `design.md` §5.3.
    - Add the `(customer)`, `(courier)`, `(admin)` route-group layouts with the role-decode-and-redirect gate from Requirement 1.4–1.6.
    - _Requirements: 1.1–1.7_

  - [ ] 2.5 Implement the application shell and navigation
    - Build the authenticated shell (header, role-appropriate nav items, mobile collapsible drawer below 768px, sign-out and sign-out-everywhere controls).
    - Wire the shared `account` (profile view/edit, password change with forced logout) and ensure routes outside a user's role redirect without issuing the underlying request.
    - _Requirements: 1.8–1.10, 3.1–3.6_

  - [ ] 2.6 Write component and unit tests for auth and shell
    - Test the refresh single-flight dedup (concurrent 401 simulation), hard-logout on `INVALID_REFRESH_TOKEN`, role-redirect behavior for each role pairing, and the password-change forced-logout flow.
    - _Requirements: 2.10–2.14, 3.5_

  - [ ] 2.7 Pass the Phase 2 validation gate
    - Run lint, `tsc --noEmit`, build, and all Phase 1–2 unit/component tests; manually verify login/register/logout against a running backend instance.
    - _Requirements: 1.1–1.10, 2.1–2.17, 3.1–3.6_

- [ ] 3. Phase 3 — CUSTOMER flows
  - [ ] 3.1 Implement customer and shipment zod schemas
    - Add `lib/validation/customer.schema.ts` (company-profile patch, always-present `companyName`) and `lib/validation/shipment.schema.ts` (address/package value schemas, create schema, patch schema, and the ten-branch status-transition discriminated union from `design.md` §8.2).
    - _Requirements: 4.2, 5.1–5.3, 7.2–7.4, 19.3_

  - [ ] 3.2 Implement the CUSTOMER company profile view
    - Build `app/(authenticated)/(customer)/profile/page.tsx` calling `GET`/`PATCH /customers/me`.
    - _Requirements: 4.1–4.3_

  - [ ] 3.3 Implement shipment creation
    - Build `app/(authenticated)/(customer)/shipments/new/page.tsx` with the full create form, client-side boundary validation, country/currency uppercasing, and the equivalent-address `400` handling.
    - _Requirements: 5.1–5.5_

  - [ ] 3.4 Implement the CUSTOMER shipment list and detail views
    - Build `app/(authenticated)/(customer)/shipments/page.tsx` (list with the exact filter/sort controls, no `customerId`/`courierId`, pagination from `meta.pagination`) and `.../shipments/[shipmentId]/page.tsx` (full detail rendering via `renderAddress` from `design.md` §11).
    - _Requirements: 5.6–5.9, 11.1–11.3_

  - [ ] 3.5 Implement shipment edit, cancel, and timeline
    - Add the early-status edit form (`PATCH /shipments/{id}`), the cancel action with reason-code/note rules, the `useVersionedMutation` wrapper from `design.md` §6.4, and the timeline view backed by `GET /shipments/{id}/tracking`.
    - _Requirements: 5.10–5.14_

  - [ ] 3.6 Implement QR display
    - Add the img-as-blob QR rendering component (`components/shipments/qr-image.tsx`) using `apiRequestBlob` and an object URL, per Requirement 5.15.
    - _Requirements: 5.15_

  - [ ] 3.7 Write component and unit tests for CUSTOMER flows
    - Test the create-form boundary validation against every documented limit, the version-conflict refetch-and-notify flow, the edit-visibility-by-status rule, and `renderAddress`'s FULL/LOCALITY branching.
    - _Requirements: 5.1–5.14, 11.1–11.3_

  - [ ] 3.8 Pass the Phase 3 validation gate
    - Run lint, `tsc --noEmit`, build, and all Phase 1–3 tests; manually verify create → list → detail → edit → cancel → QR display against a running backend instance as a `CUSTOMER`.
    - _Requirements: 4.1–4.3, 5.1–5.15, 11.1–11.3_

- [ ] 4. Phase 4 — COURIER flows
  - [ ] 4.1 Implement courier zod schemas
    - Add `lib/validation/courier.schema.ts` (availability toggle) and `lib/validation/location.schema.ts` (lat/lng/accuracy/heading/speed ranges).
    - _Requirements: 6.2, 7.8, 19.3_

  - [ ] 4.2 Implement the COURIER profile, availability, and assignments views
    - Build `app/(authenticated)/(courier)/profile/page.tsx` (profile + availability toggle reflecting server-confirmed state) and `app/(authenticated)/(courier)/assignments/page.tsx` (own-assignments list with its filter set).
    - _Requirements: 6.1–6.5_

  - [ ] 4.3 Implement the COURIER shipment detail view and permitted-transition controls
    - Reuse the shared shipment detail view scoped to COURIER, rendering redacted addresses correctly for ended assignments, and add the exact-by-status transition control set from Requirement 7.1–7.6.
    - _Requirements: 6.4, 7.1–7.6, 11.1–11.3_

  - [ ] 4.4 Implement geolocation-based location sharing
    - Add `leaflet` and `react-leaflet` as pinned dependencies and build `components/shipments/location-map.tsx` (the locked Leaflet component from `design.md` §9.1); implement `hooks/use-geolocation.ts` and the location-sharing control (permission-on-activation, ≥1s interval, `recordedAt` set at read time, stop-on-navigate).
    - Handle `409 STALE_LOCATION` (discard silently), `429 RATE_LIMITED` (back off), and `422 INVALID_TRANSITION` (stop sharing + refetch) per Requirement 7.9–7.15.
    - _Requirements: 7.7–7.15_

  - [ ] 4.5 Write component and unit tests for COURIER flows
    - Test the permitted-transition-set computation per status, the `DELIVERED`/`DELIVERY_FAILED` conditional-field forms, and the location-sharing error-handling branches using a mocked Geolocation API.
    - _Requirements: 7.1–7.15_

  - [ ] 4.6 Pass the Phase 4 validation gate
    - Run lint, `tsc --noEmit`, build, and all Phase 1–4 tests; manually verify availability toggle, assignment list, status transitions, and location sharing against a running backend instance as a `COURIER`.
    - _Requirements: 6.1–6.5, 7.1–7.15_

- [ ] 5. Phase 5 — ADMIN flows
  - [ ] 5.1 Implement admin zod schemas
    - Add `lib/validation/admin.schema.ts` (user-status toggle, analytics query with the ≤366-day `.refine`) and the remaining courier-creation schema fields (`employeeCode`, `vehicleType`) in `courier.schema.ts`.
    - _Requirements: 8.1–8.9, 10.1, 10.5, 19.3_

  - [ ] 5.2 Implement ADMIN user, customer, and courier management
    - Build the user list/detail/status-toggle views, customer creation/list/detail/edit views, and courier creation/list/detail/edit views under `app/(authenticated)/(admin)/`.
    - Handle `409 ASSIGNMENT_CONFLICT` on deactivation (no write occurred, revert display) and `409 DUPLICATE_RESOURCE` on creation per Requirement 8.4, 8.9.
    - _Requirements: 8.1–8.9_

  - [ ] 5.3 Implement ADMIN shipment oversight, assignment, and reassignment
    - Build the ADMIN shipment list (with `customerId`/`courierId` filters) and extend the shared detail view with assign/reassign controls, assignment history, and the full `ADMIN_ONLY`/`ACTIVE_COURIER_OR_ADMIN` transition set including `DELIVERY_FAILED` reattempt and `RETURNED`.
    - Add the manual event form with the `occurredAt` window constraint and `PUBLIC`/`INTERNAL` visibility rendering in the ADMIN timeline.
    - _Requirements: 9.1–9.9_

  - [ ] 5.4 Implement ADMIN analytics and audit log
    - Build the analytics overview, bucketed-shipments chart, and per-courier metrics table (`app/(authenticated)/(admin)/analytics/page.tsx`) and the audit log view (`app/(authenticated)/(admin)/audit-logs/page.tsx`) with its filter set and generic `beforeState`/`afterState` rendering.
    - _Requirements: 10.1–10.7_

  - [ ] 5.5 Write component and unit tests for ADMIN flows
    - Test the assign/reassign version-before-eligibility-conflict handling, the deactivation-denial no-write-revert behavior, the analytics query boundary `.refine`, and the audit log's absence of IP/user-agent columns.
    - _Requirements: 8.1–8.9, 9.1–9.9, 10.1–10.7_

  - [ ] 5.6 Pass the Phase 5 validation gate
    - Run lint, `tsc --noEmit`, build, and all Phase 1–5 tests; manually verify user/customer/courier CRUD, assignment/reassignment, manual events, analytics, and audit log against a running backend instance as an `ADMIN`.
    - _Requirements: 8.1–8.9, 9.1–9.9, 10.1–10.7_

- [ ] 6. Phase 6 — Realtime tracking, QR scanning, and public tracking
  - [ ] 6.1 Implement the Socket.IO client and tracking provider
    - Add `lib/socket/tracking-client.ts` (singleton, `auth.accessToken` handshake, reconnect/backoff) and `lib/socket/tracking-provider.tsx` (`useTrackingSubscription` hook with the 50-room LRU eviction from Requirement 12.5).
    - Implement the `connect_error` → refresh-and-reconnect-once flow from `design.md` §7.
    - _Requirements: 12.1–12.5, 12.11–12.13_

  - [ ] 6.2 Implement the cache invalidation map and wire it into shipment views
    - Add `lib/socket/invalidation-map.ts` exactly per the table in `design.md` §6.5, and connect it to every mounted shipment detail/list/assignment/notification view.
    - Implement the reconnect-triggers-refetch behavior for every currently-subscribed shipment.
    - _Requirements: 12.6–12.10_

  - [ ] 6.3 Wire the live map display to realtime location updates
    - Reuse the `components/shipments/location-map.tsx` Leaflet component from Phase 4.4 unchanged, feeding it `shipment:location-updated` pushes live on the shipment detail view for every role entitled to exact location.
    - _Requirements: 12.8_

  - [ ] 6.4 Implement QR resolution (scan) for ADMIN and COURIER
    - Build the QR-resolution control (manual entry and/or camera-based scanning with permission-on-activation), hidden from `CUSTOMER`, submitting to `POST /qr/resolve` and navigating to the resolved shipment on success.
    - _Requirements: 13.3–13.7_

  - [ ] 6.5 Implement the public tracking page
    - Build the SSR `app/(public)/track/[trackingNumber]/page.tsx` rendering exactly the `PublicTrackingView` fields, the uniform 404 message, the `ETag`/`If-None-Match` reuse, the ≤30s poll ceiling, and the different-tracking-number lookup control — with no Socket.IO connection on this page.
    - _Requirements: 14.1–14.9_

  - [ ] 6.6 Write component, unit, and end-to-end tests for realtime/QR/public tracking
    - Test the invalidation map against each of the four server events, the 50-room eviction logic, the reconnect refetch, the QR-resolve error handling, and an end-to-end Playwright flow: open a shipment, trigger a status change from a second session, observe the live update.
    - Add a public-tracking end-to-end test covering a found tracking number, an unknown one, and the `ETag`/`304` path.
    - _Requirements: 12.1–12.13, 13.1–13.7, 14.1–14.9_

  - [ ] 6.7 Pass the Phase 6 validation gate
    - Run lint, `tsc --noEmit`, build, and all Phase 1–6 tests including the new end-to-end suite; manually verify realtime updates across two concurrent sessions and the public tracking page unauthenticated.
    - _Requirements: 12.1–12.13, 13.1–13.7, 14.1–14.9_

- [ ] 7. Phase 7 — Notifications, optional AI summary, and error-handling polish
  - [ ] 7.1 Implement the notification list, unread indicator, and mark-read actions
    - Build `app/(authenticated)/notifications/page.tsx` with its filter set and the navigation unread-count indicator sourced from `GET /notifications/unread-count` and updated by `notification:created` events without redundant polling while connected.
    - Wire optimistic single mark-read and "mark all read" with revert-on-failure.
    - _Requirements: 15.1–15.6_

  - [ ] 7.2 Implement the optional AI shipment summary control
    - Add `lib/validation/ai.schema.ts` and the AI-summary control on the shipment detail view, hiding/disabling on `404 FEATURE_DISABLED`, showing a manual-retry message on `503 AI_UNAVAILABLE`, and the `429` countdown — never persisting the answer beyond the page view.
    - _Requirements: 16.1–16.6_

  - [ ] 7.3 Perform the final error-mapping and conflict-handling sweep
    - Audit every screen built in Phases 2–6 against the single `ERROR_MESSAGES` map and the `409 VERSION_CONFLICT`/`404 RESOURCE_NOT_FOUND` uniform-handling rules; remove any ad hoc per-screen error string found during the audit.
    - _Requirements: 17.1–17.8_

  - [ ] 7.4 Write component and unit tests for notifications, AI summary, and the error sweep
    - Test the unread-count socket-driven update path, the AI-summary graceful-degradation branches, and at least one regression test per error code confirming it renders through the shared mapping.
    - _Requirements: 15.1–15.6, 16.1–16.6, 17.1–17.8_

  - [ ] 7.5 Pass the Phase 7 validation gate
    - Run lint, `tsc --noEmit`, build, and all Phase 1–7 tests; manually verify notifications and AI summary (with the backend's `OLLAMA_ENABLED` both on and off) against a running backend instance.
    - _Requirements: 15.1–15.6, 16.1–16.6, 17.1–17.8_

- [ ] 8. Phase 8 — Responsive, accessibility, and full-suite hardening
  - [ ] 8.1 Perform a responsive sweep across all built screens
    - Verify every screen from Phases 2–7 at 320px, 768px, 1024px, and 1920px; fix horizontal scrolling, touch-target sizing below 768px, and mobile navigation collapse regressions.
    - _Requirements: 18.1–18.2_

  - [ ] 8.2 Perform an accessibility audit
    - Verify focus indication, label/`aria-describedby` associations, the `aria-live` region's announcements, color contrast (4.5:1 body / 3:1 large text), color-independent status conveyance, tab order, and `prefers-reduced-motion` behavior across all screens.
    - Run `@axe-core/playwright` against every major route and fix reported violations.
    - _Requirements: 18.3–18.9_

  - [ ] 8.3 Expand the end-to-end suite to full critical-path coverage
    - Add Playwright coverage for: registration → login, full customer shipment lifecycle, full courier delivery lifecycle including location sharing, full admin assignment/reassignment and user-management lifecycle, and the notification/AI-summary flows.
    - _Requirements: all_

  - [ ] 8.4 Perform a final contract-adherence review
    - Re-diff every zod schema, error-code usage, Socket.IO payload type, and REST call site against the backend source facts recorded in `requirements.md`'s glossary and acceptance criteria; confirm no invented field, endpoint, or code was introduced during implementation.
    - _Requirements: 19.1–19.5_

  - [ ] 8.5 Pass the Phase 8 validation gate (final gate)
    - Run install, lint, format check, `tsc --noEmit`, the production build, the full unit/component suite, the full Playwright end-to-end suite, and the axe accessibility checks; verify only `Frontend` files changed across the entire implementation.
    - _Requirements: all_
