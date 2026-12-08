import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';

const VERSION = 'v1';

function keyBytes(key: string): Buffer {
  return createHash('sha256').update(key, 'utf8').digest();
}

function encode(value: Buffer): string {
  return value.toString('base64url');
}

/** AES-256-GCM. The key is derived from the server-only secret. */
export function encryptSecret(value: string, key: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', keyBytes(key), iv);
  const ciphertext = Buffer.concat([cipher.update(value, 'utf8'), cipher.final()]);
  return [VERSION, encode(iv), encode(cipher.getAuthTag()), encode(ciphertext)].join('.');
}

export function decryptSecret(value: string, key: string): string {
  const parts = value.split('.');
  if (parts.length !== 4 || parts[0] !== VERSION) throw new Error('Unsupported token format.');
  const iv = Buffer.from(parts[1]!, 'base64url');
  const tag = Buffer.from(parts[2]!, 'base64url');
  const ciphertext = Buffer.from(parts[3]!, 'base64url');
  const decipher = createDecipheriv('aes-256-gcm', keyBytes(key), iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8');
}
