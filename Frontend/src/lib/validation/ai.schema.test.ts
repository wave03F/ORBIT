import { describe, it, expect } from "vitest";
import { aiSummaryRequestSchema } from "@/lib/validation/ai.schema";
import { resolveErrorMessage, ERROR_MESSAGES } from "@/lib/errors/error-messages";
import { STABLE_ERROR_CODES } from "@/lib/errors/stable-error-code";

describe("aiSummaryRequestSchema", () => {
  it("accepts an empty body", () => {
    expect(aiSummaryRequestSchema.safeParse({}).success).toBe(true);
  });

  it("accepts a 1–500 char question", () => {
    expect(
      aiSummaryRequestSchema.safeParse({ question: "When will it arrive?" })
        .success,
    ).toBe(true);
  });

  it("rejects a question over 500 chars", () => {
    expect(
      aiSummaryRequestSchema.safeParse({ question: "x".repeat(501) }).success,
    ).toBe(false);
  });

  it("rejects an unknown field", () => {
    expect(
      aiSummaryRequestSchema.safeParse({ prompt: "hi" }).success,
    ).toBe(false);
  });
});

describe("error-code regression (every code renders through the shared map)", () => {
  it("maps each stable code to its own message, never the fallback by accident", () => {
    const fallback = ERROR_MESSAGES.INTERNAL_ERROR();
    for (const code of STABLE_ERROR_CODES) {
      const resolved = resolveErrorMessage(code);
      // Each code resolves to its mapped message.
      expect(resolved).toBe(ERROR_MESSAGES[code]());
      // Only INTERNAL_ERROR itself may equal the fallback string.
      if (code !== "INTERNAL_ERROR") {
        expect(resolved).not.toBe(fallback);
      }
    }
  });

  it("the AI/feature degradation codes have dedicated messages", () => {
    expect(resolveErrorMessage("AI_UNAVAILABLE")).toMatch(/AI summary/i);
    expect(resolveErrorMessage("FEATURE_DISABLED")).toMatch(/unavailable/i);
  });
});
