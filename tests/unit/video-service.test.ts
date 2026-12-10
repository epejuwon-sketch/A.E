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
import {
  createStudioRepository,
  createStudioService,
  type StudioService,
} from '@/lib/modules/studio';
import type { VideoTimelineDocument } from '@/lib/modules/video/types';
import type { WaterflowBus } from '@/lib/modules/waterflow/bus';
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
): VideoService {
  const multimodalRepo = createMultimodalRepository({ db });
  const multimodal = {
    getAsset: (ownerId: string, attachmentId: string) =>
      multimodalRepo.getAsset(ownerId, attachmentId),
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
    attachments,
    conversations,
    multimodal,
    studio:
      studioService ??
      ({
        projectDetail: studioProjectDetail ?? (() => null),
      } as unknown as Pick<StudioService, 'projectDetail'>),
    bus,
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
