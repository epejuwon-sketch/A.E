'use client';

import Link from 'next/link';
import { useState } from 'react';

import { StatusPill } from '@/components/ui/StatusPill';
import { PencilIcon, TrashIcon } from '@/components/ui/icons';
import { ApiError, api } from '@/lib/client/api';
import type { MediaAssetSummary, MediaListResult } from '@/lib/modules/multimodal';

function formatDate(value: string): string {
  return new Intl.DateTimeFormat(undefined, {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(value));
}

function formatBytes(value: number): string {
  if (value < 1_024) return `${value} B`;
  if (value < 1_048_576) return `${Math.round(value / 1_024)} KB`;
  return `${(value / 1_048_576).toFixed(1)} MB`;
}

export function MediaLibrary({ initial }: { initial: MediaListResult }) {
  const [result, setResult] = useState(initial);
  const [kind, setKind] = useState('');
  const [origin, setOrigin] = useState('');
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [nameDraft, setNameDraft] = useState('');
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  async function load(offset: number, nextKind = kind, nextOrigin = origin, nextQuery = query) {
    setLoading(true);
    setError(null);
    const params = new URLSearchParams({
      limit: String(initial.limit || 24),
      offset: String(Math.max(0, offset)),
    });
    if (nextKind) params.set('kind', nextKind);
    if (nextOrigin) params.set('origin', nextOrigin);
    if (nextQuery.trim()) params.set('query', nextQuery.trim());
    try {
      const next = await api.get<MediaListResult>(`/api/media?${params.toString()}`);
      setResult(next);
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'The media library could not load.');
    } finally {
      setLoading(false);
    }
  }

  function replaceAsset(updated: MediaAssetSummary) {
    setResult((current) => ({
      ...current,
      items: current.items.map((item) => (item.id === updated.id ? updated : item)),
    }));
  }

  async function saveName(asset: MediaAssetSummary) {
    const next = nameDraft.trim();
    if (!next || next === asset.name) {
      setEditingId(null);
      return;
    }
    setBusyId(asset.id);
    setError(null);
    try {
      const response = await api.patch<{ asset: MediaAssetSummary }>(`/api/media/${asset.id}`, {
        name: next,
      });
      replaceAsset(response.asset);
      setEditingId(null);
      setNotice('Asset name saved.');
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'The asset name could not be saved.');
    } finally {
      setBusyId(null);
    }
  }

  async function remove(asset: MediaAssetSummary) {
    setBusyId(asset.id);
    setError(null);
    try {
      await api.delete(`/api/media/${asset.id}`);
      setResult((current) => ({
        ...current,
        items: current.items.filter((item) => item.id !== asset.id),
        total: Math.max(0, current.total - 1),
      }));
      setConfirmId(null);
      setNotice('Asset deleted. Earlier conversation text is unchanged.');
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'The asset could not be deleted.');
    } finally {
      setBusyId(null);
    }
  }

  const hasPrevious = result.offset > 0;
  const hasNext = result.offset + result.items.length < result.total;

  return (
    <div className="ae-media">
      <div className="ae-jobs__filters">
        <label className="ae-field">
          <span>Type</span>
          <select
            value={kind}
            onChange={(event) => {
              setKind(event.target.value);
              void load(0, event.target.value, origin, query);
            }}
          >
            <option value="">All media</option>
            <option value="image">Images</option>
            <option value="audio">Audio</option>
            <option value="video">Video</option>
            <option value="document">Documents</option>
          </select>
        </label>
        <label className="ae-field">
          <span>Origin</span>
          <select
            value={origin}
            onChange={(event) => {
              setOrigin(event.target.value);
              void load(0, kind, event.target.value, query);
            }}
          >
            <option value="">All origins</option>
            <option value="upload">Uploaded</option>
            <option value="generated">Generated</option>
            <option value="edited">Edited</option>
          </select>
        </label>
        <form
          className="ae-field ae-field--grow"
          onSubmit={(event) => {
            event.preventDefault();
            void load(0);
          }}
          role="search"
        >
          <span>Search names</span>
          <div className="ae-inline">
            <input
              className="ae-input"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Filter by file name"
              maxLength={120}
              aria-label="Search media by file name"
            />
            <button type="submit" className="ae-button ae-button--sm" disabled={loading}>
              Search
            </button>
          </div>
        </form>
      </div>

      {error ? (
        <p className="ae-form-error" role="alert">
          {error}
        </p>
      ) : null}
      {notice ? (
        <p className="ae-form-success" role="status">
          {notice}
        </p>
      ) : null}

      {result.items.length === 0 ? (
        <div className="ae-empty">
          <p>No media matches this view.</p>
          <p className="ae-fineprint">
            Attach an image or audio file in chat, or ask A E to generate an image. Assets appear
            here only after a real file exists.
          </p>
        </div>
      ) : (
        <ul className="ae-media__grid" aria-label="Stored media">
          {result.items.map((asset) => (
            <li className="ae-media__item" key={asset.id}>
              {asset.kind === 'image' ? (
                <a href={asset.url} className="ae-media__preview" target="_blank" rel="noreferrer">
                  <img src={asset.url} alt={asset.name} loading="lazy" />
                </a>
              ) : asset.kind === 'video' ? (
                <div className="ae-media__video">
                  <video controls preload="metadata" src={asset.url}>
                    <track kind="captions" />
                    Your browser does not support video playback.
                  </video>
                </div>
              ) : asset.kind === 'audio' ? (
                <div className="ae-media__audio">
                  <audio controls preload="none" src={asset.url}>
                    <track kind="captions" />
                    Your browser does not support audio playback.
                  </audio>
                </div>
              ) : (
                <a href={asset.url} className="ae-media__document" target="_blank" rel="noreferrer">
                  Document · {asset.mimeType}
                </a>
              )}

              <div className="ae-media__body">
                {editingId === asset.id ? (
                  <form
                    className="ae-inline"
                    onSubmit={(event) => {
                      event.preventDefault();
                      void saveName(asset);
                    }}
                  >
                    <input
                      className="ae-input ae-input--compact"
                      value={nameDraft}
                      onChange={(event) => setNameDraft(event.target.value)}
                      aria-label="Asset name"
                      maxLength={200}
                    />
                    <button
                      type="submit"
                      className="ae-button ae-button--sm"
                      disabled={busyId === asset.id}
                    >
                      Save
                    </button>
                    <button
                      type="button"
                      className="ae-button ae-button--sm ae-button--quiet"
                      onClick={() => setEditingId(null)}
                    >
                      Cancel
                    </button>
                  </form>
                ) : (
                  <p className="ae-media__name">{asset.name}</p>
                )}
                <p className="ae-fineprint">
                  {asset.kind} · {formatBytes(asset.sizeBytes)} · {formatDate(asset.createdAt)}
                </p>
                <div className="ae-inline">
                  <StatusPill tone={asset.origin === 'upload' ? 'neutral' : 'positive'}>
                    {asset.origin}
                  </StatusPill>
                  <span className="ae-fineprint">Version {asset.version}</span>
                  {asset.provider ? (
                    <span className="ae-fineprint">
                      {asset.provider}/{asset.model}
                    </span>
                  ) : null}
                </div>
                {asset.prompt ? <p className="ae-fineprint">Prompt: {asset.prompt}</p> : null}
                {asset.conversationTitle ? (
                  <Link
                    className="ae-button ae-button--sm ae-button--quiet"
                    href={`/chat/${asset.conversationId}`}
                  >
                    Open conversation
                  </Link>
                ) : null}

                <div className="ae-inline">
                  <button
                    type="button"
                    className="ae-button ae-button--sm ae-button--quiet"
                    onClick={() => {
                      setEditingId(asset.id);
                      setNameDraft(asset.name);
                    }}
                    aria-label={`Rename ${asset.name}`}
                  >
                    <PencilIcon /> Rename
                  </button>
                  {confirmId === asset.id ? (
                    <>
                      <button
                        type="button"
                        className="ae-button ae-button--sm ae-button--danger"
                        onClick={() => void remove(asset)}
                        disabled={busyId === asset.id}
                      >
                        Confirm delete
                      </button>
                      <button
                        type="button"
                        className="ae-button ae-button--sm ae-button--quiet"
                        onClick={() => setConfirmId(null)}
                      >
                        Cancel
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      className="ae-button ae-button--sm ae-button--danger"
                      onClick={() => setConfirmId(asset.id)}
                      aria-label={`Delete ${asset.name}`}
                    >
                      <TrashIcon /> Delete
                    </button>
                  )}
                </div>
                {confirmId === asset.id ? (
                  <p className="ae-fineprint">
                    The file is removed. Conversation text is not rewritten; the attachment preview
                    will disappear.
                  </p>
                ) : null}
              </div>
            </li>
          ))}
        </ul>
      )}

      <div className="ae-inline" style={{ marginTop: 'var(--ae-space-4)' }}>
        <button
          type="button"
          className="ae-button ae-button--sm ae-button--quiet"
          disabled={loading || !hasPrevious}
          onClick={() => void load(result.offset - result.limit)}
        >
          Previous
        </button>
        <span className="ae-fineprint">
          {result.total === 0
            ? '0 assets'
            : `${result.offset + 1}–${result.offset + result.items.length} of ${result.total}`}
        </span>
        <button
          type="button"
          className="ae-button ae-button--sm ae-button--quiet"
          disabled={loading || !hasNext}
          onClick={() => void load(result.offset + result.limit)}
        >
          Next
        </button>
      </div>
    </div>
  );
}
