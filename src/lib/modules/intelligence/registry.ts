import { createGeminiProvider } from './gemini';
import type { IntelligenceProvider, ProviderId } from './types';

export const DEFAULT_PROVIDER_ID: ProviderId = 'gemini';

const providers: Record<ProviderId, IntelligenceProvider> = {
  gemini: createGeminiProvider(),
};

export function getProvider(id: ProviderId): IntelligenceProvider {
  return providers[id];
}

export function listProviders(): IntelligenceProvider[] {
  return Object.values(providers);
}

/**
 * Resolution is explicit and single-valued. A E has no silent fallback: if the
 * configured provider cannot serve a request, the caller receives an error.
 */
export function getDefaultProvider(): IntelligenceProvider {
  return providers[DEFAULT_PROVIDER_ID];
}
