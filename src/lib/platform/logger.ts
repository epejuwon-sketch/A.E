export type LogLevel = 'debug' | 'info' | 'warn' | 'error';

export type LogFields = Record<string, unknown>;

const LEVEL_WEIGHT: Record<LogLevel, number> = { debug: 10, info: 20, warn: 30, error: 40 };

const SENSITIVE_KEY =
  /(pass(word)?|secret|token|api[-_]?key|authorization|cookie|credential|session)/i;
const REDACTED = '[redacted]';
const MAX_DEPTH = 6;
const MAX_ARRAY = 50;
const SECRET_PATTERNS: Array<[RegExp, string]> = [
  [/\bAIza[0-9A-Za-z_-]{20,}\b/g, '[redacted-google-key]'],
  [/\bgh[pousr]_[A-Za-z0-9]{20,}\b/g, '[redacted-github-token]'],
  [/\bgithub_pat_[A-Za-z0-9_]{20,}\b/g, '[redacted-github-token]'],
  [/\btvly-[A-Za-z0-9_-]{12,}\b/g, '[redacted-tavily-key]'],
  [/\b(?:Bearer|Token)\s+[A-Za-z0-9._~+/=-]{12,}\b/gi, 'Bearer [redacted]'],
];

function redactString(value: string): string {
  let result = value.length > 2000 ? `${value.slice(0, 2000)}…` : value;
  for (const [pattern, replacement] of SECRET_PATTERNS) {
    result = result.replace(pattern, replacement);
  }
  return result;
}

function redact(value: unknown, depth = 0): unknown {
  if (value === null || value === undefined) return value;
  if (typeof value === 'string') return redactString(value);
  if (typeof value === 'number' || typeof value === 'boolean') return value;
  if (typeof value === 'bigint') return value.toString();
  if (value instanceof Error) {
    return { name: value.name, message: value.message, stack: value.stack };
  }
  if (depth >= MAX_DEPTH) return '[truncated]';
  if (Array.isArray(value)) {
    return value.slice(0, MAX_ARRAY).map((item) => redact(item, depth + 1));
  }
  if (typeof value === 'object') {
    const output: Record<string, unknown> = {};
    for (const [key, entry] of Object.entries(value)) {
      output[key] = SENSITIVE_KEY.test(key) ? REDACTED : redact(entry, depth + 1);
    }
    return output;
  }
  if (typeof value === 'function') return '[function]';
  if (typeof value === 'symbol') return value.toString();
  return '[unserialisable]';
}

export interface Logger {
  debug(message: string, fields?: LogFields): void;
  info(message: string, fields?: LogFields): void;
  warn(message: string, fields?: LogFields): void;
  error(message: string, fields?: LogFields): void;
  child(bindings: LogFields): Logger;
}

function configuredLevel(): LogLevel {
  const raw = process.env.LOG_LEVEL;
  return raw === 'debug' || raw === 'info' || raw === 'warn' || raw === 'error' ? raw : 'info';
}

function emit(level: LogLevel, bindings: LogFields, message: string, fields?: LogFields): void {
  if (LEVEL_WEIGHT[level] < LEVEL_WEIGHT[configuredLevel()]) return;

  const record = {
    ts: new Date().toISOString(),
    level,
    msg: message,
    ...(redact(bindings) as Record<string, unknown>),
    ...(fields ? (redact(fields) as Record<string, unknown>) : {}),
  };

  let line: string;
  try {
    line = JSON.stringify(record);
  } catch {
    line = JSON.stringify({
      ts: record.ts,
      level,
      msg: message,
      logError: 'unserialisable fields',
    });
  }

  // Structured logs go to stdout so any collector can ingest them as JSON lines.
  process.stdout.write(`${line}\n`);
}

export function createLogger(bindings: LogFields = {}): Logger {
  return {
    debug: (message, fields) => emit('debug', bindings, message, fields),
    info: (message, fields) => emit('info', bindings, message, fields),
    warn: (message, fields) => emit('warn', bindings, message, fields),
    error: (message, fields) => emit('error', bindings, message, fields),
    child: (extra) => createLogger({ ...bindings, ...extra }),
  };
}

export const logger = createLogger({ service: 'a-e' });
