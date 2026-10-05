import type { Request } from 'express';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import type { RequestContext, AuthPrincipal } from '../common/contracts/request-context';
import type { RegisterRequestDto } from './dto/register-request.dto';
import type { LoginRequestDto } from './dto/login-request.dto';
import type { TokenRequestDto } from './dto/token-request.dto';

/**
 * Deterministic unit specs for AuthController. The controller is a thin
 * delegation layer, so these specs assert that each handler forwards the
 * correct arguments to AuthService and surfaces its result, and that the
 * request-context guard throws when `orbitContext` is absent.
 */

function makeContext(overrides: Partial<RequestContext> = {}): RequestContext {
  return {
    requestId: 'req-1',
    receivedAt: new Date('2026-01-01T00:00:00.000Z'),
    method: 'POST',
    path: '/auth',
    sourceIp: '203.0.113.1',
    userAgent: 'jest',
    principal: null,
    ...overrides,
  };
}

function reqWith(context: RequestContext | undefined): Request {
  return { orbitContext: context } as unknown as Request;
}

interface ServiceMocks {
  register: jest.Mock;
  login: jest.Mock;
  refresh: jest.Mock;
  logout: jest.Mock;
  logoutAll: jest.Mock;
  me: jest.Mock;
}

function makeService(): { service: AuthService; mocks: ServiceMocks } {
  const mocks: ServiceMocks = {
    register: jest.fn(),
    login: jest.fn(),
    refresh: jest.fn(),
    logout: jest.fn(),
    logoutAll: jest.fn(),
    me: jest.fn(),
  };
  return { service: mocks as unknown as AuthService, mocks };
}

describe('AuthController', () => {
  it('register forwards the dto and request context, returning the service result', async () => {
    const { service, mocks } = makeService();
    const controller = new AuthController(service);
    const ctx = makeContext();
    const dto = { email: 'a@b.com' } as RegisterRequestDto;
    mocks.register.mockResolvedValue({ ok: 'register' });

    const result = await controller.register(dto, reqWith(ctx));

    expect(mocks.register).toHaveBeenCalledWith(dto, ctx);
    expect(result).toEqual({ ok: 'register' });
  });

  it('login forwards the dto and request context', async () => {
    const { service, mocks } = makeService();
    const controller = new AuthController(service);
    const ctx = makeContext();
    const dto = { email: 'a@b.com', password: 'x' } as LoginRequestDto;
    mocks.login.mockResolvedValue({ ok: 'login' });

    const result = await controller.login(dto, reqWith(ctx));

    expect(mocks.login).toHaveBeenCalledWith(dto, ctx);
    expect(result).toEqual({ ok: 'login' });
  });

  it('refresh unwraps the refreshToken from the dto and forwards context', async () => {
    const { service, mocks } = makeService();
    const controller = new AuthController(service);
    const ctx = makeContext();
    const dto = { refreshToken: 'rt-123' } as TokenRequestDto;
    mocks.refresh.mockResolvedValue({ ok: 'refresh' });

    const result = await controller.refresh(dto, reqWith(ctx));

    expect(mocks.refresh).toHaveBeenCalledWith('rt-123', ctx);
    expect(result).toEqual({ ok: 'refresh' });
  });

  it('logout forwards only the refresh token (no context required)', async () => {
    const { service, mocks } = makeService();
    const controller = new AuthController(service);
    const dto = { refreshToken: 'rt-456' } as TokenRequestDto;
    mocks.logout.mockResolvedValue({ loggedOut: true });

    const result = await controller.logout(dto);

    expect(mocks.logout).toHaveBeenCalledWith('rt-456');
    expect(result).toEqual({ loggedOut: true });
  });

  it('logoutAll forwards the request context', async () => {
    const { service, mocks } = makeService();
    const controller = new AuthController(service);
    const ctx = makeContext({ principal: { userId: 'u1' } as AuthPrincipal });
    mocks.logoutAll.mockResolvedValue({ sessionsRevoked: 2 });

    const result = await controller.logoutAll(reqWith(ctx));

    expect(mocks.logoutAll).toHaveBeenCalledWith(ctx);
    expect(result).toEqual({ sessionsRevoked: 2 });
  });

  it('me forwards the principal user id', async () => {
    const { service, mocks } = makeService();
    const controller = new AuthController(service);
    const principal = { userId: 'u-99' } as AuthPrincipal;
    mocks.me.mockResolvedValue({ user: {}, profile: null });

    const result = await controller.me(principal);

    expect(mocks.me).toHaveBeenCalledWith('u-99');
    expect(result).toEqual({ user: {}, profile: null });
  });

  it('throws when the request context is missing on a context-dependent route', async () => {
    const { service } = makeService();
    const controller = new AuthController(service);
    const dto = { email: 'a@b.com' } as RegisterRequestDto;

    await expect(controller.register(dto, reqWith(undefined))).rejects.toThrow(
      'request context is missing',
    );
  });
});
