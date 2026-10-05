import { SetMetadata } from '@nestjs/common';
import { Role } from '../contracts/request-context';

/** Metadata key marking a route as not requiring authentication. */
export const IS_PUBLIC_ROUTE = 'orbit:isPublicRoute';

/**
 * Marks a controller or handler as public (no Bearer credential required):
 * registration, login, refresh, logout, public tracking, health, and Swagger
 * (Requirement 3.3.1).
 */
export const PublicRoute = (): MethodDecorator & ClassDecorator =>
  SetMetadata(IS_PUBLIC_ROUTE, true);

/** Metadata key carrying the allowed role list for a route. */
export const ROLES_KEY = 'orbit:roles';

/**
 * Restricts a route to the listed roles (Requirement 3.3.5, 3.3.9–3.3.11).
 * Absence of this metadata means any authenticated active user is allowed.
 */
export const Roles = (...roles: Role[]): MethodDecorator & ClassDecorator =>
  SetMetadata(ROLES_KEY, roles);
