import { readFileSync } from 'node:fs';
import path from 'node:path';

import { expect, test, type Page } from '@playwright/test';

import { expectNoHorizontalOverflow, signIn, uniqueLabel } from './helpers';

const MP4 = readFileSync(path.join(process.cwd(), 'tests/fixtures/browser-sample.mp4'));

async function createProject(page: Page, name: string, width = 320, height = 180) {
  const response = await page.request.post('/api/video-studio/projects', {
    data: {
      name,
      templateId: 'custom',
      width,
      height,
      fps: 30,
      description: 'A private video workspace check.',
      brief: 'Restrained silver light. No fabricated provider claims.',
    },
  });
  expect(response.status()).toBe(201);
  const body = (await response.json()) as { project: { id: string } };
  return body.project;
}

function makeWav(seconds = 1, sampleRate = 44100): Buffer {
  const samples = Math.floor(seconds * sampleRate);
  const buffer = Buffer.alloc(44 + samples * 2);
  buffer.write('RIFF', 0);
  buffer.writeUInt32LE(36 + samples * 2, 4);
  buffer.write('WAVE', 8);
  buffer.write('fmt ', 12);
  buffer.writeUInt32LE(16, 16);
  buffer.writeUInt16LE(1, 20);
  buffer.writeUInt16LE(1, 22);
  buffer.writeUInt32LE(sampleRate, 24);
  buffer.writeUInt32LE(sampleRate * 2, 28);
  buffer.writeUInt16LE(2, 32);
  buffer.writeUInt16LE(16, 34);
  buffer.write('data', 36);
  buffer.writeUInt32LE(samples * 2, 40);
  for (let index = 0; index < samples; index += 1) {
    const value = Math.round(Math.sin((2 * Math.PI * 440 * index) / sampleRate) * 6000);
    buffer.writeInt16LE(value, 44 + index * 2);
  }
  return buffer;
}

async function timelineWithAudio(page: Page, projectId: string, attachmentId: string) {
  const timeline = {
    version: 1,
    canvas: { width: 320, height: 180, fps: 30, background: '#070708' },
    tracks: [
      {
        id: crypto.randomUUID(),
        name: 'Scenes',
        kind: 'visual',
        hidden: false,
        muted: false,
        volume: 1,
        clips: [
          {
            id: crypto.randomUUID(),
            type: 'image',
            assetId: null,
            start: 0,
            duration: 2,
            transition: { kind: 'fade', duration: 0.2 },
            fit: 'cover',
            radius: 0,
            opacity: 1,
            motion: { preset: 'ken_burns', inDuration: 0.3, outDuration: 0.3 },
            scene: { title: 'Sound check', description: '', notes: '' },
          },
        ],
      },
      {
        id: crypto.randomUUID(),
        name: 'Titles',
        kind: 'text',
        hidden: false,
        muted: false,
        volume: 1,
        clips: [],
      },
      {
        id: crypto.randomUUID(),
        name: 'Audio',
        kind: 'audio',
        hidden: false,
        muted: false,
        volume: 0.9,
        clips: [
          {
            id: crypto.randomUUID(),
            type: 'audio',
            assetId: attachmentId,
            start: 0,
            duration: 1.5,
            trimStart: 0,
            volume: 0.8,
            fadeIn: 0.1,
            fadeOut: 0.1,
            muted: false,
            transition: { kind: 'cut', duration: 0 },
          },
        ],
      },
    ],
  };
  const response = await page.request.patch(`/api/video-studio/projects/${projectId}`, {
    data: { timeline, expectedVersion: 1 },
  });
  expect(response.status()).toBe(200);
}

async function saveBlankScene(page: Page, projectId: string) {
  const timeline = {
    version: 1,
    canvas: { width: 320, height: 180, fps: 30, background: '#070708' },
    tracks: [
      {
        id: crypto.randomUUID(),
        name: 'Scenes',
        kind: 'visual',
        hidden: false,
        muted: false,
        volume: 1,
        clips: [
          {
            id: crypto.randomUUID(),
            type: 'image',
            assetId: null,
            start: 0,
            duration: 2,
            transition: { kind: 'fade', duration: 0.2 },
            fit: 'cover',
            radius: 0,
            opacity: 1,
            motion: { preset: 'ken_burns', inDuration: 0.3, outDuration: 0.3 },
            scene: { title: 'A E export check', description: 'A calm opening card.', notes: '' },
          },
        ],
      },
      {
        id: crypto.randomUUID(),
        name: 'Titles',
        kind: 'text',
        hidden: false,
        muted: false,
        volume: 1,
        clips: [],
      },
      {
        id: crypto.randomUUID(),
        name: 'Audio',
        kind: 'audio',
        hidden: false,
        muted: false,
        volume: 1,
        clips: [],
      },
    ],
  };
  const response = await page.request.patch(`/api/video-studio/projects/${projectId}`, {
    data: { timeline, expectedVersion: 1 },
  });
  expect(response.status()).toBe(200);
  return timeline;
}

test('a video project opens, saves a new timeline version and reloads on every viewport', async ({
  page,
}) => {
  await signIn(page);
  const name = uniqueLabel('Video check');
  const project = await createProject(page, name);

  await page.goto(`/video-studio/${project.id}`, { waitUntil: 'networkidle' });
  await expect(page.getByRole('heading', { level: 1, name })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Storyboard' })).toBeVisible();
  await expect(page.getByRole('navigation', { name: 'Video workspace sections' })).toBeVisible();
  await expectNoHorizontalOverflow(page);

  const crossOrigin = await page.request.post('/api/video-studio/projects', {
    data: { name: 'Cross-origin video' },
    headers: { origin: 'https://attacker.example' },
  });
  expect(crossOrigin.status()).toBe(403);
  expect((await crossOrigin.json()) as { error: { code: string } }).toMatchObject({
    error: { code: 'forbidden' },
  });

  await page.getByRole('button', { name: 'Add scene at end' }).click();
  await expect(page.getByRole('button', { name: 'Save version' })).toBeEnabled();
  await page.getByRole('button', { name: 'Save version' }).click();
  await expect(page.getByText('Saved as version 2.')).toBeVisible();
  await expectNoHorizontalOverflow(page);

  const tabs = page.getByRole('navigation', { name: 'Video workspace sections' });
  await tabs.getByRole('button', { name: /Assistant/ }).click();
  await expect(page.getByRole('heading', { name: 'Video assistant' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Generate draft' })).toBeDisabled();
  await expect(page.getByText(/Gemini.*unconfigured/)).toBeVisible();
  await expectNoHorizontalOverflow(page);

  await page.reload({ waitUntil: 'networkidle' });
  await expect(page.getByText(/Version 2 · saved/)).toBeVisible();
  await expectNoHorizontalOverflow(page);
});

test('the Video Studio library and project list stay usable on the reference viewport', async ({
  page,
}) => {
  await signIn(page);
  const name = uniqueLabel('Library video');
  await createProject(page, name);

  await page.goto('/video-studio', { waitUntil: 'networkidle' });
  await expect(page.getByRole('heading', { level: 1, name: 'Video Studio' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'New video project' })).toBeVisible();
  await expect(page.getByRole('link', { name })).toBeVisible();
  await expectNoHorizontalOverflow(page);
});

function framePng(width = 16, height = 16): Buffer {
  const bytes = Buffer.alloc(33);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(bytes, 0);
  bytes.writeUInt32BE(13, 8);
  bytes.write('IHDR', 12, 'ascii');
  bytes.writeUInt32BE(width, 16);
  bytes.writeUInt32BE(height, 20);
  bytes[24] = 8;
  bytes[25] = 6;
  return bytes;
}

async function upload(
  page: Page,
  conversationId: string,
  name: string,
  mimeType: string,
  file: Buffer,
): Promise<string> {
  const response = await page.request.post('/api/attachments', {
    multipart: { conversationId, file: { name, mimeType, buffer: file } },
  });
  expect(response.status()).toBe(201);
  const body = (await response.json()) as { attachment: { id: string } };
  return body.attachment.id;
}

test('narration audio, derived media and export presets stay owner-scoped', async ({ page }) => {
  await signIn(page);
  const project = await createProject(page, uniqueLabel('Production pipeline'));
  const detail = await page.request.get(`/api/video-studio/projects/${project.id}`);
  expect(detail.status()).toBe(200);
  const projectBody = (await detail.json()) as { project: { conversationId: string } };

  const crossOrigin = await page.request.post(
    `/api/video-studio/projects/${project.id}/narration`,
    {
      data: { title: 'Blocked', body: 'Blocked.', source: 'owner' },
      headers: { origin: 'https://attacker.example' },
    },
  );
  expect(crossOrigin.status()).toBe(403);

  const scriptResponse = await page.request.post(
    `/api/video-studio/projects/${project.id}/narration`,
    { data: { title: 'Opening read', body: 'A silver horizon.', source: 'owner' } },
  );
  expect(scriptResponse.status()).toBe(201);
  const script = (await scriptResponse.json()) as { script: { id: string } };
  const accepted = await page.request.patch(
    `/api/video-studio/projects/${project.id}/narration/${script.script.id}`,
    { data: { status: 'accepted' } },
  );
  expect(accepted.status()).toBe(200);

  const generate = await page.request.post(
    `/api/video-studio/projects/${project.id}/narration/${script.script.id}/generate`,
    { data: { voice: 'Kore' } },
  );
  expect(generate.status()).toBe(409);
  expect((await generate.json()) as { error: { code: string } }).toMatchObject({
    error: { code: 'conflict' },
  });

  const audioId = await upload(
    page,
    projectBody.project.conversationId,
    'voice.wav',
    'audio/wav',
    makeWav(1),
  );
  const linked = await page.request.post(`/api/video-studio/projects/${project.id}/assets`, {
    data: { attachmentId: audioId },
  });
  expect(linked.status()).toBe(200);
  const imported = await page.request.post(
    `/api/video-studio/projects/${project.id}/narration/import`,
    { data: { attachmentId: audioId, scriptId: script.script.id } },
  );
  expect(imported.status()).toBe(201);
  const importedBody = (await imported.json()) as {
    project: { narration: Array<{ audio: Array<{ kind: string; format: string }> }> };
  };
  expect(importedBody.project.narration[0]?.audio[0]).toMatchObject({
    kind: 'imported',
    format: 'wav',
  });

  const videoId = await upload(
    page,
    projectBody.project.conversationId,
    'source.mp4',
    'video/mp4',
    MP4,
  );
  await page.request.post(`/api/video-studio/projects/${project.id}/assets`, {
    data: { attachmentId: videoId },
  });
  const frameId = await upload(
    page,
    projectBody.project.conversationId,
    'poster.png',
    'image/png',
    framePng(),
  );
  const derived = await page.request.post(`/api/video-studio/projects/${project.id}/derived`, {
    data: {
      sourceAttachmentId: videoId,
      attachmentId: frameId,
      kind: 'thumbnail',
      timeSeconds: 0.4,
      width: 16,
      height: 16,
    },
  });
  expect(derived.status()).toBe(201);
  const derivedBody = (await derived.json()) as {
    project: { derivedAssets: Array<{ id: string; method: string; selected: boolean }> };
  };
  expect(derivedBody.project.derivedAssets[0]?.method).toBe('browser_canvas');
  const selected = await page.request.patch(
    `/api/video-studio/projects/${project.id}/derived/${derivedBody.project.derivedAssets[0]!.id}`,
    { data: { selected: true } },
  );
  expect(selected.status()).toBe(200);

  await page.goto(`/video-studio/${project.id}`, { waitUntil: 'networkidle' });
  const tabs = page.getByRole('navigation', { name: 'Video workspace sections' });
  await tabs.getByRole('button', { name: /Narration/ }).click();
  await expect(page.getByRole('heading', { name: 'Narration' })).toBeVisible();
  await expect(page.getByText(/server speech: unavailable/)).toBeVisible();
  await expectNoHorizontalOverflow(page);

  await tabs.getByRole('button', { name: /Media/ }).click();
  await expect(page.getByRole('heading', { name: 'Thumbnails and filmstrips' })).toBeVisible();
  await expect(page.getByText('Selected thumbnail')).toBeVisible();
  await expectNoHorizontalOverflow(page);

  await tabs.getByRole('button', { name: /Export/ }).click();
  await expect(page.getByLabel('Preset')).toBeVisible();
  await expectNoHorizontalOverflow(page);
});

test('an uploaded MP4 can be imported as a timeline scene', async ({ page }) => {
  await signIn(page);
  const name = uniqueLabel('Video upload');
  const project = await createProject(page, name);

  await page.goto(`/video-studio/${project.id}`, { waitUntil: 'networkidle' });
  const tabs = page.getByRole('navigation', { name: 'Video workspace sections' });
  await tabs.getByRole('button', { name: /Media/ }).click();
  await page.getByLabel('Upload project media').setInputFiles({
    name: 'browser-sample.mp4',
    mimeType: 'video/mp4',
    buffer: MP4,
  });
  await expect(page.getByText('browser-sample.mp4 uploaded into this project.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Add scene', exact: true })).toBeVisible();

  await page.getByRole('button', { name: 'Add scene', exact: true }).click();
  await page.getByRole('button', { name: 'Save version' }).click();
  await expect(page.getByText('Saved as version 2.')).toBeVisible();
  await expectNoHorizontalOverflow(page);

  const detail = await page.request.get(`/api/video-studio/projects/${project.id}`);
  expect(detail.status()).toBe(200);
  const body = (await detail.json()) as {
    project: {
      timeline: {
        tracks: Array<{ kind: string; clips: Array<{ type: string; assetId: string | null }> }>;
      };
    };
  };
  const visual = body.project.timeline.tracks.find((track) => track.kind === 'visual');
  expect(visual?.clips.some((clip) => clip.type === 'video' && clip.assetId)).toBe(true);
});

test('the browser records a verified WebM export', async ({ page }) => {
  test.skip(
    (page.viewportSize()?.width ?? 0) < 1000,
    'browser export is verified once on desktop; responsive routes cover smaller viewports',
  );
  await signIn(page);
  const name = uniqueLabel('Video export');
  const project = await createProject(page, name);
  await saveBlankScene(page, project.id);

  await page.goto(`/video-studio/${project.id}`, { waitUntil: 'networkidle' });
  const tabs = page.getByRole('navigation', { name: 'Video workspace sections' });
  await tabs.getByRole('button', { name: /Export/ }).click();
  await expect(page.getByRole('heading', { name: 'Export', exact: true })).toBeVisible();
  const exportButton = page.getByRole('button', { name: 'Export video' });
  await expect(exportButton).toBeEnabled({ timeout: 5_000 });
  await exportButton.click();
  await expect(page.getByText(/Export recorded\./)).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText(/dimensions verified/).first()).toBeVisible();
  await expectNoHorizontalOverflow(page);

  const detail = await page.request.get(`/api/video-studio/projects/${project.id}`);
  expect(detail.status()).toBe(200);
  const body = (await detail.json()) as {
    project: {
      exports: Array<{
        format: string;
        width: number;
        height: number;
        verification: { container: string; dimensions: string; duration: string };
      }>;
    };
  };
  expect(body.project.exports).toHaveLength(1);
  expect(body.project.exports[0]).toMatchObject({
    width: 320,
    height: 180,
    verification: { container: 'webm', dimensions: 'verified' },
  });
});

test('the browser mixes an uploaded audio clip into a WebM export', async ({ page }) => {
  test.skip(
    (page.viewportSize()?.width ?? 0) < 1000,
    'browser export is verified once on desktop; responsive routes cover smaller viewports',
  );
  await signIn(page);
  const name = uniqueLabel('Video audio');
  const project = await createProject(page, name);
  const detail = await page.request.get(`/api/video-studio/projects/${project.id}`);
  const { project: detailProject } = (await detail.json()) as {
    project: { conversationId: string };
  };
  const uploaded = await page.request.post('/api/attachments', {
    multipart: {
      conversationId: detailProject.conversationId,
      file: {
        name: 'tone.wav',
        mimeType: 'audio/wav',
        buffer: makeWav(),
      },
    },
  });
  expect(uploaded.status()).toBe(201);
  const { attachment } = (await uploaded.json()) as { attachment: { id: string } };
  await timelineWithAudio(page, project.id, attachment.id);

  await page.goto(`/video-studio/${project.id}`, { waitUntil: 'networkidle' });
  const tabs = page.getByRole('navigation', { name: 'Video workspace sections' });
  await tabs.getByRole('button', { name: /Export/ }).click();
  const exportButton = page.getByRole('button', { name: 'Export video' });
  await expect(exportButton).toBeEnabled({ timeout: 5_000 });
  await expect(page.getByText(/1 audio clip will be mixed/)).toBeVisible();
  await exportButton.click();
  await expect(page.getByText(/Export recorded\./)).toBeVisible({ timeout: 30_000 });

  const exported = await page.request.get(`/api/video-studio/projects/${project.id}`);
  const body = (await exported.json()) as {
    project: { exports: Array<{ url: string; mimeType: string }> };
  };
  expect(body.project.exports).toHaveLength(1);
  const file = await page.request.get(body.project.exports[0]!.url);
  expect(file.status()).toBe(200);
  const bytes = await file.body();
  expect(bytes.includes('A_OPUS') || bytes.includes('A_VORBIS')).toBe(true);
});

test('the library paginates beyond the first page', async ({ page }) => {
  test.skip(
    (page.viewportSize()?.width ?? 0) < 1000,
    'pagination is verified once on desktop; responsive routes cover smaller viewports',
  );
  await signIn(page);
  const prefix = uniqueLabel('Paged video');
  for (let index = 0; index < 25; index += 1) {
    await createProject(page, `${prefix} ${String(index).padStart(2, '0')}`);
  }

  await page.goto('/video-studio', { waitUntil: 'networkidle' });
  await page.getByLabel('Search videos').fill(prefix);
  await page.getByLabel('Sort videos').selectOption('name');
  await page.getByRole('button', { name: 'Apply' }).click();
  await expect(page.getByText('25 projects in this view.')).toBeVisible();
  await expect(page.getByRole('link', { name: `${prefix} 24` })).toHaveCount(0);

  await page.getByRole('button', { name: /Load more/ }).click();
  await expect(page.getByRole('link', { name: `${prefix} 24` })).toBeVisible();
  await expectNoHorizontalOverflow(page);
});
