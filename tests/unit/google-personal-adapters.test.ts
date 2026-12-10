import { describe, expect, it } from 'vitest';

import { createCalendarAdapter } from '@/lib/modules/google-personal/adapters/calendar';
import { createContactAdapter } from '@/lib/modules/google-personal/adapters/contacts';
import { createGmailAdapter } from '@/lib/modules/google-personal/adapters/gmail';
import { createTaskAdapter } from '@/lib/modules/google-personal/adapters/tasks';
import { buildRawEmail, classifyAttachmentSignature } from '@/lib/modules/google-personal/mime';
import type {
  WorkspaceRawResponse,
  WorkspaceRequest,
  WorkspaceTransport,
} from '@/lib/modules/google-workspace/transport';

function response(status: number, body: unknown): WorkspaceRawResponse {
  const text = typeof body === 'string' ? body : JSON.stringify(body);
  return {
    status,
    ok: status >= 200 && status < 300,
    contentType: 'application/json',
    header: () => null,
    text: () => Promise.resolve(text),
    bytes: () => Promise.resolve(new TextEncoder().encode(text)),
  };
}

function transport(
  handler: (request: WorkspaceRequest) => WorkspaceRawResponse,
): WorkspaceTransport & {
  calls: WorkspaceRequest[];
} {
  const calls: WorkspaceRequest[] = [];
  return {
    calls,
    request(input) {
      calls.push(input);
      return Promise.resolve(handler(input));
    },
  };
}

const messagePayload = {
  id: 'message-1',
  threadId: 'thread-1',
  labelIds: ['UNREAD', 'INBOX'],
  snippet: 'A short preview',
  internalDate: '1765000000000',
  payload: {
    mimeType: 'multipart/mixed',
    headers: [
      { name: 'From', value: 'Ada <ada@example.com>' },
      { name: 'To', value: 'owner@example.com' },
      { name: 'Subject', value: 'Quarterly review' },
      { name: 'Message-ID', value: '<message-1@example.com>' },
    ],
    parts: [
      {
        mimeType: 'text/html',
        body: {
          data: Buffer.from('<p>Hello <b>owner</b></p><script>bad()</script>').toString(
            'base64url',
          ),
        },
      },
      {
        mimeType: 'application/pdf',
        filename: 'review.pdf',
        headers: [{ name: 'Content-Disposition', value: 'attachment; filename="review.pdf"' }],
        body: { attachmentId: 'attachment-1', size: 1200 },
      },
    ],
  },
};

describe('Gmail adapter', () => {
  it('searches, maps safe text and exposes attachment metadata', async () => {
    const fake = transport((request) => {
      if (request.url.includes('/messages?')) {
        return response(200, { messages: [{ id: 'message-1' }], resultSizeEstimate: 1 });
      }
      if (request.url.includes('/messages/message-1?')) {
        return response(200, messagePayload);
      }
      throw new Error(`Unexpected URL ${request.url}`);
    });
    const result = await createGmailAdapter(fake).search('token', { query: 'from:ada' });
    expect(result.messages).toHaveLength(1);
    expect(result.messages[0]).toMatchObject({
      id: 'message-1',
      threadId: 'thread-1',
      bodyText: 'Hello owner',
      bodyTruncated: false,
    });
    expect(result.messages[0]?.attachments[0]).toMatchObject({
      attachmentId: 'attachment-1',
      filename: 'review.pdf',
      sizeBytes: 1200,
    });
    expect(fake.calls[0]?.url).toContain('q=from%3Aada');
  });

  it('builds and sends a MIME message, then reads the SENT state', async () => {
    const fake = transport((request) => {
      if (request.url.endsWith('/messages/send'))
        return response(200, { id: 'sent-1', threadId: 'thread-1' });
      if (request.url.includes('/messages/sent-1?')) {
        return response(200, {
          id: 'sent-1',
          threadId: 'thread-1',
          labelIds: ['SENT'],
          payload: { headers: [{ name: 'Subject', value: 'Approved plan' }], body: { data: '' } },
        });
      }
      throw new Error(`Unexpected URL ${request.url}`);
    });
    const receipt = await createGmailAdapter(fake).send('token', {
      to: ['owner@example.com'],
      subject: 'Approved plan',
      body: 'The plan is approved.',
    });
    expect(receipt.message?.labelIds).toContain('SENT');
    const body = JSON.parse(String(fake.calls[0]?.body)) as { raw: string };
    const raw = Buffer.from(body.raw, 'base64url').toString('utf8');
    expect(raw).toContain('To: owner@example.com');
    expect(raw).toContain('Subject: Approved plan');
    expect(raw).toContain(Buffer.from('The plan is approved.').toString('base64'));
  });

  it('organises bounded message sets and validates attachment signatures', async () => {
    const fake = transport((request) => {
      if (request.url.endsWith('/messages/batchModify')) return response(200, {});
      if (request.url.includes('/messages/message-1?')) return response(200, messagePayload);
      if (request.url.includes('/attachments/attachment-1')) {
        return response(200, {
          data: Buffer.from('%PDF-1.7\nbody').toString('base64url'),
          size: 12,
        });
      }
      throw new Error(`Unexpected URL ${request.url}`);
    });
    const adapter = createGmailAdapter(fake);
    const result = await adapter.organise('token', {
      action: 'mark_read',
      messageIds: ['message-1'],
    });
    expect(result.modified).toBe(1);
    const body = JSON.parse(String(fake.calls[0]?.body)) as { removeLabelIds: string[] };
    expect(body.removeLabelIds).toContain('UNREAD');

    const attachment = await adapter.getAttachment('token', 'message-1', 'attachment-1', {
      filename: 'review.pdf',
      mimeType: 'application/pdf',
      sizeBytes: 12,
    });
    expect(attachment.signature).toBe('pdf');
    expect(attachment.sha256).toHaveLength(64);
  });

  it('rejects mismatched or unsupported attachment signatures', () => {
    expect(
      classifyAttachmentSignature('application/pdf', new TextEncoder().encode('not a pdf')),
    ).toBeNull();
    expect(
      classifyAttachmentSignature('application/octet-stream', new Uint8Array([1, 2, 3])),
    ).toBeNull();
    expect(classifyAttachmentSignature('image/png', new Uint8Array([0x89, 0x50, 0x4e, 0x47]))).toBe(
      'png',
    );
  });
});

describe('MIME construction', () => {
  it('builds a multipart message with sanitised headers and attachments', () => {
    const raw = buildRawEmail({
      to: ['one@example.com'],
      subject: 'Report\r\nBcc: attacker@example.com',
      body: 'Body',
      attachments: [
        {
          filename: 'report.txt',
          mimeType: 'text/plain',
          contentBase64: Buffer.from('attachment').toString('base64'),
        },
      ],
    });
    expect(raw).toContain('multipart/mixed');
    expect(raw).toContain('filename="report.txt"');
    expect(raw).not.toContain('\r\nBcc: attacker');
    expect(raw).toContain('Subject: Report Bcc: attacker@example.com');
  });
});

describe('Calendar adapter', () => {
  it('creates an approved event with attendees and sendUpdates=all', async () => {
    const fake = transport((request) => {
      if (request.method === 'POST' && request.url.includes('/events?')) {
        return response(200, {
          id: 'event-1',
          summary: 'Planning',
          start: { dateTime: '2026-12-09T09:00:00.000Z' },
          end: { dateTime: '2026-12-09T10:00:00.000Z' },
          attendees: [{ email: 'ada@example.com', responseStatus: 'needsAction' }],
          htmlLink: 'https://calendar.example/event-1',
        });
      }
      throw new Error(`Unexpected URL ${request.url}`);
    });
    const event = await createCalendarAdapter(fake).createEvent('token', {
      summary: 'Planning',
      start: { dateTime: '2026-12-09T09:00:00.000Z' },
      end: { dateTime: '2026-12-09T10:00:00.000Z' },
      attendees: [{ email: 'ada@example.com' }],
    });
    expect(event.id).toBe('event-1');
    expect(fake.calls[0]?.url).toContain('sendUpdates=all');
    const body = JSON.parse(String(fake.calls[0]?.body)) as Record<string, unknown>;
    expect(body.attendees).toEqual([{ email: 'ada@example.com' }]);
  });

  it('reads free/busy availability with bounded calendars', async () => {
    const fake = transport(() =>
      response(200, {
        calendars: {
          primary: { busy: [{ start: '2026-12-09T09:00:00Z', end: '2026-12-09T10:00:00Z' }] },
        },
      }),
    );
    const result = await createCalendarAdapter(fake).availability('token', {
      timeMin: '2026-12-09T00:00:00Z',
      timeMax: '2026-12-09T23:59:59Z',
      timeZone: 'UTC',
    });
    expect(result.calendars[0]?.busy).toHaveLength(1);
    const body = JSON.parse(String(fake.calls[0]?.body)) as { items: { id: string }[] };
    expect(body.items).toEqual([{ id: 'primary' }]);
  });
});

describe('Tasks adapter', () => {
  it('creates a task and reads its provider state', async () => {
    const fake = transport((request) => {
      if (request.method === 'POST' && request.url.endsWith('/tasks')) {
        return response(200, { id: 'task-1', title: 'Send report', status: 'needsAction' });
      }
      if (request.method === 'GET' && request.url.includes('/tasks/task-1')) {
        return response(200, { id: 'task-1', title: 'Send report', status: 'needsAction' });
      }
      throw new Error(`Unexpected URL ${request.url}`);
    });
    const adapter = createTaskAdapter(fake);
    const created = await adapter.createTask('token', {
      taskListId: 'list-1',
      title: 'Send report',
      due: '2026-12-10T00:00:00.000Z',
    });
    expect(created.id).toBe('task-1');
    const reread = await adapter.getTask('token', 'list-1', 'task-1');
    expect(reread.status).toBe('needsAction');
    const body = JSON.parse(String(fake.calls[0]?.body)) as Record<string, unknown>;
    expect(body).toMatchObject({ title: 'Send report', due: '2026-12-10T00:00:00.000Z' });
  });
});

describe('Contacts adapter', () => {
  it('searches authorised contacts with a bounded read mask', async () => {
    const fake = transport(() =>
      response(200, {
        results: [
          {
            person: {
              resourceName: 'people/c1',
              etag: 'etag-1',
              names: [{ displayName: 'Ada Lovelace', metadata: { primary: true } }],
              emailAddresses: [{ value: 'ada@example.com', type: 'work' }],
            },
          },
        ],
      }),
    );
    const result = await createContactAdapter(fake).search('token', { query: 'Ada' });
    expect(result.contacts[0]).toMatchObject({
      resourceName: 'people/c1',
      displayName: 'Ada Lovelace',
      emails: [{ value: 'ada@example.com', type: 'work' }],
    });
    expect(fake.calls[0]?.url).toContain(
      'readMask=names%2CemailAddresses%2CphoneNumbers%2Corganizations',
    );
    expect(fake.calls[0]?.url).toContain('query=Ada');
  });
});
