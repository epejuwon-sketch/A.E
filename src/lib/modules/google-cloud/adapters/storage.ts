import { createHash } from 'node:crypto';

import {
  requestGoogleJson,
  type WorkspaceTransport,
} from '@/lib/modules/google-workspace/transport';

import { requestGoogleBytes } from '../http';
import type { CloudDownload, CloudPage, CloudStorageBucket, CloudStorageObject } from '../types';

const STORAGE = 'https://storage.googleapis.com/storage/v1';
const UPLOAD = 'https://storage.googleapis.com/upload/storage/v1';

interface ApiBucket {
  name?: string;
  projectNumber?: string;
  location?: string;
  storageClass?: string;
  updated?: string;
  versioning?: { enabled?: boolean };
  lifecycle?: { rule?: unknown[] };
}

interface ApiObject {
  bucket?: string;
  name?: string;
  size?: string;
  contentType?: string;
  updated?: string;
  generation?: string;
  md5Hash?: string;
}

function mapBucket(bucket: ApiBucket, observedAt: string): CloudStorageBucket {
  return {
    name: bucket.name ?? 'unknown',
    projectNumber: bucket.projectNumber ?? null,
    location: bucket.location ?? null,
    storageClass: bucket.storageClass ?? null,
    versioning: bucket.versioning?.enabled === true,
    lifecycleRuleCount: bucket.lifecycle?.rule?.length ?? 0,
    updated: bucket.updated ?? null,
    sourceApi: 'Cloud Storage JSON API v1',
    observedAt,
  };
}

function mapObject(object: ApiObject, observedAt: string): CloudStorageObject {
  return {
    bucket: object.bucket ?? 'unknown',
    name: object.name ?? 'unknown',
    size: object.size ? Number(object.size) : null,
    contentType: object.contentType ?? null,
    updated: object.updated ?? null,
    generation: object.generation ?? null,
    md5Hash: object.md5Hash ?? null,
    sourceApi: 'Cloud Storage JSON API v1',
    observedAt,
  };
}

function objectPath(name: string): string {
  return encodeURIComponent(name);
}

export interface StorageAdapter {
  listBuckets(
    token: string,
    input: { projectId: string; pageSize?: number; pageToken?: string },
  ): Promise<CloudPage<CloudStorageBucket>>;
  getBucket(token: string, bucket: string): Promise<CloudStorageBucket>;
  listObjects(
    token: string,
    input: { bucket: string; prefix?: string; pageSize?: number; pageToken?: string },
  ): Promise<CloudPage<CloudStorageObject>>;
  getObject(token: string, bucket: string, name: string): Promise<CloudStorageObject>;
  downloadObject(
    token: string,
    input: { bucket: string; name: string; maxBytes: number },
  ): Promise<CloudDownload>;
  uploadObject(
    token: string,
    input: { bucket: string; name: string; contentType: string; bytes: Uint8Array },
  ): Promise<CloudStorageObject>;
  createFolder(
    token: string,
    input: { bucket: string; prefix: string },
  ): Promise<CloudStorageObject>;
  deleteObject(
    token: string,
    input: { bucket: string; name: string },
  ): Promise<{ verified: boolean }>;
}

export function createStorageAdapter(
  transport: WorkspaceTransport,
  now: () => string,
): StorageAdapter {
  return {
    async listBuckets(token, input) {
      const params = new URLSearchParams({
        project: input.projectId,
        maxResults: String(Math.min(input.pageSize ?? 25, 100)),
      });
      if (input.pageToken) params.set('pageToken', input.pageToken);
      const result = await requestGoogleJson<{
        items?: ApiBucket[];
        nextPageToken?: string;
      }>(
        transport,
        {
          method: 'GET',
          url: `${STORAGE}/b?${params.toString()}`,
          accessToken: token,
        },
        'google-cloud-storage',
      );
      const observedAt = now();
      return {
        items: (result.items ?? []).map((bucket) => mapBucket(bucket, observedAt)),
        nextPageToken: result.nextPageToken ?? null,
        sourceApi: 'Cloud Storage JSON API v1',
        observedAt,
        truncated: Boolean(result.nextPageToken),
      };
    },

    async getBucket(token, bucket) {
      const result = await requestGoogleJson<ApiBucket>(
        transport,
        {
          method: 'GET',
          url: `${STORAGE}/b/${encodeURIComponent(bucket)}`,
          accessToken: token,
        },
        'google-cloud-storage',
      );
      return mapBucket(result, now());
    },

    async listObjects(token, input) {
      const params = new URLSearchParams({
        maxResults: String(Math.min(input.pageSize ?? 50, 100)),
      });
      if (input.prefix) params.set('prefix', input.prefix);
      if (input.pageToken) params.set('pageToken', input.pageToken);
      const result = await requestGoogleJson<{
        items?: ApiObject[];
        nextPageToken?: string;
      }>(
        transport,
        {
          method: 'GET',
          url: `${STORAGE}/b/${encodeURIComponent(input.bucket)}/o?${params.toString()}`,
          accessToken: token,
        },
        'google-cloud-storage',
      );
      const observedAt = now();
      return {
        items: (result.items ?? []).map((object) => mapObject(object, observedAt)),
        nextPageToken: result.nextPageToken ?? null,
        sourceApi: 'Cloud Storage JSON API v1',
        observedAt,
        truncated: Boolean(result.nextPageToken),
      };
    },

    async getObject(token, bucket, name) {
      const result = await requestGoogleJson<ApiObject>(
        transport,
        {
          method: 'GET',
          url: `${STORAGE}/b/${encodeURIComponent(bucket)}/o/${objectPath(name)}`,
          accessToken: token,
        },
        'google-cloud-storage',
      );
      return mapObject(result, now());
    },

    async downloadObject(token, input) {
      const result = await requestGoogleBytes(
        transport,
        {
          method: 'GET',
          url: `${STORAGE}/b/${encodeURIComponent(input.bucket)}/o/${objectPath(input.name)}?alt=media`,
          accessToken: token,
        },
        'google-cloud-storage',
        input.maxBytes,
      );
      return {
        bucket: input.bucket,
        name: input.name,
        contentType: result.contentType,
        bytes: result.bytes,
        sha256: createHash('sha256').update(result.bytes).digest('hex'),
        size: result.bytes.byteLength,
      };
    },

    async uploadObject(token, input) {
      const result = await requestGoogleJson<ApiObject>(
        transport,
        {
          method: 'POST',
          url: `${UPLOAD}/b/${encodeURIComponent(input.bucket)}/o?uploadType=media&name=${objectPath(input.name)}`,
          accessToken: token,
          headers: { 'content-type': input.contentType },
          body: input.bytes,
        },
        'google-cloud-storage',
      );
      return mapObject(result, now());
    },

    async createFolder(token, input) {
      return this.uploadObject(token, {
        bucket: input.bucket,
        name: `${input.prefix.replace(/\/+$/, '')}/`,
        contentType: 'application/x-directory',
        bytes: new Uint8Array(),
      });
    },

    async deleteObject(token, input) {
      await requestGoogleBytes(
        transport,
        {
          method: 'DELETE',
          url: `${STORAGE}/b/${encodeURIComponent(input.bucket)}/o/${objectPath(input.name)}`,
          accessToken: token,
        },
        'google-cloud-storage',
        1,
      );
      try {
        await this.getObject(token, input.bucket, input.name);
        return { verified: false };
      } catch (error) {
        if (error instanceof Error && 'code' in error && error.code === 'not_found') {
          return { verified: true };
        }
        return { verified: false };
      }
    },
  };
}
