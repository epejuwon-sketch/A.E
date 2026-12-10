'use client';

import { useRef, useState } from 'react';

import { ApiError, api } from '@/lib/client/api';
import type { MediaAssetSummary, MediaListResult } from '@/lib/modules/multimodal';
import type { ThreeAssetRole, ThreeProjectDetail } from '@/lib/modules/three/types';

function roleFor(asset: MediaAssetSummary): ThreeAssetRole | null {
  if (asset.kind === 'image') return 'texture';
  if (asset.kind === 'model') return 'model';
  if (asset.kind === 'document') return 'reference';
  return null;
}

export function AssetPanel({
  project,
  media,
  onProject,
  onAddModel,
  onApplyTexture,
}: {
  project: ThreeProjectDetail;
  media: MediaListResult;
  onProject: (project: ThreeProjectDetail) => void;
  onAddModel: (asset: MediaAssetSummary) => void;
  onApplyTexture: (asset: MediaAssetSummary) => void;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const linked = new Set(project.assets.map((entry) => entry.asset.id));

  async function link(asset: MediaAssetSummary, role: ThreeAssetRole) {
    setBusyId(asset.id);
    setError(null);
    setNotice(null);
    try {
      const response = await api.post<{ project: ThreeProjectDetail }>(
        `/api/3d-studio/projects/${project.id}/assets`,
        { attachmentId: asset.id, role },
      );
      onProject(response.project);
      setNotice(`${asset.name} linked as ${role}.`);
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'The asset could not be linked.');
    } finally {
      setBusyId(null);
    }
  }

  async function unlink(asset: MediaAssetSummary) {
    setBusyId(asset.id);
    setError(null);
    setNotice(null);
    try {
      const response = await api.delete<{ project: ThreeProjectDetail }>(
        `/api/3d-studio/projects/${project.id}/assets/${asset.id}`,
      );
      onProject(response.project);
      setNotice(`${asset.name} unlinked. Remove scene references before saving.`);
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'The asset could not be unlinked.');
    } finally {
      setBusyId(null);
    }
  }

  async function upload(file: File | undefined) {
    if (!file) return;
    setUploading(true);
    setError(null);
    setNotice(null);
    try {
      const form = new FormData();
      form.set('conversationId', project.conversationId);
      form.set('file', file);
      const response = await fetch('/api/attachments', { method: 'POST', body: form });
      const body = (await response.json()) as {
        attachment?: { id: string; kind: string };
        error?: { message?: string };
      };
      if (!response.ok || !body.attachment) {
        throw new Error(body.error?.message ?? 'The 3D asset upload failed.');
      }
      const kind = body.attachment.kind;
      const role: ThreeAssetRole =
        kind === 'model' ? 'model' : kind === 'image' ? 'texture' : 'reference';
      await api.post(`/api/3d-studio/projects/${project.id}/assets`, {
        attachmentId: body.attachment.id,
        role,
      });
      const refreshed = await api.get<{ project: ThreeProjectDetail }>(
        `/api/3d-studio/projects/${project.id}`,
      );
      onProject(refreshed.project);
      setNotice(`${file.name} uploaded and linked as ${role}.`);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'The 3D asset upload failed.');
    } finally {
      setUploading(false);
      if (inputRef.current) inputRef.current.value = '';
    }
  }

  return (
    <div className="ae-three-panel">
      <div className="ae-three-panel__head">
        <div>
          <p className="ae-three-panel__eyebrow">Asset library</p>
          <h2>Textures & models</h2>
        </div>
        <span className="ae-three-count">{project.assets.length}</span>
      </div>
      <p className="ae-three-note">
        GLB, glTF 2.0 and OBJ models are imported with their own materials. Images can be assigned
        as material textures.
      </p>
      <input
        ref={inputRef}
        type="file"
        accept=".glb,.gltf,.obj,image/png,image/jpeg,image/webp"
        className="ae-three-file"
        onChange={(event) => void upload(event.target.files?.[0])}
        disabled={uploading}
      />
      <button
        type="button"
        className="ae-button ae-button--sm"
        onClick={() => inputRef.current?.click()}
        disabled={uploading}
      >
        {uploading ? 'Uploading…' : 'Upload model or texture'}
      </button>
      {error ? (
        <p className="ae-form-error" role="alert">
          {error}
        </p>
      ) : null}
      {notice ? (
        <p className="ae-form-notice" role="status">
          {notice}
        </p>
      ) : null}

      <section className="ae-three-subsection">
        <h3>Project assets</h3>
        {project.assets.length === 0 ? (
          <p className="ae-three-empty">No assets linked yet.</p>
        ) : (
          <ul className="ae-three-assets">
            {project.assets.map((entry) => (
              <li key={entry.asset.id}>
                <div className="ae-three-asset__main">
                  {entry.asset.kind === 'image' ? (
                    <img src={entry.asset.url} alt="" width={44} height={44} />
                  ) : (
                    <span className="ae-three-asset__glyph" aria-hidden="true">
                      {entry.role === 'model' ? '3D' : 'FILE'}
                    </span>
                  )}
                  <div>
                    <strong>{entry.asset.name}</strong>
                    <span>
                      {entry.role} · {(entry.asset.sizeBytes / 1024 / 1024).toFixed(2)} MB
                    </span>
                  </div>
                </div>
                <div className="ae-three-asset__actions">
                  {entry.role === 'model' ? (
                    <button
                      type="button"
                      className="ae-button ae-button--sm ae-button--quiet"
                      onClick={() => onAddModel(entry.asset)}
                    >
                      Add to scene
                    </button>
                  ) : null}
                  {entry.role === 'texture' ? (
                    <button
                      type="button"
                      className="ae-button ae-button--sm ae-button--quiet"
                      onClick={() => onApplyTexture(entry.asset)}
                    >
                      Apply to material
                    </button>
                  ) : null}
                  <button
                    type="button"
                    className="ae-button ae-button--sm ae-button--quiet"
                    onClick={() => void unlink(entry.asset)}
                    disabled={busyId === entry.asset.id}
                  >
                    Unlink
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="ae-three-subsection">
        <h3>Recent media library</h3>
        {media.items.length === 0 ? (
          <p className="ae-three-empty">No images or models in the media library yet.</p>
        ) : (
          <ul className="ae-three-assets ae-three-assets--compact">
            {media.items.map((asset) => {
              const role = roleFor(asset);
              if (!role) return null;
              const isLinked = linked.has(asset.id);
              return (
                <li key={asset.id}>
                  <div className="ae-three-asset__main">
                    {asset.kind === 'image' ? (
                      <img src={asset.url} alt="" width={36} height={36} />
                    ) : (
                      <span className="ae-three-asset__glyph" aria-hidden="true">
                        3D
                      </span>
                    )}
                    <div>
                      <strong>{asset.name}</strong>
                      <span>{asset.kind}</span>
                    </div>
                  </div>
                  <button
                    type="button"
                    className="ae-button ae-button--sm ae-button--quiet"
                    disabled={isLinked || busyId === asset.id}
                    onClick={() => void link(asset, role)}
                  >
                    {isLinked ? 'Linked' : 'Link'}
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
