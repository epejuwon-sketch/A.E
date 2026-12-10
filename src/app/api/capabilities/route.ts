import { requireSession } from '@/lib/identity/request-session';
import { listCapabilities } from '@/lib/modules/capabilities';
import { getConversationRepository } from '@/lib/modules/conversation';
import { getDevelopmentService } from '@/lib/modules/development/workspace/service';
import { getDependencyInstaller } from '@/lib/modules/development/dependencies/installer';
import { getServiceRuntime } from '@/lib/modules/development/services/docker-runtime';
import { getBrowserService } from '@/lib/modules/browser/service';
import { getDefaultProvider } from '@/lib/modules/intelligence';
import { getJobService } from '@/lib/modules/jobs';
import { getKnowledgeIntelligenceService } from '@/lib/modules/knowledge';
import { getGoogleOAuthConfigView } from '@/lib/modules/google';
import { getGoogleCloudService, googleCloudCapabilityContext } from '@/lib/modules/google-cloud';
import {
  getGoogleDigitalService,
  googleDigitalCapabilityContext,
} from '@/lib/modules/google-digital';
import { getPersonalService, personalCapabilityContext } from '@/lib/modules/google-personal';
import { getWorkspaceService, workspaceCapabilityContext } from '@/lib/modules/google-workspace';
import { getBusinessIntelligenceService } from '@/lib/modules/business-intelligence';
import { getBusinessOperationsService } from '@/lib/modules/business-operations';
import { getBusinessExecutionService } from '@/lib/modules/business-execution';
import { getGrowthOperationsService } from '@/lib/modules/growth-operations';
import { getResearchService } from '@/lib/modules/research';
import { getSkillforgeService } from '@/lib/modules/skillforge';
import { getVideoService } from '@/lib/modules/video';
import { getThreeService } from '@/lib/modules/three';
import { getGameService } from '@/lib/modules/game';
import { toPublicError } from '@/lib/platform/errors';
import { noStoreJson, requestId } from '@/lib/platform/http';
import { logger } from '@/lib/platform/logger';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function GET(request: Request) {
  const id = requestId(request);

  try {
    const session = await requireSession();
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
      skillContext,
      videoStatus,
      threeStatus,
      gameStatus,
      businessStatus,
      operationsStatus,
      executionStatus,
      growthStatus,
    ] = await Promise.all([
      getDefaultProvider().status(),
      getConversationRepository().describe(),
      getDevelopmentService().status(),
      getDependencyInstaller().status(),
      getServiceRuntime().status(),
      getBrowserService().status(),
      getResearchService().status(session.subject),
      getKnowledgeIntelligenceService().embeddingStatus(session.subject),
      getGoogleOAuthConfigView(),
      getJobService().status(session.subject),
      getWorkspaceService().status(session.subject),
      getPersonalService().status(session.subject),
      getGoogleCloudService().status(session.subject),
      getGoogleDigitalService().status(session.subject),
      getSkillforgeService()
        .capabilityContext(session.subject)
        .catch(() => null),
      getVideoService().status(session.subject),
      getThreeService().status(session.subject),
      getGameService().status(session.subject),
      getBusinessIntelligenceService().status(session.subject),
      getBusinessOperationsService().status(session.subject),
      getBusinessExecutionService().status(session.subject),
      getGrowthOperationsService().status(session.subject),
    ]);
    return noStoreJson({
      capabilities: listCapabilities({
        provider,
        storageReady: storage.state === 'ready',
        googleConfigured: googleConfig.configured,
        workspace: workspaceCapabilityContext(workspaceStatus),
        personal: personalCapabilityContext(personalStatus),
        cloud: googleCloudCapabilityContext(cloudStatus),
        digital: googleDigitalCapabilityContext(digitalStatus),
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
        ...(skillContext ? { skills: skillContext } : {}),
        video: {
          storageReady: videoStatus.storage.ready,
          ttsConfigured: videoStatus.narration.serverSpeech !== 'unavailable',
          ttsVerified: videoStatus.narration.serverSpeech === 'verified',
          derivedStorageReady: videoStatus.storage.ready,
        },
        three: {
          storageReady: threeStatus.storage.ready,
          providerUsable: threeStatus.provider.usable,
        },
        game: {
          storageReady: gameStatus.storage.ready,
          providerUsable: gameStatus.provider.usable,
          bundleReady: gameStatus.runtime.bundleReady,
        },
        business: {
          storageReady: businessStatus.storage.state === 'ready',
          researchAvailable: businessStatus.research.available,
          researchVerified: businessStatus.research.verified,
          providerUsable: businessStatus.research.available,
        },
        operations: { storageReady: operationsStatus.storage.state === 'ready' },
        execution: {
          storageReady: executionStatus.storage.state === 'ready',
          enabledActions: executionStatus.enabledCapabilities,
          workerState: executionStatus.jobsWorker === 'disabled' ? 'disabled' : 'running',
        },
        growth: {
          storageReady: growthStatus.storage.state === 'ready',
          campaignCount: growthStatus.campaigns,
          externalChannelsAvailable: 0,
        },
        knowledge: {
          semanticState: knowledge.state,
          semanticOperational: knowledge.operational,
          relationshipsReady: storage.state === 'ready',
          contextReady: storage.state === 'ready',
        },
      }),
      requestId: id,
    });
  } catch (error) {
    const { status, body } = toPublicError(error);
    if (status >= 500) logger.error('capabilities.read_failed', { requestId: id, error });
    return noStoreJson({ ...body, requestId: id }, { status });
  }
}
