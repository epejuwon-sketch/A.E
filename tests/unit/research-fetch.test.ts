// @vitest-environment node
import { Readable } from 'node:stream';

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
      'http://[::1]/',
      'http://[0:0:0:0:0:0:0:1]/',
      'http://[::127.0.0.1]/',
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

  it('uses the validated address for the connection instead of resolving the hostname again', async () => {
    let resolverCalls = 0;
    let pinnedLookupAddress = '';
    const page = await fetchReadablePage('https://example.gov/funding', {
      resolver: () => {
        resolverCalls += 1;
        return Promise.resolve(
          resolverCalls === 1 ? [{ address: '93.184.216.34' }] : [{ address: '127.0.0.1' }],
        );
      },
      pinnedRequester: (url, pinned, options) => {
        expect(pinned.address).toBe('93.184.216.34');
        options.lookup(url.hostname, {}, (error, address) => {
          expect(error).toBeNull();
          pinnedLookupAddress = address;
        });
        return Promise.resolve({
          status: 200,
          headers: { 'content-type': 'text/html; charset=utf-8' },
          body: Readable.from([
            '<html><body><p>The pinned connection returned readable content for this source.</p></body></html>',
          ]),
        });
      },
    });
    expect(page.text).toContain('pinned connection');
    expect(resolverCalls).toBe(1);
    expect(pinnedLookupAddress).toBe('93.184.216.34');
  });

  it('revalidates every redirect and blocks a rebinding answer', async () => {
    let resolverCalls = 0;
    let requests = 0;
    await expect(
      fetchReadablePage('https://example.com/start', {
        resolver: () => {
          resolverCalls += 1;
          return Promise.resolve(
            resolverCalls === 1 ? [{ address: '93.184.216.34' }] : [{ address: '127.0.0.1' }],
          );
        },
        pinnedRequester: () => {
          requests += 1;
          return Promise.resolve({
            status: 302,
            headers: { location: 'https://rebind.example/secret' },
            body: Readable.from([]),
          });
        },
      }),
    ).rejects.toMatchObject({ code: 'private_network' });
    expect(requests).toBe(1);
    expect(resolverCalls).toBe(2);
  });

  it('rejects IPv4-mapped IPv6 and reserved IPv6 ranges', () => {
    expect(isPrivateAddress('::ffff:127.0.0.1')).toBe(true);
    expect(isPrivateAddress('::ffff:7f00:1')).toBe(true);
    expect(isPrivateAddress('::7f00:1')).toBe(true);
    expect(isPrivateAddress('0:0:0:0:0:0:0:1')).toBe(true);
    expect(isPrivateAddress('100::1')).toBe(true);
    expect(isPrivateAddress('2001:2::1')).toBe(true);
    expect(isPrivateAddress('2001:db8::1')).toBe(true);
    expect(isPrivateAddress('3fff::1')).toBe(true);
    expect(isPrivateAddress('fe80::1')).toBe(true);
    expect(isPrivateAddress('fec0::1')).toBe(true);
    expect(isPrivateAddress('fc00::1')).toBe(true);
    expect(isPrivateAddress('ff02::1')).toBe(true);
    expect(isPrivateAddress('2001:4860:4860::8888')).toBe(false);
    expect(isPrivateAddress('2606:4700:4700::1111')).toBe(false);
  });
});
