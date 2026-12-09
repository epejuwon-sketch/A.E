// @vitest-environment node
import { describe, expect, it } from 'vitest';

import { listCapabilities } from '@/lib/modules/capabilities';
import type { ProviderStatus } from '@/lib/modules/intelligence';

function status(overrides: Partial<ProviderStatus> = {}): ProviderStatus {
  return {
    id: 'gemini',
    displayName: 'Gemini',
    state: 'connected',
    verified: true,
    usable: true,
    detail: 'Verified',
    model: 'gemini-3.8-flash',
    checkedAt: '2026-12-08T12:00:00.000Z',
    lastVerifiedAt: '2026-12-08T12:00:00.000Z',
    lastFailure: null,
    ...overrides,
  };
}

function byId(capabilities: ReturnType<typeof listCapabilities>, id: string) {
  return capabilities.find((capability) => capability.id === id)!;
}

describe('capability registry', () => {
  it('reports provider-dependent capabilities as operational only when connected', () => {
    const capabilities = listCapabilities({ provider: status(), storageReady: true });
    expect(byId(capabilities, 'streaming_replies')).toMatchObject({
      status: 'operational',
      runnable: true,
    });
    expect(byId(capabilities, 'generation_cancellation').runnable).toBe(true);
    expect(byId(capabilities, 'conversation_persistence').runnable).toBe(true);
    expect(byId(capabilities, 'intelligence.image.understand')).toMatchObject({
      status: 'operational',
      runnable: true,
    });
    expect(byId(capabilities, 'intelligence.audio.transcribe').runnable).toBe(true);
    expect(byId(capabilities, 'intelligence.audio.generate')).toMatchObject({
      status: 'unavailable',
      runnable: false,
    });
  });

  it('does not mark unverified capabilities runnable', () => {
    const capabilities = listCapabilities({
      provider: status({ state: 'configured_unverified', verified: false, usable: false }),
      storageReady: true,
    });
    expect(byId(capabilities, 'streaming_replies')).toMatchObject({
      status: 'configured_unverified',
      runnable: false,
    });
    expect(byId(capabilities, 'gemini_verification').runnable).toBe(true);
  });

  it('reports unavailable without a key or storage', () => {
    const capabilities = listCapabilities({
      provider: status({ state: 'unconfigured', verified: false, usable: false }),
      storageReady: false,
    });
    expect(byId(capabilities, 'gemini_verification').status).toBe('unavailable');
    expect(byId(capabilities, 'conversation_context').status).toBe('unavailable');
    expect(byId(capabilities, 'intelligence.image.understand').status).toBe('unavailable');
    expect(capabilities.every((capability) => !capability.runnable)).toBe(true);
  });

  it('registers test evidence for every runnable capability', () => {
    const capabilities = listCapabilities({ provider: status(), storageReady: true });
    for (const capability of capabilities) {
      expect(capability.evidence.length).toBeGreaterThan(0);
      expect(capability.requirements.length).toBeGreaterThan(0);
    }
  });

  it('reports configuration, runtime and limitations without overstating availability', () => {
    const capabilities = listCapabilities({
      provider: status({ state: 'configured_unverified', verified: false, usable: false }),
      storageReady: true,
    });
    for (const capability of capabilities) {
      expect(capability.configuration).toBeDefined();
      expect(capability.runtimeAvailability).toBeDefined();
      expect(capability.verification).toBeDefined();
      expect(Array.isArray(capability.limitations)).toBe(true);
      if (!capability.runnable) {
        expect(capability.runtimeAvailability).not.toBe('ready');
        expect(capability.limitations?.length).toBeGreaterThan(0);
      }
    }
    expect(byId(capabilities, 'intelligence.reasoning')).toMatchObject({
      configuration: 'unverified',
      runtimeAvailability: 'blocked',
    });
    expect(byId(capabilities, 'planning.validate')).toMatchObject({
      configuration: 'not_required',
      runtimeAvailability: 'ready',
    });
  });
});
