import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';
import { ApplicationError } from '../errors/application-error';
import { Role } from '../contracts/request-context';
import { IS_PUBLIC_ROUTE, ROLES_KEY } from '../decorators/auth.decorators';

/**
 * Role-based access control (Requirements 3.3.5, 3.3.9–3.3.11). Runs after the
 * AccessAuthGuard. When a route declares a role allowlist and the authenticated
 * role is absent, it returns 403 FORBIDDEN before any controller execution or
 * database mutation. Routes without a role allowlist allow any authenticated
 * active user.
 */
@Injectable()
export class RolesGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    if (context.getType() !== 'http') {
      return true;
    }
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_ROUTE, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) {
      return true;
    }
    const allowed = this.reflector.getAllAndOverride<Role[] | undefined>(ROLES_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (!allowed || allowed.length === 0) {
      return true;
    }
    const request = context.switchToHttp().getRequest<Request>();
    const principal = request.orbitContext?.principal;
    if (!principal || !allowed.includes(principal.role)) {
      throw new ApplicationError('FORBIDDEN', 'Operation not permitted');
    }
    return true;
  }
}
