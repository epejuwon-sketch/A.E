import { describe, expect, it } from 'vitest';

import type { CloudStatus } from '@/lib/modules/google-cloud';
import type { ProviderStatus } from '@/lib/modules/intelligence';
import { buildIntegrationSecurityReport } from '@/lib/modules/vigil/governance';
import { getEnvStatus } from '@/lib/platform/env';

const checkedAt = '2026-12-08T12:00:00.000Z';

function providerStatus(overrides: Partial<ProviderStatus> = {}): ProviderStatus {
  return {
    id: 'gemini',
    displayName: 'Gemini',
    state: 'unavailable',
    verified: false,
    usable: false,
    detail: 'Provider status is unavailable.',
    model: 'unconfigured',
    checkedAt,
    lastVerifiedAt: null,
    lastFailure: null,
    ...overrides,
  };
}

describe('VIGIL integration posture honesty', () => {
  it('does not mark an unavailable provider as connected', () => {
    const report = buildIntegrationSecurityReport({
      generatedAt: checkedAt,
      env: getEnvStatus(),
      provider: providerStatus(),
      google: null,
      drive: null,
      cloud: null,
      digital: null,
      caravan: null,
    });
    const gemini = report.providers.find((entry) => entry.id === 'gemini');
    expect(gemini?.state).toBe('degraded');
    expect(gemini?.configured).toBe(true);
    expect(gemini?.connected).toBe(false);
    expect(gemini?.verified).toBe(false);
  });

  it('does not treat a connected Cloud account as a verified API connection', () => {
    const cloud: CloudStatus = {
      account: { connected: true, email: null, expired: false, revoked: false },
      serviceAccount: {
        configured: false,
        emailMasked: null,
        projectId: null,
        detail: 'No service account configured.',
      },
      projectAllowlist: { enforced: false, count: 0 },
      services: [],
      readyOperations: [],
      checkedAt,
      limitations: [],
    };
    const report = buildIntegrationSecurityReport({
      generatedAt: checkedAt,
      env: getEnvStatus(),
      provider: null,
      google: null,
      drive: null,
      cloud,
      digital: null,
      caravan: null,
    });
    const googleCloud = report.providers.find((entry) => entry.id === 'google-cloud');
    expect(googleCloud?.state).toBe('connected_unverified');
    expect(googleCloud?.connected).toBe(true);
    expect(googleCloud?.verified).toBe(false);
  });
});
