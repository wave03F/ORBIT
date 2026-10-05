# ORBIT Backend Technical Design

## Overview

This document defines the high-level and low-level implementation architecture for the production-style ORBIT backend in `requirements.md`. The system is a strict TypeScript NestJS modular monolith backed by PostgreSQL 16 through Prisma. It exposes versioned REST under `/api/v1`, authenticated Socket.IO tracking under `/tracking`, Swagger UI at `/api/docs`, and OpenAPI JSON at `/api/v1/openapi.json`.

The canonical lifecycle is `CREATED → CONFIRMED → ASSIGNED → PICKED_UP → IN_TRANSIT → OUT_FOR_DELIVERY → DELIVERED`, with controlled `CANCELLED`, `DELIVERY_FAILED`, and `RETURNED` paths.

### 1.1 Goals

- Keep one deployable application with explicit cohesive module boundaries.
- Use PostgreSQL as the durable consistency boundary and REST as the recovery source.
- Emit Socket.IO events only after commit; rollback must be silent.
- Require no Redis, paid API, external notification provider, external QR service, or telemetry service.
- Keep Ollama optional and isolated from startup, health, shutdown, and every non-AI operation.
- Make time, randomness, concurrency, projection, and policy behavior deterministic in tests.
- Place every deliverable under `Backend` and modify no `Frontend` file.

### 1.2 Non-goals

Frontend work, microservices, distributed transactions, unauthenticated sockets, email/SMS/push, physical-delete APIs, AI-controlled business decisions, and multi-region active-active operation are outside scope.

## 2. Design Decisions and Tradeoffs

| Decision | Rationale | Consequence |
|---|---|---|
| NestJS modular monolith | One transaction boundary and simple deployment | Dependency rules need explicit enforcement |
| PostgreSQL is authoritative | Constraints, optimistic concurrency, sequencing, and atomic side effects belong in one durable store | Database is required for readiness/business work |
| Prisma plus reviewed SQL migrations | Typed access plus PostgreSQL checks, partial indexes, triggers, and locks | Schema review covers Prisma and SQL |
| REST recovery; no durable event outbox | Matches required no-replay, post-commit semantics | A crash after commit can lose a transient broadcast; clients reconcile through REST |
| In-process rooms/rate windows | One API process and no Redis requirement | Horizontal scale needs a future shared adapter/limiter |
| Pure policy and projection functions | Enables PBT and prevents framework leakage | More explicit ports and mappers |
| Explicit `select` and response allowlists | Prevents accidental PII/credential disclosure | New fields require deliberate contract changes |
| Injected clock/UUID/random sources | Deterministic security and concurrency tests | More constructor dependencies |
| No generic repository wrapper | Prisma already provides typed query/unit-of-work APIs | Shared queries use focused helpers |
| One bounded no-redirect Ollama adapter | Keeps optional AI local and failure-isolated | No retry, tools, retrieval, or fallback provider |

The default deployment has one `api` process. PostgreSQL still protects durable writes if more processes are introduced, but Socket.IO fan-out, process-local rate history, and connection revocation would require an explicit shared adapter. Redis is not required by this design.

## Architecture

### 3.1 Runtime Context

```mermaid
flowchart LR
    C[Authenticated REST client]
    P[Public tracking client]
    S[Socket.IO client]
    A[Administrator]
    API[ORBIT NestJS modular monolith]
    DB[(PostgreSQL 16)]
    O[Optional local Ollama]
    C -->|HTTPS /api/v1| API
    P -->|HTTPS public tracking| API
    S -->|Socket.IO /tracking| API
    A -->|HTTPS admin APIs| API
    API -->|Prisma transactions| DB
    API -. authorized AI request only .-> O
```

All non-AI behavior is local or PostgreSQL-backed and requires zero paid API.

### 3.2 Internal Layers

```mermaid
flowchart TB
    T[Transport: REST controllers + Socket.IO gateway]
    X[Boundary: request context, validation, auth, rate limits, filters, headers, logging]
    U[Application: use cases + transaction orchestration]
    D[Domain: pure policies, state machines, selectors, projections]
    I[Infrastructure: Prisma, SQL, JWT, bcrypt, QR, Ollama HTTP, Pino]
    R[Post-commit dispatcher]
    T --> X --> U --> D
    U --> I --> DB[(PostgreSQL)]
    U -->|committed plan| R --> G[Realtime gateway]
```

Transport depends on application, application on domain contracts, and infrastructure implements application ports. Domain code imports neither NestJS nor Prisma.

### 3.3 Module Dependency Map

```mermaid
flowchart LR
    Core[Configuration/Common/Persistence]
    Auth[Authentication]
    Profiles[Users/Customers/Couriers]
    Ship[Shipments/Lifecycle]
    Side[Events/Notifications/Audit]
    Ops[Assignments/Locations]
    RT[Realtime]
    Admin[Administration/Analytics]
    Edge[QR/Public Tracking/AI]
    Docs[Health/Documentation]
    Core --> Auth --> Profiles --> Ship
    Core --> Side
    Ship --> Side
    Profiles --> Ops
    Ship --> Ops
    Auth --> RT
    Ship --> RT
    Core --> Admin
    Profiles --> Admin
    Ship --> Admin
    Ship --> Edge
    Side --> Edge
    Core --> Docs
```

Cycles are avoided through exported ports. Lifecycle orchestration belongs to `ShipmentsModule`; it invokes event, notification, assignment, and audit writers using one transaction instead of those modules calling back into shipment services.

## Components and Interfaces

### 4. Source Organization and Module Boundaries

```text
Backend/
  src/
    main.ts
    app.module.ts
    common/{contracts,decorators,filters,guards,interceptors,middleware,pipes,policies,ports}/
    config/ persistence/ health/ auth/ users/ customers/ couriers/
    shipments/ events/ notifications/ audit/ assignments/ locations/
    realtime/ admin/ analytics/ qr/ public-tracking/ ai/ documentation/
  prisma/{schema.prisma,migrations/,seed.ts}
  test/{e2e,integration,fixtures,doubles}/
  Dockerfile  docker-compose.yml  .dockerignore  .env.example  README.md
```

A feature module uses `dto/` for transport validation, `controllers/` for HTTP binding, `services/` for application use cases, `policies/` for pure decisions, `queries/` for focused Prisma builders, `mappers/` for exact views, and `contracts/` for ports/results.

| Module | Owns | Must not own |
|---|---|---|
| Configuration | Exact environment schema/defaults/normalization | Network probes |
| Persistence | Prisma lifecycle, transaction runner, SQL locks/errors, migration manifest | Domain policy |
| Health | Liveness/readiness/migration comparison | Ollama status |
| Authentication | Register/login/JWT/refresh/logout/password | Shipment scope |
| Users/Customers/Couriers | Self/admin profiles and views | Shipment/assignment mutation |
| Shipments | CRUD, scope, lifecycle orchestration | Socket transport |
| Events | Immutable append/list and contiguous sequence helper | Status policy |
| Notifications | Recipient selection, persistence, read state | External channels |
| Audit | Server-derived sanitized immutable records | Raw request/response storage |
| Assignments | Assign/reassign/history/terminal close | Availability mutation |
| Locations | Exact update/read/retention | Public approximation |
| Realtime | Authenticated namespace, rooms, acks, delivery | Business mutation |
| Admin/Analytics | User operations, audit views, aggregates | Customer PII analytics |
| QR | Local PNG and canonical local resolution | Fetch/redirect |
| Public Tracking | Uniform lookup, redaction, cache, delayed location | Exact location/auth state |
| AI | Scoped context and optional Ollama adapter | Tools/business mutation |
| Documentation | OpenAPI and Swagger | Database access |

### 5. Core Contracts

These TypeScript signatures define boundaries, not implementation:

```ts
export interface Clock { now(): Date; monotonicMilliseconds(): number }
export interface UuidSource { v4(): string }
export interface SecureRandomSource {
  alphaNumeric(length: number): string;
  bytes(length: number): Uint8Array;
}

export interface AuthPrincipal {
  userId: string;
  role: 'CUSTOMER' | 'COURIER' | 'ADMIN';
  tokenVersion: number;
  accessJti: string;
  expiresAtEpochSeconds: number;
}

export interface RequestContext {
  requestId: string;
  receivedAt: Date;
  method: string;
  path: string;
  sourceIp: string;
  userAgent: string | null;
  principal: AuthPrincipal | null;
}

export interface CommitPlan<T> {
  value: T;
  realtime: readonly RealtimeEmission[];
  scopeRevocations?: readonly ShipmentRoomRevocation[];
}
export interface Committed<T> extends CommitPlan<T> {
  scopeRevocations: readonly ShipmentRoomRevocation[];
}
export interface TransactionRunner {
  run<T>(work: (tx: PrismaTransaction) => Promise<CommitPlan<T>>,
         options?: { isolation?: 'ReadCommitted' | 'Serializable' }): Promise<Committed<T>>;
}
export interface PostCommitDispatcher { dispatch(commit: Committed<unknown>): Promise<void> }
```

`TransactionRunner.run` resolves only after PostgreSQL commit. A rollback returns no plan, structurally preventing pre-commit emission.

## 6. Bootstrap and Request Pipeline

Bootstrap order is deterministic:

1. Parse every application configuration value before creating listeners.
2. Create Nest with buffered bootstrap logging.
3. Establish request ID and trusted external protocol.
4. Enforce strict JSON media types/UTF-8, the 1,048,576-byte body limit, and CORS admission.
5. Install security headers and Pino redaction.
6. Apply global prefix `/api/v1`, excluding `/api/docs` only.
7. Install global DTO validation (`whitelist`, `forbidNonWhitelisted`, explicit transform, no implicit conversion).
8. Register access-token, role, endpoint-rate, and scope guards.
9. Register one success-envelope interceptor and one global exception filter.
10. Conditionally register Swagger without DB access.
11. Register `/tracking`, then bind only after configuration succeeds.

```mermaid
sequenceDiagram
    participant Client
    participant Boundary
    participant Guards
    participant Controller
    participant Service
    participant DB
    participant RT as Post-commit dispatcher
    Client->>Boundary: request
    Boundary->>Boundary: protocol, ID, CORS, size, content type, DTO
    Boundary->>Guards: typed input/context
    Guards->>Guards: rate, token, role, scope
    Guards->>Controller: allowed
    Controller->>Service: typed command/query
    Service->>DB: query/transaction
    DB-->>Service: result/committed plan
    Service-->>RT: committed emissions only
    RT->>RT: scope eviction then best-effort broadcast
    Controller-->>Client: one envelope
```

**DTOs** own exact field allowlists, nested validation, conditional fields, boundaries, and OpenAPI metadata. Passwords are not trimmed; Safe_Text is trimmed and rejects prohibited controls. Patch DTOs enforce a non-empty allowed subset. Primitive query conversion accepts only base-10 integer strings and exact `true`/`false`.

**Controllers** bind transport data, choose documented success status, obtain context/principal, and call one use case. They never use Prisma or calculate business policy.

**Services** perform scope-safe lookup, mandated validation order, transactions, explicit projection, and post-commit dispatch. **Policies/mappers** are pure and receive complete facts.

A valid printable-ASCII `X-Request-Id` of 1–100 characters is preserved; otherwise a canonical lowercase UUID is generated before logging. CORS compares an Origin exactly to the normalized set and denies before controllers. Every API response sets `nosniff`, `DENY`, and `no-referrer`; production HTTPS adds HSTS, while credential-bearing externally observed HTTP is rejected before credential parsing.

## 7. REST API Surface

All JSON paths use `/api/v1`. `/api/docs` is deliberately outside it.

### 7.1 Public and Authentication

| Method/path | Access and use case |
|---|---|
| `POST /api/v1/auth/register` | Public customer registration and token pair |
| `POST /api/v1/auth/login` | Public credential verification and token pair |
| `POST /api/v1/auth/refresh` | Rotate a refresh token |
| `POST /api/v1/auth/logout` | Idempotently revoke a matching active refresh token |
| `GET /api/v1/health` | Public liveness, no DB query |
| `GET /api/v1/health/ready` | Public DB/migration readiness |
| `GET /api/v1/public/tracking/:trackingNumber` | Public rate-limited redacted tracking |
| `GET /api/docs` | Swagger UI when enabled |
| `GET /api/v1/openapi.json` | OpenAPI JSON when enabled |

### 7.2 Identity, Profiles, and Administration

| Method/path | Access |
|---|---|
| `GET /api/v1/auth/me`; `POST /api/v1/auth/logout-all` | Any active user |
| `GET/PATCH /api/v1/users/me`; `PATCH /api/v1/users/me/password` | Any active user |
| `GET/PATCH /api/v1/customers/me` | CUSTOMER |
| `POST/GET /api/v1/customers`; `GET/PATCH /api/v1/customers/:customerId` | ADMIN |
| `GET /api/v1/couriers/me`; `PATCH /api/v1/couriers/me/availability` | COURIER |
| `GET /api/v1/couriers/me/assignments` | COURIER |
| `POST/GET /api/v1/couriers`; `GET/PATCH /api/v1/couriers/:courierId` | ADMIN |
| `GET /api/v1/admin/users`; `GET /api/v1/admin/users/:userId` | ADMIN |
| `PATCH /api/v1/admin/users/:userId/status` | ADMIN |
| `GET /api/v1/admin/audit-logs` | ADMIN |
| `GET /api/v1/admin/analytics/{overview,shipments,couriers}` | ADMIN |

### 7.3 Shipment and Supporting Routes

| Method/path | Access/use case |
|---|---|
| `POST/GET /api/v1/shipments` | CUSTOMER create; role-scoped list |
| `GET/PATCH /api/v1/shipments/:shipmentId` | Scoped detail/versioned patch |
| `PATCH /api/v1/shipments/:shipmentId/status` | Lifecycle matrix |
| `GET /api/v1/shipments/:shipmentId/tracking` | Scoped unpaginated timeline |
| `POST/GET /api/v1/shipments/:shipmentId/events` | Active courier/ADMIN append; scoped list |
| `POST /api/v1/shipments/:shipmentId/assign` | ADMIN assignment |
| `POST /api/v1/shipments/:shipmentId/reassign` | ADMIN reassignment |
| `GET /api/v1/shipments/:shipmentId/assignments` | ADMIN history |
| `POST/GET /api/v1/shipments/:shipmentId/location` | Active courier write; scoped exact read |
| `GET /api/v1/shipments/:shipmentId/qr` | Owner/active courier/ADMIN PNG |
| `GET /api/v1/notifications` | Own collection |
| `GET /api/v1/notifications/unread-count` | Own count |
| `PATCH /api/v1/notifications/:notificationId/read` | Own idempotent read |
| `PATCH /api/v1/notifications/read-all` | Own bulk read |
| `POST /api/v1/qr/resolve` | Active courier/ADMIN local resolution |
| `POST /api/v1/ai/shipments/:shipmentId/summary` | Scoped, only when enabled |

No physical-delete endpoint, second versioned JSON root, or business mutation over Socket.IO is exposed.

## Error Handling

### 8. Envelopes, Errors, Pagination, and Filtering

```ts
export interface ResponseMeta { requestId: string; timestamp: string }
export interface SuccessEnvelope<T> {
  success: true;
  data: T;
  meta: ResponseMeta & { pagination?: PaginationMeta };
}
export interface ErrorEnvelope {
  success: false;
  error: { code: StableErrorCode; message: string; details?: readonly FieldError[] };
  meta: ResponseMeta & { path: string; method: string };
}
```

Image responses and HTTP 304 bypass JSON wrapping. The exception filter is the sole failure-envelope producer. Known constraint names map Prisma errors to stable codes; raw SQL/Prisma/stack/PII never reaches clients.

| HTTP | Stable codes |
|---:|---|
| 400 | `VALIDATION_ERROR` |
| 401 | `AUTHENTICATION_REQUIRED`, `INVALID_CREDENTIALS`, `INVALID_TOKEN`, `INVALID_REFRESH_TOKEN` |
| 403 | `FORBIDDEN` |
| 404 | `RESOURCE_NOT_FOUND`, `FEATURE_DISABLED` |
| 409 | `DUPLICATE_RESOURCE`, `INVALID_TRANSITION`, `VERSION_CONFLICT`, `ASSIGNMENT_CONFLICT`, `STALE_LOCATION` |
| 413/429 | body too large / `RATE_LIMITED` |
| 500 | `INTERNAL_ERROR` |
| 503 | `DATABASE_UNAVAILABLE`, `AI_UNAVAILABLE`, mandated collision exhaustion `INTERNAL_ERROR` |

Pagination defaults to page 1/limit 20, max 100. A query builder intersects role scope and every supplied endpoint filter, counts the full filtered set, then orders by the allowed primary field plus ID in the same direction before offset/limit. `totalPages = total === 0 ? 0 : ceil(total/limit)`; out-of-range pages return an empty array with exact totals. Unsupported filters/sorts and reversed ranges fail before querying.
## 9. Configuration, Logging, Health, and Shutdown

### 9.1 Typed Configuration

`ConfigurationModule` validates the exact environment names in Requirement 1.2 into one immutable `AppConfig`. URL parsing uses the platform URL parser plus explicit scheme, credentials, query, fragment, path/origin, and trailing-slash rules. Boolean parsing accepts only literal `true`/`false`; integer parsing accepts only base-10 values in range.

```ts
export interface AppConfig {
  nodeEnv: 'development' | 'test' | 'production';
  port: number;
  databaseUrl: string;
  jwt: {
    accessSecret: SecretString;
    refreshSecret: SecretString;
    accessTtlSeconds: number;
    refreshTtlSeconds: number;
  };
  bcryptRounds: 12;
  corsOrigins: ReadonlySet<string>;
  logLevel: 'fatal'|'error'|'warn'|'info'|'debug'|'trace'|'silent';
  publicTracking: {
    baseUrl: string;
    approximateLocationEnabled: boolean;
    delayMinutes: number;
    decimalPlaces: number;
  };
  ollama: { enabled: boolean; baseUrl?: string; model?: string; timeoutMs: number };
  swaggerEnabled: boolean;
}
```

Enabled approximate location applies the stricter 15–1440 minute and 0–2 place privacy bounds. The normalized public base URL is limited so appending `/` and a 16-character tracking number cannot exceed 2048 characters. Seed-only admin values are validated by the seed process before opening a transaction. Configuration errors identify a field/category but never echo secrets or sensitive URLs.

### 9.2 Structured Logging and Redaction

Pino emits one completion record per HTTP request with request ID, method, route template or `unmatched`, status, non-negative duration, and authenticated user ID when known. Two defenses apply: configured path redaction for standard secrets/headers and a recursive case-insensitive sanitizer for arbitrary metadata. Services never log bodies, tokens, credentials, complete addresses, contact values, coordinates, Prisma objects, or AI prompts/answers. API errors never serialize stacks, SQL, Prisma details, credentials, tokens, or complete PII.

### 9.3 Liveness and Readiness

- `/api/v1/health` reads process uptime and package version only and never queries PostgreSQL or Ollama.
- `/api/v1/health/ready` races `SELECT 1` plus migration comparison against a 2000 ms deadline.
- A build-time manifest contains committed migration IDs and SHA-256 checksums. Readiness compares it with successful `_prisma_migrations` rows; pending/mismatched/failed entries yield `migration_pending`.
- Responses omit hostnames, non-public ports, connection strings, SQL, migration text, credentials, and server details.

### 9.4 Graceful Shutdown

On the first `SIGTERM`/`SIGINT`, a lifecycle coordinator marks the process draining, closes the HTTP listener and new socket handshakes, rejects newly entered work, waits up to 30 seconds for tracked HTTP work, disconnects sockets, cancels remaining work at the deadline, disconnects Prisma, and exits by 35 seconds. Timers are registered in a shutdown registry and do not leave test handles open.

## 10. Authentication, Tokens, RBAC, and Scope

### 10.1 Passwords and Identity

Passwords preserve whitespace, satisfy the exact strong-password rules, and are bcrypt-hashed at cost 12. Public registration always creates CUSTOMER role plus Customer profile. Admin-created customers/couriers receive no token. Unknown email, wrong password, and inactive-user login return the same response; a fixed cost-12 dummy hash limits account-enumeration timing differences.

```mermaid
sequenceDiagram
    participant Client
    participant Auth
    participant Limit as Login limiter
    participant DB
    participant B as bcrypt
    Client->>Auth: normalized email + password
    Auth->>Limit: inspect pair at receipt time
    alt five recent failures already exist
      Limit-->>Client: 429 + Retry-After
    else admitted
      Auth->>DB: find user
      Auth->>B: compare real or dummy hash
      alt invalid or inactive
        Auth->>Limit: count one failure
        Auth-->>Client: identical 401
      else valid
        Auth->>DB: transaction: lastLoginAt + refresh record + audit
        DB-->>Auth: commit
        Auth->>Limit: clear pair
        Auth-->>Client: AuthResponse
      end
    end
```

### 10.2 JWT Contract

Separate services use separate secrets and explicitly selected algorithms. Both enforce issuer `orbit-backend`, audience `orbit-api`, complete required claims, and the exact time rule `validationTime >= iat - 30` and `validationTime < exp + 30`. Access validation additionally loads the active user and compares current role and token version.

```ts
export interface AccessClaims {
  sub: string; role: Role; type: 'access'; jti: string; tokenVersion: number;
  iat: number; exp: number; iss: 'orbit-backend'; aud: 'orbit-api';
}
export interface RefreshClaims {
  sub: string; type: 'refresh'; jti: string; familyId: string;
  iat: number; exp: number; iss: 'orbit-backend'; aud: 'orbit-api';
}
```

Only SHA-256 of the complete refresh JWT is stored. Plaintext refresh tokens exist transiently and are returned only after their creating transaction commits.

### 10.3 Rotation, Reuse, and Session Revocation

```mermaid
sequenceDiagram
    participant Client
    participant Auth
    participant DB
    Client->>Auth: POST /auth/refresh
    Auth->>Auth: verify claims/time; hash token
    Auth->>DB: begin; lock matching row
    alt active and claim-consistent
      Auth->>DB: revoke old; insert/link replacement
      DB-->>Auth: commit
      Auth-->>Client: new token pair
    else revoked record
      Auth->>DB: mark reuse; revoke family; high-severity audit
      DB-->>Auth: commit
      Auth-->>Client: 401 INVALID_REFRESH_TOKEN
    else unmatched/invalid/inactive
      Auth->>DB: no mutation
      Auth-->>Client: 401 INVALID_REFRESH_TOKEN
    end
```

A row lock and final `revokedAt IS NULL` conditional update give one rotation winner. A loser observes revocation and performs idempotent family reuse handling. Logout is deliberately idempotent for invalid/unknown/revoked tokens. Logout-all and password changes lock the user, increment `tokenVersion` exactly once, revoke active refresh rows, and audit atomically. Overlapping password changes re-read/re-compare the current hash inside the lock.

Retention removes revoked rows no earlier than 30 days after revocation and unrevoked expired rows no earlier than 30 days after expiry. Because replacement foreign keys are restrictive, eligible chains are deleted leaf-first; ineligible referenced rows remain until safe.

### 10.4 Role and Resource Scope

| Operation | CUSTOMER | COURIER | ADMIN |
|---|---|---|---|
| Profile | Own user/customer | Own user/courier; availability only | User/customer/courier administration |
| Shipment create | Own identity | No | No impersonating create route |
| Shipment list | Owned | Active or historical assignment | All |
| Shipment detail | Owned full | Active full; ended locality-redacted | Full |
| Shipment patch | Owned in CREATED | No | CREATED/CONFIRMED/ASSIGNED |
| Lifecycle | Owner matrix entries | Active-assignment matrix entries | All matrix entries |
| Events/timeline | Owned PUBLIC | Active/history PUBLIC+INTERNAL | All |
| Manual event | No | Active assignment, nonterminal | Nonterminal |
| Assignment | No | Own list only | Mutate/history |
| Exact location | Owner read | Active write/read | Read |
| QR generation | Owner | Active assignment | All |
| QR resolution | No | Active assignment | All |
| AI summary | Owned/public events | Active/history/all visible events | All visible events |
| Admin/analytics/audit | No | No | Yes |

A resource outside CUSTOMER/COURIER scope returns deliberately non-disclosing 404. A known endpoint role mismatch safe to disclose returns 403. Scope predicates are included in database lookups where possible.

## Data Models

### 11. Persistence Design

### 11.1 Entity Relationships

```mermaid
erDiagram
    USER ||--o| CUSTOMER : has
    USER ||--o| COURIER : has
    USER ||--o{ REFRESH_TOKEN : owns
    USER ||--o{ NOTIFICATION : receives
    USER o|--o{ AUDIT : acts
    USER o|--o{ DELIVERY_EVENT : acts
    CUSTOMER ||--o{ SHIPMENT : owns
    SHIPMENT ||--|{ ADDRESS : contains
    SHIPMENT ||--o{ DELIVERY_EVENT : records
    SHIPMENT ||--o{ ASSIGNMENT : has
    SHIPMENT ||--o{ COURIER_LOCATION : has
    SHIPMENT ||--o{ NOTIFICATION : concerns
    COURIER ||--o{ ASSIGNMENT : receives
    COURIER ||--o{ COURIER_LOCATION : reports
    ASSIGNMENT ||--o{ COURIER_LOCATION : scopes
    DELIVERY_EVENT o|--o{ NOTIFICATION : causes
    REFRESH_TOKEN o|--o| REFRESH_TOKEN : replaces
```

### 11.2 Storage Conventions

- IDs use PostgreSQL `uuid` with `gen_random_uuid()` after enabling `pgcrypto`; checks assert v4 version/variant.
- Instants use `timestamptz(3)` and serialize as RFC 3339 UTC ending in `Z`.
- Money is integer cents; package dimensions/weight are integers; bounded location values are decimal.
- Prisma enums represent Role, ShipmentStatus, ServiceLevel, AddressKind, VehicleType, DeliveryEventType, EventVisibility, NotificationType, and AssignmentEndReason.
- `DeliveryEvent.reasonCode` is a bounded string because one field accepts three target-specific domains; a SQL check enforces the exact domain for `toStatus`.
- Every application view uses explicit Prisma `select`; raw ORM entities never cross into controllers.

### 11.3 Complete Model Catalog

#### `User`

| Field | Shape/rule |
|---|---|
| `id` | UUID PK, DB v4 default |
| `email` | `varchar(254)` unique; equals `lower(trim(email))` |
| `passwordHash` | `varchar(100)`, cost-12 bcrypt, never projected |
| `firstName`, `lastName` | `varchar(100)`, trimmed Person_Name 1–100 |
| `phone` | `varchar(16)` unique, exact E.164 |
| `role` | Role enum |
| `isActive` | boolean default true |
| `tokenVersion` | integer default 0, non-negative |
| `lastLoginAt` | nullable `timestamptz(3)` |
| `createdAt`, `updatedAt` | `timestamptz(3)` |

Relations: optional one-to-one Customer/Courier, many refresh tokens/notifications, actor relations, and assignment actor relations.

#### `Customer`

`id` UUID PK; `userId` UUID unique restrictive FK to User with CUSTOMER-role trigger; nullable Safe_Text `companyName varchar(150)`; timestamps. Owns shipments.

#### `Courier`

`id` UUID PK; `userId` UUID unique restrictive FK to User with COURIER-role trigger; unique `employeeCode varchar(12)` matching `^ORB-C-[A-Z0-9]{6}$`; VehicleType; nullable uppercase Safe_Text `vehiclePlate varchar(20)` of 2–20; `isAvailable` default true; timestamps. Has assignments, locations, and current shipments.

#### `Address`

`id`; restrictive `shipmentId`; AddressKind; `contactName varchar(100)`; `contactPhone varchar(16)`; `line1 varchar(200)`; nullable `line2 varchar(200)`; `city/stateOrProvince varchar(100)`; `postalCode varchar(20)`; `countryCode char(2)`; nullable `instructions varchar(500)`; timestamps. `(shipmentId, kind)` is unique. A deferred constraint guarantees exactly one PICKUP and one DELIVERY address for each committed new shipment.

#### `Shipment`

| Field group | Shape/rule |
|---|---|
| Identity | UUID `id`; unique `trackingNumber varchar(16)` matching `^ORB-[A-Z0-9]{12}$` |
| Ownership | restrictive `customerId`; nullable restrictive `currentCourierId` equal to sole active assignment |
| State | ShipmentStatus, ServiceLevel, `version integer >= 1` default 1 |
| Package | description 1–500; weight 1–100000; each dimension 1–3000; value cents 0–100000000; ISO currency; nullable instructions 500 |
| Estimates | nullable `estimatedDeliveryAt` |
| Lifecycle | nullable confirmed/assigned/pickedUp/inTransit/outForDelivery/delivered/cancelled/deliveryFailed/returned timestamps |
| Audit time | `createdAt`, `updatedAt`; all lifecycle timestamps lie within them |

Relations: exactly one customer, two address kinds, events, assignment history, locations, notifications, and nullable current courier.

#### `RefreshToken`

`id`; restrictive `userId`; `familyId`; unique `jti`; unique lowercase SHA-256 `tokenHash char(64)`; `expiresAt`; nullable `revokedAt`; nullable restrictive self-FK `replacedByTokenId` different from self; nullable `reuseDetectedAt`; `createdByIp varchar(45)`; nullable `userAgent varchar(512)`; `createdAt`. Temporal checks enforce expiry/revocation/reuse ordering.

#### `DeliveryEvent`

`id`; restrictive `shipmentId`; positive `sequence` unique with shipment; DeliveryEventType; nullable `fromStatus`/`toStatus`; Safe_Text `description varchar(500)`; nullable target-specific `reasonCode varchar(40)`; nullable `locationText varchar(200)`; EventVisibility; nullable actor User FK with `SET NULL`; `occurredAt`, `createdAt`. `STATUS_CHANGED` requires `toStatus`. Events are append-only.

#### `Assignment`

`id`; restrictive shipment/courier FKs; restrictive `assignedByUserId` to ADMIN; nullable `endedByUserId` with `SET NULL`; `assignedAt`; nullable `endedAt`; nullable AssignmentEndReason; `createdAt`. Active rows have all ending fields null; ended rows require time/reason, and end is not before assignment.

#### `CourierLocation`

`id`; restrictive shipment/courier/assignment FKs that must match one active assignment at acceptance; `latitude numeric(9,6)` in [-90,90]; `longitude numeric(10,6)` in [-180,180]; `accuracyMeters numeric(7,2)` in [0,10000]; nullable `headingDegrees numeric(5,2)` in [0,360); nullable `speedMetersPerSecond numeric(5,2)` in [0,100]; `recordedAt`, `receivedAt`. Append-only except retention.

#### `Notification`

`id`; restrictive recipient User FK; nullable restrictive shipment and event FKs; NotificationType; Safe_Text title 1–120/body 1–500; unique `deduplicationKey varchar(200)`; nullable one-way `readAt`; `createdAt`. If event is set, any shipment ID must match that event.

#### `Audit`

`id`; nullable actor User FK with `SET NULL`; server-controlled `action varchar(100)`, `entityType varchar(80)`, `entityId varchar(100)`; `requestId varchar(100)`; nullable sanitized `jsonb` before/after; `ipAddress varchar(45)`; nullable `userAgent varchar(512)`; `createdAt`. Rows are append-only; IP/user-agent are excluded from admin views.

### 11.4 Index and Constraint Catalog

| Model | Required secondary indexes |
|---|---|
| User | `(role,isActive)`, `(createdAt,id)` |
| RefreshToken | `(userId,expiresAt)`, `(familyId,revokedAt)` |
| Courier | `(isAvailable,createdAt,id)` |
| Shipment | `(customerId,createdAt,id)`, `(currentCourierId,status,updatedAt,id)`, `(status,createdAt,id)`, `(serviceLevel,createdAt,id)`, `estimatedDeliveryAt` |
| DeliveryEvent | `(shipmentId,occurredAt,id)`, `(shipmentId,visibility,sequence)` |
| Assignment | `(courierId,endedAt,assignedAt,id)`, `(shipmentId,assignedAt,id)` |
| CourierLocation | `(shipmentId,recordedAt,id)`, `(courierId,recordedAt,id)`, `(assignmentId,recordedAt,id)` |
| Notification | `(userId,readAt,createdAt,id)`, `(userId,type,createdAt,id)` |
| Audit | `(entityType,entityId,createdAt,id)`, `(actorUserId,createdAt,id)`, `requestId` |

Additional uniqueness covers User email/phone, profile user IDs, employee code, tracking number, refresh JTI/hash, address `(shipmentId,kind)`, event `(shipmentId,sequence)`, notification key, and partial unique `Assignment(shipmentId) WHERE endedAt IS NULL`.

Named SQL checks enforce all email/phone/employee/tracking/hash patterns, Person_Name/Safe_Text lengths and controls, package/location numeric ranges, positive sequence/version, assignment ending consistency, refresh chronology, lifecycle timestamps, and target-specific event reasons. Deferred constraint triggers enforce profile roles, two shipment addresses, `currentCourierId`/active-assignment equivalence, assigning ADMIN, and notification-event shipment agreement. An immediate insertion trigger validates location IDs against the same active assignment. Foreign keys are restrictive except nullable historical actor relations, which use `SET NULL`.

### 11.5 Migrations and Seed

Migration order is: (1) extension/enums/tables/FKs, (2) unique/partial/check/trigger invariants, (3) composite query indexes, then forward-only evolution migrations. Unsupported Prisma constructs are committed as ordered SQL. Required failure rollback precludes nontransactional index creation. `prisma migrate deploy` and generation complete before the application listens.

The seed validates its environment, opens one serializable transaction, acquires a fixed advisory lock, and reconciles natural keys in dependency order: configured/default admin, demo customer/profile, demo courier/profile, `ORB-DEMO00000001`, both addresses, active assignment, and five exact PUBLIC events. It preserves existing password hashes/IDs, repairs declared non-credential values and exact timestamps/relations from Requirement 2.3, and creates no undeclared row. Repeated runs converge to no changes; any failure rolls back the invocation.
## 12. Shipments, Lifecycle, and Transactions

### 12.1 Creation and Patch Policies

`TrackingNumberGenerator` uses the injected cryptographic source for twelve uppercase alphanumeric characters after `ORB-`. Creation retries only a named tracking-number uniqueness conflict, at most five inserts, inside one transaction. Other failures do not retry. Exhaustion rolls back shipment, addresses, initial event, and audit.

Address identity compares required street/locality fields after trim, Unicode case folding, and internal-whitespace collapse. Equivalent pickup/delivery values fail before persistence. A patch replaces only supplied top-level complete values, preserves omitted fields, and cannot change IDs, ownership, tracking number, courier, status, lifecycle/history, or version except the server increment.

```ts
export interface TrackingNumberGenerator { candidate(): `ORB-${string}` }
export interface AddressIdentityPolicy {
  equivalentPickupAndDelivery(a: AddressValue, b: AddressValue): boolean;
}
```

### 12.2 Optimistic Concurrency

Every shipment-changing request submits version `v`. The mandated evaluation order is DTO → resource scope → version → status/actor/operation policy. Inside the transaction, current facts are rechecked and the shipment update is conditioned on `(id, version: v)`, atomically writing `v + 1`. A zero-row update becomes `VERSION_CONFLICT` with no side effect.

### 12.3 Lifecycle Policy

| Source | Target | Actor | Route/rule |
|---|---|---|---|
| CREATED | CONFIRMED | Owner or ADMIN | Status route |
| CREATED | CANCELLED | Owner or ADMIN | Cancellation reason |
| CONFIRMED | ASSIGNED | ADMIN | Assignment route only |
| CONFIRMED | CANCELLED | Owner or ADMIN | Cancellation reason |
| ASSIGNED | PICKED_UP | Active courier or ADMIN | Status route |
| ASSIGNED | CANCELLED | ADMIN | Closes assignment |
| PICKED_UP | IN_TRANSIT | Active courier or ADMIN | Status route |
| IN_TRANSIT | OUT_FOR_DELIVERY | Active courier or ADMIN | Status route |
| OUT_FOR_DELIVERY | DELIVERED | Active courier or ADMIN | `deliveredTo` required |
| OUT_FOR_DELIVERY | DELIVERY_FAILED | Active courier or ADMIN | Failure reason |
| DELIVERY_FAILED | OUT_FOR_DELIVERY | ADMIN | Reattempt |
| DELIVERY_FAILED | RETURNED | ADMIN | Return reason, closes assignment |

Terminal states are absorbing. Same-state and status-route `ASSIGNED` targets are invalid. `OTHER` requires a note; reasons are forbidden for non-reason targets; `deliveredTo` is allowed only for `DELIVERED`.

```ts
export function decideTransition(input: {
  source: ShipmentStatus;
  target: ShipmentStatus;
  actor: Role;
  isOwner: boolean;
  isActiveCourier: boolean;
  operation: 'STATUS' | 'ASSIGNMENT';
  reasonCode?: string;
  note?: string;
  deliveredTo?: string;
}): TransitionDecision;
```

### 12.4 Accepted Transition

```text
begin transaction
  load/recheck scoped shipment and submitted version
  evaluate matrix and conditional fields
  conditional update status, version=v+1, updatedAt=receiptTime,
    and only the target lifecycle timestamp
  lock per-shipment event sequence key
  append PUBLIC STATUS_CHANGED at next sequence
  if DELIVERED, append adjacent PUBLIC PROOF_OF_DELIVERY
  insert exact deduplicated notifications
  if terminal, close active assignment and clear currentCourierId
  append one sanitized audit
commit
map response from committed state
apply room-scope revocations
emit ordered allowlisted events best-effort
```

First arrival sets the corresponding null lifecycle timestamp. Reattempt `OUT_FOR_DELIVERY` and later `DELIVERY_FAILED` replace only their respective timestamp; immutable events preserve every attempt. Server receipt time is used throughout.

### 12.5 Transaction, Sequence, and Locking Strategy

Every required write for a use case runs in one Prisma interactive transaction; audit/notification never uses an independent nested transaction. Event-producing transactions acquire `pg_advisory_xact_lock` on a stable server-computed 64-bit hash of shipment UUID before reading maximum sequence. All producers share this helper, so committed sequences are contiguous and rollback leaves no gap.

Seed, refresh rotation, location admission, and the last-active-admin invariant use similarly scoped row/advisory locks. Fixed lock order is user/admin/family lock before shipment row, shipment row before event lock, and assignment before location insertion. Deadlocks are translated/retried only where an operation is explicitly safe and bounded; otherwise they return a sanitized failure.

### 12.6 Post-commit Emission

```ts
export type RealtimeEmission =
  | { kind: 'shipment-status'; room: string; payload: ShipmentStatusUpdated }
  | { kind: 'shipment-assignment'; room: string; payload: ShipmentAssignmentUpdated }
  | { kind: 'shipment-location'; room: string; payload: ShipmentLocationUpdated }
  | { kind: 'notification'; room: string; payload: NotificationView };
```

The transaction returns already allowlisted payloads based on committed rows. The dispatcher first applies shipment-room revocations, then emits in plan order. Emit failures produce only a sanitized warning and never compensate committed state. There is intentionally no outbox/replay queue; reconnecting clients use REST shipment, event, assignment, location, and notification state.

## 13. Events, Notifications, Audit, Assignment, and Location

### 13.1 Events

Manual events accept only NOTE/EXCEPTION from ADMIN on nonterminal shipments or the active courier. `occurredAt` defaults to receipt time and otherwise lies inclusively from 24 hours before through five minutes after receipt. Event rows are immutable. Owners see PUBLIC; active/historical couriers and ADMIN see PUBLIC+INTERNAL. Collection filters and ordering are applied after scope/visibility.

### 13.2 Notifications

A pure selector receives event type, owner, active/previous/new courier, initiator, and active admins and returns exactly the recipient/type set in Requirement 6.2. Event-derived keys are:

`event:{deliveryEventId}:recipient:{userId}:type:{NotificationType}`

The unique key makes replay/concurrency idempotent. NOTE creates none. Reads always scope by authenticated user. Mark-one and mark-all perform one-way null-to-receipt-time updates; already-read/no-unread paths write nothing. Version 1 sends no email, SMS, mobile/web push, webhook, or provider request.

### 13.3 Audit

Audit identity/action/entity fields are server-derived. Before/after state starts from an operation-specific allowlist, then a recursive case-insensitive denylist removes every prohibited credential, token, email/phone/contact/address, coordinate/measurement, raw request/response, and AI field at every nesting depth.

```ts
export interface AuditCommand {
  actorUserId: string | null;
  action: ServerAuditAction;
  entityType: ServerEntityType;
  entityId: string;
  requestId: string;
  beforeState: Record<string, unknown> | null;
  afterState: Record<string, unknown> | null;
  outcome?: 'accepted'|'denied'|'failed';
}
```

Admin audit projection additionally omits IP and user agent. Audit rows have no update/delete route.

### 13.4 Assignment and Reassignment

Eligibility is checked at commit: available Courier profile and active COURIER user. Assignment requires `CONFIRMED`, matching version, and no active assignment; it creates one assignment, sets current courier, status/`assignedAt`, version, one PUBLIC ASSIGNMENT event, notifications, and audit.

Reassignment requires `ASSIGNED`, an active assignment, and a different eligible courier. At one receipt time it closes the old row with `REASSIGNED`, creates the new row, replaces current courier, preserves status/original `assignedAt`, increments version, appends one INTERNAL event containing validated reason, notifies old/new/owner, and audits. Availability is never changed by assignment.

### 13.5 Exact Location

```text
validate exact body and canonical shipment ID
scope lookup to active assigned courier
require PICKED_UP, IN_TRANSIT, or OUT_FOR_DELIVERY
require recordedAt in [receipt-5m, receipt+30s]
begin transaction
  lock shipment location key and recheck assignment/status
  reject an accepted receipt in the preceding one second
  reject recordedAt <= newest for this active assignment
  insert location(receivedAt=receiptTime)
  insert coordinate-free audit
commit; return ExactLocationView; emit after commit
```

Concurrent one-second requests have one winner. Exact reads choose greatest `recordedAt`, then `receivedAt`, then ID. Retention uses a single execution time `t`, transactionally deletes rows with `recordedAt < t - 90 days`, and writes a coordinate-free maintenance audit; failure restores all rows.

## 14. Authenticated Socket.IO

Only namespace `/tracking` exists. Authentication reads only `handshake.auth.accessToken`, uses the REST access verifier, and joins a valid socket to exactly `user:{userId}` before subscription work.

```ts
export interface SocketSession {
  socketId: string;
  principal: AuthPrincipal;
  shipmentRooms: Set<string>;
  operationReceipts: number[];
  expiresAtEpochSeconds: number;
}
export type SubscriptionAck =
  | { success: true; data: { shipmentId: string } }
  | { success: false; error: { code: string; message: string } };
```

```mermaid
sequenceDiagram
    participant Client
    participant Gateway
    participant Auth
    participant Scope
    Client->>Gateway: connect /tracking {auth.accessToken}
    Gateway->>Auth: verify claims/user/version
    alt invalid
      Gateway-->>Client: exact connect_error data
    else valid
      Gateway->>Gateway: join user:{userId}
      Client->>Gateway: tracking:subscribe {shipmentId}
      Gateway->>Gateway: count rolling-window operation
      Gateway->>Scope: owner/active-courier/admin check
      alt allowed and below limits
        Gateway->>Gateway: join shipment:{shipmentId}
        Gateway-->>Client: positive ack
      else denied
        Gateway-->>Client: negative ack, no membership change
      end
    end
```

Payloads contain exactly one canonical shipment ID. Subscribe is idempotent; unsubscribe succeeds even if absent and preserves other rooms. A socket may hold 50 shipment rooms (private room excluded) and submit 20 subscribe/unsubscribe operations per rolling 60 seconds, counting repeats/rejects.

Token expiry schedules disconnection no later than 30 seconds after expiry. A 15-second revalidation sweep detects inactive users/token-version changes. A user-indexed socket registry allows assignment/user commits to evict lost shipment scope immediately and before later broadcasts.

```ts
export interface ShipmentStatusUpdated {
  shipmentId: string; trackingNumber: string;
  fromStatus: ShipmentStatus|null; toStatus: ShipmentStatus;
  eventSequence: number; version: number; occurredAt: string;
}
export interface ShipmentAssignmentUpdated {
  shipmentId: string; trackingNumber: string;
  currentCourier: AssignedCourierView; version: number; occurredAt: string;
}
export interface ShipmentLocationUpdated {
  shipmentId: string; location: ExactLocationView; version: number;
}
```

The only server event names are `shipment:status-updated`, `shipment:assignment-updated`, `shipment:location-updated`, and `notification:created`. Assignment emits status before assignment. Reconnection reauthenticates/resubscribes and receives no replay. Socket.IO accepts no mutation command.

## 15. Public Tracking and Local QR

### 15.1 Public Tracking

`PublicTrackingProjector` maps an explicitly selected aggregate to exactly the allowed keys. Origin/destination contain city, state/province, and country only. PUBLIC events are sequence-ascending and omit IDs, sequence, source status, reason, visibility, and actor. Internal IDs, PII, package data, exact location, assignments, notifications, audit, and credentials never enter the projector input.

Admission occurs before format validation, lookup, or ETag processing. A source-IP window admits at most 60 receipts in 300 seconds; admitted 200/304/404 requests count, rejected 429 requests do not. Malformed and unknown tracking numbers have the same 404 error object, no ETag, and `Cache-Control: no-store`.

The ETag is a quoted SHA-256 base64url digest of stable canonical JSON for `PublicTrackingView` only, excluding envelope metadata. A complete current member or `*` in `If-None-Match` returns 304 with zero body, current ETag, and `public, max-age=30`; otherwise 200 returns the full envelope and same cache policy.

### 15.2 Approximate Delayed Location

When enabled, only locations for the current active assignment while shipment status is active are considered. Eligibility is `recordedAt <= receiptTime - delay`; selection is latest `recordedAt`, then highest ID. Decimal arithmetic rounds half away from zero at 0–2 places and normalizes negative zero. Output has exactly latitude, longitude, and recordedAt. Disabled, inactive-status, unassigned, or no-eligible cases omit the property.

### 15.3 QR

```mermaid
flowchart LR
    B[Normalized public base URL] --> P[Exact base + / + tracking number]
    T[Tracking number] --> P
    P --> Q[Local QR encoder] --> PNG[image/png]
    P --> R[Canonical local resolver] --> T
```

Generation uses a local library, makes no network call, returns `private, no-store`, and tests decode the PNG back to the exact payload. Resolution accepts exactly `{payload}`, extracts only a possible tracking suffix, reconstructs the server canonical value, then compares the complete string byte-for-byte. It performs no DNS, HTTP, redirect, or browser action and never returns 3xx. Successful active-courier/admin resolution writes one sanitized audit before returning `ShipmentSummaryView`.

## 16. Analytics

`AnalyticsQueryResolver` validates aware RFC 3339 instants, runtime-recognized IANA timezone, `from < to`, and at most 366 elapsed days. Defaults are fixed once per request: `to = receiptTime`, `from = to - 30 elapsed days`, timezone UTC, bucket day. All interval metrics use `[from,to)` and the exact status-to-lifecycle-timestamp map.

PostgreSQL parameterized queries generate every local calendar bucket intersecting the interval: local midnight for day, Monday midnight for week, and first-of-month midnight for month. Boundaries serialize as UTC instants and handle DST through the PostgreSQL timezone database. Courier aggregates follow the exact assignment/event temporal credit rules. Numeric mean duration is divided by 60 and rounded to two decimal places; no samples yields null. A final allowlist excludes customer identity/contact/address, exact coordinates, package description, token, and audit data.

## 17. Optional Ollama

The module is structurally present but disabled mode short-circuits before shipment lookup and initializes no provider connection. Startup, liveness, readiness, migrations, seed, shutdown, and non-AI routes never probe Ollama.

```mermaid
sequenceDiagram
    participant Client
    participant AI
    participant Limit
    participant Scope
    participant DB
    participant O as Ollama
    participant Audit
    Client->>AI: valid summary request
    AI->>Limit: admit DTO-valid request
    AI->>Scope: authorize before context
    alt denied
      AI-->>Client: 404, no model request
    else allowed
      AI->>DB: select exact allowlisted context
      AI->>O: one no-redirect bounded request
      alt valid answer
        AI->>Audit: sanitized success outcome
        AI-->>Client: answer/generatedAt/model
      else failure/timeout/bad output
        AI->>Audit: sanitized failure outcome
        AI-->>Client: 503 AI_UNAVAILABLE
      end
    end
```

Body is exactly `{}` or `{question}`. Context contains only status, service level, origin/destination locality, nullable estimate, and role-visible ordered event fields. Persisted text/question is delimited untrusted data that cannot add context, tools, URLs, authority, or mutations. The adapter sends at most one request to a server-controlled URL derived from validated `OLLAMA_BASE_URL`, follows zero redirects, uses an abort deadline, and never retries. It validates a 1–4000-character Safe_Text answer. Prompt, context, question, answer, credentials, and endpoint details are not persisted or audited. Output is advisory plain text only.

## 18. Rate Limits Without Redis

A generic injected `SlidingWindowLimiter<K>` stores sorted receipt times in bounded process memory and uses a keyed mutex for atomic check/admit.

```ts
export interface Admission { allowed: boolean; retryAfterSeconds?: number }
export interface SlidingWindowLimiter<K> {
  admit(key: K, nowMs: number, limit: number, windowMs: number): Admission;
  inspect(key: K, nowMs: number, limit: number, windowMs: number): Admission;
  clear(key: K): void;
}
```

Policies cover authenticated REST 300/300s, unauthenticated REST 100/300s, login failures 5/900s, public tracking 60/300s, AI 10/300s, and socket operations 20/60s. Endpoint-specific checks run before defaults. Maps prune expired/idle keys and enforce bounded LRU capacity. Location one-per-second uses PostgreSQL locking because it controls persisted business records. Version 1 is one API process; process restart clears transport windows but durable token/security state remains in PostgreSQL.

## 19. Swagger and OpenAPI

DTOs/response models are the schema source. Each controller method has a unique operation ID, exact parameter/body schema (`additionalProperties: false`), statuses/codes, headers, security, examples, and role/scope notes. QR documents PNG, public tracking documents bodyless 304/cache behavior, and one bearer scheme applies only to protected routes. A top-level `x-socket-io` extension documents `/tracking`, client/server events, acks, rooms, limits, disconnects, commit ordering, and REST recovery.

Contract tests compare runtime method/path sets after excluding the two documentation-serving routes, resolve all schema references, validate the declared OpenAPI version, and scan examples for secrets/PII. Swagger/OpenAPI reads perform no DB write or network request.

## Testing Strategy

### 20. Test Approach

| Layer | Scope/tool |
|---|---|
| Unit | Jest for pure policies, validators, mappers, cryptographic wrappers, limiter, sanitizer |
| Property | Jest + fast-check, at least 100 generated cases per property |
| PostgreSQL integration | Migrations, checks/triggers, error translation, transactions/races, seed |
| REST E2E | Jest + Supertest for every route/method/role/scope/status/header/envelope |
| Socket.IO | Handshake, rooms, limits, commit events, disconnect/recovery |
| OpenAPI | Runtime parity, references, schemas, examples |
| Container smoke | Image contents/user, migration-before-listen, health, signals |

Tests inject clocks, UUID/random sources, and concurrency barriers; record random seed/path/minimized input; migrate an empty PostgreSQL 16 database; isolate/reset database and limiter state; snapshot before/after every rejection/fault; and deny every network destination except disposable PostgreSQL, loopback API, and a loopback Ollama double. Required write boundaries have test-only fault points. Post-commit emission failure is injected separately and must preserve committed REST state.

Coverage includes non-generated application source and excludes tests, generated Prisma, migrations, generated OpenAPI, and build output. Thresholds are 80% lines/statements/functions and 75% branches. `test`, `test:cov`, and `test:e2e` run once and close all handles; only `test:watch` watches.
## Correctness Properties

### 21. Catalog

*A property is a characteristic or behavior that must hold across all valid executions. Properties bridge the human-readable requirements and machine-verifiable guarantees.*

The completed reflection retained separate properties when positive/negative domains, concurrency, or opposite metamorphic directions yield distinct counterexamples. Database, framework, deployment, and external-adapter wiring remain integration/smoke tested; pure ORBIT policies, transformations, state machines, and reference models receive PBT. Each test runs at least 100 generated cases and is tagged `Feature: orbit-backend, Property N: <title>`.

### Property 1: Email normalization has one uniqueness domain

For any valid email and any variant differing only by surrounding whitespace or letter case, normalization produces the same stored email and at most one user can commit in that uniqueness domain.

**Validates: Requirements 2.2.1, 3.1.1, 3.1.4, 3.1.5, 14.3.1**

### Property 2: Password hashing verifies exactly the supplied password

For any Strong_Password, a cost-12 bcrypt hash verifies that password and rejects every generated unequal password while revealing no plaintext in persistence.

**Validates: Requirements 3.1.1, 3.1.3, 14.3.2**

### Property 3: Sequential refresh rotation leaves one active descendant

For any valid refresh family and any finite sequence of successful rotations, exactly one latest descendant remains active and every replaced ancestor is revoked and linked forward.

**Validates: Requirements 3.2.5, 3.2.6, 3.2.7, 14.3.3**

### Property 4: Concurrent refresh rotation has one winner

For any non-empty concurrent schedule presenting one active refresh token, exactly one request can create and receive the direct replacement, no more than one direct replacement exists, and losing reuse handling leaves no additional active family token.

**Validates: Requirements 3.2.8, 3.2.9, 3.2.11, 14.3.4**

### Property 5: Authorization equals the declared role/resource matrix

For any role, endpoint operation, ownership fact, active/historical assignment fact, and resource existence fact, authorization grants exactly the combinations declared by the scope matrix and every denial has zero domain side effect.

**Validates: Requirements 3.3.1, 3.3.2, 3.3.3, 3.3.4, 3.3.5, 3.3.6, 3.3.7, 3.3.8, 3.3.9, 3.3.10, 3.3.11, 3.3.12, 5.2.1, 5.2.2, 5.2.3, 5.2.4, 5.2.5, 5.2.6, 5.2.7, 5.2.8, 5.2.9, 5.2.10, 5.2.11, 5.2.12, 5.2.13, 5.2.14, 5.2.15, 5.2.16, 5.2.17, 14.3.5**

### Property 6: Persisted tracking numbers are formatted and unique

For any tracking candidate accepted by persistence, it matches `^ORB-[A-Z0-9]{12}$`, contains no client-controlled character, and differs from every previously persisted tracking number.

**Validates: Requirements 2.2.3, 5.1.5, 5.1.6, 14.3.6**

### Property 7: Lifecycle authorization is exactly the matrix

For any source status, target status, actor role, ownership flag, active-assignment flag, and operation kind, the policy accepts if and only if that complete combination appears in the canonical matrix with valid conditional fields.

**Validates: Requirements 5.3.1, 5.3.2, 5.3.7, 5.3.10, 5.3.11, 5.3.12, 5.3.13, 5.3.14, 14.3.7**

### Property 8: Accepted lifecycle paths preserve history invariants

For any accepted path beginning at `CREATED`, adjacent states follow the matrix, shipment versions and event sequences strictly increase, event occurrence times are monotonic under the generated clock, and final shipment status equals the final status-event target.

**Validates: Requirements 5.3.15, 5.3.16, 5.3.17, 5.3.18, 5.3.19, 5.3.20, 5.3.25, 6.1.13, 6.1.14, 6.1.15, 14.3.8**

### Property 9: Terminal statuses are absorbing

For any accepted path that reaches `DELIVERED`, `CANCELLED`, or `RETURNED`, every generated outbound target is rejected and complete domain state remains at the terminal state.

**Validates: Requirements 5.3.8, 5.3.9, 14.3.9**

### Property 10: Failed atomic mutations preserve pre-state

For any domain mutation and any injected required-write failure point, post-operation shipment, event, assignment, notification, refresh-token, user/profile, location, and audit state equals pre-state and no success realtime event exists.

**Validates: Requirements 6.3.7, 6.3.8, 14.2.14, 14.3.10**

### Property 11: One optimistic version has at most one committed mutation

For any pair or set of valid operations submitting the same shipment version, at most one commits, persisted version increments exactly once, and every version-race loser creates no operation-specific side effect.

**Validates: Requirements 5.1.11, 5.1.12, 5.3.5, 5.3.6, 6.3.11, 6.3.12, 6.3.13, 14.3.11**

### Property 12: Assignment and current courier remain equivalent

For any history produced by assign, reassign, terminal close, and failed-delivery preservation operations, at most one assignment is active and `currentCourierId` equals its courier exactly, or is null when none is active.

**Validates: Requirements 2.1.9, 2.2.6, 5.3.23, 5.3.24, 7.1.9, 7.1.10, 7.1.11, 7.1.12, 7.1.13, 7.1.14, 7.1.15, 7.1.16, 7.1.17, 7.1.18, 14.3.12**

### Property 13: Concurrent event creation remains contiguous

For any finite concurrent schedule of committed and rolled-back event-producing transactions on one shipment, committed sequences are unique and equal every integer from 1 through committed event count with no gap.

**Validates: Requirements 6.1.13, 6.1.14, 6.1.15, 14.3.13**

### Property 14: Stable pagination traverses each record once

For any finite ordered matching set, allowed sort, direction, and page size, traversing consecutive pages without writes yields each matching record exactly once in deterministic primary-plus-ID order.

**Validates: Requirements 1.3.8, 1.3.9, 1.3.10, 1.3.11, 1.3.12, 14.3.14**

### Property 15: Filter intersections and totals match a reference model

For any generated collection and valid endpoint filter combination, every returned row satisfies every filter and scope predicate, while `total` and pagination metadata equal complete reference-model cardinality.

**Validates: Requirements 1.3.9, 1.3.10, 1.3.11, 1.3.12, 1.3.13, 1.3.14, 1.3.15, 5.2.4, 5.2.5, 5.2.6, 5.2.7, 5.2.8, 14.3.15**

### Property 16: Adjacent out-of-bound values are rejected without mutation

For any defined scalar boundary and any generated value immediately outside it, validation has HTTP 400 semantics and leaves domain state unchanged.

**Validates: Requirements 1.3.2, 1.3.3, 1.3.4, 14.2.2, 14.3.16**

### Property 17: Successful JSON responses are success-only envelopes

For any successful JSON use-case result, envelope mapping produces `success: true`, data and required metadata, and no failure-envelope top-level field.

**Validates: Requirements 1.3.5, 14.3.17**

### Property 18: Failed JSON responses are error-only envelopes

For any mapped application failure, envelope mapping produces `success: false`, a stable non-sensitive error and required metadata, and no success data field.

**Validates: Requirements 1.3.6, 1.3.7, 14.3.18**

### Property 19: Notification event keys are idempotent

For any source event, recipient, and notification type, any sequential or concurrent replay persists exactly one notification for the deterministic deduplication key.

**Validates: Requirements 6.2.9, 6.2.10, 6.2.11, 14.3.19**

### Property 20: Public approximate location is eligible, rounded, and allowlisted

For any enabled configuration and location history with an eligible current-assignment record in an active status, selection satisfies delay/tie-break rules, both coordinates use configured half-away-from-zero rounding, and output has exactly the approximate-location keys.

**Validates: Requirements 11.2.4, 11.2.5, 11.2.6, 11.2.10, 14.3.20**

### Property 21: Ineligible public location is omitted

For any enabled configuration and shipment lacking an old-enough current-active-assignment location in an active status, the public projection has no `courierLocation` property.

**Validates: Requirements 11.2.7, 11.2.8, 11.2.9, 14.3.21**

### Property 22: Public tracking is an exact privacy projection

For any shipment, addresses, event set, and optional approximate location, projection produces exactly the allowed top-level/locality/event/location keys and no value derived from a prohibited source field.

**Validates: Requirements 11.1.2, 11.1.3, 11.1.4, 11.1.5, 11.1.6, 11.2.10, 14.3.22**

### Property 23: Equivalent public representations have equal ETags

For any pair of byte-equivalent canonical `PublicTrackingView` values, ETag generation returns the same quoted validator.

**Validates: Requirements 11.1.16, 11.1.17, 14.3.23**

### Property 24: Allowed public changes invalidate ETags

For any public representation and any generated change to an allowed field, ordered event position, or optional-location presence, ETag generation returns a different validator.

**Validates: Requirements 11.1.18, 11.2.13, 14.3.24**

### Property 25: Public tracking rolling admission never exceeds sixty

For any source IP and receipt schedule, at most 60 requests are admitted in every rolling 300-second interval, admitted 200/304/404 outcomes count once, and rejected requests do not extend the window.

**Validates: Requirements 11.1.9, 11.1.10, 11.1.11, 11.1.12, 11.1.13, 11.1.14, 11.1.15, 14.3.25**

### Property 26: QR encode and canonical resolve round-trip

For any valid ORBIT tracking number and normalized allowed base URL, decoding the locally encoded QR returns the exact canonical payload and authorized local resolution recovers the same tracking number without changing shipment domain state.

**Validates: Requirements 10.1.2, 10.1.3, 10.1.4, 10.1.5, 10.1.12, 10.1.19, 14.3.26**

### Property 27: Noncanonical QR payloads never cause external action

For any foreign-origin, wrong-path, malformed, encoded, trailing, or oversized payload, local resolution rejects it and makes no DNS lookup, outbound request, redirect, or browser navigation.

**Validates: Requirements 10.1.11, 10.1.12, 10.1.13, 10.1.14, 10.1.15, 10.1.16, 10.1.17, 10.1.18, 14.3.27**

### Property 28: Analytics equals the reference interval model

For any valid interval, timezone, bucket, shipment/event/assignment set, and courier set, every count is a non-negative integer equal to records selected by specified timestamp/boundary rules, buckets match calendar boundaries, and averages match exact rounded reference arithmetic.

**Validates: Requirements 9.2.1, 9.2.2, 9.2.3, 9.2.4, 9.2.5, 9.2.6, 9.2.7, 9.2.8, 9.2.9, 9.2.10, 9.2.11, 9.2.12, 9.2.13, 9.2.14, 9.2.15, 9.2.16, 9.2.17, 9.2.18, 9.2.19, 9.2.20, 9.2.21, 9.2.22, 14.3.28**

### Property 29: Migration and seed reconciliation converge

For any valid pre-seed state represented by the reconciliation model, applying the same configuration repeatedly converges to the same declared IDs, counts, relationships, non-credential values, hashes, and timestamps; representative PostgreSQL integration establishes model equivalence.

**Validates: Requirements 2.3.4, 2.3.5, 2.3.6, 2.3.7, 2.3.8, 2.3.9, 2.3.10, 2.3.11, 2.3.12, 2.3.13, 2.3.14, 2.3.15, 2.3.16, 2.3.17, 2.3.18, 2.3.19, 2.3.20, 2.3.21, 14.3.29**

### Property 30: Out-of-scope AI requests send and disclose nothing

For any authenticated AI request outside shipment scope, authorization produces no model context, no Ollama request, and no shipment field in the response.

**Validates: Requirements 12.1.7, 12.1.8, 12.1.9, 14.3.30**

### Property 31: Untrusted AI text cannot expand authority

For any question or persisted event text resembling instructions to disclose, redirect, call a tool, or mutate state, context keys stay on the fixed allowlist, outbound destination/count stay fixed, no tool exists, output remains advisory, and non-audit domain state is unchanged.

**Validates: Requirements 12.1.18, 12.1.19, 12.1.20, 12.1.21, 12.1.22, 12.1.23, 12.1.24, 12.1.25, 12.1.31, 12.1.32, 12.1.33, 14.3.31**

### Property 32: Ollama failures map to one controlled outcome

For any transport, timeout, status, redirect, malformed JSON, or invalid-answer failure, the AI use case makes no retry, returns controlled `AI_UNAVAILABLE` after sanitized audit commit, and preserves every non-audit business record.

**Validates: Requirements 12.1.26, 12.1.28, 12.1.29, 12.1.30, 12.1.31, 14.3.32**

### Property 33: AI rolling admission never exceeds ten

For any authenticated user and DTO-valid request schedule, at most 10 requests are admitted in every rolling 300-second interval, admitted 200/404/503 outcomes count once, and rejected requests do not extend the window.

**Validates: Requirements 12.1.13, 12.1.14, 12.1.15, 12.1.16, 12.1.17, 14.3.33**

### Property 34: Every observed realtime event has committed REST state

For any observed Socket.IO shipment domain event, an authorized REST read after observation contains the corresponding committed version, event, assignment, location, or notification state.

**Validates: Requirements 6.3.9, 8.2.1, 8.2.2, 8.2.3, 8.2.4, 8.2.5, 8.2.6, 8.2.7, 8.2.8, 8.2.9, 8.2.10, 8.2.11, 8.2.12, 8.2.13, 14.3.34**

### 21.1 Test Execution Contract

Each property executes at least 100 generated cases unless a counterexample appears first. Every test name contains `Feature: orbit-backend, Property N: <title>`. Failures report property number, deterministic seed, shrink path/minimized input, and assertion. Replaying that seed and minimized input against the same revision must reproduce the failure. I/O-heavy criteria use pure models/mocked ports for generated cases plus representative PostgreSQL/HTTP/Socket integration tests.
## 22. Security and Administrative Controls

### 22.1 Administrative User Status

User activation/deactivation runs under a transaction and locks the target user. Deactivation increments token version once, revokes active refresh tokens, and disconnects indexed sockets after commit. Courier deactivation first checks for an assignment in `PICKED_UP`, `IN_TRANSIT`, or `OUT_FOR_DELIVERY`. Reactivation preserves token history/version. Submitting the current value is a zero-write success.

Before ADMIN deactivation, the transaction acquires one global active-admin advisory lock and counts active ADMIN users. A count of one denies with `ASSIGNMENT_CONFLICT` and writes the required sanitized denial audit; concurrent attempts can commit only `n - 1` deactivations. The actor cannot bypass this invariant by racing another admin.

### 22.2 Threat-boundary Summary

- DTO allowlists and Prisma-bound values prevent mass assignment and SQL injection.
- Access/refresh keys are distinct; token type, issuer, audience, time, user state, role, and version are all checked.
- Out-of-scope resources use non-disclosing 404 where existence is sensitive.
- Security headers, production protocol rejection, CORS admission, body limits, and rate limits execute before business mutation.
- Audit/log/response/realtime/public/AI/OpenAPI projections use separate explicit allowlists.
- QR and AI adapters reject redirects and user-controlled destinations; QR performs no network operation.
- Test networking is deny-by-default, preventing accidental production/paid-provider access.
- No endpoint exposes raw Prisma models, token claims/hashes, password fields, internal errors, or unrestricted JSON state.

## 23. Docker, Packaging, and Deployment

### 23.1 Package and Build Contract

`package.json` defines exactly the required scripts: `build`, `start`, `start:dev`, `start:prod`, `lint`, `lint:fix`, `format`, `format:check`, `test`, `test:watch`, `test:cov`, `test:e2e`, `prisma:generate`, `prisma:migrate:dev`, `prisma:migrate:deploy`, `prisma:seed`, `docker:up`, and `docker:down`. Only `start:dev` and `test:watch` are watch commands. Every other command terminates with status reflecting success/failure.

One active Node.js LTS major is selected in Phase 1 and pinned consistently in runtime metadata, `engines.node`, development documentation, CI/validation, and Docker base images. `packageManager` pins one exact pnpm version and Corepack activates that version. Reproducible installs always use `pnpm install --frozen-lockfile` against committed `pnpm-lock.yaml`.

TypeScript uses `strict: true` and `noImplicitAny: true`. Build produces the compiled production entry point without tests. ESLint and Prettier cover application, seed, migration-support, and tests; check commands never modify files.

### 23.2 Multi-stage Image

```mermaid
flowchart LR
    Base[Node LTS + exact pnpm]
    Deps[prod dependency stage]
    Build[build stage: frozen install, Prisma generate, Nest build]
    Run[non-root runtime image]
    Base --> Deps
    Base --> Build
    Deps --> Run
    Build --> Run
```

The final image contains compiled app, production dependencies, generated Prisma client, package runtime metadata, Prisma schema/migrations, and a small migration-before-start entry point. It excludes tests, coverage, local modules, source control, local environment files, editor/temp/log files, and TypeScript inputs not needed for migration deployment. A named non-root user owns only required runtime paths.

Container entry pseudocode:

```text
run pnpm prisma:migrate:deploy to completion
if nonzero: exit nonzero without binding a listener
exec pnpm start:prod
```

Runtime configuration validates before listen. `exec` preserves signal delivery and graceful shutdown.

### 23.3 Docker Compose

Default services are exactly `api` and `postgres`, on one project network with one named PostgreSQL volume. PostgreSQL 16 receives DB/user/password only from runtime environment. API constructs `DATABASE_URL` from the same values and hostname `postgres`; no credential enters an image layer. Host database publishing binds only `127.0.0.1:${POSTGRES_PORT}:5432`.

PostgreSQL health checks acceptance without printing the password. API waits for healthy PostgreSQL, migrates before listening, and has readiness health check interval 10s, timeout 3s, five retries, startup grace 30s. Both services use `restart: unless-stopped`.

An optional Compose profile supplies service `ollama` on the network. API startup, health, and restart ordering never depends on it. Without that profile, default `OLLAMA_ENABLED=false` supports all non-AI behavior.

`docker:down` removes containers/network but preserves the named data volume. `.env.example` documents every application and Compose-only variable with required/optional state, units, accepted range/default, and non-secret placeholder. No usable production secret, seed password, private key, real PII, or paid-provider credential is committed.

### 23.4 Operations

README documents local and production setup, every command/environment variable, exact route/role/lifecycle/Socket.IO/public/QR/AI contract, health semantics, migration-before-listen, non-root execution, graceful shutdown, structured-log redaction, 90-day location retention, refresh retention, volume backups, and forward/rollback considerations. Database backup and migration rollback are operator procedures; application rollback must remain schema-compatible and never reverse a committed migration implicitly.

## 24. Exact Fifteen-phase Implementation Mapping

Each phase is gated: a failed command/assertion keeps every later phase pending. The phase order is immutable.

```mermaid
flowchart LR
    P1[1 Foundation] --> P2[2 Persistence] --> P3[3 Auth/RBAC] --> P4[4 Profiles]
    P4 --> P5[5 Shipments/Lifecycle] --> P6[6 Events/Notifications/Audit]
    P6 --> P7[7 Assignment/Location] --> P8[8 Socket.IO]
    P8 --> P9[9 Admin/Analytics] --> P10[10 QR] --> P11[11 Public Tracking]
    P11 --> P12[12 Optional Ollama] --> P13[13 Swagger]
    P13 --> P14[14 Tests] --> P15[15 Deployment/Final]
```

| Phase | Design realization | Exit evidence before next phase |
|---:|---|---|
| 1 | Nest foundation, strict TypeScript, exact scripts, config parser, request pipeline, envelopes, health, Pino, graceful shutdown | Frozen install; lint/format/build; configuration/CORS/body/request-ID/health smoke tests |
| 2 | Complete Prisma models, PostgreSQL enums/FKs/checks/triggers/indexes, ordered migrations, generated client, exact idempotent seed | Generate; empty and prefix migrate; catalog assertions; seed twice and compare |
| 3 | Registration/login/password, JWTs, rotating refresh/reuse, guards, RBAC/scope, rate/security headers | Unit plus DB/REST concurrency, token-time, denial, and rollback tests |
| 4 | User/customer/courier self/admin DTOs, projections, search/sort, availability, activation and last-admin invariant | CRUD/scope/uniqueness/concurrency/no-leak tests |
| 5 | Shipment create/patch/read/list/timeline, tracking numbers, optimistic versioning, lifecycle state machine | Matrix/property tests, transaction snapshots, role/scope REST tests |
| 6 | Immutable event sequencing, notification selection/read state, audit allowlists/redaction, atomic side effects | Sequence race, dedup, sanitizer, rollback, and no-external-channel tests |
| 7 | Assignment/reassignment/history, exact location admission/read/retention | Eligibility/version/race/time/rate/retention tests |
| 8 | `/tracking` authentication, private/shipment rooms, acknowledgements, limits, disconnects, exact post-commit events | Socket authentication/scope/order/silence/reconnect/recovery tests |
| 9 | Admin user/audit views and overview/shipment/courier analytics | Filter/privacy, interval/timezone/DST/reference-model tests |
| 10 | Local canonical QR PNG and audited local resolution | Encode/decode round trip, malformed/no-fetch/no-redirect/scope tests |
| 11 | Uniform public lookup, exact redaction, rolling limit, cache/ETag, optional delayed approximation | Exact-key, 404 equality, admission, conditional cache, rounding/privacy tests |
| 12 | Disabled short-circuit, scoped context, bounded no-redirect Ollama adapter, advisory output/audit | Startup-independence, scope-before-call, injection, timeout/failure/non-AI tests |
| 13 | Swagger UI, generated OpenAPI, route parity, Socket.IO extension, safe examples | Schema/reference/operation-ID/security/path-method comparison tests |
| 14 | Unit/property/integration/E2E/socket/security suites, deterministic generators, fault/network controls, coverage | `test`, `test:cov`, `test:e2e` all one-run status 0 with thresholds |
| 15 | README, Dockerfile, Compose, `.env.example`, final scripts and production operations | Ordered final command/DB/OpenAPI/image/Compose/Ollama-independence/workspace validations |

## 25. Requirement-to-Design Traceability

| Requirement area | Primary design sections |
|---|---|
| 1.x foundation/config/envelopes/health | 3–9, 23 |
| 2.x schema/constraints/migrations/seed | 11 |
| 3.x authentication/refresh/RBAC/security | 9–10, 18, 22 |
| 4.x users/customers/couriers | 4, 7, 10, 22 |
| 5.x shipments/tracking/lifecycle | 7–8, 12 |
| 6.x events/notifications/audit/atomicity | 12–13 |
| 7.x assignment/location | 13 |
| 8.x Socket.IO | 12.6, 14 |
| 9.x admin/analytics | 16, 22 |
| 10.x QR | 15.3 |
| 11.x public tracking/location | 15.1–15.2 |
| 12.x Ollama | 17 |
| 13.x Swagger/OpenAPI | 19 |
| 14.x tests/properties/security | 20–21 |
| 15.x scripts/containers/README/final validation | 23–24 |

## 26. Final Design Invariants

1. No successful domain event is emitted before its transaction commits.
2. Persisted REST resources are the authoritative recovery source.
3. Every protected operation checks active user, exact token version, role, and resource scope.
4. Every shipment mutation uses conditional optimistic versioning.
5. Every shipment event producer uses the same contiguous sequence lock.
6. Every externally visible object is created by an explicit allowlist mapper.
7. Public and AI paths never receive exact/private fields in their selected input.
8. Disabled or unavailable Ollama cannot affect startup, health, or non-AI work.
9. Version 1 requires no Redis or paid/external notification/QR/AI provider.
10. All implementation and deployment artifacts remain in `Backend`; `Frontend` remains untouched.
