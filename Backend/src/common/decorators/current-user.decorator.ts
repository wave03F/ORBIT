import { createParamDecorator, ExecutionContext } from '@nestjs/common';
import type { Request } from 'express';
import { AuthPrincipal } from '../contracts/request-context';

/**
 * Injects the validated AuthPrincipal established by the AccessAuthGuard. The
 * guard guarantees presence for every protected route, so handlers receive a
 * non-null principal.
 */
export const CurrentUser = createParamDecorator(
  (_data: unknown, context: ExecutionContext): AuthPrincipal => {
    const request = context.switchToHttp().getRequest<Request>();
    const principal = request.orbitContext?.principal;
    if (!principal) {
      throw new Error('CurrentUser used on a route without authentication');
    }
    return principal;
  },
);
