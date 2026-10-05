import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import type { OpenAPIObject } from '@nestjs/swagger';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from '../../src/app.module';
import { APP_CONFIG } from '../../src/config/app-config';
import { loadAppConfig } from '../../src/config/config.loader';
import {
  buildOpenApiDocument,
  BEARER_SCHEME,
  DOCUMENTATION_PATHS,
  PUBLIC_OPERATIONS,
} from '../../src/docs/openapi.document';
import { OPERATION_FAILURES } from '../../src/docs/openapi.responses';
import { OPERATION_DOCS } from '../../src/docs/openapi.operations';

interface RouteLayer {
  route?: { path: string; methods: Record<string, boolean> };
  handle?: { stack?: RouteLayer[] };
}

/** Collect `METHOD path` pairs from the running Express router. */
function runtimeOperations(app: NestExpressApplication): Set<string> {
  const instance = app.getHttpAdapter().getInstance() as unknown as {
    _router?: { stack: RouteLayer[] };
    router?: { stack: RouteLayer[] };
  };
  const stack = instance._router?.stack ?? instance.router?.stack ?? [];
  const found = new Set<string>();

  const walk = (layers: RouteLayer[]): void => {
    for (const layer of layers) {
      if (layer.route) {
        const path = layer.route.path;
        // Middleware mounted on a prefix appears as a pseudo-route carrying
        // every HTTP method; only real declared routes are compared.
        const isPseudoRoute = path.includes('$') || path.includes('*');
        if (!isPseudoRoute) {
          for (const [method, enabled] of Object.entries(layer.route.methods)) {
            if (enabled && method !== '_all') {
              found.add(`${method.toUpperCase()} ${toTemplatePath(path)}`);
            }
          }
        }
      }
      if (layer.handle?.stack) {
        walk(layer.handle.stack);
      }
    }
  };
  walk(stack);
  return found;
}

/** Convert an Express `:param` path to the OpenAPI `{param}` template form. */
function toTemplatePath(path: string): string {
  return path.replace(/:([A-Za-z0-9_]+)/g, '{$1}');
}

/** Collect `METHOD path` pairs from the OpenAPI document. */
function documentOperations(document: OpenAPIObject): Set<string> {
  const found = new Set<string>();
  for (const [path, item] of Object.entries(document.paths ?? {})) {
    for (const method of ['get', 'post', 'put', 'patch', 'delete', 'head', 'options']) {
      if ((item as Record<string, unknown>)[method]) {
        found.add(`${method.toUpperCase()} ${path}`);
      }
    }
  }
  return found;
}

describe('Phase 13 OpenAPI document', () => {
  let app: NestExpressApplication;
  let document: OpenAPIObject;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(APP_CONFIG)
      .useValue(loadAppConfig())
      .compile();
    app = moduleRef.createNestApplication<NestExpressApplication>();
    app.setGlobalPrefix('api/v1', { exclude: ['api/docs'] });
    await app.init();
    document = buildOpenApiDocument(app as unknown as INestApplication);
  }, 60000);

  afterAll(async () => {
    await app.close();
  });

  it('declares the document metadata and a reserved example server', () => {
    expect(document.openapi).toMatch(/^3\./);
    expect(document.info.title).toBe('ORBIT Backend API');
    expect(document.info.version).toBe('1.0.0');
    expect(document.servers?.[0]?.url).toBe('https://api.orbit.example');
  });

  it('defines exactly one bearer security scheme', () => {
    const schemes = document.components?.securitySchemes ?? {};
    expect(Object.keys(schemes)).toEqual([BEARER_SCHEME]);
    expect(schemes[BEARER_SCHEME]).toMatchObject({
      type: 'http',
      scheme: 'bearer',
      bearerFormat: 'JWT',
    });
  });

  it('assigns a unique non-empty operation id to every operation', () => {
    const ids: string[] = [];
    for (const item of Object.values(document.paths ?? {})) {
      for (const method of ['get', 'post', 'put', 'patch', 'delete']) {
        const operation = (item as Record<string, { operationId?: string } | undefined>)[method];
        if (operation) {
          expect(typeof operation.operationId).toBe('string');
          expect(operation.operationId).not.toBe('');
          ids.push(operation.operationId as string);
        }
      }
    }
    expect(ids.length).toBeGreaterThan(30);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('matches the runtime router path-and-method set', () => {
    // The two documentation-serving routes are excluded by Requirement
    // 13.1.19; they are infrastructure, not part of the REST contract.
    const isDocumentationRoute = (entry: string): boolean =>
      DOCUMENTATION_PATHS.some((path) => entry.endsWith(` ${path}`));

    const runtime = [...runtimeOperations(app)].filter((entry) => !isDocumentationRoute(entry));
    const documented = [...documentOperations(document)].filter(
      (entry) => !isDocumentationRoute(entry),
    );

    const missing = runtime.filter((entry) => !documented.includes(entry));
    const extra = documented.filter((entry) => !runtime.includes(entry));
    expect({ missing, extra }).toEqual({ missing: [], extra: [] });
    expect(documented.length).toBeGreaterThan(30);
  });

  it('contains no unresolved schema reference', () => {
    const serialized = JSON.stringify(document);
    const refs = [...serialized.matchAll(/"\$ref":"#\/components\/schemas\/([^"]+)"/g)].map(
      (match) => match[1] as string,
    );
    const defined = new Set(Object.keys(document.components?.schemas ?? {}));
    const unresolved = [...new Set(refs)].filter((name) => !defined.has(name));
    expect(unresolved).toEqual([]);
  });

  it('publishes the Socket.IO section with all four server events', () => {
    const section = (document as unknown as Record<string, unknown>)['x-socket-io'] as {
      namespace: string;
      clientEvents: Array<{ name: string }>;
      serverEvents: Array<{ name: string }>;
      limits: Record<string, unknown>;
      disconnectionConditions: string[];
      restRecovery: string;
      roomAuthorization: Record<string, unknown>;
      connectionAuthentication: Record<string, unknown>;
      commitOrdering: string;
    };
    expect(section.namespace).toBe('/tracking');
    expect(section.clientEvents.map((event) => event.name)).toEqual([
      'tracking:subscribe',
      'tracking:unsubscribe',
    ]);
    expect(section.serverEvents.map((event) => event.name).sort()).toEqual([
      'notification:created',
      'shipment:assignment-updated',
      'shipment:location-updated',
      'shipment:status-updated',
    ]);
    expect(section.connectionAuthentication.field).toBe('accessToken');
    expect(section.limits.shipmentRoomsPerSocket).toBe(50);
    expect(section.disconnectionConditions.length).toBeGreaterThanOrEqual(4);
    expect(section.roomAuthorization).toHaveProperty('shipmentRoom');
    expect(section.commitOrdering).toContain('commit');
    expect(section.restRecovery).toContain('/api/v1/shipments/');
  });

  it('describes the cross-cutting contract rules in the document description', () => {
    const description = document.info.description ?? '';
    for (const topic of [
      'Success_Envelope',
      'Error_Envelope',
      'meta.pagination',
      'RESOURCE_NOT_FOUND',
      'FORBIDDEN',
      'VERSION_CONFLICT',
      'INVALID_TRANSITION',
      'RATE_LIMITED',
      'image/png',
      'If-None-Match',
      'FEATURE_DISABLED',
      'sortBy',
    ]) {
      expect(description).toContain(topic);
    }
  });

  it('exposes no secret, credential, or production host', () => {
    const serialized = JSON.stringify(document);
    for (const forbidden of [
      'DATABASE_URL',
      'postgresql://',
      'JWT_ACCESS_SECRET',
      'JWT_REFRESH_SECRET',
      'SEED_ADMIN_PASSWORD',
      'test-access-secret',
      'test-refresh-secret',
      'passwordHash',
      'password_hash',
      'tokenHash',
      'token_hash',
    ]) {
      expect(serialized).not.toContain(forbidden);
    }
    // No JWT-shaped literal appears anywhere in the document.
    expect(serialized).not.toMatch(/eyJ[A-Za-z0-9_-]{10,}\./);
  });

  it('applies the bearer requirement to every protected operation', () => {
    const withoutSecurity: string[] = [];
    for (const [path, item] of Object.entries(document.paths ?? {})) {
      for (const method of ['get', 'post', 'put', 'patch', 'delete']) {
        const operation = (item as Record<string, { security?: unknown[] } | undefined>)[method];
        if (!operation) {
          continue;
        }
        const key = `${method.toUpperCase()} ${path}`;
        if (operation.security === undefined) {
          withoutSecurity.push(key);
        } else {
          expect(operation.security).toEqual([{ [BEARER_SCHEME]: [] }]);
        }
      }
    }
    expect(withoutSecurity.sort()).toEqual([...PUBLIC_OPERATIONS].sort());
  });

  it('rejects unknown properties in every object schema', () => {
    const schemas = document.components?.schemas ?? {};
    expect(Object.keys(schemas).length).toBeGreaterThan(0);
    const open: string[] = [];
    for (const [name, schema] of Object.entries(schemas)) {
      const candidate = schema as Record<string, unknown>;
      if (candidate.type === 'object' || candidate.properties !== undefined) {
        if (candidate.additionalProperties !== false) {
          open.push(name);
        }
      }
    }
    expect(open).toEqual([]);
  });

  it('documents a JSON request body for every operation that accepts one', () => {
    let documented = 0;
    for (const item of Object.values(document.paths ?? {})) {
      for (const method of ['post', 'put', 'patch']) {
        const operation = (
          item as Record<string, { requestBody?: { content?: Record<string, unknown> } }>
        )[method];
        if (operation?.requestBody) {
          expect(Object.keys(operation.requestBody.content ?? {})).toContain('application/json');
          documented += 1;
        }
      }
    }
    expect(documented).toBeGreaterThan(10);
  });

  it('documents every path parameter declared in a path template', () => {
    for (const [path, item] of Object.entries(document.paths ?? {})) {
      const templated = [...path.matchAll(/\{([^}]+)\}/g)].map((match) => match[1] as string);
      if (templated.length === 0) {
        continue;
      }
      for (const method of ['get', 'post', 'put', 'patch', 'delete']) {
        const operation = (
          item as Record<
            string,
            { parameters?: Array<{ name: string; in: string; required?: boolean }> } | undefined
          >
        )[method];
        if (!operation) {
          continue;
        }
        const pathParams = (operation.parameters ?? []).filter(
          (parameter) => parameter.in === 'path',
        );
        for (const name of templated) {
          const parameter = pathParams.find((candidate) => candidate.name === name);
          expect(parameter).toBeDefined();
          expect(parameter?.required).toBe(true);
        }
      }
    }
  });

  it('declares failures for exactly the documented operations', () => {
    const operations = new Set<string>();
    for (const [path, item] of Object.entries(document.paths ?? {})) {
      for (const method of ['get', 'post', 'put', 'patch', 'delete']) {
        if ((item as Record<string, unknown>)[method]) {
          operations.add(`${method.toUpperCase()} ${path}`);
        }
      }
    }
    const declared = new Set(Object.keys(OPERATION_FAILURES));
    const missing = [...operations].filter((key) => !declared.has(key)).sort();
    const stale = [...declared].filter((key) => !operations.has(key)).sort();
    expect({ missing, stale }).toEqual({ missing: [], stale: [] });
  });

  it('documents an Error_Envelope for every failure status', () => {
    for (const [path, item] of Object.entries(document.paths ?? {})) {
      for (const method of ['get', 'post', 'put', 'patch', 'delete']) {
        const operation = (
          item as Record<string, { responses?: Record<string, unknown> } | undefined>
        )[method];
        if (!operation) {
          continue;
        }
        const key = `${method.toUpperCase()} ${path}`;
        const responses = operation.responses ?? {};
        // Every declared failure plus the universal baseline is present.
        for (const status of [...(OPERATION_FAILURES[key] ?? []), '429', '500']) {
          const response = responses[status] as
            | { description?: string; content?: Record<string, { schema?: unknown }> }
            | undefined;
          expect(response).toBeDefined();
          expect(response?.description).toBeTruthy();
          expect(response?.content?.['application/json']?.schema).toEqual({
            $ref: '#/components/schemas/ErrorEnvelope',
          });
        }
      }
    }
  });

  it('documents every JSON success response as a Success_Envelope', () => {
    const rawOperations = [
      'GET /api/v1/shipments/{shipmentId}/qr',
      'GET /api/v1/public/tracking/{trackingNumber}',
    ];
    for (const [path, item] of Object.entries(document.paths ?? {})) {
      for (const method of ['get', 'post', 'put', 'patch', 'delete']) {
        const operation = (
          item as Record<string, { responses?: Record<string, unknown> } | undefined>
        )[method];
        if (!operation) {
          continue;
        }
        const key = `${method.toUpperCase()} ${path}`;
        for (const [status, response] of Object.entries(operation.responses ?? {})) {
          if (!status.startsWith('2')) {
            continue;
          }
          const typed = response as {
            content?: Record<string, { schema?: { allOf?: unknown[] } }>;
          };
          if (key === rawOperations[0]) {
            expect(Object.keys(typed.content ?? {})).toEqual(['image/png']);
            continue;
          }
          const schema = typed.content?.['application/json']?.schema;
          expect(schema?.allOf?.[0]).toEqual({
            $ref: '#/components/schemas/SuccessEnvelope',
          });
        }
      }
    }
  });

  it('documents the QR image and the conditional public response', () => {
    const qr = (document.paths ?? {})['/api/v1/shipments/{shipmentId}/qr'] as {
      get: { responses: Record<string, { headers?: Record<string, unknown> }> };
    };
    expect(Object.keys(qr.get.responses['200']?.headers ?? {})).toContain('Cache-Control');

    const publicTracking = (document.paths ?? {})['/api/v1/public/tracking/{trackingNumber}'] as {
      get: {
        responses: Record<
          string,
          { headers?: Record<string, unknown>; content?: Record<string, unknown> }
        >;
      };
    };
    const notModified = publicTracking.get.responses['304'];
    expect(notModified).toBeDefined();
    // A 304 carries no body.
    expect(notModified?.content).toBeUndefined();
    expect(Object.keys(notModified?.headers ?? {}).sort()).toEqual(['Cache-Control', 'ETag']);
  });

  it('defines the envelope component schemas with closed objects', () => {
    const schemas = document.components?.schemas ?? {};
    for (const name of [
      'SuccessEnvelope',
      'ErrorEnvelope',
      'ErrorBody',
      'ErrorMeta',
      'ResponseMeta',
      'PaginationMeta',
    ]) {
      expect(schemas[name]).toBeDefined();
      expect((schemas[name] as { additionalProperties?: unknown }).additionalProperties).toBe(
        false,
      );
    }
    const codes = (schemas.ErrorBody as { properties: { code: { enum: string[] } } }).properties
      .code.enum;
    for (const expected of [
      'VALIDATION_ERROR',
      'RESOURCE_NOT_FOUND',
      'FORBIDDEN',
      'VERSION_CONFLICT',
      'INVALID_TRANSITION',
      'RATE_LIMITED',
      'FEATURE_DISABLED',
      'AI_UNAVAILABLE',
    ]) {
      expect(codes).toContain(expected);
    }
    const pagination = schemas.PaginationMeta as { required: string[] };
    expect(pagination.required.sort()).toEqual(['limit', 'page', 'total', 'totalPages']);
  });

  it('documents a summary, description, and tag on every operation', () => {
    const operations = new Set<string>();
    for (const [path, item] of Object.entries(document.paths ?? {})) {
      for (const method of ['get', 'post', 'put', 'patch', 'delete']) {
        const operation = (
          item as Record<
            string,
            { summary?: string; description?: string; tags?: string[] } | undefined
          >
        )[method];
        if (!operation) {
          continue;
        }
        const key = `${method.toUpperCase()} ${path}`;
        operations.add(key);
        expect(operation.summary ?? '').not.toBe('');
        expect((operation.description ?? '').length).toBeGreaterThan(40);
        expect(operation.tags?.length ?? 0).toBeGreaterThan(0);
      }
    }
    const declared = new Set(Object.keys(OPERATION_DOCS));
    const missing = [...operations].filter((key) => !declared.has(key)).sort();
    const stale = [...declared].filter((key) => !operations.has(key)).sort();
    expect({ missing, stale }).toEqual({ missing: [], stale: [] });
  });

  it('states the role, scope, and rule constraints on the applicable operations', () => {
    const descriptionFor = (key: string): string => {
      const [method, path] = key.split(' ') as [string, string];
      const item = (document.paths ?? {})[path] as Record<
        string,
        { description?: string } | undefined
      >;
      return item?.[method.toLowerCase()]?.description ?? '';
    };

    // Role restriction and non-disclosing 404.
    expect(descriptionFor('GET /api/v1/admin/users')).toContain('ADMIN only');
    expect(descriptionFor('GET /api/v1/shipments/{shipmentId}')).toContain('non-disclosing');
    // Lifecycle matrix and conditional fields.
    expect(descriptionFor('PATCH /api/v1/shipments/{shipmentId}/status')).toContain(
      'Lifecycle_Transition_Matrix',
    );
    expect(descriptionFor('PATCH /api/v1/shipments/{shipmentId}/status')).toContain('reason code');
    // Optimistic version conflicts.
    expect(descriptionFor('POST /api/v1/shipments/{shipmentId}/assign')).toContain(
      'VERSION_CONFLICT',
    );
    // Pagination, filter, and sort allowlists.
    expect(descriptionFor('GET /api/v1/shipments')).toContain('meta.pagination');
    expect(descriptionFor('GET /api/v1/shipments')).toContain('sortBy');
    // Rate limits.
    expect(descriptionFor('POST /api/v1/auth/login')).toContain('RATE_LIMITED');
    expect(descriptionFor('POST /api/v1/shipments/{shipmentId}/location')).toContain(
      'one update per second',
    );
    // QR behaviour.
    expect(descriptionFor('POST /api/v1/qr/resolve')).toContain('byte for byte');
    expect(descriptionFor('GET /api/v1/shipments/{shipmentId}/qr')).toContain('no-store');
    // Public redaction and conditional caching.
    expect(descriptionFor('GET /api/v1/public/tracking/{trackingNumber}')).toContain(
      'If-None-Match',
    );
    expect(descriptionFor('GET /api/v1/public/tracking/{trackingNumber}')).toContain(
      'locality-level',
    );
    // Optional Ollama behaviour.
    expect(descriptionFor('POST /api/v1/ai/shipments/{shipmentId}/summary')).toContain(
      'FEATURE_DISABLED',
    );
    expect(descriptionFor('POST /api/v1/ai/shipments/{shipmentId}/summary')).toContain(
      'untrusted data',
    );
  });

  it('uses only reserved domains and non-secret placeholders in examples', () => {
    const serialized = JSON.stringify(document);
    // Reserved example host only; no real production host.
    expect(document.servers?.[0]?.url).toContain('.example');
    for (const forbidden of ['orbit.com', 'orbit.io', 'amazonaws.com', 'localhost:5432']) {
      expect(serialized).not.toContain(forbidden);
    }
  });
});
