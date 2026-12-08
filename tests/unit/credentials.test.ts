// @vitest-environment node
import { describe, expect, it } from 'vitest';

import {
  hashPassphrase,
  isPassphraseHash,
  PASSPHRASE_LIMITS,
  verifyPassphrase,
} from '@/lib/identity/credentials';

describe('passphrase credentials', () => {
  it('hashes and verifies a passphrase', async () => {
    const hash = await hashPassphrase('correct horse battery staple');

    expect(isPassphraseHash(hash)).toBe(true);
    await expect(verifyPassphrase('correct horse battery staple', hash)).resolves.toBe(true);
  });

  it('rejects the wrong passphrase', async () => {
    const hash = await hashPassphrase('correct horse battery staple');
    await expect(verifyPassphrase('wrong horse battery staple', hash)).resolves.toBe(false);
  });

  it('salts each hash so equal passphrases differ', async () => {
    const first = await hashPassphrase('same passphrase twice');
    const second = await hashPassphrase('same passphrase twice');

    expect(first).not.toBe(second);
    await expect(verifyPassphrase('same passphrase twice', first)).resolves.toBe(true);
    await expect(verifyPassphrase('same passphrase twice', second)).resolves.toBe(true);
  });

  it('rejects malformed hashes without throwing', async () => {
    await expect(verifyPassphrase('anything', 'not-a-hash')).resolves.toBe(false);
    await expect(verifyPassphrase('anything', 'scrypt$1$1$1$1$abc$def')).resolves.toBe(false);
    await expect(verifyPassphrase('anything', '')).resolves.toBe(false);
  });

  it('refuses to hash short passphrases', async () => {
    await expect(hashPassphrase('short')).rejects.toThrow(/at least/);
    expect(PASSPHRASE_LIMITS.minimum).toBe(10);
  });
});
