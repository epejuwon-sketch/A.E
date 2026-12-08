'use client';

import { useState } from 'react';

import { api, ApiError } from '@/lib/client/api';
import type { DocumentRecord } from '@/lib/modules/documents';
import type { DriveStatus } from '@/lib/modules/google-drive';
import type { MemoryCategory, MemoryRecord } from '@/lib/modules/memory';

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
  const [documentBusy, setDocumentBusy] = useState<string | null>(null);
  const [uploadBusy, setUploadBusy] = useState(false);

  async function loadMemories(nextQuery = query, nextCategory = category): Promise<void> {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams({ pending: '1', limit: '100' });
      if (nextQuery.trim()) params.set('q', nextQuery.trim());
      if (nextCategory) params.set('category', nextCategory);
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
            <button type="submit" className="ae-button ae-button--sm" disabled={loading}>
              {loading ? 'Searching…' : 'Search'}
            </button>
          </form>
          <span className="ae-fineprint">{total} retained</span>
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
                <span className="ae-pill ae-pill--neutral">{memory.category}</span>
                <span className="ae-fineprint">
                  {memory.verificationState} · {Math.round(memory.confidence * 100)}% ·{' '}
                  {when(memory.updatedAt)}
                </span>
                {memory.approvalState !== 'approved' ? (
                  <span className="ae-pill ae-pill--warning">{memory.approvalState}</span>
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
                    {memory.sourceConversationId
                      ? ` · conversation ${memory.sourceConversationId.slice(0, 8)}`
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

      <div className="ae-card">
        <div className="ae-inline" style={{ justifyContent: 'space-between' }}>
          <h3 className="ae-card__title">Google Drive</h3>
          <span className="ae-pill ae-pill--neutral">{drive.state.replaceAll('_', ' ')}</span>
        </div>
        <p className="ae-card__body">{drive.detail}</p>
        <p className="ae-fineprint">
          Scope: drive.file only. A E can see files it is authorised to open; it never receives your
          Google password and tokens stay server-side.
        </p>
        <div className="ae-inline">
          {canConnect ? (
            <a className="ae-button ae-button--sm" href="/api/integrations/google-drive/connect">
              Connect Google Drive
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
