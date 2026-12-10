import { z } from 'zod';

import { ConfigurationError } from './errors';

const emptyToUndefined = (value: unknown): unknown =>
  typeof value === 'string' && value.trim() === '' ? undefined : value;

const optionalString = (minimum = 1) =>
  z.preprocess(emptyToUndefined, z.string().min(minimum).optional());

const flag = z
  .preprocess(emptyToUndefined, z.enum(['true', 'false']).default('false'))
  .transform((value) => value === 'true');

const integer = (minimum: number, maximum: number, fallback: number) =>
  z.preprocess(
    emptyToUndefined,
    z.coerce.number().int().min(minimum).max(maximum).default(fallback),
  );

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  APP_URL: z.preprocess(emptyToUndefined, z.url().default('http://localhost:3000')),
  A_E_TRUST_PROXY: flag,
  LOG_LEVEL: z.preprocess(
    emptyToUndefined,
    z.enum(['debug', 'info', 'warn', 'error']).default('info'),
  ),
  SESSION_SECRET: optionalString(32),
  GEMINI_API_KEY: optionalString(8),
  GEMINI_MODEL: z.preprocess(emptyToUndefined, z.string().min(1).default('gemini-3.8-flash')),
  GEMINI_IMAGE_MODEL: z.preprocess(
    emptyToUndefined,
    z.string().min(1).default('imagen-4.0-generate-001'),
  ),
  GEMINI_IMAGE_EDIT_MODEL: optionalString(1),
  GEMINI_IMAGE_TIMEOUT_MS: integer(10_000, 300_000, 120_000),
  GEMINI_IMAGE_MAX_OUTPUTS: integer(1, 4, 2),
  GEMINI_TTS_MODEL: optionalString(1),
  GEMINI_TTS_TIMEOUT_MS: integer(10_000, 300_000, 120_000),
  GEMINI_TTS_MAX_CHARS: integer(100, 20_000, 4_000),
  GEMINI_API_BASE_URL: z.preprocess(emptyToUndefined, z.url().optional()),
  GEMINI_TIMEOUT_MS: integer(5_000, 300_000, 90_000),
  GEMINI_VERIFY_TIMEOUT_MS: integer(2_000, 60_000, 15_000),
  GEMINI_MAX_OUTPUT_TOKENS: integer(64, 8_192, 2_048),
  GEMINI_THINKING_LEVEL: z.preprocess(
    emptyToUndefined,
    z.enum(['minimal', 'low', 'medium', 'high']).default('low'),
  ),
  GEMINI_EMBEDDING_MODEL: z.preprocess(
    emptyToUndefined,
    z.string().min(1).default('gemini-embedding-001'),
  ),
  GEMINI_EMBEDDING_DIMENSIONS: integer(128, 3_072, 768),
  GEMINI_CONTEXT_MESSAGES: integer(2, 100, 20),
  GEMINI_MAX_INPUT_CHARS: integer(2_000, 200_000, 24_000),
  GEMINI_MAX_CONCURRENCY: integer(1, 8, 2),
  GEMINI_REQUESTS_PER_MINUTE: integer(1, 120, 20),
  MEMORY_RETRIEVAL_LIMIT: integer(1, 20, 6),
  MEMORY_CONTEXT_CHARS: integer(1_000, 40_000, 6_000),
  DOCUMENT_MAX_BYTES: integer(64_000, 20 * 1024 * 1024, 5 * 1024 * 1024),
  A_E_KNOWLEDGE_CONTEXT_RECORDS: integer(1, 30, 10),
  A_E_KNOWLEDGE_CONTEXT_CHARS: integer(1_000, 40_000, 8_000),
  A_E_KNOWLEDGE_CONTEXT_PER_CATEGORY: integer(1, 10, 4),
  A_E_KNOWLEDGE_STALE_DAYS: integer(30, 3_650, 365),
  A_E_KNOWLEDGE_MAX_CHUNKS: integer(10, 2_000, 500),
  A_E_KNOWLEDGE_EMBEDDING_BATCH: integer(1, 64, 16),
  A_E_KNOWLEDGE_EMBEDDING_MAX_CHARS: integer(100, 4_000, 2_000),
  PLAN_MAX_TASKS: integer(3, 20, 12),
  PLAN_CONTEXT_CHARS: integer(2_000, 40_000, 12_000),
  PLAN_APPROVAL_TTL_MINUTES: integer(15, 10_080, 1_440),
  PLAN_TASK_INTERRUPTED_MINUTES: integer(5, 1_440, 15),
  A_E_PLAN_RATE_LIMIT: z.preprocess(emptyToUndefined, z.coerce.number().int().min(1).optional()),
  A_E_WORKSPACES_ROOT: z.preprocess(
    emptyToUndefined,
    z.string().min(1).default('.data/workspaces'),
  ),
  A_E_WORKSPACE_STORAGE_LIMIT_BYTES: integer(64_000, 1_073_741_824, 52_428_800),
  A_E_WORKSPACE_FILE_LIMIT: integer(10, 5_000, 500),
  A_E_WORKSPACE_FILE_SIZE_LIMIT_BYTES: integer(1_024, 5_242_880, 262_144),
  A_E_DEVELOPMENT_IMAGE: z.preprocess(
    emptyToUndefined,
    z.string().min(1).default('node:24-alpine'),
  ),
  A_E_DEVELOPMENT_DOCKER_HOST: optionalString(1),
  A_E_DEVELOPMENT_COMMAND_TIMEOUT_MS: integer(5_000, 300_000, 120_000),
  A_E_DEVELOPMENT_COMMAND_MEMORY_MB: integer(64, 4_096, 512),
  A_E_DEVELOPMENT_COMMAND_CPUS: z.preprocess(
    emptyToUndefined,
    z.coerce.number().min(0.1).max(4).default(1),
  ),
  A_E_DEVELOPMENT_PREVIEW_PROVIDER: optionalString(1),
  A_E_PREVIEW_PROVIDER: z.preprocess(emptyToUndefined, z.string().min(1).default('docker')),
  A_E_PREVIEW_ROOT: z.preprocess(emptyToUndefined, z.string().min(1).default('.data/previews')),
  A_E_PREVIEW_TTL_MINUTES: integer(5, 1_440, 60),
  A_E_PREVIEW_MAX_ACTIVE_PER_OWNER: integer(1, 10, 2),
  A_E_PREVIEW_MEMORY_MB: integer(64, 2_048, 256),
  A_E_PREVIEW_CPUS: z.preprocess(emptyToUndefined, z.coerce.number().min(0.1).max(4).default(0.5)),
  A_E_PREVIEW_PIDS_LIMIT: integer(16, 512, 64),
  A_E_PREVIEW_DISK_MB: integer(32, 4_096, 256),
  A_E_PREVIEW_STARTUP_TIMEOUT_MS: integer(2_000, 120_000, 20_000),
  A_E_PREVIEW_HEALTH_TIMEOUT_MS: integer(1_000, 30_000, 5_000),
  A_E_PREVIEW_VERIFY_TIMEOUT_MS: integer(5_000, 120_000, 30_000),
  A_E_PREVIEW_GRANT_TTL_SECONDS: integer(60, 3_600, 300),
  A_E_PREVIEW_RATE_LIMIT: integer(10, 1_000, 120),
  A_E_DEPENDENCY_NETWORK: z.enum(['none', 'host']).default('none'),
  A_E_DEPENDENCY_REGISTRY: z.preprocess(
    emptyToUndefined,
    z.string().url().default('https://registry.npmjs.org'),
  ),
  A_E_DEPENDENCY_TIMEOUT_MS: integer(30_000, 600_000, 180_000),
  A_E_DEPENDENCY_MEMORY_MB: integer(128, 4_096, 1_024),
  A_E_DEPENDENCY_CPUS: z.preprocess(emptyToUndefined, z.coerce.number().min(0.1).max(4).default(1)),
  A_E_DEPENDENCY_PIDS_LIMIT: integer(16, 512, 128),
  A_E_DEPENDENCY_DISK_MB: integer(64, 2_048, 512),
  A_E_DEVELOPMENT_SERVICE_TIMEOUT_MS: integer(1_000, 120_000, 20_000),
  A_E_BROWSER_IMAGE: z.preprocess(
    emptyToUndefined,
    z.string().min(1).default('mcr.microsoft.com/playwright:v1.65.2-noble'),
  ),
  A_E_BROWSER_ROOT: z.preprocess(emptyToUndefined, z.string().min(1).default('.data/browser')),
  A_E_BROWSER_TTL_MINUTES: integer(1, 240, 30),
  A_E_BROWSER_MAX_ACTIVE_PER_OWNER: integer(1, 10, 2),
  A_E_BROWSER_MEMORY_MB: integer(128, 4_096, 1_024),
  A_E_BROWSER_CPUS: z.preprocess(emptyToUndefined, z.coerce.number().min(0.1).max(4).default(1)),
  A_E_BROWSER_PIDS_LIMIT: integer(32, 1_024, 128),
  A_E_BROWSER_NAVIGATION_TIMEOUT_MS: integer(2_000, 60_000, 15_000),
  A_E_BROWSER_ACTION_TIMEOUT_MS: integer(500, 30_000, 5_000),
  A_E_BROWSER_MAX_WORKFLOW_STEPS: integer(1, 30, 30),
  A_E_BROWSER_MAX_PAGE_ELEMENTS: integer(20, 500, 200),
  A_E_BROWSER_MAX_TEXT_CHARS: integer(1_000, 100_000, 20_000),
  A_E_BROWSER_ALLOW_EXTERNAL: flag,
  A_E_ATTACHMENTS_ROOT: z.preprocess(
    emptyToUndefined,
    z.string().min(1).default('.data/attachments'),
  ),
  A_E_ATTACHMENT_MAX_IMAGE_BYTES: integer(64_000, 20 * 1024 * 1024, 10 * 1024 * 1024),
  A_E_ATTACHMENT_MAX_AUDIO_BYTES: integer(64_000, 25 * 1024 * 1024, 10 * 1024 * 1024),
  A_E_ATTACHMENT_MAX_DOCUMENT_BYTES: integer(64_000, 30 * 1024 * 1024, 20 * 1024 * 1024),
  A_E_ATTACHMENT_MAX_VIDEO_BYTES: integer(1_000_000, 1024 * 1024 * 1024, 200 * 1024 * 1024),
  A_E_ATTACHMENT_MAX_MODEL_BYTES: integer(1_000_000, 200 * 1024 * 1024, 50 * 1024 * 1024),
  A_E_ATTACHMENT_MAX_PER_MESSAGE: integer(1, 8, 4),
  A_E_ATTACHMENT_MAX_AUDIO_SECONDS: integer(5, 300, 60),
  A_E_AUDIO_MAX_SOURCE_SECONDS: integer(5, 3_600, 600),
  A_E_THREE_RATE_LIMIT: integer(1, 240, 60),
  A_E_THREE_PAGE_SIZE: integer(1, 100, 24),
  A_E_GAME_RATE_LIMIT: integer(1, 240, 60),
  A_E_GAME_PAGE_SIZE: integer(1, 100, 24),
  A_E_GAME_RUNTIME_MAX_BYTES: integer(1_048_576, 50 * 1024 * 1024, 20 * 1024 * 1024),
  A_E_GAME_BUILD_MAX_BYTES: integer(1_048_576, 50 * 1024 * 1024, 15 * 1024 * 1024),
  A_E_SEARCH_PROVIDER: z.enum(['none', 'tavily']).default('none'),
  TAVILY_API_KEY: optionalString(8),
  A_E_RESEARCH_MAX_QUESTIONS: integer(3, 20, 10),
  A_E_RESEARCH_MAX_QUERIES: integer(1, 20, 8),
  A_E_RESEARCH_MAX_SOURCES: integer(1, 30, 12),
  A_E_RESEARCH_MAX_RESULTS_PER_QUERY: integer(1, 20, 6),
  A_E_RESEARCH_MAX_PAGE_BYTES: integer(64_000, 2_000_000, 750_000),
  A_E_RESEARCH_MAX_CONTENT_CHARS: integer(1_000, 50_000, 12_000),
  A_E_RESEARCH_MAX_EVIDENCE_PER_SOURCE: integer(1, 10, 4),
  A_E_RESEARCH_TIMEOUT_MS: integer(3_000, 60_000, 15_000),
  A_E_RESEARCH_MAX_REDIRECTS: integer(1, 10, 5),
  A_E_RESEARCH_CONCURRENCY: integer(1, 8, 3),
  A_E_RESEARCH_MAX_RETRIES: integer(0, 3, 1),
  A_E_RESEARCH_STALE_DAYS: integer(30, 3_650, 365),
  A_E_RESEARCH_RATE_LIMIT: integer(1, 120, 10),
  A_E_RESEARCH_MAX_MONITORS: integer(1, 100, 20),
  A_E_INVESTIGATION_MAX_STAGES: integer(2, 12, 8),
  A_E_INVESTIGATION_MAX_QUERIES: integer(1, 40, 16),
  A_E_INVESTIGATION_MAX_SOURCES: integer(1, 60, 24),
  A_E_INVESTIGATION_MAX_RETRIEVALS: integer(1, 60, 24),
  A_E_INVESTIGATION_MAX_EXECUTION_MS: integer(10_000, 900_000, 180_000),
  A_E_INVESTIGATION_MAX_CONCURRENCY: integer(1, 4, 1),
  A_E_INVESTIGATION_MAX_FOLLOWUP_ROUNDS: integer(0, 5, 2),
  A_E_INVESTIGATION_MAX_CONTENT_CHARS: integer(10_000, 1_000_000, 200_000),
  A_E_INVESTIGATION_MAX_RETRIES: integer(0, 3, 1),
  A_E_SKILLFORGE_VALIDATION_TTL_DAYS: integer(1, 365, 90),
  A_E_SKILLFORGE_RATE_LIMIT: integer(1, 120, 20),
  A_E_VIGIL_RATE_LIMIT: integer(1, 120, 30),
  A_E_ATTACHMENT_AUDIO_RETENTION_DAYS: integer(1, 3_650, 30),
  A_E_ATTACHMENT_CLEANUP_BATCH: integer(1, 1_000, 100),
  A_E_ATTACHMENT_CLEANUP_MAX_ATTEMPTS: integer(1, 20, 5),
  A_E_MULTIMODAL_MAX_IMAGE_PARTS: integer(0, 6, 2),
  A_E_MULTIMODAL_RATE_LIMIT: integer(1, 120, 12),
  A_E_MEDIA_PAGE_SIZE: integer(1, 100, 24),
  A_E_STUDIO_RATE_LIMIT: integer(1, 240, 60),
  A_E_STUDIO_PAGE_SIZE: integer(1, 100, 24),
  A_E_VIDEO_RATE_LIMIT: integer(1, 240, 60),
  A_E_VIDEO_PAGE_SIZE: integer(1, 100, 24),
  A_E_VIDEO_MAX_PROJECT_SECONDS: integer(10, 900, 300),
  A_E_VIDEO_MAX_SOURCE_SECONDS: integer(10, 3_600, 600),
  A_E_VIDEO_FILMSTRIP_FRAMES: integer(1, 16, 8),
  A_E_VIDEO_THUMBNAIL_MAX_WIDTH: integer(128, 1_920, 960),
  A_E_VIDEO_DERIVED_MAX_PER_PROJECT: integer(8, 512, 128),
  A_E_VIDEO_DERIVED_MAX_PER_SOURCE: integer(1, 128, 32),
  A_E_NARRATION_MAX_SCRIPT_CHARS: integer(500, 50_000, 10_000),
  A_E_SERVICE_TTL_MINUTES: integer(5, 1_440, 120),
  A_E_SERVICE_MEMORY_MB: integer(64, 2_048, 512),
  A_E_SERVICE_CPUS: z.preprocess(emptyToUndefined, z.coerce.number().min(0.1).max(4).default(1)),
  A_E_SERVICE_PIDS_LIMIT: integer(16, 512, 128),
  A_E_TOKEN_ENCRYPTION_KEY: optionalString(32),
  A_E_DEPLOYMENT_SCOPE: z.preprocess(
    emptyToUndefined,
    z.enum(['development', 'staging', 'production']).optional(),
  ),
  A_E_CREDENTIAL_IMPORT_MAX_BYTES: integer(1_024, 1_048_576, 262_144),
  A_E_CREDENTIAL_RATE_LIMIT: integer(1, 240, 30),
  A_E_EMAIL_LOOKBACK_DAYS: integer(30, 3_650, 365),
  A_E_EMAIL_RETENTION_DAYS: integer(1, 3_650, 365),
  A_E_EMAIL_SCAN_MAX_MESSAGES: integer(1, 2_000, 300),
  A_E_EMAIL_MAX_ACCOUNTS: integer(1, 20, 5),
  A_E_EMAIL_RATE_LIMIT: integer(1, 120, 12),
  GOOGLE_OAUTH_CLIENT_ID: optionalString(8),
  GOOGLE_OAUTH_CLIENT_SECRET: optionalString(8),
  GOOGLE_OAUTH_REDIRECT_URI: z.preprocess(emptyToUndefined, z.url().optional()),
  GOOGLE_CLOUD_SERVICE_ACCOUNT_JSON: optionalString(32),
  GOOGLE_ADS_DEVELOPER_TOKEN: optionalString(8),
  GOOGLE_ADS_LOGIN_CUSTOMER_ID: optionalString(3),
  GOOGLE_ADS_API_VERSION: optionalString(2),
  GOOGLE_MAPS_API_KEY: optionalString(8),
  GOOGLE_MAPS_API_KEY_CIPHERTEXT: optionalString(8),
  GOOGLE_CLOUD_PROJECT_ALLOWLIST: z.preprocess(
    emptyToUndefined,
    z
      .string()
      .regex(/^[a-z][a-z0-9-]{4,28}[a-z0-9](,[a-z][a-z0-9-]{4,28}[a-z0-9])*$/)
      .optional(),
  ),
  CARAVAN_API_BASE_URL: z.preprocess(emptyToUndefined, z.url().optional()),
  CARAVAN_API_TOKEN: optionalString(8),
  A_E_ALLOW_DEV_SESSION: flag,
  A_E_DEV_SESSION_ADMIN: flag,
  A_E_DATABASE_PATH: optionalString(1),
  A_E_OWNER_PASSPHRASE_HASH: optionalString(16),
  A_E_ADMIN_PASSPHRASE_HASH: optionalString(16),
  A_E_OWNER_USERNAME: z.preprocess(emptyToUndefined, z.string().min(1).max(80).optional()),
  A_E_OWNER_EMAIL: z.preprocess(emptyToUndefined, z.email().max(320).optional()),
  A_E_OWNER_DISPLAY_NAME: z.preprocess(emptyToUndefined, z.string().min(1).max(120).optional()),
  A_E_OWNER_PREFERRED_NAME: z.preprocess(emptyToUndefined, z.string().min(1).max(120).optional()),
  A_E_OWNER_BOOTSTRAP_TOKEN: optionalString(32),
  A_E_OWNER_TIME_ZONE: z.preprocess(emptyToUndefined, z.string().min(1).default('UTC')),
  A_E_OWNER_LANGUAGE: z.preprocess(emptyToUndefined, z.string().min(2).default('en')),
  A_E_AUTH_OIDC_ISSUER: optionalString(1),
  A_E_CHAT_RATE_LIMIT: z.preprocess(emptyToUndefined, z.coerce.number().int().min(1).optional()),
});

export type Env = z.infer<typeof envSchema> & {
  /** Dev sessions are structurally impossible in production, regardless of the flag. */
  devSessionEnabled: boolean;
};

export interface EnvIssue {
  variable: string;
  message: string;
}

export type ProviderConfiguration = 'unconfigured' | 'configured_unverified';
export type LinkConfiguration = 'unconfigured' | 'configured_unverified';
export type SessionSigning = 'configured' | 'ephemeral' | 'missing';

export interface EnvStatus {
  ok: boolean;
  environment: Env['NODE_ENV'];
  issues: EnvIssue[];
  warnings: EnvIssue[];
  capabilities: {
    intelligenceProvider: ProviderConfiguration;
    caravanLink: LinkConfiguration;
    sessionSigning: SessionSigning;
    devSession: boolean;
    conversationDatabase: 'configured';
    ownerAuthentication: boolean;
    ownerAccountBootstrap: boolean;
    adminAuthentication: boolean;
    oidcBoundary: boolean;
  };
}

const SECRETISH_PUBLIC_VARIABLE = /^NEXT_PUBLIC_.*(KEY|SECRET|TOKEN|PASSWORD|CREDENTIAL|SESSION)/i;

let cached: Env | null = null;
let cachedStatus: EnvStatus | null = null;
let ephemeralSecret: string | null = null;

function randomSecret(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(48));
  return Buffer.from(bytes).toString('base64');
}

function readEnvironmentName(value: string | undefined): Env['NODE_ENV'] {
  return value === 'production' || value === 'test' || value === 'development'
    ? value
    : 'development';
}

export function resetEnvCache(): void {
  cached = null;
  cachedStatus = null;
  ephemeralSecret = null;
}

/** Parses and validates the server environment. Throws a sanitised configuration error. */
export function getServerEnv(): Env {
  if (cached) return cached;

  const parsed = envSchema.safeParse(process.env);

  if (!parsed.success) {
    const issues = parsed.error.issues.map((issue) => ({
      variable: issue.path.join('.') || 'environment',
      message: issue.message,
    }));
    throw new ConfigurationError('Invalid server environment.', { issues });
  }

  const env: Env = {
    ...parsed.data,
    devSessionEnabled: parsed.data.A_E_ALLOW_DEV_SESSION && parsed.data.NODE_ENV !== 'production',
  };

  cached = env;
  return env;
}

/** Non-throwing view of configuration health. Never includes secret values. */
export function getEnvStatus(): EnvStatus {
  if (cachedStatus) return cachedStatus;

  const parsed = envSchema.safeParse(process.env);

  if (!parsed.success) {
    cachedStatus = {
      ok: false,
      environment: readEnvironmentName(process.env.NODE_ENV),
      issues: parsed.error.issues.map((issue) => ({
        variable: issue.path.join('.') || 'environment',
        message: issue.message,
      })),
      warnings: [],
      capabilities: {
        intelligenceProvider: 'unconfigured',
        caravanLink: 'unconfigured',
        sessionSigning: 'missing',
        devSession: false,
        conversationDatabase: 'configured',
        ownerAuthentication: false,
        ownerAccountBootstrap: false,
        adminAuthentication: false,
        oidcBoundary: false,
      },
    };
    return cachedStatus;
  }

  const env = parsed.data;
  const issues: EnvIssue[] = [];
  const warnings: EnvIssue[] = [];
  const isProduction = env.NODE_ENV === 'production';

  for (const key of Object.keys(process.env)) {
    if (SECRETISH_PUBLIC_VARIABLE.test(key)) {
      issues.push({
        variable: key,
        message:
          'Secret-looking variables must not use the NEXT_PUBLIC_ prefix; Next.js inlines them into browser bundles.',
      });
    }
  }

  if (!env.SESSION_SECRET) {
    if (isProduction) {
      issues.push({
        variable: 'SESSION_SECRET',
        message: 'Required in production (minimum 32 characters).',
      });
    } else {
      warnings.push({
        variable: 'SESSION_SECRET',
        message:
          'Not set. An ephemeral key will be generated; sessions end when the process restarts.',
      });
    }
  }

  if (isProduction && !env.APP_URL.startsWith('https://')) {
    warnings.push({ variable: 'APP_URL', message: 'Production should be served over HTTPS.' });
  }

  const ownerIdentityConfigured = Boolean(env.A_E_OWNER_USERNAME && env.A_E_OWNER_EMAIL);
  if (
    isProduction &&
    !env.A_E_OWNER_PASSPHRASE_HASH &&
    !env.A_E_ADMIN_PASSPHRASE_HASH &&
    !ownerIdentityConfigured
  ) {
    issues.push({
      variable: 'A_E_OWNER_PASSPHRASE_HASH',
      message: 'Configure an owner account identity or at least one passphrase hash in production.',
    });
  }

  const sessionSigning: SessionSigning = env.SESSION_SECRET
    ? 'configured'
    : isProduction
      ? 'missing'
      : 'ephemeral';

  cachedStatus = {
    ok: issues.length === 0,
    environment: env.NODE_ENV,
    issues,
    warnings,
    capabilities: {
      intelligenceProvider: env.GEMINI_API_KEY ? 'configured_unverified' : 'unconfigured',
      caravanLink:
        env.CARAVAN_API_BASE_URL && env.CARAVAN_API_TOKEN
          ? 'configured_unverified'
          : 'unconfigured',
      sessionSigning,
      devSession: env.A_E_ALLOW_DEV_SESSION && !isProduction,
      conversationDatabase: 'configured',
      ownerAuthentication: Boolean(env.A_E_OWNER_PASSPHRASE_HASH || ownerIdentityConfigured),
      ownerAccountBootstrap: Boolean(env.A_E_OWNER_USERNAME && env.A_E_OWNER_EMAIL),
      adminAuthentication: Boolean(env.A_E_ADMIN_PASSPHRASE_HASH),
      oidcBoundary: Boolean(env.A_E_AUTH_OIDC_ISSUER),
    },
  };

  return cachedStatus;
}

/**
 * Returns the HMAC key used to sign session cookies. In development a missing
 * secret produces an ephemeral key so the app still runs; production refuses.
 */
export function getSessionSecret(): { secret: string; ephemeral: boolean } {
  const env = getServerEnv();
  if (env.SESSION_SECRET) return { secret: env.SESSION_SECRET, ephemeral: false };

  if (env.NODE_ENV === 'production') {
    throw new ConfigurationError('SESSION_SECRET is required in production.');
  }

  ephemeralSecret ??= randomSecret();
  return { secret: ephemeralSecret, ephemeral: true };
}

export function isProduction(): boolean {
  return getServerEnv().NODE_ENV === 'production';
}
