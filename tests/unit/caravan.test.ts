// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';
import { z } from 'zod';

import { CaravanApiClient } from '@/lib/modules/caravan';
import { ValidationError } from '@/lib/platform/errors';

const TOKEN = 'caravan-test-token-value';

function clientWith(fetchImpl: typeof fetch, baseUrl = 'https://caravan.test/api') {
  return new CaravanApiClient({ baseUrl, token: TOKEN, fetchImpl });
}

describe('CARAVAN boundary', () => {
  it('reports an unconfigured link without network access', () => {
    const client = new CaravanApiClient({});
    expect(client.status()).toEqual({
      state: 'unconfigured',
      detail: expect.stringContaining('not both set') as string,
      endpointHost: null,
    });
  });

  it('reports configured credentials as unverified, never connected', () => {
    const status = clientWith(fetch).status();
    expect(status.state).toBe('configured_unverified');
    expect(status.endpointHost).toBe('caravan.test');
  });

  it('rejects an invalid base URL as an error state', () => {
    const client = new CaravanApiClient({ baseUrl: 'not-a-url', token: TOKEN });
    expect(client.status().state).toBe('error');
  });

  it('refuses requests when unconfigured', async () => {
    const fetchImpl = vi.fn();
    const client = new CaravanApiClient({ fetchImpl });
    const result = await client.get('/funding', z.object({}));

    expect(result.ok).toBe(false);
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('rejects path traversal before calling CARAVAN', async () => {
    const fetchImpl = vi.fn();
    const client = clientWith(fetchImpl);

    await expect(client.get('/../secrets', z.object({}))).rejects.toBeInstanceOf(ValidationError);
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('requests the authorised endpoint with a bearer token', async () => {
    const fetchImpl = vi.fn(() =>
      Promise.resolve(
        new Response(JSON.stringify({ currency: 'NGN' }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        }),
      ),
    );
    const client = clientWith(fetchImpl);

    const result = await client.get('/funding/summary', z.object({ currency: z.string() }));

    expect(result).toEqual({ ok: true, value: { currency: 'NGN' } });
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [URL, RequestInit];
    expect(url.toString()).toBe('https://caravan.test/api/funding/summary');
    expect(new Headers(init.headers).get('authorization')).toBe(`Bearer ${TOKEN}`);
    expect(init.cache).toBe('no-store');
  });

  it('maps upstream failures without leaking the token', async () => {
    const fetchImpl = vi.fn(() => Promise.resolve(new Response('denied', { status: 401 })));
    const client = clientWith(fetchImpl);

    const result = await client.get('/funding', z.object({}));
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.publicMessage).toBe('CARAVAN could not complete the request.');
      expect(JSON.stringify(result.error.toPublicJSON())).not.toContain(TOKEN);
    }
  });

  it('rejects unexpected payload shapes', async () => {
    const fetchImpl = vi.fn(() =>
      Promise.resolve(new Response(JSON.stringify({ unexpected: true }), { status: 200 })),
    );
    const client = clientWith(fetchImpl);

    const result = await client.get('/funding', z.object({ currency: z.string() }));
    expect(result.ok).toBe(false);
  });

  it('maps network failures to a safe public error', async () => {
    const fetchImpl = vi.fn(() => Promise.reject(new Error(`socket closed for ${TOKEN}`)));
    const client = clientWith(fetchImpl);

    const result = await client.get('/funding', z.object({}));
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(JSON.stringify(result.error.toPublicJSON())).not.toContain(TOKEN);
    }
  });
});
