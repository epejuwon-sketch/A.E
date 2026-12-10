import type {
  GoogleIntegrationStatus,
  GoogleOAuthClient,
  GoogleOAuthConfigView,
  GoogleOAuthCredentials,
  GoogleRepository,
} from '@/lib/modules/google';
import type { WaterflowBus } from '@/lib/modules/waterflow';

export const EMAIL_PROVIDERS = ['gmail'] as const;
export type EmailProviderId = (typeof EMAIL_PROVIDERS)[number];

export const EMAIL_ACCOUNT_STATUSES = [
  'connected',
  'connected_unverified',
  'permission_insufficient',
  'expired',
  'revoked',
  'error',
] as const;
export type EmailAccountStatus = (typeof EMAIL_ACCOUNT_STATUSES)[number];

export const EMAIL_DISCOVERY_STATUSES = ['discovered', 'confirmed', 'dismissed'] as const;
export type EmailDiscoveryStatus = (typeof EMAIL_DISCOVERY_STATUSES)[number];

export const EMAIL_DISCOVERY_CONFIDENCES = ['strong', 'likely', 'possible', 'unverified'] as const;
export type EmailDiscoveryConfidence = (typeof EMAIL_DISCOVERY_CONFIDENCES)[number];

export const EMAIL_EVIDENCE_CATEGORIES = [
  'registration_confirmation',
  'email_verification',
  'welcome_message',
  'security_notification',
  'purchase_receipt',
  'subscription_confirmation',
  'account_notification',
  'password_reset',
  'marketing',
  'other',
] as const;
export type EmailEvidenceCategory = (typeof EMAIL_EVIDENCE_CATEGORIES)[number];

export const EMAIL_SERVICE_CATEGORIES = [
  'gaming',
  'entertainment',
  'social',
  'shopping',
  'productivity',
  'cloud',
  'developer',
  'finance',
  'education',
  'travel',
  'communication',
  'other',
] as const;
export type EmailServiceCategory = (typeof EMAIL_SERVICE_CATEGORIES)[number];

export const EMAIL_SCAN_STATUSES = [
  'queued',
  'running',
  'completed',
  'failed',
  'cancelled',
  'blocked',
] as const;
export type EmailScanStatus = (typeof EMAIL_SCAN_STATUSES)[number];

export const EMAIL_SCAN_TRIGGERS = ['initial', 'manual', 'scheduled', 'retry'] as const;
export type EmailScanTrigger = (typeof EMAIL_SCAN_TRIGGERS)[number];

export const EMAIL_SCAN_MODES = ['initial', 'incremental', 'full'] as const;
export type EmailScanMode = (typeof EMAIL_SCAN_MODES)[number];

export const EMAIL_SCAN_FREQUENCIES = ['manual', 'daily', 'weekly'] as const;
export type EmailScanFrequency = (typeof EMAIL_SCAN_FREQUENCIES)[number];

export type EmailIntegrationState = 'unavailable' | 'available' | 'connected' | 'verified';

export interface EmailServiceDefinition {
  key: string;
  name: string;
  category: EmailServiceCategory;
  domains: readonly string[];
  websiteUrl: string;
  aliases: readonly string[];
  integrationId: string | null;
  brandColor: string;
}

export interface EmailAccountRecord {
  id: string;
  ownerId: string;
  provider: EmailProviderId;
  accountSubject: string;
  emailAddress: string;
  displayName: string | null;
  scopes: string;
  tokenCiphertext: string | null;
  tokenExpiresAt: string | null;
  status: EmailAccountStatus;
  historyId: string | null;
  lastScanAt: string | null;
  lastVerifiedAt: string | null;
  lastErrorCode: string | null;
  scanFrequency: EmailScanFrequency;
  lookbackDays: number;
  retentionDays: number;
  scheduleId: string | null;
  connectedAt: string;
  updatedAt: string;
  revokedAt: string | null;
}

export interface EmailAccountView {
  id: string;
  provider: EmailProviderId;
  emailAddress: string;
  displayName: string | null;
  status: EmailAccountStatus;
  connected: boolean;
  verified: boolean;
  scopes: readonly string[];
  historyId: string | null;
  lastScanAt: string | null;
  lastVerifiedAt: string | null;
  lastErrorCode: string | null;
  scanFrequency: EmailScanFrequency;
  lookbackDays: number;
  retentionDays: number;
  scheduleId: string | null;
  connectedAt: string;
  revokedAt: string | null;
}

export interface EmailScanRecord {
  id: string;
  ownerId: string;
  accountId: string;
  status: EmailScanStatus;
  trigger: EmailScanTrigger;
  mode: EmailScanMode;
  jobId: string | null;
  historyIdBefore: string | null;
  historyIdAfter: string | null;
  fallbackUsed: boolean;
  messagesScanned: number;
  messagesMatched: number;
  servicesFound: number;
  newServices: number;
  changedServices: number;
  errorCode: string | null;
  errorDetail: string | null;
  startedAt: string | null;
  completedAt: string | null;
  createdAt: string;
}

export interface EmailDiscoveryRecord {
  id: string;
  ownerId: string;
  accountId: string;
  serviceKey: string;
  serviceName: string;
  category: EmailServiceCategory;
  websiteUrl: string | null;
  integrationId: string | null;
  discoveryStatus: EmailDiscoveryStatus;
  confidence: EmailDiscoveryConfidence;
  evidenceCategories: EmailEvidenceCategory[];
  firstDiscoveredAt: string;
  lastEvidenceAt: string;
  lastEmailAt: string | null;
  emailCount: number;
  evidenceSummary: string;
  confirmedAt: string | null;
  dismissedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface EmailEvidenceRecord {
  id: string;
  ownerId: string;
  accountId: string;
  discoveryId: string;
  scanId: string;
  messageId: string;
  threadId: string | null;
  senderDomain: string;
  receivedAt: string | null;
  evidenceCategory: EmailEvidenceCategory;
  confidence: EmailDiscoveryConfidence;
  reasonCode: string;
  subjectHash: string;
  createdAt: string;
}

export interface EmailIntegrationView {
  id: string | null;
  name: string;
  state: EmailIntegrationState;
  detail: string;
  href: string | null;
}

export interface EmailDiscoveryView extends EmailDiscoveryRecord {
  accountEmail: string;
  integration: EmailIntegrationView;
}

export interface EmailDiscoveryGroup {
  serviceKey: string;
  serviceName: string;
  category: EmailServiceCategory;
  websiteUrl: string | null;
  integration: EmailIntegrationView;
  discoveryStatus: EmailDiscoveryStatus;
  confidence: EmailDiscoveryConfidence;
  evidenceCategories: EmailEvidenceCategory[];
  emailAddresses: string[];
  firstDiscoveredAt: string;
  lastEmailAt: string | null;
  emailCount: number;
  accounts: EmailDiscoveryView[];
}

export interface EmailConsentView {
  provider: EmailProviderId;
  providerName: string;
  scopes: readonly string[];
  scopeExplanations: readonly { scope: string; explanation: string }[];
  dataAccessed: readonly string[];
  limitations: readonly string[];
}

export interface EmailIntelligenceStatus {
  provider: {
    id: EmailProviderId;
    name: string;
    implementationState: 'implemented';
    verificationMethod: 'gmail_profile';
  };
  config: GoogleOAuthConfigView;
  consent: EmailConsentView;
  accounts: EmailAccountView[];
  scans: EmailScanRecord[];
  discoveries: EmailDiscoveryView[];
  groups: EmailDiscoveryGroup[];
  summary: {
    accounts: number;
    connectedAccounts: number;
    discoveredServices: number;
    confirmedServices: number;
    dismissedServices: number;
    strong: number;
    likely: number;
    possible: number;
  };
  settings: {
    defaultLookbackDays: number;
    defaultRetentionDays: number;
    maxAccounts: number;
    scanFrequencyOptions: readonly EmailScanFrequency[];
  };
  checkedAt: string;
}

export interface EmailAuthorizationStart {
  authorizationUrl: string;
  redirectUri: string;
  scopes: readonly string[];
  provider: EmailProviderId;
}

export interface EmailAccountUpdateInput {
  scanFrequency?: EmailScanFrequency;
  lookbackDays?: number;
  retentionDays?: number;
}

export interface EmailScanInput {
  trigger?: EmailScanTrigger;
  mode?: EmailScanMode;
  jobId?: string | null;
}

export interface EmailClassification {
  service: EmailServiceDefinition;
  senderDomain: string;
  evidenceCategory: EmailEvidenceCategory;
  confidence: EmailDiscoveryConfidence;
  reasonCode: string;
  subjectHash: string;
  matchedBy: 'sender_domain' | 'subject_alias';
}

export interface GmailMessageMetadata {
  id: string;
  threadId: string | null;
  from: string | null;
  subject: string | null;
  date: string | null;
  internalDate: string | null;
  labelIds: string[];
}

export interface GmailProfile {
  emailAddress: string;
  messagesTotal: number;
  threadsTotal: number;
  historyId: string | null;
}

export interface GmailMessageList {
  messageIds: string[];
  nextPageToken: string | null;
}

export interface GmailHistoryList {
  messageIds: string[];
  nextPageToken: string | null;
  historyId: string | null;
}

export interface GmailProviderClient {
  profile(accessToken: string): Promise<GmailProfile>;
  listMessageIds(
    accessToken: string,
    input: { query: string; maxResults: number; pageToken?: string | null },
  ): Promise<GmailMessageList>;
  history(
    accessToken: string,
    input: { startHistoryId: string; maxResults: number; pageToken?: string | null },
  ): Promise<GmailHistoryList>;
  getMetadata(accessToken: string, messageId: string): Promise<GmailMessageMetadata>;
}

export interface EmailScheduleInput {
  jobType: string;
  title: string;
  description: string;
  payload: Record<string, unknown>;
  scheduleKind: 'daily' | 'weekly';
  timeOfDay: string;
  dayOfWeek: number | null;
  intervalMinutes: null;
  timezone: string;
  startAt: string;
  endAt: null;
  missedPolicy: 'skip';
  priority: number;
  maxRetries: number;
  timeoutMs: number;
  approvalRequired: boolean;
  notifyOn: 'always' | 'failure' | 'never';
}

export interface EmailJobsPort {
  createJob(
    ownerId: string,
    input: {
      jobType: string;
      title: string;
      description: string;
      payload: Record<string, unknown>;
      idempotencyKey?: string;
      scheduledFor?: string;
      notifyOn?: 'always' | 'failure' | 'never';
    },
  ): Promise<{ job: { id: string }; deduplicated: boolean }>;
  createSchedule(
    ownerId: string,
    input: EmailScheduleInput,
  ): Promise<{
    id: string;
    nextRunAt: string | null;
  }>;
  updateSchedule(
    ownerId: string,
    scheduleId: string,
    input: EmailScheduleInput,
  ): Promise<{ id: string; nextRunAt: string | null }>;
  cancelSchedule(ownerId: string, scheduleId: string): Promise<unknown>;
}

export interface EmailRepository {
  listAccounts(ownerId: string): Promise<EmailAccountRecord[]>;
  getAccount(ownerId: string, accountId: string): Promise<EmailAccountRecord | null>;
  getAccountBySubject(
    ownerId: string,
    provider: EmailProviderId,
    accountSubject: string,
  ): Promise<EmailAccountRecord | null>;
  saveAccount(input: {
    id: string;
    ownerId: string;
    provider: EmailProviderId;
    accountSubject: string;
    emailAddress: string;
    displayName: string | null;
    scopes: string;
    tokenCiphertext: string;
    tokenExpiresAt: string | null;
    status: EmailAccountStatus;
    historyId: string | null;
    lastVerifiedAt: string | null;
    lastErrorCode: string | null;
    scanFrequency: EmailScanFrequency;
    lookbackDays: number;
    retentionDays: number;
  }): Promise<EmailAccountRecord>;
  updateAccount(
    ownerId: string,
    accountId: string,
    patch: Partial<{
      tokenCiphertext: string | null;
      tokenExpiresAt: string | null;
      status: EmailAccountStatus;
      scopes: string;
      historyId: string | null;
      lastScanAt: string | null;
      lastVerifiedAt: string | null;
      lastErrorCode: string | null;
      scanFrequency: EmailScanFrequency;
      lookbackDays: number;
      retentionDays: number;
      scheduleId: string | null;
      revokedAt: string | null;
    }>,
  ): Promise<EmailAccountRecord>;
  deleteAccount(ownerId: string, accountId: string): Promise<void>;
  createScan(input: {
    id: string;
    ownerId: string;
    accountId: string;
    status: EmailScanStatus;
    trigger: EmailScanTrigger;
    mode: EmailScanMode;
    jobId: string | null;
    historyIdBefore: string | null;
    startedAt: string | null;
    createdAt: string;
  }): Promise<EmailScanRecord>;
  updateScan(
    ownerId: string,
    scanId: string,
    patch: Partial<{
      status: EmailScanStatus;
      historyIdAfter: string | null;
      fallbackUsed: boolean;
      messagesScanned: number;
      messagesMatched: number;
      servicesFound: number;
      newServices: number;
      changedServices: number;
      errorCode: string | null;
      errorDetail: string | null;
      completedAt: string | null;
    }>,
  ): Promise<EmailScanRecord | null>;
  activeScan(ownerId: string, accountId: string): Promise<EmailScanRecord | null>;
  listScans(ownerId: string, limit?: number): Promise<EmailScanRecord[]>;
  listDiscoveries(ownerId: string): Promise<EmailDiscoveryRecord[]>;
  getDiscovery(ownerId: string, discoveryId: string): Promise<EmailDiscoveryRecord | null>;
  upsertDiscovery(input: {
    id: string;
    ownerId: string;
    accountId: string;
    serviceKey: string;
    serviceName: string;
    category: EmailServiceCategory;
    websiteUrl: string | null;
    integrationId: string | null;
    discoveryStatus: EmailDiscoveryStatus;
    confidence: EmailDiscoveryConfidence;
    evidenceCategories: EmailEvidenceCategory[];
    firstDiscoveredAt: string;
    lastEvidenceAt: string;
    lastEmailAt: string | null;
    emailCountDelta: number;
    evidenceSummary: string;
    updatedAt: string;
  }): Promise<{ record: EmailDiscoveryRecord; created: boolean; changed: boolean }>;
  updateDiscoveryStatus(
    ownerId: string,
    discoveryId: string,
    status: EmailDiscoveryStatus,
  ): Promise<EmailDiscoveryRecord | null>;
  createEvidence(input: {
    id: string;
    ownerId: string;
    accountId: string;
    discoveryId: string;
    scanId: string;
    messageId: string;
    threadId: string | null;
    senderDomain: string;
    receivedAt: string | null;
    evidenceCategory: EmailEvidenceCategory;
    confidence: EmailDiscoveryConfidence;
    reasonCode: string;
    subjectHash: string;
    createdAt: string;
  }): Promise<{ created: boolean; record: EmailEvidenceRecord | null }>;
  countEvidence(ownerId: string, discoveryId: string): Promise<number>;
  pruneAccount(
    ownerId: string,
    accountId: string,
    before: string,
  ): Promise<{ removedEvidence: number; removedDiscoveries: number }>;
  prune(
    ownerId: string,
    before: string,
  ): Promise<{ removedEvidence: number; removedDiscoveries: number }>;
  recordEvent(
    ownerId: string,
    eventType: string,
    outcome: 'success' | 'failure' | 'denied' | 'info',
    metadata?: Record<string, unknown>,
  ): Promise<void>;
}

export interface EmailIntelligenceServiceOptions {
  repository?: EmailRepository;
  googleRepository?: GoogleRepository;
  jobs?: EmailJobsPort;
  gmail?: GmailProviderClient;
  oauthClientFactory?: (credentials: GoogleOAuthCredentials) => GoogleOAuthClient;
  googleStatus?: (ownerId: string) => Promise<GoogleIntegrationStatus | null>;
  bus?: WaterflowBus;
  env?: NodeJS.ProcessEnv;
  now?: () => Date;
}

export interface EmailIntelligenceService {
  status(ownerId: string): Promise<EmailIntelligenceStatus>;
  connect(ownerId: string, loginHint?: string | null): Promise<EmailAuthorizationStart>;
  complete(ownerId: string, code: string, state: string): Promise<EmailAccountRecord>;
  queueInitialScan(ownerId: string, accountId: string): Promise<EmailScanRecord | null>;
  verifyAccount(ownerId: string, accountId: string): Promise<EmailAccountView>;
  scan(
    ownerId: string,
    accountId: string,
    input?: EmailScanInput,
  ): Promise<{ scan: EmailScanRecord; discoveries: EmailDiscoveryRecord[] }>;
  updateAccount(
    ownerId: string,
    accountId: string,
    input: EmailAccountUpdateInput,
  ): Promise<EmailAccountView>;
  disconnectAccount(ownerId: string, accountId: string): Promise<EmailAccountView>;
  deleteAccount(ownerId: string, accountId: string): Promise<void>;
  confirmDiscovery(ownerId: string, discoveryId: string): Promise<EmailDiscoveryRecord>;
  dismissDiscovery(ownerId: string, discoveryId: string): Promise<EmailDiscoveryRecord>;
  cleanup(ownerId: string): Promise<{ removedEvidence: number; removedDiscoveries: number }>;
  recordPermissionDenied(ownerId: string): Promise<void>;
}
