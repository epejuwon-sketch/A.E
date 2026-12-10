export type SearchProviderId = 'none' | 'tavily';

export type SearchProviderState =
  'unconfigured' | 'configured_unverified' | 'verified' | 'degraded' | 'unavailable';

export interface SearchProviderLimits {
  maxResultsPerQuery: number;
  timeoutMs: number;
}

export interface SearchProviderStatus {
  id: SearchProviderId;
  displayName: string;
  state: SearchProviderState;
  configured: boolean;
  verified: boolean;
  available: boolean;
  detail: string;
  missing: string[];
  limits: SearchProviderLimits;
}

export interface SearchResultItem {
  url: string;
  title: string;
  snippet: string;
  publishedAt: string | null;
  publisher: string | null;
}

export const SEARCH_TOPICS = ['general', 'news'] as const;
export type SearchTopic = (typeof SEARCH_TOPICS)[number];

export interface SearchOptions {
  maxResults: number;
  signal?: AbortSignal;
  topic?: SearchTopic;
  days?: number | null;
  includeDomains?: string[];
  excludeDomains?: string[];
  searchDepth?: 'basic' | 'advanced';
}

export interface SearchProvider {
  readonly id: SearchProviderId;
  readonly displayName: string;
  status(): Promise<SearchProviderStatus>;
  verify(): Promise<SearchProviderStatus>;
  search(query: string, options: SearchOptions): Promise<SearchResultItem[]>;
}

export class SearchProviderError extends Error {
  readonly code: string;

  constructor(code: string, message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = 'SearchProviderError';
    this.code = code;
  }
}
