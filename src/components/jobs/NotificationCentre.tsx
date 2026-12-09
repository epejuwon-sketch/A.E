'use client';

import { useCallback, useEffect, useState } from 'react';

import { StatusPill } from '@/components/ui/StatusPill';
import { api, ApiError } from '@/lib/client/api';
import type {
  NotificationCategory,
  NotificationListResult,
  NotificationPriority,
  NotificationRecord,
  NotificationSettings,
  NotificationSettingsUpdate,
  NotificationStatus,
} from '@/lib/modules/notifications';

import { formatDateTime, label, NOTIFICATION_CATEGORY_LABELS, priorityTone } from './format';

type NotificationsResponse = NotificationListResult & { requestId: string };
type SettingsResponse = { settings: NotificationSettings; requestId: string };
type StatusResponse = { status: NotificationStatus; requestId: string };
type PendingResponse = { notifications: NotificationRecord[]; requestId: string };
type NotificationResponse = { notification: NotificationRecord; requestId: string };

const CATEGORIES: Array<NotificationCategory | 'all'> = [
  'all',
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
];

export function NotificationCentre({ onChanged }: { onChanged: () => void }) {
  const [statusFilter, setStatusFilter] = useState<'all' | 'unread' | 'read' | 'archived'>('all');
  const [category, setCategory] = useState<NotificationCategory | 'all'>('all');
  const [priority, setPriority] = useState<NotificationPriority | 'all'>('all');
  const [result, setResult] = useState<NotificationsResponse | null>(null);
  const [settings, setSettings] = useState<NotificationSettings | null>(null);
  const [status, setStatus] = useState<NotificationStatus | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const query = new URLSearchParams({ status: statusFilter, limit: '50' });
      if (category !== 'all') query.set('category', category);
      if (priority !== 'all') query.set('priority', priority);
      const [list, settingsResult, statusResult] = await Promise.all([
        api.get<NotificationsResponse>(`/api/notifications?${query.toString()}`),
        api.get<SettingsResponse>('/api/notifications/settings'),
        api.get<StatusResponse>('/api/notifications/status'),
      ]);
      setResult(list);
      setSettings(settingsResult.settings);
      setStatus(statusResult.status);
      setError(null);
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'Notifications could not be loaded.');
    }
  }, [category, priority, statusFilter]);

  useEffect(() => {
    queueMicrotask(() => {
      void load();
    });
  }, [load]);

  useEffect(() => {
    if (!settings?.browserEnabled) return;
    if (typeof window === 'undefined' || !('Notification' in window)) return;
    if (Notification.permission !== 'granted') return;
    let cancelled = false;

    async function deliver(): Promise<void> {
      try {
        const pending = await api.get<PendingResponse>('/api/notifications/browser/pending');
        for (const notification of pending.notifications) {
          if (cancelled) return;
          try {
            new Notification(notification.title, {
              body: notification.message,
              tag: notification.id,
            });
            await api.post(`/api/notifications/${notification.id}/delivery`, {
              channel: 'browser',
              status: 'delivered',
            });
          } catch {
            await api.post(`/api/notifications/${notification.id}/delivery`, {
              channel: 'browser',
              status: 'failed',
              detail: 'The browser could not display the notification.',
            });
          }
        }
      } catch {
        // The in-app inbox remains authoritative.
      }
    }

    void deliver();
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') void deliver();
    }, 30_000);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [settings?.browserEnabled]);

  async function action(
    notification: NotificationRecord,
    actionName: 'read' | 'unread' | 'archive' | 'unarchive',
  ): Promise<void> {
    setBusy(`${notification.id}:${actionName}`);
    try {
      await api.patch<NotificationResponse>(`/api/notifications/${notification.id}`, {
        action: actionName,
      });
      await load();
      onChanged();
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'The notification action failed.');
    } finally {
      setBusy(null);
    }
  }

  async function markAllRead(): Promise<void> {
    setBusy('read-all');
    try {
      await api.post('/api/notifications/read-all');
      await load();
      onChanged();
    } catch (caught) {
      setError(
        caught instanceof ApiError ? caught.message : 'Notifications could not be marked read.',
      );
    } finally {
      setBusy(null);
    }
  }

  async function saveSettings(patch: NotificationSettingsUpdate): Promise<void> {
    setBusy('settings');
    try {
      const response = await api.patch<SettingsResponse>('/api/notifications/settings', patch);
      setSettings(response.settings);
      setNotice('Notification settings saved.');
      await load();
    } catch (caught) {
      setError(
        caught instanceof ApiError ? caught.message : 'Notification settings could not be saved.',
      );
    } finally {
      setBusy(null);
    }
  }

  async function enableBrowser(): Promise<void> {
    if (typeof window === 'undefined' || !('Notification' in window)) {
      setError('This browser does not support notifications.');
      return;
    }
    const permission = await Notification.requestPermission();
    if (permission !== 'granted') {
      setError(
        'Browser notification permission was not granted. In-app notifications remain active.',
      );
      return;
    }
    await saveSettings({ browserEnabled: true });
  }

  async function prune(): Promise<void> {
    setBusy('prune');
    try {
      const response = await api.post<{ removed: number }>('/api/notifications/prune');
      setNotice(`Retention removed ${response.removed} notification(s).`);
      await load();
      onChanged();
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'Retention cleanup failed.');
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="ae-notifications">
      <div className="ae-jobs__filters">
        <label className="ae-field">
          <span>Inbox</span>
          <select
            value={statusFilter}
            onChange={(event) => setStatusFilter(event.target.value as typeof statusFilter)}
          >
            <option value="all">All</option>
            <option value="unread">Unread</option>
            <option value="read">Read</option>
            <option value="archived">Archived</option>
          </select>
        </label>
        <label className="ae-field">
          <span>Category</span>
          <select
            value={category}
            onChange={(event) => setCategory(event.target.value as NotificationCategory | 'all')}
          >
            {CATEGORIES.map((entry) => (
              <option key={entry} value={entry}>
                {entry === 'all' ? 'All categories' : NOTIFICATION_CATEGORY_LABELS[entry]}
              </option>
            ))}
          </select>
        </label>
        <label className="ae-field">
          <span>Priority</span>
          <select
            value={priority}
            onChange={(event) => setPriority(event.target.value as NotificationPriority | 'all')}
          >
            <option value="all">All priorities</option>
            <option value="critical">Critical</option>
            <option value="high">High</option>
            <option value="normal">Normal</option>
            <option value="low">Low</option>
          </select>
        </label>
        <button
          type="button"
          className="ae-button ae-button--quiet"
          onClick={() => void markAllRead()}
          disabled={busy === 'read-all'}
        >
          Mark all read
        </button>
      </div>

      {error ? (
        <p className="ae-form__error" role="alert">
          {error}
        </p>
      ) : null}
      {notice ? (
        <p className="ae-fineprint" role="status">
          {notice}
        </p>
      ) : null}

      <div className="ae-notifications__list">
        {result?.items.length ? (
          result.items.map((notification) => (
            <article
              className={`ae-notification ${notification.readAt ? '' : 'ae-notification--unread'}`}
              key={notification.id}
            >
              <div className="ae-notification__head">
                <div>
                  <h3 className="ae-card__title">{notification.title}</h3>
                  <p className="ae-fineprint">
                    {NOTIFICATION_CATEGORY_LABELS[notification.category]} ·{' '}
                    {formatDateTime(notification.createdAt)}
                  </p>
                </div>
                <StatusPill tone={priorityTone(notification.priority)}>
                  {label(notification.priority)}
                </StatusPill>
              </div>
              <p className="ae-card__body">{notification.message}</p>
              <div className="ae-inline">
                {notification.actionHref ? (
                  <a className="ae-button ae-button--quiet" href={notification.actionHref}>
                    Open
                  </a>
                ) : null}
                {!notification.readAt ? (
                  <button
                    type="button"
                    className="ae-button ae-button--quiet"
                    onClick={() => void action(notification, 'read')}
                    disabled={busy === `${notification.id}:read`}
                  >
                    Mark read
                  </button>
                ) : (
                  <button
                    type="button"
                    className="ae-button ae-button--quiet"
                    onClick={() => void action(notification, 'unread')}
                    disabled={busy === `${notification.id}:unread`}
                  >
                    Mark unread
                  </button>
                )}
                {notification.archivedAt ? (
                  <button
                    type="button"
                    className="ae-button ae-button--quiet"
                    onClick={() => void action(notification, 'unarchive')}
                    disabled={busy === `${notification.id}:unarchive`}
                  >
                    Restore
                  </button>
                ) : (
                  <button
                    type="button"
                    className="ae-button ae-button--quiet"
                    onClick={() => void action(notification, 'archive')}
                    disabled={busy === `${notification.id}:archive`}
                  >
                    Archive
                  </button>
                )}
              </div>
            </article>
          ))
        ) : (
          <div className="ae-card">
            <h2 className="ae-card__title">No notifications match this view</h2>
            <p className="ae-card__body">
              A E only creates notifications for real events. Nothing is generated to fill the
              inbox.
            </p>
          </div>
        )}
      </div>

      {settings ? (
        <div className="ae-card ae-notification-settings">
          <h2 className="ae-card__title">Delivery and retention</h2>
          <div className="ae-form__grid">
            <label className="ae-check">
              <input
                type="checkbox"
                checked={settings.inAppEnabled}
                onChange={(event) => void saveSettings({ inAppEnabled: event.target.checked })}
              />
              <span>In-app inbox</span>
            </label>
            <label className="ae-check">
              <input
                type="checkbox"
                checked={settings.browserEnabled}
                onChange={(event) => {
                  if (event.target.checked) void enableBrowser();
                  else void saveSettings({ browserEnabled: false });
                }}
              />
              <span>Browser notifications</span>
            </label>
            <label className="ae-check">
              <input
                type="checkbox"
                checked={settings.emailEnabled}
                onChange={(event) => void saveSettings({ emailEnabled: event.target.checked })}
              />
              <span>Email adapter (unavailable until configured)</span>
            </label>
            <label className="ae-field">
              <span>Retention (days)</span>
              <input
                type="number"
                min={1}
                max={3650}
                value={settings.retentionDays}
                onChange={(event) =>
                  void saveSettings({ retentionDays: Number(event.target.value) })
                }
              />
            </label>
          </div>
          <div className="ae-notification-settings__categories">
            {(Object.keys(NOTIFICATION_CATEGORY_LABELS) as NotificationCategory[]).map((entry) => (
              <label className="ae-check" key={entry}>
                <input
                  type="checkbox"
                  checked={settings.categories[entry]}
                  onChange={(event) =>
                    void saveSettings({ categories: { [entry]: event.target.checked } })
                  }
                />
                <span>{NOTIFICATION_CATEGORY_LABELS[entry]}</span>
              </label>
            ))}
          </div>
          <ul className="ae-fineprint">
            {status?.channels.map((channel) => (
              <li key={channel.channel}>
                {label(channel.channel)}: {label(channel.state)} — {channel.detail}
              </li>
            ))}
          </ul>
          <div className="ae-inline">
            <button
              type="button"
              className="ae-button ae-button--quiet"
              onClick={() => void prune()}
              disabled={busy === 'prune'}
            >
              Run retention cleanup
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
