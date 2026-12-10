import type { Metadata } from 'next';
import Link from 'next/link';

import { GoogleCloudPanel } from '@/components/integrations/GoogleCloudPanel';
import { GoogleDigitalPanel } from '@/components/integrations/GoogleDigitalPanel';
import { GoogleIntegrationHub } from '@/components/integrations/GoogleIntegrationHub';
import { GooglePersonalPanel } from '@/components/integrations/GooglePersonalPanel';
import { GoogleWorkspacePanel } from '@/components/integrations/GoogleWorkspacePanel';
import { PageHeader } from '@/components/ui/PageHeader';
import { StatusPill, type StatusTone } from '@/components/ui/StatusPill';
import { integrationCatalog } from '@/lib/modules/integrations';
import type { IntegrationCategory, IntegrationStatus } from '@/lib/modules/integrations';
import { readCaravanLinkStatus } from '@/lib/modules/caravan';
import { getDriveService, type DriveStatus } from '@/lib/modules/google-drive';
import {
  getGoogleCloudService,
  CLOUD_OPERATIONS,
  type CloudStatus,
} from '@/lib/modules/google-cloud';
import {
  getGoogleDigitalService,
  DIGITAL_OPERATIONS,
  type DigitalStatus,
} from '@/lib/modules/google-digital';
import { getPageAuth } from '@/lib/identity/page-auth';
import { getGoogleIntegrationService, type GoogleIntegrationStatus } from '@/lib/modules/google';
import {
  getPersonalService,
  PERSONAL_OPERATIONS,
  type PersonalStatus,
} from '@/lib/modules/google-personal';
import { getWorkspaceService, type WorkspaceStatus } from '@/lib/modules/google-workspace';
import { getJobService } from '@/lib/modules/jobs';
import type { JobRecord } from '@/lib/modules/jobs/types';
import { OWNER_ID } from '@/lib/modules/account';

export const metadata: Metadata = { title: 'Integrations' };
export const dynamic = 'force-dynamic';

const CATEGORY_LABELS: Record<IntegrationCategory, string> = {
  workspace: 'Workspace',
  research: 'Research',
  creation: 'Creation',
  development: 'Development',
  communication: 'Communication',
  administration: 'Administration',
  digital: 'Digital intelligence',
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

export default async function IntegrationsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const caravanLink = readCaravanLinkStatus();
  const auth = await getPageAuth();
  const params = await searchParams;
  let googleStatus: GoogleIntegrationStatus | null = null;
  let workspaceStatus: WorkspaceStatus | null = null;
  let workspaceJobs: JobRecord[] = [];
  let personalStatus: PersonalStatus | null = null;
  let personalJobs: JobRecord[] = [];
  let cloudStatus: CloudStatus | null = null;
  let cloudJobs: JobRecord[] = [];
  let digitalStatus: DigitalStatus | null = null;
  let digitalJobs: JobRecord[] = [];
  if (auth.session?.subject === OWNER_ID) {
    try {
      [googleStatus, workspaceStatus, personalStatus, cloudStatus, digitalStatus] =
        await Promise.all([
          getGoogleIntegrationService().status(auth.session.subject),
          getWorkspaceService().status(auth.session.subject),
          getPersonalService().status(auth.session.subject),
          getGoogleCloudService().status(auth.session.subject),
          getGoogleDigitalService().status(auth.session.subject),
        ]);
      const jobs = await getJobService().listJobs(auth.session.subject, { limit: 100, offset: 0 });
      const personalTypes = new Set(PERSONAL_OPERATIONS.map((entry) => entry.operation));
      const cloudTypes = new Set(CLOUD_OPERATIONS.map((entry) => entry.operation));
      const digitalTypes = new Set(DIGITAL_OPERATIONS.map((entry) => entry.operation));
      workspaceJobs = jobs.items
        .filter(
          (job) =>
            job.jobType.startsWith('google.') &&
            !personalTypes.has(job.jobType) &&
            !cloudTypes.has(job.jobType) &&
            !digitalTypes.has(job.jobType),
        )
        .slice(0, 20);
      personalJobs = jobs.items.filter((job) => personalTypes.has(job.jobType)).slice(0, 20);
      cloudJobs = jobs.items.filter((job) => cloudTypes.has(job.jobType)).slice(0, 20);
      digitalJobs = jobs.items.filter((job) => digitalTypes.has(job.jobType)).slice(0, 20);
    } catch {
      googleStatus = null;
      workspaceStatus = null;
      workspaceJobs = [];
      personalStatus = null;
      personalJobs = [];
      cloudStatus = null;
      cloudJobs = [];
      digitalStatus = null;
      digitalJobs = [];
    }
  }
  const googleParam = typeof params.google === 'string' ? params.google : null;
  const googleReason = typeof params.reason === 'string' ? params.reason : null;
  const googleBanner =
    googleParam === 'connected'
      ? 'Google returned from consent. Review the actual service state below.'
      : googleParam === 'denied'
        ? 'Google consent was cancelled or denied. No access was granted.'
        : googleParam === 'error'
          ? `Google connection failed: ${googleReason ?? 'unknown reason'}.`
          : googleParam === 'signin_required'
            ? 'Sign in again before completing Google consent.'
            : null;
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

        {auth.session?.subject === OWNER_ID ? (
          <div className="ae-card ae-vault__back">
            <div>
              <h2 className="ae-card__title">Provider credentials</h2>
              <p className="ae-card__body">
                Import API keys and OAuth client credentials into the encrypted vault. A saved key
                is not a verified connection; each provider must pass its own live check.
              </p>
            </div>
            <div className="ae-card__footer">
              <Link
                href="/settings/integrations/credentials"
                className="ae-button ae-button--sm ae-button--primary"
              >
                Open credential vault
              </Link>
            </div>
          </div>
        ) : null}

        {auth.session?.subject === OWNER_ID ? (
          <div className="ae-card">
            <div>
              <h2 className="ae-card__title">Email account discovery</h2>
              <p className="ae-card__body">
                Connect Gmail with read-only access to discover services that may be associated with
                your email address. A discovered service is evidence, not access, and never becomes
                a connected integration automatically.
              </p>
            </div>
            <div className="ae-card__footer">
              <Link
                href="/settings/integrations/discovered-accounts"
                className="ae-button ae-button--sm ae-button--primary"
              >
                Open discovered accounts
              </Link>
            </div>
          </div>
        ) : null}

        {workspaceStatus ? (
          <GoogleWorkspacePanel initialStatus={workspaceStatus} initialJobs={workspaceJobs} />
        ) : null}

        {personalStatus ? (
          <GooglePersonalPanel initialStatus={personalStatus} initialJobs={personalJobs} />
        ) : null}

        {digitalStatus ? (
          <GoogleDigitalPanel initialStatus={digitalStatus} initialJobs={digitalJobs} />
        ) : null}

        {cloudStatus ? (
          <GoogleCloudPanel initialStatus={cloudStatus} initialJobs={cloudJobs} />
        ) : null}

        {googleStatus ? (
          <GoogleIntegrationHub initialStatus={googleStatus} connectedBanner={googleBanner} />
        ) : (
          <div className="ae-card">
            <h2 className="ae-card__title">Google Integrations</h2>
            <p className="ae-card__body">
              Sign in as the owner to configure the Google OAuth application and connect services.
            </p>
          </div>
        )}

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
