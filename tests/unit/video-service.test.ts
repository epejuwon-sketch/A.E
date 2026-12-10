// @vitest-environment node
import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { openDatabase, runMigrations } from '@/lib/db';
import { createAttachmentRepository, type AttachmentRepository } from '@/lib/modules/attachments';
import {
  createSqliteConversationRepository,
  type ConversationRepository,
} from '@/lib/modules/conversation';
import type { IntelligenceProvider } from '@/lib/modules/intelligence';
import type { MultimodalService } from '@/lib/modules/multimodal';
import { createMultimodalRepository } from '@/lib/modules/multimodal/repository';
import { createVideoRepository, createVideoService, type VideoService } from '@/lib/modules/video';
import { createVideoProductionRepository } from '@/lib/modules/video/production-repository';
import {
  createStudioRepository,
  createStudioService,
  type StudioService,
} from '@/lib/modules/studio';
import type { VideoTimelineDocument } from '@/lib/modules/video/types';
import type { WaterflowBus } from '@/lib/modules/waterflow/bus';
import { getServerEnv } from '@/lib/platform/env';
import { ConflictError, ValidationError } from '@/lib/platform/errors';

const OWNER = 'owner';
const OTHER = 'someone-else';
const PNG = new Uint8Array(
  Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Wl2n0cAAAAASUVORK5CYII=',
    'base64',
  ),
);
const MP4 = new Uint8Array(
  readFileSync(path.join(process.cwd(), 'tests/fixtures/browser-sample.mp4')),
);
const WEBM = new Uint8Array(
  readFileSync(path.join(process.cwd(), 'tests/fixtures/browser-sample.webm')),
);

function framePng(width = 16, height = 16): Uint8Array {
  const bytes = Buffer.alloc(33);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(bytes, 0);
  bytes.writeUInt32BE(13, 8);
  bytes.write('IHDR', 12, 'ascii');
  bytes.writeUInt32BE(width, 16);
  bytes.writeUInt32BE(height, 20);
  bytes[24] = 8;
  bytes[25] = 6;
  return new Uint8Array(bytes);
}

function wav(seconds = 1): Uint8Array {
  const sampleRate = 8_000;
  const channels = 1;
  const bits = 16;
  const dataSize = Math.round(sampleRate * seconds) * channels * (bits / 8);
  const bytes = Buffer.alloc(44 + dataSize);
  bytes.write('RIFF', 0, 'ascii');
  bytes.writeUInt32LE(36 + dataSize, 4);
  bytes.write('WAVE', 8, 'ascii');
  bytes.write('fmt ', 12, 'ascii');
  bytes.writeUInt32LE(16, 16);
  bytes.writeUInt16LE(1, 20);
  bytes.writeUInt16LE(channels, 22);
  bytes.writeUInt32LE(sampleRate, 24);
  bytes.writeUInt32LE(sampleRate * channels * (bits / 8), 28);
  bytes.writeUInt16LE(channels * (bits / 8), 32);
  bytes.writeUInt16LE(bits, 34);
  bytes.write('data', 36, 'ascii');
  bytes.writeUInt32LE(dataSize, 40);
  return new Uint8Array(bytes);
}

let db: DatabaseSync;
let root: string;
let conversations: ConversationRepository;
let attachments: AttachmentRepository;
let topics: string[];
let ids: number;

function sceneTimeline(
  base: VideoTimelineDocument,
  assetId: string,
  options: { start?: number; duration?: number; text?: string } = {},
): VideoTimelineDocument {
  return {
    ...base,
    tracks: base.tracks.map((track) => {
      if (track.kind === 'visual') {
        return {
          ...track,
          clips: [
            {
              id: randomUUID(),
              type: 'image',
              assetId,
              start: options.start ?? 0,
              duration: options.duration ?? 2,
              transition: { kind: 'fade', duration: 0.4 },
              fit: 'cover',
              radius: 0,
              opacity: 1,
              motion: { preset: 'ken_burns', inDuration: 0.5, outDuration: 0.5 },
              scene: {
                title: 'Opening',
                description: 'A restrained silver horizon.',
                notes: '',
              },
            },
          ],
        };
      }
      if (track.kind === 'text' && options.text) {
        return {
          ...track,
          clips: [
            {
              id: randomUUID(),
              type: 'text',
              text: options.text,
              start: 0.2,
              duration: 1.5,
              transition: { kind: 'cut', duration: 0 },
              fontFamily: 'orbitron',
              fontSize: 48,
              fontWeight: 600,
              color: '#f1f2f4',
              backgroundColor: null,
              align: 'center',
              position: 'lower',
              lineHeight: 1.1,
              motion: { preset: 'fade', inDuration: 0.3, outDuration: 0.3 },
            },
          ],
        };
      }
      return track;
    }),
  };
}

function makeService(
  provider = {
    status: () =>
      Promise.resolve({
        id: 'gemini',
        displayName: 'Gemini',
        state: 'unconfigured',
        verified: false,
        usable: false,
        detail: 'No key.',
        model: 'gemini-test',
      }),
  } as unknown as IntelligenceProvider,
  studioProjectDetail?: (ownerId: string, id: string) => unknown,
  studioService?: Pick<StudioService, 'projectDetail'>,
  options: {
    env?: () => ReturnType<typeof getServerEnv>;
    multimodal?: Partial<MultimodalService>;
  } = {},
): VideoService {
  const multimodalRepo = createMultimodalRepository({ db });
  const multimodal = {
    getAsset: (ownerId: string, attachmentId: string) =>
      multimodalRepo.getAsset(ownerId, attachmentId),
    ...(options.multimodal ?? {}),
  } as unknown as MultimodalService;
  const bus = {
    publish: (envelope: { topic: string }) => {
      topics.push(envelope.topic);
      return Promise.resolve();
    },
  } as unknown as WaterflowBus;
  return createVideoService({
    provider,
    repository: createVideoRepository({ db, generateId: () => randomUUID() }),
    production: createVideoProductionRepository({ db, generateId: () => randomUUID() }),
    attachments,
    conversations,
    multimodal,
    studio:
      studioService ??
      ({
        projectDetail: studioProjectDetail ?? (() => null),
      } as unknown as Pick<StudioService, 'projectDetail'>),
    bus,
    ...(options.env ? { env: options.env } : {}),
    now: () => new Date('2026-02-03T10:00:00.000Z'),
  });
}

beforeEach(async () => {
  db = openDatabase(':memory:');
  runMigrations(db);
  root = await mkdtemp(path.join(tmpdir(), 'ae-video-'));
  ids = 0;
  topics = [];
  conversations = createSqliteConversationRepository({
    db,
    now: () => '2026-02-03T10:00:00.000Z',
    generateId: () => `conversation-${++ids}`,
  });
  attachments = createAttachmentRepository({
    db,
    root,
    now: () => '2026-02-03T10:00:00.000Z',
    generateId: () => randomUUID(),
  });
});

afterEach(async () => {
  db.close();
  await rm(root, { recursive: true, force: true });
});

describe('Video Studio service', () => {
  it('creates owner-scoped projects, saves immutable scene versions and restores them', async () => {
    const service = makeService();
    const project = await service.createProject(OWNER, {
      name: 'Launch film',
      description: 'A minimal launch sequence.',
      brief: 'Silver light, no claims.',
      templateId: 'custom',
      width: 320,
      height: 180,
      fps: 30,
    });
    expect(project.conversationId).toMatch(/^conversation-/);
    expect(project.currentVersion).toBe(1);
    expect(project.timeline.tracks.map((track) => track.kind)).toEqual(['visual', 'text', 'audio']);
    expect(service.listProjects(OWNER, { status: 'all' }).total).toBe(1);
    expect(service.listProjects(OTHER, { status: 'all' }).total).toBe(0);
    expect(topics).toContain('video.project.created');

    const image = await attachments.create({
      ownerId: OWNER,
      conversationId: project.conversationId,
      name: 'frame.png',
      mimeType: 'image/png',
      bytes: PNG,
    });
    const detail = await service.projectDetail(OWNER, project.id);
    expect(detail?.assets.map((entry) => entry.asset.id)).toContain(image.id);

    const timeline = sceneTimeline(project.timeline, image.id, { text: 'A E' });
    const saved = await service.updateProject(OWNER, project.id, {
      timeline,
      expectedVersion: 1,
    });
    expect(saved.currentVersion).toBe(2);
    expect(saved.durationSeconds).toBe(2);
    expect(saved.sceneCount).toBe(1);
    expect(saved.clipCount).toBe(2);
    expect(saved.sourceAssetIds).toEqual([image.id]);
    expect(saved.versions.map((version) => version.version)).toEqual([2, 1]);
    expect(topics).toContain('video.timeline.version.saved');

    const restored = await service.restoreVersion(OWNER, project.id, 1);
    expect(restored.currentVersion).toBe(3);
    expect(restored.sceneCount).toBe(0);
    expect(topics).toContain('video.timeline.version.restored');

    await expect(
      service.updateProject(OWNER, project.id, {
        timeline: sceneTimeline(restored.timeline, image.id),
        expectedVersion: 1,
      }),
    ).rejects.toBeInstanceOf(ConflictError);
  });

  it('rejects unlinked assets, overlapping clips and another owner', async () => {
    const service = makeService();
    const project = await service.createProject(OWNER, {
      name: 'Boundary test',
      templateId: 'custom',
      width: 320,
      height: 180,
      fps: 30,
    });
    const outsider = await service.createProject(OTHER, {
      name: 'Other film',
      templateId: 'custom',
      width: 320,
      height: 180,
      fps: 30,
    });
    const foreignImage = await attachments.create({
      ownerId: OTHER,
      conversationId: outsider.conversationId,
      name: 'foreign.png',
      mimeType: 'image/png',
      bytes: PNG,
    });
    await expect(
      service.updateProject(OWNER, project.id, {
        timeline: sceneTimeline(project.timeline, foreignImage.id),
        expectedVersion: 1,
      }),
    ).rejects.toBeInstanceOf(ValidationError);
    await expect(service.projectDetail(OTHER, project.id)).resolves.toBeNull();
    expect(service.deleteProject(OTHER, project.id)).toBe(false);

    const image = await attachments.create({
      ownerId: OWNER,
      conversationId: project.conversationId,
      name: 'frame.png',
      mimeType: 'image/png',
      bytes: PNG,
    });
    const overlapping = sceneTimeline(project.timeline, image.id);
    const track = overlapping.tracks.find((entry) => entry.kind === 'visual');
    if (!track) throw new Error('Missing visual track');
    track.clips.push({
      ...track.clips[0]!,
      id: randomUUID(),
      start: 1,
    });
    await expect(
      service.updateProject(OWNER, project.id, {
        timeline: overlapping,
        expectedVersion: 1,
      }),
    ).rejects.toBeInstanceOf(ValidationError);
  });

  it('links media from another conversation, records a verified VP9/MP4 export and is idempotent', async () => {
    const service = makeService();
    const project = await service.createProject(OWNER, {
      name: 'Export test',
      templateId: 'custom',
      width: 320,
      height: 180,
      fps: 30,
    });
    const otherConversation = await conversations.create(OWNER, { title: 'Media' });
    const image = await attachments.create({
      ownerId: OWNER,
      conversationId: otherConversation.id,
      name: 'linked.png',
      mimeType: 'image/png',
      bytes: PNG,
    });
    const linked = await service.linkAsset(OWNER, project.id, image.id);
    expect(linked.assets.find((entry) => entry.asset.id === image.id)).toMatchObject({
      linked: true,
      source: 'linked',
    });
    expect(topics).toContain('video.asset.linked');

    const saved = await service.updateProject(OWNER, project.id, {
      timeline: sceneTimeline(project.timeline, image.id, { duration: 1 }),
      expectedVersion: 1,
    });
    const video = await attachments.create({
      ownerId: OWNER,
      conversationId: project.conversationId,
      name: 'export.mp4',
      mimeType: 'video/mp4',
      bytes: MP4,
    });
    const exported = await service.recordExport(OWNER, project.id, {
      attachmentId: video.id,
      projectVersion: saved.currentVersion,
      format: 'mp4',
      width: 320,
      height: 180,
      fps: 30,
      durationSeconds: 1,
    });
    expect(exported.verification).toEqual({
      container: 'mp4',
      mimeType: 'verified',
      dimensions: 'verified',
      duration: 'verified',
      audio: 'absent',
      audioTracks: 0,
      videoTracks: 1,
    });
    expect(exported.width).toBe(320);
    expect(exported.height).toBe(180);
    expect(topics).toContain('video.export.completed');
    const again = await service.recordExport(OWNER, project.id, {
      attachmentId: video.id,
      projectVersion: saved.currentVersion,
      format: 'mp4',
      width: 320,
      height: 180,
      fps: 30,
      durationSeconds: 1,
    });
    expect(again.id).toBe(exported.id);

    const webm = await attachments.create({
      ownerId: OWNER,
      conversationId: project.conversationId,
      name: 'export.webm',
      mimeType: 'video/webm',
      bytes: WEBM,
    });
    const webmExport = await service.recordExport(OWNER, project.id, {
      attachmentId: webm.id,
      projectVersion: saved.currentVersion,
      format: 'webm',
      width: 320,
      height: 180,
      fps: 30,
      durationSeconds: 1,
    });
    expect(webmExport.verification.container).toBe('webm');
    expect(webmExport.verification.dimensions).toBe('verified');
  });

  it('uses a linked Creative Studio conversation as a read-only asset source', async () => {
    const multimodalRepo = createMultimodalRepository({ db });
    const multimodal = {
      getAsset: (ownerId: string, attachmentId: string) =>
        multimodalRepo.getAsset(ownerId, attachmentId),
    } as unknown as MultimodalService;
    const bus = {
      publish: () => Promise.resolve(),
    } as unknown as WaterflowBus;
    const studioService = createStudioService({
      repository: createStudioRepository({ db }),
      attachments,
      conversations,
      multimodal,
      bus,
      now: () => new Date('2026-02-03T10:00:00.000Z'),
    });
    const studioProject = await studioService.createProject(OWNER, { name: 'Studio project' });
    const studioImage = await attachments.create({
      ownerId: OWNER,
      conversationId: studioProject.conversationId,
      name: 'studio.png',
      mimeType: 'image/png',
      bytes: PNG,
    });
    const service = makeService(undefined, undefined, studioService);
    const project = await service.createProject(OWNER, {
      name: 'From Studio',
      templateId: 'custom',
      width: 320,
      height: 180,
      fps: 30,
      studioProjectId: studioProject.id,
    });
    const detail = await service.projectDetail(OWNER, project.id);
    expect(detail?.assets.find((entry) => entry.asset.id === studioImage.id)?.source).toBe(
      'studio_project',
    );
    const saved = await service.updateProject(OWNER, project.id, {
      timeline: sceneTimeline(project.timeline, studioImage.id),
      expectedVersion: 1,
    });
    expect(saved.sourceAssetIds).toEqual([studioImage.id]);
  });

  it('converts a provider storyboard into a draft and refuses without a usable provider', async () => {
    const provider = {
      status: () =>
        Promise.resolve({
          id: 'gemini',
          displayName: 'Gemini',
          state: 'connected',
          verified: true,
          usable: true,
          detail: 'OK',
          model: 'gemini-test',
        }),
      generate: () =>
        Promise.resolve({
          text: '{"scenes":[{"title":"Open","description":"A silver frame.","durationSeconds":2,"visualDirection":"Slow push in."}]}',
          provider: 'gemini',
          model: 'gemini-test',
          usage: null,
          finishReason: 'stop',
        }),
    } as unknown as IntelligenceProvider;
    const service = makeService(provider);
    const project = await service.createProject(OWNER, {
      name: 'Draft film',
      brief: 'A quiet product reveal.',
      templateId: 'custom',
      width: 320,
      height: 180,
      fps: 30,
    });
    const result = await service.assist(OWNER, project.id, { mode: 'outline' });
    expect(result.outline?.[0]?.title).toBe('Open');
    expect(result.provider).toBe('gemini');
    expect(topics).toContain('video.assistant.completed');

    const unconfigured = makeService();
    await expect(unconfigured.assist(OWNER, project.id, { mode: 'titles' })).rejects.toBeInstanceOf(
      ConflictError,
    );
  });

  it('versions, accepts and guards scene narration scripts', async () => {
    const service = makeService();
    const project = await service.createProject(OWNER, {
      name: 'Narration film',
      templateId: 'custom',
      width: 320,
      height: 180,
      fps: 30,
    });
    const image = await attachments.create({
      ownerId: OWNER,
      conversationId: project.conversationId,
      name: 'scene.png',
      mimeType: 'image/png',
      bytes: PNG,
    });
    const saved = await service.updateProject(OWNER, project.id, {
      timeline: sceneTimeline(project.timeline, image.id, { duration: 2 }),
      expectedVersion: 1,
    });
    const sceneId = saved.timeline.tracks
      .flatMap((track) => track.clips)
      .find((clip) => clip.type === 'image')?.id;
    expect(sceneId).toBeTruthy();

    const script = await service.createNarration(OWNER, project.id, {
      title: 'Opening line',
      body: '  A quiet silver horizon.  ',
      sceneClipId: sceneId,
      source: 'owner',
    });
    expect(script.versions[0]?.body).toBe('A quiet silver horizon.');
    expect(script.estimatedSeconds).toBeGreaterThan(0);
    expect(topics).toContain('video.narration.script.created');

    const accepted = await service.updateNarration(OWNER, project.id, script.id, {
      body: 'A quiet silver horizon, held for a breath.',
      status: 'accepted',
    });
    const acceptedScript = accepted.narration.find((entry) => entry.id === script.id);
    expect(acceptedScript?.status).toBe('accepted');
    expect(acceptedScript?.currentVersion).toBe(2);
    expect(acceptedScript?.sceneTitle).toBe('Opening');
    expect(topics).toContain('video.narration.accepted');

    const revised = await service.updateNarration(OWNER, project.id, script.id, {
      body: 'A quiet silver horizon, revised.',
    });
    expect(revised.narration.find((entry) => entry.id === script.id)?.status).toBe('draft');

    await expect(
      service.createNarration(OWNER, project.id, {
        title: 'Duplicate scene narration',
        body: 'Another line.',
        sceneClipId: sceneId,
        source: 'owner',
      }),
    ).rejects.toBeInstanceOf(ConflictError);

    await expect(
      service.createNarration(OWNER, project.id, {
        title: 'Wrong scene',
        body: 'Unknown scene.',
        sceneClipId: randomUUID(),
        source: 'owner',
      }),
    ).rejects.toBeInstanceOf(ValidationError);
  });

  it('imports real WAV narration and records validated derived frames', async () => {
    const service = makeService();
    const project = await service.createProject(OWNER, {
      name: 'Derived work',
      templateId: 'custom',
      width: 320,
      height: 180,
      fps: 30,
    });
    const audio = await attachments.create({
      ownerId: OWNER,
      conversationId: project.conversationId,
      name: 'read-aloud.wav',
      mimeType: 'audio/wav',
      bytes: wav(1),
    });
    await service.linkAsset(OWNER, project.id, audio.id);
    const imported = await service.importNarrationAudio(OWNER, project.id, {
      attachmentId: audio.id,
    });
    expect(imported.narrationAudio).toHaveLength(1);
    expect(imported.narrationAudio[0]).toMatchObject({
      attachmentId: audio.id,
      kind: 'imported',
      format: 'wav',
    });
    expect(imported.narrationAudio[0]?.durationSeconds).toBeCloseTo(1, 2);
    expect(topics).toContain('video.narration.audio.imported');

    const script = await service.createNarration(OWNER, project.id, {
      title: 'Imported read',
      body: '',
      sceneClipId: null,
      source: 'owner',
    });
    const attached = await service.importNarrationAudio(OWNER, project.id, {
      attachmentId: audio.id,
      scriptId: script.id,
    });
    expect(attached.narrationAudio).toHaveLength(1);
    expect(attached.narration[0]?.audio).toHaveLength(1);
    expect(attached.narration[0]?.audio[0]?.kind).toBe('imported');

    const video = await attachments.create({
      ownerId: OWNER,
      conversationId: project.conversationId,
      name: 'source.mp4',
      mimeType: 'video/mp4',
      bytes: MP4,
    });
    await service.linkAsset(OWNER, project.id, video.id);
    const frame = await attachments.create({
      ownerId: OWNER,
      conversationId: project.conversationId,
      name: 'thumb.jpg',
      mimeType: 'image/png',
      bytes: framePng(32, 18),
    });
    const withThumb = await service.recordDerived(OWNER, project.id, {
      sourceAttachmentId: video.id,
      attachmentId: frame.id,
      kind: 'thumbnail',
      timeSeconds: 0.4,
      width: 32,
      height: 18,
    });
    expect(withThumb.derivedAssets).toHaveLength(1);
    expect(withThumb.derivedAssets[0]).toMatchObject({
      sourceAttachmentId: video.id,
      attachmentId: frame.id,
      kind: 'thumbnail',
      method: 'browser_canvas',
      selected: false,
    });
    expect(withThumb.derivedAssets[0]?.url).toContain(frame.id);
    expect(topics).toContain('video.thumbnail.created');

    const selected = await service.selectDerived(
      OWNER,
      project.id,
      withThumb.derivedAssets[0]!.id,
      true,
    );
    expect(selected.derivedAssets[0]?.selected).toBe(true);
    expect(topics).toContain('video.thumbnail.selected');

    const wrongSize = await attachments.create({
      ownerId: OWNER,
      conversationId: project.conversationId,
      name: 'wrong.png',
      mimeType: 'image/png',
      bytes: framePng(16, 16),
    });
    await expect(
      service.recordDerived(OWNER, project.id, {
        sourceAttachmentId: video.id,
        attachmentId: wrongSize.id,
        kind: 'thumbnail',
        timeSeconds: 0.4,
        width: 32,
        height: 18,
      }),
    ).rejects.toBeInstanceOf(ValidationError);
  });

  it('stores generated speech only after a validated WAV artifact', async () => {
    const speech = wav(1);
    const provider = {
      status: () =>
        Promise.resolve({
          id: 'gemini',
          displayName: 'Gemini',
          state: 'connected',
          verified: true,
          usable: true,
          detail: 'Connected.',
          model: 'gemini-test',
          modalities: [
            {
              modality: 'audio',
              direction: 'output',
              state: 'verified',
              providerSupported: true,
              configured: true,
              available: true,
              formats: ['audio/wav'],
              maxBytes: null,
              maxDurationSeconds: null,
              permissions: [],
              limitations: [],
            },
          ],
        }),
      generateSpeech: () =>
        Promise.resolve({
          provider: 'gemini',
          model: 'gemini-tts-test',
          speech: {
            mimeType: 'audio/wav',
            data: Buffer.from(speech).toString('base64'),
            format: 'wav',
            sampleRate: 8_000,
            channels: 1,
            durationSeconds: 1,
            voice: 'Kore',
            language: null,
          },
        }),
    } as unknown as IntelligenceProvider;
    const env = () => ({ ...getServerEnv(), GEMINI_TTS_MODEL: 'gemini-tts-test' });
    const service = makeService(provider, undefined, undefined, {
      env,
      multimodal: {
        recordGeneratedAudio: (async (input: {
          ownerId: string;
          conversationId: string;
          name: string;
          bytes: Uint8Array;
        }) => {
          const record = await attachments.create({
            ownerId: input.ownerId,
            conversationId: input.conversationId,
            name: input.name,
            mimeType: 'audio/wav',
            bytes: input.bytes,
          });
          await attachments.markReady(input.ownerId, record.id);
          return record;
        }) as unknown as MultimodalService['recordGeneratedAudio'],
      },
    });
    const project = await service.createProject(OWNER, {
      name: 'Speech film',
      templateId: 'custom',
      width: 320,
      height: 180,
      fps: 30,
    });
    const script = await service.createNarration(OWNER, project.id, {
      title: 'Read me',
      body: 'Silver light over still water.',
      sceneClipId: null,
      source: 'owner',
    });
    await service.updateNarration(OWNER, project.id, script.id, { status: 'accepted' });
    const result = await service.generateNarrationAudio({
      ownerId: OWNER,
      projectId: project.id,
      scriptId: script.id,
      voice: 'Kore',
      jobId: randomUUID(),
    });
    expect(result.audio.kind).toBe('generated');
    expect(result.audio.format).toBe('wav');
    expect(result.audio.durationSeconds).toBeCloseTo(1, 2);
    expect(result.provider).toBe('gemini');
    expect(result.model).toBe('gemini-tts-test');
    expect(topics).toContain('video.narration.audio.generated');
    const detail = await service.projectDetail(OWNER, project.id);
    expect(detail?.narration[0]?.audio).toHaveLength(1);
  });

  it('refuses speech generation when no TTS model is configured', async () => {
    const service = makeService();
    const project = await service.createProject(OWNER, {
      name: 'No speech',
      templateId: 'custom',
      width: 320,
      height: 180,
      fps: 30,
    });
    const script = await service.createNarration(OWNER, project.id, {
      title: 'Read me later',
      body: 'A line without a configured voice.',
      sceneClipId: null,
      source: 'owner',
    });
    await service.updateNarration(OWNER, project.id, script.id, { status: 'accepted' });
    await expect(
      service.generateNarrationAudio({
        ownerId: OWNER,
        projectId: project.id,
        scriptId: script.id,
        voice: 'Kore',
        jobId: randomUUID(),
      }),
    ).rejects.toBeInstanceOf(ConflictError);
  });

  it('soft-deletes projects and hides their versions and exports', async () => {
    const service = makeService();
    const project = await service.createProject(OWNER, {
      name: 'Delete me',
      templateId: 'custom',
      width: 320,
      height: 180,
      fps: 30,
    });
    expect(service.deleteProject(OWNER, project.id)).toBe(true);
    await expect(service.projectDetail(OWNER, project.id)).resolves.toBeNull();
    expect(service.listProjects(OWNER, { status: 'all' }).total).toBe(0);
    expect(topics).toContain('video.project.deleted');
    expect(service.deleteProject(OWNER, project.id)).toBe(false);
  });

  it('reports honest status without claiming server encoding or provider readiness', async () => {
    const service = makeService();
    const status = await service.status(OWNER);
    expect(status.preview.state).toBe('browser_required');
    expect(status.export.serverEncoding).toBe('unavailable');
    expect(status.assistant.provider.usable).toBe(false);
    expect(status.assistant.detail).toContain('not configured');
  });
});
