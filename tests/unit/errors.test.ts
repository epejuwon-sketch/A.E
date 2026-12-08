// @vitest-environment node
import { describe, expect, it } from 'vitest';

import {
  AppError,
  AuthenticationError,
  AuthorizationError,
  ConfigurationError,
  ValidationError,
  isAppError,
  toPublicError,
} from '@/lib/platform/errors';

describe('error boundary', () => {
  it('exposes only the public message for known errors', () => {
    const error = new ConfigurationError('DATABASE_URL is missing');
    const { status, body } = toPublicError(error);

    expect(status).toBe(503);
    expect(body.error.code).toBe('configuration_error');
    expect(body.error.message).not.toContain('DATABASE_URL');
  });

  it('maps authentication and authorisation failures', () => {
    expect(toPublicError(new AuthenticationError()).status).toBe(401);
    expect(toPublicError(new AuthorizationError()).status).toBe(403);
  });

  it('returns a generic body for unexpected failures', () => {
    const { status, body } = toPublicError(new Error('database password hunter2'));
    expect(status).toBe(500);
    expect(body.error.code).toBe('internal_error');
    expect(JSON.stringify(body)).not.toContain('hunter2');
  });

  it('keeps validation details but not stack traces', () => {
    const error = new ValidationError('Invalid input.', { field: 'role' });
    const { status, body } = toPublicError(error);
    expect(status).toBe(422);
    expect(body.error.details).toEqual({ field: 'role' });
    expect(JSON.stringify(body)).not.toContain('at ');
  });

  it('recognises AppError instances', () => {
    expect(isAppError(new AppError({ code: 'conflict', status: 409, message: 'x' }))).toBe(true);
    expect(isAppError(new Error('x'))).toBe(false);
  });
});
