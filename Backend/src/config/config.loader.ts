import {
  AppConfig,
  JwtConfig,
  LogLevel,
  NodeEnv,
  OllamaConfig,
  PublicTrackingConfig,
  SecretString,
} from './app-config';
import { ConfigValidationError } from './config-validation.error';
import {
  normalizePublicTrackingBaseUrl,
  parseBoolean,
  parseCorsOrigins,
  parseEnum,
  parseHttpUrl,
  parseIntInRange,
} from './config-parsers';

type Env = Record<string, string | undefined>;

interface FieldError {
  name: string;
  message: string;
}

/** Longest permitted canonical QR payload (Requirement 10.1.2). */
const MAX_QR_PAYLOAD = 2048;
/** base + "/" + 16-char tracking number must fit (Requirement 10.1.21). */
const MAX_PUBLIC_BASE_URL = MAX_QR_PAYLOAD - 1 - 16; // 2031

/**
 * Parse and validate the full environment into an immutable AppConfig.
 * Collects every field error so startup reports all problems at once, and
 * never includes a supplied secret or URL value in a message.
 */
export function loadAppConfig(env: Env = process.env): AppConfig {
  const errors: FieldError[] = [];
  const take = <T>(name: string, fn: () => T): T | undefined => {
    try {
      return fn();
    } catch (reason) {
      errors.push({ name, message: typeof reason === 'string' ? reason : 'is invalid' });
      return undefined;
    }
  };

  const nodeEnv = take<NodeEnv>('NODE_ENV', () =>
    parseEnum(env.NODE_ENV, ['development', 'test', 'production'] as const, {
      defaultValue: 'development',
    }),
  );

  const port = take('PORT', () =>
    parseIntInRange(env.PORT, { min: 1, max: 65535, defaultValue: 3000 }),
  );

  const databaseUrl = take('DATABASE_URL', () => parseDatabaseUrl(env.DATABASE_URL));

  const resolvedNodeEnv: NodeEnv = nodeEnv ?? 'development';

  const jwt = take<JwtConfig>('JWT', () => parseJwt(env, resolvedNodeEnv));

  const bcryptRounds = take('BCRYPT_ROUNDS', () => {
    const value = parseIntInRange(env.BCRYPT_ROUNDS, { min: 12, max: 12, defaultValue: 12 });
    return value as 12;
  });

  const corsOrigins = take('CORS_ORIGINS', () => parseCorsOrigins(env.CORS_ORIGINS));

  const logLevel = take<LogLevel>('LOG_LEVEL', () =>
    parseEnum(
      env.LOG_LEVEL,
      ['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'] as const,
      { defaultValue: 'info' },
    ),
  );

  const publicTracking = take<PublicTrackingConfig>('PUBLIC_TRACKING', () =>
    parsePublicTracking(env),
  );

  const ollama = take<OllamaConfig>('OLLAMA', () => parseOllama(env));

  const swaggerEnabled = take('SWAGGER_ENABLED', () =>
    parseBoolean(env.SWAGGER_ENABLED, {
      defaultValue: resolvedNodeEnv === 'development',
    }),
  );

  // Defaults to false: a forwarded protocol or client address is believed only
  // when the deployment explicitly declares a trusted terminator in front.
  const trustProxy = take('TRUST_PROXY', () =>
    parseBoolean(env.TRUST_PROXY, { defaultValue: false }),
  );

  if (errors.length > 0) {
    throw new ConfigValidationError(errors);
  }

  return {
    nodeEnv: resolvedNodeEnv,
    port: port as number,
    databaseUrl: databaseUrl as SecretString,
    jwt: jwt as JwtConfig,
    bcryptRounds: bcryptRounds as 12,
    corsOrigins: corsOrigins as ReadonlySet<string>,
    logLevel: logLevel as LogLevel,
    publicTracking: publicTracking as PublicTrackingConfig,
    ollama: ollama as OllamaConfig,
    swaggerEnabled: swaggerEnabled as boolean,
    trustProxy: trustProxy as boolean,
  };
}

function parseDatabaseUrl(raw: string | undefined): SecretString {
  if (raw === undefined || raw.trim() === '') {
    throw `required postgresql:// or postgres:// URL is missing`;
  }
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw `must be a valid postgresql connection URL`;
  }
  if (url.protocol !== 'postgresql:' && url.protocol !== 'postgres:') {
    throw `must use the postgresql:// or postgres:// scheme`;
  }
  const databaseName = url.pathname.replace(/^\//, '');
  if (databaseName === '') {
    throw `must contain a database name`;
  }
  return new SecretString(raw);
}

function parseJwt(env: Env, nodeEnv: NodeEnv): JwtConfig {
  const accessRaw = env.JWT_ACCESS_SECRET;
  const refreshRaw = env.JWT_REFRESH_SECRET;
  if (accessRaw === undefined || accessRaw === '') {
    throw `JWT_ACCESS_SECRET is required`;
  }
  if (refreshRaw === undefined || refreshRaw === '') {
    throw `JWT_REFRESH_SECRET is required`;
  }
  if (nodeEnv !== 'test') {
    if (accessRaw.length < 32 || refreshRaw.length < 32) {
      throw `JWT_ACCESS_SECRET and JWT_REFRESH_SECRET must each be at least 32 characters`;
    }
    if (accessRaw === refreshRaw) {
      throw `JWT_ACCESS_SECRET and JWT_REFRESH_SECRET must be distinct`;
    }
  }
  const accessTtlSeconds = parseIntInRange(env.JWT_ACCESS_TTL_SECONDS, {
    min: 60,
    max: 3600,
    defaultValue: 900,
  });
  const refreshTtlSeconds = parseIntInRange(env.JWT_REFRESH_TTL_SECONDS, {
    min: 3600,
    max: 31536000,
    defaultValue: 604800,
  });
  return {
    accessSecret: new SecretString(accessRaw),
    refreshSecret: new SecretString(refreshRaw),
    accessTtlSeconds,
    refreshTtlSeconds,
  };
}

function parsePublicTracking(env: Env): PublicTrackingConfig {
  const baseUrl = normalizePublicTrackingBaseUrl(env.PUBLIC_TRACKING_BASE_URL);
  if (baseUrl.length > MAX_PUBLIC_BASE_URL) {
    throw `PUBLIC_TRACKING_BASE_URL is too long for a canonical QR payload`;
  }
  const approximateLocationEnabled = parseBoolean(env.PUBLIC_APPROXIMATE_LOCATION_ENABLED, {
    defaultValue: false,
  });
  // When approximate location is enabled, privacy bounds are stricter
  // (Requirement 11.2.2): delay 15..1440 and decimals 0..2.
  const delayMinutes = parseIntInRange(env.PUBLIC_LOCATION_DELAY_MINUTES, {
    min: approximateLocationEnabled ? 15 : 0,
    max: 1440,
    defaultValue: 15,
  });
  const decimalPlaces = parseIntInRange(env.PUBLIC_LOCATION_DECIMAL_PLACES, {
    min: 0,
    max: approximateLocationEnabled ? 2 : 6,
    defaultValue: 2,
  });
  return { baseUrl, approximateLocationEnabled, delayMinutes, decimalPlaces };
}

function parseOllama(env: Env): OllamaConfig {
  const enabled = parseBoolean(env.OLLAMA_ENABLED, { defaultValue: false });
  const timeoutMs = parseIntInRange(env.OLLAMA_TIMEOUT_MS, {
    min: 100,
    max: 120000,
    defaultValue: 5000,
  });
  if (!enabled) {
    return { enabled, timeoutMs };
  }
  const baseUrl = parseHttpUrl(env.OLLAMA_BASE_URL, { allowPath: true, required: true });
  const model = env.OLLAMA_MODEL;
  if (model === undefined || model.trim() === '') {
    throw `OLLAMA_MODEL is required when OLLAMA_ENABLED is true`;
  }
  if (model.length > 100) {
    throw `OLLAMA_MODEL must be 1 through 100 characters`;
  }
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/.test(model)) {
    throw `OLLAMA_MODEL must not contain control characters`;
  }
  return { enabled, baseUrl: baseUrl as string, model, timeoutMs };
}
