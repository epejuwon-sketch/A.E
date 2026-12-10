import { waterflow, type WaterflowBus } from '@/lib/modules/waterflow';
import {
  WATERFLOW_TOPICS,
  type WaterflowEnvelope,
  type WaterflowTopic,
} from '@/lib/modules/waterflow/events';
import { logger } from '@/lib/platform/logger';

import { getNotificationService, type NotificationService } from './service';
import type { NotificationCategory, NotificationPriority } from './types';

interface BridgeRule {
  category: NotificationCategory;
  priority: NotificationPriority;
  title: string;
  message: (envelope: WaterflowEnvelope) => string;
  actionHref: string;
}

function stringField(envelope: WaterflowEnvelope, key: string): string | null {
  const value = envelope.payload[key];
  return typeof value === 'string' && value.length <= 200 ? value : null;
}

const RULES: Partial<Record<WaterflowTopic, BridgeRule>> = {
  [WATERFLOW_TOPICS.googleOAuthTokenRefreshFailed]: {
    category: 'google',
    priority: 'high',
    title: 'Google token refresh failed',
    message: (envelope) =>
      `Google could not refresh the stored access token${stringField(envelope, 'serviceId') ? ` for ${stringField(envelope, 'serviceId')}` : ''}. Reconnect or verify the integration.`,
    actionHref: '/integrations',
  },
  [WATERFLOW_TOPICS.googleOAuthConnectionRevoked]: {
    category: 'google',
    priority: 'high',
    title: 'Google account disconnected',
    message: () =>
      'The Google account connection was disconnected. Services that depended on it are no longer available.',
    actionHref: '/integrations',
  },
  [WATERFLOW_TOPICS.googleServiceDisconnected]: {
    category: 'google',
    priority: 'normal',
    title: 'Google service disconnected',
    message: (envelope) =>
      `${stringField(envelope, 'serviceId') ?? 'A Google service'} was disconnected. Other Google services may still be connected.`,
    actionHref: '/integrations',
  },
  [WATERFLOW_TOPICS.googlePermissionDenied]: {
    category: 'google',
    priority: 'high',
    title: 'Google permission denied',
    message: (envelope) =>
      `Google did not grant every requested permission${stringField(envelope, 'serviceId') ? ` for ${stringField(envelope, 'serviceId')}` : ''}. The service is not operational until consent is corrected.`,
    actionHref: '/integrations',
  },
  [WATERFLOW_TOPICS.accountPasswordChanged]: {
    category: 'security',
    priority: 'high',
    title: 'Account password changed',
    message: () => 'The owner password was changed. Other owner sessions were revoked.',
    actionHref: '/settings',
  },
  [WATERFLOW_TOPICS.accountSessionRevoked]: {
    category: 'security',
    priority: 'normal',
    title: 'Owner session revoked',
    message: () => 'An owner session was revoked. Review active sessions in Settings.',
    actionHref: '/settings',
  },
  [WATERFLOW_TOPICS.ownerEnrolled]: {
    category: 'security',
    priority: 'normal',
    title: 'Owner account enrolled',
    message: () => 'The owner account was created and activated.',
    actionHref: '/settings',
  },
};

export interface NotificationBridgeOptions {
  bus?: WaterflowBus;
  service?: NotificationService;
}

/** Bridges existing Waterflow events into durable owner notifications. */
export function registerNotificationEventBridge(
  options: NotificationBridgeOptions = {},
): () => void {
  const bus = options.bus ?? waterflow;
  const service = options.service ?? getNotificationService();
  const unsubscribes: Array<() => void> = [];

  for (const [topic, rule] of Object.entries(RULES) as Array<[WaterflowTopic, BridgeRule]>) {
    unsubscribes.push(
      bus.subscribe(topic, async (envelope) => {
        const ownerId = stringField(envelope, 'ownerId') ?? 'owner';
        try {
          await service.create({
            ownerId,
            category: rule.category,
            priority: rule.priority,
            title: rule.title,
            message: rule.message(envelope),
            actionHref: rule.actionHref,
            dedupeKey: `waterflow:${topic}:${envelope.id}`,
            metadata: { eventId: envelope.id, topic },
          });
        } catch (error) {
          logger.warn('notifications.bridge_failed', { topic, error });
        }
      }),
    );
  }

  return () => {
    for (const unsubscribe of unsubscribes) unsubscribe();
  };
}
