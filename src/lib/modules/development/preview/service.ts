import { randomUUID } from 'node:crypto';
import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';

import { getServerEnv } from '@/lib/platform/env';
import {
  AuthorizationError,
  ConflictError,
  NotFoundError,
  ValidationError,
} from '@/lib/platform/errors';
import { logger } from '@/lib/platform/logger';
import { createEnvelope, WATERFLOW_TOPICS, waterflow } from '@/lib/modules/waterflow';

import { getDevelopmentEnvironment, type DevelopmentEnvironment } from '../environment/status';
import { getDevelopmentService, type DevelopmentService } from '../workspace/service';
import type { ArtifactRecord, ProcessRecord, WorkspaceDetail } from '../types';
import {
  detectOutputFromFiles,
  inspectOutputDirectory,
  normalizeOutputDir,
  packageScripts,
  type PreviewOutputDir,
} from './policies';
import {
  createPreviewToken,
  createVerificationGrant,
  hashPreviewToken,
  isPreviewToken,
  previewBasePath,
  verificationBasePath,
  verifyVerificationGrant,
} from './routing';
import { getPreviewRepository } from './repository';
import type { checkPreviewHealth } from './health';
import { verifyPreviewInBrowser } from './verification';
import { getPreviewProvider } from './provider';
import type {
  PreviewCreateInput,
  PreviewCreateResult,
  PreviewHealthCheck,
  PreviewProvider,
  PreviewRecord,
  PreviewRepository,
  PreviewResourceLimits,
  PreviewRuntime,
  PreviewState,
  PreviewVerificationReport,
} from './types';

const MAX_LOG_LENGTH = 64 * 1024;
const ACTIVE_STATES = new Set<PreviewState>([
  'queued',
  'building',
  'starting',
  'running',
  'healthy',
  'unhealthy',
]);

export interface PreviewServiceOptions {
  repository?: PreviewRepository;
  provider?: PreviewProvider;
  development?: DevelopmentService;
  environment?: DevelopmentEnvironment;
  now?: () => Date;
  verifyBrowser?: typeof verifyPreviewInBrowser;
}

export interface PreviewBuildInput {
  taskId?: string | null;
  planId?: string | null;
  idempotencyKey?: string | null;
  correlationId?: string | null;
}

export interface PreviewBuildOutcome {
  process: ProcessRecord;
  outputDir: PreviewOutputDir;
  artifact: ArtifactRecord | null;
}

export interface PreviewDetail {
  preview: PreviewRecord;
  healthChecks: PreviewHealthCheck[];
  verification: {
    status: 'passed' | 'failed' | 'unavailable';
    report: PreviewVerificationReport;
    screenshotPath: string | null;
    screenshotHash: string | null;
    createdAt: string;
  } | null;
}

export interface PreviewService {
  status(): Promise<{
    state: 'ready' | 'blocked' | 'unavailable';
    provider: string;
    detail: string;
    capabilities: string[];
  }>;
  list(
    ownerId: string,
    options?: { workspaceId?: string | null; state?: PreviewState | null; limit?: number },
  ): Promise<{ items: PreviewRecord[]; total: number }>;
  get(ownerId: string, previewId: string): Promise<PreviewDetail>;
  create(ownerId: string, input: PreviewCreateInput): Promise<PreviewCreateResult>;
  open(ownerId: string, previewId: string): Promise<{ previewUrl: string; token: string }>;
  stop(ownerId: string, previewId: string): Promise<PreviewRecord>;
  restart(ownerId: string, previewId: string): Promise<PreviewCreateResult>;
  health(ownerId: string, previewId: string): Promise<PreviewDetail>;
  verify(ownerId: string, previewId: string): Promise<PreviewDetail>;
  logs(ownerId: string, previewId: string): Promise<string>;
  cleanup(ownerId: string, previewId: string): Promise<PreviewRecord>;
  sweep(): Promise<number>;
  authorizePublic(token: string): Promise<PreviewRecord>;
  authorizeVerification(token: string, grant: string): Promise<PreviewRecord>;
  screenshot(
    ownerId: string,
    previewId: string,
  ): Promise<{ buffer: Buffer; contentType: 'image/png' }>;
  socketPathFor(preview: PreviewRecord): string;
  build(
    ownerId: string,
    workspaceId: string,
    input?: PreviewBuildInput,
  ): Promise<PreviewBuildOutcome>;
}

function isActive(preview: PreviewRecord): boolean {
  return ACTIVE_STATES.has(preview.state);
}

export function createPreviewService(options: PreviewServiceOptions = {}): PreviewService {
  const repository = options.repository ?? getPreviewRepository();
  const development = options.development ?? getDevelopmentService();
  const environment = options.environment ?? getDevelopmentEnvironment();
  const provider = options.provider;
  const now = options.now ?? (() => new Date());
  const verifyBrowser = options.verifyBrowser ?? verifyPreviewInBrowser;
  if (!provider) throw new Error('A preview provider is required.');
  const previewProvider: PreviewProvider = provider;

  function publish(
    topic: (typeof WATERFLOW_TOPICS)[keyof typeof WATERFLOW_TOPICS],
    payload: Record<string, unknown>,
  ): void {
    void waterflow.publish(createEnvelope(topic, 'development.preview', payload));
  }

  async function audit(
    ownerId: string,
    workspaceId: string | null,
    action: string,
    outcome: 'allowed' | 'blocked' | 'failed' | 'completed',
    metadata: Record<string, unknown> = {},
    taskId: string | null = null,
  ): Promise<void> {
    try {
      await development.audit(ownerId, workspaceId, action, outcome, metadata, null, taskId);
    } catch (error) {
      logger.warn('preview.audit_failed', { action, error });
    }
  }

  function resourceLimits(expiresMinutes?: number | null): PreviewResourceLimits {
    const env = getServerEnv();
    return {
      memoryMb: env.A_E_PREVIEW_MEMORY_MB,
      cpuLimit: env.A_E_PREVIEW_CPUS,
      pidsLimit: env.A_E_PREVIEW_PIDS_LIMIT,
      diskMb: env.A_E_PREVIEW_DISK_MB,
      ttlMinutes: Math.min(
        env.A_E_PREVIEW_TTL_MINUTES,
        Math.max(5, expiresMinutes ?? env.A_E_PREVIEW_TTL_MINUTES),
      ),
      startupTimeoutMs: env.A_E_PREVIEW_STARTUP_TIMEOUT_MS,
      healthTimeoutMs: env.A_E_PREVIEW_HEALTH_TIMEOUT_MS,
    };
  }

  function runtimeFor(preview: PreviewRecord): PreviewRuntime {
    const env = getServerEnv();
    return {
      previewId: preview.id,
      runtimeIdentifier: preview.runtimeIdentifier ?? '',
      internalPort: preview.internalPort ?? 0,
      socketPath: path.join(
        path.resolve(env.A_E_PREVIEW_ROOT),
        'runtime',
        preview.id,
        'socket',
        'preview.sock',
      ),
      publicRoute: null,
      workspaceRoot: environment.workspaceRoot(preview.ownerId, preview.workspaceId),
      outputDir: preview.build.outputDir,
      limits: preview.resourceLimits,
    };
  }

  async function requirePreview(ownerId: string, previewId: string): Promise<PreviewRecord> {
    const preview = await repository.getPreview(ownerId, previewId);
    if (!preview) throw new NotFoundError('Preview not found.');
    return preview;
  }

  async function inspectWorkspace(
    ownerId: string,
    workspaceId: string,
    requestedOutput?: string | null,
  ): Promise<{ workspace: WorkspaceDetail; outputDir: PreviewOutputDir }> {
    const workspace = await development.getWorkspace(ownerId, workspaceId);
    if (!workspace) throw new NotFoundError('Development workspace not found.');
    if (workspace.status !== 'active') throw new ConflictError('The workspace is not active.');
    let manifest: unknown = null;
    if (workspace.files.some((file) => file.path === 'package.json')) {
      try {
        manifest = JSON.parse(
          (await development.readFile(ownerId, workspaceId, 'package.json')).content,
        ) as unknown;
      } catch {
        throw new ValidationError('The workspace package.json is not valid JSON.');
      }
    }
    const detected = detectOutputFromFiles(workspace.files);
    const scripts = packageScripts(manifest);
    const root = environment.workspaceRoot(ownerId, workspace.id);
    let outputDir = normalizeOutputDir(requestedOutput ?? detected.outputDir);
    if (!requestedOutput && scripts.build) {
      const built = await Promise.all(
        (['dist', 'out', 'build'] as const).map(async (candidate) => {
          try {
            return (await stat(path.join(root, candidate, 'index.html'))).isFile()
              ? candidate
              : null;
          } catch {
            return null;
          }
        }),
      );
      const candidate = built.find((entry) => entry !== null);
      if (!candidate) {
        throw new ConflictError(
          'This project needs a build before previewing. Run it through the approved development.preview.build task.',
        );
      }
      outputDir = candidate;
    }
    const indexPath = outputDir ? `${outputDir}/index.html` : 'index.html';
    const hasIndex = await stat(path.join(root, indexPath))
      .then((info) => info.isFile())
      .catch(() => false);
    if (!hasIndex) {
      if (scripts.build) {
        throw new ConflictError(
          'This project needs a build before previewing. Run it through the approved development.preview.build task.',
        );
      }
      if (scripts.start || scripts.dev) {
        throw new ConflictError(
          'Node.js application runtimes are not supported yet. Only static HTML and verified static build output can be previewed.',
        );
      }
      throw new ValidationError(
        'No index.html was found in the workspace root, dist, build, out or public directory.',
      );
    }
    await inspectOutputDirectory(environment.workspaceRoot(ownerId, workspace.id), outputDir);
    return { workspace, outputDir };
  }

  async function issueAccess(
    preview: PreviewRecord,
    ttlSeconds?: number,
  ): Promise<{ token: string; tokenHash: string; expiresAt: string }> {
    const token = createPreviewToken();
    const tokenHash = hashPreviewToken(token);
    const at = now();
    const previewExpiry = Date.parse(preview.expiresAt);
    const shortExpiry = at.getTime() + (ttlSeconds ?? 0) * 1_000;
    const expiresAt = new Date(
      ttlSeconds ? Math.min(previewExpiry, shortExpiry) : previewExpiry,
    ).toISOString();
    await repository.createAccess({
      tokenHash,
      previewId: preview.id,
      ownerId: preview.ownerId,
      createdAt: at.toISOString(),
      expiresAt,
      revokedAt: null,
    });
    return { token, tokenHash, expiresAt };
  }

  function previewUrl(token: string): string {
    return `${getServerEnv().APP_URL.replace(/\/$/, '')}${previewBasePath(token)}/`;
  }

  async function updateHealth(
    ownerId: string,
    preview: PreviewRecord,
    check: Awaited<ReturnType<typeof checkPreviewHealth>>,
  ): Promise<PreviewRecord> {
    const at = now().toISOString();
    await repository.addHealthCheck({
      id: randomUUID(),
      previewId: preview.id,
      ownerId,
      checkedAt: at,
      state: check.state,
      httpStatus: check.httpStatus,
      latencyMs: check.latencyMs,
      detail: check.detail,
    });
    const state: PreviewState =
      check.state === 'healthy' ? 'healthy' : check.state === 'degraded' ? 'running' : 'unhealthy';
    const updated = await repository.updatePreview(ownerId, preview.id, {
      healthStatus: check.state,
      state,
      lastActivityAt: at,
      updatedAt: at,
    });
    if (!updated) throw new Error('The preview health result could not be saved.');
    publish(
      check.state === 'healthy'
        ? WATERFLOW_TOPICS.developmentPreviewHealthPassed
        : WATERFLOW_TOPICS.developmentPreviewHealthFailed,
      {
        previewId: preview.id,
        workspaceId: preview.workspaceId,
        health: check.state,
        httpStatus: check.httpStatus,
        latencyMs: check.latencyMs,
      },
    );
    return updated;
  }

  async function stopRuntime(
    ownerId: string,
    preview: PreviewRecord,
    nextState: 'stopped' | 'expired' | 'failed',
    reason: string | null,
  ): Promise<PreviewRecord> {
    const at = now().toISOString();
    if (preview.runtimeIdentifier) {
      try {
        await previewProvider.stop(runtimeFor(preview));
      } catch (error) {
        logger.warn('preview.stop_failed', { previewId: preview.id, error });
      }
    }
    await repository.revokeAccess(preview.id, at);
    const updated = await repository.updatePreview(ownerId, preview.id, {
      state: nextState,
      healthStatus: 'unavailable',
      failureReason: reason,
      stoppedAt: at,
      lastActivityAt: at,
      updatedAt: at,
      publicRoute: null,
    });
    if (!updated) throw new Error('The preview could not be updated.');
    await audit(ownerId, preview.workspaceId, 'development.preview.stopped', 'completed', {
      previewId: preview.id,
      state: nextState,
    });
    publish(WATERFLOW_TOPICS.developmentPreviewStopped, {
      previewId: preview.id,
      workspaceId: preview.workspaceId,
      state: nextState,
    });
    return updated;
  }

  async function buildWorkspace(
    ownerId: string,
    workspaceId: string,
    input: PreviewBuildInput = {},
  ): Promise<PreviewBuildOutcome> {
    const process = await development.runCommand(ownerId, workspaceId, {
      commandId: 'project.build',
      planId: input.planId ?? null,
      taskId: input.taskId ?? null,
      idempotencyKey: input.idempotencyKey ?? null,
      correlationId: input.correlationId ?? null,
    });
    if (process.status !== 'completed') {
      throw new ConflictError(
        `The project build ended with status “${process.status}”. Inspect the process output before previewing.`,
      );
    }
    const { workspace, outputDir } = await inspectWorkspace(ownerId, workspaceId);
    const inspection = await inspectOutputDirectory(
      environment.workspaceRoot(ownerId, workspace.id),
      outputDir,
    );
    const artifact = await development.registerArtifact(ownerId, workspace.id, {
      path: inspection.indexPath,
      artifactType: 'build_output',
      taskId: input.taskId ?? null,
      verificationStatus: 'unverified',
      metadata: { previewOutputDir: outputDir, sourceProcessId: process.id },
    });
    return { process, outputDir, artifact };
  }

  async function createPreview(
    ownerId: string,
    input: PreviewCreateInput,
  ): Promise<PreviewCreateResult> {
    const env = getServerEnv();
    if (input.idempotencyKey) {
      const existing = await repository.findByIdempotency(ownerId, input.idempotencyKey);
      if (existing) {
        if (!isActive(existing)) {
          throw new ConflictError(
            'The idempotent preview request already ended. Start a new preview.',
          );
        }
        const access = await issueAccess(existing);
        return {
          preview: existing,
          previewUrl: previewUrl(access.token),
          token: access.token,
        };
      }
    }
    const listed = await repository.listPreviews(ownerId, { limit: 100 });
    const activeCount = listed.items.filter(isActive).length;
    if (activeCount >= env.A_E_PREVIEW_MAX_ACTIVE_PER_OWNER) {
      throw new ConflictError(
        `This owner already has ${activeCount} active previews. Stop one before creating another.`,
      );
    }
    const existing = await repository.findActiveForWorkspace(ownerId, input.workspaceId);
    if (existing && !input.allowDuplicate) {
      const access = await issueAccess(existing);
      return { preview: existing, previewUrl: previewUrl(access.token), token: access.token };
    }

    const { workspace, outputDir } = await inspectWorkspace(
      ownerId,
      input.workspaceId,
      input.outputDir,
    );
    let buildState: PreviewRecord['build'] = {
      state: 'not_required',
      commandId: null,
      processId: null,
      outputDir,
      exitCode: null,
      detail: 'The workspace already contains a static preview output.',
      completedAt: null,
    };
    if (input.build) {
      const outcome = await buildWorkspace(ownerId, input.workspaceId, {
        taskId: input.taskId,
        planId: input.planId,
        idempotencyKey: input.idempotencyKey ? `${input.idempotencyKey}:build` : null,
      });
      buildState = {
        state: outcome.process.status === 'completed' ? 'succeeded' : 'failed',
        commandId: outcome.process.commandId,
        processId: outcome.process.id,
        outputDir: outcome.outputDir,
        exitCode: outcome.process.exitCode,
        detail:
          outcome.process.status === 'completed'
            ? 'The approved isolated build completed.'
            : 'The approved isolated build did not complete.',
        completedAt: outcome.process.finishedAt,
      };
    }
    const limits = resourceLimits(input.expiresMinutes);
    const createdAt = now().toISOString();
    const expiresAt = new Date(Date.parse(createdAt) + limits.ttlMinutes * 60_000).toISOString();
    const preview: PreviewRecord = {
      id: randomUUID(),
      ownerId,
      workspaceId: workspace.id,
      projectIdentifier: workspace.name,
      taskId: input.taskId ?? null,
      planId: input.planId ?? null,
      providerId: previewProvider.id,
      runtimeIdentifier: null,
      internalPort: null,
      publicRoute: '/api/preview/{token}/',
      accessPolicy: { ownerOnly: true, tokenRequired: true, methods: ['GET', 'HEAD'] },
      state: 'queued',
      healthStatus: 'pending',
      build: buildState,
      verification: null,
      resourceLimits: limits,
      failureReason: null,
      idempotencyKey: input.idempotencyKey ?? null,
      correlationId: randomUUID(),
      createdAt,
      updatedAt: createdAt,
      lastActivityAt: createdAt,
      startedAt: null,
      stoppedAt: null,
      expiresAt,
      cleanedAt: null,
    };
    await repository.createPreview(preview);
    await audit(
      ownerId,
      workspace.id,
      'development.preview.requested',
      'allowed',
      { previewId: preview.id, outputDir },
      input.taskId ?? null,
    );
    publish(WATERFLOW_TOPICS.developmentPreviewRequested, {
      previewId: preview.id,
      workspaceId: workspace.id,
      outputDir,
    });
    await repository.updatePreview(ownerId, preview.id, {
      state: 'starting',
      updatedAt: now().toISOString(),
    });

    let runtime: PreviewRuntime;
    try {
      runtime = await previewProvider.create({
        previewId: preview.id,
        ownerId,
        workspaceId: workspace.id,
        workspaceRoot: environment.workspaceRoot(ownerId, workspace.id),
        outputDir,
        limits,
        serviceSocketPath: input.serviceSocketPath ?? null,
      });
    } catch (error) {
      const detail =
        error instanceof Error
          ? error.message.slice(0, 2_000)
          : 'The preview runtime failed to start.';
      await repository.updatePreview(ownerId, preview.id, {
        state: 'failed',
        healthStatus: 'unavailable',
        failureReason: 'The isolated preview runtime did not start.',
        updatedAt: now().toISOString(),
      });
      await audit(
        ownerId,
        workspace.id,
        'development.preview.runtime_failed',
        'failed',
        { previewId: preview.id, detail },
        input.taskId ?? null,
      );
      publish(WATERFLOW_TOPICS.developmentPreviewRuntimeFailed, {
        previewId: preview.id,
        workspaceId: workspace.id,
        detail,
      });
      throw new ConflictError(
        'The isolated preview runtime did not start. Inspect the preview status and server logs.',
      );
    }

    const startedAt = now().toISOString();
    const running = await repository.updatePreview(ownerId, preview.id, {
      runtimeIdentifier: runtime.runtimeIdentifier,
      internalPort: runtime.internalPort,
      state: 'running',
      startedAt,
      updatedAt: startedAt,
      lastActivityAt: startedAt,
    });
    if (!running) throw new Error('The preview runtime could not be recorded.');
    publish(WATERFLOW_TOPICS.developmentPreviewRuntimeStarted, {
      previewId: preview.id,
      workspaceId: workspace.id,
      runtime: previewProvider.id,
    });
    const health = await previewProvider.health(runtime);
    const healthy = await updateHealth(ownerId, running, health);
    const access = await issueAccess(healthy);
    return {
      preview: healthy,
      previewUrl: previewUrl(access.token),
      token: access.token,
    };
  }

  const service: PreviewService = {
    async status() {
      const providerStatus = await previewProvider.status();
      return {
        state: providerStatus.state,
        provider: providerStatus.provider,
        detail: providerStatus.detail,
        capabilities: providerStatus.capabilities,
      };
    },

    async list(ownerId, listOptions = {}) {
      return repository.listPreviews(ownerId, listOptions);
    },

    async get(ownerId, previewId) {
      const preview = await requirePreview(ownerId, previewId);
      const [healthChecks, verification] = await Promise.all([
        repository.listHealthChecks(ownerId, preview.id, 10),
        repository.latestVerification(ownerId, preview.id),
      ]);
      return { preview, healthChecks, verification };
    },

    create: createPreview,

    async open(ownerId, previewId) {
      const preview = await requirePreview(ownerId, previewId);
      if (!isActive(preview)) throw new ConflictError('The preview is not running.');
      if (Date.parse(preview.expiresAt) <= now().getTime()) {
        await stopRuntime(ownerId, preview, 'expired', 'The preview expired.');
        throw new ConflictError('The preview has expired.');
      }
      await repository.revokeAccess(preview.id, now().toISOString());
      const access = await issueAccess(preview);
      return { previewUrl: previewUrl(access.token), token: access.token };
    },

    async stop(ownerId, previewId) {
      return stopRuntime(ownerId, await requirePreview(ownerId, previewId), 'stopped', null);
    },

    async restart(ownerId, previewId) {
      const preview = await requirePreview(ownerId, previewId);
      await stopRuntime(ownerId, preview, 'stopped', null);
      return createPreview(ownerId, {
        workspaceId: preview.workspaceId,
        taskId: preview.taskId,
        planId: preview.planId,
        outputDir: preview.build.outputDir,
        expiresMinutes: preview.resourceLimits.ttlMinutes,
        allowDuplicate: true,
      });
    },

    async health(ownerId, previewId) {
      const preview = await requirePreview(ownerId, previewId);
      if (!preview.runtimeIdentifier)
        throw new ConflictError('The preview has no runtime to check.');
      const check = await previewProvider.health(runtimeFor(preview));
      await updateHealth(ownerId, preview, check);
      return service.get(ownerId, previewId);
    },

    async verify(ownerId, previewId) {
      const preview = await requirePreview(ownerId, previewId);
      if (!preview.runtimeIdentifier || !isActive(preview)) {
        throw new ConflictError('The preview is not running.');
      }
      const check = await previewProvider.health(runtimeFor(preview));
      const current = await updateHealth(ownerId, preview, check);
      const env = getServerEnv();
      const screenshotRelativeDir = path.join('screenshots', current.id);
      let report: PreviewVerificationReport;
      if (check.state !== 'healthy') {
        report = {
          previewId: current.id,
          projectName: current.projectIdentifier,
          buildStatus: current.build.state,
          runtimeStatus: current.state,
          healthStatus: current.healthStatus,
          browserStatus: 'unavailable',
          pageTitle: null,
          httpStatus: check.httpStatus,
          javascriptErrors: [],
          failedAssets: [],
          screenshots: [],
          testedViewports: [],
          timestamp: now().toISOString(),
          limitations: [
            'Browser verification was not attempted because the preview health check failed.',
          ],
          issues: [
            {
              kind: 'health',
              message: 'The preview did not pass its health check.',
              source: null,
              evidence: check.detail,
              suggestedAction: 'Inspect the preview logs and output before verifying the browser.',
            },
          ],
        };
      } else {
        const access = await issueAccess(current, env.A_E_PREVIEW_GRANT_TTL_SECONDS);
        const grant = createVerificationGrant(current.id, access.tokenHash, access.expiresAt);
        report = await verifyBrowser({
          previewId: current.id,
          projectName: current.projectIdentifier,
          previewUrl: `${env.APP_URL.replace(/\/$/, '')}${verificationBasePath(access.token)}/`,
          grant,
          screenshotDir: path.join(path.resolve(env.A_E_PREVIEW_ROOT), screenshotRelativeDir),
          screenshotRelativeDir,
          build: current.build,
          runtimeState: current.state,
          healthStatus: current.healthStatus,
          timeoutMs: env.A_E_PREVIEW_VERIFY_TIMEOUT_MS,
        });
        await repository.revokeAccessToken(access.tokenHash, now().toISOString());
      }
      const firstScreenshot = report.screenshots[0] ?? null;
      await repository.saveVerification(ownerId, {
        id: randomUUID(),
        previewId: current.id,
        status: report.browserStatus,
        report,
        screenshotPath: firstScreenshot?.path ?? null,
        screenshotHash: firstScreenshot?.hash ?? null,
        createdAt: now().toISOString(),
      });
      await repository.updatePreview(ownerId, current.id, {
        verification: report,
        lastActivityAt: now().toISOString(),
        updatedAt: now().toISOString(),
      });
      publish(
        report.browserStatus === 'passed'
          ? WATERFLOW_TOPICS.developmentPreviewVerificationPassed
          : WATERFLOW_TOPICS.developmentPreviewVerificationFailed,
        { previewId: current.id, workspaceId: current.workspaceId, status: report.browserStatus },
      );
      return service.get(ownerId, previewId);
    },

    async logs(ownerId, previewId) {
      const preview = await requirePreview(ownerId, previewId);
      if (!preview.runtimeIdentifier) return 'No runtime is attached to this preview.';
      return (await previewProvider.logs(runtimeFor(preview), 200)).slice(0, MAX_LOG_LENGTH);
    },

    async cleanup(ownerId, previewId) {
      const preview = await requirePreview(ownerId, previewId);
      const updated = await stopRuntime(
        ownerId,
        preview,
        Date.parse(preview.expiresAt) <= now().getTime() ? 'expired' : 'stopped',
        null,
      );
      const cleaned = await repository.updatePreview(ownerId, preview.id, {
        cleanedAt: now().toISOString(),
        updatedAt: now().toISOString(),
      });
      if (!cleaned) throw new Error('The preview cleanup could not be recorded.');
      publish(WATERFLOW_TOPICS.developmentPreviewCleaned, {
        previewId: preview.id,
        workspaceId: preview.workspaceId,
      });
      return updated;
    },

    async sweep() {
      const activePreviews = await repository.listAllActive(200);
      let cleaned = 0;
      for (const preview of activePreviews) {
        if (Date.parse(preview.expiresAt) <= now().getTime()) {
          await stopRuntime(preview.ownerId, preview, 'expired', 'The preview expired.');
          await repository.updatePreview(preview.ownerId, preview.id, {
            cleanedAt: now().toISOString(),
            updatedAt: now().toISOString(),
          });
          cleaned += 1;
          continue;
        }
        if (preview.runtimeIdentifier) {
          const state = await provider
            .inspect(runtimeFor(preview))
            .catch(() => ({ running: false, detail: 'inspect failed' }));
          if (!state.running) {
            await repository.updatePreview(preview.ownerId, preview.id, {
              state: 'failed',
              healthStatus: 'unavailable',
              failureReason: 'The preview runtime is no longer running.',
              updatedAt: now().toISOString(),
            });
            await repository.revokeAccess(preview.id, now().toISOString());
            cleaned += 1;
          }
        }
      }
      return cleaned;
    },

    async authorizePublic(token) {
      if (!isPreviewToken(token)) throw new AuthorizationError('Invalid preview access token.');
      const access = await repository.findAccess(hashPreviewToken(token));
      if (!access || access.revokedAt)
        throw new AuthorizationError('Invalid preview access token.');
      if (Date.parse(access.expiresAt) <= now().getTime()) {
        throw new AuthorizationError('The preview access token expired.');
      }
      const preview = await repository.getPreview(access.ownerId, access.previewId);
      if (!preview) throw new AuthorizationError('This preview no longer exists.');
      if (!isActive(preview)) throw new ConflictError('The preview is not running.');
      await repository.updatePreview(preview.ownerId, preview.id, {
        lastActivityAt: now().toISOString(),
      });
      return preview;
    },

    async authorizeVerification(token, grant) {
      if (!isPreviewToken(token)) throw new AuthorizationError('Invalid preview access token.');
      const access = await repository.findAccess(hashPreviewToken(token));
      if (!access || access.revokedAt)
        throw new AuthorizationError('Invalid preview access token.');
      if (Date.parse(access.expiresAt) <= now().getTime()) {
        throw new AuthorizationError('The preview access token expired.');
      }
      if (!verifyVerificationGrant(access.previewId, access.tokenHash, access.expiresAt, grant)) {
        throw new AuthorizationError('Invalid browser verification grant.');
      }
      const preview = await repository.getPreview(access.ownerId, access.previewId);
      if (!preview || !isActive(preview)) throw new ConflictError('The preview is not running.');
      return preview;
    },

    async screenshot(ownerId, previewId) {
      const verification = await repository.latestVerification(ownerId, previewId);
      if (!verification?.screenshotPath)
        throw new NotFoundError('No verification screenshot exists.');
      const root = path.resolve(getServerEnv().A_E_PREVIEW_ROOT);
      const absolute = path.resolve(root, verification.screenshotPath);
      if (!absolute.startsWith(`${root}${path.sep}`)) {
        throw new ValidationError('The screenshot path is not safe.');
      }
      return { buffer: await readFile(absolute), contentType: 'image/png' };
    },

    socketPathFor(preview) {
      return runtimeFor(preview).socketPath;
    },

    build: buildWorkspace,
  };

  return service;
}

let service: PreviewService | null = null;

export function getPreviewService(): PreviewService {
  service ??= createPreviewService({ provider: getPreviewProvider() });
  return service;
}

export function resetPreviewServiceForTests(): void {
  service = null;
}
