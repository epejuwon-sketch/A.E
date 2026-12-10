import { getServerEnv } from '@/lib/platform/env';

import { extractDocumentText } from '@/lib/modules/documents';
import { videoFileInfo } from '@/lib/modules/video/video-info';

import { audioFileInfo, audioMetadata } from './audio-info';

import type { AttachmentExtractionState, AttachmentKind } from './types';

const IMAGE_MIMES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const AUDIO_MIMES = new Set(['audio/wav', 'audio/mpeg', 'audio/ogg', 'audio/webm', 'audio/mp4']);
const VIDEO_MIMES = new Set(['video/mp4', 'video/webm']);
const MODEL_MIMES = new Set(['model/gltf-binary', 'model/gltf+json', 'model/obj']);
const TEXT_MIMES = new Set([
  'text/plain',
  'text/markdown',
  'text/x-markdown',
  'text/csv',
  'application/json',
]);
const OFFICE_EXTENSIONS: Record<string, string> = {
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
};

const EXTENSION_MIMES: Record<string, string> = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  wav: 'audio/wav',
  mp3: 'audio/mpeg',
  ogg: 'audio/ogg',
  webm: 'audio/webm',
  m4a: 'audio/mp4',
  mp4: 'video/mp4',
  pdf: 'application/pdf',
  txt: 'text/plain',
  md: 'text/markdown',
  markdown: 'text/markdown',
  csv: 'text/csv',
  json: 'application/json',
  glb: 'model/gltf-binary',
  gltf: 'model/gltf+json',
  obj: 'model/obj',
  docx: OFFICE_EXTENSIONS.docx ?? '',
  xlsx: OFFICE_EXTENSIONS.xlsx ?? '',
  pptx: OFFICE_EXTENSIONS.pptx ?? '',
};

export interface ValidatedAttachment {
  ok: boolean;
  kind: AttachmentKind | null;
  mimeType: string | null;
  extension: string | null;
  extractionState: AttachmentExtractionState;
  extractedText: string | null;
  detail: string;
  metadata?: Record<string, unknown>;
}

function startsWith(bytes: Uint8Array, signature: readonly number[], offset = 0): boolean {
  if (bytes.length < offset + signature.length) return false;
  return signature.every((value, index) => bytes[offset + index] === value);
}

function ascii(bytes: Uint8Array, start: number, length: number): string {
  return String.fromCharCode(...bytes.subarray(start, start + length));
}

function extensionOf(name: string): string {
  const value = name.trim().toLowerCase();
  const index = value.lastIndexOf('.');
  return index > 0 && index < value.length - 1 ? value.slice(index + 1) : '';
}

function normaliseMime(value: string): string {
  return value.trim().toLowerCase().split(';')[0] ?? '';
}

function detectImage(bytes: Uint8Array): string | null {
  if (startsWith(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return 'image/png';
  if (startsWith(bytes, [0xff, 0xd8, 0xff])) return 'image/jpeg';
  if (ascii(bytes, 0, 4) === 'RIFF' && ascii(bytes, 8, 4) === 'WEBP') return 'image/webp';
  return null;
}

function detectAudio(bytes: Uint8Array): string | null {
  if (ascii(bytes, 0, 4) === 'RIFF' && ascii(bytes, 8, 4) === 'WAVE') return 'audio/wav';
  if (ascii(bytes, 0, 4) === 'OggS') return 'audio/ogg';
  if (startsWith(bytes, [0x1a, 0x45, 0xdf, 0xa3])) return 'audio/webm';
  if (ascii(bytes, 0, 3) === 'ID3') return 'audio/mpeg';
  if (
    startsWith(bytes, [0xff, 0xfb]) ||
    startsWith(bytes, [0xff, 0xf3]) ||
    startsWith(bytes, [0xff, 0xf2])
  ) {
    return 'audio/mpeg';
  }
  if (ascii(bytes, 4, 4) === 'ftyp') return 'audio/mp4';
  return null;
}

function detectModel(
  bytes: Uint8Array,
  extension: string,
): { mimeType: string; format: 'glb' | 'gltf' | 'obj' } | null {
  if (
    ascii(bytes, 0, 4) === 'glTF' &&
    bytes.length >= 12 &&
    bytes[4] === 2 &&
    bytes[5] === 0 &&
    bytes[6] === 0 &&
    bytes[7] === 0
  ) {
    return { mimeType: 'model/gltf-binary', format: 'glb' };
  }
  if (extension === 'gltf') {
    try {
      const parsed: unknown = JSON.parse(new TextDecoder().decode(bytes.subarray(0, 2_000_000)));
      if (
        typeof parsed === 'object' &&
        parsed !== null &&
        'asset' in parsed &&
        typeof (parsed as { asset?: { version?: unknown } }).asset?.version === 'string' &&
        (parsed as { asset: { version: string } }).asset.version.startsWith('2.')
      ) {
        return { mimeType: 'model/gltf+json', format: 'gltf' };
      }
    } catch {
      return null;
    }
  }
  if (extension === 'obj' && looksText(bytes)) {
    const text = new TextDecoder().decode(bytes.subarray(0, 2_000_000));
    if (/^(?:#.*\n|v\s|vn\s|vt\s|f\s|o\s|g\s)/m.test(text)) {
      return { mimeType: 'model/obj', format: 'obj' };
    }
  }
  return null;
}

function looksText(bytes: Uint8Array): boolean {
  const sample = bytes.subarray(0, Math.min(bytes.length, 8_000));
  let controls = 0;
  for (const byte of sample) {
    if (byte === 0) return false;
    if (byte < 9 || (byte > 13 && byte < 32)) controls += 1;
  }
  return sample.length > 0 && controls / sample.length < 0.05;
}

export function validateAttachment(input: {
  name: string;
  mimeType: string;
  bytes: Uint8Array;
}): ValidatedAttachment {
  const env = getServerEnv();
  const name = input.name.trim().slice(0, 200);
  const extension = extensionOf(name);
  const declared = normaliseMime(input.mimeType);
  const fromExtension = EXTENSION_MIMES[extension] ?? '';
  const declaredMime = declared || fromExtension;

  if (name.length === 0) {
    return {
      ok: false,
      kind: null,
      mimeType: null,
      extension: null,
      extractionState: 'unsupported',
      extractedText: null,
      detail: 'The file needs a name.',
    };
  }

  const image = detectImage(input.bytes);
  if (image) {
    if (input.bytes.length > env.A_E_ATTACHMENT_MAX_IMAGE_BYTES) {
      return {
        ok: false,
        kind: 'image',
        mimeType: image,
        extension,
        extractionState: 'not_applicable',
        extractedText: null,
        detail: 'The image exceeds the upload size limit.',
      };
    }
    if (declaredMime && declaredMime !== image && declaredMime !== 'application/octet-stream') {
      return {
        ok: false,
        kind: 'image',
        mimeType: image,
        extension,
        extractionState: 'not_applicable',
        extractedText: null,
        detail: 'The image signature does not match its declared type.',
      };
    }
    if (!IMAGE_MIMES.has(image)) {
      return {
        ok: false,
        kind: 'image',
        mimeType: image,
        extension,
        extractionState: 'not_applicable',
        extractedText: null,
        detail: `${image} images are not supported.`,
      };
    }
    return {
      ok: true,
      kind: 'image',
      mimeType: image,
      extension,
      extractionState: 'not_applicable',
      extractedText: null,
      detail: 'Image signature verified.',
    };
  }

  const video = videoFileInfo(input.bytes);
  if (video && declaredMime.startsWith('video/')) {
    if (input.bytes.length > env.A_E_ATTACHMENT_MAX_VIDEO_BYTES) {
      return {
        ok: false,
        kind: 'video',
        mimeType: video.mimeType,
        extension,
        extractionState: 'not_applicable',
        extractedText: null,
        detail: 'The video exceeds the configured upload size limit.',
      };
    }
    if (declaredMime !== video.mimeType) {
      return {
        ok: false,
        kind: 'video',
        mimeType: video.mimeType,
        extension,
        extractionState: 'not_applicable',
        extractedText: null,
        detail: 'The video signature does not match its declared type.',
      };
    }
    if (!VIDEO_MIMES.has(video.mimeType)) {
      return {
        ok: false,
        kind: 'video',
        mimeType: video.mimeType,
        extension,
        extractionState: 'not_applicable',
        extractedText: null,
        detail: `${video.mimeType} video is not supported.`,
      };
    }
    if (
      video.durationSeconds !== null &&
      video.durationSeconds > env.A_E_VIDEO_MAX_SOURCE_SECONDS
    ) {
      return {
        ok: false,
        kind: 'video',
        mimeType: video.mimeType,
        extension,
        extractionState: 'not_applicable',
        extractedText: null,
        detail: `The video exceeds the ${env.A_E_VIDEO_MAX_SOURCE_SECONDS}-second source limit.`,
      };
    }
    const dimensions = video.width && video.height ? ` ${video.width}×${video.height}` : '';
    const duration = video.durationSeconds !== null ? `, ${video.durationSeconds.toFixed(1)}s` : '';
    return {
      ok: true,
      kind: 'video',
      mimeType: video.mimeType,
      extension,
      extractionState: 'not_applicable',
      extractedText: null,
      detail: `${video.container.toUpperCase()} video signature verified${dimensions}${duration}.`,
      metadata: {
        video: {
          container: video.container,
          width: video.width,
          height: video.height,
          durationSeconds: video.durationSeconds,
          headerVerified: true,
        },
      },
    };
  }

  const audio = detectAudio(input.bytes);
  if (audio) {
    if (input.bytes.length > env.A_E_ATTACHMENT_MAX_AUDIO_BYTES) {
      return {
        ok: false,
        kind: 'audio',
        mimeType: audio,
        extension,
        extractionState: 'not_applicable',
        extractedText: null,
        detail: 'The audio exceeds the upload size limit.',
      };
    }
    if (declaredMime && declaredMime !== audio && declaredMime !== 'application/octet-stream') {
      return {
        ok: false,
        kind: 'audio',
        mimeType: audio,
        extension,
        extractionState: 'not_applicable',
        extractedText: null,
        detail: 'The audio signature does not match its declared type.',
      };
    }
    if (!AUDIO_MIMES.has(audio)) {
      return {
        ok: false,
        kind: 'audio',
        mimeType: audio,
        extension,
        extractionState: 'not_applicable',
        extractedText: null,
        detail: `${audio} audio is not supported.`,
      };
    }
    const info = audioFileInfo(input.bytes);
    if (
      info?.durationSeconds !== null &&
      info?.durationSeconds !== undefined &&
      info.durationSeconds > env.A_E_AUDIO_MAX_SOURCE_SECONDS
    ) {
      return {
        ok: false,
        kind: 'audio',
        mimeType: audio,
        extension,
        extractionState: 'not_applicable',
        extractedText: null,
        detail: `The audio exceeds the ${env.A_E_AUDIO_MAX_SOURCE_SECONDS}-second source limit.`,
      };
    }
    const duration =
      info?.durationSeconds !== null && info?.durationSeconds !== undefined
        ? `, ${info.durationSeconds.toFixed(1)}s ${info.durationAccuracy === 'estimated' ? 'estimated' : 'reported'}`
        : '';
    return {
      ok: true,
      kind: 'audio',
      mimeType: audio,
      extension,
      extractionState: 'not_applicable',
      extractedText: null,
      detail: `Audio signature verified${duration}.`,
      metadata: info ? { audio: audioMetadata(info) } : undefined,
    };
  }

  const model = detectModel(input.bytes, extension);
  if (model) {
    if (input.bytes.length > env.A_E_ATTACHMENT_MAX_MODEL_BYTES) {
      return {
        ok: false,
        kind: 'model',
        mimeType: model.mimeType,
        extension,
        extractionState: 'not_applicable',
        extractedText: null,
        detail: 'The 3D model exceeds the configured upload size limit.',
      };
    }
    if (
      declaredMime &&
      declaredMime !== model.mimeType &&
      declaredMime !== 'application/octet-stream'
    ) {
      return {
        ok: false,
        kind: 'model',
        mimeType: model.mimeType,
        extension,
        extractionState: 'not_applicable',
        extractedText: null,
        detail: 'The 3D model signature does not match its declared type.',
      };
    }
    if (!MODEL_MIMES.has(model.mimeType)) {
      return {
        ok: false,
        kind: 'model',
        mimeType: model.mimeType,
        extension,
        extractionState: 'not_applicable',
        extractedText: null,
        detail: `${model.mimeType} models are not supported.`,
      };
    }
    return {
      ok: true,
      kind: 'model',
      mimeType: model.mimeType,
      extension,
      extractionState: 'not_applicable',
      extractedText: null,
      detail: `${model.format.toUpperCase()} model header verified.`,
      metadata: { model: { format: model.format, headerVerified: true } },
    };
  }

  if (ascii(input.bytes, 0, 5) === '%PDF-') {
    if (input.bytes.length > env.A_E_ATTACHMENT_MAX_DOCUMENT_BYTES) {
      return {
        ok: false,
        kind: 'document',
        mimeType: 'application/pdf',
        extension,
        extractionState: 'provider_native',
        extractedText: null,
        detail: 'The document exceeds the upload size limit.',
      };
    }
    if (
      declaredMime &&
      declaredMime !== 'application/pdf' &&
      declaredMime !== 'application/octet-stream'
    ) {
      return {
        ok: false,
        kind: 'document',
        mimeType: 'application/pdf',
        extension,
        extractionState: 'provider_native',
        extractedText: null,
        detail: 'The PDF signature does not match its declared type.',
      };
    }
    return {
      ok: true,
      kind: 'document',
      mimeType: 'application/pdf',
      extension,
      extractionState: 'provider_native',
      extractedText: null,
      detail: 'PDF signature verified; content is sent to Gemini as a native document.',
    };
  }

  if (startsWith(input.bytes, [0x50, 0x4b, 0x03, 0x04])) {
    const officeMime = OFFICE_EXTENSIONS[extension];
    if (!officeMime) {
      return {
        ok: false,
        kind: 'document',
        mimeType: null,
        extension,
        extractionState: 'unsupported',
        extractedText: null,
        detail: 'ZIP-based files are accepted only as DOCX, XLSX or PPTX.',
      };
    }
    if (input.bytes.length > env.A_E_ATTACHMENT_MAX_DOCUMENT_BYTES) {
      return {
        ok: false,
        kind: 'document',
        mimeType: officeMime,
        extension,
        extractionState: 'provider_native',
        extractedText: null,
        detail: 'The document exceeds the upload size limit.',
      };
    }
    return {
      ok: true,
      kind: 'document',
      mimeType: officeMime,
      extension,
      extractionState: 'provider_native',
      extractedText: null,
      detail: `${extension.toUpperCase()} signature verified; content is sent to Gemini as a native document.`,
    };
  }

  if (
    TEXT_MIMES.has(declaredMime) ||
    ['txt', 'md', 'markdown', 'csv', 'json'].includes(extension)
  ) {
    if (input.bytes.length > env.A_E_ATTACHMENT_MAX_DOCUMENT_BYTES) {
      return {
        ok: false,
        kind: 'document',
        mimeType: declaredMime || 'text/plain',
        extension,
        extractionState: 'extracted',
        extractedText: null,
        detail: 'The document exceeds the upload size limit.',
      };
    }
    if (!looksText(input.bytes)) {
      return {
        ok: false,
        kind: 'document',
        mimeType: declaredMime || 'text/plain',
        extension,
        extractionState: 'failed',
        extractedText: null,
        detail: 'The file is not valid UTF-8 text.',
      };
    }
    const extracted = extractDocumentText({
      name,
      mimeType: declaredMime || 'text/plain',
      bytes: input.bytes,
    });
    if (!extracted.ok) {
      return {
        ok: false,
        kind: 'document',
        mimeType: declaredMime || 'text/plain',
        extension,
        extractionState: extracted.code === 'malformed' ? 'failed' : 'unsupported',
        extractedText: null,
        detail: extracted.detail,
      };
    }
    return {
      ok: true,
      kind: 'document',
      mimeType: declaredMime || 'text/plain',
      extension,
      extractionState: 'extracted',
      extractedText: extracted.text,
      detail: extracted.detail,
    };
  }

  return {
    ok: false,
    kind: null,
    mimeType: declaredMime || null,
    extension,
    extractionState: 'unsupported',
    extractedText: null,
    detail: `${declaredMime || 'This file'} is not a supported image, audio, video or document format.`,
  };
}
