import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Query,
  Req,
} from '@nestjs/common';
import type { Request } from 'express';
import { AuthPrincipal, RequestContext } from '../common/contracts/request-context';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { ShipmentIdParamDto } from '../shipments/dto/shipment.dto';
import { EventService } from './event.service';
import { EventListQueryDto, ManualEventRequestDto } from './dto/event.dto';

/**
 * Delivery event routes (Requirement 6.1). Manual append is restricted to an
 * ADMIN or the active-assignment courier inside the service; a CUSTOMER is
 * denied with 403 before any event query or mutation.
 */
@Controller('shipments/:shipmentId/events')
export class EventsController {
  constructor(private readonly events: EventService) {}

  @Post()
  @HttpCode(HttpStatus.CREATED)
  async append(
    @Param() params: ShipmentIdParamDto,
    @Body() dto: ManualEventRequestDto,
    @CurrentUser() principal: AuthPrincipal,
    @Req() req: Request,
  ) {
    return this.events.appendManual(
      params.shipmentId,
      dto,
      requireContext(req),
      principal.userId,
      principal.role,
    );
  }

  @Get()
  @HttpCode(HttpStatus.OK)
  async list(
    @Param() params: ShipmentIdParamDto,
    @Query() query: EventListQueryDto,
    @CurrentUser() principal: AuthPrincipal,
  ) {
    return this.events.list(params.shipmentId, query, principal.userId, principal.role);
  }
}

function requireContext(req: Request): RequestContext {
  const context = req.orbitContext;
  if (!context) {
    throw new Error('request context is missing');
  }
  return context;
}
