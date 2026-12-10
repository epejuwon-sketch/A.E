import { ValidationError } from '@/lib/platform/errors';

import { WorkspaceError } from '../errors';
import {
  googleJsonBody,
  readGoogleError,
  requestGoogleJson,
  type WorkspaceTransport,
} from '../transport';
import type {
  DriveFile,
  DriveFileContent,
  DrivePermissionInput,
  DriveSearchInput,
  DriveSearchResult,
  DriveUpdateInput,
  DriveUploadInput,
} from '../types';

const SERVICE_ID = 'google-drive';
const DRIVE_API = 'https://www.googleapis.com/drive/v3';
const UPLOAD_API = 'https://www.googleapis.com/upload/drive/v3';
const FILE_FIELDS =
  'id,name,mimeType,modifiedTime,createdTime,size,md5Checksum,webViewLink,parents,trashed,shared,owners(displayName,emailAddress),capabilities(canEdit,canShare,canDownload)';
const MAX_DOWNLOAD_BYTES = 2_000_000;
const MAX_UPLOAD_BYTES = 25_000_000;
const RESUMABLE_THRESHOLD = 5_000_000;

interface DriveFilePayload {
  id?: string;
  name?: string;
  mimeType?: string;
  modifiedTime?: string;
  createdTime?: string;
  size?: string;
  md5Checksum?: string;
  webViewLink?: string;
  parents?: string[];
  trashed?: boolean;
  shared?: boolean;
  owners?: { displayName?: string; emailAddress?: string }[];
  capabilities?: { canEdit?: boolean; canShare?: boolean; canDownload?: boolean };
}

interface DriveListPayload {
  files?: DriveFilePayload[];
  nextPageToken?: string;
}

function quote(value: string): string {
  return `'${value.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`;
}

function safeQueryPart(value: string, label: string): string {
  if (
    value.length === 0 ||
    value.length > 300 ||
    Array.from(value).some((character) => character.charCodeAt(0) < 32)
  ) {
    throw new ValidationError(`The Drive ${label} is not a valid query value.`);
  }
  return value;
}

export function buildDriveQuery(input: DriveSearchInput): string {
  const parts: string[] = [];
  if (!input.includeTrashed) parts.push('trashed = false');
  if (input.nameContains) {
    parts.push(`name contains ${quote(safeQueryPart(input.nameContains, 'filename'))}`);
  }
  if (input.fullText) {
    parts.push(`fullText contains ${quote(safeQueryPart(input.fullText, 'full-text term'))}`);
  }
  if (input.mimeType) {
    parts.push(`mimeType = ${quote(safeQueryPart(input.mimeType, 'MIME type'))}`);
  }
  if (input.folderId) {
    parts.push(`${quote(safeQueryPart(input.folderId, 'folder id'))} in parents`);
  }
  if (input.modifiedAfter) {
    const parsed = Date.parse(input.modifiedAfter);
    if (!Number.isFinite(parsed)) {
      throw new ValidationError('The Drive modified-after date must be an ISO date.');
    }
    parts.push(`modifiedTime > ${quote(new Date(parsed).toISOString())}`);
  }
  if (input.query) {
    const raw = safeQueryPart(input.query, 'query');
    if (/[()]/.test(raw) && raw.split('(').length !== raw.split(')').length) {
      throw new ValidationError('The Drive query has unbalanced parentheses.');
    }
    parts.push(`(${raw})`);
  }
  return parts.join(' and ') || 'trashed = false';
}

function fileFromPayload(payload: DriveFilePayload): DriveFile {
  if (!payload.id || !payload.name) {
    throw new WorkspaceError({
      code: 'provider_unavailable',
      status: 502,
      message: 'Google Drive returned a file without an id or name.',
      publicMessage: 'Google returned an incomplete file record.',
      providerCode: 'invalid_file_record',
      serviceId: SERVICE_ID,
    });
  }
  return {
    id: payload.id,
    name: payload.name,
    mimeType: payload.mimeType ?? 'application/octet-stream',
    modifiedTime: payload.modifiedTime ?? null,
    createdTime: payload.createdTime ?? null,
    size: payload.size ? Number(payload.size) : null,
    md5Checksum: payload.md5Checksum ?? null,
    webViewLink: payload.webViewLink ?? null,
    parents: payload.parents ?? [],
    trashed: payload.trashed === true,
    shared: payload.shared === true,
    owners: (payload.owners ?? []).map((owner) => ({
      displayName: owner.displayName ?? null,
      emailAddress: owner.emailAddress ?? null,
    })),
    capabilities: {
      canEdit: payload.capabilities?.canEdit === true,
      canShare: payload.capabilities?.canShare === true,
      canDownload: payload.capabilities?.canDownload === true,
    },
  };
}

function multipartBody(
  metadata: Record<string, unknown>,
  bytes: Uint8Array,
  mimeType: string,
): { body: Uint8Array; contentType: string } {
  const boundary = `ae-${crypto.randomUUID()}`;
  const encoder = new TextEncoder();
  const head = encoder.encode(
    `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(metadata)}\r\n--${boundary}\r\nContent-Type: ${mimeType}\r\n\r\n`,
  );
  const tail = encoder.encode(`\r\n--${boundary}--`);
  const body = new Uint8Array(head.length + bytes.length + tail.length);
  body.set(head, 0);
  body.set(bytes, head.length);
  body.set(tail, head.length + bytes.length);
  return { body, contentType: `multipart/related; boundary=${boundary}` };
}

export interface DriveAdapter {
  search(accessToken: string, input: DriveSearchInput): Promise<DriveSearchResult>;
  getFile(accessToken: string, fileId: string): Promise<DriveFile>;
  getContent(accessToken: string, fileId: string): Promise<DriveFileContent>;
  createFolder(
    accessToken: string,
    input: { name: string; parentId?: string | null },
  ): Promise<DriveFile>;
  updateFile(accessToken: string, input: DriveUpdateInput): Promise<DriveFile>;
  upload(accessToken: string, input: DriveUploadInput): Promise<DriveFile>;
  setTrashed(accessToken: string, fileId: string, trashed: boolean): Promise<DriveFile>;
  share(accessToken: string, input: DrivePermissionInput): Promise<{ permissionId: string }>;
}

export function createDriveAdapter(transport: WorkspaceTransport): DriveAdapter {
  async function fileRequest(
    accessToken: string,
    method: 'POST' | 'PATCH' | 'GET',
    url: string,
    payload?: unknown,
  ): Promise<DriveFile> {
    const body = payload === undefined ? {} : googleJsonBody(payload);
    const result = await requestGoogleJson<DriveFilePayload>(
      transport,
      {
        method,
        url,
        accessToken,
        ...(payload === undefined ? {} : body),
      },
      SERVICE_ID,
    );
    return fileFromPayload(result);
  }

  return {
    async search(accessToken, input) {
      const params = new URLSearchParams({
        q: buildDriveQuery(input),
        pageSize: String(Math.min(100, Math.max(1, input.pageSize ?? 20))),
        fields: `nextPageToken,files(${FILE_FIELDS})`,
        orderBy: 'modifiedTime desc',
      });
      if (input.pageToken) params.set('pageToken', input.pageToken);
      const payload = await requestGoogleJson<DriveListPayload>(
        transport,
        {
          method: 'GET',
          url: `${DRIVE_API}/files?${params.toString()}`,
          accessToken,
        },
        SERVICE_ID,
      );
      return {
        files: (payload.files ?? []).map(fileFromPayload),
        nextPageToken: payload.nextPageToken ?? null,
        query: params.get('q') ?? 'trashed = false',
      };
    },

    async getFile(accessToken, fileId) {
      return fileRequest(
        accessToken,
        'GET',
        `${DRIVE_API}/files/${encodeURIComponent(fileId)}?fields=${encodeURIComponent(FILE_FIELDS)}`,
      );
    },

    async getContent(accessToken, fileId) {
      const metadata = await this.getFile(accessToken, fileId);
      if (metadata.size !== null && metadata.size > MAX_DOWNLOAD_BYTES) {
        throw new WorkspaceError({
          code: 'validation_error',
          status: 413,
          message: 'The Drive file exceeds the bounded download limit.',
          publicMessage: 'That file is too large to retrieve in A E. Download it from Drive.',
          providerCode: 'file_too_large',
          serviceId: SERVICE_ID,
        });
      }
      const native = metadata.mimeType.startsWith('application/vnd.google-apps.');
      const exportType =
        metadata.mimeType === 'application/vnd.google-apps.document'
          ? 'text/plain'
          : metadata.mimeType === 'application/vnd.google-apps.spreadsheet'
            ? 'text/csv'
            : metadata.mimeType === 'application/vnd.google-apps.presentation'
              ? 'text/plain'
              : null;
      if (native && !exportType) {
        throw new WorkspaceError({
          code: 'validation_error',
          status: 415,
          message: `Drive export is not implemented for ${metadata.mimeType}.`,
          publicMessage: 'That Google-native format cannot be exported by A E.',
          providerCode: 'unsupported_export',
          serviceId: SERVICE_ID,
        });
      }
      const url = exportType
        ? `${DRIVE_API}/files/${encodeURIComponent(fileId)}/export?mimeType=${encodeURIComponent(exportType)}`
        : `${DRIVE_API}/files/${encodeURIComponent(fileId)}?alt=media`;
      const response = await transport.request({ method: 'GET', url, accessToken });
      if (!response.ok) throw await readGoogleError(response, SERVICE_ID);
      const bytes = await response.bytes();
      if (bytes.length > MAX_DOWNLOAD_BYTES) {
        throw new WorkspaceError({
          code: 'validation_error',
          status: 413,
          message: 'The Drive download exceeded the bounded limit.',
          publicMessage: 'That file is too large to retrieve in A E.',
          providerCode: 'file_too_large',
          serviceId: SERVICE_ID,
        });
      }
      return {
        bytes,
        mimeType: response.contentType ?? exportType ?? metadata.mimeType,
        name: metadata.name,
        truncated: false,
      };
    },

    async createFolder(accessToken, input) {
      const body = googleJsonBody({
        name: input.name,
        mimeType: 'application/vnd.google-apps.folder',
        ...(input.parentId ? { parents: [input.parentId] } : {}),
      });
      return fileRequest(
        accessToken,
        'POST',
        `${DRIVE_API}/files?fields=${encodeURIComponent(FILE_FIELDS)}`,
        body.body ? JSON.parse(body.body) : {},
      );
    },

    async updateFile(accessToken, input) {
      const params = new URLSearchParams({ fields: FILE_FIELDS });
      if (input.addParents?.length) params.set('addParents', input.addParents.join(','));
      if (input.removeParents?.length) params.set('removeParents', input.removeParents.join(','));
      const body = googleJsonBody({
        ...(input.name === undefined ? {} : { name: input.name }),
        ...(input.description === undefined ? {} : { description: input.description }),
        ...(input.starred === undefined ? {} : { starred: input.starred }),
        ...(input.appProperties === undefined ? {} : { appProperties: input.appProperties }),
      });
      return fileRequest(
        accessToken,
        'PATCH',
        `${DRIVE_API}/files/${encodeURIComponent(input.fileId)}?${params.toString()}`,
        body.body ? JSON.parse(body.body) : {},
      );
    },

    async upload(accessToken, input) {
      if (input.bytes.length === 0) throw new ValidationError('The upload is empty.');
      if (input.bytes.length > MAX_UPLOAD_BYTES) {
        throw new ValidationError('The upload exceeds the 25 MB application limit.');
      }
      const metadata = {
        name: input.name,
        mimeType: input.mimeType,
        ...(input.parentId ? { parents: [input.parentId] } : {}),
        ...(input.description ? { description: input.description } : {}),
      };
      if (input.bytes.length > RESUMABLE_THRESHOLD) {
        const start = await transport.request({
          method: 'POST',
          url: `${UPLOAD_API}/files?uploadType=resumable&fields=${encodeURIComponent(FILE_FIELDS)}`,
          accessToken,
          headers: {
            'content-type': 'application/json; charset=utf-8',
            'x-upload-content-type': input.mimeType,
            'x-upload-content-length': String(input.bytes.length),
          },
          body: JSON.stringify(metadata),
        });
        if (!start.ok) throw await readGoogleError(start, SERVICE_ID);
        const location = start.header('location');
        if (!location) {
          throw new WorkspaceError({
            code: 'provider_unavailable',
            status: 502,
            message: 'Google did not return a resumable upload URL.',
            publicMessage: 'Google did not start the upload. Nothing was confirmed.',
            providerCode: 'missing_upload_url',
            serviceId: SERVICE_ID,
          });
        }
        const uploaded = await transport.request({
          method: 'PUT',
          url: location,
          accessToken,
          headers: { 'content-type': input.mimeType },
          body: input.bytes,
        });
        if (!uploaded.ok) throw await readGoogleError(uploaded, SERVICE_ID);
        const uploadedText = await uploaded.text();
        return fileFromPayload(JSON.parse(uploadedText) as DriveFilePayload);
      }
      const multipart = multipartBody(metadata, input.bytes, input.mimeType);
      const payload = await requestGoogleJson<DriveFilePayload>(
        transport,
        {
          method: 'POST',
          url: `${UPLOAD_API}/files?uploadType=multipart&fields=${encodeURIComponent(FILE_FIELDS)}`,
          accessToken,
          headers: { 'content-type': multipart.contentType },
          body: multipart.body,
        },
        SERVICE_ID,
      );
      return fileFromPayload(payload);
    },

    async setTrashed(accessToken, fileId, trashed) {
      return fileRequest(
        accessToken,
        'PATCH',
        `${DRIVE_API}/files/${encodeURIComponent(fileId)}?fields=${encodeURIComponent(FILE_FIELDS)}`,
        { trashed },
      );
    },

    async share(accessToken, input) {
      if (input.type === 'domain' ? !input.domain : !input.emailAddress) {
        throw new ValidationError('A sharing target address is required.');
      }
      if (input.emailAddress && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(input.emailAddress)) {
        throw new ValidationError('The sharing address is not valid.');
      }
      const payload = await requestGoogleJson<{ id?: string }>(
        transport,
        {
          method: 'POST',
          url: `${DRIVE_API}/files/${encodeURIComponent(input.fileId)}/permissions?fields=id`,
          accessToken,
          ...googleJsonBody({
            role: input.role,
            type: input.type,
            ...(input.emailAddress ? { emailAddress: input.emailAddress } : {}),
            ...(input.domain ? { domain: input.domain } : {}),
            sendNotificationEmail: input.sendNotificationEmail !== false,
          }),
        },
        SERVICE_ID,
      );
      if (!payload.id) throw new ValidationError('Google did not return a permission identifier.');
      return { permissionId: payload.id };
    },
  };
}
