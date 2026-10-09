# ORBIT Frontend — Requirements

## Introduction

ORBIT Frontend is the single responsive web client for the ORBIT delivery
tracking platform. It is a Next.js (App Router) application that consumes the
existing orbit-backend REST API and the authenticated Socket.IO `/tracking`
namespace exactly as implemented — this document treats the backend source
code as the contract and never introduces a field, status code, limit, or
behavior the backend does not already have.

One web application serves all three authenticated roles — `CUSTOMER`,
`COURIER`, and `ADMIN` — plus the unauthenticated public tracking page. Role is
read from the JWT the backend issues; the application never asks the user
which role they are. Layout and navigation adapt to the authenticated role
after login; no separate deployable exists per role.

The requirements below are organized by functional area and, within each area,
numbered acceptance criteria follow the EARS style used by the orbit-backend
specification: `WHEN`, `IF`, `WHERE`, and `WHILE` clauses paired with `THE
<component> SHALL <behavior>`.

### Glossary

- **Access_Token / Refresh_Token**: the JWT pair issued by `POST
  /api/v1/auth/register`, `POST /api/v1/auth/login`, and `POST
  /api/v1/auth/refresh`. Refresh rotates on every use; reuse of a consumed
  Refresh_Token revokes the entire token family server-side.
- **Session_Store**: the client-side mechanism holding the current Access_Token,
  Refresh_Token, and decoded principal (`userId`, `role`, `tokenVersion`,
  expiry) for the lifetime of a browser session.
- **Stable_Error_Code**: one of the seventeen codes defined in
  `src/common/errors/application-error.ts`: `VALIDATION_ERROR`,
  `AUTHENTICATION_REQUIRED`, `INVALID_CREDENTIALS`, `INVALID_TOKEN`,
  `INVALID_REFRESH_TOKEN`, `FORBIDDEN`, `RESOURCE_NOT_FOUND`,
  `FEATURE_DISABLED`, `DUPLICATE_RESOURCE`, `INVALID_TRANSITION`,
  `VERSION_CONFLICT`, `ASSIGNMENT_CONFLICT`, `STALE_LOCATION`, `RATE_LIMITED`,
  `DATABASE_UNAVAILABLE`, `AI_UNAVAILABLE`, `INTERNAL_ERROR`.
- **Success_Envelope**: `{ success: true, data, meta: { requestId, timestamp,
  pagination? } }`. **Error_Envelope**: `{ success: false, error: { code,
  message, details? }, meta: { requestId, timestamp, path, method } }`.
- **Optimistic_Version**: the integer `version` field every mutable shipment
  resource carries. A mutation must submit the last-observed `version`; a stale
  value yields `409 VERSION_CONFLICT` with zero server-side write.
- **Lifecycle_Transition_Matrix**: the exhaustive set of permitted
  `(fromStatus, toStatus, actor)` triples defined in
  `src/shipments/policies/lifecycle.policy.ts` (reproduced in full under
  Requirement 7).
- **Tracking_Namespace**: the Socket.IO namespace `/tracking`, authenticated via
  `handshake.auth.accessToken`.
- **Resource_Scope**: the rule that a resource outside the caller's permitted
  set returns the same `404 RESOURCE_NOT_FOUND` as a nonexistent resource
  (never `403`), so existence is never disclosed to an unauthorized caller.
- **Reserved_Query_Param**: a query-string key with a fixed meaning across every
  collection view (`page`, `limit`, `sortBy`, `sortOrder`) plus endpoint-specific
  filters enumerated per requirement below.

---

## Requirement 1 — Application shell and role-based routing

**User Story:** As any authenticated user, I want one web application that
shows me only the screens relevant to my role, so that I never see controls I
cannot use or data I cannot access.

### Acceptance Criteria

1. THE Frontend SHALL implement one Next.js App Router application serving
   every route for `CUSTOMER`, `COURIER`, `ADMIN`, and the unauthenticated
   visitor from one deployable.
2. WHEN an unauthenticated visitor requests any route other than the public
   tracking page, the login page, or the registration page, THE Frontend SHALL
   redirect to the login page before rendering protected content.
3. WHEN a request carries a valid Session_Store, THE Frontend SHALL render the
   navigation and route group that corresponds to the principal's `role`
   claim and SHALL NOT render navigation entries for a different role.
4. IF an authenticated `CUSTOMER` requests a route reserved for `COURIER` or
   `ADMIN`, THEN THE Frontend SHALL redirect to the `CUSTOMER` landing route
   without issuing the underlying API request.
5. IF an authenticated `COURIER` requests a route reserved for `CUSTOMER` or
   `ADMIN`, THEN THE Frontend SHALL redirect to the `COURIER` landing route
   without issuing the underlying API request.
6. IF an authenticated `ADMIN` requests a route reserved for `CUSTOMER` or
   `COURIER`, THEN THE Frontend SHALL redirect to the `ADMIN` landing route
   without issuing the underlying API request.
7. THE Frontend SHALL treat a `403 FORBIDDEN` or a `404 RESOURCE_NOT_FOUND`
   response from the backend as authoritative even when client-side routing
   permitted the navigation, and SHALL render the corresponding error view
   rather than inferring access from the route alone.
8. THE Frontend SHALL provide a persistent navigation affordance for: the
   role-appropriate landing page, shipment-related screens appropriate to the
   role, notifications with an unread indicator, and account/profile settings.
9. THE Frontend SHALL provide a visible sign-out control on every authenticated
   route that invokes `POST /api/v1/auth/logout-all` and clears the
   Session_Store.
10. WHEN the application shell renders on a viewport narrower than 768 logical
    pixels, THE Frontend SHALL present navigation through a collapsible
    control rather than a persistently visible sidebar.

---

## Requirement 2 — Authentication: registration, login, session lifecycle

**User Story:** As a prospective customer, I want to register and log in, so
that I can create and track shipments under my own account.

### Acceptance Criteria

1. THE Frontend SHALL provide a registration form collecting exactly `email`,
   `password`, `firstName`, `lastName`, `phone`, and optional `companyName`,
   matching the exact allowlist of `POST /api/v1/auth/register`.
2. THE Frontend SHALL validate the registration form client-side against the
   same rules the backend enforces before submission: `email` a syntactically
   valid address of at most 254 characters; `password` 8–72 characters
   containing at least one uppercase letter, one lowercase letter, one digit,
   and one non-alphanumeric character; `firstName`/`lastName` 1–100 characters;
   `phone` matching `^\+[1-9][0-9]{7,14}$`; `companyName`, when provided,
   1–150 characters.
3. WHEN client-side validation passes and the form is submitted, THE Frontend
   SHALL call `POST /api/v1/auth/register` and, on a `201` response, SHALL
   store the returned `accessToken`, `refreshToken`, and `user` in the
   Session_Store and navigate to the `CUSTOMER` landing route. Every account
   created through this form receives the `CUSTOMER` role; the Frontend SHALL
   NOT expose a role selector on this form.
4. IF `POST /api/v1/auth/register` returns `409 DUPLICATE_RESOURCE`, THEN THE
   Frontend SHALL display a message indicating the email is already
   registered and SHALL NOT reveal whether the conflicting account belongs to
   the same person.
5. THE Frontend SHALL provide a login form collecting exactly `email` and
   `password` and SHALL NOT trim or otherwise alter the password value before
   submission.
6. WHEN the login form is submitted, THE Frontend SHALL call `POST
   /api/v1/auth/login` and, on a `200` response, SHALL store the returned
   session and navigate to the landing route for the returned `user.role`.
7. IF `POST /api/v1/auth/login` returns `401 INVALID_CREDENTIALS`, THEN THE
   Frontend SHALL display one generic invalid-credentials message that does
   not indicate whether the email or the password was incorrect.
8. IF `POST /api/v1/auth/login` returns `429 RATE_LIMITED`, THEN THE Frontend
   SHALL display a message stating that too many attempts have been made and
   SHALL state the retry time derived from the response `Retry-After` header
   (whole seconds), and SHALL disable the submit control until that time
   elapses.
9. THE Frontend SHALL attach `Authorization: Bearer <accessToken>` to every
   authenticated REST request and SHALL NOT attach it to `POST
   /api/v1/auth/register`, `POST /api/v1/auth/login`, `POST
   /api/v1/auth/refresh`, `GET /api/v1/health`, `GET /api/v1/health/ready`, or
   `GET /api/v1/public/tracking/{trackingNumber}`.
10. WHEN any authenticated REST request receives `401 INVALID_TOKEN`, THE
    Frontend SHALL attempt exactly one `POST /api/v1/auth/refresh` call using
    the stored `refreshToken` before retrying the original request exactly
    once.
11. WHEN concurrently in-flight authenticated requests all receive `401` within
    the same session, THE Frontend SHALL issue at most one `POST
    /api/v1/auth/refresh` call for the group and SHALL queue the dependent
    retries behind its result rather than issuing one refresh call per failed
    request.
12. IF `POST /api/v1/auth/refresh` returns `401 INVALID_REFRESH_TOKEN`, THEN
    THE Frontend SHALL clear the Session_Store, disconnect any open
    Tracking_Namespace connection, and redirect to the login page with a
    message indicating the session has expired.
13. THE Frontend SHALL provide a "sign out" action that calls `POST
    /api/v1/auth/logout` with the current `refreshToken`, then clears the
    Session_Store and disconnects the Tracking_Namespace connection regardless
    of the call's outcome.
14. THE Frontend SHALL provide a "sign out everywhere" action, available from
    account settings, that calls `POST /api/v1/auth/logout-all`, then clears
    the Session_Store and disconnects the Tracking_Namespace connection
    regardless of the call's outcome.
15. THE Frontend SHALL decode the Access_Token's expiry locally and SHALL
    proactively call `POST /api/v1/auth/refresh` within 60 seconds of expiry
    while the tab remains open and the user is interacting with the
    application, rather than waiting for a request to fail.
16. THE Frontend SHALL persist the Session_Store across a page reload within
    the same browser using storage that is not transmitted to any origin other
    than the configured ORBIT API origin.
17. THE Frontend SHALL exclude the Access_Token and Refresh_Token values from
    application logs, error-reporting payloads, and the browser URL at all
    times.

---

## Requirement 3 — Own-profile management (every role)

**User Story:** As an authenticated user of any role, I want to view and
update my own profile and change my password, so that I can keep my account
information current.

### Acceptance Criteria

1. THE Frontend SHALL provide an account settings view, reachable from every
   authenticated role, that calls `GET /api/v1/users/me` and renders `email`
   (read-only), `firstName`, `lastName`, `phone`, `role` (read-only), and
   `createdAt`.
2. THE Frontend SHALL allow editing any non-empty subset of `firstName`,
   `lastName`, and `phone` and SHALL submit only the fields the user changed to
   `PATCH /api/v1/users/me`, matching the backend's non-empty-subset contract.
3. THE Frontend SHALL NOT render an input for `email`, `role`, `isActive`, or
   any credential field on the user profile form, matching the backend
   allowlist that rejects these as unknown properties.
4. THE Frontend SHALL provide a change-password form collecting exactly
   `currentPassword` and `newPassword`, applying the same Strong_Password rule
   to `newPassword` as Requirement 2.2, and SHALL submit to `PATCH
   /api/v1/users/me/password`.
5. WHEN `PATCH /api/v1/users/me/password` succeeds, THE Frontend SHALL inform
   the user that every session was signed out, clear the Session_Store, and
   redirect to the login page, because the backend revokes every
   Refresh_Token and increments the token version on this call.
6. IF `PATCH /api/v1/users/me/password` returns `401 INVALID_CREDENTIALS`, THEN
   THE Frontend SHALL display a message indicating the current password is
   incorrect and SHALL preserve the entered `newPassword` field value.

---

## Requirement 4 — CUSTOMER: company profile

**User Story:** As a `CUSTOMER`, I want to view and update my company name, so
that my shipments reflect the right account information.

### Acceptance Criteria

1. THE Frontend SHALL provide a `CUSTOMER`-only profile view that calls `GET
   /api/v1/customers/me` and renders `companyName` (which may be absent) and
   the nested `user` fields.
2. THE Frontend SHALL provide a form to update `companyName`, submitting a body
   where `companyName` is always present (either a non-empty string of at
   most 150 characters or explicit `null` to clear it), matching the backend
   requirement that `companyName` be present in every `PATCH
   /api/v1/customers/me` request.
3. THE Frontend SHALL NOT render this view's route for `COURIER` or `ADMIN`
   principals.

---

## Requirement 5 — CUSTOMER: shipment creation and own-shipment views

**User Story:** As a `CUSTOMER`, I want to create a shipment and track its
progress, so that I can monitor delivery from pickup to completion.

### Acceptance Criteria

1. THE Frontend SHALL provide a shipment-creation form collecting exactly
   `serviceLevel` (one of `STANDARD`, `EXPRESS`, `SAME_DAY`), a package section
   (`description`, `weightGrams`, `lengthMm`, `widthMm`, `heightMm`,
   `declaredValueCents`, `currency`, optional `specialInstructions`), a pickup
   address section, and a delivery address section — each address section
   collecting `contactName`, `contactPhone`, `line1`, optional `line2`, `city`,
   `stateOrProvince`, `postalCode`, `countryCode`, and optional `instructions`.
2. THE Frontend SHALL validate every shipment-creation field client-side to the
   exact backend boundary before submission: `weightGrams` integer 1–100000;
   `lengthMm`/`widthMm`/`heightMm` integer 1–3000 each; `declaredValueCents`
   integer 0–100000000; `currency` matching `^[A-Z]{3}$`; `countryCode`
   matching `^[A-Z]{2}$`; `contactPhone` matching `^\+[1-9][0-9]{7,14}$`;
   `line1` 1–200 characters; `city`/`stateOrProvince` 1–100 characters;
   `postalCode` 1–20 characters; `description` 1–500 characters;
   `specialInstructions`/`instructions`, when provided, at most 500 characters.
3. THE Frontend SHALL uppercase `countryCode` and `currency` input before
   submission to match the backend's case normalization, so a client-side
   validation failure does not occur for a value the backend would accept
   after its own normalization.
4. WHEN the shipment-creation form is submitted, THE Frontend SHALL call `POST
   /api/v1/shipments` and, on `201`, SHALL navigate to the created shipment's
   detail view.
5. IF `POST /api/v1/shipments` returns `400 VALIDATION_ERROR` because the
   pickup and delivery addresses are equivalent, THEN THE Frontend SHALL
   display a message indicating the two addresses must differ and SHALL
   preserve all entered field values.
6. THE Frontend SHALL provide a `CUSTOMER` shipment list view that calls `GET
   /api/v1/shipments` and renders, for each returned
   `ShipmentSummaryView`: `trackingNumber`, `status`, `serviceLevel`,
   `package.description`, `pickup` locality, `delivery` locality,
   `estimatedDeliveryAt`, and `currentCourier` (when not `null`, showing
   `firstName`, `lastName`, and `vehicleType`).
7. THE Frontend SHALL provide list controls for `page`, `limit` (1–100),
   `sortBy` (restricted to `createdAt`, `updatedAt`, `estimatedDeliveryAt`,
   `status`, `trackingNumber`), `sortOrder`, `status`, `serviceLevel`,
   `trackingNumber`, `createdFrom`/`createdTo`, and
   `estimatedDeliveryFrom`/`estimatedDeliveryTo`, and SHALL NOT render
   `customerId` or `courierId` filter controls on this view, because those are
   ADMIN-only and a `CUSTOMER` supplying them receives `400 VALIDATION_ERROR`.
8. THE Frontend SHALL render `meta.pagination` (`page`, `limit`, `total`,
   `totalPages`) as paging controls beneath every shipment list.
9. THE Frontend SHALL provide a shipment detail view that calls `GET
   /api/v1/shipments/{shipmentId}` and renders every `ShipmentDetailView`
   field: `status`, `serviceLevel`, the full `package` object, `pickupAddress`
   and `deliveryAddress` (rendering `contactName`, `contactPhone`, `line1`,
   `line2`, locality, `postalCode`, and `instructions` when the address object
   contains them, and locality plus `postalCode` only when it does not, per
   Requirement 11), `currentCourier`, `estimatedDeliveryAt`, every lifecycle
   timestamp field, and `version`.
10. THE Frontend SHALL provide a details-edit form, visible only while the
    shipment status is `CREATED` or `CONFIRMED`, for a non-empty subset of
    `serviceLevel`, `package`, `pickupAddress`, and `deliveryAddress`,
    submitting the current `version` alongside the changed fields to `PATCH
    /api/v1/shipments/{shipmentId}`.
11. IF `PATCH /api/v1/shipments/{shipmentId}` returns `422
    INVALID_TRANSITION` because the shipment has moved past the editable
    statuses, THEN THE Frontend SHALL display a message that the shipment can
    no longer be edited and SHALL refetch the shipment detail to show its
    current state.
12. IF any shipment mutation returns `409 VERSION_CONFLICT`, THEN THE Frontend
    SHALL discard the pending form submission, refetch the current resource,
    display a message that the shipment changed since it was loaded, and
    present the refreshed data for the user to re-apply their intended change.
13. THE Frontend SHALL provide a cancel action, visible only while the
    shipment status is `CREATED` or `CONFIRMED`, that collects a `reasonCode`
    from exactly `CUSTOMER_REQUEST`, `ADDRESS_ERROR`, `DUPLICATE`,
    `OPERATIONAL`, or `OTHER`, requires a non-empty `note` when `reasonCode` is
    `OTHER`, and submits `{ status: 'CANCELLED', version, reasonCode, note? }`
    to `PATCH /api/v1/shipments/{shipmentId}/status`.
14. THE Frontend SHALL provide a timeline view, backed by `GET
    /api/v1/shipments/{shipmentId}/tracking`, rendering each
    `TimelineEventView` in ascending `sequence` order with `type`,
    `toStatus`, `description`, `locationText`, and `occurredAt`, and SHALL
    NOT expect or render `INTERNAL`-visibility events for a `CUSTOMER`
    principal, because the backend restricts those to `ADMIN` and the
    assigned courier.
15. THE Frontend SHALL display a shipment's QR code via an `<img>` element
    whose `src` is the authenticated `GET /api/v1/shipments/{shipmentId}/qr`
    endpoint (fetched as a blob and rendered through an object URL, because the
    request requires an `Authorization` header the browser does not attach to
    a plain `<img src>` network request).

---

## Requirement 6 — COURIER: profile, availability, and assignments

**User Story:** As a `COURIER`, I want to manage my availability and see the
shipments assigned to me, so that I can plan and execute deliveries.

### Acceptance Criteria

1. THE Frontend SHALL provide a `COURIER`-only profile view calling `GET
   /api/v1/couriers/me` and rendering `employeeCode`, `vehicleType`,
   `vehiclePlate`, `isAvailable`, and the nested `user` fields.
2. THE Frontend SHALL provide an availability toggle that submits `{
   isAvailable: boolean }` to `PATCH /api/v1/couriers/me/availability` and
   SHALL reflect the server-confirmed value after the call resolves rather
   than assuming the toggle succeeded.
3. THE Frontend SHALL provide an own-assignments view calling `GET
   /api/v1/couriers/me/assignments` with controls for `page`, `limit`,
   `sortBy` (restricted to `assignedAt`, `updatedAt`, `status`), `sortOrder`,
   `active` (boolean), `status`, and `assignedFrom`/`assignedTo`.
4. THE Frontend SHALL provide a `COURIER` shipment list and detail view
   identical in field rendering to Requirement 5.6 and 5.9, scoped
   automatically by the backend to shipments the courier is or was assigned
   to, and SHALL render `pickupAddress`/`deliveryAddress` using the
   locality-plus-postal-code fields alone when the backend returns a
   redacted address (an ended assignment), per Requirement 11.
5. THE Frontend SHALL NOT render a create-shipment, assign-courier, or
   admin-analytics control on any `COURIER` route.

---

## Requirement 7 — COURIER: lifecycle transitions and exact location

**User Story:** As a `COURIER`, I want to advance a shipment through pickup,
transit, and delivery, and share my exact location while actively delivering,
so that the status I report matches reality.

### Acceptance Criteria

1. THE Frontend SHALL present only the transition targets permitted from the
   shipment's current `status` for an active-assignment `COURIER`, exactly:
   from `ASSIGNED` offer only `PICKED_UP`; from `PICKED_UP` offer only
   `IN_TRANSIT`; from `IN_TRANSIT` offer only `OUT_FOR_DELIVERY`; from
   `OUT_FOR_DELIVERY` offer `DELIVERED` and `DELIVERY_FAILED`; from any other
   status offer no transition control to a `COURIER`.
2. WHEN the courier selects `DELIVERED`, THE Frontend SHALL require a
   non-empty `deliveredTo` value of at most 100 characters and SHALL submit
   `{ status: 'DELIVERED', version, deliveredTo }` with no `reasonCode` field,
   matching the backend's conditional-field rule.
3. WHEN the courier selects `DELIVERY_FAILED`, THE Frontend SHALL require a
   `reasonCode` from exactly `RECIPIENT_UNAVAILABLE`, `ADDRESS_NOT_FOUND`,
   `ACCESS_BLOCKED`, `DAMAGED`, or `OTHER`, SHALL require a non-empty `note`
   when `reasonCode` is `OTHER`, and SHALL submit no `deliveredTo` field.
4. WHEN the courier selects `PICKED_UP`, `IN_TRANSIT`, or `OUT_FOR_DELIVERY`,
   THE Frontend SHALL submit `{ status, version }` with no `reasonCode` or
   `deliveredTo` field, matching the backend's rejection of those fields for
   targets outside their applicable domain.
5. THE Frontend SHALL submit every status transition to `PATCH
   /api/v1/shipments/{shipmentId}/status` and SHALL apply the
   version-conflict handling of Requirement 5.12 to its response.
6. IF a status transition returns `422 INVALID_TRANSITION`, THEN THE Frontend
   SHALL display a message that the action is no longer available and SHALL
   refetch the shipment detail to recompute the permitted transition set.
7. WHILE a shipment's `status` is one of `PICKED_UP`, `IN_TRANSIT`, or
   `OUT_FOR_DELIVERY` and the viewing `COURIER` holds the active assignment,
   THE Frontend SHALL offer a location-sharing control; outside that
   condition THE Frontend SHALL NOT offer it.
8. WHEN location sharing is active, THE Frontend SHALL obtain the device's
   coordinates through the browser Geolocation API and SHALL submit `{
   latitude, longitude, accuracyMeters, recordedAt, headingDegrees?,
   speedMetersPerSecond? }` to `POST /api/v1/shipments/{shipmentId}/location`
   at an interval no shorter than once per second, matching the backend's
   one-update-per-second-per-assignment limit.
9. THE Frontend SHALL set `recordedAt` to the device clock's current instant
   at the moment of each location reading and SHALL NOT reuse a cached
   timestamp from a prior reading.
10. IF `POST /api/v1/shipments/{shipmentId}/location` returns `409
    STALE_LOCATION`, THEN THE Frontend SHALL discard that single reading
    without interrupting the location-sharing session.
11. IF `POST /api/v1/shipments/{shipmentId}/location` returns `429
    RATE_LIMITED`, THEN THE Frontend SHALL wait at least the
    `Retry-After`-derived duration before submitting the next reading.
12. IF `POST /api/v1/shipments/{shipmentId}/location` returns `422
    INVALID_TRANSITION`, THEN THE Frontend SHALL stop location sharing and
    refetch the shipment detail, because the shipment has left an active
    delivery status.
13. THE Frontend SHALL provide a visible indicator while location sharing is
    active and a control to stop it at any time, and SHALL stop submitting
    location updates immediately when the user navigates away from the
    shipment detail view or stops sharing.
14. THE Frontend SHALL request browser geolocation permission only when the
    courier activates location sharing, never automatically on page load.
15. IF the browser denies or does not support the Geolocation API, THEN THE
    Frontend SHALL display a message explaining location sharing is
    unavailable and SHALL NOT offer the control in a way that silently fails
    on activation.

---

## Requirement 8 — ADMIN: user, customer, and courier management

**User Story:** As an `ADMIN`, I want to create and manage customer and
courier accounts and oversee every user, so that I can operate the platform.

### Acceptance Criteria

1. THE Frontend SHALL provide an `ADMIN`-only user list view calling `GET
   /api/v1/admin/users` with controls for `page`, `limit`, `sortBy`
   (restricted to `createdAt`, `email`, `firstName`, `role`, `isActive`),
   `sortOrder`, `role`, `isActive`, `createdFrom`/`createdTo`, and `search`,
   rendering `email`, `firstName`, `lastName`, `role`, `isActive`, and
   `createdAt` for each row with no credential or token field.
2. THE Frontend SHALL provide a user detail view calling `GET
   /api/v1/admin/users/{userId}` and rendering the `user` object plus, when
   present, the nested `customer` or `courier` profile.
3. THE Frontend SHALL provide an activate/deactivate control that submits `{
   isActive: boolean }` to `PATCH /api/v1/admin/users/{userId}/status`.
4. IF `PATCH /api/v1/admin/users/{userId}/status` returns `409
   ASSIGNMENT_CONFLICT`, THEN THE Frontend SHALL display a message that the
   user cannot be deactivated because they are either the last active `ADMIN`
   or a courier holding an active delivery assignment, and SHALL leave the
   displayed `isActive` state unchanged, because the backend performed no
   write.
5. THE Frontend SHALL provide an `ADMIN`-only customer-creation form
   collecting exactly `email`, `password`, `firstName`, `lastName`, `phone`,
   and optional `companyName`, applying the same client-side validation as
   Requirement 2.2, and submitting to `POST /api/v1/customers`.
6. THE Frontend SHALL provide an `ADMIN`-only customer list view (`GET
   /api/v1/customers`, sortable by `createdAt`, `email`, `firstName`,
   `companyName`, filterable by `isActive`, `createdFrom`/`createdTo`,
   `search`) and detail/edit view (`GET`/`PATCH
   /api/v1/customers/{customerId}`).
7. THE Frontend SHALL provide an `ADMIN`-only courier-creation form collecting
   exactly `email`, `password`, `firstName`, `lastName`, `phone`,
   `employeeCode`, `vehicleType` (one of `BICYCLE`, `MOTORCYCLE`, `CAR`,
   `VAN`, `TRUCK`), and optional `vehiclePlate`, validating `employeeCode`
   against `^ORB-C-[A-Z0-9]{6}$` client-side before uppercasing and
   submitting to `POST /api/v1/couriers`.
8. THE Frontend SHALL provide an `ADMIN`-only courier list view (`GET
   /api/v1/couriers`, sortable by `createdAt`, `employeeCode`, `firstName`,
   `isAvailable`, filterable by `isActive`, `isAvailable`, `vehicleType`,
   `createdFrom`/`createdTo`, `search`) and detail/edit view (`GET`/`PATCH
   /api/v1/couriers/{courierId}`, editing any non-empty subset of
   `employeeCode`, `vehicleType`, `vehiclePlate`).
9. IF a customer- or courier-creation call returns `409 DUPLICATE_RESOURCE`,
   THEN THE Frontend SHALL display a message that the email (or, for a
   courier, the email or employee code) is already in use.

---

## Requirement 9 — ADMIN: shipment oversight, assignment, and reassignment

**User Story:** As an `ADMIN`, I want to see every shipment, assign and
reassign couriers, and intervene in the lifecycle when needed, so that I can
resolve exceptions the automated flow does not cover.

### Acceptance Criteria

1. THE Frontend SHALL provide an `ADMIN` shipment list view identical in
   rendering to Requirement 5.6 but additionally offering `customerId` and
   `courierId` filter controls, because only an `ADMIN` principal may supply
   them.
2. THE Frontend SHALL provide an assignment control, visible on a shipment
   detail view only while `status` is `CONFIRMED`, that lets the `ADMIN`
   select an available courier and submits `{ courierId, version }` to `POST
   /api/v1/shipments/{shipmentId}/assign`.
3. IF `POST /api/v1/shipments/{shipmentId}/assign` returns `409
   VERSION_CONFLICT`, THEN THE Frontend SHALL apply Requirement 5.12 even
   though the underlying cause might also be an eligibility problem, because
   the backend checks `version` before courier eligibility and the Frontend
   cannot distinguish the two from the response alone.
4. IF `POST /api/v1/shipments/{shipmentId}/assign` returns `409
   ASSIGNMENT_CONFLICT`, THEN THE Frontend SHALL display a message that the
   shipment already has an active assignment and SHALL refetch the shipment
   detail.
5. THE Frontend SHALL provide a reassignment control, visible while the
   shipment has an active assignment, that collects a new `courierId` and a
   `reason` (1–500 characters) and submits `{ courierId, version, reason }` to
   `POST /api/v1/shipments/{shipmentId}/reassign`.
6. THE Frontend SHALL provide an assignment-history view calling `GET
   /api/v1/shipments/{shipmentId}/assignments`, rendering each entry's
   assigned courier, `assignedAt`, and end state, newest first, with no
   courier contact value displayed beyond what the assignment list response
   provides.
7. THE Frontend SHALL provide `ADMIN`-only status-transition controls for
   every Lifecycle_Transition_Matrix entry whose actor is `ADMIN_ONLY` or
   `ACTIVE_COURIER_OR_ADMIN`, including the administrator-only reattempt path
   `DELIVERY_FAILED → OUT_FOR_DELIVERY` and the terminal path
   `DELIVERY_FAILED → RETURNED` (requiring a `reasonCode` from exactly
   `DELIVERY_ATTEMPTS_EXHAUSTED`, `CUSTOMER_REFUSED`, `DAMAGED`, or `OTHER`,
   with a non-empty `note` when `OTHER`), and the cancellation paths from
   `CREATED`, `CONFIRMED`, and `ASSIGNED`.
8. THE Frontend SHALL provide an `ADMIN`-only manual event form on a shipment
   detail view, collecting exactly `type` (`NOTE` or `EXCEPTION`),
   `description` (1–500 characters), `visibility` (`PUBLIC` or `INTERNAL`,
   required), optional `locationText` (1–200 characters), and optional
   `occurredAt`, constraining the `occurredAt` picker to no earlier than 24
   hours before and no later than 5 minutes after the current instant, and
   submitting to `POST /api/v1/shipments/{shipmentId}/events`.
9. THE Frontend SHALL render both `PUBLIC` and `INTERNAL` events in the
   `ADMIN` timeline view, distinguishing `visibility` visually.

---

## Requirement 10 — ADMIN: analytics and audit log

**User Story:** As an `ADMIN`, I want aggregate operational metrics and an
audit trail, so that I can monitor the platform and investigate incidents.

### Acceptance Criteria

1. THE Frontend SHALL provide an analytics overview view calling `GET
   /api/v1/admin/analytics/overview` with `from`, `to`, and `timezone` query
   controls, defaulting to no explicit value so the backend's defaults (`to`
   = now, `from` = 30 days earlier) apply, and SHALL reject a client-selected
   interval exceeding 366 days before submission.
2. THE Frontend SHALL render every `OverviewView` field returned: `totalShipments`
   and one count per lifecycle status, plus `deliveredShipments`,
   `deliveryFailedShipments`, `cancelledShipments`, `activeCustomers`,
   `activeCouriers`, and `availableCouriers`.
3. THE Frontend SHALL provide a bucketed-shipments chart calling `GET
   /api/v1/admin/analytics/shipments` with `from`, `to`, `timezone`, and
   `bucket` (one of `day`, `week`, `month`) controls, rendering one data point
   per returned bucket in ascending `bucketStart` order.
4. THE Frontend SHALL provide a per-courier metrics table calling `GET
   /api/v1/admin/analytics/couriers`, rendering `employeeCode`, `firstName`,
   `lastName`, `assignedCount`, `deliveredCount`, `deliveryFailedCount`,
   `activeCount`, and `averageDeliveryMinutes` (rendering an explicit
   "no data" indicator when the value is `null`).
5. IF any analytics call returns `400 VALIDATION_ERROR` for an unrecognized
   `timezone` or an interval exceeding 366 days, THEN THE Frontend SHALL
   display the validation message and SHALL NOT submit the malformed query
   again without the user changing an input.
6. THE Frontend SHALL provide an audit-log view calling `GET
   /api/v1/admin/audit-logs` with controls for `page`, `limit`, `sortBy`
   (restricted to `createdAt`, `action`, `entityType`), `sortOrder`,
   `actorUserId`, `action`, `entityType`, `entityId`, `requestId`, and
   `createdFrom`/`createdTo`, rendering `actorUserId`, `action`, `entityType`,
   `entityId`, `requestId`, and `createdAt` for each entry, and SHALL NOT
   render a source-IP or user-agent column because the backend projection
   excludes them.
7. THE Frontend SHALL render `beforeState` and `afterState` as formatted,
   read-only structured data without attempting to interpret or type them
   beyond generic JSON display, because their shape varies by `action`.

---

## Requirement 11 — Shipment detail rendering: role-dependent address disclosure

**User Story:** As any authenticated viewer of a shipment, I want to see the
exact level of address detail the backend has authorized for me, so that the
interface never implies access I do not have.

### Acceptance Criteria

1. THE Frontend SHALL render `pickupAddress` and `deliveryAddress` as a
   full address — `contactName`, `contactPhone`, `line1`, `line2`, `city`,
   `stateOrProvince`, `postalCode`, `countryCode`, `instructions` — whenever
   the response object contains a `contactName` field.
2. THE Frontend SHALL render `pickupAddress` and `deliveryAddress` as a
   locality-only address — `city`, `stateOrProvince`, `countryCode`,
   `postalCode` — whenever the response object does not contain a
   `contactName` field, which occurs for a `COURIER` whose assignment on that
   shipment has ended.
3. THE Frontend SHALL NOT infer or request a fuller address representation
   than the backend returned for the given request, and SHALL NOT cache a
   previously fetched full address and merge it with a later locality-only
   response for the same shipment.

---

## Requirement 12 — Realtime tracking via Socket.IO

**User Story:** As an authenticated user viewing a shipment I have access to,
I want its status, assignment, and location to update live, so that I do not
need to manually refresh.

### Acceptance Criteria

1. WHEN an authenticated session is established, THE Frontend SHALL open
   exactly one Socket.IO connection to the Tracking_Namespace, supplying the
   current Access_Token as `handshake.auth.accessToken` and no other
   authentication mechanism.
2. IF the Tracking_Namespace handshake is rejected with `connect_error.data.code`
   equal to `AUTHENTICATION_REQUIRED` or `INVALID_TOKEN`, THEN THE Frontend
   SHALL attempt the Access_Token refresh flow of Requirement 2.10 and retry
   the connection exactly once before surfacing a persistent-disconnection
   indicator.
3. WHEN viewing a shipment detail page for a shipment the Session_Store's role
   and scope permit, THE Frontend SHALL emit `tracking:subscribe` with exactly
   `{ shipmentId }` and SHALL treat an acknowledgement with `success: false`
   and `error.code` of `RESOURCE_NOT_FOUND` as equivalent to the resource
   being out of scope for realtime purposes, without implying the REST view is
   also unavailable.
4. WHEN navigating away from a shipment detail page, THE Frontend SHALL emit
   `tracking:unsubscribe` with `{ shipmentId }` for that shipment.
5. THE Frontend SHALL maintain at most 50 concurrent shipment subscriptions per
   socket and SHALL unsubscribe from a shipment before subscribing to a 51st,
   choosing the least-recently-viewed subscription to release.
6. WHEN a `shipment:status-updated` event arrives for a subscribed shipment,
   THE Frontend SHALL update the displayed `status`, `version`, and the
   corresponding lifecycle timestamp without requiring a page reload, and
   SHALL invalidate any cached REST query for that shipment's detail,
   timeline, and the owning user's shipment list so the next read reflects
   the change.
7. WHEN a `shipment:assignment-updated` event arrives for a subscribed
   shipment, THE Frontend SHALL update the displayed `currentCourier` and
   `version` and SHALL invalidate the shipment's assignment-history query.
8. WHEN a `shipment:location-updated` event arrives for a subscribed shipment
   and the viewer holds a role/scope entitled to exact location (owner,
   active-assignment courier, or `ADMIN`), THE Frontend SHALL update the
   displayed courier location without a page reload.
9. WHEN a `notification:created` event arrives, THE Frontend SHALL increment
   the unread-notification indicator and SHALL invalidate the notification
   list query, without requiring the user to be viewing the notifications
   page.
10. THE Frontend SHALL NOT treat the absence of a realtime event as
    confirmation that no change occurred, and SHALL refetch the shipment
    detail view via REST whenever the socket reconnects after a disconnection,
    because the backend provides no replay or backlog.
11. THE Frontend SHALL disconnect the Tracking_Namespace socket on sign-out,
    sign-out-everywhere, and Session_Store invalidation, and SHALL establish a
    new connection only after a subsequent successful authentication.
12. THE Frontend SHALL NOT emit any event on the Tracking_Namespace socket
    other than `tracking:subscribe` and `tracking:unsubscribe`, and SHALL NOT
    attempt a mutation of any kind over the socket connection.
13. IF the Tracking_Namespace socket disconnects unexpectedly, THE Frontend
    SHALL display a non-blocking connectivity indicator and SHALL attempt
    automatic reconnection with backoff, re-subscribing to every
    previously-subscribed shipment currently visible after a successful
    reconnect.

---

## Requirement 13 — QR generation and scanning

**User Story:** As an authorized shipment participant, I want to display a
shipment's QR code and resolve a scanned code back to the shipment, so that I
can hand off or verify a parcel without typing identifiers.

### Acceptance Criteria

1. THE Frontend SHALL render the QR image returned by `GET
   /api/v1/shipments/{shipmentId}/qr` only on routes reachable by the
   shipment's owner, its active-assignment courier, or an `ADMIN`.
2. THE Frontend SHALL request the QR image with the current `Authorization`
   header and SHALL render the resulting `image/png` body without caching it
   beyond the lifetime of the current page view, consistent with the
   backend's `Cache-Control: private, no-store` response.
3. THE Frontend SHALL provide a QR-resolution control, visible only to an
   `ADMIN` or `COURIER` principal, that accepts a scanned or manually entered
   payload string and submits `{ payload }` to `POST /api/v1/qr/resolve`.
4. THE Frontend SHALL NOT render the QR-resolution control for a `CUSTOMER`
   principal, matching the backend's `403 FORBIDDEN` for that role.
5. WHEN `POST /api/v1/qr/resolve` succeeds, THE Frontend SHALL navigate to the
   resolved shipment's detail view using the returned `ShipmentSummaryView.id`.
6. IF `POST /api/v1/qr/resolve` returns `400 VALIDATION_ERROR`, THEN THE
   Frontend SHALL display a message that the scanned code is not a valid
   ORBIT tracking code, without attempting to parse or display the submitted
   payload's contents back to the user as if it were trusted data.
7. IF the Frontend implements camera-based scanning, THE Frontend SHALL
   request camera permission only when the user activates the scanner and
   SHALL stop the camera stream when the scanner view closes or a code is
   resolved.

---

## Requirement 14 — Public tracking page (unauthenticated)

**User Story:** As a recipient with only a tracking number, I want to check a
shipment's status without creating an account, so that I can monitor delivery
progress.

### Acceptance Criteria

1. THE Frontend SHALL provide a public route accepting a tracking number that
   calls `GET /api/v1/public/tracking/{trackingNumber}` with no
   `Authorization` header.
2. THE Frontend SHALL render exactly the fields the backend returns:
   `trackingNumber`, `status`, `serviceLevel`, `origin` locality,
   `destination` locality, `estimatedDeliveryAt`, `deliveredAt`,
   `lastUpdatedAt`, the `events` list (`type`, `toStatus`, `description`,
   `locationText`, `occurredAt` per entry, in the order received), and, when
   present, `courierLocation` (`latitude`, `longitude`, `recordedAt`).
3. THE Frontend SHALL NOT render any input field, contact value, street
   address line, postal code, exact coordinate precision beyond what
   `courierLocation` provides, or package value on this page, because the
   backend projection excludes them entirely.
4. IF the request returns `404 RESOURCE_NOT_FOUND`, THEN THE Frontend SHALL
   display one generic "tracking resource not found" message identical for a
   malformed tracking-number format and an unknown tracking number, and SHALL
   NOT reveal which case occurred.
5. IF the request returns `429 RATE_LIMITED`, THEN THE Frontend SHALL display
   a message stating that too many lookups have been made from this network
   and SHALL state the retry time derived from `Retry-After`.
6. THE Frontend SHALL submit the `ETag` received on a successful response as
   `If-None-Match` on a subsequent lookup of the same tracking number within
   the same browser session, and SHALL treat a `304` response as "no change"
   by continuing to display the previously rendered data.
7. THE Frontend SHALL poll the public tracking endpoint for the currently
   displayed tracking number no more frequently than once every 30 seconds
   while the page remains open, matching the backend's `max-age=30` guidance,
   and SHALL NOT open a Tracking_Namespace socket connection from this
   unauthenticated page.
8. THE Frontend SHALL provide a visible control to look up a different
   tracking number from the same page without a full page navigation.
9. THE Frontend SHALL render the page as server-rendered content for the
   initial request so the tracking status is present in the initial HTML
   response, rather than depending solely on client-side data fetching after
   the page becomes interactive.

---

## Requirement 15 — Notifications (every authenticated role)

**User Story:** As an authenticated user, I want to see notifications
addressed to me and mark them read, so that I stay informed without losing
track of what I have already seen.

### Acceptance Criteria

1. THE Frontend SHALL provide a notification list view calling `GET
   /api/v1/notifications` with controls for `page`, `limit`, `sortBy`
   (restricted to `createdAt`, `readAt`, `type`), `sortOrder`, `unread`
   (boolean), `type` (one of `SHIPMENT_STATUS`, `COURIER_ASSIGNMENT`,
   `DELIVERY_EXCEPTION`, `SYSTEM`), and `createdFrom`/`createdTo`.
2. THE Frontend SHALL render, for each notification, `type`, `title`, `body`,
   `readAt` (or an unread indicator when `null`), and `createdAt`, and SHALL
   provide a navigation affordance to the related shipment when `shipmentId`
   is not `null`.
3. THE Frontend SHALL display an unread-count indicator in the primary
   navigation, sourced from `GET /api/v1/notifications/unread-count` on
   initial load and updated locally as notifications are read or as
   `notification:created` events arrive per Requirement 12.9, without
   requiring a dedicated poll of the count endpoint while the Tracking_Namespace
   socket is connected.
4. WHEN the user marks a single notification read, THE Frontend SHALL call
   `PATCH /api/v1/notifications/{notificationId}/read` and SHALL update that
   notification's displayed state optimistically, reverting it if the call
   fails.
5. THE Frontend SHALL provide a "mark all read" control calling `PATCH
   /api/v1/notifications/read-all`.
6. THE Frontend SHALL treat both calls in this requirement as idempotent and
   SHALL NOT display an error to the user when marking an already-read
   notification read again.

---

## Requirement 16 — Optional AI shipment summary

**User Story:** As an authenticated shipment participant, I want an optional
natural-language summary of a shipment, so that I can understand its history
without reading the full timeline, when the feature is available.

### Acceptance Criteria

1. THE Frontend SHALL treat `POST /api/v1/ai/shipments/{shipmentId}/summary`
   as a feature that may return `404 FEATURE_DISABLED` at any time and SHALL
   NOT assume its availability based on a prior successful call in the same
   session.
2. THE Frontend SHALL provide an "AI summary" control on a shipment detail
   view that, on activation, calls the endpoint with either `{}` or `{
   question }` (the question collected from an optional text input of 1–500
   characters) and SHALL hide or disable the control (rather than displaying
   an error) when the response is `404 FEATURE_DISABLED`.
3. WHEN the call succeeds, THE Frontend SHALL render the returned `answer` as
   plain advisory text, visually distinguished as AI-generated and
   non-authoritative, alongside the returned `generatedAt` and `model`.
4. IF the call returns `503 AI_UNAVAILABLE`, THEN THE Frontend SHALL display a
   message that the summary is temporarily unavailable and SHALL allow the
   user to retry manually rather than retrying automatically.
5. IF the call returns `429 RATE_LIMITED`, THEN THE Frontend SHALL display the
   `Retry-After`-derived wait time and disable the control until it elapses.
6. THE Frontend SHALL NOT persist a returned `answer` beyond the current page
   view and SHALL NOT present it as part of the shipment's authoritative
   status, timeline, or notification history.

---

## Requirement 17 — Error handling and stable error code mapping

**User Story:** As any user, I want errors to be explained in plain language
specific to what went wrong, so that I know whether to retry, wait, or change
my input.

### Acceptance Criteria

1. THE Frontend SHALL maintain one mapping from every Stable_Error_Code to a
   user-facing message template, used consistently across every screen that
   can receive that code, rather than defining a per-screen error message for
   the same code.
2. WHEN a response's `error.details` field is present and contains field-level
   entries, THE Frontend SHALL associate each entry with its corresponding
   form field when the triggering action was a form submission, rather than
   displaying only a generic message.
3. IF a request fails with a network error (no HTTP response received), THEN
   THE Frontend SHALL display a connectivity-specific message distinct from
   any Stable_Error_Code message and SHALL offer a manual retry control.
4. IF a response's `error.code` is not a recognized Stable_Error_Code, THEN THE
   Frontend SHALL display a generic failure message and SHALL log the
   unrecognized code for diagnostic purposes without displaying the raw code
   to the user.
5. THE Frontend SHALL render a `500 INTERNAL_ERROR` response with a message
   that states the action did not complete and recommends retrying, without
   exposing the response `message` text verbatim, because that text is
   intended for diagnostic correlation rather than end-user display.
6. THE Frontend SHALL display the server-provided `meta.requestId` in any
   persistent error state (as opposed to a transient toast) to support
   support-ticket correlation, labeled as a reference identifier rather than
   shown as raw diagnostic output.
7. THE Frontend SHALL treat every `409 VERSION_CONFLICT` uniformly per
   Requirement 5.12 regardless of which screen triggered it.
8. THE Frontend SHALL treat every `404 RESOURCE_NOT_FOUND` on an
   individually-fetched resource as "not found or not accessible" without
   distinguishing the two cases in the displayed message, matching the
   backend's non-disclosing design.

---

## Requirement 18 — Responsive layout and accessibility

**User Story:** As a user on any device, including a courier using a phone
in the field, I want the interface to be usable and accessible, so that I can
complete my tasks regardless of screen size or assistive technology use.

### Acceptance Criteria

1. THE Frontend SHALL render every screen functionally at viewport widths from
   320 to 1920 logical pixels without horizontal scrolling of the primary
   content area.
2. THE Frontend SHALL size every interactive control intended for touch input
   to at least 44×44 logical pixels on viewports narrower than 768 logical
   pixels.
3. THE Frontend SHALL provide visible focus indication for every interactive
   element reachable by keyboard navigation.
4. THE Frontend SHALL associate every form input with a programmatically
   determinable label and SHALL associate every validation message with its
   corresponding input through an accessible relationship (such as
   `aria-describedby`).
5. THE Frontend SHALL announce asynchronous state changes that are not the
   direct result of a user's own action within the same control — new
   notifications, realtime shipment updates, and connectivity state changes —
   through an accessible live region, without moving keyboard focus away from
   the user's current task.
6. THE Frontend SHALL maintain a text-to-background contrast ratio of at least
   4.5:1 for body text and at least 3:1 for large text, across both the
   default and any high-density table or dashboard view.
7. THE Frontend SHALL ensure every status, role, and lifecycle value
   conveyed by color (such as a status badge) is also conveyed through text
   or an icon with an accessible label, so the information is not
   color-dependent alone.
8. THE Frontend SHALL preserve a logical, linear tab order through every form
   and every data table's interactive controls.
9. THE Frontend SHALL respect the operating system's reduced-motion
   preference by disabling non-essential animation (such as decorative
   transitions) when that preference is set, while preserving functional
   state transitions.

---

## Requirement 19 — Type safety and contract adherence

**User Story:** As a maintainer, I want the frontend's types to be generated
from the backend's actual contract, so that a backend change is caught at
build time rather than discovered in production.

### Acceptance Criteria

1. THE Frontend SHALL generate its REST request and response TypeScript types
   from the backend's live `GET /api/v1/openapi.json` document rather than
   hand-maintaining duplicate type definitions.
2. THE Frontend SHALL regenerate its types as an explicit, repeatable command
   and SHALL fail that command's build step if the generated output does not
   type-check against the rest of the codebase.
3. THE Frontend SHALL define its zod validation schemas for every form in this
   document to enforce the same boundary values documented in Requirements
   2, 3, 4, 5, 6, 7, 8, and 9 (lengths, numeric ranges, patterns, and
   enumerations), so a client-side pass through validation implies the
   backend will not reject the request for a boundary reason.
4. THE Frontend SHALL treat the Socket.IO event names, payload shapes, and
   acknowledgement shapes documented in Requirement 12 as a fixed contract and
   SHALL define a corresponding TypeScript type for each, used at every
   `socket.on`/`socket.emit` call site rather than an untyped payload.
5. THE Frontend SHALL NOT introduce a REST field, query parameter, Socket.IO
   event, or error code that does not exist in the orbit-backend source at
   the time this specification was written, and any new backend capability
   SHALL be added to this specification before frontend code consuming it is
   written.
