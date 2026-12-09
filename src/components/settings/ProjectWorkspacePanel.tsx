'use client';

import { useCallback, useEffect, useState } from 'react';

import { ApiError, api } from '@/lib/client/api';
import { StatusPill } from '@/components/ui/StatusPill';

interface ProjectInspection {
  selected: { id: string; displayName: string; version: string | null } | null;
  detected: Array<{ id: string; displayName: string; status: string; version: string | null }>;
  conflicts: Array<{ kind: string; message: string }>;
  notes: string[];
  scripts: Record<string, string>;
  lockfiles: string[];
  envKeys: string[];
  hasTests: boolean;
  buildOutputs: string[];
}

interface ServiceRecord {
  id: string;
  name: string;
  frameworkId: string;
  projectPath: string;
  state: string;
  healthStatus: string;
  failureReason: string | null;
}

interface DatabaseRecord {
  id: string;
  engine: string;
  state: string;
  relativePath: string | null;
}

interface DependencyRecord {
  id: string;
  status: string;
  registry: string;
  plan: Record<string, unknown>;
  errorDetail: string | null;
}

interface TestRunRecord {
  id: string;
  status: string;
  passedCount: number | null;
  failedCount: number | null;
  skippedCount: number | null;
}

interface DebugReportRecord {
  id: string;
  category: string;
  severity: string;
  summary: string;
  status: string;
}

interface ProjectDashboard {
  inspection: ProjectInspection;
  services: ServiceRecord[];
  databases: DatabaseRecord[];
  dependencies: DependencyRecord[];
  tests: TestRunRecord[];
  debugReports: DebugReportRecord[];
  quality: {
    build: { status: string };
    typecheck: { status: string };
    lint: { status: string };
    test: { status: string };
    runtime: Array<{ id: string; name: string; state: string; health: string }>;
  };
  templates: Array<{ id: string; displayName: string; description: string }>;
}

function errorMessage(error: unknown): string {
  return error instanceof ApiError ? error.message : 'The project request failed.';
}

export function ProjectWorkspacePanel({
  workspaceId,
  active,
}: {
  workspaceId: string;
  active: boolean;
}) {
  const [project, setProject] = useState<ProjectDashboard | null>(null);
  const [templateId, setTemplateId] = useState('react-vite-ts');
  const [serviceName, setServiceName] = useState('backend');
  const [servicePath, setServicePath] = useState('.');
  const [preview, setPreview] = useState<{ url: string; serviceId: string | null } | null>(null);
  const [plan, setPlan] = useState<DependencyRecord | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    try {
      const result = await api.get<{ project: ProjectDashboard }>(
        `/api/development/workspaces/${workspaceId}/project`,
      );
      setProject(result.project);
    } catch (caught) {
      setError(errorMessage(caught));
    }
  }, [workspaceId]);

  useEffect(() => {
    queueMicrotask(() => {
      void refresh();
    });
  }, [refresh]);

  async function run(action: () => Promise<string>) {
    if (busy) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      setNotice(await action());
      await refresh();
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setBusy(false);
    }
  }

  async function scaffold() {
    await run(async () => {
      const result = await api.post<{ inspection: ProjectInspection }>(
        `/api/development/workspaces/${workspaceId}/project/scaffold`,
        { templateId },
      );
      return `Template created. Detected: ${result.inspection.selected?.displayName ?? 'no supported framework'}.`;
    });
  }

  async function planDependencies() {
    await run(async () => {
      const result = await api.post<{ plan: DependencyRecord }>(
        `/api/development/workspaces/${workspaceId}/project/dependencies`,
        {},
      );
      setPlan(result.plan);
      return result.plan.status === 'blocked'
        ? `Dependency installation is blocked: ${result.plan.errorDetail ?? 'installer unavailable'}.`
        : 'Dependency plan created. Installation still requires a separate confirmation.';
    });
  }

  async function installDependencies() {
    if (!plan) return;
    await run(async () => {
      const result = await api.post<{ install: DependencyRecord }>(
        `/api/development/workspaces/${workspaceId}/project/dependencies/install`,
        { planId: plan.id, confirm: true },
      );
      return result.install.status === 'completed'
        ? 'Dependencies installed with lifecycle scripts disabled.'
        : `Dependency installation ${result.install.status}: ${result.install.errorDetail ?? 'review the installer output.'}`;
    });
  }

  async function build() {
    await run(async () => {
      const result = await api.post<{ process: { status: string; exitCode: number | null } }>(
        `/api/development/workspaces/${workspaceId}/project/build`,
        {},
      );
      return `Build ${result.process.status}${result.process.exitCode === null ? '' : ` with exit ${result.process.exitCode}`}.`;
    });
  }

  async function test() {
    await run(async () => {
      const result = await api.post<{ testRun: TestRunRecord }>(
        `/api/development/workspaces/${workspaceId}/project/tests`,
        {},
      );
      return `Tests ${result.testRun.status}: ${result.testRun.passedCount ?? 'unknown'} passed, ${result.testRun.failedCount ?? 'unknown'} failed, ${result.testRun.skippedCount ?? 'unknown'} skipped.`;
    });
  }

  async function createDatabase(engine: 'sqlite' | 'postgres') {
    await run(async () => {
      const result = await api.post<{ database: DatabaseRecord }>(
        `/api/development/workspaces/${workspaceId}/project/databases`,
        { engine },
      );
      return `${engine} database ${result.database.state}${result.database.relativePath ? ` at ${result.database.relativePath}` : ''}.`;
    });
  }

  async function createService() {
    await run(async () => {
      const result = await api.post<{ service: ServiceRecord }>('/api/services', {
        workspaceId,
        name: serviceName,
        serviceType: 'backend',
        frameworkId: 'express-ts',
        projectPath: servicePath,
      });
      return `Service ${result.service.name} created in state ${result.service.state}.`;
    });
  }

  async function createPreview(service?: ServiceRecord) {
    await run(async () => {
      const result = await api.post<{
        previewUrl: string;
        preview: { id: string };
      }>('/api/previews', {
        workspaceId,
        serviceId: service?.id,
        expiresMinutes: 30,
      });
      setPreview({ url: result.previewUrl, serviceId: service?.id ?? null });
      return service
        ? `Preview created with ${service.name} attached.`
        : 'Preview created from the verified static build.';
    });
  }

  async function serviceAction(service: ServiceRecord, action: 'start' | 'stop') {
    await run(async () => {
      const result = await api.post<{ service: ServiceRecord }>(
        `/api/services/${service.id}/${action}`,
        {},
      );
      return `Service ${result.service.name} is ${result.service.state} (health ${result.service.healthStatus}).`;
    });
  }

  async function diagnose() {
    await run(async () => {
      const result = await api.post<{ report: DebugReportRecord }>(
        `/api/development/workspaces/${workspaceId}/project/debug`,
        { analyze: false },
      );
      return `Debug report created: ${result.report.summary}`;
    });
  }

  if (!project) {
    return (
      <div className="ae-card">
        <h3 className="ae-card__title">Project</h3>
        <p className="ae-fineprint">Inspecting project files…</p>
      </div>
    );
  }

  const inspection = project.inspection;
  return (
    <div className="ae-card ae-project">
      <div className="ae-inline" style={{ justifyContent: 'space-between' }}>
        <div>
          <h3 className="ae-card__title">Project</h3>
          <p className="ae-fineprint">
            {inspection.selected
              ? `${inspection.selected.displayName} ${inspection.selected.version ?? ''}`
              : 'No supported framework selected'}
            {' · '}
            {inspection.lockfiles.length > 0 ? inspection.lockfiles.join(', ') : 'no lockfile'}
          </p>
        </div>
        <StatusPill tone={inspection.selected ? 'positive' : 'warning'}>
          {inspection.selected ? 'detected' : 'needs setup'}
        </StatusPill>
      </div>

      {error ? (
        <p className="ae-error" role="alert">
          {error}
        </p>
      ) : null}
      {notice ? (
        <p className="ae-notice" role="status">
          {notice}
        </p>
      ) : null}

      {inspection.conflicts.length > 0 ? (
        <ul className="ae-list ae-list--tight">
          {inspection.conflicts.map((conflict) => (
            <li key={`${conflict.kind}-${conflict.message}`}>{conflict.message}</li>
          ))}
        </ul>
      ) : null}

      <div className="ae-project__actions">
        <label className="ae-field">
          <span className="ae-field__label">Template</span>
          <select
            className="ae-input"
            value={templateId}
            onChange={(event) => setTemplateId(event.target.value)}
          >
            {project.templates.map((template) => (
              <option key={template.id} value={template.id}>
                {template.displayName}
              </option>
            ))}
          </select>
        </label>
        <button
          type="button"
          className="ae-button ae-button--sm"
          onClick={() => void scaffold()}
          disabled={busy || !active}
        >
          Create template
        </button>
        <button
          type="button"
          className="ae-button ae-button--sm"
          onClick={() => void planDependencies()}
          disabled={busy || !active}
        >
          Plan dependencies
        </button>
        <button
          type="button"
          className="ae-button ae-button--sm ae-button--primary"
          onClick={() => void installDependencies()}
          disabled={busy || !active || !plan || plan.status === 'blocked'}
        >
          Install dependencies
        </button>
        <button
          type="button"
          className="ae-button ae-button--sm"
          onClick={() => void build()}
          disabled={busy || !active}
        >
          Build
        </button>
        <button
          type="button"
          className="ae-button ae-button--sm"
          onClick={() => void test()}
          disabled={busy || !active}
        >
          Run tests
        </button>
        <button
          type="button"
          className="ae-button ae-button--sm"
          onClick={() => void createDatabase('sqlite')}
          disabled={busy || !active}
        >
          Create SQLite database
        </button>
        <button
          type="button"
          className="ae-button ae-button--sm ae-button--quiet"
          onClick={() => void createDatabase('postgres')}
          disabled={busy || !active}
        >
          Check PostgreSQL contract
        </button>
        <button
          type="button"
          className="ae-button ae-button--sm"
          onClick={() => void diagnose()}
          disabled={busy || !active}
        >
          Diagnose latest failure
        </button>
      </div>

      <div className="ae-project__grid">
        <section>
          <h4 className="ae-dev__subhead">Quality</h4>
          <ul className="ae-list ae-list--tight">
            <li>Build: {project.quality.build.status}</li>
            <li>Typecheck: {project.quality.typecheck.status}</li>
            <li>Lint: {project.quality.lint.status}</li>
            <li>Test: {project.quality.test.status}</li>
          </ul>
        </section>
        <section>
          <h4 className="ae-dev__subhead">Services</h4>
          <label className="ae-field">
            <span className="ae-field__label">Service name</span>
            <input
              className="ae-input"
              value={serviceName}
              onChange={(event) => setServiceName(event.target.value)}
              maxLength={80}
            />
          </label>
          <label className="ae-field">
            <span className="ae-field__label">Service project path</span>
            <input
              className="ae-input"
              value={servicePath}
              onChange={(event) => setServicePath(event.target.value)}
              maxLength={200}
              placeholder="."
            />
          </label>
          <button
            type="button"
            className="ae-button ae-button--sm"
            onClick={() => void createService()}
            disabled={busy || !active}
          >
            Create Express service
          </button>
          {project.services.length === 0 ? (
            <p className="ae-fineprint">No service has been created.</p>
          ) : (
            <ul className="ae-list ae-list--tight">
              {project.services.map((service) => (
                <li key={service.id}>
                  <span>
                    {service.name} · {service.state} · health {service.healthStatus}
                  </span>
                  <span className="ae-inline">
                    <button
                      type="button"
                      className="ae-message__action"
                      onClick={() => void serviceAction(service, 'start')}
                      disabled={busy || service.state === 'healthy'}
                    >
                      Start
                    </button>
                    <button
                      type="button"
                      className="ae-message__action"
                      onClick={() => void serviceAction(service, 'stop')}
                      disabled={busy || service.state === 'stopped'}
                    >
                      Stop
                    </button>
                    <button
                      type="button"
                      className="ae-message__action"
                      onClick={() => void createPreview(service)}
                      disabled={busy || service.state !== 'healthy'}
                    >
                      Preview
                    </button>
                  </span>
                  {service.failureReason ? (
                    <span className="ae-fineprint"> {service.failureReason}</span>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
        </section>
        <section>
          <h4 className="ae-dev__subhead">Preview</h4>
          <button
            type="button"
            className="ae-button ae-button--sm"
            onClick={() => void createPreview()}
            disabled={busy || !active}
          >
            Create static preview
          </button>
          {preview ? (
            <p className="ae-fineprint">
              <a href={preview.url} target="_blank" rel="noopener noreferrer">
                Open preview
              </a>
              {preview.serviceId ? ' · service API proxied at /api/' : ''}
            </p>
          ) : (
            <p className="ae-fineprint">No preview created in this session.</p>
          )}
        </section>
        <section>
          <h4 className="ae-dev__subhead">Databases</h4>
          {project.databases.length === 0 ? (
            <p className="ae-fineprint">No database record.</p>
          ) : (
            <ul className="ae-list ae-list--tight">
              {project.databases.map((database) => (
                <li key={database.id}>
                  {database.engine} · {database.state}
                  {database.relativePath ? ` · ${database.relativePath}` : ''}
                </li>
              ))}
            </ul>
          )}
        </section>
        <section>
          <h4 className="ae-dev__subhead">Recent tests</h4>
          {project.tests.length === 0 ? (
            <p className="ae-fineprint">No test run recorded.</p>
          ) : (
            <ul className="ae-list ae-list--tight">
              {project.tests.map((run) => (
                <li key={run.id}>
                  {run.status} · {run.passedCount ?? '?'} passed · {run.failedCount ?? '?'} failed
                </li>
              ))}
            </ul>
          )}
        </section>
        <section>
          <h4 className="ae-dev__subhead">Recent debug evidence</h4>
          {project.debugReports.length === 0 ? (
            <p className="ae-fineprint">No debug report recorded.</p>
          ) : (
            <ul className="ae-list ae-list--tight">
              {project.debugReports.map((report) => (
                <li key={report.id}>
                  {report.severity} · {report.category} · {report.summary}
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}
