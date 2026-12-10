import type { PersonalOperationSummary, PersonalServiceDefinition } from './types';

export const PERSONAL_OAUTH_SCOPES = {
  gmailModify: 'https://www.googleapis.com/auth/gmail.modify',
  gmailSend: 'https://www.googleapis.com/auth/gmail.send',
  calendarListReadonly: 'https://www.googleapis.com/auth/calendar.calendarlist.readonly',
  calendarEvents: 'https://www.googleapis.com/auth/calendar.events',
  calendarFreeBusy: 'https://www.googleapis.com/auth/calendar.events.freebusy',
  tasks: 'https://www.googleapis.com/auth/tasks',
  contacts: 'https://www.googleapis.com/auth/contacts',
} as const;

export const PERSONAL_SERVICES: readonly PersonalServiceDefinition[] = [
  {
    id: 'gmail',
    name: 'Gmail',
    scopes: [PERSONAL_OAUTH_SCOPES.gmailModify, PERSONAL_OAUTH_SCOPES.gmailSend],
    requiredApis: ['Gmail API'],
    documentationUrl: 'https://developers.google.com/gmail/api/guides',
    mutatingOperations: [
      'modify',
      'archive',
      'label',
      'create_label',
      'delete_label',
      'draft_create',
      'draft_update',
      'draft_delete',
      'send',
      'index_attachment',
      'remove_indexed_attachment',
    ],
    readOperations: ['search', 'thread', 'message', 'attachment', 'labels', 'stats', 'drafts'],
    limitations: [
      'A E requests gmail.modify for message, label and draft management, plus gmail.send. It does not request full mailbox administration (https://mail.google.com/).',
      'A E never permanently deletes messages or threads.',
      'Draft and sent message bodies are text-first; received HTML is converted to readable text rather than rendered.',
      'Attachment downloads are limited to 2 MB and an allow-list of signatures.',
    ],
  },
  {
    id: 'google-calendar',
    name: 'Google Calendar',
    scopes: [
      PERSONAL_OAUTH_SCOPES.calendarListReadonly,
      PERSONAL_OAUTH_SCOPES.calendarEvents,
      PERSONAL_OAUTH_SCOPES.calendarFreeBusy,
    ],
    requiredApis: ['Google Calendar API'],
    documentationUrl: 'https://developers.google.com/calendar/api/guides/overview',
    mutatingOperations: ['create', 'update', 'reschedule', 'cancel', 'delete'],
    readOperations: ['calendars', 'events', 'event', 'availability'],
    limitations: [
      'Attendee invitations are only sent from an explicitly approved job; Google may still email attendees for approved updates.',
      'Recurrence support uses bounded RFC 5545 lines and does not expand unbounded series.',
      'Availability is based on Google free/busy data and is not a guarantee that a time is suitable.',
    ],
  },
  {
    id: 'google-tasks',
    name: 'Google Tasks',
    scopes: [PERSONAL_OAUTH_SCOPES.tasks],
    requiredApis: ['Google Tasks API'],
    documentationUrl: 'https://developers.google.com/tasks/reference',
    mutatingOperations: ['list_create', 'create', 'update', 'complete', 'reopen', 'delete'],
    readOperations: ['lists', 'tasks', 'task'],
    limitations: [
      'Google Tasks due dates are date-time values; A E preserves the provider value and does not invent a time.',
      'Subtasks and notes are limited to values the provider returns or the owner supplies.',
    ],
  },
  {
    id: 'google-contacts',
    name: 'Google Contacts',
    scopes: [PERSONAL_OAUTH_SCOPES.contacts],
    requiredApis: ['People API'],
    documentationUrl: 'https://developers.google.com/people/api/rest',
    mutatingOperations: ['create', 'update', 'delete'],
    readOperations: ['search', 'list', 'contact'],
    limitations: [
      'A E reads only names, email addresses, phone numbers, organisations and titles from the owner’s authorised contacts.',
      'A E does not scrape contacts from email or unrelated sources.',
      'Contact writes require owner approval and preserve the provider etag for updates.',
    ],
  },
];

export function personalServiceById(id: string): PersonalServiceDefinition | null {
  return PERSONAL_SERVICES.find((service) => service.id === id) ?? null;
}

export const PERSONAL_OPERATIONS: readonly PersonalOperationSummary[] = [
  {
    operation: 'google.gmail.search',
    serviceId: 'gmail',
    mutating: false,
    approvalRequired: false,
    description: 'Search owner-authorised Gmail messages using Gmail query syntax.',
  },
  {
    operation: 'google.gmail.read',
    serviceId: 'gmail',
    mutating: false,
    approvalRequired: false,
    description: 'Read a bounded message or thread, including attachment metadata.',
  },
  {
    operation: 'google.gmail.draft.create',
    serviceId: 'gmail',
    mutating: true,
    approvalRequired: false,
    description: 'Create a Gmail draft. Draft creation does not send or share it.',
  },
  {
    operation: 'google.gmail.draft.update',
    serviceId: 'gmail',
    mutating: true,
    approvalRequired: false,
    description: 'Update an existing Gmail draft while preserving thread references.',
  },
  {
    operation: 'google.gmail.draft.delete',
    serviceId: 'gmail',
    mutating: true,
    approvalRequired: true,
    description: 'Permanently delete a Gmail draft with explicit owner approval.',
  },
  {
    operation: 'google.gmail.send',
    serviceId: 'gmail',
    mutating: true,
    approvalRequired: true,
    description: 'Send or forward an approved Gmail message with exact recipient and body binding.',
  },
  {
    operation: 'google.gmail.organise',
    serviceId: 'gmail',
    mutating: true,
    approvalRequired: false,
    description: 'Mark read, star, archive, move or label messages and manage labels.',
  },
  {
    operation: 'google.gmail.attachment.index',
    serviceId: 'gmail',
    mutating: false,
    approvalRequired: false,
    description: 'Download one owner-selected attachment into the local knowledge index.',
  },
  {
    operation: 'google.gmail.attachment.remove',
    serviceId: 'gmail',
    mutating: false,
    approvalRequired: false,
    description: 'Remove a Gmail attachment from the local knowledge index.',
  },
  {
    operation: 'google.calendar.events.read',
    serviceId: 'google-calendar',
    mutating: false,
    approvalRequired: false,
    description: 'List calendars, read events or inspect free/busy availability.',
  },
  {
    operation: 'google.calendar.event.create',
    serviceId: 'google-calendar',
    mutating: true,
    approvalRequired: true,
    description: 'Create an approved event, including attendee invitations.',
  },
  {
    operation: 'google.calendar.event.update',
    serviceId: 'google-calendar',
    mutating: true,
    approvalRequired: true,
    description: 'Update or reschedule an approved event and notify attendees.',
  },
  {
    operation: 'google.calendar.event.cancel',
    serviceId: 'google-calendar',
    mutating: true,
    approvalRequired: true,
    description: 'Cancel an approved event and notify attendees.',
  },
  {
    operation: 'google.tasks.list',
    serviceId: 'google-tasks',
    mutating: false,
    approvalRequired: false,
    description: 'List task lists and tasks, including overdue and completed tasks.',
  },
  {
    operation: 'google.tasks.create',
    serviceId: 'google-tasks',
    mutating: true,
    approvalRequired: false,
    description: 'Create a task in an existing Google Tasks list.',
  },
  {
    operation: 'google.tasks.update',
    serviceId: 'google-tasks',
    mutating: true,
    approvalRequired: false,
    description: 'Update task title, notes or due date.',
  },
  {
    operation: 'google.tasks.complete',
    serviceId: 'google-tasks',
    mutating: true,
    approvalRequired: false,
    description: 'Complete or reopen a task and verify the provider status.',
  },
  {
    operation: 'google.tasks.delete',
    serviceId: 'google-tasks',
    mutating: true,
    approvalRequired: true,
    description: 'Delete a task with explicit owner approval.',
  },
  {
    operation: 'google.contacts.search',
    serviceId: 'google-contacts',
    mutating: false,
    approvalRequired: false,
    description: 'Search or list authorised Google Contacts.',
  },
  {
    operation: 'google.contacts.create',
    serviceId: 'google-contacts',
    mutating: true,
    approvalRequired: true,
    description: 'Create a contact with owner-approved fields.',
  },
  {
    operation: 'google.contacts.update',
    serviceId: 'google-contacts',
    mutating: true,
    approvalRequired: true,
    description: 'Update supported contact fields with owner approval.',
  },
  {
    operation: 'google.contacts.delete',
    serviceId: 'google-contacts',
    mutating: true,
    approvalRequired: true,
    description: 'Delete a contact with explicit owner approval.',
  },
  {
    operation: 'google.personal.daily_briefing',
    serviceId: 'gmail',
    mutating: false,
    approvalRequired: false,
    description: 'Assemble a briefing from real calendar, task and email data.',
  },
  {
    operation: 'google.personal.meeting_briefing',
    serviceId: 'google-calendar',
    mutating: false,
    approvalRequired: false,
    description: 'Assemble meeting context from an event, related email and indexed documents.',
  },
];

export function personalOperation(operation: string): PersonalOperationSummary | null {
  return PERSONAL_OPERATIONS.find((entry) => entry.operation === operation) ?? null;
}

export function operationsForPersonalService(serviceId: string): PersonalOperationSummary[] {
  return PERSONAL_OPERATIONS.filter((entry) => entry.serviceId === serviceId);
}
