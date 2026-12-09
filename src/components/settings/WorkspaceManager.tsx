'use client';

import { useCallback, useEffect, useState } from 'react';

import { ApiError, api } from '@/lib/client/api';
import type {
  ArtifactRecord,
  DevelopmentStatus,
  FileRecord,
  FileRevision,
  ProcessRecord,
  ProjectType,
  WorkspaceDetail,
  WorkspaceRecord,
} from '@/lib/modules/development/types';
import type { PreviewRecord } from '@/lib/modules/development/preview/types';
import type { PreviewDetail } from '@/lib/modules/development/preview/service';
import { PROJECT_TYPES } from '@/lib/modules/development/types';

import { StatusPill } from '@/components/ui/StatusPill';
import { ProjectWorkspacePanel } from './ProjectWorkspacePanel';

const PROJECT_LABELS: Record<ProjectType, string> = {
  website: 'Website',
  web_application: 'Web application',
  mobile_application: 'Mobile-friendly application',
  game: 'Game',
  script: 'Script',
  data_analysis: 'Data analysis',
  documentation: 'Documentation',
  design_prototype: 'Design prototype',
  creative_3d: '3D / creative preparation',
};

function errorMessage(error: unknown): string {
  return error instanceof ApiError ? error.message : 'The development request failed.';
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function WorkspaceManager({ authenticated }: { authenticated: boolean }) {
  const [status, setStatus] = useState<DevelopmentStatus | null>(null);
  const [workspaces, setWorkspaces] = useState<WorkspaceRecord[]>([]);
  const [selected, setSelected] = useState<WorkspaceDetail | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [file, setFile] = useState<FileRecord | null>(null);
  const [content, setContent] = useState('');
  const [fileDraft, setFileDraft] = useState('');
  const [revisions, setRevisions] = useState<FileRevision[]>([]);
  const [artifacts, setArtifacts] = useState<ArtifactRecord[]>([]);
  const [processes, setProcesses] = useState<ProcessRecord[]>([]);
  const [name, setName] = useState('');
  const [projectType, setProjectType] = useState<ProjectType>('website');
  const [newPath, setNewPath] = useState('index.html');
  const [newContent, setNewContent] = useState('');
  const [previews, setPreviews] = useState<PreviewRecord[]>([]);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [previewDetail, setPreviewDetail] = useState<PreviewDetail | null>(null);
  const [busy, setBusy] = useState(false);
  const [previewBusy, setPreviewBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [previewNotice, setPreviewNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [previewError, setPreviewError] = useState<string | null>(null);

  const refreshList = useCallback(async () => {
    try {
      const [statusResult, listResult] = await Promise.all([
        api.get<{ status: DevelopmentStatus }>('/api/development/status'),
        api.get<{ items: WorkspaceRecord[] }>('/api/development/workspaces'),
      ]);
      setStatus(statusResult.status);
      setWorkspaces(listResult.items);
    } catch (caught) {
      setError(errorMessage(caught));
    }
  }, []);

  const refreshWorkspace = useCallback(async (workspaceId: string) => {
    try {
      const result = await api.get<{ workspace: WorkspaceDetail }>(
        `/api/development/workspaces/${workspaceId}`,
      );
      setSelected(result.workspace);
      setSelectedId(workspaceId);
      setArtifacts(result.workspace.artifacts);
      setProcesses(result.workspace.processes);
      setFile(null);
      setContent('');
      setRevisions([]);
      setPreviewUrl(null);
      setPreviewDetail(null);
      const previewsResult = await api.get<{ items: PreviewRecord[] }>(
        `/api/previews?workspaceId=${workspaceId}`,
      );
      setPreviews(previewsResult.items);
    } catch (caught) {
      setError(errorMessage(caught));
    }
  }, []);

  useEffect(() => {
    if (!authenticated) return;
    queueMicrotask(() => {
      void refreshList();
    });
  }, [authenticated, refreshList]);

  async function createWorkspace(event: React.FormEvent) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const result = await api.post<{ workspace: WorkspaceRecord }>('/api/development/workspaces', {
        name,
        projectType,
      });
      setName('');
      await refreshList();
      await refreshWorkspace(result.workspace.id);
      setNotice('Workspace created. Files stay inside its owner-scoped root.');
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setBusy(false);
    }
  }

  async function openFile(entry: FileRecord) {
    if (!selectedId || entry.kind !== 'file') return;
    try {
      const result = await api.get<{ file: FileRecord; content: string; consistent: boolean }>(
        `/api/development/workspaces/${selectedId}/file?path=${encodeURIComponent(entry.path)}`,
      );
      setFile(result.file);
      setContent(result.content);
      setFileDraft(result.content);
      setNotice(
        result.consistent
          ? 'File hash matches the recorded revision.'
          : 'The file on disk differs from the recorded hash.',
      );
      const revisionResult = await api.get<{ revisions: FileRevision[] }>(
        `/api/development/workspaces/${selectedId}/revisions?path=${encodeURIComponent(entry.path)}`,
      );
      setRevisions(revisionResult.revisions);
    } catch (caught) {
      setError(errorMessage(caught));
    }
  }

  async function createFile(event: React.FormEvent) {
    event.preventDefault();
    if (!selectedId || busy) return;
    setBusy(true);
    setError(null);
    try {
      await api.post(`/api/development/workspaces/${selectedId}/files`, {
        path: newPath,
        content: newContent,
      });
      setNewContent('');
      await refreshWorkspace(selectedId);
      setNotice('File created with a hash and first revision.');
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setBusy(false);
    }
  }

  async function saveFile() {
    if (!selectedId || !file || busy) return;
    setBusy(true);
    setError(null);
    try {
      const result = await api.patch<{ file: FileRecord }>(
        `/api/development/workspaces/${selectedId}/file`,
        {
          path: file.path,
          oldText: content,
          newText: fileDraft,
          replaceAll: true,
          expectedHash: file.contentHash,
        },
      );
      setFile(result.file);
      setContent(fileDraft);
      await refreshWorkspace(selectedId);
      setNotice('File saved. The previous content remains recoverable as a revision.');
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setBusy(false);
    }
  }

  async function restore(revisionId: string) {
    if (!selectedId || !file || busy) return;
    setBusy(true);
    setError(null);
    try {
      await api.post(`/api/development/workspaces/${selectedId}/revisions/${revisionId}/restore`, {
        expectedHash: file.contentHash,
      });
      await openFile(file);
      await refreshWorkspace(selectedId);
      setNotice('Previous revision restored as a new revision.');
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setBusy(false);
    }
  }

  async function closeWorkspace() {
    if (!selectedId || busy) return;
    setBusy(true);
    setError(null);
    try {
      await api.patch(`/api/development/workspaces/${selectedId}`, {});
      await refreshList();
      await refreshWorkspace(selectedId);
      setNotice('Workspace closed. Files were retained; no destructive cleanup was performed.');
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setBusy(false);
    }
  }

  async function createPreview() {
    if (!selectedId || previewBusy) return;
    setPreviewBusy(true);
    setPreviewError(null);
    try {
      const result = await api.post<{ preview: PreviewRecord; previewUrl: string }>(
        '/api/previews',
        { workspaceId: selectedId, expiresMinutes: 30 },
      );
      setPreviewUrl(result.previewUrl);
      setPreviewNotice(
        'Temporary preview started. Treat the link as a secret: anyone with it can view the preview until it expires or is stopped.',
      );
      await refreshWorkspace(selectedId);
    } catch (caught) {
      setPreviewError(errorMessage(caught));
    } finally {
      setPreviewBusy(false);
    }
  }

  async function openPreview(previewId: string) {
    if (previewBusy) return;
    setPreviewBusy(true);
    setPreviewError(null);
    try {
      const result = await api.get<{ previewUrl: string }>(`/api/previews/${previewId}/open`);
      setPreviewUrl(result.previewUrl);
      window.open(result.previewUrl, '_blank', 'noopener,noreferrer');
    } catch (caught) {
      setPreviewError(errorMessage(caught));
    } finally {
      setPreviewBusy(false);
    }
  }

  async function stopPreview(previewId: string) {
    if (previewBusy) return;
    setPreviewBusy(true);
    setPreviewError(null);
    try {
      await api.post(`/api/previews/${previewId}/stop`, {});
      setPreviewUrl(null);
      setPreviewDetail(null);
      if (selectedId) await refreshWorkspace(selectedId);
      setPreviewNotice('Preview stopped. Its access token was revoked.');
    } catch (caught) {
      setPreviewError(errorMessage(caught));
    } finally {
      setPreviewBusy(false);
    }
  }

  async function restartPreview(previewId: string) {
    if (previewBusy) return;
    setPreviewBusy(true);
    setPreviewError(null);
    try {
      const result = await api.post<{ preview: PreviewRecord; previewUrl: string }>(
        `/api/previews/${previewId}/restart`,
        {},
      );
      setPreviewUrl(result.previewUrl);
      if (selectedId) await refreshWorkspace(selectedId);
      setPreviewNotice('Preview restarted with a new runtime and access token.');
    } catch (caught) {
      setPreviewError(errorMessage(caught));
    } finally {
      setPreviewBusy(false);
    }
  }

  async function verifyPreview(previewId: string) {
    if (previewBusy) return;
    setPreviewBusy(true);
    setPreviewError(null);
    try {
      const result = await api.post<PreviewDetail>(`/api/previews/${previewId}/verify`, {});
      setPreviewDetail(result);
      setPreviewNotice(
        result.verification?.status === 'passed'
          ? 'Browser verification passed. Screenshot evidence was captured.'
          : 'Browser verification did not pass. Review the reported issues.',
      );
      if (selectedId) await refreshWorkspace(selectedId);
    } catch (caught) {
      setPreviewError(errorMessage(caught));
    } finally {
      setPreviewBusy(false);
    }
  }

  if (!authenticated) {
    return (
      <p className="ae-fineprint">
        Sign in as the owner to create development workspaces. Workspace APIs require an
        authenticated session.
      </p>
    );
  }

  return (
    <div className="ae-dev">
      <div className="ae-dev__status">
        <div className="ae-inline" style={{ justifyContent: 'space-between' }}>
          <span className="ae-fineprint">Isolated development environment</span>
          <StatusPill
            tone={
              status?.state === 'ready'
                ? 'positive'
                : status?.state === 'degraded'
                  ? 'warning'
                  : 'neutral'
            }
          >
            {status?.state ?? 'inspecting'}
          </StatusPill>
        </div>
        {status ? (
          <p className="ae-fineprint">
            {status.detail} Command runner: {status.commandRunner.state}. Preview:{' '}
            {status.preview.state}. Workspace limits: {formatBytes(status.limits.storageLimitBytes)}
            , {status.limits.fileLimit} files, {formatBytes(status.limits.fileSizeLimitBytes)} per
            file.
          </p>
        ) : null}
      </div>

      {error ? (
        <p className="ae-dev__error" role="alert">
          {error}
        </p>
      ) : null}
      {notice ? (
        <p className="ae-dev__notice" role="status">
          {notice}
        </p>
      ) : null}

      <div className="ae-dev__layout">
        <div className="ae-dev__column">
          <form className="ae-card ae-dev__form" onSubmit={createWorkspace}>
            <h3 className="ae-card__title">New workspace</h3>
            <label className="ae-field">
              <span className="ae-field__label">Name</span>
              <input
                className="ae-input"
                value={name}
                onChange={(event) => setName(event.target.value)}
                maxLength={80}
                required
                minLength={2}
                placeholder="My project"
              />
            </label>
            <label className="ae-field">
              <span className="ae-field__label">Project type</span>
              <select
                className="ae-input"
                value={projectType}
                onChange={(event) => setProjectType(event.target.value as ProjectType)}
              >
                {PROJECT_TYPES.map((type) => (
                  <option key={type} value={type}>
                    {PROJECT_LABELS[type]}
                  </option>
                ))}
              </select>
            </label>
            <button className="ae-button ae-button--sm ae-button--primary" disabled={busy}>
              {busy ? 'Creating…' : 'Create workspace'}
            </button>
          </form>

          <div className="ae-card ae-card--flush">
            <h3 className="ae-card__title" style={{ padding: 'var(--ae-space-4)' }}>
              Workspaces
            </h3>
            {workspaces.length === 0 ? (
              <p
                className="ae-fineprint"
                style={{ padding: '0 var(--ae-space-4) var(--ae-space-4)' }}
              >
                No workspaces yet. A E will not create or modify host files outside an owner
                workspace.
              </p>
            ) : (
              <ul className="ae-dev__list">
                {workspaces.map((workspace) => (
                  <li key={workspace.id}>
                    <button
                      type="button"
                      className={`ae-dev__workspace${selectedId === workspace.id ? ' is-active' : ''}`}
                      onClick={() => void refreshWorkspace(workspace.id)}
                    >
                      <span>{workspace.name}</span>
                      <span className="ae-fineprint">
                        {PROJECT_LABELS[workspace.projectType]} · {workspace.fileCount} files ·{' '}
                        {workspace.status}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>

        <div className="ae-dev__column ae-dev__column--wide">
          {selected ? (
            <>
              <div className="ae-card">
                <div className="ae-inline" style={{ justifyContent: 'space-between' }}>
                  <div>
                    <h3 className="ae-card__title">{selected.name}</h3>
                    <p className="ae-fineprint">
                      {PROJECT_LABELS[selected.projectType]} · {selected.status} ·{' '}
                      {formatBytes(selected.storageUsedBytes)} used
                    </p>
                  </div>
                  {selected.status === 'active' ? (
                    <button
                      type="button"
                      className="ae-button ae-button--sm ae-button--quiet"
                      onClick={() => void closeWorkspace()}
                      disabled={busy}
                    >
                      Close workspace
                    </button>
                  ) : null}
                </div>
                <p className="ae-fineprint">
                  Commands are not run from this panel. They run only through a plan task with a
                  fresh approval and the isolated Docker runner.
                </p>
              </div>

              <ProjectWorkspacePanel
                workspaceId={selected.id}
                active={selected.status === 'active'}
              />

              <div className="ae-card ae-preview">
                <div className="ae-inline" style={{ justifyContent: 'space-between' }}>
                  <div>
                    <h3 className="ae-card__title">Preview</h3>
                    <p className="ae-fineprint">
                      Static HTML and verified static build output only. The link is a temporary
                      capability URL: anyone with it can view the preview until it expires or is
                      stopped.
                    </p>
                  </div>
                  <button
                    type="button"
                    className="ae-button ae-button--sm"
                    onClick={() => void createPreview()}
                    disabled={previewBusy || selected.status !== 'active'}
                  >
                    {previewBusy ? 'Working…' : 'Create preview'}
                  </button>
                </div>
                {previewNotice ? <p className="ae-notice">{previewNotice}</p> : null}
                {previewError ? (
                  <p className="ae-error" role="alert">
                    {previewError}
                  </p>
                ) : null}
                {previewUrl ? (
                  <p className="ae-fineprint">
                    Preview link:{' '}
                    <a href={previewUrl} target="_blank" rel="noopener noreferrer">
                      Open private preview
                    </a>
                  </p>
                ) : null}
                {previews.length === 0 ? (
                  <p className="ae-fineprint">No preview has been started for this workspace.</p>
                ) : (
                  <ul className="ae-list ae-list--tight">
                    {previews.map((preview) => {
                      const active = [
                        'queued',
                        'building',
                        'starting',
                        'running',
                        'healthy',
                        'unhealthy',
                      ].includes(preview.state);
                      return (
                        <li key={preview.id}>
                          <div className="ae-inline" style={{ justifyContent: 'space-between' }}>
                            <span>
                              {preview.state} · health {preview.healthStatus} · expires{' '}
                              {new Date(preview.expiresAt).toLocaleString()}
                            </span>
                            <span className="ae-inline">
                              {active ? (
                                <>
                                  <button
                                    type="button"
                                    className="ae-message__action"
                                    onClick={() => void openPreview(preview.id)}
                                    disabled={previewBusy}
                                  >
                                    Open
                                  </button>
                                  <button
                                    type="button"
                                    className="ae-message__action"
                                    onClick={() => void verifyPreview(preview.id)}
                                    disabled={previewBusy}
                                  >
                                    Verify
                                  </button>
                                  <button
                                    type="button"
                                    className="ae-message__action"
                                    onClick={() => void stopPreview(preview.id)}
                                    disabled={previewBusy}
                                  >
                                    Stop
                                  </button>
                                </>
                              ) : (
                                <button
                                  type="button"
                                  className="ae-message__action"
                                  onClick={() => void restartPreview(preview.id)}
                                  disabled={previewBusy}
                                >
                                  Start again
                                </button>
                              )}
                            </span>
                          </div>
                          {preview.failureReason ? (
                            <span className="ae-fineprint"> {preview.failureReason}</span>
                          ) : null}
                        </li>
                      );
                    })}
                  </ul>
                )}
                {previewDetail?.verification ? (
                  <div className="ae-preview__verification">
                    <h4 className="ae-dev__subhead">
                      Verification · {previewDetail.verification.status}
                    </h4>
                    {previewDetail.verification.report.issues.length > 0 ? (
                      <ul className="ae-list ae-list--tight">
                        {previewDetail.verification.report.issues.slice(0, 6).map((issue) => (
                          <li key={`${issue.kind}-${issue.message}`}>
                            {issue.message}
                            {issue.suggestedAction ? ` — ${issue.suggestedAction}` : ''}
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <p className="ae-fineprint">
                        No browser, console or asset errors were detected in the tested viewports.
                      </p>
                    )}
                    {previewDetail.verification.screenshotPath ? (
                      <img
                        className="ae-preview__shot"
                        src={`/api/previews/${previewDetail.preview.id}/screenshot`}
                        alt="Latest preview verification screenshot"
                        loading="lazy"
                      />
                    ) : null}
                  </div>
                ) : null}
              </div>

              <div className="ae-card ae-card--flush">
                <h3 className="ae-card__title" style={{ padding: 'var(--ae-space-4)' }}>
                  Files
                </h3>
                <ul className="ae-dev__files">
                  {selected.files.length === 0 ? (
                    <li className="ae-fineprint">No files yet.</li>
                  ) : (
                    selected.files.map((entry) => (
                      <li key={entry.id}>
                        <button
                          type="button"
                          className="ae-dev__file"
                          onClick={() => void openFile(entry)}
                          disabled={entry.kind !== 'file'}
                        >
                          <span>{entry.path}</span>
                          <span className="ae-fineprint">
                            {entry.kind === 'directory'
                              ? 'directory'
                              : `${formatBytes(entry.sizeBytes)} · r${entry.revision}`}
                          </span>
                        </button>
                      </li>
                    ))
                  )}
                </ul>
                <form className="ae-dev__form" onSubmit={createFile}>
                  <label className="ae-field">
                    <span className="ae-field__label">New file path</span>
                    <input
                      className="ae-input"
                      value={newPath}
                      onChange={(event) => setNewPath(event.target.value)}
                      maxLength={512}
                      required
                    />
                  </label>
                  <label className="ae-field">
                    <span className="ae-field__label">Initial content</span>
                    <textarea
                      className="ae-input ae-dev__editor"
                      value={newContent}
                      onChange={(event) => setNewContent(event.target.value)}
                      rows={5}
                      maxLength={262_144}
                    />
                  </label>
                  <button
                    className="ae-button ae-button--sm"
                    disabled={busy || selected.status !== 'active'}
                  >
                    Create file
                  </button>
                </form>
              </div>

              {file ? (
                <div className="ae-card">
                  <div className="ae-inline" style={{ justifyContent: 'space-between' }}>
                    <h3 className="ae-card__title">{file.path}</h3>
                    <span className="ae-fineprint">revision {file.revision}</span>
                  </div>
                  <label className="ae-field">
                    <span className="ae-field__label">Content</span>
                    <textarea
                      className="ae-input ae-dev__editor"
                      value={fileDraft}
                      onChange={(event) => setFileDraft(event.target.value)}
                      rows={12}
                    />
                  </label>
                  <div className="ae-inline">
                    <button
                      type="button"
                      className="ae-button ae-button--sm ae-button--primary"
                      onClick={() => void saveFile()}
                      disabled={busy || selected.status !== 'active' || fileDraft === content}
                    >
                      Save revision
                    </button>
                  </div>
                  <h4 className="ae-dev__subhead">Revisions</h4>
                  <ul className="ae-dev__revisions">
                    {revisions.map((revision) => (
                      <li key={revision.id}>
                        <span>
                          r{revision.revision} · {revision.operation} ·{' '}
                          {new Date(revision.createdAt).toLocaleString()}
                        </span>
                        <button
                          type="button"
                          className="ae-message__action"
                          onClick={() => void restore(revision.id)}
                          disabled={busy || selected.status !== 'active'}
                        >
                          Restore
                        </button>
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}

              <div className="ae-dev__meta-grid">
                <div className="ae-card">
                  <h3 className="ae-card__title">Artifacts</h3>
                  {artifacts.length === 0 ? (
                    <p className="ae-fineprint">No artifacts registered.</p>
                  ) : (
                    <ul className="ae-list ae-list--tight">
                      {artifacts.map((artifact) => (
                        <li key={artifact.id}>
                          {artifact.path} · {artifact.artifactType} · {artifact.verificationStatus}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
                <div className="ae-card">
                  <h3 className="ae-card__title">Processes</h3>
                  {processes.length === 0 ? (
                    <p className="ae-fineprint">No processes have run in this workspace.</p>
                  ) : (
                    <ul className="ae-list ae-list--tight">
                      {processes.map((process) => (
                        <li key={process.id}>
                          {process.commandId} · {process.status}
                          {process.exitCode === null ? '' : ` · exit ${process.exitCode}`}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </div>
            </>
          ) : (
            <div className="ae-card">
              <h3 className="ae-card__title">Select a workspace</h3>
              <p className="ae-card__body">
                Workspaces isolate generated project files from the A E application, its database
                and its environment. Select one to inspect files, revisions and artifacts.
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
