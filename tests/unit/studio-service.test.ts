// @vitest-environment node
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
import type { MultimodalService } from '@/lib/modules/multimodal';
import { createMultimodalRepository } from '@/lib/modules/multimodal/repository';
import {
  createStudioRepository,
  createStudioService,
  type StudioCanvasDocument,
} from '@/lib/modules/studio';
import type { WaterflowBus } from '@/lib/modules/waterflow/bus';
import { NotFoundError, ValidationError } from '@/lib/platform/errors';

const OWNER = 'owner';
const OTHER = 'someone-else';
const PNG = new Uint8Array(
  Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Wl2n0cAAAAASUVORK5CYII=',
    'base64',
  ),
);

let db: DatabaseSync;
let root: string;
let conversations: ConversationRepository;
let attachments: AttachmentRepository;
let topics: string[];
let ids: number;

function imageDocument(assetId: string, text = 'A silver horizon'): StudioCanvasDocument {
  return {
    version: 1,
    canvas: { width: 1080, height: 1080, background: '#0b0b0e' },
    elements: [
      {
        id: randomUUID(),
        type: 'image',
        assetId,
        x: 0,
        y: 0,
        width: 1080,
        height: 1080,
        opacity: 1,
        fit: 'cover',
        radius: 0,
      },
      {
        id: randomUUID(),
        type: 'text',
        text,
        x: 80,
        y: 760,
        width: 920,
        height: 180,
        opacity: 1,
        fontFamily: 'orbitron',
        fontSize: 64,
        fontWeight: 600,
        color: '#f1f2f4',
        backgroundColor: null,
        align: 'left',
        lineHeight: 1.1,
        letterSpacing: 0,
      },
    ],
  };
}

function makeService() {
  const repo = createStudioRepository({ db });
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
  return createStudioService({
    repository: repo,
    attachments,
    conversations,
    multimodal,
    bus,
    now: () => new Date('2026-01-02T09:00:00.000Z'),
  });
}

beforeEach(async () => {
  db = openDatabase(':memory:');
  runMigrations(db);
  root = await mkdtemp(path.join(tmpdir(), 'ae-studio-'));
  ids = 0;
  topics = [];
  conversations = createSqliteConversationRepository({
    db,
    now: () => '2026-01-02T09:00:00.000Z',
    generateId: () => `conversation-${++ids}`,
  });
  attachments = createAttachmentRepository({
    db,
    root,
    now: () => '2026-01-02T09:00:00.000Z',
    generateId: () => randomUUID(),
  });
});

afterEach(async () => {
  db.close();
  await rm(root, { recursive: true, force: true });
});

describe('Creative Studio service', () => {
  it('creates an owner-scoped project, composition versions, restore and verified export', async () => {
    const service = makeService();
    const project = await service.createProject(OWNER, {
      name: 'Launch campaign',
      description: 'A private campaign visual.',
      brief: 'Restrained metallic light. Do not claim an endorsement.',
    });

    expect(project.conversationId).toMatch(/^conversation-/);
    expect(service.listProjects(OWNER, { status: 'all' }).total).toBe(1);
    expect(service.listProjects(OTHER, { status: 'all' }).total).toBe(0);

    const source = await attachments.create({
      ownerId: OWNER,
      conversationId: project.conversationId,
      name: 'source.png',
      mimeType: 'image/png',
      bytes: PNG,
    });

    const composition = service.createComposition(OWNER, project.id, {
      name: 'Primary visual',
      document: imageDocument(source.id),
    });
    expect(composition.currentVersion).toBe(1);
    expect(composition.sourceAssetIds).toEqual([source.id]);
    expect(composition.elementCount).toBe(2);

    const saved = service.saveComposition(OWNER, composition.id, {
      name: 'Primary visual',
      document: imageDocument(source.id, 'A quieter horizon'),
    });
    expect(saved.currentVersion).toBe(2);

    const versions = service.listVersions(OWNER, composition.id);
    expect(versions.map((version) => version.version)).toEqual([2, 1]);
    const restored = service.restoreComposition(OWNER, composition.id, 1);
    expect(restored.currentVersion).toBe(3);
    expect(restored.document.elements.find((element) => element.type === 'text')).toMatchObject({
      text: 'A silver horizon',
    });

    const exported = await service.recordExport(OWNER, composition.id, {
      attachmentId: source.id,
      format: 'png',
      compositionVersion: 3,
      quality: null,
    });
    expect(exported.width).toBe(1);
    expect(exported.height).toBe(1);
    expect(exported.compositionVersion).toBe(3);
    expect(exported.url).toBe(`/api/attachments/${source.id}`);

    const detail = service.projectDetail(OWNER, project.id);
    expect(detail?.compositions).toHaveLength(1);
    expect(detail?.exports).toHaveLength(1);
    expect(detail?.assets[0]?.role).toBe('composed');

    expect(topics).toContain('studio.project.created');
    expect(topics).toContain('studio.composition.created');
    expect(topics).toContain('studio.composition.version.saved');
    expect(topics).toContain('studio.composition.version.restored');
    expect(topics).toContain('studio.export.completed');
  });

  it('links reusable media without copying and enforces owner boundaries', async () => {
    const service = makeService();
    const project = await service.createProject(OWNER, { name: 'Reuse work' });
    const otherConversation = await conversations.create(OWNER, { title: 'Earlier media' });
    const reusable = await attachments.create({
      ownerId: OWNER,
      conversationId: otherConversation.id,
      name: 'reusable.png',
      mimeType: 'image/png',
      bytes: PNG,
    });

    const linked = service.linkProjectAsset(OWNER, project.id, reusable.id);
    expect(linked.linked).toBe(true);
    expect(linked.asset.id).toBe(reusable.id);

    const detail = service.projectDetail(OWNER, project.id);
    expect(detail?.assets).toHaveLength(1);
    expect(detail?.assets[0]).toMatchObject({ linked: true, role: 'linked' });

    expect(() => service.updateProject(OTHER, project.id, { name: 'Not mine' })).toThrow(
      NotFoundError,
    );
    expect(service.projectDetail(OTHER, project.id)).toBeNull();
    expect(() => service.linkProjectAsset(OTHER, project.id, reusable.id)).toThrow(NotFoundError);
  });

  it('hides compositions after project deletion and rejects duplicate element ids', async () => {
    const service = makeService();
    const project = await service.createProject(OWNER, { name: 'Archive check' });
    const source = await attachments.create({
      ownerId: OWNER,
      conversationId: project.conversationId,
      name: 'source.png',
      mimeType: 'image/png',
      bytes: PNG,
    });
    const duplicated = imageDocument(source.id);
    const first = duplicated.elements[0];
    const second = duplicated.elements[1];
    if (!first || !second) throw new Error('The fixture must contain two elements.');
    second.id = first.id;
    expect(() =>
      service.createComposition(OWNER, project.id, { name: 'Invalid', document: duplicated }),
    ).toThrow(ValidationError);

    const composition = service.createComposition(OWNER, project.id, {
      name: 'Valid',
      document: imageDocument(source.id),
    });
    expect(service.status(OWNER).compositions).toBe(1);
    expect(service.deleteProject(OWNER, project.id)).toBe(true);
    expect(service.getComposition(OWNER, composition.id)).toBeNull();
    expect(() =>
      service.saveComposition(OWNER, composition.id, { document: imageDocument(source.id) }),
    ).toThrow(NotFoundError);
    expect(service.status(OWNER).compositions).toBe(0);
  });

  it('creates, updates and safely deletes brand kits', async () => {
    const service = makeService();
    const project = await service.createProject(OWNER, { name: 'Brand work' });
    const kit = service.createBrandKit(OWNER, {
      name: 'A E signature',
      primaryColor: '#d7e1f0',
      secondaryColor: '#b9c6dc',
      headingFont: 'orbitron',
      bodyFont: 'inter',
      guidance: 'Quiet and precise.',
      layoutPreferences: { padding: 80, align: 'center' },
    });
    expect(service.listBrandKits(OWNER)).toHaveLength(1);

    const updatedProject = service.updateProject(OWNER, project.id, {
      brandKitId: kit.id,
    });
    expect(updatedProject.brandKitId).toBe(kit.id);

    const updatedKit = service.updateBrandKit(OWNER, kit.id, {
      name: 'A E signature 2',
      primaryColor: '#e4ecf8',
      secondaryColor: '#9eabc0',
      headingFont: 'oxanium',
      bodyFont: 'georgia',
      layoutPreferences: { padding: 64, align: 'left' },
    });
    expect(updatedKit.headingFont).toBe('oxanium');

    expect(service.deleteBrandKit(OTHER, kit.id)).toBe(false);
    expect(service.deleteBrandKit(OWNER, kit.id)).toBe(true);
    expect(service.projectDetail(OWNER, project.id)?.brandKit).toBeNull();
  });

  it('rejects invalid documents and mismatched export formats', async () => {
    const service = makeService();
    const project = await service.createProject(OWNER, { name: 'Validation' });
    const source = await attachments.create({
      ownerId: OWNER,
      conversationId: project.conversationId,
      name: 'source.png',
      mimeType: 'image/png',
      bytes: PNG,
    });
    expect(() =>
      service.createComposition(OWNER, project.id, {
        name: 'Broken',
        document: {
          ...imageDocument(source.id),
          canvas: { width: 10, height: 10, background: 'red' },
        },
      }),
    ).toThrow();

    const composition = service.createComposition(OWNER, project.id, {
      name: 'Valid',
      document: imageDocument(source.id),
    });
    await expect(
      service.recordExport(OWNER, composition.id, {
        attachmentId: source.id,
        format: 'jpeg',
        compositionVersion: 1,
        quality: 90,
      }),
    ).rejects.toThrow(/format/i);
  });
});
