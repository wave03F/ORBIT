import type { OpenAPIObject } from '@nestjs/swagger';
import type { INestApplication } from '@nestjs/common';
import {
  applyResponseDocumentation,
  ENVELOPE_SCHEMAS,
  OPERATION_FAILURES,
} from './openapi.responses';
import { applyOperationDocumentation, OPERATION_DOCS } from './openapi.operations';
import {
  BEARER_SCHEME,
  DOCUMENTATION_PATHS,
  PUBLIC_OPERATIONS,
  SOCKET_IO_SECTION,
} from './openapi.document';
import { OPENAPI_JSON_PATH, setupDocumentation, SWAGGER_UI_PATH } from './openapi.setup';
import type { AppConfig } from '../config/app-config';

function minimalDocument(): OpenAPIObject {
  return {
    openapi: '3.0.0',
    info: { title: 'test', version: '1' },
    paths: {
      '/api/v1/shipments': {
        get: { responses: { '200': { description: 'ok' } } },
        post: {
          requestBody: { content: { 'application/json': { schema: { type: 'object' } } } },
          responses: { '201': { description: 'created' } },
        },
      },
      '/api/v1/shipments/{shipmentId}/qr': {
        get: { responses: { '200': { description: 'ok' } } },
      },
      '/api/v1/public/tracking/{trackingNumber}': {
        get: { responses: { '200': { description: 'ok' } } },
      },
    },
    components: { schemas: {} },
  } as unknown as OpenAPIObject;
}

describe('applyResponseDocumentation', () => {
  it('registers every envelope schema', () => {
    const document = minimalDocument();
    applyResponseDocumentation(document);
    for (const name of Object.keys(ENVELOPE_SCHEMAS)) {
      expect(document.components?.schemas?.[name]).toBeDefined();
    }
  });

  it('wraps a JSON success response in the Success_Envelope', () => {
    const document = minimalDocument();
    applyResponseDocumentation(document);
    const operation = (document.paths?.['/api/v1/shipments'] as Record<string, unknown>).get as {
      responses: Record<string, { content: Record<string, { schema: unknown }> }>;
    };
    expect(operation.responses['200']?.content['application/json']?.schema).toMatchObject({
      allOf: [{ $ref: '#/components/schemas/SuccessEnvelope' }, expect.anything()],
    });
  });

  it('preserves the operation-specific data schema inside the envelope', () => {
    const document = minimalDocument();
    const target = (document.paths?.['/api/v1/shipments'] as Record<string, unknown>).get as {
      responses: Record<string, unknown>;
    };
    target.responses['200'] = {
      description: 'ok',
      content: { 'application/json': { schema: { $ref: '#/components/schemas/Thing' } } },
    };
    applyResponseDocumentation(document);
    const response = target.responses['200'] as {
      content: Record<string, { schema: { allOf: Array<Record<string, unknown>> } }>;
    };
    const schema = response.content['application/json']?.schema;
    expect(schema?.allOf[1]).toMatchObject({
      properties: { data: { $ref: '#/components/schemas/Thing' } },
    });
  });

  it('documents the QR response as image/png with cache headers', () => {
    const document = minimalDocument();
    applyResponseDocumentation(document);
    const operation = (
      document.paths?.['/api/v1/shipments/{shipmentId}/qr'] as Record<string, unknown>
    ).get as {
      responses: Record<string, { content?: Record<string, unknown>; headers?: object }>;
    };
    expect(Object.keys(operation.responses['200']?.content ?? {})).toEqual(['image/png']);
    expect(Object.keys(operation.responses['200']?.headers ?? {})).toContain('Cache-Control');
  });

  it('documents the bodyless 304 for public tracking', () => {
    const document = minimalDocument();
    applyResponseDocumentation(document);
    const operation = (
      document.paths?.['/api/v1/public/tracking/{trackingNumber}'] as Record<string, unknown>
    ).get as { responses: Record<string, { content?: unknown; headers?: object }> };
    expect(operation.responses['304']).toBeDefined();
    expect(operation.responses['304']?.content).toBeUndefined();
    expect(Object.keys(operation.responses['304']?.headers ?? {}).sort()).toEqual([
      'Cache-Control',
      'ETag',
    ]);
  });

  it('adds the universal baseline failures and a Retry-After header on 429', () => {
    const document = minimalDocument();
    applyResponseDocumentation(document);
    const operation = (document.paths?.['/api/v1/shipments'] as Record<string, unknown>).get as {
      responses: Record<string, { headers?: Record<string, unknown>; content?: unknown }>;
    };
    expect(operation.responses['429']).toBeDefined();
    expect(operation.responses['500']).toBeDefined();
    expect(Object.keys(operation.responses['429']?.headers ?? {})).toEqual(['Retry-After']);
  });

  it('adds every declared failure for a known operation', () => {
    const document = minimalDocument();
    applyResponseDocumentation(document);
    const operation = (document.paths?.['/api/v1/shipments'] as Record<string, unknown>).post as {
      responses: Record<string, unknown>;
    };
    for (const status of OPERATION_FAILURES['POST /api/v1/shipments'] ?? []) {
      expect(operation.responses[status]).toBeDefined();
    }
  });

  it('declares only non-2xx statuses in the failure table', () => {
    for (const statuses of Object.values(OPERATION_FAILURES)) {
      for (const status of statuses) {
        expect(Number(status)).toBeGreaterThanOrEqual(400);
      }
    }
  });

  it('declares a sorted unique status list for every operation', () => {
    for (const [key, statuses] of Object.entries(OPERATION_FAILURES)) {
      expect(new Set(statuses).size).toBe(statuses.length);
      expect([...statuses].sort()).toEqual([...statuses]);
      expect(key).toMatch(/^(GET|POST|PATCH|PUT|DELETE) \/api\//);
    }
  });
});

describe('applyOperationDocumentation', () => {
  it('sets the summary and description for a known operation', () => {
    const document = minimalDocument();
    applyOperationDocumentation(document);
    const operation = (document.paths?.['/api/v1/shipments'] as Record<string, unknown>).get as {
      summary?: string;
      description?: string;
    };
    expect(operation.summary).toBe(OPERATION_DOCS['GET /api/v1/shipments']?.summary);
    expect(operation.description).toBe(OPERATION_DOCS['GET /api/v1/shipments']?.description);
  });

  it('leaves an unknown operation untouched', () => {
    const document = minimalDocument();
    (document.paths as Record<string, unknown>)['/api/v1/unknown'] = {
      get: { responses: {} },
    };
    applyOperationDocumentation(document);
    const operation = (document.paths?.['/api/v1/unknown'] as Record<string, unknown>).get as {
      summary?: string;
    };
    expect(operation.summary).toBeUndefined();
  });

  it('declares a non-empty summary and a substantive description for every entry', () => {
    for (const [key, doc] of Object.entries(OPERATION_DOCS)) {
      expect(key).toMatch(/^(GET|POST|PATCH|PUT|DELETE) \/api\//);
      expect(doc.summary.length).toBeGreaterThan(5);
      expect(doc.description.length).toBeGreaterThan(40);
      // No secret or credential leaks into prose.
      expect(doc.description).not.toMatch(/postgresql:\/\/|JWT_ACCESS_SECRET|eyJ/);
    }
  });
});

describe('document constants', () => {
  it('names one bearer scheme and two documentation paths', () => {
    expect(BEARER_SCHEME).toBe('access-token');
    expect([...DOCUMENTATION_PATHS]).toEqual(['/api/docs', '/api/v1/openapi.json']);
  });

  it('lists the no-token operations required by the contract', () => {
    expect(PUBLIC_OPERATIONS).toEqual(
      expect.arrayContaining([
        'POST /api/v1/auth/register',
        'POST /api/v1/auth/login',
        'POST /api/v1/auth/refresh',
        'GET /api/v1/health',
        'GET /api/v1/health/ready',
        'GET /api/v1/public/tracking/{trackingNumber}',
      ]),
    );
    expect(new Set(PUBLIC_OPERATIONS).size).toBe(PUBLIC_OPERATIONS.length);
  });

  it('describes the realtime contract completely', () => {
    expect(SOCKET_IO_SECTION.namespace).toBe('/tracking');
    expect(SOCKET_IO_SECTION.serverEvents).toHaveLength(4);
    expect(SOCKET_IO_SECTION.clientEvents).toHaveLength(2);
    expect(SOCKET_IO_SECTION.connectionAuthentication.rejectionCodes.length).toBe(5);
    expect(SOCKET_IO_SECTION.limits.shipmentRoomsPerSocket).toBe(50);
    expect(SOCKET_IO_SECTION.limits.subscriptionOperations).toContain('20');
    for (const event of SOCKET_IO_SECTION.clientEvents) {
      expect(event.payloadAllowlist).toEqual(['shipmentId']);
      expect(event.acknowledgement.success.ok).toBe(true);
      expect(event.acknowledgement.failure.ok).toBe(false);
    }
  });
});

describe('setupDocumentation', () => {
  function stubApp() {
    const routes: string[] = [];
    const app = {
      getHttpAdapter: () => ({
        get: (path: string) => {
          routes.push(path);
        },
      }),
    } as unknown as INestApplication;
    return { app, routes };
  }

  it('registers nothing when Swagger is disabled', () => {
    const { app, routes } = stubApp();
    setupDocumentation(app, { swaggerEnabled: false } as AppConfig);
    expect(routes).toEqual([]);
  });

  it('exposes the exact documentation paths', () => {
    expect(OPENAPI_JSON_PATH).toBe('/api/v1/openapi.json');
    expect(SWAGGER_UI_PATH).toBe('api/docs');
  });
});
