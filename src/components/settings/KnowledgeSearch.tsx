'use client';

import { useState } from 'react';

import { api, ApiError } from '@/lib/client/api';
import type {
  KnowledgeConflict,
  KnowledgeHit,
  KnowledgeSearchExtended,
  KnowledgeSourceKind,
  KnowledgeSourceSummary,
} from '@/lib/modules/knowledge';

const SOURCE_OPTIONS: Array<{ value: KnowledgeSourceKind | ''; label: string }> = [
  { value: '', label: 'All sources' },
  { value: 'memory', label: 'Memory' },
  { value: 'project', label: 'Projects' },
  { value: 'document', label: 'Documents' },
  { value: 'drive', label: 'Google Drive' },
  { value: 'conversation', label: 'Conversations' },
  { value: 'research', label: 'Research reports' },
  { value: 'research_evidence', label: 'Research evidence' },
];

function errorMessage(error: unknown): string {
  return error instanceof ApiError ? error.message : 'Knowledge search could not be completed.';
}

function when(value: string): string {
  return new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' }).format(new Date(value));
}

function sourceLabel(source: KnowledgeSourceKind): string {
  if (source === 'project') return 'project';
  if (source === 'conversation') return 'conversation';
  if (source === 'drive') return 'drive';
  if (source === 'research') return 'research';
  if (source === 'research_evidence') return 'research evidence';
  return source;
}

function temporalLabel(hit: KnowledgeHit): string {
  return typeof hit.temporal === 'string' ? hit.temporal : 'current';
}

function freshnessLabel(hit: KnowledgeHit): string {
  if (hit.freshness && typeof hit.freshness === 'object' && 'state' in hit.freshness) {
    return String(hit.freshness.state).replaceAll('_', ' ');
  }
  return 'unknown';
}

function verificationLabel(hit: KnowledgeHit): string {
  if (hit.verification === 'assistant_unverified') return 'assistant, unverified';
  if (hit.verification === 'owner_approved') return 'owner approved';
  if (hit.verification === 'owner_stated') return 'owner stated';
  if (hit.verification === 'document') return 'document excerpt';
  if (hit.verification === 'metadata_only') return 'metadata only';
  return 'verified';
}

export function KnowledgeSearch() {
  const [query, setQuery] = useState('');
  const [source, setSource] = useState<KnowledgeSourceKind | ''>('');
  const [project, setProject] = useState('');
  const [result, setResult] = useState<KnowledgeSearchExtended | null>(null);
  const [sources, setSources] = useState<KnowledgeSourceSummary[]>([]);
  const [embeddings, setEmbeddings] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function search(): Promise<void> {
    if (!query.trim()) {
      setResult(null);
      setError('Enter a search term to inspect memory, projects, documents and conversations.');
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams({ q: query.trim(), limit: '20' });
      if (source) params.set('source', source);
      if (project.trim()) params.set('project', project.trim());
      const response = await api.get<KnowledgeSearchExtended>(
        `/api/knowledge/search?${params.toString()}`,
      );
      setResult(response);
      setSources(response.sources);
      setEmbeddings(response.embeddings.detail);
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setLoading(false);
    }
  }

  const conflicts: KnowledgeConflict[] = result?.conflicts ?? [];

  return (
    <div className="ae-knowledge">
      <div className="ae-card">
        <div className="ae-inline ae-memory__toolbar">
          <div>
            <h3 className="ae-card__title">Knowledge search</h3>
            <p className="ae-fineprint">
              Search approved memory, projects, documents, conversations and research. Results keep
              their source, temporal state and verification label. Semantic similarity appears only
              when verified embeddings are available.
            </p>
          </div>
          {sources.length > 0 ? (
            <span className="ae-pill ae-pill--neutral">
              {sources.reduce((sum, entry) => sum + entry.count, 0)} indexed items
            </span>
          ) : (
            <span className="ae-pill ae-pill--neutral">Source status on first search</span>
          )}
        </div>

        <form
          className="ae-knowledge__form"
          onSubmit={(event) => {
            event.preventDefault();
            void search();
          }}
        >
          <label className="ae-sr-only" htmlFor="ae-knowledge-query">
            Search knowledge
          </label>
          <input
            id="ae-knowledge-query"
            className="ae-input"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search across memory, projects and documents"
            autoComplete="off"
          />
          <label className="ae-sr-only" htmlFor="ae-knowledge-source">
            Knowledge source
          </label>
          <select
            id="ae-knowledge-source"
            className="ae-input"
            value={source}
            onChange={(event) => setSource(event.target.value as KnowledgeSourceKind | '')}
          >
            {SOURCE_OPTIONS.map((entry) => (
              <option key={entry.value || 'all'} value={entry.value}>
                {entry.label}
              </option>
            ))}
          </select>
          <label className="ae-sr-only" htmlFor="ae-knowledge-project">
            Project filter
          </label>
          <input
            id="ae-knowledge-project"
            className="ae-input"
            value={project}
            onChange={(event) => setProject(event.target.value)}
            placeholder="Project (optional)"
            autoComplete="off"
          />
          <button type="submit" className="ae-button ae-button--sm" disabled={loading}>
            {loading ? 'Searching…' : 'Search knowledge'}
          </button>
        </form>

        {sources.length > 0 ? (
          <div className="ae-knowledge__sources" aria-label="Knowledge sources">
            {sources.map((entry) => (
              <span className="ae-knowledge__source" key={entry.kind}>
                <span className="ae-pill ae-pill--neutral">{entry.label}</span>
                <span className="ae-fineprint">
                  {entry.count} · {entry.state.replaceAll('_', ' ')}
                </span>
              </span>
            ))}
          </div>
        ) : null}

        {embeddings ? <p className="ae-fineprint">{embeddings}</p> : null}
        {result?.retrieval ? (
          <p className="ae-fineprint">
            {result.retrieval.selected.length} selected · {result.retrieval.excludedCount} outside
            the context budget · semantic{' '}
            {result.retrieval.semantic.operational ? 'active' : 'not active'}
            {result.retrieval.missing.length > 0
              ? ` · ${result.retrieval.missing.length} missing context notice(s)`
              : ''}
          </p>
        ) : null}
        {error ? (
          <p className="ae-fineprint ae-fineprint--danger" role="alert">
            {error}
          </p>
        ) : null}

        {result && result.hits.length === 0 ? (
          <p className="ae-card__body">
            No matching knowledge was found. A E will not invent a source or claim a connection that
            is not present.
          </p>
        ) : null}

        {conflicts.length > 0 ? (
          <div className="ae-knowledge__conflicts" role="alert">
            <p className="ae-fineprint ae-fineprint--danger">
              Conflicting records were found. A E will not silently choose one.
            </p>
            {conflicts.slice(0, 4).map((conflict) => (
              <p className="ae-fineprint" key={`${conflict.left.id}:${conflict.right.id}`}>
                {conflict.left.title}: {conflict.left.content} · {conflict.right.title}:{' '}
                {conflict.right.content}
              </p>
            ))}
          </div>
        ) : null}

        {result && result.hits.length > 0 ? (
          <div className="ae-knowledge__results" aria-live="polite">
            {result.hits.map((hit) => (
              <article className="ae-knowledge__hit" key={`${hit.source}:${hit.id}`}>
                <div className="ae-knowledge__hit-meta">
                  <span className="ae-pill ae-pill--neutral">{sourceLabel(hit.source)}</span>
                  <span className="ae-fineprint">
                    {verificationLabel(hit)} · {when(hit.updatedAt)}
                    {hit.project ? ` · ${hit.project}` : ''}
                    {hit.category ? ` · ${hit.category.replaceAll('_', ' ')}` : ''}
                    {` · ${temporalLabel(hit)} / ${freshnessLabel(hit)}`}
                  </span>
                </div>
                <h4 className="ae-knowledge__hit-title">{hit.title}</h4>
                <p className="ae-memory__content">{hit.excerpt}</p>
                <p className="ae-fineprint">
                  Source: {hit.provenance} · score {hit.score.toFixed(1)}
                  {typeof hit.semanticScore === 'number'
                    ? ` · semantic ${hit.semanticScore.toFixed(2)}`
                    : ''}
                </p>
                {hit.reasons && hit.reasons.length > 0 ? (
                  <p className="ae-fineprint">Why: {hit.reasons.slice(0, 3).join('; ')}</p>
                ) : null}
                {hit.sourceRef.conversationId ? (
                  <a
                    className="ae-button ae-button--sm ae-button--quiet"
                    href={`/chat/${hit.sourceRef.conversationId}`}
                  >
                    Open conversation
                  </a>
                ) : null}
              </article>
            ))}
          </div>
        ) : null}
      </div>
    </div>
  );
}
