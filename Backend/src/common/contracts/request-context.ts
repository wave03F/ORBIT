export type Role = 'CUSTOMER' | 'COURIER' | 'ADMIN';

/** Validated access-token principal attached to an authenticated request. */
export interface AuthPrincipal {
  userId: string;
  role: Role;
  tokenVersion: number;
  accessJti: string;
  expiresAtEpochSeconds: number;
}

/** Per-request immutable context established at the boundary. */
export interface RequestContext {
  requestId: string;
  receivedAt: Date;
  method: string;
  path: string;
  sourceIp: string;
  userAgent: string | null;
  principal: AuthPrincipal | null;
}
