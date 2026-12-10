import { getDocumentRepository, type DocumentRepository } from '@/lib/modules/documents';
import { getGoogleIntegrationService, type GoogleIntegrationService } from '@/lib/modules/google';
import { getGoogleRepository, type GoogleRepository } from '@/lib/modules/google/repository';
import {
  createEnvelope,
  WATERFLOW_TOPICS,
  waterflow,
  type WaterflowBus,
} from '@/lib/modules/waterflow';
import {
  createFetchWorkspaceTransport,
  type WorkspaceTransport,
} from '@/lib/modules/google-workspace/transport';
import { logger } from '@/lib/platform/logger';
import { ValidationError } from '@/lib/platform/errors';

import { createCalendarAdapter } from './adapters/calendar';
import { createContactAdapter } from './adapters/contacts';
import { createGmailAdapter } from './adapters/gmail';
import { createTaskAdapter } from './adapters/tasks';
import {
  PERSONAL_OPERATIONS,
  PERSONAL_SERVICES,
  personalOperation,
  personalServiceById,
} from './catalog';
import { WorkspaceError } from '@/lib/modules/google-workspace/errors';
import { isEmailAddress, normalizeEmail } from './mime';
import type {
  CalendarAvailability,
  CalendarEvent,
  CalendarEventInput,
  CalendarEventListResult,
  CalendarSummary,
  CalendarUpdateInput,
  ContactInput,
  ContactPerson,
  ContactSearchResult,
  ContactUpdateInput,
  DailyBriefing,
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
  GoogleTask,
  MeetingBriefing,
  PersonalOperationResult,
  PersonalServiceId,
  PersonalServiceStatus,
  PersonalStatus,
  TaskCreateInput,
  TaskListSummary,
  TaskUpdateInput,
} from './types';

const MAX_EMAIL_RECIPIENTS = 20;
const MAX_SEARCH_RESULTS = 25;
const MAX_ATTACHMENT_INDEX_BYTES = 2_000_000;

export interface PersonalCreateResult<T> {
  resource: T;
  verified: boolean;
  detail: string;
}

export interface PersonalServiceOptions {
  google?: GoogleIntegrationService;
  googleRepository?: GoogleRepository;
  documents?: DocumentRepository;
  transport?: WorkspaceTransport;
  bus?: WaterflowBus;
  now?: () => string;
}

export interface PersonalService {
  status(ownerId: string): Promise<PersonalStatus>;
  verify(
    ownerId: string,
    serviceId: PersonalServiceId,
  ): Promise<{ serviceId: PersonalServiceId; verified: boolean; detail: string }>;
  verifyAll(ownerId: string): Promise<{ verified: number; details: string[] }>;

  searchGmail(ownerId: string, input: GmailSearchInput): Promise<GmailSearchResult>;
  listGmailThreads(ownerId: string, input: GmailSearchInput): Promise<GmailThreadListResult>;
  readGmailMessage(ownerId: string, messageId: string): Promise<GmailMessage>;
  readGmailThread(ownerId: string, threadId: string): Promise<GmailThread>;
  gmailLabels(ownerId: string): Promise<GmailLabel[]>;
  gmailStats(ownerId: string): Promise<GmailMailboxStats>;
  organiseGmail(ownerId: string, input: GmailOrganiseInput): Promise<Record<string, unknown>>;
  listGmailDrafts(
    ownerId: string,
    pageToken?: string,
  ): Promise<{ drafts: GmailDraft[]; nextPageToken: string | null }>;
  readGmailDraft(ownerId: string, draftId: string): Promise<GmailDraft>;
  createGmailDraft(
    ownerId: string,
    input: GmailDraftInput,
  ): Promise<PersonalCreateResult<GmailDraft>>;
  updateGmailDraft(
    ownerId: string,
    draftId: string,
    input: GmailDraftInput,
  ): Promise<PersonalCreateResult<GmailDraft>>;
  deleteGmailDraft(
    ownerId: string,
    draftId: string,
  ): Promise<{ verified: boolean; detail: string }>;
  sendGmail(
    ownerId: string,
    input: GmailSendInput,
  ): Promise<{ message: GmailMessage | null; verified: boolean; detail: string }>;
  downloadGmailAttachment(
    ownerId: string,
    messageId: string,
    attachmentId: string,
  ): Promise<GmailAttachmentDownload>;
  indexGmailAttachment(
    ownerId: string,
    messageId: string,
    attachmentId: string,
  ): Promise<{ documentId: string; status: string; detail: string }>;
  removeIndexedGmailAttachment(
    ownerId: string,
    messageId: string,
    attachmentId: string,
  ): Promise<{ removed: boolean; detail: string }>;

  calendars(ownerId: string): Promise<CalendarSummary[]>;
  listEvents(
    ownerId: string,
    input: {
      calendarId?: string;
      timeMin?: string;
      timeMax?: string;
      query?: string;
      maxResults?: number;
      pageToken?: string;
      timeZone?: string;
    },
  ): Promise<CalendarEventListResult>;
  getEvent(ownerId: string, eventId: string, calendarId?: string): Promise<CalendarEvent>;
  availability(
    ownerId: string,
    input: { timeMin: string; timeMax: string; timeZone: string; calendarIds?: string[] },
  ): Promise<CalendarAvailability>;
  createEvent(
    ownerId: string,
    input: CalendarEventInput,
  ): Promise<PersonalCreateResult<CalendarEvent>>;
  updateEvent(
    ownerId: string,
    input: CalendarUpdateInput,
  ): Promise<PersonalCreateResult<CalendarEvent>>;
  cancelEvent(
    ownerId: string,
    eventId: string,
    calendarId?: string,
  ): Promise<{ verified: boolean; detail: string }>;

  taskLists(ownerId: string): Promise<TaskListSummary[]>;
  createTaskList(ownerId: string, title: string): Promise<TaskListSummary>;
  tasks(
    ownerId: string,
    input: {
      taskListId: string;
      showCompleted?: boolean;
      showHidden?: boolean;
      dueMin?: string;
      dueMax?: string;
      maxResults?: number;
      pageToken?: string;
    },
  ): Promise<{ tasks: GoogleTask[]; nextPageToken: string | null }>;
  getTask(ownerId: string, taskListId: string, taskId: string): Promise<GoogleTask>;
  createTask(ownerId: string, input: TaskCreateInput): Promise<PersonalCreateResult<GoogleTask>>;
  updateTask(ownerId: string, input: TaskUpdateInput): Promise<PersonalCreateResult<GoogleTask>>;
  completeTask(
    ownerId: string,
    input: { taskListId: string; taskId: string; completed: boolean },
  ): Promise<PersonalCreateResult<GoogleTask>>;
  deleteTask(
    ownerId: string,
    input: { taskListId: string; taskId: string },
  ): Promise<{ verified: boolean; detail: string }>;

  searchContacts(
    ownerId: string,
    input: { query?: string; maxResults?: number; pageToken?: string },
  ): Promise<ContactSearchResult>;
  getContact(ownerId: string, resourceName: string): Promise<ContactPerson>;
  createContact(ownerId: string, input: ContactInput): Promise<PersonalCreateResult<ContactPerson>>;
  updateContact(
    ownerId: string,
    input: ContactUpdateInput,
  ): Promise<PersonalCreateResult<ContactPerson>>;
  deleteContact(
    ownerId: string,
    resourceName: string,
  ): Promise<{ verified: boolean; detail: string }>;

  dailyBriefing(ownerId: string, input?: { timeZone?: string }): Promise<DailyBriefing>;
  meetingBriefing(
    ownerId: string,
    input: { eventId: string; calendarId?: string },
  ): Promise<MeetingBriefing>;
  execute(
    ownerId: string,
    operation: string,
    input: Record<string, unknown>,
    options?: { idempotencyKey?: string },
  ): Promise<PersonalOperationResult>;
}

function asString(value: unknown, field: string): string {
  if (typeof value !== 'string' || !value.trim())
    throw new ValidationError(`${field} is required.`);
  return value.trim();
}

function optionalString(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() ? value.trim() : undefined;
}

function stringArray(value: unknown, field: string, max = 20): string[] {
  if (!Array.isArray(value)) throw new ValidationError(`${field} must be an array.`);
  if (value.length > max) throw new ValidationError(`${field} has too many entries.`);
  return value.map((entry) => {
    if (typeof entry !== 'string') throw new ValidationError(`${field} must contain strings.`);
    return entry.trim();
  });
}

function emailList(value: unknown, field: string, required: boolean): string[] {
  const entries = value === undefined || value === null ? [] : stringArray(value, field);
  if (required && entries.length === 0) throw new ValidationError(`${field} is required.`);
  const unique = [...new Set(entries.map(normalizeEmail))];
  if (unique.some((email) => !isEmailAddress(email))) {
    throw new ValidationError(`${field} contains an invalid email address.`);
  }
  return unique;
}

function eventInput(value: Record<string, unknown>): CalendarEventInput {
  const start = value.start as Record<string, unknown> | undefined;
  const end = value.end as Record<string, unknown> | undefined;
  if (!start || !end) throw new ValidationError('An event start and end are required.');
  const startDate = optionalString(start.date);
  const startDateTime = optionalString(start.dateTime);
  const endDate = optionalString(end.date);
  const endDateTime = optionalString(end.dateTime);
  if (!startDate && !startDateTime) throw new ValidationError('The event start is invalid.');
  if (!endDate && !endDateTime) throw new ValidationError('The event end is invalid.');
  const attendees = Array.isArray(value.attendees)
    ? value.attendees.map((entry) => {
        const attendee = entry as Record<string, unknown>;
        const email = asString(attendee.email, 'Attendee email');
        if (!isEmailAddress(email)) throw new ValidationError('An attendee email is invalid.');
        return {
          email: normalizeEmail(email),
          ...(optionalString(attendee.displayName)
            ? { displayName: optionalString(attendee.displayName)! }
            : {}),
          ...(typeof attendee.optional === 'boolean' ? { optional: attendee.optional } : {}),
        };
      })
    : [];
  if (attendees.length > 50) throw new ValidationError('An event has too many attendees.');
  const recurrence = Array.isArray(value.recurrence)
    ? value.recurrence.filter((line): line is string => typeof line === 'string').slice(0, 10)
    : [];
  const reminders = Array.isArray(value.reminders)
    ? value.reminders
        .map((entry) => entry as Record<string, unknown>)
        .filter((entry) => entry.method === 'email' || entry.method === 'popup')
        .map((entry) => ({
          method: entry.method as 'email' | 'popup',
          minutes: Number(entry.minutes),
        }))
        .filter(
          (entry) =>
            Number.isInteger(entry.minutes) && entry.minutes >= 0 && entry.minutes <= 40_320,
        )
    : [];
  return {
    ...(optionalString(value.calendarId) ? { calendarId: optionalString(value.calendarId)! } : {}),
    summary: asString(value.summary, 'Event title').slice(0, 200),
    ...(optionalString(value.description)
      ? { description: optionalString(value.description)!.slice(0, 8_000) }
      : {}),
    ...(optionalString(value.location)
      ? { location: optionalString(value.location)!.slice(0, 500) }
      : {}),
    start: {
      ...(startDate ? { date: startDate } : {}),
      ...(startDateTime ? { dateTime: startDateTime } : {}),
      ...(optionalString(start.timeZone) ? { timeZone: optionalString(start.timeZone)! } : {}),
    },
    end: {
      ...(endDate ? { date: endDate } : {}),
      ...(endDateTime ? { dateTime: endDateTime } : {}),
      ...(optionalString(end.timeZone) ? { timeZone: optionalString(end.timeZone)! } : {}),
    },
    ...(optionalString(value.timeZone) ? { timeZone: optionalString(value.timeZone)! } : {}),
    ...(attendees.length ? { attendees } : {}),
    ...(recurrence.length ? { recurrence } : {}),
    ...(reminders.length ? { reminders } : {}),
  };
}

function eventPatch(value: Record<string, unknown>): CalendarUpdateInput {
  const patch: CalendarUpdateInput = { eventId: asString(value.eventId, 'Event id') };
  if (optionalString(value.calendarId)) patch.calendarId = optionalString(value.calendarId);
  if (value.summary !== undefined)
    patch.summary = asString(value.summary, 'Event title').slice(0, 200);
  if (value.description !== undefined) {
    patch.description =
      typeof value.description === 'string' ? value.description.slice(0, 8_000) : '';
  }
  if (value.location !== undefined) {
    patch.location = typeof value.location === 'string' ? value.location.slice(0, 500) : '';
  }
  if (value.timeZone !== undefined) patch.timeZone = optionalString(value.timeZone);
  for (const key of ['start', 'end'] as const) {
    const entry = value[key];
    if (entry === undefined) continue;
    const time = entry as Record<string, unknown>;
    const date = optionalString(time.date);
    const dateTime = optionalString(time.dateTime);
    if (!date && !dateTime) throw new ValidationError(`The event ${key} is invalid.`);
    patch[key] = {
      ...(date ? { date } : {}),
      ...(dateTime ? { dateTime } : {}),
      ...(optionalString(time.timeZone) ? { timeZone: optionalString(time.timeZone)! } : {}),
    };
  }
  if (value.attendees !== undefined) {
    if (!Array.isArray(value.attendees)) throw new ValidationError('Attendees must be an array.');
    if (value.attendees.length > 50) throw new ValidationError('An event has too many attendees.');
    patch.attendees = value.attendees.map((entry) => {
      const attendee = entry as Record<string, unknown>;
      const email = asString(attendee.email, 'Attendee email');
      if (!isEmailAddress(email)) throw new ValidationError('An attendee email is invalid.');
      return {
        email: normalizeEmail(email),
        ...(optionalString(attendee.displayName)
          ? { displayName: optionalString(attendee.displayName)! }
          : {}),
        ...(typeof attendee.optional === 'boolean' ? { optional: attendee.optional } : {}),
      };
    });
  }
  if (value.recurrence !== undefined) {
    if (!Array.isArray(value.recurrence)) throw new ValidationError('Recurrence must be an array.');
    patch.recurrence = value.recurrence
      .filter((line): line is string => typeof line === 'string')
      .slice(0, 10);
  }
  if (value.reminders !== undefined) {
    if (!Array.isArray(value.reminders)) throw new ValidationError('Reminders must be an array.');
    patch.reminders = value.reminders
      .map((entry) => entry as Record<string, unknown>)
      .filter((entry) => entry.method === 'email' || entry.method === 'popup')
      .map((entry) => ({
        method: entry.method as 'email' | 'popup',
        minutes: Number(entry.minutes),
      }))
      .filter(
        (entry) => Number.isInteger(entry.minutes) && entry.minutes >= 0 && entry.minutes <= 40_320,
      );
  }
  return patch;
}

function eventToInput(event: CalendarEvent): CalendarEventInput {
  return {
    calendarId: event.calendarId,
    summary: event.summary,
    ...(event.description ? { description: event.description } : {}),
    ...(event.location ? { location: event.location } : {}),
    start: event.start,
    end: event.end,
    ...(event.attendees.length ? { attendees: event.attendees } : {}),
    ...(event.recurrence.length ? { recurrence: event.recurrence } : {}),
    ...(event.reminders.length ? { reminders: event.reminders } : {}),
  };
}

export function createPersonalService(options: PersonalServiceOptions = {}): PersonalService {
  const google = options.google ?? getGoogleIntegrationService();
  const googleRepository = options.googleRepository ?? getGoogleRepository();
  const documents = options.documents ?? getDocumentRepository();
  const transport = options.transport ?? createFetchWorkspaceTransport();
  const bus = options.bus ?? waterflow;
  const now = options.now ?? (() => new Date().toISOString());
  const gmail = createGmailAdapter(transport);
  const calendar = createCalendarAdapter(transport);
  const tasks = createTaskAdapter(transport);
  const contacts = createContactAdapter(transport);

  function publish(
    topic: (typeof WATERFLOW_TOPICS)[keyof typeof WATERFLOW_TOPICS],
    payload: Record<string, unknown>,
  ): void {
    void bus.publish(createEnvelope(topic, 'google.personal', payload)).catch((error) => {
      logger.warn('google.personal.waterflow_publish_failed', { topic, error });
    });
  }

  async function audit(
    ownerId: string,
    eventType: string,
    outcome: 'success' | 'failure' | 'info',
    metadata: Record<string, unknown>,
  ): Promise<void> {
    try {
      await googleRepository.recordEvent(ownerId, eventType, outcome, metadata);
    } catch (error) {
      logger.warn('google.personal.audit_failed', { eventType, error });
    }
  }

  async function markVerified(ownerId: string, serviceId: PersonalServiceId): Promise<void> {
    try {
      const connection = await googleRepository.getConnection(ownerId);
      if (!connection || connection.revokedAt) return;
      await googleRepository.saveService({
        id: crypto.randomUUID(),
        ownerId,
        connectionId: connection.id,
        serviceId,
        scopes: connection.scopes,
        status: 'connected',
        lastErrorCode: null,
        lastVerifiedAt: now(),
      });
      await googleRepository.markConnectionVerified(ownerId);
    } catch (error) {
      logger.warn('google.personal.verify_record_failed', { serviceId, error });
    }
  }

  async function authFor(ownerId: string, serviceId: PersonalServiceId): Promise<string> {
    const definition = personalServiceById(serviceId);
    if (!definition) throw new ValidationError('Unknown Google personal service.');
    const status = await google.status(ownerId);
    if (!status.account.connected) {
      throw new WorkspaceError({
        code: 'conflict',
        status: 409,
        message: `${serviceId} requires a connected Google account.`,
        publicMessage: 'Connect Google in Integrations before using personal Google operations.',
        providerCode: 'google_not_connected',
        serviceId,
      });
    }
    const granted = new Set(status.account.scopes);
    const missing = definition.scopes.filter((scope) => !granted.has(scope));
    if (missing.length > 0) {
      throw new WorkspaceError({
        code: 'forbidden',
        status: 403,
        message: `${serviceId} is missing required Google scopes: ${missing.join(', ')}`,
        publicMessage:
          'Google has not granted every required permission. Reconnect this service in Integrations.',
        providerCode: 'permission_insufficient',
        serviceId,
      });
    }
    try {
      return await google.accessToken(ownerId);
    } catch {
      throw new WorkspaceError({
        code: 'unauthenticated',
        status: 401,
        message: `A fresh Google token could not be obtained for ${serviceId}.`,
        publicMessage: 'Google access expired. Reconnect Google in Integrations.',
        providerCode: 'token_unavailable',
        serviceId,
        retryable: false,
      });
    }
  }

  function requireOwnedAttachment(
    message: GmailMessage,
    attachmentId: string,
  ): { filename: string; mimeType: string; sizeBytes: number | null } {
    const attachment = message.attachments.find((entry) => entry.attachmentId === attachmentId);
    if (!attachment)
      throw new ValidationError('That attachment is not present on the selected message.');
    return {
      filename: attachment.filename,
      mimeType: attachment.mimeType,
      sizeBytes: attachment.sizeBytes,
    };
  }

  async function findIndexedAttachment(ownerId: string, messageId: string, attachmentId: string) {
    const list = await documents.list(ownerId, 500);
    return list.items.find(
      (document) =>
        document.sourceType === 'upload' &&
        document.sourceId === `gmail:${messageId}:${attachmentId}`,
    );
  }

  const service: PersonalService = {
    async status(ownerId) {
      const googleStatus = await google.status(ownerId);
      const granted = new Set(googleStatus.account.scopes);
      const services: PersonalServiceStatus[] = PERSONAL_SERVICES.map((definition) => {
        const record = googleStatus.services.find((entry) => entry.id === definition.id);
        const missing = definition.scopes.filter((scope) => !granted.has(scope));
        const verified = record?.connectionState === 'connected' && Boolean(record.lastVerifiedAt);
        const runtimeAvailability: PersonalServiceStatus['runtimeAvailability'] = !googleStatus
          .account.connected
          ? 'blocked'
          : missing.length > 0
            ? 'blocked'
            : 'ready';
        return {
          ...definition,
          connectionState: record?.connectionState ?? 'not_connected',
          verified,
          verifiedAt: record?.lastVerifiedAt ?? null,
          missingScopes: missing,
          runtimeAvailability,
          detail: !googleStatus.account.connected
            ? 'Connect Google in Integrations.'
            : missing.length > 0
              ? `Reconnect to grant: ${missing.join(', ')}.`
              : verified
                ? 'A real Google API operation has verified this service.'
                : 'OAuth scopes are present. The service becomes verified after a real provider operation.',
        };
      });
      return {
        account: {
          connected: googleStatus.account.connected,
          email: googleStatus.account.email,
          expired: googleStatus.account.expired,
          revoked: googleStatus.account.revoked,
        },
        services,
        readyOperations: PERSONAL_OPERATIONS.filter((operation) =>
          services.some(
            (entry) => entry.id === operation.serviceId && entry.runtimeAvailability === 'ready',
          ),
        ),
        checkedAt: now(),
      };
    },

    async verify(ownerId, serviceId) {
      const token = await authFor(ownerId, serviceId);
      let detail = '';
      if (serviceId === 'gmail') {
        const stats = await gmail.stats(token);
        detail = `Gmail profile read for ${stats.emailAddress || 'the connected account'} with ${stats.labels.length} labels.`;
      } else if (serviceId === 'google-calendar') {
        const calendars = await calendar.calendars(token);
        detail = `Google Calendar returned ${calendars.length} accessible calendars.`;
      } else if (serviceId === 'google-tasks') {
        const lists = await tasks.lists(token);
        detail = `Google Tasks returned ${lists.length} task lists.`;
      } else {
        const result = await contacts.search(token, { maxResults: 1 });
        detail = `Google Contacts read ${result.contacts.length} sample contact(s).`;
      }
      await markVerified(ownerId, serviceId);
      await audit(ownerId, 'google.personal.service.verified', 'success', { serviceId });
      publish(WATERFLOW_TOPICS.googlePersonalOperationCompleted, {
        operation: 'google.personal.verify',
        serviceId,
        verified: true,
      });
      return { serviceId, verified: true, detail };
    },

    async verifyAll(ownerId) {
      const details: string[] = [];
      let verified = 0;
      for (const definition of PERSONAL_SERVICES) {
        try {
          const result = await service.verify(ownerId, definition.id);
          if (result.verified) verified += 1;
          details.push(`${definition.name}: ${result.detail}`);
        } catch (error) {
          details.push(
            `${definition.name}: ${error instanceof Error ? error.message : 'unavailable'}`,
          );
        }
      }
      return { verified, details };
    },

    async searchGmail(ownerId, input) {
      const token = await authFor(ownerId, 'gmail');
      const result = await gmail.search(token, {
        ...input,
        maxResults: Math.min(input.maxResults ?? 20, MAX_SEARCH_RESULTS),
      });
      await markVerified(ownerId, 'gmail');
      return result;
    },

    async listGmailThreads(ownerId, input) {
      const token = await authFor(ownerId, 'gmail');
      return gmail.listThreads(token, input);
    },

    async readGmailMessage(ownerId, messageId) {
      const token = await authFor(ownerId, 'gmail');
      const message = await gmail.getMessage(token, messageId);
      await markVerified(ownerId, 'gmail');
      return message;
    },

    async readGmailThread(ownerId, threadId) {
      const token = await authFor(ownerId, 'gmail');
      return gmail.getThread(token, threadId);
    },

    async gmailLabels(ownerId) {
      const token = await authFor(ownerId, 'gmail');
      return gmail.labels(token);
    },

    async gmailStats(ownerId) {
      const token = await authFor(ownerId, 'gmail');
      return gmail.stats(token);
    },

    async organiseGmail(ownerId, input) {
      const token = await authFor(ownerId, 'gmail');
      const result = await gmail.organise(token, input);
      await markVerified(ownerId, 'gmail');
      return result;
    },

    listGmailDrafts(ownerId, pageToken) {
      return authFor(ownerId, 'gmail').then((token) => gmail.listDrafts(token, pageToken));
    },

    async readGmailDraft(ownerId, draftId) {
      const token = await authFor(ownerId, 'gmail');
      return gmail.getDraft(token, draftId);
    },

    async createGmailDraft(ownerId, input) {
      const token = await authFor(ownerId, 'gmail');
      const draft = await gmail.createDraft(token, input);
      await markVerified(ownerId, 'gmail');
      return {
        resource: draft,
        verified: Boolean(draft.id && draft.messageId),
        detail: `Gmail created draft ${draft.id}. It has not been sent.`,
      };
    },

    async updateGmailDraft(ownerId, draftId, input) {
      const token = await authFor(ownerId, 'gmail');
      const existing = await gmail.getDraft(token, draftId);
      const draft = await gmail.updateDraft(token, draftId, {
        ...input,
        threadId: input.threadId ?? existing.threadId ?? undefined,
      });
      return {
        resource: draft,
        verified: Boolean(draft.id && draft.messageId),
        detail: `Gmail updated draft ${draft.id}. It has not been sent.`,
      };
    },

    async deleteGmailDraft(ownerId, draftId) {
      const token = await authFor(ownerId, 'gmail');
      await gmail.deleteDraft(token, draftId);
      let verified = true;
      try {
        await gmail.getDraft(token, draftId);
        verified = false;
      } catch (error) {
        if (!(error instanceof WorkspaceError) || error.code !== 'not_found') verified = false;
      }
      return {
        verified,
        detail: verified
          ? `Gmail confirmed draft ${draftId} is gone.`
          : `Gmail accepted deletion of draft ${draftId}, but confirmation was inconclusive.`,
      };
    },

    async sendGmail(ownerId, input) {
      const token = await authFor(ownerId, 'gmail');
      const to = emailList(input.to, 'To recipients', true);
      const cc = emailList(input.cc, 'CC recipients', false);
      const bcc = emailList(input.bcc, 'BCC recipients', false);
      if (to.length + cc.length + bcc.length > MAX_EMAIL_RECIPIENTS) {
        throw new ValidationError('The message has too many recipients.');
      }
      if (!input.subject.trim() || !input.body.trim()) {
        throw new ValidationError('A subject and body are required before sending.');
      }
      const receipt = await gmail.send(token, { ...input, to, cc, bcc });
      const verified = Boolean(receipt.message?.labelIds.includes('SENT'));
      const detail = verified
        ? `Gmail confirmed message ${receipt.id} in the SENT state.`
        : `Gmail accepted message ${receipt.id}, but A E could not re-read its SENT state. Do not assume delivery.`;
      await audit(ownerId, 'google.gmail.send', verified ? 'success' : 'info', {
        messageId: receipt.id,
        recipients: to.length + cc.length + bcc.length,
        verified,
      });
      publish(WATERFLOW_TOPICS.googlePersonalOperationCompleted, {
        operation: 'google.gmail.send',
        messageId: receipt.id,
        verified,
      });
      return { message: receipt.message, verified, detail };
    },

    async downloadGmailAttachment(ownerId, messageId, attachmentId) {
      const token = await authFor(ownerId, 'gmail');
      const message = await gmail.getMessage(token, messageId);
      const metadata = requireOwnedAttachment(message, attachmentId);
      return gmail.getAttachment(token, messageId, attachmentId, metadata);
    },

    async indexGmailAttachment(ownerId, messageId, attachmentId) {
      const download = await service.downloadGmailAttachment(ownerId, messageId, attachmentId);
      const bytes = Buffer.from(download.contentBase64, 'base64');
      if (bytes.byteLength > MAX_ATTACHMENT_INDEX_BYTES) {
        throw new ValidationError('The attachment exceeds the indexing size limit.');
      }
      const sourceId = `gmail:${messageId}:${attachmentId}`;
      const result = await documents.ingest({
        ownerId,
        sourceType: 'upload',
        sourceId,
        name: download.filename,
        mimeType: download.mimeType,
        bytes,
        provenance: `Owner-selected Gmail attachment ${download.filename} from message ${messageId}.`,
        metadata: {
          source: 'gmail',
          messageId,
          attachmentId,
          sha256: download.sha256,
          signature: download.signature,
        },
      });
      publish(WATERFLOW_TOPICS.googlePersonalOperationCompleted, {
        operation: 'google.gmail.attachment.index',
        messageId,
        attachmentId,
        status: result.status,
      });
      return {
        documentId: result.document.id,
        status: result.status,
        detail: result.detail,
      };
    },

    async removeIndexedGmailAttachment(ownerId, messageId, attachmentId) {
      const document = await findIndexedAttachment(ownerId, messageId, attachmentId);
      if (!document)
        return { removed: false, detail: 'No local index exists for that attachment.' };
      const removed = await documents.removeLocalIndex(ownerId, document.id);
      return {
        removed,
        detail: removed
          ? 'The local attachment index was removed.'
          : 'The index could not be removed.',
      };
    },

    async calendars(ownerId) {
      const token = await authFor(ownerId, 'google-calendar');
      return calendar.calendars(token);
    },

    async listEvents(ownerId, input) {
      const token = await authFor(ownerId, 'google-calendar');
      const timeZone = input.timeZone ?? 'UTC';
      const current = new Date(now()).getTime();
      const start = input.timeMin ?? new Date(current).toISOString();
      const end = input.timeMax ?? new Date(current + 7 * 86_400_000).toISOString();
      return calendar.listEvents(token, {
        ...input,
        timeMin: start,
        timeMax: end,
        timeZone,
        maxResults: Math.min(input.maxResults ?? 25, 100),
      });
    },

    async getEvent(ownerId, eventId, calendarId) {
      const token = await authFor(ownerId, 'google-calendar');
      return calendar.getEvent(token, calendarId, eventId);
    },

    async availability(ownerId, input) {
      const token = await authFor(ownerId, 'google-calendar');
      return calendar.availability(token, input);
    },

    async createEvent(ownerId, input) {
      const token = await authFor(ownerId, 'google-calendar');
      const created = await calendar.createEvent(token, input);
      let verified = false;
      let detail = `Google created event ${created.id}, but A E could not re-read it.`;
      try {
        const reread = await calendar.getEvent(token, input.calendarId, created.id);
        verified = reread.id === created.id;
        detail = verified
          ? `Google Calendar confirmed event ${created.id}.`
          : `Google created event ${created.id}, but the read-back did not match.`;
      } catch {
        // The create response is provider evidence; do not retry a potentially created event.
      }
      await audit(ownerId, 'google.calendar.event.create', verified ? 'success' : 'info', {
        eventId: created.id,
        attendees: input.attendees?.length ?? 0,
        verified,
      });
      return { resource: created, verified, detail };
    },

    async updateEvent(ownerId, input) {
      const token = await authFor(ownerId, 'google-calendar');
      const existing = await calendar.getEvent(token, input.calendarId, input.eventId);
      const merged: CalendarEventInput = {
        ...eventToInput(existing),
        ...(input.summary === undefined ? {} : { summary: input.summary }),
        ...(input.description === undefined ? {} : { description: input.description }),
        ...(input.location === undefined ? {} : { location: input.location }),
        ...(input.start === undefined ? {} : { start: input.start }),
        ...(input.end === undefined ? {} : { end: input.end }),
        ...(input.attendees === undefined ? {} : { attendees: input.attendees }),
        ...(input.recurrence === undefined ? {} : { recurrence: input.recurrence }),
        ...(input.reminders === undefined ? {} : { reminders: input.reminders }),
        calendarId: input.calendarId ?? existing.calendarId,
      };
      const updated = await calendar.updateEvent(token, { ...merged, eventId: input.eventId });
      let verified = false;
      try {
        const reread = await calendar.getEvent(token, input.calendarId, input.eventId);
        verified = reread.updated === updated.updated || reread.summary === merged.summary;
      } catch {
        // Keep the provider response as evidence but report that read-back failed.
      }
      await audit(ownerId, 'google.calendar.event.update', verified ? 'success' : 'info', {
        eventId: input.eventId,
        attendees: merged.attendees?.length ?? 0,
        verified,
      });
      return {
        resource: updated,
        verified,
        detail: verified
          ? `Google Calendar confirmed the update to event ${input.eventId}.`
          : `Google returned event ${input.eventId}, but A E could not confirm the update by read-back.`,
      };
    },

    async cancelEvent(ownerId, eventId, calendarId) {
      const token = await authFor(ownerId, 'google-calendar');
      const existing = await calendar.getEvent(token, calendarId, eventId);
      await calendar.cancelEvent(token, calendarId ?? existing.calendarId, eventId);
      let verified = true;
      try {
        const reread = await calendar.getEvent(token, calendarId, eventId);
        verified = reread.status === 'cancelled';
      } catch (error) {
        if (!(error instanceof WorkspaceError) || error.code !== 'not_found') verified = false;
      }
      await audit(ownerId, 'google.calendar.event.cancel', verified ? 'success' : 'info', {
        eventId,
        attendees: existing.attendees.length,
        verified,
      });
      return {
        verified,
        detail: verified
          ? `Google Calendar confirmed cancellation of event ${eventId}.`
          : `Google accepted cancellation of event ${eventId}, but confirmation was inconclusive.`,
      };
    },

    async taskLists(ownerId) {
      const token = await authFor(ownerId, 'google-tasks');
      return tasks.lists(token);
    },

    async createTaskList(ownerId, title) {
      const token = await authFor(ownerId, 'google-tasks');
      return tasks.createList(token, title);
    },

    async tasks(ownerId, input) {
      const token = await authFor(ownerId, 'google-tasks');
      return tasks.tasks(token, input);
    },

    async getTask(ownerId, taskListId, taskId) {
      const token = await authFor(ownerId, 'google-tasks');
      return tasks.getTask(token, taskListId, taskId);
    },

    async createTask(ownerId, input) {
      const token = await authFor(ownerId, 'google-tasks');
      const created = await tasks.createTask(token, input);
      const reread = await tasks.getTask(token, input.taskListId, created.id);
      await markVerified(ownerId, 'google-tasks');
      return {
        resource: reread,
        verified: reread.id === created.id,
        detail: `Google Tasks confirmed task ${created.id} in list ${input.taskListId}.`,
      };
    },

    async updateTask(ownerId, input) {
      const token = await authFor(ownerId, 'google-tasks');
      const updated = await tasks.updateTask(token, input);
      const reread = await tasks.getTask(token, input.taskListId, input.taskId);
      const verified =
        reread.id === updated.id &&
        (input.title === undefined || reread.title === input.title) &&
        (input.status === undefined || reread.status === input.status);
      return {
        resource: reread,
        verified,
        detail: verified
          ? `Google Tasks confirmed task ${input.taskId}.`
          : `Google returned task ${input.taskId}, but the read-back did not match the requested change.`,
      };
    },

    async completeTask(ownerId, input) {
      const token = await authFor(ownerId, 'google-tasks');
      await tasks.updateTask(token, {
        taskListId: input.taskListId,
        taskId: input.taskId,
        status: input.completed ? 'completed' : 'needsAction',
      });
      const reread = await tasks.getTask(token, input.taskListId, input.taskId);
      const expected = input.completed ? 'completed' : 'needsAction';
      return {
        resource: reread,
        verified: reread.status === expected,
        detail:
          reread.status === expected
            ? `Google Tasks confirmed task ${input.taskId} is ${expected}.`
            : `Google Tasks returned task ${input.taskId}, but its status was ${reread.status}.`,
      };
    },

    async deleteTask(ownerId, input) {
      const token = await authFor(ownerId, 'google-tasks');
      await tasks.deleteTask(token, input.taskListId, input.taskId);
      let verified = true;
      try {
        await tasks.getTask(token, input.taskListId, input.taskId);
        verified = false;
      } catch (error) {
        if (!(error instanceof WorkspaceError) || error.code !== 'not_found') verified = false;
      }
      return {
        verified,
        detail: verified
          ? `Google Tasks confirmed task ${input.taskId} is gone.`
          : `Google Tasks accepted deletion of task ${input.taskId}, but confirmation was inconclusive.`,
      };
    },

    async searchContacts(ownerId, input) {
      const token = await authFor(ownerId, 'google-contacts');
      return contacts.search(token, input);
    },

    async getContact(ownerId, resourceName) {
      const token = await authFor(ownerId, 'google-contacts');
      return contacts.getContact(token, resourceName);
    },

    async createContact(ownerId, input) {
      const token = await authFor(ownerId, 'google-contacts');
      const created = await contacts.createContact(token, input);
      const reread = await contacts.getContact(token, created.resourceName);
      return {
        resource: reread,
        verified: reread.resourceName === created.resourceName,
        detail: `Google Contacts confirmed ${reread.displayName ?? reread.resourceName}.`,
      };
    },

    async updateContact(ownerId, input) {
      const token = await authFor(ownerId, 'google-contacts');
      const existing = await contacts.getContact(token, input.resourceName);
      const merged: ContactUpdateInput = {
        resourceName: input.resourceName,
        etag: input.etag ?? existing.etag ?? undefined,
        displayName: input.displayName ?? existing.displayName ?? undefined,
        givenName: input.givenName ?? existing.givenName ?? undefined,
        familyName: input.familyName ?? existing.familyName ?? undefined,
        emails:
          input.emails ??
          existing.emails.map((entry) => ({
            value: entry.value,
            ...(entry.type ? { type: entry.type } : {}),
          })),
        phones:
          input.phones ??
          existing.phones.map((entry) => ({
            value: entry.value,
            ...(entry.type ? { type: entry.type } : {}),
          })),
        organizations:
          input.organizations ??
          existing.organizations.map((entry) => ({
            ...(entry.name ? { name: entry.name } : {}),
            ...(entry.title ? { title: entry.title } : {}),
            ...(entry.department ? { department: entry.department } : {}),
          })),
      };
      const updated = await contacts.updateContact(token, merged);
      const reread = await contacts.getContact(token, updated.resourceName);
      return {
        resource: reread,
        verified: reread.resourceName === updated.resourceName,
        detail: `Google Contacts confirmed the update to ${reread.displayName ?? reread.resourceName}.`,
      };
    },

    async deleteContact(ownerId, resourceName) {
      const token = await authFor(ownerId, 'google-contacts');
      await contacts.deleteContact(token, resourceName);
      let verified = true;
      try {
        await contacts.getContact(token, resourceName);
        verified = false;
      } catch (error) {
        if (!(error instanceof WorkspaceError) || error.code !== 'not_found') verified = false;
      }
      return {
        verified,
        detail: verified
          ? `Google Contacts confirmed ${resourceName} is gone.`
          : `Google Contacts accepted deletion of ${resourceName}, but confirmation was inconclusive.`,
      };
    },

    async dailyBriefing(ownerId, input) {
      const timeZone = input?.timeZone ?? 'UTC';
      const currentMs = new Date(now()).getTime();
      const start = new Date(currentMs).toISOString();
      const end = new Date(currentMs + 86_400_000).toISOString();
      const sources: DailyBriefing['sources'] = [];
      const unavailable: string[] = [];
      let events: CalendarEvent[] = [];
      try {
        events = (
          await service.listEvents(ownerId, {
            timeMin: start,
            timeMax: end,
            timeZone,
            maxResults: 20,
          })
        ).events;
        sources.push({
          source: 'calendar',
          available: true,
          detail: 'Primary calendar read.',
          itemCount: events.length,
        });
      } catch (error) {
        unavailable.push('Calendar');
        sources.push({
          source: 'calendar',
          available: false,
          detail: error instanceof Error ? error.message : 'Calendar unavailable.',
          itemCount: 0,
        });
      }

      let taskLists: TaskListSummary[] = [];
      const allTasks: GoogleTask[] = [];
      try {
        taskLists = await service.taskLists(ownerId);
        for (const list of taskLists) {
          const result = await service.tasks(ownerId, {
            taskListId: list.id,
            showCompleted: true,
            maxResults: 100,
          });
          allTasks.push(...result.tasks);
        }
        sources.push({
          source: 'tasks',
          available: true,
          detail: `${taskLists.length} task lists read.`,
          itemCount: allTasks.length,
        });
      } catch (error) {
        unavailable.push('Tasks');
        sources.push({
          source: 'tasks',
          available: false,
          detail: error instanceof Error ? error.message : 'Tasks unavailable.',
          itemCount: 0,
        });
      }

      let unreadImportant: GmailMessage[] = [];
      try {
        const result = await service.searchGmail(ownerId, {
          query: 'is:unread (is:important OR is:starred)',
          maxResults: 8,
        });
        unreadImportant = result.messages;
        sources.push({
          source: 'gmail',
          available: true,
          detail: 'Unread important/starred messages read.',
          itemCount: unreadImportant.length,
        });
      } catch (error) {
        unavailable.push('Gmail');
        sources.push({
          source: 'gmail',
          available: false,
          detail: error instanceof Error ? error.message : 'Gmail unavailable.',
          itemCount: 0,
        });
      }

      const nowMs = currentMs;
      const overdue = allTasks.filter(
        (task) =>
          task.status === 'needsAction' &&
          task.due !== null &&
          new Date(task.due).getTime() < nowMs,
      );
      const dueSoon = allTasks.filter((task) => {
        if (task.status !== 'needsAction' || !task.due) return false;
        const due = new Date(task.due).getTime();
        return due >= nowMs && due <= nowMs + 3 * 86_400_000;
      });
      const open = allTasks.filter((task) => task.status === 'needsAction');
      return {
        generatedAt: now(),
        timeZone,
        windowStart: start,
        windowEnd: end,
        calendar: { events },
        tasks: { overdue, dueSoon, open },
        email: { unreadImportant },
        sources,
        unavailable,
      };
    },

    async meetingBriefing(ownerId, input) {
      const event = await service.getEvent(ownerId, input.eventId, input.calendarId);
      const sources: MeetingBriefing['sources'] = [
        { source: 'calendar', available: true, detail: `Event ${event.id} read.`, itemCount: 1 },
      ];
      const unavailable: string[] = [];
      let relatedEmail: GmailMessage[] = [];
      try {
        const result = await service.searchGmail(ownerId, { query: event.summary, maxResults: 5 });
        relatedEmail = result.messages;
        sources.push({
          source: 'gmail',
          available: true,
          detail: 'Related messages searched by event title.',
          itemCount: relatedEmail.length,
        });
      } catch (error) {
        unavailable.push('Gmail');
        sources.push({
          source: 'gmail',
          available: false,
          detail: error instanceof Error ? error.message : 'Gmail unavailable.',
          itemCount: 0,
        });
      }
      let relatedDocuments: MeetingBriefing['relatedDocuments'] = [];
      try {
        const result = await documents.search(ownerId, event.summary, 5);
        relatedDocuments = result.map((entry) => ({
          id: entry.document.id,
          name: entry.document.name,
          provenance: entry.document.provenance,
          excerpt: entry.chunk.content.slice(0, 1_000),
        }));
        sources.push({
          source: 'documents',
          available: true,
          detail: 'Local knowledge search completed.',
          itemCount: relatedDocuments.length,
        });
      } catch (error) {
        unavailable.push('Documents');
        sources.push({
          source: 'documents',
          available: false,
          detail: error instanceof Error ? error.message : 'Documents unavailable.',
          itemCount: 0,
        });
      }
      return { event, relatedEmail, relatedDocuments, sources, unavailable };
    },

    async execute(ownerId, operation, input) {
      const definition = personalOperation(operation);
      if (!definition) throw new ValidationError('Unknown Google personal operation.');
      const startedAt = now();
      try {
        const result = await executeOperation(ownerId, operation, input);
        await audit(ownerId, operation, 'success', {
          operation,
          resourceId: result.resourceId,
          verified: result.verified,
          startedAt,
        });
        if (result.verified) await markVerified(ownerId, definition.serviceId);
        publish(WATERFLOW_TOPICS.googlePersonalOperationCompleted, {
          operation,
          serviceId: definition.serviceId,
          resourceId: result.resourceId,
          verified: result.verified,
        });
        return result;
      } catch (error) {
        await audit(ownerId, operation, 'failure', {
          operation,
          error: error instanceof Error ? error.message.slice(0, 240) : 'unknown',
          startedAt,
        });
        publish(WATERFLOW_TOPICS.googlePersonalOperationFailed, {
          operation,
          serviceId: definition.serviceId,
          error: error instanceof Error ? error.message.slice(0, 240) : 'unknown',
        });
        throw error;
      }
    },
  };

  async function executeOperation(
    ownerId: string,
    operation: string,
    input: Record<string, unknown>,
  ): Promise<PersonalOperationResult> {
    switch (operation) {
      case 'google.gmail.search': {
        const result = await service.searchGmail(ownerId, {
          query: optionalString(input.query),
          unread: input.unread === true,
          starred: input.starred === true,
          labelIds: Array.isArray(input.labelIds)
            ? stringArray(input.labelIds, 'Label ids', 10)
            : undefined,
          maxResults: typeof input.maxResults === 'number' ? input.maxResults : undefined,
          pageToken: optionalString(input.pageToken),
          includeSpamTrash: input.includeSpamTrash === true,
        });
        return {
          status: 'completed',
          operation,
          serviceId: 'gmail',
          verified: true,
          resourceId: null,
          resourceUrl: null,
          detail: `Gmail returned ${result.messages.length} message(s).`,
          output: { ...result },
        };
      }
      case 'google.gmail.read': {
        const messageId = optionalString(input.messageId);
        const threadId = optionalString(input.threadId);
        if (messageId) {
          const message = await service.readGmailMessage(ownerId, messageId);
          return {
            status: 'completed',
            operation,
            serviceId: 'gmail',
            verified: true,
            resourceId: message.id,
            resourceUrl: null,
            detail: `Gmail returned message ${message.id}.`,
            output: { message },
          };
        }
        if (threadId) {
          const thread = await service.readGmailThread(ownerId, threadId);
          return {
            status: 'completed',
            operation,
            serviceId: 'gmail',
            verified: true,
            resourceId: thread.id,
            resourceUrl: null,
            detail: `Gmail returned thread ${thread.id} with ${thread.messages.length} message(s).`,
            output: { thread },
          };
        }
        throw new ValidationError('A message id or thread id is required.');
      }
      case 'google.gmail.draft.create': {
        const result = await service.createGmailDraft(ownerId, input as unknown as GmailDraftInput);
        return {
          status: 'completed',
          operation,
          serviceId: 'gmail',
          verified: result.verified,
          resourceId: result.resource.id,
          resourceUrl: null,
          detail: result.detail,
          output: { draft: result.resource },
        };
      }
      case 'google.gmail.draft.update': {
        const draftId = asString(input.draftId, 'Draft id');
        const result = await service.updateGmailDraft(
          ownerId,
          draftId,
          input as unknown as GmailDraftInput,
        );
        return {
          status: 'completed',
          operation,
          serviceId: 'gmail',
          verified: result.verified,
          resourceId: result.resource.id,
          resourceUrl: null,
          detail: result.detail,
          output: { draft: result.resource },
        };
      }
      case 'google.gmail.draft.delete': {
        const result = await service.deleteGmailDraft(ownerId, asString(input.draftId, 'Draft id'));
        return {
          status: 'completed',
          operation,
          serviceId: 'gmail',
          verified: result.verified,
          resourceId: asString(input.draftId, 'Draft id'),
          resourceUrl: null,
          detail: result.detail,
          output: {},
        };
      }
      case 'google.gmail.send': {
        const result = await service.sendGmail(ownerId, input as unknown as GmailSendInput);
        return {
          status: 'completed',
          operation,
          serviceId: 'gmail',
          verified: result.verified,
          resourceId: result.message?.id ?? null,
          resourceUrl: null,
          detail: result.detail,
          output: { message: result.message },
        };
      }
      case 'google.gmail.organise': {
        const result = await service.organiseGmail(ownerId, input as unknown as GmailOrganiseInput);
        return {
          status: 'completed',
          operation,
          serviceId: 'gmail',
          verified: true,
          resourceId: null,
          resourceUrl: null,
          detail: 'Gmail confirmed the inbox change.',
          output: result,
        };
      }
      case 'google.gmail.attachment.index': {
        const result = await service.indexGmailAttachment(
          ownerId,
          asString(input.messageId, 'Message id'),
          asString(input.attachmentId, 'Attachment id'),
        );
        return {
          status: 'completed',
          operation,
          serviceId: 'gmail',
          verified: result.status === 'indexed' || result.status === 'duplicate',
          resourceId: result.documentId,
          resourceUrl: null,
          detail: result.detail,
          output: { ...result },
        };
      }
      case 'google.gmail.attachment.remove': {
        const result = await service.removeIndexedGmailAttachment(
          ownerId,
          asString(input.messageId, 'Message id'),
          asString(input.attachmentId, 'Attachment id'),
        );
        return {
          status: 'completed',
          operation,
          serviceId: 'gmail',
          verified: result.removed,
          resourceId: null,
          resourceUrl: null,
          detail: result.detail,
          output: { ...result },
        };
      }
      case 'google.calendar.events.read': {
        if (input.action === 'calendars') {
          const calendars = await service.calendars(ownerId);
          return {
            status: 'completed',
            operation,
            serviceId: 'google-calendar',
            verified: true,
            resourceId: null,
            resourceUrl: null,
            detail: `Google Calendar returned ${calendars.length} calendars.`,
            output: { calendars },
          };
        }
        if (input.action === 'availability') {
          const availability = await service.availability(ownerId, {
            timeMin: asString(input.timeMin, 'timeMin'),
            timeMax: asString(input.timeMax, 'timeMax'),
            timeZone: optionalString(input.timeZone) ?? 'UTC',
            calendarIds: Array.isArray(input.calendarIds)
              ? stringArray(input.calendarIds, 'Calendar ids', 10)
              : undefined,
          });
          return {
            status: 'completed',
            operation,
            serviceId: 'google-calendar',
            verified: true,
            resourceId: null,
            resourceUrl: null,
            detail: 'Google Calendar returned free/busy data.',
            output: { availability },
          };
        }
        if (optionalString(input.eventId)) {
          const event = await service.getEvent(
            ownerId,
            optionalString(input.eventId)!,
            optionalString(input.calendarId),
          );
          return {
            status: 'completed',
            operation,
            serviceId: 'google-calendar',
            verified: true,
            resourceId: event.id,
            resourceUrl: event.htmlLink,
            detail: `Google Calendar returned event ${event.id}.`,
            output: { event },
          };
        }
        const result = await service.listEvents(ownerId, {
          calendarId: optionalString(input.calendarId),
          timeMin: optionalString(input.timeMin),
          timeMax: optionalString(input.timeMax),
          query: optionalString(input.query),
          maxResults: typeof input.maxResults === 'number' ? input.maxResults : undefined,
          pageToken: optionalString(input.pageToken),
          timeZone: optionalString(input.timeZone),
        });
        return {
          status: 'completed',
          operation,
          serviceId: 'google-calendar',
          verified: true,
          resourceId: null,
          resourceUrl: null,
          detail: `Google Calendar returned ${result.events.length} event(s).`,
          output: { ...result },
        };
      }
      case 'google.calendar.event.create': {
        const result = await service.createEvent(ownerId, eventInput(input));
        return {
          status: 'completed',
          operation,
          serviceId: 'google-calendar',
          verified: result.verified,
          resourceId: result.resource.id,
          resourceUrl: result.resource.htmlLink,
          detail: result.detail,
          output: { event: result.resource },
        };
      }
      case 'google.calendar.event.update': {
        const result = await service.updateEvent(ownerId, eventPatch(input));
        return {
          status: 'completed',
          operation,
          serviceId: 'google-calendar',
          verified: result.verified,
          resourceId: result.resource.id,
          resourceUrl: result.resource.htmlLink,
          detail: result.detail,
          output: { event: result.resource },
        };
      }
      case 'google.calendar.event.cancel': {
        const result = await service.cancelEvent(
          ownerId,
          asString(input.eventId, 'Event id'),
          optionalString(input.calendarId),
        );
        return {
          status: 'completed',
          operation,
          serviceId: 'google-calendar',
          verified: result.verified,
          resourceId: asString(input.eventId, 'Event id'),
          resourceUrl: null,
          detail: result.detail,
          output: {},
        };
      }
      case 'google.tasks.list': {
        const taskListId = optionalString(input.taskListId);
        if (taskListId) {
          const result = await service.tasks(ownerId, {
            taskListId,
            showCompleted: input.showCompleted !== false,
            showHidden: input.showHidden === true,
            dueMin: optionalString(input.dueMin),
            dueMax: optionalString(input.dueMax),
            maxResults: typeof input.maxResults === 'number' ? input.maxResults : undefined,
            pageToken: optionalString(input.pageToken),
          });
          return {
            status: 'completed',
            operation,
            serviceId: 'google-tasks',
            verified: true,
            resourceId: taskListId,
            resourceUrl: null,
            detail: `Google Tasks returned ${result.tasks.length} task(s).`,
            output: { ...result },
          };
        }
        const lists = await service.taskLists(ownerId);
        return {
          status: 'completed',
          operation,
          serviceId: 'google-tasks',
          verified: true,
          resourceId: null,
          resourceUrl: null,
          detail: `Google Tasks returned ${lists.length} list(s).`,
          output: { lists },
        };
      }
      case 'google.tasks.create': {
        const result = await service.createTask(ownerId, {
          taskListId: asString(input.taskListId, 'Task list id'),
          title: asString(input.title, 'Task title'),
          ...(optionalString(input.notes) ? { notes: optionalString(input.notes)! } : {}),
          ...(optionalString(input.due) ? { due: optionalString(input.due)! } : {}),
        });
        return {
          status: 'completed',
          operation,
          serviceId: 'google-tasks',
          verified: result.verified,
          resourceId: result.resource.id,
          resourceUrl: result.resource.webViewLink,
          detail: result.detail,
          output: { task: result.resource },
        };
      }
      case 'google.tasks.update': {
        const result = await service.updateTask(ownerId, {
          taskListId: asString(input.taskListId, 'Task list id'),
          taskId: asString(input.taskId, 'Task id'),
          ...(input.title === undefined ? {} : { title: asString(input.title, 'Task title') }),
          ...(input.notes === undefined
            ? {}
            : { notes: typeof input.notes === 'string' ? input.notes : null }),
          ...(input.due === undefined
            ? {}
            : { due: typeof input.due === 'string' ? input.due : null }),
        });
        return {
          status: 'completed',
          operation,
          serviceId: 'google-tasks',
          verified: result.verified,
          resourceId: result.resource.id,
          resourceUrl: result.resource.webViewLink,
          detail: result.detail,
          output: { task: result.resource },
        };
      }
      case 'google.tasks.complete': {
        const result = await service.completeTask(ownerId, {
          taskListId: asString(input.taskListId, 'Task list id'),
          taskId: asString(input.taskId, 'Task id'),
          completed: input.completed !== false,
        });
        return {
          status: 'completed',
          operation,
          serviceId: 'google-tasks',
          verified: result.verified,
          resourceId: result.resource.id,
          resourceUrl: result.resource.webViewLink,
          detail: result.detail,
          output: { task: result.resource },
        };
      }
      case 'google.tasks.delete': {
        const result = await service.deleteTask(ownerId, {
          taskListId: asString(input.taskListId, 'Task list id'),
          taskId: asString(input.taskId, 'Task id'),
        });
        return {
          status: 'completed',
          operation,
          serviceId: 'google-tasks',
          verified: result.verified,
          resourceId: asString(input.taskId, 'Task id'),
          resourceUrl: null,
          detail: result.detail,
          output: {},
        };
      }
      case 'google.contacts.search': {
        const result = await service.searchContacts(ownerId, {
          query: optionalString(input.query),
          maxResults: typeof input.maxResults === 'number' ? input.maxResults : undefined,
          pageToken: optionalString(input.pageToken),
        });
        return {
          status: 'completed',
          operation,
          serviceId: 'google-contacts',
          verified: true,
          resourceId: null,
          resourceUrl: null,
          detail: `Google Contacts returned ${result.contacts.length} contact(s).`,
          output: { ...result },
        };
      }
      case 'google.contacts.create': {
        const result = await service.createContact(ownerId, input);
        return {
          status: 'completed',
          operation,
          serviceId: 'google-contacts',
          verified: result.verified,
          resourceId: result.resource.resourceName,
          resourceUrl: null,
          detail: result.detail,
          output: { contact: result.resource },
        };
      }
      case 'google.contacts.update': {
        const result = await service.updateContact(ownerId, input as unknown as ContactUpdateInput);
        return {
          status: 'completed',
          operation,
          serviceId: 'google-contacts',
          verified: result.verified,
          resourceId: result.resource.resourceName,
          resourceUrl: null,
          detail: result.detail,
          output: { contact: result.resource },
        };
      }
      case 'google.contacts.delete': {
        const result = await service.deleteContact(
          ownerId,
          asString(input.resourceName, 'Contact resource name'),
        );
        return {
          status: 'completed',
          operation,
          serviceId: 'google-contacts',
          verified: result.verified,
          resourceId: asString(input.resourceName, 'Contact resource name'),
          resourceUrl: null,
          detail: result.detail,
          output: {},
        };
      }
      case 'google.personal.daily_briefing': {
        const briefing = await service.dailyBriefing(ownerId, {
          timeZone: optionalString(input.timeZone),
        });
        publish(WATERFLOW_TOPICS.googlePersonalBriefingCreated, {
          briefingType: 'daily',
          sources: briefing.sources.map((source) => source.source),
          unavailable: briefing.unavailable,
        });
        return {
          status: 'completed',
          operation,
          serviceId: 'gmail',
          verified: true,
          resourceId: null,
          resourceUrl: null,
          detail: `Briefing assembled from ${briefing.sources.filter((source) => source.available).length} source(s).`,
          output: { briefing },
        };
      }
      case 'google.personal.meeting_briefing': {
        const briefing = await service.meetingBriefing(ownerId, {
          eventId: asString(input.eventId, 'Event id'),
          ...(optionalString(input.calendarId)
            ? { calendarId: optionalString(input.calendarId)! }
            : {}),
        });
        return {
          status: 'completed',
          operation,
          serviceId: 'google-calendar',
          verified: true,
          resourceId: briefing.event.id,
          resourceUrl: briefing.event.htmlLink,
          detail: `Meeting briefing assembled from ${briefing.sources.filter((source) => source.available).length} source(s).`,
          output: { briefing },
        };
      }
      default:
        throw new ValidationError('That Google personal operation is not implemented.');
    }
  }

  return service;
}

let personalService: PersonalService | null = null;

export function getPersonalService(): PersonalService {
  personalService ??= createPersonalService();
  return personalService;
}

export function resetPersonalServiceForTests(): void {
  personalService = null;
}
