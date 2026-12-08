import { z } from 'zod';

export const WATERFLOW_TOPICS = {
  conversationMessageCreated: 'conversation.message.created',
  toolInvocationRequested: 'tool.invocation.requested',
  providerStatusChanged: 'intelligence.provider.status.changed',
  intelligenceRequested: 'intelligence.requested',
  intelligenceStarted: 'intelligence.started',
  intelligenceChunkReceived: 'intelligence.chunk_received',
  intelligenceCompleted: 'intelligence.completed',
  intelligenceFailed: 'intelligence.failed',
  intelligenceCancelled: 'intelligence.cancelled',
  caravanLinkChanged: 'caravan.link.changed',
  notificationQueued: 'notification.queued',
} as const;

export type WaterflowTopic = (typeof WATERFLOW_TOPICS)[keyof typeof WATERFLOW_TOPICS];

export const waterflowEnvelopeSchema = z.object({
  id: z.uuid(),
  topic: z.enum([
    WATERFLOW_TOPICS.conversationMessageCreated,
    WATERFLOW_TOPICS.toolInvocationRequested,
    WATERFLOW_TOPICS.providerStatusChanged,
    WATERFLOW_TOPICS.intelligenceRequested,
    WATERFLOW_TOPICS.intelligenceStarted,
    WATERFLOW_TOPICS.intelligenceChunkReceived,
    WATERFLOW_TOPICS.intelligenceCompleted,
    WATERFLOW_TOPICS.intelligenceFailed,
    WATERFLOW_TOPICS.intelligenceCancelled,
    WATERFLOW_TOPICS.caravanLinkChanged,
    WATERFLOW_TOPICS.notificationQueued,
  ]),
  version: z.literal(1),
  occurredAt: z.iso.datetime(),
  source: z.string().min(1).max(100),
  payload: z.record(z.string(), z.unknown()),
});

export type WaterflowEnvelope = z.infer<typeof waterflowEnvelopeSchema>;

export function createEnvelope(
  topic: WaterflowTopic,
  source: string,
  payload: Record<string, unknown> = {},
): WaterflowEnvelope {
  return {
    id: crypto.randomUUID(),
    topic,
    version: 1,
    occurredAt: new Date().toISOString(),
    source,
    payload,
  };
}
