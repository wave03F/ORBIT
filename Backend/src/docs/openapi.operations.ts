import type { OpenAPIObject } from '@nestjs/swagger';

export interface OperationDoc {
  readonly summary: string;
  readonly description: string;
}

const SCOPE_404 =
  'A shipment outside the caller Resource_Scope returns the same non-disclosing ' +
  '404 `RESOURCE_NOT_FOUND` as an absent shipment.';
const COLLECTION =
  'Filters are intersected, `sortBy` is restricted to an allowlist, ordering is ' +
  'deterministic through an id tie-break, and `meta.pagination` reports `page`, ' +
  '`limit`, `total`, and `totalPages`.';
const VERSIONED =
  'The request must carry the observed `version`; a stale value returns 409 ' +
  '`VERSION_CONFLICT` and performs no write.';
const DEFAULT_LIMITS =
  'Subject to the default rolling limit of 300 requests per 300 seconds per ' +
  'authenticated user.';

/**
 * Per-operation documentation (Requirement 13.1.13), keyed by `METHOD path`.
 * The contract test asserts this table covers every documented operation
 * exactly, so it cannot fall behind a new route or retain a stale entry.
 */
export const OPERATION_DOCS: Record<string, OperationDoc> = {
  'POST /api/v1/auth/register': {
    summary: 'Register a customer account',
    description:
      'Creates a User_Record with role CUSTOMER and its Customer_Record in one ' +
      'transaction, then issues an Access_Token and a Refresh_Token. Requires no ' +
      'Access_Token. A duplicate email returns 409 `EMAIL_ALREADY_EXISTS`. ' +
      'Password strength and Safe_Text rules are enforced before any write. ' +
      'Subject to the default unauthenticated limit of 100 requests per 300 ' +
      'seconds per source IP.',
  },
  'POST /api/v1/auth/login': {
    summary: 'Exchange credentials for tokens',
    description:
      'Verifies the password with a constant-work comparison so an unknown email ' +
      'and a wrong password are indistinguishable, then issues a token pair. ' +
      'Requires no Access_Token. After five failed attempts for one identity ' +
      'inside a rolling 300-second window the endpoint returns 429 ' +
      '`RATE_LIMITED` with `Retry-After`.',
  },
  'POST /api/v1/auth/refresh': {
    summary: 'Rotate a refresh token',
    description:
      'Rotates the supplied Refresh_Token and returns a new pair. Exactly one ' +
      'concurrent rotation wins. Replaying a consumed token is treated as reuse ' +
      'and revokes the whole token family. Requires no Access_Token. The example ' +
      'value is a non-secret placeholder.',
  },
  'POST /api/v1/auth/logout': {
    summary: 'Revoke one refresh token',
    description:
      'Revokes the supplied Refresh_Token. The operation is idempotent: a token ' +
      'that is already revoked or unknown still produces a success response ' +
      'without disclosing which case occurred.',
  },
  'POST /api/v1/auth/logout-all': {
    summary: 'Revoke every session',
    description:
      'Revokes every Refresh_Token for the authenticated user and increments the ' +
      'token version, which invalidates every outstanding Access_Token and ' +
      'disconnects the user Socket.IO sessions.',
  },
  'GET /api/v1/auth/me': {
    summary: 'Read the authenticated principal',
    description:
      'Returns the identity derived from the Access_Token. No credential, ' +
      'password hash, token hash, or token version is exposed.',
  },

  'GET /api/v1/health': {
    summary: 'Liveness probe',
    description:
      'Reports process liveness with uptime and version. Requires no ' +
      'Access_Token, touches no dependency, and performs no database access.',
  },
  'GET /api/v1/health/ready': {
    summary: 'Readiness probe',
    description:
      'Reports readiness after verifying database connectivity. Requires no ' +
      'Access_Token. An unavailable dependency returns 503 ' +
      '`DEPENDENCY_UNAVAILABLE`.',
  },

  'GET /api/v1/users/me': {
    summary: 'Read the own user profile',
    description: `Returns the caller User_View. ${DEFAULT_LIMITS}`,
  },
  'PATCH /api/v1/users/me': {
    summary: 'Update the own user profile',
    description:
      'Updates a non-empty subset of the mutable profile fields. Role, activity, ' +
      'email, and credential fields are server-controlled and are rejected as ' +
      'unknown properties.',
  },
  'PATCH /api/v1/users/me/password': {
    summary: 'Change the own password',
    description:
      'Verifies the current password inside the transaction under a row lock, ' +
      'stores the new hash, increments the token version, and revokes every ' +
      'Refresh_Token. Concurrent attempts cannot both succeed.',
  },

  'GET /api/v1/customers/me': {
    summary: 'Read the own customer profile',
    description: 'CUSTOMER only. Another role receives 403 `FORBIDDEN`.',
  },
  'PATCH /api/v1/customers/me': {
    summary: 'Update the own customer profile',
    description:
      'CUSTOMER only. `companyName` is required in the body and may be null to ' + 'clear it.',
  },
  'POST /api/v1/customers': {
    summary: 'Create a customer account',
    description:
      'ADMIN only. Creates the User_Record and Customer_Record in one ' +
      'transaction. A duplicate email returns 409 `EMAIL_ALREADY_EXISTS`.',
  },
  'GET /api/v1/customers': {
    summary: 'List customers',
    description: `ADMIN only. ${COLLECTION}`,
  },
  'GET /api/v1/customers/{customerId}': {
    summary: 'Read one customer',
    description: 'ADMIN only. An unknown identifier returns 404 `RESOURCE_NOT_FOUND`.',
  },
  'PATCH /api/v1/customers/{customerId}': {
    summary: 'Update one customer',
    description: 'ADMIN only. Only the declared mutable fields are accepted.',
  },

  'GET /api/v1/couriers/me': {
    summary: 'Read the own courier profile',
    description: 'COURIER only. Another role receives 403 `FORBIDDEN`.',
  },
  'PATCH /api/v1/couriers/me/availability': {
    summary: 'Set the own availability',
    description:
      'COURIER only. Sets `isAvailable`. Availability does not by itself change ' +
      'any existing Assignment_Record.',
  },
  'POST /api/v1/couriers': {
    summary: 'Create a courier account',
    description:
      'ADMIN only. Creates the User_Record and Courier_Record in one ' +
      'transaction. A duplicate email or employee code returns 409.',
  },
  'GET /api/v1/couriers': {
    summary: 'List couriers',
    description: `ADMIN only. ${COLLECTION}`,
  },
  'GET /api/v1/couriers/{courierId}': {
    summary: 'Read one courier',
    description: 'ADMIN only. An unknown identifier returns 404 `RESOURCE_NOT_FOUND`.',
  },
  'PATCH /api/v1/couriers/{courierId}': {
    summary: 'Update one courier',
    description:
      'ADMIN only. A non-empty subset of the mutable fields is required. A ' +
      'duplicate employee code returns 409 `ASSIGNMENT_CONFLICT`.',
  },
  'GET /api/v1/couriers/me/assignments': {
    summary: 'List the own assignments',
    description:
      `COURIER only. ${COLLECTION} The optional \`active\` filter selects ` +
      'assignments that have not ended.',
  },

  'POST /api/v1/shipments': {
    summary: 'Create a shipment',
    description:
      'CUSTOMER only. Creates the Shipment_Record, both Address_Records, and the ' +
      'sequence-1 Delivery_Event_Record in one transaction, and generates a ' +
      'tracking number matching `^ORB-[A-Z0-9]{12}$`. Equivalent pickup and ' +
      'delivery addresses are rejected with 400 `VALIDATION_ERROR`.',
  },
  'GET /api/v1/shipments': {
    summary: 'List shipments in scope',
    description:
      'A CUSTOMER sees only owned shipments, a COURIER only assigned shipments, ' +
      `and an ADMIN all shipments. ${COLLECTION}`,
  },
  'GET /api/v1/shipments/{shipmentId}': {
    summary: 'Read one shipment',
    description:
      'Returns Shipment_Detail_View. The owner and an ADMIN see full addresses; a ' +
      'courier whose assignment has ended sees locality-level addresses only. ' +
      `${SCOPE_404}`,
  },
  'PATCH /api/v1/shipments/{shipmentId}': {
    summary: 'Update shipment details',
    description:
      `Owner or ADMIN. ${VERSIONED} Details may be edited only while the shipment ` +
      'is in an early status; a later status returns 422 `INVALID_TRANSITION`. ' +
      `${SCOPE_404}`,
  },
  'PATCH /api/v1/shipments/{shipmentId}/status': {
    summary: 'Transition shipment status',
    description:
      'Applies one Lifecycle_Transition_Matrix step and records the matching ' +
      'Delivery_Event_Record, notifications, and audit entry in the same ' +
      'transaction. Conditional fields are validated first: a cancellation ' +
      'requires a reason and a failed delivery requires a reason code. A ' +
      'transition outside the matrix returns 422 `INVALID_TRANSITION`. ' +
      `${VERSIONED} ${SCOPE_404}`,
  },
  'GET /api/v1/shipments/{shipmentId}/tracking': {
    summary: 'Read the shipment timeline',
    description:
      'Returns the ordered event timeline visible to the caller. Internal events ' +
      `are included only for an ADMIN or an assigned courier. ${SCOPE_404}`,
  },

  'POST /api/v1/shipments/{shipmentId}/events': {
    summary: 'Append a manual event',
    description:
      'ADMIN or the courier on the active assignment; a CUSTOMER receives 403 ' +
      '`FORBIDDEN` before any lookup. Only `NOTE` and `EXCEPTION` are accepted, ' +
      '`occurredAt` must fall between 24 hours in the past and 5 minutes in the ' +
      'future, and a terminal shipment returns 422 `INVALID_TRANSITION`.',
  },
  'GET /api/v1/shipments/{shipmentId}/events': {
    summary: 'List shipment events',
    description:
      'Returns events filtered by the caller visibility. An owner sees public ' +
      `events only. ${COLLECTION} ${SCOPE_404}`,
  },

  'GET /api/v1/notifications': {
    summary: 'List own notifications',
    description:
      `Returns only notifications addressed to the caller. ${COLLECTION} The ` +
      'optional `unread` filter selects notifications that have not been read.',
  },
  'GET /api/v1/notifications/unread-count': {
    summary: 'Count unread notifications',
    description: 'Returns the number of unread notifications addressed to the caller.',
  },
  'PATCH /api/v1/notifications/read-all': {
    summary: 'Mark every notification read',
    description:
      'Marks every unread notification addressed to the caller as read. The ' +
      'operation is idempotent and performs no write when nothing is unread.',
  },
  'PATCH /api/v1/notifications/{notificationId}/read': {
    summary: 'Mark one notification read',
    description:
      'Idempotent: a notification that is already read still succeeds. A ' +
      'notification addressed to another user returns 404 `RESOURCE_NOT_FOUND`.',
  },

  'POST /api/v1/shipments/{shipmentId}/assign': {
    summary: 'Assign a courier',
    description:
      'ADMIN only. Creates the active Assignment_Record, moves the shipment to ' +
      '`ASSIGNED`, and records the assignment event and notifications in one ' +
      'transaction. The version is checked before courier eligibility, so a ' +
      'stale version returns 409 `VERSION_CONFLICT` rather than an eligibility ' +
      'error. A shipment that already has an active assignment returns 409 ' +
      `\`ASSIGNMENT_CONFLICT\`. ${VERSIONED}`,
  },
  'POST /api/v1/shipments/{shipmentId}/reassign': {
    summary: 'Reassign a courier',
    description:
      'ADMIN only. Ends the current Assignment_Record with reason `REASSIGNED`, ' +
      'creates the replacement, preserves the shipment status and original ' +
      'assignment instant, and records an internal reassignment event carrying ' +
      `the supplied reason. ${VERSIONED}`,
  },
  'GET /api/v1/shipments/{shipmentId}/assignments': {
    summary: 'List assignment history',
    description:
      'ADMIN only. Returns the assignment history newest first with a ' +
      'deterministic id tie-break. No courier contact value is exposed.',
  },

  'POST /api/v1/shipments/{shipmentId}/location': {
    summary: 'Record an exact courier location',
    description:
      'Only the courier on the active assignment may record a location, and only ' +
      'while the shipment is in an active delivery status; otherwise 422 ' +
      '`INVALID_TRANSITION`. `recordedAt` must fall between 5 minutes in the ' +
      'past and 30 seconds in the future. An out-of-order coordinate returns 409 ' +
      '`STALE_LOCATION`. The endpoint admits at most one update per second per ' +
      'assignment and returns 429 `RATE_LIMITED` with `Retry-After` otherwise. ' +
      'Audit records never carry coordinates.',
  },
  'GET /api/v1/shipments/{shipmentId}/location': {
    summary: 'Read the latest exact location',
    description:
      'The owner, the courier on the active assignment, or an ADMIN reads the ' +
      'newest Courier_Location_Record. Exact coordinates are never exposed ' +
      `publicly. ${SCOPE_404}`,
  },

  'GET /api/v1/admin/users': {
    summary: 'List users',
    description:
      `ADMIN only. ${COLLECTION} No password hash, token hash, or token version ` + 'is exposed.',
  },
  'GET /api/v1/admin/users/{userId}': {
    summary: 'Read one user with its profile',
    description:
      'ADMIN only. Returns the User_View plus the related customer or courier ' +
      'profile when one exists.',
  },
  'PATCH /api/v1/admin/users/{userId}/status': {
    summary: 'Activate or deactivate a user',
    description:
      'ADMIN only and idempotent. Deactivation revokes every Refresh_Token and ' +
      'increments the token version. Deactivating a courier that still holds an ' +
      'active delivery assignment, or the last active ADMIN, returns 409 ' +
      '`ASSIGNMENT_CONFLICT` and records a sanitized denial audit entry.',
  },
  'GET /api/v1/admin/audit-logs': {
    summary: 'List audit records',
    description:
      `ADMIN only. ${COLLECTION} The projection excludes the stored source IP ` + 'and user agent.',
  },
  'GET /api/v1/admin/analytics/overview': {
    summary: 'Read aggregate counts',
    description:
      'ADMIN only. Counts use the half-open interval `[from, to)`; `to` defaults ' +
      'to the receipt instant and `from` to 30 days earlier, and the interval may ' +
      'not exceed 366 days. Every value is a non-negative integer and no ' +
      'customer identity, address, coordinate, or package value is exposed.',
  },
  'GET /api/v1/admin/analytics/shipments': {
    summary: 'Read bucketed shipment counts',
    description:
      'ADMIN only. Returns one row per local calendar bucket (`day`, `week`, or ' +
      '`month`) intersecting the interval, in ascending order, resolved in the ' +
      'supplied IANA `timezone`. An unrecognized timezone returns 400 ' +
      '`VALIDATION_ERROR`.',
  },
  'GET /api/v1/admin/analytics/couriers': {
    summary: 'Read per-courier metrics',
    description:
      'ADMIN only. Returns one row per courier ordered by employee code then id. ' +
      'Average delivery minutes are rounded half up to a hundredth and are null ' +
      'when no sample qualifies.',
  },

  'GET /api/v1/shipments/{shipmentId}/qr': {
    summary: 'Generate the shipment QR image',
    description:
      'The owner, the courier on the active assignment, or an ADMIN receives a ' +
      'PNG encoding exactly the normalized public tracking base URL, one `/`, ' +
      'and the tracking number. The image is generated in process with no DNS ' +
      'lookup, HTTP request, or external provider call, the response carries ' +
      '`Cache-Control: private, no-store`, and no database write occurs. The ' +
      'payload contains no internal identifier, name, contact value, address, ' +
      `coordinate, status, or token. ${SCOPE_404}`,
  },
  'POST /api/v1/qr/resolve': {
    summary: 'Resolve a scanned QR payload',
    description:
      'ADMIN or the courier on the active assignment; a CUSTOMER receives 403 ' +
      '`FORBIDDEN` before the payload is parsed. The payload is compared byte for ' +
      'byte against the canonical form, so any foreign origin, altered path, ' +
      'case difference, percent encoding, query, fragment, or trailing character ' +
      'returns 400 `VALIDATION_ERROR` with no shipment query. Resolution is ' +
      'entirely local: no DNS lookup, HTTP request, or redirect occurs, and the ' +
      'endpoint never returns a 3xx response. Exactly one sanitized audit record ' +
      'is written, and the supplied payload is never stored.',
  },

  'GET /api/v1/public/tracking/{trackingNumber}': {
    summary: 'Read the redacted public tracking view',
    description:
      'Requires no Access_Token. Admission is evaluated before format ' +
      'validation, lookup, and conditional handling, and admits at most 60 ' +
      'requests per 300 seconds per source IP. A malformed and an unknown ' +
      'tracking number return the identical no-store 404 with no `ETag`, so ' +
      'existence is never revealed. The projection is limited to locality-level ' +
      'origin and destination and public events, and excludes internal ' +
      'identifiers, event sequence, names, contact values, street lines, postal ' +
      'codes, package values, and exact coordinates. A successful response ' +
      'carries `Cache-Control: public, max-age=30` and a strong quoted `ETag` ' +
      'derived only from the projection; a matching `If-None-Match` member or ' +
      '`*` returns 304 with zero body bytes. Any approximate courier location is ' +
      'delayed and rounded, and is omitted whenever the feature is disabled, the ' +
      'status is inactive, there is no active assignment, or no record is old ' +
      'enough.',
  },

  'POST /api/v1/ai/shipments/{shipmentId}/summary': {
    summary: 'Generate an advisory shipment summary',
    description:
      'Available only while `OLLAMA_ENABLED` is true; otherwise the endpoint ' +
      'returns 404 `FEATURE_DISABLED` with `Cache-Control: no-store` before any ' +
      'lookup, audit write, or outbound request. Admission admits at most 10 ' +
      'requests per 300 seconds per authenticated user. The body is exactly `{}` ' +
      'or exactly `{ "question": string }` with 1 through 500 characters. Model ' +
      'context is restricted to status, service level, locality-level origin and ' +
      'destination, the estimated delivery instant, and the events visible to the ' +
      'caller; shipment text and the question are treated as untrusted data that ' +
      'cannot widen the context, change authorization, or trigger an action. At ' +
      'most one outbound request is made, with no redirect following and no ' +
      'retry. Both outcomes commit exactly one sanitized audit record before ' +
      'responding, and the record carries no prompt, context, answer, endpoint ' +
      'detail, or credential. The answer is advisory plain text, is never ' +
      'persisted, and never affects lifecycle truth, events, notifications, ' +
      `analytics, the public view, or Socket.IO events. ${SCOPE_404}`,
  },
};

/** Attach the per-operation summary and description (Requirement 13.1.13). */
export function applyOperationDocumentation(document: OpenAPIObject): void {
  for (const [path, item] of Object.entries(document.paths ?? {})) {
    for (const method of ['get', 'post', 'put', 'patch', 'delete'] as const) {
      const operation = (
        item as Record<string, { summary?: string; description?: string } | undefined>
      )[method];
      if (!operation) {
        continue;
      }
      const doc = OPERATION_DOCS[`${method.toUpperCase()} ${path}`];
      if (doc) {
        operation.summary = doc.summary;
        operation.description = doc.description;
      }
    }
  }
}
