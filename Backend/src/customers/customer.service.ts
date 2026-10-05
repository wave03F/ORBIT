import { Inject, Injectable } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { ApplicationError } from '../common/errors/application-error';
import { RequestContext } from '../common/contracts/request-context';
import { PaginatedResult } from '../common/contracts/envelope';
import { buildPaginationMeta } from '../common/pagination/pagination.util';
import { TRANSACTION_RUNNER } from '../common/contracts/transaction';
import type { TransactionRunner } from '../common/contracts/transaction';
import { assertDateRange } from '../common/dto/id-param.dto';
import { resolveListQuery } from '../common/dto/list-query.dto';
import { PrismaService } from '../persistence/prisma.service';
import { PrismaTransaction } from '../persistence/prisma-transaction.runner';
import { AuditWriter } from '../audit/audit.writer';
import { PASSWORD_HASHER } from '../auth/crypto/password-hasher.port';
import type { PasswordHasher } from '../auth/crypto/password-hasher.port';
import { normalizeEmail } from '../auth/crypto/email.util';
import { RegisterRequestDto } from '../auth/dto/register-request.dto';
import { CustomerView, toCustomerView } from '../auth/views/user-view';
import { CustomerListQueryDto, CustomerUpdateDto } from './dto/customer.dto';

/** Customer row with its related user, the exact shape Customer_View needs. */
const CUSTOMER_WITH_USER = { user: true } as const;

/**
 * Customer profiles and ADMIN customer administration (Requirements
 * 4.2.1–4.2.15). Admin creation issues zero authentication tokens and creates
 * no shipment-side records; every mutation appends one sanitized audit record
 * inside the same transaction.
 */
@Injectable()
export class CustomerService {
  constructor(
    @Inject(TRANSACTION_RUNNER)
    private readonly runner: TransactionRunner<PrismaTransaction>,
    @Inject(PASSWORD_HASHER) private readonly hasher: PasswordHasher,
    private readonly prisma: PrismaService,
    private readonly audit: AuditWriter,
  ) {}

  /** CUSTOMER self profile; performs no write (Requirement 4.2.1). */
  async getMine(userId: string): Promise<CustomerView> {
    const customer = await this.prisma.customer.findUnique({
      where: { userId },
      include: CUSTOMER_WITH_USER,
    });
    if (!customer) {
      throw new ApplicationError('RESOURCE_NOT_FOUND', 'Customer profile not found');
    }
    return toCustomerView(customer, customer.user);
  }

  /** CUSTOMER self update of companyName only (Requirement 4.2.2). */
  async updateMine(
    userId: string,
    dto: CustomerUpdateDto,
    ctx: RequestContext,
  ): Promise<CustomerView> {
    const existing = await this.prisma.customer.findUnique({ where: { userId } });
    if (!existing) {
      throw new ApplicationError('RESOURCE_NOT_FOUND', 'Customer profile not found');
    }
    return this.applyCompanyName(existing.id, dto, ctx, userId);
  }

  /**
   * ADMIN creates one active CUSTOMER user plus profile with a cost-12 hash and
   * zero tokens (Requirements 4.2.4–4.2.5, 4.2.14).
   */
  async createByAdmin(
    dto: RegisterRequestDto,
    ctx: RequestContext,
    actorUserId: string,
  ): Promise<CustomerView> {
    const email = normalizeEmail(dto.email);
    const passwordHash = await this.hasher.hash(dto.password);

    const committed = await this.runner.run<CustomerView>(async (tx) => {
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
          customer: { create: { companyName: dto.companyName ?? null } },
        },
        include: { customer: true },
      });
      const customer = user.customer;
      if (!customer) {
        throw new ApplicationError('INTERNAL_ERROR', 'Customer profile was not created');
      }
      await this.audit.append(tx, {
        actorUserId,
        action: 'customer.create',
        entityType: 'Customer',
        entityId: customer.id,
        requestId: ctx.requestId,
        ipAddress: ctx.sourceIp,
        userAgent: ctx.userAgent,
        afterState: { role: user.role, isActive: user.isActive },
      });
      return { value: toCustomerView(customer, user), realtime: [] };
    });

    return committed.value;
  }

  /** ADMIN paginated collection with intersected filters (Requirement 4.2.6–4.2.8). */
  async list(query: CustomerListQueryDto): Promise<PaginatedResult<CustomerView>> {
    assertDateRange(query.createdFrom, query.createdTo, 'createdFrom', 'createdTo');
    const { page, limit, sortOrder, skip, take } = resolveListQuery(query);
    const sortBy = query.sortBy ?? 'createdAt';

    const where: Prisma.CustomerWhereInput = {};
    const userWhere: Prisma.UserWhereInput = {};
    if (query.isActive !== undefined) {
      userWhere.isActive = query.isActive;
    }
    if (query.createdFrom || query.createdTo) {
      where.createdAt = {
        ...(query.createdFrom ? { gte: query.createdFrom } : {}),
        ...(query.createdTo ? { lte: query.createdTo } : {}),
      };
    }
    if (query.search) {
      const contains = { contains: query.search, mode: 'insensitive' as const };
      where.OR = [
        { companyName: contains },
        { user: { email: contains } },
        { user: { firstName: contains } },
        { user: { lastName: contains } },
        { user: { phone: contains } },
      ];
    }
    if (Object.keys(userWhere).length > 0) {
      where.user = { ...(where.user as Prisma.UserWhereInput), ...userWhere };
    }

    const orderBy = buildCustomerOrderBy(sortBy, sortOrder);
    const [total, rows] = await Promise.all([
      this.prisma.customer.count({ where }),
      this.prisma.customer.findMany({
        where,
        include: CUSTOMER_WITH_USER,
        orderBy,
        skip,
        take,
      }),
    ]);

    return new PaginatedResult(
      rows.map((row) => toCustomerView(row, row.user)),
      buildPaginationMeta(page, limit, total),
    );
  }

  /** ADMIN detail by canonical customer id; performs no write (4.2.9, 4.2.12). */
  async getById(customerId: string): Promise<CustomerView> {
    const customer = await this.prisma.customer.findUnique({
      where: { id: customerId },
      include: CUSTOMER_WITH_USER,
    });
    if (!customer) {
      throw new ApplicationError('RESOURCE_NOT_FOUND', 'Customer not found');
    }
    return toCustomerView(customer, customer.user);
  }

  /** ADMIN update of companyName only (Requirement 4.2.10). */
  async updateById(
    customerId: string,
    dto: CustomerUpdateDto,
    ctx: RequestContext,
    actorUserId: string,
  ): Promise<CustomerView> {
    const existing = await this.prisma.customer.findUnique({ where: { id: customerId } });
    if (!existing) {
      throw new ApplicationError('RESOURCE_NOT_FOUND', 'Customer not found');
    }
    return this.applyCompanyName(customerId, dto, ctx, actorUserId);
  }

  private async applyCompanyName(
    customerId: string,
    dto: CustomerUpdateDto,
    ctx: RequestContext,
    actorUserId: string,
  ): Promise<CustomerView> {
    const committed = await this.runner.run<CustomerView>(async (tx) => {
      const before = await tx.customer.findUnique({ where: { id: customerId } });
      if (!before) {
        throw new ApplicationError('RESOURCE_NOT_FOUND', 'Customer not found');
      }
      const updated = await tx.customer.update({
        where: { id: customerId },
        data: { companyName: dto.companyName },
        include: CUSTOMER_WITH_USER,
      });
      await this.audit.append(tx, {
        actorUserId,
        action: 'customer.update',
        entityType: 'Customer',
        entityId: customerId,
        requestId: ctx.requestId,
        ipAddress: ctx.sourceIp,
        userAgent: ctx.userAgent,
        beforeState: { companyName: before.companyName },
        afterState: { companyName: updated.companyName },
      });
      return { value: toCustomerView(updated, updated.user), realtime: [] };
    });
    return committed.value;
  }
}

/**
 * Deterministic ordering: the allowed primary field followed by customer id in
 * the same direction (Requirement 4.2.8, 1.3.11).
 */
function buildCustomerOrderBy(
  sortBy: string,
  order: 'asc' | 'desc',
): Prisma.CustomerOrderByWithRelationInput[] {
  switch (sortBy) {
    case 'email':
      return [{ user: { email: order } }, { id: order }];
    case 'firstName':
      return [{ user: { firstName: order } }, { id: order }];
    case 'companyName':
      return [{ companyName: order }, { id: order }];
    default:
      return [{ createdAt: order }, { id: order }];
  }
}
