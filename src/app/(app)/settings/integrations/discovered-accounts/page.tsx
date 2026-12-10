import type { Metadata } from 'next';
import Link from 'next/link';

import { EmailDiscoveryDashboard } from '@/components/email-intelligence/EmailDiscoveryDashboard';
import { PageHeader } from '@/components/ui/PageHeader';
import { StatusPill } from '@/components/ui/StatusPill';
import { getPageAuth } from '@/lib/identity/page-auth';
import { OWNER_ID } from '@/lib/modules/account';
import {
  getEmailIntelligenceService,
  type EmailIntelligenceStatus,
} from '@/lib/modules/email-intelligence';

export const metadata: Metadata = { title: 'Discovered accounts' };
export const dynamic = 'force-dynamic';

function bannerFor(params: Record<string, string | string[] | undefined>): string | null {
  const outcome = typeof params.email === 'string' ? params.email : null;
  const reason = typeof params.reason === 'string' ? params.reason.slice(0, 80) : 'unknown';
  if (outcome === 'connected') {
    return 'Gmail returned from consent. A real read-only Gmail API check passed before the account was marked connected.';
  }
  if (outcome === 'incomplete') {
    return 'Google consent completed without the required read-only Gmail scope. The account is not connected.';
  }
  if (outcome === 'unverified') {
    return 'Google consent completed, but Gmail API access could not be verified. The account is not marked connected.';
  }
  if (outcome === 'denied') {
    return 'Google consent was cancelled or denied. No email access was granted.';
  }
  if (outcome === 'signin_required') {
    return 'Sign in again before completing Gmail consent.';
  }
  if (outcome === 'invalid_callback') {
    return 'Google returned an incomplete callback. No email account was connected.';
  }
  if (outcome === 'error') return `Gmail connection failed: ${reason}.`;
  return null;
}

export default async function DiscoveredAccountsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const auth = await getPageAuth();
  const params = await searchParams;
  if (!auth.session || auth.session.subject !== OWNER_ID) {
    return (
      <div className="ae-page">
        <div className="ae-page__inner">
          <PageHeader eyebrow="Owner integration" title="Discovered accounts">
            Email intelligence is owner-only. Sign in with the owner account to connect an email
            address or review discoveries.
          </PageHeader>
          <div className="ae-card">
            <p className="ae-card__body">
              No email evidence is shown without an owner session. A E never stores an email
              password or asks you to paste an OAuth token.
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

  let status: EmailIntelligenceStatus;
  try {
    status = await getEmailIntelligenceService().status(auth.session.subject);
  } catch {
    return (
      <div className="ae-page">
        <div className="ae-page__inner">
          <PageHeader eyebrow="Owner integration" title="Discovered accounts">
            Email intelligence could not be read. No discovery or connection state is inferred.
          </PageHeader>
          <div className="ae-card">
            <p className="ae-card__body">
              Check the database and token encryption key, then reload. A E does not fall back to
              plaintext token storage or invented discoveries.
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
          eyebrow="Owner integration"
          title="Discovered accounts"
          aside={
            <StatusPill tone={status.summary.connectedAccounts > 0 ? 'positive' : 'neutral'}>
              {status.summary.connectedAccounts} email account
              {status.summary.connectedAccounts === 1 ? '' : 's'} connected
            </StatusPill>
          }
        >
          Discover which online services appear to be associated with your authorised email
          addresses. A discovered account is evidence, not access, and never becomes a connected
          integration automatically.
        </PageHeader>
        <div className="ae-inline ae-vault__back">
          <Link href="/settings" className="ae-button ae-button--sm ae-button--quiet">
            Settings
          </Link>
          <Link href="/integrations" className="ae-button ae-button--sm ae-button--quiet">
            Integrations
          </Link>
          <Link
            href="/settings/integrations/credentials"
            className="ae-button ae-button--sm ae-button--quiet"
          >
            Credential vault
          </Link>
        </div>
        <EmailDiscoveryDashboard initialStatus={status} initialBanner={bannerFor(params)} />
      </div>
    </div>
  );
}
