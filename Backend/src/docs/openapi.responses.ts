import type { OpenAPIObject } from '@nestjs/swagger';
import { DEFAULT_STATUS_FOR_CODE } from '../common/errors/application-error';

/** Reusable envelope and metadata schemas (Requirement 13.1.9). */
export const ENVELOPE_SCHEMAS: Record<string, unknown> = {
  ResponseMeta: {
    type: 'object',
    additionalProperties: false,
    required: ['requestId', 'timestamp'],
    properties: {
      requestId: {
        type: 'string',
        format: 'uuid',
        description: 'Correlation identifier echoed from or generated for the request.',
      },
      timestamp: {
        type: 'string',
        format: 'date-time',
        description: 'Server UTC instant at which the response was produced.',
      },
      pagination: { $ref: '#/components/schemas/PaginationMeta' },
    },
  },
  PaginationMeta: {
    type: 'object',
    additionalProperties: false,
    required: ['page', 'limit', 'total', 'totalPages'],
    properties: {
      page: { type: 'integer', minimum: 1, description: 'One-based page index.' },
      limit: {
        type: 'integer',
        minimum: 1,
        maximum: 100,
        description: 'Maximum number of items per page.',
      },
      total: { type: 'integer', minimum: 0, description: 'Total matching items.' },
      totalPages: { type: 'integer', minimum: 0, description: 'Total number of pages.' },
    },
  },
  SuccessEnvelope: {
    type: 'object',
    additionalProperties: false,
    required: ['success', 'data', 'meta'],
    description:
      'Every JSON success response. `data` carries the operation-specific payload ' +
      'and `meta.pagination` is present only for collection responses.',
    properties: {
      success: { type: 'boolean', enum: [true] },
      data: { description: 'Operation-specific payload.', nullable: true },
      meta: { $ref: '#/components/schemas/ResponseMeta' },
    },
  },
  ErrorEnvelope: {
    type: 'object',
    additionalProperties: false,
    required: ['success', 'error', 'meta'],
    description: 'Every JSON failure response.',
    properties: {
      success: { type: 'boolean', enum: [false] },
      error: { $ref: '#/components/schemas/ErrorBody' },
      meta: { $ref: '#/components/schemas/ErrorMeta' },
    },
  },
  ErrorBody: {
    type: 'object',
    additionalProperties: false,
    required: ['code', 'message'],
    properties: {
      code: {
        type: 'string',
        enum: Object.keys(DEFAULT_STATUS_FOR_CODE).sort(),
        description: 'Stable machine-readable error code.',
      },
      message: { type: 'string', description: 'Human-readable, non-disclosing summary.' },
      details: {
        type: 'object',
        additionalProperties: true,
        nullable: true,
        description: 'Optional field-level validation details. Never carries secrets.',
      },
    },
  },
  ErrorMeta: {
    type: 'object',
    additionalProperties: false,
    required: ['requestId', 'timestamp', 'path', 'method'],
    properties: {
      requestId: { type: 'string', format: 'uuid' },
      timestamp: { type: 'string', format: 'date-time' },
      path: { type: 'string', description: 'Request target, echoed verbatim.' },
      method: { type: 'string', description: 'Request method.' },
    },
  },
};

/** Human-readable descriptions for each documented failure status. */
const STATUS_DESCRIPTION: Record<string, string> = {
  '400':
    'Validation failed: `VALIDATION_ERROR`. An unknown property, a value outside the declared allowlist, pattern, length, or numeric boundary, or a malformed JSON body produces this outcome and performs no write.',
  '401':
    'Authentication failed: `UNAUTHENTICATED`, `INVALID_TOKEN`, or `TOKEN_EXPIRED`. The Access_Token is absent, malformed, expired, or revoked.',
  '403':
    'Role denied: `FORBIDDEN`. The authenticated role is not permitted to call this operation. Role denial is evaluated before any resource lookup.',
  '404':
    'Not found: `RESOURCE_NOT_FOUND`. A resource outside the caller Resource_Scope returns the same non-disclosing 404 as an absent resource, so existence is never revealed.',
  '409':
    'Conflict: `VERSION_CONFLICT` for a stale Optimistic_Version, `ASSIGNMENT_CONFLICT` for a competing assignment or a protected invariant, `EMAIL_ALREADY_EXISTS` for a duplicate identity, or `STALE_LOCATION` for an out-of-order coordinate.',
  '413': 'Payload too large: `PAYLOAD_TOO_LARGE`. The JSON body exceeds 1 MiB.',
  '415':
    'Unsupported media type: `UNSUPPORTED_MEDIA_TYPE`. The request must use `application/json` with UTF-8.',
  '422':
    'Domain rule rejected: `INVALID_TRANSITION`. The requested lifecycle transition is outside the Lifecycle_Transition_Matrix, or a required conditional field is absent.',
  '429':
    'Rate limited: `RATE_LIMITED`. A rolling admission window is exhausted. The response carries `Retry-After` in whole seconds.',
  '500': 'Internal error: `INTERNAL_ERROR`. No partial domain change is retained.',
  '503':
    'Dependency unavailable: `AI_UNAVAILABLE` when the model cannot produce a valid answer, or `DEPENDENCY_UNAVAILABLE` when a required dependency is not ready.',
};

/** Statuses documented on every JSON operation. */
const BASELINE_STATUSES = ['429', '500'] as const;

/**
 * Failure statuses declared per operation, keyed by `METHOD path`. The contract
 * test asserts this table covers every documented operation exactly, so it can
 * neither fall behind a new route nor retain a stale entry.
 */
export const OPERATION_FAILURES: Record<string, readonly string[]> = {
  // Authentication
  'POST /api/v1/auth/register': ['400', '409', '413', '415'],
  'POST /api/v1/auth/login': ['400', '401', '413', '415'],
  'POST /api/v1/auth/refresh': ['400', '401', '413', '415'],
  'POST /api/v1/auth/logout': ['400', '401', '413', '415'],
  'POST /api/v1/auth/logout-all': ['401'],
  'GET /api/v1/auth/me': ['401'],

  // Health
  'GET /api/v1/health': [],
  'GET /api/v1/health/ready': ['503'],

  // Users
  'GET /api/v1/users/me': ['401', '404'],
  'PATCH /api/v1/users/me': ['400', '401', '404', '413', '415'],
  'PATCH /api/v1/users/me/password': ['400', '401', '404', '409', '413', '415'],

  // Customers
  'GET /api/v1/customers/me': ['401', '403', '404'],
  'PATCH /api/v1/customers/me': ['400', '401', '403', '404', '413', '415'],
  'POST /api/v1/customers': ['400', '401', '403', '409', '413', '415'],
  'GET /api/v1/customers': ['400', '401', '403'],
  'GET /api/v1/customers/{customerId}': ['400', '401', '403', '404'],
  'PATCH /api/v1/customers/{customerId}': ['400', '401', '403', '404', '413', '415'],

  // Couriers
  'GET /api/v1/couriers/me': ['401', '403', '404'],
  'PATCH /api/v1/couriers/me/availability': ['400', '401', '403', '404', '413', '415'],
  'POST /api/v1/couriers': ['400', '401', '403', '409', '413', '415'],
  'GET /api/v1/couriers': ['400', '401', '403'],
  'GET /api/v1/couriers/{courierId}': ['400', '401', '403', '404'],
  'PATCH /api/v1/couriers/{courierId}': ['400', '401', '403', '404', '409', '413', '415'],
  'GET /api/v1/couriers/me/assignments': ['400', '401', '403'],

  // Shipments
  'POST /api/v1/shipments': ['400', '401', '403', '413', '415'],
  'GET /api/v1/shipments': ['400', '401'],
  'GET /api/v1/shipments/{shipmentId}': ['400', '401', '404'],
  'PATCH /api/v1/shipments/{shipmentId}': ['400', '401', '404', '409', '413', '415', '422'],
  'PATCH /api/v1/shipments/{shipmentId}/status': ['400', '401', '404', '409', '413', '415', '422'],
  'GET /api/v1/shipments/{shipmentId}/tracking': ['400', '401', '404'],

  // Events
  'POST /api/v1/shipments/{shipmentId}/events': ['400', '401', '403', '404', '413', '415', '422'],
  'GET /api/v1/shipments/{shipmentId}/events': ['400', '401', '404'],

  // Notifications
  'GET /api/v1/notifications': ['400', '401'],
  'GET /api/v1/notifications/unread-count': ['401'],
  'PATCH /api/v1/notifications/read-all': ['401'],
  'PATCH /api/v1/notifications/{notificationId}/read': ['400', '401', '404'],

  // Assignments
  'POST /api/v1/shipments/{shipmentId}/assign': [
    '400',
    '401',
    '403',
    '404',
    '409',
    '413',
    '415',
    '422',
  ],
  'POST /api/v1/shipments/{shipmentId}/reassign': [
    '400',
    '401',
    '403',
    '404',
    '409',
    '413',
    '415',
    '422',
  ],
  'GET /api/v1/shipments/{shipmentId}/assignments': ['400', '401', '403', '404'],

  // Locations
  'POST /api/v1/shipments/{shipmentId}/location': [
    '400',
    '401',
    '403',
    '404',
    '409',
    '413',
    '415',
    '422',
  ],
  'GET /api/v1/shipments/{shipmentId}/location': ['400', '401', '404'],

  // Administration and analytics
  'GET /api/v1/admin/users': ['400', '401', '403'],
  'GET /api/v1/admin/users/{userId}': ['400', '401', '403', '404'],
  'PATCH /api/v1/admin/users/{userId}/status': ['400', '401', '403', '404', '409', '413', '415'],
  'GET /api/v1/admin/audit-logs': ['400', '401', '403'],
  'GET /api/v1/admin/analytics/overview': ['400', '401', '403'],
  'GET /api/v1/admin/analytics/shipments': ['400', '401', '403'],
  'GET /api/v1/admin/analytics/couriers': ['400', '401', '403'],

  // QR
  'GET /api/v1/shipments/{shipmentId}/qr': ['400', '401', '404'],
  'POST /api/v1/qr/resolve': ['400', '401', '403', '404', '413', '415'],

  // Public tracking
  'GET /api/v1/public/tracking/{trackingNumber}': ['404'],

  // Optional AI
  'POST /api/v1/ai/shipments/{shipmentId}/summary': ['400', '401', '404', '413', '415', '503'],
};

/**
 * Attach the Success_Envelope and Error_Envelope response documentation to
 * every operation (Requirements 13.1.9, 13.1.10).
 */
export function applyResponseDocumentation(document: OpenAPIObject): void {
  const schemas = (document.components ??= {}).schemas ?? {};
  document.components.schemas = { ...schemas, ...ENVELOPE_SCHEMAS } as typeof schemas;

  for (const [path, item] of Object.entries(document.paths ?? {})) {
    for (const method of ['get', 'post', 'put', 'patch', 'delete'] as const) {
      const operation = (
        item as Record<string, { responses?: Record<string, unknown> } | undefined>
      )[method];
      if (!operation) {
        continue;
      }
      const key = `${method.toUpperCase()} ${path}`;
      const responses = (operation.responses ??= {});

      // Document the success shape. The QR image and the conditional public
      // response are not JSON envelopes (Requirement 13.1.10).
      if (key === 'GET /api/v1/shipments/{shipmentId}/qr') {
        responses['200'] = {
          description:
            'A locally generated PNG encoding the canonical public tracking URL. ' +
            'The response is private and must not be stored.',
          headers: {
            'Cache-Control': {
              description: 'Always `private, no-store`.',
              schema: { type: 'string', enum: ['private, no-store'] },
            },
            'Content-Length': {
              description: 'Byte length of the PNG body.',
              schema: { type: 'integer', minimum: 1 },
            },
          },
          content: { 'image/png': { schema: { type: 'string', format: 'binary' } } },
        };
      } else if (key === 'GET /api/v1/public/tracking/{trackingNumber}') {
        responses['200'] = {
          description: 'The redacted public tracking projection.',
          headers: publicSuccessHeaders(),
          content: { 'application/json': { schema: successEnvelopeRef(responses['200']) } },
        };
        responses['304'] = {
          description:
            'The supplied `If-None-Match` matches the current validator. The ' +
            'response carries zero body bytes.',
          headers: publicSuccessHeaders(),
        };
      } else {
        for (const status of Object.keys(responses)) {
          if (!status.startsWith('2')) {
            continue;
          }
          const existing = responses[status] as { description?: string } | undefined;
          responses[status] = {
            description: existing?.description || 'Success.',
            content: { 'application/json': { schema: successEnvelopeRef(existing) } },
          };
        }
      }

      // Document the declared failures plus the universal baseline.
      const declared = OPERATION_FAILURES[key] ?? [];
      for (const status of [...declared, ...BASELINE_STATUSES]) {
        if (responses[status] !== undefined && status in responses && !status.startsWith('2')) {
          continue;
        }
        responses[status] = {
          description: STATUS_DESCRIPTION[status] ?? 'Request failed.',
          ...(status === '429'
            ? {
                headers: {
                  'Retry-After': {
                    description: 'Whole seconds until the window admits another request.',
                    schema: { type: 'integer', minimum: 1 },
                  },
                },
              }
            : {}),
          content: {
            'application/json': { schema: { $ref: '#/components/schemas/ErrorEnvelope' } },
          },
        };
      }
    }
  }
}

function publicSuccessHeaders(): Record<string, unknown> {
  return {
    ETag: {
      description: 'Quoted strong validator derived only from the public projection.',
      schema: { type: 'string' },
    },
    'Cache-Control': {
      description: 'Always `public, max-age=30` on 200 and 304.',
      schema: { type: 'string', enum: ['public, max-age=30'] },
    },
  };
}

/**
 * Wrap the generated data schema in the Success_Envelope while preserving the
 * operation-specific `data` schema produced by the decorators.
 */
function successEnvelopeRef(existing: unknown): Record<string, unknown> {
  const dataSchema = extractDataSchema(existing);
  return {
    allOf: [
      { $ref: '#/components/schemas/SuccessEnvelope' },
      {
        type: 'object',
        additionalProperties: false,
        properties: { data: dataSchema ?? { nullable: true } },
      },
    ],
  };
}

function extractDataSchema(existing: unknown): unknown {
  if (typeof existing !== 'object' || existing === null) {
    return undefined;
  }
  const content = (existing as { content?: Record<string, { schema?: unknown }> }).content;
  const json = content?.['application/json'];
  return json?.schema;
}
