import { createHash } from 'node:crypto';

import type { DocumentRepository } from '@/lib/modules/documents';

import type {
  AdsPerformanceReport,
  AnalyticsReport,
  DigitalReport,
  DigitalTable,
  SearchPerformanceReport,
  YouTubeChannel,
} from './types';

function cell(value: string | number | null): string {
  if (value === null) return '—';
  return String(value).replaceAll('|', '\\|').replace(/\s+/g, ' ').trim();
}

function table(columns: string[], rows: (string | number | null)[][]): string {
  const head = `| ${columns.map(cell).join(' | ')} |`;
  const rule = `| ${columns.map(() => '---').join(' | ')} |`;
  return [head, rule, ...rows.map((row) => `| ${row.map(cell).join(' | ')} |`)].join('\n');
}

function version(markdown: string): string {
  return createHash('sha256').update(markdown).digest('hex').slice(0, 12);
}

function sourceList(report: DigitalReport): string {
  return report.sources
    .map(
      (source) =>
        `- ${source.provider}: ${source.account} · ${source.period.startDate} to ${source.period.endDate} · observed ${source.observedAt}${source.limitations.length ? ` · limitations: ${source.limitations.join('; ')}` : ''}`,
    )
    .join('\n');
}

type ReportDraft = Omit<DigitalReport, 'markdown' | 'version' | 'documentId' | 'untrusted'> & {
  markdown: string;
};

function finish(report: ReportDraft): DigitalReport {
  const contentVersion = version(
    JSON.stringify({
      title: report.title,
      body: report.markdown,
      sources: report.sources,
    }),
  );
  const markdown = [
    `# ${report.title}`,
    '',
    `Generated ${report.generatedAt}. This report contains provider-returned data and explicit limitations.`,
    '',
    report.markdown,
    '',
    '## Sources and observation times',
    sourceList({ ...report, markdown: '', version: '', documentId: null, untrusted: true }),
  ].join('\n');
  return { ...report, markdown, version: contentVersion, documentId: null, untrusted: true };
}

export function buildWebsiteReport(input: {
  analytics: AnalyticsReport;
  search: SearchPerformanceReport;
}): DigitalReport {
  const analyticsRows = input.analytics.rows
    .slice(0, 50)
    .map((row) => Object.values(row).map((value) => value));
  const searchRows = input.search.rows
    .slice(0, 50)
    .map((row) => [...row.keys, row.clicks, row.impressions, row.ctr, row.position]);
  const report = finish({
    kind: 'website',
    title: 'Website performance investigation',
    sources: [
      {
        provider: 'analytics',
        account: `GA4 property ${input.analytics.propertyId}`,
        period: { startDate: input.analytics.startDate, endDate: input.analytics.endDate },
        observedAt: input.analytics.observedAt,
        limitations: input.analytics.limitations,
      },
      {
        provider: 'search-console',
        account: input.search.siteUrl,
        period: { startDate: input.search.startDate, endDate: input.search.endDate },
        observedAt: input.search.observedAt,
        limitations: input.search.limitations,
      },
    ],
    generatedAt: new Date().toISOString(),
    markdown: [
      '## GA4 property performance',
      '',
      table(
        [...input.analytics.dimensions, ...input.analytics.metrics],
        analyticsRows.length
          ? analyticsRows
          : [
              [
                ...input.analytics.dimensions.map(() => 'No rows returned'),
                ...input.analytics.metrics.map(() => null),
              ],
            ],
      ),
      '',
      `Rows returned: ${input.analytics.rowCount ?? input.analytics.rows.length}. Currency: ${input.analytics.currencyCode ?? 'not returned'}. Time zone: ${input.analytics.timeZone ?? 'not returned'}.`,
      '',
      '## Search visibility',
      '',
      table(
        [...input.search.dimensions, 'clicks', 'impressions', 'ctr', 'position'],
        searchRows.length
          ? searchRows
          : [[...input.search.dimensions.map(() => 'No rows returned'), 0, 0, 0, 0]],
      ),
      '',
      '## Evidence boundary',
      '',
      '- GA4 sessions and Search Console clicks are different measurements and are not treated as equivalent.',
      '- Low or missing rows do not prove zero traffic, visibility or demand.',
      '- Recommendations must name the source report and observation period.',
    ].join('\n'),
  });
  return report;
}

export function buildMarketingReport(input: {
  ads: AdsPerformanceReport;
  analytics: AnalyticsReport;
}): DigitalReport {
  const campaigns = input.ads.campaigns
    .slice(0, 50)
    .map((campaign) => [
      campaign.name,
      campaign.status,
      campaign.impressions,
      campaign.clicks,
      campaign.costMicros,
      campaign.conversions,
      campaign.conversionValue,
    ]);
  const analyticsRows = input.analytics.rows
    .slice(0, 50)
    .map((row) => Object.values(row).map((value) => value));
  return finish({
    kind: 'marketing',
    title: 'Marketing performance investigation',
    sources: [
      {
        provider: 'ads',
        account: `Google Ads customer ${input.ads.customerId}`,
        period: { startDate: input.ads.startDate, endDate: input.ads.endDate },
        observedAt: input.ads.observedAt,
        limitations: input.ads.limitations,
      },
      {
        provider: 'analytics',
        account: `GA4 property ${input.analytics.propertyId}`,
        period: { startDate: input.analytics.startDate, endDate: input.analytics.endDate },
        observedAt: input.analytics.observedAt,
        limitations: input.analytics.limitations,
      },
    ],
    generatedAt: new Date().toISOString(),
    markdown: [
      '## Google Ads campaign evidence',
      '',
      table(
        [
          'Campaign',
          'Status',
          'Impressions',
          'Clicks',
          'Cost micros',
          'Conversions',
          'Conversion value',
        ],
        campaigns.length ? campaigns : [['No campaign rows returned', null, 0, 0, '0', 0, 0]],
      ),
      '',
      `Account currency: ${input.ads.currencyCode ?? 'not returned'}. Account time zone: ${input.ads.timeZone ?? 'not returned'}.`,
      '',
      '## GA4 acquisition evidence',
      '',
      table(
        [...input.analytics.dimensions, ...input.analytics.metrics],
        analyticsRows.length
          ? analyticsRows
          : [
              [
                ...input.analytics.dimensions.map(() => 'No rows returned'),
                ...input.analytics.metrics.map(() => null),
              ],
            ],
      ),
      '',
      '## Attribution boundary',
      '',
      '- Ads conversions and GA4 key events are not assumed to be equivalent.',
      '- Missing attribution or mismatched totals are reported as uncertainty, not silently reconciled.',
      '- Cost is provider-reported in micros and the customer currency.',
    ].join('\n'),
  });
}

export function buildYouTubeReport(input: {
  channel: YouTubeChannel;
  analytics: DigitalTable;
  period: { startDate: string; endDate: string };
}): DigitalReport {
  const columns = input.analytics.columns;
  return finish({
    kind: 'youtube',
    title: `YouTube channel report — ${cell(input.channel.title || input.channel.id)}`,
    sources: [
      {
        provider: 'youtube',
        account: input.channel.id,
        period: input.period,
        observedAt: input.channel.observedAt,
        limitations: [
          'Channel statistics reflect the moment of observation and can change.',
          'Hidden subscriber counts remain hidden.',
          'YouTube Analytics rows are provider data and may omit low-volume dimensions.',
        ],
      },
    ],
    generatedAt: new Date().toISOString(),
    markdown: [
      '## Channel metadata',
      '',
      table(
        ['Field', 'Value'],
        [
          ['Title', input.channel.title],
          ['Channel ID', input.channel.id],
          ['Published', input.channel.publishedAt],
          ['Views', input.channel.statistics.viewCount],
          [
            'Subscribers',
            input.channel.statistics.hiddenSubscriberCount
              ? 'Hidden by provider'
              : input.channel.statistics.subscriberCount,
          ],
          ['Videos', input.channel.statistics.videoCount],
        ],
      ),
      '',
      '## YouTube Analytics',
      '',
      table(
        columns,
        input.analytics.rows.length ? input.analytics.rows : [columns.map(() => null)],
      ),
      '',
      '## Evidence boundary',
      '',
      '- YouTube Analytics is limited to channels the account owns or manages.',
      '- Traffic sources, geography and device dimensions are provider classifications.',
      '- Views and watch time are not adjusted or estimated by A E.',
    ].join('\n'),
  });
}

export async function storeReport(
  documents: DocumentRepository,
  ownerId: string,
  report: DigitalReport,
): Promise<DigitalReport> {
  const stamp = report.version;
  const result = await documents.ingest({
    ownerId,
    sourceType: 'generated',
    sourceId: `google-digital-report:${report.kind}:${stamp}`,
    name: `${report.title}.md`,
    mimeType: 'text/markdown',
    bytes: new TextEncoder().encode(report.markdown),
    modifiedAt: report.generatedAt,
    provenance: `Owner-requested ${report.kind} report from authorised Google provider data`,
    metadata: {
      kind: report.kind,
      version: report.version,
      sources: report.sources,
      generatedAt: report.generatedAt,
      untrusted: true,
    },
  });
  return { ...report, documentId: result.document.id };
}

function csvValue(value: string): string {
  const neutral = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return `"${neutral.replaceAll('"', '""')}"`;
}

export function reportCsv(report: DigitalReport): string {
  const lines = report.markdown.split('\n').filter((line) => line.startsWith('|'));
  return lines
    .map((line) =>
      line
        .replace(/^\|\s*/, '')
        .replace(/\s*\|$/, '')
        .split(' | ')
        .map(csvValue)
        .join(','),
    )
    .join('\n');
}
