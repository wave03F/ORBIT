import { Module } from '@nestjs/common';
import { PublicTrackingController } from './public-tracking.controller';
import { PublicTrackingService } from './public-tracking.service';

/** Privacy-preserving public tracking module (Requirements 11.1, 11.2). */
@Module({
  controllers: [PublicTrackingController],
  providers: [PublicTrackingService],
  exports: [PublicTrackingService],
})
export class PublicTrackingModule {}
