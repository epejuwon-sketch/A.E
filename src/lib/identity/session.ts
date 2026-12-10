import { isRole, type Role } from './roles';

export const SESSION_COOKIE_NAME = 'ae_session';
export const SESSION_TOKEN_VERSION = 'v1';
export const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;
export const SESSION_TOKEN_MAX_LENGTH = 4096;
const CLOCK_SKEW_MS = 60_000;
const KEY_CACHE_LIMIT = 4;

export interface Session {
  subject: string;
  role: Role;
  issuedAt: number;
  expiresAt: number;
  sessionId: string;
}

const encoder = new TextEncoder();
const decoder = new TextDecoder();
const keyCache = new Map<string, Promise<CryptoKey>>();

function toBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(value: string): Uint8Array<ArrayBuffer> {
  const normalised = value.replace(/-/g, '+').replace(/_/g, '/');
  const padded = normalised + '='.repeat((4 - (normalised.length % 4)) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(new ArrayBuffer(binary.length));
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }
  return bytes;
}

function importKey(secret: string): Promise<CryptoKey> {
  const cached = keyCache.get(secret);
  if (cached) return cached;

  const key = crypto.subtle.importKey(
    'raw',
    encoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign', 'verify'],
  );

  if (keyCache.size >= KEY_CACHE_LIMIT) {
    const oldest = keyCache.keys().next();
    if (!oldest.done) keyCache.delete(oldest.value);
  }
  keyCache.set(secret, key);
  return key;
}

export interface CreateSessionOptions {
  role: Role;
  subject?: string;
  now?: number;
  ttlMs?: number;
}

export function createSession({
  role,
  subject = 'owner',
  now = Date.now(),
  ttlMs = SESSION_TTL_MS,
}: CreateSessionOptions): Session {
  return {
    subject,
    role,
    issuedAt: now,
    expiresAt: now + ttlMs,
    sessionId: crypto.randomUUID(),
  };
}

export async function signSession(session: Session, secret: string): Promise<string> {
  const payload = toBase64Url(encoder.encode(JSON.stringify(session)));
  const key = await importKey(secret);
  const signature = await crypto.subtle.sign(
    'HMAC',
    key,
    encoder.encode(`${SESSION_TOKEN_VERSION}.${payload}`),
  );
  return `${SESSION_TOKEN_VERSION}.${payload}.${toBase64Url(new Uint8Array(signature))}`;
}

function parseSession(value: unknown): Session | null {
  if (typeof value !== 'object' || value === null) return null;
  const candidate = value as Record<string, unknown>;

  const { subject, role, issuedAt, expiresAt, sessionId } = candidate;
  if (typeof subject !== 'string' || subject.length === 0 || subject.length > 200) return null;
  if (!isRole(role)) return null;
  if (typeof issuedAt !== 'number' || !Number.isFinite(issuedAt)) return null;
  if (typeof expiresAt !== 'number' || !Number.isFinite(expiresAt)) return null;
  if (typeof sessionId !== 'string' || sessionId.length === 0 || sessionId.length > 100)
    return null;

  return { subject, role, issuedAt, expiresAt, sessionId };
}

/** Verifies signature, structure and expiry. Returns null for any invalid token. */
export async function verifySession(
  token: string,
  secret: string,
  now = Date.now(),
): Promise<Session | null> {
  if (token.length === 0 || token.length > SESSION_TOKEN_MAX_LENGTH) return null;

  const parts = token.split('.');
  if (parts.length !== 3) return null;

  const [version, payload, signature] = parts;
  if (version !== SESSION_TOKEN_VERSION || !payload || !signature) return null;

  let session: Session | null;
  try {
    session = parseSession(JSON.parse(decoder.decode(fromBase64Url(payload))) as unknown);
  } catch {
    return null;
  }
  if (!session) return null;

  try {
    const key = await importKey(secret);
    const valid = await crypto.subtle.verify(
      'HMAC',
      key,
      fromBase64Url(signature),
      encoder.encode(`${version}.${payload}`),
    );
    if (!valid) return null;
  } catch {
    return null;
  }

  if (session.expiresAt <= now) return null;
  if (session.issuedAt > now + CLOCK_SKEW_MS) return null;

  return session;
}
