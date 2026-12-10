export type CaravanLinkState = 'unconfigured' | 'configured_unverified' | 'connected' | 'error';

export interface CaravanLinkStatus {
  state: CaravanLinkState;
  detail: string;
  /** Host only — never the full URL, never the token. */
  endpointHost: string | null;
}

export interface CaravanClientConfig {
  baseUrl?: string;
  token?: string;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
}
