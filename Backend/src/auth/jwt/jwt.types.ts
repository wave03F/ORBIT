import { Role } from '../../common/contracts/request-context';

/** Fixed issuer and audience applied to both token types (Requirement 3.2.1). */
export const JWT_ISSUER = 'orbit-backend';
export const JWT_AUDIENCE = 'orbit-api';

/** Clock-skew tolerance applied to iat/exp validation (Requirement 3.2.15). */
export const JWT_TIME_TOLERANCE_SECONDS = 30;

export type TokenType = 'access' | 'refresh';

/** Decoded, validated access-token claims (Requirement 3.2.2). */
export interface AccessTokenClaims {
  readonly sub: string;
  readonly role: Role;
  readonly type: 'access';
  readonly jti: string;
  readonly tokenVersion: number;
  readonly iat: number;
  readonly exp: number;
  readonly iss: string;
  readonly aud: string;
}

/** Decoded, validated refresh-token claims (Requirement 3.2.3). */
export interface RefreshTokenClaims {
  readonly sub: string;
  readonly type: 'refresh';
  readonly jti: string;
  readonly familyId: string;
  readonly iat: number;
  readonly exp: number;
  readonly iss: string;
  readonly aud: string;
}

/** Inputs required to mint an access token. */
export interface AccessTokenInput {
  readonly userId: string;
  readonly role: Role;
  readonly jti: string;
  readonly tokenVersion: number;
}

/** Inputs required to mint a refresh token. */
export interface RefreshTokenInput {
  readonly userId: string;
  readonly jti: string;
  readonly familyId: string;
}
