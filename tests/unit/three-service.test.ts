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
import type { IntelligenceProvider } from '@/lib/modules/intelligence';
import type { MultimodalService } from '@/lib/modules/multimodal';
import { createMultimodalRepository } from '@/lib/modules/multimodal/repository';
import {
  createThreeRepository,
  createThreeService,
  executeThreeScript,
  sceneToScript,
  THREE_TEMPLATES,
  type ThreeService,
} from '@/lib/modules/three';
import type { WaterflowBus } from '@/lib/modules/waterflow/bus';
import { ValidationError } from '@/lib/platform/errors';

const OWNER = 'owner';
const OTHER = 'someone-else';
const PNG = new Uint8Array(
  Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Wl2n0cAAAAASUVORK5CYII=',
    'base64',
  ),
);
const GLB = (() => {
  const bytes = Buffer.alloc(20);
  bytes.write('glTF', 0, 'ascii');
  bytes.writeUInt32LE(2, 4);
  bytes.writeUInt32LE(20, 8);
  bytes.writeUInt32LE(0, 12);
  bytes.writeUInt32LE(0, 16);
  return new Uint8Array(bytes);
})();

let db: DatabaseSync;
let root: string;
let conversations: ConversationRepository;
let attachments: AttachmentRepository;
let topics: string[];
let ids: number;

function makeService(
  provider: Partial<IntelligenceProvider> = {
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
): ThreeService {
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
  return createThreeService({
    provider: provider as IntelligenceProvider,
    repository: createThreeRepository({ db, generateId: () => randomUUID() }),
    attachments,
    conversations,
    multimodal,
    bus,
    now: () => '2026-02-03T10:00:00.000Z',
  });
}

beforeEach(async () => {
  db = openDatabase(':memory:');
  runMigrations(db);
  root = await mkdtemp(path.join(tmpdir(), 'ae-three-'));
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

describe('3D Studio scene runtime', () => {
  it('compiles every built-in template and reports real metrics', () => {
    for (const template of THREE_TEMPLATES) {
      const execution = executeThreeScript(template.script);
      expect(execution.scene).toMatchObject({ version: 1 });
      const service = makeService();
      const result = service.compile({ source: template.script });
      expect(result.scene.objects.length).toBeGreaterThan(0);
      expect(result.metrics.triangleCount).toBeGreaterThan(0);
    }
  });

  it('round-trips a scene through the generated DSL without changing its meaning', () => {
    const template = THREE_TEMPLATES.find((entry) => entry.id === 'vehicle')!;
    const first = executeThreeScript(template.script).scene as Record<string, unknown>;
    const code = sceneToScript(first as never);
    const second = executeThreeScript(code).scene as {
      objects: Array<Record<string, unknown>>;
      materials: Array<Record<string, unknown>>;
      animations: unknown[];
      interactions: unknown[];
    };
    expect(second.objects).toHaveLength((first.objects as unknown[]).length);
    expect(second.materials).toHaveLength((first.materials as unknown[]).length);
    expect(second.animations).toHaveLength((first.animations as unknown[]).length);
    expect(second.interactions).toHaveLength((first.interactions as unknown[]).length);
    const names = second.objects.map((entry) => entry.name);
    expect(names).toContain('Sports car');
    expect(names).toContain('Lower body');
  });

  it('blocks host access, dynamic code and runaway loops', () => {
    expect(() => executeThreeScript('process.exit(0)')).toThrow(ValidationError);
    expect(() =>
      executeThreeScript('return this.constructor.constructor("return process")()'),
    ).toThrow(ValidationError);
    expect(() => executeThreeScript('while (true) {}')).toThrow(ValidationError);
    expect(() => executeThreeScript('box({name:"x"}); throw new Error("boom")')).toThrow(
      ValidationError,
    );
  });
});

describe('3D Studio service', () => {
  it('creates owner-scoped projects with versions and immutable restoration', async () => {
    const service = makeService();
    const project = await service.createProject(OWNER, {
      name: 'Silver GT',
      templateId: 'vehicle',
    });
    expect(project.conversationId).toMatch(/^conversation-/);
    expect(project.currentVersion).toBe(1);
    expect(project.scene.objects.length).toBeGreaterThan(10);
    expect(project.metrics.triangleCount).toBeGreaterThan(100);
    expect(service.listProjects(OWNER, { status: 'all' }).total).toBe(1);
    expect(service.listProjects(OTHER, { status: 'all' }).total).toBe(0);
    expect(topics).toContain('three.project.created');

    const moved = structuredClone(project.scene);
    moved.objects[0]!.position = [1, 2, 3];
    const saved = await service.saveScene({
      ownerId: OWNER,
      projectId: project.id,
      scene: moved,
      expectedVersion: 1,
    });
    expect(saved.currentVersion).toBe(2);
    expect(saved.scene.objects[0]!.position).toEqual([1, 2, 3]);
    expect(saved.scriptSource).toContain('scene(');

    const restored = await service.restoreVersion(OWNER, project.id, 1);
    expect(restored.currentVersion).toBe(3);
    expect(restored.scene.objects[0]!.position).toEqual([0, 0, 0]);
    expect(restored.versions).toHaveLength(3);
    expect(topics).toContain('three.scene.version.restored');
  });

  it('rejects stale saves and invalid scripts without writing versions', async () => {
    const service = makeService();
    const project = await service.createProject(OWNER, { name: 'Blank', templateId: 'blank' });
    await expect(
      service.saveScene({
        ownerId: OWNER,
        projectId: project.id,
        scene: project.scene,
        expectedVersion: 99,
      }),
    ).rejects.toThrow(/changed since version/);
    await expect(
      service.saveScript(OWNER, project.id, {
        source: 'box({name:"Broken", size:[0,1,1]});',
        expectedVersion: 1,
      }),
    ).rejects.toThrow(ValidationError);
    const detail = await service.projectDetail(OWNER, project.id);
    expect(detail?.currentVersion).toBe(1);
    expect(detail?.versions).toHaveLength(1);
  });

  it('links real textures and models and enforces export format provenance', async () => {
    const service = makeService();
    const project = await service.createProject(OWNER, { name: 'Blank', templateId: 'blank' });
    const texture = await attachments.create({
      ownerId: OWNER,
      conversationId: project.conversationId,
      name: 'metal.png',
      mimeType: 'image/png',
      bytes: PNG,
    });
    const model = await attachments.create({
      ownerId: OWNER,
      conversationId: project.conversationId,
      name: 'asset.glb',
      mimeType: 'model/gltf-binary',
      bytes: GLB,
    });
    expect(model.kind).toBe('model');

    const linked = await service.linkAsset(OWNER, project.id, texture.id, 'texture');
    expect(linked.assets.some((entry) => entry.asset.id === texture.id)).toBe(true);
    const withModel = await service.linkAsset(OWNER, project.id, model.id, 'model');
    expect(withModel.assets.some((entry) => entry.asset.id === model.id)).toBe(true);

    const scene = structuredClone(project.scene);
    scene.materials[0]!.textureAttachmentId = texture.id;
    const saved = await service.saveScene({
      ownerId: OWNER,
      projectId: project.id,
      scene,
      expectedVersion: 1,
    });
    expect(saved.metrics.textureCount).toBe(1);

    const exported = await service.recordExport(OWNER, project.id, {
      attachmentId: model.id,
      format: 'glb',
      projectVersion: 2,
      metadata: { exporter: 'test' },
    });
    expect(exported.format).toBe('glb');
    expect(exported.metadata.triangleCount).toBeGreaterThan(0);
    await expect(
      service.recordExport(OWNER, project.id, {
        attachmentId: model.id,
        format: 'obj',
        projectVersion: 2,
      }),
    ).rejects.toThrow(/does not match/);
  });

  it('applies a validated AI patch and refuses patches against stale versions', async () => {
    const calls: string[] = [];
    const provider = {
      status: () =>
        Promise.resolve({
          id: 'gemini',
          displayName: 'Gemini',
          state: 'connected',
          verified: true,
          usable: true,
          detail: 'Verified.',
          model: 'gemini-test',
        }),
      generate: (request: { messages: Array<{ content: string }> }) => {
        const prompt = request.messages[0]!.content;
        calls.push(prompt);
        const objectSection = prompt.split('"objects":')[1] ?? '';
        const match = /"id":"([^"]+)","name"/.exec(objectSection);
        return Promise.resolve({
          text: JSON.stringify({
            summary: 'Stretch the starter cube.',
            operations: [
              {
                op: 'update_object',
                objectId: match?.[1] ?? 'obj_1',
                changes: { scale: [2, 1, 1] },
              },
            ],
            limitations: ['No new materials.'],
          }),
          provider: 'gemini',
          model: 'gemini-test',
        });
      },
    } as unknown as IntelligenceProvider;
    const service = makeService(provider);
    const project = await service.createProject(OWNER, { name: 'Patch', templateId: 'blank' });
    const objectId = project.scene.objects[0]!.id;
    const patched = await service.assist(OWNER, project.id, {
      mode: 'patch',
      instruction: 'Make it twice as wide.',
      expectedVersion: 1,
    });
    expect(patched.mode).toBe('patch');
    expect(patched.project?.currentVersion).toBe(2);
    expect(patched.project?.scene.objects.find((entry) => entry.id === objectId)?.scale).toEqual([
      2, 1, 1,
    ]);
    expect(calls[0]).toContain('Make it twice as wide.');
    expect(topics).toContain('three.assistant.patched');

    await expect(
      service.assist(OWNER, project.id, {
        mode: 'patch',
        instruction: 'Change it again.',
        expectedVersion: 1,
      }),
    ).rejects.toThrow(/changed since version/);
  });

  it('reports an honest unconfigured assistant status', async () => {
    const service = makeService();
    const project = await service.createProject(OWNER, { name: 'Blank', templateId: 'blank' });
    const status = await service.status(OWNER);
    expect(status.provider.usable).toBe(false);
    await expect(
      service.assist(OWNER, project.id, { mode: 'generate', brief: 'A chair' }),
    ).rejects.toThrow(/not configured/);
  });
});
