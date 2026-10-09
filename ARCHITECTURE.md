# ORBIT Delivery — Architecture Diagrams

Real-time shipment-tracking platform. Three roles (Customer / Courier / Admin) plus
public tracking, built on a **NestJS** REST + Socket.IO backend and a **Next.js (App Router)**
frontend.

All diagrams below use [Mermaid](https://mermaid.js.org/) and render natively on
GitHub, GitLab, and most Markdown viewers — no external images required.

- **Backend:** NestJS, Prisma (PostgreSQL), Socket.IO, Ollama (self-hosted LLM)
- **Frontend:** Next.js App Router, TanStack Query, Socket.IO client
- **Database:** PostgreSQL (durable consistency boundary)

> Tip: to preview any diagram before committing, paste its code block into
> [mermaid.live](https://mermaid.live).

---

## Database Schema (ER Diagram)

The schema is derived directly from `Backend/prisma/schema.prisma`. It models identity
and profiles (`User` → `Customer` / `Courier`), the shipment lifecycle
(`Shipment`, `Address`, `DeliveryEvent`, `Assignment`), real-time tracking
(`CourierLocation`), and cross-cutting concerns (`RefreshToken`, `Notification`, `Audit`).

Key points captured below:

- `User` has an **optional one-to-one** to exactly one of `Customer` **or** `Courier`
  (role-dependent profile).
- A `Shipment` belongs to one `Customer` and optionally points to its
  **current** `Courier`; the full assignment history lives in `Assignment`.
- `Address` is split by `kind` (PICKUP / DELIVERY) — one row per kind per shipment
  (`@@unique([shipmentId, kind])`).
- `RefreshToken` is a **self-referencing** chain (`replacedBy` / `replaces`) that
  supports rotation and reuse detection.
- `Assignment` references `User` **twice** (who assigned it, who ended it).

```mermaid
erDiagram
    User ||--o| Customer : "is profiled as"
    User ||--o| Courier : "is profiled as"
    User ||--o{ RefreshToken : "owns"
    User ||--o{ Notification : "receives"
    User ||--o{ DeliveryEvent : "acts on"
    User ||--o{ Assignment : "assigned by"
    User ||--o{ Assignment : "ended by"
    User ||--o{ Audit : "acts on"

    Customer ||--o{ Shipment : "places"
    Courier ||--o{ Shipment : "currently carries"
    Courier ||--o{ Assignment : "is assigned"
    Courier ||--o{ CourierLocation : "reports"

    Shipment ||--o{ Address : "has"
    Shipment ||--o{ DeliveryEvent : "logs"
    Shipment ||--o{ Assignment : "assigned via"
    Shipment ||--o{ CourierLocation : "tracked by"
    Shipment ||--o{ Notification : "triggers"

    Assignment ||--o{ CourierLocation : "scoped to"
    DeliveryEvent ||--o{ Notification : "notifies via"
    RefreshToken ||--o| RefreshToken : "replaced by"

    User {
        uuid id PK
        varchar email UK
        varchar password_hash
        varchar first_name
        varchar last_name
        varchar phone UK
        Role role "CUSTOMER|COURIER|ADMIN"
        boolean is_active
        int token_version
        timestamptz last_login_at
    }

    Customer {
        uuid id PK
        uuid user_id FK,UK
        varchar company_name
    }

    Courier {
        uuid id PK
        uuid user_id FK,UK
        varchar employee_code UK
        VehicleType vehicle_type "BICYCLE|MOTORCYCLE|CAR|VAN|TRUCK"
        varchar vehicle_plate
        boolean is_available
    }

    Shipment {
        uuid id PK
        varchar tracking_number UK
        uuid customer_id FK
        uuid current_courier_id FK "nullable"
        ShipmentStatus status "CREATED..RETURNED"
        ServiceLevel service_level "STANDARD|EXPRESS|SAME_DAY"
        varchar description
        int weight_grams
        int declared_value_cents
        char currency
        int version "optimistic lock"
        timestamptz estimated_delivery_at
    }

    Address {
        uuid id PK
        uuid shipment_id FK
        AddressKind kind "PICKUP|DELIVERY"
        varchar contact_name
        varchar contact_phone
        varchar line1
        varchar city
        varchar postal_code
        char country_code
    }

    RefreshToken {
        uuid id PK
        uuid user_id FK
        uuid family_id
        uuid jti UK
        char token_hash UK
        timestamptz expires_at
        timestamptz revoked_at
        uuid replaced_by_token_id FK "self"
        timestamptz reuse_detected_at
    }

    DeliveryEvent {
        uuid id PK
        uuid shipment_id FK
        int sequence "unique per shipment"
        DeliveryEventType type
        ShipmentStatus from_status
        ShipmentStatus to_status
        EventVisibility visibility "PUBLIC|INTERNAL"
        uuid actor_user_id FK "nullable"
        timestamptz occurred_at
    }

    Assignment {
        uuid id PK
        uuid shipment_id FK
        uuid courier_id FK
        uuid assigned_by_user_id FK
        uuid ended_by_user_id FK "nullable"
        timestamptz assigned_at
        timestamptz ended_at
        AssignmentEndReason end_reason "nullable"
    }

    CourierLocation {
        uuid id PK
        uuid shipment_id FK
        uuid courier_id FK
        uuid assignment_id FK
        decimal latitude
        decimal longitude
        decimal accuracy_meters
        timestamptz recorded_at
    }

    Notification {
        uuid id PK
        uuid user_id FK
        uuid shipment_id FK "nullable"
        uuid delivery_event_id FK "nullable"
        NotificationType type
        varchar title
        varchar deduplication_key UK
        timestamptz read_at
    }

    Audit {
        uuid id PK
        uuid actor_user_id FK "nullable"
        varchar action
        varchar entity_type
        varchar entity_id
        varchar request_id
        json before_state
        json after_state
    }
```

> **Enums** (defined in Prisma): `Role`, `VehicleType`, `ShipmentStatus`,
> `ServiceLevel`, `AddressKind`, `DeliveryEventType`, `EventVisibility`,
> `NotificationType`, `AssignmentEndReason`.

---

## System Flow (Sequence Diagrams)

The flows below reflect the real request paths in the codebase: REST endpoints under
`/api/v1/*`, the Socket.IO gateway (`tracking:subscribe` / room-based emits), and the
self-hosted Ollama LLM used for shipment summaries.

### Login & Token Refresh Flow

Login returns an access token (held **in memory** on the client) and sets an HTTP-only
refresh cookie. When a request returns `401`, the client performs a **single-flight**
refresh and retries the original request exactly once.

```mermaid
sequenceDiagram
    actor User
    participant FE as Frontend (Next.js)
    participant API as Backend (NestJS)
    participant DB as PostgreSQL

    User->>FE: Enter email + password
    FE->>API: POST /api/v1/auth/login
    API->>DB: SELECT user by email
    DB-->>API: user row (password_hash)
    API->>API: Verify password (argon2) + check is_active

    alt Valid credentials
        API->>DB: INSERT refresh_token (rotating family)
        API-->>FE: 200 { accessToken } + Set-Cookie refresh
        Note over FE: Access token kept in memory only
        FE-->>User: Redirect to dashboard
    else Invalid credentials
        API-->>FE: 401 INVALID_CREDENTIALS
        FE-->>User: Show error, stay on login
    end

    Note over FE,API: Later — access token expires

    FE->>API: GET /api/v1/... (expired token)
    API-->>FE: 401 TOKEN_EXPIRED
    Note over FE: Single-flight refresh (one in-flight call shared)
    FE->>API: POST /api/v1/auth/refresh (cookie)
    API->>DB: Validate + rotate refresh token

    alt Refresh valid
        API-->>FE: 200 { accessToken } (new cookie)
        FE->>API: Retry original request (new token)
        API-->>FE: 200 data
    else Reuse / revoked
        API->>DB: Revoke token family (reuse detected)
        API-->>FE: 401 — force logout
        FE-->>User: Redirect to login
    end
```

### Create Shipment Flow (Customer)

A customer creates a shipment with pickup + delivery addresses. The backend generates a
tracking number, writes the shipment and its initial `DeliveryEvent` in a transaction,
and the frontend invalidates its cached shipment list.

```mermaid
sequenceDiagram
    actor Customer
    participant FE as Frontend (Next.js)
    participant API as Backend (NestJS)
    participant DB as PostgreSQL

    Customer->>FE: Fill shipment form (package + 2 addresses)
    FE->>FE: Zod validation (client-side)
    FE->>API: POST /api/v1/shipments (Bearer token)
    API->>API: Guard (role=CUSTOMER) + DTO validation

    alt Valid request
        API->>DB: BEGIN TX
        API->>DB: INSERT shipment (status=CREATED, gen tracking_number)
        API->>DB: INSERT addresses (PICKUP + DELIVERY)
        API->>DB: INSERT delivery_event (sequence=1)
        API->>DB: COMMIT
        DB-->>API: shipment row
        API-->>FE: 201 { shipment }
        Note over FE: Invalidate shipments query cache (TanStack Query)
        FE-->>Customer: Navigate to shipment detail
    else Validation error
        API-->>FE: 400 VALIDATION_ERROR (field details)
        FE-->>Customer: Show inline field errors
    end
```

### Assign Courier Flow (Admin + Realtime)

An admin assigns a courier to a shipment. The backend updates state in a transaction and
emits a realtime event to everyone subscribed to that shipment's tracking room.

```mermaid
sequenceDiagram
    actor Admin
    participant FE as Frontend (Admin)
    participant API as Backend (NestJS)
    participant DB as PostgreSQL
    participant WS as Socket.IO Gateway
    actor Customer

    Note over Customer,WS: Customer already subscribed: tracking:subscribe(shipmentId)

    Admin->>FE: Pick courier for shipment
    FE->>API: POST /api/v1/assignments/assign
    API->>API: Guard (role=ADMIN) + validate courier availability

    alt Courier available
        API->>DB: BEGIN TX
        API->>DB: INSERT assignment (assigned_by = admin)
        API->>DB: UPDATE shipment (current_courier_id, status=ASSIGNED)
        API->>DB: INSERT delivery_event (ASSIGNMENT)
        API->>DB: COMMIT
        API->>WS: server.to(room).emit(status update)
        WS-->>Customer: Push status change (live)
        API-->>FE: 200 { assignment }
        FE-->>Admin: Show assigned, refresh list
    else Courier unavailable / conflict
        API-->>FE: 409 ASSIGNMENT_CONFLICT
        FE-->>Admin: Show conflict, revert optimistic UI
    end
```

### Live Courier Tracking Flow

While out for delivery, the courier app streams geolocation points. Each point is
persisted and broadcast to the shipment's room so the customer sees the courier move in
near-real-time.

```mermaid
sequenceDiagram
    actor Courier
    participant CFE as Courier App (FE)
    participant API as Backend (NestJS)
    participant DB as PostgreSQL
    participant WS as Socket.IO Gateway
    actor Customer

    Customer->>WS: tracking:subscribe(shipmentId)
    WS-->>Customer: joined room

    loop Every few seconds while delivering
        Courier->>CFE: Geolocation (lat, lng, accuracy)
        CFE->>API: POST /api/v1/locations
        API->>API: Guard (active assignment on shipment)
        API->>DB: INSERT courier_location
        API->>WS: server.to(room).emit(location update)
        WS-->>Customer: Live courier position
    end

    Note over Customer: Map marker animates along the orbit path UI

    Courier->>CFE: Mark delivered
    CFE->>API: PATCH /api/v1/shipments/:id/status (DELIVERED)
    API->>DB: UPDATE shipment + INSERT delivery_event
    API->>WS: emit final status
    WS-->>Customer: Delivered notification
```

### Public Tracking Flow (No Auth)

Anyone with a tracking number can view public progress. The page is server-rendered;
the backend returns only `PUBLIC`-visibility events and supports `ETag`/`304` so repeat
polls are cheap.

```mermaid
sequenceDiagram
    actor Visitor
    participant FE as Next.js (SSR)
    participant API as Backend (NestJS)
    participant DB as PostgreSQL

    Visitor->>FE: Open /track/{trackingNumber}
    FE->>API: GET /api/v1/public-tracking/{trackingNumber}
    API->>DB: SELECT shipment + PUBLIC delivery_events

    alt Tracking number found
        DB-->>API: shipment + public events
        API->>API: Compute ETag (redact internal fields)
        API-->>FE: 200 { status, timeline } + ETag
        FE-->>Visitor: Render orbit-path progress UI
        Note over FE,API: Subsequent polls send If-None-Match
        FE->>API: GET ... (If-None-Match: ETag)
        API-->>FE: 304 Not Modified (no body)
    else Not found
        API-->>FE: 404 NOT_FOUND
        FE-->>Visitor: Friendly "not found" message
    end
```

### AI Shipment Summary Flow

A signed-in user can request a natural-language summary of a shipment. The backend builds
a **strictly allow-listed** context (no PII beyond locality) and calls the self-hosted
**Ollama** LLM. If AI is disabled or the model errors/times out, the API degrades
gracefully.

```mermaid
sequenceDiagram
    actor User
    participant FE as Frontend (Next.js)
    participant API as Backend (NestJS)
    participant DB as PostgreSQL
    participant LLM as Ollama (self-hosted)

    User->>FE: Click "AI summary" on shipment
    FE->>API: POST /api/v1/shipments/:id/ai/summary
    API->>API: Guard + authorize shipment access
    API->>DB: SELECT shipment + PUBLIC events
    DB-->>API: shipment data
    API->>API: Build allow-listed context (strip PII)

    alt AI enabled and model responds
        API->>LLM: POST /api/generate (prompt, model=llama3.2)
        Note over API,LLM: Timeout-bounded, output length-capped
        LLM-->>API: Generated summary text
        API->>API: Validate / sanitize model output
        API-->>FE: 200 { summary }
        FE-->>User: Render summary
    else AI disabled or error/timeout
        API-->>FE: 200 { summary: null, reason } or 503
        FE-->>User: Hide panel / show fallback
    end
```

---

## Notes

- Diagrams are generated from the real schema (`Backend/prisma/schema.prisma`) and the
  real controller routes / Socket.IO gateway — not assumptions.
- To preview before committing, paste any ` ```mermaid ` block into
  [mermaid.live](https://mermaid.live).
- Access tokens are held in memory on the client; refresh tokens are HTTP-only cookies
  with rotation + reuse detection.
- All state transitions are written transactionally and emit `PUBLIC`/`INTERNAL`
  delivery events; realtime updates are room-scoped per shipment.
