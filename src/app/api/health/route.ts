import { readCaravanLinkStatus } from '@/lib/modules/caravan';
import { getConversationRepository } from '@/lib/modules/conversation';
import { getDefaultProvider } from '@/lib/modules/intelligence';
import { getMemoryRepository } from '@/lib/modules/memory';
import { getEnvStatus } from '@/lib/platform/env';
import { noStoreJson, requestId } from '@/lib/platform/http';
import { APP_VERSION } from '@/lib/version';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  const id = requestId(request);
  const env = getEnvStatus();
  const [provider, conversations, memory] = await Promise.all([
    getDefaultProvider().status(),
    getConversationRepository().describe(),
    getMemoryRepository().describe(),
  ]);
  const caravan = readCaravanLinkStatus();

  const healthy = env.ok && conversations.state === 'ready';

  return noStoreJson(
    {
      service: 'a-e',
      version: APP_VERSION,
      status: healthy ? 'ok' : 'degraded',
      environment: env.environment,
      uptimeSeconds: Math.round(process.uptime()),
      checks: {
        environment: { ok: env.ok, issues: env.issues.length, warnings: env.warnings.length },
        intelligence: { state: provider.state, verified: provider.verified },
        caravan: { state: caravan.state },
        conversationStorage: { state: conversations.state },
        memory: { state: memory.state },
      },
      requestId: id,
    },
    { status: healthy ? 200 : 503 },
  );
}
