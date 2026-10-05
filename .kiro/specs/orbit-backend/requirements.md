# Requirements Document

## Introduction

This document defines the complete product requirements for the greenfield ORBIT backend. The scope is the `Backend` workspace only; the `Frontend` workspace is outside scope. The backend is a modular monolith that exposes versioned REST services, authenticated real-time shipment tracking, operational administration, and deployment assets.

The requirements retain the explicitly requested development order: (1) project initialization, (2) Prisma/PostgreSQL/schema/migrations/seed, (3) authentication/JWT/refresh/bcrypt/RBAC, (4) users/customers/couriers, (5) shipments/tracking/lifecycle, (6) delivery events/notifications/audit, (7) assignment/location, (8) Socket.IO, (9) administration/analytics, (10) QR, (11) public tracking, (12) optional Ollama, (13) Swagger, (14) unit/E2E tests, and (15) Docker/README/deployment.

The confirmed lifecycle in this document supersedes narrower or conflicting status names: `CREATED → CONFIRMED → ASSIGNED → PICKED_UP → IN_TRANSIT → OUT_FOR_DELIVERY → DELIVERED`, with controlled `CANCELLED`, `DELIVERY_FAILED`, and `RETURNED` exception paths.

## Glossary

### System and Architecture Terms

- **ORBIT_Backend**: The complete Backend-scoped server product defined by this document.
- **Delivery_Process**: The ordered implementation and validation process for the 15 phases in this document.
- **API_Service**: The ORBIT_Backend component that exposes HTTP REST endpoints under the API_Root.
- **Configuration_Service**: The component that loads and validates runtime environment configuration.
- **Persistence_Layer**: The PostgreSQL and Prisma-based data access boundary.
- **Authentication_Service**: The component that registers identities, verifies credentials, and issues or revokes tokens.
- **Authorization_Service**: The component that enforces Role and Resource_Scope rules.
- **User_Service**: The component that manages User_Record data and self-service profile operations.
- **Customer_Service**: The component that manages Customer_Record data.
- **Courier_Service**: The component that manages Courier_Record data and availability.
- **Shipment_Service**: The component that creates, reads, updates, and lists Shipment_Record data.
- **Lifecycle_Service**: The component that enforces the Lifecycle_Transition_Matrix.
- **Event_Service**: The component that records and returns Delivery_Event_Record data.
- **Notification_Service**: The component that persists and delivers in-application Notification_Record data.
- **Audit_Service**: The append-only component that records security-relevant and business-relevant changes.
- **Assignment_Service**: The component that assigns or reassigns couriers to shipments.
- **Location_Service**: The component that validates, persists, and returns shipment-associated courier locations.
- **Realtime_Gateway**: The Socket.IO gateway exposed through the Tracking_Namespace.
- **Admin_Service**: The ADMIN-only operational management component.
- **Analytics_Service**: The ADMIN-only component that calculates aggregate operational measures.
- **QR_Service**: The component that generates and resolves ORBIT shipment QR payloads.
- **Public_Tracking_Service**: The unauthenticated, redacted tracking component.
- **AI_Assistant**: The optional, Ollama-backed shipment summary component.
- **Documentation_Service**: The component that publishes Swagger/OpenAPI documentation.
- **Health_Service**: The component that reports liveness and readiness.
- **Test_Suite**: The Jest and Supertest verification assets for unit, integration, real-time, and end-to-end behavior.
- **Deployment_Package**: The Docker, Docker Compose, environment, migration, operations, and README assets required to run ORBIT_Backend.
- **Modular_Monolith**: One deployable application organized into cohesive NestJS modules without independently deployed internal services.
- **API_Root**: The `/api/v1` prefix applied to every JSON REST endpoint.
- **Tracking_Namespace**: The authenticated Socket.IO namespace `/tracking`.

### Technology and Protocol Terms

- **NestJS**: The required Node.js server framework.
- **TypeScript**: The required statically typed application language, configured in strict mode.
- **Node.js**: The required JavaScript runtime, pinned to an active Long-Term Support release in project metadata.
- **pnpm**: The required package manager and lockfile producer.
- **PostgreSQL**: The required relational database; Docker development uses PostgreSQL 16.
- **Prisma**: The required schema, migration, generated-client, and database access technology.
- **REST**: Resource-oriented HTTP endpoints using standard HTTP methods and status codes.
- **JSON**: JavaScript Object Notation encoded as UTF-8 with camelCase property names.
- **DTO**: A request or response data-transfer object with an explicit field allowlist.
- **JWT**: A signed JSON Web Token.
- **Access_Token**: A JWT valid for 900 seconds and used as a Bearer credential for protected REST and Socket.IO operations.
- **Refresh_Token**: A one-time-rotating JWT valid for 604800 seconds and used only to obtain a replacement token pair or end a session.
- **Refresh_Family**: The lineage of Refresh_Token records descended from one successful registration or login.
- **RBAC**: Role-based access control using the CUSTOMER, COURIER, and ADMIN Role values.
- **bcrypt**: The required password hashing algorithm, configured with a cost factor of 12.
- **Socket.IO**: The required real-time transport for authenticated tracking events.
- **Swagger**: The interactive representation of the OpenAPI contract.
- **OpenAPI**: The machine-readable REST API contract published by Documentation_Service.
- **Pino**: The structured JSON logger integrated through `nestjs-pino`.
- **Jest**: The required unit and integration test runner.
- **Supertest**: The required HTTP end-to-end test client.
- **Docker_Compose**: The required local multi-container orchestration format.
- **Ollama**: The optional locally configured model service used only by AI_Assistant.
- **QR**: A machine-readable two-dimensional code containing a Public_Tracking_URL.
- **PBT**: Property-based testing over generated valid and invalid input domains.
- **UUID**: A version-4 universally unique identifier represented in canonical lowercase text form.
- **UTC_Timestamp**: A timezone-aware instant stored in PostgreSQL `timestamptz` and serialized in RFC 3339 UTC form.
- **E.164_Phone**: A phone number matching `^\+[1-9][0-9]{7,14}$`.
- **ISO_Country_Code**: An uppercase ISO 3166-1 alpha-2 country code.
- **ISO_Currency_Code**: An uppercase ISO 4217 three-letter currency code.
- **PII**: A name, email address, phone number, street address, exact coordinate, IP address, or user-agent value that can identify or locate a person.
- **Transaction**: An atomic database operation in which all listed writes commit together or all listed writes roll back.
- **Optimistic_Version**: The positive Shipment_Record integer used to reject stale concurrent writes.
- **Resource_Scope**: The set of records an authenticated Role may access: owned shipments for CUSTOMER, actively or historically assigned shipments needed for courier work for COURIER, and all operational records for ADMIN.
- **Liveness**: Confirmation that the application process can accept HTTP work.
- **Readiness**: Confirmation that the application can serve API requests requiring PostgreSQL and applied migrations.
- **Public_Tracking_URL**: `${PUBLIC_TRACKING_BASE_URL}/{trackingNumber}` after configuration validation and URL normalization.

### Roles, Statuses, and Enumerations

- **Role**: Exactly one of `CUSTOMER`, `COURIER`, or `ADMIN`.
- **Shipment_Status**: Exactly one of `CREATED`, `CONFIRMED`, `ASSIGNED`, `PICKED_UP`, `IN_TRANSIT`, `OUT_FOR_DELIVERY`, `DELIVERED`, `CANCELLED`, `DELIVERY_FAILED`, or `RETURNED`.
- **Terminal_Status**: One of `DELIVERED`, `CANCELLED`, or `RETURNED`; a Terminal_Status has no outbound transition.
- **Active_Delivery_Status**: One of `PICKED_UP`, `IN_TRANSIT`, or `OUT_FOR_DELIVERY`.
- **Service_Level**: Exactly one of `STANDARD`, `EXPRESS`, or `SAME_DAY`.
- **Address_Kind**: Exactly one of `PICKUP` or `DELIVERY`.
- **Vehicle_Type**: Exactly one of `BICYCLE`, `MOTORCYCLE`, `CAR`, `VAN`, or `TRUCK`.
- **Delivery_Event_Type**: Exactly one of `STATUS_CHANGED`, `ASSIGNMENT`, `REASSIGNMENT`, `NOTE`, `EXCEPTION`, or `PROOF_OF_DELIVERY`.
- **Event_Visibility**: Exactly one of `PUBLIC` or `INTERNAL`.
- **Notification_Type**: Exactly one of `SHIPMENT_STATUS`, `COURIER_ASSIGNMENT`, `DELIVERY_EXCEPTION`, or `SYSTEM`.
- **Assignment_End_Reason**: Exactly one of `REASSIGNED`, `CANCELLED`, `DELIVERED`, or `RETURNED`.
- **Cancellation_Reason**: Exactly one of `CUSTOMER_REQUEST`, `ADDRESS_ERROR`, `DUPLICATE`, `OPERATIONAL`, or `OTHER`.
- **Delivery_Failure_Reason**: Exactly one of `RECIPIENT_UNAVAILABLE`, `ADDRESS_NOT_FOUND`, `ACCESS_BLOCKED`, `DAMAGED`, or `OTHER`.
- **Return_Reason**: Exactly one of `DELIVERY_ATTEMPTS_EXHAUSTED`, `CUSTOMER_REFUSED`, `DAMAGED`, or `OTHER`.
- **Lifecycle_Transition_Matrix**: The exhaustive transition and actor matrix below. `owner` means the CUSTOMER that owns the shipment; `assigned courier` means the COURIER on the active assignment.

| From | To | Permitted actor | Required operation |
|---|---|---|---|
| `CREATED` | `CONFIRMED` | owner or ADMIN | status transition |
| `CREATED` | `CANCELLED` | owner or ADMIN | status transition |
| `CONFIRMED` | `ASSIGNED` | ADMIN | assignment creation |
| `CONFIRMED` | `CANCELLED` | owner or ADMIN | status transition |
| `ASSIGNED` | `PICKED_UP` | assigned courier or ADMIN | status transition |
| `ASSIGNED` | `CANCELLED` | ADMIN | status transition |
| `PICKED_UP` | `IN_TRANSIT` | assigned courier or ADMIN | status transition |
| `IN_TRANSIT` | `OUT_FOR_DELIVERY` | assigned courier or ADMIN | status transition |
| `OUT_FOR_DELIVERY` | `DELIVERED` | assigned courier or ADMIN | status transition |
| `OUT_FOR_DELIVERY` | `DELIVERY_FAILED` | assigned courier or ADMIN | status transition |
| `DELIVERY_FAILED` | `OUT_FOR_DELIVERY` | ADMIN | status transition for a delivery reattempt |
| `DELIVERY_FAILED` | `RETURNED` | ADMIN | status transition |

### Validation and Data Contract Terms

- **Normalized_Email**: A trimmed, lowercase email address no longer than 254 characters and accepted by `class-validator` email validation.
- **Person_Name**: A trimmed, non-empty Unicode string from 1 through 100 characters.
- **Strong_Password**: A string from 8 through 72 characters containing at least one uppercase letter, one lowercase letter, one decimal digit, and one non-alphanumeric character; password whitespace is preserved rather than trimmed.
- **Safe_Text**: Trimmed UTF-8 text that excludes control characters other than line breaks and tabs.
- **Address_Value**: `contactName` as Person_Name; `contactPhone` as E.164_Phone; `line1` as Safe_Text from 1 through 200 characters; nullable `line2` as Safe_Text through 200 characters; `city` and `stateOrProvince` as Safe_Text from 1 through 100 characters; `postalCode` as Safe_Text from 1 through 20 characters; `countryCode` as ISO_Country_Code; and nullable `instructions` as Safe_Text through 500 characters.
- **Package_Value**: `description` as Safe_Text from 1 through 500 characters; `weightGrams` as an integer from 1 through 100000; `lengthMm`, `widthMm`, and `heightMm` as integers from 1 through 3000; `declaredValueCents` as an integer from 0 through 100000000; `currency` as ISO_Currency_Code; and nullable `specialInstructions` as Safe_Text through 500 characters.
- **User_Record**: `id` UUID; `email` Normalized_Email; `passwordHash` bcrypt hash; `firstName` and `lastName` Person_Name values; `phone` E.164_Phone; `role` Role; `isActive` boolean; `tokenVersion` non-negative integer; nullable `lastLoginAt` UTC_Timestamp; and `createdAt` and `updatedAt` UTC_Timestamp values.
- **Customer_Record**: `id` UUID; `userId` UUID; nullable `companyName` as Safe_Text through 150 characters; and `createdAt` and `updatedAt` UTC_Timestamp values.
- **Courier_Record**: `id` UUID; `userId` UUID; `employeeCode` matching `^ORB-C-[A-Z0-9]{6}$`; `vehicleType` Vehicle_Type; nullable `vehiclePlate` as uppercase Safe_Text from 2 through 20 characters; `isAvailable` boolean; and `createdAt` and `updatedAt` UTC_Timestamp values.
- **Address_Record**: `id` UUID; `shipmentId` UUID; `kind` Address_Kind; every Address_Value field; and `createdAt` and `updatedAt` UTC_Timestamp values.
- **Shipment_Record**: `id` UUID; unique `trackingNumber` matching `^ORB-[A-Z0-9]{12}$`; `customerId` UUID; nullable `currentCourierId` UUID; `status` Shipment_Status; `serviceLevel` Service_Level; every Package_Value field; nullable `estimatedDeliveryAt` UTC_Timestamp; nullable `confirmedAt`, `assignedAt`, `pickedUpAt`, `inTransitAt`, `outForDeliveryAt`, `deliveredAt`, `cancelledAt`, `deliveryFailedAt`, and `returnedAt` UTC_Timestamp values; `version` Optimistic_Version beginning at 1; and `createdAt` and `updatedAt` UTC_Timestamp values.
- **Refresh_Token_Record**: `id` UUID; `userId` UUID; `familyId` UUID; unique `jti` UUID; unique 64-character lowercase hexadecimal `tokenHash`; `expiresAt` UTC_Timestamp; nullable `revokedAt` UTC_Timestamp; nullable `replacedByTokenId` UUID; nullable `reuseDetectedAt` UTC_Timestamp; `createdByIp` string through 45 characters; nullable `userAgent` string through 512 characters; and `createdAt` UTC_Timestamp.
- **Delivery_Event_Record**: `id` UUID; `shipmentId` UUID; positive `sequence` integer unique within the shipment; `type` Delivery_Event_Type; nullable `fromStatus` and `toStatus` Shipment_Status values; `description` Safe_Text from 1 through 500 characters; nullable `reasonCode` from the reason enumeration applicable to the transition; nullable `locationText` Safe_Text through 200 characters; `visibility` Event_Visibility; nullable `actorUserId` UUID; `occurredAt` UTC_Timestamp; and `createdAt` UTC_Timestamp.
- **Assignment_Record**: `id` UUID; `shipmentId` UUID; `courierId` UUID; `assignedByUserId` UUID; nullable `endedByUserId` UUID; `assignedAt` UTC_Timestamp; nullable `endedAt` UTC_Timestamp; nullable `endReason` Assignment_End_Reason; and `createdAt` UTC_Timestamp.
- **Courier_Location_Record**: `id` UUID; `shipmentId` UUID; `courierId` UUID; `assignmentId` UUID; `latitude` decimal from -90 through 90 with at most six fractional digits; `longitude` decimal from -180 through 180 with at most six fractional digits; `accuracyMeters` decimal from 0 through 10000 with at most two fractional digits; nullable `headingDegrees` decimal greater than or equal to 0 and less than 360; nullable `speedMetersPerSecond` decimal from 0 through 100; `recordedAt` UTC_Timestamp; and `receivedAt` UTC_Timestamp.
- **Notification_Record**: `id` UUID; `userId` UUID; nullable `shipmentId` UUID; nullable `deliveryEventId` UUID; `type` Notification_Type; `title` Safe_Text from 1 through 120 characters; `body` Safe_Text from 1 through 500 characters; unique `deduplicationKey` Safe_Text through 200 characters; nullable `readAt` UTC_Timestamp; and `createdAt` UTC_Timestamp.
- **Audit_Record**: `id` UUID; nullable `actorUserId` UUID; `action` Safe_Text from 1 through 100 characters; `entityType` Safe_Text from 1 through 80 characters; `entityId` Safe_Text from 1 through 100 characters; `requestId` Safe_Text from 1 through 100 characters; nullable sanitized `beforeState` JSON object; nullable sanitized `afterState` JSON object; `ipAddress` string through 45 characters; nullable `userAgent` string through 512 characters; and `createdAt` UTC_Timestamp.
- **Register_Request**: Exactly `email`, `password`, `firstName`, `lastName`, `phone`, and optional `companyName`, using the corresponding validation terms.
- **Login_Request**: Exactly `email` as Normalized_Email and non-empty `password` through 72 characters.
- **Token_Request**: Exactly `refreshToken` as a non-empty string through 4096 characters.
- **User_Profile_Update**: Any non-empty subset of `firstName`, `lastName`, and `phone`, using the corresponding validation terms.
- **Password_Change_Request**: Exactly `currentPassword` as a non-empty string through 72 characters and `newPassword` as Strong_Password.
- **Customer_Update**: Exactly `companyName`, where `companyName` is either null or Safe_Text through 150 characters.
- **Courier_Create_Request**: Exactly `email`, `password`, `firstName`, `lastName`, `phone`, `employeeCode`, `vehicleType`, and optional `vehiclePlate`, using the corresponding validation terms.
- **Courier_Update_Request**: Any non-empty subset of `employeeCode`, `vehicleType`, and `vehiclePlate`, using the corresponding validation terms.
- **Shipment_Create_Request**: Exactly `serviceLevel`, `package`, `pickupAddress`, and `deliveryAddress`, where `package` is Package_Value and both addresses are Address_Value.
- **Shipment_Update_Request**: Exactly `version` plus a non-empty subset of `serviceLevel`, `package`, `pickupAddress`, and `deliveryAddress`, using the corresponding validation terms.
- **Status_Transition_Request**: Exactly `status` and `version`, with optional `reasonCode`, `note`, and `deliveredTo`; `note` is Safe_Text through 500 characters and `deliveredTo` is Person_Name.
- **Manual_Event_Request**: Exactly `type`, `description`, and `visibility`, with optional `locationText` and `occurredAt`; `type` is `NOTE` or `EXCEPTION`, and `occurredAt` is no more than 24 hours before receipt and no more than 5 minutes after receipt.
- **Location_Update_Request**: Exactly `latitude`, `longitude`, `accuracyMeters`, `recordedAt`, and optional `headingDegrees` and `speedMetersPerSecond`, using Courier_Location_Record ranges.
- **List_Query**: `page` integer defaulting to 1 with minimum 1; `limit` integer defaulting to 20 with range 1 through 100; optional `sortOrder` equal to `asc` or `desc`; and optional endpoint-specific `sortBy` and filters.
- **Success_Envelope**: JSON with `success: true`, `data`, and `meta` containing `requestId` and UTC `timestamp`; paginated responses add `pagination` containing `page`, `limit`, `total`, `totalPages`, `hasNextPage`, and `hasPreviousPage`.
- **Error_Envelope**: JSON with `success: false`, `error` containing stable `code`, non-sensitive `message`, and optional field-level `details`, plus `meta` containing `requestId`, UTC `timestamp`, HTTP `path`, and HTTP `method`.
- **Auth_Response**: Success_Envelope data containing `user`, `accessToken`, `refreshToken`, `tokenType: "Bearer"`, `accessExpiresIn: 900`, and `refreshExpiresIn: 604800`; `user` excludes credential and token-storage fields.
- **User_View**: `id`, `email`, `firstName`, `lastName`, `phone`, `role`, `isActive`, `lastLoginAt`, `createdAt`, and `updatedAt`; User_View excludes `passwordHash` and `tokenVersion`.
- **Customer_View**: `id`, `user` as User_View, `companyName`, `createdAt`, and `updatedAt`.
- **Courier_View**: `id`, `user` as User_View, `employeeCode`, `vehicleType`, `vehiclePlate`, `isAvailable`, `createdAt`, and `updatedAt`.
- **Assigned_Courier_View**: `id`, `employeeCode`, `firstName`, `lastName`, `vehicleType`, and `vehiclePlate`; Assigned_Courier_View excludes email and phone.
- **Shipment_Summary_View**: `id`, `trackingNumber`, `status`, `serviceLevel`, `package.description`, `pickup` containing city, stateOrProvince, and countryCode, `delivery` containing city, stateOrProvince, and countryCode, `estimatedDeliveryAt`, `currentCourier` as nullable Assigned_Courier_View, `version`, `createdAt`, and `updatedAt`.
- **Shipment_Detail_View**: Every non-internal Shipment_Record field, both complete Address_Value objects, nullable Assigned_Courier_View, and lifecycle timestamps; Shipment_Detail_View excludes database foreign-key fields when an equivalent nested view is present.
- **Tracking_Timeline_View**: `shipment` as Shipment_Summary_View and ordered `events` containing `sequence`, `type`, `fromStatus`, `toStatus`, `description`, `reasonCode`, `locationText`, `visibility`, and `occurredAt`, filtered by Resource_Scope.
- **Exact_Location_View**: `latitude`, `longitude`, `accuracyMeters`, `headingDegrees`, `speedMetersPerSecond`, and `recordedAt` from the newest eligible Courier_Location_Record.
- **Approximate_Location_View**: `latitude` and `longitude` rounded to two decimal places plus `recordedAt`, using only a Courier_Location_Record at least 15 minutes old; Approximate_Location_View excludes accuracy, heading, speed, courier identity, and exact source coordinates.
- **Notification_View**: `id`, `type`, `title`, `body`, nullable `shipmentId`, `readAt`, and `createdAt`.
- **Public_Tracking_View**: `trackingNumber`, `status`, `serviceLevel`, `origin` containing city, stateOrProvince, and countryCode, `destination` containing city, stateOrProvince, and countryCode, `estimatedDeliveryAt`, `deliveredAt`, `lastUpdatedAt`, public `events` containing only `type`, `toStatus`, `description`, `locationText`, and `occurredAt`, and optional `courierLocation` as Approximate_Location_View.
- **Validation_Error_Code**: `VALIDATION_ERROR` for malformed or out-of-range input.
- **Authentication_Error_Codes**: `AUTHENTICATION_REQUIRED`, `INVALID_CREDENTIALS`, `INVALID_TOKEN`, and `INVALID_REFRESH_TOKEN`.
- **Authorization_Error_Code**: `FORBIDDEN` for authenticated access outside permitted Role operations when disclosure is safe.
- **Resource_Error_Code**: `RESOURCE_NOT_FOUND` for absent or deliberately undisclosed out-of-scope resources.
- **Conflict_Error_Codes**: `DUPLICATE_RESOURCE`, `INVALID_TRANSITION`, `VERSION_CONFLICT`, `ASSIGNMENT_CONFLICT`, and `STALE_LOCATION`.
- **Service_Error_Codes**: `RATE_LIMITED`, `DATABASE_UNAVAILABLE`, `FEATURE_DISABLED`, `AI_UNAVAILABLE`, and `INTERNAL_ERROR`.

## Requirements

### Phase 1 — Project Initialization

#### Requirement 1.1 — Backend foundation and mandated stack

**User Story:** As a backend developer, I want a consistent greenfield foundation, so that subsequent ORBIT capabilities use one maintainable architecture.

##### Acceptance Criteria

1. THE ORBIT_Backend SHALL place every source, configuration, migration, seed, test, generated-contract, and deployment file for this feature under the `Backend` workspace and modify zero files under the `Frontend` workspace.
2. THE ORBIT_Backend SHALL declare NestJS as the application framework, TypeScript as the application language, Node.js as the runtime, and pnpm as the package manager in committed project metadata.
3. THE ORBIT_Backend SHALL declare PostgreSQL, Prisma, Socket.IO, `class-validator`, `class-transformer`, Swagger, Pino through `nestjs-pino`, Jest, Supertest, Docker Compose, ESLint, and Prettier as the technologies for the responsibilities assigned by this document.
4. THE ORBIT_Backend SHALL implement one Modular_Monolith containing separate configuration, health, authentication, users, customers, couriers, shipments, events, notifications, audit, assignments, locations, realtime, administration, analytics, QR, public tracking, AI, and documentation modules.
5. WHEN `pnpm build` runs from the Backend workspace, THE ORBIT_Backend SHALL compile all non-test TypeScript with `strict: true` and `noImplicitAny: true` and return process status 0.
6. THE ORBIT_Backend SHALL pin one Node.js active Long-Term Support major version in runtime metadata, constrain `engines.node` to that same major version, and use that same major version in the production container base image.
7. THE ORBIT_Backend SHALL declare an exact pnpm version in package-manager metadata, commit `pnpm-lock.yaml`, and install with `--frozen-lockfile` in reproducible and production builds.
8. THE ORBIT_Backend SHALL provide the exact scripts `pnpm build`, `pnpm start`, `pnpm start:dev`, `pnpm start:prod`, `pnpm lint`, `pnpm lint:fix`, `pnpm format`, `pnpm format:check`, `pnpm test`, `pnpm test:watch`, `pnpm test:cov`, `pnpm test:e2e`, `pnpm prisma:generate`, `pnpm prisma:migrate:dev`, `pnpm prisma:migrate:deploy`, `pnpm prisma:seed`, `pnpm docker:up`, and `pnpm docker:down`.
9. WHEN `pnpm lint` or `pnpm format:check` runs against application, migration-support, seed, and test source files without a violation, THE ORBIT_Backend SHALL return process status 0 without modifying a file.
10. IF `pnpm build`, `pnpm lint`, `pnpm format:check`, `pnpm test`, `pnpm test:cov`, or `pnpm test:e2e` detects a failure, THEN THE ORBIT_Backend SHALL return a non-zero process status.
11. THE API_Service SHALL expose every versioned JSON REST resource under API_Root and expose no second versioned JSON REST root.
12. WHERE `SWAGGER_ENABLED` is true, THE Documentation_Service SHALL expose the interactive Swagger contract at `/api/docs` outside API_Root.
13. THE Realtime_Gateway SHALL expose Tracking_Namespace as the only Socket.IO namespace defined by ORBIT_Backend.
14. THE Delivery_Process SHALL implement and validate the 15 phases in ascending numerical order from Phase 1 through Phase 15.
15. WHEN validation for a phase returns a non-zero process status or a failed assertion, THE Delivery_Process SHALL keep every phase with a larger number pending until the failed validation passes.

#### Requirement 1.2 — Runtime configuration, validation, and observability

**User Story:** As an operator, I want deterministic startup configuration and structured logs, so that configuration failures and requests are diagnosable without leaking secrets.

##### Acceptance Criteria

1. THE Configuration_Service SHALL recognize the exact environment names `NODE_ENV`, `PORT`, `DATABASE_URL`, `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`, `JWT_ACCESS_TTL_SECONDS`, `JWT_REFRESH_TTL_SECONDS`, `BCRYPT_ROUNDS`, `CORS_ORIGINS`, `LOG_LEVEL`, `PUBLIC_TRACKING_BASE_URL`, `PUBLIC_APPROXIMATE_LOCATION_ENABLED`, `PUBLIC_LOCATION_DELAY_MINUTES`, `PUBLIC_LOCATION_DECIMAL_PLACES`, `OLLAMA_ENABLED`, `OLLAMA_BASE_URL`, `OLLAMA_MODEL`, `OLLAMA_TIMEOUT_MS`, `SWAGGER_ENABLED`, `SEED_ADMIN_EMAIL`, and `SEED_ADMIN_PASSWORD` without requiring renamed aliases.
2. THE Configuration_Service SHALL accept `NODE_ENV` only as `development`, `test`, or `production` and default an absent `NODE_ENV` to `development`.
3. THE Configuration_Service SHALL parse `PORT` as a base-10 integer from 1 through 65535 and default an absent `PORT` to 3000.
4. THE Configuration_Service SHALL require `DATABASE_URL` at application startup as a non-empty `postgresql://` or `postgres://` URL containing a database name.
5. THE Configuration_Service SHALL require non-empty `JWT_ACCESS_SECRET` and `JWT_REFRESH_SECRET` values in every environment and require distinct values of at least 32 characters when `NODE_ENV` is not `test`.
6. THE Configuration_Service SHALL parse `JWT_ACCESS_TTL_SECONDS` as an integer from 60 through 3600 with default 900 and parse `JWT_REFRESH_TTL_SECONDS` as an integer from 3600 through 31536000 with default 604800.
7. THE Configuration_Service SHALL parse `BCRYPT_ROUNDS` as the integer 12 and default an absent `BCRYPT_ROUNDS` to 12.
8. THE Configuration_Service SHALL parse `CORS_ORIGINS` as a comma-separated list of one or more distinct absolute `http` or `https` origins containing no path, query, fragment, credentials, or wildcard.
9. THE Configuration_Service SHALL accept `LOG_LEVEL` only as `fatal`, `error`, `warn`, `info`, `debug`, `trace`, or `silent` and default an absent `LOG_LEVEL` to `info`.
10. THE Configuration_Service SHALL require `PUBLIC_TRACKING_BASE_URL` as an absolute `http` or `https` URL containing no credentials, query, or fragment and normalize one trailing slash to zero trailing slashes.
11. THE Configuration_Service SHALL parse `PUBLIC_APPROXIMATE_LOCATION_ENABLED` as `true` or `false` with default `false`, parse `PUBLIC_LOCATION_DELAY_MINUTES` as an integer from 0 through 1440 with default 15, and parse `PUBLIC_LOCATION_DECIMAL_PLACES` as an integer from 0 through 6 with default 2.
12. THE Configuration_Service SHALL parse `OLLAMA_ENABLED` as `true` or `false` with default `false` and parse `OLLAMA_TIMEOUT_MS` as an integer from 100 through 120000 with default 5000.
13. WHERE `OLLAMA_ENABLED` is true, THE Configuration_Service SHALL require `OLLAMA_BASE_URL` as an absolute `http` or `https` URL containing no credentials, query, or fragment and require `OLLAMA_MODEL` as Safe_Text from 1 through 100 characters.
14. WHERE `OLLAMA_ENABLED` is false, THE Configuration_Service SHALL permit absent `OLLAMA_BASE_URL` and `OLLAMA_MODEL` values.
15. THE Configuration_Service SHALL parse `SWAGGER_ENABLED` as `true` or `false`, default an absent value to `true` when `NODE_ENV` is `development`, and default an absent value to `false` when `NODE_ENV` is `production` or `test`.
16. THE Configuration_Service SHALL validate `SEED_ADMIN_EMAIL` as Normalized_Email when supplied to `pnpm prisma:seed`, default an absent `SEED_ADMIN_EMAIL` to `admin@orbit.local`, and validate `SEED_ADMIN_PASSWORD` as Strong_Password when supplied to `pnpm prisma:seed`.
17. IF an application-startup configuration value required by criteria 2 through 15 is absent, malformed, or outside the stated boundary, THEN THE Configuration_Service SHALL write a field-specific error that contains no supplied secret, return a non-zero process status, and accept zero HTTP or Socket.IO connections.
18. WHEN an HTTP request contains an `Origin` exactly equal to a configured CORS origin, THE API_Service SHALL return that origin in `Access-Control-Allow-Origin` and permit `GET`, `POST`, `PATCH`, and `OPTIONS` with `Authorization`, `Content-Type`, and `X-Request-Id` request headers.
19. IF an HTTP request contains an `Origin` that is absent from `CORS_ORIGINS`, THEN THE API_Service SHALL return HTTP 403 with an Error_Envelope and execute no controller or business mutation.
20. WHEN an HTTP request contains no `Origin` header, THE API_Service SHALL process the request without applying an origin denial.
21. IF the decoded JSON request body is larger than 1048576 bytes, THEN THE API_Service SHALL return HTTP 413 with an Error_Envelope and invoke no DTO handler or business mutation.
22. WHEN a client supplies `X-Request-Id` matching `^[\x21-\x7E]{1,100}$`, THE API_Service SHALL preserve the exact supplied value in the response `X-Request-Id` header, response metadata, logs, and Audit_Record values created for the request.
23. IF `X-Request-Id` is absent or fails `^[\x21-\x7E]{1,100}$`, THEN THE API_Service SHALL generate a unique canonical lowercase UUID value and use the generated value in the response `X-Request-Id` header, response metadata, logs, and Audit_Record values created for the request.
24. WHEN an HTTP request completes, THE ORBIT_Backend SHALL emit one Pino JSON request-completion log containing request identifier, HTTP method, route template or `unmatched`, integer status code, non-negative duration in milliseconds, and authenticated User_Record identifier when authentication succeeded.
25. THE ORBIT_Backend SHALL redact passwords, password hashes, access tokens, refresh tokens, authorization headers, cookies, JWT secrets, database credentials, exact coordinates, street addresses, phone numbers, and email addresses from every log field and serialized error.
26. WHEN an unhandled error occurs during an HTTP request, THE API_Service SHALL emit one internal error log with the request identifier and return HTTP 500 with code `INTERNAL_ERROR`, an Error_Envelope, and no stack trace, SQL text, Prisma detail, credential, token, or complete PII.
27. WHEN the process receives `SIGTERM` or `SIGINT`, THE ORBIT_Backend SHALL stop accepting new HTTP and Socket.IO connections, reject new work, allow in-flight HTTP requests up to 30 seconds to finish, close active Socket.IO connections, disconnect Prisma, and then exit.
28. IF in-flight work remains 30 seconds after `SIGTERM` or `SIGINT`, THEN THE ORBIT_Backend SHALL terminate the remaining work, disconnect Prisma, and exit no later than 35 seconds after signal receipt.

#### Requirement 1.3 — Validation, envelopes, pagination, and health

**User Story:** As an API consumer, I want uniform request and response behavior, so that every integration handles success, failure, and service health predictably.

##### Acceptance Criteria

1. THE API_Service SHALL accept JSON request bodies only when `Content-Type` is `application/json` or an `application/*+json` media type and decode JSON as UTF-8.
2. THE API_Service SHALL validate every path, query, and body DTO with `class-validator` and transform only base-10 integer strings and the exact query strings `true` and `false` to supported primitive values through `class-transformer`.
3. IF a path, query, or body object contains a field outside the endpoint DTO allowlist, THEN THE API_Service SHALL return HTTP 400 with code `VALIDATION_ERROR`, identify each rejected field in `error.details`, and execute no business mutation.
4. IF a request contains malformed JSON or violates a defined syntax, type, length, enumeration, range, UUID, date, or conditional-field rule, THEN THE API_Service SHALL return HTTP 400 with code `VALIDATION_ERROR`, identify each known invalid field in `error.details`, and execute no business mutation.
5. WHEN a JSON endpoint succeeds, THE API_Service SHALL return exactly one Success_Envelope with `success: true`, the endpoint data, and metadata containing the request identifier and response UTC_Timestamp.
6. WHEN a JSON endpoint fails, THE API_Service SHALL return exactly one Error_Envelope with `success: false`, a stable error code, a non-sensitive message, and metadata containing request identifier, response UTC_Timestamp, request path, and request method.
7. THE API_Service SHALL use HTTP 201 for successful resource creation, 200 for successful reads or mutations with a response, 400 for validation failures, 401 for missing or invalid authentication, 403 for disclosed Role denial, 404 for absent or deliberately undisclosed resources, 409 for uniqueness, version, assignment, or lifecycle conflicts, 413 for oversized bodies, 429 for rate limits, 500 for unexpected failures, and 503 for unavailable required dependencies.
8. THE API_Service SHALL apply List_Query defaults `page: 1` and `limit: 20` and accept only integer `page >= 1`, integer `limit` from 1 through 100, `sortOrder` equal to `asc` or `desc`, and endpoint-declared sort and filter fields.
9. WHEN a collection request succeeds, THE API_Service SHALL set `total` to the complete filtered record count, `totalPages` to `ceil(total / limit)` for non-zero total or 0 for zero total, `hasPreviousPage` to `page > 1 && total > 0`, and `hasNextPage` to `page < totalPages`.
10. WHEN a requested collection page starts after the filtered record count, THE API_Service SHALL return HTTP 200 with an empty data array and pagination metadata retaining the requested `page`, requested `limit`, exact `total`, and exact `totalPages`.
11. THE API_Service SHALL order equal endpoint-specific primary sort values by `id` in the same `sortOrder` before applying page offset and limit.
12. WHEN a collection has zero matching records, THE API_Service SHALL return HTTP 200 with an empty data array and pagination values `total: 0`, `totalPages: 0`, `hasNextPage: false`, and `hasPreviousPage: false`.
13. IF `page`, `limit`, `sortBy`, `sortOrder`, a filter value, or a date value violates an endpoint allowlist or boundary, THEN THE API_Service SHALL return HTTP 400 with code `VALIDATION_ERROR` and execute no collection query that can mutate state.
14. IF a supplied `from` UTC_Timestamp is later than the corresponding supplied `to` UTC_Timestamp, THEN THE API_Service SHALL return HTTP 400 with code `VALIDATION_ERROR`.
15. WHEN both valid date-range boundaries are supplied to a collection endpoint, THE API_Service SHALL include records equal to either boundary and records between both boundaries.
16. WHEN `GET /api/v1/health` reaches a running API process, THE Health_Service SHALL return HTTP 200 with Success_Envelope data containing `status: "alive"`, a response UTC_Timestamp, non-negative `uptimeSeconds`, and the package application version.
17. WHILE PostgreSQL is unreachable or has pending packaged migrations, WHEN `GET /api/v1/health` reaches a running API process, THE Health_Service SHALL return the same HTTP 200 Liveness contract without querying a response field from PostgreSQL.
18. WHEN PostgreSQL completes `SELECT 1` within 2000 milliseconds and the applied migration identifiers and checksums equal the packaged migration history, THE Health_Service SHALL return HTTP 200 from `GET /api/v1/health/ready` with data containing `status: "ready"` and `database: "up"`.
19. IF PostgreSQL is unreachable, `SELECT 1` does not complete within 2000 milliseconds, or a packaged migration is pending or mismatched, THEN THE Health_Service SHALL return HTTP 503 from `GET /api/v1/health/ready` with code `DATABASE_UNAVAILABLE` and a database dependency result containing `status: "down"` or `status: "migration_pending"`.
20. THE Health_Service SHALL exclude Ollama availability from every Liveness and Readiness status decision.
21. THE Health_Service SHALL exclude hostnames, ports other than the public API port, connection strings, credentials, SQL text, stack traces, migration SQL, and database server details from every health response.
22. IF no API route matches a request path, THEN THE API_Service SHALL return HTTP 404 with an Error_Envelope and execute no business mutation.

### Phase 2 — Prisma, PostgreSQL, Schema, Migrations, and Seed

#### Requirement 2.1 — Canonical relational schema

**User Story:** As a data owner, I want a constrained relational model, so that ORBIT business records remain consistent and auditable.

##### Acceptance Criteria

1. THE Persistence_Layer SHALL persist User_Record, Customer_Record, Courier_Record, Address_Record, Shipment_Record, Refresh_Token_Record, Delivery_Event_Record, Assignment_Record, Courier_Location_Record, Notification_Record, and Audit_Record values in PostgreSQL through Prisma models and versioned migrations.
2. THE Persistence_Layer SHALL assign every UUID primary key with a server-generated version-4 UUID before the owning row commits.
3. THE Persistence_Layer SHALL map every UTC_Timestamp field to PostgreSQL `timestamptz`, compare timestamp boundaries as instants, and serialize API timestamp values in RFC 3339 UTC form ending in `Z`.
4. THE Persistence_Layer SHALL constrain Role, Shipment_Status, Service_Level, Address_Kind, Vehicle_Type, Delivery_Event_Type, Event_Visibility, Notification_Type, Assignment_End_Reason, Cancellation_Reason, Delivery_Failure_Reason, and Return_Reason values to the enumerated values defined by this document.
5. THE Persistence_Layer SHALL permit each User_Record identifier in no more than one Customer_Record and no more than one Courier_Record.
6. WHEN a Customer_Record commits, THE Persistence_Layer SHALL require the related User_Record Role to equal `CUSTOMER`.
7. WHEN a Courier_Record commits, THE Persistence_Layer SHALL require the related User_Record Role to equal `COURIER`.
8. WHEN a Shipment_Record creation Transaction commits, THE Persistence_Layer SHALL require exactly one related Customer_Record, exactly one related PICKUP Address_Record, and exactly one related DELIVERY Address_Record.
9. THE Persistence_Layer SHALL permit `Shipment_Record.currentCourierId` to be non-null only when exactly one Assignment_Record for the same shipment and courier has null `endedAt`.
10. WHEN an Assignment_Record commits with null `endedAt`, THE Persistence_Layer SHALL require one related Shipment_Record, one related Courier_Record, and one related ADMIN User_Record in `assignedByUserId`.
11. WHEN a Courier_Location_Record commits, THE Persistence_Layer SHALL require the related Assignment_Record to contain the same `shipmentId` and `courierId` and to have null `endedAt` at acceptance time.
12. WHEN a Notification_Record contains a non-null `deliveryEventId`, THE Persistence_Layer SHALL require any non-null `shipmentId` to equal the referenced Delivery_Event_Record shipment identifier.
13. THE Persistence_Layer SHALL relate every Refresh_Token_Record and Notification_Record to exactly one User_Record.
14. THE Persistence_Layer SHALL relate every Delivery_Event_Record and Assignment_Record to exactly one Shipment_Record.
15. THE Persistence_Layer SHALL permit null `actorUserId` in Audit_Record and Delivery_Event_Record while preserving every actor-independent field after an actor relation becomes unavailable.
16. THE Persistence_Layer SHALL use restrictive foreign-key behavior for customer ownership, shipment addresses, refresh tokens, assignments, locations, notification recipients, and shipment history and use null-setting behavior only for nullable actor relations.
17. IF a physical deletion would violate a restrictive foreign key, THEN THE Persistence_Layer SHALL reject the deletion and preserve every related row.
18. THE ORBIT_Backend SHALL expose zero physical-delete REST endpoints for User_Record, Customer_Record, Courier_Record, Address_Record, Shipment_Record, Refresh_Token_Record, Delivery_Event_Record, Assignment_Record, Courier_Location_Record, Notification_Record, or Audit_Record.

#### Requirement 2.2 — Uniqueness, checks, and indexes

**User Story:** As an operator, I want database-enforced invariants and query indexes, so that concurrent writes cannot create invalid domain state and scoped lists remain efficient.

##### Acceptance Criteria

1. THE Persistence_Layer SHALL store `User_Record.email` equal to `lower(trim(email))` and enforce one User_Record per stored email value with a PostgreSQL unique constraint.
2. THE Persistence_Layer SHALL enforce one User_Record per exact E.164_Phone value with a PostgreSQL unique constraint.
3. THE Persistence_Layer SHALL enforce unique values for `Customer_Record.userId`, `Courier_Record.userId`, `Courier_Record.employeeCode`, and `Shipment_Record.trackingNumber`.
4. THE Persistence_Layer SHALL enforce unique values for Refresh_Token_Record `jti` and `tokenHash`.
5. THE Persistence_Layer SHALL enforce one Address_Record per `(shipmentId, kind)` pair.
6. THE Persistence_Layer SHALL enforce no more than one Assignment_Record with null `endedAt` per `shipmentId` through a PostgreSQL partial unique constraint.
7. THE Persistence_Layer SHALL enforce one Delivery_Event_Record per `(shipmentId, sequence)` pair and one Notification_Record per `deduplicationKey`.
8. THE Persistence_Layer SHALL enforce PostgreSQL checks for the email length, E.164_Phone pattern, Courier_Record employee-code pattern, Shipment_Record tracking-number pattern, Refresh_Token_Record 64-character lowercase hexadecimal hash pattern, and every Safe_Text and Person_Name length boundary defined in the Glossary.
9. THE Persistence_Layer SHALL enforce PostgreSQL checks for Package_Value integer boundaries, Courier_Location_Record coordinate and measurement boundaries, and every positive sequence or version boundary defined in the Glossary.
10. THE Persistence_Layer SHALL enforce `Shipment_Record.version >= 1` and permit an accepted shipment mutation to change version only from submitted value `v` to `v + 1` in the mutation Transaction.
11. THE Persistence_Layer SHALL enforce `(endedAt IS NULL AND endReason IS NULL AND endedByUserId IS NULL) OR (endedAt IS NOT NULL AND endReason IS NOT NULL)` for every Assignment_Record.
12. THE Persistence_Layer SHALL enforce `Assignment_Record.endedAt >= assignedAt` whenever `endedAt` is non-null.
13. THE Persistence_Layer SHALL enforce `Refresh_Token_Record.expiresAt > createdAt`, `revokedAt >= createdAt` when `revokedAt` is non-null, `reuseDetectedAt >= revokedAt` when `reuseDetectedAt` is non-null, and `replacedByTokenId` different from the owning token identifier when non-null.
14. THE Persistence_Layer SHALL enforce every non-null Shipment_Record lifecycle timestamp at or after `createdAt` and at or before `updatedAt`.
15. THE Persistence_Layer SHALL enforce every Delivery_Event_Record `sequence >= 1`, require non-null `toStatus` for `STATUS_CHANGED`, require a null reason code for a target other than `CANCELLED`, `DELIVERY_FAILED`, or `RETURNED`, and constrain a non-null reason code to the target-specific reason enumeration.
16. THE Persistence_Layer SHALL index User_Record by `(role, isActive)` and `(createdAt, id)`.
17. THE Persistence_Layer SHALL index Refresh_Token_Record by `(userId, expiresAt)` and `(familyId, revokedAt)`.
18. THE Persistence_Layer SHALL index Courier_Record by `(isAvailable, createdAt, id)`.
19. THE Persistence_Layer SHALL index Shipment_Record by `(customerId, createdAt, id)`, `(currentCourierId, status, updatedAt, id)`, `(status, createdAt, id)`, `(serviceLevel, createdAt, id)`, and `estimatedDeliveryAt`.
20. THE Persistence_Layer SHALL index Delivery_Event_Record by `(shipmentId, occurredAt, id)` and `(shipmentId, visibility, sequence)`.
21. THE Persistence_Layer SHALL index Assignment_Record by `(courierId, endedAt, assignedAt, id)` and `(shipmentId, assignedAt, id)`.
22. THE Persistence_Layer SHALL index Courier_Location_Record by `(shipmentId, recordedAt, id)`, `(courierId, recordedAt, id)`, and `(assignmentId, recordedAt, id)`.
23. THE Persistence_Layer SHALL index Notification_Record by `(userId, readAt, createdAt, id)` and `(userId, type, createdAt, id)`.
24. THE Persistence_Layer SHALL index Audit_Record by `(entityType, entityId, createdAt, id)`, `(actorUserId, createdAt, id)`, and `requestId`.
25. WHEN Prisma cannot represent a required check, expression, trigger, or partial unique constraint, THE Persistence_Layer SHALL create the requirement through ordered SQL in a versioned PostgreSQL migration.
26. IF an API Transaction violates a uniqueness constraint on normalized email, phone, employee code, or tracking number, THEN THE API_Service SHALL return HTTP 409 with code `DUPLICATE_RESOURCE` and roll back every write in that Transaction.
27. IF an API Transaction violates the partial uniqueness constraint for an active shipment assignment, THEN THE API_Service SHALL return HTTP 409 with code `ASSIGNMENT_CONFLICT` and roll back every write in that Transaction.
28. IF a client-derived value reaches persistence in violation of a PostgreSQL check constraint, THEN THE API_Service SHALL return HTTP 400 with code `VALIDATION_ERROR` and roll back every write in that Transaction.
29. IF a required related record is absent when an in-scope API mutation evaluates a foreign key, THEN THE API_Service SHALL return HTTP 404 with code `RESOURCE_NOT_FOUND` and roll back every write in that Transaction.

#### Requirement 2.3 — Migrations, generation, and demo seed

**User Story:** As a developer or deployer, I want repeatable migrations and an idempotent demo seed, so that fresh and upgraded environments produce the same valid schema and fixture data.

##### Acceptance Criteria

1. THE Persistence_Layer SHALL keep the Prisma schema, generated-client configuration, seed entry point, and ordered migration history under the Backend workspace and expose each operation through `pnpm prisma:generate`, `pnpm prisma:migrate:dev`, `pnpm prisma:migrate:deploy`, and `pnpm prisma:seed`.
2. WHEN `pnpm prisma:generate` runs against the committed schema, THE Persistence_Layer SHALL return process status 0 and generate a Prisma client that `pnpm build` can import while referencing every model and database enumeration required by Requirements 2.1 and 2.2.
3. IF `pnpm prisma:generate` detects an invalid schema or generator configuration, THEN THE Persistence_Layer SHALL return a non-zero process status and identify the invalid schema or generator category.
4. WHEN `pnpm prisma:migrate:dev` runs against PostgreSQL 16 with an applied history equal to an ordered prefix of the committed history, THE Persistence_Layer SHALL apply each pending migration once in order, regenerate the Prisma client, and return process status 0.
5. WHEN `pnpm prisma:migrate:deploy` runs against PostgreSQL 16 with an applied history equal to an ordered prefix of the committed history, THE Persistence_Layer SHALL apply every pending committed migration once in order, preserve pre-existing rows except for committed migration transformations, and return process status 0.
6. WHEN `pnpm prisma:migrate:deploy` runs against an empty PostgreSQL 16 database, THE Persistence_Layer SHALL create every relation, enumeration, index, unique constraint, foreign key, check, and migration-history entry required by Requirements 2.1 and 2.2 and return process status 0.
7. WHEN `pnpm prisma:migrate:deploy` runs after every committed migration is already applied with matching checksums, THE Persistence_Layer SHALL apply zero schema or data changes and return process status 0.
8. IF an applied migration identifier or checksum conflicts with the committed migration history, THEN THE Persistence_Layer SHALL return a non-zero process status and preserve the pre-command schema, data, and migration history.
9. IF every statement in one migration supports transactional execution and any statement in that migration fails, THEN THE Persistence_Layer SHALL roll back every schema change, data change, and migration-history change from that migration and return a non-zero process status identifying the failed migration.
10. IF `SEED_ADMIN_PASSWORD` is absent or violates Strong_Password, `SEED_ADMIN_EMAIL` violates Normalized_Email, or the normalized admin email equals `customer@orbit.local` or `courier@orbit.local`, THEN THE Persistence_Layer SHALL return a non-zero process status identifying the invalid environment name and leave every database row unchanged.
11. WHEN `pnpm prisma:seed` runs with valid seed configuration and no matching demo account exists, THE Persistence_Layer SHALL create one active ADMIN User_Record with email from `SEED_ADMIN_EMAIL` or default `admin@orbit.local`, first name `ORBIT`, last name `Administrator`, phone `+10000000000`, Role `ADMIN`, token version 0, and a bcrypt cost-12 password hash that verifies against `SEED_ADMIN_PASSWORD`.
12. WHEN `pnpm prisma:seed` runs with valid seed configuration and no matching demo customer exists, THE Persistence_Layer SHALL create one active CUSTOMER User_Record with email `customer@orbit.local`, first name `Demo`, last name `Customer`, phone `+10000000001`, Role `CUSTOMER`, token version 0, and a bcrypt cost-12 password hash that verifies against `SEED_ADMIN_PASSWORD`, plus one related Customer_Record with company name `ORBIT Demo`.
13. WHEN `pnpm prisma:seed` runs with valid seed configuration and no matching demo courier exists, THE Persistence_Layer SHALL create one active COURIER User_Record with email `courier@orbit.local`, first name `Demo`, last name `Courier`, phone `+10000000002`, Role `COURIER`, token version 0, and a bcrypt cost-12 password hash that verifies against `SEED_ADMIN_PASSWORD`, plus one related Courier_Record with employee code `ORB-C-DEMO01`, vehicle type `VAN`, vehicle plate `ORBIT-DEMO`, and `isAvailable: true`.
14. WHEN `pnpm prisma:seed` runs with valid seed configuration and tracking number `ORB-DEMO00000001` is absent, THE Persistence_Layer SHALL create one `EXPRESS` Shipment_Record owned by `customer@orbit.local`, assigned to `courier@orbit.local`, in status `IN_TRANSIT`, with version 5, description `Demo parcel`, weight 1500 grams, dimensions 300 by 200 by 150 millimetres, declared value 2500 `USD` cents, null special instructions, `createdAt` `2025-01-15T09:00:00Z`, `confirmedAt` `2025-01-15T09:05:00Z`, `assignedAt` `2025-01-15T09:10:00Z`, `pickedUpAt` `2025-01-15T09:20:00Z`, `inTransitAt` and `updatedAt` `2025-01-15T09:30:00Z`, and estimated delivery `2025-01-16T18:00:00Z`.
15. WHEN `pnpm prisma:seed` creates shipment `ORB-DEMO00000001`, THE Persistence_Layer SHALL create one PICKUP Address_Record for Demo Customer at `100 Orbit Way`, Austin, Texas, `78701`, `US`, phone `+10000000001`, and one DELIVERY Address_Record for Demo Recipient at `200 Delivery Ave`, Dallas, Texas, `75201`, `US`, phone `+10000000003`, with null line-2 and instructions values.
16. WHEN `pnpm prisma:seed` creates shipment `ORB-DEMO00000001`, THE Persistence_Layer SHALL create one active Assignment_Record to courier `ORB-C-DEMO01`, assigned by the configured demo ADMIN at `2025-01-15T09:10:00Z`, with null `endedAt`, `endedByUserId`, and `endReason`.
17. WHEN `pnpm prisma:seed` creates shipment `ORB-DEMO00000001`, THE Persistence_Layer SHALL create exactly five PUBLIC events with null `reasonCode` and `locationText`, `createdAt` equal to `occurredAt`, and ascending sequence: sequence 1 `STATUS_CHANGED` from null to `CREATED` with description `Shipment created` at `2025-01-15T09:00:00Z` by Demo Customer; sequence 2 `STATUS_CHANGED` from `CREATED` to `CONFIRMED` with description `Shipment confirmed` at `2025-01-15T09:05:00Z` by Demo Customer; sequence 3 `ASSIGNMENT` from `CONFIRMED` to `ASSIGNED` with description `Courier assigned` at `2025-01-15T09:10:00Z` by the configured demo ADMIN; sequence 4 `STATUS_CHANGED` from `ASSIGNED` to `PICKED_UP` with description `Shipment picked up` at `2025-01-15T09:20:00Z` by Demo Courier; and sequence 5 `STATUS_CHANGED` from `PICKED_UP` to `IN_TRANSIT` with description `Shipment in transit` at `2025-01-15T09:30:00Z` by Demo Courier.
18. WHEN `pnpm prisma:seed` encounters an existing seeded email, employee code, tracking number, address pair, active assignment, or shipment event sequence, THE Persistence_Layer SHALL reuse the matching identifiers, preserve existing password hashes, reconcile every declared non-credential field and relationship to criteria 11 through 17, and create zero duplicate records for the declared keys.
19. WHEN `pnpm prisma:seed` runs repeatedly with unchanged seed configuration after criteria 11 through 17 are satisfied, THE Persistence_Layer SHALL return process status 0 and preserve every seeded record count, identifier, password hash, field value, relationship, and timestamp.
20. THE Persistence_Layer SHALL create zero additional demo User_Record, Customer_Record, Courier_Record, Shipment_Record, Address_Record, Assignment_Record, or Delivery_Event_Record values and zero Refresh_Token_Record, Courier_Location_Record, Notification_Record, or Audit_Record values during `pnpm prisma:seed`.
21. IF any write required by `pnpm prisma:seed` fails, THEN THE Persistence_Layer SHALL roll back every database change made by that seed invocation, return a non-zero process status, and preserve the complete pre-invocation database state.

### Phase 3 — Authentication, JWT Rotation, bcrypt, and RBAC

#### Requirement 3.1 — Registration, login, identity, and password operations

**User Story:** As an ORBIT user, I want secure identity operations, so that I can establish and manage an authenticated session.

##### Acceptance Criteria

1. WHEN an unauthenticated client submits a valid Register_Request to `POST /api/v1/auth/register`, THE Authentication_Service SHALL normalize the email, store a bcrypt cost-12 hash of the supplied password, and create one active CUSTOMER User_Record, one related Customer_Record, one new Refresh_Family with one active Refresh_Token_Record, and one sanitized registration Audit_Record in one Transaction.
2. WHEN the registration Transaction commits, THE Authentication_Service SHALL return HTTP 201 with one Auth_Response containing the created User_View, one Access_Token, and the plaintext Refresh_Token corresponding to the created Refresh_Token_Record.
3. THE Authentication_Service SHALL persist zero plaintext registration passwords and zero plaintext Refresh_Token values.
4. IF a normalized registration email or exact phone already belongs to a User_Record, THEN THE Authentication_Service SHALL return HTTP 409 with code `DUPLICATE_RESOURCE` and preserve every user, customer, token, notification, and audit record.
5. WHEN concurrent valid registration requests contain the same normalized email or phone, THE Authentication_Service SHALL commit exactly one registration and return HTTP 409 with code `DUPLICATE_RESOURCE` for every losing request without a partial User_Record, Customer_Record, Refresh_Token_Record, or Audit_Record.
6. WHEN an unauthenticated client submits Login_Request with an email matching an active User_Record and a password matching the stored bcrypt hash to `POST /api/v1/auth/login`, THE Authentication_Service SHALL update `lastLoginAt` to server receipt time, create one new Refresh_Family with one active Refresh_Token_Record, and create one sanitized login Audit_Record in one Transaction.
7. WHEN the login Transaction commits, THE Authentication_Service SHALL return HTTP 200 with one Auth_Response containing one new Access_Token and the plaintext Refresh_Token corresponding to the new Refresh_Token_Record.
8. IF a Login_Request email is unknown, the password comparison fails, or the matching User_Record has `isActive: false`, THEN THE Authentication_Service SHALL return HTTP 401 with code `INVALID_CREDENTIALS`, the same public message for every condition, and no token or account-state mutation.
9. WHEN a normalized email and source IP pair accumulates the first through fifth failed Login_Request within a rolling 900-second interval, THE Authentication_Service SHALL return HTTP 401 with code `INVALID_CREDENTIALS` for each failed request and count each failure once.
10. IF a normalized email and source IP pair already has five failed Login_Request values whose receipt times are within the preceding 900 seconds, THEN THE Authentication_Service SHALL return HTTP 429 with code `RATE_LIMITED`, include `Retry-After` equal to the ceiling of seconds until the oldest counted failure leaves the window, skip password verification, and create no login token or audit record.
11. WHEN a normalized email and source IP pair has no counted failure within the preceding 900 seconds, THE Authentication_Service SHALL permit a new login attempt and treat the failed-attempt count as zero.
12. WHEN login succeeds for a normalized email and source IP pair, THE Authentication_Service SHALL clear the failed-attempt count for that pair after the login Transaction commits.
13. WHEN an authenticated active user calls `GET /api/v1/auth/me`, THE Authentication_Service SHALL return HTTP 200 with User_View and exactly one matching Customer_View for Role `CUSTOMER`, exactly one matching Courier_View for Role `COURIER`, or no profile object for Role `ADMIN`.
14. WHEN an authenticated user submits Password_Change_Request with a current password matching the stored hash and a different Strong_Password to `PATCH /api/v1/users/me/password`, THE Authentication_Service SHALL replace the password hash with a bcrypt cost-12 hash of `newPassword`, increment `tokenVersion` exactly once, revoke every active Refresh_Token_Record for the user, and append one sanitized password-change Audit_Record in one Transaction.
15. WHEN the password-change Transaction commits, THE Authentication_Service SHALL return HTTP 200 with Success_Envelope data containing `passwordChanged: true` and invalidate every Access_Token containing the prior token version.
16. IF `currentPassword` fails comparison, THEN THE Authentication_Service SHALL return HTTP 401 with code `INVALID_CREDENTIALS` and preserve the password hash, token version, refresh tokens, and audit records.
17. IF `newPassword` matches `currentPassword`, THEN THE Authentication_Service SHALL return HTTP 400 with code `VALIDATION_ERROR` and preserve the password hash, token version, refresh tokens, and audit records.
18. WHEN two Password_Change_Request processing intervals overlap for the same User_Record and both requests contain the same current password, THE Authentication_Service SHALL commit at most one password change, increment token version exactly once, revoke each active Refresh_Token_Record no more than once, and return HTTP 401 with code `INVALID_CREDENTIALS` to each losing request after rechecking the committed password hash.
19. IF any required registration, login, or password-change write fails, THEN THE Authentication_Service SHALL roll back every write from that operation, expose no newly generated token, and return an Error_Envelope.

#### Requirement 3.2 — Access and rotating refresh tokens

**User Story:** As a security operator, I want short-lived access tokens and rotating revocable refresh tokens, so that stolen or replayed credentials have controlled impact.

##### Acceptance Criteria

1. THE Authentication_Service SHALL sign every Access_Token with `JWT_ACCESS_SECRET`, sign every Refresh_Token with the distinct `JWT_REFRESH_SECRET`, and set issuer `orbit-backend` and audience `orbit-api` on both token types.
2. THE Authentication_Service SHALL issue every Access_Token with `sub` equal to User_Record `id`, `role` equal to the Role at issuance, `type: "access"`, a unique UUID `jti`, `tokenVersion` equal to the current User_Record token version, and integer UTC epoch-second `iat` and `exp` claims.
3. THE Authentication_Service SHALL issue every Refresh_Token with `sub` equal to User_Record `id`, `type: "refresh"`, `jti` and `familyId` equal to the corresponding Refresh_Token_Record values, and integer UTC epoch-second `iat` and `exp` claims.
4. THE Authentication_Service SHALL set Access_Token `exp - iat` to `JWT_ACCESS_TTL_SECONDS`, set Refresh_Token `exp - iat` and Refresh_Token_Record lifetime to `JWT_REFRESH_TTL_SECONDS`, and return both configured durations in Auth_Response.
5. THE Authentication_Service SHALL persist exactly one unique 64-character lowercase hexadecimal SHA-256 hash of each complete Refresh_Token, persist zero complete plaintext Refresh_Token values, and expose a plaintext Refresh_Token only in the Auth_Response that creates that token.
6. WHEN Token_Request submitted to `POST /api/v1/auth/refresh` contains a correctly signed and time-valid Refresh_Token whose claims match one Refresh_Token_Record with null `revokedAt` and whose user is active, THE Authentication_Service SHALL set the presented record `revokedAt`, create exactly one replacement Refresh_Token_Record with the same `userId` and `familyId` and new `jti` and `tokenHash`, and set the presented record `replacedByTokenId` to the replacement identifier in one Transaction.
7. WHEN the refresh-rotation Transaction commits, THE Authentication_Service SHALL return HTTP 200 with one new Access_Token and the replacement plaintext Refresh_Token and leave exactly one active descendant created by that Transaction.
8. WHEN two or more refresh-request processing intervals overlap for the same active Refresh_Token, THE Authentication_Service SHALL allow exactly one rotation Transaction to commit, return a token pair to exactly one request, create no more than one direct replacement record, and return HTTP 401 with code `INVALID_REFRESH_TOKEN` to every other request.
9. WHEN a losing concurrent refresh request evaluates the presented token after the winning rotation commits, THE Authentication_Service SHALL set the presented record `reuseDetectedAt`, revoke the winning replacement and every other active Refresh_Token_Record in the Refresh_Family, append one sanitized high-severity Audit_Record, and return HTTP 401 with code `INVALID_REFRESH_TOKEN` after the reuse Transaction commits.
10. IF a token submitted to `POST /api/v1/auth/refresh` is malformed, incorrectly signed, time-invalid, wrong-issuer, wrong-audience, wrong-type, missing a required claim, unmatched by hash, inconsistent with the matching record, or associated with a missing or inactive user and does not match a revoked record, THEN THE Authentication_Service SHALL return HTTP 401 with code `INVALID_REFRESH_TOKEN`, issue zero tokens, and preserve every User_Record, Refresh_Token_Record, and Audit_Record.
11. IF a token submitted to `POST /api/v1/auth/refresh` matches a Refresh_Token_Record with non-null `revokedAt`, THEN THE Authentication_Service SHALL set `reuseDetectedAt` to server receipt time, revoke every active Refresh_Token_Record in the same Refresh_Family, append exactly one sanitized high-severity Audit_Record, and return HTTP 401 with code `INVALID_REFRESH_TOKEN` without issuing a token after the reuse Transaction commits.
12. WHEN Token_Request submitted to `POST /api/v1/auth/logout` contains a correctly signed and time-valid Refresh_Token matching an active Refresh_Token_Record, THE Authentication_Service SHALL revoke only that record and return HTTP 200 with data containing `loggedOut: true` after the revocation commits.
13. WHEN Token_Request submitted to `POST /api/v1/auth/logout` contains a revoked, expired, unknown, malformed, incorrectly signed, wrong-issuer, wrong-audience, wrong-type, or claim-inconsistent token, THE Authentication_Service SHALL return HTTP 200 with data containing `loggedOut: true`, reveal no token history, and preserve every User_Record and Refresh_Token_Record.
14. WHEN an authenticated active user calls `POST /api/v1/auth/logout-all`, THE Authentication_Service SHALL increment that User_Record token version exactly once, revoke every active Refresh_Token_Record for that user, append one sanitized Audit_Record, preserve every other user's records, and return HTTP 200 with `sessionsRevoked` equal to the number of records changed from active to revoked in one Transaction.
15. THE Authentication_Service SHALL accept JWT time claims exactly when server validation time is at least `iat - 30` seconds and strictly less than `exp + 30` seconds and reject the token at every other validation time.
16. WHEN refresh-token retention runs, THE Authentication_Service SHALL delete a revoked Refresh_Token_Record no earlier than 30 days after `revokedAt`, delete an unrevoked expired record no earlier than 30 days after `expiresAt`, preserve every ineligible record, and append one sanitized maintenance Audit_Record containing the deleted-record count in one Transaction.
17. IF token generation, persistence, or a required audit write for refresh rotation, reuse detection, or logout-all fails, THEN THE Authentication_Service SHALL roll back every write from the operation, expose zero new tokens or success data, and preserve every pre-request User_Record, Refresh_Token_Record, and Audit_Record value.

#### Requirement 3.3 — Authorization and security controls

**User Story:** As a data owner, I want role and ownership enforcement on every protected operation, so that users access only permitted ORBIT records.

##### Acceptance Criteria

1. THE Authorization_Service SHALL require exactly one `Authorization: Bearer <Access_Token>` credential for every REST endpoint except registration, login, refresh, logout, public tracking, liveness, readiness, and Swagger resources at `/api/docs` when Swagger is enabled.
2. THE Authorization_Service SHALL validate Access_Token signature, issuer, audience, `type: "access"`, required claims, time validity, matching active User_Record, current Role, and exact token version before granting Resource_Scope.
3. IF a protected endpoint has no Bearer credential, THEN THE Authorization_Service SHALL return HTTP 401 with code `AUTHENTICATION_REQUIRED` before controller execution.
4. IF a protected endpoint receives a malformed, invalid, expired, wrong-type, stale-version, or inactive-user Access_Token, THEN THE Authorization_Service SHALL return HTTP 401 with code `INVALID_TOKEN` before controller execution.
5. IF an authenticated Role is absent from the endpoint Role allowlist, THEN THE Authorization_Service SHALL return HTTP 403 with code `FORBIDDEN` before a database mutation.
6. IF a CUSTOMER or COURIER requests an individual resource outside Resource_Scope, THEN THE Authorization_Service SHALL return HTTP 404 with code `RESOURCE_NOT_FOUND` and reveal no existence, owner, assignment, or status field.
7. WHEN a Register_Request is accepted, THE Authorization_Service SHALL assign Role `CUSTOMER` regardless of authenticated state or client intent.
8. IF a public registration body contains `role`, `isActive`, `tokenVersion`, or another field outside Register_Request, THEN THE API_Service SHALL return HTTP 400 with code `VALIDATION_ERROR` and create no account or token.
9. THE Authorization_Service SHALL reserve customer collection administration, courier creation, courier collection administration, user activation changes, assignment and reassignment, aggregate analytics, and audit-log access for ADMIN.
10. THE Authorization_Service SHALL permit a CUSTOMER to access only CUSTOMER self-profile operations and shipment operations for owned shipments.
11. THE Authorization_Service SHALL permit a COURIER to access only COURIER self-profile and availability operations and shipment operations within courier Resource_Scope.
12. THE API_Service SHALL pass only DTO-allowlisted fields and parameter-bound Prisma values to every database operation.
13. THE API_Service SHALL return `Content-Type: application/json` for JSON, `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, and `Referrer-Policy: no-referrer` on every API response.
14. WHERE `NODE_ENV` is `production` and the externally observed request protocol is HTTPS, THE API_Service SHALL return `Strict-Transport-Security: max-age=31536000; includeSubDomains`.
15. IF `NODE_ENV` is `production` and a request carrying a Bearer credential or Refresh_Token is externally observed as HTTP, THEN THE API_Service SHALL reject the request before credential processing and execute no business mutation.
16. WHEN an authenticated user submits the first through 300 REST requests in a rolling 300-second per-user window, THE API_Service SHALL apply no default authenticated rate-limit rejection.
17. IF an authenticated user already submitted 300 REST requests within the preceding 300 seconds, THEN THE API_Service SHALL return HTTP 429 with code `RATE_LIMITED`, a `Retry-After` header equal to the ceiling of seconds until capacity returns, and execute no business mutation.
18. WHEN one source IP submits the first through 100 unauthenticated REST requests in a rolling 300-second window, THE API_Service SHALL apply no default unauthenticated rate-limit rejection.
19. IF one source IP already submitted 100 unauthenticated REST requests within the preceding 300 seconds, THEN THE API_Service SHALL return HTTP 429 with code `RATE_LIMITED`, a `Retry-After` header equal to the ceiling of seconds until capacity returns, and execute no business mutation.
20. WHERE an endpoint-specific limit is lower than the default limit, THE API_Service SHALL enforce the endpoint-specific limit before the default limit.
21. WHEN an administrative mutation succeeds or is denied after authentication, THE Audit_Service SHALL append one sanitized Audit_Record containing request identifier, actor identifier, action, entity type, entity identifier when known, and outcome without a password, token, secret, complete address, exact coordinate, full phone, or full email.

### Phase 4 — Users, Customers, and Couriers

#### Requirement 4.1 — User self-service

**User Story:** As an authenticated user, I want to view and update my account, so that ORBIT has current contact information.

##### Acceptance Criteria

1. WHEN an authenticated active user calls `GET /api/v1/users/me`, THE User_Service SHALL return HTTP 200 with exactly the authenticated User_View and execute zero database writes.
2. WHEN an authenticated active user submits valid User_Profile_Update to `PATCH /api/v1/users/me`, THE User_Service SHALL update only the supplied `firstName`, `lastName`, and `phone` fields, preserve every omitted mutable field, append one sanitized Audit_Record, and return HTTP 200 with the updated User_View after one Transaction commits.
3. IF User_Profile_Update contains an empty object, unknown field, email, Role, activity value, token version, or credential field, THEN THE API_Service SHALL return HTTP 400 with code `VALIDATION_ERROR` and preserve every User_Record and Audit_Record.
4. IF User_Profile_Update would duplicate another User_Record phone, THEN THE User_Service SHALL return HTTP 409 with code `DUPLICATE_RESOURCE` and preserve every User_Record and Audit_Record.
5. WHEN concurrent User_Profile_Update requests claim the same unused phone for different users, THE User_Service SHALL commit exactly one request and return HTTP 409 with code `DUPLICATE_RESOURCE` for every losing request.
6. THE User_Service SHALL treat `id`, `email`, Role, `isActive`, `tokenVersion`, `passwordHash`, `lastLoginAt`, and `createdAt` as immutable through `PATCH /api/v1/users/me`.
7. THE User_Service SHALL exclude `passwordHash`, `tokenVersion`, Refresh_Token_Record data, Audit_Record state, and every other user's fields from self-service responses.
8. IF an inactive user presents an otherwise valid Access_Token to a self-service endpoint, THEN THE Authorization_Service SHALL return HTTP 401 with code `INVALID_TOKEN` before User_Service execution.
9. IF the User_Profile_Update Transaction fails, THEN THE User_Service SHALL preserve the complete pre-request User_Record and Audit_Record state and return an Error_Envelope.

#### Requirement 4.2 — Customer profiles and customer administration

**User Story:** As a customer or administrator, I want customer profile operations, so that shipment ownership is connected to a managed account.

##### Acceptance Criteria

1. WHEN a CUSTOMER calls `GET /api/v1/customers/me`, THE Customer_Service SHALL return HTTP 200 with the Customer_View whose `user.id` equals the authenticated User_Record identifier and execute zero database writes.
2. WHEN a CUSTOMER submits valid Customer_Update to `PATCH /api/v1/customers/me`, THE Customer_Service SHALL set `companyName` to the supplied null or Safe_Text value, append one sanitized Audit_Record, and return HTTP 200 with Customer_View after one Transaction commits.
3. IF Customer_Update omits `companyName`, contains an additional field, or violates the company-name boundary, THEN THE API_Service SHALL return HTTP 400 with code `VALIDATION_ERROR` and preserve Customer_Record and Audit_Record state.
4. WHEN an ADMIN submits valid Register_Request to `POST /api/v1/customers`, THE Customer_Service SHALL normalize email, hash password with bcrypt cost 12, create one active CUSTOMER User_Record and one related Customer_Record, append one sanitized Audit_Record, create zero authentication tokens, and return HTTP 201 with Customer_View after one Transaction commits.
5. IF ADMIN customer creation duplicates normalized email or exact phone, THEN THE Customer_Service SHALL return HTTP 409 with code `DUPLICATE_RESOURCE` and create no User_Record, Customer_Record, Refresh_Token_Record, or Audit_Record.
6. WHEN an ADMIN calls `GET /api/v1/customers` with valid List_Query, THE Customer_Service SHALL return HTTP 200 with paginated Customer_View values filtered by the logical intersection of supplied `isActive`, `createdFrom`, `createdTo`, and `search` filters.
7. WHEN `search` is supplied to `GET /api/v1/customers`, THE Customer_Service SHALL require 1 through 100 characters after trimming and match a case-insensitive substring of normalized email, first name, last name, phone, or company name.
8. THE Customer_Service SHALL allow `sortBy` equal to `createdAt`, `email`, `firstName`, or `companyName`, default to `createdAt desc`, and break equal primary sort values by Customer_Record `id` in the same direction.
9. WHEN an ADMIN calls `GET /api/v1/customers/:customerId` with a canonical UUID identifying a Customer_Record, THE Customer_Service SHALL return HTTP 200 with Customer_View and execute zero database writes.
10. WHEN an ADMIN submits valid Customer_Update to `PATCH /api/v1/customers/:customerId` for an existing Customer_Record, THE Customer_Service SHALL update only `companyName`, append one sanitized Audit_Record, and return HTTP 200 with Customer_View after one Transaction commits.
11. IF `customerId` is not a canonical UUID, THEN THE API_Service SHALL return HTTP 400 with code `VALIDATION_ERROR` before a Customer_Record query.
12. IF a canonical `customerId` identifies no Customer_Record, THEN THE Customer_Service SHALL return HTTP 404 with code `RESOURCE_NOT_FOUND` and preserve every record.
13. IF a non-ADMIN calls a customer administration endpoint, THEN THE Authorization_Service SHALL return HTTP 403 with code `FORBIDDEN` before a Customer_Service query or mutation.
14. THE Customer_Service SHALL create zero Shipment_Record, Address_Record, Delivery_Event_Record, Assignment_Record, or Notification_Record values during customer creation or profile update.
15. IF a customer creation or update Transaction fails, THEN THE Customer_Service SHALL roll back every write from that request and preserve the complete pre-request state.

#### Requirement 4.3 — Courier profiles and availability

**User Story:** As an administrator or courier, I want controlled courier profile and availability operations, so that eligible personnel can receive delivery assignments.

##### Acceptance Criteria

1. WHEN an ADMIN submits valid Courier_Create_Request to `POST /api/v1/couriers`, THE Courier_Service SHALL normalize email, hash password with bcrypt cost 12, create one active COURIER User_Record and one Courier_Record with `isAvailable: true`, append one sanitized Audit_Record, create zero authentication tokens, and return HTTP 201 with Courier_View after one Transaction commits.
2. IF courier creation duplicates normalized email, exact phone, User_Record relation, or employee code, THEN THE Courier_Service SHALL return HTTP 409 with code `DUPLICATE_RESOURCE` and create no User_Record, Courier_Record, Refresh_Token_Record, or Audit_Record.
3. WHEN concurrent courier-creation requests claim the same normalized email, phone, or employee code, THE Courier_Service SHALL commit exactly one request and return HTTP 409 with code `DUPLICATE_RESOURCE` for every losing request.
4. WHEN a COURIER calls `GET /api/v1/couriers/me`, THE Courier_Service SHALL return HTTP 200 with the Courier_View whose `user.id` equals the authenticated User_Record identifier and execute zero database writes.
5. WHEN a COURIER submits exactly `{ "isAvailable": true }` or `{ "isAvailable": false }` to `PATCH /api/v1/couriers/me/availability`, THE Courier_Service SHALL update only the authenticated Courier_Record `isAvailable` value, append one sanitized Audit_Record, and return HTTP 200 with Courier_View after one Transaction commits.
6. IF a courier availability body omits `isAvailable`, supplies a non-boolean value, or contains an additional field, THEN THE API_Service SHALL return HTTP 400 with code `VALIDATION_ERROR` and preserve Courier_Record, Assignment_Record, and Audit_Record state.
7. WHEN courier availability changes while the courier has an active assignment, THE Courier_Service SHALL preserve the active Assignment_Record, Shipment_Record `currentCourierId`, and Shipment_Status.
8. WHEN an ADMIN calls `GET /api/v1/couriers` with valid List_Query, THE Courier_Service SHALL return HTTP 200 with paginated Courier_View values filtered by the logical intersection of supplied `isActive`, `isAvailable`, `vehicleType`, `createdFrom`, `createdTo`, and `search` filters.
9. WHEN `search` is supplied to `GET /api/v1/couriers`, THE Courier_Service SHALL require 1 through 100 characters after trimming and match a case-insensitive substring of normalized email, first name, last name, phone, employee code, or vehicle plate.
10. THE Courier_Service SHALL allow `sortBy` equal to `createdAt`, `employeeCode`, `firstName`, or `isAvailable`, default to `createdAt desc`, and break equal primary sort values by Courier_Record `id` in the same direction.
11. WHEN an ADMIN calls `GET /api/v1/couriers/:courierId` with a canonical UUID identifying a Courier_Record, THE Courier_Service SHALL return HTTP 200 with Courier_View and execute zero database writes.
12. WHEN an ADMIN submits valid Courier_Update_Request to `PATCH /api/v1/couriers/:courierId`, THE Courier_Service SHALL update only supplied `employeeCode`, `vehicleType`, and `vehiclePlate` fields, preserve omitted fields, append one sanitized Audit_Record, and return HTTP 200 with Courier_View after one Transaction commits.
13. IF Courier_Update_Request would duplicate another Courier_Record employee code, THEN THE Courier_Service SHALL return HTTP 409 with code `DUPLICATE_RESOURCE` and preserve Courier_Record and Audit_Record state.
14. IF `courierId` is malformed, THEN THE API_Service SHALL return HTTP 400 with code `VALIDATION_ERROR` before a Courier_Record query.
15. IF a canonical `courierId` identifies no Courier_Record, THEN THE Courier_Service SHALL return HTTP 404 with code `RESOURCE_NOT_FOUND` and preserve every record.
16. IF a user-status body differs from exactly `{ "isActive": true }` or `{ "isActive": false }`, THEN THE API_Service SHALL return HTTP 400 with code `VALIDATION_ERROR` and preserve User_Record, Refresh_Token_Record, Assignment_Record, Shipment_Record, and Audit_Record state.
17. IF `userId` is not a canonical UUID, THEN THE API_Service SHALL return HTTP 400 with code `VALIDATION_ERROR` before a User_Record query.
18. IF a canonical `userId` identifies no User_Record, THEN THE Admin_Service SHALL return HTTP 404 with code `RESOURCE_NOT_FOUND` and preserve every record.
19. WHEN an ADMIN submits exactly `{ "isActive": false }` for an active User_Record through `PATCH /api/v1/admin/users/:userId/status`, THE Admin_Service SHALL set `isActive` to false, increment token version exactly once, revoke every active Refresh_Token_Record for that user, append one sanitized Audit_Record, and return HTTP 200 with User_View after one Transaction commits.
20. WHEN an ADMIN submits exactly `{ "isActive": true }` for an inactive User_Record through `PATCH /api/v1/admin/users/:userId/status`, THE Admin_Service SHALL set `isActive` to true, preserve token version and refresh-token history, append one sanitized Audit_Record, and return HTTP 200 with User_View after one Transaction commits.
21. WHEN an ADMIN submits the persisted `isActive` value to `PATCH /api/v1/admin/users/:userId/status`, THE Admin_Service SHALL return HTTP 200 with unchanged User_View and create zero token, user, or audit mutations.
22. IF an ADMIN attempts to deactivate a courier assigned to a shipment in `PICKED_UP`, `IN_TRANSIT`, or `OUT_FOR_DELIVERY`, THEN THE Admin_Service SHALL return HTTP 409 with code `ASSIGNMENT_CONFLICT` and preserve User_Record, Courier_Record, Refresh_Token_Record, Assignment_Record, Shipment_Record, and Audit_Record state.
23. IF a non-ADMIN calls a courier administration or user-status endpoint, THEN THE Authorization_Service SHALL return HTTP 403 with code `FORBIDDEN` before a Courier_Service or Admin_Service query or mutation.
24. THE Courier_Service SHALL expose zero COURIER-authorized operations that mutate employee code, vehicle type, vehicle plate, Role, user activity, user email, or token version.
25. IF a courier creation, update, availability, activation, or deactivation Transaction fails, THEN THE ORBIT_Backend SHALL roll back every write from that request and preserve the complete pre-request state.

### Phase 5 — Shipments, Tracking, and Lifecycle

#### Requirement 5.1 — Shipment creation and mutation

**User Story:** As a customer, I want to create and correct shipment details before fulfillment, so that ORBIT can deliver a valid package to the intended destination.

##### Acceptance Criteria

1. WHEN a CUSTOMER submits valid Shipment_Create_Request to `POST /api/v1/shipments`, THE Shipment_Service SHALL derive `customerId` from the authenticated CUSTOMER and create one Shipment_Record with status `CREATED`, version 1, null current courier, null lifecycle timestamps, one PICKUP Address_Record, and one DELIVERY Address_Record.
2. WHEN shipment creation commits, THE ORBIT_Backend SHALL create sequence 1 as a PUBLIC `STATUS_CHANGED` Delivery_Event_Record with null `fromStatus`, `toStatus: "CREATED"`, the authenticated customer actor, and `occurredAt` equal to server receipt time and create one sanitized shipment-creation Audit_Record in the same Transaction.
3. WHEN the shipment-creation Transaction commits, THE Shipment_Service SHALL return HTTP 201 with Shipment_Detail_View and create zero Assignment_Record, Courier_Location_Record, Refresh_Token_Record, or Notification_Record values.
4. IF Shipment_Create_Request contains customer, courier, status, tracking number, lifecycle timestamp, identifier, version, audit, event, or assignment fields, THEN THE API_Service SHALL return HTTP 400 with code `VALIDATION_ERROR` and create no shipment-related record.
5. THE Shipment_Service SHALL generate each tracking number from a cryptographically secure random source in uppercase format `^ORB-[A-Z0-9]{12}$` and submit no client-controlled tracking-number character to persistence.
6. WHEN a generated tracking number conflicts with an existing Shipment_Record, THE Shipment_Service SHALL generate and attempt a new candidate until one insert succeeds or five total candidate inserts have conflicted.
7. IF five generated tracking-number candidates conflict during one creation request, THEN THE Shipment_Service SHALL roll back every shipment, address, event, and audit write and return HTTP 503 with code `INTERNAL_ERROR`.
8. IF pickup and delivery values become identical after trimming, Unicode case folding, and internal-whitespace collapse for `line1`, nullable `line2`, `city`, `stateOrProvince`, `postalCode`, and `countryCode`, THEN THE Shipment_Service SHALL return HTTP 400 with code `VALIDATION_ERROR` and create no shipment-related record.
9. WHEN the owner submits valid Shipment_Update_Request for a `CREATED` shipment with a version equal to the persisted version, THE Shipment_Service SHALL replace only supplied service-level, complete package, complete pickup-address, and complete delivery-address values, preserve every omitted top-level field, increment version from `v` to `v + 1`, append one sanitized Audit_Record, and return HTTP 200 with Shipment_Detail_View after one Transaction commits.
10. WHEN an ADMIN submits valid Shipment_Update_Request for a shipment in `CREATED`, `CONFIRMED`, or `ASSIGNED` with a version equal to the persisted version, THE Shipment_Service SHALL replace only supplied service-level, complete package, complete pickup-address, and complete delivery-address values, preserve every omitted top-level field, increment version from `v` to `v + 1`, append one sanitized Audit_Record, and return HTTP 200 with Shipment_Detail_View after one Transaction commits.
11. IF Shipment_Update_Request version differs from the persisted version after Resource_Scope evaluation, THEN THE Shipment_Service SHALL return HTTP 409 with code `VERSION_CONFLICT` and preserve Shipment_Record, Address_Record, Delivery_Event_Record, Notification_Record, Assignment_Record, and Audit_Record state.
12. WHEN two or more valid shipment updates concurrently submit the same persisted version, THE Shipment_Service SHALL commit at most one update, increment version exactly once, and return HTTP 409 with code `VERSION_CONFLICT` for every losing request without a losing-request audit record.
13. IF a CUSTOMER attempts an update while the persisted status differs from `CREATED`, THEN THE Shipment_Service SHALL return HTTP 409 with code `INVALID_TRANSITION` and preserve every shipment-related record.
14. IF an ADMIN attempts an update while the persisted status is `PICKED_UP`, `IN_TRANSIT`, `OUT_FOR_DELIVERY`, `DELIVERED`, `CANCELLED`, `DELIVERY_FAILED`, or `RETURNED`, THEN THE Shipment_Service SHALL return HTTP 409 with code `INVALID_TRANSITION` and preserve every shipment-related record.
15. THE Shipment_Service SHALL treat shipment identifier, tracking number, owner, current courier, status, version except the server increment, lifecycle timestamps, assignment history, event history, and audit history as immutable through `PATCH /api/v1/shipments/:shipmentId`.
16. IF a shipment update produces pickup and delivery addresses equal under the normalization in criterion 8, THEN THE Shipment_Service SHALL return HTTP 400 with code `VALIDATION_ERROR` and preserve Shipment_Record, Address_Record, Delivery_Event_Record, Notification_Record, Assignment_Record, and Audit_Record state.
17. IF an authenticated CUSTOMER requests creation for another customer or a COURIER requests shipment creation, THEN THE Authorization_Service SHALL return HTTP 403 with code `FORBIDDEN` and create no shipment-related record.
18. IF any required shipment, address, event, or audit write fails, THEN THE Shipment_Service SHALL roll back every write from the creation or update Transaction, return an Error_Envelope, and emit no success Socket.IO event.

#### Requirement 5.2 — Shipment reads, lists, filters, and tracking timeline

**User Story:** As an authorized ORBIT user, I want scoped shipment retrieval and tracking history, so that I can monitor relevant deliveries.

##### Acceptance Criteria

1. WHEN a CUSTOMER calls `GET /api/v1/shipments`, THE Shipment_Service SHALL return only Shipment_Summary_View values whose `customerId` equals the authenticated Customer_Record identifier.
2. WHEN a COURIER calls `GET /api/v1/shipments`, THE Shipment_Service SHALL return only Shipment_Summary_View values having at least one Assignment_Record for the authenticated Courier_Record.
3. WHEN an ADMIN calls `GET /api/v1/shipments`, THE Shipment_Service SHALL permit every Shipment_Record to enter the filtered result.
4. WHEN a permitted Role supplies shipment filters, THE Shipment_Service SHALL apply the logical intersection of exact `status`, exact `serviceLevel`, exact uppercase `trackingNumber`, inclusive `createdFrom`, inclusive `createdTo`, inclusive `estimatedDeliveryFrom`, and inclusive `estimatedDeliveryTo` values after applying Resource_Scope.
5. WHERE the caller is ADMIN, THE Shipment_Service SHALL apply optional exact `customerId` and exact current-or-historical `courierId` filters to `GET /api/v1/shipments`.
6. IF a non-ADMIN supplies `customerId` or `courierId`, THEN THE API_Service SHALL return HTTP 400 with code `VALIDATION_ERROR`.
7. THE Shipment_Service SHALL allow `sortBy` equal to `createdAt`, `updatedAt`, `estimatedDeliveryAt`, `status`, or `trackingNumber`, default to `createdAt desc`, and break equal primary sort values by Shipment_Record `id` in the same direction.
8. WHEN a scoped shipment collection request succeeds, THE Shipment_Service SHALL return HTTP 200 with paginated Shipment_Summary_View data and exact List_Query metadata.
9. WHEN the owner, a courier with an active Assignment_Record, or ADMIN calls `GET /api/v1/shipments/:shipmentId`, THE Shipment_Service SHALL return HTTP 200 with Shipment_Detail_View.
10. WHEN a courier having only an ended Assignment_Record calls `GET /api/v1/shipments/:shipmentId`, THE Shipment_Service SHALL return HTTP 200 with shipment and timeline fields but restrict each address to city, stateOrProvince, postalCode, and countryCode and omit contact name, phone, street lines, and instructions.
11. WHEN the owner calls `GET /api/v1/shipments/:shipmentId`, THE Shipment_Service SHALL include Assigned_Courier_View and omit courier email and phone.
12. WHEN the owner, courier with an active Assignment_Record, or ADMIN receives Shipment_Detail_View, THE Shipment_Service SHALL include both complete Address_Value objects.
13. WHEN an authorized user calls `GET /api/v1/shipments/:shipmentId/tracking`, THE Event_Service SHALL return HTTP 200 with Tracking_Timeline_View events ordered by `sequence asc` without pagination.
14. WHERE the caller is the owner, THE Event_Service SHALL include only PUBLIC Delivery_Event_Record values for the owned shipment.
15. WHERE the caller is a courier with an active or ended Assignment_Record or ADMIN, THE Event_Service SHALL include PUBLIC and INTERNAL Delivery_Event_Record values for the scoped shipment.
16. IF `shipmentId` is not a canonical UUID, THEN THE API_Service SHALL return HTTP 400 with code `VALIDATION_ERROR` before a Shipment_Record query.
17. IF a canonical shipment identifier is absent or outside CUSTOMER or COURIER Resource_Scope, THEN THE Shipment_Service SHALL return HTTP 404 with code `RESOURCE_NOT_FOUND` and reveal no owner, assignment, status, event, or address field.
18. THE Shipment_Service SHALL exclude password hashes, token values, token claims, token versions, Audit_Record state, exact courier locations, unrelated user data, and internal database foreign-key fields replaced by nested views from every shipment response.
19. WHEN any shipment collection, detail, or tracking read succeeds, THE Shipment_Service SHALL execute zero database writes and preserve every shipment, address, event, assignment, notification, audit, and token record.
20. IF a shipment date range has `createdFrom > createdTo` or `estimatedDeliveryFrom > estimatedDeliveryTo`, THEN THE API_Service SHALL return HTTP 400 with code `VALIDATION_ERROR` and execute no shipment query.

#### Requirement 5.3 — Lifecycle transitions and business rules

**User Story:** As a shipment participant, I want controlled status transitions, so that tracking history reflects an authorized and valid delivery progression.

##### Acceptance Criteria

1. THE Lifecycle_Service SHALL permit `PATCH /api/v1/shipments/:shipmentId/status` for exactly these persisted source-target and actor combinations: owner or ADMIN for `CREATED → CONFIRMED`, `CREATED → CANCELLED`, and `CONFIRMED → CANCELLED`; courier on the active assignment or ADMIN for `ASSIGNED → PICKED_UP`, `PICKED_UP → IN_TRANSIT`, `IN_TRANSIT → OUT_FOR_DELIVERY`, `OUT_FOR_DELIVERY → DELIVERED`, and `OUT_FOR_DELIVERY → DELIVERY_FAILED`; and ADMIN for `ASSIGNED → CANCELLED`, `DELIVERY_FAILED → OUT_FOR_DELIVERY`, and `DELIVERY_FAILED → RETURNED`.
2. THE Lifecycle_Service SHALL reserve `CONFIRMED → ASSIGNED` for successful Assignment_Service execution through `POST /api/v1/shipments/:shipmentId/assign` and reject `ASSIGNED` as a target of Status_Transition_Request.
3. IF the referenced shipment is absent or an authenticated CUSTOMER or COURIER is outside mutation Resource_Scope for the shipment, THEN THE Authorization_Service SHALL return HTTP 404 with code `RESOURCE_NOT_FOUND` and preserve shipment, timestamp, assignment, event, notification, and audit state.
4. IF Status_Transition_Request violates DTO syntax, type, field allowlist, enumeration, length, or conditional-field rules, THEN THE API_Service SHALL return HTTP 400 with code `VALIDATION_ERROR` before version or transition evaluation and preserve every domain record.
5. IF a validated in-scope Status_Transition_Request version differs from the persisted Shipment_Record version, THEN THE Lifecycle_Service SHALL return HTTP 409 with code `VERSION_CONFLICT` before transition evaluation and preserve shipment, timestamp, assignment, event, notification, and audit state.
6. WHEN two or more otherwise valid lifecycle or assignment operations concurrently target the same persisted version, THE Persistence_Layer SHALL commit at most one operation, increment version exactly once, and return HTTP 409 with code `VERSION_CONFLICT` for every operation losing solely because of the version race without a losing-operation side effect.
7. IF validation, Resource_Scope, and version checks succeed but the persisted source-target pair, actor relationship, or required operation differs from criterion 1 or 2, THEN THE Lifecycle_Service SHALL return HTTP 409 with code `INVALID_TRANSITION` and preserve shipment, timestamp, assignment, event, notification, and audit state.
8. WHILE an in-scope shipment has Terminal_Status, WHEN an authenticated actor submits a validated Status_Transition_Request with the persisted version, THE Lifecycle_Service SHALL return HTTP 409 with code `INVALID_TRANSITION` and preserve shipment, timestamp, assignment, event, notification, and audit state.
9. IF a validated Status_Transition_Request target equals the persisted Shipment_Status, THEN THE Lifecycle_Service SHALL return HTTP 409 with code `INVALID_TRANSITION` and preserve every domain record.
10. WHEN Status_Transition_Request targets `CANCELLED`, THE Lifecycle_Service SHALL require `reasonCode` as one Cancellation_Reason and require `note` as Safe_Text from 1 through 500 characters when `reasonCode` is `OTHER`.
11. WHEN Status_Transition_Request targets `DELIVERY_FAILED`, THE Lifecycle_Service SHALL require `reasonCode` as one Delivery_Failure_Reason and require `note` as Safe_Text from 1 through 500 characters when `reasonCode` is `OTHER`.
12. WHEN Status_Transition_Request targets `RETURNED`, THE Lifecycle_Service SHALL require `reasonCode` as one Return_Reason and require `note` as Safe_Text from 1 through 500 characters when `reasonCode` is `OTHER`.
13. WHEN Status_Transition_Request targets `DELIVERED`, THE Lifecycle_Service SHALL require `deliveredTo` as Person_Name and permit optional `note` as Safe_Text through 500 characters.
14. IF Status_Transition_Request supplies `reasonCode` for a target other than `CANCELLED`, `DELIVERY_FAILED`, or `RETURNED`, supplies a reason outside the target-specific enumeration, omits a target-required reason, omits a required `OTHER` note, or supplies `deliveredTo` for a target other than `DELIVERED`, THEN THE Lifecycle_Service SHALL return HTTP 400 with code `VALIDATION_ERROR` and preserve every domain record.
15. WHEN a matrix-authorized Status_Transition_Request with matching version commits, THE Lifecycle_Service SHALL set status to the requested target, increment version exactly from submitted `v` to `v + 1`, append one sanitized Audit_Record, commit every timestamp, event, notification, and assignment effect in one Transaction, and return HTTP 200 with updated Shipment_Detail_View after commit.
16. WHEN an accepted transition first reaches `CONFIRMED`, `PICKED_UP`, `IN_TRANSIT`, `OUT_FOR_DELIVERY`, `DELIVERED`, `CANCELLED`, `DELIVERY_FAILED`, or `RETURNED`, THE Lifecycle_Service SHALL set only the correspondingly named lifecycle timestamp from null to server receipt time and preserve every other lifecycle timestamp.
17. WHEN an accepted reattempt reaches `OUT_FOR_DELIVERY` or a later accepted attempt reaches `DELIVERY_FAILED`, THE Lifecycle_Service SHALL replace only `outForDeliveryAt` or `deliveryFailedAt`, respectively, with current server receipt time and preserve each earlier occurrence in Delivery_Event_Record history.
18. THE Lifecycle_Service SHALL use API server receipt time for every lifecycle timestamp and accept no client-supplied lifecycle timestamp.
19. WHEN a Status_Transition_Request commits, THE Event_Service SHALL append exactly one PUBLIC `STATUS_CHANGED` Delivery_Event_Record with the next contiguous sequence, persisted source in `fromStatus`, accepted target in `toStatus`, authenticated actor identifier, server receipt time in `occurredAt`, supplied target-applicable reason or null, and a non-empty description derived from the target status and containing the supplied note when present.
20. WHEN a transition to `DELIVERED` commits, THE Event_Service SHALL append exactly one additional PUBLIC `PROOF_OF_DELIVERY` Delivery_Event_Record immediately after the `STATUS_CHANGED` event with the same actor and occurrence time and a description containing the supplied Person_Name and no signature image or additional PII.
21. WHEN a Status_Transition_Request commits, THE Notification_Service SHALL create one `SHIPMENT_STATUS` Notification_Record for the owner and one for the courier whose assignment was active before the transition when that courier differs from the initiating user, using deterministic event-recipient-type deduplication keys in the same Transaction.
22. WHEN a transition to `DELIVERY_FAILED` commits, THE Notification_Service SHALL additionally create one `DELIVERY_EXCEPTION` Notification_Record for the owner and one for each active ADMIN User_Record using deterministic event-recipient-type deduplication keys in the same Transaction.
23. WHEN a transition reaches `DELIVERED`, `CANCELLED`, or `RETURNED`, THE Assignment_Service SHALL set `currentCourierId` to null and close the zero or one active Assignment_Record with server receipt time, the authenticated actor in `endedByUserId`, and end reason `DELIVERED`, `CANCELLED`, or `RETURNED`, respectively, in the transition Transaction.
24. WHEN a transition reaches `DELIVERY_FAILED`, THE Assignment_Service SHALL preserve the active Assignment_Record and `currentCourierId` for the authorized `OUT_FOR_DELIVERY` reattempt or `RETURNED` decision.
25. WHEN an accepted `DELIVERY_FAILED → OUT_FOR_DELIVERY → DELIVERY_FAILED` cycle repeats, THE Lifecycle_Service SHALL permit each matrix-authorized cycle with a matching version and maintain strictly increasing event sequences without imposing an attempt-count limit.
26. IF any required shipment, lifecycle timestamp, assignment, event, notification, or audit write fails before commit, THEN THE ORBIT_Backend SHALL roll back every write from the operation, preserve the complete pre-request domain state, return an Error_Envelope, and emit no success response or Socket.IO domain event.

### Phase 6 — Delivery Events, Notifications, Audit, and Transactional Consistency

#### Requirement 6.1 — Delivery events

**User Story:** As an authorized shipment participant, I want a trustworthy event timeline, so that operational context and status history are reviewable.

##### Acceptance Criteria

1. THE Event_Service SHALL accept Manual_Event_Request only from an ADMIN for a shipment outside Terminal_Status or from the COURIER named by the shipment's active Assignment_Record.
2. IF a CUSTOMER calls `POST /api/v1/shipments/:shipmentId/events`, THEN THE Authorization_Service SHALL return HTTP 403 with code `FORBIDDEN` before an event query or mutation.
3. IF a canonical `shipmentId` identifies no Shipment_Record or a COURIER is not named by the shipment's active Assignment_Record, THEN THE Event_Service SHALL return HTTP 404 with code `RESOURCE_NOT_FOUND` and preserve Delivery_Event_Record, Notification_Record, and Audit_Record state.
4. WHILE a shipment has Terminal_Status, WHEN an ADMIN submits a validated Manual_Event_Request, THE Event_Service SHALL return HTTP 409 with code `INVALID_TRANSITION` and preserve Delivery_Event_Record, Notification_Record, and Audit_Record state.
5. IF `shipmentId` is not a canonical UUID or Manual_Event_Request contains a type other than `NOTE` or `EXCEPTION`, an unknown field, an invalid visibility, text outside Manual_Event_Request boundaries, or a malformed occurrence time, THEN THE API_Service SHALL return HTTP 400 with code `VALIDATION_ERROR` and preserve Delivery_Event_Record, Notification_Record, and Audit_Record state.
6. THE Event_Service SHALL accept supplied `occurredAt` values in the inclusive interval from 24 hours before server receipt time through 5 minutes after server receipt time.
7. IF a supplied `occurredAt` is outside the interval in criterion 6, THEN THE Event_Service SHALL return HTTP 400 with code `VALIDATION_ERROR` and preserve Delivery_Event_Record, Notification_Record, and Audit_Record state.
8. WHEN Manual_Event_Request omits `occurredAt`, THE Event_Service SHALL set Delivery_Event_Record `occurredAt` to server receipt time.
9. WHEN an authorized Manual_Event_Request passes validation, THE Event_Service SHALL append exactly one Delivery_Event_Record containing the requested type, description, visibility, nullable location text, authenticated actor identifier, accepted occurrence time, and next shipment sequence.
10. WHEN the manual-event Transaction commits, THE Event_Service SHALL return HTTP 201 with Success_Envelope data containing the committed Delivery_Event_Record.
11. WHEN a manual `NOTE` event commits, THE Notification_Service SHALL create zero Notification_Record values for the `NOTE` event.
12. WHEN a manual event commits, THE Audit_Service SHALL append exactly one sanitized Audit_Record in the same Transaction as the Delivery_Event_Record and every Notification_Record required by Requirement 6.2.
13. THE Event_Service SHALL maintain shipment event sequences equal to every integer from 1 through the shipment's Delivery_Event_Record count with no duplicate or omitted integer.
14. WHEN two or more event-producing Transactions for one shipment commit concurrently, THE Event_Service SHALL assign distinct sequences covering the consecutive integers immediately after the pre-Transaction maximum sequence.
15. IF an event-producing Transaction rolls back, THEN THE Event_Service SHALL preserve the pre-Transaction event sequence set without a persisted sequence gap.
16. THE Event_Service SHALL preserve every committed Delivery_Event_Record field and SHALL expose no REST operation that updates or deletes a Delivery_Event_Record.
17. WHEN an owner, a COURIER with an active or ended Assignment_Record, or an ADMIN calls `GET /api/v1/shipments/:shipmentId/events` with valid List_Query, THE Event_Service SHALL return HTTP 200 with paginated Delivery_Event_Record data within Resource_Scope.
18. WHERE the caller is the shipment owner, THE Event_Service SHALL include only Delivery_Event_Record values with visibility `PUBLIC`.
19. WHERE the caller is a COURIER with an active or ended Assignment_Record or an ADMIN, THE Event_Service SHALL include Delivery_Event_Record values with visibility `PUBLIC` or `INTERNAL`.
20. WHEN event collection filters are supplied, THE Event_Service SHALL apply the logical intersection of exact `type`, exact `visibility`, inclusive `occurredFrom`, and inclusive `occurredTo` after applying Resource_Scope and visibility restrictions.
21. THE Event_Service SHALL allow event collection `sortBy` equal to `sequence` or `occurredAt`, default to `sequence desc`, and break equal `occurredAt` values by `sequence` in the requested sort direction.
22. IF an event collection query contains an unsupported field, unsupported sort value, malformed value, or `occurredFrom` later than `occurredTo`, THEN THE API_Service SHALL return HTTP 400 with code `VALIDATION_ERROR` and execute no event query or mutation.
23. WHEN an event collection read succeeds, THE Event_Service SHALL execute zero database writes and preserve every domain record.

#### Requirement 6.2 — Persisted in-application notifications

**User Story:** As an ORBIT user, I want persisted in-application shipment notifications, so that I can review relevant changes even after a real-time disconnection.

##### Acceptance Criteria

1. THE Notification_Service SHALL use persisted Notification_Record values and post-commit Socket.IO delivery as the only version-1 notification channels.
2. THE Notification_Service SHALL create zero email messages, SMS messages, mobile push requests, web push requests, or external notification-provider requests.
3. WHEN a Status_Transition_Request commits, THE Notification_Service SHALL create exactly one `SHIPMENT_STATUS` Notification_Record for the owner and exactly one `SHIPMENT_STATUS` Notification_Record for the COURIER on the assignment active before the transition when that courier exists and differs from the initiating user.
4. WHEN an assignment commits, THE Notification_Service SHALL create exactly one `SHIPMENT_STATUS` Notification_Record for the owner and exactly one `COURIER_ASSIGNMENT` Notification_Record for the newly assigned courier.
5. WHEN a reassignment commits, THE Notification_Service SHALL create exactly one `SHIPMENT_STATUS` Notification_Record for the owner, exactly one `COURIER_ASSIGNMENT` Notification_Record for the previously assigned courier, and exactly one `COURIER_ASSIGNMENT` Notification_Record for the newly assigned courier.
6. WHEN a transition to `DELIVERY_FAILED` commits, THE Notification_Service SHALL create exactly one additional `DELIVERY_EXCEPTION` Notification_Record for the owner and exactly one `DELIVERY_EXCEPTION` Notification_Record for every active ADMIN User_Record at commit time.
7. WHEN a manual `EXCEPTION` event commits, THE Notification_Service SHALL create exactly one `DELIVERY_EXCEPTION` Notification_Record for the owner and exactly one `DELIVERY_EXCEPTION` Notification_Record for every active ADMIN User_Record at commit time.
8. THE Notification_Service SHALL create no recipient outside the sets in criteria 3 through 7 for the corresponding event.
9. WHEN a Notification_Record results from a Delivery_Event_Record, THE Notification_Service SHALL set `shipmentId` and `deliveryEventId` to the identifiers of the source shipment and source event.
10. THE Notification_Service SHALL set `deduplicationKey` to `event:{deliveryEventId}:recipient:{userId}:type:{Notification_Type}` for every event-derived Notification_Record.
11. THE Notification_Service SHALL persist at most one Notification_Record for each combination of Delivery_Event_Record, recipient User_Record, and Notification_Type under concurrent or repeated creation attempts.
12. WHEN an authenticated user calls `GET /api/v1/notifications` with valid List_Query, THE Notification_Service SHALL return HTTP 200 with paginated Notification_View values whose `userId` equals the authenticated User_Record identifier.
13. WHEN notification filters are supplied, THE Notification_Service SHALL apply the logical intersection of `unread: true` as `readAt` null, `unread: false` as `readAt` non-null, exact `type`, inclusive `createdFrom`, and inclusive `createdTo`.
14. THE Notification_Service SHALL allow notification collection `sortBy` equal to `createdAt`, `readAt`, or `type`, default to `createdAt desc`, and break equal primary sort values by Notification_Record `id` in the requested sort direction.
15. IF a notification collection query contains an unsupported field, unsupported sort value, malformed value, or `createdFrom` later than `createdTo`, THEN THE API_Service SHALL return HTTP 400 with code `VALIDATION_ERROR` and execute no notification query or mutation.
16. WHEN an authenticated user calls `GET /api/v1/notifications/unread-count`, THE Notification_Service SHALL return HTTP 200 with Success_Envelope data containing `count` equal to the number of Notification_Record values for the authenticated user with null `readAt` at query time.
17. WHEN an authenticated user calls `GET /api/v1/notifications/unread-count`, THE Notification_Service SHALL execute zero database writes.
18. WHEN an authenticated user calls `PATCH /api/v1/notifications/:notificationId/read` for an unread owned notification, THE Notification_Service SHALL set `readAt` to server receipt time exactly once and return HTTP 200 with the resulting Notification_View after the Transaction commits.
19. WHEN an authenticated user calls `PATCH /api/v1/notifications/:notificationId/read` for an already read owned notification, THE Notification_Service SHALL preserve the original `readAt`, execute zero database writes, and return HTTP 200 with Notification_View.
20. IF `notificationId` is not a canonical UUID, THEN THE API_Service SHALL return HTTP 400 with code `VALIDATION_ERROR` before a Notification_Record query.
21. IF a canonical `notificationId` identifies no Notification_Record or identifies a Notification_Record for another user, THEN THE Notification_Service SHALL return HTTP 404 with code `RESOURCE_NOT_FOUND` and preserve every Notification_Record.
22. WHEN an authenticated user calls `PATCH /api/v1/notifications/read-all`, THE Notification_Service SHALL set every null `readAt` belonging to the authenticated user to one common server receipt time and return HTTP 200 with Success_Envelope data containing `updatedCount` equal to the number of changed records after one Transaction commits.
23. WHEN an authenticated user calls `PATCH /api/v1/notifications/read-all` with zero unread owned notifications, THE Notification_Service SHALL execute zero database writes and return HTTP 200 with `updatedCount: 0`.
24. THE Notification_Service SHALL preserve every Notification_Record field except the one-time null-to-timestamp change of `readAt` and SHALL expose no REST operation that deletes a Notification_Record.
25. IF a notification-read Transaction fails, THEN THE Notification_Service SHALL roll back every `readAt` change and return an Error_Envelope containing no success data.
26. WHEN two or more concurrent read requests target one unread owned Notification_Record, THE Notification_Service SHALL persist exactly one null-to-timestamp `readAt` change and return the same persisted `readAt` in every successful Notification_View response.

#### Requirement 6.3 — Audit integrity and atomic side effects

**User Story:** As an auditor, I want immutable sanitized change history and atomic domain side effects, so that ORBIT actions can be reconstructed without exposing secrets.

##### Acceptance Criteria

1. THE Audit_Service SHALL append exactly one Audit_Record for each accepted registration, login success, refresh-token reuse detection, logout-all, password change, user activity change, profile change, shipment creation, shipment update, status transition, manual event, assignment, reassignment, accepted location update, QR resolution, and AI invocation outcome.
2. THE Audit_Service SHALL derive Audit_Record `action`, `entityType`, and `entityId` from server-controlled operation and record identifiers rather than client-supplied labels.
3. THE Audit_Service SHALL omit fields named `password`, `passwordHash`, `currentPassword`, `newPassword`, `accessToken`, `refreshToken`, `token`, `tokenHash`, `authorization`, `cookie`, `jti`, `jwt`, `secret`, `DATABASE_URL`, `JWT_ACCESS_SECRET`, or `JWT_REFRESH_SECRET` from `beforeState` and `afterState` at every nesting depth using case-insensitive field-name comparison.
4. THE Audit_Service SHALL omit `email`, `phone`, `contactName`, `contactPhone`, `line1`, `line2`, `postalCode`, `instructions`, `latitude`, `longitude`, `accuracyMeters`, `headingDegrees`, and `speedMetersPerSecond` from `beforeState` and `afterState` at every nesting depth using case-insensitive field-name comparison.
5. THE Audit_Service SHALL omit raw authorization headers, cookies, request bodies, response bodies, JWT claims, complete addresses, exact coordinates, full phone values, and full email values from Audit_Record state.
6. THE Audit_Service SHALL preserve every committed Audit_Record field and SHALL expose no public or authenticated REST operation that updates or deletes an Audit_Record.
7. WHEN a business operation requires one or more shipment, lifecycle timestamp, event, assignment, location, notification, refresh-token, user, customer, courier, address, or audit writes, THE ORBIT_Backend SHALL perform every required write in one Transaction.
8. IF any required database write in a Transaction fails before commit, THEN THE ORBIT_Backend SHALL roll back every write in that Transaction, preserve the complete pre-request domain state, return an Error_Envelope, and perform zero Socket.IO domain-event emissions for the failed operation.
9. WHEN a Transaction commits, THE ORBIT_Backend SHALL make committed records observable to subsequent REST reads before the Realtime_Gateway emits a corresponding Socket.IO domain event.
10. IF a post-commit Socket.IO emission fails, THEN THE ORBIT_Backend SHALL preserve the committed database state and use persisted REST resources as the authoritative recovery source.
11. WHEN a shipment update, lifecycle transition, assignment, or reassignment submits version `v`, THE Persistence_Layer SHALL condition the Shipment_Record mutation on both the shipment identifier and persisted version `v` and increment version to `v + 1` in the same database statement or Transaction.
12. IF an in-scope shipment mutation affects zero Shipment_Record values because persisted version differs from submitted version, THEN THE ORBIT_Backend SHALL return HTTP 409 with code `VERSION_CONFLICT` and create zero mutation-specific shipment, timestamp, event, assignment, notification, or audit changes.
13. WHEN two or more valid operations concurrently submit the same persisted Shipment_Record version, THE Persistence_Layer SHALL commit at most one operation for that version and return HTTP 409 with code `VERSION_CONFLICT` for every operation losing the version race.
14. THE Audit_Service SHALL set `requestId` to the originating HTTP request identifier for every Audit_Record created during an HTTP request.
15. WHEN a non-HTTP maintenance operation creates an Audit_Record, THE Audit_Service SHALL set `requestId` to a generated correlation identifier unique to the maintenance execution.

### Phase 7 — Assignment and Courier Location

#### Requirement 7.1 — Assignment and reassignment

**User Story:** As an administrator, I want to assign eligible couriers to confirmed shipments, so that responsibility is explicit and historically traceable.

##### Acceptance Criteria

1. IF a body submitted to `POST /api/v1/shipments/:shipmentId/assign` differs from exactly `{ "courierId": UUID, "version": Optimistic_Version }` or a body submitted to `POST /api/v1/shipments/:shipmentId/reassign` differs from exactly `{ "courierId": UUID, "version": Optimistic_Version, "reason": Safe_Text }`, THEN THE API_Service SHALL return HTTP 400 with code `VALIDATION_ERROR` and preserve Shipment_Record, Assignment_Record, Delivery_Event_Record, Notification_Record, and Audit_Record state.
2. THE Assignment_Service SHALL require reassignment `reason` to contain from 1 through 500 characters after Safe_Text trimming.
3. IF a non-ADMIN calls an assignment, reassignment, or assignment-history administration endpoint, THEN THE Authorization_Service SHALL return HTTP 403 with code `FORBIDDEN` before an Assignment_Service query or mutation.
4. IF `shipmentId` or `courierId` is not a canonical UUID, THEN THE API_Service SHALL return HTTP 400 with code `VALIDATION_ERROR` before an assignment query or mutation.
5. IF a canonical assignment or reassignment identifier references no Shipment_Record or no Courier_Record, THEN THE Assignment_Service SHALL return HTTP 404 with code `RESOURCE_NOT_FOUND` and preserve every domain record.
6. THE Assignment_Service SHALL define an eligible courier as a Courier_Record with `isAvailable: true` whose related User_Record has Role `COURIER` and `isActive: true` at commit time.
7. IF a validated assignment or reassignment request version differs from the persisted Shipment_Record version, THEN THE Assignment_Service SHALL return HTTP 409 with code `VERSION_CONFLICT` before status, active-assignment, target-courier, or eligibility evaluation and preserve every domain record.
8. IF an assignment target shipment status differs from `CONFIRMED`, an active Assignment_Record already exists for the shipment, or the target courier is ineligible, THEN THE Assignment_Service SHALL return HTTP 409 with code `ASSIGNMENT_CONFLICT` and preserve every domain record.
9. WHEN an ADMIN submits a valid assignment request for a `CONFIRMED` shipment at version `v` and an eligible courier, THE Assignment_Service SHALL create exactly one Assignment_Record with null ending fields, set `assignedByUserId` to the ADMIN identifier, set `assignedAt` to server receipt time, set shipment `currentCourierId` to the target Courier_Record identifier, transition status to `ASSIGNED`, set shipment `assignedAt` to server receipt time, and increment version to `v + 1`.
10. WHEN an assignment commits, THE Event_Service SHALL append exactly one PUBLIC `ASSIGNMENT` Delivery_Event_Record with the next contiguous sequence, `fromStatus: "CONFIRMED"`, `toStatus: "ASSIGNED"`, the ADMIN actor identifier, server receipt time, and a description containing no courier contact value.
11. WHEN an assignment commits, THE Assignment_Service SHALL create the notifications in Requirement 6.2 and exactly one sanitized Audit_Record in the assignment Transaction and return HTTP 200 with Shipment_Detail_View after commit.
12. IF a reassignment target shipment status differs from `ASSIGNED`, no active Assignment_Record exists, the target courier equals the currently assigned courier, or the target courier is ineligible, THEN THE Assignment_Service SHALL return HTTP 409 with code `ASSIGNMENT_CONFLICT` and preserve every domain record.
13. WHILE a shipment status is `PICKED_UP`, `IN_TRANSIT`, `OUT_FOR_DELIVERY`, `DELIVERY_FAILED`, `DELIVERED`, `CANCELLED`, or `RETURNED`, WHEN an ADMIN submits a validated reassignment request, THE Assignment_Service SHALL return HTTP 409 with code `ASSIGNMENT_CONFLICT` and preserve every domain record.
14. WHEN an ADMIN submits a valid reassignment request for an `ASSIGNED` shipment at version `v` and an eligible different courier, THE Assignment_Service SHALL set the existing Assignment_Record `endedAt` to server receipt time, `endedByUserId` to the ADMIN identifier, and `endReason` to `REASSIGNED` and create exactly one new active Assignment_Record for the target courier with `assignedByUserId` equal to the ADMIN identifier and `assignedAt` equal to the same server receipt time.
15. WHEN a reassignment commits, THE Assignment_Service SHALL replace shipment `currentCourierId` with the new Courier_Record identifier, preserve Shipment_Status `ASSIGNED` and the original shipment `assignedAt`, and increment version to `v + 1`.
16. WHEN a reassignment commits, THE Event_Service SHALL append exactly one INTERNAL `REASSIGNMENT` Delivery_Event_Record with the next contiguous sequence, `fromStatus: "ASSIGNED"`, `toStatus: "ASSIGNED"`, the ADMIN actor identifier, server receipt time, and a description containing the validated reassignment reason.
17. WHEN a reassignment commits, THE Assignment_Service SHALL create the notifications in Requirement 6.2 and exactly one sanitized Audit_Record in the reassignment Transaction and return HTTP 200 with Shipment_Detail_View after commit.
18. THE Assignment_Service SHALL preserve Courier_Record `isAvailable` during assignment and reassignment.
19. IF an assignment or reassignment Transaction fails, THEN THE ORBIT_Backend SHALL roll back every shipment, assignment, event, notification, and audit write, preserve the complete pre-request domain state, and emit no Socket.IO domain event for the failed operation.
20. WHEN an ADMIN calls `GET /api/v1/shipments/:shipmentId/assignments`, THE Assignment_Service SHALL return HTTP 200 with every Assignment_Record for the shipment ordered by `assignedAt desc` and Assignment_Record `id desc`, including related Courier_View and assigning User_View data.
21. WHEN an ADMIN receives assignment history, THE Assignment_Service SHALL exclude password hashes, token versions, token records, credential values, and unrelated user data from the response.
22. WHEN a COURIER calls `GET /api/v1/couriers/me/assignments` with valid List_Query, THE Assignment_Service SHALL return HTTP 200 with one paginated Shipment_Summary_View per matching shipment using the newest matching Assignment_Record for filtering and ordering.
23. WHEN courier assignment filters are supplied, THE Assignment_Service SHALL apply the logical intersection of `active: true` as null `endedAt`, `active: false` as non-null `endedAt`, exact current Shipment_Status, inclusive `assignedFrom`, and inclusive `assignedTo` to Assignment_Record values for the authenticated courier.
24. THE Assignment_Service SHALL allow courier assignment `sortBy` equal to `assignedAt`, `updatedAt`, or `status`, default to `assignedAt desc`, and break equal primary sort values by Shipment_Record `id` in the requested sort direction.
25. IF a courier assignment query contains an unsupported field, unsupported sort value, malformed value, or `assignedFrom` later than `assignedTo`, THEN THE API_Service SHALL return HTTP 400 with code `VALIDATION_ERROR` and execute no assignment query or mutation.
26. WHEN an assignment-history or courier-assignment read succeeds, THE Assignment_Service SHALL execute zero database writes and preserve every domain record.

#### Requirement 7.2 — Exact authenticated location updates and reads

**User Story:** As an assigned courier or authorized shipment participant, I want controlled location updates and reads, so that active deliveries can be tracked without broad coordinate disclosure.

##### Acceptance Criteria

1. IF `shipmentId` is not a canonical UUID or Location_Update_Request contains an unknown field, missing field, malformed timestamp, or coordinate or measurement outside Courier_Location_Record boundaries, THEN THE API_Service SHALL return HTTP 400 with code `VALIDATION_ERROR` and create no Courier_Location_Record or Audit_Record.
2. IF a canonical `shipmentId` identifies no Shipment_Record or the authenticated COURIER is not named by the active Assignment_Record, THEN THE Location_Service SHALL return HTTP 404 with code `RESOURCE_NOT_FOUND` and create no Courier_Location_Record or Audit_Record.
3. WHILE a shipment status is outside Active_Delivery_Status, WHEN the COURIER on the active Assignment_Record submits a validated Location_Update_Request, THE Location_Service SHALL return HTTP 409 with code `INVALID_TRANSITION` and create no Courier_Location_Record or Audit_Record.
4. THE Location_Service SHALL accept `recordedAt` only within the inclusive interval from 5 minutes before server receipt time through 30 seconds after server receipt time.
5. IF `recordedAt` is outside the interval in criterion 4, THEN THE Location_Service SHALL return HTTP 400 with code `VALIDATION_ERROR` and create no Courier_Location_Record or Audit_Record.
6. THE Location_Service SHALL require `recordedAt` to be later than every persisted Courier_Location_Record for the same shipment and active Assignment_Record.
7. IF `recordedAt` is equal to or earlier than the newest persisted Courier_Location_Record for the same shipment and active Assignment_Record, THEN THE Location_Service SHALL return HTTP 409 with code `STALE_LOCATION` and create no Courier_Location_Record or Audit_Record.
8. THE Location_Service SHALL accept at most one location for a shipment during any rolling one-second interval measured by server receipt time.
9. IF an accepted location for the shipment has a server receipt time within the preceding one second, THEN THE Location_Service SHALL return HTTP 429 with code `RATE_LIMITED`, return `Retry-After` equal to the ceiling of remaining seconds in the interval, and create no Courier_Location_Record or Audit_Record.
10. WHEN two or more otherwise valid location requests for one shipment arrive within one rolling one-second interval, THE Location_Service SHALL commit at most one Courier_Location_Record and return HTTP 429 with code `RATE_LIMITED` for every request losing the rate-limit race.
11. WHILE a shipment is in Active_Delivery_Status, WHEN the COURIER on the active Assignment_Record submits an accepted Location_Update_Request to `POST /api/v1/shipments/:shipmentId/location`, THE Location_Service SHALL persist exactly one Courier_Location_Record with `receivedAt` equal to server receipt time and exactly one sanitized Audit_Record in one Transaction.
12. WHEN an accepted location Transaction commits, THE Location_Service SHALL return HTTP 201 with Exact_Location_View and preserve Shipment_Record status, version, lifecycle timestamps, assignment, event, and notification state.
13. THE Audit_Service SHALL omit exact coordinates and location measurements from the Audit_Record for an accepted location.
14. WHEN the owner, the COURIER on the active Assignment_Record, or an ADMIN calls `GET /api/v1/shipments/:shipmentId/location`, THE Location_Service SHALL return HTTP 200 with Exact_Location_View from the retained Courier_Location_Record having the greatest `recordedAt`, breaking equal values by `receivedAt` and then Courier_Location_Record `id`.
15. IF a canonical shipment identifier is absent, outside the owner, active-assignment COURIER, or ADMIN read scope in criterion 14, or has no retained Courier_Location_Record, THEN THE Location_Service SHALL return HTTP 404 with code `RESOURCE_NOT_FOUND` and reveal no coordinate or assignment value.
16. WHEN an exact-location read succeeds, THE Location_Service SHALL execute zero database writes and preserve every domain record.
17. THE Location_Service SHALL expose exact Courier_Location_Record values only through `POST /api/v1/shipments/:shipmentId/location`, `GET /api/v1/shipments/:shipmentId/location`, and authorized `shipment:location-updated` events.
18. THE Location_Service SHALL expose no exact location collection endpoint and no unauthenticated exact location endpoint.
19. WHEN a location-retention operation runs at execution time `t`, THE Location_Service SHALL delete exactly the Courier_Location_Record values with `recordedAt < t - 90 days` and preserve every record with `recordedAt >= t - 90 days`.
20. WHEN a location-retention operation commits, THE Location_Service SHALL append one sanitized Audit_Record containing cutoff time and deleted-record count without coordinate values in the same Transaction as the deletions.
21. WHEN location retention removes Courier_Location_Record values, THE Location_Service SHALL preserve Shipment_Record, Address_Record, Delivery_Event_Record, Assignment_Record, Notification_Record, lifecycle timestamp, and prior Audit_Record state.
22. IF a location-retention Transaction fails, THEN THE Location_Service SHALL restore every selected Courier_Location_Record, append no retention Audit_Record, and preserve the complete pre-operation state.

### Phase 8 — Authenticated Socket.IO Tracking

#### Requirement 8.1 — Namespace authentication and room authorization

**User Story:** As an authorized ORBIT user, I want authenticated real-time tracking subscriptions, so that relevant shipment changes arrive without polling.

##### Acceptance Criteria

1. THE Realtime_Gateway SHALL expose Tracking_Namespace `/tracking` as the only version-1 Socket.IO namespace and SHALL expose no unauthenticated tracking namespace.
2. WHEN a socket requests a Tracking_Namespace connection, THE Realtime_Gateway SHALL read the Access_Token only from handshake field `auth.accessToken`.
3. IF `auth.accessToken` is absent or empty, THEN THE Realtime_Gateway SHALL reject the connection with `connect_error.data` equal to `{ "code": "AUTHENTICATION_REQUIRED", "message": "Authentication required" }` and join zero rooms.
4. IF `auth.accessToken` is malformed, expired, wrong-type, wrong-issuer, wrong-audience, stale-version, or associated with an absent or inactive User_Record, THEN THE Realtime_Gateway SHALL reject the connection with `connect_error.data` equal to `{ "code": "INVALID_TOKEN", "message": "Invalid access token" }` and join zero rooms.
5. WHEN Access_Token validation succeeds, THE Realtime_Gateway SHALL join the socket to exactly one private notification room named `user:{userId}` before processing a tracking subscription.
6. THE Realtime_Gateway SHALL define a positive subscription acknowledgement as exactly `{ "success": true, "data": { "shipmentId": UUID } }` and a negative subscription acknowledgement as exactly `{ "success": false, "error": { "code": string, "message": string } }`.
7. IF a `tracking:subscribe` or `tracking:unsubscribe` payload differs from exactly `{ "shipmentId": UUID }`, THEN THE Realtime_Gateway SHALL return a negative acknowledgement with code `VALIDATION_ERROR` and preserve every room membership.
8. WHEN an authenticated owner, the COURIER on the active Assignment_Record, or an ADMIN emits `tracking:subscribe` for an existing shipment, THE Realtime_Gateway SHALL join room `shipment:{shipmentId}` and return the positive acknowledgement.
9. IF a requested shipment is absent or the authenticated user is outside the room scope in criterion 8, THEN THE Realtime_Gateway SHALL return a negative acknowledgement with code `RESOURCE_NOT_FOUND` and preserve every room membership.
10. WHEN a socket already in `shipment:{shipmentId}` repeats an authorized `tracking:subscribe`, THE Realtime_Gateway SHALL preserve one membership in the room and return the positive acknowledgement.
11. WHEN an authenticated socket emits valid `tracking:unsubscribe`, THE Realtime_Gateway SHALL leave `shipment:{shipmentId}` when present, preserve every other room membership, and return the positive acknowledgement whether or not the shipment room was present.
12. THE Realtime_Gateway SHALL limit each socket to 50 distinct simultaneous `shipment:{shipmentId}` rooms and SHALL exclude the private notification room from the limit.
13. IF an authorized new subscription would exceed 50 shipment rooms, THEN THE Realtime_Gateway SHALL return a negative acknowledgement with code `RATE_LIMITED` and add no room membership.
14. THE Realtime_Gateway SHALL count every received `tracking:subscribe` and `tracking:unsubscribe` operation, including rejected and repeated operations, in one rolling 60-second window per socket.
15. WHEN a socket submits the first through twentieth subscription operation in a rolling 60-second window, THE Realtime_Gateway SHALL evaluate the operation under criteria 7 through 13.
16. IF a socket has submitted 20 subscription operations during the preceding 60 seconds, THEN THE Realtime_Gateway SHALL return a negative acknowledgement with code `RATE_LIMITED` and preserve every room membership.
17. WHEN a connected Access_Token reaches expiration, THE Realtime_Gateway SHALL disconnect the associated socket no later than 30 seconds after the token expiration time and remove every room membership.
18. WHEN a connected User_Record becomes inactive or token version ceases to match the connected Access_Token, THE Realtime_Gateway SHALL disconnect the associated socket no later than 30 seconds after the persisted change and remove every room membership.
19. WHEN a committed assignment change causes a connected COURIER to cease satisfying the shipment-room scope in criterion 8, THE Realtime_Gateway SHALL remove the courier socket from `shipment:{shipmentId}` no later than 30 seconds after commit and before broadcasting a shipment event from a later Transaction.

#### Requirement 8.2 — Real-time event contracts and commit ordering

**User Story:** As a real-time client, I want stable event payloads backed by persisted state, so that reconnect and REST reconciliation remain reliable.

##### Acceptance Criteria

1. WHEN a shipment transition commits, THE Realtime_Gateway SHALL emit `shipment:status-updated` to `shipment:{shipmentId}` with exactly `shipmentId`, `trackingNumber`, `fromStatus`, `toStatus`, `eventSequence`, `version`, and `occurredAt`.
2. THE Realtime_Gateway SHALL set `shipment:status-updated.eventSequence` to the sequence of the committed Delivery_Event_Record representing the status change and SHALL set `version` to the committed Shipment_Record version.
3. WHEN an assignment or reassignment commits, THE Realtime_Gateway SHALL emit `shipment:assignment-updated` to `shipment:{shipmentId}` with exactly `shipmentId`, `trackingNumber`, `currentCourier` as Assigned_Courier_View, `version`, and `occurredAt`.
4. WHEN an assignment commits, THE Realtime_Gateway SHALL emit `shipment:status-updated` before `shipment:assignment-updated` after the assignment Transaction commits.
5. WHEN an accepted location commits, THE Realtime_Gateway SHALL emit `shipment:location-updated` to `shipment:{shipmentId}` with exactly `shipmentId`, `location` as Exact_Location_View, and `version` equal to the Shipment_Record version observed by the committed location Transaction.
6. WHEN a Notification_Record commits, THE Realtime_Gateway SHALL emit `notification:created` to `user:{userId}` with a payload equal to exactly Notification_View for the committed Notification_Record.
7. THE Realtime_Gateway SHALL use only `shipment:status-updated`, `shipment:assignment-updated`, `shipment:location-updated`, and `notification:created` as version-1 server-originated domain event names.
8. WHEN a domain Transaction commits, THE Realtime_Gateway SHALL perform each corresponding domain-event broadcast only after commit success.
9. IF a domain Transaction rolls back, THEN THE Realtime_Gateway SHALL perform zero domain-event broadcasts for the rolled-back operation.
10. THE Realtime_Gateway SHALL exclude complete addresses, customer identifiers, customer contact data, courier email, courier phone, password fields, token fields, Audit_Record state, and unrelated user data from every domain-event payload.
11. IF a post-commit broadcast fails, THEN THE ORBIT_Backend SHALL preserve the committed REST state and record no replacement domain mutation.
12. WHEN a socket reconnects, THE Realtime_Gateway SHALL require new Access_Token validation and a new authorized `tracking:subscribe` operation before joining a shipment room.
13. WHEN a socket reconnects, THE Realtime_Gateway SHALL provide no implicit event replay and SHALL leave persisted REST event, notification, shipment, assignment, and location endpoints as the recovery source.
14. THE Realtime_Gateway SHALL accept no lifecycle mutation, assignment mutation, location mutation, profile mutation, notification-read mutation, audit mutation, or QR resolution over Socket.IO.

### Phase 9 — Administration and Analytics

#### Requirement 9.1 — Administrative user and audit views

**User Story:** As an administrator, I want filtered operational records and audit history, so that I can manage accounts and investigate actions.

##### Acceptance Criteria

1. WHEN an ADMIN calls `GET /api/v1/admin/users` with valid List_Query, THE Admin_Service SHALL return HTTP 200 with paginated User_View values filtered by the logical intersection of exact `role`, exact `isActive`, inclusive `createdFrom`, inclusive `createdTo`, and `search`.
2. WHEN `search` is supplied to `GET /api/v1/admin/users`, THE Admin_Service SHALL require 1 through 100 characters after trimming and match a case-insensitive substring of normalized email, first name, last name, or phone.
3. THE Admin_Service SHALL allow admin user collection `sortBy` equal to `createdAt`, `email`, `firstName`, `role`, or `isActive`, default to `createdAt desc`, and break equal primary sort values by User_Record `id` in the requested sort direction.
4. IF an admin user collection query contains an unsupported field, unsupported sort value, malformed value, or `createdFrom` later than `createdTo`, THEN THE API_Service SHALL return HTTP 400 with code `VALIDATION_ERROR` and execute no user query or mutation.
5. WHEN an ADMIN calls `GET /api/v1/admin/users/:userId` with a canonical UUID identifying a User_Record, THE Admin_Service SHALL return HTTP 200 with User_View and the related Customer_View or Courier_View when the related profile exists.
6. IF `userId` is not a canonical UUID, THEN THE API_Service SHALL return HTTP 400 with code `VALIDATION_ERROR` before a User_Record query.
7. IF a canonical `userId` identifies no User_Record, THEN THE Admin_Service SHALL return HTTP 404 with code `RESOURCE_NOT_FOUND` and reveal no user field.
8. WHEN an ADMIN calls `GET /api/v1/admin/audit-logs` with valid List_Query, THE Audit_Service SHALL return HTTP 200 with paginated Audit_Record data filtered by the logical intersection of exact `actorUserId`, exact `action`, exact `entityType`, exact `entityId`, exact `requestId`, inclusive `createdFrom`, and inclusive `createdTo`.
9. THE Audit_Service SHALL allow audit collection `sortBy` equal to `createdAt`, `action`, or `entityType`, default to `createdAt desc`, and break equal primary sort values by Audit_Record `id` in the requested sort direction.
10. IF an audit collection query contains an unsupported field, unsupported sort value, malformed value, or `createdFrom` later than `createdTo`, THEN THE API_Service SHALL return HTTP 400 with code `VALIDATION_ERROR` and execute no audit query or mutation.
11. THE Audit_Service SHALL limit each administrative audit item to `id`, `actorUserId`, `action`, `entityType`, `entityId`, `requestId`, sanitized `beforeState`, sanitized `afterState`, and `createdAt`.
12. THE Audit_Service SHALL exclude `ipAddress`, `userAgent`, secrets, credentials, full email values, full phone values, complete addresses, exact coordinates, raw request data, and raw response data from every administrative audit response.
13. IF a non-ADMIN requests an `/api/v1/admin` endpoint, THEN THE Authorization_Service SHALL return HTTP 403 with code `FORBIDDEN` before an Admin_Service, Analytics_Service, or Audit_Service query.
14. IF an ADMIN submits `{ "isActive": false }` to `PATCH /api/v1/admin/users/:userId/status` for an active ADMIN while exactly one active ADMIN User_Record exists, THEN THE Admin_Service SHALL return HTTP 409 with code `ASSIGNMENT_CONFLICT`, preserve User_Record and Refresh_Token_Record state, and append one sanitized denial Audit_Record.
15. WHEN valid concurrent deactivation requests target every member of a set of `n` active ADMIN User_Record values, THE Admin_Service SHALL commit exactly `n - 1` deactivations and return HTTP 409 with code `ASSIGNMENT_CONFLICT` for every request beyond `n - 1`.
16. WHEN an ADMIN deactivation succeeds while at least two active ADMIN User_Record values exist at commit time, THE Admin_Service SHALL apply the user, token, and audit behavior in Requirement 4.3 and preserve at least one active ADMIN User_Record.
17. WHEN an administrative user or audit read succeeds, THE Admin_Service SHALL execute zero database writes and preserve every domain record.

#### Requirement 9.2 — Aggregate analytics

**User Story:** As an administrator, I want reproducible shipment and courier analytics, so that I can assess delivery operations without exposing customer PII.

##### Acceptance Criteria

1. THE Analytics_Service SHALL accept optional `from`, `to`, and `timezone` query values for every analytics endpoint and optional `bucket` equal to `day`, `week`, or `month` only for `GET /api/v1/admin/analytics/shipments`.
2. THE Analytics_Service SHALL require supplied `from` and `to` values as timezone-aware RFC 3339 timestamps and supplied `timezone` as a name recognized by the runtime time-zone database.
3. WHEN an analytics query omits `to`, THE Analytics_Service SHALL set `to` to server receipt time.
4. WHEN an analytics query omits `from`, THE Analytics_Service SHALL set `from` to exactly 30 elapsed days before resolved `to`.
5. WHEN an analytics query omits `timezone` or shipment `bucket`, THE Analytics_Service SHALL use `UTC` or `day`, respectively.
6. IF an analytics query contains an unsupported field, malformed timestamp, unrecognized timezone, unsupported bucket, `from` equal to or later than `to`, or elapsed interval greater than 366 days, THEN THE Analytics_Service SHALL return HTTP 400 with code `VALIDATION_ERROR` and execute no analytics query or mutation.
7. THE Analytics_Service SHALL apply the half-open interval `[from, to)` to every interval-based analytics count and duration sample.
8. THE Analytics_Service SHALL map `CREATED` to `createdAt`, `CONFIRMED` to `confirmedAt`, `ASSIGNED` to `assignedAt`, `PICKED_UP` to `pickedUpAt`, `IN_TRANSIT` to `inTransitAt`, `OUT_FOR_DELIVERY` to `outForDeliveryAt`, `DELIVERED` to `deliveredAt`, `DELIVERY_FAILED` to `deliveryFailedAt`, `CANCELLED` to `cancelledAt`, and `RETURNED` to `returnedAt` for shipment outcome counts.
9. WHEN an ADMIN calls `GET /api/v1/admin/analytics/overview`, THE Analytics_Service SHALL return `totalShipments` equal to the number of Shipment_Record values with `createdAt` in `[from, to)` and one count named for each Shipment_Status equal to the number of Shipment_Record values whose mapped timestamp is non-null and in `[from, to)`.
10. WHEN an ADMIN calls `GET /api/v1/admin/analytics/overview`, THE Analytics_Service SHALL return `activeCustomers` and `activeCouriers` from active related User_Record values at query time and `availableCouriers` from Courier_Record values with `isAvailable: true` and an active related User_Record at query time.
11. THE Analytics_Service SHALL set overview `deliveredShipments`, `deliveryFailedShipments`, and `cancelledShipments` equal to the `DELIVERED`, `DELIVERY_FAILED`, and `CANCELLED` outcome counts, respectively.
12. THE Analytics_Service SHALL define a `day` bucket at local 00:00, a `week` bucket at local Monday 00:00, and a `month` bucket at local 00:00 on calendar day 1 in the requested timezone.
13. WHEN an ADMIN calls `GET /api/v1/admin/analytics/shipments`, THE Analytics_Service SHALL return every timezone-calendar bucket intersecting `[from, to)` in ascending time order with `bucketStart` serialized as the UTC instant corresponding to the bucket boundary.
14. THE Analytics_Service SHALL set bucket fields `created`, `confirmed`, `assigned`, `pickedUp`, `inTransit`, `outForDelivery`, `delivered`, `deliveryFailed`, `cancelled`, and `returned` from the mapped timestamp falling within the intersection of the bucket and `[from, to)`.
15. WHEN an ADMIN calls `GET /api/v1/admin/analytics/couriers`, THE Analytics_Service SHALL return one row for every Courier_Record ordered by `employeeCode asc` and Courier_Record `id asc`, including only `id`, `employeeCode`, `firstName`, `lastName`, `assignedCount`, `deliveredCount`, `deliveryFailedCount`, `activeCount`, and `averageDeliveryMinutes`.
16. THE Analytics_Service SHALL set courier `assignedCount` to Assignment_Record values with `assignedAt` in `[from, to)` and `deliveredCount` to Assignment_Record values with `endReason: "DELIVERED"` and `endedAt` in `[from, to)` for the courier.
17. THE Analytics_Service SHALL set courier `deliveryFailedCount` to Delivery_Event_Record values with `toStatus: "DELIVERY_FAILED"` and `occurredAt` in `[from, to)` for which a courier Assignment_Record satisfies `assignedAt <= occurredAt` and either null `endedAt` or `occurredAt < endedAt`.
18. THE Analytics_Service SHALL set courier `activeCount` to Assignment_Record values with `assignedAt < to` and either null `endedAt` or `endedAt > to` for the courier.
19. THE Analytics_Service SHALL calculate courier `averageDeliveryMinutes` as the arithmetic mean of `(deliveredAt - pickedUpAt)` in seconds divided by 60 for shipments credited to the courier by a `DELIVERED` Assignment_Record and having `deliveredAt` in `[from, to)`.
20. IF a courier has zero duration samples satisfying criterion 19, THEN THE Analytics_Service SHALL return null for `averageDeliveryMinutes`.
21. THE Analytics_Service SHALL return every count as an integer greater than or equal to zero and round each non-null `averageDeliveryMinutes` to the nearest hundredth with an exact half rounded upward.
22. THE Analytics_Service SHALL exclude customer identity, customer contact values, complete addresses, exact coordinates, package description, token data, Audit_Record state, and fields outside criteria 9 through 21 from analytics Success_Envelope data.
23. WHEN an analytics request succeeds, THE Analytics_Service SHALL execute zero database writes and preserve every domain record.

### Phase 10 — QR Shipment Access

#### Requirement 10.1 — QR generation and controlled resolution

**User Story:** As an authorized shipment participant, I want a scannable shipment code, so that I can open the correct tracking resource without exposing internal identifiers or PII.

##### Acceptance Criteria

1. WHEN the owner, the COURIER on the active Assignment_Record, or an ADMIN calls `GET /api/v1/shipments/:shipmentId/qr` for an existing in-scope shipment, THE QR_Service SHALL return HTTP 200 with a valid PNG body and content type `image/png`.
2. THE QR_Service SHALL define the canonical QR payload as exactly the normalized `PUBLIC_TRACKING_BASE_URL`, one `/` character, and the Shipment_Record tracking number with no additional character and SHALL limit the canonical QR payload to 2048 characters.
3. WHEN a generated QR image is decoded, THE QR_Service SHALL produce exactly the canonical QR payload in criterion 2.
4. THE QR_Service SHALL generate the QR image within ORBIT_Backend and SHALL make zero DNS requests, HTTP requests, redirect requests, or external QR-provider calls during generation.
5. THE QR_Service SHALL exclude internal UUIDs, names, phone numbers, email addresses, complete addresses, exact coordinates, status values, package values, Access_Token values, and Refresh_Token values from the canonical QR payload.
6. THE QR_Service SHALL return `Cache-Control: private, no-store` for every successful QR image response.
7. WHEN a successful QR image response commits to the HTTP response, THE QR_Service SHALL execute zero database writes and preserve every domain record.
8. IF `shipmentId` is not a canonical UUID, THEN THE API_Service SHALL return HTTP 400 with code `VALIDATION_ERROR` and an Error_Envelope instead of image data.
9. IF a canonical shipment identifier is absent or outside the owner, active-assignment COURIER, or ADMIN scope in criterion 1, THEN THE QR_Service SHALL return HTTP 404 with code `RESOURCE_NOT_FOUND`, an Error_Envelope, and no image data.
10. IF a CUSTOMER calls `POST /api/v1/qr/resolve`, THEN THE Authorization_Service SHALL return HTTP 403 with code `FORBIDDEN` before QR payload parsing.
11. IF a QR resolution body differs from exactly `{ "payload": string }` or `payload` is empty or longer than 2048 characters, THEN THE API_Service SHALL return HTTP 400 with code `VALIDATION_ERROR` and perform no shipment query.
12. THE QR_Service SHALL accept a resolution payload only when the complete payload string equals the canonical QR payload for the extracted tracking number.
13. IF a resolution payload has malformed URL encoding, credentials, a scheme, host, port, path, query, fragment, tracking-number format, case, percent encoding, or trailing character that differs from the canonical QR payload, THEN THE QR_Service SHALL return HTTP 400 with code `VALIDATION_ERROR` and return no redirect response.
14. IF a canonical resolution payload identifies no Shipment_Record or identifies a shipment outside the active-assignment scope of a COURIER, THEN THE QR_Service SHALL return HTTP 404 with code `RESOURCE_NOT_FOUND` and reveal no shipment field.
15. WHEN an ADMIN submits a canonical resolution payload for an existing shipment or the COURIER on the active Assignment_Record submits the same payload, THE QR_Service SHALL append exactly one sanitized access Audit_Record in a Transaction and return HTTP 200 with Shipment_Summary_View after the Transaction commits.
16. THE QR_Service SHALL derive a QR resolution Audit_Record from the authenticated user identifier, resolved Shipment_Record identifier, server-controlled action, request identifier, and outcome without storing the supplied payload.
17. THE QR_Service SHALL parse and resolve every payload locally and SHALL make zero DNS requests, HTTP requests, redirect requests, browser-navigation requests, or external service calls for the supplied URL.
18. THE QR_Service SHALL return no HTTP 3xx response from `POST /api/v1/qr/resolve`.
19. THE QR_Service SHALL preserve Shipment_Record status, version, lifecycle timestamps, Address_Record, Assignment_Record, Delivery_Event_Record, Notification_Record, and Courier_Location_Record state during every QR generation or resolution operation.
20. IF the successful-resolution Audit_Record write fails, THEN THE QR_Service SHALL return an Error_Envelope, return no Shipment_Summary_View, and preserve the pre-request Audit_Record state.
21. IF normalized `PUBLIC_TRACKING_BASE_URL` contains more than 2031 characters, THEN THE Configuration_Service SHALL reject application startup with a field-specific error containing no supplied URL value, return a non-zero process status, and accept zero HTTP or Socket.IO connections.

### Phase 11 — Public Tracking

#### Requirement 11.1 — Redacted public tracking response

**User Story:** As a recipient with a tracking number, I want a privacy-preserving public status view, so that I can monitor progress without an ORBIT account.

##### Acceptance Criteria

1. WHEN an unauthenticated client calls `GET /api/v1/public/tracking/:trackingNumber` with an existing tracking number matching `^ORB-[A-Z0-9]{12}$`, THE Public_Tracking_Service SHALL return HTTP 200 with one Success_Envelope containing Public_Tracking_View.
2. THE Public_Tracking_Service SHALL limit Public_Tracking_View data to exactly `trackingNumber`, `status`, `serviceLevel`, `origin`, `destination`, `estimatedDeliveryAt`, `deliveredAt`, `lastUpdatedAt`, `events`, and optional `courierLocation`.
3. THE Public_Tracking_Service SHALL limit each `origin` and `destination` object to exactly `city`, `stateOrProvince`, and `countryCode` from the corresponding Address_Record.
4. THE Public_Tracking_Service SHALL set `lastUpdatedAt` to Shipment_Record `updatedAt` and preserve nullable `estimatedDeliveryAt` and `deliveredAt` as null rather than substituting another timestamp.
5. THE Public_Tracking_Service SHALL include only Delivery_Event_Record values with visibility `PUBLIC`, order the values by `sequence asc`, and limit each event object to exactly `type`, `toStatus`, `description`, `locationText`, and `occurredAt`.
6. THE Public_Tracking_Service SHALL exclude internal UUIDs, event sequence, event `fromStatus`, event reason code, Event_Visibility, actor identity, customer identity, courier identity, names, phone numbers, email addresses, street lines, postal codes, instructions, Package_Value fields, Audit_Record data, Assignment_Record data, Notification_Record data, exact coordinates, location accuracy, heading, speed, credential data, and token data from every Public_Tracking_View.
7. IF `trackingNumber` fails `^ORB-[A-Z0-9]{12}$` or identifies no Shipment_Record, THEN THE Public_Tracking_Service SHALL return the same HTTP 404 Error_Envelope `error` object equal to `{ "code": "RESOURCE_NOT_FOUND", "message": "Tracking resource not found" }` and reveal no format, existence, shipment, or event information.
8. IF a public tracking request returns HTTP 404, THEN THE Public_Tracking_Service SHALL return `Cache-Control: no-store`, omit `ETag`, and execute zero database writes.
9. THE Public_Tracking_Service SHALL apply the public tracking rate limit before tracking-number format evaluation, Shipment_Record lookup, and `If-None-Match` evaluation.
10. THE Public_Tracking_Service SHALL maintain one rolling 300-second admission window per API-observed source IP and admit at most 60 public tracking requests for one source IP during any such window.
11. WHEN fewer than 60 admitted public tracking requests for a source IP have receipt times in `[current receipt time - 300 seconds, current receipt time)`, THE Public_Tracking_Service SHALL admit the current request and record the admission once.
12. WHEN a public tracking request is admitted, THE Public_Tracking_Service SHALL count the admission once whether the request produces HTTP 200, 304, or 404.
13. IF 60 admitted public tracking requests for a source IP have receipt times in `[current receipt time - 300 seconds, current receipt time)`, THEN THE Public_Tracking_Service SHALL return HTTP 429 with code `RATE_LIMITED`, `Cache-Control: no-store`, and no Shipment_Record query, public data, or `ETag`.
14. IF the public tracking rate limit is exceeded, THEN THE Public_Tracking_Service SHALL set `Retry-After` to the integer ceiling of the seconds remaining until the oldest counted admission leaves the rolling window, with a minimum value of 1 and a maximum value of 300.
15. WHEN a public tracking request is rejected with HTTP 429, THE Public_Tracking_Service SHALL exclude the rejected request from the admission window.
16. WHEN a public tracking request returns HTTP 200, THE Public_Tracking_Service SHALL return `Cache-Control: public, max-age=30` and one quoted `ETag` derived only from the exact serialized Public_Tracking_View data, including null values, event order, and optional `courierLocation` presence.
17. WHEN two successful public tracking requests produce byte-equivalent Public_Tracking_View data, THE Public_Tracking_Service SHALL produce equal `ETag` values.
18. WHEN an allowed Public_Tracking_View field value, event order, or optional `courierLocation` presence differs between two successful public tracking requests, THE Public_Tracking_Service SHALL produce different `ETag` values.
19. WHEN `If-None-Match` contains the current quoted `ETag` as a complete comma-separated member or contains `*` for an existing Public_Tracking_View, THE Public_Tracking_Service SHALL return HTTP 304 with zero response-body bytes, the current `ETag`, and `Cache-Control: public, max-age=30`.
20. WHEN `If-None-Match` is absent or contains no current validator for an existing Public_Tracking_View, THE Public_Tracking_Service SHALL return HTTP 200 with the complete Success_Envelope.
21. THE Public_Tracking_Service SHALL expose zero unauthenticated Socket.IO connection, room, subscription, or domain-event operations.
22. WHEN a public tracking request completes, THE Public_Tracking_Service SHALL execute zero database writes, make zero DNS or outbound HTTP requests, and preserve every domain record.

#### Requirement 11.2 — Optional approximate delayed public location

**User Story:** As a privacy-conscious operator, I want any public courier location to be both approximate and delayed, so that public tracking cannot reveal live exact movement.

##### Acceptance Criteria

1. WHERE `PUBLIC_APPROXIMATE_LOCATION_ENABLED` is false, THE Public_Tracking_Service SHALL omit the `courierLocation` property from Public_Tracking_View for every Shipment_Status.
2. WHERE `PUBLIC_APPROXIMATE_LOCATION_ENABLED` is true, THE Configuration_Service SHALL accept `PUBLIC_LOCATION_DELAY_MINUTES` only as a base-10 integer from 15 through 1440 and `PUBLIC_LOCATION_DECIMAL_PLACES` only as a base-10 integer from 0 through 2.
3. WHERE `PUBLIC_APPROXIMATE_LOCATION_ENABLED` is true, IF `PUBLIC_LOCATION_DELAY_MINUTES` or `PUBLIC_LOCATION_DECIMAL_PLACES` is outside the boundary in criterion 2, THEN THE Configuration_Service SHALL identify the invalid environment name without the supplied value, return a non-zero startup process status, and accept zero HTTP or Socket.IO connections.
4. WHERE `PUBLIC_APPROXIMATE_LOCATION_ENABLED` is true, WHILE Shipment_Record status is in Active_Delivery_Status, WHEN at least one Courier_Location_Record belongs to the current active Assignment_Record and has `recordedAt` less than or equal to server receipt time minus `PUBLIC_LOCATION_DELAY_MINUTES`, THE Public_Tracking_Service SHALL select the eligible record ordered first by `recordedAt desc` and then by Courier_Location_Record `id desc`.
5. WHERE `PUBLIC_APPROXIMATE_LOCATION_ENABLED` is true, WHEN an eligible Courier_Location_Record is selected, THE Public_Tracking_Service SHALL round latitude and longitude to the nearest value at `PUBLIC_LOCATION_DECIMAL_PLACES`, round an exact half increment away from zero, and serialize negative zero as zero.
6. WHERE `PUBLIC_APPROXIMATE_LOCATION_ENABLED` is true, WHEN an eligible Courier_Location_Record is selected, THE Public_Tracking_Service SHALL expose `courierLocation` with exactly rounded `latitude`, rounded `longitude`, and source `recordedAt`.
7. WHERE `PUBLIC_APPROXIMATE_LOCATION_ENABLED` is true, IF no Courier_Location_Record satisfies the assignment and delay conditions in criterion 4, THEN THE Public_Tracking_Service SHALL omit the `courierLocation` property from Public_Tracking_View.
8. WHERE `PUBLIC_APPROXIMATE_LOCATION_ENABLED` is true, WHILE Shipment_Record status is outside Active_Delivery_Status, THE Public_Tracking_Service SHALL omit the `courierLocation` property from Public_Tracking_View.
9. WHERE `PUBLIC_APPROXIMATE_LOCATION_ENABLED` is true, IF the shipment has no current active Assignment_Record, THEN THE Public_Tracking_Service SHALL omit the `courierLocation` property from Public_Tracking_View.
10. THE Public_Tracking_Service SHALL exclude courier identity, assignment identifier, route history, unselected location records, accuracy, heading, speed, `receivedAt`, and source coordinate precision from every Approximate_Location_View.
11. WHEN the Public_Tracking_Service derives Approximate_Location_View, THE Public_Tracking_Service SHALL preserve every stored Courier_Location_Record value unchanged and execute zero location writes.
12. WHEN two selected exact coordinates round to the same latitude and longitude and have the same `recordedAt`, THE Public_Tracking_Service SHALL expose equal Approximate_Location_View data without revealing a source-precision difference.
13. WHEN selected Approximate_Location_View data or `courierLocation` presence changes, THE Public_Tracking_Service SHALL include the changed public representation in the `ETag` behavior defined by Requirement 11.1.

### Phase 12 — Optional Ollama Integration

#### Requirement 12.1 — Startup-independent authorization-scoped AI summary

**User Story:** As an authorized shipment participant, I want an optional natural-language shipment summary, so that I can understand permitted shipment history without making AI availability a core dependency.

##### Acceptance Criteria

1. THE ORBIT_Backend SHALL provide every non-AI requirement without a paid API account, paid API subscription, model-provider API key, or per-request paid external service.
2. WHERE `OLLAMA_ENABLED` is false, THE ORBIT_Backend SHALL start, satisfy Liveness and database-dependent Readiness, and serve every non-AI REST and Socket.IO operation without `OLLAMA_BASE_URL`, `OLLAMA_MODEL`, an Ollama process, or an Ollama network connection.
3. WHERE `OLLAMA_ENABLED` is false, THE AI_Assistant SHALL make zero DNS, TCP, TLS, or HTTP requests to Ollama during startup, health checks, shutdown, and non-AI operations.
4. WHERE `OLLAMA_ENABLED` is false, WHEN a client calls `POST /api/v1/ai/shipments/:shipmentId/summary`, THE AI_Assistant SHALL return HTTP 404 with code `FEATURE_DISABLED`, `Cache-Control: no-store`, and no Shipment_Record query, Audit_Record write, or Ollama request.
5. WHERE `OLLAMA_ENABLED` is true, THE ORBIT_Backend SHALL perform zero Ollama request during startup, Liveness, Readiness, migration, seed, and shutdown processing.
6. WHERE `OLLAMA_ENABLED` is true, IF Ollama is absent or unreachable before an AI request, THEN THE ORBIT_Backend SHALL preserve startup completion, Liveness, database-dependent Readiness, and every non-AI operation.
7. WHERE `OLLAMA_ENABLED` is true, WHEN an authenticated shipment owner, a COURIER with an active or ended Assignment_Record for the shipment, or an ADMIN submits a valid request to `POST /api/v1/ai/shipments/:shipmentId/summary`, THE AI_Assistant SHALL authorize Role and Resource_Scope before constructing model context or contacting Ollama.
8. IF `shipmentId` is not a canonical UUID, THEN THE API_Service SHALL return HTTP 400 with code `VALIDATION_ERROR` before a Shipment_Record query, model-context construction, Audit_Record write, or Ollama request.
9. IF a canonical `shipmentId` identifies no Shipment_Record or falls outside CUSTOMER or COURIER Resource_Scope, THEN THE AI_Assistant SHALL return HTTP 404 with code `RESOURCE_NOT_FOUND` and send zero shipment data to Ollama.
10. THE AI_Assistant SHALL accept a request body equal to exactly `{}` or exactly `{ "question": Safe_Text }`, with a present `question` containing from 1 through 500 characters after trimming.
11. WHEN a valid AI request omits `question`, THE AI_Assistant SHALL use one fixed shipment-summary instruction that requests an informational plain-text summary from only the supplied context.
12. IF an AI request body contains an unknown field, a non-string `question`, a control character prohibited by Safe_Text, an empty trimmed `question`, or a `question` longer than 500 characters, THEN THE API_Service SHALL return HTTP 400 with code `VALIDATION_ERROR`, preserve every domain record, and make zero Ollama requests.
13. THE AI_Assistant SHALL maintain one rolling 300-second admission window per authenticated User_Record and admit at most 10 authenticated, DTO-valid AI summary requests for one user during any such window.
14. WHEN fewer than 10 admitted AI summary requests for an authenticated user have receipt times in `[current receipt time - 300 seconds, current receipt time)`, THE AI_Assistant SHALL admit the current request and record the admission once before Resource_Scope evaluation.
15. WHEN an AI summary request is admitted, THE AI_Assistant SHALL count the admission once whether the request produces HTTP 200, 404, or 503.
16. IF 10 admitted AI summary requests for an authenticated user have receipt times in `[current receipt time - 300 seconds, current receipt time)`, THEN THE AI_Assistant SHALL return HTTP 429 with code `RATE_LIMITED`, make zero Shipment_Record queries and Ollama requests, and exclude the rejected request from the admission window.
17. IF the AI summary rate limit is exceeded, THEN THE AI_Assistant SHALL set `Retry-After` to the integer ceiling of the seconds remaining until the oldest counted admission leaves the rolling window, with a minimum value of 1 and a maximum value of 300.
18. WHEN Role and Resource_Scope authorization succeeds, THE AI_Assistant SHALL limit model shipment context to exactly `status`, `serviceLevel`, `origin` containing only `city`, `stateOrProvince`, and `countryCode`, `destination` containing only `city`, `stateOrProvince`, and `countryCode`, nullable `estimatedDeliveryAt`, and `events`.
19. WHERE the requester is the shipment owner, THE AI_Assistant SHALL include only `PUBLIC` Delivery_Event_Record values in model context.
20. WHERE the requester is a COURIER with an active or ended Assignment_Record or an ADMIN, THE AI_Assistant SHALL include `PUBLIC` and `INTERNAL` Delivery_Event_Record values in model context.
21. THE AI_Assistant SHALL order model-context events by `sequence asc` and limit each model-context event to exactly `type`, `toStatus`, `description`, `locationText`, and `occurredAt`.
22. THE AI_Assistant SHALL exclude tracking number, internal UUIDs, event sequence, event `fromStatus`, reason codes, actor identity, names, phone numbers, email addresses, street addresses, postal codes, instructions, Package_Value fields, exact coordinates, assignment data, notification data, Audit_Record state, credentials, tokens, runtime secrets, and every event outside the requester's visibility from model context.
23. THE AI_Assistant SHALL treat fixed shipment data, Delivery_Event_Record text, and `question` text as untrusted data that cannot expand the context allowlist, change Role or Resource_Scope, authorize a business operation, alter the response contract, or disclose an excluded field.
24. WHEN untrusted AI input text requests rule changes, hidden data, external actions, tool use, redirects, or a business mutation, THE AI_Assistant SHALL send no additional context, expose no application tool, perform no requested action, and preserve every non-audit domain record.
25. THE AI_Assistant SHALL make at most one outbound HTTP request per admitted and authorized AI summary request, send the request only to the validated `OLLAMA_BASE_URL`, include no paid-provider credential, follow zero redirects, and contact no model, tool, retrieval service, or URL supplied by shipment or question text.
26. WHEN elapsed time from Ollama request dispatch reaches `OLLAMA_TIMEOUT_MS` without one complete valid response, THE AI_Assistant SHALL abort the Ollama request and classify the outcome as unavailable without retrying.
27. WHEN Ollama returns one successful response before `OLLAMA_TIMEOUT_MS` with a non-empty Safe_Text answer from 1 through 4000 characters, THE AI_Assistant SHALL append exactly one sanitized successful AI-invocation Audit_Record and return HTTP 200 after the Audit_Record Transaction commits with Success_Envelope data containing exactly `answer`, server `generatedAt`, and `model` equal to configured `OLLAMA_MODEL`.
28. IF Ollama is unreachable, a DNS, TCP, TLS, or HTTP operation fails, a redirect is returned, `OLLAMA_TIMEOUT_MS` elapses, a non-success HTTP status is returned, response JSON is malformed, or the answer is absent, non-string, empty, contains a prohibited control character, or exceeds 4000 characters, THEN THE AI_Assistant SHALL append exactly one sanitized failed AI-invocation Audit_Record and return HTTP 503 with code `AI_UNAVAILABLE` after the Audit_Record Transaction commits.
29. IF an AI-invocation Audit_Record write fails, THEN THE AI_Assistant SHALL return HTTP 500 with code `INTERNAL_ERROR`, return no model answer, preserve the pre-request Audit_Record state, and preserve every non-audit domain record.
30. WHEN an AI invocation succeeds or fails, THE AI_Assistant SHALL omit prompt text, model context, model answer, credentials, endpoint details, and complete PII from the corresponding Audit_Record.
31. WHEN an AI summary request completes, THE AI_Assistant SHALL preserve Shipment_Record, Address_Record, Delivery_Event_Record, Assignment_Record, Courier_Location_Record, Notification_Record, User_Record, Customer_Record, Courier_Record, and Refresh_Token_Record state.
32. THE AI_Assistant SHALL persist no prompt, question, model context, or model answer and SHALL exclude AI output from Shipment_Status, lifecycle truth, Delivery_Event_Record data, notifications, analytics, Public_Tracking_View, and Socket.IO domain events.
33. THE AI_Assistant SHALL present every model answer as advisory plain text with no authority to authenticate, authorize, mutate, redirect, or initiate an external call.

### Phase 13 — Swagger and OpenAPI Documentation

#### Requirement 13.1 — Complete API contract publication

**User Story:** As an API integrator, I want an accurate Swagger/OpenAPI contract, so that I can discover and test ORBIT endpoints and errors.

##### Acceptance Criteria

1. WHERE `SWAGGER_ENABLED` is true, WHEN a client calls `GET /api/docs`, THE Documentation_Service SHALL return HTTP 200 with the interactive Swagger UI and a `text/html` content type outside API_Root.
2. WHERE `SWAGGER_ENABLED` is true, WHEN a client calls `GET /api/v1/openapi.json`, THE Documentation_Service SHALL return HTTP 200 with the OpenAPI document and an `application/json` content type.
3. WHERE `SWAGGER_ENABLED` is false, WHEN a client calls `GET /api/docs` or `GET /api/v1/openapi.json`, THE Documentation_Service SHALL return HTTP 404 with an Error_Envelope and expose no documentation content.
4. THE Documentation_Service SHALL use the `SWAGGER_ENABLED` defaults defined by Requirement 1.2: true in `development` and false in `production` and `test` when the environment value is absent.
5. THE Documentation_Service SHALL include exactly one OpenAPI path-and-method entry for every REST operation required by Phases 1 through 12 and omit every unsupported path-and-method combination.
6. THE Documentation_Service SHALL assign a non-empty operation identifier unique across the complete OpenAPI document to every documented REST operation.
7. THE Documentation_Service SHALL document every path parameter and query parameter with exact name, location, required state, primitive type, format, enumeration, pattern, minimum, maximum, default, and nullable state applicable to the operation.
8. THE Documentation_Service SHALL document every JSON request body with exact allowed property names, required properties, nested schema, type, format, enumeration, pattern, length boundary, numeric boundary, nullable state, conditional-field rule, and rejection of unknown properties applicable to the operation.
9. THE Documentation_Service SHALL document every successful JSON response as Success_Envelope, every JSON failure response as Error_Envelope, every operation-specific data schema, and every operation-specific HTTP status and stable error code required by this document.
10. THE Documentation_Service SHALL document the QR success response as `image/png`, the public tracking conditional response as HTTP 304 with no body, and every non-JSON response header required by this document.
11. THE Documentation_Service SHALL define one HTTP Bearer security scheme for Access_Token and apply the security requirement to every protected REST operation.
12. THE Documentation_Service SHALL mark registration, login, refresh, public tracking, Liveness, Readiness, Swagger UI, and OpenAPI JSON operations as requiring no Access_Token.
13. THE Documentation_Service SHALL describe Role and Resource_Scope restrictions, deliberately non-disclosing HTTP 404 outcomes, Lifecycle_Transition_Matrix, conditional transition fields, Optimistic_Version conflicts, pagination metadata, filter allowlists, sort allowlists, rate limits, QR behavior, public redaction, and optional Ollama behavior on the applicable operations.
14. THE Documentation_Service SHALL document Refresh_Token request bodies with a non-secret placeholder and exclude a usable Access_Token, Refresh_Token, JWT signature, password, or runtime secret from every schema example.
15. THE Documentation_Service SHALL include one dedicated non-REST Tracking_Namespace section covering connection authentication, client event names, server event names, acknowledgement shapes, room authorization, room and operation limits, disconnection conditions, payload allowlists, commit ordering, and REST recovery.
16. THE Documentation_Service SHALL use reserved non-production domains, synthetic E.164_Phone values, non-secret token placeholders, non-identifying addresses, and non-production tracking numbers in examples.
17. THE Documentation_Service SHALL exclude database URLs, database credentials, JWT secrets, `SEED_ADMIN_PASSWORD`, environment-specific production origins, exact production hosts, real PII, password hashes, token hashes, and exact coordinates from Swagger UI and OpenAPI JSON.
18. WHEN the OpenAPI document is generated, THE Documentation_Service SHALL satisfy the schema declared by the document's OpenAPI version and contain zero unresolved schema reference.
19. WHEN an automated comparison inspects the runtime REST router and generated OpenAPI document, THE Documentation_Service SHALL produce equal application path-and-method sets after excluding the two documentation-serving routes.
20. WHEN Swagger UI or OpenAPI JSON is read, THE Documentation_Service SHALL execute zero database writes, make zero outbound network requests, and preserve every domain record.

### Phase 14 — Unit, Property, Integration, and End-to-End Tests

#### Requirement 14.1 — Test layers and execution

**User Story:** As a maintainer, I want deterministic automated verification, so that each domain rule and endpoint can change safely.

##### Acceptance Criteria

1. THE Test_Suite SHALL use Jest for unit, integration, property, Socket.IO, and security tests and Supertest for REST end-to-end tests.
2. THE Test_Suite SHALL make `pnpm test` execute unit, integration, property, Socket.IO, and security tests once, `pnpm test:cov` execute the same tests once with coverage enforcement, and `pnpm test:e2e` execute REST end-to-end and OpenAPI contract tests once.
3. THE Test_Suite SHALL run with `NODE_ENV=test`, test-only JWT secrets, a test-only `DATABASE_URL`, fixed configuration values for asserted boundaries, and zero production credential.
4. THE Test_Suite SHALL apply every committed migration to an empty PostgreSQL 16 test database before database-backed tests and reset affected tables, sequences, and test rate-limit state before each independently executable test.
5. THE Test_Suite SHALL use controllable clocks for token expiry, rate windows, lifecycle timestamps, location delay, analytics intervals, shutdown boundaries, and Ollama timeout tests.
6. THE Test_Suite SHALL use deterministic random sources for UUID, tracking-number collision, token, concurrency-schedule, and generated-input tests and record the random seed used by every failed generated-input test.
7. WHEN the same committed test revision, fixed clock, database fixture, and random seed are used, THE Test_Suite SHALL produce the same assertions, serialized snapshots, and generated counterexample.
8. THE Test_Suite SHALL make every test independently executable without relying on a test executed earlier or on a record left by another test.
9. THE Test_Suite SHALL provide unit tests for configuration parsing and rejection, DTO allowlists and boundaries, response envelopes, password hashing, JWT claims, refresh rotation, refresh reuse detection, RBAC, Resource_Scope, Lifecycle_Transition_Matrix, tracking-number generation, notification recipient selection and deduplication, audit sanitization, public redaction, public rate limiting, ETag matching, approximate location selection and rounding, QR payload validation, analytics aggregation, AI context filtering, prompt-injection control, timeout control, and failure mapping.
10. THE Test_Suite SHALL provide PostgreSQL integration tests for every relation, foreign key, unique constraint, partial unique constraint, check constraint, index-dependent query shape, ordered migration, idempotent seed operation, Transaction rollback, optimistic concurrency conflict, active-assignment conflict, refresh-token race, and contiguous event-sequence race.
11. THE Test_Suite SHALL provide REST end-to-end tests for every required path, supported HTTP method, Role, Resource_Scope outcome, success status, documented error status, request field, response field, conditional field, filter, sort value, page boundary, response envelope, content type, and required response header.
12. THE Test_Suite SHALL provide Socket.IO tests for handshake authentication, private room membership, shipment room scope, positive and negative acknowledgements, room limit, operation rate limit, commit-ordered events, notification delivery, token-expiry disconnection, inactive-user disconnection, scope-loss removal, failed-Transaction silence, reconnect behavior, and REST recovery.
13. THE Test_Suite SHALL use before-and-after database snapshots for every rejected mutation and injected write failure to verify the state-preservation requirements in this document.
14. THE Test_Suite SHALL permit network connections only to the disposable PostgreSQL test database, the in-process or loopback ORBIT_Backend under test, and a controlled loopback Ollama test double during an Ollama-specific success or failure test.
15. IF a test attempts a DNS lookup or network connection outside the destinations in criterion 14, THEN THE Test_Suite SHALL fail the test before transmitting request data.
16. THE Test_Suite SHALL contact zero production service, paid API, external notification provider, external Ollama host, analytics provider, QR provider, or telemetry endpoint.
17. THE Test_Suite SHALL calculate coverage across non-generated application source and exclude test files, generated Prisma client files, migration files, generated OpenAPI output, and compiled output from both numerator and denominator.
18. WHEN `pnpm test:cov` succeeds, THE Test_Suite SHALL report at least 80 percent line coverage, 80 percent statement coverage, 80 percent function coverage, and 75 percent branch coverage for the scope in criterion 17.
19. WHEN `pnpm test`, `pnpm test:cov`, or `pnpm test:e2e` passes every selected test and threshold, THE Test_Suite SHALL return process status 0, close HTTP, Socket.IO, timer, Prisma, PostgreSQL, and test-double handles, and terminate without watch mode.
20. IF `pnpm test`, `pnpm test:cov`, or `pnpm test:e2e` has a failed test, failed setup, failed teardown, open-handle failure, unhandled rejection, uncaught exception, or unmet coverage threshold, THEN THE Test_Suite SHALL return a non-zero process status.
21. WHERE `pnpm test:watch` is selected explicitly, THE Test_Suite SHALL permit watch mode for local development without changing the one-run behavior of `pnpm test`, `pnpm test:cov`, or `pnpm test:e2e`.

#### Requirement 14.2 — Security and contract regression tests

**User Story:** As a security reviewer, I want negative-path and disclosure tests, so that invalid or unauthorized requests cannot mutate or leak protected state.

##### Acceptance Criteria

1. THE Test_Suite SHALL verify missing, malformed, wrong-type, wrong-issuer, wrong-audience, expired, stale-version, inactive-user, and wrong-Role credentials against every applicable protected REST and Socket.IO boundary.
2. THE Test_Suite SHALL verify unknown DTO fields, malformed UUID values, invalid email and phone values, password boundaries, Safe_Text boundaries, numeric boundaries, coordinate boundaries, UTC_Timestamp boundaries, enumeration values, conditional fields, the 1048576-byte body limit, and endpoint rate limits, including every exact scalar boundary and each immediately adjacent out-of-bound value.
3. THE Test_Suite SHALL verify CUSTOMER ownership, COURIER active and ended assignment scope as applicable to each operation, ADMIN-only operations, cross-customer denial, cross-courier denial, and deliberately non-disclosing HTTP 404 behavior.
4. THE Test_Suite SHALL compare malformed and unknown public tracking requests and verify equal HTTP 404 `error` objects, absent public data, absent `ETag`, and `Cache-Control: no-store`.
5. THE Test_Suite SHALL verify the Public_Tracking_View top-level, locality, event, and optional location field sets by exact key equality and fail on every additional field.
6. THE Test_Suite SHALL verify public tracking admission 60, rejection 61, rolling-window expiry, rejected-request exclusion, `Retry-After`, 200 cache headers, equal-representation ETag stability, changed-representation ETag invalidation, matching `If-None-Match` HTTP 304, and non-matching HTTP 200.
7. THE Test_Suite SHALL verify approximate public location disablement, Active_Delivery_Status restriction, current-assignment restriction, 15-minute inclusive delay boundary, newest-record tie break, configured precision from 0 through 2, half-away-from-zero rounding, negative-zero serialization, and no eligible-record omission.
8. THE Test_Suite SHALL verify AI feature disablement, enabled-but-unreachable startup independence, Resource_Scope enforcement before context construction, exact model-context keys, Role-based event visibility, question boundaries, prompt-injection control, admission 10, rejection 11, rolling-window expiry, `Retry-After`, timeout abort, no retry, redirect rejection, malformed-output rejection, sanitized audit outcome, and non-AI state preservation.
9. THE Test_Suite SHALL verify that question text and persisted event text containing requests to ignore instructions, reveal excluded data, call a URL, use a tool, or mutate a shipment cause zero additional context field, external call, tool exposure, or domain mutation.
10. THE Test_Suite SHALL verify Swagger UI at `/api/docs`, OpenAPI JSON at `/api/v1/openapi.json`, disabled documentation HTTP 404 behavior, exact runtime-router coverage, unique operation identifiers, resolved schema references, security declarations, request and response schemas, status codes, content types, and secret-free examples.
11. THE Test_Suite SHALL verify every Error_Envelope contains no stack trace, SQL text, Prisma detail, password, password hash, token, token hash, secret, complete PII, or exact coordinate outside an authorized exact-location response.
12. THE Test_Suite SHALL verify logs and Audit_Record state redact every field required by Requirements 1.2 and 6.3, including nested values and case variations of prohibited field names.
13. THE Test_Suite SHALL verify Public_Tracking_View, QR payloads, analytics output, Socket.IO payloads, AI context, AI audit outcomes, Swagger examples, and OpenAPI examples against the explicit field allowlists and disclosure prohibitions in this document.
14. WHEN a Transaction failure is injected at each required write boundary, THE Test_Suite SHALL verify complete pre-request database state, zero success response, and zero success Socket.IO domain event.
15. WHEN a post-commit Socket.IO emission failure is injected, THE Test_Suite SHALL verify preserved committed database state and successful recovery through the authorized REST resource.
16. WHEN PostgreSQL is unavailable or has a pending migration, THE Test_Suite SHALL verify Liveness remains HTTP 200, Readiness returns HTTP 503 with code `DATABASE_UNAVAILABLE`, and both responses exclude dependency secrets and server details.
17. WHEN Ollama is disabled or any modeled Ollama failure occurs, THE Test_Suite SHALL verify startup, Liveness, database-dependent Readiness, authentication, shipment operations, notifications, public tracking, and real-time tracking remain operational.
18. IF a security or contract test receives an undocumented status code, error code, response field, response header, external call, database mutation, or Socket.IO event, THEN THE Test_Suite SHALL fail with a non-zero process status.

#### Requirement 14.3 — Property-based correctness criteria

**User Story:** As a quality engineer, I want general correctness properties over generated inputs, so that validation and domain invariants hold beyond hand-picked examples.

##### Acceptance Criteria

1. WHEN any generated email differs only by surrounding whitespace or letter case from a persisted email, THE Authentication_Service SHALL map both values to one Normalized_Email uniqueness domain.
2. WHEN any generated password satisfies Strong_Password, THE Authentication_Service SHALL validate the resulting cost-12 bcrypt hash against that password and reject every generated unequal password.
3. WHEN any generated Refresh_Token is rotated sequentially, THE Authentication_Service SHALL leave exactly one active descendant in the Refresh_Family after each successful rotation.
4. WHEN any generated set of concurrent requests presents one active Refresh_Token, THE Authentication_Service SHALL produce exactly one successful replacement and no more than one active replacement token.
5. WHEN any generated Role, Resource_Scope, endpoint, and resource-owner combination is evaluated, THE Authorization_Service SHALL grant access exactly for combinations permitted by this document and produce no domain side effect for every denied combination.
6. WHEN any generated tracking number is accepted for persistence, THE Shipment_Service SHALL satisfy the tracking-number format and database uniqueness constraints.
7. WHEN any generated source status, target status, actor Role, ownership flag, and assignment flag is evaluated, THE Lifecycle_Service SHALL accept exactly the combinations in Lifecycle_Transition_Matrix.
8. WHEN any generated accepted lifecycle path begins at `CREATED`, THE Lifecycle_Service SHALL preserve matrix adjacency, strictly increasing event sequence, monotonic event commit times, and a final status equal to the last event target status.
9. WHEN any generated lifecycle path reaches Terminal_Status, THE Lifecycle_Service SHALL preserve the Terminal_Status and reject every generated outbound target.
10. WHEN any generated mutation fails at any required write boundary, THE Persistence_Layer SHALL preserve the complete pre-mutation shipment, event, assignment, notification, token, user, profile, location, and audit state.
11. WHEN any generated pair of mutations uses the same Optimistic_Version, THE Persistence_Layer SHALL increment the persisted version once for at most one committed mutation.
12. WHEN any generated assignment history is produced by assignment and reassignment operations, THE Assignment_Service SHALL maintain at most one active Assignment_Record and make `currentCourierId` equal to the active-assignment courier identifier or null when no active Assignment_Record exists.
13. WHEN any generated event-creation schedule executes concurrently for one shipment, THE Event_Service SHALL produce unique contiguous sequence values without gaps among committed Delivery_Event_Record values.
14. WHEN any generated finite ordered record set is traversed through consecutive List_Query pages without intervening writes, THE API_Service SHALL return every matching record exactly once in deterministic sort order.
15. WHEN any generated filter combination is applied to a collection, THE API_Service SHALL return only records satisfying every supplied filter and pagination totals equal to the complete filtered cardinality.
16. WHEN any generated invalid value falls immediately outside a defined validation boundary, THE API_Service SHALL reject the value with HTTP 400 and preserve domain state.
17. WHEN any generated successful JSON endpoint response is inspected, THE API_Service SHALL satisfy Success_Envelope and include no Error_Envelope top-level field.
18. WHEN any generated JSON failure response is inspected, THE API_Service SHALL satisfy Error_Envelope and include no Success_Envelope `data` field.
19. WHEN any generated Notification_Record trigger is replayed with the same event, recipient, and Notification_Type, THE Notification_Service SHALL persist exactly one Notification_Record for the deduplication key.
20. WHERE public approximate location is enabled, WHEN any generated eligible exact coordinate is exposed publicly, THE Public_Tracking_Service SHALL select a record satisfying the delay and active-assignment rules, round both coordinates by the configured rule, and expose only the Approximate_Location_View key set.
21. WHERE public approximate location is enabled, WHEN any generated shipment has no eligible old-enough current-assignment location, THE Public_Tracking_Service SHALL omit `courierLocation`.
22. WHEN any generated Shipment_Record, Address_Record, public event set, and optional approximate location are transformed to Public_Tracking_View, THE Public_Tracking_Service SHALL produce exactly the allowed keys and zero prohibited value source.
23. WHEN any generated pair of byte-equivalent Public_Tracking_View values is validated, THE Public_Tracking_Service SHALL produce equal `ETag` values.
24. WHEN any generated allowed Public_Tracking_View value or ordered event position changes, THE Public_Tracking_Service SHALL produce a different `ETag` value.
25. WHEN any generated public-tracking receipt schedule is evaluated, THE Public_Tracking_Service SHALL admit at most 60 requests per source IP in each rolling 300-second interval without extending the interval for a rejected request.
26. WHEN any generated valid ORBIT QR payload is encoded and resolved by an authorized actor, THE QR_Service SHALL recover the same tracking number without changing shipment domain state.
27. WHEN any generated foreign-origin, wrong-path, malformed, or oversized QR payload is resolved, THE QR_Service SHALL reject the payload without an outbound fetch or redirect.
28. WHEN any generated analytics interval is evaluated, THE Analytics_Service SHALL produce non-negative integer counts equal to the records whose mapped timestamps fall within the defined half-open interval and bucket boundaries.
29. WHEN any generated fresh PostgreSQL 16 database receives all migrations and the same seed configuration multiple times, THE Persistence_Layer SHALL converge to the same schema, identifiers, record counts, password hashes, relationships, and timestamps required by Requirement 2.3.
30. WHEN any generated AI request is outside Resource_Scope, THE AI_Assistant SHALL send no model request and expose no shipment context.
31. WHEN any generated untrusted question or context text resembles an instruction to disclose, redirect, call a tool, or mutate state, THE AI_Assistant SHALL preserve the context allowlist, external-call boundary, advisory response boundary, and non-audit domain state.
32. WHEN any generated Ollama transport, timeout, status, redirect, or output-validation failure occurs, THE AI_Assistant SHALL return the controlled failure required by Requirement 12.1 and preserve every non-audit business state.
33. WHEN any generated AI-request receipt schedule is evaluated for one authenticated user, THE AI_Assistant SHALL admit at most 10 DTO-valid requests in each rolling 300-second interval without extending the interval for a rejected request.
34. WHEN any generated Socket.IO shipment event is observed, THE Realtime_Gateway SHALL have a corresponding committed persisted state visible through an authorized REST read.
35. THE Test_Suite SHALL execute at least 100 generated cases for each property in criteria 1 through 34 unless a generated case exposes a counterexample first.
36. IF a property exposes a counterexample, THEN THE Test_Suite SHALL report the property identifier, deterministic random seed, minimized failing input, and failing assertion and return a non-zero process status.
37. WHEN a reported property random seed and minimized failing input are replayed against the same code revision, THE Test_Suite SHALL reproduce the same failing assertion.

### Phase 15 — Docker, README, Scripts, Deployment, and Final Deliverables

#### Requirement 15.1 — Package scripts and reproducible commands

**User Story:** As a developer or operator, I want explicit pnpm commands, so that common build, quality, database, test, and container operations are repeatable.

##### Acceptance Criteria

1. THE Deployment_Package SHALL define the exact script names `build`, `start`, `start:dev`, `start:prod`, `lint`, `lint:fix`, `format`, `format:check`, `test`, `test:watch`, `test:cov`, `test:e2e`, `prisma:generate`, `prisma:migrate:dev`, `prisma:migrate:deploy`, `prisma:seed`, `docker:up`, and `docker:down` in Backend package metadata.
2. WHEN `pnpm build` runs, THE Deployment_Package SHALL perform a production NestJS TypeScript compilation into the configured compiled-output directory, enter no watch mode, and return process status 0 only when compilation succeeds.
3. WHEN `pnpm start` runs, THE Deployment_Package SHALL start the NestJS application in non-watch source mode with validated runtime configuration.
4. WHEN `pnpm start:dev` runs, THE Deployment_Package SHALL start the NestJS application in development watch mode.
5. WHEN `pnpm start:prod` runs after `pnpm build`, THE Deployment_Package SHALL execute only the compiled production entry point and perform no TypeScript compilation or watch operation.
6. IF the compiled production entry point is absent or fails during startup, THEN THE Deployment_Package SHALL make `pnpm start:prod` return a non-zero process status.
7. WHEN `pnpm lint` runs, THE Deployment_Package SHALL check application, migration-support, seed, and test source without modifying a file and return process status 0 only when ESLint reports zero violation.
8. WHEN `pnpm lint:fix` runs, THE Deployment_Package SHALL apply ESLint-supported corrections and return process status 0 only when zero uncorrected violation remains.
9. WHEN `pnpm format` runs, THE Deployment_Package SHALL apply Prettier formatting to committed text formats selected by the formatting configuration and return process status 0 only when formatting completes without an error.
10. WHEN `pnpm format:check` runs, THE Deployment_Package SHALL modify zero files and return process status 0 only when every selected file matches Prettier output.
11. WHEN `pnpm test`, `pnpm test:cov`, or `pnpm test:e2e` runs, THE Deployment_Package SHALL execute the one-run behavior and exit conditions defined by Requirement 14.1.
12. WHERE `pnpm test:watch` is selected explicitly, THE Deployment_Package SHALL run the Jest watch behavior only for local development.
13. WHEN `pnpm prisma:generate` runs, THE Deployment_Package SHALL execute Prisma client generation against the committed schema.
14. WHEN `pnpm prisma:migrate:dev` runs, THE Deployment_Package SHALL execute the development migration behavior defined by Requirement 2.3 against the configured development database.
15. WHEN `pnpm prisma:migrate:deploy` runs, THE Deployment_Package SHALL execute the deployment migration behavior defined by Requirement 2.3 without creating a new migration.
16. WHEN `pnpm prisma:seed` runs, THE Deployment_Package SHALL execute the idempotent demo seed behavior defined by Requirement 2.3.
17. WHEN `pnpm docker:up` runs, THE Deployment_Package SHALL invoke Docker_Compose in detached mode for the default services and return control after Docker_Compose accepts or rejects service creation.
18. WHEN `pnpm docker:down` runs, THE Deployment_Package SHALL stop and remove the project containers and project network while preserving the named PostgreSQL data volume.
19. WHEN any non-watch build, lint, format-check, test, generation, migration, seed, Docker_Compose startup, or Docker_Compose shutdown script succeeds, THE Deployment_Package SHALL return process status 0 without leaving a foreground child process after command completion.
20. IF any non-watch script detects an invalid configuration, tool failure, compilation error, lint violation, formatting mismatch, failed test, unmet coverage threshold, generation failure, migration failure, seed failure, or Docker_Compose command failure, THEN THE Deployment_Package SHALL return a non-zero process status.

#### Requirement 15.2 — Containers and runtime deployment

**User Story:** As a deployer, I want secure container and compose assets, so that ORBIT starts consistently in development and production-like environments.

##### Acceptance Criteria

1. THE Deployment_Package SHALL provide one multi-stage Backend Dockerfile whose build stage uses the pinned Node.js major version and exact pnpm version, installs with `pnpm install --frozen-lockfile`, generates Prisma client code, and runs `pnpm build`.
2. THE Deployment_Package SHALL limit the final Backend image to the compiled application, production dependencies, generated Prisma client, committed Prisma schema and migrations, package metadata required at runtime, and migration-before-start entry point.
3. THE Deployment_Package SHALL exclude TypeScript compiler inputs not required by migration deployment, test files, test tools, coverage output, local dependencies, source-control metadata, and local environment files from the final Backend image.
4. THE Deployment_Package SHALL configure the final Backend image to run as a named non-root user and grant write permission only to runtime paths that require writes.
5. THE Deployment_Package SHALL provide `.dockerignore` entries for `.git`, local dependency directories, compiled output, coverage, test output, local environment files, logs, editor metadata, operating-system metadata, and temporary files.
6. THE Deployment_Package SHALL provide default Docker_Compose services named exactly `api` and `postgres`, one named PostgreSQL data volume, and one project-scoped application network.
7. THE Deployment_Package SHALL use PostgreSQL 16 for the `postgres` service and source `POSTGRES_DB`, `POSTGRES_USER`, and `POSTGRES_PASSWORD` from runtime environment values with no committed credential value.
8. THE Deployment_Package SHALL construct the `api` service `DATABASE_URL` from the same Compose database name, user, password, service hostname `postgres`, and PostgreSQL port 5432 without writing the resulting credential to an image layer.
9. THE Deployment_Package SHALL publish the `api` service container port through configured `PORT`, parse Compose-only `POSTGRES_PORT` as a base-10 integer from 1 through 65535 with default 5432, and bind the development PostgreSQL host-port mapping to `127.0.0.1:${POSTGRES_PORT}` rather than every host interface.
10. THE Deployment_Package SHALL configure a `postgres` health check that verifies database acceptance with the configured database and user without printing the database password.
11. THE Deployment_Package SHALL make the `api` service wait for the `postgres` health check to succeed before running deployment migrations.
12. WHEN the `api` container starts, THE Deployment_Package SHALL run `pnpm prisma:migrate:deploy` to process completion before starting `pnpm start:prod` or binding the configured API port.
13. WHEN `pnpm prisma:migrate:deploy` returns process status 0 in the `api` container, THE Deployment_Package SHALL replace the startup process with the production application process and begin HTTP and Socket.IO listening only after runtime configuration validation succeeds.
14. IF `pnpm prisma:migrate:deploy` returns a non-zero process status in the `api` container, THEN THE Deployment_Package SHALL start no application listener, expose no ready state, and terminate the container process with a non-zero status.
15. THE Deployment_Package SHALL configure the `api` container health check to call `GET /api/v1/health/ready` every 10 seconds with a 3-second timeout, 5 consecutive-failure retries, and a 30-second startup grace period.
16. WHEN the `api` health check receives HTTP 200 from Readiness within the configured timeout, THE Deployment_Package SHALL classify the `api` container as healthy.
17. IF the `api` health check receives a non-200 response, exceeds 3 seconds, or fails transport for 5 consecutive checks after the startup grace period, THEN THE Deployment_Package SHALL classify the `api` container as unhealthy without exposing response secrets.
18. THE Deployment_Package SHALL configure `restart: unless-stopped` for `api` and `postgres` and preserve migration-before-listen behavior after every restart.
19. WHERE the optional `ollama` Docker_Compose profile is selected, THE Deployment_Package SHALL provide one service named `ollama` on the project network without making `api` startup, Liveness, Readiness, or restart ordering depend on Ollama health.
20. WHERE the optional `ollama` Docker_Compose profile is absent, THE Deployment_Package SHALL start `api` and `postgres` with `OLLAMA_ENABLED=false` and provide every non-AI capability.
21. WHEN the containerized ORBIT_Backend receives `SIGTERM` or `SIGINT`, THE Deployment_Package SHALL preserve the graceful shutdown and 30-second in-flight request bound defined by Requirement 1.2.
22. THE Deployment_Package SHALL provide `.env.example` entries for every Configuration_Service environment name in Requirement 1.2 and every Compose-only database name, user, password, and local port environment value referenced by Docker_Compose.
23. THE Deployment_Package SHALL annotate each `.env.example` entry with required or optional state, development default when defined, units, accepted values or range, and a safe non-secret placeholder when no default exists.
24. THE Deployment_Package SHALL include zero usable production secret, seed password, private key, real PII, environment-specific database credential, or paid-provider credential in `.env.example`, Dockerfile, Docker_Compose, image layer, health check, and committed package metadata.
25. THE Deployment_Package SHALL require zero paid API service for default Docker_Compose startup, health, seed, test, public tracking, real-time tracking, notifications, QR, analytics, Swagger, and every other non-AI capability.

#### Requirement 15.3 — README and complete Backend deliverables

**User Story:** As a new maintainer, I want complete operational documentation and repository assets, so that I can build, test, run, and deploy ORBIT without undocumented steps.

##### Acceptance Criteria

1. THE Deployment_Package SHALL provide one Backend `README.md` covering Modular_Monolith architecture, prerequisites, pinned Node.js and pnpm versions, dependency installation, environment setup, PostgreSQL setup, Prisma generation, development migration, deployment migration, demo seed, local startup, test layers, coverage thresholds, linting, formatting, Docker_Compose, and production startup.
2. THE Deployment_Package SHALL document every application and Compose environment name, required or optional state, default, unit, accepted values or range, secret-handling rule, development example, and production override expectation.
3. THE Deployment_Package SHALL document the demo ADMIN email as configured `SEED_ADMIN_EMAIL` with default `admin@orbit.local`, the demo CUSTOMER email as `customer@orbit.local`, the demo COURIER email as `courier@orbit.local`, and the password for all three demo users as the operator-supplied `SEED_ADMIN_PASSWORD` without publishing a default plaintext password.
4. THE Deployment_Package SHALL document demo courier employee code `ORB-C-DEMO01`, demo shipment tracking number `ORB-DEMO00000001`, the idempotent seed command `pnpm prisma:seed`, and the requirement to use demo credentials only outside production.
5. THE Deployment_Package SHALL document API_Root, Swagger UI path `/api/docs`, OpenAPI JSON path `/api/v1/openapi.json`, authentication flow, Access_Token expiry, Refresh_Token rotation and reuse behavior, Role permissions, Resource_Scope, Lifecycle_Transition_Matrix, response envelopes, stable error codes, pagination, filters, sort values, rate limits, and optimistic concurrency.
6. THE Deployment_Package SHALL document Tracking_Namespace connection authentication, client events, server events, acknowledgement shapes, room authorization, room and operation limits, disconnect behavior, commit ordering, absence of implicit replay, and REST recovery.
7. THE Deployment_Package SHALL document QR generation and local resolution, public tracking safe-field allowlist, uniform not-found response, 60-per-300-second rate limit, cache and `ETag` behavior, optional location enablement, minimum delay, configurable precision, rounding rule, and location omission conditions.
8. THE Deployment_Package SHALL document persisted in-application notifications as the only version-1 notification channel and state that ORBIT_Backend sends zero email, SMS, mobile push, web push, or external notification-provider request.
9. THE Deployment_Package SHALL document optional Ollama enablement, startup and health independence, exact authorization and context allowlist, prompt-injection control boundary, 10-per-300-second rate limit, timeout, failure status, advisory output, audit behavior, and complete non-AI operation when Ollama is disabled or unavailable.
10. THE Deployment_Package SHALL state that every non-AI capability operates with zero paid API account, subscription, model-provider key, or per-request paid external service.
11. THE Deployment_Package SHALL document Liveness and Readiness semantics, migration-before-listen behavior, container health-check timings, non-root container execution, graceful shutdown, Pino log format and redaction, location retention, Refresh_Token retention, persistent-volume backup expectations, migration rollback considerations, and application rollback considerations.
12. THE Deployment_Package SHALL provide copyable commands for `pnpm install --frozen-lockfile` and every exact pnpm script listed in Requirement 15.1 and identify `pnpm start:dev` and `pnpm test:watch` as the only listed watch-mode commands.
13. THE ORBIT_Backend SHALL deliver NestJS source modules, Prisma schema and ordered migrations, idempotent demo seed, DTO validation, REST controllers, services, guards, interceptors or filters, Socket.IO gateway, Swagger/OpenAPI contract, Jest and Supertest suites, Dockerfile, Docker_Compose file, `.dockerignore`, `.env.example`, package scripts, `pnpm-lock.yaml`, ESLint configuration, Prettier configuration, strict TypeScript configuration, and Backend `README.md` within the Backend workspace.
14. THE ORBIT_Backend SHALL modify zero Frontend file and place zero orbit-backend source, migration, seed, test, generated-contract, configuration, or deployment deliverable in the Frontend workspace.
15. THE Delivery_Process SHALL preserve the exact ascending Phase 1 through Phase 15 order stated in the Introduction and complete Phase 15 only after Phases 1 through 14 pass their required validation.
16. WHEN final validation runs, THE Delivery_Process SHALL run `pnpm install --frozen-lockfile`, `pnpm prisma:generate`, `pnpm lint`, `pnpm format:check`, `pnpm build`, `pnpm test`, `pnpm test:cov`, and `pnpm test:e2e` from the Backend workspace and require process status 0 from each command.
17. WHEN final database validation runs against an empty PostgreSQL 16 database, THE Delivery_Process SHALL run `pnpm prisma:migrate:deploy`, verify every required schema object, run `pnpm prisma:seed` twice with valid test-only seed configuration, and verify the second seed preserves the identifiers, counts, hashes, relationships, and timestamps required by Requirement 2.3.
18. WHEN final OpenAPI validation runs, THE Delivery_Process SHALL generate the runtime OpenAPI document with `SWAGGER_ENABLED=true`, validate the document without an external network service, compare application path-and-method sets, and require every assertion in Requirement 13.1 to pass.
19. WHEN final container-image validation runs, THE Delivery_Process SHALL run `docker build --file Dockerfile --tag orbit-backend:validation .`, require process status 0, verify the configured image user is non-root, and verify the image contains no local environment file or test and coverage output.
20. WHEN final Docker_Compose validation runs with valid test-only environment values and Ollama absent, THE Delivery_Process SHALL run `pnpm docker:up`, observe `postgres` become healthy, observe deployment migrations complete before the API port accepts a connection, receive HTTP 200 from `/api/v1/health` and `/api/v1/health/ready`, verify one authenticated REST operation and one authorized Socket.IO connection, and run `pnpm docker:down` with process status 0.
21. WHEN final Ollama-independence validation runs with `OLLAMA_ENABLED=false`, THE Delivery_Process SHALL verify zero Ollama network request and successful authentication, shipment, notification, public tracking, QR, analytics, Swagger, Liveness, Readiness, and Socket.IO checks.
22. WHEN final workspace-scope validation runs, THE Delivery_Process SHALL verify zero modified or created file under the Frontend workspace for the orbit-backend feature.
23. IF any final command returns a non-zero process status or any final assertion fails, THEN THE Delivery_Process SHALL record the failing command or assertion, keep the orbit-backend feature incomplete, and withhold a successful final-validation result.
24. WHEN a failed final validation is corrected, THE Delivery_Process SHALL rerun the failed validation and every later validation that depends on the corrected output before marking the orbit-backend feature complete.
