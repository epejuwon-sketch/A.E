import { ValidationError } from '@/lib/platform/errors';

import { googleJsonBody, requestGoogleJson, type WorkspaceTransport } from '../transport';
import type { DocUpdateRequest, GoogleDoc } from '../types';

const SERVICE_ID = 'google-docs';
const DOCS_API = 'https://docs.googleapis.com/v1';

interface TextRun {
  content?: string;
}

interface ParagraphElement {
  textRun?: TextRun;
}

interface Paragraph {
  elements?: ParagraphElement[];
}

interface StructuralElement {
  endIndex?: number;
  paragraph?: Paragraph;
  table?: {
    tableRows?: {
      tableCells?: {
        content?: StructuralElement[];
      }[];
    }[];
  };
}

interface DocumentPayload {
  documentId?: string;
  title?: string;
  revisionId?: string;
  body?: { content?: StructuralElement[] };
}

interface BatchUpdatePayload {
  documentId?: string;
  replies?: unknown[];
  writeControl?: { requiredRevisionId?: string };
}

function extractStructuralText(elements: readonly StructuralElement[] | undefined): string {
  if (!elements) return '';
  const parts: string[] = [];
  for (const element of elements) {
    if (element.paragraph) {
      for (const paragraphElement of element.paragraph.elements ?? []) {
        if (paragraphElement.textRun?.content) parts.push(paragraphElement.textRun.content);
      }
    }
    if (element.table) {
      for (const row of element.table.tableRows ?? []) {
        for (const cell of row.tableCells ?? []) {
          parts.push(extractStructuralText(cell.content));
        }
      }
    }
  }
  return parts.join('');
}

function documentUrl(documentId: string): string {
  return `https://docs.google.com/document/d/${encodeURIComponent(documentId)}/edit`;
}

function readDocument(payload: DocumentPayload): GoogleDoc {
  if (!payload.documentId) {
    throw new ValidationError('Google Docs returned no document identifier.');
  }
  const text = extractStructuralText(payload.body?.content);
  return {
    documentId: payload.documentId,
    title: payload.title ?? 'Untitled document',
    revisionId: payload.revisionId ?? null,
    text,
    documentUrl: documentUrl(payload.documentId),
  };
}

function endIndexForAppend(payload: DocumentPayload): number {
  const elements = payload.body?.content ?? [];
  const last = elements.at(-1);
  return Math.max(1, (last?.endIndex ?? 2) - 1);
}

function batchRequests(
  payload: DocumentPayload,
  updates: readonly DocUpdateRequest[],
): Record<string, unknown>[] {
  const requests: Record<string, unknown>[] = [];
  const appendIndex = endIndexForAppend(payload);
  for (const update of updates) {
    if (update.type === 'appendText') {
      requests.push({
        insertText: { location: { index: appendIndex }, text: update.text },
      });
    } else if (update.type === 'insertText') {
      requests.push({
        insertText: {
          location: { index: Math.max(1, update.index ?? appendIndex) },
          text: update.text,
        },
      });
    } else if (update.type === 'replaceText') {
      requests.push({
        replaceAllText: {
          containsText: { text: update.find, matchCase: update.matchCase === true },
          replaceText: update.replace,
        },
      });
    } else if (update.type === 'format') {
      const fields: string[] = [];
      const textStyle: Record<string, unknown> = {};
      if (update.format.bold !== undefined) {
        fields.push('bold');
        textStyle.bold = update.format.bold;
      }
      if (update.format.italic !== undefined) {
        fields.push('italic');
        textStyle.italic = update.format.italic;
      }
      if (update.format.underline !== undefined) {
        fields.push('underline');
        textStyle.underline = update.format.underline;
      }
      if (update.format.fontSizePt !== undefined) {
        fields.push('fontSize');
        textStyle.fontSize = { magnitude: update.format.fontSizePt, unit: 'PT' };
      }
      if (update.format.foregroundColor) {
        if (!/^#[0-9a-fA-F]{6}$/.test(update.format.foregroundColor)) {
          throw new ValidationError('The document text colour must be a six-digit hex value.');
        }
        fields.push('foregroundColor');
        const color = update.format.foregroundColor;
        textStyle.foregroundColor = {
          color: {
            rgbColor: {
              red: parseInt(color.slice(1, 3), 16) / 255,
              green: parseInt(color.slice(3, 5), 16) / 255,
              blue: parseInt(color.slice(5, 7), 16) / 255,
            },
          },
        };
      }
      if (fields.length > 0) {
        requests.push({
          updateTextStyle: {
            range: update.range,
            textStyle,
            fields: fields.join(','),
          },
        });
      }
      if (update.format.namedStyle) {
        requests.push({
          updateParagraphStyle: {
            range: update.range,
            paragraphStyle: { namedStyleType: update.format.namedStyle },
            fields: 'namedStyleType',
          },
        });
      }
    } else if (update.type === 'createList') {
      requests.push({
        createParagraphBullets: {
          range: update.range,
          bulletPreset: 'BULLET_DISC_CIRCLE_SQUARE',
        },
      });
    } else if (update.type === 'insertTable') {
      requests.push({
        insertTable: {
          rows: update.rows,
          columns: update.columns,
          location: { index: Math.max(1, update.index ?? appendIndex) },
        },
      });
    }
  }
  return requests;
}

export interface DocsAdapter {
  create(accessToken: string, input: { title: string }): Promise<GoogleDoc>;
  read(accessToken: string, documentId: string): Promise<GoogleDoc>;
  update(
    accessToken: string,
    documentId: string,
    updates: readonly DocUpdateRequest[],
  ): Promise<GoogleDoc>;
  appendSection(
    accessToken: string,
    documentId: string,
    input: { heading?: string; text: string },
  ): Promise<GoogleDoc>;
}

export function createDocsAdapter(transport: WorkspaceTransport): DocsAdapter {
  async function readPayload(accessToken: string, documentId: string): Promise<DocumentPayload> {
    return requestGoogleJson<DocumentPayload>(
      transport,
      {
        method: 'GET',
        url: `${DOCS_API}/documents/${encodeURIComponent(documentId)}`,
        accessToken,
      },
      SERVICE_ID,
    );
  }

  async function update(
    accessToken: string,
    documentId: string,
    updates: readonly DocUpdateRequest[],
  ): Promise<GoogleDoc> {
    const current = await readPayload(accessToken, documentId);
    const requests = batchRequests(current, updates);
    if (requests.length === 0) throw new ValidationError('No document changes were supplied.');
    await requestGoogleJson<BatchUpdatePayload>(
      transport,
      {
        method: 'POST',
        url: `${DOCS_API}/documents/${encodeURIComponent(documentId)}:batchUpdate`,
        accessToken,
        ...googleJsonBody({ requests }),
      },
      SERVICE_ID,
    );
    return readDocument(await readPayload(accessToken, documentId));
  }

  return {
    async create(accessToken, input) {
      const created = await requestGoogleJson<DocumentPayload>(
        transport,
        {
          method: 'POST',
          url: `${DOCS_API}/documents`,
          accessToken,
          ...googleJsonBody({ title: input.title }),
        },
        SERVICE_ID,
      );
      return readDocument(created);
    },

    async read(accessToken, documentId) {
      return readDocument(await readPayload(accessToken, documentId));
    },

    update,

    async appendSection(accessToken, documentId, input) {
      const prefix = input.heading ? `\n\n${input.heading}\n` : '\n';
      return update(accessToken, documentId, [
        { type: 'appendText', text: `${prefix}${input.text}` },
      ]);
    },
  };
}
