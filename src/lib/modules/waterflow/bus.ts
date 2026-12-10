import { logger, type Logger } from '@/lib/platform/logger';

import { waterflowEnvelopeSchema, type WaterflowEnvelope, type WaterflowTopic } from './events';

export type WaterflowHandler = (envelope: WaterflowEnvelope) => Promise<void> | void;

export interface WaterflowBus {
  publish(envelope: WaterflowEnvelope): Promise<boolean>;
  subscribe(topic: WaterflowTopic, handler: WaterflowHandler): () => void;
  listenerCount(topic: WaterflowTopic): number;
}

export interface WaterflowPersistence {
  record(envelope: WaterflowEnvelope): Promise<string | null>;
  markDelivered(eventId: string): Promise<void>;
  markFailed(eventId: string, detail: string): Promise<void>;
}

/**
 * In-process Waterflow bus. Modules communicate through typed envelopes. An
 * optional persistence adapter turns publish into a durable outbox write
 * before in-process dispatch, without changing module contracts.
 */
export function createWaterflowBus(
  log: Logger = logger,
  persistence?: WaterflowPersistence,
): WaterflowBus {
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

      let recordId: string | null = null;
      if (persistence) {
        try {
          recordId = await persistence.record(parsed.data);
        } catch (error) {
          log.warn('waterflow.outbox_write_failed', { topic: parsed.data.topic, error });
        }
      }

      const subscribers = handlers.get(parsed.data.topic);
      let dispatched = true;
      if (subscribers && subscribers.size > 0) {
        const results = await Promise.allSettled(
          [...subscribers].map(async (handler) => handler(parsed.data)),
        );

        results.forEach((result, index) => {
          if (result.status === 'rejected') {
            dispatched = false;
            log.error('waterflow.handler_failed', {
              topic: parsed.data.topic,
              handlerIndex: index,
              error: result.reason,
            });
          }
        });
      }

      if (recordId) {
        try {
          if (dispatched) await persistence!.markDelivered(recordId);
          else await persistence!.markFailed(recordId, 'one or more in-process handlers failed');
        } catch (error) {
          log.warn('waterflow.outbox_ack_failed', { topic: parsed.data.topic, error });
        }
      }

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

const lazyPersistence: WaterflowPersistence = {
  async record(envelope) {
    try {
      const { getOutboxRepository } = await import('./outbox');
      return await getOutboxRepository().record(envelope);
    } catch (error) {
      logger.warn('waterflow.outbox_unavailable', { topic: envelope.topic, error });
      return null;
    }
  },
  async markDelivered(eventId) {
    try {
      const { getOutboxRepository } = await import('./outbox');
      await getOutboxRepository().markDelivered(eventId);
    } catch {
      // The outbox is best-effort for non-job events; job events use the transactional path.
    }
  },
  async markFailed(eventId, detail) {
    try {
      const { getOutboxRepository } = await import('./outbox');
      await getOutboxRepository().markFailed(eventId, detail);
    } catch {
      // A later delivery sweep retries.
    }
  },
};

const durableEnabled =
  process.env.NODE_ENV !== 'test' && process.env.A_E_WATERFLOW_DURABLE !== 'off';

export const waterflow = createWaterflowBus(logger, durableEnabled ? lazyPersistence : undefined);
