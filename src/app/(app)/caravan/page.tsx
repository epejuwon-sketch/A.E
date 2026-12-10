import type { Metadata } from 'next';
import Link from 'next/link';

import { CaravanLinkCheck } from '@/components/caravan/CaravanLinkCheck';
import { PageHeader } from '@/components/ui/PageHeader';
import { StatusPill } from '@/components/ui/StatusPill';
import { canAccessCaravan } from '@/lib/identity/authz';
import { readSession } from '@/lib/identity/cookies';
import { readCaravanLinkStatus } from '@/lib/modules/caravan';

export const metadata: Metadata = { title: 'CARAVAN' };

export default async function CaravanPage() {
  const session = await readSession();
  const link = readCaravanLinkStatus();

  if (!canAccessCaravan(session)) {
    return (
      <div className="ae-page">
        <div className="ae-page__inner">
          <PageHeader
            eyebrow="Administration"
            title="Funding operations"
            aside={<StatusPill tone="warning">Restricted</StatusPill>}
          >
            This is a private administrative area. It requires the administrative role and is
            separate from ordinary assistant access.
          </PageHeader>

          <div className="ae-card">
            <h2 className="ae-card__title">Access not granted</h2>
            <p className="ae-card__body">
              {session
                ? `Your current session holds the "${session.role}" role. Administrative access is required.`
                : 'No session is active, so no administrative access exists.'}{' '}
              CARAVAN data is never shown to an unprivileged request.
            </p>
            <div className="ae-card__footer">
              <Link className="ae-button ae-button--sm" href="/settings">
                Session settings
              </Link>
            </div>
          </div>

          <div className="ae-card" style={{ marginTop: 'var(--ae-space-5)' }}>
            <h2 className="ae-card__title">Separation of systems</h2>
            <p className="ae-card__body">
              CARAVAN keeps its own repository, database, runtime and deployment. A E reaches it
              only through CARAVAN’s authorised API. No database credentials or direct connections
              exist in this codebase.
            </p>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="ae-page">
      <div className="ae-page__inner">
        <PageHeader
          eyebrow="Administration"
          title="Funding operations"
          aside={<StatusPill tone="positive">Authorised</StatusPill>}
        >
          A private view for CARAVAN funding operations. A E holds no funding data of its own; it
          asks CARAVAN through the authorised API.
        </PageHeader>

        <div className="ae-card">
          <h2 className="ae-card__title">CARAVAN link</h2>
          <p className="ae-card__body">
            Credentials are read from the server environment. The link stays unverified until a live
            request succeeds.
          </p>
          <div className="ae-card__footer">
            <CaravanLinkCheck initial={link} />
          </div>
        </div>

        <div className="ae-card ae-card--flush" style={{ marginTop: 'var(--ae-space-5)' }}>
          <div className="ae-rows">
            <div className="ae-row">
              <span className="ae-row__label">Link state</span>
              <span className="ae-row__value">{link.state.replaceAll('_', ' ')}</span>
            </div>
            <div className="ae-row">
              <span className="ae-row__label">Endpoint host</span>
              <span className="ae-row__value ae-row__value--mono">
                {link.endpointHost ?? 'not configured'}
              </span>
            </div>
            <div className="ae-row">
              <span className="ae-row__label">Data path</span>
              <span className="ae-row__value">Authorised API only</span>
            </div>
            <div className="ae-row">
              <span className="ae-row__label">Funding data</span>
              <span className="ae-row__value">Not loaded in this foundation prompt</span>
            </div>
          </div>
        </div>

        <p className="ae-fineprint" style={{ marginTop: 'var(--ae-space-5)' }}>
          Direct database access is structurally absent. Funding operations arrive in a later prompt
          through this same API boundary.
        </p>
      </div>
    </div>
  );
}
