import { createGeminiProvider } from './gemini';
import type { IntelligenceProvider, ProviderId } from './types';

export const DEFAULT_PROVIDER_ID: ProviderId = 'gemini';

let provider: IntelligenceProvider | null = null;

/**
 * Resolution is explicit and single-valued. A E has no silent fallback: if the
 * configured provider cannot serve a request, the caller receives an error.
 */
export function getDefaultProvider(): IntelligenceProvider {
  provider ??= createGeminiProvider();
  return provider;
}

export function getProvider(_id: ProviderId): IntelligenceProvider {
  return getDefaultProvider();
}

export function listProviders(): IntelligenceProvider[] {
  return [getDefaultProvider()];
}

/** Test helper: forget the singleton so a fresh adapter can be created. */
export function resetProviderForTests(): void {
  provider = null;
}
