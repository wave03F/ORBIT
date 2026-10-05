import { Inject, Injectable } from '@nestjs/common';
import { CLOCK } from '../common/ports/clock.port';
import type { Clock } from '../common/ports/clock.port';
import { UUID_SOURCE } from '../common/ports/uuid.port';
import type { UuidSource } from '../common/ports/uuid.port';
import { ApplicationError } from '../common/errors/application-error';
import { RequestContext } from '../common/contracts/request-context';
import { TRANSACTION_RUNNER } from '../common/contracts/transaction';
import type { CommitPlan, TransactionRunner } from '../common/contracts/transaction';
import { APP_CONFIG, AppConfig } from '../config/app-config';
import { PrismaService } from '../persistence/prisma.service';
import { PrismaTransaction } from '../persistence/prisma-transaction.runner';
import { AuditWriter } from '../audit/audit.writer';
import { PASSWORD_HASHER } from './crypto/password-hasher.port';
import type { PasswordHasher } from './crypto/password-hasher.port';
import { normalizeEmail } from './crypto/email.util';
import { hashRefreshToken } from './crypto/refresh-token-hash.util';
import { JwtService } from './jwt/jwt.service';
import { IssueContext, RefreshTokenService } from './refresh-token.service';
import { LoginFailureLimiter } from './login-failure.limiter';
import { RegisterRequestDto } from './dto/register-request.dto';
import { LoginRequestDto } from './dto/login-request.dto';
import { AuthResponse, buildAuthResponse } from './views/auth-response';
import {
  CustomerView,
  CourierView,
  toCourierView,
  toCustomerView,
  toUserView,
  UserRecordLike,
  UserView,
} from './views/user-view';

/** Single public message for every invalid-credential condition (3.1.8). */
const INVALID_CREDENTIALS_MESSAGE = 'Invalid email or password';
const INVALID_REFRESH_MESSAGE = 'Invalid refresh token';

export interface MeResponse {
  readonly user: UserView;
  readonly profile: CustomerView | CourierView | null;
}

/** Internal carrier for a committed session: the user plus its token version. */
interface SessionResult {
  readonly user: UserRecordLike;
  readonly tokenVersion: number;
  readonly refreshPlaintext: string;
}

@Injectable()
export class AuthService {
  constructor(
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    @Inject(CLOCK) private readonly clock: Clock,
    @Inject(UUID_SOURCE) private readonly uuid: UuidSource,
    @Inject(TRANSACTION_RUNNER)
    private readonly runner: TransactionRunner<PrismaTransaction>,
    @Inject(PASSWORD_HASHER) private readonly hasher: PasswordHasher,
    private readonly prisma: PrismaService,
    private readonly jwt: JwtService,
    private readonly refreshTokens: RefreshTokenService,
    private readonly loginLimiter: LoginFailureLimiter,
    private readonly audit: AuditWriter,
  ) {}

  private issueContext(ctx: RequestContext): IssueContext {
    return { createdByIp: ctx.sourceIp, userAgent: ctx.userAgent };
  }

  /** Register one CUSTOMER with profile, refresh family, and audit atomically. */
  async register(dto: RegisterRequestDto, ctx: RequestContext): Promise<AuthResponse> {
    const email = normalizeEmail(dto.email);
    const passwordHash = await this.hasher.hash(dto.password);

    const committed = await this.runner.run<SessionResult>(async (tx) => {
      const user = await tx.user.create({
        data: {
          email,
          passwordHash,
          firstName: dto.firstName,
          lastName: dto.lastName,
          phone: dto.phone,
          role: 'CUSTOMER',
          isActive: true,
          tokenVersion: 0,
          customer: {
            create: { companyName: dto.companyName ?? null },
          },
        },
      });

      const issued = await this.refreshTokens.issueNewFamily(tx, user.id, this.issueContext(ctx));

      await this.audit.append(tx, {
        actorUserId: user.id,
        action: 'auth.register',
        entityType: 'User',
        entityId: user.id,
        requestId: ctx.requestId,
        ipAddress: ctx.sourceIp,
        userAgent: ctx.userAgent,
        afterState: { role: user.role, isActive: user.isActive },
      });

      const plan: CommitPlan<SessionResult> = {
        value: { user, tokenVersion: user.tokenVersion, refreshPlaintext: issued.plaintext },
        realtime: [],
      };
      return plan;
    });

    return this.toAuthResponse(committed.value);
  }

  /** Verify credentials with failed-attempt admission, then issue a session. */
  async login(dto: LoginRequestDto, ctx: RequestContext): Promise<AuthResponse> {
    const email = normalizeEmail(dto.email);

    // Admission check before any password work (Requirement 3.1.10).
    const admission = this.loginLimiter.check(email, ctx.sourceIp);
    if (!admission.admitted) {
      throw new ApplicationError('RATE_LIMITED', 'Too many failed login attempts', {
        retryAfterSeconds: admission.retryAfterSeconds,
      });
    }

    const user = await this.prisma.user.findUnique({ where: { email } });

    // Unknown email: run dummy hash to equalize timing, then fail (3.1.8).
    if (!user) {
      await this.hasher.verifyDummy(dto.password);
      this.loginLimiter.recordFailure(email, ctx.sourceIp);
      throw this.invalidCredentials();
    }

    const passwordMatches = await this.hasher.verify(dto.password, user.passwordHash);
    if (!passwordMatches || !user.isActive) {
      this.loginLimiter.recordFailure(email, ctx.sourceIp);
      throw this.invalidCredentials();
    }

    const committed = await this.runner.run<SessionResult>(async (tx) => {
      const updated = await tx.user.update({
        where: { id: user.id },
        data: { lastLoginAt: this.clock.now() },
      });
      const issued = await this.refreshTokens.issueNewFamily(tx, user.id, this.issueContext(ctx));
      await this.audit.append(tx, {
        actorUserId: user.id,
        action: 'auth.login',
        entityType: 'User',
        entityId: user.id,
        requestId: ctx.requestId,
        ipAddress: ctx.sourceIp,
        userAgent: ctx.userAgent,
      });
      const plan: CommitPlan<SessionResult> = {
        value: {
          user: updated,
          tokenVersion: updated.tokenVersion,
          refreshPlaintext: issued.plaintext,
        },
        realtime: [],
      };
      return plan;
    });

    // Clear the failed-attempt count only after a committed success (3.1.12).
    this.loginLimiter.clear(email, ctx.sourceIp);

    return this.toAuthResponse(committed.value);
  }

  /** Return the authenticated user plus a role-appropriate profile (3.1.13). */
  async me(userId: string): Promise<MeResponse> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      include: { customer: true, courier: true },
    });
    if (!user) {
      // The guard already validated an active user; absence here is unexpected.
      throw new ApplicationError('AUTHENTICATION_REQUIRED', 'Authentication required');
    }
    const userView = toUserView(user);
    if (user.role === 'CUSTOMER' && user.customer) {
      return { user: userView, profile: toCustomerView(user.customer, user) };
    }
    if (user.role === 'COURIER' && user.courier) {
      return { user: userView, profile: toCourierView(user.courier, user) };
    }
    return { user: userView, profile: null };
  }

  /**
   * Rotate a presented refresh token. Enforces full claim/record consistency,
   * detects reuse of revoked tokens, and returns a new session only after the
   * rotation transaction commits (Requirements 3.2.6–3.2.11).
   */
  async refresh(refreshToken: string, ctx: RequestContext): Promise<AuthResponse> {
    const claims = this.jwt.verifyRefreshToken(refreshToken);
    if (!claims) {
      throw this.invalidRefresh();
    }
    const tokenHash = hashRefreshToken(refreshToken);
    const record = await this.prisma.refreshToken.findUnique({ where: { tokenHash } });

    // Unmatched hash, or claims inconsistent with the record (3.2.10).
    if (
      !record ||
      record.jti !== claims.jti ||
      record.userId !== claims.sub ||
      record.familyId !== claims.familyId
    ) {
      throw this.invalidRefresh();
    }

    // Reuse of an already-revoked token: revoke the family (3.2.11).
    if (record.revokedAt !== null) {
      await this.handleReuse(record.id, record.familyId, ctx);
      throw this.invalidRefresh();
    }

    const user = await this.prisma.user.findUnique({ where: { id: record.userId } });
    if (!user || !user.isActive) {
      throw this.invalidRefresh();
    }

    const committed = await this.runner.run<SessionResult | null>(async (tx) => {
      const replacement = await this.refreshTokens.rotate(
        tx,
        record.id,
        record.userId,
        record.familyId,
        this.issueContext(ctx),
      );
      if (!replacement) {
        // A concurrent request won the rotation; this request loses (3.2.8).
        return { value: null, realtime: [] };
      }
      return {
        value: { user, tokenVersion: user.tokenVersion, refreshPlaintext: replacement.plaintext },
        realtime: [],
      };
    });

    if (committed.value === null) {
      // Losing concurrent request: evaluate reuse now that the winner committed.
      await this.handleReuse(record.id, record.familyId, ctx);
      throw this.invalidRefresh();
    }

    return this.toAuthResponse(committed.value);
  }

  /** Idempotent single-token logout; always reports success (3.2.12–3.2.13). */
  async logout(refreshToken: string): Promise<{ loggedOut: true }> {
    const claims = this.jwt.verifyRefreshToken(refreshToken);
    if (!claims) {
      return { loggedOut: true };
    }
    const tokenHash = hashRefreshToken(refreshToken);
    const record = await this.prisma.refreshToken.findUnique({ where: { tokenHash } });
    if (
      record &&
      record.revokedAt === null &&
      record.jti === claims.jti &&
      record.userId === claims.sub &&
      record.familyId === claims.familyId
    ) {
      await this.runner.run<null>(async (tx) => {
        await this.refreshTokens.revokeOne(tx, record.id);
        return { value: null, realtime: [] };
      });
    }
    return { loggedOut: true };
  }

  /** Increment token version, revoke all active tokens, audit (3.2.14). */
  async logoutAll(ctx: RequestContext): Promise<{ sessionsRevoked: number }> {
    const principal = ctx.principal;
    if (!principal) {
      throw new ApplicationError('AUTHENTICATION_REQUIRED', 'Authentication required');
    }
    const userId = principal.userId;
    const committed = await this.runner.run<{ sessionsRevoked: number }>(async (tx) => {
      await tx.user.update({
        where: { id: userId },
        data: { tokenVersion: { increment: 1 } },
      });
      const revoked = await this.refreshTokens.revokeAllForUser(tx, userId);
      await this.audit.append(tx, {
        actorUserId: userId,
        action: 'auth.logout_all',
        entityType: 'User',
        entityId: userId,
        requestId: ctx.requestId,
        ipAddress: ctx.sourceIp,
        userAgent: ctx.userAgent,
        afterState: { sessionsRevoked: revoked },
      });
      return { value: { sessionsRevoked: revoked }, realtime: [] };
    });
    return committed.value;
  }

  private async handleReuse(
    presentedRecordId: string,
    familyId: string,
    ctx: RequestContext,
  ): Promise<void> {
    await this.runner.run<null>(async (tx) => {
      const revoked = await this.refreshTokens.detectReuse(tx, presentedRecordId, familyId);
      await this.audit.append(tx, {
        actorUserId: null,
        action: 'auth.refresh_reuse_detected',
        entityType: 'RefreshFamily',
        entityId: familyId,
        requestId: ctx.requestId,
        ipAddress: ctx.sourceIp,
        userAgent: ctx.userAgent,
        afterState: { severity: 'high', familyRevokedCount: revoked },
      });
      return { value: null, realtime: [] };
    });
  }

  private toAuthResponse(result: SessionResult): AuthResponse {
    const accessJti = this.uuid.v4();
    const access = this.jwt.signAccessToken({
      userId: result.user.id,
      role: result.user.role,
      jti: accessJti,
      tokenVersion: result.tokenVersion,
    });
    return buildAuthResponse({
      user: toUserView(result.user),
      accessToken: access.token,
      refreshToken: result.refreshPlaintext,
      accessExpiresIn: this.config.jwt.accessTtlSeconds,
      refreshExpiresIn: this.config.jwt.refreshTtlSeconds,
    });
  }

  private invalidCredentials(): ApplicationError {
    return new ApplicationError('INVALID_CREDENTIALS', INVALID_CREDENTIALS_MESSAGE);
  }

  private invalidRefresh(): ApplicationError {
    return new ApplicationError('INVALID_REFRESH_TOKEN', INVALID_REFRESH_MESSAGE);
  }
}
