import { OWNER_ID } from '@/lib/modules/account';
import { credentialRevisionSync } from '@/lib/modules/vault/resolver';
import { getServerEnv } from '@/lib/platform/env';

import { createNoneSearchProvider } from './none';
import { createTavilySearchProvider } from './tavily';
import type { SearchProvider } from './types';

let provider: SearchProvider | null = null;
let configuredId: string | null = null;
let credentialRevision = -1;

export function getSearchProvider(): SearchProvider {
  const env = getServerEnv();
  const revision = credentialRevisionSync(OWNER_ID, 'TAVILY_API_KEY');
  if (provider && configuredId === env.A_E_SEARCH_PROVIDER && credentialRevision === revision) {
    return provider;
  }
  configuredId = env.A_E_SEARCH_PROVIDER;
  credentialRevision = revision;
  provider =
    env.A_E_SEARCH_PROVIDER === 'tavily'
      ? createTavilySearchProvider()
      : createNoneSearchProvider();
  return provider;
}

export function resetSearchProviderForTests(): void {
  provider = null;
  configuredId = null;
  credentialRevision = -1;
}

export { createNoneSearchProvider, createTavilySearchProvider };
export {
  SEARCH_TOPICS,
  SearchProviderError,
  type SearchOptions,
  type SearchProvider,
  type SearchProviderId,
  type SearchProviderLimits,
  type SearchProviderState,
  type SearchProviderStatus,
  type SearchResultItem,
  type SearchTopic,
} from './types';
