// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';

import { createWaterflowBus } from '@/lib/modules/waterflow';
import { WATERFLOW_TOPICS, createEnvelope } from '@/lib/modules/waterflow/events';
import type { Logger } from '@/lib/platform/logger';

const silent: Logger = {
  debug: () => undefined,
  info: () => undefined,
  warn: () => undefined,
  error: () => undefined,
  child: () => silent,
};

describe('Waterflow event bus', () => {
  it('delivers typed envelopes to subscribers', async () => {
    const bus = createWaterflowBus(silent);
    const received = vi.fn();
    bus.subscribe(WATERFLOW_TOPICS.conversationMessageCreated, received);

    const envelope = createEnvelope(WATERFLOW_TOPICS.conversationMessageCreated, 'conversation', {
      conversationId: 'c1',
    });

    await expect(bus.publish(envelope)).resolves.toBe(true);
    expect(received).toHaveBeenCalledWith(envelope);
    expect(bus.listenerCount(WATERFLOW_TOPICS.conversationMessageCreated)).toBe(1);
  });

  it('stops delivery after unsubscribe', async () => {
    const bus = createWaterflowBus(silent);
    const received = vi.fn();
    const unsubscribe = bus.subscribe(WATERFLOW_TOPICS.notificationQueued, received);
    unsubscribe();

    await bus.publish(createEnvelope(WATERFLOW_TOPICS.notificationQueued, 'notifications'));
    expect(received).not.toHaveBeenCalled();
  });

  it('rejects envelopes that fail the schema', async () => {
    const bus = createWaterflowBus(silent);
    const received = vi.fn();
    bus.subscribe(WATERFLOW_TOPICS.notificationQueued, received);

    const invalid = {
      ...createEnvelope(WATERFLOW_TOPICS.notificationQueued, 'notifications'),
      version: 2,
    };

    await expect(bus.publish(invalid as never)).resolves.toBe(false);
    expect(received).not.toHaveBeenCalled();
  });

  it('isolates failing handlers', async () => {
    const bus = createWaterflowBus(silent);
    const healthy = vi.fn();

    bus.subscribe(WATERFLOW_TOPICS.toolInvocationRequested, () => {
      throw new Error('handler exploded');
    });
    bus.subscribe(WATERFLOW_TOPICS.toolInvocationRequested, healthy);

    await expect(
      bus.publish(createEnvelope(WATERFLOW_TOPICS.toolInvocationRequested, 'tools')),
    ).resolves.toBe(true);
    expect(healthy).toHaveBeenCalledTimes(1);
  });

  it('creates schema-valid envelopes with unique ids', () => {
    const first = createEnvelope(WATERFLOW_TOPICS.caravanLinkChanged, 'caravan');
    const second = createEnvelope(WATERFLOW_TOPICS.caravanLinkChanged, 'caravan');
    expect(first.id).not.toBe(second.id);
    expect(first.version).toBe(1);
  });
});
