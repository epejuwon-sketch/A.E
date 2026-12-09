// @vitest-environment node
import type { DatabaseSync } from 'node:sqlite';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { openDatabase, runMigrations } from '@/lib/db';
import {
  createNotificationRepository,
  createNotificationService,
  type NotificationRepository,
  type NotificationService,
} from '@/lib/modules/notifications';
import { createWaterflowBus } from '@/lib/modules/waterflow';

let db: DatabaseSync;
let repository: NotificationRepository;
let service: NotificationService;
let tick: number;
let nowIso: string;

beforeEach(() => {
  db = openDatabase(':memory:');
  runMigrations(db);
  tick = 0;
  nowIso = '2026-01-01T09:00:00.000Z';
  const now = () => new Date(Date.parse(nowIso) + tick++).toISOString();
  repository = createNotificationRepository({ db, now, generateId: () => crypto.randomUUID() });
  service = createNotificationService({ repository, bus: createWaterflowBus() });
});

afterEach(() => {
  db.close();
});

describe('durable notification inbox', () => {
  it('creates an owner-scoped notification with an in-app delivery', async () => {
    const created = await service.create({
      ownerId: 'owner',
      category: 'reminder',
      priority: 'high',
      title: 'Reminder',
      message: 'Review CARAVAN',
      actionHref: '/jobs',
    });
    expect(created.suppressed).toBe(false);
    expect(created.notification).toMatchObject({
      ownerId: 'owner',
      category: 'reminder',
      readAt: null,
    });
    await expect(service.unreadCount('owner')).resolves.toBe(1);
    const deliveries = await service.deliveries('owner', created.notification!.id);
    expect(deliveries).toEqual([
      expect.objectContaining({ channel: 'in_app', status: 'delivered' }),
    ]);
  });

  it('deduplicates the same event and keeps the original notification', async () => {
    const first = await service.create({
      ownerId: 'owner',
      category: 'job',
      title: 'Job completed',
      message: 'One',
      dedupeKey: 'job:one:completed',
    });
    const second = await service.create({
      ownerId: 'owner',
      category: 'job',
      title: 'Job completed again',
      message: 'Two',
      dedupeKey: 'job:one:completed',
    });
    expect(second.deduplicated).toBe(true);
    expect(second.notification?.id).toBe(first.notification?.id);
    await expect(service.list('owner')).resolves.toMatchObject({ total: 1 });
  });

  it('marks read and unread without losing the record', async () => {
    const created = await service.create({
      ownerId: 'owner',
      category: 'system',
      title: 'System',
      message: 'Status',
    });
    const id = created.notification!.id;
    const read = await service.markRead('owner', id);
    expect(typeof read?.readAt).toBe('string');
    await expect(service.unreadCount('owner')).resolves.toBe(0);
    await expect(service.markUnread('owner', id)).resolves.toMatchObject({ readAt: null });
    await expect(service.unreadCount('owner')).resolves.toBe(1);
    const archived = await service.archive('owner', id, true);
    expect(typeof archived?.archivedAt).toBe('string');
    await expect(service.list('owner', { status: 'archived' })).resolves.toMatchObject({
      total: 1,
    });
  });

  it('respects category and in-app preferences instead of creating silently', async () => {
    await service.updateSettings('owner', { categories: { reminder: false } });
    const suppressed = await service.create({
      ownerId: 'owner',
      category: 'reminder',
      title: 'Reminder',
      message: 'Suppressed',
    });
    expect(suppressed).toMatchObject({ notification: null, suppressed: true });
    await expect(service.list('owner')).resolves.toMatchObject({ total: 0 });
  });

  it('delivers browser notifications only after the client acknowledges them', async () => {
    await service.updateSettings('owner', { browserEnabled: true });
    const created = await service.create({
      ownerId: 'owner',
      category: 'schedule',
      title: 'Schedule missed',
      message: 'A scheduled time was missed.',
    });
    const pending = await service.pendingBrowser('owner');
    expect(pending.map((entry) => entry.id)).toEqual([created.notification!.id]);
    await service.acknowledgeDelivery('owner', created.notification!.id, 'browser', 'delivered');
    await expect(service.pendingBrowser('owner')).resolves.toEqual([]);
    const deliveries = await service.deliveries('owner', created.notification!.id);
    expect(deliveries).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ channel: 'browser', status: 'delivered' }),
      ]),
    );
  });

  it('reports email as unavailable instead of pretending it is configured', async () => {
    await service.updateSettings('owner', { emailEnabled: true });
    const created = await service.create({
      ownerId: 'owner',
      category: 'security',
      title: 'Security',
      message: 'A security event occurred.',
    });
    const deliveries = await service.deliveries('owner', created.notification!.id);
    expect(deliveries).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ channel: 'email', status: 'unavailable' }),
      ]),
    );
    const status = await service.status('owner');
    expect(status.channels.find((channel) => channel.channel === 'email')?.state).toBe(
      'unavailable',
    );
  });

  it('applies the owner retention window', async () => {
    await service.updateSettings('owner', { retentionDays: 1 });
    await service.create({
      ownerId: 'owner',
      category: 'system',
      title: 'Old',
      message: 'Old message',
    });
    nowIso = '2026-01-04T09:00:00.000Z';
    await expect(service.prune('owner')).resolves.toBe(1);
    await expect(service.list('owner')).resolves.toMatchObject({ total: 0 });
  });

  it('keeps owners isolated', async () => {
    await service.create({ ownerId: 'owner-a', category: 'job', title: 'A', message: 'A' });
    await service.create({ ownerId: 'owner-b', category: 'job', title: 'B', message: 'B' });
    await expect(service.list('owner-a')).resolves.toMatchObject({ total: 1 });
    await expect(service.list('owner-b')).resolves.toMatchObject({ total: 1 });
    await expect(service.unreadCount('owner-a')).resolves.toBe(1);
  });
});
