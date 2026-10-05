import { Module } from '@nestjs/common';
import { AuditModule } from '../audit/audit.module';
import { ShipmentScopeModule } from '../shipments/queries/shipment-scope.module';
import { AiController } from './ai.controller';
import { AiService } from './ai.service';
import { OllamaClient } from './ollama.client';

/** Optional AI summary module (Requirement 12.1). */
@Module({
  imports: [AuditModule, ShipmentScopeModule],
  controllers: [AiController],
  providers: [AiService, OllamaClient],
  exports: [AiService],
})
export class AiModule {}
