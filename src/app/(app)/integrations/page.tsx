import type { Metadata } from 'next';

import { PageHeader } from '@/components/ui/PageHeader';
import { StatusPill, type StatusTone } from '@/components/ui/StatusPill';
import { integrationCatalog } from '@/lib/modules/integrations';
import type { IntegrationCategory, IntegrationStatus } from '@/lib/modules/integrations';
import { readCaravanLinkStatus } from '@/lib/modules/caravan';
import { getDriveService, type DriveStatus } from '@/lib/modules/google-drive';
import { getPageAuth } from '@/lib/identity/page-auth';

export const metadata: Metadata = { title: 'Integrations' };
export const dynamic = 'force-dynamic';

const CATEGORY_LABELS: Record<IntegrationCategory, string> = {
  workspace: 'Workspace',
  research: 'Research',
  creation: 'Creation',
  development: 'Development',
  communication: 'Communication',
  administration: 'Administration',
};

const STATUS_LABELS: Record<IntegrationStatus, string> = {
  available: 'Available',
  planned: 'Planned',
  unconfigured: 'Unconfigured',
  configured_unverified: 'Unverified',
};

function statusTone(status: IntegrationStatus): StatusTone {
  if (status === 'available') return 'positive';
  if (status === 'unconfigured' || status === 'configured_unverified') return 'warning';
  return 'neutral';
}

export default async function IntegrationsPage() {
  const caravanLink = readCaravanLinkStatus();
  const auth = await getPageAuth();
  let driveStatus: DriveStatus | null = null;
  if (auth.session) {
    try {
      driveStatus = await getDriveService().status(auth.session.subject);
    } catch {
      driveStatus = null;
    }
  }

  const entries = integrationCatalog.map((entry) =>
    entry.id === 'google-drive'
      ? {
          ...entry,
          status:
            driveStatus?.state === 'connected'
              ? ('available' as const)
              : driveStatus && driveStatus.configured
                ? ('configured_unverified' as const)
                : ('unconfigured' as const),
          availabilityNote: driveStatus
            ? driveStatus.detail
            : auth.session
              ? 'Drive status could not be read. Settings → Memory shows the current state.'
              : 'Sign in to inspect the Drive connection. OAuth, encrypted tokens, verification and owner-selected text indexing exist.',
        }
      : entry.id === 'caravan'
        ? {
            ...entry,
            status:
              caravanLink.state === 'unconfigured'
                ? ('unconfigured' as const)
                : caravanLink.state === 'error'
                  ? ('unconfigured' as const)
                  : ('configured_unverified' as const),
            availabilityNote:
              caravanLink.state === 'unconfigured'
                ? entry.availabilityNote
                : `Credentials present at ${caravanLink.endpointHost ?? 'an unset endpoint'}; the link is not yet verified.`,
          }
        : entry,
  );

  const grouped = new Map<IntegrationCategory, typeof integrationCatalog>();
  for (const entry of entries) {
    const bucket = grouped.get(entry.category) ?? [];
    grouped.set(entry.category, [...bucket, entry]);
  }
  const connected = entries.filter((entry) => entry.status === 'available').length;

  return (
    <div className="ae-page">
      <div className="ae-page__inner ae-page__inner--wide">
        <PageHeader
          eyebrow="Connections"
          title="Integrations"
          aside={
            <StatusPill tone={connected > 0 ? 'positive' : 'neutral'}>
              {connected} connected
            </StatusPill>
          }
        >
          Everything A E can reach, with the honest state of each connection. Capabilities appear
          here as they are built, not before.
        </PageHeader>

        {[...grouped.entries()].map(([category, entries]) => (
          <section className="ae-section" key={category} aria-labelledby={`category-${category}`}>
            <h2 className="ae-section__title" id={`category-${category}`}>
              {CATEGORY_LABELS[category]}
            </h2>
            <div className="ae-card ae-card--flush">
              {entries.map((entry) => (
                <article className="ae-integration" key={entry.id}>
                  <div className="ae-integration__main">
                    <span className="ae-integration__name">{entry.name}</span>
                    <span className="ae-integration__description">{entry.description}</span>
                    <span className="ae-integration__note">{entry.availabilityNote}</span>
                  </div>
                  <StatusPill tone={statusTone(entry.status)}>
                    {STATUS_LABELS[entry.status]}
                  </StatusPill>
                </article>
              ))}
            </div>
          </section>
        ))}

        <p className="ae-fineprint" style={{ marginTop: 'var(--ae-space-6)' }}>
          CARAVAN is administered separately. A E reaches it only through an authorised API and
          never reads its database.
        </p>
      </div>
    </div>
  );
}
