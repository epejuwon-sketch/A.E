import {
  readGoogleError,
  type WorkspaceRequest,
  type WorkspaceTransport,
} from '@/lib/modules/google-workspace/transport';
import { ValidationError } from '@/lib/platform/errors';

export interface GoogleBytesResult {
  bytes: Uint8Array;
  contentType: string | null;
}

export async function requestGoogleBytes(
  transport: WorkspaceTransport,
  input: WorkspaceRequest,
  serviceId: string,
  maxBytes: number,
): Promise<GoogleBytesResult> {
  const response = await transport.request(input);
  if (!response.ok) throw await readGoogleError(response, serviceId);
  const declaredLength = Number(response.header('content-length') ?? '');
  if (Number.isFinite(declaredLength) && declaredLength > maxBytes) {
    throw new ValidationError('The provider response exceeds the bounded download limit.');
  }
  const bytes = await response.bytes();
  if (bytes.byteLength > maxBytes) {
    throw new ValidationError('The provider response exceeds the bounded download limit.');
  }
  return { bytes, contentType: response.contentType };
}

const SECRET_PATTERNS: readonly [RegExp, string][] = [
  [/Bearer\s+[A-Za-z0-9._~+/=-]+/gi, 'Bearer [redacted-token]'],
  [/ya29\.[A-Za-z0-9._-]+/g, '[redacted-google-token]'],
  [/AIza[0-9A-Za-z_-]{20,}/g, '[redacted-api-key]'],
  [
    /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g,
    '[redacted-private-key]',
  ],
  [/(password|passwd|secret|token|api[_-]?key)\s*[:=]\s*["']?[^"'\s,;]{3,}/gi, '$1=[redacted]'],
  [/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, '[redacted-email]'],
];

export function redactLogText(value: string): { text: string; redactions: number } {
  let text = value;
  let redactions = 0;
  for (const [pattern, replacement] of SECRET_PATTERNS) {
    text = text.replace(pattern, (match, ...groups) => {
      redactions += 1;
      if (replacement.includes('$1')) return `${String(groups[0] ?? '')}=[redacted]`;
      return replacement;
    });
  }
  return { text, redactions };
}
