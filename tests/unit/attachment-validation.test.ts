// @vitest-environment node
import { describe, expect, it } from 'vitest';

import { validateAttachment } from '@/lib/modules/attachments';

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00]);
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]);
const WEBP = new Uint8Array([
  ...Buffer.from('RIFF'),
  0x00,
  0x00,
  0x00,
  0x00,
  ...Buffer.from('WEBP'),
]);
const PDF = new TextEncoder().encode('%PDF-1.7\nsynthetic');
const DOCX = new Uint8Array([0x50, 0x4b, 0x03, 0x04, 0x14, 0x00]);

describe('attachment validation', () => {
  it('verifies image signatures and derives the real MIME type', () => {
    expect(
      validateAttachment({ name: 'photo.png', mimeType: 'image/png', bytes: PNG }),
    ).toMatchObject({
      ok: true,
      kind: 'image',
      mimeType: 'image/png',
    });
    expect(
      validateAttachment({ name: 'photo.jpg', mimeType: 'image/jpeg', bytes: JPEG }),
    ).toMatchObject({
      ok: true,
      kind: 'image',
      mimeType: 'image/jpeg',
    });
    expect(
      validateAttachment({ name: 'photo.webp', mimeType: 'image/webp', bytes: WEBP }),
    ).toMatchObject({
      ok: true,
      kind: 'image',
      mimeType: 'image/webp',
    });
  });

  it('rejects a mismatched declared image type', () => {
    const result = validateAttachment({ name: 'photo.png', mimeType: 'image/jpeg', bytes: PNG });
    expect(result.ok).toBe(false);
    expect(result.detail).toContain('does not match');
  });

  it('accepts PDF and Office documents as provider-native content', () => {
    expect(
      validateAttachment({ name: 'brief.pdf', mimeType: 'application/pdf', bytes: PDF }),
    ).toMatchObject({
      ok: true,
      kind: 'document',
      extractionState: 'provider_native',
    });
    expect(
      validateAttachment({
        name: 'brief.docx',
        mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        bytes: DOCX,
      }),
    ).toMatchObject({ ok: true, kind: 'document', extractionState: 'provider_native' });
  });

  it('extracts UTF-8 text with provenance and rejects binary text claims', () => {
    const result = validateAttachment({
      name: 'notes.md',
      mimeType: 'text/markdown',
      bytes: new TextEncoder().encode('# Notes\nA real document.'),
    });
    expect(result).toMatchObject({ ok: true, kind: 'document', extractionState: 'extracted' });
    expect(result.extractedText).toContain('A real document.');

    const binary = validateAttachment({
      name: 'notes.txt',
      mimeType: 'text/plain',
      bytes: new Uint8Array([0, 1, 2, 3]),
    });
    expect(binary.ok).toBe(false);
    expect(binary.detail).toContain('UTF-8');
  });

  it('rejects unsupported formats and empty names', () => {
    expect(
      validateAttachment({ name: 'archive.zip', mimeType: 'application/zip', bytes: DOCX }).ok,
    ).toBe(false);
    expect(validateAttachment({ name: ' ', mimeType: 'image/png', bytes: PNG }).ok).toBe(false);
  });
});
