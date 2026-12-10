import type { EmailAttachmentInput, GmailDraftInput, GmailMessageHeaders } from './types';

export interface GmailPayloadPart {
  partId?: string;
  mimeType?: string;
  filename?: string;
  headers?: { name?: string; value?: string }[];
  body?: { data?: string; size?: number; attachmentId?: string };
  parts?: GmailPayloadPart[];
}

const MAX_BODY_CHARS = 200_000;

export function decodeBase64Url(value: string): Uint8Array {
  return new Uint8Array(Buffer.from(value.replace(/-/g, '+').replace(/_/g, '/'), 'base64'));
}

export function encodeBase64Url(value: Uint8Array | string): string {
  return Buffer.from(value).toString('base64url');
}

export function headerValue(
  headers: { name?: string; value?: string }[] | undefined,
  name: string,
): string | null {
  const match = headers?.find((header) => header.name?.toLowerCase() === name.toLowerCase());
  return match?.value ?? null;
}

export function parseGmailHeaders(
  headers: { name?: string; value?: string }[] | undefined,
): GmailMessageHeaders {
  return {
    from: headerValue(headers, 'From'),
    to: headerValue(headers, 'To'),
    cc: headerValue(headers, 'Cc'),
    bcc: headerValue(headers, 'Bcc'),
    replyTo: headerValue(headers, 'Reply-To'),
    subject: headerValue(headers, 'Subject'),
    date: headerValue(headers, 'Date'),
    messageId: headerValue(headers, 'Message-ID'),
    references: headerValue(headers, 'References'),
    inReplyTo: headerValue(headers, 'In-Reply-To'),
  };
}

function decodePart(part: GmailPayloadPart | undefined): string {
  if (!part?.body?.data) return '';
  try {
    return Buffer.from(decodeBase64Url(part.body.data)).toString('utf8');
  } catch {
    return '';
  }
}

export function stripHtml(html: string): string {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/p>/gi, '\n\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export function extractMessageBody(payload: GmailPayloadPart | undefined): {
  text: string;
  truncated: boolean;
} {
  let plain = '';
  let html = '';
  const walk = (part: GmailPayloadPart | undefined): void => {
    if (!part) return;
    const decoded = decodePart(part);
    if (part.mimeType === 'text/plain' && decoded) plain += `${decoded}\n`;
    else if (part.mimeType === 'text/html' && decoded) html += `${decoded}\n`;
    part.parts?.forEach(walk);
  };
  walk(payload);
  const body = (plain.trim() || stripHtml(html)).trim();
  return {
    text: body.slice(0, MAX_BODY_CHARS),
    truncated: body.length > MAX_BODY_CHARS,
  };
}

export function sanitizeHeader(value: string, max = 900): string {
  return value
    .replace(/[\r\n]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max);
}

function encodeHeader(value: string): string {
  const sanitized = sanitizeHeader(value);
  if (/^[\x20-\x7E]*$/.test(sanitized)) return sanitized;
  return `=?UTF-8?B?${Buffer.from(sanitized, 'utf8').toString('base64')}?=`;
}

function wrap76(value: string): string {
  return value.replace(/(.{76})/g, '$1\r\n');
}

function attachmentBlock(boundary: string, attachment: EmailAttachmentInput): string {
  const filename = sanitizeHeader(attachment.filename, 200).replace(/"/g, '');
  const mimeType = sanitizeHeader(attachment.mimeType, 120);
  const content = Buffer.from(attachment.contentBase64, 'base64');
  return [
    `--${boundary}`,
    `Content-Type: ${mimeType}; name="${filename}"`,
    'Content-Transfer-Encoding: base64',
    `Content-Disposition: attachment; filename="${filename}"`,
    '',
    wrap76(content.toString('base64')),
  ].join('\r\n');
}

export function buildRawEmail(input: GmailDraftInput): string {
  const headers = [
    'MIME-Version: 1.0',
    `Date: ${new Date().toUTCString()}`,
    `To: ${input.to.map((value) => sanitizeHeader(value, 320)).join(', ')}`,
  ];
  if (input.cc?.length)
    headers.push(`Cc: ${input.cc.map((value) => sanitizeHeader(value, 320)).join(', ')}`);
  if (input.bcc?.length)
    headers.push(`Bcc: ${input.bcc.map((value) => sanitizeHeader(value, 320)).join(', ')}`);
  headers.push(`Subject: ${encodeHeader(input.subject)}`);
  if (input.inReplyTo) headers.push(`In-Reply-To: ${sanitizeHeader(input.inReplyTo, 900)}`);
  if (input.references) headers.push(`References: ${sanitizeHeader(input.references, 4_000)}`);

  const body = wrap76(Buffer.from(input.body, 'utf8').toString('base64'));
  if (!input.attachments?.length) {
    return [
      ...headers,
      'Content-Type: text/plain; charset="UTF-8"',
      'Content-Transfer-Encoding: base64',
      '',
      body,
    ].join('\r\n');
  }

  const boundary = `ae_${Buffer.from(crypto.randomUUID()).toString('hex')}`;
  return [
    ...headers,
    `Content-Type: multipart/mixed; boundary="${boundary}"`,
    '',
    `--${boundary}`,
    'Content-Type: text/plain; charset="UTF-8"',
    'Content-Transfer-Encoding: base64',
    '',
    body,
    ...input.attachments.map((attachment) => attachmentBlock(boundary, attachment)),
    `--${boundary}--`,
    '',
  ].join('\r\n');
}

export function normalizeEmail(value: string): string {
  return value.trim().toLowerCase();
}

export function isEmailAddress(value: string): boolean {
  return value.length <= 320 && /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(value);
}

const ALLOWED_ATTACHMENT_TYPES = new Set([
  'text/plain',
  'text/csv',
  'text/markdown',
  'application/json',
  'application/pdf',
  'application/zip',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  'image/png',
  'image/jpeg',
  'image/gif',
  'image/webp',
]);

function startsWith(bytes: Uint8Array, signature: number[]): boolean {
  return signature.every((value, index) => bytes[index] === value);
}

export function classifyAttachmentSignature(mimeType: string, bytes: Uint8Array): string | null {
  const normalized = mimeType.toLowerCase().split(';')[0]!.trim();
  if (!ALLOWED_ATTACHMENT_TYPES.has(normalized)) return null;
  if (normalized === 'application/pdf')
    return startsWith(bytes, [0x25, 0x50, 0x44, 0x46]) ? 'pdf' : null;
  if (normalized === 'image/png') return startsWith(bytes, [0x89, 0x50, 0x4e, 0x47]) ? 'png' : null;
  if (normalized === 'image/jpeg') return startsWith(bytes, [0xff, 0xd8, 0xff]) ? 'jpeg' : null;
  if (normalized === 'image/gif')
    return Buffer.from(bytes.slice(0, 4)).toString('ascii') === 'GIF8' ? 'gif' : null;
  if (normalized === 'image/webp')
    return Buffer.from(bytes.slice(0, 4)).toString('ascii') === 'RIFF' &&
      Buffer.from(bytes.slice(8, 12)).toString('ascii') === 'WEBP'
      ? 'webp'
      : null;
  if (normalized === 'application/zip' || normalized.includes('openxmlformats'))
    return startsWith(bytes, [0x50, 0x4b, 0x03, 0x04]) ? 'zip' : null;
  if (normalized.startsWith('text/') || normalized === 'application/json') {
    if (bytes.includes(0)) return null;
    try {
      new TextDecoder('utf-8', { fatal: true }).decode(bytes);
      return 'text';
    } catch {
      return null;
    }
  }
  return null;
}
