import { getDocumentRepository, type DocumentRepository } from '@/lib/modules/documents';
import { getGoogleIntegrationService, type GoogleIntegrationService } from '@/lib/modules/google';
import { getGoogleRepository, type GoogleRepository } from '@/lib/modules/google/repository';
import { getDriveService, type DriveService } from '@/lib/modules/google-drive';
import { createEnvelope, WATERFLOW_TOPICS, waterflow } from '@/lib/modules/waterflow';
import { ValidationError } from '@/lib/platform/errors';
import { logger } from '@/lib/platform/logger';

import { createDocsAdapter } from './adapters/docs';
import { createDriveAdapter } from './adapters/drive';
import { createFormsAdapter } from './adapters/forms';
import { createSheetsAdapter } from './adapters/sheets';
import { createSlidesAdapter } from './adapters/slides';
import {
  WORKSPACE_OPERATIONS,
  WORKSPACE_SERVICES,
  workspaceOperation,
  workspaceServiceById,
} from './catalog';
import { WorkspaceError } from './errors';
import { createFetchWorkspaceTransport, type WorkspaceTransport } from './transport';
import type {
  DocUpdateRequest,
  DriveFile,
  DriveFileContent,
  DrivePermissionInput,
  DriveSearchInput,
  DriveSearchResult,
  DriveUpdateInput,
  DriveUploadInput,
  FormCreateInput,
  FormInfo,
  FormQuestion,
  FormResponses,
  FormSummary,
  GoogleDoc,
  PresentationInfo,
  SheetAnalysis,
  SheetMetadata,
  SheetValues,
  SheetWriteInput,
  SlideOutline,
  WorkspaceServiceId,
  WorkspaceServiceStatus,
  WorkspaceStatus,
} from './types';

const GOOGLE_DOC_MIME = 'application/vnd.google-apps.document';
const GOOGLE_SHEET_MIME = 'application/vnd.google-apps.spreadsheet';
const GOOGLE_SLIDES_MIME = 'application/vnd.google-apps.presentation';
const GOOGLE_FORM_MIME = 'application/vnd.google-apps.form';
const GOOGLE_FOLDER_MIME = 'application/vnd.google-apps.folder';

export interface WorkspaceCreateResult<T> {
  resource: T;
  verified: boolean;
  reused: boolean;
  detail: string;
}

export interface WorkspaceExecuteResult {
  status: 'completed';
  operation: string;
  serviceId: WorkspaceServiceId;
  verified: boolean;
  resourceId: string | null;
  resourceUrl: string | null;
  detail: string;
  output: Record<string, unknown>;
}

export interface WorkspaceServiceOptions {
  google?: GoogleIntegrationService;
  legacyDrive?: DriveService;
  googleRepository?: GoogleRepository;
  documents?: DocumentRepository;
  transport?: WorkspaceTransport;
  now?: () => string;
}

export interface WorkspaceService {
  status(ownerId: string): Promise<WorkspaceStatus>;
  verify(
    ownerId: string,
    serviceId: WorkspaceServiceId,
  ): Promise<{ serviceId: WorkspaceServiceId; verified: boolean; detail: string }>;
  verifyAll(ownerId: string): Promise<{ verified: number; details: string[] }>;

  searchDrive(ownerId: string, input: DriveSearchInput): Promise<DriveSearchResult>;
  getDriveFile(ownerId: string, fileId: string): Promise<DriveFile>;
  getDriveContent(ownerId: string, fileId: string): Promise<DriveFileContent>;
  uploadDriveFile(
    ownerId: string,
    input: DriveUploadInput,
    options?: { idempotencyKey?: string },
  ): Promise<WorkspaceCreateResult<DriveFile>>;
  createDriveFolder(
    ownerId: string,
    input: { name: string; parentId?: string | null },
    options?: { idempotencyKey?: string },
  ): Promise<WorkspaceCreateResult<DriveFile>>;
  updateDriveFile(ownerId: string, input: DriveUpdateInput): Promise<DriveFile>;
  shareDriveFile(ownerId: string, input: DrivePermissionInput): Promise<{ permissionId: string }>;
  setDriveTrashed(ownerId: string, fileId: string, trashed: boolean): Promise<DriveFile>;

  createDoc(
    ownerId: string,
    input: { title: string; body?: string; parentId?: string | null },
    options?: { idempotencyKey?: string },
  ): Promise<WorkspaceCreateResult<GoogleDoc>>;
  readDoc(ownerId: string, documentId: string): Promise<GoogleDoc>;
  updateDoc(
    ownerId: string,
    input: {
      documentId: string;
      updates?: DocUpdateRequest[];
      title?: string;
      parentId?: string | null;
    },
  ): Promise<{ doc: GoogleDoc; verified: boolean; detail: string }>;

  createSheet(
    ownerId: string,
    input: { title: string; firstSheetTitle?: string; parentId?: string | null },
    options?: { idempotencyKey?: string },
  ): Promise<WorkspaceCreateResult<SheetMetadata>>;
  getSheet(ownerId: string, spreadsheetId: string): Promise<SheetMetadata>;
  readSheetValues(ownerId: string, spreadsheetId: string, range: string): Promise<SheetValues>;
  analyzeSheet(ownerId: string, spreadsheetId: string, range: string): Promise<SheetAnalysis>;
  writeSheet(
    ownerId: string,
    input: SheetWriteInput,
  ): Promise<{ updatedRange: string; updatedCells: number; verified: boolean }>;
  appendSheet(
    ownerId: string,
    input: SheetWriteInput,
  ): Promise<{ updatedRange: string; updatedCells: number; verified: boolean }>;
  manageSheet(
    ownerId: string,
    input:
      | { action: 'add_sheet'; spreadsheetId: string; sheetTitle: string }
      | {
          action: 'rename_sheet';
          spreadsheetId: string;
          sheetId: number;
          sheetTitle: string;
        }
      | {
          action: 'format';
          spreadsheetId: string;
          range: string;
          numberFormat: 'NUMBER' | 'CURRENCY' | 'PERCENT' | 'DATE' | 'TEXT';
        }
      | {
          action: 'sort';
          spreadsheetId: string;
          range: string;
          column: number;
          ascending: boolean;
        },
  ): Promise<{ verified: boolean; detail: string }>;

  createPresentation(
    ownerId: string,
    input: SlideOutline & { parentId?: string | null },
    options?: { idempotencyKey?: string },
  ): Promise<WorkspaceCreateResult<PresentationInfo>>;
  readPresentation(ownerId: string, presentationId: string): Promise<PresentationInfo>;
  updatePresentation(
    ownerId: string,
    input:
      | { action: 'add_slide'; presentationId: string; title: string; body?: string }
      | {
          action: 'update_text';
          presentationId: string;
          slideIndex: number;
          placeholder: 'TITLE' | 'SUBTITLE' | 'BODY';
          text: string;
        }
      | { action: 'insert_text_box'; presentationId: string; slideIndex: number; text: string }
      | { action: 'insert_image'; presentationId: string; slideIndex: number; imageUrl: string }
      | { action: 'reorder'; presentationId: string; slideObjectIds: string[] },
  ): Promise<{ presentation: PresentationInfo; verified: boolean; detail: string }>;

  createForm(
    ownerId: string,
    input: FormCreateInput,
    options?: { idempotencyKey?: string },
  ): Promise<WorkspaceCreateResult<FormInfo>>;
  readForm(ownerId: string, formId: string): Promise<FormInfo>;
  updateForm(
    ownerId: string,
    input:
      | { action: 'update_info'; formId: string; title?: string; description?: string }
      | { action: 'add_question'; formId: string; question: FormQuestion }
      | {
          action: 'update_question';
          formId: string;
          itemId: string;
          question: FormQuestion;
        },
  ): Promise<{ form: FormInfo; verified: boolean; detail: string }>;
  formResponses(
    ownerId: string,
    formId: string,
    options?: { pageSize?: number; pageToken?: string },
  ): Promise<FormResponses>;
  summarizeForm(ownerId: string, formId: string): Promise<FormSummary>;

  indexDriveSource(
    ownerId: string,
    fileId: string,
  ): Promise<{
    status: 'indexed' | 'unsupported' | 'failed' | 'duplicate';
    documentId: string | null;
    chunks: number;
    detail: string;
  }>;
  removeDriveIndex(ownerId: string, fileId: string): Promise<boolean>;
  reconcileDriveIndex(ownerId: string): Promise<{ checked: number; removed: number }>;

  execute(
    ownerId: string,
    operation: string,
    input: Record<string, unknown>,
    options?: { idempotencyKey?: string },
  ): Promise<WorkspaceExecuteResult>;
}

function record(value: unknown): Record<string, unknown> {
  return typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {};
}

function stringValue(value: unknown, label: string, max = 10_000): string {
  if (typeof value !== 'string' || value.trim().length === 0 || value.length > max) {
    throw new ValidationError(`${label} is required and must be bounded.`);
  }
  return value.trim();
}

function optionalString(value: unknown, max = 10_000): string | undefined {
  if (value === undefined || value === null || value === '') return undefined;
  if (typeof value !== 'string' || value.length > max) {
    throw new ValidationError('A text field is not valid.');
  }
  return value;
}

export function createWorkspaceService(options: WorkspaceServiceOptions = {}): WorkspaceService {
  const google = options.google ?? getGoogleIntegrationService();
  const legacyDrive = options.legacyDrive ?? getDriveService();
  const googleRepository = options.googleRepository ?? getGoogleRepository();
  const documents = options.documents ?? getDocumentRepository();
  const transport = options.transport ?? createFetchWorkspaceTransport();
  const now = options.now ?? (() => new Date().toISOString());
  const drive = createDriveAdapter(transport);
  const docs = createDocsAdapter(transport);
  const sheets = createSheetsAdapter(transport);
  const slides = createSlidesAdapter(transport);
  const forms = createFormsAdapter(transport);

  async function publish(
    topic: (typeof WATERFLOW_TOPICS)[keyof typeof WATERFLOW_TOPICS],
    payload: Record<string, unknown>,
  ): Promise<void> {
    try {
      await waterflow.publish(createEnvelope(topic, 'google.workspace', payload));
    } catch (error) {
      logger.warn('google.workspace.waterflow_publish_failed', { topic, error });
    }
  }

  async function audit(
    ownerId: string,
    eventType: string,
    outcome: 'success' | 'failure' | 'info',
    metadata: Record<string, unknown>,
  ): Promise<void> {
    try {
      await googleRepository.recordEvent(ownerId, eventType, outcome, metadata);
    } catch (error) {
      logger.warn('google.workspace.audit_failed', { eventType, error });
    }
  }

  async function authFor(ownerId: string, serviceId: WorkspaceServiceId): Promise<string> {
    const definition = workspaceServiceById(serviceId);
    if (!definition) throw new ValidationError('Unknown Google Workspace service.');
    const status = await google.status(ownerId);
    if (!status.account.connected) {
      throw new WorkspaceError({
        code: 'conflict',
        status: 409,
        message: `${serviceId} requires a connected Google account.`,
        publicMessage: 'Connect Google in Integrations before using Workspace operations.',
        providerCode: 'google_not_connected',
        serviceId,
      });
    }
    const granted = new Set(status.account.scopes);
    const missing = definition.scopes.filter((scope) => !granted.has(scope));
    if (missing.length > 0) {
      throw new WorkspaceError({
        code: 'forbidden',
        status: 403,
        message: `${serviceId} is missing required Google scopes: ${missing.join(', ')}`,
        publicMessage:
          'Google has not granted every required permission. Reconnect this service in Integrations.',
        providerCode: 'permission_insufficient',
        serviceId,
      });
    }
    try {
      return await google.accessToken(ownerId);
    } catch (error) {
      throw new WorkspaceError({
        code: 'unauthenticated',
        status: 401,
        message: error instanceof Error ? error.message : 'Google access could not be read.',
        publicMessage: 'Google access is unavailable. Reconnect and verify the service.',
        providerCode: 'google_token_unavailable',
        serviceId,
      });
    }
  }

  async function markVerified(ownerId: string, serviceId: WorkspaceServiceId): Promise<void> {
    try {
      const connection = await googleRepository.getConnection(ownerId);
      if (!connection || connection.revokedAt) return;
      await googleRepository.saveService({
        id: crypto.randomUUID(),
        ownerId,
        connectionId: connection.id,
        serviceId,
        scopes: connection.scopes,
        status: 'connected',
        lastErrorCode: null,
        lastVerifiedAt: now(),
      });
      await googleRepository.markConnectionVerified(ownerId);
    } catch (error) {
      logger.warn('google.workspace.verify_record_failed', { serviceId, error });
    }
  }

  async function removeIndexedSource(ownerId: string, fileId: string): Promise<boolean> {
    const list = await documents.list(ownerId, 500);
    let removed = false;
    for (const document of list.items) {
      if (document.sourceType === 'drive' && document.sourceId === fileId) {
        removed = (await documents.removeLocalIndex(ownerId, document.id)) || removed;
      }
    }
    if (removed) {
      await publish(WATERFLOW_TOPICS.googleWorkspaceDocumentIndexRemoved, { fileId });
    }
    return removed;
  }

  async function findExisting(
    token: string,
    idempotencyKey: string,
    mimeType: string,
  ): Promise<DriveFile | null> {
    const safeKey = idempotencyKey.replace(/[^A-Za-z0-9:_-]/g, '');
    if (safeKey.length < 8) return null;
    const result = await drive.search(token, {
      pageSize: 1,
      query: `mimeType = '${mimeType}' and appProperties has { key='aeOperationKey' and value='${safeKey}' }`,
    });
    return result.files[0] ?? null;
  }

  async function stampOperation(
    token: string,
    fileId: string,
    serviceId: WorkspaceServiceId,
    idempotencyKey: string | undefined,
  ): Promise<boolean> {
    if (!idempotencyKey) return true;
    try {
      await drive.updateFile(token, {
        fileId,
        appProperties: {
          aeOperationKey: idempotencyKey.slice(0, 120),
          aeService: serviceId,
        },
      });
      return true;
    } catch (error) {
      logger.warn('google.workspace.idempotency_stamp_failed', { serviceId, error });
      return false;
    }
  }

  async function moveToParent(
    token: string,
    fileId: string,
    parentId: string | null | undefined,
  ): Promise<string | null> {
    if (!parentId) return null;
    try {
      await drive.updateFile(token, {
        fileId,
        addParents: [parentId],
        removeParents: ['root'],
      });
      return null;
    } catch (error) {
      logger.warn('google.workspace.move_after_create_failed', { fileId, error });
      return 'The resource was created privately, but the requested folder move was not confirmed.';
    }
  }

  async function verifyService(
    ownerId: string,
    serviceId: WorkspaceServiceId,
  ): Promise<{ serviceId: WorkspaceServiceId; verified: boolean; detail: string }> {
    const token = await authFor(ownerId, serviceId);
    let verified = false;
    let detail = '';
    if (serviceId === 'google-drive') {
      await drive.search(token, { pageSize: 1 });
      verified = true;
      detail = 'Google Drive returned a bounded file list.';
    } else {
      const mimeType =
        serviceId === 'google-docs'
          ? GOOGLE_DOC_MIME
          : serviceId === 'google-sheets'
            ? GOOGLE_SHEET_MIME
            : serviceId === 'google-slides'
              ? GOOGLE_SLIDES_MIME
              : GOOGLE_FORM_MIME;
      const found = await drive.search(token, { mimeType, pageSize: 1 });
      const file = found.files[0];
      if (!file) {
        detail = `No accessible ${serviceId.replace('google-', '')} file exists yet. Run a real operation to verify the API.`;
      } else if (serviceId === 'google-docs') {
        await docs.read(token, file.id);
        verified = true;
        detail = `Google Docs read ${file.name}.`;
      } else if (serviceId === 'google-sheets') {
        await sheets.metadata(token, file.id);
        verified = true;
        detail = `Google Sheets read ${file.name}.`;
      } else if (serviceId === 'google-slides') {
        await slides.read(token, file.id);
        verified = true;
        detail = `Google Slides read ${file.name}.`;
      } else {
        await forms.read(token, file.id);
        verified = true;
        detail = `Google Forms read ${file.name}.`;
      }
    }
    if (verified) {
      await markVerified(ownerId, serviceId);
      await audit(ownerId, 'google.workspace.service.verified', 'success', { serviceId });
      await publish(WATERFLOW_TOPICS.googleWorkspaceVerificationCompleted, { serviceId });
    }
    return { serviceId, verified, detail };
  }

  return {
    async status(ownerId) {
      const [googleStatus, legacy] = await Promise.all([
        google.status(ownerId),
        legacyDrive.status(ownerId).catch(() => null),
      ]);
      const granted = new Set(googleStatus.account.scopes);
      const services: WorkspaceServiceStatus[] = WORKSPACE_SERVICES.map((definition) => {
        const record = googleStatus.services.find((entry) => entry.id === definition.id);
        const missing = definition.scopes.filter((scope) => !granted.has(scope));
        const verified = record?.connectionState === 'connected' && Boolean(record.lastVerifiedAt);
        const runtimeAvailability: WorkspaceServiceStatus['runtimeAvailability'] = !googleStatus
          .account.connected
          ? 'blocked'
          : missing.length > 0
            ? 'blocked'
            : 'ready';
        return {
          ...definition,
          connectionState: record?.connectionState ?? 'not_connected',
          verified,
          verifiedAt: record?.lastVerifiedAt ?? null,
          missingScopes: missing,
          runtimeAvailability,
          detail: !googleStatus.account.connected
            ? 'Connect Google in Integrations.'
            : missing.length > 0
              ? `Reconnect to grant: ${missing.join(', ')}.`
              : verified
                ? 'A real Google API operation has verified this service.'
                : 'OAuth scopes are present. The service becomes verified after a real provider operation.',
        };
      });
      const ready = new Set(
        services
          .filter((service) => service.runtimeAvailability === 'ready')
          .map((service) => service.id),
      );
      return {
        account: {
          connected: googleStatus.account.connected,
          email: googleStatus.account.email,
          expired: googleStatus.account.expired,
          revoked: googleStatus.account.revoked,
        },
        services,
        legacyDrive: {
          present: Boolean(legacy && legacy.state !== 'unconfigured'),
          state: legacy?.state ?? 'unconfigured',
          detail:
            legacy?.detail ??
            'No legacy Drive connection record exists. Unified Workspace OAuth is the active path.',
          usedAsFallback: false,
        },
        readyOperations: WORKSPACE_OPERATIONS.filter((operation) =>
          ready.has(operation.serviceId),
        ).map((operation) => operation.operation),
      };
    },

    verify: verifyService,

    async verifyAll(ownerId) {
      const details: string[] = [];
      let verified = 0;
      for (const service of WORKSPACE_SERVICES) {
        try {
          const result = await verifyService(ownerId, service.id);
          if (result.verified) verified += 1;
          details.push(result.detail);
        } catch (error) {
          details.push(
            `${service.name}: ${error instanceof Error ? error.message : 'verification failed'}`,
          );
        }
      }
      return { verified, details };
    },

    async searchDrive(ownerId, input) {
      const token = await authFor(ownerId, 'google-drive');
      const result = await drive.search(token, input);
      await audit(ownerId, 'google.workspace.drive.searched', 'success', {
        query: result.query,
        results: result.files.length,
      });
      return result;
    },

    async getDriveFile(ownerId, fileId) {
      const token = await authFor(ownerId, 'google-drive');
      return drive.getFile(token, fileId);
    },

    async getDriveContent(ownerId, fileId) {
      const token = await authFor(ownerId, 'google-drive');
      return drive.getContent(token, fileId);
    },

    async uploadDriveFile(ownerId, input, options = {}) {
      const token = await authFor(ownerId, 'google-drive');
      const key = options.idempotencyKey;
      if (key) {
        const existing = await findExisting(token, key, input.mimeType);
        if (existing) {
          return {
            resource: existing,
            verified: true,
            reused: true,
            detail:
              'An upload with this operation key already exists; the provider record was reused.',
          };
        }
      }
      const file = await drive.upload(token, input);
      const prevented = await stampOperation(token, file.id, 'google-drive', key);
      await markVerified(ownerId, 'google-drive');
      await audit(ownerId, 'google.workspace.drive.uploaded', 'success', {
        fileId: file.id,
        mimeType: file.mimeType,
        size: input.bytes.length,
      });
      await publish(WATERFLOW_TOPICS.googleWorkspaceOperationCompleted, {
        operation: 'google.drive.upload',
        fileId: file.id,
      });
      return {
        resource: file,
        verified: true,
        reused: false,
        detail: prevented
          ? 'Google Drive confirmed the upload.'
          : 'Google Drive confirmed the upload, but the idempotency marker could not be written.',
      };
    },

    async createDriveFolder(ownerId, input, options = {}) {
      const token = await authFor(ownerId, 'google-drive');
      const key = options.idempotencyKey;
      if (key) {
        const existing = await findExisting(token, key, GOOGLE_FOLDER_MIME);
        if (existing) {
          return {
            resource: existing,
            verified: true,
            reused: true,
            detail: 'A folder with this operation key already exists.',
          };
        }
      }
      const folder = await drive.createFolder(token, input);
      await stampOperation(token, folder.id, 'google-drive', key);
      await markVerified(ownerId, 'google-drive');
      await audit(ownerId, 'google.workspace.drive.folder_created', 'success', {
        fileId: folder.id,
      });
      return {
        resource: folder,
        verified: true,
        reused: false,
        detail: 'Google Drive created the folder.',
      };
    },

    async updateDriveFile(ownerId, input) {
      const token = await authFor(ownerId, 'google-drive');
      const file = await drive.updateFile(token, input);
      await markVerified(ownerId, 'google-drive');
      await audit(ownerId, 'google.workspace.drive.updated', 'success', {
        fileId: input.fileId,
      });
      return file;
    },

    async shareDriveFile(ownerId, input) {
      const token = await authFor(ownerId, 'google-drive');
      const result = await drive.share(token, input);
      await markVerified(ownerId, 'google-drive');
      await audit(ownerId, 'google.workspace.drive.shared', 'success', {
        fileId: input.fileId,
        role: input.role,
        type: input.type,
      });
      await publish(WATERFLOW_TOPICS.googleWorkspaceOperationCompleted, {
        operation: 'google.drive.share',
        fileId: input.fileId,
      });
      return result;
    },

    async setDriveTrashed(ownerId, fileId, trashed) {
      const token = await authFor(ownerId, 'google-drive');
      const file = await drive.setTrashed(token, fileId, trashed);
      if (trashed) await removeIndexedSource(ownerId, fileId);
      await audit(
        ownerId,
        trashed ? 'google.workspace.drive.trashed' : 'google.workspace.drive.restored',
        'success',
        { fileId },
      );
      return file;
    },

    async createDoc(ownerId, input, options = {}) {
      const token = await authFor(ownerId, 'google-docs');
      const key = options.idempotencyKey;
      if (key) {
        const existing = await findExisting(token, key, GOOGLE_DOC_MIME);
        if (existing) {
          let doc = await docs.read(token, existing.id);
          if (input.body && !doc.text.includes(input.body.slice(0, 80))) {
            doc = await docs.appendSection(token, existing.id, { text: input.body });
          }
          return {
            resource: doc,
            verified: true,
            reused: true,
            detail: 'A document with this operation key already exists; it was read and verified.',
          };
        }
      }
      let doc = await docs.create(token, { title: input.title });
      if (input.body) doc = await docs.appendSection(token, doc.documentId, { text: input.body });
      const moveWarning = await moveToParent(token, doc.documentId, input.parentId);
      const stamped = await stampOperation(token, doc.documentId, 'google-docs', key);
      const verifiedDoc = await docs.read(token, doc.documentId);
      await markVerified(ownerId, 'google-docs');
      await audit(ownerId, 'google.workspace.docs.created', 'success', {
        documentId: doc.documentId,
        chars: verifiedDoc.text.length,
      });
      await publish(WATERFLOW_TOPICS.googleWorkspaceOperationCompleted, {
        operation: 'google.docs.create',
        documentId: doc.documentId,
      });
      return {
        resource: verifiedDoc,
        verified: true,
        reused: false,
        detail:
          [moveWarning, stamped ? null : 'The idempotency marker was not written.']
            .filter(Boolean)
            .join(' ') || 'Google Docs confirmed the document and its text.',
      };
    },

    async readDoc(ownerId, documentId) {
      const token = await authFor(ownerId, 'google-docs');
      const doc = await docs.read(token, documentId);
      await markVerified(ownerId, 'google-docs');
      return doc;
    },

    async updateDoc(ownerId, input) {
      const token = await authFor(ownerId, 'google-docs');
      if (input.title || input.parentId) {
        await drive.updateFile(token, {
          fileId: input.documentId,
          ...(input.title ? { name: input.title } : {}),
          ...(input.parentId ? { addParents: [input.parentId], removeParents: ['root'] } : {}),
        });
      }
      const doc =
        input.updates && input.updates.length > 0
          ? await docs.update(token, input.documentId, input.updates)
          : await docs.read(token, input.documentId);
      await markVerified(ownerId, 'google-docs');
      await audit(ownerId, 'google.workspace.docs.updated', 'success', {
        documentId: input.documentId,
        operations: input.updates?.length ?? 0,
      });
      return { doc, verified: true, detail: 'Google Docs confirmed the updated content.' };
    },

    async createSheet(ownerId, input, options = {}) {
      const token = await authFor(ownerId, 'google-sheets');
      const key = options.idempotencyKey;
      if (key) {
        const existing = await findExisting(token, key, GOOGLE_SHEET_MIME);
        if (existing) {
          return {
            resource: await sheets.metadata(token, existing.id),
            verified: true,
            reused: true,
            detail: 'A spreadsheet with this operation key already exists.',
          };
        }
      }
      const created = await sheets.create(token, input);
      const moveWarning = await moveToParent(token, created.spreadsheetId, input.parentId);
      const stamped = await stampOperation(token, created.spreadsheetId, 'google-sheets', key);
      await markVerified(ownerId, 'google-sheets');
      await audit(ownerId, 'google.workspace.sheets.created', 'success', {
        spreadsheetId: created.spreadsheetId,
      });
      await publish(WATERFLOW_TOPICS.googleWorkspaceOperationCompleted, {
        operation: 'google.sheets.create',
        spreadsheetId: created.spreadsheetId,
      });
      return {
        resource: created,
        verified: true,
        reused: false,
        detail:
          [moveWarning, stamped ? null : 'The idempotency marker was not written.']
            .filter(Boolean)
            .join(' ') || 'Google Sheets confirmed the spreadsheet.',
      };
    },

    async getSheet(ownerId, spreadsheetId) {
      const token = await authFor(ownerId, 'google-sheets');
      return sheets.metadata(token, spreadsheetId);
    },

    async readSheetValues(ownerId, spreadsheetId, range) {
      const token = await authFor(ownerId, 'google-sheets');
      const values = await sheets.read(token, spreadsheetId, range);
      await markVerified(ownerId, 'google-sheets');
      return values;
    },

    async analyzeSheet(ownerId, spreadsheetId, range) {
      const token = await authFor(ownerId, 'google-sheets');
      const analysis = await sheets.analyze(token, spreadsheetId, range);
      await markVerified(ownerId, 'google-sheets');
      await audit(ownerId, 'google.workspace.sheets.analyzed', 'success', {
        spreadsheetId,
        range,
      });
      return analysis;
    },

    async writeSheet(ownerId, input) {
      const token = await authFor(ownerId, 'google-sheets');
      const result = await sheets.write(token, input);
      const readBack = await sheets.read(token, input.spreadsheetId, input.range);
      await markVerified(ownerId, 'google-sheets');
      await audit(ownerId, 'google.workspace.sheets.written', 'success', {
        spreadsheetId: input.spreadsheetId,
        range: input.range,
      });
      return { ...result, verified: readBack.values.length > 0 };
    },

    async appendSheet(ownerId, input) {
      const token = await authFor(ownerId, 'google-sheets');
      const result = await sheets.append(token, input);
      await markVerified(ownerId, 'google-sheets');
      await audit(ownerId, 'google.workspace.sheets.appended', 'success', {
        spreadsheetId: input.spreadsheetId,
      });
      return { ...result, verified: true };
    },

    async manageSheet(ownerId, input) {
      const token = await authFor(ownerId, 'google-sheets');
      if (input.action === 'add_sheet') {
        const result = await sheets.addSheet(token, input.spreadsheetId, input.sheetTitle);
        return {
          verified: true,
          detail: `Google Sheets created worksheet ${input.sheetTitle} (${result.sheetId}).`,
        };
      }
      if (input.action === 'rename_sheet') {
        await sheets.renameSheet(token, input.spreadsheetId, input.sheetId, input.sheetTitle);
        return { verified: true, detail: `Google Sheets renamed worksheet ${input.sheetId}.` };
      }
      if (input.action === 'format') {
        await sheets.formatNumber(token, input.spreadsheetId, {
          range: input.range,
          type: input.numberFormat,
        });
        return { verified: true, detail: 'Google Sheets applied the number format.' };
      }
      await sheets.sortRange(token, input.spreadsheetId, {
        range: input.range,
        dimensionIndex: input.column,
        ascending: input.ascending,
      });
      return { verified: true, detail: 'Google Sheets applied the range sort.' };
    },

    async createPresentation(ownerId, input, options = {}) {
      const token = await authFor(ownerId, 'google-slides');
      const key = options.idempotencyKey;
      if (key) {
        const existing = await findExisting(token, key, GOOGLE_SLIDES_MIME);
        if (existing) {
          return {
            resource: await slides.read(token, existing.id),
            verified: true,
            reused: true,
            detail: 'A presentation with this operation key already exists.',
          };
        }
      }
      const presentation = await slides.createOutline(token, input);
      const moveWarning = await moveToParent(token, presentation.presentationId, input.parentId);
      const stamped = await stampOperation(
        token,
        presentation.presentationId,
        'google-slides',
        key,
      );
      await markVerified(ownerId, 'google-slides');
      await audit(ownerId, 'google.workspace.slides.created', 'success', {
        presentationId: presentation.presentationId,
        slides: presentation.slideCount,
      });
      await publish(WATERFLOW_TOPICS.googleWorkspaceOperationCompleted, {
        operation: 'google.slides.create',
        presentationId: presentation.presentationId,
      });
      return {
        resource: presentation,
        verified: true,
        reused: false,
        detail:
          [moveWarning, stamped ? null : 'The idempotency marker was not written.']
            .filter(Boolean)
            .join(' ') || 'Google Slides confirmed the presentation and slide count.',
      };
    },

    async readPresentation(ownerId, presentationId) {
      const token = await authFor(ownerId, 'google-slides');
      return slides.read(token, presentationId);
    },

    async updatePresentation(ownerId, input) {
      const token = await authFor(ownerId, 'google-slides');
      let presentation: PresentationInfo;
      if (input.action === 'add_slide') {
        presentation = await slides.addSlide(token, input.presentationId, {
          title: input.title,
          ...(input.body ? { body: input.body } : {}),
        });
      } else if (input.action === 'update_text') {
        presentation = await slides.updateSlideText(token, input.presentationId, {
          slideIndex: input.slideIndex,
          placeholder: input.placeholder,
          text: input.text,
        });
      } else if (input.action === 'insert_text_box') {
        presentation = await slides.insertTextBox(token, input.presentationId, input);
      } else if (input.action === 'insert_image') {
        presentation = await slides.insertImage(token, input.presentationId, input);
      } else {
        presentation = await slides.reorderSlides(
          token,
          input.presentationId,
          input.slideObjectIds,
        );
      }
      await markVerified(ownerId, 'google-slides');
      await audit(ownerId, 'google.workspace.slides.updated', 'success', {
        presentationId: input.presentationId,
        action: input.action,
      });
      return {
        presentation,
        verified: true,
        detail: 'Google Slides confirmed the updated presentation.',
      };
    },

    async createForm(ownerId, input, options = {}) {
      const token = await authFor(ownerId, 'google-forms');
      const key = options.idempotencyKey;
      if (key) {
        const existing = await findExisting(token, key, GOOGLE_FORM_MIME);
        if (existing) {
          return {
            resource: await forms.read(token, existing.id),
            verified: true,
            reused: true,
            detail: 'A form with this operation key already exists.',
          };
        }
      }
      const form = await forms.create(token, input);
      const moveWarning = await moveToParent(token, form.formId, input.parentId);
      const stamped = await stampOperation(token, form.formId, 'google-forms', key);
      await markVerified(ownerId, 'google-forms');
      await audit(ownerId, 'google.workspace.forms.created', 'success', { formId: form.formId });
      await publish(WATERFLOW_TOPICS.googleWorkspaceOperationCompleted, {
        operation: 'google.forms.create',
        formId: form.formId,
      });
      return {
        resource: form,
        verified: true,
        reused: false,
        detail:
          [moveWarning, stamped ? null : 'The idempotency marker was not written.']
            .filter(Boolean)
            .join(' ') || 'Google Forms confirmed the form and question count.',
      };
    },

    async readForm(ownerId, formId) {
      const token = await authFor(ownerId, 'google-forms');
      return forms.read(token, formId);
    },

    async updateForm(ownerId, input) {
      const token = await authFor(ownerId, 'google-forms');
      let form: FormInfo;
      if (input.action === 'update_info') {
        form = await forms.updateInfo(token, input.formId, {
          ...(input.title === undefined ? {} : { title: input.title }),
          ...(input.description === undefined ? {} : { description: input.description }),
        });
      } else if (input.action === 'add_question') {
        form = await forms.addQuestion(token, input.formId, input.question);
      } else {
        form = await forms.updateQuestion(token, input.formId, input.itemId, input.question);
      }
      await markVerified(ownerId, 'google-forms');
      await audit(ownerId, 'google.workspace.forms.updated', 'success', {
        formId: input.formId,
        action: input.action,
      });
      return { form, verified: true, detail: 'Google Forms confirmed the updated form.' };
    },

    async formResponses(ownerId, formId, options = {}) {
      const token = await authFor(ownerId, 'google-forms');
      const responses = await forms.responses(token, formId, options);
      await markVerified(ownerId, 'google-forms');
      await audit(ownerId, 'google.workspace.forms.responses_read', 'success', {
        formId,
        count: responses.count,
      });
      return responses;
    },

    async summarizeForm(ownerId, formId) {
      const [form, responses] = await Promise.all([
        this.readForm(ownerId, formId),
        this.formResponses(ownerId, formId, { pageSize: 200 }),
      ]);
      const questionCounts = new Map<string, Map<string, number>>();
      for (const response of responses.responses) {
        for (const answer of response.answers) {
          const bucket = questionCounts.get(answer.questionId) ?? new Map<string, number>();
          for (const value of answer.values) {
            bucket.set(value, (bucket.get(value) ?? 0) + 1);
          }
          questionCounts.set(answer.questionId, bucket);
        }
      }
      return {
        formId,
        title: form.title,
        responseCount: responses.count,
        questions: responses.responses
          .flatMap((response) => response.answers)
          .filter(
            (answer, index, all) =>
              all.findIndex((entry) => entry.questionId === answer.questionId) === index,
          )
          .map((answer) => {
            const counts = questionCounts.get(answer.questionId);
            return {
              questionId: answer.questionId,
              title: answer.questionTitle,
              answered: responses.responses.filter((response) =>
                response.answers.some((entry) => entry.questionId === answer.questionId),
              ).length,
              unanswered: Math.max(
                0,
                responses.count -
                  responses.responses.filter((response) =>
                    response.answers.some((entry) => entry.questionId === answer.questionId),
                  ).length,
              ),
              choiceCounts: counts ? Object.fromEntries(counts) : null,
            };
          }),
        notes: [
          'Counts come from Google Forms responses returned for this owner connection.',
          'Respondent email addresses are not requested or exposed by A E.',
        ],
      } satisfies FormSummary;
    },

    async indexDriveSource(ownerId, fileId) {
      const token = await authFor(ownerId, 'google-drive');
      const file = await drive.getFile(token, fileId);
      if (file.mimeType === GOOGLE_FOLDER_MIME) {
        throw new ValidationError('A folder cannot be indexed as a document.');
      }
      const content = await drive.getContent(token, fileId);
      const result = await documents.ingest({
        ownerId,
        sourceType: 'drive',
        sourceId: file.id,
        name: file.name,
        mimeType: content.mimeType,
        bytes: content.bytes,
        modifiedAt: file.modifiedTime,
        metadata: {
          driveFileId: file.id,
          googleMimeType: file.mimeType,
          source: 'google-workspace',
          ownerSelected: true,
          webViewLink: file.webViewLink,
        },
        provenance: `Owner-selected Google Workspace source ${file.id} (${file.name})`,
      });
      if (result.status === 'indexed') {
        await publish(WATERFLOW_TOPICS.googleWorkspaceDocumentIndexed, {
          fileId: file.id,
          chunks: result.chunks,
        });
      }
      await audit(ownerId, 'google.workspace.document.indexed', 'success', {
        fileId,
        status: result.status,
      });
      return {
        status: result.status,
        documentId: result.document.id,
        chunks: result.chunks,
        detail: result.detail,
      };
    },

    async removeDriveIndex(ownerId, fileId) {
      return removeIndexedSource(ownerId, fileId);
    },

    async reconcileDriveIndex(ownerId) {
      const token = await authFor(ownerId, 'google-drive');
      const list = await documents.list(ownerId, 500);
      let checked = 0;
      let removed = 0;
      for (const document of list.items) {
        if (document.sourceType !== 'drive') continue;
        checked += 1;
        try {
          const file = await drive.getFile(token, document.sourceId);
          if (file.trashed) {
            if (await documents.removeLocalIndex(ownerId, document.id)) removed += 1;
          }
        } catch (error) {
          if (error instanceof WorkspaceError && error.status === 404) {
            if (await documents.removeLocalIndex(ownerId, document.id)) removed += 1;
          }
        }
      }
      return { checked, removed };
    },

    async execute(ownerId, operation, input, options = {}) {
      const summary = workspaceOperation(operation);
      if (!summary) throw new ValidationError('Unknown Google Workspace operation.');
      const idempotencyKey = options.idempotencyKey;
      const result = record(input);
      let resourceId: string | null = null;
      let resourceUrl: string | null = null;
      let detail = '';
      let output: Record<string, unknown> = {};

      if (operation === 'google.drive.search') {
        const found = await this.searchDrive(ownerId, {
          ...(optionalString(result.query) ? { query: optionalString(result.query) } : {}),
          ...(optionalString(result.nameContains)
            ? { nameContains: optionalString(result.nameContains) }
            : {}),
          ...(optionalString(result.mimeType) ? { mimeType: optionalString(result.mimeType) } : {}),
          ...(optionalString(result.folderId) ? { folderId: optionalString(result.folderId) } : {}),
          ...(optionalString(result.fullText) ? { fullText: optionalString(result.fullText) } : {}),
          ...(optionalString(result.pageToken)
            ? { pageToken: optionalString(result.pageToken) }
            : {}),
          pageSize: typeof result.pageSize === 'number' ? result.pageSize : 20,
        });
        output = { files: found.files, nextPageToken: found.nextPageToken, query: found.query };
        detail = `Google Drive returned ${found.files.length} matching file(s).`;
      } else if (operation === 'google.drive.upload') {
        throw new ValidationError('Drive upload bytes must be submitted through the upload API.');
      } else if (operation === 'google.drive.organise') {
        const action = stringValue(result.action, 'Drive organisation action', 40);
        const fileId = optionalString(result.fileId, 300);
        if (action === 'create_folder') {
          const created = await this.createDriveFolder(
            ownerId,
            {
              name: stringValue(result.name, 'Folder name', 200),
              ...(optionalString(result.parentId)
                ? { parentId: optionalString(result.parentId) }
                : {}),
            },
            { ...(idempotencyKey ? { idempotencyKey } : {}) },
          );
          resourceId = created.resource.id;
          resourceUrl = created.resource.webViewLink;
          detail = created.detail;
          output = { file: created.resource, reused: created.reused };
        } else {
          if (!fileId) throw new ValidationError('A Drive file identifier is required.');
          if (action === 'rename') {
            const file = await this.updateDriveFile(ownerId, {
              fileId,
              name: stringValue(result.name, 'File name', 200),
            });
            resourceId = file.id;
            resourceUrl = file.webViewLink;
            detail = 'Google Drive confirmed the rename.';
            output = { file };
          } else if (action === 'move') {
            const parentId = stringValue(result.parentId, 'Destination folder', 300);
            const file = await this.updateDriveFile(ownerId, {
              fileId,
              addParents: [parentId],
              removeParents: optionalString(result.removeParents)
                ? [optionalString(result.removeParents)!]
                : ['root'],
            });
            resourceId = file.id;
            resourceUrl = file.webViewLink;
            detail = 'Google Drive confirmed the move.';
            output = { file };
          } else if (action === 'share') {
            const permission = await this.shareDriveFile(ownerId, {
              fileId,
              role: stringValue(result.role, 'Sharing role', 20) as
                'reader' | 'commenter' | 'writer',
              type: stringValue(result.type, 'Sharing type', 20) as 'user' | 'group' | 'domain',
              ...(optionalString(result.emailAddress)
                ? { emailAddress: optionalString(result.emailAddress) }
                : {}),
              ...(optionalString(result.domain) ? { domain: optionalString(result.domain) } : {}),
            });
            resourceId = fileId;
            detail = 'Google Drive confirmed the permission.';
            output = permission;
          } else if (action === 'trash' || action === 'restore') {
            const file = await this.setDriveTrashed(ownerId, fileId, action === 'trash');
            resourceId = file.id;
            resourceUrl = file.webViewLink;
            detail = `Google Drive confirmed the ${action}.`;
            output = { file };
          } else {
            throw new ValidationError('Unsupported Drive organisation action.');
          }
        }
      } else if (operation === 'google.docs.create') {
        const created = await this.createDoc(
          ownerId,
          {
            title: stringValue(result.title, 'Document title', 200),
            ...(optionalString(result.body, 100_000)
              ? { body: optionalString(result.body, 100_000) }
              : {}),
            ...(optionalString(result.parentId)
              ? { parentId: optionalString(result.parentId) }
              : {}),
          },
          { ...(idempotencyKey ? { idempotencyKey } : {}) },
        );
        resourceId = created.resource.documentId;
        resourceUrl = created.resource.documentUrl;
        detail = created.detail;
        output = { document: created.resource, reused: created.reused };
      } else if (operation === 'google.docs.update') {
        const documentId = stringValue(result.documentId, 'Document identifier', 300);
        const updates = Array.isArray(result.updates)
          ? (result.updates as DocUpdateRequest[])
          : undefined;
        const updated = await this.updateDoc(ownerId, {
          documentId,
          ...(updates ? { updates } : {}),
          ...(optionalString(result.title) ? { title: optionalString(result.title) } : {}),
        });
        resourceId = updated.doc.documentId;
        resourceUrl = updated.doc.documentUrl;
        detail = updated.detail;
        output = { document: updated.doc };
      } else if (operation === 'google.docs.read') {
        const doc = await this.readDoc(
          ownerId,
          stringValue(result.documentId, 'Document identifier', 300),
        );
        resourceId = doc.documentId;
        resourceUrl = doc.documentUrl;
        detail = 'Google Docs returned the document.';
        output = { document: doc };
      } else if (operation === 'google.sheets.read') {
        const spreadsheetId = stringValue(result.spreadsheetId, 'Spreadsheet identifier', 300);
        if (result.analyze === true) {
          const analysis = await this.analyzeSheet(
            ownerId,
            spreadsheetId,
            optionalString(result.range) ?? 'A1:Z1000',
          );
          resourceId = spreadsheetId;
          detail = 'Google Sheets returned a bounded analysis of actual values.';
          output = { analysis };
        } else {
          const metadata = await this.getSheet(ownerId, spreadsheetId);
          const values = optionalString(result.range)
            ? await this.readSheetValues(ownerId, spreadsheetId, optionalString(result.range)!)
            : null;
          resourceId = spreadsheetId;
          resourceUrl = metadata.spreadsheetUrl;
          detail = 'Google Sheets returned metadata and any requested values.';
          output = { metadata, values };
        }
      } else if (operation === 'google.sheets.update') {
        const action = stringValue(result.action, 'Spreadsheet action', 40);
        const spreadsheetId = stringValue(result.spreadsheetId, 'Spreadsheet identifier', 300);
        if (action === 'write' || action === 'append') {
          const range = stringValue(result.range, 'Sheet range', 200);
          const values = Array.isArray(result.values)
            ? (result.values as (string | number | boolean | null)[][])
            : [];
          const written =
            action === 'write'
              ? await this.writeSheet(ownerId, { spreadsheetId, range, values })
              : await this.appendSheet(ownerId, { spreadsheetId, range, values });
          resourceId = spreadsheetId;
          detail = `Google Sheets confirmed ${written.updatedCells} updated cell(s).`;
          output = written;
        } else if (action === 'create') {
          const created = await this.createSheet(
            ownerId,
            {
              title: stringValue(result.title, 'Spreadsheet title', 200),
              ...(optionalString(result.parentId)
                ? { parentId: optionalString(result.parentId) }
                : {}),
            },
            { ...(idempotencyKey ? { idempotencyKey } : {}) },
          );
          resourceId = created.resource.spreadsheetId;
          resourceUrl = created.resource.spreadsheetUrl;
          detail = created.detail;
          output = { spreadsheet: created.resource, reused: created.reused };
        } else if (action === 'add_sheet') {
          const managed = await this.manageSheet(ownerId, {
            action: 'add_sheet',
            spreadsheetId,
            sheetTitle: stringValue(result.sheetTitle, 'Worksheet title', 100),
          });
          resourceId = spreadsheetId;
          detail = managed.detail;
        } else if (action === 'rename_sheet') {
          const managed = await this.manageSheet(ownerId, {
            action: 'rename_sheet',
            spreadsheetId,
            sheetId: typeof result.sheetId === 'number' ? result.sheetId : 0,
            sheetTitle: stringValue(result.sheetTitle, 'Worksheet title', 100),
          });
          resourceId = spreadsheetId;
          detail = managed.detail;
        } else if (action === 'format') {
          const managed = await this.manageSheet(ownerId, {
            action: 'format',
            spreadsheetId,
            range: stringValue(result.range, 'Sheet range', 200),
            numberFormat: stringValue(result.numberFormat, 'Number format', 20) as
              'NUMBER' | 'CURRENCY' | 'PERCENT' | 'DATE' | 'TEXT',
          });
          resourceId = spreadsheetId;
          detail = managed.detail;
        } else if (action === 'sort') {
          const managed = await this.manageSheet(ownerId, {
            action: 'sort',
            spreadsheetId,
            range: stringValue(result.range, 'Sheet range', 200),
            column: typeof result.column === 'number' ? result.column : 0,
            ascending: result.ascending !== false,
          });
          resourceId = spreadsheetId;
          detail = managed.detail;
        } else {
          throw new ValidationError('Unsupported spreadsheet action.');
        }
      } else if (operation === 'google.slides.create') {
        const outline = record(result.outline);
        const created = await this.createPresentation(
          ownerId,
          {
            title: stringValue(result.title ?? outline.title, 'Presentation title', 200),
            ...(optionalString(result.subtitle)
              ? { subtitle: optionalString(result.subtitle) }
              : {}),
            slides: Array.isArray(outline.slides)
              ? (outline.slides as SlideOutline['slides'])
              : (result.slides as SlideOutline['slides']),
            ...(optionalString(result.parentId)
              ? { parentId: optionalString(result.parentId) }
              : {}),
          },
          { ...(idempotencyKey ? { idempotencyKey } : {}) },
        );
        resourceId = created.resource.presentationId;
        resourceUrl = created.resource.presentationUrl;
        detail = created.detail;
        output = { presentation: created.resource, reused: created.reused };
      } else if (operation === 'google.slides.update') {
        const updated = await this.updatePresentation(
          ownerId,
          result as Parameters<WorkspaceService['updatePresentation']>[1],
        );
        resourceId = updated.presentation.presentationId;
        resourceUrl = updated.presentation.presentationUrl;
        detail = updated.detail;
        output = { presentation: updated.presentation };
      } else if (operation === 'google.forms.create') {
        const questions = Array.isArray(result.questions)
          ? (result.questions as FormQuestion[])
          : [];
        const created = await this.createForm(
          ownerId,
          {
            title: stringValue(result.title, 'Form title', 200),
            ...(optionalString(result.description, 2_000)
              ? { description: optionalString(result.description, 2_000) }
              : {}),
            questions,
            ...(optionalString(result.parentId)
              ? { parentId: optionalString(result.parentId) }
              : {}),
          },
          { ...(idempotencyKey ? { idempotencyKey } : {}) },
        );
        resourceId = created.resource.formId;
        resourceUrl = created.resource.editUrl;
        detail = created.detail;
        output = { form: created.resource, reused: created.reused };
      } else if (operation === 'google.forms.update') {
        const updated = await this.updateForm(
          ownerId,
          result as Parameters<WorkspaceService['updateForm']>[1],
        );
        resourceId = updated.form.formId;
        resourceUrl = updated.form.editUrl;
        detail = updated.detail;
        output = { form: updated.form };
      } else if (operation === 'google.forms.responses') {
        const formId = stringValue(result.formId, 'Form identifier', 300);
        if (result.summarize === true) {
          const summary = await this.summarizeForm(ownerId, formId);
          resourceId = formId;
          detail = `Google Forms returned ${summary.responseCount} response(s).`;
          output = { summary };
        } else {
          const responses = await this.formResponses(ownerId, formId, {
            ...(typeof result.pageSize === 'number' ? { pageSize: result.pageSize } : {}),
            ...(optionalString(result.pageToken)
              ? { pageToken: optionalString(result.pageToken) }
              : {}),
          });
          resourceId = formId;
          detail = `Google Forms returned ${responses.count} response(s).`;
          output = { responses };
        }
      } else if (operation === 'google.workspace.verify') {
        const requested = optionalString(result.serviceId, 50) as WorkspaceServiceId | undefined;
        const target = requested ?? summary.serviceId;
        const verified = await verifyService(ownerId, target);
        detail = verified.detail;
        output = { verified: verified.verified, serviceId: target };
      } else {
        throw new ValidationError('The Workspace operation has no execution path.');
      }

      await audit(ownerId, 'google.workspace.operation.completed', 'success', {
        operation,
        resourceId,
        verified: true,
      });
      return {
        status: 'completed',
        operation,
        serviceId: summary.serviceId,
        verified: true,
        resourceId,
        resourceUrl,
        detail: detail || 'Google confirmed the operation.',
        output,
      };
    },
  };
}

let service: WorkspaceService | null = null;

export function getWorkspaceService(): WorkspaceService {
  service ??= createWorkspaceService();
  return service;
}

export function resetWorkspaceServiceForTests(): void {
  service = null;
}

export const WORKSPACE_SERVICE_MIME = {
  document: GOOGLE_DOC_MIME,
  spreadsheet: GOOGLE_SHEET_MIME,
  presentation: GOOGLE_SLIDES_MIME,
  form: GOOGLE_FORM_MIME,
  folder: GOOGLE_FOLDER_MIME,
} as const;
