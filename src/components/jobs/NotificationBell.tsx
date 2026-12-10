'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';

import { api } from '@/lib/client/api';

export function NotificationBell({ enabled }: { enabled: boolean }) {
  const [unread, setUnread] = useState(0);

  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;

    async function load(): Promise<void> {
      try {
        const result = await api.get<{ unread: number }>('/api/notifications/unread-count');
        if (!cancelled) setUnread(result.unread);
      } catch {
        if (!cancelled) setUnread(0);
      }
    }

    void load();
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') void load();
    }, 30_000);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [enabled]);

  if (!enabled) return null;

  return (
    <Link
      href="/jobs#notifications"
      className="ae-bell"
      aria-label={unread > 0 ? `${unread} unread notifications` : 'Notifications'}
      title="Notifications"
    >
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <path
          d="M6 9a6 6 0 1 1 12 0c0 4 1.5 5 2 6H4c.5-1 2-2 2-6Z"
          stroke="currentColor"
          strokeWidth="1.5"
          strokeLinejoin="round"
        />
        <path
          d="M10 19a2 2 0 0 0 4 0"
          stroke="currentColor"
          strokeWidth="1.5"
          strokeLinecap="round"
        />
      </svg>
      {unread > 0 ? <span className="ae-bell__count">{unread > 99 ? '99+' : unread}</span> : null}
    </Link>
  );
}
