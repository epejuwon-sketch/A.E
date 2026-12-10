import { getServerEnv } from '@/lib/platform/env';

import { SearchProviderError, type SearchProvider, type SearchProviderStatus } from './types';

export function createNoneSearchProvider(): SearchProvider {
  function status(): Promise<SearchProviderStatus> {
    const env = getServerEnv();
    return Promise.resolve({
      id: 'none',
      displayName: 'No external search provider',
      state: 'unconfigured',
      configured: false,
      verified: false,
      available: false,
      detail:
        'External web search is not configured. Internal knowledge research remains available. Set A_E_SEARCH_PROVIDER and the provider credential to enable external search.',
      missing: ['A_E_SEARCH_PROVIDER', 'TAVILY_API_KEY'],
      limits: {
        maxResultsPerQuery: env.A_E_RESEARCH_MAX_RESULTS_PER_QUERY,
        timeoutMs: env.A_E_RESEARCH_TIMEOUT_MS,
      },
    });
  }

  return {
    id: 'none',
    displayName: 'No external search provider',
    status,
    verify() {
      return Promise.reject(
        new SearchProviderError(
          'search_unconfigured',
          'No external search provider is configured.',
        ),
      );
    },
    search() {
      return Promise.reject(
        new SearchProviderError(
          'search_unconfigured',
          'No external search provider is configured.',
        ),
      );
    },
  };
}
