import { getEnvStatus } from '@/lib/platform/env';

import { listAuthProviders, type AuthProviderDescriptor } from './auth-providers';
import { readSession } from './cookies';
import type { Session } from './session';

export interface PageAuth {
  session: Session | null;
  providers: AuthProviderDescriptor[];
  devSessionEnabled: boolean;
  devAdminEnabled: boolean;
}

/** Shared server-side context for pages that may render the sign-in panel. */
export async function getPageAuth(): Promise<PageAuth> {
  const session = await readSession();
  const env = getEnvStatus();

  return {
    session,
    providers: listAuthProviders(),
    devSessionEnabled: env.capabilities.devSession,
    devAdminEnabled: env.capabilities.devSession && process.env.A_E_DEV_SESSION_ADMIN === 'true',
  };
}
