const SENSITIVE_KEY =
  /(pass(word|phrase)?|secret|token|api[-_]?key|authorization|cookie|credential|private[-_]?key|session[-_]?id|client[-_]?secret)/i;
const SECRET_PATTERN =
  /\bAIza[0-9A-Za-z_-]{20,}\b|\bBearer\s+[A-Za-z0-9._~+/=-]{12,}\b|\bsk-[A-Za-z0-9_-]{16,}\b|\bgh[pousr]_[A-Za-z0-9]{20,}\b|\bgithub_pat_[A-Za-z0-9_]{20,}\b|\btvly-[A-Za-z0-9_-]{12,}\b/g;
const MAX_DEPTH = 5;
const MAX_ARRAY = 25;
const MAX_STRING = 800;

function redactString(value: string): string {
  return value
    .replace(SECRET_PATTERN, '[redacted]')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, MAX_STRING);
}

export function redactSecurityValue(value: unknown, depth = 0): unknown {
  if (value === null || value === undefined) return value;
  if (typeof value === 'string') return redactString(value);
  if (typeof value === 'number' || typeof value === 'boolean') return value;
  if (typeof value === 'bigint') return value.toString();
  if (value instanceof Error) {
    return { name: value.name, message: redactString(value.message) };
  }
  if (depth >= MAX_DEPTH) return '[truncated]';
  if (Array.isArray(value)) {
    return value.slice(0, MAX_ARRAY).map((entry) => redactSecurityValue(entry, depth + 1));
  }
  if (typeof value === 'object') {
    const output: Record<string, unknown> = {};
    for (const [key, entry] of Object.entries(value as Record<string, unknown>).slice(
      0,
      MAX_ARRAY,
    )) {
      output[key] = SENSITIVE_KEY.test(key) ? '[redacted]' : redactSecurityValue(entry, depth + 1);
    }
    return output;
  }
  return '[unserialisable]';
}

export function sanitiseEvidence(value: unknown): Record<string, unknown> {
  const redacted = redactSecurityValue(value);
  return redacted && typeof redacted === 'object' && !Array.isArray(redacted)
    ? (redacted as Record<string, unknown>)
    : {};
}

export function sanitiseSecurityText(
  value: string,
  fallback = 'Security evidence recorded.',
): string {
  const sanitised = redactString(value);
  return sanitised || fallback;
}
