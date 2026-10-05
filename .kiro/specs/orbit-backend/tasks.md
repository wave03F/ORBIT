# Implementation Plan: ORBIT Backend

## Overview

Implement the ORBIT backend as a strict-TypeScript NestJS modular monolith in the `Backend` workspace only. Execute the phases below in the exact order shown. Each phase ends with a required validation gate; no task in a later phase starts until that gate passes. PostgreSQL is the durable consistency boundary, REST is the recovery source, and Socket.IO emission occurs only after successful commit.

## Tasks

- [ ] 1. Phase 1 — Initialize the backend foundation
  - [ ] 1.1 Create pinned project and quality-tool metadata
    - Create `package.json`, `pnpm-lock.yaml`, Node/pnpm pinning files, Nest CLI configuration, strict TypeScript configurations, Jest configurations, ESLint configuration, and Prettier configuration under `Backend`.
    - Define every required non-watch and watch script with correct exit behavior; do not create or modify any Frontend file.
    - _Requirements: 1.1.1–1.1.10, 1.1.14–1.1.15, 15.1.1–15.1.20_

  - [ ] 1.2 Create and wire the modular-monolith source structure
    - Create `src/main.ts`, `src/app.module.ts`, common boundary folders, and all named feature modules from configuration through documentation.
    - Import each module into the application graph, expose only `/api/v1`, `/api/docs`, and Socket.IO namespace `/tracking` as designed, and avoid orphaned placeholder providers.
    - _Requirements: 1.1.4, 1.1.11–1.1.13_

  - [ ] 1.3 Implement typed runtime configuration and startup rejection
    - Add the configuration schema, immutable typed config, exact environment-name parsing, defaults, URL/origin normalization, conditional Ollama/public-location constraints, and secret-safe startup errors.
    - Validate configuration before opening HTTP or Socket.IO listeners, including the public tracking URL length needed by canonical QR payloads.
    - _Requirements: 1.2.1–1.2.17, 10.1.21, 11.2.2–11.2.3_

  - [ ] 1.4 Implement common clocks, identifiers, randomness, contexts, and transaction contracts
    - Add injectable clock, UUID, cryptographic randomness, request context, commit-plan, transaction-runner, post-commit-dispatch, shutdown-registry, and rate-limiter interfaces with production providers.
    - Keep domain contracts independent of NestJS and Prisma and make deterministic test doubles possible.
    - _Requirements: 1.2.22–1.2.24, 6.3.7–6.3.10, 14.1.5–14.1.8_

  - [ ] 1.5 Implement the global HTTP admission and security pipeline
    - Add request-ID middleware, trusted external-protocol checks, strict JSON media handling, UTF-8 decoding, the 1 MiB body limit, exact CORS admission, security headers, and global API prefixing.
    - Ensure rejected origins, insecure credential transport, oversized bodies, and malformed IDs stop before controller or mutation execution.
    - _Requirements: 1.2.18–1.2.23, 1.3.1, 3.3.13–3.3.15_

  - [ ] 1.6 Implement DTO validation, envelopes, errors, and pagination primitives
    - Add explicit primitive transforms, whitelist/unknown-field rejection, canonical UUID/date validators, success interception, global exception filtering, stable error mapping, pagination metadata, and deterministic primary-plus-ID ordering helpers.
    - Ensure image and HTTP 304 responses can bypass JSON envelopes without creating a second JSON API root.
    - _Requirements: 1.3.2–1.3.15, 1.3.22_

  - [ ] 1.7 Implement structured logging and recursive redaction
    - Configure `nestjs-pino`, one completion log per request, route-template reporting, duration and principal fields, and recursive case-insensitive sanitization.
    - Redact all secrets, credentials, tokens, contact/address fields, exact coordinates, SQL/Prisma details, and serialized error internals.
    - _Requirements: 1.2.24–1.2.26, 6.3.3–6.3.5_

  - [ ] 1.8 Implement liveness, readiness, and migration-manifest checks
    - Add health controllers/services, package-version liveness without dependency access, and bounded PostgreSQL plus packaged-migration readiness checks.
    - Return the exact 200/503 contracts while excluding Ollama and all infrastructure details from health decisions and responses.
    - _Requirements: 1.3.16–1.3.21_

  - [ ] 1.9 Implement coordinated graceful shutdown
    - Track in-flight HTTP work, reject new work while draining, close listeners and sockets, enforce the 30-second grace period and 35-second exit bound, cancel timers, and disconnect Prisma.
    - Expose lifecycle hooks that later realtime and persistence modules can register without introducing cyclic dependencies.
    - _Requirements: 1.2.27–1.2.28, 15.2.21_

  - [ ] 1.10 Write foundation unit and boundary tests
    - Test every configuration default/rejection, CORS branch, content-type/body limit, request-ID branch, security header, envelope, pagination edge, log redaction, liveness/readiness mapping, and shutdown coordinator using deterministic doubles.
    - Ensure one-run Jest commands close all handles and use test-only configuration.
    - _Requirements: 14.1.1–14.1.9, 14.1.19–14.1.21, 14.2.2, 14.2.11–14.2.12, 14.2.16_

  - [ ] 1.11 Write property test for stable pagination traversal
    - **Property 14: Stable pagination traverses each record once**
    - Generate ordered record sets, allowed sorts, directions, and page sizes; assert exact-once deterministic traversal for at least 100 cases.
    - **Validates: Requirements 1.3.8–1.3.12, 14.3.14, 14.3.35–14.3.37**

  - [ ] 1.12 Write property test for filter intersections and totals
    - **Property 15: Filter intersections and totals match a reference model**
    - Generate valid filter combinations and compare rows, totals, and pagination metadata with a pure intersection model.
    - **Validates: Requirements 1.3.9–1.3.15, 5.2.4–5.2.8, 14.3.15, 14.3.35–14.3.37**

  - [ ] 1.13 Write property test for adjacent invalid boundaries
    - **Property 16: Adjacent out-of-bound values are rejected without mutation**
    - Generate values immediately outside every registered scalar boundary and assert validation failure plus unchanged state.
    - **Validates: Requirements 1.3.2–1.3.4, 14.2.2, 14.3.16, 14.3.35–14.3.37**

  - [ ] 1.14 Write property test for successful envelopes
    - **Property 17: Successful JSON responses are success-only envelopes**
    - Generate successful use-case results and assert exact success shape, metadata, and absence of error fields.
    - **Validates: Requirements 1.3.5, 14.3.17, 14.3.35–14.3.37**

  - [ ] 1.15 Write property test for failed envelopes
    - **Property 18: Failed JSON responses are error-only envelopes**
    - Generate mapped failures and assert exact error shape, stable non-sensitive code/message, and absence of success data.
    - **Validates: Requirements 1.3.6–1.3.7, 14.3.18, 14.3.35–14.3.37**

  - [ ] 1.16 Pass the Phase 1 validation gate
    - Run the frozen install, lint, format check, strict build, and Phase 1 one-run tests; verify only Backend files changed and all processes exit successfully.
    - Record any failure and keep Phase 2 pending until the corrected Phase 1 validation passes.
    - _Requirements: 1.1.5–1.1.10, 1.1.14–1.1.15_

- [ ] 2. Phase 2 — Implement Prisma, PostgreSQL, migrations, and seed
  - [ ] 2.1 Define identity and profile Prisma models and enums
    - Add Role, VehicleType, User, Customer, and Courier schema definitions with UUIDs, timestamps, relations, uniqueness, field mappings, and restrictive/null-setting relation behavior.
    - Include schema-level indexes and fields needed by authentication, profile administration, and later assignment queries.
    - _Requirements: 2.1.1–2.1.7, 2.1.13, 2.1.15–2.1.18, 2.2.1–2.2.4, 2.2.16, 2.2.18_

  - [ ] 2.2 Define shipment and address Prisma models and enums
    - Add ShipmentStatus, ServiceLevel, AddressKind, Shipment, and Address schema definitions with package fields, lifecycle timestamps, optimistic versioning, owner/current-courier relations, exact address kinds, and required indexes.
    - Model UTC timestamps, tracking format storage, and all immutable-history relations required by later modules.
    - _Requirements: 2.1.1–2.1.4, 2.1.8–2.1.9, 2.1.14, 2.1.16–2.1.18, 2.2.3, 2.2.5, 2.2.9–2.2.10, 2.2.14, 2.2.19_

  - [ ] 2.3 Define refresh-token, event, and assignment Prisma models and enums
    - Add RefreshToken, DeliveryEvent, Assignment, their enums, self-replacement relation, actor relations, event sequencing/reason storage, assignment ending fields, and required indexes.
    - Preserve actor-independent history when nullable actors disappear while keeping ownership/history relations restrictive.
    - _Requirements: 2.1.1–2.1.4, 2.1.10, 2.1.13–2.1.17, 2.2.4, 2.2.6–2.2.7, 2.2.11–2.2.13, 2.2.15, 2.2.17, 2.2.20–2.2.21_

  - [ ] 2.4 Define location, notification, and audit Prisma models and enums
    - Add CourierLocation, Notification, Audit, EventVisibility, and NotificationType with decimal precision, event/shipment consistency relations, append-only data shapes, and all required indexes.
    - Ensure exact locations and sensitive audit fields can be selected only by explicit projections later.
    - _Requirements: 2.1.1–2.1.4, 2.1.11–2.1.18, 2.2.7, 2.2.9, 2.2.22–2.2.24_

  - [ ] 2.5 Create the base PostgreSQL migration
    - Add ordered SQL/Prisma migration assets for `pgcrypto`, enums, tables, UUID-v4 defaults, timestamptz columns, relations, foreign-key actions, and migration history.
    - Keep every statement transaction-compatible and suitable for an empty PostgreSQL 16 database or an applied-history prefix.
    - _Requirements: 2.1.1–2.1.18, 2.3.1–2.3.9_

  - [ ] 2.6 Create invariant, check, trigger, and partial-unique migrations
    - Add named checks for all text/pattern/numeric/temporal rules, profile-role triggers, two-address and current-courier invariants, assignment/admin/location/notification consistency, event reasons, and the active-assignment partial unique constraint.
    - Make named constraint failures translatable to the required 400/404/409 errors without leaking database detail.
    - _Requirements: 2.2.1–2.2.15, 2.2.25–2.2.29_

  - [ ] 2.7 Create query indexes and packaged migration manifest
    - Add every composite/single-column index in the canonical catalog and generate a committed identifier/checksum manifest consumed by readiness checks.
    - Provide a local catalog verifier for schema objects, migration order, checksum parity, and expected indexes.
    - _Requirements: 2.2.16–2.2.25, 2.3.4–2.3.9_

  - [ ] 2.8 Implement the Prisma persistence module and error translation
    - Add Prisma lifecycle management, typed transaction runner, transaction client contract, fixed lock helpers, constraint-name translation, rollback-safe commit plans, and migration status access.
    - Ensure no raw Prisma entity or exception crosses the application boundary.
    - _Requirements: 2.2.26–2.2.29, 6.3.7–6.3.13_

  - [ ] 2.9 Implement idempotent demo identity/profile seeding
    - Create the seed entry point, seed-only environment validation, serializable transaction/advisory lock, and reconciliation for the configured ADMIN plus exact demo CUSTOMER and COURIER identities/profiles.
    - Preserve existing password hashes and identifiers, reject invalid configuration before writes, and use bcrypt cost 12.
    - _Requirements: 2.3.10–2.3.13, 2.3.18–2.3.21_

  - [ ] 2.10 Implement idempotent demo shipment/history seeding
    - Reconcile the exact demo shipment, package values, timestamps, two addresses, active assignment, and five ordered public events without creating undeclared rows.
    - Make repeated runs converge exactly and roll back the complete invocation on any failure.
    - _Requirements: 2.3.14–2.3.21_

  - [ ] 2.11 Write PostgreSQL schema and migration integration tests
    - Apply migrations to empty and prefix-history databases; test every relation, FK behavior, unique/partial constraint, check/trigger, required index, checksum mismatch, transactional migration rollback, and application error mapping.
    - Verify generated Prisma client access to every model/enum and readiness migration classification.
    - _Requirements: 2.1.1–2.1.18, 2.2.1–2.2.29, 2.3.2–2.3.9, 14.1.4, 14.1.10_

  - [ ] 2.12 Write seed integration and rollback tests
    - Test invalid seed configuration, first-run creation, partial pre-existing data reconciliation, duplicate natural keys, exact values, no extra rows, failure rollback, and two-run identity/hash/count/timestamp stability.
    - Use a disposable PostgreSQL 16 database and deterministic fixtures.
    - _Requirements: 2.3.10–2.3.21, 14.1.10_

  - [ ] 2.13 Write property test for migration and seed convergence
    - **Property 29: Migration and seed reconciliation converge**
    - Generate valid reconciliation pre-states, compare repeated pure-model outcomes, and establish representative equivalence against PostgreSQL migrations and seed execution.
    - **Validates: Requirements 2.3.4–2.3.21, 14.3.29, 14.3.35–14.3.37**

  - [ ] 2.14 Pass the Phase 2 validation gate
    - Run Prisma validation/generation, deploy all migrations to an empty PostgreSQL 16 database, execute the schema catalog tests, and run the seed twice with exact-state comparison.
    - Rerun Phase 1 checks affected by generated client or persistence wiring; keep Phase 3 pending until all checks pass.
    - _Requirements: 2.3.1–2.3.9, 2.3.18–2.3.21, 1.1.14–1.1.15_

- [ ] 3. Phase 3 — Implement authentication, JWT rotation, bcrypt, and RBAC
  - [ ] 3.1 Create authentication DTOs, views, controllers, and use-case contracts
    - Add exact register, login, token, password-change, and auth response schemas plus routes for register, login, refresh, logout, logout-all, and `auth/me`.
    - Reject unknown/mass-assignment fields and project credentials/token-storage fields out of all user responses.
    - _Requirements: 3.1.1–3.1.19, 3.2.1–3.2.17, 3.3.1, 3.3.7–3.3.8_

  - [ ] 3.2 Implement normalization, password hashing, and login failure admission
    - Add email normalization, Strong_Password validation, cost-12 bcrypt wrappers with a dummy hash, and an atomic rolling failed-login limiter keyed by normalized email plus source IP.
    - Implement exact failure counting, clearing, 429 admission, and `Retry-After` behavior without account-state disclosure.
    - _Requirements: 3.1.1, 3.1.3–3.1.12, 3.1.16–3.1.18_

  - [ ] 3.3 Implement access and refresh JWT issuance and verification
    - Add separate-secret signers/verifiers with exact issuer, audience, token types, claims, UUID JTIs/families, TTLs, 30-second time tolerance, and SHA-256 refresh hashing.
    - Expose shared access verification for REST and later Socket.IO while persisting no plaintext refresh token.
    - _Requirements: 3.2.1–3.2.5, 3.2.10, 3.2.15_

  - [ ] 3.4 Implement transactional registration and login
    - Create CUSTOMER/profile/refresh-family/audit atomically on registration and update last login/create refresh-family/audit atomically on login.
    - Handle uniqueness races, inactive/invalid credentials, write failures, and token exposure only after commit.
    - _Requirements: 3.1.1–3.1.12, 3.1.19, 6.3.1–6.3.8_

  - [ ] 3.5 Implement refresh rotation and reuse detection
    - Lock and conditionally rotate one active refresh token, link replacements, handle concurrent losers and revoked-token reuse, revoke the entire family, and append one sanitized high-severity audit record.
    - Guarantee one rotation winner, no extra active descendant, and no token response before commit.
    - _Requirements: 3.2.6–3.2.11, 3.2.17_

  - [ ] 3.6 Implement logout, logout-all, and refresh retention
    - Add idempotent single-token logout, transactional user-wide token-version increment/revocation/audit, and leaf-safe retention of eligible revoked or expired token rows.
    - Preserve other users and return exact success counts/contracts.
    - _Requirements: 3.2.12–3.2.17_

  - [ ] 3.7 Implement access authentication, RBAC, scope, protocol, and default rate guards
    - Add Bearer extraction, full current-user/role/version validation, public-route metadata, role metadata, non-disclosing scope decisions, endpoint-before-default rolling limits, and safe 401/403/404 mapping.
    - Apply protection to all current routes and provide reusable metadata/policies for later modules.
    - _Requirements: 3.3.1–3.3.21_

  - [ ] 3.8 Implement `auth/me` and concurrency-safe password change
    - Return role-appropriate profile data; lock/recheck password changes, replace the hash, increment token version once, revoke active refresh tokens, and audit in one transaction.
    - Handle same-password, wrong-current-password, overlapping requests, and write-failure rollback exactly.
    - _Requirements: 3.1.13–3.1.19_

  - [ ] 3.9 Write authentication and authorization unit tests
    - Test normalization, password rules/hash verification, all JWT claim/time branches, login admission, refresh claim consistency, role/scope decisions, rate limits, and credential-safe errors.
    - Use injected clocks, deterministic IDs/randomness, and no production credentials.
    - _Requirements: 14.1.3, 14.1.5–14.1.9, 14.2.1–14.2.3_

  - [ ] 3.10 Write authentication PostgreSQL integration tests
    - Test concurrent duplicate registration, refresh rotation/reuse races, overlapping password changes, logout-all isolation, retention, every transactional fault point, and before/after state equality on rejection.
    - Verify plaintext credentials/tokens never persist and audit state is sanitized.
    - _Requirements: 3.1.3–3.1.5, 3.1.18–3.1.19, 3.2.5–3.2.17, 14.1.10, 14.1.13_

  - [ ] 3.11 Write authentication and RBAC REST E2E tests
    - Cover every auth route, success/error status, exact envelope/field set, missing and invalid credential variant, inactive/stale user, wrong role, security header, production protocol, and authenticated/unauthenticated default limit.
    - Assert rejected requests create no domain mutation.
    - _Requirements: 3.1.1–3.1.19, 3.2.6–3.2.15, 3.3.1–3.3.21, 14.1.11, 14.2.1–14.2.3_

  - [ ] 3.12 Write property test for email normalization uniqueness
    - **Property 1: Email normalization has one uniqueness domain**
    - Generate valid emails and whitespace/case variants; assert equal normalization and at most one committed user.
    - **Validates: Requirements 2.2.1, 3.1.1, 3.1.4–3.1.5, 14.3.1, 14.3.35–14.3.37**

  - [ ] 3.13 Write property test for password hashing
    - **Property 2: Password hashing verifies exactly the supplied password**
    - Generate Strong_Password values and unequal alternatives; assert cost-12 verification behavior and no plaintext persistence.
    - **Validates: Requirements 3.1.1, 3.1.3, 14.3.2, 14.3.35–14.3.37**

  - [ ] 3.14 Write property test for sequential refresh rotation
    - **Property 3: Sequential refresh rotation leaves one active descendant**
    - Generate finite valid rotation chains and assert linked revoked ancestors plus exactly one active latest token.
    - **Validates: Requirements 3.2.5–3.2.7, 14.3.3, 14.3.35–14.3.37**

  - [ ] 3.15 Write property test for concurrent refresh rotation
    - **Property 4: Concurrent refresh rotation has one winner**
    - Generate concurrent schedules against one token and assert one replacement winner, bounded direct replacement count, and correct reuse cleanup.
    - **Validates: Requirements 3.2.8–3.2.11, 14.3.4, 14.3.35–14.3.37**

  - [ ] 3.16 Write property test for the authorization matrix
    - **Property 5: Authorization equals the declared role/resource matrix**
    - Generate roles, endpoint operations, ownership/assignment/existence facts, and assert exact grant/deny behavior with zero denied side effects.
    - **Validates: Requirements 3.3.1–3.3.12, 5.2.1–5.2.17, 14.3.5, 14.3.35–14.3.37**

  - [ ] 3.17 Pass the Phase 3 validation gate
    - Run authentication unit, property, PostgreSQL race/rollback, and REST E2E suites plus lint, format, and build.
    - Keep Phase 4 pending until every token, credential, RBAC, scope, transaction, and redaction assertion passes.
    - _Requirements: 1.1.14–1.1.15, 14.1.19–14.1.20_

- [ ] 4. Phase 4 — Implement users, customers, and couriers
  - [ ] 4.1 Implement user self-service and exact User views
    - Add `GET/PATCH /api/v1/users/me`, profile DTOs/mappers, immutable-field protection, phone uniqueness handling, and transactional sanitized audit writes.
    - Wire the existing password-change route to the user controller without duplicating authentication logic.
    - _Requirements: 4.1.1–4.1.9, 3.1.14–3.1.19_

  - [ ] 4.2 Implement customer self-service and administration
    - Add customer self routes plus ADMIN create/list/detail/update routes, exact DTOs/views, scoped queries, intersection filters, search, allowed sorts, pagination, uniqueness handling, and atomic audits.
    - Ensure admin creation issues no token and profile operations create no shipment-side rows.
    - _Requirements: 4.2.1–4.2.15_

  - [ ] 4.3 Implement courier self-service, availability, and administration
    - Add courier self/availability routes and ADMIN create/list/detail/update routes with exact DTOs/views, search/filter/sort rules, uniqueness handling, and audit transactions.
    - Preserve active assignments during availability changes and prevent couriers from mutating administrative fields.
    - _Requirements: 4.3.1–4.3.15, 4.3.23–4.3.25_

  - [ ] 4.4 Implement administrative user activation and deactivation
    - Add `PATCH /api/v1/admin/users/:userId/status` with exact body handling, idempotent no-write behavior, token revocation/version changes, active-delivery courier conflict checks, audit, and a post-commit socket-revocation port.
    - Leave the last-active-ADMIN concurrency invariant to its Phase 9 extension while keeping this endpoint transaction-safe.
    - _Requirements: 4.3.16–4.3.22, 4.3.25_

  - [ ] 4.5 Write profile and administration unit tests
    - Test DTO allowlists, exact response projections, immutable fields, search/filter/sort builders, availability policy, activation decisions, and sanitized audit commands.
    - Assert no credential/token/internal field can enter a profile response.
    - _Requirements: 4.1.1–4.1.8, 4.2.1–4.2.14, 4.3.1–4.3.24, 14.1.9_

  - [ ] 4.6 Write profile PostgreSQL integration tests
    - Test phone/email/employee-code races, atomic user/profile creation, update rollback, deactivation token revocation, active-delivery conflict, idempotent activation state, and relation isolation.
    - Use before/after snapshots for every rejected or injected-failure mutation.
    - _Requirements: 4.1.4–4.1.9, 4.2.4–4.2.5, 4.2.15, 4.3.1–4.3.3, 4.3.19–4.3.22, 4.3.25, 14.1.10, 14.1.13_

  - [ ] 4.7 Write profile and administration REST E2E tests
    - Cover every user/customer/courier/status path and method, all roles, self/admin scope, malformed and absent identifiers, filters/sorts/pages, exact envelopes, disclosure restrictions, and no-write reads.
    - Verify non-ADMIN administration calls fail before profile queries or mutations.
    - _Requirements: 4.1.1–4.1.9, 4.2.1–4.2.15, 4.3.1–4.3.25, 14.1.11, 14.2.1–14.2.3_

  - [ ]* 4.8 Add an extended Unicode/search regression corpus
    - Add supplemental generated examples for Unicode person names, normalized email search, whitespace-heavy company names, and mixed-case vehicle data beyond the mandatory boundary suite.
    - This task is optional and must not replace any required DTO, database, or E2E assertion.
    - _Requirements: 4.2.7–4.2.8, 4.3.9–4.3.10_

  - [ ] 4.9 Pass the Phase 4 validation gate
    - Run all profile unit, PostgreSQL integration, and REST E2E suites plus prior-phase regression checks.
    - Keep Phase 5 pending until uniqueness, scope, projection, token-revocation, and rollback behavior pass.
    - Ensure all tests pass, ask the user if questions arise.
    - _Requirements: 1.1.14–1.1.15, 14.1.19–14.1.20_

- [ ] 5. Phase 5 — Implement shipments, tracking, and lifecycle
  - [ ] 5.1 Create shipment DTOs, views, controllers, and route contracts
    - Add exact create/update/status/list/path/query DTOs and controllers for shipment create/list/detail/update/status plus unpaginated tracking timeline.
    - Define complete, summary, active-courier, historical-courier-redacted, and timeline projections with no internal fields.
    - _Requirements: 5.1.1–5.1.18, 5.2.1–5.2.20, 5.3.1–5.3.26_

  - [ ] 5.2 Implement tracking-number and address-identity policies
    - Add secure uppercase tracking candidate generation with five-conflict exhaustion and normalized pickup/delivery identity comparison using trim, case folding, and whitespace collapse.
    - Keep client values out of generated tracking numbers and reject equivalent addresses before writes.
    - _Requirements: 5.1.5–5.1.8, 5.1.16_

  - [ ] 5.3 Implement transactional shipment creation
    - Create shipment, two address kinds, sequence-1 public event, and sanitized audit atomically; retry only named tracking-number conflicts and expose success only after commit.
    - Derive ownership from the authenticated customer and create no assignment, location, token, or notification rows.
    - _Requirements: 5.1.1–5.1.8, 5.1.17–5.1.18, 6.3.7–6.3.8_

  - [ ] 5.4 Implement optimistic shipment patching
    - Add owner/ADMIN state policy, full nested replacement for supplied values, immutable field enforcement, conditional `(id, version)` update, exact version increment, address-equivalence recheck, and atomic audit.
    - Return conflict responses without losing-operation side effects under concurrent updates.
    - _Requirements: 5.1.9–5.1.16, 5.1.18, 6.3.11–6.3.13_

  - [ ] 5.5 Implement scoped shipment lists and detail queries
    - Add CUSTOMER ownership, COURIER active/historical assignment, and ADMIN scope predicates; all exact filters, role-specific filters, sorts, tie breaks, pagination, and complete/limited address projections.
    - Make out-of-scope detail indistinguishable from absence and keep reads side-effect free.
    - _Requirements: 5.2.1–5.2.12, 5.2.16–5.2.20_

  - [ ] 5.6 Implement the role-visible tracking timeline
    - Query immutable events in sequence order and project PUBLIC-only owner timelines versus PUBLIC+INTERNAL courier/admin timelines.
    - Apply active/historical scope exactly and write no records during successful reads.
    - _Requirements: 5.2.13–5.2.19_

  - [ ] 5.7 Implement the pure lifecycle transition policy
    - Encode the exhaustive source/target/actor/owner/active-courier/operation matrix, terminal absorption, same-state rejection, assignment-only target, and conditional reason/note/delivered-to rules.
    - Preserve the required evaluation order: DTO, scope, version, then transition policy.
    - _Requirements: 5.3.1–5.3.14_

  - [ ] 5.8 Implement accepted lifecycle transactions and side-effect ports
    - Atomically update status/version/timestamps, append contiguous status and proof events, select/persist exact notifications, close terminal assignments, clear current courier, and append sanitized audit state.
    - Return allowlisted post-commit plans, preserve failed-delivery assignments, support unlimited reattempt cycles, and emit nothing on rollback.
    - _Requirements: 5.3.15–5.3.26, 6.2.3, 6.2.6, 6.3.7–6.3.13_

  - [ ] 5.9 Write shipment and lifecycle unit tests
    - Test tracking collisions/exhaustion, address equivalence, patch policy, role projections, all filters/sorts, every matrix edge/non-edge, conditional fields, timestamp replacement, and terminal effects.
    - Validate exact response/event/notification/audit payload allowlists with deterministic time/randomness.
    - _Requirements: 5.1.1–5.1.18, 5.2.1–5.2.20, 5.3.1–5.3.26, 14.1.9_

  - [ ] 5.10 Write shipment PostgreSQL integration tests
    - Test atomic create/update/transition, generated-number conflicts, optimistic races across patch/lifecycle operations, event sequencing, terminal assignment close, notification deduplication, and every write-failure rollback boundary.
    - Assert losing requests create no event, notification, audit, or post-commit emission.
    - _Requirements: 5.1.6–5.1.18, 5.3.5–5.3.26, 6.3.7–6.3.13, 14.1.10, 14.1.13_

  - [ ] 5.11 Write shipment and lifecycle REST E2E tests
    - Cover every shipment route, role/scope outcome, list filter/sort/page/date boundary, full versus redacted detail, timeline visibility, lifecycle edge, error precedence, optimistic conflict, and exact response field set.
    - Verify all rejected mutations preserve state and all successful reads are write-free.
    - _Requirements: 5.1.1–5.1.18, 5.2.1–5.2.20, 5.3.1–5.3.26, 14.1.11, 14.2.2–14.2.3_

  - [ ] 5.12 Write property test for persisted tracking numbers
    - **Property 6: Persisted tracking numbers are formatted and unique**
    - Generate accepted candidate streams and assert exact format, uniqueness, and independence from client-controlled values.
    - **Validates: Requirements 2.2.3, 5.1.5–5.1.6, 14.3.6, 14.3.35–14.3.37**

  - [ ] 5.13 Write property test for lifecycle authorization
    - **Property 7: Lifecycle authorization is exactly the matrix**
    - Generate complete state/target/actor/scope/operation/conditional-field combinations and compare policy results to a canonical reference matrix.
    - **Validates: Requirements 5.3.1–5.3.2, 5.3.7, 5.3.10–5.3.14, 14.3.7, 14.3.35–14.3.37**

  - [ ] 5.14 Write property test for accepted lifecycle paths
    - **Property 8: Accepted lifecycle paths preserve history invariants**
    - Generate accepted paths from CREATED and assert matrix adjacency, increasing versions/sequences, monotonic event times, and final-state/event agreement.
    - **Validates: Requirements 5.3.15–5.3.20, 5.3.25, 6.1.13–6.1.15, 14.3.8, 14.3.35–14.3.37**

  - [ ] 5.15 Write property test for terminal status absorption
    - **Property 9: Terminal statuses are absorbing**
    - Generate paths reaching each terminal status and assert every outbound target is rejected with complete state preservation.
    - **Validates: Requirements 5.3.8–5.3.9, 14.3.9, 14.3.35–14.3.37**

  - [ ] 5.16 Write property test for optimistic version races
    - **Property 11: One optimistic version has at most one committed mutation**
    - Generate valid competing operations at one version and assert one increment/commit maximum and side-effect-free losers.
    - **Validates: Requirements 5.1.11–5.1.12, 5.3.5–5.3.6, 6.3.11–6.3.13, 14.3.11, 14.3.35–14.3.37**

  - [ ] 5.17 Pass the Phase 5 validation gate
    - Run shipment/lifecycle unit, property, PostgreSQL transaction/race, and REST E2E suites, then lint, format, and build.
    - Keep Phase 6 pending until all status, scope, version, history, atomicity, and projection assertions pass.
    - _Requirements: 1.1.14–1.1.15, 14.1.19–14.1.20_

- [ ] 6. Phase 6 — Complete events, notifications, audit, and atomic side effects
  - [ ] 6.1 Implement immutable manual-event and event-list services
    - Add shared per-shipment sequence locking, manual NOTE/EXCEPTION validation, active-courier/ADMIN policy, occurrence-time bounds, append route, paginated list route, role visibility, filters, sorts, and no update/delete routes.
    - Reuse the same event writer used by shipment transactions so all producers remain contiguous.
    - _Requirements: 6.1.1–6.1.23_

  - [ ] 6.2 Complete notification recipient selection and persistence
    - Implement exact status/assignment/reassignment/manual-exception recipient/type rules, event-derived deduplication keys, unique replay handling, and post-commit private-room plans.
    - Ensure version 1 performs no email, SMS, mobile/web push, webhook, or provider request.
    - _Requirements: 6.2.1–6.2.11_

  - [ ] 6.3 Implement notification query and read endpoints
    - Add own-notification list, unread count, mark-one, and read-all routes with exact filters/sorts/pagination and one-way idempotent `readAt` semantics.
    - Hide other users' notifications and expose no delete route.
    - _Requirements: 6.2.12–6.2.26_

  - [ ] 6.4 Complete append-only audit services and admin-safe projection
    - Centralize server-derived audit actions/entities, operation allowlists, recursive denylist sanitization, HTTP/maintenance request IDs, immutable persistence, and an ADMIN-safe projection that omits IP/user-agent.
    - Wire prior auth/profile/shipment audit commands through the same implementation and expose no update/delete operation.
    - _Requirements: 6.3.1–6.3.6, 6.3.14–6.3.15_

  - [ ] 6.5 Complete atomic side-effect and post-commit orchestration
    - Ensure every multi-write use case shares one transaction, returns committed allowlisted emission plans only after commit, applies scope revocations before later broadcasts, and treats broadcast failure as non-compensating.
    - Add fault-injection seams at every required write boundary and preserve REST recovery semantics.
    - _Requirements: 6.3.7–6.3.13, 5.3.26, 8.2.8–8.2.13_

  - [ ] 6.6 Write event, notification, and audit unit tests
    - Test event authorization/time/filter/order, notification recipient sets/dedup keys/read behavior, nested case-insensitive audit sanitization, exact admin projection, and no-external-channel behavior.
    - Test commit-plan ordering and rollback/broadcast-failure decisions with pure doubles.
    - _Requirements: 6.1.1–6.1.23, 6.2.1–6.2.26, 6.3.1–6.3.15, 14.1.9_

  - [ ] 6.7 Write side-effect PostgreSQL integration tests
    - Race event producers, notification replays, and concurrent read requests; inject each required write failure and compare complete before/after state.
    - Verify contiguous committed sequences, no rollback gaps, exact notification cardinality, immutable rows, and post-commit observability.
    - _Requirements: 6.1.13–6.1.16, 6.2.9–6.2.11, 6.2.18–6.2.26, 6.3.7–6.3.13, 14.1.10, 14.1.13_

  - [ ] 6.8 Write event and notification REST E2E tests
    - Cover all append/list/read/count/read-all paths, role/scope/visibility branches, filters/sorts/pages, malformed and reversed dates, exact fields, idempotency, and no-write reads.
    - Assert unauthorized/out-of-scope calls and injected failures preserve every affected table.
    - _Requirements: 6.1.1–6.1.23, 6.2.12–6.2.26, 14.1.11, 14.2.2–14.2.3_

  - [ ] 6.9 Write property test for atomic mutation rollback
    - **Property 10: Failed atomic mutations preserve pre-state**
    - Generate domain mutations and required-write fault points; assert complete pre/post state equality and no success realtime plan.
    - **Validates: Requirements 6.3.7–6.3.8, 14.2.14, 14.3.10, 14.3.35–14.3.37**

  - [ ] 6.10 Write property test for concurrent event sequencing
    - **Property 13: Concurrent event creation remains contiguous**
    - Generate committed/rolled-back concurrent schedules and assert unique sequences equal every integer from one through committed count.
    - **Validates: Requirements 6.1.13–6.1.15, 14.3.13, 14.3.35–14.3.37**

  - [ ] 6.11 Write property test for notification idempotency
    - **Property 19: Notification event keys are idempotent**
    - Generate event/recipient/type replays and concurrent schedules; assert exactly one row per deterministic key.
    - **Validates: Requirements 6.2.9–6.2.11, 14.3.19, 14.3.35–14.3.37**

  - [ ]* 6.12 Add an extended audit-sanitizer mutation corpus
    - Add supplemental deeply nested, mixed-case, cyclic-safe, and unusual-key fixtures beyond the mandatory prohibited-field cases.
    - This task is optional and must not replace required audit/log disclosure tests.
    - _Requirements: 6.3.3–6.3.5, 14.2.12_

  - [ ] 6.13 Pass the Phase 6 validation gate
    - Run event/notification/audit unit, property, PostgreSQL race/fault, and REST E2E suites plus all earlier regressions.
    - Keep Phase 7 pending until sequence, recipient, sanitization, atomicity, and no-external-channel checks pass.
    - _Requirements: 1.1.14–1.1.15, 14.1.19–14.1.20_

- [ ] 7. Phase 7 — Implement assignment and exact courier location
  - [ ] 7.1 Create assignment/reassignment DTOs, controllers, and policies
    - Add exact assign/reassign bodies, canonical identifiers, ADMIN-only route metadata, courier eligibility policy, version-first conflict ordering, and state/target/reason rules.
    - Reject every malformed, missing, same-courier, unavailable, inactive, wrong-role, wrong-state, or conflicting request without mutation.
    - _Requirements: 7.1.1–7.1.8, 7.1.12–7.1.13_

  - [ ] 7.2 Implement assignment and reassignment transactions
    - Atomically create/close assignments, update current courier/status/timestamps/version, append exact PUBLIC/INTERNAL events, create recipient notifications, audit, and return post-commit plans.
    - Preserve availability and original `assignedAt` on reassignment; ensure rollback and optimistic/active-assignment races have no side effects.
    - _Requirements: 7.1.9–7.1.19, 6.2.4–6.2.5, 6.3.7–6.3.13_

  - [ ] 7.3 Implement assignment history and courier assignment queries
    - Add ADMIN shipment assignment history and COURIER own assignment list with exact relations/projections, active/status/date filters, sorts, tie breaks, pagination, and no-write behavior.
    - Exclude credentials, token state, and unrelated users.
    - _Requirements: 7.1.20–7.1.26_

  - [ ] 7.4 Implement exact location admission and update
    - Add location DTO/controller, active-assignment and active-status scope, recorded-time window, stale-order check, transactional one-per-second admission, exact persistence, coordinate-free audit, and post-commit location plan.
    - Keep shipment/version/events/notifications unchanged by accepted updates.
    - _Requirements: 7.2.1–7.2.13_

  - [ ] 7.5 Implement exact location reads and retention
    - Add scoped latest-location selection with recorded/received/ID tie breaks and no collection/public exact-location route.
    - Add 90-day transactional retention with one execution time, coordinate-free audit, complete rollback, and preservation of non-location domain history.
    - _Requirements: 7.2.14–7.2.22_

  - [ ] 7.6 Write assignment and location unit tests
    - Test exact DTOs, policy/error precedence, eligibility, event/notification plans, assignment projections, location bounds/time/rate/stale logic, latest selection, and retention cutoff.
    - Use fixed clocks and exact decimal fixtures.
    - _Requirements: 7.1.1–7.1.26, 7.2.1–7.2.22, 14.1.9_

  - [ ] 7.7 Write assignment and location PostgreSQL integration tests
    - Test active-assignment partial uniqueness, optimistic assign/reassign races, current-courier equivalence, contiguous events, notification cardinality, one-second location races, stale updates, retention rollback, and all fault boundaries.
    - Assert failed operations produce no audit or realtime plan.
    - _Requirements: 7.1.7–7.1.19, 7.2.6–7.2.22, 14.1.10, 14.1.13_

  - [ ] 7.8 Write assignment and location REST E2E tests
    - Cover assign/reassign/history/courier-list/location update/location read routes across roles, scopes, states, versions, filters, temporal boundaries, rate limit, and exact response fields.
    - Verify non-disclosing 404 behavior and absence of exact-location collection/public exposure.
    - _Requirements: 7.1.1–7.1.26, 7.2.1–7.2.18, 14.1.11, 14.2.2–14.2.3_

  - [ ] 7.9 Write property test for assignment/current-courier equivalence
    - **Property 12: Assignment and current courier remain equivalent**
    - Generate assign/reassign/terminal-close/failed-delivery histories and assert at most one active assignment plus exact current-courier equivalence.
    - **Validates: Requirements 2.1.9, 2.2.6, 5.3.23–5.3.24, 7.1.9–7.1.18, 14.3.12, 14.3.35–14.3.37**

  - [ ] 7.10 Pass the Phase 7 validation gate
    - Run assignment/location unit, property, PostgreSQL race/retention, and REST E2E suites plus prior regressions.
    - Keep Phase 8 pending until assignment, current-courier, location privacy/time/rate, atomicity, and retention checks pass.
    - _Requirements: 1.1.14–1.1.15, 14.1.19–14.1.20_

- [ ] 8. Phase 8 — Implement authenticated Socket.IO tracking
  - [ ] 8.1 Implement `/tracking` namespace authentication
    - Add the sole Socket.IO namespace, read only `handshake.auth.accessToken`, reuse access-token verification, return exact connection errors, and join exactly one private user room before subscriptions.
    - Prevent unauthenticated namespaces and all Socket.IO business mutation commands.
    - _Requirements: 8.1.1–8.1.5, 8.2.7, 8.2.14_

  - [ ] 8.2 Implement socket session lifecycle and revocation registry
    - Track principals, expiry, shipment rooms, operation receipts, and user-indexed sockets; schedule expiry disconnection and a bounded active-user/token-version revalidation sweep.
    - Register shutdown cleanup and post-commit user deactivation disconnection without leaking handles.
    - _Requirements: 8.1.12, 8.1.14–8.1.18_

  - [ ] 8.3 Implement subscribe/unsubscribe validation, scope, acknowledgements, and limits
    - Add exact payload validation, positive/negative ack shapes, owner/active-courier/ADMIN scope, idempotent subscribe/unsubscribe, 50-room limit, and 20-operation rolling limit.
    - Preserve all room membership on rejected operations and hide absent/out-of-scope shipments identically.
    - _Requirements: 8.1.6–8.1.16_

  - [ ] 8.4 Implement assignment-driven shipment-room revocation
    - Wire assignment/reassignment/terminal/user changes to remove sockets that lost active-courier scope before any later transaction broadcast.
    - Preserve authorized rooms and the private user room until disconnect.
    - _Requirements: 8.1.18–8.1.19, 8.2.8–8.2.9_

  - [ ] 8.5 Implement exact post-commit realtime event delivery
    - Map committed plans to the four allowed server event names and exact status, assignment, location, and notification payloads; enforce assignment status-before-assignment ordering.
    - Broadcast only after committed REST state is observable, sanitize failures, never compensate database state, and provide no replay on reconnect.
    - _Requirements: 8.2.1–8.2.14, 6.3.9–6.3.10_

  - [ ] 8.6 Write Socket.IO authentication, room, and limit tests
    - Test missing/invalid/stale/inactive tokens, exact connect errors, private-room timing, payload validation, role scope, duplicate subscriptions, unsubscribe, room cap, rolling operation limit, and expiry/inactivity disconnect.
    - Assert every rejection preserves memberships.
    - _Requirements: 8.1.1–8.1.18, 14.1.12, 14.2.1_

  - [ ] 8.7 Write Socket.IO commit-order and recovery tests
    - Test exact event names/keys, status-before-assignment order, notification privacy, scope-loss eviction, rollback silence, post-commit emission failure, reconnect reauthentication/resubscription, no replay, and REST recovery.
    - Verify no unsupported client mutation event changes domain state.
    - _Requirements: 8.1.19, 8.2.1–8.2.14, 14.1.12, 14.2.14–14.2.15_

  - [ ] 8.8 Write property test for realtime persistence correspondence
    - **Property 34: Every observed realtime event has committed REST state**
    - Generate allowlisted domain events and assert each observation corresponds to an authorized REST-visible committed version/event/assignment/location/notification state.
    - **Validates: Requirements 6.3.9, 8.2.1–8.2.13, 14.3.34, 14.3.35–14.3.37**

  - [ ] 8.9 Pass the Phase 8 validation gate
    - Run all Socket.IO authentication, scope, limit, ordering, fault, disconnect, recovery, and property tests plus earlier REST/database regressions.
    - Keep Phase 9 pending until every socket contract and post-commit invariant passes with no open handles.
    - Ensure all tests pass, ask the user if questions arise.
    - _Requirements: 1.1.14–1.1.15, 14.1.12, 14.1.19–14.1.20_

- [ ] 9. Phase 9 — Implement administration and analytics
  - [ ] 9.1 Implement administrative user list and detail endpoints
    - Add ADMIN-only paginated user list/detail routes with exact role/activity/date/search intersections, allowed sorts/tie breaks, related profile projection, canonical identifiers, and no-write reads.
    - Exclude credentials, token state, and unrelated data.
    - _Requirements: 9.1.1–9.1.7, 9.1.13, 9.1.17_

  - [ ] 9.2 Implement the administrative audit-log endpoint
    - Add exact ADMIN-only audit filters, sorts, pagination, date validation, and the sanitized response field allowlist.
    - Exclude IP, user agent, secrets, complete contact/address/location data, and raw request/response data.
    - _Requirements: 9.1.8–9.1.13, 9.1.17_

  - [ ] 9.3 Add the last-active-ADMIN transactional invariant
    - Extend user deactivation with one global lock, active-ADMIN count enforcement, sanitized denial audit, and concurrency behavior that permits exactly `n - 1` deactivations.
    - Preserve at least one active ADMIN and all denied-request user/token state.
    - _Requirements: 9.1.14–9.1.16, 4.3.19–4.3.22_

  - [ ] 9.4 Implement analytics query resolution
    - Add shared from/to/timezone/bucket DTOs and resolver with fixed request-time defaults, timezone validation, `from < to`, 366-day bound, and half-open intervals.
    - Define the exact status-to-lifecycle timestamp map and local day/week/month boundaries.
    - _Requirements: 9.2.1–9.2.8, 9.2.12_

  - [ ] 9.5 Implement overview analytics
    - Add the ADMIN overview query for created/outcome status counts and current active/available profile counts with exact non-negative integer fields.
    - Exclude all customer PII and execute no writes.
    - _Requirements: 9.2.9–9.2.11, 9.2.21–9.2.23_

  - [ ] 9.6 Implement timezone-aware shipment bucket analytics
    - Generate every local calendar bucket intersecting the interval, serialize UTC starts, and count each mapped lifecycle timestamp in the bucket/interval intersection.
    - Handle DST and partial boundary buckets in parameter-bound PostgreSQL queries.
    - _Requirements: 9.2.12–9.2.14, 9.2.21–9.2.23_

  - [ ] 9.7 Implement courier analytics
    - Calculate assignment, delivered, failure-at-event-assignment, active-at-interval-end, and average delivery metrics with exact ordering and half-up hundredth rounding.
    - Return null for no duration samples and only the allowed courier identity/metric fields.
    - _Requirements: 9.2.15–9.2.23_

  - [ ] 9.8 Write administration and analytics unit tests
    - Test admin query builders/projections, last-admin decisions, analytics defaults/validation, status mapping, timezone/DST bucket boundaries, courier attribution, mean rounding, and privacy allowlists.
    - Use fixed clocks and reference-model fixtures.
    - _Requirements: 9.1.1–9.1.17, 9.2.1–9.2.23, 14.1.9_

  - [ ] 9.9 Write administration and analytics PostgreSQL integration tests
    - Test concurrent all-admin deactivation, exact `n - 1` commits, denial audits, admin/audit filters, aggregate SQL over boundary fixtures, DST intervals, assignment/event temporal attribution, and read-only behavior.
    - Compare database results with a pure reference model.
    - _Requirements: 9.1.14–9.1.17, 9.2.7–9.2.23, 14.1.10_

  - [ ] 9.10 Write administration and analytics REST E2E tests
    - Cover all admin user/audit/analytics paths, non-ADMIN denial before query, malformed filters/timezones/buckets/ranges, defaults, exact field sets, ordering, and no-write responses.
    - Assert analytics never exposes prohibited customer/package/location/token/audit details.
    - _Requirements: 9.1.1–9.1.17, 9.2.1–9.2.23, 14.1.11, 14.2.3, 14.2.13_

  - [ ] 9.11 Write property test for analytics reference equivalence
    - **Property 28: Analytics equals the reference interval model**
    - Generate valid intervals, timezones, buckets, shipments, events, assignments, and couriers; compare counts/boundaries/averages to exact reference arithmetic.
    - **Validates: Requirements 9.2.1–9.2.22, 14.3.28, 14.3.35–14.3.37**

  - [ ] 9.12 Pass the Phase 9 validation gate
    - Run administration/analytics unit, property, PostgreSQL concurrency/reference, and REST E2E suites plus all earlier regressions.
    - Keep Phase 10 pending until last-admin, interval, timezone, attribution, rounding, and privacy checks pass.
    - _Requirements: 1.1.14–1.1.15, 14.1.19–14.1.20_

- [ ] 10. Phase 10 — Implement local QR shipment access
  - [ ] 10.1 Implement canonical local QR generation
    - Add scoped `GET /shipments/:shipmentId/qr`, exact base-URL-plus-tracking payload construction, local PNG encoding, payload-length enforcement, private/no-store headers, and non-JSON response handling.
    - Make generation read-only and prohibit DNS, HTTP, redirects, and external QR providers.
    - _Requirements: 10.1.1–10.1.9, 10.1.21_

  - [ ] 10.2 Implement canonical local QR resolution
    - Add ADMIN/active-courier `POST /qr/resolve`, exact body validation, byte-for-byte canonical reconstruction, local parsing, scope-safe lookup, sanitized audit transaction, and ShipmentSummary projection.
    - Reject every malformed/noncanonical/foreign payload without fetch, navigation, redirect, or shipment-state mutation.
    - _Requirements: 10.1.10–10.1.20_

  - [ ] 10.3 Write QR unit and local integration tests
    - Decode generated PNGs to the exact payload; test payload limits, malformed encodings/origins/paths/case/trailing data, local-only behavior, scope policy, audit sanitization, and state preservation.
    - Fail any attempted DNS/outbound request or redirect.
    - _Requirements: 10.1.1–10.1.20, 14.1.9, 14.1.14–14.1.16_

  - [ ] 10.4 Write QR REST E2E tests
    - Cover owner/active courier/ADMIN generation, denied resolution roles/scopes, malformed/absent identifiers, PNG content type/cache headers, exact summary response, audit failure rollback, and zero 3xx responses.
    - Assert no internal UUID or PII appears in decoded payloads.
    - _Requirements: 10.1.1–10.1.20, 14.1.11, 14.2.13_

  - [ ] 10.5 Write property test for QR round trips
    - **Property 26: QR encode and canonical resolve round-trip**
    - Generate valid tracking numbers/base URLs and assert local decode plus authorized resolve recover the same tracking number without domain-state change.
    - **Validates: Requirements 10.1.2–10.1.5, 10.1.12, 10.1.19, 14.3.26, 14.3.35–14.3.37**

  - [ ] 10.6 Write property test for noncanonical QR safety
    - **Property 27: Noncanonical QR payloads never cause external action**
    - Generate foreign, wrong-path, malformed, encoded, trailing, and oversized payloads; assert rejection with no DNS, fetch, redirect, or navigation.
    - **Validates: Requirements 10.1.11–10.1.18, 14.3.27, 14.3.35–14.3.37**

  - [ ] 10.7 Pass the Phase 10 validation gate
    - Run QR unit, property, local integration, and REST E2E suites with outbound networking denied, then run prior regressions.
    - Keep Phase 11 pending until canonical round-trip, scope, audit, cache, privacy, and no-external-action checks pass.
    - _Requirements: 1.1.14–1.1.15, 14.1.19–14.1.20_

- [ ] 11. Phase 11 — Implement privacy-preserving public tracking
  - [ ] 11.1 Implement the exact public tracking projection and uniform lookup
    - Add a scope-free database selection containing only projection inputs and map the exact top-level, locality, public-event, nullable timestamp, and optional-location contract.
    - Return one indistinguishable no-store 404 error for malformed and unknown tracking numbers with no write or outbound call.
    - _Requirements: 11.1.1–11.1.8, 11.1.21–11.1.22_

  - [ ] 11.2 Implement public tracking rolling admission
    - Add source-IP admission before format/lookup/ETag processing, count admitted 200/304/404 outcomes, reject request 61 without counting it, and calculate bounded `Retry-After`.
    - Keep this endpoint-specific limiter ahead of the default unauthenticated limiter.
    - _Requirements: 11.1.9–11.1.15, 3.3.20_

  - [ ] 11.3 Implement canonical ETags and conditional caching
    - Add stable canonical serialization of PublicTrackingView, quoted SHA-256 base64url validators, complete-member/`*` If-None-Match matching, bodyless 304 handling, and exact success cache headers.
    - Include null values, event order, and optional-location presence while excluding envelope metadata.
    - _Requirements: 11.1.16–11.1.20, 11.2.13_

  - [ ] 11.4 Implement delayed approximate public location
    - Select only old-enough records from the current active assignment in active statuses, apply recorded-time/ID tie breaks, round decimal values half away from zero at 0–2 places, normalize negative zero, and emit only three allowed fields.
    - Omit the property for disabled, inactive, unassigned, or no-eligible cases without modifying stored coordinates.
    - _Requirements: 11.2.1–11.2.13_

  - [ ] 11.5 Wire the public tracking controller and response branches
    - Assemble limiter, uniform lookup, projection, optional location, ETag, cache headers, success envelope, 304, 404, and 429 paths in the mandated evaluation order.
    - Ensure the public endpoint creates no socket capability and performs no domain write or outbound request.
    - _Requirements: 11.1.1–11.1.22, 11.2.1–11.2.13_

  - [ ] 11.6 Write public tracking unit tests
    - Test exact-key redaction, uniform errors, limiter boundaries/expiry, Retry-After, canonical serialization/ETags, If-None-Match parsing, location eligibility/tie breaks/rounding, and all omission conditions.
    - Use fixed clocks and exact decimal/reference JSON fixtures.
    - _Requirements: 11.1.1–11.1.22, 11.2.1–11.2.13, 14.1.9, 14.2.4–14.2.7_

  - [ ] 11.7 Write public projection PostgreSQL integration tests
    - Populate mixed public/internal histories and old/new/current/historical assignment locations; verify query selection, ordering, no-write behavior, and absence of prohibited source values.
    - Confirm changed public representation changes the validator while private-only changes do not.
    - _Requirements: 11.1.2–11.1.6, 11.1.16–11.1.18, 11.2.4–11.2.13, 14.1.10_

  - [ ] 11.8 Write public tracking REST E2E and security tests
    - Cover exact 200/304/404/429 contracts, headers/body bytes, admission 60/rejection 61/rolling expiry, malformed-vs-unknown equality, cache behavior, configuration modes, and exact nested field sets.
    - Assert no unauthenticated socket, exact coordinate, identity, package, credential, or internal event disclosure.
    - _Requirements: 11.1.1–11.1.22, 11.2.1–11.2.13, 14.1.11, 14.2.4–14.2.7, 14.2.13_

  - [ ] 11.9 Write property test for eligible approximate location
    - **Property 20: Public approximate location is eligible, rounded, and allowlisted**
    - Generate enabled configurations/histories and assert current-assignment delay selection, tie breaks, rounding, and exact key set.
    - **Validates: Requirements 11.2.4–11.2.6, 11.2.10, 14.3.20, 14.3.35–14.3.37**

  - [ ] 11.10 Write property test for ineligible location omission
    - **Property 21: Ineligible public location is omitted**
    - Generate shipments without an eligible old-enough current-assignment active-status location and assert property absence.
    - **Validates: Requirements 11.2.7–11.2.9, 14.3.21, 14.3.35–14.3.37**

  - [ ] 11.11 Write property test for the public privacy projection
    - **Property 22: Public tracking is an exact privacy projection**
    - Generate shipment/address/event/location aggregates and assert exact allowed keys plus zero values derived from prohibited fields.
    - **Validates: Requirements 11.1.2–11.1.6, 11.2.10, 14.3.22, 14.3.35–14.3.37**

  - [ ] 11.12 Write property test for stable equivalent ETags
    - **Property 23: Equivalent public representations have equal ETags**
    - Generate byte-equivalent canonical PublicTrackingView pairs and assert equal quoted validators.
    - **Validates: Requirements 11.1.16–11.1.17, 14.3.23, 14.3.35–14.3.37**

  - [ ] 11.13 Write property test for public-change ETag invalidation
    - **Property 24: Allowed public changes invalidate ETags**
    - Mutate each allowed field, ordered event position, and optional-location presence and assert validator inequality.
    - **Validates: Requirements 11.1.18, 11.2.13, 14.3.24, 14.3.35–14.3.37**

  - [ ] 11.14 Write property test for public rolling admission
    - **Property 25: Public tracking rolling admission never exceeds sixty**
    - Generate receipt/outcome schedules and assert at most 60 admissions per rolling interval with rejected requests excluded.
    - **Validates: Requirements 11.1.9–11.1.15, 14.3.25, 14.3.35–14.3.37**

  - [ ]* 11.15 Add an extended public-privacy mutation corpus
    - Add supplemental mutation tests that introduce future model fields and verify explicit projectors/serializers continue to reject them.
    - This task is optional and must not replace mandatory exact-key and prohibited-source tests.
    - _Requirements: 11.1.2–11.1.6, 14.2.5, 14.2.13_

  - [ ] 11.16 Pass the Phase 11 validation gate
    - Run public unit, property, PostgreSQL selection, REST E2E, cache, rate, and disclosure suites with outbound networking denied.
    - Keep Phase 12 pending until uniform lookup, exact projection, conditional caching, delayed location, and privacy checks pass.
    - _Requirements: 1.1.14–1.1.15, 14.1.19–14.1.20_

- [ ] 12. Phase 12 — Implement optional Ollama summaries
  - [ ] 12.1 Implement AI module enablement and disabled short-circuit
    - Register the AI route structurally while making disabled mode return the exact no-store FEATURE_DISABLED response before shipment lookup, audit, or provider initialization/request.
    - Keep startup, health, migration, seed, shutdown, and every non-AI module independent of Ollama.
    - _Requirements: 12.1.1–12.1.6_

  - [ ] 12.2 Implement AI DTO admission, scope, and context projection
    - Add exact empty-or-question body validation, per-user 10/300-second admission before scope, canonical identifier validation, owner/historical-courier/ADMIN authorization, and role-visible context selection.
    - Delimit untrusted question/event text and allow only status, service level, locality, estimate, and exact event fields into provider context.
    - _Requirements: 12.1.7–12.1.24_

  - [ ] 12.3 Implement the bounded no-redirect Ollama adapter
    - Send at most one request to validated server-controlled base URL/model, follow no redirect, expose no tool/retrieval/fallback, abort at the configured timeout, and never retry.
    - Validate only non-empty Safe_Text answers through 4000 characters and classify every transport/status/JSON/output failure uniformly.
    - _Requirements: 12.1.25–12.1.28_

  - [ ] 12.4 Implement AI summary outcomes and sanitized audit
    - Return only answer/generatedAt/model after successful audit commit or AI_UNAVAILABLE after failed-invocation audit commit; map audit-write failure to INTERNAL_ERROR without returning an answer.
    - Persist no prompt/question/context/answer, preserve every non-audit domain record, and keep output advisory with no authority or side effect.
    - _Requirements: 12.1.27–12.1.33_

  - [ ] 12.5 Write AI unit tests
    - Test disabled short-circuit, exact bodies, admission boundaries, scope-before-context/call, context/event visibility keys, injection-like text isolation, one-request destination, timeout abort, no retry, redirects, malformed output, and audit commands.
    - Assert provider output cannot alter response contracts or domain behavior.
    - _Requirements: 12.1.1–12.1.33, 14.1.9, 14.2.8–14.2.9_

  - [ ] 12.6 Write AI integration and REST E2E tests
    - Use only a controlled loopback Ollama double for success/failure; test disabled/enabled-unreachable startup independence, all auth/scope/rate/error branches, exact output fields, sanitized audits, and non-AI state preservation.
    - Fail external DNS/network attempts and verify all non-AI health/auth/shipment/public/realtime operations remain available.
    - _Requirements: 12.1.1–12.1.33, 14.1.11, 14.1.14–14.1.16, 14.2.8–14.2.9, 14.2.17_

  - [ ] 12.7 Write property test for out-of-scope AI requests
    - **Property 30: Out-of-scope AI requests send and disclose nothing**
    - Generate authenticated out-of-scope requests and assert no context, provider request, or shipment response field.
    - **Validates: Requirements 12.1.7–12.1.9, 14.3.30, 14.3.35–14.3.37**

  - [ ] 12.8 Write property test for untrusted AI text authority
    - **Property 31: Untrusted AI text cannot expand authority**
    - Generate instruction-like questions/events and assert fixed context keys/destination/count, no tools or mutation, advisory output, and unchanged non-audit state.
    - **Validates: Requirements 12.1.18–12.1.25, 12.1.31–12.1.33, 14.3.31, 14.3.35–14.3.37**

  - [ ] 12.9 Write property test for Ollama failure mapping
    - **Property 32: Ollama failures map to one controlled outcome**
    - Generate transport, timeout, status, redirect, JSON, and answer-validation failures; assert no retry, sanitized audited AI_UNAVAILABLE, and preserved business state.
    - **Validates: Requirements 12.1.26, 12.1.28–12.1.31, 14.3.32, 14.3.35–14.3.37**

  - [ ] 12.10 Write property test for AI rolling admission
    - **Property 33: AI rolling admission never exceeds ten**
    - Generate per-user DTO-valid request schedules/outcomes and assert at most ten admissions with rejected requests excluded from the window.
    - **Validates: Requirements 12.1.13–12.1.17, 14.3.33, 14.3.35–14.3.37**

  - [ ]* 12.11 Add an extended adversarial AI text corpus
    - Add supplemental multilingual and encoding-varied disclosure/tool/redirect/mutation prompts beyond the mandatory generated classes.
    - This task is optional and must not introduce external model dependencies or replace required isolation tests.
    - _Requirements: 12.1.23–12.1.24, 14.2.9_

  - [ ] 12.12 Pass the Phase 12 validation gate
    - Run AI unit, property, loopback integration, REST E2E, network-denial, startup-independence, and non-AI regression suites.
    - Keep Phase 13 pending until disabled/unavailable isolation, scope, context, failure, audit, rate, and advisory-output checks pass.
    - Ensure all tests pass, ask the user if questions arise.
    - _Requirements: 1.1.14–1.1.15, 14.1.19–14.1.20_

- [ ] 13. Phase 13 — Publish Swagger and OpenAPI contracts
  - [ ] 13.1 Implement conditional Swagger/OpenAPI infrastructure
    - Configure Swagger UI at `/api/docs`, OpenAPI JSON at `/api/v1/openapi.json`, disabled-mode Error Envelopes, one Bearer scheme, unique operation-ID enforcement, safe examples, and no database/network access.
    - Add the canonical schemas for envelopes, pagination, errors, common scalars, and security metadata.
    - _Requirements: 13.1.1–13.1.4, 13.1.6, 13.1.9, 13.1.11–13.1.12, 13.1.16–13.1.18, 13.1.20_

  - [ ] 13.2 Document health and authentication contracts
    - Annotate health, register, login, refresh, logout, logout-all, auth/me, user self, and password routes with exact parameters/bodies/schemas/statuses/codes/security/headers and secret-free examples.
    - Describe token TTL, rotation/reuse, public-route security, DTO allowlists, and conditional fields.
    - _Requirements: 13.1.5–13.1.14, 13.1.16–13.1.17_

  - [ ] 13.3 Document profile and administrative-user contracts
    - Annotate customer, courier, notification, admin user, user-status, and audit-log operations with exact filters/sorts/pages/roles/scope/statuses and response allowlists.
    - Include deliberately non-disclosing outcomes and no credential-bearing examples.
    - _Requirements: 13.1.5–13.1.9, 13.1.11–13.1.14, 13.1.16–13.1.17_

  - [ ] 13.4 Document shipment and supporting operational contracts
    - Annotate shipment CRUD/tracking/status, event, assignment/reassignment/history, location, and QR operations with exact nested DTOs, lifecycle matrix, optimistic conflicts, role/scope notes, PNG response, headers, and all statuses/codes.
    - Reject unknown properties in documented schemas and use only synthetic examples.
    - _Requirements: 13.1.5–13.1.14, 13.1.16–13.1.17_

  - [ ] 13.5 Document public tracking, analytics, and optional AI contracts
    - Annotate public tracking conditional 304/cache/rate/redaction/location behavior, every analytics query/result, QR resolve, and AI disabled/enabled/scope/rate/failure/advisory behavior.
    - Ensure no production host, PII, exact coordinate, provider credential, or secret appears in examples.
    - _Requirements: 13.1.5–13.1.14, 13.1.16–13.1.17_

  - [ ] 13.6 Add the non-REST Socket.IO OpenAPI extension
    - Add one dedicated `/tracking` section covering handshake auth, client/server events, acknowledgements, room scope/limits, disconnects, payload allowlists, commit ordering, no mutation/replay, and REST recovery.
    - Keep it separate from REST path entries.
    - _Requirements: 13.1.15_

  - [ ] 13.7 Write OpenAPI and Swagger contract tests
    - Validate the declared OpenAPI schema, resolve every reference, compare runtime and documented method/path sets, enforce unique operation IDs/security, inspect exact request/response/status/header/content schemas, and scan examples for secrets/PII.
    - Test enabled UI/JSON, disabled 404 behavior, QR PNG, bodyless 304, Socket.IO extension, and zero database/network side effects.
    - _Requirements: 13.1.1–13.1.20, 14.2.10, 14.2.13_

  - [ ] 13.8 Pass the Phase 13 validation gate
    - Generate and validate OpenAPI with Swagger enabled, run router-parity/reference/example tests and disabled-mode tests, then run all earlier regressions.
    - Keep Phase 14 pending until every runtime operation and contract detail is represented exactly once and safely.
    - _Requirements: 1.1.14–1.1.15, 13.1.18–13.1.20, 14.1.19–14.1.20_

- [ ] 14. Phase 14 — Complete deterministic automated verification
  - [ ] 14.1 Complete the shared deterministic test harness
    - Add disposable PostgreSQL migration/reset helpers, fixture builders, controllable clocks, deterministic UUID/random/concurrency sources, limiter reset, fault points, loopback app/socket/Ollama fixtures, and deny-by-default networking.
    - Make every test independently executable and every failed generated test report its seed and minimized input.
    - _Requirements: 14.1.1–14.1.8, 14.1.13–14.1.16_

  - [ ] 14.2 Complete the mandatory unit-test coverage matrix
    - Fill any missing unit cases for configuration, DTOs, envelopes, cryptography, auth/scope/lifecycle, projections, notification/audit, public/QR/analytics/AI policies, timeout, and failure mapping.
    - Organize tests by component without duplicating assertions already covered by property/reference tests.
    - _Requirements: 14.1.9, 14.2.1–14.2.13_

  - [ ] 14.3 Complete the mandatory PostgreSQL integration matrix
    - Fill missing tests for every relation/constraint/index query shape, migration/seed path, transaction rollback, optimistic/assignment/refresh/event/location/admin race, and persistence error mapping.
    - Apply all migrations to an empty PostgreSQL 16 database before the suite and reset state between tests.
    - _Requirements: 14.1.4, 14.1.10, 14.1.13_

  - [ ] 14.4 Complete the mandatory REST E2E matrix
    - Build a route-method-role-scope/status matrix covering every required path, body/path/query field, conditional rule, filter/sort/page boundary, response key/header/content type, success, and documented error.
    - Use Supertest in one-run mode and fail any undocumented status, code, field, header, or mutation.
    - _Requirements: 14.1.11, 14.2.1–14.2.8, 14.2.10–14.2.18_

  - [ ] 14.5 Complete the mandatory Socket.IO test matrix
    - Fill missing handshake, private/shipment room, ack, limit, event-order, notification, disconnect, scope-loss, rollback-silence, reconnect, no-replay, and REST-recovery cases.
    - Close sockets, timers, and application handles after every independently runnable test.
    - _Requirements: 14.1.12, 14.1.19–14.1.20, 14.2.1, 14.2.14–14.2.15_

  - [ ] 14.6 Add cross-route credential, DTO, and scope security regressions
    - Parameterize missing/malformed/wrong-type/wrong-issuer/wrong-audience/expired/stale/inactive/wrong-role credentials and unknown/adjacent-invalid DTO values across every applicable boundary.
    - Verify owner, active/historical courier, cross-tenant, ADMIN-only, and deliberately non-disclosing outcomes with before/after snapshots.
    - _Requirements: 14.2.1–14.2.3_

  - [ ] 14.7 Add cross-channel disclosure and external-action regressions
    - Assert exact allowlists and prohibited data absence in errors, logs, audits, public tracking, QR, analytics, Socket.IO, AI context/audits, Swagger, and OpenAPI.
    - Fail all unapproved DNS/network/provider/telemetry calls before data transmission.
    - _Requirements: 14.1.14–14.1.16, 14.2.4–14.2.13_

  - [ ] 14.8 Add full transactional fault and post-commit failure regressions
    - Inject failure at every required write boundary and verify complete database pre-state, no success response, and no success socket event; separately fail post-commit broadcast and verify committed REST recovery.
    - Cover all multi-write auth/profile/shipment/event/assignment/location/QR/AI/admin operations.
    - _Requirements: 14.1.13, 14.2.14–14.2.15_

  - [ ] 14.9 Complete OpenAPI contract regression coverage
    - Run enabled/disabled docs checks, runtime parity, unique operation IDs, references, security, schemas, statuses, headers, content types, conditional responses, Socket.IO extension, and secret-free examples as part of the E2E command.
    - Fail on any undocumented runtime contract.
    - _Requirements: 14.2.10, 14.2.13, 14.2.18_

  - [ ] 14.10 Add dependency-outage and Ollama-independence regressions
    - Test PostgreSQL-down/pending-migration health behavior and every disabled/modeled-failure Ollama case while core authentication, shipments, notifications, public tracking, QR, analytics, Swagger, and sockets remain operational as applicable.
    - Assert health/error responses disclose no dependency internals.
    - _Requirements: 14.2.16–14.2.17_

  - [ ] 14.11 Enforce the property-test execution contract
    - Ensure each of Properties 1–34 has its own named fast-check test, runs at least 100 generated cases, records deterministic seed/shrink/minimized input on failure, and supports exact replay.
    - Add a suite-level assertion that no property identifier is missing or duplicated.
    - _Requirements: 14.3.1–14.3.37_

  - [ ] 14.12 Enforce coverage, one-run scripts, and clean teardown
    - Configure non-generated application coverage scope and thresholds of 80% lines/statements/functions and 75% branches; exclude tests/generated Prisma/migrations/generated OpenAPI/build output.
    - Make `test`, `test:cov`, and `test:e2e` non-watch one-run commands that fail on setup/test/teardown/open-handle/unhandled/threshold errors; keep only `test:watch` interactive.
    - _Requirements: 14.1.2, 14.1.17–14.1.21, 15.1.11–15.1.12_

  - [ ]* 14.13 Add extended concurrency stress schedules
    - Add supplemental high-cardinality interleavings for refresh, optimistic shipment mutations, event sequencing, location admission, notification reads, and last-admin deactivation beyond the mandatory deterministic races.
    - This task is optional and must remain deterministic/replayable and use no external service.
    - _Requirements: 14.1.6–14.1.8_

  - [ ] 14.14 Pass the Phase 14 validation gate
    - Run `pnpm test`, `pnpm test:cov`, and `pnpm test:e2e` once with the disposable PostgreSQL database and permitted loopback doubles; require all thresholds and clean handle shutdown.
    - Keep Phase 15 pending until every mandatory unit, property, integration, E2E, Socket.IO, security, and contract test passes.
    - Ensure all tests pass, ask the user if questions arise.
    - _Requirements: 14.1.1–14.1.21, 14.2.1–14.2.18, 14.3.35–14.3.37_

- [ ] 15. Phase 15 — Complete packaging, documentation, deployment, and final validation
  - [ ] 15.1 Finalize package scripts and reproducible runtime metadata
    - Reconcile `package.json`, lockfile, Node/pnpm pins, compiled entry point, Prisma seed/generation/migration commands, quality/test commands, and detached Docker Compose commands against the exact script contract.
    - Ensure every non-watch command terminates with truthful status and leaves no foreground child.
    - _Requirements: 15.1.1–15.1.20, 1.1.6–1.1.10_

  - [ ] 15.2 Create the production multi-stage Dockerfile and entry point
    - Build with pinned Node/pnpm, frozen install, Prisma generation, and Nest compilation; create a minimal named non-root runtime containing only required compiled/runtime/Prisma assets.
    - Add migration-before-listen startup with process replacement, correct failure exit, health tooling, signal propagation, and no embedded secrets/tests/coverage/local environment.
    - _Requirements: 15.2.1–15.2.5, 15.2.11–15.2.18, 15.2.21, 15.2.24–15.2.25_

  - [ ] 15.3 Create `.dockerignore`
    - Exclude source-control metadata, local dependencies, compiled/coverage/test output, environment files, logs, editor/OS metadata, and temporary files from the build context.
    - Preserve only inputs required by the multi-stage build.
    - _Requirements: 15.2.3, 15.2.5, 15.2.24_

  - [ ] 15.4 Create Docker Compose services, volume, network, and optional Ollama profile
    - Define default services exactly `api` and `postgres`, PostgreSQL 16, one named data volume, one project network, loopback-only database host binding, health-gated migration/startup, API readiness health check, and restart policies.
    - Add an optional `ollama` profile without API startup/health dependency and preserve the database volume on `docker:down`.
    - _Requirements: 15.2.6–15.2.20, 15.2.25, 15.1.17–15.1.18_

  - [ ] 15.5 Create a complete safe `.env.example`
    - List every application and Compose-only environment name with required/optional state, defaults, units, ranges/accepted values, safe placeholders, and production override guidance.
    - Include no usable secret, seed password, private key, real PII, database credential, or paid-provider credential.
    - _Requirements: 15.2.7–15.2.9, 15.2.20, 15.2.22–15.2.25, 1.2.1_

  - [ ] 15.6 Write Backend setup, architecture, API, and development documentation
    - Create `Backend/README.md` covering architecture, prerequisites/pins, frozen install, environment/database/Prisma/seed/start commands, scripts, tests/coverage/quality, API root/docs paths, envelopes/errors/pagination, auth/rotation/RBAC/scope, lifecycle, filters/sorts/rates, and demo data.
    - Mark only `start:dev` and `test:watch` as watch commands and publish no default demo password.
    - _Requirements: 15.3.1–15.3.5, 15.3.12–15.3.13_

  - [ ] 15.7 Complete realtime, privacy, AI, and operations documentation
    - Document Socket.IO auth/events/acks/rooms/limits/disconnect/recovery; QR/public tracking/cache/location privacy; notification channel limits; optional Ollama boundaries; zero-paid-service guarantee; health/migrations/containers/shutdown/logging/retention/backup/rollback operations.
    - Reconcile README commands and environment reference with committed package/deployment assets.
    - _Requirements: 15.3.6–15.3.11, 15.3.13–15.3.15_

  - [ ] 15.8 Add reproducible final-validation helpers
    - Add Backend-scoped validation scripts/helpers for schema catalog checks, two-run seed comparison, runtime/OpenAPI parity, image user/content inspection, Compose ordering/smoke checks, Ollama network-denial checks, and Frontend workspace diff checks.
    - Keep helpers non-interactive, secret-safe, and suitable for local/CI one-run execution.
    - _Requirements: 15.3.16–15.3.24_

  - [ ] 15.9 Run the ordered package and application validation sequence
    - Run frozen install, Prisma generation, lint, format check, build, unit/property/integration tests, coverage, and E2E/OpenAPI tests in the mandated order; require status 0 from every command.
    - Record a failure and rerun the corrected check plus every dependent later check before continuing.
    - _Requirements: 15.3.15–15.3.16, 15.3.23–15.3.24_

  - [ ] 15.10 Validate migrations and seed against an empty PostgreSQL 16 database
    - Deploy all migrations, verify every required schema object, run the valid seed twice, and compare identifiers, counts, hashes, relationships, fields, and timestamps exactly.
    - Require no drift, duplicate, undeclared row, or second-run mutation.
    - _Requirements: 15.3.17, 2.3.4–2.3.21_

  - [ ] 15.11 Validate the final runtime OpenAPI contract
    - Generate OpenAPI with documentation enabled, validate locally, resolve references, compare runtime path/method sets, and rerun all Requirement 13.1 assertions.
    - Perform no external network request.
    - _Requirements: 15.3.18, 13.1.1–13.1.20_

  - [ ] 15.12 Validate the production image
    - Build `orbit-backend:validation`, inspect the configured non-root user and final file set, and verify no local environment, test, coverage, source-control, or other prohibited artifact is present.
    - Require build and inspection checks to succeed before Compose validation.
    - _Requirements: 15.3.19, 15.2.1–15.2.5, 15.2.24_

  - [ ] 15.13 Validate default Docker Compose operation without Ollama
    - Start detached `api` and `postgres`, observe PostgreSQL health and migrations before API listen, verify liveness/readiness, one authenticated REST operation, and one authorized Socket.IO connection, then stop services while preserving the volume.
    - Require all Compose commands and smoke assertions to succeed without a paid/external service.
    - _Requirements: 15.3.20, 15.2.6–15.2.20, 15.2.25_

  - [ ] 15.14 Validate Ollama independence and Backend-only workspace scope
    - With Ollama disabled and no Ollama service, verify zero Ollama request plus successful auth, shipment, notification, public tracking, QR, analytics, Swagger, health, readiness, and Socket.IO checks.
    - Verify no created or modified file exists under `Frontend` for this feature.
    - _Requirements: 15.3.21–15.3.22, 15.3.14, 12.1.1–12.1.6_

  - [ ] 15.15 Pass the final Phase 15 gate
    - Confirm every Phase 1–15 validation record is successful in order, all required deliverables exist under Backend, all optional omissions are explicitly marked, and no failed dependent validation remains stale.
    - Mark the feature complete only after commands, database, OpenAPI, image, Compose, Ollama-independence, and workspace-scope checks all pass.
    - _Requirements: 15.3.13–15.3.24, 1.1.14–1.1.15_

## Notes

- Every unstarred sub-task is required. Tasks marked with `*` are genuinely optional test enhancements and may be skipped; they never replace a required acceptance, property, security, integration, E2E, or validation task.
- All 34 correctness properties are required because the canonical requirements explicitly mandate them. Each has a separate task and must run at least 100 generated cases with deterministic failure replay.
- Each validation gate is required. The dependency graph places the next phase only after the preceding phase gate, preserving the exact 15-phase development order.
- Tests are colocated with the implementation phase they validate, then completed as a cross-system suite in Phase 14.
- All source, schema, migration, seed, test, generated-contract, configuration, documentation, and deployment work is Backend-only. There are no Frontend tasks.

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1.1"] },
    { "id": 1, "tasks": ["1.2"] },
    { "id": 2, "tasks": ["1.3", "1.4"] },
    { "id": 3, "tasks": ["1.5", "1.6", "1.7"] },
    { "id": 4, "tasks": ["1.8", "1.9"] },
    { "id": 5, "tasks": ["1.10", "1.11", "1.12", "1.13", "1.14", "1.15"] },
    { "id": 6, "tasks": ["1.16"] },
    { "id": 7, "tasks": ["2.1"] },
    { "id": 8, "tasks": ["2.2"] },
    { "id": 9, "tasks": ["2.3"] },
    { "id": 10, "tasks": ["2.4"] },
    { "id": 11, "tasks": ["2.5"] },
    { "id": 12, "tasks": ["2.6"] },
    { "id": 13, "tasks": ["2.7"] },
    { "id": 14, "tasks": ["2.8", "2.9"] },
    { "id": 15, "tasks": ["2.10"] },
    { "id": 16, "tasks": ["2.11", "2.12", "2.13"] },
    { "id": 17, "tasks": ["2.14"] },
    { "id": 18, "tasks": ["3.1", "3.2", "3.3"] },
    { "id": 19, "tasks": ["3.4", "3.5"] },
    { "id": 20, "tasks": ["3.6", "3.7"] },
    { "id": 21, "tasks": ["3.8"] },
    { "id": 22, "tasks": ["3.9", "3.10", "3.11", "3.12", "3.13", "3.14", "3.15", "3.16"] },
    { "id": 23, "tasks": ["3.17"] },
    { "id": 24, "tasks": ["4.1", "4.2", "4.3"] },
    { "id": 25, "tasks": ["4.4"] },
    { "id": 26, "tasks": ["4.5", "4.6", "4.7", "4.8"] },
    { "id": 27, "tasks": ["4.9"] },
    { "id": 28, "tasks": ["5.1", "5.2"] },
    { "id": 29, "tasks": ["5.3"] },
    { "id": 30, "tasks": ["5.4", "5.5", "5.6", "5.7"] },
    { "id": 31, "tasks": ["5.8"] },
    { "id": 32, "tasks": ["5.9", "5.10", "5.11", "5.12", "5.13", "5.14", "5.15", "5.16"] },
    { "id": 33, "tasks": ["5.17"] },
    { "id": 34, "tasks": ["6.1", "6.2", "6.4"] },
    { "id": 35, "tasks": ["6.3", "6.5"] },
    { "id": 36, "tasks": ["6.6", "6.7", "6.8", "6.9", "6.10", "6.11", "6.12"] },
    { "id": 37, "tasks": ["6.13"] },
    { "id": 38, "tasks": ["7.1", "7.4"] },
    { "id": 39, "tasks": ["7.2", "7.3", "7.5"] },
    { "id": 40, "tasks": ["7.6", "7.7", "7.8", "7.9"] },
    { "id": 41, "tasks": ["7.10"] },
    { "id": 42, "tasks": ["8.1", "8.5"] },
    { "id": 43, "tasks": ["8.2", "8.3"] },
    { "id": 44, "tasks": ["8.4"] },
    { "id": 45, "tasks": ["8.6", "8.7", "8.8"] },
    { "id": 46, "tasks": ["8.9"] },
    { "id": 47, "tasks": ["9.1", "9.2", "9.4"] },
    { "id": 48, "tasks": ["9.3", "9.5", "9.6", "9.7"] },
    { "id": 49, "tasks": ["9.8", "9.9", "9.10", "9.11"] },
    { "id": 50, "tasks": ["9.12"] },
    { "id": 51, "tasks": ["10.1"] },
    { "id": 52, "tasks": ["10.2"] },
    { "id": 53, "tasks": ["10.3", "10.4", "10.5", "10.6"] },
    { "id": 54, "tasks": ["10.7"] },
    { "id": 55, "tasks": ["11.1", "11.2", "11.4"] },
    { "id": 56, "tasks": ["11.3"] },
    { "id": 57, "tasks": ["11.5"] },
    { "id": 58, "tasks": ["11.6", "11.7", "11.8", "11.9", "11.10", "11.11", "11.12", "11.13", "11.14", "11.15"] },
    { "id": 59, "tasks": ["11.16"] },
    { "id": 60, "tasks": ["12.1", "12.3"] },
    { "id": 61, "tasks": ["12.2"] },
    { "id": 62, "tasks": ["12.4"] },
    { "id": 63, "tasks": ["12.5", "12.6", "12.7", "12.8", "12.9", "12.10", "12.11"] },
    { "id": 64, "tasks": ["12.12"] },
    { "id": 65, "tasks": ["13.1"] },
    { "id": 66, "tasks": ["13.2", "13.3", "13.4", "13.5"] },
    { "id": 67, "tasks": ["13.6"] },
    { "id": 68, "tasks": ["13.7"] },
    { "id": 69, "tasks": ["13.8"] },
    { "id": 70, "tasks": ["14.1"] },
    { "id": 71, "tasks": ["14.2", "14.3", "14.4", "14.5"] },
    { "id": 72, "tasks": ["14.6", "14.7", "14.8", "14.9", "14.10"] },
    { "id": 73, "tasks": ["14.11", "14.12", "14.13"] },
    { "id": 74, "tasks": ["14.14"] },
    { "id": 75, "tasks": ["15.1"] },
    { "id": 76, "tasks": ["15.2", "15.3", "15.4", "15.5"] },
    { "id": 77, "tasks": ["15.6"] },
    { "id": 78, "tasks": ["15.7"] },
    { "id": 79, "tasks": ["15.8"] },
    { "id": 80, "tasks": ["15.9"] },
    { "id": 81, "tasks": ["15.10", "15.11", "15.12"] },
    { "id": 82, "tasks": ["15.13"] },
    { "id": 83, "tasks": ["15.14"] },
    { "id": 84, "tasks": ["15.15"] }
  ]
}
```
