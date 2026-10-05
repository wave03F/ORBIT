# ORBIT Backend

A delivery tracking and logistics API: REST plus authenticated real-time
tracking, built as a strict-TypeScript NestJS modular monolith on PostgreSQL.

Every non-AI capability runs with **zero paid API account, zero subscription,
zero model-provider key, and zero per-request paid external service**. The only
optional external component is a locally hosted Ollama model, and the system
operates completely without it.

---

## Contents

- [Architecture](#architecture)
- [Prerequisites](#prerequisites)
- [Quick start](#quick-start)
- [Commands](#commands)
- [Environment variables](#environment-variables)
- [Database, migrations, and seed](#database-migrations-and-seed)
- [Tests and coverage](#tests-and-coverage)
- [API contract](#api-contract)
- [Real-time tracking](#real-time-tracking)
- [QR access](#qr-access)
- [Public tracking](#public-tracking)
- [Notifications](#notifications)
- [Optional AI (Ollama)](#optional-ai-ollama)
- [Docker and Compose](#docker-and-compose)
- [Operations](#operations)

---

## Architecture

One **modular monolith**. A single deployable process hosts independent feature
modules that communicate through explicit providers, never through shared
mutable state:

```
src/
  config/          Environment parsing and validation (fails fast at startup)
  common/          Ports, contracts, guards, interceptors, filters, DTO helpers
  persistence/     PrismaService, TransactionRunner, error translation
  health/          Liveness and readiness
  auth/            Registration, login, refresh rotation, RBAC
  users/           Own-profile reads and updates
  customers/       Customer profiles
  couriers/        Courier profiles and availability
  shipments/       Shipment creation, updates, lifecycle matrix, views
  events/          Delivery events and contiguous sequencing
  notifications/   Persisted in-application notifications
  audit/           Sanitized audit records
  assignments/     Courier assignment and reassignment
  locations/       Exact courier locations (authorized readers only)
  realtime/        Socket.IO /tracking namespace
  admin/           Administrative user and audit reads
  analytics/       Aggregate analytics
  qr/              Local QR generation and controlled resolution
  public-tracking/ Unauthenticated redacted tracking
  ai/              Optional Ollama summary
  docs/            OpenAPI document assembly
```

Cross-cutting rules that hold everywhere:

- **Layered dependencies.** Controllers validate and delegate; services own
  domain rules; the persistence layer owns transactions. A controller never
  touches Prisma directly.
- **Ports and adapters.** Clock, UUID source, secure random source, and rate
  limiter are injected through symbol tokens, so time, identifiers, and
  randomness are deterministic under test.
- **One transaction per mutation.** A use case returns a `CommitPlan`. Real-time
  emissions travel in the plan and are dispatched _only after_ the transaction
  commits, which structurally prevents publishing uncommitted state.
- **Explicit projections.** Every response is built by an explicit mapper with a
  fixed key set. A new database column cannot leak into a response, a public
  view, or a model prompt by accident.

---

## Prerequisites

| Requirement | Pinned version         | Notes                                            |
| ----------- | ---------------------- | ------------------------------------------------ |
| Node.js     | `>=22.0.0 <23.0.0`     | Declared in `package.json` `engines`.            |
| pnpm        | `10.28.0`              | Declared in `package.json` `packageManager`.     |
| PostgreSQL  | 16                     | Local install or the Compose `postgres` service. |
| Docker      | Engine with Compose v2 | Only needed for the container workflow.          |

```bash
node --version     # expect v22.x
pnpm --version     # expect 10.28.0
```

---

## Quick start

### Local, with your own PostgreSQL

```bash
pnpm install --frozen-lockfile
cp .env.example .env            # then edit .env
pnpm prisma:generate
pnpm prisma:migrate:deploy      # or pnpm prisma:migrate:dev while developing
pnpm prisma:seed                # optional demo data
pnpm start:dev
```

The API listens on `http://localhost:${PORT}` (default `3000`).

### Containers

```bash
cp .env.example .env            # then edit .env
pnpm docker:up                  # builds the image and starts api + postgres
pnpm docker:down                # stops and removes containers and network
```

---

## Commands

Every command below is copyable and runs from this `Backend` directory.

```bash
# Dependencies
pnpm install --frozen-lockfile

# Build and run
pnpm build                      # production compile into dist/, no watch
pnpm start                      # run from source, no watch
pnpm start:dev                  # WATCH MODE (development only)
pnpm start:prod                 # run the compiled entry point only

# Quality
pnpm lint                       # check src, test, prisma; modifies nothing
pnpm lint:fix                   # apply ESLint-supported corrections
pnpm format                     # apply Prettier
pnpm format:check               # verify formatting; modifies nothing

# Tests
pnpm test                       # unit + property + integration + Socket.IO, one run
pnpm test:watch                 # WATCH MODE (development only)
pnpm test:cov                   # same suites once, with coverage thresholds
pnpm test:e2e                   # REST end-to-end and OpenAPI contract, one run

# Database
pnpm prisma:generate            # generate the Prisma client
pnpm prisma:migrate:dev         # create and apply a development migration
pnpm prisma:migrate:deploy      # apply committed migrations (no new migration)
pnpm prisma:seed                # idempotent demo seed

# Containers
pnpm docker:up                  # docker compose up -d
pnpm docker:down                # stop and remove containers and network
```

`pnpm start:dev` and `pnpm test:watch` are the **only** watch-mode commands.
Every other script performs exactly one run, leaves no foreground child
process, and returns status `0` only on success.

---

## Environment variables

Copy `.env.example` to `.env`. That file is the authoritative annotated list;
the table below is the same contract in short form.

**Secret handling.** Never commit `.env`. Secrets are read from the environment
only; they are never written into an image layer, a log line, an audit record,
an error response, or the OpenAPI document. Logs redact credentials, tokens,
and contact values. In production, supply secrets through your orchestrator's
secret mechanism rather than a file on disk.

### Application

| Name                                  | Required              | Default                                  | Unit / range                                            | Production expectation                      |
| ------------------------------------- | --------------------- | ---------------------------------------- | ------------------------------------------------------- | ------------------------------------------- |
| `NODE_ENV`                            | optional              | `development`                            | `development` \| `test` \| `production`                 | set `production`                            |
| `PORT`                                | optional              | `3000`                                   | TCP port, 1–65535                                       | set explicitly                              |
| `LOG_LEVEL`                           | optional              | `info`                                   | `fatal`…`trace`                                         | `info` or `warn`                            |
| `SWAGGER_ENABLED`                     | optional              | `true` in development, `false` otherwise | `true` \| `false`                                       | keep `false`                                |
| `DATABASE_URL`                        | **required**          | —                                        | `postgresql://` URL                                     | managed secret                              |
| `DIRECT_URL`                          | optional              | —                                        | `postgresql://` URL                                     | set only behind a transaction-mode pooler   |
| `JWT_ACCESS_SECRET`                   | **required**          | —                                        | ≥32 characters                                          | unique random secret                        |
| `JWT_REFRESH_SECRET`                  | **required**          | —                                        | ≥32 characters, different from the access secret        | unique random secret                        |
| `JWT_ACCESS_TTL_SECONDS`              | optional              | `900`                                    | seconds, 60–3600                                        | short lifetime                              |
| `JWT_REFRESH_TTL_SECONDS`             | optional              | `604800`                                 | seconds, 3600–31536000                                  | per policy                                  |
| `BCRYPT_ROUNDS`                       | optional              | `12`                                     | fixed at 12                                             | leave at 12                                 |
| `CORS_ORIGINS`                        | **required**          | —                                        | comma-separated absolute origins; no wildcard           | exact app origins                           |
| `TRUST_PROXY`                         | optional              | `false`                                  | `true` \| `false`                                       | `true` only behind a trusted TLS terminator |
| `PUBLIC_TRACKING_BASE_URL`            | **required**          | —                                        | absolute URL, no trailing slash, ≤2031 chars normalized | real public host                            |
| `PUBLIC_APPROXIMATE_LOCATION_ENABLED` | optional              | `false`                                  | `true` \| `false`                                       | opt in deliberately                         |
| `PUBLIC_LOCATION_DELAY_MINUTES`       | optional              | `15`                                     | minutes, 15–1440 when enabled                           | per privacy policy                          |
| `PUBLIC_LOCATION_DECIMAL_PLACES`      | optional              | `2`                                      | places, 0–2 when enabled                                | lowest acceptable                           |
| `OLLAMA_ENABLED`                      | optional              | `false`                                  | `true` \| `false`                                       | `false` unless needed                       |
| `OLLAMA_BASE_URL`                     | required when enabled | —                                        | absolute URL                                            | private network only                        |
| `OLLAMA_MODEL`                        | required when enabled | —                                        | 1–100 chars                                             | pinned model tag                            |
| `OLLAMA_TIMEOUT_MS`                   | optional              | `5000`                                   | ms, 100–120000                                          | keep bounded                                |
| `SEED_ADMIN_EMAIL`                    | optional              | `admin@orbit.local`                      | email                                                   | do not seed production                      |
| `SEED_ADMIN_PASSWORD`                 | required to seed      | —                                        | Strong_Password rules                                   | do not seed production                      |

Invalid configuration is rejected **before any listener binds**: startup prints
the offending variable name without its value and exits non-zero.

### Compose only

| Name                | Required     | Default | Unit / range                                 |
| ------------------- | ------------ | ------- | -------------------------------------------- |
| `POSTGRES_DB`       | **required** | —       | database name                                |
| `POSTGRES_USER`     | **required** | —       | role name                                    |
| `POSTGRES_PASSWORD` | **required** | —       | characters                                   |
| `POSTGRES_PORT`     | optional     | `5432`  | TCP port, 1–65535, bound to `127.0.0.1` only |

Under Compose the `api` service assembles `DATABASE_URL` at run time from
`POSTGRES_USER`, `POSTGRES_PASSWORD`, `POSTGRES_DB`, host `postgres`, and port
`5432`. Do **not** set `DATABASE_URL` yourself for the Compose workflow.

---

## Database, migrations, and seed

### Setup

```bash
pnpm prisma:generate            # client from prisma/schema.prisma
pnpm prisma:migrate:deploy      # apply committed migrations in order
```

Use `pnpm prisma:migrate:dev` only while developing schema changes; it creates a
new migration. `pnpm prisma:migrate:deploy` never creates one and is what the
container runs at startup.

Schema invariants live in the database, not only in application code: named
`CHECK` constraints, a partial unique index that permits at most one active
assignment per shipment, and constraint triggers that keep the current courier
equal to the active assignment.

### Demo seed

```bash
SEED_ADMIN_PASSWORD='<your-local-password>' pnpm prisma:seed
```

The seed is **idempotent**: running it twice preserves identifiers, row counts,
password hashes, relationships, and timestamps. It creates:

| Demo user | Email                                                       | Password                   |
| --------- | ----------------------------------------------------------- | -------------------------- |
| ADMIN     | configured `SEED_ADMIN_EMAIL` (default `admin@orbit.local`) | your `SEED_ADMIN_PASSWORD` |
| CUSTOMER  | `customer@orbit.local`                                      | your `SEED_ADMIN_PASSWORD` |
| COURIER   | `courier@orbit.local`                                       | your `SEED_ADMIN_PASSWORD` |

- Demo courier employee code: `ORB-C-DEMO01`
- Demo shipment tracking number: `ORB-DEMO00000001`

No default plaintext password is published or embedded: all three demo users
use the password **you** supply. **Use demo credentials only outside
production.**

---

## Tests and coverage

| Command         | Scope                                                       |
| --------------- | ----------------------------------------------------------- |
| `pnpm test`     | unit, property, PostgreSQL integration, Socket.IO, security |
| `pnpm test:cov` | the same suites once, enforcing coverage thresholds         |
| `pnpm test:e2e` | REST end-to-end (Supertest) and OpenAPI contract            |

Coverage thresholds, enforced over **all** non-generated application source:

| Metric     | Minimum |
| ---------- | ------- |
| Statements | 80%     |
| Lines      | 80%     |
| Functions  | 80%     |
| Branches   | 75%     |

Only test files, the generated Prisma client, migrations, generated OpenAPI
output, and compiled output are outside the measured scope.

Database-backed suites need a disposable PostgreSQL 16 database:

```bash
export NODE_ENV=test
export DATABASE_URL='postgresql://orbit:orbit@localhost:5544/orbit_test'
export JWT_ACCESS_SECRET='test-access-secret-value-32-plus-characters'
export JWT_REFRESH_SECRET='test-refresh-secret-value-32-plus-characters'
export CORS_ORIGINS='http://localhost:3000'
export PUBLIC_TRACKING_BASE_URL='https://track.orbit.test'
pnpm test
```

Determinism: clocks, UUIDs, and randomness are injected, rate-limit state is
reset before each independently executable test, and generated-input tests run
at least 100 cases per property and report the random seed with the minimized
failing input when one fails.

---

## API contract

- **API root:** `/api/v1`
- **Swagger UI:** `/api/docs` (outside the versioned root)
- **OpenAPI JSON:** `/api/v1/openapi.json`

Both documentation paths return `404` with an error envelope when
`SWAGGER_ENABLED` is false.

### Envelopes

Success:

```json
{ "success": true, "data": {}, "meta": { "requestId": "…", "timestamp": "…" } }
```

Failure:

```json
{
  "success": false,
  "error": { "code": "VALIDATION_ERROR", "message": "…" },
  "meta": { "requestId": "…", "timestamp": "…", "path": "…", "method": "…" }
}
```

Collections add `meta.pagination` with `page`, `limit`, `total`, `totalPages`.

### Stable error codes

`VALIDATION_ERROR`, `AUTHENTICATION_REQUIRED`, `INVALID_CREDENTIALS`,
`INVALID_TOKEN`, `TOKEN_EXPIRED`, `FORBIDDEN`, `RESOURCE_NOT_FOUND`,
`EMAIL_ALREADY_EXISTS`, `VERSION_CONFLICT`, `ASSIGNMENT_CONFLICT`,
`STALE_LOCATION`, `INVALID_TRANSITION`, `RATE_LIMITED`, `PAYLOAD_TOO_LARGE`,
`UNSUPPORTED_MEDIA_TYPE`, `FEATURE_DISABLED`, `AI_UNAVAILABLE`,
`DEPENDENCY_UNAVAILABLE`, `INTERNAL_ERROR`.

### Authentication flow

1. `POST /api/v1/auth/register` or `POST /api/v1/auth/login` returns an access
   token and a refresh token.
2. Send `Authorization: Bearer <access token>` on protected routes.
3. `POST /api/v1/auth/refresh` **rotates** the refresh token. Exactly one
   concurrent rotation wins. Replaying a consumed token is treated as reuse and
   **revokes the entire token family**.
4. `POST /api/v1/auth/logout` revokes one token and is idempotent.
   `POST /api/v1/auth/logout-all` revokes every session and increments the token
   version, which invalidates outstanding access tokens and disconnects that
   user's sockets.

Access tokens expire after `JWT_ACCESS_TTL_SECONDS` (default 15 minutes);
refresh tokens after `JWT_REFRESH_TTL_SECONDS` (default 7 days). Passwords are
hashed with bcrypt cost 12, and login compares with equalized work so an
unknown email and a wrong password are indistinguishable.

In production, credentialed requests require HTTPS. Behind a TLS terminator,
set `TRUST_PROXY=true` and have the proxy send `X-Forwarded-Proto`. The header
is believed **only** when `TRUST_PROXY` is true: on a directly exposed listener
it is client-supplied, so trusting it would let a plain-HTTP caller claim HTTPS
and bypass the rejection. The same setting makes per-client-IP rate limits key
on the real client address rather than collapsing onto the proxy address.

### Roles and resource scope

| Role       | Scope                                                       |
| ---------- | ----------------------------------------------------------- |
| `CUSTOMER` | own profile and own shipments                               |
| `COURIER`  | own profile, assigned shipments, own assignments            |
| `ADMIN`    | all users, shipments, assignments, audit records, analytics |

A resource outside the caller's scope returns a deliberately **non-disclosing
`404 RESOURCE_NOT_FOUND`**, never `403`, so existence is never revealed. A role
mismatch at the endpoint level returns `403 FORBIDDEN` before any lookup.

### Lifecycle transition matrix

| From               | To                 | Who                        |
| ------------------ | ------------------ | -------------------------- |
| `CREATED`          | `CONFIRMED`        | owner or ADMIN             |
| `CREATED`          | `CANCELLED`        | owner or ADMIN             |
| `CONFIRMED`        | `ASSIGNED`         | ADMIN (through assignment) |
| `CONFIRMED`        | `CANCELLED`        | owner or ADMIN             |
| `ASSIGNED`         | `PICKED_UP`        | assigned courier or ADMIN  |
| `ASSIGNED`         | `CANCELLED`        | ADMIN                      |
| `PICKED_UP`        | `IN_TRANSIT`       | assigned courier or ADMIN  |
| `IN_TRANSIT`       | `OUT_FOR_DELIVERY` | assigned courier or ADMIN  |
| `OUT_FOR_DELIVERY` | `DELIVERED`        | assigned courier or ADMIN  |
| `OUT_FOR_DELIVERY` | `DELIVERY_FAILED`  | assigned courier or ADMIN  |
| `DELIVERY_FAILED`  | `OUT_FOR_DELIVERY` | ADMIN (reattempt)          |
| `DELIVERY_FAILED`  | `RETURNED`         | ADMIN                      |

`DELIVERED`, `CANCELLED`, and `RETURNED` are terminal. Anything outside the
matrix returns `422 INVALID_TRANSITION`. Conditional fields are validated
first: a cancellation requires `reasonCode`, a failed delivery requires
`reasonCode`, and `DELIVERED` requires `deliveredTo`.

### Collections

Every collection accepts `page` (≥1) and `limit` (1–100) plus an allowlisted
`sortBy` and `sortOrder` (`asc` | `desc`). Filters are intersected. Ordering is
deterministic through an id tie-break, so paging visits each record once. An
unknown query property, sort field, or filter value returns
`400 VALIDATION_ERROR`.

### Optimistic concurrency

Shipment mutations carry the observed `version`. A stale value returns
`409 VERSION_CONFLICT` and performs no write. At most one competing mutation
commits per version; losers leave no event, notification, or emission.

### Rate limits

| Scope                   | Limit                       |
| ----------------------- | --------------------------- |
| Authenticated default   | 300 per 300 s per user      |
| Unauthenticated default | 100 per 300 s per source IP |
| Login failures          | 5 per 300 s per identity    |
| Public tracking         | 60 per 300 s per source IP  |
| AI summary              | 10 per 300 s per user       |
| Courier location        | 1 per second per assignment |

A rejection returns `429 RATE_LIMITED` with `Retry-After` in whole seconds
(minimum 1, maximum 300).

---

## Real-time tracking

Namespace: **`/tracking`** (Socket.IO 4.x).

**Connection authentication.** Supply the access token in the handshake auth
payload as `accessToken`. No query parameter, cookie, or header is read. A
rejected handshake emits `connect_error` whose `data.code` is one of
`MISSING_TOKEN`, `INVALID_TOKEN`, `TOKEN_EXPIRED`, `USER_INACTIVE`,
`TOKEN_REVOKED`.

```js
import { io } from 'socket.io-client';
const socket = io('http://localhost:3000/tracking', {
  auth: { accessToken: '<access token>' },
});
socket.emit('tracking:subscribe', { shipmentId: '<uuid>' }, (ack) => {
  // { ok: true, shipmentId } or { ok: false, code, message }
});
```

**Client events.** `tracking:subscribe` and `tracking:unsubscribe`. The payload
allowlist is exactly `{ shipmentId }`; any additional property is rejected.
Acknowledgements are `{ ok: true, shipmentId }` or
`{ ok: false, code, message }`. Unsubscribing from a room you do not occupy is
acknowledged successfully and is idempotent.

**Server events.** `shipment:status-updated`, `shipment:assignment-updated`,
`shipment:location-updated`, `notification:created`.

**Room authorization.** Each socket joins `user:{userId}` automatically. A
`shipment:{shipmentId}` room admits only the owner, the courier on the active
assignment, or an ADMIN. Losing scope evicts the socket from the room.

**Limits.** 50 shipment rooms per socket; 20 subscription operations per rolling
60 seconds.

**Disconnection.** Token expiry (within 30 seconds), user deactivation, a token
version increment from logout-all or a password change, or a client disconnect.

**Commit ordering and no implicit replay.** Events are dispatched only after the
originating transaction commits, in commit order. There is **no implicit replay
or backlog**: a client that misses an event must recover authoritative state
from REST:

- `GET /api/v1/shipments/{shipmentId}`
- `GET /api/v1/shipments/{shipmentId}/events`
- `GET /api/v1/shipments/{shipmentId}/location`
- `GET /api/v1/notifications`

No lifecycle, assignment, location, profile, notification-read, audit, or QR
mutation is ever accepted over Socket.IO.

---

## QR access

`GET /api/v1/shipments/{shipmentId}/qr` returns `image/png` with
`Cache-Control: private, no-store` for the owner, the courier on the active
assignment, or an ADMIN.

The encoded payload is exactly the normalized `PUBLIC_TRACKING_BASE_URL`, one
`/`, and the tracking number — at most 2048 characters. It contains no internal
identifier, name, phone number, email address, full address, coordinate, status,
package value, or token. Generation is in-process: zero DNS lookups, zero HTTP
requests, zero redirects, zero external QR providers, and zero database writes.

`POST /api/v1/qr/resolve` accepts `{ "payload": string }` from an ADMIN or the
courier on the active assignment; a CUSTOMER receives `403 FORBIDDEN` before the
payload is parsed. The payload is compared **byte for byte** against the
canonical form, so a foreign origin, altered path, case difference, percent
encoding, query, fragment, or trailing character returns
`400 VALIDATION_ERROR` with no shipment query. Resolution is entirely local and
never returns a `3xx`. Exactly one sanitized audit record is written, and the
supplied payload is never stored.

---

## Public tracking

`GET /api/v1/public/tracking/{trackingNumber}` needs no token.

**Safe-field allowlist.** Exactly `trackingNumber`, `status`, `serviceLevel`,
`origin`, `destination`, `estimatedDeliveryAt`, `deliveredAt`, `lastUpdatedAt`,
`events`, and optional `courierLocation`. `origin` and `destination` carry only
`city`, `stateOrProvince`, `countryCode`. Each event carries only `type`,
`toStatus`, `description`, `locationText`, `occurredAt`. Internal identifiers,
event sequence, `fromStatus`, reason codes, visibility, actor identity, names,
phone numbers, email addresses, street lines, postal codes, instructions,
package values, and exact coordinates are all excluded.

**Uniform not-found.** A malformed and an unknown tracking number both return
the identical response, with `Cache-Control: no-store` and no `ETag`:

```json
{ "code": "RESOURCE_NOT_FOUND", "message": "Tracking resource not found" }
```

**Rate limit.** 60 requests per 300 seconds per source IP, evaluated _before_
format validation, lookup, and conditional handling. A `200`, `304`, or `404`
each counts once; a rejected request is excluded from the window.

**Cache and ETag.** A success carries `Cache-Control: public, max-age=30` and a
quoted strong `ETag` derived only from the projection — including null values,
event order, and whether `courierLocation` is present. An `If-None-Match` that
contains the current validator as a complete comma-separated member, or `*`,
returns `304` with zero body bytes.

**Optional approximate location.** Enabled with
`PUBLIC_APPROXIMATE_LOCATION_ENABLED=true`. The published point is the newest
record of the **current active assignment** that is at least
`PUBLIC_LOCATION_DELAY_MINUTES` old (minimum 15), rounded to
`PUBLIC_LOCATION_DECIMAL_PLACES` (0–2) with exact halves rounded **away from
zero** and negative zero serialized as zero. Only rounded `latitude`, rounded
`longitude`, and the source `recordedAt` are exposed. The property is omitted
entirely when the feature is disabled, the status is outside
`ASSIGNED`/`PICKED_UP`/`IN_TRANSIT`/`OUT_FOR_DELIVERY`, there is no active
assignment, or no record is old enough. Stored coordinates are never modified.

---

## Notifications

**Persisted in-application notifications are the only notification channel in
version 1.** They are read through `GET /api/v1/notifications`,
`GET /api/v1/notifications/unread-count`,
`PATCH /api/v1/notifications/read-all`, and
`PATCH /api/v1/notifications/{notificationId}/read`, and delivered in real time
as `notification:created`.

ORBIT sends **zero email, zero SMS, zero mobile push, zero web push, and zero
request to any external notification provider.** No provider account or API key
is required or supported.

Notifications are created in the same transaction as the change that caused
them, keyed deterministically per event, recipient, and type, so a replay or a
concurrent attempt converges on exactly one row.

---

## Optional AI (Ollama)

Disabled by default. `POST /api/v1/ai/shipments/{shipmentId}/summary`.

**Enablement.** Set `OLLAMA_ENABLED=true`, `OLLAMA_BASE_URL`, and
`OLLAMA_MODEL`. With the optional Compose profile,
`OLLAMA_BASE_URL=http://ollama:11434`.

**Startup and health independence.** Ollama is never contacted during startup,
liveness, readiness, migration, seed, or shutdown. If it is absent, unreachable,
or slow, startup still completes, liveness and database-backed readiness still
pass, and every non-AI operation still works. While disabled the endpoint
returns `404 FEATURE_DISABLED` with `Cache-Control: no-store` _before_ any
shipment query, audit write, or outbound request.

**Authorization and context allowlist.** Role and resource scope are authorized
_before_ any context is built. Model context is exactly `status`,
`serviceLevel`, `origin` and `destination` limited to
`city`/`stateOrProvince`/`countryCode`, nullable `estimatedDeliveryAt`, and
`events` ordered by sequence with only `type`, `toStatus`, `description`,
`locationText`, `occurredAt`. An owner sees public events only; an ADMIN or
assigned courier also sees internal events. Tracking number, internal
identifiers, event sequence, `fromStatus`, reason codes, actor identity, names,
contact values, addresses, package values, coordinates, assignment data,
notification data, audit state, credentials, and tokens are all excluded.

**Prompt-injection boundary.** Shipment data, event text, and the question are
treated as **untrusted data**. They cannot widen the context allowlist, change
role or resource scope, authorize an operation, alter the response contract, or
disclose an excluded field. No application tool is exposed to the model, and no
URL supplied by shipment or question text is ever contacted.

**Request body.** Exactly `{}` or exactly `{ "question": string }` with 1–500
characters after trimming.

**Limit, timeout, and failure.** 10 requests per 300 seconds per user. At most
one outbound request per admitted request, with no redirect following and no
retry, aborted at `OLLAMA_TIMEOUT_MS`. Success returns `200` with exactly
`answer`, `generatedAt`, and `model`. Any failure — unreachable host, transport
error, redirect, timeout, non-success status, malformed JSON, or an unacceptable
answer — returns `503 AI_UNAVAILABLE`.

**Audit and advisory output.** Both outcomes commit exactly one sanitized audit
record _before_ responding, carrying no prompt, context, answer, endpoint
detail, credential, or PII. If the audit write fails, the response is
`500 INTERNAL_ERROR` and no answer is returned. The answer is advisory plain
text: it is never persisted and never affects lifecycle truth, delivery events,
notifications, analytics, the public view, or Socket.IO events.

---

## Docker and Compose

### Image

A multi-stage `Dockerfile`:

1. **build** — pinned Node 22 and pnpm `10.28.0`, `pnpm install
--frozen-lockfile`, `pnpm prisma:generate`, `pnpm build`.
2. **deps** — production dependencies plus the generated Prisma client.
3. **runtime** — compiled output, production dependencies, the committed Prisma
   schema and migrations, runtime package metadata, and the entry point.

The final image runs as the named non-root user **`orbit` (uid 10001)** and
contains no TypeScript sources, test files, coverage output, source-control
metadata, or local environment file.

```bash
docker build --file Dockerfile --tag orbit-backend:validation .
```

### Compose

Default services are exactly **`api`** and **`postgres`**, on one project
network with one named volume `orbit-postgres-data`.

```bash
pnpm docker:up            # detached
pnpm docker:down          # removes containers and network, KEEPS the volume
```

- PostgreSQL 16, with `POSTGRES_DB`/`POSTGRES_USER`/`POSTGRES_PASSWORD` read
  from the environment. No credential value is committed.
- The development database port is published on **`127.0.0.1:${POSTGRES_PORT}`**
  only, never on every interface.
- `api` waits for the `postgres` health check, then runs
  `pnpm prisma:migrate:deploy` **to completion**. On success the startup shell is
  replaced by the application process; on failure the container exits non-zero,
  starts no listener, and exposes no ready state. The same ordering holds after
  every restart.
- Both services use `restart: unless-stopped`.

Optional local model host:

```bash
docker compose --profile ollama up -d
```

The `ollama` service joins the project network, and nothing depends on it, so
`api` startup, liveness, readiness, and restart ordering are unchanged. Without
the profile, `api` and `postgres` start with `OLLAMA_ENABLED=false` and provide
every non-AI capability.

### Managed PostgreSQL behind a connection pooler

Some managed providers (Supabase among them) put a **transaction-mode** pooler
in front of PostgreSQL. The application works fine through it — every advisory
lock it takes is `pg_advisory_xact_lock` inside a transaction, which a
transaction-mode pooler can hold. `prisma migrate deploy` does **not**: it takes
a _session-level_ advisory lock, so it hangs or fails against that pooler.

Set `DIRECT_URL` to a direct or **session-mode** endpoint. The container entry
point then runs migrations against `DIRECT_URL` while the application keeps
using `DATABASE_URL` for its pooled runtime traffic. Leave `DIRECT_URL` empty
for a plain PostgreSQL instance or the Compose stack.

To run a migration by hand against such a provider:

```bash
DATABASE_URL="$DIRECT_URL" pnpm prisma:migrate:deploy
```

### Deploying to Render with Supabase (free tiers)

`render.yaml` at the repository root is a ready Blueprint. Fill the `sync: false`
values in the Render dashboard.

Connection strings, from the Supabase dashboard:

| Purpose                   | Supabase endpoint                         | Port |
| ------------------------- | ----------------------------------------- | ---- |
| `DATABASE_URL` (runtime)  | Transaction pooler, add `?pgbouncer=true` | 6543 |
| `DIRECT_URL` (migrations) | **Session** pooler                        | 5432 |

Do not use Supabase's _direct_ connection from Render: that endpoint is
IPv6-only on the free plan and Render egresses over IPv4, so it is unreachable.
`?pgbouncer=true` tells Prisma to stop using prepared statements, which a
transaction-mode pooler cannot reuse between checkouts.

Set `TRUST_PROXY=true`. Render terminates TLS and forwards the original
protocol; without this, the production HTTPS requirement rejects every
credentialed request.

Free-tier consequences worth planning around:

- **Spin-down.** The service sleeps after 15 minutes without inbound traffic and
  takes about a minute to wake. Migrations re-run on each wake and are a no-op
  once applied.
- **0.1 CPU.** Password hashing is fixed at bcrypt cost 12 by the specification
  and cannot be lowered, so registration and login are markedly slower here than
  on a dedicated CPU.
- **Supabase pausing.** A free project pauses after 7 days without database
  activity. Schedule a periodic request to `/api/v1/health/ready`, which makes a
  real database round trip. `/api/v1/health` does not touch the database and
  will not keep the project awake.
- **PostgreSQL version.** This project targets PostgreSQL 16. Supabase
  provisions its own version; check it in the dashboard and treat any difference
  as a deviation to record. The committed migrations use `pgcrypto`, enums,
  partial unique indexes, and constraint triggers, all of which work on 15
  through 17.

### Production startup

```bash
pnpm install --frozen-lockfile
pnpm prisma:generate
pnpm build
pnpm prisma:migrate:deploy
pnpm start:prod
```

`pnpm start:prod` runs only the compiled entry point: no TypeScript
compilation, no watch mode. It returns non-zero if the compiled entry point is
missing or startup fails.

---

## Operations

### Health

| Endpoint                   | Meaning                                                                                |
| -------------------------- | -------------------------------------------------------------------------------------- |
| `GET /api/v1/health`       | **Liveness.** Process is up. Touches no dependency.                                    |
| `GET /api/v1/health/ready` | **Readiness.** Database connectivity verified; `503 DEPENDENCY_UNAVAILABLE` otherwise. |

Neither probe contacts Ollama.

**Container health check.** Readiness is polled every **10 s** with a **3 s**
timeout, **5** consecutive-failure retries, and a **30 s** start period. A
non-200, a timeout, or a transport failure for five consecutive checks after the
start period marks the container unhealthy without exposing response content.

### Graceful shutdown

On `SIGTERM` or `SIGINT` the server stops accepting new connections, allows
in-flight requests up to **30 seconds** to finish, closes Socket.IO sessions and
the database pool, and exits **0**. A hard stop follows at 35 seconds. The Node
process is PID 1 in the container, so signals reach it directly.

### Logging

Structured JSON through Pino: one line per event with level, timestamp, request
id, route, and user id where applicable. Credentials, tokens, password hashes,
token hashes, contact values, and exact coordinates are **redacted**. Error
responses carry a request id so a report can be correlated with logs without
exposing internals.

### Retention

| Data              | Retention                                                                     |
| ----------------- | ----------------------------------------------------------------------------- |
| Courier locations | 90 days, then removed by maintenance; the audit record carries no coordinates |
| Refresh tokens    | removed after expiry or revocation by retention maintenance                   |
| Audit records     | retained; the administrative projection excludes source IP and user agent     |

### Backup and rollback

**Persistent volume backup.** All durable state lives in PostgreSQL
(`orbit-postgres-data` under Compose). Back it up with `pg_dump` or a volume
snapshot on your own schedule, verify restores periodically, and note that
`pnpm docker:down` deliberately preserves the volume — only `docker compose down
-v` destroys it.

**Migration rollback.** Migrations are forward-only and ordered; there is no
down-migration. To revert a schema change, restore the database from a backup
taken before the migration, or author a new forward migration that reverses it.
Apply migrations to a staging copy first. Some changes (dropping a column,
tightening a constraint) are not reversible without data loss, so take a backup
immediately before `pnpm prisma:migrate:deploy` in production.

**Application rollback.** Images are immutable, so rolling back the application
means deploying the previous image tag. Because the entry point runs
`prisma migrate deploy` on every start, an older image must remain compatible
with the already-applied schema: deploy additive migrations ahead of the code
that needs them, and keep one release of backward compatibility so the previous
image can start against the current schema. If a rollback requires an older
schema, restore the database from backup as well.
