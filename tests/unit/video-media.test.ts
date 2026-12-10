// @vitest-environment node
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

import { validateAttachment } from '@/lib/modules/attachments';
import {
  audioGain,
  fadeProgress,
  motionTransform,
  transitionAlpha,
  videoFileInfo,
} from '@/lib/modules/video';

const MP4 = new Uint8Array(
  readFileSync(path.join(process.cwd(), 'tests/fixtures/browser-sample.mp4')),
);
const WEBM = new Uint8Array(
  readFileSync(path.join(process.cwd(), 'tests/fixtures/browser-sample.webm')),
);

describe('video container inspection', () => {
  it('reads real MP4 dimensions and duration from the moov box', () => {
    expect(videoFileInfo(MP4)).toMatchObject({
      container: 'mp4',
      mimeType: 'video/mp4',
      width: 320,
      height: 180,
    });
    expect(videoFileInfo(MP4)?.durationSeconds).toBeGreaterThan(0.9);
  });

  it('reads real MediaRecorder WebM dimensions and duration across SeekHead padding', () => {
    const info = videoFileInfo(WEBM);
    expect(info).toMatchObject({
      container: 'webm',
      mimeType: 'video/webm',
      width: 320,
      height: 180,
    });
    expect(info?.durationSeconds).toBeGreaterThan(0.9);
  });

  it('rejects unknown bytes instead of guessing a video type', () => {
    expect(videoFileInfo(new TextEncoder().encode('not a video'))).toBeNull();
    expect(videoFileInfo(MP4.subarray(0, 12))).toBeNull();
  });
});

describe('video attachment validation', () => {
  it('accepts MP4 and WebM signatures and records verified header metadata', () => {
    const mp4 = validateAttachment({ name: 'clip.mp4', mimeType: 'video/mp4', bytes: MP4 });
    expect(mp4).toMatchObject({
      ok: true,
      kind: 'video',
      mimeType: 'video/mp4',
    });
    expect(mp4.metadata).toMatchObject({
      video: { container: 'mp4', width: 320, height: 180, headerVerified: true },
    });
    const webm = validateAttachment({ name: 'clip.webm', mimeType: 'video/webm', bytes: WEBM });
    expect(webm).toMatchObject({ ok: true, kind: 'video', mimeType: 'video/webm' });
  });

  it('rejects a declared video type that does not match the signature', () => {
    expect(
      validateAttachment({ name: 'clip.mp4', mimeType: 'video/mp4', bytes: WEBM }),
    ).toMatchObject({ ok: false, kind: 'video' });
    expect(
      validateAttachment({ name: 'clip.webm', mimeType: 'video/webm', bytes: MP4 }),
    ).toMatchObject({ ok: false, kind: 'video' });
  });
});

describe('video motion helpers', () => {
  it('progresses fades and transitions deterministically', () => {
    expect(fadeProgress(0, 4, 1, 1)).toBe(0);
    expect(fadeProgress(0.5, 4, 1, 1)).toBe(0.5);
    expect(fadeProgress(2, 4, 1, 1)).toBe(1);
    expect(fadeProgress(3.5, 4, 1, 1)).toBe(0.5);
    expect(transitionAlpha({ kind: 'fade', duration: 0.5 }, 0)).toBe(1);
    expect(transitionAlpha({ kind: 'fade', duration: 0.5 }, 0.5)).toBe(0);
    expect(transitionAlpha({ kind: 'cut', duration: 1 }, 0)).toBe(0);
  });

  it('returns bounded transforms and audio gain', () => {
    const clip = { start: 0, duration: 4 };
    expect(
      motionTransform({ preset: 'ken_burns', inDuration: 0.5, outDuration: 0.5 }, clip, 2),
    ).toMatchObject({ opacity: 1, scale: 1.03 });
    expect(
      audioGain({ duration: 4, volume: 0.8, fadeIn: 1, fadeOut: 1, muted: false }, 0.5, 0.5, 0),
    ).toBeCloseTo(0.2);
    expect(
      audioGain({ duration: 4, volume: 0.8, fadeIn: 1, fadeOut: 1, muted: true }, 1, 2, 0),
    ).toBe(0);
  });
});
