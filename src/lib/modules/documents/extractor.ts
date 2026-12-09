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

export interface DocumentChunkSection {
  content: string;
  heading: string | null;
  sectionPath: string | null;
  charStart: number;
  charEnd: number;
  metadata: Record<string, unknown>;
}

function headingOf(line: string): string | null {
  const match = /^(#{1,6})\s+(.+?)\s*#*\s*$/.exec(line);
  return match?.[2]?.trim() || null;
}

/**
 * Heading-aware chunking. Chunks never cross a heading boundary unless a single
 * section is larger than the configured size. Offsets point back to the source.
 */
export function chunkDocumentSections(
  text: string,
  size = DOCUMENT_CHUNK_CHARS,
): DocumentChunkSection[] {
  const normalised = text.replace(/\r\n?/g, '\n').trim();
  if (normalised.length === 0) return [];
  const limit = Math.max(200, size);
  const sections: Array<{
    heading: string | null;
    sectionPath: string | null;
    start: number;
    end: number;
  }> = [];
  const stack: Array<{ level: number; title: string }> = [];
  let currentStart = 0;
  let currentHeading: string | null = null;
  let currentPath: string | null = null;
  let offset = 0;
  const lines = normalised.split('\n');
  for (const line of lines) {
    const lineStart = offset;
    offset += line.length + 1;
    const heading = headingOf(line);
    if (heading) {
      if (lineStart > currentStart) {
        sections.push({
          heading: currentHeading,
          sectionPath: currentPath,
          start: currentStart,
          end: lineStart,
        });
      }
      const level = /^#+/.exec(line)?.[0].length ?? 1;
      while (stack.length > 0 && (stack.at(-1)?.level ?? 0) >= level) stack.pop();
      stack.push({ level, title: heading });
      currentHeading = heading;
      currentPath = stack.map((entry) => entry.title).join(' > ');
      currentStart = lineStart;
    }
  }
  if (currentStart < normalised.length) {
    sections.push({
      heading: currentHeading,
      sectionPath: currentPath,
      start: currentStart,
      end: normalised.length,
    });
  }

  const chunks: DocumentChunkSection[] = [];
  for (const section of sections) {
    let start = section.start;
    while (start < section.end) {
      let end = Math.min(section.end, start + limit);
      if (end < section.end) {
        const paragraph = normalised.lastIndexOf('\n\n', end);
        if (paragraph > start + Math.floor(limit * 0.5)) end = paragraph;
        else {
          const line = normalised.lastIndexOf('\n', end);
          if (line > start + Math.floor(limit * 0.5)) end = line;
        }
      }
      const content = normalised.slice(start, end).trim();
      if (content.length > 0) {
        const leading = normalised.slice(start, end).indexOf(content);
        chunks.push({
          content,
          heading: section.heading,
          sectionPath: section.sectionPath,
          charStart: start + Math.max(0, leading),
          charEnd: start + Math.max(0, leading) + content.length,
          metadata: {
            heading: section.heading,
            sectionPath: section.sectionPath,
            sourceLength: normalised.length,
          },
        });
      }
      if (end >= section.end) break;
      start = Math.max(end - Math.min(100, Math.floor(limit * 0.1)), start + 1);
    }
  }
  return chunks;
}
