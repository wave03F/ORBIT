import { AuthService } from './auth.service';
import { JwtService } from './jwt/jwt.service';
import { RefreshTokenService } from './refresh-token.service';
import { LoginFailureLimiter } from './login-failure.limiter';
import { AuditWriter } from '../audit/audit.writer';
import { PrismaService } from '../persistence/prisma.service';
import { ApplicationError } from '../common/errors/application-error';
import { hashRefreshToken } from './crypto/refresh-token-hash.util';
import type { AppConfig } from '../config/app-config';
import type { Clock } from '../common/ports/clock.port';
import type { UuidSource } from '../common/ports/uuid.port';
import type { PasswordHasher } from './crypto/password-hasher.port';
import type { RequestContext, AuthPrincipal } from '../common/contracts/request-context';
import type { RegisterRequestDto } from './dto/register-request.dto';
import type { LoginRequestDto } from './dto/login-request.dto';
import type { CommitPlan, Committed, TransactionRunner } from '../common/contracts/transaction';
import type { PrismaTransaction } from '../persistence/prisma-transaction.runner';

/**
 * Deterministic unit specs for AuthService. Every collaborator is a hand-rolled
 * double: the transaction runner synchronously executes the work unit against a
 * mocked tx and wraps its CommitPlan; JWT, hashing, UUID, and clock are all
 * stubbed. No DB or network access occurs.
 */

const NOW = new Date('2026-04-01T00:00:00.000Z');
const USER_ID = '11111111-1111-4111-8111-111111111111';
const FAMILY_ID = '22222222-2222-4222-8222-222222222222';
const JTI = '33333333-3333-4333-8333-333333333333';

function makeConfig(): AppConfig {
  return {
    jwt: { accessTtlSeconds: 900, refreshTtlSeconds: 604800 },
  } as unknown as AppConfig;
}

const clock: Clock = { now: () => NOW, monotonicMilliseconds: () => 0 };
const uuid: UuidSource = { v4: () => 'access-jti' };

function userRecord(overrides: Record<string, unknown> = {}) {
  return {
    id: USER_ID,
    email: 'user@example.com',
    passwordHash: 'stored-hash',
    firstName: 'Ada',
    lastName: 'Lovelace',
    phone: '+15551234567',
    role: 'CUSTOMER',
    isActive: true,
    tokenVersion: 0,
    lastLoginAt: null,
    createdAt: NOW,
    updatedAt: NOW,
    ...overrides,
  };
}

function makeCtx(overrides: Partial<RequestContext> = {}): RequestContext {
  return {
    requestId: 'req-1',
    receivedAt: NOW,
    method: 'POST',
    path: '/auth',
    sourceIp: '203.0.113.1',
    userAgent: 'jest',
    principal: null,
    ...overrides,
  };
}

interface Harness {
  service: AuthService;
  tx: PrismaTransaction;
  prismaMocks: {
    userFindUnique: jest.Mock;
    refreshFindUnique: jest.Mock;
  };
  txMocks: {
    userCreate: jest.Mock;
    userUpdate: jest.Mock;
  };
  hasher: { hash: jest.Mock; verify: jest.Mock; verifyDummy: jest.Mock };
  jwt: { verifyRefreshToken: jest.Mock; signAccessToken: jest.Mock };
  refresh: {
    issueNewFamily: jest.Mock;
    rotate: jest.Mock;
    detectReuse: jest.Mock;
    revokeOne: jest.Mock;
    revokeAllForUser: jest.Mock;
  };
  limiter: { check: jest.Mock; recordFailure: jest.Mock; clear: jest.Mock };
  audit: { append: jest.Mock };
  runnerRun: jest.Mock;
}

function makeHarness(): Harness {
  const userCreate = jest.fn();
  const userUpdate = jest.fn();
  const tx = { user: { create: userCreate, update: userUpdate } } as unknown as PrismaTransaction;

  const runnerRun = jest.fn(
    async (work: (t: PrismaTransaction) => Promise<CommitPlan<unknown>>) => {
      const plan = await work(tx);
      const committed: Committed<unknown> = {
        value: plan.value,
        realtime: plan.realtime,
        scopeRevocations: [],
      };
      return committed;
    },
  );
  const runner = { run: runnerRun } as unknown as TransactionRunner<PrismaTransaction>;

  const userFindUnique = jest.fn();
  const refreshFindUnique = jest.fn();
  const prisma = {
    user: { findUnique: userFindUnique },
    refreshToken: { findUnique: refreshFindUnique },
  } as unknown as PrismaService;

  const hasher = {
    hash: jest.fn().mockResolvedValue('new-hash'),
    verify: jest.fn().mockResolvedValue(true),
    verifyDummy: jest.fn().mockResolvedValue(undefined),
  };

  const jwt = {
    verifyRefreshToken: jest.fn(),
    signAccessToken: jest.fn().mockReturnValue({ token: 'access.jwt' }),
  };

  const refresh = {
    issueNewFamily: jest.fn().mockResolvedValue({
      plaintext: 'refresh.jwt',
      recordId: 'row-1',
      jti: JTI,
      familyId: FAMILY_ID,
    }),
    rotate: jest.fn(),
    detectReuse: jest.fn().mockResolvedValue(1),
    revokeOne: jest.fn().mockResolvedValue(1),
    revokeAllForUser: jest.fn().mockResolvedValue(2),
  };

  const limiter = {
    check: jest.fn().mockReturnValue({ admitted: true }),
    recordFailure: jest.fn(),
    clear: jest.fn(),
  };

  const audit = { append: jest.fn().mockResolvedValue(undefined) };

  const service = new AuthService(
    makeConfig(),
    clock,
    uuid,
    runner,
    hasher as unknown as PasswordHasher,
    prisma,
    jwt as unknown as JwtService,
    refresh as unknown as RefreshTokenService,
    limiter as unknown as LoginFailureLimiter,
    audit as unknown as AuditWriter,
  );

  return {
    service,
    tx,
    prismaMocks: { userFindUnique, refreshFindUnique },
    txMocks: { userCreate, userUpdate },
    hasher,
    jwt,
    refresh,
    limiter,
    audit,
    runnerRun,
  };
}

describe('AuthService.register', () => {
  it('normalizes email, creates a customer, issues a family, audits, and builds a response', async () => {
    const h = makeHarness();
    h.txMocks.userCreate.mockResolvedValue(userRecord());
    const dto = {
      email: '  USER@Example.COM ',
      password: 'StrongP1!',
      firstName: 'Ada',
      lastName: 'Lovelace',
      phone: '+15551234567',
      companyName: 'Acme',
    } as RegisterRequestDto;

    const response = await h.service.register(dto, makeCtx());

    expect(h.hasher.hash).toHaveBeenCalledWith('StrongP1!');
    expect(h.txMocks.userCreate.mock.calls[0][0].data.email).toBe('user@example.com');
    expect(h.txMocks.userCreate.mock.calls[0][0].data.role).toBe('CUSTOMER');
    expect(h.refresh.issueNewFamily).toHaveBeenCalledWith(h.tx, USER_ID, {
      createdByIp: '203.0.113.1',
      userAgent: 'jest',
    });
    expect(h.audit.append).toHaveBeenCalledWith(
      h.tx,
      expect.objectContaining({ action: 'auth.register', actorUserId: USER_ID }),
    );
    expect(response).toMatchObject({
      accessToken: 'access.jwt',
      refreshToken: 'refresh.jwt',
      tokenType: 'Bearer',
      accessExpiresIn: 900,
      refreshExpiresIn: 604800,
    });
    expect(response.user.id).toBe(USER_ID);
  });

  it('maps a missing companyName to null in the create payload', async () => {
    const h = makeHarness();
    h.txMocks.userCreate.mockResolvedValue(userRecord());
    const dto = {
      email: 'user@example.com',
      password: 'StrongP1!',
      firstName: 'Ada',
      lastName: 'Lovelace',
      phone: '+15551234567',
    } as RegisterRequestDto;

    await h.service.register(dto, makeCtx());

    expect(h.txMocks.userCreate.mock.calls[0][0].data.customer.create.companyName).toBeNull();
  });
});

describe('AuthService.login', () => {
  const dto = { email: 'User@Example.com', password: 'StrongP1!' } as LoginRequestDto;

  it('rate-limits before any password work when admission is denied', async () => {
    const h = makeHarness();
    h.limiter.check.mockReturnValue({ admitted: false, retryAfterSeconds: 900 });

    await expect(h.service.login(dto, makeCtx())).rejects.toMatchObject({
      code: 'RATE_LIMITED',
      retryAfterSeconds: 900,
    });
    expect(h.prismaMocks.userFindUnique).not.toHaveBeenCalled();
    expect(h.hasher.verify).not.toHaveBeenCalled();
  });

  it('runs a dummy hash and records failure for an unknown email', async () => {
    const h = makeHarness();
    h.prismaMocks.userFindUnique.mockResolvedValue(null);

    await expect(h.service.login(dto, makeCtx())).rejects.toMatchObject({
      code: 'INVALID_CREDENTIALS',
    });
    expect(h.hasher.verifyDummy).toHaveBeenCalledWith('StrongP1!');
    expect(h.limiter.recordFailure).toHaveBeenCalledWith('user@example.com', '203.0.113.1');
  });

  it('records failure and fails when the password does not match', async () => {
    const h = makeHarness();
    h.prismaMocks.userFindUnique.mockResolvedValue(userRecord());
    h.hasher.verify.mockResolvedValue(false);

    await expect(h.service.login(dto, makeCtx())).rejects.toMatchObject({
      code: 'INVALID_CREDENTIALS',
    });
    expect(h.limiter.recordFailure).toHaveBeenCalled();
    expect(h.runnerRun).not.toHaveBeenCalled();
  });

  it('fails for a matching password on an inactive account', async () => {
    const h = makeHarness();
    h.prismaMocks.userFindUnique.mockResolvedValue(userRecord({ isActive: false }));
    h.hasher.verify.mockResolvedValue(true);

    await expect(h.service.login(dto, makeCtx())).rejects.toMatchObject({
      code: 'INVALID_CREDENTIALS',
    });
    expect(h.runnerRun).not.toHaveBeenCalled();
  });

  it('updates lastLoginAt, issues a family, audits, and clears the limiter on success', async () => {
    const h = makeHarness();
    h.prismaMocks.userFindUnique.mockResolvedValue(userRecord());
    h.txMocks.userUpdate.mockResolvedValue(userRecord({ lastLoginAt: NOW, tokenVersion: 1 }));

    const response = await h.service.login(dto, makeCtx());

    expect(h.txMocks.userUpdate).toHaveBeenCalledWith({
      where: { id: USER_ID },
      data: { lastLoginAt: NOW },
    });
    expect(h.audit.append).toHaveBeenCalledWith(
      h.tx,
      expect.objectContaining({ action: 'auth.login' }),
    );
    expect(h.limiter.clear).toHaveBeenCalledWith('user@example.com', '203.0.113.1');
    expect(response.accessToken).toBe('access.jwt');
  });
});

describe('AuthService.me', () => {
  it('throws AUTHENTICATION_REQUIRED when the user is absent', async () => {
    const h = makeHarness();
    h.prismaMocks.userFindUnique.mockResolvedValue(null);

    await expect(h.service.me(USER_ID)).rejects.toMatchObject({
      code: 'AUTHENTICATION_REQUIRED',
    });
  });

  it('returns a customer profile for a CUSTOMER with a customer record', async () => {
    const h = makeHarness();
    h.prismaMocks.userFindUnique.mockResolvedValue(
      userRecord({
        role: 'CUSTOMER',
        customer: { id: 'cust-1', companyName: 'Acme', createdAt: NOW, updatedAt: NOW },
        courier: null,
      }),
    );

    const result = await h.service.me(USER_ID);

    expect(result.profile).toMatchObject({ id: 'cust-1', companyName: 'Acme' });
  });

  it('returns a courier profile for a COURIER with a courier record', async () => {
    const h = makeHarness();
    h.prismaMocks.userFindUnique.mockResolvedValue(
      userRecord({
        role: 'COURIER',
        customer: null,
        courier: {
          id: 'cour-1',
          employeeCode: 'E-1',
          vehicleType: 'VAN',
          vehiclePlate: null,
          isAvailable: true,
          createdAt: NOW,
          updatedAt: NOW,
        },
      }),
    );

    const result = await h.service.me(USER_ID);

    expect(result.profile).toMatchObject({ id: 'cour-1', employeeCode: 'E-1' });
  });

  it('returns a null profile for a role without an attached profile record', async () => {
    const h = makeHarness();
    h.prismaMocks.userFindUnique.mockResolvedValue(
      userRecord({ role: 'ADMIN', customer: null, courier: null }),
    );

    const result = await h.service.me(USER_ID);

    expect(result.profile).toBeNull();
  });
});

describe('AuthService.refresh', () => {
  function validClaims() {
    return { jti: JTI, sub: USER_ID, familyId: FAMILY_ID };
  }
  function validRecord(overrides: Record<string, unknown> = {}) {
    return {
      id: 'row-1',
      jti: JTI,
      userId: USER_ID,
      familyId: FAMILY_ID,
      revokedAt: null,
      ...overrides,
    };
  }

  it('rejects a token whose claims fail verification', async () => {
    const h = makeHarness();
    h.jwt.verifyRefreshToken.mockReturnValue(null);

    await expect(h.service.refresh('bad', makeCtx())).rejects.toMatchObject({
      code: 'INVALID_REFRESH_TOKEN',
    });
  });

  it('rejects when no matching record exists for the token hash', async () => {
    const h = makeHarness();
    h.jwt.verifyRefreshToken.mockReturnValue(validClaims());
    h.prismaMocks.refreshFindUnique.mockResolvedValue(null);

    await expect(h.service.refresh('rt', makeCtx())).rejects.toMatchObject({
      code: 'INVALID_REFRESH_TOKEN',
    });
    expect(h.prismaMocks.refreshFindUnique).toHaveBeenCalledWith({
      where: { tokenHash: hashRefreshToken('rt') },
    });
  });

  it('rejects when record claims are inconsistent with token claims', async () => {
    const h = makeHarness();
    h.jwt.verifyRefreshToken.mockReturnValue(validClaims());
    h.prismaMocks.refreshFindUnique.mockResolvedValue(validRecord({ familyId: 'other-family' }));

    await expect(h.service.refresh('rt', makeCtx())).rejects.toMatchObject({
      code: 'INVALID_REFRESH_TOKEN',
    });
  });

  it('detects reuse of an already-revoked token and revokes the family', async () => {
    const h = makeHarness();
    h.jwt.verifyRefreshToken.mockReturnValue(validClaims());
    h.prismaMocks.refreshFindUnique.mockResolvedValue(validRecord({ revokedAt: NOW }));

    await expect(h.service.refresh('rt', makeCtx())).rejects.toMatchObject({
      code: 'INVALID_REFRESH_TOKEN',
    });
    expect(h.refresh.detectReuse).toHaveBeenCalledWith(h.tx, 'row-1', FAMILY_ID);
    expect(h.audit.append).toHaveBeenCalledWith(
      h.tx,
      expect.objectContaining({ action: 'auth.refresh_reuse_detected', actorUserId: null }),
    );
  });

  it('rejects when the owning user is missing or inactive', async () => {
    const h = makeHarness();
    h.jwt.verifyRefreshToken.mockReturnValue(validClaims());
    h.prismaMocks.refreshFindUnique.mockResolvedValue(validRecord());
    h.prismaMocks.userFindUnique.mockResolvedValue(userRecord({ isActive: false }));

    await expect(h.service.refresh('rt', makeCtx())).rejects.toMatchObject({
      code: 'INVALID_REFRESH_TOKEN',
    });
  });

  it('rotates successfully and returns a fresh session', async () => {
    const h = makeHarness();
    h.jwt.verifyRefreshToken.mockReturnValue(validClaims());
    h.prismaMocks.refreshFindUnique.mockResolvedValue(validRecord());
    h.prismaMocks.userFindUnique.mockResolvedValue(userRecord({ tokenVersion: 4 }));
    h.refresh.rotate.mockResolvedValue({ plaintext: 'rotated.jwt' });

    const response = await h.service.refresh('rt', makeCtx());

    expect(h.refresh.rotate).toHaveBeenCalledWith(h.tx, 'row-1', USER_ID, FAMILY_ID, {
      createdByIp: '203.0.113.1',
      userAgent: 'jest',
    });
    expect(response.refreshToken).toBe('rotated.jwt');
    expect(response.accessToken).toBe('access.jwt');
  });

  it('treats a lost concurrent rotation as reuse and rejects', async () => {
    const h = makeHarness();
    h.jwt.verifyRefreshToken.mockReturnValue(validClaims());
    h.prismaMocks.refreshFindUnique.mockResolvedValue(validRecord());
    h.prismaMocks.userFindUnique.mockResolvedValue(userRecord());
    h.refresh.rotate.mockResolvedValue(null);

    await expect(h.service.refresh('rt', makeCtx())).rejects.toMatchObject({
      code: 'INVALID_REFRESH_TOKEN',
    });
    expect(h.refresh.detectReuse).toHaveBeenCalledWith(h.tx, 'row-1', FAMILY_ID);
  });
});

describe('AuthService.logout', () => {
  it('reports success without any revocation when claims fail verification', async () => {
    const h = makeHarness();
    h.jwt.verifyRefreshToken.mockReturnValue(null);

    const result = await h.service.logout('bad');

    expect(result).toEqual({ loggedOut: true });
    expect(h.runnerRun).not.toHaveBeenCalled();
  });

  it('revokes the matching active token and reports success', async () => {
    const h = makeHarness();
    h.jwt.verifyRefreshToken.mockReturnValue({ jti: JTI, sub: USER_ID, familyId: FAMILY_ID });
    h.prismaMocks.refreshFindUnique.mockResolvedValue({
      id: 'row-1',
      jti: JTI,
      userId: USER_ID,
      familyId: FAMILY_ID,
      revokedAt: null,
    });

    const result = await h.service.logout('rt');

    expect(h.refresh.revokeOne).toHaveBeenCalledWith(h.tx, 'row-1');
    expect(result).toEqual({ loggedOut: true });
  });

  it('reports success without revocation when the record is already revoked', async () => {
    const h = makeHarness();
    h.jwt.verifyRefreshToken.mockReturnValue({ jti: JTI, sub: USER_ID, familyId: FAMILY_ID });
    h.prismaMocks.refreshFindUnique.mockResolvedValue({
      id: 'row-1',
      jti: JTI,
      userId: USER_ID,
      familyId: FAMILY_ID,
      revokedAt: NOW,
    });

    const result = await h.service.logout('rt');

    expect(h.refresh.revokeOne).not.toHaveBeenCalled();
    expect(result).toEqual({ loggedOut: true });
  });

  it('reports success without revocation when no record matches the hash', async () => {
    const h = makeHarness();
    h.jwt.verifyRefreshToken.mockReturnValue({ jti: JTI, sub: USER_ID, familyId: FAMILY_ID });
    h.prismaMocks.refreshFindUnique.mockResolvedValue(null);

    const result = await h.service.logout('rt');

    expect(h.refresh.revokeOne).not.toHaveBeenCalled();
    expect(result).toEqual({ loggedOut: true });
  });
});

describe('AuthService.logoutAll', () => {
  it('throws AUTHENTICATION_REQUIRED when no principal is present', async () => {
    const h = makeHarness();

    await expect(h.service.logoutAll(makeCtx({ principal: null }))).rejects.toMatchObject({
      code: 'AUTHENTICATION_REQUIRED',
    });
  });

  it('increments token version, revokes all tokens, audits, and returns the count', async () => {
    const h = makeHarness();
    const principal: AuthPrincipal = {
      userId: USER_ID,
      role: 'CUSTOMER',
      tokenVersion: 0,
      accessJti: 'a',
      expiresAtEpochSeconds: 0,
    };
    h.refresh.revokeAllForUser.mockResolvedValue(7);

    const result = await h.service.logoutAll(makeCtx({ principal }));

    expect(h.txMocks.userUpdate).toHaveBeenCalledWith({
      where: { id: USER_ID },
      data: { tokenVersion: { increment: 1 } },
    });
    expect(h.refresh.revokeAllForUser).toHaveBeenCalledWith(h.tx, USER_ID);
    expect(h.audit.append).toHaveBeenCalledWith(
      h.tx,
      expect.objectContaining({ action: 'auth.logout_all', afterState: { sessionsRevoked: 7 } }),
    );
    expect(result).toEqual({ sessionsRevoked: 7 });
  });
});

describe('AuthService error constructors', () => {
  it('produces ApplicationError instances for invalid credentials and refresh', async () => {
    const h = makeHarness();
    h.limiter.check.mockReturnValue({ admitted: true });
    h.prismaMocks.userFindUnique.mockResolvedValue(null);

    await expect(
      h.service.login({ email: 'a@b.com', password: 'x' } as LoginRequestDto, makeCtx()),
    ).rejects.toBeInstanceOf(ApplicationError);

    h.jwt.verifyRefreshToken.mockReturnValue(null);
    await expect(h.service.refresh('bad', makeCtx())).rejects.toBeInstanceOf(ApplicationError);
  });
});
