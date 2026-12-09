// @vitest-environment node
import { describe, expect, it } from 'vitest';

import { createNoneSearchProvider, createTavilySearchProvider } from '@/lib/modules/research';

describe('search provider contracts', () => {
  it('reports an unconfigured provider honestly and refuses to search', async () => {
    const provider = createNoneSearchProvider();
    const status = await provider.status();
    expect(status.state).toBe('unconfigured');
    expect(status.configured).toBe(false);
    expect(status.available).toBe(false);
    await expect(provider.search('anything', { maxResults: 1 })).rejects.toMatchObject({
      code: 'search_unconfigured',
    });
  });

  it('parses bounded Tavily results and verifies only after a live call', async () => {
    let calls = 0;
    const provider = createTavilySearchProvider({
      apiKey: 'test-key-not-a-secret',
      now: () => new Date('2026-01-01T00:00:00Z'),
      fetcher: (_input, init) => {
        calls += 1;
        const raw = init?.body;
        if (typeof raw !== 'string') throw new Error('Expected a JSON string body.');
        const body = JSON.parse(raw) as { max_results: number };
        expect(body.max_results).toBeLessThanOrEqual(20);
        return Promise.resolve(
          new Response(
            JSON.stringify({
              results: [
                {
                  url: 'https://agency.gov/programme',
                  title: 'Programme',
                  content: 'Applications are open.',
                  published_date: '2026-01-01',
                },
                { url: 'file:///etc/passwd', title: 'bad', content: 'bad' },
              ],
            }),
            { status: 200, headers: { 'content-type': 'application/json' } },
          ),
        );
      },
    });

    expect((await provider.status()).state).toBe('configured_unverified');
    const results = await provider.search('funding', { maxResults: 5 });
    expect(calls).toBe(1);
    expect(results).toHaveLength(1);
    expect(results[0]).toMatchObject({
      url: 'https://agency.gov/programme',
      title: 'Programme',
      publisher: 'agency.gov',
    });
    const status = await provider.status();
    expect(status.verified).toBe(true);
    expect(status.available).toBe(true);
    expect(status.detail).not.toContain('test-key-not-a-secret');
  });

  it('surfaces authentication failures instead of substituting a provider', async () => {
    const provider = createTavilySearchProvider({
      apiKey: 'invalid-key',
      fetcher: () => Promise.resolve(new Response('unauthorized', { status: 401 })),
    });
    await expect(provider.search('funding', { maxResults: 1 })).rejects.toMatchObject({
      code: 'search_authentication_failed',
    });
    const status = await provider.status();
    expect(status.available).toBe(false);
    expect(status.state).toBe('degraded');
  });
});
