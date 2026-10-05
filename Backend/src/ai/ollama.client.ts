import { Inject, Injectable } from '@nestjs/common';
import { APP_CONFIG } from '../config/app-config';
import type { AppConfig } from '../config/app-config';
import { acceptableAnswer } from './ai-context.policy';

/** The classified result of one Ollama attempt. */
export type OllamaOutcome =
  | { readonly ok: true; readonly answer: string }
  | { readonly ok: false; readonly reason: OllamaFailureReason };

export type OllamaFailureReason =
  | 'DISABLED'
  | 'TIMEOUT'
  | 'TRANSPORT'
  | 'REDIRECT'
  | 'HTTP_STATUS'
  | 'MALFORMED'
  | 'INVALID_ANSWER';

/**
 * A minimal Ollama generate client (Requirements 12.1.25–12.1.28). Exactly one
 * outbound request per invocation, aborted at `OLLAMA_TIMEOUT_MS`, with no
 * redirect following and no retry. No request is made unless the feature is
 * enabled, so a disabled deployment performs zero DNS, TCP, TLS, or HTTP work.
 */
@Injectable()
export class OllamaClient {
  constructor(@Inject(APP_CONFIG) private readonly config: AppConfig) {}

  async generate(prompt: string): Promise<OllamaOutcome> {
    const { enabled, baseUrl, model, timeoutMs } = this.config.ollama;
    if (!enabled || baseUrl === undefined || model === undefined) {
      return { ok: false, reason: 'DISABLED' };
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    let response: Response;
    try {
      response = await fetch(`${baseUrl}/api/generate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ model, prompt, stream: false }),
        // A 3xx is surfaced as an error instead of being followed.
        redirect: 'error',
        signal: controller.signal,
      });
    } catch (error) {
      return {
        ok: false,
        reason: controller.signal.aborted ? 'TIMEOUT' : classifyFetchError(error),
      };
    } finally {
      clearTimeout(timer);
    }

    if (response.status >= 300 && response.status < 400) {
      return { ok: false, reason: 'REDIRECT' };
    }
    if (!response.ok) {
      return { ok: false, reason: 'HTTP_STATUS' };
    }

    let payload: unknown;
    try {
      payload = await response.json();
    } catch {
      return { ok: false, reason: 'MALFORMED' };
    }
    if (typeof payload !== 'object' || payload === null) {
      return { ok: false, reason: 'MALFORMED' };
    }

    const answer = acceptableAnswer((payload as { response?: unknown }).response);
    if (answer === null) {
      return { ok: false, reason: 'INVALID_ANSWER' };
    }
    return { ok: true, answer };
  }
}

/** A redirect rejected by `redirect: 'error'` surfaces as a transport error. */
function classifyFetchError(error: unknown): OllamaFailureReason {
  const message = error instanceof Error ? error.message.toLowerCase() : '';
  return message.includes('redirect') ? 'REDIRECT' : 'TRANSPORT';
}
