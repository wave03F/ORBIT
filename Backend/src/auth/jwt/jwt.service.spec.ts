import { JwtService } from './jwt.service';
import { AppConfig, SecretString } from '../../config/app-config';
import { Clock } from '../../common/ports/clock.port';
import { JWT_AUDIENCE, JWT_ISSUER } from './jwt.types';

function makeConfig(): AppConfig {
  return {
    nodeEnv: 'test',
    port: 3000,
    databaseUrl: new SecretString('postgresql://u:p@localhost:5544/orbit_test'),
    jwt: {
      accessSecret: new SecretString('access-secret-value'),
      refreshSecret: new SecretString('refresh-secret-value'),
      accessTtlSeconds: 900,
      refreshTtlSeconds: 604800,
    },
    bcryptRounds: 12,
    corsOrigins: new Set<string>(),
    logLevel: 'silent',
    publicTracking: {
      baseUrl: 'https://track.example',
      approximateLocationEnabled: false,
      delayMinutes: 15,
      decimalPlaces: 2,
    },
    ollama: { enabled: false, timeoutMs: 5000 },
    swaggerEnabled: false,
    trustProxy: false,
  };
}

class FixedClock implements Clock {
  constructor(private current: Date) {}
  setNow(d: Date): void {
    this.current = d;
  }
  now(): Date {
    return this.current;
  }
  monotonicMilliseconds(): number {
    return 0;
  }
}

const UUID = '11111111-1111-4111-8111-111111111111';
const FAMILY = '22222222-2222-4222-8222-222222222222';

describe('JwtService', () => {
  const base = new Date('2026-01-01T00:00:00.000Z');

  it('signs and verifies an access token with the exact claim set', () => {
    const clock = new FixedClock(base);
    const svc = new JwtService(makeConfig(), clock);
    const signed = svc.signAccessToken({
      userId: UUID,
      role: 'CUSTOMER',
      jti: FAMILY,
      tokenVersion: 3,
    });
    const claims = svc.verifyAccessToken(signed.token);
    expect(claims).not.toBeNull();
    expect(claims?.sub).toBe(UUID);
    expect(claims?.role).toBe('CUSTOMER');
    expect(claims?.type).toBe('access');
    expect(claims?.tokenVersion).toBe(3);
    expect(claims?.iss).toBe(JWT_ISSUER);
    expect(claims?.aud).toBe(JWT_AUDIENCE);
    expect(signed.expiresAtEpochSeconds - signed.issuedAtEpochSeconds).toBe(900);
  });

  it('rejects an access token verified with the refresh secret (separate secrets)', () => {
    const clock = new FixedClock(base);
    const svc = new JwtService(makeConfig(), clock);
    const refresh = svc.signRefreshToken({ userId: UUID, jti: FAMILY, familyId: FAMILY });
    // A refresh token must not validate as an access token.
    expect(svc.verifyAccessToken(refresh.token)).toBeNull();
  });

  it('applies the symmetric 30-second time tolerance at both edges', () => {
    const clock = new FixedClock(base);
    const svc = new JwtService(makeConfig(), clock);
    const signed = svc.signAccessToken({
      userId: UUID,
      role: 'ADMIN',
      jti: FAMILY,
      tokenVersion: 0,
    });
    const iat = signed.issuedAtEpochSeconds;
    const exp = signed.expiresAtEpochSeconds;

    // 29s before iat -> accepted; 31s before iat -> rejected.
    clock.setNow(new Date((iat - 29) * 1000));
    expect(svc.verifyAccessToken(signed.token)).not.toBeNull();
    clock.setNow(new Date((iat - 31) * 1000));
    expect(svc.verifyAccessToken(signed.token)).toBeNull();

    // 29s after exp -> accepted; exactly exp+30 -> rejected (strict).
    clock.setNow(new Date((exp + 29) * 1000));
    expect(svc.verifyAccessToken(signed.token)).not.toBeNull();
    clock.setNow(new Date((exp + 30) * 1000));
    expect(svc.verifyAccessToken(signed.token)).toBeNull();
  });

  it('rejects a tampered token', () => {
    const clock = new FixedClock(base);
    const svc = new JwtService(makeConfig(), clock);
    const signed = svc.signAccessToken({
      userId: UUID,
      role: 'CUSTOMER',
      jti: FAMILY,
      tokenVersion: 0,
    });
    const parts = signed.token.split('.');
    const tampered = `${parts[0]}.${parts[1]}.${'a'.repeat((parts[2] ?? '').length)}`;
    expect(svc.verifyAccessToken(tampered)).toBeNull();
  });

  it('verifies refresh tokens including familyId', () => {
    const clock = new FixedClock(base);
    const svc = new JwtService(makeConfig(), clock);
    const signed = svc.signRefreshToken({ userId: UUID, jti: FAMILY, familyId: FAMILY });
    const claims = svc.verifyRefreshToken(signed.token);
    expect(claims?.type).toBe('refresh');
    expect(claims?.familyId).toBe(FAMILY);
    expect(signed.expiresAtEpochSeconds - signed.issuedAtEpochSeconds).toBe(604800);
  });
});
