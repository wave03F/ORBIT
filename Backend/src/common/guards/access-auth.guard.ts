import { CanActivate, ExecutionContext, Inject, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';
import { ApplicationError } from '../errors/application-error';
import { isExternallyHttps } from '../http/forwarded-protocol';
import { AuthPrincipal, Role } from '../contracts/request-context';
import { APP_CONFIG, AppConfig } from '../../config/app-config';
import { PrismaService } from '../../persistence/prisma.service';
import { JwtService } from '../../auth/jwt/jwt.service';
import { IS_PUBLIC_ROUTE } from '../decorators/auth.decorators';

/**
 * Access authentication guard (Requirements 3.3.1â€“3.3.4, 3.3.15). Runs before
 * controller execution. Public routes bypass authentication. For protected
 * routes it:
 *   1. rejects credential-bearing HTTP requests in production (3.3.15),
 *   2. requires exactly one Bearer credential (3.3.3),
 *   3. verifies signature/issuer/audience/type/claims/time (3.3.2),
 *   4. loads the user and confirms active state, current role, and exact token
 *      version (3.3.2, 3.3.4),
 * attaching the validated principal to the request context.
 */
@Injectable()
export class AccessAuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    private readonly jwt: JwtService,
    private readonly prisma: PrismaService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    if (context.getType() !== 'http') {
      return true;
    }
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_ROUTE, [
      context.getHandler(),
      context.getClass(),
    ]);
    const request = context.switchToHttp().getRequest<Request>();

    if (isPublic) {
      return true;
    }

    this.rejectInsecureProductionCredential(request);

    const token = this.extractBearer(request);
    if (!token) {
      throw new ApplicationError('AUTHENTICATION_REQUIRED', 'Authentication required');
    }

    const claims = this.jwt.verifyAccessToken(token);
    if (!claims) {
      throw new ApplicationError('INVALID_TOKEN', 'Invalid or expired access token');
    }

    const user = await this.prisma.user.findUnique({
      where: { id: claims.sub },
      select: { id: true, role: true, isActive: true, tokenVersion: true },
    });
    if (
      !user ||
      !user.isActive ||
      user.role !== claims.role ||
      user.tokenVersion !== claims.tokenVersion
    ) {
      throw new ApplicationError('INVALID_TOKEN', 'Invalid or expired access token');
    }

    const principal: AuthPrincipal = {
      userId: user.id,
      role: user.role as Role,
      tokenVersion: user.tokenVersion,
      accessJti: claims.jti,
      expiresAtEpochSeconds: claims.exp,
    };
    if (request.orbitContext) {
      request.orbitContext = { ...request.orbitContext, principal };
    }
    return true;
  }

  /**
   * In production, a request carrying a Bearer credential observed over plain
   * HTTP is rejected before any credential processing (Requirement 3.3.15).
   */
  private rejectInsecureProductionCredential(request: Request): void {
    if (this.config.nodeEnv !== 'production') {
      return;
    }
    const hasBearer = typeof request.headers.authorization === 'string';
    if (hasBearer && !isExternallyHttps(request, this.config.trustProxy)) {
      throw new ApplicationError('AUTHENTICATION_REQUIRED', 'HTTPS is required');
    }
  }

  private extractBearer(request: Request): string | null {
    const header = request.headers.authorization;
    if (typeof header !== 'string') {
      return null;
    }
    const match = /^Bearer (.+)$/.exec(header);
    if (!match) {
      return null;
    }
    const token = match[1]?.trim();
    return token && token.length > 0 ? token : null;
  }
}
