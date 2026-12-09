import { describe, expect, it } from 'vitest';

import { createDocsAdapter } from '@/lib/modules/google-workspace/adapters/docs';
import { createDriveAdapter, buildDriveQuery } from '@/lib/modules/google-workspace/adapters/drive';
import { createFormsAdapter } from '@/lib/modules/google-workspace/adapters/forms';
import { createSheetsAdapter } from '@/lib/modules/google-workspace/adapters/sheets';
import { createSlidesAdapter } from '@/lib/modules/google-workspace/adapters/slides';
import type {
  WorkspaceRawResponse,
  WorkspaceRequest,
  WorkspaceTransport,
} from '@/lib/modules/google-workspace/transport';

function response(
  status: number,
  body: unknown,
  headers: Record<string, string> = {},
): WorkspaceRawResponse {
  const text = typeof body === 'string' ? body : JSON.stringify(body);
  return {
    status,
    ok: status >= 200 && status < 300,
    contentType: headers['content-type'] ?? 'application/json',
    header: (name) => headers[name.toLowerCase()] ?? null,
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

describe('Google Drive adapter', () => {
  it('builds escaped bounded queries and maps real file metadata', async () => {
    expect(
      buildDriveQuery({
        nameContains: "Owner's proposal",
        mimeType: 'application/pdf',
        folderId: 'folder-1',
        pageSize: 10,
      }),
    ).toContain("name contains 'Owner\\'s proposal'");
    const fake = transport(() =>
      response(200, {
        nextPageToken: 'next-1',
        files: [
          {
            id: 'file-1',
            name: 'Proposal.pdf',
            mimeType: 'application/pdf',
            size: '1200',
            parents: ['folder-1'],
            capabilities: { canEdit: true, canShare: false, canDownload: true },
            owners: [{ emailAddress: 'owner@example.com' }],
          },
        ],
      }),
    );
    const adapter = createDriveAdapter(fake);
    const result = await adapter.search('token', {
      nameContains: 'Proposal',
      pageSize: 5,
    });
    expect(result.nextPageToken).toBe('next-1');
    expect(result.files[0]).toMatchObject({
      id: 'file-1',
      name: 'Proposal.pdf',
      size: 1200,
      capabilities: { canEdit: true, canShare: false, canDownload: true },
    });
    expect(fake.calls[0]?.url).toContain('pageSize=5');
    expect(fake.calls[0]?.url).toContain('trashed+%3D+false');
  });

  it('refuses public sharing and allows user permissions', async () => {
    const fake = transport(() => response(200, { id: 'permission-1' }));
    const adapter = createDriveAdapter(fake);
    await expect(
      adapter.share('token', {
        fileId: 'file-1',
        role: 'writer',
        type: 'user',
      }),
    ).rejects.toThrow('sharing target address is required');
    const result = await adapter.share('token', {
      fileId: 'file-1',
      role: 'reader',
      type: 'user',
      emailAddress: 'reviewer@example.com',
    });
    expect(result.permissionId).toBe('permission-1');
    const body = JSON.parse(String(fake.calls[0]?.body)) as Record<string, unknown>;
    expect(body).toMatchObject({
      role: 'reader',
      type: 'user',
      emailAddress: 'reviewer@example.com',
    });
  });
});

describe('Google Docs adapter', () => {
  it('creates, appends and reads actual provider text', async () => {
    const state = {
      text: 'Initial body\n',
      revision: 1,
    };
    const fake = transport((request) => {
      if (request.method === 'POST' && request.url.endsWith('/documents')) {
        return response(200, {
          documentId: 'doc-1',
          title: 'Funding proposal',
          revisionId: 'r1',
          body: { content: [{ endIndex: state.text.length + 1 }] },
        });
      }
      if (request.method === 'GET' && request.url.includes('/documents/doc-1')) {
        return response(200, {
          documentId: 'doc-1',
          title: 'Funding proposal',
          revisionId: `r${state.revision}`,
          body: {
            content: [
              {
                endIndex: state.text.length + 1,
                paragraph: { elements: [{ textRun: { content: state.text } }] },
              },
            ],
          },
        });
      }
      if (request.method === 'POST' && request.url.includes(':batchUpdate')) {
        const body = JSON.parse(String(request.body)) as {
          requests: { insertText?: { text?: string } }[];
        };
        state.text += body.requests[0]?.insertText?.text ?? '';
        state.revision += 1;
        return response(200, { documentId: 'doc-1' });
      }
      return response(404, { error: { message: 'not found' } });
    });
    const adapter = createDocsAdapter(fake);
    const created = await adapter.create('token', { title: 'Funding proposal' });
    expect(created.documentUrl).toBe('https://docs.google.com/document/d/doc-1/edit');
    const appended = await adapter.appendSection('token', 'doc-1', {
      heading: 'Budget',
      text: 'Requested: NGN 2,000,000',
    });
    expect(appended.text).toContain('Budget');
    expect(appended.text).toContain('NGN 2,000,000');
    expect(fake.calls.some((call) => call.url.includes(':batchUpdate'))).toBe(true);
  });
});

describe('Google Sheets adapter', () => {
  it('reads formulas and calculated values separately and writes user-entered values', async () => {
    const fake = transport((request) => {
      if (request.method === 'GET' && request.url.includes('?includeGridData=false')) {
        return response(200, {
          spreadsheetId: 'sheet-1',
          spreadsheetUrl: 'https://docs.google.com/spreadsheets/d/sheet-1/edit',
          properties: { title: 'Budget' },
          sheets: [
            {
              properties: {
                sheetId: 0,
                title: 'Sheet1',
                index: 0,
                gridProperties: { rowCount: 100, columnCount: 10 },
              },
            },
          ],
        });
      }
      if (request.method === 'GET' && request.url.includes('valueRenderOption=FORMULA')) {
        return response(200, {
          range: 'Sheet1!A1:B2',
          majorDimension: 'ROWS',
          values: [
            ['Item', 'Amount'],
            ['Total', '=SUM(B2:B2)'],
          ],
        });
      }
      if (request.method === 'GET' && request.url.includes('valueRenderOption=UNFORMATTED_VALUE')) {
        return response(200, {
          range: 'Sheet1!A1:B2',
          majorDimension: 'ROWS',
          values: [
            ['Item', 'Amount'],
            ['Total', '250'],
          ],
        });
      }
      if (request.method === 'PUT') {
        return response(200, { updates: { updatedRange: 'Sheet1!A1', updatedCells: 2 } });
      }
      return response(404, { error: { message: 'not found' } });
    });
    const adapter = createSheetsAdapter(fake);
    const values = await adapter.read('token', 'sheet-1', 'Sheet1!A1:B2');
    expect(values.formulas?.[1]?.[1]).toBe('=SUM(B2:B2)');
    expect(values.calculated?.[1]?.[1]).toBe('250');
    const written = await adapter.write('token', {
      spreadsheetId: 'sheet-1',
      range: 'Sheet1!A1:B1',
      values: [
        ['Item', 'Amount'],
        ['Funding', 250000],
      ],
    });
    expect(written.updatedCells).toBe(2);
    const put = fake.calls.find((call) => call.method === 'PUT');
    expect(JSON.parse(String(put?.body))).toMatchObject({
      values: [
        ['Item', 'Amount'],
        ['Funding', 250000],
      ],
    });
  });
});

describe('Google Slides adapter', () => {
  it('creates an outline and writes title and body placeholders', async () => {
    const slides: {
      objectId: string;
      pageElements: {
        objectId: string;
        shape: {
          placeholder: { type: string };
          text?: { textElements: { textRun: { content: string } }[] };
        };
      }[];
    }[] = [
      {
        objectId: 'slide-0',
        pageElements: [
          {
            objectId: 'title-0',
            shape: { placeholder: { type: 'TITLE' }, text: { textElements: [] } },
          },
          {
            objectId: 'subtitle-0',
            shape: { placeholder: { type: 'SUBTITLE' }, text: { textElements: [] } },
          },
        ],
      },
    ];
    const texts = new Map<string, string>();
    const fake = transport((request) => {
      if (request.method === 'POST' && request.url.endsWith('/presentations')) {
        return response(200, {
          presentationId: 'pres-1',
          title: 'Deck',
          revisionId: 'r1',
          slides: [],
        });
      }
      if (request.method === 'GET' && request.url.includes('/presentations/pres-1')) {
        return response(200, {
          presentationId: 'pres-1',
          title: 'Deck',
          revisionId: 'r2',
          slides: slides.map((slide) => ({
            ...slide,
            pageElements: slide.pageElements.map((element) => ({
              ...element,
              shape: {
                ...element.shape,
                ...(texts.has(element.objectId)
                  ? {
                      text: {
                        textElements: [{ textRun: { content: texts.get(element.objectId) } }],
                      },
                    }
                  : {}),
              },
            })),
          })),
        });
      }
      if (request.method === 'POST' && request.url.includes(':batchUpdate')) {
        const body = JSON.parse(String(request.body)) as {
          requests: {
            createSlide?: unknown;
            insertText?: { objectId: string; text: string };
          }[];
        };
        for (const requestEntry of body.requests) {
          if (requestEntry.createSlide) {
            const index = slides.length;
            slides.push({
              objectId: `slide-${index}`,
              pageElements: [
                {
                  objectId: `title-${index}`,
                  shape: { placeholder: { type: 'TITLE' }, text: { textElements: [] } },
                },
                {
                  objectId: `body-${index}`,
                  shape: { placeholder: { type: 'BODY' }, text: { textElements: [] } },
                },
              ],
            });
          }
          if (requestEntry.insertText) {
            texts.set(requestEntry.insertText.objectId, requestEntry.insertText.text);
          }
        }
        return response(200, { presentationId: 'pres-1' });
      }
      return response(404, { error: { message: 'not found' } });
    });
    const adapter = createSlidesAdapter(fake);
    const result = await adapter.createOutline('token', {
      title: 'Deck',
      subtitle: 'Owner update',
      slides: [
        { title: 'Opening', bullets: ['First point'] },
        { title: 'Next', bullets: ['Second point'] },
      ],
    });
    expect(result.slideCount).toBe(2);
    expect(texts.get('title-0')).toBe('Opening');
    expect(texts.get('subtitle-0')).toBe('Owner update');
    expect(texts.get('title-1')).toBe('Next');
    expect(texts.get('body-1')).toContain('Second point');
  });
});

describe('Google Forms adapter', () => {
  it('creates supported questions and summarises responses without respondent identity', async () => {
    const items: {
      itemId: string;
      title: string;
      questionItem: { question: Record<string, unknown> };
    }[] = [];
    const fake = transport((request) => {
      if (request.method === 'POST' && request.url.endsWith('/forms')) {
        return response(200, {
          formId: 'form-1',
          info: { title: 'Application', documentTitle: 'Application' },
          responderUri: 'https://docs.google.com/forms/d/form-1/viewform',
          revisionId: 'r1',
          items: [],
        });
      }
      if (request.method === 'GET' && request.url.includes('/forms/form-1/responses')) {
        return response(200, {
          responses: [
            {
              responseId: 'resp-1',
              lastSubmittedTime: '2026-12-01T10:00:00Z',
              answers: {
                q1: { questionId: 'q1', textAnswers: { answers: [{ value: 'Ada' }] } },
              },
            },
            {
              responseId: 'resp-2',
              lastSubmittedTime: '2026-12-02T10:00:00Z',
              answers: {
                q1: { questionId: 'q1', textAnswers: { answers: [{ value: 'Ada' }] } },
              },
            },
          ],
        });
      }
      if (request.method === 'GET' && request.url.includes('/forms/form-1')) {
        return response(200, {
          formId: 'form-1',
          info: { title: 'Application', documentTitle: 'Application' },
          responderUri: 'https://docs.google.com/forms/d/form-1/viewform',
          revisionId: 'r2',
          items,
        });
      }
      if (request.method === 'POST' && request.url.includes(':batchUpdate')) {
        const body = JSON.parse(String(request.body)) as {
          requests: {
            createItem?: {
              item: { title: string; questionItem: { question: Record<string, unknown> } };
            };
          }[];
        };
        for (const entry of body.requests) {
          if (entry.createItem) {
            items.push({
              itemId: `q${items.length + 1}`,
              title: entry.createItem.item.title,
              questionItem: entry.createItem.item.questionItem,
            });
          }
        }
        return response(200, { form: { formId: 'form-1' }, revisionId: 'r2' });
      }
      return response(404, { error: { message: 'not found' } });
    });
    const adapter = createFormsAdapter(fake);
    const form = await adapter.create('token', {
      title: 'Application',
      questions: [
        { title: 'Your name', type: 'short_answer', required: true },
        { title: 'Focus', type: 'multiple_choice', options: ['Funding', 'Research'] },
      ],
    });
    expect(form.itemCount).toBe(2);
    expect(items[0]?.questionItem.question).toMatchObject({ required: true });
    expect(items[1]?.questionItem.question).toMatchObject({
      choiceQuestion: { type: 'RADIO', options: [{ value: 'Funding' }, { value: 'Research' }] },
    });
    const responses = await adapter.responses('token', 'form-1');
    expect(responses.count).toBe(2);
    expect(responses.responses[0]?.answers[0]?.questionTitle).toBe('Your name');
    expect(JSON.stringify(responses)).not.toContain('@');
  });
});
