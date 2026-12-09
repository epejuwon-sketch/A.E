import { requireSession } from '@/lib/identity/request-session';
import { listCapabilities } from '@/lib/modules/capabilities';
import { getConversationRepository } from '@/lib/modules/conversation';
import { getDevelopmentService } from '@/lib/modules/development/workspace/service';
import { getDependencyInstaller } from '@/lib/modules/development/dependencies/installer';
import { getServiceRuntime } from '@/lib/modules/development/services/docker-runtime';
import { getBrowserService } from '@/lib/modules/browser/service';
import { getDefaultProvider } from '@/lib/modules/intelligence';
import { toPublicError } from '@/lib/platform/errors';
import { noStoreJson, requestId } from '@/lib/platform/http';
import { logger } from '@/lib/platform/logger';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function GET(request: Request) {
  const id = requestId(request);

  try {
    await requireSession();
    const [provider, storage, development, dependency, serviceRuntime, browser] = await Promise.all(
      [
        getDefaultProvider().status(),
        getConversationRepository().describe(),
        getDevelopmentService().status(),
        getDependencyInstaller().status(),
        getServiceRuntime().status(),
        getBrowserService().status(),
      ],
    );
    return noStoreJson({
      capabilities: listCapabilities({
        provider,
        storageReady: storage.state === 'ready',
        development: {
          storageReady: development.storage.state === 'ready',
          commandReady: development.commandRunner.state === 'ready',
          previewState: development.preview.state,
          dependencyReady: dependency.state === 'ready',
          serviceReady: serviceRuntime.state === 'ready',
        },
        browser: { runtimeReady: browser.state === 'ready' },
      }),
      requestId: id,
    });
  } catch (error) {
    const { status, body } = toPublicError(error);
    if (status >= 500) logger.error('capabilities.read_failed', { requestId: id, error });
    return noStoreJson({ ...body, requestId: id }, { status });
  }
}
