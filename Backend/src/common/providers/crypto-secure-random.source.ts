import { Injectable } from '@nestjs/common';
import { randomBytes } from 'node:crypto';
import { SecureRandomSource } from '../ports/secure-random.port';

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';

@Injectable()
export class CryptoSecureRandomSource implements SecureRandomSource {
  alphaNumeric(length: number): string {
    if (!Number.isInteger(length) || length < 0) {
      throw new Error('alphaNumeric length must be a non-negative integer');
    }
    const alphabetLength = ALPHABET.length;
    // Rejection sampling against the largest multiple of alphabetLength that
    // fits in a byte, so the resulting distribution is unbiased.
    const maxUnbiased = Math.floor(256 / alphabetLength) * alphabetLength;
    let result = '';
    while (result.length < length) {
      const needed = length - result.length;
      const buffer = randomBytes(needed * 2);
      for (let i = 0; i < buffer.length && result.length < length; i += 1) {
        const byte = buffer[i] as number;
        if (byte < maxUnbiased) {
          result += ALPHABET[byte % alphabetLength];
        }
      }
    }
    return result;
  }

  bytes(length: number): Uint8Array {
    if (!Number.isInteger(length) || length < 0) {
      throw new Error('bytes length must be a non-negative integer');
    }
    return new Uint8Array(randomBytes(length));
  }
}
