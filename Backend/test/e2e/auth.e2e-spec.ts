import { Controller, Get, INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { AppModule } from '../../src/app.module';
import { APP_CONFIG } from '../../src/config/app-config';
import { loadAppConfig } from '../../src/config/config.loader';
import { Roles } from '../../src/common/decorators/auth.decorators';
import { PrismaService } from '../../src/persistence/prisma.service';
import { createTestPrisma, resetDatabase } from '../integration/prisma-test.helper';
import { resetRateLimits } from './rate-limit.helper';

@Controller('test-role')
class RoleProbeController {
  @Get()
  @Roles('ADMIN')
  get(): { allowed: true } {
    return { allowed: true };
  }
}

interface Envelope {
  success: boolean;
  data?: Record<string, unknown>;
  error?: { code: string };
}

describe('Authentication and RBAC REST E2E', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const resetClient = createTestPrisma();

  beforeAll(async () => {
    await resetDatabase(resetClient);
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
      controllers: [RoleProbeController],
    })
      .overrideProvider(APP_CONFIG)
      .useValue(loadAppConfig())
      .compile();
    app = moduleRef.createNestApplication();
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
    prisma = app.get(PrismaService);
    await app.init();
    resetRateLimits(app);
  }, 120000);

  afterAll(async () => {
    await app.close();
    await resetClient.$disconnect();
  });

  const registration = (suffix: string) => ({
    email: `e2e.${suffix}@example.com`,
    password: 'Str0ng!pass',
    firstName: 'E2E',
    lastName: 'User',
    phone: `+1555000${suffix.padStart(4, '0')}`,
  });

  it('registers, validates exact fields, logs in and protects /me', async () => {
    const reg = registration('1001');
    const created = await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .set('X-Request-Id', 'auth-e2e-1')
      .send(reg)
      .expect(201)
      .expect('X-Request-Id', 'auth-e2e-1')
      .expect('X-Content-Type-Options', 'nosniff')
      .expect('X-Frame-Options', 'DENY');
    const createdBody = created.body as Envelope;
    expect(createdBody.success).toBe(true);
    const createdData = createdBody.data as Record<string, unknown>;
    const user = createdData.user as Record<string, unknown>;
    expect(user.email).toBe(reg.email);
    expect(user.passwordHash).toBeUndefined();
    expect(user.tokenVersion).toBeUndefined();

    await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send({ ...registration('1002'), role: 'ADMIN' })
      .expect(400);
    const duplicate = await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send(reg)
      .expect(409);
    expect((duplicate.body as Envelope).error?.code).toBe('DUPLICATE_RESOURCE');

    const login = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email: reg.email.toUpperCase(), password: reg.password })
      .expect(200);
    const tokens = (login.body as Envelope).data as Record<string, unknown>;
    const access = tokens.accessToken as string;
    const refresh = tokens.refreshToken as string;
    expect(access).toBeTruthy();
    expect(refresh).toBeTruthy();

    const missing = await request(app.getHttpServer()).get('/api/v1/auth/me').expect(401);
    expect((missing.body as Envelope).error?.code).toBe('AUTHENTICATION_REQUIRED');
    const wrongType = await request(app.getHttpServer())
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${refresh}`)
      .expect(401);
    expect((wrongType.body as Envelope).error?.code).toBe('INVALID_TOKEN');

    await request(app.getHttpServer())
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${access}`)
      .expect(200);
    const forbidden = await request(app.getHttpServer())
      .get('/api/v1/test-role')
      .set('Authorization', `Bearer ${access}`)
      .expect(403);
    expect((forbidden.body as Envelope).error?.code).toBe('FORBIDDEN');
  }, 60000);

  it('applies five-failure login admission and rejects request six', async () => {
    const reg = registration('1003');
    await request(app.getHttpServer()).post('/api/v1/auth/register').send(reg).expect(201);
    for (let i = 0; i < 5; i += 1) {
      const failed = await request(app.getHttpServer())
        .post('/api/v1/auth/login')
        .send({ email: reg.email, password: 'Wr0ng!pass' })
        .expect(401);
      expect((failed.body as Envelope).error?.code).toBe('INVALID_CREDENTIALS');
    }
    const limited = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email: reg.email, password: reg.password })
      .expect(429);
    expect((limited.body as Envelope).error?.code).toBe('RATE_LIMITED');
    expect(Number(limited.headers['retry-after'])).toBeGreaterThan(0);
  }, 60000);

  it('rotates refresh, makes logout idempotent, changes password, and invalidates access', async () => {
    const reg = registration('1004');
    const created = await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send(reg)
      .expect(201);
    const data = (created.body as Envelope).data as Record<string, unknown>;
    const access = data.accessToken as string;
    const refresh = data.refreshToken as string;

    const rotated = await request(app.getHttpServer())
      .post('/api/v1/auth/refresh')
      .send({ refreshToken: refresh })
      .expect(200);
    const replacement = ((rotated.body as Envelope).data as Record<string, unknown>)
      .refreshToken as string;
    expect(replacement).not.toBe(refresh);
    const reused = await request(app.getHttpServer())
      .post('/api/v1/auth/refresh')
      .send({ refreshToken: refresh })
      .expect(401);
    expect((reused.body as Envelope).error?.code).toBe('INVALID_REFRESH_TOKEN');

    await request(app.getHttpServer())
      .post('/api/v1/auth/logout')
      .send({ refreshToken: 'not-a-jwt' })
      .expect(200);

    await request(app.getHttpServer())
      .patch('/api/v1/users/me/password')
      .set('Authorization', `Bearer ${access}`)
      .send({ currentPassword: reg.password, newPassword: 'N3w!password' })
      .expect(200);
    await request(app.getHttpServer())
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${access}`)
      .expect(401);
  }, 60000);

  it('rejects an otherwise valid access token after user deactivation', async () => {
    const reg = registration('1005');
    const created = await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send(reg)
      .expect(201);
    const data = (created.body as Envelope).data as Record<string, unknown>;
    const access = data.accessToken as string;
    await prisma.user.update({ where: { email: reg.email }, data: { isActive: false } });
    const response = await request(app.getHttpServer())
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${access}`)
      .expect(401);
    expect((response.body as Envelope).error?.code).toBe('INVALID_TOKEN');
  }, 60000);
});
