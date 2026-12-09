import { randomUUID } from 'node:crypto';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';

import { getServerEnv } from '@/lib/platform/env';
import { ConflictError, NotFoundError, ValidationError } from '@/lib/platform/errors';
import { waterflow, type WaterflowBus } from '@/lib/modules/waterflow/bus';
import { createEnvelope, WATERFLOW_TOPICS } from '@/lib/modules/waterflow/events';

import { getDependencyInstaller, type DependencyInstaller } from '../dependencies/installer';
import { getDevelopmentEnvironment, type DevelopmentEnvironment } from '../environment/status';
import { analyseDiagnostics, normalizeDiagnostics } from '../debugging/diagnostics';
import { frameworkCatalogue, frameworkById, supportedFrameworks } from '../frameworks/registry';
import { inspectProject } from '../frameworks/detector';
import type { ProjectInspection, ScaffoldTemplate } from '../frameworks/types';
import {
  scaffoldTemplate,
  SCAFFOLD_TEMPLATES,
  templateCatalogue,
  templateFiles,
} from './scaffolding';
import { getProjectRepository, type ProjectRepository } from './repository';
import type {
  DebugReportRecord,
  DependencyInstallRecord,
  ProjectProfileRecord,
  TestRunRecord,
  WorkspaceDatabaseRecord,
} from './types';
import { getDevelopmentRepository } from '../sqlite-repository';
import type { DevelopmentRepository, ProcessRecord } from '../types';
import { getDevelopmentService, type DevelopmentService } from '../workspace/service';

export interface ProjectService {
  catalogue(): {
    frameworks: ReturnType<typeof frameworkCatalogue>;
    templates: ReturnType<typeof templateCatalogue>;
  };
  inspect(ownerId: string, workspaceId: string): Promise<ProjectInspection>;
  scaffold(
    ownerId: string,
    workspaceId: string,
    templateId: string,
    taskId?: string | null,
  ): Promise<{
    inspection: ProjectInspection;
    template: Omit<ScaffoldTemplate, 'files'>;
    files: string[];
  }>;
  planDependencies(
    ownerId: string,
    workspaceId: string,
    projectPath?: string | null,
  ): Promise<DependencyInstallRecord>;
  installDependencies(
    ownerId: string,
    workspaceId: string,
    input: { planId?: string | null; confirm: boolean; projectPath?: string | null },
  ): Promise<DependencyInstallRecord>;
  runBuild(
    ownerId: string,
    workspaceId: string,
    projectPath?: string | null,
  ): Promise<ProcessRecord>;
  runTests(
    ownerId: string,
    workspaceId: string,
    projectPath?: string | null,
  ): Promise<{ process: ProcessRecord; testRun: TestRunRecord }>;
  createDatabase(
    ownerId: string,
    workspaceId: string,
    engine: 'sqlite' | 'postgres',
  ): Promise<WorkspaceDatabaseRecord>;
  listDatabases(ownerId: string, workspaceId: string): Promise<WorkspaceDatabaseRecord[]>;
  diagnose(
    ownerId: string,
    workspaceId: string,
    input: { processId?: string | null; serviceId?: string | null; analyze?: boolean },
  ): Promise<DebugReportRecord>;
  analyse(ownerId: string, workspaceId: string, reportId: string): Promise<DebugReportRecord>;
  listDebugReports(ownerId: string, workspaceId: string): Promise<DebugReportRecord[]>;
  qualityReport(ownerId: string, workspaceId: string): Promise<Record<string, unknown>>;
  dashboard(ownerId: string, workspaceId: string): Promise<Record<string, unknown>>;
}

export interface ProjectServiceOptions {
  development?: DevelopmentService;
  repository?: ProjectRepository;
  developmentRepository?: DevelopmentRepository;
  installer?: DependencyInstaller;
  environment?: DevelopmentEnvironment;
  bus?: WaterflowBus;
  now?: () => Date;
}

function publicInspection(inspection: ProjectInspection): ProjectInspection {
  return { ...inspection, root: '' };
}

function safeProjectPath(value: string | null | undefined): string {
  const normalized = value?.trim().replaceAll('\\', '/') ?? '';
  if (!normalized || normalized === '.') return '';
  if (
    normalized.length > 200 ||
    normalized.startsWith('/') ||
    normalized.split('/').some((part) => part === '..' || part === '.')
  ) {
    throw new ValidationError('The project path is not safe.');
  }
  return normalized;
}

function stripAnsi(value: string): string {
  const escape = String.fromCharCode(27);
  return value.replace(new RegExp(`${escape}\\[[0-?]*[ -/]*[@-~]`, 'g'), '');
}

export function countProjectTestOutput(rawOutput: string): {
  passed: number | null;
  failed: number | null;
  skipped: number | null;
} {
  const output = stripAnsi(rawOutput);
  const vitest = /Tests\s+(\d+) passed(?:\s*\|\s*(\d+) failed)?(?:\s*\|\s*(\d+) skipped)?/i.exec(
    output,
  );
  if (vitest) {
    return {
      passed: Number(vitest[1]),
      failed: vitest[2] ? Number(vitest[2]) : 0,
      skipped: vitest[3] ? Number(vitest[3]) : 0,
    };
  }
  const nodePass = /(?:#|ℹ)\s*pass\s+(\d+)/i.exec(output);
  const nodeFail = /(?:#|ℹ)\s*fail\s+(\d+)/i.exec(output);
  const nodeSkip = /(?:#|ℹ)\s*skipped\s+(\d+)/i.exec(output);
  if (nodePass || nodeFail) {
    return {
      passed: nodePass ? Number(nodePass[1]) : 0,
      failed: nodeFail ? Number(nodeFail[1]) : 0,
      skipped: nodeSkip ? Number(nodeSkip[1]) : 0,
    };
  }
  return { passed: null, failed: null, skipped: null };
}

export function createProjectService(options: ProjectServiceOptions = {}): ProjectService {
  const development = options.development ?? getDevelopmentService();
  const repository = options.repository ?? getProjectRepository();
  const developmentRepository = options.developmentRepository ?? getDevelopmentRepository();
  const installer = options.installer ?? getDependencyInstaller();
  const environment = options.environment ?? getDevelopmentEnvironment();
  const bus = options.bus ?? waterflow;
  const now = options.now ?? (() => new Date());

  function publish(
    topic: (typeof WATERFLOW_TOPICS)[keyof typeof WATERFLOW_TOPICS],
    payload: Record<string, unknown>,
  ): void {
    void bus.publish(createEnvelope(topic, 'development.projects', payload));
  }

  async function requireWorkspace(ownerId: string, workspaceId: string) {
    const workspace = await development.getWorkspace(ownerId, workspaceId);
    if (!workspace) throw new NotFoundError('Workspace not found.');
    if (workspace.status !== 'active') throw new ConflictError('The workspace is not active.');
    return workspace;
  }

  async function inspectInternal(
    ownerId: string,
    workspaceId: string,
    projectPath = '',
  ): Promise<ProjectInspection> {
    const workspace = await development.getWorkspace(ownerId, workspaceId);
    if (!workspace) throw new NotFoundError('Workspace not found.');
    const root = environment.workspaceRoot(ownerId, workspace.id);
    return inspectProject(workspaceId, projectPath ? path.join(root, projectPath) : root, now());
  }

  async function saveProfile(
    ownerId: string,
    workspaceId: string,
    inspection: ProjectInspection,
    templateId: string | null,
  ): Promise<ProjectProfileRecord> {
    const timestamp = now().toISOString();
    const existing = await repository.getProfile(ownerId, workspaceId);
    return repository.upsertProfile({
      workspaceId,
      ownerId,
      frameworkId: inspection.selected?.id ?? null,
      frameworkVersion: inspection.selected?.version ?? null,
      packageManager: 'npm',
      inspection: { ...inspection, root: '' },
      templateId: templateId ?? existing?.templateId ?? null,
      createdAt: timestamp,
      updatedAt: timestamp,
    });
  }

  async function planInternal(
    ownerId: string,
    workspaceId: string,
    projectPathValue: string | null = null,
  ): Promise<DependencyInstallRecord> {
    const projectPath = safeProjectPath(projectPathValue);
    const inspection = await inspectInternal(ownerId, workspaceId, projectPath);
    const env = getServerEnv();
    const installerStatus = await installer.status();
    const lifecycleScripts = ['preinstall', 'install', 'postinstall', 'prepare'].filter(
      (name) => typeof inspection.scripts[name] === 'string',
    );
    const timestamp = now().toISOString();
    const plan = {
      workspaceId,
      frameworkId: inspection.selected?.id ?? null,
      packageManager: 'npm',
      registry: env.A_E_DEPENDENCY_REGISTRY,
      projectPath: projectPath || '.',
      lockfiles: inspection.lockfiles,
      lifecycleScripts,
      installCommand: `npm install --ignore-scripts --no-audit --no-fund --registry ${env.A_E_DEPENDENCY_REGISTRY}`,
      network: env.A_E_DEPENDENCY_NETWORK,
      manifestPath: inspection.manifestPath,
      approvalRequired: true,
      installable: installerStatus.state === 'ready' && inspection.manifestPath !== null,
      blockedReason: installerStatus.state !== 'ready' ? installerStatus.detail : null,
      notes: [
        'Lifecycle scripts are never executed by the installer.',
        'The registry must be https://registry.npmjs.org; arbitrary registries are rejected.',
        'Dependencies are installed inside a resource-limited Docker container, never on the A E host.',
      ],
    };
    const record = await repository.createDependency({
      id: randomUUID(),
      ownerId,
      workspaceId,
      status: installerStatus.state === 'ready' ? 'planned' : 'blocked',
      packageManager: 'npm',
      registry: env.A_E_DEPENDENCY_REGISTRY,
      projectPath: projectPath || '.',
      plan,
      processId: null,
      lockfileHash: null,
      stdout: '',
      stderr: '',
      errorCode: installerStatus.state === 'ready' ? null : 'installer_blocked',
      errorDetail: installerStatus.state === 'ready' ? null : installerStatus.detail,
      createdAt: timestamp,
      updatedAt: timestamp,
    });
    publish(WATERFLOW_TOPICS.developmentDependencyPlanCreated, {
      workspaceId,
      installId: record.id,
      frameworkId: inspection.selected?.id ?? null,
      installable: plan.installable,
    });
    await development.audit(ownerId, workspaceId, 'development.dependency.plan', 'completed', {
      installId: record.id,
      installable: plan.installable,
    });
    return record;
  }

  return {
    catalogue() {
      return { frameworks: frameworkCatalogue(), templates: templateCatalogue() };
    },

    async inspect(ownerId, workspaceId) {
      const inspection = await inspectInternal(ownerId, workspaceId);
      await saveProfile(ownerId, workspaceId, inspection, null);
      if (inspection.selected) {
        publish(WATERFLOW_TOPICS.developmentFrameworkDetected, {
          workspaceId,
          frameworkId: inspection.selected.id,
          version: inspection.selected.version,
        });
      } else if (inspection.detected.length > 0) {
        publish(WATERFLOW_TOPICS.developmentFrameworkUnsupported, {
          workspaceId,
          detected: inspection.detected.map((entry) => entry.id),
        });
      }
      return publicInspection(inspection);
    },

    async scaffold(ownerId, workspaceId, templateId, taskId = null) {
      const workspace = await requireWorkspace(ownerId, workspaceId);
      const template = scaffoldTemplate(templateId);
      if (!template) throw new ValidationError('That project template is not supported.');
      const existingFiles = await development.listFiles(ownerId, workspace.id);
      if (existingFiles.length > 0) {
        throw new ConflictError('Scaffolding requires an empty workspace.');
      }
      const created: string[] = [];
      try {
        for (const file of templateFiles(template)) {
          const record = await development.createFile(ownerId, workspace.id, {
            path: file.path,
            content: file.content,
            taskId,
          });
          created.push(record.path);
        }
      } catch (error) {
        throw new ConflictError(
          `Scaffolding stopped after ${created.length} file(s): ${error instanceof Error ? error.message : 'unknown error'}`,
        );
      }
      const inspection = await inspectInternal(ownerId, workspace.id);
      await saveProfile(ownerId, workspace.id, inspection, template.id);
      publish(WATERFLOW_TOPICS.developmentProjectScaffolded, {
        workspaceId: workspace.id,
        templateId: template.id,
        frameworkId: template.frameworkId,
        fileCount: created.length,
      });
      await development.audit(
        ownerId,
        workspace.id,
        'development.project.scaffolded',
        'completed',
        {
          templateId: template.id,
          fileCount: created.length,
        },
        null,
        taskId,
      );
      const { files: _files, ...templateSummary } = template;
      return {
        inspection: publicInspection(inspection),
        template: templateSummary,
        files: created,
      };
    },

    async planDependencies(ownerId, workspaceId, projectPath) {
      await requireWorkspace(ownerId, workspaceId);
      return planInternal(ownerId, workspaceId, projectPath ?? null);
    },

    async installDependencies(ownerId, workspaceId, input) {
      const workspace = await requireWorkspace(ownerId, workspaceId);
      if (input.confirm !== true) {
        throw new ValidationError('Dependency installation requires explicit confirmation.');
      }
      const plan = input.planId
        ? await repository.getDependency(ownerId, input.planId)
        : await planInternal(ownerId, workspaceId, input.projectPath ?? null);
      if (!plan || plan.workspaceId !== workspaceId) {
        throw new NotFoundError('Dependency installation plan not found.');
      }
      if (plan.status === 'blocked') return plan;
      if (plan.status === 'completed') return plan;
      const installerStatus = await installer.status();
      if (installerStatus.state !== 'ready') {
        return (
          (await repository.updateDependency(ownerId, plan.id, {
            status: 'blocked',
            errorCode: 'installer_blocked',
            errorDetail: installerStatus.detail,
          })) ?? plan
        );
      }
      const timestamp = now().toISOString();
      const processId = randomUUID();
      const projectPath = safeProjectPath(input.projectPath ?? plan.projectPath) || '.';
      const process = await developmentRepository.createProcess(ownerId, {
        id: processId,
        workspaceId,
        planId: null,
        taskId: null,
        commandId: 'dependencies.install',
        executable: 'npm',
        args: [
          'install',
          '--ignore-scripts',
          '--no-audit',
          '--no-fund',
          '--registry',
          plan.registry,
        ],
        status: 'running',
        exitCode: null,
        stdout: '',
        stderr: '',
        stdoutTruncated: false,
        stderrTruncated: false,
        timeoutMs: getServerEnv().A_E_DEPENDENCY_TIMEOUT_MS,
        memoryMb: getServerEnv().A_E_DEPENDENCY_MEMORY_MB,
        cpuLimit: getServerEnv().A_E_DEPENDENCY_CPUS,
        startedAt: timestamp,
        finishedAt: null,
        lastOutputAt: timestamp,
        errorCode: null,
        errorDetail: null,
        idempotencyKey: null,
        correlationId: randomUUID(),
        createdAt: timestamp,
        updatedAt: timestamp,
      });
      const running = await repository.updateDependency(ownerId, plan.id, {
        status: 'running',
        processId,
        projectPath,
      });
      publish(WATERFLOW_TOPICS.developmentDependencyInstallStarted, {
        workspaceId,
        installId: plan.id,
        processId,
      });
      await development.audit(
        ownerId,
        workspaceId,
        'development.dependency.install.started',
        'allowed',
        {
          installId: plan.id,
          processId,
        },
      );
      const result = await installer.install({
        workspaceRoot: environment.workspaceRoot(ownerId, workspace.id),
        projectPath,
        processId,
        registry: plan.registry,
      });
      const finishedAt = now().toISOString();
      const completed = result.exitCode === 0 && !result.timedOut;
      await developmentRepository.updateProcess(ownerId, process.id, {
        status: completed ? 'completed' : result.timedOut ? 'timed_out' : 'failed',
        exitCode: result.exitCode,
        stdout: result.stdout,
        stderr: result.stderr,
        finishedAt,
        lastOutputAt: finishedAt,
        errorCode: completed ? null : result.timedOut ? 'install_timeout' : 'install_failed',
        errorDetail: completed
          ? null
          : result.timedOut
            ? 'Dependency installation timed out.'
            : 'Dependency installation failed.',
      });
      const updated = await repository.updateDependency(ownerId, plan.id, {
        status: completed ? 'completed' : 'failed',
        processId,
        lockfileHash: result.lockfileHash,
        stdout: result.stdout,
        stderr: result.stderr,
        errorCode: completed ? null : result.timedOut ? 'install_timeout' : 'install_failed',
        errorDetail: completed
          ? null
          : result.timedOut
            ? 'Dependency installation timed out.'
            : 'Dependency installation failed.',
        updatedAt: finishedAt,
      });
      publish(
        completed
          ? WATERFLOW_TOPICS.developmentDependencyInstallCompleted
          : WATERFLOW_TOPICS.developmentDependencyInstallFailed,
        { workspaceId, installId: plan.id, processId, lockfileHash: result.lockfileHash },
      );
      await development.audit(
        ownerId,
        workspaceId,
        completed
          ? 'development.dependency.install.completed'
          : 'development.dependency.install.failed',
        completed ? 'completed' : 'failed',
        { installId: plan.id, processId, exitCode: result.exitCode },
      );
      return updated ?? running ?? plan;
    },

    async runBuild(ownerId, workspaceId, projectPath) {
      const workspace = await requireWorkspace(ownerId, workspaceId);
      const safePath = safeProjectPath(projectPath);
      publish(WATERFLOW_TOPICS.developmentProjectBuildStarted, { workspaceId });
      const process = await development.runCommand(ownerId, workspace.id, {
        commandId: 'project.build',
        projectPath: safePath || null,
      });
      publish(
        process.status === 'completed'
          ? WATERFLOW_TOPICS.developmentProjectBuildCompleted
          : WATERFLOW_TOPICS.developmentProjectBuildFailed,
        { workspaceId, processId: process.id, exitCode: process.exitCode },
      );
      return process;
    },

    async runTests(ownerId, workspaceId, projectPath) {
      const workspace = await requireWorkspace(ownerId, workspaceId);
      const safePath = safeProjectPath(projectPath);
      const inspection = await inspectInternal(ownerId, workspaceId, safePath);
      const process = await development.runCommand(ownerId, workspace.id, {
        commandId: 'project.test',
        projectPath: safePath || null,
      });
      const output = `${process.stdout}\n${process.stderr}`.slice(0, 128 * 1024);
      const counts = countProjectTestOutput(output);
      const started = process.startedAt ? Date.parse(process.startedAt) : null;
      const finished = process.finishedAt ? Date.parse(process.finishedAt) : null;
      const testRun = await repository.createTestRun({
        id: randomUUID(),
        ownerId,
        workspaceId,
        processId: process.id,
        commandId: 'project.test',
        frameworkId: inspection.selected?.id ?? null,
        status:
          process.status === 'completed'
            ? 'passed'
            : process.status === 'blocked'
              ? 'blocked'
              : 'failed',
        exitCode: process.exitCode,
        passedCount: counts.passed,
        failedCount: counts.failed,
        skippedCount: counts.skipped,
        durationMs: started !== null && finished !== null ? Math.max(0, finished - started) : null,
        output,
        createdAt: now().toISOString(),
      });
      publish(WATERFLOW_TOPICS.developmentProjectTestCompleted, {
        workspaceId,
        processId: process.id,
        status: testRun.status,
        passed: testRun.passedCount,
        failed: testRun.failedCount,
        skipped: testRun.skippedCount,
      });
      return { process, testRun };
    },

    async createDatabase(ownerId, workspaceId, engine) {
      const workspace = await requireWorkspace(ownerId, workspaceId);
      const timestamp = now().toISOString();
      if (engine === 'postgres') {
        const blocked = await repository.upsertDatabase({
          id: randomUUID(),
          ownerId,
          workspaceId,
          engine,
          state: 'blocked',
          relativePath: null,
          credentialRef: null,
          connectionKind: 'tcp',
          createdAt: timestamp,
          updatedAt: timestamp,
        });
        publish(WATERFLOW_TOPICS.developmentDatabaseFailed, {
          workspaceId,
          engine,
          reason: 'No isolated PostgreSQL provider is configured.',
        });
        return blocked;
      }
      if (engine !== 'sqlite') throw new ValidationError('That database engine is not supported.');
      try {
        await development.createDirectory(ownerId, workspace.id, '.ae-data');
      } catch (error) {
        if (!(error instanceof ConflictError)) throw error;
      }
      const database = await repository.upsertDatabase({
        id: randomUUID(),
        ownerId,
        workspaceId,
        engine: 'sqlite',
        state: 'ready',
        relativePath: '.ae-data/app.db',
        credentialRef: null,
        connectionKind: 'file',
        createdAt: timestamp,
        updatedAt: timestamp,
      });
      await development.audit(ownerId, workspace.id, 'development.database.created', 'completed', {
        engine,
        databaseId: database.id,
      });
      publish(WATERFLOW_TOPICS.developmentDatabaseCreated, {
        workspaceId,
        engine,
        databaseId: database.id,
      });
      publish(WATERFLOW_TOPICS.developmentDatabaseStarted, {
        workspaceId,
        engine,
        databaseId: database.id,
      });
      return database;
    },

    async listDatabases(ownerId, workspaceId) {
      await requireWorkspace(ownerId, workspaceId);
      return repository.listDatabases(ownerId, workspaceId);
    },

    async diagnose(ownerId, workspaceId, input) {
      const workspace = await requireWorkspace(ownerId, workspaceId);
      const processes = await development.listProcesses(ownerId, workspace.id);
      const failedProcess =
        (input.processId ? processes.find((process) => process.id === input.processId) : null) ??
        processes.find((process) => ['failed', 'timed_out', 'blocked'].includes(process.status)) ??
        null;
      let source = 'development.process';
      const stdout = failedProcess?.stdout ?? '';
      let stderr = failedProcess?.stderr ?? '';
      if (input.serviceId) {
        const service = await repository.getService(ownerId, input.serviceId);
        if (!service || service.workspaceId !== workspaceId)
          throw new NotFoundError('Service not found.');
        source = 'development.service';
        stderr = `${service.failureReason ?? ''}\n${stderr}`;
      }
      if (!stdout && !stderr && !failedProcess) {
        throw new ConflictError('No failed process or service evidence is available to diagnose.');
      }
      const diagnostic = normalizeDiagnostics({ source, stdout, stderr });
      const timestamp = now().toISOString();
      let report = await repository.createDebugReport({
        id: randomUUID(),
        ownerId,
        workspaceId,
        serviceId: input.serviceId ?? null,
        source,
        category: diagnostic.category,
        severity: diagnostic.severity,
        summary: diagnostic.summary,
        evidence: diagnostic as unknown as Record<string, unknown>,
        analysis: { state: 'not_requested' },
        status: 'observed',
        createdAt: timestamp,
        updatedAt: timestamp,
      });
      publish(WATERFLOW_TOPICS.developmentDebugErrorDetected, {
        workspaceId,
        reportId: report.id,
        category: report.category,
      });
      if (input.analyze) {
        const analysis = await analyseDiagnostics(diagnostic);
        report =
          (await repository.updateDebugReport(ownerId, report.id, {
            analysis: analysis as unknown as Record<string, unknown>,
            status: analysis.state === 'analysed' ? 'analysed' : 'observed',
          })) ?? report;
        publish(WATERFLOW_TOPICS.developmentDebugAnalysisCompleted, {
          workspaceId,
          reportId: report.id,
          state: analysis.state,
        });
      }
      await development.audit(ownerId, workspace.id, 'development.debug.report', 'completed', {
        reportId: report.id,
        category: report.category,
      });
      return report;
    },

    async analyse(ownerId, workspaceId, reportId) {
      await requireWorkspace(ownerId, workspaceId);
      const report = await repository.getDebugReport(ownerId, reportId);
      if (!report || report.workspaceId !== workspaceId)
        throw new NotFoundError('Debug report not found.');
      const diagnostic = report.evidence as unknown as Parameters<typeof analyseDiagnostics>[0];
      const analysis = await analyseDiagnostics(diagnostic);
      const updated = await repository.updateDebugReport(ownerId, report.id, {
        analysis: analysis as unknown as Record<string, unknown>,
        status: analysis.state === 'analysed' ? 'analysed' : report.status,
      });
      publish(WATERFLOW_TOPICS.developmentDebugAnalysisCompleted, {
        workspaceId,
        reportId: report.id,
        state: analysis.state,
      });
      return updated ?? report;
    },

    async listDebugReports(ownerId, workspaceId) {
      await requireWorkspace(ownerId, workspaceId);
      return repository.listDebugReports(ownerId, workspaceId);
    },

    async qualityReport(ownerId, workspaceId) {
      await requireWorkspace(ownerId, workspaceId);
      const inspection = await inspectInternal(ownerId, workspaceId);
      const processes = await development.listProcesses(ownerId, workspaceId);
      const latest = (commandId: string) =>
        processes.find((process) => process.commandId === commandId) ?? null;
      const build = latest('project.build');
      const typecheck = latest('project.typecheck');
      const lint = latest('project.lint');
      const tests = await repository.listTestRuns(ownerId, workspaceId, 1);
      const services = await repository.listServices(ownerId, workspaceId);
      const databases = await repository.listDatabases(ownerId, workspaceId);
      const reports = await repository.listDebugReports(ownerId, workspaceId, 5);
      const status = (process: ProcessRecord | null): string =>
        process ? (process.status === 'completed' ? 'passed' : process.status) : 'not_run';
      return {
        workspaceId,
        generatedAt: now().toISOString(),
        framework: inspection.selected,
        build: { status: status(build), processId: build?.id ?? null },
        typecheck: { status: status(typecheck), processId: typecheck?.id ?? null },
        lint: { status: status(lint), processId: lint?.id ?? null },
        test: tests[0] ?? { status: 'not_run' },
        runtime: services.map((service) => ({
          id: service.id,
          name: service.name,
          state: service.state,
          health: service.healthStatus,
        })),
        database: databases.map((database) => ({
          id: database.id,
          engine: database.engine,
          state: database.state,
        })),
        preview: {
          status: 'not_checked',
          detail: 'Create or inspect a preview through the preview API for browser evidence.',
        },
        knownFailures: reports.filter((report) => report.status !== 'dismissed'),
      };
    },

    async dashboard(ownerId, workspaceId) {
      const inspection = await this.inspect(ownerId, workspaceId);
      const profile = await repository.getProfile(ownerId, workspaceId);
      const services = await repository.listServices(ownerId, workspaceId);
      const databases = await repository.listDatabases(ownerId, workspaceId);
      const dependencies = await repository.listDependencies(ownerId, workspaceId, 5);
      const tests = await repository.listTestRuns(ownerId, workspaceId, 5);
      const debugReports = await repository.listDebugReports(ownerId, workspaceId, 5);
      const quality = await this.qualityReport(ownerId, workspaceId);
      return {
        inspection,
        profile,
        services,
        databases,
        dependencies,
        tests,
        debugReports,
        quality,
        frameworks: supportedFrameworks().map((framework) => ({
          id: framework.id,
          displayName: framework.displayName,
          category: framework.category,
          versions: framework.versions,
          limitations: framework.limitations,
        })),
        templates: templateCatalogue(),
      };
    },
  };
}

let service: ProjectService | null = null;

export function getProjectService(): ProjectService {
  service ??= createProjectService();
  return service;
}

export function resetProjectServiceForTests(): void {
  service = null;
}

export function supportedTemplateIds(): string[] {
  return SCAFFOLD_TEMPLATES.map((template) => template.id);
}

export function frameworkForTemplate(templateId: string): string | null {
  return scaffoldTemplate(templateId)?.frameworkId ?? null;
}

export function frameworkDisplayName(frameworkId: string): string | null {
  return frameworkById(frameworkId)?.displayName ?? null;
}

export function databaseDirectory(root: string): string {
  return path.join(root, '.ae-data');
}

export async function ensureDatabaseDirectory(root: string): Promise<void> {
  await mkdir(path.join(root, '.ae-data'), { recursive: true, mode: 0o700 });
}
