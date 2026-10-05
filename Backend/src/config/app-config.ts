/**
 * Immutable, fully-typed runtime configuration (design 9.1).
 * Secret values are wrapped so they are never accidentally serialized.
 */

export type NodeEnv = 'development' | 'test' | 'production';
export type LogLevel = 'fatal' | 'error' | 'warn' | 'info' | 'debug' | 'trace' | 'silent';

/** A secret value whose toString/toJSON never reveal the underlying text. */
export class SecretString {
  private readonly value: string;

  constructor(value: string) {
    this.value = value;
  }

  reveal(): string {
    return this.value;
  }

  toString(): string {
    return '[REDACTED]';
  }

  toJSON(): string {
    return '[REDACTED]';
  }

  [Symbol.for('nodejs.util.inspect.custom')](): string {
    return '[REDACTED]';
  }
}

export interface JwtConfig {
  readonly accessSecret: SecretString;
  readonly refreshSecret: SecretString;
  readonly accessTtlSeconds: number;
  readonly refreshTtlSeconds: number;
}

export interface PublicTrackingConfig {
  readonly baseUrl: string;
  readonly approximateLocationEnabled: boolean;
  readonly delayMinutes: number;
  readonly decimalPlaces: number;
}

export interface OllamaConfig {
  readonly enabled: boolean;
  readonly baseUrl?: string;
  readonly model?: string;
  readonly timeoutMs: number;
}

export interface AppConfig {
  readonly nodeEnv: NodeEnv;
  readonly port: number;
  readonly databaseUrl: SecretString;
  readonly jwt: JwtConfig;
  readonly bcryptRounds: 12;
  readonly corsOrigins: ReadonlySet<string>;
  readonly logLevel: LogLevel;
  readonly publicTracking: PublicTrackingConfig;
  readonly ollama: OllamaConfig;
  readonly swaggerEnabled: boolean;
  /**
   * True when a trusted reverse proxy terminates TLS in front of this process.
   *
   * Only then may `X-Forwarded-Proto` and `X-Forwarded-For` be believed. With
   * this false, a client could otherwise assert `X-Forwarded-Proto: https` over
   * plain HTTP and defeat the production credential rejection, and every
   * request behind a load balancer would share one rate-limit bucket keyed by
   * the proxy address.
   */
  readonly trustProxy: boolean;
}

export const APP_CONFIG = Symbol('APP_CONFIG');
