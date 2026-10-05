/** X-Request-Id must match printable ASCII, 1 through 100 characters. */
const REQUEST_ID_PATTERN = /^[\x21-\x7E]{1,100}$/;

export function isValidRequestId(value: string | undefined | null): value is string {
  return typeof value === 'string' && REQUEST_ID_PATTERN.test(value);
}

/**
 * Resolve the effective request id: preserve a valid supplied value, otherwise
 * generate a canonical lowercase UUID (Requirement 1.2.22–1.2.23).
 */
export function resolveRequestId(
  supplied: string | undefined | null,
  generateUuid: () => string,
): string {
  return isValidRequestId(supplied) ? supplied : generateUuid();
}
