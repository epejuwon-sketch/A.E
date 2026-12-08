export const PROVIDER_IDS = ['gemini'] as const;

export type ProviderId = (typeof PROVIDER_IDS)[number];

/**
 * `connected` is only ever returned after a live verification succeeds.
 * Prompt 01 deliberately ships no verification, so nothing reports `connected`.
 */
export type ProviderConnectionState =
  'unconfigured' | 'configured_unverified' | 'connected' | 'error';

export interface ProviderStatus {
  id: ProviderId;
  displayName: string;
  state: ProviderConnectionState;
  /** True only when a live round-trip has proved the connection. */
  verified: boolean;
  detail: string;
  model: string | null;
  checkedAt: string;
}

export interface ProviderMessage {
  role: 'user' | 'assistant';
  content: string;
}

export interface GenerateRequest {
  messages: ProviderMessage[];
  systemInstruction?: string;
  signal?: AbortSignal;
}

export interface GenerateResult {
  text: string;
  provider: ProviderId;
  model: string;
}

export interface IntelligenceProvider {
  readonly id: ProviderId;
  readonly displayName: string;
  status(): Promise<ProviderStatus>;
  generate(request: GenerateRequest): Promise<GenerateResult>;
}
