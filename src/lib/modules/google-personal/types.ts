import type { GoogleServiceConnectionState } from '@/lib/modules/google/types';

export type PersonalServiceId = 'gmail' | 'google-calendar' | 'google-tasks' | 'google-contacts';

export interface PersonalServiceDefinition {
  id: PersonalServiceId;
  name: string;
  scopes: readonly string[];
  requiredApis: readonly string[];
  documentationUrl: string;
  mutatingOperations: readonly string[];
  readOperations: readonly string[];
  limitations: readonly string[];
}

export interface PersonalOperationSummary {
  operation: string;
  serviceId: PersonalServiceId;
  mutating: boolean;
  approvalRequired: boolean;
  description: string;
}

export interface PersonalServiceStatus extends PersonalServiceDefinition {
  connectionState: GoogleServiceConnectionState;
  verified: boolean;
  verifiedAt: string | null;
  missingScopes: string[];
  runtimeAvailability: 'ready' | 'blocked';
  detail: string;
}

export interface PersonalStatus {
  account: {
    connected: boolean;
    email: string | null;
    expired: boolean;
    revoked: boolean;
  };
  services: PersonalServiceStatus[];
  readyOperations: PersonalOperationSummary[];
  checkedAt: string;
}

export interface GmailMessageHeaders {
  from: string | null;
  to: string | null;
  cc: string | null;
  bcc: string | null;
  replyTo: string | null;
  subject: string | null;
  date: string | null;
  messageId: string | null;
  references: string | null;
  inReplyTo: string | null;
}

export interface GmailAttachment {
  attachmentId: string;
  filename: string;
  mimeType: string;
  sizeBytes: number | null;
  inline: boolean;
}

export interface GmailMessage {
  id: string;
  threadId: string;
  labelIds: string[];
  snippet: string;
  internalDate: string | null;
  headers: GmailMessageHeaders;
  bodyText: string;
  bodyTruncated: boolean;
  attachments: GmailAttachment[];
}

export interface GmailThread {
  id: string;
  historyId: string | null;
  snippet: string;
  messages: GmailMessage[];
  truncated: boolean;
}

export interface GmailThreadSummary {
  id: string;
  historyId: string | null;
  snippet: string;
}

export interface GmailSearchInput {
  query?: string;
  labelIds?: string[];
  unread?: boolean;
  starred?: boolean;
  maxResults?: number;
  pageToken?: string;
  includeSpamTrash?: boolean;
}

export interface GmailSearchResult {
  messages: GmailMessage[];
  nextPageToken: string | null;
  resultSizeEstimate: number | null;
}

export interface GmailThreadListResult {
  threads: GmailThreadSummary[];
  nextPageToken: string | null;
  resultSizeEstimate: number | null;
}

export interface GmailLabel {
  id: string;
  name: string;
  type: 'system' | 'user';
  messagesTotal: number | null;
  messagesUnread: number | null;
  threadsTotal: number | null;
  threadsUnread: number | null;
}

export interface GmailMailboxStats {
  emailAddress: string;
  messagesTotal: number;
  threadsTotal: number;
  historyId: string | null;
  labels: GmailLabel[];
}

export interface GmailDraft {
  id: string;
  messageId: string;
  threadId: string | null;
  headers: GmailMessageHeaders;
  bodyText: string;
  attachments: GmailAttachment[];
}

export interface GmailDraftInput {
  to: string[];
  cc?: string[];
  bcc?: string[];
  subject: string;
  body: string;
  threadId?: string;
  inReplyTo?: string;
  references?: string;
  attachments?: EmailAttachmentInput[];
}

export interface EmailAttachmentInput {
  filename: string;
  mimeType: string;
  contentBase64: string;
}

export interface GmailSendInput extends GmailDraftInput {
  draftId?: string;
}

export interface GmailOrganiseInput {
  action:
    | 'mark_read'
    | 'mark_unread'
    | 'star'
    | 'unstar'
    | 'archive'
    | 'move'
    | 'modify_labels'
    | 'create_label'
    | 'delete_label';
  messageIds?: string[];
  addLabelIds?: string[];
  removeLabelIds?: string[];
  labelId?: string;
  labelName?: string;
}

export interface GmailAttachmentDownload {
  filename: string;
  mimeType: string;
  sizeBytes: number;
  contentBase64: string;
  sha256: string;
  signature: string;
}

export interface CalendarSummary {
  id: string;
  summary: string;
  description: string | null;
  primary: boolean;
  accessRole: string;
  timeZone: string | null;
}

export interface CalendarAttendee {
  email: string;
  displayName?: string;
  optional?: boolean;
  responseStatus?: string;
}

export interface CalendarReminder {
  method: 'email' | 'popup';
  minutes: number;
}

export interface CalendarEventTime {
  dateTime?: string;
  date?: string;
  timeZone?: string;
}

export interface CalendarEvent {
  id: string;
  calendarId: string;
  status: string;
  summary: string;
  description: string | null;
  location: string | null;
  start: CalendarEventTime;
  end: CalendarEventTime;
  recurrence: string[];
  attendees: CalendarAttendee[];
  organizer: string | null;
  htmlLink: string | null;
  hangoutLink: string | null;
  created: string | null;
  updated: string | null;
  reminders: CalendarReminder[];
}

export interface CalendarEventListResult {
  events: CalendarEvent[];
  nextPageToken: string | null;
  timeZone: string | null;
}

export interface CalendarEventInput {
  calendarId?: string;
  summary: string;
  description?: string;
  location?: string;
  start: CalendarEventTime;
  end: CalendarEventTime;
  timeZone?: string;
  attendees?: CalendarAttendee[];
  recurrence?: string[];
  reminders?: CalendarReminder[];
}

export interface CalendarUpdateInput extends Partial<CalendarEventInput> {
  eventId: string;
  calendarId?: string;
}

export interface CalendarBusyPeriod {
  start: string;
  end: string;
}

export interface CalendarAvailability {
  timeMin: string;
  timeMax: string;
  timeZone: string;
  calendars: { calendarId: string; busy: CalendarBusyPeriod[]; errors: string[] }[];
}

export interface TaskListSummary {
  id: string;
  title: string;
  updated: string | null;
}

export interface GoogleTask {
  id: string;
  taskListId: string;
  title: string;
  notes: string | null;
  status: 'needsAction' | 'completed';
  due: string | null;
  completed: string | null;
  deleted: boolean;
  hidden: boolean;
  parent: string | null;
  position: string | null;
  updated: string | null;
  webViewLink: string | null;
}

export interface TaskCreateInput {
  taskListId: string;
  title: string;
  notes?: string;
  due?: string;
}

export interface TaskUpdateInput {
  taskListId: string;
  taskId: string;
  title?: string;
  notes?: string | null;
  due?: string | null;
  status?: 'needsAction' | 'completed';
}

export interface ContactPerson {
  resourceName: string;
  etag: string | null;
  displayName: string | null;
  givenName: string | null;
  familyName: string | null;
  emails: { value: string; type: string | null }[];
  phones: { value: string; type: string | null }[];
  organizations: { name: string | null; title: string | null; department: string | null }[];
  metadata: Record<string, unknown>;
}

export interface ContactSearchResult {
  contacts: ContactPerson[];
  nextPageToken: string | null;
  totalPeople: number | null;
}

export interface ContactInput {
  givenName?: string;
  familyName?: string;
  displayName?: string;
  emails?: { value: string; type?: string }[];
  phones?: { value: string; type?: string }[];
  organizations?: { name?: string; title?: string; department?: string }[];
}

export interface ContactUpdateInput extends ContactInput {
  resourceName: string;
  etag?: string;
}

export interface BriefingSourceState {
  source: 'calendar' | 'tasks' | 'gmail' | 'documents';
  available: boolean;
  detail: string;
  itemCount: number;
}

export interface DailyBriefing {
  generatedAt: string;
  timeZone: string;
  windowStart: string;
  windowEnd: string;
  calendar: {
    events: CalendarEvent[];
  };
  tasks: {
    overdue: GoogleTask[];
    dueSoon: GoogleTask[];
    open: GoogleTask[];
  };
  email: {
    unreadImportant: GmailMessage[];
  };
  sources: BriefingSourceState[];
  unavailable: string[];
}

export interface MeetingBriefing {
  event: CalendarEvent;
  relatedEmail: GmailMessage[];
  relatedDocuments: { id: string; name: string; provenance: string; excerpt: string }[];
  sources: BriefingSourceState[];
  unavailable: string[];
}

export interface PersonalOperationResult {
  status: 'completed';
  operation: string;
  serviceId: PersonalServiceId;
  verified: boolean;
  resourceId: string | null;
  resourceUrl: string | null;
  detail: string;
  output: Record<string, unknown>;
}
