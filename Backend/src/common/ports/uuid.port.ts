/** Version-4 UUID source, injectable for deterministic tests. */
export interface UuidSource {
  v4(): string;
}

export const UUID_SOURCE = Symbol('UUID_SOURCE');
