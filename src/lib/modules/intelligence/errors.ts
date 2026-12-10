import type { ProviderConnectionState, ProviderFailure, ProviderFailureCode } from './types';

const STATE_BY_CODE: Record<ProviderFailureCode, ProviderConnectionState> = {
  unconfigured: 'unconfigured',
  authentication_failed: 'authentication_failed',
  rate_limited: 'rate_limited',
  blocked: 'blocked',
  unavailable: 'unavailable',
  timeout: 'unavailable',
  invalid_model: 'unavailable',
  invalid_response: 'degraded',
  cancelled: 'connected',
  network: 'unavailable',
};

const RETRYABLE: Record<ProviderFailureCode, boolean> = {
  unconfigured: false,
  authentication_failed: false,
  rate_limited: true,
  blocked: false,
  unavailable: true,
  timeout: true,
  invalid_model: false,
  invalid_response: true,
  cancelled: false,
  network: true,
};

const PUBLIC_MESSAGE: Record<ProviderFailureCode, string> = {
  unconfigured:
    'Gemini is not configured. Add GEMINI_API_KEY to the environment or encrypted vault.',
  authentication_failed: 'Gemini rejected the API key. Check the server credential.',
  rate_limited: 'Gemini rate limit reached. Try again shortly.',
  blocked: 'Gemini blocked this request.',
  unavailable: 'Gemini is temporarily unavailable.',
  timeout: 'Gemini did not respond within the configured timeout.',
  invalid_model: 'The configured Gemini model is not available.',
  invalid_response: 'Gemini returned a response A E could not validate.',
  cancelled: 'Generation was stopped.',
  network: 'A E could not reach Gemini.',
};

export class IntelligenceProviderError extends Error {
  readonly code: ProviderFailureCode;
  readonly retryable: boolean;
  readonly providerState: ProviderConnectionState;
  readonly publicMessage: string;

  constructor(code: ProviderFailureCode, options: { message?: string; cause?: unknown } = {}) {
    super(options.message ?? PUBLIC_MESSAGE[code], { cause: options.cause });
    this.name = 'IntelligenceProviderError';
    this.code = code;
    this.retryable = RETRYABLE[code];
    this.providerState = STATE_BY_CODE[code];
    this.publicMessage = PUBLIC_MESSAGE[code];
  }

  toFailure(now: string): ProviderFailure {
    return { code: this.code, message: this.publicMessage, retryable: this.retryable, at: now };
  }
}

export function isProviderError(value: unknown): value is IntelligenceProviderError {
  return value instanceof IntelligenceProviderError;
}

export function providerFailureMessage(code: ProviderFailureCode): string {
  return PUBLIC_MESSAGE[code];
}
