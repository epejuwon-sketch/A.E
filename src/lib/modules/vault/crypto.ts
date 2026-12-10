import { createHash, createHmac } from 'node:crypto';

import { decryptSecret, encryptSecret } from '@/lib/modules/google-drive/crypto';

export { decryptSecret, encryptSecret };

export function keyFingerprint(key: string): string {
  return createHash('sha256').update(`a-e-vault-key:${key}`, 'utf8').digest('hex').slice(0, 24);
}

export function valueFingerprint(key: string, name: string, value: string): string {
  return createHmac('sha256', key)
    .update(`a-e-vault-value:${name}:`, 'utf8')
    .update(value, 'utf8')
    .digest('hex');
}

export function providerCredentialFingerprint(
  key: string,
  values: ReadonlyArray<{ name: string; value: string }>,
): string {
  const sorted = [...values].sort((left, right) => left.name.localeCompare(right.name));
  const hmac = createHmac('sha256', key).update('a-e-provider-credentials:v1', 'utf8');
  for (const entry of sorted) {
    hmac.update(`\n${entry.name}:${entry.value.length}:`, 'utf8');
    hmac.update(entry.value, 'utf8');
  }
  return hmac.digest('hex');
}

/** Shows only a short suffix. Short values are fully masked. */
export function maskSecret(value: string): string {
  const trimmed = value.trim();
  if (trimmed.length <= 8) return '••••••••';
  return `••••••••${trimmed.slice(-4)}`;
}

export function maskIdentifier(value: string): string {
  const trimmed = value.trim();
  if (trimmed.length <= 16) return trimmed;
  return `${trimmed.slice(0, 8)}…${trimmed.slice(-8)}`;
}
