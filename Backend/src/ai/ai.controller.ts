import { Body, Controller, HttpCode, HttpStatus, Param, Post, Req } from '@nestjs/common';
import type { Request } from 'express';
import { AuthPrincipal, RequestContext } from '../common/contracts/request-context';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { RateLimit } from '../common/decorators/rate-limit.decorator';
import { ShipmentIdParamDto } from '../shipments/dto/shipment.dto';
import { AI_SUMMARY_LIMIT, AI_SUMMARY_WINDOW_SECONDS } from './ai-context.policy';
import { AiSummaryRequestDto } from './dto/ai.dto';
import { AiService } from './ai.service';

/**
 * Optional AI summary route (Requirement 12.1). The per-user admission window
 * is declared as route metadata so the DefaultRateLimitGuard records it after
 * authentication and DTO validation but before resource-scope evaluation
 * (Requirements 12.1.13–12.1.17).
 */
@Controller('ai/shipments/:shipmentId')
export class AiController {
  constructor(private readonly ai: AiService) {}

  @Post('summary')
  @HttpCode(HttpStatus.OK)
  @RateLimit(AI_SUMMARY_LIMIT, AI_SUMMARY_WINDOW_SECONDS)
  async summary(
    @Param() params: ShipmentIdParamDto,
    @Body() dto: AiSummaryRequestDto,
    @CurrentUser() principal: AuthPrincipal,
    @Req() req: Request,
  ) {
    return this.ai.summarize(
      params.shipmentId,
      dto.question,
      principal.userId,
      principal.role,
      requireContext(req),
    );
  }
}

function requireContext(req: Request): RequestContext {
  const context = req.orbitContext;
  if (!context) {
    throw new Error('request context is missing');
  }
  return context;
}
