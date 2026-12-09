import {
  googleJsonBody,
  requestGoogleJson,
  type WorkspaceTransport,
} from '@/lib/modules/google-workspace/transport';

import { redactLogText } from '../http';
import type { CloudLogEntry, CloudLogGroup, CloudLogSearchResult } from '../types';

const LOGGING = 'https://logging.googleapis.com/v2';

interface ApiEntry {
  insertId?: string;
  logName?: string;
  severity?: string;
  timestamp?: string;
  textPayload?: string;
  jsonPayload?: { message?: string; [key: string]: unknown };
  protoPayload?: { status?: { message?: string } };
  resource?: { type?: string; labels?: Record<string, string> };
}

function messageFor(entry: ApiEntry): string {
  if (typeof entry.textPayload === 'string') return entry.textPayload;
  if (typeof entry.jsonPayload?.message === 'string') return entry.jsonPayload.message;
  if (typeof entry.protoPayload?.status?.message === 'string') {
    return entry.protoPayload.status.message;
  }
  if (entry.jsonPayload) {
    return JSON.stringify(entry.jsonPayload).slice(0, 4_000);
  }
  return '';
}

function normaliseGroup(message: string): string {
  return message
    .replace(/\b[0-9a-f]{8}-[0-9a-f-]{27,}\b/gi, '<id>')
    .replace(/\b\d{4,}\b/g, '<n>')
    .replace(/\s+/g, ' ')
    .slice(0, 160);
}

export interface LoggingAdapter {
  search(
    token: string,
    input: {
      projectId: string;
      filter: string;
      pageSize?: number;
      pageToken?: string;
      order?: 'asc' | 'desc';
    },
  ): Promise<CloudLogSearchResult>;
}

export function createLoggingAdapter(
  transport: WorkspaceTransport,
  now: () => string,
): LoggingAdapter {
  return {
    async search(token, input) {
      const pageSize = Math.min(input.pageSize ?? 50, 100);
      const result = await requestGoogleJson<{
        entries?: ApiEntry[];
        nextPageToken?: string;
      }>(
        transport,
        {
          method: 'POST',
          url: `${LOGGING}/entries:list`,
          accessToken: token,
          ...googleJsonBody({
            resourceNames: [`projects/${input.projectId}`],
            filter: input.filter,
            orderBy: input.order === 'asc' ? 'timestamp asc' : 'timestamp desc',
            pageSize,
          }),
        },
        'google-cloud-logging',
      );
      let redactionsApplied = 0;
      const entries: CloudLogEntry[] = (result.entries ?? []).map((entry) => {
        const raw = messageFor(entry);
        const redacted = redactLogText(raw);
        redactionsApplied += redacted.redactions;
        return {
          timestamp: entry.timestamp ?? null,
          severity: entry.severity ?? 'DEFAULT',
          resourceType: entry.resource?.type ?? null,
          resourceLabels: Object.fromEntries(
            Object.entries(entry.resource?.labels ?? {}).map(([key, value]) => {
              const label = redactLogText(value);
              redactionsApplied += label.redactions;
              return [key, label.text];
            }),
          ),
          message: redacted.text.slice(0, 20_000),
          redacted: redacted.redactions > 0,
          insertId: entry.insertId ?? null,
          logName: entry.logName ?? null,
        };
      });
      const groups = new Map<string, CloudLogGroup>();
      for (const entry of entries) {
        const key = `${entry.severity}:${normaliseGroup(entry.message)}`;
        const current = groups.get(key);
        if (current) {
          current.count += 1;
          current.lastSeen = entry.timestamp ?? current.lastSeen;
        } else {
          groups.set(key, {
            key,
            severity: entry.severity,
            count: 1,
            firstSeen: entry.timestamp,
            lastSeen: entry.timestamp,
            sample: entry.message.slice(0, 240),
          });
        }
      }
      return {
        entries,
        groups: [...groups.values()].sort((a, b) => b.count - a.count).slice(0, 20),
        nextPageToken: result.nextPageToken ?? null,
        sourceApi: 'Cloud Logging API v2',
        observedAt: now(),
        redactionsApplied,
      };
    },
  };
}
