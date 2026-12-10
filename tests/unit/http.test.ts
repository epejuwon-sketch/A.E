// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { z } from 'zod';

import { AuthorizationError, ValidationError } from '@/lib/platform/errors';
import { assertSameOrigin, clientAddress, readJsonBody, requestId } from '@/lib/platform/http';

function post(headers: Record<string, string>, body?: unknown): Request {
  return new Request('https://ae.test/api/session', {
    method: 'POST',
    headers: { host: 'ae.test', 'content-type': 'application/json', ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

describe('same-origin guard', () => {
  it('accepts matching origins', () => {
    expect(() => assertSameOrigin(post({ origin: 'https://ae.test' }))).not.toThrow();
  });

  it('rejects a foreign origin', () => {
    expect(() => assertSameOrigin(post({ origin: 'https://evil.test' }))).toThrow(
      AuthorizationError,
    );
  });

  it('rejects cross-site fetch metadata', () => {
    expect(() => assertSameOrigin(post({ 'sec-fetch-site': 'cross-site' }))).toThrow(
      AuthorizationError,
    );
  });

  it('rejects a malformed origin', () => {
    expect(() => assertSameOrigin(post({ origin: 'not a url' }))).toThrow(AuthorizationError);
  });

  it('allows non-browser clients without origin headers', () => {
    expect(() => assertSameOrigin(post({}))).not.toThrow();
  });
});

describe('JSON body reader', () => {
  const schema = z.object({ role: z.enum(['member', 'admin']).default('member') });

  it('parses and validates a body', async () => {
    await expect(readJsonBody(post({}, { role: 'admin' }), schema)).resolves.toEqual({
      role: 'admin',
    });
  });

  it('rejects malformed JSON', async () => {
    const request = new Request('https://ae.test/api/session', {
      method: 'POST',
      headers: { host: 'ae.test' },
      body: '{not json',
    });
    await expect(readJsonBody(request, schema)).rejects.toBeInstanceOf(ValidationError);
  });

  it('rejects an empty body', async () => {
    await expect(readJsonBody(post({}), schema)).rejects.toBeInstanceOf(ValidationError);
  });

  it('rejects oversized bodies from the declared length', async () => {
    const request = post({ 'content-length': String(64 * 1024) }, { role: 'member' });
    await expect(readJsonBody(request, schema)).rejects.toBeInstanceOf(ValidationError);
  });

  it('enforces the byte limit when content-length is absent and the body is multibyte', async () => {
    const request = new Request('https://ae.test/api/session', {
      method: 'POST',
      headers: { host: 'ae.test', 'content-type': 'application/json' },
      body: JSON.stringify({ role: 'member', note: 'é'.repeat(40) }),
    });
    await expect(readJsonBody(request, schema, 32)).rejects.toBeInstanceOf(ValidationError);
  });

  it('reports validation issues without echoing values', async () => {
    try {
      await readJsonBody(post({}, { role: 'superuser' }), schema);
      throw new Error('should have thrown');
    } catch (error) {
      expect(error).toBeInstanceOf(ValidationError);
      expect(JSON.stringify((error as ValidationError).details)).not.toContain('superuser');
    }
  });
});

describe('request helpers', () => {
  it('preserves a well-formed request id and replaces a hostile one', () => {
    expect(requestId(post({ 'x-request-id': 'abcdefgh' }))).toBe('abcdefgh');
    expect(requestId(post({ 'x-request-id': '<script>' }))).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
    );
  });

  it('uses the first forwarded address', () => {
    expect(clientAddress(post({ 'x-forwarded-for': '203.0.113.9, 10.0.0.1' }), true)).toBe(
      '203.0.113.9',
    );
    expect(clientAddress(post({}), true)).toBe('unknown');
    expect(clientAddress(post({ 'x-forwarded-for': '203.0.113.9' }), false)).toBe('direct');
  });
});
