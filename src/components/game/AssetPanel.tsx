'use client';

import { useEffect, useState } from 'react';

import { StatusPill } from '@/components/ui/StatusPill';
import { ApiError, api } from '@/lib/client/api';
import type { GameAssetRole, GameProjectDetail } from '@/lib/modules/game/types';
import type { MediaAssetSummary, MediaListResult } from '@/lib/modules/multimodal/types';

function bytes(value: number): string {
  if (value < 1024) return `${value} B`;
  if (value < 1024 * 1024) return `${(value / 1024).toFixed(1)} KB`;
  return `${(value / 1024 / 1024).toFixed(1)} MB`;
}

const KINDS = [
  { kind: 'model', role: 'model' as GameAssetRole, label: 'Models' },
  { kind: 'audio', role: 'audio' as GameAssetRole, label: 'Audio' },
  { kind: 'image', role: 'image' as GameAssetRole, label: 'Images' },
];

export function AssetPanel({
  project,
  onChange,
}: {
  project: GameProjectDetail;
  onChange: (next: GameProjectDetail) => void;
}) {
  const [kind, setKind] = useState<(typeof KINDS)[number]>(KINDS[0]!);
  const [media, setMedia] = useState<MediaAssetSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    api
      .get<MediaListResult>(`/api/media?kind=${kind.kind}&limit=50`)
      .then((result) => {
        if (active) setMedia(result.items);
      })
      .catch((caught) => {
        if (active) {
          setError(
            caught instanceof ApiError ? caught.message : 'The media library could not load.',
          );
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [kind]);

  async function link(asset: MediaAssetSummary) {
    setBusy(asset.attachmentId);
    setError(null);
    try {
      const result = await api.post<{ project: GameProjectDetail }>(
        `/api/game-studio/projects/${project.id}/assets`,
        { attachmentId: asset.attachmentId, role: kind.role },
      );
      onChange(result.project);
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'The asset could not be linked.');
    } finally {
      setBusy(null);
    }
  }

  async function unlink(assetId: string) {
    setBusy(assetId);
    setError(null);
    try {
      const result = await api.delete<{ project: GameProjectDetail }>(
        `/api/game-studio/projects/${project.id}/assets/${assetId}`,
      );
      onChange(result.project);
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'The asset could not be unlinked.');
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="ae-game-assets">
      <section className="ae-game-panel">
        <header className="ae-game-panel__head">
          <div>
            <span className="ae-game-eyebrow">Linked assets</span>
            <h2>{project.assets.length} available to this game</h2>
          </div>
        </header>
        {project.assets.length === 0 ? (
          <p className="ae-game-muted">No assets are linked yet.</p>
        ) : (
          <ul className="ae-game-asset-list">
            {project.assets.map((asset) => (
              <li key={asset.id} className="ae-game-asset">
                <div>
                  <strong>{asset.name}</strong>
                  <span>
                    {asset.kind} · {bytes(asset.sizeBytes)} · {asset.role}
                  </span>
                </div>
                <StatusPill tone={asset.linked ? 'positive' : 'warning'}>
                  {asset.linked ? 'linked' : 'missing'}
                </StatusPill>
                <button
                  className="ae-button ae-button--sm ae-button--quiet"
                  type="button"
                  disabled={busy === asset.id}
                  onClick={() => void unlink(asset.id)}
                >
                  Unlink
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="ae-game-panel">
        <header className="ae-game-panel__head">
          <div>
            <span className="ae-game-eyebrow">Owner media</span>
            <h2>Link from the library</h2>
          </div>
          <div className="ae-game-inline">
            {KINDS.map((entry) => (
              <button
                key={entry.kind}
                type="button"
                className={`ae-button ae-button--sm ${entry.kind === kind.kind ? 'ae-button--primary' : 'ae-button--quiet'}`}
                onClick={() => {
                  setKind(entry);
                  setLoading(true);
                  setError(null);
                }}
              >
                {entry.label}
              </button>
            ))}
          </div>
        </header>
        {error ? (
          <p className="ae-game-error" role="alert">
            {error}
          </p>
        ) : null}
        {loading ? (
          <p className="ae-game-muted">Loading owner media…</p>
        ) : media.length === 0 ? (
          <p className="ae-game-muted">
            No {kind.label.toLowerCase()} in the owner media library yet.
          </p>
        ) : (
          <ul className="ae-game-media-grid">
            {media.map((asset) => {
              const already = project.assets.some((entry) => entry.id === asset.attachmentId);
              return (
                <li key={asset.id} className="ae-game-media">
                  {asset.kind === 'image' ? (
                    <img src={asset.url} alt="" loading="lazy" />
                  ) : (
                    <span className="ae-game-media__glyph" aria-hidden="true">
                      {asset.kind === 'audio' ? '♪' : '◇'}
                    </span>
                  )}
                  <div>
                    <strong>{asset.name}</strong>
                    <span>{bytes(asset.sizeBytes)}</span>
                  </div>
                  <button
                    className="ae-button ae-button--sm"
                    type="button"
                    disabled={already || busy === asset.attachmentId}
                    onClick={() => void link(asset)}
                  >
                    {already ? 'Linked' : 'Link'}
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}
