import { UserView } from './user-view';

/**
 * Auth_Response data (glossary). `user` excludes credential and token-storage
 * fields; token durations echo the configured TTLs (Requirement 3.2.4).
 */
export interface AuthResponse {
  readonly user: UserView;
  readonly accessToken: string;
  readonly refreshToken: string;
  readonly tokenType: 'Bearer';
  readonly accessExpiresIn: number;
  readonly refreshExpiresIn: number;
}

export function buildAuthResponse(params: {
  user: UserView;
  accessToken: string;
  refreshToken: string;
  accessExpiresIn: number;
  refreshExpiresIn: number;
}): AuthResponse {
  return {
    user: params.user,
    accessToken: params.accessToken,
    refreshToken: params.refreshToken,
    tokenType: 'Bearer',
    accessExpiresIn: params.accessExpiresIn,
    refreshExpiresIn: params.refreshExpiresIn,
  };
}
