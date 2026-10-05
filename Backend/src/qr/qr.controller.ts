import { Body, Controller, Get, HttpCode, HttpStatus, Param, Post, Req, Res } from '@nestjs/common';
import type { Request, Response } from 'express';
import { AuthPrincipal, RequestContext } from '../common/contracts/request-context';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { Roles } from '../common/decorators/auth.decorators';
import { RawResponse } from '../common/interceptors/success-envelope.interceptor';
import { ShipmentIdParamDto } from '../shipments/dto/shipment.dto';
import { QrResolveRequestDto } from './dto/qr.dto';
import { QrService } from './qr.service';

/** Scoped QR image generation (Requirement 10.1.1–10.1.9). */
@Controller('shipments/:shipmentId')
export class QrController {
  constructor(private readonly qr: QrService) {}

  @Get('qr')
  async image(
    @Param() params: ShipmentIdParamDto,
    @CurrentUser() principal: AuthPrincipal,
    @Res() res: Response,
  ): Promise<RawResponse> {
    const image = await this.qr.generate(params.shipmentId, principal.userId, principal.role);
    res.setHeader('Content-Type', image.contentType);
    // Private and never stored by a shared or local cache (10.1.6).
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('Content-Length', String(image.body.length));
    res.status(HttpStatus.OK).end(image.body);
    return new RawResponse();
  }
}

/** Controlled QR resolution for ADMIN and active couriers (10.1.10–10.1.20). */
@Controller('qr')
@Roles('ADMIN', 'COURIER')
export class QrResolveController {
  constructor(private readonly qr: QrService) {}

  @Post('resolve')
  @HttpCode(HttpStatus.OK)
  async resolve(
    @Body() dto: QrResolveRequestDto,
    @CurrentUser() principal: AuthPrincipal,
    @Req() req: Request,
  ) {
    return this.qr.resolve(dto.payload, principal.userId, principal.role, requireContext(req));
  }
}

function requireContext(req: Request): RequestContext {
  const context = req.orbitContext;
  if (!context) {
    throw new Error('request context is missing');
  }
  return context;
}
