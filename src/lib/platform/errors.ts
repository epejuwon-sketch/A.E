export type ErrorCode =
  | 'configuration_error'
  | 'unauthenticated'
  | 'forbidden'
  | 'not_found'
  | 'validation_error'
  | 'rate_limited'
  | 'provider_unavailable'
  | 'not_implemented'
  | 'conflict'
  | 'internal_error';

export interface AppErrorOptions {
  code: ErrorCode;
  status: number;
  message: string;
  publicMessage?: string;
  details?: Record<string, unknown>;
  cause?: unknown;
}

/**
 * Base error for anything that may cross a trust boundary. `message` stays in
 * server logs; `publicMessage` is the only text safe to return to a client.
 */
export class AppError extends Error {
  readonly code: ErrorCode;
  readonly status: number;
  readonly publicMessage: string;
  readonly details?: Record<string, unknown>;

  constructor({ code, status, message, publicMessage, details, cause }: AppErrorOptions) {
    super(message, cause === undefined ? undefined : { cause });
    this.name = 'AppError';
    this.code = code;
    this.status = status;
    this.publicMessage = publicMessage ?? message;
    if (details !== undefined) this.details = details;
  }

  toPublicJSON(): {
    error: { code: ErrorCode; message: string; details?: Record<string, unknown> };
  } {
    return {
      error: {
        code: this.code,
        message: this.publicMessage,
        ...(this.details === undefined ? {} : { details: this.details }),
      },
    };
  }
}

export class ConfigurationError extends AppError {
  constructor(message: string, details?: Record<string, unknown>) {
    super({
      code: 'configuration_error',
      status: 503,
      message,
      publicMessage: 'A E is not fully configured. Check the server environment.',
      details,
    });
    this.name = 'ConfigurationError';
  }
}

export class AuthenticationError extends AppError {
  constructor(message = 'Authentication required.') {
    super({
      code: 'unauthenticated',
      status: 401,
      message,
      publicMessage: 'Authentication required.',
    });
    this.name = 'AuthenticationError';
  }
}

export class AuthorizationError extends AppError {
  constructor(message = 'Insufficient permissions.') {
    super({
      code: 'forbidden',
      status: 403,
      message,
      publicMessage: 'You do not have access to this area.',
    });
    this.name = 'AuthorizationError';
  }
}

export class NotFoundError extends AppError {
  constructor(message = 'Resource not found.') {
    super({ code: 'not_found', status: 404, message, publicMessage: message });
    this.name = 'NotFoundError';
  }
}

export class ValidationError extends AppError {
  constructor(message = 'Invalid input.', details?: Record<string, unknown>) {
    super({ code: 'validation_error', status: 422, message, publicMessage: message, details });
    this.name = 'ValidationError';
  }
}

export class RateLimitError extends AppError {
  constructor(retryAfterSeconds: number) {
    super({
      code: 'rate_limited',
      status: 429,
      message: 'Too many requests.',
      publicMessage: 'Too many attempts. Try again shortly.',
      details: { retryAfterSeconds },
    });
    this.name = 'RateLimitError';
  }
}

export class ProviderUnavailableError extends AppError {
  constructor(message: string) {
    super({
      code: 'provider_unavailable',
      status: 503,
      message,
      publicMessage: 'The intelligence provider is not available yet.',
    });
    this.name = 'ProviderUnavailableError';
  }
}

export class ConflictError extends AppError {
  constructor(message = 'The request conflicts with an operation in progress.') {
    super({ code: 'conflict', status: 409, message, publicMessage: message });
    this.name = 'ConflictError';
  }
}

export class NotImplementedError extends AppError {
  constructor(message: string) {
    super({
      code: 'not_implemented',
      status: 501,
      message,
      publicMessage: 'This capability is not implemented yet.',
    });
    this.name = 'NotImplementedError';
  }
}

export function isAppError(value: unknown): value is AppError {
  return value instanceof AppError;
}

const GENERIC_PUBLIC_ERROR = {
  error: { code: 'internal_error' as const, message: 'Something went wrong. Please try again.' },
};

/** Strips internals so unexpected failures never leak stack traces or config. */
export function toPublicError(error: unknown): {
  status: number;
  body: { error: { code: ErrorCode; message: string; details?: Record<string, unknown> } };
} {
  if (isAppError(error)) {
    return { status: error.status, body: error.toPublicJSON() };
  }
  return { status: 500, body: GENERIC_PUBLIC_ERROR };
}
