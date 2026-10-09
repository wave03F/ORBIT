import { describe, it, expect, vi } from "vitest";
import {
  ERROR_MESSAGES,
  resolveErrorMessage,
} from "@/lib/errors/error-messages";
import { STABLE_ERROR_CODES } from "@/lib/errors/stable-error-code";

describe("ERROR_MESSAGES", () => {
  it("has a non-empty message for every stable error code", () => {
    for (const code of STABLE_ERROR_CODES) {
      const message = ERROR_MESSAGES[code]();
      expect(message, `message for ${code}`).toBeTypeOf("string");
      expect(message.length, `non-empty message for ${code}`).toBeGreaterThan(0);
    }
  });

  it("covers exactly the 17 stable codes with no extras", () => {
    expect(Object.keys(ERROR_MESSAGES).sort()).toEqual(
      [...STABLE_ERROR_CODES].sort(),
    );
  });

  it("formats RATE_LIMITED with the retry-after seconds when provided", () => {
    expect(ERROR_MESSAGES.RATE_LIMITED({ retryAfterSeconds: 42 })).toContain(
      "42 seconds",
    );
  });

  it("formats RATE_LIMITED with a generic phrase when seconds are absent", () => {
    expect(ERROR_MESSAGES.RATE_LIMITED()).toContain("a moment");
    expect(ERROR_MESSAGES.RATE_LIMITED({ retryAfterSeconds: null })).toContain(
      "a moment",
    );
  });
});

describe("resolveErrorMessage", () => {
  it("resolves a known code to its mapped message", () => {
    expect(resolveErrorMessage("INVALID_CREDENTIALS")).toBe(
      ERROR_MESSAGES.INVALID_CREDENTIALS(),
    );
  });

  it("falls back to INTERNAL_ERROR and warns for an unrecognized code", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const message = resolveErrorMessage("SOME_FUTURE_CODE");
    expect(message).toBe(ERROR_MESSAGES.INTERNAL_ERROR());
    expect(warn).toHaveBeenCalledWith(
      expect.stringContaining("SOME_FUTURE_CODE"),
    );
    warn.mockRestore();
  });
});
