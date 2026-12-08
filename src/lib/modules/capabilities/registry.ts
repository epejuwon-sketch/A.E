import type { ProviderStatus } from '@/lib/modules/intelligence';

import type { CapabilityRecord, CapabilityStatus } from './types';

export interface CapabilityContext {
  provider: ProviderStatus;
  storageReady: boolean;
}

function providerStatus(context: CapabilityContext): CapabilityStatus {
  if (context.provider.state === 'connected') return 'operational';
  if (context.provider.state === 'unconfigured') return 'unavailable';
  return 'configured_unverified';
}

/**
 * The single source of truth for what A E can actually do. New capabilities
 * are registered here with the test evidence that proves them; planned work is
 * never listed as operational.
 */
export function listCapabilities(context: CapabilityContext): CapabilityRecord[] {
  const provider = providerStatus(context);
  const providerRunnable = provider === 'operational';

  return [
    {
      id: 'gemini_verification',
      name: 'Gemini connection verification',
      description: 'A bounded live request proves the configured key and model.',
      status: context.provider.state === 'unconfigured' ? 'unavailable' : 'operational',
      runnable: context.provider.state !== 'unconfigured',
      provider: 'gemini',
      requirements: ['GEMINI_API_KEY'],
      evidence: ['tests/unit/gemini-provider.test.ts', 'tests/e2e/intelligence.spec.ts'],
      permission: 'member',
    },
    {
      id: 'streaming_replies',
      name: 'Streaming assistant replies',
      description: 'Gemini text deltas stream into the conversation and are persisted as one reply.',
      status: provider,
      runnable: providerRunnable,
      provider: 'gemini',
      requirements: ['Verified Gemini connection'],
      evidence: [
        'tests/unit/chat-service.test.ts',
        'tests/unit/client-chat-stream.test.ts',
        'tests/component/conversation-stream.test.tsx',
      ],
      permission: 'member',
    },
    {
      id: 'conversation_context',
      name: 'Multi-turn conversation context',
      description: 'Recent completed turns are sent to Gemini within bounded context limits.',
      status: context.storageReady ? provider : 'unavailable',
      runnable: context.storageReady && providerRunnable,
      provider: 'gemini',
      requirements: ['Durable conversation storage', 'Verified Gemini connection'],
      evidence: ['tests/unit/chat-service.test.ts', 'tests/unit/context.test.ts'],
      permission: 'member',
    },
    {
      id: 'generation_cancellation',
      name: 'Generation cancellation',
      description: 'Stopping a reply aborts the provider stream and preserves the partial reply.',
      status: provider,
      runnable: providerRunnable,
      provider: 'gemini',
      requirements: ['Verified Gemini connection'],
      evidence: ['tests/unit/chat-service.test.ts', 'tests/component/conversation-stream.test.tsx'],
      permission: 'member',
    },
    {
      id: 'reply_retry',
      name: 'Failed reply retry',
      description: 'A failed, stopped or interrupted reply can be retried without duplicating the prompt.',
      status: provider,
      runnable: providerRunnable,
      provider: 'gemini',
      requirements: ['Verified Gemini connection'],
      evidence: ['tests/unit/chat-service.test.ts'],
      permission: 'member',
    },
    {
      id: 'conversation_persistence',
      name: 'Durable conversation history',
      description: 'Owner-scoped conversations and messages survive restarts.',
      status: context.storageReady ? 'operational' : 'unavailable',
      runnable: context.storageReady,
      provider: 'internal',
      requirements: ['Writable SQLite database'],
      evidence: ['tests/unit/conversation-repository.test.ts', 'tests/e2e/conversations.spec.ts'],
      permission: 'member',
    },
  ];
}
