#!/usr/bin/env node
/**
 * Preflight configuration check. Prints variable names and problems only —
 * never values. Exits non-zero when the target environment is unsafe.
 */
const production = (process.env.NODE_ENV ?? 'development') === 'production';
const problems = [];
const notices = [];

const secret = (process.env.SESSION_SECRET ?? '').trim();
if (production) {
  if (!secret) problems.push('SESSION_SECRET is required in production.');
  else if (secret.length < 32) problems.push('SESSION_SECRET must be at least 32 characters.');
  if (!process.env.APP_URL)
    notices.push('APP_URL is unset; production links will default to localhost.');
  if (!(process.env.APP_URL ?? '').startsWith('https://')) {
    notices.push('APP_URL is not HTTPS; production should be served over TLS.');
  }
} else if (!secret) {
  notices.push('SESSION_SECRET is unset; development will use an ephemeral key.');
}

for (const key of Object.keys(process.env)) {
  if (/^NEXT_PUBLIC_.*(KEY|SECRET|TOKEN|PASSWORD|CREDENTIAL|SESSION)/i.test(key)) {
    problems.push(`${key} looks secret and must not use the NEXT_PUBLIC_ prefix.`);
  }
}

if (process.env.GEMINI_API_KEY) {
  notices.push('GEMINI_API_KEY is present. The provider remains unverified until Prompt 03.');
}

const print = (label, items) => {
  if (items.length === 0) return;
  console.log(`${label}:`);
  for (const item of items) console.log(`  - ${item}`);
};

print('Problems', problems);
print('Notices', notices);

if (problems.length === 0) console.log('Environment check passed.');
process.exit(problems.length === 0 ? 0 : 1);
