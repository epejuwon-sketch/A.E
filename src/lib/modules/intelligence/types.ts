export const PROVIDER_IDS = ['gemini'] as const;

export type ProviderId = (typeof PROVIDER_IDS)[number];

/**
 * Connection states are deliberately granular. `connected` and `usable` are
 * only ever true after a successful live verification round-trip.
 */
export type ProviderConnectionState =
  | 'unconfigured'
  | 'configured_unverified'
  | 'connecting'
  | 'connected'
  | 'degraded'
  | 'authentication_failed'
  | 'unavailable'
  | 'rate_limited'
  | 'blocked';

export type ProviderFailureCode =
  | 'unconfigured'
  | 'authentication_failed'
  | 'rate_limited'
  | 'blocked'
  | 'unavailable'
  | 'timeout'
  | 'invalid_model'
  | 'invalid_response'
  | 'cancelled'
  | 'network';

export interface ProviderFailure {
  code: ProviderFailureCode;
  /** Safe to show to the owner; never contains credentials or raw upstream text. */
  message: string;
  retryable: boolean;
  at: string;
}

export type ProviderModality = 'text' | 'image' | 'audio' | 'document';

export type ProviderModalityDirection = 'input' | 'output';

export type ProviderModalityState =
  | 'designed'
  | 'implemented'
  | 'configured'
  | 'connected'
  | 'verified'
  | 'runnable'
  | 'blocked'
  | 'unsupported';

export interface ProviderModalityStatus {
  modality: ProviderModality;
  direction: ProviderModalityDirection;
  state: ProviderModalityState;
  providerSupported: boolean;
  configured: boolean;
  available: boolean;
  formats: string[];
  maxBytes: number | null;
  maxDurationSeconds: number | null;
  permissions: string[];
  limitations: string[];
}

export interface ProviderStatus {
  id: ProviderId;
  displayName: string;
  state: ProviderConnectionState;
  /** True only when a live round-trip has proved the connection. */
  verified: boolean;
  /** True only when the provider can currently serve a generation request. */
  usable: boolean;
  detail: string;
  model: string;
  checkedAt: string;
  lastVerifiedAt: string | null;
  lastFailure: ProviderFailure | null;
  /** Honest per-modality support. Omitted only by test doubles and older fixtures. */
  modalities?: ProviderModalityStatus[];
}

export type ProviderContentPart =
  | { type: 'text'; text: string }
  | { type: 'image'; mimeType: string; data: string; name?: string }
  | { type: 'audio'; mimeType: string; data: string; name?: string }
  | { type: 'document'; mimeType: string; data: string; name?: string };

export interface ProviderMessage {
  role: 'user' | 'assistant';
  content: string;
  /** Optional binary content. `content` remains the human-readable text part. */
  parts?: ProviderContentPart[];
}

export interface GenerationUsage {
  inputTokens: number | null;
  outputTokens: number | null;
  totalTokens: number | null;
  thoughtTokens: number | null;
}

export interface GenerateRequest {
  messages: ProviderMessage[];
  systemInstruction?: string;
  signal?: AbortSignal;
  maxOutputTokens?: number;
}

export type ProviderStreamEvent =
  | { type: 'text'; text: string }
  | { type: 'usage'; usage: GenerationUsage }
  | { type: 'done'; finishReason: string; usage: GenerationUsage | null };

export interface GenerateResult {
  text: string;
  provider: ProviderId;
  model: string;
  usage: GenerationUsage | null;
  finishReason: string;
}

export interface VerifyResult {
  status: ProviderStatus;
  latencyMs: number;
}

export interface IntelligenceProvider {
  readonly id: ProviderId;
  readonly displayName: string;
  status(): Promise<ProviderStatus>;
  /** Performs one bounded live request and records the honest result. */
  verify(): Promise<VerifyResult>;
  /** Streams text deltas. The caller owns persistence and cancellation. */
  stream(request: GenerateRequest): AsyncIterable<ProviderStreamEvent>;
  /** Convenience non-streaming path built on the same adapter. */
  generate(request: GenerateRequest): Promise<GenerateResult>;
}
