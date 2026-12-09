import { z } from 'zod';

import type { RegisteredJobType } from './types';

const email = z.email().max(320);

const attachmentSchema = z.object({
  filename: z.string().trim().min(1).max(200),
  mimeType: z.string().trim().min(1).max(200),
  contentBase64: z.string().min(1).max(16_000_000),
});

const draftSchema = z.object({
  to: z.array(email).min(1).max(20),
  cc: z.array(email).max(20).optional(),
  bcc: z.array(email).max(20).optional(),
  subject: z.string().trim().min(1).max(500),
  body: z.string().min(1).max(100_000),
  threadId: z.string().trim().min(1).max(300).optional(),
  inReplyTo: z.string().trim().min(1).max(900).optional(),
  references: z.string().trim().min(1).max(4_000).optional(),
  attachments: z.array(attachmentSchema).max(10).optional(),
});

const gmailSearchSchema = z.object({
  query: z.string().trim().max(1_000).optional(),
  unread: z.boolean().optional(),
  starred: z.boolean().optional(),
  labelIds: z.array(z.string().trim().min(1).max(200)).max(10).optional(),
  maxResults: z.number().int().min(1).max(25).optional(),
  pageToken: z.string().trim().min(1).max(2_000).optional(),
  includeSpamTrash: z.boolean().optional(),
});

const gmailReadSchema = z
  .object({
    messageId: z.string().trim().min(1).max(300).optional(),
    threadId: z.string().trim().min(1).max(300).optional(),
  })
  .refine((value) => Boolean(value.messageId || value.threadId), {
    message: 'A message id or thread id is required.',
  });

const gmailOrganiseSchema = z.object({
  action: z.enum([
    'mark_read',
    'mark_unread',
    'star',
    'unstar',
    'archive',
    'move',
    'modify_labels',
    'create_label',
    'delete_label',
  ]),
  messageIds: z.array(z.string().trim().min(1).max(300)).max(100).optional(),
  addLabelIds: z.array(z.string().trim().min(1).max(200)).max(20).optional(),
  removeLabelIds: z.array(z.string().trim().min(1).max(200)).max(20).optional(),
  labelId: z.string().trim().min(1).max(200).optional(),
  labelName: z.string().trim().min(1).max(200).optional(),
});

const attachmentReferenceSchema = z.object({
  messageId: z.string().trim().min(1).max(300),
  attachmentId: z.string().trim().min(1).max(1_000),
});

const eventTimeSchema = z.object({
  dateTime: z.string().trim().min(1).max(64).optional(),
  date: z.string().trim().min(1).max(32).optional(),
  timeZone: z.string().trim().min(1).max(100).optional(),
});

const attendeeSchema = z.object({
  email,
  displayName: z.string().trim().min(1).max(200).optional(),
  optional: z.boolean().optional(),
});

const reminderSchema = z.object({
  method: z.enum(['email', 'popup']),
  minutes: z.number().int().min(0).max(40_320),
});

const calendarEventSchema = z.object({
  calendarId: z.string().trim().min(1).max(500).optional(),
  summary: z.string().trim().min(1).max(200),
  description: z.string().max(8_000).optional(),
  location: z.string().max(500).optional(),
  start: eventTimeSchema,
  end: eventTimeSchema,
  timeZone: z.string().trim().min(1).max(100).optional(),
  attendees: z.array(attendeeSchema).max(50).optional(),
  recurrence: z.array(z.string().trim().min(1).max(1_000)).max(10).optional(),
  reminders: z.array(reminderSchema).max(10).optional(),
});

const calendarReadSchema = z.object({
  action: z.enum(['calendars', 'events', 'event', 'availability']).optional(),
  calendarId: z.string().trim().min(1).max(500).optional(),
  eventId: z.string().trim().min(1).max(500).optional(),
  timeMin: z.string().trim().min(1).max(64).optional(),
  timeMax: z.string().trim().min(1).max(64).optional(),
  query: z.string().trim().min(1).max(500).optional(),
  maxResults: z.number().int().min(1).max(100).optional(),
  pageToken: z.string().trim().min(1).max(2_000).optional(),
  timeZone: z.string().trim().min(1).max(100).optional(),
  calendarIds: z.array(z.string().trim().min(1).max(500)).max(10).optional(),
});

const calendarCancelSchema = z.object({
  eventId: z.string().trim().min(1).max(500),
  calendarId: z.string().trim().min(1).max(500).optional(),
});

const tasksListSchema = z.object({
  taskListId: z.string().trim().min(1).max(500).optional(),
  showCompleted: z.boolean().optional(),
  showHidden: z.boolean().optional(),
  dueMin: z.string().trim().min(1).max(64).optional(),
  dueMax: z.string().trim().min(1).max(64).optional(),
  maxResults: z.number().int().min(1).max(100).optional(),
  pageToken: z.string().trim().min(1).max(2_000).optional(),
});

const taskCreateSchema = z.object({
  taskListId: z.string().trim().min(1).max(500),
  title: z.string().trim().min(1).max(1_024),
  notes: z.string().max(20_000).optional(),
  due: z.string().trim().min(1).max(64).optional(),
});

const taskUpdateSchema = z.object({
  taskListId: z.string().trim().min(1).max(500),
  taskId: z.string().trim().min(1).max(500),
  title: z.string().trim().min(1).max(1_024).optional(),
  notes: z.string().max(20_000).nullable().optional(),
  due: z.string().trim().min(1).max(64).nullable().optional(),
  status: z.enum(['needsAction', 'completed']).optional(),
});

const taskCompleteSchema = z.object({
  taskListId: z.string().trim().min(1).max(500),
  taskId: z.string().trim().min(1).max(500),
  completed: z.boolean().optional(),
});

const taskDeleteSchema = z.object({
  taskListId: z.string().trim().min(1).max(500),
  taskId: z.string().trim().min(1).max(500),
});

const contactFieldsSchema = z.object({
  givenName: z.string().trim().min(1).max(200).optional(),
  familyName: z.string().trim().min(1).max(200).optional(),
  displayName: z.string().trim().min(1).max(300).optional(),
  emails: z
    .array(z.object({ value: email, type: z.string().trim().max(50).optional() }))
    .max(10)
    .optional(),
  phones: z
    .array(
      z.object({
        value: z.string().trim().min(1).max(100),
        type: z.string().trim().max(50).optional(),
      }),
    )
    .max(10)
    .optional(),
  organizations: z
    .array(
      z.object({
        name: z.string().trim().max(300).optional(),
        title: z.string().trim().max(300).optional(),
        department: z.string().trim().max(300).optional(),
      }),
    )
    .max(10)
    .optional(),
});

const contactCreateSchema = contactFieldsSchema.refine(
  (value) =>
    Boolean(value.displayName || value.givenName || value.familyName || value.emails?.length),
  { message: 'A contact name or email address is required.' },
);

const contactUpdateSchema = contactFieldsSchema.extend({
  resourceName: z.string().trim().min(1).max(500),
  etag: z.string().trim().min(1).max(500).optional(),
});

const contactDeleteSchema = z.object({
  resourceName: z.string().trim().min(1).max(500),
});

const contactsSearchSchema = z.object({
  query: z.string().trim().min(1).max(500).optional(),
  maxResults: z.number().int().min(1).max(100).optional(),
  pageToken: z.string().trim().min(1).max(2_000).optional(),
});

const briefingSchema = z.object({
  timeZone: z.string().trim().min(1).max(100).optional(),
});

const meetingBriefingSchema = z.object({
  eventId: z.string().trim().min(1).max(500),
  calendarId: z.string().trim().min(1).max(500).optional(),
});

function define(
  id: string,
  name: string,
  description: string,
  payloadSchema: z.ZodType<Record<string, unknown>>,
  options: {
    approval?: boolean;
    permission: string;
    retries?: number;
    notify?: boolean;
    timeoutMs?: number;
  },
): RegisteredJobType {
  return {
    id,
    name,
    description,
    implementationState: 'implemented',
    runnable: true,
    reason: null,
    approvalPolicy: options.approval ? 'required' : 'none',
    requiredPermissions: [options.permission],
    defaultTimeoutMs: options.timeoutMs ?? 60_000,
    defaultMaxRetries: options.retries ?? 0,
    notifyOnComplete: options.notify ?? false,
    capabilityIds: [id],
    payloadSchema,
  };
}

export const PERSONAL_JOB_TYPES: readonly RegisteredJobType[] = [
  define(
    'google.gmail.search',
    'Gmail search',
    'Searches owner-authorised Gmail messages.',
    gmailSearchSchema,
    {
      permission: 'google.gmail.read',
      retries: 1,
    },
  ),
  define(
    'google.gmail.read',
    'Gmail message read',
    'Reads a bounded Gmail message or thread.',
    gmailReadSchema,
    {
      permission: 'google.gmail.read',
      retries: 1,
    },
  ),
  define(
    'google.gmail.draft.create',
    'Gmail draft creation',
    'Creates a Gmail draft without sending it.',
    draftSchema,
    {
      permission: 'google.gmail.draft',
      notify: true,
    },
  ),
  define(
    'google.gmail.draft.update',
    'Gmail draft update',
    'Updates an existing Gmail draft without sending it.',
    draftSchema.extend({ draftId: z.string().trim().min(1).max(300) }),
    {
      permission: 'google.gmail.draft',
      notify: true,
    },
  ),
  define(
    'google.gmail.draft.delete',
    'Gmail draft deletion',
    'Deletes a Gmail draft after exact owner approval.',
    z.object({ draftId: z.string().trim().min(1).max(300) }),
    {
      approval: true,
      permission: 'google.gmail.draft',
      notify: true,
    },
  ),
  define(
    'google.gmail.send',
    'Gmail send',
    'Sends an exact owner-approved message.',
    draftSchema.extend({ draftId: z.string().trim().min(1).max(300).optional() }),
    {
      approval: true,
      permission: 'google.gmail.send',
      notify: true,
      timeoutMs: 120_000,
    },
  ),
  define(
    'google.gmail.organise',
    'Gmail inbox organisation',
    'Organises bounded sets of messages.',
    gmailOrganiseSchema,
    {
      permission: 'google.gmail.modify',
      retries: 1,
    },
  ),
  define(
    'google.gmail.attachment.index',
    'Gmail attachment indexing',
    'Indexes one selected attachment locally.',
    attachmentReferenceSchema,
    {
      permission: 'google.gmail.attachment',
      notify: true,
    },
  ),
  define(
    'google.gmail.attachment.remove',
    'Gmail attachment index removal',
    'Removes an attachment from the local index.',
    attachmentReferenceSchema,
    {
      permission: 'google.gmail.attachment',
      retries: 1,
    },
  ),
  define(
    'google.calendar.events.read',
    'Google Calendar read',
    'Reads calendars, events or availability.',
    calendarReadSchema,
    {
      permission: 'google.calendar.read',
      retries: 1,
    },
  ),
  define(
    'google.calendar.event.create',
    'Google Calendar event creation',
    'Creates an owner-approved event and verifies it.',
    calendarEventSchema,
    {
      approval: true,
      permission: 'google.calendar.write',
      notify: true,
      timeoutMs: 120_000,
    },
  ),
  define(
    'google.calendar.event.update',
    'Google Calendar event update',
    'Updates an owner-approved event and verifies it.',
    calendarEventSchema.partial().extend({ eventId: z.string().trim().min(1).max(500) }),
    {
      approval: true,
      permission: 'google.calendar.write',
      notify: true,
      timeoutMs: 120_000,
    },
  ),
  define(
    'google.calendar.event.cancel',
    'Google Calendar event cancellation',
    'Cancels an owner-approved event.',
    calendarCancelSchema,
    {
      approval: true,
      permission: 'google.calendar.write',
      notify: true,
      timeoutMs: 120_000,
    },
  ),
  define('google.tasks.list', 'Google Tasks read', 'Lists tasks and task lists.', tasksListSchema, {
    permission: 'google.tasks.read',
    retries: 1,
  }),
  define(
    'google.tasks.create',
    'Google Tasks creation',
    'Creates and verifies a task.',
    taskCreateSchema,
    {
      permission: 'google.tasks.write',
      notify: true,
    },
  ),
  define(
    'google.tasks.update',
    'Google Tasks update',
    'Updates and verifies task fields.',
    taskUpdateSchema,
    {
      permission: 'google.tasks.write',
      notify: true,
    },
  ),
  define(
    'google.tasks.complete',
    'Google Tasks completion',
    'Completes or reopens a task.',
    taskCompleteSchema,
    {
      permission: 'google.tasks.write',
      retries: 1,
      notify: true,
    },
  ),
  define(
    'google.tasks.delete',
    'Google Tasks deletion',
    'Deletes a task after exact owner approval.',
    taskDeleteSchema,
    {
      approval: true,
      permission: 'google.tasks.write',
      notify: true,
    },
  ),
  define(
    'google.contacts.search',
    'Google Contacts search',
    'Searches or lists authorised contacts.',
    contactsSearchSchema,
    {
      permission: 'google.contacts.read',
      retries: 1,
    },
  ),
  define(
    'google.contacts.create',
    'Google Contacts creation',
    'Creates an owner-approved contact.',
    contactCreateSchema,
    {
      approval: true,
      permission: 'google.contacts.write',
      notify: true,
    },
  ),
  define(
    'google.contacts.update',
    'Google Contacts update',
    'Updates an owner-approved contact.',
    contactUpdateSchema,
    {
      approval: true,
      permission: 'google.contacts.write',
      notify: true,
    },
  ),
  define(
    'google.contacts.delete',
    'Google Contacts deletion',
    'Deletes a contact after exact owner approval.',
    contactDeleteSchema,
    {
      approval: true,
      permission: 'google.contacts.write',
      notify: true,
    },
  ),
  define(
    'google.personal.daily_briefing',
    'Personal daily briefing',
    'Builds a briefing from real calendar, task and email data.',
    briefingSchema,
    {
      permission: 'google.personal.briefing',
      retries: 1,
      notify: true,
      timeoutMs: 120_000,
    },
  ),
  define(
    'google.personal.meeting_briefing',
    'Meeting briefing',
    'Builds meeting context from an event, email and documents.',
    meetingBriefingSchema,
    {
      permission: 'google.personal.briefing',
      retries: 1,
      notify: true,
      timeoutMs: 120_000,
    },
  ),
];
