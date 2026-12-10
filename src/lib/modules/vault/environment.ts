import { getEnvStatus } from '@/lib/platform/env';

import { CREDENTIAL_VARIABLES } from './catalog';
import type { EnvironmentVariableStatus, VaultEnvironmentStatus, VaultScope } from './types';

const APPLICATION_VARIABLES: ReadonlyArray<{
  name: string;
  label: string;
  required: boolean;
  secret: boolean;
}> = [
  { name: 'APP_URL', label: 'Application origin', required: false, secret: false },
  { name: 'SESSION_SECRET', label: 'Session signing secret', required: false, secret: true },
  {
    name: 'A_E_TOKEN_ENCRYPTION_KEY',
    label: 'Vault encryption key',
    required: false,
    secret: true,
  },
  { name: 'A_E_DATABASE_PATH', label: 'SQLite database path', required: false, secret: false },
  { name: 'A_E_JOBS_WORKER', label: 'Background worker mode', required: false, secret: false },
  {
    name: 'A_E_SEARCH_PROVIDER',
    label: 'External search selection',
    required: false,
    secret: false,
  },
  { name: 'A_E_OWNER_USERNAME', label: 'Owner username', required: false, secret: false },
  { name: 'A_E_OWNER_EMAIL', label: 'Owner email', required: false, secret: false },
];

export function deploymentScope(): VaultScope {
  const explicit = process.env.A_E_DEPLOYMENT_SCOPE;
  if (explicit === 'development' || explicit === 'staging' || explicit === 'production') {
    return explicit;
  }
  return process.env.NODE_ENV === 'production' ? 'production' : 'development';
}

function deploymentTarget(): string | null {
  if (process.env.VERCEL) return 'Vercel';
  if (process.env.NETLIFY) return 'Netlify';
  if (process.env.K_SERVICE) return 'Google Cloud Run';
  if (process.env.AWS_LAMBDA_FUNCTION_NAME) return 'AWS Lambda';
  if (process.env.FLY_APP_NAME) return 'Fly.io';
  if (process.env.RAILWAY_ENVIRONMENT) return 'Railway';
  return null;
}

function persistentStorageRisk(target: string | null): string | null {
  if (process.env.A_E_DATABASE_PATH === ':memory:') {
    return 'The database is configured as in-memory. Vault records and validation history disappear when the process restarts.';
  }
  if (target) {
    return `${target} may use an ephemeral filesystem. The encrypted SQLite vault must be placed on persistent storage, and deployment secrets should be managed by the platform.`;
  }
  return null;
}

function presentInEnvironment(name: string): boolean {
  return Boolean(process.env[name]?.trim());
}

export function readVaultEnvironmentStatus(): VaultEnvironmentStatus {
  const envStatus = getEnvStatus();
  const scope = deploymentScope();
  const target = deploymentTarget();
  const encryptionConfigured = presentInEnvironment('A_E_TOKEN_ENCRYPTION_KEY');

  const credentialVariables: EnvironmentVariableStatus[] = CREDENTIAL_VARIABLES.map((entry) => {
    const environment = presentInEnvironment(entry.name);
    return {
      name: entry.name,
      label: entry.label,
      providerId: entry.providerId,
      kind: entry.kind,
      required: entry.required,
      secret: entry.secret,
      presentInEnvironment: environment,
      storedInVault: false,
      effectiveSource: environment ? 'environment' : 'none',
      runtimeAvailable: environment,
      deploymentSecretConfigured: environment,
      restartRequired: environment,
    };
  });

  const applicationVariables: EnvironmentVariableStatus[] = APPLICATION_VARIABLES.map((entry) => {
    const environment = presentInEnvironment(entry.name);
    return {
      name: entry.name,
      label: entry.label,
      providerId: null,
      kind: 'application',
      required: entry.required,
      secret: entry.secret,
      presentInEnvironment: environment,
      storedInVault: false,
      effectiveSource: environment ? 'environment' : 'none',
      runtimeAvailable: environment,
      deploymentSecretConfigured: environment,
      restartRequired: true,
    };
  });

  return {
    scope,
    nodeEnv: envStatus.environment,
    deploymentTarget: target,
    deploymentManagedSecrets: false,
    persistentStorageRisk: persistentStorageRisk(target),
    encryptionConfigured,
    applicationIssues: envStatus.issues,
    applicationWarnings: envStatus.warnings,
    variables: [...applicationVariables, ...credentialVariables],
    detail:
      'A E reads application configuration from the process environment. Imported provider credentials are stored in the encrypted vault and resolved at request time. A E does not inject them into the deployment platform; platform-managed secrets must be configured separately.',
  };
}

export function applyVaultPresence(
  status: VaultEnvironmentStatus,
  storedNames: ReadonlySet<string>,
): VaultEnvironmentStatus {
  return {
    ...status,
    variables: status.variables.map((entry) => {
      if (!storedNames.has(entry.name)) return entry;
      const effectiveSource = entry.presentInEnvironment ? 'environment' : 'vault';
      return {
        ...entry,
        storedInVault: true,
        effectiveSource,
        runtimeAvailable: true,
        deploymentSecretConfigured: entry.presentInEnvironment,
        restartRequired: entry.presentInEnvironment,
      };
    }),
  };
}
