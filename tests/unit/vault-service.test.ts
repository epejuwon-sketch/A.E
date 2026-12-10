// @vitest-environment node
import { randomUUID } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { openDatabase, runMigrations } from '@/lib/db';
import {
  createVaultRepository,
  createVaultService,
  decryptSecret,
  type VaultAuditInput,
  type VaultService,
} from '@/lib/modules/vault';
import type { WaterflowBus } from '@/lib/modules/waterflow/bus';
import { NotFoundError, ValidationError } from '@/lib/platform/errors';

const OWNER = 'owner';
const OTHER = 'someone-else';
const KEY = 'test-encryption-key-with-at-least-32-chars';
const GEMINI_KEY = 'AIza-test-key-1234567890';

let db: DatabaseSync;
let service: VaultService;
let topics: string[];
let audits: VaultAuditInput[];
let geminiOutcome: 'verified' | 'auth_failed';

function makeService(): VaultService {
  const bus = {
    publish: (envelope: { topic: string }) => {
      topics.push(envelope.topic);
      return Promise.resolve();
    },
  } as unknown as WaterflowBus;
  return createVaultService({
    repository: createVaultRepository({ db }),
    now: () => '2026-05-01T12:00:00.000Z',
    generateId: () => randomUUID(),
    bus,
    audit: (input) => {
      audits.push(input);
    },
    validators: {
      gemini: () =>
        Promise.resolve(
          geminiOutcome === 'verified'
            ? {
                state: 'VERIFIED',
                verified: true,
                detail: 'Gemini accepted a bounded live request.',
                errorCode: null,
                latencyMs: 42,
              }
            : {
                state: 'AUTH_FAILED',
                verified: false,
                detail: 'Gemini rejected the API key.',
                errorCode: 'authentication_failed',
                latencyMs: 17,
              },
        ),
    },
  });
}

const content = [
  `GEMINI_API_KEY=${GEMINI_KEY}`,
  'GEMINI_MODEL=gemini-3.8-flash',
  'GOOGLE_OAUTH_CLIENT_ID=1234567890-test.apps.googleusercontent.com',
  'GOOGLE_OAUTH_CLIENT_SECRET=google-secret-123456',
].join('\n');

beforeEach(() => {
  process.env.A_E_TOKEN_ENCRYPTION_KEY = KEY;
  process.env.A_E_DEPLOYMENT_SCOPE = 'development';
  delete process.env.GEMINI_API_KEY;
  delete process.env.GEMINI_MODEL;
  delete process.env.GOOGLE_OAUTH_CLIENT_ID;
  delete process.env.GOOGLE_OAUTH_CLIENT_SECRET;
  db = openDatabase(':memory:');
  runMigrations(db);
  topics = [];
  audits = [];
  geminiOutcome = 'verified';
  service = makeService();
});

afterEach(() => {
  db.close();
  delete process.env.A_E_TOKEN_ENCRYPTION_KEY;
  delete process.env.A_E_DEPLOYMENT_SCOPE;
});

describe('vault service', () => {
  it('previews without returning a secret value', async () => {
    const preview = await service.previewImport(OWNER, { content, format: 'paste' });
    expect(preview.importable).toBe(4);
    expect(preview.encryptionConfigured).toBe(true);
    const gemini = preview.entries.find((entry) => entry.name === 'GEMINI_API_KEY');
    expect(gemini).toMatchObject({ supported: true, secret: true });
    expect(gemini?.maskedValue).not.toContain(GEMINI_KEY);
    expect(JSON.stringify(preview)).not.toContain(GEMINI_KEY);
    expect(JSON.stringify(preview)).not.toContain('google-secret-123456');
  });

  it('stores ciphertext, lists metadata only, and resolves the decrypted value', async () => {
    await service.importCredentials(OWNER, {
      content,
      format: 'paste',
      selected: [
        'GEMINI_API_KEY',
        'GEMINI_MODEL',
        'GOOGLE_OAUTH_CLIENT_ID',
        'GOOGLE_OAUTH_CLIENT_SECRET',
      ],
    });
    const row = db
      .prepare(`SELECT * FROM vault_credentials WHERE variable_name = 'GEMINI_API_KEY'`)
      .get() as { ciphertext: string; revision: number; key_fingerprint: string };
    expect(row.ciphertext).not.toContain(GEMINI_KEY);
    expect(decryptSecret(row.ciphertext, KEY)).toBe(GEMINI_KEY);
    expect(row.revision).toBe(1);

    const list = await service.listCredentials(OWNER);
    expect(JSON.stringify(list)).not.toContain(GEMINI_KEY);
    const listed = list.find((entry) => entry.variableName === 'GEMINI_API_KEY');
    expect(listed).toMatchObject({ unreadable: false });
    expect(listed?.maskedHint).not.toContain(GEMINI_KEY);
    expect(await service.resolveCredential(OWNER, 'GEMINI_API_KEY')).toBe(GEMINI_KEY);
    expect(await service.resolveCredential(OTHER, 'GEMINI_API_KEY')).toBeNull();
    expect(topics).toContain('credential.import.completed');
    expect(
      audits.some((entry) => entry.operation === 'import' && entry.outcome === 'success'),
    ).toBe(true);
  });

  it('does not put secret values into the local audit event trail', async () => {
    await service.importCredentials(OWNER, {
      content,
      format: 'paste',
      selected: ['GEMINI_API_KEY'],
    });
    const rows = db.prepare(`SELECT detail_json FROM vault_credential_events`).all() as Array<{
      detail_json: string;
    }>;
    expect(JSON.stringify(rows)).not.toContain(GEMINI_KEY);
    expect(JSON.stringify(audits)).not.toContain(GEMINI_KEY);
  });

  it('reports configured and unverified until a live validation succeeds', async () => {
    await service.importCredentials(OWNER, {
      content,
      format: 'paste',
      selected: ['GEMINI_API_KEY'],
    });
    const before = (await service.providerHealth(OWNER)).find(
      (entry) => entry.providerId === 'gemini',
    );
    expect(before).toMatchObject({
      configured: true,
      state: 'CONFIGURED',
      verified: false,
      usable: false,
      missingCredentials: [],
      vaultManaged: ['GEMINI_API_KEY'],
    });

    const after = await service.validateProvider(OWNER, 'gemini');
    expect(after).toMatchObject({
      state: 'VERIFIED',
      verified: true,
      usable: true,
      errorCode: null,
      latencyMs: 42,
    });
    expect(topics).toContain('credential.validation.completed');
    expect(topics).toContain('provider.activated');
    expect(
      audits.some((entry) => entry.operation === 'validate' && entry.outcome === 'success'),
    ).toBe(true);
  });

  it('reports a real authentication failure without activating the provider', async () => {
    geminiOutcome = 'auth_failed';
    await service.importCredentials(OWNER, {
      content,
      format: 'paste',
      selected: ['GEMINI_API_KEY'],
    });
    const provider = await service.validateProvider(OWNER, 'gemini');
    expect(provider).toMatchObject({
      state: 'AUTH_FAILED',
      verified: false,
      usable: false,
      errorCode: 'authentication_failed',
    });
    expect(topics).toContain('credential.validation.failed');
    expect(topics).toContain('provider.deactivated');
  });

  it('requires exact replacement confirmation and preserves the previous record', async () => {
    await service.importCredentials(OWNER, {
      content,
      format: 'paste',
      selected: ['GEMINI_API_KEY'],
    });
    const next = `GEMINI_API_KEY=AIza-new-key-1234567890`;
    const preview = await service.previewImport(OWNER, { content: next, format: 'paste' });
    expect(preview.requiresConfirmation).toBe(true);

    await expect(
      service.importCredentials(OWNER, {
        content: next,
        format: 'paste',
        selected: ['GEMINI_API_KEY'],
      }),
    ).rejects.toBeInstanceOf(ValidationError);
    expect(await service.resolveCredential(OWNER, 'GEMINI_API_KEY')).toBe(GEMINI_KEY);

    await expect(
      service.importCredentials(OWNER, {
        content: next,
        format: 'paste',
        selected: ['GEMINI_API_KEY'],
        confirmReplace: true,
        confirmReplacements: ['GEMINI_MODEL'],
      }),
    ).rejects.toBeInstanceOf(ValidationError);
    expect(await service.resolveCredential(OWNER, 'GEMINI_API_KEY')).toBe(GEMINI_KEY);

    const result = await service.importCredentials(OWNER, {
      content: next,
      format: 'paste',
      selected: ['GEMINI_API_KEY'],
      confirmReplace: true,
      confirmReplacements: ['GEMINI_API_KEY'],
    });
    expect(result.replaced).toEqual(['GEMINI_API_KEY']);
    expect(await service.resolveCredential(OWNER, 'GEMINI_API_KEY')).toBe(
      'AIza-new-key-1234567890',
    );
    expect(await service.credentialRevision(OWNER, 'GEMINI_API_KEY')).toBe(2);
    const statuses = db
      .prepare(
        `SELECT status, revision FROM vault_credentials WHERE variable_name = ? ORDER BY revision`,
      )
      .all('GEMINI_API_KEY') as Array<{ status: string; revision: number }>;
    expect(statuses).toEqual([
      { status: 'replaced', revision: 1 },
      { status: 'active', revision: 2 },
    ]);
    expect(topics).toContain('credential.replaced');
  });

  it('revokes only after the exact variable name is confirmed', async () => {
    await service.importCredentials(OWNER, {
      content,
      format: 'paste',
      selected: ['GEMINI_API_KEY'],
    });
    await expect(
      service.revokeCredential(OWNER, 'GEMINI_API_KEY', { confirmation: 'gemini_api_key' }),
    ).rejects.toBeInstanceOf(ValidationError);
    expect(await service.resolveCredential(OWNER, 'GEMINI_API_KEY')).toBe(GEMINI_KEY);

    await service.revokeCredential(OWNER, 'GEMINI_API_KEY', { confirmation: 'GEMINI_API_KEY' });
    expect(await service.resolveCredential(OWNER, 'GEMINI_API_KEY')).toBeNull();
    expect(topics).toContain('credential.revoked');
    expect(
      (await service.providerHealth(OWNER)).find((entry) => entry.providerId === 'gemini'),
    ).toMatchObject({ configured: false, state: 'NOT_CONFIGURED' });
    expect(
      (await service.listCredentials(OWNER, { includeRevoked: true })).find(
        (entry) => entry.variableName === 'GEMINI_API_KEY',
      )?.status,
    ).toBe('revoked');
  });

  it('keeps credentials owner-scoped and marks vault presence in environment status', async () => {
    await service.importCredentials(OWNER, {
      content,
      format: 'paste',
      selected: ['GEMINI_API_KEY'],
    });
    expect(await service.listCredentials(OTHER)).toEqual([]);
    expect(await service.resolveCredential(OTHER, 'GEMINI_API_KEY')).toBeNull();
    const environment = await service.environmentStatus(OWNER);
    expect(environment.variables.find((entry) => entry.name === 'GEMINI_API_KEY')).toMatchObject({
      storedInVault: true,
      effectiveSource: 'vault',
      runtimeAvailable: true,
      deploymentSecretConfigured: false,
    });
    expect(
      environment.variables.find((entry) => entry.name === 'A_E_TOKEN_ENCRYPTION_KEY'),
    ).toMatchObject({ effectiveSource: 'environment' });
  });

  it('rejects unknown providers and imports with no usable selection', async () => {
    await expect(service.validateProvider(OWNER, 'not-a-provider')).rejects.toBeInstanceOf(
      NotFoundError,
    );
    await expect(
      service.importCredentials(OWNER, {
        content: 'UNSUPPORTED_TOKEN=abcdefghijklmnop',
        format: 'paste',
        selected: ['UNSUPPORTED_TOKEN'],
      }),
    ).rejects.toBeInstanceOf(ValidationError);
  });

  it('rejects an encryption key shorter than 32 characters', async () => {
    process.env.A_E_TOKEN_ENCRYPTION_KEY = 'too-short';
    const preview = await service.previewImport(OWNER, { content, format: 'paste' });
    expect(preview.encryptionConfigured).toBe(false);
    expect(preview.errors.join(' ')).toContain('shorter than 32 characters');
    await expect(
      service.importCredentials(OWNER, {
        content,
        format: 'paste',
        selected: ['GEMINI_API_KEY'],
      }),
    ).rejects.toThrow('A_E_TOKEN_ENCRYPTION_KEY');
  });

  it('reports missing encryption as a blocking configuration error', async () => {
    delete process.env.A_E_TOKEN_ENCRYPTION_KEY;
    const preview = await service.previewImport(OWNER, { content, format: 'paste' });
    expect(preview.encryptionConfigured).toBe(false);
    expect(preview.errors.join(' ')).toContain('A_E_TOKEN_ENCRYPTION_KEY is missing');
    await expect(
      service.importCredentials(OWNER, {
        content,
        format: 'paste',
        selected: ['GEMINI_API_KEY'],
      }),
    ).rejects.toThrow('A_E_TOKEN_ENCRYPTION_KEY');
  });
});
