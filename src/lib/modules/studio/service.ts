import { OWNER_ID } from '@/lib/modules/account';
import { getAttachmentRepository, type AttachmentRepository } from '@/lib/modules/attachments';
import { getConversationRepository, type ConversationRepository } from '@/lib/modules/conversation';
import {
  getMultimodalService,
  type MediaAssetSummary,
  type MultimodalService,
} from '@/lib/modules/multimodal';
import { waterflow, type WaterflowBus } from '@/lib/modules/waterflow/bus';
import { createEnvelope, WATERFLOW_TOPICS } from '@/lib/modules/waterflow/events';
import { ConflictError, NotFoundError, ValidationError } from '@/lib/platform/errors';
import { logger } from '@/lib/platform/logger';

import { sourceAssetIds } from './document';
import { studioImageInfo } from './image-info';
import { getStudioRepository, type StudioRepository } from './repository';
import { studioDocumentSchema } from './schema';
import type {
  StudioBrandKit,
  StudioBrandKitInput,
  StudioCanvasDocument,
  StudioComposition,
  StudioExport,
  StudioExportInput,
  StudioProjectAsset,
  StudioProjectDetail,
  StudioProjectListOptions,
  StudioProjectListResult,
  StudioProjectSummary,
  StudioStatus,
  StudioUpdateProjectInput,
} from './types';

export interface StudioServiceOptions {
  repository?: StudioRepository;
  attachments?: AttachmentRepository;
  conversations?: ConversationRepository;
  multimodal?: MultimodalService;
  bus?: WaterflowBus;
  now?: () => Date;
}

function cleanText(value: string | undefined, max: number): string {
  return (value ?? '').trim().slice(0, max);
}

function validName(value: string): string {
  const name = value.trim();
  if (name.length === 0) throw new ValidationError('A project name is required.');
  return name.slice(0, 120);
}

function brandKitLayout(input: StudioBrandKitInput['layoutPreferences']): {
  padding: number;
  align: 'left' | 'center' | 'right';
} {
  const padding = input?.padding;
  return {
    padding:
      typeof padding === 'number' && Number.isFinite(padding)
        ? Math.max(0, Math.min(512, padding))
        : 64,
    align: input?.align === 'center' || input?.align === 'right' ? input.align : 'left',
  };
}

export function createStudioService(options: StudioServiceOptions = {}) {
  const repository = options.repository ?? getStudioRepository();
  const attachments = options.attachments ?? getAttachmentRepository();
  const conversations = options.conversations ?? getConversationRepository();
  const multimodal = options.multimodal ?? getMultimodalService();
  const bus = options.bus ?? waterflow;
  const now = options.now ?? (() => new Date());

  function publish(
    topic: (typeof WATERFLOW_TOPICS)[keyof typeof WATERFLOW_TOPICS],
    payload: Record<string, unknown>,
  ): void {
    void bus.publish(createEnvelope(topic, 'studio.service', payload)).catch((error) => {
      logger.warn('studio.waterflow_publish_failed', { topic, error });
    });
  }

  function asset(ownerId: string, attachmentId: string | null): MediaAssetSummary | null {
    if (!attachmentId) return null;
    return multimodal.getAsset(ownerId, attachmentId);
  }

  function decorateBrandKit(ownerId: string, kit: StudioBrandKit): StudioBrandKit {
    return { ...kit, logo: asset(ownerId, kit.logoAttachmentId) };
  }

  function requireBrandKit(ownerId: string, brandKitId: string | null): StudioBrandKit | null {
    if (!brandKitId) return null;
    const kit = repository.getBrandKit(ownerId, brandKitId);
    if (!kit) throw new NotFoundError('Brand kit not found.');
    return kit;
  }

  function requireImageAsset(ownerId: string, attachmentId: string): MediaAssetSummary {
    const found = multimodal.getAsset(ownerId, attachmentId);
    if (!found || found.kind !== 'image') {
      throw new ValidationError('Choose an available image asset.');
    }
    return found;
  }

  function validateDocument(
    ownerId: string,
    document: StudioCanvasDocument,
  ): { document: StudioCanvasDocument; sourceIds: string[] } {
    const parsed = studioDocumentSchema.safeParse(document);
    if (!parsed.success) {
      throw new ValidationError('The composition document is invalid.', {
        issues: parsed.error.issues.map((issue) => ({
          path: issue.path.join('.'),
          message: issue.message,
        })),
      });
    }
    const sourceIds = sourceAssetIds(parsed.data);
    for (const id of sourceIds) requireImageAsset(ownerId, id);
    return { document: parsed.data, sourceIds };
  }

  function projectDetail(ownerId: string, projectId: string): StudioProjectDetail | null {
    const project = repository.getProject(ownerId, projectId);
    if (!project) return null;
    const kit = project.brandKitId ? repository.getBrandKit(ownerId, project.brandKitId) : null;
    const links = repository.listProjectAttachmentLinks(ownerId, projectId);
    const assets: StudioProjectAsset[] = [];
    for (const link of links) {
      const found = multimodal.getAsset(ownerId, link.attachment_id);
      if (!found || found.kind !== 'image') continue;
      const role = link.export_id
        ? 'composed'
        : found.origin === 'generated' || found.origin === 'edited'
          ? 'generated'
          : link.conversation_id === project.conversationId
            ? 'uploaded'
            : 'linked';
      assets.push({
        asset: found,
        role,
        linked: link.conversation_id !== project.conversationId,
        exportId: link.export_id,
      });
    }
    return {
      ...project,
      brandKit: kit ? { ...kit, logo: asset(ownerId, kit.logoAttachmentId) } : null,
      assets,
      compositions: repository.listCompositions(ownerId, projectId),
      exports: repository.listProjectExports(ownerId, projectId),
    };
  }

  function listProjects(ownerId: string, input: StudioProjectListOptions): StudioProjectListResult {
    return repository.listProjects(ownerId, input);
  }

  async function createProject(
    ownerId: string,
    input: {
      name: string;
      description?: string;
      brief?: string;
      brandKitId?: string | null;
    },
  ): Promise<StudioProjectSummary> {
    const name = validName(input.name);
    requireBrandKit(ownerId, input.brandKitId ?? null);
    const conversation = await conversations.create(ownerId, {
      title: `Studio · ${name}`.slice(0, 120),
    });
    const project = repository.createProject({
      ownerId,
      name,
      description: cleanText(input.description, 2_000),
      brief: cleanText(input.brief, 4_000),
      conversationId: conversation.id,
      brandKitId: input.brandKitId ?? null,
    });
    publish(WATERFLOW_TOPICS.studioProjectCreated, {
      projectId: project.id,
      conversationId: project.conversationId,
      brandKitSelected: Boolean(project.brandKitId),
    });
    return project;
  }

  function updateProject(
    ownerId: string,
    projectId: string,
    input: StudioUpdateProjectInput,
  ): StudioProjectSummary {
    const current = repository.getProject(ownerId, projectId);
    if (!current) throw new NotFoundError('Studio project not found.');
    const nextBrandKit = input.brandKitId === undefined ? current.brandKitId : input.brandKitId;
    requireBrandKit(ownerId, nextBrandKit);
    const updated = repository.updateProject(ownerId, projectId, {
      name: input.name === undefined ? current.name : validName(input.name),
      description:
        input.description === undefined ? current.description : cleanText(input.description, 2_000),
      brief: input.brief === undefined ? current.brief : cleanText(input.brief, 4_000),
      brandKitId: nextBrandKit,
      status: input.status ?? current.status,
    });
    if (!updated) throw new NotFoundError('Studio project not found.');
    publish(
      updated.status === 'archived' && current.status !== 'archived'
        ? WATERFLOW_TOPICS.studioProjectArchived
        : WATERFLOW_TOPICS.studioProjectUpdated,
      { projectId: updated.id, status: updated.status },
    );
    return updated;
  }

  function deleteProject(ownerId: string, projectId: string): boolean {
    const project = repository.getProject(ownerId, projectId);
    if (!project) return false;
    const deleted = repository.deleteProject(ownerId, projectId);
    if (deleted) {
      publish(WATERFLOW_TOPICS.studioProjectDeleted, {
        projectId,
        conversationId: project.conversationId,
      });
    }
    return deleted;
  }

  function listBrandKits(ownerId: string): StudioBrandKit[] {
    return repository.listBrandKits(ownerId).map((kit) => decorateBrandKit(ownerId, kit));
  }

  function createBrandKit(ownerId: string, input: StudioBrandKitInput): StudioBrandKit {
    if (input.logoAttachmentId) requireImageAsset(ownerId, input.logoAttachmentId);
    const kit = repository.createBrandKit({
      ownerId,
      name: validName(input.name),
      logoAttachmentId: input.logoAttachmentId ?? null,
      primaryColor: input.primaryColor,
      secondaryColor: input.secondaryColor,
      headingFont: input.headingFont,
      bodyFont: input.bodyFont,
      guidance: cleanText(input.guidance, 2_000),
      layoutPreferences: brandKitLayout(input.layoutPreferences),
    });
    publish(WATERFLOW_TOPICS.studioBrandKitCreated, { brandKitId: kit.id });
    return decorateBrandKit(ownerId, kit);
  }

  function updateBrandKit(ownerId: string, id: string, input: StudioBrandKitInput): StudioBrandKit {
    const current = repository.getBrandKit(ownerId, id);
    if (!current) throw new NotFoundError('Brand kit not found.');
    if (input.logoAttachmentId) requireImageAsset(ownerId, input.logoAttachmentId);
    const updated = repository.updateBrandKit(ownerId, id, {
      name: validName(input.name),
      logoAttachmentId: input.logoAttachmentId ?? null,
      primaryColor: input.primaryColor,
      secondaryColor: input.secondaryColor,
      headingFont: input.headingFont,
      bodyFont: input.bodyFont,
      guidance: cleanText(input.guidance, 2_000),
      layoutPreferences: brandKitLayout(input.layoutPreferences),
    });
    if (!updated) throw new NotFoundError('Brand kit not found.');
    publish(WATERFLOW_TOPICS.studioBrandKitUpdated, { brandKitId: id });
    return decorateBrandKit(ownerId, updated);
  }

  function deleteBrandKit(ownerId: string, id: string): boolean {
    const deleted = repository.deleteBrandKit(ownerId, id);
    if (deleted) publish(WATERFLOW_TOPICS.studioBrandKitDeleted, { brandKitId: id });
    return deleted;
  }

  function linkProjectAsset(
    ownerId: string,
    projectId: string,
    attachmentId: string,
  ): StudioProjectAsset {
    const project = repository.getProject(ownerId, projectId);
    if (!project) throw new NotFoundError('Studio project not found.');
    const found = requireImageAsset(ownerId, attachmentId);
    if (found.conversationId === project.conversationId) {
      throw new ValidationError('That image already belongs to this project.');
    }
    repository.linkProjectAsset(ownerId, projectId, attachmentId);
    publish(WATERFLOW_TOPICS.studioAssetLinked, {
      projectId,
      attachmentId,
      origin: found.origin,
    });
    return {
      asset: found,
      role: found.origin === 'generated' || found.origin === 'edited' ? 'generated' : 'linked',
      linked: true,
      exportId: null,
    };
  }

  function unlinkProjectAsset(ownerId: string, projectId: string, attachmentId: string): boolean {
    if (!repository.getProject(ownerId, projectId)) {
      throw new NotFoundError('Studio project not found.');
    }
    const removed = repository.unlinkProjectAsset(ownerId, projectId, attachmentId);
    if (removed) publish(WATERFLOW_TOPICS.studioAssetUnlinked, { projectId, attachmentId });
    return removed;
  }

  function createComposition(
    ownerId: string,
    projectId: string,
    input: { name: string; document: StudioCanvasDocument },
  ): StudioComposition {
    if (!repository.getProject(ownerId, projectId)) {
      throw new NotFoundError('Studio project not found.');
    }
    const validated = validateDocument(ownerId, input.document);
    const composition = repository.createComposition({
      ownerId,
      projectId,
      name: validName(input.name),
      document: validated.document,
      sourceAssetIds: validated.sourceIds,
    });
    publish(WATERFLOW_TOPICS.studioCompositionCreated, {
      projectId,
      compositionId: composition.id,
      version: composition.currentVersion,
      width: composition.width,
      height: composition.height,
      elementCount: composition.elementCount,
      sourceAssetCount: validated.sourceIds.length,
    });
    return composition;
  }

  function saveComposition(
    ownerId: string,
    compositionId: string,
    input: { name?: string; document: StudioCanvasDocument },
  ): StudioComposition {
    const current = repository.getComposition(ownerId, compositionId);
    if (!current) throw new NotFoundError('Composition not found.');
    const validated = validateDocument(ownerId, input.document);
    const saved = repository.saveCompositionVersion({
      ownerId,
      id: compositionId,
      name: input.name === undefined ? undefined : validName(input.name),
      document: validated.document,
      sourceAssetIds: validated.sourceIds,
    });
    if (!saved) throw new NotFoundError('Composition not found.');
    publish(WATERFLOW_TOPICS.studioCompositionVersionSaved, {
      projectId: saved.projectId,
      compositionId,
      version: saved.currentVersion,
      width: saved.width,
      height: saved.height,
      elementCount: saved.elementCount,
      sourceAssetCount: validated.sourceIds.length,
    });
    return saved;
  }

  function restoreComposition(
    ownerId: string,
    compositionId: string,
    version: number,
  ): StudioComposition {
    const current = repository.getComposition(ownerId, compositionId);
    if (!current) throw new NotFoundError('Composition not found.');
    const restored = repository.restoreVersion(ownerId, compositionId, version);
    if (!restored) throw new NotFoundError('Composition version not found.');
    publish(WATERFLOW_TOPICS.studioCompositionVersionRestored, {
      projectId: restored.projectId,
      compositionId,
      restoredFrom: version,
      newVersion: restored.currentVersion,
    });
    return restored;
  }

  function deleteComposition(ownerId: string, compositionId: string): boolean {
    const current = repository.getComposition(ownerId, compositionId);
    if (!current) return false;
    const deleted = repository.deleteComposition(ownerId, compositionId);
    if (deleted) {
      publish(WATERFLOW_TOPICS.studioCompositionDeleted, {
        projectId: current.projectId,
        compositionId,
      });
    }
    return deleted;
  }

  async function recordExport(
    ownerId: string,
    compositionId: string,
    input: StudioExportInput,
  ): Promise<StudioExport> {
    const composition = repository.getComposition(ownerId, compositionId);
    if (!composition) throw new NotFoundError('Composition not found.');
    if (input.compositionVersion !== composition.currentVersion) {
      throw new ConflictError('Save the current composition version before exporting it.');
    }
    const project = repository.getProject(ownerId, composition.projectId);
    if (!project) throw new NotFoundError('Studio project not found.');
    const found = requireImageAsset(ownerId, input.attachmentId);
    if (found.conversationId !== project.conversationId) {
      throw new ValidationError('The export file must belong to the Studio project conversation.');
    }
    if (input.quality !== null && input.quality !== undefined && input.format !== 'jpeg') {
      throw new ValidationError('Quality applies only to JPEG exports.');
    }
    const content = await attachments.read(ownerId, input.attachmentId);
    const info = studioImageInfo(content.bytes);
    if (!info) {
      throw new ValidationError('The export file is not a readable PNG or JPEG image.');
    }
    if (info.format !== input.format) {
      throw new ValidationError('The export file format does not match the recorded format.');
    }
    if (info.width > 4096 || info.height > 4096) {
      throw new ValidationError('The exported image exceeds the supported maximum dimension.');
    }
    const exported = repository.createExport({
      ownerId,
      projectId: composition.projectId,
      compositionId,
      compositionVersion: input.compositionVersion,
      attachmentId: input.attachmentId,
      format: input.format,
      width: info.width,
      height: info.height,
      quality: input.format === 'jpeg' ? (input.quality ?? 90) : null,
    });
    publish(WATERFLOW_TOPICS.studioExportCompleted, {
      projectId: exported.projectId,
      compositionId,
      exportId: exported.id,
      attachmentId: exported.attachmentId,
      format: exported.format,
      width: exported.width,
      height: exported.height,
      compositionVersion: exported.compositionVersion,
      fileSizeBytes: exported.fileSizeBytes,
    });
    return exported;
  }

  function status(ownerId: string = OWNER_ID): StudioStatus {
    const counts = repository.statusCounts(ownerId);
    return {
      storage: {
        ready: true,
        detail:
          'Studio projects, compositions, versions and export provenance are persisted locally.',
      },
      ...counts,
      editor: {
        state: 'client_side',
        detail:
          'The composition editor runs in the browser. It never sends layout instructions to the intelligence provider.',
      },
      export: {
        state: 'client_side',
        formats: ['png', 'jpeg'],
        maxDimension: 4096,
        detail:
          'PNG and JPEG are rendered by the browser canvas, uploaded to private attachment storage, then recorded only after the server verifies the file header and dimensions.',
      },
    };
  }

  return {
    listProjects,
    projectDetail,
    createProject,
    updateProject,
    deleteProject,
    listBrandKits,
    createBrandKit,
    updateBrandKit,
    deleteBrandKit,
    linkProjectAsset,
    unlinkProjectAsset,
    createComposition,
    getComposition: (ownerId: string, compositionId: string) =>
      repository.getComposition(ownerId, compositionId),
    saveComposition,
    restoreComposition,
    deleteComposition,
    listVersions: (ownerId: string, compositionId: string) =>
      repository.listVersions(ownerId, compositionId),
    recordExport,
    listExports: (ownerId: string, compositionId: string) =>
      repository.listExports(ownerId, compositionId),
    status,
    now,
  };
}

export type StudioService = ReturnType<typeof createStudioService>;

let singleton: StudioService | null = null;

export function getStudioService(): StudioService {
  singleton ??= createStudioService();
  return singleton;
}

export function resetStudioServiceForTests(): void {
  singleton = null;
}
