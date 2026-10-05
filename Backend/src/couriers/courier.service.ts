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
import { CourierView, toCourierView } from '../auth/views/user-view';
import {
  CourierAvailabilityDto,
  CourierCreateRequestDto,
  CourierListQueryDto,
  CourierUpdateRequestDto,
} from './dto/courier.dto';

const COURIER_WITH_USER = { user: true } as const;

/**
 * Courier profiles, availability, and ADMIN courier administration
 * (Requirements 4.3.1–4.3.15, 4.3.24). Couriers may change only their own
 * availability; employee code, vehicle data, role, activity, email, and token
 * version are never mutable through a COURIER-authorized operation.
 */
@Injectable()
export class CourierService {
  constructor(
    @Inject(TRANSACTION_RUNNER)
    private readonly runner: TransactionRunner<PrismaTransaction>,
    @Inject(PASSWORD_HASHER) private readonly hasher: PasswordHasher,
    private readonly prisma: PrismaService,
    private readonly audit: AuditWriter,
  ) {}

  /** ADMIN creates an active COURIER with isAvailable true and zero tokens. */
  async createByAdmin(
    dto: CourierCreateRequestDto,
    ctx: RequestContext,
    actorUserId: string,
  ): Promise<CourierView> {
    const email = normalizeEmail(dto.email);
    const passwordHash = await this.hasher.hash(dto.password);

    const committed = await this.runner.run<CourierView>(async (tx) => {
      const user = await tx.user.create({
        data: {
          email,
          passwordHash,
          firstName: dto.firstName,
          lastName: dto.lastName,
          phone: dto.phone,
          role: 'COURIER',
          isActive: true,
          tokenVersion: 0,
          courier: {
            create: {
              employeeCode: dto.employeeCode,
              vehicleType: dto.vehicleType,
              vehiclePlate: dto.vehiclePlate ?? null,
              isAvailable: true,
            },
          },
        },
        include: { courier: true },
      });
      const courier = user.courier;
      if (!courier) {
        throw new ApplicationError('INTERNAL_ERROR', 'Courier profile was not created');
      }
      await this.audit.append(tx, {
        actorUserId,
        action: 'courier.create',
        entityType: 'Courier',
        entityId: courier.id,
        requestId: ctx.requestId,
        ipAddress: ctx.sourceIp,
        userAgent: ctx.userAgent,
        afterState: {
          employeeCode: courier.employeeCode,
          vehicleType: courier.vehicleType,
          isAvailable: courier.isAvailable,
        },
      });
      return { value: toCourierView(courier, user), realtime: [] };
    });

    return committed.value;
  }

  /** COURIER self profile; performs no write (Requirement 4.3.4). */
  async getMine(userId: string): Promise<CourierView> {
    const courier = await this.prisma.courier.findUnique({
      where: { userId },
      include: COURIER_WITH_USER,
    });
    if (!courier) {
      throw new ApplicationError('RESOURCE_NOT_FOUND', 'Courier profile not found');
    }
    return toCourierView(courier, courier.user);
  }

  /**
   * COURIER availability toggle. Active assignments, shipment current courier,
   * and shipment status are preserved (Requirement 4.3.7).
   */
  async setAvailability(
    userId: string,
    dto: CourierAvailabilityDto,
    ctx: RequestContext,
  ): Promise<CourierView> {
    const existing = await this.prisma.courier.findUnique({ where: { userId } });
    if (!existing) {
      throw new ApplicationError('RESOURCE_NOT_FOUND', 'Courier profile not found');
    }

    const committed = await this.runner.run<CourierView>(async (tx) => {
      const updated = await tx.courier.update({
        where: { id: existing.id },
        data: { isAvailable: dto.isAvailable },
        include: COURIER_WITH_USER,
      });
      await this.audit.append(tx, {
        actorUserId: userId,
        action: 'courier.availability_change',
        entityType: 'Courier',
        entityId: existing.id,
        requestId: ctx.requestId,
        ipAddress: ctx.sourceIp,
        userAgent: ctx.userAgent,
        beforeState: { isAvailable: existing.isAvailable },
        afterState: { isAvailable: updated.isAvailable },
      });
      return { value: toCourierView(updated, updated.user), realtime: [] };
    });

    return committed.value;
  }

  /** ADMIN paginated collection with intersected filters (Requirement 4.3.8–4.3.10). */
  async list(query: CourierListQueryDto): Promise<PaginatedResult<CourierView>> {
    assertDateRange(query.createdFrom, query.createdTo, 'createdFrom', 'createdTo');
    const { page, limit, sortOrder, skip, take } = resolveListQuery(query);
    const sortBy = query.sortBy ?? 'createdAt';

    const where: Prisma.CourierWhereInput = {};
    if (query.isAvailable !== undefined) {
      where.isAvailable = query.isAvailable;
    }
    if (query.vehicleType !== undefined) {
      where.vehicleType = query.vehicleType;
    }
    if (query.createdFrom || query.createdTo) {
      where.createdAt = {
        ...(query.createdFrom ? { gte: query.createdFrom } : {}),
        ...(query.createdTo ? { lte: query.createdTo } : {}),
      };
    }
    if (query.isActive !== undefined) {
      where.user = { isActive: query.isActive };
    }
    if (query.search) {
      const contains = { contains: query.search, mode: 'insensitive' as const };
      where.OR = [
        { employeeCode: contains },
        { vehiclePlate: contains },
        { user: { email: contains } },
        { user: { firstName: contains } },
        { user: { lastName: contains } },
        { user: { phone: contains } },
      ];
    }

    const orderBy = buildCourierOrderBy(sortBy, sortOrder);
    const [total, rows] = await Promise.all([
      this.prisma.courier.count({ where }),
      this.prisma.courier.findMany({
        where,
        include: COURIER_WITH_USER,
        orderBy,
        skip,
        take,
      }),
    ]);

    return new PaginatedResult(
      rows.map((row) => toCourierView(row, row.user)),
      buildPaginationMeta(page, limit, total),
    );
  }

  /** ADMIN detail by canonical courier id; performs no write (4.3.11, 4.3.15). */
  async getById(courierId: string): Promise<CourierView> {
    const courier = await this.prisma.courier.findUnique({
      where: { id: courierId },
      include: COURIER_WITH_USER,
    });
    if (!courier) {
      throw new ApplicationError('RESOURCE_NOT_FOUND', 'Courier not found');
    }
    return toCourierView(courier, courier.user);
  }

  /** ADMIN update of employeeCode/vehicleType/vehiclePlate only (4.3.12–4.3.13). */
  async updateById(
    courierId: string,
    dto: CourierUpdateRequestDto,
    ctx: RequestContext,
    actorUserId: string,
  ): Promise<CourierView> {
    const supplied: Prisma.CourierUpdateInput = {};
    if (dto.employeeCode !== undefined) supplied.employeeCode = dto.employeeCode;
    if (dto.vehicleType !== undefined) supplied.vehicleType = dto.vehicleType;
    if (dto.vehiclePlate !== undefined) supplied.vehiclePlate = dto.vehiclePlate;

    if (Object.keys(supplied).length === 0) {
      throw new ApplicationError('VALIDATION_ERROR', 'No updatable field supplied', {
        details: [
          {
            field: 'body',
            message: 'at least one of employeeCode, vehicleType, or vehiclePlate is required',
          },
        ],
      });
    }

    const committed = await this.runner.run<CourierView>(async (tx) => {
      const before = await tx.courier.findUnique({ where: { id: courierId } });
      if (!before) {
        throw new ApplicationError('RESOURCE_NOT_FOUND', 'Courier not found');
      }
      const updated = await tx.courier.update({
        where: { id: courierId },
        data: supplied,
        include: COURIER_WITH_USER,
      });
      await this.audit.append(tx, {
        actorUserId,
        action: 'courier.update',
        entityType: 'Courier',
        entityId: courierId,
        requestId: ctx.requestId,
        ipAddress: ctx.sourceIp,
        userAgent: ctx.userAgent,
        beforeState: {
          employeeCode: before.employeeCode,
          vehicleType: before.vehicleType,
          vehiclePlate: before.vehiclePlate,
        },
        afterState: {
          employeeCode: updated.employeeCode,
          vehicleType: updated.vehicleType,
          vehiclePlate: updated.vehiclePlate,
        },
      });
      return { value: toCourierView(updated, updated.user), realtime: [] };
    });

    return committed.value;
  }
}

function buildCourierOrderBy(
  sortBy: string,
  order: 'asc' | 'desc',
): Prisma.CourierOrderByWithRelationInput[] {
  switch (sortBy) {
    case 'employeeCode':
      return [{ employeeCode: order }, { id: order }];
    case 'firstName':
      return [{ user: { firstName: order } }, { id: order }];
    case 'isAvailable':
      return [{ isAvailable: order }, { id: order }];
    default:
      return [{ createdAt: order }, { id: order }];
  }
}
