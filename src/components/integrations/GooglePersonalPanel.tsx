'use client';

import { useEffect, useMemo, useState } from 'react';

import { ApiError, api } from '@/lib/client/api';
import type {
  CalendarEvent,
  ContactPerson,
  DailyBriefing,
  GmailMessage,
  GoogleTask,
  PersonalStatus,
  TaskListSummary,
} from '@/lib/modules/google-personal';
import type { JobRecord } from '@/lib/modules/jobs/types';

const JOB_STATUS_LABELS: Record<string, string> = {
  queued: 'Queued',
  awaiting_approval: 'Awaiting approval',
  running: 'Running',
  retry_waiting: 'Retry scheduled',
  completed: 'Completed',
  failed: 'Failed',
  cancelled: 'Cancelled',
  expired: 'Expired',
  paused: 'Paused',
};

const STATUS_LABELS: Record<string, string> = {
  ready: 'Ready',
  blocked: 'Blocked',
};

function browserTimeZone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  } catch {
    return 'UTC';
  }
}

function localDateTime(value: string | null | undefined): string {
  if (!value) return 'No time';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
}

function jobDetail(job: JobRecord): string {
  if (job.resultSummary?.trim()) return job.resultSummary;
  if (job.lastErrorDetail?.trim()) return job.lastErrorDetail;
  if (job.status === 'awaiting_approval') return 'Waiting for exact owner approval.';
  return 'No provider detail yet.';
}

function splitRecipients(value: string): string[] {
  return value
    .split(',')
    .map((entry) => entry.trim())
    .filter(Boolean)
    .slice(0, 20);
}

function jobLink(job: JobRecord): string | null {
  const result =
    typeof job.result === 'object' && job.result !== null
      ? (job.result as Record<string, unknown>)
      : {};
  return typeof result.resourceUrl === 'string' ? result.resourceUrl : null;
}

export function GooglePersonalPanel({
  initialStatus,
  initialJobs,
}: {
  initialStatus: PersonalStatus;
  initialJobs: JobRecord[];
}) {
  const [status, setStatus] = useState(initialStatus);
  const [jobs, setJobs] = useState<JobRecord[]>(initialJobs);
  const [pending, setPending] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const [inboxQuery, setInboxQuery] = useState('is:unread');
  const [messages, setMessages] = useState<GmailMessage[]>([]);
  const [selected, setSelected] = useState<GmailMessage | null>(null);
  const [draftTo, setDraftTo] = useState('');
  const [draftSubject, setDraftSubject] = useState('');
  const [draftBody, setDraftBody] = useState('');
  const [draftThreadId, setDraftThreadId] = useState<string | undefined>();
  const [draftInReplyTo, setDraftInReplyTo] = useState<string | undefined>();
  const [draftReferences, setDraftReferences] = useState<string | undefined>();

  const [events, setEvents] = useState<CalendarEvent[]>([]);
  const [eventTitle, setEventTitle] = useState('');
  const [eventStart, setEventStart] = useState('');
  const [eventEnd, setEventEnd] = useState('');
  const [eventAttendees, setEventAttendees] = useState('');
  const [eventDescription, setEventDescription] = useState('');

  const [taskLists, setTaskLists] = useState<TaskListSummary[]>([]);
  const [taskListId, setTaskListId] = useState('');
  const [tasks, setTasks] = useState<GoogleTask[]>([]);
  const [taskTitle, setTaskTitle] = useState('');
  const [taskDue, setTaskDue] = useState('');
  const [taskNotes, setTaskNotes] = useState('');

  const [contactQuery, setContactQuery] = useState('');
  const [contacts, setContacts] = useState<ContactPerson[]>([]);
  const [contactName, setContactName] = useState('');
  const [contactEmail, setContactEmail] = useState('');
  const [contactPhone, setContactPhone] = useState('');

  const [briefing, setBriefing] = useState<DailyBriefing | null>(null);

  const readyServices = status.services.filter(
    (service) => service.runtimeAvailability === 'ready',
  );
  const waiting = useMemo(
    () =>
      jobs.some((job) =>
        ['queued', 'awaiting_approval', 'running', 'retry_waiting'].includes(job.status),
      ),
    [jobs],
  );

  useEffect(() => {
    if (!waiting) return;
    const timer = window.setInterval(() => {
      void refreshJobs();
    }, 5_000);
    return () => window.clearInterval(timer);
  }, [waiting]);

  async function refreshStatus(): Promise<void> {
    const result = await api.get<{ status: PersonalStatus }>('/api/personal/status');
    setStatus(result.status);
  }

  async function refreshJobs(): Promise<void> {
    try {
      const result = await api.get<{ jobs: JobRecord[] }>('/api/personal/jobs?limit=20');
      setJobs(result.jobs);
    } catch {
      // Keep the last confirmed job list visible.
    }
  }

  async function verify(): Promise<void> {
    if (pending) return;
    setPending('verify');
    setError(null);
    setMessage(null);
    try {
      const result = await api.post<{ result: { verified: number; details: string[] } }>(
        '/api/personal/verify',
        {},
      );
      setMessage(
        result.result.details.length > 0
          ? result.result.details.join(' ')
          : 'No personal service could be verified.',
      );
      await refreshStatus();
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'Verification could not run.');
    } finally {
      setPending(null);
    }
  }

  async function createJob(
    operation: string,
    input: Record<string, unknown>,
    label: string,
  ): Promise<void> {
    if (pending) return;
    setPending(label);
    setError(null);
    setMessage(null);
    try {
      const result = await api.post<{ job: JobRecord }>('/api/personal/jobs', {
        operation,
        input,
        idempotencyKey: `personal:${operation}:${crypto.randomUUID()}`,
      });
      setMessage(
        result.job.approvalRequired
          ? 'Created a durable job that is waiting for explicit owner approval in Recent operations.'
          : 'Created a durable job. Its provider state will be reported in Recent operations.',
      );
      await refreshJobs();
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'The operation could not be queued.');
    } finally {
      setPending(null);
    }
  }

  async function searchInbox(): Promise<void> {
    if (pending) return;
    setPending('search');
    setError(null);
    setMessage(null);
    try {
      const params = new URLSearchParams({
        query: inboxQuery.trim() || 'is:unread',
        maxResults: '15',
      });
      const result = await api.get<{ result: { messages: GmailMessage[] } }>(
        `/api/personal/gmail/search?${params.toString()}`,
      );
      setMessages(result.result.messages);
      setSelected(null);
      setMessage(`Gmail returned ${result.result.messages.length} message(s).`);
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'Gmail search failed.');
    } finally {
      setPending(null);
    }
  }

  function selectMessage(message: GmailMessage): void {
    setSelected(message);
    setDraftTo(message.headers.replyTo ?? message.headers.from ?? '');
    setDraftSubject(message.headers.subject ? `Re: ${message.headers.subject}` : 'Re:');
    setDraftThreadId(message.threadId);
    setDraftInReplyTo(message.headers.messageId ?? undefined);
    setDraftReferences(
      [message.headers.references, message.headers.messageId].filter(Boolean).join(' ') ||
        undefined,
    );
    setDraftBody('');
  }

  async function draft(kind: 'draft' | 'send'): Promise<void> {
    const input = {
      to: splitRecipients(draftTo),
      subject: draftSubject.trim(),
      body: draftBody,
      ...(draftThreadId ? { threadId: draftThreadId } : {}),
      ...(draftInReplyTo ? { inReplyTo: draftInReplyTo } : {}),
      ...(draftReferences ? { references: draftReferences } : {}),
    };
    await createJob(
      kind === 'draft' ? 'google.gmail.draft.create' : 'google.gmail.send',
      input,
      kind === 'draft' ? 'draft' : 'send',
    );
  }

  async function organise(action: string): Promise<void> {
    if (!selected) return;
    await createJob(
      'google.gmail.organise',
      { action, messageIds: [selected.id] },
      `gmail-${action}`,
    );
  }

  async function indexAttachment(attachmentId: string): Promise<void> {
    if (!selected) return;
    await createJob(
      'google.gmail.attachment.index',
      { messageId: selected.id, attachmentId },
      `index-${attachmentId}`,
    );
  }

  async function loadEvents(): Promise<void> {
    if (pending) return;
    setPending('events');
    setError(null);
    try {
      const start = new Date();
      const end = new Date(Date.now() + 7 * 86_400_000);
      const params = new URLSearchParams({
        timeMin: start.toISOString(),
        timeMax: end.toISOString(),
        timeZone: browserTimeZone(),
        maxResults: '50',
      });
      const result = await api.get<{ result: { events: CalendarEvent[] } }>(
        `/api/personal/calendar/events?${params.toString()}`,
      );
      setEvents(result.result.events);
      setMessage(
        `Calendar returned ${result.result.events.length} event(s) for the next seven days.`,
      );
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'Calendar could not be read.');
    } finally {
      setPending(null);
    }
  }

  async function createEvent(): Promise<void> {
    if (!eventStart || !eventEnd) {
      setError('A start and end time are required.');
      return;
    }
    await createJob(
      'google.calendar.event.create',
      {
        summary: eventTitle.trim(),
        start: { dateTime: new Date(eventStart).toISOString() },
        end: { dateTime: new Date(eventEnd).toISOString() },
        timeZone: browserTimeZone(),
        ...(eventDescription.trim() ? { description: eventDescription.trim() } : {}),
        ...(splitRecipients(eventAttendees).length
          ? { attendees: splitRecipients(eventAttendees).map((email) => ({ email })) }
          : {}),
      },
      'event-create',
    );
  }

  async function cancelEvent(event: CalendarEvent): Promise<void> {
    await createJob(
      'google.calendar.event.cancel',
      { eventId: event.id, calendarId: event.calendarId },
      `cancel-${event.id}`,
    );
  }

  async function loadTaskLists(): Promise<void> {
    if (pending) return;
    setPending('task-lists');
    setError(null);
    try {
      const result = await api.get<{ lists: TaskListSummary[] }>('/api/personal/tasks');
      setTaskLists(result.lists);
      const first = result.lists[0]?.id ?? '';
      setTaskListId((current) => current || first);
      setMessage(
        `Google Tasks returned ${result.lists.length} list(s). Choose a list and load its tasks.`,
      );
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'Task lists could not be read.');
    } finally {
      setPending(null);
    }
  }

  async function loadTasks(listId = taskListId): Promise<void> {
    if (!listId || pending) return;
    setPending('tasks');
    setError(null);
    try {
      const result = await api.get<{ result: { tasks: GoogleTask[] } }>(
        `/api/personal/tasks?taskListId=${encodeURIComponent(listId)}&showCompleted=true`,
      );
      setTasks(result.result.tasks);
      setTaskListId(listId);
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'Tasks could not be read.');
    } finally {
      setPending(null);
    }
  }

  async function createTask(): Promise<void> {
    await createJob(
      'google.tasks.create',
      {
        taskListId,
        title: taskTitle.trim(),
        ...(taskNotes.trim() ? { notes: taskNotes.trim() } : {}),
        ...(taskDue ? { due: new Date(taskDue).toISOString() } : {}),
      },
      'task-create',
    );
  }

  async function completeTask(task: GoogleTask): Promise<void> {
    await createJob(
      'google.tasks.complete',
      {
        taskListId: task.taskListId,
        taskId: task.id,
        completed: task.status !== 'completed',
      },
      `task-${task.id}`,
    );
  }

  async function searchContacts(): Promise<void> {
    if (pending) return;
    setPending('contacts');
    setError(null);
    try {
      const params = new URLSearchParams({ maxResults: '25' });
      if (contactQuery.trim()) params.set('query', contactQuery.trim());
      const result = await api.get<{ result: { contacts: ContactPerson[] } }>(
        `/api/personal/contacts?${params.toString()}`,
      );
      setContacts(result.result.contacts);
      setMessage(`Google Contacts returned ${result.result.contacts.length} contact(s).`);
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'Contacts could not be read.');
    } finally {
      setPending(null);
    }
  }

  async function createContact(): Promise<void> {
    await createJob(
      'google.contacts.create',
      {
        ...(contactName.trim() ? { displayName: contactName.trim() } : {}),
        ...(contactEmail.trim() ? { emails: [{ value: contactEmail.trim(), type: 'work' }] } : {}),
        ...(contactPhone.trim() ? { phones: [{ value: contactPhone.trim() }] } : {}),
      },
      'contact-create',
    );
  }

  async function loadBriefing(): Promise<void> {
    if (pending) return;
    setPending('briefing');
    setError(null);
    try {
      const result = await api.get<{ briefing: DailyBriefing }>(
        `/api/personal/briefing?timeZone=${encodeURIComponent(browserTimeZone())}`,
      );
      setBriefing(result.briefing);
      setMessage('Briefing assembled from the sources listed below.');
    } catch (caught) {
      setError(
        caught instanceof ApiError ? caught.message : 'The briefing could not be assembled.',
      );
    } finally {
      setPending(null);
    }
  }

  async function decide(job: JobRecord, action: 'approve' | 'reject'): Promise<void> {
    if (pending) return;
    setPending(job.id);
    setError(null);
    try {
      await api.post(`/api/jobs/${job.id}/actions`, {
        action,
        reason: action === 'reject' ? 'Owner declined the Google personal operation.' : undefined,
      });
      await refreshJobs();
      setMessage(action === 'approve' ? 'Approved. The job worker may now run it.' : 'Rejected.');
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'The decision could not be saved.');
    } finally {
      setPending(null);
    }
  }

  return (
    <section className="ae-card ae-personal" id="personal" aria-labelledby="personal-title">
      <div className="ae-personal__head">
        <div>
          <p className="ae-eyebrow">Personal workflow</p>
          <h2 className="ae-card__title" id="personal-title">
            Gmail, Calendar, Tasks & Contacts
          </h2>
          <p className="ae-card__body">
            Real provider operations, durable execution and exact approvals. Reading is not sending;
            a draft is not a sent email; a proposed event is not on the calendar.
          </p>
        </div>
        <button
          className="ae-button ae-button--sm"
          type="button"
          onClick={() => void verify()}
          disabled={pending !== null}
        >
          {pending === 'verify' ? 'Verifying…' : 'Verify personal services'}
        </button>
      </div>

      <ul className="ae-personal__services" aria-label="Personal service readiness">
        {status.services.map((service) => (
          <li key={service.id} className="ae-personal__service">
            <span>{service.name}</span>
            <span
              className={`ae-pill ae-pill--${service.runtimeAvailability === 'ready' ? 'positive' : 'warning'}`}
            >
              {service.verified ? 'Verified' : STATUS_LABELS[service.runtimeAvailability]}
            </span>
            <small>{service.detail}</small>
          </li>
        ))}
      </ul>

      {error ? <p className="ae-alert ae-alert--error">{error}</p> : null}
      {message ? <p className="ae-alert ae-alert--info">{message}</p> : null}

      <div className="ae-personal__actions">
        <button
          className="ae-button ae-button--sm ae-button--quiet"
          type="button"
          onClick={() => void loadBriefing()}
          disabled={pending !== null}
        >
          {pending === 'briefing' ? 'Assembling…' : "Today's briefing"}
        </button>
        <span className="ae-personal__hint">
          {readyServices.length} of {status.services.length} services ready
        </span>
      </div>

      {briefing ? (
        <div className="ae-personal__briefing">
          <h3>Briefing · {briefing.timeZone}</h3>
          <p>
            {briefing.calendar.events.length} event(s), {briefing.tasks.overdue.length} overdue
            task(s), {briefing.tasks.dueSoon.length} due soon,{' '}
            {briefing.email.unreadImportant.length} unread important message(s).
          </p>
          {briefing.unavailable.length ? (
            <p>Unavailable sources: {briefing.unavailable.join(', ')}.</p>
          ) : (
            <p>All briefing sources were available.</p>
          )}
        </div>
      ) : null}

      <details className="ae-personal__panel">
        <summary>Inbox search and drafts</summary>
        <form
          className="ae-personal__form"
          onSubmit={(event) => {
            event.preventDefault();
            void searchInbox();
          }}
        >
          <label className="ae-field">
            <span className="ae-field__label">Gmail query</span>
            <input
              className="ae-input"
              value={inboxQuery}
              onChange={(event) => setInboxQuery(event.target.value)}
              maxLength={1_000}
              placeholder="is:unread, from:, subject:"
            />
          </label>
          <button className="ae-button ae-button--sm" type="submit" disabled={pending !== null}>
            {pending === 'search' ? 'Searching…' : 'Search inbox'}
          </button>
        </form>

        {messages.length ? (
          <ul className="ae-personal__list">
            {messages.map((entry) => (
              <li key={entry.id}>
                <button
                  className="ae-personal__item"
                  type="button"
                  onClick={() => selectMessage(entry)}
                >
                  <strong>{entry.headers.subject ?? '(no subject)'}</strong>
                  <span>{entry.headers.from ?? 'Unknown sender'}</span>
                  <small>{localDateTime(entry.internalDate)}</small>
                </button>
              </li>
            ))}
          </ul>
        ) : null}

        {selected ? (
          <article className="ae-personal__message">
            <h3>{selected.headers.subject ?? '(no subject)'}</h3>
            <p className="ae-personal__meta">
              {selected.headers.from ?? 'Unknown sender'} · {localDateTime(selected.internalDate)}
            </p>
            <pre className="ae-personal__body">{selected.bodyText || selected.snippet}</pre>
            {selected.bodyTruncated ? <p>Message text was truncated at the safe limit.</p> : null}
            {selected.attachments.length ? (
              <ul className="ae-personal__list">
                {selected.attachments.map((attachment) => (
                  <li key={attachment.attachmentId} className="ae-personal__row">
                    <span>
                      {attachment.filename} · {attachment.mimeType}
                    </span>
                    <button
                      className="ae-button ae-button--sm ae-button--quiet"
                      type="button"
                      onClick={() => void indexAttachment(attachment.attachmentId)}
                      disabled={pending !== null}
                    >
                      Index attachment
                    </button>
                  </li>
                ))}
              </ul>
            ) : null}
            <div className="ae-personal__actions">
              <button
                className="ae-button ae-button--sm ae-button--quiet"
                type="button"
                onClick={() => void organise('mark_read')}
                disabled={pending !== null}
              >
                Mark read
              </button>
              <button
                className="ae-button ae-button--sm ae-button--quiet"
                type="button"
                onClick={() => void organise('archive')}
                disabled={pending !== null}
              >
                Archive
              </button>
            </div>
          </article>
        ) : null}

        <div className="ae-personal__compose">
          <h3>{draftThreadId ? 'Reply draft' : 'New draft'}</h3>
          <label className="ae-field">
            <span className="ae-field__label">To</span>
            <input
              className="ae-input"
              value={draftTo}
              onChange={(event) => setDraftTo(event.target.value)}
              maxLength={320}
              placeholder="one@example.com, two@example.com"
            />
          </label>
          <label className="ae-field">
            <span className="ae-field__label">Subject</span>
            <input
              className="ae-input"
              value={draftSubject}
              onChange={(event) => setDraftSubject(event.target.value)}
              maxLength={500}
            />
          </label>
          <label className="ae-field">
            <span className="ae-field__label">Body</span>
            <textarea
              className="ae-input"
              value={draftBody}
              onChange={(event) => setDraftBody(event.target.value)}
              maxLength={100_000}
              rows={7}
            />
          </label>
          <div className="ae-personal__actions">
            <button
              className="ae-button ae-button--sm"
              type="button"
              onClick={() => void draft('draft')}
              disabled={
                pending !== null || !draftTo.trim() || !draftSubject.trim() || !draftBody.trim()
              }
            >
              Create draft
            </button>
            <button
              className="ae-button ae-button--sm ae-button--quiet"
              type="button"
              onClick={() => void draft('send')}
              disabled={
                pending !== null || !draftTo.trim() || !draftSubject.trim() || !draftBody.trim()
              }
            >
              Prepare send (needs approval)
            </button>
          </div>
          <p className="ae-personal__hint">
            Sending is a separate durable job bound to the exact recipients, subject and body shown
            here. It does not run until you approve it.
          </p>
        </div>
      </details>

      <details className="ae-personal__panel">
        <summary>Calendar overview and approved events</summary>
        <div className="ae-personal__actions">
          <button
            className="ae-button ae-button--sm ae-button--quiet"
            type="button"
            onClick={() => void loadEvents()}
            disabled={pending !== null}
          >
            {pending === 'events' ? 'Reading…' : 'Next seven days'}
          </button>
          <span className="ae-personal__hint">Times use {browserTimeZone()}.</span>
        </div>
        {events.length ? (
          <ul className="ae-personal__list">
            {events.map((event) => (
              <li key={`${event.calendarId}:${event.id}`} className="ae-personal__row">
                <span>
                  <strong>{event.summary}</strong>
                  <small>
                    {localDateTime(event.start.dateTime ?? event.start.date)} ·{' '}
                    {event.attendees.length} attendee(s)
                  </small>
                </span>
                <button
                  className="ae-button ae-button--sm ae-button--quiet"
                  type="button"
                  onClick={() => void cancelEvent(event)}
                  disabled={pending !== null}
                >
                  Cancel (needs approval)
                </button>
              </li>
            ))}
          </ul>
        ) : null}
        <h3>New event</h3>
        <div className="ae-personal__form ae-personal__form--grid">
          <label className="ae-field">
            <span className="ae-field__label">Title</span>
            <input
              className="ae-input"
              value={eventTitle}
              onChange={(event) => setEventTitle(event.target.value)}
              maxLength={200}
            />
          </label>
          <label className="ae-field">
            <span className="ae-field__label">Start</span>
            <input
              className="ae-input"
              type="datetime-local"
              value={eventStart}
              onChange={(event) => setEventStart(event.target.value)}
            />
          </label>
          <label className="ae-field">
            <span className="ae-field__label">End</span>
            <input
              className="ae-input"
              type="datetime-local"
              value={eventEnd}
              onChange={(event) => setEventEnd(event.target.value)}
            />
          </label>
          <label className="ae-field">
            <span className="ae-field__label">Attendees (comma separated)</span>
            <input
              className="ae-input"
              value={eventAttendees}
              onChange={(event) => setEventAttendees(event.target.value)}
              maxLength={1_000}
            />
          </label>
          <label className="ae-field ae-field--wide">
            <span className="ae-field__label">Description</span>
            <textarea
              className="ae-input"
              value={eventDescription}
              onChange={(event) => setEventDescription(event.target.value)}
              maxLength={8_000}
              rows={4}
            />
          </label>
        </div>
        <button
          className="ae-button ae-button--sm"
          type="button"
          onClick={() => void createEvent()}
          disabled={pending !== null || !eventTitle.trim()}
        >
          Create event (needs approval)
        </button>
      </details>

      <details className="ae-personal__panel">
        <summary>Tasks</summary>
        <div className="ae-personal__actions">
          <button
            className="ae-button ae-button--sm ae-button--quiet"
            type="button"
            onClick={() => void loadTaskLists()}
            disabled={pending !== null}
          >
            {pending === 'task-lists' ? 'Reading…' : 'Load task lists'}
          </button>
          {taskLists.length ? (
            <>
              <label className="ae-field">
                <span className="ae-field__label">Task list</span>
                <select
                  className="ae-input"
                  value={taskListId}
                  onChange={(event) => setTaskListId(event.target.value)}
                >
                  {taskLists.map((list) => (
                    <option key={list.id} value={list.id}>
                      {list.title}
                    </option>
                  ))}
                </select>
              </label>
              <button
                className="ae-button ae-button--sm ae-button--quiet"
                type="button"
                onClick={() => void loadTasks()}
                disabled={pending !== null || !taskListId}
              >
                {pending === 'tasks' ? 'Loading…' : 'Load tasks'}
              </button>
            </>
          ) : null}
        </div>
        {tasks.length ? (
          <ul className="ae-personal__list">
            {tasks.map((task) => (
              <li key={task.id} className="ae-personal__row">
                <span>
                  <strong>{task.title}</strong>
                  <small>
                    {task.status} · {task.due ? localDateTime(task.due) : 'No due date'}
                  </small>
                </span>
                <button
                  className="ae-button ae-button--sm ae-button--quiet"
                  type="button"
                  onClick={() => void completeTask(task)}
                  disabled={pending !== null}
                >
                  {task.status === 'completed' ? 'Reopen' : 'Complete'}
                </button>
              </li>
            ))}
          </ul>
        ) : null}
        <h3>New task</h3>
        <div className="ae-personal__form ae-personal__form--grid">
          <label className="ae-field">
            <span className="ae-field__label">Title</span>
            <input
              className="ae-input"
              value={taskTitle}
              onChange={(event) => setTaskTitle(event.target.value)}
              maxLength={1_024}
            />
          </label>
          <label className="ae-field">
            <span className="ae-field__label">Due</span>
            <input
              className="ae-input"
              type="datetime-local"
              value={taskDue}
              onChange={(event) => setTaskDue(event.target.value)}
            />
          </label>
          <label className="ae-field ae-field--wide">
            <span className="ae-field__label">Notes</span>
            <textarea
              className="ae-input"
              value={taskNotes}
              onChange={(event) => setTaskNotes(event.target.value)}
              maxLength={20_000}
              rows={3}
            />
          </label>
        </div>
        <button
          className="ae-button ae-button--sm"
          type="button"
          onClick={() => void createTask()}
          disabled={pending !== null || !taskListId || !taskTitle.trim()}
        >
          Create task
        </button>
      </details>

      <details className="ae-personal__panel">
        <summary>Contacts</summary>
        <form
          className="ae-personal__form"
          onSubmit={(event) => {
            event.preventDefault();
            void searchContacts();
          }}
        >
          <label className="ae-field">
            <span className="ae-field__label">Contact search</span>
            <input
              className="ae-input"
              value={contactQuery}
              onChange={(event) => setContactQuery(event.target.value)}
              maxLength={500}
              placeholder="Name or email"
            />
          </label>
          <button className="ae-button ae-button--sm" type="submit" disabled={pending !== null}>
            {pending === 'contacts' ? 'Searching…' : 'Search contacts'}
          </button>
        </form>
        {contacts.length ? (
          <ul className="ae-personal__list">
            {contacts.map((contact) => (
              <li key={contact.resourceName} className="ae-personal__row">
                <span>
                  <strong>{contact.displayName ?? contact.resourceName}</strong>
                  <small>
                    {contact.emails.map((email) => email.value).join(', ') || 'No email'}
                    {contact.phones.length
                      ? ` · ${contact.phones.map((phone) => phone.value).join(', ')}`
                      : ''}
                  </small>
                </span>
              </li>
            ))}
          </ul>
        ) : null}
        <h3>New contact (needs approval)</h3>
        <div className="ae-personal__form ae-personal__form--grid">
          <label className="ae-field">
            <span className="ae-field__label">Name</span>
            <input
              className="ae-input"
              value={contactName}
              onChange={(event) => setContactName(event.target.value)}
              maxLength={300}
            />
          </label>
          <label className="ae-field">
            <span className="ae-field__label">Email</span>
            <input
              className="ae-input"
              value={contactEmail}
              onChange={(event) => setContactEmail(event.target.value)}
              maxLength={320}
            />
          </label>
          <label className="ae-field">
            <span className="ae-field__label">Phone</span>
            <input
              className="ae-input"
              value={contactPhone}
              onChange={(event) => setContactPhone(event.target.value)}
              maxLength={100}
            />
          </label>
        </div>
        <button
          className="ae-button ae-button--sm"
          type="button"
          onClick={() => void createContact()}
          disabled={pending !== null || (!contactName.trim() && !contactEmail.trim())}
        >
          Create contact (needs approval)
        </button>
      </details>

      <details className="ae-personal__panel" open>
        <summary>Recent operations and pending approvals</summary>
        {jobs.length ? (
          <ul className="ae-personal__list">
            {jobs.map((job) => (
              <li key={job.id} className="ae-personal__job">
                <div>
                  <strong>{job.title}</strong>
                  <small>
                    {JOB_STATUS_LABELS[job.status] ?? job.status} · {job.jobType}
                  </small>
                  <p>{jobDetail(job)}</p>
                  {jobLink(job) ? (
                    <a href={jobLink(job)!} target="_blank" rel="noreferrer">
                      Open provider resource
                    </a>
                  ) : null}
                </div>
                {job.status === 'awaiting_approval' && job.approvalStatus === 'pending' ? (
                  <div className="ae-personal__actions">
                    <button
                      className="ae-button ae-button--sm"
                      type="button"
                      onClick={() => void decide(job, 'approve')}
                      disabled={pending !== null}
                    >
                      Approve
                    </button>
                    <button
                      className="ae-button ae-button--sm ae-button--quiet"
                      type="button"
                      onClick={() => void decide(job, 'reject')}
                      disabled={pending !== null}
                    >
                      Reject
                    </button>
                  </div>
                ) : null}
              </li>
            ))}
          </ul>
        ) : (
          <p className="ae-card__body">No personal Google operations have been queued yet.</p>
        )}
      </details>
    </section>
  );
}
