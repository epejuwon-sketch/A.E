/* eslint-disable @typescript-eslint/require-await -- node:sqlite is synchronous. */
import type { DatabaseSync } from 'node:sqlite';

import { getDatabase } from '@/lib/db';

import {
  DEFAULT_NOTIFICATION_CATEGORIES,
  type NotificationCategory,
  type NotificationChannel,
  type NotificationDelivery,
  type NotificationDeliveryStatus,
  type NotificationListResult,
  type NotificationRecord,
  type NotificationRepository,
  type NotificationSettings,
  type NotificationStatus,
} from './types';

interface NotificationRow {
  id: string;
  owner_id: string;
  category: NotificationCategory;
  priority: NotificationRecord['priority'];
  title: string;
  message: string;
  related_job_id: string | null;
  related_schedule_id: string | null;
  action_href: string | null;
  dedupe_key: string | null;
  metadata_json: string;
  read_at: string | null;
  archived_at: string | null;
  expires_at: string | null;
  created_at: string;
}

interface DeliveryRow {
  id: string;
  notification_id: string;
  owner_id: string;
  channel: NotificationChannel;
  status: NotificationDeliveryStatus;
  attempt_count: number;
  last_error: string | null;
  delivered_at: string | null;
  created_at: string;
  updated_at: string;
}

interface SettingsRow {
  owner_id: string;
  in_app_enabled: number;
  browser_enabled: number;
  email_enabled: number;
  categories_json: string;
  retention_days: number;
  updated_at: string;
}

function parseJson<T>(value: string, fallback: T): T {
  try {
    return JSON.parse(value) as T;
  } catch {
    return fallback;
  }
}

function toNotification(row: NotificationRow): NotificationRecord {
  return {
    id: row.id,
    ownerId: row.owner_id,
    category: row.category,
    priority: row.priority,
    title: row.title,
    message: row.message,
    relatedJobId: row.related_job_id,
    relatedScheduleId: row.related_schedule_id,
    actionHref: row.action_href,
    dedupeKey: row.dedupe_key,
    metadata: parseJson<Record<string, unknown>>(row.metadata_json, {}),
    readAt: row.read_at,
    archivedAt: row.archived_at,
    expiresAt: row.expires_at,
    createdAt: row.created_at,
  };
}

function toDelivery(row: DeliveryRow): NotificationDelivery {
  return {
    id: row.id,
    notificationId: row.notification_id,
    ownerId: row.owner_id,
    channel: row.channel,
    status: row.status,
    attemptCount: Number(row.attempt_count),
    lastError: row.last_error,
    deliveredAt: row.delivered_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function settingsFromRow(
  row: SettingsRow | undefined,
  ownerId: string,
  now: string,
): NotificationSettings {
  if (!row) {
    return {
      ownerId,
      inAppEnabled: true,
      browserEnabled: false,
      emailEnabled: false,
      categories: { ...DEFAULT_NOTIFICATION_CATEGORIES },
      retentionDays: 90,
      updatedAt: now,
    };
  }
  return {
    ownerId: row.owner_id,
    inAppEnabled: row.in_app_enabled === 1,
    browserEnabled: row.browser_enabled === 1,
    emailEnabled: row.email_enabled === 1,
    categories: {
      ...DEFAULT_NOTIFICATION_CATEGORIES,
      ...parseJson<Partial<Record<NotificationCategory, boolean>>>(row.categories_json, {}),
    },
    retentionDays: Number(row.retention_days),
    updatedAt: row.updated_at,
  };
}

export interface NotificationRepositoryOptions {
  db?: DatabaseSync;
  now?: () => string;
  generateId?: () => string;
}

export function createNotificationRepository(
  options: NotificationRepositoryOptions = {},
): NotificationRepository {
  const db = options.db ?? getDatabase();
  const now = options.now ?? (() => new Date().toISOString());
  const generateId = options.generateId ?? (() => crypto.randomUUID());

  function get(ownerId: string, id: string): NotificationRecord | null {
    const row = db
      .prepare('SELECT * FROM notifications WHERE owner_id = ? AND id = ?')
      .get(ownerId, id) as NotificationRow | undefined;
    return row ? toNotification(row) : null;
  }

  function getSettings(ownerId: string): NotificationSettings {
    const row = db
      .prepare('SELECT * FROM notification_settings WHERE owner_id = ?')
      .get(ownerId) as SettingsRow | undefined;
    return settingsFromRow(row, ownerId, now());
  }

  return {
    async create(input, deliveries) {
      const at = now();
      const id = generateId();
      const result = db
        .prepare(
          `INSERT OR IGNORE INTO notifications
             (id, owner_id, category, priority, title, message, related_job_id,
              related_schedule_id, action_href, dedupe_key, metadata_json, expires_at, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          id,
          input.ownerId,
          input.category,
          input.priority ?? 'normal',
          input.title,
          input.message,
          input.relatedJobId ?? null,
          input.relatedScheduleId ?? null,
          input.actionHref ?? null,
          input.dedupeKey ?? null,
          JSON.stringify(input.metadata ?? {}),
          input.expiresAt ?? null,
          at,
        );

      if (Number(result.changes ?? 0) === 0 && input.dedupeKey) {
        const existing = db
          .prepare('SELECT * FROM notifications WHERE owner_id = ? AND dedupe_key = ?')
          .get(input.ownerId, input.dedupeKey) as NotificationRow | undefined;
        if (existing) return { notification: toNotification(existing), deduplicated: true };
      }

      for (const delivery of deliveries) {
        db.prepare(
          `INSERT OR IGNORE INTO notification_deliveries
             (id, notification_id, owner_id, channel, status, attempt_count, last_error,
              delivered_at, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, 0, ?, ?, ?, ?)`,
        ).run(
          generateId(),
          id,
          input.ownerId,
          delivery.channel,
          delivery.status,
          delivery.detail ?? null,
          delivery.status === 'delivered' ? at : null,
          at,
          at,
        );
      }

      const created = get(input.ownerId, id);
      if (!created) throw new Error('Notification could not be read back.');
      return { notification: created, deduplicated: false };
    },

    async list(ownerId, filters = {}) {
      const status = filters.status ?? 'all';
      const where: string[] = ['owner_id = ?'];
      const params: Array<string | number> = [ownerId];
      if (status === 'unread') where.push('read_at IS NULL AND archived_at IS NULL');
      if (status === 'read') where.push('read_at IS NOT NULL AND archived_at IS NULL');
      if (status === 'archived') where.push('archived_at IS NOT NULL');
      if (filters.category) {
        where.push('category = ?');
        params.push(filters.category);
      }
      if (filters.priority) {
        where.push('priority = ?');
        params.push(filters.priority);
      }
      if (filters.query?.trim()) {
        where.push('(title LIKE ? OR message LIKE ?)');
        const term = `%${filters.query.trim()}%`;
        params.push(term, term);
      }
      const limit = Math.min(100, Math.max(1, filters.limit ?? 25));
      const offset = Math.max(0, filters.offset ?? 0);
      const clause = where.join(' AND ');
      const rows = db
        .prepare(
          `SELECT * FROM notifications WHERE ${clause} ORDER BY created_at DESC LIMIT ? OFFSET ?`,
        )
        .all(...params, limit, offset) as unknown as NotificationRow[];
      const totalRow = db
        .prepare(`SELECT COUNT(*) AS count FROM notifications WHERE ${clause}`)
        .get(...params) as { count: number };
      const unreadRow = db
        .prepare(
          'SELECT COUNT(*) AS count FROM notifications WHERE owner_id = ? AND read_at IS NULL AND archived_at IS NULL',
        )
        .get(ownerId) as { count: number };
      return {
        items: rows.map(toNotification),
        total: Number(totalRow.count),
        unread: Number(unreadRow.count),
        offset,
        limit,
      } satisfies NotificationListResult;
    },

    async unreadCount(ownerId) {
      const row = db
        .prepare(
          'SELECT COUNT(*) AS count FROM notifications WHERE owner_id = ? AND read_at IS NULL AND archived_at IS NULL',
        )
        .get(ownerId) as { count: number };
      return Number(row.count);
    },

    async get(ownerId, id) {
      return get(ownerId, id);
    },

    async markRead(ownerId, id) {
      const at = now();
      db.prepare(
        'UPDATE notifications SET read_at = COALESCE(read_at, ?) WHERE owner_id = ? AND id = ?',
      ).run(at, ownerId, id);
      return get(ownerId, id);
    },

    async markUnread(ownerId, id) {
      db.prepare('UPDATE notifications SET read_at = NULL WHERE owner_id = ? AND id = ?').run(
        ownerId,
        id,
      );
      return get(ownerId, id);
    },

    async markAllRead(ownerId) {
      const result = db
        .prepare(
          'UPDATE notifications SET read_at = ? WHERE owner_id = ? AND read_at IS NULL AND archived_at IS NULL',
        )
        .run(now(), ownerId);
      return Number(result.changes ?? 0);
    },

    async archive(ownerId, id, archived) {
      db.prepare('UPDATE notifications SET archived_at = ? WHERE owner_id = ? AND id = ?').run(
        archived ? now() : null,
        ownerId,
        id,
      );
      return get(ownerId, id);
    },

    async deliveries(ownerId, notificationId) {
      const rows = db
        .prepare(
          'SELECT * FROM notification_deliveries WHERE owner_id = ? AND notification_id = ? ORDER BY created_at ASC',
        )
        .all(ownerId, notificationId) as unknown as DeliveryRow[];
      return rows.map(toDelivery);
    },

    async pendingBrowser(ownerId, limit = 10) {
      const rows = db
        .prepare(
          `SELECT n.* FROM notifications n
           JOIN notification_deliveries d ON d.notification_id = n.id
           WHERE n.owner_id = ? AND d.channel = 'browser' AND d.status = 'pending'
             AND n.archived_at IS NULL
           ORDER BY n.created_at ASC LIMIT ?`,
        )
        .all(ownerId, Math.min(25, Math.max(1, limit))) as unknown as NotificationRow[];
      return rows.map(toNotification);
    },

    async acknowledgeDelivery(ownerId, notificationId, channel, status, detail = null) {
      const at = now();
      const result = db
        .prepare(
          `UPDATE notification_deliveries
           SET status = ?, attempt_count = attempt_count + 1, last_error = ?,
               delivered_at = CASE WHEN ? = 'delivered' THEN ? ELSE delivered_at END,
               updated_at = ?
           WHERE owner_id = ? AND notification_id = ? AND channel = ?`,
        )
        .run(status, detail, status, at, at, ownerId, notificationId, channel);
      if (Number(result.changes ?? 0) === 0) return null;
      const row = db
        .prepare(
          'SELECT * FROM notification_deliveries WHERE owner_id = ? AND notification_id = ? AND channel = ?',
        )
        .get(ownerId, notificationId, channel) as DeliveryRow | undefined;
      return row ? toDelivery(row) : null;
    },

    async getSettings(ownerId) {
      return getSettings(ownerId);
    },

    async updateSettings(ownerId, update) {
      const current = getSettings(ownerId);
      const next = {
        inAppEnabled: update.inAppEnabled ?? current.inAppEnabled,
        browserEnabled: update.browserEnabled ?? current.browserEnabled,
        emailEnabled: update.emailEnabled ?? current.emailEnabled,
        categories: { ...current.categories, ...update.categories },
        retentionDays: update.retentionDays ?? current.retentionDays,
      };
      const at = now();
      db.prepare(
        `INSERT INTO notification_settings
           (owner_id, in_app_enabled, browser_enabled, email_enabled, categories_json,
            retention_days, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(owner_id) DO UPDATE SET
           in_app_enabled = excluded.in_app_enabled,
           browser_enabled = excluded.browser_enabled,
           email_enabled = excluded.email_enabled,
           categories_json = excluded.categories_json,
           retention_days = excluded.retention_days,
           updated_at = excluded.updated_at`,
      ).run(
        ownerId,
        next.inAppEnabled ? 1 : 0,
        next.browserEnabled ? 1 : 0,
        next.emailEnabled ? 1 : 0,
        JSON.stringify(next.categories),
        Math.min(3650, Math.max(1, Math.round(next.retentionDays))),
        at,
      );
      return getSettings(ownerId);
    },

    async describe(ownerId) {
      try {
        const total = db
          .prepare('SELECT COUNT(*) AS count FROM notifications WHERE owner_id = ?')
          .get(ownerId) as { count: number };
        const unread = db
          .prepare(
            'SELECT COUNT(*) AS count FROM notifications WHERE owner_id = ? AND read_at IS NULL AND archived_at IS NULL',
          )
          .get(ownerId) as { count: number };
        const pending = db
          .prepare(
            `SELECT COUNT(*) AS count FROM notification_deliveries
             WHERE owner_id = ? AND channel = 'browser' AND status = 'pending'`,
          )
          .get(ownerId) as { count: number };
        return {
          state: 'ready',
          detail: 'Notification storage is writable.',
          total: Number(total.count),
          unread: Number(unread.count),
          pendingBrowser: Number(pending.count),
        } satisfies NotificationStatus['storage'];
      } catch {
        return {
          state: 'error',
          detail: 'Notification storage could not be read.',
          total: 0,
          unread: 0,
          pendingBrowser: 0,
        };
      }
    },

    async prune(ownerId, before) {
      const result = db
        .prepare(
          `DELETE FROM notifications
           WHERE owner_id = ?
             AND (created_at < ? OR (expires_at IS NOT NULL AND expires_at <= ?))`,
        )
        .run(ownerId, before, now());
      return Number(result.changes ?? 0);
    },
  };
}
