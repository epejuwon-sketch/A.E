// @vitest-environment node
import { describe, expect, it } from 'vitest';

import {
  fetchReadablePage,
  isPrivateAddress,
  ResearchFetchError,
  validateHttpUrl,
} from '@/lib/modules/research';

const publicResolver = () => Promise.resolve([{ address: '93.184.216.34' }]);

function html(body: string): Response {
  return new Response(body, {
    status: 200,
    headers: { 'content-type': 'text/html; charset=utf-8' },
  });
}

describe('safe research fetching', () => {
  it('rejects non-public and non-http URLs before any request', () => {
    for (const value of [
      'http://localhost/admin',
      'http://127.0.0.1/',
      'http://10.0.0.1/',
      'http://169.254.169.254/latest/meta-data',
      'file:///etc/passwd',
      'https://user:pass@example.com/',
      'https://example.com:8443/',
    ]) {
      expect(() => validateHttpUrl(value)).toThrow(ResearchFetchError);
    }
    expect(isPrivateAddress('192.168.1.1')).toBe(true);
    expect(isPrivateAddress('::1')).toBe(true);
    expect(isPrivateAddress('93.184.216.34')).toBe(false);
  });

  it('retrieves bounded readable text with metadata', async () => {
    const page = await fetchReadablePage('https://example.gov/funding', {
      resolver: publicResolver,
      now: () => new Date('2026-03-01T10:00:00Z'),
      fetcher: () =>
        Promise.resolve(
          html(`<html><head><title>Funding</title><meta name="description" content="Official page" /></head>
          <body><script>steal()</script><p>Applications close on 30 June 2026.</p></body></html>`),
        ),
    });
    expect(page.title).toBe('Funding');
    expect(page.text).toContain('Applications close');
    expect(page.text).not.toContain('steal');
    expect(page.retrievedAt).toBe('2026-03-01T10:00:00.000Z');
    expect(page.contentChars).toBeGreaterThan(0);
  });

  it('revalidates redirects and blocks a redirect into a private network', async () => {
    let calls = 0;
    await expect(
      fetchReadablePage('https://example.com/start', {
        resolver: publicResolver,
        fetcher: () => {
          calls += 1;
          return Promise.resolve(
            new Response(null, {
              status: 302,
              headers: { location: 'http://127.0.0.1/secret' },
            }),
          );
        },
      }),
    ).rejects.toMatchObject({ code: 'private_network' });
    expect(calls).toBe(1);
  });

  it('follows a safe relative redirect and records the final URL', async () => {
    let calls = 0;
    const page = await fetchReadablePage('https://example.com/start', {
      resolver: publicResolver,
      fetcher: () => {
        calls += 1;
        if (calls === 1) {
          return Promise.resolve(
            new Response(null, { status: 302, headers: { location: '/next' } }),
          );
        }
        return Promise.resolve(
          html('<html><head><title>Next</title></head><body><p>Final content.</p></body></html>'),
        );
      },
    });
    expect(page.finalUrl).toBe('https://example.com/next');
    expect(page.text).toContain('Final content');
  });
});
