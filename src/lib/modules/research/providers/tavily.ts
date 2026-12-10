import { OWNER_ID } from '@/lib/modules/account';
import { resolveCredentialSync } from '@/lib/modules/vault/resolver';
import { getServerEnv } from '@/lib/platform/env';
import { logger } from '@/lib/platform/logger';

import {
  SearchProviderError,
  type SearchOptions,
  type SearchProvider,
  type SearchProviderStatus,
  type SearchResultItem,
} from './types';

export type TavilyFetcher = (input: string, init?: RequestInit) => Promise<Response>;

export interface TavilyProviderOptions {
  apiKey?: string | null;
  baseUrl?: string;
  fetcher?: TavilyFetcher;
  now?: () => Date;
}

interface TavilyResult {
  url?: unknown;
  title?: unknown;
  content?: unknown;
  published_date?: unknown;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function safeDate(value: unknown): string | null {
  if (typeof value !== 'string' || value.trim() === '') return null;
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString();
}

function publisherFor(url: string): string | null {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return null;
  }
}

function validResult(value: TavilyResult): SearchResultItem | null {
  if (typeof value.url !== 'string') return null;
  let url: URL;
  try {
    url = new URL(value.url);
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
  if (url.username || url.password) return null;
  return {
    url: url.toString(),
    title:
      typeof value.title === 'string' && value.title.trim() ? value.title.trim() : url.hostname,
    snippet: typeof value.content === 'string' ? value.content.trim().slice(0, 1_000) : '',
    publishedAt: safeDate(value.published_date),
    publisher: publisherFor(url.toString()),
  };
}

export function createTavilySearchProvider(options: TavilyProviderOptions = {}): SearchProvider {
  const now = options.now ?? (() => new Date());
  const env = getServerEnv();
  const apiKey =
    options.apiKey ??
    env.TAVILY_API_KEY ??
    resolveCredentialSync(OWNER_ID, 'TAVILY_API_KEY')?.value ??
    null;
  const baseUrl = options.baseUrl ?? 'https://api.tavily.com/search';
  const fetcher = options.fetcher ?? fetch;
  let verified = false;
  let degraded = false;
  let detail = apiKey
    ? 'A Tavily key is present. Verify the provider with one bounded live search.'
    : 'TAVILY_API_KEY is not set.';

  function status(): Promise<SearchProviderStatus> {
    const configured = Boolean(apiKey);
    const state = !configured
      ? 'unconfigured'
      : degraded
        ? 'degraded'
        : verified
          ? 'verified'
          : 'configured_unverified';
    return Promise.resolve({
      id: 'tavily',
      displayName: 'Tavily Search',
      state,
      configured,
      verified,
      available: configured && verified && !degraded,
      detail,
      missing: configured ? [] : ['TAVILY_API_KEY'],
      limits: {
        maxResultsPerQuery: env.A_E_RESEARCH_MAX_RESULTS_PER_QUERY,
        timeoutMs: env.A_E_RESEARCH_TIMEOUT_MS,
      },
    });
  }

  async function search(query: string, searchOptions: SearchOptions): Promise<SearchResultItem[]> {
    if (!apiKey) {
      throw new SearchProviderError('search_unconfigured', 'TAVILY_API_KEY is not set.');
    }
    const controller = new AbortController();
    const timer = setTimeout(
      () => controller.abort(new Error('Search timed out.')),
      env.A_E_RESEARCH_TIMEOUT_MS,
    );
    timer.unref?.();
    const abort = () => controller.abort(searchOptions.signal?.reason);
    searchOptions.signal?.addEventListener('abort', abort, { once: true });
    try {
      const body: Record<string, unknown> = {
        query,
        max_results: Math.min(
          env.A_E_RESEARCH_MAX_RESULTS_PER_QUERY,
          Math.max(1, searchOptions.maxResults),
        ),
        search_depth: searchOptions.searchDepth ?? 'basic',
        include_answer: false,
        include_raw_content: false,
      };
      if (searchOptions.topic) body.topic = searchOptions.topic;
      if (searchOptions.days && searchOptions.days > 0) body.days = searchOptions.days;
      if (searchOptions.includeDomains?.length) {
        body.include_domains = searchOptions.includeDomains.slice(0, 20);
      }
      if (searchOptions.excludeDomains?.length) {
        body.exclude_domains = searchOptions.excludeDomains.slice(0, 20);
      }
      const response = await fetcher(baseUrl, {
        method: 'POST',
        headers: {
          authorization: `Bearer ${apiKey}`,
          'content-type': 'application/json',
        },
        body: JSON.stringify(body),
        signal: controller.signal,
      });
      if (!response.ok) {
        const code =
          response.status === 401 || response.status === 403
            ? 'search_authentication_failed'
            : response.status === 429
              ? 'search_rate_limited'
              : 'search_failed';
        throw new SearchProviderError(code, `Search provider returned ${response.status}.`);
      }
      const payload: unknown = await response.json();
      const results =
        isRecord(payload) && Array.isArray(payload.results)
          ? payload.results
              .map((entry) => (isRecord(entry) ? validResult(entry) : null))
              .filter((entry): entry is SearchResultItem => entry !== null)
          : [];
      verified = true;
      degraded = false;
      detail = `Tavily returned ${results.length} result${results.length === 1 ? '' : 's'} on ${now().toISOString()}.`;
      return results;
    } catch (error) {
      if (searchOptions.signal?.aborted) {
        throw new SearchProviderError('search_cancelled', 'Search was cancelled.', {
          cause: error,
        });
      }
      degraded = true;
      detail = 'The last live search failed. Verify the provider again.';
      logger.warn('research.search_provider_failed', {
        provider: 'tavily',
        code: error instanceof SearchProviderError ? error.code : 'search_failed',
      });
      throw error instanceof SearchProviderError
        ? error
        : new SearchProviderError('search_failed', 'The search provider request failed.', {
            cause: error,
          });
    } finally {
      clearTimeout(timer);
      searchOptions.signal?.removeEventListener('abort', abort);
    }
  }

  return {
    id: 'tavily',
    displayName: 'Tavily Search',
    status,
    async verify() {
      await search('A E search provider verification', { maxResults: 1 });
      return status();
    },
    search,
  };
}
