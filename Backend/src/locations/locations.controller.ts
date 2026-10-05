import { Body, Controller, Get, HttpCode, HttpStatus, Param, Post, Req } from '@nestjs/common';
import type { Request } from 'express';
import { AuthPrincipal, RequestContext } from '../common/contracts/request-context';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { ShipmentIdParamDto } from '../shipments/dto/shipment.dto';
import { LocationService } from './location.service';
import { LocationUpdateRequestDto } from './dto/location.dto';

/**
 * Exact courier location routes (Requirement 7.2). Write scope is the courier on
 * the active assignment; read scope adds the owner and ADMIN. No exact location
 * collection endpoint and no unauthenticated exact location endpoint exist.
 */
@Controller('shipments/:shipmentId/location')
export class LocationsController {
  constructor(private readonly locations: LocationService) {}

  @Post()
  @HttpCode(HttpStatus.CREATED)
  async record(
    @Param() params: ShipmentIdParamDto,
    @Body() dto: LocationUpdateRequestDto,
    @CurrentUser() principal: AuthPrincipal,
    @Req() req: Request,
  ) {
    return this.locations.record(
      params.shipmentId,
      dto,
      requireContext(req),
      principal.userId,
      principal.role,
    );
  }

  @Get()
  @HttpCode(HttpStatus.OK)
  async latest(@Param() params: ShipmentIdParamDto, @CurrentUser() principal: AuthPrincipal) {
    return this.locations.latest(params.shipmentId, principal.userId, principal.role);
  }
}

function requireContext(req: Request): RequestContext {
  const context = req.orbitContext;
  if (!context) {
    throw new Error('request context is missing');
  }
  return context;
}
