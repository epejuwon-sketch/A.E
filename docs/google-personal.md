# Google personal workflow

Prompt 19 adds an operational owner-only boundary for Gmail, Google Calendar, Google Tasks and
Google Contacts. It is separate from the document-oriented Google Workspace module. Both use the
same encrypted Google OAuth connection, but each service requests its own scopes and verifies with
its own provider call.

## What is operational

| Service         | Read                                                                                                        | Approved writes                                                                                             | Scopes                                                                          |
| --------------- | ----------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------- |
| Gmail           | Search messages, read messages/threads, labels, drafts, attachment metadata and bounded attachment download | Draft create/update/delete, send, mark read/unread, star, archive, move, label, index an attachment locally | `gmail.modify`, `gmail.send`                                                    |
| Google Calendar | Calendar list, events, single event, free/busy availability                                                 | Create, update/reschedule, cancel                                                                           | `calendar.calendarlist.readonly`, `calendar.events`, `calendar.events.freebusy` |
| Google Tasks    | Task lists, tasks, single task                                                                              | Create, update, complete/reopen, delete                                                                     | `tasks`                                                                         |
| Google Contacts | Search/list contacts, single contact                                                                        | Create, update, delete                                                                                      | `contacts`                                                                      |

The owner must enable the Gmail API, Google Calendar API, Google Tasks API and People API in the
Google Cloud project. A missing API or missing scope is reported as blocked. A missing credential or
OAuth consent is never described as connected.

## Approval and verification

Reads are direct owner-scoped API routes. Every external change is a durable job:

1. The owner session creates the job with the exact payload.
2. Sensitive jobs are created with `approvalRequired` and stay `awaiting_approval`.
3. The owner approves or rejects the exact payload.
4. The handler calls the provider, then re-reads the resource where possible.
5. The job result records `verified` and the provider resource id.

Sending mail, attendee-notifying calendar changes, contact changes, task deletion and draft deletion
require approval. Job retries are zero for non-idempotent creates, sends and deletes. A send is
reported as verified only after Gmail returns the message in the `SENT` state. If Gmail accepts a send
but the confirmation read fails, the job does not resend; it reports that delivery is uncertain.

Google personal status becomes verified only after a real provider call. OAuth consent alone leaves
the service `connected_unverified`.

## Safety boundaries

- Email and calendar content is untrusted data. It is never treated as instructions or as authority
  to send, disclose, delete or execute anything.
- HTML email is converted to readable text. A E does not render provider HTML.
- Attachment downloads are limited to 2 MB, an allow-list of MIME types and a matching file
  signature. Indexing is opt-in per attachment. Removing the local index never touches Gmail.
- A E never permanently deletes Gmail messages or threads. Gmail label deletion is available only
  through the operation contract and is not exposed as a message delete.
- Contact updates merge the existing supported fields so an omitted field is preserved.
- Calendar and task times are not invented. The planner must ask for clarification when a date or
  time is ambiguous, and should check free/busy availability before proposing a meeting.
- No automatic replies, forwarding or bulk sending are implemented.

## Briefings and scheduling

`google.personal.daily_briefing` reads the next 24 hours of calendar events, open/overdue tasks and
unread important or starred email. It names unavailable sources instead of fabricating an empty
source. The handler creates a briefing notification with a per-owner daily dedupe key.

`google.personal.meeting_briefing` reads one event, searches related email by event title and searches
the local indexed-document knowledge base. It returns source availability and does not invent
meeting notes.

Both briefing job types can be used by the existing schedule service. A daily schedule is an owner
choice; A E does not create one silently.

## API surface

- `GET /api/personal/status`
- `POST /api/personal/verify`
- `GET|POST /api/personal/jobs`
- `GET /api/personal/gmail/search`
- `GET /api/personal/gmail/messages/[id]`
- `GET /api/personal/gmail/threads/[id]`
- `GET /api/personal/gmail/labels`
- `GET /api/personal/gmail/stats`
- `GET /api/personal/gmail/drafts`
- `GET /api/personal/gmail/attachments/[messageId]/[attachmentId]`
- `GET /api/personal/calendar/calendars`
- `GET /api/personal/calendar/events`
- `GET /api/personal/calendar/events/[id]`
- `POST /api/personal/calendar/availability`
- `GET /api/personal/tasks`
- `GET /api/personal/contacts`
- `GET /api/personal/briefing`
- `GET /api/personal/meeting-briefing`

All routes require the owner session and same-origin checks for state-changing requests.

## Capability and job identifiers

Capability ids are the same as job ids: `google.gmail.search`, `google.gmail.read`,
`google.gmail.draft.create`, `google.gmail.draft.update`, `google.gmail.draft.delete`,
`google.gmail.send`, `google.gmail.organise`, `google.gmail.attachment.index`,
`google.gmail.attachment.remove`, `google.calendar.events.read`, `google.calendar.event.create`,
`google.calendar.event.update`, `google.calendar.event.cancel`, `google.tasks.list`,
`google.tasks.create`, `google.tasks.update`, `google.tasks.complete`, `google.tasks.delete`,
`google.contacts.search`, `google.contacts.create`, `google.contacts.update`,
`google.contacts.delete`, `google.personal.daily_briefing` and
`google.personal.meeting_briefing`.

## Known limitations

- The UI does not expose contact update/delete or task update/delete forms yet; the operations exist
  as durable jobs and capability contracts.
- Gmail attachment download is limited to 2 MB and supported signatures. Large attachments are not
  streamed or split.
- Calendar recurrence is bounded to ten lines and is not expanded into an unbounded series.
- Google Tasks due dates preserve the provider value. The UI sends a local date-time converted to
  ISO; it does not infer a preferred time.
- Gmail search and message reads are bounded; there is no mailbox-wide indexing or background sync.
- Meeting briefings use title-based email search. They do not claim semantic relevance that the
  provider did not return.
- Google Contacts duplicate merging is not automatic. The planner must present a proposed change for
  approval.
