import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

import { getSessionSecret } from '@/lib/platform/env';
import { AuthorizationError, ValidationError } from '@/lib/platform/errors';

const TOKEN_BYTES = 32;
const GRANT_VERSION = 'v1';
const TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;

export function createPreviewToken(): string {
  return randomBytes(TOKEN_BYTES).toString('base64url');
}

export function hashPreviewToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

export function isPreviewToken(value: string): boolean {
  return TOKEN_PATTERN.test(value);
}

export function previewBasePath(token: string): string {
  return `/api/preview/${token}`;
}

export function verificationBasePath(token: string): string {
  return `/api/preview/verify/${token}`;
}

function grantPayload(previewId: string, tokenHash: string, expiresAt: string): string {
  return `${GRANT_VERSION}:${previewId}:${tokenHash}:${expiresAt}`;
}

export function createVerificationGrant(
  previewId: string,
  tokenHash: string,
  expiresAt: string,
): string {
  const { secret } = getSessionSecret();
  return createHmac('sha256', secret)
    .update(grantPayload(previewId, tokenHash, expiresAt))
    .digest('base64url');
}

export function verifyVerificationGrant(
  previewId: string,
  tokenHash: string,
  expiresAt: string,
  supplied: string,
): boolean {
  if (!supplied || supplied.length > 256) return false;
  if (Date.parse(expiresAt) <= Date.now()) return false;
  const expected = createVerificationGrant(previewId, tokenHash, expiresAt);
  const a = Buffer.from(expected);
  const b = Buffer.from(supplied);
  return a.length === b.length && timingSafeEqual(a, b);
}

/** Returns a safe, decoded preview subpath. Rejects traversal and control characters. */
export function safePreviewPath(segments: string[] | undefined): string {
  if (!segments || segments.length === 0) return '/';
  if (segments.length > 32) throw new ValidationError('The preview path is too deep.');
  const decoded: string[] = [];
  for (const segment of segments) {
    let value: string;
    try {
      value = decodeURIComponent(segment);
    } catch {
      throw new ValidationError('The preview path is malformed.');
    }
    if (
      !value ||
      value === '.' ||
      value === '..' ||
      value.includes('/') ||
      value.includes('\\') ||
      value.includes('\0') ||
      value.length > 200
    ) {
      throw new ValidationError('The preview path is not allowed.');
    }
    decoded.push(value);
  }
  return `/${decoded.join('/')}`;
}

export function assertPreviewHost(request: Request): void {
  const host = request.headers.get('host');
  if (!host || host.length > 253 || /[\r\n]/.test(host)) {
    throw new AuthorizationError('A valid preview host is required.');
  }
}
