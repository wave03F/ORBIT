import { Module } from '@nestjs/common';
import { ShipmentScopeResolver } from './shipment-scope.resolver';

/**
 * Standalone module exposing the shipment Resource_Scope resolver. Keeping it
 * separate lets shipments, events, assignments, locations, QR, and AI share one
 * scope implementation without a circular module dependency.
 */
@Module({
  providers: [ShipmentScopeResolver],
  exports: [ShipmentScopeResolver],
})
export class ShipmentScopeModule {}
