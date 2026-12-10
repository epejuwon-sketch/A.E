import type {
  DigitalOperationSummary,
  DigitalProviderId,
  DigitalServiceDefinition,
  DigitalServiceId,
} from './types';

export const DIGITAL_OAUTH_SCOPES = {
  youtubeRead: 'https://www.googleapis.com/auth/youtube.readonly',
  youtubeManage: 'https://www.googleapis.com/auth/youtube.force-ssl',
  youtubeAnalytics: 'https://www.googleapis.com/auth/yt-analytics.readonly',
  analyticsRead: 'https://www.googleapis.com/auth/analytics.readonly',
  searchConsoleRead: 'https://www.googleapis.com/auth/webmasters.readonly',
  searchConsoleManage: 'https://www.googleapis.com/auth/webmasters',
  ads: 'https://www.googleapis.com/auth/adwords',
} as const;

export const DIGITAL_PROVIDERS: readonly {
  id: DigitalProviderId;
  name: string;
  description: string;
  limitations: readonly string[];
}[] = [
  {
    id: 'youtube',
    name: 'YouTube',
    description: 'Channel, video, playlist and comment intelligence with optional analytics.',
    limitations: [
      'YouTube Analytics only returns data for channels the owner owns or manages.',
      'A E does not upload, publish or delete videos in this prompt.',
      'Comment moderation requires the youtube.force-ssl management connection.',
      'Hidden subscriber counts remain hidden; A E never estimates them.',
    ],
  },
  {
    id: 'analytics',
    name: 'Google Analytics 4',
    description: 'GA4 account, property, stream and report intelligence.',
    limitations: [
      'Reports use the Data API metric and dimension definitions; A E does not rename or invent them.',
      'Sampling, thresholding and data freshness are reported when Google returns them.',
      'Revenue is shown only when Google returns an authorised revenue metric.',
    ],
  },
  {
    id: 'search-console',
    name: 'Google Search Console',
    description: 'Search performance, URL inspection and sitemap metadata.',
    limitations: [
      'Search Analytics is subject to Google row limits and data freshness.',
      'One URL inspection never proves the indexing state of an entire site.',
      'Sitemap submission and deletion require the separate management connection and approval.',
    ],
  },
  {
    id: 'ads',
    name: 'Google Ads',
    description:
      'Read-only campaign intelligence plus explicitly approved budget and status changes.',
    limitations: [
      "Google Ads requires OAuth project access and an explicit API version. Developer tokens are optional after Google's 2026 sunset.",
      'Cost and budgets use Google micros and the customer account currency.',
      'Ads metrics are not treated as equivalent to Analytics sessions or conversions.',
      'No campaign can be created, activated or funded without exact owner approval.',
    ],
  },
  {
    id: 'maps',
    name: 'Google Maps Platform',
    description: 'Places, geocoding and route estimates through a server-only API key.',
    limitations: [
      'Maps Platform uses a project API key, not owner OAuth.',
      'Ratings, opening hours and availability are provider values and may change.',
      'Route durations are estimates, not commitments.',
      'API usage may incur billing; A E does not claim a free tier or invent costs.',
    ],
  },
];

const youtubeData = [
  'google.youtube.channels.list',
  'google.youtube.videos.list',
  'google.youtube.playlists.list',
  'google.youtube.comments.list',
];
const youtubeAnalyticsOps = ['google.youtube.analytics.report'];
const youtubeManageOps = [
  'google.youtube.metadata.update',
  'google.youtube.playlist.items.update',
  'google.youtube.comments.moderate',
];
const analyticsReadOps = [
  'google.analytics.accounts.list',
  'google.analytics.properties.list',
  'google.analytics.metadata',
  'google.analytics.report',
  'google.analytics.realtime',
];
const searchReadOps = [
  'google.search_console.properties.list',
  'google.search_console.performance.query',
  'google.search_console.url.inspect',
  'google.search_console.sitemap.inspect',
];
const searchManageOps = [
  'google.search_console.sitemap.submit',
  'google.search_console.sitemap.delete',
];
const adsReadOps = [
  'google.ads.customers.list',
  'google.ads.campaigns.list',
  'google.ads.performance.report',
];
const adsManageOps = [
  'google.ads.campaign.update',
  'google.ads.budget.update',
  'google.ads.keyword.update',
];
const mapsReadOps = [
  'google.maps.places.search',
  'google.maps.places.details',
  'google.maps.geocode',
  'google.maps.routes.compute',
];
export const DIGITAL_SERVICES: readonly DigitalServiceDefinition[] = [
  {
    id: 'youtube',
    provider: 'youtube',
    name: 'YouTube Data',
    scopes: [DIGITAL_OAUTH_SCOPES.youtubeRead],
    requiredApis: ['YouTube Data API v3'],
    documentationUrl: 'https://developers.google.com/youtube/v3',
    credential: 'oauth',
    readOperations: youtubeData,
    mutatingOperations: [],
    limitations: [
      'Reads only channels, videos, playlists and comments visible to the authorised account.',
    ],
  },
  {
    id: 'youtube-analytics',
    provider: 'youtube',
    name: 'YouTube Analytics',
    scopes: [DIGITAL_OAUTH_SCOPES.youtubeAnalytics],
    requiredApis: ['YouTube Analytics API'],
    documentationUrl: 'https://developers.google.com/youtube/analytics',
    credential: 'oauth',
    readOperations: youtubeAnalyticsOps,
    mutatingOperations: [],
    limitations: ['Only channels owned or managed by the authorised account are available.'],
  },
  {
    id: 'youtube-manage',
    provider: 'youtube',
    name: 'YouTube Studio actions',
    scopes: [DIGITAL_OAUTH_SCOPES.youtubeManage],
    requiredApis: ['YouTube Data API v3'],
    documentationUrl: 'https://developers.google.com/youtube/v3/docs',
    credential: 'oauth',
    readOperations: [],
    mutatingOperations: youtubeManageOps,
    limitations: [
      'Only metadata, playlist item and comment moderation operations are implemented.',
    ],
  },
  {
    id: 'google-analytics',
    provider: 'analytics',
    name: 'Google Analytics 4',
    scopes: [DIGITAL_OAUTH_SCOPES.analyticsRead],
    requiredApis: ['Google Analytics Admin API', 'Google Analytics Data API'],
    documentationUrl: 'https://developers.google.com/analytics/devguides/reporting/data/v1',
    credential: 'oauth',
    readOperations: analyticsReadOps,
    mutatingOperations: [],
    limitations: ['Read-only. A E does not change GA4 settings, streams or data.'],
  },
  {
    id: 'google-search-console',
    provider: 'search-console',
    name: 'Search Console',
    scopes: [DIGITAL_OAUTH_SCOPES.searchConsoleRead],
    requiredApis: ['Google Search Console API'],
    documentationUrl: 'https://developers.google.com/webmaster-tools',
    credential: 'oauth',
    readOperations: searchReadOps,
    mutatingOperations: [],
    limitations: ['Only verified properties accessible to the authorised account are available.'],
  },
  {
    id: 'google-search-console-manage',
    provider: 'search-console',
    name: 'Search Console sitemap actions',
    scopes: [DIGITAL_OAUTH_SCOPES.searchConsoleManage],
    requiredApis: ['Google Search Console API'],
    documentationUrl: 'https://developers.google.com/webmaster-tools',
    credential: 'oauth',
    readOperations: [],
    mutatingOperations: searchManageOps,
    limitations: ['Only sitemap submission and deletion are implemented, with exact approval.'],
  },
  {
    id: 'google-ads',
    provider: 'ads',
    name: 'Google Ads',
    scopes: [DIGITAL_OAUTH_SCOPES.ads],
    requiredApis: ['Google Ads API'],
    documentationUrl: 'https://developers.google.com/google-ads/api',
    credential: 'oauth_developer_token',
    readOperations: adsReadOps,
    mutatingOperations: adsManageOps,
    limitations: [
      "OAuth project access and an explicit Google Ads API version are required. Developer tokens are optional after Google's 2026 sunset.",
      'Mutation approval is financial and single-use.',
    ],
  },
  {
    id: 'google-maps',
    provider: 'maps',
    name: 'Google Maps Platform',
    scopes: [],
    requiredApis: ['Places API (New)', 'Geocoding API', 'Routes API'],
    documentationUrl: 'https://developers.google.com/maps/documentation',
    credential: 'api_key',
    readOperations: mapsReadOps,
    mutatingOperations: [],
    limitations: [
      'Requires a server-only API key with the relevant APIs enabled and billing configured.',
    ],
  },
];

function op(
  operation: string,
  serviceId: DigitalServiceId,
  description: string,
  options: Partial<Omit<DigitalOperationSummary, 'operation' | 'serviceId' | 'description'>> = {},
): DigitalOperationSummary {
  const service = DIGITAL_SERVICES.find((entry) => entry.id === serviceId);
  if (!service) throw new Error(`Unknown digital service: ${serviceId}`);
  return {
    operation,
    provider: service.provider,
    serviceId,
    mutating: options.mutating ?? false,
    approvalRequired: options.approvalRequired ?? false,
    credential: options.credential ?? service.credential,
    risk: options.risk ?? 'low',
    financial: options.financial ?? false,
    description,
  };
}

export const DIGITAL_OPERATIONS: readonly DigitalOperationSummary[] = [
  op('google.youtube.channels.list', 'youtube', 'List owner-accessible YouTube channels.'),
  op('google.youtube.videos.list', 'youtube', 'List uploaded videos with metadata and statistics.'),
  op(
    'google.youtube.playlists.list',
    'youtube',
    'List channel playlists and bounded playlist items.',
  ),
  op('google.youtube.comments.list', 'youtube', 'Read supported comment threads for one video.'),
  op(
    'google.youtube.analytics.report',
    'youtube-analytics',
    'Query bounded YouTube Analytics dimensions and metrics.',
  ),
  op(
    'google.youtube.metadata.update',
    'youtube-manage',
    'Prepare and apply approved video metadata changes.',
    {
      mutating: true,
      approvalRequired: true,
      risk: 'high',
    },
  ),
  op(
    'google.youtube.playlist.items.update',
    'youtube-manage',
    'Add or remove an approved playlist item.',
    {
      mutating: true,
      approvalRequired: true,
      risk: 'medium',
    },
  ),
  op(
    'google.youtube.comments.moderate',
    'youtube-manage',
    'Apply an approved comment moderation status.',
    {
      mutating: true,
      approvalRequired: true,
      risk: 'medium',
    },
  ),
  op(
    'google.analytics.accounts.list',
    'google-analytics',
    'List accessible GA4 accounts and property summaries.',
  ),
  op(
    'google.analytics.properties.list',
    'google-analytics',
    'List properties with currency and time-zone metadata.',
  ),
  op('google.analytics.metadata', 'google-analytics', 'Read supported GA4 dimensions and metrics.'),
  op('google.analytics.report', 'google-analytics', 'Run a bounded GA4 Data API report.'),
  op('google.analytics.realtime', 'google-analytics', 'Run a bounded GA4 realtime report.'),
  op(
    'google.search_console.properties.list',
    'google-search-console',
    'List verified Search Console properties.',
  ),
  op(
    'google.search_console.performance.query',
    'google-search-console',
    'Query bounded Search Analytics rows.',
  ),
  op('google.search_console.url.inspect', 'google-search-console', 'Inspect one explicit URL.'),
  op(
    'google.search_console.sitemap.inspect',
    'google-search-console',
    'Read sitemap metadata for one property.',
  ),
  op(
    'google.search_console.sitemap.submit',
    'google-search-console-manage',
    'Submit one approved sitemap URL.',
    {
      mutating: true,
      approvalRequired: true,
      risk: 'medium',
    },
  ),
  op(
    'google.search_console.sitemap.delete',
    'google-search-console-manage',
    'Delete one approved sitemap URL.',
    {
      mutating: true,
      approvalRequired: true,
      risk: 'medium',
    },
  ),
  op('google.ads.customers.list', 'google-ads', 'List accessible Google Ads customer accounts.'),
  op(
    'google.ads.campaigns.list',
    'google-ads',
    'List campaigns with budget and performance metadata.',
  ),
  op(
    'google.ads.performance.report',
    'google-ads',
    'Run a bounded advertising performance report.',
  ),
  op('google.ads.campaign.update', 'google-ads', 'Pause, enable or rename one approved campaign.', {
    mutating: true,
    approvalRequired: true,
    risk: 'critical',
    financial: true,
  }),
  op('google.ads.budget.update', 'google-ads', 'Change one approved campaign budget.', {
    mutating: true,
    approvalRequired: true,
    risk: 'critical',
    financial: true,
  }),
  op('google.ads.keyword.update', 'google-ads', 'Pause or enable one approved keyword.', {
    mutating: true,
    approvalRequired: true,
    risk: 'critical',
    financial: true,
  }),
  op(
    'google.maps.places.search',
    'google-maps',
    'Search places with bounded text and result limits.',
  ),
  op('google.maps.places.details', 'google-maps', 'Retrieve details for one explicit place ID.'),
  op('google.maps.geocode', 'google-maps', 'Geocode one explicit address.'),
  op('google.maps.routes.compute', 'google-maps', 'Compute an estimated route between two points.'),
  op(
    'google.digital.website.report',
    'google-analytics',
    'Combine GA4 and Search Console evidence into a website report.',
  ),
  op(
    'google.digital.marketing.report',
    'google-ads',
    'Combine Ads and GA4 evidence without treating metrics as equivalent.',
  ),
  op(
    'google.digital.youtube.report',
    'youtube-analytics',
    'Combine YouTube channel and analytics evidence into a report.',
  ),
];

export function digitalServiceById(id: string): DigitalServiceDefinition | null {
  return DIGITAL_SERVICES.find((service) => service.id === id) ?? null;
}

export function digitalOperation(operation: string): DigitalOperationSummary | null {
  return DIGITAL_OPERATIONS.find((entry) => entry.operation === operation) ?? null;
}

export function digitalProvider(provider: DigitalProviderId) {
  const value = DIGITAL_PROVIDERS.find((entry) => entry.id === provider);
  if (!value) throw new Error(`Unknown digital provider: ${provider}`);
  return value;
}

export function operationsForProvider(provider: DigitalProviderId): DigitalOperationSummary[] {
  return DIGITAL_OPERATIONS.filter((operation) => operation.provider === provider);
}
