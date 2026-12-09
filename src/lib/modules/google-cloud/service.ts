import {
  getGoogleIntegrationService,
  getGoogleRepository,
  type GoogleIntegrationService,
  type GoogleRepository,
} from '@/lib/modules/google';
import { WorkspaceError } from '@/lib/modules/google-workspace/errors';
import {
  createFetchWorkspaceTransport,
  type WorkspaceTransport,
} from '@/lib/modules/google-workspace/transport';
import { createEnvelope, WATERFLOW_TOPICS, waterflow } from '@/lib/modules/waterflow';
import { ValidationError } from '@/lib/platform/errors';
import { logger } from '@/lib/platform/logger';

import { createBillingAdapter } from './adapters/billing';
import { createBuildsAdapter } from './adapters/builds';
import { createFirebaseAdapter } from './adapters/firebase';
import { createFirestoreAdapter } from './adapters/firestore';
import { createIamAdapter } from './adapters/iam';
import { createLoggingAdapter } from './adapters/logging';
import { createMonitoringAdapter } from './adapters/monitoring';
import { createProjectsAdapter } from './adapters/projects';
import { createRunAdapter } from './adapters/run';
import { createStorageAdapter } from './adapters/storage';
import { cloudOperation, cloudServiceById, CLOUD_OPERATIONS, CLOUD_SERVICES } from './catalog';
import {
  createServiceAccountTokenProvider,
  serviceAccountFromEnv,
  type ServiceAccountTokenProvider,
} from './credentials';
import type {
  CloudBillingSummary,
  CloudBuild,
  CloudConnectionState,
  CloudDownload,
  CloudFirebaseInspection,
  CloudFirestoreDocument,
  CloudFirestoreInspection,
  CloudHostingInspection,
  CloudIamInspection,
  CloudInvestigation,
  CloudLogSearchResult,
  CloudMonitoringResult,
  CloudOperationResult,
  CloudPage,
  CloudProjectInspection,
  CloudProjectList,
  CloudResourceInspection,
  CloudResourceRecord,
  CloudRunRevision,
  CloudRunService,
  CloudServiceAccountConfig,
  CloudServiceId,
  CloudStatus,
  CloudStorageBucket,
  CloudStorageObject,
  CloudVerification,
} from './types';
import {
  bucketName,
  firestoreDocumentPath,
  objectName,
  projectId as projectIdValue,
  region as regionValue,
  resourceName,
} from './validation';

const PROJECT_ID_PATTERN = /^[a-z][a-z0-9-]{4,28}[a-z0-9]$/;
const MAX_DOWNLOAD_BYTES = 5_000_000;
const MAX_UPLOAD_BYTES = 2_000_000;
const MAX_LOG_RANGE_MS = 24 * 60 * 60 * 1_000;

const SAFE_UPLOAD_TYPES = new Set([
  'application/json',
  'application/pdf',
  'image/jpeg',
  'image/png',
  'text/csv',
  'text/markdown',
  'text/plain',
]);

interface GoogleCloudServiceOptions {
  google?: GoogleIntegrationService;
  googleRepository?: GoogleRepository;
  transport?: WorkspaceTransport;
  fetcher?: typeof fetch;
  env?: NodeJS.ProcessEnv;
  now?: () => string;
  serviceAccount?: CloudServiceAccountConfig | null;
  projectAllowlist?: string[];
}

interface AuthContext {
  token: string;
  serviceId: CloudServiceId;
}

function str(value: unknown, field = 'value'): string {
  if (typeof value !== 'string' || !value.trim()) {
    throw new ValidationError(`${field} is required.`);
  }
  return value.trim();
}

function optionalStr(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value.trim() : null;
}

function numberInRange(
  value: unknown,
  field: string,
  min: number,
  max: number,
): number | undefined {
  if (value === undefined || value === null) return undefined;
  if (typeof value !== 'number' || !Number.isInteger(value) || value < min || value > max) {
    throw new ValidationError(`${field} must be an integer between ${min} and ${max}.`);
  }
  return value;
}

function pageSize(value: unknown, fallback: number, max = 100): number {
  return numberInRange(value, 'pageSize', 1, max) ?? fallback;
}

function isoTime(value: unknown, field: string): string {
  if (typeof value !== 'string' || !value.trim())
    throw new ValidationError(`${field} is required.`);
  const date = new Date(value);
  if (Number.isNaN(date.getTime()))
    throw new ValidationError(`${field} must be a valid timestamp.`);
  return date.toISOString();
}

function imageRef(value: unknown): string {
  const image = str(value, 'image');
  if (image.length > 1_000 || image.includes(' ') || /[\r\n]/.test(image)) {
    throw new ValidationError('image must be a bounded container image reference.');
  }
  return image;
}

function serviceName(value: unknown): string {
  const name = str(value, 'serviceName');
  if (!/^[a-z]([a-z0-9-]{0,61}[a-z0-9])?$/.test(name)) {
    throw new ValidationError('serviceName must be a valid Cloud Run service name.');
  }
  return name;
}

function projectAllowlist(options: GoogleCloudServiceOptions, env: NodeJS.ProcessEnv): Set<string> {
  const values = (
    options.projectAllowlist ??
    (env.GOOGLE_CLOUD_PROJECT_ALLOWLIST ?? '').split(',').map((value) => value.trim())
  ).filter(Boolean);
  const invalid = values.filter((value) => !PROJECT_ID_PATTERN.test(value));
  if (invalid.length > 0) {
    throw new ValidationError('GOOGLE_CLOUD_PROJECT_ALLOWLIST contains an invalid project ID.');
  }
  return new Set(values);
}

function safeBase64(value: unknown): Uint8Array {
  if (typeof value !== 'string' || !value.trim()) {
    throw new ValidationError('contentBase64 is required.');
  }
  if (value.length > Math.ceil((MAX_UPLOAD_BYTES * 4) / 3) + 8) {
    throw new ValidationError('The upload exceeds the 2 MB Cloud Storage limit.');
  }
  const bytes = Buffer.from(value, 'base64');
  if (bytes.byteLength === 0 || bytes.byteLength > MAX_UPLOAD_BYTES) {
    throw new ValidationError('The upload must be between 1 byte and 2 MB.');
  }
  return new Uint8Array(bytes);
}

function safeMime(value: unknown): string {
  const mime = str(value, 'contentType').toLowerCase();
  if (!SAFE_UPLOAD_TYPES.has(mime)) {
    throw new ValidationError(`Unsupported upload content type: ${mime}.`);
  }
  return mime;
}

function detailFor(error: unknown): string {
  if (error instanceof WorkspaceError) return error.publicMessage;
  return 'The provider source was unavailable.';
}

function evidenceDetail(value: string): string {
  return value.length > 500 ? `${value.slice(0, 497)}...` : value;
}

export interface GoogleCloudService {
  status(ownerId: string): Promise<CloudStatus>;
  verify(
    ownerId: string,
    serviceId?: CloudServiceId,
    projectId?: string,
    target?: { region?: string; serviceName?: string },
  ): Promise<CloudVerification>;
  verifyOperations(ownerId: string): Promise<CloudVerification>;
  listProjects(
    ownerId: string,
    input?: { pageSize?: number; pageToken?: string },
  ): Promise<CloudProjectList>;
  inspectProject(ownerId: string, projectId: string): Promise<CloudProjectInspection>;
  inspectResources(
    ownerId: string,
    projectId: string,
    region?: string,
  ): Promise<CloudResourceInspection>;
  listRunServices(
    ownerId: string,
    input: { projectId: string; region: string; pageSize?: number; pageToken?: string },
  ): Promise<CloudPage<CloudRunService>>;
  getRunService(
    ownerId: string,
    input: { projectId: string; region: string; serviceName: string },
  ): Promise<CloudRunService>;
  listRunRevisions(
    ownerId: string,
    input: {
      projectId: string;
      region: string;
      serviceName?: string;
      pageSize?: number;
      pageToken?: string;
    },
  ): Promise<CloudPage<CloudRunRevision>>;
  deployRun(
    ownerId: string,
    input: {
      projectId: string;
      region: string;
      serviceName: string;
      image: string;
      environment?: { name: string; secret: string; version?: string }[];
      cpu?: string;
      memory?: string;
      minInstances?: number;
      maxInstances?: number;
      concurrency?: number;
      timeoutSeconds?: number;
    },
  ): Promise<CloudOperationResult>;
  rollbackRun(
    ownerId: string,
    input: { projectId: string; region: string; serviceName: string; revision: string },
  ): Promise<CloudOperationResult>;
  listBuckets(
    ownerId: string,
    input: { projectId: string; pageSize?: number; pageToken?: string },
  ): Promise<CloudPage<CloudStorageBucket>>;
  getBucket(ownerId: string, bucket: string): Promise<CloudStorageBucket>;
  listObjects(
    ownerId: string,
    input: { bucket: string; prefix?: string; pageSize?: number; pageToken?: string },
  ): Promise<CloudPage<CloudStorageObject>>;
  getObject(ownerId: string, bucket: string, name: string): Promise<CloudStorageObject>;
  downloadObject(ownerId: string, bucket: string, name: string): Promise<CloudDownload>;
  uploadObject(
    ownerId: string,
    input: { bucket: string; objectName: string; contentType: string; contentBase64: string },
  ): Promise<CloudOperationResult>;
  createFolder(
    ownerId: string,
    input: { bucket: string; prefix: string },
  ): Promise<CloudOperationResult>;
  deleteObject(
    ownerId: string,
    input: { bucket: string; objectName: string },
  ): Promise<CloudOperationResult>;
  listBuilds(
    ownerId: string,
    input: { projectId: string; pageSize?: number; pageToken?: string },
  ): Promise<CloudPage<CloudBuild>>;
  inspectBuild(
    ownerId: string,
    input: { projectId: string; buildId: string },
  ): Promise<{
    build: CloudBuild;
    logs: CloudLogSearchResult | null;
    logsUnavailable: string | null;
  }>;
  createBuild(
    ownerId: string,
    input: {
      projectId: string;
      source:
        | { storage: { bucket: string; object: string; generation?: string } }
        | { repo: { repoName: string; branchName?: string; tagName?: string; commitSha?: string } };
      steps: { name: string; args?: string[] }[];
      images?: string[];
      substitutions?: Record<string, string>;
      timeoutSeconds?: number;
    },
  ): Promise<CloudOperationResult>;
  queryMonitoring(
    ownerId: string,
    input: {
      projectId: string;
      filter?: string;
      startTime?: string;
      endTime?: string;
      includeDescriptors?: boolean;
    },
  ): Promise<CloudMonitoringResult>;
  searchLogs(
    ownerId: string,
    input: {
      projectId: string;
      filter?: string;
      severity?: string;
      startTime?: string;
      endTime?: string;
      pageSize?: number;
      pageToken?: string;
    },
  ): Promise<CloudLogSearchResult>;
  listFirebaseProjects(
    ownerId: string,
    input?: { pageSize?: number; pageToken?: string },
  ): Promise<
    CloudPage<{
      projectId: string;
      displayName: string;
      state: string;
      projectNumber: string | null;
    }>
  >;
  inspectFirebase(ownerId: string, projectId: string): Promise<CloudFirebaseInspection>;
  inspectHosting(ownerId: string, projectId: string): Promise<CloudHostingInspection>;
  inspectFirestore(
    ownerId: string,
    input: { projectId: string; databaseId?: string },
  ): Promise<CloudFirestoreInspection>;
  readFirestoreDocument(
    ownerId: string,
    input: { projectId: string; databaseId?: string; documentPath: string },
  ): Promise<CloudFirestoreDocument>;
  inspectIam(ownerId: string, projectId: string): Promise<CloudIamInspection>;
  billingSummary(ownerId: string, projectId: string): Promise<CloudBillingSummary>;
  investigateDeployment(
    ownerId: string,
    input: { projectId: string; buildId?: string; region?: string; serviceName?: string },
  ): Promise<CloudInvestigation>;
  investigateService(
    ownerId: string,
    input: { projectId: string; region: string; serviceName: string; windowMinutes?: number },
  ): Promise<CloudInvestigation>;
  investigateFirebase(
    ownerId: string,
    input: { projectId: string; siteId?: string },
  ): Promise<CloudInvestigation>;
  execute(
    ownerId: string,
    operation: string,
    input: Record<string, unknown>,
    options?: { idempotencyKey?: string },
  ): Promise<CloudOperationResult>;
}

export function createGoogleCloudService(
  options: GoogleCloudServiceOptions = {},
): GoogleCloudService {
  const env = options.env ?? process.env;
  const now = options.now ?? (() => new Date().toISOString());
  const fetcher = options.fetcher ?? fetch;
  const google = options.google ?? getGoogleIntegrationService();
  const googleRepository = options.googleRepository ?? getGoogleRepository();
  const transport =
    options.transport ?? createFetchWorkspaceTransport({ fetcher, timeoutMs: 30_000 });
  const allowlist = projectAllowlist(options, env);
  const accountEnv = serviceAccountFromEnv(env);
  const operations: ServiceAccountTokenProvider = createServiceAccountTokenProvider({
    config: options.serviceAccount ?? accountEnv.config,
    present: accountEnv.present,
    detail: accountEnv.detail,
    fetcher,
    now: () => Date.parse(now()),
  });

  const projects = createProjectsAdapter(transport, now);
  const run = createRunAdapter(transport, now);
  const storage = createStorageAdapter(transport, now);
  const builds = createBuildsAdapter(transport, now);
  const monitoring = createMonitoringAdapter(transport);
  const logging = createLoggingAdapter(transport, now);
  const firebase = createFirebaseAdapter(transport, now);
  const firestore = createFirestoreAdapter(transport, now);
  const iam = createIamAdapter(transport, now);
  const billing = createBillingAdapter(transport, now);

  function assertProjectAllowed(value: string): string {
    const projectId = projectIdValue(value);
    if (allowlist.size > 0 && !allowlist.has(projectId)) {
      throw new WorkspaceError({
        code: 'forbidden',
        status: 403,
        message: `Project ${projectId} is outside GOOGLE_CLOUD_PROJECT_ALLOWLIST.`,
        publicMessage: 'That project is not in the owner Cloud project allowlist.',
        providerCode: 'project_not_allowed',
        serviceId: 'google-cloud',
      });
    }
    return projectId;
  }

  let allowedProjectNumbers: Promise<Set<string>> | null = null;

  function allowedProjectNumberSet(token: string): Promise<Set<string>> {
    allowedProjectNumbers ??= Promise.all(
      [...allowlist].map(async (id) => {
        const project = await projects.getProject(token, id, allowlist);
        return project.projectNumber;
      }),
    )
      .then((values) => new Set(values.filter((value): value is string => Boolean(value))))
      .catch((error: unknown) => {
        allowedProjectNumbers = null;
        throw error;
      });
    return allowedProjectNumbers;
  }

  async function assertBucketAllowed(token: string, bucket: string): Promise<CloudStorageBucket> {
    const bucketValue = bucketName(bucket);
    const metadata = await storage.getBucket(token, bucketValue);
    if (allowlist.size === 0) return metadata;
    const numbers = await allowedProjectNumberSet(token);
    if (!metadata.projectNumber || !numbers.has(metadata.projectNumber)) {
      throw new WorkspaceError({
        code: 'forbidden',
        status: 403,
        message: `Bucket ${bucketValue} does not belong to a project in GOOGLE_CLOUD_PROJECT_ALLOWLIST.`,
        publicMessage: 'That Cloud Storage bucket is outside the owner Cloud project allowlist.',
        providerCode: 'bucket_not_allowed',
        serviceId: 'google-cloud-storage',
      });
    }
    return metadata;
  }

  async function markVerified(ownerId: string, serviceId: CloudServiceId): Promise<void> {
    try {
      const connection = await googleRepository.getConnection(ownerId);
      if (!connection || connection.revokedAt) return;
      await googleRepository.saveService({
        id: crypto.randomUUID(),
        ownerId,
        connectionId: connection.id,
        serviceId,
        scopes: connection.scopes,
        status: 'connected',
        lastErrorCode: null,
        lastVerifiedAt: now(),
      });
      await googleRepository.markConnectionVerified(ownerId);
    } catch (error) {
      logger.warn('google.cloud.verify_record_failed', { serviceId, error });
    }
  }

  async function authFor(ownerId: string, serviceId: CloudServiceId): Promise<AuthContext> {
    const definition = cloudServiceById(serviceId);
    if (!definition) throw new ValidationError('Unknown Google Cloud service.');
    const status = await google.status(ownerId);
    if (!status.account.connected) {
      throw new WorkspaceError({
        code: 'conflict',
        status: 409,
        message: `${serviceId} requires a connected Google account.`,
        publicMessage: 'Connect Google Cloud OAuth in Integrations before using Cloud operations.',
        providerCode: 'google_not_connected',
        serviceId,
      });
    }
    const granted = new Set(status.account.scopes);
    const missing = definition.scopes.filter((scope) => !granted.has(scope));
    if (missing.length > 0) {
      throw new WorkspaceError({
        code: 'forbidden',
        status: 403,
        message: `${serviceId} is missing required scopes: ${missing.join(', ')}.`,
        publicMessage: `Google Cloud permission is incomplete. Reconnect ${definition.name} and grant its read scope.`,
        providerCode: 'permission_insufficient',
        serviceId,
      });
    }
    return { token: await google.accessToken(ownerId), serviceId };
  }

  async function audit(
    ownerId: string,
    operation: string,
    outcome: 'success' | 'failure' | 'denied' | 'info',
    metadata: Record<string, unknown>,
  ): Promise<void> {
    try {
      await googleRepository.recordEvent(ownerId, 'google.cloud.operation', outcome, {
        operation,
        ...metadata,
      });
    } catch (error) {
      logger.warn('google.cloud.audit_failed', { operation, error });
    }
  }

  async function emit(operation: string, payload: Record<string, unknown>): Promise<void> {
    try {
      await waterflow.publish(
        createEnvelope(WATERFLOW_TOPICS.googleCloudOperationCompleted, 'google-cloud', {
          operation,
          ...payload,
        }),
      );
    } catch (error) {
      logger.warn('google.cloud.waterflow_publish_failed', { operation, error });
    }
  }

  async function serviceStatus(ownerId: string): Promise<CloudStatus> {
    const googleStatus = await google.status(ownerId);
    const records = new Map<string, (typeof googleStatus.services)[number]>(
      googleStatus.services.map((record) => [record.id, record] as const),
    );
    const services = CLOUD_SERVICES.map((definition) => {
      const record = records.get(definition.id);
      const missing = definition.scopes.filter(
        (scope) => !googleStatus.account.scopes.includes(scope),
      );
      const scopeReady =
        googleStatus.account.connected && !googleStatus.account.revoked && missing.length === 0;
      const state: CloudConnectionState =
        !googleStatus.account.connected || googleStatus.account.revoked
          ? 'not_connected'
          : missing.length > 0
            ? 'permission_insufficient'
            : record?.connectionState === 'connected'
              ? 'connected'
              : record?.connectionState === 'expired'
                ? 'expired'
                : 'connected_unverified';
      const verified = record?.connectionState === 'connected' && Boolean(record.lastVerifiedAt);
      return {
        ...definition,
        connectionState: state,
        verified,
        verifiedAt: record?.lastVerifiedAt ?? null,
        missingScopes: missing,
        runtimeAvailability: scopeReady ? ('ready' as const) : ('blocked' as const),
        detail:
          state === 'not_connected'
            ? 'Google OAuth is not connected. Connect this service in Integrations.'
            : state === 'permission_insufficient'
              ? 'Google did not grant the required read scope.'
              : state === 'expired'
                ? 'The Google token has expired. Verify the connection to refresh it.'
                : state === 'connected'
                  ? 'A real provider call verified this Cloud service.'
                  : 'OAuth scopes are present. Verify the service with a real provider call.',
      };
    });
    const readyOperations = CLOUD_OPERATIONS.filter((operation) => {
      if (operation.credential === 'service_account') {
        return operations.status().configured;
      }
      return (
        services.find((service) => service.id === operation.serviceId)?.runtimeAvailability ===
        'ready'
      );
    });
    return {
      account: {
        connected: googleStatus.account.connected,
        email: googleStatus.account.email,
        expired: googleStatus.account.expired,
        revoked: googleStatus.account.revoked,
      },
      serviceAccount: operations.status(),
      projectAllowlist: { enforced: allowlist.size > 0, count: allowlist.size },
      services,
      readyOperations,
      checkedAt: now(),
      limitations: [
        'A project listing is not proof of service health, deployment or availability.',
        'Reads use owner OAuth. Mutations require a server-only service account with least-privilege roles.',
        'IAM and billing operations are read-only. No billing, IAM, public-access or security-rule changes are made.',
        'Cloud Monitoring and Logging return only provider-observed data; missing evidence is reported as unknown.',
        'Firestore document access is one exact path at a time. Collection scans and writes are unavailable.',
      ],
    };
  }

  async function verifyService(
    ownerId: string,
    serviceId: CloudServiceId,
    project?: string,
    target?: { region?: string; serviceName?: string },
  ): Promise<CloudVerification> {
    const ctx = await authFor(ownerId, serviceId);
    if (serviceId === 'google-cloud') {
      await projects.listProjects(ctx.token, { pageSize: 1, allowlist });
    } else if (serviceId === 'firebase') {
      await firebase.listProjects(ctx.token, { pageSize: 1 });
    } else {
      if (!project) {
        throw new ValidationError('A project ID is required to verify this Cloud service.');
      }
      const projectId = assertProjectAllowed(project);
      if (serviceId === 'google-cloud-storage') {
        await storage.listBuckets(ctx.token, { projectId, pageSize: 1 });
      } else if (serviceId === 'google-cloud-run') {
        if (!target?.region || !target.serviceName) {
          throw new ValidationError('Provide a region and service name to verify Cloud Run.');
        }
        await run.getService(ctx.token, {
          projectId,
          region: regionValue(target.region),
          serviceName: serviceName(target.serviceName),
        });
      } else if (serviceId === 'google-cloud-build') {
        await builds.listBuilds(ctx.token, { projectId, pageSize: 1 });
      } else if (serviceId === 'google-cloud-monitoring') {
        await monitoring.listAlertPolicies(ctx.token, projectId);
      } else if (serviceId === 'google-cloud-logging') {
        await logging.search(ctx.token, { projectId, filter: 'severity>=ERROR', pageSize: 1 });
      } else if (serviceId === 'google-cloud-billing') {
        await billing.billingInfo(ctx.token, projectId);
      } else if (serviceId === 'firestore') {
        await firestore.listDatabases(ctx.token, projectId);
      }
    }
    await markVerified(ownerId, serviceId);
    return {
      serviceId,
      verified: true,
      detail: 'A real Google provider call confirmed access for this Cloud service.',
      checkedAt: now(),
    };
  }

  async function resultForRead(
    ownerId: string,
    operation: string,
    serviceId: CloudServiceId,
    detail: string,
    output: Record<string, unknown>,
    resourceId: string | null = null,
    resourceUrl: string | null = null,
  ): Promise<CloudOperationResult> {
    await markVerified(ownerId, serviceId);
    await audit(ownerId, operation, 'success', { serviceId, resourceId });
    await emit(operation, { serviceId, status: 'completed', resourceId });
    return {
      status: 'completed',
      operation,
      serviceId,
      mutating: false,
      verified: true,
      resourceId,
      resourceUrl,
      detail,
      output,
    };
  }

  async function deploymentResult(
    ownerId: string,
    operation: string,
    service: CloudRunService,
    previousRevision: string | null,
  ): Promise<CloudOperationResult> {
    const ready = service.conditions.find(
      (condition) => condition.type === 'Ready' && condition.status === 'CONDITION_SUCCEEDED',
    );
    const verified = Boolean(ready && service.latestReadyRevision);
    await audit(ownerId, operation, 'success', {
      serviceId: 'google-cloud-run',
      projectId: service.projectId,
      serviceName: service.name,
      revision: service.latestReadyRevision,
      verified,
    });
    await emit(operation, {
      serviceId: 'google-cloud-run',
      projectId: service.projectId,
      serviceName: service.name,
      revision: service.latestReadyRevision,
      verified,
    });
    return {
      status: 'completed',
      operation,
      serviceId: 'google-cloud-run',
      mutating: true,
      verified,
      resourceId: service.name,
      resourceUrl: service.url,
      detail: verified
        ? `Cloud Run reported ${service.name} with a ready revision ${service.latestReadyRevision}.`
        : `Cloud Run accepted the request for ${service.name}, but readiness is not yet verified.`,
      output: {
        service,
        previousRevision,
        readinessObserved: verified,
      },
    };
  }

  async function unverifiedMutation(
    ownerId: string,
    operation: string,
    serviceId: CloudServiceId,
    resourceId: string | null,
    resourceUrl: string | null,
    detail: string,
    output: Record<string, unknown>,
  ): Promise<CloudOperationResult> {
    await audit(ownerId, operation, 'failure', { serviceId, resourceId, verified: false });
    await emit(operation, { serviceId, resourceId, verified: false });
    return {
      status: 'completed',
      operation,
      serviceId,
      mutating: true,
      verified: false,
      resourceId,
      resourceUrl,
      detail,
      output,
    };
  }

  async function execute(
    ownerId: string,
    operation: string,
    input: Record<string, unknown>,
    optionsValue: { idempotencyKey?: string } = {},
  ): Promise<CloudOperationResult> {
    const definition = cloudOperation(operation);
    if (!definition) throw new ValidationError(`Unknown Cloud operation: ${operation}`);
    if (definition.mutating) {
      await audit(ownerId, operation, 'info', {
        mutating: true,
        idempotencyKey: optionsValue.idempotencyKey ?? null,
      });
    }

    switch (operation) {
      case 'google.cloud.projects.list': {
        const list = await service.listProjects(ownerId, {
          pageSize: input.pageSize as number | undefined,
          pageToken: input.pageToken as string | undefined,
        });
        return resultForRead(
          ownerId,
          operation,
          'google-cloud',
          `Found ${list.items.length} accessible project(s).`,
          { ...list },
        );
      }
      case 'google.cloud.projects.inspect': {
        const inspection = await service.inspectProject(ownerId, str(input.projectId, 'projectId'));
        return resultForRead(
          ownerId,
          operation,
          'google-cloud',
          `Inspected ${inspection.project.projectId}.`,
          { ...inspection },
          inspection.project.projectId,
        );
      }
      case 'google.cloud.resources.inspect': {
        const inspection = await service.inspectResources(
          ownerId,
          str(input.projectId, 'projectId'),
          optionalStr(input.region) ?? undefined,
        );
        return resultForRead(
          ownerId,
          operation,
          'google-cloud',
          `Observed ${inspection.resources.length} resource record(s).`,
          { ...inspection },
          inspection.projectId,
        );
      }
      case 'google.cloud.run.inspect': {
        const project = str(input.projectId, 'projectId');
        if (optionalStr(input.serviceName)) {
          const runService = await service.getRunService(ownerId, {
            projectId: project,
            region: regionValue(input.region),
            serviceName: serviceName(input.serviceName),
          });
          return resultForRead(
            ownerId,
            operation,
            'google-cloud-run',
            `Inspected Cloud Run service ${runService.name}.`,
            { service: runService },
            runService.name,
            runService.url,
          );
        }
        const list = await service.listRunServices(ownerId, {
          projectId: project,
          region: regionValue(input.region),
          pageSize: input.pageSize as number | undefined,
          pageToken: input.pageToken as string | undefined,
        });
        return resultForRead(
          ownerId,
          operation,
          'google-cloud-run',
          `Observed ${list.items.length} Cloud Run service(s).`,
          { ...list },
        );
      }
      case 'google.cloud.storage.list': {
        if (optionalStr(input.bucket)) {
          const list = await service.listObjects(ownerId, {
            bucket: bucketName(input.bucket),
            prefix: optionalStr(input.prefix) ?? undefined,
            pageSize: input.pageSize as number | undefined,
            pageToken: input.pageToken as string | undefined,
          });
          return resultForRead(
            ownerId,
            operation,
            'google-cloud-storage',
            `Observed ${list.items.length} object(s).`,
            { ...list },
          );
        }
        const list = await service.listBuckets(ownerId, {
          projectId: str(input.projectId, 'projectId'),
          pageSize: input.pageSize as number | undefined,
          pageToken: input.pageToken as string | undefined,
        });
        return resultForRead(
          ownerId,
          operation,
          'google-cloud-storage',
          `Observed ${list.items.length} bucket(s).`,
          { ...list },
        );
      }
      case 'google.cloud.storage.inspect': {
        if (optionalStr(input.objectName)) {
          const object = await service.getObject(
            ownerId,
            bucketName(input.bucket),
            objectName(input.objectName),
          );
          return resultForRead(
            ownerId,
            operation,
            'google-cloud-storage',
            `Inspected object ${object.name}.`,
            { object },
            object.name,
          );
        }
        const bucket = await service.getBucket(ownerId, bucketName(input.bucket));
        return resultForRead(
          ownerId,
          operation,
          'google-cloud-storage',
          `Inspected bucket ${bucket.name}.`,
          { bucket },
          bucket.name,
        );
      }
      case 'google.cloud.storage.download': {
        const download = await service.downloadObject(
          ownerId,
          bucketName(input.bucket),
          objectName(input.objectName),
        );
        return resultForRead(
          ownerId,
          operation,
          'google-cloud-storage',
          `Downloaded ${download.size} byte(s) with sha256 ${download.sha256}.`,
          {
            bucket: download.bucket,
            name: download.name,
            contentType: download.contentType,
            size: download.size,
            sha256: download.sha256,
          },
          download.name,
        );
      }
      case 'google.cloud.builds.list': {
        const list = await service.listBuilds(ownerId, {
          projectId: str(input.projectId, 'projectId'),
          pageSize: input.pageSize as number | undefined,
          pageToken: input.pageToken as string | undefined,
        });
        return resultForRead(
          ownerId,
          operation,
          'google-cloud-build',
          `Observed ${list.items.length} build(s).`,
          { ...list },
        );
      }
      case 'google.cloud.builds.inspect': {
        const inspection = await service.inspectBuild(ownerId, {
          projectId: str(input.projectId, 'projectId'),
          buildId: resourceName(input.buildId, 'buildId'),
        });
        return resultForRead(
          ownerId,
          operation,
          'google-cloud-build',
          `Inspected build ${inspection.build.id}.`,
          { ...inspection },
          inspection.build.id,
          inspection.build.logUrl,
        );
      }
      case 'google.cloud.monitoring.query': {
        const metrics = await service.queryMonitoring(ownerId, {
          projectId: str(input.projectId, 'projectId'),
          filter: optionalStr(input.filter) ?? undefined,
          startTime: optionalStr(input.startTime) ?? undefined,
          endTime: optionalStr(input.endTime) ?? undefined,
          includeDescriptors: input.includeDescriptors === true,
        });
        return resultForRead(
          ownerId,
          operation,
          'google-cloud-monitoring',
          `Observed ${metrics.series.length} metric series and ${metrics.alertPolicies.length} alert policies.`,
          { ...metrics },
        );
      }
      case 'google.cloud.logging.search': {
        const logs = await service.searchLogs(ownerId, {
          projectId: str(input.projectId, 'projectId'),
          filter: optionalStr(input.filter) ?? undefined,
          severity: optionalStr(input.severity) ?? undefined,
          startTime: optionalStr(input.startTime) ?? undefined,
          endTime: optionalStr(input.endTime) ?? undefined,
          pageSize: input.pageSize as number | undefined,
          pageToken: optionalStr(input.pageToken) ?? undefined,
        });
        return resultForRead(
          ownerId,
          operation,
          'google-cloud-logging',
          `Returned ${logs.entries.length} redacted log entr${logs.entries.length === 1 ? 'y' : 'ies'}.`,
          { ...logs },
        );
      }
      case 'google.firebase.projects.list': {
        const list = await service.listFirebaseProjects(ownerId, {
          pageSize: input.pageSize as number | undefined,
          pageToken: input.pageToken as string | undefined,
        });
        return resultForRead(
          ownerId,
          operation,
          'firebase',
          `Observed ${list.items.length} Firebase project(s).`,
          { ...list },
        );
      }
      case 'google.firebase.projects.inspect': {
        const inspection = await service.inspectFirebase(
          ownerId,
          str(input.projectId, 'projectId'),
        );
        return resultForRead(
          ownerId,
          operation,
          'firebase',
          `Inspected Firebase project ${inspection.project.projectId}.`,
          { ...inspection },
          inspection.project.projectId,
        );
      }
      case 'google.firebase.hosting.inspect': {
        const inspection = await service.inspectHosting(ownerId, str(input.projectId, 'projectId'));
        return resultForRead(
          ownerId,
          operation,
          'firebase',
          `Observed ${inspection.sites.length} Hosting site(s).`,
          { ...inspection },
          inspection.projectId,
        );
      }
      case 'google.firebase.firestore.inspect': {
        const inspection = await service.inspectFirestore(ownerId, {
          projectId: str(input.projectId, 'projectId'),
          databaseId: optionalStr(input.databaseId) ?? undefined,
        });
        return resultForRead(
          ownerId,
          operation,
          'firestore',
          `Observed ${inspection.databases.length} Firestore database(s).`,
          { ...inspection },
        );
      }
      case 'google.firebase.firestore.document.read': {
        const document = await service.readFirestoreDocument(ownerId, {
          projectId: str(input.projectId, 'projectId'),
          databaseId: optionalStr(input.databaseId) ?? undefined,
          documentPath: firestoreDocumentPath(input.documentPath),
        });
        return resultForRead(
          ownerId,
          operation,
          'firestore',
          `Read Firestore document ${document.path}.`,
          { document },
          document.path,
        );
      }
      case 'google.cloud.iam.inspect': {
        const inspection = await service.inspectIam(ownerId, str(input.projectId, 'projectId'));
        return resultForRead(
          ownerId,
          operation,
          'google-cloud',
          `Observed ${inspection.bindings.length} IAM binding(s) and ${inspection.findings.length} finding(s).`,
          { ...inspection },
        );
      }
      case 'google.cloud.billing.summary': {
        const summary = await service.billingSummary(ownerId, str(input.projectId, 'projectId'));
        return resultForRead(
          ownerId,
          operation,
          'google-cloud-billing',
          'Read billing association metadata; no cost summary was invented.',
          { ...summary },
        );
      }
      case 'google.cloud.incident.deployment': {
        const investigation = await service.investigateDeployment(ownerId, {
          projectId: str(input.projectId, 'projectId'),
          buildId: optionalStr(input.buildId) ?? undefined,
          region: optionalStr(input.region) ?? undefined,
          serviceName: optionalStr(input.serviceName) ?? undefined,
        });
        return resultForRead(
          ownerId,
          operation,
          'google-cloud-run',
          'Built an evidence-linked deployment investigation.',
          { ...investigation },
          investigation.projectId,
        );
      }
      case 'google.cloud.incident.service': {
        const investigation = await service.investigateService(ownerId, {
          projectId: str(input.projectId, 'projectId'),
          region: regionValue(input.region),
          serviceName: serviceName(input.serviceName),
          windowMinutes: input.windowMinutes as number | undefined,
        });
        return resultForRead(
          ownerId,
          operation,
          'google-cloud-run',
          'Built an evidence-linked service investigation.',
          { ...investigation },
          investigation.projectId,
        );
      }
      case 'google.cloud.incident.firebase': {
        const investigation = await service.investigateFirebase(ownerId, {
          projectId: str(input.projectId, 'projectId'),
          siteId: optionalStr(input.siteId) ?? undefined,
        });
        return resultForRead(
          ownerId,
          operation,
          'firebase',
          'Built an evidence-linked Firebase investigation.',
          { ...investigation },
          investigation.projectId,
        );
      }
      case 'google.cloud.run.deploy': {
        return service.deployRun(ownerId, {
          projectId: str(input.projectId, 'projectId'),
          region: regionValue(input.region),
          serviceName: serviceName(input.serviceName),
          image: imageRef(input.image),
          environment: Array.isArray(input.environment)
            ? input.environment.map((entry) => {
                const value = entry as Record<string, unknown>;
                return {
                  name: str(value.name, 'environment.name'),
                  secret: str(value.secret, 'environment.secret'),
                  version: optionalStr(value.version) ?? undefined,
                };
              })
            : undefined,
          cpu: optionalStr(input.cpu) ?? undefined,
          memory: optionalStr(input.memory) ?? undefined,
          minInstances: numberInRange(input.minInstances, 'minInstances', 0, 100),
          maxInstances: numberInRange(input.maxInstances, 'maxInstances', 0, 1_000),
          concurrency: numberInRange(input.concurrency, 'concurrency', 1, 1_000),
          timeoutSeconds: numberInRange(input.timeoutSeconds, 'timeoutSeconds', 1, 900),
        });
      }
      case 'google.cloud.run.rollback': {
        return service.rollbackRun(ownerId, {
          projectId: str(input.projectId, 'projectId'),
          region: regionValue(input.region),
          serviceName: serviceName(input.serviceName),
          revision: resourceName(input.revision, 'revision'),
        });
      }
      case 'google.cloud.storage.upload': {
        return service.uploadObject(ownerId, {
          bucket: bucketName(input.bucket),
          objectName: objectName(input.objectName),
          contentType: safeMime(input.contentType),
          contentBase64: str(input.contentBase64, 'contentBase64'),
        });
      }
      case 'google.cloud.storage.folder.create': {
        return service.createFolder(ownerId, {
          bucket: bucketName(input.bucket),
          prefix: objectName(input.prefix, 'prefix'),
        });
      }
      case 'google.cloud.storage.delete': {
        return service.deleteObject(ownerId, {
          bucket: bucketName(input.bucket),
          objectName: objectName(input.objectName),
        });
      }
      case 'google.cloud.builds.create': {
        const source = input.source as Record<string, unknown> | undefined;
        if (!source) throw new ValidationError('source is required.');
        const storageSource = source.storage as Record<string, unknown> | undefined;
        const repoSource = source.repo as Record<string, unknown> | undefined;
        return service.createBuild(ownerId, {
          projectId: str(input.projectId, 'projectId'),
          source: storageSource
            ? {
                storage: {
                  bucket: bucketName(storageSource.bucket),
                  object: objectName(storageSource.object, 'source.storage.object'),
                  generation: optionalStr(storageSource.generation) ?? undefined,
                },
              }
            : {
                repo: {
                  repoName: str(repoSource?.repoName, 'source.repo.repoName'),
                  branchName: optionalStr(repoSource?.branchName) ?? undefined,
                  tagName: optionalStr(repoSource?.tagName) ?? undefined,
                  commitSha: optionalStr(repoSource?.commitSha) ?? undefined,
                },
              },
          steps: (Array.isArray(input.steps) ? input.steps : []).map((entry) => {
            const value = entry as Record<string, unknown>;
            return {
              name: str(value.name, 'steps.name'),
              args: Array.isArray(value.args)
                ? value.args.map((arg) => str(arg, 'steps.args'))
                : undefined,
            };
          }),
          images: Array.isArray(input.images)
            ? input.images.map((image) => str(image, 'images'))
            : undefined,
          substitutions:
            input.substitutions && typeof input.substitutions === 'object'
              ? Object.fromEntries(
                  Object.entries(input.substitutions as Record<string, unknown>).map(
                    ([key, value]) => [key, str(value, `substitutions.${key}`)],
                  ),
                )
              : undefined,
          timeoutSeconds: numberInRange(input.timeoutSeconds, 'timeoutSeconds', 1, 3_600),
        });
      }
      default:
        throw new ValidationError(`Unsupported Cloud operation: ${operation}`);
    }
  }

  async function checkHostingUrl(url: string): Promise<{
    checked: boolean;
    url: string | null;
    status: number | null;
    reachable: boolean | null;
    detail: string;
  }> {
    let parsed: URL;
    try {
      parsed = new URL(url);
    } catch {
      return {
        checked: false,
        url: null,
        status: null,
        reachable: null,
        detail: 'The Hosting site did not expose a valid URL.',
      };
    }
    const safeHost =
      parsed.protocol === 'https:' &&
      (parsed.hostname.endsWith('.web.app') || parsed.hostname.endsWith('.firebaseapp.com'));
    if (!safeHost) {
      return {
        checked: false,
        url: `${parsed.protocol}//${parsed.hostname}`,
        status: null,
        reachable: null,
        detail: 'A E does not probe custom or non-Firebase Hosting domains automatically.',
      };
    }
    try {
      const response = await fetcher(`${parsed.protocol}//${parsed.host}`, {
        method: 'HEAD',
        redirect: 'manual',
        signal: AbortSignal.timeout(8_000),
      });
      return {
        checked: true,
        url: `${parsed.protocol}//${parsed.host}`,
        status: response.status,
        reachable: response.status < 500,
        detail: `The Hosting endpoint returned HTTP ${response.status}. This is not proof of application health.`,
      };
    } catch {
      return {
        checked: true,
        url: `${parsed.protocol}//${parsed.host}`,
        status: null,
        reachable: false,
        detail: 'The Hosting endpoint could not be reached from this server.',
      };
    }
  }

  const service: GoogleCloudService = {
    status: serviceStatus,
    verify: verifyService,
    async verifyOperations(ownerId) {
      const token = await operations.accessToken();
      await projects.listProjects(token, { pageSize: 1, allowlist });
      await audit(ownerId, 'google.cloud.operations.verify', 'success', {
        credential: 'service_account',
      });
      return {
        serviceId: 'google-cloud',
        verified: true,
        detail: 'The operations service account authenticated and listed accessible projects.',
        checkedAt: now(),
      };
    },
    async listProjects(ownerId, input = {}) {
      const ctx = await authFor(ownerId, 'google-cloud');
      const list = await projects.listProjects(ctx.token, {
        pageSize: pageSize(input.pageSize, 25),
        pageToken: input.pageToken,
        allowlist,
      });
      await markVerified(ownerId, 'google-cloud');
      return {
        ...list,
        items: list.items.filter((project) => project.allowedByPolicy),
        sourceApi: 'Cloud Resource Manager API v1',
      };
    },
    async inspectProject(ownerId, projectIdValueInput) {
      const projectId = assertProjectAllowed(projectIdValueInput);
      const ctx = await authFor(ownerId, 'google-cloud');
      const project = await projects.getProject(ctx.token, projectId, allowlist);
      const sources = ['Cloud Resource Manager API v1'];
      const unavailable: string[] = [];
      let enabledApis = null as CloudProjectInspection['enabledApis'];
      try {
        const apis = await projects.listEnabledApis(ctx.token, projectId, { pageSize: 100 });
        enabledApis = apis.items;
        sources.push(apis.sourceApi);
      } catch {
        unavailable.push('Enabled API list');
      }
      let billingAssociation = null;
      try {
        const billingCtx = await authFor(ownerId, 'google-cloud-billing');
        billingAssociation = await billing.billingInfo(billingCtx.token, projectId);
        sources.push(billingAssociation.sourceApi);
        await markVerified(ownerId, 'google-cloud-billing');
      } catch {
        unavailable.push('Billing association');
      }
      await markVerified(ownerId, 'google-cloud');
      return { project, enabledApis, billing: billingAssociation, sources, unavailable };
    },
    async inspectResources(ownerId, projectIdValueInput, regionValueInput) {
      const projectId = assertProjectAllowed(projectIdValueInput);
      const requestedRegion = regionValueInput ? regionValue(regionValueInput) : null;
      const resources: CloudResourceRecord[] = [];
      const sources: string[] = [];
      const unavailable: string[] = [];
      const observedAt = now();
      try {
        if (!requestedRegion) {
          unavailable.push('Cloud Run: a region is required; A E did not assume one.');
        } else {
          const list = await service.listRunServices(ownerId, {
            projectId,
            region: requestedRegion,
            pageSize: 100,
          });
          sources.push(list.sourceApi);
          for (const item of list.items) {
            const ready = item.conditions.find((condition) => condition.type === 'Ready');
            resources.push({
              projectId,
              resourceType: 'cloud_run_service',
              resourceId: item.name,
              region: item.region,
              providerState: ready?.status ?? 'UNKNOWN',
              lastObservedAt: item.observedAt,
              verification: 'verified',
              sourceApi: item.sourceApi,
              detail: item.url,
            });
          }
        }
      } catch (error) {
        unavailable.push(`Cloud Run: ${detailFor(error)}`);
      }
      try {
        const list = await service.listBuckets(ownerId, { projectId, pageSize: 100 });
        sources.push(list.sourceApi);
        for (const bucket of list.items) {
          resources.push({
            projectId,
            resourceType: 'cloud_storage_bucket',
            resourceId: bucket.name,
            region: bucket.location,
            providerState: 'OBSERVED',
            lastObservedAt: bucket.observedAt,
            verification: 'verified',
            sourceApi: bucket.sourceApi,
            detail: bucket.storageClass,
          });
        }
      } catch (error) {
        unavailable.push(`Cloud Storage: ${detailFor(error)}`);
      }
      try {
        const list = await service.listBuilds(ownerId, { projectId, pageSize: 50 });
        sources.push(list.sourceApi);
        for (const build of list.items) {
          resources.push({
            projectId,
            resourceType: 'cloud_build',
            resourceId: build.id,
            region: null,
            providerState: build.status,
            lastObservedAt: build.observedAt,
            verification: 'verified',
            sourceApi: build.sourceApi,
            detail: build.source,
          });
        }
      } catch (error) {
        unavailable.push(`Cloud Build: ${detailFor(error)}`);
      }
      try {
        const project = await firebase.getProject(
          (await authFor(ownerId, 'firebase')).token,
          projectId,
        );
        resources.push({
          projectId,
          resourceType: 'firebase_project',
          resourceId: project.projectId,
          region: null,
          providerState: project.state,
          lastObservedAt: project.observedAt,
          verification: 'verified',
          sourceApi: project.sourceApi,
          detail: project.displayName,
        });
        sources.push(project.sourceApi);
      } catch (error) {
        unavailable.push(`Firebase: ${detailFor(error)}`);
      }
      return { projectId, resources, sources: [...new Set(sources)], unavailable, observedAt };
    },
    async listRunServices(ownerId, input) {
      const projectId = assertProjectAllowed(input.projectId);
      const region = regionValue(input.region);
      const ctx = await authFor(ownerId, 'google-cloud-run');
      const list = await run.listServices(ctx.token, {
        projectId,
        region,
        pageSize: pageSize(input.pageSize, 25),
        pageToken: input.pageToken,
      });
      await markVerified(ownerId, 'google-cloud-run');
      return list;
    },
    async getRunService(ownerId, input) {
      const projectId = assertProjectAllowed(input.projectId);
      const ctx = await authFor(ownerId, 'google-cloud-run');
      const result = await run.getService(ctx.token, {
        projectId,
        region: regionValue(input.region),
        serviceName: serviceName(input.serviceName),
      });
      await markVerified(ownerId, 'google-cloud-run');
      return result;
    },
    async listRunRevisions(ownerId, input) {
      const projectId = assertProjectAllowed(input.projectId);
      const ctx = await authFor(ownerId, 'google-cloud-run');
      const list = await run.listRevisions(ctx.token, {
        projectId,
        region: regionValue(input.region),
        ...(input.serviceName ? { serviceName: serviceName(input.serviceName) } : {}),
        pageSize: pageSize(input.pageSize, 25),
        pageToken: input.pageToken,
      });
      await markVerified(ownerId, 'google-cloud-run');
      return list;
    },
    async deployRun(ownerId, input) {
      const projectId = assertProjectAllowed(input.projectId);
      const token = await operations.accessToken();
      const deployed = await run.deploy(token, {
        ...input,
        projectId,
        region: regionValue(input.region),
        serviceName: serviceName(input.serviceName),
        image: imageRef(input.image),
      });
      let reread;
      try {
        reread = await run.getService(token, {
          projectId,
          region: deployed.region,
          serviceName: deployed.name,
        });
      } catch (error) {
        return unverifiedMutation(
          ownerId,
          'google.cloud.run.deploy',
          'google-cloud-run',
          deployed.name,
          deployed.url,
          `Cloud Run accepted the deployment request for ${deployed.name}, but the readiness read-back failed: ${detailFor(error)}`,
          { deployed, readinessObserved: false },
        );
      }
      return deploymentResult(ownerId, 'google.cloud.run.deploy', reread, null);
    },
    async rollbackRun(ownerId, input) {
      const projectId = assertProjectAllowed(input.projectId);
      const token = await operations.accessToken();
      const serviceValue = await run.getService(token, {
        projectId,
        region: regionValue(input.region),
        serviceName: serviceName(input.serviceName),
      });
      const revision = resourceName(input.revision, 'revision');
      await run.rollback(token, {
        projectId,
        region: serviceValue.region,
        serviceName: serviceValue.name,
        revision,
      });
      let reread;
      try {
        reread = await run.getService(token, {
          projectId,
          region: serviceValue.region,
          serviceName: serviceValue.name,
        });
      } catch (error) {
        return unverifiedMutation(
          ownerId,
          'google.cloud.run.rollback',
          'google-cloud-run',
          serviceValue.name,
          serviceValue.url,
          `Cloud Run accepted the rollback to ${revision}, but the traffic read-back failed: ${detailFor(error)}`,
          { revision, previousTraffic: serviceValue.traffic, readinessObserved: false },
        );
      }
      const traffic = reread.traffic.find((entry) => entry.revision === revision);
      const verified = traffic?.percent === 100;
      await audit(ownerId, 'google.cloud.run.rollback', verified ? 'success' : 'failure', {
        serviceId: 'google-cloud-run',
        projectId,
        serviceName: reread.name,
        revision,
        verified,
      });
      await emit('google.cloud.run.rollback', {
        serviceId: 'google-cloud-run',
        projectId,
        serviceName: reread.name,
        revision,
        verified,
      });
      return {
        status: 'completed',
        operation: 'google.cloud.run.rollback',
        serviceId: 'google-cloud-run',
        mutating: true,
        verified,
        resourceId: reread.name,
        resourceUrl: reread.url,
        detail: verified
          ? `Cloud Run read-back shows ${revision} at 100% of traffic.`
          : 'Cloud Run accepted the rollback, but the traffic read-back did not confirm 100%.',
        output: { service: reread, revision, previousTraffic: serviceValue.traffic },
      };
    },
    async listBuckets(ownerId, input) {
      const projectId = assertProjectAllowed(input.projectId);
      const ctx = await authFor(ownerId, 'google-cloud-storage');
      const list = await storage.listBuckets(ctx.token, {
        projectId,
        pageSize: pageSize(input.pageSize, 25),
        pageToken: input.pageToken,
      });
      await markVerified(ownerId, 'google-cloud-storage');
      return list;
    },
    async getBucket(ownerId, bucket) {
      const ctx = await authFor(ownerId, 'google-cloud-storage');
      const result = await assertBucketAllowed(ctx.token, bucket);
      await markVerified(ownerId, 'google-cloud-storage');
      return result;
    },
    async listObjects(ownerId, input) {
      const ctx = await authFor(ownerId, 'google-cloud-storage');
      const bucket = bucketName(input.bucket);
      await assertBucketAllowed(ctx.token, bucket);
      const list = await storage.listObjects(ctx.token, {
        bucket,
        prefix: input.prefix ? objectName(input.prefix, 'prefix') : undefined,
        pageSize: pageSize(input.pageSize, 50),
        pageToken: input.pageToken,
      });
      await markVerified(ownerId, 'google-cloud-storage');
      return list;
    },
    async getObject(ownerId, bucket, name) {
      const ctx = await authFor(ownerId, 'google-cloud-storage');
      const bucketValue = bucketName(bucket);
      await assertBucketAllowed(ctx.token, bucketValue);
      const result = await storage.getObject(ctx.token, bucketValue, objectName(name));
      await markVerified(ownerId, 'google-cloud-storage');
      return result;
    },
    async downloadObject(ownerId, bucket, name) {
      const ctx = await authFor(ownerId, 'google-cloud-storage');
      const bucketValue = bucketName(bucket);
      await assertBucketAllowed(ctx.token, bucketValue);
      const result = await storage.downloadObject(ctx.token, {
        bucket: bucketValue,
        name: objectName(name),
        maxBytes: MAX_DOWNLOAD_BYTES,
      });
      await audit(ownerId, 'google.cloud.storage.download', 'success', {
        serviceId: 'google-cloud-storage',
        bucket: result.bucket,
        size: result.size,
        sha256: result.sha256,
      });
      return result;
    },
    async uploadObject(ownerId, input) {
      const token = await operations.accessToken();
      const bytes = safeBase64(input.contentBase64);
      const bucket = bucketName(input.bucket);
      await assertBucketAllowed(token, bucket);
      const name = objectName(input.objectName);
      const contentType = safeMime(input.contentType);
      const uploaded = await storage.uploadObject(token, {
        bucket,
        name,
        contentType,
        bytes,
      });
      let reread;
      try {
        reread = await storage.getObject(token, bucket, name);
      } catch (error) {
        return unverifiedMutation(
          ownerId,
          'google.cloud.storage.upload',
          'google-cloud-storage',
          name,
          null,
          `Cloud Storage accepted the upload of ${name}, but the object read-back failed: ${detailFor(error)}`,
          { bucket, objectName: name, size: bytes.byteLength, contentType },
        );
      }
      const verified = reread.name === name && reread.size === bytes.byteLength;
      await audit(ownerId, 'google.cloud.storage.upload', verified ? 'success' : 'failure', {
        serviceId: 'google-cloud-storage',
        bucket,
        objectName: name,
        size: bytes.byteLength,
        contentType,
        verified,
      });
      await emit('google.cloud.storage.upload', {
        serviceId: 'google-cloud-storage',
        bucket,
        name,
        verified,
      });
      return {
        status: 'completed',
        operation: 'google.cloud.storage.upload',
        serviceId: 'google-cloud-storage',
        mutating: true,
        verified,
        resourceId: name,
        resourceUrl: null,
        detail: verified
          ? `Cloud Storage read-back confirmed ${name} at ${bytes.byteLength} bytes.`
          : 'Cloud Storage accepted the upload, but the read-back did not confirm the object.',
        output: { object: reread, uploaded: uploaded.name },
      };
    },
    async createFolder(ownerId, input) {
      const token = await operations.accessToken();
      const bucket = bucketName(input.bucket);
      await assertBucketAllowed(token, bucket);
      const prefix = objectName(input.prefix, 'prefix').replace(/\/+$/, '');
      const name = `${prefix}/`;
      await storage.createFolder(token, { bucket, prefix });
      let reread;
      try {
        reread = await storage.getObject(token, bucket, name);
      } catch (error) {
        return unverifiedMutation(
          ownerId,
          'google.cloud.storage.folder.create',
          'google-cloud-storage',
          name,
          null,
          `Cloud Storage accepted the folder marker ${name}, but the read-back failed: ${detailFor(error)}`,
          { bucket, objectName: name },
        );
      }
      const verified = reread.name === name;
      await audit(ownerId, 'google.cloud.storage.folder.create', verified ? 'success' : 'failure', {
        serviceId: 'google-cloud-storage',
        bucket,
        objectName: name,
        verified,
      });
      await emit('google.cloud.storage.folder.create', {
        serviceId: 'google-cloud-storage',
        bucket,
        name,
        verified,
      });
      return {
        status: 'completed',
        operation: 'google.cloud.storage.folder.create',
        serviceId: 'google-cloud-storage',
        mutating: true,
        verified,
        resourceId: name,
        resourceUrl: null,
        detail: verified
          ? `Created folder marker ${name}.`
          : 'The folder marker could not be verified.',
        output: { object: reread },
      };
    },
    async deleteObject(ownerId, input) {
      const token = await operations.accessToken();
      const bucket = bucketName(input.bucket);
      await assertBucketAllowed(token, bucket);
      const name = objectName(input.objectName);
      const deletion = await storage.deleteObject(token, { bucket, name });
      await audit(
        ownerId,
        'google.cloud.storage.delete',
        deletion.verified ? 'success' : 'failure',
        {
          serviceId: 'google-cloud-storage',
          bucket,
          objectName: name,
          verified: deletion.verified,
        },
      );
      await emit('google.cloud.storage.delete', {
        serviceId: 'google-cloud-storage',
        bucket,
        name,
        verified: deletion.verified,
      });
      return {
        status: 'completed',
        operation: 'google.cloud.storage.delete',
        serviceId: 'google-cloud-storage',
        mutating: true,
        verified: deletion.verified,
        resourceId: name,
        resourceUrl: null,
        detail: deletion.verified
          ? `Cloud Storage read-back confirms ${name} is absent.`
          : 'Cloud Storage accepted the delete, but absence was not verified.',
        output: { bucket, objectName: name },
      };
    },
    async listBuilds(ownerId, input) {
      const projectId = assertProjectAllowed(input.projectId);
      const ctx = await authFor(ownerId, 'google-cloud-build');
      const list = await builds.listBuilds(ctx.token, {
        projectId,
        pageSize: pageSize(input.pageSize, 25),
        pageToken: input.pageToken,
      });
      await markVerified(ownerId, 'google-cloud-build');
      return list;
    },
    async inspectBuild(ownerId, input) {
      const projectId = assertProjectAllowed(input.projectId);
      const ctx = await authFor(ownerId, 'google-cloud-build');
      const build = await builds.getBuild(
        ctx.token,
        projectId,
        resourceName(input.buildId, 'buildId'),
      );
      await markVerified(ownerId, 'google-cloud-build');
      let logs: CloudLogSearchResult | null = null;
      let logsUnavailable: string | null = null;
      try {
        const loggingCtx = await authFor(ownerId, 'google-cloud-logging');
        logs = await logging.search(loggingCtx.token, {
          projectId,
          filter: `resource.type="build" AND labels.build_id="${build.id}"`,
          pageSize: 50,
        });
        await markVerified(ownerId, 'google-cloud-logging');
      } catch (error) {
        logsUnavailable = detailFor(error);
      }
      return { build, logs, logsUnavailable };
    },
    async createBuild(ownerId, input) {
      const projectId = assertProjectAllowed(input.projectId);
      const token = await operations.accessToken();
      if (!input.steps.length || input.steps.length > 10) {
        throw new ValidationError('A build requires between 1 and 10 steps.');
      }
      for (const [key, value] of Object.entries(input.substitutions ?? {})) {
        if (/(SECRET|TOKEN|PASSWORD|KEY|CREDENTIAL)/i.test(key) || value.length > 2_000) {
          throw new ValidationError('Secret-looking build substitutions are not accepted.');
        }
      }
      const created = await builds.createBuild(token, input);
      let reread;
      try {
        reread = await builds.getBuild(token, projectId, created.id);
      } catch (error) {
        return unverifiedMutation(
          ownerId,
          'google.cloud.builds.create',
          'google-cloud-build',
          created.id,
          created.logUrl,
          `Cloud Build accepted build ${created.id}, but the read-back failed: ${detailFor(error)}`,
          { created, buildObserved: false },
        );
      }
      const verified = reread.id === created.id;
      await audit(ownerId, 'google.cloud.builds.create', verified ? 'success' : 'failure', {
        serviceId: 'google-cloud-build',
        projectId,
        buildId: created.id,
        verified,
      });
      await emit('google.cloud.builds.create', {
        serviceId: 'google-cloud-build',
        projectId,
        buildId: created.id,
        verified,
      });
      return {
        status: 'completed',
        operation: 'google.cloud.builds.create',
        serviceId: 'google-cloud-build',
        mutating: true,
        verified,
        resourceId: created.id,
        resourceUrl: created.logUrl,
        detail: verified
          ? `Cloud Build accepted build ${created.id} with status ${reread.status}. A build is not a deployment.`
          : 'Cloud Build did not return a verifiable build.',
        output: { build: reread },
      };
    },
    async queryMonitoring(ownerId, input) {
      const projectId = assertProjectAllowed(input.projectId);
      const ctx = await authFor(ownerId, 'google-cloud-monitoring');
      const end = input.endTime ? isoTime(input.endTime, 'endTime') : now();
      const start = input.startTime
        ? isoTime(input.startTime, 'startTime')
        : new Date(Date.parse(end) - 60 * 60 * 1_000).toISOString();
      if (
        Date.parse(end) - Date.parse(start) > MAX_LOG_RANGE_MS ||
        Date.parse(end) < Date.parse(start)
      ) {
        throw new ValidationError('The monitoring window must be between 0 and 24 hours.');
      }
      const filter = input.filter?.trim() || 'metric.type="run.googleapis.com/request_count"';
      if (filter.length > 500 || /[\r\n]/.test(filter)) {
        throw new ValidationError('Monitoring filter is not valid.');
      }
      const series = await monitoring.querySeries(ctx.token, {
        projectId,
        filter,
        startTime: start,
        endTime: end,
        pageSize: 25,
      });
      const unavailable: string[] = [];
      const sources = ['Cloud Monitoring API v3 timeSeries'];
      let alertPolicies = [] as CloudMonitoringResult['alertPolicies'];
      try {
        alertPolicies = await monitoring.listAlertPolicies(ctx.token, projectId);
        sources.push('Cloud Monitoring API v3 alertPolicies');
      } catch {
        unavailable.push('Alert policies');
      }
      let uptimeChecks = [] as CloudMonitoringResult['uptimeChecks'];
      try {
        uptimeChecks = await monitoring.listUptimeChecks(ctx.token, projectId);
        sources.push('Cloud Monitoring API v3 uptimeCheckConfigs');
      } catch {
        unavailable.push('Uptime checks');
      }
      let descriptors = [] as CloudMonitoringResult['descriptors'];
      if (input.includeDescriptors) {
        try {
          descriptors = await monitoring.listMetricDescriptors(ctx.token, {
            projectId,
            filter: filter.includes('metric.type')
              ? `metric.type="${filter.split('metric.type="')[1]?.split('"')[0] ?? ''}"`
              : undefined,
          });
          sources.push('Cloud Monitoring API v3 metricDescriptors');
        } catch {
          unavailable.push('Metric descriptors');
        }
      }
      await markVerified(ownerId, 'google-cloud-monitoring');
      return {
        series,
        descriptors,
        alertPolicies,
        uptimeChecks,
        sources,
        unavailable,
        observedAt: now(),
      };
    },
    async searchLogs(ownerId, input) {
      const projectId = assertProjectAllowed(input.projectId);
      const ctx = await authFor(ownerId, 'google-cloud-logging');
      const end = input.endTime ? isoTime(input.endTime, 'endTime') : now();
      const start = input.startTime
        ? isoTime(input.startTime, 'startTime')
        : new Date(Date.parse(end) - 60 * 60 * 1_000).toISOString();
      if (
        Date.parse(end) - Date.parse(start) > MAX_LOG_RANGE_MS ||
        Date.parse(end) < Date.parse(start)
      ) {
        throw new ValidationError('The logging window must be between 0 and 24 hours.');
      }
      const filters = [`timestamp>="${start}"`, `timestamp<="${end}"`];
      if (input.severity) {
        if (
          !/^(DEFAULT|DEBUG|INFO|NOTICE|WARNING|ERROR|CRITICAL|ALERT|EMERGENCY)$/.test(
            input.severity,
          )
        ) {
          throw new ValidationError('Invalid log severity.');
        }
        filters.push(`severity>=${input.severity}`);
      }
      if (input.filter?.trim()) {
        if (input.filter.length > 500 || /[\r\n]/.test(input.filter)) {
          throw new ValidationError('Logging filter is not valid.');
        }
        filters.push(`(${input.filter.trim()})`);
      }
      const result = await logging.search(ctx.token, {
        projectId,
        filter: filters.join(' AND '),
        pageSize: pageSize(input.pageSize, 50),
        pageToken: input.pageToken,
      });
      await markVerified(ownerId, 'google-cloud-logging');
      return result;
    },
    async listFirebaseProjects(ownerId, input = {}) {
      const ctx = await authFor(ownerId, 'firebase');
      const list = await firebase.listProjects(ctx.token, {
        pageSize: pageSize(input.pageSize, 25),
        pageToken: input.pageToken,
      });
      await markVerified(ownerId, 'firebase');
      return {
        items: list.items
          .filter((project) => allowlist.size === 0 || allowlist.has(project.projectId))
          .map((project) => ({
            projectId: project.projectId,
            displayName: project.displayName,
            state: project.state,
            projectNumber: project.projectNumber,
          })),
        nextPageToken: list.nextPageToken,
        sourceApi: list.sourceApi,
        observedAt: list.observedAt,
        truncated: list.truncated,
      };
    },
    async inspectFirebase(ownerId, projectIdValueInput) {
      const projectId = assertProjectAllowed(projectIdValueInput);
      const ctx = await authFor(ownerId, 'firebase');
      const project = await firebase.getProject(ctx.token, projectId);
      const sources = [project.sourceApi];
      const unavailable: string[] = [];
      let apps = [] as CloudFirebaseInspection['apps'];
      try {
        apps = await firebase.listApps(ctx.token, projectId);
        sources.push('Firebase Management API apps');
      } catch {
        unavailable.push('Registered Firebase apps');
      }
      let sites = [] as CloudFirebaseInspection['sites'];
      try {
        sites = await firebase.listSites(ctx.token, projectId);
        sources.push('Firebase Hosting API sites');
      } catch {
        unavailable.push('Hosting sites');
      }
      await markVerified(ownerId, 'firebase');
      return { project, apps, sites, sources, unavailable, observedAt: now() };
    },
    async inspectHosting(ownerId, projectIdValueInput) {
      const projectId = assertProjectAllowed(projectIdValueInput);
      const ctx = await authFor(ownerId, 'firebase');
      const sites = await firebase.listSites(ctx.token, projectId);
      const releases: Record<string, CloudHostingInspection['releases'][string]> = {};
      const unavailable: string[] = [];
      for (const site of sites.slice(0, 5)) {
        try {
          releases[site.siteId] = await firebase.listReleases(ctx.token, {
            projectId,
            siteId: site.siteId,
            pageSize: 25,
          });
        } catch {
          unavailable.push(`Releases for ${site.siteId}`);
        }
      }
      const reachability = await Promise.all(
        sites
          .filter((site) => site.defaultUrl)
          .slice(0, 5)
          .map((site) => checkHostingUrl(site.defaultUrl ?? '')),
      );
      await markVerified(ownerId, 'firebase');
      return {
        projectId,
        sites,
        releases,
        reachability,
        sources: ['Firebase Hosting API v1beta1'],
        unavailable,
        observedAt: now(),
      };
    },
    async inspectFirestore(ownerId, input) {
      const projectId = assertProjectAllowed(input.projectId);
      const ctx = await authFor(ownerId, 'firestore');
      const databases = await firestore.listDatabases(ctx.token, projectId);
      const databaseId = input.databaseId?.trim() || databases[0]?.databaseId || '(default)';
      let indexes = [] as CloudFirestoreInspection['indexes'];
      const unavailable: string[] = [];
      try {
        indexes = await firestore.listIndexes(ctx.token, { projectId, databaseId });
      } catch {
        unavailable.push('Firestore indexes');
      }
      await markVerified(ownerId, 'firestore');
      return {
        projectId,
        databaseId,
        databases,
        indexes,
        sources: ['Cloud Firestore Admin API v1'],
        unavailable,
        observedAt: now(),
      };
    },
    async readFirestoreDocument(ownerId, input) {
      const projectId = assertProjectAllowed(input.projectId);
      const ctx = await authFor(ownerId, 'firestore');
      const document = await firestore.readDocument(ctx.token, {
        projectId,
        databaseId: input.databaseId?.trim() || '(default)',
        documentPath: firestoreDocumentPath(input.documentPath),
      });
      await markVerified(ownerId, 'firestore');
      return document;
    },
    async inspectIam(ownerId, projectIdValueInput) {
      const projectId = assertProjectAllowed(projectIdValueInput);
      const ctx = await authFor(ownerId, 'google-cloud');
      const inspection = await iam.inspect(ctx.token, projectId);
      await markVerified(ownerId, 'google-cloud');
      return inspection;
    },
    async billingSummary(ownerId, projectIdValueInput) {
      const projectId = assertProjectAllowed(projectIdValueInput);
      const ctx = await authFor(ownerId, 'google-cloud-billing');
      const summary = await billing.summary(ctx.token, projectId);
      await markVerified(ownerId, 'google-cloud-billing');
      return summary;
    },
    async investigateDeployment(ownerId, input) {
      const projectId = assertProjectAllowed(input.projectId);
      const facts: string[] = [];
      const inferences: string[] = [];
      const unknowns: string[] = [];
      const recommendations: string[] = [];
      const evidence: CloudInvestigation['evidence'] = [];
      try {
        const buildList = await service.listBuilds(ownerId, { projectId, pageSize: 20 });
        const build = input.buildId
          ? (buildList.items.find((entry) => entry.id === input.buildId) ?? null)
          : (buildList.items[0] ?? null);
        if (build) {
          facts.push(`Cloud Build ${build.id} is ${build.status}.`);
          evidence.push({
            source: build.sourceApi,
            detail: evidenceDetail(`build ${build.id} status=${build.status}`),
          });
          if (build.failureInfo)
            facts.push(`Build failure detail: ${evidenceDetail(build.failureInfo)}.`);
          recommendations.push(
            'Review the failed build step and its bounded log evidence before redeploying.',
          );
        } else {
          unknowns.push('No matching Cloud Build was returned.');
        }
      } catch (error) {
        unknowns.push(`Cloud Build evidence unavailable: ${detailFor(error)}`);
      }
      try {
        const runList = await service.listRunServices(ownerId, {
          projectId,
          region: regionValue(input.region ?? 'us-central1'),
          pageSize: 20,
        });
        const selected = input.serviceName
          ? runList.items.find((entry) => entry.name === input.serviceName)
          : runList.items[0];
        if (selected) {
          facts.push(
            `Cloud Run service ${selected.name} reports latest ready revision ${selected.latestReadyRevision ?? 'none'}.`,
          );
          evidence.push({
            source: selected.sourceApi,
            detail: evidenceDetail(
              `service=${selected.name} latestReadyRevision=${selected.latestReadyRevision ?? 'none'} url=${selected.url ?? 'none'}`,
            ),
          });
          for (const condition of selected.conditions) {
            facts.push(
              `Cloud Run condition ${condition.type} is ${condition.status}${condition.reason ? ` (${condition.reason})` : ''}.`,
            );
            evidence.push({
              source: selected.sourceApi,
              detail: evidenceDetail(
                `condition type=${condition.type} status=${condition.status} reason=${condition.reason ?? 'none'}`,
              ),
            });
          }
          if (!selected.latestReadyRevision) {
            recommendations.push(
              'Inspect the latest Cloud Run revision conditions before retrying a deployment.',
            );
          }
        } else {
          unknowns.push('No matching Cloud Run service was returned.');
        }
      } catch (error) {
        unknowns.push(`Cloud Run evidence unavailable: ${detailFor(error)}`);
      }
      try {
        const logs = await service.searchLogs(ownerId, {
          projectId,
          severity: 'ERROR',
          pageSize: 50,
        });
        facts.push(
          `Cloud Logging returned ${logs.entries.length} ERROR-or-higher entries in the last hour.`,
        );
        if (logs.entries.length > 0) {
          evidence.push({
            source: logs.sourceApi,
            detail: evidenceDetail(
              `error entries=${logs.entries.length} redactions=${logs.redactionsApplied}`,
            ),
          });
        }
        if (logs.groups.length > 0) {
          facts.push(
            `The largest repeated error group occurred ${logs.groups[0]?.count ?? 0} time(s).`,
          );
        }
      } catch (error) {
        unknowns.push(`Log evidence unavailable: ${detailFor(error)}`);
      }
      if (facts.length === 0) {
        unknowns.push('No provider evidence was returned for this deployment investigation.');
      }
      if (facts.some((fact) => fact.includes(' is FAILURE'))) {
        inferences.push(
          'The failed build may explain why a new revision is not ready, but the provider has not established that cause.',
        );
      }
      recommendations.push(
        'Use the cited build and Run conditions as evidence; a successful build alone does not prove deployment health.',
      );
      return {
        kind: 'deployment',
        projectId,
        facts,
        inferences,
        unknowns,
        recommendations,
        evidence,
        observedAt: now(),
      };
    },
    async investigateService(ownerId, input) {
      const projectId = assertProjectAllowed(input.projectId);
      const region = regionValue(input.region);
      const name = serviceName(input.serviceName);
      const facts: string[] = [];
      const inferences: string[] = [];
      const unknowns: string[] = [];
      const recommendations: string[] = [];
      const evidence: CloudInvestigation['evidence'] = [];
      let ready = false;
      try {
        const runService = await service.getRunService(ownerId, {
          projectId,
          region,
          serviceName: name,
        });
        facts.push(
          `Cloud Run service ${runService.name} reports latest ready revision ${runService.latestReadyRevision ?? 'none'}.`,
        );
        ready = runService.conditions.some(
          (condition) => condition.type === 'Ready' && condition.status === 'CONDITION_SUCCEEDED',
        );
        facts.push(`Cloud Run Ready condition is ${ready ? 'successful' : 'not successful'}.`);
        evidence.push({
          source: runService.sourceApi,
          detail: evidenceDetail(
            `service=${runService.name} ready=${ready} traffic=${runService.traffic.map((entry) => `${entry.revision ?? 'unknown'}:${entry.percent ?? 'unknown'}`).join(',')}`,
          ),
        });
        if (!ready) {
          inferences.push(
            'The service may be unavailable or still starting. The provider condition is evidence; the cause is not yet established.',
          );
        }
      } catch (error) {
        unknowns.push(`Cloud Run evidence unavailable: ${detailFor(error)}`);
      }
      try {
        const metrics = await service.queryMonitoring(ownerId, {
          projectId,
          filter: `metric.type="run.googleapis.com/request_count" AND resource.labels.service_name="${name}"`,
          startTime: new Date(Date.now() - (input.windowMinutes ?? 60) * 60_000).toISOString(),
          endTime: now(),
        });
        facts.push(`Cloud Monitoring returned ${metrics.series.length} request-count series.`);
        if (metrics.series.length === 0) {
          unknowns.push('No Cloud Run request-count metric series were returned for this window.');
        } else {
          const pointCount = metrics.series.reduce(
            (total, series) => total + series.points.length,
            0,
          );
          facts.push(`The returned series contain ${pointCount} provider metric point(s).`);
          evidence.push({
            source: 'Cloud Monitoring API v3',
            detail: evidenceDetail(`series=${metrics.series.length} points=${pointCount}`),
          });
        }
        if (metrics.unavailable.length > 0) {
          unknowns.push(`Monitoring sources unavailable: ${metrics.unavailable.join(', ')}.`);
        }
      } catch (error) {
        unknowns.push(`Monitoring evidence unavailable: ${detailFor(error)}`);
      }
      try {
        const logs = await service.searchLogs(ownerId, {
          projectId,
          filter: `resource.labels.service_name="${name}"`,
          severity: 'ERROR',
          startTime: new Date(Date.now() - (input.windowMinutes ?? 60) * 60_000).toISOString(),
          endTime: now(),
          pageSize: 50,
        });
        facts.push(
          `Cloud Logging returned ${logs.entries.length} ERROR-or-higher entries for this service.`,
        );
        if (logs.entries.length > 0) {
          evidence.push({
            source: logs.sourceApi,
            detail: evidenceDetail(
              `service=${name} errorEntries=${logs.entries.length} redactions=${logs.redactionsApplied}`,
            ),
          });
        }
      } catch (error) {
        unknowns.push(`Log evidence unavailable: ${detailFor(error)}`);
      }
      recommendations.push(
        'Check the cited Cloud Run conditions and metric window before making a change. Missing data is not a healthy signal.',
      );
      return {
        kind: 'service',
        projectId,
        facts,
        inferences,
        unknowns,
        recommendations,
        evidence,
        observedAt: now(),
      };
    },
    async investigateFirebase(ownerId, input) {
      const projectId = assertProjectAllowed(input.projectId);
      const facts: string[] = [];
      const inferences: string[] = [];
      const unknowns: string[] = [];
      const recommendations: string[] = [];
      const evidence: CloudInvestigation['evidence'] = [];
      try {
        const inspection = await service.inspectFirebase(ownerId, projectId);
        facts.push(
          `Firebase project ${inspection.project.projectId} is registered with state ${inspection.project.state}.`,
        );
        facts.push(
          `Firebase returned ${inspection.apps.length} registered app(s) and ${inspection.sites.length} Hosting site(s).`,
        );
        evidence.push({
          source: inspection.project.sourceApi,
          detail: evidenceDetail(
            `project=${inspection.project.projectId} state=${inspection.project.state} apps=${inspection.apps.length} sites=${inspection.sites.length}`,
          ),
        });
        for (const unavailable of inspection.unavailable) {
          unknowns.push(`${unavailable} was unavailable.`);
        }
      } catch (error) {
        unknowns.push(`Firebase project evidence unavailable: ${detailFor(error)}`);
      }
      try {
        const hosting = await service.inspectHosting(ownerId, projectId);
        for (const site of hosting.sites) {
          const releases = hosting.releases[site.siteId] ?? [];
          facts.push(`Hosting site ${site.siteId} returned ${releases.length} release record(s).`);
          if (releases[0]) {
            evidence.push({
              source: releases[0].sourceApi,
              detail: evidenceDetail(
                `site=${site.siteId} latestRelease=${releases[0].name} status=${releases[0].status}`,
              ),
            });
          }
        }
        for (const reachability of hosting.reachability) {
          if (reachability.checked) {
            facts.push(
              `Hosting endpoint ${reachability.url ?? 'unknown'} returned ${reachability.status ?? 'no HTTP status'}.`,
            );
          } else {
            unknowns.push(reachability.detail);
          }
        }
        for (const unavailable of hosting.unavailable) {
          unknowns.push(`${unavailable} was unavailable.`);
        }
      } catch (error) {
        unknowns.push(`Hosting evidence unavailable: ${detailFor(error)}`);
      }
      unknowns.push(
        'Firebase project registration does not establish Authentication, Firestore, Storage or application health.',
      );
      inferences.push(
        'A Hosting response can show that an endpoint answered, but it cannot prove the application logic is correct.',
      );
      recommendations.push(
        'Inspect the cited Firebase, Hosting and Firestore metadata; enable only the APIs you intend to use.',
      );
      return {
        kind: 'firebase',
        projectId,
        facts,
        inferences,
        unknowns,
        recommendations,
        evidence,
        observedAt: now(),
      };
    },
    execute,
  };

  return service;
}
