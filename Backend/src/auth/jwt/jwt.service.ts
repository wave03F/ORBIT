import { Inject, Injectable } from '@nestjs/common';
import { APP_CONFIG, AppConfig } from '../../config/app-config';
import { CLOCK } from '../../common/ports/clock.port';
import type { Clock } from '../../common/ports/clock.port';
import { Role } from '../../common/contracts/request-context';
import { decodeAndVerifyJwt, encodeJwt, JwtVerificationError } from './jwt-codec';
import {
  AccessTokenClaims,
  AccessTokenInput,
  JWT_AUDIENCE,
  JWT_ISSUER,
  JWT_TIME_TOLERANCE_SECONDS,
  RefreshTokenClaims,
  RefreshTokenInput,
} from './jwt.types';

const VALID_ROLES: ReadonlySet<string> = new Set<Role>(['CUSTOMER', 'COURIER', 'ADMIN']);

/** A signed token together with its exact issued/expiry epoch seconds. */
export interface SignedToken {
  readonly token: string;
  readonly issuedAtEpochSeconds: number;
  readonly expiresAtEpochSeconds: number;
}

/**
 * Signs and verifies access and refresh JWTs with separate secrets, fixed
 * issuer/audience, exact claim sets, and a symmetric 30-second time tolerance
 * (Requirements 3.2.1–3.2.4, 3.2.15). Verification never throws for a bad
 * token: callers receive null and translate to the appropriate stable code.
 */
@Injectable()
export class JwtService {
  constructor(
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  private nowSeconds(): number {
    return Math.floor(this.clock.now().getTime() / 1000);
  }

  signAccessToken(input: AccessTokenInput): SignedToken {
    const iat = this.nowSeconds();
    const exp = iat + this.config.jwt.accessTtlSeconds;
    const claims = {
      sub: input.userId,
      role: input.role,
      type: 'access',
      jti: input.jti,
      tokenVersion: input.tokenVersion,
      iat,
      exp,
      iss: JWT_ISSUER,
      aud: JWT_AUDIENCE,
    };
    const token = encodeJwt(claims, this.config.jwt.accessSecret.reveal());
    return { token, issuedAtEpochSeconds: iat, expiresAtEpochSeconds: exp };
  }

  signRefreshToken(input: RefreshTokenInput): SignedToken {
    const iat = this.nowSeconds();
    const exp = iat + this.config.jwt.refreshTtlSeconds;
    const claims = {
      sub: input.userId,
      type: 'refresh',
      jti: input.jti,
      familyId: input.familyId,
      iat,
      exp,
      iss: JWT_ISSUER,
      aud: JWT_AUDIENCE,
    };
    const token = encodeJwt(claims, this.config.jwt.refreshSecret.reveal());
    return { token, issuedAtEpochSeconds: iat, expiresAtEpochSeconds: exp };
  }

  /** Verify an access token; returns null for any invalid/malformed token. */
  verifyAccessToken(token: string): AccessTokenClaims | null {
    const payload = this.safeDecode(token, this.config.jwt.accessSecret.reveal());
    if (!payload) {
      return null;
    }
    if (!this.commonClaimsValid(payload) || payload.type !== 'access') {
      return null;
    }
    const role = payload.role;
    const tokenVersion = payload.tokenVersion;
    if (typeof role !== 'string' || !VALID_ROLES.has(role)) {
      return null;
    }
    if (!Number.isInteger(tokenVersion) || (tokenVersion as number) < 0) {
      return null;
    }
    return {
      sub: payload.sub as string,
      role: role as Role,
      type: 'access',
      jti: payload.jti as string,
      tokenVersion: tokenVersion as number,
      iat: payload.iat as number,
      exp: payload.exp as number,
      iss: payload.iss as string,
      aud: payload.aud as string,
    };
  }

  /** Verify a refresh token; returns null for any invalid/malformed token. */
  verifyRefreshToken(token: string): RefreshTokenClaims | null {
    const payload = this.safeDecode(token, this.config.jwt.refreshSecret.reveal());
    if (!payload) {
      return null;
    }
    if (!this.commonClaimsValid(payload) || payload.type !== 'refresh') {
      return null;
    }
    if (typeof payload.familyId !== 'string' || !isUuid(payload.familyId)) {
      return null;
    }
    return {
      sub: payload.sub as string,
      type: 'refresh',
      jti: payload.jti as string,
      familyId: payload.familyId as string,
      iat: payload.iat as number,
      exp: payload.exp as number,
      iss: payload.iss as string,
      aud: payload.aud as string,
    };
  }

  private safeDecode(token: string, secret: string): Record<string, unknown> | null {
    if (typeof token !== 'string' || token.length === 0) {
      return null;
    }
    try {
      return decodeAndVerifyJwt(token, secret);
    } catch (error) {
      if (error instanceof JwtVerificationError) {
        return null;
      }
      return null;
    }
  }

  /**
   * Validate issuer, audience, required scalar claims, and time window with the
   * symmetric 30-second tolerance (Requirement 3.2.15): accept iff
   * now >= iat - 30 and now < exp + 30.
   */
  private commonClaimsValid(payload: Record<string, unknown>): boolean {
    if (payload.iss !== JWT_ISSUER || payload.aud !== JWT_AUDIENCE) {
      return false;
    }
    if (typeof payload.sub !== 'string' || !isUuid(payload.sub)) {
      return false;
    }
    if (typeof payload.jti !== 'string' || !isUuid(payload.jti)) {
      return false;
    }
    const { iat, exp } = payload;
    if (!Number.isInteger(iat) || !Number.isInteger(exp)) {
      return false;
    }
    const now = this.nowSeconds();
    if (now < (iat as number) - JWT_TIME_TOLERANCE_SECONDS) {
      return false;
    }
    if (now >= (exp as number) + JWT_TIME_TOLERANCE_SECONDS) {
      return false;
    }
    return true;
  }
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function isUuid(value: string): boolean {
  return UUID_RE.test(value);
}
