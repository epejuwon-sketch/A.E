import { getEnvStatus } from '@/lib/platform/env';
import { ProviderUnavailableError } from '@/lib/platform/errors';

import type { GenerateResult, IntelligenceProvider, ProviderStatus } from './types';

const DISPLAY_NAME = 'Gemini';

/**
 * Gemini is the only configured intelligence provider. This adapter reports
 * configuration state honestly and refuses to generate until a live
 * verification exists (Prompt 03). It never claims to be connected.
 */
export function createGeminiProvider(): IntelligenceProvider {
  return {
    id: 'gemini',
    displayName: DISPLAY_NAME,

    status(): Promise<ProviderStatus> {
      return Promise.resolve(buildStatus());
    },

    generate: (): Promise<GenerateResult> =>
      // Refusal is immediate and explicit; there is no fallback provider.
      Promise.reject(
        new ProviderUnavailableError(
          'Gemini generation is unavailable until the connection is verified (Prompt 03).',
        ),
      ),
  };
}

function buildStatus(): ProviderStatus {
  const env = getEnvStatus();
  const model = process.env.GEMINI_MODEL ?? 'gemini-2.5-flash';

  if (env.capabilities.intelligenceProvider === 'unconfigured') {
    return {
      id: 'gemini',
      displayName: DISPLAY_NAME,
      state: 'unconfigured',
      verified: false,
      detail: 'GEMINI_API_KEY is not set. Add it to the server environment to configure Gemini.',
      model: null,
      checkedAt: new Date().toISOString(),
    };
  }

  return {
    id: 'gemini',
    displayName: DISPLAY_NAME,
    state: 'configured_unverified',
    verified: false,
    detail:
      'A key is present, but the connection has not been verified. Live verification arrives in Prompt 03.',
    model,
    checkedAt: new Date().toISOString(),
  };
}
