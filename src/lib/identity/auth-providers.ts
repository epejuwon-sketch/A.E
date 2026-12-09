import { isPassphraseHash } from './credentials';
import type { Role } from './roles';

export type AuthProviderId =
  'development' | 'owner_account' | 'owner_passphrase' | 'admin_passphrase' | 'oidc';

export type AuthProviderState = 'available' | 'unconfigured' | 'disabled' | 'configured_unverified';

export interface AuthProviderDescriptor {
  id: AuthProviderId;
  displayName: string;
  kind: 'development' | 'account' | 'passphrase' | 'oidc';
  role: Role | null;
  state: AuthProviderState;
  detail: string;
  productionReady: boolean;
}

export interface PassphraseCredentials {
  ownerHash: string | null;
  adminHash: string | null;
}

function trimmed(value: string | undefined): string | null {
  const candidate = value?.trim();
  return candidate && candidate.length > 0 ? candidate : null;
}

export function readPassphraseCredentials(
  env: Record<string, string | undefined> = process.env,
): PassphraseCredentials {
  return {
    ownerHash: trimmed(env.A_E_OWNER_PASSPHRASE_HASH),
    adminHash: trimmed(env.A_E_ADMIN_PASSPHRASE_HASH),
  };
}

/**
 * Honest inventory of authentication mechanisms. A provider is `available` only
 * when it can actually issue a session right now; an OIDC issuer being present
 * does not make the OIDC boundary operational.
 */
export function listAuthProviders(
  env: Record<string, string | undefined> = process.env,
): AuthProviderDescriptor[] {
  const production = env.NODE_ENV === 'production';
  const developmentAllowed = env.A_E_ALLOW_DEV_SESSION === 'true' && !production;
  const { ownerHash, adminHash } = readPassphraseCredentials(env);

  const passphrase = (
    id: 'owner_passphrase' | 'admin_passphrase',
    displayName: string,
    role: Role,
    hash: string | null,
  ): AuthProviderDescriptor => {
    if (!hash) {
      return {
        id,
        displayName,
        kind: 'passphrase',
        role,
        state: 'unconfigured',
        detail: `Set ${id === 'owner_passphrase' ? 'A_E_OWNER_PASSPHRASE_HASH' : 'A_E_ADMIN_PASSPHRASE_HASH'} to enable this sign-in.`,
        productionReady: true,
      };
    }

    if (!isPassphraseHash(hash)) {
      return {
        id,
        displayName,
        kind: 'passphrase',
        role,
        state: 'unconfigured',
        detail: 'The configured passphrase hash is not in the expected scrypt format.',
        productionReady: true,
      };
    }

    return {
      id,
      displayName,
      kind: 'passphrase',
      role,
      state: 'available',
      detail:
        role === 'admin'
          ? 'An administrative passphrase is configured. It grants CARAVAN access.'
          : 'The owner passphrase is configured. It grants member access.',
      productionReady: true,
    };
  };

  const ownerIdentityConfigured = Boolean(
    env.A_E_OWNER_USERNAME?.trim() && env.A_E_OWNER_EMAIL?.trim(),
  );

  return [
    {
      id: 'development',
      displayName: 'Development session',
      kind: 'development',
      role: 'member',
      state: developmentAllowed ? 'available' : 'disabled',
      detail: developmentAllowed
        ? 'Development sessions are enabled for this non-production environment.'
        : 'Development sessions are unavailable. Production requires a real credential.',
      productionReady: false,
    },
    {
      id: 'owner_account',
      displayName: 'Owner account',
      kind: 'account',
      role: 'member',
      state: ownerIdentityConfigured ? 'configured_unverified' : 'unconfigured',
      detail: ownerIdentityConfigured
        ? 'An owner identity is configured. Enrollment and password state are verified in A E; no default password exists.'
        : 'Set A_E_OWNER_USERNAME and A_E_OWNER_EMAIL, then enroll the owner account during setup.',
      productionReady: true,
    },
    passphrase('owner_passphrase', 'Owner passphrase', 'member', ownerHash),
    passphrase('admin_passphrase', 'Administrative passphrase', 'admin', adminHash),
    {
      id: 'oidc',
      displayName: 'OpenID Connect',
      kind: 'oidc',
      role: null,
      state: env.A_E_AUTH_OIDC_ISSUER ? 'configured_unverified' : 'unconfigured',
      detail: env.A_E_AUTH_OIDC_ISSUER
        ? 'An issuer is recorded, but the OIDC exchange is not implemented. No session can be issued through it.'
        : 'No identity provider is configured. This boundary is designed, not operational.',
      productionReady: false,
    },
  ];
}
