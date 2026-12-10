'use client';

import { useState } from 'react';

import { api, ApiError } from '@/lib/client/api';
import type { DocumentRecord } from '@/lib/modules/documents';
import type { DriveStatus } from '@/lib/modules/google-drive';
import type {
  MemoryCategory,
  MemoryConflict,
  MemoryRecord,
  MemoryRevision,
} from '@/lib/modules/memory';

import { KnowledgeSearch } from './KnowledgeSearch';

const DETAIL_LABELS: Record<string, string> = {
  personal_preference: 'Personal preference',
  communication_preference: 'Communication preference',
  long_term_goal: 'Long-term goal',
  active_project: 'Active project',
  project_decision: 'Project decision',
  technical_architecture: 'Technical architecture',
  important_constraint: 'Important constraint',
  recurring_workflow: 'Recurring workflow',
  business_context: 'Business context',
  learning_preference: 'Learning preference',
  reminder: 'Reminder',
  important_date: 'Important date',
  reference_information: 'Reference information',
};

const CATEGORIES: Array<{ value: MemoryCategory | ''; label: string }> = [
  { value: '', label: 'All categories' },
  { value: 'preference', label: 'Preferences' },
  { value: 'goal', label: 'Goals' },
  { value: 'project', label: 'Projects' },
  { value: 'decision', label: 'Decisions' },
  { value: 'constraint', label: 'Constraints' },
  { value: 'workflow', label: 'Workflows' },
  { value: 'reference', label: 'Reference' },
  { value: 'instruction', label: 'Instructions' },
];

function errorMessage(error: unknown): string {
  return error instanceof ApiError ? error.message : 'The memory request could not be completed.';
}

function when(value: string): string {
  return new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' }).format(new Date(value));
}

export function MemoryManager({
  initialMemories,
  initialTotal,
  initialDrive,
  initialDocuments,
}: {
  initialMemories: MemoryRecord[];
  initialTotal: number;
  initialDrive: DriveStatus;
  initialDocuments: DocumentRecord[];
}) {
  const [memories, setMemories] = useState(initialMemories);
  const [total, setTotal] = useState(initialTotal);
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState<MemoryCategory | ''>('');
  const [project, setProject] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'pending' | 'approved' | 'rejected'>(
    'all',
  );
  const [showArchived, setShowArchived] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editContent, setEditContent] = useState('');
  const [editReason, setEditReason] = useState('');
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
  const [newContent, setNewContent] = useState('');
  const [newCategory, setNewCategory] = useState<MemoryCategory>('reference');
  const [drive, setDrive] = useState(initialDrive);
  const [documents, setDocuments] = useState(initialDocuments);
  const [driveBusy, setDriveBusy] = useState(false);
  const [driveFileId, setDriveFileId] = useState('');
  const [driveIndexBusy, setDriveIndexBusy] = useState(false);
  const [documentBusy, setDocumentBusy] = useState<string | null>(null);
  const [uploadBusy, setUploadBusy] = useState(false);
  const [history, setHistory] = useState<{
    id: string;
    revisions: MemoryRevision[];
    conflicts: MemoryConflict[];
  } | null>(null);
  const [historyBusy, setHistoryBusy] = useState<string | null>(null);

  async function loadMemories(
    nextQuery = query,
    nextCategory = category,
    nextProject = project,
    nextStatus = statusFilter,
    nextArchived = showArchived,
  ): Promise<void> {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams({ pending: '1', limit: '100' });
      if (nextQuery.trim()) params.set('q', nextQuery.trim());
      if (nextCategory) params.set('category', nextCategory);
      if (nextProject.trim()) params.set('project', nextProject.trim());
      if (nextStatus !== 'all') params.set('status', nextStatus);
      if (nextArchived) params.set('archived', '1');
      const result = await api.get<{ items: MemoryRecord[]; total: number }>(
        `/api/memory?${params.toString()}`,
      );
      setMemories(result.items);
      setTotal(result.total);
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setLoading(false);
    }
  }

  async function createMemory(): Promise<void> {
    if (!newContent.trim()) return;
    setLoading(true);
    setError(null);
    try {
      await api.post('/api/memory', {
        category: newCategory,
        content: newContent.trim(),
        provenance: 'Owner-created in Memory settings',
        verificationState: 'explicit',
      });
      setNewContent('');
      setNotice('Memory saved.');
      await loadMemories();
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setLoading(false);
    }
  }

  function beginEdit(memory: MemoryRecord): void {
    setEditingId(memory.id);
    setEditContent(memory.content);
    setEditReason('');
    setConfirmDelete(null);
    setError(null);
  }

  async function saveEdit(memory: MemoryRecord): Promise<void> {
    if (!editContent.trim()) return;
    setLoading(true);
    setError(null);
    try {
      await api.patch(`/api/memory/${memory.id}`, {
        content: editContent.trim(),
        reason: editReason.trim() || 'Owner correction',
      });
      setEditingId(null);
      setNotice('Memory corrected. The previous version remains in revision history.');
      await loadMemories();
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setLoading(false);
    }
  }

  async function supersede(memory: MemoryRecord): Promise<void> {
    if (!editContent.trim() || !editReason.trim()) {
      setError('Add a correction and a reason before superseding a memory.');
      return;
    }
    setLoading(true);
    setError(null);
    try {
      await api.post(`/api/memory/${memory.id}/supersede`, {
        category: memory.category,
        content: editContent.trim(),
        reason: editReason.trim(),
        attributes: memory.attributes,
        provenance: 'Owner correction in Memory settings',
      });
      setEditingId(null);
      setNotice('The previous memory was superseded and kept in history.');
      await loadMemories();
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setLoading(false);
    }
  }

  async function setApproval(
    memory: MemoryRecord,
    approvalState: 'approved' | 'rejected',
  ): Promise<void> {
    setLoading(true);
    setError(null);
    try {
      await api.patch(`/api/memory/${memory.id}`, {
        approvalState,
        reason: approvalState === 'approved' ? 'Owner approved' : 'Owner rejected',
      });
      setNotice(approvalState === 'approved' ? 'Memory approved.' : 'Memory rejected.');
      await loadMemories();
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setLoading(false);
    }
  }

  async function deleteMemory(memory: MemoryRecord): Promise<void> {
    setLoading(true);
    setError(null);
    try {
      await api.delete(`/api/memory/${memory.id}`);
      setConfirmDelete(null);
      setNotice('Memory deleted from local retrieval. Revision and audit records remain.');
      await loadMemories();
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setLoading(false);
    }
  }

  async function setArchived(memory: MemoryRecord, archived: boolean): Promise<void> {
    setLoading(true);
    setError(null);
    try {
      await api.patch(`/api/memory/${memory.id}`, {
        archived,
        reason: archived ? 'Owner archived memory' : 'Owner restored memory',
      });
      setNotice(archived ? 'Memory archived.' : 'Memory restored.');
      await loadMemories();
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setLoading(false);
    }
  }

  async function loadHistory(memory: MemoryRecord): Promise<void> {
    setHistoryBusy(memory.id);
    setError(null);
    try {
      const result = await api.get<{
        memory: MemoryRecord;
        revisions: MemoryRevision[];
        conflicts: MemoryConflict[];
      }>(`/api/memory/${memory.id}/history`);
      setHistory({ id: memory.id, revisions: result.revisions, conflicts: result.conflicts });
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setHistoryBusy(null);
    }
  }

  async function runCleanup(): Promise<void> {
    setLoading(true);
    setError(null);
    try {
      const result = await api.post<{ expired: number }>('/api/memory/cleanup');
      setNotice(
        result.expired === 0
          ? 'No expired memories were due.'
          : `${result.expired} expired memor${result.expired === 1 ? 'y was' : 'ies were'} archived.`,
      );
      await loadMemories();
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setLoading(false);
    }
  }

  async function refreshDrive(): Promise<void> {
    const result = await api.get<{ status: DriveStatus }>('/api/integrations/google-drive/status');
    setDrive(result.status);
  }

  async function verifyDrive(): Promise<void> {
    setDriveBusy(true);
    setError(null);
    try {
      const result = await api.post<{ status: DriveStatus }>(
        '/api/integrations/google-drive/verify',
      );
      setDrive(result.status);
      setNotice('Google Drive connection verified.');
    } catch (caught) {
      setError(errorMessage(caught));
      await refreshDrive().catch(() => undefined);
    } finally {
      setDriveBusy(false);
    }
  }

  async function indexDriveFile(): Promise<void> {
    if (!driveFileId.trim()) return;
    setDriveIndexBusy(true);
    setError(null);
    try {
      const result = await api.post<{ status: string; detail: string }>('/api/knowledge/sources', {
        sourceType: 'drive',
        sourceId: driveFileId.trim(),
      });
      setDriveFileId('');
      setNotice(result.detail);
      const refreshed = await api.get<{ items: DocumentRecord[] }>('/api/documents');
      setDocuments(refreshed.items);
      await refreshDrive();
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setDriveIndexBusy(false);
    }
  }

  async function disconnectDrive(): Promise<void> {
    if (!window.confirm('Disconnect Google Drive? A E will forget its stored tokens.')) return;
    setDriveBusy(true);
    setError(null);
    try {
      const result = await api.post<{ status: DriveStatus; revokedRemotely: boolean }>(
        '/api/integrations/google-drive/disconnect',
      );
      setDrive(result.status);
      setNotice(
        result.revokedRemotely
          ? 'Google Drive disconnected and the token was revoked.'
          : 'Google Drive disconnected locally. Google did not confirm remote revocation.',
      );
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setDriveBusy(false);
    }
  }

  async function uploadDocument(file: File): Promise<void> {
    if (file.size > 30_000) {
      setError('Text uploads are limited to 30,000 characters in this foundation.');
      return;
    }
    setUploadBusy(true);
    setError(null);
    try {
      const result = await api.post<{ document: DocumentRecord; status: string; detail: string }>(
        '/api/documents',
        {
          name: file.name.slice(0, 200),
          mimeType: file.type || 'text/plain',
          content: await file.text(),
        },
      );
      setDocuments((current) => [
        result.document,
        ...current.filter((entry) => entry.id !== result.document.id),
      ]);
      setNotice(
        result.status === 'indexed'
          ? 'Text document indexed locally. The original file was not uploaded to a third party.'
          : result.detail,
      );
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setUploadBusy(false);
    }
  }

  async function deleteDocument(document: DocumentRecord): Promise<void> {
    if (
      !window.confirm(
        'Delete only the local A E index? The original document in Google Drive is not deleted.',
      )
    ) {
      return;
    }
    setDocumentBusy(document.id);
    setError(null);
    try {
      await api.delete(`/api/documents/${document.id}`);
      setDocuments((current) => current.filter((entry) => entry.id !== document.id));
      setNotice('Local index deleted. The original document was not deleted.');
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setDocumentBusy(null);
    }
  }

  const canConnect = drive.configured && !drive.connected;

  return (
    <div className="ae-memory">
      <div className="ae-card">
        <div className="ae-inline ae-memory__toolbar">
          <form
            className="ae-memory__search"
            onSubmit={(event) => {
              event.preventDefault();
              void loadMemories();
            }}
          >
            <label className="ae-sr-only" htmlFor="ae-memory-search">
              Search memories
            </label>
            <input
              id="ae-memory-search"
              className="ae-input"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search retained memory"
              autoComplete="off"
            />
            <label className="ae-sr-only" htmlFor="ae-memory-category">
              Memory category
            </label>
            <select
              id="ae-memory-category"
              className="ae-input"
              value={category}
              onChange={(event) => {
                const value = event.target.value as MemoryCategory | '';
                setCategory(value);
                void loadMemories(query, value);
              }}
            >
              {CATEGORIES.map((entry) => (
                <option key={entry.value || 'all'} value={entry.value}>
                  {entry.label}
                </option>
              ))}
            </select>
            <label className="ae-sr-only" htmlFor="ae-memory-project">
              Project filter
            </label>
            <input
              id="ae-memory-project"
              className="ae-input"
              value={project}
              onChange={(event) => setProject(event.target.value)}
              placeholder="Project (optional)"
              autoComplete="off"
            />
            <label className="ae-sr-only" htmlFor="ae-memory-status">
              Approval status
            </label>
            <select
              id="ae-memory-status"
              className="ae-input"
              value={statusFilter}
              onChange={(event) => {
                const value = event.target.value as typeof statusFilter;
                setStatusFilter(value);
                void loadMemories(query, category, project, value, showArchived);
              }}
            >
              <option value="all">All statuses</option>
              <option value="pending">Pending proposals</option>
              <option value="approved">Approved</option>
              <option value="rejected">Rejected</option>
            </select>
            <label className="ae-inline ae-fineprint" htmlFor="ae-memory-archived">
              <input
                id="ae-memory-archived"
                type="checkbox"
                checked={showArchived}
                onChange={(event) => {
                  setShowArchived(event.target.checked);
                  void loadMemories(query, category, project, statusFilter, event.target.checked);
                }}
              />
              Show archived
            </label>
            <button type="submit" className="ae-button ae-button--sm" disabled={loading}>
              {loading ? 'Searching…' : 'Search'}
            </button>
          </form>
          <span className="ae-inline">
            <span className="ae-fineprint">{total} retained</span>
            <button
              type="button"
              className="ae-button ae-button--sm ae-button--quiet"
              onClick={() => void runCleanup()}
              disabled={loading}
            >
              Expire due
            </button>
          </span>
        </div>

        {error ? (
          <p className="ae-fineprint ae-fineprint--danger" role="alert">
            {error}
          </p>
        ) : null}
        {notice ? (
          <p className="ae-fineprint" role="status">
            {notice}
          </p>
        ) : null}

        <div className="ae-memory__list" aria-live="polite">
          {loading && memories.length === 0 ? (
            <p className="ae-fineprint">Loading memories…</p>
          ) : null}
          {!loading && memories.length === 0 ? (
            <p className="ae-card__body">
              No memories yet. Say “remember this…” in a conversation, or add one below.
            </p>
          ) : null}
          {memories.map((memory) => (
            <article className="ae-memory__item" key={memory.id}>
              <div className="ae-memory__meta">
                <span className="ae-pill ae-pill--neutral">
                  {memory.categoryDetail
                    ? (DETAIL_LABELS[memory.categoryDetail] ?? memory.categoryDetail)
                    : memory.category}
                </span>
                <span className="ae-fineprint">
                  {memory.verificationState} · {Math.round(memory.confidence * 100)}% · importance{' '}
                  {Math.round(memory.importance * 100)}% · {when(memory.updatedAt)}
                </span>
                {memory.approvalState !== 'approved' ? (
                  <span className="ae-pill ae-pill--warning">{memory.approvalState}</span>
                ) : null}
                {memory.archivedAt ? (
                  <span className="ae-pill ae-pill--neutral">archived</span>
                ) : null}
                {memory.approvalState === 'pending' ? (
                  <span className="ae-inline">
                    <button
                      type="button"
                      className="ae-button ae-button--sm"
                      onClick={() => void setApproval(memory, 'approved')}
                      disabled={loading}
                    >
                      Approve
                    </button>
                    <button
                      type="button"
                      className="ae-button ae-button--sm ae-button--quiet"
                      onClick={() => void setApproval(memory, 'rejected')}
                      disabled={loading}
                    >
                      Reject
                    </button>
                  </span>
                ) : null}
                {memory.supersededBy ? (
                  <span className="ae-pill ae-pill--neutral">superseded</span>
                ) : null}
              </div>
              {editingId === memory.id ? (
                <div className="ae-memory__editor">
                  <label className="ae-sr-only" htmlFor={`ae-memory-edit-${memory.id}`}>
                    Correct memory
                  </label>
                  <textarea
                    id={`ae-memory-edit-${memory.id}`}
                    className="ae-input ae-memory__textarea"
                    value={editContent}
                    onChange={(event) => setEditContent(event.target.value)}
                    rows={3}
                  />
                  <label className="ae-sr-only" htmlFor={`ae-memory-reason-${memory.id}`}>
                    Correction reason
                  </label>
                  <input
                    id={`ae-memory-reason-${memory.id}`}
                    className="ae-input"
                    value={editReason}
                    onChange={(event) => setEditReason(event.target.value)}
                    placeholder="Reason for the correction (required to supersede)"
                  />
                  <div className="ae-inline">
                    <button
                      type="button"
                      className="ae-button ae-button--sm"
                      onClick={() => void saveEdit(memory)}
                      disabled={loading}
                    >
                      Save correction
                    </button>
                    <button
                      type="button"
                      className="ae-button ae-button--sm ae-button--quiet"
                      onClick={() => void supersede(memory)}
                      disabled={loading}
                    >
                      Supersede
                    </button>
                    <button
                      type="button"
                      className="ae-button ae-button--sm ae-button--quiet"
                      onClick={() => setEditingId(null)}
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              ) : (
                <>
                  <p className="ae-memory__content">{memory.content}</p>
                  <p className="ae-fineprint">
                    Source: {memory.provenance}
                    {memory.sourceConversationId ? (
                      <>
                        {' · '}
                        <a href={`/chat/${memory.sourceConversationId}`}>open conversation</a>
                      </>
                    ) : null}
                    {memory.lastRetrievedAt
                      ? ` · last retrieved ${when(memory.lastRetrievedAt)}`
                      : ''}
                  </p>
                  <div className="ae-inline">
                    <button
                      type="button"
                      className="ae-button ae-button--sm ae-button--quiet"
                      onClick={() => beginEdit(memory)}
                    >
                      Correct
                    </button>
                    <button
                      type="button"
                      className="ae-button ae-button--sm ae-button--quiet"
                      onClick={() => void loadHistory(memory)}
                      disabled={historyBusy === memory.id}
                    >
                      {historyBusy === memory.id ? 'Loading…' : 'History'}
                    </button>
                    <button
                      type="button"
                      className="ae-button ae-button--sm ae-button--quiet"
                      onClick={() => void setArchived(memory, !memory.archivedAt)}
                      disabled={loading}
                    >
                      {memory.archivedAt ? 'Restore' : 'Archive'}
                    </button>
                    {confirmDelete === memory.id ? (
                      <>
                        <button
                          type="button"
                          className="ae-button ae-button--sm ae-button--danger"
                          onClick={() => void deleteMemory(memory)}
                          disabled={loading}
                        >
                          Confirm delete
                        </button>
                        <button
                          type="button"
                          className="ae-button ae-button--sm ae-button--quiet"
                          onClick={() => setConfirmDelete(null)}
                        >
                          Keep
                        </button>
                      </>
                    ) : (
                      <button
                        type="button"
                        className="ae-button ae-button--sm ae-button--quiet"
                        onClick={() => setConfirmDelete(memory.id)}
                      >
                        Delete
                      </button>
                    )}
                  </div>
                  {history?.id === memory.id ? (
                    <div className="ae-memory__editor">
                      <p className="ae-fineprint">
                        {history.revisions.length} revision
                        {history.revisions.length === 1 ? '' : 's'} retained. Corrections never
                        overwrite history.
                      </p>
                      {history.conflicts.length > 0 ? (
                        <p className="ae-fineprint ae-fineprint--danger">
                          {history.conflicts.length} competing record
                          {history.conflicts.length === 1 ? '' : 's'} found. Resolve the conflict
                          explicitly.
                        </p>
                      ) : null}
                      {history.revisions.map((revision) => (
                        <p className="ae-fineprint" key={revision.id}>
                          v{revision.revision} · {revision.reason} · {when(revision.createdAt)} ·{' '}
                          {revision.content}
                        </p>
                      ))}
                      <button
                        type="button"
                        className="ae-button ae-button--sm ae-button--quiet"
                        onClick={() => setHistory(null)}
                      >
                        Close history
                      </button>
                    </div>
                  ) : null}
                </>
              )}
            </article>
          ))}
        </div>

        <form
          className="ae-memory__add"
          onSubmit={(event) => {
            event.preventDefault();
            void createMemory();
          }}
        >
          <label className="ae-sr-only" htmlFor="ae-memory-new">
            Add a memory
          </label>
          <textarea
            id="ae-memory-new"
            className="ae-input ae-memory__textarea"
            value={newContent}
            onChange={(event) => setNewContent(event.target.value)}
            placeholder="Add something A E should remember"
            rows={2}
          />
          <div className="ae-inline">
            <label className="ae-sr-only" htmlFor="ae-memory-new-category">
              New memory category
            </label>
            <select
              id="ae-memory-new-category"
              className="ae-input"
              value={newCategory}
              onChange={(event) => setNewCategory(event.target.value as MemoryCategory)}
            >
              {CATEGORIES.filter((entry) => entry.value).map((entry) => (
                <option key={entry.value} value={entry.value}>
                  {entry.label}
                </option>
              ))}
            </select>
            <button
              type="submit"
              className="ae-button ae-button--sm"
              disabled={loading || !newContent.trim()}
            >
              Add memory
            </button>
          </div>
        </form>
      </div>

      <KnowledgeSearch />

      <div className="ae-card">
        <div className="ae-inline" style={{ justifyContent: 'space-between' }}>
          <h3 className="ae-card__title">Google Drive (legacy connection)</h3>
          <span className="ae-pill ae-pill--neutral">{drive.state.replaceAll('_', ' ')}</span>
        </div>
        <p className="ae-card__body">{drive.detail}</p>
        <p className="ae-fineprint">
          The unified Google connection on Integrations is the canonical Workspace path. This older
          drive.file connection is kept only so existing credentials and indexed documents are not
          discarded. New connections must start in Google Integrations.
        </p>
        <div className="ae-inline">
          {canConnect ? (
            <a className="ae-button ae-button--sm" href="/integrations#google-hub">
              Connect in Google Integrations
            </a>
          ) : null}
          {drive.connected && !drive.verified ? (
            <button
              type="button"
              className="ae-button ae-button--sm"
              onClick={() => void verifyDrive()}
              disabled={driveBusy}
            >
              {driveBusy ? 'Verifying…' : 'Verify connection'}
            </button>
          ) : null}
          {drive.connected || drive.state === 'expired' || drive.state === 'revoked' ? (
            <button
              type="button"
              className="ae-button ae-button--sm ae-button--quiet"
              onClick={() => void disconnectDrive()}
              disabled={driveBusy}
            >
              Disconnect
            </button>
          ) : null}
        </div>
        {drive.connected && drive.verified ? (
          <form
            className="ae-inline"
            onSubmit={(event) => {
              event.preventDefault();
              void indexDriveFile();
            }}
          >
            <label className="ae-sr-only" htmlFor="ae-drive-file-id">
              Google Drive file identifier
            </label>
            <input
              id="ae-drive-file-id"
              className="ae-input"
              value={driveFileId}
              onChange={(event) => setDriveFileId(event.target.value)}
              placeholder="Owner-selected Drive file ID"
              autoComplete="off"
            />
            <button
              type="submit"
              className="ae-button ae-button--sm ae-button--quiet"
              disabled={driveIndexBusy || !driveFileId.trim()}
            >
              {driveIndexBusy ? 'Indexing…' : 'Index text file'}
            </button>
          </form>
        ) : null}
        {drive.connected && drive.verified ? (
          <p className="ae-fineprint">
            Only a file identifier you explicitly provide is downloaded. PDFs and office formats
            remain metadata-only until an extraction pipeline exists.
          </p>
        ) : null}
        {drive.missing.length > 0 ? (
          <p className="ae-fineprint">Missing server configuration: {drive.missing.join(', ')}.</p>
        ) : null}
      </div>

      <div className="ae-card ae-card--flush">
        <div className="ae-inline ae-memory__toolbar">
          <h3 className="ae-card__title">Indexed documents</h3>
          <span className="ae-fineprint">{documents.length} local records</span>
        </div>
        <div className="ae-inline" style={{ padding: '0 var(--ae-space-4) var(--ae-space-3)' }}>
          <label className="ae-button ae-button--sm ae-button--quiet">
            {uploadBusy ? 'Indexing…' : 'Index a text file'}
            <input
              className="ae-sr-only"
              type="file"
              accept=".txt,.md,.csv,.json,text/plain,text/markdown,text/csv,application/json"
              disabled={uploadBusy}
              onChange={(event) => {
                const file = event.target.files?.[0];
                if (file) void uploadDocument(file);
                event.target.value = '';
              }}
            />
          </label>
          <span className="ae-fineprint">
            UTF-8 text only, up to 30,000 characters. Binary files stay metadata-only.
          </span>
        </div>
        {documents.length === 0 ? (
          <p className="ae-card__body" style={{ padding: '0 var(--ae-space-4) var(--ae-space-4)' }}>
            No documents are indexed. Drive metadata will appear here after a verified sync.
          </p>
        ) : (
          <div className="ae-rows">
            {documents.map((document) => (
              <div className="ae-row" key={document.id}>
                <span className="ae-row__label">{document.name}</span>
                <span className="ae-row__value">
                  <span className="ae-inline">
                    <span className="ae-pill ae-pill--neutral">
                      {document.indexingStatus.replaceAll('_', ' ')}
                    </span>
                    <span className="ae-fineprint">{document.mimeType}</span>
                    <button
                      type="button"
                      className="ae-button ae-button--sm ae-button--quiet"
                      onClick={() => void deleteDocument(document)}
                      disabled={documentBusy === document.id}
                    >
                      {documentBusy === document.id ? 'Deleting…' : 'Delete local index'}
                    </button>
                  </span>
                </span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
