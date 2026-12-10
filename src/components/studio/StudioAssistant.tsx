'use client';

import Link from 'next/link';
import { useCallback, useEffect, useRef, useState } from 'react';

import { StatusPill } from '@/components/ui/StatusPill';
import { ApiError, api } from '@/lib/client/api';
import type { JobDetail } from '@/lib/modules/jobs';
import type {
  MediaAssetSummary,
  MediaListResult,
  MultimodalStatus,
} from '@/lib/modules/multimodal';
import type {
  StudioBrandKit,
  StudioProjectAsset,
  StudioProjectDetail,
} from '@/lib/modules/studio/types';

function terminalStatus(status: JobDetail['status']): boolean {
  return ['completed', 'failed', 'cancelled', 'expired', 'blocked'].includes(status);
}

function jobAssets(job: JobDetail | null): MediaAssetSummary[] {
  if (!job || typeof job.result !== 'object' || job.result === null) return [];
  const result = job.result as { assets?: unknown };
  return Array.isArray(result.assets) ? (result.assets as MediaAssetSummary[]) : [];
}

function statusTone(status: MultimodalStatus | null): 'positive' | 'warning' | 'neutral' {
  if (!status) return 'neutral';
  if (status.imageGeneration.available) {
    return status.imageGeneration.state === 'verified' ? 'positive' : 'warning';
  }
  return 'neutral';
}

export function StudioAssistant({
  project,
  assets,
  brandKit,
  onRefreshProject,
}: {
  project: StudioProjectDetail;
  assets: StudioProjectAsset[];
  brandKit: StudioBrandKit | null;
  onRefreshProject: () => Promise<void>;
}) {
  const [status, setStatus] = useState<MultimodalStatus | null>(null);
  const [statusError, setStatusError] = useState<string | null>(null);
  const [media, setMedia] = useState<MediaListResult | null>(null);
  const [mediaQuery, setMediaQuery] = useState('');
  const [mediaLoading, setMediaLoading] = useState(false);
  const [prompt, setPrompt] = useState('');
  const [aspectRatio, setAspectRatio] = useState('1:1');
  const [outputs, setOutputs] = useState(1);
  const [sourceAttachmentId, setSourceAttachmentId] = useState('');
  const [job, setJob] = useState<JobDetail | null>(null);
  const [jobId, setJobId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [linkingId, setLinkingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const refreshRef = useRef(onRefreshProject);

  useEffect(() => {
    refreshRef.current = onRefreshProject;
  }, [onRefreshProject]);

  const loadStatus = useCallback(async () => {
    try {
      const response = await api.get<{ status: MultimodalStatus }>('/api/multimodal/status');
      setStatus(response.status);
      setStatusError(null);
      if (!response.status.imageGeneration.aspectRatios.includes(aspectRatio)) {
        setAspectRatio(response.status.imageGeneration.aspectRatios[0] ?? '1:1');
      }
    } catch (caught) {
      setStatusError(
        caught instanceof ApiError ? caught.message : 'Image provider status could not be read.',
      );
    }
  }, [aspectRatio]);

  const loadMedia = useCallback(
    async (query = mediaQuery) => {
      setMediaLoading(true);
      try {
        const params = new URLSearchParams({ kind: 'image', limit: '24' });
        if (query.trim()) params.set('query', query.trim());
        const response = await api.get<MediaListResult>(`/api/media?${params.toString()}`);
        setMedia(response);
      } catch (caught) {
        setError(caught instanceof ApiError ? caught.message : 'Media could not be loaded.');
      } finally {
        setMediaLoading(false);
      }
    },
    [mediaQuery],
  );

  useEffect(() => {
    queueMicrotask(() => {
      void loadStatus();
      void loadMedia('');
    });
    // This panel loads status and media once for the active project.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!jobId) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const check = async () => {
      if (cancelled) return;
      try {
        const response = await api.get<{ job: JobDetail }>(`/api/jobs/${jobId}`);
        if (cancelled) return;
        setJob(response.job);
        if (terminalStatus(response.job.status)) {
          if (response.job.status === 'completed') {
            const output = jobAssets(response.job);
            setNotice(
              output.length > 0
                ? `${output.length} generated image${output.length === 1 ? '' : 's'} stored in the project conversation.`
                : (response.job.resultSummary ?? 'Image generation completed.'),
            );
            setError(null);
            await refreshRef.current();
            void loadMedia();
          } else {
            setError(
              response.job.lastErrorDetail ??
                response.job.resultSummary ??
                `Image job ended as ${response.job.status}.`,
            );
          }
          return;
        }
        timer = setTimeout(() => void check(), 2_000);
      } catch (caught) {
        if (!cancelled) {
          setError(
            caught instanceof ApiError ? caught.message : 'Image progress could not be read.',
          );
          timer = setTimeout(() => void check(), 4_000);
        }
      }
    };
    void check();
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, [jobId, loadMedia]);

  async function generate() {
    if (!status?.imageGeneration.available) {
      setError(
        status?.imageGeneration.detail ??
          'Image generation is not available until the configured provider is verified.',
      );
      return;
    }
    if (!prompt.trim()) {
      setError('Describe the image or the change you want.');
      return;
    }
    setBusy(true);
    setError(null);
    setNotice(null);
    setJob(null);
    setJobId(null);
    try {
      const response = await api.post<{ job: JobDetail; deduplicated: boolean }>(
        '/api/multimodal/images',
        {
          conversationId: project.conversationId,
          prompt: prompt.trim(),
          aspectRatio,
          numberOfImages: sourceAttachmentId ? 1 : outputs,
          ...(sourceAttachmentId ? { sourceAttachmentId } : {}),
          clientRequestId: crypto.randomUUID(),
        },
      );
      setJob(response.job);
      setJobId(response.job.id);
      setNotice(
        response.deduplicated
          ? 'This request already existed. Showing the existing background job.'
          : 'Image request queued. The provider status is shown above; the job will report its real outcome.',
      );
    } catch (caught) {
      setError(
        caught instanceof ApiError ? caught.message : 'The image request could not be queued.',
      );
    } finally {
      setBusy(false);
    }
  }

  async function cancelJob() {
    if (!jobId) return;
    try {
      const response = await api.post<{ job: JobDetail }>(`/api/jobs/${jobId}/actions`, {
        action: 'cancel',
      });
      setJob(response.job);
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'The job could not be cancelled.');
    }
  }

  async function linkAsset(asset: MediaAssetSummary) {
    setLinkingId(asset.id);
    setError(null);
    setNotice(null);
    try {
      await api.post(`/api/studio/projects/${project.id}/assets`, { attachmentId: asset.id });
      await onRefreshProject();
      setNotice(`${asset.name} linked to this Studio project.`);
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'The image could not be linked.');
    } finally {
      setLinkingId(null);
    }
  }

  async function unlinkAsset(entry: StudioProjectAsset) {
    setLinkingId(entry.asset.id);
    setError(null);
    try {
      await api.delete(`/api/studio/projects/${project.id}/assets/${entry.asset.id}`);
      await onRefreshProject();
      setNotice(`${entry.asset.name} unlinked. The original media remains intact.`);
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'The image could not be unlinked.');
    } finally {
      setLinkingId(null);
    }
  }

  function useBrief() {
    const parts = [project.name];
    if (project.brief) parts.push(project.brief);
    if (brandKit?.guidance) parts.push(brandKit.guidance);
    if (brandKit) {
      parts.push(
        `Use ${brandKit.primaryColor} and ${brandKit.secondaryColor} as restrained accents.`,
      );
    }
    setPrompt(parts.join('\n\n').slice(0, 2_000));
    setNotice('The private project brief was copied into the prompt. Review it before generating.');
  }

  const projectAssetIds = new Set(assets.map((entry) => entry.asset.id));
  const availableMedia = (media?.items ?? []).filter((asset) => !projectAssetIds.has(asset.id));
  const imageJobRunning = Boolean(jobId && (!job || !terminalStatus(job.status)));
  const editing = Boolean(sourceAttachmentId);

  return (
    <aside className="ae-studio-assistant" aria-label="Studio image assistant">
      <div className="ae-card ae-studio-assistant__status">
        <div className="ae-card__head">
          <div>
            <h3 className="ae-card__title">Image intelligence</h3>
            <p className="ae-fineprint">
              The configured provider is reported exactly as the server sees it. There is no silent
              fallback.
            </p>
          </div>
          <StatusPill tone={statusTone(status)}>
            {status ? status.imageGeneration.state.replaceAll('_', ' ') : 'loading'}
          </StatusPill>
        </div>
        {statusError ? (
          <p className="ae-form-error" role="alert">
            {statusError}
          </p>
        ) : status ? (
          <p className="ae-fineprint">{status.imageGeneration.detail}</p>
        ) : (
          <p className="ae-fineprint">Reading provider readiness…</p>
        )}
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

      <div className="ae-card">
        <div className="ae-card__head">
          <h3 className="ae-card__title">Generate or edit</h3>
          <button
            type="button"
            className="ae-button ae-button--sm ae-button--quiet"
            onClick={useBrief}
          >
            Use project brief
          </button>
        </div>
        <label className="ae-field">
          <span>{editing ? 'Describe the change' : 'Describe the image'}</span>
          <textarea
            value={prompt}
            maxLength={2_000}
            rows={4}
            onChange={(event) => setPrompt(event.target.value)}
            placeholder="A restrained charcoal campaign visual with one soft silver reflection…"
          />
        </label>
        <div className="ae-form__grid">
          <label className="ae-field">
            <span>Aspect ratio</span>
            <select
              value={aspectRatio}
              onChange={(event) => setAspectRatio(event.target.value)}
              disabled={imageJobRunning || !status?.imageGeneration.available}
            >
              {(status?.imageGeneration.aspectRatios ?? ['1:1']).map((ratio) => (
                <option key={ratio} value={ratio}>
                  {ratio}
                </option>
              ))}
            </select>
          </label>
          <label className="ae-field">
            <span>Outputs</span>
            <select
              value={editing ? 1 : outputs}
              onChange={(event) => setOutputs(Number(event.target.value))}
              disabled={editing || imageJobRunning || !status?.imageGeneration.available}
            >
              {Array.from(
                { length: status?.imageGeneration.maxOutputs ?? 1 },
                (_, index) => index + 1,
              ).map((count) => (
                <option key={count} value={count}>
                  {count} image{count === 1 ? '' : 's'}
                </option>
              ))}
            </select>
          </label>
          <label className="ae-field ae-field--wide">
            <span>Source image for an edit</span>
            <select
              value={sourceAttachmentId}
              onChange={(event) => setSourceAttachmentId(event.target.value)}
              disabled={imageJobRunning || !status?.imageGeneration.editModel}
            >
              <option value="">Generate a new image</option>
              {assets.map((entry) => (
                <option key={entry.asset.id} value={entry.asset.id}>
                  Edit {entry.asset.name}
                </option>
              ))}
            </select>
            {status && !status.imageGeneration.editModel ? (
              <span className="ae-fineprint">
                Editing remains unavailable until a compatible image edit model is configured.
              </span>
            ) : null}
          </label>
        </div>
        <div className="ae-inline">
          <button
            type="button"
            className="ae-button"
            onClick={() => void generate()}
            disabled={
              busy || imageJobRunning || !status?.imageGeneration.available || statusError !== null
            }
          >
            {imageJobRunning ? 'Provider job running…' : editing ? 'Queue edit' : 'Generate image'}
          </button>
          {imageJobRunning ? (
            <button
              type="button"
              className="ae-button ae-button--sm ae-button--quiet"
              onClick={() => void cancelJob()}
            >
              Request cancel
            </button>
          ) : null}
          <Link
            className="ae-button ae-button--sm ae-button--quiet"
            href={`/chat/${project.conversationId}`}
          >
            Open project conversation
          </Link>
        </div>
        {job ? (
          <p className="ae-fineprint">
            Job {job.status}
            {job.resultSummary ? ` · ${job.resultSummary}` : ''}
          </p>
        ) : null}
      </div>

      <div className="ae-card">
        <div className="ae-card__head">
          <div>
            <h3 className="ae-card__title">Project assets</h3>
            <p className="ae-fineprint">{assets.length} images available to compositions.</p>
          </div>
          <button
            type="button"
            className="ae-button ae-button--sm ae-button--quiet"
            onClick={() => void onRefreshProject()}
          >
            Refresh
          </button>
        </div>
        {assets.length === 0 ? (
          <p className="ae-fineprint">
            No images yet. Generate one, upload in the project conversation, or link existing media
            below.
          </p>
        ) : (
          <ul className="ae-studio-assistant__assets">
            {assets.map((entry) => (
              <li key={entry.asset.id}>
                <img src={entry.asset.url} alt={entry.asset.name} loading="lazy" />
                <div>
                  <span>{entry.asset.name}</span>
                  <span className="ae-fineprint">
                    {entry.role}
                    {entry.linked ? ' · linked from another conversation' : ''}
                  </span>
                </div>
                {entry.linked ? (
                  <button
                    type="button"
                    className="ae-button ae-button--sm ae-button--quiet"
                    onClick={() => void unlinkAsset(entry)}
                    disabled={linkingId === entry.asset.id}
                  >
                    Unlink
                  </button>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="ae-card">
        <div className="ae-card__head">
          <div>
            <h3 className="ae-card__title">Reuse media</h3>
            <p className="ae-fineprint">
              Linking references the original owner-scoped asset. Nothing is duplicated.
            </p>
          </div>
        </div>
        <div className="ae-inline">
          <label className="ae-field">
            <span>Search media</span>
            <input
              value={mediaQuery}
              onChange={(event) => setMediaQuery(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter') void loadMedia();
              }}
              placeholder="Image name"
            />
          </label>
          <button
            type="button"
            className="ae-button ae-button--sm ae-button--quiet"
            onClick={() => void loadMedia()}
            disabled={mediaLoading}
          >
            {mediaLoading ? 'Loading…' : 'Search'}
          </button>
        </div>
        {availableMedia.length === 0 ? (
          <p className="ae-fineprint">
            No other images matched. Existing images from Chat, generated images or earlier projects
            can be linked here.
          </p>
        ) : (
          <ul className="ae-studio-assistant__media">
            {availableMedia.map((asset) => (
              <li key={asset.id}>
                <img src={asset.url} alt={asset.name} loading="lazy" />
                <span>{asset.name}</span>
                <button
                  type="button"
                  className="ae-button ae-button--sm ae-button--quiet"
                  onClick={() => void linkAsset(asset)}
                  disabled={linkingId === asset.id}
                >
                  {linkingId === asset.id ? 'Linking…' : 'Link'}
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </aside>
  );
}
