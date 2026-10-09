"use client";

import { useState } from "react";
import { apiRequest } from "@/lib/api/client";
import { isApiError } from "@/lib/errors/api-error";
import type { AiSummaryView } from "@/lib/validation/ai.schema";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { RetryAfterCountdown } from "@/components/feedback/retry-after-countdown";

/**
 * Optional AI shipment summary (Requirement 16.1–16.6). Hidden entirely on
 * 404 FEATURE_DISABLED, shows a manual-retry message on 503 AI_UNAVAILABLE,
 * and a countdown on 429. The answer is only ever held in component state —
 * never persisted beyond the page view.
 */
export function AiSummaryControl({ shipmentId }: { shipmentId: string }) {
  const [disabled, setDisabled] = useState(false);
  const [question, setQuestion] = useState("");
  const [answer, setAnswer] = useState<AiSummaryView | null>(null);
  const [pending, setPending] = useState(false);
  const [unavailable, setUnavailable] = useState(false);
  const [retryAfter, setRetryAfter] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);

  if (disabled) return null;

  const run = async () => {
    setPending(true);
    setUnavailable(false);
    setRetryAfter(null);
    setError(null);
    try {
      const body = question.trim() ? { question: question.trim() } : {};
      const result = await apiRequest<AiSummaryView>(
        `/ai/shipments/${shipmentId}/summary`,
        { method: "POST", body },
      );
      setAnswer(result);
    } catch (e) {
      if (isApiError(e)) {
        if (e.code === "FEATURE_DISABLED") {
          setDisabled(true); // hide the control entirely
          return;
        }
        if (e.code === "AI_UNAVAILABLE") {
          setUnavailable(true);
          return;
        }
        if (e.code === "RATE_LIMITED") {
          setRetryAfter(e.retryAfterSeconds ?? 60);
          return;
        }
      }
      setError("Couldn't generate a summary. Please try again.");
    } finally {
      setPending(false);
    }
  };

  const busy = pending || retryAfter !== null;

  return (
    <div className="space-y-3 rounded-lg border p-4">
      <h3 className="text-sm font-medium">AI summary</h3>
      <div className="space-y-1.5">
        <Label htmlFor="aiQuestion">Ask a question (optional)</Label>
        <Input
          id="aiQuestion"
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
          maxLength={500}
          placeholder="e.g. When will this arrive?"
          disabled={busy}
        />
      </div>
      <Button onClick={run} disabled={busy}>
        {pending ? "Generating…" : "Generate summary"}
      </Button>

      {retryAfter !== null ? (
        <RetryAfterCountdown
          key={retryAfter}
          seconds={retryAfter}
          onElapsed={() => setRetryAfter(null)}
        />
      ) : null}
      {unavailable ? (
        <p role="status" className="text-sm text-muted-foreground">
          The AI summary is temporarily unavailable. Please try again shortly.
        </p>
      ) : null}
      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : null}
      {answer ? (
        <div className="rounded-lg bg-muted p-3 text-sm">
          <p>{answer.answer}</p>
          <p className="mt-2 text-xs text-muted-foreground">
            {answer.model}
          </p>
        </div>
      ) : null}
    </div>
  );
}
