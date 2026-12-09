export const NOTIFICATION_CATEGORIES = [
  'job',
  'schedule',
  'research',
  'google',
  'security',
  'account',
  'reminder',
  'briefing',
  'goal',
  'project',
  'system',
] as const;
export type NotificationCategory = (typeof NOTIFICATION_CATEGORIES)[number];

export const NOTIFICATION_PRIORITIES = ['low', 'normal', 'high', 'critical'] as const;
export type NotificationPriority = (typeof NOTIFICATION_PRIORITIES)[number];

export const NOTIFICATION_CHANNELS = ['in_app', 'browser', 'email'] as const;
export type NotificationChannel = (typeof NOTIFICATION_CHANNELS)[number];

export const NOTIFICATION_DELIVERY_STATUSES = [
  'pending',
  'delivered',
  'failed',
  'unavailable',
] as const;
export type NotificationDeliveryStatus = (typeof NOTIFICATION_DELIVERY_STATUSES)[number];

export interface NotificationRecord {
  id: string;
  ownerId: string;
  category: NotificationCategory;
  priority: NotificationPriority;
  title: string;
  message: string;
  relatedJobId: string | null;
  relatedScheduleId: string | null;
  actionHref: string | null;
  dedupeKey: string | null;
  metadata: Record<string, unknown>;
  readAt: string | null;
  archivedAt: string | null;
  expiresAt: string | null;
  createdAt: string;
}

export interface NotificationDelivery {
  id: string;
  notificationId: string;
  ownerId: string;
  channel: NotificationChannel;
  status: NotificationDeliveryStatus;
  attemptCount: number;
  lastError: string | null;
  deliveredAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface NotificationSettings {
  ownerId: string;
  inAppEnabled: boolean;
  browserEnabled: boolean;
  emailEnabled: boolean;
  categories: Record<NotificationCategory, boolean>;
  retentionDays: number;
  updatedAt: string;
}

export interface NotificationSettingsUpdate {
  inAppEnabled?: boolean;
  browserEnabled?: boolean;
  emailEnabled?: boolean;
  categories?: Partial<Record<NotificationCategory, boolean>>;
  retentionDays?: number;
}

export interface CreateNotificationInput {
  ownerId: string;
  category: NotificationCategory;
  priority?: NotificationPriority;
  title: string;
  message: string;
  relatedJobId?: string | null;
  relatedScheduleId?: string | null;
  actionHref?: string | null;
  dedupeKey?: string | null;
  metadata?: Record<string, unknown>;
  expiresAt?: string | null;
}

export interface NotificationListFilters {
  status?: 'unread' | 'read' | 'archived' | 'all';
  category?: NotificationCategory | null;
  priority?: NotificationPriority | null;
  query?: string;
  limit?: number;
  offset?: number;
}

export interface NotificationListResult {
  items: NotificationRecord[];
  total: number;
  unread: number;
  offset: number;
  limit: number;
}

export interface NotificationChannelState {
  channel: NotificationChannel;
  state: 'available' | 'configured_unverified' | 'disabled' | 'unavailable';
  detail: string;
  delivery: 'in_app' | 'client_side' | 'adapter_contract';
}

export interface NotificationStatus {
  storage: {
    state: 'ready' | 'error';
    detail: string;
    total: number;
    unread: number;
    pendingBrowser: number;
  };
  settings: NotificationSettings;
  channels: NotificationChannelState[];
}

export interface NotificationRepository {
  create(
    input: CreateNotificationInput,
    deliveries: Array<{
      channel: NotificationChannel;
      status: NotificationDeliveryStatus;
      detail?: string | null;
    }>,
  ): Promise<{ notification: NotificationRecord; deduplicated: boolean }>;
  list(ownerId: string, filters?: NotificationListFilters): Promise<NotificationListResult>;
  unreadCount(ownerId: string): Promise<number>;
  get(ownerId: string, id: string): Promise<NotificationRecord | null>;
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
  getSettings(ownerId: string): Promise<NotificationSettings>;
  updateSettings(
    ownerId: string,
    update: NotificationSettingsUpdate,
  ): Promise<NotificationSettings>;
  describe(ownerId: string): Promise<NotificationStatus['storage']>;
  prune(ownerId: string, before: string): Promise<number>;
}

export const DEFAULT_NOTIFICATION_CATEGORIES: Record<NotificationCategory, boolean> = {
  job: true,
  schedule: true,
  research: true,
  google: true,
  security: true,
  account: true,
  reminder: true,
  briefing: true,
  goal: true,
  project: true,
  system: true,
};
