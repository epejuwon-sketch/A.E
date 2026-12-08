// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  DEFAULT_PROVIDER_ID,
  getDefaultProvider,
  getProvider,
  listProviders,
} from '@/lib/modules/intelligence';
import { getDefaultProvider as providerForTest } from '@/lib/modules/intelligence';
import { resetEnvCache } from '@/lib/platform/env';
import { ProviderUnavailableError } from '@/lib/platform/errors';

const originalKey = process.env.GEMINI_API_KEY;
const originalModel = process.env.GEMINI_MODEL;

beforeEach(() => {
  delete process.env.GEMINI_API_KEY;
  delete process.env.GEMINI_MODEL;
  resetEnvCache();
});

afterEach(() => {
  if (originalKey === undefined) delete process.env.GEMINI_API_KEY;
  else process.env.GEMINI_API_KEY = originalKey;
  if (originalModel === undefined) delete process.env.GEMINI_MODEL;
  else process.env.GEMINI_MODEL = originalModel;
  resetEnvCache();
});

describe('intelligence provider abstraction', () => {
  it('configures exactly one provider and resolves it explicitly', () => {
    expect(DEFAULT_PROVIDER_ID).toBe('gemini');
    expect(listProviders()).toHaveLength(1);
    expect(getProvider('gemini').id).toBe('gemini');
    expect(getDefaultProvider()).toBe(getProvider('gemini'));
  });

  it('reports an unconfigured provider honestly', async () => {
    const status = await providerForTest().status();
    expect(status.state).toBe('unconfigured');
    expect(status.verified).toBe(false);
    expect(status.model).toBeNull();
    expect(status.detail).toContain('GEMINI_API_KEY');
  });

  it('never claims a connection from a key alone', async () => {
    process.env.GEMINI_API_KEY = 'placeholder-key';
    resetEnvCache();

    const status = await providerForTest().status();
    expect(status.state).toBe('configured_unverified');
    expect(status.verified).toBe(false);
    expect(status.state).not.toBe('connected');
    expect(status.detail).toContain('not been verified');
  });

  it('refuses generation instead of silently falling back', async () => {
    await expect(
      providerForTest().generate({ messages: [{ role: 'user', content: 'hello' }] }),
    ).rejects.toBeInstanceOf(ProviderUnavailableError);
  });
});
