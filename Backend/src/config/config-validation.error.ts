/**
 * Thrown when runtime configuration is invalid. Carries field-specific
 * messages that never include a supplied secret or sensitive URL value
 * (Requirement 1.2.17).
 */
export class ConfigValidationError extends Error {
  readonly fieldErrors: ReadonlyArray<{ name: string; message: string }>;

  constructor(fieldErrors: ReadonlyArray<{ name: string; message: string }>) {
    const summary = fieldErrors.map((e) => `${e.name}: ${e.message}`).join('; ');
    super(`Invalid configuration: ${summary}`);
    this.name = 'ConfigValidationError';
    this.fieldErrors = fieldErrors;
  }
}
