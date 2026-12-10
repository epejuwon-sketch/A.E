import type { Metadata } from 'next';
import Link from 'next/link';

import { SessionControls } from '@/components/auth/SessionControls';
import { OwnerAccountPanel } from '@/components/settings/OwnerAccountPanel';
import { MemoryManager } from '@/components/settings/MemoryManager';
import { WorkspaceManager } from '@/components/settings/WorkspaceManager';
import { BrowserAutomationPanel } from '@/components/settings/BrowserAutomationPanel';
import { MotionPreference } from '@/components/settings/MotionPreference';
import { VoicePreferencesPanel } from '@/components/settings/VoicePreferencesPanel';
import { ProviderVerification } from '@/components/settings/ProviderVerification';
import { PageHeader } from '@/components/ui/PageHeader';
import { StatusPill } from '@/components/ui/StatusPill';

import { getPageAuth } from '@/lib/identity/page-auth';
import {
  getOwnerService,
  OWNER_ID,
  type AccountEvent,
  type OwnerBootstrapStatus,
  type OwnerProfile,
  type OwnerSessionView,
} from '@/lib/modules/account';
import { listCapabilities } from '@/lib/modules/capabilities';
import {
  getBusinessIntelligenceService,
  type BusinessStatus,
} from '@/lib/modules/business-intelligence';
import { getBusinessExecutionService } from '@/lib/modules/business-execution';
import { getBusinessOperationsService } from '@/lib/modules/business-operations';
import { getGrowthOperationsService } from '@/lib/modules/growth-operations';
import { getDocumentRepository, type DocumentRecord } from '@/lib/modules/documents';
import {
  getEmailIntelligenceService,
  type EmailIntelligenceStatus,
} from '@/lib/modules/email-intelligence';
import { getDriveService, type DriveStatus } from '@/lib/modules/google-drive';
import { getGoogleOAuthConfigView } from '@/lib/modules/google';
import { getGoogleCloudService, googleCloudCapabilityContext } from '@/lib/modules/google-cloud';
import {
  getGoogleDigitalService,
  googleDigitalCapabilityContext,
} from '@/lib/modules/google-digital';
import { getPersonalService, personalCapabilityContext } from '@/lib/modules/google-personal';
import { getWorkspaceService, workspaceCapabilityContext } from '@/lib/modules/google-workspace';
import { getJobService } from '@/lib/modules/jobs';
import { getMemoryRepository, type MemoryRecord } from '@/lib/modules/memory';
import { getPlanningService, type PlanningStatus } from '@/lib/modules/planning';
import { getResearchService, type ResearchStatusSummary } from '@/lib/modules/research';
import { getSkillforgeService, skillNeedsProvider } from '@/lib/modules/skillforge';
import { getDevelopmentService } from '@/lib/modules/development/workspace/service';
import { getBrowserService } from '@/lib/modules/browser/service';
import type { DevelopmentStatus } from '@/lib/modules/development/types';
import { getConversationRepository } from '@/lib/modules/conversation';
import { readCaravanLinkStatus } from '@/lib/modules/caravan';
import { getDefaultProvider } from '@/lib/modules/intelligence';
import { getMultimodalService, type MultimodalStatus } from '@/lib/modules/multimodal';
import { getEnvStatus } from '@/lib/platform/env';
import { getVaultService, type ProviderHealth, type VaultStatus } from '@/lib/modules/vault';
import { APP_VERSION } from '@/lib/version';

export const metadata: Metadata = { title: 'Settings' };
export const dynamic = 'force-dynamic';

function Row({
  label,
  children,
  mono = false,
}: {
  label: string;
  children: React.ReactNode;
  mono?: boolean;
}) {
  return (
    <div className="ae-row">
      <span className="ae-row__label">{label}</span>
      <span className={mono ? 'ae-row__value ae-row__value--mono' : 'ae-row__value'}>
        {children}
      </span>
    </div>
  );
}

function providerStateTone(state: string): 'positive' | 'neutral' | 'warning' {
  if (state === 'available') return 'positive';
  if (state === 'configured_unverified') return 'warning';
  return 'neutral';
}

export default async function SettingsPage() {
  const auth = await getPageAuth();
  const [provider, storage, jobs] = await Promise.all([
    getDefaultProvider().status(),
    getConversationRepository().describe(),
    getJobService().status(OWNER_ID),
  ]);
  const env = getEnvStatus();
  const caravan = readCaravanLinkStatus();
  let multimodal: MultimodalStatus | null = null;
  if (auth.session) {
    try {
      multimodal = await getMultimodalService().status(auth.session.subject);
    } catch {
      // Multimodal settings remain explicit about an unavailable inspection.
    }
  }
  let memories: MemoryRecord[] = [];
  let memoryTotal = 0;
  let documents: DocumentRecord[] = [];
  let planning: PlanningStatus = {
    storage: {
      state: 'unavailable',
      detail: 'Planning storage has not been inspected.',
      planCount: 0,
      taskCount: 0,
    },
    providerState: provider.state,
    providerUsable: provider.usable,
    registeredCapabilities: 0,
    pendingApprovals: 0,
    activePlans: 0,
    blockedTasks: 0,
    recentFailures: 0,
    executionSupport: 'none',
    detail: 'Planning status is unavailable.',
  };
  let development: DevelopmentStatus | null = null;
  let research: ResearchStatusSummary | null = null;
  let businessStatus: BusinessStatus | null = null;
  let operationsStatus: Awaited<
    ReturnType<ReturnType<typeof getBusinessOperationsService>['status']>
  > | null = null;
  let executionStatus: Awaited<
    ReturnType<ReturnType<typeof getBusinessExecutionService>['status']>
  > | null = null;
  let growthStatus: Awaited<
    ReturnType<ReturnType<typeof getGrowthOperationsService>['status']>
  > | null = null;
  let skills: Awaited<ReturnType<ReturnType<typeof getSkillforgeService>['status']>> | null = null;
  let browserRuntimeReady = false;
  let ownerProfile: OwnerProfile | null = null;
  let ownerSessions: OwnerSessionView[] = [];
  let ownerActivity: AccountEvent[] = [];
  let ownerBootstrap: OwnerBootstrapStatus = {
    ownerExists: false,
    status: null,
    enrollmentRequired: true,
    bootstrapTokenConfigured: Boolean(process.env.A_E_OWNER_BOOTSTRAP_TOKEN),
    usernamePrefill: null,
    emailPrefill: null,
    displayNamePrefill: null,
  };
  let googleConfigured = false;
  let vaultStatus: VaultStatus | null = null;
  let credentialProviders: ProviderHealth[] = [];
  let emailStatus: EmailIntelligenceStatus | null = null;
  let workspaceContext: ReturnType<typeof workspaceCapabilityContext> | undefined;
  let personalContext: ReturnType<typeof personalCapabilityContext> | undefined;
  let cloudContext: ReturnType<typeof googleCloudCapabilityContext> | undefined;
  let digitalContext: ReturnType<typeof googleDigitalCapabilityContext> | undefined;
  let drive: DriveStatus = {
    state: 'unconfigured',
    configured: false,
    connected: false,
    verified: false,
    detail: 'Sign in to inspect the Google Drive connection.',
    accountLabel: null,
    scopes: [],
    connectedAt: null,
    lastVerifiedAt: null,
    missing: [],
    indexedDocuments: 0,
  };
  if (auth.session) {
    try {
      const [
        memoryList,
        driveStatus,
        documentList,
        planningStatus,
        developmentStatus,
        browserStatus,
        researchStatus,
        googleConfig,
        workspaceStatus,
        personalStatus,
        cloudStatus,
        digitalStatus,
        businessStatusResult,
        operationsStatusResult,
        executionStatusResult,
        growthStatusResult,
      ] = await Promise.all([
        getMemoryRepository().list(auth.session.subject, { includePending: true, limit: 100 }),
        getDriveService().status(auth.session.subject),
        getDocumentRepository().list(auth.session.subject, 100),
        getPlanningService().status(auth.session.subject),
        getDevelopmentService().status(),
        getBrowserService().status(),
        getResearchService().status(auth.session.subject),
        getGoogleOAuthConfigView(),
        getWorkspaceService().status(auth.session.subject),
        getPersonalService().status(auth.session.subject),
        getGoogleCloudService().status(auth.session.subject),
        getGoogleDigitalService().status(auth.session.subject),
        getBusinessIntelligenceService().status(auth.session.subject),
        getBusinessOperationsService().status(auth.session.subject),
        getBusinessExecutionService().status(auth.session.subject),
        getGrowthOperationsService().status(auth.session.subject),
      ]);
      memories = memoryList.items;
      memoryTotal = memoryList.total;
      drive = driveStatus;
      documents = documentList.items;
      planning = planningStatus;
      development = developmentStatus;
      browserRuntimeReady = browserStatus.state === 'ready';
      research = researchStatus;
      googleConfigured = googleConfig.configured;
      workspaceContext = workspaceCapabilityContext(workspaceStatus);
      personalContext = personalCapabilityContext(personalStatus);
      cloudContext = googleCloudCapabilityContext(cloudStatus);
      digitalContext = googleDigitalCapabilityContext(digitalStatus);
      businessStatus = businessStatusResult;
      operationsStatus = operationsStatusResult;
      executionStatus = executionStatusResult;
      growthStatus = growthStatusResult;
    } catch {
      // Settings must remain readable when an optional store is unavailable.
    }
    try {
      skills = await getSkillforgeService().status(auth.session.subject);
    } catch {
      // Skillforge remains unavailable without taking the other settings surfaces down.
    }
  }

  if (auth.session?.subject === OWNER_ID) {
    try {
      const vault = getVaultService();
      [vaultStatus, credentialProviders] = await Promise.all([
        vault.status(auth.session.subject),
        vault.providerHealth(auth.session.subject),
      ]);
    } catch {
      vaultStatus = null;
      credentialProviders = [];
    }
    try {
      emailStatus = await getEmailIntelligenceService().status(auth.session.subject);
    } catch {
      emailStatus = null;
    }
    try {
      const ownerService = getOwnerService();
      await ownerService.ensureProfile();
      [ownerProfile, ownerSessions, ownerActivity, ownerBootstrap] = await Promise.all([
        ownerService.getProfile(),
        ownerService.sessions(auth.session.sessionId),
        ownerService.activity(25),
        ownerService.bootstrapStatus(),
      ]);
    } catch {
      // The account panel reports the missing state rather than blocking Settings.
    }
  }

  const capabilities = listCapabilities({
    provider,
    storageReady: storage.state === 'ready',
    memoryReady: storage.state === 'ready',
    documentsReady: storage.state === 'ready',
    driveConfigured: drive.configured,
    driveState: drive.state,
    googleConfigured,
    ...(workspaceContext ? { workspace: workspaceContext } : {}),
    ...(personalContext ? { personal: personalContext } : {}),
    ...(cloudContext ? { cloud: cloudContext } : {}),
    ...(digitalContext ? { digital: digitalContext } : {}),
    ...(businessStatus
      ? {
          business: {
            storageReady: businessStatus.storage.state === 'ready',
            researchAvailable: businessStatus.research.available,
            researchVerified: businessStatus.research.verified,
            providerUsable: businessStatus.research.available,
          },
        }
      : {}),
    ...(operationsStatus
      ? { operations: { storageReady: operationsStatus.storage.state === 'ready' } }
      : {}),
    ...(executionStatus
      ? {
          execution: {
            storageReady: executionStatus.storage.state === 'ready',
            enabledActions: executionStatus.enabledCapabilities,
            workerState: executionStatus.jobsWorker === 'disabled' ? 'disabled' : 'running',
          },
        }
      : {}),
    ...(growthStatus
      ? {
          growth: {
            storageReady: growthStatus.storage.state === 'ready',
            campaignCount: growthStatus.campaigns,
            externalChannelsAvailable: 0,
          },
        }
      : {}),
    ...(emailStatus
      ? {
          email: {
            storageReady: storage.state === 'ready',
            oauthConfigured: emailStatus.config.configured,
            encryptionConfigured: vaultStatus?.encryptionConfigured ?? false,
            connectedAccounts: emailStatus.summary.connectedAccounts,
            verifiedAccounts: emailStatus.accounts.filter((account) => account.verified).length,
            discoveryCount: emailStatus.summary.discoveredServices,
            jobsReady: storage.state === 'ready',
          },
        }
      : {}),
    ...(multimodal
      ? {
          multimodal: {
            imageState: multimodal.imageGeneration.state,
            imageConfigured: multimodal.imageGeneration.configured,
            imageAvailable: multimodal.imageGeneration.available,
            imageVerified: multimodal.imageGeneration.state === 'verified',
            imageModel: multimodal.imageGeneration.model,
            editModel: multimodal.imageGeneration.editModel,
            storageReady: storage.state === 'ready',
          },
        }
      : {}),
    ...(skills
      ? {
          skills: {
            records: skills.activeSkills.map((skill) => {
              const providerReady = !skillNeedsProvider(skill.type) || skills.provider.usable;
              return {
                id: skill.id,
                name: skill.name,
                description: skill.description,
                status: !providerReady
                  ? 'unavailable'
                  : skill.health === 'healthy'
                    ? 'operational'
                    : skill.health === 'degraded'
                      ? 'configured_unverified'
                      : 'unavailable',
                runnable: skill.runnable && providerReady,
                version: skill.activeVersion ?? skill.latestVersion,
                permissions: skill.permissions,
                risk: skill.permissions.includes('financial_or_consequential')
                  ? 'critical'
                  : skill.permissions.some((permission) =>
                        [
                          'file_write',
                          'external_api',
                          'google_workspace',
                          'business_system',
                          'network',
                        ].includes(permission),
                      )
                    ? 'high'
                    : 'low',
                approvalPolicy: 'task',
              };
            }),
          },
        }
      : {}),
    development: development
      ? {
          storageReady: development.storage.state === 'ready',
          commandReady: development.commandRunner.state === 'ready',
          previewState: development.preview.state,
        }
      : undefined,
    browser: { runtimeReady: browserRuntimeReady },
    ...(vaultStatus
      ? {
          credentials: {
            storageReady: vaultStatus.storageReady,
            encryptionConfigured: vaultStatus.encryptionConfigured,
            configuredProviders: vaultStatus.providersConfigured,
            verifiedProviders: vaultStatus.providersVerified,
          },
        }
      : {}),
    jobs: {
      storageReady: jobs.storage.state === 'ready',
      workerState:
        jobs.worker.state === 'running'
          ? 'running'
          : jobs.worker.state === 'error'
            ? 'error'
            : 'disabled',
    },
    research: research
      ? {
          storageReady: research.storage.state === 'ready',
          searchConfigured: research.searchProvider.configured,
          searchVerified: research.searchProvider.verified,
          searchAvailable: research.searchProvider.available,
        }
      : undefined,
  });

  return (
    <div className="ae-page">
      <div className="ae-page__inner">
        <PageHeader eyebrow="Control" title="Settings">
          Configuration, access and environment. A E reports what is true now, not what is planned.
        </PageHeader>

        <section className="ae-section" aria-labelledby="settings-owner">
          <h2 className="ae-section__title" id="settings-owner">
            Owner account
          </h2>
          <p className="ae-fineprint">
            Profile, password, sessions and account activity. Identity changes require the current
            password; ordinary members cannot reach this owner surface.
          </p>
          <OwnerAccountPanel
            initialProfile={ownerProfile}
            initialSessions={ownerSessions}
            initialActivity={ownerActivity}
            bootstrap={ownerBootstrap}
          />
        </section>

        <section className="ae-section" aria-labelledby="settings-credentials">
          <h2 className="ae-section__title" id="settings-credentials">
            Credential vault
          </h2>
          <div className="ae-card ae-card--flush">
            <div className="ae-rows">
              <Row label="Encrypted storage">
                <span className="ae-inline">
                  <StatusPill
                    tone={
                      vaultStatus?.encryptionConfigured
                        ? 'positive'
                        : vaultStatus
                          ? 'warning'
                          : 'neutral'
                    }
                  >
                    {vaultStatus?.encryptionConfigured
                      ? 'available'
                      : vaultStatus
                        ? 'encryption key missing'
                        : 'unavailable'}
                  </StatusPill>
                  <Link
                    href="/settings/integrations/credentials"
                    className="ae-button ae-button--sm ae-button--quiet"
                  >
                    Open credential centre
                  </Link>
                </span>
              </Row>
              <Row label="Stored credentials">
                {vaultStatus
                  ? `${vaultStatus.activeCredentials} active · ${vaultStatus.revokedCredentials} revoked`
                  : 'unavailable'}
              </Row>
              <Row label="Providers">
                {vaultStatus
                  ? `${vaultStatus.providersConfigured} configured · ${vaultStatus.providersVerified} verified`
                  : 'unavailable'}
              </Row>
              <Row label="Honest state">
                <span className="ae-fineprint">
                  A saved credential is not a verified provider. Only a bounded live check moves a
                  provider to VERIFIED.
                </span>
              </Row>
            </div>
          </div>
          {credentialProviders.some((entry) => entry.state === 'AUTH_FAILED') ? (
            <p
              className="ae-fineprint ae-fineprint--danger"
              style={{ marginTop: 'var(--ae-space-3)' }}
            >
              {credentialProviders
                .filter((entry) => entry.state === 'AUTH_FAILED')
                .map((entry) => entry.name)
                .join(', ')}{' '}
              rejected the stored credentials.
            </p>
          ) : null}
        </section>

        <section className="ae-section" aria-labelledby="settings-email-intelligence">
          <h2 className="ae-section__title" id="settings-email-intelligence">
            Email intelligence
          </h2>
          <div className="ae-card">
            <div>
              <h3 className="ae-card__title">Discovered accounts</h3>
              <p className="ae-card__body">
                Connect Gmail with read-only access and review services that may be associated with
                your email addresses. Discovery is separate from connection and grants no access to
                the discovered service.
              </p>
            </div>
            <div className="ae-card__footer">
              <Link
                href="/settings/integrations/discovered-accounts"
                className="ae-button ae-button--sm ae-button--quiet"
              >
                Open discovered accounts
              </Link>
            </div>
          </div>
        </section>

        <section className="ae-section" aria-labelledby="settings-intelligence">
          <h2 className="ae-section__title" id="settings-intelligence">
            Intelligence
          </h2>
          <div className="ae-card">
            <ProviderVerification initialStatus={provider} />
          </div>
          <p className="ae-fineprint" style={{ marginTop: 'var(--ae-space-3)' }}>
            Only provider configured. There is no silent fallback to another provider.
          </p>
        </section>

        <section className="ae-section" aria-labelledby="settings-multimodal">
          <h2 className="ae-section__title" id="settings-multimodal">
            Voice and media
          </h2>
          <div className="ae-card ae-card--flush">
            <div className="ae-rows">
              <Row label="Image generation">
                <span className="ae-inline">
                  <StatusPill
                    tone={
                      multimodal?.imageGeneration.available
                        ? multimodal.imageGeneration.state === 'verified'
                          ? 'positive'
                          : 'warning'
                        : 'neutral'
                    }
                  >
                    {multimodal?.imageGeneration.state.replaceAll('_', ' ') ?? 'unavailable'}
                  </StatusPill>
                  <span className="ae-fineprint">
                    {multimodal?.imageGeneration.detail ??
                      'Multimodal status could not be inspected.'}
                  </span>
                </span>
              </Row>
              <Row label="Image model" mono>
                {multimodal?.imageGeneration.model ?? 'GEMINI_IMAGE_MODEL'}
              </Row>
              <Row label="Image editing" mono>
                {multimodal?.imageGeneration.editModel ?? 'GEMINI_IMAGE_EDIT_MODEL is not set'}
              </Row>
              <Row label="Stored media">
                <span className="ae-inline">
                  <span>
                    {multimodal?.media.images ?? 0} images, {multimodal?.media.audio ?? 0} audio,{' '}
                    {multimodal?.media.documents ?? 0} documents
                  </span>
                  <Link href="/media" className="ae-button ae-button--sm ae-button--quiet">
                    Open media library
                  </Link>
                </span>
              </Row>
              <Row label="Voice output">
                <span className="ae-fineprint">
                  Browser SpeechSynthesis only. No server speech model or fabricated audio file is
                  used.
                </span>
              </Row>
            </div>
          </div>
          <div style={{ marginTop: 'var(--ae-space-4)' }}>
            <VoicePreferencesPanel />
          </div>
        </section>

        <section className="ae-section" aria-labelledby="settings-research">
          <h2 className="ae-section__title" id="settings-research">
            Research
          </h2>
          <div className="ae-card ae-card--flush">
            <div className="ae-rows">
              <Row label="Research workspace">
                <span className="ae-inline">
                  <StatusPill tone={research?.storage.state === 'ready' ? 'positive' : 'neutral'}>
                    {research?.storage.state === 'ready' ? 'operational' : 'unavailable'}
                  </StatusPill>
                  <Link href="/research" className="ae-button ae-button--sm ae-button--quiet">
                    Open research
                  </Link>
                </span>
              </Row>
              <Row label="External search">
                <span className="ae-inline">
                  <StatusPill
                    tone={
                      research?.searchProvider.available
                        ? 'positive'
                        : research?.searchProvider.configured
                          ? 'warning'
                          : 'neutral'
                    }
                  >
                    {research?.searchProvider.state.replaceAll('_', ' ') ?? 'unknown'}
                  </StatusPill>
                  <span className="ae-fineprint">
                    {research?.searchProvider.detail ??
                      'Sign in to inspect external search configuration.'}
                  </span>
                </span>
              </Row>
              <Row label="Internal knowledge research">
                <span className="ae-inline">
                  <StatusPill tone={research?.storage.state === 'ready' ? 'positive' : 'neutral'}>
                    {research?.storage.state === 'ready' ? 'available' : 'unavailable'}
                  </StatusPill>
                  <span className="ae-fineprint">
                    Approved memory, documents, Drive text and earlier conversations remain
                    searchable even when external search is blocked.
                  </span>
                </span>
              </Row>
              {research ? (
                <>
                  <Row label="Active runs">{research.active}</Row>
                  <Row label="Completed reports">{research.completed}</Row>
                  <Row label="Needs review">{research.needsReview}</Row>
                  <Row label="Blocked">{research.blocked}</Row>
                </>
              ) : null}
            </div>
          </div>
        </section>

        <section className="ae-section" aria-labelledby="settings-skillforge">
          <h2 className="ae-section__title" id="settings-skillforge">
            Skillforge
          </h2>
          <div className="ae-card ae-card--flush">
            <div className="ae-rows">
              <Row label="Skill storage">
                <span className="ae-inline">
                  <StatusPill tone={skills?.storage.state === 'ready' ? 'positive' : 'neutral'}>
                    {skills?.storage.state ?? 'unavailable'}
                  </StatusPill>
                  <Link href="/skillforge" className="ae-button ae-button--sm ae-button--quiet">
                    Open Skillforge
                  </Link>
                </span>
              </Row>
              <Row label="Installed skills">
                {skills
                  ? `${skills.counts.total} total · ${skills.counts.active} active`
                  : 'unavailable'}
              </Row>
              <Row label="Awaiting approval">
                {skills ? skills.counts.awaitingApproval : 'unavailable'}
              </Row>
              <Row label="Suspended">{skills ? skills.counts.suspended : 'unavailable'}</Row>
            </div>
          </div>
        </section>

        <section className="ae-section" aria-labelledby="settings-vigil">
          <h2 className="ae-section__title" id="settings-vigil">
            VIGIL security
          </h2>
          <div className="ae-card ae-card--flush">
            <div className="ae-rows">
              <Row label="Security monitoring">
                <span className="ae-inline">
                  <StatusPill tone="neutral">owner only</StatusPill>
                  <Link href="/vigil" className="ae-button ae-button--sm ae-button--quiet">
                    Open VIGIL
                  </Link>
                </span>
              </Row>
              <Row label="Evidence sources">
                Existing account audit and Waterflow records. VIGIL does not create a second event
                bus.
              </Row>
              <Row label="Containment">
                Every response action requires approval in the Job Centre. No destructive automation
                is enabled.
              </Row>
            </div>
          </div>
        </section>

        <section className="ae-section" aria-labelledby="settings-capabilities">
          <h2 className="ae-section__title" id="settings-capabilities">
            Capabilities
          </h2>
          <div className="ae-card ae-card--flush">
            <div className="ae-rows">
              {capabilities.map((capability) => (
                <Row key={capability.id} label={capability.name}>
                  <span className="ae-inline">
                    <StatusPill
                      tone={
                        capability.status === 'operational'
                          ? 'positive'
                          : capability.status === 'configured_unverified'
                            ? 'warning'
                            : 'neutral'
                      }
                    >
                      {capability.status.replaceAll('_', ' ')}
                    </StatusPill>
                    <span className="ae-fineprint">{capability.description}</span>
                  </span>
                </Row>
              ))}
            </div>
          </div>
        </section>

        <section className="ae-section" aria-labelledby="settings-planning">
          <h2 className="ae-section__title" id="settings-planning">
            Planning and orchestration
          </h2>
          <div className="ae-card ae-card--flush">
            <div className="ae-rows">
              <Row label="AI-assisted planning">
                <span className="ae-inline">
                  <StatusPill
                    tone={
                      planning.providerUsable && planning.storage.state === 'ready'
                        ? 'positive'
                        : planning.providerState === 'configured_unverified'
                          ? 'warning'
                          : 'neutral'
                    }
                  >
                    {planning.providerUsable
                      ? 'available'
                      : planning.providerState.replaceAll('_', ' ')}
                  </StatusPill>
                  <span className="ae-fineprint">{planning.detail}</span>
                </span>
              </Row>
              <Row label="Planning store">{planning.storage.state}</Row>
              <Row label="Registered capabilities">{planning.registeredCapabilities}</Row>
              <Row label="Active plans">{planning.activePlans}</Row>
              <Row label="Pending approvals">{planning.pendingApprovals}</Row>
              <Row label="Blocked tasks">{planning.blockedTasks}</Row>
              <Row label="Execution adapters">
                {planning.executionSupport === 'none' ? 'not installed' : 'installed'}
              </Row>
            </div>
          </div>
          <p className="ae-fineprint" style={{ marginTop: 'var(--ae-space-3)' }}>
            Plans are proposals. A plan approval never executes a task, and consequential actions
            require their own fresh approval. Use the Plan action in a conversation to create one.
          </p>
        </section>

        <section className="ae-section" aria-labelledby="settings-development">
          <h2 className="ae-section__title" id="settings-development">
            Development workspaces
          </h2>
          <p className="ae-fineprint" style={{ marginBottom: 'var(--ae-space-3)' }}>
            Generated project files live in owner-scoped workspaces, separate from the A E
            application. File changes are hashed and revisioned. Commands run only in an isolated
            Docker runtime and only through an approved plan task.
          </p>
          <WorkspaceManager authenticated={Boolean(auth.session)} />
        </section>

        <section className="ae-section" aria-labelledby="settings-browser">
          <h2 className="ae-section__title" id="settings-browser">
            Browser automation
          </h2>
          <p className="ae-fineprint" style={{ marginBottom: 'var(--ae-space-3)' }}>
            Browser sessions are isolated in Docker, owner-scoped and restricted to the selected
            preview. Read-only inspection is immediate. Consequential actions require a fresh
            approval bound to the exact workflow payload.
          </p>
          <BrowserAutomationPanel authenticated={Boolean(auth.session)} />
        </section>

        <section className="ae-section" aria-labelledby="settings-memory">
          <h2 className="ae-section__title" id="settings-memory">
            Memory
          </h2>
          <p className="ae-fineprint" style={{ marginBottom: 'var(--ae-space-3)' }}>
            Personal memory is separate from conversation history. Only owner-approved records enter
            Gemini context, with provenance and bounded retrieval. Knowledge search covers memory,
            projects, indexed documents and earlier conversations. Google Drive files are never
            deleted when a local index is removed.
          </p>
          <MemoryManager
            initialMemories={memories}
            initialTotal={memoryTotal}
            initialDrive={drive}
            initialDocuments={documents}
          />
        </section>

        <section className="ae-section" aria-labelledby="settings-conversations">
          <h2 className="ae-section__title" id="settings-conversations">
            Conversations
          </h2>
          <div className="ae-card">
            <div className="ae-inline" style={{ justifyContent: 'space-between' }}>
              <h3 className="ae-card__title">Durable storage</h3>
              <StatusPill tone={storage.state === 'ready' ? 'positive' : 'warning'}>
                {storage.state}
              </StatusPill>
            </div>
            <p className="ae-card__body">{storage.detail}</p>
            <div className="ae-card__footer">
              <Link href="/history" className="ae-button ae-button--sm">
                Open history
              </Link>
            </div>
          </div>
        </section>

        <section className="ae-section" aria-labelledby="settings-appearance">
          <h2 className="ae-section__title" id="settings-appearance">
            Appearance
          </h2>
          <div className="ae-card">
            <h3 className="ae-card__title">Motion</h3>
            <div className="ae-card__body">
              <MotionPreference />
            </div>
          </div>
          <div className="ae-card">
            <div className="ae-inline" style={{ justifyContent: 'space-between' }}>
              <h3 className="ae-card__title">Typography</h3>
              <Link href="/settings/typography" className="ae-button ae-button--sm">
                Open specimen
              </Link>
            </div>
            <p className="ae-card__body">
              Orbitron for the A E wordmark and display numerals, Oxanium for interface labels and
              titles, Inter for message text. All three are self-hosted with their OFL licences.
            </p>
          </div>
        </section>

        <section className="ae-section" aria-labelledby="settings-access">
          <h2 className="ae-section__title" id="settings-access">
            Session and access
          </h2>
          <div className="ae-card">
            <div className="ae-inline" style={{ justifyContent: 'space-between' }}>
              <h3 className="ae-card__title">Session</h3>
              <StatusPill tone={auth.session ? 'positive' : 'neutral'}>
                {auth.session ? auth.session.role : 'none'}
              </StatusPill>
            </div>
            <div className="ae-card__body">
              <SessionControls
                authenticated={Boolean(auth.session)}
                sessionRole={auth.session?.role ?? null}
                expiresAt={auth.session ? new Date(auth.session.expiresAt).toISOString() : null}
                providers={auth.providers}
                devSessionEnabled={auth.devSessionEnabled}
                devAdminEnabled={auth.devAdminEnabled}
              />
            </div>
          </div>

          <div className="ae-card ae-card--flush">
            <div className="ae-rows">
              {auth.providers.map((entry) => (
                <Row key={entry.id} label={entry.displayName}>
                  <span className="ae-inline">
                    <StatusPill tone={providerStateTone(entry.state)}>{entry.state}</StatusPill>
                    <span className="ae-fineprint">{entry.detail}</span>
                  </span>
                </Row>
              ))}
            </div>
          </div>
        </section>

        <section className="ae-section" aria-labelledby="settings-environment">
          <h2 className="ae-section__title" id="settings-environment">
            Environment
          </h2>
          <div className="ae-card ae-card--flush">
            <div className="ae-rows">
              <Row label="Environment">{env.environment}</Row>
              <Row label="Version" mono>
                {APP_VERSION}
              </Row>
              <Row label="Session signing">{env.capabilities.sessionSigning}</Row>
              <Row label="Conversation database">{env.capabilities.conversationDatabase}</Row>
              <Row label="Intelligence provider">{provider.state.replaceAll('_', ' ')}</Row>
              <Row label="CARAVAN link">{caravan.state.replaceAll('_', ' ')}</Row>
            </div>
          </div>

          {env.issues.length > 0 ? (
            <div className="ae-card">
              <h3 className="ae-card__title">Configuration issues</h3>
              <ul className="ae-list" style={{ marginTop: 'var(--ae-space-2)' }}>
                {env.issues.map((issue) => (
                  <li key={`${issue.variable}-${issue.message}`}>
                    <strong>{issue.variable}</strong> — {issue.message}
                  </li>
                ))}
              </ul>
            </div>
          ) : null}

          {env.warnings.length > 0 ? (
            <div className="ae-card">
              <h3 className="ae-card__title">Notices</h3>
              <ul className="ae-list ae-list--tight" style={{ marginTop: 'var(--ae-space-2)' }}>
                {env.warnings.map((warning) => (
                  <li key={`${warning.variable}-${warning.message}`}>
                    <strong>{warning.variable}</strong> — {warning.message}
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </section>

        <section className="ae-section" aria-labelledby="settings-security">
          <h2 className="ae-section__title" id="settings-security">
            Security posture
          </h2>
          <div className="ae-card">
            <ul className="ae-list">
              <li>
                Secrets live only in the server environment and are excluded from source control.
              </li>
              <li>
                Sessions are HMAC-signed, HttpOnly, SameSite cookies backed by a server-side
                registry, so logout and revocation take effect immediately.
              </li>
              <li>Conversation reads and writes are scoped to the session subject.</li>
              <li>
                Responses carry a nonce-based Content Security Policy and strict transport headers.
              </li>
              <li>All API input is schema-validated and cross-site state changes are rejected.</li>
            </ul>
          </div>
        </section>
      </div>
    </div>
  );
}
