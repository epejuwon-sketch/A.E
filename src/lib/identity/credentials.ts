import {
  randomBytes,
  scrypt as scryptCallback,
  timingSafeEqual,
  type ScryptOptions,
} from 'node:crypto';
import { promisify } from 'node:util';

const scrypt = promisify(scryptCallback) as unknown as (
  password: string | Buffer,
  salt: Buffer,
  keylen: number,
  options: ScryptOptions,
) => Promise<Buffer>;

const ALGORITHM = 'scrypt';
const VERSION = '1';
const SALT_BYTES = 16;
const KEY_BYTES = 32;
const SCRYPT_COST = 16384;
const SCRYPT_BLOCK_SIZE = 8;
const SCRYPT_PARALLELISM = 1;
const MIN_PASSPHRASE_LENGTH = 10;
const MAX_PASSPHRASE_LENGTH = 512;

/**
 * Encoded form: scrypt$1$<cost>$<blockSize>$<parallelism>$<salt>$<key>
 * The parameters travel with the hash so verification survives tuning changes.
 */
export async function hashPassphrase(passphrase: string): Promise<string> {
  assertPassphrase(passphrase);
  const salt = randomBytes(SALT_BYTES);
  const key = await scrypt(passphrase.normalize('NFKC'), salt, KEY_BYTES, {
    N: SCRYPT_COST,
    r: SCRYPT_BLOCK_SIZE,
    p: SCRYPT_PARALLELISM,
  });

  return [
    ALGORITHM,
    VERSION,
    SCRYPT_COST,
    SCRYPT_BLOCK_SIZE,
    SCRYPT_PARALLELISM,
    salt.toString('base64url'),
    key.toString('base64url'),
  ].join('$');
}

export function isPassphraseHash(value: string): boolean {
  const parts = value.split('$');
  return (
    parts.length === 7 &&
    parts[0] === ALGORITHM &&
    parts[1] === VERSION &&
    parts.slice(2, 5).every((part) => /^\d+$/.test(part))
  );
}

export async function verifyPassphrase(passphrase: string, encoded: string): Promise<boolean> {
  if (passphrase.length === 0 || passphrase.length > MAX_PASSPHRASE_LENGTH) return false;
  if (!isPassphraseHash(encoded)) return false;

  const [, , cost, blockSize, parallelism, saltPart, keyPart] = encoded.split('$');
  const expected = Buffer.from(keyPart ?? '', 'base64url');
  if (expected.length === 0) return false;

  try {
    const actual = await scrypt(
      passphrase.normalize('NFKC'),
      Buffer.from(saltPart ?? '', 'base64url'),
      expected.length,
      {
        N: Number(cost),
        r: Number(blockSize),
        p: Number(parallelism),
      },
    );

    return actual.length === expected.length && timingSafeEqual(actual, expected);
  } catch {
    return false;
  }
}

function assertPassphrase(passphrase: string): void {
  if (passphrase.length < MIN_PASSPHRASE_LENGTH) {
    throw new Error(`Passphrases must be at least ${MIN_PASSPHRASE_LENGTH} characters.`);
  }
  if (passphrase.length > MAX_PASSPHRASE_LENGTH) {
    throw new Error(`Passphrases must be at most ${MAX_PASSPHRASE_LENGTH} characters.`);
  }
}

export const PASSPHRASE_LIMITS = {
  minimum: MIN_PASSPHRASE_LENGTH,
  maximum: MAX_PASSPHRASE_LENGTH,
} as const;
