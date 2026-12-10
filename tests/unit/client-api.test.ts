import { afterEach, describe, expect, it, vi } from 'vitest';

import { ApiError, api } from '@/lib/client/api';

afterEach(() => {
  vi.unstubAllGlobals();
});

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

describe('browser API client', () => {
  it('parses a successful response', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(jsonResponse({ ok: true })));

    await expect(api.get<{ ok: boolean }>('/api/example')).resolves.toEqual({ ok: true });
  });

  it('sends JSON and same-origin credentials', async () => {
    const fetchMock = vi
      .fn<(input: RequestInfo | URL, init?: RequestInit) => Promise<Response>>()
      .mockResolvedValueOnce(jsonResponse({ created: true }, 201));
    vi.stubGlobal('fetch', fetchMock);

    await api.post('/api/example', { value: 1 });

    const init = fetchMock.mock.calls[0]?.[1] as RequestInit;
    expect(init.method).toBe('POST');
    expect(init.credentials).toBe('same-origin');
    expect(new Headers(init.headers).get('content-type')).toBe('application/json');
    expect(init.body).toBe('{"value":1}');
  });

  it('maps an error payload to ApiError', async () => {
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValueOnce(
          jsonResponse(
            { error: { code: 'unauthenticated', message: 'Authentication required.' } },
            401,
          ),
        ),
    );

    await expect(api.get('/api/private')).rejects.toMatchObject({
      name: 'ApiError',
      status: 401,
      code: 'unauthenticated',
      message: 'Authentication required.',
    });
  });

  it('handles a non-JSON error response honestly', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValueOnce(new Response('gateway error', { status: 502 })),
    );

    const error = await api.get('/api/example').catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({ status: 502, message: 'The request could not be completed.' });
  });
});
