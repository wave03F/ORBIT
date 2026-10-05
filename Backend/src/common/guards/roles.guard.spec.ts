import type { ExecutionContext } from '@nestjs/common';
import type { Reflector } from '@nestjs/core';
import { RolesGuard } from './roles.guard';
import { ApplicationError } from '../errors/application-error';
import type { Role } from '../contracts/request-context';

function context(role: Role | null): ExecutionContext {
  const request = role
    ? { orbitContext: { principal: { role } } }
    : { orbitContext: { principal: null } };
  return {
    getType: () => 'http',
    getHandler: () => function handler() {},
    getClass: () => class Controller {},
    switchToHttp: () => ({ getRequest: () => request }),
  } as unknown as ExecutionContext;
}

function reflector(values: [boolean | undefined, Role[] | undefined]): Reflector {
  let call = 0;
  return {
    getAllAndOverride: () => values[call++] as never,
  } as unknown as Reflector;
}

describe('RolesGuard', () => {
  it('bypasses public routes', () => {
    expect(new RolesGuard(reflector([true, undefined])).canActivate(context(null))).toBe(true);
  });

  it('allows authenticated routes without a role allowlist', () => {
    expect(new RolesGuard(reflector([false, undefined])).canActivate(context('CUSTOMER'))).toBe(
      true,
    );
  });

  it('allows a role in the declared allowlist', () => {
    expect(new RolesGuard(reflector([false, ['ADMIN']])).canActivate(context('ADMIN'))).toBe(true);
  });

  it('returns FORBIDDEN when the role is absent from the allowlist', () => {
    try {
      new RolesGuard(reflector([false, ['ADMIN']])).canActivate(context('CUSTOMER'));
      throw new Error('expected RolesGuard to reject');
    } catch (error) {
      expect(error).toBeInstanceOf(ApplicationError);
      expect((error as ApplicationError).code).toBe('FORBIDDEN');
    }
  });
});
