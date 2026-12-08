import type { ProviderStatus } from '@/lib/modules/intelligence';

import type { CapabilityRecord, CapabilityStatus } from './types';

export interface CapabilityContext {
  provider: ProviderStatus;
  storageReady: boolean;
  memoryReady?: boolean;
  documentsReady?: boolean;
  driveConfigured?: boolean;
  driveState?: string;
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
  const memoryReady = context.memoryReady ?? context.storageReady;
  const documentsReady = context.documentsReady ?? context.storageReady;
  const driveConfigured = context.driveConfigured === true;
  const driveConnected = context.driveState === 'connected';
  const memoryStatus: CapabilityStatus = memoryReady ? 'operational' : 'unavailable';

  return [
    {
      id: 'memory.create',
      name: 'Personal memory creation',
      description:
        'Owner-approved memories are stored with category, provenance and audit history.',
      status: memoryStatus,
      runnable: memoryReady,
      provider: 'internal',
      requirements: ['Writable SQLite memory store'],
      evidence: ['tests/unit/memory-repository.test.ts', 'tests/unit/memory-extraction.test.ts'],
      permission: 'member',
    },
    {
      id: 'memory.retrieve',
      name: 'Relevant memory retrieval',
      description: 'Approved, unexpired memories are ranked and bounded before Gemini requests.',
      status: memoryStatus,
      runnable: memoryReady,
      provider: 'internal',
      requirements: ['Writable SQLite memory store'],
      evidence: ['tests/unit/memory-repository.test.ts', 'tests/unit/chat-memory.test.ts'],
      permission: 'member',
    },
    {
      id: 'memory.update',
      name: 'Memory correction and supersession',
      description: 'Corrections keep revision history; superseded decisions remain recorded.',
      status: memoryStatus,
      runnable: memoryReady,
      provider: 'internal',
      requirements: ['Writable SQLite memory store'],
      evidence: ['tests/unit/memory-repository.test.ts'],
      permission: 'member',
    },
    {
      id: 'memory.delete',
      name: 'Memory deletion',
      description: 'Owner deletion is soft, audited and removes the record from retrieval.',
      status: memoryStatus,
      runnable: memoryReady,
      provider: 'internal',
      requirements: ['Writable SQLite memory store'],
      evidence: ['tests/unit/memory-repository.test.ts', 'tests/e2e/memory.spec.ts'],
      permission: 'member',
    },
    {
      id: 'memory.search',
      name: 'Memory search',
      description: 'Keyword and recency ranking across owner-scoped memory categories.',
      status: memoryStatus,
      runnable: memoryReady,
      provider: 'internal',
      requirements: ['Writable SQLite memory store'],
      evidence: ['tests/unit/memory-repository.test.ts'],
      permission: 'member',
    },
    {
      id: 'memory.project_context',
      name: 'Project memory context',
      description:
        'Project decisions and constraints are retained separately from conversation history.',
      status: memoryStatus,
      runnable: memoryReady,
      provider: 'internal',
      requirements: ['Writable SQLite memory store'],
      evidence: ['tests/unit/memory-repository.test.ts', 'tests/unit/chat-memory.test.ts'],
      permission: 'member',
    },
    {
      id: 'memory.provenance',
      name: 'Memory provenance',
      description: 'Source references, revisions and audit records accompany retained memories.',
      status: memoryStatus,
      runnable: memoryReady,
      provider: 'internal',
      requirements: ['Writable SQLite memory store'],
      evidence: ['tests/unit/memory-repository.test.ts'],
      permission: 'member',
    },
    {
      id: 'drive.oauth',
      name: 'Google Drive OAuth foundation',
      description: 'Least-privilege OAuth start, callback, encrypted token storage and revocation.',
      status: driveConfigured ? 'configured_unverified' : 'unavailable',
      runnable: driveConfigured,
      provider: 'internal',
      requirements: [
        'GOOGLE_OAUTH_CLIENT_ID',
        'GOOGLE_OAUTH_CLIENT_SECRET',
        'A_E_TOKEN_ENCRYPTION_KEY',
      ],
      evidence: ['tests/unit/drive-oauth.test.ts'],
      permission: 'member',
    },
    {
      id: 'drive.file_metadata',
      name: 'Google Drive file metadata',
      description:
        'Metadata is read only after a verified owner connection; no tokens reach the browser.',
      status: driveConnected
        ? 'operational'
        : driveConfigured
          ? 'configured_unverified'
          : 'unavailable',
      runnable: driveConnected,
      provider: 'internal',
      requirements: ['Verified Google Drive connection'],
      evidence: ['tests/unit/drive-oauth.test.ts'],
      permission: 'member',
    },
    {
      id: 'documents.local_index',
      name: 'Local document index',
      description:
        'Owner-uploaded UTF-8 text is chunked and searched locally; unsupported formats stay metadata-only.',
      status: documentsReady ? 'operational' : 'unavailable',
      runnable: documentsReady,
      provider: 'internal',
      requirements: ['Writable SQLite document store'],
      evidence: ['tests/unit/documents.test.ts', 'tests/unit/chat-memory.test.ts'],
      permission: 'member',
    },
    {
      id: 'drive.document_indexing',
      name: 'Drive content indexing',
      description:
        'Downloading and indexing Drive files is not implemented yet. Metadata sync is the current boundary.',
      status: 'unavailable',
      runnable: false,
      provider: 'internal',
      requirements: ['Drive content download pipeline (not implemented)'],
      evidence: ['tests/unit/drive-oauth.test.ts'],
      permission: 'member',
    },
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
      description:
        'Gemini text deltas stream into the conversation and are persisted as one reply.',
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
      description:
        'A failed, stopped or interrupted reply can be retried without duplicating the prompt.',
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
