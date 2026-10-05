import { Module } from '@nestjs/common';
import { AuditWriter } from './audit.writer';

/**
 * Audit module. Phase 3 introduces the transactional sanitized Audit_Record
 * writer used by authentication flows; the full query surface arrives in
 * Phase 6.
 */
@Module({
  providers: [AuditWriter],
  exports: [AuditWriter],
})
export class AuditModule {}
