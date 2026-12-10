#!/usr/bin/env node
/**
 * Generates a scrypt passphrase hash for A_E_OWNER_PASSPHRASE_HASH or
 * A_E_ADMIN_PASSPHRASE_HASH. Reads the passphrase from stdin when available so
 * it does not land in shell history.
 */
import { randomBytes, scrypt as scryptCallback, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { createInterface } from 'node:readline/promises';

const scrypt = promisify(scryptCallback);

async function readPassphrase() {
  const argument = process.argv[2];
  if (argument) return argument;

  if (!process.stdin.isTTY) {
    let data = '';
    for await (const chunk of process.stdin) data += chunk;
    return data.trim();
  }

  const rl = createInterface({ input: process.stdin, output: process.stderr });
  try {
    return (await rl.question('Passphrase: ')).trim();
  } finally {
    rl.close();
  }
}

function verify(passphrase, encoded) {
  const [, , cost, blockSize, parallelism, salt, key] = encoded.split('$');
  return scrypt(passphrase, Buffer.from(salt, 'base64url'), Buffer.from(key, 'base64url').length, {
    N: Number(cost),
    r: Number(blockSize),
    p: Number(parallelism),
  }).then((derived) => timingSafeEqual(derived, Buffer.from(key, 'base64url')));
}

const passphrase = await readPassphrase();
if (passphrase.length < 10) {
  console.error('Passphrase must be at least 10 characters.');
  process.exit(1);
}

const salt = randomBytes(16);
const key = await scrypt(passphrase.normalize('NFKC'), salt, 32, { N: 16384, r: 8, p: 1 });
const hash = [
  'scrypt',
  '1',
  16384,
  8,
  1,
  salt.toString('base64url'),
  key.toString('base64url'),
].join('$');

if (!(await verify(passphrase.normalize('NFKC'), hash))) {
  console.error('Self-verification failed; refusing to print a hash.');
  process.exit(1);
}

console.log(hash);
