import { listCapabilities, type CapabilityRecord } from '@/lib/modules/capabilities';
import { getConversationRepository } from '@/lib/modules/conversation';
import { getDependencyInstaller } from '@/lib/modules/development/dependencies/installer';
import { getServiceRuntime } from '@/lib/modules/development/services/docker-runtime';
import { getDevelopmentService } from '@/lib/modules/development/workspace/service';
import { getBrowserService } from '@/lib/modules/browser/service';
import { getGoogleOAuthConfigView } from '@/lib/modules/google';
import { getGoogleCloudService, googleCloudCapabilityContext } from '@/lib/modules/google-cloud';
import {
  getGoogleDigitalService,
  googleDigitalCapabilityContext,
} from '@/lib/modules/google-digital';
import { getPersonalService, personalCapabilityContext } from '@/lib/modules/google-personal';
import { getWorkspaceService, workspaceCapabilityContext } from '@/lib/modules/google-workspace';
import { getDefaultProvider } from '@/lib/modules/intelligence';
import { getJobService } from '@/lib/modules/jobs';
import { getKnowledgeIntelligenceService } from '@/lib/modules/knowledge';
import { getResearchService } from '@/lib/modules/research';

import { getSkillforgeService } from './service';

/**
 * Full owner-scoped capability view for gap detection. The base view used for
 * skill validation intentionally checks registration only; this view reflects
 * live configuration so an unconfigured provider is never misreported.
 */
export async function getOwnerCapabilityRecords(ownerId: string): Promise<CapabilityRecord[]> {
  const [
    provider,
    storage,
    development,
    dependency,
    serviceRuntime,
    browser,
    research,
    knowledge,
    googleConfig,
    jobs,
    workspaceStatus,
    personalStatus,
    cloudStatus,
    digitalStatus,
    skills,
  ] = await Promise.all([
    getDefaultProvider().status(),
    getConversationRepository().describe(),
    getDevelopmentService().status(),
    getDependencyInstaller().status(),
    getServiceRuntime().status(),
    getBrowserService().status(),
    getResearchService().status(ownerId),
    getKnowledgeIntelligenceService().embeddingStatus(ownerId),
    getGoogleOAuthConfigView(),
    getJobService().status(ownerId),
    getWorkspaceService().status(ownerId),
    getPersonalService().status(ownerId),
    getGoogleCloudService().status(ownerId),
    getGoogleDigitalService().status(ownerId),
    getSkillforgeService().capabilityContext(ownerId),
  ]);

  return listCapabilities({
    provider,
    storageReady: storage.state === 'ready',
    memoryReady: storage.state === 'ready',
    documentsReady: storage.state === 'ready',
    googleConfigured: googleConfig.configured,
    workspace: workspaceCapabilityContext(workspaceStatus),
    personal: personalCapabilityContext(personalStatus),
    cloud: googleCloudCapabilityContext(cloudStatus),
    digital: googleDigitalCapabilityContext(digitalStatus),
    skills,
    development: {
      storageReady: development.storage.state === 'ready',
      commandReady: development.commandRunner.state === 'ready',
      previewState: development.preview.state,
      dependencyReady: dependency.state === 'ready',
      serviceReady: serviceRuntime.state === 'ready',
    },
    browser: { runtimeReady: browser.state === 'ready' },
    research: {
      storageReady: research.storage.state === 'ready',
      searchConfigured: research.searchProvider.configured,
      searchVerified: research.searchProvider.verified,
      searchAvailable: research.searchProvider.available,
    },
    jobs: {
      storageReady: jobs.storage.state === 'ready',
      workerState:
        jobs.worker.state === 'running'
          ? 'running'
          : jobs.worker.state === 'error'
            ? 'error'
            : 'disabled',
    },
    knowledge: {
      semanticState: knowledge.state,
      semanticOperational: knowledge.operational,
      relationshipsReady: storage.state === 'ready',
      contextReady: storage.state === 'ready',
    },
  });
}
