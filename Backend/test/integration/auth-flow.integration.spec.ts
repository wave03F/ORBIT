import { INestApplication, ValidationPipe } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import { AppModule } from '../../src/app.module';
import { APP_CONFIG } from '../../src/config/app-config';
import { loadAppConfig } from '../../src/config/config.loader';
import { PrismaService } from '../../src/persistence/prisma.service';
import { createTestPrisma, resetDatabase } from './prisma-test.helper';

/**
 * End-to-end boot + auth-flow smoke test against the PostgreSQL test database.
 * Verifies the full module graph (global guards included) resolves and that
 * register -> login -> /me -> refresh rotation -> reuse detection -> logout-all
 * behave per Requirements 3.1–3.3. Uses the global fetch client so no extra
 * HTTP test dependency is required.
 */
describe('Auth flow (Phase 3) integration', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let baseUrl: string;
  const admin = createTestPrisma();

  const post = async (path: string, body: unknown, token?: string): Promise<Response> =>
    fetch(`${baseUrl}${path}`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        ...(token ? { authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify(body),
    });

  const get = async (path: string, token?: string): Promise<Response> =>
    fetch(`${baseUrl}${path}`, {
      headers: token ? { authorization: `Bearer ${token}` } : {},
    });

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const readJson = async (res: Response): Promise<any> => res.json();

  beforeAll(async () => {
    await resetDatabase(admin);
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(APP_CONFIG)
      .useValue(loadAppConfig())
      .compile();
    app = moduleRef.createNestApplication<NestExpressApplication>();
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
    await app.listen(0);
    const addr = app.getHttpServer().address();
    const port = typeof addr === 'object' && addr ? addr.port : 0;
    baseUrl = `http://127.0.0.1:${port}`;
  });

  afterAll(async () => {
    await app.close();
    await admin.$disconnect();
  });

  const reg = {
    email: 'Flow.User@Example.COM',
    password: 'Str0ng!pass',
    firstName: 'Flow',
    lastName: 'User',
    phone: '+15551234567',
  };

  it('registers, logs in, hits /me, rotates refresh, detects reuse, logs out all', async () => {
    const registered = await post('/api/v1/auth/register', reg);
    expect(registered.status).toBe(201);
    const regBody = await readJson(registered);
    expect(regBody.success).toBe(true);
    expect(regBody.data.user.email).toBe('flow.user@example.com');
    expect(regBody.data.user.passwordHash).toBeUndefined();
    expect(regBody.data.user.tokenVersion).toBeUndefined();
    expect(regBody.data.tokenType).toBe('Bearer');
    expect(regBody.data.accessExpiresIn).toBe(900);

    const storedTokens = await prisma.refreshToken.findMany();
    expect(storedTokens).toHaveLength(1);
    expect(storedTokens[0]?.tokenHash).toMatch(/^[0-9a-f]{64}$/);

    // Mass-assignment rejection: a `role` field is outside Register_Request.
    const massAssign = await post('/api/v1/auth/register', {
      ...reg,
      email: 'other@example.com',
      phone: '+15559999999',
      role: 'ADMIN',
    });
    expect(massAssign.status).toBe(400);

    // Duplicate email -> 409.
    const dup = await post('/api/v1/auth/register', reg);
    expect(dup.status).toBe(409);

    // Login -> 200.
    const login = await post('/api/v1/auth/login', {
      email: 'flow.user@example.com',
      password: 'Str0ng!pass',
    });
    expect(login.status).toBe(200);
    const loginBody = await readJson(login);
    const access = loginBody.data.accessToken as string;
    const refresh = loginBody.data.refreshToken as string;

    // /me without a token -> 401.
    expect((await get('/api/v1/auth/me')).status).toBe(401);

    // /me with token -> 200 and a CUSTOMER profile.
    const me = await get('/api/v1/auth/me', access);
    expect(me.status).toBe(200);
    const meBody = await readJson(me);
    expect(meBody.data.user.email).toBe('flow.user@example.com');
    expect(meBody.data.profile).not.toBeNull();

    // Refresh rotation -> 200 with a new refresh token.
    const rotated = await post('/api/v1/auth/refresh', { refreshToken: refresh });
    expect(rotated.status).toBe(200);
    const rotatedBody = await readJson(rotated);
    const newRefresh = rotatedBody.data.refreshToken as string;
    expect(newRefresh).not.toBe(refresh);

    // Reuse of the old revoked refresh token -> 401 and that family revoked.
    const reuse = await post('/api/v1/auth/refresh', { refreshToken: refresh });
    expect(reuse.status).toBe(401);
    // Reuse was recorded and the login family is fully revoked. The separate
    // registration family remains active, so exactly one active token survives
    // (family-scoped revocation, Requirement 3.2.11).
    const reuseDetected = await prisma.refreshToken.findMany({
      where: { reuseDetectedAt: { not: null } },
    });
    expect(reuseDetected.length).toBeGreaterThanOrEqual(1);
    const active = await prisma.refreshToken.findMany({ where: { revokedAt: null } });
    expect(active).toHaveLength(1);

    // Wrong password -> 401 INVALID_CREDENTIALS.
    const wrong = await post('/api/v1/auth/login', {
      email: 'flow.user@example.com',
      password: 'Wr0ng!pass',
    });
    expect(wrong.status).toBe(401);

    // logout-all -> 200 with numeric sessionsRevoked.
    const logoutAll = await post('/api/v1/auth/logout-all', {}, access);
    expect(logoutAll.status).toBe(200);
    const logoutBody = await readJson(logoutAll);
    expect(typeof logoutBody.data.sessionsRevoked).toBe('number');

    // After logout-all the access token version is stale -> 401 INVALID_TOKEN.
    const stale = await get('/api/v1/auth/me', access);
    expect(stale.status).toBe(401);
  });

  it('changes password with concurrency safety and revokes sessions', async () => {
    // Fresh user for the password-change path.
    const pwReg = {
      email: 'pw.user@example.com',
      password: 'Str0ng!pass',
      firstName: 'Pw',
      lastName: 'User',
      phone: '+15550001111',
    };
    const r = await post('/api/v1/auth/register', pwReg);
    expect(r.status).toBe(201);
    const body = await readJson(r);
    const access = body.data.accessToken as string;

    // Same new == current -> 400 VALIDATION_ERROR.
    const same = await fetch(`${baseUrl}/api/v1/users/me/password`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${access}` },
      body: JSON.stringify({ currentPassword: 'Str0ng!pass', newPassword: 'Str0ng!pass' }),
    });
    expect(same.status).toBe(400);

    // Valid change -> 200 passwordChanged true.
    const changed = await fetch(`${baseUrl}/api/v1/users/me/password`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${access}` },
      body: JSON.stringify({ currentPassword: 'Str0ng!pass', newPassword: 'N3w!str0ng' }),
    });
    expect(changed.status).toBe(200);
    const changedBody = await readJson(changed);
    expect(changedBody.data.passwordChanged).toBe(true);

    // Old access token now stale -> 401.
    const after = await get('/api/v1/auth/me', access);
    expect(after.status).toBe(401);
  });

  it('allows exactly one concurrent registration for one normalized email', async () => {
    const concurrent = {
      email: 'Race.User@Example.com',
      password: 'Str0ng!pass',
      firstName: 'Race',
      lastName: 'User',
      phone: '+15550002222',
    };
    const [a, b] = await Promise.all([
      post('/api/v1/auth/register', concurrent),
      post('/api/v1/auth/register', { ...concurrent, email: ' race.user@example.COM ' }),
    ]);
    expect([a.status, b.status].sort()).toEqual([201, 409]);
    expect(await prisma.user.count({ where: { email: 'race.user@example.com' } })).toBe(1);
    expect(
      await prisma.customer.count({ where: { user: { email: 'race.user@example.com' } } }),
    ).toBe(1);
  });

  it('has one concurrent refresh winner and reuse cleanup revokes its family', async () => {
    const raceReg = {
      email: 'refresh.race@example.com',
      password: 'Str0ng!pass',
      firstName: 'Refresh',
      lastName: 'Race',
      phone: '+15550003333',
    };
    const created = await post('/api/v1/auth/register', raceReg);
    const createdBody = await readJson(created);
    const refresh = createdBody.data.refreshToken as string;
    const original = await prisma.refreshToken.findFirstOrThrow({
      where: { user: { email: raceReg.email } },
    });

    const [a, b] = await Promise.all([
      post('/api/v1/auth/refresh', { refreshToken: refresh }),
      post('/api/v1/auth/refresh', { refreshToken: refresh }),
    ]);
    expect([a.status, b.status].sort()).toEqual([200, 401]);
    expect(
      await prisma.refreshToken.count({ where: { familyId: original.familyId, revokedAt: null } }),
    ).toBe(0);
    expect(
      await prisma.refreshToken.count({
        where: { id: original.id, reuseDetectedAt: { not: null } },
      }),
    ).toBe(1);
  });

  it('commits at most one overlapping password change', async () => {
    const raceReg = {
      email: 'password.race@example.com',
      password: 'Str0ng!pass',
      firstName: 'Password',
      lastName: 'Race',
      phone: '+15550004444',
    };
    const created = await post('/api/v1/auth/register', raceReg);
    const createdBody = await readJson(created);
    const access = createdBody.data.accessToken as string;
    const patch = (newPassword: string): Promise<Response> =>
      fetch(`${baseUrl}/api/v1/users/me/password`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${access}` },
        body: JSON.stringify({ currentPassword: raceReg.password, newPassword }),
      });
    const [a, b] = await Promise.all([patch('N3w!password-A'), patch('N3w!password-B')]);
    expect([a.status, b.status].sort()).toEqual([200, 401]);
    const user = await prisma.user.findUniqueOrThrow({ where: { email: raceReg.email } });
    expect(user.tokenVersion).toBe(1);
    expect(await prisma.refreshToken.count({ where: { userId: user.id, revokedAt: null } })).toBe(
      0,
    );
  });
});
