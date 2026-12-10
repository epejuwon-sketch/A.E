import { ValidationError } from '@/lib/platform/errors';
import { logger } from '@/lib/platform/logger';
import { waterflow, type WaterflowBus } from '@/lib/modules/waterflow';
import { createEnvelope, WATERFLOW_TOPICS } from '@/lib/modules/waterflow/events';

import { getEmailNotificationAdapter, type EmailNotificationAdapter } from './email';
import { createNotificationRepository, type NotificationRepositoryOptions } from './repository';
import {
  NOTIFICATION_CATEGORIES,
  NOTIFICATION_PRIORITIES,
  type CreateNotificationInput,
  type NotificationCategory,
  type NotificationChannel,
  type NotificationDelivery,
  type NotificationDeliveryStatus,
  type NotificationListFilters,
  type NotificationListResult,
  type NotificationPriority,
  type NotificationRecord,
  type NotificationRepository,
  type NotificationSettings,
  type NotificationSettingsUpdate,
  type NotificationStatus,
} from './types';

export interface NotificationCreateResult {
  notification: NotificationRecord | null;
  deduplicated: boolean;
  suppressed: boolean;
}

export interface NotificationService {
  create(input: CreateNotificationInput): Promise<NotificationCreateResult>;
  list(ownerId: string, filters?: NotificationListFilters): Promise<NotificationListResult>;
  unreadCount(ownerId: string): Promise<number>;
  markRead(ownerId: string, id: string): Promise<NotificationRecord | null>;
  markUnread(ownerId: string, id: string): Promise<NotificationRecord | null>;
  markAllRead(ownerId: string): Promise<number>;
  archive(ownerId: string, id: string, archived: boolean): Promise<NotificationRecord | null>;
  deliveries(ownerId: string, notificationId: string): Promise<NotificationDelivery[]>;
  pendingBrowser(ownerId: string, limit?: number): Promise<NotificationRecord[]>;
  acknowledgeDelivery(
    ownerId: string,
    notificationId: string,
    channel: NotificationChannel,
    status: NotificationDeliveryStatus,
    detail?: string | null,
  ): Promise<NotificationDelivery | null>;
  settings(ownerId: string): Promise<NotificationSettings>;
  updateSettings(
    ownerId: string,
    update: NotificationSettingsUpdate,
  ): Promise<NotificationSettings>;
  status(ownerId: string): Promise<NotificationStatus>;
  prune(ownerId: string): Promise<number>;
}

export interface NotificationServiceOptions {
  repository?: NotificationRepository;
  bus?: WaterflowBus;
  email?: EmailNotificationAdapter;
  now?: () => Date;
}

function assertCategory(value: string): asserts value is NotificationCategory {
  if (!NOTIFICATION_CATEGORIES.includes(value as NotificationCategory)) {
    throw new ValidationError('Unknown notification category.');
  }
}

function assertPriority(value: string): asserts value is NotificationPriority {
  if (!NOTIFICATION_PRIORITIES.includes(value as NotificationPriority)) {
    throw new ValidationError('Unknown notification priority.');
  }
}

function safeActionHref(value: string | null | undefined): string | null {
  if (!value) return null;
  if (value.length > 500 || !value.startsWith('/') || value.startsWith('//')) {
    throw new ValidationError('A notification action must be an internal path.');
  }
  return value;
}

export function createNotificationService(
  options: NotificationServiceOptions = {},
): NotificationService {
  const repository = options.repository ?? createNotificationRepository();
  const bus = options.bus ?? waterflow;
  const email = options.email ?? getEmailNotificationAdapter();
  const now = options.now ?? (() => new Date());

  function publish(
    topic: (typeof WATERFLOW_TOPICS)[keyof typeof WATERFLOW_TOPICS],
    payload: Record<string, unknown>,
  ): void {
    void bus.publish(createEnvelope(topic, 'notifications.service', payload));
  }

  return {
    async create(input) {
      assertCategory(input.category);
      assertPriority(input.priority ?? 'normal');
      const title = input.title.trim();
      const message = input.message.trim();
      if (title.length < 1 || title.length > 140) {
        throw new ValidationError('A notification title must be 1–140 characters.');
      }
      if (message.length < 1 || message.length > 4_000) {
        throw new ValidationError('A notification message must be 1–4000 characters.');
      }
      const actionHref = safeActionHref(input.actionHref);

      const settings = await repository.getSettings(input.ownerId);
      if (!settings.inAppEnabled || settings.categories[input.category] === false) {
        return { notification: null, deduplicated: false, suppressed: true };
      }

      const deliveries: Array<{
        channel: NotificationChannel;
        status: NotificationDeliveryStatus;
        detail?: string | null;
      }> = [{ channel: 'in_app', status: 'delivered' }];
      if (settings.browserEnabled) {
        deliveries.push({ channel: 'browser', status: 'pending' });
      }
      if (settings.emailEnabled) {
        const emailStatus = await email.status();
        deliveries.push({
          channel: 'email',
          status: emailStatus.state === 'available' ? 'pending' : 'unavailable',
          detail: emailStatus.detail,
        });
      }

      const result = await repository.create(
        {
          ...input,
          title,
          message,
          actionHref,
          priority: input.priority ?? 'normal',
          metadata: input.metadata ?? {},
        },
        deliveries,
      );

      if (!result.deduplicated) {
        publish(WATERFLOW_TOPICS.notificationCreated, {
          ownerId: input.ownerId,
          notificationId: result.notification.id,
          category: result.notification.category,
          priority: result.notification.priority,
          relatedJobId: result.notification.relatedJobId,
        });
      }

      return {
        notification: result.notification,
        deduplicated: result.deduplicated,
        suppressed: false,
      };
    },

    async list(ownerId, filters = {}) {
      return repository.list(ownerId, filters);
    },

    async unreadCount(ownerId) {
      return repository.unreadCount(ownerId);
    },

    async markRead(ownerId, id) {
      const notification = await repository.markRead(ownerId, id);
      if (notification) {
        publish(WATERFLOW_TOPICS.notificationRead, {
          ownerId,
          notificationId: notification.id,
          category: notification.category,
        });
      }
      return notification;
    },

    async markUnread(ownerId, id) {
      return repository.markUnread(ownerId, id);
    },

    async markAllRead(ownerId) {
      return repository.markAllRead(ownerId);
    },

    async archive(ownerId, id, archived) {
      const notification = await repository.archive(ownerId, id, archived);
      if (notification) {
        publish(WATERFLOW_TOPICS.notificationArchived, {
          ownerId,
          notificationId: notification.id,
          archived,
        });
      }
      return notification;
    },

    async deliveries(ownerId, notificationId) {
      return repository.deliveries(ownerId, notificationId);
    },

    async pendingBrowser(ownerId, limit) {
      return repository.pendingBrowser(ownerId, limit);
    },

    async acknowledgeDelivery(ownerId, notificationId, channel, status, detail = null) {
      if (!['in_app', 'browser', 'email'].includes(channel)) {
        throw new ValidationError('Unknown notification channel.');
      }
      if (!['pending', 'delivered', 'failed', 'unavailable'].includes(status)) {
        throw new ValidationError('Unknown notification delivery status.');
      }
      const delivery = await repository.acknowledgeDelivery(
        ownerId,
        notificationId,
        channel,
        status,
        detail,
      );
      if (delivery) {
        publish(
          status === 'delivered'
            ? WATERFLOW_TOPICS.notificationDeliveryDelivered
            : WATERFLOW_TOPICS.notificationDeliveryFailed,
          {
            ownerId,
            notificationId,
            channel,
            status,
          },
        );
      }
      return delivery;
    },

    async settings(ownerId) {
      return repository.getSettings(ownerId);
    },

    async updateSettings(ownerId, update) {
      if (update.retentionDays !== undefined) {
        if (
          !Number.isFinite(update.retentionDays) ||
          update.retentionDays < 1 ||
          update.retentionDays > 3650
        ) {
          throw new ValidationError('Notification retention must be between 1 and 3650 days.');
        }
      }
      if (update.categories) {
        for (const key of Object.keys(update.categories)) {
          assertCategory(key);
        }
      }
      return repository.updateSettings(ownerId, update);
    },

    async status(ownerId) {
      const [storage, settings, emailStatus] = await Promise.all([
        repository.describe(ownerId),
        repository.getSettings(ownerId),
        email.status(),
      ]);
      return {
        storage,
        settings,
        channels: [
          {
            channel: 'in_app',
            state: settings.inAppEnabled ? 'available' : 'disabled',
            detail: settings.inAppEnabled
              ? 'Notifications are stored in the durable in-app inbox.'
              : 'In-app notifications are disabled in notification settings.',
            delivery: 'in_app',
          },
          {
            channel: 'browser',
            state: settings.browserEnabled ? 'configured_unverified' : 'disabled',
            detail: settings.browserEnabled
              ? 'Browser delivery is enabled, but the browser permission and delivery are confirmed only after the client acknowledges a notification.'
              : 'Browser notifications are disabled until the owner enables them and grants permission.',
            delivery: 'client_side',
          },
          {
            channel: 'email',
            state: emailStatus.state,
            detail: emailStatus.detail,
            delivery: 'adapter_contract',
          },
        ],
      } satisfies NotificationStatus;
    },

    async prune(ownerId) {
      const settings = await repository.getSettings(ownerId);
      const cutoff = new Date(now().getTime() - settings.retentionDays * 86_400_000).toISOString();
      const removed = await repository.prune(ownerId, cutoff);
      if (removed > 0) {
        logger.info('notifications.pruned', {
          ownerId,
          removed,
          retentionDays: settings.retentionDays,
        });
      }
      return removed;
    },
  };
}

let defaultService: NotificationService | null = null;

export function getNotificationService(): NotificationService {
  defaultService ??= createNotificationService();
  return defaultService;
}

export function resetNotificationServiceForTests(): void {
  defaultService = null;
}

export type { NotificationRepositoryOptions };
