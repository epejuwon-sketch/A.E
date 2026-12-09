// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { getEnvStatus, getServerEnv, getSessionSecret, resetEnvCache } from '@/lib/platform/env';
import { ConfigurationError } from '@/lib/platform/errors';

const TOUCHED = [
  'NODE_ENV',
  'APP_URL',
  'LOG_LEVEL',
  'SESSION_SECRET',
  'GEMINI_API_KEY',
  'GEMINI_MODEL',
  'CARAVAN_API_BASE_URL',
  'CARAVAN_API_TOKEN',
  'A_E_ALLOW_DEV_SESSION',
  'A_E_DEV_SESSION_ADMIN',
  'A_E_OWNER_PASSPHRASE_HASH',
  'A_E_ADMIN_PASSPHRASE_HASH',
  'NEXT_PUBLIC_API_KEY',
] as const;

const original: Record<string, string | undefined> = {};

function setNodeEnv(value: 'development' | 'test' | 'production') {
  const env = process.env as unknown as Record<string, string | undefined>;
  env.NODE_ENV = value;
}

beforeEach(() => {
  for (const key of TOUCHED) original[key] = process.env[key];
  for (const key of TOUCHED) delete process.env[key];
  resetEnvCache();
});

afterEach(() => {
  const env = process.env as unknown as Record<string, string | undefined>;
  for (const key of TOUCHED) {
    const value = original[key];
    if (value === undefined) delete env[key];
    else env[key] = value;
  }
  resetEnvCache();
});

describe('environment validation', () => {
  it('starts clean in development with only warnings', () => {
    setNodeEnv('development');
    const status = getEnvStatus();

    expect(status.ok).toBe(true);
    expect(status.issues).toEqual([]);
    expect(status.warnings.map((warning) => warning.variable)).toContain('SESSION_SECRET');
    expect(status.capabilities.intelligenceProvider).toBe('unconfigured');
    expect(status.capabilities.sessionSigning).toBe('ephemeral');
    expect(status.capabilities.devSession).toBe(false);
  });

  it('reports a missing production secret as an issue', () => {
    setNodeEnv('production');
    const status = getEnvStatus();

    expect(status.ok).toBe(false);
    expect(status.issues.map((issue) => issue.variable)).toContain('SESSION_SECRET');
    expect(status.capabilities.sessionSigning).toBe('missing');
  });

  it('accepts a production secret with an owner credential', () => {
    setNodeEnv('production');
    process.env.SESSION_SECRET = 'a'.repeat(48);
    process.env.APP_URL = 'https://example.test';
    process.env.A_E_OWNER_PASSPHRASE_HASH = 'scrypt$1$16384$8$1$c2FsdA$a2V5';

    const status = getEnvStatus();
    expect(status.ok).toBe(true);
    expect(status.capabilities.sessionSigning).toBe('configured');
    expect(status.capabilities.ownerAuthentication).toBe(true);
  });

  it('refuses a production environment with no sign-in credential', () => {
    setNodeEnv('production');
    process.env.SESSION_SECRET = 'a'.repeat(48);
    process.env.APP_URL = 'https://example.test';

    const status = getEnvStatus();
    expect(status.ok).toBe(false);
    expect(status.issues.map((issue) => issue.variable)).toContain('A_E_OWNER_PASSPHRASE_HASH');
  });

  it('flags secret-looking NEXT_PUBLIC variables', () => {
    process.env.NEXT_PUBLIC_API_KEY = 'leaked';
    const status = getEnvStatus();

    expect(status.ok).toBe(false);
    expect(status.issues.map((issue) => issue.variable)).toContain('NEXT_PUBLIC_API_KEY');
  });

  it('never enables development sessions in production', () => {
    setNodeEnv('production');
    process.env.SESSION_SECRET = 'a'.repeat(48);
    process.env.A_E_ALLOW_DEV_SESSION = 'true';

    expect(getEnvStatus().capabilities.devSession).toBe(false);
    expect(getServerEnv().devSessionEnabled).toBe(false);
  });

  it('enables development sessions only outside production', () => {
    setNodeEnv('development');
    process.env.A_E_ALLOW_DEV_SESSION = 'true';

    expect(getEnvStatus().capabilities.devSession).toBe(true);
    expect(getServerEnv().devSessionEnabled).toBe(true);
  });

  it('treats empty strings as absent', () => {
    process.env.GEMINI_API_KEY = '   ';
    process.env.SESSION_SECRET = '';

    const env = getServerEnv();
    expect(env.GEMINI_API_KEY).toBeUndefined();
    expect(env.SESSION_SECRET).toBeUndefined();
    expect(getEnvStatus().capabilities.intelligenceProvider).toBe('unconfigured');
  });

  it('rejects an invalid APP_URL with a sanitised issue list', () => {
    process.env.APP_URL = 'not-a-url';
    const status = getEnvStatus();

    expect(status.ok).toBe(false);
    expect(status.issues.map((issue) => issue.variable)).toContain('APP_URL');
  });

  it('marks a configured Gemini key as unverified, never connected', () => {
    process.env.GEMINI_API_KEY = 'gemini-key-placeholder';
    expect(getEnvStatus().capabilities.intelligenceProvider).toBe('configured_unverified');
  });

  it('uses an ephemeral signing key in development and refuses in production', () => {
    setNodeEnv('development');
    const first = getSessionSecret();
    const second = getSessionSecret();
    expect(first.ephemeral).toBe(true);
    expect(second.secret).toBe(first.secret);

    resetEnvCache();
    setNodeEnv('production');
    expect(() => getSessionSecret()).toThrow(ConfigurationError);
  });
});
