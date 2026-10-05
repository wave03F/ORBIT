import { ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { AppModule } from '../../src/app.module';
import { APP_CONFIG } from '../../src/config/app-config';
import type { AppConfig } from '../../src/config/app-config';
import { loadAppConfig } from '../../src/config/config.loader';
import { setupDocumentation } from '../../src/docs/openapi.setup';
import { PUBLIC_OPERATIONS } from '../../src/docs/openapi.document';
import { resetRateLimits } from './rate-limit.helper';

interface Envelope {
  success: boolean;
  error?: { code: string };
}

async function createApp(swaggerEnabled: boolean): Promise<NestExpressApplication> {
  const base = loadAppConfig();
  const config: AppConfig = { ...base, swaggerEnabled };
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(APP_CONFIG)
    .useValue(config)
    .compile();
  const app = moduleRef.createNestApplication<NestExpressApplication>();
  app.setGlobalPrefix('api/v1', { exclude: ['api/docs'] });
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
      transformOptions: { enableImplicitConversion: false },
      forbidUnknownValues: true,
    }),
  );
  setupDocumentation(app, config);
  await app.init();
  resetRateLimits(app);
  return app;
}

describe('Phase 13 documentation serving', () => {
  describe('with SWAGGER_ENABLED true', () => {
    let app: NestExpressApplication;

    beforeAll(async () => {
      app = await createApp(true);
    }, 60000);

    afterAll(async () => {
      await app.close();
    });

    it('serves the Swagger UI as HTML outside the API root', async () => {
      const res = await request(app.getHttpServer()).get('/api/docs').expect(200);
      expect(res.headers['content-type']).toContain('text/html');
      expect(res.text).toContain('swagger');
    });

    it('serves the OpenAPI document as JSON inside the API root', async () => {
      const res = await request(app.getHttpServer()).get('/api/v1/openapi.json').expect(200);
      expect(res.headers['content-type']).toContain('application/json');
      const body = res.body as Record<string, unknown>;
      expect(body.openapi).toMatch(/^3\./);
      expect(body.paths).toBeDefined();
      expect(body['x-socket-io']).toBeDefined();
    });

    it('serves documentation without a token and without any write', async () => {
      await request(app.getHttpServer()).get('/api/docs').expect(200);
      await request(app.getHttpServer()).get('/api/v1/openapi.json').expect(200);
    });

    it('leaks no secret through the served document', async () => {
      const res = await request(app.getHttpServer()).get('/api/v1/openapi.json').expect(200);
      const serialized = JSON.stringify(res.body);
      for (const forbidden of [
        'postgresql://',
        'test-access-secret',
        'test-refresh-secret',
        'SEED_ADMIN_PASSWORD',
        'JWT_ACCESS_SECRET',
      ]) {
        expect(serialized).not.toContain(forbidden);
      }
    });
  });

  describe('with SWAGGER_ENABLED false', () => {
    let app: NestExpressApplication;

    beforeAll(async () => {
      app = await createApp(false);
    }, 60000);

    afterAll(async () => {
      await app.close();
    });

    it('404s both documentation paths with an Error_Envelope', async () => {
      for (const path of ['/api/docs', '/api/v1/openapi.json']) {
        const res = await request(app.getHttpServer()).get(path).expect(404);
        const body = res.body as Envelope;
        expect(body.success).toBe(false);
        expect(body.error?.code).toBeDefined();
        // No documentation content is exposed. The echoed `meta.path` is the
        // request target, not document content.
        const payload = res.body as Record<string, unknown>;
        expect(payload.openapi).toBeUndefined();
        expect(payload.paths).toBeUndefined();
        expect(payload.components).toBeUndefined();
        expect(payload['x-socket-io']).toBeUndefined();
        expect(res.text).not.toContain('swagger-ui');
        expect(res.text).not.toContain('ORBIT Backend API');
      }
    });
  });

  describe('no-token operations behave as documented', () => {
    let app: NestExpressApplication;

    beforeAll(async () => {
      app = await createApp(true);
    }, 60000);

    afterAll(async () => {
      await app.close();
    });

    beforeEach(() => {
      resetRateLimits(app);
    });

    it('never answers 401 for a documented no-token operation', async () => {
      // A real behavioural cross-check of the documented security set: each
      // no-token operation must be reachable without an Authorization header.
      const probes: Array<[string, string, object | undefined]> = [
        ['post', '/api/v1/auth/register', {}],
        ['post', '/api/v1/auth/login', {}],
        ['post', '/api/v1/auth/refresh', {}],
        ['get', '/api/v1/health', undefined],
        ['get', '/api/v1/health/ready', undefined],
        ['get', '/api/v1/public/tracking/ORB-ZZZZZZZZZZZZ', undefined],
      ];
      expect(probes).toHaveLength(PUBLIC_OPERATIONS.length);

      for (const [method, path, body] of probes) {
        const agent = request(app.getHttpServer());
        const res =
          method === 'post' ? await agent.post(path).send(body ?? {}) : await agent.get(path);
        expect(res.status).not.toBe(401);
      }
    }, 60000);

    it('answers 401 for a protected operation without a token', async () => {
      for (const path of [
        '/api/v1/users/me',
        '/api/v1/notifications',
        '/api/v1/admin/users',
        '/api/v1/shipments',
      ]) {
        const res = await request(app.getHttpServer()).get(path).expect(401);
        expect((res.body as Envelope).error?.code).toBeDefined();
      }
    });
  });
});
