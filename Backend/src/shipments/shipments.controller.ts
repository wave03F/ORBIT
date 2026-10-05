import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Query,
  Req,
} from '@nestjs/common';
import type { Request } from 'express';
import { AuthPrincipal, RequestContext } from '../common/contracts/request-context';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { Roles } from '../common/decorators/auth.decorators';
import {
  ShipmentCreateRequestDto,
  ShipmentIdParamDto,
  ShipmentListQueryDto,
  ShipmentUpdateRequestDto,
  StatusTransitionRequestDto,
} from './dto/shipment.dto';
import { ShipmentService } from './shipment.service';
import { LifecycleService } from './lifecycle.service';

/**
 * Shipment routes (Requirements 5.1–5.3). Creation is CUSTOMER-only; list,
 * detail, patch, status, and tracking apply Resource_Scope inside the services
 * so out-of-scope resources return a non-disclosing 404.
 */
@Controller('shipments')
export class ShipmentsController {
  constructor(
    private readonly shipments: ShipmentService,
    private readonly lifecycle: LifecycleService,
  ) {}

  @Post()
  @Roles('CUSTOMER')
  @HttpCode(HttpStatus.CREATED)
  async create(
    @Body() dto: ShipmentCreateRequestDto,
    @CurrentUser() principal: AuthPrincipal,
    @Req() req: Request,
  ) {
    return this.shipments.create(dto, requireContext(req), principal.userId);
  }

  @Get()
  @HttpCode(HttpStatus.OK)
  async list(@Query() query: ShipmentListQueryDto, @CurrentUser() principal: AuthPrincipal) {
    return this.shipments.list(query, principal.userId, principal.role);
  }

  @Get(':shipmentId')
  @HttpCode(HttpStatus.OK)
  async getById(@Param() params: ShipmentIdParamDto, @CurrentUser() principal: AuthPrincipal) {
    return this.shipments.getById(params.shipmentId, principal.userId, principal.role);
  }

  @Patch(':shipmentId')
  @HttpCode(HttpStatus.OK)
  async update(
    @Param() params: ShipmentIdParamDto,
    @Body() dto: ShipmentUpdateRequestDto,
    @CurrentUser() principal: AuthPrincipal,
    @Req() req: Request,
  ) {
    return this.shipments.update(
      params.shipmentId,
      dto,
      requireContext(req),
      principal.userId,
      principal.role,
    );
  }

  @Patch(':shipmentId/status')
  @HttpCode(HttpStatus.OK)
  async transition(
    @Param() params: ShipmentIdParamDto,
    @Body() dto: StatusTransitionRequestDto,
    @CurrentUser() principal: AuthPrincipal,
    @Req() req: Request,
  ) {
    return this.lifecycle.transition(
      params.shipmentId,
      dto,
      requireContext(req),
      principal.userId,
      principal.role,
    );
  }

  @Get(':shipmentId/tracking')
  @HttpCode(HttpStatus.OK)
  async tracking(@Param() params: ShipmentIdParamDto, @CurrentUser() principal: AuthPrincipal) {
    return this.shipments.timeline(params.shipmentId, principal.userId, principal.role);
  }
}

function requireContext(req: Request): RequestContext {
  const context = req.orbitContext;
  if (!context) {
    throw new Error('request context is missing');
  }
  return context;
}
