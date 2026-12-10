import type { WaterflowBus } from './bus';
import type { OutboxRecord, OutboxRepository } from './outbox';
import type { WaterflowEnvelope, WaterflowTopic } from './events';

export interface OutboxDeliveryResult {
  attempted: number;
  delivered: number;
  failed: number;
}

function envelopeFromRecord(record: OutboxRecord): WaterflowEnvelope {
  return {
    id: record.eventId,
    topic: record.topic as WaterflowTopic,
    version: 1,
    occurredAt: record.occurredAt,
    source: record.source,
    payload: record.payload,
  };
}

/** Delivers due outbox rows through the same bus subscribers use in-process. */
export async function deliverOutbox(
  bus: WaterflowBus,
  repository: OutboxRepository,
  options: { limit?: number; now?: string } = {},
): Promise<OutboxDeliveryResult> {
  const due = await repository.listDue(options.limit ?? 25, options.now);
  let delivered = 0;
  let failed = 0;

  for (const record of due) {
    const accepted = await bus.publish(envelopeFromRecord(record));
    if (accepted) {
      await repository.markDelivered(record.eventId);
      delivered += 1;
    } else {
      await repository.markFailed(record.eventId, 'The Waterflow envelope was rejected.');
      failed += 1;
    }
  }

  return { attempted: due.length, delivered, failed };
}
