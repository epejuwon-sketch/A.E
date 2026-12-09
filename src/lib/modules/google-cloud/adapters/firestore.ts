import {
  requestGoogleJson,
  type WorkspaceTransport,
} from '@/lib/modules/google-workspace/transport';

import type { CloudFirestoreDatabase, CloudFirestoreDocument, CloudFirestoreIndex } from '../types';

const FIRESTORE = 'https://firestore.googleapis.com/v1';

interface ApiDatabase {
  name?: string;
  uid?: string;
  locationId?: string;
  type?: string;
  concurrencyMode?: string;
  appEngineIntegrationMode?: string;
  deleteProtectionState?: string;
}

interface ApiIndex {
  name?: string;
  queryScope?: string;
  state?: string;
  fields?: { fieldPath?: string }[];
}

interface ApiValue {
  nullValue?: null;
  booleanValue?: boolean;
  integerValue?: string;
  doubleValue?: number;
  timestampValue?: string;
  stringValue?: string;
  bytesValue?: string;
  referenceValue?: string;
  geoPointValue?: { latitude?: number; longitude?: number };
  arrayValue?: { values?: ApiValue[] };
  mapValue?: { fields?: Record<string, ApiValue> };
}

function decodeValue(value: ApiValue, depth = 0): unknown {
  if (depth > 5) return '[depth-limit]';
  if (value.nullValue !== undefined) return null;
  if (typeof value.booleanValue === 'boolean') return value.booleanValue;
  if (typeof value.integerValue === 'string') {
    const parsed = Number(value.integerValue);
    return Number.isFinite(parsed) ? parsed : value.integerValue;
  }
  if (typeof value.doubleValue === 'number') return value.doubleValue;
  if (typeof value.timestampValue === 'string') return value.timestampValue;
  if (typeof value.stringValue === 'string') return value.stringValue.slice(0, 20_000);
  if (typeof value.bytesValue === 'string') return '[binary value omitted]';
  if (typeof value.referenceValue === 'string') return value.referenceValue;
  if (value.geoPointValue) {
    return {
      latitude: value.geoPointValue.latitude ?? null,
      longitude: value.geoPointValue.longitude ?? null,
    };
  }
  if (value.arrayValue) {
    return (value.arrayValue.values ?? [])
      .slice(0, 50)
      .map((entry) => decodeValue(entry, depth + 1));
  }
  if (value.mapValue?.fields) {
    return Object.fromEntries(
      Object.entries(value.mapValue.fields)
        .slice(0, 50)
        .map(([key, entry]) => [key, decodeValue(entry, depth + 1)]),
    );
  }
  return null;
}

function mapDatabase(database: ApiDatabase, observedAt: string): CloudFirestoreDatabase {
  const name = database.name ?? 'unknown';
  return {
    name,
    databaseId: name.split('/').at(-1) ?? 'unknown',
    locationId: database.locationId ?? null,
    type: database.type ?? null,
    concurrencyMode: database.concurrencyMode ?? null,
    appEngineIntegrationMode: database.appEngineIntegrationMode ?? null,
    deleteProtectionState: database.deleteProtectionState ?? null,
    sourceApi: 'Cloud Firestore Admin API v1',
    observedAt,
  };
}

export interface FirestoreAdapter {
  listDatabases(token: string, projectId: string): Promise<CloudFirestoreDatabase[]>;
  listIndexes(
    token: string,
    input: { projectId: string; databaseId: string },
  ): Promise<CloudFirestoreIndex[]>;
  readDocument(
    token: string,
    input: { projectId: string; databaseId: string; documentPath: string },
  ): Promise<CloudFirestoreDocument>;
}

export function createFirestoreAdapter(
  transport: WorkspaceTransport,
  now: () => string,
): FirestoreAdapter {
  const databaseRoot = (projectId: string, databaseId: string) =>
    `${FIRESTORE}/projects/${encodeURIComponent(projectId)}/databases/${encodeURIComponent(databaseId)}`;

  return {
    async listDatabases(token, projectId) {
      const result = await requestGoogleJson<{ databases?: ApiDatabase[] }>(
        transport,
        {
          method: 'GET',
          url: `${FIRESTORE}/projects/${encodeURIComponent(projectId)}/databases?pageSize=100`,
          accessToken: token,
        },
        'firestore',
      );
      const observedAt = now();
      return (result.databases ?? []).map((database) => mapDatabase(database, observedAt));
    },

    async listIndexes(token, input) {
      const root = databaseRoot(input.projectId, input.databaseId);
      const groups = await requestGoogleJson<{
        collectionGroups?: { name?: string }[];
      }>(
        transport,
        {
          method: 'GET',
          url: `${root}/collectionGroups?pageSize=20`,
          accessToken: token,
        },
        'firestore',
      );
      const indexes: CloudFirestoreIndex[] = [];
      for (const group of (groups.collectionGroups ?? []).slice(0, 5)) {
        const groupId = group.name?.split('/').at(-1);
        if (!groupId) continue;
        try {
          const result = await requestGoogleJson<{ indexes?: ApiIndex[] }>(
            transport,
            {
              method: 'GET',
              url: `${root}/collectionGroups/${encodeURIComponent(groupId)}/indexes?pageSize=100`,
              accessToken: token,
            },
            'firestore',
          );
          for (const index of result.indexes ?? []) {
            indexes.push({
              name: index.name ?? 'unknown',
              collectionGroup: groupId,
              state: index.state ?? 'UNKNOWN',
              queryScope: index.queryScope ?? 'UNKNOWN',
              fields: (index.fields ?? []).map((field) => field.fieldPath ?? 'unknown'),
              sourceApi: 'Cloud Firestore Admin API v1',
            });
          }
        } catch {
          // A collection group may be inaccessible while the database remains readable.
        }
      }
      return indexes;
    },

    async readDocument(token, input) {
      const result = await requestGoogleJson<{
        name?: string;
        createTime?: string;
        updateTime?: string;
        fields?: Record<string, ApiValue>;
      }>(
        transport,
        {
          method: 'GET',
          url: `${databaseRoot(input.projectId, input.databaseId)}/documents/${input.documentPath
            .split('/')
            .map((segment) => encodeURIComponent(segment))
            .join('/')}`,
          accessToken: token,
        },
        'firestore',
      );
      return {
        path: result.name?.split('/documents/')[1] ?? input.documentPath,
        createTime: result.createTime ?? null,
        updateTime: result.updateTime ?? null,
        fields: Object.fromEntries(
          Object.entries(result.fields ?? {})
            .slice(0, 100)
            .map(([key, value]) => [key, decodeValue(value)]),
        ),
        sourceApi: 'Cloud Firestore Admin API v1',
        observedAt: now(),
      };
    },
  };
}
