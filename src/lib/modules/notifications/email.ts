export interface EmailNotificationMessage {
  ownerId: string;
  title: string;
  message: string;
  category: string;
  priority: string;
}

export interface EmailNotificationAdapter {
  id: string;
  status(): Promise<{
    state: 'available' | 'configured_unverified' | 'unavailable';
    detail: string;
  }>;
  send(message: EmailNotificationMessage): Promise<{
    status: 'delivered' | 'unavailable' | 'failed';
    detail: string;
  }>;
}

/**
 * Extension point for an owner-configured email provider. No provider is
 * bundled with A E; the in-app inbox remains authoritative until an adapter is
 * installed and live-verified.
 */
export function getEmailNotificationAdapter(): EmailNotificationAdapter {
  return {
    id: 'unconfigured',
    status() {
      return Promise.resolve({
        state: 'unavailable' as const,
        detail:
          'No email notification provider is configured. Notifications remain in the in-app inbox.',
      });
    },
    send() {
      return Promise.resolve({
        status: 'unavailable' as const,
        detail: 'Email delivery is unavailable until an owner-configured provider adapter exists.',
      });
    },
  };
}
