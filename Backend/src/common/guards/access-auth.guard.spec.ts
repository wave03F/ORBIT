import type { ExecutionContext } from '@nestjs/common';
import type { Reflector } from '@nestjs/core';
import type { Request } from 'express';
import { AccessAuthGuard } from './access-auth.guard';
import { ApplicationError } from '../errors/application-error';
import type { AppConfig } from '../../config/app-config';
import type { JwtService } from '../../auth/jwt/jwt.service';
import type { PrismaService } from '../../persistence/prisma.service';
import type { AccessTokenClaims } from '../../auth/jwt/jwt.types';
import type { RequestContext } from '../contracts/request-context';

type FindUniqueResult = {
  id: string;
  role: string;
  isActive: boolean;
  tokenVersion: number;
} | null;

const VALID_CLAIMS: AccessTokenClaims = {
  sub: 'user-1',
  role: 'CUSTOMER',
  type: 'access',
  jti: 'jti-1',
  tokenVersion: 3,
  iat: 1000,
  exp: 2000,
  iss: 'orbit-backend',
  aud: 'orbit-api',
};

function reflectorReturning(isPublic: boolean | undefined): Reflector {
  return {
    getAllAndOverride: jest.fn().mockReturnValue(isPublic),
  } as unknown as Reflector;
}

function configWith(nodeEnv: AppConfig['nodeEnv'], trustProxy = false): AppConfig {
  return { nodeEnv, trustProxy } as unknown as AppConfig;
}

function jwtReturning(claims: AccessTokenClaims | null): JwtService {
  return {
    verifyAccessToken: jest.fn().mockReturnValue(claims),
  } as unknown as JwtService;
}

function prismaReturning(user: FindUniqueResult): PrismaService {
  return {
    user: { findUnique: jest.fn().mockResolvedValue(user) },
  } as unknown as PrismaService;
}

function httpContext(request: Partial<Request>, type: 'http' | 'ws' = 'http'): ExecutionContext {
  return {
    getType: () => type,
    getHandler: () => function handler() {},
    getClass: () => class Controller {},
    switchToHttp: () => ({ getRequest: () => request }),
  } as unknown as ExecutionContext;
}

function baseRequest(overrides: Partial<Request> = {}): Partial<Request> {
  return {
    headers: {},
    secure: false,
    ip: '127.0.0.1',
    orbitContext: {
      requestId: 'r-1',
      receivedAt: new Date(),
      method: 'GET',
      path: '/',
      sourceIp: '127.0.0.1',
      userAgent: null,
      principal: null,
    } as RequestContext,
    ...overrides,
  };
}

async function expectApplicationError(
  promise: Promise<unknown>,
  code: string,
): Promise<ApplicationError> {
  try {
    await promise;
  } catch (error) {
    expect(error).toBeInstanceOf(ApplicationError);
    expect((error as ApplicationError).code).toBe(code);
    return error as ApplicationError;
  }
  throw new Error(`expected ApplicationError ${code}`);
}

describe('AccessAuthGuard', () => {
  it('allows non-http execution contexts without inspecting the request', async () => {
    const guard = new AccessAuthGuard(
      reflectorReturning(false),
      configWith('test'),
      jwtReturning(null),
      prismaReturning(null),
    );
    await expect(guard.canActivate(httpContext({}, 'ws'))).resolves.toBe(true);
  });

  it('bypasses authentication for public routes', async () => {
    const jwt = jwtReturning(null);
    const guard = new AccessAuthGuard(
      reflectorReturning(true),
      configWith('test'),
      jwt,
      prismaReturning(null),
    );
    await expect(guard.canActivate(httpContext(baseRequest()))).resolves.toBe(true);
    expect(jwt.verifyAccessToken).not.toHaveBeenCalled();
  });

  it('rejects missing credentials with AUTHENTICATION_REQUIRED', async () => {
    const guard = new AccessAuthGuard(
      reflectorReturning(false),
      configWith('test'),
      jwtReturning(VALID_CLAIMS),
      prismaReturning(null),
    );
    await expectApplicationError(
      guard.canActivate(httpContext(baseRequest())),
      'AUTHENTICATION_REQUIRED',
    );
  });

  it('rejects a malformed Authorization header (non-Bearer scheme)', async () => {
    const guard = new AccessAuthGuard(
      reflectorReturning(false),
      configWith('test'),
      jwtReturning(VALID_CLAIMS),
      prismaReturning(null),
    );
    const req = baseRequest({ headers: { authorization: 'Basic abc' } });
    await expectApplicationError(guard.canActivate(httpContext(req)), 'AUTHENTICATION_REQUIRED');
  });

  it('rejects a Bearer header with an empty token', async () => {
    const guard = new AccessAuthGuard(
      reflectorReturning(false),
      configWith('test'),
      jwtReturning(VALID_CLAIMS),
      prismaReturning(null),
    );
    const req = baseRequest({ headers: { authorization: 'Bearer    ' } });
    await expectApplicationError(guard.canActivate(httpContext(req)), 'AUTHENTICATION_REQUIRED');
  });

  it('rejects a token that fails verification with INVALID_TOKEN', async () => {
    const guard = new AccessAuthGuard(
      reflectorReturning(false),
      configWith('test'),
      jwtReturning(null),
      prismaReturning(null),
    );
    const req = baseRequest({ headers: { authorization: 'Bearer bad.token' } });
    await expectApplicationError(guard.canActivate(httpContext(req)), 'INVALID_TOKEN');
  });

  it('rejects when the user does not exist', async () => {
    const guard = new AccessAuthGuard(
      reflectorReturning(false),
      configWith('test'),
      jwtReturning(VALID_CLAIMS),
      prismaReturning(null),
    );
    const req = baseRequest({ headers: { authorization: 'Bearer good' } });
    await expectApplicationError(guard.canActivate(httpContext(req)), 'INVALID_TOKEN');
  });

  it('rejects when the user is inactive', async () => {
    const guard = new AccessAuthGuard(
      reflectorReturning(false),
      configWith('test'),
      jwtReturning(VALID_CLAIMS),
      prismaReturning({ id: 'user-1', role: 'CUSTOMER', isActive: false, tokenVersion: 3 }),
    );
    const req = baseRequest({ headers: { authorization: 'Bearer good' } });
    await expectApplicationError(guard.canActivate(httpContext(req)), 'INVALID_TOKEN');
  });

  it('rejects when the role has changed since issuance', async () => {
    const guard = new AccessAuthGuard(
      reflectorReturning(false),
      configWith('test'),
      jwtReturning(VALID_CLAIMS),
      prismaReturning({ id: 'user-1', role: 'ADMIN', isActive: true, tokenVersion: 3 }),
    );
    const req = baseRequest({ headers: { authorization: 'Bearer good' } });
    await expectApplicationError(guard.canActivate(httpContext(req)), 'INVALID_TOKEN');
  });

  it('rejects when the token version is stale', async () => {
    const guard = new AccessAuthGuard(
      reflectorReturning(false),
      configWith('test'),
      jwtReturning(VALID_CLAIMS),
      prismaReturning({ id: 'user-1', role: 'CUSTOMER', isActive: true, tokenVersion: 4 }),
    );
    const req = baseRequest({ headers: { authorization: 'Bearer good' } });
    await expectApplicationError(guard.canActivate(httpContext(req)), 'INVALID_TOKEN');
  });

  it('accepts a valid token and attaches the principal to the context', async () => {
    const guard = new AccessAuthGuard(
      reflectorReturning(false),
      configWith('test'),
      jwtReturning(VALID_CLAIMS),
      prismaReturning({ id: 'user-1', role: 'CUSTOMER', isActive: true, tokenVersion: 3 }),
    );
    const req = baseRequest({ headers: { authorization: 'Bearer good' } });
    await expect(guard.canActivate(httpContext(req))).resolves.toBe(true);
    expect(req.orbitContext?.principal).toEqual({
      userId: 'user-1',
      role: 'CUSTOMER',
      tokenVersion: 3,
      accessJti: 'jti-1',
      expiresAtEpochSeconds: 2000,
    });
  });

  it('accepts a valid token even when no orbitContext is present', async () => {
    const guard = new AccessAuthGuard(
      reflectorReturning(false),
      configWith('test'),
      jwtReturning(VALID_CLAIMS),
      prismaReturning({ id: 'user-1', role: 'CUSTOMER', isActive: true, tokenVersion: 3 }),
    );
    const req = baseRequest({ headers: { authorization: 'Bearer good' }, orbitContext: undefined });
    await expect(guard.canActivate(httpContext(req))).resolves.toBe(true);
  });

  describe('production HTTPS enforcement (Requirement 3.3.15)', () => {
    it('rejects a credential-bearing request over plain HTTP in production', async () => {
      const guard = new AccessAuthGuard(
        reflectorReturning(false),
        configWith('production'),
        jwtReturning(VALID_CLAIMS),
        prismaReturning({ id: 'user-1', role: 'CUSTOMER', isActive: true, tokenVersion: 3 }),
      );
      const req = baseRequest({ headers: { authorization: 'Bearer good' }, secure: false });
      await expectApplicationError(guard.canActivate(httpContext(req)), 'AUTHENTICATION_REQUIRED');
    });

    it('accepts over native TLS (req.secure) in production', async () => {
      const guard = new AccessAuthGuard(
        reflectorReturning(false),
        configWith('production'),
        jwtReturning(VALID_CLAIMS),
        prismaReturning({ id: 'user-1', role: 'CUSTOMER', isActive: true, tokenVersion: 3 }),
      );
      const req = baseRequest({ headers: { authorization: 'Bearer good' }, secure: true });
      await expect(guard.canActivate(httpContext(req))).resolves.toBe(true);
    });

    it('accepts a trusted forwarded https protocol (string form) in production', async () => {
      const guard = new AccessAuthGuard(
        reflectorReturning(false),
        configWith('production', true),
        jwtReturning(VALID_CLAIMS),
        prismaReturning({ id: 'user-1', role: 'CUSTOMER', isActive: true, tokenVersion: 3 }),
      );
      const req = baseRequest({
        headers: { authorization: 'Bearer good', 'x-forwarded-proto': 'https, http' },
        secure: false,
      });
      await expect(guard.canActivate(httpContext(req))).resolves.toBe(true);
    });

    it('accepts a trusted forwarded https protocol (array form) in production', async () => {
      const guard = new AccessAuthGuard(
        reflectorReturning(false),
        configWith('production', true),
        jwtReturning(VALID_CLAIMS),
        prismaReturning({ id: 'user-1', role: 'CUSTOMER', isActive: true, tokenVersion: 3 }),
      );
      const req = baseRequest({
        headers: { authorization: 'Bearer good', 'x-forwarded-proto': ['https', 'http'] },
        secure: false,
      });
      await expect(guard.canActivate(httpContext(req))).resolves.toBe(true);
    });

    it('ignores a forwarded protocol when no proxy is trusted', async () => {
      // Without TRUST_PROXY the header is attacker-controlled, so asserting
      // https over plain HTTP must not bypass the rejection.
      for (const value of ['https', 'https, http', 'HTTPS']) {
        const guard = new AccessAuthGuard(
          reflectorReturning(false),
          configWith('production', false),
          jwtReturning(VALID_CLAIMS),
          prismaReturning({ id: 'user-1', role: 'CUSTOMER', isActive: true, tokenVersion: 3 }),
        );
        const req = baseRequest({
          headers: { authorization: 'Bearer good', 'x-forwarded-proto': value },
          secure: false,
        });
        await expect(guard.canActivate(httpContext(req))).rejects.toMatchObject({
          code: 'AUTHENTICATION_REQUIRED',
        });
      }
    });

    it('accepts a genuinely secure transport regardless of the trust setting', async () => {
      for (const trustProxy of [false, true]) {
        const guard = new AccessAuthGuard(
          reflectorReturning(false),
          configWith('production', trustProxy),
          jwtReturning(VALID_CLAIMS),
          prismaReturning({ id: 'user-1', role: 'CUSTOMER', isActive: true, tokenVersion: 3 }),
        );
        const req = baseRequest({
          headers: { authorization: 'Bearer good' },
          secure: true,
        });
        await expect(guard.canActivate(httpContext(req))).resolves.toBe(true);
      }
    });

    it('rejects when x-forwarded-proto reports http in production', async () => {
      const guard = new AccessAuthGuard(
        reflectorReturning(false),
        configWith('production'),
        jwtReturning(VALID_CLAIMS),
        prismaReturning({ id: 'user-1', role: 'CUSTOMER', isActive: true, tokenVersion: 3 }),
      );
      const req = baseRequest({
        headers: { authorization: 'Bearer good', 'x-forwarded-proto': 'http' },
        secure: false,
      });
      await expectApplicationError(guard.canActivate(httpContext(req)), 'AUTHENTICATION_REQUIRED');
    });

    it('does not require HTTPS outside production', async () => {
      const guard = new AccessAuthGuard(
        reflectorReturning(false),
        configWith('development'),
        jwtReturning(VALID_CLAIMS),
        prismaReturning({ id: 'user-1', role: 'CUSTOMER', isActive: true, tokenVersion: 3 }),
      );
      const req = baseRequest({ headers: { authorization: 'Bearer good' }, secure: false });
      await expect(guard.canActivate(httpContext(req))).resolves.toBe(true);
    });
  });
});
