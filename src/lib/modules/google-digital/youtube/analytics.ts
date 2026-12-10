import { queryString, requestDigitalJson, type DigitalTransport } from '../http';
import type { DigitalTable } from '../types';

const API = 'https://youtubeanalytics.googleapis.com/v2/reports';

interface ReportResponse {
  columnHeaders?: { name?: string; dataType?: string }[];
  rows?: (string | number)[][];
}

export interface YouTubeAnalyticsAdapter {
  report(
    token: string,
    input: {
      channelId?: string;
      startDate: string;
      endDate: string;
      metrics: string[];
      dimensions: string[];
      sort?: string[];
      maxResults?: number;
    },
  ): Promise<DigitalTable>;
}

export function createYouTubeAnalyticsAdapter(
  transport: DigitalTransport,
): YouTubeAnalyticsAdapter {
  return {
    async report(token, input) {
      const query = queryString({
        ids: input.channelId ? `channel==${input.channelId}` : 'channel==MINE',
        startDate: input.startDate,
        endDate: input.endDate,
        metrics: input.metrics.join(','),
        ...(input.dimensions.length ? { dimensions: input.dimensions.join(',') } : {}),
        ...(input.sort?.length ? { sort: input.sort.join(',') } : {}),
        maxResults: Math.min(200, Math.max(1, input.maxResults ?? 100)),
      });
      const response = await requestDigitalJson<ReportResponse>(
        transport,
        {
          method: 'GET',
          url: `${API}?${query}`,
          headers: { authorization: `Bearer ${token}` },
        },
        'google-youtube-analytics',
      );
      return {
        columns: (response.columnHeaders ?? []).map((header) => header.name ?? ''),
        rows: response.rows ?? [],
        rowCount: response.rows?.length ?? 0,
        nextPageToken: null,
      };
    },
  };
}
