/**
 * Auth-domain types mirrored from the backend contract
 * (src/auth/views/auth-response.ts, user-view.ts, request-context.ts).
 * Kept hand-written because the OpenAPI DTOs are `Record<string, never>`
 * (the backend does not project auth bodies into its schema).
 */

export type Role = "CUSTOMER" | "COURIER" | "ADMIN";

export interface UserView {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  phone: string;
  role: Role;
  isActive: boolean;
  lastLoginAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface AuthResponse {
  user: UserView;
  accessToken: string;
  refreshToken: string;
  tokenType: "Bearer";
  accessExpiresIn: number;
  refreshExpiresIn: number;
}

/** The landing route for each role after authentication (Requirement 1.4–1.6). */
export const ROLE_HOME: Record<Role, string> = {
  CUSTOMER: "/dashboard",
  COURIER: "/dashboard",
  ADMIN: "/dashboard",
};
