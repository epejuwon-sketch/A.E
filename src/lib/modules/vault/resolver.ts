import { getVaultRepository } from './repository';
import { decryptSecret, keyFingerprint } from './crypto';
import { deploymentScope } from './environment';
import type { VaultScope } from './types';

export interface ResolvedCredential {
  name: string;
  value: string;
  source: 'environment' | 'vault';
  revision: number;
}

function encryptionKey(): string | null {
  const value = process.env.A_E_TOKEN_ENCRYPTION_KEY?.trim();
  return value ? value : null;
}

/**
 * Resolution order is deliberate: deployment environment first, encrypted vault
 * second. A stored value never silently overrides a deployment-managed secret.
 */
export function resolveCredentialSync(
  ownerId: string,
  name: string,
  scope: VaultScope = deploymentScope(),
): ResolvedCredential | null {
  const environment = process.env[name]?.trim();
  if (environment) return { name, value: environment, source: 'environment', revision: 0 };

  const key = encryptionKey();
  if (!key) return null;
  try {
    const row = getVaultRepository().findActive(ownerId, name, scope);
    if (!row) return null;
    if (row.key_fingerprint !== keyFingerprint(key)) return null;
    return {
      name,
      value: decryptSecret(row.ciphertext, key),
      source: 'vault',
      revision: row.revision,
    };
  } catch {
    return null;
  }
}

export function resolveCredential(
  ownerId: string,
  name: string,
  scope: VaultScope = deploymentScope(),
): Promise<ResolvedCredential | null> {
  return Promise.resolve(resolveCredentialSync(ownerId, name, scope));
}

export function credentialRevisionSync(
  ownerId: string,
  name: string,
  scope: VaultScope = deploymentScope(),
): number {
  if (process.env[name]?.trim()) return 0;
  try {
    return getVaultRepository().findActive(ownerId, name, scope)?.revision ?? 0;
  } catch {
    return 0;
  }
}

export function storedCredentialNames(
  ownerId: string,
  scope: VaultScope = deploymentScope(),
): Set<string> {
  try {
    return new Set(
      getVaultRepository()
        .list(ownerId, false)
        .filter((row) => row.scope === scope)
        .map((row) => row.variable_name),
    );
  } catch {
    return new Set();
  }
}

export function vaultEncryptionConfigured(): boolean {
  return Boolean(encryptionKey());
}

export function vaultKeyFingerprint(): string | null {
  const key = encryptionKey();
  return key ? keyFingerprint(key) : null;
}
