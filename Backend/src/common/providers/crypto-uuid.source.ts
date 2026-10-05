import { Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { UuidSource } from '../ports/uuid.port';

@Injectable()
export class CryptoUuidSource implements UuidSource {
  v4(): string {
    // randomUUID() returns a canonical lowercase RFC 4122 version-4 UUID.
    return randomUUID();
  }
}
