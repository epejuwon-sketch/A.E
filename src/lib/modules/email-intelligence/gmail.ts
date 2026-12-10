import {
  createFetchWorkspaceTransport,
  requestGoogleJson,
  type WorkspaceTransport,
} from '@/lib/modules/google-workspace/transport';

import type {
  GmailHistoryList,
  GmailMessageList,
  GmailMessageMetadata,
  GmailProfile,
  GmailProviderClient,
} from './types';

const BASE = 'https://gmail.googleapis.com/gmail/v1/users/me';

interface GmailApiMessage {
  id: string;
  threadId?: string;
  labelIds?: string[];
  internalDate?: string;
  payload?: {
    headers?: { name?: string; value?: string }[];
  };
}

interface GmailApiList {
  messages?: { id: string }[];
  nextPageToken?: string;
  resultSizeEstimate?: number;
}

interface GmailApiHistory {
  history?: {
    messages?: { id: string }[];
    messagesAdded?: { message?: { id: string } }[];
  }[];
  nextPageToken?: string;
  historyId?: string;
}

function headerValue(
  headers: { name?: string; value?: string }[] | undefined,
  name: string,
): string | null {
  return (
    headers?.find((header) => header.name?.toLowerCase() === name.toLowerCase())?.value ?? null
  );
}

function messageMetadata(message: GmailApiMessage): GmailMessageMetadata {
  const internalDate = message.internalDate ? Number(message.internalDate) : Number.NaN;
  return {
    id: message.id,
    threadId: message.threadId ?? null,
    from: headerValue(message.payload?.headers, 'From'),
    subject: headerValue(message.payload?.headers, 'Subject'),
    date: headerValue(message.payload?.headers, 'Date'),
    internalDate: Number.isFinite(internalDate) ? new Date(internalDate).toISOString() : null,
    labelIds: message.labelIds ?? [],
  };
}

export interface GmailProviderOptions {
  transport?: WorkspaceTransport;
  fetcher?: typeof fetch;
}

export function createGmailProviderClient(options: GmailProviderOptions = {}): GmailProviderClient {
  const transport =
    options.transport ?? createFetchWorkspaceTransport({ fetcher: options.fetcher });

  return {
    async profile(accessToken): Promise<GmailProfile> {
      const profile = await requestGoogleJson<{
        emailAddress?: string;
        messagesTotal?: number;
        threadsTotal?: number;
        historyId?: string;
      }>(transport, { method: 'GET', url: `${BASE}/profile`, accessToken }, 'gmail');
      if (!profile.emailAddress) {
        throw new Error('Gmail returned no account email address.');
      }
      return {
        emailAddress: profile.emailAddress,
        messagesTotal: profile.messagesTotal ?? 0,
        threadsTotal: profile.threadsTotal ?? 0,
        historyId: profile.historyId ?? null,
      };
    },

    async listMessageIds(accessToken, input): Promise<GmailMessageList> {
      const params = new URLSearchParams();
      if (input.query.trim()) params.set('q', input.query.trim());
      params.set('maxResults', String(Math.min(Math.max(input.maxResults, 1), 500)));
      if (input.pageToken) params.set('pageToken', input.pageToken);
      const list = await requestGoogleJson<GmailApiList>(
        transport,
        { method: 'GET', url: `${BASE}/messages?${params.toString()}`, accessToken },
        'gmail',
      );
      return {
        messageIds: (list.messages ?? []).map((entry) => entry.id).filter(Boolean),
        nextPageToken: list.nextPageToken ?? null,
      };
    },

    async history(accessToken, input): Promise<GmailHistoryList> {
      const params = new URLSearchParams({
        startHistoryId: input.startHistoryId,
        historyTypes: 'messageAdded',
        maxResults: String(Math.min(Math.max(input.maxResults, 1), 500)),
      });
      if (input.pageToken) params.set('pageToken', input.pageToken);
      const result = await requestGoogleJson<GmailApiHistory>(
        transport,
        { method: 'GET', url: `${BASE}/history?${params.toString()}`, accessToken },
        'gmail',
      );
      const ids = new Set<string>();
      for (const entry of result.history ?? []) {
        for (const message of entry.messages ?? []) ids.add(message.id);
        for (const added of entry.messagesAdded ?? []) {
          if (added.message?.id) ids.add(added.message.id);
        }
      }
      return {
        messageIds: [...ids],
        nextPageToken: result.nextPageToken ?? null,
        historyId: result.historyId ?? null,
      };
    },

    async getMetadata(accessToken, messageId): Promise<GmailMessageMetadata> {
      const params = new URLSearchParams({ format: 'metadata' });
      params.append('metadataHeaders', 'From');
      params.append('metadataHeaders', 'Subject');
      params.append('metadataHeaders', 'Date');
      const message = await requestGoogleJson<GmailApiMessage>(
        transport,
        {
          method: 'GET',
          url: `${BASE}/messages/${encodeURIComponent(messageId)}?${params.toString()}`,
          accessToken,
        },
        'gmail',
      );
      return messageMetadata(message);
    },
  };
}
