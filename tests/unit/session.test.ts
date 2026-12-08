// @vitest-environment node
import { describe, expect, it } from 'vitest';

import {
  createSession,
  signSession,
  verifySession,
  SESSION_TOKEN_MAX_LENGTH,
  SESSION_TTL_MS,
} from '@/lib/identity/session';

const SECRET = 'test-secret-value-that-is-long-enough-1234';
const OTHER_SECRET = 'another-secret-value-that-is-long-enough-99';

describe('session tokens', () => {
  it('round-trips a signed session', async () => {
    const session = createSession({ role: 'member' });
    const token = await signSession(session, SECRET);
    const verified = await verifySession(token, SECRET);

    expect(verified).toEqual(session);
    expect(token.split('.')).toHaveLength(3);
    expect(token.startsWith('v1.')).toBe(true);
  });

  it('preserves the administrative role', async () => {
    const token = await signSession(createSession({ role: 'admin' }), SECRET);
    const verified = await verifySession(token, SECRET);
    expect(verified?.role).toBe('admin');
  });

  it('rejects a token signed with a different secret', async () => {
    const token = await signSession(createSession({ role: 'admin' }), OTHER_SECRET);
    expect(await verifySession(token, SECRET)).toBeNull();
  });

  it('rejects a tampered payload', async () => {
    const token = await signSession(createSession({ role: 'member' }), SECRET);
    const [version, payload, signature] = token.split('.');
    const decoded = JSON.parse(Buffer.from(payload!, 'base64url').toString()) as Record<
      string,
      unknown
    >;
    decoded.role = 'admin';
    const forged = Buffer.from(JSON.stringify(decoded)).toString('base64url');

    expect(await verifySession(`${version}.${forged}.${signature}`, SECRET)).toBeNull();
  });

  it('rejects an expired session', async () => {
    const session = createSession({ role: 'member', now: 1_000, ttlMs: 500 });
    const token = await signSession(session, SECRET);
    expect(await verifySession(token, SECRET, 1_400)).not.toBeNull();
    expect(await verifySession(token, SECRET, 1_600)).toBeNull();
  });

  it('rejects sessions issued in the future beyond clock skew', async () => {
    const session = createSession({ role: 'member', now: 200_000, ttlMs: SESSION_TTL_MS });
    const token = await signSession(session, SECRET);
    expect(await verifySession(token, SECRET, 1_000)).toBeNull();
  });

  it('rejects malformed and oversized tokens without throwing', async () => {
    expect(await verifySession('', SECRET)).toBeNull();
    expect(await verifySession('v1.only-two-parts', SECRET)).toBeNull();
    expect(await verifySession('v2.abc.def', SECRET)).toBeNull();
    expect(await verifySession('v1.!!!.!!!', SECRET)).toBeNull();
    expect(await verifySession('x'.repeat(SESSION_TOKEN_MAX_LENGTH + 1), SECRET)).toBeNull();
  });

  it('rejects payloads with an invalid shape', async () => {
    const token = await signSession(
      { subject: '', role: 'member', issuedAt: 0, expiresAt: 1, sessionId: 'id' },
      SECRET,
    );
    expect(await verifySession(token, SECRET, 0)).toBeNull();
  });
});
