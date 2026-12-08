/* eslint-disable no-control-regex -- stored text is sanitised by removing control characters. */
export const DOCUMENT_MAX_BYTES = 5 * 1024 * 1024;
export const DOCUMENT_CHUNK_CHARS = 2_000;

export const SUPPORTED_TEXT_MIME_TYPES = new Set([
  'text/plain',
  'text/markdown',
  'text/x-markdown',
  'text/csv',
  'application/json',
]);

export interface ExtractedDocument {
  ok: boolean;
  text: string;
  code: 'ok' | 'unsupported_format' | 'oversized' | 'malformed' | 'empty';
  detail: string;
}

function looksBinary(bytes: Uint8Array): boolean {
  const sample = bytes.subarray(0, Math.min(bytes.length, 8_000));
  let controls = 0;
  for (const byte of sample) {
    if (byte === 0) return true;
    if (byte < 9 || (byte > 13 && byte < 32)) controls += 1;
  }
  return sample.length > 0 && controls / sample.length > 0.05;
}

function normaliseMime(mimeType: string, name: string): string {
  const value = mimeType.trim().toLowerCase();
  if (value) return value;
  const extension = name.toLowerCase().split('.').pop();
  if (extension === 'md' || extension === 'markdown') return 'text/markdown';
  if (extension === 'csv') return 'text/csv';
  if (extension === 'json') return 'application/json';
  if (extension === 'txt') return 'text/plain';
  return 'application/octet-stream';
}

/** Safe, bounded text extraction. Binary formats are reported, never executed. */
export function extractDocumentText(
  input: {
    name: string;
    mimeType: string;
    bytes: Uint8Array;
  },
  maxBytes = DOCUMENT_MAX_BYTES,
): ExtractedDocument {
  const mime = normaliseMime(input.mimeType, input.name);
  if (input.bytes.length > maxBytes) {
    return {
      ok: false,
      text: '',
      code: 'oversized',
      detail: `Document exceeds the ${maxBytes} byte limit.`,
    };
  }
  if (!SUPPORTED_TEXT_MIME_TYPES.has(mime)) {
    return {
      ok: false,
      text: '',
      code: 'unsupported_format',
      detail: `${mime} is not indexed yet. Metadata is recorded; content was not read.`,
    };
  }
  if (looksBinary(input.bytes)) {
    return {
      ok: false,
      text: '',
      code: 'malformed',
      detail: 'The file looks binary even though its type claims to be text.',
    };
  }
  let text: string;
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(input.bytes);
  } catch {
    return { ok: false, text: '', code: 'malformed', detail: 'The file is not valid UTF-8 text.' };
  }
  text = text
    .replace(/\r\n?/g, '\n')
    .replace(/\u0000/g, '')
    .trim();
  if (text.length === 0) {
    return {
      ok: false,
      text: '',
      code: 'empty',
      detail: 'The document contains no readable text.',
    };
  }
  return {
    ok: true,
    text,
    code: 'ok',
    detail: `Extracted ${text.length} characters from ${mime}.`,
  };
}

/** Splits text into overlapping, deterministic chunks for local retrieval. */
export function chunkDocumentText(text: string, size = DOCUMENT_CHUNK_CHARS): string[] {
  const normalised = text.replace(/\r\n?/g, '\n').trim();
  if (normalised.length === 0) return [];
  if (normalised.length <= size) return [normalised];
  const chunks: string[] = [];
  let start = 0;
  while (start < normalised.length) {
    let end = Math.min(normalised.length, start + size);
    if (end < normalised.length) {
      const boundary = normalised.lastIndexOf('\n', end);
      if (boundary > start + Math.floor(size * 0.6)) end = boundary;
    }
    chunks.push(normalised.slice(start, end).trim());
    if (end >= normalised.length) break;
    start = Math.max(end - 100, start + 1);
  }
  return chunks.filter((chunk) => chunk.length > 0);
}
