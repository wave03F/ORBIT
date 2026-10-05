import { Injectable } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { ApplicationError } from '../common/errors/application-error';
import { PaginatedResult } from '../common/contracts/envelope';
import { buildPaginationMeta } from '../common/pagination/pagination.util';
import { resolveListQuery } from '../common/dto/list-query.dto';
import { PrismaService } from '../persistence/prisma.service';
import {
  CourierView,
  CustomerView,
  toCourierView,
  toCustomerView,
  toUserView,
  UserView,
} from '../auth/views/user-view';
import { AUDIT_ITEM_SELECT, AuditItemView, toAuditItemView } from '../audit/audit-item.view';
import { AdminUserListQueryDto, AuditLogQueryDto } from './dto/admin.dto';

export interface AdminUserDetail {
  readonly user: UserView;
  readonly customer: CustomerView | null;
  readonly courier: CourierView | null;
}

/**
 * ADMIN-only operational reads (Requirements 9.1.1–9.1.12, 9.1.17). Every read
 * executes zero database writes, and the audit projection excludes ipAddress
 * and userAgent along with secrets and complete PII.
 */
@Injectable()
export class AdminQueryService {
  constructor(private readonly prisma: PrismaService) {}

  /** Paginated User_View collection with intersected filters (9.1.1–9.1.3). */
  async listUsers(query: AdminUserListQueryDto): Promise<PaginatedResult<UserView>> {
    const createdFrom = parseInstant(query.createdFrom, 'createdFrom');
    const createdTo = parseInstant(query.createdTo, 'createdTo');
    assertRange(createdFrom, createdTo, 'createdFrom', 'createdTo');

    const { page, limit, sortOrder, skip, take } = resolveListQuery(query);
    const sortBy = query.sortBy ?? 'createdAt';

    const where: Prisma.UserWhereInput = {};
    if (query.role !== undefined) {
      where.role = query.role;
    }
    if (query.isActive !== undefined) {
      where.isActive = query.isActive;
    }
    if (createdFrom || createdTo) {
      where.createdAt = {
        ...(createdFrom ? { gte: createdFrom } : {}),
        ...(createdTo ? { lte: createdTo } : {}),
      };
    }
    if (query.search) {
      const contains = { contains: query.search, mode: 'insensitive' as const };
      where.OR = [
        { email: contains },
        { firstName: contains },
        { lastName: contains },
        { phone: contains },
      ];
    }

    const orderBy: Prisma.UserOrderByWithRelationInput[] = [
      { [sortBy]: sortOrder } as Prisma.UserOrderByWithRelationInput,
      { id: sortOrder },
    ];

    const [total, rows] = await Promise.all([
      this.prisma.user.count({ where }),
      this.prisma.user.findMany({ where, orderBy, skip, take }),
    ]);

    return new PaginatedResult(rows.map(toUserView), buildPaginationMeta(page, limit, total));
  }

  /** User detail plus the related profile when present (9.1.5, 9.1.7). */
  async getUser(userId: string): Promise<AdminUserDetail> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      include: { customer: true, courier: true },
    });
    if (!user) {
      throw new ApplicationError('RESOURCE_NOT_FOUND', 'User not found');
    }
    return {
      user: toUserView(user),
      customer: user.customer ? toCustomerView(user.customer, user) : null,
      courier: user.courier ? toCourierView(user.courier, user) : null,
    };
  }

  /** Paginated sanitized audit items (9.1.8–9.1.12). */
  async listAuditLogs(query: AuditLogQueryDto): Promise<PaginatedResult<AuditItemView>> {
    const createdFrom = parseInstant(query.createdFrom, 'createdFrom');
    const createdTo = parseInstant(query.createdTo, 'createdTo');
    assertRange(createdFrom, createdTo, 'createdFrom', 'createdTo');

    const { page, limit, sortOrder, skip, take } = resolveListQuery(query);
    const sortBy = query.sortBy ?? 'createdAt';

    const where: Prisma.AuditWhereInput = {};
    if (query.actorUserId !== undefined) where.actorUserId = query.actorUserId;
    if (query.action !== undefined) where.action = query.action;
    if (query.entityType !== undefined) where.entityType = query.entityType;
    if (query.entityId !== undefined) where.entityId = query.entityId;
    if (query.requestId !== undefined) where.requestId = query.requestId;
    if (createdFrom || createdTo) {
      where.createdAt = {
        ...(createdFrom ? { gte: createdFrom } : {}),
        ...(createdTo ? { lte: createdTo } : {}),
      };
    }

    const orderBy: Prisma.AuditOrderByWithRelationInput[] = [
      { [sortBy]: sortOrder } as Prisma.AuditOrderByWithRelationInput,
      { id: sortOrder },
    ];

    const [total, rows] = await Promise.all([
      this.prisma.audit.count({ where }),
      this.prisma.audit.findMany({ where, orderBy, skip, take, select: AUDIT_ITEM_SELECT }),
    ]);

    return new PaginatedResult(rows.map(toAuditItemView), buildPaginationMeta(page, limit, total));
  }
}

function parseInstant(value: string | undefined, field: string): Date | undefined {
  if (value === undefined) {
    return undefined;
  }
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) {
    throw new ApplicationError('VALIDATION_ERROR', 'Invalid timestamp', {
      details: [{ field, message: 'must be an RFC 3339 timestamp' }],
    });
  }
  return parsed;
}

function assertRange(
  from: Date | undefined,
  to: Date | undefined,
  fromField: string,
  toField: string,
): void {
  if (from && to && from.getTime() > to.getTime()) {
    throw new ApplicationError('VALIDATION_ERROR', 'Invalid date range', {
      details: [{ field: fromField, message: `must not be later than ${toField}` }],
    });
  }
}
