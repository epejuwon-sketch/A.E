import type { Metadata } from 'next';
import Link from 'next/link';

import { CredentialManager } from '@/components/settings/CredentialManager';
import { PageHeader } from '@/components/ui/PageHeader';
import { StatusPill } from '@/components/ui/StatusPill';
import { OWNER_ID } from '@/lib/modules/account';
import {
  getVaultService,
  type ProviderHealth,
  type VaultCredentialMetadata,
  type VaultEnvironmentStatus,
  type VaultStatus,
} from '@/lib/modules/vault';
import { getPageAuth } from '@/lib/identity/page-auth';

export const metadata: Metadata = { title: 'Credential vault' };
export const dynamic = 'force-dynamic';

export default async function CredentialPage() {
  const auth = await getPageAuth();
  if (!auth.session || auth.session.subject !== OWNER_ID) {
    return (
      <div className="ae-page">
        <div className="ae-page__inner">
          <PageHeader eyebrow="Owner security" title="Credential vault">
            Credential management is owner-only. Sign in with the owner account to continue.
          </PageHeader>
          <div className="ae-card">
            <p className="ae-card__body">
              No credential value is shown on this page without an owner session. A E never stores
              credentials in source control or browser storage.
            </p>
            <div className="ae-card__footer">
              <Link href="/settings" className="ae-button ae-button--sm ae-button--quiet">
                Back to settings
              </Link>
            </div>
          </div>
        </div>
      </div>
    );
  }

  const service = getVaultService();
  let status: VaultStatus;
  let credentials: VaultCredentialMetadata[];
  let providers: ProviderHealth[];
  let environment: VaultEnvironmentStatus;
  try {
    [status, credentials, providers, environment] = await Promise.all([
      service.status(auth.session.subject),
      service.listCredentials(auth.session.subject, { includeRevoked: true }),
      service.providerHealth(auth.session.subject),
      service.environmentStatus(auth.session.subject),
    ]);
  } catch {
    return (
      <div className="ae-page">
        <div className="ae-page__inner">
          <PageHeader eyebrow="Owner security" title="Credential vault">
            The vault could not be read. No credential value is displayed or inferred.
          </PageHeader>
          <div className="ae-card">
            <p className="ae-card__body">
              Check the database and <code>A_E_TOKEN_ENCRYPTION_KEY</code> configuration, then
              reload. A E does not fall back to plaintext storage.
            </p>
            <div className="ae-card__footer">
              <Link href="/settings" className="ae-button ae-button--sm ae-button--quiet">
                Back to settings
              </Link>
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="ae-page">
      <div className="ae-page__inner ae-page__inner--wide">
        <PageHeader
          eyebrow="Owner security"
          title="Credential vault"
          aside={
            <StatusPill tone={status.encryptionConfigured ? 'positive' : 'danger'}>
              {status.encryptionConfigured ? 'encrypted' : 'encryption key missing'}
            </StatusPill>
          }
        >
          Import provider credentials once, keep them encrypted at rest, and distinguish a saved
          credential from a genuinely verified provider. Secret values never return to this browser.
        </PageHeader>
        <div className="ae-inline ae-vault__back">
          <Link href="/settings" className="ae-button ae-button--sm ae-button--quiet">
            Settings
          </Link>
          <Link href="/integrations" className="ae-button ae-button--sm ae-button--quiet">
            Integrations
          </Link>
        </div>
        <CredentialManager
          initialStatus={status}
          initialCredentials={credentials}
          initialProviders={providers}
          initialEnvironment={environment}
        />
      </div>
    </div>
  );
}
