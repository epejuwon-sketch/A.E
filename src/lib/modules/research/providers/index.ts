import { getServerEnv } from '@/lib/platform/env';

import { createNoneSearchProvider } from './none';
import { createTavilySearchProvider } from './tavily';
import type { SearchProvider } from './types';

let provider: SearchProvider | null = null;
let configuredId: string | null = null;

export function getSearchProvider(): SearchProvider {
  const env = getServerEnv();
  if (provider && configuredId === env.A_E_SEARCH_PROVIDER) return provider;
  configuredId = env.A_E_SEARCH_PROVIDER;
  provider =
    env.A_E_SEARCH_PROVIDER === 'tavily'
      ? createTavilySearchProvider()
      : createNoneSearchProvider();
  return provider;
}

export function resetSearchProviderForTests(): void {
  provider = null;
  configuredId = null;
}

export { createNoneSearchProvider, createTavilySearchProvider };
export type { SearchProvider } from './types';
export {
  SearchProviderError,
  type SearchProviderId,
  type SearchProviderLimits,
  type SearchProviderState,
  type SearchProviderStatus,
  type SearchOptions,
  type SearchResultItem,
} from './types';
