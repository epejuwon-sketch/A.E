import { createHash } from 'node:crypto';

import {
  googleJsonBody,
  requestGoogleJson,
  type WorkspaceTransport,
} from '@/lib/modules/google-workspace/transport';
import { ValidationError } from '@/lib/platform/errors';

import { requestGoogleEmpty } from '../http';

import {
  buildRawEmail,
  classifyAttachmentSignature,
  decodeBase64Url,
  encodeBase64Url,
  extractMessageBody,
  parseGmailHeaders,
  type GmailPayloadPart,
} from '../mime';
import type {
  GmailAttachment,
  GmailAttachmentDownload,
  GmailDraft,
  GmailDraftInput,
  GmailLabel,
  GmailMailboxStats,
  GmailMessage,
  GmailOrganiseInput,
  GmailSearchInput,
  GmailSearchResult,
  GmailSendInput,
  GmailThread,
  GmailThreadListResult,
} from '../types';

const BASE = 'https://gmail.googleapis.com/gmail/v1/users/me';
const MAX_ATTACHMENT_BYTES = 2_000_000;
const MAX_MESSAGES = 25;

interface GmailApiMessage {
  id: string;
  threadId: string;
  labelIds?: string[];
  snippet?: string;
  internalDate?: string;
  payload?: GmailPayloadPart;
}

interface GmailApiThread {
  id: string;
  historyId?: string;
  snippet?: string;
  messages?: GmailApiMessage[];
}

interface GmailApiList<T> {
  messages?: T[];
  threads?: T[];
  drafts?: T[];
  nextPageToken?: string;
  resultSizeEstimate?: number;
  historyId?: string;
}

interface GmailApiLabel {
  id: string;
  name: string;
  type?: string;
  messagesTotal?: number;
  messagesUnread?: number;
  threadsTotal?: number;
  threadsUnread?: number;
}

interface GmailApiDraft {
  id: string;
  message: GmailApiMessage;
}

function attachmentParts(part: GmailPayloadPart | undefined): GmailAttachment[] {
  const attachments: GmailAttachment[] = [];
  const walk = (entry: GmailPayloadPart | undefined): void => {
    if (!entry) return;
    if (entry.filename && entry.body?.attachmentId) {
      const disposition = entry.headers?.find(
        (header) => header.name?.toLowerCase() === 'content-disposition',
      )?.value;
      attachments.push({
        attachmentId: entry.body.attachmentId,
        filename: entry.filename,
        mimeType: entry.mimeType ?? 'application/octet-stream',
        sizeBytes: entry.body.size ?? null,
        inline: Boolean(disposition?.toLowerCase().startsWith('inline')),
      });
    }
    entry.parts?.forEach(walk);
  };
  walk(part);
  return attachments;
}

function messageFromApi(message: GmailApiMessage): GmailMessage {
  const body = extractMessageBody(message.payload);
  return {
    id: message.id,
    threadId: message.threadId,
    labelIds: message.labelIds ?? [],
    snippet: message.snippet ?? '',
    internalDate: message.internalDate
      ? new Date(Number(message.internalDate)).toISOString()
      : null,
    headers: parseGmailHeaders(message.payload?.headers),
    bodyText: body.text,
    bodyTruncated: body.truncated,
    attachments: attachmentParts(message.payload),
  };
}

function labelFromApi(label: GmailApiLabel): GmailLabel {
  return {
    id: label.id,
    name: label.name,
    type: label.type === 'system' ? 'system' : 'user',
    messagesTotal: label.messagesTotal ?? null,
    messagesUnread: label.messagesUnread ?? null,
    threadsTotal: label.threadsTotal ?? null,
    threadsUnread: label.threadsUnread ?? null,
  };
}

function queryFor(input: GmailSearchInput): string {
  const parts: string[] = [];
  if (input.query?.trim()) parts.push(input.query.trim());
  if (input.unread) parts.push('is:unread');
  if (input.starred) parts.push('is:starred');
  return parts.join(' ');
}

function messageQuery(input: GmailSearchInput): string {
  const params = new URLSearchParams();
  const query = queryFor(input);
  if (query) params.set('q', query);
  for (const label of input.labelIds ?? []) params.append('labelIds', label);
  params.set('maxResults', String(Math.min(input.maxResults ?? 20, MAX_MESSAGES)));
  if (input.pageToken) params.set('pageToken', input.pageToken);
  if (input.includeSpamTrash) params.set('includeSpamTrash', 'true');
  return params.toString();
}

export interface GmailAdapter {
  search(token: string, input: GmailSearchInput): Promise<GmailSearchResult>;
  listThreads(token: string, input: GmailSearchInput): Promise<GmailThreadListResult>;
  getMessage(token: string, messageId: string): Promise<GmailMessage>;
  getThread(token: string, threadId: string): Promise<GmailThread>;
  getAttachment(
    token: string,
    messageId: string,
    attachmentId: string,
    metadata: { filename: string; mimeType: string; sizeBytes: number | null },
  ): Promise<GmailAttachmentDownload>;
  labels(token: string): Promise<GmailLabel[]>;
  stats(token: string): Promise<GmailMailboxStats>;
  organise(token: string, input: GmailOrganiseInput): Promise<Record<string, unknown>>;
  listDrafts(
    token: string,
    pageToken?: string,
  ): Promise<{
    drafts: GmailDraft[];
    nextPageToken: string | null;
  }>;
  getDraft(token: string, draftId: string): Promise<GmailDraft>;
  createDraft(token: string, input: GmailDraftInput): Promise<GmailDraft>;
  updateDraft(token: string, draftId: string, input: GmailDraftInput): Promise<GmailDraft>;
  deleteDraft(token: string, draftId: string): Promise<void>;
  send(
    token: string,
    input: GmailSendInput,
  ): Promise<{ id: string; threadId: string | null; message: GmailMessage | null }>;
}

export function createGmailAdapter(transport: WorkspaceTransport): GmailAdapter {
  async function getMessage(token: string, messageId: string): Promise<GmailMessage> {
    const message = await requestGoogleJson<GmailApiMessage>(
      transport,
      {
        method: 'GET',
        url: `${BASE}/messages/${encodeURIComponent(messageId)}?format=full`,
        accessToken: token,
      },
      'gmail',
    );
    return messageFromApi(message);
  }

  async function getDraft(token: string, draftId: string): Promise<GmailDraft> {
    const draft = await requestGoogleJson<GmailApiDraft>(
      transport,
      {
        method: 'GET',
        url: `${BASE}/drafts/${encodeURIComponent(draftId)}?format=full`,
        accessToken: token,
      },
      'gmail',
    );
    const message = messageFromApi(draft.message);
    return {
      id: draft.id,
      messageId: message.id,
      threadId: message.threadId,
      headers: message.headers,
      bodyText: message.bodyText,
      attachments: message.attachments,
    };
  }

  async function createOrUpdateDraft(
    token: string,
    input: GmailDraftInput,
    draftId?: string,
  ): Promise<GmailDraft> {
    const raw = encodeBase64Url(buildRawEmail(input));
    const body = googleJsonBody({
      message: {
        raw,
        ...(input.threadId ? { threadId: input.threadId } : {}),
      },
    });
    const draft = await requestGoogleJson<GmailApiDraft>(
      transport,
      {
        method: draftId ? 'PUT' : 'POST',
        url: draftId ? `${BASE}/drafts/${encodeURIComponent(draftId)}` : `${BASE}/drafts`,
        accessToken: token,
        ...body,
      },
      'gmail',
    );
    return getDraft(token, draft.id);
  }

  return {
    async search(token, input) {
      const list = await requestGoogleJson<GmailApiList<{ id: string }>>(
        transport,
        { method: 'GET', url: `${BASE}/messages?${messageQuery(input)}`, accessToken: token },
        'gmail',
      );
      const messages: GmailMessage[] = [];
      for (const entry of (list.messages ?? []).slice(0, MAX_MESSAGES)) {
        try {
          messages.push(await getMessage(token, entry.id));
        } catch {
          // A message removed between list and read is omitted rather than invented.
        }
      }
      return {
        messages,
        nextPageToken: list.nextPageToken ?? null,
        resultSizeEstimate: list.resultSizeEstimate ?? null,
      };
    },

    async listThreads(token, input) {
      const params = new URLSearchParams();
      const query = queryFor(input);
      if (query) params.set('q', query);
      for (const label of input.labelIds ?? []) params.append('labelIds', label);
      params.set('maxResults', String(Math.min(input.maxResults ?? 20, 50)));
      if (input.pageToken) params.set('pageToken', input.pageToken);
      if (input.includeSpamTrash) params.set('includeSpamTrash', 'true');
      const list = await requestGoogleJson<
        GmailApiList<{ id: string; historyId?: string; snippet?: string }>
      >(
        transport,
        { method: 'GET', url: `${BASE}/threads?${params.toString()}`, accessToken: token },
        'gmail',
      );
      return {
        threads: (list.threads ?? []).map((thread) => ({
          id: thread.id,
          historyId: thread.historyId ?? null,
          snippet: thread.snippet ?? '',
        })),
        nextPageToken: list.nextPageToken ?? null,
        resultSizeEstimate: list.resultSizeEstimate ?? null,
      };
    },

    getMessage,

    async getThread(token, threadId) {
      const thread = await requestGoogleJson<GmailApiThread>(
        transport,
        {
          method: 'GET',
          url: `${BASE}/threads/${encodeURIComponent(threadId)}?format=full`,
          accessToken: token,
        },
        'gmail',
      );
      const messages = (thread.messages ?? []).slice(0, 10).map(messageFromApi);
      return {
        id: thread.id,
        historyId: thread.historyId ?? null,
        snippet: thread.snippet ?? '',
        messages,
        truncated: (thread.messages?.length ?? 0) > messages.length,
      };
    },

    async getAttachment(token, messageId, attachmentId, metadata) {
      if (metadata.sizeBytes !== null && metadata.sizeBytes > MAX_ATTACHMENT_BYTES) {
        throw new ValidationError('That Gmail attachment is larger than the 2 MB download limit.');
      }
      const attachment = await requestGoogleJson<{ data?: string; size?: number }>(
        transport,
        {
          method: 'GET',
          url: `${BASE}/messages/${encodeURIComponent(messageId)}/attachments/${encodeURIComponent(attachmentId)}`,
          accessToken: token,
        },
        'gmail',
      );
      if (!attachment.data) throw new ValidationError('Gmail returned no attachment data.');
      const bytes = decodeBase64Url(attachment.data);
      if (bytes.byteLength > MAX_ATTACHMENT_BYTES) {
        throw new ValidationError('That Gmail attachment exceeded the 2 MB download limit.');
      }
      const signature = classifyAttachmentSignature(metadata.mimeType, bytes);
      if (!signature) {
        throw new ValidationError(
          'That attachment type or file signature is not supported for safe indexing.',
        );
      }
      return {
        filename: metadata.filename,
        mimeType: metadata.mimeType,
        sizeBytes: bytes.byteLength,
        contentBase64: Buffer.from(bytes).toString('base64'),
        sha256: createHash('sha256').update(bytes).digest('hex'),
        signature,
      };
    },

    async labels(token) {
      const result = await requestGoogleJson<{ labels?: GmailApiLabel[] }>(
        transport,
        { method: 'GET', url: `${BASE}/labels`, accessToken: token },
        'gmail',
      );
      return (result.labels ?? []).map(labelFromApi);
    },

    async stats(token) {
      const [profile, labels] = await Promise.all([
        requestGoogleJson<{
          emailAddress?: string;
          messagesTotal?: number;
          threadsTotal?: number;
          historyId?: string;
        }>(transport, { method: 'GET', url: `${BASE}/profile`, accessToken: token }, 'gmail'),
        this.labels(token),
      ]);
      return {
        emailAddress: profile.emailAddress ?? '',
        messagesTotal: profile.messagesTotal ?? 0,
        threadsTotal: profile.threadsTotal ?? 0,
        historyId: profile.historyId ?? null,
        labels,
      } satisfies GmailMailboxStats;
    },

    async organise(token, input) {
      if (input.action === 'create_label') {
        if (!input.labelName?.trim()) throw new ValidationError('A label name is required.');
        const created = await requestGoogleJson<GmailApiLabel>(
          transport,
          {
            method: 'POST',
            url: `${BASE}/labels`,
            accessToken: token,
            ...googleJsonBody({
              name: input.labelName,
              labelListVisibility: 'labelShow',
              messageListVisibility: 'show',
            }),
          },
          'gmail',
        );
        return { label: labelFromApi(created) };
      }
      if (input.action === 'delete_label') {
        if (!input.labelId) throw new ValidationError('A user label id is required.');
        await requestGoogleEmpty(
          transport,
          {
            method: 'DELETE',
            url: `${BASE}/labels/${encodeURIComponent(input.labelId)}`,
            accessToken: token,
          },
          'gmail',
        );
        return { deletedLabelId: input.labelId };
      }
      const ids = (input.messageIds ?? []).slice(0, 100);
      if (ids.length === 0) throw new ValidationError('At least one message id is required.');
      const add = new Set(input.addLabelIds ?? []);
      const remove = new Set(input.removeLabelIds ?? []);
      if (input.action === 'mark_read') remove.add('UNREAD');
      if (input.action === 'mark_unread') add.add('UNREAD');
      if (input.action === 'star') add.add('STARRED');
      if (input.action === 'unstar') remove.add('STARRED');
      if (input.action === 'archive') remove.add('INBOX');
      if (input.action === 'move') add.add(input.labelId ?? '');
      if (!input.labelId && input.action === 'move')
        throw new ValidationError('A destination label id is required to move messages.');
      add.delete('');
      await requestGoogleJson<Record<string, never>>(
        transport,
        {
          method: 'POST',
          url: `${BASE}/messages/batchModify`,
          accessToken: token,
          ...googleJsonBody({
            ids,
            addLabelIds: [...add],
            removeLabelIds: [...remove],
          }),
        },
        'gmail',
      );
      const verified = await getMessage(token, ids[0]!);
      return {
        modified: ids.length,
        sampleMessageId: verified.id,
        labelIds: verified.labelIds,
      };
    },

    async listDrafts(token, pageToken) {
      const params = new URLSearchParams({ maxResults: '20' });
      if (pageToken) params.set('pageToken', pageToken);
      const list = await requestGoogleJson<GmailApiList<{ id: string }>>(
        transport,
        { method: 'GET', url: `${BASE}/drafts?${params.toString()}`, accessToken: token },
        'gmail',
      );
      const drafts: GmailDraft[] = [];
      for (const entry of list.drafts ?? []) {
        try {
          drafts.push(await getDraft(token, entry.id));
        } catch {
          // Skip drafts revoked or removed between list and read.
        }
      }
      return { drafts, nextPageToken: list.nextPageToken ?? null };
    },

    getDraft,
    createDraft: (token, input) => createOrUpdateDraft(token, input),
    updateDraft: (token, draftId, input) => createOrUpdateDraft(token, input, draftId),

    async deleteDraft(token, draftId) {
      await requestGoogleEmpty(
        transport,
        {
          method: 'DELETE',
          url: `${BASE}/drafts/${encodeURIComponent(draftId)}`,
          accessToken: token,
        },
        'gmail',
      );
    },

    async send(token, input) {
      if (input.attachments?.some((attachment) => attachment.contentBase64.length > 16_000_000)) {
        throw new ValidationError('One or more attachments are too large to send.');
      }
      const raw = encodeBase64Url(buildRawEmail(input));
      const sent = await requestGoogleJson<{ id: string; threadId?: string }>(
        transport,
        {
          method: 'POST',
          url: `${BASE}/messages/send`,
          accessToken: token,
          ...googleJsonBody({ raw, ...(input.threadId ? { threadId: input.threadId } : {}) }),
        },
        'gmail',
      );
      let message: GmailMessage | null = null;
      try {
        message = await getMessage(token, sent.id);
      } catch {
        // Gmail accepted the send. A failed confirmation read must not cause a blind resend.
      }
      return { id: sent.id, threadId: sent.threadId ?? input.threadId ?? null, message };
    },
  };
}
