import { listAuthProviders } from '@/lib/identity/auth-providers';
import { readSession } from '@/lib/identity/cookies';
import { getEnvStatus } from '@/lib/platform/env';
import { noStoreJson } from '@/lib/platform/http';

export const dynamic = 'force-dynamic';

export async function GET() {
  const session = await readSession();
  const env = getEnvStatus();

  return noStoreJson({
    authenticated: Boolean(session),
    role: session?.role ?? null,
    expiresAt: session ? new Date(session.expiresAt).toISOString() : null,
    providers: listAuthProviders(),
    capabilities: {
      devSession: env.capabilities.devSession,
      ownerAuthentication: env.capabilities.ownerAuthentication,
      adminAuthentication: env.capabilities.adminAuthentication,
      oidcBoundary: env.capabilities.oidcBoundary,
    },
  });
}
