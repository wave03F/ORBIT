import { Inject, Injectable } from '@nestjs/common';
import * as bcrypt from 'bcrypt';
import { APP_CONFIG, AppConfig } from '../../config/app-config';
import { PasswordHasher } from './password-hasher.port';

/**
 * bcrypt-backed PasswordHasher. The cost factor comes from validated
 * configuration and is pinned at 12 (Requirement 3.1.1). A dummy hash is
 * generated once at construction so that login attempts for unknown emails
 * still perform a bcrypt comparison and leak no timing signal
 * (Requirement 3.1.8).
 */
@Injectable()
export class BcryptPasswordHasher implements PasswordHasher {
  private readonly rounds: number;
  private readonly dummyHash: string;

  constructor(@Inject(APP_CONFIG) config: AppConfig) {
    this.rounds = config.bcryptRounds;
    // A fixed-cost hash of a random value; the plaintext is never used.
    this.dummyHash = bcrypt.hashSync('orbit-dummy-password-value', this.rounds);
  }

  async hash(plaintext: string): Promise<string> {
    return bcrypt.hash(plaintext, this.rounds);
  }

  async verify(plaintext: string, storedHash: string): Promise<boolean> {
    return bcrypt.compare(plaintext, storedHash);
  }

  async verifyDummy(plaintext: string): Promise<void> {
    // Discard the result; the sole purpose is timing equalization.
    await bcrypt.compare(plaintext, this.dummyHash);
  }
}
