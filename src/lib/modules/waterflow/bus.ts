import { logger, type Logger } from '@/lib/platform/logger';

import { waterflowEnvelopeSchema, type WaterflowEnvelope, type WaterflowTopic } from './events';

export type WaterflowHandler = (envelope: WaterflowEnvelope) => Promise<void> | void;

export interface WaterflowBus {
  publish(envelope: WaterflowEnvelope): Promise<boolean>;
  subscribe(topic: WaterflowTopic, handler: WaterflowHandler): () => void;
  listenerCount(topic: WaterflowTopic): number;
}

/**
 * In-process Waterflow bus. Modules communicate through typed envelopes so the
 * transport can later become a queue without changing module contracts.
 */
export function createWaterflowBus(log: Logger = logger): WaterflowBus {
  const handlers = new Map<WaterflowTopic, Set<WaterflowHandler>>();

  return {
    async publish(envelope) {
      const parsed = waterflowEnvelopeSchema.safeParse(envelope);
      if (!parsed.success) {
        log.warn('waterflow.envelope_rejected', {
          issues: parsed.error.issues.map((issue) => issue.path.join('.')),
        });
        return false;
      }

      const subscribers = handlers.get(parsed.data.topic);
      if (!subscribers || subscribers.size === 0) return true;

      const results = await Promise.allSettled(
        [...subscribers].map(async (handler) => handler(parsed.data)),
      );

      results.forEach((result, index) => {
        if (result.status === 'rejected') {
          log.error('waterflow.handler_failed', {
            topic: parsed.data.topic,
            handlerIndex: index,
            error: result.reason,
          });
        }
      });

      return true;
    },

    subscribe(topic, handler) {
      const subscribers = handlers.get(topic) ?? new Set<WaterflowHandler>();
      subscribers.add(handler);
      handlers.set(topic, subscribers);
      return () => {
        subscribers.delete(handler);
      };
    },

    listenerCount(topic) {
      return handlers.get(topic)?.size ?? 0;
    },
  };
}

export const waterflow = createWaterflowBus();
