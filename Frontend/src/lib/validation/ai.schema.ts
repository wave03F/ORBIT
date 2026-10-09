import { z } from "zod";
import { safeText } from "./primitives";

/**
 * AI_Summary_Request (mirrors src/ai/dto/ai.dto.ts): exactly {} or
 * { question: Safe_Text 1–500 }. Unknown fields are rejected (strict).
 */
export const aiSummaryRequestSchema = z
  .object({
    question: safeText(1, 500).optional(),
  })
  .strict();

export type AiSummaryRequest = z.infer<typeof aiSummaryRequestSchema>;

export interface AiSummaryView {
  answer: string;
  generatedAt: string;
  model: string;
}
