import type { INestApplication } from '@nestjs/common';
import { DocumentBuilder, OpenAPIObject, SwaggerModule } from '@nestjs/swagger';
import { SERVER_EVENT_NAMES } from '../realtime/subscription.contract';
import { applyResponseDocumentation } from './openapi.responses';
import { applyOperationDocumentation } from './openapi.operations';

/** The single bearer security scheme name used across the document (13.1.11). */
export const BEARER_SCHEME = 'access-token';

/** Paths that serve documentation and are excluded from router parity (13.1.19). */
export const DOCUMENTATION_PATHS = ['/api/docs', '/api/v1/openapi.json'] as const;

/**
 * The non-REST Socket.IO section (Requirement 13.1.15). It is attached as a
 * vendor extension so the REST contract stays schema-valid while the realtime
 * contract remains discoverable.
 */
export const SOCKET_IO_SECTION = {
  namespace: '/tracking',
  transport: 'Socket.IO 4.x',
  connectionAuthentication: {
    mechanism: 'handshake auth payload',
    field: 'accessToken',
    description:
      'The client must supply a valid Access_Token as handshake.auth.accessToken. ' +
      'No query parameter, cookie, or header is read. A rejected handshake emits ' +
      'connect_error with a data object carrying a stable code.',
    rejectionCodes: [
      'MISSING_TOKEN',
      'INVALID_TOKEN',
      'TOKEN_EXPIRED',
      'USER_INACTIVE',
      'TOKEN_REVOKED',
    ],
  },
  clientEvents: [
    {
      name: 'tracking:subscribe',
      payload: { shipmentId: 'uuid' },
      payloadAllowlist: ['shipmentId'],
      description:
        'Subscribes the socket to one shipment room. The payload must contain ' +
        'exactly one property. The acknowledgement is { ok: true, shipmentId } on ' +
        'success or { ok: false, code, message } on rejection.',
      acknowledgement: {
        success: { ok: true, shipmentId: 'uuid' },
        failure: { ok: false, code: 'RESOURCE_NOT_FOUND', message: 'string' },
      },
    },
    {
      name: 'tracking:unsubscribe',
      payload: { shipmentId: 'uuid' },
      payloadAllowlist: ['shipmentId'],
      description:
        'Removes the socket from one shipment room. Unsubscribing from a room the ' +
        'socket does not occupy is acknowledged successfully and is idempotent.',
      acknowledgement: {
        success: { ok: true, shipmentId: 'uuid' },
        failure: { ok: false, code: 'VALIDATION_ERROR', message: 'string' },
      },
    },
  ],
  serverEvents: Object.values(SERVER_EVENT_NAMES).map((name) => ({
    name,
    description:
      'Emitted only after the originating database transaction commits, in commit ' +
      'order, and only to rooms the recipient is authorized to occupy. The payload ' +
      'carries an allowlisted projection and never carries credentials, contact ' +
      'values, street lines, or audit data.',
  })),
  roomAuthorization: {
    userRoom: 'user:{userId} Ã¢â‚¬â€ joined automatically for the authenticated principal.',
    shipmentRoom:
      'shipment:{shipmentId} Ã¢â‚¬â€ joined only for the owner, the courier on the active ' +
      'assignment, or an ADMIN. Loss of scope evicts the socket from the room.',
  },
  limits: {
    shipmentRoomsPerSocket: 50,
    subscriptionOperations: '20 per rolling 60 seconds per socket',
  },
  disconnectionConditions: [
    'Access_Token expiry is reached (disconnect within 30 seconds).',
    'The User_Record becomes inactive.',
    'The token version is incremented by logout-all or a password change.',
    'The client disconnects.',
  ],
  commitOrdering:
    'Domain events are queued in the commit plan and dispatched only after a ' +
    'successful commit, preserving the order produced by the use case.',
  restRecovery:
    'A client that misses an event recovers authoritative state from the REST ' +
    'endpoints: GET /api/v1/shipments/{shipmentId}, ' +
    'GET /api/v1/shipments/{shipmentId}/events, ' +
    'GET /api/v1/shipments/{shipmentId}/location, and GET /api/v1/notifications.',
} as const;

const DESCRIPTION = [
  'ORBIT delivery tracking API.',
  '',
  '**Envelopes.** Every JSON success response is a Success_Envelope',
  '(`{ success: true, data, meta }`); every JSON failure response is an',
  'Error_Envelope (`{ success: false, error: { code, message, details? }, meta }`).',
  'Collection responses add `meta.pagination` with `page`, `limit`, `total`, and',
  '`totalPages`.',
  '',
  '**Authorization.** Protected operations require a bearer Access_Token. Role',
  'restrictions are stated per operation. A resource outside the caller',
  'Resource_Scope returns a deliberately non-disclosing 404 `RESOURCE_NOT_FOUND`',
  'rather than 403, so existence is never revealed. A role mismatch at the',
  'endpoint level returns 403 `FORBIDDEN`.',
  '',
  '**Concurrency.** Shipment mutations are optimistically versioned: the request',
  'carries the observed `version` and a stale value returns 409',
  '`VERSION_CONFLICT`.',
  '',
  '**Lifecycle.** Status transitions follow a fixed matrix. `CREATED` may move to',
  '`CONFIRMED` or `CANCELLED`; `CONFIRMED` to `ASSIGNED` (through assignment) or',
  '`CANCELLED`; `ASSIGNED` to `PICKED_UP` or `CANCELLED`; `PICKED_UP` to',
  '`IN_TRANSIT`; `IN_TRANSIT` to `OUT_FOR_DELIVERY`; `OUT_FOR_DELIVERY` to',
  '`DELIVERED`, `DELIVERY_FAILED`, or `RETURNED`; and `DELIVERY_FAILED` to',
  '`OUT_FOR_DELIVERY` or `RETURNED`. `DELIVERED`, `CANCELLED`, and `RETURNED` are',
  'terminal. A transition outside the matrix returns 422 `INVALID_TRANSITION`.',
  'Conditional fields are validated before the matrix: a cancellation requires a',
  'reason and a failed delivery requires a reason code.',
  '',
  '**Collections.** Every collection accepts `page` and `limit` plus an',
  'allowlisted `sortBy` and `sortOrder`. Filters are intersected. An unknown',
  'query property, sort field, or filter value returns 400 `VALIDATION_ERROR`.',
  '',
  '**Rate limits.** Rolling windows apply per authenticated user (300 per 300 s)',
  'or per source IP (100 per 300 s) and are tightened on specific operations:',
  'login (5 failures per 300 s), public tracking (60 per 300 s per IP), AI',
  'summary (10 per 300 s per user), and courier location (1 per second). A',
  'rejection returns 429 `RATE_LIMITED` with `Retry-After`.',
  '',
  '**QR.** `GET /shipments/{shipmentId}/qr` returns a locally generated',
  '`image/png` with `Cache-Control: private, no-store`. `POST /qr/resolve`',
  'accepts only the byte-for-byte canonical payload, performs no outbound call,',
  'and never returns a redirect.',
  '',
  '**Public tracking.** The public projection is redacted to locality level and',
  'public events only. A malformed and an unknown tracking number return the',
  'identical no-store 404. Successful responses carry a strong `ETag` and',
  '`Cache-Control: public, max-age=30`, and a matching `If-None-Match` returns',
  '304 with no body. Any approximate courier location is both delayed and',
  'rounded, and is omitted whenever it is not eligible.',
  '',
  '**Optional AI.** `POST /ai/shipments/{shipmentId}/summary` is available only',
  'while `OLLAMA_ENABLED` is true; otherwise it returns 404 `FEATURE_DISABLED`.',
  'The answer is advisory plain text, is never persisted, and never affects',
  'lifecycle truth, events, notifications, analytics, or the public view.',
].join('\n');

/**
 * Operations that require no Access_Token (Requirement 13.1.12). Every other
 * documented operation carries the bearer security requirement. The set is
 * cross-checked against the actual `@PublicRoute()` metadata by the contract
 * test, so it cannot drift from the runtime behaviour.
 */
export const PUBLIC_OPERATIONS: readonly string[] = [
  'POST /api/v1/auth/register',
  'POST /api/v1/auth/login',
  'POST /api/v1/auth/refresh',
  'GET /api/v1/health',
  'GET /api/v1/health/ready',
  'GET /api/v1/public/tracking/{trackingNumber}',
];

const HTTP_METHODS = ['get', 'post', 'put', 'patch', 'delete', 'head', 'options'] as const;

/** Build the OpenAPI document for the running application. */
export function buildOpenApiDocument(app: INestApplication): OpenAPIObject {
  const builder = new DocumentBuilder()
    .setTitle('ORBIT Backend API')
    .setDescription(DESCRIPTION)
    .setVersion('1.0.0')
    .addServer('https://api.orbit.example', 'Reserved example host')
    .addBearerAuth(
      {
        type: 'http',
        scheme: 'bearer',
        bearerFormat: 'JWT',
        description:
          'Access_Token issued by registration, login, or refresh. Send it as ' +
          '`Authorization: Bearer <access token>`.',
      },
      BEARER_SCHEME,
    );

  const document = SwaggerModule.createDocument(app, builder.build(), {
    operationIdFactory: (controllerKey: string, methodKey: string) =>
      `${controllerKey.replace(/Controller$/, '')}_${methodKey}`,
  });

  applyOperationDocumentation(document);
  applySecurityRequirements(document);
  applyResponseDocumentation(document);
  closeSchemas(document);

  // The realtime contract travels as a vendor extension (Requirement 13.1.15).
  return { ...document, 'x-socket-io': SOCKET_IO_SECTION } as OpenAPIObject;
}

/**
 * Apply the single bearer requirement to every protected operation and leave
 * the no-token operations without one (Requirements 13.1.11, 13.1.12).
 */
function applySecurityRequirements(document: OpenAPIObject): void {
  for (const [path, item] of Object.entries(document.paths ?? {})) {
    for (const method of HTTP_METHODS) {
      const operation = (item as Record<string, { security?: unknown[] } | undefined>)[method];
      if (!operation) {
        continue;
      }
      const key = `${method.toUpperCase()} ${path}`;
      if (PUBLIC_OPERATIONS.includes(key)) {
        delete operation.security;
      } else {
        operation.security = [{ [BEARER_SCHEME]: [] }];
      }
    }
  }
}

/**
 * Reject unknown properties in every object schema (Requirement 13.1.8). A
 * schema that already declares `additionalProperties` keeps its declaration.
 */
function closeSchemas(document: OpenAPIObject): void {
  const visit = (node: unknown): void => {
    if (Array.isArray(node)) {
      node.forEach(visit);
      return;
    }
    if (typeof node !== 'object' || node === null) {
      return;
    }
    const schema = node as Record<string, unknown>;
    if (schema.type === 'object' || schema.properties !== undefined) {
      if (schema.additionalProperties === undefined) {
        schema.additionalProperties = false;
      }
    }
    Object.values(schema).forEach(visit);
  };
  visit(document.components?.schemas ?? {});
  visit(document.paths ?? {});
}
