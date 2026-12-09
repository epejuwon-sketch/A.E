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
  if (!process.env.A_E_OWNER_PASSPHRASE_HASH && !process.env.A_E_ADMIN_PASSPHRASE_HASH) {
    problems.push(
      'No owner or admin passphrase hash is configured; production sign-in would be impossible.',
    );
  }
  if (process.env.A_E_ALLOW_DEV_SESSION === 'true') {
    problems.push('A_E_ALLOW_DEV_SESSION must not be enabled in production.');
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
  notices.push(
    'GEMINI_API_KEY is present. The provider remains configured_unverified until Settings verifies it.',
  );
}

const googleKeys = [
  'GOOGLE_OAUTH_CLIENT_ID',
  'GOOGLE_OAUTH_CLIENT_SECRET',
  'A_E_TOKEN_ENCRYPTION_KEY',
];
const configuredGoogle = googleKeys.filter((key) => Boolean(process.env[key]));
if (configuredGoogle.length > 0 && configuredGoogle.length < googleKeys.length) {
  notices.push('Google Drive OAuth is partially configured; it will remain unavailable.');
}

if (process.env.A_E_SEARCH_PROVIDER === 'tavily' && !process.env.TAVILY_API_KEY) {
  notices.push(
    'A_E_SEARCH_PROVIDER=tavily is selected but TAVILY_API_KEY is unset; external search is blocked.',
  );
}

if (Boolean(process.env.CARAVAN_API_BASE_URL) !== Boolean(process.env.CARAVAN_API_TOKEN)) {
  notices.push(
    'CARAVAN_API_BASE_URL and CARAVAN_API_TOKEN must both be set; the link stays unconfigured.',
  );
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
