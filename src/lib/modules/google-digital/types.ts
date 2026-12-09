export type DigitalProviderId = 'youtube' | 'analytics' | 'search-console' | 'ads' | 'maps';

export type DigitalServiceId =
  | 'youtube'
  | 'youtube-analytics'
  | 'youtube-manage'
  | 'google-analytics'
  | 'google-search-console'
  | 'google-search-console-manage'
  | 'google-ads'
  | 'google-maps';

export type DigitalCredentialKind = 'oauth' | 'oauth_developer_token' | 'api_key';

export type DigitalConnectionState =
  | 'not_connected'
  | 'not_configured'
  | 'permission_insufficient'
  | 'connected_unverified'
  | 'connected'
  | 'expired'
  | 'revoked'
  | 'error';

export interface DigitalServiceDefinition {
  id: DigitalServiceId;
  provider: DigitalProviderId;
  name: string;
  scopes: readonly string[];
  requiredApis: readonly string[];
  documentationUrl: string;
  credential: DigitalCredentialKind;
  mutatingOperations: readonly string[];
  readOperations: readonly string[];
  limitations: readonly string[];
}

export interface DigitalOperationSummary {
  operation: string;
  provider: DigitalProviderId;
  serviceId: DigitalServiceId;
  mutating: boolean;
  approvalRequired: boolean;
  credential: DigitalCredentialKind;
  risk: 'low' | 'medium' | 'high' | 'critical';
  financial: boolean;
  description: string;
}

export interface DigitalCredentialStatus {
  configured: boolean;
  masked: string | null;
  detail: string;
}

export interface DigitalProviderStatus {
  id: DigitalProviderId;
  name: string;
  description: string;
  connectionState: DigitalConnectionState;
  verified: boolean;
  verifiedAt: string | null;
  missingScopes: readonly string[];
  runtimeAvailability: 'ready' | 'blocked';
  detail: string;
  services: readonly {
    id: DigitalServiceId;
    name: string;
    connectionState: DigitalConnectionState;
    runtimeAvailability: 'ready' | 'blocked';
    verified: boolean;
    missingScopes: readonly string[];
    detail: string;
  }[];
  operations: readonly DigitalOperationSummary[];
  limitations: readonly string[];
}

export interface DigitalStatus {
  account: {
    connected: boolean;
    email: string | null;
    expired: boolean;
    revoked: boolean;
  };
  credentials: {
    adsDeveloperToken: DigitalCredentialStatus;
    adsApiVersion: string | null;
    adsLoginCustomerId: string | null;
    mapsApiKey: DigitalCredentialStatus;
  };
  providers: DigitalProviderStatus[];
  readyOperations: DigitalOperationSummary[];
  checkedAt: string;
  limitations: string[];
}

export interface DigitalOperationResult {
  status: 'completed' | 'failed';
  operation: string;
  provider: DigitalProviderId;
  mutating: boolean;
  verified: boolean;
  detail: string;
  resourceId: string | null;
  resourceUrl: string | null;
  output: Record<string, unknown>;
  observedAt: string;
  limitations: string[];
  untrusted: true;
}

export interface DigitalTable {
  columns: string[];
  rows: (string | number | null)[][];
  rowCount: number | null;
  nextPageToken: string | null;
}

export interface DigitalReport {
  kind: 'website' | 'marketing' | 'youtube';
  title: string;
  markdown: string;
  sources: {
    provider: DigitalProviderId;
    account: string;
    period: { startDate: string; endDate: string };
    observedAt: string;
    limitations: string[];
  }[];
  documentId: string | null;
  generatedAt: string;
  version: string;
  untrusted: true;
}

export interface YouTubeChannel {
  id: string;
  title: string;
  description: string;
  publishedAt: string | null;
  thumbnailUrl: string | null;
  uploadsPlaylistId: string | null;
  statistics: {
    viewCount: number | null;
    subscriberCount: number | null;
    hiddenSubscriberCount: boolean;
    videoCount: number | null;
  };
  observedAt: string;
}

export interface YouTubeVideo {
  id: string;
  channelId: string | null;
  title: string;
  description: string;
  tags: string[];
  publishedAt: string | null;
  thumbnailUrl: string | null;
  categoryId: string | null;
  duration: string | null;
  privacyStatus: string | null;
  statistics: {
    viewCount: number | null;
    likeCount: number | null;
    commentCount: number | null;
  };
  observedAt: string;
}

export interface YouTubePlaylist {
  id: string;
  title: string;
  description: string;
  itemCount: number | null;
  privacyStatus: string | null;
  publishedAt: string | null;
  observedAt: string;
}

export interface YouTubeComment {
  id: string;
  videoId: string | null;
  authorDisplayName: string | null;
  text: string;
  likeCount: number | null;
  publishedAt: string | null;
  moderationStatus: string | null;
  observedAt: string;
}

export interface AnalyticsPropertySummary {
  propertyId: string;
  displayName: string;
  accountId: string;
  accountName: string;
  currencyCode: string | null;
  timeZone: string | null;
  propertyType: string | null;
  observedAt: string;
}

export interface AnalyticsReport {
  propertyId: string;
  startDate: string;
  endDate: string;
  dimensions: string[];
  metrics: string[];
  rows: Record<string, string | number | null>[];
  rowCount: number | null;
  currencyCode: string | null;
  timeZone: string | null;
  dataFreshness: string | null;
  sampling: string | null;
  observedAt: string;
  limitations: string[];
}

export interface SearchProperty {
  siteUrl: string;
  permissionLevel: string | null;
  observedAt: string;
}

export interface SearchPerformanceReport {
  siteUrl: string;
  startDate: string;
  endDate: string;
  dimensions: string[];
  rows: {
    keys: string[];
    clicks: number;
    impressions: number;
    ctr: number;
    position: number;
  }[];
  responseAggregationType: string | null;
  observedAt: string;
  limitations: string[];
}

export interface SearchUrlInspection {
  siteUrl: string;
  inspectionUrl: string;
  verdict: string | null;
  coverageState: string | null;
  indexingState: string | null;
  robotsTxtState: string | null;
  pageFetchState: string | null;
  lastCrawlTime: string | null;
  googleCanonical: string | null;
  userCanonical: string | null;
  observedAt: string;
  limitations: string[];
}

export interface SearchSitemap {
  path: string;
  type: string | null;
  lastSubmitted: string | null;
  isPending: boolean;
  isSitemapsIndex: boolean;
  lastDownloaded: string | null;
  warnings: number | null;
  errors: number | null;
  contents: { type: string | null; submitted: number | null; indexed: number | null }[];
}

export interface AdsCustomer {
  customerId: string;
  descriptiveName: string | null;
  currencyCode: string | null;
  timeZone: string | null;
  status: string | null;
  manager: boolean;
  observedAt: string;
}

export interface AdsCampaign {
  customerId: string;
  campaignId: string;
  name: string;
  status: string;
  budgetResourceName: string | null;
  budgetAmountMicros: string | null;
  currencyCode: string | null;
  timeZone: string | null;
  impressions: number | null;
  clicks: number | null;
  costMicros: string | null;
  conversions: number | null;
  conversionValue: number | null;
  observedAt: string;
}

export interface AdsPerformanceReport {
  customerId: string;
  startDate: string;
  endDate: string;
  currencyCode: string | null;
  timeZone: string | null;
  campaigns: AdsCampaign[];
  totals: {
    impressions: number;
    clicks: number;
    costMicros: string;
    conversions: number;
    conversionValue: number;
  };
  observedAt: string;
  limitations: string[];
}

export interface MapsPlace {
  placeId: string;
  displayName: string | null;
  formattedAddress: string | null;
  latitude: number | null;
  longitude: number | null;
  rating: number | null;
  userRatingCount: number | null;
  types: string[];
  businessStatus: string | null;
  websiteUri: string | null;
  nationalPhoneNumber: string | null;
  openNow: boolean | null;
  googleMapsUri: string | null;
  photos: { name: string; widthPx: number | null; heightPx: number | null }[];
  observedAt: string;
}

export interface MapsRoute {
  origin: string;
  destination: string;
  travelMode: string;
  distanceMeters: number | null;
  durationSeconds: number | null;
  encodedPolyline: string | null;
  providerEstimate: true;
  observedAt: string;
  limitations: string[];
}
