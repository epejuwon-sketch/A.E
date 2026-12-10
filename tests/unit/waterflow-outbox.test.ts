// @vitest-environment node
import type { DatabaseSync } from 'node:sqlite';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { openDatabase, runMigrations } from '@/lib/db';
import {
  createOutboxRepository,
  createWaterflowBus,
  deliverOutbox,
  WATERFLOW_TOPICS,
  type OutboxRepository,
  type WaterflowEnvelope,
  type WaterflowPersistence,
} from '@/lib/modules/waterflow';

const UUID_1 = '11111111-1111-4111-8111-111111111111';
const UUID_2 = '22222222-2222-4222-8222-222222222222';
const UUID_3 = '33333333-3333-4333-8333-333333333333';
const UUID_4 = '44444444-4444-4444-8444-444444444444';
const UUID_5 = '55555555-5555-4555-8555-555555555555';
const UUID_6 = '66666666-6666-4666-8666-666666666666';

let db: DatabaseSync;
let repository: OutboxRepository;
let nowIso: string;

function envelope(
  id = UUID_1,
  payload: Record<string, unknown> = { ownerId: 'owner' },
): WaterflowEnvelope {
  return {
    id,
    topic: WATERFLOW_TOPICS.notificationCreated,
    version: 1,
    occurredAt: '2026-01-01T09:00:00.000Z',
    source: 'test',
    payload,
  };
}

beforeEach(() => {
  db = openDatabase(':memory:');
  runMigrations(db);
  nowIso = '2026-01-01T09:00:00.000Z';
  repository = createOutboxRepository({
    db,
    now: () => nowIso,
  });
});

afterEach(() => {
  db.close();
});

describe('durable Waterflow outbox', () => {
  it('persists an event before in-process dispatch and marks it delivered', async () => {
    const persistence: WaterflowPersistence = {
      record: (event) => repository.record(event),
      markDelivered: (eventId) => repository.markDelivered(eventId),
      markFailed: (eventId, detail) => repository.markFailed(eventId, detail),
    };
    const bus = createWaterflowBus(undefined, persistence);
    const handler = vi.fn();
    bus.subscribe(WATERFLOW_TOPICS.notificationCreated, handler);

    await expect(bus.publish(envelope())).resolves.toBe(true);
    expect(handler).toHaveBeenCalledTimes(1);
    const list = await repository.listForOwner('owner');
    expect(list.total).toBe(1);
    expect(list.items[0]).toMatchObject({
      eventId: UUID_1,
      topic: WATERFLOW_TOPICS.notificationCreated,
      status: 'delivered',
    });
  });

  it('does not duplicate an event with the same id', async () => {
    await repository.record(envelope(UUID_2));
    await repository.record(envelope(UUID_2));
    await expect(repository.listForOwner('owner')).resolves.toMatchObject({ total: 1 });
  });

  it('redacts credential-shaped payload fields before persistence', async () => {
    await repository.record(
      envelope(UUID_3, {
        ownerId: 'owner',
        apiKey: 'AIzaabcdefghijklmnopqrstuvwxyz012345',
        nested: { token: 'Bearer abcdefghijklmnop' },
      }),
    );
    const list = await repository.listForOwner('owner');
    expect(list.items[0]?.payload).toMatchObject({
      apiKey: '[redacted]',
      nested: { token: '[redacted]' },
    });
  });

  it('retries failed deliveries and then dead-letters them', async () => {
    await repository.record(envelope(UUID_4));
    for (let attempt = 0; attempt < 5; attempt += 1) {
      await repository.markFailed(UUID_4, 'transport failed');
      nowIso = new Date(Date.parse(nowIso) + 3_600_000).toISOString();
    }
    const list = await repository.listForOwner('owner');
    expect(list.items[0]).toMatchObject({ status: 'dead_letter', lastError: 'transport failed' });
    await expect(repository.listDue(10, nowIso)).resolves.toEqual([]);
    const described = await repository.describe();
    expect(described.deadLettered).toBe(1);
  });

  it('delivers due rows through handlers and acknowledges them', async () => {
    await repository.record(envelope(UUID_5));
    const bus = createWaterflowBus();
    const handler = vi.fn();
    bus.subscribe(WATERFLOW_TOPICS.notificationCreated, handler);
    const result = await deliverOutbox(bus, repository, { now: nowIso });
    expect(result).toEqual({ attempted: 1, delivered: 1, failed: 0 });
    expect(handler).toHaveBeenCalledTimes(1);
    const list = await repository.listForOwner('owner');
    expect(list.items[0]?.status).toBe('delivered');
  });

  it('keeps owner reads isolated and prunes old terminal rows', async () => {
    await repository.record(envelope(UUID_1, { ownerId: 'owner-a' }));
    await repository.record(envelope(UUID_6, { ownerId: 'owner-b' }));
    await expect(repository.listForOwner('owner-a')).resolves.toMatchObject({ total: 1 });
    await expect(repository.listForOwner('owner-b')).resolves.toMatchObject({ total: 1 });
    await repository.markDelivered(UUID_1);
    nowIso = '2026-03-01T00:00:00.000Z';
    await expect(
      repository.prune('2026-02-01T00:00:00.000Z', '2026-02-01T00:00:00.000Z'),
    ).resolves.toBe(1);
    await expect(repository.listForOwner('owner-a')).resolves.toMatchObject({ total: 0 });
    await expect(repository.listForOwner('owner-b')).resolves.toMatchObject({ total: 1 });
  });
});
