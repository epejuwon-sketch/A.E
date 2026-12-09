'use client';

import { useEffect, useMemo, useState } from 'react';

import { ApiError, api } from '@/lib/client/api';
import type {
  CloudBuild,
  CloudProject,
  CloudRunService,
  CloudStatus,
} from '@/lib/modules/google-cloud';
import type { JobRecord } from '@/lib/modules/jobs/types';

const JOB_STATUS: Record<string, string> = {
  queued: 'Queued',
  awaiting_approval: 'Awaiting approval',
  running: 'Running',
  retry_waiting: 'Retry scheduled',
  completed: 'Completed',
  failed: 'Failed',
  cancelled: 'Cancelled',
  expired: 'Expired',
  paused: 'Paused',
};

function shortDate(value: string | null | undefined): string {
  if (!value) return 'No timestamp';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString();
}

function jobDetail(job: JobRecord): string {
  return (
    job.resultSummary?.trim() ||
    job.lastErrorDetail?.trim() ||
    (job.status === 'awaiting_approval'
      ? 'Waiting for exact owner approval.'
      : 'No provider detail yet.')
  );
}

function jobResult(job: JobRecord): string {
  return job.result ? JSON.stringify(job.result, null, 2) : '';
}

function base64File(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('The file could not be read.'));
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const encoded = result.includes(',') ? result.slice(result.indexOf(',') + 1) : result;
      if (!encoded) reject(new Error('The file was empty.'));
      else resolve(encoded);
    };
    reader.readAsDataURL(file);
  });
}

export function GoogleCloudPanel({
  initialStatus,
  initialJobs,
}: {
  initialStatus: CloudStatus;
  initialJobs: JobRecord[];
}) {
  const [status, setStatus] = useState(initialStatus);
  const [jobs, setJobs] = useState(initialJobs);
  const [projects, setProjects] = useState<CloudProject[]>([]);
  const [projectId, setProjectId] = useState('');
  const [region, setRegion] = useState('us-central1');
  const [serviceName, setServiceName] = useState('');
  const [bucket, setBucket] = useState('');
  const [objectName, setObjectName] = useState('');
  const [documentPath, setDocumentPath] = useState('');
  const [logFilter, setLogFilter] = useState('');
  const [severity, setSeverity] = useState('ERROR');
  const [image, setImage] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [contentType, setContentType] = useState('text/plain');
  const [buildStep, setBuildStep] = useState('gcr.io/cloud-builders/docker');
  const [buildArgs, setBuildArgs] = useState('["build","-t","$IMAGE","."]');
  const [pending, setPending] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [resultLabel, setResultLabel] = useState('');
  const [result, setResult] = useState<unknown>(null);

  const ready = status.services.filter((service) => service.runtimeAvailability === 'ready');
  const waiting = useMemo(
    () =>
      jobs.some((job) =>
        ['queued', 'awaiting_approval', 'running', 'retry_waiting'].includes(job.status),
      ),
    [jobs],
  );

  useEffect(() => {
    if (!waiting) return;
    const timer = window.setInterval(() => void refreshJobs(), 5_000);
    return () => window.clearInterval(timer);
  }, [waiting]);

  async function refreshStatus(): Promise<void> {
    const response = await api.get<{ status: CloudStatus }>('/api/cloud/status');
    setStatus(response.status);
  }

  async function refreshJobs(): Promise<void> {
    try {
      const response = await api.get<{ jobs: JobRecord[] }>('/api/cloud/jobs?limit=20');
      setJobs(response.jobs);
    } catch {
      // Keep the last confirmed operations list.
    }
  }

  async function verifyOperations(): Promise<void> {
    if (pending) return;
    setPending('verify');
    setError(null);
    setMessage(null);
    try {
      const response = await api.post<{ result: { verified: boolean; detail: string } }>(
        '/api/cloud/verify',
        { operations: true },
      );
      setMessage(response.result.detail);
      await refreshStatus();
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'Verification could not run.');
    } finally {
      setPending(null);
    }
  }

  async function verifyReadService(serviceId: string): Promise<void> {
    if (pending) return;
    setPending(`verify:${serviceId}`);
    setError(null);
    setMessage(null);
    try {
      const response = await api.post<{ result: { verified: boolean; detail: string } }>(
        '/api/cloud/verify',
        {
          serviceId,
          ...(projectId.trim() ? { projectId: projectId.trim() } : {}),
          ...(region.trim() ? { region: region.trim() } : {}),
          ...(serviceName.trim() ? { serviceName: serviceName.trim() } : {}),
        },
      );
      setMessage(response.result.detail);
      await refreshStatus();
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'Verification could not run.');
    } finally {
      setPending(null);
    }
  }

  async function loadProjects(): Promise<void> {
    if (pending) return;
    setPending('projects');
    setError(null);
    try {
      const response = await api.get<{ result: { items: CloudProject[] } }>(
        '/api/cloud/projects?pageSize=25',
      );
      setProjects(response.result.items);
      setMessage(`Google returned ${response.result.items.length} accessible project(s).`);
      if (!projectId && response.result.items[0]) setProjectId(response.result.items[0].projectId);
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'Projects could not be listed.');
    } finally {
      setPending(null);
    }
  }

  async function read(
    label: string,
    path: string,
    select: (data: unknown) => unknown = (data) => data,
  ): Promise<void> {
    if (pending) return;
    setPending(label);
    setError(null);
    setMessage(null);
    try {
      const response = await api.get<{ result: unknown }>(path);
      setResultLabel(label);
      setResult(select(response.result));
      setMessage('Provider evidence returned. Missing data is not a healthy signal.');
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : `${label} could not be read.`);
    } finally {
      setPending(null);
    }
  }

  function projectQuery(extra: Record<string, string> = {}): string {
    const params = new URLSearchParams({ projectId, ...extra });
    return params.toString();
  }

  async function inspectProject(): Promise<void> {
    if (!projectId.trim()) {
      setError('Enter or choose a project ID first.');
      return;
    }
    await read('Project inspection', `/api/cloud/projects/${encodeURIComponent(projectId.trim())}`);
  }

  async function inspectResources(): Promise<void> {
    await read(
      'Resource inventory',
      `/api/cloud/resources?${projectQuery(region.trim() ? { region: region.trim() } : {})}`,
    );
  }

  async function listRun(): Promise<void> {
    await read(
      'Cloud Run services',
      `/api/cloud/run?${projectQuery({ region: region.trim() })}`,
      (data) => (data as { items?: CloudRunService[] }).items ?? data,
    );
  }

  async function listBuilds(): Promise<void> {
    await read(
      'Cloud Build history',
      `/api/cloud/builds?${projectQuery()}`,
      (data) => (data as { items?: CloudBuild[] }).items ?? data,
    );
  }

  async function incident(): Promise<void> {
    const extra: Record<string, string> = { kind: 'deployment' };
    if (region.trim()) extra.region = region.trim();
    if (serviceName.trim()) extra.serviceName = serviceName.trim();
    await read('Deployment investigation', `/api/cloud/incidents?${projectQuery(extra)}`);
  }

  async function queueDeploy(): Promise<void> {
    await queueJob(
      'google.cloud.run.deploy',
      {
        projectId: projectId.trim(),
        region: region.trim(),
        serviceName: serviceName.trim(),
        image: image.trim(),
      },
      'deploy',
    );
  }

  async function queueUpload(): Promise<void> {
    if (!file) {
      setError('Choose a file to upload.');
      return;
    }
    if (file.size > 2_000_000) {
      setError(
        'The owner UI caps uploads at 2 MB. Larger transfers need a separate approved design.',
      );
      return;
    }
    setError(null);
    try {
      const contentBase64 = await base64File(file);
      await queueJob(
        'google.cloud.storage.upload',
        {
          bucket: bucket.trim(),
          objectName: objectName.trim(),
          contentType,
          contentBase64,
        },
        'upload',
      );
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'The upload could not be queued.');
      setPending(null);
    }
  }

  async function queueBuild(): Promise<void> {
    let args: string[] = [];
    try {
      const parsed: unknown = JSON.parse(buildArgs);
      if (!Array.isArray(parsed)) {
        throw new Error('Build arguments must be a JSON string array.');
      }
      args = parsed.map((entry: unknown) => {
        if (typeof entry !== 'string') {
          throw new Error('Build arguments must be a JSON string array.');
        }
        return entry;
      });
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Build arguments are invalid.');
      return;
    }
    await queueJob(
      'google.cloud.builds.create',
      {
        projectId: projectId.trim(),
        source: { storage: { bucket: bucket.trim(), object: objectName.trim() } },
        steps: [{ name: buildStep.trim(), args }],
        images: image.trim() ? [image.trim()] : undefined,
      },
      'build',
    );
  }

  async function queueJob(
    operation: string,
    input: Record<string, unknown>,
    label: string,
  ): Promise<void> {
    if (pending) return;
    setPending(label);
    setError(null);
    setMessage(null);
    try {
      const response = await api.post<{ job: JobRecord }>('/api/cloud/jobs', {
        operation,
        input,
        idempotencyKey: `cloud:${operation}:${crypto.randomUUID()}`,
      });
      setMessage(
        response.job.approvalRequired
          ? 'Created a durable operation awaiting exact owner approval. It has not run yet.'
          : 'Created a durable operation.',
      );
      await refreshJobs();
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'The operation could not be queued.');
    } finally {
      setPending(null);
    }
  }

  async function decide(job: JobRecord, action: 'approve' | 'reject'): Promise<void> {
    if (pending) return;
    setPending(job.id);
    setError(null);
    try {
      await api.post(`/api/jobs/${job.id}/actions`, {
        action,
        reason: action === 'reject' ? 'Owner declined the Cloud operation.' : undefined,
      });
      await refreshJobs();
      setMessage(
        action === 'approve'
          ? 'Approved for this exact payload. Verification will follow execution.'
          : 'Rejected.',
      );
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'The decision could not be saved.');
    } finally {
      setPending(null);
    }
  }

  return (
    <section className="ae-card ae-personal" id="google-cloud" aria-labelledby="cloud-title">
      <div className="ae-personal__head">
        <div>
          <p className="ae-eyebrow">Cloud operations</p>
          <h2 className="ae-card__title" id="cloud-title">
            Google Cloud & Firebase
          </h2>
          <p className="ae-card__body">
            Owner-scoped reads use Google OAuth. Deployments, uploads, deletes and builds require a
            separate operations service account and exact approval. Project metadata is not proof of
            application health.
          </p>
        </div>
        <button
          className="ae-button ae-button--sm"
          type="button"
          onClick={() => void verifyOperations()}
          disabled={pending !== null}
        >
          {pending === 'verify' ? 'Verifying…' : 'Verify operations credential'}
        </button>
      </div>

      <ul className="ae-personal__services" aria-label="Cloud service readiness">
        {status.services.map((service) => (
          <li key={service.id} className="ae-personal__service">
            <span>{service.name}</span>
            <span
              className={`ae-pill ae-pill--${service.runtimeAvailability === 'ready' ? 'positive' : 'warning'}`}
            >
              {service.verified ? 'Verified' : service.runtimeAvailability}
            </span>
            <button
              className="ae-button ae-button--sm ae-button--quiet"
              type="button"
              onClick={() => void verifyReadService(service.id)}
              disabled={
                pending !== null ||
                (!projectId.trim() && service.id !== 'google-cloud' && service.id !== 'firebase')
              }
            >
              {pending === `verify:${service.id}` ? 'Verifying…' : 'Verify'}
            </button>
            <small>{service.detail}</small>
          </li>
        ))}
      </ul>

      <div className="ae-personal__briefing">
        <h3>Credential state</h3>
        <p>
          Owner account: {status.account.email ?? 'not connected'} · Operations service account:{' '}
          {status.serviceAccount.configured
            ? `${status.serviceAccount.emailMasked ?? 'configured'} (${status.serviceAccount.projectId ?? 'project unknown'})`
            : 'not configured'}
        </p>
        <p>
          {status.projectAllowlist.enforced
            ? `Project allowlist enforced (${status.projectAllowlist.count} project(s)).`
            : 'No project allowlist is configured. Reads still depend on the actual Google permissions.'}
        </p>
        <p>
          Checked {shortDate(status.checkedAt)}. {ready.length} service(s) ready.
        </p>
      </div>

      {error ? <p className="ae-alert ae-alert--error">{error}</p> : null}
      {message ? <p className="ae-alert ae-alert--info">{message}</p> : null}

      <details className="ae-personal__panel" open>
        <summary>Projects and read evidence</summary>
        <div className="ae-personal__actions">
          <button
            className="ae-button ae-button--sm ae-button--quiet"
            type="button"
            onClick={() => void loadProjects()}
            disabled={pending !== null}
          >
            {pending === 'projects' ? 'Listing…' : 'List accessible projects'}
          </button>
          {projects.map((project) => (
            <button
              key={project.projectId}
              className="ae-button ae-button--sm ae-button--quiet"
              type="button"
              onClick={() => setProjectId(project.projectId)}
            >
              {project.displayName || project.projectId}
            </button>
          ))}
        </div>
        <form
          className="ae-personal__form"
          onSubmit={(event) => {
            event.preventDefault();
            void inspectProject();
          }}
        >
          <label className="ae-field">
            <span className="ae-field__label">Project ID</span>
            <input
              className="ae-input"
              value={projectId}
              onChange={(event) => setProjectId(event.target.value)}
              placeholder="my-project"
              required
            />
          </label>
          <label className="ae-field">
            <span className="ae-field__label">Region (no default is assumed)</span>
            <input
              className="ae-input"
              value={region}
              onChange={(event) => setRegion(event.target.value)}
              placeholder="us-central1"
            />
          </label>
          <label className="ae-field">
            <span className="ae-field__label">Cloud Run service</span>
            <input
              className="ae-input"
              value={serviceName}
              onChange={(event) => setServiceName(event.target.value)}
              placeholder="my-service"
            />
          </label>
          <button className="ae-button ae-button--sm" type="submit" disabled={pending !== null}>
            Inspect project
          </button>
        </form>
        <div className="ae-personal__actions">
          <button
            className="ae-button ae-button--sm ae-button--quiet"
            type="button"
            onClick={() => void inspectResources()}
            disabled={pending !== null || !projectId.trim()}
          >
            Resources
          </button>
          <button
            className="ae-button ae-button--sm ae-button--quiet"
            type="button"
            onClick={() => void listRun()}
            disabled={pending !== null || !projectId.trim() || !region.trim()}
          >
            Cloud Run
          </button>
          <button
            className="ae-button ae-button--sm ae-button--quiet"
            type="button"
            onClick={() => void listBuilds()}
            disabled={pending !== null || !projectId.trim()}
          >
            Builds
          </button>
          <button
            className="ae-button ae-button--sm ae-button--quiet"
            type="button"
            onClick={() =>
              void read('Monitoring metrics', `/api/cloud/monitoring?${projectQuery()}`)
            }
            disabled={pending !== null || !projectId.trim()}
          >
            Monitoring
          </button>
          <button
            className="ae-button ae-button--sm ae-button--quiet"
            type="button"
            onClick={() => void read('IAM inspection', `/api/cloud/iam?${projectQuery()}`)}
            disabled={pending !== null || !projectId.trim()}
          >
            IAM
          </button>
          <button
            className="ae-button ae-button--sm ae-button--quiet"
            type="button"
            onClick={() =>
              void read('Billing associations', `/api/cloud/billing?${projectQuery()}`)
            }
            disabled={pending !== null || !projectId.trim()}
          >
            Billing
          </button>
          <button
            className="ae-button ae-button--sm ae-button--quiet"
            type="button"
            onClick={() =>
              void read('Firebase inspection', `/api/cloud/firebase?${projectQuery()}`)
            }
            disabled={pending !== null || !projectId.trim()}
          >
            Firebase
          </button>
          <button
            className="ae-button ae-button--sm ae-button--quiet"
            type="button"
            onClick={() =>
              void read('Firestore inspection', `/api/cloud/firestore?${projectQuery()}`)
            }
            disabled={pending !== null || !projectId.trim()}
          >
            Firestore
          </button>
          <button
            className="ae-button ae-button--sm ae-button--quiet"
            type="button"
            onClick={() => void read('Hosting inspection', `/api/cloud/hosting?${projectQuery()}`)}
            disabled={pending !== null || !projectId.trim()}
          >
            Hosting
          </button>
          <button
            className="ae-button ae-button--sm ae-button--quiet"
            type="button"
            onClick={() => void incident()}
            disabled={pending !== null || !projectId.trim()}
          >
            Deployment incident
          </button>
        </div>
        <form
          className="ae-personal__form"
          onSubmit={(event) => {
            event.preventDefault();
            void read(
              'Cloud Logging search',
              `/api/cloud/logging?${projectQuery({
                severity,
                ...(logFilter.trim() ? { filter: logFilter.trim() } : {}),
              })}`,
            );
          }}
        >
          <label className="ae-field">
            <span className="ae-field__label">Log filter (optional)</span>
            <input
              className="ae-input"
              value={logFilter}
              onChange={(event) => setLogFilter(event.target.value)}
              placeholder='resource.type="cloud_run_revision"'
            />
          </label>
          <label className="ae-field">
            <span className="ae-field__label">Minimum severity</span>
            <select
              className="ae-input"
              value={severity}
              onChange={(event) => setSeverity(event.target.value)}
            >
              {[
                'DEFAULT',
                'DEBUG',
                'INFO',
                'NOTICE',
                'WARNING',
                'ERROR',
                'CRITICAL',
                'ALERT',
                'EMERGENCY',
              ].map((entry) => (
                <option key={entry} value={entry}>
                  {entry}
                </option>
              ))}
            </select>
          </label>
          <button
            className="ae-button ae-button--sm"
            type="submit"
            disabled={pending !== null || !projectId.trim()}
          >
            Search logs
          </button>
        </form>
        <form
          className="ae-personal__form"
          onSubmit={(event) => {
            event.preventDefault();
            void read(
              'Firestore document',
              `/api/cloud/firestore?${projectQuery({ documentPath: documentPath.trim() })}`,
            );
          }}
        >
          <label className="ae-field ae-field--wide">
            <span className="ae-field__label">One Firestore document path</span>
            <input
              className="ae-input"
              value={documentPath}
              onChange={(event) => setDocumentPath(event.target.value)}
              placeholder="collection/document"
            />
          </label>
          <button
            className="ae-button ae-button--sm ae-button--quiet"
            type="submit"
            disabled={pending !== null || !projectId.trim() || !documentPath.trim()}
          >
            Read document
          </button>
        </form>
        {resultLabel ? (
          <div className="ae-personal__briefing">
            <h3>{resultLabel}</h3>
            <pre className="ae-personal__result">{JSON.stringify(result, null, 2)}</pre>
          </div>
        ) : null}
      </details>

      <details className="ae-personal__panel">
        <summary>Approved mutations</summary>
        <p className="ae-personal__hint">
          These controls create durable jobs. Nothing runs until you approve the exact payload.
        </p>
        <form
          className="ae-personal__form"
          onSubmit={(event) => {
            event.preventDefault();
            void queueDeploy();
          }}
        >
          <label className="ae-field">
            <span className="ae-field__label">Container image</span>
            <input
              className="ae-input"
              value={image}
              onChange={(event) => setImage(event.target.value)}
              placeholder="us-docker.pkg.dev/project/repo/image:tag"
              required
            />
          </label>
          <button
            className="ae-button ae-button--sm"
            type="submit"
            disabled={
              pending !== null || !projectId.trim() || !region.trim() || !serviceName.trim()
            }
          >
            Queue Cloud Run deploy
          </button>
        </form>
        <form
          className="ae-personal__form"
          onSubmit={(event) => {
            event.preventDefault();
            void queueUpload();
          }}
        >
          <label className="ae-field">
            <span className="ae-field__label">Bucket</span>
            <input
              className="ae-input"
              value={bucket}
              onChange={(event) => setBucket(event.target.value)}
              placeholder="my-bucket"
            />
          </label>
          <label className="ae-field">
            <span className="ae-field__label">Object name</span>
            <input
              className="ae-input"
              value={objectName}
              onChange={(event) => setObjectName(event.target.value)}
              placeholder="folder/report.txt"
            />
          </label>
          <label className="ae-field">
            <span className="ae-field__label">Content type</span>
            <select
              className="ae-input"
              value={contentType}
              onChange={(event) => setContentType(event.target.value)}
            >
              {[
                'text/plain',
                'text/markdown',
                'text/csv',
                'application/json',
                'application/pdf',
                'image/jpeg',
                'image/png',
              ].map((entry) => (
                <option key={entry} value={entry}>
                  {entry}
                </option>
              ))}
            </select>
          </label>
          <label className="ae-field">
            <span className="ae-field__label">File (2 MB owner UI limit)</span>
            <input
              className="ae-input"
              type="file"
              onChange={(event) => setFile(event.target.files?.[0] ?? null)}
            />
          </label>
          <button
            className="ae-button ae-button--sm"
            type="submit"
            disabled={pending !== null || !bucket.trim() || !objectName.trim() || !file}
          >
            Queue upload
          </button>
        </form>
        <form
          className="ae-personal__form"
          onSubmit={(event) => {
            event.preventDefault();
            void queueBuild();
          }}
        >
          <label className="ae-field">
            <span className="ae-field__label">Source bucket</span>
            <input
              className="ae-input"
              value={bucket}
              onChange={(event) => setBucket(event.target.value)}
              placeholder="source-bucket"
            />
          </label>
          <label className="ae-field">
            <span className="ae-field__label">Source object</span>
            <input
              className="ae-input"
              value={objectName}
              onChange={(event) => setObjectName(event.target.value)}
              placeholder="source.tar.gz"
            />
          </label>
          <label className="ae-field">
            <span className="ae-field__label">Build step image</span>
            <input
              className="ae-input"
              value={buildStep}
              onChange={(event) => setBuildStep(event.target.value)}
            />
          </label>
          <label className="ae-field ae-field--wide">
            <span className="ae-field__label">Step arguments (JSON array)</span>
            <textarea
              className="ae-input"
              rows={3}
              value={buildArgs}
              onChange={(event) => setBuildArgs(event.target.value)}
            />
          </label>
          <button
            className="ae-button ae-button--sm"
            type="submit"
            disabled={pending !== null || !projectId.trim() || !bucket.trim() || !objectName.trim()}
          >
            Queue build
          </button>
        </form>
      </details>

      <details className="ae-personal__panel" open>
        <summary>Recent Cloud operations</summary>
        {jobs.length === 0 ? (
          <p className="ae-personal__hint">No Cloud operations have been created yet.</p>
        ) : (
          <ul className="ae-personal__list">
            {jobs.map((job) => (
              <li key={job.id} className="ae-personal__job">
                <div>
                  <strong>{job.title}</strong>
                  <small>
                    {JOB_STATUS[job.status] ?? job.status} · {shortDate(job.createdAt)}
                  </small>
                  <p>{jobDetail(job)}</p>
                  {jobResult(job) ? (
                    <pre className="ae-personal__result">{jobResult(job)}</pre>
                  ) : null}
                </div>
                {job.status === 'awaiting_approval' ? (
                  <div className="ae-personal__actions">
                    <button
                      className="ae-button ae-button--sm"
                      type="button"
                      onClick={() => void decide(job, 'approve')}
                      disabled={pending !== null}
                    >
                      Approve exact payload
                    </button>
                    <button
                      className="ae-button ae-button--sm ae-button--quiet"
                      type="button"
                      onClick={() => void decide(job, 'reject')}
                      disabled={pending !== null}
                    >
                      Reject
                    </button>
                  </div>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </details>
    </section>
  );
}
