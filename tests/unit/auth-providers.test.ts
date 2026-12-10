// @vitest-environment node
import { describe, expect, it } from 'vitest';

import { listAuthProviders, readPassphraseCredentials } from '@/lib/identity/auth-providers';

const VALID_HASH = 'scrypt$1$16384$8$1$b3Jhbmdlc2FsdA$3J8o6o3w0m6c1oQ5f0n8xw2m9k4p7s1t6v0y5z8a2b4';

function providerEnv(
  overrides: Record<string, string | undefined> = {},
): Record<string, string | undefined> {
  return { NODE_ENV: 'development', ...overrides };
}

describe('authentication provider inventory', () => {
  it('reports development sessions as available only outside production', () => {
    const development = listAuthProviders(
      providerEnv({ A_E_ALLOW_DEV_SESSION: 'true', NODE_ENV: 'development' }),
    ).find((provider) => provider.id === 'development');
    expect(development?.state).toBe('available');

    const production = listAuthProviders(
      providerEnv({ A_E_ALLOW_DEV_SESSION: 'true', NODE_ENV: 'production' }),
    ).find((provider) => provider.id === 'development');
    expect(production?.state).toBe('disabled');
  });

  it('reports the owner account identity without claiming enrollment', () => {
    const unconfigured = listAuthProviders(providerEnv()).find(
      (provider) => provider.id === 'owner_account',
    );
    expect(unconfigured?.state).toBe('unconfigured');

    const configured = listAuthProviders(
      providerEnv({
        A_E_OWNER_USERNAME: 'owner',
        A_E_OWNER_EMAIL: 'owner@example.test',
      }),
    ).find((provider) => provider.id === 'owner_account');
    expect(configured).toMatchObject({ state: 'configured_unverified', kind: 'account' });
    expect(configured?.detail).toMatch(/no default password/i);
  });

  it('reports unconfigured passphrases honestly', () => {
    const providers = listAuthProviders(providerEnv());
    const owner = providers.find((provider) => provider.id === 'owner_passphrase');
    const admin = providers.find((provider) => provider.id === 'admin_passphrase');

    expect(owner?.state).toBe('unconfigured');
    expect(owner?.productionReady).toBe(true);
    expect(admin?.state).toBe('unconfigured');
  });

  it('reports configured passphrases as available without exposing the hash', () => {
    const providers = listAuthProviders(
      providerEnv({
        A_E_OWNER_PASSPHRASE_HASH: VALID_HASH,
        A_E_ADMIN_PASSPHRASE_HASH: VALID_HASH,
      }),
    );

    const owner = providers.find((provider) => provider.id === 'owner_passphrase');
    const admin = providers.find((provider) => provider.id === 'admin_passphrase');

    expect(owner?.state).toBe('available');
    expect(owner?.role).toBe('member');
    expect(admin?.state).toBe('available');
    expect(admin?.role).toBe('admin');
    expect(JSON.stringify(providers)).not.toContain(VALID_HASH);
  });

  it('flags a malformed hash as unconfigured', () => {
    const owner = listAuthProviders(
      providerEnv({ A_E_OWNER_PASSPHRASE_HASH: 'plain-text-passphrase' }),
    ).find((provider) => provider.id === 'owner_passphrase');

    expect(owner?.state).toBe('unconfigured');
    expect(owner?.detail).toMatch(/scrypt/);
  });

  it('never claims the OIDC boundary is operational', () => {
    const providers = listAuthProviders(
      providerEnv({ A_E_AUTH_OIDC_ISSUER: 'https://id.example' }),
    );
    const oidc = providers.find((provider) => provider.id === 'oidc');

    expect(oidc?.state).toBe('configured_unverified');
    expect(oidc?.productionReady).toBe(false);
  });

  it('reads only non-empty credential values', () => {
    expect(readPassphraseCredentials({ A_E_OWNER_PASSPHRASE_HASH: '   ' })).toEqual({
      ownerHash: null,
      adminHash: null,
    });
  });
});
