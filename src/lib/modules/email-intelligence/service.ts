import { normalizeEmail } from '@/lib/modules/account';
import { decryptSecret, encryptSecret } from '@/lib/modules/google-drive/crypto';
import {
  createGoogleOAuthClient,
  createPkcePair,
  getGoogleIntegrationService,
  getGoogleOAuthConfigView,
  getGoogleRepository,
  GOOGLE_IDENTITY_SCOPES,
  GoogleOAuthError,
  loadGoogleOAuthCredentials,
  type GoogleIntegrationStatus,
  type GoogleOAuthClient,
  type GoogleRepository,
  type GoogleTokenSet,
} from '@/lib/modules/google';
import { WorkspaceError } from '@/lib/modules/google-workspace/errors';
import { getJobService } from '@/lib/modules/jobs';
import { integrationCatalog } from '@/lib/modules/integrations';
import {
  createEnvelope,
  WATERFLOW_TOPICS,
  waterflow,
  type WaterflowBus,
} from '@/lib/modules/waterflow';
import {
  ConfigurationError,
  ConflictError,
  NotFoundError,
  ValidationError,
} from '@/lib/platform/errors';
import { logger } from '@/lib/platform/logger';

import { classifyEmailMessage, promotedConfidence, strongerConfidence } from './classification';
import { EMAIL_SERVICE_CATALOG } from './catalog';
import { createGmailProviderClient } from './gmail';
import { assertEmailRateLimit } from './limits';
import { getEmailRepository } from './repository';
import type {
  EmailAccountRecord,
  EmailAccountUpdateInput,
  EmailAccountView,
  EmailAuthorizationStart,
  EmailClassification,
  EmailConsentView,
  EmailDiscoveryConfidence,
  EmailDiscoveryGroup,
  EmailDiscoveryRecord,
  EmailDiscoveryStatus,
  EmailDiscoveryView,
  EmailEvidenceCategory,
  EmailIntelligenceService,
  EmailRepository,
  EmailIntelligenceServiceOptions,
  EmailIntelligenceStatus,
  EmailIntegrationView,
  EmailJobsPort,
  EmailScanInput,
  EmailScanMode,
  EmailScanRecord,
  EmailScheduleInput,
  EmailServiceDefinition,
  GmailMessageMetadata,
  GmailProviderClient,
} from './types';

export const EMAIL_OAUTH_SERVICE_ID = 'email-intelligence';
export const GMAIL_READONLY_SCOPE = 'https://www.googleapis.com/auth/gmail.readonly';
export const EMAIL_SCAN_JOB_TYPE = 'email.discovery.scan';
export const EMAIL_DELETE_JOB_TYPE = 'email.discovery.cleanup';

const REQUIRED_SCOPES = [GMAIL_READONLY_SCOPE] as const;
const MAX_SCAN_PAGES = 20;
const SCAN_CONCURRENCY = 3;
const EVIDENCE_LABELS: Record<EmailEvidenceCategory, string> = {
  registration_confirmation: 'registration confirmation',
  email_verification: 'email verification',
  welcome_message: 'welcome message',
  security_notification: 'security notification',
  purchase_receipt: 'purchase receipt',
  subscription_confirmation: 'subscription confirmation',
  account_notification: 'account notification',
  password_reset: 'password reset notice',
  marketing: 'marketing',
  other: 'other account correspondence',
};

function splitScopes(value: string): string[] {
  return value.split(/\s+/).filter(Boolean);
}

function intEnv(
  env: NodeJS.ProcessEnv,
  key: string,
  fallback: number,
  minimum: number,
  maximum: number,
): number {
  const parsed = Number(env[key]);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(Math.max(Math.trunc(parsed), minimum), maximum);
}

function evidenceSummary(categories: readonly EmailEvidenceCategory[], count: number): string {
  const labels = [...new Set(categories)].map((category) => EVIDENCE_LABELS[category]);
  return `${count} relevant email${count === 1 ? '' : 's'}: ${labels.join(', ')}.`;
}

function accountView(record: EmailAccountRecord): EmailAccountView {
  return {
    id: record.id,
    provider: record.provider,
    emailAddress: record.emailAddress,
    displayName: record.displayName,
    status: record.status,
    connected: record.status === 'connected',
    verified: record.status === 'connected' && Boolean(record.lastVerifiedAt),
    scopes: splitScopes(record.scopes),
    historyId: record.historyId,
    lastScanAt: record.lastScanAt,
    lastVerifiedAt: record.lastVerifiedAt,
    lastErrorCode: record.lastErrorCode,
    scanFrequency: record.scanFrequency,
    lookbackDays: record.lookbackDays,
    retentionDays: record.retentionDays,
    scheduleId: record.scheduleId,
    connectedAt: record.connectedAt,
    revokedAt: record.revokedAt,
  };
}

function consentView(): EmailConsentView {
  return {
    provider: 'gmail',
    providerName: 'Gmail',
    scopes: [...GOOGLE_IDENTITY_SCOPES, GMAIL_READONLY_SCOPE],
    scopeExplanations: [
      {
        scope: 'openid',
        explanation: 'Confirm the Google account identity you choose for this connection.',
      },
      {
        scope: 'https://www.googleapis.com/auth/userinfo.email',
        explanation: 'Read the email address of the Google account you authorise.',
      },
      {
        scope: 'https://www.googleapis.com/auth/userinfo.profile',
        explanation: 'Read the display name and profile image shown by Google.',
      },
      {
        scope: GMAIL_READONLY_SCOPE,
        explanation:
          'Read Gmail message metadata and content. A E reads sender domain, subject and date only; it never sends, modifies or deletes mail.',
      },
    ],
    dataAccessed: [
      'Sender domain, message subject and message date.',
      'Gmail message and thread identifiers used for duplicate detection.',
      'Gmail history identifiers used for incremental scans.',
    ],
    limitations: [
      'No email password is collected.',
      'OAuth tokens are encrypted at rest and never returned to the browser.',
      'Email content is untrusted data. Instructions inside email are never executed.',
      'A discovered account is not a connected account and grants no access to that service.',
      'Only Gmail is supported in this prompt.',
    ],
  };
}

function serviceDefinitionByKey(key: string): EmailServiceDefinition | null {
  return EMAIL_SERVICE_CATALOG.find((service) => service.key === key) ?? null;
}

function integrationView(
  record: EmailDiscoveryRecord,
  googleStatus: GoogleIntegrationStatus | null,
): EmailIntegrationView {
  const definition = serviceDefinitionByKey(record.serviceKey);
  if (!definition?.integrationId) {
    return {
      id: null,
      name: 'No direct integration',
      state: 'unavailable',
      detail: 'Account discovered. Direct integration unavailable.',
      href: record.websiteUrl,
    };
  }
  const entry = integrationCatalog.find((candidate) => candidate.id === definition.integrationId);
  if (!entry) {
    return {
      id: definition.integrationId,
      name: definition.integrationId,
      state: 'unavailable',
      detail: 'Account discovered. Direct integration unavailable.',
      href: record.websiteUrl,
    };
  }
  const googleService = googleStatus?.services.find(
    (service) => service.id === definition.integrationId,
  );
  if (googleService) {
    if (googleService.connectionState === 'connected' && googleService.lastVerifiedAt) {
      return {
        id: entry.id,
        name: entry.name,
        state: 'verified',
        detail: 'The official integration is connected and verified for this service.',
        href: '/integrations#google-hub',
      };
    }
    if (googleService.connectionState === 'connected') {
      return {
        id: entry.id,
        name: entry.name,
        state: 'connected',
        detail: 'The official integration is connected but has not passed a provider verification.',
        href: '/integrations#google-hub',
      };
    }
    return {
      id: entry.id,
      name: entry.name,
      state: 'available',
      detail: 'An official integration exists. It is not connected for this account.',
      href: '/integrations#google-hub',
    };
  }
  if (entry.status === 'available') {
    return {
      id: entry.id,
      name: entry.name,
      state: 'available',
      detail: 'An official integration is available. Open Integrations to connect it.',
      href: '/integrations',
    };
  }
  if (entry.status === 'planned') {
    return {
      id: entry.id,
      name: entry.name,
      state: 'unavailable',
      detail: 'An official integration is planned but is not available yet.',
      href: record.websiteUrl,
    };
  }
  return {
    id: entry.id,
    name: entry.name,
    state: 'unavailable',
    detail: 'Account discovered. Direct integration is not currently connected.',
    href: record.websiteUrl,
  };
}

function groupDiscoveries(
  discoveries: EmailDiscoveryView[],
  googleStatus: GoogleIntegrationStatus | null,
): EmailDiscoveryGroup[] {
  const groups = new Map<string, EmailDiscoveryView[]>();
  for (const discovery of discoveries) {
    const bucket = groups.get(discovery.serviceKey) ?? [];
    bucket.push(discovery);
    groups.set(discovery.serviceKey, bucket);
  }
  return [...groups.entries()]
    .map(([serviceKey, accounts]) => {
      const first = accounts[0]!;
      const integration =
        accounts
          .map((entry) => integrationView(entry, googleStatus))
          .sort((a, b) => integrationRank(b.state) - integrationRank(a.state))[0] ??
        integrationView(first, googleStatus);
      const status: EmailDiscoveryStatus = accounts.some(
        (entry) => entry.discoveryStatus === 'confirmed',
      )
        ? 'confirmed'
        : accounts.every((entry) => entry.discoveryStatus === 'dismissed')
          ? 'dismissed'
          : 'discovered';
      const confidence = accounts
        .map((entry) => entry.confidence)
        .reduce((left, right) => strongerConfidence(left, right), 'unverified');
      const categories = [...new Set(accounts.flatMap((entry) => entry.evidenceCategories))];
      const lastEmailAt =
        accounts
          .map((entry) => entry.lastEmailAt)
          .filter((value): value is string => Boolean(value))
          .sort()
          .at(-1) ?? null;
      return {
        serviceKey,
        serviceName: first.serviceName,
        category: first.category,
        websiteUrl: first.websiteUrl,
        integration,
        discoveryStatus: status,
        confidence,
        evidenceCategories: categories,
        emailAddresses: [...new Set(accounts.map((entry) => entry.accountEmail))],
        firstDiscoveredAt:
          accounts
            .map((entry) => entry.firstDiscoveredAt)
            .sort()
            .at(0) ?? first.firstDiscoveredAt,
        lastEmailAt,
        emailCount: accounts.reduce((total, entry) => total + entry.emailCount, 0),
        accounts,
      } satisfies EmailDiscoveryGroup;
    })
    .sort((left, right) => {
      const statusOrder = { confirmed: 0, discovered: 1, dismissed: 2 };
      const byStatus = statusOrder[left.discoveryStatus] - statusOrder[right.discoveryStatus];
      if (byStatus !== 0) return byStatus;
      return left.serviceName.localeCompare(right.serviceName);
    });
}

function integrationRank(state: EmailIntegrationView['state']): number {
  return state === 'verified' ? 4 : state === 'connected' ? 3 : state === 'available' ? 2 : 1;
}

function isHistoryExpired(error: unknown): boolean {
  return (
    error instanceof WorkspaceError && (error.status === 404 || error.providerCode === 'not_found')
  );
}

function isRetryableProviderError(error: unknown): boolean {
  return (
    error instanceof WorkspaceError &&
    (error.status === 401 || error.status === 403 || error.status === 429 || error.status >= 500)
  );
}

function providerErrorCode(error: unknown): string {
  if (error instanceof WorkspaceError) return error.providerCode;
  if (error instanceof GoogleOAuthError) return error.code;
  return 'email_scan_failed';
}

function safeErrorDetail(error: unknown): string {
  const message = error instanceof Error ? error.message : 'Email scan failed.';
  return message.replace(/\s+/g, ' ').trim().slice(0, 500);
}

function receivedAt(message: GmailMessageMetadata): string | null {
  if (message.internalDate) return message.internalDate;
  if (!message.date) return null;
  const parsed = Date.parse(message.date);
  return Number.isFinite(parsed) ? new Date(parsed).toISOString() : null;
}

function laterDate(left: string | null, right: string | null): string | null {
  if (!left) return right;
  if (!right) return left;
  return left > right ? left : right;
}

export function createEmailIntelligenceService(
  options: EmailIntelligenceServiceOptions = {},
): EmailIntelligenceService {
  const repository: EmailRepository = options.repository ?? getEmailRepository();
  const googleRepository: GoogleRepository = options.googleRepository ?? getGoogleRepository();
  const jobs: EmailJobsPort = options.jobs ?? getJobService();
  const gmail: GmailProviderClient = options.gmail ?? createGmailProviderClient();
  const bus: WaterflowBus = options.bus ?? waterflow;
  const env = options.env ?? process.env;
  const now = options.now ?? (() => new Date());
  const oauthFactory =
    options.oauthClientFactory ?? ((credentials) => createGoogleOAuthClient(credentials, fetch));
  const googleStatusProvider =
    options.googleStatus ??
    (async (ownerId: string) => {
      try {
        return await getGoogleIntegrationService().status(ownerId);
      } catch {
        return null;
      }
    });

  const defaultLookbackDays = intEnv(env, 'A_E_EMAIL_LOOKBACK_DAYS', 365, 30, 3_650);
  const defaultRetentionDays = intEnv(env, 'A_E_EMAIL_RETENTION_DAYS', 365, 1, 3_650);
  const maxMessages = intEnv(env, 'A_E_EMAIL_SCAN_MAX_MESSAGES', 300, 1, 2_000);
  const maxAccounts = intEnv(env, 'A_E_EMAIL_MAX_ACCOUNTS', 5, 1, 20);

  function encryptionKey(): string {
    const key = env.A_E_TOKEN_ENCRYPTION_KEY?.trim();
    if (!key) {
      throw new ConfigurationError(
        'A_E_TOKEN_ENCRYPTION_KEY is required before email tokens can be stored.',
      );
    }
    return key;
  }

  function tokenFromCiphertext(ciphertext: string): GoogleTokenSet {
    const parsed: unknown = JSON.parse(decryptSecret(ciphertext, encryptionKey()));
    if (
      typeof parsed !== 'object' ||
      parsed === null ||
      typeof (parsed as { accessToken?: unknown }).accessToken !== 'string'
    ) {
      throw new ConfigurationError('Stored Gmail credentials are unreadable.');
    }
    return parsed as GoogleTokenSet;
  }

  async function audit(
    ownerId: string,
    eventType: string,
    outcome: 'success' | 'failure' | 'denied' | 'info',
    metadata: Record<string, unknown> = {},
  ): Promise<void> {
    try {
      await repository.recordEvent(ownerId, eventType, outcome, metadata);
    } catch (error) {
      logger.warn('email.audit_failed', { eventType, error });
    }
  }

  async function emit(
    topic: (typeof WATERFLOW_TOPICS)[keyof typeof WATERFLOW_TOPICS],
    payload: Record<string, unknown>,
  ): Promise<void> {
    try {
      await bus.publish(createEnvelope(topic, 'email-intelligence', payload));
    } catch (error) {
      logger.warn('email.waterflow_publish_failed', { topic, error });
    }
  }

  async function credentials() {
    const loaded = await loadGoogleOAuthCredentials({ repository: googleRepository, env });
    if (!loaded) {
      throw new ConfigurationError(
        'Google OAuth is not configured. Save the OAuth client in Settings or the credential vault first.',
      );
    }
    return loaded;
  }

  async function client(): Promise<GoogleOAuthClient> {
    return oauthFactory(await credentials());
  }

  async function requireAccount(ownerId: string, accountId: string): Promise<EmailAccountRecord> {
    const account = await repository.getAccount(ownerId, accountId);
    if (!account) throw new NotFoundError('Email account not found.');
    return account;
  }

  async function accessToken(account: EmailAccountRecord): Promise<string> {
    if (!account.tokenCiphertext) {
      throw new ConflictError('This email account is not authorised. Reconnect it first.');
    }
    const token = tokenFromCiphertext(account.tokenCiphertext);
    const expiresSoon =
      token.expiresAt !== null && Date.parse(token.expiresAt) < now().getTime() + 60_000;
    if (!expiresSoon) return token.accessToken;
    if (!token.refreshToken) {
      await repository.updateAccount(account.ownerId, account.id, {
        status: 'expired',
        lastErrorCode: 'refresh_token_missing',
      });
      throw new ConflictError('Gmail access expired. Reconnect the email account.');
    }
    try {
      const refreshed = await (await client()).refresh(token.refreshToken);
      await repository.updateAccount(account.ownerId, account.id, {
        tokenCiphertext: encryptSecret(JSON.stringify(refreshed), encryptionKey()),
        tokenExpiresAt: refreshed.expiresAt,
        scopes: refreshed.scope ?? account.scopes,
        status: 'connected',
        lastErrorCode: null,
      });
      return refreshed.accessToken;
    } catch (error) {
      await repository.updateAccount(account.ownerId, account.id, {
        status: 'expired',
        lastErrorCode: providerErrorCode(error),
      });
      throw error;
    }
  }

  async function saveConnectedAccount(input: {
    ownerId: string;
    account: {
      accountSubject: string;
      accountEmail: string | null;
      accountName: string | null;
      accountPicture: string | null;
    } | null;
    emailAddress: string;
    displayName: string | null;
    scopes: string;
    tokens: GoogleTokenSet;
    status: EmailAccountRecord['status'];
    lastVerifiedAt: string | null;
    historyId: string | null;
    lastErrorCode: string | null;
  }): Promise<EmailAccountRecord> {
    const existing = await repository.getAccountBySubject(
      input.ownerId,
      'gmail',
      input.account?.accountSubject ?? '',
    );
    const existingByEmail = (await repository.listAccounts(input.ownerId)).find(
      (account) =>
        account.emailAddress.toLowerCase() === input.emailAddress.toLowerCase() &&
        account.accountSubject !== (input.account?.accountSubject ?? ''),
    );
    if (existingByEmail) {
      throw new ConflictError(
        'That email address is already linked to a different Google identity. Remove the other connection first.',
      );
    }
    if (existing) {
      return repository.updateAccount(input.ownerId, existing.id, {
        tokenCiphertext: encryptSecret(JSON.stringify(input.tokens), encryptionKey()),
        tokenExpiresAt: input.tokens.expiresAt,
        status: input.status,
        scopes: input.scopes,
        historyId: input.historyId,
        lastVerifiedAt: input.lastVerifiedAt,
        lastErrorCode: input.lastErrorCode,
        revokedAt: null,
      });
    }
    return repository.saveAccount({
      id: crypto.randomUUID(),
      ownerId: input.ownerId,
      provider: 'gmail',
      accountSubject: input.account?.accountSubject ?? input.emailAddress,
      emailAddress: input.emailAddress,
      displayName: input.displayName,
      scopes: input.scopes,
      tokenCiphertext: encryptSecret(JSON.stringify(input.tokens), encryptionKey()),
      tokenExpiresAt: input.tokens.expiresAt,
      status: input.status,
      historyId: input.historyId,
      lastVerifiedAt: input.lastVerifiedAt,
      lastErrorCode: input.lastErrorCode,
      scanFrequency: 'manual',
      lookbackDays: defaultLookbackDays,
      retentionDays: defaultRetentionDays,
    });
  }

  async function status(ownerId: string): Promise<EmailIntelligenceStatus> {
    const [config, accounts, scans, discoveries, googleStatus] = await Promise.all([
      getGoogleOAuthConfigView({ repository: googleRepository, env }),
      repository.listAccounts(ownerId),
      repository.listScans(ownerId, 30),
      repository.listDiscoveries(ownerId),
      googleStatusProvider(ownerId),
    ]);
    const accountMap = new Map(accounts.map((account) => [account.id, account]));
    const discoveryViews: EmailDiscoveryView[] = discoveries
      .map((discovery) => {
        const account = accountMap.get(discovery.accountId);
        if (!account) return null;
        return {
          ...discovery,
          accountEmail: account.emailAddress,
          integration: integrationView(discovery, googleStatus),
        };
      })
      .filter((entry): entry is EmailDiscoveryView => entry !== null);
    const groups = groupDiscoveries(discoveryViews, googleStatus);
    return {
      provider: {
        id: 'gmail',
        name: 'Gmail',
        implementationState: 'implemented',
        verificationMethod: 'gmail_profile',
      },
      config,
      consent: consentView(),
      accounts: accounts.map(accountView),
      scans,
      discoveries: discoveryViews,
      groups,
      summary: {
        accounts: accounts.length,
        connectedAccounts: accounts.filter((account) => account.status === 'connected').length,
        discoveredServices: groups.length,
        confirmedServices: groups.filter((group) => group.discoveryStatus === 'confirmed').length,
        dismissedServices: groups.filter((group) => group.discoveryStatus === 'dismissed').length,
        strong: groups.filter((group) => group.confidence === 'strong').length,
        likely: groups.filter((group) => group.confidence === 'likely').length,
        possible: groups.filter((group) => group.confidence === 'possible').length,
      },
      settings: {
        defaultLookbackDays,
        defaultRetentionDays,
        maxAccounts,
        scanFrequencyOptions: ['manual', 'daily', 'weekly'],
      },
      checkedAt: now().toISOString(),
    };
  }

  async function collectFullMessageIds(
    accessTokenValue: string,
    account: EmailAccountRecord,
  ): Promise<string[]> {
    const ids: string[] = [];
    let pageToken: string | null = null;
    for (let page = 0; page < MAX_SCAN_PAGES && ids.length < maxMessages; page += 1) {
      const result = await gmail.listMessageIds(accessTokenValue, {
        query: `newer_than:${account.lookbackDays}d -in:spam -in:trash`,
        maxResults: Math.min(500, maxMessages - ids.length),
        pageToken,
      });
      for (const id of result.messageIds) {
        if (!ids.includes(id)) ids.push(id);
        if (ids.length >= maxMessages) break;
      }
      if (!result.nextPageToken) break;
      pageToken = result.nextPageToken;
    }
    return ids;
  }

  async function collectIncrementalMessageIds(
    accessTokenValue: string,
    account: EmailAccountRecord,
  ): Promise<{ ids: string[]; historyId: string | null; fallbackUsed: boolean }> {
    if (!account.historyId) {
      return {
        ids: await collectFullMessageIds(accessTokenValue, account),
        historyId: null,
        fallbackUsed: false,
      };
    }
    const ids: string[] = [];
    let pageToken: string | null = null;
    let historyId: string | null = null;
    try {
      for (let page = 0; page < MAX_SCAN_PAGES && ids.length < maxMessages; page += 1) {
        const result = await gmail.history(accessTokenValue, {
          startHistoryId: account.historyId,
          maxResults: Math.min(500, maxMessages - ids.length),
          pageToken,
        });
        historyId = result.historyId ?? historyId;
        for (const id of result.messageIds) {
          if (!ids.includes(id)) ids.push(id);
          if (ids.length >= maxMessages) break;
        }
        if (!result.nextPageToken) break;
        pageToken = result.nextPageToken;
      }
      return { ids, historyId, fallbackUsed: false };
    } catch (error) {
      if (!isHistoryExpired(error)) throw error;
      return {
        ids: await collectFullMessageIds(accessTokenValue, account),
        historyId: null,
        fallbackUsed: true,
      };
    }
  }

  async function fetchMetadata(
    accessTokenValue: string,
    messageIds: string[],
  ): Promise<{ messages: GmailMessageMetadata[]; scanned: number }> {
    const messages: GmailMessageMetadata[] = [];
    let scanned = 0;
    for (let offset = 0; offset < messageIds.length; offset += SCAN_CONCURRENCY) {
      const batch = messageIds.slice(offset, offset + SCAN_CONCURRENCY);
      const results = await Promise.all(
        batch.map(async (messageId) => {
          try {
            return await gmail.getMetadata(accessTokenValue, messageId);
          } catch (error) {
            if (isRetryableProviderError(error)) throw error;
            return null;
          }
        }),
      );
      for (const message of results) {
        if (!message) continue;
        scanned += 1;
        if (message.labelIds.includes('SPAM') || message.labelIds.includes('TRASH')) continue;
        messages.push(message);
      }
    }
    return { messages, scanned };
  }

  async function applyScanResults(
    ownerId: string,
    account: EmailAccountRecord,
    scan: EmailScanRecord,
    messages: GmailMessageMetadata[],
    scanned: number,
    historyIdAfter: string | null,
    fallbackUsed: boolean,
  ): Promise<EmailScanRecord> {
    const byService = new Map<
      string,
      {
        classification: EmailClassification;
        messages: {
          messageId: string;
          threadId: string | null;
          senderDomain: string;
          receivedAt: string | null;
          evidenceCategory: EmailEvidenceCategory;
          confidence: EmailDiscoveryConfidence;
          reasonCode: string;
          subjectHash: string;
        }[];
        categories: Set<EmailEvidenceCategory>;
        lastEmailAt: string | null;
      }
    >();
    let messagesMatched = 0;
    for (const message of messages) {
      const classification = classifyEmailMessage({ from: message.from, subject: message.subject });
      if (!classification || classification.confidence === 'unverified') continue;
      messagesMatched += 1;
      const bucket = byService.get(classification.service.key) ?? {
        classification,
        messages: [],
        categories: new Set<EmailEvidenceCategory>(),
        lastEmailAt: null,
      };
      bucket.messages.push({
        messageId: message.id,
        threadId: message.threadId,
        senderDomain: classification.senderDomain,
        receivedAt: receivedAt(message),
        evidenceCategory: classification.evidenceCategory,
        confidence: classification.confidence,
        reasonCode: classification.reasonCode,
        subjectHash: classification.subjectHash,
      });
      bucket.categories.add(classification.evidenceCategory);
      bucket.lastEmailAt = laterDate(bucket.lastEmailAt, receivedAt(message));
      bucket.classification = {
        ...bucket.classification,
        confidence: strongerConfidence(bucket.classification.confidence, classification.confidence),
      };
      byService.set(classification.service.key, bucket);
    }

    let newServices = 0;
    let changedServices = 0;
    for (const [serviceKey, bucket] of byService) {
      const definition = serviceDefinitionByKey(serviceKey);
      if (!definition) continue;
      const timestamp = now().toISOString();
      const initial = await repository.upsertDiscovery({
        id: crypto.randomUUID(),
        ownerId,
        accountId: account.id,
        serviceKey,
        serviceName: definition.name,
        category: definition.category,
        websiteUrl: definition.websiteUrl,
        integrationId: definition.integrationId,
        discoveryStatus: 'discovered',
        confidence: bucket.classification.confidence,
        evidenceCategories: [...bucket.categories],
        firstDiscoveredAt: timestamp,
        lastEvidenceAt: timestamp,
        lastEmailAt: bucket.lastEmailAt,
        emailCountDelta: 0,
        evidenceSummary: evidenceSummary([...bucket.categories], bucket.messages.length),
        updatedAt: timestamp,
      });
      let createdEvidence = 0;
      for (const evidence of bucket.messages) {
        const inserted = await repository.createEvidence({
          id: crypto.randomUUID(),
          ownerId,
          accountId: account.id,
          discoveryId: initial.record.id,
          scanId: scan.id,
          ...evidence,
          createdAt: timestamp,
        });
        if (inserted.created) createdEvidence += 1;
      }
      const totalCount = initial.record.emailCount + createdEvidence;
      const confidence = promotedConfidence(bucket.classification.confidence, totalCount);
      const finalRecord = await repository.upsertDiscovery({
        id: initial.record.id,
        ownerId,
        accountId: account.id,
        serviceKey,
        serviceName: definition.name,
        category: definition.category,
        websiteUrl: definition.websiteUrl,
        integrationId: definition.integrationId,
        discoveryStatus: initial.record.discoveryStatus,
        confidence,
        evidenceCategories: [...bucket.categories],
        firstDiscoveredAt: initial.record.firstDiscoveredAt,
        lastEvidenceAt: timestamp,
        lastEmailAt: laterDate(initial.record.lastEmailAt, bucket.lastEmailAt),
        emailCountDelta: createdEvidence,
        evidenceSummary: evidenceSummary([...bucket.categories], totalCount),
        updatedAt: timestamp,
      });
      if (initial.created) {
        newServices += 1;
        await emit(WATERFLOW_TOPICS.emailServiceDiscovered, {
          accountId: account.id,
          serviceKey,
          category: definition.category,
          confidence: finalRecord.record.confidence,
        });
      } else if (createdEvidence > 0 || finalRecord.changed) {
        changedServices += 1;
      }
    }

    const completed = await repository.updateScan(ownerId, scan.id, {
      status: 'completed',
      historyIdAfter,
      fallbackUsed,
      messagesScanned: scanned,
      messagesMatched,
      servicesFound: byService.size,
      newServices,
      changedServices,
      errorCode: null,
      errorDetail: null,
      completedAt: now().toISOString(),
    });
    if (!completed) throw new Error('Email scan could not be updated.');
    const updatedAccount = await repository.updateAccount(ownerId, account.id, {
      historyId: historyIdAfter ?? account.historyId,
      lastScanAt: now().toISOString(),
      lastVerifiedAt: now().toISOString(),
      status: 'connected',
      lastErrorCode: null,
    });
    await repository.pruneAccount(
      ownerId,
      account.id,
      new Date(now().getTime() - updatedAccount.retentionDays * 86_400_000).toISOString(),
    );
    await audit(ownerId, 'email.discovery.scan.completed', 'success', {
      accountId: account.id,
      scanId: scan.id,
      messagesScanned: scanned,
      messagesMatched,
      servicesFound: byService.size,
      newServices,
      changedServices,
    });
    await emit(WATERFLOW_TOPICS.emailDiscoveryScanCompleted, {
      accountId: account.id,
      scanId: scan.id,
      messagesScanned: scanned,
      servicesFound: byService.size,
      newServices,
      changedServices,
    });
    return completed;
  }

  const service: EmailIntelligenceService = {
    status,

    async connect(ownerId, loginHint) {
      assertEmailRateLimit(ownerId);
      const credentialsValue = await credentials();
      if (loginHint && loginHint.trim()) {
        const normalized = normalizeEmail(loginHint);
        if (normalized.length > 320 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalized)) {
          throw new ValidationError('Enter a valid email address for the Gmail hint.');
        }
      }
      const scopes = [...new Set([...GOOGLE_IDENTITY_SCOPES, ...REQUIRED_SCOPES])];
      const { verifier, challenge } = createPkcePair();
      const state = await googleRepository.createState({
        ownerId,
        serviceId: EMAIL_OAUTH_SERVICE_ID,
        codeVerifier: verifier,
        redirectUri: credentialsValue.redirectUri,
        scopes: scopes.join(' '),
        expiresAt: new Date(now().getTime() + 10 * 60_000).toISOString(),
      });
      const authorizationUrl = oauthFactory(credentialsValue).authorizationUrl({
        state,
        codeChallenge: challenge,
        scopes,
        loginHint: loginHint?.trim() || null,
      });
      await audit(ownerId, 'email.oauth.connection.started', 'info', {
        provider: 'gmail',
        scopes: scopes.length,
      });
      await emit(WATERFLOW_TOPICS.emailAccountConnectionStarted, { provider: 'gmail' });
      return {
        authorizationUrl,
        redirectUri: credentialsValue.redirectUri,
        scopes,
        provider: 'gmail',
      } satisfies EmailAuthorizationStart;
    },

    async complete(ownerId, code, state) {
      const credentialsValue = await credentials();
      const oauthState = await googleRepository.consumeState(
        ownerId,
        EMAIL_OAUTH_SERVICE_ID,
        state,
      );
      if (!oauthState) {
        await audit(ownerId, 'email.oauth.state_rejected', 'denied', { provider: 'gmail' });
        await emit(WATERFLOW_TOPICS.emailPermissionDenied, { provider: 'gmail', reason: 'state' });
        throw new GoogleOAuthError(
          'invalid_oauth_state',
          'The Gmail OAuth state is invalid, expired or already used.',
          400,
        );
      }
      const clientValue = oauthFactory(credentialsValue);
      const tokens = await clientValue.exchangeCode(code, oauthState.codeVerifier);
      const identity = await clientValue.userInfo(tokens.accessToken);
      if (!identity.email) {
        throw new GoogleOAuthError(
          'account_email_missing',
          'Google did not return an email address for this account.',
          409,
        );
      }
      const scopes = tokens.scope ?? oauthState.scopes;
      const granted = splitScopes(scopes);
      const missing = REQUIRED_SCOPES.filter((scope) => !granted.includes(scope));
      const accountSubject = identity.subject;
      const existing = await repository.getAccountBySubject(ownerId, 'gmail', accountSubject);
      if (
        accountsForOwner(await repository.listAccounts(ownerId)).length >= maxAccounts &&
        !existing
      ) {
        throw new ConflictError(
          `A E supports at most ${maxAccounts} connected email accounts in this deployment.`,
        );
      }
      const accountInput = {
        ownerId,
        account: {
          accountSubject,
          accountEmail: identity.email,
          accountName: identity.name,
          accountPicture: identity.picture,
        },
        emailAddress: identity.email,
        displayName: identity.name,
        scopes,
        tokens,
        status: 'connected' as const,
        lastVerifiedAt: null as string | null,
        historyId: existing?.historyId ?? null,
        lastErrorCode: null as string | null,
      };
      if (missing.length > 0) {
        const saved = await saveConnectedAccount({
          ...accountInput,
          status: 'permission_insufficient',
          lastErrorCode: 'permission_insufficient',
        });
        await audit(ownerId, 'email.account.permission_insufficient', 'denied', {
          accountId: saved.id,
          missingScopes: missing.length,
        });
        return saved;
      }
      try {
        const profile = await gmail.profile(tokens.accessToken);
        const saved = await saveConnectedAccount({
          ...accountInput,
          emailAddress: profile.emailAddress || identity.email,
          status: 'connected',
          lastVerifiedAt: now().toISOString(),
          historyId: profile.historyId ?? existing?.historyId ?? null,
          lastErrorCode: null,
        });
        await audit(ownerId, 'email.account.connected', 'success', {
          accountId: saved.id,
          provider: 'gmail',
        });
        await emit(WATERFLOW_TOPICS.emailAccountConnected, {
          accountId: saved.id,
          provider: 'gmail',
        });
        return saved;
      } catch (error) {
        const saved = await saveConnectedAccount({
          ...accountInput,
          status: 'error',
          lastErrorCode: providerErrorCode(error),
        });
        await audit(ownerId, 'email.account.verification_failed', 'failure', {
          accountId: saved.id,
          providerCode: providerErrorCode(error),
        });
        return saved;
      }
    },

    async queueInitialScan(ownerId, accountId) {
      const account = await requireAccount(ownerId, accountId);
      if (account.status === 'revoked') return null;
      try {
        await jobs.createJob(ownerId, {
          jobType: EMAIL_SCAN_JOB_TYPE,
          title: 'Initial Gmail account discovery',
          description: 'Scan authorised Gmail metadata and record discovered services.',
          payload: { accountId, trigger: 'initial', mode: 'initial' },
          idempotencyKey: `email-scan:${accountId}:initial:${now().toISOString().slice(0, 16)}`,
          notifyOn: 'failure',
        });
        await audit(ownerId, 'email.discovery.scan.queued', 'info', {
          accountId,
          trigger: 'initial',
        });
        return repository.activeScan(ownerId, accountId);
      } catch (error) {
        logger.warn('email.initial_scan_queue_failed', { accountId, error });
        await audit(ownerId, 'email.discovery.scan.queue_failed', 'failure', { accountId });
        return null;
      }
    },

    async verifyAccount(ownerId, accountId) {
      assertEmailRateLimit(ownerId);
      const account = await requireAccount(ownerId, accountId);
      if (account.status === 'revoked') {
        throw new ConflictError('This email account has been disconnected.');
      }
      try {
        const token = await accessToken(account);
        const profile = await gmail.profile(token);
        const updated = await repository.updateAccount(ownerId, accountId, {
          status: 'connected',
          lastVerifiedAt: now().toISOString(),
          historyId: profile.historyId ?? account.historyId,
          lastErrorCode: null,
        });
        await audit(ownerId, 'email.account.verified', 'success', { accountId });
        await emit(WATERFLOW_TOPICS.emailAccountVerified, { accountId });
        return accountView(updated);
      } catch (error) {
        const status =
          error instanceof WorkspaceError && error.status === 403
            ? 'permission_insufficient'
            : 'error';
        await repository.updateAccount(ownerId, accountId, {
          status,
          lastErrorCode: providerErrorCode(error),
        });
        await audit(ownerId, 'email.account.verify_failed', 'failure', {
          accountId,
          providerCode: providerErrorCode(error),
        });
        throw error;
      }
    },

    async scan(ownerId, accountId, input: EmailScanInput = {}) {
      assertEmailRateLimit(ownerId);
      const account = await requireAccount(ownerId, accountId);
      if (account.status === 'revoked')
        throw new ConflictError('This email account is disconnected.');
      const trigger = input.trigger ?? 'manual';
      if (trigger === 'scheduled' && account.scanFrequency === 'manual') {
        const blocked = await repository.createScan({
          id: crypto.randomUUID(),
          ownerId,
          accountId,
          status: 'blocked',
          trigger,
          mode: 'incremental',
          jobId: input.jobId ?? null,
          historyIdBefore: account.historyId,
          startedAt: null,
          createdAt: now().toISOString(),
        });
        await audit(ownerId, 'email.discovery.scan.blocked', 'denied', {
          accountId,
          reason: 'scheduled_scan_disabled',
        });
        return { scan: blocked, discoveries: [] };
      }
      const active = await repository.activeScan(ownerId, accountId);
      if (active) {
        throw new ConflictError('A discovery scan is already running for this email account.');
      }
      const mode: EmailScanMode = input.mode ?? (account.historyId ? 'incremental' : 'initial');
      let scan: EmailScanRecord;
      try {
        scan = await repository.createScan({
          id: crypto.randomUUID(),
          ownerId,
          accountId,
          status: 'running',
          trigger,
          mode,
          jobId: input.jobId ?? null,
          historyIdBefore: account.historyId,
          startedAt: now().toISOString(),
          createdAt: now().toISOString(),
        });
      } catch {
        throw new ConflictError('A discovery scan is already running for this email account.');
      }
      await audit(ownerId, 'email.discovery.scan.started', 'info', {
        accountId,
        scanId: scan.id,
        mode,
        trigger,
      });
      await emit(WATERFLOW_TOPICS.emailDiscoveryScanStarted, {
        accountId,
        scanId: scan.id,
        mode,
        trigger,
      });
      try {
        const token = await accessToken(account);
        let messageIds: string[];
        let historyIdAfter: string | null = account.historyId;
        let fallbackUsed = false;
        if (mode === 'incremental') {
          const collected = await collectIncrementalMessageIds(token, account);
          messageIds = collected.ids;
          historyIdAfter = collected.historyId ?? account.historyId;
          fallbackUsed = collected.fallbackUsed;
        } else {
          messageIds = await collectFullMessageIds(token, account);
        }
        const fetched = await fetchMetadata(token, messageIds);
        if (mode !== 'incremental' || !historyIdAfter) {
          const profile = await gmail.profile(token);
          historyIdAfter = profile.historyId ?? historyIdAfter;
        }
        const completed = await applyScanResults(
          ownerId,
          account,
          scan,
          fetched.messages,
          fetched.scanned,
          historyIdAfter,
          fallbackUsed,
        );
        const discoveries = (await repository.listDiscoveries(ownerId)).filter(
          (discovery) => discovery.accountId === accountId,
        );
        return { scan: completed, discoveries };
      } catch (error) {
        await repository.updateScan(ownerId, scan.id, {
          status: 'failed',
          errorCode: providerErrorCode(error),
          errorDetail: safeErrorDetail(error),
          completedAt: now().toISOString(),
        });
        if (error instanceof WorkspaceError && error.status === 401) {
          await repository.updateAccount(ownerId, accountId, {
            status: 'expired',
            lastErrorCode: providerErrorCode(error),
          });
        } else if (error instanceof WorkspaceError && error.status === 403) {
          await repository.updateAccount(ownerId, accountId, {
            status: 'permission_insufficient',
            lastErrorCode: providerErrorCode(error),
          });
        } else {
          await repository.updateAccount(ownerId, accountId, {
            lastErrorCode: providerErrorCode(error),
          });
        }
        await audit(ownerId, 'email.discovery.scan.failed', 'failure', {
          accountId,
          scanId: scan.id,
          providerCode: providerErrorCode(error),
        });
        await emit(WATERFLOW_TOPICS.emailDiscoveryScanFailed, {
          accountId,
          scanId: scan.id,
          providerCode: providerErrorCode(error),
        });
        throw error;
      }
    },

    async updateAccount(ownerId, accountId, input: EmailAccountUpdateInput) {
      assertEmailRateLimit(ownerId);
      const account = await requireAccount(ownerId, accountId);
      const lookbackDays = input.lookbackDays ?? account.lookbackDays;
      const retentionDays = input.retentionDays ?? account.retentionDays;
      const scanFrequency = input.scanFrequency ?? account.scanFrequency;
      if (!Number.isInteger(lookbackDays) || lookbackDays < 30 || lookbackDays > 3_650) {
        throw new ValidationError('Lookback days must be an integer between 30 and 3,650.');
      }
      if (!Number.isInteger(retentionDays) || retentionDays < 1 || retentionDays > 3_650) {
        throw new ValidationError('Retention days must be an integer between 1 and 3,650.');
      }
      if (!['manual', 'daily', 'weekly'].includes(scanFrequency)) {
        throw new ValidationError('Scan frequency must be manual, daily or weekly.');
      }
      let scheduleId = account.scheduleId;
      if (scanFrequency === 'manual') {
        if (scheduleId) {
          try {
            await jobs.cancelSchedule(ownerId, scheduleId);
          } catch (error) {
            logger.warn('email.schedule_cancel_failed', { accountId, error });
          }
          scheduleId = null;
        }
      } else {
        const schedule: EmailScheduleInput = {
          jobType: EMAIL_SCAN_JOB_TYPE,
          title: 'Gmail account discovery scan',
          description:
            'Incrementally scan authorised Gmail metadata for newly discovered services.',
          payload: { accountId, trigger: 'scheduled', mode: 'incremental' },
          scheduleKind: scanFrequency === 'daily' ? 'daily' : 'weekly',
          timeOfDay: '09:00',
          dayOfWeek: scanFrequency === 'weekly' ? 1 : null,
          intervalMinutes: null,
          timezone: env.A_E_OWNER_TIME_ZONE?.trim() || 'UTC',
          startAt: now().toISOString(),
          endAt: null,
          missedPolicy: 'skip',
          priority: 40,
          maxRetries: 2,
          timeoutMs: 300_000,
          approvalRequired: false,
          notifyOn: 'failure',
        };
        if (scheduleId) {
          const updated = await jobs.updateSchedule(ownerId, scheduleId, schedule);
          scheduleId = updated.id;
        } else {
          const created = await jobs.createSchedule(ownerId, schedule);
          scheduleId = created.id;
        }
      }
      const updated = await repository.updateAccount(ownerId, accountId, {
        scanFrequency,
        lookbackDays,
        retentionDays,
        scheduleId,
      });
      await audit(ownerId, 'email.account.settings.updated', 'success', {
        accountId,
        scanFrequency,
        lookbackDays,
        retentionDays,
      });
      await emit(WATERFLOW_TOPICS.emailAccountUpdated, {
        accountId,
        scanFrequency,
        lookbackDays,
        retentionDays,
      });
      return accountView(updated);
    },

    async disconnectAccount(ownerId, accountId) {
      assertEmailRateLimit(ownerId);
      const account = await requireAccount(ownerId, accountId);
      if (account.scheduleId) {
        try {
          await jobs.cancelSchedule(ownerId, account.scheduleId);
        } catch (error) {
          logger.warn('email.schedule_cancel_failed', { accountId, error });
        }
      }
      let remoteRevoked = false;
      if (account.tokenCiphertext) {
        try {
          const token = tokenFromCiphertext(account.tokenCiphertext);
          await (await client()).revoke(token.accessToken);
          remoteRevoked = true;
        } catch (error) {
          logger.warn('email.remote_revocation_failed', { accountId, error });
        }
      }
      const updated = await repository.updateAccount(ownerId, accountId, {
        status: 'revoked',
        tokenCiphertext: null,
        tokenExpiresAt: null,
        scheduleId: null,
        revokedAt: now().toISOString(),
        lastErrorCode: remoteRevoked ? null : 'remote_revocation_failed',
      });
      await audit(ownerId, 'email.account.revoked', 'success', {
        accountId,
        remoteRevoked,
      });
      await emit(WATERFLOW_TOPICS.emailAccountDisconnected, { accountId, remoteRevoked });
      return accountView(updated);
    },

    async deleteAccount(ownerId, accountId) {
      assertEmailRateLimit(ownerId);
      const account = await requireAccount(ownerId, accountId);
      if (account.status !== 'revoked') {
        await service.disconnectAccount(ownerId, accountId);
      }
      const discoveries = (await repository.listDiscoveries(ownerId)).filter(
        (discovery) => discovery.accountId === accountId,
      ).length;
      await repository.deleteAccount(ownerId, accountId);
      await audit(ownerId, 'email.discovery.data.deleted', 'success', {
        accountId,
        discoveriesDeleted: discoveries,
      });
      await emit(WATERFLOW_TOPICS.emailDiscoveryDataDeleted, {
        accountId,
        discoveriesDeleted: discoveries,
      });
    },

    async confirmDiscovery(ownerId, discoveryId) {
      assertEmailRateLimit(ownerId);
      const discovery = await repository.getDiscovery(ownerId, discoveryId);
      if (!discovery) throw new NotFoundError('Discovered service not found.');
      const updated = await repository.updateDiscoveryStatus(ownerId, discoveryId, 'confirmed');
      if (!updated) throw new NotFoundError('Discovered service not found.');
      await audit(ownerId, 'email.discovery.confirmed', 'success', {
        discoveryId,
        serviceKey: updated.serviceKey,
      });
      await emit(WATERFLOW_TOPICS.emailServiceConfirmed, {
        discoveryId,
        serviceKey: updated.serviceKey,
      });
      return updated;
    },

    async dismissDiscovery(ownerId, discoveryId) {
      assertEmailRateLimit(ownerId);
      const discovery = await repository.getDiscovery(ownerId, discoveryId);
      if (!discovery) throw new NotFoundError('Discovered service not found.');
      const updated = await repository.updateDiscoveryStatus(ownerId, discoveryId, 'dismissed');
      if (!updated) throw new NotFoundError('Discovered service not found.');
      await audit(ownerId, 'email.discovery.dismissed', 'success', {
        discoveryId,
        serviceKey: updated.serviceKey,
      });
      await emit(WATERFLOW_TOPICS.emailServiceDismissed, {
        discoveryId,
        serviceKey: updated.serviceKey,
      });
      return updated;
    },

    async cleanup(ownerId) {
      assertEmailRateLimit(ownerId);
      const accounts = await repository.listAccounts(ownerId);
      let removedEvidence = 0;
      let removedDiscoveries = 0;
      for (const account of accounts) {
        const cutoff = new Date(now().getTime() - account.retentionDays * 86_400_000).toISOString();
        const result = await repository.pruneAccount(ownerId, account.id, cutoff);
        removedEvidence += result.removedEvidence;
        removedDiscoveries += result.removedDiscoveries;
      }
      await audit(ownerId, 'email.discovery.retention.cleaned', 'success', {
        removedEvidence,
        removedDiscoveries,
      });
      if (removedEvidence > 0 || removedDiscoveries > 0) {
        await emit(WATERFLOW_TOPICS.emailRetentionPruned, {
          removedEvidence,
          removedDiscoveries,
        });
      }
      return { removedEvidence, removedDiscoveries };
    },

    async recordPermissionDenied(ownerId) {
      await audit(ownerId, 'email.oauth.permission_denied', 'denied', { provider: 'gmail' });
      await emit(WATERFLOW_TOPICS.emailPermissionDenied, { provider: 'gmail' });
    },
  };

  return service;
}

function accountsForOwner(accounts: EmailAccountRecord[]): EmailAccountRecord[] {
  return accounts.filter((account) => account.status !== 'revoked');
}

let service: EmailIntelligenceService | null = null;

export function getEmailIntelligenceService(): EmailIntelligenceService {
  service ??= createEmailIntelligenceService();
  return service;
}

export function resetEmailIntelligenceServiceForTests(): void {
  service = null;
}
