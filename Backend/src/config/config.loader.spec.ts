import { loadAppConfig } from './config.loader';
import { ConfigValidationError } from './config-validation.error';

function baseEnv(
  overrides: Record<string, string | undefined> = {},
): Record<string, string | undefined> {
  return {
    NODE_ENV: 'test',
    DATABASE_URL: 'postgresql://user:pass@localhost:5432/orbit',
    JWT_ACCESS_SECRET: 'access-secret',
    JWT_REFRESH_SECRET: 'refresh-secret',
    CORS_ORIGINS: 'http://localhost:3000',
    PUBLIC_TRACKING_BASE_URL: 'https://track.orbit.test',
    ...overrides,
  };
}

describe('loadAppConfig', () => {
  it('applies documented defaults for optional values', () => {
    const config = loadAppConfig(baseEnv());
    expect(config.nodeEnv).toBe('test');
    expect(config.port).toBe(3000);
    expect(config.jwt.accessTtlSeconds).toBe(900);
    expect(config.jwt.refreshTtlSeconds).toBe(604800);
    expect(config.bcryptRounds).toBe(12);
    expect(config.logLevel).toBe('info');
    expect(config.publicTracking.approximateLocationEnabled).toBe(false);
    expect(config.publicTracking.delayMinutes).toBe(15);
    expect(config.publicTracking.decimalPlaces).toBe(2);
    expect(config.ollama.enabled).toBe(false);
    expect(config.ollama.timeoutMs).toBe(5000);
    // SWAGGER default is false in test.
    expect(config.swaggerEnabled).toBe(false);
    // No proxy is trusted unless the deployment says so, so a forwarded
    // protocol or client address cannot be spoofed by default.
    expect(config.trustProxy).toBe(false);
  });

  it('parses TRUST_PROXY and rejects a non-boolean value', () => {
    expect(loadAppConfig(baseEnv({ TRUST_PROXY: 'true' })).trustProxy).toBe(true);
    expect(loadAppConfig(baseEnv({ TRUST_PROXY: 'false' })).trustProxy).toBe(false);
    // An empty value is treated as absent and falls back to the safe default.
    expect(loadAppConfig(baseEnv({ TRUST_PROXY: '' })).trustProxy).toBe(false);
    // Only the exact literals are accepted.
    for (const bad of ['yes', '1', 'TRUE', 'on']) {
      expect(() => loadAppConfig(baseEnv({ TRUST_PROXY: bad }))).toThrow();
    }
  });

  it('defaults NODE_ENV to development and SWAGGER to true there', () => {
    const config = loadAppConfig(
      baseEnv({
        NODE_ENV: undefined,
        JWT_ACCESS_SECRET: 'a'.repeat(32),
        JWT_REFRESH_SECRET: 'b'.repeat(32),
      }),
    );
    expect(config.nodeEnv).toBe('development');
    expect(config.swaggerEnabled).toBe(true);
  });

  it('normalizes a single trailing slash on the public base url', () => {
    const config = loadAppConfig(
      baseEnv({ PUBLIC_TRACKING_BASE_URL: 'https://track.orbit.test/' }),
    );
    expect(config.publicTracking.baseUrl).toBe('https://track.orbit.test');
  });

  it('rejects a PORT outside 1..65535', () => {
    expect(() => loadAppConfig(baseEnv({ PORT: '70000' }))).toThrow(ConfigValidationError);
    expect(() => loadAppConfig(baseEnv({ PORT: '0' }))).toThrow(ConfigValidationError);
  });

  it('rejects a non-integer PORT', () => {
    expect(() => loadAppConfig(baseEnv({ PORT: '80.5' }))).toThrow(ConfigValidationError);
  });

  it('rejects a non-postgres DATABASE_URL', () => {
    expect(() => loadAppConfig(baseEnv({ DATABASE_URL: 'mysql://localhost/db' }))).toThrow(
      ConfigValidationError,
    );
  });

  it('rejects a DATABASE_URL without a database name', () => {
    expect(() => loadAppConfig(baseEnv({ DATABASE_URL: 'postgresql://localhost:5432' }))).toThrow(
      ConfigValidationError,
    );
  });

  it('requires distinct 32+ char secrets outside test env', () => {
    expect(() =>
      loadAppConfig(
        baseEnv({
          NODE_ENV: 'production',
          JWT_ACCESS_SECRET: 'short',
          JWT_REFRESH_SECRET: 'short2',
        }),
      ),
    ).toThrow(ConfigValidationError);
    const long = 'a'.repeat(32);
    expect(() =>
      loadAppConfig(
        baseEnv({
          NODE_ENV: 'production',
          SWAGGER_ENABLED: 'false',
          JWT_ACCESS_SECRET: long,
          JWT_REFRESH_SECRET: long,
        }),
      ),
    ).toThrow(ConfigValidationError);
  });

  it('allows short equal secrets in test env', () => {
    const config = loadAppConfig(baseEnv({ JWT_ACCESS_SECRET: 'x', JWT_REFRESH_SECRET: 'x' }));
    expect(config.jwt.accessSecret.reveal()).toBe('x');
  });

  it('rejects CORS wildcard, path, and duplicates', () => {
    expect(() => loadAppConfig(baseEnv({ CORS_ORIGINS: '*' }))).toThrow(ConfigValidationError);
    expect(() => loadAppConfig(baseEnv({ CORS_ORIGINS: 'http://a.test/path' }))).toThrow(
      ConfigValidationError,
    );
    expect(() => loadAppConfig(baseEnv({ CORS_ORIGINS: 'http://a.test,http://a.test' }))).toThrow(
      ConfigValidationError,
    );
  });

  it('parses multiple distinct cors origins', () => {
    const config = loadAppConfig(baseEnv({ CORS_ORIGINS: 'http://a.test, https://b.test:8443' }));
    expect(config.corsOrigins.has('http://a.test')).toBe(true);
    expect(config.corsOrigins.has('https://b.test:8443')).toBe(true);
  });

  it('enforces stricter approximate-location bounds when enabled', () => {
    expect(() =>
      loadAppConfig(
        baseEnv({
          PUBLIC_APPROXIMATE_LOCATION_ENABLED: 'true',
          PUBLIC_LOCATION_DELAY_MINUTES: '10',
        }),
      ),
    ).toThrow(ConfigValidationError);
    expect(() =>
      loadAppConfig(
        baseEnv({
          PUBLIC_APPROXIMATE_LOCATION_ENABLED: 'true',
          PUBLIC_LOCATION_DECIMAL_PLACES: '3',
        }),
      ),
    ).toThrow(ConfigValidationError);
    const ok = loadAppConfig(
      baseEnv({
        PUBLIC_APPROXIMATE_LOCATION_ENABLED: 'true',
        PUBLIC_LOCATION_DELAY_MINUTES: '15',
        PUBLIC_LOCATION_DECIMAL_PLACES: '2',
      }),
    );
    expect(ok.publicTracking.approximateLocationEnabled).toBe(true);
  });

  it('requires OLLAMA_BASE_URL and OLLAMA_MODEL when enabled', () => {
    expect(() => loadAppConfig(baseEnv({ OLLAMA_ENABLED: 'true' }))).toThrow(ConfigValidationError);
    const config = loadAppConfig(
      baseEnv({
        OLLAMA_ENABLED: 'true',
        OLLAMA_BASE_URL: 'http://localhost:11434',
        OLLAMA_MODEL: 'llama3',
      }),
    );
    expect(config.ollama.enabled).toBe(true);
    expect(config.ollama.model).toBe('llama3');
  });

  it('rejects a public base url that is too long for a QR payload', () => {
    const longHost = 'a'.repeat(2050);
    expect(() =>
      loadAppConfig(baseEnv({ PUBLIC_TRACKING_BASE_URL: `https://${longHost}.test` })),
    ).toThrow(ConfigValidationError);
  });

  it('collects multiple field errors at once', () => {
    try {
      loadAppConfig(baseEnv({ PORT: '0', DATABASE_URL: 'mysql://x/y' }));
      fail('expected throw');
    } catch (error) {
      expect(error).toBeInstanceOf(ConfigValidationError);
      const names = (error as ConfigValidationError).fieldErrors.map((e) => e.name);
      expect(names).toContain('PORT');
      expect(names).toContain('DATABASE_URL');
    }
  });

  it('never includes the supplied secret in an error message', () => {
    try {
      loadAppConfig(
        baseEnv({
          NODE_ENV: 'production',
          JWT_ACCESS_SECRET: 'super-secret-value',
          JWT_REFRESH_SECRET: 'super-secret-value',
        }),
      );
      fail('expected throw');
    } catch (error) {
      expect((error as Error).message).not.toContain('super-secret-value');
    }
  });

  it('redacts SecretString via toString/toJSON', () => {
    const config = loadAppConfig(baseEnv());
    expect(String(config.databaseUrl)).toBe('[REDACTED]');
    expect(JSON.stringify({ db: config.databaseUrl })).toBe('{"db":"[REDACTED]"}');
  });
});
